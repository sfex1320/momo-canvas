import { cursorShape } from "./cursorShapes.ts";
import { catalogCursor } from "./cursorCatalog.ts";
import type { ThemeName } from "./types";
import type { CursorKind } from "./cursorTheme";

/** 平滑轮廓与材质分离；四套独立轮廓固定热点，不受纸层和高光偏移影响。 */
export function smoothCursorAsset(style: "ink" | "fine" | "paper" | "volume", kind: CursorKind, theme: ThemeName = "dark") {
  const light = theme === "light";
  const catalog = catalogCursor(style, kind);
  if (catalog) {
    const outline = catalog.library === "tabler";
    const color = outline ? (light ? "#913757" : "#f5dcc5") : (light ? "#514394" : "#dbd7ff");
    const scale = outline ? 28 / 24 : 28 / 256;
    // 整体等比缩放，保留素材手型；轻阴影不改变点击热点。
    const paint = outline ? 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"' : 'fill="currentColor"';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" shape-rendering="geometricPrecision" data-cursor-source="${catalog.library}"><defs><filter id="shadow" x="-25%" y="-25%" width="150%" height="160%" color-interpolation-filters="sRGB"><feDropShadow dx="0" dy=".65" stdDeviation=".55" flood-color="#16213b" flood-opacity=".3"/></filter></defs><g filter="url(#shadow)"><g transform="translate(2 2) scale(${scale})" color="${color}" ${paint}>${catalog.body}</g></g></svg>`;
    return { url: `data:image/svg+xml,${encodeURIComponent(svg)}`, x: catalog.x, y: catalog.y };
  }
  const { d, mark = "", transform = "", x, y, line } = cursorShape(style, kind);
  // 固定本地材质色是指针插画色，控件本身仍走应用主题令牌。
  const ink = light ? (style === "ink" ? "#050505" : style === "fine" ? "#12336f" : style === "paper" ? "#621d40" : "#33216e") : style === "fine" || style === "ink" ? "#344054" : style === "paper" ? "#786151" : "#54549a";
  const strokeColor = line ? (light ? "#2455a8" : "#d4e6ff") : ink;
  const externalMark = kind.startsWith("zoom") || ["copy", "alias", "help", "context-menu", "not-allowed", "no-drop"].includes(kind);
  const detailInk = externalMark ? (light ? strokeColor : "#edf4ff") : line ? strokeColor : style === "paper" ? (light ? "#641c3b" : "#8f7767") : light ? "#f4f7fc" : ink;
  const bodyColors = light ? ["#5676e4", "#4056bb", "#6839aa", "#392073"] : ["#ffffff", "#d5f3ff", "#aaa4fa", "#7066c7"];
  const fill = line ? "none" : style === "ink" ? (light ? "#121212" : "#b8c7d8") : style === "fine" ? (light ? "#2455a8" : "#fcfdff") : style === "paper" ? (light ? "#a33862" : "#fff5e6") : "url(#body)";
  const defs = `<defs><clipPath id="face"><path d="${d}" fill-rule="evenodd"/></clipPath><linearGradient id="body" x1="0" y1="0" x2="0.85" y2="1"><stop stop-color="${bodyColors[0]}"/><stop offset=".28" stop-color="${bodyColors[1]}"/><stop offset=".62" stop-color="${bodyColors[2]}"/><stop offset="1" stop-color="${bodyColors[3]}"/></linearGradient><linearGradient id="shine" x2="0.5" y2="1"><stop stop-color="#ffffff" stop-opacity="${light ? ".2" : ".9"}"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></linearGradient></defs>`;
  const layer = style === "fine" || style === "ink" ? "" : `<path d="${d}" transform="translate(${style === "paper" ? "1 1.5" : ".6 1.1"})" fill="${style === "paper" ? "#cbbadc" : "#635992"}" fill-rule="evenodd" stroke="${style === "paper" ? "#b4a1c7" : "#635992"}" stroke-width="1"/>`;
  const material = style === "paper"
    ? `<g clip-path="url(#face)"><path d="M4 2L17 18L9 31H34V0Z" fill="${light ? "#762044" : "#e4d1b8"}"/><path d="M4 2L17 18L31 13V0Z" fill="${light ? "#c25c82" : "#fffdf7"}"/><path d="M4 2L17 18L9 31" fill="none" stroke="${light ? "#641c3b" : "#ae9780"}" stroke-width=".65"/><path d="M5 2.5L17.8 18.1" stroke="#ffffff" stroke-width=".7"/></g>`
    : style === "volume" ? `<g clip-path="url(#face)"><path d="M2 2H30L3 24Z" fill="url(#shine)"/><path d="${d}" transform="translate(.6 .6)" fill="none" stroke="#ffffff" stroke-opacity="${light ? ".35" : ".7"}" stroke-width="1.7"/></g>` : "";
  // 双层矢量阴影压在白色轮廓下，浅底靠阴影、深底靠白边；不放大画布或移动热点。
  const shadow = `<g data-cursor-shadow="true" fill="${line ? "none" : "#101827"}" stroke="#101827" fill-rule="evenodd"><path d="${d}" transform="translate(.3 .6)" stroke-width="${line ? "3.3" : "4.7"}" opacity="${line ? ".12" : ".2"}"/><path d="${d}" transform="translate(.65 .9)" stroke-width="${line ? "2.8" : "3.9"}" opacity="${line ? ".26" : ".55"}"/></g>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" shape-rendering="geometricPrecision">${defs}<g transform="${transform}" stroke-linejoin="round" stroke-linecap="round">${shadow}${layer}<path d="${d}" fill="${fill}" fill-rule="evenodd" stroke="#ffffff" stroke-width="${line ? "3.2" : light ? "1.8" : "3"}"/><path d="${d}" fill="${fill}" fill-rule="evenodd" stroke="${strokeColor}" stroke-width="${line ? "1.8" : ".9"}"/>${material}<path d="${mark}" fill="none" stroke="${detailInk}" stroke-width="1.5"/></g></svg>`;
  return { url: `data:image/svg+xml,${encodeURIComponent(svg)}`, x, y };
}
