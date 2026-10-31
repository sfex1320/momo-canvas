import type { CursorKind } from "./cursorTheme";
import { catalogCursor } from "./cursorCatalog.ts";
export type CursorDesign = "ink" | "fine" | "paper" | "volume";
type Shape = { d: string; mark?: string; transform?: string; x?: number; y?: number };

// 四套独立轮廓。fine 张手/握手改编自 Lucide hand/hand-grab（ISC），许可证随应用发行。
const shapes: Record<CursorDesign, Record<string, Shape>> = {
  ink: {
    arrow: { d: "M5 3L25 18H16L21 27L17 29L12 20L6 26Z", x:5,y:3 },
    pointer: { d: "M11 17V5.5C11 2 15 2 15 5.5V13C16 11.5 19 12 19 14C21 12.8 23 14 23 16C26 15.5 27 17 26 21L25 25Q24 28 21 28H16Q13 28 11 25L6 18Q4 15 7 14Q9 14 11 17Z", mark:"M15 15V19M19 16V19M23 18V20",x:13,y:4 },
    grab: { d: "M9 16V8C9 5 13 5 13 8V5C13 2 17 2 17 5V7C17 4 21 4 21 7V10C21 7 25 7 25 10V19Q25 25 21 28H14Q11 27 9 24L4 18C2 15 5 13 7 15L9 17Z", mark:"M13 9V15M17 8V15M21 11V16",x:16,y:16 },
    grabbing: { d: "M8 16V12Q8 8 12 10Q13 6 17 9Q21 7 22 11Q26 10 26 15V21Q26 25 22 28H13Q10 27 8 24L4 19Q2 15 6 15Z",mark:"M12 12V16M17 11V16M22 13V17M8 18L14 20",x:16,y:17 },
    zoom: { d:"M20 18L28 25L25 28L18 21A10 10 0 1 1 20 18ZM19 12A7 7 0 1 0 5 12A7 7 0 1 0 19 12Z", x:12,y:12 },
    text: { d:"M10 4H22V6H17V26H22V28H10V26H15V6H10Z" },
    resize: { d:"M3 16L10 9V14H22V9L29 16L22 23V18H10V23Z" },
    cross: { d:"M14.5 4H17.5V14.5H28V17.5H17.5V28H14.5V17.5H4V14.5H14.5Z" },
    move: { d:"M16 3L21 8H18V14H24V11L29 16L24 21V18H18V24H21L16 29L11 24H14V18H8V21L3 16L8 11H14V8H11Z" },
    block: { d:"M28 16A12 12 0 1 1 4 16A12 12 0 1 1 28 16ZM25 16A9 9 0 1 0 7 16A9 9 0 1 0 25 16Z",mark:"M9 9L23 23" },
    wait: { d:"M8 4H24V7Q24 12 19 16Q24 20 24 25V28H8V25Q8 20 13 16Q8 12 8 7ZM11 7Q11 11 16 14Q21 11 21 7ZM11 25H21L16 20Z" },
  },
  fine: {
    arrow: { d:"M5 4L27 13L17 16L13 27Z", mark:"M17 16L5 4",x:5,y:4 },
    pointer: { d:"M12 17V5C12 2 16 2 16 5V15M16 12C16 9 20 9 20 12V16M20 14C20 11 24 11 24 14V17M24 16C24 13 28 13 28 16V21C28 26 24 29 19 29H17C14 29 12 27 10 24L5 18C3 15 6 13 8 15L12 19",x:14,y:3 },
    grab: { d:"M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15",transform:"translate(3.2 3.2) scale(1.05)",x:16,y:16 },
    grabbing: { d:"M18 11.5V9a2 2 0 0 0-2-2a2 2 0 0 0-2 2v1.4M14 10V8a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2M10 9.9V9a2 2 0 0 0-2-2a2 2 0 0 0-2 2v5M6 14a2 2 0 0 0-2-2a2 2 0 0 0-2 2M18 11a2 2 0 1 1 4 0v3a8 8 0 0 1-8 8h-4a8 8 0 0 1-8-8 2 2 0 1 1 4 0",transform:"translate(3.2 3.2) scale(1.05)",x:16,y:18 },
    zoom: { d:"M22 13A9 9 0 1 1 4 13A9 9 0 1 1 22 13M20 20L28 28",x:13,y:13 },
    text: { d:"M10 4H22M16 4V28M10 28H22" },
    resize: { d:"M4 16H28M10 10L4 16L10 22M22 10L28 16L22 22" },
    cross: { d:"M16 3V11M16 21V29M3 16H11M21 16H29M18 16A2 2 0 1 1 14 16A2 2 0 1 1 18 16" },
    move: { d:"M16 3V29M3 16H29M12 7L16 3L20 7M12 25L16 29L20 25M7 12L3 16L7 20M25 12L29 16L25 20" },
    block: { d:"M28 16A12 12 0 1 1 4 16A12 12 0 1 1 28 16M7.5 7.5L24.5 24.5" },
    wait: { d:"M28 16A12 12 0 1 1 4 16A12 12 0 1 1 28 16M16 8V16L21 19" },
  },
  paper: {
    arrow: { d:"M4 4L29 12L17 17L12 29Z",mark:"M4 4L17 17L12 29",x:4,y:4 },
    text: { d:"M8 5L16 3L24 5L17 7L18 25L24 27L16 29L8 27L14 25L15 7Z" },
    resize: { d:"M3 16L11 9L10 14L22 15L21 9L29 16L21 23L22 18L10 17L11 23Z",mark:"M3 16H29" },
    cross: { d:"M16 3L19 7L17 14L25 13L29 16L25 19L17 17L19 25L16 29L13 25L15 17L7 19L3 16L7 13L15 15L13 7Z" },
    move: { d:"M16 3L22 8L18 9L17 15L23 14L24 10L29 16L24 22L23 18L17 17L18 23L22 24L16 29L10 24L14 23L15 17L9 18L8 22L3 16L8 10L9 14L15 15L14 9L10 8Z" },
    block: { d:"M11 3H22L29 10V22L22 29H10L3 22V10ZM11 7L7 11V21L11 25H21L25 21V11L21 7Z",mark:"M8 8L24 24" },
    wait: { d:"M6 4H26L24 10L18 16L24 22L26 28H6L8 22L14 16L8 10ZM10 7L16 13L22 7ZM10 25H22L16 19Z",mark:"M6 4L18 16L6 28" },
  },
  volume: {
    arrow: { d:"M7 3C4 1 3 4 4 7L9 26C10 29 12 29 13 26L16 19L25 18C29 18 30 15 27 13Z",x:5,y:3 },
    text: { d:"M11 3H21Q24 3 24 5Q24 7 21 7H18V25H21Q24 25 24 27Q24 29 21 29H11Q8 29 8 27Q8 25 11 25H14V7H11Q8 7 8 5Q8 3 11 3Z" },
    resize: { d:"M4 14L9 9Q12 7 12 11V13H20V11Q20 7 23 9L28 14Q30 16 28 18L23 23Q20 25 20 21V19H12V21Q12 25 9 23L4 18Q2 16 4 14Z" },
    cross: { d:"M13 6C13 2 19 2 19 6V13H26C30 13 30 19 26 19H19V26C19 30 13 30 13 26V19H6C2 19 2 13 6 13H13Z" },
    move: { d:"M13 4Q16 1 19 4L21 7Q22 10 18 10V14H22Q22 10 25 11L28 14Q31 16 28 19L25 21Q22 22 22 18H18V22Q22 22 21 25L18 28Q16 31 13 28L11 25Q10 22 14 22V18H10Q10 22 7 21L4 18Q1 16 4 13L7 11Q10 10 10 14H14V10Q10 10 11 7Z" },
    block: { d:"M29 16A13 13 0 1 1 3 16A13 13 0 1 1 29 16ZM24 16A8 8 0 1 0 8 16A8 8 0 1 0 24 16Z",mark:"M9 9L23 23" },
    wait: { d:"M27 10C30 16 27 24 21 27C14 31 5 26 3 19C1 11 7 3 15 3C19 3 19 8 15 8C9 8 6 13 8 18C10 24 18 26 22 19C24 15 23 12 22 11C20 7 25 6 27 10Z" },
  },
};

/** 语义映射共享，但每个风格的轮廓独立，防止再次退化成换色。 */
export function cursorShape(style: CursorDesign, kind: CursorKind): Shape & { x: number; y: number; line: boolean } {
  const catalog = catalogCursor(style, kind);
  if (catalog) return { d: catalog.geometry, x: catalog.x, y: catalog.y, line: catalog.library === "tabler" };
  const family = kind === "pointer" || kind === "grab" || kind === "grabbing" ? kind
    : kind.startsWith("zoom") ? "zoom" : kind.includes("text") ? "text" : kind.endsWith("resize") ? "resize"
    : ["crosshair", "cell"].includes(kind) ? "cross" : ["move", "all-scroll"].includes(kind) ? "move"
    : ["not-allowed", "no-drop"].includes(kind) ? "block" : ["wait", "progress"].includes(kind) ? "wait" : "arrow";
  const shape = { x:16, y:16, ...shapes[style][family], line:style === "fine" };
  if (family === "zoom") {
    const cx = shape.x, cy = shape.y;
    shape.mark = `M${cx - 3} ${cy}H${cx + 3}${kind === "zoom-in" ? `M${cx} ${cy - 3}V${cy + 3}` : ""}`;
  }
  if (kind === "vertical-text") shape.transform = "rotate(90 16 16)";
  if (family === "resize") {
    const angle = /^(ns|row|n|s)-/.test(kind) ? 90 : /^(nesw|ne|sw)-/.test(kind) ? -45 : /^(nwse|nw|se)-/.test(kind) ? 45 : 0;
    shape.transform = `rotate(${angle} 16 16)`;
  }
  if (["copy", "alias", "help", "context-menu"].includes(kind)) {
    shape.mark = kind === "copy" ? "M23 20V28M19 24H27" : kind === "help" ? "M22 20C22 17 28 17 28 20C28 22 25 22 25 24M25 27V27.2" : kind === "alias" ? "M20 28V23H28M25 20L28 23L25 26" : "M21 20H28M21 24H28M21 28H28";
  }
  return shape;
}
