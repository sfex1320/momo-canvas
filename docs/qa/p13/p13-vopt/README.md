# P13-W6 续：按距离合并对象

Codex 本人实施，保留本工作区原有改动；没有子 Agent、外部编码服务、提交或推送，没有启动 MOMO 或读写 AppData。浏览器验收只使用独立的后台 QA Vite（1466）和临时 Chrome。缓存、构建与临时文件位于 `work/build-cache/p13-vopt`。

本轮重新测量 P13-W8 自动色相与渐变保真基线，没有修改 `colorMerge.ts`、`gradientRegions.ts`、`gradientPaint.ts`、`test-vector-auto-hue.mjs`、`test-vector-structured-gradient-real.mjs` 的算法。

## 距离与分组规则

- 命名常量位于 `STRUCTURE_OPTIMIZE_LIMITS`。距离取长边 **2%**，使用边界框之间的欧氏间距。格子边长为距离的两倍；每对象最多 512 格、每格/候选最多 256 项，邻域访问有硬上限。距离和轮廓容差在失败重试中同步收紧。
- 单对象填色面积最多占全图 8%，边界框长边最多为全图长边 35%；一组跨度最多为全图长边 60%。只通过局部近邻接力成组，远处同色不打包，大主体不吸附远处碎块，也不跨原部件归属合并。
- 成员逐一与面积最大的代表对象比较，Lab CIE76 ΔE ≤ 原相近色阈值 4.5，禁止单链累计色差。纯色与渐变分开；不同渐变场不合并，同一渐变场仍按位置预测色复核。
- 复用原有再拟合和锚点压缩；距离分组自身不增加桥接轮廓，不改变坐标和贝塞尔曲线。外环和内腔统一相反绕向，使用非零填充；复合标记及填充规则贯穿原 SVG、候选 SVG、Canvas PNG 和舞台，导出时不再拆回独立对象。
- 每组先渲染前后像素核对。内部沿用 ΔE 6 与 95% 深色保留率；边界沿用当前轮廓容差加 1px 的排除带。内腔和内部透明缺口另检查；最终仍执行全图 MAE 上升 ≤1.0、不透明稿零新增透明针孔及原轮廓守门。失败只退回该组；邻接并集与距离组有共同成员时，退回覆盖全部关联成员。
- 已合并的几何对象进入独立部件行，整组选择、移动和隐藏。保留 `sourcePartId` 供原源几何和局部调节回放；源像素归属表不重建，源计数只记一次。展示拆分必须与拆分前的路径、颜色、填充规则和绘制顺序完全相同，否则保留原部件。

## 两张实图的距离校准

下表只改变距离常量，复用同一批已压缩锚点的几何和当前 W8 配色；完整记录在缓存 `distance-calibration.json`。

| 长边比例 | 启航距离 / 对象 | 秋日距离 / 对象 | 秋日 MAE |
|---|---:|---:|---:|
| 1.5% | 57.6px / 10 | 10.635px / 41 | 10.02344 |
| **2%** | **76.8px / 8** | **14.18px / 37** | **10.02351** |
| 2.5% | 96px / 8 | 17.725px / 34 | 10.03992 |

选择 2%：比 1.5% 进一步减少对象；增加到 2.5% 对启航没有收益，秋日局部组合范围和 MAE 略增。完整管线另行从原图重跑，最终值不借用校准中的缓存耗时或 MAE。

## 文字断言与调整理由

1. 取消“日字必须单独一个对象”：用户要求以一行文字为复合对象，逐字独立会阻止所需的合并。
2. “秋日”和“限定美好”各自恰好一个棕色对象，两个对象 ID 和部件 ID 不同，边界框分别完整落在对应文字区域内。因此不跨行，也不夹带下方花草。
3. 两行的深色保留率仍分别要求 **≥95%**，深色仍按最大 RGB 通道 **<100** 判定。W8 的棕字纳入同一深色门，没有改阈值。
4. 日字两个内腔仍采样 `(154,237)`、`(154,265)`，优化前后均为 `[250,244,223]`；日字内区不允许新增独立底色对象。孔洞要求不因取消逐字独立而消失。
5. 墨迹颜色改按实际棕色 RGB 关系识别，移除旧灰色 `#272727` 单字对象计数；原因是 W8 已恢复棕色文字。原自动色相测试仍核对棕字与绿叶相互独立。
6. 秋日 MAE 改为 **本次关闭优化值 +1.0**，移除旧固定 11.7；新基线约 9.71233，因此门更严格。其他对象、锚点、耗时和文字守门数值不放宽。

## 完整实测与验收

从原图重新运行完整管线，实图测试退出 **0**，全部硬目标通过。启航使用 `colorCount:2, gradient:'auto', layering:'stacked', tolerance:1`；秋日为自动色数、自动渐变、叠放、容差 1。

| 夹具 | 对象（目标） | 锚点（目标） | RGB MAE | MAE 增量 / 上限 | 优化 / 总耗时 | 占比 / 上限 |
|---|---:|---:|---:|---:|---:|---:|
| 启航，3840×1584 | **29→8**（≤12） | **7064→686**（≤3000） | 9.352061→9.373191 | **+0.021130 / +1.0** | 7.815s / 77.077s | **10.14% / 25%** |
| 秋日，407×709 | **125→37**（≤70） | **4406→2018**（≤2200） | 9.712331→10.023932 | **+0.311602 / +1.0** | 4.753s / 22.674s | **20.96% / 25%** |

“秋日”深色像素 2266→2179，保留 **96.1606%**；“限定美好”5410→5225，保留 **96.5804%**。两行各一对象、各一部件；日字两孔采样不变。8 份原 SVG / 候选 SVG 均通过浏览器 DOM 审计，前后切换逐字节恢复原路径。

真实秋日分组的热会话和清空会话后的局部调节得到相同 SVG，位移保留、其他行与花草不变。真实组件选择两行、拖动第一行 `(8,6)`、保存回开及优化前后切换通过，Worker 始终只运行 1 次；分组 PNG 与 SVG、移动后 PNG 与 SVG 的 RGBA MAE 均为 **0**。

候选持久体积：启航原结构 1,170,749 B，优化正文 137,744 B，含压缩快照 684,049 B；秋日原结构 720,025 B，优化正文 394,479 B，含快照 791,430 B。仍只存另一版本的 gzip 正文，没有修改候选数量、5MB 限制或缓存读取。

原图、关闭优化、自动优化的对比图已重新生成，顺序从左至右：

- [启航对比](qihang-comparison.png)
- [秋日对比](autumn-comparison.png)

证据：[实图逐项指标](real-results.json)、[UI 与选择回开](ui-results.json)、[命令与源码记录](test-results.json)。完整 SVG、管线 JSON、压缩快照、回放和检查日志留在 G 盘缓存。

## 测试结果

下列指定命令最终均退出 **0**。源码 SHA256、命令起止时间、实际日志路径和此前失败记录见 `test-results.json`。

| 脚本 / 命令 | 结果 |
|---|---|
| `test-vector-structure-optimize.mjs` | 17/17 |
| `test-vector-structure-optimize-real.mjs` | 两图全部硬门，热 / 冷恢复与局部调节 |
| `test-vector-structure-optimize-ui.mjs` | 开关、切换、退回、三主题、分组选择 / 位移 / 回开、PNG / SVG 一致 |
| `test-vector-auto-hue.mjs` | 全部通过，棕字 / 绿叶及原固定色数合同 |
| `test-vector-structured-gradient.mjs` | 20/20，原像素、旧字节和质量断言未放宽 |
| `test-vector-structured-gradient-real.mjs` | 原渐变实图门禁全部通过 |
| `test-vector-structured-gradient-runtime.mjs` | 真实 React / Worker、渐变、局部调节、取消、导出 |
| `test-vector-color-merge.mjs` | 16/16 |
| `test-vector-parts.mjs` | 识别适配、掩码、错误与取消 |
| `test-vector-parts-ui.mjs` | 三主题、窄窗口及面板回归 |
| `node node_modules/typescript/bin/tsc --noEmit` | 通过 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p13-vopt/dist` | 通过；保留既有动态 / 静态导入和大 chunk 提示 |
| `git diff --check` | 通过 |

回归曾发现展示拆分重复继承源像素统计，修复后定向复测及完整 20 项渐变回归退出 0。配色等未受影响的首轮通过结果按风险复用，没有机械重跑。没有把中断、跳过或限时当通过。

## 本次续做改动文件

- `src/core/vectorRebuild/structured/optimize.ts`：距离网格、预测色分组、像素守门、关联退回和部件归属。
- `structured/render.ts`、`structured/svgObjects.ts`：绕向、复合路径和填充规则；关闭优化的原绘制合同保留。
- `structured/types.ts`、`structuredCandidate.ts`：组信息、源部件引用及可选持久字段。
- `structured/refit.ts`：按源部件恢复几何，只覆盖所选组，保留其他对象和位移。
- `src/core/vectorRebuild/structuredRender.ts`、`src/modules/canvas/VectorStructuredControls.tsx`：PNG 与舞台共用复合填充规则。
- `scripts/test-vector-structure-optimize.mjs`、`test-vector-structure-optimize-real.mjs`、`test-vector-structure-optimize-ui.mjs`、`vector-structure-optimize-utils.mjs`：合成、实图、回放和真实组件验收。
- `scripts/vector-structured-test-utils.mjs`、`vector-structured-gradient-utils.mjs`、`test-vector-color-merge.mjs`：只调整验收缓存/临时目录，沿用提供的 G 盘环境。
- 本目录 README、汇总 JSON、两张实图对比和四张 UI PNG。

此前的优化配置、管线接线、面板开关及 W8 配色改动均保留。原生 MOMO 桌面手感、Photoshop GUI 和真实模型请求不在本轮验证范围。
