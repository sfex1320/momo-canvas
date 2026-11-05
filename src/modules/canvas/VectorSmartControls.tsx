import './vectorRebuild.css';
import { InfoTip } from '../../ui/InfoTip';
/** 新旧入口共用同一组 VTracer 参数控件。 */
import type { SmartVectorConfig } from '../../core/types';
import { normalizeSmartVectorConfig } from '../../core/vectorRebuild/smartConfig';
import { PopSelect } from '../../ui/PopSelect';
import { Switch } from '../../ui/kit';
import { IcPalette, IcSparkles, IcLayers, IcBrush, IcContrast, IcEdit, IcImage, IcScissors, IcCheck } from '../../ui/icons';
const VEC_TYPE_OPTS = [
  { value: "flat", label: "平面色块", desc: "整理纯色色块，保留轮廓与透明边界", icon: <IcPalette size={15} /> },
  { value: "auto", label: "自动", desc: "按上游内容分析选", icon: <IcSparkles size={15} /> },
  { value: "poster", label: "海报 / 色块", desc: "扁平色块、文化墙", icon: <IcLayers size={15} /> },
  { value: "comic", label: "插画 / 漫画", desc: "锐利尖角、细线条（爆炸贴/Logo）", icon: <IcBrush size={15} /> },
  { value: "bw", label: "黑白", desc: "单色 Logo / 剪影", icon: <IcContrast size={15} /> },
  { value: "line-art", label: "线稿", desc: "扫描/手绘线条", icon: <IcEdit size={15} /> },
  { value: "photo", label: "照片色阶", desc: "风格化轮廓近似，不是语义矢量", icon: <IcImage size={15} /> },
];
const VEC_CM_OPTS = [
  { value: "auto", label: "自动", desc: "随预设", icon: <IcSparkles size={15} /> },
  { value: "color", label: "彩色", desc: "多色堆叠", icon: <IcPalette size={15} /> },
  { value: "binary", label: "黑白", desc: "单色剪影", icon: <IcContrast size={15} /> },
];
const VEC_H_OPTS = [
  { value: "stacked", label: "堆叠", desc: "色块上下叠放（通用）", icon: <IcLayers size={15} /> },
  { value: "cutout", label: "镂空", desc: "挖空分层（喷绘/雕刻/文化墙）", icon: <IcScissors size={15} /> },
];
const VEC_QUALITY_OPTS = [
  { value: "fast", label: "极速", desc: "单候选直出，不评分", icon: <IcCheck size={15} /> },
  { value: "balanced", label: "标准", desc: "最多 3 候选 · 达标自动早停", icon: <IcSparkles size={15} /> },
  { value: "high-fidelity", label: "高保真", desc: "最多 5 候选 · 1024px 边缘回评", icon: <IcImage size={15} /> },
  { value: "few-nodes", label: "少节点", desc: "3 个简化候选 · 预算 8 千", icon: <IcScissors size={15} /> },
];


export function VectorSmartControls({ value, onChange: onPatch, disabled = false }: { value: SmartVectorConfig; onChange: (patch: Partial<SmartVectorConfig>) => void; disabled?: boolean }) {
 const d = normalizeSmartVectorConfig(value);
 const onChange = (patch: Partial<SmartVectorConfig>) => { if (!disabled) onPatch(patch); };
 return <fieldset disabled={disabled} className="vr-smart-controls"><label>矢量化类型<PopSelect aria-label="矢量化类型" triggerIcon title="矢量化类型" value={d.preset} options={VEC_TYPE_OPTS} disabled={disabled} onChange={v=>onChange({preset:v as SmartVectorConfig['preset']})}/></label>
            {d.preset==="flat"&&<><div className="gp-sec-title">平面色盘<span className="gp-hint">较少颜色更干净；太少会合并相近色与细节</span></div><label className="ne-slider nodrag"><span>色数</span><input style={{backgroundSize: `${Math.max(0, Math.min(100, (Number(d.flatColors??12) - Number(2)) / (Number(64) - Number(2) || 1) * 100))}% var(--sp-1), 100% var(--sp-1)`}} type="range" className="range" min={2} max={64} value={d.flatColors??12} onChange={e=>onChange({flatColors:+e.target.value})}/><b>{d.flatColors??12}</b></label><InfoTip label="平面色盘说明">整理色块不改变构图。文字错误、缺件或轮廓畸变，请先用绘画模型重绘。</InfoTip></>}
            <div className="gp-sec-title">
              颜色精度<span className="gp-hint">{d.preset==="flat"?"平面色块由上方色盘控制，描边使用完整色准":"0 = 自动（随预设）；越高颜色越丰富"}</span>
            </div>
            <label className="ne-slider nodrag">
              <span>精度</span>
              <input style={{backgroundSize: `${Math.max(0, Math.min(100, (Number(d.colorPrecision) - Number(0)) / (Number(10) - Number(0) || 1) * 100))}% var(--sp-1), 100% var(--sp-1)`}}
                type="range"
                className="range"
                min={0}
                max={10}
                step={1}
                value={d.colorPrecision}
                disabled={d.preset==="flat"}
                onChange={(e) => onChange({ colorPrecision: Number(e.target.value) })}
              />
              <b>{d.colorPrecision === 0 ? "自动" : d.colorPrecision}</b>
            </label>
            <div className="gp-sec-title">
              去碎片<span className="gp-hint">0 = 自动；过滤小碎块，画面更干净</span>
            </div>
            <label className="ne-slider nodrag">
              <span>强度</span>
              <input style={{backgroundSize: `${Math.max(0, Math.min(100, (Number(d.filterSpeckle) - Number(0)) / (Number(40) - Number(0) || 1) * 100))}% var(--sp-1), 100% var(--sp-1)`}}
                type="range"
                className="range"
                min={0}
                max={40}
                step={1}
                value={d.filterSpeckle}
                onChange={(e) => onChange({ filterSpeckle: Number(e.target.value) })}
              />
              <b>{d.filterSpeckle === 0 ? "自动" : d.filterSpeckle}</b>
            </label>
            <div className="gp-sec-title">
              路径精度<span className="gp-hint">坐标小数位，越小文件越轻</span>
            </div>
            <label className="ne-slider nodrag">
              <span>位数</span>
              <input style={{backgroundSize: `${Math.max(0, Math.min(100, (Number(d.pathPrecision) - Number(0)) / (Number(4) - Number(0) || 1) * 100))}% var(--sp-1), 100% var(--sp-1)`}}
                type="range"
                className="range"
                min={0}
                max={4}
                step={1}
                value={d.pathPrecision}
                onChange={(e) => onChange({ pathPrecision: Number(e.target.value) })}
              />
              <b>{d.pathPrecision}</b>
            </label>
            <div className="gp-sec-title">颜色模式</div>
            <PopSelect
              disabled={disabled}
              aria-label="颜色模式"
              value={d.colorMode}
              options={VEC_CM_OPTS}
              onChange={(v) => onChange({ colorMode: v as SmartVectorConfig["colorMode"] })}
            />
            <div className="gp-sec-title">分层方式</div>
            <PopSelect
              disabled={disabled}
              aria-label="分层方式"
              value={d.hierarchical}
              options={VEC_H_OPTS}
              onChange={(v) => onChange({ hierarchical: v as SmartVectorConfig["hierarchical"] })}
            />
            <div className="gp-sec-title">
              质量档<span className="gp-hint">更多候选需要更久；高保真不保证优于标准</span>
            </div>
            <PopSelect
              disabled={disabled}
              aria-label="质量档"
              value={d.quality ?? "balanced"}
              options={VEC_QUALITY_OPTS}
              onChange={(v) => onChange({ quality: v as SmartVectorConfig["quality"] })}
            />
            <div className="ed-switch-row">
              <span>
                几何图元
                <InfoTip label="几何图元说明">尝试拟合圆/矩形等；仅在重渲染质量确有提升时接受。</InfoTip>
              </span>
              <Switch label="几何图元" on={d.geometry} onChange={(v) => onChange({ geometry: v })} />
            </div>

 </fieldset>;
}
