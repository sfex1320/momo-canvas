import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { PopLayer } from "./PopSelect";

/** 标题旁的按需说明：悬停、聚焦或点击打开，定位沿用统一浮层。 */
export function InfoTip({ children, label = "查看说明", trigger }: { children: ReactNode; label?: string; trigger?: ReactNode }) {
  const id = useId(), anchor = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const show = () => { clearTimeout(timer.current); setOpen(true); };
  const hide = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (!anchor.current?.contains(document.activeElement)) setOpen(false);
    }, 120);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return <span ref={anchor} className="info-tip" style={{ display: "inline-flex", flexShrink: 0, verticalAlign: "middle" }} onMouseEnter={show} onMouseLeave={hide}>
    <span role="button" tabIndex={0} aria-label={label} aria-describedby={open ? id : undefined} aria-expanded={open}
      style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", minWidth: 20, minHeight: 20, cursor: "help", color: "var(--text-2)", fontSize: "11.5px", borderRadius: 5 }}
      onFocus={show} onBlur={hide} onClick={event => { event.preventDefault(); event.stopPropagation(); show(); }}
      onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); clearTimeout(timer.current); setOpen(false); } else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); show(); } }}>
      {trigger ?? "ⓘ"}
    </span>
    {open ? <PopLayer anchorRef={anchor} onClose={() => setOpen(false)} style={{ zIndex: 2200, minWidth: 0, width: "min(320px, calc(100vw - 16px))", maxWidth: 320, maxHeight: "calc(100vh - 16px)", overflow: "auto", padding: "12px 14px", background: "var(--panel-solid)", border: "1px solid var(--border)", borderRadius: 10, boxShadow: "var(--panel-shadow)", color: "var(--text-2)", fontSize: "11.5px", lineHeight: 1.65, overflowWrap: "anywhere", fontWeight: 400, textAlign: "left" }}>
      <div id={id} role="tooltip" onMouseEnter={show} onMouseLeave={hide}>{children}</div>
    </PopLayer> : null}
  </span>;
}
