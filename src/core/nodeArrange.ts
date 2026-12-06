import { nodePlacementRects, NODE_PLACEMENT_GAP, type PlacementRect } from "./nodePlacement";
import type { AppNode } from "./types";

export type ArrangeMode = "smart" | "left" | "right" | "top" | "bottom" | "centerX" | "centerY" | "distributeX" | "distributeY";
export type ArrangeDirection = "row" | "column";
type Point = { x: number; y: number };
type ArrangeNode = Pick<AppNode, "id" | "type" | "position" | "data"> & Partial<Pick<AppNode, "parentId" | "measured" | "width" | "height" | "style">>;
type ArrangeEdge = { source: string; target: string };
export type ArrangeContext = { neighbors?: readonly PlacementRect[]; neighborEdges?: readonly ArrangeEdge[]; direction?: ArrangeDirection; span?: number };
export type ArrangeResult = { positions: Record<string, Point>; direction: ArrangeDirection; gap: number; rows: number; columns: number; message: string };

const gap = NODE_PLACEMENT_GAP, snap = 6; // 与 boardStore 拖动吸附的 flow 像素口径相同。
const data = (node: ArrangeNode) => node.data as Record<string, unknown>;
const inputKinds = new Set(["prompt", "combine", "stylePreset", "image", "video", "audio", "note", "charCard"]);
const resultKinds = new Set(["enhanceLocal", "vectorize", "storyboard", "ecomImage", "director", "group"]);
const role = (node: ArrangeNode) => inputKinds.has(node.type) ? 0 : resultKinds.has(node.type) ? 2 : 1;
const median = (values: number[]) => { const v = [...values].sort((a, b) => a - b), m = v.length >> 1; return v.length ? (v[m] + v[(v.length - 1) >> 1]) / 2 : 0; };
const bounds = (rects: readonly PlacementRect[]) => ({ x: Math.min(...rects.map(r => r.x)), y: Math.min(...rects.map(r => r.y)),
  right: Math.max(...rects.map(r => r.x + r.width)), bottom: Math.max(...rects.map(r => r.y + r.height)) });

/** 选中组视作一个整体；有选中祖先的成员和分镜贴片不独立移动。 */
export function movableSelection<T extends ArrangeNode>(nodes: readonly T[], selectedIds: readonly string[]): T[] {
  const ids = new Set(selectedIds), byId = new Map(nodes.map(n => [n.id, n]));
  return nodes.filter(node => {
    if (!ids.has(node.id) || data(node).storyTile || data(node).positionLocked) return false;
    const seen = new Set([node.id]);
    let parentId = node.parentId;
    while (parentId && !seen.has(parentId)) {
      seen.add(parentId);
      const parent = byId.get(parentId);
      if (ids.has(parentId) || parent && (data(parent).positionLocked || data(parent).frameless || Array.isArray(data(parent).storyOrder))) return false;
      parentId = parent?.parentId;
    }
    return true;
  });
}

type Line = { rects: PlacementRect[]; center: boolean; value: number; gaps: number[] };
/** 同一条顶边/左边或中线聚类；只统计互不重叠的相邻节点，不把单点当作行列证据。 */
function lines(rects: readonly PlacementRect[], direction: ArrangeDirection, tolerance = snap): Line[] {
  const axis = direction === "row" ? "y" : "x", size = direction === "row" ? "height" : "width";
  const along = direction === "row" ? "x" : "y", length = direction === "row" ? "width" : "height";
  const group = (center: boolean) => {
    const result: Line[] = [];
    for (const r of [...rects].sort((a, b) => a[axis] - b[axis] || a[along] - b[along])) {
      const value = r[axis] + (center ? r[size] / 2 : 0);
      let line = result.find(l => Math.abs(l.value - value) <= tolerance);
      if (!line) { line = { rects: [], center, value, gaps: [] }; result.push(line); }
      line.rects.push(r);
    }
    for (const line of result) {
      line.rects.sort((a, b) => a[along] - b[along] || a.id.localeCompare(b.id));
      line.gaps = line.rects.slice(1).map((r, i) => r[along] - line.rects[i][along] - line.rects[i][length]).filter(v => v > 0);
    }
    return result;
  };
  const start = group(false), center = group(true);
  const score = (list: Line[]) => list.reduce((sum, l) => sum + l.gaps.length, 0);
  return score(center) > score(start) ? center : start;
}

/** 无 DOM/store 依赖：读现场后给出布局与可显示的说明，输入不会被改动。 */
export function planNodeArrangement(nodes: readonly ArrangeNode[], edges: readonly ArrangeEdge[], selectedIds: readonly string[], context: ArrangeContext = {}): ArrangeResult {
  const selected = movableSelection(nodes, selectedIds), positions: Record<string, Point> = {};
  if (selected.length < 2) return { positions, direction: "row", gap, rows: 0, columns: 0, message: "" };
  const rects = nodePlacementRects(nodes), byRect = new Map(rects.map(r => [r.id, r]));
  const byNode = new Map(nodes.map(n => [n.id, n])), moving = new Set(selected.map(n => n.id)), ancestors = new Set<string>();
  const owner = (id: string, ids: Set<string>): string | undefined => {
    const seen = new Set<string>();
    while (id && !seen.has(id)) { if (ids.has(id)) return id; seen.add(id); id = byNode.get(id)?.parentId ?? ""; }
  };
  for (const node of selected) {
    let p = node.parentId;
    while (p && !ancestors.has(p)) { ancestors.add(p); p = byNode.get(p)?.parentId; }
  }
  const obstacleIds = new Set(rects.filter(r => !ancestors.has(r.id) && !owner(r.id, moving)).map(r => r.id));
  const obstacles = rects.filter(r => obstacleIds.has(r.id) && !owner(byNode.get(r.id)?.parentId ?? "", obstacleIds));
  // 调用方可以只传附近矩形；碰撞检查仍使用全画布，以免长行跨出邻域后压住远处节点。
  for (const r of context.neighbors ?? []) if (!byNode.has(r.id) && !moving.has(r.id)) obstacles.push(r);
  const area = bounds(selected.map(n => byRect.get(n.id)!)), radius = gap * 12;
  const neighborIds = new Set(obstacles.map(r => r.id));
  const neighbors = (context.neighbors ?? obstacles).filter(r => neighborIds.has(r.id) &&
    r.x <= area.right + radius && r.x + r.width >= area.x - radius && r.y <= area.bottom + radius && r.y + r.height >= area.y - radius);
  const distance = (r: PlacementRect) => Math.hypot(Math.max(0, r.x - area.right, area.x - r.x - r.width), Math.max(0, r.y - area.bottom, area.y - r.y - r.height));
  const nearby = { row: lines(neighbors, "row"), column: lines(neighbors, "column") };
  const localEdges: ArrangeEdge[] = [], edgeKeys = new Set<string>();
  for (const edge of edges) {
    const source = owner(edge.source, moving), target = owner(edge.target, moving), key = source + "\0" + target;
    if (source && target && source !== target && !edgeKeys.has(key)) { edgeKeys.add(key); localEdges.push({ source, target }); }
  }
  const selectedRects = selected.map(n => byRect.get(n.id)!);
  const sx = (Math.max(...selectedRects.map(r => r.x + r.width / 2)) - Math.min(...selectedRects.map(r => r.x + r.width / 2))) / median(selectedRects.map(r => r.width));
  const sy = (Math.max(...selectedRects.map(r => r.y + r.height / 2)) - Math.min(...selectedRects.map(r => r.y + r.height / 2))) / median(selectedRects.map(r => r.height));
  let direction = context.direction;
  if (!direction && localEdges.length) {
    let vertical = 0, horizontal = 0;
    const ids = new Set(neighbors.map(r => r.id)), nr = new Map(neighbors.map(r => [r.id, r])), seen = new Set<string>();
    for (const e of context.neighborEdges ?? edges) {
      const source = owner(e.source, ids), target = owner(e.target, ids), key = source + "\0" + target;
      if (!source || !target || source === target || seen.has(key)) continue;
      seen.add(key); const a = nr.get(source)!, b = nr.get(target)!;
      const dx = b.x + b.width / 2 - a.x - a.width / 2, dy = b.y + b.height / 2 - a.y - a.height / 2;
      if (dy > Math.abs(dx) * 1.25) vertical++;
      if (dx > Math.abs(dy) * 1.25) horizontal++;
    }
    direction = vertical > 0 && vertical >= 2 * horizontal && vertical * 3 >= seen.size * 2 ? "column" : "row";
  }
  if (!direction) direction = sx >= .75 && sx >= sy * 1.5 ? "row" : sy >= .75 && sy >= sx * 1.5 ? "column" : undefined;
  if (!direction) {
    const nearest = Math.min(...[...nearby.row, ...nearby.column].filter(l => l.gaps.length).flatMap(l => l.rects.map(distance)));
    const score = (axis: ArrangeDirection) => {
      const groups = nearby[axis].filter(l => l.gaps.length);
      return { count: groups.filter(l => l.rects.some(r => distance(r) <= nearest + gap * 2)).reduce((s, l) => s + l.gaps.length, 0),
        nearest: Math.min(...groups.flatMap(l => l.rects.map(distance))) };
    };
    const row = score("row"), column = score("column");
    if (row.count !== column.count) direction = row.count > column.count ? "row" : "column";
    else if (row.count && row.nearest !== column.nearest) direction = row.nearest < column.nearest ? "row" : "column";
  }
  const spacing = (axis: ArrangeDirection) => {
    const samples = nearby[axis].flatMap(l => l.gaps), value = median(samples);
    const stable = value >= gap / 2 && value <= gap * 3 && median(samples.map(v => Math.abs(v - value))) <= Math.max(8, value / 4);
    return Math.max(localEdges.length ? gap : gap / 2, stable ? Math.round(value) : gap);
  };
  const compare = (axis: ArrangeDirection) => (a: ArrangeNode, b: ArrangeNode) => {
    const ar = byRect.get(a.id)!, br = byRect.get(b.id)!;
    return (axis === "row" ? ar.x - br.x || ar.y - br.y : ar.y - br.y || ar.x - br.x) || a.id.localeCompare(b.id);
  };
  const originalLines = (list: ArrangeNode[], axis: ArrangeDirection) => lines(list.map(n => byRect.get(n.id)!), axis,
    median(list.map(n => { const r = byRect.get(n.id)!; return axis === "row" ? r.height : r.width; })) / 2);
  const make = (axis: ArrangeDirection, functional = false) => {
    const horizontal = axis === "row", main = horizontal ? "x" : "y", cross = horizontal ? "y" : "x";
    const length = horizontal ? "width" : "height", thickness = horizontal ? "height" : "width", g = spacing(axis);
    const p: Record<string, Point> = {}, layers: ArrangeNode[][] = [];
    let columns = 0, rows = 0;
    const grid = (list: ArrangeNode[], at: Point, count: number) => {
      // 换向时按上一次主轴读取成员，再沿新主轴放置，避免新网格把换向抵消。
      const readAxis = context.span ? horizontal ? "column" : "row" : axis;
      const ordered = count < list.length
        ? originalLines(list, readAxis).flatMap(l => l.rects.map(r => byNode.get(r.id)!)) : [...list].sort(compare(axis));
      const sizes = Array.from({ length: count }, (_, i) => Math.max(0, ...ordered.filter((_, j) => j % count === i).map(n => byRect.get(n.id)![length])));
      let cursor = at[cross], usedMain = 0;
      for (let i = 0; i < ordered.length; i += count) {
        const strip = ordered.slice(i, i + count); let along = at[main];
        for (const [j, n] of strip.entries()) { p[n.id] = { ...at, [main]: along, [cross]: cursor }; along += sizes[j] + g; }
        cursor += Math.max(...strip.map(n => byRect.get(n.id)![thickness])) + g; usedMain = Math.max(usedMain, along - at[main] - g);
      }
      return { length: usedMain, thickness: cursor - at[cross] - g, strips: Math.ceil(list.length / count), count: Math.min(count, list.length) };
    };
    if (localEdges.length) {
      const incoming = new Map(selected.map(n => [n.id, localEdges.filter(e => e.target === n.id).length]));
      const level = new Map(selected.map(n => [n.id, 0])), queue = selected.filter(n => !incoming.get(n.id)).sort(compare(axis));
      const visited = new Set<string>();
      for (const n of queue) {
        visited.add(n.id);
        for (const e of localEdges.filter(e => e.source === n.id)) {
          level.set(e.target, Math.max(level.get(e.target)!, level.get(n.id)! + 1)); incoming.set(e.target, incoming.get(e.target)! - 1);
          if (!incoming.get(e.target)) queue.push(byNode.get(e.target)!);
        }
      }
      for (const n of selected) (layers[visited.has(n.id) ? level.get(n.id)! : 0] ??= []).push(n);
    } else if (functional && (selected.length > 2 || new Set(selected.map(role)).size > 1)) {
      for (let i = 0; i < 3; i++) { const list = selected.filter(n => role(n) === i); if (list.length) layers.push(list); }
    }
    if (layers.length) {
      let cursor = area[main];
      for (const layer of layers.filter(Boolean)) {
        const groups = originalLines(layer, "row");
        const count = !localEdges.length && layer.some(n => ["image", "video", "imageGen"].includes(n.type)) ? Math.min(4, Math.max(...groups.map(l => l.rects.length)))
          : !localEdges.length && layer.length > 4 ? Math.min(4, Math.ceil(layer.length / 4)) : 1;
        const extent = grid([...layer].sort(compare(horizontal ? "column" : "row")), { x: area.x, y: area.y, [main]: cursor }, count);
        // 数据流各层沿主轴，层内沿副轴，不改变上下游关系。
        if (localEdges.length && horizontal) {
          let y = area.y;
          for (const n of [...layer].sort(compare("column"))) { p[n.id] = { x: cursor, y }; y += byRect.get(n.id)!.height + g; }
          cursor += Math.max(...layer.map(n => byRect.get(n.id)!.width)) + g;
          columns++; rows = Math.max(rows, layer.length);
        } else if (localEdges.length) {
          let x = area.x;
          for (const n of [...layer].sort(compare("row"))) { p[n.id] = { x, y: cursor }; x += byRect.get(n.id)!.width + g; }
          cursor += Math.max(...layer.map(n => byRect.get(n.id)!.height)) + g;
          rows++; columns = Math.max(columns, layer.length);
        } else { cursor += extent.length + g; columns += extent.count; rows = Math.max(rows, extent.strips); }
      }
    } else {
      const current = Math.max(...originalLines(selected, axis).map(l => l.rects.length));
      const neighbor = Math.max(0, ...nearby[axis].filter(l => l.gaps.length).map(l => l.rects.length));
      const span = context.span && Number.isFinite(context.span) ? Math.floor(context.span) : undefined;
      const count = selected.length <= 4 ? selected.length : Math.min(4, Math.max(2, span ?? (current > 1 && current < selected.length ? current : neighbor || 4)));
      const extent = grid(selected, { x: area.x, y: area.y }, count);
      columns = horizontal ? extent.count : extent.strips; rows = horizontal ? extent.strips : extent.count;
    }
    const clear = (dx = 0, dy = 0) => !selectedRects.some(r => obstacles.some(o => p[r.id].x + dx < o.x + o.width + g && p[r.id].x + dx + r.width + g > o.x && p[r.id].y + dy < o.y + o.height + g && p[r.id].y + dy + r.height + g > o.y));
    let alignment = "", snapped = false;
    if ((horizontal ? rows : columns) === 1) {
      const maxSize = Math.max(...selectedRects.map(r => r[thickness]));
      const candidates = neighbors.flatMap(r => [false, true].map(center => ({ r, center,
        value: r[cross] + (center ? r[thickness] / 2 : 0), delta: r[cross] + (center ? (r[thickness] - maxSize) / 2 : 0) - area[cross] })))
        .filter(c => Math.abs(c.delta) <= snap).sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta) || distance(a.r) - distance(b.r) || Number(a.center) - Number(b.center));
      const align = (candidate?: typeof candidates[number]) => {
        const center = candidate?.center ?? !!localEdges.length;
        for (const n of selected) p[n.id][cross] = candidate ? candidate.value - (center ? byRect.get(n.id)![thickness] / 2 : 0)
          : area[cross] + (center ? (maxSize - byRect.get(n.id)![thickness]) / 2 : 0);
      };
      const best = candidates.find(candidate => { align(candidate); return clear(); }) ?? candidates[0];
      align(best);
      if (best) {
        snapped = true;
        const side = horizontal ? best.r.x < area.x ? "左侧" : "右侧" : best.r.y < area.y ? "上方" : "下方";
        alignment = ` · 与${side}节点${best.center ? "中线" : horizontal ? "顶边" : "左边"}对齐`;
      }
    }
    return { p, g, rows, columns, alignment, snapped, clear };
  };
  let functional = false;
  if (!direction) {
    const row = make("row"), column = make("column");
    if (row.clear() !== column.clear()) direction = row.clear() ? "row" : "column";
    else { direction = "row"; functional = true; }
  }
  const layout = make(direction, functional);
  if (!layout.clear()) {
    const areaNow = bounds(selectedRects.map(r => ({ ...r, ...layout.p[r.id] })));
    const xs = [...new Set([0, ...obstacles.map(r => Math.max(0, r.x + r.width + layout.g - areaNow.x))])].sort((a, b) => a - b);
    const ys = [...new Set([0, ...obstacles.map(r => Math.max(0, r.y + r.height + layout.g - areaNow.y))])].sort((a, b) => a - b);
    let best = layout.snapped && direction === "column" ? { x: 0, y: ys[ys.length - 1] } : { x: xs[xs.length - 1], y: 0 };
    let cost = best.x * best.x + best.y * best.y;
    // 吸到外部对齐线后只沿该线移动；无吸附时取右/下最近空位，选区内部关系保持不变。
    for (const x of layout.snapped && direction === "column" ? [0] : xs) {
      if (x * x > cost) break;
      for (const y of layout.snapped && direction === "row" ? [0] : ys) {
        const distance = x * x + y * y;
        if (distance >= cost) break;
        if (layout.clear(x, y)) { best = { x, y }; cost = distance; }
      }
    }
    for (const p of Object.values(layout.p)) { p.x += best.x; p.y += best.y; }
  }
  for (const node of selected) {
    const absolute = byRect.get(node.id)!;
    positions[node.id] = { x: layout.p[node.id].x - absolute.x + node.position.x, y: layout.p[node.id].y - absolute.y + node.position.y };
  }
  const shape = layout.rows === 1 ? "一行" : layout.columns === 1 ? "一列" : `${layout.rows} 行 × ${layout.columns} 列`;
  const actualDirection = !localEdges.length && layout.columns === 1 ? "column" : direction;
  return { positions, direction: actualDirection, gap: layout.g, rows: layout.rows, columns: layout.columns, message: `已排成${shape} · 间距 ${layout.g}${layout.alignment}` };
}

/** 普通对齐/分布保留原口径；智能排列另外返回可供入口显示的说明。 */
export function arrangeNodes(nodes: readonly ArrangeNode[], edges: readonly ArrangeEdge[], selectedIds: readonly string[], mode: ArrangeMode = "smart", context: ArrangeContext = {}): Record<string, Point> {
  if (mode === "smart") return planNodeArrangement(nodes, edges, selectedIds, context).positions;
  const selected = movableSelection(nodes, selectedIds);
  if (selected.length < 2) return {};
  const rectById = new Map(nodePlacementRects(nodes).map(r => [r.id, r]));
  const order = (a: ArrangeNode, b: ArrangeNode) => { const ar = rectById.get(a.id)!, br = rectById.get(b.id)!; return ar.y - br.y || ar.x - br.x || a.id.localeCompare(b.id); };
  selected.sort(order);
  const minX = Math.min(...selected.map(n => rectById.get(n.id)!.x)), minY = Math.min(...selected.map(n => rectById.get(n.id)!.y));
  const maxX = Math.max(...selected.map(n => { const r = rectById.get(n.id)!; return r.x + r.width; }));
  const maxY = Math.max(...selected.map(n => { const r = rectById.get(n.id)!; return r.y + r.height; }));
  const positions: Record<string, Point> = {};
  for (const node of selected) {
    const r = rectById.get(node.id)!;
    positions[node.id] = { x: mode === "left" ? minX : mode === "right" ? maxX - r.width : mode === "centerX" ? (minX + maxX - r.width) / 2 : r.x,
      y: mode === "top" ? minY : mode === "bottom" ? maxY - r.height : mode === "centerY" ? (minY + maxY - r.height) / 2 : r.y };
  }
  if (mode === "distributeX" || mode === "distributeY") {
    const axis = mode === "distributeX" ? "x" : "y", dimension = axis === "x" ? "width" : "height";
    const ordered = [...selected].sort((a, b) => rectById.get(a.id)![axis] - rectById.get(b.id)![axis] || order(a, b));
    const total = selected.reduce((sum, n) => sum + rectById.get(n.id)![dimension], 0), extent = axis === "x" ? maxX - minX : maxY - minY;
    const spacing = Math.max(gap, (extent - total) / (selected.length - 1)); let cursor = axis === "x" ? minX : minY;
    for (const node of ordered) { positions[node.id][axis] = cursor; cursor += rectById.get(node.id)![dimension] + spacing; }
  }
  for (const node of selected) { const absolute = rectById.get(node.id)!; positions[node.id].x -= absolute.x - node.position.x; positions[node.id].y -= absolute.y - node.position.y; }
  return positions;
}
