# P3：Photoshop 分层 TIFF 技术样例

状态：仅做文件格式验证，Photoshop 是否显示图层仍待用户实测。没有接入面板、注册命令或替换现有导出路径；没有运行界面 QA、启动或重启 MOMO，也没有提交或推送。

## 实现与复现

- `src/core/psdLayerInfo.ts`：纯函数 `extractPsdLayerInfo(Uint8Array)`，按 PSD v1 的 26 字节头、颜色模式数据、图像资源、图层与蒙版段顺序跳转。返回不含长度字段的 `layerInfo` 和 `globalLayerMaskInfo` 独立副本，段越界/非法头使用中文错误；不支持 PSB。
- `src-tauri/src/layer_export.rs`：新增独立的 `photoshop_tiff_spike_bytes` 和测试。自行写经典大端 TIFF：单 IFD、单 strip、RGBA8、不压缩、ExtraSamples=2、300 DPI。没有新增依赖。现有 `tiff 0.11.3` 编码入口使用原生字节序，无法在当前 Windows 上选择 MM，因此本样例不使用它编码，但用它独立解码。
- `scripts/test-psd-layer-info.mjs`：实际调用 `layeredPsdBytes`，使用现有已安装的 `@napi-rs/canvas` 运行时模拟画布；隔离桌面 API。既测试原始 PSD，也生成固定夹具并检查 Rust 产物。默认读取已安装运行时，亦可通过 `MOMO_QA_NODE_MODULES` 指定路径；不安装依赖、不向该运行时目录写入。

在主仓目录依次执行：

```powershell
$env:CARGO_TARGET_DIR = 'G:/Project/momo智能画布/src-tauri/target'
# TEMP/TMP/TMPDIR 沿用本次提供的 G:/CodexData/tmp。
# Cargo 内部由项目 .cargo/config.toml 强制为 G:/Project/momo智能画布/work/build-cache/tmp。
node scripts/test-psd-layer-info.mjs --prepare
cargo test --manifest-path src-tauri/Cargo.toml layer_export
node scripts/test-psd-layer-info.mjs
node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json
```

`--prepare` 只生成 `reference.psd`、`composite.png`、`layer-info.bin`、`global-mask.bin`，供 Rust 测试读取。Cargo 测试写出 A/B/C 并用 `tiff` 解码，最后 Node 测试从实际 TIFF 读取 Layr 重拼 PSD。夹具文件随样例保留，因此直接执行用户要求的三条测试也可复现。

## 固定画面

所有文件为 1200×800、300 DPI。下表为底→顶，坐标单位为像素。`标题` 是矩形的图层名，没有原生文字。

| 图层名 | 左、上 | 宽×高 | 状态 |
| --- | --- | --- | --- |
| 背景 | 0, 0 | 1200×800 | 实心浅蓝灰 `#e8eef6` |
| 半透明圆 | 140, 100 | 320×320 | 红橙圆，中心 Alpha=127/255，边缘抗锯齿 |
| 标题 | 710, 510 | 381×181 | 实心蓝色矩形 `#2866ad` |
| 隐藏层 | 930, 90 | 151×91 | 绿色矩形，默认隐藏 |

`reference.psd` 为同内容的对照文件，`composite.png` 供检查初始合成外观。

## 字节结构与变体

共同结构：`MM` + TIFF magic 42 + IFD 偏移 8；IFD 按 tag 升序，末尾 next-IFD=0。BitsPerSample 为 4×8，Photometric=2，PlanarConfiguration=1，Compression=1，SamplesPerPixel=4，RowsPerStrip=800，ExtraSamples=2。X/YResolution 均为 RATIONAL 300/1，ResolutionUnit=2（英寸）。主图 RGBA 单 strip 共 3,840,000 字节。

Tag 37724 为 UNDEFINED（类型 7），不是 ASCII/BYTE。内容先写 36 字节 `Adobe Photoshop Document Data Block\0`（ASCII 正文 35 字节及一个 NUL），紧接 `8BIM`、4 字节 key、大端 u32 数据长度、数据及尾部零填充。块长度字段不计外部填充；补齐按每块负载长度计算，不是把整个文件绝对偏移补到 4。主图 strip 自身另按 4 字节对齐。

原始 ag-psd 输出将 Layer info 尾部补到 4 字节。为避免 A/B 完全相同，脚本独立扫描四份图层记录与通道长度，证明通道数据后的两个字节均为冗余零填充后，只从对照 PSD 删除这 2 字节，并同步更新内外长度。规范化后 Layer info 为 **81,010** 字节（模 4 余 2，符合 PSD 的偶数字节长度要求），经 `readPsd` 验证内容未变。A/B/C 都从此 `reference.psd` 原样复制同一 Layr，不重排或重写层记录。

| 文件 | Layr 长度字段 | Layr 外部补齐 | 后续块 | 用途 |
| --- | --- | --- | --- | --- |
| A-MM-pad4.tif | 81,010 | 2 个零字节 | 无 | 首选：MM + 4 字节补齐 |
| B-MM-pad2.tif | 81,010 | 0 | 无 | 对照：MM + PSD 式 2 字节补齐 |
| C-MM-pad4-lmsk.tif | 81,010 | 2 个零字节 | LMsk，16 字节 | 验证显式全局蒙版块是否影响读取 |
| D-II-pad4.tif | — | — | 未生成 | 没有可靠的小端转换器，按任务允许跳过 |

C 的 `LMsk` 负载为 16 字节，无内嵌 u32 长度：颜色空间=0，4 个颜色分量=0，opacity=100，kind=128，末尾 3 字节零填充。它是无区域像素的中性全局蒙版参数，不添加第五个图层。没有使用空的 LMsk 块；它也不是把四个零长度字节当蒙版数据。

D 需要转换层数、位置、通道 ID/长度、额外数据长度、Unicode `luni` 字符、RLE 压缩代码/逐行长度，以及潜在附加块内部字段；仅交换外层整数或每两/四字节整体翻转会损坏字符串和压缩数据。本次没有这样的完整转换器，故没有伪造 II 文件。

最终字节摘要如下，37724 的偏移均为 218，Layr 数据均从偏移 266 开始。详细层记录见 `self-check.json`，SHA256 及原有 Rust 代码保持检查见 `scope-and-hashes.json`。

| 文件 | 文件字节数 | 37724 字节数 | 主图 strip 偏移 |
| --- | --- | --- | --- |
| A-MM-pad4.tif | 3,921,280 | 81,060 | 81,280 |
| B-MM-pad2.tif | 3,921,276 | 81,058 | 81,276 |
| C-MM-pad4-lmsk.tif | 3,921,308 | 81,088 | 81,308 |

`reference.psd` 共 143,991 字节；其中 Layr 数据为 81,010 字节。主图 strip 长度均为 3,840,000 字节。

## 自检范围与风险

- Rust：非法尺寸/像素长度/零 DPI/补齐参数/蒙版长度拒绝；实际半透明与全透明 RGBA 保留；A/B/C 主图尺寸、DPI、ExtraSamples、37724 签名/长度、Layr/LMsk 字节、完整主图像素及单 IFD 回读。
- Node：真实 `layeredPsdBytes` 的 4 层；非法头和各段越界、Buffer 子视图、返回副本、空图层段、非空全局蒙版截取。独立读取 TIFF IFD 和 UNDEFINED 类型，从 TIFF 取出的 Layr/LMsk 重新拼成 PSD，经 ag-psd 检查 4 层的层序、中文名、位置、隐藏标记和所有图层逐像素一致；圆心 Alpha=127。
- 上述回读证明数据可恢复，**不能证明 Photoshop 接受私有标签封装**。尤其 A/B 只有一个 Layr 块，差异在末尾填充；Photoshop 可能忽略两者的差异。C 多一个 LMsk，可观察下一个块的读取。是否需要其他 Photoshop 私有资源、特定版本兼容性均未验证。
- 仅覆盖 RGB8、普通位图图层、正常混合。没有覆盖 CMYK、16/32 位、PSB、组、图层样式、智能对象、原生文字或超大文件。没有嵌入 ICC 配置；跨软件色彩管理可能使显示略有差异。
- 测试夹具依赖当前安装的 ag-psd 31.0.2 和画布运行时；如果更换运行时导致编码长度/像素变化，脚本会明确失败，不能把旧候选当成新夹具通过。

## 用户 Photoshop 检查清单

先打开 `reference.psd` 确认基准，再分别打开 A、B、C，记录 Photoshop 版本与每份结果；不要仅通过缩略图或合成预览判断。

1. 是否正常打开，是否出现损坏/图层数据无法读取提示。
2. 图层面板是否恰好 **4 层**；从顶到底应是「隐藏层」「标题」「半透明圆」「背景」。中文名是否正确，无乱码。
3. 右下蓝矩形、左上半透明圆的位置和尺寸是否与上表及 PSD 一致，层间移动是否独立。
4. 「隐藏层」初始应无眼睛，右上绿色矩形不可见；手动显示后应出现在 (930,90)，并能再次隐藏。
5. 隐藏「背景」检查圆的透明边缘及约 50% 中心透明度，再恢复背景；矩形不应混入圆层或背景。
6. 图像大小应为 1200×800，分辨率 300 像素/英寸。比较三份的图层读取及显示结果。

在用户确认结果之前，本技术验证不进入面板或右键导出。

## 测试结果与退出码

最终验收结果：

| 命令 | 退出码 | 结果 / 日志 |
| --- | --- | --- |
| `node scripts/test-psd-layer-info.mjs --prepare` | 0 | 固定 PSD 及夹具生成，截取测试通过 |
| `cargo test --manifest-path src-tauri/Cargo.toml layer_export` | 0 | 5 通过、0 失败；3 个新增测试及 2 个原有导出回归；`cargo-test.log` |
| `node scripts/test-psd-layer-info.mjs` | 0 | A/B/C 的 TIFF/PSD 回读及逐像素检查通过；`node-test.log` |
| `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | 0 | 类型检查通过；`tsc.log` 为空 |
| `node --check scripts/test-psd-layer-info.mjs` | 0 | Node 语法检查通过 |
| `git diff --check -- src-tauri/src/layer_export.rs` | 0 | 无空白错误（Git 提示现有换行转换规则） |
| Node 范围审计与 SHA256 记录 | 0 | 去除新增函数及测试模块后，与任务开始时 Rust 文件完全一致 |

Cargo 有项目既存的未使用/命名等警告，未为消除警告改动其他文件。没有运行全项目所有测试或界面 QA。

开发过程中保留的失败记录：初次 Node 测试因新模块尚不存在退出 1；固定夹具的补齐差异断言退出 1 后，将圆直径从 321 改为 320；返回副本断言退出 1 后，修正 Buffer.slice 共享内存问题；Rust 测试先于实现，因函数尚不存在退出 101（`cargo-red.log`）；第一次写出回读因签名把 NUL 漏计为 35 字节退出 101（`cargo-signature-failure.log`），已改为按完整字节串长度计数 36。最终上述指定检查全部通过；各次测试退出码也记录于 `command-results.json`。

## 依据

- [Adobe Photoshop File Formats Specification](https://www.adobe.com/devnet-apps/photoshop/fileformatashtml/)：PSD 各段、Layer info、全局图层蒙版。
- [Adobe Photoshop TIFF Technical Notes，2002-03-22，第 11 页](https://alternatiff.com/resources/TIFFphotoshop.pdf)：37724 类型、签名与 Layr/LMsk 封装。
- [Krita 官方格式说明](https://docs.krita.org/en/general_concepts/file_formats/file_tif.html)及[官方源码 writeTiffImpl](https://github.com/KDE/krita/blob/master/libs/psd/psd_layer_section.cpp)：Photoshop 风格分层 TIFF 与字节序处理。
- [psdtags 作者源码](https://github.com/cgohlke/psdtags/blob/master/psdtags/psdtags.py)：交叉核对块长度与外部填充的区分。未复制代码或新增依赖。
