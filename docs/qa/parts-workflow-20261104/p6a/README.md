# P6a 跨源 canvas 污染修复 · 2026-11-04

已完成本期前端修复。采用 **A**：共享 `loadImg` 对非 data/blob 来源调用现有 `services/assetFiles.ts::fetchBytes`，取得字节后通过 Blob URL 解码，完成或失败均回收本次对象 URL；原 data/blob 加载方式保留。没有设置 crossOrigin，没有改模型请求、尺寸与 Alpha 判断、结果落库或 Rust。

loadImg 在 13 个文件的 43 个调用位置中主要承担 canvas 解码；少量取尺寸/解码校验也可使用同一入口。高频尺寸缓存有独立实现，不受影响。字节读取已由 fetchBytes 处理 asset.localhost → localAssetPath → plugin-fs，以及 HTTP(S) → xfetch，本次未改字节层。

## 审计和实际改动

完整审计为 [AUDIT.md](AUDIT.md)，逐处清单见 [68 个加载位置](audit-call-sites.md)，原始证据为 [全 src rg 输出](audit-rg-all.txt) 和 [拆件/导出 rg 输出](audit-rg-chain.txt)。除直接 loadImg 调用外，还追踪了 canvasFrom、positionedLayer、renderer.loadImage 和 ag-psd 内部像素读取。

生产改动只有以下 4 个文件：

- `src/core/maskCanvas.ts`：统一像素安全加载；中文短来源及清洗、限长后的失败原因。
- `src/core/quickElements.ts`：inspectResult 读取失败增加“读取结果像素失败：”，原英文诊断保留在后并限长；尺寸/Alpha/达标判断原样保留。
- `src/core/poster/textLayout.ts`：loadPosterImage 改走共享入口，覆盖 partsText.partFontMatches 的字体取样，以及拆件文字渲染共用 fontRenderer。属于审计补全的拆件链路文件。
- `src/core/poster/export.ts`：默认 renderer.loadImage 改走共享入口，覆盖 PSD 共用的图层渲染。属于审计补全的导出链路文件。

另在 `AGENTS.md` 顶部仅增加一行 P6a 约束；新增 `scripts/test-parts-cross-origin.mjs` 及 `scripts/qa/parts-cross-origin-suite.mjs`，本轮证据均在本目录。未修改其他现有测试、未放宽断言、未新增依赖。

任务差异以本轮前像为基准，见 [task-review.diff](task-review.diff)，不把工作树原有修改计入成果。[SHA-256 清单](source-sha256.json) 同时证明 partsAssembly.ts、partsText.ts、partsVector.ts、layering.ts、services/assetFiles.ts 保持本轮开始时的原始字节。

## Red → Green

新脚本启动两个不同端口的本地 HTTP 服务。图片服务返回 `Access-Control-Allow-Origin: *`；对照 Image 不设 crossOrigin，真实 Chromium 中 getImageData、toDataURL、toBlob 全部仍会报 tainted。没有用 data URL 代替跨源源图和结果图。

- **修复前：退出 1，3/17 通过。** [red.log](red.log) 保留 inspectResult、裁片、本地框选、chromaKey、preparePartsAssembly、预览、layeredPsdBytes、文字 canvasFrom 等实际污染堆栈；[结构化结果](red/results.json)。
- **修复后：退出 0，17/17 通过。** [green.log](green.log)、[结构化结果](green/results.json)。相同跨源来源经过真实字节入口解码；PSD 回读核对实际 RGBA，OCR 前处理核对黑白衬底两次调用。另验默认海报渲染器、字体比对、成功/解码失败的对象 URL 回收、data/blob 保留、中文诊断和限长。
- 资产协议额外用隔离 Tauri 标记选择真实 fetchBytes 本地分支，native plugin-fs 用桩记录还原路径并提供图片字节，断言 `G:\qa\result.png` 与实际像素。此项不是原生 GUI 或真实 plugin-fs 权限验收。
- 修复后旧 Image 对照仍然污染；证明没有关闭浏览器安全机制，也没有依赖给 Image 增加 CORS 属性。

## 指定命令前后结果

下表单元格为“退出码 / 通过数”。运行时的子脚本分项一并列出，重复执行的子项不宣称为独立用例总数。

| 命令 | 改动前 | 改动后 |
|---|---|---|
| `node scripts/test-parts-cross-origin.mjs` | 1 / 3/17 | 0 / 17/17 |
| `node scripts/test-quick-elements.mjs` | 0 / 19 | 0 / 19 |
| `node scripts/test-quick-elements-runtime.mjs` | 首次 1 / 0；原命令复跑 0 / 121 | 首次 1 / 0；原命令复跑 0 / 121 |
| `node scripts/test-parts-text-vector-runtime.mjs` | 0 / 54 | 0 / 54 |
| `node scripts/test-parts-export.mjs` | 0 / 34 | 0 / 34 |
| `node scripts/test-parts-assemble.mjs` | 0 / 13 | 0 / 13 |
| `node scripts/test-parts-detect.mjs` | 0 / 13 | 0 / 13 |
| `node scripts/qa/planar-ui.mjs` | 0 / 163 | 0 / 163 |
| `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | 0 / 类型检查通过，计数不适用 | 0 / 类型检查通过，计数不适用 |
| `npm run build` | 0 / 前端构建通过，计数不适用 | 0 / 前端构建通过，计数不适用 |
| `node scripts/test-poster-psd.mjs` | 0 / 1 组（72/300 DPI） | 0 / 1 组（72/300 DPI） |

快速拆件运行时 121 = 执行器 58 + 文字矢量 42 + SVG 几何 12 + 分层 TIF 面板 9；文字矢量运行时 54 = 42 + 12。海报 PSD 脚本以 1 组报告，未虚构内部断言数量。

两轮快速拆件运行时的首次 `page.goto` 都在 30 秒页面 load 等待时超时，当时尚未执行断言。保留了原失败日志；在同一 QA 服务上不改任何代码、参数、超时或断言，原命令重跑全部通过。不能把首次失败写成通过；辅助 suite 的聚合退出码因此均为 1，单命令最终结果见复跑记录。

全部原命令、退出码、首跑与复跑日志路径见 [commands-comparison.json](commands-comparison.json)。原始记录在 [before/commands.json](before/commands.json)、[after/commands.json](after/commands.json)，复跑为各目录的 `quick-elements-runtime-retry.log` 和 `quick-elements-runtime-retry-command.json`。

另执行两个新增脚本的 `node --check`，均退出 0。

## 复跑环境

```powershell
$env:TEMP='G:/Project/momo智能画布/work/build-cache/tmp'
$env:TMP=$env:TEMP
$env:TMPDIR=$env:TEMP
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
$env:MOMO_QA_EVIDENCE='docs/qa/parts-workflow-20261104/p6a/独立复跑'
node scripts/test-parts-cross-origin.mjs
```

共享 suite 只启动独立 Vite QA 服务，监听 `[::1]:14779`，不会运行 tauri dev；结束后关闭本次 QA 服务。基础运行库从已有 C 盘目录只读复用，构建、缓存、下载中间数据、临时文件及证据全部在 G 盘。

未委派、未提交/推送、未启动/强杀/重启 MOMO、未做真实付费模型调用。仅前端变化，现有开发实例可经 HMR 接收；本轮没有操作或验收原生桌面界面，也未重建 Rust 或发行包。
