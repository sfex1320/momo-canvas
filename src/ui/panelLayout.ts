/** 侧栏的实际 DOM 显隐通知；按需加载完成后也能重新收集避让边界。 */
export const CANVAS_PANEL_LAYOUT_EVENT = "momo:canvas-panel-layout";

export function notifyCanvasPanelLayout() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CANVAS_PANEL_LAYOUT_EVENT));
}
