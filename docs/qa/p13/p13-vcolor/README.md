# P13-W8 自动主色色相与渐变保真

工作区：`G:/Project/momo-wt/p13-vcolor`，基线：`2f6083e`。本人实施；未调用其他 Agent、模型接口或外部编码服务；未提交、推送或启动 MOMO。缓存与临时文件位于 G 盘 `work/build-cache/p13-vcolor`（既有测试工具还复用工作区内的 G 盘缓存）。

## 根因与实现

1. 旧自动颜色数只比较 3～6 色，增色后最小 ΔE 或面积加权收益不达标就停止。秋日海报 3→4 色的 Lab MSE 从 45.61 降至 17.55，但新增的是截图白色，与米色距离过近，导致整次增色提前结束；棕字与绿叶均归入 `#272727`。
2. 在共用 `prepareColorPalette` 内补充稳定连通内区的 LCh 色相证据。灰色不参与色相匹配，连续渐变的大色差场与零散抗锯齿不增色；固定颜色数、缺省旧稿与显式 `gradient:off`+`layering:cutout` 保持旧路径。
3. 旧渐变快速路径先在 Lab 回归，再固定 9 个等距 sRGB 色标；稳健路径直接拟合 RGB，但同样使用等距色标。精修方向改为比较全部样本的截断 Lab 平方残差，避免仅按内点数让更差的径向模型胜出；保留 9 色标候选，与按系统误差插入色标的候选比较，径向搜索先固定预算，获选后才细化。
4. 分区和精修分两步：保留旧固定预算分区，再只用已归属源像素精修色场；RGB MAE 至少改善 `refineMinGain=0.05` 才采用，不用精修结果重新切边界。直接让更多色标参与分区曾实测得到 196 对象、4969 锚点，违反本任务复杂度门槛，因此没有采用。
5. 最小面积原先只在剥离时核验，原子块投票后可能只剩 27 像素。现在最终归属后再次使用同一最小面积门槛，并延迟覆盖率搬迁，碎片回退时保留原始抗锯齿混色。`gradientPaint.ts` 提取共同的坐标投影、非等距色标插值，预测表不再假定色标等距，Worker 回评与 SVG 使用同一位置合同。

## 渐变误差定位（本轮重新测量）

[gradient-fit.json](gradient-fit.json) 对比固定 `2f6083e` 包与本轮包，均重新读取 407×709 秋日原图，不使用上轮测量值代替本轮结论：

| 样本 / 色场 | 改前 | 改后 |
|---|---|---|
| 窄转折合成渐变 | 径向、9 色标、MAE 3.433624 | 线性、11 色标、MAE 0.302769 |
| 秋日主背景，128707 像素 | 径向、9 色标、MAE 1.220784 | 保留原拟合、MAE 1.220784 |
| 秋日次色场，5666 像素 | 线性、9 色标、MAE 2.248383 | 径向、9 色标、MAE 1.998649 |
| 秋日碎片色场，116 像素 | 被单独保留 | 面积复核后回归原色 |

此表为色场在所属源像素上的 RGB MAE，不含 SVG 轮廓和叠放误差。主背景并非主要误差来源，未强行增加其色标；整体改善同时来自棕/绿色相恢复、次色场的模型选择与碎片归属处理。成片指标以以下完整 SVG 渲染为准。全程未修改或调用 W6 的 `optimize.ts`。

## 命名常量

`AUTO_HUE_THRESHOLDS`（`colorMerge.ts`）：自动主色上限 `maxColors=12`，近灰排除 `minChroma=14`，色相间隔 `hueDegrees=16°`，已代表色差 `representedDelta=14`，稳定内区相邻差 `flatDelta=3`，连通块 Lab 标准差上限 `maxSpread=6`，单块稳定面积 `minComponentArea=12`，累计面积 `max(minArea=64, 图像面积×minShare=0.0003)`，候选聚合 `mergeDelta=10`。保持原有渐变场数量上限 24，自动补色不会改变固定颜色数。

`GRADIENT_THRESHOLDS`（`gradientRegions.ts`）：初始 `stopCount=9`，最多 `maxStopCount=13`；误差分箱 `stopBins=64`，每箱至少 `minStopSamples=4`，系统偏差 `stopBias=1 ΔE`，色标最小间隔 `minStopGap=1/64`；正规方程弱先验 `stopPriorWeight=0.0001` 防止无样本区间退化；最终精修采用门槛 `refineMinGain=0.05`（RGB MAE）。内点、最大残差、几何边缘等原门槛不放宽。精修方向比较使用原有 `robustCutoff=6` 截断残差；最终归属面积仍为 `max(minArea=64, 图像面积×minShare=0.01)`。

## 断言变化

`test-vector-structured-gradient-real.mjs` 的 MAE 从旧脚本的 10.76 收紧到本任务的 **10.52**，对象从 `<189` 收紧到 **≤145**，锚点从 `<6203` 收紧到 **≤4476**。时间、局部 MAE、深色保留率、渐变覆盖率、日字一个墨迹对象且零内腔对象的条件保持。

日字墨迹检查原来硬编码旧错误颜色 `#272727`，恢复棕字后必然误报。现要求该位置恰有一个深棕色对象（R<100、R>1.2G、G>B），旧近黑色不再能通过该项；并未降低对象数量或内容要求。增加从 `2f6083e` 现场构建的自动渐变对照，旧 `a6164d37` 对照仍保留。

## 验收状态

本轮真实脚本已退出 0（未优化 SVG）：

| 路径 | MAE | 对象 | 锚点 | 渐变数 / 覆盖率 |
|---|---:|---:|---:|---:|
| `2f6083e` 自动渐变 | 10.703544 | 145 | 4476 | 3 / 46.6065% |
| 旧关闭渐变叠放参考 | 10.517428 | 189 | 6203 | 0 / 0% |
| 本轮自动色相与渐变精修 | **9.712331** | **125** | **4406** | 2 / 46.5663% |

本轮目标全部达到，耗时 23963ms（原门槛 31532ms），标题、枝干的局部 MAE 与深色保留率通过，日字一个棕色墨迹对象、零内腔对象。已亲自查看 [前后对比](before-after.png)（左 `2f6083e`，右本轮）与 [原图对照](comparison.png)；文字恢复深棕色，枝叶恢复橄榄绿色。自动结果仍为有限主色平面化重绘，原花瓣/叶片的全部细微色调没有恢复，不宣称位图级保真。

`test-vector-auto-hue.mjs` 完整 5 项已退出 0，均用本轮重新构建的基线包与真实夹具：

- 秋日源区域按原图 RGB 筛选，棕字 7680/7680 像素归属 `#381603`，绿叶 631/631 像素归属 `#565a1d`；改前二者都归属 `#272727`。预览与实际管线色板深比较一致。旧 K=3/4 的 Lab MSE 本轮重测为 45.607368 / 17.545430，确有提前停止问题。
- “启航新征程”原尺寸真实图：颜色条目 8→7，渐变场 2→1，主渐变 13 个非等距色标，没有因色相补色增加连续色带。
- 窄转折合成渐变保持线性，MAE 0.302769，11 色标；近灰/孤立噪点不因补色增色；24 块多色合成样本自动主色最多 12。固定 2/3/8/32 色的关闭渐变色板、旧缺省与显式 off+cutout 深比较不变。

## 完整回归

| 命令 | 结果 / 退出码 |
|---|---|
| `node scripts/test-vector-auto-hue.mjs` | 5/5，0 |
| `node scripts/test-vector-color-merge.mjs` | 16/16，0 |
| `node scripts/test-vector-color-merge-runtime.mjs` | 真实 React/Worker 交互，0 |
| `node scripts/test-vector-structured-gradient.mjs` | 20/20，0 |
| `node scripts/test-vector-structured-gradient-real.mjs` | 全部收紧门槛通过，0 |
| `node scripts/test-vector-structured-gradient-runtime.mjs` | 预览/回评、移动、调节、草稿回开、三主题、取消与合成，0 |
| `node scripts/test-vector-parts.mjs` | 部件适配、错误、取消，0 |
| `node node_modules/typescript/bin/tsc --noEmit` | 0 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p13-vcolor/dist` | 0 |

QA 端口 1468，独立浏览器及 Vite 在脚本结束时关闭，未启动 MOMO。16MP 渐变扫描 25012ms，通过原 `<60000ms` 门槛。Chromium 实测秋日 MAE 9.717945、125 对象、4406 锚点，与 Node 后端的细微栅格差异均在任务门槛内。运行时无页面错误，颜色合并运行时无外网请求；SVG/PDF/EPS 导出边界用桩验证，未做原生应用或 Photoshop GUI 验收。

全部 9 条指定命令退出 0，无未通过项。构建保留既有大 chunk 提示，不改变构建配置或标准。汇总含代码哈希、夹具哈希、命令、退出码与指标：[summary.json](summary.json)。

详细证据：[auto-hue.json](auto-hue.json)、[gradient-real.json](gradient-real.json)、[gradient-runtime.json](gradient-runtime.json)、[color-runtime.json](color-runtime.json)、[compatibility.json](compatibility.json)、[large.json](large.json)。其余完整日志、隔离页、构建产物留在 G 盘缓存，未复制入本证据目录。

## 修改范围与限制

- 核心：`src/core/vectorRebuild/structured/colorMerge.ts`、`gradientRegions.ts`、`gradientPaint.ts`。
- 测试：新增 `scripts/test-vector-auto-hue.mjs`；更新 `scripts/test-vector-structured-gradient-real.mjs` 的固定检查点对照、颜色断言及严格指标。
- 文档：本证据目录。没有修改 `optimize.ts`、付费结果指纹、Rust/Python、设置结构、依赖或用户数据。

保留断点继续实施；本人完成，未调用子 Agent、外部编码服务、真实模型或付费请求。未启动、重启或强杀 MOMO，未写 AppData。Git 索引位于授权写入范围之外，所要求的 `git add` 被权限拒绝，随后以只读 diff 和实际文件审查；未暂存、提交或推送。
