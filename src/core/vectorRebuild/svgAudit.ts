/** 浏览器原生XML解析 + SVG子集允许表。拒绝脚本/外链/位图；仅保存审计后的序列化结果。 */
export type SvgAuditResult = { ok: true; svg: string } | { ok: false; reason: string };
const SVG_NS = "http://www.w3.org/2000/svg";
const RDF_NS = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const DC_NS = "http://purl.org/dc/elements/1.1/";
const XLINK_NS = "http://www.w3.org/1999/xlink";
const XMLNS_NS = "http://www.w3.org/2000/xmlns/";
export const SVG_AUDIT_MAX_ELEMENTS = 200_000;
export const SVG_AUDIT_MAX_DEPTH = 256;
export const SVG_AUDIT_MAX_BYTES = 64 * 1024 * 1024;
export const SVG_AUDIT_MAX_OBJECTS = 5_000;
const presentation = ["fill", "fill-rule", "clip-rule", "fill-opacity", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "opacity", "clip-path"];
const shape = ["id", "transform", ...presentation];
const numericAttrs = new Set(["d", "points", "transform", "gradientTransform", "viewBox", "x", "y", "x1", "x2", "y1", "y2", "cx", "cy", "rx", "ry", "r", "fx", "fy", "fr", "width", "height", "stroke-width", "stroke-miterlimit", "stroke-dasharray", "opacity", "fill-opacity", "stroke-opacity", "offset", "stop-opacity"]);
const attrs: Record<string, string[]> = {
  text: ["space", "font-family", "font-weight", "font-style", "font-size", "letter-spacing", "text-anchor", "fill", "transform"], tspan: ["x","y"],
  svg: ["width", "height", "viewBox", "version", "id", "x", "y", "preserveAspectRatio", ...presentation],
  g: [...shape, "data-part", "data-z", "data-part-id", "data-part-role", "data-part-hidden", "data-color-group", "data-parent-shoe", "data-layer"],
  path: [...shape, "d", "data-element", "data-role", "data-source-path", "data-lace-index", "data-over", "data-under"],
  defs: ["id"], title: ["id"], desc: ["id"], metadata: ["id"],
  linearGradient: ["id", "x1", "y1", "x2", "y2", "gradientUnits", "gradientTransform", "spreadMethod", "color-interpolation", "href"],
  radialGradient: ["id", "cx", "cy", "r", "fx", "fy", "fr", "gradientUnits", "gradientTransform", "spreadMethod", "color-interpolation", "href"],
  stop: ["offset", "stop-color", "stop-opacity"], clipPath: ["id", "clipPathUnits", "transform"],
  circle: [...shape, "cx", "cy", "r"], ellipse: [...shape, "cx", "cy", "rx", "ry"],
  rect: [...shape, "x", "y", "width", "height", "rx", "ry"], line: [...shape, "x1", "y1", "x2", "y2"],
  polyline: [...shape, "points"], polygon: [...shape, "points"],
};
function checkValue(name: string, value: string): void {
  // 结构标签只开放上表的精确名称；实体解码后检查，不将其当作CSS或外部引用。
  if (name.startsWith("data-")) {
    if (value.length > 256 || /[<>\u0000-\u001f\u007f-\u009f]/.test(value) || /url\s*\(/i.test(value)) throw Error(`属性${name}的结构标签值无效`);
    if (name === "data-lace-index" && (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))) throw Error("data-lace-index须为非负安全整数");
    if (name === "data-part-role" && !["base", "title", "logo", "decor", "text", "custom"].includes(value)) throw Error("data-part-role取值无效");
    if (name === "data-part-hidden" && value !== "true" && value !== "false") throw Error("data-part-hidden只允许true或false");
    // 空串表示没有交叉；非空时只允许空格分隔的ID，不解析为绘图引用。
    if ((name === "data-over" || name === "data-under") && value !== "" && !/^[\p{L}_][\p{L}\p{M}\p{N}_.-]*(?: +[\p{L}_][\p{L}\p{M}\p{N}_.-]*)*$/u.test(value)) throw Error(`属性${name}须为空格分隔的ID列表`);
  }
  if (name === "clip-rule" && value !== "nonzero" && value !== "evenodd") throw Error("clip-rule只允许nonzero或evenodd");
  if (name === "clipPathUnits" && value !== "userSpaceOnUse" && value !== "objectBoundingBox") throw Error("clipPathUnits只允许userSpaceOnUse或objectBoundingBox");
  if (name === "stroke-miterlimit" && (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value) || !Number.isFinite(Number(value)) || Number(value) < 1 || Number(value) > 64)) throw Error("stroke-miterlimit须为1..64单个有限无单位数");
  // DOM已解实体；不接受CSS反斜杠/控制字符，禁止任意外部协议。
  if (/[\\\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value) || /(?:[a-z][a-z0-9+.-]*\s*:|\/\/)/i.test(value)) throw new Error(`属性${name}含外部或异常引用`);
  if (/url\s*\(/i.test(value) && !/^url\(\s*#[A-Za-z_][\w.:-]*\s*\)$/i.test(value)) throw new Error("仅允许文档内url(#id)");
  if (name === "href" && !/^#[A-Za-z_][\w.:-]*$/.test(value)) throw new Error("href只允许文档内引用");
  if (name === "color-interpolation" && !["auto", "sRGB", "linearRGB"].includes(value.trim())) throw new Error("color-interpolation只允许auto、sRGB或linearRGB");
}
function parse(input: string): XMLDocument {
  if (typeof input !== "string" || !input.trim()) throw new Error("SVG为空");
  if (input.length > SVG_AUDIT_MAX_BYTES || new TextEncoder().encode(input).byteLength > SVG_AUDIT_MAX_BYTES) throw new Error("SVG超过体积预算");
  // 在解析前禁止DTD，避免先展开实体；这里只筛声明，XML语法交给原生解析器。
  if (/<!DOCTYPE|<!\[CDATA\[/i.test(input)) throw new Error("禁止DTD与CDATA");
  const doc = new DOMParser().parseFromString(input, "image/svg+xml");
  if (doc.getElementsByTagNameNS("*", "parsererror").length || doc.doctype) throw new Error("SVG不是良构XML");
  if (doc.documentElement.localName !== "svg" || doc.documentElement.namespaceURI !== SVG_NS) throw new Error("根元素必须是SVG命名空间的svg");
  const stack = [...doc.childNodes].map((node) => ({ node, depth: 0, metadata: false }));
  let count = 0;
  let numbers = 0, commands = 0, characters=0;
  const elements: Element[] = [], ids = new Map<string, Element>();
  const references: Array<{ from: Element; target: string; kind: string }> = [];
  while (stack.length) {
    const { node, depth, metadata } = stack.pop()!;
    if (depth > SVG_AUDIT_MAX_DEPTH || ++count > SVG_AUDIT_MAX_ELEMENTS) throw new Error("SVG结构超过预算");
    if (node.nodeType === Node.PROCESSING_INSTRUCTION_NODE) throw new Error("禁止处理指令");
    if (node.nodeType === Node.COMMENT_NODE) continue;
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.textContent?.trim() && !metadata && !["title", "desc", "text", "tspan"].includes(node.parentElement?.localName ?? "")) throw new Error("不允许绘图之外的文本");
      if(["text","tspan"].includes(node.parentElement?.localName??"")){
        characters += [...(node.textContent??"")].length;
        if(characters>16384)throw Error("SVG文字超过字符预算");
      }
      continue;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) throw new Error("不支持的XML节点");
    const el = node as Element;
    elements.push(el);
    const parent=el.parentElement?.localName;
    if((el.localName==="text" && parent!=="svg")||(el.localName==="tspan"&&parent!=="text")||(["text","tspan"].includes(parent??"")&&el.localName!=="tspan"))throw Error("文字层级无效");
    if (el.id) {
      if (ids.has(el.id)) throw new Error("SVG包含重复ID");
      ids.set(el.id, el);
    }
    const allowed = metadata ? [] : attrs[el.localName];
    if (metadata) {
      if (el.namespaceURI !== RDF_NS && el.namespaceURI !== DC_NS) throw new Error("metadata只允许RDF/DC元素");
    } else if (el.namespaceURI !== SVG_NS || !allowed) throw new Error(`不允许元素${el.tagName}`);
    for (const a of el.attributes) {
      if (a.namespaceURI === XMLNS_NS) {
        if (![SVG_NS, RDF_NS, DC_NS, XLINK_NS].includes(a.value)) throw new Error("不支持的命名空间");
        continue;
      }
      if (metadata) {
        if (a.namespaceURI !== RDF_NS || !["about", "resource"].includes(a.localName)) throw new Error("不允许的RDF属性");
      } else if (!allowed.includes(a.localName) || (a.namespaceURI && !(a.namespaceURI === XLINK_NS && a.localName === "href") && !(a.namespaceURI === "http://www.w3.org/XML/1998/namespace" && a.localName === "space" && el.localName === "text"))) throw new Error(`不允许属性${a.name}`);
      checkValue(a.localName, a.value);
      if(["text","tspan"].includes(el.localName)){
        const n=a.localName,v=a.value;
        const scalar=(x:string)=>/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(x)&&Number.isFinite(Number(x))&&Math.abs(Number(x))<=100000;
        if(n==="space"&&v!=="preserve"||n==="font-family"&&(!v||v.length>256||/[{}<>]/.test(v))||n==="font-style"&&!["normal","italic","oblique"].includes(v)||n==="text-anchor"&&!["start","middle","end"].includes(v)||n==="fill"&&!/^#[a-f0-9]{6}$/i.test(v))throw Error("文字属性值无效");
        if(["font-size","font-weight","letter-spacing","x","y"].includes(n)&&(!scalar(v)||(n==="font-size"&&Number(v)<=0)||(n==="font-weight"&&(Number(v)<1||Number(v)>1000))))throw Error("文字数值无效");
        if(n==="transform"){
          const matrix=/^matrix\(([^()]*)\)$/.exec(v),parts=matrix?.[1]?.trim().split(/[\s,]+/);
          if(!parts||parts.length!==6||!parts.every(scalar))throw Error("文字矩阵无效");
        }
      }
      if (numericAttrs.has(a.localName)) {
        for (const match of a.value.matchAll(/[+-]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][+-]?\d+)?/g)) {
          if (++numbers > 2_000_000 || !Number.isFinite(Number(match[0])) || Math.abs(Number(match[0])) > 10_000_000) throw new Error("SVG数值非有限或超过几何预算");
        }
        if (a.localName === "d") {
          for (const _ of a.value.matchAll(/[MmLlHhVvCcSsQqTtAaZz]/g)) {
            void _;
            if (++commands > 500_000) throw new Error("SVG路径命令超过预算");
          }
        }
      }
      const reference = a.localName === "href" ? a.value.slice(1) : /^url\(\s*#([A-Za-z_][\w.:-]*)\s*\)$/i.exec(a.value)?.[1];
      if (reference) references.push({ from: el, target: reference, kind: a.localName });
    }
    for (const child of el.childNodes) stack.push({ node: child, depth: depth + 1, metadata: metadata || el.localName === "metadata" });
  }
  const graph = new Map<Element, Element[]>();
  for (const el of elements) graph.set(el, [...el.children]);
  for (const ref of references) {
    const target = ids.get(ref.target);
    if (!target || (ref.kind === "clip-path" ? target.localName !== "clipPath" : !["linearGradient", "radialGradient"].includes(target.localName))) throw new Error("SVG内部引用无效");
    graph.get(ref.from)!.push(target);
  }
  // 包含关系与内部引用统一查环，防止gradient或clipPath间接递归。
  const colors = new Map<Element, number>();
  for (const el of elements) {
    if (colors.get(el) === 2) continue;
    const visiting: Array<{ el: Element; index: number }> = [{ el, index: 0 }];
    while (visiting.length) {
      if (visiting.length > SVG_AUDIT_MAX_DEPTH) throw new Error("SVG引用链超过预算");
      const top = visiting[visiting.length - 1]!;
      colors.set(top.el, 1);
      const next = graph.get(top.el)![top.index++];
      if (!next) { colors.set(top.el, 2); visiting.pop(); continue; }
      if (colors.get(next) === 1) throw new Error("SVG存在循环引用");
      if (colors.get(next) !== 2) visiting.push({ el: next, index: 0 });
    }
  }
  return doc;
}
export function auditSvg(input: string): SvgAuditResult {
  try {
    const doc = parse(input);
    // 完整审计后去除惰性说明元数据；不保留第三方隐藏属性或执行环境信息。
    for (const el of [...doc.getElementsByTagNameNS(SVG_NS, "metadata")]) el.remove();
    const walker = doc.createTreeWalker(doc, NodeFilter.SHOW_COMMENT);
    const comments: Node[] = [];
    while (walker.nextNode()) comments.push(walker.currentNode);
    for (const node of comments) node.parentNode?.removeChild(node);
    const svg = new XMLSerializer().serializeToString(doc.documentElement);
    parse(svg);
    return { ok: true, svg };
  } catch (error) { return { ok: false, reason: error instanceof Error ? error.message : String(error) }; }
}
/** 辅助检查，仅返回审计后的属性；权威选择几何来自原生usvg/共享图。 */
export function extractSvgObjects(input: string, max = SVG_AUDIT_MAX_OBJECTS): Array<Record<string, unknown>> {
  const audit = auditSvg(input);
  if (!audit.ok) return [];
  const doc = new DOMParser().parseFromString(audit.svg, "image/svg+xml");
  return [...doc.querySelectorAll("path,circle,ellipse,rect,line,polyline,polygon")].slice(0, Math.min(max, SVG_AUDIT_MAX_OBJECTS)).map((el, i) => ({
    id: el.id || `obj_${i}`, tag: el.localName, path: el.getAttribute("d") ?? undefined,
    fill: el.getAttribute("fill") ?? undefined, fillRule: el.getAttribute("fill-rule") ?? undefined,
    transform: el.getAttribute("transform") ?? undefined, stroke: el.getAttribute("stroke") ?? undefined,
    strokeWidth: el.getAttribute("stroke-width") ?? undefined, opacity: el.getAttribute("opacity") ?? undefined,
  }));
}
