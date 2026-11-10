# P18-W6b：复杂海报结构化矢量

基线树：`78e40399db54ad66af686c8937d4b1c4a3ee4bee`。结论：**局部改进，楼群硬目标未解决**。未提交、未推送；没有修改叠放输出、结构优化、Rust、依赖或质量门。

## 实测结果

本工作区的真实基线是 **16/20**，历史 AGENTS 中的 14/20 已不适用：新春自动/2/4/8 色均已通过。本轮保留 16/20，四个失败仍全部是拱形的 `falseEdges` 和 `buildings`。楼群断言位于 `scripts/test-vector-continuous-gradient-real.mjs`：底部源暗线的局部反差保留率至少 **95%**；假边最多 **2** 处。20 个用例完整分片、SVG 审计、快照、候选大小、色数预算等门保持原样。

| 拱形档位 | 保留采样点 | 保留率 | 假边 | 对象数 |
|---|---|---|---|---|
| auto | 635/765 → 640/765 | 83.01% → 83.66% | 32 → 32 | 497 → 583 |
| 2 | 568/765 → 569/765 | 74.25% → 74.38% | 9 → 9 | 164 → 211 |
| 4 | 590/765 → 594/765 | 77.12% → 77.65% | 50 → 48 | 308 → 382 |
| 8 | 566/765 → 579/765 | 73.99% → 75.69% | 41 → 41 | 471 → 530 |

保留真实短细节会增加对象；本轮不能宣称气球碎片或复杂楼群已整体修复。主要丢失的楼体颜色、窗线与渐变仍能在三联局部图中看到。

## 阶段诊断

拱形自动档：原主色 58.17% → 渐变识别 64.71% → 剩余主色重分配 84.71%。改前面积去噪 82.09%、几何 84.44%、优化 83.01%；最终改后去噪 83.14%、几何 85.36%、优化 83.66%。主色阶段已丢失大多数目标细节，优化不是主因。

逐点追踪主色阶段丢失的 117 个样本：112 个的源反差两侧被分到同一纯色（82 个同为浅棕、30 个同为深蓝），5 个被背景渐变吸收。证据：`before-arch-auto-misses.json`。因此本轮没有把问题归咎于结构优化，也没有触碰 W6a 的共边/叠放文件。

新春自动档的原主色有 273 处假边，渐变识别后 45 处，剩余主色重分配后为 0，最终仍为 0；这说明旧记录的气球碎片问题在本次固定树已不再表现为失败。

阶段图包含原主色、渐变识别、最终主色、去噪、部件归属、原笔触轮廓、几何、优化后。**parts 是归属 ID 的伪彩显示，其 RGB 保留率不作质量解释**；笔触图直接画原轮廓折线，几何图为生产拟合后、优化前的首次完整回渲。全部数值门使用无损像素，不使用 JPEG 预览。

## 实现与取舍

- `raster.ts`：给 `removeNoise` 增加可选源像素证据。只有面积达到既有轮廓最小值 2、源 Alpha≥128、每个像素更接近自身主色、且相邻源 Lab 反差≥14 时才保留。单像素保持原去噪，避免标签保留后被轮廓过滤成针孔；羽化和量化台阶仍去噪。原最小面积 3 不变。
- `pipeline.ts`：只在显式自动渐变＋叠放、且已识别连续色场时提供证据；所有挖空均走原路径。实际数量写入既有绘制说明，无新增控件。
- `types.ts`：仅增加可选保护计数；没有实际保护时返回结构仍与旧版一致。阶段键已有源图、渐变和叠放依赖，没有新增键或缓存可变引用。
- 附 6 项针对性单元断言、阶段/固定树比较与 UI 复现脚本；保留了两次 RED（退出1）到最终 GREEN（6/6，退出0）的记录。

未采用的主色探针：把剩余纯色固定到 12 色，主色阶段保留率为 96.08%，但假边 57；再按可见面积做局部渐变探针为 96.47% / 24 处假边。仅做局部渐变而保持自动色数时为 84.71% / 30 处假边。这些仅是主色阶段实验，未作为完整管线修复采用，也不能推断整体验收通过。见 `rejected-palette-probes.json`。产品颜色预算与所有门均未改。

## 测试与退出码

| 检查 | 最终退出码 / 结果 |
|---|---|
| 连续渐变真实矩阵（前/后，20 分片） | 1 / 1；均16/20，拱形四档仍失败 |
| 小细节单元 | 0；6/6 |
| structured-unit、structured-gradient、color-merge、continuous-gradient、structure-optimize | 均0 |
| structured-hotloops-parity | 0 |
| structured-gradient-real、structure-optimize-real | 均0；秋日、启航既有硬门通过 |
| structured-stage-cache（34 分片） | 1；33/34，画板2六色冷热同样“part-shoelace-2-lace-7 无填充轮廓” |
| 最终收窄后补测切换与启航（7 分片） | 1；6通过＋同一画板2六色旧拒绝 |
| stage-cache-limit（eccc189 旧基线，画板1/2） | 均0；分别复现20MB拒绝、同一无填充轮廓拒绝 |
| 原 structured-parity | 1；缺历史 semantic-baseline.json，质量断言未执行 |
| 任务固定树对照（秋日、画板1/2、沙发、调色板；off+cutout及auto+stacked） | 0；10组的SVG/plan/parts/metrics全部逐字节一致 |
| 自动渐变挖空专项（含可保护细线的合成图） | 0；相对任务固定树四字段逐字节一致 |
| 真实 React 绘制说明（三主题、360px窄窗） | 0；候选校验、状态文案、无横向溢出、无页面错误 |
| tsc --noEmit | 0 |
| run-p13-integ --bundle-check | 0；163通过、0失败、19不支持、11部分覆盖；仅打包预检，非业务整套通过 |
| git diff --check（相对任务树） | 0 |

完整日志在 `logs/`，机器汇总在 `summary.json`。原 parity 缺少的是工作区内 `docs/qa/svg-structure-20261103/semantic-baseline.json`；没有从工作区外取文件，也没有新造或改写历史基线来让它通过。画板1六色本次缓存检查通过，不能把旧32/34记录冒充本次结果。

## 给 Claude 的材料

打开 [对比索引](index.html)：拱形四档原图/改前/改后三联、楼群宽裁片及窗线放大；新春自动/4色气球局部；秋日、启航、画板1/2、沙发、调色板对照；改前/改后的阶段图；三主题和窄窗口。可直接打开的生产 SVG 与拱形优化前几何在 `svg/`。

未执行真实显卡、整套业务回归、Rust、OCR/Python、真实模型、MOMO原生GUI。Claude合并W6a后仍需补跑主仓整套与GPU项，并在恢复历史JSON后跑原parity；楼群主色量化问题继续保留为未通过。

## 变更文件

- `src/core/vectorRebuild/structured/raster.ts`
- `src/core/vectorRebuild/structured/pipeline.ts`
- `src/core/vectorRebuild/structured/types.ts`
- `src/core/vectorRebuild/structured/README.md`
- `scripts/test-vector-structured-small-detail.mjs`
- `scripts/qa/p18-w6b-quality.mjs`
- `scripts/qa/p18-w6b-ui.mjs`
- `docs/使用说明/MOMO智能矢量化-使用说明.md`
- `docs/qa/p18/w6b/`：报告、JSON、截图、SVG、日志。

## 复现

所有操作在本工作区；TEMP/TMP/TMPDIR 指向 `work/build-cache/p18-w6b`。QA仅1680–1689；UI脚本1681。

~~~powershell
$taskTmp = Join-Path (Get-Location) 'work/build-cache/p18-w6b'
New-Item -ItemType Directory -Force $taskTmp | Out-Null
$env:TEMP = $taskTmp; $env:TMP = $taskTmp; $env:TMPDIR = $taskTmp
$env:MOMO_QA_CACHE = $taskTmp; $env:MOMO_QA_OUT = $taskTmp; $env:MOMO_QA_EVIDENCE = $taskTmp
$env:MOMO_QA_PORT = '1680'; $env:MOMO_QA_PORT_END = '1689'; $env:MOMO_QA_JOBS = '10'
$env:P13_CONTINUOUS_REF = '78e40399db54ad66af686c8937d4b1c4a3ee4bee'
node scripts/qa/p18-w6b-quality.mjs matrix before
node scripts/qa/p18-w6b-quality.mjs diagnose before arch auto
node scripts/qa/p18-w6b-quality.mjs diagnose before newyear auto
node scripts/qa/p18-w6b-quality.mjs matrix after
node scripts/qa/p18-w6b-quality.mjs diagnose after arch auto
node scripts/qa/p18-w6b-quality.mjs compare-matrix after
node scripts/qa/p18-w6b-quality.mjs plates before arch auto
node scripts/qa/p18-w6b-quality.mjs plates after arch auto
node scripts/qa/p18-w6b-quality.mjs regression after autumn
node scripts/qa/p18-w6b-quality.mjs regression after '画板 1'
node scripts/qa/p18-w6b-quality.mjs regression after '画板 2'
node scripts/qa/p18-w6b-quality.mjs regression after sofa
node scripts/qa/p18-w6b-quality.mjs regression after palette
node scripts/test-vector-structured-small-detail.mjs
node scripts/qa/p18-w6b-ui.mjs
node scripts/qa/p18-w6b-ui.mjs --contract-only
node node_modules/typescript/bin/tsc --noEmit
# --bundle-check 的调度参数固定为10路，以符合本任务10个端口的范围。
# MOMO_QA_JOBS=10; MOMO_QA_PORT=1680; MOMO_QA_PORT_END=1689
node scripts/run-p13-integ.mjs --bundle-check
~~~

阶段缓存可用 `MOMO_QA_SHARD_COUNT=34`、`MOMO_QA_SHARD_INDEX=0..33` 各自独立G盘缓存全速运行；各脚本的MOMO_QA_EVIDENCE/MOMO_QA_OUT均指向本任务目录。

## 临时目录交接

本次递归清理命令在创建进程前被执行策略拒绝，工具仅返回 blocked by policy。未尝试改用其他工具或命令绕过。work/build-cache/p18-w6b 仍保留约149.92 MiB，供 Claude 后续清理；源码、夹具和约15 MB的自包含交接证据均保留。详见 cleanup.json。
