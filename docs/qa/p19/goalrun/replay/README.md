# 真实记录最小离线回放

输入是 `scripts/fixtures/p19-goalrun.json`。它只摘录用户给出的真实 run `agent_VP1kdlym37duaX` 原话、849×849源尺寸、错误倍率、错误产物和读取参数；没有冒充完整原始账本。

执行：`node scripts/test-agent-goalrun-replay.mjs --label=green`。本次 `TEMP/TMP/TMPDIR` 指向工作区的 `work/build-cache/p19-goalrun/replay`，`MOMO_QA_EVIDENCE` 指向本目录。

| 阶段 | 退出码 | 结果 |
|---|---:|---|
| 有效红例 `--label=red` | 1 | 并行的放大修复已使前两项通过；旧Host仍对图片读正文抛错，总控只调用1轮（要求继续至第4轮） |
| 修后 `--label=green` | 0 | 3项回放全部通过，0网络请求、0真实模型调用 |

生产链路和检查：

1. 从 `runtime.ts` AST 提取实际有限规划循环，保留动态加载的 `derivedPlanResources` 和 `derivedPlanContext`。首次模型桩输出真实错误 `factor:1`，实际规划校验拒绝；同一模型桩收到中文错误后一次校正为 `target:'4k'`。两次请求schema相同，记录为invalid/received，沿原调用次数。
2. 用历史节点的849×849输出和源尺寸执行实际 `agentDerivedOutputChecks`，明确得到“未放大：输出与原图同尺寸”；真实 `scheduleAgentRun` 将任务和run标为 `needs_review`，不当作成功。
3. 从真实Host提取 `executeTool` AST，原图片任务读取正文返回blocked；实际总控保留accepted决定和blocked工具结果。状态经过JSON保存/读取和实际 `recoverAgentRuns` 后，`decisionFeedback.source` 仍为 `persisted-tool-failure`，旧记录逐值不变。下一轮合法rework后真实调度器采用3840×3840结果，随后仍能通过实际能力信封调用排版端口，最终在合法waiting_user动作结束，没有停止目标或unknown工具结果。

隔离边界：Store持久化用内存和JSON；模型传输固定为桩；浏览器图片元数据为849×849桩；返工写节点及排版实际修改画布为窄端口。没有执行GPU、本地放大算法、真实绘画模型、原生桌面或完整最终交付。通过仅证明上述生产合同和状态链，真实4K像素质量、SVG实际产物、三分区视觉结果及complete仍需主仓/桌面验证。

`red/result.json`、`green/result.json` 保存执行结果、生产规划循环和Host工具分支SHA、输入SHA及主要状态。新增测试未修改既有断言或阈值。
