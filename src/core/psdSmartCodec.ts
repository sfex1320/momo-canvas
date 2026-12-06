/**
 * 工业级 PSD 智能对象、原生矢量形状与出血/安全参考线编码器
 *
 * 设计铁律：
 * 1. 向 ag-psd 写入参考线 `gridAndGuidesInformation.guides` 时，`location` 直接存像素坐标 `px`（禁止乘 32）。
 * 2. 智能对象严禁栅格化丢弃原始文件：`.svg`（vector）与 `.png`（raster）完整写入 `psd.linkedFiles` 并挂载 8 点 `placedLayer.transform`。
 * 3. 全程基于纯内存 `Uint8ClampedArray` `imageData` 与 Web Crypto `crypto.subtle`，零 DOM Canvas / Node 专属依赖，桌面端与 Web 端通用。
 */
import { initializeCanvas, readPsd, writePsdUint8Array } from 'ag-psd';
import type {
  BezierKnot,
  BezierPath,
  ColorStop,
  Layer,
  LayerTextData,
  LinkedFile,
  PlacedLayer,
  Psd,
  VectorContent,
} from 'ag-psd';

// 在无 DOM 的纯 Node / Web Worker 环境中为 ag-psd 注入纯内存 ImageData 工厂，浏览器环境保持原生行为
if (typeof document === 'undefined') {
  initializeCanvas(
    (() => {
      throw new Error('纯内存 ImageData 模式不支持创建 DOM Canvas，请传入 useImageData: true');
    }) as unknown as (width: number, height: number) => HTMLCanvasElement,
    (width: number, height: number) =>
      ({
        width,
        height,
        data: new Uint8ClampedArray(width * height * 4),
        colorSpace: 'srgb',
      }) as ImageData,
  );
}

/** PSD 出血裁切线或安全边距参考线定义（location 单位固定为像素 px） */
export type SmartPsdGuide = {
  location: number;
  direction: 'horizontal' | 'vertical';
  kind: 'trim' | 'safe';
};

/** 页面像素尺寸与出血/安全边距参数 */
export type SmartPsdPagePixels = {
  trimWidthPx: number;
  trimHeightPx: number;
  bleedPx: number;
  safePx: number;
  dpi?: number;
};

/** 跨平台纯内存 RGBA 像素缓冲（兼容浏览器 ImageData 与纯 Node 环境） */
export type SmartPsdImageData = {
  width: number;
  height: number;
  data: Uint8ClampedArray;
};

/** 原生参数化矢量形状枚举类型 */
export type SmartPsdVectorShapeKind = 'rect' | 'round-rect' | 'ellipse' | 'pill' | 'line';

/** 渐变色标定义 */
export type SmartPsdGradientStop = {
  offset: number;
  r: number;
  g: number;
  b: number;
};

/** 原生矢量填充定义 */
export type SmartPsdVectorFill =
  | { type: 'solid'; r: number; g: number; b: number }
  | {
      type: 'linear-gradient' | 'radial-gradient';
      angleDeg?: number;
      stops: Array<SmartPsdGradientStop>;
    };

/** 原生矢量描边定义 */
export type SmartPsdVectorStroke = {
  r: number;
  g: number;
  b: number;
  widthPx: number;
};

/** 所有图层的公共几何与外观属性 */
export type SmartPsdLayerCommon = {
  name: string;
  left: number;
  top: number;
  width: number;
  height: number;
  hidden?: boolean;
  opacity?: number;
  previewImageData?: SmartPsdImageData;
};

/** 原生矢量形状图层输入 */
export type SmartPsdVectorShapeLayerInput = SmartPsdLayerCommon & {
  kind: 'vector-shape';
  shape: SmartPsdVectorShapeKind;
  cornerRadiusPx?: number;
  fill: SmartPsdVectorFill;
  stroke?: SmartPsdVectorStroke;
};

/** 嵌入型智能对象图层输入（保留完整 SVG 或高分 PNG 原始字节） */
export type SmartPsdSmartObjectLayerInput = SmartPsdLayerCommon & {
  kind: 'smart-object';
  fileName: string;
  fileKind: 'svg' | 'png';
  fileBytes: Uint8Array;
  intrinsicWidth: number;
  intrinsicHeight: number;
};

/** 原生可编辑文字图层输入 */
export type SmartPsdEditableTextLayerInput = SmartPsdLayerCommon & {
  kind: 'editable-text';
  text: string;
  postScriptName: string;
  fontSizePx: number;
  color: { r: number; g: number; b: number };
  align?: 'left' | 'center' | 'right';
  lineHeightPx?: number;
  tracking?: number;
  fauxBold?: boolean;
  transform?: [number, number, number, number, number, number];
};

/** 普通位图图层输入 */
export type SmartPsdPixelLayerInput = SmartPsdLayerCommon & {
  kind: 'pixel';
  imageData: SmartPsdImageData;
};

/** 支持的四类增强 PSD 图层联合输入 */
export type SmartPsdLayerInput =
  | SmartPsdVectorShapeLayerInput
  | SmartPsdSmartObjectLayerInput
  | SmartPsdEditableTextLayerInput
  | SmartPsdPixelLayerInput;

/** 构建增强型智能对象 PSD 的完整输入 */
export type SmartPsdInput = {
  page: SmartPsdPagePixels;
  layers: SmartPsdLayerInput[];
  compositeImageData?: SmartPsdImageData;
};

/** 单层编码清单记录（供落盘后读回严格比对） */
export type SmartPsdLayerManifest = {
  index: number;
  name: string;
  kind: SmartPsdLayerInput['kind'];
  left: number;
  top: number;
  width: number;
  height: number;
  hidden: boolean;
  opacity: number;
  smartObject?: {
    linkedFileId: string;
    fileName: string;
    fileKind: 'svg' | 'png';
    placedType: 'vector' | 'raster';
    byteLength: number;
    sha256: string;
    intrinsicWidth: number;
    intrinsicHeight: number;
    dpi: number;
    transform: [number, number, number, number, number, number, number, number];
  };
  vectorShape?: {
    shape: SmartPsdVectorShapeKind;
    fillType: SmartPsdVectorFill['type'];
    pathCount: number;
    knotCount: number;
    hasStroke: boolean;
  };
  editableText?: {
    text: string;
    postScriptName: string;
    fontSizePx: number;
    color: { r: number; g: number; b: number };
    align: 'left' | 'center' | 'right';
    transform: [number, number, number, number, number, number];
  };
};

/** 增强型 PSD 构建产物核验清单 */
export type SmartPsdManifest = {
  width: number;
  height: number;
  trimWidthPx: number;
  trimHeightPx: number;
  bleedPx: number;
  safePx: number;
  dpi: number;
  guides: SmartPsdGuide[];
  layers: SmartPsdLayerManifest[];
};

/** 单项读回核验结果 */
export type SmartPsdVerificationCheck = {
  rule: string;
  passed: boolean;
  evidence: string;
};

/** 整体读回核验结果 */
export type SmartPsdVerificationResult = {
  passed: boolean;
  checks: SmartPsdVerificationCheck[];
};

/** 四分之一圆三次贝塞尔控制柄常数 4 * (sqrt(2) - 1) / 3 */
const BEZIER_ARC_KAPPA = 0.5522847498307936;
const PSD_MAX_DIMENSION = 30000;
const PSD_MAX_PIXELS = 64_000_000;
const PSD_MAX_TOTAL_PIXELS = 96_000_000;
const PSD_MAX_LINKED_BYTES = 128 * 1024 * 1024;

function assertValid(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`智能 PSD 编码器：${message}`);
  }
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function clampByte(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(255, Math.round(value)));
}

function normalizeTextContent(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/\n+$/g, '');
}

/** 拷贝为拥有独立 ArrayBuffer 的紧凑 Uint8Array（兼容 TS 严格模式 BufferSource） */
function cloneUint8Array(source: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(source.byteLength);
  copy.set(source);
  return copy;
}

/** 使用 Web Crypto 计算 SHA-256 十六进制字符串（Node 20+ 与现代浏览器原生内置） */
async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const bufferCopy = cloneUint8Array(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bufferCopy);
  const view = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < view.length; i++) {
    hex += view[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * 基于图层序号、文件名与内容哈希生成确定性的全小写标准 GUID（满足 ag-psd 严格正则校验）
 */
async function deriveDeterministicGuid(index: number, fileName: string, contentSha256: string): Promise<string> {
  const seed = new TextEncoder().encode(`momo-smart-psd:${index}:${fileName}:${contentSha256}`);
  const hash = await computeSha256Hex(seed);
  const p1 = hash.slice(0, 8);
  const p2 = hash.slice(8, 12);
  const p3 = `4${hash.slice(13, 16)}`;
  const variantNibble = ((parseInt(hash[16], 16) & 0x3) | 0x8).toString(16);
  const p4 = `${variantNibble}${hash.slice(17, 20)}`;
  const p5 = hash.slice(20, 32);
  return `${p1}-${p2}-${p3}-${p4}-${p5}`;
}

/**
 * 生成页面出血裁切线与安全边距参考线（单位：精确像素 px，绝不乘 32）
 */
export function buildPageGuidesPx(page: {
  trimWidthPx: number;
  trimHeightPx: number;
  bleedPx: number;
  safePx: number;
}): SmartPsdGuide[] {
  const { trimWidthPx, trimHeightPx, bleedPx, safePx } = page;
  assertValid(
    Number.isFinite(trimWidthPx) && trimWidthPx > 0 && Number.isFinite(trimHeightPx) && trimHeightPx > 0,
    '成品裁切宽高必须为正数',
  );
  assertValid(
    Number.isFinite(bleedPx) && bleedPx >= 0 && Number.isFinite(safePx) && safePx >= 0 && 2 * safePx < Math.min(trimWidthPx, trimHeightPx),
    '出血与安全边距必须非负，且安全框须保留正面积',
  );

  const guides: SmartPsdGuide[] = [];
  if (bleedPx > 0) {
    guides.push(
      { location: bleedPx, direction: 'vertical', kind: 'trim' },
      { location: bleedPx + trimWidthPx, direction: 'vertical', kind: 'trim' },
      { location: bleedPx, direction: 'horizontal', kind: 'trim' },
      { location: bleedPx + trimHeightPx, direction: 'horizontal', kind: 'trim' },
    );
  }
  if (safePx > 0) {
    guides.push(
      { location: bleedPx + safePx, direction: 'vertical', kind: 'safe' },
      { location: bleedPx + trimWidthPx - safePx, direction: 'vertical', kind: 'safe' },
      { location: bleedPx + safePx, direction: 'horizontal', kind: 'safe' },
      { location: bleedPx + trimHeightPx - safePx, direction: 'horizontal', kind: 'safe' },
    );
  }
  return guides;
}

/**
 * BezierKnot.points 使用文档像素坐标。ag-psd 写入文件时按文档宽高归一化至 [0, 1]。
 */
function buildVectorShapeBezierPath(layer: SmartPsdVectorShapeLayerInput): BezierPath {
  const x0 = layer.left;
  const y0 = layer.top;
  const x1 = layer.left + layer.width;
  const y1 = layer.top + layer.height;
  const cx = layer.left + layer.width / 2;
  const cy = layer.top + layer.height / 2;

  const sharpKnot = (x: number, y: number): BezierKnot => ({
    linked: true,
    points: [x, y, x, y, x, y],
  });

  if (layer.shape === 'rect' || layer.shape === 'line') {
    return {
      open: false,
      operation: 'combine',
      fillRule: 'non-zero',
      knots: [
        sharpKnot(x0, y0),
        sharpKnot(x1, y0),
        sharpKnot(x1, y1),
        sharpKnot(x0, y1),
      ],
    };
  }

  if (layer.shape === 'ellipse') {
    const rx = layer.width / 2;
    const ry = layer.height / 2;
    const kx = rx * BEZIER_ARC_KAPPA;
    const ky = ry * BEZIER_ARC_KAPPA;
    return {
      open: false,
      operation: 'combine',
      fillRule: 'non-zero',
      knots: [
        { linked: true, points: [cx - kx, y0, cx, y0, cx + kx, y0] },
        { linked: true, points: [x1, cy - ky, x1, cy, x1, cy + ky] },
        { linked: true, points: [cx + kx, y1, cx, y1, cx - kx, y1] },
        { linked: true, points: [x0, cy + ky, x0, cy, x0, cy - ky] },
      ],
    };
  }

  // 'round-rect' 或 'pill'
  const maxRadius = Math.min(layer.width, layer.height) / 2;
  const rawRadius =
    layer.shape === 'pill'
      ? maxRadius
      : (layer.cornerRadiusPx ?? Math.round(Math.min(layer.width, layer.height) * 0.15));
  const r = clampNumber(rawRadius, 0, maxRadius);

  if (r <= 0) {
    return {
      open: false,
      operation: 'combine',
      fillRule: 'non-zero',
      knots: [
        sharpKnot(x0, y0),
        sharpKnot(x1, y0),
        sharpKnot(x1, y1),
        sharpKnot(x0, y1),
      ],
    };
  }

  const c = r * BEZIER_ARC_KAPPA;
  return {
    open: false,
    operation: 'combine',
    fillRule: 'non-zero',
    knots: [
      { linked: false, points: [x0 + r - c, y0, x0 + r, y0, x0 + r, y0] },
      { linked: false, points: [x1 - r, y0, x1 - r, y0, x1 - r + c, y0] },
      { linked: false, points: [x1, y0 + r - c, x1, y0 + r, x1, y0 + r] },
      { linked: false, points: [x1, y1 - r, x1, y1 - r, x1, y1 - r + c] },
      { linked: false, points: [x1 - r + c, y1, x1 - r, y1, x1 - r, y1] },
      { linked: false, points: [x0 + r, y1, x0 + r, y1, x0 + r - c, y1] },
      { linked: false, points: [x0, y1 - r + c, x0, y1 - r, x0, y1 - r] },
      { linked: false, points: [x0, y0 + r, x0, y0 + r, x0, y0 + r - c] },
    ],
  };
}

function normalizedGradientStops(fill: Extract<SmartPsdVectorFill, { stops: SmartPsdGradientStop[] }>): SmartPsdGradientStop[] {
  if (fill.stops.length === 0) {
    return [{ offset: 0, r: 0, g: 0, b: 0 }, { offset: 1, r: 255, g: 255, b: 255 }];
  }
  const stops = fill.stops.map(stop => ({
    offset: clampNumber(stop.offset, 0, 1),
    r: clampByte(stop.r), g: clampByte(stop.g), b: clampByte(stop.b),
  })).sort((a, b) => a.offset - b.offset);
  if (stops.length === 1) return [{ ...stops[0], offset: 0 }, { ...stops[0], offset: 1 }];
  return stops;
}

/**
 * 将业务矢量填充配置转换为 ag-psd VectorContent 描述结构
 */
function buildAgPsdVectorFill(fill: SmartPsdVectorFill): VectorContent {
  if (fill.type === 'solid') {
    return {
      type: 'color',
      color: {
        r: clampByte(fill.r),
        g: clampByte(fill.g),
        b: clampByte(fill.b),
      },
    };
  }

  assertValid(fill.angleDeg === undefined || Number.isFinite(fill.angleDeg), "渐变角度无效");
  assertValid(fill.stops.every(stop => Number.isFinite(stop.offset)), "渐变色标位置无效");
  const colorStops: ColorStop[] = normalizedGradientStops(fill).map((stop) => ({
    color: {
      r: clampByte(stop.r),
      g: clampByte(stop.g),
      b: clampByte(stop.b),
    },
    location: clampNumber(stop.offset, 0, 1),
    midpoint: 0.5,
  }));

  return {
    type: 'solid',
    name: 'MOMO Gradient',
    style: fill.type === 'radial-gradient' ? 'radial' : 'linear',
    angle: Number.isFinite(fill.angleDeg) ? fill.angleDeg : 90,
    scale: 1,
    align: true,
    smoothness: 1,
    colorStops,
    opacityStops: [
      { opacity: 1, location: 0, midpoint: 0.5 },
      { opacity: 1, location: 1, midpoint: 0.5 },
    ],
  };
}

/** 对每层预先整理渐变色标和投影轴，逐像素采样只做插值。 */
function vectorFillSampler(fill: SmartPsdVectorFill): (u: number, v: number) => readonly number[] {
  if (fill.type === 'solid') {
    const color = [clampByte(fill.r), clampByte(fill.g), clampByte(fill.b)];
    return () => color;
  }
  const stops = normalizedGradientStops(fill);
  const first = stops[0];
  const last = stops[stops.length - 1];
  const rad = ((fill.angleDeg ?? 90) * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const extent = Math.abs(dx) + Math.abs(dy);
  const radial = fill.type === 'radial-gradient';
  return (u, v) => {
    const t = radial
      ? Math.hypot(u - 0.5, v - 0.5) * Math.SQRT2
      : ((u - 0.5) * dx + (v - 0.5) * dy) / extent + 0.5;
    if (t <= first.offset) return [first.r, first.g, first.b];
    for (let i = 1; i < stops.length; i++) {
      const from = stops[i - 1];
      const to = stops[i];
      if (t > to.offset) continue;
      const fraction = (t - from.offset) / (to.offset - from.offset);
      return [
        Math.round(from.r + (to.r - from.r) * fraction),
        Math.round(from.g + (to.g - from.g) * fraction),
        Math.round(from.b + (to.b - from.b) * fraction),
      ];
    }
    return [last.r, last.g, last.b];
  };
}

/** 判断局部像素中心是否位于矢量形状内部 */
function hitTestVectorShape(
  layer: SmartPsdVectorShapeLayerInput,
  px: number,
  py: number,
  inset = 0,
): boolean {
  const { shape } = layer;
  const width = layer.width - 2 * inset;
  const height = layer.height - 2 * inset;
  const x = px + 0.5 - inset;
  const y = py + 0.5 - inset;
  if (x < 0 || y < 0 || x >= width || y >= height) return false;
  if (shape === 'rect' || shape === 'line') {
    return true;
  }
  if (shape === 'ellipse') {
    const rx = Math.max(0.5, width / 2);
    const ry = Math.max(0.5, height / 2);
    const nx = (x - width / 2) / rx;
    const ny = (y - height / 2) / ry;
    return nx * nx + ny * ny <= 1;
  }
  const maxR = Math.min(width, height) / 2;
  const r = clampNumber(
    shape === 'pill' ? maxR : (layer.cornerRadiusPx ?? Math.round(Math.min(layer.width, layer.height) * 0.15)) - inset,
    0,
    maxR,
  );
  if (r <= 0) return true;
  const cx = x < r ? r : x > width - r ? width - r : x;
  const cy = y < r ? r : y > height - r ? height - r : y;
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

/** 校验并克隆外部传入的预览像素数据 */
function cloneValidatedImageData(
  img: SmartPsdImageData,
  expectedWidth: number,
  expectedHeight: number,
  label: string,
): SmartPsdImageData {
  assertValid(
    img.width === expectedWidth &&
      img.height === expectedHeight &&
      img.data instanceof Uint8ClampedArray &&
      img.data.length === expectedWidth * expectedHeight * 4,
    `${label}像素缓冲尺寸（${img.width}×${img.height}）与图层几何（${expectedWidth}×${expectedHeight}）不一致`,
  );
  const copy = new Uint8ClampedArray(img.data.length);
  copy.set(img.data);
  return { width: expectedWidth, height: expectedHeight, data: copy };
}

/** 为未提供 previewImageData 的图层生成精确尺寸的纯内存 RGBA 缓冲 */
function synthesizeLayerImageData(layer: SmartPsdLayerInput): SmartPsdImageData {
  const { width, height } = layer;
  if (layer.kind === 'pixel') {
    return cloneValidatedImageData(layer.imageData, width, height, `图层「${layer.name}」`);
  }
  if (layer.previewImageData) {
    return cloneValidatedImageData(
      layer.previewImageData,
      width,
      height,
      `图层「${layer.name}」预览`,
    );
  }

  const data = new Uint8ClampedArray(width * height * 4);

  if (layer.kind === 'vector-shape') {
    const strokeWidth = layer.stroke?.widthPx ?? 0;
    const strokeColor = layer.stroke && [clampByte(layer.stroke.r), clampByte(layer.stroke.g), clampByte(layer.stroke.b)];
    if (layer.shape === 'rect' && layer.fill.type === 'solid' && !strokeWidth) {
      const r = clampByte(layer.fill.r);
      const g = clampByte(layer.fill.g);
      const b = clampByte(layer.fill.b);
      for (let i = 0; i < data.length; i += 4) {
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
        data[i + 3] = 255;
      }
      return { width, height, data };
    }
    const sample = vectorFillSampler(layer.fill);
    const invW = 1 / width;
    const invH = 1 / height;
    for (let y = 0; y < height; y++) {
      const v = (y + 0.5) * invH;
      for (let x = 0; x < width; x++) {
        if (!hitTestVectorShape(layer, x, y)) continue;
        const insideStroke = strokeWidth > 0 && !hitTestVectorShape(layer, x, y, strokeWidth);
        const [r, g, b] = insideStroke && strokeColor ? strokeColor : sample((x + 0.5) * invW, v);
        const offset = (y * width + x) * 4;
        data[offset] = r;
        data[offset + 1] = g;
        data[offset + 2] = b;
        data[offset + 3] = 255;
      }
    }
    return { width, height, data };
  }

  if (layer.kind === 'smart-object') {
    const [r, g, b] = layer.fileKind === 'svg' ? [59, 130, 246] : [56, 189, 248];
    for (let i = 0; i < data.length; i += 4) {
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
    return { width, height, data };
  }

  if (layer.kind === 'editable-text') {
    const r = clampByte(layer.color.r);
    const g = clampByte(layer.color.g);
    const b = clampByte(layer.color.b);
    const barH = Math.max(1, Math.min(height, Math.round(layer.fontSizePx * 0.72)));
    for (let y = 0; y < barH; y++) {
      for (let x = 0; x < width; x++) {
        const offset = (y * width + x) * 4;
        data[offset] = r;
        data[offset + 1] = g;
        data[offset + 2] = b;
        data[offset + 3] = 220;
      }
    }
    return { width, height, data };
  }

  return { width, height, data };
}

/** 将所有可见图层按底→顶顺序在纯内存中合成为整幅画布 RGBA 图像 */
function composeCanvasPixels(
  canvasWidth: number,
  canvasHeight: number,
  layers: Array<{
    left: number;
    top: number;
    width: number;
    height: number;
    hidden: boolean;
    opacity: number;
    imageData: SmartPsdImageData;
  }>,
): SmartPsdImageData {
  const out = new Uint8ClampedArray(canvasWidth * canvasHeight * 4);
  // 默认铺白底以对齐印刷页面视觉背景
  out.fill(255);

  for (const layer of layers) {
    if (layer.hidden || layer.opacity <= 0) continue;
    const xStart = Math.max(0, layer.left);
    const yStart = Math.max(0, layer.top);
    const xEnd = Math.min(canvasWidth, layer.left + layer.width);
    const yEnd = Math.min(canvasHeight, layer.top + layer.height);
    if (xStart >= xEnd || yStart >= yEnd) continue;

    const src = layer.imageData.data;
    const layerOpacity = clampNumber(layer.opacity, 0, 1);

    for (let cy = yStart; cy < yEnd; cy++) {
      const ly = cy - layer.top;
      for (let cx = xStart; cx < xEnd; cx++) {
        const lx = cx - layer.left;
        const sIdx = (ly * layer.width + lx) * 4;
        const alpha = (src[sIdx + 3] / 255) * layerOpacity;
        if (alpha <= 0) continue;
        const dIdx = (cy * canvasWidth + cx) * 4;
        const invAlpha = 1 - alpha;
        out[dIdx] = Math.round(src[sIdx] * alpha + out[dIdx] * invAlpha);
        out[dIdx + 1] = Math.round(src[sIdx + 1] * alpha + out[dIdx + 1] * invAlpha);
        out[dIdx + 2] = Math.round(src[sIdx + 2] * alpha + out[dIdx + 2] * invAlpha);
        out[dIdx + 3] = 255;
      }
    }
  }

  return { width: canvasWidth, height: canvasHeight, data: out };
}

/**
 * 构建工业级增强 PSD（含出血安全参考线、内嵌 SVG/PNG 智能对象、原生矢量形状与可编辑活字）
 */
export async function buildSmartPsd(
  input: SmartPsdInput,
): Promise<{ bytes: Uint8Array; manifest: SmartPsdManifest }> {
  assertValid(input && typeof input === 'object', '输入对象无效');
  const { page, layers } = input;
  assertValid(page && typeof page === 'object', '页面参数不能为空');
  assertValid(
    Number.isInteger(page.trimWidthPx) &&
      page.trimWidthPx > 0 &&
      Number.isInteger(page.trimHeightPx) &&
      page.trimHeightPx > 0,
    'trimWidthPx 与 trimHeightPx 必须为正整数',
  );
  assertValid(
    Number.isInteger(page.bleedPx) &&
      page.bleedPx >= 0 &&
      Number.isInteger(page.safePx) &&
      page.safePx >= 0,
    'bleedPx 与 safePx 必须为非负整数',
  );

  const dpi = page.dpi ?? 300;
  assertValid(Number.isFinite(dpi) && dpi > 0 && dpi <= 2400, 'DPI 必须在 (0, 2400] 范围内');

  const totalWidth = page.trimWidthPx + 2 * page.bleedPx;
  const totalHeight = page.trimHeightPx + 2 * page.bleedPx;
  assertValid(
    totalWidth <= PSD_MAX_DIMENSION &&
      totalHeight <= PSD_MAX_DIMENSION &&
      totalWidth * totalHeight <= PSD_MAX_PIXELS,
    `画布总尺寸 ${totalWidth}×${totalHeight} 超出 PSD 安全上限`,
  );
  assertValid(Array.isArray(layers) && layers.length > 0 && layers.length <= 256, '图层数量必须在 1 至 256 之间');

  const guides = buildPageGuidesPx(page);
  const linkedFiles: LinkedFile[] = [];
  const psdChildren: Layer[] = [];
  const layerManifests: SmartPsdLayerManifest[] = [];
  const compositingInputs: Array<{
    left: number;
    top: number;
    width: number;
    height: number;
    hidden: boolean;
    opacity: number;
    imageData: SmartPsdImageData;
  }> = [];

  let textLayerIndex = 0;
  let totalPixels = totalWidth * totalHeight;
  let totalLinkedBytes = 0;

  for (let i = 0; i < layers.length; i++) {
    const item = layers[i];
    assertValid(
      typeof item.name === 'string' && item.name.trim().length > 0 && item.name.length <= 240,
      `第 ${i + 1} 层名称无效`,
    );
    assertValid(
      Number.isSafeInteger(item.left) && Math.abs(item.left) <= PSD_MAX_DIMENSION &&
        Number.isSafeInteger(item.top) && Math.abs(item.top) <= PSD_MAX_DIMENSION &&
        Number.isInteger(item.width) &&
        Number.isInteger(item.height) &&
        item.width > 0 &&
        item.height > 0 &&
        item.width <= PSD_MAX_DIMENSION &&
        item.height <= PSD_MAX_DIMENSION,
      `图层「${item.name}」边界框必须为有效整数且宽高大于 0`,
    );

    totalPixels += item.width * item.height;
    assertValid(totalPixels <= PSD_MAX_TOTAL_PIXELS, "合成图与各层累计像素超过 9600 万像素");
    assertValid(item.opacity === undefined || Number.isFinite(item.opacity), "图层不透明度必须为有效数字");
    const hidden = !!item.hidden;
    const opacity = item.opacity === undefined ? 1 : clampNumber(item.opacity, 0, 1);
    if (item.kind === "vector-shape") {
      assertValid(item.cornerRadiusPx === undefined || Number.isFinite(item.cornerRadiusPx), "原生形状圆角无效");
      assertValid(!item.stroke || Number.isFinite(item.stroke.widthPx) && item.stroke.widthPx >= 0, "原生形状描边无效");
    }
    const layerImageData = synthesizeLayerImageData(item);
    const right = item.left + item.width;
    const bottom = item.top + item.height;

    const psdLayer: Layer = {
      name: item.name,
      left: item.left,
      top: item.top,
      right,
      bottom,
      hidden,
      opacity,
      blendMode: 'normal',
      imageData: layerImageData,
    };

    const manifestRecord: SmartPsdLayerManifest = {
      index: i,
      name: item.name,
      kind: item.kind,
      left: item.left,
      top: item.top,
      width: item.width,
      height: item.height,
      hidden,
      opacity,
    };

    if (item.kind === 'smart-object') {
      assertValid(
        typeof item.fileName === 'string' && item.fileName.toLowerCase().endsWith('.' + item.fileKind),
        `智能对象图层「${item.name}」缺少文件名`,
      );
      assertValid(
        item.fileKind === 'svg' || item.fileKind === 'png',
        `智能对象图层「${item.name}」fileKind 必须为 svg 或 png`,
      );
      assertValid(
        item.fileBytes instanceof Uint8Array && item.fileBytes.byteLength > 0,
        `智能对象图层「${item.name}」fileBytes 不能为空`,
      );
      assertValid(
        Number.isFinite(item.intrinsicWidth) &&
          item.intrinsicWidth > 0 &&
          Number.isFinite(item.intrinsicHeight) &&
          item.intrinsicHeight > 0,
        `智能对象图层「${item.name}」intrinsicWidth / intrinsicHeight 必须大于 0`,
      );

      totalLinkedBytes += item.fileBytes.length;
      assertValid(totalLinkedBytes <= PSD_MAX_LINKED_BYTES, '智能对象内嵌文件累计超过 128 MiB');
      if (item.fileKind === 'png') {
        const data = item.fileBytes;
        const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
        assertValid(
          data.length >= 33 && view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a &&
            view.getUint32(8) === 13 && view.getUint32(12) === 0x49484452 &&
            view.getUint32(16) === item.intrinsicWidth && view.getUint32(20) === item.intrinsicHeight,
          `智能对象「${item.name}」PNG 文件头或固有尺寸无效`,
        );
      }
      const placedDpi = item.fileKind === 'png' ? 300 : dpi;
      const rawCopy = cloneUint8Array(item.fileBytes);
      const sha256 = await computeSha256Hex(rawCopy);
      const linkedFileId = await deriveDeterministicGuid(i, item.fileName, sha256);
      const placedType = item.fileKind === 'svg' ? 'vector' : 'raster';
      const transform: [number, number, number, number, number, number, number, number] = [
        item.left,
        item.top,
        right,
        item.top,
        right,
        bottom,
        item.left,
        bottom,
      ];

      linkedFiles.push({
        id: linkedFileId,
        name: item.fileName,
        type: item.fileKind === 'svg' ? 'svg ' : 'png ',
        data: rawCopy,
      });

      const placedLayer: PlacedLayer = {
        id: linkedFileId,
        placed: linkedFileId,
        type: placedType,
        pageNumber: 1,
        totalPages: 1,
        width: item.intrinsicWidth,
        height: item.intrinsicHeight,
        resolution: { units: 'Density', value: placedDpi },
        transform: [...transform],
      };
      psdLayer.placedLayer = placedLayer;

      manifestRecord.smartObject = {
        linkedFileId,
        fileName: item.fileName,
        fileKind: item.fileKind,
        placedType,
        byteLength: rawCopy.byteLength,
        sha256,
        intrinsicWidth: item.intrinsicWidth,
        intrinsicHeight: item.intrinsicHeight,
        dpi: placedDpi,
        transform,
      };
    } else if (item.kind === 'vector-shape') {
      assertValid(item.left >= 0 && item.top >= 0 && right <= totalWidth && bottom <= totalHeight, '原生形状必须位于含出血画布内');
      const bezierPath = buildVectorShapeBezierPath(item);
      const vectorFill = buildAgPsdVectorFill(item.fill);
      psdLayer.vectorMask = {
        paths: [bezierPath],
      };
      psdLayer.vectorFill = vectorFill;

      if (item.stroke && item.stroke.widthPx > 0) {
        psdLayer.vectorStroke = {
          strokeEnabled: true,
          fillEnabled: true,
          lineWidth: { units: 'Pixels', value: item.stroke.widthPx },
          lineDashOffset: { units: 'Pixels', value: 0 },
          miterLimit: 100,
          lineCapType: 'butt',
          lineJoinType: 'miter',
          lineAlignment: 'inside',
          scaleLock: false,
          strokeAdjust: false,
          lineDashSet: [],
          blendMode: 'normal',
          opacity: 1,
          content: {
            type: 'color',
            color: {
              r: clampByte(item.stroke.r),
              g: clampByte(item.stroke.g),
              b: clampByte(item.stroke.b),
            },
          },
          resolution: dpi,
        };
      }

      manifestRecord.vectorShape = {
        shape: item.shape,
        fillType: item.fill.type,
        pathCount: 1,
        knotCount: bezierPath.knots.length,
        hasStroke: !!(item.stroke && item.stroke.widthPx > 0),
      };
    } else if (item.kind === 'editable-text') {
      assertValid(typeof item.text === 'string' && item.text.length <= 12000, '文字层内容无效或过长');
      const normalizedText = normalizeTextContent(item.text);
      assertValid(normalizedText.length > 0, `文字图层「${item.name}」内容不能为空`);
      assertValid(
        typeof item.postScriptName === 'string' && item.postScriptName.trim().length > 0,
        `文字图层「${item.name}」缺少 postScriptName 字体名`,
      );
      assertValid(
        Number.isFinite(item.fontSizePx) && item.fontSizePx > 0,
        `文字图层「${item.name}」字号无效`,
      );

      const align = item.align ?? 'left';
      const defaultTx =
        align === 'center'
          ? item.left + item.width / 2
          : align === 'right'
            ? right
            : item.left;
      const textTransform: [number, number, number, number, number, number] = item.transform
        ? [
            item.transform[0],
            item.transform[1],
            item.transform[2],
            item.transform[3],
            item.transform[4],
            item.transform[5],
          ]
        : [1, 0, 0, 1, defaultTx, item.top + Math.round(item.fontSizePx * 0.85)];

      assertValid(textTransform.every(Number.isFinite), '文字变换矩阵无效');
      const textData: LayerTextData = {
        text: normalizedText,
        index: textLayerIndex++,
        shapeType: 'point',
        orientation: 'horizontal',
        antiAlias: 'smooth',
        gridding: 'none',
        left: 0,
        top: 0,
        right: item.width,
        bottom: item.height,
        transform: [...textTransform],
        style: {
          font: { name: item.postScriptName },
          fontSize: item.fontSizePx,
          fauxBold: !!item.fauxBold,
          autoLeading: item.lineHeightPx === undefined,
          ...(item.lineHeightPx !== undefined ? { leading: item.lineHeightPx } : {}),
          tracking: item.tracking ?? 0,
          autoKerning: true,
          kerning: 0,
          fillColor: {
            r: clampByte(item.color.r),
            g: clampByte(item.color.g),
            b: clampByte(item.color.b),
          },
        },
        paragraphStyle: {
          justification: align,
        },
      };
      psdLayer.text = textData;

      manifestRecord.editableText = {
        text: normalizedText,
        postScriptName: item.postScriptName,
        fontSizePx: item.fontSizePx,
        color: {
          r: clampByte(item.color.r),
          g: clampByte(item.color.g),
          b: clampByte(item.color.b),
        },
        align,
        transform: textTransform,
      };
    }

    psdChildren.push(psdLayer);
    layerManifests.push(manifestRecord);
    compositingInputs.push({
      left: item.left,
      top: item.top,
      width: item.width,
      height: item.height,
      hidden,
      opacity,
      imageData: layerImageData,
    });
  }

  const compositeImageData = input.compositeImageData
    ? cloneValidatedImageData(input.compositeImageData, totalWidth, totalHeight, '合成图')
    : composeCanvasPixels(totalWidth, totalHeight, compositingInputs);

  const psd: Psd = {
    width: totalWidth,
    height: totalHeight,
    bitsPerChannel: 8,
    children: psdChildren,
    imageData: compositeImageData,
    imageResources: {
      resolutionInfo: {
        horizontalResolution: dpi,
        horizontalResolutionUnit: 'PPI',
        widthUnit: 'Centimeters',
        verticalResolution: dpi,
        verticalResolutionUnit: 'PPI',
        heightUnit: 'Centimeters',
      },
      gridAndGuidesInformation: {
        guides: guides.map((g) => ({
          location: g.location,
          direction: g.direction,
        })),
      },
    },
    ...(linkedFiles.length > 0 ? { linkedFiles } : {}),
  };

  const rawView = writePsdUint8Array(psd, {
    generateThumbnail: false,
    noBackground: true,
    trimImageData: false,
  });
  const bytes = cloneUint8Array(rawView);

  const manifest: SmartPsdManifest = {
    width: totalWidth,
    height: totalHeight,
    trimWidthPx: page.trimWidthPx,
    trimHeightPx: page.trimHeightPx,
    bleedPx: page.bleedPx,
    safePx: page.safePx,
    dpi,
    guides: guides.map((g) => ({ ...g })),
    layers: layerManifests,
  };

  return { bytes, manifest };
}

/**
 * 读回 PSD 二进制字节流并逐项严格校验画布分辨率、参考线像素位置、智能对象原始字节 SHA-256、矢量形状路径及可编辑活字
 */
export async function verifySmartPsdBytes(
  bytes: Uint8Array,
  manifest: SmartPsdManifest,
): Promise<SmartPsdVerificationResult> {
  const checks: SmartPsdVerificationCheck[] = [];

  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 26) {
    return {
      passed: false,
      checks: [
        {
          rule: 'psd-parse',
          passed: false,
          evidence: 'PSD 字节流为空或长度不足文件头最小要求',
        },
      ],
    };
  }

  let psd: Psd;
  try {
    psd = readPsd(bytes, {
      useImageData: true,
      skipLinkedFilesData: false,
      skipThumbnail: true,
      totalMemoryLimit: PSD_MAX_TOTAL_PIXELS * 4 + PSD_MAX_LINKED_BYTES + 64_000_000,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      passed: false,
      checks: [
        {
          rule: 'psd-parse',
          passed: false,
          evidence: `PSD 解析失败：${msg}`,
        },
      ],
    };
  }

  // 1. 画布尺寸、DPI 与合成图像素校验
  const hRes = psd.imageResources?.resolutionInfo?.horizontalResolution ?? 0;
  const vRes = psd.imageResources?.resolutionInfo?.verticalResolution ?? 0;
  const resUnit = psd.imageResources?.resolutionInfo?.horizontalResolutionUnit;
  const hasComposite =
    !!psd.imageData &&
    psd.imageData.width === manifest.width &&
    psd.imageData.height === manifest.height;
  const canvasPassed =
    psd.width === manifest.width &&
    psd.height === manifest.height &&
    Math.abs(hRes - manifest.dpi) <= 0.01 &&
    Math.abs(vRes - manifest.dpi) <= 0.01 &&
    resUnit === 'PPI' &&
    hasComposite;

  checks.push({
    rule: 'psd-canvas-and-dpi',
    passed: canvasPassed,
    evidence: canvasPassed
      ? `画布 ${psd.width}×${psd.height}px，分辨率 ${Math.round(hRes)} PPI 及合成图像素核验一致`
      : `画布或分辨率不匹配：期望 ${manifest.width}×${manifest.height}@${manifest.dpi}PPI，实测 ${psd.width}×${psd.height}@${hRes}PPI(${String(resUnit)})`,
  });

  // 2. 出血裁切线与安全参考线精确像素核验（防 32 倍率错位）
  const actualGuides = psd.imageResources?.gridAndGuidesInformation?.guides ?? [];
  const guideMismatches: string[] = [];
  if (actualGuides.length !== manifest.guides.length) {
    guideMismatches.push(`数量不符（期望 ${manifest.guides.length} 条，实测 ${actualGuides.length} 条）`);
  } else {
    for (let i = 0; i < manifest.guides.length; i++) {
      const exp = manifest.guides[i];
      const act = actualGuides[i];
      if (act.direction !== exp.direction || Math.abs(act.location - exp.location) > 1e-4) {
        guideMismatches.push(
          `第 ${i + 1} 条(${exp.kind}) 期望 ${exp.direction}@${exp.location}px，实测 ${act.direction}@${act.location}px`,
        );
      }
    }
  }
  checks.push({
    rule: 'psd-guides',
    passed: guideMismatches.length === 0,
    evidence:
      guideMismatches.length === 0
        ? `${actualGuides.length} 条出血/安全参考线方向与像素坐标精确一致`
        : `参考线校验失败：${guideMismatches.join('；')}`,
  });

  // 3. 图层顺序、可见性与边界框几何校验
  const actualLayers = psd.children ?? [];
  const layerGeoErrors: string[] = [];
  if (actualLayers.length !== manifest.layers.length) {
    layerGeoErrors.push(`图层总数不符（期望 ${manifest.layers.length}，实测 ${actualLayers.length}）`);
  } else {
    for (let i = 0; i < manifest.layers.length; i++) {
      const exp = manifest.layers[i];
      const act = actualLayers[i];
      if (act.name !== exp.name) {
        layerGeoErrors.push(`第 ${i + 1} 层名称不符（期望「${exp.name}」，实测「${String(act.name)}」）`);
      }
      if (Math.abs((act.opacity ?? 1) - exp.opacity) > 1 / 255) {
        layerGeoErrors.push(`图层「${exp.name}」不透明度不符`);
      }
      if (!!act.hidden !== exp.hidden) {
        layerGeoErrors.push(`图层「${exp.name}」隐藏状态不符`);
      }
      if (
        act.left !== exp.left ||
        act.top !== exp.top ||
        act.right !== exp.left + exp.width ||
        act.bottom !== exp.top + exp.height
      ) {
        layerGeoErrors.push(
          `图层「${exp.name}」边界框不符（期望 [${exp.left},${exp.top},${exp.left + exp.width},${exp.top + exp.height}]，实测 [${String(act.left)},${String(act.top)},${String(act.right)},${String(act.bottom)}]）`,
        );
      }
      if (!act.imageData || act.imageData.width !== exp.width || act.imageData.height !== exp.height) {
        layerGeoErrors.push(`图层「${exp.name}」缺少同框预览像素`);
      }
    }
  }
  checks.push({
    rule: 'psd-layers-geometry',
    passed: layerGeoErrors.length === 0,
    evidence:
      layerGeoErrors.length === 0
        ? `${actualLayers.length} 个图层的顺序、名称、边界框与同框预览像素核验一致`
        : layerGeoErrors.join('；'),
  });

  // 4. 智能对象 linkedFiles 原始字节 SHA-256 与 placedLayer 8 点四角矩阵校验
  const smartErrors: string[] = [];
  const expectedSmartLayers = manifest.layers.filter((l) => l.kind === 'smart-object');
  const linkedFiles = psd.linkedFiles ?? [];
  if (linkedFiles.length !== expectedSmartLayers.length) {
    smartErrors.push(
      `linkedFiles 数量不符（期望 ${expectedSmartLayers.length} 个内嵌文件，实测 ${linkedFiles.length} 个）`,
    );
  }
  const checkedLinkedIds = new Set<string>();
  for (const exp of expectedSmartLayers) {
    const spec = exp.smartObject;
    const act = actualLayers[exp.index];
    if (!spec || !act) {
      smartErrors.push(`智能对象图层「${exp.name}」索引缺失`);
      continue;
    }
    const placed = act.placedLayer;
    if (!placed) {
      smartErrors.push(`图层「${exp.name}」丢失 placedLayer 智能对象挂载信息（疑似被栅格化）`);
      continue;
    }
    if (placed.type !== spec.placedType) {
      smartErrors.push(
        `智能对象「${exp.name}」placedLayer.type 不符（期望 ${spec.placedType}，实测 ${placed.type}）`,
      );
    }
    if (placed.id !== spec.linkedFileId) {
      smartErrors.push(
        `智能对象「${exp.name}」placedLayer.id 不符（期望 ${spec.linkedFileId}，实测 ${placed.id}）`,
      );
    }
    if (
      !Array.isArray(placed.transform) ||
      placed.transform.length !== 8 ||
      placed.transform.some((val, k) => !Number.isFinite(val) || Math.abs(val - spec.transform[k]) > 1e-5)
    ) {
      smartErrors.push(
        `智能对象「${exp.name}」transform 四角坐标不符（期望 [${spec.transform.join(',')}]，实测 [${(placed.transform ?? []).join(',')}]）`,
      );
    }

    if (placed.width !== spec.intrinsicWidth || placed.height !== spec.intrinsicHeight ||
        placed.resolution?.units !== "Density" || placed.resolution.value !== spec.dpi) {
      smartErrors.push(`智能对象「${exp.name}」固有尺寸或分辨率不符`);
    }
    const files = linkedFiles.filter(f => f.id === spec.linkedFileId);
    const linked = files[0];
    if (files.length !== 1 || checkedLinkedIds.has(spec.linkedFileId) || linked?.name !== spec.fileName || linked?.type?.trim() !== spec.fileKind) {
      smartErrors.push(`智能对象「${exp.name}」嵌入文件标识、类型或文件名不符`);
    }
    checkedLinkedIds.add(spec.linkedFileId);
    if (!linked || !linked.data) {
      smartErrors.push(`智能对象「${exp.name}」在 psd.linkedFiles 中缺少内嵌原始字节`);
      continue;
    }
    if (linked.data.byteLength !== spec.byteLength) {
      smartErrors.push(
        `智能对象「${exp.name}」内嵌字节长度不符（期望 ${spec.byteLength}，实测 ${linked.data.byteLength}）`,
      );
    }
    const actualHash = await computeSha256Hex(linked.data);
    if (actualHash !== spec.sha256) {
      smartErrors.push(
        `智能对象「${exp.name}」SHA-256 完整性校验失败（期望 ${spec.sha256.slice(0, 12)}...，实测 ${actualHash.slice(0, 12)}...）`,
      );
    }
  }
  checks.push({
    rule: 'psd-smart-objects',
    passed: smartErrors.length === 0,
    evidence:
      smartErrors.length === 0
        ? `${expectedSmartLayers.length} 个内嵌智能对象的原始字节长度、SHA-256 与四角变换矩阵完全一致`
        : smartErrors.join('；'),
  });

  // 5. 原生矢量形状层 vectorMask 与 vectorFill 校验
  const vectorErrors: string[] = [];
  const expectedVectorLayers = manifest.layers.filter((l) => l.kind === 'vector-shape');
  for (const exp of expectedVectorLayers) {
    const spec = exp.vectorShape;
    const act = actualLayers[exp.index];
    if (!spec || !act) {
      vectorErrors.push(`矢量图层「${exp.name}」缺失`);
      continue;
    }
    const paths = act.vectorMask?.paths ?? [];
    if (paths.length !== spec.pathCount) {
      vectorErrors.push(`矢量图层「${exp.name}」缺少 vectorMask.paths 路径`);
      continue;
    }
    if (paths[0].knots.length !== spec.knotCount) {
      vectorErrors.push(
        `矢量图层「${exp.name}」路径节点数不符（期望 ${spec.knotCount}，实测 ${paths[0].knots.length}）`,
      );
    } else if (paths[0].knots.length > 0) {
      let minAx = Infinity;
      let minAy = Infinity;
      let maxAx = -Infinity;
      let maxAy = -Infinity;
      for (const knot of paths[0].knots) {
        const ax = knot.points[2];
        const ay = knot.points[3];
        if (ax < minAx) minAx = ax;
        if (ax > maxAx) maxAx = ax;
        if (ay < minAy) minAy = ay;
        if (ay > maxAy) maxAy = ay;
      }
      const expRight = exp.left + exp.width;
      const expBottom = exp.top + exp.height;
      if (
        Math.abs(minAx - exp.left) > 0.1 ||
        Math.abs(minAy - exp.top) > 0.1 ||
        Math.abs(maxAx - expRight) > 0.1 ||
        Math.abs(maxAy - expBottom) > 0.1
      ) {
        vectorErrors.push(
          `矢量图层「${exp.name}」路径锚点包络框异常（期望 [${exp.left},${exp.top},${expRight},${expBottom}]，实测 [${minAx.toFixed(2)},${minAy.toFixed(2)},${maxAx.toFixed(2)},${maxAy.toFixed(2)}]）`,
        );
      }
    }
    if (!act.vectorFill) {
      vectorErrors.push(`矢量图层「${exp.name}」缺少 vectorFill 填充`);
    } else if (spec.fillType === 'solid' && act.vectorFill.type !== 'color') {
      vectorErrors.push(`矢量图层「${exp.name}」纯色填充类型异常（实测 ${act.vectorFill.type}）`);
    } else if (
      (spec.fillType === 'linear-gradient' || spec.fillType === 'radial-gradient') &&
      act.vectorFill.type !== 'solid'
    ) {
      vectorErrors.push(`矢量图层「${exp.name}」渐变填充类型异常（实测 ${act.vectorFill.type}）`);
    }
    if (spec.hasStroke && !act.vectorStroke?.strokeEnabled) {
      vectorErrors.push(`矢量图层「${exp.name}」缺少预期的原生矢量描边 vectorStroke`);
    }
  }
  checks.push({
    rule: 'psd-vector-shapes',
    passed: vectorErrors.length === 0,
    evidence:
      vectorErrors.length === 0
        ? `${expectedVectorLayers.length} 个原生矢量形状层的贝塞尔路径与填充属性核验一致`
        : vectorErrors.join('；'),
  });

  // 6. 原生可编辑文字层校验
  const textErrors: string[] = [];
  const expectedTextLayers = manifest.layers.filter((l) => l.kind === 'editable-text');
  for (const exp of expectedTextLayers) {
    const spec = exp.editableText;
    const act = actualLayers[exp.index];
    if (!spec || !act) {
      textErrors.push(`文字图层「${exp.name}」缺失`);
      continue;
    }
    if (!act.text) {
      textErrors.push(`文字图层「${exp.name}」丢失 TySh 原生文字结构`);
      continue;
    }
    const actualText = normalizeTextContent(act.text.text ?? '');
    if (actualText !== normalizeTextContent(spec.text)) {
      textErrors.push(
        `文字图层「${exp.name}」内容不符（期望「${spec.text}」，实测「${actualText}」）`,
      );
    }
    if (act.text.transform?.length !== 6 || act.text.transform.some((value, i) => !Number.isFinite(value) || Math.abs(value - spec.transform[i]) > 1e-5) ||
        (act.text.paragraphStyle?.justification ?? 'left') !== spec.align) {
      textErrors.push(`文字图层「${exp.name}」变换矩阵或段落对齐不符`);
    }
    const actualFont =
      act.text.style?.font?.name ?? act.text.styleRuns?.[0]?.style?.font?.name ?? '';
    if (actualFont !== spec.postScriptName) {
      textErrors.push(
        `文字图层「${exp.name}」字体不符（期望 ${spec.postScriptName}，实测 ${actualFont}）`,
      );
    }
    const actualFontSize =
      act.text.style?.fontSize ?? act.text.styleRuns?.[0]?.style?.fontSize ?? 0;
    if (Math.abs(actualFontSize - spec.fontSizePx) > 1e-4) {
      textErrors.push(
        `文字图层「${exp.name}」字号不符（期望 ${spec.fontSizePx}，实测 ${actualFontSize}）`,
      );
    }
  }
  checks.push({
    rule: 'psd-editable-texts',
    passed: textErrors.length === 0,
    evidence:
      textErrors.length === 0
        ? `${expectedTextLayers.length} 个原生可编辑文字层的内容、PostScript 字体与字号核验一致`
        : textErrors.join('；'),
  });

  return {
    passed: checks.every((c) => c.passed),
    checks,
  };
}
