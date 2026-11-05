# R1 后台运行与运行中节点导航

## R1b 修正

2026-11-03，保留 R1 后台运行、运行标识、导航及接回。只修改 `backgroundSession.ts`、`VectorRebuildPanel.tsx`、标题栏 `shell.css` 和获准调整的两份矢量 UI 测试；无委派、提交、推送、桌面启动/重启或 Rust 改动。

空闲重开不再复用旧视图状态；在途会话仍接回原任务、进度与设备报告。权威草稿终态可以结束过期等待；应用、撤销关闭后继续一次，显式取消阻止迟到提交。运行导航使用既有 `.icon-btn.on`，去掉系统粗焦点框并保留令牌细焦点提示。

逐项根因、旧/新断言说明、最终完整回归的每条命令及退出码、三主题 × 1024/1280/1440 截图与未验证边界见 [R1b 修正报告](r1b/README.md)。原 R1 记录保留如下。

2026-11-03。工作区为主仓；未提交、推送、委派或启动/重启 MOMO。只使用已有 `http://[::1]:1430` QA Vite。没有修改 Rust、Settings、节点种类或快捷键。临时目录为 `G:/Project/momo智能画布/work/build-cache/tmp`。

## 根因与复现

修改前已读取的生命周期证据：

- `src/modules/canvas/VectorRebuildPanel.tsx:340–353`：卸载时 `runAbort.current?.abort()`，并调用 `cancelVectorRebuild`。原 `:467` 随候选/面板卸载调用 `releaseStructuredSession`；`structured/client.ts:7` 会终止 Worker。
- `VectorStructuredAdjustment.tsx` 原卸载清理会递增版本、清空 pending、abort 计算，并清除父组件 busy。重开也无法认领原进度。
- `PlanarSheetPanel.tsx:24` 原卸载清理直接 `abortNode(planar-sheet:...)`；`SemanticCutoutCard.tsx:16`、`PrecisionCutout.tsx:23` 也在卸载时 abort。
- 快速拆件、海报主阶段原本已由模块持有，但面板的 busy、进度、计时、辅助识别仍在组件中。海报辅助识别卸载时被取消。
- `runControl.ts` 原任务仅有 `kind/startedAt`，无法稳定定位节点和画布。删除原来只中止节点自身和 `vectorRebuild:<node>`，未覆盖其它子任务键。
- 智能合成的生命周期订阅将切换可见画布视作任务失效；导演台部分工位也在卸载时 abort。

复现脚本：[background-run.mjs](../../../scripts/qa/background-run.mjs)。使用真实结构化 Worker，并只在 QA 页拦截其结果交付，保持“计算中”；不是向生产运行器注入假 running。识图与绘画使用真实 HTTP 适配器及隔离响应，不调用付费服务。

## 界面与命令盘点

“原关闭行为”指本轮修改前；初始化、纯手工笔触和同步选项修改与已启动的长命令分开记录。

| 画布入口 / 命令 | 原任务持有与原关闭行为 | 本轮持有、接回与结果守卫 |
|---|---|---|
| 矢量重建：结构化重绘、智能矢量、本机结构观察、OCR、高清参考 | core `inflight` + `beginTask`；面板同时持有 runAbort，卸载会取消 | 运行 UI 会话外置到 `backgroundSession`；核心任务继续。进度进入 runControl。原图 hash、host rev、草稿 id/operationRevision CAS 保留；在原画布定位草稿，删除/换源取消 |
| 矢量部件点数/平滑/同类/全部、手动编辑后的质量计算 | 调节组件 state/ref + `structured/client.ts` 模块 Worker；卸载清 pending、abort、释放会话 | 外置调节会话，登记 `vector-adjust`；开始时间/排队最新值/取消引用保持。Worker 不随面板卸载释放。候选引用、源 hash、取消版本与 CAS 检查仍在 |
| 矢量 SVG/PNG/绘制说明、智能矢量 PDF/AI/CDR/EPS 转换 | 面板异步 action，关闭会使 mounted 守卫拒绝后续导出 | 统一 action 运行登记；关闭继续，重开接回；显式取消在导出守卫边界检查。原生转换的实际终止限制见下文 |
| 历史 vectorize 节点：运行与导出 | 运行为 runner；导出为参数面板闭包 | 保留原节点运行器；导出补登记/取消守卫，读取原画布结果；导航选择节点后恢复参数面板 |
| 元素入口 → `QuickElementsPanel`：识别、原像素提取、抠底、批量/单件重绘、下载素材包 | core `tasks` Set + `beginTask`；主任务不依赖组件，但切板会停止，视图 progress/busy 丢失 | 模块会话接回 UI，原始引擎仍持有任务。任务明确绑定 sourceNodeId/boardId。列表按节点合并面板/引擎子登记；原图、job id/revision、输入指纹与逐件状态守卫保留。生成结果只写原草稿；发布素材仍须回原画布人工检查 |
| 元素入口 → `PosterRebuildPanel`：OCR、拆层、文字补底、逐层补齐、残字复检、排字预览 | core `tasks` Map + GPU owner；主阶段关闭继续；面板辅助识别 controller 关闭取消 | 面板会话及辅助 controller 外置；主阶段、局部修补、残字复检加入 runControl。sourceSrc/inputRevision/job identity 保留，写回明确 boardId；删除也取消所有子任务 |
| 海报多模型候选识别、PSD/PDF/Photoshop 交付包导出 | 面板 action/auxiliary + export Promise | 会话外置，取消接 core/auxiliary；PSD/PDF/交付包各写文件边界复核信号和原草稿。已写出的交付文件不自动删除 |
| 海报/快速拆件 → `PrecisionCutout` 精细蒙版：标记精修、自动初稿 | 组件 controller；关闭会取消 `productionRun` | 独立会话 + runControl；关闭不 abort，重新导航调用 reopen 恢复对应子面板。结果保留为待审预览，不自动采用；源节点删除/换图取消。停止按钮仍传生产工具取消信号 |
| 智能合成编辑器：区域识别/交叉校准、融合背景、像素分面、最终合成与描述 | runtime/fusion 的模块 Map + SceneJobGate + beginTask；收起 editor 不取消，但切板取消 | 生命周期读取原画布，切板不撤销任务。源背景/图层 fingerprint、job owner、人工修改与迟到保护保留；删除仍取消。输出写原节点，导航重新打开 SceneEditor |
| `PlanarSheetPanel`：平面总稿生成、转矢量入口 | core running Set + beginTask；面板关闭 abort | 会话外置，模型生成继续；结果通过带 boardId 的 addNode 进入原画布。从已有总稿继续生成时，登记发起面板的节点归属；原来源节点另有删除/换源订阅。转矢量沿用已有矢量面板，不自动重复生成 |
| 媒体会话：局部重绘/扩图、模型高清、元素重绘/改字、尺寸调整、标记合成 | nodeEdit 模块 async 闭包，主要无 runControl/signal；关闭后有些已继续，但无全局取消/导航 | `mediaCommand` 持有冻结来源与 signal，请求传递 signal。关闭保存运行中的蒙版/标记/参数快照；重开恢复。写图前按原画布/源图核验；取消恢复原状态和旧结果；删除即使同 ID 恢复也不认领旧信号 |
| 媒体会话：裁剪、宫格切分/拆组 | 异步本地图片解码 + 同步 canvas 操作，未登记；输出依赖当前画布 | 补登记与取消/源图守卫；切板期间完成的裁剪、切片和组成员只加入原画布。新增受限的后台片段插入路径验证原画布、ID 唯一性及边端点 |
| 高清/本地超分、打光、多角度、生图/视频/音频、ComfyUI 参数面板 | runner `gatedFlight` + beginTask/acquireSlot；参数保存在节点；面板关闭不取消 | 复用已有登记，通过画布桥补归属，无第二个生成引擎。普通运行也显示在列表中，选中节点后原参数面板恢复；原 runner 预算/输入/删除守卫不更改 |
| 导演台全屏：批量生成/单 Take、MV 分析/生成、后处理/成片、素材读取 | directorQueue/MV/本地修订等模块 Promise/controller 与独立 jobCenter；部分工位 UI ref 会随卸载丢失 | jobCenter 薄桥接同一 runControl，冻结画布/节点/项目/工位/片段；导航切回并恢复对应工位/片段。既有项目、Take、账本与迟到守卫保留，不重新提交远程生成 |
| 导演台制图、AI 导演/视觉审片、分段排版翻译、本镜资料绑定、原任务查询/取回、局部视频修订 | 部分组件 state/ref/controller；制图、排版、查询、局部修订等存在卸载取消 | 各运行会话提升至模块，去掉关闭时 abort；补接 jobCenter。再次打开接回 stream/busy/controller/结果状态；显式停止保留。资料绑定与取回仍使用原校验与原任务 ID |
| 导演台 3D 动态预演 | MotionPanel controller + StageEngine 渲染器；关闭面板 abort，关闭视口 dispose | 录制会话外置；渲染器被录制持有到完成或取消，之后释放 GPU/媒体流。协议测试覆盖资源释放；真实 WebGL/原生录制未验证 |
| 纯手工编辑、参考预览、参数展开、方案审阅/采用 | 同步 UI 或已有事务，不是独立后台命令 | 不包装为假运行任务；保留原有采用/确认要求，运行结果不会自动当作已审阅合格 |

## 实现约定

- `runControl` 是画布运行标识/列表的统一来源，包含节点、画布、类型、标题、开始时间、进度及 reopen 信息。旧 `beginTask(id, kind)` 调用兼容；由 boardStore 注入归属，runControl 不反向 import store。jobCenter 同样不反向 import boardStore/directorStore。
- 节点可能有多个子任务，列表按节点汇总数量，取消会中止该节点的所有子任务。旧信号不能清除或更新同键新任务。重复进度不发布新快照；NodeShell 使用 useShallow，仅订阅本节点的任务。
- 任务与视图分离；面板卸载只断开视图订阅，不丢弃运行 state/ref。运行中的会话不会淘汰；近期空闲会话最多缓存 24 份，持久草稿仍是结果真源。该功能是应用进程内的后台运行，不承诺刷新页面/退出进程后的自动恢复。
- 标题栏资产库左侧新增运行按钮；无任务时隐藏，避免常驻无操作入口。有任务时显示节点数量，PopLayer 展示节点、任务、画布、时长/进度与取消。
- 导航流程为原画布 → 选中并 fitView → 原编辑入口/工位 → 嵌套 reopen。切板只收起可见面板，不调用任务取消。
- 已提交且原引擎未提供取消回调的导演台工作，不显示可执行的假取消按钮；取消为禁用状态。远程计费与外部任务是否真正终止仍以原协议为准。
- 没有新增快捷键、设置迁移、NodeKind 或付费请求。`addNode` 新增可选 boardId，`insertFragment` 新增显式 background 参数；旧调用行为不变。

## 验证结果

基线 `npx tsc --noEmit` 退出 0。最终独立类型检查和 `npm run build` 退出 0；构建仅有已有 npm store-dir 提示及 Vite 大包警告，不是桌面发行包。

| 命令 | 结果/证据 |
|---|---|
| `npx tsc --noEmit` | 0 错误；[日志](../../../work/build-cache/background-run/final-tsc.log) |
| `npm run build`（tsc + vite build） | 退出 0；[日志](../../../work/build-cache/background-run/build.log) |
| `node scripts/qa/background-run.mjs` | 11 组浏览器检查通过，页面错误 0；[结果](browser-results.json) |
| `node scripts/qa/structured-adjust.mjs` | 10 组真实 Worker/取消竞态/撤销与导出检查通过；[结果](structured-regression/browser-results.json) |
| `node scripts/qa/canvas-hotkeys.mjs` | 206 项通过；[结果](canvas-hotkeys/results.json) |
| 19 个相关/扩展脚本 | 16 个通过，3 个宿主隔离阻塞；[逐命令与退出码](regression-results.json) |

浏览器覆盖：矢量、快速拆件、局部重绘启动后收起；节点标识、数量合并、导航重开；矢量真实 Worker 数量与开始时间不变；部件调节在列表取消；删除在途矢量不复活；跨画布切回、选中和视口定位；仍停留其他画布时写回原草稿；平面稿、本地裁剪、宫格组只输出原画布；普通画布生图进入同一列表。图片/识图接口响应是隔离素材，不是实际模型质量验收。

新增 `test-background-run.mjs` 检查任务代际、归属、进度及按节点取消；`test-background-stage.mjs` 执行真实 StageEngine 生命周期方法，隔离 MediaRecorder/渲染宿主，验证关闭后录制继续、完成/取消恰好释放一次渲染器和媒体流。

三主题 × 1024/1280/1440 截图均已保存并核对浮层视口边界：

| 主题 | 1024 | 1280 | 1440 |
|---|---|---|---|
| 云白 | [截图](running-light-1024.png) | [截图](running-light-1280.png) | [截图](running-light-1440.png) |
| 深空蓝 | [截图](running-dark-1024.png) | [截图](running-dark-1280.png) | [截图](running-dark-1440.png) |
| 深邃黑 | [截图](running-black-1024.png) | [截图](running-black-1280.png) | [截图](running-black-1440.png) |

本轮调整的旧测试合同：

1. `test-poster-pipeline`、`test-edit-resolution-compose` 的 store 桩补订阅接口；后者补已有 uid 接口。业务断言不变。
2. `test-scene-runtime` 桩补原画布快照；唯一业务断言变更为：仅切走再切回、源版本没变时原请求应成功完成。删除再恢复、换源、取消、人工编辑等负向断言保留。
3. `test-scene-runner` 桩补当前运行器已依赖的 Agent runs 加载接口及画布记录；未改原参考顺序和输出断言。

未通过的扩展检查：`test-director-persistence.mjs` 缺 utils 的 parseJsonLoose 等导出；`test-director-delivery.mjs` 缺 NODE_INPUTS/flushBoards/flushAssets 等导出；`test-director-prompt-persistence.mjs` 的独立 esbuild 宿主没有配置 Skill `.md?raw` 加载器。均在建立测试 bundle 时失败，没有运行到业务断言；未修改这些断言或宣称通过。它们不是本轮修改前已运行确认的基线失败，不能作此表述。实际日志保留在 `work/build-cache/background-run/`。

## 未验证与限制

- **未验证**：原生 MOMO GUI、真实本地超分/ComfyUI、真实付费绘画/视频、Photoshop/Illustrator/CorelDRAW 导出及真实 WebGL 录制。本轮没有启动桌面应用，也没有收费请求。
- **未验证**：导演台全部工位逐项真实后端端到端；已检查其会话持有/取消接线，做类型、构建、选定导演回归与 3D 隔离生命周期检查，不能冒充全面 GUI 验收。
- 原生 `vector_export` 现有协议没有独立终止接口。关闭后可继续等待；取消只能在现有导出守卫边界阻止后续步骤，不能保证撤销已进入外部转换器/文件写出的操作。未新增 Rust 取消协议。
- 已启动写文件后的取消可能留下部分交付文件；不会擅自删除用户选择目录中的文件。远程已提交任务也不承诺追回计费。
- 运行器原有提交前画布/输入守卫及媒体质量门槛保留；后台运行不是绕过审阅、预算或未知任务防重的授权。

完整源码/测试改动清单见 [changed-files.txt](changed-files.txt)。新 `backgroundSession.ts` 用于任务视图的组件外持有；SmartCanvas 的改动仅为目标节点定位与重开二级界面。其余修改限于任务登记、接回、归属守卫、必要样式和验证，不包含几何/模型质量重构。
