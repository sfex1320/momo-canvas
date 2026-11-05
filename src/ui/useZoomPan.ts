import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { MouseEvent, PointerEvent, WheelEvent } from "react";

/** 共用 Lightbox 的倍率、指针锚定和夹边规则；换图复位，不拦截文字编辑。 */
export function useZoomPan({ resetKey, enabled = true, keyboard = "zoom" }: {
  resetKey: string | null;
  enabled?: boolean;
  keyboard?: "zoom" | "reset";
}) {
  const [scale, setScale] = useState(1);
  const [tx, setTx] = useState(0);
  const [ty, setTy] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const dragRef = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);
  const zoomed = scale !== 1;
  const fit = () => {
    setScale(1);
    setTx(0);
    setTy(0);
    dragRef.current = null;
  };
  useLayoutEffect(fit, [resetKey]);

  const clampScale = (v: number) => Math.min(10, Math.max(0.5, v));
  /** offsetWidth 是布局宽，乘 scale 才是视觉宽。 */
  const setPos = (x: number, y: number) => {
    const el = imgRef.current, stage = stageRef.current;
    if (el && stage) {
      const maxX = Math.max(0, (el.offsetWidth * scale - stage.clientWidth) / 2);
      const maxY = Math.max(0, (el.offsetHeight * scale - stage.clientHeight) / 2);
      x = Math.min(maxX, Math.max(-maxX, x));
      y = Math.min(maxY, Math.max(-maxY, y));
    }
    setTx(x);
    setTy(y);
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const r = stageRef.current?.getBoundingClientRect();
    if (!r) return;
    const ns = clampScale(scale * (e.deltaY < 0 ? 1.2 : 1 / 1.2));
    const px = e.clientX - r.left - tx;
    const py = e.clientY - r.top - ty;
    setScale(ns);
    setPos(e.clientX - r.left - px * (ns / scale), e.clientY - r.top - py * (ns / scale));
  };
  const onPointerDown = (e: PointerEvent) => {
    if (!zoomed || e.button !== 0) return;
    dragRef.current = { x: e.clientX, y: e.clientY, tx, ty };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent) => {
    const d = dragRef.current;
    if (d) setPos(d.tx + e.clientX - d.x, d.ty + e.clientY - d.y);
  };
  const onPointerUp = () => { dragRef.current = null; };
  const onDoubleClick = (e: MouseEvent) => {
    const r = stageRef.current?.getBoundingClientRect();
    if (!r) return;
    if (zoomed) { fit(); return; }
    const ns = 3, px = e.clientX - r.left, py = e.clientY - r.top;
    setScale(ns);
    setPos(px - px * ns, py - py * ns);
  };
  /** 工具条以舞台中心为锚缩放，与原 Lightbox 一致。 */
  const zoomBy = (f: number) => {
    const r = stageRef.current?.getBoundingClientRect();
    const cx = r ? r.width / 2 : window.innerWidth / 2;
    const cy = r ? r.height / 2 : window.innerHeight / 2;
    const ns = clampScale(scale * f), px = cx - tx, py = cy - ty;
    setScale(ns);
    setPos(cx - px * (ns / scale), cy - py * (ns / scale));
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
  }, [enabled, keyboard, scale, tx, ty]);

  return { scale, tx, ty, zoomed, stageRef, imgRef, fit, zoomBy, onWheel, onPointerDown, onPointerMove, onPointerUp, onDoubleClick };
}

export type ZoomPan = ReturnType<typeof useZoomPan>;
