> 2026-11-19 归档注：本任务对 `goalPlan.ts` 的修正当时未合入主仓；2026-11-18 由 ux-q 按产品决定（svgDraw 同受「禁止图片」约束、psdExport 不受媒体禁令约束）以单一来源 `agentGoalTaskScope` 重做，见 `docs/qa/ux-20261116/README.md`。

# stk5-fix：剩余回归失败收尾

基线：`e2c0303b8d31e4c624f5c237660f1865d715b77c`。仅在本工作区操作，不提交、不推送、不启动 MOMO，不修改 Rust 和任务指定的另一会话文件。

## 根因与修改

| 项目 | 根因证据与处理 |
| --- | --- |
| design-delivery-lifecycle / feed-codex-recovery / feed-known-preflight | `AgentRunFeed.tsx:34` 按需加载 `AgentPsdResults.tsx`；后者按点击动态加载 `psdExportHost` / `canvasPsdTool`。`psdExportHost:4` 的 `../stores/boardStore` 与 `canvasPsdTool:2` 的 `./stores/boardStore` 不匹配旧测试仅有的 `../../core/stores/boardStore` 桩。单个 esbuild CJS bundle 也解析动态目标，因此拉入真实 `boardStore`，报 `@xyflow/react` 缺 `applyNodeChanges/applyEdgeChanges/addEdge`。导出是实际写入边界，产品已按需加载，不属于为小判断引入重模块。三个测试补导出与失败记录清理的拒绝执行桩，保留真实 Feed、展示纯函数及原有断言。 |
| director-time-map | `capability/builtin.ts:10` 静态注册 `canvasPsdTool` → `canvasPsdTool:43` 动态加载 `psdExportHost`→ `psdExportHost:160` 动态 `bridge`；另一路 `psdExportHost:123` → `designDelivery:15` → `bridge`。随后 `bridge:185` → `runtime:74/77` → `assetReplacementHost`，造成 70 个缺失导出。测试已有模板/SVG 执行边界桩，但漏了 PSD 导出。补 `../canvasPsdTool` 能力桩，保留注册用 id/risk/schema，校验及执行均拒绝调用，不给整个运行器补假实现。修后 16 个事务、拒绝、回滚用例通过。 |
| agent-goal-w16f | 原表第 4 个场景（同时禁图、禁视频）的 `psdExport` 被非音频派生能力的统一双禁分支误拒绝；它的输出种类是 `other`。同时 `svgDraw` 是 chat 计费、vector 输出，单独禁图时错误放行。`goalPlan.ts` 将 svgDraw 与 imageGen 同受禁图约束；非媒体输出不进入媒体双禁分支。原矩阵保持全部允许/拒绝检查，禁图行补 svgDraw，PSD 在所有行仍允许，并确认 schema 确实包含两个新能力。 |
| agent-multi-runtime | 新链 `scheduler:202` → `agentTaskDisplayTitle` → `agentCanvasTaskTitle` 读取任务 goal。原任务夹具漏掉必填 goal；实测下游 after 为 blocked，错误 `Cannot read properties of undefined (reading 'match')`。只给夹具两个任务补合法中文 goal；保留 waiting_user、下游 pending、成功、两次执行及每任务仅一次提交断言。失败信息新增任务 id/status/error，便于后续定位。 |
| canvas-drag-perf-runtime | 主仓所附单跑日志首先缺 `MOMO_QA_NODE_MODULES`，并未运行断言。使用现有工具依赖后复现真实功能失败：夹具 imageGen 任务缺少必填 data，`agentRunDetailSteps` 访问 `task.data.prompt` 抛错，助手挂载后页面出错。仅补 `data:{}`，保留所有原功能、订阅和剪刀计算断言。修后 60 节点、每场景 120 帧、助手开关与两种拖动全部通过，换图/加边/成员顺序三项集成检查通过。 |

没有发现本轮允许文件为了小判断引入不必要的静态 store/运行器。没有修改另一会话的放大、VOSR、肤质、背景或 Rust 文件。界面无视觉变化；仅修复既定媒体禁止规则和测试夹具/执行边界，因此不新增界面和使用步骤。

## 断言变动说明

- w16f 禁图场景增加 svgDraw 的拒绝期望，这是更严格的授权检查；psdExport 继续走原允许断言，不删种类、不缩减矩阵。增加 schema 中包含二者的断言，防止新能力未被矩阵覆盖。
- w16f 允许/拒绝断言增加“目标 / kind”诊断信息；multi-runtime 成功断言增加任务状态与错误信息。期望值和通过条件不变。
- 其余断言及性能阈值均未修改。没有改 `scripts/qa/p18-integ-outside.json`，没有新增异步生产入口，无需变动任务覆盖登记。

## 执行环境

- 任务构建、隔离测试缓存和 TEMP/TMP/TMPDIR 在 `work/build-cache/stk5-fix` 下；驱动的共享依赖指纹缓存使用 `work/build-cache/integ-cache`，按仓库约定保留。
- QA 3540–3559；执行前已查 Windows 排除端口，该范围未被保留。
- 通过 `scripts/run-p13-integ.mjs` 导出的 `createPlan/runPlan` 单项运行，参数 `--normal --skip-build --no-cache`，jobs/browserJobs 均为 1；产物测试由同一驱动执行唯一一次生产构建。
- 不运行整套回归、`--bundle-check`、真实 GPU/ComfyUI/OCR/付费或外部网络请求，不安装或修改 node_modules。
- 测试自己的证据使用 MOMO_QA_EVIDENCE；本目录保留精简日志和汇总，避免搬入 Vite 缓存与构建产物。

## 验证结果

| 测试 | 退出码 | 结果 |
| --- | ---: | --- |
| [test-agent-design-delivery-lifecycle.mjs](logs/verified-test-agent-design-delivery-lifecycle-test-agent-design-delivery-lifecycle.log) | 1 | 缺 normal-reopen-state.json；未到构建与行为阶段 |
| [test-agent-feed-codex-recovery.mjs](logs/verified-test-agent-feed-codex-recovery-test-agent-feed-codex-recovery.log) | 0 | 真实卡片与恢复入口断言通过 |
| [test-agent-feed-known-preflight.mjs](logs/verified-test-agent-feed-known-preflight-test-agent-feed-known-preflight.log) | 1 | 打包已通过；缺 run-boot8-before-continuation.json |
| [test-director-time-map.mjs](logs/final-test-director-time-map-test-director-time-map.log) | 0 | 16 个事务与拒绝/恢复用例通过 |
| [test-agent-goal-w16f.mjs](logs/accept-test-agent-goal-w16f-test-agent-goal-w16f.log) | 0 | 503 项检查；SVG 禁图及 PSD 放行均覆盖 |
| [test-agent-multi-runtime.mjs](logs/final-test-agent-multi-runtime-test-agent-multi-runtime.log) | 0 | 6/6 用例，真实请求 0 |
| [test-canvas-drag-perf-runtime.mjs](logs/drag-fixed-test-canvas-drag-perf-runtime.log) | 0 | 四场景、三项上游集成检查全部通过 |
| [test-group-toolbar-regressions.mjs](logs/aggregate-test-group-toolbar-regressions-test-group-toolbar-regressions.log) | 0 | 五个子项均 exit 0，含拖动 |
| [test-canvas-subscription-regressions.mjs](logs/aggregate-test-canvas-subscription-regressions-test-canvas-subscription-regressions.log) | 1 | 81 PASS / 5 FAIL / 3 NOT_RUN，见下表 |
| [test-agent-run-details-ux.mjs](logs/accept-test-agent-run-details-ux-test-agent-run-details-ux.log) | 1 | 缺 real-runs-today.json |
| [test-psd-sticker-group.mjs](logs/accept-test-psd-sticker-group-test-psd-sticker-group.log) | 1 | 19 个合成用例通过；真实历史表情包夹具缺失，整体仍为 1 |
| [test-canvas-psd-layers.mjs](logs/accept-test-canvas-psd-layers-test-canvas-psd-layers.log) | 0 | 画布取层、真实像素/层级/上限检查通过 |
| [test-capability-meta.mjs](logs/accept-test-capability-meta-test-capability-meta.log) | 0 | 63 项；真实能力 44、助手 43、总控 23 |
| [test-run-task-coverage.mjs](logs/accept-test-run-task-coverage-test-run-task-coverage.log) | 0 | 2183 异步入口、280 长任务、41 beginTask、8 类重开映射及 RUNNERS 通过 |
| [test-p18-w4-bundle.mjs](logs/accept-test-p18-w4-bundle-test-p18-w4-bundle.log) | 0 | 主包 1,891,607 < 2,000,000；字节归属及按需入口通过 |

15 项指定测试中 10 项退出码 0，5 项非零；未将缺夹具、未执行或部分通过计为成功。另：

- `npx tsc --noEmit`：退出码 0（npm 仅提示既有 store-dir 环境配置将来弃用）。
- 生产 Vite 构建：退出码 0，40.9 秒；仅此一次生产构建。主包 1891607 字节，启动静态依赖合计 2267125 字节，二者未混用。
- `git diff --check`：退出码 0。
- 驱动各轮均确认 src 快照未变、没有覆盖既有跟踪证据。

完整尝试历史与最终结果分别在 [summary.json](summary.json) 的 attempts / finalTests。只按每个测试最后一次结果验收；中途桩字符串引号错误已更正，未保留失败版本。


## 拖动实测

这次是页面功能断言失败（任务缺 data），没有发生计时门偶发失败，因此没有额外做三次单独计时重跑。原脚本将 P95 作为报告值，渲染次数、每边剪刀计算及页面无错误是硬门，本轮未改这一合同。

| 场景 | 单独运行 P95 / ms | 图层组聚合内运行 P95 / ms |
| --- | ---: | ---: |
| 助手关，prompt-7 | 11.7 | 10.6 |
| 助手关，image-1 | 15.5 | 12.9 |
| 助手开，prompt-7 | 9.7 | 10.7 |
| 助手开，image-1 | 13.0 | 13.3 |

两次完整运行均为零渲染违规、零页面错误，每条边最多计算剪刀 1 次（原门 ≤2）；上游换图、新增连接和成员顺序更新均通过。原始 JSON 保存在 results/ 中。

## 未处理项与主仓补跑

工作区实际没有 `work/build-cache/agent-native-fixtures` 和 `work/build-cache/stk-fixtures`；未越界取主仓或 AppData、未制造历史夹具。需要 Claude 带真实记录补跑：

| 测试 | 缺失内容 / 待处理项 |
| --- | --- |
| design-delivery-lifecycle | `work/agent-runs/20261025-design-conversation/variant-native-resumed/normal-reopen-state.json`；该测试在读取前即停止，本轮无法证明它自身打包与后续断言通过 |
| feed-known-preflight | `work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-before-continuation.json`；新执行边界修正后打包已通过，真实快照断言未执行 |
| run-details-ux / 聚合内 run-details-browser | `work/build-cache/stk-fixtures/real-runs-today.json` |
| psd-sticker-group | `work/build-cache/stk-fixtures/corgi-group-nodes.json`；19 个合成用例通过，真实九图九字历史部分未执行 |
| 聚合内 input-group-policy-continuity | `work/agent-runs/20261019-assistant-convergence/parameter-group-chat-live-actual/returned.json`；该测试 5 项通过、1 项缺夹具失败 |
| 聚合内 goal-decision-abandon | 原聚合器标记 NOT_RUN；需 `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-decision-cancel.json` |
| 聚合内 run-feed-delivery-view | 原聚合器标记 NOT_RUN；需 `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json` 及同目录 `isolated-programmatic-delivery-evidence/work/closed44-evidence-packet.json` |
| 聚合内 scene-runner | 另一会话的 `runner.ts:55` 新引入 `isEnhanceEngineRetired`。测试按正则抽取同模块第一个 import，误选先前的 type-only AgentProviderJob，导致 `types.ts#AgentProviderJob` 桩缺该函数。失败来自另一会话新增引用与旧测试抽取的组合，不是本轮 PSD/SVG 链；按任务边界只记录，不修改 runner/types 或替身来掩盖该问题。由对应会话处理后再验 |

`canvas-subscription-regressions` 的 5 个失败为 feed-known-preflight、input-group-policy-continuity、run-details-browser、run-details-ux、scene-runner；3 个原有 NOT_RUN 为 design-delivery-lifecycle、goal-decision-abandon、run-feed-delivery-view。原聚合选择与断言均未改变，主仓补齐上述记录并处理 scene-runner 抽取后再跑该聚合。无需重复本轮已经通过且补丁与环境未变的检查。

## 修改文件

- `src/core/agentRuntime/goalPlan.ts`
- `scripts/test-agent-design-delivery-lifecycle.mjs`
- `scripts/test-agent-feed-codex-recovery.mjs`
- `scripts/test-agent-feed-known-preflight.mjs`
- `scripts/test-director-time-map.mjs`
- `scripts/test-agent-goal-w16f.mjs`
- `scripts/test-agent-multi-runtime.mjs`
- `scripts/test-canvas-drag-perf-runtime.mjs`
- `docs/使用说明/MOMO创作助手-使用说明.md`
- `docs/qa/stk/stk5-fix/`：本文、精简汇总、实际日志、拖动/PSD/聚合 JSON 与生产包归属报告。

## 临时目录交接

自动执行策略在创建进程前拒绝了清理命令，返回 `blocked by policy`。没有执行删除，也没有更换工具或命令绕过。当前保留的本轮缓存、dist、依赖扫描、运行报告及辅助脚本共 357.8 MB；释放空间 0。具体目录与大小见 [cleanup.json](cleanup.json)，需要 Claude 在允许的主仓环境按目录边界核对后清理。原始 main-*.log 与共享回归依赖缓存应继续保留；node_modules 条目数前后均为 27。

本目录证据约 1.6 MB，低于 20 MB；JSON/日志遵循现有忽略规则留在本机，交接时需随目录保留。没有执行提交或推送。
