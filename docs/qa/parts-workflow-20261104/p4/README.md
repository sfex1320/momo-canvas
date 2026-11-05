# P4 拆件可选文字与矢量 · 2026-11-04

本期实现：逐件可选 OCR 原生文字、复用矢量入口、原位 SVG 与素材包 SVG。默认保留位图。未委派、未提交/推送，未启动、强杀或重启 MOMO，无真实 OCR/LaMa/矢量生成或网络模型请求。新增运行时用本地接口桩；海报 CPU 蒙版回归单独使用现有 G 盘 Python/OpenCV，不加载生成模型。

## 改动位置

完整清单：[changed-files.json](changed-files.json)；起始副本：[before/source](before/source)；相对起始修改：[task-review.diff](task-review.diff)；源码哈希：[source-sha256.json](source-sha256.json)。不将仓内他人的既有修改计入本轮。

- `src/core/partsText.ts`：PosterJob 适配、黑白衬底 OCR、颜色采样、本机字体匹配/贴框、LaMa 去字、蒙版内合回、残字检查、输出文字缓存。原高清 `result` 保留；`textConversion` 保存绑定 baseSrc 的独立草稿和候选，随时改用位图。
- `src/core/partsVector.ts`：公开草稿读取、逐件面板入口、SVG viewBox 等比变换、ID 隔离、DOMParser 校验。
- `src/core/partsAssembly.ts`：文字紧邻所属位图件之上、原地更新/移除文字、PSD 文字语义、SVG/ZIP。ZIP 包含逐件 SVG；去字采用时另附原高清 PNG、文字缓存和语义。位图嵌入选项也包含独立文字缓存。
- `src/core/layering.ts` 接收可选 posterText，PSD 写入原生文字；`poster/export.ts` 只给既有 textData/renderText 添加 export，函数体与海报调用未变；`poster/originalSplit.ts` 未改。
- `types.ts` 仅新增可选 textConversion；`quickElements.ts` 将同任务 ID 的文字处理纳入 busy/停止。默认关闭时保持旧 P2 组装指纹兼容。
- `QuickElementsPanel.tsx`、`parts/{PartTextControls,AssembleStep,ExportStep}.tsx`、`quickElements.css`：③/④ 逐件文字、④ 矢量入口、⑤ SVG 选项，使用三主题令牌。
- 新增 `test-parts-text-vector.mjs`、`test-parts-text-vector-runtime.mjs`，扩展原 runtime；两个 QA runner。海报 PSD 脚本只适配 MOMO_QA_EVIDENCE；parts-export 的桩补充未调用的 textData 出口，原业务断言未放宽。AGENTS 顶部新增说明。

## 坐标与适配器

`partTextJob` 以件的真实宽高同时作为 sourceSize/inferenceSize/outputSize，两个转换矩阵恒等，仅提供旧函数所需字段。OCR 多边形、采样、蒙版、字体匹配与 fitPosterText 均在件内像素空间完成，不改变海报行为。

P2 placement.box 是整件含透明留白的最终框。输出 W×H、高清件 w×h，映射矩阵为 `[box.w*W/w,0,0,box.h*H/h,box.x*W,box.y*H]`，再乘件内 fitPosterText 变换。contain/stretch 由 P2 框决定，不重复 contain；真实 contain/stretch、透明留白和画外坐标有测试。文字缓存真实边界归一化为 elemMeta.box；PosterText.transform 使用输出像素，与 PSD 同源。印刷 TIF 继续合成栅格化。

## 残字与采用

透明件黑白各 OCR 一次，以 mergeOcrCandidates 去重。用户逐条改字、确认、删除误识别和选本机登记字体；不把浏览器 fonts.check 当安装证明。多条 polygon 复用 posterTextMask 取并集，明确调用 repairPoster(...,'lama')；只复制二值蒙版内修补像素，蒙版外 RGBA 保持不变。

去字件再 OCR：复用 residualTextIssues 对原区域高置信命中的拦截；另外对 NFKC/去空白后的原识别文字或确认文字做命中检查，不因置信度空缺漏掉确切原文。所有候选均不自动采用；有残字展示对比与「仍采用 / 改用位图」，无命中仍提示目视核对。切回位图自动更新既有组并移除文字成员。取消、换图、版本或画布变化会终止/拒绝迟到写回。

## 矢量读取与输出

使用现有公开 `src/core/vectorRebuild/store.ts#readVectorDraft` 读取并归一化草稿，再按 selectedCandidateId 选候选；没有自行解析节点原始 vectorRebuild 字段。检查归属、承载图、运行状态、质量门禁和 auditSvg。无有效候选标「未矢量化」。入口直接 setVectorRebuildNodeId(组成员 id)，未改矢量引擎和面板。

SVG 按原 viewBox 比例和原点，在 placement.box 内等比居中，以 g matrix 放置，保留根属性/裁切并给每件 ID 加前缀。未矢量件默认排除，可显式嵌入 PNG；底色另选。输出用 DOMParser 校验。导出途中矢量选择变化会拒绝保存；ZIP 带 SVG 文件与素材信息标注。现有模块只有 SVG/PNG/轮廓 SVG 导出，**本期不支持 SVG→PDF**；分层 TIF 不处理。

## 全部指定命令：改动前后

| 命令 | 改动前退出码 / 通过数 | 最终退出码 / 通过数 |
|---|---|---|
| `node scripts/test-parts-text-vector.mjs` | 1 / 0（文件未建） | 0 / 9 |
| `node scripts/test-parts-assemble.mjs` | 0 / 10 | 0 / 10 |
| `node scripts/test-parts-detect.mjs` | 0 / 13 | 0 / 13 |
| `node scripts/test-quick-elements.mjs` | 0 / 19 | 0 / 19 |
| `node scripts/test-quick-elements-runtime.mjs` | 0 / 58（环境纠正后） | 0 / 78（58＋20） |
| `node scripts/test-vector-rebuild-ui.mjs` | 0 / 59（环境纠正后） | 0 / 59 |
| `node scripts/test-vector-rebuild-ui-actions.mjs` | 0 / 24（环境纠正后） | 0 / 24 |
| `node scripts/qa/planar-ui.mjs` | 0 / 163 | 0 / 163 |
| `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | 0 / 无诊断 | 0 / 无诊断 |
| `npm run build` | 0 / 构建通过 | 0 / 构建通过 |

基线 runtime/vector UI/vector actions 首轮均退出 1：Windows PowerShell 5 读取 UTF-8 脚本时把中文 TEMP 路径读坏，Playwright mkdtemp 失败。源代码未改时已纠正进程环境并重跑，分别通过 58/59/24 项。初轮日志保留在 before/check-4/5/6.log，纠正后为 before/{runtime,vector-ui,vector-actions}-rerun.log。其他基线记录见 [before/commands.json](before/commands.json)。

完整首轮改动后记录：[after/commands.json](after/commands.json)；最终适用日志：[verified-commands.json](verified-commands.json)。最终纯函数 9 项见 [final-unit.log](final-unit.log)；最终原 runtime 58＋新增20见 [final-runtime-compat.log](final-runtime-compat.log)；最终构建见 [final-build-compat.log](final-build-compat.log)。新增 P2 指纹兼容断言曾真实失败（red-compatibility.log），随后修正生产指纹；其余测试没有放宽断言。

运行时覆盖：PSD readPsd 回读文字/字体/基线变换/left、黑白衬底、蒙版外逐像素、残字不自动采用、组层序、位图回切移除、按钮目标、当前选定 SVG、DOMParser、SVG/ZIP、缺环境、取消/换图/版本/画布、默认指纹兼容。

## 海报回归

通过 `rg -l poster scripts -g '*.mjs'` 找到脚本，执行全部23个可独立运行的 test-poster 脚本。每个记为1个断言组（这些脚本不输出内部断言总数，不虚构计数）。未执行依赖历史 Photoshop GUI 产物的 test-poster-photoshop-pixels.mjs，没有 Photoshop GUI 新验收。

| 命令 | 改动前退出码 / 通过数 | 最终退出码 / 通过数 |
|---|---|---|
| `node scripts/test-poster-alpha-pdf.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-complex-limits.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-contract.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-font-refresh.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-initialization.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-isolation.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-layer-alpha.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-manual-plan.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-mask-pipeline.mjs` | 1 / 0（Python未配置） | 0 / 1组（环境纠正后） |
| `node scripts/test-poster-ming-request.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-model-repair.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-original-split.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-pipeline.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-planner.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-processing.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-product-psd.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-products.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-psd.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-recognition-controls.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-recognition.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-reliability.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-repair-versions.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-text-fit.mjs` | 0 / 1组 | 0 / 1组 |

海报最终23/23组通过。CPU蒙版组首轮Python未配置退出1；首选本机海报venv也因基础Python路径失效退出1。改用已存在 `G:/ComfyUI-aki-v2/python/python.exe` 只读重跑退出0，见 [mask-rerun.log](after/poster/mask-rerun.log)，没有安装/修改该环境。其余见 before/poster、after/poster 的 commands.json 和逐条日志。海报导出函数体未变，PSD/字体/透明/产品链接/贴框保持通过。

额外 `node scripts/test-parts-export.mjs`：0 / 5组（export-regression.log），覆盖PSD坐标/隐藏参考/像素与TIF定位；定向 `git diff --check`：0（diff-check.log）。

## 截图、产物与环境

最终 [runtime/text-vector](final/runtime/text-vector/) 包含真实 QuickElementsPanel 的③、④、⑤及⑤ SVG选项滚动区，每状态均云白/深空蓝/深邃黑 × 1280/1440，共24张面板截图，另有独立组件截图。已核对无页面水平溢出。

- [③ 文字校对与残字候选 · 深空蓝1280](final/runtime/text-vector/panel-text-review-dark-1280.png)
- [④ 原位组装 · 云白1440](final/runtime/text-vector/panel-assembly-light-1440.png)
- [⑤ SVG与素材包 · 深邃黑1280](final/runtime/text-vector/panel-export-vector-black-1280.png)
- [真实PSD](final/runtime/text-vector/native-text.psd)、[原位SVG](final/runtime/text-vector/selected.svg)、[素材包](final/runtime/text-vector/assets.zip)、[20项结果](final/runtime/text-vector/results.json)

TEMP/TMP/TMPDIR显式在 G 盘 work/build-cache/tmp，依赖只读复用C盘既有库。运行时设 MOMO_QA_NODE_MODULES；既有 Vite1430 仅用于隔离QA，不启动Tauri。构建与缓存在G盘项目，P4证据放本目录。未新增依赖或改Rust。

本轮为无头浏览器真实React/编码器＋本地接口桩验证，**不代表真实OCR准确率、真实LaMa视觉质量、真实矢量生成、原生桌面或Photoshop/印厂环境通过**。截图红色去字块为故意改变蒙版内像素的LaMa桩，用于检验蒙版外保真，不是模型质量示例。前端可由现有开发宿主HMR同步，软件保持原状态。
