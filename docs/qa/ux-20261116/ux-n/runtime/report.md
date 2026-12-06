# ux-n 第 6/7 条：媒体范围与确认后恢复

日期：2026-11-16。仅修改两份分配测试；没有修改产品代码、回归驱动、策略、模型、授权或用户数据。原失败均先复现并保存，再修正夹具并运行验证。

## 结论与根因

### 第 6 条：test-agent-goal-w16f

原测试的第一个实际失败是：原话 `不要生成图片。不要生成视频。写剧本`，kind 为 `svgDraw`，测试期望允许，实际守卫拒绝。见 `w16f-diagnostic-red.log` 中带原话及 kind 的断言。

这不是原话中的否定、引用或举例误判。原话是没有引用或示例上下文的直接双禁令。测试遗漏了后续登记的 `svgDraw` / `psdExport`：它们都经 `derivedCapabilities/index.ts` 注册为派生能力，`goalPlan.ts:46` 的现有双禁令合同会拒绝全部非音频派生种类。已有 `test-agent-goal-catalog-scope.mjs:50` 对同一原话明确要求只剩 `audioGen/prompt/note/llmText`，独立运行也通过。

`userCallLimits.ts` 只提取请求/重试次数，实际媒体禁止调用是 `goalPlan.ts` 的 `agentGoalProhibitedKinds` → `assertAgentGoalTaskScope`，本次失败不经过次数解析器；未修改两者。未据此宣称已验证任意引用/举例句式的完整自然语言语义。

改动：为四个双禁令矩阵补上这两种已登记能力；新增它们仍存在于真实计划 schema 的断言，防止通过移除种类使矩阵失去覆盖；每个种类断言附原话、已答问题和 kind。单禁令仍允许这两个 kind，未答问题与质量约束仍不施加媒体禁令，原结构化正文和来源失效断言全部保留。

### 第 7 条：test-agent-multi-runtime

原测试在等待确认后确实保持两个任务均为 `pending`，且没有执行生成。回答后的第一个 `charCard` 也确实完成；下游 `imageGen` 在提交意图生成显示名时失败，状态为 `blocked`，错误为 `Cannot read properties of undefined (reading 'match')`。详见 `multi-diagnostic-red.log` / `.summary.json` 的实际 run。

夹具省略了必填 `goal`。`AgentTaskDraft` 在 `src/core/types.ts:142` 要求 `goal: string`；真实 schema 在 `plan.ts:63` 把 goal 列入 required，真实 `validateAgentPlan` 在 `plan.ts:186` 调用 `str(t.goal, '任务目标', 500)`。而任务显示名在 `taskDisplayTitle.ts:79` 合法地读取 `goal.match(...)`。这是直接构造的不完整测试 run 绕过真实计划验证造成的失败，不是确认后调度丢失链路。

改动：给公共 task/run 和后续图片任务补目标；原六项场景、成功终态、执行两次及每任务只有一次 attempt 的断言全保留。将确认恢复用例扩展到 `parts` 和 `charCard`，另断言等待时零提交、恢复顺序严格为前置再下游、下游启动时前置已成功、两步各只有一笔完成请求且资产归属正确。失败诊断改为输出相关任务状态和错误。

## 修改文件

- `scripts/test-agent-goal-w16f.mjs`
- `scripts/test-agent-multi-runtime.mjs`

没有修改 `src/**`。用户可见行为和界面无变化；三主题、窄窗截图及原生应用验收不适用。旧画布/节点及持久化兼容性无产品变化。`changes.diff` 保存以上两份测试的实际补丁。

## 命令与证据

每个命令显式设置 TEMP/TMP/TMPDIR 为 `G:/Project/momo-wt/ux-m/work/build-cache/ux-n/tmp`。证据全部位于本目录；运行时测试的 MOMO_QA_CACHE 为本目录 `cache`，相关测试的 MOMO_QA_EVIDENCE 分别为本目录 `human` / `catalog`。测试运行中仍沿用测试自身位于 G 盘的缓存设置。

| 验证 | 退出码 | 耗时秒 | 结果 | 日志/结果 |
| --- | ---: | ---: | --- | --- |
| `node scripts/test-agent-goal-w16f.mjs` 原样 | 1 | 0.435 | 原失败复现 | `w16f-original-red.log` / `.result.json` |
| `node scripts/test-agent-multi-runtime.mjs` 原样 | 1 | 0.372 | 5 通过、1 失败 | `multi-original-red.log` / `.result.json` / `.summary.json` |
| `node scripts/test-agent-goal-w16f.mjs` 补诊断 | 1 | 0.556 | 定位双禁令下 svgDraw 的过时期望 | `w16f-diagnostic-red.log` / `.result.json` |
| `node scripts/test-agent-multi-runtime.mjs` 补诊断 | 1 | 0.537 | 定位缺失 goal 引发的下游标题异常 | `multi-diagnostic-red.log` / `.result.json` / `.summary.json` |
| `node scripts/test-agent-goal-w16f.mjs` 修后 | 0 | 0.581 | 504 检查通过、网络 0 | `w16f-green.log` / `.result.json` |
| `node scripts/test-agent-multi-runtime.mjs` 修后 | 0 | 0.496 | 6 通过、0 失败、真实请求 0 | `multi-green.log` / `.result.json` / `.summary.json` |
| `node scripts/test-agent-multi-human.mjs` | 0 | 0.896 | 实际人工确认逻辑 16 项通过 | `multi-human.log` / `.result.json`、`human/summary.json` |
| `node scripts/test-agent-goal-catalog-scope.mjs` | 0 | 0.982 | 范围、目录及 schema 合同 324 项通过 | `goal-catalog-scope.log` / `.result.json` |
| `git diff --check -- scripts/test-agent-goal-w16f.mjs scripts/test-agent-multi-runtime.mjs` | 0 | 见对应 JSON | 无空白错误 | `diff-check.log` / `.result.json` |

所有红/绿运行的完整耗时以对应 `.result.json` 为准。没有 skip、删除用例、放宽业务成功断言或新增预期失败；没有运行整套回归、真实模型、付费媒体、用户软件或桌面控制。仅测试夹具变化，未重复执行项目类型检查/构建。测试内存打包未产生需要保留的本轮编译副本；日志和汇总保留供主 Agent 独立复核。

工具说明：apply_patch 对本证据文件的新建返回无诊断的工具共性错误；主 Agent 已确认不是权限或策略拒绝，指示使用允许根内 PowerShell 写入此报告。
