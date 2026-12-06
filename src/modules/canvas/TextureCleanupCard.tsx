import { useEffect, useMemo, useRef, useState } from 'react';
import { texturePrompt, textureStyles, type TextureStrength } from '../../core/textureCleanup';
import { createTextureOutput, textureCanvasLines, textureSourceDescription, type TextureLineInput } from '../../core/textureCleanupRuntime';
import { Thumb } from '../../ui/Thumb';
import { useBoard } from '../../core/stores/boardStore';
import { nodeMainImage } from '../../core/nodeImages';
import { isTauri } from '../../core/utils';
import { toast } from '../../core/stores/uiStore';
import { PopSelect } from '../../ui/PopSelect';
import { IcArrowL, IcCheck, IcChevronD, IcLoading } from '../../ui/icons';
import { ExternalDepBadge } from '../../ui/ExternalDepBadge';

export function TextureCleanupCard({ id, onBack, onDone, onMask }: { id: string; onBack: () => void; onDone: () => void; onMask: () => void }) {
  const [strength, setStrength] = useState<TextureStrength>('medium');
  const [style, setStyle] = useState<keyof typeof textureStyles>('original');
  const [notes, setNotes] = useState(() => textureSourceDescription(id));
  const [identifying,setIdentifying]=useState(false);
  const [descriptionSource,setDescriptionSource]=useState('');
  async function readDescription(controller: AbortController) {
    const board = useBoard.getState();
    const src = nodeMainImage(board.nodes.find(node => node.id === id), board.nodes, board.edges);
    if (!src) throw Error('请选择带图片的节点。');
    const { recognizeTextureSource } = await import('../../core/textureRecognition');
    const result = await recognizeTextureSource(src, controller.signal);
    controller.signal.throwIfAborted();
    const current = useBoard.getState();
    if (current.activeId !== board.activeId || nodeMainImage(current.nodes.find(node => node.id === id), current.nodes, current.edges) !== src)
      throw Error('原图已变化，请重新识别。');
    setNotes(result.text);
    setDescriptionSource(result.model);
    return result.text;
  }
  async function identify() {
    if (task.current) return;
    const controller = new AbortController();
    task.current = controller;
    setIdentifying(true);
    setError('');
    try { await readDescription(controller); }
    catch (error) { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : String(error)); }
    finally { if (task.current === controller) task.current = null; setIdentifying(false); }
  }
  const [chosenLine, setChosenLine] = useState<TextureLineInput | 'basic'>();
  const [probe, setProbe] = useState<{state:'idle'|'busy'|'ready'|'failed'; message?: string}>({state:isTauri ? 'busy' : 'idle'});
  const [attempt, setAttempt] = useState(0);
  const line = chosenLine === 'basic' ? undefined : chosenLine ?? (probe.state === 'ready' ? 'learned' : undefined);
  const checkInstall = isTauri && (!chosenLine || chosenLine === 'learned');
  useEffect(() => {
    if (!checkInstall) return;
    const controller = new AbortController();
    setProbe({state:'busy'});
    void import('../../core/textureNativeLine').then(module => module.probeNativeLine(controller.signal, attempt > 0))
      .then(() => { if (!controller.signal.aborted) setProbe({state:'ready'}); })
      .catch(error => { if (!controller.signal.aborted) setProbe({state:'failed', message: String(error instanceof Error ? error.message : error)}); });
    return () => controller.abort();
  }, [checkInstall, attempt]);
  const needsProbe = checkInstall && (probe.state === 'busy' || (chosenLine === 'learned' && probe.state !== 'ready'));
  const nodes = useBoard(state => state.nodes), edges = useBoard(state => state.edges);
  const lines = useMemo(() => textureCanvasLines(id, nodes, edges), [id, nodes, edges]);
  const [identity, setIdentity] = useState(true);
  const [direction, setDirection] = useState(textureStyles.original.prompt);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const task = useRef<AbortController | null>(null);
  useEffect(() => {
    setNotes(textureSourceDescription(id));setDescriptionSource('');
    return () => task.current?.abort();
  }, [id]);
  async function apply(recognizeMissing = true) {
    if (task.current) return;
    const controller = new AbortController();
    task.current = controller; setBusy(true); setError('');
    try {
      let description = notes.trim();
      if (!description && recognizeMissing) {
        setIdentifying(true);
        description = await readDescription(controller);
        setIdentifying(false);
      }
      await createTextureOutput(id, 'guides', strength, texturePrompt(style, description, identity, direction), controller.signal, identity,
        style === 'original' && !description && direction.trim() === textureStyles.original.prompt, line);
      if (!controller.signal.aborted) {
        toast('已准备重绘参考图，核对生图节点后可手动运行', 'ok');
        onDone();
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      task.current = null; setBusy(false); setIdentifying(false);
    }
  }
  const lineLabel = !chosenLine ? '自动净线' : chosenLine === 'basic' ? '从原图提取线稿' : chosenLine === 'learned' ? '本机精简线稿' : '画布线稿';
  return <>
    <div className="ne-card-head"><button type="button" className="icon-btn" aria-label="返回高清" onClick={onBack}><IcArrowL size={16}/></button><b>参考图重绘</b></div>
    <div className="gp-foot">{lineLabel + (identity ? ' · 原图外观与色彩' : ' · 色稿定光影')}</div>
    {notes.trim() && <div className="ne-inline"><span>{descriptionSource ? '原图描述 · ' + descriptionSource : '已带入画面描述'}</span>
      <button type="button" className="btn" disabled={busy || identifying} onClick={() => void identify()} title="调用当前视觉模型，计入其用量">重新识别原图</button></div>}
    <button type="button" className="btn primary" disabled={busy || identifying || needsProbe} onClick={() => void apply()}
      title={!notes.trim() ? '使用当前对话视觉模型识别原图，计入其用量。重绘由你手动运行。' : undefined}>
      {busy || identifying || (checkInstall && probe.state === 'busy') ? <IcLoading size={15}/> : <IcCheck size={15}/>}
      {identifying ? '正在识别原图…' : busy ? '处理中…' : checkInstall && probe.state === 'busy' ? '正在检查线稿环境…'
        : notes.trim() ? '创建重绘节点' : '识别原图并创建重绘节点'}
    </button>
    {!notes.trim() && <button type="button" className="btn" disabled={busy || identifying || needsProbe} onClick={() => void apply(false)}>仅在本机准备参考图</button>}
    {(busy||identifying) && <button type="button" className="btn" onClick={() => task.current?.abort()}>取消</button>}
    {error && <div role="alert">{error}</div>}
    {chosenLine === 'learned' && probe.state === 'failed' && <div role="alert">{probe.message} <button type="button" className="btn" onClick={() => setAttempt(value => value + 1)}>重新检查</button></div>}
    <details className="ne-more">
      <summary>高级设置<IcChevronD size={12}/></summary>
      <fieldset disabled={busy||identifying} style={{ border: 0, padding: '8px 0 0', margin: 0, display: 'grid', gap: 8 }}>
        <div className="ne-inline"><span>纹理强度</span><PopSelect aria-label="纹理强度" value={strength} disabled={busy}
          options={[{ value: 'light', label: '轻' }, { value: 'medium', label: '中' }, { value: 'strong', label: '强' }]}
          onChange={value => setStrength(value as TextureStrength)} /></div>
        <>
          {(isTauri || lines.length > 0 || chosenLine) && <div className="ne-inline"><span>结构线稿</span>{checkInstall && probe.state !== 'busy' ? <ExternalDepBadge kind="comfyui-python" status={probe.state === 'ready' ? 'ready' : 'missing'} detail="离线线稿使用本机 ComfyUI 内置 Python 与 ControlNet Aux 插件" /> : null}<PopSelect aria-label="结构线稿" title="选择结构线稿" value={typeof chosenLine === 'object' ? chosenLine.id : chosenLine ?? 'auto'} disabled={busy}
            options={[{value:'auto', label:'自动净线', desc: '优先使用已安装的本机线稿权重，否则从原图提取'},
              {value:'basic', label:'从原图提取'}, ...(isTauri ? [{value:'learned',label:'本机精简线稿',desc:'使用已安装的 ComfyUI 线稿权重'}] : []),
              ...lines.map(item => ({value:item.id, label:item.label, icon:<Thumb src={item.src} alt="" style={{width:32,height:28,objectFit:'contain'}}/>}))]}
            onChange={value => { setError(''); setAttempt(0); setChosenLine(value === 'auto' ? undefined : value === 'basic' || value === 'learned' ? value : lines.find(item => item.id === value)); }}/></div>}
          <label>画面与保留细节<textarea className="input nodrag" value={notes} placeholder="例如：古装女剑客，暗色衣料，深靛色夜山与薄雾" maxLength={1200} onChange={e => {setNotes(e.target.value);setDescriptionSource('');}}/></label>
          <div className="ne-inline"><span>画风</span><PopSelect aria-label="画风" value={style} disabled={busy}
            options={Object.entries(textureStyles).map(([value, item]) => ({ value, label: item.label }))}
            onChange={value => { const next = value as keyof typeof textureStyles; setStyle(next); setDirection(textureStyles[next].prompt); }} /></div>
          <label className="ne-inline"><input type="checkbox" checked={identity} onChange={e => setIdentity(e.target.checked)}/>附上原图作外观参考</label>
          <details><summary>调整画风描述</summary><textarea className="input nodrag" aria-label="画风描述" value={direction} maxLength={480} onChange={e => setDirection(e.target.value)}/></details>

        </>
      </fieldset>
    </details>
    <button type="button" className="btn" disabled={busy} onClick={onMask}>蒙版去纹理</button>
  </>;
}
