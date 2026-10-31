# MOMO 海报可编辑重建实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use `executing-plans` 按任务实施并逐项验证；只有用户明确选择并行代理执行时才使用 `subagent-driven-development`。步骤使用复选框跟踪。

**Goal:** 在MOMO元素工坊完成海报识别、MING分层、局部去字补全、原位文字编辑及真实可编辑PSD交付。

**Architecture:** 沿用现有画布、图层组、资产库、ComfyUI服务与ag-psd导出。新增小型poster模块作为编排层；OCR/修复worker与ComfyUI环境隔离，服务不读取store，文字语义和像素预览分开持久化。

**Tech Stack:** Tauri 2 / Rust、React 19、TypeScript、Zustand、现有ag-psd 31.0.2、现有MING INT8 ComfyUI；新增候选为本地CPU PaddleOCR与局部LaMa worker。模型与依赖精确版本必须经任务3/5兼容验证后锁定；本计划不虚构已验证版本。

**Spec:** [设计规格](../specs/2026-09-25-poster-editable-layers-design.md)

状态更新（2026-09-26）：任务1～9的功能代码已接通，包含本地 OCR/字体、MING、修补、排字、恢复、元素工坊 UI、PSD 和任务绑定 Skill。实际模型、PSD、取消与回归结果见 [完整实施与验收记录](../../qa/poster-rebuild/acceptance.md)。未完成的验收门槛包括真实20张海报盲测及桌面三主题/窄窗截图；不能据此宣称全部发布门槛已通过。下方勾选表示该条完整完成，含多个要求而仅部分完成的条目保持未勾选，当前差异以验收记录为准。

实现中调整：OCR/修补使用受控结果 JSON 和阶段进度，不实现 JSONL 百分比流；独立 CPU LaMa 采用已核验的社区 TorchScript 转换。各处理模块测试合并为 test-poster-processing.mjs，未按原计划拆成四个同义脚本。可选阶段D仍须用户实际需要PDF才启用。

## 全局约束

- 工作目录 `G:\Project\momo智能画布`；读当前 `AGENTS.md`，以2026-09-25同步/节点规范覆盖旧双向同步描述。
- 单画布、中文文案，不恢复独立平面工作台；不集成Qwen-Image-Layered。
- 输入原图和源工作流不可覆盖。定制MING模板必须为独立副本，清除 `workflowId/sourceManaged`；源目录扫描仍只读。
- 默认本地GPU串行、OCR CPU。不能把本轮海报任务的停止实现成清空用户整个ComfyUI队列。
- 新代码与类型放小模块；共享类型唯一来源为 `src/core/types.ts`。原有旧图层组、像素PSD和生成流程保持兼容。
- 新文字数据必须导出为PSD text对象；图层缩略图只是缓存，不得替代可编辑文字。
- 2040与2048按指定尺寸输出；1024拆层后2K合成不能宣传为原生2K拆层。
- 复用 `layerGeometry/positionedLayer`、assetFiles、boardStore历史、capability预算及确认策略。
- PopSelect＋手绘图标、NumberInput、Thumb、三主题token、Portal浮层边界；不用新原生select或裸img。
- 新增功能做有价值的失败测试；文档与简单样式不写镜像实现的测试。每个可运行阶段均验证异常、取消和保留已有成功结果。
- 不手动启动 `pnpm tauri dev`，不打发行包。使用既有开发hook；真实软件验收与浏览器预览分别记录。
- 存在大量用户在途修改；不执行reset/clean，不自动提交所有文件。阶段提交只包含本任务确认过的文件，信息使用中文。

## 工作分解与先后顺序

优先顺序：**任务1的数据契约 → 任务2的可编辑PSD证明 → 任务3/4的识别分层 → 任务5/6的修复排字 → 任务7/8的产品闭环 → 任务9的约束与验收**。先解决导出最关键的不确定性，不能先做漂亮面板再发现文字仍是位图。

阶段A：无模型夹具证明2048PSD可改字；阶段B：原图OCR＋MING得到可审阅层；阶段C：带人工校对的端到端PSD；阶段D：可选Photoshop PDF。各阶段能独立演示，不把所有模型串成一个不可恢复的大请求。

## 文件职责图

| 文件 | 责任 | 现状 |
|---|---|---|
| `src/core/types.ts` | PosterText、PosterJob、图像/组新增可选元数据 | 修改 |
| `src/core/poster/geometry.ts` | 三坐标系、DPI/文字基线转换，包装现有几何 | 新增 |
| `src/core/poster/state.ts` | 阶段状态、快照、结果版本、去重 | 新增 |
| `src/core/poster/ocr.ts` | OCR输出清洗、切块去重、文案校对策略 | 新增 |
| `src/core/poster/ming.ts` | 独立模板绑定、语义层输出验证 | 新增 |
| `src/core/poster/repair.ts` | 修复遮罩与保护区域合成 | 新增 |
| `src/core/poster/textLayout.ts` | 文字布局、溢出检测、预览数据 | 新增 |
| `src/core/poster/export.ts` | 混合PSD打包、文件清单和导出报告 | 新增 |
| `src/core/poster/pipeline.ts` | 上述阶段编排与恢复 | 新增 |
| `src/core/poster/skillContract.ts` | 模型返回文本JSON的确定性验证 | 新增 |
| `src/core/services/posterLocal.ts` | Tauri本地worker适配；不读store | 新增 |
| `src-tauri/src/poster_local.rs` | worker进程、字体枚举、取消、临时目录与路径边界 | 新增 |
| `tools/poster/worker.py` | OCR/修复任务，逐行JSON进度和结果 | 新增 |
| `src/core/services/comfy.ts` | 可选输出关联信息；保留旧images数组 | 修改 |
| `src/core/layering.ts` | 复用旧像素导出，接入新混合图层导出 | 修改 |
| `src/modules/canvas/PosterRebuildPanel.tsx` | 校对、样式、差异和导出界面 | 新增 |
| `LayerEditor.tsx / nodeEdit.ts / stores/boardStore.ts` | 入口、文字编辑分流、版本与历史 | 修改现有文件 |
| `src/modules/canvas/nodes/GroupNode.tsx` | 新组导出和稳定层序，旧组不变 | 修改 |
| `skills/poster-reconstruction/SKILL.md` | 海报专用运行规则 | 任务9新增，不在本轮安装 |

上述文件职责已按当前实现落地；新增 adopted.ts 做采用版本一致性检查，photoshopPackage.ts 提供原生交付包。接口变化只改必要调用者。

## 任务1：坐标、文字和任务契约

**文件：**修改 `src/core/types.ts`；新建 `src/core/poster/geometry.ts`、`state.ts`、`scripts/test-poster-contract.mjs`。

**接口：**新增共享定义的最小集合如下；输出用source→inference→output转换，不能把画布视口位置混入。

```ts
export type PosterSize = { width: number; height: number };
export type PosterBox = [number, number, number, number];
export type PosterMatrix = [number, number, number, number, number, number];
export type PosterStage = 'draft' | 'analyzing' | 'review_text' | 'decomposing'
  | 'repairing' | 'typesetting' | 'review_result' | 'exporting'
  | 'completed' | 'failed' | 'cancelled';
export type PosterIssue = {
  code: string; severity: 'info' | 'review' | 'error';
  layerId?: string; message: string; resolved: boolean;
};
export type PosterText = {
  id: string; rawText: string; confirmedText: string; confirmed: boolean;
  /** 原图像素坐标；不是视口坐标，也不是归一化值。 */
  sourceBox: PosterBox; sourcePolygon: Array<[number, number]>;
  confidence: number | null; fontPostScriptName: string;
  fontSizePx: number; lineHeightPx: number; letterSpacingPx: number;
  color: string; align: 'left' | 'center' | 'right'; rotationDeg: number;
  /** baselinePx和字体尺寸使用最终输出像素；transform为文字局部到输出画布变换。 */
  baselinePx: number; transform: PosterMatrix;
  mode: 'editable' | 'raster-preserved'; fontConfirmed: boolean;
};
export type PosterLayer = {
  id: string; name: string; role: 'text' | 'subject' | 'logo' | 'decoration' | 'background';
  /** box为相对原画布的归一化x/y/w/h；MING整幅层固定[0,0,1,1]。 */
  src: string; box: PosterBox; zIndex: number; visible: boolean;
  origin: 'original' | 'ming' | 'repaired' | 'text-render';
  sourceHash: string; inferred: boolean; adopted: boolean; textId?: string;
};
export type PosterJob = {
  schemaVersion: 1; id: string; boardId: string; sourceNodeId: string;
  sourceHash: string; inputRevision: number; revision: number; stage: PosterStage;
  sourceSize: PosterSize; inferenceSize: PosterSize; outputSize: PosterSize;
  sourceToInference: PosterMatrix; inferenceToOutput: PosterMatrix;
  layers: PosterLayer[]; texts: PosterText[]; issues: PosterIssue[];
  completedStages: Partial<Record<PosterStage, { fingerprint: string; assetIds: string[] }>>;
};
```

ImageData新增 `posterText?: PosterText` 和 `posterLayerId?: string`；GroupData新增 `posterJob?: PosterJob` 与 `posterLayerOrder?: string[]`。节点src始终为缓存或图像资产；原文和样式在posterText中。大型蒙版/图像存在资产文件，不能塞入JSON。

- [x] 先写失败测试：2K坐标、2040精确画布、宽图留边转换、重复scale、旧组缺字段、跨画布过期结果。

```js
import assert from 'node:assert/strict';
import { mapPosterRect, acceptsPosterResult } from '../src/core/poster/geometry.ts';
assert.deepEqual(mapPosterRect([100, 50, 300, 80], [2, 0, 0, 2, 0, 0]),
  { left: 200, top: 100, width: 600, height: 160 });
assert.equal(acceptsPosterResult('board-a', 4, 'board-b', 4), false);
assert.equal(acceptsPosterResult('board-a', 4, 'board-a', 3), false);
```

- [x] 实现 `mapPosterRect(boxPx: PosterBox, m: PosterMatrix)`：映射四个角再取包围盒，最后统一整数舍入；零宽/非有限矩阵返回中文错误。`acceptsPosterResult(originBoardId, inputRevision, destinationBoardId, currentRevision): boolean` 必须两项均相等。
- [x] state新增 `stageFingerprint(job, stage): string`，使用源hash＋相关参数/字体/模型revision；文案变化使排字/导出失效，不使未改变的图像分层失效。实现阶段状态白名单，禁止直接从识别跳completed。
- [x] 运行 `node --experimental-strip-types scripts/test-poster-contract.mjs`，记录失败及通过。旧数据加载不赋予伪造文字语义；不要更改旧layerOutputScale默认值。

**验收：**只依赖夹具即可验证坐标和版本归属；同一文字连续改变两次，旧结果不能覆盖第二次。

## 任务2：先证明真实可编辑PSD

**文件：**新建 `src/core/poster/export.ts`、`scripts/test-poster-psd.mjs`、`scripts/qa/poster-rebuild.html`、`scripts/qa/poster-rebuild.tsx`；修改 `src/core/layering.ts` 的新模式分支。

**接口：**`buildPosterPsd(job: PosterJob, compositeSrc: string, dpi: number): Promise<Uint8Array>`；旧 `layeredPsdBytes` 不改调用契约。文字缓存渲染器作为注入参数接入测试，返回canvas，不能在此调用LLM。

- [x] 失败夹具固定为2048×2048，背景纯色，标题“秋日设计展”，正文“价格 ¥99.00\n2026.09.25”，一份使用本机实际字体、一份使用故意不存在的字体。确认文案、font名和坐标均明确写入夹具JSON。
- [x] 在现有ag-psd导出中为支持的文字生成如下结构；实际fontSize/transform先由DPI夹具验证，不能从屏幕缩放比例推算。

```ts
const textLayer = {
  name: '主标题',
  text: {
    text: '秋日设计展',
    transform: [1, 0, 0, 1, 160, 220],
    style: { font: { name: 'MicrosoftYaHei' }, fontSize: 64,
      fillColor: { r: 24, g: 24, b: 24 } },
    paragraphStyle: { justification: 'left' },
  },
};
// 此font名只是夹具候选，执行前枚举确认；缺失必须明确报出。
```

- [x] 用 `readPsd(bytes, {skipLayerImageData:true, skipCompositeImageData:true, skipThumbnail:true})` 查找文字层，断言text原文、层序和数量；缓存canvas及总合成图需由同一份文字布局生成。重复保存读写使用raw image data策略，避免Alpha预乘损伤。
- [ ] 用真实Photoshop打开夹具：将标题改成“秋日创意展”、正文价格改为“¥129.00”，改颜色，保存为新文件再打开；记录实际T图标、内容、坐标、警告、PSD路径和截图。导出不能仅靠ag-psd自己读回验收。
- [x] 若有无法消除的字体/位置/更新问题，执行固定兜底：新增 `integrations/photoshop-poster/export.jsx` 和 `src/core/poster/photoshopPackage.ts`。导出UTF-8 manifest＋RGBA素材，JSX通过Photoshop公开文本对象创建文字并saveAs；文件内容作为数据读取，不用eval、不拼文案为代码。验证同一夹具。先核实Photoshop安装/版本，未安装时显示明确依赖。
- [x] 运行 `node scripts/test-poster-psd.mjs`、`pnpm exec tsc --noEmit`。真实Photoshop检查结果存 `docs/qa/poster-rebuild/psd-roundtrip.md`。PSD脚本需先配置报告说明的 `MOMO_QA_NODE_MODULES`。

**验收门：**至少一条导出路径通过真软件改字回开，否则停止“可编辑PSD”宣传，仅保留预览；先修复这一里程碑，再投入后续UI。

## 任务3：原图OCR与校对数据

**文件：**新建 `src/core/poster/ocr.ts`、`src/core/services/posterLocal.ts`、`src-tauri/src/poster_local.rs`、`tools/poster/worker.py`、`tools/poster/runtime-lock.json`、`scripts/test-poster-ocr.mjs`；在 `src-tauri/src/lib.rs` 注册命令。

**接口：**`recognizePoster(sourcePath: string, signal: AbortSignal): Promise<PosterText[]>`。worker请求为 `{id, operation:'ocr', sourcePath, outputDir}`，JSONL事件为 `{id,type:'progress',message}` 或 `{id,type:'result',texts}` 或 `{id,type:'error',code,message}`。字体枚举命令只返回名称/文件标识，不能向日志写任意文件正文。

- [x] 建立单独受控环境，运行官方PP-OCRv5 CPU最小样例；成功后把Python、Paddle/OCR包版本、官方权重URL/revision和SHA256写入runtime-lock，并建立可重复安装步骤。不能安装到现有ComfyUI Python。CPU方案失败就保留人工文字录入入口，明确标记OCR未安装，不能伪造OCR完成状态。
- [ ] 失败测试至少含小字切片边界、旋转框映射、相同词不同位置不能误去重、源文案与识别冲突、取消后进程退出。

```js
import assert from 'node:assert/strict';
import { resolvePosterCopy } from '../src/core/poster/ocr.ts';
assert.deepEqual(resolvePosterCopy('¥99.00', '¥99.OO'),
  { text: '¥99.00', needsReview: true });
assert.deepEqual(resolvePosterCopy(undefined, '秋日设计展'),
  { text: '秋日设计展', needsReview: true });
```

- [x] `resolvePosterCopy(supplied: string|undefined, recognized: string)` 保留提供文案，否则返回OCR原文待确认；没有百分百可靠OCR自动确认。polygon映射保存原始像素，切片合并根据文字与空间交并比去重，不只比字符串。
- [x] Rust只启动登记的worker可执行文件，用参数数组，不拼shell；取消仅终止所属进程，限时清理本任务临时目录。浏览器预览使用fixture并明确“示例”，不触发桌面命令。
- [ ] 运行 `node --experimental-strip-types scripts/test-poster-ocr.mjs`，以两张2K海报记录CPU耗时；禁止把模型置信度直接称为准确率。

**验收：**原图文字候选可以人工修订；原始/确认文本分开保存；没有GPU模型争用或静默联网识别。

## 任务4：MING接入和输出归属

**文件：**新增 `src/core/poster/ming.ts`、`integrations/ming/poster-layer-binding.json`、`scripts/test-poster-ming.mjs`；修改 `src/core/services/comfy.ts` 的兼容扩展及 `src/core/types.ts` 的输出关联类型。

**接口：**`decomposePoster(job: PosterJob, template: ComfyTemplate, signal: AbortSignal): Promise<PosterLayer[]>`。`ComfyRunResult` 新增可选 `imageOutputs: Array<{nodeId:string; batchIndex:number; src:string; promptId:string}>`，保留原images/texts/videos。其它调用者不依赖新字段。

- [x] 使用 `G:\Project\自动排版\ming-workflow\workflows\05_图片拆层_1024.api.json` 建独立模板副本。绑定LoadImage=4、层数=8.value、层描述=10.value、seed=16.seed、合成输出=21、图层输出=22；实际加载时核对class_type和inputs，不仅凭数字信任。512独立模板也要各自记录hash。
- [x] 针对同次输出21/22顺序颠倒、缺一层、多一层、RGB假透明、同名历史文件、下载失败写失败测试。

```js
import assert from 'node:assert/strict';
import { selectMingLayers } from '../src/core/poster/ming.ts';
const outputs = [
  { nodeId:'21', batchIndex:0, src:'composite', promptId:'p1' },
  { nodeId:'22', batchIndex:1, src:'back', promptId:'p1' },
  { nodeId:'22', batchIndex:0, src:'front', promptId:'p1' },
];
assert.deepEqual(selectMingLayers(outputs, '22', 'p1', 2).map(x=>x.src), ['front','back']);
assert.throws(()=>selectMingLayers(outputs, '22', 'p2', 2), /任务|图层/);
```

- [x] `selectMingLayers(outputs, nodeId, promptId, expectedCount)` 只筛选明确输出节点和prompt，按batchIndex排序，数量和连续编号不符即失败。图层对应语义仍是模型预测，预览中允许改名和顺序，不把序号正确等于内容正确。
- [x] full-frame RGBA用box=[0,0,1,1]，按模板映射获取layerId，不用元素bbox再次缩放。检测前景Alpha、像素尺寸；下载落盘完成前不能把任务标成功。
- [x] 请求明确传 `upstreamImages`、描述和固定seed，并传signal。不得让通用尺寸兜底把最终2048输出要求写入MING拆层输入。
- [ ] 运行 `node --experimental-strip-types scripts/test-poster-ming.mjs`、`node scripts/test-comfy-validation.mjs`、`node scripts/test-comfy-catalog-sync.mjs`。先用已有六层官方示例真实运行，再导入一个用户海报样本。

**验收：**合成图不作为内容层重复叠加；模型输出一一关联；工作流源文件哈希不变；旧ComfyUI节点返回值不变。

## 任务5：遮罩去字与局部补全

**文件：**新增 `src/core/poster/repair.ts`、`scripts/test-poster-repair.mjs`；扩展worker和runtime-lock；复用 `src/core/maskCanvas.ts` 与既有局部编辑交互。

**接口：**`applyRepairMask(original: Uint8ClampedArray, repaired: Uint8ClampedArray, mask: Uint8Array): Uint8ClampedArray`；尺寸校验在调用入口，mask为逐像素0–255单通道。worker增加operation='inpaint'，只接本任务源图/遮罩/输出目录。

- [ ] 写失败测试：遮罩外字节不变、产品保护区优先、半透明边界、空遮罩、文字阴影残留、全画布遮罩拒绝默认运行。

```js
import assert from 'node:assert/strict';
import { applyRepairMask } from '../src/core/poster/repair.ts';
const original = new Uint8ClampedArray([10,20,30,255, 40,50,60,255]);
const repaired = new Uint8ClampedArray([99,99,99,255, 70,80,90,255]);
assert.deepEqual([...applyRepairMask(original,repaired,new Uint8Array([0,255]))],
  [10,20,30,255, 70,80,90,255]);
```

- [x] 先丢弃已确认像素文字层；对图像层仅检查残留文字。生成精细遮罩并开放笔刷；矩形OCR框不能直接成为默认修复面积。重建文字尚未通过时保留原文字外观，切换采用采用一个原子版本操作，防止双字或空字。
- [ ] 纯色/简单渐变复用已有本地能力。复杂区域用LaMa官方最小样例验证独立环境后锁定依赖/权重；未通过时该区域转人工待处理，不自动调用计费模型。工具安装/下载另记来源与校验。
- [x] 修复输出按mask贴回，mask外原图字节保留；对产品Logo保护区从mask中扣除。隐藏内容保留inferred标记；原图回填只在对齐验证通过的可见区域使用。
- [ ] 运行 `node --experimental-strip-types scripts/test-poster-repair.mjs`；真实样本检查细字、浅色字、投影和文字跨产品区域。

**验收：**能清除文字且不改动遮罩外区域；复杂效果不合格必须保留待校对状态。

## 任务6：字体匹配、文字重建与预览

**文件：**新增 `src/core/poster/textLayout.ts`、`scripts/test-poster-text.mjs`；扩展Rust字体枚举；修改 `nodeEdit.ts` 的文字入口分流。

**接口：**`layoutPosterText(text: PosterText, output: PosterSize): Promise<{previewSrc:string; overflow:boolean; issues:PosterIssue[]}>`。数据源只有PosterText，不能从旧预览图反推用户刚输入的字。

- [ ] 失败测试覆盖换行、全角标点、中英空格、字号、旋转、缺字体、长标题溢出、同一块文字重复绘制。输入未确认文案时，导出状态只能为草稿。
- [x] 实现 `fitTextWidth(measure:(size:number)=>number, targetWidth:number, min:number, max:number): number`，有界二分求候选字号；仅在用户选“缩字号”后应用，不自动改变已确认字号。行距、字距与baseline显式计算。

```js
import assert from 'node:assert/strict';
import { fitTextWidth } from '../src/core/poster/textLayout.ts';
assert.ok(Math.abs(fitTextWidth(size=>size*5, 200, 10, 100)-40)<0.1);
```

- [x] 实现字体候选排名，取已安装字体渲染与原文字ROI比较，显示候选而非声称识别到原字体。缺字体改用候选前保留用户选择；不要下载或嵌入未获授权字体。
- [x] 单文字层支持内容、字号、字距、行距、颜色、对齐、旋转、框位置。艺术字保留raster-preserved，不把其“重绘文字”入口改名为原生编辑。
- [x] 文字渲染缓存、PSD text数据、整体合成同时失效/更新；遮罩、纯背景与文字采用状态一致，避免双重文字。使用任务2夹具验证300DPI与72DPI分别输出相同目标像素布局。
- [ ] 运行 `node --experimental-strip-types scripts/test-poster-text.mjs`；普通中文在真实Photoshop回开测量偏移。

**验收：**改字不触发图像模型；MOMO预览与PSD语义同步，换字体/增长文案会提示溢出或差异。

## 任务7：可恢复编排、资产和层序

**文件：**新增 `src/core/poster/pipeline.ts`、`scripts/test-poster-pipeline.mjs`；修改 `src/core/elementSplit.ts` 的新模式入口、`src/core/stores/boardStore.ts`、`src/core/stores/assetStore.ts`；复用 `src/core/runControl.ts`、`src/core/services/assetFiles.ts`。

**接口：**`runPosterStage(job: PosterJob, stage: PosterStage, signal: AbortSignal): Promise<PosterJob>`；所有服务通过参数传递，写store仅在编排/受控应用器中。任务输出暂存采用与正式写入分开。

- [ ] 用fake OCR/MING/修复依赖写失败测试：第4层下载失败保留前三层；切画布结果回原board；改文案只重排字；旧revision完成只能加入候选；同prompt重复回调不重复资产。
- [ ] 实现阶段fingerprint和完成清单。GPU本地单并发租约覆盖MING/修复/超分；OCR CPU可以先行。ComfyUI还可能有外部任务，租约并不等于整卡独占，要核对服务队列。
- [x] 使用jobId作为资产groupId，layerId作为groupSlot，新结果原位替换该slot版本而不覆盖原文件。资产落盘失败时不提交“完成”状态。
- [x] 新建图层组写layerCanvasSize和显式outputSize；posterLayerOrder为Z序真源，模型前→后顺序在此统一转换到底→顶。UI清单改序更新一次历史；普通节点屏幕拖动不改图像坐标。
- [x] 所有新增层作为一次用户可撤销操作。恢复数据不静默重跑模型；失败仅重试未完成阶段。重启后pending任务显示中断，仍保留已有素材和可重新导出能力。
- [x] 运行 `node scripts/test-poster-pipeline.mjs`；该脚本沿用现有esbuild临时打包方式隔离store与Tauri，不连接真实付费服务。

**验收：**一半失败仍可查看已有层；旧工程可正常打开；跨画布/跨重启不串结果。

## 任务8：元素工坊界面、资产组与导出入口

**文件：**新增 `PosterRebuildPanel.tsx`、`posterRebuild.css`；修改 `LayerEditor.tsx`、`nodes/ImageNode.tsx`、`nodes/GroupNode.tsx`；扩展 `scripts/qa/poster-rebuild.tsx`。

**接口：**面板接 `{sourceNodeId:string; onClose:()=>void}`，从当前任务快照驱动UI；每个阶段只有一个主要动作，不直接在组件内调用模型协议。

- [x] 先搭fixture验收页：正常、识别中、缺OCR、缺字体、MING离线、OOM、残字、文字溢出、部分失败、导出完成十种状态。fixture不能自动运行计费流程。
- [x] 图片「元素」打开原元素工坊，新模式入口为“可编辑海报”。保留旧保像素/重绘/平面稿模式。面板步骤采用识别→校对→分层→修复排字→导出；高级参数折叠。
- [x] 画布框选使用原图坐标，Ctrl+滚轮缩放或面板resize后框不能偏移；每个文字项能定位、编辑、撤销。低置信度不是仅用红色表达，附“需核对”文字。
- [x] 导出摘要显示真实可编辑/位图/待校对项数；点击问题定位对应图层。普通预览PDF与可编辑PSD名称分开；输出成功后提供实际文件路径和重新打开。
- [ ] 检查云白/深空蓝/深邃黑、800×600和常用桌面窗口、键盘Tab/Escape、控件拖动隔离、长名称、长文本，不给节点底部塞长篇诊断。
- [ ] 运行 `pnpm exec tsc --noEmit`、`pnpm build`、`node scripts/test-node-controls.mjs`，在实际开发应用内完成一次编辑＋撤销＋导出；记录截图和错误。

**验收：**用户无需进入ComfyUI节点图即可完成校对/运行/编辑；仍可从现有同步入口定位工作流。

## 任务9：运行时Skill、质量报告和发布验收

**文件：**新增 `skills/poster-reconstruction/SKILL.md`、`src/core/poster/skillContract.ts`、`scripts/test-poster-skill.mjs`、`quality-baseline/poster-rebuild/manifest.json`、`docs/qa/poster-rebuild/acceptance.md`；更新README路线图与AGENTS的真实现状。

**接口：**`validatePosterPlan(raw: unknown, confirmedCopy: string[]): {ok:boolean; errors:string[]}`。模型可返回JSON文本，专用parser解析；不改 `runSkill` 的文本输出兼容边界，不新增SKILL_CONTEXTS。

- [x] Skill正文使用规格§11的逐条约束，context='poster.layout'，只在本次任务绑定并保存hash。运行规则不得授权写入、扣费或覆盖确认文案；遵守现有能力信封。
- [x] 校验有限坐标、归一化范围、唯一id、每段确认文案只出现一次、背景最后、总层数2–6。负例须返回明确字段，不由LLM自动修正确认文案。

```js
import assert from 'node:assert/strict';
import { validatePosterPlan } from '../src/core/poster/skillContract.ts';
const bad = {layers:[{id:'a',role:'text',box:[0,0,1,1],text:'新春'}]};
assert.equal(validatePosterPlan(bad,['秋日']).ok,false);
```

- [ ] 建立20张标注海报验收集，按规格§10分组，记录使用许可、真实文案、人工文字框、保护区和元素清单；开发调参样例与验收集隔离。OCR CER使用Unicode字符计数并保留空格/标点规则，不用人为纠错后的结果代替原始OCR。
- [ ] 报告每张的失败项、人工修改次数、OCR原始CER、导出逐字一致率、文字框偏移、图层完整性、残字、字体替代、Alpha、重建来源和任务耗时。不得只展示最漂亮的成功样例。
- [ ] 在本机分别做2040和2048完整链各3次，记录冷/热启动；普通文字PSD必须Photoshop回开改字保存再开。显存接近满载时复测取消/恢复，不强行同时加载全部GPU模型。
- [ ] 运行全部本任务脚本以及 `node scripts/test-comfy-validation.mjs`、`node scripts/test-comfy-catalog-sync.mjs`、`node scripts/test-image-continuity.mjs`、`node scripts/test-node-controls.mjs`、`pnpm build`。仅对新增Rust模块跑 `cargo test --manifest-path src-tauri/Cargo.toml poster_local`；不因方案文档创建运行这些耗时测试。
- [ ] 将真实结果写入acceptance，更新AGENTS里“文字仍为位图”的描述为分模式事实；未通过范围仍标位图或实验，不能先写完成再补测试。

**发布门：**支持范围满足规格全部验收门；真实PSD未通过则不发布“可编辑文字”能力；原始OCR未达门槛则以“必须人工校对”模式交付，不伪造精度数字。

## 可选阶段D：Photoshop PDF

仅在用户确实需要PDF而非PSD时启用。在任务2已验证的Photoshop导出适配器中加入“保存Photoshop编辑能力”的PDF选项，固定母版仍为PSD。用同一夹具在Photoshop回开修改；另外在常用PDF阅读器检查视觉，不把阅读器能显示当作可编辑验收。没有Photoshop时仅提供明确标注的扁平预览PDF，不声称分层PDF具备原生文字编辑。实施此阶段前读取当时可用的PDF skill，检查其字体和渲染验收要求。

## 本轮方案自审

- [x] 代码现状已核对：已有像素PSD、无原生文字写入；uxp-bridge属于Premiere。
- [x] 已区分现有实测、待建能力、目标门槛；没有给出虚构准确率。
- [x] 已覆盖MING输出节点关联、全幅RGBA定位、三坐标系、DPI、旧倍率、稳定Z序。
- [x] 已覆盖源文件只读、字体缺失、真实Alpha、残字、保护区域、失败保留、取消和画布隔离。
- [x] 已将相关skills落实为数据校验、任务顺序、UI约束与实际软件验收。
- [x] 本轮仅写设计与计划；实施依赖明确，模型版本锁定是兼容性任务的验收产物，不是已完成部署。

上述建议为原方案历史记录；后续实施已经接通全链，剩余验收项目以 acceptance.md 为准。
