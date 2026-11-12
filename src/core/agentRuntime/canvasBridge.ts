import { agentTaskNodeKind } from './multiStepPolicy';
import { AGENT_CANVAS_ASSET_REGISTRATION_SCHEMA } from './canvasAssetRegistration';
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

export { AGENT_CANVAS_ASSET_REGISTRATION_SCHEMA, createAgentCanvasAssetCommands, prepareAgentCanvasAssetRegistration, registerAgentCanvasAsset } from './canvasAssetRegistration';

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
export function listAgentNodeCapabilities(){return Object.entries(AGENT_FIELDS).map(([kind,fields])=>({kind,fields:[...fields],inputs:{...NODE_INPUTS[agentTaskNodeKind(kind)]}}));}
export async function readAgentBridgeState(runId?:string,offset=0){
 if(!Number.isSafeInteger(offset)||offset<0||offset>512||!runId&&offset!==0||runId!==undefined&&(typeof runId!=='string'||!runId.trim()||runId.length>128))throw Error('原任务ID或分页无效');
 const board=useBoard.getState();if(!board.loaded||!board.activeId||!board.boards[board.activeId])throw Error('原画布未加载');const boardId=board.activeId;
 await loadAgentRuns();const state=useAgentRuns.getState();if(state.error||!state.loaded)throw Error('原任务记录尚待核对，未返回旧快照');if(useBoard.getState().activeId!==boardId)throw Error('读取期间已切换画布');
 const runs=state.runs.filter(r=>r.boardId===boardId);
 if(runId===undefined)return {boardId,runs:runs.map(r=>({id:r.id,status:r.status,revision:r.revision,updatedAt:r.updatedAt})),capabilities:listAgentNodeCapabilities(),commandSchemas:{updateStaticText:AGENT_CANVAS_TEXT_UPDATE_SCHEMA,updateImageSeed:AGENT_CANVAS_SEED_UPDATE_SCHEMA,updateComfyParameter:AGENT_CANVAS_COMFY_PARAMETER_UPDATE_SCHEMA,updateImageSize:AGENT_CANVAS_IMAGE_SIZE_UPDATE_SCHEMA,updateImageCount:AGENT_CANVAS_IMAGE_COUNT_UPDATE_SCHEMA,updateVideoDuration:AGENT_CANVAS_VIDEO_DURATION_UPDATE_SCHEMA,updateVideoAspect:AGENT_CANVAS_VIDEO_ASPECT_UPDATE_SCHEMA,updateVideoAudio:AGENT_CANVAS_VIDEO_AUDIO_UPDATE_SCHEMA,mediaUpdates:AGENT_CANVAS_MEDIA_COMMAND_SCHEMA,materializeOrExecute:AGENT_CANVAS_RUN_COMMAND_SCHEMA,snapshotProject:projectSchema(),restoreProject:projectSchema(true),registerAsset:AGENT_CANVAS_ASSET_REGISTRATION_SCHEMA},commandApproval:'原UI明确采用/核对；只读MCP不授予执行或自行批准权限'};
 const run=runs.find(r=>r.id===runId);if(!run)throw Error('任务不属于当前画布或已不存在');const records=agentLongTaskRecords(run);
 return {boardId,state:agentRunToAguiSnapshot(run).snapshot,records:records.slice(offset,offset+100),offset,totalRecords:records.length,nextOffset:offset+100<records.length?offset+100:null};
}
