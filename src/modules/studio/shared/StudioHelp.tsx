import type { ReactNode } from "react";

export function StudioHelp({ label, children }: { label: string; children: ReactNode }) {
  return <details className="st-help">
    <summary aria-label={label} title={label}><span aria-hidden="true">?</span></summary>
    <div className="st-help-content">{children}</div>
  </details>;
}
