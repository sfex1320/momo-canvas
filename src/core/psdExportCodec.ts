import type { Layer, PixelData } from 'ag-psd';
import type { ExportLayer } from './layering';
import type { AgentQualityCheck, PosterText } from './types';
import { layerRect } from './layerGeometry';
import { loadImg } from './maskCanvas';

/** 调用方传入真实本机字体清单；浏览器字体探测不能代替该清单。 */
export type PsdFontInventory = Array<{ postScriptName: string; family?: string }>;
export type PsdExportInput = { width: number; height: number; layers: ExportLayer[]; composite?: string; dpi?: number };
type LayerManifest = {
  name: string; left: number; top: number; width: number; height: number;
  hidden: boolean; effectiveHidden: boolean; group?: { name: string; hidden: boolean };
  text?: { value: string; transform: number[]; font: string; fontSize: number; fauxBold?: boolean; stroke?: { color: string; width: number } };
};
/** 小型抽样清单也用于落盘后校验，不保留整幅像素或重复编码。 */
export type PsdExportManifest = {
  width: number; height: number; layers: LayerManifest[];
  samples: Array<{ x: number; y: number; rgba: number[] }>;
};
export type VerifiedPsdExport = {
  bytes: Uint8Array; preview: string; layerCount: number; editableTextCount: number;
  fallbackText: string[]; checks: AgentQualityCheck[]; manifest: PsdExportManifest;
};
const MAX_PIXELS = 24_000_000, MAX_TOTAL_PIXELS = 96_000_000;
function assert(ok: unknown, message: string): asserts ok { if (!ok) throw Error(`分层 PSD：${message}`); }
function canvas(width: number, height: number) {
  const c = document.createElement('canvas'); c.width = width; c.height = height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  assert(ctx, '无法创建校验画布'); return { canvas: c, ctx };
}
function normalizeCopy(value: string) { return value.replace(/\r\n?/g, '\n'); }
function safeText(t: PosterText) {
  assert(typeof t.confirmedText === 'string' && t.confirmedText.trim() && t.confirmedText.length <= 12000, '文字内容为空或超过上限');
  assert(Array.isArray(t.transform) && t.transform.length === 6 && t.transform.every(Number.isFinite), '文字位置无效');
  assert([t.fontSizePx, t.lineHeightPx, t.letterSpacingPx, t.baselinePx, t.rotationDeg].every(Number.isFinite) && t.fontSizePx > 0 && t.lineHeightPx > 0 && /^#[\da-f]{6}$/i.test(t.color), '文字字号、行距或颜色无效');
}
function validateInput(input: PsdExportInput) {
  assert(Number.isInteger(input.width) && Number.isInteger(input.height) && input.width > 0 && input.height > 0 && input.width <= 8192 && input.height <= 8192 && input.width * input.height <= MAX_PIXELS, '尺寸超过单边8192或2400万像素上限');
  assert(Array.isArray(input.layers) && input.layers.length > 0 && input.layers.length <= 128, '图层数量必须在1至128之间');
  assert(input.dpi === undefined || Number.isFinite(input.dpi) && input.dpi > 0 && input.dpi <= 1200, 'DPI必须在0至1200之间');
  const groups = new Map<string, { name: string; hidden: boolean }>();
  let priorGroup: string | undefined;
  for (const layer of input.layers) {
    assert(typeof layer.name === 'string' && layer.name.trim() && layer.name.length <= 240 && !/[\u0000-\u001f]/u.test(layer.name), '图层名称为空或无效');
    assert(typeof layer.src === 'string' && layer.src.length > 0, `图层「${layer.name}」缺少图片`);
    assert(layer.box === undefined || Array.isArray(layer.box) && layer.box.length === 4 && layer.box.every(Number.isFinite) && layer.box[2] > 0 && layer.box[3] > 0, `图层「${layer.name}」位置或尺寸无效`);
    assert(layer.textFauxBold === undefined || typeof layer.textFauxBold === 'boolean', '配字粗体资料无效');
    assert(layer.textStroke === undefined || /^#[\da-f]{6}$/i.test(layer.textStroke.color) && Number.isFinite(layer.textStroke.width) && layer.textStroke.width > 0 && layer.textStroke.width <= 8192, '配字描边资料无效');
    if (layer.group) {
      const g = layer.group;
      assert(typeof g.id === 'string' && g.id.trim() && typeof g.name === 'string' && g.name.trim(), '图层组名称无效');
      const existing = groups.get(g.id);
      // 旧写出器会把重现的组收拢，必须在写出前阻止它重排交错图层。
      assert(!existing || priorGroup === g.id && existing.name === g.name && existing.hidden === !!g.hidden, '同一图层组必须连续且名称、可见状态一致，请先展开交错的组');
      groups.set(g.id, { name: g.name, hidden: !!g.hidden });
    }
    priorGroup = layer.group?.id;
  }
}
async function geometry(layer: ExportLayer, width: number, height: number) {
  if (layer.box) return layerRect(layer.box, width, height);
  const image = await loadImg(layer.src);
  return { left: 0, top: 0, width: image.naturalWidth, height: image.naturalHeight };
}
async function pixels(src: string, width: number, height: number) {
  const image = await loadImg(src);
  assert(image.naturalWidth === width && image.naturalHeight === height, '合成预览尺寸与画布不一致');
  const c = canvas(width, height); c.ctx.drawImage(image, 0, 0);
  return c.ctx.getImageData(0, 0, width, height);
}
function samplePoints(width: number, height: number, layers: LayerManifest[]) {
  const points = new Map<number, [number, number]>();
  const add = (x: number, y: number) => {
    x = Math.max(0, Math.min(width - 1, Math.floor(x))); y = Math.max(0, Math.min(height - 1, Math.floor(y)));
    points.set(y * width + x, [x, y]);
  };
  const columns = Math.min(width, 64), rows = Math.min(height, 64);
  for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) add(x * (width - 1) / Math.max(1, columns - 1), y * (height - 1) / Math.max(1, rows - 1));
  // 小图层也抽到内侧和边界，不能因均匀网格恰好漏过而只检查背景。
  for (const l of layers) for (const dx of [0, (l.width - 1) / 2, l.width - 1]) for (const dy of [0, (l.height - 1) / 2, l.height - 1]) add(l.left + dx, l.top + dy);
  return [...points.values()];
}
function inspectSamples(data: PixelData, manifest: PsdExportManifest, label: string, whiteMatte = false) {
  assert(data.width === manifest.width && data.height === manifest.height && data.data.length === manifest.width * manifest.height * 4, `${label}像素尺寸错误`);
  let maxColor = 0, maxAlpha = 0;
  for (const sample of manifest.samples) {
    const i = (sample.y * manifest.width + sample.x) * 4, alpha = Number(data.data[i + 3]);
    maxAlpha = Math.max(maxAlpha, Math.abs(alpha - sample.rgba[3]));
    if (alpha > 0 || sample.rgba[3] > 0) for (let c = 0; c < 3; c++) {
      let expected = sample.rgba[c];
      if (whiteMatte && sample.rgba[3] > 0 && sample.rgba[3] < 255) {
        // PSD 的8位透明合成先铺白再存储；读回去白会放大低Alpha的舍入误差。
        // 先精确计算同格式可表达的颜色，仍按原来的颜色差2/Alpha差1核验。
        const a = sample.rgba[3] / 255, channel = new Uint8ClampedArray(1);
        channel[0] = Math.trunc(expected * a + 255 * (1 - a));
        channel[0] = channel[0] / a + 255 * (1 - 1 / a); expected = channel[0];
      }
      maxColor = Math.max(maxColor, Math.abs(Number(data.data[i + c]) - expected));
      if (whiteMatte) maxColor = Math.max(maxColor, Math.abs(Number(data.data[i + c]) * alpha / 255 - sample.rgba[c] * sample.rgba[3] / 255));
    }
  }
  assert(maxColor <= 2 && maxAlpha <= 1, `${label}像素与画布预览不一致（颜色差${maxColor}，透明度差${maxAlpha}）`);
  return `${manifest.samples.length}个像素抽样，颜色最大差${maxColor}，透明度最大差${maxAlpha}`;
}
function flatten(layers: Layer[], group?: { name: string; hidden: boolean }): Array<{ layer: Layer; group?: { name: string; hidden: boolean } }> {
  return layers.flatMap(layer => layer.children ? flatten(layer.children, { name: layer.name ?? '', hidden: !!layer.hidden || !!group?.hidden }) : [{ layer, group }]);
}
/** 保存后的真实字节可再次调用此函数；不能只信写出阶段的通过状态。 */
export async function verifyPsdBytes(bytes: Uint8Array, manifest: PsdExportManifest): Promise<AgentQualityCheck[]> {
  assert(Number.isInteger(manifest.width) && Number.isInteger(manifest.height) && manifest.width > 0 && manifest.height > 0 && manifest.width <= 8192 && manifest.height <= 8192 && manifest.width * manifest.height <= MAX_PIXELS && Array.isArray(manifest.layers) && manifest.layers.length > 0 && manifest.layers.length <= 128, '读回校验清单尺寸或图层数量无效');
  assert(Array.isArray(manifest.samples) && manifest.samples.length > 0 && manifest.samples.length <= 6000 && manifest.samples.every(p => Number.isInteger(p.x) && Number.isInteger(p.y) && p.x >= 0 && p.y >= 0 && p.x < manifest.width && p.y < manifest.height && Array.isArray(p.rgba) && p.rgba.length === 4 && p.rgba.every(v => Number.isInteger(v) && v >= 0 && v <= 255)), '读回校验像素抽样清单无效');
  const { readPsd } = await import('ag-psd');
  const total = manifest.width * manifest.height + manifest.layers.reduce((sum, l) => sum + l.width * l.height, 0);
  assert(total <= MAX_TOTAL_PIXELS + MAX_PIXELS, '总图层像素超过安全上限');
  const psd = readPsd(bytes, { useImageData: true, skipThumbnail: true, skipLinkedFilesData: true, totalMemoryLimit: Math.min(1_500_000_000, total * 4 + 64_000_000) });
  assert(psd.width === manifest.width && psd.height === manifest.height && psd.bitsPerChannel === 8, '读回的画布尺寸或位深不符');
  const actual = flatten(psd.children ?? []);
  assert(actual.length === manifest.layers.length, '读回的图层数不符');
  let textCount = 0;
  for (let i = 0; i < actual.length; i++) {
    const { layer, group } = actual[i], expected = manifest.layers[i];
    assert(layer.name === expected.name, `第${i + 1}层名称或底到顶顺序不符`);
    assert(layer.left === expected.left && layer.top === expected.top && layer.right === expected.left + expected.width && layer.bottom === expected.top + expected.height, `图层「${expected.name}」位置或尺寸不符`);
    assert(!!layer.hidden === expected.hidden && (!!layer.hidden || !!group?.hidden) === expected.effectiveHidden, `图层「${expected.name}」隐藏状态不符`);
    assert(group?.name === expected.group?.name && !!group?.hidden === !!expected.group?.hidden, `图层「${expected.name}」分组不符`);
    if (expected.text) {
      const t = layer.text;
      assert(t && normalizeCopy(t.text) === normalizeCopy(expected.text.value) && t.style?.font?.name === expected.text.font && Math.abs((t.style.fontSize ?? 0) - expected.text.fontSize) <= 1e-5 && t.transform?.length === 6 && t.transform.every((v, k) => Math.abs(v - expected.text!.transform[k]) <= 1e-5), `文字层「${expected.name}」缺少可编辑内容或排版数据不符`);
      if (expected.text.fauxBold !== undefined) assert(!!t.style?.fauxBold === expected.text.fauxBold, `文字层「${expected.name}」粗体不符`);
      if (expected.text.stroke) {
        const strokes = layer.effects?.stroke, stroke = strokes?.[0], rgb = parseInt(expected.text.stroke.color.slice(1), 16), color = stroke?.color;
        assert(strokes?.length === 1 && stroke?.enabled && stroke.position === 'center' && stroke.fillType === 'color' && stroke.blendMode === 'normal' && Math.abs((stroke.opacity ?? 0) - 1) < 1e-5 && stroke.size?.units === 'Pixels' && Math.abs(stroke.size.value - expected.text.stroke.width) < 1e-5 && color && 'r' in color && Math.abs(color.r - (rgb >> 16)) < 1e-3 && Math.abs(color.g - ((rgb >> 8) & 255)) < 1e-3 && Math.abs(color.b - (rgb & 255)) < 1e-3, `文字层「${expected.name}」描边效果不符`);
      }
      textCount++;
    } else assert(!layer.text, `图层「${expected.name}」不应写入未验证的文字字体`);
    assert(layer.imageData && layer.imageData.width === expected.width && layer.imageData.height === expected.height, `图层「${expected.name}」像素数据不完整`);
  }
  assert(psd.imageData, 'PSD缺少真实合成图像素');
  const compositeEvidence = inspectSamples(psd.imageData, manifest, 'PSD合成图', true);
  // 从读回的各层独立重合成，而不是再次比较写入时的同一张合成缓存。
  const assembled = canvas(manifest.width, manifest.height);
  for (let i = 0; i < actual.length; i++) {
    if (manifest.layers[i].effectiveHidden) continue;
    const l = actual[i].layer, p = l.imageData!, c = canvas(p.width, p.height), image = c.ctx.createImageData(p.width, p.height);
    image.data.set(p.data); c.ctx.putImageData(image, 0, 0); assembled.ctx.drawImage(c.canvas, l.left!, l.top!);
    c.canvas.width = c.canvas.height = 1;
  }
  const layersEvidence = inspectSamples(assembled.ctx.getImageData(0, 0, manifest.width, manifest.height), manifest, '读回图层重合成');
  assembled.canvas.width = assembled.canvas.height = 1;
  return [
    { rule: 'psd-readback', passed: true, evidence: `PSD真实读回，${manifest.width}×${manifest.height}` },
    { rule: 'psd-layer-order', passed: true, evidence: `${actual.length}层的名称、底到顶顺序、隐藏状态与分组一致` },
    { rule: 'psd-layer-geometry', passed: true, evidence: `${actual.length}层逐层位置与尺寸一致` },
    { rule: 'psd-editable-text', passed: true, evidence: `${textCount}层保留原生文字内容、字体、字号与变换` },
    { rule: 'psd-composite', passed: true, evidence: compositeEvidence },
    { rule: 'psd-layer-composite', passed: true, evidence: layersEvidence },
  ];
}
/** 不调用模型、不写文件；字体不可用时保留原位图并逐行说明。 */
export async function buildVerifiedPsd(input: PsdExportInput, fonts: PsdFontInventory): Promise<VerifiedPsdExport> {
  validateInput(input);
  assert(Array.isArray(fonts) && fonts.every(f => typeof f.postScriptName === 'string' && !!f.postScriptName), '本机字体清单无效');
  const { layeredPsdBytes, composePositionedLayers } = await import('./layering');
  const layers: ExportLayer[] = [], expected: LayerManifest[] = [], fallbackText: string[] = [];
  let editableTextCount = 0, totalPixels = 0;
  for (const original of input.layers) {
    const layer = { ...original }, rect = await geometry(layer, input.width, input.height), t = layer.posterText;
    assert([rect.left, rect.top, rect.width, rect.height].every(Number.isSafeInteger) && rect.width > 0 && rect.height > 0 && rect.width <= 8192 && rect.height <= 8192 && rect.width * rect.height <= MAX_PIXELS, `图层「${layer.name}」尺寸超过上限`);
    totalPixels += rect.width * rect.height;
    assert(totalPixels <= MAX_TOTAL_PIXELS, '总图层像素超过安全上限，请减少全幅重复图层');
    const record: LayerManifest = { name: layer.name, ...rect, hidden: !!layer.hidden, effectiveHidden: !!layer.hidden || !!layer.group?.hidden, ...(layer.group ? { group: { name: layer.group.name, hidden: !!layer.group.hidden } } : {}) };
    if (t?.mode === 'editable') {
      safeText(t);
      if (t.confirmed && t.fontConfirmed && fonts.filter(f => f.postScriptName === t.fontPostScriptName).length === 1) {
        const { textData } = await import('./poster/export'), native = textData(t);
        record.text = { value: native.text, transform: [...native.transform!], font: t.fontPostScriptName, fontSize: t.fontSizePx,
          ...(layer.textFauxBold !== undefined ? { fauxBold: layer.textFauxBold } : {}), ...(layer.textStroke ? { stroke: { ...layer.textStroke } } : {}) };
        editableTextCount++;
      } else {
        delete layer.posterText;
        fallbackText.push(`${layer.name}：${t.confirmedText}（${!t.confirmed ? '文字尚未确认' : !t.fontConfirmed ? '字体尚未确认' : '本机未真实登记该字体'}，已保留位图）`);
      }
    }
    layers.push(layer); expected.push(record);
  }
  const preview = await composePositionedLayers(layers, input.width, input.height), expectedPixels = await pixels(preview, input.width, input.height);
  const manifest: PsdExportManifest = { width: input.width, height: input.height, layers: expected, samples: samplePoints(input.width, input.height, expected).map(([x, y]) => ({ x, y, rgba: Array.from(expectedPixels.data.slice((y * input.width + x) * 4, (y * input.width + x) * 4 + 4)) })) };
  if (input.composite) inspectSamples(await pixels(input.composite, input.width, input.height), manifest, '画布预览');
  const bytes = await layeredPsdBytes({ width: input.width, height: input.height, composite: preview, layers }, input.dpi ?? 300);
  const checks = await verifyPsdBytes(bytes, manifest);
  return { bytes, preview, layerCount: layers.length, editableTextCount, fallbackText, checks, manifest };
}
