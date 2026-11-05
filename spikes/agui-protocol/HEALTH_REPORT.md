# 开发协调健康决策报告（2026-10-18）

- 新增 `scripts/dev-agent-health.mjs`（103 行，纯函数：不启动进程/不联网/不收费）导出 `classifyAgentOutcome` 与 `decideAgentNext`；测试 `scripts/test-dev-agent-health.mjs` **25/25 PASS**（`node scripts/test-dev-agent-health.mjs`，node:assert，无新依赖，0 Momo 生成）。
- 输入类型：`classifyAgentOutcome({ exitCode, timedOut, error:{status,code,message}, stderr, stdout })`——**stdout 永不参与判定**（文档/模型回复提到 quota 不算证据，已测）；`decideAgentNext({ currentService, classification, services:{name:{authorized,quota:"unknown"|"ok"|"exhausted",rateLimitedUntil,costAuthorized}}, attempts, maxAttempts, now, generationCap? })`，classification 传前者返回值或字符串均可。
- 分类优先级：timeout（非额度耗尽，checkpoint 接管）＞ 显式 quota_exhausted/insufficient_quota/套餐耗尽（优先于 429）＞ safety_blocked（requires_attention，禁绕过）＞ 401/403 auth ＞ 429 限流（退避 10s/30s、同服务最多 2 次）＞ 502/503/连接不可用 ＞ exit≠0 → implementation_failure（不污蔑 provider）＞ exit0 → awaiting_review（≠功能 PASS）＞ unknown_error。
- 决策：切换必带 `checkpointRequired:true`；备用顺序 kimi→glm→codex、glm→kimi→codex；候选须 `authorized && costAuthorized!==false && quota!=="exhausted" && rateLimitedUntil<=now` 且任务 attempts<maxAttempts；quota unknown 沿既有任务授权可用、不视为无限额度；全不可用/预算用尽 → `blocked`（说明原因，不建议换账户/买额度/重置预算或任务）；Momo 生成 120 到顶不阻塞代码任务，输出 `generationCapUnchanged:true` 且绝不建议解除上限。
- 隐私：输出仅含分类/原因码/服务/退避毫秒/checkpoint 标志与固定中文说明；raw stderr/stdout/错误原文/密钥投毒验证零泄漏。
- 未验证（如实）：未接入根端真实队列/健康日志、未跑真实服务故障注入；类型检查未跑全量 tsc（本文件为纯 JS .mjs，无 TS 依赖）。
