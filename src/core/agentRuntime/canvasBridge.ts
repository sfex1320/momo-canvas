import {useBoard,NODE_INPUTS} from '../stores/boardStore';
import {readCanvasContext} from '../canvasTask/context';
import {AGENT_FIELDS} from './plan';
import {loadAgentRuns,useAgentRuns,getAgentRun} from './store';
import {createAgentCanvasTextCommands,AGENT_CANVAS_TEXT_UPDATE_SCHEMA} from './canvasCommands';
import {createAgentCanvasSeedCommands,AGENT_CANVAS_SEED_UPDATE_SCHEMA} from './canvasSeedCommands';
import {createAgentCanvasComfyParameterCommands,AGENT_CANVAS_COMFY_PARAMETER_UPDATE_SCHEMA} from './canvasComfyParameterCommands';
import {createAgentCanvasVideoDurationCommands,AGENT_CANVAS_VIDEO_DURATION_UPDATE_SCHEMA} from './canvasVideoDurationCommands';
import {createAgentCanvasVideoAspectCommands,AGENT_CANVAS_VIDEO_ASPECT_UPDATE_SCHEMA} from './canvasVideoAspectCommands';
import {createAgentCanvasVideoAudioCommands,AGENT_CANVAS_VIDEO_AUDIO_UPDATE_SCHEMA} from './canvasVideoAudioCommands';
import {createAgentCanvasImageSizeCommands,AGENT_CANVAS_IMAGE_SIZE_UPDATE_SCHEMA,AGENT_CANVAS_IMAGE_COUNT_UPDATE_SCHEMA} from './canvasImageSizeCommands';
import {createAgentCanvasRunCommands,AGENT_CANVAS_RUN_COMMAND_SCHEMA} from './canvasRunCommands';
import {createAgentCanvasMediaCommands,AGENT_CANVAS_MEDIA_COMMAND_SCHEMA} from './canvasMediaCommands';
import type {AgentIncrementalPlan} from './incrementalPlan';
import {agentFingerprint,agentModelsSignature} from './models';
import {subscribeAgentRunEvents} from './events';
import {createAgentCanvasEventSubscription} from './canvasEvents';
import {agentRunToAguiSnapshot} from './aguiAdapter';
import {agentLongTaskRecords} from './longTaskRecords';
import type {AgentTaskKind,AppNode,AssetItem} from '../types';
import {semanticSignature} from '../canvasTask/plan';
import {useAssets,confirmCollectedAssetPersisted,type CollectInput,type AssetCollectGuard} from '../stores/assetStore';
import {uid} from '../utils';

// BEGIN_STATIC_ASSET_REGISTRATION
export const AGENT_CANVAS_ASSET_REGISTRATION_SCHEMA={type:'object',additionalProperties:false,required:['schemaVersion','operation','requestId','boardId','nodeId','inputRevision','sourceSignature'],properties:{schemaVersion:{const:1},operation:{const:'registerAsset'},requestId:{type:'string',minLength:1,maxLength:128},boardId:{type:'string',minLength:1,maxLength:128},nodeId:{type:'string',minLength:1,maxLength:256},inputRevision:{type:'integer',minimum:0},sourceSignature:{type:'string',minLength:1,maxLength:256}}} as const;
type AssetRegistrationRequest={schemaVersion:1;operation:'registerAsset';requestId:string;boardId:string;nodeId:string;inputRevision:number;sourceSignature:string};
/** 仅登记用户明确点击的原静态图片；复用原图库，不创建生成记录或新执行权限。 */
export function createAgentCanvasAssetCommands(p:{getBoard:()=>{loaded?:boolean;activeId:string;nodes:AppNode[];edges:{source:string;target:string}[]};getAssets:()=>{loaded:boolean;items:AssetItem[];trash?:AssetItem[]};collect:(input:CollectInput,guard:AssetCollectGuard)=>Promise<AssetItem|null>;confirmPersisted?:(item:AssetItem,guard:AssetCollectGuard)=>Promise<void>}){
 const requests=new Map<string,{payload:string;failed:boolean;promise:Promise<AssetItem>}>();
 function validate(value:unknown):AssetRegistrationRequest{
  if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw Error('图库登记命令须为普通结构对象');const v=value as Record<string,unknown>;
  if(Object.keys(v).some(k=>!Object.prototype.hasOwnProperty.call(AGENT_CANVAS_ASSET_REGISTRATION_SCHEMA.properties,k))||v.schemaVersion!==1||v.operation!=='registerAsset'||!Number.isSafeInteger(v.inputRevision)||Number(v.inputRevision)<0)throw Error('图库登记命令字段或输入版本无效');
  for(const k of ['requestId','boardId','nodeId']){const s=v[k];if(typeof s!=='string'||!(/^[A-Za-z0-9_-]+$/u.test(s))||s.length>(k==='nodeId'?256:128)||['__proto__','prototype','constructor'].includes(s))throw Error('图库登记请求或节点标识无效');}
  if(typeof v.sourceSignature!=='string'||!v.sourceSignature||v.sourceSignature.length>256||/[\u0000-\u001f]/u.test(v.sourceSignature))throw Error('图库登记来源快照无效');return structuredClone(v) as AssetRegistrationRequest;
 }
 function current(q:AssetRegistrationRequest){const b=p.getBoard(),n=b.nodes.find(n=>n.id===q.nodeId);if(b.loaded===false||b.activeId!==q.boardId||!n||n.type!=='image'||n.data.status==='running'||typeof n.data.src!=='string'||!n.data.src.trim()||(n.data.rev??0)!==q.inputRevision||semanticSignature(n,b.edges)!==q.sourceSignature)throw Error('原图片、输入版本或当前画布已变化，请重新点击保存');return n;}
 return {
  prepare(nodeId:string,requestId:string):AssetRegistrationRequest{const b=p.getBoard(),n=b.nodes.find(n=>n.id===nodeId);if(!n)throw Error('原图片节点不存在');const q=validate({schemaVersion:1,operation:'registerAsset',requestId,boardId:b.activeId,nodeId,inputRevision:n.data.rev??0,sourceSignature:semanticSignature(n,b.edges)});current(q);return q;},
  async apply(value:unknown,signal?:AbortSignal):Promise<AssetItem>{const q=validate(value),payload=JSON.stringify([q.schemaVersion,q.operation,q.boardId,q.nodeId,q.inputRevision,q.sourceSignature]),prior=requests.get(q.requestId);
   if(prior){if(prior.payload!==payload)throw Error('同一requestId不能登记不同的图片请求');if(prior.failed)throw Error('此登记请求已失败或取消，请重新点击产生新请求');signal?.throwIfAborted();current(q);const item=await prior.promise;signal?.throwIfAborted();current(q);if(!p.getAssets().items.some(a=>a.id===item.id&&a.path===item.path&&a.nodeId===q.nodeId&&a.boardId===q.boardId&&!a.deletedAt))throw Error('原登记资产已变化，请重新核对');if(!p.confirmPersisted)throw Error('重复登记缺真实落盘确认端口');await p.confirmPersisted(item,{assetId:item.id,assertCurrent:()=>{signal?.throwIfAborted();current(q);}});signal?.throwIfAborted();current(q);return structuredClone(item);}
   const entry={payload,failed:false,promise:undefined as unknown as Promise<AssetItem>};
   entry.promise=(async()=>{try{let src:string|undefined;const check=()=>{signal?.throwIfAborted();const n=current(q);if(!p.getAssets().loaded||src!==undefined&&n.data.src!==src)throw Error('原图库未就绪或图片来源已变化');return n;};const n=check();src=n.data.src as string;
    // 稳定键写原AssetItem.id，不新建收录账本；这里的摘要是请求键，不是文件SHA证明。
    const digest=async(text:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))).map(n=>n.toString(16).padStart(2,'0')).join('').slice(0,32);
    const prefix='canvasreg_'+await digest(q.requestId)+'_';check();const assetId=prefix+await digest(payload+'\n'+src);check();
    const assets=p.getAssets(),existing=[...assets.items,...(assets.trash??[])].find(a=>a.id.startsWith(prefix));if(existing){if(existing.id!==assetId||existing.kind!=='image'||existing.boardId!==q.boardId||existing.nodeId!==q.nodeId)throw Error('同一requestId已有不同的图片请求');if(existing.deletedAt||(assets.trash??[]).some(a=>a.id===existing.id))throw Error('原登记资产已移入回收站，旧请求不会重新收录');if(!existing.path)throw Error('原登记资产已变化，请重新核对');if(!p.confirmPersisted)throw Error('重复登记缺真实落盘确认端口');await p.confirmPersisted(existing,{assetId,assertCurrent:()=>{check();}});check();return structuredClone(existing);}
    const item=await p.collect({src,kind:'image',name:String(n.data.name??''),boardId:q.boardId,nodeId:q.nodeId},{assetId,assertCurrent:()=>{check();}});check();if(!item||item.kind!=='image'||item.boardId!==q.boardId||item.nodeId!==q.nodeId||!item.path)throw Error('原图片图库保存未完成');return structuredClone(item);
   }catch(e){entry.failed=true;throw e;}})();requests.set(q.requestId,entry);return structuredClone(await entry.promise);
  }
 };
}
// END_STATIC_ASSET_REGISTRATION
const assetCommands=createAgentCanvasAssetCommands({getBoard:()=>useBoard.getState(),getAssets:()=>useAssets.getState(),collect:(input,guard)=>useAssets.getState().collect(input,guard),confirmPersisted:confirmCollectedAssetPersisted});
export const prepareAgentCanvasAssetRegistration=(nodeId:string)=>assetCommands.prepare(nodeId,uid());
export const registerAgentCanvasAsset=assetCommands.apply;

const textCommands=createAgentCanvasTextCommands({getRun:getAgentRun,getBoard:()=>useBoard.getState(),
 previewOriginal:async(...args)=>(await import('./runtime')).previewAgentStaticText(...args),
 applyOriginal:async(record,signal)=>{signal?.throwIfAborted();const runtime=await import('./runtime');signal?.throwIfAborted();return runtime.applyAgentStaticText(record,signal);}});
/** 内部工具/原UI共用受控命令；外部MCP不开放自行批准。 */
export const previewAgentCanvasTextUpdate=textCommands.preview;
export const applyAgentCanvasTextUpdate=textCommands.apply;
const seedCommands=createAgentCanvasSeedCommands({getRun:getAgentRun,previewOriginal:async(...args)=>(await import('./runtime')).previewAgentSeedUpdate(...args),applyOriginal:async(record,signal)=>{signal?.throwIfAborted();const runtime=await import('./runtime');signal?.throwIfAborted();return runtime.applyAgentSeedUpdate(record,signal);}});
export const previewAgentCanvasSeedUpdate=seedCommands.preview;
export const applyAgentCanvasSeedUpdate=seedCommands.apply;
const comfyParameterCommands=createAgentCanvasComfyParameterCommands({getRun:getAgentRun,previewOriginal:async(...args)=>(await import('./runtime')).previewAgentComfyParameterUpdate(...args),applyOriginal:async(record,signal)=>{signal?.throwIfAborted();const runtime=await import('./runtime');signal?.throwIfAborted();return runtime.applyAgentComfyParameterUpdate(record,signal);}});
export const previewAgentCanvasComfyParameterUpdate=comfyParameterCommands.preview;
export const applyAgentCanvasComfyParameterUpdate=comfyParameterCommands.apply;
const imageSizeCommands=createAgentCanvasImageSizeCommands({getRun:getAgentRun,previewOriginal:async(...args)=>(await import('./runtime')).previewAgentImageSizeUpdate(...args),previewCountOriginal:async(...args)=>(await import('./runtime')).previewAgentImageCountUpdate(...args),applyOriginal:async(record,signal)=>{signal?.throwIfAborted();const runtime=await import('./runtime');signal?.throwIfAborted();return record.parameter==='count'?runtime.applyAgentImageCountUpdate(record,signal):runtime.applyAgentImageSizeUpdate(record,signal);}});
export const previewAgentCanvasImageSizeUpdate=imageSizeCommands.preview;
export const applyAgentCanvasImageSizeUpdate=imageSizeCommands.apply;
export const previewAgentCanvasImageCountUpdate=imageSizeCommands.previewCount;
export const applyAgentCanvasImageCountUpdate=imageSizeCommands.applyCount;
const videoDurationCommands=createAgentCanvasVideoDurationCommands({getRun:getAgentRun,previewOriginal:async(...args)=>(await import('./runtime')).previewAgentVideoDurationUpdate(...args),applyOriginal:async(record,signal)=>{signal?.throwIfAborted();const runtime=await import('./runtime');signal?.throwIfAborted();return runtime.applyAgentVideoDurationUpdate(record,signal);}});
export const previewAgentCanvasVideoDurationUpdate=videoDurationCommands.preview;
export const applyAgentCanvasVideoDurationUpdate=videoDurationCommands.apply;
const videoAspectCommands=createAgentCanvasVideoAspectCommands({getRun:getAgentRun,previewOriginal:async(...args)=>(await import('./runtime')).previewAgentVideoAspectUpdate(...args),applyOriginal:async(record,signal)=>{signal?.throwIfAborted();const runtime=await import('./runtime');signal?.throwIfAborted();return runtime.applyAgentVideoAspectUpdate(record,signal);}});
export const previewAgentCanvasVideoAspectUpdate=videoAspectCommands.preview;
export const applyAgentCanvasVideoAspectUpdate=videoAspectCommands.apply;
const videoAudioCommands=createAgentCanvasVideoAudioCommands({getRun:getAgentRun,previewOriginal:async(...args)=>(await import('./runtime')).previewAgentVideoAudioUpdate(...args),applyOriginal:async(record,signal)=>{signal?.throwIfAborted();const runtime=await import('./runtime');signal?.throwIfAborted();return runtime.applyAgentVideoAudioUpdate(record,signal);}});
export const previewAgentCanvasVideoAudioUpdate=videoAudioCommands.preview;
export const applyAgentCanvasVideoAudioUpdate=videoAudioCommands.apply;
let originalIncremental:typeof import('./incrementalPreview')|undefined;
const mediaCommands=createAgentCanvasMediaCommands({getRun:getAgentRun,getBoard:()=>useBoard.getState(),
 previewInput:async(...args)=>{originalIncremental=await import('./incrementalPreview');return originalIncremental.previewAgentAssetReplacementImpact(...args)},previewOutput:async(...args)=>{originalIncremental=await import('./incrementalPreview');return originalIncremental.previewAgentOutputReplacementImpact(...args)},
 isOriginalCurrent:plan=>!!originalIncremental&&(plan.intent.kind==='asset-replacement'?originalIncremental.agentAssetReplacementImpactCurrent(plan):originalIncremental.agentOutputReplacementImpactCurrent(plan)),
 applyInput:async(plan,signal,beforeApply)=>{signal?.throwIfAborted();const runtime=await import('./runtime');signal?.throwIfAborted();beforeApply?.();signal?.throwIfAborted();return runtime.applyAgentAssetReplacementPlan(plan,signal);},applyOutput:async(plan,signal,beforeApply)=>{signal?.throwIfAborted();const runtime=await import('./runtime');signal?.throwIfAborted();beforeApply?.();signal?.throwIfAborted();return runtime.applyAgentOutputReplacementPlan(plan,signal);}});
export const applyAgentCanvasMediaCommand=mediaCommands.apply;
export async function previewAgentCanvasMediaCommand(value:unknown,signal:AbortSignal){await loadAgentRuns();return mediaCommands.preview(value,signal);}
function mediaTarget(runId:string,baseRevision:number,taskId:string){const r=getAgentRun(runId),t=r.tasks.find(t=>t.id===taskId);if(!t||r.revision!==baseRevision)throw Error('原任务已更新，请重新查看当前节点');return{schemaVersion:1 as const,runId,boardId:r.boardId,nodeId:t.nodeId,baseRevision};}
export const previewAgentCanvasInputConnection=(runId:string,baseRevision:number,request:{taskId:string;oldNodeId:string;newNodeId:string;reason:string},signal:AbortSignal)=>previewAgentCanvasMediaCommand({...mediaTarget(runId,baseRevision,request.taskId),operation:'replaceInputConnection',oldNodeId:request.oldNodeId,newNodeId:request.newNodeId,reason:request.reason.trim()},signal);
export const previewAgentCanvasOutputReplacement=(runId:string,baseRevision:number,request:{taskId:string;oldAssetId:string;newAssetId:string;reason:string;operation?:'complete-manual'},signal:AbortSignal)=>previewAgentCanvasMediaCommand({...mediaTarget(runId,baseRevision,request.taskId),operation:'adoptOutputAsset',...(request.operation?{outputOperation:request.operation}:{}),oldAssetId:request.oldAssetId,newAssetId:request.newAssetId,reason:request.reason.trim()},signal);
export const applyAgentCanvasInputConnection=(plan:AgentIncrementalPlan,signal?:AbortSignal,beforeApply?:()=>void)=>{if(plan.intent.kind!=='asset-replacement')throw Error('不是原输入连接预览');return mediaCommands.apply(plan,signal,beforeApply);};
export const applyAgentCanvasOutputReplacement=(plan:AgentIncrementalPlan,signal?:AbortSignal,beforeApply?:()=>void)=>{if(plan.intent.kind!=='output-replacement')throw Error('不是原中间产物预览');return mediaCommands.apply(plan,signal,beforeApply);};
export const subscribeAgentCanvasEvents=createAgentCanvasEventSubscription({getRun:getAgentRun,getBoard:()=>useBoard.getState(),subscribeBoard:listener=>useBoard.subscribe(listener),subscribeOriginal:subscribeAgentRunEvents});
let originalRuntime:typeof import('./runtime')|undefined;
const runCommands=createAgentCanvasRunCommands({getRun:getAgentRun,getBoard:()=>useBoard.getState(),fingerprint:agentFingerprint,modelSignature:agentModelsSignature,
 beforeOriginal:async()=>{originalRuntime=await import('./runtime')},
 materializeOriginal:(id,check,onOwnMutation)=>{if(!originalRuntime)throw Error('原执行器未加载');return originalRuntime.materializeAgentRun(id,undefined,check,onOwnMutation)},executeOriginal:(id,taskId,check)=>{if(!originalRuntime)throw Error('原执行器未加载');return originalRuntime.startAgentRun(id,taskId,check)},reworkOriginal:(id,taskId,instruction,check,onOwnMutation,repair,variantId)=>{if(!originalRuntime)throw Error('原执行器未加载');return originalRuntime.reworkAgentTask(id,taskId,instruction,repair,check,onOwnMutation,repair?true:undefined,variantId)}});
export const prepareAgentCanvasRunCommand=runCommands.prepare;
export const applyAgentCanvasRunCommand=runCommands.apply;
/** 原UI传入其已审阅revision；读取原库后再次核对，不能把过期点击套到新计划。 */
async function applyReviewedRun(runId:string,baseRevision:number,operation:'materializePlan'|'executeNodes',taskId?:string,beforeMutation?:()=>void,onOwnMutation?:import('./canvasRunCommands').AgentCanvasMutationObserver){await loadAgentRuns();beforeMutation?.();if(getAgentRun(runId).revision!==baseRevision)throw Error('原计划已更新，请先查看当前计划');return runCommands.apply(runCommands.prepare(runId,operation,taskId),beforeMutation,onOwnMutation);}
export const materializeAgentCanvasRun=(runId:string,baseRevision:number,beforeMutation?:()=>void,onOwnMutation?:import('./canvasRunCommands').AgentCanvasMutationObserver)=>applyReviewedRun(runId,baseRevision,'materializePlan',undefined,beforeMutation,onOwnMutation);
export const executeAgentCanvasRun=(runId:string,baseRevision:number,taskId?:string,beforeMutation?:()=>void)=>applyReviewedRun(runId,baseRevision,'executeNodes',taskId,beforeMutation);
export async function reworkAgentCanvasTask(runId:string,baseRevision:number,taskId:string,instruction='',beforeMutation?:()=>void,onOwnMutation?:import('./canvasRunCommands').AgentCanvasMutationObserver,repair?:import('../types').AgentTextRepairSelector,variantId?:string){await loadAgentRuns();beforeMutation?.();if(getAgentRun(runId).revision!==baseRevision)throw Error('原计划已更新，请先查看当前计划');return runCommands.apply(runCommands.prepare(runId,'reworkTask',taskId,instruction,repair,variantId),beforeMutation,onOwnMutation);}
const projectId=(value:string)=>{if(typeof value!=='string'||!(/^[A-Za-z0-9_-]{1,128}$/u.test(value)))throw Error('原项目/检查点ID格式无效');return value;};
export async function snapshotAgentCanvasProject(runId:string){projectId(runId);await loadAgentRuns();return (await import('./runtime')).snapshotAgentProjectCheckpoint(runId);}
export async function restoreAgentCanvasProject(runId:string,checkpointId:string){projectId(runId);projectId(checkpointId);await loadAgentRuns();return (await import('./runtime')).restoreAgentProjectCheckpoint(runId,checkpointId);}
const projectSchema=(restore=false)=>({type:'object',additionalProperties:false,required:restore?['runId','checkpointId']:['runId'],properties:{runId:{type:'string',maxLength:128},...(restore?{checkpointId:{type:'string',maxLength:128}}:{})}});

/** 统一只读桥；写入/执行继续经原materialize/start和预算/事务，不授予新执行权限。 */
export function inspectAgentCanvas(selectedNodeIds:string[]){
 if(!Array.isArray(selectedNodeIds)||selectedNodeIds.length>60||selectedNodeIds.some(id=>typeof id!=='string'||!id||id.length>256)||new Set(selectedNodeIds).size!==selectedNodeIds.length)throw Error('原画布选区ID或数量无效');
 const b=useBoard.getState();if(!b.loaded)throw Error('原画布未加载');return readCanvasContext(b.activeId,[...selectedNodeIds]);
}
export function listAgentNodeCapabilities(){return Object.entries(AGENT_FIELDS).map(([kind,fields])=>({kind,fields:[...fields],inputs:{...NODE_INPUTS[kind as AgentTaskKind]}}));}
export async function readAgentBridgeState(runId?:string,offset=0){
 if(!Number.isSafeInteger(offset)||offset<0||offset>512||!runId&&offset!==0||runId!==undefined&&(typeof runId!=='string'||!runId.trim()||runId.length>128))throw Error('原任务ID或分页无效');
 const board=useBoard.getState();if(!board.loaded||!board.activeId||!board.boards[board.activeId])throw Error('原画布未加载');const boardId=board.activeId;
 await loadAgentRuns();const state=useAgentRuns.getState();if(state.error||!state.loaded)throw Error('原任务记录尚待核对，未返回旧快照');if(useBoard.getState().activeId!==boardId)throw Error('读取期间已切换画布');
 const runs=state.runs.filter(r=>r.boardId===boardId);
 if(runId===undefined)return {boardId,runs:runs.map(r=>({id:r.id,status:r.status,revision:r.revision,updatedAt:r.updatedAt})),capabilities:listAgentNodeCapabilities(),commandSchemas:{updateStaticText:AGENT_CANVAS_TEXT_UPDATE_SCHEMA,updateImageSeed:AGENT_CANVAS_SEED_UPDATE_SCHEMA,updateComfyParameter:AGENT_CANVAS_COMFY_PARAMETER_UPDATE_SCHEMA,updateImageSize:AGENT_CANVAS_IMAGE_SIZE_UPDATE_SCHEMA,updateImageCount:AGENT_CANVAS_IMAGE_COUNT_UPDATE_SCHEMA,updateVideoDuration:AGENT_CANVAS_VIDEO_DURATION_UPDATE_SCHEMA,updateVideoAspect:AGENT_CANVAS_VIDEO_ASPECT_UPDATE_SCHEMA,updateVideoAudio:AGENT_CANVAS_VIDEO_AUDIO_UPDATE_SCHEMA,mediaUpdates:AGENT_CANVAS_MEDIA_COMMAND_SCHEMA,materializeOrExecute:AGENT_CANVAS_RUN_COMMAND_SCHEMA,snapshotProject:projectSchema(),restoreProject:projectSchema(true),registerAsset:AGENT_CANVAS_ASSET_REGISTRATION_SCHEMA},commandApproval:'原UI明确采用/核对；只读MCP不授予执行或自行批准权限'};
 const run=runs.find(r=>r.id===runId);if(!run)throw Error('任务不属于当前画布或已不存在');const records=agentLongTaskRecords(run);
 return {boardId,state:agentRunToAguiSnapshot(run).snapshot,records:records.slice(offset,offset+100),offset,totalRecords:records.length,nextOffset:offset+100<records.length?offset+100:null};
}
