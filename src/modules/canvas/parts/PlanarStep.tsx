import {useEffect, useLayoutEffect, useState as useViewState} from 'react';
import {useShallow} from 'zustand/react/shallow';
import type {ImageData} from '../../../core/types';
import {useBoard} from '../../../core/stores/boardStore';
import {resolveModelCard, useSettings} from '../../../core/stores/settingsStore';
import {useUi, pushError} from '../../../core/stores/uiStore';
import {useBackgroundSession} from '../../../core/backgroundSession';
import {nodeMainImage} from '../../../core/nodeEdit';
import {generatePlanarSheet, quotePlanarSheet, PLANAR_SHEET_RULES, type PlanarSheetQuote, type PlanarSheetSizeMemory} from '../../../core/planarSheet';
import {BANANA_ASPECTS, BANANA_SIZES, GPT_RATIOS, GPT_TIERS, familyPresets, gptSize, grsaiGptRoute, imageFamily, normalizeImageSize, parseRatio, type ImageFamily} from '../../../core/modelMeta';
import {useImageDims} from '../../../core/imageInfo';
import {abortNode, isAbortError, useRunTasks} from '../../../core/runControl';
import {errMsg, isTauri} from '../../../core/utils';
import {Thumb} from '../../../ui/Thumb';
import {ModelPicker} from '../../../ui/ModelPicker';
import {NumberInput} from '../../../ui/NumberInput';
import {ArIcon} from '../../../ui/AspectSelector';
import {IcLock, IcUnlock, IcImage} from '../../../ui/icons';
import {InfoTip} from '../../../ui/InfoTip';
import {ErrorNotice} from '../../../ui/ErrorNotice';
import {PopSelect} from '../../../ui/PopSelect';

/** 生成会话独立于当前步骤和面板挂载，关闭或返回不会停止请求。 */
export function PlanarStep({nodeId, onDirect, onContinue}: {nodeId: string; onDirect: () => void; onContinue?: () => void}) {
  const node = useBoard(s => s.nodes.find(n => n.id === nodeId));
  const meta = (node?.data as ImageData)?.planarSheet, sourceId = meta?.sourceNodeId ?? nodeId;
  const latest = useBoard(s=>{
    if(meta)return s.nodes.find(n=>n.id===nodeId);
    for(let n=s.nodes.length-1;n>=0;n--)if((s.nodes[n].data as ImageData)?.planarSheet?.sourceNodeId===sourceId)return s.nodes[n];
    return meta?s.nodes.find(n=>n.id===nodeId):undefined;
  });
  const sheets=useBoard(useShallow(s=>s.nodes.filter(n=>(n.data as ImageData).planarSheet?.sourceNodeId===sourceId).map(n=>n.id)));
  const sourceNode=useBoard(s=>s.nodes.find(n=>n.id===sourceId));
  const saved = (latest?.data as ImageData)?.planarSheet as (NonNullable<ImageData['planarSheet']> & PlanarSheetSizeMemory) | undefined;
  const boardId=useBoard(s=>s.activeId);
  const {useState, useRef} = useBackgroundSession(`parts-planar:${nodeId}:${boardId}`);
  const [prompt, setPrompt] = useState(saved?.prompt ?? PLANAR_SHEET_RULES), [model, setModel] = useState(saved?.modelId);
  const [width, setWidth] = useState(saved?.width ?? 2048), [height, setHeight] = useState(saved?.height ?? 1536);
  const [localBusy, setBusy] = useState(false), [error, setError] = useState(''), [tone, setTone] = useState<'info'|'error'>('error');
  const [locked, setLocked] = useState(false), lockRatio = useRef(width / height);
  const [aspect, setAspect] = useState<string | undefined>(saved?.aspect), [resolution, setResolution] = useState(() => {
    if(saved?.resolution && BANANA_SIZES.includes(saved.resolution))return saved.resolution;
    if (!saved) return '2K';
    // 原生 Banana 按长边分档；OpenAI 换算按面积，2K 横图的长边可能超过 2560。
    let nativeBanana = false;
    try {const c = grsaiGptRoute(resolveModelCard('image', saved.modelId));nativeBanana = imageFamily(c) === 'banana' && c.protocol === 'gemini';} catch { /* 沿用已存宽高估算档位。 */ }
    const edge = nativeBanana ? Math.max(saved.width, saved.height) : Math.sqrt(saved.width * saved.height);
    return edge > 2560 ? '4K' : edge <= 1280 ? '1K' : '2K';
  });
  const [ratio, setRatio] = useState(saved?.ratio ?? (saved ? '' : 'source')), [multiple, setMultiple] = useState<number | undefined>(saved?.multiple), [alignment, setAlignment] = useState('');
  const [quote, setQuote] = useViewState<PlanarSheetQuote>();
  const models = useSettings(s => s.settings.models);
  let family: ImageFamily = 'generic', nativeBanana = false;
  try {const card=grsaiGptRoute(resolveModelCard('image', model));family=imageFamily(card);nativeBanana=family==='banana'&&card.protocol==='gemini';} catch { /* 生成前给出模型配置错误。 */ }
  const minimum=family==='gpt'||family==='flux'||family==='banana'&&!nativeBanana?16:8;
  const sizeFamily=family==='banana'&&!nativeBanana?'gpt':family, sizeMultiple=Math.max(minimum,multiple ?? minimum);
  const task = useRunTasks(s => s.tasks[`planar-sheet:${sourceId}`]);
  const busy = localBusy || !!task;
  const [now, setNow] = useViewState(Date.now());
  useEffect(() => {if (!busy) return; setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t);}, [busy]);
  const source = nodeMainImage(sourceNode), result = nodeMainImage(latest);
  const sourceDims = useImageDims(source);
  // 确认只属于当前参数；改回旧值也需要重新取得报价。
  useLayoutEffect(() => {setQuote(undefined);}, [sourceId, source, prompt, model, width, height, aspect, resolution, sizeMultiple, ratio, models]);
  let sizeError = '';
  try {normalizeImageSize(width,height,{multiple:sizeMultiple,family:sizeFamily});} catch (e) {sizeError=errMsg(e);}
  const alignSize = () => {
    try {
      const dims = normalizeImageSize(width,height,{multiple:sizeMultiple,family:sizeFamily});setWidth(dims.w);setHeight(dims.h);
      if (dims.adjusted || alignment) setAlignment(`已对齐为 ${dims.w}×${dims.h}（宽高需为 ${sizeMultiple} 的倍数）`);
    } catch {setAlignment('');}
  };
  const changeSize = (side: 'width' | 'height', value: number) => {
    setRatio('');setAspect(undefined);setQuote(undefined);
    if (side === 'width') {setWidth(value);if (locked) setHeight(Math.round(value / lockRatio.current));}
    else {setHeight(value);if (locked) setWidth(Math.round(value * lockRatio.current));}
  };
  const sourceRatio = sourceDims ? sourceDims.w / sourceDims.h : width / height;
  const ratios=family==='gpt'?GPT_RATIOS:family==='banana'?BANANA_ASPECTS:[...new Set(familyPresets(family).map(p=>p.ratio))];
  const tiers=family==='banana'?BANANA_SIZES:GPT_TIERS;
  const sizeFor = (r: string, tier=resolution, m=sizeMultiple) => {
    const proportion=r==='source'||r==='auto'?sourceRatio:parseRatio(r) ?? width/height;
    // OpenAI Banana 的实际适配器沿用 GPT 档位；原生 Banana 使用其 4K 面积与 4096 长边上限。
    if(family==='banana'&&!nativeBanana){const s=gptSize(`${proportion}:1`,tier);if(!s)throw Error('当前通道比例须在 1:3–3:1 之间');return normalizeImageSize(s.w,s.h,{multiple:m,family:'gpt'});}
    const area=tier==='1K'?1024**2:tier==='2K'?2048**2:nativeBanana?4096**2:3840*2160;
    return normalizeImageSize(Math.sqrt(area*proportion),Math.sqrt(area/proportion),{multiple:m,family:sizeFamily});
  };
  const chooseSize = (r=ratio||`${width}:${height}`,tier=resolution,m=sizeMultiple) => {
    try {const d=sizeFor(r,tier,m);setRatio(r);setResolution(tier);setMultiple(m);setWidth(d.w);setHeight(d.h);setAspect(family==='banana'&&BANANA_ASPECTS.includes(r)?r:undefined);lockRatio.current=d.w/d.h;setAlignment('');setError('');setQuote(undefined);} catch(e){setTone('info');setError(errMsg(e));}
  };
  const initialized = useRef(false),previousFamily=useRef(family);
  useEffect(()=>{if(!sourceDims)return;if(!initialized.current){initialized.current=true;if(!saved)chooseSize('source',resolution,sizeMultiple);}else if(previousFamily.current!==family){chooseSize(ratios.includes(ratio)||ratio==='source'?ratio:'source',resolution,Math.max(minimum,multiple??minimum));}previousFamily.current=family;},[sourceDims?.w,sourceDims?.h,family,minimum]);
  const fail = (e: unknown, validation=false) => {const message=errMsg(e);setTone(validation||isAbortError(e)?'info':'error');setError(message); if (!validation&&!isAbortError(e)) pushError('拆件重绘 · 平面总稿',message,{silent:true});};
  const options={aspect,resolution,multiple:sizeMultiple,ratio};
  const run = async (approved: PlanarSheetQuote) => {
    setBusy(true); setError('');
    setQuote(undefined);
    try {await generatePlanarSheet(sourceId, prompt, model, width, height, approved, nodeId, options);} catch (e) {fail(e);} finally {setBusy(false);}
  };
  const prepare = () => {
    setError('');
    try {const next = quotePlanarSheet(sourceId, prompt, model, width, height, options);if (next.needsConfirmation) setQuote(next);else void run(next);} catch (e) {fail(e,true);}
  };
  const vector = async () => {
    if (!latest) return; setBusy(true); setError('');
    try {const {openSmartVectorRebuild} = await import('../../../core/vectorRebuild/legacy'); await openSmartVectorRebuild(latest.id, {preset: 'flat', flatColors: 12, quality: 'high-fidelity', filterSpeckle: 1}); useUi.getState().setLayerEditorNodeId(null);} catch (e) {fail(e);} finally {setBusy(false);}
  };
  return <div className="qe-body qe-planar">
    {error && <ErrorNotice className="panel-notice" tone={tone} message={error} onClose={() => setError('')}/>}
    <section className="qe-preview"><div className="planar-previews">
      <figure><figcaption>原效果图</figcaption><div className="planar-preview">{source ? <Thumb src={source}/> : <span>原效果图不可用</span>}</div></figure>
      <figure><figcaption>平面总稿</figcaption><div className="planar-preview">{result ? <Thumb src={result}/> : <span>{busy ? '正在生成平面总稿…' : '等待生成平面总稿'}</span>}</div></figure>
    </div><p className="qe-hint">完整总稿会单独保存在画布，继续后再识别部件。</p></section>
    <section className="qe-controls">
      <h3>① 平面总稿 <InfoTip label="平面总稿说明">先把立体效果图转成完整的正面拆件总稿，再对总稿框选和重绘。生成沿用当前模型的预算与确认规则；关闭面板后继续运行。</InfoTip></h3>
      {sheets.length>1&&<label>已有平面总稿<PopSelect aria-label="已有平面总稿" triggerIcon value={latest?.id??''} options={sheets.map((id,index)=>({value:id,label:`平面总稿 ${index+1}${index===sheets.length-1?' · 最新':''}`,icon:<IcImage size={14}/>}))} onChange={id=>{useUi.setState({layerEditorMode:'quick',quickElementStep:1});useUi.getState().setLayerEditorNodeId(id);}}/></label>}
      <fieldset disabled={busy}>
        <details className="planar-prompt"><summary>平面化提示词 · 展开编辑</summary><textarea className="input" aria-label="平面化提示词" rows={10} value={prompt} onChange={e => setPrompt(e.target.value)}/></details>
        <div className="planar-settings"><label>绘画模型<ModelPicker role="image" value={model} onChange={v => {setModel(v);setAspect(undefined);setAlignment('');}} compact disabled={busy}/></label>
          <div className="planar-size-grid gp-scope"><div className="gp-sec-title">画面比例</div><div className="gp-grid ratios" role="group" aria-label="画面比例">
            <button className={`gp-cell ${ratio==='source'?'on':''}`} aria-pressed={ratio==='source'} disabled={!sourceDims} onClick={()=>chooseSize('source')}><IcImage size={14}/>跟随原效果图</button>
            {ratios.map(r=><button key={r} className={`gp-cell ${ratio===r?'on':''}`} aria-pressed={ratio===r} onClick={()=>chooseSize(r)}><ArIcon ratio={r}/>{r==='auto'?'自动':r}</button>)}
          </div><div className="gp-sec-title">分辨率</div><div className="gp-seg gp-pixel-tiers" role="group" aria-label="分辨率">{tiers.map(t=>{let label='比例不支持';try{const s=sizeFor(ratio||`${width}:${height}`,t);label=`${s.w}×${s.h}`;}catch{/* 无效比例保留就地提示。 */}return <button key={t} className={resolution===t?'on':''} aria-pressed={resolution===t} onClick={()=>chooseSize(ratio||`${width}:${height}`,t)}><span>{t}</span><small>{label}</small></button>;})}</div>
          <div className="gp-sec-title">尺寸倍数</div><div className="gp-seg" role="group" aria-label="尺寸倍数">{[8,16,32,64].map(m=><button key={m} className={sizeMultiple===m?'on':''} aria-pressed={sizeMultiple===m} disabled={m<minimum} title={m<minimum?`当前模型宽高至少为 ${minimum} 的倍数`:undefined} onClick={()=>chooseSize(ratio||`${width}:${height}`,resolution,m)}>{m}</button>)}</div></div>
          <div className="planar-size-fields"><label>宽（px）<NumberInput className="input sm" aria-label="目标宽 px" min={256} max={4096} step={sizeMultiple} value={width} onChange={e => changeSize('width', +e.target.value)} onBlur={alignSize}/></label>
            <button type="button" className="btn sm planar-size-lock" aria-label={locked ? '解锁宽高比例' : '锁定宽高比例'} title={locked ? '解锁宽高比例' : '锁定宽高比例'} aria-pressed={locked} onClick={() => {lockRatio.current = width / height;setLocked(!locked);}}>{locked ? <IcLock size={15}/> : <IcUnlock size={15}/>}</button>
            <label>高（px）<NumberInput className="input sm" aria-label="目标高 px" min={256} max={4096} step={sizeMultiple} value={height} onChange={e => changeSize('height', +e.target.value)} onBlur={alignSize}/></label></div>
          <p className="planar-size-summary">将生成 {width}×{height}</p>
          {sizeError ? <p className="qe-hint planar-size-error" role="alert">{sizeError}</p> : alignment && <p className="qe-hint" role="status">{alignment}</p>}
        </div>
        <button className="btn primary" disabled={!source || !!sizeError || !!quote} onClick={prepare}>{result ? '重新生成' : '生成平面总稿'}</button>
        {quote && <div className="qe-confirm" role="region" aria-label="确认生成平面总稿"><span>将生成 1 张平面总稿 · {quote.card.name} · {quote.card.model} · {quote.sizeLabel} · 预估 ¥{quote.cost.toFixed(2)}</span><button className="btn primary" onClick={() => void run(quote)}>确认生成</button><button className="btn" onClick={() => setQuote(undefined)}>取消</button></div>}
        {result && <><button className="btn primary" onClick={() => {if(onContinue&&latest?.id===nodeId)onContinue();else {useUi.setState({layerEditorMode: 'quick', quickElementStep: 2}); useUi.getState().setLayerEditorNodeId(latest!.id);}}}>用此总稿继续</button><button className="btn" onClick={() => {useUi.getState().setLayerEditorNodeId(null); useUi.getState().openMediaEdit(latest!.id, 'inpaint');}}>局部修正总稿</button>
          <details><summary>更多</summary><button className="btn sm" disabled={!isTauri} title={!isTauri ? '请在 MOMO 桌面端转换 SVG' : undefined} onClick={() => void vector()}>清理色块并转 SVG</button></details></>}
        <button className="btn" onClick={onDirect}>已是平面图，直接拆件</button>
      </fieldset>
      {busy && <div className="planar-progress" role="status"><span>{task?.progress ?? '正在生成平面总稿'} · {Math.max(0, Math.floor((now - (task?.startedAt ?? now)) / 1000))} 秒 · 关闭后继续运行</span><button className="btn sm" onClick={() => abortNode(`planar-sheet:${sourceId}`)}>取消</button></div>}
    </section>
  </div>;
}
