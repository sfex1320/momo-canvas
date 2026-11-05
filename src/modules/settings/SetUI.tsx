/**
 * 设置页统一骨架：页面 / 卡片 / 字段行 / 开关行 / 折叠区。
 * 层级固定：页标题 16 → 卡片标题 14 → 字段名 13 → 说明 12（灰）；长说明一律收进 ⓘ。
 * 类名沿用 .set-page / .set-card 体系，旧页面与新页面共用同一套样式。
 */
import { useId, useState, type ReactNode } from "react";
import { Switch } from "../../ui/kit";
import { IcChevronD } from "../../ui/icons";
import { SecHelp } from "./shared";

export function SetPage({ title, desc, actions, children }: { title: ReactNode; desc?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="set-page">
      <header className="set-page-h">
        <div className="set-page-t">
          {title}
          {actions ? <span className="sec-h-tail">{actions}</span> : null}
        </div>
        {desc ? <div className="set-page-d">{desc}</div> : null}
      </header>
      {children}
    </div>
  );
}

export function SetCard({
  title, badge, help, actions, desc, id, className, children,
}: {
  title: ReactNode; badge?: ReactNode; help?: ReactNode; actions?: ReactNode; desc?: ReactNode;
  id?: string; className?: string; children?: ReactNode;
}) {
  return (
    <section id={id} className={`set-card ${className ?? ""}`}>
      <div className="set-card-h">
        <span className="set-card-title">{title}</span>
        {badge}
        {actions || help ? (
          <span className="sec-h-tail">
            {actions}
            {help ? <SecHelp>{help}</SecHelp> : null}
          </span>
        ) : null}
      </div>
      {desc ? <p className="set-card-d">{desc}</p> : null}
      {children}
    </section>
  );
}

/** 字段行：左侧名称（+一行说明），右侧控件；stack 时控件换到下方占满整行 */
export function SetRow({ label, desc, help, stack, children }: { label: ReactNode; desc?: ReactNode; help?: ReactNode; stack?: boolean; children: ReactNode }) {
  return (
    <div className={`set-row ${stack ? "stack" : ""}`}>
      <div className="set-row-copy">
        <div className="set-row-label">
          {label}
          {help ? <SecHelp>{help}</SecHelp> : null}
        </div>
        {desc ? <div className="set-row-desc">{desc}</div> : null}
      </div>
      <div className="set-row-ctrl">{children}</div>
    </div>
  );
}

export function SetToggle({ label, desc, help, on, onChange, disabled }: { label: ReactNode; desc?: ReactNode; help?: ReactNode; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <SetRow label={label} desc={desc} help={help}>
      <span className={disabled ? "set-disabled" : undefined}>
        <Switch on={on} onChange={(v) => { if (!disabled) onChange(v); }} label={typeof label === "string" ? label : undefined} />
      </span>
    </SetRow>
  );
}

/** 可折叠区：高度平滑展开（grid 0fr→1fr），用于“高级”类不常用设置 */
export function SetCollapse({ title, hint, defaultOpen = false, children }: { title: ReactNode; hint?: ReactNode; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className={`set-collapse ${open ? "open" : ""}`}>
      <button type="button" className="set-collapse-h" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}>
        <IcChevronD size={14} />
        <span className="set-collapse-t">{title}</span>
        {hint ? <span className="set-collapse-hint">{hint}</span> : null}
      </button>
      <div className="set-collapse-body" id={id} aria-hidden={!open} inert={!open}>
        <div className="set-collapse-inner">{children}</div>
      </div>
    </div>
  );
}
