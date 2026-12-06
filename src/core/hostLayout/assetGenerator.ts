/**
 * 1:1 版式四路元素素材生成器（闭合 SVG 净化 + 纯画面透明主体重绘 + 低于 300DPI 自动 4x 超分 + 字体核验）。
 *
 * 全程支持依赖端口注入（`AssetGeneratorPorts`），离线单测零网络、零 GUI 依赖；
 * 跨桌面端与 Web 云端同源运行，图片解码与回退放大使用浏览器画布。
 */
import { upscaleHostLayoutPng } from '../../platform/hostLayout.ts';
import { sanitizeSvg } from '../sanitizeSvg.ts';
import { validateMediaPrompt } from '../mediaPromptRules.ts';
import { needsPrintSuperResolution } from '../upscaleModes.ts';
import { mmToPx } from '../layoutReplica/index.ts';
import type {
  EditableTextElement,
  LayoutBlueprint,
  PreflightWarning,
  ReplicaElement,
  ReplicaPageSpec,
  SmartBitmapElement,
  SvgVectorElement,
} from '../layoutReplica/index.ts';

/** 单个矢量或智能对象位图元素的二进制交付产物 */
export interface GeneratedElementAsset {
  elementId: string;
  kind: 'svg' | 'png';
  fileName: string;
  bytes: Uint8Array;
  intrinsicWidthPx: number;
  intrinsicHeightPx: number;
  upscaled4x?: boolean;
  upscaleEngine?: "pulse" | "bridge" | "canvas";
}

/** 位图生成或超分阶段返回的统一图像描述 */
export interface GeneratedBitmapPayload {
  widthPx: number;
  heightPx: number;
  pngBytes?: Uint8Array;
  imageSrc?: string;
  assetPath?: string;
  rgba?: Uint8ClampedArray;
  upscaleEngine?: "pulse" | "bridge" | "canvas";
}

/** 可注入的素材生成外部能力端口（便于离线单测与多引擎切换） */
export interface AssetGeneratorPorts {
  generateVectorSvg?: (req: {
    element: SvgVectorElement;
    page: ReplicaPageSpec;
    sourceImage?: string;
    mode: 'fine-vector' | 'llm-svg';
    signal?: AbortSignal;
  }) => Promise<{ svg: string; assetPath?: string }>;

  generateTransparentBitmap?: (req: {
    element: SmartBitmapElement;
    prompt: string;
    page: ReplicaPageSpec;
    sourceImage?: string;
    signal?: AbortSignal;
  }) => Promise<GeneratedBitmapPayload>;

  upscaleBitmap4x?: (req: {
    element: SmartBitmapElement;
    input: GeneratedBitmapPayload;
    scale: 4;
    page: ReplicaPageSpec;
    signal?: AbortSignal;
  }) => Promise<GeneratedBitmapPayload>;

  installedPostScriptFonts?: ReadonlySet<string> | readonly string[];
  fallbackFontPostScriptName?: string;
  fallbackFontFamily?: string;
}

/** 素材批量生成执行选项 */
export interface GenerateBlueprintAssetsOptions {
  ports?: Partial<AssetGeneratorPorts>;
  signal?: AbortSignal;
}

/** 素材批量生成汇总结果 */
export interface GenerateBlueprintAssetsResult {
  blueprint: LayoutBlueprint;
  assetsByElementId: Map<string, GeneratedElementAsset>;
  warnings: Array<PreflightWarning | { code: "ASSET_FALLBACK"; elementId: string; message: string }>;
}

const DEFAULT_FALLBACK_PS_FONT = 'MicrosoftYaHei';
const DEFAULT_FALLBACK_FONT_FAMILY = 'Microsoft YaHei';

/** CRC32 查表缓存（用于纯内存构造标准 PNG chunk 校验和） */
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let s1 = 1;
  let s2 = 0;
  for (let i = 0; i < bytes.length; i++) {
    s1 = (s1 + bytes[i]) % 65521;
    s2 = (s2 + s1) % 65521;
  }
  return ((s2 << 16) | s1) >>> 0;
}

function writeUint32BE(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function makePngChunk(typeAscii: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  writeUint32BE(chunk, 0, data.length);
  for (let i = 0; i < 4; i++) {
    chunk[4 + i] = typeAscii.charCodeAt(i) & 0xff;
  }
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  writeUint32BE(chunk, 8 + data.length, crc);
  return chunk;
}

/**
 * 纯内存编码标准合法的 RGBA PNG 字节流（无压缩 Zlib Store 块，零平台依赖，供离线 PSD linkedFiles 内嵌）
 */
export function encodeMinimalRgbaPng(
  width: number,
  height: number,
  rgba?: Uint8ClampedArray | Uint8Array,
): Uint8Array {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  if (![safeW, safeH].every(Number.isSafeInteger) || safeW * safeH > 60_000_000 ||
      (rgba && rgba.length !== safeW * safeH * 4)) throw Error('PNG 像素与尺寸不匹配或超出上限');
  const rowStride = 1 + safeW * 4;
  const rawScanlines = new Uint8Array(safeH * rowStride);

  const hasExactRgba = rgba !== undefined && rgba.length === safeW * safeH * 4;
  for (let y = 0; y < safeH; y++) {
    const rowOffset = y * rowStride;
    rawScanlines[rowOffset] = 0; // Filter type 0 (None)
    for (let x = 0; x < safeW; x++) {
      const dst = rowOffset + 1 + x * 4;
      if (hasExactRgba) {
        const src = (y * safeW + x) * 4;
        rawScanlines[dst] = rgba[src];
        rawScanlines[dst + 1] = rgba[src + 1];
        rawScanlines[dst + 2] = rgba[src + 2];
        rawScanlines[dst + 3] = rgba[src + 3];
      } else {
        rawScanlines[dst] = 56;
        rawScanlines[dst + 1] = 189;
        rawScanlines[dst + 2] = 248;
        rawScanlines[dst + 3] = 255;
      }
    }
  }

  // Zlib header (0x78, 0x01) + stored blocks (max 65535 bytes each) + Adler32
  const maxBlock = 65535;
  const blockCount = Math.max(1, Math.ceil(rawScanlines.length / maxBlock));
  const zlibData = new Uint8Array(2 + blockCount * 5 + rawScanlines.length + 4);
  zlibData[0] = 0x78;
  zlibData[1] = 0x01;

  let readPos = 0;
  let writePos = 2;
  for (let b = 0; b < blockCount; b++) {
    const isLast = b === blockCount - 1;
    const len = isLast ? rawScanlines.length - readPos : maxBlock;
    const nlen = (~len) & 0xffff;
    zlibData[writePos++] = isLast ? 0x01 : 0x00;
    zlibData[writePos++] = len & 0xff;
    zlibData[writePos++] = (len >>> 8) & 0xff;
    zlibData[writePos++] = nlen & 0xff;
    zlibData[writePos++] = (nlen >>> 8) & 0xff;
    zlibData.set(rawScanlines.subarray(readPos, readPos + len), writePos);
    writePos += len;
    readPos += len;
  }
  writeUint32BE(zlibData, writePos, adler32(rawScanlines));

  const ihdr = new Uint8Array(13);
  writeUint32BE(ihdr, 0, safeW);
  writeUint32BE(ihdr, 4, safeH);
  ihdr[8] = 8; // bit depth 8
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrChunk = makePngChunk('IHDR', ihdr);
  const idatChunk = makePngChunk('IDAT', zlibData);
  const iendChunk = makePngChunk('IEND', new Uint8Array(0));

  const out = new Uint8Array(
    signature.length + ihdrChunk.length + idatChunk.length + iendChunk.length,
  );
  let pos = 0;
  out.set(signature, pos);
  pos += signature.length;
  out.set(ihdrChunk, pos);
  pos += ihdrChunk.length;
  out.set(idatChunk, pos);
  pos += idatChunk.length;
  out.set(iendChunk, pos);
  return out;
}

function safeFileStem(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  return (cleaned || 'element').slice(0, 64);
}

/**
 * 依据 `mediaPromptRules.ts` 清洗并构建纯画面透明主体重绘提示词（零模型名、零参数词、零预算/节点ID、不画字）
 */
export function buildCleanSmartBitmapPrompt(element: SmartBitmapElement): string {
  const rawBase = (element.prompt || element.name || '商业产品主体').trim();

  // 若调用方已提供完全合规且无正向画字要求的描述，补充无字透明底约束后复核
  const preCheck = validateMediaPrompt(rawBase, { kind: 'image', localCaption: true });
  if (preCheck.length === 0 && rawBase.length > 0 && Array.from(rawBase).length <= 540) {
    const candidate = /无文字/u.test(rawBase)
      ? rawBase
      : `${rawBase}，轮廓干净清晰，透明背景，无文字，无水印`;
    if (validateMediaPrompt(candidate, { kind: 'image', localCaption: true }).length === 0) {
      return candidate;
    }
  }

  const scrubbed = rawBase
    .replace(
      /\b(?:gpt-image-[\w.-]+|nano-banana(?:-[\w.-]+)?|seedream[- ]?[\d.]+|flux[- ][\w.-]+|qwen-image[- ]?[\d.]+)\b/giu,
      '',
    )
    .replace(
      /\b(?:quality|size|resolution|aspect|width|height|seed|steps|cfg|model|runId|assetId|modelId|nodeId|maxCost|costLimit|maxCalls|requestCount|callLimit|maxRetries|timeout(?:Ms)?)\s*(?:[:=]\s*[^\s，,。；;]*)?/giu,
      '',
    )
    .replace(/(?:^|[^\w])(?:n_|agent_)[\w-]+/giu, ' ')
    .replace(/\b(?:4K|8K|16K|\d+\s*dpi|\d+\s*ms)\b/giu, '')
    .replace(
      /(?:预算|费用|花费|成本|请求次数|调用次数|重试|超时|毫秒|节点\s*ID|Agent|总控|本节点模型|规划器?)[^，,。；;\n]*/giu,
      '',
    )
    .replace(
      /(?:不得|禁止|严禁|不允许|务必|必须)[^。；\n]{0,50}(?:请求|调用|重试|超时|费用|预算|收费|换模型|更换模型|用户确认|授权|上游|节点|原始需求|硬性约束|声称|核验|读取|查看)/giu,
      '',
    )
    .replace(
      /(?:写上|写着|写|画上|画|印上|印|绘制|生成|添加|配上|配有|附上|标注|显示|呈现|带有|加上)[^，,。；;\n]{0,16}(?:文字|字样|字幕|标题|标语|文案|配字|汉字|中文)/gu,
      '',
    )
    .replace(/\b(?:draw|write|render|paint|print|add|include|display|show|with)\b[^.;\n]{0,60}\b(?:text|caption|lettering|words|letters|typography|slogan)\b/giu, '')
    .replace(/[，,。；;\s]+/gu, ' ')
    .trim();

  const subjectCore =
    Array.from(scrubbed || element.name || '独立商业静物主体')
      .slice(0, 160)
      .join('')
      .trim() || '独立商业静物主体';

  const built = `「${subjectCore}」独立主体特写，自然商业摄影布光，边缘干净锐利，透明背景，无文字，无水印`;
  if (validateMediaPrompt(built, { kind: 'image', localCaption: true }).length === 0) {
    return built;
  }

  return '独立商业静物主体特写，自然商业摄影布光，边缘干净锐利，透明背景，无文字，无水印';
}

function buildDefaultFallbackSvg(element: SvgVectorElement): string {
  const w = Math.max(16, Math.round(element.boxMm.widthMm * 4));
  const h = Math.max(16, Math.round(element.boxMm.heightMm * 4));
  const fill =
    element.fillHintHex && /^#[0-9a-fA-F]{6}$/.test(element.fillHintHex)
      ? element.fillHintHex
      : '#3B82F6';
  const rx = Math.min(w, h) * 0.18;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="${rx.toFixed(1)}" fill="${fill}"/></svg>`;
}


export function normalizeCropRatio(value: unknown): [number, number, number, number] | undefined {
  if (!Array.isArray(value) || value.length !== 4 ||
      !value.every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1)) return;
  const [x, y, width, height] = value;
  if (width <= 0 || height <= 0 || x + width > 1.00001 || y + height > 1.00001) return;
  return [x, y, Math.min(width, 1 - x), Math.min(height, 1 - y)];
}

export type LayoutImagePixels = { width: number; height: number; data: Uint8ClampedArray };

export async function loadLayoutImage(source: string, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const { loadImage } = await import('../imagePixels');
  const image = await loadImage(source);
  signal?.throwIfAborted();
  return image;
}

function makeCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw Error('当前环境无法处理参考图像素');
  context.imageSmoothingQuality = 'high';
  return { canvas, context };
}

export function sampleLayoutImage(
  image: HTMLImageElement, ratio: [number, number, number, number] = [0, 0, 1, 1],
  maxSide = 320, exactSize?: { width: number; height: number },
): LayoutImagePixels {
  const [x, y, w, h] = cropPixels(image, ratio);
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const width = exactSize?.width ?? Math.max(1, Math.round(w * scale));
  const height = exactSize?.height ?? Math.max(1, Math.round(h * scale));
  const { canvas, context } = makeCanvas(width, height);
  try {
    context.drawImage(image, x, y, w, h, 0, 0, width, height);
    return { width, height, data: context.getImageData(0, 0, width, height).data };
  } finally { canvas.width = canvas.height = 1; }
}

function cropPixels(image: HTMLImageElement, ratio: [number, number, number, number]) {
  const [x, y, w, h] = ratio;
  return [x * image.naturalWidth, y * image.naturalHeight, w * image.naturalWidth, h * image.naturalHeight] as const;
}

async function canvasBitmap(canvas: HTMLCanvasElement, signal?: AbortSignal): Promise<GeneratedBitmapPayload> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(result => result ? resolve(result) : reject(Error('无法编码排版用 PNG')), 'image/png');
  });
  const pngBytes = new Uint8Array(await blob.arrayBuffer());
  signal?.throwIfAborted();
  return { widthPx: canvas.width, heightPx: canvas.height, pngBytes };
}

async function prepareReferenceBitmap(
  element: SmartBitmapElement, sourceImage: string | undefined, signal?: AbortSignal,
): Promise<GeneratedBitmapPayload> {
  const source = element.imageSrc || sourceImage;
  if (!source) throw Error('缺少可用于重建位图图层的参考图');
  const ratio = (element.imageSrc ? undefined : normalizeCropRatio(element.sourceCropRatio)) ?? [0, 0, 1, 1];
  if (typeof document === 'undefined') {
    // A complete PNG can be embedded unchanged without a decoder in headless environments.
    if (!/^data:image\/png;base64,/i.test(source) || ratio.some((v, i) => v !== [0, 0, 1, 1][i])) {
      throw Error('当前环境无法裁剪参考图，请用桌面版或网页重新运行');
    }
    const bytes = Uint8Array.from(atob(source.slice(source.indexOf(',') + 1)), ch => ch.charCodeAt(0));
    return { ...pngDimensions(bytes), pngBytes: bytes, imageSrc: source };
  }
  const image = await loadLayoutImage(source, signal);
  const [x, y, w, h] = cropPixels(image, ratio);
  const width = Math.max(1, Math.round(w));
  const height = Math.max(1, Math.round(h));
  if (Math.max(width, height) > 16384 || width * height > 60_000_000) throw Error('参考图裁剪区域过大');
  const { canvas, context } = makeCanvas(width, height);
  try {
    context.drawImage(image, x, y, w, h, 0, 0, width, height);
    return await canvasBitmap(canvas, signal);
  } finally { canvas.width = canvas.height = 1; }
}

function pngDimensions(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 33 || view.getUint32(0) !== 0x89504e47 || view.getUint32(12) !== 0x49484452) {
    throw Error('图片引擎未返回有效的 PNG');
  }
  return { widthPx: view.getUint32(16), heightPx: view.getUint32(20) };
}

async function upscaleReferenceBitmap(
  input: GeneratedBitmapPayload, page: ReplicaPageSpec, signal?: AbortSignal,
): Promise<GeneratedBitmapPayload> {
  const bytes = input.pngBytes ?? (input.rgba ? encodeMinimalRgbaPng(input.widthPx, input.heightPx, input.rgba) : undefined);
  if (!bytes) return input;
  const { widthPx, heightPx } = pngDimensions(bytes);
  const width = widthPx * 4, height = heightPx * 4;
  if (Math.max(width, height) > 16384 || width * height > 60_000_000) return input;
  try {
    const result = await upscaleHostLayoutPng(bytes, widthPx, heightPx, page.dpi, signal);
    if (result) {
      const size = pngDimensions(result.bytes);
      if (size.widthPx === width && size.heightPx === height) {
        return { ...size, pngBytes: result.bytes, upscaleEngine: result.engine };
      }
    }
  } catch {
    signal?.throwIfAborted();
  }
  if (typeof document === 'undefined') return input;
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
  try {
    const image = await loadLayoutImage(url, signal);
    const { canvas, context } = makeCanvas(width, height);
    try {
      context.drawImage(image, 0, 0, width, height);
      return { ...await canvasBitmap(canvas, signal), upscaleEngine: 'canvas' };
    } finally { canvas.width = canvas.height = 1; }
  } finally { URL.revokeObjectURL(url); }
}

async function generateReferenceVector(
  element: SvgVectorElement, sourceImage: string | undefined, signal?: AbortSignal,
): Promise<{ svg: string }> {
  if (!sourceImage || typeof document === 'undefined') throw Error('缺少可矢量化的参考图像素');
  const ratio = normalizeCropRatio(element.sourceCropRatio);
  if (!ratio) throw Error('缺少矢量图层的参考图裁剪框');
  const image = await loadLayoutImage(sourceImage, signal);
  const { width, height, data } = sampleLayoutImage(image, ratio, 1536);
  const { vectorUpscale } = await import('../enhanceVector');
  const result = await vectorUpscale({ width, height, rgba: data }, { width, height }, { tolerance: .75 }, { signal });
  if (!result.suitable) throw Error('参考图超出本机精细矢量化的保真范围');
  return { svg: result.svg };
}

function normalizeFontSet(
  fonts?: ReadonlySet<string> | readonly string[],
): ReadonlySet<string> | undefined {
  if (!fonts) {
    return undefined;
  }
  if (fonts instanceof Set) {
    return fonts;
  }
  return new Set(fonts);
}

/**
 * 生成或补齐版式蓝图中全部可见元素的可交付素材：
 * - `'parametric-vector'`：零像素描摹，原样保留精确几何与原生填充；
 * - `'svg-vector'`：调用 `generateVectorSvg` 并经 `sanitizeSvg` 净化，输出闭合 SVG 字符串与 UTF-8 字节；
 * - `'smart-bitmap'`：构建符合 `mediaPromptRules` 的纯画面提示词生成透明位图，低于 300DPI 时自动串联 `upscaleBitmap4x`（PULSE v0.4.1 4x 超分钩子）；
 * - `'editable-text'`：核验本机 `installedPostScriptFonts`，缺失字体自动回退 `MicrosoftYaHei` 并登记 `MISSING_FONT_FALLBACK` 告警。
 */
export async function generateBlueprintAssets(
  blueprint: LayoutBlueprint,
  options?: GenerateBlueprintAssetsOptions,
): Promise<GenerateBlueprintAssetsResult> {
  const signal = options?.signal;
  signal?.throwIfAborted();

  const ports = options?.ports;
  const page = blueprint.page;
  const fontSet = normalizeFontSet(ports?.installedPostScriptFonts);
  const fallbackPsFont = ports?.fallbackFontPostScriptName || DEFAULT_FALLBACK_PS_FONT;
  const fallbackFamily = ports?.fallbackFontFamily || DEFAULT_FALLBACK_FONT_FAMILY;

  const assetsByElementId = new Map<string, GeneratedElementAsset>();
  const warnings: GenerateBlueprintAssetsResult["warnings"] = [];

  const generateElement = async (origEl: ReplicaElement): Promise<ReplicaElement> => {
    signal?.throwIfAborted();

    if (!origEl.visible) {
      return structuredClone(origEl);
    }

    if (origEl.kind === 'parametric-vector') {
      return structuredClone(origEl);
    }

    if (origEl.kind === 'svg-vector') {
      const el: SvgVectorElement = structuredClone(origEl);
      const mode = el.svgMode ?? 'fine-vector';
      let rawSvg = el.svgContent?.trim() ?? '';

      const vectorPort = ports?.generateVectorSvg;
      if (!rawSvg) {
        try {
          const generated = vectorPort
            ? await vectorPort({ element: el, page, sourceImage: blueprint.sourceImage, mode, signal })
            : await generateReferenceVector(el, blueprint.sourceImage, signal);
          rawSvg = generated.svg;
          if ('assetPath' in generated && typeof generated.assetPath === 'string') el.svgAssetPath = generated.assetPath;
        } catch (error) {
          signal?.throwIfAborted();
          if (vectorPort) throw error;
        }
      }
      let cleanSvg = rawSvg ? sanitizeSvg(rawSvg) : '';
      if (!/^<svg\b[\s\S]*<\/svg>$/i.test(cleanSvg.trim()) || !/<(?:path|rect|circle|ellipse|polygon)\b/i.test(cleanSvg)) {
        cleanSvg = sanitizeSvg(buildDefaultFallbackSvg(el));
        delete el.svgAssetPath;
        warnings.push({ code: 'ASSET_FALLBACK', elementId: el.id, message: '「' + el.name + '」已回退为近似几何矢量。' });
      }
      el.svgMode = mode;
      el.svgContent = cleanSvg;

      const svgBytes = new TextEncoder().encode(cleanSvg);
      const targetW = Math.max(1, mmToPx(Math.max(0.5, el.boxMm.widthMm), page.dpi));
      const targetH = Math.max(1, mmToPx(Math.max(0.5, el.boxMm.heightMm), page.dpi));

      assetsByElementId.set(el.id, {
        elementId: el.id,
        kind: 'svg',
        fileName: `${safeFileStem(el.id)}.svg`,
        bytes: svgBytes,
        intrinsicWidthPx: targetW,
        intrinsicHeightPx: targetH,
      });

      return el;
    }

    if (origEl.kind === 'smart-bitmap') {
      const el: SmartBitmapElement = structuredClone(origEl);
      const cleanPrompt = buildCleanSmartBitmapPrompt(el);
      el.prompt = cleanPrompt;

      let currentBmp: GeneratedBitmapPayload;
      if (ports?.generateTransparentBitmap) {
        currentBmp = await ports.generateTransparentBitmap({
          element: el,
          prompt: cleanPrompt,
          page,
          sourceImage: blueprint.sourceImage,
          signal,
        });
      } else {
        currentBmp = await prepareReferenceBitmap(el, blueprint.sourceImage, signal);
      }
      signal?.throwIfAborted();
      const srCheck = needsPrintSuperResolution(
        currentBmp.widthPx,
        currentBmp.heightPx,
        Math.max(0.5, el.boxMm.widthMm),
        Math.max(0.5, el.boxMm.heightMm),
        page.dpi,
      );

      let upscaled4x = Boolean(el.upscaled4x);
      if (srCheck.needed) {
        signal?.throwIfAborted();
        if (ports?.upscaleBitmap4x) {
          currentBmp = await ports.upscaleBitmap4x({
            element: el,
            input: currentBmp,
            scale: 4,
            page,
            signal,
          });
          upscaled4x = true;
        } else {
          const resized = await upscaleReferenceBitmap(currentBmp, page, signal);
          upscaled4x = resized !== currentBmp;
          currentBmp = resized;
          if (resized.upscaleEngine === 'canvas') warnings.push({
            code: 'ASSET_FALLBACK', elementId: el.id, message: '「' + el.name + '」本机超分不可用，已使用画布 4× 插值。',
          });
        }
      }

      el.intrinsicWidthPx = Math.max(1, Math.round(currentBmp.widthPx));
      el.intrinsicHeightPx = Math.max(1, Math.round(currentBmp.heightPx));
      el.upscaled4x = upscaled4x;
      if (currentBmp.imageSrc) {
        el.imageSrc = currentBmp.imageSrc;
      }
      el.imageAssetPath = currentBmp.assetPath;
      if (currentBmp.pngBytes && !currentBmp.imageSrc) el.imageSrc = undefined;

      const pngBytes =
        currentBmp.pngBytes && currentBmp.pngBytes.byteLength >= 32
          ? currentBmp.pngBytes
          : encodeMinimalRgbaPng(el.intrinsicWidthPx, el.intrinsicHeightPx, currentBmp.rgba);

      if (typeof document !== 'undefined' && !el.imageSrc) {
        const { blobDataUrl } = await import('../imagePixels');
        el.imageSrc = await blobDataUrl(new Blob([new Uint8Array(pngBytes)], { type: 'image/png' }));
      }
      signal?.throwIfAborted();
      assetsByElementId.set(el.id, {
        elementId: el.id,
        kind: 'png',
        fileName: `${safeFileStem(el.id)}${upscaled4x ? '_4x_300dpi' : ''}.png`,
        bytes: pngBytes,
        intrinsicWidthPx: el.intrinsicWidthPx,
        intrinsicHeightPx: el.intrinsicHeightPx,
        upscaled4x,
        upscaleEngine: currentBmp.upscaleEngine,
      });

      return el;
    }

    // editable-text：核验本机 PostScript 字体清单
    const el: EditableTextElement = structuredClone(origEl);
    const requestedFont = el.fontPostScriptName?.trim() || fallbackPsFont;

    if (fontSet && fontSet.size > 0 && !fontSet.has(requestedFont)) {
      const chosenFallback =
        el.bold && fontSet.has(`${fallbackPsFont}-Bold`)
          ? `${fallbackPsFont}-Bold`
          : fontSet.has(fallbackPsFont)
            ? fallbackPsFont
            : ([...fontSet][0] ?? fallbackPsFont);

      warnings.push({
        code: 'MISSING_FONT_FALLBACK',
        elementId: el.id,
        message: `文字图层「${el.name}」原字体 ${requestedFont} 未在本机安装，已自动回退为安全可编辑字体 ${chosenFallback}。`,
      });

      el.fontPostScriptName = chosenFallback;
      el.fontFamily = fallbackFamily;
    } else {
      el.fontPostScriptName = requestedFont;
      el.fontFamily = el.fontFamily?.trim() || fallbackFamily;
    }

    return el;
  };
  const updatedElements: ReplicaElement[] = [];
  // Serialize heavy raster and GPU work so several image layers cannot exhaust the same engine.
  for (const element of blueprint.elements) updatedElements.push(await generateElement(element));

  return {
    blueprint: {
      ...blueprint,
      elements: updatedElements,
    },
    assetsByElementId,
    warnings,
  };
}
