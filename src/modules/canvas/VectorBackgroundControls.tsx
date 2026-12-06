/** 已有SVG的背景后处理；原结果由宿主保留，所有选择和预览均需人工确认。 */
import { useEffect, useRef, useState } from 'react';
import type { BackgroundKind, BackgroundModel } from '../../core/backgroundFit';
import type { VectorBackgroundInspection, VectorBackgroundResult } from '../../core/vectorBackground';
import { beginTask, endTask } from '../../core/runControl';
import { readImagePixels } from '../../core/imagePixels';
import { errMsg } from '../../core/utils';
import { PopSelect } from '../../ui/PopSelect';
import { NumberInput } from '../../ui/NumberInput';
import { IcVector, IcLayers, IcImage, IcSparkles, IcClose, IcUndo } from '../../ui/icons';
import './vectorBackground.css';

type Props = {
  svg: string; sourceSrc?: string; sourceHash?: string; nodeId: string; boardId: string; disabled?: boolean;
  onApply: (result: VectorBackgroundResult, signal: AbortSignal) => Promise<void>;
  onBusy?: (busy: boolean) => void; onRestore?: () => void;
};
const kinds = [
  { value: 'solid', label: '纯色', icon: <IcImage size={14} /> },
  { value: 'linear', label: '线性渐变', icon: <IcLayers size={14} /> },
  { value: 'radial', label: '径向渐变', icon: <IcVector size={14} /> },
  { value: 'auto', label: '自动拟合', icon: <IcSparkles size={14} /> },
  { value: 'smooth', label: '柔光曲面（近似渐变）', icon: <IcSparkles size={14} /> },
];
const dataSvg = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

export function VectorBackgroundControls({ svg, sourceSrc, sourceHash, nodeId, boardId, disabled, onApply, onBusy, onRestore }: Props) {
  const [inspection, setInspection] = useState<VectorBackgroundInspection>();
  const [selected, setSelected] = useState<string[]>([]);
  const [kind, setKind] = useState<BackgroundKind | 'auto'>('solid');
  const [model, setModel] = useState<BackgroundModel>();
  const [result, setResult] = useState<VectorBackgroundResult>();
  const [confirmed, setConfirmed] = useState(false), [acceptedDifference, setAcceptedDifference] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [sourceWarning, setSourceWarning] = useState('');
  const [showBefore, setShowBefore] = useState(false);
  const [box, setBox] = useState<{ x: number; y: number; width: number; height: number }>();
  const stage = useRef<HTMLDivElement>(null), drag = useRef<{ x: number; y: number; pointerId: number } | undefined>(undefined);
  const active = useRef<AbortController | null>(null), generation = useRef(0);
  const prepared = useRef<{ svg: string; sourceSrc?: string; sourceHash?: string } | undefined>(undefined);
  const callbacks = useRef({ onApply, onBusy }); callbacks.current = { onApply, onBusy };
  const applyLock = useRef(false);
  const cancel = () => { active.current?.abort(); };
  const setActivity = (value: boolean) => { setBusy(value); callbacks.current.onBusy?.(value); };

  useEffect(() => {
    const controller = new AbortController(), current = ++generation.current;
    active.current?.abort(); active.current = controller;
    prepared.current = undefined;
    setInspection(undefined); setSelected([]); setModel(undefined); setResult(undefined); setConfirmed(false); setError(''); setSourceWarning(''); setActivity(true);
    const taskId = `vector-background:${nodeId}`, owned = beginTask(taskId, '分析矢量背景', { nodeId, boardId, editor: 'vector' });
    const signal = AbortSignal.any([controller.signal, owned]);
    void import('../../core/vectorBackground').then(api => api.inspectVectorBackground(svg, { signal })).then(value => {
      if (signal.aborted || current !== generation.current) return;
      setInspection(value); setSelected(value.suggestedKeys);
    }).catch(e => { endTask(taskId, owned, { error: errMsg(e), cancelled: signal.aborted }); if (!signal.aborted && current === generation.current) setError(errMsg(e)); }).finally(() => {
      endTask(taskId, owned, { cancelled: signal.aborted });
      if (current === generation.current && active.current === controller) { active.current = null; setActivity(false); }
    });
    return () => { ++generation.current; controller.abort(); active.current?.abort(); callbacks.current.onBusy?.(false); };
  }, [svg, sourceSrc, sourceHash, nodeId, boardId]);

  const invalidate = () => { cancel(); prepared.current = undefined; setResult(undefined); setAcceptedDifference(false); setError(''); };
  const chooseObjects = (keys: string[]) => { invalidate(); setSelected(keys); setModel(undefined); setConfirmed(false); };
  const toggle = (key: string) => chooseObjects(selected.includes(key) ? selected.filter(k => k !== key) : [...selected, key]);
  const editModel = (next: BackgroundModel) => { invalidate(); setModel(next); };
  const preview = async (refit = false) => {
    if (disabled || busy || !inspection || !selected.length || !confirmed) return;
    const controller = new AbortController(), current = generation.current;
    active.current = controller; setActivity(true); setError(''); setResult(undefined); setAcceptedDifference(false);
    const taskId = `vector-background:${nodeId}`, owned = beginTask(taskId, '预览矢量背景', { nodeId, boardId, editor: 'vector' });
    const signal = AbortSignal.any([controller.signal, owned]);
    try {
      const api = await import('../../core/vectorBackground'); signal.throwIfAborted();
      let fitted = model;
      if (!fitted || refit) {
        let source;
        if (sourceSrc) {
          try {
            const { fetchBytes } = await import('../../core/services/assetFiles');
            const { bytes, mime } = await fetchBytes(sourceSrc); signal.throwIfAborted();
            if (sourceHash) { const { sha256Hex } = await import('../../core/vectorRebuild/hash'); if (await sha256Hex(bytes) !== sourceHash) throw Error('保留的源位图内容已变化，请重新建立矢量草稿'); }
            const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime }));
            try { source = await readImagePixels(url, { signal }); } finally { URL.revokeObjectURL(url); }
          }
          catch (e) { signal.throwIfAborted(); throw Error(`无法读取对应源位图：${errMsg(e)}`); }
        }
        const fit = await api.fitVectorBackground(svg, { selectedKeys: selected, kind, source, signal });
        signal.throwIfAborted(); fitted = fit.model; setModel(fitted); setSourceWarning(fit.warning ?? '');
      }
      const next = await api.replaceVectorBackground(svg, { selectedKeys: selected, model: fitted, signal });
      signal.throwIfAborted(); if (current !== generation.current) return;
      prepared.current = { svg, sourceSrc, sourceHash }; setModel(next.model); setResult(next); setShowBefore(false);
    } catch (e) { endTask(taskId, owned, { error: errMsg(e), cancelled: signal.aborted }); if (!signal.aborted && current === generation.current) setError(errMsg(e)); }
    finally { endTask(taskId, owned, { cancelled: signal.aborted }); if (current === generation.current && active.current === controller) { active.current = null; setActivity(false); } }
  };
  const apply = async () => {
    if (!result || disabled || busy || applyLock.current || result.warning && !acceptedDifference) return;
    if (prepared.current?.svg !== svg || prepared.current.sourceSrc !== sourceSrc || prepared.current.sourceHash !== sourceHash) { invalidate(); setError('矢量来源已变化，请重新预览背景'); return; }
    applyLock.current = true;
    const controller = new AbortController(); active.current = controller; setActivity(true); setError('');
    const taskId = `vector-background:${nodeId}`, owned = beginTask(taskId, '保存矢量背景', { nodeId, boardId, editor: 'vector' });
    const signal = AbortSignal.any([controller.signal, owned]), current = generation.current;
    try { await callbacks.current.onApply(result, signal); }
    catch (e) { endTask(taskId, owned, { error: errMsg(e), cancelled: signal.aborted }); if (!signal.aborted && current === generation.current) setError(errMsg(e)); }
    finally { endTask(taskId, owned, { cancelled: signal.aborted }); applyLock.current = false; if (current === generation.current && active.current === controller) { active.current = null; setActivity(false); } }
  };
  const point = (event: React.PointerEvent) => {
    const bounds = stage.current?.getBoundingClientRect(), vb = inspection?.viewBox;
    if (!bounds || !vb) return;
    return { x: vb[0] + (event.clientX - bounds.left) / bounds.width * vb[2], y: vb[1] + (event.clientY - bounds.top) / bounds.height * vb[3] };
  };
  const releaseSelection = (event: React.PointerEvent) => {
    const start = drag.current, p = point(event); drag.current = undefined; setBox(undefined);
    if (!start || !p || !inspection) return;
    const width = Math.abs(p.x - start.x), height = Math.abs(p.y - start.y);
    if (Math.max(width / inspection.viewBox[2], height / inspection.viewBox[3]) < .01) {
      const hits = inspection.objects.filter(o => p.x >= o.bounds.x && p.x <= o.bounds.x + o.bounds.width && p.y >= o.bounds.y && p.y <= o.bounds.y + o.bounds.height).sort((a, b) => a.area - b.area);
      if (hits[0]) toggle(hits[0].key);
    } else {
      const x = Math.min(p.x, start.x), y = Math.min(p.y, start.y);
      const keys = inspection.objects.filter(o => o.bounds.x >= x && o.bounds.y >= y && o.bounds.x + o.bounds.width <= x + width && o.bounds.y + o.bounds.height <= y + height).map(o => o.key);
      chooseObjects([...new Set([...selected, ...keys])]);
    }
  };
  return <section className="vector-background gp-scope" aria-label="矢量背景调整" aria-busy={busy}>
    <header><b><IcVector size={15} />背景调整</b>{onRestore ? <button className="btn sm" disabled={disabled || busy} onClick={onRestore}><IcUndo size={13} />恢复调整前</button> : null}</header>
    <p className="gp-hint">先确认背景对象，再合并为一个底层对象。前景保留；原稿可恢复。框选按对象外框，需核对列表。</p>
    {inspection ? <>
      <div ref={stage} className="vector-background-stage" style={{ aspectRatio: `${inspection.width}/${inspection.height}` }} data-node-interactive
        onPointerDown={e => { if (busy || disabled || e.button !== 0) return; const p = point(e); if (p) { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { ...p, pointerId: e.pointerId }; } }}
        onPointerMove={e => { const p = point(e), start = drag.current; if (p && start) setBox({ x: Math.min(p.x, start.x), y: Math.min(p.y, start.y), width: Math.abs(p.x - start.x), height: Math.abs(p.y - start.y) }); }}
        onPointerUp={releaseSelection} onPointerCancel={() => { drag.current = undefined; setBox(undefined); }}>
        <img src={dataSvg(result && !showBefore ? result.svg : inspection.svg)} alt="矢量背景预览" draggable={false} />
        <svg viewBox={inspection.viewBox.join(' ')} aria-hidden="true">
          {(!result || showBefore) && inspection.objects.filter(o => selected.includes(o.key)).map(o => <rect key={o.key} {...o.bounds} className="vector-background-selection" />)}
          {box ? <rect {...box} className="vector-background-drag" /> : null}
        </svg>
      </div>
      {result ? <div className="vector-background-actions"><button className="btn sm" aria-pressed={showBefore} onClick={() => setShowBefore(true)}>调整前</button><button className="btn sm" aria-pressed={!showBefore} onClick={() => setShowBefore(false)}>调整后</button></div> : null}
      <div className="vector-background-actions"><span className="gp-hint">已选 {selected.length} / {inspection.objects.length} 个对象</span><button className="btn sm" disabled={busy || disabled} onClick={() => chooseObjects(inspection.suggestedKeys)}>使用自动建议</button><button className="btn sm" disabled={busy || disabled} onClick={() => chooseObjects([])}>清空选择</button></div>
      <details><summary>核对背景对象</summary><div className="vector-background-objects">{inspection.objects.slice(0, 300).map(o => <label key={o.key}><input type="checkbox" disabled={busy || disabled} checked={selected.includes(o.key)} onChange={() => toggle(o.key)} /><span className="vector-background-swatch" style={{ background: o.color ?? 'transparent' }} /><span>{o.label}</span><small>{(o.area / (inspection.width * inspection.height) * 100).toFixed(1)}%</small></label>)}</div>{inspection.objects.length > 300 ? <p className="gp-hint">列表仅显示前300项，其余可在图上框选；过于细碎时建议先做相近色合并。</p> : null}</details>
      <label className="vector-background-check"><input type="checkbox" disabled={busy || disabled} checked={confirmed} onChange={e => { setConfirmed(e.target.checked); setResult(undefined); }} />已确认所选对象均为背景</label>
      <PopSelect aria-label="矢量背景类型" title="矢量背景类型" value={kind} triggerIcon options={kinds} disabled={busy || disabled} onChange={v => { invalidate(); setKind(v as typeof kind); setModel(undefined); }} />
      {model ? <div className="vector-background-model">
        <span className="gp-hint">{model.kind === 'solid' ? '背景颜色' : '颜色节点（位置0–1）'}</span>
        {model.stops.map((stop, i) => <div className="vector-background-stop" key={i}>
          <input type="color" aria-label={`背景颜色${i + 1}`} disabled={busy || disabled} value={stop.color} onChange={e => editModel({ ...model, stops: model.stops.map((s, n) => n === i ? { ...s, color: e.target.value.toUpperCase() } : s) })} />
          <span>{stop.color}</span>{model.kind !== 'solid' ? <NumberInput className="input sm" aria-label={`背景节点位置${i + 1}`} min={i ? model.stops[i - 1].position + .001 : 0} max={i + 1 < model.stops.length ? model.stops[i + 1].position - .001 : 1} step={.01} value={stop.position} disabled={busy || disabled} onChange={e => { const v = e.target.valueAsNumber; if (v >= 0 && v <= 1 && (!i || v > model.stops[i - 1].position) && (i + 1 === model.stops.length || v < model.stops[i + 1].position)) editModel({ ...model, stops: model.stops.map((s, n) => n === i ? { ...s, position: v } : s) }); }} /> : null}
          {model.kind !== 'solid' && model.stops.length > 2 ? <button className="btn sm" aria-label={`删除背景节点${i + 1}`} disabled={busy || disabled} onClick={() => editModel({ ...model, stops: model.stops.filter((_, n) => i !== n) })}><IcClose size={12} /></button> : null}
        </div>)}
        {model.kind !== 'solid' && model.kind !== 'smooth' ? <button className="btn sm" disabled={busy || disabled || model.stops.length >= 8} onClick={() => { let index = 0; for (let i = 1; i < model.stops.length - 1; i++) if (model.stops[i + 1].position - model.stops[i].position > model.stops[index + 1].position - model.stops[index].position) index = i; const stops = [...model.stops]; stops.splice(index + 1, 0, { position: (stops[index].position + stops[index + 1].position) / 2, color: stops[index].color }); editModel({ ...model, stops }); }}>添加颜色节点</button> : null}
        {model.kind === 'linear' ? <label>方向（度）<NumberInput className="input sm" aria-label="矢量渐变方向" value={Number((model.angle ?? 0).toFixed(1))} step={.1} disabled={busy || disabled} onChange={e => editModel({ ...model, angle: e.target.valueAsNumber })} /></label> : null}
        {model.kind === 'radial' ? <div className="vector-background-radial">{(['圆心X', '圆心Y', '半径', '椭圆比'] as const).map((label, i) => <label key={label}>{label}<NumberInput className="input sm" aria-label={`矢量渐变${label}`} value={i < 2 ? (model.center ?? [.5, .5])[i] : i === 2 ? model.radius ?? 1 : model.aspect ?? 1} min={i < 2 ? 0 : .01} max={i < 2 ? 1 : 4} step={.01} disabled={busy || disabled} onChange={e => { const value = e.target.valueAsNumber; if (i < 2) { const center: [number, number] = [...(model.center ?? [.5, .5])]; center[i] = value; editModel({ ...model, center }); } else editModel({ ...model, [i === 2 ? 'radius' : 'aspect']: value }); }} /></label>)}</div> : null}
      </div> : null}
      {inspection.warnings.map((warning, i) => <p className="gp-hint" key={i}>{warning}</p>)}
    </> : <p className="gp-hint">{busy ? '正在分析背景对象…' : '暂未读取到可调整对象'}</p>}
    {sourceWarning ? <p className="gp-hint">{sourceWarning}</p> : null}
    {result ? <><p className="gp-hint" role="status">{result.summary}</p><p className="gp-hint">原尺寸前景复检：{result.comparison.pixels} 像素，最大通道差 {result.comparison.maxDifference}，平均差 {result.comparison.meanDifference.toFixed(3)}</p>{result.warning ? <><p className="gp-hint" role="alert">{result.warning}</p><label className="vector-background-check"><input type="checkbox" checked={acceptedDifference} onChange={e => setAcceptedDifference(e.target.checked)} />已检查差异，保留原稿并继续</label></> : null}</> : null}
    {error ? <p className="vector-background-error" role="alert">{error}</p> : null}
    <div className="vector-background-actions"><button className="btn sm" disabled={disabled || busy || !confirmed || !selected.length} onClick={() => void preview()}>预览调整</button>{model ? <button className="btn sm" disabled={disabled || busy || !confirmed || !selected.length} onClick={() => void preview(true)}>重新拟合</button> : null}<button className="btn sm primary" disabled={disabled || busy || !result || !!result.warning && !acceptedDifference} onClick={() => void apply()}>保存背景结果</button>{busy ? <button className="btn sm" onClick={cancel}>取消</button> : null}</div>
  </section>;
}
