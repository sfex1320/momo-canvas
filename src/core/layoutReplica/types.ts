/**
 * 1:1 版式逆向解构与宿主自动化排版核心类型与毫米/像素坐标契约
 *
 * 坐标系约定：
 * - `MmRect` 原点 `(0, 0)` 固定在成品裁切框（Trim Box）左上角；
 * - 外扩出血框（Bleed Box）范围为 `[-bleedMm, -bleedMm, trimWidthMm + 2*bleedMm, trimHeightMm + 2*bleedMm]`；
 * - 内缩安全框（Safe Box）范围为 `[safeMm, safeMm, trimWidthMm - 2*safeMm, trimHeightMm - 2*safeMm]`。
 */

/** 预设页面画幅标识 */
export type PagePresetId =
  | 'a4-portrait'
  | 'a4-landscape'
  | 'poster-60x90cm'
  | 'rollup-80x180cm'
  | 'social-1080x1440'
  | 'custom';

/** 常用印刷出血预设档位（毫米） */
export type BleedPresetMm = 0 | 2 | 3 | 5;

/** 常用出血预设只读列表 */
export const BLEED_PRESETS_MM: readonly BleedPresetMm[] = [0, 2, 3, 5];

/** 页面物理尺寸、出血安全边距与色彩空间规格 */
export interface ReplicaPageSpec {
  presetId: PagePresetId;
  label?: string;
  trimWidthMm: number;
  trimHeightMm: number;
  bleedMm: number;
  safeMm: number;
  dpi: number;
  colorMode: 'RGB' | 'CMYK';
}

/** 标准画幅预设映射表 */
export const PAGE_PRESETS: Record<
  PagePresetId,
  { label: string; trimWidthMm: number; trimHeightMm: number }
> = {
  'a4-portrait': {
    label: 'A4 竖版 (210×297mm)',
    trimWidthMm: 210,
    trimHeightMm: 297,
  },
  'a4-landscape': {
    label: 'A4 横版 (297×210mm)',
    trimWidthMm: 297,
    trimHeightMm: 210,
  },
  'poster-60x90cm': {
    label: '海报 60×90cm',
    trimWidthMm: 600,
    trimHeightMm: 900,
  },
  'rollup-80x180cm': {
    label: '易拉宝展架 80×180cm',
    trimWidthMm: 800,
    trimHeightMm: 1800,
  },
  'social-1080x1440': {
    label: '社媒竖版 1080×1440px',
    trimWidthMm: 91.44,
    trimHeightMm: 121.92,
  },
  custom: {
    label: '自定义画幅',
    trimWidthMm: 210,
    trimHeightMm: 297,
  },
};

/** 相对于成品裁切框（Trim Box）左上角 `(0, 0)` 的毫米矩形 */
export interface MmRect {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

/** 含出血画布与裁切/安全边距的像素尺寸汇总 */
export interface CanvasPixelBoxes {
  totalWidthPx: number;
  totalHeightPx: number;
  trimWidthPx: number;
  trimHeightPx: number;
  bleedPx: number;
  safePx: number;
}

/** 含出血总画布坐标系下的像素边界框 */
export interface BleedCanvasPixelRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/** 版式元素语义职责角色 */
export type ReplicaElementRole =
  | 'background'
  | 'decor'
  | 'logo'
  | 'icon'
  | 'subject'
  | 'text';

/** 参数化原生几何形状类别 */
export type ParametricShapeKind =
  | 'rect'
  | 'round-rect'
  | 'ellipse'
  | 'line'
  | 'pill';

/** 原生矢量填充定义（纯色或线性/径向渐变） */
export type ReplicaFill =
  | {
      type: 'solid';
      colorHex: string;
      opacity?: number;
    }
  | {
      type: 'linear-gradient' | 'radial-gradient';
      angleDeg?: number;
      stops: Array<{
        offset: number;
        colorHex: string;
        opacity?: number;
      }>;
    };

/** 四路版式元素共享基础字段 */
export interface ReplicaElementBase {
  id: string;
  name: string;
  role: ReplicaElementRole;
  zIndex: number;
  visible: boolean;
  opacity?: number;
  boxMm: MmRect;
  /** 对应原始参考图上的归一化裁剪范围 `[x, y, width, height]`（0..1） */
  sourceCropRatio?: [number, number, number, number];
}

/** 路由 1：参数化原生矢量形状元素 */
export interface ParametricVectorElement extends ReplicaElementBase {
  kind: 'parametric-vector';
  shape: ParametricShapeKind;
  cornerRadiusMm?: number;
  fill?: ReplicaFill;
  stroke?: {
    colorHex: string;
    widthMm: number;
  };
}

/** 路由 2：闭合 SVG 矢量图形元素（Logo、图标、扁平插画） */
export interface SvgVectorElement extends ReplicaElementBase {
  kind: 'svg-vector';
  svgMode?: 'fine-vector' | 'llm-svg';
  svgContent?: string;
  svgAssetPath?: string;
  fillHintHex?: string;
}

/** 路由 3：高清智能对象位图元素（摄影主体、产品、复杂光影纹理） */
export interface SmartBitmapElement extends ReplicaElementBase {
  kind: 'smart-bitmap';
  prompt?: string;
  imageSrc?: string;
  imageAssetPath?: string;
  intrinsicWidthPx?: number;
  intrinsicHeightPx?: number;
  upscaled4x?: boolean;
  /** 参考图中有意被裁切框截断的主体，保留该构图。 */
  clipToTrim?: boolean;
}

/** 路由 4：原生可编辑活字元素 */
export interface EditableTextElement extends ReplicaElementBase {
  kind: 'editable-text';
  text: string;
  fontPostScriptName: string;
  fontFamily: string;
  fontSizePt: number;
  lineHeightRatio: number;
  letterSpacingEm: number;
  colorHex: string;
  align: 'left' | 'center' | 'right';
  rotationDeg: number;
  bold?: boolean;
  stroke?: {
    colorHex: string;
    widthPt: number;
  };
}

/** 四路可判别联合版式元素 */
export type ReplicaElement =
  | ParametricVectorElement
  | SvgVectorElement
  | SmartBitmapElement
  | EditableTextElement;

/** 版式元素路由种类联合 */
export type ReplicaElementKind = ReplicaElement['kind'];

/** 完整 1:1 还原版式蓝图 */
export interface LayoutBlueprint {
  id: string;
  title?: string;
  sourceImage?: string;
  page: ReplicaPageSpec;
  elements: ReplicaElement[];
}

/** 视觉解构阶段输出的原始候选元素 */
export interface RawDetectedElement {
  id?: string;
  name?: string;
  role: ReplicaElementRole;
  suggestedKind?: ReplicaElement['kind'];
  shapeHint?: ParametricShapeKind;
  text?: string;
  boxMm?: MmRect;
}

/** 局部裁剪块像素统计特征（用于四路路由二次校验防呆） */
export interface PatchPixelStats {
  uniqueColorRatio: number;
  gradientSmoothness: number;
  edgeDensity: number;
  hasAlpha?: boolean;
}

/** 矩形方位边枚举 */
export type BleedEdge = 'left' | 'top' | 'right' | 'bottom';

/** 出血外扩或安全区内推几何修正记录 */
export interface BleedAdjustment {
  elementId: string;
  elementName: string;
  reason: 'extend-to-bleed' | 'pull-into-safe-zone';
  beforeMm: MmRect;
  afterMm: MmRect;
  edges: Array<'left' | 'top' | 'right' | 'bottom'>;
}

/** 印前校验告警编码 */
export type PreflightWarningCode =
  | 'ELEMENT_EXCEEDS_SAFE_BOX'
  | 'LOW_BITMAP_DPI'
  | 'MISSING_FONT_FALLBACK';

/** 印前校验告警项 */
export interface PreflightWarning {
  code: PreflightWarningCode;
  elementId?: string;
  message: string;
}

/** 叠图复检热力网格高误差单格详情 */
export interface ReplicaHotCell {
  row: number;
  col: number;
  meanDiff: number;
  suggestedShiftPx?: {
    dx: number;
    dy: number;
  };
}

/** 1:1 参考图与渲染预览图叠图对齐评估报告 */
export interface ReplicaAlignmentReport {
  width: number;
  height: number;
  meanAbsDiff: number;
  worstCellDiff: number;
  similarityScore: number;
  gridRows: number;
  gridCols: number;
  cellDiffs: number[];
  hotCells: ReplicaHotCell[];
}

/**
 * 创建带默认印刷标准（外扩 3mm 出血 + 内缩 5mm 安全线 + 300 DPI + RGB）的页面规格
 */
export function createDefaultPageSpec(
  presetId: PagePresetId = 'a4-portrait',
  overrides?: Partial<ReplicaPageSpec>,
): ReplicaPageSpec {
  const effectivePresetId = overrides?.presetId ?? presetId;
  const preset = PAGE_PRESETS[effectivePresetId];
  if (!preset) {
    throw new RangeError(`未知的页面画幅预设标识: ${String(effectivePresetId)}`);
  }

  const spec: ReplicaPageSpec = {
    presetId: effectivePresetId,
    label: overrides?.label ?? preset.label,
    trimWidthMm: overrides?.trimWidthMm ?? preset.trimWidthMm,
    trimHeightMm: overrides?.trimHeightMm ?? preset.trimHeightMm,
    bleedMm: overrides?.bleedMm ?? 3,
    safeMm: overrides?.safeMm ?? 5,
    dpi: overrides?.dpi ?? 300,
    colorMode: overrides?.colorMode ?? 'RGB',
  };

  if (!Number.isFinite(spec.trimWidthMm) || spec.trimWidthMm <= 0) {
    throw new RangeError(`成品裁切宽度 trimWidthMm 必须为正数，当前值: ${spec.trimWidthMm}`);
  }
  if (!Number.isFinite(spec.trimHeightMm) || spec.trimHeightMm <= 0) {
    throw new RangeError(`成品裁切高度 trimHeightMm 必须为正数，当前值: ${spec.trimHeightMm}`);
  }
  if (!Number.isFinite(spec.bleedMm) || spec.bleedMm < 0) {
    throw new RangeError(`出血外扩边距 bleedMm 不能为负数，当前值: ${spec.bleedMm}`);
  }
  if (!Number.isFinite(spec.safeMm) || spec.safeMm < 0 || spec.safeMm * 2 >= Math.min(spec.trimWidthMm, spec.trimHeightMm)) {
    throw new RangeError(`安全内缩边距 safeMm 必须非负且安全框须保留正面积，当前值: ${spec.safeMm}`);
  }
  if (!Number.isFinite(spec.dpi) || spec.dpi <= 0) {
    throw new RangeError(`输出分辨率 dpi 必须为正数，当前值: ${spec.dpi}`);
  }
  if (spec.colorMode !== 'RGB' && spec.colorMode !== 'CMYK') {
    throw new RangeError(`不支持的色彩模式 colorMode: ${String(spec.colorMode)}`);
  }

  return spec;
}

/**
 * 毫米转整数像素：`Math.round((mm / 25.4) * dpi)`
 */
export function mmToPx(mm: number, dpi: number): number {
  if (!Number.isFinite(mm)) {
    throw new RangeError(`mm 必须为有限数值，当前值: ${mm}`);
  }
  if (!Number.isFinite(dpi) || dpi <= 0) {
    throw new RangeError(`dpi 必须为正数，当前值: ${dpi}`);
  }
  const px = Math.round((mm / 25.4) * dpi);
  return Object.is(px, -0) ? 0 : px;
}

/**
 * 像素转毫米：`(px * 25.4) / dpi`
 */
export function pxToMm(px: number, dpi: number): number {
  if (!Number.isFinite(px)) {
    throw new RangeError(`px 必须为有限数值，当前值: ${px}`);
  }
  if (!Number.isFinite(dpi) || dpi <= 0) {
    throw new RangeError(`dpi 必须为正数，当前值: ${dpi}`);
  }
  const mm = (px * 25.4) / dpi;
  return Object.is(mm, -0) ? 0 : mm;
}

/**
 * 计算页面在目标 DPI 下的裁切框、出血边、安全距与含出血总画布像素尺寸
 */
export function computeCanvasPixelBoxes(page: ReplicaPageSpec): CanvasPixelBoxes {
  const trimWidthPx = mmToPx(page.trimWidthMm, page.dpi);
  const trimHeightPx = mmToPx(page.trimHeightMm, page.dpi);
  const bleedPx = mmToPx(page.bleedMm, page.dpi);
  const safePx = mmToPx(page.safeMm, page.dpi);
  return {
    totalWidthPx: trimWidthPx + 2 * bleedPx,
    totalHeightPx: trimHeightPx + 2 * bleedPx,
    trimWidthPx,
    trimHeightPx,
    bleedPx,
    safePx,
  };
}

/**
 * 单轴毫米坐标转含出血总画布像素坐标：
 * 精确锚定出血外框、裁切框与安全线参考位置，消除 25.4 浮点取整累加造成的 1px 漏边误差
 */
function mmAxisToBleedCanvasPx(
  coordMm: number,
  trimExtentMm: number,
  bleedMm: number,
  safeMm: number,
  dpi: number,
): number {
  const bleedPx = mmToPx(bleedMm, dpi);
  const trimPx = mmToPx(trimExtentMm, dpi);
  const eps = 1e-6;

  if (Math.abs(coordMm - -bleedMm) <= eps) {
    return 0;
  }
  if (Math.abs(coordMm) <= eps) {
    return bleedPx;
  }
  if (Math.abs(coordMm - trimExtentMm) <= eps) {
    return bleedPx + trimPx;
  }
  if (Math.abs(coordMm - (trimExtentMm + bleedMm)) <= eps) {
    return trimPx + 2 * bleedPx;
  }
  if (safeMm > 0) {
    const safePx = mmToPx(safeMm, dpi);
    if (Math.abs(coordMm - safeMm) <= eps) {
      return bleedPx + safePx;
    }
    if (Math.abs(coordMm - (trimExtentMm - safeMm)) <= eps) {
      return bleedPx + trimPx - safePx;
    }
  }
  return bleedPx + mmToPx(coordMm, dpi);
}

/**
 * 将相对于 Trim 左上角 `(0, 0)` 的毫米矩形转换为含出血总画布像素矩形
 */
export function mmRectToBleedCanvasPx(
  boxMm: MmRect,
  page: ReplicaPageSpec,
): BleedCanvasPixelRect {
  const left = mmAxisToBleedCanvasPx(
    boxMm.xMm,
    page.trimWidthMm,
    page.bleedMm,
    page.safeMm,
    page.dpi,
  );
  const top = mmAxisToBleedCanvasPx(
    boxMm.yMm,
    page.trimHeightMm,
    page.bleedMm,
    page.safeMm,
    page.dpi,
  );
  let right = mmAxisToBleedCanvasPx(
    boxMm.xMm + boxMm.widthMm,
    page.trimWidthMm,
    page.bleedMm,
    page.safeMm,
    page.dpi,
  );
  let bottom = mmAxisToBleedCanvasPx(
    boxMm.yMm + boxMm.heightMm,
    page.trimHeightMm,
    page.bleedMm,
    page.safeMm,
    page.dpi,
  );

  if (boxMm.widthMm > 0 && right <= left) {
    right = left + 1;
  } else if (boxMm.widthMm <= 0 && right < left) {
    right = left;
  }

  if (boxMm.heightMm > 0 && bottom <= top) {
    bottom = top + 1;
  } else if (boxMm.heightMm <= 0 && bottom < top) {
    bottom = top;
  }

  return {
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
  };
}
