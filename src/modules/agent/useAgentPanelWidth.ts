import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

const MIN_WIDTH = 320;
const MAX_WIDTH = 720;
const CANVAS_SPACE = 240;

/** 保留一小块画布；极窄窗口优先把助手完整放进窗口。缩窗不覆盖记住的宽度。 */
export function agentPanelWidthLimit(viewport: number): number {
  return Math.max(0, Math.min(MAX_WIDTH, viewport, Math.max(MIN_WIDTH, viewport - CANVAS_SPACE)));
}

export function useAgentPanelWidth(panelRef: RefObject<HTMLDivElement | null>, savedWidth: number, save: (width: number) => void) {
  const [limit, setLimit] = useState(() => agentPanelWidthLimit(typeof window === "undefined" ? 1280 : window.innerWidth));
  const [preview, setPreview] = useState<number | null>(null);
  const width = Math.min(limit, Math.max(MIN_WIDTH, savedWidth));
  const drag = useRef<{ pointerId: number; x: number; width: number; next: number; handle: HTMLDivElement } | null>(null);
  const frame = useRef(0);
  const clamp = (value: number) => Math.round(Math.min(limit, Math.max(Math.min(MIN_WIDTH, limit), value)));

  useLayoutEffect(() => {
    if (!panelRef.current) return;
    const measure = () => {
      const parent = panelRef.current?.parentElement;
      setLimit(agentPanelWidthLimit(Math.min(window.innerWidth, parent?.clientWidth || window.innerWidth)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (panelRef.current?.parentElement) observer.observe(panelRef.current.parentElement);
    window.addEventListener("resize", measure);
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, [panelRef]);

  useEffect(() => () => {
    if (frame.current) cancelAnimationFrame(frame.current);
    const current = drag.current;
    drag.current = null;
    if (current?.handle.hasPointerCapture(current.pointerId)) current.handle.releasePointerCapture(current.pointerId);
  }, []);


  const finish = (pointerId: number, commit: boolean) => {
    const current = drag.current;
    if (!current || current.pointerId !== pointerId) return;
    drag.current = null;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    setPreview(null);
    if (commit) save(Math.max(MIN_WIDTH, clamp(current.next)));
    if (current.handle.hasPointerCapture(pointerId)) current.handle.releasePointerCapture(pointerId);
  };

  return {
    style: { "--agent-w": `${preview === null ? width : clamp(preview)}px` } as CSSProperties,
    separator: {
      role: "separator",
      "aria-label": "调整助手宽度",
      "aria-orientation": "vertical" as const,
      "aria-valuemin": Math.min(MIN_WIDTH, limit),
      "aria-valuemax": limit,
      "aria-valuenow": preview === null ? width : clamp(preview),
      tabIndex: 0,
      "data-resizing": preview !== null ? "true" : undefined,
      title: "拖动调整宽度，双击恢复；方向键微调",
      onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0 || drag.current) return;
        e.preventDefault();
        // 鼠标不继承此前输入框的可见焦点；键盘仍通过 Tab 聚焦。
        e.currentTarget.blur();
        setPreview(width);
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { pointerId: e.pointerId, x: e.clientX, width, next: width, handle: e.currentTarget };
      },
      onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
        const current = drag.current;
        if (!current || current.pointerId !== e.pointerId) return;
        current.next = clamp(current.width + current.x - e.clientX);
        if (!frame.current) frame.current = requestAnimationFrame(() => {
          frame.current = 0;
          if (drag.current) setPreview(drag.current.next);
        });
      },
      onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => finish(e.pointerId, true),
      onPointerCancel: (e: React.PointerEvent<HTMLDivElement>) => finish(e.pointerId, false),
      onLostPointerCapture: (e: React.PointerEvent<HTMLDivElement>) => finish(e.pointerId, false),
      onDoubleClick: () => save(400),
      onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
        const delta = e.shiftKey ? 40 : 10;
        const next = e.key === "ArrowLeft" ? width + delta : e.key === "ArrowRight" ? width - delta : e.key === "Home" ? MIN_WIDTH : e.key === "End" ? limit : undefined;
        if (next === undefined) return;
        e.preventDefault();
        e.stopPropagation();
        save(Math.max(MIN_WIDTH, clamp(next)));
      },
    },
  };
}
