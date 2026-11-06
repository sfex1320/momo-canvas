# P12x-W4 真实文字链路验收

只新增三个 `scripts/p12-text-real-*.mjs` 与本目录证据，不修改产品代码、Rust/Python、既有断言、指纹、账户或依赖；未提交、推送、委派或启动 MOMO。

## 运行

在当前工作区根目录，用 PowerShell：

```powershell
$env:TEMP=(Join-Path $PWD 'work/build-cache/p12x-e2e')
$env:TMP=$env:TEMP
$env:TMPDIR=$env:TEMP
$env:MOMO_QA_PORT='1444'
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
$env:MOMO_QA_PYTHON='C:/Users/96311/AppData/Roaming/site.jinpengi.momo/poster/runtime/Scripts/python.exe'
node scripts/p12-text-real-e2e.mjs --dry-run
node scripts/p12-text-real-e2e.mjs --scenario single --out work/build-cache/p12x-e2e/real-single
# 合并任务集成后完整验收，默认跑 single、merged、mixed 三场景：
node scripts/p12-text-real-e2e.mjs --image work/build-cache/p12x-e2e/fixtures/autumn-poster-screenshot.png --out work/build-cache/p12x-e2e/real
```

`--image` 默认是上面的秋日海报截图；`--out` 默认 `work/build-cache/p12x-e2e/real`，dry-run 默认 `work/build-cache/p12x-e2e/dry-run`；可用 `--scenario single,merged,mixed` 选择子集。输入和输出必须在当前工作区；脚本从自己的路径定位仓库，可在合并后的主仓根目录运行。所有临时目录及子进程 TEMP/TMP/TMPDIR 强制为本仓 G 盘缓存。

依赖：现有只读 node_modules（Vite、ag-psd）、指定的 Playwright/Chromium、本机 poster runtime Python、已安装的 `poster/worker.py` 与 `models/PP-OCRv5_server_det`、`PP-OCRv5_server_rec`、`big-lama.pt`、真实本机字体。PDF 另外需要 cargo/rustc、已有的离线 Cargo 依赖（svg2pdf 0.13.0、roxmltree 0.20.0、svgtypes 0.15.3）和 PATH 上的 `pdftotext`。不安装依赖，不启动桌面宿主。

## 实现与判定

- 隔离 Vite + headless Chromium 调用本仓真实 partsText、partsAssembly、quickElements、partsFontMatch、layering 等代码；未改写产品源码或替换文字处理函数。Vite 只扫描指定入口，忽略 work/docs/src-tauri 的 watch，不设置全局 MOMO_QA_URL。
- `page.exposeBinding` 接到 poster_local 后，以 `python -B <已安装 worker.py> <out/场景/worker/编号-操作>` 执行真实 fonts、ocr、inpaint_lama，传递只读模型路径。请求、输入、蒙版、结果和日志全部留在 out；禁用 pyc，常见模型缓存路径放 G 盘，不写 AppData。真实字体清单仅在本次运行内缓存，并明确标记来源。报告同时保存本仓代码和已安装 worker 的哈希。
- 仅绘画返回值是桩，原图原样返回；对话调用直接抛错，浏览器拦截所有外部网络。不请求绘画/对话服务，不计真实费用。
- 单件：先开总稿 OCR、自动字体/颜色，再由真正的 runQuickElements 接收带字原图，触发残字复检、自动 LaMa、自动采用、④预览和实际 PSD/SVG/PDF 导出。未手动补 OCR、字体、清底或采用来绕过失败。
- 合并件：上下各半先分别开启 OCR，再调用产品 mergeQuickItems；mixed 只给上半开启 OCR，下半保持 raster。合并后不重新 OCR 修补丢失语义。保存合并前/后快照，继续同一链路。
- `report.json` 及各场景子报告包含原始 OCR 文案/置信度/多边形与框、忽略行、字体 family/PostScript/字重/颜色/回退、合并状态、去字前后已知/未知 OCR、自动采用、warnings、实际调用与代码哈希。PSD 用 ag-psd 回读整棵层树，保存底→顶顺序、组名、隐藏、原生文字、字体；SVG 用 DOMParser 提取 text 列表。
- PDF 沿用 p12-native-pdf 的方法，从**当前本仓** export.rs 抽取 pdf_bytes_from_svg 及所需函数到 G 盘临时 Rust 壳，转发实际宽高与 allowEmbeddedImages/allowLiveText。先生成 PDF，再调用 `pdftotext -enc UTF-8`，缺工具或失败明确 blocked，不冒充通过。任一已识别原生文案可检索才通过；全部找不到失败。
- 产物：`out/report.json`，各场景目录的 `report.json`、before.png、after.png、diff.png、layers.png、场景.psd、场景.svg、pdf-input.svg；真实转换成功时另有场景.pdf、场景.pdf.txt。失败前已生成的证据保留，无法生成的文件不会伪造。
- 严格断言：原图须检出「秋日」「限定美好」，after OCR 不再出现；自动采用；PSD 构件组内有底板和原生文字且包含两条文案；SVG 保留两条原生文案；底板确实变更，框外像素逐通道容差 **0**，实际用于导出的底板必须与清底像素一致。授权框是 OCR/文字框按 `max(2, round(0.12 × 短边)) + 1px` 外扩的并集（产品去字边界＋栅格边界），精确范围记录在 pixels.authorizedBoxes，未允许扩大到整幅画面；同时要求至少存在框外像素。
- 真实模式任何阶段错误、断言失败、浏览器异常或外部网络请求均退出 1。预检阻塞也退出 1，且报告含命令、stderr、原始子进程退出码。
- **dry-run 退出 0 只证明脚本/桥接/导出流程可运行**。它用明确标记的 OCR/LaMa/字体桩（LaMa 桩按产品授权蒙版填色），不调用 Rust 或 pdftotext，PDF 标 simulated；acceptancePassed 永远 false。单件所有实际断言须通过；两个合并场景仅允许已知的合并缺陷断言失败，仍完整记录 failed，任何未预期错误或产物缺失退出 1。合并修复后这些断言也可全部通过，无须放宽真实模式。

## 沙箱内实际结果

首次 dry-run 因隔离对话模块未导出 runner 静态导入的符号而未就绪，已补齐只抛错的模块导出。首次验证进程已停止，最终结果以下列重新执行证据为准。

三场景 dry-run 已实际退出 **0**：单件核心断言全部通过，PSD 有构件组＋底板＋3 个原生文字层，SVG 三条文字可读；所有场景产物已生成。两个合并场景照实 failed（详见下节），dryRunHarnessPassed=true、acceptancePassed=false。最终复核结果与证据将在下方记录。

真实单件命令实际退出 **1**，Python 预检 blocked，未执行真实 OCR/LaMa/字体，也未进入真实 PDF 链路。指定 venv 启动器原始退出码 **103**，stderr：

```text
No Python at '"C:\Users\96311\AppData\Roaming\uv\python\cpython-3.11.15-windows-x86_64-none\python.exe'
```

保留指定解释器和模型位置，未更换 Python、改 venv、提权或绕过沙箱。已安装 worker.py 可读（哈希记录在 real-single-report.json），不能据此认定引擎可运行。请合并后在沙箱外按上述命令重跑；这不是「真实引擎通过」。

完整运行产物留在 `work/build-cache/p12x-e2e/`，可搬运的 JSON 证据保存在本目录。PDF 独立工具冒烟结果将补充；它不等于整条真实引擎验收。

## 基线上发现的产品缺陷（不修）

1. merged：mergeQuickItems 保留首件 textConversion，但未把两件文字合并，也未把旧 sheetBox 更新为合并框。产品 partTextState 因范围不匹配失效；清底未触发，after 仍识别目标字，自动采用为 false，PSD/SVG 退化为位图，缺组与原生文字。
2. mixed：首件 OCR、第二件 raster 合并同样留下旧范围，已识别文字失效；after 未变，PSD/SVG 没有原生文字。脚本不替产品修复或自动补识别。

这两项是隔离桩链路上的产品状态/导出事实；本轮没有真实 OCR/LaMa 视觉质量结论，没有 Photoshop 或 MOMO 原生 GUI 验收。

## 最终复核证据

| 命令/检查 | 退出码 | 实际结果 |
| --- | ---: | --- |
| `node --check scripts/p12-text-real-{e2e,browser,native}.mjs`（逐文件） | 各 0 | 三个脚本语法通过 |
| `node scripts/p12-text-real-e2e.mjs --dry-run` | 0 | 三场景流程跑完；单件 16 条通过＋1 条 PDF 模拟；merged 11 条、mixed 10 条产品断言仍失败并完整保留 |
| `node scripts/p12-text-real-e2e.mjs --scenario single --out work/build-cache/p12x-e2e/real-single` | 1 | Python 预检 blocked；基础解释器启动码 103；未宣称真实引擎通过 |
| nativePdfRunner 独立转换 `dry-run/single/single.svg` ＋ `pdftotext -enc UTF-8` | 0 | 当前 Rust 转换器真实编译，PDF 文本为「秋日」「限定美好」「GINKGO AUTUMN 2026」；输入来自合成 dry-run，不是用户图真实链路 |
| 报告/产物/代码哈希复核 | 0 | 三场景 PNG/PSD/SVG 均非空；单件底板变更 3244 像素，152796 个授权框外像素完全不变；9 个所调用产品文件的哈希与运行前一致 |

- [dry-run 完整报告](dry-run-report.json)：acceptancePassed=false，模拟与失败均有显式状态。
- [真实单件阻塞报告](real-single-report.json)：原始命令、stderr 和 103 退出码。
- [独立 PDF 检索结果](native-pdf-smoke.json)、[Rust 构建日志](native-pdf-build.log)。
- [最终语法、产物、像素与哈希验证](verification.json)。

独立 PDF 冒烟所用程序为本任务 `p12-text-real-native.mjs` 导出的 nativePdfRunner，参数为 wMm=40.64、hMm=30.48、allowEmbeddedImages=true、allowLiveText=true；PDF 与 txt 位于 `work/build-cache/p12x-e2e/native-smoke.pdf{,.txt}`。本轮无产品代码改动，因此未重复执行与本任务无关的全量应用构建或历史夹具回归。
