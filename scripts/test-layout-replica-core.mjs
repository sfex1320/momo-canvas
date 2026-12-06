import assert from 'node:assert/strict';
import {
  BLEED_PRESETS_MM,
  PAGE_PRESETS,
  createDefaultPageSpec,
  mmToPx,
  pxToMm,
  computeCanvasPixelBoxes,
  mmRectToBleedCanvasPx,
  classifyElementRoute,
  computePatchPixelStats,
  solveBleedAndSafeConstraints,
  collectAssetPreflightWarnings,
  evaluateReplicaAlignment,
} from '../src/core/layoutReplica/index.ts';

// 1. 默认印刷出血 3mm + 安全线 5mm + 300DPI 换算与全部画幅预设核验
assert.deepEqual(BLEED_PRESETS_MM, [0, 2, 3, 5]);
const a4 = createDefaultPageSpec('a4-portrait');
assert.equal(a4.presetId, 'a4-portrait');
assert.equal(a4.trimWidthMm, 210);
assert.equal(a4.trimHeightMm, 297);
assert.equal(a4.bleedMm, 3);
assert.equal(a4.safeMm, 5);
assert.equal(a4.dpi, 300);
assert.equal(a4.colorMode, 'RGB');

assert.equal(PAGE_PRESETS['a4-landscape'].trimWidthMm, 297);
assert.equal(PAGE_PRESETS['a4-landscape'].trimHeightMm, 210);
assert.equal(PAGE_PRESETS['poster-60x90cm'].trimWidthMm, 600);
assert.equal(PAGE_PRESETS['poster-60x90cm'].trimHeightMm, 900);
assert.equal(PAGE_PRESETS['rollup-80x180cm'].trimWidthMm, 800);
assert.equal(PAGE_PRESETS['rollup-80x180cm'].trimHeightMm, 1800);

// 社媒竖版 1080×1440px 在 300DPI 下精确还原像素尺寸，且支持 0mm 出血覆盖
const social = createDefaultPageSpec('social-1080x1440', { bleedMm: 0, safeMm: 4 });
const socialBoxes = computeCanvasPixelBoxes(social);
assert.equal(socialBoxes.trimWidthPx, 1080);
assert.equal(socialBoxes.trimHeightPx, 1440);
assert.equal(socialBoxes.bleedPx, 0);
assert.equal(socialBoxes.totalWidthPx, 1080);
assert.equal(socialBoxes.totalHeightPx, 1440);

// 非法页面参数防御
assert.throws(() => createDefaultPageSpec('custom', { trimWidthMm: 0 }), RangeError);
assert.throws(() => createDefaultPageSpec('custom', { bleedMm: -1 }), RangeError);
assert.throws(() => createDefaultPageSpec('custom', { dpi: 0 }), RangeError);

const boxes = computeCanvasPixelBoxes(a4);
assert.equal(boxes.bleedPx, mmToPx(3, 300)); // 35px
assert.equal(boxes.safePx, mmToPx(5, 300));  // 59px
assert.equal(boxes.totalWidthPx, boxes.trimWidthPx + 2 * boxes.bleedPx);
assert.equal(boxes.totalHeightPx, boxes.trimHeightPx + 2 * boxes.bleedPx);
assert.ok(Math.abs(pxToMm(300, 300) - 25.4) < 1e-9);

// 毫米矩形转含出血画布像素坐标：Trim 左上角 (0,0) 对应 (bleedPx, bleedPx)，全出血铺满整个总画布
const trimRectPx = mmRectToBleedCanvasPx({ xMm: 0, yMm: 0, widthMm: 210, heightMm: 297 }, a4);
assert.equal(trimRectPx.left, boxes.bleedPx);
assert.equal(trimRectPx.top, boxes.bleedPx);
assert.equal(trimRectPx.width, boxes.trimWidthPx);
assert.equal(trimRectPx.height, boxes.trimHeightPx);

const fullBleedPx = mmRectToBleedCanvasPx({ xMm: -3, yMm: -3, widthMm: 216, heightMm: 303 }, a4);
assert.equal(fullBleedPx.left, 0);
assert.equal(fullBleedPx.top, 0);
assert.equal(fullBleedPx.right, boxes.totalWidthPx);
assert.equal(fullBleedPx.bottom, boxes.totalHeightPx);

// 2. 四路分类路由：纯色圆角矩形走 parametric-vector，Logo 走 svg-vector，高纹理主体走 smart-bitmap，文字走 editable-text
assert.equal(
  classifyElementRoute(
    { role: 'decor', suggestedKind: 'svg-vector', shapeHint: 'round-rect' },
    { uniqueColorRatio: 0.01, gradientSmoothness: 0.96, edgeDensity: 0.04 },
  ),
  'parametric-vector',
);
assert.equal(
  classifyElementRoute({ role: 'background', shapeHint: 'rect' }),
  'parametric-vector',
);
assert.equal(
  classifyElementRoute(
    { role: 'logo', suggestedKind: 'svg-vector' },
    { uniqueColorRatio: 0.08, gradientSmoothness: 0.7, edgeDensity: 0.18 },
  ),
  'svg-vector',
);
assert.equal(
  classifyElementRoute(
    { role: 'subject', suggestedKind: 'svg-vector' },
    { uniqueColorRatio: 0.62, gradientSmoothness: 0.25, edgeDensity: 0.44 },
  ),
  'smart-bitmap',
);
assert.equal(classifyElementRoute({ role: 'subject' }), 'smart-bitmap');
assert.equal(classifyElementRoute({ role: 'icon' }), 'svg-vector');
assert.equal(classifyElementRoute({ role: 'decor', shapeHint: 'pill' }), 'parametric-vector');
assert.equal(classifyElementRoute({ role: 'text', text: '限时特惠' }), 'editable-text');
assert.equal(classifyElementRoute({ role: 'decor', text: '  BUY NOW  ' }), 'editable-text');

// 3. 出血外扩与安全区内聚求解：贴边背景外扩至 -3mm，贴边标题自动内推至 >= +5mm 安全区，超宽元素等比缩小并告警
const inputBlueprint = {
  id: 'bp_1',
  page: a4,
  elements: [
    {
      id: 'bg_1',
      name: '主背景',
      kind: 'parametric-vector',
      role: 'background',
      zIndex: 0,
      visible: true,
      boxMm: { xMm: 0.5, yMm: 0, widthMm: 209.2, heightMm: 297 },
      shape: 'rect',
      fill: { type: 'solid', colorHex: '#121826' },
    },
    {
      id: 'txt_1',
      name: '贴边标题',
      kind: 'editable-text',
      role: 'text',
      zIndex: 2,
      visible: true,
      boxMm: { xMm: 1.2, yMm: 2.0, widthMm: 80, heightMm: 14 },
      text: '年度盛典',
      fontPostScriptName: 'MicrosoftYaHei-Bold',
      fontFamily: 'Microsoft YaHei',
      fontSizePt: 36,
      lineHeightRatio: 1.2,
      letterSpacingEm: 0,
      colorHex: '#FFFFFF',
      align: 'left',
      rotationDeg: 0,
    },
    {
      id: 'logo_rb',
      name: '右下角标',
      kind: 'svg-vector',
      role: 'logo',
      zIndex: 3,
      visible: true,
      boxMm: { xMm: 178, yMm: 286, widthMm: 30, heightMm: 10 },
    },
    {
      id: 'subj_free',
      name: '独立悬浮产品图',
      kind: 'smart-bitmap',
      role: 'subject',
      zIndex: 3,
      visible: true,
      boxMm: { xMm: 0, yMm: 60, widthMm: 90, heightMm: 90 },
    },
    {
      id: 'wide_banner',
      name: '超宽通栏副标',
      kind: 'editable-text',
      role: 'text',
      zIndex: 4,
      visible: true,
      boxMm: { xMm: 2, yMm: 40, widthMm: 204, heightMm: 12 },
      text: '横跨全幅超宽标题文案',
      fontPostScriptName: 'MicrosoftYaHei',
      fontFamily: 'Microsoft YaHei',
      fontSizePt: 20,
      lineHeightRatio: 1.2,
      letterSpacingEm: 0,
      colorHex: '#E2E8F0',
      align: 'center',
      rotationDeg: 0,
    },
  ],
};

const solved = solveBleedAndSafeConstraints(inputBlueprint);

// 验证纯函数不可变性：原入参未被篡改
assert.deepEqual(inputBlueprint.elements[0].boxMm, { xMm: 0.5, yMm: 0, widthMm: 209.2, heightMm: 297 });
assert.deepEqual(inputBlueprint.elements[1].boxMm, { xMm: 1.2, yMm: 2.0, widthMm: 80, heightMm: 14 });

const bgOut = solved.blueprint.elements.find((e) => e.id === 'bg_1');
assert.ok(bgOut);
assert.deepEqual(bgOut.boxMm, { xMm: -3, yMm: -3, widthMm: 216, heightMm: 303 });

const txtOut = solved.blueprint.elements.find((e) => e.id === 'txt_1');
assert.ok(txtOut);
assert.equal(txtOut.boxMm.xMm, 5);
assert.equal(txtOut.boxMm.yMm, 5);

const logoOut = solved.blueprint.elements.find((e) => e.id === 'logo_rb');
assert.ok(logoOut);
assert.equal(logoOut.boxMm.xMm, 210 - 5 - 30); // 175mm
assert.equal(logoOut.boxMm.yMm, 297 - 5 - 10); // 282mm

const subjFreeOut = solved.blueprint.elements.find((e) => e.id === 'subj_free');
assert.ok(subjFreeOut);
assert.equal(subjFreeOut.boxMm.xMm, 5);

// 超宽元素等比缩进 200mm 的安全区，字号同步缩放并记录告警
const wideOut = solved.blueprint.elements.find((e) => e.id === 'wide_banner');
assert.ok(wideOut);
assert.equal(wideOut.boxMm.xMm, 5);
assert.equal(wideOut.boxMm.widthMm, 200);
assert.equal(wideOut.fontSizePt, 20 * (200 / 204));
assert.ok(solved.warnings.some((w) => w.code === 'ELEMENT_EXCEEDS_SAFE_BOX' && w.elementId === 'wide_banner'));
assert.ok(solved.adjustments.length >= 4);

// 4. 1:1 叠图对齐评估：完全一致 + 局部热力块检测 + 局部平移偏移收敛估算
const ref = new Uint8ClampedArray(16 * 16 * 4).fill(200);
const cur = new Uint8ClampedArray(16 * 16 * 4).fill(200);
const rep = evaluateReplicaAlignment(ref, cur, 16, 16);
assert.equal(rep.meanAbsDiff, 0);
assert.equal(rep.worstCellDiff, 0);
assert.equal(rep.similarityScore, 1);
assert.equal(rep.gridRows, 4);
assert.equal(rep.gridCols, 4);
assert.equal(rep.cellDiffs.length, 16);
assert.equal(rep.hotCells.length, 0);

// 构造 64×64 图像：在左上块 (row=0, col=0) 画一个暗色矩形，并在渲染图中整体向右偏移 +3px、向下偏移 +2px
const w = 64;
const h = 64;
const refShift = new Uint8ClampedArray(w * h * 4).fill(240);
const curShift = new Uint8ClampedArray(w * h * 4).fill(240);
function paintBox(buf, x0, y0, bw, bh, r, g, b) {
  for (let y = y0; y < y0 + bh; y++) {
    for (let x = x0; x < x0 + bw; x++) {
      if (x < 0 || x >= w || y < 0 || y >= h) continue;
      const idx = (y * w + x) * 4;
      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = 255;
    }
  }
}
for (let i = 3; i < refShift.length; i += 4) {
  refShift[i] = 255;
  curShift[i] = 255;
}
paintBox(refShift, 4, 4, 8, 8, 20, 30, 40);
paintBox(curShift, 7, 6, 8, 8, 20, 30, 40); // 渲染偏右 3px、偏下 2px

const shiftReport = evaluateReplicaAlignment(refShift, curShift, w, h);
assert.ok(shiftReport.meanAbsDiff > 0);
assert.ok(shiftReport.similarityScore < 1 && shiftReport.similarityScore > 0.8);
const topLeftHot = shiftReport.hotCells.find((c) => c.row === 0 && c.col === 0);
assert.ok(topLeftHot, '左上网格应被标记为高误差热力块');
assert.ok(topLeftHot.meanDiff > 18);
assert.deepEqual(topLeftHot.suggestedShiftPx, { dx: -3, dy: -2 });

// 尺寸缓冲不合法校验
assert.throws(() => evaluateReplicaAlignment(new Uint8ClampedArray(10), cur, 16, 16), RangeError);

// 5. 补充验证：像素块统计特征计算、贴底裁切主体保持原位、资产级印前 DPI 与字体告警、12px 偏移估算
const solidPatch = new Uint8ClampedArray(16 * 16 * 4);
for (let i = 0; i < solidPatch.length; i += 4) {
  solidPatch[i] = 30;
  solidPatch[i + 1] = 60;
  solidPatch[i + 2] = 120;
  solidPatch[i + 3] = 255;
}
const solidStats = computePatchPixelStats(solidPatch, 16, 16);
assert.ok(solidStats.uniqueColorRatio <= 0.05);
assert.equal(solidStats.gradientSmoothness, 1);
assert.equal(
  classifyElementRoute({ role: 'decor', shapeHint: 'pill' }, solidStats),
  'parametric-vector',
);

// 贴底半身主体（bottom = 297 贴齐底边）不应被安全框强行上推造成截断悬空
const bottomCutSubject = solveBleedAndSafeConstraints({
  id: 'bp_subj_edge',
  page: a4,
  elements: [
    {
      id: 'subj_bottom',
      name: '贴底半身模特',
      kind: 'smart-bitmap',
      clipToTrim: true,
      role: 'subject',
      zIndex: 1,
      visible: true,
      boxMm: { xMm: 45, yMm: 157, widthMm: 120, heightMm: 140 }, // bottom = 297
      intrinsicWidthPx: 500,
      intrinsicHeightPx: 600,
    },
  ],
});
assert.equal(bottomCutSubject.blueprint.elements[0].boxMm.yMm, 157);
assert.equal(bottomCutSubject.adjustments.length, 0);

const assetWarnings = collectAssetPreflightWarnings(bottomCutSubject.blueprint, {
  installedPostScriptFonts: new Set(['MicrosoftYaHei']),
});
assert.ok(assetWarnings.some((w) => w.code === 'LOW_BITMAP_DPI' && w.elementId === 'subj_bottom'));

// 128×128 预览图中 12px 偏移收敛估算验证
const w128 = 128;
const ref12 = new Uint8ClampedArray(w128 * w128 * 4).fill(245);
const cur12 = new Uint8ClampedArray(w128 * w128 * 4).fill(245);
for (let y = 6; y < 22; y++) {
  for (let x = 6; x < 20; x++) {
    const idxRef = (y * w128 + x) * 4;
    ref12[idxRef] = 15;
    ref12[idxRef + 1] = 25;
    ref12[idxRef + 2] = 35;
    const idxCur = (y * w128 + (x + 12)) * 4; // 渲染向右偏移 12px
    cur12[idxCur] = 15;
    cur12[idxCur + 1] = 25;
    cur12[idxCur + 2] = 35;
  }
}
const rep12 = evaluateReplicaAlignment(ref12, cur12, w128, w128);
const hot00 = rep12.hotCells.find((c) => c.row === 0 && c.col === 0);
assert.ok(hot00, '12px 偏移应在左上网格被检出');
assert.deepEqual(hot00.suggestedShiftPx, { dx: -12, dy: 0 });

console.log('PASS test-layout-replica-core');
