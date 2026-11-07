# P13-W12 多样本真实验收

本任务只增加发现问题用的验收脚本，不修改产品逻辑、阈值或付费结果指纹，不设产品质量门禁。真实 OCR、LaMa、原生 PDF 和人工看图留给沙箱外执行；`--dry-run` 仅证明隔离流程可运行。

## 计划与范围

1. 扫描任务指定的本工作区夹具，人工查看缩略图并固定样本、可读文字锚点。
2. 复用 `p13-local-runner.mjs` 的显式 Python / models 参数和常驻本地 Worker；使用与 `p13-speed-harness.mjs` 相同的 esbuild + 后台 Chromium + 产品模块方式，运行真实框选、文字、组装和导出代码。
3. 分别保存每张的图片、指标、耗时、问题及流程错误；运行 dry-run 和 TypeScript 检查。产品质量疑点不影响退出码，流程错误退出 1。

## 样本清单与理由

路径均相对于 `work/build-cache/parts-fixtures/`，只读、不加入 Git。文字为人工能读清的锚点，不冒充全文标注，密集乱码不猜写。

| ID | 路径 | 覆盖与选择理由 | 预期文字锚点 |
| --- | --- | --- | --- |
| autumn | autumn-poster-crop.png | 秋日基线、书写风格中文、浅色复杂背景 | 秋日、限定美好 |
| gongfu | real-sheet-gongfu-sunburst.png | 竖排中文、英文、渐变和花纹、多个散件 | 因你闪耀、共赴新程、2027、Happy Year Of The Sheep |
| exhibition | real-20261106/assets/blob-68007130e305.png | 今日真实 3840×1920 展陈总稿、书法标题、渐变、纯数字散件 | 共创辉煌、一起耀未来、启航新征程、2027 |
| complex-41 | poster-rebuild-complex/41.png | 密集小字、价格、多层级排版 | 把日子、慢慢冲开、第二件半价、69 |
| complex-42 | poster-rebuild-complex/42.png | 拉丁单位、摄影及玻璃背景、多元素 | 香遇秋光、限定香氛礼盒、50mL |
| complex-43 | poster-rebuild-complex/43.png | 三产品、浅字、密集小字 | 早晚养护三重奏、精华、面霜、乳液 |
| complex-44 | poster-rebuild-complex/44.png | 照片拼贴、花纹上的字 | 把周末交给山海、山谷漫步、灯塔日落、森林小住 |
| complex-45 | poster-rebuild-complex/45.png | 陶艺、图文混排、密集说明 | 器物之间、当代陶艺特展、2026.10.18、11.08 |
| text-control | real-20261106/assets/blob-68007130e305.png，归一化裁片 `[.53,.70,.33,.27]` | 真实总稿中单独的灰色 2027，补纯文字对照 | 2027（全文） |
| no-text-control | poster-rebuild-complex/44.png，归一化裁片 `[.06,.30,.22,.30]` | 第一张山谷照片内部，补无文字对照；不含标题或说明 | 空（全文） |

原图候选里没有整张纯文字或无文字的总稿，因此保留 8 张完整原图，另加 2 个明确标注的真实裁片，共 10 个输入。所有输入执行同一流程，裁片只影响输入，不改变产品算法。

## 运行

```powershell
$env:MOMO_QA_PORT='1474'
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
node scripts/p13-multisample.mjs --dry-run
# 沙箱外：显式传入已安装的解释器和模型目录；不自动安装、下载或换服务。
node scripts/p13-multisample.mjs --python G:/path/to/python.exe --models G:/path/to/models
```

可用 `--sample autumn,complex-42` 缩小本次输入，`--out` 必须仍在本任务缓存内；默认 `work/build-cache/p13-multi/out/`。模拟和真实运行保存在各自 `dry-run/`、`real/` 子目录，避免覆盖证据。临时目录、浏览器产物、引擎缓存、构建与日志均在 `work/build-cache/p13-multi/`。本地模型路径必须显式提供，禁止使用 AppData；付费绘画和对话出口均为拒绝/桩。

## 实现、常量与产物

只新增脚本与证据，并给 `p13-local-runner.mjs` 增加可选 `options.cache`：它原来固定写 `p13-speed`，本任务显式传入 `p13-multi`；未传参的既有调用保持原路径、行为和换行符。没有产品代码、Rust/Python 源码、依赖或旧断言的改动。

流程为本地像素检测 → 总稿独立 OCR → 只对与文字相交的部件开启产品 OCR → 自动取色、匹配字体及纯文字判定 → 产品预处理去字 → 绘画桩返回图 2 去字裁片 → 产品残字复检/必要时 LaMa → ④ 真实组装模块及隔离画布 → PSD/PDF。拒绝复杂背景或没有本地框时，明确记录 `detection.fallback` 后使用整图手动框继续，不伪称检测成功，不调用收费模型。报告也保留框选漏覆盖的 OCR 行。

每个样本目录保存 `original.png`、`bottom.png`、`assembled.png`、`textBoxes.png`、`comparison.png`、`metrics.json`，以及导出的 PSD/PDF/字体清单与 PDF 检索文本。`summary.json` 包含全部样本、源码/原图 SHA-256、本地任务记录和各步骤耗时；终端汇总表列出疑点。比较图先于两种独立导出落盘，一种格式失败不会阻止另一种或后续样本。流程错误保留记录并最终退出 1。

- OCR 低置信度展示采用当前产品的 `0.6`；预期文字做 NFKC、去空白和大小写归一化，列出缺失锚点及最近行的编辑距离。只有两个全文对照列额外行，其余未标注正文不判错。
- 字色诊断独立采样原图多边形：3×3 邻域通道差 ≤18、与外圈中位底色差 >36 的稳定核心像素取中位数；字色与核心最大通道差 >24 或无可用核心标可疑。该指标是辅助诊断，细笔画、浅字或复杂纹理会出现无核心或混入底纹，必须看图复核；没有用产品取色器自证正确。
- 字体距离为所选实际字体的 `tightInk` 原始距离，不含产品候选的许可优先级加权；同时保存 family、PostScript 名、字号、兜底提示和候选，标签乱码不作为覆盖结论。
- 深色像素定义为 Alpha ≥128、亮度 <128；记录每行去字前后比例，不设置通过阈值。白字或暗背景不能单凭此值判断去字质量。框外变化逐 RGBA 通道容差为 0，授权区域来自产品 `partTextRemovalMask`，记录是否发生尺寸重采样。纯文字透明底板也照实记录，不特判豁免变化。
- 底板独立 OCR 同时保留全部命中，以及按产品已知字、未知字置信度 `0.8` 和 ignored/dismissed 保护规则筛出的残字。
- PSD 从落盘字节用 `ag-psd` 回读层树、组、隐藏状态、原生文字，并与导出清单对照。真实 PDF 通过缓存内离线 Cargo 壳复用当前 `src-tauri/src/export.rs` 原样副本，执行产品 `parts_vector_pdf_from_path`，产品缺字换字体逻辑仍生效；用给定 Git Poppler 的 `pdftotext` 读取实际 PDF，保存全文与缺失字层。此流程不等于 Photoshop/Acrobat 人工视觉验收。

`--dry-run` 会解码全部真实源图/裁片、记录原尺寸和哈希，再用统一的 480×320 合成图与明确标注的 OCR/LaMa 桩驱动产品前端流程；PNG/PSD 写出和 PSD 回读是真实的，字体表缩为 3 个本机常见字体。没有模拟真实图片的识别质量。PDF 只检查前端提交链路、保留 SVG 输入，标 `simulated`，不生成假 PDF，也不宣称 Rust 或可检索文字已验证。真实运行重新枚举本机字体，不使用这份精简表。

## 验证结果

| 检查 | 退出码 | 实测结果 |
| --- | --- | --- |
| `node scripts/p13-multisample.mjs --dry-run` | 0 | 10/10 输入流程完成，0 流程错误；10 个 PSD 落盘并回读，50 张 PNG；PDF 明确为模拟 |
| `node node_modules/typescript/bin/tsc --noEmit` | 0 | 无类型错误 |
| `node --check scripts/p13-multisample.mjs` | 0 | 脚本语法通过 |
| 独立产物/源码哈希/复用 helper 检查 | 0 | PNG/PSD 文件头、逐张层树及源码哈希一致；helper 仅增加可选缓存根，保留原 CRLF，缺省实现与基线一致 |

命令证据和验证范围见 `validation.json`，逐样本简表见 `dry-run-summary.json`；[真实输入缩略图](sample-contact.png) 展示固定的 8 张原图与 2 张裁片。完整逐件数据和运行日志保留在缓存，不复制 PSD 或整套产物到证据目录。

本轮本地桥共 183 次模拟调用（字体 1、OCR 128、LaMa 54），Python 启动数为 0、外部请求数为 0。模拟中记录了 36 行无核心/可疑色与 54 行字体兜底，脚本仍退出 0，证明诊断信息没有成为质量门禁；这些数字来自统一合成图的碎字框与模拟 OCR，不能作为真实原图质量结论。模拟输入没有得到纯文字 `true`，未以此宣称纯文字产品行为已通过。

真实 OCR/LaMa、原生 Rust PDF 编译与可检索文字、真实颜色/字体/去字质量和 Photoshop/原生 GUI 均未验收，需由沙箱外真实运行与人工看图补齐。没有“前后质量提升”实测值，本任务未修改算法或放宽旧断言。
