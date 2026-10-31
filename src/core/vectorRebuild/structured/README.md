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

性能保持原算法及阈值：几何候选的四轮 Newton 使用标量与 Float64 参数缓冲；单侧检查按原采样顺序流式短路；二值轮廓跳过背景连通块；最终部件掩码一次扫描生成，笔触与补全复用；补全复用同部件距离场。缓存局限于单次调用，不跨输入保存。

自动归属可能没有相邻部件接触证据，此时不虚构隐藏补全；保留可见几何并在相应部件的 `semanticNotes` 明确记录“未补全”及原因。自动质量报告同时输出这些缺口，不把工程成功当作视觉质量通过。

进度遵循原型实际依赖：主色 → 部件 → 鞋带推断 → 层序 → 笔触源构建 → 几何拟合 → 补全 → 输出。`timings.笔触` 包含剪影/面测量与逐根鞋带分离，`timings.鞋带` 为缺失鞋带的推断阶段；`timings.输出` 包含 SVG 渲染、度量和序列化预算检查。`completed` 表示进入该阶段前已完成的阶段数，返回结果即全部完成。

本模块尚未接 I2 的检测运行时或 I3 的 UI，未修改既有引擎与 Rust worker。测试入口为 `scripts/test-vector-structured-unit.mjs`、`scripts/test-vector-structured-parity.mjs` 和 `scripts/qa/vector-structured-worker.mjs`；后者编译独立 Vite 生产入口并在 Chrome 检查真实 Worker。
