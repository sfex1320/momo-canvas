import type { VectorRebuildCandidate } from "../../core/vectorRebuild";

export const STAGE_MIN_ZOOM = 0.25;
export const STAGE_MAX_ZOOM = 8;
const clampZoom = (zoom: number) => Math.max(STAGE_MIN_ZOOM, Math.min(STAGE_MAX_ZOOM, zoom));
type StageSize = { width: number; height: number };
type StageView = { zoom: number; scrollLeft: number; scrollTop: number };

/** 舞台有8px内边距；未溢出的轴居中，溢出轴从内边距起算。滚动到边界时按浏览器范围钳制。 */
export function zoomAtPoint(view: StageView, point: { x: number; y: number }, fit: StageSize, viewport: StageSize, requestedZoom: number): StageView {
  const zoom = clampZoom(requestedZoom);
  const axis = (scroll: number, anchor: number, extent: number, available: number) => {
    const before = Math.max(8, (available - extent * view.zoom) / 2);
    const after = Math.max(8, (available - extent * zoom) / 2);
    const position = (scroll + anchor - before) * zoom / view.zoom + after - anchor;
    return Math.max(0, Math.min(Math.max(0, extent * zoom + 16 - available), position));
  };
  return { zoom, scrollLeft: axis(view.scrollLeft, point.x, fit.width, viewport.width), scrollTop: axis(view.scrollTop, point.y, fit.height, viewport.height) };
}

/** 鼠标一档约100px/3行/1页；触控板小增量连续折算为1.1的幂，兼容Ctrl+wheel捏合。 */
export function wheelZoom(zoom: number, deltaY: number, deltaMode: number, pageHeight: number) {
  const pixels = deltaY * (deltaMode === 1 ? 100 / 3 : deltaMode === 2 ? Math.max(1, pageHeight) : 1);
  const unit = deltaMode === 2 ? Math.max(1, pageHeight) : 100;
  return clampZoom(zoom * 1.1 ** (-pixels / unit));
}

/** 当前候选均为共边结构；后续结构化重绘拥有明确移动合同后再开启。 */
export function candidateSupportsMove(candidate: Pick<VectorRebuildCandidate, "engine"> | null | undefined): boolean {
  return candidate?.engine === "structured-redraw";
}

/** 直接选择需要可校验的结构化路径合同。 */
export function candidateSupportsDirect(candidate:Pick<VectorRebuildCandidate,"engine"|"structured">|null|undefined):boolean {return candidate?.engine==='structured-redraw'&&!!candidate.structured;}
