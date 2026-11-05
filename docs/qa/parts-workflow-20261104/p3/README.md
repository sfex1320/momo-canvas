# P3 Photoshop 分层 TIF 正式接入 · 2026-11-04

正式采用用户已验证的变体 A：大端 MM，Tag 37724 为 UNDEFINED（7），签名为 `Adobe Photoshop Document Data Block\0`，仅一个 `8BIM Layr` 块。长度字段记录原始 Layr 长度，负载补齐到 4 字节，不写 LMsk。用户已在 Photoshop 确认首轮 A/B/C 均可显示 4 层、中文层名、隐藏层与半透明圆；本轮组装样例的原生文字工具可编辑性仍待用户验证。

已完成正式命令、面板⑤与右键入口、自动回归和第二轮文件。没有委派、提交、推送、收费生成或启动/重启 MOMO；本轮浏览器是隔离无头测试，未声称完成原生 Tauri 或 Photoshop GUI 验收。Rust 变更需要用户在现有 `tauri dev` 宿主中重建后生效；前端构建不代表发行版已更新。

## 本轮改动

| 文件 | 内容 |
| --- | --- |
| `src-tauri/src/layer_export.rs` | 正式 MM/RGBA8/PackBits 编码、DPI、尺寸限制、同目录临时写入与替换；删除多页实现和技术变体参数；4 项新测试，保留印刷 RGB 回归 |
| `src-tauri/src/lib.rs` | 注册 `layer_export_photoshop_tiff(png, layerInfo, outPath, dpi)`，移除多页命令 |
| `src/core/layering.ts` | 新增 `exportPhotoshopTiff(opts, dpi)`，复用 `layeredPsdBytes` 和既有 `extractPsdLayerInfo`；删除 `exportLayeredTiff` 及逐层 PNG 中转 |
| `src/core/partsAssembly.ts` | `tiff` 格式接入正式函数，沿用组装、隐藏参考和原生文字数据 |
| `src/modules/canvas/parts/ExportStep.tsx` | 桌面开放分层 TIF，浏览器置灰；显示跨软件兼容提示 |
| `src/modules/canvas/SmartCanvas.tsx` | 仅右键导出相关的导入、分支与文案改为「导出分层 TIFF（Photoshop）」 |
| `scripts/test-parts-export.mjs` | 扩展为 8 组真实组装/同源 Layr/取消/海报分支/浏览器/入口回归，准备第二轮夹具 |
| `scripts/test-psd-layer-info.mjs` | 保留截取边界回归；正式文件逐行解压、逐层回读；输出改到 p3 并支持 `MOMO_QA_EVIDENCE` |
| `scripts/test-quick-elements-runtime.mjs` | 更新⑤按钮断言，并调用 P3 模式测试 |
| `scripts/test-photoshop-tiff-runtime.mjs`（新增） | 真实 ExportStep 的桌面、浏览器、过期组三种状态；桌面点击传 `tiff` |
| `scripts/qa/run-parts-p3.ps1`（新增） | 显式核验 G 盘 target/temp，记录全部指定命令的日志与退出码 |
| `AGENTS.md` | 只新增顶部一行本期说明 |

`src/core/psdLayerInfo.ts`、两份海报 PSD 测试脚本均未修改。`layeredPsdBytes`/`exportLayeredPsd` 原逻辑及 Rust 印刷 `export_rgb_tiff` 已与起始快照比较，保持不变。未修改海报导出实现、`production_tools.py`、依赖或其他人的代码。

起始快照位于 [before/source](before/source/)，本轮相对快照的差异见 [task-review.diff](task-review.diff)，文件与哈希见 [changed-files.json](changed-files.json)。

## PackBits 和写入

- 按 RGBA 扫描行独立编码。连续相同字节达到 3 个时写重复包，控制字节为 `257 - 长度`；其余写字面包，控制字节为 `长度 - 1`。两类包均最多 128 字节，不跨行、不产生 -128 空操作包。
- 主图单 IFD、单 strip，Compression=32773、PlanarConfiguration=1、SamplesPerPixel=4、BitsPerSample=8/8/8/8、ExtraSamples=2（非预乘 Alpha）。PackBits 按字节运行，交错 RGBA 的压缩率取决于颜色，不保证比原始数据更小。没有新增依赖。
- X/YResolution 为 DPI/1，ResolutionUnit=2。先读 PNG 头核验边长≤8192、面积≤24,000,000，再解码；不允许空尺寸或零 DPI。前端也先检查合成 PNG 尺寸与输出一致。
- 完整编码成功后，用 `create_new` 在目标同目录创建唯一 `.tmp`，`write_all` + `sync_all`，关闭句柄后 `rename` 替换目标。失败清理本次临时文件，不先删除原文件；测试已在本机验证覆盖原文件及替换失败的保留/清理路径。
- Rust 用现有 `tiff` crate 独立解码，覆盖重复段、字面段、128 字节边界、短行、透明色和多个行宽；Node 另行验证每行压缩包边界与所有字节精确消费。

## 旧路径删除证据

```text
rg -n 'exportLayeredTiff|layer_export_tiff|LayerFileInput|pub fn export_tiff|photoshop_tiff_spike_bytes|block_alignment' src src-tauri/src
退出码 1：无匹配
```

没有其他生产调用方。删除了前端旧函数、临时 PNG/清理中转、Rust 多页命令/注册、LayerFileInput、export_tiff、多页测试和样例变体参数。记录见 [removed-path-grep.txt](removed-path-grep.txt)。测试中保留旧符号「应不存在」断言；既有 `scripts/run-task-coverage.json` 中有历史覆盖率键，它不是调用方，本轮未改该无关索引。旧 p3-spike 文档是历史证据，不做文本替换。

## 第二轮样例与 Photoshop 检查

下载/打开 [sample-assembled.tif](sample-assembled.tif)，对照 [sample-reference.psd](sample-reference.psd) 和 [sample-composite.png](sample-composite.png)。尺寸 **800×480**、**300 DPI**，共 **5 层**。文件由真实 `assembleParts → partsExportData → layeredPsdBytes → extractPsdLayerInfo → export_photoshop_tiff` 生成；沿用 P2 的透明部件/人工放置结构和 P4 的已校对、已采用去字候选/原生文字结构。模型、OCR、去字和桌面接口使用隔离桩，不调用付费服务。

PSD 数组按底→顶，预期如下；Photoshop 图层面板通常按相反方向显示。

| 层名（底→顶） | 左、上 | 宽×高 | 状态 |
| --- | --- | --- | --- |
| 原总稿（参考） | 0, 0 | 800×480 | 隐藏 |
| 底色 | 0, 0 | 800×480 | 不透明浅米色 |
| 绿件 | 80, 96 | 240×200 | 周围真实透明，内部绿色矩形 |
| 文字 · 奔跑 | 106, 148 | 120×74 | P4 原生文字，内容「奔跑」，MicrosoftYaHei |
| 半透明蓝圆 | 480, 144 | 200×200 | 周围透明，圆心 Alpha=127/255 |

绿件和蓝圆的位置为含透明留白的完整件画板；文字框为 P4 渲染缓存的实际边界。详细结构见 [sample-structure.json](sample-structure.json)。Layr 共 122,232 字节，Tag 37724 共 122,280 字节；仅 Layr，无 LMsk。

请在 Photoshop 检查：

1. 正常打开、没有损坏提示，图层恰好 **5 层**，层名与上表一致，中文无乱码。
2. 各件可独立选择/移动；切换参考层与组装层显示，检查各件与原总稿的位置和比例对齐。
3. 「原总稿（参考）」初始没有眼睛；开启后能看到完整原总稿，再关闭。
4. 隐藏底色检查绿件、蓝圆的透明留白及蓝圆约 50% 透明度；恢复底色检查合成外观。
5. **用文字工具点击「文字 · 奔跑」，确认能否修改汉字并保存回开。** 自动回读只证明 TIFF 内 TySh/文字数据存在且可还原，不能证明 Photoshop 提供文字编辑。如果不能编辑，请记录 Photoshop 版本、提示与结果，后续按用户要求改为栅格化；本轮未擅自栅格化。
6. 图像大小显示 800×480，分辨率 300 像素/英寸。其他软件只读取合成图属于本功能声明的兼容范围。

## 命令、退出码和通过数

所有下列基线及最终命令退出码均为 **0**。计数沿用各脚本输出口径，未把类型检查/构建算成用例。

| 指定命令 | 改动前：退出码 / 通过数 | 改动后：退出码 / 通过数 | 最终日志 |
| --- | --- | --- | --- |
| `cargo test --manifest-path src-tauri/Cargo.toml layer_export` | 0 / 5 项 | 0 / 5 项，0 失败 | [after/check-0.log](after/check-0.log) |
| `node scripts/test-psd-layer-info.mjs` | 0 / PSD 截取回归 + A/B/C 3 份 | 0 / PSD 截取回归 + 正式 TIFF 7 组 | [final/check-1.log](final/check-1.log) |
| `node scripts/test-parts-export.mjs` | 0 / 5 组 | 0 / 8 组 | [final/check-0.log](final/check-0.log) |
| `node scripts/test-quick-elements-runtime.mjs` | 0 / 58 + P4 20 = 78 项 | 0 / 58 + P4 20 + P3 3 = 81 项 | [after/check-3.log](after/check-3.log) |
| `node scripts/test-poster-psd.mjs` | 0 / 1 套（2 档 DPI + 2 项拦截） | 0 / 同一套全部通过 | [after/check-4.log](after/check-4.log) |
| `node scripts/test-poster-product-psd.mjs` | 0 / 1 套（2 种 Alpha 场景 + 无效归属拦截） | 0 / 同一套全部通过 | [after/check-5.log](after/check-5.log) |
| `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | 0 / 类型检查通过 | 0 / 类型检查通过 | [final/check-2.log](final/check-2.log) |
| `npm run build` | 0 / 构建通过 | 0 / 构建通过 | [final/check-3.log](final/check-3.log) |

原始命令记录：[before/commands.json](before/commands.json)、[after/commands.json](after/commands.json)、[final/commands.json](final/commands.json)。`final` 是末次尺寸校验改动后的相关检查；Rust、面板与海报代码此后未变，因此复用已通过的对应结果，不机械重跑整轮。P3 桌面/浏览器组件测试也独立运行一次，退出码 0、3 项通过，随后已包含在指定运行时命令中。

环境记录：[before/environment.json](before/environment.json)、[after/environment.json](after/environment.json)。执行前显式确认 `CARGO_TARGET_DIR=G:/Project/momo智能画布/src-tauri/target`，`.cargo/config.toml` 的 target/tmp/ORT 缓存均在 G 盘，TEMP/TMP/TMPDIR 均为 G 盘项目临时目录。复用原有依赖和构建缓存，未新增依赖。Cargo 有既有未使用/命名警告，Vite 有既有分包/包大小提示，均不是失败。

复现方式（不运行 tauri dev、不打开 MOMO）：

```powershell
$env:TEMP='G:/Project/momo智能画布/work/build-cache/tmp'
$env:TMP=$env:TEMP; $env:TMPDIR=$env:TEMP
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
# 在一个后台终端启动隔离QA Vite，验收完仅停止这个QA服务。
node node_modules/vite/bin/vite.js --host ::1 --port 1493 --strictPort
# 另一个终端执行；固定夹具已随本目录保留。
pwsh -NoProfile -File scripts/qa/run-parts-p3.ps1 after
```

## 开发失败与证据保留说明

- Rust 红灯退出 101：新函数尚不存在，另有测试 UTF-8 字节字面量写法错误；修正测试字面量后完成正式实现，最终 5 项通过。见 [red-cargo.log](red-cargo.log)。
- 前端红灯退出 1：最初隔离桩漏了依赖/edges；补齐测试环境后真实捕获 `tiff` 仍落旧 RGB 命令，随后接入正式路径。见 `red-export*.log`，没有放宽生产断言。
- 补充合成尺寸不匹配断言后退出 1，原先先进入 PSD 库，抛英文错误。见 [composite-size-failure.log](composite-size-failure.log)。已修生产代码，将中文尺寸校验前移；同一断言现通过。
- 首次本地记录命令尝试调用 `python`，环境未安装该命令（退出 1），未写入文件；随后直接用现有 Node 完成，不安装工具。
- **证据目录偏差：**基线原版 `test-psd-layer-info.mjs` 写死 `p3-spike`，曾原样重写其 `reference.psd/composite.png/layer-info.bin/global-mask.bin/self-check.json`。发现后已修为 p3 并支持环境变量。旧索引中全部 7 个二进制产物与历史 SHA256 完全一致，核验见 [spike-preservation.json](spike-preservation.json)；旧 self-check 没有独立原始哈希，不能额外声称逐字核验。未把本轮新文件写入旧目录，旧 A/B/C 文件内容保持不变。

本轮自动检查通过范围为编码、数据、隔离组件和前端构建；原生桌面重建后的命令连接及第二轮 Photoshop 文字工具检查仍由用户执行。
