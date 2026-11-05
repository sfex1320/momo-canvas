# P5c 原位总稿原生文字 · 2026-11-04

当前 `sample-inplace-vector.pdf` / `sample-inplace-mixed.pdf` 均包含原生可编辑「奔跑」，SVG 中为 `<text>`，不再嵌入文字 PNG。文字不受“包含未矢量化部件”开关影响。编辑需本机安装同名字体，本样例为 **Microsoft YaHei / MicrosoftYaHei**。未操作 Acrobat / Illustrator；以下是提供给用户的原生软件检查清单。

| 当前样例 | 页面 / 尺寸 | 内容 |
|---|---|---|
| [纯矢量 PDF](sample-inplace-vector.pdf) / [SVG](sample-inplace-vector.svg) | 1 页，192 × 115.2 pt（67.733333 × 40.64 mm） | 绿件和蓝圆为矢量，原生「奔跑」，0 图像对象 |
| [混合 PDF](sample-inplace-mixed.pdf) / [SVG](sample-inplace-mixed.svg) | 同上，原尺寸未变 | 绿件矢量，蓝圆 PNG + Alpha，原生「奔跑」，2 图像对象 |

两份 PDF 均有 2 个字体对象、1 份嵌入字体子集、1 份 ToUnicode；pdf-lib 解压 CMap 核对 U+5954 / U+8DD1，PDF.js 从实际页面文字操作中均抽取到「奔跑」，未依赖元数据或人工目测猜测。渲染见 [纯版](../p5c/sample-inplace-vector-render.png)、[混合版](../p5c/sample-inplace-mixed-render.png)，对照 [组装合成图](sample-composite-p5c.png)。

- Acrobat：用选择工具选中「奔跑」，复制到文本编辑器应得到这两个字；查找“奔跑”应命中。
- Illustrator：打开 PDF / SVG 后，「奔跑」应为文字对象；使用文字工具修改内容。需安装 Microsoft YaHei；若提示缺字体，先安装同名字体。
- 与组装合成图对照，检查文字在绿色矩形内的位置、字号与层叠关系；两份都应有「奔跑」。
- 纯版选择绿件/蓝圆应为矢量；混合版蓝圆保持位图，这是预期设计。

P5a 原 PDF 和 SVG 已原样改名保存为 [纯 PDF](sample-inplace-vector-p5a.pdf)、[混合 PDF](sample-inplace-mixed-p5a.pdf)、[纯 SVG](sample-inplace-vector-p5a.svg)、[混合 SVG](sample-inplace-mixed-p5a.svg)，没有删除；[SHA256 前后相同](../p5c/p5a-preserved-sha256.json)。旧渲染与旧结构证据保持不变。

本轮实现、几何误差、字体规则、全部命令与退出码、复现步骤见 [P5c 验收记录](../p5c/README.md)。重生成当前样例使用 P5c 记录中的命令；下方是 P5a 历史记录，不要用历史 `--svg` 命令覆盖当前样例。

## P5a 历史记录（对应 *-p5a 文件）

已完成纯矢量/混合 PDF、SVG 同源组装、桌面按钮和样例。直接在主仓实施，无委派、无新依赖、无提交/推送、无真实模型调用；未打开、强杀或重启 MOMO，也未执行 tauri dev/发行打包。Rust 新命令需用户重建现有 Tauri 宿主后生效；前端 build 不能代替原生宿主重建。

## 改动与边界

本轮只修改以下 7 个已有文件及本 P5 目录。工作区原有大量未提交内容保留，以 [起始源码](before/source/) 和 [本轮 diff](task-review.diff) 区分，不以 HEAD 的累计 diff 认领他人改动。

- `src-tauri/src/export.rs`：抽出 `pdf_bytes_from_svg`；新路径有界读取 SVG（读前 metadata 检查，读取中再限 256MiB），同目录临时 PDF 写入、sync、rename 替换，失败清理并保留旧成品；6 个新增常规测试和 1 个 ignore 样例生成测试。旧常规 PDF 测试统一改为 `std::env::temp_dir()`，不再受自定义证据目录影响。
- `src-tauri/src/lib.rs`：注册 `parts_vector_pdf`，spawn_blocking 执行。
- `src/core/partsAssembly.ts`：共享 `partsVectorSvg`，SVG/PDF 复用完全相同的部件、原位框、文字位图和底色；PDF 先保存对话框，取消无临时文件，文件方式传给 Rust，finally 清理；保存框和写临时文件期间矢量变化会拦截。
- `src/modules/canvas/parts/ExportStep.tsx`：原卡片 SVG / PDF 两个按钮，浏览器 PDF 置灰并给出 title，保留旧 SVG 可访问名称，增加一行 DPI/混合说明。
- `scripts/test-parts-export.mjs`：扩展本机 I/O 桩与共享输入检查，从 17 组到 29 组。
- `scripts/test-parts-text-vector-runtime.mjs`：保留全部旧断言，新增浏览器 PDF 禁用/说明和三主题 640px 检查，从 20 项到 22 项。
- `AGENTS.md`：仅改顶部 P4 行中“SVG→PDF 本期不提供”这一处措辞。

`partsVector.ts` 和 `quickElements.css` 未修改；矢量引擎、矢量面板、海报导出均未改动。

## data URL 白名单与旧入口回归

混合模式使用 roxmltree 逐个检查 `<image>`：每个 `href` / `xlink:href` 的值必须精确以 `data:image/png;base64,` 或 `data:image/jpeg;base64,` 开头。不允许文件路径、相对路径、http/https、file:、WebP、SVG data URL、空值或缺失 href；双 href 任一不合格也拒绝。前端正常位图与 P4 文字均经 PNG 内嵌。`<text>` / `<tspan>` 与滤镜仍拒绝，`resolve_string` 始终返回 None，不读取外链图片。

`run_pdf` 调用共享函数时固定 false；旧的文字/64MiB 限制、位图/滤镜拒绝、尺寸/比例校验、字体加载和 svg2pdf 参数保持不变。测试 `export_parts_pdf_legacy_vector_export_bytes_unchanged` 固定了重构前的转换代码，对同一 SVG 比较：旧代码字节 = 新 false helper 字节 = `export::run(...,"pdf",...)` 实际落盘字节。测试通过，采用比“页面与对象结构相同”更严格的逐字节断言。

新增 Rust 测试还覆盖 PNG 与 xlink 成功且有 Image XObject、纯模式图片拒绝、外链白名单拒绝、文字/滤镜/比例/尺寸拒绝、SVG 超限、已有输出替换和失败清理。常规 Rust 测试只用 temp_dir；访问样例的测试有 `#[ignore]`。

## 两份样例

样例复用 `scripts/test-parts-export.mjs` 中 P2 原位组装 / P4 已校对中文文字夹具，真实运行 assembleParts、文字排版与 partsExportData。两个简单 SVG 是夹具矢量，不是自动描摹质量证明。样例 SVG 由真实 `buildPartsSvg` 在隔离 Chromium DOM 中生成，再经新 Rust 文件入口转换，没有使用其他 PDF 生成器替代。

| 文件 | 页面 / 实际尺寸 | 结构 |
|---|---|---|
| [sample-inplace-vector-p5a.pdf](sample-inplace-vector-p5a.pdf) | 1 页；192 × 115.2 pt；67.733333 × 40.640000 mm | 绿矩形、半透明蓝圆两件矢量 + 底色；0 个图像 XObject；不含文字位图 |
| [sample-inplace-mixed-p5a.pdf](sample-inplace-mixed-p5a.pdf) | 1 页；192 × 115.2 pt；67.733333 × 40.640000 mm | 绿件矢量 + 未矢量化蓝圆 PNG + P4“奔跑”文字 PNG + 底色；4 个图像 XObject（2 张图及其 2 张 Alpha 软蒙版） |

输出像素为 800 × 480，DPI=300，毫米按 `px / dpi * 25.4`，pt 按 `px / dpi * 72`。pdf-lib 已独立解析页数、页面尺寸（误差 ≤0.5pt）与图像对象：[结构结果](sample-pdf-structure.json)。PDF.js 以 300DPI 渲染后检查位置，见 [纯矢量渲染](sample-inplace-vector-render.png)、[混合渲染](sample-inplace-mixed-render.png)、[组装合成图](sample-composite.png)。矩形、圆和文字位置一致；纯矢量版按要求省略文字位图。未操作 Acrobat / Illustrator 原生界面。

用户在 Acrobat / Illustrator 中检查：

- 页面宽 67.733mm、高 40.640mm，单页；不要将查看器的适合窗口倍率当成实际尺寸。
- 与组装合成图对照，绿件、蓝圆、文字位置和层叠关系一致；纯矢量版应无“奔跑”。
- 放大或在 Illustrator 中选择矢量路径，确认纯版两件、混合版绿件边缘保持矢量。
- 混合版蓝圆与“奔跑”为原位嵌入位图，透明边缘、位置及遮挡正确；不将其宣称为 PDF 原生文字或全矢量。

## 前后验收结果

全部正式命令初始与最终退出码均为 0。构建仅有已有 Rust 命名/未使用代码警告和 Vite 大 chunk 提示。

| 命令 | 改动前：退出码 / 通过数 | 最终：退出码 / 通过数 |
|---|---|---|
| `cargo test --manifest-path src-tauri/Cargo.toml export` | 0 / 20，ignore 1 | 0 / 26，ignore 2 |
| `cargo test --manifest-path src-tauri/Cargo.toml layer_export` | 0 / 6，ignore 1 | 0 / 6，ignore 1 |
| `node scripts/test-parts-text-vector.mjs` | 0 / 9 | 0 / 9 |
| `node scripts/test-parts-export.mjs` | 0 / 17 组 | 0 / 29 组 |
| `node scripts/test-quick-elements-runtime.mjs` | 0 / 58 + P4 20 + P3 9 = 87 项 | 0 / 58 + P4 22 + P3 9 = 89 项 |
| `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | 0 / 类型通过 | 0 / 类型通过 |
| `npm run build` | 0 / 前端构建通过 | 0 / 前端构建通过 |

原始证据：[before/commands.json](before/commands.json)、[after/commands.json](after/commands.json)、[final/commands.json](final/commands.json)；最终 7 条合并索引见 [commands-final.json](commands-final.json)。Rust 和单元结果复用 after 中与最终同一源码对应的通过日志；UI 名称修复后重新跑完整 runtime、tsc、build，位于 final。追加截图滚动定位后，单独重跑 P4 运行时 22 项也通过，见 [visual-final.log](visual-final.log)。未为未改动代码重复全量构建。

测试驱动与中途失败也保留：新增前端测试初次退出 1（pdf 落入 TIF 分支，字节比较失败）；新增 Rust 测试初次退出 101（尚无新 helper / 文件入口，编译报缺失），见 frontend-red.log、rust-red.log。首轮 after 的完整 runtime 退出 1：按钮缩短导致旧可访问名称消失、下载定位超时；修生产按钮的 aria-label 后原断言继续通过，没有放宽断言。

附加命令均为本期新增，无改动前同名测试：

| 命令 | 退出码 / 通过数 |
|---|---|
| `node docs/qa/parts-workflow-20261104/p5/verify-samples.mjs --svg` | 0 / 2 份真实 SVG |
| `cargo test --manifest-path src-tauri/Cargo.toml export_parts_pdf_samples -- --ignored` | 0 / 1 个 ignore 测试生成 2 份 PDF |
| `node docs/qa/parts-workflow-20261104/p5/verify-samples.mjs` | 0 / 2 份、6 组断言 |
| `node docs/qa/parts-workflow-20261104/p5/render-samples.mjs` | 0 / 2 份 PDF 渲染 |
| `node scripts/test-parts-text-vector-runtime.mjs`（最终截图） | 0 / 22 项 |

## 复现与临时目录

复用现有只读依赖，没有安装依赖。样例生成测试是显式 ignore；下面重生成会覆盖本期同名样例，应先保存原证据。常规测试不访问这些样例。

```powershell
$env:TEMP='G:/Project/momo智能画布/work/build-cache/tmp'
$env:TMP=$env:TEMP; $env:TMPDIR=$env:TEMP
$env:CARGO_TARGET_DIR='G:/Project/momo智能画布/src-tauri/target'
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
$env:MOMO_QA_EVIDENCE='docs/qa/parts-workflow-20261104/p5/reproduce-export'
$env:MOMO_QA_P5_FIXTURE='docs/qa/parts-workflow-20261104/p5'
node scripts/test-parts-export.mjs
node docs/qa/parts-workflow-20261104/p5/verify-samples.mjs --svg
$env:MOMO_PARTS_PDF_SAMPLE_DIR='G:/Project/momo智能画布/docs/qa/parts-workflow-20261104/p5'
cargo test --manifest-path src-tauri/Cargo.toml export_parts_pdf_samples -- --ignored
node docs/qa/parts-workflow-20261104/p5/verify-samples.mjs
node docs/qa/parts-workflow-20261104/p5/render-samples.mjs
```

完整正式回归可用本目录 `run-tests.ps1 -Stage <新的证据子目录名>`：显式核验 target/TEMP 在 G，逐项记录原始日志和退出码。runtime 需另有隔离 QA Vite 服务 `node node_modules/vite/bin/vite.js --host ::1 --port 1497 --strictPort`，不是 tauri dev，不打开 MOMO。已运行的应用没有刷新或重启。本轮临时 QA 服务完成后仅停止本次创建的服务。

## Cargo 后状态核对

Cargo 后执行了 `git status --short --untracked-files=all`，完整记录 [git-status-after-cargo.txt](git-status-after-cargo.txt)，与起始 [before/git-status.txt](before/git-status.txt) 比较：原已有 17,124 个未跟踪文件；**本 P5 目录外新增未跟踪文件为 0**。机器可读比较见 [git-status-check.json](git-status-check.json)。没有将既有脏工作树误报为干净。

本轮实际文件哈希、样例哈希和最终 diff 一并保留，供后续原生宿主重建与 Acrobat / Illustrator 人工核查。当前没有未解决的代码或自动检查失败；未将隔离浏览器/文件结构验收宣称为用户原生应用全流程验收。
补充审查证据：最终三主题窄窗截图见 `visual-final/p5-export-*-640.png`，截图前滚动到 PDF 卡片。`git diff --no-index --check` 对 7 个已修改文件均返回 1（no-index 检测到差异的预期状态），stdout 为空，没有报告空白错误；原始与解释记录见 `diff-check.json`、`diff-check-interpreted.json`。最终状态再次比较仍为 P5 外新增未跟踪 0，见 `git-status-final-check.json`。本轮 Vite QA 服务已用所属执行会话 Ctrl+C 停止；没有操作 MOMO 进程。
