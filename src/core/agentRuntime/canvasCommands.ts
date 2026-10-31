import type {AgentRuntimeRun,AgentStaticTextAdoptionRecord,AgentCanvasTextUpdateRequest,AgentCanvasTextUpdatePreview,AppNode,AgentInputRebindEdge} from '../types';
import {semanticSignature} from '../canvasTask/plan';

/** 此切片只开放原Agent静态文字采用；模型参数/正文合同/拓扑/输出字段仍走各自既有审阅入口。 */
export const AGENT_CANVAS_TEXT_UPDATE_SCHEMA={type:'object',additionalProperties:false,required:['boardId','runId','nodeId','baseRevision','baseNodeSignature','text','reason'],properties:{boardId:{type:'string',maxLength:128},runId:{type:'string',maxLength:128},nodeId:{type:'string',maxLength:256},baseRevision:{type:'integer',minimum:1},baseNodeSignature:{type:'string',maxLength:128},text:{type:'string',minLength:1,maxLength:12000},reason:{type:'string',minLength:1,maxLength:1200},reversesId:{type:'string',maxLength:128}}} as const;
type Board={activeId:string;loaded?:boolean;nodes:AppNode[];edges:AgentInputRebindEdge[]};
export type AgentCanvasTextCommandPorts={getRun:(id:string)=>AgentRuntimeRun;getBoard:()=>Board;previewOriginal:(id:string,taskId:string,text:string,reason:string,signal:AbortSignal,reversesId?:string)=>Promise<AgentStaticTextAdoptionRecord>;applyOriginal:(record:AgentStaticTextAdoptionRecord,signal?:AbortSignal)=>Promise<unknown>};
function fail(message:string):never{throw Error(message)}
export function validateAgentCanvasTextUpdate(value:unknown):AgentCanvasTextUpdateRequest{
 if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))fail('画布文字命令须为普通结构对象');
 const v=value as Record<string,unknown>,fields=Object.keys(AGENT_CANVAS_TEXT_UPDATE_SCHEMA.properties);if(Object.keys(v).some(k=>!fields.includes(k)))fail('画布文字命令含未开放字段');
 for(const key of ['boardId','runId','nodeId','baseNodeSignature','reason','text','reversesId']){const x=v[key];if(key==='reversesId'&&x===undefined)continue;const max=key==='text'?12000:key==='reason'?1200:key==='nodeId'?256:128;if(typeof x!=='string'||!x.trim()||x.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(x)||/^data:/i.test(x))fail('画布文字命令字段为空、超长或格式无效');}
 if(!Number.isSafeInteger(v.baseRevision)||Number(v.baseRevision)<1)fail('画布文字命令缺少原任务版本');return structuredClone(v) as unknown as AgentCanvasTextUpdateRequest;
}
/** 无新运行状态/持久库；命令CAS和原静态事务双重检查，采用仍只能由原审阅入口触发。 */
export function createAgentCanvasTextCommands(p:AgentCanvasTextCommandPorts){
 function current(request:AgentCanvasTextUpdateRequest){const b=p.getBoard(),r=p.getRun(request.runId),t=r.tasks.find(t=>t.nodeId===request.nodeId),n=b.nodes.find(n=>n.id===request.nodeId);if(b.loaded===false||b.activeId!==request.boardId||r.boardId!==request.boardId||r.revision!==request.baseRevision||!r.applied||!t||!n||n.type!==t.kind||!['prompt','note'].includes(t.kind)||t.textContract||n.data.ignored||n.data.status==='running'||['running','planning','canceled'].includes(r.status))fail('原画布、任务版本或静态文字归属已变化');if(semanticSignature(n,b.edges)!==request.baseNodeSignature)fail('节点已有新编辑或连接变化，旧画布命令未覆盖新稿');return {r,t,n};}
 return {
  async preview(value:unknown,signal:AbortSignal):Promise<AgentCanvasTextUpdatePreview>{const request=validateAgentCanvasTextUpdate(value);signal.throwIfAborted();const {t}=current(request),record=await p.previewOriginal(request.runId,t.id,request.text,request.reason,signal,request.reversesId);signal.throwIfAborted();current(request);return {schemaVersion:1,command:'updateNode',request,record};},
  async apply(value:AgentCanvasTextUpdatePreview,signal?:AbortSignal){signal?.throwIfAborted();if(!value||value.schemaVersion!==1||value.command!=='updateNode'||Object.keys(value).some(k=>!['schemaVersion','command','request','record'].includes(k)))fail('未确认的画布文字预览');const preview=structuredClone(value),request=validateAgentCanvasTextUpdate(preview.request),{t}=current(request),i=preview.record;if(!i||i.runId!==request.runId||i.boardId!==request.boardId||i.targetNodeId!==request.nodeId||i.taskId!==t.id||i.baseRevision!==request.baseRevision||i.afterText!==request.text||i.reason!==request.reason||i.reversesId!==request.reversesId)fail('画布命令与原采用预览不一致');return p.applyOriginal(i,signal);},
 };
}
