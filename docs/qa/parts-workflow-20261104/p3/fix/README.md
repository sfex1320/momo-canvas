# P3 修正轮验收

本轮直接在主仓实施，未委派、未提交或推送，未启动、强杀或重启 MOMO。只修改下列六份代码/测试与本 fix 证据目录。测试封闭和路径传输已修正；残留目录删除被执行策略拦截，未完成，不宣称三项全部完成。

## 改法与改动文件

- `src-tauri/src/layer_export.rs`：选择 **保留样例生成测试并加 `#[ignore]`**；注释写明显式重新生成命令，本轮未运行它。普通测试只使用 `std::env::temp_dir()` 下含进程号、时间戳、序号的独立子目录，RAII 清理；RGB 原测试也补上清理。新增路径导出等价性和超限拒绝测试。
- `src-tauri/src/lib.rs`：仅两个 TIFF 命令改收路径，在原有 `spawn_blocking` 内读文件并调用原导出函数。
- `src/core/layering.ts`、`src/core/partsAssembly.ts`：保存框确认后，调用 `assetsDir()`，用 plugin-fs 的二进制 `writeFile` 写 `.momo_export_<token>_png.bin` / `_layr.bin`，只把路径交给 Rust，`finally` 清理全部本次临时路径，清理错误忽略。取消保存不创建临时文件。浏览器提示、界面文案、PSD/Layr 内容、TIFF 格式与其他调用均未改动。
- `scripts/test-parts-export.mjs`、`scripts/test-photoshop-tiff-runtime.mjs`：桩掉二进制写入、删除与 IPC；核验仅路径参数、同次 PSD 的 Layr 字节一致、PNG 尺寸、成功/失败清理、取消零写入及静态无 `Array.from`。运行时保留浏览器/桌面/过期组按钮检查，并调用真实分层导出函数。测试生成样例全部写入本轮证据输出目录，不再覆盖既有样例。

起点源码在 [before/source](before/source/)，本轮实际差异在 [task-review.diff](task-review.diff)。`scripts/qa/run-parts-p3.ps1` 没有修改，本轮使用 [run-checks.ps1](run-checks.ps1)，避免覆盖旧 before/after 证据。

## 新命令参数

```rust
async fn layer_export_photoshop_tiff(
    png_path: String, layer_info_path: String, out_path: String, dpi: u32,
) -> Result<layer_export::LayerExportResult, String>

async fn layer_export_rgb_tiff(
    png_path: String, out_path: String, dpi: u32,
) -> Result<layer_export::LayerExportResult, String>
```

前端分别传 `{pngPath, layerInfoPath, outPath, dpi}` 和 `{pngPath, outPath, dpi}`。PNG、Layr **各限 512 MiB（536870912 字节）**；读取前通过打开文件的 metadata 检查大小和文件类型，再用 `take(limit + 1)` 有界读取，防止读取中增长绕过限制，超限返回中文错误。实际 TIFF 编码函数保持原样，Rust 测试比较路径导出与原字节接口结果完全一致，并核对超限不改动目标文件。

## 删除前残留清单与哈希

`src-tauri/docs/` 递归检查仅有下列三个文件。它们共同位于 `qa/parts-workflow-20261104/p3/before/check-0/`，参考目录为主仓 `docs/qa/parts-workflow-20261104/p3-spike/`，同名 SHA256 全部一致。

| 文件 | 字节数 | 残留文件 SHA256 | p3-spike SHA256 |
|---|---:|---|---|
| A-MM-pad4.tif | 3921280 | `1e69508740b716f98654b14fd619106549b94c8d5dd763a01516010404a8a58b` | `1e69508740b716f98654b14fd619106549b94c8d5dd763a01516010404a8a58b` |
| B-MM-pad2.tif | 3921276 | `8f1fb49a77aa92250c652948d948d3c597f262600fc42b22c1a23adf55062a0a` | `8f1fb49a77aa92250c652948d948d3c597f262600fc42b22c1a23adf55062a0a` |
| C-MM-pad4-lmsk.tif | 3921308 | `64e2347c4ec32572e55b0ccbee245a47a66dc2cdac4246b23355634648ef5ee8` | `64e2347c4ec32572e55b0ccbee245a47a66dc2cdac4246b23355634648ef5ee8` |

完整绝对路径与机器记录见 [residual-files.json](residual-files.json)。删除命令先校验目标绝对路径、文件数量和哈希，再执行 PowerShell `Remove-Item -LiteralPath ... -Recurse -Force`；自动审批在创建进程前拒绝整条命令，原因为 **blocked by policy**。按工作区“执行策略拒绝不得换工具或命令绕过”要求，未重试，三个文件及目录仍保留。详见 [deletion-blocked.json](deletion-blocked.json)。

## 改动前后命令结果

通过数按脚本实际报告的分组计，不把类型检查/构建伪记为单测数。

| 命令 | 改动前退出码 / 通过数 | 改动后退出码 / 通过数 |
|---|---|---|
| `cargo test --manifest-path src-tauri/Cargo.toml layer_export` | 0 / 4 通过，样例显式跳过 | 0 / 6 通过、1 忽略 |
| `node scripts/test-psd-layer-info.mjs` | 0 / 7 组 | 0 / 7 组 |
| `node scripts/test-parts-export.mjs` | 0 / 8 组 | 0 / 17 组 |
| `node scripts/test-photoshop-tiff-runtime.mjs` | 0 / 3 项 | 0 / 9 项 |
| `node scripts/test-quick-elements-runtime.mjs` | 0 / 58 + 20 + 3 项 | 0 / 58 + 20 + 9 项 |
| `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | 0 / 类型检查通过 | 0 / 类型检查通过 |
| `npm run build` | 0 / 构建通过 | 0 / 构建通过 |

基线保护的两个显式差异：Cargo 加 `-- --skip layer_export_photoshop_sample_assembled`，防止重写用户样例；旧 Node 导出测试加 `--import ./docs/qa/parts-workflow-20261104/p3/fix/baseline-redirect.mjs`，只重定向其 `sample-*` 写入到 `fix/before/samples`，测试读取和逻辑不变。未运行会覆盖原样例的裸 Cargo 基线。实际命令、退出码、耗时及原始日志见 [before/commands.json](before/commands.json)、[after/commands.json](after/commands.json)。

更新测试后、生产修复前，路径断言退出 **1**，失败为 `pngPath` 是 undefined 而不是 string，见 [red-path-test.log](red-path-test.log)。生产修复后同一断言通过。首次针对性运行也通过，但最终结果以上述完整验收组为准。

## 完整 Cargo 与 Git 状态

最终执行 `cargo test --manifest-path src-tauri/Cargo.toml`：退出 **101**，**188 通过、5 失败、31 忽略**。完整 Cargo 不在七条改动前基线中，未补造其改动前结果。完整原始输出：[full-cargo.log](full-cargo.log)，命令与环境：[full-cargo-command.json](full-cargo-command.json)。失败项：

- `media_render::tests::media_render_failure_reports_real_stderr`
- `media_render::tests::media_render_frontend_title_payload_and_full_chain_decode`
- `media_render::tests::media_render_stderr_is_bounded_and_does_not_echo_private_text`
- `media_render::tests::media_render_two_clips_audio_and_subtitles_decode`
- `codex_bridge::recovery::tests::missing_turn_and_duplicate_id_do_not_spawn_or_resubmit`

前四项在 `media_render.rs:1311` 因测试未定位到 FFmpeg 失败；最后一项在 `codex_recovery.rs:882` 预期 Err、实际返回 `Ok(status=not-dispatched)`。这些模块本轮未修改，不扩大修复范围，也不把失败当通过；未做完整 Cargo 改动前基线，因此不宣称已证明它们原本就失败。

完整 Cargo 后已执行 `git status --short --untracked-files=all`。起止状态见 [before-full-cargo-status.txt](before-full-cargo-status.txt)、[after-full-cargo-status.txt](after-full-cargo-status.txt)，细粒度未跟踪清单也已保存。对比 [cargo-status-comparison.json](cargo-status-comparison.json)：**本轮 fix 证据目录之外新增未跟踪文件 0 个**，状态差异仅为本轮状态记录及哈希核验文件；没有 Cargo 误写到仓内的新产物。仓库原有大量修改和未跟踪内容仍保留，不能把工作树称为干净；`?? src-tauri/docs/` 仍存在，原因见删除拦截说明。

## 样例保护与环境

`sample-assembled.tif` 保持 **1670498 字节**，SHA256 为 `ad64aee56437370ce4899f85f15419a1c2f9353dd8785fa2dff7893e83c72ba4`。它与 `sample-sha256.json` 都和本轮起点逐字节一致；清单中全部五份样例均匹配原 SHA256，见 [sample-integrity.json](sample-integrity.json)。未重新生成受保护 TIF，未覆盖其他 P3 证据。

本次进程显式设置 `CARGO_TARGET_DIR=G:/Project/momo智能画布/src-tauri/target`，`TEMP/TMP/TMPDIR=G:/Project/momo智能画布/work/build-cache/tmp`；执行前核验继承 target 未指向 C 盘，项目 Cargo 配置 force 的临时目录及 ORT 缓存也在 G 盘。环境记录在 before/after 的 environment.json。运行库通过 `MOMO_QA_NODE_MODULES` 只读复用现有 C 盘依赖，不安装依赖。测试仅使用独立无头浏览器和隔离 Vite QA 服务，QA 服务已停止。

Rust 命令签名有变，现有 Tauri 宿主需要由用户重建才能使用；本轮未自动重启宿主、未做原生 GUI 或 Photoshop 验收。构建通过仅代表前端构建通过。
