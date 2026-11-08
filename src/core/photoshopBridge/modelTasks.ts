import { invoke } from '@tauri-apps/api/core';
import { useBoard } from '../stores/boardStore';
import { useAssets } from '../stores/assetStore';
import { useAgent } from '../stores/agentStore';
import { resolveModelCard, useSettings } from '../stores/settingsStore';
import { modelKey } from '../modelKeys';
import { assetUrl,assetToDataUrl,fetchBytes } from '../services/assetFiles';
import { nodeMainImage } from '../nodeImages';
import { applyWirePlan } from '../aiWire';
import { imageDims } from '../imageInfo';
import { readCanvasContext,planPlacement } from '../canvasTask/context';
import { assertPlanContext,validatePhotoshopImagePlan } from '../canvasTask/plan';
import { changeCanvasPlans,getCanvasPlan,loadCanvasPlans,useCanvasPlans } from '../canvasTask/store';
import { confirmCanvasRun,previewCanvasRun,showCanvasRunPreview,type CanvasRunPreview } from '../canvasTask/execution';
import { abortNode } from '../runControl';
import { readPhotoshopLinks } from './versionLinks';
import { createPhotoshopModelWorker,type ModelEntry } from './modelWorker';
import type { PsAssetEntry } from './protocol';
import { markConvertedSrgbPng } from './exchangePng';
import { preparePhotoshopModelRequest,validateSubjectMaskPixels,photoshopModelCapabilities,type PhotoshopModelTask } from './modelRequest';
type Request={type:PhotoshopModelTask;input:{imageAssetId:string};inputRevision:number;parameters:{prompt:string;referenceAssetId?:string};source:{width:number;height:number};momo?:{boardId:string;nodeId:string}};
type Importer=(assetId:string,boardId:string,position:{x:number;y:number})=>Promise<string>;
async function sha(bytes:Uint8Array){const b=await crypto.subtle.digest('SHA-256',bytes);return [...new Uint8Array(b)].map(n=>n.toString(16).padStart(2,'0')).join('');}
function capabilities(){try{const c=resolveModelCard('image',useAgent.getState().imageModelId);if(!c.model)return[];const p=c.protocol.startsWith('custom:')?useSettings.getState().settings.customProtocols.find(p=>p.id===c.protocol.slice(7)):undefined;return photoshopModelCapabilities(c.protocol,p?[p.submit.url??'',p.submit.body??'']:[]);}catch{return[];}}
function available(){return capabilities().length>0;}
async function prepare(entry:ModelEntry,importer:Importer){
 const req=entry.request as Request,prepared=preparePhotoshopModelRequest(req);if(!capabilities().includes(req.type))throw Error('MODEL_TASK_UNAVAILABLE');
 const assets=await invoke<PsAssetEntry[]>('photoshop_bridge_assets'),input=assets.find(a=>a.asset.assetId===req.input.imageAssetId)?.asset;if(!input)throw Error('MODEL_INPUT_MISSING');
 const boardId=req.momo?.boardId??useBoard.getState().activeId;if(useBoard.getState().activeId!==boardId)throw Error('MODEL_BOARD_CHANGED');
 const sourceNodeId=await importer(input.assetId,boardId,{x:100,y:120});if(req.momo&&req.momo.nodeId!==sourceNodeId)throw Error('MODEL_SOURCE_NODE_MISMATCH');
 const links=await readPhotoshopLinks(),link=links.find(l=>l.bridgeAssetId===input.assetId),asset=useAssets.getState().items.find(a=>a.id===link?.momoAssetId&&!a.deletedAt);if(!asset)throw Error('MODEL_INPUT_ASSET_MISSING');
 const source=useBoard.getState().nodes.find(n=>n.id===sourceNodeId),sourceSrc=nodeMainImage(source);if(!source||!sourceSrc)throw Error('MODEL_SOURCE_NODE_MISSING');
 if(await sha((await fetchBytes(sourceSrc)).bytes)!==input.sha256)throw Error('MODEL_INPUT_DIGEST_CHANGED');
 const frozenSrc=await assetToDataUrl(asset.path,asset.mime);
 if(await sha((await fetchBytes(frozenSrc)).bytes)!==input.sha256)throw Error('MODEL_INPUT_DIGEST_CHANGED');
 const live=useBoard.getState();if(live.activeId!==boardId||nodeMainImage(live.nodes.find(n=>n.id===sourceNodeId))!==sourceSrc)throw Error('MODEL_SOURCE_CHANGED');
 // 固定等字节 data URL，不改像素；后续服务读取不能被同路径文件的迟到改写偷换。
 if(sourceSrc!==frozenSrc)live.updateData(sourceNodeId,{src:frozenSrc});
 let referenceNodeId:string|undefined,referenceSha256:string|undefined;
 if(prepared.referenceAssetId){
  const reference=assets.find(a=>a.asset.assetId===prepared.referenceAssetId)?.asset;if(!reference||reference.assetId===input.assetId)throw Error('MODEL_REFERENCE_INVALID');
  referenceNodeId=await importer(reference.assetId,boardId,{x:100,y:500});
  const referenceLinks=await readPhotoshopLinks(),referenceLink=referenceLinks.find(l=>l.bridgeAssetId===reference.assetId),referenceAsset=useAssets.getState().items.find(a=>a.id===referenceLink?.momoAssetId&&!a.deletedAt);
  if(!referenceAsset)throw Error('MODEL_REFERENCE_MISSING');
  const referenceSrc=await assetToDataUrl(referenceAsset.path,referenceAsset.mime);if(await sha((await fetchBytes(referenceSrc)).bytes)!==reference.sha256)throw Error('MODEL_REFERENCE_DIGEST_CHANGED');
  const board=useBoard.getState(),node=board.nodes.find(n=>n.id===referenceNodeId);if(board.activeId!==boardId||!node)throw Error('MODEL_BOARD_CHANGED');
  board.updateData(referenceNodeId,{src:referenceSrc});referenceSha256=reference.sha256;
 }
 await loadCanvasPlans();const taskId=`ps_${entry.job.jobId}`;let record=useCanvasPlans.getState().records.find(r=>r.taskId===taskId);
 if(record){if(record.origin?.jobId!==entry.job.jobId||record.origin.inputSha256!==input.sha256||record.origin.inputRevision!==req.inputRevision||(record.origin.taskType??'image-edit')!==req.type||record.origin.referenceAssetId!==prepared.referenceAssetId||record.origin.referenceSha256!==referenceSha256||record.status!=='applied')throw Error('MODEL_PLAN_RESTORE_REQUIRED');}
 else{
  const board=useBoard.getState(),context=readCanvasContext(boardId,[sourceNodeId,...(referenceNodeId?[referenceNodeId]:[])]),card=resolveModelCard('image',useAgent.getState().imageModelId);
  const plan=validatePhotoshopImagePlan({summary:'Photoshop '+req.type+' 单项任务',nodes:[{ref:'prompt',kind:'prompt',note:'冻结专用输出要求',data:{text:prepared.prompt}},{ref:'output',kind:'imageGen',note:'Photoshop 模型候选',data:{prompt:'',count:1}}],edges:[{from:'source',to:'output',port:'image'},...(referenceNodeId?[{from:'reference',to:'output',port:'image'}]:[]),{from:'prompt',to:'output',port:'text'}],branches:[{id:'edit',title:'单项原图任务',promptRef:'prompt',outputRef:'output'}]},!!referenceNodeId);
  record={schemaVersion:1,taskId,boardId,goal:req.parameters.prompt,planRevision:1,status:'applying',createdAt:Date.now(),updatedAt:Date.now(),plan,snapshot:context.snapshot,sourceNodeId,model:{key:modelKey(card.id,card.model),name:`${card.name} · ${card.model}`,protocol:card.protocol},aspect:'auto',resolution:'原尺寸',nodeIds:{prompt:`${taskId}_prompt`,output:`${taskId}_output`,...(referenceNodeId?{reference:referenceNodeId}:{})},origin:{kind:'photoshop-image-edit',jobId:entry.job.jobId,inputAssetId:input.assetId,inputSha256:input.sha256,inputRevision:req.inputRevision,taskType:req.type,...(prepared.referenceAssetId?{referenceAssetId:prepared.referenceAssetId,referenceSha256}:{})}};
  const frozen=record;
  assertPlanContext(frozen.snapshot,board.activeId,board.nodes,board.edges);
  await changeCanvasPlans(rs=>{const current=useBoard.getState();assertPlanContext(frozen.snapshot,current.activeId,current.nodes,current.edges);if(rs.some(r=>r.taskId===taskId))throw Error('MODEL_PLAN_CONFLICT');return [...rs,frozen];});
  const current=useBoard.getState();assertPlanContext(frozen.snapshot,current.activeId,current.nodes,current.edges);
  applyWirePlan({...plan,nodes:plan.nodes.map(n=>({...n,data:n.kind==='imageGen'?{...n.data,modelId:frozen.model.key,imageOperation:'edit',newConversation:true,size:'auto',aspect:'auto',parallel:1}:n.data}))},planPlacement(current.nodes,sourceNodeId),{boardId,existingRefs:{source:sourceNodeId,...(referenceNodeId?{reference:referenceNodeId}:{})},nodeIds:frozen.nodeIds});
  await changeCanvasPlans(rs=>rs.map(r=>r.taskId===taskId?{...r,status:'applied',updatedAt:Date.now()}:r));record=getCanvasPlan(taskId);
 }
 const outputNodeId=record.nodeIds.output,output=useBoard.getState().nodes.find(n=>n.id===outputNodeId),prompt=useBoard.getState().nodes.find(n=>n.id===record.nodeIds.prompt);
 if(output?.data.modelId!==record.model.key||output.data.imageOperation!=='edit'||output.data.newConversation!==true||prompt?.data.text!==prepared.prompt||referenceNodeId&&record.nodeIds.reference!==referenceNodeId)throw Error('MODEL_FROZEN_PARAMETERS_CHANGED');
 const preview=await previewCanvasRun(taskId);if(preview.steps.length!==1||preview.steps[0].nodeId!==outputNodeId)throw Error('MODEL_REVIEW_REQUIRES_ONE_STEP');
 showCanvasRunPreview(taskId,preview);const step=preview.steps[0];
 const execution={executionKind:prepared.executionKind,canvas:{taskId,boardId,sourceNodeId,outputNodeId},review:{reviewId:`review_${crypto.randomUUID().replace(/-/g,'')}`,inputRevision:req.inputRevision,inputSha256:input.sha256,planRevision:preview.revision,model:step.model,modelKey:record.model.key,billing:step.subscription?'subscription':step.cost===undefined?'unknown':'estimated',currency:'CNY',...(referenceSha256?{referenceAssetSha256:referenceSha256}:{}),...(step.cost===undefined?{}:{estimatedCost:step.cost})}};
 return {execution,preview};
}
/** 明确色彩转换/PNG编码，不改变模型输出尺寸；原模型文件由现有资产库保留。 */
async function exchangePng(path:string,request:Request){
 const raw=await fetchBytes(assetUrl(path)),image=await createImageBitmap(new Blob([raw.bytes],{type:raw.mime}),{colorSpaceConversion:'default'});
 try{const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const ctx=canvas.getContext('2d',{alpha:true,colorSpace:'srgb'});if(!ctx)throw Error('MODEL_OUTPUT_CANVAS_UNAVAILABLE');ctx.drawImage(image,0,0);if(request.type==='subject-mask')validateSubjectMaskPixels({pixels:ctx.getImageData(0,0,image.width,image.height).data,width:image.width,height:image.height},request.source.width,request.source.height);else if(request.type!=='image-edit'&&(image.width!==request.source.width||image.height!==request.source.height))throw Error('MODEL_OUTPUT_DIMENSIONS_INVALID');const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('MODEL_OUTPUT_ENCODE')),'image/png'));return markConvertedSrgbPng(new Uint8Array(await blob.arrayBuffer()));}finally{image.close();}
}
let timer:ReturnType<typeof setInterval>|undefined;let worker:ReturnType<typeof createPhotoshopModelWorker<CanvasRunPreview>>|undefined;
export function startPhotoshopModelWorker(importer:Importer){
 if(worker)return;worker=createPhotoshopModelWorker<CanvasRunPreview>({entries:()=>invoke<ModelEntry[]>('photoshop_bridge_model_jobs'),ready:(ready,capabilities)=>invoke('photoshop_bridge_worker',{ready,capabilities}),available,capabilities,prepare:entry=>prepare(entry,importer),update:(jobId,update)=>invoke('photoshop_bridge_model_update',{jobId,update}),abort:output=>{abortNode(output);},
  run:async(entry,preview,beforeSubmit)=>{try{showCanvasRunPreview(preview.taskId,undefined);await confirmCanvasRun(preview,{beforeSubmit});}catch{/* 只读既有持久终态；不重发、不冒领节点旧结果。 */}
   const record=getCanvasPlan(preview.taskId),attempt=[...(record.execution?.attempts??[])].reverse().find(a=>a.nodeId===preview.steps[0].nodeId);
   if(!attempt||attempt.signature!==preview.steps[0].signature)return {status:'blocked'};
   if(attempt.status!=='done')return {status:attempt.status==='submitted'?'unknown':attempt.status};
   if(attempt.assetIds.length!==1) return {status:'unknown'};
   const asset=useAssets.getState().items.find(a=>a.id===attempt.assetIds[0]&&!a.deletedAt);if(!asset||!(await imageDims(assetUrl(asset.path))))return {status:'unknown'};
   return {status:'done',bytes:await exchangePng(asset.path,entry.request as Request)};
  },publish:(jobId,bytes)=>invoke('photoshop_bridge_model_publish',{jobId,bytes:[...bytes]})});
 const tick=()=>{void worker?.tick().catch(()=>{});};tick();timer=setInterval(tick,1000);
}
export async function stopPhotoshopModelWorker(){if(timer)clearInterval(timer);timer=undefined;const previous=worker;worker=undefined;await previous?.close();await invoke('photoshop_bridge_worker',{ready:false});}
// dev热更新也要撤掉旧轮询/停止自有任务，不能留下多代worker竞争同一冻结输入。
if(import.meta.hot)import.meta.hot.dispose(()=>{void stopPhotoshopModelWorker();});
