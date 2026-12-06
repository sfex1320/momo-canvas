/**
 * T3 纯模块：按颜色操作、按制作件分组、0 像素差异分组序列化、局部框选重描回贴。
 * 全部函数不修改入参，只返回新字符串/新数组；不依赖 store 与宿主，可在 Worker 与测试里直接调用。
 * 包围盒按几何采样加 transform 累乘估算（文字为字号估算），阈值单位是 viewBox 用户单位。
 */
import { samplePathOutline } from "./cornerRefine";
import { auditSvg } from "./svgAudit";

export type PartRole = "base" | "title" | "logo" | "decor" | "text" | "custom";
/** [minX, minY, maxX, maxY]；无法确定几何时为空盒 [Infinity, Infinity, -Infinity, -Infinity] */
export type Box = [number, number, number, number];
export type SvgElementItem = {
  id: string;
  bbox: Box;
  /** 有效填充色（含继承）：#rrggbb / none / url(#渐变id) */
  fill: string;
  stroke: string;
  hasGradient: boolean;
  isText: boolean;
  /** 原始 XML 片段 */
  xml: string;
  /** 绘制序号：文档顺序，越小越靠底 */
  zIndex: number;
  /** 样式签名：fill、stroke、fill-opacity×opacity、是否渐变 */
  styleKey: string;
};
export type ProductionPartGroup = {
  id: string;
  name: string;
  role: PartRole;
  itemIndices: number[];
  hidden?: boolean;
  offset?: [number, number];
};
export type RetraceCrop = { x: number; y: number; width: number; height: number; padLeft: number; padTop: number };
export type SvgColorEntry = { color: string; count: number; areaEstimate: number };

type Pt = { x: number; y: number };
type Matrix = [number, number, number, number, number, number];
type Style = { fill: string; stroke: string; opacity: number };
type Entry = { el: Element; item: SvgElementItem; parentMatrix: Matrix; painted: number; fillable: boolean };

const SVG_NS = "http://www.w3.org/2000/svg";
const SHAPES = new Set(["path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text"]);
/** 不直接渲染的容器：里面的图元不参与制作件 */
const SKIP = new Set(["defs", "clipPath", "symbol", "pattern", "marker", "mask", "linearGradient", "radialGradient"]);
/** 自动分组外壳允许携带的全部属性；带其他样式的 <g data-part> 属于别的功能，拆装时原样保留 */
const WRAPPER_ATTRS = new Set(["id", "data-part", "data-part-role", "data-part-hidden", "data-color-group", "transform", "opacity"]);
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g;
/** 空间聚类的贴邻容差：描摹接缝的抗锯齿细缝不超过 1px，留 1.5 防止同件被缝切开 */
const SPATIAL_GAP = 1.5;
/** 占画布面积达到该比例、且位于绘制序最底层的元素视为底板 */
const BASE_COVER = 0.92;

const NAMED: Record<string, string> = {
  black: "#000000", white: "#ffffff", red: "#ff0000", green: "#008000", blue: "#0000ff", yellow: "#ffff00", orange: "#ffa500",
  purple: "#800080", gray: "#808080", grey: "#808080", silver: "#c0c0c0", maroon: "#800000", olive: "#808000", lime: "#00ff00",
  aqua: "#00ffff", cyan: "#00ffff", teal: "#008080", navy: "#000080", fuchsia: "#ff00ff", magenta: "#ff00ff", none: "none", transparent: "none",
};

/** 颜色规范化：统一成小写 #rrggbb；url(#id) 原样保留；认不出的原样小写返回。 */
export function normalizeSvgColor(value: string | undefined, fallback = "#000000"): string {
  const raw = (value ?? "").trim();
  const text = raw.toLowerCase();
  if (!text) return fallback;
  if (/^#[0-9a-f]{3}$/.test(text)) return `#${text[1]}${text[1]}${text[2]}${text[2]}${text[3]}${text[3]}`;
  if (/^url\(/i.test(raw)) return raw;
  if (/^#[0-9a-f]{6}$/.test(text)) return text;
  if (/^#[0-9a-f]{8}$/.test(text) && text.endsWith("ff")) return text.slice(0, 7);
  const rgb = /^rgb\(\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)\s*\)$/.exec(text);
  if (rgb) {
    const channel = (v: string) => Math.max(0, Math.min(255, Math.round(Number(v)))).toString(16).padStart(2, "0");
    return `#${channel(rgb[1]!)}${channel(rgb[2]!)}${channel(rgb[3]!)}`;
  }
  return Object.prototype.hasOwnProperty.call(NAMED, text) ? NAMED[text] : text;
}

function parseSvg(svg: string): XMLDocument {
  if (typeof svg !== "string" || !svg.trim()) throw new Error("SVG为空");
  if (/<!DOCTYPE|<!\[CDATA\[/i.test(svg)) throw new Error("SVG含DTD或CDATA，无法分组");
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  const root = doc.documentElement;
  if (doc.getElementsByTagNameNS("*", "parsererror").length || root.localName !== "svg" || root.namespaceURI !== SVG_NS) throw new Error("SVG不是良构XML或根元素不是svg");
  return doc;
}

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

/** transform 列表累乘；认不出的函数按单位矩阵处理，不让整项包围盒失效。 */
export function parseSvgTransform(text: string | null): Matrix {
  let result: Matrix = IDENTITY;
  if (!text) return result;
  const deg = Math.PI / 180;
  for (const match of text.matchAll(/([a-zA-Z]+)\s*\(([^)]*)\)/g)) {
    const nums = (match[2]!.match(NUMBER) ?? []).map(Number);
    const n = nums.length;
    if (!nums.every(Number.isFinite)) continue;
    let step: Matrix | undefined;
    if (match[1] === "matrix" && n === 6) step = [nums[0]!, nums[1]!, nums[2]!, nums[3]!, nums[4]!, nums[5]!];
    else if (match[1] === "translate" && (n === 1 || n === 2)) step = [1, 0, 0, 1, nums[0]!, n === 2 ? nums[1]! : 0];
    else if (match[1] === "scale" && (n === 1 || n === 2)) step = [nums[0]!, 0, 0, n === 2 ? nums[1]! : nums[0]!, 0, 0];
    else if (match[1] === "rotate" && (n === 1 || n === 3)) {
      const c = Math.cos(nums[0]! * deg), s = Math.sin(nums[0]! * deg);
      step = n === 3 ? multiply(multiply([1, 0, 0, 1, nums[1]!, nums[2]!], [c, s, -s, c, 0, 0]), [1, 0, 0, 1, -nums[1]!, -nums[2]!]) : [c, s, -s, c, 0, 0];
    } else if (match[1] === "skewX" && n === 1) step = [1, 0, Math.tan(nums[0]! * deg), 1, 0, 0];
    else if (match[1] === "skewY" && n === 1) step = [1, Math.tan(nums[0]! * deg), 0, 1, 0, 0];
    if (step) result = multiply(result, step);
  }
  return result;
}

const apply = (m: Matrix, p: Pt): Pt => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });
function signedArea(points: Pt[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!, b = points[(i + 1) % points.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/** 文字宽度估算：CJK 与全角按 1 个字号，拉丁按 0.55，空格按 0.3。 */
function textWidth(text: string, size: number): number {
  let width = 0;
  for (const ch of text) width += ch === " " ? 0.3 : ch.codePointAt(0)! > 0x2e7f ? 1 : 0.55;
  return width * size;
}
function textBox(el: Element): Pt[] {
  const raw = Number(el.getAttribute("font-size"));
  const size = Number.isFinite(raw) && raw > 0 ? raw : 16;
  const anchor = el.getAttribute("text-anchor") ?? "start";
  const lines: Array<{ x: number; y: number; text: string }> = [];
  const spans = Array.from(el.children).filter(child => child.localName === "tspan");
  if (spans.length) {
    for (const span of spans) lines.push({
      x: Number(span.getAttribute("x") ?? el.getAttribute("x")) || 0,
      y: Number(span.getAttribute("y") ?? el.getAttribute("y")) || 0,
      text: span.textContent ?? "",
    });
  } else lines.push({ x: Number(el.getAttribute("x")) || 0, y: Number(el.getAttribute("y")) || 0, text: el.textContent ?? "" });
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const line of lines) {
    const width = textWidth(line.text, size);
    const left = anchor === "middle" ? line.x - width / 2 : anchor === "end" ? line.x - width : line.x;
    x0 = Math.min(x0, left); x1 = Math.max(x1, left + width);
    y0 = Math.min(y0, line.y - size * 0.9); y1 = Math.max(y1, line.y + size * 0.25);
  }
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
}

/** 图元的本地坐标轮廓：闭合图元按多边形，折线与直线为开放折线；返回 [轮廓, 是否闭合]。 */
function shapeOutlines(el: Element): Array<{ points: Pt[]; closed: boolean }> {
  const num = (name: string) => {
    const value = Number((el.getAttribute(name) ?? "").trim().replace(/px$/i, ""));
    return Number.isFinite(value) ? value : 0;
  };
  switch (el.localName) {
    case "path": return samplePathOutline(el.getAttribute("d") ?? "").map(points => ({ points, closed: true }));
    case "rect": {
      const x = num("x"), y = num("y"), w = Math.max(0, num("width")), h = Math.max(0, num("height"));
      return w > 0 && h > 0 ? [{ points: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], closed: true }] : [];
    }
    case "circle": return ellipse(num("cx"), num("cy"), num("r"), num("r"));
    case "ellipse": return ellipse(num("cx"), num("cy"), num("rx"), num("ry"));
    case "line": return [{ points: [{ x: num("x1"), y: num("y1") }, { x: num("x2"), y: num("y2") }], closed: false }];
    case "polyline": case "polygon": {
      const nums = (el.getAttribute("points") ?? "").match(NUMBER) ?? [];
      const points: Pt[] = [];
      for (let i = 0; i + 1 < nums.length; i += 2) points.push({ x: Number(nums[i]), y: Number(nums[i + 1]) });
      return points.length > 1 ? [{ points, closed: el.localName === "polygon" }] : [];
    }
    case "text": return [{ points: textBox(el), closed: true }];
    default: return [];
  }
}
function ellipse(cx: number, cy: number, rx: number, ry: number): Array<{ points: Pt[]; closed: boolean }> {
  if (!(rx > 0 && ry > 0)) return [];
  const points: Pt[] = [];
  for (let k = 0; k < 32; k++) points.push({ x: cx + rx * Math.cos((k / 32) * Math.PI * 2), y: cy + ry * Math.sin((k / 32) * Math.PI * 2) });
  return [{ points, closed: true }];
}

function elementStyle(el: Element, inherit: Style): Style {
  const fillAttr = el.getAttribute("fill"), strokeAttr = el.getAttribute("stroke");
  const factor = (name: string) => {
    const value = Number(el.getAttribute(name));
    return el.hasAttribute(name) && Number.isFinite(value) && value >= 0 ? value : 1;
  };
  return {
    fill: fillAttr ? normalizeSvgColor(fillAttr, inherit.fill) : inherit.fill,
    stroke: strokeAttr ? normalizeSvgColor(strokeAttr, inherit.stroke) : inherit.stroke,
    opacity: inherit.opacity * factor("fill-opacity") * factor("opacity"),
  };
}

/** 文档顺序收集全部可绘制图元：包围盒、有效样式、绘制面积（均含祖先 transform）。 */
function collectEntries(doc: XMLDocument): Entry[] {
  const entries: Entry[] = [];
  const serializer = new XMLSerializer();
  const walk = (el: Element, parentMatrix: Matrix, inherit: Style) => {
    const matrix = multiply(parentMatrix, parseSvgTransform(el.getAttribute("transform")));
    if (SHAPES.has(el.localName)) {
      const style = elementStyle(el, inherit);
      const det = Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]);
      const points: Pt[] = [];
      let area = 0, fillable = false;
      for (const outline of shapeOutlines(el)) {
        const mapped = outline.points.map(point => apply(matrix, point));
        points.push(...mapped);
        if (outline.closed) { area += Math.abs(signedArea(outline.points)) * det; fillable = true; }
      }
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const point of points) { x0 = Math.min(x0, point.x); y0 = Math.min(y0, point.y); x1 = Math.max(x1, point.x); y1 = Math.max(y1, point.y); }
      // 有描边的形状按一半描边宽度外扩（按变换行列式估算缩放）
      const strokeWidth = Number(el.getAttribute("stroke-width")) || 1;
      const margin = style.stroke !== "none" && det > 0 ? (strokeWidth / 2) * Math.sqrt(det) : 0;
      if (points.length && margin > 0 && Number.isFinite(x0)) { x0 -= margin; y0 -= margin; x1 += margin; y1 += margin; }
      const hasGradient = /^url\(/i.test(style.fill) || /^url\(/i.test(style.stroke);
      const zIndex = entries.length;
      entries.push({
        el,
        parentMatrix,
        painted: area,
        fillable,
        item: {
          id: el.id || `item-${zIndex}`,
          bbox: [x0, y0, x1, y1],
          fill: style.fill,
          stroke: style.stroke,
          hasGradient,
          isText: el.localName === "text",
          xml: serializer.serializeToString(el),
          zIndex,
          styleKey: JSON.stringify([style.fill, style.stroke, Math.round(style.opacity * 1e4) / 1e4, hasGradient]),
        },
      });
      return;
    }
    if (SKIP.has(el.localName)) return;
    const style = elementStyle(el, inherit);
    for (const child of Array.from(el.children)) walk(child, matrix, style);
  };
  walk(doc.documentElement, IDENTITY, { fill: "#000000", stroke: "none", opacity: 1 });
  return entries;
}

/** 解析后的全部绘制项（文档顺序，zIndex 即数组下标）。 */
export function extractSvgItems(svg: string): SvgElementItem[] {
  return collectEntries(parseSvg(svg)).map(entry => entry.item);
}
/** 带元素引用的绘制项（供需要回写或删除元素的后处理复用，遍历规则与 extractSvgItems 同源）。 */
export function svgShapeEntries(doc: XMLDocument): Array<{ el: Element; item: SvgElementItem; painted: number; fillable: boolean }> {
  return collectEntries(doc);
}

/** 快速计数（不算包围盒）：可绘制图元数，以及复合路径（多个 M…Z 子路径）的孔洞数——每条 path 的子路径数减一之和。 */
function compoundHoles(doc: XMLDocument): { holes: number; shapes: number } {
  const result = { holes: 0, shapes: 0 };
  const walk = (el: Element) => {
    if (SKIP.has(el.localName)) return;
    if (SHAPES.has(el.localName)) {
      result.shapes++;
      if (el.localName === "path") {
        const subpaths = (el.getAttribute("d") ?? "").match(/[Mm]/g)?.length ?? 0;
        if (subpaths > 1) result.holes += subpaths - 1;
      }
      return;
    }
    for (const child of Array.from(el.children)) walk(child);
  };
  walk(doc.documentElement);
  return result;
}

/** 按包围盒连通重叠聚类（x 向扫描加速）：相交或间距不超过 gap 的项归为同一簇。 */
function clusterBySpace(boxes: Box[], gap: number): number[][] {
  const n = boxes.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) { parent[i] = parent[parent[i]!]!; i = parent[i]!; }
    return i;
  };
  const order = boxes.map((_, i) => i).sort((a, b) => boxes[a]![0] - boxes[b]![0]);
  for (let a = 0; a < n; a++) {
    const i = order[a]!, bi = boxes[i]!;
    for (let b = a + 1; b < n; b++) {
      const j = order[b]!, bj = boxes[j]!;
      if (bj[0] > bi[2] + gap) break;
      if (bj[1] <= bi[3] + gap && bi[1] <= bj[3] + gap) parent[find(j)] = find(i);
    }
  }
  const clusters = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    const list = clusters.get(root);
    if (list) list.push(i);
    else clusters.set(root, [i]);
  }
  return [...clusters.values()];
}

/** 按颜色视图的纯色色板：面积降序；渐变填充、无填充与不可填充的线状图元不进纯色色板（由「按制作件」管理）。 */
export function extractSvgColors(svg: string): SvgColorEntry[] {
  const tally = new Map<string, SvgColorEntry>();
  for (const { item, painted, fillable } of collectEntries(parseSvg(svg))) {
    if (!fillable || !/^#[0-9a-f]{6}$/.test(item.fill)) continue;
    const entry = tally.get(item.fill);
    if (entry) { entry.count++; entry.areaEstimate += painted; }
    else tally.set(item.fill, { color: item.fill, count: 1, areaEstimate: painted });
  }
  return [...tally.values()]
    .map(entry => ({ ...entry, areaEstimate: Math.round(entry.areaEstimate) }))
    .sort((a, b) => b.areaEstimate - a.areaEstimate || a.color.localeCompare(b.color));
}

function pruneEmptyGroups(doc: XMLDocument) {
  let removed = true;
  while (removed) {
    removed = false;
    for (const g of Array.from(doc.getElementsByTagNameNS(SVG_NS, "g"))) {
      if (g.parentElement && !g.firstElementChild && !(g.textContent ?? "").trim()) { g.remove(); removed = true; }
    }
  }
}

/** 按有效填充色批量改色或去底，渐变定义与其余叠放不变。 */
export function replaceSvgColor(svg: string, fromHex: string, toHex: string | "remove"): string {
  const from = normalizeSvgColor(fromHex, "");
  if (!/^#[0-9a-f]{6}$/.test(from)) throw new Error("原颜色须为可识别的纯色（#RRGGBB）");
  const remove = toHex === "remove";
  const target = remove ? "" : normalizeSvgColor(toHex, "");
  if (!remove && !/^#[0-9a-f]{6}$/.test(target)) throw new Error("目标颜色须为 #RRGGBB 格式的纯色");
  const doc = parseSvg(svg);
  for (const { el, item, fillable } of collectEntries(doc)) {
    if (!fillable || item.fill !== from) continue;
    if (remove) el.remove();
    else el.setAttribute("fill", target);
  }
  if (remove) pruneEmptyGroups(doc);
  return new XMLSerializer().serializeToString(doc.documentElement);
}

/**
 * 自动构建初始制作件：可编辑文字、铺满画布的底层底板、其余前景按空间包围盒连通聚类。
 * 图元数超过 maxAutoElements 时不做包围盒计算，直接短路返回 truncated，防界面卡死。
 */
export function buildInitialProductionParts(svg: string, width: number, height: number, maxAutoElements = 5000): { parts: ProductionPartGroup[]; truncated: boolean; holeCount: number } {
  const doc = parseSvg(svg);
  const { holes, shapes } = compoundHoles(doc);
  if (!(shapes <= maxAutoElements)) return { parts: [], truncated: true, holeCount: holes };
  const entries = collectEntries(doc);
  const parts: ProductionPartGroup[] = [];
  const textIndices = entries.filter(entry => entry.item.isText).map(entry => entry.item.zIndex);
  if (textIndices.length) parts.push({ id: "part-text", name: "可编辑文字", role: "text", itemIndices: textIndices });
  const canvas = Math.max(1, width) * Math.max(1, height);
  const baseIndices: number[] = [];
  for (const { item } of entries) {
    if (item.isText) break;
    const [x0, y0, x1, y1] = item.bbox;
    // 只认绘制序最底层的连续整幅元素为底板：盖在前景上面的整幅覆盖层不算
    if (!(Math.max(0, x1 - x0) * Math.max(0, y1 - y0) / canvas >= BASE_COVER)) break;
    baseIndices.push(item.zIndex);
  }
  if (baseIndices.length) parts.push({ id: "part-base", name: "底板", role: "base", itemIndices: baseIndices });
  const baseSet = new Set(baseIndices);
  const foreground = entries.filter(entry => !entry.item.isText && !baseSet.has(entry.item.zIndex));
  const clusters = clusterBySpace(foreground.map(entry => entry.item.bbox), SPATIAL_GAP)
    .map(cluster => cluster.map(i => foreground[i]!.item.zIndex).sort((a, b) => a - b))
    .sort((a, b) => a[0]! - b[0]!);
  clusters.forEach((itemIndices, i) => parts.push({ id: `part-${i + 1}`, name: `制作件 ${i + 1}`, role: "custom", itemIndices }));
  return { parts, truncated: false, holeCount: holes };
}

function uniquePartId(parts: ProductionPartGroup[], base: string): string {
  const taken = new Set(parts.map(part => part.id));
  let id = base, n = 2;
  while (taken.has(id)) id = `${base}-${n++}`;
  return id;
}

/** 多选合组：命中制作件的全部图元并入新制作件，占位在原最小 zIndex 所在位置；叠放由图元原序保证，不重排。 */
export function mergeProductionParts(parts: ProductionPartGroup[], partIds: string[], name: string, role: PartRole): ProductionPartGroup[] {
  const wanted = new Set(partIds);
  const hits = parts.map((part, index) => ({ part, index })).filter(hit => wanted.has(hit.part.id));
  if (!hits.length) throw new Error("没有可合并的制作件");
  const first = hits[0]!;
  const same = (pick: (part: ProductionPartGroup) => unknown) => hits.every(hit => pick(hit.part) === pick(first.part));
  const merged: ProductionPartGroup = { id: uniquePartId(parts, "part-group"), name: name.trim() || "制作件", role, itemIndices: [...new Set(hits.flatMap(hit => hit.part.itemIndices))].sort((a, b) => a - b) };
  // 位移与显隐只在全部成员一致时继承，避免合组后某件突然跳位或消失
  if (first.part.hidden !== undefined && same(part => part.hidden)) merged.hidden = first.part.hidden;
  if (first.part.offset && same(part => JSON.stringify(part.offset))) merged.offset = [...first.part.offset] as [number, number];
  return [...parts.slice(0, first.index), merged, ...parts.slice(first.index).filter(part => !wanted.has(part.id))];
}

/** 按空间拆开：把一个制作件内部互不相连的空间簇拆成独立件（同色但空间分离的独立件不再混在一组）；拆不开返回等价副本。 */
export function splitPartBySpace(svg: string, parts: ProductionPartGroup[], partId: string): ProductionPartGroup[] {
  const index = parts.findIndex(part => part.id === partId);
  if (index < 0 || parts[index]!.itemIndices.length < 2) return parts.slice();
  const part = parts[index]!;
  const items = extractSvgItems(svg);
  const members = part.itemIndices.filter(i => items[i]).map(i => ({ index: i, box: items[i]!.bbox }));
  const clusters = clusterBySpace(members.map(member => member.box), SPATIAL_GAP);
  if (clusters.length < 2) return parts.slice();
  const stem = part.name.replace(/\s+\d+$/, "");
  const replacements = clusters
    .map(cluster => cluster.map(i => members[i]!.index).sort((a, b) => a - b))
    .sort((a, b) => a[0]! - b[0]!)
    .map((itemIndices, i): ProductionPartGroup => ({
      id: uniquePartId(parts, `${part.id}-${i + 1}`),
      name: `${stem} ${i + 1}`,
      role: part.role,
      itemIndices,
      ...(part.hidden !== undefined ? { hidden: part.hidden } : {}),
      ...(part.offset ? { offset: [...part.offset] as [number, number] } : {}),
    }));
  return [...parts.slice(0, index), ...replacements, ...parts.slice(index + 1)];
}

const translateOnly = /^\s*translate\(\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?(?:[\s,]+[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)?\s*\)\s*$/i;
/** 本模块上次写出的纯分组外壳（无样式，最多带位移或隐藏），重新分组时先拆掉再按当前状态重套，保证幂等。 */
function isAutoWrapper(el: Element): boolean {
  if (el.localName !== "g" || (!el.hasAttribute("data-part") && !el.hasAttribute("data-color-group"))) return false;
  if (el.hasAttribute("data-part") && (!el.id.startsWith("part-") || !el.hasAttribute("data-part-role") || !el.hasAttribute("data-part-hidden"))) return false;
  for (const attr of Array.from(el.attributes)) if (!WRAPPER_ATTRS.has(attr.name)) return false;
  const transform = el.getAttribute("transform"), opacity = el.getAttribute("opacity");
  return (!transform || translateOnly.test(transform)) && (!opacity || opacity === "0");
}

/** 4 位小数的定点写法（不输出科学计数法，避免进入路径数据后无法解析）。 */
const fmt = (value: number) => {
  const rounded = Math.round(value * 1e4) / 1e4;
  if (rounded === 0) return "0";
  return rounded.toFixed(4).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
};
const dataSafe = (value: string) => value.replace(/[<>\u0000-\u001f\u007f-\u009f\\]/g, "-").replace(/url\s*\(/gi, "url-").replace(/:/g, "-").slice(0, 256);

/**
 * 把制作件写回 SVG（0 像素差异守卫）：图元一律留在原父节点与原绘制次序，只把「同一父节点内相邻且属于同一制作件」
 * 的连续段套 <g data-part>；跨遮挡绝不重排。制作件内再把「相邻且样式签名完全相同」的图元套 <g data-color-group>。
 * 可编辑文字受 svgAudit 约束必须直接挂在 svg 下，不入组（也不应用位移与显隐）。
 */
export function serializeGroupedSvg(svg: string, parts: ProductionPartGroup[], options: { groupAdjacentSameColor?: boolean } = {}): string {
  const doc = parseSvg(svg);
  const root = doc.documentElement;
  for (const g of Array.from(doc.getElementsByTagNameNS(SVG_NS, "g")).reverse()) {
    if (!isAutoWrapper(g) || !g.parentElement) continue;
    for (const child of Array.from(g.children)) if (child.localName !== "title") g.before(child);
    g.remove();
  }
  const entries = collectEntries(doc);
  const byElement = new Map(entries.map(entry => [entry.el, entry] as const));
  const owner = new Map<Element, ProductionPartGroup>();
  for (const part of parts) {
    for (const index of part.itemIndices) {
      const entry = entries[index];
      if (entry && !entry.item.isText && !owner.has(entry.el)) owner.set(entry.el, part);
    }
  }
  const usedIds = new Set<string>();
  for (const el of [root, ...Array.from(root.getElementsByTagNameNS(SVG_NS, "*"))]) if (el.id) usedIds.add(el.id);
  const uniqueId = (raw: string) => { const base = "part-" + raw.replace(/[^\w.-]/g, "-").slice(0, 220); let id = base, n = 2; while (usedIds.has(id)) id = `${base}-${n++}`; usedIds.add(id); return id; };
  const parents = new Set<Element>();
  for (const el of owner.keys()) { const parent = el.parentElement; if (parent) parents.add(parent); }
  const nestColors = options.groupAdjacentSameColor !== false;
  for (const parent of parents) {
    const children = Array.from(parent.children);
    let run: Element[] = [], part: ProductionPartGroup | undefined, parentMatrix: Matrix = IDENTITY;
    const flush = () => {
      if (!run.length || !part) { run = []; return; }
      const wrapper = doc.createElementNS(SVG_NS, "g");
      parent.insertBefore(wrapper, run[0]!);
      for (const el of run) wrapper.appendChild(el);
      if (nestColors) {
        let streak: Element[] = [], key: string | undefined;
        const close = () => {
          // 只套绘制次序相邻且样式签名完全相同的元素；中间隔了别的样式就断成独立相邻组
          if (streak.length >= 2 && key) {
            const group = doc.createElementNS(SVG_NS, "g");
            group.setAttribute("data-color-group", dataSafe(key));
            wrapper.insertBefore(group, streak[0]!);
            for (const el of streak) group.appendChild(el);
          }
          streak = []; key = undefined;
        };
        for (const el of run) {
          const next = byElement.get(el)?.item.styleKey;
          if (next === undefined || next !== key) { close(); key = next; }
          if (next !== undefined) streak.push(el);
        }
        close();
      }
      wrapper.setAttribute("id", uniqueId(part.id));
      wrapper.setAttribute("data-part", dataSafe(part.id));
      wrapper.setAttribute("data-part-role", part.role);
      wrapper.setAttribute("data-part-hidden", part.hidden ? "true" : "false");
      const [dx, dy] = part.offset ?? [0, 0];
      if (Number.isFinite(dx) && Number.isFinite(dy) && (dx || dy)) {
        // 位移按画布用户单位给出，换算到该父节点的局部坐标（祖先有缩放/旋转时保持视觉位移一致）
        const det = parentMatrix[0] * parentMatrix[3] - parentMatrix[1] * parentMatrix[2];
        if (Math.abs(det) > 1e-12) wrapper.setAttribute("transform", `translate(${fmt((parentMatrix[3] * dx - parentMatrix[2] * dy) / det)} ${fmt((parentMatrix[0] * dy - parentMatrix[1] * dx) / det)})`);
      }
      if (part.hidden) wrapper.setAttribute("opacity", "0");
      const title = doc.createElementNS(SVG_NS, "title");
      title.textContent = part.name;
      wrapper.insertBefore(title, wrapper.firstChild);
      run = [];
    };
    for (const child of children) {
      const next = owner.get(child);
      if (next !== part) { flush(); part = next; }
      if (next) {
        parentMatrix = byElement.get(child)!.parentMatrix;
        run.push(child);
      }
    }
    flush();
  }
  return new XMLSerializer().serializeToString(root);
}

/** 文档里所有 id 与 url(#id)/href="#id" 引用整体加前缀，防止局部结果的 <defs> 与主稿冲突。 */
function prefixIds(root: Element, prefix: string, taken: Set<string>): void {
  const mapping = new Map<string, string>();
  const used = new Set<string>();
  const elements = [root, ...Array.from(root.getElementsByTagNameNS(SVG_NS, "*"))];
  for (const el of elements) {
    if (!el.id) continue;
    let next = `${prefix}-${el.id}`;
    for (let n = 2; taken.has(next) || used.has(next); n++) next = `${prefix}-${el.id}-${n}`;
    used.add(next);
    mapping.set(el.id, next);
  }
  for (const el of elements) {
    if (el.id && mapping.has(el.id)) el.setAttribute("id", mapping.get(el.id)!);
    for (const attr of Array.from(el.attributes)) {
      const url = /^url\(\s*["']?#([^"')\s]+)["']?\s*\)$/i.exec(attr.value);
      const target = url?.[1] ?? (attr.localName === "href" && attr.value.startsWith("#") ? attr.value.slice(1) : undefined);
      if (target && mapping.has(target)) attr.value = url ? `url(#${mapping.get(target)!})` : `#${mapping.get(target)!}`;
    }
  }
}

/**
 * 局部框选重描回贴：局部结果加唯一前缀后平移到选框位置，并用 clipPath 精确裁到用户选框；
 * 主稿用反向偶数规则裁切挖出选框，保留选框外的描边、变换与叠放。
 * 回贴内容作为独立制作件 <g data-part="local-retrace-…"> 画在最上层。
 */
export function compositeLocalRetraceSvg(baseSvg: string, localSvg: string, crop: RetraceCrop, fullSize: { width: number; height: number }, patchId: string): string {
  const values = [crop.x, crop.y, crop.width, crop.height, crop.padLeft, crop.padTop, fullSize.width, fullSize.height];
  if (!values.every(value => Number.isFinite(value)) || crop.width <= 0 || crop.height <= 0 || crop.padLeft < 0 || crop.padTop < 0 || fullSize.width <= 0 || fullSize.height <= 0) {
    throw new Error("局部重描的选框或画布尺寸无效");
  }
  const audited = auditSvg(localSvg);
  if (!audited.ok) throw new Error(`局部重描结果未通过安全净化：${audited.reason}`);
  const doc = parseSvg(baseSvg);
  const root = doc.documentElement;
  const local = parseSvg(audited.svg).documentElement;
  // svgAudit 只接受 ASCII 的 id 与 url(#id)；局部结果含 <text> 时无法入组裁切，明确拒绝而不是丢字。
  if (local.getElementsByTagNameNS(SVG_NS, "text").length) throw new Error("局部重描结果包含可编辑文字，请先转曲后再回贴");
  const base = /^[A-Za-z_][\w.-]*$/.test(patchId) ? patchId : "patch";
  const taken = new Set<string>();
  for (const el of [root, ...Array.from(root.getElementsByTagNameNS(SVG_NS, "*"))]) if (el.id) taken.add(el.id);
  let tag = base;
  for (let n = 2; [...taken].some(id => id === tag || id.startsWith(`${tag}-`)); n++) tag = `${base}-${n}`;
  // 回贴自身要用的 id 先占位，局部结果里的同名元素会被再加序号
  for (const reserved of [`${tag}-clip`, `${tag}-keep`]) taken.add(reserved);
  prefixIds(local, tag, taken);
  if (!root.hasAttribute("viewBox") && !root.hasAttribute("width") && !root.hasAttribute("height")) {
    root.setAttribute("width", fmt(fullSize.width));
    root.setAttribute("height", fmt(fullSize.height));
    root.setAttribute("viewBox", `0 0 ${fmt(fullSize.width)} ${fmt(fullSize.height)}`);
  }
  // 在图元自身的 transform 之外裁切；同一父坐标系可复用反向裁切定义。
  const [cx0, cy0] = [crop.x, crop.y];
  let defs = root.getElementsByTagNameNS(SVG_NS, "defs")[0];
  if (!defs) { defs = doc.createElementNS(SVG_NS, "defs"); root.insertBefore(defs, root.firstChild); }
  const keepClips = new Map<string, string>();
  for (const { el, item, parentMatrix: [a, b, c, d, e, f] } of collectEntries(doc)) {
    if (item.isText) continue;
    const det = a * d - b * c;
    if (!Number.isFinite(det) || det === 0) continue;
    const inverse = [d, -b, -c, a, c * f - d * e, b * e - a * f].map(n => n / det).join(" ");
    let keepId = keepClips.get(inverse);
    if (!keepId) {
      keepId = `${tag}-keep-${keepClips.size + 1}`;
      while (taken.has(keepId) || local.querySelector(`[id="${keepId}"]`)) keepId += "-x";
      taken.add(keepId);
      keepClips.set(inverse, keepId);
      const keep = doc.createElementNS(SVG_NS, "clipPath");
      keep.setAttribute("id", keepId);
      const hole = doc.createElementNS(SVG_NS, "path");
      hole.setAttribute("d", `M0 0H${fmt(fullSize.width)}V${fmt(fullSize.height)}H0ZM${fmt(cx0)} ${fmt(cy0)}h${fmt(crop.width)}v${fmt(crop.height)}h${fmt(-crop.width)}Z`);
      hole.setAttribute("clip-rule", "evenodd");
      hole.setAttribute("transform", `matrix(${inverse})`);
      keep.appendChild(hole);
      defs.appendChild(keep);
    }
    const guard = doc.createElementNS(SVG_NS, "g");
    guard.setAttribute("clip-path", `url(#${keepId})`);
    el.before(guard);
    guard.appendChild(el);
  }
  for (const localDefs of Array.from(local.getElementsByTagNameNS(SVG_NS, "defs"))) for (const child of Array.from(localDefs.children)) defs.appendChild(child);
  const clip = doc.createElementNS(SVG_NS, "clipPath");
  clip.setAttribute("id", `${tag}-clip`);
  clip.setAttribute("clipPathUnits", "userSpaceOnUse");
  const clipRect = doc.createElementNS(SVG_NS, "rect");
  clipRect.setAttribute("x", fmt(crop.x)); clipRect.setAttribute("y", fmt(crop.y));
  clipRect.setAttribute("width", fmt(crop.width)); clipRect.setAttribute("height", fmt(crop.height));
  clip.appendChild(clipRect);
  defs.appendChild(clip);
  const group = doc.createElementNS(SVG_NS, "g");
  group.setAttribute("id", tag);
  group.setAttribute("data-part", `local-retrace-${tag}`);
  group.setAttribute("data-part-role", "custom");
  group.setAttribute("clip-path", `url(#${tag}-clip)`);
  const viewBox = (local.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  const originX = viewBox.length === 4 && viewBox.every(Number.isFinite) ? viewBox[0]! : 0;
  const originY = viewBox.length === 4 && viewBox.every(Number.isFinite) ? viewBox[1]! : 0;
  const placed = doc.createElementNS(SVG_NS, "g");
  placed.setAttribute("transform", `translate(${fmt(crop.x - crop.padLeft - originX)} ${fmt(crop.y - crop.padTop - originY)})`);
  if (local.id) placed.setAttribute("id", local.id);
  // 局部根节点上的呈现属性搬到分组上，保持继承关系不变
  for (const name of ["fill", "stroke", "fill-rule", "fill-opacity", "stroke-opacity", "stroke-width", "opacity"]) {
    const value = local.getAttribute(name);
    if (value !== null) placed.setAttribute(name, value);
  }
  const title = doc.createElementNS(SVG_NS, "title");
  title.textContent = "局部重描";
  group.appendChild(title);
  for (const child of Array.from(local.children)) if (child.localName !== "defs") placed.appendChild(child);
  group.appendChild(placed);
  root.appendChild(group);
  return new XMLSerializer().serializeToString(root);
}
