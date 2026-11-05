# P10c2 拆件面板渲染隔离

基线为 `13ae4fb` 加工作区已接受的 P10a/P10b 未提交补丁。仅改界面与 QA；保留所有原有改动，不改 core、Rust、Python、依赖、AGENTS.md，不提交、不推送、不启动 MOMO、不请求真实模型。

## 结果

- [x] 改前隔离测量。
- [x] 行、状态栏、②③工具栏、预览区拆分；保持原 DOM 文案、aria-label、类名、data 属性和弹窗/拖动/选择行为。
- [x] 改后测量：弹窗、单行勾选、拖动勾选 P95 ≤16ms；单行勾选只提交1个 PartRow；5次进度只提交5次 PartsStatusBar，父面板和行均为0。
- [x] 已执行可安全运行的回归并归档；整体未全绿，缺失资料与越界旧入口明确阻塞。

重绘中切换4K原图/素材预览的 P95 仍为 32.20ms；这一项尚未低于16ms。慢帧发生在预览切换路径，行提交已为0；本轮未单独跟踪图片解码/绘制，不能将剩余成本归因于核心像素算法。

## 测量方法

在隔离 Vite + Chromium 开发构建中使用3840×2160总稿、10个已就绪件；总稿 PNG data URL 长度为 11154506 字符。模型及秒级进度是确定性本地桩；所有外网请求拦截，实际为0。无生产埋点。

QA 页在 React 加载前注入 `__REACT_DEVTOOLS_GLOBAL_HOOK__.onCommitFiberRoot`，只统计实际执行的函数 Fiber（PerformedWork，并排除与上次提交同一 Fiber 引用的复用子树）。计数按组件名和行ID保存；Vite 对新 memo 内部函数的数字后缀仅在 QA 中归一化。弹窗内部异步挂载提交也纳入组件统计。

交互帧时间指同一显示帧内，从真实输入事件捕获开始，到 React 事件处理、同步提交、强制样式/布局结束的主线程工作量之和，排除等待 vsync。不是屏幕刷新间隔或完整GPU呈现延迟。表中秒级进度场景无输入，帧样本为0，仅用于提交隔离断言。基线在改生产代码前测量；预热、视口1440×1000、素材与动作顺序一致。

| 场景 | 改前中位/P95 ms | 改后中位/P95 ms |
|---|---:|---:|
| 逐件弹窗开合（12轮） | 10.80 / 20.40 | 6.85 / 13.90 |
| 单行勾选（1次） | 10.80 / 10.80 | 6.20 / 6.20 |
| 拖动勾选10行 | 8.50 / 13.90 | 3.90 / 8.50 |
| 全选/反选（10轮） | 9.00 / 10.40 | 8.05 / 9.20 |
| Shift 合并选择10件 | 7.40 / 8.50 | 4.05 / 5.10 |
| 秒级进度（5次；无输入） | 0.00 / 0.00 | 0.00 / 0.00 |
| 重绘中切换预览（12次） | 7.80 / 38.30 | 4.55 / 32.20 |

原始数据：[改前 JSON](panel-perf-before.json)、[改后 JSON](panel-perf-after.json)、[改前日志](panel-perf-before.log)、[改后日志](panel-perf-after.log)。JSON 保留每帧样本、各组件/行实例计数、源文件 SHA256 和目标判定。改前 progressRows 目标已按父组件实际提交×10补算；原始日志保留最初尚未拆出 PartRow 时的默认0判定，原始Hook计数与帧样本没有改动。

## 行的工作量

改前行没有独立 React 组件，不能把它伪称为 PartRow 提交；下表改前为实际父组件提交次数×10个内联行的渲染工作量，改后为 Hook 直接观察到的 PartRow 提交总数。全选/反选确实改变全部10件，因此仍需提交所有受影响行。

| 场景 | 改前内联行渲染工作量 | 改后 PartRow 提交总数 |
|---|---:|---:|
| 逐件弹窗开合（12轮） | 240 | 24 |
| 单行勾选（1次） | 10 | 1 |
| 拖动勾选10行 | 100 | 10 |
| 全选/反选（10轮） | 200 | 200 |
| Shift 合并选择10件 | 100 | 10 |
| 秒级进度（5次；无输入） | 50 | 0 |
| 重绘中切换预览（12次） | 130 | 0 |

## 各组件提交次数

单元格为“改前 / 改后”；0可表示未挂载、尚未拆出该组件或没有提交。原父组件内联的预览、工具栏、状态文字成本已包含在 QuickElementsPanel 中。I 为现有图标内部的函数组件名。

| 组件 | 弹窗开合 | 单行勾选 | 拖动勾选10行 | 全选/反选 | Shift 合并选择10件 | 秒级进度 | 重绘中切换预览 |
|---|---:|---:|---:|---:|---:|---:|---:|
| I | 492 / 252 | 12 / 2 | 120 / 20 | 240 / 220 | 120 / 20 | 60 / 0 | 156 / 11 |
| IcChevronD | 96 / 96 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| IcClose | 36 / 36 | 1 / 1 | 10 / 10 | 20 / 20 | 10 / 10 | 5 / 0 | 13 / 11 |
| IcLayers | 96 / 72 | 1 / 0 | 10 / 0 | 20 / 0 | 10 / 0 | 5 / 0 | 13 / 0 |
| IcMaskAuto | 12 / 12 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| IcSparkles | 12 / 12 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| IcTrash | 240 / 24 | 10 / 1 | 100 / 10 | 200 / 200 | 100 / 10 | 50 / 0 | 130 / 0 |
| InfoTip | 36 / 12 | 1 / 1 | 10 / 10 | 20 / 20 | 10 / 10 | 5 / 0 | 13 / 0 |
| ModelPicker | 12 / 12 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| NumberInput | 48 / 48 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| PartConfigFields | 12 / 12 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| PartItemPopover | 12 / 12 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| PartMaskControls | 12 / 12 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| PartMaskPreview | 12 / 12 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| PartRow | 0 / 24 | 0 / 1 | 0 / 10 | 0 / 200 | 0 / 10 | 0 / 0 | 0 / 0 |
| PartSheetTextControls | 24 / 24 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| PartTextControls | 12 / 12 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| PartsListToolbar | 0 / 0 | 0 / 1 | 0 / 10 | 0 / 20 | 0 / 10 | 0 / 0 | 0 / 0 |
| PartsModeSwitch | 24 / 0 | 1 / 0 | 10 / 0 | 20 / 0 | 10 / 0 | 5 / 0 | 13 / 0 |
| PartsPopover | 12 / 12 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| PartsPreview | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 10 | 0 / 0 | 0 / 11 |
| PartsStatusBar | 0 / 0 | 0 / 1 | 0 / 10 | 0 / 20 | 0 / 0 | 0 / 5 | 0 / 2 |
| PopLayer | 36 / 36 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| PopSelect | 96 / 96 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| PosterPlanOverlay | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 7 / 6 |
| QuickElementsPanel | 24 / 24 | 1 / 1 | 10 / 10 | 20 / 20 | 10 / 10 | 5 / 0 | 13 / 11 |

## 内存与实现

同一秒级任务及预览交互段前后，强制GC后的JS堆增量：改前 149688 bytes，改后 131920 bytes。这里只证明该短场景没有明显残留增长，不宣称整应用内存占用或模型流程内存已降低。

- PartRow 使用 React.memo，只接收本件引用、必要标量和 useCallback 稳定事件桥；勾选时不克隆未改变的件。悬停删除仍只由CSS处理。
- PartsStatusBar 直接以字符串 selector 订阅现有 useRunTasks 的 quick-panel 进度；移除父面板后台会话中的 progress 广播，不新增全局store或计时器。selector 不返回新对象。
- PartsStepToolbar、PartsListToolbar 和 PartsPreview 独立 memo；预览缓存只含叠框字段，不复制图片/结果引用，勾选不刷新预览。PartsModeSwitch 加 memo，接口不变。
- PlanarStep、AssembleStep、ExportStep 和各Popover沿用已接受基线接口。未改CSS；没有运行时测试选择器改动。

## 测试同步与运行边界

仅同步3个历史测试包装器的端口：test-parts-p5b-suite、test-parts-p6b-suite、test-parts-p6c-suite 改为读取 MOMO_QA_PORT，缺省仍保留原端口；P5b 的启动参数和就绪URL同步。原因是原硬编码1489/1486/1488会违反本任务1434隔离要求。没有其他现有测试逻辑或选择器修改。

指定的 G:/Project/momo-wt/tmp/p10c2 写探针被当前沙箱拒绝（Access denied）。使用本 worktree 可写的 work/build-cache/p10c2/，TEMP/TMP/TMPDIR 同步到其中 tmp 子目录；不申请或绕过权限。批量截图与缓存位于此处，正式证据仅三张：[浅色](light.png)、[深蓝](dark.png)、[黑色](black.png)。

历史脚本会写旧期证据或 node_modules 缓存，因此 run-p10c2-checks 在本工作区 work/build-cache/p10c2/regression-root 内复制 src/scripts/skills，逐文件核对面板源码SHA256；依赖只读链接，缓存目录独立，不读其他项目/工作树。真实项目构建使用原 vite.config.ts（--configLoader runner 防止把临时配置写进共享 node_modules），产物位于 work/build-cache/p10c2/dist。

## 回归状态

26个独立入口中20个退出0、6个退出1。新面板性能脚本和真实项目构建另外各退出0。**未达到“全部测试退出0”要求**；不能把已过的子断言或缺资料当作整脚本通过。

| 独立入口 | 退出码 | 说明 |
|---|---:|---|
| tsc | 0 | 通过；见对应原始日志 |
| test-parts-assemble.mjs | 0 | 通过；见对应原始日志 |
| test-parts-clean.mjs | 1 | 缺少 p9b 冻结对比源码；后续真实重绘夹具亦缺失。 |
| test-parts-cross-origin.mjs | 0 | 通过；见对应原始日志 |
| test-parts-detect.mjs | 1 | 17项本地算法断言已过，实图阶段缺 real-sheet-fWN2EE.png 等总稿。 |
| test-parts-export.mjs | 0 | 通过；见对应原始日志 |
| test-parts-fingerprint.mjs | 0 | 通过；见对应原始日志 |
| test-parts-mask-runtime.mjs | 0 | 通过；见对应原始日志 |
| test-parts-mask.mjs | 1 | 纯函数/桩执行器6组已过，真实夹具阶段缺 redraws/manifest.json。 |
| test-parts-p9a-runtime.mjs | 0 | 通过；见对应原始日志 |
| test-parts-perf-runtime.mjs | 0 | 通过；见对应原始日志 |
| test-parts-popover-runtime.mjs | 0 | 通过；见对应原始日志 |
| test-parts-recognition-runtime.mjs | 1 | 入口缺 real-sheet-fWN2EE.png，未执行实图识别断言。 |
| test-parts-svg-text-runtime.mjs | 0 | 通过；见对应原始日志 |
| test-parts-text-color.mjs | 0 | 通过；见对应原始日志 |
| test-parts-text-sheet-runtime.mjs | 0 | 通过；见对应原始日志 |
| test-parts-text-sheet.mjs | 0 | 通过；见对应原始日志 |
| test-parts-text-vector-runtime.mjs | 1 | 12项功能断言已过，缺历史 P5b contrast.json，未跳过比较。 |
| test-parts-text-vector.mjs | 0 | 通过；见对应原始日志 |
| test-quick-elements-runtime.mjs | 1 | 本体67项执行器/协议断言已过；内嵌文字/矢量运行时缺同一 contrast.json，使整体退出1。 |
| test-quick-elements.mjs | 0 | 通过；见对应原始日志 |
| test-photoshop-tiff-runtime.mjs | 0 | 通过；见对应原始日志 |
| test-planar-step-runtime.mjs | 0 | 通过；见对应原始日志 |
| test-node-feedback-ui.mjs | 0 | 通过；见对应原始日志 |
| test-poster-p9e-runtime.mjs | 0 | 通过；见对应原始日志 |
| canvas-hotkeys.mjs | 0 | 通过；见对应原始日志 |

通过的关键运行时：逐件弹窗27项、P9a 18项、蒙版8组、平面总稿14项、Photoshop TIFF 9项、节点反馈36项、P9e 24项、快捷键206条通过日志；P10a性能脚本及其4个集成检查退出0。普通拆件运行时本体67项已过，但因内嵌检查失败而整体退出1。

资料清单：[missing-fixtures.json](missing-fixtures.json)。9个必需本地文件/清单均不存在；没有越界去主仓或其他 worktree 查找，也没有伪造历史基线。

3个历史包装器：P5b 首次尝试因环境/缺资料退出1，并暴露 planar-ui.mjs 写死主仓 TEMP 的问题；此后与含同一路径的P6c一起在启动前阻止，见 [P5b边界记录](p5b-boundary.log)、[P6c边界记录](p6c-boundary.log)。P6b整套因同样缺实图/基线资料退出1；缓存副本最初漏复制 index.html 的构建环境问题已修正，真实项目构建此前已独立退出0，副本构建定点复验退出0，见 [复验日志](p6b-build.log) 和 [P6b各命令记录](p6b-commands.json)。未为放行这些包装器扩大现有脚本修改范围。

[最终独立检查命令](commands.json)、[独立检查汇总日志](regressions-safe.log)、[构建日志](build.log)、[被测界面源码SHA256](tested-source-hashes.json)。其余 *.mjs.log 与命令同名；完整批量截图/原始导出及嵌套脚本结果保存在 work/build-cache/p10c2/，不塞进正式截图目录。commands-initial.json 与 regressions.log 仅为早期隔离环境排查摘要，不用于宣称最终通过。

复现（PowerShell；从本 worktree 执行）：

```powershell
$env:TEMP='G:/Project/momo-wt/p10c-panel/work/build-cache/p10c2/tmp'
$env:TMP=$env:TEMP; $env:TMPDIR=$env:TEMP
$env:MOMO_QA_PORT='1434'
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
$env:MOMO_QA_PYTHON='C:/Users/96311/AppData/Roaming/site.jinpengi.momo/poster/runtime/Scripts/python.exe'
$env:MOMO_QA_PHASE='after'
node scripts/test-parts-panel-perf-runtime.mjs
node scripts/run-p10c2-checks.mjs
node node_modules/vite/bin/vite.js build --configLoader runner --outDir work/build-cache/p10c2/dist --emptyOutDir
```

该入口默认阻止含越界临时路径的P5b/P6c旧包装器，输出blocked而不冒充退出0。补齐上面历史资料前，整套检查仍会失败。

## 本轮修改文件

- src/modules/canvas/QuickElementsPanel.tsx
- src/modules/canvas/parts/PartRow.tsx（新增）
- src/modules/canvas/parts/PartsStatusBar.tsx（新增）
- src/modules/canvas/parts/PartsStepToolbar.tsx（新增）
- src/modules/canvas/parts/PartsListToolbar.tsx（新增）
- src/modules/canvas/parts/PartsPreview.tsx（新增）
- src/modules/canvas/parts/PartsModeSwitch.tsx
- scripts/test-parts-panel-perf-runtime.mjs（新增）
- scripts/run-p10c2-checks.mjs（新增）
- scripts/test-parts-p5b-suite.mjs（仅端口）
- scripts/test-parts-p6b-suite.mjs（仅端口）
- scripts/test-parts-p6c-suite.mjs（仅端口）
- docs/qa/parts-workflow-20261104/p10c2/（本README、JSON、日志、三张截图）

工作区原有其他未提交补丁原样保留，不属于本轮改动。


最终汇总：[results.json](results.json)。31条最终状态记录：22个退出0、7个因缺历史资料退出1、2个旧包装入口在边界预检时阻塞；P5b早期诊断失败另见原始日志，不计为最终放行。被测界面源码SHA256已再次核对一致，1434端口已释放。
