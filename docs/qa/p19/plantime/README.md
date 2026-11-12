# P19 plantime：规划时限与重新规划

基线：`4cc00daa97ecf9e7093d0183999bc6241acfa203`（snap10）。改动只涉及前端和离线测试；未改 Rust、账户、依赖或用户数据，未提交或推送。构建、缓存、浏览器临时文件和完整测试日志均在 `work/build-cache/p19-plantime/`，QA 端口为 2460–2479。

## 行为与依据

会员规划真实记录有 71.0 秒、139.3 秒，本次在 180 秒整被旧规则中止；相同通道的后续决定曾在 183 秒正常返回。schema 由约 49.8k 增至约 60.0k 字可能影响耗时，但本轮没有进行真实耗时因果测试。因此远程会员及云端规划放宽为最多 6 分钟；Ollama、llama.cpp 保持 3 分钟。纯函数按协议判断，并扣除已用时间，不刷新原总时限。

| 项目 | 旧行为 | 本次行为及证据 |
| --- | --- | --- |
| 远程规划总闸 | 180000ms | 最多 360000ms；离线虚拟时钟下 183000ms 返回有效计划被采用，超过 360000ms 停止 |
| 本地规划总闸 | 180000ms | 保持 180000ms；creative-scope 原断言不变 |
| 超时原因 | 原生取消错误、结果未知提示 | 回执、事件、任务卡及主对话均明确“规划超时”，标注 6 分钟或实际剩余时限 |
| 费用说明 | 取消错误中常驻 | 原始记录保留“这次请求可能仍计入会员额度”，仅在“详细记录”展示 |
| 继续入口 | 无 | 未创建任务、未落图的超时/网络中断显示“重新规划” |
| 次数和预算 | 无重试入口 | 同一 run，原 goal/mode/limits/model/context；调用 1→2，需校正时 1→2→3；时间累积 |
| 用户主动停止 | 原取消/暂停文案 | 保持原样，不出现“重新规划”入口 |

重新规划复用完整 `proposeAgentGoal`，继续执行上下文、能力展开、资源、放大覆盖及 4K 要求的全部校验。裁剪冒充放大、1 倍放大仍被拒绝，然后仅在原预算内允许既有一次校正，不新增宽松通路。

原 `unknown` 规划记录不删除、不改写、不退款；只有新请求保存 `retryOf` 后，旧纯规划文本才不再阻塞执行、恢复或参数操作。已有任务、已落图、有执行/审核/工具待核对、用户主动停止不开放此入口。原三轮规划上限不变，用完后按钮禁用并说明原因。

启用本轮模型间隔时，显式重试仅放弃相同 run/board/revision/model/protocol 的原规划占位，保留冷却期；生成、审核占位不能从这里释放。只识别明确的网络传输中断（含 `stream disconnected before completion`），不把认证或计划校验错误当成网络重试。

历史记录缺少明确中断分类时，仍沿原核对流程；不根据旧“已取消”文案或耗时猜测是否为用户取消。

## 改动文件

完整逐文件清单和哈希见 [summary.json](summary.json)。主要改动：

- `src/core/agentRuntime/planningPolicy.ts`：纯时限、中断分类、显示与重试资格规则。
- `src/core/agentRuntime/runtime.ts`：明确超时、同 run 重试，保留原额度、次数、已用时间和模型/上下文检查。
- `src/core/types.ts`、`src/core/agentRuntime/planningReceipts.ts`：中断类型与新意图的 `retryOf`；既有终态仍不可改写。
- `src/core/agentRuntime/modelAdmission.ts`：只放弃原规划未知占位，保留冷却。
- `src/core/agentRuntime/{goalResume,goalRecovery,goalPreflight,goalSupervisorHost,conversationMediaTools,conversationParameterTools,conversationRecoveryTools,outputIsolation}.ts`：统一识别已显式重试接替的旧规划，其余待核对条件不变。
- `src/core/agentRuntime/agentUserStatus.ts`、`src/core/agentEngine.ts`、`src/modules/agent/AgentRunFeed.tsx`：任务卡和主对话如实解释原因，原操作区新增按钮，额度说明收进详细记录；无 CSS 或现有控件位置修改。
- `scripts/test-agent-planning-timeout.mjs`、`scripts/test-agent-planning-timeout-browser.mjs`：新增纯规则、完整生产规划/持久化/对话及真实任务卡离线测试。
- `scripts/qa/agent-test-support.mjs` 和下表列出的测试适配；未修改两个 codextest 文件或回归登记文件。
- `docs/使用说明/MOMO创作助手-使用说明.md`：补充时限、重规划与原额度说明。

## 验证与断言

逐项退出码、首次失败与复查结果见 [summary.json](summary.json)。完整日志在 `work/build-cache/p19-plantime/`，本目录仅保存小型摘要和关键截图，总量不足 1MB。

新纯规则测试覆盖远程 6 分钟、本地 3 分钟、原总时限截取、明确超时/网络原因、用户停止原文、模型冷却及拒绝释放审核占位。

新浏览器测试使用生产 Runtime、Store、主助手发送函数和 React 任务卡，只在模型传输边界提供离线响应，以虚拟时钟覆盖 183 秒、3 分钟、6 分钟。9 个场景均退出 0，包括实际点击重新规划、同一 run、原 limits、调用递增、旧记录不变、4K 校验、模型间隔、主动停止、来源变化拒绝，以及自主目标未创建任务前的重试。

已点名复跑 creative-scope、所有 planning/ctx/planreq 脚本、goalrun-ui、p19-uiint、p19-uiint-browser、p19-uiint2-review，并补跑受影响的费用授权、停止、对话、恢复、模型间隔和输出隔离测试。`npx tsc --noEmit` 和指定 G 盘输出的构建退出 0；构建原有大 chunk 提示保留。全脚本 `--bundle-check` 及桩适配问题的定点复查分别记录，unsupported/partial 只表示静态探针覆盖限制，不冒充完整执行通过。

最终统计：35 个相关脚本中 31 个退出 0，4 个缺历史夹具退出 1。全脚本打包探针首次退出 1（553 passed、4 failed、182 unsupported、88 partial）；这 4 处测试适配问题修复后的定点复查退出 0（9 passed、0 failed、2 unsupported、2 partial），已逐项核对原失败均变为 passed，无未解决的打包失败。

没有修改任何既有行为断言、放宽门槛或新增预期失败登记。每项旧测试修改理由：

| 测试适配（位于 scripts/） | 理由 |
| --- | --- |
| `qa/agent-test-support.mjs`、`test-agent-planning-output-boundary.mjs`、`test-agent-goalrun-replay.mjs`、`test-agent-local-execution-scope.mjs` | 原 Runtime 片段增加纯中断依赖与 retrySource，宿主补真实规则/绑定；断言不变 |
| `test-agent-feed-cost-consent.mjs`、`test-agent-feed-stop-during-continue.mjs`、`test-agent-feed-known-preflight.mjs`、`test-agent-goal-known-stop-resume.mjs`、`test-agent-persistent-conversation-continue.mjs`、`test-agent-run-feed-delivery-view.mjs` | 真实卡片新增静态导入，旧 Runtime 桩补导出；这些用例误调用重规划时直接抛错；断言不变 |
| `test-agent-conversation-runtime.mjs` | 提取的真实发送函数新增相对动态导入，打包目录改为实际 src/core，继续加载真实纯模块；断言不变 |

以下四项附加回归缺少历史夹具，退出 1，不记通过、不伪造夹具、不改排除登记：

| 脚本 | 本工作区缺少文件 |
| --- | --- |
| `test-agent-goal-preflight.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/preflight-scope.json` |
| `test-agent-local-execution-scope.mjs` | `work/agent-runs/20261028-backlog-completion/m1/native/inspect-m1.mjs` |
| `test-agent-run-feed-delivery-view.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json` |
| `test-agent-feed-known-preflight.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-before-continuation.json` |

本工作区的只读 `work/build-cache/agent-native-fixtures/` 仅含 `agent-runtime.json` 和 `comfy-templates.json`，不含上述文件。需要主仓补齐原夹具后补跑这四项；无需新增预期失败或排除项。

## 界面证据与剩余范围

[云白](browser/timeout-light.png)、[深空蓝](browser/timeout-dark.png)、[深邃黑](browser/timeout-black.png)、[1014×551](browser/timeout-narrow.png)。已查看四张截图：按钮位于原任务卡操作区，超时说明和按钮完整可见，无横向溢出。

未启动或重启原生 MOMO，未执行真实会员/云端、真实计费、GPU、ComfyUI、OCR/Python 或整套回归。主仓/沙箱外应以新画布补一次真实会员慢规划与超时后的显式重试，确认原生桥中断文案与额度记录；离线通过不代表真实通道耗时验收。
