import { createDefaultPageSpec, pxToMm } from './types.ts';
import type {
  BleedAdjustment,
  BleedEdge,
  LayoutBlueprint,
  MmRect,
  PreflightWarning,
} from './types.ts';

/** 出血与安全框约束求解输出 */
export interface BleedSolveResult {
  blueprint: LayoutBlueprint;
  adjustments: BleedAdjustment[];
  warnings: PreflightWarning[];
}

/** 消除毫米运算中的 IEEE-754 尾数毛刺 */
function roundMm(value: number): number {
  const rounded = Math.round(value * 1_000_000) / 1_000_000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** 判断矩形四边是否存在任一贴近 Trim 边界的边 */
function detectTouchingTrimEdges(
  box: MmRect,
  trimWidthMm: number,
  trimHeightMm: number,
  edgeSnapX: number,
  edgeSnapY: number,
): {
  left: boolean;
  top: boolean;
  right: boolean;
  bottom: boolean;
  any: boolean;
} {
  const leftDist = Math.abs(box.xMm - 0);
  const topDist = Math.abs(box.yMm - 0);
  const rightCoord = box.xMm + box.widthMm;
  const bottomCoord = box.yMm + box.heightMm;
  const rightDist = Math.abs(rightCoord - trimWidthMm);
  const bottomDist = Math.abs(bottomCoord - trimHeightMm);

  const left = leftDist <= edgeSnapX || box.xMm < 0;
  const top = topDist <= edgeSnapY || box.yMm < 0;
  const right = rightDist <= edgeSnapX || rightCoord > trimWidthMm;
  const bottom = bottomDist <= edgeSnapY || bottomCoord > trimHeightMm;

  return {
    left,
    top,
    right,
    bottom,
    any: left || top || right || bottom,
  };
}

/**
 * 求解印刷出血外扩（默认 3mm）与安全区内聚（默认 5mm）几何约束：
 * - 纯函数：深拷贝返回新 `LayoutBlueprint`，绝不篡改原入参；
 * - 背景与贴边装饰自动外扩至 `-bleedMm` / `trim + bleedMm`；
 * - 可编辑文字、Logo、图标及独立主体自动收敛至 `[safeMm, trim - safeMm]`；
 * - 自身尺寸超出安全框的前景元素等比缩小，并输出 `ELEMENT_EXCEEDS_SAFE_BOX` 印前告警。
 */
export function solveBleedAndSafeConstraints(
  blueprint: LayoutBlueprint,
): BleedSolveResult {
  const page = createDefaultPageSpec(blueprint.page.presetId, blueprint.page);
  const adjustments: BleedAdjustment[] = [];
  const warnings: PreflightWarning[] = [];

  const minPxSnapMm = pxToMm(12, page.dpi);
  const edgeSnapX = Math.max(page.trimWidthMm * 0.015, minPxSnapMm);
  const edgeSnapY = Math.max(page.trimHeightMm * 0.015, minPxSnapMm);

  const nextElements = blueprint.elements.map((origEl) => {
    const el = structuredClone(origEl);
    const beforeMm = { ...el.boxMm };
    if (!Object.values(beforeMm).every(Number.isFinite) || beforeMm.widthMm <= 0 || beforeMm.heightMm <= 0) {
      throw new RangeError(`元素「${el.name}」毫米框无效`);
    }
    const touch = detectTouchingTrimEdges(
      beforeMm,
      page.trimWidthMm,
      page.trimHeightMm,
      edgeSnapX,
      edgeSnapY,
    );

    const isTextLike = el.kind === 'editable-text' || el.role === 'text';

    // 1. 背景层与贴边装饰层：执行出血外扩
    if (!isTextLike && (el.role === 'background' || (el.role === 'decor' && touch.any))) {
      if (page.bleedMm > 0) {
        let left = beforeMm.xMm;
        let top = beforeMm.yMm;
        let right = beforeMm.xMm + beforeMm.widthMm;
        let bottom = beforeMm.yMm + beforeMm.heightMm;
        const edges: BleedEdge[] = [];

        if (touch.left && left > -page.bleedMm) {
          left = -page.bleedMm;
          edges.push('left');
        }
        if (touch.top && top > -page.bleedMm) {
          top = -page.bleedMm;
          edges.push('top');
        }
        if (touch.right && right < page.trimWidthMm + page.bleedMm) {
          right = page.trimWidthMm + page.bleedMm;
          edges.push('right');
        }
        if (touch.bottom && bottom < page.trimHeightMm + page.bleedMm) {
          bottom = page.trimHeightMm + page.bleedMm;
          edges.push('bottom');
        }

        if (edges.length > 0) {
          const afterMm: MmRect = {
            xMm: roundMm(left),
            yMm: roundMm(top),
            widthMm: roundMm(right - left),
            heightMm: roundMm(bottom - top),
          };
          el.boxMm = afterMm;
          adjustments.push({
            elementId: el.id,
            elementName: el.name,
            reason: 'extend-to-bleed',
            beforeMm,
            afterMm: { ...afterMm },
            edges,
          });
        }
      }
      return el;
    }

    const requiresSafeZone = isTextLike || el.role === 'logo' || el.role === 'icon' ||
      (el.role === 'subject' && !(el.kind === 'smart-bitmap' && el.clipToTrim && touch.any));
    if (requiresSafeZone) {
      const { safeMm, trimWidthMm, trimHeightMm } = page;
      const safeWidth = trimWidthMm - 2 * safeMm;
      const safeHeight = trimHeightMm - 2 * safeMm;
      const scale = Math.min(1, safeWidth / beforeMm.widthMm, safeHeight / beforeMm.heightMm);
      const widthMm = Math.min(safeWidth, beforeMm.widthMm * scale);
      const heightMm = Math.min(safeHeight, beforeMm.heightMm * scale);
      const xMm = Math.max(safeMm, Math.min(beforeMm.xMm, trimWidthMm - safeMm - widthMm));
      const yMm = Math.max(safeMm, Math.min(beforeMm.yMm, trimHeightMm - safeMm - heightMm));
      const edges: BleedEdge[] = [];
      if (beforeMm.xMm < safeMm) edges.push('left');
      if (beforeMm.yMm < safeMm) edges.push('top');
      if (beforeMm.xMm + beforeMm.widthMm > trimWidthMm - safeMm) edges.push('right');
      if (beforeMm.yMm + beforeMm.heightMm > trimHeightMm - safeMm) edges.push('bottom');

      if (scale < 1) {
        warnings.push({
          code: 'ELEMENT_EXCEEDS_SAFE_BOX',
          elementId: el.id,
          message: `元素「${el.name}」超过安全框，已等比缩小至 ${roundMm(widthMm)}×${roundMm(heightMm)}mm，请核对缩小后的版式。`,
        });
        if (el.kind === 'editable-text') {
          el.fontSizePt *= scale;
          if (el.stroke) el.stroke.widthPt *= scale;
        } else if (el.kind === 'parametric-vector') {
          if (el.cornerRadiusMm !== undefined) el.cornerRadiusMm *= scale;
          if (el.stroke) el.stroke.widthMm *= scale;
        }
      }

      if (scale < 1 || xMm !== beforeMm.xMm || yMm !== beforeMm.yMm) {
        el.boxMm = { xMm, yMm, widthMm, heightMm };
        adjustments.push({
          elementId: el.id,
          elementName: el.name,
          reason: 'pull-into-safe-zone',
          beforeMm,
          afterMm: { ...el.boxMm },
          edges,
        });
      }
    }

    return el;
  });

  return {
    blueprint: {
      ...blueprint,
      page,
      elements: nextElements,
    },
    adjustments,
    warnings,
  };
}

/**
 * 可选资产级印前附加检查（位图有效分辨率与本机 PostScript 字体缺失检查）
 */
export function collectAssetPreflightWarnings(
  blueprint: LayoutBlueprint,
  options?: {
    minBitmapDpi?: number;
    installedPostScriptFonts?: ReadonlySet<string>;
  },
): PreflightWarning[] {
  const warnings: PreflightWarning[] = [];
  const minDpi = options?.minBitmapDpi ?? Math.min(200, blueprint.page.dpi * 0.75);

  for (const el of blueprint.elements) {
    if (!el.visible) {
      continue;
    }
    if (
      el.kind === 'smart-bitmap' &&
      el.intrinsicWidthPx !== undefined &&
      el.intrinsicHeightPx !== undefined &&
      el.boxMm.widthMm > 0 &&
      el.boxMm.heightMm > 0
    ) {
      const dpiX = (el.intrinsicWidthPx * 25.4) / el.boxMm.widthMm;
      const dpiY = (el.intrinsicHeightPx * 25.4) / el.boxMm.heightMm;
      const effectiveDpi = Math.min(dpiX, dpiY);
      if (effectiveDpi < minDpi) {
        warnings.push({
          code: 'LOW_BITMAP_DPI',
          elementId: el.id,
          message: `位图元素「${el.name}」有效打印分辨率约为 ${Math.round(effectiveDpi)} DPI，低于建议阈值 ${Math.round(minDpi)} DPI。`,
        });
      }
    } else if (
      el.kind === 'editable-text' &&
      options?.installedPostScriptFonts &&
      !options.installedPostScriptFonts.has(el.fontPostScriptName)
    ) {
      warnings.push({
        code: 'MISSING_FONT_FALLBACK',
        elementId: el.id,
        message: `文字元素「${el.name}」指定的字体 ${el.fontPostScriptName} 未在本机检测到，宿主排版可能触发默认字体回退。`,
      });
    }
  }

  return warnings;
}
