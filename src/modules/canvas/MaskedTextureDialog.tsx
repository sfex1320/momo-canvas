import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { filterBackgroundTone, filterMaskedTexture, compositeMaskedTexture } from '../../core/maskedTextureClient';
import { getMaskedTextureRepaintInfo, repaintMaskedTexture } from '../../core/maskedTextureRepaint';
import { saveMaskedTexture, textureSource } from '../../core/maskedTextureOutput';
import { assetUrl } from '../../core/services/assetFiles';
import { useBoard } from '../../core/stores/boardStore';
import { useSettings } from '../../core/stores/settingsStore';
import { toast } from '../../core/stores/uiStore';
import { errMsg } from '../../core/utils';
import { useDialogFocus } from '../../ui/useDialogFocus';
import { makeTextureMask, TextureMaskSurface, type MaskStroke, type MaskTool } from './TextureMaskSurface';
import './maskedTexture.css';

type View = 'original' | 'tone' | 'local' | 'repaint';
type Candidate = { url: string; name: string; model: string; note?: string };
const labels = { original: '原图', tone: '净化底色', local: '保边去纹', repaint: '局部重绘' };

export default function MaskedTextureDialog({ id, onClose }: {id: string; onClose: () => void}) {
  const [source] = useState(() => ({src: textureSource(id), boardId: useBoard.getState().activeId}));
  const [size, setSize] = useState<{w: number; h: number} | null>(null);
  const [strokes, setStrokes] = useState<MaskStroke[]>([]);
  const [tool, setTool] = useState<MaskTool | null>('paint'), [diameter, setDiameter] = useState(120);
  const [view, setView] = useState<View>('original'), [full, setFull] = useState(false);
  const [stripes, setStripes] = useState(true), [local, setLocal] = useState<Candidate>(), [painted, setPainted] = useState<Candidate>();
  const [tone, setTone] = useState<Candidate>();
  const [peek, setPeek] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<View | 'save' | null>(null);
  const dialog = useRef<HTMLDivElement>(null), task = useRef<AbortController | null>(null), mask = useRef<Blob | undefined>(undefined);
  const backgroundFile = useRef<HTMLInputElement>(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const close = () => { task.current?.abort(); closeRef.current(); };
  useDialogFocus(dialog, close);
  useEffect(() => {
    const verify = () => {
      if (!source.src || source.boardId !== useBoard.getState().activeId || source.src !== textureSource(id)) close();
    };
    verify();
    const unsubscribe = useBoard.subscribe(verify);
    return () => { task.current?.abort(); unsubscribe(); };
  }, [id, source]);
  useSettings(s => s.settings.models);
  useSettings(s => s.settings.customProtocols);
  const info = view === 'repaint' ? getMaskedTextureRepaintInfo() : null;
  const candidate = view === 'tone' ? tone : view === 'local' ? local : view === 'repaint' ? painted : undefined;
  const covered = !!size && strokes.some(s => s.tool === 'paint');
  function edit(next: MaskStroke[]) {
    task.current?.abort(); task.current = null; mask.current = undefined;
    setPeek(false); setStrokes(next); setLocal(undefined); setTone(undefined); setPainted(undefined); setBusy(null); setError(''); setView('original');
  }
  async function process(mode: Exclude<View, 'original'>, stripeFlag: boolean) {
    if (!source.src || !size || !covered || task.current) return;
    const controller = new AbortController(), signal = controller.signal;
    task.current = controller; setBusy(mode); setError('');
    try {
      const selection = mask.current ?? await makeTextureMask(size, strokes);
      signal.throwIfAborted(); mask.current = selection;
      if (mode === 'tone') {
        const result = await filterBackgroundTone(source.src, selection, signal);
        signal.throwIfAborted();
        const name = '蒙版净化底色';
        const kind = result.toneKind && {flat: '纯色', linear: '线性渐变', radial: '径向渐变'}[result.toneKind];
        setTone({url: result.url, name, model: name, note: kind ? '已识别' + kind + '底色。' : result.unchanged ? '选区像素无变化。' : '已局部处理背景色阶。'});
      } else if (mode === 'local') {
        const result = await filterMaskedTexture(source.src, selection, stripeFlag, signal);
        signal.throwIfAborted();
        const name = result.stripeApplied ? '蒙版保边去纹 · 规则条纹' : '蒙版保边去纹';
        setLocal({url: result.url, name, model: name, note: result.unchanged ? '选区已经干净，已保留原图。' : result.stripeApplied ? '已清理规则条纹。' : '已完成保边清理。'});
      } else {
        const selected = getMaskedTextureRepaintInfo();
        if (!selected.available) throw Error(selected.reason);
        const generated = await repaintMaskedTexture(id, source.src, selection, signal, local?.url);
        const url = await compositeMaskedTexture(source.src, generated, selection, signal);
        signal.throwIfAborted();
        setPainted({url, name: '蒙版局部重绘', model: selected.label});
      }
    } catch (failure) {
      if (!signal.aborted) setError(errMsg(failure));
    } finally {
      if (task.current === controller) { task.current = null; setBusy(null); }
    }
  }
  function compare(mode: View) {
    setPeek(false); setTool(null); setView(mode); setError('');
    if (mode === 'local' && !local && !busy) void process('local', stripes);
    if (mode === 'tone' && !tone && !busy) void process('tone', false);
  }
  function toggleStripes(value: boolean) {
    setStripes(value); setLocal(undefined); setError('');
    if (view === 'local') void process('local', value);
  }
  async function useOriginalBackground(file: File) {
    if (!source.src || !mask.current || task.current) return;
    const controller = new AbortController();
    const url = URL.createObjectURL(file);
    task.current = controller; setBusy('tone'); setError('');
    try {
      const result = await compositeMaskedTexture(source.src, url, mask.current, controller.signal, true);
      controller.signal.throwIfAborted();
      const name = '蒙版原底图回贴';
      setTone({url: result, name, model: name, note: '已使用原底图，可按住对比。'});
    } catch (failure) {
      if (!controller.signal.aborted) setError(errMsg(failure));
    } finally {
      URL.revokeObjectURL(url);
      if (task.current === controller) { task.current = null; setBusy(null); }
    }
  }
  async function apply() {
    if (!candidate || !source.src || !size || task.current) return;
    const controller = new AbortController(); task.current = controller; setBusy('save');
    try {
      await saveMaskedTexture(id, source.boardId, source.src, candidate.url, size, candidate.name, candidate.model);
      if (!controller.signal.aborted) { toast('去纹理结果已添加到画布', 'ok'); close(); }
    } catch (failure) { if (!controller.signal.aborted) setError(errMsg(failure)); }
    finally { if (task.current === controller) { task.current = null; setBusy(null); } }
  }
  const draw = (next: MaskTool) => { setPeek(false); setTool(next); setView('original'); setError(''); };
  const sourceUrl = source.src ? /^(asset:|blob:|https?:|data:)/i.test(source.src) ? source.src : assetUrl(source.src) : undefined;
  return createPortal(<div className="mt-backdrop nodrag nopan nowheel" onPointerDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
    <div className="mt-dialog" role="dialog" aria-modal="true" aria-label="蒙版去纹理" tabIndex={-1} ref={dialog}>
      <header><strong>蒙版去纹理</strong><button className="btn" aria-label="关闭" onClick={close}>关闭</button></header>
      <div className="mt-tools">
        <button className="btn mt-paint" aria-pressed={tool === 'paint'} onClick={() => draw('paint')}>涂抹</button>
        <button className="btn mt-protect" aria-pressed={tool === 'protect'} onClick={() => draw('protect')} title="用保护笔涂过的文字和 Logo 会保留原样">保护</button>
        <label>笔刷 <input type="range" aria-label="笔刷大小" min={2} max={600} value={diameter} onChange={e => setDiameter(+e.target.value)}/><output>{diameter} px</output></label>
        <button className="btn" disabled={!strokes.length || busy === 'save'} onClick={() => { edit(strokes.slice(0, -1)); setTool(tool ?? 'paint'); }}>撤销一笔</button>
      </div>
      <div className="mt-stage" data-full={full}><div className="mt-plane" style={size ? {
        width: full ? size.w : 'min(100cqw, calc(100cqh * ' + size.w / size.h + '))', aspectRatio: size.w + '/' + size.h
      } : undefined}>
        <img src={sourceUrl} alt="原图" draggable={false} onError={() => setError('无法打开原图')}
          onLoad={e => { const {naturalWidth:w, naturalHeight:h} = e.currentTarget;
            if (w*h > 24_000_000 || Math.max(w,h)>8192) setError('当前支持单边 8192 像素、总计 2400 万像素以内的图片');
            else setSize({w,h});
          }}/>
        {candidate && <img style={{ visibility: peek ? 'hidden' : 'visible' }} className="mt-candidate" alt={labels[view]} src={candidate.url} draggable={false}/>}
        {size && <TextureMaskSurface size={size} strokes={strokes} tool={busy === 'save' ? null : tool} diameter={diameter} onStroke={s => edit([...strokes, s])}/>}
      </div></div>
      <div className="mt-compare" role="group" aria-label="对比预览">
        {(Object.keys(labels) as View[]).map(mode => <button key={mode} className="btn" aria-pressed={!tool && view === mode}
          title={mode === 'tone' ? '清理所选纯色和渐变背景的杂色、色阶断层' : undefined}
          disabled={mode !== 'original' && (!covered || !!busy) || busy === 'save'} onClick={() => compare(mode)}>{labels[mode]}</button>)}
        {candidate && !tool && <button className="btn mt-peek" aria-pressed={peek}
          onPointerDown={e => { if (e.button === 0) { e.currentTarget.setPointerCapture(e.pointerId); setPeek(true); } }}
          onPointerUp={() => setPeek(false)} onLostPointerCapture={() => setPeek(false)} onBlur={() => setPeek(false)}
          onKeyDown={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setPeek(true); } }}
          onKeyUp={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setPeek(false); } }}>按住看原图</button>}
        <button className="btn mt-zoom" disabled={!size} aria-pressed={full} onClick={() => setFull(!full)}>{full ? '适应窗口' : '100%'}</button>
      </div>
      <div className="mt-options">
        {view === 'tone' && <>
          <input type="file" ref={backgroundFile} hidden accept="image/png" aria-label="选择原底图 PNG" onChange={e => {
            const file=e.currentTarget.files?.[0]; e.currentTarget.value=''; if(file)void useOriginalBackground(file);
          }}/>
          <button className="btn" disabled={!!busy || !mask.current} onClick={() => backgroundFile.current?.click()} title="使用已对齐、同尺寸的原始背景 PNG，只替换选区">使用原底图…</button>
        </>}
        {view === 'local' && <label title="仅在选区检测到周期条纹时处理"><input type="checkbox" checked={stripes} disabled={!!busy} onChange={e => toggleStripes(e.target.checked)}/> 自动抑制规则条纹</label>}
        <span role="status">{busy === 'tone' ? '正在净化底色…' : busy === 'local' ? '正在保边去纹…' : busy === 'repaint' ? '正在生成局部重绘…' : busy === 'save' ? '正在保存…' :
          tool === 'protect' ? '涂过的青色区域会保留原样。' : tool ? (covered ? '选区已画好，选择下方效果预览。' : '在需要处理的背景上涂抹。') :
          view === 'local' || view === 'tone' ? candidate?.note : view === 'repaint' ? info?.available ? [info.label,info.cost].filter(Boolean).join(' · ') : info?.reason : ''}</span>
        {view === 'repaint' && !painted && <button className="btn" disabled={!!busy || !info?.available || !covered} onClick={() => void process('repaint', stripes)}>生成重绘</button>}
      </div>
      <footer>{error && <span role="alert">{error}</span>}<button className="btn primary" disabled={!candidate || !!busy || !!tool} onClick={() => void apply()}>采用到画布</button></footer>
    </div></div>, document.body);
}

