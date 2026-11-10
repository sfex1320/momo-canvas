# P18-W6a：叠放共边压缩（待 Claude 接受）

基线树 **78e40399db54ad66af686c8937d4b1c4a3ee4bee**，包含已合入的 W5。未以 HEAD 9410a9e 作为本任务基线。**目标部分达到，不标全通过。** 未提交、未推送、未改 Rust、未请求收费模型、未调用其他 Agent，也未启动或重启 MOMO。

## 实现

- 新增 `sharedBoundaries.ts`：同部件按实际叠放顺序，把下层仅延伸到“自身包络 ∩ 已知上层覆盖”的隐藏区域；用实际 SVG 对象/锚点预算筛掉无收益候选。孔洞按各对象的奇偶/非零规则解释；同形异色环不混淆身份，连续场的混合角色复合对象仅使用唯一可追溯的环。
- `optimize.ts` 在原碎块/邻接/近邻/连续场之后接入。原守门有退回的部件，在稳定结果上再尝试一次；此时同时核对原稿与已稳定稿的逐对象/可见块守门、Alpha、原 MAE 门。失败只撤回共边步骤。大轮廓补拟合有确定性次数限制，最简三角/四边形不反复拟合；没有新增图像名、固定部件或坐标特判。
- `pipeline.ts`、`stageCache.ts`、`sourceComparison.ts` 与所有既有质量阈值不改。挖空和优化前不走共边步骤。原 W5 串并行接口不改。
- 状态直接进入现有“绘制说明 → 层序、补全与不确定项”的灰色小字，记录实际压缩或守门退回。使用说明同步；三主题、640px、优化前后切换和八份 SVG 审计见 [UI 结果](ui/ui-results.json)。没有挪控件。

## 四夹具实测

原图 / BASE_TREE / 当前 SVG 的[交互对比页](index.html)，每图有两处真实变动或强边缘的 4× 放大；原尺寸 SVG 在 `compare/`。两版均使用同样的容差 1、自动渐变、叠放、CPU；画板 2 用复制的既有语义掩码与自动主色，其余用自动主色几何路线。

| 夹具 | 对象 | 锚点 | RGB MAE（原图） | 两版可见块核心 / 上限 |
|---|---:|---:|---:|---:|
| 秋日 | 37 → 37 | 2174 → 2168 | 10.1446 → 10.1484 | 0 / 16.00 |
| 启航 | 8 → 8 | 121 → 120 | 4.6749 → 4.6719 | 0 / 121.65 |
| 金色气球 | 465 → 464 | 11830 → 11603 | 2.9662 → 2.9682 | 0 / 104.45 |
| 画板 2 | 122 → 122 | 2763 → 2331 | 2.4357 → 2.5929 | 0 / 16.00 |

**预算变化列表为空。** 四图对象数并未都下降，秋日也没有回到 P16 前约 2018 锚点的目标。保留这项差距，不放宽或伪造断言；需 Claude 看图后决定是否接受和收紧预算。

| 夹具 | 总秒数（基线 → 当前） | 优化秒数（基线 → 当前） |
|---|---:|---:|
| 秋日 | 30.20 → 27.32 | 8.98 → 9.59 |
| 启航 | 39.45 → 37.63 | 7.59 → 9.38 |
| 金色气球 | 128.67 → 122.25 | 80.75 → 84.32 |
| 画板 2 | 69.87 → 36.40 | 9.62 → 9.74 |

上表是并行 QA 中的实际测量，不能据此宣称独立运行提速。另按原 `test-vector-structure-optimize-real.mjs` 的完整同序流程做 BASE_TREE 与当前对照，见 [基线](reports/performance-baseline.json)、[当前](reports/performance-current.json)：基线退出 0；最终当前启航优化占比 31.76%、秋日 30.76%，均未通过 ≤30% 门；其余内容/文字/孔洞/冷暖回放/SVG 审计门通过，**未修改时间门**。本轮压缩有额外开销，不能标性能全达标。

## 验证与剩余限制

- 新增 7 用例：共享交界简化、同色底层合并、透明孔、缓存热冷与往返、避免重复上层外缘、别处退回不连带撤销、稳定稿后压缩、后处理栅格尺寸合同（部分用例同时覆盖两项）。最终通过。
- 优化关闭固定 SHA/旧挖空、热循环 parity、正式打包 Worker 串并行、原结构优化及退回/可见块、相关渐变单元检查通过。真实三图 × 关闭/自动渐变的 `svg/plan/parts/metrics` 与任务基线逐字节一致，见 [cutout-parity.json](cutout-parity.json)。阶段实测的叠放 16 组合均通过原 P13 核心门；最后收紧补拟合次数与复合对象追溯后，复验四图对比、新单元、实际性能测试中的保真项与八份 SVG 审计，未重复完整 16 组合。未改通道差 48、腐蚀、max(16,面积×0.002%)。
- 完整缓存矩阵 34 项中 33 项逐字节相同；唯一拒绝为画板 2 六色 `part-shoelace-2-lace-7 无填充轮廓`，冷热同样拒绝，不算通过。最终重点复验容差/结构优化切换与 A→B→A；缓存性能和十次重建内存稳定检查通过。初次性能基准曾被源码 HMR 中断，已冻结源码后重跑，未将中断算通过。
- 连续渐变实图 20 项，16 项通过，拱形 auto/2/4/8 的 buildings/falseEdges 仍失败，均与既有策略登记一致；未改策略，原脚本仍退出 1。
- 原三图 parity 缺 `docs/qa/svg-structure-20261103/semantic-baseline.json`；旧 SVG 结构用例缺 `duck-192-cpu-before.png`；旧 SVG 审计目录没有预期的 11 份历史 SVG。原脚本退出 1，不生成新指纹冒充旧证据。补充的本任务树对照和八份当前 SVG 审计不替代这些旧指纹门。
- 真实显卡、原生桌面、Illustrator 导入和主仓合并后的整套回归未做。浏览器性能基准中即使参数请求 GPU，实际为 SwiftShader 后回 CPU；不计真卡验证。仅运行相关脚本与静态预检，未跑整套业务回归。

## 改动文件

- `src/core/vectorRebuild/structured/optimize.ts`
- `src/core/vectorRebuild/structured/sharedBoundaries.ts`
- `src/core/vectorRebuild/structured/README.md`
- `scripts/p18-w6a-utils.mjs`
- `scripts/p18-w6a-compare.mjs`
- `scripts/p18-w6a-artifacts.mjs`
- `scripts/test-vector-stacked-boundaries.mjs`
- `scripts/test-vector-stacked-boundaries-parity.mjs`
- `scripts/test-vector-stacked-boundaries-ui.mjs`
- `scripts/test-vector-structured-parallel-chrome.mjs`
- `docs/使用说明/MOMO智能矢量化-使用说明.md`

`test-vector-structured-parallel-chrome.mjs` 仅补充读取 `MOMO_QA_PORT`，以便固定在本任务 1690–1699；实际使用 G 盘正式构建产物。所有其他允许范围外文件不由本任务修改。指令文件未改。

## 逐项退出码

完整相关脚本为 early-related（29 项）；其后对最终受影响核心做 final-core 复验，跨阶段纯函数/未变路径的既有结果保留。补充验证单列，失败和环境阻塞不改写为通过。

| 检查 | 阶段 | 退出码 | 证据 |
|---|---|---:|---|
| test-vector-structured-unit.mjs | early-related | 0 | [日志](logs/early-related-test-vector-structured-unit.mjs.log) |
| test-vector-structure-optimize.mjs | early-related | 0 | [日志](logs/early-related-test-vector-structure-optimize.mjs.log) |
| test-vector-stacked-boundaries.mjs | early-related | 0 | [日志](logs/early-related-test-vector-stacked-boundaries.mjs.log) |
| test-vector-structure-optimize-fallback.mjs | early-related | 0 | [日志](logs/early-related-test-vector-structure-optimize-fallback.mjs.log) |
| test-vector-optimize-visible-blocks.mjs | early-related | 0 | [日志](logs/early-related-test-vector-optimize-visible-blocks.mjs.log) |
| test-vector-structure-optimize-off-baseline.mjs | early-related | 0 | [日志](logs/early-related-test-vector-structure-optimize-off-baseline.mjs.log) |
| test-vector-structured-hotloops-parity.mjs | early-related | 0 | [日志](logs/early-related-test-vector-structured-hotloops-parity.mjs.log) |
| test-vector-structured-parity.mjs | early-related | 1 | [日志](logs/early-related-test-vector-structured-parity.mjs.log) |
| test-vector-structured-client.mjs | early-related | 0 | [日志](logs/early-related-test-vector-structured-client.mjs.log) |
| test-vector-structured-checkpoint.mjs | early-related | 0 | [日志](logs/early-related-test-vector-structured-checkpoint.mjs.log) |
| test-vector-stacked-source.mjs | early-related | 0 | [日志](logs/early-related-test-vector-stacked-source.mjs.log) |
| test-vector-structured-parallel-fit.mjs | early-related | 0 | [日志](logs/early-related-test-vector-structured-parallel-fit.mjs.log) |
| test-vector-structured-parallel-optimize.mjs | early-related | 0 | [日志](logs/early-related-test-vector-structured-parallel-optimize.mjs.log) |
| test-vector-structured-gradient.mjs | early-related | 0 | [日志](logs/early-related-test-vector-structured-gradient.mjs.log) |
| test-vector-structured-gradient-runtime.mjs | early-related | 0 | [日志](logs/early-related-test-vector-structured-gradient-runtime.mjs.log) |
| test-vector-svg-structure.mjs | early-related | 1 | [日志](logs/early-related-test-vector-svg-structure.mjs.log) |
| test-vector-svg-audit.mjs | early-related | 1 | [日志](logs/early-related-test-vector-svg-audit.mjs.log) |
| test-vector-svg-master-import.mjs | early-related | 0 | [日志](logs/early-related-test-vector-svg-master-import.mjs.log) |
| test-vector-continuous-gradient.mjs | early-related | 0 | [日志](logs/early-related-test-vector-continuous-gradient.mjs.log) |
| test-vector-structured-simplify.mjs | early-related | 0 | [日志](logs/early-related-test-vector-structured-simplify.mjs.log) |
| test-vector-structured-stage-cache-limit.mjs | early-related | 0 | [日志](logs/early-related-test-vector-structured-stage-cache-limit.mjs.log) |
| test-vector-structure-optimize-fallback-ui.mjs | early-related | 0 | [日志](logs/early-related-test-vector-structure-optimize-fallback-ui.mjs.log) |
| test-vector-structured-optimize-timing-ui.mjs | early-related | 0 | [日志](logs/early-related-test-vector-structured-optimize-timing-ui.mjs.log) |
| test-vector-stacked-source-ui.mjs | early-related | 0 | [日志](logs/early-related-test-vector-stacked-source-ui.mjs.log) |
| test-vector-structure-optimize-alpha-real.mjs | early-related | 0 | [日志](logs/early-related-test-vector-structure-optimize-alpha-real.mjs.log) |
| test-vector-structured-refit.mjs | early-related | 0 | [日志](logs/early-related-test-vector-structured-refit.mjs.log) |
| test-vector-continuous-gradient-real.mjs | early-related | 1 | [日志](logs/early-related-test-vector-continuous-gradient-real.mjs.log) |
| test-vector-optimize-visual-scan.mjs | early-related | 0 | [日志](logs/early-related-test-vector-optimize-visual-scan.mjs.log) |
| test-vector-structured-stage-cache.mjs | early-related | 1 | [日志](logs/early-related-test-vector-structured-stage-cache.mjs.log) |
| test-vector-structure-optimize.mjs | final-core | 0 | [日志](logs/final-core-test-vector-structure-optimize.mjs.log) |
| test-vector-structure-optimize-fallback.mjs | final-core | 0 | [日志](logs/final-core-test-vector-structure-optimize-fallback.mjs.log) |
| test-vector-stacked-boundaries.mjs | final-core | 0 | [日志](logs/final-core-test-vector-stacked-boundaries.mjs.log) |
| test-vector-optimize-visible-blocks.mjs | final-core | 0 | [日志](logs/final-core-test-vector-optimize-visible-blocks.mjs.log) |
| test-vector-structure-optimize-off-baseline.mjs | final-core | 0 | [日志](logs/final-core-test-vector-structure-optimize-off-baseline.mjs.log) |
| test-vector-structured-hotloops-parity.mjs | final-core | 0 | [日志](logs/final-core-test-vector-structured-hotloops-parity.mjs.log) |
| test-vector-structured-stage-cache.mjs（单元） | final-core | 0 | [日志](logs/final-core-test-vector-structured-stage-cache.mjs.log) |
| test-vector-stacked-source.mjs | final-core | 0 | [日志](logs/final-core-test-vector-stacked-source.mjs.log) |
| test-vector-continuous-gradient.mjs | final-core | 0 | [日志](logs/final-core-test-vector-continuous-gradient.mjs.log) |
| test-vector-structured-gradient.mjs | final-core | 0 | [日志](logs/final-core-test-vector-structured-gradient.mjs.log) |
| tsc | supplemental | 0 | [日志](logs/tsc.log) |
| build | supplemental | 0 | [日志](logs/build.log) |
| bundle-check | supplemental | 0 | [日志](logs/bundle-check.log) |
| new-unit | supplemental | 0 | [日志](logs/new-unit.log) |
| cutout-parity | supplemental | 0 | [日志](logs/cutout-parity.log) |
| new-ui | supplemental | 0 | [日志](logs/new-ui.log) |
| compiled-worker | supplemental | 0 | [日志](logs/compiled-worker.log) |
| optimize-ui | supplemental | 0 | [日志](logs/optimize-ui.log) |
| cache-bench | supplemental | 0 | [日志](logs/cache-bench.log) |
| cache-baseline | supplemental | 0 | [日志](logs/cache-baseline.log) |
| visual-stacked-auto | supplemental | 0 | [日志](logs/visual-stacked-auto.log) |
| visual-stacked-default | supplemental | 0 | [日志](logs/visual-stacked-default.log) |
| cache-tolerance | supplemental | 0 | [日志](logs/cache-tolerance.log) |
| cache-optimization | supplemental | 0 | [日志](logs/cache-optimization.log) |
| real-optimization | supplemental | 1 | [日志](logs/real-optimization.log) |
| baseline-real-optimization | supplemental | 0 | [日志](logs/baseline-real-optimization.log) |

`--bundle-check` 只代表打包预检通过；无法静态覆盖与部分覆盖项见 [报告](reports/bundle-check.json)。

## 复跑

在本工作区设置 `TEMP/TMP/TMPDIR=MOMO_QA_CACHE=G:/Project/momo-wt/p18-w6a/work/build-cache/p18-w6a`、`MOMO_QA_EVIDENCE=G:/Project/momo-wt/p18-w6a/docs/qa/p18/w6a`。依次运行：

`node --max-old-space-size=16384 scripts/p18-w6a-compare.mjs --baseline`

`node --max-old-space-size=16384 scripts/p18-w6a-compare.mjs`

`node scripts/p18-w6a-artifacts.mjs`

`node scripts/test-vector-stacked-boundaries.mjs`

`node scripts/test-vector-stacked-boundaries-parity.mjs`

设置 `MOMO_QA_PORT=1698` 后运行 `node scripts/test-vector-stacked-boundaries-ui.mjs`。预检因只有十个可用 QA 端口，使用 `MOMO_QA_JOBS=10`、`MOMO_QA_BROWSER_JOBS=6`，仍为 full 档，不扩展端口。

Claude 需：看图接受/退回及决定预算；补齐历史指纹后复跑上述 3 项；主仓做整套合并回归与真 GPU 验证；复核未达的对象数与耗时目标。当前仅供审查，未提交。

## 缓存清理

证据归档后尝试按 AGENTS.md 清理本任务自建的编译与测试中间目录，并保留四图结果供审查。自动审批在启动命令前拒绝执行，返回 `blocked by policy`；未改用其他工具或命令绕过。实际删除 0、释放 0，任务缓存仍保留，详见 [cleanup.json](reports/cleanup.json)。未触碰夹具或 node_modules。
