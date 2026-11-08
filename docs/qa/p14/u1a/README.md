# P14-U1a 本地放大诊断

本轮仅增加观测能力，不调整放大管线、默认值、质量阈值或模型。水波纹的根因尚未确认；预缩小、硬边回注、分块一致性校正和末端 Lanczos3 都保留原样，供真实显卡上的分阶段对照定位。

实施与验收顺序：

1. 记录修改前 `sr`、`enhance2` 的 release 测试结果。
2. 增加只读导出钩子：缓存环境变量，未启用时不复制像素、不编码或写文件；导出失败不影响原任务。
3. 在仅测试编译的 `sr_bench.rs` 中实现清单、前端默认档位、指标和基准入口；不增加依赖。
4. 用独立测试进程设置/移除导出变量，在同一合成图和配置上逐字节比较输出；再跑 `08-autumn` 两个默认档位。
5. 汇总实际退出码、耗时和限制。完整 RTX 5090 基线由用户指定的后续执行方在沙箱外运行。

工作区未找到独立 `p14-common.md`、`CLAUDE.md`，采用任务中附带的第 14 轮约定及本工作区 `AGENTS.md`。保留预先存在的 `.cargo/config.toml` 本地设置，不计入改动。首次原配置编译退出 101：缺少 `resources/runtime/prepared/app-local/msvcp140.dll`，测试尚未运行。后续仅测试进程设置 `TAURI_CONFIG={"bundle":{"resources":[]}}`，排除发行包资源复制。

当前结果：修改前 SR 筛选 27 通过、2 忽略，enhance2 11 通过，均退出 0。SR 的子串筛选也命中了 `local_asr::tests`；后续 SR 回归显式排除此模块。新增诊断测试最终为 6 通过、2 个内部/基准入口忽略，退出 0。合成图重采样、神经放大后非整数精确缩放、16 位输出、强制 DeJPG＋细节融合、触发 CAP 预缩小五条路径均在独立进程中比较了开启/关闭导出后的完整 PNG 文件字节，全部一致；同时验证了缓存环境变量、诊断 I/O 失败和输出路径冲突。首次测试驱动验证在未加钩子时因缺少 `stages.json` 失败，退出 101。

诊断目录在进程首次调用时读取 `MOMO_SR_DUMP_DIR`，空值视为关闭；该进程后续不重新读取。关闭时仅有缓存与分支判断，没有额外像素分配、转换、编码和磁盘操作。启用后按实际经过阶段写 `00-model-input.png` 至 `07-final.png`；跳过的 DeJPG、融合、人脸或硬边分支不出现在本次 `stages.json`。只重采样时仅有 `07-final`，`model_in=null`。各阶段记录尺寸、成功标记，同时记录原尺寸、实际模型输入尺寸、预缩小标记、倍率、原有 `qa` 及导出错误。浮点中间图按生产的截断/限幅规则转为 RGBA8，Alpha 单独按原有 Lanczos3 方法放大；最终阶段回读正式文件后转 RGBA8。导出错误只写诊断 stderr，不改变返回值、进度协议或输出像素。导出会增加耗时和磁盘占用，不能用开启后的耗时代表纯推理速度。

`sr_bench.rs` 仅由 `#[cfg(test)]` 引入；`enhance2.rs` 无需修改。基准与前端 `runEnhanceLocal`、`recommendedEnhanceTile` 及默认节点/设置对齐：scale 4，自动 Tile 实际为 384，overlap 32，DeJPG auto 且传本地 DeJPG 路径，detailWeight 0、detailModelPath 空，faceRestore identity，PNG/RGBA8、72 DPI、emitAssets true。balanced 使用 NomosWebPhoto ESRGAN；portrait 使用 NomosWebPhoto RealPLKSR 并传 SCRFD 路径，identity 不加载 FaceUpDAT/GFPGAN/CodeFormer。所有模型从本工作区 `models/sr` 读取，缺模型报错，不下载或切换。

完整运行命令（PowerShell，从本工作区执行）：

```powershell
Set-Location 'G:/Project/momo-wt/p14-u1'
$taskTemp = "$PWD/work/build-cache/p14-u1a"
New-Item -ItemType Directory -Force -Path $taskTemp | Out-Null
$env:TEMP = $taskTemp
$env:TMP = $taskTemp
$env:TMPDIR = $taskTemp
# 只供测试进程，跳过本 worktree 未准备的发行包 DLL；不改配置文件。
$env:TAURI_CONFIG = '{"bundle":{"resources":[]}}'
$cargoTemp = @(
  '--config', 'env.TEMP.value="G:/Project/momo-wt/p14-u1/work/build-cache/p14-u1a"',
  '--config', 'env.TMP.value="G:/Project/momo-wt/p14-u1/work/build-cache/p14-u1a"',
  '--config', 'env.TMPDIR.value="G:/Project/momo-wt/p14-u1/work/build-cache/p14-u1a"'
)
$metadata = cargo metadata --format-version 1 --no-deps --manifest-path src-tauri/Cargo.toml | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or [IO.Path]::GetFullPath($metadata.target_directory) -ne
    'G:\Project\momo-wt\p14-u1\src-tauri\target') { throw 'target_directory 不在本工作区' }

# 普通回归，先移除诊断环境变量，避免所有单测共用一个导出目录。
Remove-Item Env:MOMO_SR_DUMP_DIR -ErrorAction SilentlyContinue
cargo @cargoTemp test --release --manifest-path src-tauri/Cargo.toml --lib 'sr::tests::' -- --skip 'local_asr::'
if ($LASTEXITCODE -ne 0) { throw 'SR 回归失败' }
cargo @cargoTemp test --release --manifest-path src-tauri/Cargo.toml --lib 'enhance2::tests::'
if ($LASTEXITCODE -ne 0) { throw 'enhance2 回归失败' }
cargo @cargoTemp test --release --manifest-path src-tauri/Cargo.toml --lib 'sr_bench::' -- --nocapture
if ($LASTEXITCODE -ne 0) { throw '诊断回归失败' }

$env:MOMO_SR_BENCH_MANIFEST = "$PWD/work/build-cache/p14/upscale-fixtures/manifest.json"
$env:MOMO_SR_BENCH_OUT = "$taskTemp/full"
$env:MOMO_SR_BENCH_PRESETS = 'balanced,portrait'
$env:MOMO_SR_BENCH_TARGET = '3840'
$env:MOMO_SR_DUMP_DIR = "$taskTemp/full-stages"
Remove-Item Env:MOMO_SR_BENCH_ONLY -ErrorAction SilentlyContinue
# 单图冒烟时改成：$env:MOMO_SR_BENCH_ONLY = '08-autumn'
cargo @cargoTemp test --release --manifest-path src-tauri/Cargo.toml --lib `
  'sr_bench::upscale_benchmark' -- --ignored --exact --nocapture --test-threads=1 `
  *> "$taskTemp/full.log"
$benchExit = $LASTEXITCODE
Get-Content "$taskTemp/full.log" -Tail 35
if ($benchExit -ne 0) { throw "基准退出 $benchExit，检查 metrics.json 中的 error 项" }
```

清单为 `{file, groundTruth?}` 数组，允许其他元数据但不会沿 `source` 字段访问原始来源。图片路径相对清单目录解析，并限制在当前项目内；清单默认 `work/build-cache/p14/upscale-fixtures/manifest.json`。输出默认 `work/build-cache/p14-u1a/bench`。环境变量中的相对路径按项目根目录解析。筛选只匹配文件名，空结果/未知档位/同名输出均报错。逐项写 `<out>/<preset>/<名字>.png` 和 `metrics.json`，中途失败也保留已完成记录。启用导出时逐项写 `<dump>/<preset>/<名字>/`；重跑仅清理该目录下固定的八个诊断文件及清单，防止残留阶段误认。前端 emitAssets 产生的 guide/analysis 等原有 sidecar 留在输出旁。

指标定义（全部是诊断量，不作为新质量门禁）：

- 亮度采用编码值 `Y'=0.299R+0.587G+0.114B`，范围 0–255，不做线性光转换。源图 3×3 邻域和输出有效区只取完全不透明像素，避免透明区隐藏 RGB 污染统计。JSON 同时记录样本数；没有有效区域时为 `null`，不伪造 0 分。
- **平坦区假纹理**：原图 3×3 亮度总体标准差 `<2` 的位置形成掩膜，按像素中心映射到当前阶段尺寸，再在输出空间向内腐蚀 2 像素。统计四邻域拉普拉斯绝对值 `|4Y-Y左-Y右-Y上-Y下|` 的均值。同一掩膜上报告源图等尺寸参考的相同指标：下采样用源像素单元的精确面积平均，上采样用像素中心双线性，同尺寸为恒等。参考以浮点亮度计算，不额外量化。比值为输出均值/参考均值；参考均值 `≤1e-6` 时比值无定义，记 `null`，同时保留两项原始值。
- **边缘振铃**：相邻原像素亮度差 `≥24` 形成横/竖硬边，把边界线段映射到输出空间，取两侧距边界 1–6 输出像素的带，交叉带只计一次。按输出像素中心对应的源像素，取其 3×3 邻域亮度上下限，过冲为 `max(源最小值-Y, Y-源最大值, 0)`。均值包含带内零过冲像素，P99 使用最近秩 `ceil(0.99N)`；单位均为 0–255 亮度值。
- **周期纹**：在上述平坦区及平面渐变区取完全有效的方窗。渐变要求 3×3 最小二乘平面拟合残差标准差 `<1`、亮度斜率长度 `≤16`；同样映射、腐蚀后使用。方窗优先 128×128，短边不足时取 64 或 32，半窗步进，从全部有效窗中均匀选最多 32 个。先减最佳拟合平面，再减 9×9 方框低通，乘二维 Hann 窗，作自行实现的 radix-2 二维 FFT，各窗功率谱相加。频带为径向频率 `[2,N/2)`；背景取同整数半径环的中位功率。窄峰须为 3×3 局部极大、功率高于背景 8 倍且高于频带总功率的 0.001；统计峰周围 3×3 中高于背景 4 倍的去重频点，扣除背景后的能量/频带总能量。报告主峰法向周期 `N/sqrt(kx²+ky²)`、横纵周期及横/纵周期落入 3.5–4.5 像素的窄峰能量占比，兼顾斜纹和 4 像素格纹。无窄峰时周期为 `null`，有有效窗口而无信号时能量比为 0；窗口不足则指标为 `null`。另报高通 RMS、窗口数量和坐标，避免把极小的量化周期误读为显著纹理。该有限窗频谱用于比较阶段，不替代主观验图。
- **有 groundTruth 时**：亮度 PSNR 使用 `10log10(255²/MSE)`；完全相同以 `exact_match=true, psnr_db=null` 表示正无穷。SSIM 为标准 11×11 高斯窗（σ=1.5，K1=.01、K2=.03、L=255），总体方差/协方差，只平均完整且不透明的窗口。原稿与该阶段尺寸不同时，用精确面积覆盖积分对齐并记 `aligned_by_area_average=true` 和原稿尺寸；不使用 Lanczos/Triangle 代替面积平均。PSNR 不要求有完整 SSIM 窗口，小图可能仅有 PSNR。
- `07-final` 总是计算；启用导出且实际经过时另算 `02-main-up`、`04-edge-protected`、`06-consistency`。不同阶段按各自实际分辨率测量，不先把所有阶段统一缩放。指标针对导出的 8 位像素；浮点量化差异可能产生很小的高频量。

每项还保存完整实际配置、模型路径、目标尺寸、模型输入/预缩小标记、实际 Tile、原有 qa/fidelity、pipeline、日志、PNG SHA-256、管线耗时及独立指标耗时。无导出时模型输入按原有 CAP=6144 公式报告；有导出时与 `00-model-input` 尺寸交叉检查。`elapsed_ms`/`run_wall_ms` 包含启用后的导出和前端默认资产写盘，`metrics_ms` 单列；编译不计入单图时间。

注意原有 `EnhanceResult.backend` 在神经路径写死为 `directml`，因此本工具仅记 `backend_reported`，并保持 `backend_verified=false`。不得据此把沙箱 CPU 回退写成 GPU 成功；实际执行提供者须结合本轮 stderr/外部显卡监控核实，本任务不修改模型缓存或执行提供者。

路径保护：审查时实际复现了诊断目录与正式 `07-final.png` 重名，会把 16 位正式输出覆盖成 8 位的问题。现先解析实际路径与既有别名；目录占据正式输出、位于正式输出路径之下、固定诊断文件与正式输出重名时，`run_core` 跳过诊断并继续原任务。基准也在创建/清理目录之前做同一检查。回归直接检查完整文件字节与 PNG IHDR 位深，原来的失败复现和修复验证均保留证据。直接调用 `run_core` 时一个诊断目录供一个任务使用；本基准串行执行并按档位/文件隔离。

除字节测试外，[source-audit.json](source-audit.json) 逐字核对：移除新增观测代码及配置的 Serialize 派生后，`sr.rs` 与 `eccc189` 的原管线文本完全相同；`enhance2.rs` 未改，`lib.rs` 仅增加测试模块，既有文件保留 CRLF。没有调整原有 CAP、Lanczos、硬边权重、一致性强度、人脸路由或输出编码。

真实单图冒烟已经完成：`08-autumn.png` 两档均输出 2204×3840，实际模型输入 407×709，`pre_downscaled=false`；实际阶段是 00、02、04、06、07。DeJPG auto 未触发，默认无细节模型，人像检测未发现人脸，因此没有伪造 01、03、05。首轮与加入路径保护后的复跑，两个档位的正式 PNG SHA-256 及所有阶段指标分别完全一致。

| 档位 | 首轮管线耗时 | 最终复跑管线耗时 | 最终指标耗时 |
|---|---:|---:|---:|
| balanced | 4.295 秒 | 190.562 秒 | 1.352 秒 |
| portrait | 6.068 秒 | 84.371 秒 | 1.410 秒 |

这些数值包含诊断导出、前端默认资产生成和 PNG 写盘，不含编译；同机复跑波动很大，不能作为 RTX 5090 性能结论。未观察到能独立证明实际执行提供者的记录，保留 `backend_verified=false`，也不把 CPU 回退推测写成已确认事实。两轮原始数据保存在 [初次指标](metrics-08-autumn-initial.json) 和 [最终指标](metrics-08-autumn.json)。

各阶段实测，亮度单位为 0–255，窄峰占比为 0–1：

| 档位 | 阶段 | 尺寸 | 平坦区 HF | 双线性参考 HF | 比值 | 过冲均值 / P99 | 窄峰占比 | 主周期（像素） |
|---|---|---|---:|---:|---:|---:|---:|---:|
| balanced | 02 | 1628×2836 | 0.83987 | 0.03732 | 22.50 | 2.668 / 35.104 | 0.39589 | 2.790 |
| balanced | 04 | 1628×2836 | 0.84053 | 0.03732 | 22.52 | 2.279 / 31.584 | 0.39589 | 2.790 |
| balanced | 06 | 1628×2836 | 0.83534 | 0.03732 | 22.38 | 2.057 / 28.550 | 0.39543 | 2.790 |
| balanced | 07 | 2204×3840 | 0.62061 | 0.02264 | 27.42 | 2.338 / 30.564 | 0.39524 | 3.818 |
| portrait | 02 | 1628×2836 | 1.26274 | 0.03732 | 33.84 | 1.921 / 32.378 | 0.11190 | 2.828 |
| portrait | 04 | 1628×2836 | 1.26280 | 0.03732 | 33.84 | 1.664 / 30.776 | 0.11190 | 2.828 |
| portrait | 06 | 1628×2836 | 1.27806 | 0.03732 | 34.25 | 1.579 / 26.161 | 0.11150 | 2.828 |
| portrait | 07 | 2204×3840 | 0.92761 | 0.02264 | 40.98 | 1.728 / 28.146 | 0.29538 | 2.723 |

这张图在主模型输出时已测到高于插值参考的平坦区高频；阶段间变化现在可以直接比较。它没有触发预缩小，不能用它排除预缩小对其他实图的影响。单张冒烟只证明诊断工具可用，水波纹根因仍需全量实图和分阶段视觉对照确认。

另跑了无导出的 groundTruth 接线冒烟：`09-qihang-1024.jpg`、balanced、目标长边 128。该次只重采样，未执行神经模型；原稿 3840×1584 面积平均对齐到 128×53，PSNR 49.20968 dB、SSIM 0.9979654，分别使用 6784 像素与 5074 个有效窗口，退出 0。此项不作为原生 4K 恢复质量结论，详见 [GT 指标](metrics-ground-truth-smoke.json)。

| 检查 | 结果 | 退出码 |
|---|---|---:|
| 原配置首次 release 编译 | 缺发行包 DLL，测试未执行 | 101 |
| 修改前 SR / enhance2 | 27 通过＋2 忽略 / 11 通过 | 0 / 0 |
| 未接入钩子的测试驱动验证 | 预期缺少阶段清单而失败 | 101 |
| 最终 SR（排除 local_asr） | 18 通过，1 个实图入口忽略 | 0 |
| 最终 enhance2 | 11 通过 | 0 |
| 最终诊断测试 | 6 通过，2 个显式入口忽略；五路径字节一致、缓存/失败/冲突保护通过 | 0 |
| `08-autumn` 默认两档 | 两张正式 PNG、阶段图及指标成功，首轮/最终 SHA-256 相同 | 0 |
| GT＋无导出接线 | 1 通过，仅重采样 | 0 |
| 新文件 rustfmt / diff 空白 / 原管线文本审查 | 通过 | 0 / 0 / 0 |

最终测试没有未解决失败；编译保留 8 条既有未用变量/命名警告。未运行：十张清单全量、沙箱外 RTX 5090 基准、原生 GUI、真实人脸的 05 导出及主观视觉验收。没有前端改动或 QA 端口，没有启动/重启 MOMO，也未提交、推送或发起付费请求。Rust 宿主是否重建由后续集成方按现有开发流程处理。

证据包括 [汇总](summary.json)、[输出不变证明](output-invariance.json)、[源码审查](source-audit.json) 和 `logs/`，合计约 148 KiB。JSON 和日志遵循项目既有 `.gitignore`，保留在本工作区，不出现在普通 `git diff/status` 中；README 和代码可正常追踪。清理时已经核验本工作区两个目标位于 G 盘且无链接点，但删除命令在进程启动前被自动审批策略拒绝（`blocked by policy`）；未通过其他工具或命令绕过。因此 `src-tauri/target` 和 `work/build-cache/p14-u1a` 均保留，释放空间为 0，详见 [清理记录](cleanup.json)。未删除模型、夹具或依赖链接点。
