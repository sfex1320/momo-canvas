# P15-U6 平面稿矢量放大核心

本轮仅提供 `src/core/enhanceVector.ts`，不改放大节点、参数面板或 Rust。界面无变化，原因是任务明确将界面接入留到下一轮。全过程仅本地几何，不读取视觉模型配置，不调用模型或付费服务。

## 实现与调用约定

```ts
// 以调用方位于 src/ 为例。
import { vectorUpscale } from './core/enhanceVector';

const result = await vectorUpscale(
  imageSrc, // 图片地址、Uint8Array 编码字节，或 {width,height,rgba:Uint8ClampedArray}
  { width: 3840, height: 1920 },
  {}, // 容差1、渐变auto、stacked、结构优化auto、自动颜色数、geometry、CPU
  { signal, onProgress: p => console.log(p.stage, p.fraction, p.detail) },
);
if (result.suitable) {
  // result.png 是 PNG 字节；result.svg 是可另存的 SVG 字符串。
  // result.metrics 含对象数、锚点数、分阶段耗时与原尺寸回评。
} else {
  // 展示 result.reason 与 result.notices；不产生目标尺寸 PNG。
  // 有回评结果时仍返回 SVG；触发结构化大小预算时不伪造 SVG 或缺失指标。
}
```

- `options` 只接收容差、渐变、叠放、结构优化、颜色数与计算设备；部件来源固定 `geometry`，不继承输入对象夹带的掩码。默认 CPU，使离线回评可复现；调用方可明确选择其他计算设备。
- 默认复用 `startStructuredRedraw` 的常驻 Worker 和 P14 阶段缓存。没有改变结构化管线、结构优化或缓存键。离线工具可注入 `rasterBackend`（解码、SVG 回渲、PNG 编码），使用同一结构化算法。
- 桌面 PNG 调用既有 `vector_export`，`format:'png'`、`wMm:目标宽度`；这个命令的 PNG 分支实际把宽度解释为像素，转到 `export.rs::run_png`。沿用原生的 64,000,000 像素、单边 32768 上限。高度必须等于按原图比例取整的高度，输出 PNG 头再次核对尺寸。
- 浏览器回退为 OffscreenCanvas 按源坐标直接绘制目标尺寸的曲线，复用 `drawingPaints` 的实际叠放/孔洞语义与渐变，不把原图先变成位图再插值。限制 16,777,216 像素、单边 8192，超出时提示用桌面版；不静默缩小。
- 阶段为「矢量化 → 优化（含原尺寸回评）→ 渲染」，`fraction` 单调。取消抛 `AbortError`。结构化 Worker 的取消由既有客户端终止；原生 `run_png` 没有中断命令，取消立即返回，等待已开始的宿主调用结束后清理临时文件，不读取或交付迟到结果。同步的本地画布绘制在下一次异步边界检查取消。
- 优化异常沿用管线退回未优化结果，原因放进 `notices`；已有逐对象和可见块守门完整保留。只有既有结构数量/结果大小预算超限被转成 `suitable:false`，普通故障不冒充不适用。

## 实施与验收安排

本轮按固定 brief 直接实施，不调用子 Agent、外部代码服务、cx.mjs 或 Codex CLI，不提交、不推送。

1. 先写核心合同测试，确认缺失实现时失败（退出 1，`尚未实现 vectorUpscale 核心模块`）。
2. 用已有 Node 栅格后端在完整原图上测量画板 1–3、秋日、总稿、火星、地铁、跳伞；先保存真实数据，再固定适用性阈值。
3. 实现核心后，验证适用性、尺寸、透明度、参数隔离和取消；Node 中替换宿主传输，检查桌面命令接线、清理与浏览器离屏路径。
4. 固定默认参数，把总稿 SVG 按 3840×1920 渲染，即使不适用也保留明确标为诊断的质量报告和裁片。运行相关结构化单测、类型与前端构建。

证据和最终退出码由同目录 JSON 记录。临时构建只使用本 worktree 的 `work/build-cache/p15-u6`，端口约定为 1630；本轮 Node 测试不启动 Vite、MOMO 或 ComfyUI。

## 适用性阈值与实测依据

`VECTOR_UPSCALE_SUITABILITY_LIMITS` 固定为 MAE ≤12、RMSE ≤26（0–255 sRGB 三通道等权）、大色差核心占比 ≤0.005、Alpha MAE ≤4。任意一项超出就拒绝。色差在共同白衬色下计算；透明 RGB 的隐藏颜色不计色差，但保留 Alpha 进入可见块比较，并单独计 Alpha MAE。

可见块复用 `visibleBlockDifference`：任意 RGBA 通道差 >48，按容差 1 腐蚀半径 2，剔除抗锯齿边界后计核心像素。这里是「原图与整份 SVG 的适用性预算」，与 P13「优化前/后」的 ≤max(16,面积×0.002%) 守门用途不同；没有更改后者。

八张完整原图统一使用默认参数，不缩小、不按文件名改变选项。原尺寸结果如下，完整记录见 [calibration.json](calibration.json)：

| 样本 | MAE | RMSE | 大色差核心占比 | 阈值结论 |
|---|---:|---:|---:|---|
| 画板 1 | 2.0165 | 10.8008 | 0% | 适用 |
| 画板 2 | 2.5847 | 9.8027 | 0% | 适用 |
| 画板 3 | 2.2561 | 10.6082 | 0% | 适用 |
| 秋日海报 407×709 | 10.0239 | 23.0346 | 0.1799% | 适用 |
| 总稿 1024×512 | 14.4896 | 29.8000 | 10.5692% | **不适用，平面稿目标未达成** |
| 地铁 512×512 | 17.3640 | 24.7006 | 1.5812% | 不适用 |
| 跳伞 960×544 | 14.0592 | 27.1415 | 0.7269% | 不适用 |
| 火星 1024×1024 | 未完成 | 未完成 | 未完成 | 触发既有 20MB 结构预算，不适用 |

阈值取在画板/秋日的回评范围与地铁/跳伞损失范围之间：MAE 12 位于 10.02 与 14.06 之间；RMSE 26 位于 23.03 与 27.14 之间；核心 0.5% 位于 0.18% 与 0.73% 之间。Alpha 4 是额外的透明覆盖率预算（平均约 1.57%），另有核心守门和透明合同测试，不能宣称由这批主要不透明夹具验证了所有半透明素材。

这批只有八图，是实现可复现的保真筛查，不能当成通用照片识别器。总稿被拒绝也说明「属于平面设计」不能替代像素验收。没有为让它通过而提高阈值。

## 总稿 1024 → 3840 的质量结果

目标和 GT 都是 **3840×1920**，未移动、裁切、配准、锐化或改变默认参数。该图已经被模块判为不适用，因此以下 SVG 回渲只作为诊断，不是模块放行的 PNG 结果。

| 方法 | 亮度 PSNR | RGB PSNR | 亮度 SSIM |
|---|---:|---:|---:|
| 原图最近邻放大 | 30.7850 dB | 28.9411 dB | 0.935785 |
| 默认矢量回渲，诊断图 | **18.9439 dB** | **18.2504 dB** | **0.904621** |
| P14 像素放大（任务给定参照） | 33.6 dB | 未提供 | 未提供 |

指标采用 `Y'=0.299R+0.587G+0.114B`、sRGB 码值 0–255；SSIM 是 11×11 高斯窗、σ=1.5、K1=.01、K2=.03，平均完整窗口，JavaScript Float64 计算。表内使用共同白衬色，包含全部 7,372,800 像素和 7,315,300 个窗口，避免排除矢量结果的半透明边界。

另在 [benchmark.json](benchmark.json) 的 `vectorOpaqueOnly` 保留 P14 `sr_bench` 原定义「只计不透明像素」口径：PSNR 18.9362 dB、SSIM 0.904451，7,359,634 像素、7,302,064 个完整不透明窗口。P14 33.6 dB 来自本次 brief，没有其原始输出，未重跑模型，也没有推算其 SSIM。两种口径都远低于最近邻和所给 P14 参照，不能宣称矢量路线在这张图上有质量收益。

裁片每张均为 **左：原图最近邻；中：矢量诊断；右：4K 原稿**，按原始目标像素截取，没有再缩放：

- [标题](crop-标题.png)：文字被错误色块替代。
- [渐变与楼群](crop-渐变与楼群.png)：连续渐变成色带，建筑细节丢失。
- [小字](crop-小字.png)。
- [气球](crop-气球.png)。

附 [整张矢量预览](sheet-vector-preview.png) 和 [被拒绝的诊断 SVG](sheet-diagnostic.svg)。SVG SHA-256 为 `96ddf64b86a6134afbc94fb10b76c05e2accb51df27293d25e77a8f0549ae77c`。`--benchmark-only` 从这份证据 SVG 重算，不依赖已清理的临时构建目录。

## 验证范围

`test-enhance-vector.mjs` 的宿主接线测试在 Node 中仅替换 Worker/Tauri 传输，实际执行结构化算法、原尺寸回评和 NAPI 支撑的离屏绘制；桌面命令名、PNG 参数、尺寸、临时文件生命周期和取消后不交付迟到结果均有断言。这不等于运行了真实 Tauri / resvg 宿主。

补充审查发现缓存命中会保留原始优化报告耗时。已用实际 `StructuredStageCache` 复现（旧实现误报本次优化约 35.77ms，期望 0，测试退出 1），改为按本次阶段记录耗时；热缓存本次 `optimizeMs` 和优化报告 `elapsedMs` 均为 0。只改计时，不改 SVG、阈值或结构化缓存行为。完整八图的分类/质量验收复用该计时修正前的实际运行，修正后重跑核心合同测试与构建。

未做真实 Tauri GUI、原生 PNG 导出、GPU、ComfyUI、真实付费模型及整套 P13 回归；本轮没有界面接入，也没有三主题/窄窗口截图。

## 最终命令结果

| 命令 | 退出码 | 结果 |
|---|---:|---|
| `node scripts/test-enhance-vector.mjs` | 0 | 最终核心合同 15/15 通过 |
| `node scripts/test-enhance-vector.mjs --fixtures` | **1** | 实图 7/8 符合预期；仅总稿「应适用」断言失败，三张照片均拒绝 |
| `node scripts/test-enhance-vector.mjs --measure` | 0 | 采集八图；七图有回评，火星的 20MB 错误已记录，不是算法全通过 |
| `node scripts/test-enhance-vector.mjs --benchmark-only` | 0 | 从证据 SVG 重算 4K 指标、四组裁片 |
| `node scripts/test-vector-structure-optimize.mjs` | 0 | 17/17 通过 |
| `node scripts/test-vector-structured-client.mjs` | 0 | 2 项协议检查通过 |
| `node node_modules/typescript/bin/tsc --noEmit` | 0 | 类型检查通过；最终构建又检查了计时修正后的代码 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p15-u6/dist` | 0 | 构建通过，保留既有大 chunk 警告，见 build.log |

汇总见 [summary.json](summary.json)，核心合同见 [unit.json](unit.json)，完整夹具断言与逐图返回值见 [fixtures.json](fixtures.json)。最终核心源码 SHA-256 为 `16afff278719485b7ff2f2c54b428a8b6c84141c380b95aa9a3249009f506ec5`；汇总同时记录完整夹具运行时源码哈希和后续仅计时修正的范围。

本轮新增文件为 `src/core/enhanceVector.ts`、`scripts/test-enhance-vector.mjs` 以及本证据目录；未改结构化客户端、导出命令、Rust、UI、依赖、AGENTS.md 或本地 Cargo 配置。工作树中原有 `AGENTS.md` 和 `.cargo/config.toml` 改动不属于本轮。未暂存、提交或推送。JSON、PNG、SVG、log 遵守仓库既有忽略规则保存在本机，测试脚本可重建证据，未改忽略规则。

## 清理状态

证据约 2.7MB，低于 20MB 上限。清理前已核验任务缓存落点为本 worktree 的 `work/build-cache/p15-u6`、内部链接点为 0，依赖链接目录有 26 个直接条目。

**自动审批拒绝了递归删除命令，返回原因仅为 `blocked by policy`。** 已停止清理，没有换工具、命令或权限模式绕过。保留本轮 638 个缓存/构建文件、19,838,686 字节（约 18.9MiB），释放空间 **0B**；没有清理共享依赖、原始夹具或其他 worktree。详情见 [cleanup.json](cleanup.json)。

## 已发现的实质限制

默认管线对总稿 1024 的渐变、文字和楼群有明显损失：首轮原尺寸回渲 MAE 14.49、RMSE 29.80、大色差核心占比 10.57%。这不是结构优化新增的问题，优化前 MAE 已为 14.38。不能把该图只因属于平面设计就放行，也不能把 SVG 边缘干净当成内容保真。

照片火星在全分辨率产生 13565 条几何轮廓，随后超出既有 20MB 结果预算；首轮耗时约 369 秒，属于本轮实际发现的性能限制。没有通过缩图、改变颜色数、换模型或按文件名特判掩盖它。

## 后续事项

- 由下一轮接入放大节点与参数面板：入口、三阶段状态、适用性原因、优化退回和浏览器上限提示，以及三主题/窄窗口截图。
- 修复复杂平面稿的连续渐变与细文字保真；本轮允许范围不包含改变结构化算法。
- OCR 换成经过校对的真字体。
- 照片区域单独走像素放大后与矢量区域合成。
- 大纹理图在进入昂贵几何拟合前的有依据的快速筛查；当前没有做语义分类或自动缩小原图。
