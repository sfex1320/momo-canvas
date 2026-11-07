# P13-W2 文字链路

工作区 `G:/Project/momo-wt/p13-text`，基线 `2f6083e`。续接上一轮未完成修改，没有回退或重写；Codex 本人完成，无其他 Agent、付费模型、MOMO 启停、AppData 用户数据读写或产品 Rust/Python 改动，不提交、不推送。暂存命令因 worktree 索引位于工作区外被沙箱拒绝，之后只读 `git diff 2f6083e`，未绕过限制。

## 实现和本轮实测

纯文字判定在像素 Worker 执行，先要求总稿检测为均匀背景，再仅清除文字范围内与字色相近的像素，ignored/dismissed 像素保持保护。`PART_TEXT_ONLY_RESIDUAL_RATIO=0.015`：允许低于 1.5% 的残余噪点。辅助阈值 `PART_TEXT_ONLY_BACKGROUND_DELTA=28`、`PART_TEXT_ONLY_INK_DELTA=48` 均为最大通道差。

| 真实裁片 | 擦字后的非背景比例 | 纯文字 |
|---|---:|---|
| 共创辉煌镂空相框 | 44.50% | 否 |
| 周年盛典拱形主视觉 | 70.60% | 否 |
| 感恩同行竖牌 | 72.41% | 否 |
| 新春竖牌与气球组合 | 76.12% | 否 |
| 启航新征程云形展板 | 55.64% | 否 |
| 首位灰色数字2（实际 OCR 为 2027） | 0% | 是 |

真实纯文字为 0%，最近的图形负例为 44.50%；1.5% 为噪点容差，保守地远离图形样本。ignored/dismissed 中只要有非背景像素就拒绝纯文字，不适用噪点容差；3×3 小标记仅占 0.09% 的负例也必须保留。均匀背景是必要条件，不按名称或 role 特判。`sheetBox`、总稿或尺寸变化使缓存失效；切回位图仍走原模型。纯文字报价为 0，执行不请求模型、不记费用，结果为裁片尺寸的透明 `method:'text-only'`。就绪判定只对此新方法允许空 Alpha，已付费结果的指纹输入及请求提示词函数与基线逐字对照。④、PSD/TIF、SVG、PDF 共用总稿文字坐标，图层组不添加空底板，保留人工 placement；缺渲染缓存时重新准备文字。

两件预处理的确切根因不同。`posterTextMask` 对其他已确认行逐框保护，内嵌行也被大框全盖住，导致「Together Toward the Future」蒙版为零而抛出“区域为空或过大”。数字则是 100% 蒙版，被前端/worker 的 90% 上限拒绝。新拆件蒙版把所有已确认行一起去掉，最后保护 ignored/dismissed，不改海报原函数。

| 裁片 | 新产品蒙版覆盖率 | 送给 LaMa 的覆盖率 | 原尺寸 |
|---|---:|---:|---|
| 周年盛典拱形主视觉 | 46.4844% | 46.4844% | 1546×1292 |
| 首位灰色数字2 | 100% | 50.9083% | 1236×448 |

`PART_TEXT_REPAIR_MAX_COVERAGE=0.9`，超过时按 `PART_TEXT_REPAIR_CONTEXT_RATIO=0.2` 给每轴两侧补上下文：参考副本取总稿邻域，已有结果以边缘延展；上下文不加入蒙版。LaMa 后按原蒙版合回，再裁回原尺寸。成功桩强制改变整张返回图，断言原尺寸恢复、蒙版内有变化且蒙版外改变数为 0。失败桩写出 LaMa 原因，结果显示“本地去字未完成：…，已改用文字清单提示”；中值色回退用 `method:'median'` 区分，`preprocessed` 不被当成 LaMa 成功凭证。取消仍向上传播。**本工作区没有运行真实 OCR/LaMa，真实引擎质量仍待沙箱外验证。**

取色不再把贴框外圈的每个色簇都排除；比较框内/圈外占比，再按笔画核心附近的陡峭色差投票，渐变色不易占据首位。`PART_TEXT_COLOR_MIN_ENRICHMENT=0.015`。OCR 对满裁片大字改用总稿坐标在 Worker 取色，避免没有框外圈时把背景当字色。真实总稿 14 行与秋日海报 2 行逐条断言，最大通道容差命名为 `PART_TEXT_REAL_COLOR_TOLERANCE=22`。前后值由基线源码与当前源码对同一夹具重算，见 `color-real.json`，不使用旧 worker 的结论。

实际取色前后值（每行最大通道容差仍为 22，未放宽）：

| 文字 | 基线总稿取色 | 基线实际裁片取色 | 当前产品取色 |
|---|---|---|---|
| 一起耀未来 | #ef6048 | #ef6048 | #fefcfc |
| 灰色 2027 | #c4cdd2 | #fefefe | #c4cdd2 |
| 启航新征程 | #626bc3 | #626bc3 | #626bc3 |
| 秋日 / 限定美好 | #381603 / #391603 | 原裁片即完整夹具 | #381603 / #391603 |

灰色数字的旧总稿算法本来可取灰色，实际产品使用满框裁片才会取成白色；本次把 OCR 取色上下文改为总稿后，真实 OCR 调用链同样取到灰色。

拉丁候选池排除 Noto Sans/Serif/Kufi/Naskh 的专用脚本后缀；CJK 既有规则与实际字形覆盖检查保持。1654 项产品表实际排除 42 项。真实像素匹配结果如下（完整 PS 名称见 `font-latin.json`）：

| 文字 | 本轮字体 |
|---|---|
| 共创辉煌 | Noto Sans SC Bold |
| 20周年盛典 | Noto Sans SC Bold |
| 一起耀未来 | SimSun（兜底） |
| Together Toward the Future | Inter UI Bold |
| 2027企业年度盛典 | Noto Sans SC Bold |
| 2027（感恩同行竖牌） | Roboto Bold |
| 感恩同行 | Noto Sans SC Bold |
| Together Always | Noto Sans Regular |
| 羊年大吉 | Noto Sans SC Bold |
| 逐梦前行 | Noto Sans SC Bold |
| Happy New Year | Inter UI Regular |
| 启航新征程 | SimSun（兜底） |
| 携手并进温情相伴 | Noto Sans SC Bold |
| 2027（灰色数字） | Roboto Bold |

寒蝉回归已重新实测：秋日/限定美好以及合并后的两行均为 `ChillLongCangKaiShu_Bold`，原中文覆盖和海报无参数结果断言通过。两行仍有宋体兜底，不能称为视觉上完全复刻。

纯标点/符号的未知 OCR 命中忽略，字母、数字仍按原阈值检查。面板打开时补全所有 editable 件的空字体，无需打开单件弹窗；现有字体不动。③ 单件与批量“重新匹配字体和颜色”只覆盖显式 `fontManual:false` / `colorManual:false` 的自动值，旧稿无标记视为人工值。手选字体、字号、颜色及新手动行写人工标记；旧合并缺行提示并提供本地补 OCR。

PSD、分层 TIF 在同目录附 `字体清单.txt`，ZIP 内也有清单，列字体、用字、沿用既有名称规则的开源判断及文件状态。“附带开源字体文件”默认关闭；只读取产品字体表的可选 `filePath`。已找到现有 `@tauri-apps/plugin-fs.copyFile`（Rust 插件接口，项目已有使用和权限），直接复用，不新增 Rust。已知路径的开源字体复制进 `fonts/`；ZIP 用既有 Rust 文件读取接口写入 ZIP。非开源字体永不复制，缺路径/复制失败写入清单。**当前真实字体表 1654 项都没有文件路径，实机导出仍只能附清单；未猜测字体路径或读取其他用户目录。** 有路径、商业字体和复制失败使用隔离桩验收。

## 测试与边界

命令：`node scripts/qa/run-p13-text-tests.mjs`。测试逐项独占端口 1462；TEMP/TMP/TMPDIR、Vite、构建产物与日志都在本工作区 G 盘 `work/build-cache/`。证据只保留汇总 JSON 和必要预览，完整日志/PSD/dist 留缓存。`tests.json` 保留首次失败及后续重验，不删除失败记录；`latest` 是每个命令最后一次退出码。

指定检查及新增字体附件检查共 17 个命令，最后一次均退出 0（包含 tsc、build、P12 dry-run）。首次失败与后续修复记录保留在 `tests.json`，最后一次结果见 latest。全删文字的空蒙版继续保护 ignored；极小保护标记完成红→绿验证。末次只重验纯文字保护影响的路径，字体和导出等未受影响的同轮验证复用实际日志。

旧测试适配逐条说明（不放宽原来的内容、字体、几何、残字、付费模型次数或导出二进制断言）：

1. `test-parts-ocr-auto-runtime.mjs` 原夹具只有均匀底色和文字，P13 正确走零模型，原有“请求一次模型”断言失去触发条件。添加 OCR 框外 100×70 的独立装饰并新增“非纯文字”断言，保留原模型/LaMa/字体/导出断言；纯文字由新脚本单独完整覆盖。
2. `test-parts-svg-text-runtime.mjs`、`test-parts-pdf-font-fallback.mjs` 的隔离规则桩补上新导入的 `quickElementTextOnly`（旧非纯文字夹具固定 false）及像素框导出符号。原断言未改。
3. `p12-group-harness.mjs`、PDF/导出桩补 `dirname`、文件接口；没有接入真实用户磁盘。
4. `test-parts-export.mjs` 将新增的字体侧车文件单独捕获并断言其真实字体、用字和商业字体不复制；原图层二进制写入次数、内容和清理断言原样保留。
5. PDF 字体回退脚本增加 `MOMO_QA_EVIDENCE` 输出参数，避免写到任务证据目录之外；无断言改变。
6. `p12-text-real-e2e.mjs --dry-run` 加入独立纯文字场景，在启动其 Vite 前运行一次，防止端口冲突；真实引擎模式不伪造纯文字引擎验收。

未验证：真实 LaMa/OCR、本机原生 GUI、Photoshop 回开、真实文件路径字体复制。没有真实付费请求，不将桩结果写成真实模型质量通过。

## 最后一次检查

| 命令 | 退出码 |
|---|---:|
| `test-parts-text-only` | 0 |
| `test-parts-text-color-real` | 0 |
| `test-parts-font-latin` | 0 |
| `test-parts-text-refresh-runtime` | 0 |
| `test-parts-font-match` | 0 |
| `test-parts-font-match-runtime` | 0 |
| `test-parts-merge-text` | 0 |
| `test-parts-ocr-auto-runtime` | 0 |
| `test-parts-text-sheet-runtime` | 0 |
| `test-parts-text-vector-runtime` | 0 |
| `test-parts-text-groups` | 0 |
| `test-parts-pdf-font-fallback` | 0 |
| `test-parts-export` | 0 |
| `p12-text-real-e2e-dry-run` | 0 |
| `tsc` | 0 |
| `build` | 0 |
| `test-parts-font-files` | 0 |

`tsc` 使用 `node node_modules/typescript/bin/tsc --noEmit`；构建使用指定的 `npm run build -- --configLoader runner --outDir work/build-cache/p13-text/dist`。新增脚本均在后台浏览器或 Node 中执行，真实 Rust 导出结构由既有隔离测试壳检验；不是 MOMO/Photoshop GUI 验收。

## 变更文件

- `scripts/p12-group-harness.mjs`
- `scripts/p12-text-real-e2e.mjs`
- `scripts/qa/p13-parts-runtime.mjs`
- `scripts/qa/p13-text-harness.mjs`
- `scripts/qa/run-p13-text-tests.mjs`
- `scripts/test-parts-export.mjs`
- `scripts/test-parts-font-files.mjs`
- `scripts/test-parts-font-latin.mjs`
- `scripts/test-parts-ocr-auto-runtime.mjs`
- `scripts/test-parts-pdf-font-fallback.mjs`
- `scripts/test-parts-svg-text-runtime.mjs`
- `scripts/test-parts-text-color-real.mjs`
- `scripts/test-parts-text-only.mjs`
- `scripts/test-parts-text-refresh-runtime.mjs`
- `src/core/partsAssembly.ts`
- `src/core/partsFontMatch.ts`
- `src/core/partsPixelWorker.ts`
- `src/core/partsText.ts`
- `src/core/partsTextColor.ts`
- `src/core/partsTextSheet.ts`
- `src/core/quickElementRules.ts`
- `src/core/quickElements.ts`
- `src/core/types.ts`
- `src/modules/canvas/parts/ExportStep.tsx`
- `src/modules/canvas/parts/PartRow.tsx`
- `src/modules/canvas/parts/PartSheetTextControls.tsx`
- `src/modules/canvas/parts/PartTextControls.tsx`
- `src/modules/canvas/parts/PartsBatchPopover.tsx`
- `src/modules/canvas/parts/PartsStatusBar.tsx`
- `src/modules/canvas/parts/useEmptyPartTextFonts.ts`

汇总与源码 SHA-256 见 `summary.json`，逐次测试退出码和日志位置见 `tests.json`。`text-only-preview.png` 使用测试字体说明透明结果与原生文字的坐标路径，不冒充真实字体复刻。三主题 640px 导出卡片截图见 `export-*-640.png`；完整窗口截图和二进制产物在缓存。
