import type { AppNode, GroupData, GroupLayoutMode } from "./types";

export const GROUP_PADDING = 28;
export const GROUP_HEAD = 44;
export const GROUP_BODY_TOP = 84;
export const GROUP_GAP_X = 36;
export const GROUP_GAP_Y = 72;
export const GROUP_MIN_WIDTH = 240;
export const GROUP_MIN_HEIGHT = 150;

export type GroupLayoutResult = {
  placed: { id: string; position: { x: number; y: number } }[];
  groupW: number;
  groupH: number;
};

function validSize(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** 只读卡片几何，不改素材或节点数据。 */
export function groupNodeSize(node: AppNode): { width: number; height: number } {
  const width = validSize(node.measured?.width)
    ? node.measured.width
    : validSize(Number(node.style?.width))
      ? Number(node.style?.width)
      : validSize(node.width)
        ? node.width
        : 260;
  const height = validSize(node.measured?.height)
    ? node.measured.height
    : validSize(Number(node.style?.height))
      ? Number(node.style?.height)
      : validSize(node.height)
        ? node.height
        : 140;
  return { width, height };
}

export function isOrdinaryGroup(node: AppNode): boolean;
export function isOrdinaryGroup(node: AppNode | undefined): node is AppNode;
export function isOrdinaryGroup(node: AppNode | undefined): boolean {
  if (node?.type !== "group") return false;
  const data = node.data as GroupData;
  return !data.layerGroup && !data.frameless && !data.artboard && !data.posterJob;
}

/** 将任意嵌套层级的相对坐标换算成画布绝对坐标；坏数据成环时停止累加。 */
export function absoluteNodePosition(nodes: AppNode[], node: AppNode): { x: number; y: number } {
  let x = node.position.x;
  let y = node.position.y;
  let parentId = node.parentId;
  const seen = new Set<string>([node.id]);
  while (parentId && !seen.has(parentId)) {
    seen.add(parentId);
    const parent = nodes.find((candidate) => candidate.id === parentId);
    if (!parent) break;
    x += parent.position.x;
    y += parent.position.y;
    parentId = parent.parentId;
  }
  return { x, y };
}

function gridLayout(members: AppNode[], columns: number): GroupLayoutResult {
  const count = Math.max(1, Math.min(columns, Math.max(1, members.length)));
  const rows = Math.max(1, Math.ceil(members.length / count));
  const colWidths = new Array<number>(count).fill(0);
  const rowHeights = new Array<number>(rows).fill(0);
  const sizes = members.map(groupNodeSize);
  members.forEach((_member, index) => {
    const col = index % count;
    const row = Math.floor(index / count);
    colWidths[col] = Math.max(colWidths[col], sizes[index].width);
    rowHeights[row] = Math.max(rowHeights[row], sizes[index].height);
  });
  const colX = colWidths.map((_, index) => GROUP_PADDING + colWidths.slice(0, index).reduce((sum, width) => sum + width, 0) + index * GROUP_GAP_X);
  const rowY = rowHeights.map((_, index) => GROUP_BODY_TOP + rowHeights.slice(0, index).reduce((sum, height) => sum + height, 0) + index * GROUP_GAP_Y);
  return {
    placed: members.map((member, index) => ({
      id: member.id,
      position: { x: colX[index % count], y: rowY[Math.floor(index / count)] },
    })),
    groupW: Math.ceil(GROUP_PADDING * 2 + colWidths.reduce((sum, width) => sum + width, 0) + (count - 1) * GROUP_GAP_X),
    groupH: Math.ceil(GROUP_BODY_TOP + rowHeights.reduce((sum, height) => sum + height, 0) + (rows - 1) * GROUP_GAP_Y + GROUP_PADDING),
  };
}

function autoLayout(members: AppNode[]): GroupLayoutResult {
  const columns = Math.min(3, Math.max(1, Math.ceil(Math.sqrt(members.length))));
  const bottoms = new Array<number>(columns).fill(GROUP_BODY_TOP);
  const widths = new Array<number>(columns).fill(0);
  const assignments: { member: AppNode; column: number; y: number; width: number; height: number }[] = [];
  for (const member of members) {
    const size = groupNodeSize(member);
    let column = 0;
    for (let candidate = 1; candidate < columns; candidate++) {
      if (bottoms[candidate] < bottoms[column]) column = candidate;
    }
    assignments.push({ member, column, y: bottoms[column], width: size.width, height: size.height });
    bottoms[column] += size.height + GROUP_GAP_Y;
    widths[column] = Math.max(widths[column], size.width);
  }
  const colX = widths.map((_, index) => GROUP_PADDING + widths.slice(0, index).reduce((sum, width) => sum + width, 0) + index * GROUP_GAP_X);
  return {
    placed: assignments.map(({ member, column, y }) => ({ id: member.id, position: { x: colX[column], y } })),
    groupW: Math.ceil(GROUP_PADDING * 2 + widths.reduce((sum, width) => sum + width, 0) + (columns - 1) * GROUP_GAP_X),
    groupH: Math.ceil(Math.max(...bottoms) - GROUP_GAP_Y + GROUP_PADDING),
  };
}

export function layoutGroupMembers(
  members: AppNode[],
  mode: GroupLayoutMode = "auto",
  columns: 2 | 3 = 2,
): GroupLayoutResult {
  if (!members.length) return { placed: [], groupW: GROUP_MIN_WIDTH, groupH: GROUP_MIN_HEIGHT };
  if (mode === "row") return gridLayout(members, members.length);
  if (mode === "column") return gridLayout(members, 1);
  if (mode === "grid") return gridLayout(members, columns);
  return autoLayout(members);
}

/** 收缩四边所需的组原点补偿；成员反向移动后，绝对坐标保持不变。 */
export function shrinkGroupGeometry(_group: AppNode, members: AppNode[]) {
  if (!members.length) {
    return { dx: 0, dy: 0, width: GROUP_MIN_WIDTH, height: GROUP_MIN_HEIGHT };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const member of members) {
    const size = groupNodeSize(member);
    minX = Math.min(minX, member.position.x);
    minY = Math.min(minY, member.position.y);
    maxX = Math.max(maxX, member.position.x + size.width);
    maxY = Math.max(maxY, member.position.y + size.height);
  }
  return {
    dx: minX - GROUP_PADDING,
    dy: minY - GROUP_BODY_TOP,
    width: Math.ceil(maxX - minX + GROUP_PADDING * 2),
    height: Math.ceil(maxY - minY + GROUP_BODY_TOP + GROUP_PADDING),
  };
}

/** 仅按真实指针命中的普通顶层组内容区给目标；是否提交由 dragstop 决定。 */
export function ordinaryGroupDropTarget(
  nodes: AppNode[],
  pointer: { x: number; y: number },
  draggedIds: Set<string>,
): string | null {
  let target: { id: string; area: number } | null = null;
  for (const group of nodes) {
    if (!isOrdinaryGroup(group) || group.parentId || draggedIds.has(group.id)) continue;
    const size = groupNodeSize(group);
    const inside = pointer.x >= group.position.x + 2 && pointer.x <= group.position.x + size.width - 2 &&
      pointer.y >= group.position.y + GROUP_HEAD && pointer.y <= group.position.y + size.height - 2;
    if (!inside) continue;
    const area = size.width * size.height;
    if (!target || area < target.area) target = { id: group.id, area };
  }
  return target?.id ?? null;
}
