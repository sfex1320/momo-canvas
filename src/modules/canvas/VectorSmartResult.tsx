import type { SmartVectorConfig, VectorRebuildCandidate } from "../../core/types";
import { PopSelect } from "../../ui/PopSelect";
import { NumberInput } from "../../ui/NumberInput";
import { InfoTip } from "../../ui/InfoTip";
import { IcImage, IcLibrary } from "../../ui/icons";

/** 模式特有的旧门槛报告及导出尺寸；导出入口统一在页脚。 */
export function VectorSmartResult({ candidate, config, disabled, onChange, onCollect }: {
  candidate: VectorRebuildCandidate; config: SmartVectorConfig; disabled: boolean;
  onChange: (value: Partial<SmartVectorConfig>) => void; onCollect: () => void;
}) {
  const report = candidate.smartReport;
  return <fieldset disabled={disabled} className="vr-smart-result">
    <div className="vr-setting-row"><span>{report?.report ?? "智能矢量候选"}</span><InfoTip label="智能矢量质量报告">{report?.reportDetail ?? "历史候选，未记录旧评分。"}</InfoTip></div>
    {!candidate.parameters?.smart?.simpleColors && <p className="gp-hint">旧生产就绪：{report?.productionReady === undefined ? "未回评" : report.productionReady ? "通过旧门槛，仍需复核" : "未通过"} · 质量分：{report?.qualityScore?.toFixed(4) ?? "未评分"}</p>}
    <div className="form-control-row vr-export-fields"><label>导出宽 mm<NumberInput className="input sm" aria-label="导出宽 mm" min={1} max={20000} value={config.exportWidthMm ?? Math.round(candidate.width / 96 * 25.4)} onChange={e => onChange({ exportWidthMm: Number(e.target.value) })} /></label>
      <div className="form-control-field"><span>PNG 倍率</span><PopSelect size="sm" aria-label="高清 PNG 倍率" title="高清 PNG 倍率" disabled={disabled} triggerIcon value={String(config.exportScale ?? 4)} options={[1,2,4,8].map(v => ({ value: String(v), label: `${v} 倍 PNG`, icon: <IcImage size={14} /> }))} onChange={v => onChange({ exportScale: Number(v) })} /></div>
    </div>
    <div className="vr-tool-row"><button className="btn sm" onClick={onCollect}><IcLibrary size={13} />收入资产库</button>
    </div>
  </fieldset>;
}

