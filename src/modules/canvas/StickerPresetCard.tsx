import { useEffect, useRef, useState } from 'react';
import { resolveModelCard, useSettings } from '../../core/stores/settingsStore';
import { grsaiGptRoute, transparentBackgroundSupport } from '../../core/modelMeta';
import { presetById } from '../../core/gridPresets';
import { normalizeStickerExpressions } from '../../core/stickerPresets';
import { normalizeCaptionSpec } from '../../core/imageCaption';
import { ModelPicker } from '../../ui/ModelPicker';
import { spawnStickerPresetNode } from '../../core/stickerWorkflow';
import { isAbortError } from '../../core/runControl';
import { toast } from '../../core/stores/uiStore';
import { errMsg } from '../../core/utils';
import { PopSelect } from '../../ui/PopSelect';
import { IcArrowD, IcArrowL, IcArrowU, IcCheck, IcImage, IcLoading, IcScissors, IcText, IcSparkles } from '../../ui/icons';
import type { AiPreset } from '../../core/aiPresets';
import type { StickerBackground } from '../../core/stickerSplit';
import './sticker.css';

export function StickerPresetCard({ id, preset, onBack, onDone }: { id: string; preset: AiPreset; onBack: () => void; onDone: () => void }) {
  const n = presetById(preset.gridPresetId)!.n;
  useSettings(state => state.settings);
  const [modelId, setModelId] = useState<string | undefined>();
  let supported = false, reason = '请先选择绘画模型';
  try { const support = transparentBackgroundSupport(grsaiGptRoute(resolveModelCard('image', modelId))); supported = support.supported; reason = support.reason ?? ''; } catch { /* 未配置时在创建前给出模型提示。 */ }
  const [expressions, setExpressions] = useState(() => normalizeStickerExpressions(n).join('\n'));
  const [scene, setScene] = useState(''), [background, setBackground] = useState<StickerBackground>('transparent');
  const [captionEnabled, setCaptionEnabled] = useState(false), [captions, setCaptions] = useState<string[] | undefined>();
  const [captionStyle, setCaptionStyle] = useState<'default' | 'cartoon'>('default');
  const [captionPosition, setCaptionPosition] = useState<'bottom' | 'top'>('bottom');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const rows = expressions.split(/\r?\n/).map(row => row.trim()).filter(Boolean);
  const defaultExpressions = normalizeStickerExpressions(n);
  const toggleCaptions = () => {
    if (!captionEnabled && !captions) {
      try { setCaptions(normalizeStickerExpressions(n, rows)); }
      catch (failure) { setError(errMsg(failure)); return; }
    }
    setCaptionEnabled(value => !value);
  };
  const selectedBackground = supported ? background : 'key';
  const create = async () => {
    if (busy) return;
    if (rows.length > n * n || rows.some(row => row.length > 40)) { setError(`最多填写 ${n * n} 行，每行不超过 40 字`); return; }
    const current = new AbortController(); controller.current = current;
    setBusy(true); setError('');
    try {
      const captionOptions = captionEnabled ? { captions: (captions ?? defaultExpressions).map(text => text === '' ? '' : normalizeCaptionSpec({ text }).text), captionPosition, captionStyle } : undefined;
      const node = await spawnStickerPresetNode(id, preset, scene, rows, selectedBackground, current.signal, captionOptions, { modelId });
      if (current.signal.aborted) return;
      if (node) { toast('已创建表情包生成节点：点击生成，完成后从「编辑 → 宫格切分」拆出表情', 'ok'); onDone(); }
    } catch (failure) { if (!isAbortError(failure)) setError(errMsg(failure)); }
    finally { if (!current.signal.aborted) setBusy(false); if (controller.current === current) controller.current = null; }
  };
  return <div className="sticker-preset-card gp-scope" role="group" aria-label="表情包设置">
    <div className="sticker-card-head"><button className="icon-btn" aria-label="返回模板列表" title="返回模板列表" onClick={onBack}><IcArrowL size={16}/></button><b>{preset.label}</b></div>
    <div className="sticker-field" role="group" aria-label="绘画模型"><span>绘画模型</span><ModelPicker role="image" value={modelId} disabled={busy} onChange={setModelId}/></div>
    <div className="gp-foot" title={reason}>{supported ? '支持透明背景；也可选择纯色去底。' : '当前模型使用纯色去底，拆分后输出透明图片。'}</div>
    <label className="sticker-field">表情列表<textarea className="textarea nodrag nowheel" aria-label="表情列表" rows={n === 4 ? 8 : 6} value={expressions} disabled={busy} onChange={event => setExpressions(event.target.value)}/></label>
    <div className="gp-foot">每行一个，按从左到右、从上到下排列；不足 {n * n} 个会按默认表情补齐。图片中不生成文字。</div>
    <div className="sticker-caption-toggle"><span>配字</span><span>给表情配字<button type="button" role="switch" aria-label="给表情配字" aria-checked={captionEnabled} className={`switch ${captionEnabled ? 'on' : ''}`} disabled={busy} onClick={toggleCaptions}/></span></div>
    {captionEnabled && <>
      <div className="sticker-caption-list" role="group" aria-label="逐格配字">
        {(captions ?? defaultExpressions).map((text, index) => <label className="sticker-caption-row" key={index}>
          <span title={rows[index] ?? defaultExpressions[index]}>{index + 1} · {rows[index] ?? defaultExpressions[index]}</span>
          <textarea className="textarea nodrag nowheel" aria-label={`第 ${index + 1} 个配字`} rows={1} value={text} disabled={busy} placeholder="不配字" onChange={event => setCaptions(values => (values ?? defaultExpressions).map((value, at) => at === index ? event.target.value : value))}/>
        </label>)}
      </div>
      <div className="sticker-field"><span>配字位置</span><PopSelect aria-label="配字位置" title="配字位置" value={captionPosition} triggerIcon disabled={busy} options={[
        { value: 'bottom', label: '底部', icon: <IcArrowD size={14}/> },
        { value: 'top', label: '顶部', icon: <IcArrowU size={14}/> },
      ]} onChange={value => setCaptionPosition(value as 'bottom' | 'top')}/></div>
      <div className="sticker-field"><span>配字样式</span><PopSelect aria-label="配字样式" title="配字样式" value={captionStyle} triggerIcon disabled={busy} options={[
        { value: 'default', label: '默认', icon: <IcText size={14}/> },
        { value: 'cartoon', label: '卡通', icon: <IcSparkles size={14}/> },
      ]} onChange={value => setCaptionStyle(value as 'default' | 'cartoon')}/></div>
      <div className="gp-foot">每格最多 40 字、两行，留空不配字。拆分后在本机排字，不增加生成费用。{captionStyle === 'cartoon' ? '优先使用本机卡通字体和加粗描边；找不到时使用默认字体，结果会说明实际字体。' : '白字黑描边，自动字号和字体。'}</div>
    </>}
    <div className="sticker-field"><span>背景</span><PopSelect aria-label="背景" value={selectedBackground} options={[
      { value: 'transparent', label: '透明', icon: <IcImage size={14}/>, disabled: !supported },
      { value: 'key', label: '纯色去底', icon: <IcScissors size={14}/> },
    ]} onChange={value => setBackground(value as StickerBackground)}/></div>
    <div className="gp-foot" title={!supported ? reason : undefined}>{selectedBackground === 'transparent' ? '请求透明背景，拆分后保留透明 PNG。' : `${supported ? '整图生成单一纯色背景，拆分时在本机去底。' : '当前模型不支持透明背景，已使用纯色去底。'}参考图绿色较多时改用品红，避免误去角色颜色。`}</div>
    <label className="sticker-field">风格补充<textarea className="textarea nodrag nowheel" aria-label="风格补充" placeholder="例如：Q 版、日系、3D 黏土" rows={2} maxLength={30} value={scene} disabled={busy} onChange={event => setScene(event.target.value)}/></label>
    {error && <div className="gp-foot" role="alert">{error}</div>}
    <button className="btn primary" disabled={busy} onClick={() => void create()}>{busy ? <IcLoading size={15}/> : <IcCheck size={15}/>} {busy ? '正在准备…' : '创建生成节点'}</button>
    <div className="gp-foot">只创建节点，不自动生成。整套使用同一角色、服装配色与画风。</div>
  </div>;
}
