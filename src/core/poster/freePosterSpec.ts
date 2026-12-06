/**
 * 自由「一键做海报」规划与多画幅自适应重排纯函数核。
 * 支持零预设源资产（仅凭一句话创意 + 可选参考图）构建含 3mm 印刷出血与 5mm 安全线的多层可编辑海报规格。
 */

import { validateMediaPrompt } from '../mediaPromptRules.ts';
import type { MmRect } from '../layoutReplica/types.ts';

/** 支持的标准海报画幅比例标识 */
export type PosterAspectId = '3:4' | '9:16' | '1:1' | '16:9' | '4:5';

/** 统一毫米矩形框（原点 (0, 0) 位于成品裁切框 Trim Box 左上角） */
export type PosterMmBox = MmRect;

/** 自由海报配色盘 */
export interface FreePosterPalette {
  primaryHex: string;
  secondaryHex: string;
  accentHex: string;
  backgroundHex: string;
  textHex: string;
}

/** 自由海报图层大类 */
export type FreePosterLayerKind = 'background' | 'subject' | 'svg-decor' | 'text' | 'logo';

/** 自由海报图层语义角色 */
export type FreePosterLayerRole =
  | 'background'
  | 'hero-subject'
  | 'badge'
  | 'divider'
  | 'frame-accent'
  | 'logo'
  | 'headline'
  | 'subheadline'
  | 'selling-point'
  | 'cta';

/** 文字水平对齐方式 */
export type PosterTextAlign = 'left' | 'center' | 'right';

/** 结构化多层海报单层规格 */
export interface FreePosterLayerSpec {
  id: string;
  name: string;
  kind: FreePosterLayerKind;
  role: FreePosterLayerRole;
  zIndex: number;
  boxMm: PosterMmBox;
  /** 是否贴边外扩铺满 -bleedMm 出血线 */
  bleedExtend?: boolean;
  /** 背景与几何填充色 */
  fillHex?: string;
  secondaryFillHex?: string;
  gradientAngleDeg?: number;
  /** AI 画面提示词（仅写纯净画面，严禁模型名/参数词/画字要求） */
  prompt?: string;
  /** SVG 几何装饰层标记源码 */
  svgMarkup?: string;
  shapePreset?: 'pill-badge' | 'accent-line' | 'corner-ornament' | 'soft-glow-ring';
  /** 可编辑文字层属性 */
  text?: string;
  fontSizePt?: number;
  fontSizeMm?: number;
  lineHeightRatio?: number;
  fontWeight?: 400 | 500 | 600 | 700 | 800;
  align?: PosterTextAlign;
  colorHex?: string;
}

/** 自由海报完整规格（默认含 3mm 出血、5mm 安全边距与 300 DPI 印刷标准） */
export interface FreePosterSpec {
  id: string;
  brief: string;
  aspect: PosterAspectId;
  trimWidthMm: number;
  trimHeightMm: number;
  bleedMm: number;
  safeMm: number;
  dpi: number;
  palette: FreePosterPalette;
  backgroundPrompt: string;
  subjectPrompt?: string;
  referenceImageUrl?: string;
  layers: FreePosterLayerSpec[];
}

/** 一句话创建自由海报的输入参数 */
export interface CreateFreePosterInput {
  brief: string;
  aspect?: PosterAspectId;
  style?: string;
  headline?: string;
  subheadline?: string;
  bullets?: string[];
  cta?: string;
  logoLabel?: string;
  referenceImageUrl?: string;
  bleedMm?: number;
  safeMm?: number;
  dpi?: number;
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const CONTROL_CHAR_RE = /[\u0000-\u0008\u000b-\u001f\u007f]/u;

/** 各画幅对应的 300DPI 标准成品裁切毫米尺寸 */
const ASPECT_TRIM_PRESETS_MM: Readonly<
  Record<PosterAspectId, { trimWidthMm: number; trimHeightMm: number }>
> = {
  '3:4': { trimWidthMm: 210, trimHeightMm: 280 },
  '9:16': { trimWidthMm: 180, trimHeightMm: 320 },
  '1:1': { trimWidthMm: 240, trimHeightMm: 240 },
  '16:9': { trimWidthMm: 320, trimHeightMm: 180 },
  '4:5': { trimWidthMm: 200, trimHeightMm: 250 },
};

function roundMm(value: number): number {
  return Math.round(value * 100) / 100;
}

function isAspectId(value: unknown): value is PosterAspectId {
  return (
    value === '3:4' ||
    value === '9:16' ||
    value === '1:1' ||
    value === '16:9' ||
    value === '4:5'
  );
}

/** 根据创意意象确定性推导高级和谐配色 */
function inferPaletteFromBrief(brief: string, style = ''): FreePosterPalette {
  const combined = `${brief} ${style}`;
  if (/桂花|乌龙|茶|国风|东方|水墨|宋韵|竹|中式|雅致/u.test(combined)) {
    return {
      primaryHex: '#C87D28',
      secondaryHex: '#3E5C4E',
      accentHex: '#D99B38',
      backgroundHex: '#F7F1E5',
      textHex: '#261E18',
    };
  }
  if (/原木|咖啡|拿铁|北欧|胡桃木|烘焙|家居|手作|木质/u.test(combined)) {
    return {
      primaryHex: '#9A5B37',
      secondaryHex: '#6E7F71',
      accentHex: '#C98449',
      backgroundHex: '#F4EFEA',
      textHex: '#2C221E',
    };
  }
  if (/樱|美妆|护肤|花果|甜品|春日|浪漫|粉|香氛/u.test(combined)) {
    return {
      primaryHex: '#D94E6A',
      secondaryHex: '#8C6A7D',
      accentHex: '#D4A373',
      backgroundHex: '#FDF4F5',
      textHex: '#2D1B22',
    };
  }
  if (/科技|赛博|数码|芯片|电竞|黑金|未来|星际|汽车/u.test(combined)) {
    return {
      primaryHex: '#3B82F6',
      secondaryHex: '#64748B',
      accentHex: '#38BDF8',
      backgroundHex: '#111622',
      textHex: '#F4F7FB',
    };
  }
  return {
    primaryHex: '#F59E0B',
    secondaryHex: '#3B82F6',
    accentHex: '#FBBF24',
    backgroundHex: '#141B2D',
    textHex: '#F8FAFC',
  };
}

/** 剥离参数词、模型名、预算/次数及画字指令，提炼纯净画面概念 */
function sanitizeVisualConcept(brief: string, style?: string): string {
  const raw = `${brief}${style ? `，${style}` : ''}`
    .replace(/\b(?:gpt-image-[\w.-]+|nano-banana(?:-[\w.-]+)?|seedream[- ]?[\d.]+|flux[- ][\w.-]+|qwen-image[- ]?[\d.]+)\b/giu, '')
    .replace(/\b(?:quality|size|resolution|aspect|width|height|seed|steps|cfg|model|runId|assetId|modelId|nodeId)\s*[=:][^\s，,。；;]*/giu, '')
    .replace(/\b(?:4K|8K|16K|\d+\s*dpi|\d+\s*ms)\b/giu, '')
    .replace(/(?:预算|费用|花费|成本|重试|超时|请求次数|调用次数|Agent|总控|规划器)[^，,。；;\n]*/giu, '')
    .replace(/(?:写上|画上|印上|加上|添加|配有|带有|生成)[^，,。；;\n]{0,12}(?:文字|字样|字幕|标题|标语|文案|配字|汉字|中文)/gu, '')
    .replace(/海报/gu, '视觉场景')
    .replace(/\s+/gu, ' ')
    .trim();

  const concise = Array.from(raw || '现代商业美学艺术静物').slice(0, 120).join('');
  return concise || '现代商业美学艺术静物';
}

function buildCleanBackgroundPrompt(brief: string, style?: string): string {
  const concept = sanitizeVisualConcept(brief, style);
  return `围绕「${concept}」的柔和光影氛围背景，细腻质感与自然渐变景深，开阔留白构图，无文字，无水印`;
}

function buildCleanSubjectPrompt(brief: string, style?: string): string {
  const concept = sanitizeVisualConcept(brief, style);
  return `「${concept}」核心主体特写，立体商业摄影布光，轮廓干净清晰，富有层次感，无文字，无水印`;
}

/** 生成确定性海报稳定短标识 */
function derivePosterId(brief: string, aspect: PosterAspectId): string {
  let hash = 2166136261;
  const input = `${brief}::${aspect}`;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `free_poster_${(hash >>> 0).toString(36)}`;
}

/** 从一句话创意推导默认主标题、副标题与卖点列表 */
function deriveCopyFromBrief(input: CreateFreePosterInput): {
  headline: string;
  subheadline: string;
  bullets: string[];
  cta: string;
} {
  const clauses = input.brief
    .split(/[，,。；;！!？?\n|｜/]+/u)
    .map((s) => s.trim())
    .filter(Boolean);

  const rawFirst = clauses[0] ?? input.brief.trim();
  const defaultHeadline =
    Array.from(rawFirst.replace(/海报$/u, '').trim() || rawFirst)
      .slice(0, 14)
      .join('') || '匠心新品 焕新上市';

  const defaultSubheadline =
    clauses[1] && Array.from(clauses[1]).length <= 26
      ? clauses[1]
      : '灵感美学甄选 · 诠释纯粹品质格调';

  const cleanBullets = (input.bullets ?? [])
    .map((b) => b.trim())
    .filter(Boolean)
    .slice(0, 4);

  return {
    headline: (input.headline?.trim() || defaultHeadline).slice(0, 40),
    subheadline: (input.subheadline?.trim() || defaultSubheadline).slice(0, 60),
    bullets:
      cleanBullets.length > 0
        ? cleanBullets
        : ['甄选核心风味与品质工艺', '自然光影层次与东方美学意境', '限时首发臻享专属礼遇'],
    cta: (input.cta?.trim() || '立即探索新品').slice(0, 24),
  };
}

function createBadgeSvgMarkup(primaryHex: string, accentHex: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 32" fill="none"><rect x="1" y="1" width="118" height="30" rx="15" fill="${primaryHex}" fill-opacity="0.16" stroke="${accentHex}" stroke-width="1.5"/><circle cx="20" cy="16" r="5" fill="${accentHex}"/><path d="M34 16H104" stroke="${primaryHex}" stroke-width="2" stroke-linecap="round"/></svg>`;
}

function createDividerSvgMarkup(primaryHex: string, accentHex: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 6" fill="none"><line x1="0" y1="3" x2="180" y2="3" stroke="${primaryHex}" stroke-width="1.5" stroke-opacity="0.55"/><rect x="70" y="1" width="40" height="4" rx="2" fill="${accentHex}"/></svg>`;
}

function createLogoSvgMarkup(primaryHex: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 28" fill="none"><rect x="1" y="1" width="94" height="26" rx="6" stroke="${primaryHex}" stroke-width="1.5"/><circle cx="15" cy="14" r="5" fill="${primaryHex}"/></svg>`;
}

/** 将任意非出血矩形钳制收敛到 [safeMm, trim - safeMm] 安全框之内 */
function clampBoxToSafeArea(
  box: PosterMmBox,
  trimWidthMm: number,
  trimHeightMm: number,
  safeMm: number,
): PosterMmBox {
  const maxSafeW = Math.max(4, trimWidthMm - safeMm * 2);
  const maxSafeH = Math.max(4, trimHeightMm - safeMm * 2);

  const widthMm = roundMm(Math.min(Math.max(1, box.widthMm), maxSafeW));
  const heightMm = roundMm(Math.min(Math.max(1, box.heightMm), maxSafeH));

  const maxX = trimWidthMm - safeMm - widthMm;
  const maxY = trimHeightMm - safeMm - heightMm;
  const xMm = roundMm(Math.min(Math.max(safeMm, box.xMm), maxX));
  const yMm = roundMm(Math.min(Math.max(safeMm, box.yMm), maxY));

  return { xMm, yMm, widthMm, heightMm };
}

/** 计算铺满出血线的背景矩形 */
function buildBleedBox(trimWidthMm: number, trimHeightMm: number, bleedMm: number): PosterMmBox {
  return {
    xMm: roundMm(-bleedMm),
    yMm: roundMm(-bleedMm),
    widthMm: roundMm(trimWidthMm + bleedMm * 2),
    heightMm: roundMm(trimHeightMm + bleedMm * 2),
  };
}

interface VerticalSlotItem {
  layers: FreePosterLayerSpec[];
  desiredHeightMm: number;
  layoutRow: (yMm: number, heightMm: number) => void;
}

/**
 * 针对目标画幅执行智能构图排布：
 * - 横版（如 16:9）：采用左右双栏黄金构图（左侧品牌文案区 + 右侧 AI 主视觉区）
 * - 竖版/方版（3:4、9:16、4:5、1:1）：采用杂志级上下层级构图（顶部角标标题 + 中部核心主视觉 + 底部卖点与 CTA）
 * 严格保证背景铺满 -bleedMm 出血框，所有非出血层 100% 落在 [safeMm, trim - safeMm] 安全框内且文字/Logo 零重叠。
 */
function layoutLayersForAspect(
  rawLayers: FreePosterLayerSpec[],
  trimWidthMm: number,
  trimHeightMm: number,
  bleedMm: number,
  safeMm: number,
): FreePosterLayerSpec[] {
  const cloned = structuredClone(rawLayers);
  const safeW = trimWidthMm - safeMm * 2;
  const safeH = trimHeightMm - safeMm * 2;
  const isLandscape = trimWidthMm > trimHeightMm * 1.12;

  const backgrounds = cloned.filter((l) => l.kind === 'background' || l.bleedExtend);
  for (const bg of backgrounds) {
    bg.boxMm = buildBleedBox(trimWidthMm, trimHeightMm, bleedMm);
    bg.bleedExtend = true;
  }

  const subjects = cloned.filter((l) => l.kind === 'subject' && !l.bleedExtend);
  const logos = cloned.filter((l) => l.kind === 'logo' && !l.bleedExtend);
  const badges = cloned.filter(
    (l) => l.kind === 'svg-decor' && l.role === 'badge' && !l.bleedExtend,
  );
  const dividers = cloned.filter(
    (l) => l.kind === 'svg-decor' && l.role !== 'badge' && !l.bleedExtend,
  );
  const headlines = cloned.filter((l) => l.kind === 'text' && l.role === 'headline');
  const subheadlines = cloned.filter((l) => l.kind === 'text' && l.role === 'subheadline');
  const sellingPoints = cloned.filter((l) => l.kind === 'text' && l.role === 'selling-point');
  const ctas = cloned.filter((l) => l.kind === 'text' && l.role === 'cta');

  const assignedIds = new Set<string>([
    ...backgrounds.map((l) => l.id),
    ...subjects.map((l) => l.id),
    ...logos.map((l) => l.id),
    ...badges.map((l) => l.id),
    ...dividers.map((l) => l.id),
    ...headlines.map((l) => l.id),
    ...subheadlines.map((l) => l.id),
    ...sellingPoints.map((l) => l.id),
    ...ctas.map((l) => l.id),
  ]);
  const extras = cloned.filter((l) => !assignedIds.has(l.id));

  const slots: VerticalSlotItem[] = [];

  if (isLandscape) {
    // 16:9 横版左右双栏：左侧排品牌与文案，右侧排 AI 主视觉
    const leftX = safeMm + safeW * 0.02;
    const leftW = safeW * 0.45;
    const rightX = safeMm + safeW * 0.51;
    const rightW = safeW * 0.47;

    if (subjects.length > 0) {
      const subGap = 4;
      const totalSubH = safeH * 0.9;
      const eachH = (totalSubH - subGap * (subjects.length - 1)) / subjects.length;
      subjects.forEach((sub, idx) => {
        sub.boxMm = clampBoxToSafeArea(
          {
            xMm: rightX,
            yMm: safeMm + safeH * 0.05 + idx * (eachH + subGap),
            widthMm: rightW,
            heightMm: eachH,
          },
          trimWidthMm,
          trimHeightMm,
          safeMm,
        );
      });
    }

    if (logos.length > 0 || badges.length > 0) {
      const topLogo = logos[0];
      const topBadge = badges[0];
      slots.push({
        layers: [topLogo, topBadge].filter(Boolean) as FreePosterLayerSpec[],
        desiredHeightMm: 10,
        layoutRow: (yMm, heightMm) => {
          if (topLogo && topBadge) {
            topLogo.boxMm = { xMm: leftX, yMm, widthMm: leftW * 0.44, heightMm };
            topBadge.boxMm = {
              xMm: leftX + leftW * 0.5,
              yMm,
              widthMm: leftW * 0.42,
              heightMm,
            };
          } else if (topLogo) {
            topLogo.boxMm = { xMm: leftX, yMm, widthMm: leftW * 0.46, heightMm };
          } else if (topBadge) {
            topBadge.boxMm = { xMm: leftX, yMm, widthMm: leftW * 0.46, heightMm };
          }
        },
      });
      for (const extraLogo of logos.slice(1)) {
        slots.push({
          layers: [extraLogo],
          desiredHeightMm: 9,
          layoutRow: (yMm, heightMm) => {
            extraLogo.boxMm = { xMm: leftX, yMm, widthMm: leftW * 0.45, heightMm };
          },
        });
      }
      for (const extraBadge of badges.slice(1)) {
        slots.push({
          layers: [extraBadge],
          desiredHeightMm: 8,
          layoutRow: (yMm, heightMm) => {
            extraBadge.boxMm = { xMm: leftX, yMm, widthMm: leftW * 0.45, heightMm };
          },
        });
      }
    }

    for (const hl of headlines) {
      slots.push({
        layers: [hl],
        desiredHeightMm: 22,
        layoutRow: (yMm, heightMm) => {
          hl.align = 'left';
          hl.fontSizeMm = roundMm(Math.min(11, heightMm * 0.62));
          hl.fontSizePt = Math.round((hl.fontSizeMm * 72) / 25.4);
          hl.boxMm = { xMm: leftX, yMm, widthMm: leftW, heightMm };
        },
      });
    }

    for (const div of dividers) {
      slots.push({
        layers: [div],
        desiredHeightMm: 3.2,
        layoutRow: (yMm, heightMm) => {
          div.boxMm = { xMm: leftX, yMm, widthMm: leftW * 0.55, heightMm };
        },
      });
    }

    for (const sub of subheadlines) {
      slots.push({
        layers: [sub],
        desiredHeightMm: 12,
        layoutRow: (yMm, heightMm) => {
          sub.align = 'left';
          sub.fontSizeMm = roundMm(Math.min(5.5, heightMm * 0.55));
          sub.fontSizePt = Math.round((sub.fontSizeMm * 72) / 25.4);
          sub.boxMm = { xMm: leftX, yMm, widthMm: leftW * 0.95, heightMm };
        },
      });
    }

    for (const sp of sellingPoints) {
      slots.push({
        layers: [sp],
        desiredHeightMm: 9.5,
        layoutRow: (yMm, heightMm) => {
          sp.align = 'left';
          sp.fontSizeMm = roundMm(Math.min(4.5, heightMm * 0.55));
          sp.fontSizePt = Math.round((sp.fontSizeMm * 72) / 25.4);
          sp.boxMm = { xMm: leftX, yMm, widthMm: leftW * 0.92, heightMm };
        },
      });
    }

    for (const cta of ctas) {
      slots.push({
        layers: [cta],
        desiredHeightMm: 12,
        layoutRow: (yMm, heightMm) => {
          cta.align = 'left';
          cta.fontSizeMm = roundMm(Math.min(5, heightMm * 0.5));
          cta.fontSizePt = Math.round((cta.fontSizeMm * 72) / 25.4);
          cta.boxMm = { xMm: leftX, yMm, widthMm: leftW * 0.65, heightMm };
        },
      });
    }

    for (const ex of extras) {
      slots.push({
        layers: [ex],
        desiredHeightMm: 9,
        layoutRow: (yMm, heightMm) => {
          ex.boxMm = { xMm: leftX, yMm, widthMm: leftW * 0.85, heightMm };
        },
      });
    }
  } else {
    // 竖版（3:4、9:16、4:5）与方版（1:1）：杂志级中轴上下构图
    const colX = safeMm + safeW * 0.04;
    const colW = safeW * 0.92;
    const isSquare = Math.abs(trimWidthMm - trimHeightMm) <= trimWidthMm * 0.08;

    if (logos.length > 0 || badges.length > 0) {
      const topLogo = logos[0];
      const topBadge = badges[0];
      slots.push({
        layers: [topLogo, topBadge].filter(Boolean) as FreePosterLayerSpec[],
        desiredHeightMm: 10,
        layoutRow: (yMm, heightMm) => {
          if (topLogo && topBadge) {
            topLogo.boxMm = { xMm: colX, yMm, widthMm: colW * 0.38, heightMm };
            topBadge.boxMm = {
              xMm: colX + colW * 0.62,
              yMm,
              widthMm: colW * 0.38,
              heightMm,
            };
          } else if (topLogo) {
            topLogo.boxMm = {
              xMm: colX + colW * 0.3,
              yMm,
              widthMm: colW * 0.4,
              heightMm,
            };
          } else if (topBadge) {
            topBadge.boxMm = {
              xMm: colX + colW * 0.3,
              yMm,
              widthMm: colW * 0.4,
              heightMm,
            };
          }
        },
      });
      for (const extraLogo of logos.slice(1)) {
        slots.push({
          layers: [extraLogo],
          desiredHeightMm: 9,
          layoutRow: (yMm, heightMm) => {
            extraLogo.boxMm = { xMm: colX + colW * 0.3, yMm, widthMm: colW * 0.4, heightMm };
          },
        });
      }
      for (const extraBadge of badges.slice(1)) {
        slots.push({
          layers: [extraBadge],
          desiredHeightMm: 8,
          layoutRow: (yMm, heightMm) => {
            extraBadge.boxMm = { xMm: colX + colW * 0.3, yMm, widthMm: colW * 0.4, heightMm };
          },
        });
      }
    }

    for (const hl of headlines) {
      slots.push({
        layers: [hl],
        desiredHeightMm: isSquare ? 20 : 24,
        layoutRow: (yMm, heightMm) => {
          hl.align = 'center';
          hl.fontSizeMm = roundMm(Math.min(12.5, heightMm * 0.6));
          hl.fontSizePt = Math.round((hl.fontSizeMm * 72) / 25.4);
          hl.boxMm = { xMm: colX, yMm, widthMm: colW, heightMm };
        },
      });
    }

    for (const div of dividers) {
      slots.push({
        layers: [div],
        desiredHeightMm: 3.2,
        layoutRow: (yMm, heightMm) => {
          div.boxMm = { xMm: colX + colW * 0.3, yMm, widthMm: colW * 0.4, heightMm };
        },
      });
    }

    for (const sub of subheadlines) {
      slots.push({
        layers: [sub],
        desiredHeightMm: 12,
        layoutRow: (yMm, heightMm) => {
          sub.align = 'center';
          sub.fontSizeMm = roundMm(Math.min(5.6, heightMm * 0.52));
          sub.fontSizePt = Math.round((sub.fontSizeMm * 72) / 25.4);
          sub.boxMm = { xMm: colX + colW * 0.06, yMm, widthMm: colW * 0.88, heightMm };
        },
      });
    }

    for (const subj of subjects) {
      slots.push({
        layers: [subj],
        desiredHeightMm: safeH * (isSquare ? 0.36 : 0.42),
        layoutRow: (yMm, heightMm) => {
          subj.boxMm = { xMm: colX + colW * 0.06, yMm, widthMm: colW * 0.88, heightMm };
        },
      });
    }

    for (const sp of sellingPoints) {
      slots.push({
        layers: [sp],
        desiredHeightMm: 9.5,
        layoutRow: (yMm, heightMm) => {
          sp.align = 'center';
          sp.fontSizeMm = roundMm(Math.min(4.6, heightMm * 0.52));
          sp.fontSizePt = Math.round((sp.fontSizeMm * 72) / 25.4);
          sp.boxMm = { xMm: colX + colW * 0.08, yMm, widthMm: colW * 0.84, heightMm };
        },
      });
    }

    for (const cta of ctas) {
      slots.push({
        layers: [cta],
        desiredHeightMm: 12.5,
        layoutRow: (yMm, heightMm) => {
          cta.align = 'center';
          cta.fontSizeMm = roundMm(Math.min(5.2, heightMm * 0.48));
          cta.fontSizePt = Math.round((cta.fontSizeMm * 72) / 25.4);
          cta.boxMm = { xMm: colX + colW * 0.22, yMm, widthMm: colW * 0.56, heightMm };
        },
      });
    }

    for (const ex of extras) {
      slots.push({
        layers: [ex],
        desiredHeightMm: 9,
        layoutRow: (yMm, heightMm) => {
          ex.boxMm = { xMm: colX + colW * 0.1, yMm, widthMm: colW * 0.8, heightMm };
        },
      });
    }
  }

  if (slots.length > 0) {
    const topPad = safeH * 0.03;
    const bottomPad = safeH * 0.03;
    const usableH = Math.max(20, safeH - topPad - bottomPad);
    const baseGap = slots.length > 1 ? Math.min(4.5, (usableH * 0.14) / (slots.length - 1)) : 0;
    const sumDesired = slots.reduce((acc, s) => acc + s.desiredHeightMm, 0);
    const maxItemBudget = Math.max(10, usableH - baseGap * (slots.length - 1));
    const scale = sumDesired > maxItemBudget ? maxItemBudget / sumDesired : 1;
    const actualSumH = sumDesired * scale;
    const extraVerticalSpace = Math.max(0, maxItemBudget - actualSumH);
    const extraGap = slots.length > 1 ? extraVerticalSpace / (slots.length + 1) : 0;

    let cursorY = safeMm + topPad + extraGap;
    for (const slot of slots) {
      const h = Math.max(2, slot.desiredHeightMm * scale);
      slot.layoutRow(cursorY, h);
      cursorY += h + baseGap + extraGap;
    }
  }

  // 最终统一通过安全区硬边界钳制并更新连续 zIndex
  cloned.forEach((layer, index) => {
    layer.zIndex = index;
    if (layer.kind === 'background' || layer.bleedExtend) {
      layer.boxMm = buildBleedBox(trimWidthMm, trimHeightMm, bleedMm);
    } else {
      layer.boxMm = clampBoxToSafeArea(layer.boxMm, trimWidthMm, trimHeightMm, safeMm);
    }
  });

  return cloned;
}

/**
 * 从一句话创意（支持零预设资产 + 可选文案/参考图）确定性创建含印刷出血与安全线的多层海报规格。
 */
export function createFreePosterFromBrief(input: CreateFreePosterInput): FreePosterSpec {
  if (!input || typeof input !== 'object') {
    throw new Error('海报创意输入不能为空');
  }
  if (
    typeof input.brief !== 'string' ||
    !input.brief.trim() ||
    CONTROL_CHAR_RE.test(input.brief)
  ) {
    throw new Error('海报创意描述（brief）不能为空或包含控制字符');
  }

  const brief = input.brief.trim();
  const aspect: PosterAspectId = input.aspect ?? '3:4';
  if (!isAspectId(aspect)) {
    throw new Error(`不支持的海报画幅比例「${String(aspect)}」`);
  }

  const presetSize = ASPECT_TRIM_PRESETS_MM[aspect];
  const bleedMm = input.bleedMm ?? 3;
  const safeMm = input.safeMm ?? 5;
  const dpi = input.dpi ?? 300;

  if (!Number.isFinite(bleedMm) || bleedMm < 0 || bleedMm > 25) {
    throw new Error('海报出血边距（bleedMm）必须在 0..25mm 之间');
  }
  if (
    !Number.isFinite(safeMm) ||
    safeMm < 0 ||
    safeMm >= Math.min(presetSize.trimWidthMm, presetSize.trimHeightMm) / 3
  ) {
    throw new Error('海报安全边距（safeMm）超出有效范围');
  }
  if (!Number.isFinite(dpi) || dpi < 72 || dpi > 1200) {
    throw new Error('海报分辨率（dpi）必须在 72..1200 之间');
  }

  const palette = inferPaletteFromBrief(brief, input.style);
  const backgroundPrompt = buildCleanBackgroundPrompt(brief, input.style);
  const subjectPrompt = buildCleanSubjectPrompt(brief, input.style);
  const copy = deriveCopyFromBrief(input);

  const seedLayers: FreePosterLayerSpec[] = [
    {
      id: 'layer_bg',
      name: '出血氛围背景',
      kind: 'background',
      role: 'background',
      zIndex: 0,
      bleedExtend: true,
      fillHex: palette.backgroundHex,
      secondaryFillHex: palette.secondaryHex,
      gradientAngleDeg: 145,
      prompt: backgroundPrompt,
      boxMm: buildBleedBox(presetSize.trimWidthMm, presetSize.trimHeightMm, bleedMm),
    },
    {
      id: 'layer_subject',
      name: '核心主视觉',
      kind: 'subject',
      role: 'hero-subject',
      zIndex: 1,
      prompt: subjectPrompt,
      boxMm: { xMm: safeMm, yMm: safeMm, widthMm: 100, heightMm: 100 },
    },
    {
      id: 'layer_badge_svg',
      name: '顶部主题徽章',
      kind: 'svg-decor',
      role: 'badge',
      zIndex: 2,
      shapePreset: 'pill-badge',
      fillHex: palette.primaryHex,
      secondaryFillHex: palette.accentHex,
      svgMarkup: createBadgeSvgMarkup(palette.primaryHex, palette.accentHex),
      boxMm: { xMm: safeMm, yMm: safeMm, widthMm: 48, heightMm: 10 },
    },
    {
      id: 'layer_divider_svg',
      name: '标题强调分割线',
      kind: 'svg-decor',
      role: 'divider',
      zIndex: 3,
      shapePreset: 'accent-line',
      fillHex: palette.accentHex,
      svgMarkup: createDividerSvgMarkup(palette.primaryHex, palette.accentHex),
      boxMm: { xMm: safeMm, yMm: safeMm, widthMm: 64, heightMm: 3 },
    },
  ];

  if (input.logoLabel && input.logoLabel.trim()) {
    seedLayers.push({
      id: 'layer_logo',
      name: '品牌标识 Logo',
      kind: 'logo',
      role: 'logo',
      zIndex: seedLayers.length,
      text: input.logoLabel.trim().slice(0, 32),
      colorHex: palette.primaryHex,
      svgMarkup: createLogoSvgMarkup(palette.primaryHex),
      boxMm: { xMm: safeMm, yMm: safeMm, widthMm: 44, heightMm: 10 },
    });
  }

  seedLayers.push(
    {
      id: 'layer_headline',
      name: '主标题',
      kind: 'text',
      role: 'headline',
      zIndex: seedLayers.length,
      text: copy.headline,
      fontWeight: 800,
      lineHeightRatio: 1.2,
      align: 'center',
      colorHex: palette.textHex,
      boxMm: { xMm: safeMm, yMm: safeMm, widthMm: 140, heightMm: 24 },
    },
    {
      id: 'layer_subheadline',
      name: '副标题',
      kind: 'text',
      role: 'subheadline',
      zIndex: seedLayers.length,
      text: copy.subheadline,
      fontWeight: 500,
      lineHeightRatio: 1.35,
      align: 'center',
      colorHex: palette.secondaryHex,
      boxMm: { xMm: safeMm, yMm: safeMm, widthMm: 130, heightMm: 12 },
    },
  );

  copy.bullets.forEach((bulletText, idx) => {
    seedLayers.push({
      id: `layer_selling_${idx + 1}`,
      name: `核心卖点 ${idx + 1}`,
      kind: 'text',
      role: 'selling-point',
      zIndex: seedLayers.length,
      text: bulletText,
      fontWeight: 500,
      lineHeightRatio: 1.3,
      align: 'center',
      colorHex: palette.textHex,
      boxMm: { xMm: safeMm, yMm: safeMm, widthMm: 120, heightMm: 9 },
    });
  });

  seedLayers.push({
    id: 'layer_cta',
    name: '行动号召文案',
    kind: 'text',
    role: 'cta',
    zIndex: seedLayers.length,
    text: copy.cta,
    fontWeight: 700,
    lineHeightRatio: 1.2,
    align: 'center',
    colorHex: palette.primaryHex,
    fillHex: palette.accentHex,
    boxMm: { xMm: safeMm, yMm: safeMm, widthMm: 90, heightMm: 12 },
  });

  const laidOutLayers = layoutLayersForAspect(
    seedLayers,
    presetSize.trimWidthMm,
    presetSize.trimHeightMm,
    bleedMm,
    safeMm,
  );

  const spec: FreePosterSpec = {
    id: derivePosterId(brief, aspect),
    brief,
    aspect,
    trimWidthMm: presetSize.trimWidthMm,
    trimHeightMm: presetSize.trimHeightMm,
    bleedMm,
    safeMm,
    dpi,
    palette,
    backgroundPrompt,
    subjectPrompt,
    ...(input.referenceImageUrl ? { referenceImageUrl: input.referenceImageUrl.trim() } : {}),
    layers: laidOutLayers,
  };

  return validateFreePosterSpec(spec);
}

/**
 * 校验并标准化自由海报规格：
 * - 支持直接传入极简创意对象（零预设资产自动补齐完整多层排版）
 * - 默认补齐 bleedMm: 3, safeMm: 5, dpi: 300
 * - 强制校验提示词符合 mediaPromptRules（纯净画面无参数词、不画字）
 * - 自动将贴边背景外扩至 -bleedMm 出血框，并将文字/Logo/CTA 钳制收敛进 [safeMm, trim - safeMm] 安全框内
 */
export function validateFreePosterSpec(raw: unknown): FreePosterSpec {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('自由海报规格必须是普通对象');
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.brief !== 'string' || !obj.brief.trim() || CONTROL_CHAR_RE.test(obj.brief)) {
    throw new Error('海报创意描述（brief）不能为空或含控制字符');
  }

  // 若未提供 layers（零预设极简输入），直接通过一句话规划器生成完整多层结构
  if (!Array.isArray(obj.layers) || obj.layers.length === 0) {
    return createFreePosterFromBrief({
      brief: obj.brief,
      aspect: isAspectId(obj.aspect) ? obj.aspect : undefined,
      style: typeof obj.style === 'string' ? obj.style : undefined,
      headline: typeof obj.headline === 'string' ? obj.headline : undefined,
      subheadline: typeof obj.subheadline === 'string' ? obj.subheadline : undefined,
      bullets: Array.isArray(obj.bullets)
        ? obj.bullets.filter((x): x is string => typeof x === 'string')
        : undefined,
      cta: typeof obj.cta === 'string' ? obj.cta : undefined,
      logoLabel: typeof obj.logoLabel === 'string' ? obj.logoLabel : undefined,
      referenceImageUrl:
        typeof obj.referenceImageUrl === 'string' ? obj.referenceImageUrl : undefined,
      bleedMm: typeof obj.bleedMm === 'number' ? obj.bleedMm : undefined,
      safeMm: typeof obj.safeMm === 'number' ? obj.safeMm : undefined,
      dpi: typeof obj.dpi === 'number' ? obj.dpi : undefined,
    });
  }

  const brief = obj.brief.trim();
  const aspect: PosterAspectId = obj.aspect === undefined ? '3:4' : isAspectId(obj.aspect) ? obj.aspect : (() => {
    throw new Error(`不支持的海报画幅比例「${String(obj.aspect)}」`);
  })();
  const preset = ASPECT_TRIM_PRESETS_MM[aspect];

  const trimWidthMm =
    typeof obj.trimWidthMm === 'number' ? obj.trimWidthMm : preset.trimWidthMm;
  const trimHeightMm =
    typeof obj.trimHeightMm === 'number' ? obj.trimHeightMm : preset.trimHeightMm;
  const bleedMm = typeof obj.bleedMm === 'number' ? obj.bleedMm : 3;
  const safeMm = typeof obj.safeMm === 'number' ? obj.safeMm : 5;
  const dpi = typeof obj.dpi === 'number' ? obj.dpi : 300;

  if (
    !Number.isFinite(trimWidthMm) ||
    trimWidthMm < 20 ||
    trimWidthMm > 5000 ||
    !Number.isFinite(trimHeightMm) ||
    trimHeightMm < 20 ||
    trimHeightMm > 5000
  ) {
    throw new Error('海报成品毫米尺寸（trimWidthMm / trimHeightMm）必须在 20..5000mm 之间');
  }
  if (!Number.isFinite(bleedMm) || bleedMm < 0 || bleedMm > 25) {
    throw new Error('海报出血边距（bleedMm）必须在 0..25mm 之间');
  }
  if (
    !Number.isFinite(safeMm) ||
    safeMm < 0 ||
    safeMm >= Math.min(trimWidthMm, trimHeightMm) / 3
  ) {
    throw new Error('海报安全边距（safeMm）无效或过大');
  }
  if (!Number.isFinite(dpi) || dpi < 72 || dpi > 1200) {
    throw new Error('海报分辨率（dpi）必须在 72..1200 之间');
  }

  const fallbackPalette = inferPaletteFromBrief(brief);
  const rawPalette =
    obj.palette && typeof obj.palette === 'object' && !Array.isArray(obj.palette)
      ? (obj.palette as Record<string, unknown>)
      : {};
  const resolveColor = (val: unknown, fallback: string, label: string): string => {
    if (val === undefined) return fallback;
    if (typeof val !== 'string' || !HEX_COLOR_RE.test(val)) {
      throw new Error(`${label}颜色格式无效，须为 #RRGGBB`);
    }
    return val.toUpperCase();
  };

  const palette: FreePosterPalette = {
    primaryHex: resolveColor(rawPalette.primaryHex, fallbackPalette.primaryHex, '主色'),
    secondaryHex: resolveColor(rawPalette.secondaryHex, fallbackPalette.secondaryHex, '辅色'),
    accentHex: resolveColor(rawPalette.accentHex, fallbackPalette.accentHex, '点缀色'),
    backgroundHex: resolveColor(rawPalette.backgroundHex, fallbackPalette.backgroundHex, '背景色'),
    textHex: resolveColor(rawPalette.textHex, fallbackPalette.textHex, '文字色'),
  };

  const backgroundPrompt =
    typeof obj.backgroundPrompt === 'string' && obj.backgroundPrompt.trim()
      ? obj.backgroundPrompt.trim()
      : buildCleanBackgroundPrompt(brief);
  const bgIssues = validateMediaPrompt(backgroundPrompt, { kind: 'image', localCaption: true });
  if (bgIssues.length > 0) {
    throw new Error(`海报背景提示词不符合纯净画面规范：${bgIssues[0]}`);
  }

  const subjectPrompt =
    typeof obj.subjectPrompt === 'string' && obj.subjectPrompt.trim()
      ? obj.subjectPrompt.trim()
      : undefined;
  if (subjectPrompt !== undefined) {
    const subIssues = validateMediaPrompt(subjectPrompt, { kind: 'image', localCaption: true });
    if (subIssues.length > 0) {
      throw new Error(`海报主视觉提示词不符合纯净画面规范：${subIssues[0]}`);
    }
  }

  const seenLayerIds = new Set<string>();
  const validatedLayers: FreePosterLayerSpec[] = obj.layers.map((rawLayer, index) => {
    if (!rawLayer || typeof rawLayer !== 'object' || Array.isArray(rawLayer)) {
      throw new Error(`第 ${index + 1} 个海报图层不是有效对象`);
    }
    const l = structuredClone(rawLayer) as FreePosterLayerSpec;
    if (typeof l.id !== 'string' || !l.id.trim()) {
      throw new Error(`第 ${index + 1} 个海报图层缺少有效标识 id`);
    }
    if (seenLayerIds.has(l.id)) {
      throw new Error(`海报图层标识「${l.id}」重复`);
    }
    seenLayerIds.add(l.id);

    if (!['background', 'subject', 'svg-decor', 'text', 'logo'].includes(l.kind)) {
      throw new Error(`图层「${l.id}」包含不支持的 kind「${String(l.kind)}」`);
    }
    if (l.prompt !== undefined) {
      const promptIssues = validateMediaPrompt(l.prompt, { kind: 'image', localCaption: true });
      if (promptIssues.length > 0) {
        throw new Error(`图层「${l.id}」提示词不合规：${promptIssues[0]}`);
      }
    }
    if (!l.boxMm || typeof l.boxMm !== 'object') {
      throw new Error(`图层「${l.id}」缺少毫米框 boxMm`);
    }
    const { xMm, yMm, widthMm, heightMm } = l.boxMm;
    if (
      !Number.isFinite(xMm) ||
      !Number.isFinite(yMm) ||
      !Number.isFinite(widthMm) ||
      !Number.isFinite(heightMm)
    ) {
      throw new Error(`图层「${l.id}」毫米坐标必须为有效数字`);
    }

    if (l.kind === 'background' || l.kind === 'svg-decor' && l.bleedExtend === true) {
      l.bleedExtend = true;
      l.boxMm = buildBleedBox(trimWidthMm, trimHeightMm, bleedMm);
    } else {
      delete l.bleedExtend;
      l.boxMm = clampBoxToSafeArea(l.boxMm, trimWidthMm, trimHeightMm, safeMm);
    }

    if (typeof l.zIndex !== 'number' || !Number.isFinite(l.zIndex)) {
      l.zIndex = index;
    }
    if (typeof l.name !== 'string' || !l.name.trim()) {
      l.name = l.id;
    }

    return l;
  });

  if (!validatedLayers.some((l) => l.kind === 'background')) {
    validatedLayers.unshift({
      id: 'layer_bg_auto',
      name: '出血氛围背景',
      kind: 'background',
      role: 'background',
      zIndex: 0,
      bleedExtend: true,
      fillHex: palette.backgroundHex,
      prompt: backgroundPrompt,
      boxMm: buildBleedBox(trimWidthMm, trimHeightMm, bleedMm),
    });
  }

  return {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : derivePosterId(brief, aspect),
    brief,
    aspect,
    trimWidthMm: roundMm(trimWidthMm),
    trimHeightMm: roundMm(trimHeightMm),
    bleedMm: roundMm(bleedMm),
    safeMm: roundMm(safeMm),
    dpi: Math.round(dpi),
    palette,
    backgroundPrompt,
    ...(subjectPrompt ? { subjectPrompt } : {}),
    ...(typeof obj.referenceImageUrl === 'string' && obj.referenceImageUrl.trim()
      ? { referenceImageUrl: obj.referenceImageUrl.trim() }
      : {}),
    layers: validatedLayers,
  };
}

/**
 * 将现有自由海报智能自适应重排至目标画幅比例（如 3:4 竖版 -> 16:9 左右双栏横版 / 9:16 / 1:1）：
 * - 自动更新成品毫米宽高并将背景层重新外扩铺满 -bleedMm 出血框
 * - 所有文字、Logo、装饰徽章与 AI 主视觉 100% 落在各自新安全框内且互不重叠
 */
export function adaptFreePosterAspect(
  spec: FreePosterSpec,
  targetAspect: '3:4' | '9:16' | '1:1' | '16:9' | '4:5',
): FreePosterSpec {
  const validated = validateFreePosterSpec(spec);
  if (!isAspectId(targetAspect)) {
    throw new Error(`不支持的目标海报画幅比例「${String(targetAspect)}」`);
  }

  const targetTrim = ASPECT_TRIM_PRESETS_MM[targetAspect];
  const relaidLayers = layoutLayersForAspect(
    validated.layers,
    targetTrim.trimWidthMm,
    targetTrim.trimHeightMm,
    validated.bleedMm,
    validated.safeMm,
  );

  return validateFreePosterSpec({
    ...validated,
    id: derivePosterId(validated.brief, targetAspect),
    aspect: targetAspect,
    trimWidthMm: targetTrim.trimWidthMm,
    trimHeightMm: targetTrim.trimHeightMm,
    layers: relaidLayers,
  });
}
