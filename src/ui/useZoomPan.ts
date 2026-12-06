import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { MouseEvent, PointerEvent } from "react";

const fitted = { scale: 1, tx: 0, ty: 0 };

export function useZoomPan({ resetKey, enabled = true, keyboard = "zoom" }: {
  resetKey: string | null;
  enabled?: boolean;
  keyboard?: "zoom" | "reset";
}) {
  const [view, setView] = useState(fitted);
  // Continuous wheel events can arrive before React paints the previous transform.
  const current = useRef(fitted);
  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const dragRef = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);

  const apply = useCallback((scale: number, tx: number, ty: number) => {
    const image = imgRef.current;
    if (!image) return;
    // Keep the fitted image footprint covered when enlarged, including on a letterboxed stage.
    const limitX = image.offsetWidth * Math.abs(scale - 1) / 2;
    const limitY = image.offsetHeight * Math.abs(scale - 1) / 2;
    current.current = { scale, tx: Math.min(limitX, Math.max(-limitX, tx)), ty: Math.min(limitY, Math.max(-limitY, ty)) };
    setView(current.current);
  }, []);
  const fit = useCallback(() => {
    current.current = fitted;
    setView(fitted);
    dragRef.current = null;
  }, []);
  useLayoutEffect(fit, [resetKey, fit]);

  const zoomBy = useCallback((factor: number, clientX?: number, clientY?: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const previous = current.current;
    const scale = Math.min(10, Math.max(0.5, previous.scale * factor));
    const ratio = scale / previous.scale;
    // CSS centers the untransformed image and scales around its center.
    const x = clientX === undefined ? 0 : clientX - rect.left - rect.width / 2;
    const y = clientY === undefined ? 0 : clientY - rect.top - rect.height / 2;
    apply(scale, x + (previous.tx - x) * ratio, y + (previous.ty - y) * ratio);
  }, [apply]);

  const onWheel = useCallback((event: WheelEvent) => {
    event.preventDefault();
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stageRef.current?.clientHeight || 800 : 1);
    zoomBy(Math.pow(1.2, -Math.max(-480, Math.min(480, pixels)) / 120), event.clientX, event.clientY);
  }, [zoomBy]);
  const onPointerDown = (e: PointerEvent) => {
    if (current.current.scale === 1 || e.button !== 0) return;
    dragRef.current = { x: e.clientX, y: e.clientY, tx: current.current.tx, ty: current.current.ty };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent) => {
    const d = dragRef.current;
    const image = imgRef.current, stage = stageRef.current;
    if (!d || !image || !stage) return;
    const scale = current.current.scale;
    // A fitted image may have margins. Allow an anchored zoom there, without
    // introducing extra blank space when the user subsequently drags the image.
    const maxX = Math.max(Math.abs(d.tx), (image.offsetWidth * scale - stage.clientWidth) / 2);
    const maxY = Math.max(Math.abs(d.ty), (image.offsetHeight * scale - stage.clientHeight) / 2);
    apply(scale, Math.max(-maxX, Math.min(maxX, d.tx + e.clientX - d.x)),
      Math.max(-maxY, Math.min(maxY, d.ty + e.clientY - d.y)));
  };
  const onPointerUp = () => { dragRef.current = null; };
  const onDoubleClick = (e: MouseEvent) => {
    if (current.current.scale !== 1) fit();
    else zoomBy(3, e.clientX, e.clientY);
  };
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target;
      if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey ||
        target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (e.key === "0") { e.preventDefault(); fit(); }
      else if (keyboard === "zoom" && (e.key === "+" || e.key === "=")) { e.preventDefault(); zoomBy(1.2); }
      else if (keyboard === "zoom" && e.key === "-") { e.preventDefault(); zoomBy(1 / 1.2); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, keyboard, fit, zoomBy]);

  return { ...view, zoomed: view.scale !== 1, stageRef, imgRef, fit, zoomBy, onWheel, onPointerDown, onPointerMove, onPointerUp, onDoubleClick };
}

export type ZoomPan = ReturnType<typeof useZoomPan>;
