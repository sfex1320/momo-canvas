# P13-W9 矢量提速与 GPU 分类

## 本次续做计划（2026-11-06）

使用 systematic-debugging、writing-plans 和 test-driven-development：本人在原工作区依次采样、定位、优化与验收，不调用 agent、不提交。先扩展 `bench-vector-vspeed.mjs` 的 Chromium CPU profile 和测试构建的主色子阶段计时，保留原基线；以同脚本 `--check-target` 复现总耗时超过52%、层序超过3秒。再按采样结果修改 `fallback.ts`、`parts.ts`、`raster.ts` 或 `drawing.ts` 的热点，最窄路径消除重复计算和分配，数学与顺序保持不变。用基线函数差分与两张实图 SVG SHA256、完整 metrics 检查每处优化，最后顺序运行 suite（含指定测试、tsc、build）并更新汇总。`optimize.ts`、`colorMerge.ts`、`gradientRegions.ts`、`gradientPaint.ts` 只读，主色拆分计时只在测量 bundle 中注入；TEMP/TMP/TMPDIR 均为本工作区 `work/build-cache/p13-vspeed`，QA 端口1469。

本轮由 Codex 本人续做，未使用任何其他 agent/外部编码服务，未提交、推送、启动或重启 MOMO，未读写 AppData、请求付费模型或修改 Rust/Python。仅修改授权文件及新增验收脚本；临时文件在本工作区 G 盘 `work/build-cache/p13-vspeed`，QA 端口 1469。

## 结论与实测

已续接上轮 8 个源码文件的改动，修复 `StructuredTimings` 的 TS2352 类型错误。全部 12 项门禁退出 0，结果见 tests.json。ANGLE D3D11 的 RTX 5090 小图探针（2/32 色渐变）及两张完整真实图均已退出 0、无回退、与 CPU 的全部 metrics 相等；与下文 SwiftShader 基线的环境分开记录。

最终相邻测量：启航 **72.471 → 68.765 秒（减少 5.11%）**，秋日 **16.440 → 13.232 秒（减少 19.52%）**。两张真实图 SVG SHA256 和全部 metrics 均与 `2f6083e` 相等。环境是同一台 24 逻辑核机器上的隔离 Chromium 151，主管线与真实 OffscreenCanvas 栅格在同一线程，几何使用产品子 Worker；GPU 为 SwiftShader，被产品正常拒绝。测量期间没有并行运行本任务的构建或测试。单次前后值含调度/GC 波动，未修改的阶段差异不能算作对应算法提速。

| 阶段（秒） | 启航基线 | 启航改后 | 秋日基线 | 秋日改后 |
| --- | ---: | ---: | ---: | ---: |
| 主色 | 20.553 | 19.903 | 6.294 | 6.464 |
| 部件 | 4.978 | 4.945 | 0.096 | 0.106 |
| 鞋带 | <0.001 | <0.001 | 0 | 0 |
| 层序 | 28.575 | 28.069 | 1.031 | 1.031 |
| 笔触/轮廓准备 | 6.513 | 6.236 | 2.819 | 2.978 |
| 几何 | 5.962 | 5.708 | 5.367 | 2.153 |
| 补全 | <0.001 | 0 | 0 | 0 |
| 输出 | 5.889 | 3.903 | 0.834 | 0.500 |
| 总计 | 72.471 | 68.765 | 16.440 | 13.232 |

改后输出子阶段：启航栅格 0.108 秒、核心分类 0.552 秒、像素评分 3.021 秒；秋日分别为 0.012 / 0.119 / 0.151 秒。阶段和总计间含校验、散列、组装与进度开销。

**≤25 秒目标未达。** 相同环境的启航耗时比为 94.89%，目标 48→25 秒对应 52.08%。不能把隔离 Chromium 的 68.765 秒与桌面宿主的 48 秒直接比较；这组 SwiftShader 测量不代表硬件 GPU 的前后速度。

## RTX 5090 真实 GPU 复核

`node scripts/test-vector-gpu-real.mjs --require-gpu` 在沙箱内指定 ANGLE D3D11 后识别到 `NVIDIA GeForce RTX 5090`，fragment uniform vectors 为 1024、纹理尺寸上限 16384。使用真实产品父/子 Worker，完整读取两张本地原图，未注入软件渲染许可；命令退出 0，两个 GPU 报告均为 GPU、无 reason，GPU/CPU 的完整 metrics 全等。2 色和 32 色多段渐变小图探针亦通过，见 gpu-real-probe.json。

| 真实图 | CPU 总计（秒） | GPU 总计（秒） | CPU 核心分类（毫秒） | GPU 核心分类（毫秒） | 回退 / 指标差异 |
| --- | ---: | ---: | ---: | ---: | --- |
| 启航新征程 | 71.673 | 71.969 | 499.2 | 591.7 | 无 / 无 |
| 秋日海报 | 12.892 | 13.214 | 108.5 | 127.1 | 无 / 无 |

这里 CPU/GPU 指同一改后版本的检查设备，并不是旧/新版本对比；总计还含每次新 Worker 的冷启动和 CPU 阶段波动。当前 GPU 仍需 CPU 预测纹理准备、上传、读回和临界像素复核，本轮实测并未比优化后的 CPU 检查快。B 项已消除“32 色/渐变必定回退”的产品限制，但不据此承诺整体 GPU 提速。尚未启动 Tauri 桌面宿主，也未验原生桌面交互。

## 改动和边界

- `compute.ts`：整数 WebGL2 支持 32 个主色；渐变逐像素预测 RGB 放入 RGBA32UI 数组纹理（Float32 的位模式），与 CPU 相同的插值取样。Float32 距离在黑/非黑分类临界值 0.5 内时，仅重算这些像素的原 Float64 最近色，确保所有 metrics 相等。纯色整数距离保持整数结果。仍如实拒绝 SwiftShader/llvmpipe/software/softpipe/Basic Render。
- 能力不足、着色器失败、上下文丢失等仍回退 CPU 并保留原因。32 色着色器需要保守的 72 个 fragment uniform vectors；超过 32 个实际条目、超过纹理尺寸或数组层上限也明确回退。预测缓冲上限 32 MiB，单批 131072 像素，纹理/着色器/帧缓冲结束即释放。
- `parallelFit.ts` / `refit.ts`：线程上限 `min(16, hardwareConcurrency-2)`，至少保留 2 核；先按轮廓大小调度，再合批小轮廓，跨部件共用池。2048 点/小批、最多 262144 个在途点，按最大任务限制并发。保留路径编号和顺序、完整部件 Alpha 底形判定与鞋带关联。具备主动 dispose、失败终止、串行回退和上限 10 分钟的错误保护；产品取消仍由既有客户端终止父 Worker 及子 Worker。
- 单个大部件可拆成完整独立轮廓计算；没有切开闭合曲线或改拟合算法。启航实际是 1 部件、33 轮廓（最大 11236 点），并非只有 1 条轮廓。秋日共 172 轮廓，跨部件可使用 16 线程。
- `core.ts`：缓存渐变色标解析，复用插值 scratch，移除逐像素数组分配；保持插值、距离计算和遍历顺序。全部 metrics、差异图以及局部 region 质量回评与 `2f6083e` 对照。
- `pipeline.ts` 仅补栅格/核心分类/像素评分子阶段耗时；`types.ts` 定义小型耗时合同。`structuredCandidate.ts` 保留与严格校验阶段耗时/线程信息；旧候选缺字段仍接受。`draft.ts` 已调用此校验，无需改它。
- 面板只在既有灰色小字处显示主色、几何秒数、实际设备、CPU 线程数和回退原因，title 包含完整毫秒 JSON；显示明确说明设备仅指栅格检查，几何仍在 CPU。人工改名/移动、已付费结果就绪指纹没有改变。

## 主色 GPU 的取舍与未达目标原因

最终基线中启航 Lab 2.385 秒、最近主色分类 1.674 秒，合计 4.059 秒，仅占总耗时 5.60%；秋日两项合计 0.248 秒，占 1.51%。占比不满足“对总耗时够大”的前提，未继续制作 GPU 主色分类原型，也没有声称实测可省 ≥30%；因此不新增产品路径，不声称 Float32 Lab 可逐字节复现 CPU。`gradient:off` + `layering:cutout` 的旧路径和旧结果保持。

启航基线的层序 28.58 秒（39.4%），主色 20.55 秒（28.4%），几何仅 5.96 秒（8.2%）。最重循环在 `fallback.ts` / `parts.ts` / `raster.ts` / `gradientRegions.ts`，均不在本次允许修改的算法范围；没有通过改 `pipeline.ts` 跳过这些阶段，也没有修改 W6/W8 算法。≤25 秒目标目前未达，需在真实宿主与 RTX 5090 下用提供的脚本核实，不能把减少 GPU 回退等同于整条流程上 GPU。

## 复现与证据

| 检查 | 退出码 |
| --- | ---: |
| `test-vector-compute-gpu.mjs`：9 种配色/渐变、完整 metrics、差异图、局部 region 与回退原因 | 0 |
| `test-vector-parallel-vspeed.mjs`：动态扩池、跨部件、Alpha、失败回退与取消，19 个 Worker 全部回收 | 0 |
| `test-vector-vspeed-timings.mjs`：候选和草稿 JSON 回开、旧稿与非法字段 | 0 |
| `test-vector-vspeed-ui.mjs`：真实面板文字/title/回退、回开、三主题 | 0 |
| `test-vector-structured-gradient.mjs`：20 项含旧挖空路径逐字节兼容 | 0 |
| `test-vector-structured-gradient-real.mjs` | 0 |
| `test-vector-structured-gradient-runtime.mjs` | 0 |
| `test-vector-color-merge.mjs` | 0 |
| `test-vector-parts.mjs` | 0 |
| `test-vector-parts-ui.mjs` | 0 |
| `tsc --noEmit` | 0 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p13-vspeed/dist` | 0 |
| `test-vector-gpu-real.mjs --probe-only`：RTX 5090 的 2/32 色多段渐变 | 0 |
| `test-vector-gpu-real.mjs --require-gpu`：两张完整真实图、真实产品 Worker、无回退与全部指标相等 | 0 |

构建仅有大 chunk 提示，不是失败。未更改任何旧测试断言或门槛。完整源码/新增文件清单见 files.json；源码共 8 文件、新增脚本 8 个。

PowerShell 为本次进程设置 TEMP/TMP/TMPDIR 为本工作区 `work/build-cache/p13-vspeed`，设置 `MOMO_QA_PORT=1469` 和题述 `MOMO_QA_NODE_MODULES` 后：

```text
node scripts/bench-vector-vspeed.mjs --baseline
node scripts/bench-vector-vspeed.mjs
node scripts/test-vector-vspeed-suite.mjs
node scripts/test-vector-gpu-real.mjs --headed --require-gpu
```

最后一条可供沙箱外或有头显卡复核，默认 ANGLE D3D11，输出设备、回退、GPU/CPU 的全部指标一致性和各阶段耗时；可用 `--probe-only` 只跑小图渐变着色器，也可去掉 `--headed` 后台运行。本轮以后台 `--require-gpu` 验证完成。`--require-gpu` 在发生回退时非零退出，绝不把软件渲染或 CPU 回退当硬件通过。软件渲染许可仅由 `test-vector-compute-gpu.mjs` 的 Vite 测试 transform 注入，另一个未变换模块实例断言产品拒绝策略。

`baseline.json` / `after.json`：真实夹具各阶段与主色子阶段、轮廓规模、设备、SVG SHA256 和全部质量指标。`compute-gpu.json` / `parallel-fit.json` / `timings.json` / `timings-ui.json`：专项验证。`gpu-real.json`：RTX 5090 完整实图 GPU/CPU 结果；`summary.json` 为汇总。`tests.json`：命令、退出码和实际日志位置，完整产物保留 build-cache；证据目录只留汇总与少量小截图，远低于 20MB。

Git 暂存/重置命令被沙箱拒绝，因为 worktree 索引在工作区外；后续只读 diff 对照 `2f6083e`，未绕过限制或修改索引。未更改旧脚本断言、阈值或基线来取得通过。
