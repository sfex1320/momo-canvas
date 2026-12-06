import { nodePlacementRects } from "./nodePlacement";
import type { Connection, Edge } from "@xyflow/react";
import type { AppNode } from "./types";

export type ConnectionDirection = "source" | "target";
export type SelectionConnectionResult = { connected: number; skipped: number; reasons: string[] };
export type SelectionConnectionPlan = SelectionConnectionResult & { connections: Connection[]; ids: string[] };

/** 组出口聚合成员；空组和仅含无输出节点的组不能冒充可输出内容。 */
export function hasSelectionOutput(node: AppNode, nodes: readonly AppNode[], output: (node: AppNode) => boolean, seen = new Set<string>()): boolean {
  if (seen.has(node.id)) return false;
  if (node.type !== "group") return output(node);
  const path = new Set(seen).add(node.id);
  return nodes.some(child => child.parentId === node.id && hasSelectionOutput(child, nodes, output, path));
}

/** 与 collectUpstream 的组成员口径一致：先上后下，同排先左后右；用绝对位置兼容组成员。 */
export function selectionConnectionIds(nodes: readonly AppNode[], originId: string, _direction: ConnectionDirection,
  selectedIds?: readonly string[]): string[] {
  const selected = new Set(selectedIds ?? nodes.filter(n => n.selected).map(n => n.id));
  const ids = selected.has(originId) && selected.size >= 2 ? selected : new Set([originId]);
  const rects = new Map(nodePlacementRects(nodes).map(n => [n.id, n]));
  return nodes.filter(n => ids.has(n.id)).sort((a, b) => {
    const pa = rects.get(a.id)!, pb = rects.get(b.id)!;
    return pa.y - pb.y || pa.x - pb.x || a.id.localeCompare(b.id);
  }).map(n => n.id);
}

/** 只规划，不写 store；所有候选按顺序通过同一逐边校验，前一条新增边参与后续成环检查。 */
export function planSelectionConnections({ nodes, edges, conn, originId, direction, selectedIds, output, input, wouldCycle }: {
  nodes: readonly AppNode[]; edges: readonly Edge[]; conn: Connection; originId: string; direction: ConnectionDirection;
  selectedIds?: readonly string[]; output: (node: AppNode) => boolean; input: (node: AppNode) => boolean;
  wouldCycle: (edges: Edge[], source: string, target: string, nodes?: AppNode[]) => boolean;
}): SelectionConnectionPlan {
  const ids = selectionConnectionIds(nodes, originId, direction, selectedIds);
  const byId = new Map(nodes.map(n => [n.id, n]));
  const pending = [...edges], connections: Connection[] = [], reasons = new Set<string>();
  let skipped = 0;
  for (const id of ids) {
    const source = direction === "source" ? id : conn.source;
    const target = direction === "target" ? id : conn.target;
    const up = byId.get(source), down = byId.get(target);
    const reason = !up || !down ? "节点已不存在"
      : source === target ? "不能连接自身"
      : !output(up) ? "没有输出口"
      : !input(down) ? "没有输入口"
      : pending.some(e => e.source === source && e.target === target) ? "已有连线"
      : wouldCycle(pending, source, target, [...nodes]) ? "会形成循环" : null;
    if (reason) { skipped++; reasons.add(reason); continue; }
    const next: Connection = {
      source, target,
      sourceHandle: direction === "source" && id !== originId ? "out" : conn.sourceHandle ?? "out",
      targetHandle: direction === "target" && id !== originId ? "in" : conn.targetHandle ?? "in",
    };
    connections.push(next);
    pending.push({ ...next, id: `preview_${connections.length}` });
  }
  return { connections, ids, connected: connections.length, skipped, reasons: [...reasons] };
}
