import { useState } from "react";
import { positionSheetText } from "../../core/partsTextSheet";
import type { StructuredTextDraft } from "../../core/vectorRebuild/structured/text";
import { ExternalDepBadge } from "../../ui/ExternalDepBadge";
import { InfoTip } from "../../ui/InfoTip";
import { NumberInput } from "../../ui/NumberInput";
import { PopSelect } from "../../ui/PopSelect";
import { IcRefresh, IcText } from "../../ui/icons";

type TextMode = "trace" | "font";
type TextRow = StructuredTextDraft["rows"][number];
type LocalFont = { family: string; postScriptName: string };

type Props = {
  source: { hash: string; width: number; height: number };
  textMode: TextMode;
  textDraft?: StructuredTextDraft;
  disabled: boolean;
  busy?: boolean;
  environment?: { ready: boolean; lamaReady: boolean; fonts: LocalFont[]; message: string };
  activeRowId?: string | null;
  canFastReapply?: boolean;
  onModeChange: (mode: TextMode) => void;
  onRecognize: () => void;
  onCancelRecognize?: () => void;
  onDraftChange: (next: StructuredTextDraft, structureChanged: boolean) => void;
  onFastReapply?: () => void;
  onSelectRow?: (id: string | null) => void;
  onRestoreAllOutline?: () => void;
};

function TextProofRow({ row, index, selected, active, disabled, fonts, onSelect, onToggle, onEdit }: {
  row: TextRow;
  index: number;
  selected: boolean;
  active: boolean;
  disabled: boolean;
  fonts: LocalFont[];
  onSelect: () => void;
  onToggle: (checked: boolean) => void;
  onEdit: (patch: Partial<TextRow>) => void;
}) {
  const [blankText, setBlankText] = useState<string | null>(null);
  const label = `第 ${index + 1} 行`;
  const fontKey = (font: LocalFont) => font.postScriptName || font.family;
  const currentFont = row.fontPostScriptName || row.fontFamily || "";
  const availableFonts = new Map(fonts.map(font => [fontKey(font), font]));
  if (currentFont && !availableFonts.has(currentFont)) {
    availableFonts.set(currentFont, { family: row.fontFamily || currentFont, postScriptName: row.fontPostScriptName });
  }

  function setPosition(axis: 4 | 5, value: number) {
    const transform: TextRow["transform"] = [...row.transform];
    transform[axis] = Math.max(-100000, Math.min(100000, value));
    onEdit({ transform });
  }

  function restoreOcr() {
    const original = positionSheetText(row).transform;
    const [a, b, c, d] = row.transform;
    setBlankText(null);
    onEdit({ confirmedText: row.rawText, transform: [a, b, c, d, original[4], original[5]] });
  }

  return (
    <li aria-current={active || undefined}
      style={{ padding: 8, border: active ? "1px solid var(--accent)" : "1px solid var(--border)", borderRadius: 6 }}
      onClick={event => { if (event.target === event.currentTarget && !disabled) onSelect(); }}
      onFocus={event => { if (!disabled && !event.currentTarget.contains(event.relatedTarget)) onSelect(); }}>
      <div className="vr-tool-row" style={{ flexWrap: "wrap" }}>
        <label>
          <input type="checkbox" aria-label={`替换文字 ${label}`} checked={selected} disabled={disabled}
            onChange={event => onToggle(event.currentTarget.checked)} />
          {selected ? "使用真字体" : "保留原字形"}
        </label>
        <button type="button" className="btn sm" disabled={disabled} onClick={restoreOcr}>
          <IcRefresh /> 还原 OCR 初值
        </button>
      </div>
      <textarea className="input sm" rows={2} style={{ width: "100%" }} aria-label={`校对文字 ${label}`}
        maxLength={4096} value={blankText ?? row.confirmedText} disabled={disabled} onBlur={() => setBlankText(null)}
        onChange={event => {
          const value = event.currentTarget.value;
          setBlankText(value.trim() ? null : value);
          if (value.trim()) onEdit({ confirmedText: value, confirmed: true });
        }} />
      <div className="vr-tool-row" style={{ flexWrap: "wrap" }}>
        <PopSelect size="sm" aria-label={`本机字体 ${label}`} placeholder="选择本机字体" disabled={disabled}
          value={currentFont} options={[...availableFonts].map(([value, font]) => ({
            value, label: font.family || value, desc: font.postScriptName !== font.family ? font.postScriptName : undefined,
          }))}
          onChange={value => {
            const font = availableFonts.get(value);
            if (font) onEdit({ fontFamily: font.family, fontPostScriptName: font.postScriptName, fontConfirmed: true });
          }} />
        <label>字重 <NumberInput className="input sm" style={{ width: 66 }} aria-label={`字重 ${label}`}
          min={300} max={900} step={100} value={row.fontWeight ?? 400} disabled={disabled}
          onChange={event => onEdit({ fontWeight: Math.round(Math.max(300, Math.min(900, event.currentTarget.valueAsNumber))) })} /></label>
        <label>字号（px） <NumberInput className="input sm" style={{ width: 72 }} aria-label={`字号 ${label}（px）`}
          min={0.01} max={4096} step="any" value={row.fontSizePx} disabled={disabled}
          onChange={event => onEdit({ fontSizePx: Math.max(0.01, Math.min(4096, event.currentTarget.valueAsNumber)) })} /></label>
        <label>颜色 <input type="color" aria-label={`颜色 ${label}`} value={row.color} disabled={disabled}
          onChange={event => onEdit({ color: event.currentTarget.value })} /></label>
      </div>
      <div className="vr-tool-row" style={{ flexWrap: "wrap" }}>
        {(["X", "Y"] as const).map((axis, i) => {
          const coordinate = i === 0 ? 4 : 5;
          return <label key={axis}>{axis}（px） <NumberInput className="input sm" style={{ width: 86 }}
            aria-label={`${axis} ${label}（px）`} step="any" min={-100000} max={100000}
            value={row.transform[coordinate]} disabled={disabled}
            onChange={event => setPosition(coordinate, event.currentTarget.valueAsNumber)} /></label>;
        })}
      </div>
    </li>
  );
}

export function VectorTextPanel({
  source, textMode, textDraft, disabled, busy, environment, activeRowId, canFastReapply,
  onModeChange, onRecognize, onCancelRecognize, onDraftChange, onFastReapply, onSelectRow, onRestoreAllOutline,
}: Props) {
  const draft = textDraft?.sourceHash === source.hash && textDraft.width === source.width && textDraft.height === source.height
    ? textDraft : undefined;
  const locked = disabled || !!busy;

  function restoreAll() {
    if (onRestoreAllOutline) onRestoreAllOutline();
    else if (draft) onDraftChange({ ...draft, selectedIds: [] }, true);
  }

  return (
    <section className="vr-adjustment" aria-label="文字处理" aria-busy={busy}>
      <div className="vr-tool-row" style={{ alignItems: "center", flexWrap: "wrap" }}>
        <strong><IcText /> 文字处理</strong>
        <ExternalDepBadge kind="python" status={environment?.ready ? "ready" : "missing"}
          detail={environment?.message || "换成可编辑文字需要本机 Python（OCR 与可选 LaMa 去字）"} />
        <InfoTip label="文字处理说明">适合保留书法、艺术字和 LOGO 的原字形，也可以用本机 OCR 和本机字体生成可校对的文字。</InfoTip>
      </div>
      <div className="vr-tool-row" role="group" aria-label="文字模式" style={{ flexWrap: "wrap" }}>
        <button type="button" className={textMode === "trace" ? "btn sm primary" : "btn sm"} disabled={locked}
          aria-pressed={textMode === "trace"} onClick={() => onModeChange("trace")}>保留原字形（转曲轮廓）</button>
        <button type="button" className={textMode === "font" ? "btn sm primary" : "btn sm"} disabled={locked}
          aria-pressed={textMode === "font"} onClick={() => onModeChange("font")}>换成可编辑文字（真字体）</button>
      </div>
      {textMode === "font" && <>
        <div className="vr-tool-row" style={{ flexWrap: "wrap" }}>
          <button type="button" className="btn sm" disabled={locked || environment?.ready === false}
            onClick={onRecognize}>{draft ? "重新识别" : "识别文字"}</button>
          {busy && onCancelRecognize && <button type="button" className="btn sm" onClick={onCancelRecognize}>取消识别</button>}
          <button type="button" className="btn sm" disabled={locked || (!draft?.selectedIds.length && !onRestoreAllOutline)}
            onClick={restoreAll}>全部恢复轮廓（转曲）</button>
          {canFastReapply && <button type="button" className="btn sm primary" disabled={locked || !onFastReapply}
            onClick={onFastReapply}>立即应用文字改动（不重跑描摹）</button>}
        </div>
        {draft && (draft.rows.length ? (
          <ul aria-label="逐行校对" style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
            {draft.rows.map((row, index) => (
              <TextProofRow key={`${source.hash}/${row.id}`} row={row} index={index} disabled={locked}
                active={activeRowId === row.id} selected={draft.selectedIds.includes(row.id)} fonts={environment?.fonts ?? []}
                onSelect={() => onSelectRow?.(row.id)}
                onToggle={checked => onDraftChange({ ...draft, selectedIds: checked
                  ? [...draft.selectedIds, row.id] : draft.selectedIds.filter(id => id !== row.id) }, true)}
                onEdit={patch => onDraftChange({ ...draft, rows: draft.rows.map(item => item.id === row.id
                  ? { ...item, ...patch } : item) }, false)} />
            ))}
          </ul>
        ) : <p className="vr-hint">未识别到可替换的文字。</p>)}
      </>}
    </section>
  );
}
