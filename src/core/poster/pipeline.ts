import {splitModelKey} from '../modelKeys';
import {beginTask,endTask,updateTask,taskSignal} from '../runControl';
import type {AppNode,ComfyImageOutput,PosterFont,PosterJob,PosterLayer,PosterStage,PosterRepairConfig,ImageResultDiagnostic} from '../types';
import {useBoard} from '../stores/boardStore';
import {useAssets} from '../stores/assetStore';
import {useSettings} from '../stores/settingsStore';
import {assetUrl,fetchBytes} from '../services/assetFiles';
import {recognizePoster,repairPoster,posterFonts} from '../services/posterLocal';
import {uid} from '../utils';
import {nodeMainImage} from '../nodeEdit';
import {textsFromOcr} from './ocr';
import {containPosterMatrix} from './geometry';
import {decomposePoster,posterTemplate} from './ming';
import {fontRenderer,inspectPosterLayer,loadPosterImage} from './textLayout';
import {renderPosterComposite,buildPosterPsd} from './export';
import {stageFingerprint} from './state';
import {validatePosterPlan} from './skillContract';
import {splitOriginalText} from './originalSplit';
import {posterBaseLayers} from './baseLayers';
import {posterGeometryIssues,residualTextIssues} from './quality';
import {isolationIssues,splitSelectedPixels,foreignPosterTextIssues,separationTextFingerprint} from './isolation';
import {productLinkNumbers} from './products';
import {repairTarget} from './semantics';
import {recognitionReady} from './recognition';
import {splitPosterMasks} from './maskSplit';
import {runPosterQwen,posterQwenCard} from './qwen21';
import {qwenForegroundRegion} from './qwenRegion';
import {productionRun} from '../productionTools';
import {repairInputSrc,recordRepairCandidate} from './repairVersions';
import {syncImportedPosterCopy} from './manualPlan';

const tasks=new Map<string,AbortController>();
function register(job:PosterJob,controller:AbortController,kind:string){
 const id='poster:'+job.sourceNodeId,signal=beginTask(id,kind,{nodeId:job.sourceNodeId,boardId:job.boardId,editor:'poster'}),stop=()=>controller.abort();
 signal.addEventListener('abort',stop);let deleted=false;
 const unsubscribe=useBoard.subscribe(()=>{if(!current(job)){deleted=true;controller.abort();}});
 return {progress:(message:string)=>updateTask(id,{progress:message},signal),finish:(outcome?:{error?:string})=>{unsubscribe();signal.removeEventListener('abort',stop);endTask(id,signal,{cancelled:controller.signal.aborted,...outcome});},current:()=>!deleted};
}
let gpuOwner:string|null=null;
export function stopPoster(id:string){tasks.get(id)?.abort();}
export function posterBusy(id:string){return tasks.has(id);}
function locate(job:PosterJob){const s=useBoard.getState();return (s.activeId===job.boardId?s.nodes:s.boards[job.boardId]?.nodes??s.archived?.[job.boardId]?.nodes??[]).find(n=>n.id===job.sourceNodeId);}
export function savePosterDraft(job:PosterJob){if(locate(job))useBoard.getState().updateData(job.sourceNodeId,{posterDraft:job},{result:true,boardId:job.boardId});}
export function latestPoster(job:PosterJob){return ((locate(job)?.data as Record<string,unknown>)?.posterDraft as PosterJob|undefined)??job;}
function current(job:PosterJob){const latest=latestPoster(job);return !!locate(job)&&nodeMainImage(locate(job))===job.sourceSrc&&latest.id===job.id&&latest.inputRevision===job.inputRevision;}
export async function newPoster(sourceNodeId:string,src:string,signal?:AbortSignal):Promise<PosterJob>{
 const boardId=useBoard.getState().activeId;
 const guard=()=>{signal?.throwIfAborted();const state=useBoard.getState(),board=state.activeId===boardId?state:state.boards[boardId]??state.archived?.[boardId],node=board?.nodes.find(n=>n.id===sourceNodeId);if(!node||nodeMainImage(node,board?.nodes,board?.edges)!==src)throw Error('原图已变化，请使用当前原图重新开始');};
 guard();const source=await loadPosterImage(src);guard();const bytes=(await fetchBytes(src)).bytes;guard();
 const digest=await crypto.subtle.digest('SHA-256',new Uint8Array(bytes));
 guard();
 const sourceHash=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
 const sourceSize={width:source.width,height:source.height},inferenceSize={width:1024,height:1024};
 const factor=Math.min(1,8192/Math.max(source.width,source.height),Math.sqrt(24_000_000/(source.width*source.height))),outputSize={width:Math.floor(source.width*factor),height:Math.floor(source.height*factor)};
 const job:PosterJob={schemaVersion:1,id:`poster_${uid(12)}`,boardId,sourceNodeId,sourceHash,sourceSrc:src,inputRevision:0,revision:0,stage:'draft',sourceSize,inferenceSize,inferenceTier:1024,outputSize,sourceToInference:containPosterMatrix(sourceSize,inferenceSize),inferenceToOutput:containPosterMatrix(inferenceSize,outputSize),layers:[],texts:[],issues:[],completedStages:{},seed:20260925,ocrRevision:'paddleocr-3.3.2-ppocrv5',modelRevision:'MING-INT8-3c2e514',workflowFingerprint:JSON.stringify(posterTemplate(1024).workflow)};
 job.preserveSourceAlpha=true;
 job.splitEngine='sam2';
 job.separationReviewRequired=true;
 guard();savePosterDraft(job);return job;
}
export function editPoster(job:PosterJob,patch:Partial<PosterJob>){
 if(!current(job))throw Error('海报已被修改，请使用最新版本继续');
 if((patch.plan||patch.texts)&&(patch.planSkillFingerprint??job.planSkillFingerprint)==='parts-import-v1')patch={...patch,plan:syncImportedPosterCopy(patch.plan??job.plan??[],{texts:patch.texts??job.texts,sourceSize:job.sourceSize})};
 if((patch.layers||patch.texts)&&!patch.issues)patch={...patch,issues:job.issues.filter(i=>!i.code.startsWith('residual:')&&!i.code.startsWith('isolation-text:'))};
 if(patch.outputSize&&!patch.texts){const sx=patch.outputSize.width/job.outputSize.width,sy=patch.outputSize.height/job.outputSize.height;patch={...patch,texts:job.texts.map(t=>({...t,fontSizePx:t.fontSizePx*sy,lineHeightPx:t.lineHeightPx*sy,baselinePx:t.baselinePx*sy,letterSpacingPx:t.letterSpacingPx*sy,transform:[t.transform[0]*sx/sy,t.transform[1],t.transform[2]*sx/sy,t.transform[3],t.transform[4]*sx,t.transform[5]*sy]}))};}
 const next={...job,...patch,revision:job.revision+1,inputRevision:job.inputRevision+1};savePosterDraft(next);return next;
}
async function asset(job:PosterJob,src:string,slot:string,name:string){
 const existing=useAssets.getState().items?.find(i=>i.groupId===job.id&&i.groupSlot===slot);
 if(existing)return {id:existing.id,src:assetUrl(existing.path)};
 const item=await useAssets.getState().collect({kind:'image',src,name,nodeId:job.sourceNodeId,group:{groupId:job.id,groupLabel:'可编辑海报',groupKind:'generation',groupSlot:slot}});
 if(!item)throw Error('海报资产落盘失败；已完成的其它层仍保留');
 useAssets.getState().patchItem(item.id,{boardId:job.boardId});
 return {id:item.id,src:assetUrl(item.path)};
}
export async function runPosterStage(input:PosterJob,stage:PosterStage,onProgress:(s:string)=>void):Promise<PosterJob>{
 if(!current(input))throw Error('输入已修改，请重新打开海报或按当前原图重新开始');
 if(tasks.has(input.id))throw Error('此海报任务仍在运行');
 if(stage==='decomposing'&&gpuOwner)throw Error('另一海报正在使用 GPU，请等待或停止它');
 const controller=new AbortController();tasks.set(input.id,controller);
 const owned=register(input,controller,'海报重建'),report=onProgress;onProgress=m=>{owned.progress(m);report(m);};
 if(stage==='decomposing')gpuOwner=input.id;
 const ids:string[]=[];
 let job={...input,stage,revision:input.revision+1};
 if(stage==='decomposing')job={...job,workflowFingerprint:job.splitEngine&&job.splitEngine!=='ming'?'poster-masks-qwen21-v1':JSON.stringify(posterTemplate(input.inferenceTier??1024).workflow)};
 const fingerprint=stageFingerprint(job,stage);savePosterDraft(job);
 const guard=()=>{controller.signal.throwIfAborted();if(!current(input))throw Error('输入已修改，旧结果仅留在资产候选中');};
 try {
  guard();
  if(stage==='analyzing'){
   onProgress('正在原图和重叠切片中识别文字…');
   const candidates=await recognizePoster(job.sourceSrc!,controller.signal);guard();
   const texts=textsFromOcr(candidates,job.sourceSize,job.outputSize);
   job={...job,texts,...(job.planSkillFingerprint==='parts-import-v1'?{plan:syncImportedPosterCopy(job.plan??[],{texts,sourceSize:job.sourceSize}),recognitionReviewed:undefined}:{}),stage:'review_text'};
  } else if(stage==='repairing'){
   const layers=await splitOriginalText(job,fontRenderer([]),async(src,mask)=>{
    const result=await repairPoster(src,mask,controller.signal,'lama');guard();return result.src;
   },controller.signal,onProgress);
   for(const layer of layers){const saved=await asset(job,layer.src,`original:${job.inputRevision}:${layer.id}`,layer.name);layer.src=saved.src;ids.push(saved.id);guard();}
   job={...job,layers,separationReviewRequired:false,preserveSourceAlpha:true,stage:'repairing',originalTextCleared:false,repairCandidates:{},repairVersions:{},layerRepairConfigs:{},previewSrc:undefined,texts:job.texts.map(t=>({...t,oldPixelsCleared:false})),issues:job.issues.filter(i=>!i.code.startsWith('layer:'))};
  } else if(stage==='decomposing'){
   if(job.planSkillFingerprint==='parts-import-v1'&&job.plan?.some(l=>l.role==='text')&&!job.texts.length)throw Error('请先回到第①步识别并校对文字，文字件不会仅凭参考文案拆分');
   if(!recognitionReady(job))throw Error('请先审阅多模型识别结果，确认元素范围、附属品和光效归属');
   if(job.texts.some(t=>!t.confirmed))throw Error('请先校对全部文字；不支持的艺术字可保留原像素');
    const plan=validatePosterPlan({layers:job.plan},job.texts.map(t=>t.confirmedText),job.splitEngine);
    if(!plan.ok)throw Error(plan.errors.join('；'));
   // 文案归属与引擎层数已统一校验；不再让 MING 上限阻断蒙版路线。
   if(plan.errors.some(e=>job.recognition||!e.includes('文案')))throw Error(plan.errors.join('；'));
   job={...job,layerPlanFingerprint:JSON.stringify(job.plan)};savePosterDraft(job);
   const host=useSettings.getState().settings.comfy.host;
   const images=new Map<number,string>((job.partialOutputs??[]).filter(o=>o.promptId===job.promptId).map(o=>[o.batchIndex,o.src]));
   let layers:PosterLayer[];
   if(job.splitEngine&&job.splitEngine!=='ming'){
    images.clear();job={...job,promptId:undefined,partialOutputs:[],decompositionFingerprint:undefined};const attempt=uid(8);let slot=0;
    const result=await splitPosterMasks(job,fontRenderer([]),controller.signal,onProgress,productionRun,async(seed,prompt)=>runPosterQwen(host,{...job.sourceSize,prompt,references:[seed],transparent:false,seed:job.seed},controller.signal,onProgress),async(src,name)=>{const saved=await asset(job,src,`mask:${job.inputRevision}:${attempt}:${slot++}`,name);ids.push(saved.id);guard();return saved.src;});
     layers=result.layers;job={...job,modelRevision:result.modelRevision,splitWarnings:result.warnings};
   }else layers=await decomposePoster(job,host,controller.signal,{progress:onProgress,prompt:p=>{try{guard();}catch(e){controller.abort();throw e;}job={...job,promptId:p,partialOutputs:[],decompositionFingerprint:stageFingerprint(job,'decomposing')};images.clear();savePosterDraft(job);},image:async(output:ComfyImageOutput)=>{
    const saved=await asset(job,output.src,`ming:${output.promptId}:${output.nodeId}:${output.batchIndex}`,`MING 候选 ${output.batchIndex+1}`);ids.push(saved.id);images.set(output.batchIndex,saved.src);
    guard();job={...job,partialOutputs:[...(job.partialOutputs??[]).filter(o=>!(o.promptId===output.promptId&&o.nodeId===output.nodeId&&o.batchIndex===output.batchIndex)),{...output,src:saved.src}]};savePosterDraft(job);
   }});
   guard();
   job={...job,issues:job.issues.filter(i=>!i.code.startsWith('layer:'))};

   for(const layer of layers){layer.src=images.get(layers.indexOf(layer))??layer.src;
    try {const actual=await inspectPosterLayer(layer.src,layer.role!=='background');job={...job,inferenceSize:actual,sourceToInference:[actual.width/job.sourceSize.width,0,0,actual.height/job.sourceSize.height,0,0],inferenceToOutput:[job.outputSize.width/actual.width,0,0,job.outputSize.height/actual.height,0,0]};}
    catch(error){job.issues.push({code:`layer:${layer.id}`,layerId:layer.id,severity:'error',resolved:false,message:`${layer.name}：${String(error)}`});}
   }
   job={...job,layers,separationReviewRequired:true,stage:'repairing',originalTextCleared:false,repairCandidates:{},repairVersions:{},layerRepairConfigs:{},previewSrc:undefined,texts:job.texts.map(t=>({...t,oldPixelsCleared:false}))};
  } else if(stage==='typesetting'){
   const separation=isolationIssues(job);if(separation.length)throw Error(separation.map(i=>i.message).join('；'));
   if(!job.layers.length)throw Error('请先拆层或选择原图作为人工修补底图');
   if(job.issues.some(i=>i.code.startsWith('residual:')&&!i.resolved))throw Error('残字复检未通过，请修补后再次复检');
   const fonts=await posterFonts();guard();
   const geometry=posterGeometryIssues(job);if(geometry.length)throw Error(geometry.map(i=>i.message).join('；'));
   const edited=job.texts.filter(t=>t.mode==='editable');
   if(edited.length&&!job.originalTextCleared)throw Error('请先去除旧字并确认修补，避免出现双重文字');
   const allEditable=job.texts.length>0&&job.texts.every(t=>t.mode==='editable');
   if(!allEditable&&edited.some(t=>!t.oldPixelsCleared&&!job.layers.some(l=>l.sourceTextId===t.id)))throw Error('混合艺术字时，请逐项清除需替换文字的旧像素，并勾选该文字的「旧字已移除」');
   const base=posterBaseLayers(job);
   for(const layer of base.filter(l=>l.visible))await inspectPosterLayer(layer.src,layer.role!=='background');
   guard();
   job={...job,issues:job.issues.filter(i=>!i.code.startsWith('layer:'))};
   if(job.separationReviewRequired&&job.separationTextFingerprint!==separationTextFingerprint(job)){
    const foreign=[];for(const layer of base.filter(l=>l.role!=='text')){
     onProgress(`检查「${layer.name}」是否夹带海报文字…`);
     const image=await loadPosterImage(layer.src),items=await recognizePoster(layer.src,controller.signal);guard();
     foreign.push(...foreignPosterTextIssues(job,layer,items,image));
    }
    job={...job,issues:[...job.issues.filter(i=>!i.code.startsWith('isolation-text:')),...foreign]};savePosterDraft(job);
    if(foreign.length)throw Error(foreign.map(i=>i.message).join('；'));
    job={...job,separationTextFingerprint:separationTextFingerprint(job)};
   }
   if(edited.length){
    const backgroundJob={...job,layers:base},checkFingerprint=stageFingerprint(backgroundJob,'repairing');
    if(job.residualCheckFingerprint!==checkFingerprint){
     onProgress('正在复检底图残字，避免新旧文字重叠…');
     const background=await renderPosterComposite(backgroundJob,fontRenderer([]));
     const recognized=await recognizePoster(background.toDataURL('image/png'),controller.signal);guard();
     const residual=residualTextIssues(job,recognized);
     job={...job,residualCheckFingerprint:checkFingerprint,issues:[...job.issues.filter(i=>!i.code.startsWith('residual:')),...residual]};savePosterDraft(job);
     if(residual.length)throw Error(residual.map(i=>i.message).join('；'));
    }
   }
   job={...job,layers:[...base,...edited.map((t,i):PosterLayer=>({id:`editable-${t.id}`,name:t.confirmedText.slice(0,30),textId:t.id,role:'text',src:'',box:[0,0,1,1],zIndex:base.length+i,visible:true,origin:'text-render',sourceHash:job.sourceHash,inferred:false,adopted:false}))]};
   for(const layer of job.layers.filter(l=>l.textId)){
    const canvas=await renderPosterComposite({...job,layers:[layer]},fontRenderer(fonts));
    const saved=await asset(job,canvas.toDataURL('image/png'),`text:${layer.id}:${job.inputRevision}`,layer.name);layer.src=saved.src;ids.push(saved.id);
   }
   const preview=await renderPosterComposite(job,fontRenderer(fonts));guard();
   const saved=await asset(job,preview.toDataURL('image/png'),`preview:${job.inputRevision}`,'海报合成预览');ids.push(saved.id);
   job={...job,previewSrc:saved.src,stage:'review_result',issues:job.issues.map(i=>['analyzing','decomposing','repairing','typesetting'].includes(i.code)?{...i,resolved:true}:i)};
  } else throw Error('此阶段请从对应校准工具执行');
  guard();job={...job,completedStages:{...job.completedStages,[stage]:{fingerprint,assetIds:ids}},revision:job.revision+1};savePosterDraft(job);return job;
 }catch(error){
  owned.finish({error:String(error)});
  if(current(input)){job={...job,stage:controller.signal.aborted?'cancelled':'failed',issues:[...job.issues,{code:stage,severity:'error',message:String(error),resolved:false}]};savePosterDraft(job);}
  throw error;
 }finally{owned.finish();tasks.delete(input.id);if(gpuOwner===input.id)gpuOwner=null;}
}
export async function repairLayer(job:PosterJob,layerId:string,mask:string,onProgress:(m:string)=>void,method:PosterRepairConfig['method']='telea'){
 if(!current(job))throw Error('输入已修改，请重新打开海报');
 if(tasks.has(job.id))throw Error('海报任务正在运行');
 const layer=job.layers.find(l=>l.id===layerId);if(!layer)throw Error('图层不存在');
 const config=job.layerRepairConfigs?.[layerId]??job.repairConfig;
 const inputSrc=repairInputSrc(job,layerId,config??{method,prompt:'',resolution:'original',quality:'auto'});
 const repairSeed=Math.floor(Math.random()*2147483647);
 const controller=new AbortController(),attempt=uid(8);tasks.set(job.id,controller);const owned=register(job,controller,'海报局部修补'),report=onProgress;onProgress=m=>{owned.progress(m);report(m);};onProgress('局部修补中，遮罩外保持原图…');
 try {
  let result:{src:string;method:string;model?:string;diagnostic?:ImageResultDiagnostic};
  if(method==='model'||method==='qwen21'){
   if(!config)throw Error('请先配置局部修补模型');
   const [{resolveModelCard,providersOfRole},{generateImage},{modelRepair}]=await Promise.all([import('../stores/settingsStore'),import('../imageGeneration'),import('./modelRepair')]);
   if(method==='model'&&config.modelId){const {pid,model}=splitModelKey(config.modelId),provider=providersOfRole('image').find(p=>p.id===pid);if(!provider||(model&&!provider.models.image?.models.includes(model)))throw Error('所选修补模型已不可用，请重新选择；未改用默认模型');}
   const card=method==='qwen21'?posterQwenCard:resolveModelCard('image',config.modelId);
   let regionDiagnostic:ImageResultDiagnostic|undefined;
   const generate:typeof generateImage=method==='qwen21'?async(_card,req)=>{
    if((config.operation==='replace'||config.operation==='regenerate')&&config.resolution==='original'&&layer.role!=='background'&&!layer.effect){
     const region=await qwenForegroundRegion(req.refImages![0],layer,config.prompt,fontRenderer([]),async request=>{
      const raw=await runPosterQwen(useSettings.getState().settings.comfy.host,{...request,seed:repairSeed},controller.signal,onProgress);
      await asset(job,raw,`repair-roi:${layerId}:${job.inputRevision}:${attempt}`,`${layer.name} 局部模型原始候选`);return raw;
     },config.operation==='regenerate');regionDiagnostic=region.diagnostic;return [region.src];
    }
    const original=await loadPosterImage(inputSrc);const dimensions=req.size&&/^\d+x\d+$/.test(req.size)?req.size.split('x').map(Number):[original.width,original.height];
    req.onRequestSpec?.({requestedSize:`${Math.round(dimensions[0]/32)*32}x${Math.round(dimensions[1]/32)*32}`,requestedResolution:req.resolution});
    return [await runPosterQwen(useSettings.getState().settings.comfy.host,{width:dimensions[0],height:dimensions[1],prompt:req.prompt,references:req.refImages??[],transparent:layer.role!=='background',seed:repairSeed},controller.signal,onProgress)];
   }:generateImage;
   result=await modelRepair(inputSrc,mask,card,config,controller.signal,onProgress,fontRenderer([]),generate,async src=>{await asset(job,src,`repair-raw:${layerId}:${job.inputRevision}:${attempt}`,`${layer.name} 模型原始候选`);},repairTarget(layer,job.layers,job.plan));
   if(regionDiagnostic)result.diagnostic=regionDiagnostic;
  }else result=await repairPoster(inputSrc,mask,controller.signal,method);
  const saved=await asset(job,result.src,`repair:${layerId}:${job.inputRevision}:${attempt}`,`${layer.name} 修补候选`);
  const savedMask=await asset(job,mask,`mask:${layerId}:${job.inputRevision}:${attempt}`,'修补蒙版');
  if(!current(job))throw Error('图层已修改，修补仅保留为资产候选');
  controller.signal.throwIfAborted();
  return editPoster(job,recordRepairCandidate(job,layerId,{src:saved.src,maskSrc:savedMask.src,method:result.method,inputSrc,model:result.model,diagnostic:result.diagnostic,config:config?{...config}:undefined}));
 }catch(error){owned.finish({error:String(error)});throw error;}finally{owned.finish();tasks.delete(job.id);}
}
export async function importPosterLayer(job:PosterJob,layerId:string,src:string,allowResolutionChange=false){
 if(!current(job))throw Error('输入已修改，请重新打开海报');
 const layer=job.layers.find(l=>l.id===layerId);if(!layer)throw Error('请选择一个图层');
 const [original,replacement]=await Promise.all([loadPosterImage(layer.src),loadPosterImage(src)]);
 if(allowResolutionChange?Math.abs((original.width/original.height)/(replacement.width/replacement.height)-1)>.015:original.width!==replacement.width||original.height!==replacement.height)throw Error(`替换图应保持原画幅与原位；当前图层为 ${original.width}×${original.height}`);
 const saved=await asset(job,src,`manual:${layerId}:${job.inputRevision}`,'人工修补候选');
 if(!current(job))throw Error('图层已修改，人工修补仅保留为资产候选');
 return editPoster(job,recordRepairCandidate(job,layerId,{src:saved.src,maskSrc:'',method:'manual',inputSrc:layer.src}));
}
export function adoptPoster(job:PosterJob){
 if(!['review_result','completed'].includes(job.stage)||!job.previewSrc)throw Error('请先更新并检查合成预览');
 assertPosterExportReady(job);
 const s=useBoard.getState(),source=locate(job);if(!source)throw Error('原图节点已删除');
 if(nodeMainImage(source)!==job.sourceSrc)throw Error('原图已更换，请新建重建任务');
 const gid=`${job.id}_group`,layers=[...job.layers].sort((a,b)=>a.zIndex-b.zIndex),adopted={...job,layers:layers.map(l=>({...l,adopted:true}))};
 const position=s.nodes.find(n=>n.id===gid)?.position??{x:source.position.x+420,y:source.position.y};
 const nodes:AppNode[]=[{id:gid,type:'group',position,style:{width:800,height:140+Math.ceil(layers.length/3)*300},selected:true,data:{status:'done',name:'可编辑海报',layerGroup:true,posterJob:adopted,posterLayerOrder:layers.map(l=>`${gid}_${l.id}`),layerCanvasSize:job.outputSize}}];
 const links=productLinkNumbers(layers);
 layers.forEach((l,i)=>nodes.push({id:`${gid}_${l.id}`,type:'image',parentId:gid,position:{x:20+(i%3)*260,y:70+Math.floor(i/3)*300},data:{status:'done',ignored:!l.visible,name:l.name,src:l.src,posterLayerId:l.id,posterProductId:links.has(l.id)?(l.productId??l.id):undefined,posterText:l.textId?job.texts.find(t=>t.id===l.textId):undefined,elemMeta:{role:l.role==='background'?'decoration':l.role,text:l.textId?job.texts.find(t=>t.id===l.textId)?.confirmedText:undefined,box:l.box}}}));
 s.applyPosterNodes(job.boardId,gid,nodes);return gid;
}
export async function exportPoster(job:PosterJob,dpi:number,fonts:PosterFont[]){
 const signal=taskSignal(`poster-panel:${job.sourceNodeId}`),guard=()=>{signal?.throwIfAborted();assertPosterExportReady(job);};guard();
 const bytes=await buildPosterPsd(job,job.previewSrc??'',dpi,fontRenderer(fonts));
 const {save}=await import('@tauri-apps/plugin-dialog'),{writeFile}=await import('@tauri-apps/plugin-fs');
 guard();const path=await save({defaultPath:'MOMO可编辑海报.psd',filters:[{name:'Photoshop',extensions:['psd']}]});if(!path)return;
 guard();await writeFile(path,bytes);
 guard();if(job.previewSrc)await writeFile(path+'.png',(await fetchBytes(job.previewSrc)).bytes);
 const report={version:1,sourceHash:job.sourceHash,modelRevision:job.modelRevision,workflowFingerprint:job.workflowFingerprint,planSkillFingerprint:job.planSkillFingerprint,layers:job.layers.map(({src,...layer})=>layer),texts:job.texts,width:job.outputSize.width,height:job.outputSize.height,inference:job.inferenceSize,dpi,textLayers:job.texts.filter(t=>t.mode==='editable').map(t=>({text:t.confirmedText,font:t.fontPostScriptName})),issues:job.issues,notice:'Photoshop 首次打开可能提示更新文字；点击更新后可编辑，另提供原生 Photoshop 脚本交付包。'};
 guard();await writeFile(path+'.json',new TextEncoder().encode(JSON.stringify(report,null,2)));
 if(current(job))savePosterDraft({...job,revision:job.revision+1,stage:'completed',completedStages:{...job.completedStages,exporting:{fingerprint:stageFingerprint(job,'exporting'),assetIds:[]}}});
 return path;
}

export async function exportPosterPdf(job:PosterJob,dpi:number,fonts:PosterFont[]){
 const signal=taskSignal(`poster-panel:${job.sourceNodeId}`),guard=()=>{signal?.throwIfAborted();assertPosterExportReady(job);};guard();
 const {buildPosterPdf}=await import('./pdf');
 const bytes=await buildPosterPdf(job,dpi,fontRenderer(fonts));
 const {save}=await import('@tauri-apps/plugin-dialog'),{writeFile}=await import('@tauri-apps/plugin-fs');
 const path=await save({defaultPath:'MOMO海报.pdf',filters:[{name:'PDF',extensions:['pdf']}]});if(!path)return;
 guard();await writeFile(path,bytes);return path;
}

export function assertPosterExportReady(job:PosterJob){
 if(!current(job))throw Error('预览已经过期，请重新排字');
 if(!['review_result','completed'].includes(job.stage))throw Error('请先更新预览后导出');
 if(job.issues.some(i=>i.severity==='error'&&!i.resolved))throw Error('仍有未处理的图层或文字问题，请重新检查并更新预览');
 const separation=isolationIssues(job,true);if(separation.length)throw Error(separation.map(i=>i.message).join('；'));
}

export async function splitPosterElement(job:PosterJob,layerId:string,selection:string){
 if(!current(job)||tasks.has(job.id))throw Error('请等待当前任务结束再分离元素');
 const layer=job.layers.find(l=>l.id===layerId);if(!layer||layer.textId)throw Error('请选择实际图像层');
 const pixels=await splitSelectedPixels(layer.src,selection,fontRenderer([])),id=`element-${uid(10)}`;
 const remaining=await asset(job,pixels.remaining,`split:${id}:base`,`${layer.name} 分离后`),element=await asset(job,pixels.element,`split:${id}:element`,'新辅助元素');
 if(!current(job))throw Error('原层已修改，分离结果仅保留为资产候选');
 const layers=job.layers.map(l=>l.id===layerId?{...l,src:remaining.src,isolationReviewed:undefined}:l);
 layers.push({...layer,id,name:'新辅助元素（请命名）',role:'decoration',src:element.src,zIndex:Math.max(...layers.map(l=>l.zIndex))+1,sourceTextId:undefined,textId:undefined,isolationReviewed:undefined,adopted:false});
 return editPoster(job,{layers,separationReviewRequired:true,stage:'repairing',previewSrc:undefined,repairCandidates:{...job.repairCandidates,[layerId]:undefined} as PosterJob['repairCandidates']});
}

export async function checkPosterResidual(job:PosterJob,onProgress:(m:string)=>void){
 if(!current(job)||tasks.has(job.id))throw Error('请等待当前任务结束再复检');
 const controller=new AbortController();tasks.set(job.id,controller);const owned=register(job,controller,'海报残字复检');
 try{
  onProgress('只识别去字后的底图，检查待重建文字区域是否仍有残字…');
  const canvas=await renderPosterComposite({...job,originalTextCleared:true,layers:posterBaseLayers({...job,originalTextCleared:true})},fontRenderer([]));
  const items=await recognizePoster(canvas.toDataURL('image/png'),controller.signal);
  controller.signal.throwIfAborted();if(!current(job))throw Error('底图已修改，复检结果已丢弃');
  const issues=residualTextIssues(job,items),next=editPoster(job,{issues:[...job.issues.filter(i=>!i.code.startsWith('residual:')), ...issues]});
  onProgress(issues.length?`发现 ${issues.length} 处残字，请修补后复检`:'未识别到待替换区域残字；仍需目视检查补底纹理');return next;
 }finally{owned.finish();tasks.delete(job.id);}
}
