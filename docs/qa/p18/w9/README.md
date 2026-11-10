# P18-W9 批量放大验收

实现画布多选右键与资产库多选两处「批量放大…」入口，共用小浮层。方式和目标直接引用 EditPanels 现有定义；只创建普通图片节点、放大节点和连线，整批一次撤销。未修改 `runner.ts`、`EnhanceLocalNode.tsx`、添加栏、`canvasCenterPos`、Rust、全局设置及依赖；未提交、推送或调用外部 Agent。

批量计划使用 `nodePreviewMedia` 读取当前主图，按图片比例预留宽图/长图的结果位置，避让现有节点、同批节点及嵌套组。创建前读取尺寸期间可以关闭浮层，不会继续插入。资产先按网格建图片节点，再分别连接放大节点。

调度只调用既有 `runFlow`。重叠批次共用资源池：本地和 SeedVR2 合计 1 个、矢量 2 个、模型重绘 1 个；模型重绘沿用既有逐次预算闸和记账。单项失败继续，其原因保留在节点。已有图片变化、参数变化或需要重跑上游时停止本项，避免连带发起上游生成。用现有任务停止通道取消整批，保留已完成结果，区分运行中取消与尚未运行。

运行账本、RunChips 与标题栏运行列表显示批次进度，包含「批量放大 3/8」。完成通知统计成功/失败/取消，失败可定位；成功收录的产物合为同一资产组，保留各槽位。

## 文件

- 新增：`src/core/enhanceBatch.ts`、`src/core/enhanceBatchRuntime.ts`、`src/modules/canvas/BatchEnhancePopover.tsx`、`src/modules/canvas/batchEnhance.css`。
- 接线：`src/modules/canvas/SmartCanvas.tsx`、`src/modules/assets/AssetLibrary.tsx`、`src/modules/canvas/RunChips.tsx`、`src/core/runControl.ts`。
- 共享定义：`src/modules/canvas/EditPanels.tsx` 只给原有两组选项增加 export，未改参数面板内部行为。
- 测试：`scripts/test-enhance-batch.mjs`、`scripts/test-enhance-batch-runtime.mjs`、`scripts/test-enhance-batch-ui.mjs`、`scripts/qa/enhance-batch.{html,tsx}`、`scripts/qa/enhance-batch-runner.ts`。
- 既有测试仅补环境路径：`scripts/test-run-chips-runtime.mjs` 支持 `MOMO_QA_CACHE`；`scripts/test-enhance-worker.mjs` 支持 `MOMO_QA_CACHE/MOMO_QA_DIST`，断言未改。
- 使用说明：`docs/使用说明/MOMO超清增强-使用说明.md` 增加「7. 批量放大」。

原有已跟踪文件维持 CRLF，`git diff --check` 退出 0。

## 验证

| 检查 | 退出码 | 范围 |
| --- | ---: | --- |
| `test-enhance-batch.mjs` | 0 | 13 项：解析、参数、连线、网格、宽/长图、嵌套组、并发、重叠批次、取消与通知 |
| `test-enhance-batch-runtime.mjs` | 0 | 4 项：取消状态、失败继续、输入变化、禁止重跑上游 |
| `test-enhance-batch-ui.mjs` | 0 | 7 项完整流程＋资产入口终态补验 1 项；真实 UI、假 runFlow，无付费调用 |
| `test-run-chips-runtime.mjs` | 0 | 29 项，含真实浏览器组件、100 次进度更新的渲染隔离、布局和三主题 |
| `test-enhance-seedvr.mjs` | 0 | 28 项，隔离 HTTP/WebSocket、取消、空白输出和 Alpha；无真实 ComfyUI |
| `test-enhance-model.mjs` | 0 | 24 项，真实 runner 与隔离模型/IPC，逐张预算及记账 |
| `test-enhance-engines.mjs` | 0 | 15 项方式回归，并自动执行上述 24 项模型回归 |
| `test-enhance-visibility.mjs` | 0 | 10 项，报告、旧数据、三主题和窄窗口 |
| `test-enhance-vector.mjs` | 0 | 16 项默认离线核心测试；未加真实夹具/benchmark 参数 |
| `test-enhance-worker.mjs` | 1 | 缺 `work/build-cache/p14/upscale-fixtures/06-skydive.png`，未放宽断言 |
| `tsc --noEmit` | 0 | 最终功能代码类型检查，实际命令为本地 TypeScript CLI |
| 生产构建 | 0 | 首次 `npm run build -- --configLoader runner --outDir …`；最终代码另经 tsc 与相同参数的 Vite CLI 构建，最终 Vite 31.8 秒 |
| `run-p13-integ.mjs --bundle-check` | 0 | 150 项通过、0 失败、26 不支持、14 部分覆盖；本轮实测 2,846,350ms，仅代表打包预检 |

各目录的 `command.json` 保存实际 argv、退出码、耗时、端口和 G 盘临时目录，`command.log` 保存完整输出。汇总见 `summary.json`；界面证据见 `browser/`。QA 仅监听 1710–1719；浏览器运行器只由测试 Vite transform 注入，不进入产品路径。

`browser/browser.json` 为完整流程；`browser/browser-assets.json` 为新增的终态检查，确认 300ms 自动定位动画结束后，六个新建节点均在视口内。`browser/command-full.*` 保留完整流程命令证据。预检报告从本工作区 `work/build-cache/p13-integ/bundle-check/summary.json` 归档到 `bundle/summary.json`，不另跑一遍预检。

本任务内测试先复现再修复的边界：重叠本地/SeedVR2 批次曾同时 2 个，修正后最多 1 个；宽图结果曾覆盖右侧障碍，修正后不重叠；取消时曾把 3 个节点都写为「尚未运行」，修正后为 1 个运行中取消、2 个尚未运行。它们是本次实现的迭代记录，不是旧版软件的性能数据。

## 未验证及主仓接力

- 工作区没有 P14 真实图片夹具，`test-enhance-vector-precheck.mjs`、`test-enhance-vector-colors.mjs` 未运行；Worker 测试按原断言报告缺图。请在主仓使用真实夹具补跑这三项。
- 未运行完整回归、真实显卡、本机 ComfyUI、真实 OCR/Python、真实付费模型或原生 MOMO GUI。这些按本轮分工交由主仓/沙箱外验证。
- 浏览器批量流程为假 runner 验证，不能证明真实放大速度或质量；真实 runner 的现有离线测试另列于上表。
- 完整预检期间曾有浏览器加载超时；初次 UI 定位还修正了尺寸徽标与「进入多选模式」按钮的定位。最终结果以汇总退出码为准，不把这些失败尝试计为通过。

本轮已清理上述两个自建缓存/编译目录，释放 84.6 MiB；node_modules 条目数 27 → 27。详情见 cleanup.json；没有清理工作区、源码、用户夹具或共享依赖。
