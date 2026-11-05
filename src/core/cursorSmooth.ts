import { cursorShape } from "./cursorShapes.ts";
import type { ThemeName } from "./types";
import type { CursorKind } from "./cursorTheme";

/** 本地指针插画使用固定材质色；设置控件仍使用应用令牌。 */
const palettes = {
  ink: { light:["#252b35", "#252b35", "#252b35", "#ffffff", "#ffffff"], dark:["#e4e9ef", "#e4e9ef", "#e4e9ef", "#111923", "#111923"] },
  fine: { light:["#204c82", "#204c82", "#204c82", "#ffffff", "#204c82"], dark:["#c2e3ff", "#c2e3ff", "#c2e3ff", "#111923", "#c2e3ff"] },
  paper: { light:["#7c384d", "#a55165", "#57293c", "#ffffff", "#fbe4dc"], dark:["#f4dfbd", "#fff3db", "#cba87f", "#251e24", "#75543e"] },
  volume: { light:["#423978", "#6663a5", "#302957", "#ffffff", "#e7e8ff"], dark:["#c9c5f4", "#eff5ff", "#9b95d3", "#201d39", "#514771"] },
} as const;

const badges: Partial<Record<CursorKind, string>> = {
  copy: "M24 20V28M20 24H28",
  alias: "M20 28V23H28M25 20L28 23L25 26",
  help: "M21 21C21 17 28 17 28 21C28 23 24.5 23 24.5 25M24.5 28V28.1",
  "context-menu": "M21 20H28M21 24H28M21 28H28",
};

/** 轮廓、材质与热点独立；不偏移主体，不使用模糊阴影或动画。 */
export function smoothCursorAsset(style: "ink" | "fine" | "paper" | "volume", kind: CursorKind, theme: ThemeName = "dark") {
  const { d, mark = "", transform = "", x, y, line } = cursorShape(style, kind);
  const [body, top, bottom, edge, detail] = palettes[style][theme === "light" ? "light" : "dark"];
  const filled = style === "volume" ? "url(#body)" : line ? "none" : body;
  const defs = style === "paper" || style === "volume"
    ? `<defs><clipPath id="face"><path d="${d}" fill-rule="evenodd"/></clipPath><linearGradient id="body" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs>` : "";
  // 折面只在本体内着色；圆润材质用单次渐变与窄高光，避免糊边。
  const material = style === "paper"
    ? `<g clip-path="url(#face)"><path d="M2 2L16 17L30 2Z" fill="${top}"/><path d="M16 17L30 10V30H7Z" fill="${bottom}" opacity=".5"/></g>`
    : style === "volume" ? `<path d="${d}" clip-path="url(#face)" fill="none" stroke="${top}" stroke-width="1.2"/>` : "";
  const badge = badges[kind];
  const externalMark = kind.startsWith("zoom") || kind === "not-allowed" || kind === "no-drop";
  const badgeSvg = badge ? `<path d="${badge}" fill="none" stroke="${edge}" stroke-width="4.5"/><path d="${badge}" fill="none" stroke="${body}" stroke-width="1.7"/>` : "";
  const markEdge = externalMark || line ? `<path d="${mark}" fill="none" stroke="${edge}" stroke-width="3"/>` : "";
  // 反差描边适应画布中的异色内容；几何与热点不随主题变化。
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" shape-rendering="geometricPrecision" data-cursor-design="${style}" data-cursor-source="momo"><g stroke-linejoin="round" stroke-linecap="round">${defs}<g transform="${transform}"><path d="${d}" fill="${line ? "none" : edge}" fill-rule="evenodd" stroke="${edge}" stroke-width="${line ? "3.4" : "2.4"}"/><path d="${d}" fill="${filled}" fill-rule="evenodd" stroke="${line ? body : bottom}" stroke-width="${line ? "1.6" : ".8"}"/>${material}${markEdge}<path d="${mark}" fill="none" stroke="${externalMark ? body : detail}" stroke-width="${style === "paper" && !externalMark ? "1" : "1.4"}"/></g>${badgeSvg}</g></svg>`;
  return { url: `data:image/svg+xml,${encodeURIComponent(svg)}`, x, y };
}
