import {PartsModeSwitch} from './parts/PartsModeSwitch';
import {useCallback, useEffect, useMemo, useRef as useViewRef, useState as useViewState} from 'react';
import type {ImageData, QuickElementItem, QuickElementJob} from '../../core/types';
import {useBoard} from '../../core/stores/boardStore';
import {useUi, pushError} from '../../core/stores/uiStore';
import {PartRow} from './parts/PartRow';
import {PartsStatusBar} from './parts/PartsStatusBar';
import {PartsStepToolbar} from './parts/PartsStepToolbar';
import {PartsListToolbar} from './parts/PartsListToolbar';
import {PartsPreview,usePartsPreviewPlan} from './parts/PartsPreview';
import {PartItemPopover} from './parts/PartItemPopover';
import {PartsBatchPopover} from './parts/PartsBatchPopover';
import {PartsPopover} from './parts/PartsPopover';
import {PlanarStep} from './parts/PlanarStep';
import {AssembleStep} from './parts/AssembleStep';
import {ExportStep} from './parts/ExportStep';
import {partsAssemblyCurrent,partsAssemblyKey,cachedPartsAssembly,partsAssemblyFingerprint} from '../../core/partsAssembly';
import {nodeMainImage} from '../../core/nodeEdit';
import {uid, errMsg} from '../../core/utils';
import {newQuickElements, editQuickElements, latestQuickElements, planQuickElements, detectQuickElementsLocal, describeQuickElements, runQuickElements,
  quoteQuickElements, stopQuickElements, applyQuickElementMask, publishQuickElements,
  downloadQuickElements, connectQuickElementEnhance, quickElementsBusy} from '../../core/quickElements';
import {quickElementReady, mergeQuickItems,compactQuickElementJob} from '../../core/quickElementRules';
import {useBackgroundSession} from '../../core/backgroundSession';
import {beginTask,endTask,updateTask,useRunTasks} from '../../core/runControl';
import {clampPosterPlanBox} from '../../core/poster/manualPlan';
import {PrecisionCutout} from './PrecisionCutout';
import {ErrorNotice} from '../../ui/ErrorNotice';
import {IcClose} from '../../ui/icons';
import './posterRebuild.css';
import './quickElements.css';

// 关闭重开仍记得已提示的识图错误；新草稿或新错误会再次提示。
const shownPlanErrors = new Map<string, string | undefined>();
type RemovedParts = {jobId: string; items: QuickElementItem[]; ids: string[]; selectedId: string; mergeIds: string[]};

/** 快速素材与海报精修共用一个元素入口，任务、结果和检查状态写入原图片草稿。 */
export function QuickElementsPanel({nodeId, onClose, onPoster}: {nodeId: string; onClose: () => void; onPoster: () => void}) {
  const {useState,useRef}=useBackgroundSession(`quick:${nodeId}`);
  const node = useBoard(state => state.nodes.find(n => n.id === nodeId)), src = nodeMainImage(node);
  const savedJob = (node?.data as ImageData | undefined)?.quickElementJob;
  const meta = (node?.data as ImageData)?.planarSheet;
  const requestedStep = useUi(s => s.quickElementStep);
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(() => requestedStep ?? (meta ? 2 : 1));
  const [direct, setDirect] = useState(!!meta);
  useEffect(() => {if (requestedStep) {setStep(requestedStep); useUi.setState({quickElementStep: null});}}, [requestedStep]);
  const [job, setJob] = useState<QuickElementJob>(), [localBusy, setBusy] = useState(false), [error, setError] = useState('');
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
  const [preparedStamp,setPreparedStamp]=useViewState('');
  const onAssemblyPrepared=useCallback((value:QuickElementJob)=>setPreparedStamp(value.id+':'+partsAssemblyFingerprint(value)),[]);
  const [clearConfirm, setClearConfirm] = useViewState(false), [removed, setRemoved] = useViewState<RemovedParts>();
  const dragCheck = useViewRef<{pointerId:number; target:boolean; y:number; visited:Set<string>} | undefined>(undefined);
  const deleteFromKey = useViewRef<() => void>(() => {});
  useEffect(() => {setItemPopoverId(''); setBatchOpen(false); setMergeIds([]); setQuote(undefined); setClearConfirm(false);}, [step, nodeId, src]);
  useEffect(() => {setRemoved(undefined);}, [nodeId, src]);
  useEffect(() => {if (!removed) return; const timer=setTimeout(()=>setRemoved(undefined),5000); return ()=>clearTimeout(timer);},[removed]);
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
  useEffect(() => {if (!job) return; const latest = latestQuickElements(job); if (latest !== job) setJob(latest);
  }, [node, job]);
  // 覆盖 HMR 后仍驻留内存的旧草稿；空闲时写回，不改 revision 或认领在途任务。
  useEffect(() => {
    if(!savedJob||busy||quickElementsBusy(savedJob.id))return;
    const compact=compactQuickElementJob(savedJob);
    if(compact!==savedJob)useBoard.getState().updateData(nodeId,{quickElementJob:compact},{result:true});
  },[nodeId,savedJob,busy]);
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
    finally {signal.removeEventListener('abort',stop);endTask(taskId,signal,{error:failure});working.current = false; if (mounted.current) {setBusy(false); if (job) setJob(latestQuickElements(job));}}
  };
  const report = (message: string) => {updateTask(`quick-panel:${nodeId}`,{progress:message});};
  const selected = job?.items.find(i => i.id === selectedId) ?? job?.items[0], result = selected?.result;
  const popupItem = job?.items.find(i => i.id === itemPopoverId);
  const mergeSelection = useMemo(()=>mergeIds.every(id=>job?.items.some(i=>i.id===id))?mergeIds:mergeIds.filter(id=>job?.items.some(i=>i.id===id)),[mergeIds,job]);
  const toggleMerge = (id: string) => setMergeIds(ids => ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id]);
  const {chosen,ready,readyIds,unreadyReason}=useMemo(()=>{
    const chosen=job?.items.filter(i=>i.selected)??[];
    const readyIds=new Set(job?.items.filter(i=>quickElementReady(job,i)).map(i=>i.id));
    const ready=chosen.filter(i=>readyIds.has(i.id));
    const unreadyReason=!chosen.length?'请勾选至少一件需要组装的部件':chosen.every(i=>!i.result)?`${chosen.length} 件尚未重绘：${chosen.map(i=>i.name).join('、')}`:`${chosen.length} 件需重新处理（要求已变化、结果为空或处理失败）：${chosen.map(i=>i.name).join('、')}`;
    return {chosen,ready,readyIds,unreadyReason};
  },[job]);
  const hasReady = !!ready.length;
  const outputIds=ready.filter(i=>!job?.assembly?.hidden?.includes(i.id)).map(i=>i.id);
  const begin = (ids?: string[], failuresOnly = false, anchor?: HTMLElement) => {if (!job) return; try {
    const approved = quoteQuickElements(job, ids, failuresOnly); setError('');
    if ([...approved.cards.values()].every(card => card.protocol === 'codex')) void action(() => runQuickElements(job, approved.ids, 'redraw', report, approved), approved.ids);
    else {quoteAnchor.current = anchor ?? batchAnchor.current; setQuote(approved);}
  } catch (e) {const message=errMsg(e);if(/请勾选|没有需要重试/.test(message))info(message);else fail(message);}};
  const local = (kind: 'crop' | 'clean', ids?: string[]) => {if (job) {const targets=ids ?? chosen.map(i=>i.id);void action(async () => {
    let summary='';
    const value = await runQuickElements(job, targets, kind, message=>{report(message);if(message.startsWith('自动 '))summary=message;});
    if (kind === 'clean') {
      const fallback = value.items.some(i => targets.includes(i.id) && (i.mask?.mode ?? 'auto')==='auto' && job.items.find(before => before.id === i.id)?.result?.alpha.kind !== 'transparent' && i.status === 'done' && i.result?.notice?.includes('未能取得总稿轮廓'));
      const message = [summary, fallback ? '未能取得总稿轮廓，抠底可能不准' : ''].filter(Boolean).join('；');
      if (message) info(message);
    }
    return value;
  }, targets);}};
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
  const setChecks = (value: boolean | 'invert', ids?: string[]) => {if(!job||busy||quote)return;const current=latestQuickElements(job);patch({items:current.items.map(i=>(!ids||ids.includes(i.id))&&(value==='invert'||i.selected!==value)?{...i,selected:value==='invert'?!i.selected:value}:i)});};
  const paintChecks = (x:number,y:number) => {
    const drag=dragCheck.current,list=dialog.current?.querySelector<HTMLElement>('.qe-list');if(!drag||!list)return;
    const rect=list.getBoundingClientRect(),lo=Math.min(drag.y,y),hi=Math.max(drag.y,y);drag.y=y;if(x<rect.left||x>rect.right)return;
    const ids=Array.from(list.querySelectorAll<HTMLElement>('[data-part-id]')).filter(row=>{const r=row.getBoundingClientRect();return r.bottom>=lo&&r.top<=hi;}).map(row=>row.dataset.partId!).filter(id=>!drag.visited.has(id));
    ids.forEach(id=>drag.visited.add(id));if(ids.length)setChecks(drag.target,ids);
  };
  const sheetReady = direct || !!meta || !!job?.origin || !!job?.items.length;
  const steps = ['平面总稿', '识别框选', '高清重绘', '原位组装', '导出'];
  const assemblyKey=useBoard(()=>partsAssemblyKey(job));
  const assemblyCurrent = useMemo(()=>!!job&&partsAssemblyCurrent(job),[job,assemblyKey]);
  const exportReady=useMemo(()=>hasReady&&!!job&&!!cachedPartsAssembly(job),[job,hasReady,preparedStamp]);
  const canStep = (n: number) => n === 1 || n === 2 && sheetReady || n === 3 && !!job?.items.length || n === 4 && hasReady || n === 5 && exportReady;
  const reason = (n: number) => n === 5 ? '请先在④准备原位预览，再直接导出' : n === 2 ? '请先生成总稿或选择已是平面图' : n === 3 ? '请先框选部件' : unreadyReason;
  const previewPlan=usePartsPreviewPlan(job?.items);
  // 事件桥只持有当前视图的操作；行的回调引用不随草稿、弹窗或合并选择变化。
  const handlers=useViewRef({selectItem,toggleMerge,patchItem,setChecks,paintChecks,remove,changeBox,add,merge,job,action,report,selected,mergeSelection,itemPopoverId,batchOpen,actualPixels});
  handlers.current={selectItem,toggleMerge,patchItem,setChecks,paintChecks,remove,changeBox,add,merge,job,action,report,selected,mergeSelection,itemPopoverId,batchOpen,actualPixels};
  const onSelect=useCallback((id:string,shift:boolean)=>{const h=handlers.current;if(shift)h.toggleMerge(id);else h.selectItem(id);},[]);
  const onCheck=useCallback((id:string,checked:boolean)=>handlers.current.patchItem(id,{selected:checked}),[]);
  const onCheckStart=useCallback((id:string,target:boolean,y:number,pointerId:number)=>{dragCheck.current={pointerId,target,y,visited:new Set([id])};handlers.current.setChecks(target,[id]);},[]);
  const onCheckMove=useCallback((x:number,y:number,pointerId:number)=>{if(dragCheck.current?.pointerId===pointerId)handlers.current.paintChecks(x,y);},[]);
  const onCheckEnd=useCallback(()=>{dragCheck.current=undefined;},[]);
  const onRemove=useCallback((id:string)=>handlers.current.remove([id]),[]);
  const onOpen=useCallback((id:string,anchor:HTMLElement)=>{itemAnchor.current=anchor;setItemPopoverId(handlers.current.itemPopoverId===id?'':id);setBatchOpen(false);handlers.current.selectItem(id);},[]);
  const onChecks=useCallback((value:boolean|'invert')=>handlers.current.setChecks(value),[]);
  const onBatch=useCallback(()=>{setBatchOpen(!handlers.current.batchOpen);setItemPopoverId('');},[]);
  const onMerge=useCallback(()=>handlers.current.merge(),[]);
  const onAdd=useCallback(()=>handlers.current.add(),[]);
  const onRemoveSelection=useCallback(()=>{const h=handlers.current;h.remove(h.mergeSelection.length?h.mergeSelection:h.selected?[h.selected.id]:[]);},[]);
  const onClear=useCallback(()=>setClearConfirm(true),[]);
  const onDetect=useCallback(()=>{const h=handlers.current;if(h.job)void h.action(()=>detectQuickElementsLocal(h.job!,h.report));},[]);
  const onPlan=useCallback(()=>{const h=handlers.current;if(h.job)void h.action(()=>planQuickElements(h.job!,h.report));},[]);
  const onDescribe=useCallback(()=>{const h=handlers.current;if(h.job)void h.action(()=>describeQuickElements(h.job!,h.report));},[]);
  const onPreview=useCallback((value:'source'|'result')=>setPreview(value),[setPreview]);
  const onBackground=useCallback((value:'checker'|'white'|'black')=>setBackground(value),[setBackground]);
  const onPixels=useCallback(()=>setActualPixels(!handlers.current.actualPixels),[setActualPixels]);
  const onToggleMerge=useCallback((id:string)=>handlers.current.toggleMerge(id),[]);
  const onPreviewSelect=useCallback((id:string)=>{setSelectedId(id);setPreview('source');},[setSelectedId,setPreview]);
  const onChangeBox=useCallback((id:string,box:QuickElementItem['box'])=>handlers.current.changeBox(id,box),[]);
  return <div className="le-overlay" onPointerDown={e=>{if(e.target===e.currentTarget)onClose();}}><section ref={dialog} tabIndex={-1} className="poster-dialog qe-dialog nodrag nopan" role="dialog" aria-modal="true" aria-label="拆件重绘" data-parts-step={step}>
    <header className="poster-head"><PartsModeSwitch mode="parts" busy={busy} onSwitch={onPoster}/><button className="icon-btn" aria-label="关闭拆件重绘" title="关闭，任务与草稿保留" onClick={onClose}><IcClose/></button></header>
    <ol className="qe-steps" aria-label="拆件重绘流程">{steps.map((label, index) => {const n = index + 1; return <li key={label} aria-current={step === n ? 'step' : undefined}><button className="btn" disabled={!canStep(n)} title={!canStep(n) ? reason(n) : undefined} onClick={() => {setStep(n as 1 | 2 | 3 | 4 | 5); setPreview('source');}}><span>{n}</span>{label}</button></li>;})}</ol>
    {error && <ErrorNotice className="panel-notice" tone={tone} message={error} onClose={() => setError('')}/>}
    {job && step===2 && <PartsStepToolbar locked={busy || !!quote} count={job.items.length} mergeCount={mergeSelection.length} hasSelected={!!selected}
      onDetect={onDetect} onPlan={onPlan} onAdd={onAdd} onMerge={onMerge} onRemove={onRemoveSelection} onDescribe={onDescribe} onClear={onClear}/>}
    {job && clearConfirm && <div className="qe-confirm" role="region" aria-label="确认清空部件"><span>清空全部 {job.items.length} 件？5 秒内可撤销。</span><button className="btn sm" disabled={busy || !!quote} onClick={()=>remove(job.items.map(i=>i.id))}>确认清空</button><button className="btn sm" onClick={()=>setClearConfirm(false)}>取消</button></div>}
    {step === 1 ? <PlanarStep nodeId={nodeId} onDirect={() => {setDirect(true); setStep(2);}}/> : !job ? <div className="qe-loading">{error || '正在读取原图…'}</div> : <>
      {step === 4 ? <AssembleStep key={job.id} job={job} current={assemblyCurrent} busy={busy} selectedId={selectedId} onSelect={setSelectedId} onPrepared={onAssemblyPrepared} onPatch={patch} onAction={fn=>void action(fn)} onError={fail} onRedraw={id=>{setSelectedId(id);setStep(3);setPreview(job.items.find(i=>i.id===id)?.result?'result':'source');}}/> : step === 5 ? <ExportStep key={job.id} job={job} current={exportReady} busy={busy} onAction={fn=>void action(fn)} onError={fail}/> : <div className="qe-body">
        <PartsPreview plan={previewPlan} sourceSize={job.sourceSize} selectedId={selected?.id ?? ''} result={result} src={src} preview={preview} background={background} actualPixels={actualPixels}
          locked={busy || !!quote} readOnly={step!==2} mergeSelection={mergeSelection} onPreview={onPreview} onBackground={onBackground} onPixels={onPixels} onToggleMerge={onToggleMerge} onSelect={onPreviewSelect} onChange={onChangeBox}/>
        <section className="qe-controls">
          <>
          <PartsListToolbar step={step} locked={busy || !!quote} count={job.items.length} chosen={chosen.length} mergeCount={mergeSelection.length} batchOpen={batchOpen} batchAnchor={batchAnchor}
            onBatch={onBatch} onMerge={onMerge} onChecks={onChecks}/>
          <div className="qe-list" aria-label="拆件任务清单">{job.items.map((item,index)=><PartRow key={item.id} item={item} index={index} active={item.id===selected?.id} ready={readyIds.has(item.id)} merging={mergeSelection.includes(item.id)} expanded={itemPopoverId===item.id} locked={busy || !!quote}
            onSelect={onSelect} onCheck={onCheck} onCheckStart={onCheckStart} onCheckMove={onCheckMove} onCheckEnd={onCheckEnd} onRemove={onRemove} onOpen={onOpen}/>)}</div>
          {!job.items.length && <p className="qe-hint">先自动框选，或手动添加构件。</p>}
          </>
        </section>
      </div>}
      {removed && <div className="qe-confirm qe-undo" role="status"><span>已删除 {removed.ids.length} 件 · 5 秒内可撤销</span><button className="btn sm" disabled={busy || !!quote} onClick={undoRemove}>撤销</button></div>}
      <footer className="qe-footer"><PartsStatusBar nodeId={nodeId} busy={busy} chosen={chosen.length} ready={ready.length}/><div className="qe-toolbar">
        {busy ? <button className="btn" onClick={() => stopQuickElements(job)}>停止任务</button> : <>
          {step === 3 && <><button className="btn primary" disabled={!chosen.length || !!quote} onClick={e => begin(undefined, false, e.currentTarget)}>批量重绘</button><button className="btn" disabled={!chosen.length || !!quote} onClick={e => begin(undefined, true, e.currentTarget)}>重试未完成</button>
          <button className="btn" disabled={!chosen.some(i => i.result) || !!quote} onClick={() => local('clean')}>批量应用蒙版</button></>}
          {(step === 3 || step === 4 || step === 5) && <details className="qe-secondary"><summary>更多出口</summary><div className="qe-toolbar"><button className="btn sm" disabled={!outputIds.length || !!quote} title={!outputIds.length?reason(4):undefined} onClick={() => {try {setJob(publishQuickElements(job,outputIds)); info('已将就绪素材送到画布');} catch (e) {fail(errMsg(e));}}}>送到画布</button><button className="btn sm" disabled={!outputIds.length || !!quote} title={!outputIds.length?reason(4):undefined} onClick={() => void action(() => downloadQuickElements(job,outputIds))}>下载 PNG 素材包</button></div></details>}{step === 2 && <button className="btn primary" disabled={!job.items.length || !!quote} onClick={() => setStep(3)}>继续高清重绘</button>}{step === 3 && <button className="btn primary" disabled={!hasReady || !!quote} title={!hasReady ? reason(4) : undefined} onClick={() => setStep(4)}>继续原位组装</button>}{step === 4 && <button className="btn primary" disabled={!exportReady || !!quote} title={!exportReady ? reason(5) : undefined} onClick={() => setStep(5)}>继续导出</button>}
        </>}
      </div></footer>
    </>}
    {job && popupItem && (step === 2 || step === 3) && !precision && <PartItemPopover job={job} item={popupItem} step={step} busy={busy} locked={busy || !!quote} anchorRef={itemAnchor}
      onClose={() => {setItemPopoverId(''); setQuote(undefined);}} onPatch={patch} onPatchItem={value => patchItem(popupItem.id, value)} onBox={box => changeBox(popupItem.id, box)}
      onRedraw={anchor => begin([popupItem.id], false, anchor)} onClean={() => local('clean', [popupItem.id])} onPrecision={() => setPrecision(popupItem)}
      onEnhance={() => {try {connectQuickElementEnhance(job, popupItem.id); info('已连接现有超清放大节点；在画布运行后核对结果。');} catch (e) {fail(errMsg(e));}}}
      onRemove={() => remove([popupItem.id])}
      onAction={fn => void action(fn)}/>}
    {job && batchOpen && (step === 2 || step === 3) && <PartsBatchPopover job={job} locked={busy || !!quote} anchorRef={batchAnchor} onClose={() => {setBatchOpen(false); setQuote(undefined);}} onPatch={patch} onRedraw={anchor => begin(undefined, false, anchor)} onClean={()=>local('clean')}/>}
    {job && quote && <PartsPopover anchorRef={quoteAnchor} label="重绘确认" title="确认重绘" className="qe-quote-popover" onClose={() => setQuote(undefined)}>
      <div className="qe-confirm" role="region" aria-label="确认批量重绘"><span>将重绘 {quote.ids.length} 件 · {quote.models.join('；')} · {quote.cost > 0 ? `预估 ¥${quote.cost.toFixed(2)}` : '计费以模型服务为准'}</span><button className="btn primary" disabled={busy} onClick={() => {const approved = quote; setQuote(undefined); void action(() => runQuickElements(job, approved.ids, 'redraw', report, approved), approved.ids);}}>确认重绘</button><button className="btn" disabled={busy} onClick={() => setQuote(undefined)}>取消</button></div>
    </PartsPopover>}
    {precision?.result && <PrecisionCutout nodeId={nodeId} editor="quick" onReopen={()=>setPrecision(precision)} src={precision.result.src} item={{...precision, box: [0, 0, 1, 1], cutout: precision.result.src}}
      onSave={png => {if (job) void action(() => applyQuickElementMask(job, precision.id, png));}} onClose={() => setPrecision(undefined)}/>}
  </section></div>;
}
