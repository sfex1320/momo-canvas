# up-s2 原生交付记录

实现保留在 `G:/Project/momo-wt/rust-1`，没有 commit / push，没有外部编码服务，没有启动或重启用户应用，也没有调用 SeedVR2、ComfyUI 或付费媒体服务。仅使用内置子代理分担只读调查、独立模块与测试。`.cargo/config.toml` 是任务进入前已有修改，本轮未改。

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `src-tauri/src/skin_texture.rs` | 新增 `skin_texture_run` / `skin_texture_cancel`。任务 ID、提前取消表、固定模型大小和 SHA-256、路径祖先拒绝链接/重解析点、PNG 同坐标蒙版、懒加载、逐脸处理、事件、ICC 与像素回读、资产目录新文件和取消清理。 |
| `src-tauri/src/skin_texture/pixels.rs` | 保守皮肤几何/肤色权重、高斯羽化、全脸眼唇保护、带通亮度细纹、边缘抑制、RGB 同整数增量、RMS、对齐相关性及纯像素测试。 |
| `src-tauri/src/face.rs` | 新增 `FaceDetection` 与 `detect_faces_with_landmarks`。从 SCRFD 末维10解码五点并还原 letterbox；缺失/异常五点不伪造。保留 `FaceBox` 和旧调用接口，既有框运算与并行一致性通过。 |
| `src-tauri/src/lib.rs` | 注册新命令及两个新模块。 |
| `src-tauri/src/image_readback.rs` | 显式且有界的 16K 回读，以及默认内存阈值/损坏图/8及16位样本/合成大图测试。 |
| `src-tauri/src/sr_bench.rs` | 将基准最终成品及诊断阶段的默认解码换为有界回读；消费 RGBA 图像，减少一次复制。 |
| `src-tauri/src/sr.rs` | 只改可选诊断的最终回读。普通超分算法、写盘和返回路径不变。 |
| `src/core/skinTextureLocal.ts` | 桌面路径包装、原生命令、进度、取消、结果校验及五种中文状态；浏览器明确报仅桌面版，不额外向 WebView 解码整张大图。 |
| `src/core/skinTextureLocal.test.ts` | 78 项 Node 参数/状态/路径/取消竞态与命令替身测试。 |

没有改 Cargo.toml / Cargo.lock / localModelRegistry.ts，也没有触碰另一 worker 的 types、runner、nodeEdit、Comfy、enhance、modules、派生能力或 MCP。界面无变化：本任务明确将接线留给后续任务。

## 轻/中档参数与出处

只读参考：`G:/Project/momo智能画布/work/build-cache/image-restoration-20261114/bench/local-upscale-study/study_face.py`。

| 档位 | 对应 settings 行 | 强度 amount | 纹理 gain | 残差 cap |
| --- | --- | ---: | ---: | ---: |
| light 轻 | 274，`faceupdat-matched` | 0.8 | 1.0 | 4.0 |
| medium 中 | 278，`faceupdat-medium` | 0.8 | 1.30 | 4.0 |

`soft_band`（199行）为 sigma .72 与3.0的高斯差；`patch_overlay`（203行）使用亮度系数 .2126/.7152/.0722、边缘低通2.2、梯度起点1.5和衰减宽4.5。`skin_weight`（187行）羽化为11。源裁片 `SOURCE_ROI`（25行）为256²；原生用检测框中心的正方形上下文（边长至少256、至少脸框长边1.4倍）采样为256²，经 FaceUpDAT 4× 得1024²，不旋转贴回。超大底图只保留1024²浮点分析网格，并逐脸处理至多8张；所有检出脸（SCRFD上限64）的五官参与保护。

自定义强度是0–1有限数值，0为明确跳过；不静默截断。原生模型固定为 `4xFaceUpDAT_fp32_opset17.onnx`，64,531,231字节、SHA-256 `e02a5ac062cc5bee619a3b01bd294064063e090fbdab7dede98cf32cd353a05f`，与既有注册表及 study_face 一致。检测器也按注册表固定大小与哈希。非空皮肤且源图对齐之前不加载 FaceUpDAT；本命令不会自动下载或替换模型。

## 权重、保护和对齐规则

- 默认权重：检测框内收6%、内部椭圆、眼线方向和瞳距约束；肤色使用羽化的 YCbCr/Luma 范围。眼、眉、嘴唇设瞳距归一化矩形保护区；眼线上方边界排除发际线，轮廓外为0。
- 蒙版必须是**底图坐标系、与底图宽高完全相同的8位 PNG**。白=选中、黑=保护；有Alpha时为亮度×Alpha。蒙版可替代肤色候选，但仍受所有脸的几何保护。羽化后重新施加零支持域，回贴像素再次执行硬保护。半透明软权重只应用一次，不重复平方。
- 多脸相交时，任意一张脸的眼/唇/眉/轮廓保护均阻止回贴；相交且五点不可信的脸保守跳过。已处理脸的皮肤区域不再叠加，保证单档限幅和像素计数不重复。
- 两阶段低频 Pearson 检查：底图与原图裁片≥0.85；底图与模型供体≥0.80。sigma8低通后最多64²采样，标准差不足0.5无法证明对齐，返回 `misaligned`。底图/原图整体比例误差还须≤0.5%。
- 阈值依据是合成回归：同结构、亮度线性变化相关性>0.99；横/竖正交结构<0.1；纯平面拒绝。**阈值是保守防错配策略，尚未用真人图集标定**，不能宣称自动蒙版与人工评测蒙版质量相同。
- 纹理为 `amount × weight × edge × clamp(gain×band(donor)−band(base), ±4)`。同一量化整数增量加入RGB，按三个通道共同余量限幅，色度差严格不变；Alpha原样保留。`skinPixels`为实际接受非零增量的底图像素数；RMS是固定脸部分析网格上有效皮肤的sigma1.6高频值。
- 输出只在 `AppData/assets/skin-faceupdat-*.png` 新建。无人脸/空蒙版/错位/零强度直接返回底图路径，不创建新资产。写盘前后取消均清理本任务临时/最终文件；PNG回读逐像素核对RGBA、尺寸与ICC。

## 15360 回读根因

历史基准日志先有原生任务100%完成，再报内存限制。真正失败在 `sr_bench.rs` 对成品调用 `image::load_from_memory`，不是超分写盘：image0.25.10默认限额512MiB =536,870,912字节，8791×15360×4=540,119,040，超过限额；8585×15000×4=515,100,000，尚未超过。

普通产品路径 `enhance_upscale → sr::run → run_core → assetUrl/convertFileSrc` 没有这次强制回读。`sr.rs` 的同类问题仅在可选诊断 `MOMO_SR_DUMP_DIR`，失败原来只记诊断错误而不阻断正式输出。本轮只修基准和已定位的可选诊断回读，不改变普通输出流程。

新回读器每边上限16384，预算16384²×8+64MiB=2,214,592,512字节，兼容16位RGBA且不使用 `no_limits`。已实际生成8791×15360与16384²的RGBA8 PNG：旧读取器均真实复现 `Limits` 错误，新读取器完整解码并逐像素校验通过。大图RGBA16只做小样本无损与有限预算单测，没有运行16K RGBA16整图重测。细节和命令见 `readback/README.md`。

## 实际验证与退出码

所有运行的 TEMP/TMP/TMPDIR 均显式为 `G:/Project/momo-wt/rust-1/work/build-cache/up-s2/tmp`。Cargo目标显式为当前worktree的 `src-tauri/target`，ORT缓存为当前worktree的 `work/build-cache/ort`。`--config env.<变量>.value=...`覆盖原有Cargo强制TEMP到本任务目录，不写配置文件。具体命令参数及版本在 `rust-harness-manifest.json`。

| 实际命令 | 结果 / 退出码 | 日志 |
| --- | --- | --- |
| `cargo --config env.TEMP.value=… --config env.TMP.value=… --config env.TMPDIR.value=… check --manifest-path src-tauri/Cargo.toml --offline` | **101，环境阻塞**：写常驻target的 `.fingerprint/momo-canvas-e22a8a7d169006b5/lib-momo_canvas_lib`被拒绝，未进入工程编译 | `cargo-check.log` |
| 同样环境及config的 `cargo test --manifest-path src-tauri/Cargo.toml --offline --lib skin_texture:: -- --nocapture` | **101，环境阻塞**：Tauri构建脚本缺 `resources/runtime/prepared/app-local/msvcp140_1.dll`；另有旧增量目录GC拒绝访问警告 | `cargo-test-skin.log` |
| `pwsh -NoProfile -File work/build-cache/up-s2/build-rust-harness.ps1 -RunLightTests` | **0**，实际模块编译/链接、Tauri命令宏及相同注册合同编译；38通过、0失败、3默认ignore | `parent-native-validation.log`、`rust-harness-*.log` |
| `rust-native-tests.exe sr_bench::metrics_ sr_bench::ground_truth_uses_area_alignment_and_known_luminance_scores sr_bench::tile_override_preserves_default_and_validates_input` | **0**，5项基准纯逻辑通过 | `sr-bench-unit.log` |
| `rust-native-tests.exe --exact skin_texture::tests::faceupdat_real_inference --ignored --nocapture`（PATH加常驻target/debug） | **0**，真实固定FaceUpDAT权重，合成256²裁片→1024²，冷/热逐字节相同。加载15922ms，首推3200ms，热推368ms | `faceupdat-real.log` |
| `rust-native-tests.exe --exact skin_texture::tests::scrfd_no_face_keeps_base --ignored --nocapture`（相同PATH） | **0**，真实SCRFD+原生run：无脸，`applied:false/reason:no-face`、无新资产、底图不变。检测1109ms，FaceUp推理0ms | `scrfd-real-no-face.log` |
| 独立 `rustc --test src-tauri/src/image_readback.rs …` 与轻量测试 | **0**，6通过、1默认ignore，复用只读image0.25.10缓存；完整命令在 `readback/README.md` | `readback/unit-tests.log` |
| `readback/image-readback-tests.exe tests::synthetic_16k_png_readback --ignored --exact --nocapture` | **0**，两个合成大图全量编码/解码/逐像素通过，109.91秒 | `readback/synthetic-16k-tests.log` |
| `node --experimental-strip-types src/core/skinTextureLocal.test.ts` | **0**，78项通过 | `ts/unit.log` |
| `npx tsc --noEmit` | **0**，只有已有npm store-dir环境配置警告 | `ts/tsc.log` |
| `rustfmt --edition 2021 --check --config skip_children=true …`、`git diff --check` | **0**，最终格式与补丁检查 | `final-static-check.log` |

独立Rust harness 引用实际 `face/enhance2/model_cache/sr/sr_bench/image_readback/skin_texture` 源文件，复用与Cargo.lock一致的已编译依赖。不是算法复制或模型桩替代；只有明确的供体单元测试使用闭包替身。它仍**不能算完整 cargo check / cargo test 通过**，不覆盖全工程构建脚本和打包。

两个Cargo命令的完整参数（本轮已经运行并保存失败，不需要为复现再次清理缓存）：

```powershell
$env:TEMP='G:/Project/momo-wt/rust-1/work/build-cache/up-s2/tmp'
$env:TMP=$env:TEMP
$env:TMPDIR=$env:TEMP
$env:CARGO_TARGET_DIR='G:/Project/momo-wt/rust-1/src-tauri/target'
$env:ORT_CACHE_DIR='G:/Project/momo-wt/rust-1/work/build-cache/ort'
cargo --config 'env.TEMP.value="G:/Project/momo-wt/rust-1/work/build-cache/up-s2/tmp"' --config 'env.TMP.value="G:/Project/momo-wt/rust-1/work/build-cache/up-s2/tmp"' --config 'env.TMPDIR.value="G:/Project/momo-wt/rust-1/work/build-cache/up-s2/tmp"' check --manifest-path src-tauri/Cargo.toml --offline
cargo --config 'env.TEMP.value="G:/Project/momo-wt/rust-1/work/build-cache/up-s2/tmp"' --config 'env.TMP.value="G:/Project/momo-wt/rust-1/work/build-cache/up-s2/tmp"' --config 'env.TMPDIR.value="G:/Project/momo-wt/rust-1/work/build-cache/up-s2/tmp"' test --manifest-path src-tauri/Cargo.toml --offline --lib skin_texture:: -- --nocapture
rustfmt --edition 2021 --check --config skip_children=true src-tauri/src/face.rs src-tauri/src/image_readback.rs src-tauri/src/skin_texture.rs src-tauri/src/skin_texture/pixels.rs
git diff --check
```

43项定向Rust轻量测试构成：face11、sr并行一致性2、回读6、皮肤任务10、皮肤像素9、基准纯逻辑5。三个默认ignore测试均另外按其范围实际执行了：真实FaceUpDAT、真实SCRFD无脸、合成16K回读。没有新失败；早期实现中的借用/测试类型问题已修复并在最后源码重编验证。Cargo两项失败均为未改动环境/构建输入阻塞，未修改权限、清理常驻target或伪造缺失运行库。

## 兼容与待补验收

- 旧画布/旧节点/旧成品、既有FaceBox调用方、普通超分输出流程保持兼容；新能力只有显式调用新命令才运行，默认不加载FaceUpDAT。
- 当前皮肤步骤支持8位底图/原图，底图每边≤16384、原图≤6400万像素。16位图片明确拒绝，不静默降位深；有界通用回读器另支持16位输出。
- 模型测试沿用既有DirectML配置，无模型替身；未独立采样本轮显存或证明每个ONNX节点的执行提供者，不把历史2.57GiB当成本轮实测。
- 尚未执行：完整Cargo门禁、真人图/多脸实际视觉、自动蒙版与对齐阈值的照片集标定、真实16K模型端到端基准、WebView2大图展示、UI接线/三主题/窄屏。它们需要主仓补齐运行库及正常构建权限、按后续任务授权验收。
- 工作区缺少方案文件，已读取主仓 `docs/superpowers/plans/2026-11-15-momo-upscale-upgrade.md` 的只读副本。未向主仓、参考评测目录、用户项目或共享模型写入。
- 合成巨图测试已自动删除其PNG。常驻 `src-tauri/target` 保留；本轮可复跑脚本、测试可执行文件及日志保留在本任务目录，供下一阶段审查，不清理其他缓存。
