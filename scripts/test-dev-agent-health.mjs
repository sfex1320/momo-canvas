#!/usr/bin/env node
/** dev-agent-health 纯决策测试：node scripts/test-dev-agent-health.mjs（无新依赖，0 模型） */
import { strict as assert } from "node:assert";
import { classifyAgentOutcome, decideAgentNext, SERVICE_POOL } from "./dev-agent-health.mjs";

let n = 0;
const t = (name, fn) => { try { fn(); n += 1; console.log(`  PASS ${name}`); } catch (e) { console.log(`  FAIL ${name}：${e.message}`); process.exitCode = 1; } };
const ok = assert.ok, eq = assert.strictEqual;

console.log("[分类]");
t("显式 quota 优先于 429", () => {
  const c = classifyAgentOutcome({ exitCode: 1, error: { status: 429, code: "insufficient_quota", message: "" }, stderr: "" });
  eq(c.classification, "quota_exhausted"); eq(c.reason, "explicit-quota"); ok(!c.retryable);
});
t("stderr 套餐耗尽标记也判 quota", () => eq(classifyAgentOutcome({ exitCode: 1, stderr: "上游返回：套餐耗尽，请续费" }).classification, "quota_exhausted"));
t("单纯 429 是暂时限流", () => { const c = classifyAgentOutcome({ exitCode: 1, error: { status: 429 } }); eq(c.classification, "rate_limited"); eq(c.reason, "http-429"); ok(c.retryable); });
t("stdout 伪 quota 不算证据", () => eq(classifyAgentOutcome({ exitCode: 1, stdout: "文档提到 insufficient_quota 与 quota_exhausted" }).classification, "implementation_failure"));
t("exit0 只待审阅不等于 PASS", () => { const c = classifyAgentOutcome({ exitCode: 0 }); eq(c.classification, "awaiting_review"); ok(/PASS/.test(c.note) && /不等于/.test(c.note)); });
t("401/403 鉴权错误", () => { eq(classifyAgentOutcome({ exitCode: 1, error: { status: 401 } }).classification, "auth_error"); eq(classifyAgentOutcome({ exitCode: 1, error: { code: "invalid_api_key" } }).classification, "auth_error"); });
t("502/ECONNREFUSED 不可用", () => { eq(classifyAgentOutcome({ exitCode: 1, error: { status: 503 } }).classification, "unavailable"); eq(classifyAgentOutcome({ exitCode: 1, error: { code: "ECONNREFUSED" } }).classification, "unavailable"); });
t("900 秒超时不是额度耗尽", () => { const c = classifyAgentOutcome({ exitCode: null, timedOut: true }); eq(c.classification, "timeout"); ok(c.checkpointRequired); ok(!/额度/.test(c.note) || /不是额度/.test(c.note)); });
t("普通失败归 implementation_failure", () => { const c = classifyAgentOutcome({ exitCode: 2, stderr: "TypeError: Cannot read properties of undefined" }); eq(c.classification, "implementation_failure"); eq(c.reason, "exit-2"); });
t("Kimi原CLI缺模型配置归不可用并切已有授权备用", () => {
  const stderr = 'error: failed to run prompt: No model configured. Run `kimi` and use /login to sign in, then retry; or set default_model in config.toml.\nSee log: C:/Users/96311/.kimi-code/logs/kimi-code.log\n';
  const c = classifyAgentOutcome({ exitCode: 1, stderr });
  eq(c.classification, "unavailable"); eq(c.reason, "config-model-missing"); eq(c.checkpointRequired, true); eq(c.retryable, false);
  const services = { kimi: { authorized: true }, glm: { authorized: true }, codex: { authorized: true } };
  const request = { currentService: "kimi", classification: c, services, attempts: 1, maxAttempts: 3, now: 0 };
  eq(decideAgentNext(request).service, "glm");
  eq(decideAgentNext({ ...request, services: { ...services, glm: { authorized: false } } }).service, "codex");
  eq(classifyAgentOutcome({ exitCode: 1, stderr, error: { code: "content_policy" } }).classification, "safety_blocked");
});
t("模型正文与普通代码文档里的缺模型字串不算CLI错误", () => {
  const cli = 'error: failed to run prompt: No model configured. Run `kimi` and use /login to sign in, then retry; or set default_model in config.toml.';
  for (const value of [
    { exitCode: 1, stdout: cli },
    { exitCode: 1, stderr: 'const message = "No model configured";' },
    { exitCode: 1, stderr: 'README: No model configured 表示本地配置待填写' },
    { exitCode: 1, stderr: `const message = ${JSON.stringify(cli)};` },
    { exitCode: 1, stderr: `\x60\x60\x60text\n${cli}\n\x60\x60\x60` },
  ]) eq(classifyAgentOutcome(value).classification, "implementation_failure");
  eq(classifyAgentOutcome({ exitCode: 0, stderr: cli }).classification, "awaiting_review");
});
t("安全策略拦截单独分类", () => eq(classifyAgentOutcome({ exitCode: 1, error: { code: "content_policy", status: 400 } }).classification, "safety_blocked"));
t("无信号 unknown_error", () => eq(classifyAgentOutcome({}).classification, "unknown_error"));

console.log("[决策]");
const svc = (over = {}) => ({ authorized: true, quota: "unknown", ...over });
const pool = (over = {}) => ({ kimi: svc(over.kimi), glm: svc(over.glm), codex: svc(over.codex) });
const cls = (name) => ({ classification: name });

t("限流退避 10s→30s，第 3 次切备用", () => {
  eq(decideAgentNext({ currentService: "kimi", classification: cls("rate_limited"), services: pool(), attempts: 0, maxAttempts: 5, now: 0 }).waitMs, 10000);
  eq(decideAgentNext({ currentService: "kimi", classification: cls("rate_limited"), services: pool(), attempts: 1, maxAttempts: 5, now: 0 }).waitMs, 30000);
  const s = decideAgentNext({ currentService: "kimi", classification: cls("rate_limited"), services: pool(), attempts: 2, maxAttempts: 5, now: 0 });
  eq(s.action, "switch"); eq(s.service, "glm"); ok(s.checkpointRequired);
});
t("Kimi 失败优先 GLM 再 Codex", () => {
  eq(decideAgentNext({ currentService: "kimi", classification: cls("quota_exhausted"), services: pool(), attempts: 1, maxAttempts: 3, now: 0 }).service, "glm");
  eq(decideAgentNext({ currentService: "kimi", classification: cls("quota_exhausted"), services: pool({ glm: { authorized: false } }), attempts: 1, maxAttempts: 3, now: 0 }).service, "codex");
});
t("GLM 失败按可用池先 Kimi", () => eq(decideAgentNext({ currentService: "glm", classification: cls("unavailable"), services: pool(), attempts: 0, maxAttempts: 3, now: 0 }).service, "kimi"));
t("quota unknown 视为可用（仅沿授权，不当无限额度）", () => {
  eq(decideAgentNext({ currentService: "kimi", classification: cls("quota_exhausted"), services: pool(), attempts: 0, maxAttempts: 3, now: 0 }).service, "glm");
  const d = decideAgentNext({ currentService: "kimi", classification: cls("quota_exhausted"), services: pool({ glm: { authorized: false, quota: "ok" }, codex: { authorized: false, quota: "ok" } }), attempts: 0, maxAttempts: 3, now: 0 });
  eq(d.action, "blocked");
});
t("未授权/未获费用授权/已耗尽/限流中的服务不可选", () => {
  eq(decideAgentNext({ currentService: "kimi", classification: cls("auth_error"), services: pool({ glm: { costAuthorized: false }, codex: { quota: "exhausted" } }), attempts: 0, maxAttempts: 3, now: 0 }).action, "blocked");
  eq(decideAgentNext({ currentService: "kimi", classification: cls("unavailable"), services: pool({ glm: { rateLimitedUntil: 5000 } , codex: { authorized: false } }), attempts: 0, maxAttempts: 3, now: 0 }).action, "blocked");
});
t("全不可用 → blocked 且不建议换账户/买额度", () => {
  const d = decideAgentNext({ currentService: "kimi", classification: cls("quota_exhausted"), services: pool({ glm: { authorized: false }, codex: { authorized: false } }), attempts: 0, maxAttempts: 3, now: 0 });
  eq(d.action, "blocked"); ok(d.note.includes("不得换账户"));
});
t("maxAttempts 用尽 → blocked", () => {
  const d = decideAgentNext({ currentService: "kimi", classification: cls("rate_limited"), services: pool(), attempts: 3, maxAttempts: 3, now: 0 });
  eq(d.action, "blocked"); eq(d.reason, "max-attempts-reached"); ok(d.note.includes("不重置"));
});
t("超时接管保留 checkpoint", () => {
  const d = decideAgentNext({ currentService: "kimi", classification: cls("timeout"), services: pool(), attempts: 0, maxAttempts: 3, now: 0 });
  eq(d.action, "retry_same"); eq(d.waitMs, 0); ok(d.checkpointRequired);
});
t("实现失败不切换服务", () => {
  const d = decideAgentNext({ currentService: "kimi", classification: cls("implementation_failure"), services: pool(), attempts: 0, maxAttempts: 3, now: 0 });
  eq(d.action, "fix_locally"); eq(d.service, "kimi");
});
t("安全拦截 requires_attention 不绕过", () => {
  const d = decideAgentNext({ currentService: "kimi", classification: cls("safety_blocked"), services: pool(), attempts: 0, maxAttempts: 3, now: 0 });
  eq(d.action, "requires_attention"); ok(d.note.includes("绕过"));
});
t("Momo 生成 120 到顶：不阻塞代码任务也不解除上限", () => {
  const d = decideAgentNext({ currentService: "kimi", classification: cls("unavailable"), services: pool(), attempts: 0, maxAttempts: 3, now: 0, generationCap: { used: 120, cap: 120 } });
  eq(d.action, "switch"); eq(d.generationCapUnchanged, true);
  eq(decideAgentNext({ currentService: "kimi", classification: cls("awaiting_review"), services: pool(), generationCap: { used: 119, cap: 120 }, now: 0 }).generationCapUnchanged, undefined);
});
t("awaiting_review / unknown_error 不受尝试预算约束", () => {
  eq(decideAgentNext({ currentService: "kimi", classification: cls("awaiting_review"), services: pool(), attempts: 9, maxAttempts: 2, now: 0 }).action, "awaiting_review");
  eq(decideAgentNext({ currentService: "kimi", classification: cls("unknown_error"), services: pool(), attempts: 9, maxAttempts: 2, now: 0 }).action, "requires_attention");
});
t("服务池固定三家", () => eq(SERVICE_POOL.join(","), "kimi,glm,codex"));

console.log("[隐私]");
t("输出不含 raw stderr/错误原文/密钥", () => {
  const c = classifyAgentOutcome({ exitCode: 1, error: { status: 429, code: "rate_limit", message: "SECRET-MESSAGE sk-SECRET-KEY" }, stderr: "SECRET-STDERR-TRACE" });
  const d = decideAgentNext({ currentService: "kimi", classification: c, services: pool(), attempts: 0, maxAttempts: 3, now: 0 });
  ok(!JSON.stringify(c).includes("SECRET") && !JSON.stringify(d).includes("SECRET"));
});



// 根端补充：安全/授权/坏预算不能被429故障切换绕过。
t("安全优先于同时出现的quota与超时",()=>eq(classifyAgentOutcome({timedOut:true,error:{code:"content_policy",message:"insufficient_quota"}}).classification,"safety_blocked"));
t("未授权当前服务不能原地限流重试",()=>{const p=decideAgentNext({currentService:"kimi",classification:"rate_limited",services:pool({kimi:{authorized:false}}),attempts:0,maxAttempts:3,now:1});ok(p.action!=="retry_same");ok(p.checkpointRequired)});
t("坏尝试次数/未知服务必须拒绝",()=>{for(const input of [{attempts:-1},{maxAttempts:NaN},{currentService:"foreign-account"}]){const p=decideAgentNext({currentService:"kimi",classification:"rate_limited",services:pool(),attempts:0,maxAttempts:3,now:1,...input});eq(p.action,"requires_attention")}});
t("冷却过长转已有备用而非无界等待",()=>{const p=decideAgentNext({currentService:"kimi",classification:"rate_limited",services:pool({kimi:{rateLimitedUntil:3600000}}),attempts:0,maxAttempts:3,now:1});ok(p.action!=="retry_same"||p.waitMs<=60000)});

// 周额度回归：只认结构化429或非零CLI的最终独立provider错误块。
const weeklyMessage = "You've reached your weekly (7-day) usage limit. Your quota will reset when the current 7-day window ends.";
const weeklyCli = "error: failed to run prompt: provider.api_error: 429 " + weeklyMessage;
t("结构化429周额度不重试并只切已有授权备用", () => {
  for (const message of [weeklyMessage, weeklyMessage + " To continue now, purchase extra usage or upgrade your plan: https://example.invalid/quota"]) {
    const c = classifyAgentOutcome({ exitCode: 1, error: { status: 429, message } });
    eq(c.classification, "quota_exhausted"); eq(c.reason, "explicit-quota"); eq(c.retryable, false); eq(c.checkpointRequired, true);
    const request = { currentService: "kimi", classification: c, services: pool(), attempts: 1, maxAttempts: 3, now: 0, generationCap: { used: 120, cap: 120 } };
    const d = decideAgentNext(request); eq(d.action, "switch"); eq(d.service, "glm"); eq(d.checkpointRequired, true); eq(d.generationCapUnchanged, true);
    eq(decideAgentNext({ ...request, services: pool({ glm: { availability: "unavailable" } }) }).service, "codex");
    eq(decideAgentNext({ ...request, services: pool({ glm: { authorized: false }, codex: { authorized: false } }) }).action, "blocked");
    eq(decideAgentNext({ ...request, attempts: 3 }).action, "blocked");
    ok(!JSON.stringify([c, d]).includes(message) && !JSON.stringify([c, d]).includes("example.invalid"));
  }
});
t("非零CLI工具噪声后最终周额度429错误块归quota", () => {
  for (const ending of ["", "\nSee log: C:/private/SECRET-TRACE.log\n", "\r\nSee log: C:/private/SECRET-TRACE.log\r\n"]) {
    const stderr = "工具已读源码\n".repeat(300) + weeklyCli + ending;
    for (const error of [null, { status: 429 }]) {
      const c = classifyAgentOutcome({ exitCode: 1, stderr, error });
      eq(c.classification, "quota_exhausted"); eq(c.retryable, false); eq(c.checkpointRequired, true);
      const d = decideAgentNext({ currentService: "kimi", classification: c, services: pool({ glm: { availability: "unavailable" } }), attempts: 1, maxAttempts: 3, now: 0 });
      eq(d.action, "switch"); eq(d.service, "codex"); ok(!JSON.stringify([c, d]).includes("SECRET") && !JSON.stringify(c).includes(weeklyMessage));
    }
  }
});
t("周额度正文代码和非终端块不是quota证据", () => {
  for (const value of [
    { exitCode: 1, stdout: weeklyCli },
    { exitCode: 1, stderr: "README: " + weeklyCli },
    { exitCode: 1, stderr: "weekly usage quota: " + weeklyMessage },
    { exitCode: 1, stderr: "const example = " + JSON.stringify(weeklyCli) + ";" },
    { exitCode: 1, stderr: "```text\n" + weeklyCli + "\n```" },
    { exitCode: 1, stderr: weeklyCli + "\n工具后续输出" },
    { exitCode: 1, stderr: weeklyCli.replace("429", "503") },
    { exitCode: 1, error: { message: weeklyMessage } },
  ]) eq(classifyAgentOutcome(value).classification, "implementation_failure");
  eq(classifyAgentOutcome({ exitCode: 0, stderr: weeklyCli + "\nSee log: C:/private/SECRET.log\n" }).classification, "awaiting_review");
  eq(classifyAgentOutcome({ exitCode: null, stderr: weeklyCli }).classification, "unknown_error");
});
t("周额度窄识别保持普通429鉴权不可用与安全优先", () => {
  eq(classifyAgentOutcome({ exitCode: 1, error: { status: 429, message: "README: " + weeklyMessage } }).classification, "rate_limited");
  eq(classifyAgentOutcome({ exitCode: 1, error: { status: 401, message: weeklyMessage } }).classification, "auth_error");
  eq(classifyAgentOutcome({ exitCode: 1, error: { status: 503, message: weeklyMessage } }).classification, "unavailable");
  eq(classifyAgentOutcome({ exitCode: 1, stderr: weeklyCli, error: { status: 401 } }).classification, "auth_error");
  eq(classifyAgentOutcome({ exitCode: 1, stderr: weeklyCli, error: { code: "content_policy", status: 429, message: weeklyMessage }, timedOut: true }).classification, "safety_blocked");
});

console.log(process.exitCode ? `\n存在失败 ✘` : `\n全部通过 ✔（${n} 项）`);

// 五小时额度回归：完整provider文案，周期必须前后一致。
console.log("[五小时额度]");
const fiveHourMessage = "You've reached your 5-hour usage limit. Your quota will reset when the current 5-hour window ends.";
const fiveHourFullMessage = fiveHourMessage + " To continue now, purchase extra usage or upgrade your plan: https://www.kimi.com/membership/subscription?tab=quota";
const fiveHourCli = "error: failed to run prompt: provider.api_error: 429 " + fiveHourFullMessage;
t("结构化429五小时额度不重试并切已有授权GLM", () => {
  for (const message of [fiveHourMessage, fiveHourFullMessage]) {
    for (const exitCode of [null, 1]) {
      const c = classifyAgentOutcome({ exitCode, error: { status: 429, message } });
      eq(c.classification, "quota_exhausted"); eq(c.reason, "explicit-quota"); eq(c.retryable, false); eq(c.checkpointRequired, true);
      eq("resetAt" in c, false);
      const d = decideAgentNext({ currentService: "kimi", classification: c, services: pool(), attempts: 1, maxAttempts: 3, now: 0, generationCap: { used: 120, cap: 120 } });
      eq(d.action, "switch"); eq(d.service, "glm"); eq(d.checkpointRequired, true); eq(d.generationCapUnchanged, true);
      ok(!JSON.stringify([c, d]).includes(message) && !JSON.stringify([c, d]).includes("kimi.com"));
    }
  }
});
t("非零CLI最终五小时429错误块归quota并保留checkpoint", () => {
  for (const ending of ["", "\nSee log: C:/private/SECRET-TRACE.log\n", "\r\nSee log: C:/private/SECRET-TRACE.log\r\n"]) {
    for (const error of [null, { status: 429 }]) {
      const c = classifyAgentOutcome({ exitCode: 1, stderr: "工具输出\n".repeat(300) + fiveHourCli + ending, error });
      eq(c.classification, "quota_exhausted"); eq(c.retryable, false); eq(c.checkpointRequired, true); eq("resetAt" in c, false);
      const d = decideAgentNext({ currentService: "kimi", classification: c, services: pool(), attempts: 1, maxAttempts: 3, now: 0 });
      eq(d.action, "switch"); eq(d.service, "glm"); eq(d.checkpointRequired, true);
      ok(!JSON.stringify([c, d]).includes("SECRET") && !JSON.stringify(c).includes(fiveHourMessage));
    }
  }
});
t("五小时窄识别排除正文成功退出状态冲突与周期混配且安全优先", () => {
  for (const [value, expected] of [
    [{ exitCode: 1, stdout: fiveHourCli }, "implementation_failure"],
    [{ exitCode: 1, stderr: "README: " + fiveHourCli }, "implementation_failure"],
    [{ exitCode: 1, stderr: fiveHourFullMessage }, "implementation_failure"],
    [{ exitCode: 1, stderr: "const example = " + JSON.stringify(fiveHourCli) + ";" }, "implementation_failure"],
    [{ exitCode: 1, stderr: "```text\n" + fiveHourCli + "\n```" }, "implementation_failure"],
    [{ exitCode: 1, stderr: fiveHourCli + "\n工具后续输出" }, "implementation_failure"],
    [{ exitCode: 1, stderr: fiveHourCli.replace("429", "503") }, "implementation_failure"],
    [{ exitCode: 1, error: { message: fiveHourFullMessage } }, "implementation_failure"],
    [{ exitCode: 0, stderr: fiveHourCli + "\nSee log: C:/private/SECRET.log\n" }, "awaiting_review"],
    [{ exitCode: 0, stdout: fiveHourCli }, "awaiting_review"],
    [{ exitCode: null, stderr: fiveHourCli }, "unknown_error"],
    [{ exitCode: 0, error: { status: 429, message: fiveHourFullMessage } }, "rate_limited"],
    [{ exitCode: 1, error: { status: 429, message: "README: " + fiveHourFullMessage } }, "rate_limited"],
    [{ exitCode: 1, error: { status: 429, message: fiveHourMessage.replace("current 5-hour", "current 7-day") } }, "rate_limited"],
    [{ exitCode: 1, error: { status: 429, message: weeklyMessage.replace("current 7-day", "current 5-hour") } }, "rate_limited"],
    [{ exitCode: 1, stderr: fiveHourCli.replace("current 5-hour", "current 7-day") }, "implementation_failure"],
    [{ exitCode: 1, error: { status: 401, message: fiveHourFullMessage }, stderr: fiveHourCli }, "auth_error"],
    [{ exitCode: 1, error: { status: 503, message: fiveHourFullMessage }, stderr: fiveHourCli }, "unavailable"],
    [{ exitCode: 1, error: { status: 429, code: "content_policy", message: fiveHourFullMessage }, stderr: fiveHourCli, timedOut: true }, "safety_blocked"],
  ]) eq(classifyAgentOutcome(value).classification, expected);
});
console.log(process.exitCode ? `\n五小时回归存在失败 ✘` : `\n含五小时回归全部通过 ✔（${n} 项）`);
