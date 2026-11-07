# P13-W7 运行小窗与完成提示

范围：仅本工作区，由 Codex 本人执行，不调用外部服务或其他 Agent，不提交、不推送，不启动桌面 MOMO。

结论：运行小窗、拆件百分比和完成提示的专项验收通过。完整旧回归未全绿：4 项退出 1，均已在基线 `2f6083e` 重现同样的失败，保留断言并单列如下。

根因：`RunningNodes` 独有同节点任务合并逻辑；`endTask` 不将 `viewed` 任务加入通知队列，`flushRunNotifications` 也过滤已查看记录，因此面板内长任务完成没有提示。拆件批次只通过面板回调报告文字进度，没有写任务百分比。

实施计划：

- [x] 复现面板内长任务没有提示，抽取共用任务合并。
- [x] 新增监控按钮左侧小窗，独立订阅任务，实测窄窗口、表盘和侧栏避让。
- [x] 拆件按已结束件数更新百分比，保持收费结果指纹不变。
- [x] 运行新增脚本、运行窗口相关回归、快速拆件 runtime、tsc 与 build；保存汇总、失败基线对照与三主题截图。

常量：完成提示阈值 `RUN_NOTICE_MIN_MS=5000`；同轮通知沿用 650ms 合并；最多显示 3 个节点，多余项通过 `+N` 打开标题栏列表。

布局基线：当前 `.sysmon-wrap` 实际为画布右上 `top:14px;right:16+shift`。按“不移动现有控件”约束保持监控按钮位置；小窗放其左侧。

本次续跑已重新实测（2026-11-06）：基线 `2f6083e` 打开矢量面板完成 48 秒任务时通知为 0，当前为 1，文字为「矢量重建已完成 · 用时 48 秒」，无「查看」，历史已查看；4999ms 不提示、5000ms 提示，面板外保留「查看」，取消和面板内失败均不重复提示，显式批次继续合并。

嵌套路径修正（2026-11-06）：此前仅模拟引擎任务，漏掉了 `vector-editor:`（「矢量操作」）先登记、`vectorRebuild:`（「vectorRebuild」）后登记并共用 runId 的实际路径。引擎先结束、面板后结束时，最终 kind 是「矢量操作」；本轮仅补 `KIND_LABELS` 的 `矢量操作 → 矢量重建` 映射，不改合并逻辑。新增账本和真实通知/最近完成列表检查：面板内显示「矢量重建已完成 · 用时 48 秒」且无「查看」，面板外显示「矢量重建已完成」并带「查看」；引擎结束时没有提示或历史记录，面板结束后只提示一次、只记一条历史，列表名称为「矢量重建」。同样覆盖 `quick-panel:`（「高清重绘」）和 `quick-elements:`（「元素快速拆件」）的嵌套，面板内外均显示可读的「高清重绘」；面板内场景在隔离画布中挂载真实拆件面板第三步。已查看记录的列表通过现有 `runWindowRequest` 打开。

100 次进度更新：`SmartCanvas`、`SysMonitor`、小窗列表分别重渲染 0/0/0 次；对应小窗 100 次。两件本地提取的真实账本百分比为 `0 → 50 → 100`，两件状态均 `done`，前后 `quickElementFingerprint` 相同。未改指纹函数或就绪判定。

12 组布局实测：1280/1024/800/640 宽度、监控表盘收起/展开、图库/助手单开及同时打开，均不与按钮、表盘、生成栏、添加坞、视图条及面板重叠；窄处换行，空间不足时放在表盘下方。监控按钮仍为 `right:16+shift;top:14px`。三主题截图已重新生成。

浏览器验收使用真实 React 组件、画布、账本和本地 Pixel Worker；系统监控仅在隔离构建中解除原生环境显示限制，助手/图库使用同尺寸表面。未做原生桌面 GUI 验收，未调用真实收费模型。

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `src/modules/canvas/RunChips.tsx`（新增） | 最多 3 个节点、`+N` 完整列表、跨画布导航、百分比/真实计时、完整悬停名称与阶段、精确订阅及实测避让 |
| `src/modules/canvas/SysMonitor.tsx` | 在原 `.sysmon-wrap` 内挂载小窗，保留按钮和监控采样行为 |
| `src/modules/canvas/canvas.css` | 令牌配色、玻璃样式、窄处换行、键盘焦点 |
| `src/modules/shell/Titlebar.tsx` | 仅将原合并逻辑换成共用函数 |
| `src/core/runControl.ts` | 共用 `mergeRunTasks` 与 5 秒阈值，允许面板内长成功任务进入原通知合并队列；补「矢量操作」的可读名称映射 |
| `src/core/stores/uiStore.ts` | 已查看完成通知不带查看操作，显示用时，任务内部名称经 `runTaskLabel` 转为可读名称 |
| `src/core/quickElements.ts` | 仅增加百分比和阶段写入，逐件成功/失败结束后更新，保留取消及迟到守卫 |
| `scripts/test-run-chips-runtime.mjs`（新增） | 11 项账本检查与 18 项真实组件检查，包含两类嵌套任务面板内外的通知/列表、基线复现、性能计数、12 组布局与截图 |
| `scripts/qa/run-chips.html`、`scripts/qa/run-chips.tsx`（新增） | 隔离画布夹具，自动保存关闭，不读取用户数据 |
| `scripts/run-p13-runchips-regressions.mjs`（新增） | 顺序执行既有脚本；缓存副本只重定向 G 盘临时/证据目录和 QA 端口，断言保持原样；支持基线源码重放 |
| 本目录 | README、汇总 JSON、基线对比、源码摘要、5 张原专项截图及 4 张嵌套通知/列表截图 |

## 本次测试结果

| 命令/脚本 | 退出码 | 结果 |
| --- | --- | --- |
| `node scripts/test-run-chips-runtime.mjs` | 0 | 本轮 29 项通过，包含新增 8 项嵌套检查及 4 张通知/列表截图 |
| `node scripts/test-run-window.mjs` | 0 | 终态、取消、代际隔离、嵌套/批次合并、历史上限 |
| `node scripts/test-background-run.mjs` | 0 | 原画布、进度和取消归属 |
| `node scripts/test-background-stage.mjs` | 0 | 关闭视图后的录制资源与完成/取消回收 |
| `node scripts/test-quick-elements.mjs` | 0 | 快速拆件规则 |
| `node scripts/qa/run-window-visual.mjs` | 0 | 三主题 × 三宽度的完整列表、最近完成及查看提示 |
| `node scripts/test-quick-elements-runtime.mjs` | 0 | 主检查 67 项及脚本要求的文字/矢量、TIF、识图子回归全部退出 0 |
| `node node_modules/typescript/bin/tsc --noEmit` | 0 | 本轮类型检查再次退出 0；此前 build 中的 tsc 也已通过 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p13-runchips/dist` | 0 | 1229 模块，Vite 阶段 18.75 秒；保留已有混合导入和大块警告 |

本轮嵌套文案修正重新执行的门禁为专项 runtime、`test-run-window.mjs` 和 tsc，全部退出 0；其余表内结果沿用此前完整 W7 验收，本轮没有重跑构建或扩大旧回归范围。

此前完整 W7 验收中，以下 4 项当前与基线均退出 1；去除日志路径中的 `baseline` 字样和栈行列号后，完整日志一致。原测试源文件与 Git 基线统一 LF/CRLF 后摘要一致，未改断言：

| 旧脚本 | 基线 / 当前 | 同样的失败原因 |
| --- | --- | --- |
| `scripts/test-run-task-coverage.mjs` | 1 / 1 | 旧 `run-task-coverage.json` 与 P12 已有入口不一致，包括已删除 elementFlat/elementSplit 入口、新 parts/Worker 入口；没有刷新无关覆盖清单 |
| `scripts/qa/background-run.mjs` | 1 / 1 | 旧流程直接寻找未展开的「AI 识别框选」按钮，20 秒超时；当前按钮位于「更多框选方式」内 |
| `scripts/qa/run-window.mjs` | 1 / 1 | 旧归属夹具缺少登记表达式使用的 `step`，`ReferenceError: step is not defined` |
| `scripts/qa/run-window-precision.mjs` | 1 / 1 | 旧 `.qe-task-name` 入口找不到「蒙版对象」，12 秒超时；未改当前面板或旧断言 |

`scripts/qa/run-window-baseline.mjs` 是 R2 改动前历史问题的复现脚本，不作为当前回归门禁。当前导航、完整列表、最近完成和完成查看已由上表的专项/原有回归覆盖；未将四项旧失败写为通过。

## 复跑和证据

所有执行从本工作区发起，`TEMP/TMP/TMPDIR=G:/Project/momo-wt/p13-runchips/work/build-cache/p13-runchips`，`MOMO_QA_PORT=1467`，`MOMO_QA_NODE_MODULES` 使用任务给定路径；生产构建同时将 npm 缓存定向到该缓存目录。原脚本的完整输出与较多旧截图仅存在 `work/build-cache/p13-runchips/`，未复制进证据目录。

```powershell
node scripts/test-run-chips-runtime.mjs
node scripts/run-p13-runchips-regressions.mjs
node scripts/run-p13-runchips-regressions.mjs --baseline scripts/test-run-task-coverage.mjs scripts/qa/background-run.mjs scripts/qa/run-window.mjs scripts/qa/run-window-precision.mjs
```

第二、三条会如实因上述旧失败退出 1。`runtime-results.json`、`unit-results.json` 为本轮专项数据，`nested-label-results.json` 记录本轮修正的源码摘要、三项门禁及先失败后通过的证据。`regression-results.json` / `baseline-regression-results.json` 为此前完整 W7 原回归结果，`baseline-comparison.json` 保存失败一致性，`source-hashes.json` 固定此前验收的生产文件。`validation-summary.json` 保留此前完整 W7 门禁和限制。
