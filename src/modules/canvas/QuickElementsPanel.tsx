import {PartsModeSwitch} from './parts/PartsModeSwitch';
import {useEffect, useRef as useViewRef, useState as useViewState} from 'react';
import type {ImageData, QuickElementItem, QuickElementJob} from '../../core/types';
import {useBoard} from '../../core/stores/boardStore';
import {useUi, pushError} from '../../core/stores/uiStore';
import {InfoTip} from '../../ui/InfoTip';
import {PartItemPopover} from './parts/PartItemPopover';
import {PartsBatchPopover} from './parts/PartsBatchPopover';
import {PartsPopover} from './parts/PartsPopover';
import {PlanarStep} from './parts/PlanarStep';
import {AssembleStep} from './parts/AssembleStep';
import {ExportStep} from './parts/ExportStep';
import {partsAssemblyCurrent} from '../../core/partsAssembly';
import {nodeMainImage} from '../../core/nodeEdit';
import {uid, errMsg} from '../../core/utils';
import {newQuickElements, editQuickElements, latestQuickElements, planQuickElements, detectQuickElementsLocal, describeQuickElements, runQuickElements,
  quoteQuickElements, stopQuickElements, applyQuickElementMask, publishQuickElements,
  downloadQuickElements, connectQuickElementEnhance} from '../../core/quickElements';
import {quickElementReady, mergeQuickItems} from '../../core/quickElementRules';
import {useBackgroundSession} from '../../core/backgroundSession';
import {beginTask,endTask,updateTask,useRunTasks} from '../../core/runControl';
import {clampPosterPlanBox} from '../../core/poster/manualPlan';
import {PosterPlanOverlay} from './PosterPlanOverlay';
import {PrecisionCutout} from './PrecisionCutout';
import {PopSelect} from '../../ui/PopSelect';
import {ErrorNotice} from '../../ui/ErrorNotice';
import {IcClose, IcPlus, IcTrash, IcMerge, IcWand, IcScan} from '../../ui/icons';
import './posterRebuild.css';
import './quickElements.css';

// 关闭重开仍记得已提示的识图错误；新草稿或新错误会再次提示。
const shownPlanErrors = new Map<string, string | undefined>();
type RemovedParts = {jobId: string; items: QuickElementItem[]; ids: string[]; selectedId: string; mergeIds: string[]};

/** 快速素材与海报精修共用一个元素入口，任务、结果和检查状态写入原图片草稿。 */
export function QuickElementsPanel({nodeId, onClose, onPoster}: {nodeId: string; onClose: () => void; onPoster: () => void}) {
  const {useState,useRef}=useBackgroundSession(`quick:${nodeId}`);
  const nodes = useBoard(state => state.nodes), node = nodes.find(n => n.id === nodeId), src = nodeMainImage(node);
  const meta = (node?.data as ImageData)?.planarSheet;
  const requestedStep = useUi(s => s.quickElementStep);
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(() => requestedStep ?? (meta ? 2 : 1));
  const [direct, setDirect] = useState(!!meta);
  useEffect(() => {if (requestedStep) {setStep(requestedStep); useUi.setState({quickElementStep: null});}}, [requestedStep]);
  const [job, setJob] = useState<QuickElementJob>(), [localBusy, setBusy] = useState(false), [error, setError] = useState(''), [progress, setProgress] = useState('');
  const [tone, setTone] = useState<'info' | 'error'>('error');
  const info = (message: string) => {setTone('info'); setError(message);};
  const fail = (message: string) => {setTone('error'); setError(message); pushError('拆件重绘', message, {silent:true});};
  const registered = useRunTasks(state => job ? !!state.tasks[`quick-elements:${job.id}`] : false);
  const busy = localBusy || registered;
  const [selectedId, setSelectedId] = useState(''), [preview, setPreview] = useState<'source' | 'result'>('source');
  const [background, setBackground] = useState<'checker' | 'white' | 'black'>('checker');
  const [actualPixels, setActualPixels] = useState(false);
  const [precision, setPrecision] = useState<QuickElementItem>(), [quote, setQuote] = useState<ReturnType<typeof quoteQuickElements>>();
  const [itemPopoverId, setItemPopoverId] = useViewState(''), [batchOpen, setBatchOpen] = useViewState(false), [mergeIds, setMergeIds] = useViewState<string[]>([]);
  const itemAnchor = useViewRef<HTMLElement>(null), batchAnchor = useViewRef<HTMLButtonElement>(null), quoteAnchor = useViewRef<HTMLElement>(null);
  const [clearConfirm, setClearConfirm] = useViewState(false), [removed, setRemoved] = useViewState<RemovedParts>();
  const dragCheck = useViewRef<{pointerId:number; target:boolean; y:number; visited:Set<string>} | undefined>(undefined);
  const deleteFromKey = useViewRef<() => void>(() => {});
  useEffect(() => {setItemPopoverId(''); setBatchOpen(false); setMergeIds([]); setQuote(undefined); setClearConfirm(false);}, [step, nodeId, src]);
  useEffect(() => {setRemoved(undefined);}, [nodeId, src]);
  useEffect(() => {if (!removed) return; const timer=setTimeout(()=>setRemoved(undefined),5000); return ()=>clearTimeout(timer);},[removed]);
  useEffect(() => {if (!busy) setProgress('');}, [busy]);
  useEffect(() => {if (!precision) return;
    document.querySelector<HTMLElement>('[aria-label="精细蒙版"] button')?.focus();
    const key = (e: KeyboardEvent) => {if (e.key === 'Escape' && !document.querySelector('.pop-layer')) {e.preventDefault(); e.stopPropagation(); setPrecision(undefined);}};
    window.addEventListener('keydown', key, true); return () => window.removeEventListener('keydown', key, true);
  }, [precision]);
  const precisionNavigation=useUi(s=>s.precisionNavigation);
  useEffect(()=>{
    if(!job||precisionNavigation?.nodeId!==nodeId)return;
    const item=job.items.find(item=>item.id===precisionNavigation.itemId);
    if(item?.result?.src===precisionNavigation.src)setPrecision(item);
    useUi.setState({precisionNavigation:null});
  },[precisionNavigation,job,nodeId]);
  useEffect(()=>{if(precision&&job?.items.find(i=>i.id===precision.id)?.result?.src!==precision.result?.src)setPrecision(undefined);},[job,precision]);
  const dialog = useRef<HTMLElement>(null), mounted = useRef(true), working = useRef(false);
  useEffect(() => {mounted.current = true; const controller = new AbortController();
    if (src) void newQuickElements(nodeId, src, controller.signal).then(value => {if (mounted.current) setJob(value);}).catch(e => {
      if (!controller.signal.aborted && mounted.current) fail(errMsg(e));
    }); else info('此节点没有可拆件的图片');
    return () => {};
  }, [nodeId, src]);
  useEffect(() => {if (!job) return; const latest = latestQuickElements(job); if (latest.revision !== job.revision) setJob(latest);
  }, [nodes, job]);
  useEffect(() => {if (!job) return; if (job.planError && shownPlanErrors.get(job.id) !== job.planError) fail(job.planError); shownPlanErrors.set(job.id,job.planError);}, [job?.id, job?.planError]);
  useEffect(()=>{dialog.current?.querySelector<HTMLElement>('button')?.focus();},[nodeId,!!job]);
  useEffect(() => {
    const el = dialog.current; if (!el) return;
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || precision || document.querySelector('.pop-layer')) return;
      if (e.key === 'Escape') {e.preventDefault(); if (error) setError(''); else if (clearConfirm) setClearConfirm(false); else if (mergeIds.length) setMergeIds([]); else onClose();}
      if ((e.key === 'Delete' || e.key === 'Backspace') && !(e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="spinbutton"]'))) {e.preventDefault(); deleteFromKey.current();}
      if (e.key === 'Tab') {
        const list = Array.from(el.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), summary')).filter(n => n.getClientRects().length);
        const first = list[0], last = list[list.length - 1];
        if (e.shiftKey && document.activeElement === first) {e.preventDefault(); last?.focus();}
        else if (!e.shiftKey && document.activeElement === last) {e.preventDefault(); first?.focus();}
      }
    }; el.addEventListener('keydown', key); return () => el.removeEventListener('keydown', key);
  }, [onClose, precision, !!job, mergeIds, error, clearConfirm]);
  const patch = (value: Partial<QuickElementJob>) => {if (!job) return; try {setJob(editQuickElements(latestQuickElements(job), value)); setQuote(undefined);} catch (e) {info(errMsg(e));}};
  const patchItem = (id: string, value: Partial<QuickElementItem>) => patch({items: job!.items.map(i => i.id === id ? {...i, ...value} : i)});
  const action = async (fn: () => Promise<QuickElementJob | void>, failureIds?: string[]) => {
    if (working.current || busy) return; working.current = true; setBusy(true); setError('');
    const taskId=`quick-panel:${nodeId}`,signal=beginTask(taskId,step===2?'识别框选':step===4?'原位组装':step===5?'拆件导出':'高清重绘',{nodeId,boardId:job?.boardId,editor:'quick'}),stop=()=>{if(job)stopQuickElements(job);};signal.addEventListener('abort',stop);
    let failure:string|undefined;
    try {const value = await fn(); if (value && mounted.current) {setJob(value); const failures=failureIds?value.items.filter(i=>failureIds.includes(i.id)&&i.status==='failed'):[]; if(failures.length){failure=failures.map(i=>`${i.name}：${i.error || '处理失败'}`).join('；');fail(failure);}}} catch (e) {const message=errMsg(e);if(message!=='已取消导出'&&!signal.aborted){failure=message;if(job)shownPlanErrors.set(job.id,latestQuickElements(job).planError);if (mounted.current) fail(failure);}}
    finally {signal.removeEventListener('abort',stop);endTask(taskId,signal,{error:failure});working.current = false; if (mounted.current) {setBusy(false); setProgress(''); if (job) setJob(latestQuickElements(job));}}
  };
  const report = (message: string) => {updateTask(`quick-panel:${nodeId}`,{progress:message});if (mounted.current) setProgress(message);};
  const selected = job?.items.find(i => i.id === selectedId) ?? job?.items[0], result = selected?.result;
  const popupItem = job?.items.find(i => i.id === itemPopoverId);
  const mergeSelection = mergeIds.filter(id => job?.items.some(i => i.id === id));
  const toggleMerge = (id: string) => setMergeIds(ids => ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id]);
  const chosen = job?.items.filter(i => i.selected) ?? [];
  const ready = chosen.filter(item => quickElementReady(job!, item)), hasReady = !!ready.length;
  const begin = (ids?: string[], failuresOnly = false, anchor?: HTMLElement) => {if (!job) return; try {
    const approved = quoteQuickElements(job, ids, failuresOnly); setError('');
    if ([...approved.cards.values()].every(card => card.protocol === 'codex')) void action(() => runQuickElements(job, approved.ids, 'redraw', report, approved), approved.ids);
    else {quoteAnchor.current = anchor ?? batchAnchor.current; setQuote(approved);}
  } catch (e) {const message=errMsg(e);if(/请勾选|没有需要重试/.test(message))info(message);else fail(message);}};
  const local = (kind: 'crop' | 'clean', ids?: string[]) => {if (job) {const targets=ids ?? chosen.map(i=>i.id);void action(async () => {
    const value = await runQuickElements(job, targets, kind, report);
    if (kind === 'clean') {
      const skipped = job.items.filter(i => targets.includes(i.id) && i.result?.alpha.kind === 'transparent').length;
      const fallback = value.items.some(i => targets.includes(i.id) && job.items.find(before => before.id === i.id)?.result?.alpha.kind !== 'transparent' && i.status === 'done' && i.result?.notice?.includes('未能取得总稿轮廓'));
      const message = [skipped ? `跳过 ${skipped} 件已透明` : '', fallback ? '未能取得总稿轮廓，抠底可能不准' : ''].filter(Boolean).join('；');
      if (message) info(message);
    }
    return value;
  }, targets.filter(id => kind !== 'clean' || job.items.find(i => i.id === id)?.result?.alpha.kind !== 'transparent'));}};
  const add = () => {const id = uid(10), n=Math.max(0,...job!.items.map(i=>Number(i.name.match(/^部件\s*(\d+)$/)?.[1]) || 0))+1; patch({detection:job!.detection ?? 'manual',items: [...job!.items, {id, name: `部件 ${n}`, role: 'decoration', description: '', box: [.1, .1, .3, .3], selected: true, status: 'idle'}]}); setSelectedId(id); setPreview('source');};
  const changeBox = (id: string, box: QuickElementItem['box']) => patchItem(id, {box: clampPosterPlanBox(box, [1 / job!.sourceSize.width, 1 / job!.sourceSize.height]), status: 'idle'});
  const selectItem = (id: string) => {setSelectedId(id); setPreview(step === 3 && job?.items.find(i => i.id === id)?.result ? 'result' : 'source');};
  const merge = () => {if (!job) return; try {const items = mergeQuickItems(job.items, mergeSelection); patch({items}); setSelectedId(items.find(i => mergeSelection.includes(i.id))!.id); setMergeIds([]); setItemPopoverId(''); setPreview('source');} catch (e) {info(errMsg(e));}};
  const remove = (ids: string[]) => {
    if (!job || busy || quote || !ids.length) return;
    const current=latestQuickElements(job), deleting=current.items.filter(i=>ids.includes(i.id)); if(!deleting.length)return;
    setRemoved({jobId:job.id,items:current.items,ids:deleting.map(i=>i.id),selectedId:selected?.id ?? '',mergeIds:mergeSelection});
    const index=current.items.findIndex(i=>i.id===selected?.id),items=current.items.filter(i=>!ids.includes(i.id));patch({items});
    setSelectedId(items.some(i=>i.id===selected?.id)?selected!.id:items[Math.min(index,items.length-1)]?.id ?? '');setMergeIds(v=>v.filter(id=>!ids.includes(id)));setItemPopoverId('');setClearConfirm(false);dialog.current?.focus({preventScroll:true});
  };
  deleteFromKey.current=()=>{if(step===2||step===3)remove(mergeSelection.length?mergeSelection:selected?[selected.id]:[]);};
  const undoRemove = () => {
    if (!job || !removed || removed.jobId!==job.id || busy || quote) return;
    const items=latestQuickElements(job).items.slice();
    for (const [index,item] of removed.items.entries()) if(removed.ids.includes(item.id)&&!items.some(i=>i.id===item.id)) {
      const next=removed.items.slice(index+1).find(i=>items.some(v=>v.id===i.id));const before=next?items.findIndex(i=>i.id===next.id):Math.min(index,items.length);items.splice(before,0,item);
    }
    patch({items});setSelectedId(removed.selectedId);setMergeIds(removed.mergeIds);setRemoved(undefined);dialog.current?.focus({preventScroll:true});
  };
  const setChecks = (value: boolean | 'invert', ids?: string[]) => {if(!job||busy||quote)return;const current=latestQuickElements(job);patch({items:current.items.map(i=>!ids||ids.includes(i.id)?{...i,selected:value==='invert'?!i.selected:value}:i)});};
  const paintChecks = (x:number,y:number) => {
    const drag=dragCheck.current,list=dialog.current?.querySelector<HTMLElement>('.qe-list');if(!drag||!list)return;
    const rect=list.getBoundingClientRect(),lo=Math.min(drag.y,y),hi=Math.max(drag.y,y);drag.y=y;if(x<rect.left||x>rect.right)return;
    const ids=Array.from(list.querySelectorAll<HTMLElement>('[data-part-id]')).filter(row=>{const r=row.getBoundingClientRect();return r.bottom>=lo&&r.top<=hi;}).map(row=>row.dataset.partId!).filter(id=>!drag.visited.has(id));
    ids.forEach(id=>drag.visited.add(id));if(ids.length)setChecks(drag.target,ids);
  };
  const sheetReady = direct || !!meta || !!job?.origin || !!job?.items.length;
  const steps = ['平面总稿', '识别框选', '高清重绘', '原位组装', '导出'];
  const assemblyCurrent = !!job && partsAssemblyCurrent(job);
  const canStep = (n: number) => n === 1 || n === 2 && sheetReady || n === 3 && !!job?.items.length || n === 4 && hasReady || n === 5 && assemblyCurrent;
  const unreadyReason = !chosen.length ? '请勾选至少一件需要组装的部件' : chosen.every(i=>!i.result) ? `${chosen.length} 件尚未重绘：${chosen.map(i=>i.name).join('、')}` : `${chosen.length} 件需重新处理（要求已变化、结果为空或处理失败）：${chosen.map(i=>i.name).join('、')}`;
  const reason = (n: number) => n === 5 ? '请先在④组装或更新图层组' : n === 2 ? '请先生成总稿或选择已是平面图' : n === 3 ? '请先框选部件' : unreadyReason;
  const previewSrc = preview === 'result' && result ? result.src : src;
  return <div className="le-overlay" onPointerDown={e=>{if(e.target===e.currentTarget)onClose();}}><section ref={dialog} tabIndex={-1} className="poster-dialog qe-dialog nodrag nopan" role="dialog" aria-modal="true" aria-label="拆件重绘" data-parts-step={step}>
    <header className="poster-head"><PartsModeSwitch mode="parts" busy={busy} onSwitch={onPoster}/><button className="icon-btn" aria-label="关闭拆件重绘" title="关闭，任务与草稿保留" onClick={onClose}><IcClose/></button></header>
    <ol className="qe-steps" aria-label="拆件重绘流程">{steps.map((label, index) => {const n = index + 1; return <li key={label} aria-current={step === n ? 'step' : undefined}><button className="btn" disabled={!canStep(n)} title={!canStep(n) ? reason(n) : undefined} onClick={() => {setStep(n as 1 | 2 | 3 | 4 | 5); setPreview('source');}}><span>{n}</span>{label}</button></li>;})}</ol>
    {error && <ErrorNotice className="panel-notice" tone={tone} message={error} onClose={() => setError('')}/>}
    {job && step===2 && <fieldset className="qe-step-tools" disabled={busy || !!quote} aria-label="框选与调整工具栏">
      <div className="qe-tool-group"><span>① 框选</span><div className="qe-split"><button className="btn sm primary" disabled={!!job.items.length} title={job.items.length?'已有部件，先清空再重新框选':undefined} onClick={()=>void action(()=>detectQuickElementsLocal(job,report))}>自动框选（本地·免费）</button><PopSelect size="sm" className="qe-detect-menu" aria-label="更多框选方式" value="" placeholder="" title={job.items.length?'已有部件，先清空再重新框选':'框选方式'} disabled={!!job.items.length} options={[{value:'ai',label:'AI 识别框选',icon:<IcScan size={14}/>}]} onChange={()=>void action(()=>planQuickElements(job,report))}/></div></div>
      <div className="qe-tool-group"><span>② 调整</span><button className="btn sm" onClick={add}><IcPlus size={14}/>添加</button><button className="btn sm" aria-label={`合并为一件（${mergeSelection.length}）`} disabled={mergeSelection.length<2} title={mergeSelection.length<2?'Shift 点击至少两件后合并':undefined} onClick={merge}><IcMerge size={14}/>合并（{mergeSelection.length}）</button><button className="btn sm" disabled={!selected && !mergeSelection.length} onClick={()=>remove(mergeSelection.length?mergeSelection:selected?[selected.id]:[])}><IcTrash size={14}/>删除</button></div>
      <div className="qe-tool-group"><span>③ 命名</span><button className="btn sm" disabled={!job.items.length} onClick={()=>void action(()=>describeQuickElements(job,report))}><IcWand size={14}/>AI 命名与描述</button></div>
      <button className="btn sm qe-clear" disabled={!job.items.length} onClick={()=>setClearConfirm(true)}>清空</button>
    </fieldset>}
    {job && clearConfirm && <div className="qe-confirm" role="region" aria-label="确认清空部件"><span>清空全部 {job.items.length} 件？5 秒内可撤销。</span><button className="btn sm" disabled={busy || !!quote} onClick={()=>remove(job.items.map(i=>i.id))}>确认清空</button><button className="btn sm" onClick={()=>setClearConfirm(false)}>取消</button></div>}
    {step === 1 ? <PlanarStep nodeId={nodeId} onDirect={() => {setDirect(true); setStep(2);}}/> : !job ? <div className="qe-loading">{error || '正在读取原图…'}</div> : <>
      {step === 4 ? <AssembleStep job={job} busy={busy} onPatch={patch} onAction={fn=>void action(fn)} onError={fail} onRedraw={id=>{setSelectedId(id);setStep(3);setPreview(job.items.find(i=>i.id===id)?.result?'result':'source');}}/> : step === 5 ? <ExportStep job={job} busy={busy} onAction={fn=>void action(fn)} onError={fail}/> : <div className="qe-body">
        <section className="qe-preview"><div className="qe-toolbar"><button className="btn sm" aria-pressed={preview === 'source'} onClick={() => setPreview('source')}>原图与范围</button><button className="btn sm" disabled={!result} aria-pressed={preview === 'result'} onClick={() => setPreview('result')}>当前素材</button>
          {preview === 'result' && <>{(['checker', 'white', 'black'] as const).map((v, i) => <button className="btn sm" key={v} aria-pressed={background === v} onClick={() => setBackground(v)}>{['棋盘底', '白底', '黑底'][i]}</button>)}<button className="btn sm" aria-pressed={actualPixels} onClick={() => setActualPixels(!actualPixels)}>{actualPixels ? '适合窗口' : '实际像素'}</button></>}
        </div><div className={`qe-image ${preview === 'result' ? `${background}${actualPixels ? ' actual' : ''}` : ''}`}><div className="qe-image-stage">{previewSrc && <img src={previewSrc} alt={preview === 'source' ? '原图拆件范围' : '当前独立素材'}/>}
          {preview === 'source' && <PosterPlanOverlay plan={job.items.map(i => ({...i, role: 'subject'}))} selectedId={selected?.id ?? ''} size={job.sourceSize} disabled={busy || !!quote} readOnly={step !== 2}
            multiSelection={{ids: mergeSelection, onToggle: toggleMerge}} onSelect={id => {setSelectedId(id); setPreview('source');}} onChange={changeBox}/>}
        </div></div><p className="qe-hint">{preview === 'source' ? `点击选件 · Alt 切换重叠框 · Shift 多选合并${step === 2 ? ' · 拖动调整范围' : ''}` : result ? `${result.width}×${result.height} 像素 · ${result.alpha.message}` : ''}</p></section>
        <section className="qe-controls">
          <>
          <div className="qe-list-head"><h3>{step === 2 ? '② 识别框选' : '③ 高清重绘'} <InfoTip label="拆件流程说明">框选只保存范围，不生成裁片节点；按总稿逐件重绘，检查真实 Alpha 和清晰度后交付。</InfoTip></h3>
            <button ref={batchAnchor} className="btn sm" disabled={busy || !!quote} aria-expanded={batchOpen} onClick={() => {setBatchOpen(!batchOpen); setItemPopoverId('');}}>批量设置</button></div>
          {step===3 && mergeSelection.length >= 2 && <button className="btn sm qe-merge-action" disabled={busy || !!quote} onClick={merge}>合并为一件（{mergeSelection.length}）</button>}
          <div className="qe-check-tools"><span>已勾选 {chosen.length}/{job.items.length}</span><button className="btn sm" disabled={busy || !!quote} onClick={()=>setChecks(true)}>全选</button><button className="btn sm" disabled={busy || !!quote} onClick={()=>setChecks('invert')}>反选</button><button className="btn sm" aria-label="取消勾选" disabled={busy || !!quote} onClick={()=>setChecks(false)}>取消</button></div>
          <div className="qe-list" aria-label="拆件任务清单">{job.items.map((item, index) => {const isReady=quickElementReady(job,item),status=item.status==='running'?'处理中':isReady?'就绪':item.result||item.status==='failed'||item.status==='stopped'?'需处理':'未处理';return <div key={item.id} data-part-id={item.id} className={`qe-task${item.id === selected?.id ? ' on' : ''}${mergeSelection.includes(item.id) ? ' merge-selected' : ''}`} onClick={e => {if (busy || quote) return; if (e.shiftKey) toggleMerge(item.id); else selectItem(item.id);}}>
            <input type="checkbox" aria-label={`参与批量：${item.name}`} checked={item.selected} disabled={busy || !!quote}
              onPointerDown={e=>{if(e.button!==0||busy||quote)return;e.preventDefault();e.stopPropagation();e.currentTarget.focus();e.currentTarget.setPointerCapture(e.pointerId);dragCheck.current={pointerId:e.pointerId,target:!item.selected,y:e.clientY,visited:new Set([item.id])};setChecks(!item.selected,[item.id]);}}
              onPointerMove={e=>{if(dragCheck.current?.pointerId===e.pointerId)paintChecks(e.clientX,e.clientY);}} onPointerUp={e=>{if(dragCheck.current?.pointerId===e.pointerId){dragCheck.current=undefined;if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);}}} onPointerCancel={()=>{dragCheck.current=undefined;}} onLostPointerCapture={()=>{dragCheck.current=undefined;}}
              onClick={e=>e.stopPropagation()} onChange={e=>{if((e.nativeEvent as MouseEvent).detail===0)patchItem(item.id,{selected:e.target.checked});}}/>
            <span className="qe-task-index">{index + 1}</span><button className="qe-task-name" disabled={busy || !!quote} aria-pressed={mergeSelection.includes(item.id)} title="Shift 点击加入或移出合并选择">{item.name}</button>
            <span className="qe-task-status" title={item.error || (item.result ? `${item.result.width}×${item.result.height}` : undefined)}><small>{status}</small>{isReady&&item.result?.alpha.kind!=='transparent'&&<span className="qe-badge">无透明底</span>}{isReady&&!item.result?.meetsTarget&&<span className="qe-badge">低于目标像素</span>}</span>
            <button className="qe-delete-item icon-btn" aria-label="删除本件" title="删除本件（Delete），5 秒内可撤销" disabled={busy || !!quote} onClick={e=>{e.stopPropagation();remove([item.id]);}}><IcTrash size={14}/></button>
            <button className="qe-item-trigger icon-btn" aria-label={`设置构件：${item.name}`} aria-expanded={itemPopoverId === item.id} aria-haspopup="dialog" disabled={busy || !!quote}
              onClick={e => {e.stopPropagation(); itemAnchor.current = e.currentTarget.closest<HTMLElement>('.qe-task'); setItemPopoverId(itemPopoverId === item.id ? '' : item.id); setBatchOpen(false); selectItem(item.id);}}>▸</button>
          </div>;})}</div>
          {!job.items.length && <p className="qe-hint">先自动框选，或手动添加构件。</p>}
          </>
        </section>
      </div>}
      {removed && <div className="qe-confirm qe-undo" role="status"><span>已删除 {removed.ids.length} 件 · 5 秒内可撤销</span><button className="btn sm" disabled={busy || !!quote} onClick={undoRemove}>撤销</button></div>}
      <footer className="qe-footer"><span role="status">{busy && progress ? progress : `已选 ${chosen.length} · 就绪 ${ready.length}`}</span><div className="qe-toolbar">
        {busy ? <button className="btn" onClick={() => stopQuickElements(job)}>停止任务</button> : <>
          {step === 3 && <><button className="btn primary" disabled={!chosen.length || !!quote} onClick={e => begin(undefined, false, e.currentTarget)}>批量重绘</button><button className="btn" disabled={!chosen.length || !!quote} onClick={e => begin(undefined, true, e.currentTarget)}>重试未完成</button>
          <button className="btn" disabled={!chosen.some(i => i.result) || !!quote} onClick={() => local('clean')}>批量抠除外缘底色</button></>}
          {(step === 3 || step === 4 || step === 5) && <details className="qe-secondary"><summary>更多出口</summary><div className="qe-toolbar"><button className="btn sm" disabled={!hasReady || !!quote} title={!hasReady?reason(4):undefined} onClick={() => {try {setJob(publishQuickElements(job)); info('已将就绪素材送到画布');} catch (e) {fail(errMsg(e));}}}>送到画布</button><button className="btn sm" disabled={!hasReady || !!quote} title={!hasReady?reason(4):undefined} onClick={() => void action(() => downloadQuickElements(job))}>下载 PNG 素材包</button></div></details>}{step === 2 && <button className="btn primary" disabled={!job.items.length || !!quote} onClick={() => setStep(3)}>继续高清重绘</button>}{step === 3 && <button className="btn primary" disabled={!hasReady || !!quote} title={!hasReady ? reason(4) : undefined} onClick={() => setStep(4)}>继续原位组装</button>}{step === 4 && <button className="btn primary" disabled={!assemblyCurrent || !!quote} title={!assemblyCurrent ? reason(5) : undefined} onClick={() => setStep(5)}>继续导出</button>}
        </>}
      </div></footer>
    </>}
    {job && popupItem && (step === 2 || step === 3) && !precision && <PartItemPopover job={job} item={popupItem} step={step} busy={busy} locked={busy || !!quote} anchorRef={itemAnchor}
      onClose={() => {setItemPopoverId(''); setQuote(undefined);}} onPatch={patch} onPatchItem={value => patchItem(popupItem.id, value)} onBox={box => changeBox(popupItem.id, box)}
      onRedraw={anchor => begin([popupItem.id], false, anchor)} onClean={() => local('clean', [popupItem.id])} onPrecision={() => setPrecision(popupItem)}
      onEnhance={() => {try {connectQuickElementEnhance(job, popupItem.id); info('已连接现有超清放大节点；在画布运行后核对结果。');} catch (e) {fail(errMsg(e));}}}
      onRemove={() => remove([popupItem.id])}
      onAction={fn => void action(fn)}/>}
    {job && batchOpen && (step === 2 || step === 3) && <PartsBatchPopover job={job} locked={busy || !!quote} anchorRef={batchAnchor} onClose={() => {setBatchOpen(false); setQuote(undefined);}} onPatch={patch} onRedraw={anchor => begin(undefined, false, anchor)}/>}
    {job && quote && <PartsPopover anchorRef={quoteAnchor} label="重绘确认" title="确认重绘" className="qe-quote-popover" onClose={() => setQuote(undefined)}>
      <div className="qe-confirm" role="region" aria-label="确认批量重绘"><span>将重绘 {quote.ids.length} 件 · {quote.models.join('；')} · {quote.cost > 0 ? `预估 ¥${quote.cost.toFixed(2)}` : '计费以模型服务为准'}</span><button className="btn primary" disabled={busy} onClick={() => {const approved = quote; setQuote(undefined); void action(() => runQuickElements(job, approved.ids, 'redraw', report, approved), approved.ids);}}>确认重绘</button><button className="btn" disabled={busy} onClick={() => setQuote(undefined)}>取消</button></div>
    </PartsPopover>}
    {precision?.result && <PrecisionCutout nodeId={nodeId} editor="quick" onReopen={()=>setPrecision(precision)} src={precision.result.src} item={{...precision, box: [0, 0, 1, 1], cutout: precision.result.src}}
      onSave={png => {if (job) void action(() => applyQuickElementMask(job, precision.id, png));}} onClose={() => setPrecision(undefined)}/>}
  </section></div>;
}
