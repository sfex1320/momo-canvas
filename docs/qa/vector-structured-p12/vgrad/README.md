# P12-T4b 渐变续跑第三轮

固定基线：`a6164d37cc15222904dce216401e941adec8d150`。QA 1434，新临时目录与缓存 `work/build-cache/p12-vgrad`；已有公共测试缓存也在本工作区 G 盘。直接续修现有代码，未回退、提交、推送、调用其他 Agent、请求模型或启动 MOMO。

## 真实样本

左为407×709原像素裁剪，右为本轮SVG实际渲染。

![原图与重建对比](comparison.png)

|方案|对象|锚点|渐变|渐变占比|RGB MAE|RMSE|耗时|
|---|---:|---:|---:|---:|---:|---:|---:|
|原基线自动色|193|7174|0|0|10.7628|23.9235|8.09s|
|改前自动渐变叠放|189|6203|0|0|10.5174|22.7951|10.51s|
|上轮严重回退（历史）|95|4759|4|54.15%|20.3928|52.3528|217.92s|
|本轮修复|142|6170|2|46.47%|10.6002|23.9539|15.64s|

对象比改前少24.9%；锚点只少33（0.53%），**锚点明显下降的收益仍有限**。MAE低于10.76，但比改前未识别渐变的10.5174高0.083，RMSE也未优于改前。实际指标、局部检查和未放宽的硬门槛在[results.json](results.json)、[实图脚本](../../../../scripts/test-vector-structured-gradient-real.mjs)、[日志](real-r3-optimized.log)。

## 内容消失的根因

测试包插桩确认：旧代码第一次叠放处理465个对象后仍保留文字；输出时第二次叠放又删47个深色对象。它把标题、枝干当作同色外边框孔中的冗余岛，却忽略中间已经填孔的渐变底。同色轮廓后续按evenodd重组，单改最终排序或延后删除仍会把保留的文字变成孔。

修复保留墨迹 `silhouette` 的原复合轮廓，禁止在混合渐变场中反向吞同色文字。`drawing.ts` 在扩展白名单之外只改一行：向已有 `SvgPaint.role` 传入 `g.role`，使拟合前和输出阶段遵守同一角色规则；没有修改部件识别。

另一根因是稳健拟合的最小色域跨度曾降至ΔE=1，连截图近纯色黑条、外侧白纸也变成渐变，扰乱 `state.black` 墨迹分类并多做几何。`minCurveSpan` 恢复为与原线性拟合一致的10，排除微小噪声“渐变”。

新增PNG回归在旧代码实测失败（文字深色保留率0），修复后通过。实图分别检查标题 `[44,210,142,86]`、`[49,291,297,96]` 和枝干 `[25,400,230,280]`：RGB各通道小于 `DARK_CHANNEL_MAX=100` 为深色，相对原图覆盖率至少 `DARK_INK_RETENTION_MIN=0.9`，局部RGB MAE不超过基线 `LOCAL_MAE_BASELINE_MAX=1.2` 倍。三框实际MAE为6.8177／7.0502／13.4875，基线为6.6110／6.8892／13.3712，均通过。“日”字保留一个独立墨迹对象，内腔零独立底色对象。

## 算法与阈值

延续已有边缘分区、稳健剥离、多段RGB色标与手动补救。保边十字去噪后形成局部连通区；整区拟合失败时，用RGB帽函数及IRLS生成九段stops，剥离低残差主块，再有限次处理剩余像素。最终按原主色连通块决定归属，避免量化色带切成大量残余岛。

|命名常量|值|含义|
|---|---:|---|
|`edgeDelta / denoiseDelta`|5 / 9|邻接连通与保边去噪ΔE|
|`minArea / minShare`|64 / 1%|候选面积下限，取两者较大值|
|`maxSamples / maxRegions / peelRounds`|2048 / 24 / 3|采样、区域数、每区剥离轮数上限|
|`stopCount / irlsRounds / radialSteps`|9 / 5 / 5|色标、稳健回归与径向搜索轮数|
|`matchDelta / maxResidual`|4.5 / 3.2|严格内点ΔE、内点RMS上限|
|`ownershipDelta / smallFragmentArea`|9 / 64|宽松归属ΔE、小碎块面积；仍需邻接和残差支持|
|`componentShare / morphNeighbors`|80% / 6|原连通块投票比例、单次多数清理|
|`minSpan / minCurveSpan`|10 / 10|真实色域跨度下限|
|`predictionBins`|4096|RGB插值场的Lab缓存分段数，表内再次插值|

`opaqueSource:true` 仅在**整张原图全部Alpha等于255**时产生，才允许无条件填满渐变底孔；透明图不标记，继续按覆盖证据处理，真实透明孔及独立蓝色内区保留。校验器严格检查可选字段，旧稿缺字段仍可读。两个渐变必须逐点比较预测色，不能因平均色相同删除反向渐变；测试同时检查PNG内区反向颜色变化。

预览与生产共用 `prepareColorPalette`：同样options→主色→自动渐变→人工合并。渐变按稳定ID引用，允许与纯色代表hex相同，列表和目标均显示渐变。框选默认纯色，可选渐变；残差过大保持纯色并提示。模式沿已有校对链序列化、删除恢复、草稿回放；旧记录缺字段等于纯色。

## 性能

历史217.92s未在本轮独立运行复现：首次未修内容问题时实际为 **18.80s**，其中主色7.10s、几何8.14s、笔触1.91s、输出1.12s，不能把历史全部耗时归因于算法。

仍定位并消除了重复工作：轮廓包围框、包含关系和面积缓存；不透明渐变跳过不会使用的覆盖图；每个渐变一次生成4097项Lab表，替代逐像素hex解析与RGB→Lab幂运算；弱色域候选不再生成多余几何。本轮 **15.64s**，为改前10.51s的1.49倍，低于固定上限 **31.5319824s**。这不是对历史218s的单变量加速声明。

16MP检测实测 **19.98s**，低于原有60s门槛；真实Worker另用4096×4096输入在主色阶段取消，收到 `AbortError`。扫描为像素数乘固定轮数，有界拟合最多2048样本。

## 验证与边界

- 核心19项、颜色合并16项、基础单元36项通过；低色差连通花草、非线性渐变、透明孔、蓝色内区、24／32／40px“日／回”、反向渐变与PNG文字内容回归保持。
- 固定a6164d37对照包：缺省、显式关闭、关闭渐变的叠放、旧框选记录逐字节比较SVG，并比较计划与指标。发现旧续跑覆盖图优化改变关闭渐变的叠放，已限制为有渐变时才启用，回归通过（`off-stacked-parity.log`）。
- 实际React／Runner／Worker：固定八色、色板与管线一致、渐变目标、手动渐变、删除恢复、草稿回放、预览／移动／调节、三主题、16MP取消通过。
- 颜色合并runtime通过：实图142对象／6170锚点，经用户校对合并后116对象／3906锚点。该主动改色结果不充当自动重建达标证据。
- tsc与build均退出0，最终见 `checks.json` 与 `build-results.json`。
- parity脚本因缺少 `转矢量测试/画板 1.png` 退出1；固定基线脚本同样退出1且错误一致，记为既有夹具缺失，**不是通过**。

视觉局限：原自动三色量化仍会丢花草细纹、绿色和明暗层次，截图外侧纸张存在色差。达成本任务数值门槛不代表逐像素复刻，也不代表锚点大幅下降。没有扩大颜色数、改模型或放宽验收；未做原生桌面或Photoshop验收。

## 本轮文件与复现

直接修改的源文件：`gradientRegions.ts`、`svgObjects.ts`、`drawing.ts`。测试修改：`test-vector-structured-gradient.mjs`、`test-vector-structured-gradient-runtime.mjs`、`test-vector-color-merge.mjs`、`test-vector-color-merge-runtime.mjs`、`vector-structured-gradient-utils.mjs`，新增 `test-vector-structured-gradient-real.mjs`；本目录更新README、对比图、SVG、指标、日志和检查清单。前轮的 `colorMerge.ts`、`gradientPaint.ts`、`corrections.ts`、`types.ts`、`pipeline.ts`、`structuredCandidate.ts`、`VectorStructuredControls.tsx` 共享色板及手动渐变改动均保留。未触碰被其他任务占用的部件识别文件。

按任务要求运行六个原有脚本，另运行实图脚本、tsc和build；每条命令及退出码在 `checks.json`。独立实图验收入口：`node scripts/test-vector-structured-gradient-real.mjs`（旧 `evaluate.mjs` 已转接同一入口）。先设置本工作区G盘TEMP/TMP/TMPDIR及MOMO_QA_PORT=1434，沿用指定MOMO_QA_NODE_MODULES。未新增依赖。

