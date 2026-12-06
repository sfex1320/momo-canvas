/**
 * T1 棱角风格纯模块：在描摹引擎输出（已净化）的 SVG 上做确定性几何后处理。
 * 只改 <path d> 的路径数据，不动填色、fill-rule、叠放与闭合拓扑；阈值单位是路径自身用户单位
 * （引擎输出的 viewBox 即原图像素）。任何解析或数值异常都保守保留原段。
 */

export type CornerStyle = "sharp" | "balanced" | "smooth";
export type CornerRefineOptions = {
  /** 转角夹角阈值：小于它视为需要硬折的真实转角，默认 135 */
  angleThresholdDeg?: number;
  /** 浅弧还原直线的弦高容差（像素），默认 0.35 */
  flatnessPx?: number;
  /** 圆角鼓包判定：短弧段长度上限（像素），默认 1.8 */
  shortArcPx?: number;
  /** 平滑模式：微短折线段长度上限（像素），默认 1.5 */
  smoothShortPx?: number;
  /** 平滑模式：替换曲线与原折线的最大允许偏差（像素），默认 0.6 */
  smoothTolerancePx?: number;
};
export type CornerRefineResult = { svg: string; straightenedSegments: number; sharpenedCorners: number; smoothedRuns: number };

type Pt = { x: number; y: number };
type Cmd = { code: string; rel: boolean; nums: number[]; start: number; end: number };
type Edge =
  | { kind: "line"; to: Pt }
  | { kind: "curve"; c1: Pt; c2: Pt; to: Pt }
  | { kind: "quad"; c: Pt; to: Pt }
  | { kind: "arc"; rx: number; ry: number; rotation: number; large: number; sweep: number; to: Pt };
type Sub = { start: Pt; edges: Edge[]; closed: boolean; weird: boolean; from: number; to: number };

const ARITY: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const NUMBER_RE = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const isSep = (ch: string) => ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f" || ch === ",";
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** 路径数据分词：字母命令 + 定长参数，隐式重复拆成独立命令并保留原文区间；任何不合语法处返回 null。 */
function tokenize(d: string): Cmd[] | null {
  const out: Cmd[] = [];
  const n = d.length;
  let i = 0;
  const skipSep = () => { while (i < n && isSep(d[i]!)) i++; };
  const number = (): number | undefined => {
    skipSep();
    NUMBER_RE.lastIndex = i;
    const match = NUMBER_RE.exec(d);
    if (!match) return undefined;
    const value = Number(match[0]);
    if (!Number.isFinite(value)) return undefined;
    i = NUMBER_RE.lastIndex;
    return value;
  };
  // 圆角标志只能是单个 0/1 字符，不能按普通数字读（"01" 是两个标志）。
  const flag = (): number | undefined => {
    skipSep();
    const ch = d[i];
    if (ch !== "0" && ch !== "1") return undefined;
    i++;
    return Number(ch);
  };
  while (i < n) {
    skipSep();
    if (i >= n) break;
    const letter = d[i]!;
    if (!/[A-Za-z]/.test(letter)) return null;
    const code = letter.toUpperCase();
    const arity = ARITY[code];
    if (arity === undefined) return null;
    const rel = letter !== code;
    const start = i++;
    if (code === "Z") { out.push({ code, rel, nums: [], start, end: i }); continue; }
    const arc = code === "A";
    const readArgs = (): number[] | undefined => {
      const nums: number[] = [];
      for (let k = 0; k < arity; k++) {
        const value = arc && (k === 3 || k === 4) ? flag() : number();
        if (value === undefined) return undefined;
        nums.push(value);
      }
      return nums;
    };
    const first = readArgs();
    if (!first) return null;
    out.push({ code, rel, nums: first, start, end: i });
    for (;;) {
      const head = i;
      skipSep();
      if (i >= n || !/[0-9+-.]/.test(d[i]!)) { i = head; break; }
      const again = readArgs();
      if (!again) return null;
      out.push({ code: code === "M" ? "L" : code, rel, nums: again, start: head, end: i });
    }
  }
  return out;
}

const reflect = (control: Pt, pivot: Pt): Pt => ({ x: 2 * pivot.x - control.x, y: 2 * pivot.y - control.y });

/** 把命令流转成绝对坐标的子路径（起点 + 边序列）。Z 之后继续画、首命令不是 M 等罕见写法标 weird，后续不改。 */
function buildSubpaths(cmds: Cmd[]): Sub[] {
  const subs: Sub[] = [];
  let cur: Pt = { x: 0, y: 0 };
  let sub: Sub | undefined;
  let prevC2: Pt | undefined;
  let prevQ: Pt | undefined;
  const open = (cmd: Cmd, start: Pt): Sub => {
    sub = { start, edges: [], closed: false, weird: false, from: cmd.start, to: cmd.end };
    subs.push(sub);
    prevC2 = prevQ = undefined;
    return sub;
  };
  // 首命令不是 M 的路径按规范不渲染：新建子路径并标 weird，整段保持原样。
  const begin = (cmd: Cmd): Sub => { if (sub) return sub; const created = open(cmd, cur); created.weird = true; return created; };
  const line = (s: Sub, to: Pt) => { s.edges.push({ kind: "line", to }); prevC2 = prevQ = undefined; cur = to; };
  for (const cmd of cmds) {
    const n = cmd.nums;
    const at = (x: number, y: number): Pt => (cmd.rel ? { x: cur.x + x, y: cur.y + y } : { x, y });
    switch (cmd.code) {
      case "M": cur = at(n[0]!, n[1]!); open(cmd, cur); break;
      case "Z": {
        const s = begin(cmd);
        if (s.closed) s.weird = true;
        s.closed = true;
        cur = s.start;
        prevC2 = prevQ = undefined;
        break;
      }
      case "L": line(begin(cmd), at(n[0]!, n[1]!)); break;
      case "H": line(begin(cmd), { x: cmd.rel ? cur.x + n[0]! : n[0]!, y: cur.y }); break;
      case "V": line(begin(cmd), { x: cur.x, y: cmd.rel ? cur.y + n[0]! : n[0]! }); break;
      case "C": {
        const s = begin(cmd), c1 = at(n[0]!, n[1]!), c2 = at(n[2]!, n[3]!), to = at(n[4]!, n[5]!);
        s.edges.push({ kind: "curve", c1, c2, to });
        prevC2 = c2; prevQ = undefined; cur = to;
        break;
      }
      case "S": {
        const s = begin(cmd), c2 = at(n[0]!, n[1]!), to = at(n[2]!, n[3]!);
        const c1 = prevC2 ? reflect(prevC2, cur) : cur;
        s.edges.push({ kind: "curve", c1, c2, to });
        prevC2 = c2; prevQ = undefined; cur = to;
        break;
      }
      case "Q": {
        const s = begin(cmd), c = at(n[0]!, n[1]!), to = at(n[2]!, n[3]!);
        s.edges.push({ kind: "quad", c, to });
        prevQ = c; prevC2 = undefined; cur = to;
        break;
      }
      case "T": {
        const s = begin(cmd), to = at(n[0]!, n[1]!);
        const c = prevQ ? reflect(prevQ, cur) : cur;
        s.edges.push({ kind: "quad", c, to });
        prevQ = c; cur = to;
        break;
      }
      case "A": {
        const s = begin(cmd), to = at(n[5]!, n[6]!);
        s.edges.push({ kind: "arc", rx: n[0]!, ry: n[1]!, rotation: n[2]!, large: n[3]!, sweep: n[4]!, to });
        prevC2 = prevQ = undefined; cur = to;
        break;
      }
    }
    if (sub) { sub.to = cmd.end; if (sub.closed && cmd.code !== "Z" && cmd.code !== "M") sub.weird = true; }
  }
  return subs;
}

const fmt = (value: number): string | null => {
  if (!Number.isFinite(value)) return null;
  return String(value);
};
function pushPt(parts: string[], pt: Pt): boolean {
  const x = fmt(pt.x), y = fmt(pt.y);
  if (x === null || y === null) return false;
  parts.push(x, y);
  return true;
}

/** 子路径序列化为绝对命令；出现非有限数返回 null（调用方保留原段）。 */
function serializeSub(start: Pt, edges: Edge[], closed: boolean): string | null {
  const parts: string[] = ["M"];
  if (!pushPt(parts, start)) return null;
  for (const edge of edges) {
    if (edge.kind === "line") parts.push("L");
    else if (edge.kind === "curve") parts.push("C");
    else if (edge.kind === "quad") parts.push("Q");
    else {
      parts.push("A");
      for (const value of [edge.rx, edge.ry, edge.rotation]) {
        const text = fmt(value);
        if (text === null) return null;
        parts.push(text);
      }
      parts.push(String(edge.large), String(edge.sweep));
    }
    if (edge.kind === "curve" && (!pushPt(parts, edge.c1) || !pushPt(parts, edge.c2))) return null;
    if (edge.kind === "quad" && !pushPt(parts, edge.c)) return null;
    if (!pushPt(parts, edge.to)) return null;
  }
  if (closed) parts.push("Z");
  return parts.join(" ");
}

/** 两控制点到弦的垂距都不超过容差、且垂足不越出弦段（外扩容差）时，浅弧可还原为精确直线。 */
function isFlat(from: Pt, edge: { c1: Pt; c2: Pt; to: Pt }, flatness: number): boolean {
  const dx = edge.to.x - from.x, dy = edge.to.y - from.y;
  const chord = Math.hypot(dx, dy);
  if (!Number.isFinite(chord) || chord < 1e-9) return false;
  const ux = dx / chord, uy = dy / chord;
  for (const control of [edge.c1, edge.c2]) {
    const along = (control.x - from.x) * ux + (control.y - from.y) * uy;
    const off = (control.x - from.x) * uy - (control.y - from.y) * ux;
    if (!(along >= 0 && along <= chord && Math.abs(off) <= flatness)) return false;
  }
  return true;
}

function cubicPoint(p0: Pt, c1: Pt, c2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return { x: a * p0.x + b * c1.x + c * c2.x + d * p3.x, y: a * p0.y + b * c1.y + c * c2.y + d * p3.y };
}
function cubicLength(from: Pt, edge: { c1: Pt; c2: Pt; to: Pt }): number {
  let previous = from, total = 0;
  for (let k = 1; k <= 16; k++) {
    const point = cubicPoint(from, edge.c1, edge.c2, edge.to, k / 16);
    total += dist(point, previous);
    previous = point;
  }
  return total;
}

/** 转角内角（度）：入边反向与出边的夹角，直线续接为 180、直角为 90；任一边退化返回 undefined。 */
function interiorDeg(a0: Pt, a1: Pt, b0: Pt, b1: Pt): number | undefined {
  const inLen = dist(a0, a1), outLen = dist(b0, b1);
  if (inLen < 1e-9 || outLen < 1e-9) return undefined;
  const ix = (a0.x - a1.x) / inLen, iy = (a0.y - a1.y) / inLen, ox = (b1.x - b0.x) / outLen, oy = (b1.y - b0.y) / outLen;
  return (Math.atan2(Math.abs(ix * oy - iy * ox), ix * ox + iy * oy) * 180) / Math.PI;
}

type Resolved = { flatness: number; angleDeg: number; shortArc: number; smoothShort: number; smoothTol: number };
function resolve(options: CornerRefineOptions): Resolved {
  const pick = (value: number | undefined, fallback: number, min: number, max: number) =>
    typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : fallback;
  return {
    flatness: pick(options.flatnessPx, 0.35, 0, 10),
    angleDeg: pick(options.angleThresholdDeg, 135, 1, 179),
    shortArc: pick(options.shortArcPx, 1.8, 0.05, 20),
    smoothShort: pick(options.smoothShortPx, 1.5, 0.1, 20),
    smoothTol: pick(options.smoothTolerancePx, 0.6, 0.01, 5),
  };
}

type SharpResult = { start: Pt; edges: Edge[]; straightened: number; sharpened: number };

/** 锐利棱角：浅弧还原直线，并把夹在两段直线之间的短圆角鼓包收束为两线的交点（真实硬折角）。 */
function sharpen(sub: Sub, opt: Resolved): SharpResult | undefined {
  const edges: Array<Edge | null> = sub.edges.slice();
  let straightened = 0, sharpened = 0;
  let start = sub.start;
  let from = start;
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i]!;
    if (edge.kind === "curve" && isFlat(from, edge, opt.flatness)) { edges[i] = { kind: "line", to: edge.to }; straightened++; }
    from = edge.to;
  }
  const ring = sub.closed;
  // 闭合子路径补一条虚拟闭合边，让起点处的转角也能按环处理；输出前再还原成 Z。
  if (ring && edges.length) {
    const last = edges[edges.length - 1]!.to;
    if (dist(last, start) > 1e-9) edges.push({ kind: "line", to: start });
  }
  const count = edges.length;
  if (count >= 3) {
    // 找到 index 之前（环上循环）最近一条仍然存在的边的起点，作为该边的出发点的来源。
    const fromOf = (index: number): Pt => {
      for (let step = 1; step <= count; step++) {
        const j = ring ? (index - step + count) % count : index - step;
        if (j < 0) break;
        const edge = edges[j];
        if (edge) return edge.to;
      }
      return start;
    };
    for (let i = 0; i < count; i++) {
      const edge = edges[i];
      if (!edge || edge.kind !== "curve") continue;
      const arcFrom = fromOf(i);
      const arcLen = cubicLength(arcFrom, edge);
      if (!(arcLen < opt.shortArc)) continue;
      const prevIndex = ring ? (i - 1 + count) % count : i - 1, nextIndex = ring ? (i + 1) % count : i + 1;
      if (!ring && (prevIndex < 0 || nextIndex >= count)) continue;
      const prev = edges[prevIndex];
      const next = edges[nextIndex];
      if (!prev || !next || prev.kind !== "line" || next.kind !== "line") continue;
      const prevFrom = fromOf(prevIndex);
      const angle = interiorDeg(prevFrom, prev.to, edge.to, next.to);
      if (angle === undefined || angle >= opt.angleDeg || angle < 2) continue;
      const d1x = prev.to.x - prevFrom.x, d1y = prev.to.y - prevFrom.y, d2x = next.to.x - edge.to.x, d2y = next.to.y - edge.to.y;
      const den = d1x * d2y - d1y * d2x;
      if (Math.abs(den) < 1e-12) continue;
      // 两段直线所在直线的交点 = 被圆角抹掉的真实顶点
      const t = ((edge.to.x - prevFrom.x) * d2y - (edge.to.y - prevFrom.y) * d2x) / den;
      const vertex = { x: prevFrom.x + t * d1x, y: prevFrom.y + t * d1y };
      if (!Number.isFinite(vertex.x) || !Number.isFinite(vertex.y)) continue;
      const inLen = Math.hypot(d1x, d1y), outLen = Math.hypot(d2x, d2y);
      const inX = d1x / inLen, inY = d1y / inLen, outX = d2x / outLen, outY = d2y / outLen;
      // 切点外扩量：正值表示真实顶点在切点之外（常规圆角），负值表示鼓包越过了顶点。
      const reach1 = (vertex.x - prev.to.x) * inX + (vertex.y - prev.to.y) * inY;
      const reach2 = (vertex.x - edge.to.x) * -outX + (vertex.y - edge.to.y) * -outY;
      const maxReach = 8 * arcLen + opt.flatness;
      if (!(reach1 >= -arcLen && reach2 >= -arcLen && reach1 <= maxReach && reach2 <= maxReach)) continue;
      // 顶点不能退到相邻直线段的起点之后，否则会折返出零宽尖刺。
      if (!((vertex.x - prevFrom.x) * inX + (vertex.y - prevFrom.y) * inY > 0 && (next.to.x - vertex.x) * outX + (next.to.y - vertex.y) * outY > 0)) continue;
      if (ring && (i === 0 || i === count - 1)) {
        // 环的 M 起点本身被收束：起点改到真实顶点，前一条边（含虚拟闭合边）落到顶点上，仍由 Z 闭合。
        edges[prevIndex] = { kind: "line", to: vertex };
        start = vertex;
      } else edges[prevIndex] = { kind: "line", to: vertex };
      edges[i] = null;
      sharpened++;
    }
  }
  const kept = edges.filter((edge): edge is Edge => edge !== null);
  if (ring && kept.length) {
    const last = kept[kept.length - 1]!;
    if (last.kind === "line" && dist(last.to, start) <= 1e-9) kept.pop();
  }
  // 至少保留原有的有向面积方向，避免把很薄的闭合透镜或孔洞压成一条线。
  if (ring && (straightened || sharpened)) {
    const before = outlineArea(sub.start, sub.edges);
    const after = outlineArea(start, kept);
    if (!Number.isFinite(before) || !Number.isFinite(after) ||
      (before !== 0 && Math.sign(before) !== Math.sign(after))) return undefined;
  }
  return { start, edges: kept, straightened, sharpened };
}

function outlineArea(start: Pt, edges: Edge[]): number {
  const points = sampleEdges(start, edges);
  let area = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!;
    area += (a.x - start.x) * (b.y - start.y) - (a.y - start.y) * (b.x - start.x);
  }
  return area;
}

function pointSegmentDistance(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq < 1e-18 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** 用两端切向（隔一点割线）构造三次贝塞尔，并双向核对它与原折线的最大偏差；超限返回 undefined。 */
function smoothCurve(points: Pt[], from: number, count: number, tolerance: number): Edge | undefined {
  const p0 = points[from]!, p3 = points[from + count]!;
  const chord = dist(p0, p3);
  if (chord < 1e-9) return undefined;
  const inLen = dist(p0, points[from + 2]!), outLen = dist(points[from + count - 2]!, p3);
  if (inLen < 1e-9 || outLen < 1e-9) return undefined;
  const edge: Extract<Edge, { kind: "curve" }> = {
    kind: "curve",
    c1: { x: p0.x + ((points[from + 2]!.x - p0.x) / inLen) * (chord / 3), y: p0.y + ((points[from + 2]!.y - p0.y) / inLen) * (chord / 3) },
    c2: { x: p3.x - ((p3.x - points[from + count - 2]!.x) / outLen) * (chord / 3), y: p3.y - ((p3.y - points[from + count - 2]!.y) / outLen) * (chord / 3) },
    to: p3,
  };
  const samples: Pt[] = [];
  for (let k = 0; k <= 32; k++) samples.push(cubicPoint(p0, edge.c1, edge.c2, p3, k / 32));
  for (const sample of samples) {
    let best = Infinity;
    for (let m = from; m < from + count; m++) best = Math.min(best, pointSegmentDistance(sample, points[m]!, points[m + 1]!));
    if (best > tolerance) return undefined;
  }
  for (let m = from; m <= from + count; m++) {
    let best = Infinity;
    for (let k = 0; k < 32; k++) best = Math.min(best, pointSegmentDistance(points[m]!, samples[k]!, samples[k + 1]!));
    if (best > tolerance) return undefined;
  }
  return edge;
}

/** 平滑圆润：把连续微短折线段替换为保端点切向的贝塞尔；内角小于 95° 的尖角处切开、不圆化。 */
function smooth(sub: Sub, opt: Resolved): { edges: Edge[]; smoothed: number } | undefined {
  const src = sub.edges;
  const points: Pt[] = [sub.start];
  for (const edge of src) points.push(edge.to);
  const out: Edge[] = [];
  let smoothed = 0;
  const flush = (from: number, to: number) => {
    const edge = to - from >= 3 ? smoothCurve(points, from, to - from, opt.smoothTol) : undefined;
    if (edge) { out.push(edge); smoothed++; }
    else for (let m = from; m < to; m++) out.push(src[m]!);
  };
  let i = 0;
  while (i < src.length) {
    const micro = (m: number) => src[m]!.kind === "line" && dist(points[m]!, points[m + 1]!) < opt.smoothShort;
    if (!micro(i)) { out.push(src[i]!); i++; continue; }
    let j = i + 1;
    while (j < src.length && micro(j)) j++;
    let segmentStart = i;
    for (let m = i + 1; m < j; m++) {
      if ((interiorDeg(points[m - 1]!, points[m]!, points[m]!, points[m + 1]!) ?? 180) < 95) { flush(segmentStart, m); segmentStart = m; }
    }
    flush(segmentStart, j);
    i = j;
  }
  return { edges: out, smoothed };
}

function refinePath(d: string, style: "sharp" | "smooth", opt: Resolved): { d: string; straightened: number; sharpened: number; smoothed: number } | undefined {
  const cmds = tokenize(d);
  if (!cmds) return undefined;
  let text = "", copied = 0, straightened = 0, sharpened = 0, smoothed = 0;
  const commandsByStart = new Map(cmds.map(cmd => [cmd.start, cmd]));
  let movedClose = false;
  for (const sub of buildSubpaths(cmds)) {
    const move = commandsByStart.get(sub.from);
    // 上一闭环的起点发生移动时，用绝对 M 保留相对子路径原来的起点，含隐式相对 l。
    const anchor = movedClose && move?.code === "M" && move.rel;
    movedClose = false;
    if (anchor) {
      const point: string[] = [];
      if (!pushPt(point, sub.start)) return undefined;
      const implicit = /^(?:[\s,]*)(?=[+\-.\d])/.exec(d.slice(move.end));
      text += d.slice(copied, sub.from) + "M " + point.join(" ") + (implicit ? " l " : " ");
      copied = move.end + (implicit?.[0].length ?? 0);
      continue;
    }
    if (sub.weird) continue;
    const result = style === "sharp" ? sharpen(sub, opt) : smooth(sub, opt);
    if (!result) continue;
    const sharp = "straightened" in result;
    const changed = sharp ? result.straightened + result.sharpened : result.smoothed;
    if (!changed) continue;
    // 改动过的子路径用绝对命令重写，未改动的子路径逐字保留原文。
    const serialized = serializeSub(sharp ? result.start : sub.start, result.edges, sub.closed);
    if (serialized === null) continue;
    text += d.slice(copied, sub.from) + serialized;
    copied = sub.to;
    if (sharp) {
      movedClose = sub.closed && dist(sub.start, result.start) > 0;
      straightened += result.straightened;
      sharpened += result.sharpened;
    } else smoothed += result.smoothed;
  }
  return copied ? { d: text + d.slice(copied), straightened, sharpened, smoothed } : undefined;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };
function decodeEntities(value: string): string {
  return /&/.test(value) ? value.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (ENTITIES[body]) return ENTITIES[body]!;
    const code = /^#x/i.test(body) ? parseInt(body.slice(2), 16) : /^#\d+$/.test(body) ? parseInt(body.slice(1), 10) : NaN;
    if (!Number.isFinite(code) || code < 32 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return whole;
    return String.fromCodePoint(code);
  }) : value;
}

/** 在起始标签内找到属性 d 的原文区间（已跳过引号内的 > 与 /），同时返回标签结束位置。 */
function findAttrD(svg: string, from: number): { start: number; end: number; tagEnd: number } | undefined {
  const n = svg.length;
  let span: { start: number; end: number } | undefined;
  let p = from;
  for (;;) {
    while (p < n && /\s/.test(svg[p]!)) p++;
    if (p >= n) return undefined;
    if (svg[p] === ">") return span ? { ...span, tagEnd: p + 1 } : undefined;
    if (svg[p] === "/") { p++; continue; }
    const nameStart = p;
    while (p < n && /[^\s=/>]/.test(svg[p]!)) p++;
    const name = svg.slice(nameStart, p);
    while (p < n && /\s/.test(svg[p]!)) p++;
    if (svg[p] !== "=") continue;
    p++;
    while (p < n && /\s/.test(svg[p]!)) p++;
    const quote = svg[p];
    if (quote === "\"" || quote === "'") {
      const start = ++p;
      const end = svg.indexOf(quote, p);
      if (end < 0) return undefined;
      p = end + 1;
      if (name === "d") span = { start, end };
    } else {
      const start = p;
      while (p < n && /[^\s>]/.test(svg[p]!)) p++;
      if (name === "d") span = { start, end: p };
    }
  }
}

/** 只替换 <path d="..."> 的属性值，其余字节（声明、注释、属性顺序、引号风格）原样保留。 */
function rewritePathD(svg: string, rewrite: (d: string) => string | undefined): string {
  let out = "", copied = 0, i = 0;
  const n = svg.length;
  while (i < n) {
    const lt = svg.indexOf("<", i);
    if (lt < 0) break;
    if (svg.startsWith("<!--", lt)) { const end = svg.indexOf("-->", lt + 4); i = end < 0 ? n : end + 3; continue; }
    if (svg.startsWith("<![CDATA[", lt)) { const end = svg.indexOf("]]>", lt + 9); i = end < 0 ? n : end + 3; continue; }
    if (svg.startsWith("<?", lt)) { const end = svg.indexOf("?>", lt + 2); i = end < 0 ? n : end + 2; continue; }
    if (svg.startsWith("<!", lt)) { const end = svg.indexOf(">", lt + 2); i = end < 0 ? n : end + 1; continue; }
    let p = lt + 1;
    const closing = svg[p] === "/";
    if (closing) p++;
    const nameStart = p;
    while (p < n && /[^\s/>]/.test(svg[p]!)) p++;
    const name = svg.slice(nameStart, p);
    if (closing || name !== "path") { i = p; continue; }
    const span = findAttrD(svg, p);
    if (!span) { i = p; continue; }
    const decoded = decodeEntities(svg.slice(span.start, span.end));
    const next = rewrite(decoded);
    // 新路径数据只含数字、命令字母与空格，在任意引号下都无需转义。
    if (next !== undefined && next !== decoded) { out += svg.slice(copied, span.start) + next; copied = span.end; }
    i = span.tagEnd;
  }
  return copied ? out + svg.slice(copied) : svg;
}

/** 按棱角风格处理 SVG：balanced 原样返回；sharp 还原浅弧并收束圆角鼓包；smooth 平滑微短折线段。 */
export function refineSvgCorners(svg: string, style: CornerStyle, options: CornerRefineOptions = {}): CornerRefineResult {
  if (style === "balanced") return { svg, straightenedSegments: 0, sharpenedCorners: 0, smoothedRuns: 0 };
  const opt = resolve(options);
  let straightened = 0, sharpened = 0, smoothed = 0;
  const out = rewritePathD(svg, d => {
    const result = refinePath(d, style, opt);
    if (!result) return undefined;
    straightened += result.straightened;
    sharpened += result.sharpened;
    smoothed += result.smoothed;
    return result.d;
  });
  return { svg: out, straightenedSegments: straightened, sharpenedCorners: sharpened, smoothedRuns: smoothed };
}

/** 路径轮廓采样（供包围盒、面积与孔洞统计复用）：每个子路径一组点，曲线按 12 段、圆弧按 8 段离散；无法解析返回空数组。 */
export function samplePathOutline(d: string): Pt[][] {
  return samplePathSubpaths(d).map(sub => sub.points);
}

/** 同 samplePathOutline，并标明每个子路径是否显式闭合（Z）：开放折线是线状描边，不应按填充面积判断退化。 */
export function samplePathSubpaths(d: string): Array<{ points: Pt[]; closed: boolean }> {
  const cmds = tokenize(d);
  if (!cmds) return [];
  return buildSubpaths(cmds).filter(sub => !sub.weird).map(sub => ({ points: sampleEdges(sub.start, sub.edges), closed: sub.closed }));
}

function sampleEdges(start: Pt, edges: Edge[]): Pt[] {
    const points: Pt[] = [start];
    let from = start;
    for (const edge of edges) {
      if (edge.kind === "curve") for (let k = 1; k < 12; k++) points.push(cubicPoint(from, edge.c1, edge.c2, edge.to, k / 12));
      else if (edge.kind === "quad") {
        // 二次贝塞尔升阶为等价三次后采样
        const c1 = { x: from.x + (2 / 3) * (edge.c.x - from.x), y: from.y + (2 / 3) * (edge.c.y - from.y) };
        const c2 = { x: edge.to.x + (2 / 3) * (edge.c.x - edge.to.x), y: edge.to.y + (2 / 3) * (edge.c.y - edge.to.y) };
        for (let k = 1; k < 12; k++) points.push(cubicPoint(from, c1, c2, edge.to, k / 12));
      } else if (edge.kind === "arc") points.push(...arcPoints(from, edge));
      points.push(edge.to);
      from = edge.to;
    }
    return points;
}

/** 端点参数化的 SVG 圆弧转中心参数并离散（按 SVG 规范 F.6.5）；退化弧只返回终点。 */
function arcPoints(from: Pt, edge: Extract<Edge, { kind: "arc" }>): Pt[] {
  let rx = Math.abs(edge.rx), ry = Math.abs(edge.ry);
  if (rx < 1e-9 || ry < 1e-9 || dist(from, edge.to) < 1e-12) return [];
  const phi = (edge.rotation * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (from.x - edge.to.x) / 2, dy = (from.y - edge.to.y) / 2;
  const x1 = cos * dx + sin * dy, y1 = -sin * dx + cos * dy;
  const scale = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (scale > 1) { const factor = Math.sqrt(scale); rx *= factor; ry *= factor; }
  const numerator = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const coefficient = (edge.large === edge.sweep ? -1 : 1) * Math.sqrt(Math.max(0, numerator / (rx * rx * y1 * y1 + ry * ry * x1 * x1)));
  const cxp = coefficient * ((rx * y1) / ry), cyp = coefficient * ((-ry * x1) / rx);
  const cx = cos * cxp - sin * cyp + (from.x + edge.to.x) / 2, cy = sin * cxp + cos * cyp + (from.y + edge.to.y) / 2;
  const angleBetween = (ux: number, uy: number, vx: number, vy: number) => {
    const value = Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy))))) || 0;
    return ux * vy - uy * vx < 0 ? -value : value;
  };
  const ux = (x1 - cxp) / rx, uy = (y1 - cyp) / ry, vx = (-x1 - cxp) / rx, vy = (-y1 - cyp) / ry;
  let delta = angleBetween(ux, uy, vx, vy);
  if (!edge.sweep && delta > 0) delta -= 2 * Math.PI;
  else if (edge.sweep && delta < 0) delta += 2 * Math.PI;
  const theta = angleBetween(1, 0, ux, uy);
  const points: Pt[] = [];
  for (let k = 1; k < 8; k++) {
    const t = theta + (delta * k) / 8;
    points.push({ x: cx + rx * cos * Math.cos(t) - ry * sin * Math.sin(t), y: cy + rx * sin * Math.cos(t) + ry * cos * Math.sin(t) });
  }
  return points;
}
