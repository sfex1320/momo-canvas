/** T0 原格式智能分流：拖入文件分类与原始 SVG 的直通/位图套壳/无效识别（纯模块，不依赖 store 与宿主）。 */
import { auditSvg, SVG_AUDIT_MAX_BYTES } from "./svgAudit";

const SVG_NS = "http://www.w3.org/2000/svg";
/** 可编辑矢量图元：与结构化矢量、PDF/AI 直通判定共用的最小集合 */
const PRIMITIVES = new Set(["path", "rect", "circle", "ellipse", "polygon", "polyline", "line", "text"]);
/** 原始文件里一旦出现就整体拒收的活动内容（不看它有没有被引用） */
const ACTIVE = new Set(["script", "style", "foreignObject", "iframe", "object", "embed", "audio", "video", "canvas", "handler", "animation", "animate", "animateMotion", "animateTransform", "set"]);
const NON_RENDERING = new Set(["defs", "clipPath", "mask", "pattern", "marker", "symbol", "metadata"]);

export type VectorDropKind = "svg" | "illustrator-native" | "raster" | "other";
export type RawSvgKind = "native-vector" | "raster-wrapper" | "invalid";
export type RawSvgInspection = {
  kind: RawSvgKind;
  /** 仅 native-vector 返回：经 auditSvg 净化后的序列化结果，可直接作为 source-svg 候选 */
  sanitizedSvg?: string;
  width?: number;
  height?: number;
  /** 原始文件里的可绘制对象数（矢量图元 + 位图 image） */
  elementCount?: number;
  hasText?: boolean;
  hasGradient?: boolean;
  /** 非直通时的中文原因（raster-wrapper 说明、invalid 拒收原因） */
  reason?: string;
};

const EXT_KIND: Record<string, VectorDropKind> = {
  svg: "svg",
  ai: "illustrator-native", pdf: "illustrator-native", eps: "illustrator-native", cdr: "illustrator-native",
  png: "raster", jpg: "raster", jpeg: "raster", webp: "raster", bmp: "raster", gif: "raster",
};
const MIME_KIND: Record<string, VectorDropKind> = {
  "image/svg+xml": "svg",
  "application/pdf": "illustrator-native", "application/postscript": "illustrator-native", "application/eps": "illustrator-native",
  "image/x-eps": "illustrator-native", "application/illustrator": "illustrator-native",
  "application/vnd.adobe.illustrator": "illustrator-native", "application/x-illustrator": "illustrator-native",
  "application/cdr": "illustrator-native", "application/x-cdr": "illustrator-native",
  "application/vnd.corel-draw": "illustrator-native", "image/x-coreldraw": "illustrator-native",
  "image/png": "raster", "image/jpeg": "raster", "image/pjpeg": "raster", "image/webp": "raster",
  "image/bmp": "raster", "image/x-ms-bmp": "raster", "image/gif": "raster",
};

/** 按扩展名优先、MIME 兜底判定拖入文件；两者都认不出返回 other。 */
export function classifyVectorDropFile(name: string, mime?: string): VectorDropKind {
  const ext = /\.([a-z0-9]+)$/i.exec((name ?? "").trim())?.[1]?.toLowerCase() ?? "";
  if (Object.prototype.hasOwnProperty.call(EXT_KIND, ext)) return EXT_KIND[ext];
  const type = (mime ?? "").split(";")[0]!.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(MIME_KIND, type) ? MIME_KIND[type] : "other";
}

const LENGTH_RE = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)(px|pt|pc|mm|cm|in)?$/i;
/** 绝对单位换算到用户单位（96dpi）；百分比/em 依赖外部环境，视为未给 */
const UNIT: Record<string, number> = { px: 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 };

function round(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}

function parseLength(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const match = LENGTH_RE.exec(raw.trim());
  if (!match) return undefined;
  const value = Number(match[1]) * UNIT[(match[2] ?? "px").toLowerCase()]!;
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

/** 宽高优先取 width/height 绝对长度；缺一边按 viewBox 比例补齐，都没有则退回 viewBox 用户单位。 */
function svgSize(root: Element): { width?: number; height?: number } {
  const parts = (root.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).filter(Boolean).map(Number);
  const vb = parts.length === 4 && parts.every(Number.isFinite) && parts[2]! > 0 && parts[3]! > 0
    ? { w: parts[2]!, h: parts[3]! } : undefined;
  let width = parseLength(root.getAttribute("width"));
  let height = parseLength(root.getAttribute("height"));
  if (vb) {
    if (width === undefined) width = height === undefined ? vb.w : (height * vb.w) / vb.h;
    if (height === undefined) height = (width * vb.h) / vb.w;
  }
  return {
    width: width !== undefined && Number.isFinite(width) ? round(width) : undefined,
    height: height !== undefined && Number.isFinite(height) ? round(height) : undefined,
  };
}

type Scan = { primitives: number; images: number; unsafe?: string };

/** 单遍扫描：数出真实矢量图元与位图 image，并抓出脚本/事件处理器。 */
function scan(doc: XMLDocument): Scan {
  const result: Scan = { primitives: 0, images: 0 };
  const inert = new Set<Element>();
  const all = doc.getElementsByTagName("*");
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if (ACTIVE.has(el.localName)) return { ...result, unsafe: `SVG 含活动内容 <${el.localName}>，已拒收` };
    if (NON_RENDERING.has(el.localName) || (el.parentElement && inert.has(el.parentElement))) inert.add(el);
    const vector = el.namespaceURI === SVG_NS && !inert.has(el);
    const bitmap = el.namespaceURI === SVG_NS && el.localName === "image";
    if (bitmap) {
      const href = el.getAttribute("href") ?? el.getAttributeNS("http://www.w3.org/1999/xlink", "href") ?? "";
      if (!/^data:image\/(?:png|jpeg|gif|webp|bmp);base64,[a-z0-9+/=\s]+$/i.test(href)) {
        return { ...result, unsafe: "位图套壳只接受内嵌位图数据" };
      }
      if (vector) result.images++;
    }
    else if (vector && PRIMITIVES.has(el.localName) && (el.localName !== "path" || (el.getAttribute("d") ?? "").trim())) result.primitives++;
    for (let j = 0; j < el.attributes.length; j++) {
      const attr = el.attributes[j]!;
      if (/^on/i.test(attr.name)) return { ...result, unsafe: `SVG 含事件脚本属性 ${attr.name}，已拒收` };
      if ((attr.localName === "href" && !bitmap && !attr.value.startsWith("#")) ||
        attr.localName === "style" || attr.name === "xml:base" ||
        (/url\s*\(/i.test(attr.value) && !/^url\(\s*#[\w.:-]+\s*\)$/i.test(attr.value))) {
        return { ...result, unsafe: "SVG 含外部引用或内联样式，已拒收" };
      }
      if (/^(javascript|vbscript):/i.test(attr.value.replace(/[\s\u0000-\u001f]/g, ""))) return { ...result, unsafe: "SVG 含脚本地址，已拒收" };
    }
  }
  return result;
}

/** 渐变只有被 fill/stroke 真正引用才计入（闲置在 defs 里的定义不参与渲染）。 */
function referencedGradient(doc: XMLDocument): boolean {
  const ids = new Set<string>();
  for (const el of Array.from(doc.querySelectorAll("linearGradient,radialGradient"))) if (el.id) ids.add(el.id);
  if (!ids.size) return false;
  const all = doc.getElementsByTagName("*");
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    for (let j = 0; j < el.attributes.length; j++) {
      const ref = /^url\(\s*["']?#([^"')\s]+)["']?\s*\)$/i.exec(el.attributes[j]!.value)?.[1];
      if (ref && ids.has(ref)) return true;
    }
  }
  return false;
}

function parseXml(text: string): XMLDocument | undefined {
  try {
    const doc = new DOMParser().parseFromString(text, "image/svg+xml");
    const root = doc.documentElement;
    if (doc.getElementsByTagNameNS("*", "parsererror").length || root.localName !== "svg" || root.namespaceURI !== SVG_NS) return undefined;
    return doc;
  } catch {
    return undefined;
  }
}

/**
 * 识别拖入的原始 SVG：真实矢量（可直通）/ 位图套壳（应走描摹）/ 无效（拒收）。
 * 净化只走 auditSvg 允许表；含脚本、外链、位图内嵌等一律不给净化产物。
 */
export function inspectRawSvg(svgText: string): RawSvgInspection {
  if (typeof svgText !== "string" || !svgText.trim()) return { kind: "invalid", reason: "SVG为空" };
  if (svgText.length > SVG_AUDIT_MAX_BYTES) return { kind: "invalid", reason: "SVG超过体积预算" };
  let bytes: number;
  try { bytes = new TextEncoder().encode(svgText).byteLength; } catch { bytes = svgText.length; }
  if (bytes > SVG_AUDIT_MAX_BYTES) return { kind: "invalid", reason: "SVG超过体积预算" };
  // 与 auditSvg 相同的前置防线：禁止 DTD，避免在分类阶段展开实体。
  if (/<!DOCTYPE|<!\[CDATA\[/i.test(svgText)) return { kind: "invalid", reason: "禁止DTD与CDATA" };
  // DOMParser 产出的 XML 文档不执行脚本、不加载资源，可安全用于原始内容的分类统计。
  const raw = parseXml(svgText);
  if (!raw) return { kind: "invalid", reason: "SVG不是良构XML或根元素不是svg" };
  if (raw.createTreeWalker(raw, NodeFilter.SHOW_PROCESSING_INSTRUCTION).nextNode()) return { kind: "invalid", reason: "禁止处理指令" };
  const scanResult = scan(raw);
  const base = { ...svgSize(raw.documentElement), elementCount: scanResult.primitives + scanResult.images };
  if (scanResult.unsafe) return { kind: "invalid", ...base, reason: scanResult.unsafe };
  if (scanResult.primitives === 0) {
    if (scanResult.images > 0) return { kind: "raster-wrapper", ...base, reason: "仅包含位图 <image>，没有可编辑的矢量路径" };
    return { kind: "invalid", ...base, reason: "SVG 中没有可绘制的矢量图元" };
  }
  const audit = auditSvg(svgText);
  if (!audit.ok) return { kind: "invalid", ...base, reason: audit.reason };
  // 净化可能剥掉 metadata 与注释，尺寸与特征以净化产物为准。
  const clean = new DOMParser().parseFromString(audit.svg, "image/svg+xml");
  return {
    kind: "native-vector",
    sanitizedSvg: audit.svg,
    ...svgSize(clean.documentElement),
    elementCount: scan(clean).primitives,
    hasText: clean.getElementsByTagNameNS(SVG_NS, "text").length > 0,
    hasGradient: referencedGradient(clean),
  };
}
