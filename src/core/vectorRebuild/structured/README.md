# 结构化重绘核心（I1）

纯像素入口：`structuredRedraw(input, backend, onProgress?)`。浏览器入口：

```ts
import { startStructuredRedraw } from './structured';

const controller = new AbortController();
const task = startStructuredRedraw({ rgba, width, height, masks, options: { tolerance: 1 } }, {
  signal: controller.signal,
  onProgress: progress => console.log(progress.stage),
});
const result = await task.promise;
// controller.abort() 或 task.cancel() 会 terminate 本次独占 Worker。
```

`rgba` 为 `Uint8ClampedArray`，掩码为与原图同宽高、值为 0/1 的 `Uint8Array`，`bbox` 为 `[x0,y0,x1,y1]`。调用方的像素和掩码不转移、不修改。无掩码或无达标检测时按几何成组，名称为「部件 1…N」、`semantic:false`；没有语义识别或解剖层序保证。

`RasterBackend.decode` 解码字节为白底 RGBA；`renderToPixels` 渲染本模块生成的 path SVG 子集。浏览器实现使用 `createImageBitmap`、`OffscreenCanvas` 和 `Path2D`；不读取 DOM、Tauri、store 或网络。Node 测试后端只在 scripts 内使用仓库已有 `@napi-rs/canvas`。

XOR 校准保留原型的中心线邻域像素计算及 0.25px 搜索，直接消费同源二值墨迹，不引入渲染抗锯齿作为新的线宽算法；度量由注入的后端渲染像素计算。

计划沿用 `momo-part-redraw-p2` / `schemaVersion:2`、原型路径角色、锚点/手柄/分段、鞋带交叉、层序证据和遮挡补全结构。产品只拟合本次请求的容差，`variants` 只有本次一项；`sourceSha256` 为输入 RGBA 字节摘要，原型则是 PNG 文件摘要。输入不包含磁盘路径或文件指纹，所以 `segmentation.sources` 保存稳定来源标记。前端用 `result.parts[].paths[].role` 的中文角色；完整原型角色在 `sourceRole` 和 `plan` 中保留。结果按 UTF-8 JSON 计量，超过 20MiB（错误文案 20MB）明确失败。

人工结构校对通过顶层 `structureCorrections?: StructureCorrection[]` 显式提供；省略时完全自动运行。产品不读取图片名称，也不根据内部部件 id 触发修正。输入及 `plan.structureCorrections` 均可 JSON 序列化；每条 `source` 必须写明人工检查/标注的来源。

```ts
const structureCorrections: StructureCorrection[] = [
  {
    kind: 'ownershipLine', source: '人工检查：相邻材料接口',
    partA: { part: '腿', near: [30, 40] },
    partB: { part: '袜子', near: [35, 60] },
    line: [[10, 50], [60, 50]], sideA: 'right',
  },
  {
    kind: 'laceRegion', source: '人工标注：鞋面细线区域',
    shoe: { part: '鞋', near: [40, 80] }, box: [20, 65, 60, 85],
  },
];
const result = await structuredRedraw({ rgba, width, height, masks, structureCorrections }, backend);
```

`PartRef` 先按 `part` 精确匹配类型，再选择检测框中心与 `near` 欧氏距离最近的部件；没有检测框的几何回退部件不能冒充语义引用。两种校对都校验有限坐标、原图边界 `[0,width]×[0,height]` 和引用，失败抛中文错误；全部引用解析后才修改归属。同一鞋重复指定区域也会拒绝。

`ownershipLine` 把两部件已有像素的并集按无限直线重分，仅改身份，不改主色/原图/其他部件。以有向线段叉积为准：`left` 对应叉积≥0，`right` 对应≤0；恰在线上归 A。源图 y 轴向下，方向判断请遵循此数值定义。分裂后的面随像素身份归属。`laceRegion` 保留自动细线候选、半径与阈值，只限定缺失鞋带推断可转移墨迹的半开框 `[x0,x1)×[y0,y1)`；已有独立鞋带检测时保留检测并注明未运行缺失推断。鞋、实际推断/关联鞋带、归属线两侧部件的 `semanticNotes` 均记录“人工校对”及来源，不把人工校对标成自动推断。

性能保持原算法及阈值：几何候选的四轮 Newton 使用标量与 Float64 参数缓冲；单侧检查按原采样顺序流式短路；二值轮廓跳过背景连通块；最终部件掩码一次扫描生成，笔触与补全复用；补全复用同部件距离场。初始运行沿用以上优化；M1会话缓存见下文。

P13-W9 热点优化继续保持字节结果：单部件的跨部件 T 接点必为空，几何层序省去骨架测量；多部件仅在检测框可能包含时延迟计算真实轮廓，仍按原轮廓逐点判包含。几何分组与投票复用同一份颜色/前景连通区；BFS 仍按左、右、上、下入队。轮廓提取只复用相邻单元的相同取样值，不改插值或边顺序；欧氏距离变换只复用一维工作缓冲。普通部件按索引写材料掩码，鞋带才创建黑色掩码。采样、实图 SHA256/完整 metrics 和回归证据见 [P13-W9](../../../../docs/qa/p13/p13-vspeed/README.md)。

自动归属可能没有相邻部件接触证据，此时不虚构隐藏补全；保留可见几何并在相应部件的 `semanticNotes` 明确记录“未补全”及原因。自动质量报告同时输出这些缺口，不把工程成功当作视觉质量通过。

进度遵循原型实际依赖：主色 → 部件 → 鞋带推断 → 层序 → 笔触源构建 → 几何拟合 → 补全 → 输出。`timings.笔触` 包含剪影/面测量与逐根鞋带分离，`timings.鞋带` 为缺失鞋带的推断阶段；`timings.输出` 包含 SVG 渲染、度量和序列化预算检查。`completed` 表示进入该阶段前已完成的阶段数，返回结果即全部完成。

I1纯核心测试入口为 `scripts/test-vector-structured-unit.mjs`、`scripts/test-vector-structured-parity.mjs` 和 `scripts/qa/vector-structured-worker.mjs`；后者编译独立 Vite 生产入口并在 Chrome 检查真实 Worker。

## M1：部件点数与平滑度

I2/I3 已接入产品。`startStructuredRedraw(input, {candidateId,...})` 成功后保留会话；客户端最多保留两个最近候选的空闲 Worker，会话内保存 `DrawingSource`、补全轮廓及其材料侧、纯化标签、原部件掩码、层序与原结果。取消会终止该会话及其轮廓子线程，面板关闭时释放会话。同步计算不会留到后台写回。

消息 `refitParts` 的核心入参是 `{candidateId, adjustments:{[partId]:{tolerance,smoothing}}}`，同时携带当前严格校验过的候选；仅缓存缺失时通过 `cacheMiss` 请求调用方读取并校验原图字节。恢复使用候选原始 `options`、`corrections` 及保存的 RLE 二值检测掩码，重跑完整管线，不重新检测。源 RGBA 摘要、原选项、校对、每部件原路径与绘制数据的 JSON 字节参与 SHA-256 指纹；已调节草稿还要按原 adjustments 重建并逐字节比较路径与绘制数据。任何不一致明确拒绝，不能替换原候选。未保存检测快照的旧稿仍可显示/导出，调节前须重新生成。

参数映射（源图像素）：

- 点数滑杆 `p∈[0,100]`：`tolerance=3−2.7×p/100`，界面从“更少”到“更多”；初值为原候选全局容差，显示部件全部路径的锚点总数。
- 平滑度 `s∈[0,100]`：`cornerTurn=55+0.4×(s−50)` 度；`cornerWindowPx=4.8+0.032×(s−50)`；预平滑相邻点权重 `w=0.03+0.0004×(s−50)`，中心权重 `1−2w`。角点长窗口取 `round(cornerWindowPx/0.8)`，短窗口取其一半。50 对应原来的 55°、4.8px、0.03/0.94/0.03。三个参数单调增加；真实手、鞋、文字的点数/转角单调性见 45 组实测表。
- 未带 adjustments 的初始输出仍走原分支；恢复全局容差且平滑度50时直接恢复原路径，移除该部件的调节标记。

每次只重拟合目标部件全部剪影、面、内部笔触、鞋带、连接处和遮挡补全。单侧上限仍为0.3px，优化器仍保留0.03px余量；不可行则使用原局部补密逻辑，最终对每条子路径复检单侧偏差。复杂部件的独立原轮廓可在最多六个轮廓线程中并行计算，再按原索引合并；不改变公式、阈值、部件层序与鞋带交叉顺序。轮廓按点数平方估计负载，鞋带及补全仍在会话线程处理。

局部质量区域是原部件掩码的 Chebyshev 半径3px外扩。源核心仍读取去噪前完整标签的八邻域；渲染按最近 RGB 主色判黑；漏黑/多黑分别除以该区域源核心黑/源核心白彩像素。任一比例严格大于0.005显示“可能缺线 / 多画”，不禁止采用。局部质量在原部件位置与原层序测量；人工移动/调层不重新评分。

`adjustments`、`refitMetrics`、`replay` 均是可选且严格白名单校验的草稿字段；未知键、非有限数、越界容差/平滑度、悬空部件、损坏掩码拒绝并返回原因，5MB候选上限不变。SVG和Markdown消费已保存的新几何与点数；绘制说明实时派生，不持久化重复文案。

第③步选中部件后提供200ms防抖预览；当前请求结束后仅处理最新参数。预览可取消，单部件/同类型/全部采用沿用原PNG存储、CAS保存和迟到守卫，且与移动、改名、调层共用一个撤销重做栈。未应用预览期间冻结导出、应用到画布和其他持久编辑，避免误认保存状态；取消仍可操作。

验证：`scripts/test-vector-structured-refit.mjs`（45组真实数据、重建核验、单侧保护、坏数据/持久化/历史栈/LRU），`scripts/qa/vector-structured-m1.mjs`（真实React面板、浏览器Worker、三主题截图、取消/采用/回开/导出）。报告及原始测量在 `work/build-cache/vr-m1-report.md`、`vr-m1-data.json` 与 `vr-m1-shots/`。浏览器使用同一后端生成原候选，再做会话恢复核验；不把跨栅格后端生成的测试夹具冒充产品原候选。
