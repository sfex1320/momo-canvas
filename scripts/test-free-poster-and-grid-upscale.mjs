import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

import {
  normalizeDetailWeight,
  formatDetailWeightPercent,
  resolveUpscaleExecutionPlan,
  needsPrintSuperResolution,
  resolveLocalUpscaleParams,
  blendUpscaledWithOriginalRgba,
} from '../src/core/upscaleModes.ts';
import {
  detectCommonGridPreset,
  computeGridCellCropRects,
  cropImageDataToCells,
} from '../src/core/gridSelectUpscale.ts';
import {
  createFreePosterFromBrief,
  validateFreePosterSpec,
  adaptFreePosterAspect,
} from '../src/core/poster/freePosterSpec.ts';
import { validateMediaPrompt } from '../src/core/mediaPromptRules.ts';

function isInsideSafeBox(boxMm, trimWidthMm, trimHeightMm, safeMm) {
  const eps = 1e-6;
  return (
    boxMm.xMm >= safeMm - eps &&
    boxMm.yMm >= safeMm - eps &&
    boxMm.widthMm > 0 &&
    boxMm.heightMm > 0 &&
    boxMm.xMm + boxMm.widthMm <= trimWidthMm - safeMm + eps &&
    boxMm.yMm + boxMm.heightMm <= trimHeightMm - safeMm + eps
  );
}

function boxesOverlap(a, b) {
  const eps = 1e-4;
  return (
    Math.min(a.xMm + a.widthMm, b.xMm + b.widthMm) - Math.max(a.xMm, b.xMm) > eps &&
    Math.min(a.yMm + a.heightMm, b.yMm + b.heightMm) - Math.max(a.yMm, b.yMm) > eps
  );
}

// ============================================================================
// 1. 超分双语义档位测试 (upscaleModes.ts)
// ============================================================================
function testUpscaleSemanticModes() {
  assert.equal(normalizeDetailWeight(0.654), 0.65, '小数细节权重应保留两位小数');
  assert.equal(normalizeDetailWeight(65), 0.65, '百分比整数 65 应归一化为 0.65');
  assert.equal(normalizeDetailWeight(-0.3), 0, '负数权重应钳制为 0');
  assert.equal(normalizeDetailWeight(150), 1, '超上限权重应钳制为 1');
  assert.equal(formatDetailWeightPercent(0.65), '65%', '百分比格式化应输出 65%');

  const fullCaps = { hasVosr: true, hasLocalSr: true, hasModelRedraw: true };

  // 原图超清（严格保真）默认优先映射本地免额 PULSE v0.4.1
  const fidelity4x = resolveUpscaleExecutionPlan(
    { mode: 'fidelity-hd', scale: 4, detailWeight: 0.8 },
    fullCaps,
  );
  assert.equal(fidelity4x.engine, 'local', '原图超清应优先使用本地 PULSE 超分');
  assert.equal(fidelity4x.blendOriginalRatio, 0, '原图超清不混融重绘幻觉层');
  assert.equal(fidelity4x.denoiseStrength, 0.2);
  assert.equal(fidelity4x.skinDetailPreset, 'off');
  assert.equal(fidelity4x.summaryLabel, '原图超清 · 4x');

  // 本地超分缺失时优雅降级至 vosr -> model
  const fidelityFallback = resolveUpscaleExecutionPlan(
    { mode: 'fidelity-hd', scale: 2, detailWeight: 0 },
    { hasVosr: true, hasLocalSr: false, hasModelRedraw: true },
  );
  assert.equal(fidelityFallback.engine, 'vosr');
  assert.equal(fidelityFallback.summaryLabel, '原图超清 · 2x');

  // 更多细节（纹理增强）优先映射 vosr 并计算受控回融比例
  const detailPlan = resolveUpscaleExecutionPlan(
    { mode: 'more-detail', scale: 4, detailWeight: 0.65 },
    fullCaps,
  );
  assert.equal(detailPlan.engine, 'vosr', '更多细节应优先选择 VOSR 纹理增强');
  assert.equal(detailPlan.blendOriginalRatio, 0.23, 'w=0.65 时受控回融比例应为 (1-0.65)*0.65=0.23');
  assert.equal(detailPlan.denoiseStrength, 0.51, 'w=0.65 时去噪重绘强度应为 0.51');
  assert.equal(detailPlan.skinDetailPreset, 'medium', 'w>=0.6 时皮肤质感档位应为 medium');
  assert.equal(detailPlan.summaryLabel, '更多细节 · 4x · 65%');

  // 更多细节边界权重测试
  const detailZero = resolveUpscaleExecutionPlan(
    { mode: 'more-detail', scale: 2, detailWeight: 0 },
    { hasVosr: false, hasLocalSr: true, hasModelRedraw: true },
  );
  assert.equal(detailZero.engine, 'model', '无 VOSR 时更多细节应回退至受控模型重绘');
  assert.equal(detailZero.blendOriginalRatio, 0.65);
  assert.equal(detailZero.skinDetailPreset, 'off');
  assert.equal(detailZero.summaryLabel, '更多细节 · 2x · 0%');

  const detailFull = resolveUpscaleExecutionPlan(
    { mode: 'more-detail', scale: 4, detailWeight: 1 },
    { hasVosr: false, hasLocalSr: true, hasModelRedraw: false },
  );
  assert.equal(detailFull.engine, 'local');
  assert.equal(detailFull.blendOriginalRatio, 0);
  assert.equal(detailFull.summaryLabel, '更多细节 · 4x · 100%');

  // 无任何可用引擎时抛出直白中文错误
  assert.throws(
    () =>
      resolveUpscaleExecutionPlan(
        { mode: 'fidelity-hd', scale: 4, detailWeight: 0 },
        { hasVosr: false, hasLocalSr: false, hasModelRedraw: false },
      ),
    /超分|引擎|模型/,
    '无任何可用引擎时必须抛出清晰中文错误',
  );
}

// ============================================================================
// 2. 印刷 300DPI 超分需求评估测试 (needsPrintSuperResolution)
// ============================================================================
function testPrintSuperResolution() {
  // 600×600 在 120×120mm @ 300DPI 下有效 DPI 约 127 < 150 -> 推荐 4x
  const lowRes = needsPrintSuperResolution(600, 600, 120, 120, 300);
  assert.equal(lowRes.needed, true);
  assert.equal(lowRes.currentEffectiveDpi, 127);
  assert.equal(lowRes.recommendedScale, 4);
  assert.equal(lowRes.requiredWidthPx, 1417);
  assert.equal(lowRes.requiredHeightPx, 1417);

  // 900×900 在 120×120mm @ 300DPI 下有效 DPI 约 191 -> 推荐 2x
  const midRes = needsPrintSuperResolution(900, 900, 120, 120, 300);
  assert.equal(midRes.needed, true);
  assert.equal(midRes.currentEffectiveDpi, 191);
  assert.equal(midRes.recommendedScale, 2);

  // 2000×2000 在 120×120mm @ 300DPI 下有效 DPI 约 423 >= 300 -> 无需超分 (1x)
  const highRes = needsPrintSuperResolution(2000, 2000, 120, 120, 300);
  assert.equal(highRes.needed, false);
  assert.equal(highRes.currentEffectiveDpi, 423);
  assert.equal(highRes.recommendedScale, 1);

  assert.throws(
    () => needsPrintSuperResolution(0, 600, 120, 120, 300),
    /正数/,
    '零像素尺寸应抛出中文错误',
  );
}

// ============================================================================
// 3. 宫格选格一键无损裁切测试 (gridSelectUpscale.ts)
// ============================================================================
async function testGridSelectUpscale() {
  assert.deepEqual(detectCommonGridPreset('2x2'), { rows: 2, cols: 2 });
  assert.deepEqual(detectCommonGridPreset('3x3'), { rows: 3, cols: 3 });
  assert.deepEqual(detectCommonGridPreset('4x4'), { rows: 4, cols: 4 });
  assert.deepEqual(detectCommonGridPreset(9), { rows: 3, cols: 3 });
  assert.deepEqual(detectCommonGridPreset(16), { rows: 4, cols: 4 });

  // 九宫格 2048×2048 选第 1、5、9 格（索引 0, 4, 8），扣除 2px 分割线容差，且去重
  const rects = computeGridCellCropRects(2048, 2048, 3, 3, [0, 4, 8, 4], 2);
  assert.equal(rects.length, 3, '重复选格索引应自动去重');

  // 第 0 格 (左上): [0..683] 右/下内缩 2px -> 681×681
  assert.deepEqual(rects[0], {
    cellIndex: 0,
    row: 0,
    col: 0,
    x: 0,
    y: 0,
    width: 681,
    height: 681,
  });

  // 第 4 格 (中心): [683..1365] 四边内部接缝各内缩 2px -> x=685, width=678
  assert.deepEqual(rects[1], {
    cellIndex: 4,
    row: 1,
    col: 1,
    x: 685,
    y: 685,
    width: 678,
    height: 678,
  });

  // 第 8 格 (右下): [1365..2048] 左/上内缩 2px -> x=1367, width=681
  assert.deepEqual(rects[2], {
    cellIndex: 8,
    row: 2,
    col: 2,
    x: 1367,
    y: 1367,
    width: 681,
    height: 681,
  });

  // 拒绝越界格子索引与负数索引
  assert.throws(
    () => computeGridCellCropRects(2048, 2048, 3, 3, [0, 9], 2),
    /越界/,
    '索引 9 超出九宫格 0..8 应报错',
  );
  assert.throws(
    () => computeGridCellCropRects(2048, 2048, 3, 3, [-1], 2),
    /越界/,
    '负数索引应报错',
  );
  assert.throws(
    () => computeGridCellCropRects(2048, 2048, 3, 3, [], 2),
    /至少选择/,
    '空选格列表应报错',
  );

  // 验证纯内存像素无损裁切 cropImageDataToCells
  const w = 12;
  const h = 12;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const cellRow = Math.floor(y / 6);
      const cellCol = Math.floor(x / 6);
      const cellIdx = cellRow * 2 + cellCol;
      const offset = (y * w + x) * 4;
      rgba[offset] = cellIdx * 50 + 10;
      rgba[offset + 1] = x;
      rgba[offset + 2] = y;
      rgba[offset + 3] = 255;
    }
  }
  const smallRects = computeGridCellCropRects(w, h, 2, 2, [0, 3], 1);
  const cropped = await cropImageDataToCells(rgba, w, h, smallRects);
  assert.equal(cropped.length, 2);
  assert.equal(cropped[0].rect.width, 5);
  assert.equal(cropped[0].rect.height, 5);
  assert.equal(cropped[0].data[0], 10, '第 0 格 R 通道应精确等于 10');
  assert.equal(cropped[1].rect.x, 7, '第 3 格左起应扣除 1px 分割线从 x=7 开始');
  assert.equal(cropped[1].data[0], 160, '第 3 格 R 通道应精确等于 3*50+10=160');
  assert.equal(cropped[1].data[1], 7, '第 3 格首像素原图 X 坐标应为 7');
  assert.equal(cropped[1].data[2], 7, '第 3 格首像素原图 Y 坐标应为 7');
}

// ============================================================================
// 4. 自由一键出血海报规划核测试 (freePosterSpec.ts)
// ============================================================================
function testFreePosterSpecAndAspectAdapt() {
  // 零预设资产：仅凭一句话生成多层出血海报规格
  const specFromOneLiner = validateFreePosterSpec({
    brief: '桂花乌龙秋日限定茶饮新品上市，国风雅致意境',
  });

  assert.equal(specFromOneLiner.aspect, '3:4');
  assert.equal(specFromOneLiner.bleedMm, 3, '默认必须携带 3mm 印刷出血');
  assert.equal(specFromOneLiner.safeMm, 5, '默认必须携带 5mm 安全线');
  assert.equal(specFromOneLiner.dpi, 300, '默认必须为 300 DPI');
  assert.ok(specFromOneLiner.trimWidthMm > 0 && specFromOneLiner.trimHeightMm > 0);

  // 提示词必须严格遵守 mediaPromptRules（无参数词、不要求画字）
  assert.deepEqual(
    validateMediaPrompt(specFromOneLiner.backgroundPrompt, { kind: 'image', localCaption: true }),
    [],
    '海报背景提示词必须纯净无参数且不画字',
  );
  assert.ok(specFromOneLiner.subjectPrompt, '应自动规划 AI 主视觉提示词');
  assert.deepEqual(
    validateMediaPrompt(specFromOneLiner.subjectPrompt, { kind: 'image', localCaption: true }),
    [],
    '海报主视觉提示词必须纯净无参数且不画字',
  );

  // 图层完整性：背景层 + AI 主视觉层 + SVG 装饰层 + 可编辑标题/副标/卖点文案层
  const bgLayer = specFromOneLiner.layers.find((l) => l.kind === 'background');
  const subjectLayer = specFromOneLiner.layers.find((l) => l.kind === 'subject');
  const svgLayers = specFromOneLiner.layers.filter((l) => l.kind === 'svg-decor');
  const textLayers = specFromOneLiner.layers.filter((l) => l.kind === 'text');

  assert.ok(bgLayer, '必须包含出血背景层');
  assert.deepEqual(
    bgLayer.boxMm,
    {
      xMm: -specFromOneLiner.bleedMm,
      yMm: -specFromOneLiner.bleedMm,
      widthMm: specFromOneLiner.trimWidthMm + specFromOneLiner.bleedMm * 2,
      heightMm: specFromOneLiner.trimHeightMm + specFromOneLiner.bleedMm * 2,
    },
    '背景层必须外扩铺满 -bleedMm 出血框',
  );
  assert.ok(subjectLayer, '必须包含 AI 主视觉层');
  assert.ok(svgLayers.length >= 1 && svgLayers[0].svgMarkup?.includes('<svg'), '必须包含纯净 SVG 装饰层');
  assert.ok(textLayers.some((t) => t.role === 'headline' && t.text), '必须包含可编辑主标题');
  assert.ok(textLayers.some((t) => t.role === 'subheadline' && t.text), '必须包含可编辑副标题');
  assert.ok(textLayers.some((t) => t.role === 'selling-point' && t.text), '必须包含可编辑卖点文案');

  // 所有非出血层必须位于 [safeMm, trim - safeMm] 安全框内
  for (const layer of specFromOneLiner.layers) {
    if (layer.kind === 'background' || layer.bleedExtend) continue;
    assert.ok(
      isInsideSafeBox(
        layer.boxMm,
        specFromOneLiner.trimWidthMm,
        specFromOneLiner.trimHeightMm,
        specFromOneLiner.safeMm,
      ),
      `竖版海报图层 ${layer.id} (${layer.role}) 必须落在安全框内`,
    );
  }

  // 带显式 Logo/文案创建并测试 validateFreePosterSpec 对越界图层的安全框收敛
  const customPoster = createFreePosterFromBrief({
    brief: '极简北欧原木蓝牙音箱首发海报',
    aspect: '3:4',
    headline: '原木声学 纯粹回响',
    subheadline: '北欧丹麦声学实验室联合调音',
    bullets: ['40小时超长续航', 'Hi-Res无损原音解析', '天然北美胡桃木箱体'],
    cta: '立即预约首发礼遇',
    logoLabel: 'MOMO AUDIO',
  });
  const dirtyRaw = structuredClone(customPoster);
  dirtyRaw.layers[0].boxMm = { xMm: 0, yMm: 0, widthMm: 210, heightMm: 280 }; // 未外扩背景
  const logoLayerRaw = dirtyRaw.layers.find((l) => l.kind === 'logo');
  assert.ok(logoLayerRaw, '传入 logoLabel 时应生成 Logo 层');
  logoLayerRaw.boxMm.xMm = 1; // 故意越出 5mm 安全线
  logoLayerRaw.boxMm.yMm = 2;

  const sanitized = validateFreePosterSpec(dirtyRaw);
  assert.equal(sanitized.layers[0].boxMm.xMm, -3, '校验时应自动将背景层外扩至 -bleedMm');
  const sanitizedLogo = sanitized.layers.find((l) => l.kind === 'logo');
  assert.ok(
    isInsideSafeBox(
      sanitizedLogo.boxMm,
      sanitized.trimWidthMm,
      sanitized.trimHeightMm,
      sanitized.safeMm,
    ),
    '越出安全线的 Logo 应被自动钳制收敛进安全框内',
  );

  // 多画幅自适应重排：3:4 竖版 -> 16:9 横版（左右双栏构图）+ 9:16 + 1:1
  const snapshotBeforeAdapt = JSON.stringify(customPoster);
  for (const targetAspect of ['16:9', '9:16', '1:1']) {
    const adapted = adaptFreePosterAspect(customPoster, targetAspect);
    assert.equal(adapted.aspect, targetAspect);
    if (targetAspect === '16:9') {
      assert.ok(adapted.trimWidthMm > adapted.trimHeightMm, '16:9 横版宽度应大于高度');
      const adaptedSubject = adapted.layers.find((l) => l.kind === 'subject');
      const adaptedHeadline = adapted.layers.find((l) => l.role === 'headline');
      assert.ok(
        adaptedHeadline.boxMm.xMm < adaptedSubject.boxMm.xMm,
        '16:9 横版应采用左文右景分栏构图',
      );
    }

    const adaptedBg = adapted.layers.find((l) => l.kind === 'background');
    assert.deepEqual(adaptedBg.boxMm, {
      xMm: -adapted.bleedMm,
      yMm: -adapted.bleedMm,
      widthMm: adapted.trimWidthMm + adapted.bleedMm * 2,
      heightMm: adapted.trimHeightMm + adapted.bleedMm * 2,
    });

    const safeLayers = adapted.layers.filter((l) => l.kind !== 'background' && !l.bleedExtend);
    for (const layer of safeLayers) {
      assert.ok(
        isInsideSafeBox(layer.boxMm, adapted.trimWidthMm, adapted.trimHeightMm, adapted.safeMm),
        `${targetAspect} 重排后图层 ${layer.id} (${layer.role}) 越出了安全框: ${JSON.stringify(layer.boxMm)}`,
      );
    }

    // 所有文字与 Logo 层两两不得重叠
    const textAndLogo = adapted.layers.filter((l) => l.kind === 'text' || l.kind === 'logo');
    for (let i = 0; i < textAndLogo.length; i++) {
      for (let j = 0; j < i; j++) {
        assert.equal(
          boxesOverlap(textAndLogo[i].boxMm, textAndLogo[j].boxMm),
          false,
          `${targetAspect} 重排后 ${textAndLogo[i].id} 与 ${textAndLogo[j].id} 发生了重叠`,
        );
      }
    }
  }
  assert.equal(JSON.stringify(customPoster), snapshotBeforeAdapt, 'adaptFreePosterAspect 不得污染输入对象');
}

function testLocalUpscaleBlend() {
  assert.equal(resolveLocalUpscaleParams({ detailStrength: 80 }).blendOriginalRatio, 0);
  assert.equal(resolveLocalUpscaleParams({ upscaleSemanticMode: 'faithful' }).blendOriginalRatio, 0);
  assert.equal(resolveLocalUpscaleParams({ upscaleSemanticMode: 'detailed' }).blendOriginalRatio, 0.33);
  assert.equal(resolveLocalUpscaleParams({ upscaleSemanticMode: 'detailed', detailStrength: 1 }).blendOriginalRatio, 0.64);
  assert.equal(resolveLocalUpscaleParams({ upscaleSemanticMode: 'detailed', detailStrength: 100 }).blendOriginalRatio, 0);

  const rgba = (width, height, values) => ({ width, height, data: new Uint8ClampedArray(values) });
  const sr = rgba(2, 1, [200, 10, 90, 20, 50, 250, 101, 0]);
  const original = rgba(1, 1, [0, 110, 10, 160]);
  assert.deepEqual([...blendUpscaledWithOriginalRgba(sr, original, 0.25).data], [150, 35, 70, 20, 38, 215, 78, 0]);
  assert.deepEqual([...sr.data], [200, 10, 90, 20, 50, 250, 101, 0]);
  assert.equal(blendUpscaledWithOriginalRgba(sr, original, 0), sr);

  const ramp = rgba(3, 1, [0, 0, 0, 255, 100, 100, 100, 255, 200, 200, 200, 255]);
  const target = rgba(6, 1, Array(24).fill(255));
  assert.deepEqual([...blendUpscaledWithOriginalRgba(target, ramp, 1).data.filter((_, i) => i % 4 === 0)], [0, 18, 73, 127, 182, 207]);
  assert.throws(() => blendUpscaledWithOriginalRgba(sr, rgba(2, 1, [0, 0, 0, 255]), 0.5), /尺寸|缓冲/);
}

/** 执行真实 runner 函数。用内存替身隔离 GPU、桌面文件、NAS 与节点 Store。 */
function testRunnerModule(url, names, dependencies, globals) {
  const source = ts.createSourceFile(url.pathname, readFileSync(url, 'utf8'), ts.ScriptTarget.Latest);
  const declarations = source.statements.filter(node =>
    ts.isFunctionDeclaration(node) && names.includes(node.name?.text) ||
    ts.isVariableStatement(node) && node.declarationList.declarations.some(decl => names.includes(decl.name.getText(source))),
  );
  assert.equal(declarations.length, names.length);
  const { outputText } = ts.transpileModule(declarations.map(node => node.getText(source)).join('\n') +
    '\nexport { ' + names.join(', ') + ' };', {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const exports = {};
  new Function('exports', 'require', ...Object.keys(globals), outputText)(exports, id => {
    assert.ok(Object.hasOwn(dependencies, id), `未登记的测试依赖：${id}`);
    return dependencies[id];
  }, ...Object.values(globals));
  return exports;
}

async function testRunnerWriteback() {
  const runnerUrl = new URL('../src/core/runner.ts', import.meta.url);
  const dataUrl = bytes => 'data:image/png;base64,' + Buffer.from(bytes).toString('base64');
  const dataUrlToBytes = url => new Uint8Array(Buffer.from(url.split(',')[1], 'base64'));
  const { encodeTexturePng } = testRunnerModule(new URL('../src/core/maskedTexturePng.ts', import.meta.url),
    ['signature', 'crcTable', 'pngChunk', 'encodeTexturePng'], {}, {
      blobDataUrl: async blob => dataUrl(await blob.arrayBuffer()),
    });
  const original = solidRgba(32, 16, [0, 110, 10, 255]);
  const sr = solidRgba(64, 32, [200, 10, 90, 120]);
  const originalPng = await encodeTexturePng(original);
  const srPng = await encodeTexturePng(sr);

  function solidRgba(width, height, sample) {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < data.length; i += 4) data.set(sample, i);
    return { width, height, data };
  }

  async function run({ mode, cancelled = false, cloud = false } = {}) {
    const paths = new Map();
    const resultPng = file => paths.get(file);
    const controller = new AbortController();
    const nativeCalls = [], bridgeCalls = [], collected = [], removed = [];
    const space = 'user:qa', prefix = '/api/workspace/user%3Aqa/assets/';
    const source = cloud ? prefix + 'original' : originalPng;
    const node = { id: 'test', type: 'enhanceLocal', data: {
      status: 'idle', preset: 'balanced', target: { longEdge: 64 }, outputFormat: 'png', tileSize: 0,
      contentMode: 'auto', ...(mode ? { upscaleSemanticMode: mode } : {}),
    } };
    let sequence = 0;
    const save = (file, png) => {
      paths.set(file, png);
      if (cancelled) controller.abort();
    };
    const runner = testRunnerModule(runnerUrl, ['blendLocalUpscalePng', 'runEnhanceLocal', 'selfSig'], {
      './imagePixels': {
        imagePixelBytes: async () => ({ bytes: dataUrlToBytes(originalPng), mime: 'image/png' }),
        readImagePixels: async src => {
          if (src === source || src.startsWith('blob:')) return original;
          assert.equal(resultPng(src), srPng);
          return sr;
        },
      },
      './maskedTexturePng': { encodeTexturePng },
      './localModelRegistry': { resolveLocalModel: async () => ({ path: '/models/sr', model: { scale: 4, displayName: 'SR' } }) },
      './services/assetFiles': { assetToDataUrl: async path => resultPng(path) },
      '../platform/cloudSession': { requireCloudSpace: () => space },
      '../platform/files': {
        resolveCloudAssetUrl: input => input,
        uploadCloudAsset: async (blob, name, owner) => {
          assert.equal(owner, space);
          assert.equal(name, 'upscaled.png');
          assert.equal(blob.type, 'image/png');
          save(prefix + 'final', dataUrl(await blob.arrayBuffer()));
          return prefix + 'final';
        },
      },
      '../platform/localBridgeClient': {
        getLocalBridgeStatus: async () => 'paired',
        requestTransferAndRun: async (...args) => {
          bridgeCalls.push(args);
          paths.set(prefix + 'raw-sr', srPng);
          return { assetId: 'raw-sr' };
        },
      },
      '@tauri-apps/api/path': { join: async (...parts) => parts.join('/') },
      '@tauri-apps/plugin-fs': {
        writeFile: async (file, bytes) => save(file, dataUrl(bytes)),
        remove: async file => { removed.push(file); paths.delete(file); },
      },
    }, {
      useBoard: { getState: () => ({ nodes: [node] }) },
      useSettings: { getState: () => ({ settings: { enhance: { tileOverlap: 16 } } }) },
      isTauri: !cloud,
      isWebCloudApp: cloud,
      location: { href: 'https://canvas.test/' },
      gpuRuntimeReason: '需要本机引擎',
      isEnhanceEngineRetired: () => false,
      collectUpstream: () => ({ images: [source] }),
      enhanceTargetLong: target => target.longEdge,
      upd: (_id, patch) => Object.assign(node.data, patch),
      taskSignal: () => controller.signal,
      imageDims: async () => ({ w: 32, h: 16 }),
      estimateEnhanceResources: () => ({ tileSize: 64, secondsHigh: 1 }),
      checkEnhanceSafety: () => {},
      assetsDir: async () => '/assets',
      uid: () => String(++sequence),
      assetUrl: path => path,
      resolveLocalUpscaleParams,
      blendUpscaledWithOriginalRgba,
      dataUrlToBytes,
      Channel: class {},
      window: { setTimeout, clearTimeout },
      invoke: async (command, args) => {
        if (command === 'enhance_cancel') return;
        assert.equal(command, 'enhance_upscale');
        nativeCalls.push(args);
        paths.set(args.outPath, srPng);
        return { outPath: args.outPath, width: 64, height: 32, elapsedMs: 1, tiles: 1, tileSizeUsed: 64,
          estimatedVramMb: 0, backend: '内存替身', pipeline: '本地放大', fidelity: null, quality: null };
      },
      collectToLibrary: (_kind, srcs, _meta, guard) => { guard?.(0).assertCurrent(); collected.push(...srcs); },
      notifyDone: () => {},
      isAbortError: error => error.name === 'AbortError',
      toast: () => {},
      errMsg: error => error.message,
      pushError: (_kind, message) => assert.fail(message),
    });

    const signature = runner.selfSig(node.id);
    await runner.runEnhanceLocal(node.id);
    return { ...node.data, signature, nativeCalls, bridgeCalls, collected, removed, png: resultPng(node.data.result) };
  }

  const legacy = await run();
  const faithful = await run({ mode: 'faithful' });
  assert.equal(legacy.signature, '^self:balanced:c64::0:png:auto:0:auto::8');
  assert.equal(faithful.signature, legacy.signature);
  assert.equal(faithful.png, srPng);
  assert.equal(faithful.nativeCalls.length, 1);
  assert.equal(faithful.removed.length, 0);

  const detailed = await run({ mode: 'detailed' });
  assert.match(detailed.signature, /:detailed:50$/);
  assert.equal(detailed.status, 'done');
  assert.deepEqual([detailed.resultW, detailed.resultH], [64, 32]);
  assert.equal(detailed.collected[0], detailed.png);
  assert.deepEqual(detailed.removed, [detailed.nativeCalls[0].outPath]);
  assert.notEqual(detailed.result, detailed.nativeCalls[0].outPath);
  assert.equal(detailed.png, await encodeTexturePng(solidRgba(64, 32, [134, 43, 64, 120])));
  assert.match(detailed.report, /原图回融 33%/);

  const cloud = await run({ mode: 'detailed', cloud: true });
  assert.deepEqual(cloud.bridgeCalls, [['user:qa', 'original', 'local_upscale', { targetLongEdge: 64, format: 'png' }]]);
  assert.equal(cloud.nativeCalls.length, 0);
  assert.equal(cloud.png, detailed.png);
  assert.equal(cloud.collected[0], cloud.png);
  assert.match(cloud.result, /\/final$/);

  const stopped = await run({ mode: 'detailed', cancelled: true });
  assert.equal(stopped.status, 'idle');
  assert.equal(stopped.result, undefined);
  assert.deepEqual(stopped.collected, []);
  assert.equal(stopped.removed.length, 2, '取消后清理临时 SR 与尚未交付的回融成品');
}

async function main() {
  testUpscaleSemanticModes();
  testLocalUpscaleBlend();
  await testRunnerWriteback();
  testPrintSuperResolution();
  await testGridSelectUpscale();
  testFreePosterSpecAndAspectAdapt();
  console.log('PASS: test-free-poster-and-grid-upscale 全部 6 大类断言通过');
}

main().catch((err) => {
  console.error('FAIL: test-free-poster-and-grid-upscale 失败:', err);
  process.exit(1);
});
