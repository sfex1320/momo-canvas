# P5c 原位 SVG/PDF 原生可编辑文字 · 2026-11-04

已完成。P4 已采用的可编辑文字在原位 SVG 中为 `<text>/<tspan>`，PDF 嵌入真实字体子集和 ToUnicode，纯矢量/混合两种导出都包含文字。保留位图模式仍按原件处理。只在主仓直接实施；没有委派、提交、推送、增依赖、付费调用，也没有打开、强杀或重启 MOMO。

**Rust 变更须由用户重建现有 Tauri 宿主后生效。** 前端构建已通过，但不代表正在运行的旧 Rust 宿主已更新。未操作 Acrobat / Illustrator；原生软件编辑核对使用下方清单。

## 修改文件与边界

- `src/core/partsVector.ts`：`partSvgText` 纯函数、文字行类型与 `buildPartsSvg` 原生文字分支。函数放在现有文件，不新增源码路径。
- `src/core/partsAssembly.ts`：SVG/PDF 共用原生文字数据，不再传文字 PNG；文字不受位图开关影响，仅有文字也能导出纯矢量总稿。PDF 临时文件创建前刷新 `posterFonts` 校验，并传 `allowLiveText`。
- `src-tauri/src/export.rs`：增加 `allow_live_text`，严格字体匹配与嵌入、5 项新测试；更新现有测试调用签名和显式样例生成入口。
- `src-tauri/src/lib.rs`：拆件 PDF 命令传递新参数。
- `src/modules/canvas/parts/ExportStep.tsx`：增加“文字为可编辑文字，编辑需本机安装同名字体”。
- `scripts/test-parts-text-vector.mjs`、`scripts/test-parts-export.mjs`、`scripts/test-parts-text-vector-runtime.mjs`：扩展相关回归；浏览器几何测试位于本目录 [test-svg-text-runtime.mjs](test-svg-text-runtime.mjs)，随运行时测试执行。
- `AGENTS.md`：仅顶部新增一行 P5c。
- `p5/`：新样例与原样归档、README；`p5c/`：本轮全部证据。

`partsText.ts`、`test-quick-elements-runtime.mjs` 未修改，哈希与起始一致。海报导出、矢量引擎/面板、PSD/TIF 生产代码未修改。工作树原有改动均保留；[本轮差异](task-review.diff) 相对 [起始源码](before/source/)，不将 HEAD 累计 diff 当作本轮变更。完整清单见 [changed-files.json](changed-files.json)，最终源码/样例哈希见 [source-sha256.json](source-sha256.json)。

## SVG 文字几何与一致性

`preparePartText` 已将件内文字变换换算到输出画布：`T输出 = partTextTransform(placement.box, 原件尺寸, 输出尺寸) × T件内`。本轮不再次换算 `box`，字号、字距、行高不再乘输出倍率。

SVG 直接复用海报导出 `textData(text).transform`，即 `T输出 × R(rotationDeg) × Translate(0, baselinePx)`。它与 PSD 原生字层完全同源；canvas 的 `renderText` 使用相同的 `T输出 × R` 并在局部基线上画字，因此两者等价。

对齐 `left/center/right` 对应 `text-anchor=start/middle/end`，字距使用 `letter-spacing`，字体族名加引号，保留 weight/style/color。每行一个 `<tspan>`，`dy` 按行高递进，显式 `y` 保留空行；CRLF 归一化，文字与属性均做 XML 转义。

真实隔离 Chromium 中，同一条经 `preparePartText` 换算的文字分别调用真实 `renderText` 和真实 `buildPartsSvg` 后渲染，逐像素扫描所有 Alpha>0 的外接框。覆盖多行、中英文、XML 特殊字符、1.5px 字距、非等比放置、三种对齐；断言夹具没有被画布边界裁切。

| 旋转 | 对齐情形 | 最大中心误差（输出像素） | 最大宽度误差 | 最大高度误差 |
|---|---|---|---|---|
| 0° | 左/中/右 | 0px | 0% | 0% |
| 15° | 左/中/右 | 0px | 0% | 0% |

未放宽要求：中心≤2px，宽/高≤3%。[逐项数据与 SVG/PNG](verified/runtime-3/svg-text-geometry/results.json)，12 项通过；同轮完整快速拆件运行时也重复覆盖该测试。

## 字体校验与 PDF

前端 PDF 导出刷新真实本机 `posterFonts`：字体族名和选定 PostScript 名都必须精确匹配（忽略大小写），不做子串匹配；缺失时错误包含文字内容、族名及 PostScript 名，在写临时文件前阻止导出。SVG 导出保留族名，由打开它的软件解析。

Rust 先加载系统 fontdb，检查每个 `<text>/<tspan>` 的有效 `font-family`，支持父级继承和内联声明。按完整族名忽略大小写匹配，然后用 fontdb 登记的准确名称查询 weight/style/stretch。主族名缺失不能回退到候选族或默认衬线；解析器的字体选择器也限制在同族，缺字不允许换其他字体，会给中文错误。

`allow_live_text=true` 时使用 `ConversionOptions { embed_text: true, .. }`。`false` 仍拒绝 `<text>/<tspan>`，`vector_export` 和矢量面板固定走 false；重构前转换代码、新 false helper 和实际 `run(...,"pdf",...)` 生成字节全部一致。内嵌 PNG/JPEG 白名单、外链/滤镜拒绝、尺寸/比例与有界文件读取、原子替换/清理保持原有规则，并有新参数路径的拒绝/恢复测试。

中文 Rust 测试先检测 Microsoft YaHei / SimHei；均不存在时写明跳过原因。本机有 Microsoft YaHei，中文嵌入测试和实际样例均已执行。

## 新样例与核验方式

| 文件 | 页面 / 实际尺寸 | 结构 / 实际抽取 |
|---|---|---|
| [纯矢量 PDF](../p5/sample-inplace-vector.pdf) / [SVG](../p5/sample-inplace-vector.svg) | 1 页，192 × 115.2 pt，67.733333 × 40.64 mm | 0 图像；2 字体对象；1 嵌入字体文件；1 ToUnicode；抽取“奔跑” |
| [混合 PDF](../p5/sample-inplace-mixed.pdf) / [SVG](../p5/sample-inplace-mixed.svg) | 同上，和 P5a 完全相同 | 2 图像（蓝圆及 Alpha）；2 字体对象；1 嵌入字体文件；1 ToUnicode；抽取“奔跑” |

真实 P2/P4 `assembleParts` 及文字排版生成夹具，真实 `buildPartsSvg` 生成 SVG，再经 Rust `parts_vector_pdf_from_path` 转换，没有其他 PDF 生成器替代。两份 SVG 的 `<text>` 均为“奔跑”，没有文字 `<image>`。混合版蓝圆保留位图，这是预期设计。

[verify-samples.mjs](verify-samples.mjs) 使用 pdf-lib 回读单页/尺寸、字体对象、嵌入 FontFile、图像对象；解压真实 ToUnicode CMap，核对 `5954` / `8DD1`；再用 PDF.js 的 `getTextContent()` 从实际页面文字操作中抽取，均得到完整“奔跑”。同时关闭系统字体替代，以嵌入字体渲染 800×480 图像进行视觉核对。见 [结构与抽取结果](sample-pdf-structure.json)、[纯版 CMap](sample-inplace-vector-tounicode.txt)、[混合 CMap](sample-inplace-mixed-tounicode.txt)。

已查看 [纯版渲染](sample-inplace-vector-render.png)、[混合渲染](sample-inplace-mixed-render.png)，并与 [组装合成图](../p5/sample-composite-p5c.png) 对照：文字、绿色矩形、蓝圆位置和层叠关系一致。

P5a 原 PDF 原样改名为 [纯版 -p5a.pdf](../p5/sample-inplace-vector-p5a.pdf)、[混合版 -p5a.pdf](../p5/sample-inplace-mixed-p5a.pdf)，原 SVG 也归档为同名 `-p5a.svg`，未删除。4 份归档均与改名前 SHA256 一致，见 [保留证据](p5a-preserved-sha256.json)。P5a 原有渲染、结构、日志没有覆盖。

用户在原生软件中检查：

- Acrobat：选择并复制“奔跑”到文本编辑器，查找“奔跑”应命中。
- Illustrator：打开 PDF/SVG 后确认“奔跑”为文字对象；用文字工具修改内容。本机需安装 Microsoft YaHei / MicrosoftYaHei。
- 对照组装合成图，确认文字在绿件内的位置、字号和层叠关系；两份都应有“奔跑”。纯版两件为矢量，混合版蓝圆为位图。

## 全部指定命令：改动前后

全部最终命令来自同一最终源码；[基线命令](before/commands.json)、[最终命令](commands-final.json) 各 7 条，退出码全部为 0，原始日志均在对应目录。最终完整一轮在 `verified/`；未用缓存命中或跳过当成测试通过。

| 命令 | 改动前：退出码 / 通过数 | 最终：退出码 / 通过数 |
|---|---|---|
| `cargo test --manifest-path src-tauri/Cargo.toml export` | 0 / 26，ignore 2 | 0 / 31，ignore 2 |
| `node scripts/test-parts-text-vector.mjs` | 0 / 9 | 0 / 12 |
| `node scripts/test-parts-export.mjs` | 0 / 29 组 | 0 / 34 组 |
| `node scripts/test-parts-text-vector-runtime.mjs` | 0 / 39 | 0 / 42 + 几何 12 = 54 |
| `node scripts/test-quick-elements-runtime.mjs` | 0 / 58 + 39 + 9 = 106 | 0 / 58 + 42 + 12 + 9 = 121 |
| `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | 0 / 类型通过 | 0 / 类型通过 |
| `npm run build` | 0 / 前端构建通过 | 0 / 前端构建通过 |

附加命令：`node .../p5c/verify-samples.mjs --svg`，0 / 2 份、6 组；`cargo test --manifest-path src-tauri/Cargo.toml export_parts_pdf_samples -- --ignored`，0 / 1 测试生成 2 份；`node .../p5c/verify-samples.mjs`，0 / 2 份、16 组；`node .../p5c/finalize-evidence.mjs`，0 / 文件范围、原样归档、7 条退出码与状态核对。

测试驱动证据：新几何测试先退出 1（纯矢量分支丢掉原生文字），前端导出先退出 1（未传 `allowLiveText`），Rust 新测试先退出 101（2 项失败，原路径拒绝原生字），见 `geometry-red.log`、`export-red.log`、`rust-red.log`。首轮签名迁移尚未更新全部测试调用，Rust 编译退出 101，续修后 31 项通过。新增 UI 导出测试在调整放置后遗漏重新组装，按已有流程补上组装步骤后通过，未放宽任何断言或生产守卫。状态证据脚本首次遇到大工作树输出超出 Node 默认缓冲，设置 16MiB 有界缓冲后核对通过。

仅有既有 Rust 命名/未使用警告、npm 旧环境配置提示和 Vite 大 chunk 提示；最终无失败。

## 复现与状态

```powershell
$env:TEMP='G:/Project/momo智能画布/work/build-cache/tmp'
$env:TMP=$env:TEMP; $env:TMPDIR=$env:TEMP
$env:CARGO_TARGET_DIR='G:/Project/momo智能画布/src-tauri/target'
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
$env:MOMO_QA_PORT='1507'
# 另一个后台终端运行隔离 QA 服务，不是 tauri dev，不打开 MOMO。
node node_modules/vite/bin/vite.js --host ::1 --port 1507 --strictPort
# 在另一终端运行完整验收，使用新目录名保留本次证据。
& docs/qa/parts-workflow-20261104/p5c/run-tests.ps1 -Stage reproduce
# 重生成当前 P5c 样例（原 P5a 归档不要改动）。
$env:MOMO_QA_EVIDENCE='docs/qa/parts-workflow-20261104/p5c/sample-input'
$env:MOMO_QA_P5_FIXTURE=$env:MOMO_QA_EVIDENCE
node scripts/test-parts-export.mjs
node docs/qa/parts-workflow-20261104/p5c/verify-samples.mjs --svg
$env:MOMO_PARTS_PDF_SAMPLE_DIR='G:/Project/momo智能画布/docs/qa/parts-workflow-20261104/p5'
cargo test --manifest-path src-tauri/Cargo.toml export_parts_pdf_samples -- --ignored
node docs/qa/parts-workflow-20261104/p5c/verify-samples.mjs
```

运行前明确核验 `CARGO_TARGET_DIR` 和 TEMP/TMP/TMPDIR 均在 G，复用现有 target 和只读运行库，没有安装依赖或在 C 建立构建缓存。Cargo 后已执行 `git status --short --untracked-files=all`，与起始状态逐项比较：**p5/p5c 证据目录外新增未跟踪文件 0**。见 [Cargo 后状态](verified/git-status-after-cargo.txt)、[最终状态](git-status-final.txt)、[机器核对](git-status-check.json)。没有把已有脏工作树宣称为干净。

已独立审查本轮实际 diff。`git diff --no-index --check` 的退出 1 表示存在差异；stdout 为空，无空白错误，见 [记录](diff-check.json)。当前没有未解决的实质代码/自动验收问题；用户原生 Acrobat / Illustrator 的交互编辑仍按上方清单核对。

本次创建的 1507 端口隔离 QA Vite 服务已通过所属执行会话 Ctrl+C 停止（进程因中断退出），没有操作 MOMO 进程。
