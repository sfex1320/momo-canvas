import { smoothCursorAsset } from "./cursorSmooth.ts";
import type { CursorStyle, ThemeName } from "./types";

export const CURSOR_STYLES: { value: CursorStyle; label: string; description: string }[] = [
  { value: "system", label: "系统默认", description: "跟随系统指针" },
  { value: "ink", label: "曜石磨砂", description: "利落实心 · 银灰石墨" },
  { value: "fine", label: "精致线条", description: "轻盈线描 · 冰蓝细线" },
  { value: "paper", label: "叠纸折光", description: "几何折面 · 暖金纸感" },
  { value: "volume", label: "琉璃立体", description: "圆润曲面 · 淡紫琉璃" },
];
export const CURSOR_KINDS = ["default", "pointer", "context-menu", "help", "progress", "wait", "cell", "crosshair", "text", "vertical-text", "alias", "copy", "move", "no-drop", "not-allowed", "grab", "grabbing", "all-scroll", "col-resize", "row-resize", "n-resize", "e-resize", "s-resize", "w-resize", "ne-resize", "nw-resize", "se-resize", "sw-resize", "ew-resize", "ns-resize", "nesw-resize", "nwse-resize", "zoom-in", "zoom-out"] as const;
export type CursorKind = typeof CURSOR_KINDS[number];
export function normalizeCursorStyle(value: unknown): CursorStyle {
  // 首版三套像素风设置迁移到最接近的新设计。
  if (value === "tech" || value === "pixel") return "ink";
  if (value === "sketch") return "paper";
  if (value === "minimal") return "fine";
  return CURSOR_STYLES.some(s => s.value === value) ? value as CursorStyle : "system";
}
/** 构建时保留原选择器与优先级，只给原生语义增加可选皮肤。none/auto 不改。 */
export function themeCursorDeclaration(value: string): string {
  return CURSOR_KINDS.includes(value as CursorKind) ? `var(--momo-cursor-${value}, ${value})` : value;
}
/** 统一使用平滑指针；白色主题生成深色材质，深色主题保留亮色材质。 */
export function cursorAsset(style: Exclude<CursorStyle, "system">, kind: CursorKind, theme: ThemeName = "dark"): { url: string; x: number; y: number } {
  return smoothCursorAsset(style, kind, theme);
}
export function cursorCssValue(style: CursorStyle, kind: CursorKind, theme: ThemeName = "dark"): string {
  if (style === "system") return kind;
  const { url, x, y } = cursorAsset(style, kind, theme);
  return `url("${url}") ${x} ${y}, ${kind}`;
}
export function applyCursorStyle(value: unknown, root: HTMLElement = document.documentElement) {
  const style = normalizeCursorStyle(value);
  const valueTheme = root.getAttribute?.("data-theme");
  const theme: ThemeName = valueTheme === "light" || valueTheme === "black" ? valueTheme : "dark";
  root.setAttribute("data-cursor-style", style);
  for (const kind of CURSOR_KINDS) {
    if (style === "system") root.style?.removeProperty(`--momo-cursor-${kind}`);
    else root.style.setProperty(`--momo-cursor-${kind}`, cursorCssValue(style, kind, theme));
  }
}
