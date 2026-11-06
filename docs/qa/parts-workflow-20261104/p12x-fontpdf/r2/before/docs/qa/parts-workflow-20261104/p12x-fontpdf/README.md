# P12x-W8 字体墨迹紧框与 PDF 缺字回退

基线：`d4f97e40397c67d59ec4c31f3040acb0a0294df9`。工作区：`G:/Project/momo-wt/p12x-fontpdf`。本轮直接实施，无子 Agent、外部编码服务、付费模型请求；未启动或重启 MOMO、未写 AppData、未改 Rust / partsText.ts / quickElementFingerprint，未提交或推送。

## 结果与边界

所有指定脚本、原生转换验证、tsc 和 build 最终退出 0。两行真实 OCR 标题仍为 SimSun：最近候选虽然同为寒蝉龙藏楷书粗体，但距离 0.814675 / 0.783876 均超过新的 0.73；没有为用户标题放宽阈值。非宋体标题目标仍未达成。此时不能声称已找回原字体或验证原字体身份。

结果明细见 [results.json](results.json)、[完整字体实验](runtime/results.json)、[日志](logs/)、[本任务补丁](task.patch) 与 [改动文件及 SHA256](changed-files.json)。旧 worktree 中其他未提交文件属于基线，不纳入本任务补丁；基线比较使用 git show + no-index，没有写 Git index。

## 墨迹算法

`matchPosterFonts` 新增可选 `tightInk`，生产代码仅拆件 `partsFontMatch.ts` 传 true。不传或显式 false 保持旧的 ROI、渲染、签名与输出；与基线算法的返回 JSON 逐字节一致。

1. 在 ROI 的四边逐通道取中位色作为背景，透明像素按签名相同的白底合成后计算 RGB 欧氏色差 / √3，生成 0–255 直方图。
2. Otsu 最大类间方差分割，色差命名下限 `PART_INK_COLOR_FLOOR=16`，避免低幅纸纹成为墨迹。无强墨迹时保留 ROI 尺寸并使用空签名，避免归一化放大低噪声。
3. 行、列强墨迹投影均需达到 `max(2,ceil(对应维度 × PART_INK_PROJECTION_RATIO))`，其中 `PART_INK_PROJECTION_RATIO=0.015`。仅保留两个方向都有效的强像素，并带回与其相邻一像素、色差 > 16 的抗锯齿，保留真实笔锋而排除孤点。
4. 取上述像素紧框。紧框面积 / ROI 面积 < `PART_INK_MIN_AREA_RATIO=0.04`，或 ≥ `PART_INK_MAX_AREA_RATIO=0.97`，回退原 ROI。输出沿用原 128×48 灰度边缘平方距离，不改字体字形签名或许可权重（开源 0.85、免费商用 0.93）。
5. 竖排同样处理紧框；±90° 先反向转回已有横向字形空间，后续排字、旋转与原位变换保留。真实像素旋转样本的 ±90° 距离均为 0.44341047748812834，与正向完全一致。

复杂底纹、背景边缘或与文字对比很小的区域可能无法可靠取紧框，距离偏大、回退宋体是允许结果。二维边缘签名只提供近似候选，字距、笔画形态、字体池差异也会影响距离；本次不能断言标题仍回退的唯一原因是底纹。

## 校准数据与阈值

只使用本机登记字体和 Chromium 渲染，不下载字体。7 种家族、实际可用的常规/粗体共 10 个 face × 横/竖 2 方向 × 四边分别增加 0% / 8% / 15% 留白 × white / paper / noise 三种底，共 180 个正例。纸色为 #e8d9b9，noise 是同纸色叠加每通道 ±4 的低噪声。空白、条纹、高幅确定性噪点也做同样 9 种变化，共 27 个负例。

校准先从完整登记表确定实际生产候选池，批量实验复用该候选池并附带兜底字体，避免反复扫描本机实测的 2083 项（806 个 family）；正式标题仍扫描完整登记表。候选规则和许可加权不变。

初次实验暴露纯低噪声归一化误匹配及条纹误接收，记录保留于 [calibration-before.json](calibration-before.json) 和 [首次日志](logs/font-runtime-before.log)。修正空签名与笔锋抗锯齿后，最终正例最大距离 **0.693005024**，负例最小距离 **0.761972640**，两者中点 **0.727488832**。按这个间隔取两位小数 **PART_FONT_MAX_DISTANCE=0.73**，较旧 0.78 收紧；与标题是否通过无关。

| 四边留白 | 底色/扰动 | 正例数 | 正例最大距离 | 负例最小距离 | 0.73 接受正例 | 0.73 接受负例 |
|---|---|---:|---:|---:|---:|---:|
| 0% | white | 20 | 0.693005 | 0.770267 | 20/20 | 0/3 |
| 0% | paper | 20 | 0.692845 | 0.770032 | 20/20 | 0/3 |
| 0% | noise | 20 | 0.691024 | 0.762060 | 20/20 | 0/3 |
| 8% | white | 20 | 0.693005 | 0.770267 | 20/20 | 0/3 |
| 8% | paper | 20 | 0.692845 | 0.770032 | 20/20 | 0/3 |
| 8% | noise | 20 | 0.691122 | 0.761973 | 20/20 | 0/3 |
| 15% | white | 20 | 0.693005 | 0.770267 | 20/20 | 0/3 |
| 15% | paper | 20 | 0.692845 | 0.770032 | 20/20 | 0/3 |
| 15% | noise | 20 | 0.691514 | 0.762060 | 20/20 | 0/3 |

| 阈值 | 接受正例 / 180 | 接受负例 / 27 |
|---:|---:|---:|
| 0.6 | 156 | 0 |
| 0.7 | 180 | 0 |
| 0.73 | 180 | 0 |
| 0.75 | 180 | 0 |
| 0.78 | 180 | 9 |
| 0.8 | 180 | 9 |
| 0.85 | 180 | 18 |
| 0.9 | 180 | 18 |

### 混淆矩阵

| 来源风格 / 方向 | 实际所选风格及次数 |
|---|---|
| song / 横 | song: 18 |
| song / 竖 | song: 18 |
| kai / 横 | song: 9 |
| kai / 竖 | song: 9 |
| hei / 横 | hei: 27 |
| hei / 竖 | hei: 27 |
| serif / 横 | sans: 3；serif: 9；other: 6 |
| serif / 竖 | serif: 9；sans: 9 |
| sans / 横 | sans: 15；other: 3 |
| sans / 竖 | sans: 18 |

要求的楷体→黑体 = 0，黑体→宋体 = 0。楷体样本仍有 18 条选到宋类 xiaowei，拉丁风格也存在混淆；不能把两个指定零项或自匹配通过视为整体识别准确率达标。

## 用户标题与预览

素材：`work/build-cache/p12x-fontpdf/fixtures/autumn-poster-crop.png`（407×709）。真实 OCR 框：秋日 [44,210,142,86]，限定美好 [49,291,297,96]。

| 文本 | 排名 | PostScript 名称 | 字重 | 加权距离 |
|---|---:|---|---:|---:|
| 秋日 | 1 | ChillLongCangKaiShu_Bold | 700 | 0.814675 |
| 秋日 | 2 | ChillLongCangKaiShu_Regular | 400 | 0.858799 |
| 秋日 | 3 | ZCOOLKuaiLe | 400 | 0.957295 |
| 秋日 | 4 | NotoSansCJK-Regular | 400 | 0.958908 |
| 秋日 | 5 | SourceHanSansCN-Normal | 400 | 0.958908 |
| 限定美好 | 1 | ChillLongCangKaiShu_Bold | 700 | 0.783876 |
| 限定美好 | 2 | ChillLongCangKaiShu_Regular | 400 | 0.793241 |
| 限定美好 | 3 | SourceHanSerifCN-Bold | 700 | 0.814438 |
| 限定美好 | 4 | Noto-Serif-SC-Bold | 700 | 0.815373 |
| 限定美好 | 5 | xiaowei | 400 | 0.820183 |

两行最终均为 **SimSun 400**。生产取色 `sampleTextColor` 从原像素得到秋日 **#381603**、限定美好 **#391603**。字号分别为 79 / 76.6，变换分别为 [1,0,0,1,41,213.8] / [1,0,0,1,41.1,301.4]。详细行高、基线、实际墨迹框均在 runtime/results.json。

[title-preview.png](title-preview.png) 使用最终字体、字号、位置和真实取色，通过生产 `renderText` 绘制。仅用原图右侧纸色条覆盖原标题供排字审阅，属于审阅合成，非 LaMa 去字或成品质量验收。

## PDF 回退

`parsePartsPdfMissingGlyph` 集中、完整匹配 Rust 文案“字体 X 缺少字形「y」，不允许替换字体”；文案变化、其他错误或无法定位登记字体均保留原错误，不宽泛重试。`PART_PDF_FONT_MAX_RETRIES=3`，即初次调用 + 最多三次重试。

捕获缺字后用登记字体找到失败 face，按 `partFontBaseFamily` 排除该家族及已失败家族，对本次导出副本中的关联文字用 `partFontFallback` 选择覆盖全文的字体；重新生成 SVG 再调转换器。job、渲染缓存与其他格式字体不变。成功后 toast 告知“字体 X 无法嵌入 PDF，本次导出已换用 Y”。无兜底或达到上限时抛出最后错误，保留字体名和缺失字；临时 SVG 仍由 finally 清理。

[原生验证](pdf/native-results.json) 抽取工作区当前 Rust 函数构建测试壳（cargo --offline，不修改产品 Rust）。首次 ToneOZ-Pinyin-WenKai-Medium 真实缺少「限」，第二次 SimSun 成功；[最终 PDF](pdf/native-attempt-2.pdf) 经 `C:/Program Files/Git/mingw64/bin/pdftotext.exe -enc UTF-8` 提取到 **限定美好**。测试走真实 exportParts PDF 分支，准备阶段和存盘/IPC 边界为隔离桩；原生 PDF 字体排版与转换为真实 Rust。未进行 MOMO / Photoshop 原生 GUI 验收。

## 验证与复现

全部最终退出码：

| 命令 | 退出码 |
|---|---:|
| test-parts-font-match | 0 |
| test-parts-pdf-font-fallback | 0 |
| test-parts-export | 0 |
| test-poster-psd | 0 |
| test-parts-ocr-auto-runtime | 0 |
| test-parts-text-sheet-runtime | 0 |
| test-parts-text-vector-runtime | 0 |
| test-parts-text-groups | 0 |
| test-parts-export-nocanvas | 0 |
| test-parts-font-match-runtime | 0 |
| test-parts-pdf-font-fallback --native | 0 |
| tsc --noEmit | 0 |
| build --configLoader runner --outDir work/build-cache/p12x-fontpdf/dist | 0 |

原有 OCR 的 SimSun 断言、手框前 3 候选均非黑体断言及其他旧断言均保留，没有放宽。新增正例全部必须通过阈值、27 个负例全部必须拒绝、纯像素留白/纸色/低噪点/孤点/过小/满框回退、±90° 距离一致，以及显式 tightInk:false 的字节对照。

环境（PowerShell，进程级）：

```powershell
$env:TEMP="$PWD/work/build-cache/p12x-fontpdf"
$env:TMP=$env:TEMP; $env:TMPDIR=$env:TEMP
$env:MOMO_QA_PORT='1448'
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
$env:MOMO_QA_NATIVE_PDF_CACHE="$PWD/work/build-cache/p12x-fontpdf/native-pdf"
$env:PATH="C:/Program Files/Git/mingw64/bin;$env:PATH"
node scripts/test-parts-font-match-runtime.mjs
node scripts/test-parts-pdf-font-fallback.mjs --native
node --import ./docs/qa/parts-workflow-20261104/p12x-fontpdf/cache-hook.mjs scripts/test-parts-text-groups.mjs
./node_modules/.bin/tsc.cmd --noEmit
npm run build -- --configLoader runner --outDir work/build-cache/p12x-fontpdf/dist
```

其他旧回归使用相同环境、独立 MOMO_QA_EVIDENCE 子目录和 cache-hook.mjs；该 hook 仅将旧测试缓存路径映射到本任务 G 盘目录，不改变断言和业务输入。浏览器测试串行复用 1448，Vite 既有配置保留限定入口与 work/docs/src-tauri 监听忽略。构建仅有既有大 chunk 提示，不影响退出码。

本轮改动文件：src/core/poster/textLayout.ts、src/core/partsFontMatch.ts、src/core/partsAssembly.ts；scripts/test-parts-font-match.mjs、scripts/test-parts-font-match-runtime.mjs、scripts/test-parts-pdf-font-fallback.mjs（新增）、scripts/p12-native-pdf.mjs，以及本证据目录。原有换行符保留。
