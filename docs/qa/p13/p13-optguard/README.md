# P13-W21 结构优化遮挡修复

基线树：b33b6081d35537b87e33ebb6b22f2f30071edf17。本轮由 Codex 本人实施，不使用子代理或外部服务，不提交、不推送。

## 计划与验收记录

- [x] 先加可见块守门回归，确认原实现漏拦遮挡；仅加门后验证真实小鸭被退回。
- [x] 逐层验证 cutout 孔洞和绘制顺序，修复分层语义不一致，保留 stacked 收益。
- [x] 扫描八张实图 × 两种分层 × 缺省/自动渐变，保留数字、耗时与关键对比图。
- [x] P2c 基线显式关闭优化，另验优化后鞋带根数；修复冷缓存等待与驱动时限、计时敏感重试记录。
- [x] 用户指定回归、关闭优化逐字节检查、类型检查与构建，记录真实退出码。

## 根因与改法

1. absorbFragments 固定按 stacked 取得孔洞清单。叠放解释已填平的黄底孔洞在原 cutout 几何中仍存在，却被当作与底色相同的冗余小对象吸收。
2. mergeAdjacentObjects、mergeNearbyObjects 与 normalizeProximityWinding 继续借用 stacked 的环归属，近邻复合在 cutout 渲染中产生可见缺块。
3. exposeNearbyParts 按 stacked 的面积顺序拆成独立部件，把黑色外轮廓移到黄色底形下面，同时留下不再适用的去孔结果。旧守门、MAE 与锚点统计都在此步骤之前，实际坏 SVG 没有接受检查。W18 的局部退回机制未建立最终绘制合同，并非单独的根因。

吸收还存在外环/孔洞不原子的问题：只删去已被同色承托覆盖的复合外环，会留下孤立孔洞并将它们解释成新填色对象。修复后，挖空复合环整体保护；孔洞中的同色独立墨迹（眼睛、嘴等）也不再由近邻距离链串成一组。轮廓外的普通近邻仍可优化，有合成回归单独证明。

修复：优化全过程传递实际 layering（缺省 cutout）；挖空保留本部件的孔洞合同与部件身份，近邻组合仍可减少对象，独立环仍可减锚；叠放沿用原解释。展示拆分先完成，再用最终 SVG 的现有全尺寸 pixels 运行逐对象与新门，指标也以此结果计数。

诊断各阶段见 [root-stages.json](root-stages.json)。小鸭诊断链中可见核心差异：重新拟合0、吸收0、邻接0、近邻226、展示拆分670；该诊断链不含完整简化步骤，完整旧实现为668。

最终指标复算进一步确认：旧小鸭报告MAE2.645、497锚点，实际最终SVG却为MAE8.767、470锚点。旧报告与守门都在展示拆分前取值，因此这次既有最终绘制漏检，也有面积平均的固有限制；不能仅将旧小鸭的0.27报告增量解释为面积摊薄。见 [mae-independent-evidence.json](mae-independent-evidence.json)。本轮将渲染、守门和指标统一到最终稿。

最终大图扫描又暴露一次收益回归：金色气球旧版真实13257锚点，新门初版因同时定位尚待修复的全图坏像素，多退回1条路径（410→411），实际增为13521。未放宽13257要求；改为先处理逐对象明确失败，再在复渲染上检查核心，任何一轮有拒绝集合都必须继续复查，最终仍超门限则整稿回退。新增回归验证已定位对象先退回、剩余核心随后仍被拒绝。

## 新可见块守门

常量均进入 STRUCTURE_OPTIMIZE_LIMITS：RGBA 任一通道差严格大于48；方形腐蚀半径 max(2, ceil(本轮像素容差)+1)；核心像素超过 max(16, 宽×高×0.00002) 即失败。Alpha 同时参与，不透明和透明图同用此门，不依赖白底MAE或稀疏内部色样。

独立注入800×800点阵整块遮挡：全局MAE仅0.4198（低于原1.0增量门），新门仍测得625核心/门限16并拒绝。此项单独证明不依赖MAE。

用两遍滑动窗口在线性时间计算；不增加渲染调用。坏像素按16px网格取实际核心样本，定位原对象与覆盖者，按合并组传递闭包一起退回，复渲染复查，仍不合格最终保留整稿。归属无法定位时也不能放行。最终实测耗时见下方结果表。

## 先加门、后修因的证据

新增回归在原实现下，复合点阵被覆盖与透明白色点阵消失都失败；新增门后通过。挖空孔洞回归再现旧吸收器把3条路径删成2条，传递 cutout 后保留3条。

真实小鸭仅加门、保持错误优化逻辑时：旧坏结果核心668（门限16）→0，退回11条相关路径；最终20对象、560锚点。证据 [guard-before-root-fix.json](guard-before-root-fix.json)。最终小鸭挖空结果为16对象、297锚点、0核心像素，相对关闭优化为17对象、1468锚点；对象减少1（5.9%），锚点减少79.8%。原测试要求的外轮廓、两眼仍分别归属3个独立对象，未修改该断言。

## 测试调整说明

- parity 的 P2c/V2/V3 对照显式 structureOptimize:'off'，因其锁定逐根鞋带锚点与段。另跑开启优化的真实管线，逐图/逐鞋带组断言根数不减少。没有放宽原拟合或质量断言。
- DPI 的独立 Vite 等待改为总计120秒，每次请求5秒，其他断言保持；验收使用新的专属 Vite 缓存。
- refit 的两处硬编码临时文件路径改为已有任务 out（原脚本因 work/build-cache/tmp 不存在而提前 ENOENT，未进入长回归），不改业务断言。
- refit 在集成驱动中单独600秒。新视觉扫描自动进入叶子发现清单并由驱动自测检查，32组矩阵实测超过2000秒，驱动给3600秒（不放宽视觉断言）。
- 100ms取消用例标记计时敏感：第一次失败最多重试一次，独立保存两次实际退出码/耗时，汇总单列 timingSensitiveTests 与 passedAfterRetry，不改原断言。驱动自测真实启动小子进程验证首次成功、失败后成功、两次失败与普通用例不重试。

## 最终验证

16项检查全部退出0，无未通过项；其中新扫描覆盖32组，refit完成45组真实部件参数及缓存/回放/撤销合同，DPI为独立冷缓存36组Chrome布局检查。无真实付费请求，无MOMO启动/强杀/重启，无原生桌面或Photoshop验收；未提交、未推送。

| 检查 | 退出码 | 耗时 |
|---|---:|---:|
| tsc | 0 | 37.59s |
| build | 0 | 55.71s |
| test-p13-integ-driver.mjs | 0 | 1.8s |
| test-vector-color-merge.mjs | 0 | 2.8s |
| test-vector-continuous-gradient.mjs | 0 | 47.37s |
| test-vector-optimize-visible-blocks.mjs | 0 | 5.67s |
| test-vector-rebuild-dpi.mjs | 0 | 45.64s |
| test-vector-reference-redraw-budget.mjs | 0 | 0.62s |
| test-vector-structure-optimize-fallback.mjs | 0 | 4.97s |
| test-vector-structure-optimize-off-baseline.mjs | 0 | 5.12s |
| test-vector-structure-optimize.mjs | 0 | 3.27s |
| test-vector-structured-parity.mjs | 0 | 163.35s |
| test-vector-svg-structure.mjs | 0 | 6.36s |
| test-vector-vguard-rollback.mjs | 0 | 1.59s |
| test-vector-structured-refit.mjs | 0 | 311.98s |
| test-vector-optimize-visual-scan.mjs | 0 | 1410.52s |

原SVG结构测试完全未改，外轮廓与两眼3对象合同通过。parity关闭优化锁定原鞋带拟合，开启优化逐图、逐组鞋带根数不减少。gradient:off + layering:cutout + structureOptimize:off以及其余透明/不透明、叠放组合均与历史基线逐字节一致，见off-baseline结果。计时敏感取消本轮首次运行通过；驱动自测已用真实子进程验证[1,0]、[1,1]、[0]分支的记录与分类，汇总单列timingSensitiveTests。

完整退出码、命令、日志路径、脚本指纹及首轮发现的问题见[summary.json](summary.json)。本轮独立运行全部检查，未借用worker/CI自述。

## 实测结果与耗时

缺省渐变、挖空主场景：

| 样本 | 对象 | 锚点 | MAE | 核心/门限 | 对比图 |
|---|---:|---:|---:|---:|---|
| 金色气球 | 881→66 | 32505→4586 | 3.26→3.36 | 0/104.45 | [查看](balloon-cutout-default.png) |
| 小鸭 | 17→16 | 1468→297 | 2.38→3.17 | 0/16 | [查看](duck-cutout-default.png) |
| 画板 1 | 125→38 | 3884→1441 | 1.52→2.03 | 0/16 | [查看](board-1-cutout-default.png) |
| 画板 2 | 106→40 | 3313→1406 | 2.11→2.58 | 0/16 | [查看](board-2-cutout-default.png) |
| 画板 3 | 95→33 | 3193→1377 | 1.75→2.28 | 0/16 | [查看](board-3-cutout-default.png) |
| 启航（云形） | 238→73 | 33181→3664 | 7.53→7.58 | 0/121.65 | [查看](qihang-cutout-default.png) |
| 秋日 | 193→62 | 7174→1983 | 10.76→11.39 | 0/16 | [查看](autumn-cutout-default.png) |
| 新春 | 685→46 | 23918→4364 | 9.18→9.21 | 0/165.54 | [查看](newyear-cutout-default.png) |

叠放自动渐变的固定收益基线：金色气球 459对象/13257锚点（门限459/13257）；启航（云形） 8对象/121锚点（门限8/121）；秋日 37对象/2018锚点（门限37/2018），全部不退步。

优化未采用/无净收益的配置单列：小鸭 stacked/default；小鸭 stacked/auto；画板 1 cutout/auto；秋日 cutout/auto。这些行保留原稿，未伪称有收益。小鸭挖空对象仅减少1（5.9%），锚点减少79.8%；主体可编辑结构优先于强行合并。

新门单次额外像素计算实测：0.15–86.39ms，中位8.06ms，额外渲染调用0。此计时为全尺寸RGBA差异+腐蚀函数，按扫描更严格的半径2测量；生产按本轮容差计算半径。不是整个优化管线的端到端差值。超门限的修复复渲染沿用有界局部退回循环；各行完整渲染调用数、优化耗时、回退路径数与有效半径均存于[visual-scan.json](visual-scan.json)。

扫描一次执行真实量化/分件/拟合并保留原几何标签，再调用生产optimizeStructure核，不复用旧结果；小鸭另与完整structuredRedraw入口逐字节、逐指标、逐部件核验等价，避免重复跑前序以缩短矩阵耗时。

扫描独立保留参考探针的朴素方窗腐蚀，与产品滑窗计数逐行相等，避免由同一实现自己证明自己。全部32组还以严格半径2再验，未放宽面积、颜色差或核心阈值。图中依次为源图、关优化、开优化、差异；橙色为通道差>48，红色为腐蚀后核心。小鸭、画板3与新春均有实际对比图。

| 样本 | 分层 | 渐变 | 对象 | 锚点 | 核心/门限 | 新门 ms |
|---|---|---|---:|---:|---:|---:|
| 金色气球 | cutout | default | 881→66 | 32505→4586 | 0/104.45 | 80.86 |
| 金色气球 | cutout | auto | 915→66 | 35527→4662 | 0/104.45 | 75.15 |
| 金色气球 | stacked | default | 879→436 | 30383→12778 | 58/104.45 | 80.47 |
| 金色气球 | stacked | auto | 890→459 | 27946→13257 | 67/104.45 | 57.82 |
| 小鸭 | cutout | default | 17→16 | 1468→297 | 0/16 | 0.76 |
| 小鸭 | cutout | auto | 17→16 | 1468→297 | 0/16 | 0.27 |
| 小鸭 | stacked | default | 17→17 | 1333→1333 | 0/16 | 0.27 |
| 小鸭 | stacked | auto | 17→17 | 1333→1333 | 0/16 | 0.15 |
| 画板 1 | cutout | default | 125→38 | 3884→1441 | 0/16 | 6.4 |
| 画板 1 | cutout | auto | 317→317 | 5272→5272 | 0/16 | 3.12 |
| 画板 1 | stacked | default | 31→31 | 2036→817 | 0/16 | 7.99 |
| 画板 1 | stacked | auto | 35→21 | 2221→871 | 0/16 | 8.13 |
| 画板 2 | cutout | default | 106→40 | 3313→1406 | 0/16 | 8.19 |
| 画板 2 | cutout | auto | 106→105 | 3595→2859 | 0/16 | 7.94 |
| 画板 2 | stacked | default | 37→37 | 1876→754 | 0/16 | 7.62 |
| 画板 2 | stacked | auto | 37→37 | 1876→754 | 0/16 | 8.17 |
| 画板 3 | cutout | default | 95→33 | 3193→1377 | 0/16 | 6.76 |
| 画板 3 | cutout | auto | 253→165 | 4312→3945 | 0/16 | 7.29 |
| 画板 3 | stacked | default | 26→26 | 1815→770 | 0/16 | 8.27 |
| 画板 3 | stacked | auto | 29→22 | 2030→824 | 0/16 | 7.48 |
| 启航（云形） | cutout | default | 238→73 | 33181→3664 | 0/121.65 | 60.57 |
| 启航（云形） | cutout | auto | 23→8 | 3604→121 | 0/121.65 | 65.84 |
| 启航（云形） | stacked | default | 238→71 | 32919→3552 | 0/121.65 | 55.69 |
| 启航（云形） | stacked | auto | 23→8 | 3604→121 | 0/121.65 | 60.4 |
| 秋日 | cutout | default | 193→62 | 7174→1983 | 0/16 | 3.22 |
| 秋日 | cutout | auto | 410→410 | 6971→6971 | 0/16 | 1.46 |
| 秋日 | stacked | default | 122→50 | 3536→1374 | 0/16 | 2.2 |
| 秋日 | stacked | auto | 125→37 | 4406→2018 | 0/16 | 3.22 |
| 新春 | cutout | default | 685→46 | 23918→4364 | 0/165.54 | 84.71 |
| 新春 | cutout | auto | 419→41 | 10501→3499 | 92/165.54 | 86.39 |
| 新春 | stacked | default | 447→115 | 18924→7907 | 0/165.54 | 85.29 |
| 新春 | stacked | auto | 333→97 | 8357→2578 | 35/165.54 | 82.37 |


## 本轮改动文件

| 文件 | 改动 |
|---|---|
| src/core/vectorRebuild/structured/optimize.ts | 分层语义贯通，复合环与嵌套独立墨迹保护，最终绘制守门、核心差异门与局部闭包退回 |
| src/core/vectorRebuild/structured/render.ts | 近邻环方向归属接收实际分层 |
| src/core/vectorRebuild/structured/drawing.ts | 连续渐变在优化前不创建错误均值承托 |
| scripts/test-vector-optimize-visible-blocks.mjs | 新增遮挡、Alpha、腐蚀容差、孔洞、嵌套对象、连续场基线及孤立孔洞回归 |
| scripts/test-vector-optimize-visual-scan.mjs | 新增32组实图扫描、独立朴素腐蚀、实测收益与比较图、叠放基线；一次真实前序+生产优化核，完整入口等价断言 |
| scripts/test-vector-structured-parity.mjs | 固定几何对照显式关闭优化，另验开启优化鞋带根数 |
| scripts/test-vector-rebuild-dpi.mjs | 冷缓存120秒总等待、每次5秒请求 |
| scripts/test-vector-structured-refit.mjs | 临时产物落在任务 out |
| scripts/run-p13-integ.mjs | 新叶子自动发现、显式执行策略、计时敏感重试与汇总 |
| scripts/qa/p13-integ-policy.mjs | refit 600秒、扫描3600秒、取消测试只重试一次 |
| scripts/test-p13-integ-driver.mjs | 发现清单、时限和重试执行合同自测 |

未修改 test-vector-svg-structure.mjs 的任何内容或断言；未修改 AGENTS.md、依赖、Rust/Python 或全局配置。已有文件原换行符全部保留，初始内容逐一确认与指定基线树一致，见 [changes.json](changes.json)；本轮差异见 [changes.diff](changes.diff)。
