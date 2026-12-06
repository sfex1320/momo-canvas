import { useId, useMemo, useState } from "react";
import { extractSvgColors, type PartRole, type ProductionPartGroup } from "../../core/vectorRebuild/svgGrouping";
import { InfoTip } from "../../ui/InfoTip";
import { NumberInput } from "../../ui/NumberInput";
import { IcChevronD, IcCrop, IcEye, IcEyeOff, IcLayers } from "../../ui/icons";

type Props = {
  svg: string;
  width: number;
  height: number;
  /** 制作件层序由宿主持有，数组从底层到顶层。 */
  parts: ProductionPartGroup[];
  truncated?: boolean;
  holeCount: number;
  highlightColor?: string | null;
  selectedPartIds: string[];
  exportWidthMm: number;
  disabled: boolean;
  onHighlightColor: (hex: string | null) => void;
  onColorAction: (fromHex: string, action: string | "remove") => void;
  onPartsChange: (nextParts: ProductionPartGroup[]) => void;
  onSelectParts: (ids: string[]) => void;
  onSplitPartBySpace: (partId: string) => void;
  onMergeSelectedParts: (name: string, role: PartRole) => void;
  onCheckHoles: () => void;
  onExportWidthMmChange: (mm: number) => void;
  onStartLocalRetrace?: () => void;
  localRetraceActive?: boolean;
};

const quickRoles = [
  ["base", "底板"], ["title", "标题"], ["logo", "标志"], ["decor", "装饰件"],
] as const;
const mergeRoles = [...quickRoles, ["text", "文字"], ["custom", "自定义"]] as const;
const tabs = [["parts", "按制作件分组"], ["colors", "按颜色选取"]] as const;
type Tab = typeof tabs[number][0];

export function VectorPartsGroupingPanel({
  svg, width, height, parts, truncated, holeCount, highlightColor, selectedPartIds, exportWidthMm, disabled,
  onHighlightColor, onColorAction, onPartsChange, onSelectParts, onSplitPartBySpace, onMergeSelectedParts,
  onCheckHoles, onExportWidthMmChange, onStartLocalRetrace, localRetraceActive,
}: Props) {
  const [tab, setTab] = useState<Tab>("parts");
  const [mergeName, setMergeName] = useState("");
  const [mergeRole, setMergeRole] = useState<PartRole>("custom");
  const id = useId();
  const palette = useMemo(() => {
    if (tab !== "colors" || !svg.trim()) return { colors: [] };
    try {
      return { colors: extractSvgColors(svg) };
    } catch (error) {
      return { colors: [], error: error instanceof Error ? error.message : "无法读取 SVG 色板" };
    }
  }, [svg, tab]);
  const selected = new Set(selectedPartIds);
  const selectedCount = parts.filter(part => selected.has(part.id)).length;
  const heightMm = width > 0 && height > 0 ? exportWidthMm * (height / width) : NaN;

  function editPart(partId: string, patch: Partial<ProductionPartGroup>) {
    onPartsChange(parts.map(part => part.id === partId ? { ...part, ...patch } : part));
  }

  function movePart(index: number, offset: 1 | -1) {
    const next = [...parts];
    const target = index + offset;
    [next[index], next[target]] = [next[target], next[index]];
    onPartsChange(next);
  }

  function changeTab(next: Tab) {
    setTab(next);
    if (next === "parts" && highlightColor) onHighlightColor(null);
  }

  return (
    <section className="vr-adjustment" aria-label="制作件与颜色核对">
      <div className="vr-tool-row" role="tablist" aria-label="矢量选择方式">
        {tabs.map(([value, label]) => (
          <button key={value} type="button" role="tab" id={`${id}-${value}`} aria-selected={tab === value}
            tabIndex={tab === value ? 0 : -1} aria-controls={`${id}-panel`}
            className={tab === value ? "btn sm primary" : "btn sm"} onClick={() => changeTab(value)}
            onKeyDown={event => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const next = event.key === "Home" ? "parts" : event.key === "End" ? "colors"
                : value === "parts" ? "colors" : "parts";
              changeTab(next);
              event.currentTarget.ownerDocument.getElementById(`${id}-${next}`)?.focus();
            }}>{label}</button>
        ))}
      </div>

      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${tab}`}>
        {tab === "colors" ? (
          <>
            {palette.error && <p className="vr-warn" role="alert">{palette.error}</p>}
            {!palette.error && !palette.colors.length && <p className="vr-hint">没有可选的纯色填充。</p>}
            <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 6 }}>
              {palette.colors.map(({ color, count }) => (
                <li key={color} className="vr-tool-row" style={{ alignItems: "center", flexWrap: "wrap" }}>
                  <button type="button" className={highlightColor === color ? "btn sm primary" : "btn sm"}
                    disabled={disabled} aria-pressed={highlightColor === color}
                    onClick={() => onHighlightColor(highlightColor === color ? null : color)}>
                    <span aria-hidden="true" style={{ display: "inline-block", width: 14, height: 14,
                      border: "1px solid var(--border)", borderRadius: 3, backgroundColor: color }} />
                    {`${color} · ${count} 个对象`}
                  </button>
                  <label>改色 <input type="color" aria-label={`批量改色 ${color}`} value={color} disabled={disabled}
                    onChange={event => onColorAction(color, event.currentTarget.value)} /></label>
                  <button type="button" className="btn sm" aria-label={`去除此色 ${color}`} disabled={disabled}
                    onClick={() => onColorAction(color, "remove")}>去除此色</button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            {truncated && <p className="vr-warn" role="status">路径数量过多，已暂停自动分组以保护界面响应。</p>}
            {!truncated && !parts.length && <p className="vr-hint">暂无制作件。</p>}
            <ol style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
              {[...parts].reverse().map((part, displayIndex) => {
                const index = parts.length - 1 - displayIndex;
                const name = part.name || `制作件 ${displayIndex + 1}`;
                return (
                  <li key={part.id} style={{ border: "1px solid var(--border)", borderRadius: 6, padding: 8 }}>
                    <div className="vr-tool-row" style={{ alignItems: "center", flexWrap: "wrap" }}>
                      <input type="checkbox" aria-label={`选择 ${name}`} checked={selected.has(part.id)} disabled={disabled}
                        onChange={event => onSelectParts(event.currentTarget.checked
                          ? [...selectedPartIds, part.id] : selectedPartIds.filter(id => id !== part.id))} />
                      <input type="text" className="input sm" style={{ flex: "1 1 110px", minWidth: 0 }}
                        aria-label={`制作件名称 ${displayIndex + 1}`} value={part.name} disabled={disabled}
                        onChange={event => editPart(part.id, { name: event.currentTarget.value })} />
                      <button type="button" className="btn sm" aria-label={`上移 ${name}`}
                        disabled={disabled || index === parts.length - 1} onClick={() => movePart(index, 1)}>
                        <IcChevronD style={{ transform: "rotate(180deg)" }} />
                      </button>
                      <button type="button" className="btn sm" aria-label={`下移 ${name}`}
                        disabled={disabled || index === 0} onClick={() => movePart(index, -1)}><IcChevronD /></button>
                      <button type="button" className="btn sm" aria-label={part.hidden ? `显示 ${name}` : `隐藏 ${name}`}
                        disabled={disabled} onClick={() => editPart(part.id, { hidden: !part.hidden })}>
                        {part.hidden ? <IcEyeOff /> : <IcEye />}
                      </button>
                    </div>
                    <div className="vr-tool-row" style={{ flexWrap: "wrap" }}>
                      <div className="vr-tool-row" role="group" aria-label={`角色 ${name}`} style={{ flexWrap: "wrap" }}>
                        {quickRoles.map(([role, label]) => (
                          <button key={role} type="button" className={part.role === role ? "btn sm primary" : "btn sm"}
                            disabled={disabled} aria-pressed={part.role === role}
                            onClick={() => editPart(part.id, { role })}>{label}</button>
                        ))}
                      </div>
                      <button type="button" className="btn sm" aria-label={`按空间拆件 ${name}`} disabled={disabled}
                        onClick={() => onSplitPartBySpace(part.id)}>按空间拆件</button>
                    </div>
                  </li>
                );
              })}
            </ol>
            {selectedCount >= 2 && (
              <fieldset disabled={disabled} style={{ border: "1px solid var(--border)", borderRadius: 6, margin: "8px 0" }}>
                <legend>合为一个制作件（整体移动）</legend>
                <div className="vr-tool-row" style={{ flexWrap: "wrap" }}>
                  <input type="text" className="input sm" aria-label="合并名称" placeholder="制作件名称" value={mergeName}
                    onChange={event => setMergeName(event.currentTarget.value)} />
                  <select className="input sm" aria-label="合并角色" value={mergeRole}
                    onChange={event => setMergeRole(event.currentTarget.value as PartRole)}>
                    {mergeRoles.map(([role, label]) => <option key={role} value={role}>{label}</option>)}
                  </select>
                  <button type="button" className="btn sm primary" onClick={() => onMergeSelectedParts(mergeName.trim() || "制作件", mergeRole)}>
                    确认合并
                  </button>
                </div>
              </fieldset>
            )}
          </>
        )}
      </div>

      <footer aria-label="制作核对" style={{ borderTop: "1px solid var(--border)", paddingTop: 8 }}>
        <div className="vr-tool-row" style={{ alignItems: "center", flexWrap: "wrap" }}>
          <strong><IcLayers /> 制作核对</strong>
          <button type="button" className="btn sm" disabled={disabled} onClick={onCheckHoles}>孔洞透底检查</button>
          <span aria-live="polite">复合路径孔洞 {holeCount} 处</span>
          <InfoTip label="孔洞检查说明">切到棋盘底与矢量视图，核对镂空是否正确透底。</InfoTip>
        </div>
        <div className="vr-tool-row" style={{ alignItems: "center", flexWrap: "wrap" }}>
          <label>宽（mm） <NumberInput className="input sm" style={{ width: 90 }} aria-label="宽（mm）"
            step="any" min={0.01} value={exportWidthMm} disabled={disabled}
            onChange={event => {
              const value = event.currentTarget.valueAsNumber;
              if (value > 0) onExportWidthMmChange(value);
            }} /></label>
          <span>高（mm） <output aria-label="高（mm）">{Number.isFinite(heightMm) ? `${heightMm.toFixed(2).replace(/\.?0+$/, "")} mm` : "—"}</output></span>
        </div>
        <p className="vr-hint">画板比例已锁定，实际喷绘出血、专色与刀线请在 Illustrator 复核</p>
        {onStartLocalRetrace && (
          <button type="button" className={localRetraceActive ? "btn sm primary" : "btn sm"} disabled={disabled}
            aria-pressed={!!localRetraceActive} onClick={onStartLocalRetrace}><IcCrop /> 框选局部重描</button>
        )}
      </footer>
    </section>
  );
}
