import type { CursorKind } from "./cursorTheme";
export type CursorDesign = "ink" | "fine" | "paper" | "volume";

type Shape = { d: string; mark?: string; transform?: string; x?: number; y?: number };

// 四套原创轮廓；点击、张手、握住分别绘制，拖动前后共用掌心热点。
const shapes: Record<CursorDesign, Record<string, Shape>> = {
  ink: {
    arrow: { d: "M5 3L24 17H15L20 26L16 28L11 19L5 25Z", x:5, y:3 },
    pointer: { d: "M11 17V5Q11 3 13 3Q15 3 15 5V12Q19 10 20 14Q24 12 25 16Q28 16 27 20L25 25Q24 28 21 28H15Q12 28 10 25L5 18Q3 15 6 14Q8 14 11 17Z", mark:"M15 15V19M20 16V20M24 18V21", x:13, y:3 },
    grab: { d: "M9 16V8Q9 6 11 6Q13 6 13 8V5Q13 3 15 3Q17 3 17 5V7Q17 5 19 5Q21 5 21 7V10Q21 8 23 8Q25 8 25 10V19Q25 25 21 28H14Q11 27 9 24L4 18Q2 15 5 14Q7 14 9 16Z", mark:"M13 10V16M17 9V16M21 12V17", x:16, y:16 },
    grabbing: { d: "M8 16V12Q8 9 12 10Q13 7 17 9Q21 7 22 11Q26 10 26 15V21Q26 25 22 28H13Q10 27 8 24L4 19Q2 15 6 15Z", mark:"M12 13V17M17 12V17M22 14V18M8 19L14 21", x:16, y:16 },
    zoom: { d:"M20 18L28 25L25 28L18 20A10 10 0 1 1 20 18ZM19 12A7 7 0 1 0 5 12A7 7 0 1 0 19 12Z", x:12, y:12 },
    text: { d:"M10 4H22V6H17V26H22V28H10V26H15V6H10Z" },
    resize: { d:"M3 16L10 9V14H22V9L29 16L22 23V18H10V23Z" },
    cross: { d:"M15 4H17V15H28V17H17V28H15V17H4V15H15Z" },
    move: { d:"M16 3L21 8H18V14H24V11L29 16L24 21V18H18V24H21L16 29L11 24H14V18H8V21L3 16L8 11H14V8H11Z" },
    block: { d:"M28 16A12 12 0 1 1 4 16A12 12 0 1 1 28 16ZM25 16A9 9 0 1 0 7 16A9 9 0 1 0 25 16Z", mark:"M9 9L23 23" },
    wait: { d:"M8 4H24V7Q24 12 19 16Q24 20 24 25V28H8V25Q8 20 13 16Q8 12 8 7ZM11 7Q11 11 16 14Q21 11 21 7ZM11 25H21L16 20Z" },
  },
  fine: {
    arrow: { d:"M6 4L26 13L17 16L13 26Z", mark:"M6 4L17 16", x:6, y:4 },
    pointer: { d:"M12 18V5Q12 3 14 3Q16 3 16 5V12Q16 10 18 10Q20 10 20 12V14Q20 12 22 12Q24 12 24 14V17Q24 15 26 15Q28 15 28 17V21Q28 28 21 28H17Q13 28 10 24L5 18Q3 16 5 14.5Q7 13 9 15Z", mark:"M16 14V18M20 16V19M24 18V20", x:14, y:3 },
    grab: { d:"M8 17L6 9Q5.5 7 7.5 6.5Q9.5 6 10 8L11 13L10 5Q10 3 12 3Q14 3 14 5L15 12V4Q15 2 17 2Q19 2 19 4V13L20 7Q20.5 5 22.5 5.5Q24.5 6 24 8L23 19Q23 25 19 28H14Q11 27 9 24L5 20Q3 18 5 16Q6.5 15 8 17Z", mark:"M11 20Q15 17 19 19", x:16, y:16 },
    grabbing: { d:"M7 17V13Q7 10 11 11Q11 8 15 9Q18 7 20 11Q24 9 25 13V20Q25 26 20 28H13Q9 27 7 23L4 19Q3 16 5 15Q6 15 7 17Z", mark:"M11 13V17M15 12V17M20 13V18M8 20L13 22", x:16, y:16 },
    zoom: { d:"M22 13A9 9 0 1 1 4 13A9 9 0 1 1 22 13M20 20L28 28", x:13, y:13 },
    text: { d:"M11 4H21M16 4V28M11 28H21" },
    resize: { d:"M4 16H28M10 10L4 16L10 22M22 10L28 16L22 22" },
    cross: { d:"M16 4V11M16 21V28M4 16H11M21 16H28M17 16H15" },
    move: { d:"M16 4V28M4 16H28M12 8L16 4L20 8M12 24L16 28L20 24M8 12L4 16L8 20M24 12L28 16L24 20" },
    block: { d:"M27 16A11 11 0 1 1 5 16A11 11 0 1 1 27 16M8 8L24 24" },
    wait: { d:"M27 16A11 11 0 1 1 5 16A11 11 0 1 1 27 16M16 8V16L21 19" },
  },
  paper: {
    arrow: { d:"M4 4L28 12L17 17L12 28Z", mark:"M4 4L17 17L12 28", x:4, y:4 },
    pointer: { d:"M10 18V5L12 3L15 5V12L18 11L21 14L24 13L27 17L26 24L22 28H14L10 25L4 17L6 14Z", mark:"M15 14V20L22 28M21 16V21M24 18V22M6 16L14 24", x:12, y:3 },
    grab: { d:"M8 17L6 8L9 6L12 14L11 4L14 3L16 13L17 4L20 5V14L23 8L26 10L24 22L20 28H13L9 24L3 18L5 15Z", mark:"M8 17L14 22L20 28M14 22L24 18M12 14L16 16L20 14", x:16, y:16 },
    grabbing: { d:"M8 17V12L11 10L14 11L17 9L21 12L24 11L27 15L25 24L21 28H13L9 25L4 19L5 15Z", mark:"M11 13L12 18M16 12L17 18M22 14V19M8 19L15 22L21 28", x:16, y:16 },
    zoom: { d:"M8 3H17L23 9V17L20 20L28 25L25 28L17 22H8L3 17V8ZM9 6L6 9V16L9 19H16L20 16V10L16 6Z", mark:"M20 20L25 25", x:13, y:13 },
    text: { d:"M8 5L16 3L24 5L18 7V25L24 27L16 29L8 27L14 25V7Z", mark:"M16 7V25" },
    resize: { d:"M3 16L11 9L10 14H22L21 9L29 16L21 23L22 18H10L11 23Z", mark:"M3 16H29" },
    cross: { d:"M16 3L18 6V14H26L29 16L26 18H18V26L16 29L14 26V18H6L3 16L6 14H14V6Z", mark:"M16 3V29M3 16H29" },
    move: { d:"M16 3L22 8L18 9V14H23L24 10L29 16L24 22L23 18H18V23L22 24L16 29L10 24L14 23V18H9L8 22L3 16L8 10L9 14H14V9L10 8Z", mark:"M16 3V29M3 16H29" },
    block: { d:"M11 4H21L28 11V21L21 28H11L4 21V11ZM12 7L7 12V20L12 25H20L25 20V12L20 7Z", mark:"M9 9L23 23" },
    wait: { d:"M6 4H26L23 10L18 16L23 22L26 28H6L9 22L14 16L9 10ZM11 7L16 13L21 7ZM11 25H21L16 19Z", mark:"M6 4L18 16L6 28" },
  },
  volume: {
    arrow: { d:"M5 4Q4 3.5 4.5 6L9 25Q10 28 12 25L16 18L24 17Q28 16 25 14Z", x:5, y:4 },
    pointer: { d:"M11 17V6C11 2 17 2 17 6V12C19 10 22 11 22 14C25 12 28 15 27 18V21C27 26 24 29 19 29H16C12 29 10 26 8 23L4.5 18C2 14 7 12 9 15Z", mark:"M17 16V20M22 17V21", x:14, y:3 },
    grab: { d:"M8 17V9C8 5 13 5 13 9V6C13 2 18 2 18 6V9C18 5 23 6 23 10V12C23 9 28 10 27 14L26 20C26 26 23 29 18 29H15C11 29 9 26 7 23L4 19C1 15 6 12 8 17Z", mark:"M13 12V17M18 12V17M23 15V18", x:16, y:16 },
    grabbing: { d:"M8 17V14C8 10 12 9 14 12C14 8 19 8 20 12C23 9 27 12 27 16V21C27 26 24 29 19 29H15C10 29 8 26 6 23L4 20C2 16 6 14 8 17Z", mark:"M14 14V18M20 14V18M8 20Q11 20 14 23", x:16, y:16 },
    zoom: { d:"M21 17L28 25Q30 28 27 29Q26 29 25 28L17 21A9 9 0 1 1 21 17ZM19 13A6 6 0 1 0 7 13A6 6 0 1 0 19 13Z", x:13, y:13 },
    text: { d:"M11 4H21Q24 4 24 6Q24 8 21 8H18V24H21Q24 24 24 26Q24 28 21 28H11Q8 28 8 26Q8 24 11 24H14V8H11Q8 8 8 6Q8 4 11 4Z" },
    resize: { d:"M4 14L9 9Q12 7 12 11V13H20V11Q20 7 23 9L28 14Q30 16 28 18L23 23Q20 25 20 21V19H12V21Q12 25 9 23L4 18Q2 16 4 14Z" },
    cross: { d:"M14 6C14 3 18 3 18 6V14H26C29 14 29 18 26 18H18V26C18 29 14 29 14 26V18H6C3 18 3 14 6 14H14Z" },
    move: { d:"M14 4Q16 2 18 4L21 7Q23 10 18 10V14H22Q22 9 25 11L28 14Q30 16 28 18L25 21Q22 23 22 18H18V22Q23 22 21 25L18 28Q16 30 14 28L11 25Q9 22 14 22V18H10Q10 23 7 21L4 18Q2 16 4 14L7 11Q10 9 10 14H14V10Q9 10 11 7Z" },
    block: { d:"M28 16A12 12 0 1 1 4 16A12 12 0 1 1 28 16ZM24 16A8 8 0 1 0 8 16A8 8 0 1 0 24 16Z", mark:"M9 9L23 23" },
    wait: { d:"M26 10C29 16 26 23 21 26C14 30 6 26 4 19C2 12 7 4 15 4C19 4 19 8 15 8C10 8 6 13 8 18C10 24 18 25 22 19C24 15 23 13 22 12C20 8 24 7 26 10Z" },
  },
};

/** 只共享语义映射和变换，不共享四套基础轮廓。 */
export function cursorShape(style: CursorDesign, kind: CursorKind): Shape & { x: number; y: number; line: boolean } {
  const family = kind === "pointer" || kind === "grab" || kind === "grabbing" ? kind
    : kind.startsWith("zoom") ? "zoom" : kind === "text" || kind === "vertical-text" ? "text" : kind.endsWith("resize") ? "resize"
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
  return shape;
}
