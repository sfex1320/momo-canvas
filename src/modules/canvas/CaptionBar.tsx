import { useEffect, useState } from 'react';
import { getCaptionFonts, listCaptionFonts, normalizeCaptionSpec, type CaptionSpec } from '../../core/imageCaption';
import { applyCaptionToNewNode } from '../../core/nodeCaption';
import { useUi } from '../../core/stores/uiStore';
import { IcArrowD, IcArrowU, IcCaption, IcCheck, IcClose, IcLoading, IcResize, IcText, IcSparkles } from '../../ui/icons';
import { NumberInput } from '../../ui/NumberInput';
import { PopSelect } from '../../ui/PopSelect';
import './caption.css';

const positions = [
  { value: 'bottom', label: '底部', icon: <IcArrowD size={14} /> },
  { value: 'top', label: '顶部', icon: <IcArrowU size={14} /> },
  { value: 'center', label: '居中', icon: <IcCaption size={14} /> },
];

export function CaptionBar({ id }: { id: string }) {
  const me = useUi(state => state.mediaEdit?.nodeId === id && state.mediaEdit.mode === 'caption' ? state.mediaEdit : null);
  const [generating, setGenerating] = useState(false);
  const [fonts, setFonts] = useState(() => getCaptionFonts());
  useEffect(() => {
    const controller = new AbortController();
    void listCaptionFonts(controller.signal).then(rows => { if (!controller.signal.aborted) setFonts(rows); }).catch(() => {});
    return () => controller.abort();
  }, []);
  if (!me?.caption) return null;
  const spec = me.caption, preview = me.captionPreview;
  const set = (patch: Partial<CaptionSpec>) => useUi.getState().patchMediaEdit({ caption: { ...spec, ...patch }, captionPreview: undefined, captionPreviewSource: undefined, captionError: undefined });
  let invalid = '';
  try { normalizeCaptionSpec(spec); } catch (error) { invalid = error instanceof Error ? error.message : '请检查配字内容'; }
  const actual = preview ? `${preview.fontUsed} · ${Number(preview.fontSize.toFixed(1))} px` : '';
  const fontOptions = [{ value: 'auto', label: '自动', icon: <IcText size={14} />, desc: '按顺序使用本机可用字体' }, ...fonts.map(font => ({
    value: font.value, label: font.label, icon: <IcText size={14} />, disabled: !font.available, desc: font.available ? '本机可用' : '未检测到此字体，将使用其他可用字体',
  }))];
  const size = spec.size ?? 'auto', position = spec.position ?? 'bottom';
  return <div className="ne-edit-session ne-caption-session gp-scope" role="group" aria-label="本地配字">
    <div className="caption-heading"><span className="nt-label"><IcCaption size={14} /> 本地配字</span><span className="gp-hint">免费 · 原图保留</span>
      <button className="nt-btn" aria-label="退出配字" title="退出配字（Esc），原图不变" onClick={() => useUi.getState().closeMediaEdit()}><IcClose size={14} /></button>
    </div>
    <label className="caption-text"><span className="gp-hint">文字</span><textarea className="input sm" aria-label="配字文字" rows={2} placeholder={'输入原文，例如：收到\n最多 40 字、两行'} value={spec.text} disabled={generating} onChange={event => set({ text: event.target.value })} /></label>
    <label data-caption-control="style" className="caption-size"><span className="gp-hint">配字样式</span><PopSelect title="配字样式" value={spec.captionStyle ?? 'default'} triggerIcon options={[
      { value: 'default', label: '默认', icon: <IcText size={14}/> }, { value: 'cartoon', label: '卡通', icon: <IcSparkles size={14}/> },
    ]} disabled={generating} onChange={value => set({ captionStyle: value as CaptionSpec['captionStyle'], font: 'auto', strokeWidth: undefined })}/></label>
    <div className="caption-options">
      <label data-caption-control="position"><span className="gp-hint">位置</span><PopSelect title="配字位置" value={position} triggerIcon options={positions} disabled={generating} onChange={value => set({ position: value as CaptionSpec['position'] })} /></label>
      <label data-caption-control="size"><span className="gp-hint">字号</span><PopSelect title="配字字号" value={size === 'auto' ? 'auto' : 'custom'} triggerIcon options={[{ value: 'auto', label: '自动', icon: <IcResize size={14} /> }, { value: 'custom', label: '手动', icon: <IcText size={14} /> }]} disabled={generating} onChange={value => set({ size: value === 'auto' ? 'auto' : .14 })} /></label>
      <label data-caption-control="font" className="caption-font"><span className="gp-hint">字体</span><PopSelect title="配字字体" value={spec.font ?? 'auto'} triggerIcon options={fontOptions} disabled={generating} onChange={value => set({ font: value as CaptionSpec['font'] })} /></label>
    </div>
    {size !== 'auto' ? <label className="caption-size"><span className="gp-hint">短边 {Math.round(size * 100)}%</span><input aria-label="配字字号滑杆" className="range" type="range" min={6} max={30} step={1} value={size * 100} disabled={generating} onChange={event => set({ size: Number(event.target.value) / 100 })} /></label> : null}
    <div className="caption-colors">
      <label><span className="gp-hint">文字颜色</span><input type="color" aria-label="文字颜色" value={spec.color ?? '#ffffff'} disabled={generating} onChange={event => set({ color: event.target.value })} /></label>
      <label><span className="gp-hint">描边颜色</span><input type="color" aria-label="描边颜色" value={spec.strokeColor ?? '#000000'} disabled={generating} onChange={event => set({ strokeColor: event.target.value })} /></label>
      <label className="caption-stroke"><span className="gp-hint">描边 %</span><NumberInput className="input sm" aria-label="描边宽度百分比" min={0} max={50} step={1} value={Math.round((spec.strokeWidth ?? (spec.captionStyle === 'cartoon' ? .22 : .14)) * 100)} disabled={generating} onChange={event => set({ strokeWidth: Number(event.target.value) / 100 })} /></label>
      <label className="caption-bold"><input type="checkbox" aria-label="粗体" checked={spec.bold ?? true} disabled={generating} onChange={event => set({ bold: event.target.checked })} /><span>粗体</span></label>
    </div>
    <div className="gp-foot caption-hint" role="status">{me.captionError || (spec.text ? invalid : '') || (me.captionPreviewBusy ? '正在更新预览…' : actual ? `实际字体：${actual}` : '输入文字后可预览，长句会自动换行或缩小字号。')}</div>
    {preview?.fontFallback ? <div className="gp-foot caption-hint">本机未找到卡通字体，已使用默认字体 {preview.fontUsed}。</div> : null}
    {spec.font && spec.font !== 'auto' && preview && preview.fontUsed !== spec.font ? <div className="gp-foot caption-hint">所选字体不可用，已改用 {preview.fontUsed}。</div> : null}
    <div className="caption-footer"><span className="gp-foot">本机排字，不调用模型；生成与原图同尺寸的 PNG。</span>
      <button className="nt-btn primary" disabled={generating || !!invalid || !!me.captionError || me.captionPreviewBusy || !preview} onClick={() => {
        setGenerating(true);
        void applyCaptionToNewNode(id, spec).finally(() => setGenerating(false));
      }}>{generating ? <IcLoading size={14} /> : <IcCheck size={14} />}{generating ? '正在生成…' : '生成配字图'}</button>
    </div>
  </div>;
}
