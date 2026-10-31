#!/usr/bin/env node
/**
 * 开发协调 CLI 的纯错误分类与有限故障切换决策（不是产品 Agent Harness）。
 * 纯函数：不启动进程、不联网、不收费、不读环境；输出只含安全分类/原因码/服务名/
 * 退避毫秒/checkpoint 标志，绝不回显 raw stderr/stdout/错误原文/密钥。
 *
 * 服务池固定为已有三家：kimi / glm / codex。健康字段区分：
 *   quota: "unknown"（套餐未知，不视为无限额度）| "ok" | "exhausted"（明确耗尽）
 *   rateLimitedUntil: 暂时限流冷却截止时间戳（ms）
 *   authorized: 是否在本任务既有授权内（unknown 余额只能沿已有授权使用）
 *   costAuthorized: false 表示未获费用授权，不可选
 */

export const SERVICE_POOL = ["kimi", "glm", "codex"];
/** 备用顺序：Kimi 失败优先 GLM 再 Codex；GLM/Codex 失败按剩余可用池顺序。 */
const PREFERENCE = { kimi: ["glm", "codex"], glm: ["kimi", "codex"], codex: ["kimi", "glm"] };
/** 限流有界退避：第 1/2 次各 10s/30s，最多 2 次，超出只能切换或 blocked。 */
const RATE_LIMIT_BACKOFF_MS = [10000, 30000];
const RATE_LIMIT_MAX_RETRIES = 2;
/** 显式额度耗尽标记（只认结构化 code/message 与 stderr 真实错误字段，优先于 429）。 */
const QUOTA_MARKERS = ["quota_exhausted", "insufficient_quota", "套餐耗尽"];
// 周/五小时额度只认完整provider文案；不把正文中的weekly/usage/quota当错误信号。
const WEEKLY_QUOTA_MESSAGE = /^You've reached your weekly \(7-day\) usage limit\. Your quota will reset when the current 7-day window ends\.(?: To continue now, purchase extra usage or upgrade your plan: https:\/\/[^\s]+)?$/u;
const FIVE_HOUR_QUOTA_MESSAGE = /^You've reached your 5-hour usage limit\. Your quota will reset when the current 5-hour window ends\.(?: To continue now, purchase extra usage or upgrade your plan: https:\/\/[^\s]+)?$/u;
const TERMINAL_PROVIDER_429 = /(?:^|\r?\n)error: failed to run prompt: provider\.api_error: 429 ([^\r\n]+)(?:\r?\nSee log: [^\r\n]+)?\r?\n?$/u;
const AUTH_MARKERS = ["invalid_api_key", "authentication", "unauthorized_key"];
const SAFETY_MARKERS = ["content_policy", "content policy", "安全策略", "敏感内容拦截", "safety_block"];
const UNAVAILABLE_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "ECONNRESET", "EAI_AGAIN"]);

const mk = (classification, reason, fields = {}) => ({
  classification, reason, confidence: fields.explicit === false ? "inferred" : "explicit",
  retryable: false, retryAfterMs: null, checkpointRequired: false, ...fields,
});

/**
 * 输入：{ exitCode?: number|null, timedOut?: boolean,
 *         error?: { status?: number, code?: string, message?: string } | null,
 *         stderr?: string|null, stdout?: string|null }
 * stdout 一律不参与判定——文档或模型回复里提到 quota 不算证据。
 */
export function classifyAgentOutcome({ exitCode = null, error = null, stderr = null, stdout: _stdout = null, timedOut = false } = {}) {
  const status = error && typeof error.status === "number" ? error.status : null;
  const code = error && typeof error.code === "string" ? error.code : "";
  const message = error && typeof error.message === "string" ? error.message : "";
  const errText = `${code}\n${message}\n${stderr ?? ""}`.toLowerCase();
  const has = (marker) => errText.includes(marker);

  if (SAFETY_MARKERS.some(has)) return mk("safety_blocked", "safety-policy", { note: "安全/敏感策略拦截：不得换工具或换服务绕过，需人工处理" });
  const isQuotaMessage = (text) => WEEKLY_QUOTA_MESSAGE.test(text) || exitCode !== 0 && FIVE_HOUR_QUOTA_MESSAGE.test(text);
  const windowQuota = status === 429 && isQuotaMessage(message)
    || Number.isSafeInteger(exitCode) && exitCode !== 0 && (status === null || status === 429)
      && typeof stderr === "string" && isQuotaMessage(stderr.match(TERMINAL_PROVIDER_429)?.[1] ?? "");
  if (windowQuota || QUOTA_MARKERS.some(has)) return mk("quota_exhausted", "explicit-quota", { checkpointRequired: true, note: "显式额度耗尽，优先于 429；只能换已授权服务，不换账户不买额度" });
  if (timedOut) return mk("timeout", "task-timeout", { retryable: true, checkpointRequired: true, note: "任务超时不是额度耗尽；保留 checkpoint 后接管" });
  if (status === 401 || status === 403 || AUTH_MARKERS.some(has)) return mk("auth_error", `auth-${status ?? "marker"}`, { checkpointRequired: true, note: "鉴权失败不重试同一服务" });
  if (status === 429 || has("retry-after") || has("rate_limit") || has("rate limit")) return mk("rate_limited", "http-429", { retryable: true, note: "暂时限流：退避 10s/30s，同服务最多重试 2 次" });
  // 只认原CLI独立错误块；正文、代码引用和成功退出中的同字串不作为配置故障证据。
  if (Number.isSafeInteger(exitCode) && exitCode !== 0 && typeof stderr === "string"
    && /^error: failed to run prompt: No model configured\.(?: Run `kimi` and use \/login to sign in, then retry; or set default_model in config\.toml\.)?(?:\r?\nSee log: [^\r\n]+)?\r?\n?$/u.test(stderr))
    return mk("unavailable", "config-model-missing", { checkpointRequired: true, note: "原CLI缺少模型配置：保留checkpoint，可切换已授权备用" });
  if (status === 502 || status === 503 || UNAVAILABLE_CODES.has(code) || has("service unavailable") || has("connection unavailable"))
    return mk("unavailable", status ? `http-${status}` : `net-${UNAVAILABLE_CODES.has(code)?code:'unavailable'}`, { checkpointRequired: true, note: "服务暂不可用：可切换已授权备用" });
  if (exitCode === 0 && !error) return mk("awaiting_review", "exit-0", { note: "正常退出仅代表可审阅，不等于功能 PASS" });
  if (Number.isSafeInteger(exitCode) && exitCode !== 0) return mk("implementation_failure", `exit-${exitCode}`, { note: "代码/编译/测试失败归实现问题，与 provider 无关" });
  return mk("unknown_error", "no-signal", { explicit: false, note: "缺少明确信号，需人工检查原始日志" });
}

const eligible = (services, name, now) => {
  const s = services?.[name];
  return !!s && s.authorized === true && s.costAuthorized !== false && s.quota !== "exhausted"
    && !['unavailable','auth_error','quota_exhausted'].includes(s.availability)
    && !(typeof s.rateLimitedUntil === "number" && s.rateLimitedUntil > now);
};

/**
 * 输入：{ currentService: "kimi"|"glm"|"codex",
 *         classification: classifyAgentOutcome 的返回值（或其 classification 字符串）,
 *         services: { [name]: { authorized, quota?: "unknown"|"ok"|"exhausted", rateLimitedUntil?, costAuthorized? } },
 *         attempts: 该任务已用尝试次数, maxAttempts: 该任务上限, now: 当前时间戳(ms),
 *         generationCap?: { used, cap }  // Momo 生成上限状态：到顶不阻塞代码任务，也不得解除 }
 * 输出 action：retry_same | switch | blocked | requires_attention | fix_locally | awaiting_review。
 * 切换必带 checkpointRequired=true；所有 blocked 只说明原因，不建议换账户/买额度/重置预算/重置任务。
 */
export function decideAgentNext({ currentService, classification, services = {}, attempts = 0, maxAttempts = 2, now = Date.now(), generationCap = null } = {}) {
  if(!SERVICE_POOL.includes(currentService)||!Number.isSafeInteger(attempts)||attempts<0||!Number.isSafeInteger(maxAttempts)||maxAttempts<1||maxAttempts>100||!Number.isFinite(now))return {action:'requires_attention',reason:'invalid-task-budget-or-service',service:null,waitMs:null,checkpointRequired:true};
  const kind = typeof classification === "string" ? classification : classification?.classification ?? "";
  const atCap = attempts >= maxAttempts;
  const backup = () => (PREFERENCE[currentService] ?? SERVICE_POOL.filter(n => n !== currentService)).find(n => eligible(services, n, now)) ?? null;
  const cap = generationCap && generationCap.used >= generationCap.cap ? { generationCapUnchanged: true } : {};
  const out = (action, reason, extra = {}) => ({ action, reason, service: currentService, waitMs: null, checkpointRequired: false, ...cap, ...extra });

  if (kind === "awaiting_review") return out("awaiting_review", "exit-0-review");
  if (kind === "safety_blocked") return out("requires_attention", "safety-policy", { note: "安全策略拦截不得通过换服务/换工具绕过" });
  if (kind === "implementation_failure") return out("fix_locally", "implementation-failure", { note: "实现失败：修复代码后重跑，不切换服务" });
  if (kind === "unknown_error") return out("requires_attention", "unknown-error", { note: "信号不足，需人工检查后再决策" });

  // 以下均为需要消耗服务尝试的类别：先过该任务 maxAttempts 预算。
  if (atCap) return out("blocked", "max-attempts-reached", { service: null, checkpointRequired: true, note: "已达该任务最大尝试次数；不换账户、不买额度、不重置预算或任务" });

  if (kind === "timeout"||kind==='rate_limited') {
    const current=services[currentService];
    if(!current||current.authorized!==true||current.costAuthorized===false||current.quota==='exhausted'||['unavailable','auth_error','quota_exhausted'].includes(current.availability)){
      const next=backup();return next?out('switch','current-service-not-authorized-or-available',{service:next,checkpointRequired:true}):out('blocked','no-authorized-service',{service:null,checkpointRequired:true});
    }
  }
  if (kind === "timeout") return out("retry_same", "timeout-checkpoint-takeover", { waitMs: 0, checkpointRequired: true, note: "保留 checkpoint 后同服务接管" });
  if (kind === "rate_limited") {
    if (attempts >= RATE_LIMIT_MAX_RETRIES) {
      const next = backup();
      if (next) return out("switch", "rate-limit-budget-exhausted", { service: next, checkpointRequired: true });
      return out("blocked", "rate-limited-no-backup", { service: null, checkpointRequired: true, note: "限流重试预算用尽且无可用授权备用" });
    }
    const until = services?.[currentService]?.rateLimitedUntil;
    const waitMs = Math.max(RATE_LIMIT_BACKOFF_MS[attempts], typeof until === "number" ? until - now : 0);
    if(!Number.isFinite(waitMs)||waitMs>60000){const next=backup();return next?out('switch','rate-limit-long-cooldown',{service:next,checkpointRequired:true}):out('blocked','rate-limit-cooling',{service:null,checkpointRequired:true});}
    return out("retry_same", "rate-limit-backoff", { waitMs,checkpointRequired:true });
  }
  if (kind === "quota_exhausted" || kind === "auth_error" || kind === "unavailable") {
    const next = backup();
    if (!next) return out("blocked", `${kind}-no-authorized-backup`, { service: null, checkpointRequired: true, note: "无已授权且健康的备用服务；不得换账户或购买额度" });
    return out("switch", `${kind}-switch`, { service: next, checkpointRequired: true });
  }
  return out("requires_attention", "unclassified", { note: "未知分类，需人工决策" });
}
