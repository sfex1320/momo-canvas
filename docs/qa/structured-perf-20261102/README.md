# T7 结构化重绘几何拟合性能（2026-11-02）

状态：完成。优化后四图、两种口径测量及逐字节/质量指标比较通过（`after-benchmark.log`：`EXIT 0`）；原生 GUI 等未验证边界见文末。T7b 只补全报告与取消竞态，不改动本轮几何算法。

## 边界与复现口径

- 仅修改结构化核心及相关测试/基准。未委派、未提交、未推送，未启动或重启 MOMO 桌面软件。
- 所有临时产物、冻结算法 bundle、Chrome 缓存、CPU profile 位于 `work/build-cache/structured-perf/`；TEMP/TMP/TMPDIR 显式设为项目 `work/build-cache/tmp`。
- 输入为原尺寸 `duck-2880.png`（2880²）及 `转矢量测试/画板 1.png`、`画板 2.png`、`画板 3.png`。性能测量统一 `masks:[]`，对应未安装部件识别的 CPU 几何分块。既有 parity 测试另外覆盖真实检测掩码及人工校对路线。
- 初次生成容差 1；选锚点最多的单个部件，调整为容差 2.19、平滑度 73。每张图使用新会话，调节复用该图热会话；不混用重复调节缓存命中时间。
- Node 使用现有 `@napi-rs/canvas` 后端，串行拟合；浏览器使用 Playwright 无头 Chromium、真实 OffscreenCanvas 和嵌套轮廓 Worker。基准通过 esbuild 冻结源码，只替换轮廓 Worker 资源地址，核心逻辑不变。正式 Vite/发行构建 Worker 另由既有并行测试验收。
- 基准依次执行 Node 四图、浏览器四图，优化前后分别冻结 bundle。duck Node 的优化前后都采集相同 V8 CPU profile，保持采样开销对称；三张画板与浏览器不采样。计时与历史 Node/T6 浏览器数据分开说明。
- 记录机器型号/逻辑核数/内存、每 5 秒全机 CPU 忙碌比例和可用内存。Windows `loadavg` 无意义，不用其判断空闲。无法控制用户或其他服务的后台负载，不声称完全空闲实验室环境。

复现命令（项目根目录，TEMP/TMP/TMPDIR 如上）：

```powershell
node scripts/qa/structured-perf.mjs before --prepare
node scripts/qa/structured-perf.mjs before --reuse
node scripts/test-vector-structured-perf.mjs
node scripts/qa/structured-perf.mjs after
```

`before --prepare` 必须在优化前运行；本轮已经保留其算法 bundle 和源码 SHA-256 清单。`after` 按同运行环境逐项断言优化前后的完整几何 JSON、SVG、调节后的部件 JSON/SVG 摘要、锚点及全部核心质量指标完全一致；仅从质量比较中排除 `candidate.metrics.totalMs` 这一初次生成计时（原始数据仍保留），不放宽既有断言。

后测第一次尝试已中止，记录在 `after-benchmark-interrupted.log`：检查发现基准验证器误把 `totalMs` 与质量字段一起深比较。该字段本来就应随性能优化改变。修正验证器后重新完整测量，最终表只使用重跑数据；中止尝试的 633.52s 不作为正式配对结果。核心实现、既有测试和质量断言没有因此更改。验证器启动时自检“只改变 totalMs 可等价、改变 coreMissing 必不等价”，每条原始测量行在断言前另存 G 盘缓存，避免长测量结果丢失。

## 根因与优化原理

`geometry.ts` 中 DP 对有限候选结点求最少段数，候选数量随轮廓弧长增长。每条边调用 `fitCubic`，重新遍历切片做四轮最小二乘、三轮 Newton 重参数化，再检查所有采样点误差与单侧距离。候选 O(n²)，单条边 O(n)，长而无硬角的单条轮廓会接近立方规模；轮廓子线程不能拆分同一条路径的 DP。

本轮增加保守几何下界：既有 `fitCubic` 生成非负控制柄长度（异常时回退弦长/3），因此三次曲线位于端点和两条控制射线的凸包中。以两端切线的法向作投影，若源点到支持半平面的距离已经超过原有误差门 `tolerance * .8`，则任何该切线下的合法三次曲线都不可能通过原误差检查。

`candidateBounds.ts` 用起点投影的增量极值和终点的反向区间极值复用扫描，总额外成本 O(n²)、空间 O(n)。只提前拒绝必不合格的边；近退化/平行切线直接保留，坐标及控制柄舍入预留保护带。直线候选先按原规则检查，其他候选仍进入原拟合与单侧测量。候选集、遍历顺序、代价/平局规则、角点/平滑规则、0.3px 黑线限制均保持。

例如起点投影 `z(q)=cross(t0,q-start)`：第一控制点投影为 0，第二控制点投影为 `z(end)-b*cross(t0,t1)`，其中 `b>=0`。叉积为负时，所有控制点投影至少为 `min(0,z(end))`；为正时至多为 `max(0,z(end))`。三次 Bernstein 权重非负且和为 1，曲线也满足同一界。源点若越界超过 `maxError*|t0|` 加舍入保护带，原始逐点欧氏误差检查必定拒绝该曲线。终点切线作对称检查。

同时缓存逐条原始相邻边的 `Math.hypot` 结果；每个候选仍从零、按原顺序累加弦长，避免前缀和相减改变浮点位。被剪除的候选不再分配完整点数组切片。

三次拟合直接读取同一轮廓的连续 Float64 坐标区间，保留全部计算括号和累加顺序；通过误差门的曲线完整计算原损失，已经超门的候选提前结束误差扫描。`signedPolylineDistance` 既有空间格、同距判侧规则不改；轮廓子线程分片、T6 检查点/距离缓存、取消协议和进度回调均不改。

另发现 `strokes.ts:calibrateWidth` 对整个笔触包围盒的每个像素扫描全部骨架线段，形成 `包围盒面积 × 骨架长度` 的代价。本轮只索引膨胀 `pad` 的线段包围盒：距离大于 `pad` 的像素本来就不进入校准样本，未进入当前桶的线段不可能提供被采用的最近距离。桶内维持原线段顺序、同一距离公式和严格 `<` 同距规则，像素/样本/局部 bin/宽度候选遍历顺序不变。少于 16 条线段沿用原穷举，包围盒留舍入保护带。

线宽新增 10 组完整结果摘要、12 组索引与原穷举逐字段对照（折返、闭合、同距、端点）；长笔触距离计算 2,066,550 → 72,047。真实 duck 前置绘制源（全部轮廓、24 条笔触及其校准数据）与优化前保存的源逐字段完全一致，前置提取独立复测为 53.09s（含主色/分块/层序/笔触准备，非完整生成耗时），见 `duck-source-reuse.json`。

新增回归锁定 32 组开放/闭合、硬角/椭圆/多拐弯、面/剪影和平滑度 0/50/73/100 的完整 FitPath JSON 摘要；400 组合成合法三次曲线含门内扰动、镜像方向、近共线切线和大坐标，防止错误剪枝。优化前性能断言失败（少算 0 次），第一版优化少算 68,678 次完整拟合，32 组摘要不变。

真实 duck 优化前首次生成 + 热调节合计采样 2670.93s：`fitCubic` 含被调用函数占 60.18%，有符号距离查询匿名闭包（冻结 `node.mjs:998`）叶采样占 17.43%，`calibrateWidth` 占 11.70%。`signedPolylineDistance` 同名函数仅构造索引，返回的查询闭包另计，不能用构造函数的微小占比误判查询开销。完整摘要见 `duck-profile.json`，完整 profile 位于 G 盘缓存。本轮保留其既有网格与同距判侧规则。

## 几何分块细化的取舍

本轮不改变 `fallback.ts` 的部件归属。当前无检测路线按可见前景连通区建部件，再经 `voteParts` 归属黑线；duck 的眼、嘴、翅膀与身体通过轮廓/色面相连，不能简单把每个闭合色面当独立完整结构。按色面切开会改变黑线归属、剪影/面覆盖、部件 ID、层序及旧草稿 fingerprint，并可能在调节/移动时出现裂缝；已有含检测掩码的 parity 也不能证明新的无检测分块等价。

因此优先采用保持分块与字节合同的拟合优化。独立结构细分列为可选后续改进，需新增分块/共享黑线归属规范及无缝回合测试；本轮不宣称 CPU 已识别眼、嘴等语义部件。

## 证据与结果

以下表格直接取自 `before-results.json` 与 Claude 补跑完成的 `after-results.json`。时间单位为秒，箭头为优化前 → 优化后；锚点列为首次 / 调节后，核心列为漏黑 / 多黑像素。两份结果中锚点和核心指标逐项相同，因此质量列只列一份。Node 与浏览器栅格后端有既有像素差异，分别比较各自优化前后，不跨后端要求像素相同。

| 运行口径 | 输入 | 首次耗时（前 → 后） | 调节耗时（前 → 后） | 锚点（首次 / 调节） | 首次核心漏黑 / 多黑 | 调节核心漏黑 / 多黑 |
| --- | --- | --- | --- | --- | --- | --- |
| Node 串行 | duck-2880 | 1328.17 → 710.73 | 1342.39 → 886.95 | 1432 / 1086 | 0 / 152 | 0 / 240 |
| Node 串行 | 画板 1 | 11.36 → 10.84 | 2.50 → 2.46 | 2083 / 1933 | 2 / 88 | 4 / 91 |
| Node 串行 | 画板 2 | 12.13 → 11.57 | 7.67 → 6.98 | 1892 / 1636 | 0 / 47 | 0 / 63 |
| Node 串行 | 画板 3 | 14.27 → 13.70 | 8.94 → 7.65 | 1792 / 1650 | 0 / 172 | 0 / 182 |
| 浏览器 Worker | duck-2880 | 614.48 → 232.70 | 480.17 → 248.82 | 1432 / 1086 | 0 / 165 | 0 / 252 |
| 浏览器 Worker | 画板 1 | 9.51 → 6.71 | 1.17 → 0.69 | 2083 / 1933 | 2 / 92 | 4 / 95 |
| 浏览器 Worker | 画板 2 | 7.89 → 5.49 | 2.75 → 1.57 | 1892 / 1636 | 0 / 49 | 0 / 65 |
| 浏览器 Worker | 画板 3 | 9.46 → 5.74 | 3.59 → 2.08 | 1792 / 1650 | 0 / 179 | 0 / 189 |

`loads` 中全机 CPU 忙碌比例采样的算术平均：优化前 **31.33%**，优化后 **41.31%**，约 31% → 41%。优化后测量时整机更忙；该值包含其他进程，不是 MOMO 单进程占用，也不能用于直接归一化计时。这是同机实际负载下的单轮配对结果，不宣称独占机器或统计显著性。duck 的浏览器首次/调节约加速 2.64 / 1.93 倍，Node 约 1.87 / 1.51 倍；其余图见完整表。

几何 JSON、首次 SVG、调节部件 JSON 和调节 SVG 的四组 SHA-256 均逐项一致；首次核心指标、调节核心指标（排除 `totalMs`）及部件质量指标一致。浏览器首次与调节的真实并行模式和轮廓进度已由原基准断言通过。此处复用已完成的原始测量与日志，没有在 T7b 重跑数十分钟的性能基准。

- `baseline-tests.log`：优化前现有 18 个结构化/部件/重绘 UI 脚本均 exit 0。
- `synthetic-profile.json`：优化前多拐弯轮廓 CPU 采样；完整 profile 留在 G 盘缓存。
- `before-benchmark.log`、`before-results.json`：优化前四图两种运行环境。
- `after-tests.log`、`perf-test.log`：优化后既有脚本、新增性能/数值合同、类型、构建、T6 与 Alpha 浏览器 QA。
- `after-benchmark.log`、`after-results.json`：优化后计时与逐字节/指标自动比较。

## 验证命令与结果

| 命令 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | exit 0，0 错误 |
| `pnpm build`（已有 pnpm 10.33.2 的 Node 入口，见下） | `tsc && vite build`；`✓ built in 15.15s`，exit 0 |
| 逐个 `node scripts/test-vector-structured-*.mjs` | 15 个脚本全部 exit 0，含检查点、客户端、parity、M1、正式并行 Worker、新增两项性能合同 |
| 逐个 `node scripts/test-vector-parts*.mjs` | 3 个脚本全部 exit 0 |
| 逐个 `node scripts/test-vector-rebuild-ui*.mjs` | 2 个脚本全部 exit 0，含 `test-vector-rebuild-ui-actions.mjs` |
| `node scripts/qa/structured-adjust.mjs` | exit 0；实际组件/Worker/取消恢复/应用/导出/三宽度检查 |
| `node scripts/qa/vector-alpha.mjs` | exit 0；浏览器 Alpha/导出/新节点/原 data 不变 |
| `node scripts/qa/structured-perf-probe.mjs --verify-sources` | exit 0；真实 2880² 全部原始绘制源逐字段相同 |
| `node scripts/qa/structured-perf.mjs before --reuse` | exit 0；四图 × 两口径 8 组完整，浏览器初次/调节均为真实 parallel，进度 0..total 完整 |
| `node scripts/qa/structured-perf.mjs after` | exit 0；Claude 补跑的四图 × 两口径 8 组完整，几何/SVG 摘要及指标比较通过，见 `after-benchmark.log`、`after-results.json` |

本轮 `pnpm` 不在进程 PATH，首次直接调用未执行；PowerShell 继承前条命令的 `LASTEXITCODE`，因此 `after-tests.log` 中该条 `EXIT 0` 无效，不能作为构建通过证据。随后实际执行：

```powershell
node C:/Users/96311/AppData/Local/pnpm/.tools/pnpm/10.33.2_tmp_49240_0/node_modules/pnpm/bin/pnpm.cjs build
```

该现有入口 `--version` 为 10.33.2，未安装新包、未修改全局配置；实际结果见 `build.log`。构建有 chunk 体积及动静态混用导入警告，无错误。命令清单与结果汇总在 `verification-summary.json`，原始日志保留。优化前/后冻结源码摘要对照确认，结构化核心仅本任务的 `geometry.ts`、`strokes.ts` 和新增 `candidateBounds.ts` 三文件有差异。

未验证：原生 Tauri GUI、发行版桌面运行；没有真实付费模型调用。浏览器/隔离协议结果不代表原生 GUI 已验收。T6 取消时序在 T7 提速后暴露的竞态由 T7b 单独修复与确定化验收，见 `../structured-adjust-20261102/README.md`。
