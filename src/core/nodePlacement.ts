import { mediaNodeWidth } from "./imageInfo";
import type { NodeKind, PortType } from "./types";

type Point = { x: number; y: number };
type Size = { width: number; height: number };
type PlacementNode = {
  id: string;
  type?: string;
  position: Point;
  parentId?: string;
  measured?: Partial<Size>;
  width?: number;
  height?: number;
  style?: { width?: number | string; height?: number | string };
  data?: Record<string, unknown>;
};
export type PlacementRect = Point & Size & { id: string };
export const NODE_PLACEMENT_GAP = 48;

const positive = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;
const finite = (value: number) => Number.isFinite(value) ? value : 0;

/** 未完成测量时按当前卡片规格预留空间；媒体宽度与实际节点共用公式。 */
export function estimateNodeSize(node: Pick<PlacementNode, "type" | "data" | "measured" | "width" | "height" | "style">): Size {
  const kind = node.type as NodeKind;
  const widths: Partial<Record<NodeKind, number>> = {
    image: 320, video: 340, videoGen: 340, audio: 260, audioGen: 300, videoDub: 300,
    prompt: 290, chat: 390, llmText: 300, combine: 280, note: 240,
    sceneComposite: 360, storyboard: 360, director: 360, charCard: 380, ecomImage: 300,
  };
  const data = node.data ?? {};
  const dims = data.dims as { w: number; h: number } | undefined;
  const tile = data.storyTile ? data.tileSize as { w: number; h: number } | undefined : undefined;
  const media = ["image", "imageGen", "video", "videoGen", "comfy", "enhanceLocal", "imageEdit", "videoEnhance"].includes(kind);
  const width = positive(node.measured?.width) ? node.measured.width
    : positive(node.width) ? node.width : positive(Number(node.style?.width)) ? Number(node.style?.width)
    : tile?.w || (media ? mediaNodeWidth(dims, widths[kind] ?? 330) : widths[kind] ?? 330);
  const heights: Partial<Record<NodeKind, number>> = {
    note: 220, prompt: 280, chat: 360, llmText: 280, combine: 240,
    stylePreset: 360, storyboard: 400, charCard: 480, ecomImage: 360, director: 300, group: 200,
  };
  const height = positive(node.measured?.height) ? node.measured.height
    : positive(node.height) ? node.height : positive(Number(node.style?.height)) ? Number(node.style?.height)
    : tile?.h || (dims && positive(dims.w) && positive(dims.h) ? Math.min(520, width * dims.h / dims.w) + 60 : heights[kind] ?? 240);
  return { width, height };
}

/** 包含组框和所有成员；相对父级的位置逐层换算，损坏的父级环也不会无限循环。 */
export function nodePlacementRects(nodes: readonly PlacementNode[]): PlacementRect[] {
  const byId = new Map(nodes.map(n => [n.id, n]));
  return nodes.map(node => {
    let x = finite(node.position.x), y = finite(node.position.y), parentId = node.parentId;
    const seen = new Set([node.id]);
    while (parentId && !seen.has(parentId)) {
      seen.add(parentId);
      const parent = byId.get(parentId);
      if (!parent) break;
      x += finite(parent.position.x); y += finite(parent.position.y); parentId = parent.parentId;
    }
    return { id: node.id, x, y, ...estimateNodeSize(node) };
  });
}

/** 仅用于自动接线；手动连线仍沿用画布的统一端口规则。 */
export function canAutoConnect(output: PortType | null | undefined, inputs: Partial<Record<PortType, boolean>> | undefined): boolean {
  return !!output && !!inputs?.[output];
}

/** 没有启用任何输入端口时无需提示连线类型不兼容。 */
export function hasAnyInput(inputs: Partial<Record<PortType, boolean>> | undefined): boolean {
  return Object.values(inputs ?? {}).some(Boolean);
}

/** 屏幕坐标下的可见中心；调用方负责用当前 React Flow 视图换算画布坐标。 */
export function visibleCanvasCenter({ width, height, panelWidth = 0, bounds }: {
  width: number; height: number; panelWidth?: number;
  bounds?: { left: number; top: number; right: number; bottom: number };
}): Point {
  const left = Math.max(0, bounds?.left ?? 0), top = Math.max(46, bounds?.top ?? 46);
  const right = Math.max(left, Math.min(width - panelWidth, bounds?.right ?? width));
  const bottom = Math.max(top, Math.min(height, bounds?.bottom ?? height));
  return { x: (left + right) / 2, y: (top + bottom) / 2 };
}

/** 按距离找最近网格空位；单选的右侧落点只向下找，保留同一行的优先级。 */
export function findNodePlacement({ nodes, anchor, size, gap = NODE_PLACEMENT_GAP, direction, maxAttempts = 2048 }: {
  nodes: readonly PlacementNode[]; anchor: Point; size: Size; gap?: number;
  direction?: "down"; maxAttempts?: number;
}): Point {
  const rects = nodePlacementRects(nodes);
  const margin = Math.max(0, finite(gap));
  const start = { x: finite(anchor.x), y: finite(anchor.y) };
  const limit = Math.min(4096, Math.max(0, Math.floor(finite(maxAttempts))));
  const clear = (p: Point) => !rects.some(r =>
    p.x < r.x + r.width + margin && p.x + size.width + margin > r.x &&
    p.y < r.y + r.height + margin && p.y + size.height + margin > r.y);
  if (limit && clear(start)) return start;
  if (direction === "down") {
    const rows = [...new Set(rects.filter(r => start.x < r.x + r.width + margin && start.x + size.width + margin > r.x)
      .map(r => r.y + r.height + margin).filter(y => y > start.y))].sort((a, b) => a - b);
    for (const y of rows.slice(0, Math.max(0, limit - 1))) {
      const p = { x: start.x, y };
      if (clear(p)) return p;
    }
  } else if (limit > 1) {
    const step = NODE_PLACEMENT_GAP;
    const radius = Math.ceil(Math.sqrt(limit / Math.PI)) + 1;
    const offsets: Point[] = [];
    for (let y = -radius; y <= radius; y++) for (let x = -radius; x <= radius; x++) {
      if (x || y) offsets.push({ x, y });
    }
    // 同距离时固定优先右、下，结果不受节点数组顺序影响。
    offsets.sort((a, b) => a.x * a.x + a.y * a.y - b.x * b.x - b.y * b.y || b.x - a.x || b.y - a.y);
    for (const offset of offsets.slice(0, limit - 1)) {
      const p = { x: start.x + offset.x * step, y: start.y + offset.y * step };
      if (clear(p)) return p;
    }
  }
  // 有界搜索耗尽后，沿锚点的固定步长退到最右边界之外；连续添加仍不重合。
  const right = rects.reduce((max, r) => Math.max(max, r.x + r.width + margin), start.x);
  const steps = Math.max(1, Math.ceil((right - start.x) / NODE_PLACEMENT_GAP));
  return { x: start.x + steps * NODE_PLACEMENT_GAP, y: start.y };
}
