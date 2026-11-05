# P11-W1：④原位组装与⑤导出

本轮以 job 为唯一真源，画布组装成为可选输出。没有修改重绘就绪判定或 `quickElementFingerprint`，没有改③文字入口、W2 蒙版实现、矢量草稿存储或海报精修流程。

## 前后对比

| 场景 | 原链路 | 本轮实现与隔离实测 |
| --- | --- | --- |
| ④→③→④ | 视图重挂载，重新 references、逐件 bounds、全尺寸合成 | 3840×2160、10件：0 Worker 任务、0 合成 |
| 拖动/方向键定位 | 整份 job 触发全量准备，并先清空图层 | 热缓存不扫像素；实际拖框仅1件 placement 改变，其余9件复用；旧预览和图层保留 |
| 改背景 | 全件重新解码与合成 | 0 bounds / references；仅底色与已缓存透明前景两层合成 |
| 改输出倍率 | 重新识别边界与渲染文字 | 0像素任务；复用高档字形，按输出空间调整原生字号/变换并重新合成 |
| ⑤导出 | 必须先写入画布图层组 | 直接从 prepared job 导出；仅原总稿节点亦能完成七种格式路径 |
| 右栏 | 多行构件卡片与④文字编辑入口 | 紧凑双行图层；眼睛、Thumb、贴合、位置、重绘、原有矢量入口；④文字处理已移除 |
| 隐藏与顺序 | 仅 job.items 顺序 | assembly.order 底→顶，面板反向显示；hidden 分层保留、合成过滤，旧稿缺省零迁移 |

## 缓存与交互

- 模块级 LRU 最多4个 job。准备键包含 job ID、组装指纹与就绪件框签名；逐件保留参考框、图片指纹对应的 Alpha 边界、placement 与文字渲染。没有保留解码的高清像素缓冲。
- `mask.mode=none` 的边界读取 `rawSrc ?? src`，避免 W2 将 src 压成不透明后丢失轮廓定位；不改变模型结果或就绪判定。
- 每作业保留一份最长边1280的透明前景/预览、同尺寸原总稿参考图，以及一份实际尺寸导出合成。倍率仍参与缓存键；导出尺寸按 `layerOutputSize` 安全上限处理。
- cache 命中仅合并派生 placement/rendered，名称、revision 与当前构件状态来自最新 job。持久指纹匹配且已有 placement 时无需 Worker；调用者持有 prepared 即使 LRU 已淘汰也可核验后直接组装。
- 图层顶部为最上层；长按200ms拖动调序，插入线提示，Esc取消，Alt+↑/↓调序。单击眼睛切换显示；Alt+单击仅看此层，再次恢复原显隐。
- 预览仅命中可见层，按层序优先最上层，Alt循环重叠框；③④共用父面板选中状态，选中图层滚动到可见。海报/②仍采用原面积命中规则。

## ④文字故障复现与降级

`test-parts-assembly-cache-runtime.mjs` 用 HEAD（780fb66）的专用 AssembleStep、AssemblyPreview 与 partsAssembly 隔离复现，其余依赖和环境相同，没有模型请求。

旧④切换“转为可编辑文字”会调用 `setPartTextMode` 并启动总稿 OCR。它改变该件的文字要求，使原有结果不再满足当前重绘指纹；同时后台文字任务运行时旧预览 effect 再调用组装 guard，报 **“请等待当前拆件任务结束”**。旧 effect 已清空 prepared，所以实测10件中 quickReady剩9件、预览框变0。只有这一件可用时也将没有可组装件。这解释了点击后界面闪空与后续步骤被阻断；不是声称捕获了用户机器上的原始错误日志。

现在④没有文字处理组件或隐式改文字调用。③设好的文字仅在准备/导出时读取；缺 conversion、缺字体或渲染错误会保留原位图，并在对应层显示灰色提示，PSD仍可生成。没有把已过期的付费结果强行标就绪；真正的指纹不匹配仍需回③处理。PDF沿用已有本机字体严格核验；渲染成功后若字体又被卸载，PDF可拒绝该次导出。

字体缓存使用最大安全4倍输出渲染：sheet来源的字号、行高、字距、基线按实际输出倍率缩放，矩阵仅调整平移；result来源使用完整矩阵缩放。相较旧代码在实际倍率重新栅格化，抗锯齿可有细微差别；新旧工作流的导出数据、可见层与编码像素按相同准备结果对照。

## 导出语义

- PSD、Photoshop分层TIF：保留 hidden构件及其文字，并附隐藏“原总稿（参考）”。原总稿继续按旧等比居中规则放置。
- 合成预览、平面RGB/CMYK TIF、素材ZIP、SVG/PDF及画布镜像：不含 hidden构件；更多出口的独立PNG包和送画布也过滤隐藏件。
- 组装到画布按 order 写成员、跳过隐藏件；可继续定位图层组。⑤门控依据已准备且至少一件就绪，与镜像是否存在无关。
- 一致的画布镜像仍可提供人工图层名；矢量仍读取原画布成员，按钮沿用需有当前成员的约束，未接入后续W4存储。
- 桩桌面IPC只验证参数、文件字节与调用路线：不冒充真实PDF字体嵌入、Python/ICC转换、Photoshop回开或原生MOMO GUI验收。

## 测试与证据

最终 Codex 根端独立运行：组装18项、导出20项，共38项通过，两个脚本退出0；当前工作帧 P95为15.4ms。`test-assembly-cache-runtime.json` 记录计数、输入事件至React提交/布局工作量P95、LRU与文字降级、HEAD复现；`test-export-nocanvas.json` 记录真实PSD逐层像素回读、直接画布路径对照、ZIP/SVG解析与七格式桩路径。工作帧度量不包含等待vsync的空闲时间，不等于显示帧间隔。结果与退出码见 `independent-runtime-results.json`；测试所记录源码SHA与最终文件逐一吻合，见 `final-source-verification.json`。

LRU第三参先红后绿：首次驱逐后错误地产生11个像素任务，见 `test-assembly-cache-before-lru-fix.json/.log`；修正为核验构件输入后直接合并调用者prepared，最终为0。旧回归还发现了sheet原生字号缩放问题，已针对修正；旧镜像只读兼容原有指纹，并继续严格校验成员，order/hidden变化会拒绝旧镜像。

类型和最终生产构建：`node node_modules/typescript/bin/tsc --noEmit --pretty false` 退出0；`npm run build -- --configLoader runner --outDir work/build-cache/p11-w1/dist` 退出0（含tsc，Vite17.19s）。构建只有既有大chunk提示。`tsc-first-integration.log` 是并行实施期间的初始失败记录，不是最终结果。

指定旧回归由 `scripts/p11-w1-regression.mjs` 原样执行，旧断言没有改动。包装器仅将端口固定1431，设置watch忽略work/docs/src-tauri，隔离证据/缓存与临时目录。旧图片和二进制产物保存在 `work/build-cache/p11-w1/regression-artifacts/`，映射与SHA见 `regression-artifact-moves.json`，证据目录只留本轮三张主题截图。

已确认的旧环境/断言边界：缺真实总稿、redraws manifest及历史源码快照的detect/mask/clean/recognition与指纹脚本的export解析错误，均保留当前与HEAD基线配对日志。旧text-vector脚本精确匹配旧组装指纹schema且等待④文字控件，与本轮新增order/hidden及移除④入口冲突；其被quick-elements-runtime嵌套引用。旧text-sheet脚本要求字体卸载后阻止所有导出，和本轮文字降级保持④⑤可继续的要求不同。完整矩阵见 `regression-matrix.md/json` 与 `regression-summary.json`：28个旧目标脚本全部执行，16退出0、12实际退出1；其中5项为已配对的基线夹具/脚本失败，4项为本轮行为冲突的旧断言，3项为依赖这些叶子及历史证据的组合suite。三个suite内的tsc/build均退出0。普通perf数值目标全过，但旧footer门控与免画布导出冲突，整体仍退出1。未达到“全部旧脚本退出0或与基线相同”的条件，没有把冲突断言伪装为既有失败或通过。

复跑环境：TEMP/TMP/TMPDIR均为当前worktree `work/build-cache/p11-w1`；MOMO_QA_PORT=1431；Playwright/Python使用用户提供路径，不全局注入MOMO_QA_URL。未安装依赖、未调用真实模型、未写AppData、未启动或重启MOMO、未修改AGENTS.md、未提交或推送。

## 最终独立审查与变更文件

最终源码上的两个新脚本由 Codex 根端独立执行，未复用先前worker的通过结论。第一次独立运行 P95=17.3ms，超出16ms门槛，记录在 `test-assembly-cache-before-reference-cache.json/.log`；定位到反复挂载4K原总稿参考图后，增加预览尺寸参考图缓存，保持导出原始总稿与原位坐标不变。相同脚本/阈值最终 P95=15.4ms。冷启动多一层参考缩图合成，热往返仍0Worker/0合成，改背景仍仅两层。

导出额外验证一致镜像人工改名不受合成缓存影响，以及旧默认顺序指纹可直接识别、改变order/hidden后拒绝旧镜像。PSD实际回读的层名、位置、hidden及每层像素哈希与原位输入一致。原生TIF/PDF/RGB/CMYK使用隔离IPC，不宣称原生文件回开质量通过。

- 核心：`src/core/partsAssembly.ts`、`src/core/types.ts`（仅assembly字段）。
- 界面：`src/modules/canvas/parts/AssembleStep.tsx`、新增 `AssemblyLayers.tsx`、`ExportStep.tsx`；`QuickElementsPanel.tsx`、`PosterPlanOverlay.tsx`、`quickElements.css`。
- 新测试：`scripts/test-parts-assembly-cache-runtime.mjs`、`scripts/test-parts-export-nocanvas.mjs`。
- 新QA辅助：`scripts/p11-runtime-harness.mjs`、`scripts/p11-w1-regression.mjs`。
- 证据：本目录README、结果JSON、日志与恰好3张截图 `test-assembly-light/dark/black.png`。根端已逐张查看，标题/倍率/可选画布输出可见；未增加第四张截图。

停止条件：本次产品需求和新增针对验收均通过，最终类型/构建通过；旧断言与新需求的冲突和缺失夹具已全部保留真实退出码及定位证据。没有修改旧脚本断言来消除红项，没有提交或推送；HEAD仍为780fb665d930e01db1b7dcdfb5a5c68e120117e5。
