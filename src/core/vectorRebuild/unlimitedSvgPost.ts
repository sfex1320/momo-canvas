/**
 * T5 第四引擎前后处理与质检纯模块：透明主体紧边界裁切、空结果与零面积退化路径检测、
 * ID 去冲突与缺失填色引用修补、安全去白底、原尺寸坐标还原。
 * 取回的原始输出必须经本模块把关后才允许挂接为候选；全程不调用模型、不改已有候选。
 */
import { samplePathSubpaths } from "./cornerRefine";
import { normalizeSvgColor, parseSvgTransform, svgShapeEntries } from "./svgGrouping";
import { auditSvg, SVG_AUDIT_MAX_BYTES, SVG_AUDIT_MAX_ELEMENTS } from "./svgAudit";

export type SubjectCropBox = { x: number; y: number; width: number; height: number };
export type UnlimitedSvgCleanOptions = {
  targetWidth: number;
  targetHeight: number;
  /** 主体裁切框（原图像素坐标）；给出时把输出映射回这个框，否则映射回整张原图 */
  crop?: SubjectCropBox;
  removeWhiteBg: boolean;
  /** 所有 id 与 url(#id) 的唯一前缀，防止与其他候选或局部回贴的 <defs> 冲突 */
  idPrefix: string;
  /** 缺失填色引用的回退色；SVG 的初始 fill 就是黑色，传 "none" 则按规范不渲染 */
  fallbackFill?: string;
};
export type UnlimitedSvgCleanResult = { svg: string; drawableCount: number; degenerateWarnings: string[]; removedWhiteBg: boolean; repairedRefs: string[] };

const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";
const SHAPES = new Set(["path", "circle", "ellipse", "rect", "polygon", "polyline", "line", "text"]);
const NON_RENDERING = new Set(["defs", "clipPath", "mask", "symbol", "pattern", "marker"]);
/** 退化面积阈值（用户单位的平方） */
const DEGENERATE_AREA = 1e-4;
/** 去白底只认覆盖可见画布达到这个比例的纯白图元 */
const WHITE_BG_COVER = 0.95;
/** <use> 上会继承给被引用内容的呈现属性，展开时搬到分组上保持继承关系 */
const INHERITED = ["fill", "stroke", "fill-rule", "fill-opacity", "stroke-opacity", "stroke-width", "stroke-linecap", "stroke-linejoin", "opacity", "clip-path"];

/** 4 位小数的定点写法（不输出科学计数法）。 */
const fmt = (value: number) => {
  const rounded = Math.round(value * 1e4) / 1e4;
  if (rounded === 0) return "0";
  return rounded.toFixed(4).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
};
const elementsOf = (root: Element | XMLDocument) => Array.from(root.getElementsByTagNameNS(SVG_NS, "*"));
const describe = (el: Element) => `${el.localName}${el.id ? `#${el.id}` : ""}`;

/**
 * 透明图有效非透明像素（alpha >= 16）的紧边界加留白（默认 6px），得到送入模型的裁切框。
 * 全透明、不透明或近全画布的图直接返回整图框；坐标取整并夹在画布内。
 */
export function computeOpaqueSubjectCrop(rgba: Uint8ClampedArray, width: number, height: number, pad = 6): SubjectCropBox {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) throw new Error("原图尺寸无效，无法计算主体裁切框");
  if (!(rgba instanceof Uint8ClampedArray) || rgba.length < width * height * 4) throw new Error("像素数据长度与原图尺寸不符");
  const full = { x: 0, y: 0, width, height };
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3]! < 16) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return full;
  const margin = Number.isFinite(pad) && pad > 0 ? Math.min(pad, Math.max(width, height)) : 0;
  const x0 = Math.max(0, Math.floor(minX - margin)), y0 = Math.max(0, Math.floor(minY - margin));
  const x1 = Math.min(width, Math.ceil(maxX + 1 + margin)), y1 = Math.min(height, Math.ceil(maxY + 1 + margin));
  return (x1 - x0) * (y1 - y0) >= width * height * 0.98 ? full : { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

function parseRaw(rawSvg: string): XMLDocument {
  if (typeof rawSvg !== "string" || !rawSvg.trim()) throw new Error("Unlimited-SVG 返回了空结果：没有 SVG 文本，请调高输出长度预算（max_tokens）后重试");
  if (rawSvg.length > SVG_AUDIT_MAX_BYTES || new TextEncoder().encode(rawSvg).byteLength > SVG_AUDIT_MAX_BYTES) throw new Error("Unlimited-SVG 输出超过体积预算");
  // 与 auditSvg 相同的前置防线：禁止 DTD，避免展开实体。
  if (/<!DOCTYPE/i.test(rawSvg)) throw new Error("Unlimited-SVG 输出含 DTD，已拒收");
  const doc = new DOMParser().parseFromString(rawSvg, "image/svg+xml");
  const root = doc.documentElement;
  if (doc.getElementsByTagNameNS("*", "parsererror").length || root.localName !== "svg" || root.namespaceURI !== SVG_NS) {
    throw new Error("Unlimited-SVG 输出不是良构的 SVG（可能被 max_tokens 截断）：请调高输出长度预算或开启 XML 自动闭合后重试");
  }
  return doc;
}

/** SaveSVGNode 会把整份提示词以 <metadata><![CDATA[...]]></metadata> 嵌进文件；元数据、注释、处理指令与 CDATA 一律剥掉。 */
function stripInert(doc: XMLDocument): void {
  for (const el of elementsOf(doc)) if (el.localName === "metadata") el.remove();
  const walker = doc.createTreeWalker(doc, NodeFilter.SHOW_COMMENT | NodeFilter.SHOW_PROCESSING_INSTRUCTION | NodeFilter.SHOW_CDATA_SECTION);
  const nodes: Node[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) node.parentNode?.removeChild(node);
}

function signedArea(points: Array<{ x: number; y: number }>): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!, b = points[(i + 1) % points.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

function insideDefs(el: Element): boolean {
  for (let node = el.parentElement; node; node = node.parentElement) if (NON_RENDERING.has(node.localName)) return true;
  return false;
}
/** 元素自身的有效填充与不透明度（沿祖先继承），只看 fill / fill-opacity / opacity 属性。 */
function effectivePaint(el: Element): { fill: string; opacity: number } {
  let fill = "#000000", opacity = 1, fillOpacity = 1;
  const chain: Element[] = [];
  for (let node: Element | null = el; node; node = node.parentElement) chain.push(node);
  for (const node of chain.reverse()) {
    const own = node.getAttribute("fill");
    if (own) fill = normalizeSvgColor(own, fill);
    const ownOpacity = node.getAttribute("opacity");
    const ownFillOpacity = node.getAttribute("fill-opacity");
    if (ownOpacity !== null && Number.isFinite(Number(ownOpacity))) opacity *= Number(ownOpacity);
    if (ownFillOpacity !== null && Number.isFinite(Number(ownFillOpacity))) fillOpacity = Number(ownFillOpacity);
  }
  return { fill, opacity: opacity * fillOpacity };
}

/**
 * 退化零面积路径检测：闭合子路径（显式 Z）的采样有向面积全部接近 0 的填充路径——轮廓来回重合，
 * 填充后整件不可见。展开后的实例按原始路径合并计数，采用实例实际继承到的样式。
 */
function detectDegeneratePaths(doc: XMLDocument, originals: Map<Element, Element>): string[] {
  const warnings = new Map<Element, { outline: string; uses: number }>();
  for (const path of elementsOf(doc)) {
    if (path.localName !== "path" || insideDefs(path)) continue;
    const paint = effectivePaint(path);
    // 不填充（纯描边）或完全透明的路径本来就不靠面积显形，开放折线也天然零面积，都不算退化
    if (paint.fill === "none" || paint.opacity <= 0) continue;
    let worst = 0, closedCount = 0;
    for (const sub of samplePathSubpaths(path.getAttribute("d") ?? "")) {
      if (!sub.closed || sub.points.length < 2) continue;
      closedCount++;
      worst = Math.max(worst, Math.abs(signedArea(sub.points)));
    }
    if (!closedCount || worst >= DEGENERATE_AREA) continue;
    const original = originals.get(path);
    const key = original ?? path;
    const warning = warnings.get(key) ?? {
      outline: `零面积路径 ${describe(key)}：${closedCount > 1 ? `${closedCount} 个闭合子路径` : "闭合轮廓"}的面积接近 0（最大 ${worst.toExponential(2)}），填充后不可见`,
      uses: 0,
    };
    if (original) warning.uses++;
    warnings.set(key, warning);
  }
  return [...warnings.values()].map(({ outline, uses }) => uses ? `${outline}；被 ${uses} 处 <use> 引用` : outline);
}

function rebaseIds(root: Element, suffix: string): void {
  const all = root.id ? [root, ...elementsOf(root)] : elementsOf(root);
  const map = new Map<string, string>();
  for (const el of all) if (el.id) map.set(el.id, `${el.id}-${suffix}`);
  if (!map.size) return;
  for (const el of all) if (el.id && map.has(el.id)) el.setAttribute("id", map.get(el.id)!);
  for (const el of all) {
    for (const attr of Array.from(el.attributes)) {
      const url = /^url\(\s*["']?#([^"')\s]+)["']?\s*\)$/i.exec(attr.value);
      const target = url?.[1] ?? (attr.localName === "href" && attr.value.startsWith("#") ? attr.value.slice(1) : undefined);
      if (target && map.has(target)) attr.value = url ? `url(#${map.get(target)!})` : `#${map.get(target)!}`;
    }
  }
}

/**
 * 展开 <use>：每处引用替换为被引用内容的副本（保留绘制次序、x/y 位移、transform 与继承样式）。
 * svgAudit 不接受 use/symbol 元素，而模型常用 <use> 复用轮廓；无法解析或成环的引用原样保留，由审计拒收。
 */
function inlineUses(doc: XMLDocument): Map<Element, Element> {
  const originals = new Map<Element, Element>();
  let size = elementsOf(doc).length;
  for (let pass = 0; pass < 12; pass++) {
    const uses = elementsOf(doc).filter(el => el.localName === "use");
    if (!uses.length) break;
    const byId = new Map<string, Element>();
    for (const el of elementsOf(doc)) if (el.id && !byId.has(el.id)) byId.set(el.id, el);
    const replaced = new Map<Element, Element>();
    let inlined = 0;
    for (const use of uses) {
      const href = use.getAttribute("href") ?? use.getAttributeNS(XLINK_NS, "href");
      const next = href?.startsWith("#") ? byId.get(href.slice(1)) : undefined;
      // 等直接目标展开后再克隆，保留中间各级 use 的平移和样式。
      const target = next && (replaced.get(next) ?? next);
      if (!target || target.localName === "use") continue;
      const wrapper = doc.createElementNS(SVG_NS, "g");
      const x = Number(use.getAttribute("x")) || 0, y = Number(use.getAttribute("y")) || 0;
      let placement = `translate(${fmt(x)} ${fmt(y)})`;
      if (target.localName === "symbol") {
        const vb = (target.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
        const w = Number(use.getAttribute("width")), h = Number(use.getAttribute("height"));
        if (vb.length === 4 && vb.every(Number.isFinite) && vb[2]! > 0 && vb[3]! > 0 && w > 0 && h > 0) placement += ` scale(${fmt(w / vb[2]!)} ${fmt(h / vb[3]!)}) translate(${fmt(-vb[0]!)} ${fmt(-vb[1]!)})`;
      }
      const own = use.getAttribute("transform");
      wrapper.setAttribute("transform", own ? `${own} ${placement}` : placement);
      for (const name of INHERITED) {
        const value = use.getAttribute(name);
        if (value !== null) wrapper.setAttribute(name, value);
      }
      const sources = target.localName === "symbol" ? Array.from(target.children) : [target];
      const clones = sources.map(source => {
        const originalsInClone = [source, ...elementsOf(source)];
        size += originalsInClone.length;
        if (size > SVG_AUDIT_MAX_ELEMENTS) throw new Error("Unlimited-SVG 的 <use> 展开超过结构预算");
        const clone = source.cloneNode(true) as Element;
        for (const [index, el] of [clone, ...elementsOf(clone)].entries()) {
          const original = originalsInClone[index]!;
          if (el.localName === "path") originals.set(el, originals.get(original) ?? original);
        }
        return clone;
      });
      wrapper.append(...clones);
      // 给这一实例内所有节点统一换名，保留跨兄弟引用。
      rebaseIds(wrapper, `u${pass + 1}_${inlined + 1}`);
      if (use.id) wrapper.setAttribute("id", use.id);
      use.replaceWith(wrapper);
      replaced.set(use, wrapper);
      inlined++;
    }
    // 本轮一处都没展开（全部无解或成环）就停止
    if (!inlined) break;
  }
  return originals;
}

/** defs 里不再被任何 use / url(#id) / href 引用的几何定义不参与渲染，移除以免重复几何与重复 ID；渐变等非几何定义不动。 */
function pruneUseOnlyDefs(doc: XMLDocument): void {
  const referenced = new Set<string>();
  for (const el of elementsOf(doc)) {
    for (const attr of el.attributes) {
      const url = /^url\(\s*["']?#([^"')\s]+)["']?\s*\)$/i.exec(attr.value);
      if (url) referenced.add(url[1]!);
      else if (attr.localName === "href" && attr.value.startsWith("#")) referenced.add(attr.value.slice(1));
    }
  }
  for (const defs of Array.from(doc.getElementsByTagNameNS(SVG_NS, "defs"))) {
    for (const child of Array.from(defs.children)) {
      const geometry = child.localName === "path" || child.querySelector("path,circle,ellipse,rect,polygon,polyline");
      if (child.id && !referenced.has(child.id) && geometry) child.remove();
    }
  }
}

/** 只做计数、不算几何：defs 之外带非空路径数据的图元数（门禁与结果统计共用）。 */
function countDrawable(doc: XMLDocument): number {
  let count = 0;
  for (const el of elementsOf(doc)) {
    if (!SHAPES.has(el.localName) || insideDefs(el)) continue;
    if (el.localName === "path" && !samplePathSubpaths(el.getAttribute("d") ?? "").some(sub => sub.points.length > 1)) continue;
    if (el.localName === "text" && !el.textContent?.trim()) continue;
    if (el.localName === "rect" && !(positiveLength(el, "width") && positiveLength(el, "height"))) continue;
    if (el.localName === "circle" && !positiveLength(el, "r")) continue;
    if (el.localName === "ellipse" && !(positiveLength(el, "rx") && positiveLength(el, "ry"))) continue;
    if ((el.localName === "polyline" || el.localName === "polygon") && (el.getAttribute("points") ?? "").trim().split(/[\s,]+/).length < 4) continue;
    count++;
  }
  return count;
}

function positiveLength(el: Element, name: string): number {
  const raw = (el.getAttribute(name) ?? "").trim();
  const value = Number(raw.replace(/px$/i, ""));
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** 缺失引用修补：找不到目标（或目标不是渐变）的 url(#id) 填色按回退色修补；失效的 clip-path 与 href 直接移除。 */
function repairReferences(doc: XMLDocument, fallback: string): string[] {
  const byId = new Map<string, Element>();
  for (const el of elementsOf(doc)) if (el.id && !byId.has(el.id)) byId.set(el.id, el);
  const repaired: string[] = [];
  for (const el of elementsOf(doc)) {
    for (const attr of Array.from(el.attributes)) {
      const url = /^url\(\s*["']?#([^"'\s)]+)["']?\s*\)\s*(.*)$/i.exec(attr.value.trim());
      if (!url) {
        // 渐变靠 href 继承色标；目标没了就去掉这条继承，保留自身色标
        if (attr.localName === "href" && attr.value.startsWith("#") && !byId.has(attr.value.slice(1))) {
          el.removeAttributeNode(attr);
          repaired.push(`${describe(el)}：href=${attr.value} 找不到定义，已移除`);
        }
        continue;
      }
      const target = byId.get(url[1]!);
      const paint = attr.localName === "fill" || attr.localName === "stroke";
      const valid = target && (attr.localName === "clip-path" ? target.localName === "clipPath" : paint && ["linearGradient", "radialGradient"].includes(target.localName));
      if (valid) {
        // 有效引用后面的回退色用不上，去掉以通过审计
        if (url[2]) el.setAttribute(attr.name, `url(#${url[1]})`);
        continue;
      }
      const candidate = normalizeSvgColor(url[2], "");
      const color = /^(?:#[0-9a-f]{6}|none)$/.test(candidate) ? candidate : fallback;
      if (attr.localName === "clip-path" || !paint) {
        el.removeAttributeNode(attr);
        repaired.push(`${describe(el)}：${attr.localName} 的 url(#${url[1]}) 找不到定义，已移除`);
      } else {
        el.setAttribute(attr.name, color);
        repaired.push(`${describe(el)}：${attr.localName} 的 url(#${url[1]}) 找不到定义，已回退为 ${color}`);
      }
    }
  }
  return repaired;
}

/** 所有 id 与 url(#id)/href="#id" 引用整体加前缀；非法字符替换成连字符，保证审计只认的 ASCII id 规则成立。 */
function prefixIds(root: Element, prefix: string): void {
  const used = new Set<string>();
  const map = new Map<string, string>();
  const elements = [root, ...elementsOf(root)];
  for (const el of elements) {
    if (!el.id) continue;
    if (map.has(el.id)) throw new Error("Unlimited-SVG 输出未通过安全净化：包含重复 ID");
    const base = `${prefix}-${el.id.replace(/[^\w.-]/g, "-")}`;
    let next = base;
    for (let n = 2; used.has(next); n++) next = `${base}-${n}`;
    used.add(next);
    map.set(el.id, next);
  }
  for (const el of elements) {
    if (el.id && map.has(el.id)) el.setAttribute("id", map.get(el.id)!);
  }
  for (const el of elements) {
    for (const attr of Array.from(el.attributes)) {
      const url = /^url\(\s*["']?#([^"')\s]+)["']?\s*\)$/i.exec(attr.value);
      const target = url?.[1] ?? (attr.localName === "href" && attr.value.startsWith("#") ? attr.value.slice(1) : undefined);
      if (target && map.has(target)) attr.value = url ? `url(#${map.get(target)!})` : `#${map.get(target)!}`;
    }
  }
}

/** 根节点的可见画布：优先 viewBox（crop_to_aspect 会带非零原点），其次不带单位或 px 的 width/height。 */
function visibleBox(root: Element): SubjectCropBox | undefined {
  const vb = (root.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  if (vb.length === 4 && vb.every(Number.isFinite) && vb[2]! > 0 && vb[3]! > 0) return { x: vb[0]!, y: vb[1]!, width: vb[2]!, height: vb[3]! };
  const w = positiveLength(root, "width"), h = positiveLength(root, "height");
  return w > 0 && h > 0 ? { x: 0, y: 0, width: w, height: h } : undefined;
}

function fullyOpaque(el: Element): boolean {
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (node.hasAttribute("clip-path") || node.hasAttribute("style")) return false;
    for (const name of ["opacity", "fill-opacity"]) {
      if (node.hasAttribute(name) && Number(node.getAttribute(name)) !== 1) return false;
    }
  }
  return true;
}

/** 只移除最底层、可证明覆盖画布 ≥95% 的不透明纯白矩形。 */
function removeWhiteBackground(doc: XMLDocument): boolean {
  const box = visibleBox(doc.documentElement);
  if (!box) return false;
  const first = svgShapeEntries(doc)[0];
  if (!first) return false;
  const { el, item, painted } = first;
  if (item.fill !== "#ffffff" || item.stroke !== "none" || !fullyOpaque(el)) return false;
  if (el.localName === "rect") {
    if (el.hasAttribute("rx") || el.hasAttribute("ry")) return false;
  } else if (el.localName === "path") {
    const d = el.getAttribute("d") ?? "";
    if (/[AaCcQqSsTt]/.test(d)) return false;
    const [sub, ...rest] = samplePathSubpaths(d);
    if (!sub?.closed || rest.length || sub.points.length < 4 || sub.points.length > 5) return false;
    if (!sub.points.every((p, i, points) => p.x === points[(i + 1) % points.length]!.x || p.y === points[(i + 1) % points.length]!.y)) return false;
  } else return false;
  const [x0, y0, x1, y1] = item.bbox;
  const bboxArea = (x1 - x0) * (y1 - y0);
  if (!(bboxArea > 0) || Math.abs(painted / bboxArea - 1) > 1e-10) return false;
  const overlap = Math.max(0, Math.min(x1, box.x + box.width) - Math.max(x0, box.x)) * Math.max(0, Math.min(y1, box.y + box.height) - Math.max(y0, box.y));
  if (!(overlap / (box.width * box.height) >= WHITE_BG_COVER)) return false;
  el.remove();
  return true;
}

/** 原尺寸坐标系还原：把可见画布（viewBox）等比映射回原图或主体裁切框，根节点改为 0 0 目标宽高。 */
function restoreCoordinates(doc: XMLDocument, box: SubjectCropBox, target: SubjectCropBox, targetWidth: number, targetHeight: number): void {
  const root = doc.documentElement;
  const scale = Math.min(target.width / box.width, target.height / box.height);
  const tx = target.x + (target.width - box.width * scale) / 2 - box.x * scale;
  const ty = target.y + (target.height - box.height * scale) / 2 - box.y * scale;
  root.setAttribute("width", fmt(targetWidth));
  root.setAttribute("height", fmt(targetHeight));
  if (Math.abs(scale - 1) < 1e-9 && Math.abs(tx) < 1e-9 && Math.abs(ty) < 1e-9) {
    root.setAttribute("viewBox", `0 0 ${fmt(targetWidth)} ${fmt(targetHeight)}`);
    return;
  }
  const fresh = doc.createElementNS(SVG_NS, "svg");
  fresh.setAttribute("width", fmt(targetWidth));
  fresh.setAttribute("height", fmt(targetHeight));
  fresh.setAttribute("viewBox", `0 0 ${fmt(targetWidth)} ${fmt(targetHeight)}`);
  if (root.id) fresh.setAttribute("id", root.id);
  const presentation = ["fill", "stroke", "fill-rule", "fill-opacity", "stroke-opacity", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "opacity"];
  for (const name of presentation) {
    const value = root.getAttribute(name);
    if (value !== null) fresh.setAttribute(name, value);
  }
  let group: Element | undefined;
  for (const child of Array.from(root.childNodes)) {
    // 可编辑文字必须直接挂在 svg 下（svgAudit 层级规则）：映射矩阵直接写进它自己的 transform
    if (child instanceof Element && child.localName === "text") {
      const own = parseSvgTransform(child.getAttribute("transform"));
      child.setAttribute("transform", `matrix(${[scale * own[0], scale * own[1], scale * own[2], scale * own[3], scale * own[4] + tx, scale * own[5] + ty].map(fmt).join(" ")})`);
      fresh.appendChild(child);
      group = undefined;
    } else {
      if (!group) {
        group = doc.createElementNS(SVG_NS, "g");
        group.setAttribute("transform", `translate(${tx} ${ty}) scale(${scale})`);
        const clip = root.getAttribute("clip-path");
        if (clip !== null) group.setAttribute("clip-path", clip);
        fresh.appendChild(group);
      }
      group.appendChild(child);
    }
  }
  doc.replaceChild(fresh, root);
}

/**
 * 取回输出的 5 道关口：有效几何门禁 → 退化零面积路径检测 → 展开 <use>、ID 前缀与缺失引用修补 →
 * 安全去白底 → 原尺寸坐标还原，最后经 auditSvg 净化。任何一步失败都抛出带恢复建议的中文错误，不产出半成品。
 */
export function validateAndCleanUnlimitedSvg(rawSvg: string, options: UnlimitedSvgCleanOptions): UnlimitedSvgCleanResult {
  if (!options || !(options.targetWidth > 0 && Number.isFinite(options.targetWidth)) || !(options.targetHeight > 0 && Number.isFinite(options.targetHeight))) throw new Error("原图尺寸无效，无法还原 Unlimited-SVG 输出的坐标系");
  const crop = options.crop;
  if (crop && !(crop.width > 0 && crop.height > 0 && [crop.x, crop.y, crop.width, crop.height].every(Number.isFinite))) throw new Error("主体裁切框无效");
  const prefix = /^[A-Za-z_][\w.-]*$/.test(options.idPrefix ?? "") ? options.idPrefix : "usvg";
  const fallback = /^#[0-9a-f]{3}([0-9a-f]{3})?$|^none$/i.test((options.fallbackFill ?? "").trim()) ? normalizeSvgColor(options.fallbackFill, "#000000") : "#000000";
  const doc = parseRaw(rawSvg);
  stripInert(doc);
  // 关口 1：空结果/假成功门禁——只有 <svg><defs/></svg> 的空闭合不算成功
  if (!countDrawable(doc) && !elementsOf(doc).some(el => el.localName === "use")) {
    throw new Error("Unlimited-SVG 返回了空结果：没有可绘制的图元（可能 max_tokens 过小或触发词异常），请调高输出长度预算后重试");
  }
  // 展开实例后按实际绘制属性检查退化，保留原定义用于合并诊断。
  const originals = inlineUses(doc);
  const degenerateWarnings = detectDegeneratePaths(doc, originals);
  pruneUseOnlyDefs(doc);
  if (!countDrawable(doc)) throw new Error("Unlimited-SVG 返回了空结果：展开引用后没有可绘制的图元，请调高输出长度预算后重试");
  const repairedRefs = repairReferences(doc, fallback);
  prefixIds(doc.documentElement, prefix);
  // 关口 4：安全去白底（按可见画布判断覆盖率，必须在坐标还原之前做）
  const removedWhiteBg = options.removeWhiteBg && removeWhiteBackground(doc);
  if (removedWhiteBg && !countDrawable(doc)) throw new Error("Unlimited-SVG 返回了空结果：去白底后没有可绘制的图元");
  // 关口 5：原尺寸坐标系还原
  const box = visibleBox(doc.documentElement);
  if (!box) throw new Error("Unlimited-SVG 输出没有可识别的画布尺寸（viewBox/width/height 缺失），无法还原到原图坐标");
  restoreCoordinates(doc, box, crop ?? { x: 0, y: 0, width: options.targetWidth, height: options.targetHeight }, options.targetWidth, options.targetHeight);
  const serialized = new XMLSerializer().serializeToString(doc.documentElement);
  const audited = auditSvg(serialized);
  if (!audited.ok) throw new Error(`Unlimited-SVG 输出未通过安全净化：${audited.reason}。可尝试重新生成，或改用「精绘矢量」`);
  return { svg: audited.svg, drawableCount: countDrawable(new DOMParser().parseFromString(audited.svg, "image/svg+xml")), degenerateWarnings, removedWhiteBg, repairedRefs };
}
