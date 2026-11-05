# P9c：总稿 OCR、去字重绘与本机字体回填

本次在主仓直接实施，未委派、提交或推送，未启动、强杀或重启 MOMO。修改范围见 [改动文件](changed-files.md)，生产文件以任务起点的 [实际文件快照](before/source/) 比较，完整差异见 [production-diff.patch](production-diff.patch)。没有把原有脏工作树当作本次改动。

## 数据结构

选择扩展现有 `textConversion`，未另建 `sheetText`。`types.ts` 只增加可选字段：

- `QuickElementItem.textMode?: 'raster' | 'editable'`：缺省 raster。新建构件默认保留位图。
- `textConversion.source?: 'sheet' | 'result'`：缺省 result，兼容 P4。新记录的每条 `PosterText` 也保存同名来源。
- sheet 的 `sourceBox/sourcePolygon` 始终是**总稿像素**；result 保留原有**高清件内像素**。
- `orientation?: 'horizontal' | 'vertical'` 缺省横排。旋转拉丁行仍为 horizontal，另存 `rotationDeg=90/-90`。
- sheet 的 `baseSrc/sourceSize` 绑定原总稿，`sheetBox` 保存识别时的构件归一化框，用于阻止范围变化后沿用旧坐标。渲染缓存仍用 `rendered`。
- 结果的 `textResiduals/textCheckError` 保存自动本地复检结果或失败原因。

`partTextState/partTextActive` 统一判断来源及采用状态，`preparePartText` 统一生成原生语义和位图预览缓存。旧 P4 已开启记录保留原界面及候选采用流程。

## 操作与 OCR

②、③ 的 ▸ 侧窗提供文字开关；批量设置有“对已勾选开启转可编辑”和“对已勾选恢复位图”。开启后对构件总稿裁片做一次本地 OCR；批量按件顺序执行，不调用模型。重复开启保留已校对内容，不覆盖人工修改或重复 OCR。

OCR 环境缺失时识别按钮置灰并显示原有安装提示，仍可“手动添加文字”，输入内容后在总稿单框中拖动/缩放。复用 `PosterPlanOverlay`，保存的是总稿像素坐标。

识别先调用 `mergeOcrCandidates` 去重，再由纯函数 `mergeSheetTextLines` 按相同方向、字高 ±25%、中线/基线偏差 <0.3 字高、间隙 <1.2 字高合并。支持连接先被分成两组的同一行；英文加空格，中文不加空格。真实尺寸夹具中的 `Happy Year Of The Sheep` 合为一行，三角牌五行保持独立。低于 0.98 的条目使用强调边框和置信度角标，误字仍由用户校对。

高宽比 >1.5 且汉字占主导时逐字竖排；拉丁/数字占主导时旋转横排行，正负方向读取多边形顶点顺序。`共赴新程/再启新篇`、`Happy/New Year/Nevr Year` 均有单测。

每条可校对内容、选择/确认字体、修改字号和方向、删除误识别。字体列表来自 `posterFonts` 的本机清单，候选排序调用 `matchPosterFonts`；未用 `fonts.check` 证明安装。颜色沿用 `sampleTextColor` 与 P5b 色块、十六进制、屏幕取色控件。

## 提示词、指纹与残字

editable 模式跳过 spec 的“文字原文”，并清除名称、描述、其他 spec 字段、整体要求中已知的原文及英文单词。追加原句：

> 本件不绘制任何文字、字母或数字；原文字所在区域按周围底纹、颜色自然补全，保持版面其余部分不变。

text 角色也使用此规则，保留底板/装饰。生成仍是原来的单次调用、`n=1`，没有额外去字模型调用。模式关闭时沿用原提示词。

`quickElementFingerprint` 只在 editable 时追加 `{textMode:'editable'}`。缺省及显式 raster 的旧指纹均按字节验证不变；切换后当前不匹配的重绘结果不能组装。

重绘返回后自动用本地 OCR 检查已确认文案；透明结果复用黑白衬底识别/去重。命中时在 ▸ 文字区显示“残留文字”角标、“本地 LaMa 去字”和“重绘本件”。本地检查失败保存原因，不自动重试收费请求。

## 定位公式

总稿紧框 `R=referenceBoundsFor(...)`，输出可见框 `V` 由 `visibleBox(placement.box, placement.alpha)` 乘输出宽高得到，均使用像素：

```text
sx = V.w / R.w
sy = V.h / R.h
x' = V.x + (x - R.x) × sx
y' = V.y + (y - R.y) × sy

横排：字号、字距、行高、基线 × sy
竖排：字号、字距、行高、基线 × sx
```

文字原点逐轴映射，字形保留等比参数，不把 sx/sy 分别压到字形矩阵上。旋转的拉丁行仍按横排字号规则。纯函数 `sheetTextToOutput` 验证了 13% 比例偏差、画外负坐标、退化尺寸和竖排字号；运行时也核对了真实组装产生的紧框/Alpha 可见框映射。

## 竖排与导出

- **PSD**：读取本机 `ag-psd@31.0.2` 的 `LayerTextData.orientation?: Orientation` 接口，写入 `vertical`。真实 `readPsd` 回读方向、文字内容与 PostScript 字体名。
- **canvas**：`textRuns` 逐 Unicode 字符排列，y 递增 `fontSizePx+letterSpacingPx`；换行形成从右向左的新列。`renderText` 与 P4 缓存共用该排字规则。缺省横排保持原行为，海报两个 PSD 回归通过。
- **SVG/PDF**：从原 `partsVector.ts` 提出 `partsSvgText.ts`（任务开始时此文件尚不存在）。横排保持 P5c 输出；竖排只用一个 `<text>`、每字一个显式 x/y 的 `<tspan>`，不使用 `writing-mode`，基线矩阵与 PSD 同源。
- **TIF**：继续从同一 PSD 提取 Layr 段，未另建竖排编码器。沿用既有分层 TIF 路径。

每条文字组装为件上方的独立成员，`posterText.mode='editable'`，方向透传。所有拆件导出在读取原生文字时重新检查本机字体；已组装后卸载字体也会严格报错。切回位图仅删除**本总稿、本构件**的文字成员及其连线，保留其他来源成员；原结果指纹不符时需重新重绘。

canvas/SVG 的横/竖排 × 0°/15° × 左/中/右共 12 组、24 个检查全部满足中心误差 ≤2px、宽高误差 ≤3%。实测最大值见 [verification.json](verification.json)。

## 与 P4 免费路径共存

已有带字高清件开启后，侧窗同时提供“去字重绘本件（推荐，计费 1 次）”和“本地 LaMa 去字（免费）”。前者仍走现有报价确认；后者切换为 result 来源，对原结果 OCR、逐条确认、生成 LaMa 候选并检查残字。只有用户采用候选后才将这次本地去字结果对应为当前模式，再进入同一套原生文字组装/导出。原高清与去字候选都保留。

## 验证与失败记录

全部指定命令的改动前后退出码和通过数见 [命令表](commands.md)，原始记录见 [before](before/commands.json)、[after](after/commands.json)。计数含子脚本，“类型检查/构建”不虚构用例数。

- 单测先记录不存在（1 / 0），补用例后实际 RED 为 2 通过 / 21 失败，最终全部通过，见 [red-unit.log](red-unit.log)。
- 回归曾因新增导出的隔离桩缺项失败；补齐桩接口，未修改原断言。首轮回归保留于 [attempts/first-regression](attempts/first-regression/)。
- 首轮手工框测试未先滚动到可见区域，拖动没有命中；补全测试滚动步骤，位置变化断言未放宽，见 [runtime.log](runtime.log)、[runtime-r2.log](runtime-r2.log)。
- 两个生产边界问题先实际复现，再修复：模式关闭误删其他来源同编号文字（[RED](red-ownership.log)）；字体环境检查期间切画布仍写后台草稿（[RED](red-early-board.log)）。增加来源及活动画布校验后，26 项新运行时检查通过，见 [验证记录](ownership-verified.log)。

**Cargo 环境限制：**原配置前后均在测试运行前因 `msvcp140.dll` 被占用退出 101，没有关闭占用进程。仅本次测试进程设置 `TAURI_CONFIG={"bundle":{"resources":[]}}`，跳过打包资源复制，复用同一个 G 盘 target：基线 31 项、改动后 32 项通过，均保留原有 2 项 ignore。新竖排中文 PDF 专项使用 `--nocapture`，1 项通过，未因缺字体跳过。配置文件和 Rust 生产代码未改；`report.mjs` 逐字比较移除新增测试后的 Rust 文件与起点快照。

测试使用 OCR、字体与绘画输出桩；原生 PDF 测试读取真实系统字体。没有真实模型请求、原生 MOMO GUI 或本轮 Photoshop 回开验收，不把结构回读当成这些验收。无新增依赖。

## 截图清单

真实侧窗组件，900px 高，横排/竖排 × 三主题 × 1280/1440，共 12 张；PNG 尺寸与 SHA256 清单见 [screenshots.json](screenshots.json)。

| 方向 / 主题 | 1280 | 1440 |
|---|---|---|
| 横排 / light | [查看](after/check-3/sheet/popover-horizontal-light-1280.png) | [查看](after/check-3/sheet/popover-horizontal-light-1440.png) |
| 横排 / dark | [查看](after/check-3/sheet/popover-horizontal-dark-1280.png) | [查看](after/check-3/sheet/popover-horizontal-dark-1440.png) |
| 横排 / black | [查看](after/check-3/sheet/popover-horizontal-black-1280.png) | [查看](after/check-3/sheet/popover-horizontal-black-1440.png) |
| 竖排 / light | [查看](after/check-3/sheet/popover-vertical-light-1280.png) | [查看](after/check-3/sheet/popover-vertical-light-1440.png) |
| 竖排 / dark | [查看](after/check-3/sheet/popover-vertical-dark-1280.png) | [查看](after/check-3/sheet/popover-vertical-dark-1440.png) |
| 竖排 / black | [查看](after/check-3/sheet/popover-vertical-black-1280.png) | [查看](after/check-3/sheet/popover-vertical-black-1440.png) |

## 复现

在主仓 PowerShell 中设置以下本次进程环境；构建、浏览器 profile 与临时文件均在 G 盘，沿用现有依赖与 Cargo target。

```powershell
$env:TEMP='G:/Project/momo智能画布/work/build-cache/tmp'
$env:TMP=$env:TEMP; $env:TMPDIR=$env:TEMP
$env:CARGO_TARGET_DIR='G:/Project/momo智能画布/src-tauri/target'
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
$env:MOMO_QA_PORT='1519'
# 仅用于依赖 Vite 的隔离测试页，测试后退出此自有服务。
node node_modules/vite/bin/vite.js --host ::1 --port 1519 --strictPort
# 另一个 PowerShell 窗口：
./docs/qa/parts-workflow-20261104/p9c/run-tests.ps1 -Phase after
# 原配置 Cargo 的资源复制受占用影响时，仅该测试进程：
$env:TAURI_CONFIG='{"bundle":{"resources":[]}}'
cargo test --manifest-path src-tauri/Cargo.toml export
cargo test --manifest-path src-tauri/Cargo.toml export_parts_pdf_vertical_tspans_keep_live_chinese_text -- --nocapture
node docs/qa/parts-workflow-20261104/p9c/report.mjs
```
