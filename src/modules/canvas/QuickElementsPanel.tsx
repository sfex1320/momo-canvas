import {PartsModeSwitch} from './parts/PartsModeSwitch';
import {useCallback, useEffect, useMemo, useRef as useViewRef, useState as useViewState} from 'react';
import type {AppNode, ImageData, QuickElementItem, QuickElementJob} from '../../core/types';
import {useBoard} from '../../core/stores/boardStore';
import {useUi, pushError} from '../../core/stores/uiStore';
import {PartRow} from './parts/PartRow';
import {PartsStatusBar,type PartsRecognitionAttempt} from './parts/PartsStatusBar';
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
import {partDescriptionStale} from '../../core/partsPrompt';
import {quickElementReady, mergeQuickItems,compactQuickElementJob} from '../../core/quickElementRules';
import {useBackgroundSession} from '../../core/backgroundSession';
import {beginTask,endTask,updateTask,useRunTasks} from '../../core/runControl';
import {clampPosterPlanBox} from '../../core/poster/manualPlan';
import {PrecisionCutout} from './PrecisionCutout';
import {ErrorNotice} from '../../ui/ErrorNotice';
import {IcClose,IcUndo,IcRedo} from '../../ui/icons';
import './posterRebuild.css';
import './quickElements.css';

// 关闭重开仍记得已提示的识图错误；新草稿或新错误会再次提示。
const shownPlanErrors = new Map<string, string | undefined>();
const recognitionFailureKinds = new Map<string, PartsRecognitionAttempt['kind']>();
type PartFields=Partial<QuickElementItem>;
type BoardEdge=ReturnType<typeof useBoard.getState>['edges'][number];
type GroupState={nodes:AppNode[];edges:BoardEdge[]};
type GroupEdit={groupIds:string[];stable:GroupState;nodes:{id:string;before?:AppNode;after?:AppNode}[];edges:{id:string;before?:BoardEdge;after?:BoardEdge}[];beforeIds:string[];afterIds:string[];beforeEdges:string[];afterEdges:string[]};
type AssemblyFields=Partial<NonNullable<QuickElementJob['assembly']>>;
type PartsEdit={jobId:string;step:2|3|4;kind:string;time:number;beforeSelection:string[];afterSelection:string[];changes:{id:string;index:number;nextId?:string;fields?:(keyof QuickElementItem)[];before?:PartFields;after?:PartFields;beforeGuard:PartFields;afterGuard:PartFields}[];
  group?:GroupEdit;assembly?:{fields:(keyof AssemblyFields)[];before:AssemblyFields;after:AssemblyFields;guards:{id:string;before:PartFields;after:PartFields}[]}};
type PartsHistory={undo:PartsEdit[];redo:PartsEdit[];boardId?:string;src?:string;jobId?:string};
// 仅进程内保存差量；空闲面板重开会重建视图会话，因此历史单独按节点持有。
const partsHistories=new Map<string,PartsHistory>();
const historyFor=(id:string)=>{let value=partsHistories.get(id);if(!value){value={undo:[],redo:[]};partsHistories.set(id,value);}return value;};
type RemovedParts = {jobId:string;ids:string[];edit:PartsEdit};
// 共享图片引用在叶节点直接比较，避免为守卫序列化数 MB 的 baseSrc / rendered。
const samePartValue=(a:unknown,b:unknown):boolean=>{if(a===b)return true;if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;
  const x=a as Record<string,unknown>,y=b as Record<string,unknown>,keys=Object.keys(x);return keys.length===Object.keys(y).length&&keys.every(k=>Object.prototype.hasOwnProperty.call(y,k)&&samePartValue(x[k],y[k]));};
// 后台产物独立守卫；编辑差量只恢复涉及字段，不还原整表或无关结果。
const partResultGuard=(item?:QuickElementItem):PartFields=>item?{status:item.status,result:item.result,previousResults:item.previousResults,textConversion:item.textConversion,vectorRebuild:item.vectorRebuild,vectorRebuildHistory:item.vectorRebuildHistory,error:item.error,placement:item.placement}:{};
const matchesPartFields=(item:QuickElementItem,fields:PartFields,skipText=false)=>Object.keys(fields).every(key=>skipText&&key==='textConversion'||samePartValue(item[key as keyof QuickElementItem],fields[key as keyof QuickElementItem]));

// 只持有组装实际涉及的节点/连线差量，不保存整张画布。
const groupState=(ids:string[]):GroupState=>{const s=useBoard.getState(),nodes=s.nodes.filter(n=>ids.includes(n.id)||!!n.parentId&&ids.includes(n.parentId)),members=new Set(nodes.map(n=>n.id));return {nodes,edges:s.edges.filter(e=>members.has(e.source)||members.has(e.target))};};
const diffById=<T extends {id:string},>(a:T[],b:T[])=>{const before=new Map(a.map(v=>[v.id,v])),after=new Map(b.map(v=>[v.id,v]));return [...new Set([...before.keys(),...after.keys()])].filter(id=>!samePartValue(before.get(id),after.get(id))).map(id=>({id,before:before.get(id),after:after.get(id)}));};
const sameGroupNode=(a?:AppNode,b?:AppNode)=>{if(!a||!b)return a===b;const {selected:as,measured:am,dragging:ad,...x}=a,{selected:bs,measured:bm,dragging:bd,...y}=b;return samePartValue(x,y);};

/** 快速素材与海报精修共用一个元素入口，任务、结果和检查状态写入原图片草稿。 */
export function QuickElementsPanel(props: {nodeId: string; onClose: () => void; onPoster: () => void}) {
  const boardId=useBoard(s=>s.activeId);
  // 仅在打开入口时选最新稿；生成中新增节点不会抢走当前①的参数与报价视图。
  const targetId=useMemo(()=>{
    const s=useBoard.getState();
    const node=s.nodes.find(n=>n.id===props.nodeId);
    if((node?.data as ImageData | undefined)?.planarSheet)return props.nodeId;
    for(let i=s.nodes.length-1;i>=0;i--)if((s.nodes[i].data as ImageData).planarSheet?.sourceNodeId===props.nodeId)return s.nodes[i].id;
    return props.nodeId;
  },[boardId,props.nodeId]);
  useEffect(()=>{
    useBoard.getState().repairPlanarSheetLinks();
    if(targetId!==props.nodeId)useUi.getState().setLayerEditorNodeId(targetId);
  },[boardId,props.nodeId,targetId]);
  // 先重定向再挂载视图，避免在原效果图上初始化空草稿或接错后台会话。
  return targetId===props.nodeId?<QuickElementsView key={`${boardId}:${targetId}`} {...props}/>:null;
}
function QuickElementsView({nodeId, onClose, onPoster}: {nodeId: string; onClose: () => void; onPoster: () => void}) {
  const activeBoardId=useBoard(state=>state.activeId);
  const {useState,useRef}=useBackgroundSession(`quick:${nodeId}:${activeBoardId}`);
  const node = useBoard(state => state.nodes.find(n => n.id === nodeId)), src = node?.data.agentCapability === 'parts' && typeof node.data.multiStepSource === 'string' ? node.data.multiStepSource : nodeMainImage(node);
  const history=useViewRef<PartsHistory>(historyFor(nodeId)),inputEpoch=useViewRef(0);
  const [,refreshHistory]=useViewState(0);
  const savedJob = (node?.data as ImageData | undefined)?.quickElementJob;
  const meta = (node?.data as ImageData)?.planarSheet;
  const requestedStep = useUi(s => s.quickElementStep);
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(() => requestedStep ?? savedJob?.step ?? (savedJob?.items.some(i=>i.result)?3:meta||savedJob?.items.length?2:1));
  const [direct, setDirect] = useState(!!meta || !!savedJob?.items.length);
  useEffect(() => {if (requestedStep) {setStep(requestedStep); useUi.setState({quickElementStep: null});}}, [requestedStep]);
  const [job, setJob] = useState<QuickElementJob>(), [localBusy, setBusy] = useState(false), [error, setError] = useState('');
  const [tone, setTone] = useState<'info' | 'error'>('error');
  const info = (message: string) => {setTone('info'); setError(message);};
  const fail = (message: string) => {setTone('error'); setError(message); pushError('拆件重绘', message, {silent:true});};
  const registered = useRunTasks(state => job ? !!state.tasks[`quick-elements:${job.id}`] : false);
  const busy = localBusy || registered;
  const [selectionIds, setSelectionIds] = useState<string[]>([]), [preview, setPreview] = useState<'source' | 'result'>('source');
  const selectedId=[...selectionIds].reverse().find(id=>job?.items.some(i=>i.id===id))??'';
  const setSelectedId=(id:string)=>setSelectionIds(id?[id]:[]);
  const [background, setBackground] = useState<'checker' | 'white' | 'black'>('checker');
  const [actualPixels, setActualPixels] = useState(false);
  const [precision, setPrecision] = useState<QuickElementItem>(), [quote, setQuote] = useState<ReturnType<typeof quoteQuickElements>>();
  const [recognition,setRecognition]=useState<PartsRecognitionAttempt>(),[recognitionOpen,setRecognitionOpen]=useViewState(false);
  const [itemPopoverId, setItemPopoverId] = useViewState(''), [batchOpen, setBatchOpen] = useViewState(false);
  const itemAnchor = useViewRef<HTMLElement>(null), batchAnchor = useViewRef<HTMLButtonElement>(null), quoteAnchor = useViewRef<HTMLElement>(null);
  const [preparedStamp,setPreparedStamp]=useViewState('');
  const onAssemblyPrepared=useCallback((value:QuickElementJob)=>setPreparedStamp(value.id+':'+partsAssemblyFingerprint(value)),[]);
  const [clearConfirm, setClearConfirm] = useViewState(false), [removed, setRemoved] = useViewState<RemovedParts>();
  const dragCheck = useViewRef<{pointerId:number; target:boolean; y:number; visited:Set<string>} | undefined>(undefined);
  const selectionAnchor = useViewRef(''), keyAction = useViewRef<(e:KeyboardEvent)=>void>(()=>{});
  useEffect(() => {setItemPopoverId(''); setBatchOpen(false); setQuote(undefined); setClearConfirm(false);setRecognitionOpen(false);}, [step, nodeId, src]);
  useEffect(() => {setRemoved(undefined);setSelectionIds([]);selectionAnchor.current='';}, [nodeId, src]);
  useEffect(()=>{const h=historyFor(nodeId),jobId=savedJob&&savedJob.sourceSrc===src?savedJob.id:job&&job.sourceSrc===src?job.id:undefined;
    if(h.src!==src||h.boardId!==activeBoardId||jobId&&h.jobId!==jobId){h.undo=[];h.redo=[];h.src=src;h.boardId=activeBoardId;h.jobId=jobId;setRemoved(undefined);}
    history.current=h;refreshHistory(n=>n+1);
  },[nodeId,src,activeBoardId,job?.id]);
  useEffect(()=>{const blur=()=>{inputEpoch.current++;};window.addEventListener('focusout',blur,true);return()=>window.removeEventListener('focusout',blur,true);},[]);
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
  const pendingRecognition=useRef<PartsRecognitionAttempt['kind']|undefined>(undefined);
  useEffect(()=>{setRecognition(previous=>previous?.jobId===job?.id?previous:job?.planError?{kind:recognitionFailureKinds.get(job.id)??(job.items.length?'describe':'plan'),jobId:job.id,startedAt:0,state:'failed'}:undefined);pendingRecognition.current=undefined;},[job?.id]);
  useEffect(() => {mounted.current = true; const controller = new AbortController();
    if (src) void newQuickElements(nodeId, src, controller.signal).then(value => {if (mounted.current) setJob(value);}).catch(e => {
      if (!controller.signal.aborted && mounted.current) fail(errMsg(e));
    }); else info('此节点没有可拆件的图片');
    return () => {};
  }, [nodeId, src]);
  useEffect(() => {if (!job) return; const latest = latestQuickElements(job); if (latest !== job) setJob(latest);
  }, [node, job]);
  useEffect(()=>{
    if(!job||step===1)return;
    const current=latestQuickElements(job);
    if(current.id===job.id&&current.step!==step)useBoard.getState().updateData(nodeId,{quickElementJob:{...current,step}},{result:true});
  },[nodeId,job,step]);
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
      keyAction.current(e);
      if (e.key === 'Tab') {
        const list = Array.from(el.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), summary')).filter(n => n.getClientRects().length);
        const first = list[0], last = list[list.length - 1];
        if (e.shiftKey && document.activeElement === first) {e.preventDefault(); last?.focus();}
        else if (!e.shiftKey && document.activeElement === last) {e.preventDefault(); first?.focus();}
      }
    };
    // 有手势或选择时抢先处理 Esc；空闲空选择沿用共享提示关闭，焦点在外部时不接管。
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&(handlers.current.selection.length||el.querySelector('[data-parts-gesture="true"]'))&&(el.dataset.partsStep==='2'||el.dataset.partsStep==='3')&&e.target instanceof Node&&el.contains(e.target))key(e);};
    // 侧窗通过 Portal 挂载；②③④历史快捷键阻止穿透，输入框仍交给浏览器。
    const historyKey=(e:KeyboardEvent)=>{if(!e.defaultPrevented&&!precision&&['2','3','4'].includes(el.dataset.partsStep??'')&&(e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())&&e.target instanceof Element&&(el.contains(e.target)||e.target.closest('.qe-popover')))keyAction.current(e);};
    el.addEventListener('keydown', key);window.addEventListener('keydown',escape,true);window.addEventListener('keydown',historyKey,true);
    return () => {el.removeEventListener('keydown', key);window.removeEventListener('keydown',escape,true);window.removeEventListener('keydown',historyKey,true);};
  }, [precision, !!job]);
  // 其他步骤的人工编辑只更新未由该历史项拥有的守卫字段；后台写回不走此路径。
  const rebaseManualGuards=(before:QuickElementItem[],after:QuickElementItem[],except?:PartsEdit)=>{
    const next=new Map(after.map(i=>[i.id,i]));
    for(const item of before){const value=next.get(item.id);if(!value||item===value)continue;const a=partResultGuard(item),b=partResultGuard(value),keys=(Object.keys(a) as (keyof QuickElementItem)[]).filter(key=>!samePartValue(a[key],b[key]));if(!keys.length)continue;
      for(const entry of [...history.current.undo,...history.current.redo]){if(entry===except)continue;const change=entry.changes.find(c=>c.id===item.id),assembly=entry.assembly?.guards.find(g=>g.id===item.id);
        const update=(guard:PartFields)=>{for(const key of keys)if(!change?.fields?.includes(key)&&samePartValue(guard[key],a[key]))Object.assign(guard,{[key]:b[key]});};
        if(change?.fields){update(change.beforeGuard);update(change.afterGuard);}if(assembly){update(assembly.before);update(assembly.after);}
      }
    }
  };
  const rememberEdit=(entry:PartsEdit)=>{const h=history.current,last=h.undo[h.undo.length-1],changes=entry.changes;
    const coalesce=!entry.assembly&&last&&!last.assembly&&last.step===entry.step&&last.kind===entry.kind&&(entry.kind==='nudge'||entry.kind.startsWith('input:'))&&entry.time-last.time<=(entry.kind==='nudge'?500:700)&&samePartValue(last.afterSelection,entry.beforeSelection)&&last.changes.length===changes.length&&changes.every(c=>{const old=last.changes.find(i=>i.id===c.id);return old?.fields&&c.fields&&Object.keys(c.before!).every(key=>!(key in old.after!)||samePartValue(old.after![key as keyof QuickElementItem],c.before![key as keyof QuickElementItem]))&&samePartValue(old.afterGuard,c.beforeGuard);});
    if(coalesce){last.time=entry.time;last.afterSelection=entry.afterSelection;for(const c of changes){const old=last.changes.find(i=>i.id===c.id)!;old.before={...c.before,...old.before};old.after={...old.after,...c.after};old.fields=[...new Set([...old.fields!,...c.fields!])];old.afterGuard=c.afterGuard;}}
    else h.undo.push(entry);h.redo=h.redo.filter(e=>e.step!==entry.step);
    if(h.undo.length+h.redo.length>50){const expired=new Set([...h.undo,...h.redo].sort((a,b)=>a.time-b.time).slice(0,h.undo.length+h.redo.length-50));h.undo=h.undo.filter(e=>!expired.has(e));h.redo=h.redo.filter(e=>!expired.has(e));}refreshHistory(n=>n+1);
  };
  const patch = (value: Partial<QuickElementJob>,record=true,assemblyKeys?:(keyof AssemblyFields)[]) => {if (!job) return;
    if(record&&step>=2&&step<=4){const input=document.activeElement?.matches('input:not([type="checkbox"]):not([type="radio"]),textarea');editItems(value.items??latestQuickElements(job).items,input?`input:${inputEpoch.current}`:'fields',selectionIds,value,assemblyKeys);}
    else try {setJob(editQuickElements(latestQuickElements(job), value)); setQuote(undefined);} catch (e) {info(errMsg(e));}};
  const editItems=(items:QuickElementItem[],kind:string,afterSelection=selectionIds,extra:Partial<QuickElementJob>={},assemblyKeys?:(keyof AssemblyFields)[])=>{
    if(!job)return;const current=latestQuickElements(job),before=new Map(current.items.map(i=>[i.id,i])),after=new Map(items.map(i=>[i.id,i]));
    const changes:PartsEdit['changes']=[];
    for(const id of new Set([...before.keys(),...after.keys()])){const a=before.get(id),b=after.get(id);if(a===b)continue;
      const index=a?current.items.indexOf(a):items.indexOf(b!),order=a?current.items:items;
      const fields=a&&b?(Object.keys({...a,...b}) as (keyof QuickElementItem)[]).filter(key=>Object.prototype.hasOwnProperty.call(a,key)!==Object.prototype.hasOwnProperty.call(b,key)||!samePartValue(a[key],b[key])):undefined;
      if(fields&&!fields.length)continue;
      const pick=(item?:QuickElementItem)=>!item?undefined:fields?Object.fromEntries(fields.filter(key=>Object.prototype.hasOwnProperty.call(item,key)).map(key=>[key,item[key]])) as PartFields:item;
      changes.push({id,index,nextId:order[index+1]?.id,fields,before:pick(a),after:pick(b),beforeGuard:partResultGuard(a),afterGuard:partResultGuard(b)});
    }
    const assemblyFields=(['order','hidden','groupId','outputScale','background','backgroundColor'] as const).filter(key=>extra.assembly&&(!samePartValue(current.assembly?.[key],extra.assembly[key])||Object.prototype.hasOwnProperty.call(current.assembly??{},key)!==Object.prototype.hasOwnProperty.call(extra.assembly,key)));
    const pickAssembly=(value:AssemblyFields={})=>Object.fromEntries(assemblyFields.filter(k=>Object.prototype.hasOwnProperty.call(value,k)).map(k=>[k,value[k]]));
    const editedAssembly=assemblyKeys??assemblyFields,affected=editedAssembly.length===1&&editedAssembly[0]==='hidden'?new Set([...(current.assembly?.hidden??[]),...(extra.assembly?.hidden??[])].filter(id=>current.assembly?.hidden?.includes(id)!==extra.assembly?.hidden?.includes(id)).map(id=>id.split('::text::')[0])):new Set(current.items.map(i=>i.id));
    const assembly:PartsEdit['assembly']=assemblyFields.length?{fields:assemblyFields,before:pickAssembly(current.assembly),after:pickAssembly(extra.assembly),guards:current.items.filter(i=>affected.has(i.id)).map(i=>({id:i.id,before:partResultGuard(i),after:partResultGuard(after.get(i.id))}))}:undefined;
    if(!changes.length&&!assembly){if(Object.keys(extra).some(k=>k!=='items'))try{setJob(editQuickElements(current,extra));setQuote(undefined);}catch(e){info(errMsg(e));}return;}
    const entry:PartsEdit={jobId:current.id,step:step as 2|3|4,kind,time:Date.now(),changes,assembly,beforeSelection:[...selectionIds],afterSelection:[...afterSelection]};
    try {const next=editQuickElements(current,{...extra,items});rebaseManualGuards(current.items,next.items);setJob(next);setQuote(undefined);}catch(e){info(errMsg(e));return;}
    if(step>=2&&step<=4)rememberEdit(entry);
    return entry;
  };
  const replayEdit=(entry:PartsEdit,redo=false)=>{
    if(!job||entry.jobId!==job.id)return false;const current=latestQuickElements(job),items=current.items.slice();
    // 合并自动补行只允许文字状态变化；结果、状态和其他字段仍按快照校验。
    const valid=entry.changes.every(c=>{const item=items.find(i=>i.id===c.id),expected=redo?c.before:c.after,skipText=!redo&&entry.kind==='merge'&&!!c.after?.textConversion?.mergeOcrPending;
      return expected?!!item&&(c.fields?c.fields.every(key=>skipText&&key==='textConversion'||Object.prototype.hasOwnProperty.call(item,key)===Object.prototype.hasOwnProperty.call(expected,key)&&samePartValue(item[key],expected[key]))&&matchesPartFields(item,redo?c.beforeGuard:c.afterGuard,skipText):skipText?samePartValue({...item,textConversion:undefined},{...expected,textConversion:undefined}):samePartValue(item,expected)):!item;});
    const a=entry.assembly,expected=redo?a?.before:a?.after;
    const assemblyValid=!a||a.fields.every(key=>Object.prototype.hasOwnProperty.call(current.assembly??{},key)===Object.prototype.hasOwnProperty.call(expected!,key)&&samePartValue(current.assembly?.[key],expected![key]))&&a.guards.every(g=>{const item=items.find(i=>i.id===g.id);return !!item&&matchesPartFields(item,redo?g.before:g.after);});
    const g=entry.group,scope=g?groupState(g.groupIds):undefined,ids=redo?g?.beforeIds:g?.afterIds,edgeIds=redo?g?.beforeEdges:g?.afterEdges;
    const groupValid=!g||samePartValue(scope!.nodes.map(n=>n.id).sort(),[...ids!].sort())&&samePartValue(scope!.edges.map(e=>e.id).sort(),[...edgeIds!].sort())&&g.nodes.every(c=>sameGroupNode(scope!.nodes.find(n=>n.id===c.id),redo?c.before:c.after))&&g.edges.every(c=>samePartValue(scope!.edges.find(e=>e.id===c.id),redo?c.before:c.after))&&g.stable.nodes.every(n=>sameGroupNode(scope!.nodes.find(i=>i.id===n.id),n))&&g.stable.edges.every(e=>samePartValue(scope!.edges.find(i=>i.id===e.id),e));
    if(!valid||!assemblyValid||!groupValid){info('部件状态或结果已变化，已跳过此步撤销/重做');return false;}
    for(const c of entry.changes){const value=redo?c.after:c.before,index=items.findIndex(i=>i.id===c.id);
      if(!value){if(index>=0)items.splice(index,1);}else if(index>=0){const item={...items[index]};for(const key of c.fields??Object.keys(value) as (keyof QuickElementItem)[]){if(Object.prototype.hasOwnProperty.call(value,key))Object.assign(item,{[key]:value[key]});else delete (item as PartFields)[key];}items[index]=item;}
    }
    // 反向按原位置插回，完整保留被删除/合并件的文字与其他字段。
    for(const c of [...entry.changes].sort((a,b)=>b.index-a.index)){const value=redo?c.after:c.before;
      if(value&&!items.some(i=>i.id===c.id)){const anchor=items.findIndex(i=>i.id===c.nextId);items.splice(anchor>=0?anchor:Math.min(c.index,items.length),0,value as QuickElementItem);}}
    const assembly={...current.assembly} as NonNullable<QuickElementJob['assembly']>;
    if(a)for(const key of a.fields){const value=redo?a.after:a.before;if(Object.prototype.hasOwnProperty.call(value,key))Object.assign(assembly,{[key]:value[key]});else delete (assembly as AssemblyFields)[key];}
    try {const next=editQuickElements(current,{items,...(a?{assembly}: {})});rebaseManualGuards(current.items,next.items,entry);setJob(next);setQuote(undefined);}catch(e){info(errMsg(e));return false;}
    if(g){const state=useBoard.getState(),nodes=new Map(state.nodes.map(n=>[n.id,n])),edges=new Map(state.edges.map(e=>[e.id,e]));
      for(const c of g.nodes){const value=redo?c.after:c.before;if(value)nodes.set(c.id,value);else nodes.delete(c.id);}
      for(const c of g.edges){const value=redo?c.after:c.before;if(value)edges.set(c.id,value);else edges.delete(c.id);}
      const scopeIds=new Set([...g.beforeIds,...g.afterIds]),targetIds=redo?g.afterIds:g.beforeIds;
      useBoard.setState({nodes:[...nodes.values()].filter(n=>!scopeIds.has(n.id)).concat(targetIds.map(id=>nodes.get(id)!)),edges:[...edges.values()]});
      useBoard.getState().updateData(current.sourceNodeId,{}, {result:true});
    }
    setSelectionIds(redo?entry.afterSelection:entry.beforeSelection);if(step===2){setPreview('source');setItemPopoverId('');}return true;
  };
  const travelHistory=(redo=false)=>{
    if(!job||step<2||step>4||busy||quote||dialog.current?.querySelector('[data-parts-gesture="true"]'))return;const h=history.current,from=redo?h.redo:h.undo,to=redo?h.undo:h.redo,index=from.map(e=>e.step).lastIndexOf(step as 2|3|4);if(index<0)return;const [entry]=from.splice(index,1);
    if(replayEdit(entry,redo))to.push(entry);if(removed?.edit===entry)setRemoved(undefined);refreshHistory(n=>n+1);
  };
  const patchItem = (id: string, value: Partial<QuickElementItem>) => {if(!job)return;const items=latestQuickElements(job).items.map(i=>i.id===id?{...i,...value}:i);if(step===2&&value.box)editItems(items,'boxes');else patch({items});};
  const action = async (fn: () => Promise<QuickElementJob | void>, failureIds?: string[],edit?:'restore-text'|'assembly'|'assembly-edit') => {
    if (working.current || busy) return; working.current = true; setBusy(true); setError('');
    const taskId=`quick-panel:${nodeId}`,signal=beginTask(taskId,step===2?'识别框选':step===4?'原位组装':step===5?'拆件导出':'高清重绘',{nodeId,boardId:job?.boardId,editor:'quick'}),stop=()=>{if(job)stopQuickElements(job);};signal.addEventListener('abort',stop);
    let failure:string|undefined;const beforeEdit=edit&&job?latestQuickElements(job):undefined,beforeGroup=edit==='assembly'||edit==='assembly-edit'?groupState(beforeEdit?.assembly?.groupId?[beforeEdit.assembly.groupId]:[]):undefined;
    const lastEdit=edit==='assembly-edit'?history.current.undo[history.current.undo.length-1]:undefined;
    const linkedEdit=lastEdit&&beforeEdit&&lastEdit.step===3&&lastEdit.jobId===beforeEdit.id&&lastEdit.changes.some(c=>c.fields?.includes('textConversion'))&&lastEdit.changes.every(c=>{const item=beforeEdit.items.find(i=>i.id===c.id);return !!item&&!!c.fields&&!!c.after&&matchesPartFields(item,c.after)&&matchesPartFields(item,c.afterGuard);})?lastEdit:undefined;
    try {const value = await fn(); if (value && mounted.current) {setJob(value);
      if(beforeEdit&&edit==='restore-text'&&!signal.aborted&&beforeEdit.id===value.id){
        const changes:PartsEdit['changes']=[];
        for(const item of value.items){const old=beforeEdit.items.find(i=>i.id===item.id),c=item.textConversion;
          if(!old?.textConversion||!c||samePartValue(old.textConversion.texts,c.texts)&&samePartValue(old.textConversion.ignored,c.ignored))continue;
          // 恢复行只回退文案与忽略集合；本次字体/清底任务产生的图片、结果和候选保留。
          const before={...c,texts:old.textConversion.texts,ignored:old.textConversion.ignored,colorCandidates:old.textConversion.colorCandidates,rendered:undefined};
          changes.push({id:item.id,index:value.items.indexOf(item),fields:['textConversion'],before:{textConversion:before},after:{textConversion:c},beforeGuard:partResultGuard({...item,textConversion:before}),afterGuard:partResultGuard(item)});
        }
        if(changes.length)rememberEdit({jobId:value.id,step:3,kind:edit,time:Date.now(),changes,beforeSelection:[...selectionIds],afterSelection:[...selectionIds]});
      }
      if(beforeEdit&&beforeGroup&&(edit==='assembly'||edit==='assembly-edit')&&!signal.aborted&&beforeEdit.id===value.id){
        const groupIds=[...new Set([beforeEdit.assembly?.groupId,value.assembly?.groupId].filter((id):id is string=>!!id))],after=groupState(groupIds);
        const nodeChanges=diffById(beforeGroup.nodes,after.nodes),edgeChanges=diffById(beforeGroup.edges,after.edges);
        const group:GroupEdit={groupIds,stable:{nodes:after.nodes.filter(n=>!nodeChanges.some(c=>c.id===n.id)),edges:after.edges.filter(e=>!edgeChanges.some(c=>c.id===e.id))},nodes:nodeChanges,edges:edgeChanges,beforeIds:beforeGroup.nodes.map(n=>n.id),afterIds:after.nodes.map(n=>n.id),beforeEdges:beforeGroup.edges.map(e=>e.id),afterEdges:after.edges.map(e=>e.id)};
        const fields=['groupId','fingerprint'] as const,pick=(job:QuickElementJob)=>Object.fromEntries(fields.filter(key=>Object.prototype.hasOwnProperty.call(job.assembly??{},key)).map(key=>[key,job.assembly![key]]));
        if(linkedEdit){
          // 颜色触发的原生字层/组刷新并回同一次人工编辑；不撤销 OCR、重绘或去字产物。
          for(const c of linkedEdit.changes){const item=value.items.find(i=>i.id===c.id)!;c.after=Object.fromEntries(c.fields!.filter(key=>Object.prototype.hasOwnProperty.call(item,key)).map(key=>[key,item[key]]));c.beforeGuard=partResultGuard({...item,...c.before});c.afterGuard=partResultGuard(item);}
          linkedEdit.group=group;linkedEdit.assembly={fields:[...fields],before:pick(beforeEdit),after:pick(value),guards:value.items.filter(i=>linkedEdit.changes.some(c=>c.id===i.id)).map(i=>({id:i.id,before:partResultGuard({...i,...linkedEdit.changes.find(c=>c.id===i.id)?.before}),after:partResultGuard(i)}))};refreshHistory(n=>n+1);
        }else if(edit==='assembly'&&(group.nodes.length||group.edges.length||!samePartValue(pick(beforeEdit),pick(value))))rememberEdit({jobId:value.id,step:4,kind:edit,time:Date.now(),changes:[],group,beforeSelection:[...selectionIds],afterSelection:[...selectionIds],assembly:{fields:[...fields],before:pick(beforeEdit),after:pick(value),guards:value.items.filter(i=>i.selected&&quickElementReady(value,i)).map(i=>({id:i.id,before:partResultGuard(i),after:partResultGuard(i)}))}});
      }
      const failures=failureIds?value.items.filter(i=>failureIds.includes(i.id)&&i.status==='failed'):[]; if(failures.length){failure=failures.map(i=>`${i.name}：${i.error || '处理失败'}`).join('；');fail(failure);}}} catch (e) {const message=errMsg(e);if(message!=='已取消导出'&&!signal.aborted){failure=message;if(job)shownPlanErrors.set(job.id,latestQuickElements(job).planError);if (mounted.current) fail(failure);}}
    finally {signal.removeEventListener('abort',stop);endTask(taskId,signal,{error:failure});working.current = false; if (mounted.current) {setBusy(false); if (job) setJob(latestQuickElements(job));}}
  };
  const recognize=(kind:PartsRecognitionAttempt['kind'],input=job)=>{if(!input)return;
    const attempt:PartsRecognitionAttempt={kind,jobId:input.id,startedAt:Date.now(),state:'running'};
    void action(async()=>{setRecognition(attempt);let summary='';
      try {const value=await (kind==='plan'?planQuickElements:describeQuickElements)(latestQuickElements(input),message=>{report(message);if(message.startsWith('已更新 '))summary=message;});
        recognitionFailureKinds.delete(input.id);setRecognition(undefined);if(summary)info(summary);return value;
      }catch(e){if(e instanceof DOMException&&e.name==='AbortError'){recognitionFailureKinds.delete(input.id);setRecognition(undefined);return latestQuickElements(input);}recognitionFailureKinds.set(input.id,kind);setRecognition({...attempt,state:'failed'});throw e;}
    });
  };
  const retryRecognition=()=>{if(!job||!recognition||recognition.jobId!==job.id)return;pendingRecognition.current=recognition.kind;stopQuickElements(job);setStep(2);setBatchOpen(false);setItemPopoverId('');setRecognitionOpen(true);};
  const chooseRecognitionModel=(recognitionModelId?:string)=>{if(!job||busy)return;
    try {const next=editQuickElements(latestQuickElements(job),{recognitionModelId});setJob(next);setQuote(undefined);
      const kind=pendingRecognition.current;if(kind){pendingRecognition.current=undefined;setRecognitionOpen(false);recognize(kind,next);}
    }catch(e){info(errMsg(e));}
  };
  const report = (message: string) => {updateTask(`quick-panel:${nodeId}`,{progress:message});};
  const selected = job?.items.find(i => i.id === selectedId), result = selected?.result;
  const popupItem = job?.items.find(i => i.id === itemPopoverId);
  const selection = useMemo(()=>selectionIds.every(id=>job?.items.some(i=>i.id===id))?selectionIds:selectionIds.filter(id=>job?.items.some(i=>i.id===id)),[selectionIds,job?.items]);
  const selectIds = (ids:string[]) => {if(busy||quote)return;setSelectionIds(previous=>previous.length===ids.length&&previous.every((id,n)=>id===ids[n])?previous:ids);setPreview('source');};
  const selectList = (id:string,shift:boolean,toggle:boolean) => {
    if(busy||quote||!job)return;
    if(shift){const anchor=selectionAnchor.current||selectedId||id,a=job.items.findIndex(i=>i.id===anchor),b=job.items.findIndex(i=>i.id===id);
      const ids=job.items.slice(Math.max(0,Math.min(a,b)),Math.max(a,b)+1).map(i=>i.id);setSelectionIds([...ids.filter(v=>v!==id),id]);if(!selectionAnchor.current)selectionAnchor.current=anchor;
    }else {selectionAnchor.current=id;setSelectionIds(toggle?(selection.includes(id)?selection.filter(v=>v!==id):[...selection,id]):[id]);}
    setPreview(step===3&&job.items.find(i=>i.id===id)?.result?'result':'source');
  };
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
    const approved = quoteQuickElements(job, ids, failuresOnly),staleCount=job.items.filter(i=>approved.ids.includes(i.id)&&partDescriptionStale(i)).length; setError('');
    if ([...approved.cards.values()].every(card => card.protocol === 'codex')) void action(() => {if(staleCount)info(`${staleCount} 件描述已过期，将只按当前框选重绘`);return runQuickElements(job, approved.ids, 'redraw', report, approved);}, approved.ids);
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
  const add = () => {const id = uid(10), n=Math.max(0,...job!.items.map(i=>Number(i.name.match(/^部件\s*(\d+)$/)?.[1]) || 0))+1; editItems([...latestQuickElements(job!).items, {id, name: `部件 ${n}`, role: 'decoration', description: '', box: [.1, .1, .3, .3], selected: true, status: 'idle'}],'add',[id],{detection:job!.detection ?? 'manual'}); setSelectedId(id); setPreview('source');};
  const changeBox = (id: string, box: QuickElementItem['box']) => {if(step===2)changeBoxes([{id,box}]);else patchItem(id,{box:clampPosterPlanBox(box,[1/job!.sourceSize.width,1/job!.sourceSize.height]),status:'idle'});};
  const selectItem = (id: string) => {selectionAnchor.current=id;setSelectedId(id); setPreview(step === 3 && job?.items.find(i => i.id === id)?.result ? 'result' : 'source');};
  const merge = () => {if (!job||busy||quote||selection.length<2) return;
    if(job.items.some(i=>selection.includes(i.id)&&quickElementReady(job,i)&&!i.boxUnlocked)){info('含已锁定件，请先解锁');return;}
    try {const current=latestQuickElements(job),items = mergeQuickItems(current.items, selection,current).map(item=>selection.includes(item.id)?{...item,describedBox:[...item.box] as QuickElementItem['box'],describedName:undefined}:item); editItems(items,'merge',[items.find(i=>selection.includes(i.id))!.id]); setSelectedId(items.find(i => selection.includes(i.id))!.id); setItemPopoverId(''); setPreview('source');} catch (e) {info(errMsg(e));}};
  const remove = (ids: string[]) => {
    if (!job || busy || quote || !ids.length) return;
    const current=latestQuickElements(job), deleting=current.items.filter(i=>ids.includes(i.id)); if(!deleting.length)return;
    const edit=editItems(current.items.filter(i=>!ids.includes(i.id)),'delete',selection.filter(id=>!ids.includes(id)));
    if(clearConfirm){history.current.undo=[];history.current.redo=[];}
    if(edit)setRemoved({jobId:job.id,ids:deleting.map(i=>i.id),edit});
    setSelectionIds(v=>v.filter(id=>!ids.includes(id)));setItemPopoverId('');setClearConfirm(false);dialog.current?.focus({preventScroll:true});
  };
  const undoRemove = () => {
    if (!job || !removed || removed.jobId!==job.id || busy || quote) return;
    const entry=removed.edit,h=history.current;
    if(replayEdit(entry)){const index=h.undo.indexOf(entry);if(index>=0){h.undo.splice(index,1);h.redo.push(entry);}}
    setRemoved(undefined);dialog.current?.focus({preventScroll:true});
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
  const changeBoxes=(boxes:{id:string;box:QuickElementItem['box']}[],kind='boxes')=>{
    if(!job||step!==2||busy||quote)return;const current=latestQuickElements(job),changes=new Map(boxes.map(i=>[i.id,i.box]));
    editItems(current.items.map(i=>{const box=changes.get(i.id);return box&&!(quickElementReady(current,i)&&!i.boxUnlocked)?{...i,box:clampPosterPlanBox(box,[1/current.sourceSize.width,1/current.sourceSize.height]),status:'idle'}:i;}),kind);
  };
  const lockedMove=()=>info('已锁定件不移动，请先解锁后调整');
  keyAction.current=e=>{
    if(e.target instanceof Element&&e.target.closest('input:not([type="checkbox"]):not([type="radio"]),textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="spinbutton"]'))return;
    const command=e.ctrlKey||e.metaKey,key=e.key.toLowerCase(),direction=({ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]} as Record<string,number[]>)[e.key];
    if(step>=2&&step<=4&&command&&(key==='z'||key==='y')){e.preventDefault();e.stopPropagation();travelHistory(key==='y'||e.shiftKey);return;}
    if(step!==2&&step!==3){if(e.key==='Escape'){e.preventDefault();e.stopPropagation();if(error)setError('');else onClose();}return;}
    if(command&&(key==='a'||key==='e')){e.preventDefault();e.stopPropagation();if(!busy&&!quote){if(key==='a')setSelectionIds(job?.items.map(i=>i.id)??[]);else merge();}}
    else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();const cancel=new Event('parts-cancel-gesture',{cancelable:true});dialog.current?.querySelector('.qe-selection-overlay')?.dispatchEvent(cancel);if(cancel.defaultPrevented)return;if(error)setError('');if(clearConfirm)setClearConfirm(false);setSelectionIds([]);}
    else if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();e.stopPropagation();remove(selection);}
    else if(direction){e.preventDefault();e.stopPropagation();if(!job||step!==2||busy||quote)return;
      const items=job.items.filter(i=>selection.includes(i.id)),free=items.filter(i=>!quickElementReady(job,i)||i.boxUnlocked);if(items.length!==free.length)lockedMove();if(!free.length)return;
      const stepSize=e.shiftKey?10:1,dx=Math.max(Math.max(...free.map(i=>-i.box[0])),Math.min(direction[0]*stepSize/job.sourceSize.width,Math.min(...free.map(i=>1-i.box[0]-i.box[2])))),dy=Math.max(Math.max(...free.map(i=>-i.box[1])),Math.min(direction[1]*stepSize/job.sourceSize.height,Math.min(...free.map(i=>1-i.box[1]-i.box[3]))));
      changeBoxes(free.map(i=>({id:i.id,box:[i.box[0]+dx,i.box[1]+dy,i.box[2],i.box[3]]})),'nudge');
    }
  };
  // 事件桥只持有当前视图操作，行回调保持稳定。
  const handlers=useViewRef({selectItem,selectList,selectIds,patchItem,setChecks,paintChecks,remove,changeBox,changeBoxes,lockedMove,add,merge,job,action,report,recognize,selection,itemPopoverId,batchOpen,actualPixels});
  handlers.current={selectItem,selectList,selectIds,patchItem,setChecks,paintChecks,remove,changeBox,changeBoxes,lockedMove,add,merge,job,action,report,recognize,selection,itemPopoverId,batchOpen,actualPixels};
  const onSelect=useCallback((id:string,shift:boolean,toggle:boolean)=>handlers.current.selectList(id,shift,toggle),[]);
  const onCheck=useCallback((id:string,checked:boolean)=>handlers.current.patchItem(id,{selected:checked}),[]);
  const onCheckStart=useCallback((id:string,target:boolean,y:number,pointerId:number)=>{dragCheck.current={pointerId,target,y,visited:new Set([id])};handlers.current.setChecks(target,[id]);},[]);
  const onCheckMove=useCallback((x:number,y:number,pointerId:number)=>{if(dragCheck.current?.pointerId===pointerId)handlers.current.paintChecks(x,y);},[]);
  const onCheckEnd=useCallback(()=>{dragCheck.current=undefined;},[]);
  const onRemove=useCallback((id:string)=>handlers.current.remove([id]),[]);
  const onOpen=useCallback((id:string,anchor:HTMLElement)=>{const h=handlers.current;itemAnchor.current=anchor;setItemPopoverId(h.itemPopoverId===id?'':id);setBatchOpen(false);if(h.selection.includes(id))setSelectionIds(previous=>previous[previous.length-1]===id?previous:[...h.selection.filter(v=>v!==id),id]);else h.selectItem(id);},[]);
  const onChecks=useCallback((value:boolean|'invert')=>handlers.current.setChecks(value),[]);
  const onBatch=useCallback(()=>{setBatchOpen(!handlers.current.batchOpen);setItemPopoverId('');},[]);
  const onMerge=useCallback(()=>handlers.current.merge(),[]);
  const onAdd=useCallback(()=>handlers.current.add(),[]);
  const onRemoveSelection=useCallback(()=>{const h=handlers.current;h.remove(h.selection);},[]);
  const onClear=useCallback(()=>setClearConfirm(true),[]);
  const onDetect=useCallback(()=>{const h=handlers.current;if(h.job)void h.action(()=>detectQuickElementsLocal(h.job!,h.report));},[]);
  const onPlan=useCallback(()=>{const h=handlers.current;if(h.job){pendingRecognition.current=undefined;h.recognize('plan');}},[]);
  const onDescribe=useCallback(()=>{const h=handlers.current;if(h.job){pendingRecognition.current=undefined;h.recognize('describe');}},[]);
  const onPreview=useCallback((value:'source'|'result')=>setPreview(value),[setPreview]);
  const onBackground=useCallback((value:'checker'|'white'|'black')=>setBackground(value),[setBackground]);
  const onPixels=useCallback(()=>setActualPixels(!handlers.current.actualPixels),[setActualPixels]);
  const onSelection=useCallback((ids:string[])=>{handlers.current.selectIds(ids);selectionAnchor.current=ids[ids.length-1]??'';},[]);
  const onChangeBoxes=useCallback((boxes:{id:string;box:QuickElementItem['box']}[])=>handlers.current.changeBoxes(boxes),[]);
  const onLockedMove=useCallback(()=>handlers.current.lockedMove(),[]);
  const onPreviewSelect=useCallback((id:string)=>handlers.current.selectItem(id),[]);
  const onChangeBox=useCallback((id:string,box:QuickElementItem['box'])=>handlers.current.changeBox(id,box),[]);
  return <div className="le-overlay" onPointerDown={e=>{if(e.target===e.currentTarget)onClose();}}><section ref={dialog} tabIndex={-1} className="poster-dialog qe-dialog nodrag nopan" role="dialog" aria-modal="true" aria-label="拆件重绘" data-parts-step={step}>
    <header className="poster-head"><PartsModeSwitch mode="parts" busy={busy} onSwitch={onPoster}/><button className="icon-btn" aria-label="关闭拆件重绘" title="关闭，任务与草稿保留" onClick={onClose}><IcClose/></button></header>
    <ol className="qe-steps" aria-label="拆件重绘流程">{steps.map((label, index) => {const n = index + 1; return <li key={label} aria-current={step === n ? 'step' : undefined}><button className="btn" disabled={!canStep(n)} title={!canStep(n) ? reason(n) : undefined} onClick={() => {setStep(n as 1 | 2 | 3 | 4 | 5); setPreview('source');}}><span>{n}</span>{label}</button></li>;})}</ol>
    {error && <ErrorNotice className="panel-notice" tone={tone} message={error} onClose={() => setError('')}/>}
    {job && step===2 && <PartsStepToolbar locked={busy || !!quote} count={job.items.length} mergeCount={selection.length} hasSelected={!!selection.length}
      recognitionModelId={job.recognitionModelId} recognitionOpen={recognitionOpen} onRecognitionOpen={open=>{if(!open)pendingRecognition.current=undefined;setRecognitionOpen(open);}} onRecognitionModel={chooseRecognitionModel}
      onDetect={onDetect} onPlan={onPlan} onAdd={onAdd} onMerge={onMerge} onRemove={onRemoveSelection} onDescribe={onDescribe} onClear={onClear}/>}
    {job&&step===3&&chosen.some(partDescriptionStale)&&<p className="qe-hint qe-stale-notice">{chosen.filter(partDescriptionStale).length} 件描述已过期，将只按当前框选重绘</p>}
    {job && clearConfirm && <div className="qe-confirm" role="region" aria-label="确认清空部件"><span>清空全部 {job.items.length} 件？5 秒内可撤销。</span><button className="btn sm" disabled={busy || !!quote} onClick={()=>remove(job.items.map(i=>i.id))}>确认清空</button><button className="btn sm" onClick={()=>setClearConfirm(false)}>取消</button></div>}
    {step === 1 ? <PlanarStep nodeId={nodeId} onContinue={()=>setStep(job?.step??(job?.items.some(i=>i.result)?3:2))} onDirect={() => {setDirect(true); setStep(2);}}/> : !job ? <div className="qe-loading">{error || '正在读取原图…'}</div> : <>
      {step === 4 ? <AssembleStep key={job.id} job={job} current={assemblyCurrent} busy={busy} selectedId={selectedId} onSelect={setSelectedId} onPrepared={onAssemblyPrepared} onPatch={patch} onAction={(fn,edit)=>void action(fn,undefined,edit)} onError={fail} onRedraw={id=>{setSelectedId(id);setStep(3);setPreview(job.items.find(i=>i.id===id)?.result?'result':'source');}}/> : step === 5 ? <ExportStep key={job.id} job={job} current={exportReady} busy={busy} onAction={fn=>void action(fn)} onError={fail}/> : <div className="qe-body">
        <PartsPreview plan={previewPlan} sourceSize={job.sourceSize} selectedId={selected?.id ?? ''} result={result} src={src} preview={preview} background={background} actualPixels={actualPixels}
          locked={busy || !!quote} readOnly={step!==2} selectionIds={selection} onPreview={onPreview} onBackground={onBackground} onPixels={onPixels} onSelection={onSelection} onBoxes={onChangeBoxes} onLockedMove={onLockedMove} onSelect={onPreviewSelect} onChange={onChangeBox}/>
        <section className="qe-controls">
          <>
          <PartsListToolbar step={step} locked={busy || !!quote} count={job.items.length} chosen={chosen.length} mergeCount={selection.length} batchOpen={batchOpen} batchAnchor={batchAnchor}
            onBatch={onBatch} onMerge={onMerge} onChecks={onChecks}/>
          <div className="qe-list" aria-label="拆件任务清单">{job.items.map((item,index)=><PartRow key={item.id} item={item} index={index} active={item.id===selected?.id} ready={readyIds.has(item.id)} selected={selection.includes(item.id)} expanded={itemPopoverId===item.id} locked={busy || !!quote}
            onSelect={onSelect} onCheck={onCheck} onCheckStart={onCheckStart} onCheckMove={onCheckMove} onCheckEnd={onCheckEnd} onRemove={onRemove} onOpen={onOpen}/>)}</div>
          {!job.items.length && <p className="qe-hint">先自动框选，或手动添加构件。</p>}
          </>
        </section>
      </div>}
      {removed && <div className="qe-confirm qe-undo" role="status"><span>已删除 {removed.ids.length} 件 · 5 秒内可撤销</span><button className="btn sm" disabled={busy || !!quote} onClick={undoRemove}>撤销</button></div>}
      <footer className="qe-footer"><PartsStatusBar nodeId={nodeId} busy={busy} chosen={chosen.length} ready={ready.length} recognition={recognition?.jobId===job.id?recognition:undefined} onRetry={retryRecognition}/><div className="qe-toolbar">
        {step>=2&&step<=4&&<><button className="icon-btn" aria-label="撤销本步" title="撤销本步（Ctrl+Z）" disabled={busy||!!quote||!history.current.undo.some(e=>e.step===step)} onClick={()=>travelHistory()}><IcUndo size={16}/></button><button className="icon-btn" aria-label="重做本步" title="重做本步（Ctrl+Shift+Z）" disabled={busy||!!quote||!history.current.redo.some(e=>e.step===step)} onClick={()=>travelHistory(true)}><IcRedo size={16}/></button></>}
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
      onAction={(fn,edit) => void action(fn,undefined,edit)}/>}
    {job && batchOpen && (step === 2 || step === 3) && <PartsBatchPopover job={job} locked={busy || !!quote} anchorRef={batchAnchor} onClose={() => {setBatchOpen(false); setQuote(undefined);}} onPatch={patch} onRedraw={anchor => begin(undefined, false, anchor)} onClean={()=>local('clean')}/>}
    {job && quote && <PartsPopover anchorRef={quoteAnchor} label="重绘确认" title="确认重绘" className="qe-quote-popover" onClose={() => setQuote(undefined)}>
      {!!job.items.filter(i=>quote.ids.includes(i.id)&&partDescriptionStale(i)).length&&<p className="qe-hint">{job.items.filter(i=>quote.ids.includes(i.id)&&partDescriptionStale(i)).length} 件描述已过期，将只按当前框选重绘</p>}
      <div className="qe-confirm" role="region" aria-label="确认批量重绘"><span>将重绘 {quote.ids.length} 件 · {quote.models.join('；')} · {quote.cost > 0 ? `预估 ¥${quote.cost.toFixed(2)}` : '计费以模型服务为准'}{job.items.some(i=>quote.ids.includes(i.id)&&i.textMode==='editable')&&<small className="qe-hint">文字用模型标区域；残字较大或 LaMa 模糊时，每件最多再用同模型局部去字 1 次，会多计费。</small>}</span><button className="btn primary" disabled={busy} onClick={() => {const approved = quote; setQuote(undefined); void action(() => runQuickElements(job, approved.ids, 'redraw', report, approved), approved.ids);}}>确认重绘</button><button className="btn" disabled={busy} onClick={() => setQuote(undefined)}>取消</button></div>
    </PartsPopover>}
    {precision?.result && <PrecisionCutout nodeId={nodeId} editor="quick" onReopen={()=>setPrecision(precision)} src={precision.result.src} item={{...precision, box: [0, 0, 1, 1], cutout: precision.result.src}}
      onSave={png => {if (job) void action(() => applyQuickElementMask(job, precision.id, png));}} onClose={() => setPrecision(undefined)}/>}
  </section></div>;
}
