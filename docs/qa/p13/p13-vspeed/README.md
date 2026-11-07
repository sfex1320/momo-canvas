# P13-W9 续：真正热点优化

目标已达，未改算法含义、阈值或结果。启航新征程本轮相邻测量 **54.510 → 26.604 秒（耗时为 48.80%）**；相对题述原基线 **72.471 秒为 36.71%**，低于 37.7 秒和 52% 门槛。层序 **20.745 秒 → 0.2 毫秒**，低于 3 秒。两张真实图 SVG SHA256、全部 metrics 均与 `2f6083e` 相等。13 项门禁全部退出 0。

本人直接完成，未调用子智能体/外部编码服务，未运行 cx、独立 Codex CLI，未提交或推送、启动 MOMO、读写 AppData。保留上一轮 GPU、并行及耗时显示修改。缓存、临时文件及构建均在本工作区 G 盘 `work/build-cache/p13-vspeed`，QA 端口1469。

## 同环境相邻测量

24 逻辑核、Chromium 151，主管线与 OffscreenCanvas 栅格同一线程，几何使用产品子 Worker。GPU 是 SwiftShader，产品正常拒绝并报告 CPU 回退；不是桌面宿主或 RTX 5090 性能承诺。前后使用同一脚本、夹具、尺寸和选项，测量时没有并发构建/测试。单次 wall time 含调度、GC、冷启动波动；原历史 72.471 秒与本轮重测 54.510 秒有明显环境波动，故同时报告新旧相邻值和原目标基线。未修改的净化、渐变、几何、输出差异不能一概归为本轮优化收益。

| 阶段（秒） | 启航 2f6083e | 启航改后 | 秋日 2f6083e | 秋日改后 |
| --- | ---: | ---: | ---: | ---: |
| 主色 | 16.599 | 15.264 | 4.996 | 4.611 |
| 部件 | 3.914 | 1.330 | 0.071 | 0.055 |
| 鞋带 | <0.001 | <0.001 | <0.001 | <0.001 |
| 层序 | 20.745 | <0.001 | 0.688 | 0.589 |
| 笔触 | 4.696 | 1.851 | 1.986 | 0.864 |
| 几何 | 4.279 | 5.565 | 4.499 | 2.016 |
| 补全 | <0.001 | <0.001 | <0.001 | <0.001 |
| 输出 | 4.277 | 2.592 | 0.598 | 0.327 |
| 总计 | 54.510 | 26.604 | 12.839 | 8.463 |

启航参数：3840×1584、2 色、渐变自动、叠放、容差1；秋日：407×709、自动颜色数、渐变自动、叠放、容差1。计算设备请求均为 GPU。启航仍是1部件、33轮廓，秋日10部件、172轮廓。

## CPU profile：先定位，再改动

Chromium CDP `Profiler`，1000µs 采样，按 `timeDeltas` 加权；原始 `.cpuprofile` 留在 G 盘缓存，可直接导入 DevTools。改前 profile 是进入本轮时的源码（已含上一轮 GPU/并行修改），改后 profile 是最终源码。采样与无 profile 的性能门禁分开记录。下表为启航函数的**含子调用时间/全部采样占比**，分母含主线程等待；嵌套函数占比不可相加。主线程等待包括子 Worker 拟合，子 Worker 的 CPU 未混入此函数占比。

| 函数 | 改前秒 / 占比 | 改后秒 / 占比 |
| --- | ---: | ---: |
| `geometricLayers` | 25.062 / 37.29% | <0.001 / 0.00% |
| `inferLayers` | 23.870 / 35.52% | <0.001 / 0.00% |
| `skeletonize` | 22.758 / 33.87% | <0.001 / 0.00% |
| `purify` | 13.054 / 19.42% | 9.462 / 36.82% |
| `detectGradientRegions` | 6.388 / 9.51% | 4.986 / 19.40% |
| `buildDrawingSources` | 5.384 / 8.01% | 1.746 / 6.79% |
| `voteParts` | 3.369 / 5.01% | 0.989 / 3.85% |
| `components` | 2.622 / 3.90% | 0.743 / 2.89% |
| `distanceTransform` | 2.624 / 3.90% | 1.045 / 4.07% |
| `extractContours` | 1.424 / 2.12% | 0.351 / 1.37% |
| `pixelMetrics` | 2.378 / 3.54% | 1.594 / 6.20% |

根因是单部件仍对厚黑区域反复全图骨架细化，并在不可能发生包含时提取全图部件轮廓。单部件 T 接点需要的两个不同所有者不存在；省去的是必为空的测量，不是省去有效层序。改前性能断言失败（66.838秒及39.764秒两次中间测量），最终相邻测量的 `--check-target` 退出0。

## 实施和内存/取消边界

- `fallback.ts`：单部件免骨架；仅框满足原严格包含条件后才延迟提取真实轮廓，仍逐点判包含；多部件保留原 T 接点与等距归属处理。几何分组与投票复用同一颜色/前景连通区。
- `parts.ts`：接收当前图片已算出的连通区；两项诊断以索引循环计算，去掉整图 `Array.from`；黑色掩码用索引填充。投票、种子、阈值和归属顺序保持。
- `raster.ts`：BFS 展开四邻检查，仍按左→右→上→下入队；Marching Squares 复用相邻单元相同采样值，无边单元不分配数组，插值和边顺序保持；EDT 一维缓冲每次调用只分配一份，保持 Float64 公式与扫描顺序。
- `drawing.ts`：普通材料掩码按索引写入，鞋带才延迟创建黑色掩码；原来的 `partMasks` 已是单次归属扫描并在后续阶段复用，无需改其合同。
- 新缓冲均为当前调用局部，无全局图片缓存；EDT 额外工作集为 O(max(w,h))。复用连通区减少重复像素列表；单件不再复制 owners。未新增整图 JSON、`structuredClone`、全图 slice 或 Worker 消息副本；管线原有源标签副本、Alpha 白衬副本和结果20MiB限制保留。父/子 Worker 取消、线程和在途点上限未改，真实 Worker 取消/回收门禁通过。

`colorMerge.ts`、`gradientRegions.ts`、`gradientPaint.ts` 与本轮开始时 SHA256 完全相同，未修改/新增 `optimize.ts`。`pipeline.ts` 保留上一轮改动，本轮未再修改。主色子阶段计时仅在 benchmark bundle 的测试 transform 中注入，没有写入受保护产品文件。源码 README 同步说明。

## 主色交接给 W8（秒）

同上无 profile 的相邻测量；合计行包含下方子阶段，不能重复相加。净化/渐变算法本轮未改；去噪共享连通函数获得优化。

| 子阶段 | 启航基线 | 启航改后 | 秋日基线 | 秋日改后 |
| --- | ---: | ---: | ---: | ---: |
| 净化合计 | 10.847 | 10.024 | 0.664 | 0.635 |
| 净化 · Lab | 2.258 | 2.042 | 0.116 | 0.100 |
| 净化 · 稳定区/直方图 | 3.571 | 3.041 | 0.182 | 0.163 |
| 净化 · KMeans | 0.007 | 0.005 | 0.008 | 0.006 |
| 净化 · 最近主色分类 | 1.296 | 1.251 | 0.087 | 0.081 |
| 净化 · 覆盖率 | 3.714 | 3.684 | 0.271 | 0.286 |
| 渐变合计 | 5.567 | 5.121 | 4.311 | 3.949 |
| 渐变 · Lab | 1.780 | 1.777 | 0.102 | 0.092 |
| 渐变 · 保边去噪 | 0.276 | 0.268 | 0.023 | 0.020 |
| 渐变 · 连通/候选/拟合/剥离 | 2.868 | 2.426 | 4.067 | 3.719 |
| 渐变 · 原主色块归属 | 0.545 | 0.560 | 0.105 | 0.106 |
| 渐变 · 清理/重映射 | 0.097 | 0.089 | 0.013 | 0.013 |
| 人工颜色合并 | <0.001 | <0.001 | <0.001 | <0.001 |
| 去噪连通区 | 0.181 | 0.114 | 0.021 | 0.026 |

改后启航主色仍占总计 57.4%，主要是净化的直方图、覆盖率与 Lab；秋日渐变主要耗在连通/候选/稳健拟合/剥离。此处仅交接测量，不改 W8 算法。

## 字节与验证

| 真实图 | SVG SHA256 |
| --- | --- |
| 启航新征程 | `9c5fdcce25e1e534f44c5a4c13c77e67e0a72dc3d1489e09fd7663a2267cd64e` |
| 秋日海报 | `3233a2f3b0af25bf975c8e13ac8541d1479f76408946bfe9eb8740238512a075` |

`test-vector-hotspots.mjs` 对照固定 `2f6083e` 共 **6785 项**，包含完整 BFS 像素顺序、亚像素轮廓点、Float32 距离、部件诊断、层序/父子/证据、归属、全部绘制源，以及透明、单件、嵌套和接触场景。真实图 benchmark 比较完整 metrics，不只比较汇总分。

| 门禁 | 退出码 |
| --- | ---: |
| `test-vector-hotspots.mjs` | 0 |
| `test-vector-compute-gpu.mjs` | 0 |
| `test-vector-parallel-vspeed.mjs` | 0 |
| `test-vector-vspeed-timings.mjs` | 0 |
| `test-vector-vspeed-ui.mjs` | 0 |
| `test-vector-structured-gradient.mjs` | 0 |
| `test-vector-structured-gradient-real.mjs` | 0 |
| `test-vector-structured-gradient-runtime.mjs` | 0 |
| `test-vector-color-merge.mjs` | 0 |
| `test-vector-parts.mjs` | 0 |
| `test-vector-parts-ui.mjs` | 0 |
| `tsc` | 0 |
| `build` | 0 |

`gradient:off`+`layering:cutout` 旧 SVG 逐字节断言继续通过。测试没有放松原断言、阈值或基线。构建日志和每条命令的退出码在 `tests.json` 指向的 G 盘日志；测试工具仅调整为遵守指定缓存目录。

## 复现与产物

PowerShell 在工作区执行，按顺序完成测量后再跑 suite：

```powershell
$env:TEMP = Join-Path (Get-Location) 'work/build-cache/p13-vspeed'
$env:TMP = $env:TEMP
$env:TMPDIR = $env:TEMP
$env:NODE_COMPILE_CACHE = Join-Path $env:TEMP 'node-compile-cache'
$env:MOMO_QA_PORT = '1469'
$env:MOMO_QA_NODE_MODULES = 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
node scripts/bench-vector-vspeed.mjs --baseline --tag=r3-baseline
node scripts/bench-vector-vspeed.mjs --tag=after --compare=r3-baseline --check-target
node scripts/bench-vector-vspeed.mjs --profile --tag=r3-after-profile
node scripts/test-vector-vspeed-suite.mjs
```

`baseline.json` 保留题述原基线；`r3-baseline.json` / `after.json` 为本轮无 profile 的相邻结果。`r3-before.json` / `r3-after-profile.json` 保存函数采样汇总和 profile 路径；`r3-after1.json` 是尚未达目标的中间版本。`summary.json`、`files.json`、`hotspots.json`、`tests.json` 为最终汇总。前轮 README 与 after/summary/tests/files 已保存为 `r2-*`；前轮 RTX 5090 实图证据仍保留，但本轮只复跑 suite 的 GPU 等价/回退测试，未再做真实 GPU 整图性能或原生桌面验收。
