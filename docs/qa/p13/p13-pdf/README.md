# P13-W11：PDF 图层组

## R3：图层失败时安全退回单层 PDF

- `pdf_bytes_from_svg` 只在图层增强阶段失败时尝试原生单层转换。SVG、图片、尺寸、字体与缺字校验仍先执行，`font_error` 及前端换字体重试格式不变。若 `to_chunk` 与 `to_pdf` 都失败，仍报转换错误，不覆盖已有成品。
- 退回前使用 roxmltree 字节范围移除全部 `data-part-hidden="true"` 子树。隐藏父组连同未标隐藏的子层一起移除；跳过已被父组覆盖的嵌套范围，保留可见内容和页面尺寸。
- `ExportResult.warning` 为可选字段，正常结果不序列化该字段。成功原子保存单层 PDF 后才返回「本次 PDF 未生成图层，已按单层导出」，前端以 `info` toast 显示；失败、正常分层及旧 IPC 返回均不误提示。
- 强制图层解析失败的开关仅存在于 `#[cfg(test)]`，线程局部状态在测试退出时恢复。Rust 覆盖回退与旧可见稿逐字节一致、字体和缺字错误不被吞掉、真实损坏 PNG 的转换失败及原文件保护。

本轮指定验收全部退出 0：Cargo 38 通过、0 失败、3 个样例生成器 ignored；图层脚本 26 项、字体回退 4 组、导出 34 组；tsc；生产构建。新增回退样例生成器由图层脚本显式执行，未跳过退回验收。原有 5 组和新增 3 组回退场景在 150 DPI 下像素差全部为 0。`pdftotext` 确认隐藏文字及隐藏父组后代不存在，可见中文仍可检索。前端普通提示、失败不提示、旧 IPC 兼容、草稿不变均通过。结果与源码哈希见 `layers-results.json` 和 `summary.json`。

复现（PowerShell；使用本 worktree 的本地 Rust 配置，不启动 MOMO）：

```powershell
$env:TEMP = (Resolve-Path 'work/build-cache/p13-pdf').Path
$env:TMP = $env:TEMP
$env:TMPDIR = $env:TEMP
$env:MOMO_QA_PORT = '1471'
$env:MOMO_QA_NODE_MODULES = 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
$env:CARGO_TARGET_DIR = Join-Path $env:TEMP 'target'
$env:ORT_CACHE_DIR = Join-Path $env:TEMP 'ort'
$env:TAURI_CONFIG = '{"bundle":{"resources":[]}}'
cargo test --offline --features ort/alternative-backend --manifest-path src-tauri/Cargo.toml export
node scripts/test-parts-pdf-layers.mjs
node scripts/p13-pdf-regressions.mjs test-parts-pdf-font-fallback test-parts-export
node node_modules/typescript/bin/tsc --noEmit
npm run build -- --configLoader runner --outDir work/build-cache/p13-pdf/dist
```

原回归脚本通过既有包装器运行，只重定位输出和缓存，不改断言、不写旧证据目录。运行日志全部放在 `work/build-cache/p13-pdf/`；原证据目录的三个 `.log` 已移入缓存的 `r3-prior-evidence-logs/`，未覆盖本轮日志。此目录保留结果 JSON 和小尺寸 PNG，完整 PDF、构建与临时文件均在 G 盘缓存。

下面保留上一轮背景、大小统计和 UI 截图；本轮结论以上面的 R3 记录及最新结果 JSON 为准。没有重新声明原生 GUI 验收。未启动 MOMO、未写 AppData、未使用子智能体或外部 Agent、未提交或推送。

## 实现

- 延续上一轮改动：仅原位 PDF 读取 SVG 的 `data-part` / `data-part-group`，建立 OCG 和倒序 `/Order` 层级。部件底板与原生文字在同一父组中，子层与父组均可独立开关；隐藏件、隐藏文字保留内容并在 `/D /OFF` 默认关闭。
- 全部图层名使用 UTF-16BE（含 BOM）；中文及非 BMP 名称均有断言。
- 使用本地 svg2pdf 0.13.0 的 `to_chunk`。单一转换上下文生成全部 Form，共享字体子集、ToUnicode 与颜色空间，复用转换产出的图片对象；不逐件重复嵌入字体。直接依赖固定为既有 pdf-writer 0.12.1，Cargo.lock 只增加根 crate 的依赖条目。
- 仅在转换副本给每个绘制单元加隔离包装以强制生成 Form，保留原生子树内部透明组；再移除人工包装的额外透明组，把 Form 边界按总稿长边外扩，避免边缘裁切。根 Form 去掉单位方块 Matrix，页面沿用旧 `72 / dpi` 变换，避免小数舍入。OCG 通过 `/OC /MCn BDC … EMC` 包住调用。
- 保留原图片、滤镜、256MiB 输入预算、字体验证、缺字报错、原子存盘与毫米换算。没有部件元数据的路径仍直接走原 `to_pdf`，旧独立 PDF 的逐字节兼容测试通过。SVG/PNG/PSD/TIF 的显隐规则不变，不修改重绘指纹和草稿。

## 续跑根因与重新实测

上一轮记录的最大像素差 193 只作线索。本轮起始 tsc 退出 0，重新执行真实前端 SVG → 同源 Rust → Poppler：复现最大差 1、4 个通道不同、MAE 0.0000555556。原因是 pdf-writer 字典有缩进，移除人工外层透明 `/Group` 时未匹配成功，留下额外透明合成。修正匹配后，下面五组 `pdftoppm -r 150` 的最大通道差、MAE、不同通道数全部为 0，严格相等断言不变：

| 对比 | 最大差 | MAE | 不同通道 |
| --- | ---: | ---: | ---: |
| 默认隐藏 | 0 | 0 | 0 |
| 隐藏父组 | 0 | 0 | 0 |
| 多级组、渐变、裁切、透明重叠 | 0 | 0 | 0 |
| 全部图层开启 | 0 | 0 | 0 |
| 20 层不同中文 | 0 | 0 | 0 |

本地 Poppler 还确认：默认隐藏文字不进入文本提取；可见中文可检索。样例有 5 个 OCG，组树、空层、隐藏父组与中文名称均有对象级校验；全部开启后 AUTUMN 恢复检索。五组页面 MediaBox 均与旧 PDF 完全相等，小样为 96 × 57.6 pt（33.866667 × 20.32 mm）。

## 文件大小

| 样例 | 旧单页 | 分层 | 增量 |
| --- | ---: | ---: | ---: |
| 20 层不同中文、1 个字体子集 | 14,440 B | 33,097 B | 18,657 B（约 933 B/层） |
| 现有前端组件合成夹具、全部内容 | 10,896 B | 15,314 B | 4,418 B |

增量来自 OCG、Form、资源字典与交叉引用，没有重复字体子集。旧默认隐藏的小样只有 9,849 B，因不包含隐藏件和隐藏字，不能直接作为图层结构开销基准。没有声称大规模任意稿件的增量均小于此值。

## 验证状态

- `cargo test --offline --features ort/alternative-backend --manifest-path src-tauri/Cargo.toml export`：退出 0，35 通过、0 失败、2 个原有样例生成器 ignored。测试环境设 `TAURI_CONFIG={"bundle":{"resources":[]}}`，只取消无关模型打包；alternative-backend 只对本次测试生效，PDF 实现和 export 测试不替换、不跳过。
- 原始 Cargo 命令退出 101：本 worktree 缺未入库打包模型；只设测试资源覆盖后又因无 ONNX Runtime 链接库而失败。尝试 `ort/load-dynamic` 需要未缓存的 libloading 0.9，离线拒绝，未安装或下载。产品 Cargo features 未修改。
- `test-parts-pdf-layers.mjs`：退出 0（对象、文字、开关、五组像素与字体大小检查）。
- `test-parts-pdf-font-fallback.mjs`：退出 0，4 组。
- `test-parts-export.mjs`：退出 0，34 组。
- tsc：退出 0。`npm run build -- --configLoader runner --outDir work/build-cache/p13-pdf/dist`：退出 0（保留现有 chunk 大小提示）。
- `test-parts-layer-groups-runtime.mjs`：退出 0，9 组，38 个交互帧 P95 6.8ms、最大 7.2ms；三主题截图和无外网请求检查通过。

原回归脚本通过新增的 `p13-pdf-regressions.mjs` 原样断言运行，只把副本、输出和缓存重定位到本任务，夹具基线固定为 2f6083e；旧脚本和旧证据目录不修改。所有临时与构建产物位于当前 worktree 的 `work/build-cache/p13-pdf`，端口 1471。完整 PDF/PSD/dist 不放入证据目录。

## 边界

Acrobat、Illustrator 的实际图层面板与手动开关未验证，由用户确认。未启动、强杀或重启 MOMO，未操作 AppData，未发付费模型请求，未提交或推送。

`.cargo/config.toml` 仅为本地 G 盘缓存覆盖，不合并。要求的暂存统计命令因主仓工作树索引只读被拒绝，未绕过；使用只读 `git diff 2f6083e` 检查。