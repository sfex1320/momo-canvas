# stk3-b 主包体积修复

当前工作区基线为 `24825990`，历史对照为 `ca72a625`。主包从 **2,060,308 降到 1,836,238 字节**，减少 **224,070 字节**；满足目标 ≤1,980,000，距硬门 <2,000,000 尚有 **163,762 字节**余量。全部构建、测试和临时文件都在本工作区 G 盘；未提交、未推送。

## 改动与范围

- `src/core/agentRuntime/defaults.ts`：新增纯常量模块，逐字复制原 DEFAULT_AGENT_LIMITS；没有导入、store、副作用或新异步入口。
- `src/core/agentRuntime/preferences.ts`：默认值改从 defaults 读取，不再通过 plan 拉入规划器。
- `src/core/agentRuntime/plan.ts`：从 defaults 原样转出 DEFAULT_AGENT_LIMITS，保留原消费方入口与同一常量绑定。
- `docs/qa/stk/stk3-b/`：本 README、汇总 JSON、模块归属、退出码、原快照对照日志与截图。

第一项已达到余量目标，因此未修改 GroupNode、配字、派生能力、runner 或其他候选链路。界面、功能与使用步骤无变化，无需更改使用说明。没有新增 import() 或 async，run-task-coverage.json 无变化；防漏测试仍实际通过。没有改 Rust、依赖、打包配置、任何测试断言、体积门槛或计量方法，也未改 p18-integ-outside.json。

## 执行记录

- [x] 同机同配置构建历史对照与当前快照，记录按模块增量前30名。
- [x] 一项一测：只拆静态默认值，独立构建后已达到目标，停止扩大产品修改。
- [x] 核对旧导出、AST/桩、异步登记、启动与首次交互。
- [x] 单驱动、--normal、jobs=1、browserJobs=1，运行相关测试、tsc、构建与最后一次 --bundle-check。
- [x] 独立审查 diff，非夹具失败逐项在原快照复现，恢复修复代码并逐字节核验。

## 同机构建与每步主包字节

| 步骤 | 主包字节 | 首屏静态 JS 字节 | 相对修前 | 构建退出码 |
| --- | ---: | ---: | ---: | ---: |
| 历史对照 ca72a625 | 1,978,815 | 2,354,333 | -81,493 | 0 |
| 当前快照 24825990（修前） | 2,060,308 | 2,435,826 | 0 | 0 |
| 1：只拆 DEFAULT_AGENT_LIMITS | 1,836,238 | 2,211,756 | -224,070 | 0 |
| 最终统一验收构建 | 1,836,238 | 2,211,756 | -224,070 | 0 |

统一使用 scripts/qa/p18-integ-build.config.mjs、原 bundleReport/sourceBytes 与 hidden sourcemap；未改 manualChunks 或测试。主包归属字节总和与最终文件大小一致，W4 原门禁已核对全部 JS 产物。总 JS 从 9,234,193 到 9,238,744 字节（+4,551，拆分后的跨块导出与连接代码）；首屏静态总量同步减少224,070，并非转进启动 vendor 块。plan.ts、goalPlan.ts、mediaPromptRules.ts、storyboardPlanning.ts 在最终主包中均为0字节，规划器位于不属于 startupChunks 的按需块；静态默认值仍在启动路径。

提供的主仓报告是2,060,186字节；本机同配置复测为2,060,308（+122），本记录对照和每一步全部使用本机同轮报告，不混用数字。历史副本通过 git archive 在工作区内展开，复用 node_modules 只读链接，不安装依赖。首次历史副本漏带 integrations 的三个JSON导致准备阶段 tsc=2；补入同一 ca72a625 的 integrations 后重新完整构建=0。共享依赖的源路径因历史副本深度不同而不同，比较时只将 node_modules 内路径对齐；各字节不变，所有模块差值之和严格等于主包增量81,493。

构建命令（具体报告与 dist 在 reports/ 和 work/build-cache/stk3-b/）：

```powershell
$env:TEMP=$env:TMP=$env:TMPDIR='G:/Project/momo-wt/stk3-b/work/build-cache/stk3-b'
$env:MOMO_QA_BUNDLE_REPORT='G:/Project/momo-wt/stk3-b/work/build-cache/stk3-b/step1-production-bundle.json'
npm run build -- --configLoader runner --config scripts/qa/p18-integ-build.config.mjs --outDir work/build-cache/stk3-b/step1-dist
```

## 本轮增长前30名

历史对照 → 当前快照，完整数据及静态导入链见 [module-growth.json](module-growth.json)。

| 模块 | ca72a625 | 24825990 | 增量字节 |
| --- | ---: | ---: | ---: |
| src/core/imageCaption.ts | 0 | 10197 | +10197 |
| src/core/stickerWorkflow.ts | 0 | 7816 | +7816 |
| src/core/agentRuntime/derivedCapabilities/creativePreset.ts | 4099 | 10123 | +6024 |
| src/core/mediaPromptRules.ts | 0 | 4267 | +4267 |
| src/core/stickerPresets.ts | 0 | 3713 | +3713 |
| src/core/agentRuntime/goalContext.ts | 22163 | 25567 | +3404 |
| src/core/agentRuntime/plan.ts | 13453 | 16770 | +3317 |
| src/core/agentRuntime/taskDisplayTitle.ts | 0 | 2973 | +2973 |
| src/core/agentRuntime/storyboardPlanning.ts | 0 | 2955 | +2955 |
| src/core/agentRuntime/imageOutputOptions.ts | 0 | 2290 | +2290 |
| src/core/agentRuntime/mediaText.ts | 0 | 1908 | +1908 |
| src/core/agentRuntime/derivedCapabilities/caption.ts | 0 | 1729 | +1729 |
| src/core/imageRequestOutcome.ts | 0 | 1657 | +1657 |
| src/core/services/imageRequestOptions.ts | 0 | 1593 | +1593 |
| src/core/skillCatalog.ts | 1824 | 3394 | +1570 |
| src/core/stores/agentStore.ts | 4399 | 5873 | +1474 |
| src/core/canvasTask/textDisplay.ts | 0 | 1293 | +1293 |
| src/core/agentRuntime/mediaPromptExecution.ts | 0 | 1231 | +1231 |
| src/modules/canvas/NodeEditMenu.tsx | 28591 | 29765 | +1174 |
| src/core/modelKeys.ts | 276 | 1431 | +1155 |
| src/core/agentRuntime/planningPolicy.ts | 2683 | 3773 | +1090 |
| src/core/capability/index.ts | 2860 | 3905 | +1045 |
| src/modules/canvas/nodes/ImageNode.tsx | 2040 | 3011 | +971 |
| src/ui/Workspace.tsx | 0 | 791 | +791 |
| src/core/mockProviderPolicy.ts | 0 | 787 | +787 |
| src/core/services/imageGen.ts | 17740 | 18466 | +726 |
| src/modules/assets/AssetLibrary.tsx | 43108 | 43832 | +724 |
| src/core/agentRuntime/imageRequestLedger.ts | 12154 | 12863 | +709 |
| skills/autonomous-task-planning/SKILL.md?raw | 1366 | 2060 | +694 |
| src/core/nodeEdit.ts | 18824 | 19500 | +676 |

## 启动、面板与首次交互

| 检查 | 修前中位数 | 修后中位数 | 方法 |
| --- | ---: | ---: | --- |
| W4 首屏 | 292.1ms | 298.3ms | 各5个新上下文，无HTTP缓存/存储，画布挂载后两帧并实际点击 |
| 交错对照首屏 | 284.6ms | 286.3ms | 同一Chrome，5对新上下文交错先后顺序 |
| 首次点击打开助手 → 输入框就绪 | 317.4ms | 317.2ms | 点击实际事件到输入框挂载后两帧；只打开，不发消息 |

上述页面错误均为0；交错对照外部请求为0。W4 registration 验证真实 AgentPanel 按需入口、发送前能力注册与重复打开幂等；W4 panels 验证各类节点首次参数栏、助手首次消息、智能合成三主题/窄窗和批量放大首次入口，均通过。截图和原始测量在 ui/；没有改界面。

## 关键检查退出码

| 检查 | 退出码 | 结果 |
| --- | ---: | --- |
| 修前 test-p18-w4-bundle | 1 | 已复现2,060,308字节超门 |
| tsc | 0 | 最终源码类型检查通过 |
| 生产构建 | 0 | 最终主包1,836,238字节 |
| test-p18-w4-bundle / startup / registration / panels | 各0 | 四项实际执行通过 |
| test-run-task-coverage | 0 | 无新增异步入口，原防漏合同通过 |
| 首次交互对照脚本 | 0 | 5对冷上下文、无页面错误或外部请求 |
| 主批 --normal | 1 | 174项含tsc/build：129通过、45失败 |
| 补充检索批 --normal --skip-build | 1 | 8项新增检索＋7项驱动默认冒烟：11通过、4失败 |
| 原快照失败对照脚本 | 0 | 15个子测试均退出1，且错误签名与修后一致；不能记作测试通过 |
| 最后一次 --bundle-check --normal | 1 | 156通过、2失败、22无法静态预检；156中33项为部分静态覆盖 |

去重后实际执行180个测试：**133通过、47失败**；另tsc/build均0。47失败分为32项缺夹具与15项原快照同错误失败。没有将超时、缺夹具、静态无法预检或基线失败计作通过。驱动没有旧证据改动，最大并发1；各批均等待子进程close后再开下一批，浏览器脚本在finally等待close。未启动或重启MOMO，未跑全仓回归、真实GPU/OCR/ComfyUI/付费模型。

测试影响检索使用 rg --files scripts -g test-*.mjs 后按 stickerWorkflow/imageCaption/derivedCapabilities/preferences/agentRuntime/plan/goalPlan 搜索，并补查模块数组、resolve和AST引用，分组清单在 [test-inventory.json](test-inventory.json)。stickerWorkflow在脚本内无直接字面引用，补测其QA宿主 sticker-ui/sticker-split/stk-agent-titles-ui。AST审查确认没有单独抽取 DEFAULT_AGENT_LIMITS；plan/goalPlan函数抽取与旧白名单不需改动。完整逐项退出码见本文末表及 [test-results.json](test-results.json)。

## 原快照同错误的15项

主批结束后，只临时恢复 plan.ts/preferences.ts 为 git show 24825990 原文，串行重跑以下失败项；finally恢复修复文件，并与备份逐字节核验。未修改其他源码或测试。15项均退出1且错误签名一致，证据见 [baseline-review.json](baseline-review.json) 与 logs/baseline/。

| 测试 | 修后 / 原快照退出码 | 同一错误 |
| --- | --- | --- |
| test-agent-derived-local-chain-cutout-hybrid.mjs | 1 / 1 | ReferenceError: agentCanvasTaskTitle is not defined |
| test-agent-derived-local-chain-video.mjs | 1 / 1 | ReferenceError: agentCanvasTaskTitle is not defined |
| test-agent-derived-local-chain.mjs | 1 / 1 | ReferenceError: agentCanvasTaskTitle is not defined |
| test-agent-derived-plan.mjs | 1 / 1 | ReferenceError: agentCanvasTaskTitle is not defined |
| test-agent-derived-registry.mjs | 1 / 1 | AssertionError [ERR_ASSERTION]: 本轮完整派生目录/费用说明/参数/schema须逐字节匹配审查后的新快照 |
| test-agent-derived-write-guards.mjs | 1 / 1 | 缺失导出：canvasPng,checkImageSize |
| test-agent-media-offline-chain.mjs | 1 / 1 | ReferenceError: agentCanvasTaskTitle is not defined |
| test-agent-multi-human.mjs | 1 / 1 | 缺失导出：canvasPng,checkImageSize |
| test-agent-paid-edits-chain.mjs | 1 / 1 | ReferenceError: agentCanvasTaskTitle is not defined |
| test-agent-paid-enhance-chain.mjs | 1 / 1 | ReferenceError: agentCanvasTaskTitle is not defined |
| test-agent-paid-lighting-chain.mjs | 1 / 1 | ReferenceError: agentCanvasTaskTitle is not defined |
| test-agent-run-preset.mjs | 1 / 1 | FAIL 测试卡按ID或协议识别：估价0且跳过确认与已耗尽的API预算: page.evaluate: Error: 测试服务商尚未开启，请到设置的开发者卡片打开开关，或换一个模型 |
| test-agent-video-plan-options.mjs | 1 / 1 | unexpected dependency agentCanvasTaskTitle |
| test-codex-structured-output.mjs | 1 / 1 | AssertionError [ERR_ASSERTION]: 缺真实声明 AGENT_TEXT_LABELS |
| test-vector-parts-vision-runtime.mjs | 1 / 1 | 图片解码失败，等待 data-vr-run 超时 |

最后预检的两项失败是 test-agent-derived-write-guards 和 test-agent-multi-human，均为像素边界桩未导出 canvasPng（实际运行还报 checkImageSize），也是上述原快照同错误失败。没有为本任务修改这些无关桩、更新目录快照、放宽断言或修改排除表。

## 主仓需补跑的夹具项

本工作区实际没有 work/build-cache/agent-native-fixtures/，也没有说明中的两份 stk-fixtures 文件。只检查本工作区，不到外部项目或AppData寻找，不补造夹具。以下32项已实际运行并以1失败；需Claude在主仓提供真实历史夹具后补跑。每项的原日志在 logs/failures/。

| 测试（均退出 1） | 缺失夹具或配置 |
| --- | --- |
| test-agent-append-landing-consistency.mjs | Error: 缺少夹具：work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json |
| test-agent-append-landing-ready-entry.mjs | Error: 缺少夹具：work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json |
| test-agent-conversation-adopt-current.mjs | Error: 缺少夹具：work/agent-runs/20261018-v2-open-source/transitive-output-worker/test-transitive-output.mjs |
| test-agent-conversation-media-recovery.mjs | Error: 缺少夹具：work/agent-runs/20261018-v2-open-source/video-duration-fixture.mjs |
| test-agent-explanation-contract.mjs | Error: 缺少夹具：work/agent-runs/20261027-autonomy-native-acceptance/isolated-content-explanation/work/revision27b-fixture.json |
| test-agent-goal-answer-scope.mjs | Error: 缺少夹具：work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run3-after-answers.json |
| test-agent-goal-append-scope.mjs | Error: ENOENT: no such file or directory, open 'work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/semantic-layout-native-source-before-tools.json' |
| test-agent-goal-board-criteria.mjs | Error: 缺少夹具：work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-board-criterion.json |
| test-agent-goal-complete-race.mjs | Error: 缺少夹具：work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-complete-race.json |
| test-agent-goal-correction-segment.mjs | Error: 缺少夹具：work/agent-runs/20261102-m1-resume/fixtures/m1-correction-limit-20261103.json |
| test-agent-goal-decision-abandon.mjs | Error: 缺少夹具：work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-decision-cancel.json |
| test-agent-goal-delivery-finalization.mjs | FAIL 原44关闭账本不被新版规则重解释: 缺少夹具：work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json |
| test-agent-goal-evidence-facts.mjs | Error: 缺少夹具：work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-final.json |
| test-agent-goal-known-decision-recovery.mjs | Error: 缺少夹具：work/agent-runs/20261027-autonomy-native-acceptance/native-7-durable-run.json |
| test-agent-goal-media-evidence.mjs | Error: 缺少夹具：work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-evidence.json |
| test-agent-goal-observation-dispatch.mjs | Error: 缺少夹具：work/agent-runs/20261102-m1-resume/fixtures/m1-arrange-unknown-20261103.json |
| test-agent-goal-preflight.mjs | Error: 缺少夹具：work/agent-runs/20261027-autonomy-native-acceptance/preflight-scope.json |
| test-agent-goal-process-facts.mjs | Error: 缺少夹具：work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-process.json |
| test-agent-goal-prompt-preservation.mjs | Error: 缺少夹具：work/build-cache/stk-fixtures/dog-sticker-run.json |
| test-agent-goal-rework-eligibility.mjs | Error: 缺少夹具：work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/run-bad-blocked-rework.json |
| test-agent-goal-text-row-role.mjs | Error: 缺少夹具：work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-text-rows.json |
| test-agent-goal-tool-validate-preflight.mjs | Error: 缺少夹具：work/agent-runs/20261102-m1-resume/fixtures/m1-arrange-unknown-20261103.json |
| test-agent-local-execution-scope.mjs | Error: 缺少夹具：work/agent-runs/20261028-backlog-completion/m1/native/inspect-m1.mjs |
| test-agent-programmatic-delivery-evidence.mjs | Error: 缺少夹具：work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json |
| test-agent-prompt-context-replay.mjs | Error: ENOENT: no such file or directory, open 'work/build-cache/stk-fixtures/dog-sticker-run.json' |
| test-agent-prompt-hygiene.mjs | Error: 缺少真实狗狗表情包夹具：work/build-cache/stk-fixtures/dog-sticker-run.json |
| test-agent-reused-asset-delivery.mjs | AssertionError [ERR_ASSERTION]: 需要本次真实原生配置的脱敏目录快照 |
| test-agent-text-only-task-scope.mjs | Error: 缺少夹具：work/agent-runs/20261017-ollama-recovery/goal-original-selected-image.txt |
| test-codex-strict-adapter.mjs | Error: ENOENT: no such file or directory, open 'work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json' |
| test-negative-image-reconcile.mjs | Error: ENOENT: no such file or directory, open 'work/build-cache/agent-native-fixtures/agent-runtime.json' |
| test-p13-integration-runtime.mjs | Error: ENOENT: no such file or directory, open 'work/build-cache/parts-fixtures/real-20261106/job.fixture.json' |
| test-sticker-split.mjs | FAIL 真实Worker与主线程、不可用回退逐像素一致，输出独立复验并释放取消任务: ENOENT: no such file or directory, open 'work/build-cache/g26-fixtures/g26-transparent.png'<br>FAIL 真实2.6整图九格按对象拆分，所有非噪点块及黄色闪光逐像素保留: ENOENT: no such file or directory, open 'work/build-cache/stk-fixtures/sticker-sheet-2.6-real.png' |

另有 test-agent-initial-manual-video.mjs 未执行：第3–5行需读取工作区外 ComfyUI Python 目录中的ffmpeg和系统ffprobe，本任务禁止读取外部项目文件，留主仓执行。15项原快照失败（含预检2项）也需主仓独立处理后复跑；没有证据把它们标为本任务已修复。

## 全部逐项退出码

| 检查 / 测试 | 退出码 | 结果 |
| --- | ---: | --- |
| build | 0 | 通过 |
| test-agent-append-landing-consistency.mjs | 1 | 缺少夹具 |
| test-agent-append-landing-ready-entry.mjs | 1 | 缺少夹具 |
| test-agent-call-limit-raise.mjs | 0 | 通过 |
| test-agent-capability-coverage.mjs | 0 | 通过 |
| test-agent-cold-storage-orphans.mjs | 0 | 通过 |
| test-agent-cold-storage-persist.mjs | 0 | 通过 |
| test-agent-cold-storage.mjs | 0 | 通过 |
| test-agent-comfy-availability-guard.mjs | 0 | 通过 |
| test-agent-comfy-mapped-batch-store.mjs | 0 | 通过 |
| test-agent-comfy-mapped-store.mjs | 0 | 通过 |
| test-agent-content-scheduler.mjs | 0 | 通过 |
| test-agent-conversation-adopt-current.mjs | 1 | 缺少夹具 |
| test-agent-conversation-attachments.mjs | 0 | 通过 |
| test-agent-conversation-decision-scope.mjs | 0 | 通过 |
| test-agent-conversation-diagnostics.mjs | 0 | 通过 |
| test-agent-conversation-film-post.mjs | 0 | 通过 |
| test-agent-conversation-group-tools.mjs | 0 | 通过 |
| test-agent-conversation-media-recovery.mjs | 1 | 缺少夹具 |
| test-agent-conversation-policy-context.mjs | 0 | 通过 |
| test-agent-conversation-runtime.mjs | 0 | 通过 |
| test-agent-cost-limit-raise.mjs | 0 | 通过 |
| test-agent-ctx-capabilities.mjs | 0 | 通过 |
| test-agent-ctx-enhance-requirement.mjs | 0 | 通过 |
| test-agent-ctx-read-tool.mjs | 0 | 通过 |
| test-agent-ctx-replay.mjs | 0 | 通过 |
| test-agent-definite-rejection.mjs | 0 | 通过 |
| test-agent-derived-caption.mjs | 0 | 通过 |
| test-agent-derived-cutout.mjs | 0 | 通过 |
| test-agent-derived-evidence.mjs | 0 | 通过 |
| test-agent-derived-geometry.mjs | 0 | 通过 |
| test-agent-derived-goalrun-enhance.mjs | 0 | 通过 |
| test-agent-derived-grid-context.mjs | 0 | 通过 |
| test-agent-derived-hybrid.mjs | 0 | 通过 |
| test-agent-derived-local-chain-cutout-hybrid.mjs | 1 | 原快照同错误失败 |
| test-agent-derived-local-chain-video.mjs | 1 | 原快照同错误失败 |
| test-agent-derived-local-chain.mjs | 1 | 原快照同错误失败 |
| test-agent-derived-manual-media.mjs | 0 | 通过 |
| test-agent-derived-media.mjs | 0 | 通过 |
| test-agent-derived-models.mjs | 0 | 通过 |
| test-agent-derived-plan.mjs | 1 | 原快照同错误失败 |
| test-agent-derived-recovery.mjs | 0 | 通过 |
| test-agent-derived-registry.mjs | 1 | 原快照同错误失败 |
| test-agent-derived-video.mjs | 0 | 通过 |
| test-agent-derived-write-guards.mjs | 1 | 原快照同错误失败 |
| test-agent-explanation-contract.mjs | 1 | 缺少夹具 |
| test-agent-film-post-audio-confirmation.mjs | 0 | 通过 |
| test-agent-goal-answer-scope.mjs | 1 | 缺少夹具 |
| test-agent-goal-append-scope.mjs | 1 | 缺少夹具 |
| test-agent-goal-asset-handle-observation.mjs | 0 | 通过 |
| test-agent-goal-board-criteria.mjs | 1 | 缺少夹具 |
| test-agent-goal-catalog-scope.mjs | 0 | 通过 |
| test-agent-goal-complete-race.mjs | 1 | 缺少夹具 |
| test-agent-goal-context-budget.mjs | 0 | 通过 |
| test-agent-goal-context-continuation.mjs | 0 | 通过 |
| test-agent-goal-context-resume.mjs | 0 | 通过 |
| test-agent-goal-context-size.mjs | 0 | 通过 |
| test-agent-goal-correction-segment.mjs | 1 | 缺少夹具 |
| test-agent-goal-decision-abandon.mjs | 1 | 缺少夹具 |
| test-agent-goal-decision-correction.mjs | 0 | 通过 |
| test-agent-goal-decision-schema.mjs | 0 | 通过 |
| test-agent-goal-delivery-finalization.mjs | 1 | 缺少夹具 |
| test-agent-goal-evidence-facts.mjs | 1 | 缺少夹具 |
| test-agent-goal-integration.mjs | 0 | 通过 |
| test-agent-goal-known-decision-recovery.mjs | 1 | 缺少夹具 |
| test-agent-goal-lifecycle-host.mjs | 0 | 通过 |
| test-agent-goal-local-model-scope.mjs | 0 | 通过 |
| test-agent-goal-media-evidence.mjs | 1 | 缺少夹具 |
| test-agent-goal-model-context.mjs | 0 | 通过 |
| test-agent-goal-observation-dispatch.mjs | 1 | 缺少夹具 |
| test-agent-goal-preflight.mjs | 1 | 缺少夹具 |
| test-agent-goal-process-facts.mjs | 1 | 缺少夹具 |
| test-agent-goal-production-loop.mjs | 0 | 通过 |
| test-agent-goal-prompt-preservation.mjs | 1 | 缺少夹具 |
| test-agent-goal-rework-eligibility.mjs | 1 | 缺少夹具 |
| test-agent-goal-stop-reason.mjs | 0 | 通过 |
| test-agent-goal-supervisor.mjs | 0 | 通过 |
| test-agent-goal-text-row-role.mjs | 1 | 缺少夹具 |
| test-agent-goal-tool-validate-preflight.mjs | 1 | 缺少夹具 |
| test-agent-goal-w16f.mjs | 0 | 通过 |
| test-agent-goalrun-history.mjs | 0 | 通过 |
| test-agent-goalrun-read-tools.mjs | 0 | 通过 |
| test-agent-goalrun-replay.mjs | 0 | 通过 |
| test-agent-goalrun-strict-schema.mjs | 0 | 通过 |
| test-agent-goalrun-ui.mjs | 0 | 通过 |
| test-agent-group-adoption.mjs | 0 | 通过 |
| test-agent-group-inputs.mjs | 0 | 通过 |
| test-agent-image-count.mjs | 0 | 通过 |
| test-agent-image-edit-rework.mjs | 0 | 通过 |
| test-agent-image-output-options.mjs | 0 | 通过 |
| test-agent-image-request-dispatch.mjs | 0 | 通过 |
| test-agent-image-request-ledger.mjs | 0 | 通过 |
| test-agent-image-request-persistence.mjs | 0 | 通过 |
| test-agent-image-size-policy.mjs | 0 | 通过 |
| test-agent-image-tier-context.mjs | 0 | 通过 |
| test-agent-input-group-integration.mjs | 0 | 通过 |
| test-agent-local-execution-scope.mjs | 1 | 缺少夹具 |
| test-agent-manual-group-repeat.mjs | 0 | 通过 |
| test-agent-media-integration.mjs | 0 | 通过 |
| test-agent-media-offline-chain.mjs | 1 | 原快照同错误失败 |
| test-agent-middle-input-rebind.mjs | 0 | 通过 |
| test-agent-multi-chain.mjs | 0 | 通过 |
| test-agent-multi-human.mjs | 1 | 原快照同错误失败 |
| test-agent-multi-native.mjs | 0 | 通过 |
| test-agent-multi-parts.mjs | 0 | 通过 |
| test-agent-multi-preset.mjs | 0 | 通过 |
| test-agent-multi-text-contract.mjs | 0 | 通过 |
| test-agent-native-consumer-batch.mjs | 0 | 通过 |
| test-agent-native-image-input.mjs | 0 | 通过 |
| test-agent-native-video-frame-input.mjs | 0 | 通过 |
| test-agent-native-video-input.mjs | 0 | 通过 |
| test-agent-nested-group-output.mjs | 0 | 通过 |
| test-agent-p18-g2.mjs | 0 | 通过 |
| test-agent-paid-budget.mjs | 0 | 通过 |
| test-agent-paid-edits-chain.mjs | 1 | 原快照同错误失败 |
| test-agent-paid-edits.mjs | 0 | 通过 |
| test-agent-paid-enhance-chain.mjs | 1 | 原快照同错误失败 |
| test-agent-paid-enhance.mjs | 0 | 通过 |
| test-agent-paid-lighting-chain.mjs | 1 | 原快照同错误失败 |
| test-agent-paid-lighting.mjs | 0 | 通过 |
| test-agent-paid-models.mjs | 0 | 通过 |
| test-agent-persistent-conversation-continue.mjs | 0 | 通过 |
| test-agent-plan-resources.mjs | 0 | 通过 |
| test-agent-planning-model-context.mjs | 0 | 通过 |
| test-agent-planning-output-boundary.mjs | 0 | 通过 |
| test-agent-planreq-coverage.mjs | 0 | 通过 |
| test-agent-planreq-entry.mjs | 0 | 通过 |
| test-agent-planreq-replay.mjs | 0 | 通过 |
| test-agent-preferences.mjs | 0 | 通过 |
| test-agent-produced-group-video-frames.mjs | 0 | 通过 |
| test-agent-programmatic-delivery-evidence.mjs | 1 | 缺少夹具 |
| test-agent-project-checkpoint.mjs | 0 | 通过 |
| test-agent-prompt-context-replay.mjs | 1 | 缺少夹具 |
| test-agent-prompt-hygiene.mjs | 1 | 缺少夹具 |
| test-agent-read-output-preflight.mjs | 0 | 通过 |
| test-agent-reused-asset-delivery.mjs | 1 | 缺少夹具 |
| test-agent-rework-cas.mjs | 0 | 通过 |
| test-agent-rework-scope-preservation.mjs | 0 | 通过 |
| test-agent-routing.mjs | 0 | 通过 |
| test-agent-run-preset.mjs | 1 | 原快照同错误失败 |
| test-agent-runtime.mjs | 0 | 通过 |
| test-agent-schema-regex-support.mjs | 0 | 通过 |
| test-agent-sections-source-priority.mjs | 0 | 通过 |
| test-agent-static-text-chat.mjs | 0 | 通过 |
| test-agent-sticker-preset.mjs | 0 | 通过 |
| test-agent-storyboard-planning.mjs | 0 | 通过 |
| test-agent-task-display-title.mjs | 0 | 通过 |
| test-agent-text-only-task-scope.mjs | 1 | 缺少夹具 |
| test-agent-video-duration-contract.mjs | 0 | 通过 |
| test-agent-video-frame-batch-input.mjs | 0 | 通过 |
| test-agent-video-plan-options.mjs | 1 | 原快照同错误失败 |
| test-board-agent-cold-storage-integration.mjs | 0 | 通过 |
| test-board-agent-cold-storage-ui.mjs | 0 | 通过 |
| test-capability-meta.mjs | 0 | 通过 |
| test-codex-key-order.mjs | 0 | 通过 |
| test-codex-schema-types.mjs | 0 | 通过 |
| test-codex-strict-adapter.mjs | 1 | 缺少夹具 |
| test-codex-strict-required.mjs | 0 | 通过 |
| test-codex-structured-output.mjs | 1 | 原快照同错误失败 |
| test-image-caption-ui.mjs | 0 | 通过 |
| test-image-caption.mjs | 0 | 通过 |
| test-mock-provider-ui.mjs | 0 | 通过 |
| test-negative-image-reconcile.mjs | 1 | 缺少夹具 |
| test-onboarding-browser.mjs | 0 | 通过 |
| test-onboarding-errors.mjs | 0 | 通过 |
| test-onboarding.mjs | 0 | 通过 |
| test-p13-integ-driver.mjs | 0 | 通过 |
| test-p13-integration-runtime.mjs | 1 | 缺少夹具 |
| test-p18-w4-bundle.mjs | 0 | 通过 |
| test-p18-w4-panels.mjs | 0 | 通过 |
| test-p18-w4-registration.mjs | 0 | 通过 |
| test-p18-w4-startup.mjs | 0 | 通过 |
| test-parts-vector-runner-runtime.mjs | 0 | 通过 |
| test-run-chips-runtime.mjs | 0 | 通过 |
| test-run-flow-outcome.mjs | 0 | 通过 |
| test-run-task-coverage.mjs | 0 | 通过 |
| test-sticker-split.mjs | 1 | 缺少夹具 |
| test-sticker-ui.mjs | 0 | 通过 |
| test-stk-agent-titles-ui.mjs | 0 | 通过 |
| test-vector-parts-vision-runtime.mjs | 1 | 原快照同错误失败 |
| test-vector-structure-optimize.mjs | 0 | 通过 |
| tsc | 0 | 通过 |

## 证据与临时文件

[summary.json](summary.json) 为汇总；reports/保留4份原始归属报告，bundle-steps.json记录每步，bundle-check.json记录最后预检，logs/保留构建、批次退出、47项失败及15项原快照日志，ui/保留三主题、窄窗、首屏和首次打开助手截图。证据总量低于20MB。

临时历史副本与压缩包的清理命令被自动审批在CreateProcess前拒绝，仅返回“blocked by policy”。清理未执行、释放0字节；head-ca72a625、ca72a625.zip、head-integrations.zip仍在G盘任务缓存。未换工具或命令绕过。最终dist、历史/修前dist、测试缓存与复现脚本同样保留供主仓复核。详见 [cleanup.json](cleanup.json)。
