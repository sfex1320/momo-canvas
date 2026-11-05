# R1b 修正与验收

2026-11-03。主仓直接修复；无委派、嵌套 Agent、提交、推送、分支、worktree、桌面软件启动/重启或 Rust 修改。仅使用原 QA Vite `http://[::1]:1430`，不关闭它。构建、浏览器临时目录及中间文件均在 G 盘。

## 复现与根因

本轮先在未修改代码上独立运行四项，全部 exit=1。完整日志位于 `work/build-cache/background-run-r1b/baseline/`，修改前文件快照在同目录的 `../before/`。没有把用户已有未提交内容当成本轮修改。

| 项目 | 复现证据与根因（行号为修正后定位） | 修正 |
| --- | --- | --- |
| 设备报告/控件 | `structured-device-ui.log`：本机首先在第 18 行设备控件 `/CPU/` 断言失败，实际 `innerText=''`，尚未运行到报告断言。`src/core/backgroundSession.ts:13` 原来每次挂载都按节点键复用全部状态；重挂载仍拿旧草稿/步骤，在控件更新后重绘出旧展开态。设备报告依附的 `candidate.structured.compute` 本身仍在草稿中，不伪称字段已被引擎删除。 | `backgroundSession.ts:17`：仅有在途任务时接回；空闲重新读取权威草稿。既有报告仍从实际 `compute` 展示，未伪造 CPU/GPU。补充验证检查空闲重挂载和在途部件调节重挂载后的报告、任务开始时间。 |
| 竖图/宽条 | `test-vector-rebuild-ui.log`：两种舞台均 `838/558.65625`。`VectorRebuildPanel.tsx:289` 的 `fixtureRef` 与 `:278` 的舞台 `fit` 被同节点旧会话保留，换预设仍拿 480×320 的原始草稿。 | 空闲挂载建立新视图会话，源宽高和等比测量随实际草稿重建；未修改 T3 断言。 |
| 权威终态 | `test-vector-rebuild-ui-actions.log`：A14/A15 稳定超时。`VectorRebuildPanel.tsx:319` 原重开在 working 时直接跳过读取；`:355` 的权威订阅又因旧 `runAbort.current` 非空退出。即使终态已落库也一直显示 running。 | 重开仍读草稿；订阅建立立即核对，按同画布/节点/草稿身份及更高操作版本认领终态，终止过期等待、清运行登记/锁。旧动作 finally 和迟到结果经信号身份、AbortSignal 防止影响新任务。 |
| 应用/撤销取消 | A4/A9 的旧失败分别是关闭未 abort、关闭后撤销次数为 1，符合 R1 新语义；但 `VectorRebuildPanel.tsx:672` 原撤销没有检查 action signal，显式取消时模块迟到仍可能撤销。 | 关闭继续一次；应用返回与撤销各异步边界检查取消信号，取消后不迟到应用/撤销；保留原来源、CAS、切板守卫。 |
| 重复元素入口 | `canvas-hotkeys.log`：第 2、3 轮快速拆件找不到 `.qe-dialog`，海报按钮也找不到。`src/modules/canvas/LayerEditor.tsx:18` 上次 mode=poster 被无任务的组件外会话继续复用，快速拆件入口实际直接显示海报。 | 无任务时重建入口状态，有任务才接回；本轮未改 LayerEditor。模板管理未复现失败，基线及最终三轮均通过，没有为单次历史超时增加猜测性修改。 |
| 导航按钮粗外框 | `Titlebar.tsx:652` 已使用 `.icon-btn.on`，但点击/键盘交替后触发浏览器默认 focus-visible 外框；原 `shell.css:1527` 无局部焦点规则。 | `shell.css:1528` 取消系统外框，`:1529` 仅为键盘焦点保留 1px 令牌色提示；展开态沿用既有 `.icon-btn.on` 的文字/柔和背景。 |

## 测试合同调整

仅修改用户允许的两份测试文件。未删除任何既有检查。

| 测试 | 旧断言 → 新断言 | 理由 |
| --- | --- | --- |
| uiStore 字段/setter/进入清 mediaEdit | 只匹配 `set({vectorRebuildNodeId:id,mediaEdit:null})` → 匹配先 `rememberMediaEdit` 再返回 `mediaEdit:null` 的实际函数式 setter | R1 保留编辑会话后清当前入口，清空行为未变；保留字段及清空检查。位置：`scripts/test-vector-rebuild-ui.mjs:68`。 |
| A4 | 关闭即 abort、提交 0 次 → 关闭信号未 abort，重开后同一应用提交 1 次，调用次数仍为 1 | R1 关闭只收起；应用可以后台完成，核心来源/CAS 守卫继续生效。新增 A4b：关闭后经真实运行控制显式取消，再放行迟到结果，提交必须为 0。位置：`scripts/test-vector-rebuild-ui-actions.mjs:307`、`:315`。 |
| A9 | 关闭后模块返回，撤销 0 次 → 关闭后模块返回，撤销 1 次，重开不重复 | 已发起操作在原画布内完成，与应用行为一致。新增 A9b：显式取消后模块迟到，撤销必须为 0。A10 切板拒绝与 A11 正常只撤销一次保留。位置：同文件 `:335`、`:342`。 |
| A14/A15 超时桩 | 原桩只在 `cancelVectorRebuild` 被关闭调用时才排入终态 → `setStaleFailure` 独立模拟核心超时落库 | 关闭不再调用取消，因此旧桩不会产生它声称模拟的超时。只改桩的触发条件，保留 450ms 时序、权威落库与通知；A14/A15 整个测试正文和断言未改。位置：同文件 `:212`。 |
| 关闭按钮文案检查 | 源码须包含“关闭并取消当前任务” → 须包含“关闭面板，任务在后台继续” | 与 A4/A9 同一关闭语义修正；同步修复 `VectorRebuildPanel.tsx:1123` 残留 tooltip，不为保留旧静态断言继续向用户显示错误说明。位置：`scripts/test-vector-rebuild-ui.mjs:94`。 |

## 最终回归

完整清单、每条退出码、时间与日志路径记录在 [test-results.json](test-results.json)。该记录包含生产代码和两份测试的 SHA256，检查最终产物与该代码一致。普通回归无额外模型调用；浏览器执行使用真实组件/Worker，外部媒体服务使用隔离 HTTP/宿主协议。

<!-- R1b-results:start -->
最终清单 **40/40 exit=0**；关闭文案修正后，类型检查、构建和**全部浏览器测试整套 18/18 exit=0**。`structured-adjust` 在最终源码上再次连跑三次。非浏览器计算代码在两阶段之间未变化，未机械重复耗时拟合矩阵。原始两阶段日志与指纹分别保留在 [matrix-results.json](matrix-results.json)、[final-ui-results.json](final-ui-results.json)。

| 命令 | 退出码 | 最终适用日志 |
| --- | --- | --- |
| `npx tsc --noEmit` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final-ui/01-d.log) |
| `npm run build` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final-ui/02-d.log) |
| `node scripts/test-background-run.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final/03-test-background-run.log) |
| `node scripts/test-background-stage.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final/04-test-background-stage.log) |
| `node scripts/qa/background-run.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final-ui/03-background-run.log) |
| `node scripts/test-hotkeys.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final/06-test-hotkeys.log) |
| `node scripts/qa/canvas-hotkeys.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final-ui/04-canvas-hotkeys.log) |
| `node scripts/test-quick-elements.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final/08-test-quick-elements.log) |
| `node scripts/test-poster-initialization.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final/09-test-poster-initialization.log) |
| `node scripts/test-poster-pipeline.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final/10-test-poster-pipeline.log) |
| `node scripts/test-poster-recognition.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final/11-test-poster-recognition.log) |
| `node scripts/test-scene-runtime.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final/12-test-scene-runtime.log) |
| `node scripts/test-scene-runner.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final/13-test-scene-runner.log) |
| `node scripts/test-scene-jobs.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final/14-test-scene-jobs.log) |
| `node scripts/test-edit-resolution-compose.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final/15-test-edit-resolution-compose.log) |
| `node scripts/test-director-visual-review.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final/16-test-director-visual-review.log) |
| `node scripts/test-director-budget-freeze.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final/17-test-director-budget-freeze.log) |
| `node scripts/test-vector-structured-simplify.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final/18-test-vector-structured-simplify.log) |
| `node scripts/test-vector-svg-structure.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final/19-test-vector-svg-structure.log) |
| `node scripts/test-vector-svg-audit.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final-ui/05-test-vector-svg-audit.log) |
| `node scripts/test-vector-structured-client.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final/21-test-vector-structured-client.log) |
| `node scripts/test-vector-structured-panel.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final/22-test-vector-structured-panel.log) |
| `node scripts/test-vector-structured-checkpoint.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final/23-test-vector-structured-checkpoint.log) |
| `node scripts/test-vector-structured-refit.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final/24-test-vector-structured-refit.log) |
| `node scripts/test-vector-rebuild-ui.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final-ui/06-test-vector-rebuild-ui.log) |
| `node scripts/test-vector-rebuild-ui-actions.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final-ui/07-test-vector-rebuild-ui-actions.log) |
| `node scripts/test-vector-rebuild-lifecycle.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final-ui/08-test-vector-rebuild-lifecycle.log) |
| `node scripts/test-vector-rebuild-core.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final-ui/09-test-vector-rebuild-core.log) |
| `node scripts/qa/structured-device-ui.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final-ui/10-structured-device-ui.log) |
| `node scripts/qa/vector-svg-audit-flow.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final-ui/11-vector-svg-audit-flow.log) |
| `node scripts/qa/vector-slim.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final-ui/12-vector-slim.log) |
| `node scripts/qa/ui-fixes.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final-ui/13-ui-fixes.log) |
| `node scripts/qa/asset-comfy-layout.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final-ui/14-asset-comfy-layout.log) |
| `node scripts/test-comfy-branches.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final/34-test-comfy-branches.log) |
| `node scripts/test-comfy-controls-ui.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final-ui/15-test-comfy-controls-ui.log) |
| `node scripts/test-comfy-execution.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final/36-test-comfy-execution.log) |
| `node scripts/test-comfy-input-map.mjs` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final/37-test-comfy-input-map.log) |
| `node scripts/qa/structured-adjust.mjs #1` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final-ui/16-structured-adjust.log) |
| `node scripts/qa/structured-adjust.mjs #2` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final-ui/17-structured-adjust.log) |
| `node scripts/qa/structured-adjust.mjs #3` | 0 | [日志](../../../../work/build-cache/background-run-r1b/final-ui/18-structured-adjust.log) |

额外执行 `node work/build-cache/background-run-r1b/check-resume.mjs`，exit=0：空闲重挂载的实际设备报告保留；在途部件调节重挂载接回同一任务/开始时间，完整设备报告仍相同，见 [补充结果](resume/report.json) 与 [接回截图](resume/resumed-report.png)。

构建保留已有大 chunk / 动静态 import 提示，退出码为 0；未改打包策略。源码差异及原断言逐字核对见 [changes.patch](changes.patch)、[source-review.json](source-review.json)。
<!-- R1b-results:end -->

## 视觉与补充验证

运行导航九张原图为上级目录 `running-{light,dark,black}-{1024,1280,1440}.png`，已逐项汇总检查 [三主题三宽度标题栏对照](navigation-contact.png)。设备与调节截图在 [device](device/)，画布快捷键完整结果在 [hotkeys](hotkeys/)。

补充脚本首轮 exit=1：裸路径动态 import 未复用 QA 页面已加载的 Vite/HMR 模块 URL，读到了另一份空运行 store，因而“存在部件调节任务”断言失败。脚本随后改为导入页面实际加载的资源 URL，并等待旧 DOM 确实卸载，再检查接回；重跑 exit=0。没有为此修改产品代码或指定回归脚本。首轮日志保留在 `work/build-cache/background-run-r1b/resume-first.log`，最终日志为同目录 `resume.log`。

## 改动文件

- `src/core/backgroundSession.ts`：按真实在途任务接回；空闲新视图不继承旧状态和引用。
- `src/modules/canvas/VectorRebuildPanel.tsx`：权威终态同步、过期动作隔离、撤销取消检查及应用返回检查。
- `src/modules/shell/shell.css`：运行导航焦点样式。
- `scripts/test-vector-rebuild-ui.mjs`：更新 uiStore setter 正则及与新关闭合同一致的文案检查。
- `scripts/test-vector-rebuild-ui-actions.mjs`：A4/A9 新合同与显式取消反例；超时桩独立落库。
- `docs/qa/background-run-20261103/README.md`、本目录：修正报告与证据；指定 QA 还按原脚本默认路径刷新截图/JSON，未修改其他源码。

## 未验证与未处理

- **未验证**：原生 MOMO GUI、发行包同步、真实付费生图/视频、真实 GPU 硬件执行、原生外部导出工具。构建通过不充当这些能力验收。
- 用户列出的四个既有失败脚本不在本轮修改/修复范围：`test-director-persistence.mjs`、`test-director-delivery.mjs`、`test-director-prompt-persistence.mjs`、`test-comfy-catalog-sync.mjs`，本轮未运行，不宣称通过。
- 没有新增/删除二进制资源，没有清理其他任务缓存；保留用户所有前序改动。
