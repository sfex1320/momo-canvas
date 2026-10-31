import { useState, type ComponentPropsWithRef } from "react";

/** 数值提交和编辑草稿分离：允许清空、负号等中间态；第一次聚焦选中全文。 */
export function NumberInput({ value, onChange, onFocus, onBlur, onKeyDown, ...props }: ComponentPropsWithRef<"input">) {
  const [draft, setDraft] = useState<string | null>(null);
  return <input {...props} type="number" value={draft ?? value}
    onFocus={e => { setDraft(e.currentTarget.value); e.currentTarget.select(); onFocus?.(e); }}
    onChange={e => {
      setDraft(e.currentTarget.value);
      // 空串不能传给旧调用方的 Number(value)，否则会被保存成 0。
      if (e.currentTarget.value !== "" && Number.isFinite(e.currentTarget.valueAsNumber)) onChange?.(e);
    }}
    onBlur={e => {
      // 旧的失焦处理器也可能 Number("")，先还原最后一个有效值再通知。
      if (e.currentTarget.value === "") e.currentTarget.value = value == null ? "" : String(value);
      setDraft(null); onBlur?.(e);
    }}
    onKeyDown={e => { onKeyDown?.(e); if (!e.defaultPrevented && e.key === "Enter") e.currentTarget.blur(); }}
  />;
}
