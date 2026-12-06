# MOMO 对标 LibTV 升级与 1:1 宿主软件自动化还原排版 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `codex/momo-workbench` 分支上实现「参考图 1:1 矢量优先 + 高清位图重绘超分 + Photoshop 原生智能对象 + 3mm 出血 / 5mm 安全线控制 + PS/CDR/AI 双通道自动化还原排版」，并同步补齐对标 LibTV 的自由一键海报、非模态画板图层舞台、超分双语义模式/宫格选格超分与助手 `@芯片` 交互。

**Architecture:** 采用两波无文件冲突的模块化分层架构：Wave 1 并行构建四大零耦合底座（`layoutReplica` 几何与分类求解核、`psdSmartCodec` 智能对象与出血参考线 PSD 编码器、`src-tauri` 与 `apps/local-bridge` 双端同源的 Rust 宿主 COM/JSX 排版桥、以及超分双模式/宫格选格/自由出血海报纯逻辑核）；Wave 2 并行构建跨通道（内置无损桥 + 外部 PS/CDR/AI MCP）全链路编排器与按需 `React.lazy` 分包的画布抽屉、非模态图层舞台及助手/标题栏交互，最后统一执行 M1–M6 双端同步与 `< 2,000,000` 字节主包门禁验收。

**Tech Stack:** TypeScript 5.8, React 19, Zustand 5, `@xyflow/react` 12, `ag-psd` 31.0.2, Tauri v2, Rust 2021 (`serde`, `image`, Windows COM / ExtendScript `.jsx` / VBScript), Node ESM 测试套件。

**Spec:** `docs/superpowers/specs/2026-12-06-momo-libtv-upgrade-and-1to1-host-layout-design.md`（辅参调研：`docs/superpowers/specs/2026-12-06-libtv-vs-momo-research.md`，工作台总纲：`docs/superpowers/plans/2026-12-04-momo-all-in-one-workbench.md`）

## Global Constraints

- **分支与目录约束**：全部代码仅在 `G:/Project/momo-wt/momo-workbench`（`codex/momo-workbench` 分支）或其派生子 worktree 中实施，严禁触碰 `G:/Project/momo智能画布`（`codex/poster-tools` 主仓）。
- **严禁提交/推送/拉起软件**：严禁执行 `git commit`、`git push`；自动化测试严禁擅自弹窗启动用户的桌面版 MOMO、Photoshop、CorelDRAW 或 Illustrator 进程（宿主脚本生成与协议解析走纯离线验证，真机宿主执行仅在用户显式触发或已授权测试桩下运行）。
- **双端同源硬性门禁（M1–M4）**：凡在 `src-tauri/src/` 新增的宿主排版检测与执行模块，必须在同一轮通过 `#[path]` 同步接入 `apps/local-bridge/src/` 并通过两端 `cargo test`；前端禁止新增绕过 `src/platform/` 的裸 `@tauri-apps/*` 调用。
- **主包体积与系统词预算**：桌面端与 Web 端（`VITE_APP_MODE=web`）构建的主入口 JS 必须严格 `< 2,000,000` 字节（`node scripts/test-p18-w4-bundle.mjs`），所有新建重型面板（`ReplicaLayoutDrawer`、`InlineLayerStage`）必须使用 `React.lazy` 动态引入；创作助手新增工具描述须保证 `node scripts/test-capability-meta.mjs`（系统词增量 `≤ 1,200` 字）通过。
- **Photoshop 智能对象与 `ag-psd` 参考线铁律**：内置 PS 脚本与增强 PSD 写出器必须保留**嵌入型智能对象（Embedded Smart Object）**，严禁调用 `rasterizeLayer` 栅格化；向 `ag-psd` `gridAndGuidesInformation.guides` 写入 `location` 时**直接传像素坐标 `px`**（`ag-psd` 内部已自行乘除 `32`，外部禁止重复乘 `32`）。

---

## File Structure Map

- **Wave 1（4 路零重叠并发）**：
  - **Task 1 (`w1a-replica-core`)**：
    - Create: `src/core/layoutReplica/types.ts`
    - Create: `src/core/layoutReplica/classifier.ts`
    - Create: `src/core/layoutReplica/bleedSolver.ts`
    - Create: `src/core/layoutReplica/reviewDiff.ts`
    - Create: `src/core/layoutReplica/index.ts`
    - Test: `scripts/test-layout-replica-core.mjs`
  - **Task 2 (`w1b-psd-smart-bleed`)**：
    - Create: `src/core/psdSmartCodec.ts`
    - Test: `scripts/test-psd-smart-bleed.mjs`
  - **Task 3 (`w1c-rust-host-bridge`)**：
    - Create: `src-tauri/src/host_layout/mod.rs`
    - Create: `src-tauri/src/host_layout/photoshop.rs`
    - Create: `src-tauri/src/host_layout/coreldraw.rs`
    - Create: `src-tauri/src/host_layout/illustrator.rs`
    - Modify: `src-tauri/src/export.rs`（增加 `.cdr` 转 SVG/PNG 预览读取函数）
    - Modify: `src-tauri/src/lib.rs`（挂载 `mod host_layout` 与 Tauri commands）
    - Create: `apps/local-bridge/src/host_layout.rs`
    - Modify: `apps/local-bridge/src/main.rs`（开放 `"host_layout_detect"` 与 `"host_layout_execute"` RPC）
  - **Task 4 (`w1d-upscale-poster-core`)**：
    - Create: `src/core/upscaleModes.ts`
    - Create: `src/core/gridSelectUpscale.ts`
    - Create: `src/core/poster/freePosterSpec.ts`
    - Test: `scripts/test-free-poster-and-grid-upscale.mjs`
- **Wave 2（3 路零重叠并发，依赖 Wave 1 完成）**：
  - **Task 5 (`w2a-replica-orchestrator`)**：
    - Create: `src/platform/hostLayout.ts`
    - Modify: `src/platform/index.ts`
    - Create: `src/core/hostLayout/mcpAdapter.ts`
    - Create: `src/core/hostLayout/assetGenerator.ts`
    - Create: `src/core/hostLayout/orchestrator.ts`
    - Create: `src/core/assistantReplica.ts`
    - Modify: `src/core/capability/builtin.ts`
    - Test: `scripts/test-host-layout-orchestrator.mjs`
  - **Task 6 (`w2b-canvas-replica-stage-ui`)**：
    - Create: `src/modules/canvas/ReplicaLayoutDrawer.tsx`
    - Create: `src/modules/canvas/InlineLayerStage.tsx`
    - Create: `src/modules/canvas/replicaLayout.css`
    - Modify: `src/modules/canvas/NodeEditMenu.tsx`
    - Modify: `src/modules/canvas/nodes/GroupNode.tsx`
    - Test: `scripts/test-replica-stage-ui.mjs`
  - **Task 7 (`w2c-workbench-agent-ux`)**：
    - Create: `src/modules/agent/AgentMentionChips.tsx`
    - Create: `src/modules/agent/ContextCompactBar.tsx`
    - Modify: `src/modules/agent/AgentPanel.tsx`
    - Modify: `src/modules/shell/Titlebar.tsx`
    - Modify: `src/modules/canvas/EnhanceLocalNode.tsx`
    - Test: `scripts/test-workbench-agent-ux.mjs`

---

### Task 1: 1:1 版式逆向解构、四路分类器与 3mm 出血 / 5mm 安全线求解核 (`w1a-replica-core`)

**Files:**
- Create: `src/core/layoutReplica/types.ts`
- Create: `src/core/layoutReplica/classifier.ts`
- Create: `src/core/layoutReplica/bleedSolver.ts`
- Create: `src/core/layoutReplica/reviewDiff.ts`
- Create: `src/core/layoutReplica/index.ts`
- Test: `scripts/test-layout-replica-core.mjs`

**Interfaces:**
- Consumes: 无外部 Store 依赖（纯 TypeScript 模块）
- Produces:
  - `ReplicaPageSpec`, `MmRect`, `ReplicaFill`, `ReplicaElement`, `LayoutBlueprint`, `BleedAdjustment`, `PreflightWarning`, `ReplicaAlignmentReport`
  - `PAGE_PRESETS: Record<PagePresetId, Omit<ReplicaPageSpec, 'bleedMm' | 'safeMm' | 'dpi' | 'colorMode'>>`
  - `createDefaultPageSpec(presetId?: PagePresetId, overrides?: Partial<ReplicaPageSpec>): ReplicaPageSpec`
  - `mmToPx(mm: number, dpi: number): number` & `pxToMm(px: number, dpi: number): number`
  - `computeCanvasPixelBoxes(page: ReplicaPageSpec): { totalWidthPx: number; totalHeightPx: number; trimWidthPx: number; trimHeightPx: number; bleedPx: number; safePx: number }`
  - `classifyElementRoute(candidate: RawDetectedElement, stats?: PatchPixelStats): ReplicaElement['kind']`
  - `solveBleedAndSafeConstraints(blueprint: LayoutBlueprint): { blueprint: LayoutBlueprint; adjustments: BleedAdjustment[]; warnings: PreflightWarning[] }`
  - `evaluateReplicaAlignment(refRgba: Uint8ClampedArray, renderedRgba: Uint8ClampedArray, width: number, height: number): ReplicaAlignmentReport`

- [ ] **Step 1: 编写失败测试 `scripts/test-layout-replica-core.mjs`**

```js
import assert from 'node:assert/strict';
import {
  createDefaultPageSpec,
  mmToPx,
  computeCanvasPixelBoxes,
  classifyElementRoute,
  solveBleedAndSafeConstraints,
  evaluateReplicaAlignment,
} from '../src/core/layoutReplica/index.ts';

// 1. 默认印刷出血 3mm + 安全线 5mm + 300DPI 换算
const a4 = createDefaultPageSpec('a4-portrait');
assert.equal(a4.trimWidthMm, 210);
assert.equal(a4.trimHeightMm, 297);
assert.equal(a4.bleedMm, 3);
assert.equal(a4.safeMm, 5);
assert.equal(a4.dpi, 300);

const boxes = computeCanvasPixelBoxes(a4);
assert.equal(boxes.bleedPx, mmToPx(3, 300)); // 35px
assert.equal(boxes.safePx, mmToPx(5, 300));  // 59px
assert.equal(boxes.totalWidthPx, boxes.trimWidthPx + 2 * boxes.bleedPx);

// 2. 四路分类路由：纯色圆角矩形走 parametric-vector，Logo 走 svg-vector，高纹理主体走 smart-bitmap，文字走 editable-text
assert.equal(classifyElementRoute({ role: 'decor', suggestedKind: 'svg-vector', shapeHint: 'round-rect' }, { uniqueColorRatio: 0.01, gradientSmoothness: 0.96, edgeDensity: 0.04 }), 'parametric-vector');
assert.equal(classifyElementRoute({ role: 'logo', suggestedKind: 'svg-vector' }, { uniqueColorRatio: 0.08, gradientSmoothness: 0.7, edgeDensity: 0.18 }), 'svg-vector');
assert.equal(classifyElementRoute({ role: 'subject', suggestedKind: 'svg-vector' }, { uniqueColorRatio: 0.62, gradientSmoothness: 0.25, edgeDensity: 0.44 }), 'smart-bitmap');
assert.equal(classifyElementRoute({ role: 'text', text: '限时特惠' }), 'editable-text');

// 3. 出血外扩与安全区内聚求解：贴边背景外扩至 -3mm，贴边标题自动内推至 >= +5mm 安全区
const solved = solveBleedAndSafeConstraints({
  id: 'bp_1',
  page: a4,
  elements: [
    {
      id: 'bg_1', name: '主背景', kind: 'parametric-vector', role: 'background', zIndex: 0, visible: true,
      boxMm: { xMm: 0.5, yMm: 0, widthMm: 209.2, heightMm: 297 },
      shape: 'rect', fill: { type: 'solid', colorHex: '#121826' },
    },
    {
      id: 'txt_1', name: '贴边标题', kind: 'editable-text', role: 'text', zIndex: 2, visible: true,
      boxMm: { xMm: 1.2, yMm: 2.0, widthMm: 80, heightMm: 14 },
      text: '年度盛典', fontPostScriptName: 'MicrosoftYaHei-Bold', fontFamily: 'Microsoft YaHei',
      fontSizePt: 36, lineHeightRatio: 1.2, letterSpacingEm: 0, colorHex: '#FFFFFF', align: 'left', rotationDeg: 0,
    },
  ],
});
const bgOut = solved.blueprint.elements.find(e => e.id === 'bg_1');
assert.deepEqual(bgOut.boxMm, { xMm: -3, yMm: -3, widthMm: 216, heightMm: 303 });
const txtOut = solved.blueprint.elements.find(e => e.id === 'txt_1');
assert.equal(txtOut.boxMm.xMm, 5);
assert.equal(txtOut.boxMm.yMm, 5);
assert.ok(solved.adjustments.length >= 2);

// 4. 1:1 叠图对齐评估
const ref = new Uint8ClampedArray(16 * 16 * 4).fill(200);
const cur = new Uint8ClampedArray(16 * 16 * 4).fill(200);
const rep = evaluateReplicaAlignment(ref, cur, 16, 16);
assert.equal(rep.meanAbsDiff, 0);
assert.equal(rep.similarityScore, 1);
console.log('PASS test-layout-replica-core');
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --experimental-strip-types scripts/test-layout-replica-core.mjs`
Expected: FAIL（`Cannot find module '../src/core/layoutReplica/index.ts'`）

- [ ] **Step 3: 实现 `src/core/layoutReplica/{types,classifier,bleedSolver,reviewDiff,index}.ts`**

核心实现要点：
1. `types.ts` 定义 `PAGE_PRESETS`（`a4-portrait: 210×297`、`a4-landscape: 297×210`、`poster-60x90cm: 600×900`、`rollup-80x180cm: 800×1800`、`social-1080x1440: 91.44×121.92`、`custom: 210×297`），`createDefaultPageSpec` 默认 `{ bleedMm: 3, safeMm: 5, dpi: 300, colorMode: 'RGB' }` 并校验尺寸正数范围。
2. `classifier.ts` 实现确定性防呆：
   - 凡 `role === 'text'` 或含非空 `text` 归入 `'editable-text'`；
   - 凡带 `shapeHint`（`'rect'|'round-rect'|'ellipse'|'line'|'pill'`）且像素统计满足低色彩复杂度（`uniqueColorRatio <= 0.05 && gradientSmoothness >= 0.85`）强制归入 `'parametric-vector'`；
   - 凡高频连续色调（`uniqueColorRatio >= 0.35 || (edgeDensity >= 0.30 && gradientSmoothness <= 0.45)`）强制归入 `'smart-bitmap'`，防止摄影图硬描摹出碎锚点；
   - 其余扁平图形/Logo 归入 `'svg-vector'`。
3. `bleedSolver.ts` 实现：
   - 边缘吸附阈值 `edgeSnapMm = Math.max(blueprint.page.trimWidthMm * 0.015, pxToMm(12, blueprint.page.dpi))`；
   - `role === 'background'` 或贴边装饰的四边若距 Trim 边界 `[0, trimWidthMm]` / `[0, trimHeightMm]` 小于等于 `edgeSnapMm`，当 `bleedMm > 0` 时将该边延伸至 `-bleedMm` 或 `trim + bleedMm`，写入 `BleedAdjustment`（`reason: 'extend-to-bleed'`）；
   - `kind === 'editable-text'`、`role === 'logo'` 或未贴边前景主体，强制钳制至 `[safeMm, trimWidthMm - safeMm]` 与 `[safeMm, trimHeightMm - safeMm]`：若 `widthMm <= trimWidthMm - 2*safeMm`，左越界则令 `xMm = safeMm`，右越界则令 `xMm = trimWidthMm - safeMm - widthMm`（垂直同理），写入 `BleedAdjustment`（`reason: 'pull-into-safe-zone'`）；若元素自身宽/高超出安全框净宽，保留居中并输出 `PreflightWarning`（`code: 'ELEMENT_EXCEEDS_SAFE_BOX'`）。
4. `reviewDiff.ts` 按 `4×4` 网格统计 RGB 通道平均绝对误差 `meanAbsDiff`、最大块误差 `worstCellDiff`、`similarityScore = Math.max(0, 1 - meanAbsDiff / 255)`，并列出误差 `> 18` 的网格坐标供微调。

- [ ] **Step 4: 运行测试与类型检查确认全绿**

Run: `node --experimental-strip-types scripts/test-layout-replica-core.mjs && pnpm exec tsc --noEmit`
Expected: PASS

---

### Task 2: 工业级 PSD 智能对象、矢量形状与出血参考线编码器 (`w1b-psd-smart-bleed`)

**Files:**
- Create: `src/core/psdSmartCodec.ts`
- Test: `scripts/test-psd-smart-bleed.mjs`

**Interfaces:**
- Consumes: `ag-psd` (`writePsd`, `readPsd`, `Psd`, `Layer`, `LinkedFile`, `BezierPath`), `ReplicaPageSpec`（或兼容字段 `{ trimWidthMm, trimHeightMm, bleedMm, safeMm, dpi }`）
- Produces:
  - `SmartPsdGuide = { location: number; direction: 'horizontal' | 'vertical'; kind: 'trim' | 'safe' }`
  - `SmartPsdLayerInput`（支持 `'vector-shape' | 'smart-object' | 'editable-text' | 'pixel'` 四种层输入）
  - `buildPageGuidesPx(page: { trimWidthPx: number; trimHeightPx: number; bleedPx: number; safePx: number }): SmartPsdGuide[]`
  - `buildSmartPsd(input: SmartPsdInput): Promise<{ bytes: Uint8Array; manifest: SmartPsdManifest }>`
  - `verifySmartPsdBytes(bytes: Uint8Array, manifest: SmartPsdManifest): Promise<{ passed: boolean; checks: Array<{ rule: string; passed: boolean; evidence: string }> }>`

- [ ] **Step 1: 编写失败测试 `scripts/test-psd-smart-bleed.mjs`**

测试覆盖：
1. `bleedPx = 35, safePx = 59, trim = 400×600`（总画布 `470×670`）生成 8 条参考线，读回后 `psd.imageResources.gridAndGuidesInformation.guides` 的 `location` 精确等于 `[35, 435, 35, 635, 94, 376, 94, 576]`（验证未发生 32 倍率错位）；
2. 写入 1 个纯色圆角矩形 `vector-shape` 层、1 个内嵌 UTF-8 `.svg` 的 `smart-object`（`placedLayer.type === 'vector'`）层、1 个内嵌高分 `.png` 的 `smart-object`（`placedLayer.type === 'raster'`）层、1 个 `editable-text` 文字层；
3. 调用 `verifySmartPsdBytes` 读回校验：`psd.linkedFiles` 包含 2 个内嵌文件且原始字节 SHA-256 完全匹配，`placedLayer.transform` 8 个坐标点与目标矩形四角精确一致，`vectorMask.paths.length === 1`。

- [ ] **Step 2: 运行测试确认失败**

Run: `node --experimental-strip-types scripts/test-psd-smart-bleed.mjs`
Expected: FAIL（模块尚未创建）

- [ ] **Step 3: 实现 `src/core/psdSmartCodec.ts`**

核心实现要点：
1. **参考线写入**：`guides` 数组中 `location` 直接存像素坐标（整数 `px`），`ag-psd` 写出器会自动乘 `32` 写入 1032 资源块，读回时自动除 `32` 还原。
2. **智能对象写入**：
   - 使用确定性/随机 UUID 格式字符串（如 `'a1b2c3d4-e5f6-4789-8abc-def012345678'`）作为 `linkedFile.id` 与 `layer.placedLayer.id`；
   - `linkedFiles.push({ id, name: fileName, type: kind === 'svg' ? 'svg ' : 'png ', data: new Uint8Array(rawBytes) })`；
   - `layer.placedLayer = { id, type: kind === 'svg' ? 'vector' : 'raster', pageNumber: 1, totalPages: 1, width: intrinsicWidth, height: intrinsicHeight, transform: [left, top, right, top, right, bottom, left, bottom] }`；
   - 同时为该层填充尺寸为 `(right - left) × (bottom - top)` 的 `imageData` 预览像素，确保在任何快速看图器与 Photoshop 缩略图中立即可见。
3. **矢量形状层写入**：
   - `ag-psd` 的 `BezierKnot.points` 采用相对文档总宽高 `[0..1]` 归一化坐标 `[prevY, prevX, anchorY, anchorX, nextY, nextX]`（注意 `ag-psd` 路径点顺序：先核对或通过单测验证 `writePsd -> readPsd` 往返一致性，构造闭合 4 节点矩形或 8 节点圆角矩形/4 节点椭圆 `BezierPath`），配 `vectorFill: { type: 'color', color: { r, g, b } }` 或线性渐变，同时提供同框 `imageData` 光栅缓存。
4. **读回核验**：`readPsd(bytes, { useImageData: true, skipLinkedFilesData: false, skipThumbnail: true })`，逐项比对 `guides`、`linkedFiles` SHA-256、`placedLayer.transform`、`vectorMask` 与 `text`。

- [ ] **Step 4: 运行新旧 PSD 测试确认零回归**

Run: `node --experimental-strip-types scripts/test-psd-smart-bleed.mjs && node scripts/test-canvas-psd-layers.mjs`
Expected: PASS

---

### Task 3: 双端同源三大宿主软件（PS / CDR / AI）无损排版桥与 `.cdr` 预览导入 (`w1c-rust-host-bridge`)

**Files:**
- Create: `src-tauri/src/host_layout/mod.rs`
- Create: `src-tauri/src/host_layout/photoshop.rs`
- Create: `src-tauri/src/host_layout/coreldraw.rs`
- Create: `src-tauri/src/host_layout/illustrator.rs`
- Modify: `src-tauri/src/export.rs`
- Modify: `src-tauri/src/lib.rs`
- Create: `apps/local-bridge/src/host_layout.rs`
- Modify: `apps/local-bridge/src/main.rs`

**Interfaces:**
- Consumes: JSON 序列化的 `HostLayoutJob`（对应 `LayoutBlueprint` 落盘后的本地素材路径清单 + 输出目标文件路径 + 预览 PNG 输出路径）
- Produces:
  - Rust 结构体：`HostAppsStatus { photoshop: bool, coreldraw: bool, illustrator: bool }`、`HostLayoutJob`、`HostLayoutResult { target_app: String, document_path: String, preview_png_path: Option<String>, bytes: u64, warnings: Vec<String> }`
  - Tauri commands：`host_layout_detect() -> HostAppsStatus`、`host_layout_execute(job: HostLayoutJob) -> Result<HostLayoutResult, String>`、`import_cdr_preview(cdr_path: String, out_svg_path: String) -> Result<ExportResult, String>`
  - Local Bridge RPC（`apps/local-bridge/src/main.rs`）：`CAPABILITIES` 新增 `"host_layout_detect"` 与 `"host_layout_execute"`，`/api/rpc` 同源分发至 `host_layout::detect_host_apps()` 与 `host_layout::execute_host_layout()`。

- [ ] **Step 1: 在 `src-tauri/src/host_layout/` 编写单元测试（脚本生成、参数转义与防注入/防栅格化断言）**

在 `mod.rs`、`photoshop.rs`、`coreldraw.rs`、`illustrator.rs` 的 `#[cfg(test)]` 中编写离线纯逻辑测试（不启动任何宿主 GUI 软件）：
1. 断言 `photoshop::build_jsx_script(&manifest_path)` 生成的 ExtendScript：
   - 包含 `app.documents.add`（尺寸含 `2 * bleedPx`、分辨率 `dpi`）；
   - 包含 `doc.guides.add` 写入裁切与安全参考线；
   - 包含 `stringIDToTypeID("placeEvent")` 置入 SVG/PNG 智能对象并计算边界缩放；
   - **严格断言脚本全文不包含 `rasterizeLayer` 或 ` Layer.rasterize` 调用**！
2. 断言 `coreldraw::build_vbs_script(&manifest_path)` 生成的 VBScript：
   - 设置毫米单位 `cdrMillimeter = 4`、页面 `Bleed`、辅助线图层、四层结构（背景/矢量/位图/文字）、`ImportEx` 导入 SVG 与 300DPI PNG、导出预览 PNG，且异常退出恢复 `Optimization` / `Visible` 状态。
3. 断言 `illustrator::build_jsx_script(&manifest_path)` 生成的 ExtendScript：
   - 建立精确 `pt`（`mm * 72.0 / 25.4`）画板、出血参考框、导入可编辑 SVG `pageItems`、嵌入位图与 `textFrames`。
4. 断言路径校验拒绝空路径、相对路径、超长路径或覆盖已存在的非本次临时文件。

- [ ] **Step 2: 运行 `cargo test` 验证测试编译与执行**

Run: `cargo test --manifest-path src-tauri/Cargo.toml host_layout::`
Expected: 先红后绿

- [ ] **Step 3: 实现 `src-tauri/src/host_layout/*`、扩展 `export.rs`（`.cdr` 导入 SVG）并同步接入 `apps/local-bridge`**

核心实现要点：
1. 注册表无创探测：`HKCR\Photoshop.Application`、`HKCR\CorelDRAW.Application`（同时兼容探测 `HKCR\CorelDRAW.Application.24`）、`HKCR\Illustrator.Application`——只执行 `reg query`，**严禁启动任何 `.exe`**。
2. 独立原子忙闲锁：`PS_LAYOUT_BUSY`、`CDR_LAYOUT_BUSY`、`AI_LAYOUT_BUSY`，超时仅终止本次 `cscript.exe` 子进程，绝不调用 `app.Quit()` 关闭用户的宿主软件，也绝不关闭非本次新建的用户文档。
3. `apps/local-bridge/src/host_layout.rs` 使用 `#[path = "../../../src-tauri/src/host_layout/mod.rs"] mod inner;` 同源共享，避免双份代码漂移（严格满足 **M1 门禁**）。

- [ ] **Step 4: 双端 Rust 编译与单元测试全绿验证**

Run: `cargo test --manifest-path src-tauri/Cargo.toml host_layout:: && cargo test --manifest-path apps/local-bridge/Cargo.toml`
Expected: PASS（两端 0 错误通过）

---

### Task 4: 超分双语义档位、宫格选格一键超分与自由一键出血海报规划核 (`w1d-upscale-poster-core`)

**Files:**
- Create: `src/core/upscaleModes.ts`
- Create: `src/core/gridSelectUpscale.ts`
- Create: `src/core/poster/freePosterSpec.ts`
- Test: `scripts/test-free-poster-and-grid-upscale.mjs`

**Interfaces:**
- Consumes: `src/core/enhanceEstimate.ts`（如有纯估算工具）、纯几何/图像裁剪计算
- Produces:
  - `UpscaleSemanticMode = 'fidelity-hd' | 'more-detail'`
  - `UpscaleModeConfig = { mode: UpscaleSemanticMode; scale: 2 | 4; detailWeight: number; autoTriggerBelowDpi?: number }`
  - `resolveUpscaleExecutionPlan(cfg: UpscaleModeConfig, caps: { hasVosr: boolean; hasLocalSr: boolean; hasModelRedraw: boolean }): { engine: 'local' | 'vosr' | 'model'; denoiseStrength: number; blendOriginalRatio: number; summaryLabel: string }`
  - `needsPrintSuperResolution(naturalW: number, naturalH: number, targetWidthMm: number, targetHeightMm: number, targetDpi?: number): { needed: boolean; currentEffectiveDpi: number; recommendedScale: 1 | 2 | 4 }`
  - `computeGridCellCropRects(imageW: number, imageH: number, rows: number, cols: number, selectedIndices: number[], trimGutterPx?: number): Array<{ cellIndex: number; row: number; col: number; x: number; y: number; width: number; height: number }>`
  - `FreePosterSpec` & `validateFreePosterSpec(raw: unknown): FreePosterSpec` & `adaptFreePosterAspect(spec: FreePosterSpec, targetAspect: '3:4' | '9:16' | '1:1' | '16:9'): FreePosterSpec`

- [ ] **Step 1: 编写失败测试 `scripts/test-free-poster-and-grid-upscale.mjs`**

测试覆盖：
1. `fidelity-hd` 默认优先映射本地免额 `PULSE v0.4.1`（`engine: 'local'`, `blendOriginalRatio: 0`）；`more-detail`（如 `detailWeight = 0.65`）优先映射 `vosr` 或受控重绘并计算回融比例，标签清晰区分「原图超清 · 2x/4x」与「更多细节 · 65%」；
2. `needsPrintSuperResolution(600, 600, 120, 120, 300)` 计算当前有效 DPI 约 `127 < 300`，返回 `{ needed: true, recommendedScale: 4 }`；若已是 `2000×2000` 则返回 `{ needed: false, recommendedScale: 1 }`；
3. `computeGridCellCropRects(2048, 2048, 3, 3, [0, 4, 8], 2)` 精确裁出九宫格第 1、5、9 格并扣除宫格分割白线容差，拒绝越界格子索引；
4. `validateFreePosterSpec` 支持**零预设资产**（纯一句话生成 AI 主视觉 + SVG 装饰 + 可编辑标题/副标/卖点文案）且默认携带 `bleedMm: 3, safeMm: 5`，`adaptFreePosterAspect` 可将 `3:4` 海报智能重排为 `16:9` 横版且所有文字与 Logo 仍严格落在各自安全框内。

- [ ] **Step 2: 运行测试确认失败**

Run: `node --experimental-strip-types scripts/test-free-poster-and-grid-upscale.mjs`
Expected: FAIL

- [ ] **Step 3: 实现 `upscaleModes.ts`、`gridSelectUpscale.ts`、`poster/freePosterSpec.ts`**

- [ ] **Step 4: 运行测试与 `tsc --noEmit` 确认通过**

Run: `node --experimental-strip-types scripts/test-free-poster-and-grid-upscale.mjs && pnpm exec tsc --noEmit`
Expected: PASS

---

### Task 5: 1:1 自动排版全链路编排器、MCP 双通道融合与助手直达能力 (`w2a-replica-orchestrator`)

**Files:**
- Create: `src/platform/hostLayout.ts`
- Modify: `src/platform/index.ts`
- Create: `src/core/hostLayout/mcpAdapter.ts`
- Create: `src/core/hostLayout/assetGenerator.ts`
- Create: `src/core/hostLayout/orchestrator.ts`
- Create: `src/core/assistantReplica.ts`
- Modify: `src/core/capability/builtin.ts`
- Test: `scripts/test-host-layout-orchestrator.mjs`

**Interfaces:**
- Consumes:
  - Task 1 (`layoutReplica/*`)
  - Task 2 (`psdSmartCodec.ts`)
  - Task 3 (`host_layout_detect` / `host_layout_execute` 经 `src/platform/hostLayout.ts`)
  - Task 4 (`needsPrintSuperResolution`, `FreePosterSpec`)
  - 现有模块：`src/platform/env.ts`、`src/platform/localBridgeClient.ts`、`src/core/capability/mcp.ts`、`src/core/mediaPromptRules.ts`
- Produces:
  - `src/platform/hostLayout.ts`：`detectHostLayoutApps(): Promise<HostAppsStatus>`、`executeHostLayoutJob(job: HostLayoutJob): Promise<HostLayoutResult>`（桌面端走 Tauri IPC，Web 云端走 `invokeLocalBridge('host_layout_detect' | 'host_layout_execute', ...)`，无算力桥时优雅回退离线智能对象 `.psd` / `.svg`）
  - `src/core/hostLayout/mcpAdapter.ts`：识别已挂载的外部 `photoshop`、`coreldraw`、`illustrator` MCP 工具并构建安全的双通道路由（`channel: 'auto' | 'native-com' | 'mcp' | 'offline-file'`；当走外部 `ps-mcp` 时自动规避会栅格化图层的 `place_image`）
  - `src/core/hostLayout/assetGenerator.ts`：为 `svg-vector` 元素调用 `fine-vector (inkvec)` 或 `llm-svg` 生成干净 SVG；为 `smart-bitmap` 元素生成遵循 `mediaPromptRules.ts` 的纯画面重绘提示词并按 `needsPrintSuperResolution` 自动串联本地 `PULSE v0.4.1` 4× 超分补足 300DPI
  - `src/core/hostLayout/orchestrator.ts`：`runOneToOneLayoutReplica(options: ReplicaRunOptions): Promise<ReplicaRunOutcome>`（串联：① VLM 解构 + `classifyElementRoute` 二次校验 → ② 并行生成矢量/超分位图素材 → ③ `solveBleedAndSafeConstraints` 修正 3mm 出血与 5mm 安全线 → ④ 双通道交付至 PS/CDR/AI 或智能对象 PSD → ⑤ 若有导回 `.preview.png`，调用 `evaluateReplicaAlignment` 做最多 2 轮坐标/字号微调闭环）
  - `src/core/assistantReplica.ts`：注册压缩描述的直达能力 `canvas.replica_layout` 与自由海报能力 `canvas.create_poster` 至 `capability/builtin.ts`（确保 `test-capability-meta.mjs` 的 `≤ 1,200` 字系统词增量预算严格达标）

- [ ] **Step 1: 编写失败测试 `scripts/test-host-layout-orchestrator.mjs`**

测试覆盖（使用注入的 mock VLM / 生图 / 宿主桩，不发起付费请求、不弹窗拉起软件）：
1. 输入一张带贴边深色底图、左上角扁平 Logo、中间摄影产品主体、底部贴边促销标题的模拟参考图 + 默认规格（A4、`bleedMm=3`、`safeMm=5`、`dpi=300`）：
   - 验证 Logo 路由至 `svg-vector`，产品主体路由至 `smart-bitmap` 并因尺寸低于 300DPI 自动触发 4× 本地超分钩子，背景色块路由至 `parametric-vector` 并外扩至 `-3mm`，底部贴边文字被拉回 `+5mm` 安全区；
2. 验证双通道降级：当 `channel: 'auto'` 且宿主未安装时，自动产出通过 `verifySmartPsdBytes` 校验的含智能对象 + 8 条出血安全参考线的 `.psd`；当宿主模拟返回存在 12px 偏移的预览图时，编排器触发第 2 轮坐标收敛；
3. 运行 `node scripts/test-capability-meta.mjs` 验证系统词增量预算不超标。

- [ ] **Step 2: 运行测试确认失败**

Run: `node --experimental-strip-types scripts/test-host-layout-orchestrator.mjs`
Expected: FAIL

- [ ] **Step 3: 实现 `src/platform/hostLayout.ts`、`src/core/hostLayout/*`、`src/core/assistantReplica.ts` 并注册 `capability/builtin.ts`**

- [ ] **Step 4: 运行编排测试与系统词预算门禁测试**

Run: `node --experimental-strip-types scripts/test-host-layout-orchestrator.mjs && node scripts/test-capability-meta.mjs && pnpm exec tsc --noEmit`
Expected: PASS

---

### Task 6: 懒加载「1:1 还原排版」抽屉面板与画板内非模态图层舞台 (`w2b-canvas-replica-stage-ui`)

**Files:**
- Create: `src/modules/canvas/ReplicaLayoutDrawer.tsx`
- Create: `src/modules/canvas/InlineLayerStage.tsx`
- Create: `src/modules/canvas/replicaLayout.css`
- Modify: `src/modules/canvas/NodeEditMenu.tsx`
- Modify: `src/modules/canvas/nodes/GroupNode.tsx`
- Test: `scripts/test-replica-stage-ui.mjs`

**Interfaces:**
- Consumes: Task 1 (`ReplicaPageSpec`, `PAGE_PRESETS`, `LayoutBlueprint`), Task 4 (`computeGridCellCropRects`), Task 5 (`runOneToOneLayoutReplica`, `detectHostLayoutApps`)
- Produces:
  - `ReplicaLayoutDrawer`（通过 `React.lazy` 挂入 `NodeEditMenu.tsx` 图片编辑菜单「1:1 还原排版」与宫格「选格高清」）：
    - 目标交付多选/单选：`Photoshop (智能对象 PSD)`、`CorelDRAW (.cdr 矢量优先)`、`Illustrator (.ai 矢量优先)`、`仅导出离线智能对象 PSD`；
    - 画幅预设选择 + 出血设置（默认 `3mm`，快捷切换 `0 / 2 / 3 / 5 mm`）+ 安全边距（默认 `5mm`）；
    - 实时叠加三色辅助框：外层红虚线（出血框 `-3mm`）、中层白/黑实线（成品裁切框）、内层蓝虚线（安全线 `+5mm`）；
    - 元素列表显示每项路由角标（`原生矢量` / `SVG 曲线` / `超分智能对象` / `可编辑活字`）与复检对齐评分。
  - `InlineLayerStage`（通过 `React.lazy` 挂入 `GroupNode.tsx` 的 `layerGroup` / `posterJob` / `artboard` 画板组）：
    - 对标并超越 LibTV `imageLayerSeparation`：无需打开全屏模态窗，直接在画板内点击选中单层进行拖拽移动、四角等比缩放、水平/垂直翻转、上移/下移/置顶/置底、单层输入提示词「重绘当前层」、切换出血安全线显示，以及 **0 积分本地实时重合成**。

- [ ] **Step 1: 编写 UI 结构与懒加载包体守卫测试 `scripts/test-replica-stage-ui.mjs`**

验证：
1. `NodeEditMenu.tsx` 与 `GroupNode.tsx` 均采用 `lazy(() => import(...))` 动态引入，无静态拉大主包引用；
2. 渲染/组件逻辑断言出血默认值为 `3mm`、安全距默认 `5mm`，宫格选格工具条支持多选格子一键触发裁剪超分，非模态舞台支持单层移序、翻转与 0 积分合成。

- [ ] **Step 2: 实现懒加载组件与样式（复用 `src/styles/theme.css` 三套主题令牌 `light / dark / black`）**

- [ ] **Step 3: 运行 UI 测试与生产包体积门禁检查**

Run: `node --experimental-strip-types scripts/test-replica-stage-ui.mjs && pnpm build && node scripts/test-p18-w4-bundle.mjs`
Expected: PASS（主入口 bundle `< 2,000,000` 字节）

---

### Task 7: 超分双档位 UI、助手 `@芯片` 内联引用与上下文压缩条及跨项目固定标签 (`w2c-workbench-agent-ux`)

**Files:**
- Create: `src/modules/agent/AgentMentionChips.tsx`
- Create: `src/modules/agent/ContextCompactBar.tsx`
- Modify: `src/modules/agent/AgentPanel.tsx`
- Modify: `src/modules/shell/Titlebar.tsx`
- Modify: `src/modules/canvas/EnhanceLocalNode.tsx`
- Test: `scripts/test-workbench-agent-ux.mjs`

**Interfaces:**
- Consumes: Task 4 (`UpscaleSemanticMode`, `resolveUpscaleExecutionPlan`), 现有 `agentStore.ts`, `boardStore.ts`, `skillStore.ts`
- Produces:
  - `EnhanceLocalNode.tsx`：顶部直观切换「原图超清（严格保真）」与「更多细节（附 0–100% 细节权重滑杆）」，倍率快捷选择 `2x / 4x`；
  - `AgentMentionChips.tsx`：在 `AgentPanel` 输入框键入 `@` 时弹出轻量浮动选择器，支持插入 `[节点: 名称]`、`[图片: 名称]`、`[模型: 名称]`、`[技能: 名称]` 结构化芯片并精确绑定对应 ID 进入本轮请求上下文；
  - `ContextCompactBar.tsx`：在 `AgentPanel` 顶部/输入栏上方展示当前会话估算上下文占用率（如 `上下文 42%`），空闲且多轮消息较长时提供一键「压缩上下文」整理前情摘要；
  - `Titlebar.tsx`：增强 `BoardTabs` 支持将常用画布「固定（Pin）」在标签栏左侧，切换项目时固定标签常驻秒切（对齐 LibTV `product-tabs` 效率体验）。

- [ ] **Step 1: 编写失败测试 `scripts/test-workbench-agent-ux.mjs`**

- [ ] **Step 2: 实现上述 4 项交互增强并保持现有快捷键、三主题与窄窗自适应零回归**

- [ ] **Step 3: 运行测试与既有画布/助手回归套件**

Run: `node --experimental-strip-types scripts/test-workbench-agent-ux.mjs && node scripts/test-agent-conversation-ui.mjs && pnpm exec tsc --noEmit`
Expected: PASS

---

### Task 8: 总装联调与双端同步硬性门禁全检（M1–M4 & M6）

**Files:**
- Modify: `AGENTS.md` & `docs/architecture/cloud-sync-and-runtime-spec.md`（仅补充本次 `codex/momo-workbench` 双端同步文件清单留痕，遵守 M6 门禁）

- [ ] **Step 1: 全量运行新增测试与关键关联回归**

```powershell
pnpm exec tsc --noEmit
node --experimental-strip-types scripts/test-layout-replica-core.mjs
node --experimental-strip-types scripts/test-psd-smart-bleed.mjs
node --experimental-strip-types scripts/test-free-poster-and-grid-upscale.mjs
node --experimental-strip-types scripts/test-host-layout-orchestrator.mjs
node --experimental-strip-types scripts/test-replica-stage-ui.mjs
node --experimental-strip-types scripts/test-workbench-agent-ux.mjs
node scripts/test-canvas-psd-layers.mjs
node scripts/test-capability-meta.mjs
```

- [ ] **Step 2: 双端构建体积门禁与三端后端测试（M1 / M3 / M4）**

```powershell
pnpm build
node scripts/test-p18-w4-bundle.mjs
$env:VITE_APP_MODE="web"; pnpm build; Remove-Item Env:VITE_APP_MODE
cargo test --manifest-path src-tauri/Cargo.toml host_layout::
cargo test --manifest-path apps/local-bridge/Cargo.toml
node --test apps/nas-server/test/*.test.mjs
```

Expected: 全部 0 失败通过，主包严格 `< 2,000,000` 字节，且未执行 `git commit` / `git push`、未启动任何用户桌面软件。


---

### Task 9（主智能体 Gemini 亲自实现，与 GPT-6.2-Sol 零文件冲突）: 电影级黑洞启动页、光之涟漪展开与全局组件艺术动效 (`gemini-motion-art`)

**Files（由主智能体独占负责，GPT-6.2-Sol 严禁触碰以下文件）:**
- Modify: `index.html`（升级为电影级引力透镜黑洞 + 多普勒增亮 + 不黑屏星云等待态 + 真彩色散焦散「光之涟漪」界面展开）
- Create: `src/styles/motion-art.css`（全局组件微物理弹性、卡片错峰编排、浮层锚点展开、运行节点流光能量环）
- Create: `src/core/themeRippleTransition.ts`（点击圆心触发的 `startViewTransition` 光之涟漪主题切换器）
- Modify: `src/main.tsx`（引入 `motion-art.css` 并衔接启动揭示节拍）
- Test: `scripts/test-splash-and-motion-art.mjs`（验证 WebGL/Canvas 双栈着色器编译语法、`prefers-reduced-motion` 无障碍守卫、不黑屏等待态与包体预算）
