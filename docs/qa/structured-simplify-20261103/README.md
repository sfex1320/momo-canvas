# V3b：点数滑杆简化修正验收

最终核验通过：129档独立SVG、10组默认质量、30条既有回归记录和4组最终Worker速度均通过门禁；五组并排图人工核对通过。duck-192默认1502点、最简340点。

本次仅完成证据收尾：重跑整理与核验脚本、核对截图、更新本报告和PLAN，并重跑类型检查、前端构建及简化专项测试。未改源码或测试断言，未委派、未提交/推送、未操作已有MOMO/Vite/tauri进程。下文“算法改动”属于上一轮V3b实施，本轮仅核查。构建产物、缓存和临时文件均在G盘。

## 复现与根因

- 冻结V3的 [interiorPaint-v3.ts:23](reproduction/interiorPaint-v3.ts) 把普通底形分支预算约束在0.12–0.26px，26/33行输出全为corner折线。V3小鸭默认SVG实测2499点；相关数据与SVG保存在 [复现目录](reproduction/)。
- 冻结V3的 [geometry-v3.ts:179](../../../scripts/fixtures/structured-simplify/geometry-v3.ts) 固定一侧0.27px，滑杆只改变另一侧容差；底形、外缘和像素阶梯因此占据大量不响应点。
- 旧大图QA的totalMs沿用初次生成72319.2829ms，并未逐档测Alpha/环带；[原始字段复核](reproduction/old-slider-metrics.json)保留原文件SHA与真实字段（其他metrics字段并非全部相同，不据此伪造逐档测量）。
- 101档还捕捉到74→75档回跳，原因是新增高斯开关不连续。现为默认三点平滑上的连续增量，73–76档回归通过。

补充调用链核查：冻结V3的 [drawing.ts:171](../../../work/build-cache/structured-simplify/before-src/drawing.ts) 对 `preserveAlpha` 直接调用 `fitInteriorPaint` / `fitAlphaPaint`，没有传入当前点数容差和平滑参数，白底形及重复Alpha外缘实际固定使用默认预算。普通RDP分支预算通常为0.12–0.26px；隐藏承托可有更大的 `maxTolerance`，但仍受0.27px单侧检查约束，不能笼统说所有承托预算都封顶0.26px。

冻结V3的 [geometry-v3.ts:169](../../../scripts/fixtures/structured-simplify/geometry-v3.ts) 预平滑及 [geometry-v3.ts:173](../../../scripts/fixtures/structured-simplify/geometry-v3.ts) 角点检测只受独立smoothing参数影响，没有随点数滑杆的tolerance联动；[geometry-v3.ts:179](../../../scripts/fixtures/structured-simplify/geometry-v3.ts) 把受限侧固定为0.27px。这些约束叠加，使像素阶梯需要大量固定锚点。

复现口径须区分：`duck-192-v3-measured.json` 的候选内部锚点与导出SVG命令终点不同；本报告硬目标统一使用导出SVG口径（含显式重复闭合终点）。旧大图 `metrics` 并非全部相同，复核记录显示有5种对象，只有初次 `totalMs` 唯一值为72319.2829ms；旧数据缺少逐档Alpha/环带实测，不能替代本次129档证据。

## 行为与改动

简端级别按clamp((t−1)/2)²渐进释放预算，平滑强度、受限侧预算与角点阈值同源变化；默认受限侧0.27px。白底形/Alpha外缘用嵌套结点、共用三次最小二乘、共享切线及短手柄信赖域；简端同时放宽结点和手柄。可见轮廓保留32点有界DP及64点边，简端补固定128点边，没有回退全候选无界DP。

移除重复内部白填色，将彩色承托放在重复白外缘之后；白色仍由已有底形显露，黑色眼部/高光孔保持独立。并行分片显式传递完整部件的白底形上下文，输出不持久化内部标志。距离查询按原访问次序复用单元候选，端点与粗细采样去重；9132个查询逐值等于V3，既有DP逐字段一致。

|上一轮实施文件|行为变化（对应PLAN“当前代码要点”）|
|---|---|
|[src/core/vectorRebuild/structured/simplification.ts:3](../../../src/core/vectorRebuild/structured/simplification.ts)|新增统一简化级别；容差、单侧预算、预平滑、角点阈值随点数联动，并按轮廓尺寸限幅。|
|[src/core/vectorRebuild/structured/geometry.ts:78](../../../src/core/vectorRebuild/structured/geometry.ts)|三点平滑上连续增加高斯；底形嵌套结点、共享切线与三次曲线；保留32点DP及64点边、简端128点边；距离候选/端点缓存及采样去重。|
|[src/core/vectorRebuild/structured/interiorPaint.ts:6](../../../src/core/vectorRebuild/structured/interiorPaint.ts)|底形、隐藏承托、Alpha外缘改走共用曲线拟合器；默认短手柄保护Alpha，简端结点和手柄预算同步放宽。|
|[src/core/vectorRebuild/structured/drawing.ts:111](../../../src/core/vectorRebuild/structured/drawing.ts)|移除由白底形承担的重复内部白填色，彩色承托后移；拟合入口传入当前滑杆参数；普通轮廓连续平滑和默认墨迹偏置校准。|
|[src/core/vectorRebuild/structured/types.ts:51](../../../src/core/vectorRebuild/structured/types.ts)|补充受限侧、平滑、轮廓预算等拟合参数及hasAlphaBase内部上下文类型。|
|[src/core/vectorRebuild/structured/parallelFit.ts:52](../../../src/core/vectorRebuild/structured/parallelFit.ts)|分片显式携带完整部件hasAlphaBase，串/并行默认及简端逐字段一致；结果不持久化此内部字段。|
|[src/core/vectorRebuild/structured/refit.ts:89](../../../src/core/vectorRebuild/structured/refit.ts)|单侧回写守卫读取实际拟合预算，保持原候选逐字节重建核验与拒绝覆盖机制。|
|[src/modules/canvas/VectorStructuredAdjustment.tsx:75](../../../src/modules/canvas/VectorStructuredAdjustment.tsx)|InfoTip说明点数与底形/承托曲线联动、默认0.27px及简端渐进放宽；保留独立元素及孔洞。|

测试/QA改动及SHA见 [完整文件清单](changed-files.json)。未修改既有V2/V3语义baseline，parity的漏黑/多黑/MAE不升门及固定指纹原样通过。旧稿仍可读/导出；旧拟合版本重建不一致仍明确拒绝覆盖，须重新生成候选后调节。

## 点数与逐档实测

|样本|默认点数|最简点数|最简/默认|比例门|结果|
|---|---:|---:|---:|---|---|
|duck-192|1502|340|22.6365%|≤35%|通过|
|duck-2880|8167|1445|17.6932%|≤40%|通过|
|board-1|4104|1450|35.3314%|≤50%|通过|
|board-2|3521|1424|40.4431%|≤50%|通过|
|board-3|3379|1364|40.3670%|≤50%|通过|

|duck-192绝对门|实测值|要求|结果|
|---|---:|---|---|
|默认|1502|≤1515|通过|
|最简|340|≤600|通过|

|样本|0档|50档|相对50档降幅（要求≥30%）|逐档单调（最简→最细不减）|结果|
|---|---:|---:|---:|---|---|
|duck-192|340|1115|69.5067%|101档，全部单调|通过|
|duck-2880|1445|2552|43.3777%|7档，全部单调|通过|
|board-1|1450|2720|46.6912%|7档，全部单调|通过|
|board-2|1424|2478|42.5343%|7档，全部单调|通过|
|board-3|1364|2425|43.7526%|7档，全部单调|通过|

采用逐SVG命令终点的保守复核口径（含显式重复闭合终点）；JSON另列uniqueAnchors。小鸭192默认1502≤1515，最简340≤600且≤默认35%；其他比例、左半段差异与实测档位单调均达标。129档每档重新拟合全部部件、独立栅格/核心/RGB/Alpha/环带测量，并保存SVG、UUID、代码SHA与耗时；XML逐档跨元素复合路径均0，且无mask/clip/use/transform。只读分割轮廓复用，不复用拟合结果或原候选metrics。

Node逐档elapsedMs包含拟合/栅格/质量测量，不含只读分割准备；它不是浏览器并行Worker耗时。首次/调节速度另按下表同V2的Worker口径验收。

- [duck-192 原图/最简/默认/最细并排（浏览器真实SVG）](duck-192-browser-comparison.png) · [最简SVG](duck-192-0.svg) · [逐档JSON](duck-192-curve.json)
- [duck-2880 原图/最简/默认/最细并排（浏览器真实SVG）](duck-2880-browser-comparison.png) · [最简SVG](duck-2880-0.svg) · [逐档JSON](duck-2880-curve.json)
- [board-1 原图/最简/默认/最细并排（浏览器真实SVG）](board-1-browser-comparison.png) · [最简SVG](board-1-0.svg) · [逐档JSON](board-1-curve.json)
- [board-2 原图/最简/默认/最细并排（浏览器真实SVG）](board-2-browser-comparison.png) · [最简SVG](board-2-0.svg) · [逐档JSON](board-2-curve.json)
- [board-3 原图/最简/默认/最细并排（浏览器真实SVG）](board-3-browser-comparison.png) · [最简SVG](board-3-0.svg) · [逐档JSON](board-3-curve.json)

## 默认质量（CPU/隔离单掩码10组）

|样本|核心漏/多|白衬RGB MAE|黑衬RGB MAE|Alpha MAE|环带黑像素|
|---|---:|---:|---:|---:|---:|
|duck-192-cpu|0/0|2.378982|2.564173|0.902127|0|
|duck-192-mask|0/0|2.378982|2.564173|0.902127|0|
|duck-2880-cpu|0/0|0.771419|0.811873|0.668470|0|
|duck-2880-mask|0/0|0.771419|0.811873|0.668470|0|
|board-1-cpu|0/0|1.519103|1.519103|0.000000|0|
|board-1-mask|0/0|1.513281|1.513281|0.000000|0|
|board-2-cpu|0/0|2.111233|2.111233|0.000000|0|
|board-2-mask|0/0|2.111233|2.111233|0.000000|0|
|board-3-cpu|0/0|1.745807|1.745807|0.000000|0|
|board-3-mask|0/0|1.745807|1.745807|0.000000|0|

全部核心0/0、环带黑像素0、跨元素复合路径0；各组RGB/Alpha均不高于V3。原始对照见 [quality-summary-all.json](quality-summary-all.json)。单掩码为隔离的全前景掩码，不冒充真实模型部件识别。

## 最简端受控退化

|样本|环带黑/环带像素|核心漏/多|核心黑像素|漏黑占比|多黑占比|白衬RGB MAE|相对默认（≤2.5×）|结果|
|---|---:|---:|---:|---:|---:|---:|---:|---|
|duck-192|0/1083|0/0|181|0.0000%|0.0000%|3.716446|1.562200×|通过|
|duck-2880|0/141644|32/10|466463|0.0069%|0.0021%|0.825337|1.069894×|通过|
|board-1|0/13520|3/1|52614|0.0057%|0.0019%|2.337100|1.538473×|通过|
|board-2|0/13520|2/1|51161|0.0039%|0.0020%|2.909329|1.378024×|通过|
|board-3|0/13520|13/3|59323|0.0219%|0.0051%|2.708743|1.551570×|通过|

最简漏黑和多黑均分别≤核心黑像素0.5%，白衬MAE≤默认2.5倍；逐档完整值保留在JSON，未把简端说成无损。

两种核心误差占比在上表均以核心黑像素为分母，按本任务0.5%门计算；引擎原始多黑率另以核心色面为分母，原始字段未改。MAE为0–255通道单位，数值及倍数由最终JSON计算，表中只作显示舍入。129档全部环带黑像素为0、XML退出码为0、跨元素复合路径为0；XML验证禁止mask、clipPath、use、image及transform。

## 截图人工核对

本次直接打开五张 `*-comparison.png` 和五张新生成的 `*-browser-comparison.png`，核对同一画面内的原图、最简0、默认与最细100，并查看三主题×三宽度接触表。

|样本|最简档形状与边界观察|结论|
|---|---|---|
|duck-192|头顶、喙、翅膀、脚和眼部高光仍可辨；像素阶梯明显减少。黑衬上的白贴纸环带连续，未见新增黑边。|通过|
|duck-2880|头身、喙、脚及翅膀轮廓保持可辨；白环带完整，未见外溢黑边。|通过|
|board-1|文字、主体、手与鞋仍可辨；细线有所简化，未见额外黑底或黑边。|通过|
|board-2|文字与左右肢体姿态仍可辨；鞋线与小字有简化，未见额外黑底或黑边。|通过|
|board-3|“在这里”、双手、主体及鞋保持可辨；细部有受控变化，未见额外黑底或黑边。|通过|

白贴纸环带“黑像素为0”由逐档像素测量佐证，目视只判断可辨性与可见边界，不替代像素门。画板1–3源图自带不透明白背景，黑衬下仍显示白矩形属源背景，并非黑底或透明贴纸证据。三主题接触表中1024/1280/1440布局可见，未见明显溢出；对应9个布局记录scroll=client且errors为空。

## 浏览器Worker性能

|样本|V2首次秒|本轮首次秒|调节秒|最简秒|首次相对V2|
|---|---:|---:|---:|---:|---:|
|duck-2880|397.78|55.49|14.62|14.52|-86.05%|
|画板 1|11.71|10.50|1.42|1.56|-10.37%|
|画板 2|7.09|6.76|2.31|2.60|-4.59%|
|画板 3|7.62|7.89|3.20|3.50|3.55%|

CPU、无部件识别、真实嵌套Worker，最多8个轮廓线程。2880²首次≤90秒、两次调节均≤30秒；画板1–3首次均未比V2慢10%以上。最终组在本轮其他重计算结束后单独测量；机器仍有用户原有进程，不宣称整机独占。首次从提交已解码像素到Worker返回，沿用V2基准；不含原图下载/解码。调节为t=2.19/smoothing=73，最简为t=3/smoothing=50。原始数据 [v3b-verified-results.json](v3b-verified-results.json)。

测量环境：AMD Ryzen 9 3900X 12-Core Processor，24逻辑CPU，内存65449MiB，Node v24.14.0。最终记录的26个整机负载采样（UTC 2026-11-03T01:23:25.377Z 至 2026-11-03T01:25:30.537Z）范围为33.1841%–59.0995%，平均47.5066%；可用内存24182–26853MiB。该负载含被测Worker与用户原有进程，不把它解释为纯后台负载。上述速度沿用最终verified组，不采用共享重任务期间画板3超门的试验组。

## duck-192默认逐path与指纹逐条说明

|对象（类别/同类序号）|V2|V3|V3b|最简|指纹变化原因（逐条对应fingerprint-changes.json）|
|---|---:|---:|---:|---:|---|
|白色底形_白色#1|319|319|319|52|折线改为共用三次拟合/共享切线；默认短手柄保护Alpha，简端结点与手柄均简化|
|填色_黄色#1|345|345|61|32|隐藏承托曲线拟合并后移到重复白外缘之后，避免透底|
|填色_白色#1|222|661|333|56|外缘改曲线并补偿重复Alpha，内部白色不再重复拟合|
|填色_白色#2|8|7|0|0|移除重复内部白填色；可见白色由已有底形显露，独立黑色眼部及其高光孔仍保留|
|填色_白色#3|10|9|0|0|移除重复内部白填色；可见白色由已有底形显露，独立黑色眼部及其高光孔仍保留|
|填色_黄色#2|290|590|274|55|色面预算与底形覆盖匹配，简端同步平滑/单侧预算/角点|
|填色_红色#1|11|12|11|3|色面预算与底形覆盖匹配，简端同步平滑/单侧预算/角点|
|填色_红色#2|19|18|17|3|色面预算与底形覆盖匹配，简端同步平滑/单侧预算/角点|
|填色_红色#3|21|44|19|5|色面预算与底形覆盖匹配，简端同步平滑/单侧预算/角点|
|填色_红色#4|15|26|15|4|色面预算与底形覆盖匹配，简端同步平滑/单侧预算/角点|
|填色_红色#5|27|48|25|8|色面预算与底形覆盖匹配，简端同步平滑/单侧预算/角点|
|填色_红色#6|17|35|16|8|色面预算与底形覆盖匹配，简端同步平滑/单侧预算/角点|
|线条_黑色#1|123|253|279|67|保留有界DP；贴纸墨迹默认偏置校准，滑杆联动平滑/单侧预算/角点|
|线条_黑色#2|6|6|6|3|保留有界DP；贴纸墨迹默认偏置校准，滑杆联动平滑/单侧预算/角点|
|线条_黑色#3|7|7|7|3|保留有界DP；贴纸墨迹默认偏置校准，滑杆联动平滑/单侧预算/角点|
|线条_黑色#4|10|13|10|6|保留有界DP；贴纸墨迹默认偏置校准，滑杆联动平滑/单侧预算/角点|
|线条_黑色#5|11|15|14|6|保留有界DP；贴纸墨迹默认偏置校准，滑杆联动平滑/单侧预算/角点|
|线条_黑色#6|24|42|43|17|保留有界DP；贴纸墨迹默认偏置校准，滑杆联动平滑/单侧预算/角点|
|线条_黑色#7|30|49|53|12|保留有界DP；贴纸墨迹默认偏置校准，滑杆联动平滑/单侧预算/角点|
|总计|1515|2499|1502|340|19条指纹变化记录；计数相同不代表几何哈希相同。|

[CSV](path-anchor-comparison.csv) · [完整路径/计数/哈希](path-anchor-comparison.json) · [逐条指纹变化原因](fingerprint-changes.json)。默认path数从V2/V3的19减为17：删除的填色_白色#2/#3是重复内部白填色，可见白色由已有白底形承担，黑色眼部与高光孔仍保留。没有跨元素合并；不能以减少两个path声称合并了独立元素。`fingerprint-changes.json` 保存各条完整路径名、几何SHA256及原因，上表逐条解释全部19条记录；这是有意算法变化的导出几何指纹，不代表放宽原有语义baseline或parity门。

## 回归与界面

[regression.json](regression.json)逐条保存30个命令、真实退出码与耗时，全部0：类型/构建、用户指定全部vector测试、structured-adjust连跑3次、audit-flow、vector-slim、device-ui、canvas-hotkeys，另含新增简化/缓存/边界回归与test-hotkeys。最后说明文字核准后再次npx tsc --noEmit、构建和device-ui均0，见 [post-copy-checks.json](post-copy-checks.json)。



|既有回归ID（regression.json）|命令|退出码|结果|
|---|---|---:|---|
|tsc|`node node_modules/typescript/bin/tsc --noEmit`|0|通过|
|build|`node C:/Users/96311/AppData/Local/pnpm/.tools/pnpm/10.33.2_tmp_49240_0/node_modules/pnpm/bin/pnpm.cjs build`|0|通过|
|test-vector-svg-audit|`node scripts/test-vector-svg-audit.mjs`|0|通过|
|test-vector-svg-structure|`node scripts/test-vector-svg-structure.mjs`|0|通过|
|test-vector-structured-unit|`node scripts/test-vector-structured-unit.mjs`|0|通过|
|test-vector-structured-panel|`node scripts/test-vector-structured-panel.mjs`|0|通过|
|test-vector-structured-i3b|`node scripts/test-vector-structured-i3b.mjs`|0|通过|
|test-vector-structured-manual|`node scripts/test-vector-structured-manual.mjs`|0|通过|
|test-vector-structured-refit|`node scripts/test-vector-structured-refit.mjs`|0|通过|
|test-vector-structured-client|`node scripts/test-vector-structured-client.mjs`|0|通过|
|test-vector-structured-checkpoint|`node scripts/test-vector-structured-checkpoint.mjs`|0|通过|
|test-vector-structured-parallel-fit|`node scripts/test-vector-structured-parallel-fit.mjs`|0|通过|
|test-vector-structured-parallel-chrome|`node scripts/test-vector-structured-parallel-chrome.mjs`|0|通过|
|test-vector-structured-parity|`node scripts/test-vector-structured-parity.mjs`|0|通过|
|test-vector-structured-compute|`node scripts/test-vector-structured-compute.mjs`|0|通过|
|test-vector-structured-speed|`node scripts/test-vector-structured-speed.mjs`|0|通过|
|test-vector-structured-simplify|`node scripts/test-vector-structured-simplify.mjs`|0|通过|
|test-vector-alpha|`node scripts/test-vector-alpha.mjs`|0|通过|
|test-vector-rebuild-ui|`node scripts/test-vector-rebuild-ui.mjs`|0|通过|
|test-vector-rebuild-ui-actions|`node scripts/test-vector-rebuild-ui-actions.mjs`|0|通过|
|test-vector-rebuild-lifecycle|`node scripts/test-vector-rebuild-lifecycle.mjs`|0|通过|
|test-vector-rebuild-core|`node scripts/test-vector-rebuild-core.mjs`|0|通过|
|structured-adjust-1|`node scripts/qa/structured-adjust.mjs`|0|通过|
|structured-adjust-2|`node scripts/qa/structured-adjust.mjs`|0|通过|
|structured-adjust-3|`node scripts/qa/structured-adjust.mjs`|0|通过|
|vector-svg-audit-flow|`node scripts/qa/vector-svg-audit-flow.mjs`|0|通过|
|vector-slim|`node scripts/qa/vector-slim.mjs`|0|通过|
|structured-device-ui|`node scripts/qa/structured-device-ui.mjs`|0|通过|
|canvas-hotkeys|`node scripts/qa/canvas-hotkeys.mjs`|0|通过|
|test-hotkeys|`node scripts/test-hotkeys.mjs`|0|通过|

30条完整回归属于上一轮最终算法的实际执行记录，本次核验其退出码、读取对应日志，并校验最终性能快照对应当前结构化源码；本次未重跑整套30条。另独立重跑的命令见下表。

三主题×1024/1280/1440实际截图与无溢出断言通过：[界面接触表](ui-final/contact-sheet.png) · [device-ui.json](ui-final/device-ui.json)。

重跑：

```powershell
node scripts/qa/structured-simplify-regression.mjs
node scripts/qa/structured-slider-curve.mjs
node scripts/qa/structured-simplify-quality.mjs
$env:STRUCTURED_PERF_EVIDENCE='docs/qa/structured-simplify-20261103'
node scripts/qa/structured-perf.mjs v3b-verified --browser-only
node scripts/qa/structured-simplify-artifacts.mjs
node scripts/qa/structured-simplify-verify.mjs
```

## 本次收尾命令与修改范围

所有命令从G:/Project/momo智能画布执行，TEMP/TMP/TMPDIR显式设为G:/Project/momo智能画布/work/build-cache/tmp；npm缓存另设为项目work/build-cache/npm-cache。Cargo未运行，项目配置target位于G盘。

|本次实际运行|结果|证据|
|---|---|---|
|node scripts/qa/structured-simplify-artifacts.mjs|退出0；真实SVG逐path对照与五张浏览器并排截图完成|[artifacts-final.log](artifacts-final.log)|
|node scripts/qa/structured-simplify-verify.mjs|退出0；129档、10组质量、30条回归记录及全部Worker硬门通过|[verify-final.log](verify-final.log)、[verification.json](verification.json)|
|npx tsc --noEmit|退出0，类型错误0|[tsc-closeout.log](tsc-closeout.log)|
|npm run build（tsc && vite build）|退出0；保留Vite混合导入及大chunk提示|[build-closeout.log](build-closeout.log)|
|node scripts/test-vector-structured-simplify.mjs|退出0；底形曲线/单侧预算、9132次距离逐值一致、73–76档单调通过|[simplify-closeout.log](simplify-closeout.log)|

本轮手工修改README.md与PLAN.md；整理/核验脚本重生成五张*-browser-comparison.png、path-anchor-comparison.json/.csv、fingerprint-changes.json、reproduction下快照、changed-files.json和verification.json；新增本表日志。缓存中comparisons.html、comparison-cache及本次报告整理辅助脚本属于G盘中间产物；npm run build刷新G盘dist前端产物。源码、测试与QA断言未修改。changed-files.json是上一轮V3b实现的文件索引，不是本次收尾源码修改清单。

核验脚本会自动重写README为模板报告；若重跑，应保留/重新补回本次人工截图核对、逐项表、负载信息及未验证项，不能把模板生成视为人工审查完成。

## 开发试验与证据排除

|文件/目录|用途与排除原因|
|---|---|
|slider-pre-final.log、slider-pre-continuity.log、slider-192.log、slider-summary-duck-192.json|开发或局部批次；不用作五图129档最终通过证据，以合并slider-summary与五个curve.json为准。|
|quality-pre-continuity.log、regression-pre-continuity.log、其他*-pre-continuity.log|连续衔接修正前的试验/未完成批次，不作为最终通过证据。|
|v3b-after-results.json、v3b-final-results.json及worker-performance.log、worker-final.log|旧性能批次，含共享CPU负载下画板3超过10%门的结果；保留失败事实，最终速度只取v3b-verified-results.json。|
|v3b-board3-probe-results.json|只测画板3的预检，不替代最终四图整组性能门。|
|initial-tests.json、work/build-cache/structured-simplify中的profile/调参输出|开发诊断与基线，不作为最终验收通过结论。|
|reproduction目录与scripts/fixtures/structured-simplify/geometry-v3.ts|冻结旧V3复现材料，只用于根因及前后对照，不是V3b通过证据。|

## 未验证与边界

**未验证**：原生Tauri GUI、Illustrator原生打开/回开及手柄编辑、AMD GPU、Intel GPU。本轮无新增硬件GPU基准，CPU门禁不代表上述GPU通过；设备/计算/回退相关代码保留，既有隔离回归记录通过。浏览器/隔离验证不等于原生GUI验收。有界求解不承诺任意图片的全局最少锚点；本报告的单调和质量结论限定于所列101/7档真实样本。开发试验和已取消旧版本日志不作通过证据。
