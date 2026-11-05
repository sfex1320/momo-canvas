# V3 结构化重绘：设备、速度与简化

本轮直接在主工作区实施，没有委派、提交、推送、启动/重启 MOMO，也没有修改 Rust。临时文件、冻结 bundle、浏览器缓存和 profile 均在项目 G 盘 `work/build-cache`。

## 复现与根因

- 优化前实际冻结 V2，四图分别运行 Node 串行与浏览器真实嵌套 Worker。小黄鸭 V2 本轮首次/调节为 Node **601.54/925.02 秒**、浏览器 **397.78/432.01 秒**。历史 T7 的 232.70/248.82 秒属于 V2 之前，不能代替本轮 V2 配对。
- `geometry.ts:minimumSegments/fitPath/fitCubic` 原来枚举长区段全部候选，候选 O(n²)、每条拟合 O(n)。单个长轮廓不会因部件线程数增加而自动拆开。
- `drawing.ts:fitDrawing` 原先对“透明内区底色承托”固定调用 `fitInteriorPaint`，完全不传点数参数。V2 大图两条主要底形就占 6,309 个锚点；拖动可见曲线的容差不能改变这些点。
- `interiorPaint.ts` 原固定 0.12px RDP；单侧 0.3px 的安全门又限制外扩。V3 区分真实 Alpha 外缘与隐藏承托：外缘保持安全几何，隐藏承托利用距 Alpha 的安全余量向内简化（最多3px），向外仍不超过 0.27px。
- 白底形与外缘填色的抗锯齿边重复 source-over，会抬高 Alpha。新增 `fitAlphaPaint` 微收重复填色，并对原轮廓双向复检；不是删除白底、铺黑底或使用 mask。

## 实现

| 阶段 | 实际执行设备与边界 |
| --- | --- |
| 主色量化、覆盖率、距离场、几何分块/部件识别 | CPU；没有接入新的 DirectML 模型 |
| 普通轮廓拟合 | CPU Worker，按核数预留一核，最多 8 个轮廓线程；不足两个轮廓走串行 |
| 逐根鞋带、隐藏补全 | 保留已有算法与 P2c 逐字段合同 |
| 全图核心漏黑/多黑分类 | WebGL2 整数纹理/着色器：最近 RGB 主色、八邻域核心分类；CPU 只汇总整数标志 |
| GPU 不可用、软件渲染、着色器/读取失败 | 回退同定义 CPU 检查，进度和候选提示原因；不冒充硬件 GPU |

设备选项为带图标的 PopSelect：自动/GPU/CPU，保存在 `draft.config.computeDevice`，旧草稿归一化为自动。调节读取当前设备选择；设备不参与几何指纹。结果记录实际设备，进度记录 CPU 线程池与失败原因。部件局部质量指标仍由 CPU 测量。

普通轮廓在原尺寸 0.8px 重采样结点上先试整段，否则执行短跨度32点的固定图 DP，简化档另加一种64点跨段候选；仍逐候选检查误差及单侧距离。该图不是全轮廓的全局最少点解，换取有界工作量。点数预算在标准档约 0.4px，范围约 1.2–0.20px；最精细端保留可行下限，避免偏置/平滑误差导致无路径。界面显示实际预算与实际锚点，计算中标明是上次已完成计数。

外缘几何不为点数强行放宽；隐藏底形只按安全余量内收。它们与真实可见轮廓、独立孔洞仍分开保存。默认档锚点会高于 V2：这是有界局部求解与更精细像素贴合的代价，不宣称默认全局最少点。

## 正式结果与证据

- [性能配对表](performance-table.md)、[完整结果与机器负载](results.json)。两份运行各自冻结源码，记录 CPU/内存；测试阶段有交叠，属于共享负载，不宣称独占机器或统计显著性。计划5秒采样在Node同步拟合时会延迟，CPU均值为样本算术平均而非时间加权平均；不能用它归一化性能。
- [独立质量汇总](summary.json)：duck-192/2880、画板1–3，CPU 几何分块及隔离单前景掩码两路线，共 10 组；核心漏黑/多黑均 0/0，白贴纸环带黑像素 0，跨元素复合路径 0；黑/白衬底 RGB 与 Alpha 误差均不高于 V2。独立 PNG 重渲染与 XML 检查没有放宽。
- 大图白衬底 MAE **0.821608 → 0.779340**，黑衬底 **0.865454 → 0.818541**，Alpha **0.673964 → 0.669324**。小图 Alpha **1.059543 → 0.907661**。
- [101档小图曲线](slider-curve.json)、[大图五档](slider-2880.json)、[曲线图](slider-curve.svg)。都是实际拟合计数；大图记录各档 RGB MAE、核心计数和可打开 SVG，不把插值当实测。
- [GPU/CPU 数据](compute.json)：24 组随机/边界像素与两张真实小黄鸭。RTX 5090 / D3D11 硬件路径26组全部指标与CPU完全一致，实际组件和Worker也记录GPU；强制不可用回退通过。默认无头SwiftShader回退另存 `compute-software.json`，软件着色器数学验证与硬件验证分开记录。
- [三主题三宽度](device-ui.json)：云白、深空蓝、深邃黑，1024/1280/1440，设备图标与持久化、实际计数、无溢出；`device-*.png` 为截图。`adjust-ui/` 包含取消、最新输入、撤销/重做、导出与底栏回归。
- [V3 语义指纹](semantic-baseline.json)、[逐部件变更原因](fingerprint-changes.json)。V2 的 `../svg-structure-20261103/semantic-baseline.json` 原封保留；parity 同时检查 V2 漏黑/多黑/MAE 不上升及 V3 固定指纹。原真实检测掩码的少量多黑（2/2/3 像素）没有被改成“0”；10组单前景/CPU口径与此不同。

## 验证命令

```powershell
$env:TEMP='G:/Project/momo智能画布/work/build-cache/tmp'
$env:TMP=$env:TEMP; $env:TMPDIR=$env:TEMP
$env:STRUCTURED_PERF_EVIDENCE='docs/qa/structured-speed-20261103'
npx tsc --noEmit
node C:/Users/96311/AppData/Local/pnpm/.tools/pnpm/10.33.2_tmp_49240_0/node_modules/pnpm/bin/pnpm.cjs build
node scripts/qa/structured-speed-tests.mjs
node scripts/test-vector-structured-refit.mjs
node scripts/qa/structured-device-ui.mjs
$env:STRUCTURED_ADJUST_EVIDENCE='docs/qa/structured-speed-20261103/adjust-ui'
node scripts/qa/structured-adjust.mjs
node scripts/qa/structured-perf.mjs v3-before --reuse
node scripts/qa/structured-perf.mjs v3-after
node scripts/qa/structured-slider-curve.mjs
node scripts/qa/svg-structure.mjs --v3
node scripts/qa/svg-structure-summary.mjs --v3
$env:STRUCTURED_HARDWARE_GPU='1'
node scripts/qa/structured-compute.mjs
node scripts/test-vector-structured-parallel-chrome.mjs
node scripts/qa/structured-speed-summary.mjs
```

`v3-before --reuse` 必须使用本轮保留的 V2 bundle，不能拿当前源码重新准备冒称优化前。所有实际命令、退出码与限制见 [验收记录](verification.json) 和对应日志。构建的 chunk 警告为非错误。

过程中 Alpha 门和过细预算门曾真实失败，修复后重测；过早运行正式 Worker 测试也曾因旧 dist 失败，最终重建后验证。试验计时保存在 `preliminary-*` / `pre-alpha-*`，不混入正式表。若干次耗时过大的或旧版本滑杆尝试已通过各自执行会话取消，未认定通过。

## 兼容与未验证

- 旧草稿默认自动，仍可读取、显示、导出。旧拟合版本若不能按原 replay 字节恢复，明确拒绝覆盖并保留原稿，须重新生成 V3 候选后调节。
- **硬件 GPU 已验证：** RTX 5090 / ANGLE D3D11，26组数据与CPU逐项相同，并验证真实组件/Worker的GPU记录。默认无头环境的SwiftShader仍正确回退CPU；这两种环境分开保存，不冒充同一次运行。
- **未验证：原生 Tauri GUI、发行安装包、GPU 驱动差异、2880px 的101个整数档逐档测量。** 2880px 本轮测五档，192px 测完整101档。没有收费模型调用。
- 有界 DP 不保证全轮廓全局最少锚点；默认锚点高于 V2，完整数量如实列在性能表。极端平滑档的语义部件仍可能有少量核心多黑，45组原始测量保留，不宣称所有参数视觉无损。

源码改动清单见 [changed-source-files.json](changed-source-files.json)；测试/QA 脚本与本目录为附加改动。没有修改白名单外的程序文件。
