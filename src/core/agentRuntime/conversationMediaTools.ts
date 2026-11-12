import {agentPlanningReceiptHasPendingResult} from './planningPolicy';
import {createAgentConversationComfyReferenceTools} from './conversationComfyReferenceTools';
import type {AgentComfyReferenceTransitionPreview} from './inputRebind';
import {isolatedCanceledOutputRuns} from './outputIsolation';
import { registerCapability } from "../capability/index";
import type { CallerCtx, CapabilityDef, CapabilityResult } from "../capability/types";
import type { AgentRuntimeRun, AppNode, AssetItem, AgentAssetReplacementRecord, AgentOutputConsumerSelection, AgentOutputConsumerScope, AgentInputRebindBatchRecord, AgentInputRebindRecord, AgentComfyReferenceConfiguration, AgentInputRebindAsset, AgentCanvasTextUpdateRequest, AgentCanvasTextUpdatePreview, AgentGroupReferenceRequest, AgentGroupInputPreview } from "../types";
import type { AgentIncrementalPlan, AgentConsumerReplacementPlan, AgentConsumerReplacementRequest } from "./incrementalPlan";
import type { AgentSharedOutputPreview } from "./incrementalPreview";
import { assetVisibleOnBoard } from "../assetOrganization";
import { semanticSignature } from "../canvasTask/plan";
import {agentFingerprint} from "./fingerprint";
import {isAgentInitialManualMediaCandidate,isAgentManualSingleVideoNode} from './manualVideoCompletion';

type Identity = { boardId: string; conversationId: string };
type UserTextTurn = { messageId: string; assistantMessageId: string; text: string; images?: readonly string[]; referenceMode?: 'auto'|'none' };
/** 原Store只读本轮尾部消息对；不读取draft、模型参数或旧轮次正文。 */
export function readAgentConversationUserTextTurn(state: { running: boolean; messages: readonly { id: string; role: string; text: string; images?: string[]; referenceMode?: 'auto'|'none' }[] }): UserTextTurn | undefined {
  const assistant=state.messages[state.messages.length-1],user=state.messages[state.messages.length-2];
  if(!state.running||assistant?.role!=='assistant'||user?.role!=='user'||!assistant.id||!user.id||typeof user.text!=='string')return undefined;
  return {messageId:user.id,assistantMessageId:assistant.id,text:user.text,...(user.images?{images:[...user.images]}:{}),...(user.referenceMode?{referenceMode:user.referenceMode}:{})};
}
const turnCore=(turn:UserTextTurn)=>({messageId:turn.messageId,assistantMessageId:turn.assistantMessageId,text:turn.text});
const sameUserText=(a:UserTextTurn|undefined,b:UserTextTurn)=>!!a&&a.messageId===b.messageId&&a.assistantMessageId===b.assistantMessageId&&a.text===b.text;
/** 图片为不可变字符串，只逐项精确比较；不把整组dataURL反复JSON化或复制到句柄。 */
const sameUserTurn=(a:UserTextTurn|undefined,b:UserTextTurn|undefined)=>a===b||!!a&&!!b&&sameUserText(a,b)&&a.referenceMode===b.referenceMode&&(a.images?.length??0)===(b.images?.length??0)&&(a.images??[]).every((src,i)=>src===b.images?.[i]);
const captureInputTurn=(source:UserTextTurn)=>{const images=source.images&&[...source.images],captured={...source,images};return{turn:turnCore(source),matchesTurn:(current:UserTextTurn|undefined)=>sameUserTurn(current,captured)};};
type State = {
  conversationId: string; linkedRunIds: readonly string[];
  userTextTurn?: UserTextTurn;
  board: { loaded?: boolean; activeId: string; nodes: readonly AppNode[]; edges?: readonly { id: string; source: string; target: string }[] };
  runs: readonly AgentRuntimeRun[]; assets: readonly AssetItem[]; assetsLoaded: boolean;
};
export type AgentConversationMediaState=State;
type Request = { runId: string; taskId: string; baseRevision: number; oldAssetId: string; newAssetId: string; reason: string; consumers?: AgentOutputConsumerSelection[]; operation?: 'complete-manual' | 'adopt-current' };
type BaseRequest = Pick<Request, "runId" | "taskId" | "baseRevision" | "reason">;
type InputConsumer = { runId: string; taskId: string; baseRevision: number; oldNodeId?: string; newNodeId?: string };
type InputRequest = BaseRequest & { oldNodeId: string; newNodeId: string; consumers?: InputConsumer[]; userImageIndex?: number; replacementUserImageIndex?:number };
type GroupReferenceRequest = Omit<AgentGroupReferenceRequest, "boardId">;
type StaticTextRequest = BaseRequest & { sourceNodeId?: string; userText?: { messageId: string; quote: string } };
type StaticTextSource = { nodeId?: string; messageId?: string; assistantMessageId?: string; start?: number; end?: number; text: string; sha256: string; signature: string };
type InputReferenceProof = { media: AgentInputRebindAsset; byteLength: number; format: 'png' | 'jpg' | 'webp' };
type UserImageProof = Pick<InputReferenceProof,'byteLength'|'format'> & {sha256:string};
/** 只读取本轮已发送引用的本地字节；明确拒绝任何真实远端下载。 */
export async function readAgentConversationUserImageReference(files: Pick<typeof import('../services/assetFiles'),'localAssetPath'|'fetchBytes'|'sniffExt'>, src:string, signal:AbortSignal, check:()=>void):Promise<UserImageProof> {
  signal.throwIfAborted();check();let expected:UserImageProof['format']|undefined;
  if(src.startsWith('data:')){const match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]*={0,2})$/u.exec(src);if(!match||!match[2].length||match[2].length%4!==0||match[2].length>Math.ceil(128*1024*1024/3)*4)fail('本轮图片须为有界PNG、JPEG或WebP原始引用。');expected=match[1]==='jpeg'?'jpg':match[1] as UserImageProof['format'];}
  else if(!files.localAssetPath(src))fail('本轮引用不属于现有本地图片，未访问远端地址。');
  const{bytes,mime}=await files.fetchBytes(src,{maxBytes:128*1024*1024,assertCurrent:()=>{signal.throwIfAborted();check();}});signal.throwIfAborted();check();const format=files.sniffExt(bytes);
  if(!bytes.length||bytes.length>128*1024*1024||format!=='png'&&format!=='jpg'&&format!=='webp'||expected&&expected!==format||mime&&mime.toLowerCase()!=={png:'image/png',jpg:'image/jpeg',webp:'image/webp'}[format])fail('本轮图片的实际字节、格式或MIME不一致。');
  const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(bytes).buffer)),b=>b.toString(16).padStart(2,'0')).join('');signal.throwIfAborted();check();return{sha256,byteLength:bytes.length,format};
}
/** 仅供原已确认输入句柄调用；不开放为模型工具，也不改原run的会话。 */
export async function persistAgentConversationInputLink(agent: Pick<typeof import('../stores/agentStore'),'useAgent'|'flushAgentConversation'>, identity: Identity, turn: UserTextTurn, runId: string, signal: AbortSignal, check: () => void): Promise<() => Promise<void>> {
  const current = () => { signal.throwIfAborted(); check(); const a=agent.useAgent.getState(); if(a.conversationId!==identity.conversationId||!sameUserText(readAgentConversationUserTextTurn(a),turn))fail('确认后的原消息或用户原文已变化，未关联任务。'); return a; };
  const before=current(), message=before.messages.find(m=>m.id===turn.assistantMessageId);
  if(!message||message.role!=='assistant'||message.agentRunId&&message.agentRunId!==runId)fail('当前回复已有其他任务关联，不能覆盖原委托。');
  const previous=message.agentRunId,rollback=async()=>{const a=agent.useAgent.getState();if(previous===runId||a.conversationId!==identity.conversationId)return;const own=a.messages.find(m=>m.id===turn.assistantMessageId);if(own?.agentRunId!==runId)return;a.updateMsg(own.id,{agentRunId:previous});await agent.flushAgentConversation();};
  try { before.updateMsg(message.id,{agentRunId:runId});current();await agent.flushAgentConversation();current();if(agent.useAgent.getState().messages.find(m=>m.id===message.id)?.agentRunId!==runId)fail('保存后的原委托关联已变化。');return rollback; }
  catch(error){try{await rollback();}catch{throw Error('任务关联未保存，撤回保存也未确认；原事务未提交，请先核对本地对话检查点。');}throw error;}
}
/** 端口只适配既有读取与Bridge；不提供写store、生成或自行批准的端口。 */
export type AgentConversationMediaPorts = {
  identity: () => Identity | undefined;
  read: (ctx: CallerCtx) => Promise<State>;
  peek?: () => State;
  isLocal: (asset: AssetItem) => boolean;
  currentOutput: (kind: string, node: AppNode, asset: AssetItem) => boolean;
  preview: (runId: string, revision: number, request: Omit<Request, "runId" | "baseRevision" | "consumers">, signal: AbortSignal) => Promise<AgentIncrementalPlan>;
  isCurrent: (plan: AgentIncrementalPlan) => Promise<boolean>;
  apply: (plan: AgentIncrementalPlan, signal?: AbortSignal, beforeApply?: () => void) => Promise<unknown>;
  imageSource?: (node: AppNode, asset: AssetItem) => boolean;
  previewInput?: (runId: string, revision: number, request: Omit<InputRequest, "runId" | "baseRevision">, signal: AbortSignal) => Promise<AgentIncrementalPlan>;
  applyInput?: (plan: AgentIncrementalPlan, signal?: AbortSignal, beforeApply?: () => void) => Promise<unknown>;
  previewComfyReference?:(runId:string,taskId:string,configuration:AgentComfyReferenceConfiguration,tailNodeId:string,reason:string,signal:AbortSignal)=>Promise<AgentComfyReferenceTransitionPreview>;
  applyComfyReference?:(preview:AgentComfyReferenceTransitionPreview,signal:AbortSignal)=>Promise<AgentInputRebindRecord>;
  outputConsumerScope?: (state: State, runId: string, taskId: string, selection?: AgentOutputConsumerSelection[], operation?: Request['operation'], assetId?: string) => Promise<AgentOutputConsumerScope>;
  watchIdentity?: (changed: () => void) => () => void;
  validateManualProof?: (record:AgentAssetReplacementRecord,plan:AgentIncrementalPlan)=>void;
  validateCurrentProof?: (record:AgentAssetReplacementRecord,runs:readonly AgentRuntimeRun[])=>void;
  verifyCurrentReceipt?: (runId:string,transactionId:string,signal:AbortSignal)=>Promise<void>;
  previewShared?: (runId: string, request: Omit<Request, "runId" | "baseRevision"> & { consumers: AgentOutputConsumerSelection[] }, signal: AbortSignal) => Promise<AgentSharedOutputPreview>;
  applyShared?: (preview: AgentSharedOutputPreview, signal?: AbortSignal, beforeApply?: () => void) => Promise<unknown>;
  previewInputBatch?: (request: AgentConsumerReplacementRequest, signal: AbortSignal) => Promise<AgentConsumerReplacementPlan>;
  assertInputBatchCurrent?: (plan: AgentConsumerReplacementPlan, signal: AbortSignal) => Promise<void>;
  applyInputBatch?: (plan: AgentConsumerReplacementPlan, signal?: AbortSignal, beforeApply?: () => void) => Promise<unknown>;
  previewStaticText?: (request: AgentCanvasTextUpdateRequest, signal: AbortSignal) => Promise<AgentCanvasTextUpdatePreview>;
  applyStaticText?: (preview: AgentCanvasTextUpdatePreview, signal: AbortSignal, beforeApply: () => void) => Promise<unknown>;
  previewGroupReference?: (request: AgentGroupReferenceRequest, signal: AbortSignal) => Promise<AgentGroupInputPreview>;
  applyGroupReference?: (preview: AgentGroupInputPreview, signal: AbortSignal, beforeApply: () => void) => Promise<unknown>;
  readInputReference?: (assetId: string, signal: AbortSignal, assertCurrent: () => void) => Promise<InputReferenceProof>;
  readUserImageReference?: (src:string,signal:AbortSignal,assertCurrent:()=>void)=>Promise<UserImageProof>;
  importUserImage?: (src:string,proof:UserImageProof,signal:AbortSignal,assertCurrent:()=>void,onImporting:(item:AssetItem)=>void)=>Promise<AssetItem>;
  flushInputAssets?: (signal:AbortSignal,assertCurrent:()=>void)=>Promise<void>;
  inputReferenceSource?: (asset: AssetItem) => string;
  insertInputReference?: (node: AppNode, boardId: string, assertCurrent: () => void) => void;
  flushInputReferences?: (signal: AbortSignal, assertCurrent: () => void) => Promise<void>;
  watchInputReference?: (changed: () => void) => () => void;
  linkInputContinuation?: (runId:string,turn:UserTextTurn,signal:AbortSignal,assertCurrent:()=>void)=>Promise<()=>Promise<void>>;
  now?: () => number; nonce?: () => string;
};
const TOOLS = { context: "canvas.media_context", preview: "canvas.preview_output_replacement", apply: "canvas.apply_output_replacement", previewInput: "canvas.preview_input_replacement", applyInput: "canvas.apply_input_replacement", previewText: "canvas.preview_static_text_adoption", applyText: "canvas.apply_static_text_adoption", previewGroupReference: "canvas.preview_group_reference_replacement", applyGroupReference: "canvas.apply_group_reference_replacement" } as const;
const TTL = 10 * 60 * 1000, MAX_HANDLES = 32;
const idSchema = { type: "string", minLength: 1, maxLength: 128, pattern: "^[A-Za-z0-9_-]+$" } as const;
const nodeIdSchema = { ...idSchema, maxLength: 256 };
function fail(message: string): never { throw Error(message); }
function object(value: unknown, fields: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value)) || Object.keys(value).some(k => !fields.includes(k))) fail("工具参数含未知字段；不能传入确认标记、计划或资产元数据。");
  return value as Record<string, unknown>;
}
function id(value: unknown, max = 128): string {
  if (typeof value !== "string" || !new RegExp(`^[A-Za-z0-9_-]{1,${max}}$`, "u").test(value) || ["__proto__", "prototype", "constructor"].includes(value)) fail("请使用查询返回的真实稳定ID。");
  return value;
}
function publicText(value: unknown, max = 500): string {
  return String(value ?? "").replace(/data:[^\s]+/giu, "[媒体内容]")
    .replace(/(?:https?|asset|file|blob):\/\/[^\s"'<>]+/giu, "[地址]")
    .replace(/[A-Za-z]:[\\/][^\r\n"'<>]+/gu, "[本地路径]")
    .replace(/\\\\[^\r\n"'<>]+/gu, "[本地路径]")
    .replace(/(^|[\s"'(:])\/[^\s"'<>]*/gu, "$1[本地路径]")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/gu, "").slice(0, max);
}
const shortTitle = (value: unknown, fallback = '当前步骤') => publicText(value, 160).replace(/[A-Za-z0-9_-]{24,}/gu, '').replace(/\s+/gu, ' ').trim().slice(0, 60) || fallback;
const name = (a: {name?:string}|undefined) => shortTitle(a?.name?.split(/[\\/]/u).pop(), '已有素材');
const stable = (value: unknown) => JSON.stringify(value, (_key, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v);
const consumerKeys = (values: AgentOutputConsumerSelection[]) => values.map(v => JSON.stringify([v.runId, v.taskId])).sort();
function belongs(run: AgentRuntimeRun, s: State): boolean {
  return run.boardId === s.board.activeId && (run.conversationId === s.conversationId || s.linkedRunIds.includes(run.id) || run.tasks.some(t => s.board.nodes.some(n => n.id === t.nodeId && n.selected)));
}
function pending(run: AgentRuntimeRun): boolean {
  return !!run.applying || !!run.activeSince || ["planning", "running"].includes(run.status)
    || !!run.planningReceipts?.some(r => agentPlanningReceiptHasPendingResult(run, r))
    || run.tasks.some(t => t.status === "running" || t.attempts.some(a => ["submitted", "unknown"].includes(a.status) || a.contentReviews?.some(r => ["submitted", "unknown"].includes(r.status))));
}
function inputReferenceFormat(asset: Pick<AssetItem, 'path' | 'mime'>): InputReferenceProof['format'] {
  const extension = /\.(png|jpe?g|webp)$/iu.exec(asset.path)?.[1].toLowerCase(), format = extension === 'jpeg' ? 'jpg' : extension;
  if (format !== 'png' && format !== 'jpg' && format !== 'webp' || asset.mime && asset.mime.toLowerCase() !== {png:'image/png',jpg:'image/jpeg',webp:'image/webp'}[format]) fail('仅支持扩展名与MIME一致的本地PNG、JPEG或WebP图片。');
  return format;
}
function validateRequest(value: unknown): Request {
  const q = object(value, ["runId", "taskId", "baseRevision", "oldAssetId", "newAssetId", "reason", "consumers", "operation"]);
  if (q.operation !== undefined && q.operation !== 'complete-manual' && q.operation !== 'adopt-current') fail("不支持此输出操作，请重新读取原候选。");
  const runId = id(q.runId), taskId = id(q.taskId, 256), oldAssetId = id(q.oldAssetId, 256), newAssetId = id(q.newAssetId, 256);
  if (!Number.isSafeInteger(q.baseRevision) || Number(q.baseRevision) < 1 || (q.operation==='adopt-current'?oldAssetId!==newAssetId:q.operation!=='complete-manual'&&oldAssetId===newAssetId)) fail("原版本或新旧资产ID无效；保留当前产物须使用同一真实资产，请重新查询。");
  if (typeof q.reason !== "string" || !q.reason.trim() || q.reason !== q.reason.trim() || q.reason.length > 1200 || /data:[^;]+;base64,|[\u0000-\u0008\u000b-\u001f\u007f]/iu.test(q.reason)) fail("请提供1至1200字的明确采用原因，不含媒体编码。");
  let consumers: AgentOutputConsumerSelection[] | undefined;
  if (q.consumers !== undefined) {
    if (!Array.isArray(q.consumers) || !q.consumers.length || q.consumers.length > 64) fail("共享采用须逐项列出1至64个原真实消费者，不能空选或截断。");
    consumers = q.consumers.map(value => { const c = object(value, ["runId", "taskId"]); return { runId: id(c.runId), taskId: id(c.taskId, 256) }; });
    if (new Set(consumerKeys(consumers)).size !== consumers.length) fail("共享消费者重复，请重新读取完整原集合。");
  }
  if(q.operation==='adopt-current'&&!consumers)fail('同步当前产物须明确完整原消费者，不能降级单目标。');
  return { runId, taskId, baseRevision: Number(q.baseRevision), oldAssetId, newAssetId, reason: q.reason, ...(consumers ? { consumers } : {}), ...(q.operation ? {operation:q.operation as Request['operation']} : {}) };
}
function validateInputRequest(value: unknown): InputRequest {
  const q = object(value, ["runId", "taskId", "baseRevision", "oldNodeId", "newNodeId", "reason", "consumers", "userImageIndex", "replacementUserImageIndex"]);
  if(q.userImageIndex!==undefined)userImageIndex(q.userImageIndex);
  if(q.replacementUserImageIndex!==undefined){userImageIndex(q.replacementUserImageIndex);if(q.userImageIndex!==undefined)fail('定位原任务的旧图与要换入的新图须二选一。');}
  const oldNodeId = id(q.oldNodeId, 256), newNodeId = id(q.newNodeId, 256);
  const base = validateRequest({ runId: q.runId, taskId: q.taskId, baseRevision: q.baseRevision, oldAssetId: oldNodeId, newAssetId: newNodeId, reason: q.reason });
  let consumers: InputConsumer[] | undefined;
  if (q.consumers !== undefined) {
    if (!Array.isArray(q.consumers) || q.consumers.length < 2 || q.consumers.length > 8) fail("输入集合须明确选择2至8个本板原消费者。");
    consumers = q.consumers.map(value => {
      const c = object(value, ["runId", "taskId", "baseRevision", "oldNodeId", "newNodeId"]);
      if (!Number.isSafeInteger(c.baseRevision) || Number(c.baseRevision) < 1) fail("集合每项须声明原run版本。");
      const hasOld = Object.prototype.hasOwnProperty.call(c, "oldNodeId"), hasNew = Object.prototype.hasOwnProperty.call(c, "newNodeId");
      if (hasOld !== hasNew) fail("集合每项的原/新图片节点须成对声明，或同时省略以沿用主项映射。");
      const mapping = hasOld ? { oldNodeId: id(c.oldNodeId, 256), newNodeId: id(c.newNodeId, 256) } : undefined;
      if (mapping && mapping.oldNodeId === mapping.newNodeId) fail("集合每项须选择不同的原/新图片节点。");
      return { runId: id(c.runId), taskId: id(c.taskId, 256), baseRevision: Number(c.baseRevision), ...mapping };
    });
    const revisions = new Map<string, number>();
    if (new Set(consumerKeys(consumers)).size !== consumers.length || !consumers.some(c => c.runId === base.runId && c.taskId === base.taskId && c.baseRevision === base.baseRevision)) fail("集合须包含本次primary且不得重复任务。");
    const primary = consumers.find(c => c.runId === base.runId && c.taskId === base.taskId)!;
    if (primary.oldNodeId !== undefined && (primary.oldNodeId !== oldNodeId || primary.newNodeId !== newNodeId)) fail("集合primary的图片映射须与主项原/新节点一致。");
    for (const c of consumers) { if (revisions.has(c.runId) && revisions.get(c.runId) !== c.baseRevision) fail("同run多任务须冻结同一个原版本。"); revisions.set(c.runId, c.baseRevision); }
  }
  return { runId: base.runId, taskId: base.taskId, baseRevision: base.baseRevision, oldNodeId, newNodeId, reason: base.reason, ...(consumers ? { consumers } : {}),...(q.userImageIndex!==undefined?{userImageIndex:Number(q.userImageIndex)}:{}),...(q.replacementUserImageIndex!==undefined?{replacementUserImageIndex:Number(q.replacementUserImageIndex)}:{}) };
}
function userImageIndex(value:unknown):number{if(!Number.isSafeInteger(value)||Number(value)<1||Number(value)>32)fail('请使用本轮已发送图片的真实图号（从1开始）。');return Number(value);}
function validateStaticTextRequest(value: unknown): StaticTextRequest {
  const q = object(value, ["runId", "taskId", "baseRevision", "sourceNodeId", "userText", "reason"]);
  if (!Number.isSafeInteger(q.baseRevision) || Number(q.baseRevision) < 1 || typeof q.reason !== "string" || !q.reason.trim() || q.reason.length > 1200) fail("请填写真实原版本及1–1200字的采用原因。");
  if((q.sourceNodeId===undefined)===(q.userText===undefined))fail('画布来源与本轮用户引文须二选一。');
  const base={runId:id(q.runId),taskId:id(q.taskId,256),baseRevision:Number(q.baseRevision),reason:q.reason.trim()};
  if(q.userText===undefined)return {...base,sourceNodeId:id(q.sourceNodeId,256)};
  const source=object(q.userText,['messageId','quote']);
  if(typeof source.quote!=='string'||!source.quote.trim()||source.quote.length>12000||/data:[^;]+;base64,/iu.test(source.quote))fail('请逐字引用本轮用户的1–12000字正文，不接受模型新稿。');
  return {...base,userText:{messageId:id(source.messageId),quote:source.quote}};
}
function validateGroupReferenceRequest(value: unknown): GroupReferenceRequest {
  const q = object(value, ["runId", "taskId", "baseRevision", "groupId", "nodeId", "newAssetId", "reason"]);
  const base = validateStaticTextRequest({runId:q.runId,taskId:q.taskId,baseRevision:q.baseRevision,sourceNodeId:q.nodeId,reason:q.reason});
  return {runId:base.runId,taskId:base.taskId,baseRevision:base.baseRevision,reason:base.reason,groupId:id(q.groupId,256),nodeId:base.sourceNodeId!,newAssetId:id(q.newAssetId,256)};
}
const textSHA = async (text: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))), b => b.toString(16).padStart(2, "0")).join("");

/** 输入/输出共用本轮待确认句柄；持久真相仍是原inputRebind/assetReplacement回执。 */
export function createAgentConversationMediaTools(p: AgentConversationMediaPorts) {
  const now = p.now ?? Date.now, nonce = p.nonce ?? (() => crypto.randomUUID());
  const sourceCore=(source:StaticTextSource)=>{const {sha256:_sha,...value}=source;return value;};
  type UserImageSource = UserImageProof & {index:number;nodeId?:string;assetId?:string;metadata:string;needsImport?:boolean};
  type InputAuthority = {kind:'conversation'}|{kind:'linked'}|{kind:'selected';nodeIds:string[]};
  type InputSelection = { turn:UserTextTurn; matchesTurn:(current:UserTextTurn|undefined)=>boolean; selection:string; snapshot:string; previousId?:string; userImage?:UserImageSource; replacement?:InputAuthority };
  const inputBypass=(scope:InputSelection|undefined)=>!!scope&&!scope.replacement;
  type EntryFields = { identity: Identity; signal: AbortSignal; plan?: AgentIncrementalPlan; shared?: AgentSharedOutputPreview; batch?: AgentConsumerReplacementPlan; text?: AgentCanvasTextUpdatePreview; group?: AgentGroupInputPreview; textSource?: StaticTextSource; inputSelection?:InputSelection; manualSnapshot?:string; manualPreserved?:string; expiresAt: number; prompt: string; phase: "preview" | "checking" | "applying" | "succeeded" | "failed" | "unknown"; result?: CapabilityResult };
  type EntryTarget = { kind: "output"; request: Request } | { kind: "input"; request: InputRequest } | { kind: "static-text"; request: StaticTextRequest } | {kind:"group-reference";request:GroupReferenceRequest};
  type Entry = EntryFields & EntryTarget;
  const handles = new Map<string, Entry>();
  const channel = (ctx: CallerCtx) => {
    if (ctx.channel !== "assistant" || !ctx.boardId || !ctx.signal) fail("此工具只供当前对话与本轮画布使用，不开放外部写权限。");
    ctx.signal.throwIfAborted();
  };
  const read = async (ctx: CallerCtx, expected?: Identity) => {
    channel(ctx); const before = p.identity(), s = await p.read(ctx); channel(ctx); const after = p.identity();
    if (!s.board.loaded || !s.assetsLoaded || !s.conversationId || s.board.activeId !== ctx.boardId || !after || after.boardId !== ctx.boardId || after.conversationId !== s.conversationId || before && (before.boardId !== after.boardId || before.conversationId !== after.conversationId) || expected && (expected.boardId !== after.boardId || expected.conversationId !== after.conversationId)) fail("读取期间画布或对话已变化，未沿用原预览。");
    return s;
  };
  const visibleAssets = (s: State) => {
    const nodes = new Set(s.board.nodes.map(n => n.id));
    return s.assets.filter(a => !a.deletedAt && ["image", "video"].includes(a.kind) && p.isLocal(a) && assetVisibleOnBoard(a, s.board.activeId, nodes));
  };
  const mediaTarget = (s: State, q: BaseRequest, explicitConsumer = false) => {
    const runs = s.runs.filter(r => r.id === q.runId), run = runs[0];
    if (runs.length !== 1 || !run || run.boardId !== s.board.activeId || !explicitConsumer && !belongs(run, s) || run.revision !== q.baseRevision || !run.applied || run.applying || ["canceled", "running", "planning"].includes(run.status)) fail("原任务不在本对话/明确选区，或版本及画布状态已变化。");
    const output=q as Partial<Request>;
    const isolated=s.board.edges&&typeof output.oldAssetId==='string'&&typeof output.newAssetId==='string'?isolatedCanceledOutputRuns({activeId:s.board.activeId,nodes:s.board.nodes,edges:s.board.edges},s.runs,s.assets,output as Request):new Set<string>();
    if (s.runs.some(r => r.boardId === run.boardId && pending(r) && !isolated.has(r.id)) || s.board.nodes.some(n => ["running", "queued"].includes(String(n.data.status)))) fail("当前画布有在途或未知调用，先核对原任务，不能借采用重新提交。");
    const tasks = run.tasks.filter(t => t.id === q.taskId), task = tasks[0];
    if (tasks.length !== 1 || !task || !["imageGen", "videoGen", "comfy"].includes(task.kind)) fail("原目标不是唯一的原生图片、视频或Comfy媒体任务。");
    const nodes = s.board.nodes.filter(n => n.id === task.nodeId);
    if (nodes.length !== 1 || nodes[0].type !== task.kind || nodes[0].data.ignored) fail("原任务节点归属或类型已变化。");
    return { run, task, node: nodes[0] };
  };
  const target = (s: State, q: Request) => {
    const { run, task, node } = mediaTarget(s, q);
    const manual=q.operation==='complete-manual'?manualTarget(s,q):undefined;
    if (!manual&&task.status !== "succeeded") fail("普通替换仅接受已完成媒体任务；pending须明确complete-manual并经原人工完成核验。");
    if (!task.outputAssetIds.includes(q.oldAssetId)&&!(manual?.initialImport&&q.oldAssetId===manual.old.id&&q.newAssetId===manual.old.id&&!q.consumers)) fail("原资产不是本任务当前已有输出或明确首次采用候选。");
    // 当前产物可能是原事务明确采用的外板资产；不把原资产boardId改写成本板归属。
    const old = s.assets.filter(a => a.id === q.oldAssetId && !a.deletedAt && p.isLocal(a) && ["image", "video"].includes(a.kind)), next = (q.operation==='adopt-current'?old:visibleAssets(s)).filter(a => a.id === q.newAssetId);
    if (old.length !== 1 || next.length !== 1 || old[0].kind !== next[0].kind || !p.currentOutput(task.kind, node, old[0])) fail("旧资产须是本任务当前真实有效输出；新资产须是本板唯一、未删除的本地同类媒体。最终归属和真实文件仍由原Bridge核验。");
    return { run, task, old: old[0], next: next[0] };
  };
  const manualTarget = (s:State,q:BaseRequest) => { const {run,task,node}=mediaTarget(s,q),initialImport=isAgentInitialManualMediaCandidate(run,task,node,s.board.edges),current=(initialImport?visibleAssets(s):s.assets).filter(a=>!a.deletedAt&&(initialImport||task.outputAssetIds.includes(a.id))&&['image','video'].includes(a.kind)&&p.isLocal(a)&&p.currentOutput(task.kind,node,a));
    if(task.status!=='pending'||!initialImport&&task.outputAssetIds.length!==1||current.length!==1||task.textContract||task.contentReviewPending||run.designBinding||run.directorBinding&&task.kind!=='videoGen'||node.data.status!=='done'||!(current[0].kind==='video'?isAgentManualSingleVideoNode(task,node):['imageGen','comfy'].includes(task.kind)&&current[0].kind==='image'))fail('人工候选仅原pending唯一旧图片或videoGen/Comfy单视频；首次采用须无旧输出/attempt的独立真实候选。');
    return {run,task,node,old:current[0],initialImport};
  };
  const manualState = (s:State,q:Request,shared?:AgentSharedOutputPreview,preserve=false) => { const ids=shared?.scope.participants.map(v=>v.runId)??[q.runId],runs=ids.map(id=>{const values=s.runs.filter(r=>r.id===id&&r.boardId===s.board.activeId);if(values.length!==1)fail('人工采用原完整参与者归属变化。');return values[0]});return stable(preserve?runs.map(r=>({id:r.id,limits:r.limits,planningCalls:r.planningCalls,planningReceipts:r.planningReceipts,modelAdmission:r.modelAdmission,elapsedMs:r.elapsedMs,tasks:r.tasks.map(t=>({id:t.id,nodeId:t.nodeId,attempts:t.attempts}))})):{board:s.board,runs,assets:s.assets.filter(a=>[q.oldAssetId,q.newAssetId].includes(a.id))}); };
  const groupTarget = (s:State,q:BaseRequest & {groupId:string;nodeId:string}) => {
    const {run,task}=mediaTarget(s,q),members=s.board.nodes.filter(n=>n.parentId===q.groupId),nodes=members.filter(n=>n.id===q.nodeId),binding=task.groupInputs?.bindings;
    if(!["imageGen","videoGen"].includes(task.kind)||!binding||binding.length!==1||binding[0].groupId!==q.groupId||binding[0].foreignScope||binding[0].groupTree||nodes.length!==1||nodes[0].type!=="image"||!binding[0].contextNodeIds.includes(q.nodeId)||s.runs.some(r=>r.boardId===s.board.activeId&&r.tasks.some(t=>members.some(n=>n.id===t.nodeId)||(r.id!==run.id||t.id!==task.id)&&t.groupInputs?.bindings.some(b=>b.groupId===q.groupId))))fail("组内图片须属于本任务原普通静态组，不能已被其他任务认领。");
    return {run,task,node:nodes[0]};
  };
  const currentGroup = (s:State,e:EntryFields & {kind:"group-reference";request:GroupReferenceRequest}) => {
    const {node}=groupTarget(s,e.request),x=e.group!.prepared.referenceReplacement!,assets=visibleAssets(s).filter(a=>a.id===e.request.newAssetId&&a.kind==='image');
    if(s.conversationId!==e.identity.conversationId||assets.length!==1||assets[0].path!==x.afterFile.asset.path||stable(node)!==stable(x.beforeNode)||agentFingerprint({activeId:s.board.activeId,nodes:s.board.nodes,edges:s.board.edges})!==x.beforeBoardFingerprint)fail("组参考原节点、资产归属或完整画布已变化，请重新预览。");
  };
  const consumerScope = async (s: State, q: Pick<Request, "runId" | "taskId" | "operation"> & {oldAssetId?:string}, selection?: AgentOutputConsumerSelection[]) => {
    if (!p.outputConsumerScope) fail("当前宿主未接原共享消费者范围，未改用单目标权限。");
    const scope = await p.outputConsumerScope(s, q.runId, q.taskId, selection, q.operation,q.oldAssetId);
    if (scope.schemaVersion !== 1 || scope.boardId !== s.board.activeId || scope.producerRunId !== q.runId || scope.producerTaskId !== q.taskId || scope.producerNodeId !== s.runs.find(r => r.id === q.runId)?.tasks.find(t => t.id === q.taskId)?.nodeId || scope.consumers.length > 64 || scope.participants.length > 8 || selection && stable(consumerKeys(scope.consumers)) !== stable(consumerKeys(selection))) fail("原消费者完整范围或生产者归属已变化，未沿用预览。");
    if (!!scope.manualOutput !== (q.operation==='complete-manual') || !!scope.currentOutput !== (q.operation==='adopt-current') || q.operation==='adopt-current'&&(scope.currentOutput?.assetId!==q.oldAssetId||scope.groupOutputs||scope.transitive)) fail('原消费者证明与本次显式操作不符。'); return scope;
  };
  const sharedCurrent = async (s: State, q: Request, preview: AgentSharedOutputPreview) => {
    if (!q.consumers || stable(await consumerScope(s, q, q.consumers)) !== stable(preview.scope)) fail("原共享消费者版本、组归属、上下文或完整范围已变化，请重新预览。");
  };
  // 资产页scope遍历全任务，其生产节点可在任务页related集合外；run与facts共用同一判定防漂移。
  const isCurrentTaskOutput = (s: State, tasks: readonly { nodeId: string; kind: string; outputAssetIds: readonly string[] }[], asset: AssetItem) => !asset.deletedAt && ["image", "video"].includes(asset.kind) && p.isLocal(asset) && tasks.some(t => t.outputAssetIds.includes(asset.id) && s.board.nodes.some(n => n.id === t.nodeId && p.currentOutput(t.kind, n, asset)));
  // 只供context返回前复核；字符串保留不可变引用，不序列化正文、图片或完整attempt账本。
  const contextFacts = (s: State, outputNodeIds: readonly string[], queryRunId: string | undefined, offset: number, limit: number, explicitInput: boolean, scopeAssetIds: readonly string[], kind?: 'image' | 'video') => {
    const ledgerKeys = new Set(['history', 'messages', 'conversationHistory', 'attempts', 'contentReviews', 'response', 'rawResponse', 'responseText', 'modelResponse', 'providerResponse', 'thinking', 'reasoning']);
    const facts: unknown[] = [], keep = (v: unknown, data = false): void => {
      if (Array.isArray(v)) { facts.push(Array, v.length); v.forEach(value => keep(value, data)); }
      else if (v && typeof v === 'object') { const entries = Object.entries(v).filter(([key]) => !data || !ledgerKeys.has(key)).sort(([a], [b]) => a.localeCompare(b)); facts.push(Object, entries.length); for (const [key, value] of entries) { facts.push(key); keep(value, data); } }
      else facts.push(v);
    };
    const runs = s.runs.filter(r => r.boardId === s.board.activeId), related = new Set(outputNodeIds);
    keep({ pendingRuns: runs.map(r => ({ id: r.id, pending: pending(r) })), busyNodes: s.board.nodes.some(n => ['running', 'queued'].includes(String(n.data.status))) });
    const tasks = runs.filter(r => belongs(r, s) && (queryRunId === undefined || r.id === queryRunId)).flatMap(r => r.tasks.filter(t => ['imageGen', 'videoGen', 'comfy'].includes(t.kind)).map(t => ({ runId: r.id, taskId: t.id, nodeId: t.nodeId, baseRevision: r.revision, kind: t.kind, status: t.status, inputs: t.inputs, dependsOn: t.dependsOn, outputAssetIds: t.outputAssetIds })));
    const sources = kind === 'video' ? [] : s.board.nodes.flatMap(n => { if (n.type !== 'image') return []; try { const source = staticImage(s, n.id); return [{ nodeId: n.id, assetId: source.asset.id, name: name(source.asset) }]; } catch { return []; } });
    const textTargets = runs.filter(r => belongs(r, s)).flatMap(r => r.tasks.flatMap(t => { try { const { node } = textTarget(s, { runId: r.id, taskId: t.id, baseRevision: r.revision, reason: '复核文字候选' }); return [{ runId: r.id, taskId: t.id, nodeId: node.id, status: t.status, baseRevision: r.revision, currentDraftAvailable: node.data.text !== t.acceptedStaticText?.text }]; } catch { return []; } }));
    const texts = s.board.nodes.flatMap(n => { try { const node = staticTextNode(s, n.id); if (node.parentId || s.board.edges?.some(e => e.target === node.id) || s.runs.some(r => r.tasks.some(t => t.nodeId === node.id))) return []; return [{ nodeId: node.id, kind: node.type, text: node.data.text }]; } catch { return []; } });
    const inputs = new Set(tasks.flatMap(t => t.inputs)), consumers = explicitInput ? [] : runs.filter(r => r.applied).flatMap(r => r.tasks.filter(t => ['imageGen', 'videoGen', 'comfy'].includes(t.kind)).flatMap(t => t.inputs.filter(id => inputs.has(id)).flatMap(oldNodeId => { try { const source = staticImage(s, oldNodeId); if (s.board.nodes.filter(n => n.id === t.nodeId && n.type === t.kind).length !== 1 || s.board.edges?.filter(e => e.source === oldNodeId && e.target === t.nodeId).length !== 1) return []; return [{ runId: r.id, taskId: t.id, nodeId: t.nodeId, baseRevision: r.revision, kind: t.kind, status: t.status, oldNodeId, oldAssetId: source.asset.id }]; } catch { return []; } })));
    const references = runs.filter(r => belongs(r, s)).flatMap(r => r.tasks.flatMap(t => (t.groupInputs?.bindings ?? []).flatMap(b => b.contextNodeIds.flatMap(nodeId => { try { groupTarget(s, { runId: r.id, taskId: t.id, baseRevision: r.revision, groupId: b.groupId, nodeId, reason: '复核组参考' }); return [{ runId: r.id, taskId: t.id, baseRevision: r.revision, groupId: b.groupId, nodeId }]; } catch { return []; } }))));
    const selectedIds = new Set([...tasks.slice(offset, offset + limit).map(t => t.nodeId), ...sources.slice(offset, offset + limit).map(n => n.nodeId)]);
    const candidateRunIds = new Set([...tasks, ...textTargets, ...consumers, ...references].map(v => v.runId));
    keep({ tasks, sources, textTargets, texts, consumers, references });
    // 输出消费者可经普通组、直接边或原任务输入传播；只取这部分节点的完整语义。
    for (let changed = true; changed;) {
      changed = false; const add = (id: string) => { if (!related.has(id)) { related.add(id); changed = true; } };
      for (const node of s.board.nodes) { if (related.has(node.id) && node.parentId) add(node.parentId); if (node.parentId && related.has(node.parentId)) add(node.id); }
      for (const edge of s.board.edges ?? []) if (related.has(edge.source) || related.has(edge.target)) { add(edge.source); add(edge.target); }
      for (const run of runs) for (const task of run.tasks) if (related.has(task.nodeId)) {
        task.inputs.forEach(add); for (const id of task.dependsOn) { const source = run.tasks.find(t => t.id === id); if (source) add(source.nodeId); }
        for (const binding of task.groupInputs?.bindings ?? []) { add(binding.groupId); binding.contextNodeIds.forEach(add); }
      }
    }
    // 其他run仅保留发现消费者/重复归属所需身份，不把无关完成或进度当成本轮变化。
    keep(s.runs.map(r => ({ id: r.id, boardId: r.boardId, applied: r.applied, tasks: r.tasks.map(t => ({ id: t.id, nodeId: t.nodeId, kind: t.kind, inputs: t.inputs })) })));
    for (const run of runs) if (candidateRunIds.has(run.id) || run.tasks.some(t => related.has(t.nodeId))) {
      keep({ id: run.id, revision: run.revision, applied: run.applied, applying: run.applying, activeSince: run.activeSince, status: run.status, designBound: !!run.designBinding, directorBound: !!run.directorBinding,
        outputReceipt: run.assetReplacement && { id: run.assetReplacement.id, phase: run.assetReplacement.phase, operation: run.assetReplacement.operation, baseRevision: run.assetReplacement.baseRevision, finishedAt: run.assetReplacement.finishedAt, scope: run.assetReplacement.sharedOutput?.scope.signature } });
      for (const t of run.tasks) if (related.has(t.nodeId)) { keep({ id: t.id, nodeId: t.nodeId, kind: t.kind, status: t.status, inputs: t.inputs, dependsOn: t.dependsOn, outputAssetIds: t.outputAssetIds, inputSignature: t.inputSignature, outputFingerprint: t.outputFingerprint, textContract: !!t.textContract, contentReviewPending: t.contentReviewPending, groupInputs: t.groupInputs,
        attempts: t.attempts.map(a => ({ id: a.id, status: a.status, startedAt: a.startedAt, finishedAt: a.finishedAt, signature: a.signature, outputFingerprint: a.outputFingerprint, assetIds: a.assetIds, reviews: a.contentReviews?.map(r => r.status) })) }); keep(t.data, true); }
    }
    for (const node of s.board.nodes) if (related.has(node.id) || selectedIds.has(node.id)) {
      keep({ id: node.id, type: node.type, parentId: node.parentId, ...(selectedIds.has(node.id) ? { selected: !!node.selected } : {}), ignored: node.data.ignored, status: node.data.status, ...(related.has(node.id) && (node.parentId || node.type === 'group') ? { position: node.position } : {}) });
      if (related.has(node.id)) keep(Object.fromEntries(Object.entries(node.data).filter(([key]) => !['status', 'error', 'progress', 'rev', 'inputSig', 'history', 'name'].includes(key))), true);
    }
    keep((s.board.edges ?? []).filter(e => related.has(e.source) || related.has(e.target)).map(e => ({ id: e.id, source: e.source, target: e.target, sourceHandle: (e as { sourceHandle?: string | null }).sourceHandle, targetHandle: (e as { targetHandle?: string | null }).targetHandle })));
    const boardNodeIds = new Set(s.board.nodes.map(n => n.id)), outputIds = new Set(tasks.flatMap(t => t.outputAssetIds)), sourcePaths = new Set(s.board.nodes.filter(n => n.type === 'image').map(n => n.data.src));
    keep(s.assets.filter(a => ['image', 'video'].includes(a.kind) && (outputIds.has(a.id) || !a.deletedAt && p.isLocal(a) && (sourcePaths.has(a.path) || assetVisibleOnBoard(a, s.board.activeId, boardNodeIds) && (kind === undefined || a.kind === kind)))).map(a => ({ id: a.id, kind: a.kind, boardId: a.boardId, nodeId: a.nodeId, path: a.path, deletedAt: a.deletedAt, name: a.name, width: a.width, height: a.height })));
    // 冻结实际返回资产页的当前输出归属；生产节点不在related集合时picked漂移也必须计入。
    keep(scopeAssetIds.map(id => ({ id, current: s.assets.some(a => a.id === id && isCurrentTaskOutput(s, tasks, a)) })));
    return facts;
  };
  const staticImage = (s: State, nodeId: string) => {
    const nodes = s.board.nodes.filter(n => n.id === nodeId), node = nodes[0];
    if (!s.board.edges || nodes.length !== 1 || !node || node.type !== "image" || node.parentId || node.data.ignored || ["running", "queued"].includes(String(node.data.status)) || s.board.edges.some(e => e.target === nodeId) || typeof node.data.src !== "string" || !node.data.src || /^(data:|blob:)/iu.test(node.data.src)) fail("输入来源必须是当前画布稳定、独立、无上游的静态image节点。");
    const assets = s.assets.filter(a => !a.deletedAt && a.kind === "image" && p.isLocal(a) && p.imageSource?.(node, a));
    if (assets.length !== 1) fail("静态图片节点须对应唯一已登记的本地图库图片，不能猜测节点与资产映射。");
    return { node, asset: assets[0] };
  };
  const discoverInputConsumers = (s: State, nodeId: string) => {
    const source = staticImage(s, nodeId), boardEdges = [...s.board.edges!], consumers = [], relations = [];
    for (const run of s.runs.filter(r => r.applied && r.boardId === s.board.activeId)) {
      for (const task of run.tasks.filter(t => ["imageGen", "videoGen", "comfy"].includes(t.kind) && t.inputs.includes(nodeId))) {
        const nodes = s.board.nodes.filter(n => n.id === task.nodeId), edges = s.board.edges!.filter(e => e.source === nodeId && e.target === task.nodeId);
        const owners = s.runs.filter(r => r.applied && r.boardId === s.board.activeId).flatMap(r => r.tasks.filter(t => t.nodeId === task.nodeId));
        if (s.runs.filter(r => r.id === run.id).length !== 1 || run.tasks.filter(t => t.id === task.id).length !== 1 || owners.length !== 1 || nodes.length !== 1 || nodes[0].type !== task.kind || task.inputs.filter(id => id === nodeId).length !== 1 || edges.length > 1) fail("明确图片的消费者归属、节点或直接连线不唯一，未返回猜测映射。");
        if (!edges.length) continue; // 陈旧inputs不能代替真实直接边。
        if (boardEdges.filter(e => e.id === edges[0].id).length !== 1) fail("明确图片的直接边ID不唯一，未返回歧义消费者。");
        consumers.push({ runId: run.id, taskId: task.id, nodeId: task.nodeId, baseRevision: run.revision, kind: task.kind, status: task.status, oldNodeId: nodeId, oldAssetId: source.asset.id });
        relations.push({ runId: run.id, taskId: task.id, inputs: task.inputs, dependsOn: task.dependsOn, target: semanticSignature(nodes[0], boardEdges), edge: edges[0] });
      }
    }
    return { nodeId, consumers, signature: agentFingerprint({ source: { nodeId, semantic: semanticSignature(source.node, boardEdges), asset: source.asset }, consumers, relations }) };
  };
  const inputTarget = (s: State, q: InputRequest, explicitConsumer = false) => {
    if (!p.previewInput || !p.applyInput || !p.imageSource) fail("当前宿主尚未开放原输入重绑桥。");
    const { run, task, node } = mediaTarget(s, q, explicitConsumer), old = staticImage(s, q.oldNodeId), next = staticImage(s, q.newNodeId);
    if (!task.inputs.includes(q.oldNodeId) || task.inputs.includes(q.newNodeId) || s.board.edges!.filter(e => e.source === q.oldNodeId && e.target === node.id).length !== 1 || s.board.edges!.some(e => e.source === q.newNodeId && e.target === node.id)) fail("旧节点不是本任务已有的唯一直接输入，或新节点已经连接；不会猜测或新造连线。");
    return { run, task, old, next };
  };
  const staticTextNode = (s: State, nodeId: string, observedDraft = false) => {
    const nodes = s.board.nodes.filter(n => n.id === nodeId), node = nodes[0];
    if (nodes.length !== 1 || !node || !["prompt", "note"].includes(node.type) || node.data.ignored || ["running", "queued"].includes(String(node.data.status)) || typeof node.data.text !== "string" || !observedDraft && !node.data.text.trim() || node.data.text.length > 12000 || /data:[^;]+;base64,/iu.test(node.data.text)) fail("只能采用本板1–12000字的真实静态提示词或便签正文。");
    return node;
  };
  const textTarget = (s: State, q: BaseRequest) => {
    const runs = s.runs.filter(r => r.id === q.runId), run = runs[0], tasks = run?.tasks.filter(t => t.id === q.taskId), task = tasks?.[0];
    if (runs.length !== 1 || !run || run.boardId !== s.board.activeId || !belongs(run, s) || run.revision !== q.baseRevision || !run.applied || run.applying || ["canceled", "running", "planning"].includes(run.status) || tasks?.length !== 1 || !task || !["prompt", "note"].includes(task.kind) || task.status !== "succeeded" || task.textContract || task.contentReviewPending || task.inputs.length || task.dependsOn.length || s.board.edges?.some(e => e.target === task.nodeId)) fail("只允许当前对话/明确选区的原已确认静态文字任务；正文合同及依赖任务不由此入口代领。");
    if (s.runs.some(r => r.boardId === run.boardId && pending(r)) || s.board.nodes.some(n => ["running", "queued"].includes(String(n.data.status)))) fail("当前画布有在途或未知调用，先核对原任务。");
    const node = staticTextNode(s, task.nodeId, true);
    if (node.type !== task.kind || !s.board.edges) fail("原静态文字节点归属或连线尚待核对。");
    return { run, task, node };
  };
  const userTextSource=(s:State,q:NonNullable<StaticTextRequest['userText']>):Omit<StaticTextSource,'sha256'>=>{
    const turn=s.userTextTurn;if(!turn||turn.messageId!==q.messageId)fail('该引文不属于当前真实用户轮次，请重新读取正文来源。');
    const start=turn.text.indexOf(q.quote);if(start<0||turn.text.indexOf(q.quote,start+1)>=0)fail('引文未在本轮用户原文中唯一逐字匹配，未采用模型改写。');
    return {messageId:turn.messageId,assistantMessageId:turn.assistantMessageId,start,end:start+q.quote.length,text:turn.text.slice(start,start+q.quote.length),signature:stable(turnCore(turn))};
  };
  const textSource = (s: State, q: StaticTextRequest):Omit<StaticTextSource,'sha256'> => {
    if(q.userText)return userTextSource(s,q.userText);
    const { task } = textTarget(s, q), node = staticTextNode(s, q.sourceNodeId!);
    const claims = s.runs.flatMap(r => r.tasks.filter(t => t.nodeId === node.id).map(t => ({ runId: r.id, taskId: t.id })));
    if (node.id !== task.nodeId && (node.parentId || s.board.edges!.some(e => e.target === node.id) || claims.length) || node.id === task.nodeId && (claims.length !== 1 || claims[0].runId !== q.runId || claims[0].taskId !== q.taskId)) fail("文字来源须未被其他任务认领；只能采用独立静态原文或本目标当前真实草稿。");
    return { nodeId: node.id, text: String(node.data.text), signature: semanticSignature(node, [...s.board.edges!]) };
  };
  const currentText = async (ctx: CallerCtx, e: Entry & { kind: "static-text" }) => {
    const s = await read(ctx, e.identity), source = textSource(s, e.request), actual = { ...source, sha256: await textSHA(source.text) };
    const latest = await read(ctx, e.identity);
    const { node } = textTarget(latest, e.request);
    if (semanticSignature(node, [...latest.board.edges!]) !== e.text!.request.baseNodeSignature || stable(textSource(latest, e.request)) !== stable(source) || stable(actual) !== stable(e.textSource)) fail("来源原文、SHA、归属或目标版本已变化，请重新预览。");
    return latest;
  };
  const inputMapping = (q: InputRequest, c: InputConsumer) => ({ oldNodeId: c.oldNodeId ?? q.oldNodeId, newNodeId: c.newNodeId ?? q.newNodeId });
  const batchRequest = (q: InputRequest, boardId: string): AgentConsumerReplacementRequest => ({ reason: q.reason, consumers: q.consumers!.map(c => ({ runId: c.runId, boardId, taskId: c.taskId, ...inputMapping(q, c) })) });
  const batchTargets = (s: State, q: InputRequest, selected = false) => {
    inputTarget(s, q, selected); // 限定私有所选原图证明；不放宽其他primary或全局belongs。
    if (!q.consumers || !p.previewInputBatch || !p.assertInputBatchCurrent || !p.applyInputBatch) fail("当前宿主未接原输入集合端口，未循环单目标采用。");
    return q.consumers.map(c => inputTarget(s, { ...q, ...c, ...inputMapping(q, c) }, true));
  };
  const checkBatch = (s: State, q: InputRequest, batch: AgentConsumerReplacementPlan, selected = false) => {
    const targets = batchTargets(s, q, selected), expected = batchRequest(q, s.board.activeId);
    if (batch.schemaVersion !== 2 || batch.kind !== "consumer-image-replacement" || batch.boardId !== s.board.activeId || batch.reason !== q.reason || batch.newModelCalls !== 0 || batch.canIncreaseBudget !== false || stable(batch.consumers) !== stable(expected.consumers) || batch.children.length !== q.consumers!.length) fail("原输入集合预览成员或完整原子计划不匹配，未发放句柄。");
    batch.children.forEach((child, index) => {
      const c = q.consumers![index], target = targets[index], i = child.intent, mapping = inputMapping(q, c);
      if (child.schemaVersion !== 1 || child.frozen.runId !== c.runId || child.frozen.boardId !== batch.boardId || child.frozen.revision !== c.baseRevision || i.kind !== "asset-replacement" || i.targetTaskId !== c.taskId || i.oldNodeId !== mapping.oldNodeId || i.newNodeId !== mapping.newNodeId || i.oldAssetId !== target.old.asset.id || i.newAssetId !== target.next.asset.id || i.reason !== q.reason || child.affectedTaskIds.length !== 1 || child.affectedTaskIds[0] !== c.taskId || batch.status === "ready" && (child.status !== "ready" || child.route?.kind !== "runtime-input-rebind" || child.route.taskId !== c.taskId || child.route.downstreamScope)) fail("集合子计划的版本、静态来源或原叶scope已变化。");
    });
    return targets;
  };
  const selection=(s:State)=>stable(s.board.nodes.filter(n=>n.selected).map(n=>n.id).sort());
  const userImageCandidates=(s:State)=>{
    const nodes=s.board.nodes.filter(n=>n.type==='image'&&!n.parentId&&!n.data.ignored&&!['running','queued'].includes(String(n.data.status))&&!s.board.edges?.some(e=>e.target===n.id)&&typeof n.data.src==='string'&&n.data.src&&!/^(data:|blob:)/iu.test(n.data.src));
    const sources=nodes.flatMap(n=>{if(!s.assets.some(a=>!a.deletedAt&&a.kind==='image'&&p.isLocal(a)&&p.imageSource?.(n,a)))return[];return[staticImage(s,n.id)];});
    const assets=visibleAssets(s).filter(a=>a.kind==='image'&&/\.(png|jpe?g|webp)$/iu.test(a.path));
    // 旧资产可通过本板节点引用而可见；不把缺失/截断的候选集合当唯一匹配。
    for(const source of sources)if(!assets.some(a=>a.id===source.asset.id))assets.push(source.asset);
    if(assets.length>256||new Set(assets.map(a=>a.id)).size!==assets.length||assets.some(a=>s.assets.filter(v=>v.id===a.id).length!==1))fail('本板图片登记不唯一或超出有界核对范围，未猜测来源。');
    return {sources,assets,signature:agentFingerprint({sources:sources.map(v=>({nodeId:v.node.id,semantic:semanticSignature(v.node,[...(s.board.edges??[])]),asset:v.asset})),assets})};
  };
  const matchUserImage=async(s:State,index:number,ctx:CallerCtx,replacement=false):Promise<UserImageSource>=>{
    if(!p.peek||!p.watchInputReference||!p.readInputReference||!p.readUserImageReference||!p.imageSource)fail('当前宿主尚未开放本轮原图片引用核对。');
    const turn=s.userTextTurn,src=turn?.images?.[index-1];if(!turn||turn.referenceMode==='none'||typeof src!=='string'||!src)fail('本轮没有可用的真实图片引用，请使用本轮已发送的原图。');
    const candidates=userImageCandidates(s),identity={boardId:s.board.activeId,conversationId:s.conversationId},selected=selection(s),captured=captureInputTurn(turn);
    const check=()=>{channel(ctx);const latest=p.peek!();if(stable(p.identity())!==stable(identity)||selection(latest)!==selected||!captured.matchesTurn(latest.userTextTurn)||userImageCandidates(latest).signature!==candidates.signature)fail('核对原图片期间，本轮引用、完整选区或本板来源已变化。');};
    if(!replacement&&!src.startsWith('data:')&&!candidates.sources.some(v=>[String(v.node.data.src),v.asset.path,p.inputReferenceSource?.(v.asset)].includes(src)))fail('本轮图片未对应本板已有的本地来源，未下载或新建引用。');
    check();const proof=await p.readUserImageReference(src,ctx.signal!,check);check();let total=0;const matches:AssetItem[]=[];
    if(!/^[a-f0-9]{64}$/u.test(proof.sha256)||!Number.isSafeInteger(proof.byteLength)||proof.byteLength<1||proof.byteLength>128*1024*1024||!['png','jpg','webp'].includes(proof.format))fail('本轮图片缺少真实有界字节凭证。');
    for(const asset of candidates.assets){const format=inputReferenceFormat(asset);check();const actual=await p.readInputReference(asset.id,ctx.signal!,check);check();if(actual.media.id!==asset.id||actual.media.path!==asset.path||actual.media.kind!=='image'||actual.format!==format||!Number.isSafeInteger(actual.byteLength)||actual.byteLength<1||actual.byteLength>128*1024*1024||(total+=actual.byteLength)>256*1024*1024||!/^[a-f0-9]{64}$/u.test(actual.media.sha256))fail('本地图片的实际字节或登记凭证不完整，未猜测匹配。');if(actual.media.sha256===proof.sha256&&actual.byteLength===proof.byteLength&&actual.format===proof.format)matches.push(asset);}
    check();if(!matches.length&&replacement)return{...proof,index,metadata:candidates.signature,needsImport:true};if(matches.length!==1)fail('本轮原图没有唯一的本地资产字节匹配，请明确原图片。');const sources=candidates.sources.filter(v=>v.asset.id===matches[0].id);
    if(sources.length>1||!replacement&&sources.length!==1)fail('本轮图片对应多个或缺失静态来源，请明确图片。');return{...proof,index,...(sources[0]?{nodeId:sources[0].node.id}:{}),assetId:matches[0].id,metadata:candidates.signature};
  };
  const inputSnapshot=(s:State,q:InputRequest)=>{
    const discovered=discoverInputConsumers(s,q.oldNodeId);
    if(!discovered.consumers.some(c=>c.runId===q.runId&&c.taskId===q.taskId&&c.baseRevision===q.baseRevision))fail('所选旧图没有唯一的原直接消费者，不能接续其他任务。');
    const targets=q.consumers?batchTargets(s,q,q.replacementUserImageIndex===undefined):[inputTarget(s,q,q.replacementUserImageIndex===undefined)];
    return agentFingerprint({discovery:discovered.signature,targets:targets.map(v=>({run:v.run,node:semanticSignature(s.board.nodes.find(n=>n.id===v.task.nodeId)!,[...s.board.edges!]),old:v.old,next:v.next}))});
  };
  const selectedInput=(s:State,q:InputRequest,ctx:CallerCtx):InputSelection|undefined=>{
    const run=s.runs.find(r=>r.id===q.runId);if(run&&belongs(run,s))return;
    if(!p.peek||!p.watchInputReference||!p.linkInputContinuation||!s.userTextTurn||!s.board.nodes.some(n=>n.id===q.oldNodeId&&n.selected)||!Array.isArray(ctx.selectedNodeIds)||selection(s)!==stable([...ctx.selectedNodeIds].sort()))fail('旧会话任务须来自本轮真实所选原静态图，不能只凭模型列出的任务ID接续。');
    return {...captureInputTurn(s.userTextTurn),selection:selection(s),snapshot:inputSnapshot(s,q),previousId:q.consumers?run?.inputRebindBatch?.id:run?.inputRebind?.id};
  };
  const userImageInput=async(s:State,q:InputRequest,ctx:CallerCtx):Promise<InputSelection>=>{
    if(!p.linkInputContinuation||!Array.isArray(ctx.selectedNodeIds)||selection(s)!==stable([...ctx.selectedNodeIds].sort()))fail('本轮完整选区尚未核定，未接续原任务。');
    const image=await matchUserImage(s,q.userImageIndex!,ctx),latest=p.peek!();if(image.nodeId!==q.oldNodeId)fail('原消费者未使用本轮指定的图片来源，未接续其他任务。');const run=latest.runs.find(r=>r.id===q.runId);
    return {...captureInputTurn(latest.userTextTurn!),selection:selection(latest),snapshot:inputSnapshot(latest,q),previousId:q.consumers?run?.inputRebindBatch?.id:run?.inputRebind?.id,userImage:image};
  };
  const inputAuthority=(s:State,q:InputRequest):InputAuthority=>{
    const run=s.runs.find(r=>r.id===q.runId);if(!run||!belongs(run,s))fail('新图片只证明素材来源，不能接续未关联的其他任务。');
    if(run.conversationId===s.conversationId)return{kind:'conversation'};if(s.linkedRunIds.includes(run.id))return{kind:'linked'};return{kind:'selected',nodeIds:run.tasks.filter(t=>s.board.nodes.some(n=>n.id===t.nodeId&&n.selected)).map(t=>t.nodeId).sort()};
  };
  const assertInputAuthority=(s:State,q:InputRequest,authority:InputAuthority)=>{
    const run=s.runs.find(r=>r.id===q.runId);if(!run||!belongs(run,s)||authority.kind==='conversation'&&run.conversationId!==s.conversationId||authority.kind==='linked'&&!s.linkedRunIds.includes(run.id)||authority.kind==='selected'&&!authority.nodeIds.every(id=>run.tasks.some(t=>t.nodeId===id)&&s.board.nodes.some(n=>n.id===id&&n.selected)))fail('原任务的会话或原委托授权已变化，未采用新图片。');
  };
  const replacementImageInput=async(s:State,q:InputRequest,ctx:CallerCtx):Promise<InputSelection>=>{
    const authority=inputAuthority(s,q);if(!Array.isArray(ctx.selectedNodeIds)||selection(s)!==stable([...ctx.selectedNodeIds].sort()))fail('本轮完整选区尚未核定。');
    const image=await matchUserImage(s,q.replacementUserImageIndex!,ctx,true),latest=p.peek!();assertInputAuthority(latest,q,authority);if(image.nodeId!==q.newNodeId)fail('换入节点不是本轮指定的新图片，请先准备已有引用。');
    return{...captureInputTurn(latest.userTextTurn!),selection:selection(latest),snapshot:inputSnapshot(latest,q),userImage:image,replacement:authority};
  };
  const assertSelection=(s:State,scope:InputSelection)=>{if(selection(s)!==scope.selection||!scope.matchesTurn(s.userTextTurn)||scope.userImage&&userImageCandidates(s).signature!==scope.userImage.metadata)fail('原图片、完整选区或本轮消息正文已变化，原接续句柄失效。');};
  const assertSelectedInput=(s:State,q:InputRequest,scope:InputSelection)=>{assertSelection(s,scope);if(scope.replacement)assertInputAuthority(s,q,scope.replacement);if(inputSnapshot(s,q)!==scope.snapshot)fail('所选来源、原消费者或完整任务版本已变化，未接续。');};
  const verifyUserImage=async(ctx:CallerCtx,q:InputRequest,scope:InputSelection)=>{assertSelectedInput(p.peek!(),q,scope);if(scope.userImage){const actual=await matchUserImage(p.peek!(),scope.userImage.index,ctx,!!scope.replacement);assertSelectedInput(p.peek!(),q,scope);if(stable(actual)!==stable(scope.userImage))fail('本轮图片或现有来源的实际字节已变化，请重新预览。');}};
  const hasSelectedIntent=(e:Entry)=>{
    if(e.kind!=='input'||!e.inputSelection)return false;const s=p.peek!(),r=s.runs.find(r=>r.id===e.request.runId),q=e.request;
    if(e.batch){const record=r?.inputRebindBatch;return !!record&&record.id!==e.inputSelection.previousId&&record.boardId===e.identity.boardId&&record.ownerRunId===q.runId&&record.reason===q.reason&&record.members.length===q.consumers!.length&&q.consumers!.every(c=>record.members.some(m=>m.runId===c.runId&&m.taskId===c.taskId&&m.baseRevision===c.baseRevision&&m.oldSource.nodeId===inputMapping(q,c).oldNodeId&&m.newSource.nodeId===inputMapping(q,c).newNodeId));}
    const record=r?.inputRebind;return !!record&&record.id!==e.inputSelection.previousId&&record.boardId===e.identity.boardId&&record.runId===q.runId&&record.taskId===q.taskId&&record.baseRevision===q.baseRevision&&record.reason===q.reason&&record.oldSource.nodeId===q.oldNodeId&&record.newSource.nodeId===q.newNodeId;
  };
  const entry = (handle: string, ctx: CallerCtx, kind: Entry["kind"]) => {
    channel(ctx); const e = handles.get(handle), identity = p.identity();
    if (!e || e.expiresAt <= now()) fail("预览句柄不存在或已过期；重启后须重新预览，不会偷偷执行。");
    if (e.kind !== kind) fail("输入与产物采用句柄不可混用，请使用原预览对应的工具。");
    if (!identity || e.identity.boardId !== ctx.boardId || identity.boardId !== e.identity.boardId || identity.conversationId !== e.identity.conversationId || e.signal !== ctx.signal) fail("预览不属于当前对话、画布或本轮调用，请重新预览。");
    if(e.inputSelection){assertSelection(p.peek!(),e.inputSelection);if(e.inputSelection.replacement&&e.kind==='input')assertInputAuthority(p.peek!(),e.request,e.inputSelection.replacement);}
    return e;
  };
  const remember = (value: Omit<EntryFields, "expiresAt"> & EntryTarget) => {
    if (new TextEncoder().encode(JSON.stringify(value.group ?? value.text ?? value.batch ?? value.shared ?? value.plan)).byteLength > 2 * 1024 * 1024) fail("完整预览超过本轮句柄边界，未截断或执行。");
    for (const [key, old] of handles) if (old.expiresAt <= now() && old.phase !== "applying" && old.phase !== "checking") handles.delete(key);
    if (handles.size >= MAX_HANDLES) fail("本轮未结束预览过多，请稍后重新预览。");
    const handle = nonce(), expiresAt = now() + TTL;
    if (handles.has(handle)) fail("本轮句柄冲突，未执行。");
    handles.set(handle, { ...value, expiresAt }); return { handle, expiresAt };
  };
  const receipt = (s: State, e: Entry, transactionId?: string) => {
    const run = s.runs.find(r => r.id === e.request.runId);
    if (!run || run.boardId !== e.identity.boardId) fail("原采用结果尚待核对，不会重新提交。");
    const seen = new Set<string>();
    if(e.kind==="group-reference"){
      const expected=e.group!.prepared;let record=run.groupInputAdoption;
      while(record&&record.id!==expected.id){if(seen.has(record.id)||seen.size>=32)fail("组参考原历史重复或越界。");seen.add(record.id);record=record.previous;}
      const core=(r:typeof expected)=>{const{phase:_phase,finishedAt:_finished,...rest}=r;return rest},x=expected.referenceReplacement!,node=s.board.nodes.find(n=>n.id===e.request.nodeId);
      if(!record||record.phase!=="committed"||!Number.isFinite(record.finishedAt)||record.finishedAt!<record.preparedAt||stable(core(record))!==stable(core(expected))||run.revision<expected.baseRevision+1||node?.data.src!==x.afterNode.data.src||!run.tasks.find(t=>t.id===e.request.taskId)?.groupInputs?.bindings.some(b=>b.groupId===e.request.groupId&&b.contextNodeIds.includes(e.request.nodeId)))fail("未核到原组参考同ID完整已提交结果；不会重复采用。");
      const tasks=run.tasks.filter(t=>t.id===e.request.taskId),task=tasks[0],change=expected.changes.find(c=>c.taskId===e.request.taskId),members=s.board.nodes.filter(n=>n.parentId===e.request.groupId);
      if(tasks.length!==1||!["imageGen","videoGen"].includes(task.kind)||stable({dependsOn:task.dependsOn,groupInputs:task.groupInputs})!==stable(change?.after)||stable(node)!==stable(x.afterNode)||agentFingerprint({activeId:s.board.activeId,nodes:s.board.nodes,edges:s.board.edges})!==x.afterBoardFingerprint)fail("组参考已提交但最终节点、组声明或完整画布变化，结果待核对，不会重复采用。");
      for(const owner of s.runs)if(owner.boardId===run.boardId)for(const current of owner.tasks)if(members.some(n=>n.id===current.nodeId)||(owner.id!==run.id||current.id!==task.id)&&(current.nodeId===task.nodeId||current.groupInputs?.bindings.some(b=>b.groupId===e.request.groupId)))fail("组静态成员或消费者已被其他任务认领，结果待核对，不会重复采用。");
      return{kind:"agent-input-adoption",scope:"group-reference",status:"committed",runId:run.id,taskId:e.request.taskId,boardId:run.boardId,transactionId:record.id,revision:expected.baseRevision+1,nodeId:e.request.nodeId,oldAssetId:x.beforeFile.asset.id,newAssetId:x.afterFile.asset.id,affectedTaskIds:[...record.affected],modelsAdded:0};
    }
    if (e.kind === "static-text") {
      const expected = e.text!.record; let record = run.staticTextAdoption;
      while (record && record.id !== (transactionId ?? expected.id)) { if (seen.has(record.id) || seen.size >= 32) fail("原文字采用历史重复或越界。"); seen.add(record.id); record = record.previous; }
      const tasks = run.tasks.filter(t => t.id === e.request.taskId), task = tasks[0], nodes = s.board.nodes.filter(n => n.id === expected.targetNodeId), accepted = task?.acceptedStaticText;
      const core = (r: typeof expected) => { const { phase: _phase, finishedAt: _finished, ...value } = r; return value; };
      if (!record || record.id !== expected.id || record.phase !== "committed" || !Number.isFinite(record.finishedAt) || record.finishedAt! < record.preparedAt || stable(core(record)) !== stable(core(expected)) || run.revision < expected.baseRevision + 1 || tasks.length !== 1 || nodes.length !== 1 || task.kind !== nodes[0].type || task.nodeId !== expected.targetNodeId || task.status !== "succeeded" || nodes[0].data.text !== expected.afterText || accepted?.source !== "manual-adoption" || accepted.transactionId !== record.id || accepted.text !== expected.afterText || accepted.inputSignature !== expected.afterSignature || accepted.outputFingerprint !== expected.afterFingerprint || task.inputSignature !== expected.afterSignature || task.outputFingerprint !== expected.afterFingerprint) fail("未核到本次完整已提交文字采用与当前正文；结果待核对，不会重复采用。");
      if(e.request.userText&&stable(userTextSource(s,e.request.userText))!==stable(sourceCore(e.textSource!)))fail('已提交采用的本轮用户原文发生变化，回执尚待核对。');
      return { kind: "agent-static-text-adoption", status: "committed", runId: run.id, taskId: task.id, boardId: run.boardId, transactionId: record.id, revision: expected.baseRevision + 1, ...(e.request.userText?{sourceMessageId:e.textSource!.messageId,sourceStart:e.textSource!.start,sourceEnd:e.textSource!.end}:{sourceNodeId:e.request.sourceNodeId}), sourceSHA256: e.textSource!.sha256, affectedTaskIds: [...record.affected], modelsAdded: 0 };
    }
    if (e.kind === "input") {
      if (e.batch) {
        const request = e.request, expected = request.consumers!, runIds = [...new Set(expected.map(c => c.runId))].sort();
        const history = (r: AgentRuntimeRun) => { const records: AgentInputRebindBatchRecord[] = [], ids = new Set<string>(); for (let item = r.inputRebindBatch; item; item = item.previous) { if (ids.has(item.id) || ids.size >= 8) fail("原batch副本历史重复或越界，保留待核对。"); ids.add(item.id); records.push(item); } return records; };
        const record = history(run).find(r => (!transactionId || r.id === transactionId) && r.phase === "committed" && r.boardId === run.boardId && r.reason === request.reason && r.members?.length === expected.length && expected.every(c => r.members.some(m => m.runId === c.runId && m.taskId === c.taskId && m.baseRevision === c.baseRevision)));
        if (!record || record.schemaVersion !== 2 || stable(record.runIds) !== stable(runIds) || record.beforeRuns.length !== runIds.length || new Set(record.members.map(m => JSON.stringify([m.runId, m.taskId]))).size !== expected.length) fail("缺本次完整committed inputRebindBatch，不能用single回执冒充集合。");
        const core = (r: AgentInputRebindBatchRecord) => { const { ownerRunId: _owner, previous: _previous, ...value } = r; return value; };
        const revisions = runIds.map(runId => {
          const owners = s.runs.filter(r => r.id === runId), peer = owners[0], copies = peer ? history(peer).filter(r => r.id === record.id) : [], local = copies[0], baseRevision = expected.find(c => c.runId === runId)!.baseRevision;
          if (owners.length !== 1 || peer.boardId !== run.boardId || peer.revision < baseRevision + 1 || copies.length !== 1 || local.ownerRunId !== runId || local.phase !== "committed" || stable(core(local)) !== stable(core(record)) || record.beforeRuns.filter(r => r.id === runId && r.boardId === run.boardId && r.revision === baseRevision).length !== 1) fail("集合参与run缺完整同ID committed副本或原版本证明，结果待核对，不会重投。");
          return { runId, baseRevision, revision: baseRevision + 1 };
        });
        const members = expected.map((c, index) => {
          const matches = record.members.filter(m => m.runId === c.runId && m.taskId === c.taskId), m = matches[0], child = e.batch!.children[index], peer = s.runs.find(r => r.id === c.runId)!, tasks = peer.tasks.filter(t => t.id === c.taskId), intent = child.intent, mapping = inputMapping(request, c);
          if (matches.length !== 1 || tasks.length !== 1 || m.targetNodeId !== tasks[0].nodeId || m.boardId !== record.boardId || m.baseRevision !== c.baseRevision || m.reason !== request.reason || m.oldSource.nodeId !== mapping.oldNodeId || m.newSource.nodeId !== mapping.newNodeId || intent.kind !== "asset-replacement" || m.oldSource.asset.id !== intent.oldAssetId || m.newSource.asset.id !== intent.newAssetId || child.route?.kind !== "runtime-input-rebind" || m.policySignature !== child.route.policySignature || m.affected.length !== 1 || m.affected[0] !== c.taskId) fail("committed集合成员缺失、来源或原策略不匹配，未声明采用成功。");
          return { runId: c.runId, taskId: c.taskId, nodeId: m.targetNodeId, baseRevision: c.baseRevision, revision: c.baseRevision + 1, ...mapping };
        });
        return { kind: "agent-input-adoption", scope: "consumer-input-batch", status: "committed", runId: run.id, taskId: request.taskId, boardId: run.boardId, transactionId: record.id, revision: request.baseRevision + 1, oldNodeId: request.oldNodeId, newNodeId: request.newNodeId, members, revisions, modelsAdded: 0 };
      }
      for (let r = run.inputRebind; r && seen.size < 32 && !seen.has(r.id); r = r.previous) {
        seen.add(r.id);
        if (r.phase === "committed" && (!transactionId || r.id === transactionId) && r.baseRevision === e.request.baseRevision && r.runId === run.id && r.boardId === run.boardId && r.taskId === e.request.taskId && r.targetNodeId === run.tasks.find(t => t.id === e.request.taskId)?.nodeId && r.oldSource.nodeId === e.request.oldNodeId && r.newSource.nodeId === e.request.newNodeId && run.revision >= r.baseRevision + 1) return { kind: "agent-input-adoption", status: "committed", runId: run.id, taskId: r.taskId, boardId: run.boardId, transactionId: r.id, revision: r.baseRevision + 1, oldNodeId: r.oldSource.nodeId, newNodeId: r.newSource.nodeId, modelsAdded: 0 };
      }
      return fail("未读到本次完整committed原inputRebind回执；输入结果待核对，不会重复采用。");
    }
    for (let r = run.assetReplacement; r && seen.size < 32 && !seen.has(r.id); r = r.previous) {
      seen.add(r.id);
      if (r.phase === "committed" && (!transactionId || r.id === transactionId) && r.baseRevision === e.request.baseRevision && r.runId === run.id && r.boardId === run.boardId && r.taskId === e.request.taskId && r.oldAsset.id === e.request.oldAssetId && r.newAsset.id === e.request.newAssetId && r.operation===e.request.operation && run.revision >= r.baseRevision + 1) {
        if(e.request.operation==='adopt-current'){if(!p.validateCurrentProof||!e.shared?.scope.currentOutput)fail('缺原当前产物完整证明宿主。');p.validateCurrentProof(r,s.runs);const task=run.tasks.find(t=>t.id===r.taskId),node=s.board.nodes.find(n=>n.id===r.targetNodeId),asset=s.assets.find(a=>a.id===r.oldAsset.id&&!a.deletedAt);if(!task||!node||!asset||r.reason!==e.request.reason||agentFingerprint(task)!==e.shared.scope.currentOutput.sourceTaskSignature||!p.currentOutput(task.kind,node,asset)||manualState(s,e.request,e.shared,true)!==e.manualPreserved)fail('当前产物或原完成任务、完整参与者attempt/预算变化，结果待核对。');}
        if(e.request.operation==='complete-manual') { const task=run.tasks.find(t=>t.id===r.taskId),node=s.board.nodes.find(n=>n.id===r.targetNodeId),plan=e.plan!;if(!p.validateManualProof)fail('缺原人工媒体证明校验宿主。');p.validateManualProof(r,plan);const m=r.manualCompletion!,asset=s.assets.find(a=>a.id===r.newAsset.id&&!a.deletedAt);if(!task||!node||!asset||task.status!=='succeeded'||task.inputSignature!==m.inputSignature||task.outputFingerprint!==m.outputFingerprint||stable(task.outputAssetIds)!==stable(r.afterOutputAssetIds)||!p.currentOutput(task.kind,node,asset)||r.reason!==e.request.reason||stable(plan.manualMedia)!==stable(r.newAsset)||manualState(s,e.request,e.shared,true)!==e.manualPreserved)fail('人工完成回执与原输入、当前产物、媒体证明或attempt/预算不一致。');const frozen=agentFingerprint({media:plan.manualMedia,...(plan.manualVideo?{video:plan.manualVideo}:{}),...(e.shared?{scope:e.shared.scope}:{}),context:m.context});if(frozen!==plan.frozen.manual)fail('人工完成原冻结合同/完整输入与物理出口证明变化。'); }
        if (!!r.sharedOutput !== !!e.shared) fail("本次共享采用与原committed回执类型不符，保留待核对。");
        if (e.shared) {
          const value = r.sharedOutput!, scope = e.shared.scope, peers = scope.participants.filter(p => p.runId !== run.id);
          if (stable(value.scope) !== stable(scope) || value.beforePeers.length !== peers.length || !peers.length || peers.some(p => value.beforePeers.filter(b => b.id === p.runId && b.boardId === run.boardId && b.revision === p.baseRevision).length !== 1)) fail("共享回执缺少本次完整原范围或参与者快照，不能冒充单目标成功。");
          for (const participant of peers) {
            const owners = s.runs.filter(v => v.id === participant.runId), peer = owners[0], receipts = peer?.outputConsumerReceipts?.filter(v => v.id === r.id && v.ownerRunId === run.id) ?? [], v = receipts[0];
            if (owners.length !== 1 || peer.boardId !== run.boardId || peer.revision < participant.baseRevision + 1 || receipts.length !== 1 || v.phase !== "committed" || v.ownerTaskId !== r.taskId || v.runId !== peer.id || v.boardId !== run.boardId || v.baseRevision !== participant.baseRevision || v.scopeSignature !== scope.signature || stable(v.affectedTaskIds) !== stable(participant.affectedTaskIds)) fail("共享参与者缺少完整同意图committed副本，结果待核对，不会重新采用。");
          }
        }
        return { kind: "agent-output-adoption", status: "committed", runId: run.id, taskId: r.taskId, boardId: run.boardId, transactionId: r.id, revision: r.baseRevision + 1, oldAssetId: r.oldAsset.id, newAssetId: r.newAsset.id, modelsAdded: 0,...(r.operation==='complete-manual'?{operation:r.operation,completedTaskId:r.taskId,visualQuality:'unverified'}:r.operation==='adopt-current'?{operation:r.operation,preservedCurrent:true}:{}), ...(e.shared ? { scope: "shared-output", consumers: structuredClone(e.shared.scope.consumers), participants: structuredClone(e.shared.scope.participants), groupBindings: structuredClone(e.shared.scope.groupOutputs?.bindings ?? []) } : {}) };
      }
    }
    return fail("未读到本次完整committed原回执；结果待核对，不会重复采用。");
  };
  const currentReceipt = async(ctx:CallerCtx,e:Entry,transactionId?:string)=>{const s=await read(ctx,e.identity),data=receipt(s,e,transactionId);if(e.kind==='output'&&e.request.operation==='adopt-current'){if(!p.verifyCurrentReceipt)fail('缺原真实文件回执核验入口。');const snapshot=manualState(s,e.request,e.shared);await p.verifyCurrentReceipt(e.request.runId,data.transactionId,ctx.signal!);const latest=await read(ctx,e.identity);if(manualState(latest,e.request,e.shared)!==snapshot)fail('核验当前产物文件期间原记录或完整画布变化。');if(stable(receipt(latest,e,data.transactionId))!==stable(data))fail('原同步结果变化，保留待核对。');}return data;};
  const userImageSchema={type:'integer',minimum:1,maximum:32} as const;
  const contextSchema = { type: "object" as const, additionalProperties: false, properties: { runId: idSchema, inputSourceNodeId: nodeIdSchema,userImageIndex:userImageSchema,replacementUserImageIndex:userImageSchema, kind: { enum: ["image", "video"] }, offset: { type: "integer", minimum: 0, maximum: 100000 }, limit: { type: "integer", minimum: 1, maximum: 50 } } };
  const context: CapabilityDef = {
    id: TOOLS.context, meta: { category: "read", costClass: "none", output: "text", landsOnCanvas: false }, title: "查询可采用的画布媒体", risk: "read",
    description: "查询当前对话或明确选中的本板媒体任务runId/taskId/baseRevision/inputs/outputAssetIds、本板已有assetId及inputSources静态image节点。inputConsumers默认是共享本对话输入的原消费者；只选原静态输入图时，用inputSourceNodeId传真实nodeId发现本板直接消费者及版本，包括不同旧会话。本轮已发送旧原图且无选区时，用userImageIndex（从1开始）唯一核对本板本地来源，返回inputSourceNodeId和消费者，预览仍带相同userImageIndex。用户发送的是要换入的新图时，改用replacementUserImageIndex（从1开始），返回replacementImage的可选assetId/nodeId、needsImport/needsReference及真实字节证明。未入库时沿prepare_input_reference只传相同replacementUserImageIndex安全导入本轮原图；已有资产缺引用可同时传assetId，之后再预览换入。本轮图号与inputSourceNodeId查询三选一；不取历史/草稿、不下载或新增资产。新图只证明素材，不增加原任务权限。元数据不批准，覆盖仍原一次确认。可明确选择2–8项原子换图。outputConsumers是原共享/组出口真实消费者runId/taskId/nodeId/baseRevision/groupIds；consumerSelectionRequired为true须逐项明确完整consumers。consumerScopeError如实说明，不猜或漏选。runId限定任务，kind筛媒体，offset/limit分页。",
    inputSchema: contextSchema,
    validate(value) {
      const q = object(value, ["runId", "inputSourceNodeId", "userImageIndex", "replacementUserImageIndex", "kind", "offset", "limit"]);
      if (q.runId !== undefined) id(q.runId);
      if (q.inputSourceNodeId !== undefined) id(q.inputSourceNodeId, 256);
      if(q.userImageIndex!==undefined){userImageIndex(q.userImageIndex);if(q.inputSourceNodeId!==undefined)fail('本轮图片图号与画布来源须二选一。');}
      if(q.replacementUserImageIndex!==undefined){userImageIndex(q.replacementUserImageIndex);if(q.userImageIndex!==undefined||q.inputSourceNodeId!==undefined)fail('旧图定位与换入新图来源须二选一。');}
      if (q.kind !== undefined && q.kind !== "image" && q.kind !== "video") fail("媒体类型须为image或video。");
      for (const [key, min, max] of [["offset", 0, 100000], ["limit", 1, 50]] as const) if (q[key] !== undefined && (!Number.isSafeInteger(q[key]) || Number(q[key]) < min || Number(q[key]) > max)) fail("分页范围无效。");
      return q;
    },
    confirm: () => ({ type: "none" }),
    async run(args, ctx) {
      let s = await read(ctx);const offset = Number(args.offset ?? 0), limit = Number(args.limit ?? 30),replacement=args.replacementUserImageIndex!==undefined,image=args.userImageIndex===undefined&&!replacement?undefined:await matchUserImage(s,userImageIndex(replacement?args.replacementUserImageIndex:args.userImageIndex),ctx,replacement);if(image)s=p.peek!();
      const inputDiscovery = image&&!replacement?discoverInputConsumers(s,image.nodeId!):args.inputSourceNodeId === undefined ? undefined : discoverInputConsumers(s, id(args.inputSourceNodeId, 256));
      const tasks = s.runs.filter(r => belongs(r, s) && (args.runId === undefined || r.id === args.runId)).flatMap(r => r.tasks.filter(t => ["imageGen", "videoGen", "comfy"].includes(t.kind)).map(t => ({ runId: r.id, taskId: t.id, nodeId: t.nodeId, baseRevision: r.revision, kind: t.kind, status: t.status, inputs: [...t.inputs], dependsOn: [...t.dependsOn], outputAssetIds: [...t.outputAssetIds], selected: s.board.nodes.some(n => n.id === t.nodeId && !!n.selected) })));
      const boardAssets = new Set(visibleAssets(s).map(a => a.id));
      const currentAssets = new Set(s.assets.filter(a => isCurrentTaskOutput(s, tasks, a)).map(a => a.id));
      const assets = s.assets.filter(a => (boardAssets.has(a.id) || currentAssets.has(a.id)) && (args.kind === undefined || a.kind === args.kind));
      const inputSources = args.kind === "video" ? [] : s.board.nodes.flatMap(n => {
        if (n.type !== "image") return [];
        try { const source = staticImage(s, n.id); return [{ nodeId: n.id, assetId: source.asset.id, name: name(source.asset), selected: !!n.selected }]; }
        catch { return []; } // 非独立/未登记/歧义来源不列为候选；显式preview仍给出原拒绝原因。
      });
      const staticTextTargets = s.runs.filter(r => belongs(r, s)).flatMap(r => r.tasks.flatMap(t => {
        try { const { node } = textTarget(s, { runId: r.id, taskId: t.id, baseRevision: r.revision, reason: "读取静态文字候选" }); return [{ runId: r.id, taskId: t.id, nodeId: node.id, kind: t.kind, baseRevision: r.revision, status: t.status, currentDraftAvailable: node.data.text !== t.acceptedStaticText?.text }]; }
        catch { return []; }
      }));
      const staticTextSources = s.board.nodes.flatMap(n => {
        try { const node = staticTextNode(s, n.id); if (node.parentId || s.board.edges?.some(e => e.target === node.id) || s.runs.some(r => r.tasks.some(t => t.nodeId === node.id))) return []; return [{ nodeId: node.id, kind: node.type, characters: String(node.data.text).length }]; }
        catch { return []; }
      });
      const relatedInputs = new Set(tasks.flatMap(t => t.inputs)), inputConsumers = inputDiscovery?.consumers ?? s.runs.filter(r => r.applied && r.boardId === s.board.activeId).flatMap(r => r.tasks.filter(t => ["imageGen", "videoGen", "comfy"].includes(t.kind)).flatMap(t => t.inputs.filter(nodeId => relatedInputs.has(nodeId)).flatMap(oldNodeId => {
        try { const source = staticImage(s, oldNodeId); if (s.board.nodes.filter(n => n.id === t.nodeId && n.type === t.kind).length !== 1 || s.board.edges?.filter(e => e.source === oldNodeId && e.target === t.nodeId).length !== 1) return []; return [{ runId: r.id, taskId: t.id, nodeId: t.nodeId, baseRevision: r.revision, kind: t.kind, status: t.status, oldNodeId, oldAssetId: source.asset.id }]; }
        catch { return []; }
      })));
      const outputNodeIds = tasks.slice(offset, offset + limit).map(t => t.nodeId), queryRunId = args.runId === undefined ? undefined : id(args.runId), queryKind = args.kind === 'image' || args.kind === 'video' ? args.kind : undefined, scopeAssetIds = assets.slice(offset, offset + limit).map(a => a.id);
      const beforeFacts = contextFacts(s, outputNodeIds, queryRunId, offset, limit, !!inputDiscovery, scopeAssetIds, queryKind);
      const visibleTasks = await Promise.all(tasks.slice(offset, offset + limit).map(async task => {
        let manualCompletion: {operation:'complete-manual';oldAssetId:string;kind:string;verification:string;initialImport?:true}|undefined;
        if(task.status==='pending')try{const candidate=manualTarget(s,{...task,reason:'读取原人工候选'});manualCompletion={operation:'complete-manual',oldAssetId:candidate.old.id,kind:candidate.old.kind,verification:'metadata-only-preview-required',...(candidate.initialImport?{initialImport:true as const}:{})};}catch{return task;}
        let currentOutputSync:{operation:'adopt-current';assetId:string;consumers:AgentOutputConsumerSelection[];verification:string}|undefined;
        if(task.status==='succeeded')for(const assetId of task.outputAssetIds){try{target(s,{...task,oldAssetId:assetId,newAssetId:assetId,reason:'读取原当前产物同步候选',operation:'adopt-current'});const scope=await consumerScope(s,{...task,operation:'adopt-current',oldAssetId:assetId});if(scope.participants.some(v=>v.runId!==task.runId)){if(currentOutputSync){currentOutputSync=undefined;break;}currentOutputSync={operation:'adopt-current',assetId,consumers:structuredClone(scope.consumers),verification:'metadata-only-preview-required'};}}catch{/* 原scope不支持的当前产物不列候选，普通替换仍严格校验。 */}}
        const value={...task,...(manualCompletion?{manualCompletion}:{}),...(currentOutputSync?{currentOutputSync}:{})};
        if (!p.outputConsumerScope || task.status !== "succeeded"&&!manualCompletion) return value;
        try {
          const scope = await consumerScope(s, {...task,...(manualCompletion?{operation:'complete-manual' as const}:{})}), outputConsumers = scope.consumers.map(c => {
            const owners = s.runs.filter(r => r.id === c.runId && r.boardId === s.board.activeId && r.applied), targets = owners[0]?.tasks.filter(t => t.id === c.taskId) ?? [];
            if (owners.length !== 1 || targets.length !== 1 || s.board.nodes.filter(n => n.id === targets[0].nodeId && n.type === targets[0].kind).length !== 1) fail("原消费者任务或节点归属不唯一。");
            return { runId: c.runId, taskId: c.taskId, nodeId: targets[0].nodeId, baseRevision: owners[0].revision, groupIds: [...new Set(scope.groupOutputs?.bindings.filter(b => b.runId === c.runId && b.taskId === c.taskId).map(b => b.groupId) ?? [])] };
          });
          return { ...value, outputConsumers, consumerSelectionRequired: scope.participants.some(p => p.runId !== task.runId) };
        } catch (error) { return { ...value, consumerScopeError: publicText(error instanceof Error ? error.message : error, 300) }; }
      }));
      channel(ctx);
      if (p.identity()?.boardId !== s.board.activeId || p.identity()?.conversationId !== s.conversationId) fail("查询消费者期间画布或对话已变化，请重新读取。");
      const groupReferenceTargets=s.runs.filter(r=>belongs(r,s)).flatMap(r=>r.tasks.flatMap(t=>(t.groupInputs?.bindings??[]).flatMap(b=>b.contextNodeIds.flatMap(nodeId=>{try{const q={runId:r.id,taskId:t.id,baseRevision:r.revision,groupId:b.groupId,nodeId,reason:"读取组参考"};const{node}=groupTarget(s,q);return[{...q,reason:undefined,kind:node.type}];}catch{return[]}}))));
      const userTextSource=s.userTextTurn?{messageId:s.userTextTurn.messageId,length:s.userTextTurn.text.length,sourceSHA256:await textSHA(s.userTextTurn.text),verification:'exact-user-quote-preview-required'}:undefined;
      const latest = await read(ctx,{boardId:s.board.activeId,conversationId:s.conversationId});
      if(!sameUserTurn(latest.userTextTurn,s.userTextTurn))fail('读取期间本轮用户正文变化，请重新查询。');
      if(inputDiscovery&&discoverInputConsumers(latest,inputDiscovery.nodeId).signature!==inputDiscovery.signature)fail('读取期间明确图片来源或真实消费者映射变化，请重新查询。');
      const afterFacts = contextFacts(latest, outputNodeIds, queryRunId, offset, limit, !!inputDiscovery, scopeAssetIds, queryKind);
      if (beforeFacts.length !== afterFacts.length || beforeFacts.some((value, index) => !Object.is(value, afterFacts[index]))) fail('读取期间原任务版本、输出消费者、组内容或资产变化，请重新查询。');
      const data = { boardId: s.board.activeId, verification: "metadata-only-preview-required",...(inputDiscovery?{inputSourceNodeId:inputDiscovery.nodeId}:{}),...(image?(replacement?{replacementImage:{replacementUserImageIndex:image.index,...(image.assetId?{assetId:image.assetId}:{}),...(image.nodeId?{nodeId:image.nodeId}:{}),needsImport:!!image.needsImport,needsReference:!image.nodeId,sourceSHA256:image.sha256,byteLength:image.byteLength,format:image.format,verification:"metadata-only-preview-required"}}:{userImageIndex:image.index}):{}),...(userTextSource?{userTextSource}:{}), groupReferenceTargets:groupReferenceTargets.slice(offset,offset+limit),totalGroupReferenceTargets:groupReferenceTargets.length,tasks: visibleTasks, assets: assets.slice(offset, offset + limit).map(a => ({ assetId: a.id, kind: a.kind, name: name(a), scope: currentAssets.has(a.id) ? "current-task-output" : "board-candidate", ...(Number.isFinite(a.width) ? { width: a.width } : {}), ...(Number.isFinite(a.height) ? { height: a.height } : {}) })), inputSources: inputSources.slice(offset, offset + limit), inputConsumers: inputConsumers.slice(offset, offset + limit), inputConsumersVerification: "metadata-only-preview-required", staticTextTargets: staticTextTargets.slice(offset, offset + limit), staticTextSources: staticTextSources.slice(offset, offset + limit), totalStaticTextTargets: staticTextTargets.length, totalStaticTextSources: staticTextSources.length, totalTasks: tasks.length, totalAssets: assets.length, totalInputSources: inputSources.length, totalInputConsumers: inputConsumers.length, nextOffset: offset + limit < Math.max(tasks.length, assets.length, inputSources.length, inputConsumers.length, staticTextTargets.length, staticTextSources.length,groupReferenceTargets.length) ? offset + limit : null };
      return { text: JSON.stringify(data), data };
    },
  };
  const previewSchema = { type: "object" as const, additionalProperties: false, required: ["runId", "taskId", "baseRevision", "oldAssetId", "newAssetId", "reason"], properties: { runId: idSchema, taskId: nodeIdSchema, baseRevision: { type: "integer", minimum: 1 }, oldAssetId: nodeIdSchema, newAssetId: nodeIdSchema, reason: { type: "string", minLength: 1, maxLength: 1200 }, operation:{enum:['complete-manual','adopt-current']}, consumers: { type: "array", minItems: 1, maxItems: 64, items: { type: "object", additionalProperties: false, required: ["runId", "taskId"], properties: { runId: idSchema, taskId: nodeIdSchema } } } } };
  const preview: CapabilityDef<Request> = {
    id: TOOLS.preview, meta: { category: "read", costClass: "none", output: "text", landsOnCanvas: false }, title: "预览已有中间产物采用", risk: "read", inputSchema: previewSchema, validate: validateRequest,
    description: "只读预览：runId/taskId/baseRevision来自media_context；oldAssetId是当前outputAssetIds中的旧媒体，newAssetId是本板已有同类资产，reason是采用原因。默认只替换succeeded；用户明确采用已有媒体为人工结果时，可显式operation=complete-manual，核原输入、文件及视频完整解码。manualCompletion.initialImport=true表示独立空任务中已有单图或视频候选的首次采用，此时old/newAssetId都用该候选oldAssetId，不传consumers，不假装模型生成。其他pending仍须唯一旧图片/视频。明确保留已完成产物并同步原下游时，使用currentOutputSync候选的operation=adopt-current、同一old/newAssetId及完整consumers，仅原支持顶层媒体/直接flat消费者。共享/组出口必须显式传consumers:[{runId,taskId}]完整列出outputConsumers，沿原对应事务；不传不扩权。返回私有handle，不生成。",
    confirm: () => ({ type: "none" }),
    async run(q, ctx) {
      try {
        const s = await read(ctx), identity = { boardId: s.board.activeId, conversationId: s.conversationId }, source = target(s, q);
        const request = { taskId: q.taskId, oldAssetId: q.oldAssetId, newAssetId: q.newAssetId, reason: q.reason,...(q.operation?{operation:q.operation}:{}) };
        if(q.operation&&(!p.peek||!p.watchIdentity||q.operation==='complete-manual'&&!p.validateManualProof||q.operation==='adopt-current'&&(!p.validateCurrentProof||!p.verifyCurrentReceipt)))fail('原素材更新缺本轮完整快照、取消或证明宿主，未降级执行。');
        let shared: AgentSharedOutputPreview | undefined;
        if (q.consumers) {
          if (!p.previewShared || !p.applyShared) fail("当前宿主未开放原共享预览/采用端口，未降级单目标。");
          const scope = await consumerScope(s, q, q.consumers);
          if (!scope.participants.some(p => p.runId !== q.runId)) fail("没有原外部消费者，请使用不含consumers的原单目标入口。");
          shared = structuredClone(await p.previewShared(q.runId, { ...request, consumers: q.consumers }, ctx.signal!));
          if (shared.schemaVersion !== 1 || shared.kind !== "shared-output" || stable(shared.scope) !== stable(scope)) fail("共享预览与明确的完整消费者范围不一致。");
        }
        const plan = shared?.plan ?? structuredClone(await p.preview(q.runId, q.baseRevision, request, ctx.signal!));
        const latest = await read(ctx, identity); target(latest, q);
        if (plan.schemaVersion !== 1 || plan.frozen?.runId !== q.runId || plan.frozen.boardId !== identity.boardId || plan.frozen.revision !== q.baseRevision || plan.intent?.kind !== "output-replacement" || plan.intent.targetTaskId !== q.taskId || plan.intent.oldAssetId !== q.oldAssetId || plan.intent.newAssetId !== q.newAssetId || plan.intent.reason !== q.reason || plan.intent.operation !== q.operation) fail("原预览与本次任务/资产/原因不一致，未发放采用句柄。");
        if (shared) await sharedCurrent(latest, q, shared);
        const impact = { affectedTaskIds: [...plan.affectedTaskIds], preservedTaskIds: [...plan.preservedTaskIds], retainedAssetIds: [...plan.retainAssetIds], directorShotsToUpdate: plan.director?.shots.map(v => v.segmentId) ?? [], regenerationCallsLowerBound: plan.budget.regenerationCallsLowerBound ?? plan.budget.callsLowerBound, modelsAdded: 0, autoExecute: false, ...(shared ? { participants: structuredClone(shared.scope.participants), groupBindings: structuredClone(shared.scope.groupOutputs?.bindings ?? []) } : {}) };
        if (plan.status !== "ready") return { text: "原预览未就绪；本工具未写入，也未开放共享/组集合额外权限。", data: { kind: "agent-output-adoption-preview", status: plan.status, conflicts: plan.conflicts.map(c => ({ code: publicText(c.code, 100), message: publicText(c.message, 300) })), impact } };
        if (plan.route?.kind !== "runtime-output-replacement" || !shared && !await p.isCurrent(plan)) fail("来源、输入或原预览已变化，请重新预览。");
        channel(ctx);
        const affected=shared?shared.scope.participants.reduce((n,p)=>n+p.affectedTaskIds.length,0):impact.affectedTaskIds.length,title=shortTitle(source.task.goal||source.run.goal),sharedPrompt=shared?`涉及 ${shared.scope.participants.length} 项任务，`:'';
        const prompt = q.operation==='adopt-current'?`保留「${title}」当前的「${name(source.old)}」，并同步给原下游？\n${sharedPrompt}${affected} 个受影响步骤会标记待更新。当前产物、旧素材与历史保留；本次不生成新图片或视频，也不自动运行后续步骤。`:q.operation==='complete-manual' ? `将「${name(source.next)}」作为「${title}」当前输入的人工结果，并完成这一步？\n${source.task.outputAssetIds.length===0?'首次采用当前已有候选，保留原素材归属与历史；这不是模型生成结果。':'会替换当前使用的素材，保留旧素材与历史。'}${sharedPrompt}${affected} 个受影响步骤会标记待更新。\n本次不生成新图片或视频，也不自动运行后续步骤；视觉、动作与音轨内容仍需审阅。` : `将「${title}」的「${name(source.old)}」替换为已有${source.next.kind === 'video'?'视频':'图片'}「${name(source.next)}」？\n${sharedPrompt}${affected} 个受影响步骤会标记待更新。旧素材与历史保留；${impact.directorShotsToUpdate.length?'相关镜头和交付也会标记待更新。':''}本次不生成新图片或视频，也不自动运行后续步骤。`;
        const { handle, expiresAt } = remember({ kind: "output", identity, signal: ctx.signal!, request: structuredClone(q), plan, ...(shared ? { shared } : {}),...(q.operation?{manualSnapshot:manualState(latest,q,shared),manualPreserved:manualState(latest,q,shared,true)}:{}), prompt, phase: "preview" });
        const data = { kind: "agent-output-adoption-preview", status: "ready", handle, expiresAt, runId: q.runId, taskId: q.taskId, boardId: identity.boardId, baseRevision: q.baseRevision, oldAssetId: q.oldAssetId, newAssetId: q.newAssetId,...(q.operation?{operation:q.operation}:{}), impact, ...(shared ? { scope: "shared-output", consumers: structuredClone(shared.scope.consumers) } : {}) };
        return { text: JSON.stringify(data), data };
      } catch (e) { throw Error(publicText(e instanceof Error ? e.message : e)); }
    },
  };
  const inputPreviewSchema = { type: "object" as const, additionalProperties: false, required: ["runId", "taskId", "baseRevision", "oldNodeId", "newNodeId", "reason"], properties: { runId: idSchema, taskId: nodeIdSchema, baseRevision: { type: "integer", minimum: 1 }, oldNodeId: nodeIdSchema, newNodeId: nodeIdSchema,userImageIndex:userImageSchema,replacementUserImageIndex:userImageSchema, reason: { type: "string", minLength: 1, maxLength: 1200 }, consumers: { type: "array", minItems: 2, maxItems: 8, items: { type: "object", additionalProperties: false, required: ["runId", "taskId", "baseRevision"], properties: { runId: idSchema, taskId: nodeIdSchema, baseRevision: { type: "integer", minimum: 1 }, oldNodeId: nodeIdSchema, newNodeId: nodeIdSchema } } } } };
  const previewInput: CapabilityDef<InputRequest> = {
    id: TOOLS.previewInput, meta: { category: "read", costClass: "none", output: "text", landsOnCanvas: false }, title: "预览已有图片输入替换", risk: "read", inputSchema: inputPreviewSchema, validate: validateInputRequest,
    description: "只读预览输入重绑：runId/taskId/baseRevision是primary，oldNodeId是已有直接静态图片节点，newNodeId来自inputSources且尚未连接，reason是原因。所选原图可先以media_context.inputSourceNodeId发现直接消费者。本轮已发送旧原图时，带userImageIndex，oldNodeId须是其唯一来源；本轮发送的是要换入的新图时，带replacementUserImageIndex，newNodeId须是其唯一已有引用，新图不能给陌生任务授权。两个图号互斥，均从1开始；消息/图片顺序/完整选区、原授权及版本变化会使句柄失效。仍只原inline一次覆盖确认，不自行选叶绕权。可选consumers:[{runId,taskId,baseRevision,oldNodeId?,newNodeId?}]须显式列2–8个本板原消费者并含primary，逐run版本一致。每项原/新节点须成对声明，省略沿用主项，primary须与主项一致。逐项核真实直接输入并一次确认原子batch，不循环single。无consumers保留单目标。支持范围全由core预览判定，不造线不生成。",
    confirm: () => ({ type: "none" }),
    async run(q, ctx) {
      try {
        let s = await read(ctx);const identity = { boardId: s.board.activeId, conversationId: s.conversationId }, inputSelection=q.replacementUserImageIndex!==undefined?await replacementImageInput(s,q,ctx):q.userImageIndex===undefined?selectedInput(s,q,ctx):await userImageInput(s,q,ctx);if(q.userImageIndex!==undefined||q.replacementUserImageIndex!==undefined)s=p.peek!();const source = inputTarget(s, q,inputBypass(inputSelection));
        const selectedCheck=(latest:State)=>{if(inputSelection)assertSelectedInput(latest,q,inputSelection);};
        if (q.consumers) {
          batchTargets(s, q,inputBypass(inputSelection));selectedCheck(s);
          const batch = structuredClone(await p.previewInputBatch!(batchRequest(q, identity.boardId), ctx.signal!));
          const latest = await read(ctx, identity);selectedCheck(latest);const targets = checkBatch(latest, q, batch,inputBypass(inputSelection));
          const members = q.consumers.map((c, index) => ({ ...c, ...inputMapping(q, c), affectedTaskIds: [...batch.children[index].affectedTaskIds], preservedTaskIds: [...batch.children[index].preservedTaskIds], remainingCalls: batch.children[index].budget.remainingCalls }));
          const impact = { members, modelsAdded: 0, autoExecute: false };
          if (batch.status !== "ready") return { text: "原输入集合未就绪，未写入或降级single。", data: { kind: "agent-input-adoption-preview", scope: "consumer-input-batch", status: batch.status, impact, conflicts: batch.children.flatMap(c => c.conflicts.map(v => ({ code: publicText(v.code, 100), message: publicText(v.message, 300) }))) } };
          await p.assertInputBatchCurrent!(batch, ctx.signal!); channel(ctx);if(inputSelection){selectedCheck(p.peek!());await verifyUserImage(ctx,q,inputSelection);}
          if (p.identity()?.boardId !== identity.boardId || p.identity()?.conversationId !== identity.conversationId) fail("读取输入集合期间画布或对话已变化。");
          const mappings = targets.map((target, index) => `${index + 1}.「${shortTitle(target.task.goal||target.run.goal)}」：「${name(target.old.asset)}」→「${name(target.next.asset)}」`).join("\n");
          const prompt = `${inputBypass(inputSelection)?'接续原任务。\n':''}按以下映射替换 ${members.length} 个步骤的已有图片输入？\n${mappings}\n本次涉及 ${new Set(members.map(c=>c.runId)).size} 项任务，${members.length} 个步骤会标记待更新。旧素材、已有产物、人工稿与历史保留；相关镜头和交付按实际影响更新。\n本次不生成新图片或视频，也不自动运行后续步骤。`;
          const primary = q.consumers.findIndex(c => c.runId === q.runId && c.taskId === q.taskId), { handle, expiresAt } = remember({ kind: "input", identity, signal: ctx.signal!, request: structuredClone(q), batch, plan: batch.children[primary],inputSelection, prompt, phase: "preview" });
          const data = { kind: "agent-input-adoption-preview", scope: "consumer-input-batch", status: "ready", handle, expiresAt, runId: q.runId, taskId: q.taskId, boardId: identity.boardId, baseRevision: q.baseRevision, oldNodeId: q.oldNodeId, newNodeId: q.newNodeId, impact };
          return { text: JSON.stringify(data), data };
        }
        const plan = structuredClone(await p.previewInput!(q.runId, q.baseRevision, { taskId: q.taskId, oldNodeId: q.oldNodeId, newNodeId: q.newNodeId, reason: q.reason }, ctx.signal!));
        const latest = await read(ctx, identity);selectedCheck(latest);const current = inputTarget(latest, q,inputBypass(inputSelection));
        if (source.old.asset.id !== current.old.asset.id || source.next.asset.id !== current.next.asset.id || plan.schemaVersion !== 1 || plan.frozen?.runId !== q.runId || plan.frozen.boardId !== identity.boardId || plan.frozen.revision !== q.baseRevision || plan.intent?.kind !== "asset-replacement" || plan.intent.targetTaskId !== q.taskId || plan.intent.oldNodeId !== q.oldNodeId || plan.intent.newNodeId !== q.newNodeId || plan.intent.oldAssetId !== current.old.asset.id || plan.intent.newAssetId !== current.next.asset.id || plan.intent.reason !== q.reason) fail("原输入预览与本次节点/登记资产/目标或原因不一致，未发放句柄。");
        const impact = { affectedTaskIds: [...plan.affectedTaskIds], preservedTaskIds: [...plan.preservedTaskIds], retainedAssetIds: [...plan.retainAssetIds], directorShotsToUpdate: plan.director?.shots.map(v => v.segmentId) ?? [], regenerationCallsLowerBound: plan.budget.regenerationCallsLowerBound ?? plan.budget.callsLowerBound, modelsAdded: 0, autoExecute: false };
        if (plan.status !== "ready") return { text: "原输入重绑预览未就绪，未改变连线或扩大原slice。", data: { kind: "agent-input-adoption-preview", status: plan.status, conflicts: plan.conflicts.map(c => ({ code: publicText(c.code, 100), message: publicText(c.message, 300) })), impact } };
        if (plan.route?.kind !== "runtime-input-rebind" || plan.route.taskId !== q.taskId || plan.route.oldNodeId !== q.oldNodeId || plan.route.newNodeId !== q.newNodeId || !await p.isCurrent(plan)) fail("原输入顺序、配置或来源已变化，请重新预览。");if(inputSelection){selectedCheck(p.peek!());await verifyUserImage(ctx,q,inputSelection);}
        channel(ctx);
        const prompt = `${inputBypass(inputSelection)?'接续原任务。\n':''}将「${shortTitle(source.task.goal||source.run.goal)}」使用的「${name(source.old.asset)}」替换为「${name(source.next.asset)}」？\n${impact.affectedTaskIds.length} 个受影响步骤会标记待更新。旧素材、已有产物与历史保留；${impact.directorShotsToUpdate.length?'相关镜头和交付也会标记待更新。':''}本次不生成新图片或视频，也不自动运行后续步骤。`;
        const { handle, expiresAt } = remember({ kind: "input", identity, signal: ctx.signal!, request: structuredClone(q), plan,inputSelection, prompt, phase: "preview" });
        const data = { kind: "agent-input-adoption-preview", status: "ready", handle, expiresAt, runId: q.runId, taskId: q.taskId, boardId: identity.boardId, baseRevision: q.baseRevision, oldNodeId: q.oldNodeId, newNodeId: q.newNodeId, impact };
        return { text: JSON.stringify(data), data };
      } catch (e) { throw Error(publicText(e instanceof Error ? e.message : e)); }
    },
  };
  const textPreviewSchema = { type: "object" as const, additionalProperties: false, required: ["runId", "taskId", "baseRevision", "reason"], oneOf:[{required:['sourceNodeId'],not:{required:['userText']}},{required:['userText'],not:{required:['sourceNodeId']}}], properties: { runId: idSchema, taskId: nodeIdSchema, baseRevision: { type: "integer", minimum: 1 }, sourceNodeId: nodeIdSchema, userText:{type:'object',additionalProperties:false,required:['messageId','quote'],properties:{messageId:idSchema,quote:{type:'string',minLength:1,maxLength:12000}}}, reason: { type: "string", minLength: 1, maxLength: 1200 } } };
  const previewText: CapabilityDef<StaticTextRequest> = {
    id: TOOLS.previewText, meta: { category: "read", costClass: "none", output: "text", landsOnCanvas: false }, title: "预览采用已有静态正文", risk: "read",
    description: "只读预览。目标取media_context.staticTextTargets；来源二选一：sourceNodeId为本板staticTextSources或目标当前草稿，或userText={messageId,quote}逐字引用本轮用户明确给出的替换正文，messageId取media_context.userTextSource。程序核真实原文唯一精确匹配并计算范围，保留空白换行，不接任意text/record/confirmed；仅prompt/note，不覆盖llmText合同。不写入、不生成。",
    inputSchema: textPreviewSchema,
    validate: validateStaticTextRequest, confirm: () => ({ type: "none" }),
    async run(q, ctx) {
      try {
        if (!p.previewStaticText || !p.applyStaticText || !p.peek) fail("当前宿主未接原文字采用入口。");
        if(q.userText&&!p.watchIdentity)fail('本轮用户原文缺原身份监听宿主，未降级采用。');
        const s = await read(ctx), identity = { boardId: s.board.activeId, conversationId: s.conversationId }, source = textSource(s, q), textSourceProof = { ...source, sha256: await textSHA(source.text) };
        const latest = await read(ctx, identity), { node,run,task } = textTarget(latest, q);
        if (stable(textSource(latest, q)) !== stable(source)) fail("读取期间来源正文或归属已变化。");
        const request: AgentCanvasTextUpdateRequest = { boardId: identity.boardId, runId: q.runId, nodeId: node.id, baseRevision: q.baseRevision, baseNodeSignature: semanticSignature(node, [...latest.board.edges!]), text: source.text, reason: q.reason };
        const text = structuredClone(await p.previewStaticText(request, ctx.signal!)), record = text.record;
        if (text.schemaVersion !== 1 || text.command !== "updateNode" || stable(text.request) !== stable(request) || record.schemaVersion !== 1 || record.phase !== "prepared" || record.runId !== q.runId || record.boardId !== identity.boardId || record.taskId !== q.taskId || record.targetNodeId !== node.id || record.baseRevision !== q.baseRevision || record.afterText !== source.text || record.reason !== q.reason) fail("原文字预览与真实来源、目标版本或原因不一致。");
        const value: Omit<EntryFields, "expiresAt"> & { kind: "static-text"; request: StaticTextRequest } = { kind: "static-text", request: structuredClone(q), identity, signal: ctx.signal!, text, textSource: textSourceProof, phase: "preview", prompt: `将画布已有正文采用到「${shortTitle(task.goal||run.goal)}」，覆盖当前正文？\n原已确认正文：\n${record.beforeText}\n采用正文：\n${record.afterText}\n${record.affected.length} 个受影响步骤会标记待更新。旧正文、人工稿与历史保留；本次不生成新内容，正文仍需审阅。` };
        await currentText(ctx, { ...value, expiresAt: now() + TTL });
        const { handle, expiresAt } = remember(value), data = { kind: "agent-static-text-adoption-preview", status: "ready", handle, expiresAt, boardId: identity.boardId, runId: q.runId, taskId: q.taskId, baseRevision: q.baseRevision, ...(q.userText?{sourceMessageId:source.messageId,sourceStart:source.start,sourceEnd:source.end}:{sourceNodeId:q.sourceNodeId}), sourceSHA256: textSourceProof.sha256, affectedTaskIds: [...record.affected], modelsAdded: 0, autoExecute: false };
        return { text: JSON.stringify(data), data };
      } catch (error) { throw Error(publicText(error instanceof Error ? error.message : error)); }
    },
  };
  const groupReferenceSchema={type:"object" as const,additionalProperties:false,required:["runId","taskId","baseRevision","groupId","nodeId","newAssetId","reason"],properties:{runId:idSchema,taskId:nodeIdSchema,baseRevision:{type:"integer",minimum:1},groupId:nodeIdSchema,nodeId:nodeIdSchema,newAssetId:nodeIdSchema,reason:{type:"string",minLength:1,maxLength:1200}}};
  const previewGroupReference:CapabilityDef<GroupReferenceRequest>={id:TOOLS.previewGroupReference, meta: { category: "read", costClass: "none", output: "text", landsOnCanvas: false },title:"预览更换组内参考图片",risk:"read",description:"只读预览。本板原已采用普通静态组内明确一张image参考，以明确现有newAssetId换图，保留节点、组正文、原文件与历史；不替换任务输出、不生成。run/task/版本/group/node取media_context.groupReferenceTargets；新资产取本板图片候选。原绘画单图/GPT OpenAI有序2–16图，或已验证原生视频单首帧/组内两张静态图的首尾帧；不支持混合媒体、旧输入重绑历史或其他组范围。",inputSchema:groupReferenceSchema,validate:validateGroupReferenceRequest,confirm:()=>({type:"none"}),async run(q,ctx){
    if(!p.previewGroupReference||!p.applyGroupReference||!p.peek)fail("当前宿主未接原组参考事务。");const s=await read(ctx),identity={boardId:s.board.activeId,conversationId:s.conversationId},{run,task}=groupTarget(s,q);if(visibleAssets(s).filter(a=>a.id===q.newAssetId&&a.kind==='image').length!==1)fail("请选择本板唯一未删的本地图片。");const request={...q,boardId:identity.boardId},group=structuredClone(await p.previewGroupReference(request,ctx.signal!)),i=group.prepared;
    if(group.schemaVersion!==1||group.runId!==q.runId||group.baseRevision!==q.baseRevision||i.phase!=="prepared"||stable(i.referenceReplacement?.request)!==stable(request))fail("原组参考预览与真实来源或版本不一致。");const value:Omit<EntryFields,"expiresAt">&{kind:"group-reference";request:GroupReferenceRequest}={kind:"group-reference",request:structuredClone(q),identity,signal:ctx.signal!,group,phase:"preview",prompt:`将「${shortTitle(task.goal||run.goal)}」的组内参考图片「${name(s.assets.find(a=>a.id===i.referenceReplacement!.beforeFile.asset.id))}」替换为「${name(s.assets.find(a=>a.id===q.newAssetId)!)}」？\n${i.affected.length} 个受影响步骤会标记待更新。保留组正文、旧素材、人工稿与历史；本次不生成新图片或视频，也不自动运行后续步骤。`};currentGroup(await read(ctx,identity),{...value,expiresAt:now()+TTL});const{handle,expiresAt}=remember(value),data={kind:"agent-input-adoption-preview",scope:"group-reference",status:"ready",handle,expiresAt,runId:q.runId,taskId:q.taskId,baseRevision:q.baseRevision,affectedTaskIds:[...i.affected],modelsAdded:0,autoExecute:false};return{text:JSON.stringify(data),data};
  }};
  const applySchema = { type: "object" as const, additionalProperties: false, required: ["handle"], properties: { handle: idSchema } };
  const applyTool = (kind: Entry["kind"]): CapabilityDef<{ handle: string }> => ({
    id: kind === "group-reference" ? TOOLS.applyGroupReference : kind === "static-text" ? TOOLS.applyText : kind === "input" ? TOOLS.applyInput : TOOLS.apply, meta: { category: "edit", costClass: "none", output: "canvas", landsOnCanvas: true }, title: kind === "group-reference" ? "确认更换组内参考图片" : kind === "static-text" ? "确认采用已有静态正文" : kind === "input" ? "确认采用已有图片输入" : "确认采用已有中间产物", risk: "write", inputSchema: applySchema,
    description: kind === "group-reference" ? "只接本轮组参考预览handle；明确确认后沿原组事务一次换图。过期、漂移、取消、未知不重投；不生成。" : kind === "static-text" ? "只接本轮preview_static_text_adoption的handle，在原对话一次确认真实正文和影响后采用。不接正文或批准字段；来源/版本变化、失败或未知不重投；仅下游待更新，不生成。" : kind === "input" ? "只接本轮preview_input_replacement返回的handle；原对话一次确认真实影响后，经原inputRebind或inputRebindBatch原子集合替换已有输入，不循环single。不能传confirmed、plan或资产ID，不能混用产物handle。过期/失败/未知不盲重投；下游仅pending，不生成、不提高预算。" : "只接本轮preview返回的handle。程序先在原对话展示真实影响并要求用户明确确认，再经原Bridge采用已有资产；模型不能传confirmed、ready计划或其他字段。过期/失败/结果未知须核对原记录，不可盲重投。不生成下游、不改预算。",
    validate(value) { const q = object(value, ["handle"]); return { handle: id(q.handle) }; },
    confirm(channelName, q) {
      // confirm在原信封try外：仅返回纯策略，失效/越权由run安全拒绝，不抛出越层错误。
      const e = handles.get(q.handle), identity = p.identity();
      if(e?.inputSelection&&e.phase==='preview'){try{assertSelectedInput(p.peek!(),e.request as InputRequest,e.inputSelection);}catch{e.phase='failed';}}
      if(e?.kind==="group-reference"&&e.phase==="preview"){try{currentGroup(p.peek!(),e);}catch{e.phase="failed";}}
      if (e?.kind === "static-text" && e.phase === "preview") {
        // 确认策略是同步接口；用同一store只读快照核原文，变化即废弃私有句柄。
        try { const s = p.peek!(), source = textSource(s, e.request), { node } = textTarget(s, e.request); if (!s.board.loaded || s.conversationId !== e.identity.conversationId || s.board.activeId !== e.identity.boardId || semanticSignature(node, [...s.board.edges!]) !== e.text!.request.baseNodeSignature || !e.textSource || stable(source) !== stable(sourceCore(e.textSource))) e.phase = "failed"; }
        catch { e.phase = "failed"; }
      }
      return channelName === "assistant" && e?.kind === kind && e.phase === "preview" && e.expiresAt > now() && identity?.boardId === e.identity.boardId && identity.conversationId === e.identity.conversationId ? { type: "inline", prompt: e.prompt } : { type: "none" };
    },
    async run(q, ctx) {
      const e = entry(q.handle, ctx, kind);
      if (e.phase === "succeeded") {
        const previous = e.result?.data as { transactionId?: string } | undefined;
        const data = { ...await currentReceipt(ctx,e,previous?.transactionId), reused: true };
        return { text: "本次采用已提交，沿用原回执；未重复写入或生成。", data };
      }
      if (e.phase !== "preview") fail("本句柄已处理、失败或结果待核对；不会重新提交，请先查看原事务。");
      e.phase = "checking";
      try {
        const s = await read(ctx, e.identity); if(e.kind==="group-reference")currentGroup(s,e);else if (e.kind === "static-text") await currentText(ctx, e); else if (e.kind === "input") {if(e.inputSelection)assertSelectedInput(s,e.request,e.inputSelection); if (e.batch) checkBatch(s, e.request, e.batch,inputBypass(e.inputSelection)); else inputTarget(s, e.request,inputBypass(e.inputSelection)); } else target(s, e.request);
        if(e.kind==="group-reference"){ /* 原组事务继续核完整run/实际SHA及画布CAS。 */ }
        else if (e.kind === "static-text") { /* 原Canvas命令与静态事务在写入前继续完整CAS。 */ }
        else if (e.batch) await p.assertInputBatchCurrent!(e.batch, ctx.signal!);
        else if (e.shared && e.kind === "output") await sharedCurrent(s, e.request, e.shared);
        else if (!await p.isCurrent(e.plan!)) fail("确认期间输入、模型、来源或原预览变化，请重新预览。");
        entry(q.handle, ctx, kind); if(!e.inputSelection)e.phase = "applying";
        if(e.kind==="group-reference")await p.applyGroupReference!(structuredClone(e.group!),ctx.signal!,()=>{entry(q.handle,ctx,kind);currentGroup(p.peek!(),e);});
        else if (e.kind === "static-text") {
          const beforeApply=()=>{
          entry(q.handle, ctx, kind); const latest = p.peek!(), source = textSource(latest, e.request), { node } = textTarget(latest, e.request);
          if (latest.conversationId !== e.identity.conversationId || semanticSignature(node, [...latest.board.edges!]) !== e.text!.request.baseNodeSignature || stable(source) !== stable(sourceCore(e.textSource!))) fail("写入前来源或原版本已变化，未采用旧预览。");
          };
          if(!e.request.userText)await p.applyStaticText!(structuredClone(e.text!),ctx.signal!,beforeApply);
          else{
            const controller=new AbortController(),abort=()=>controller.abort(ctx.signal!.reason),changed=()=>{try{const latest=p.peek!();if(stable(p.identity())!==stable(e.identity)||stable(userTextSource(latest,e.request.userText!))!==stable(sourceCore(e.textSource!)))fail('本轮用户原文或对话/画布变化');}catch(error){controller.abort(error)}};
            ctx.signal!.addEventListener('abort',abort,{once:true});const off=p.watchIdentity!(changed);
            try{ctx.signal!.throwIfAborted();changed();controller.signal.throwIfAborted();await p.applyStaticText!(structuredClone(e.text!),controller.signal,beforeApply);controller.signal.throwIfAborted();}finally{off();ctx.signal!.removeEventListener('abort',abort);}
          }
        } else {
          const beforeApply = () => { entry(q.handle, ctx, kind); if(e.kind==='output'&&e.request.operation){const current=p.peek!();target(current,e.request);if(manualState(current,e.request,e.shared)!==e.manualSnapshot)fail('人工采用确认后完整输入、合同、原媒体或参与者发生变化。');} };
          if(e.kind==='output'&&e.request.operation){const controller=new AbortController(),abort=()=>controller.abort(ctx.signal!.reason),changed=()=>{if(stable(p.identity())!==stable(e.identity))controller.abort(Error('人工采用期间对话或画布变化'));};ctx.signal!.addEventListener('abort',abort,{once:true});const off=p.watchIdentity!(changed);try{ctx.signal!.throwIfAborted();changed();controller.signal.throwIfAborted();beforeApply();if(e.shared)await p.applyShared!(structuredClone(e.shared),controller.signal,beforeApply);else await p.apply(structuredClone(e.plan!),controller.signal,beforeApply);controller.signal.throwIfAborted();}finally{off();ctx.signal!.removeEventListener('abort',abort);}}
          else if (e.kind === "input") {
            if(e.inputSelection){
              const scope=e.inputSelection,controller=new AbortController(),abort=()=>controller.abort(ctx.signal!.reason),guard=()=>{entry(q.handle,ctx,kind);controller.signal.throwIfAborted();assertSelectedInput(p.peek!(),e.request,scope);};
              const changed=()=>{try{entry(q.handle,ctx,kind);assertSelection(p.peek!(),scope);}catch(error){controller.abort(error);}};
              ctx.signal!.addEventListener('abort',abort,{once:true});const off=p.watchInputReference!(changed);let undo:(()=>Promise<void>)|undefined;
              try {guard();await verifyUserImage(ctx,e.request,scope);guard();if(!scope.replacement)undo=await p.linkInputContinuation!(e.request.runId,scope.turn,controller.signal,guard);guard();if(e.batch)await p.assertInputBatchCurrent!(e.batch,controller.signal);else if(!await p.isCurrent(e.plan!))fail('关联保存后原预览已变化。');guard();await verifyUserImage(ctx,e.request,scope);guard();e.phase='applying';if(e.batch)await p.applyInputBatch!(structuredClone(e.batch),controller.signal,guard);else await p.applyInput!(structuredClone(e.plan!),controller.signal,guard);controller.signal.throwIfAborted();}
              catch(error){if(undo&&!hasSelectedIntent(e))await undo();throw error;}
              finally{off();ctx.signal!.removeEventListener('abort',abort);}
            } else if (e.batch) await p.applyInputBatch!(structuredClone(e.batch), ctx.signal!, beforeApply); else await p.applyInput!(structuredClone(e.plan!), ctx.signal!, beforeApply);
          } else if (e.shared) await p.applyShared!(structuredClone(e.shared), ctx.signal!, beforeApply); else await p.apply(structuredClone(e.plan!), ctx.signal!, beforeApply);
        }
        const data = await currentReceipt(ctx,e);
        e.phase = "succeeded";
        return e.result = { text: e.kind==='output'&&e.request.operation==='adopt-current'?"已保留当前产物并同步原下游，受影响步骤待更新。旧素材与历史保留，本次未生成。":e.kind==='output'&&e.request.operation==='complete-manual' ? "已把所选素材作为当前输入的人工结果，完成此步骤。旧素材与历史保留，下游待更新；本次未生成，视觉、动作及音轨内容仍需审阅。" : e.kind === "static-text" ? `${e.request.userText?'已逐字采用本轮用户正文':'已采用画布已有正文'}，旧正文与历史记录已保留，受影响任务待更新，本次未生成。` : (e.kind === "input"||e.kind==="group-reference") ? "已替换所选任务的参考图，旧素材与历史记录已保留，受影响任务待更新，本次未生成。" : "已采用已有中间产物，旧素材与历史记录已保留，受影响任务待更新，本次未生成。", data };
      } catch (error) {
        const submitted = e.phase === "applying"; e.phase = submitted ? "unknown" : "failed";
        throw Error(`${publicText(error instanceof Error ? error.message : error)}${submitted ? "；原采用结果待核对，禁止盲重试。" : "；本句柄已失效，请重新预览。"}`);
      }
    },
  });
  const verifyOutputReceipt=async(value:unknown,handle:string,ctx:CallerCtx,operation:Request['operation'])=>{
    const e=entry(handle,ctx,'output');if(e.kind!=='output'||e.request.operation!==operation||e.phase!=='succeeded'||!e.result)fail('素材更新回执不属于本轮成功采用。');
    const previous=e.result.data as {transactionId:string},reused=stable(value)===stable({...previous,reused:true});
    if(!reused&&stable(value)!==stable(previous))fail('素材更新回执不属于本轮成功采用。');
    const data=await currentReceipt(ctx,e,previous.transactionId);if(stable(data)!==stable(previous))fail('素材更新结果和当前记录尚待核对。');
    return reused?{...data,reused:true}:data;
  };
  const verifyStaticReceipt=async(value:unknown,handle:string,ctx:CallerCtx)=>{const e=entry(handle,ctx,'static-text');if(e.kind!=='static-text'||e.phase!=='succeeded'||!e.result)fail('文字回执不属于本轮私有成功句柄。');const previous=e.result.data as {transactionId:string},reused=stable(value)===stable({...previous,reused:true});if(!reused&&stable(value)!==stable(previous))fail('文字回执不属于本轮私有成功句柄。');const data=await currentReceipt(ctx,e,previous.transactionId);if(stable(data)!==stable(previous))fail('文字原事务回执已变化。');return reused?{...data,reused:true}:data;};
  // 仅增加已有PNG/JPEG/WebP的引用，不接线或运行；未知保存只核原节点并补flush，不再次insert。
  type ReferenceSave = { nodeId: string; owned: boolean; needsFlush: boolean; expected: string; proof: InputReferenceProof; phase: 'saving' | 'unknown' | 'saved' };
  const referenceSaves=new Map<string,ReferenceSave>(),referenceBoards=new Set<string>();
  const referenceState=(s:State,owned?:string)=>stable({conversationId:s.conversationId,linkedRunIds:s.linkedRunIds,assetsLoaded:s.assetsLoaded,assets:s.assets,runs:s.runs,board:{...s.board,nodes:s.board.nodes.map(n=>{
    if(n.id!==owned||n.measured===undefined)return n;
    if(!n.measured||Object.keys(n.measured).some(k=>!['width','height'].includes(k))||!Number.isFinite(n.measured.width)||!Number.isFinite(n.measured.height)||n.measured.width!<=0||n.measured.height!<=0)fail('新引用的被动测量无效。');
    const {measured:_measurement,...rest}=n;return rest; // 原boardStore被动dimensions仅补measured；主动width/style等仍完整比较。
  })}});
  const referenceSchema={type:'object' as const,additionalProperties:false,anyOf:[{required:['assetId']},{required:['replacementUserImageIndex']}],properties:{assetId:nodeIdSchema,replacementUserImageIndex:userImageSchema}};
  const prepareInputReference:CapabilityDef<{assetId?:string;replacementUserImageIndex?:number}>={
    id:'canvas.prepare_input_reference', meta: { category: "edit", costClass: "none", output: "canvas", landsOnCanvas: true },title:'准备图片引用',risk:'write',
    description:'本板已有assetId但inputSources缺引用时，传assetId准备静态image引用。本轮发送的新PNG/JPEG/WebP尚未入库时，仅传replacementUserImageIndex（从1开始），程序核真实本轮字节后沿本地原导入收录，不下载远端、不推送、不生成；已有素材也可带assetId和此图号核同一原图。不能传URL、原始字节、文件名或登记键，不取旧图定位参数。跨全部读取/保存保持本轮图片顺序、消息、板/会话和完整选区；不改变原任务权限。唯一合格资产/引用优先复用，保存未知核原身份不盲补；准备无需额外确认，返回nodeId后仍须原preview_input_replacement/apply_input_replacement唯一关键覆盖确认。',
    inputSchema:referenceSchema,validate(v){const q=object(v,['assetId','replacementUserImageIndex']);if(q.assetId===undefined&&q.replacementUserImageIndex===undefined)fail('请选择已有assetId或本轮新图图号。');return{...(q.assetId===undefined?{}:{assetId:id(q.assetId,256)}),...(q.replacementUserImageIndex===undefined?{}:{replacementUserImageIndex:userImageIndex(q.replacementUserImageIndex)})};},confirm:()=>({type:'none'}),
    async run(value,ctx){
      const q={...value,assetId:value.assetId??''};let s=await read(ctx);const identity={boardId:s.board.activeId,conversationId:s.conversationId},replacement=q.replacementUserImageIndex===undefined?undefined:await matchUserImage(s,q.replacementUserImageIndex,ctx,true);if(replacement)s=p.peek!();const turn=replacement?captureInputTurn(s.userTextTurn!):undefined,selected=selection(s);
      if(!s.board.edges||s.runs.some(r=>r.boardId===identity.boardId&&pending(r))||s.board.nodes.some(n=>['running','queued'].includes(String(n.data.status))))fail('当前画布仍有在途或未知调用，先核对原任务。');
      const importIdentity=()=>{channel(ctx);const latest=p.peek!();if(stable(p.identity())!==stable(identity)||turn&&(!turn.matchesTurn(latest.userTextTurn)||selection(latest)!==selected))fail('本轮图片、原消息、板/会话或完整选区已变化，未继续准备。');};
      if(replacement){
        if(q.assetId&&replacement.assetId!==q.assetId)fail('指定图库资产不是本轮要换入的新图。');
        if(replacement.needsImport){
          if(!p.importUserImage||!p.flushInputAssets||!p.peek)fail('当前宿主尚未开放本轮本地图片收录。');const before=s,expected=referenceState(before);let projected:string|undefined,own:AssetItem|undefined;
          const check=()=>{importIdentity();const signature=referenceState(p.peek!());if(signature!==expected&&signature!==projected)fail('导入期间原资产、画布或任务已变化，未继续原准备。');};
          const observe=(item:AssetItem)=>{check();if(own||item.kind!=='image'||item.boardId!==identity.boardId||before.assets.some(a=>a.id===item.id)||!p.isLocal(item))fail('本轮导入的自身资产后像无效。');own=structuredClone(item);projected=referenceState({...before,assets:[own,...before.assets]});};
          check();const imported=await p.importUserImage(s.userTextTurn!.images![replacement.index-1],replacement,ctx.signal!,check,observe);check();const latest=p.peek!();if(!own||stable(imported)!==stable(own)||referenceState(latest)!==projected)fail('未核定本轮原图收录的完整后像，保留原结果待核对。');q.assetId=imported.id;s=latest;
        }else q.assetId=replacement.assetId!;
        if(p.flushInputAssets){const expected=referenceState(s),check=()=>{importIdentity();if(referenceState(p.peek!())!==expected)fail('保存原图片索引期间来源或任务已变化。');};check();await p.flushInputAssets(ctx.signal!,check);check();s=p.peek!();}
        if(p.readUserImageReference){const expected=referenceState(s),check=()=>{importIdentity();if(referenceState(p.peek!())!==expected)fail('重读本轮图片期间来源或任务已变化。');};check();const actual=await p.readUserImageReference(s.userTextTurn!.images![replacement.index-1],ctx.signal!,check);check();if(stable(actual)!==stable({sha256:replacement.sha256,byteLength:replacement.byteLength,format:replacement.format}))fail('保存期间本轮原始图片文件已变化，保留已收录结果待核对。');}
      }
      const key=stable([identity,q.assetId]);
      if(!p.peek||!p.readInputReference||!p.inputReferenceSource||!p.insertInputReference||!p.flushInputReferences||!p.watchInputReference||!p.imageSource)fail('当前宿主尚未开放原图片引用准备端口。');
      if(!s.board.edges||s.runs.some(r=>r.boardId===identity.boardId&&pending(r))||s.board.nodes.some(n=>['running','queued'].includes(String(n.data.status))))fail('当前画布仍有在途或未知调用，先核对原任务。');
      const candidates=visibleAssets(s).filter(a=>a.id===q.assetId&&a.kind==='image');if(candidates.length!==1||s.assets.filter(a=>a.id===q.assetId).length!==1)fail('仅支持本板可见、唯一登记且未删除的本地图片。');const expectedFormat=inputReferenceFormat(candidates[0]);
      const source=candidates[0],claims=s.runs.flatMap(run=>run.tasks.filter(task=>task.nodeId===source.nodeId&&['imageGen','comfy'].includes(task.kind)).map(task=>({run,task})));
      if(source.agentRun||claims.length){
        const provenance=source.agentRun,owners=s.runs.filter(run=>run.id===provenance?.runId),owner=owners[0],tasks=owner?.tasks.filter(task=>task.id===provenance?.taskId)??[],producer=tasks[0],nodes=s.board.nodes.filter(node=>node.id===producer?.nodeId),attempts=producer?.attempts.filter(attempt=>attempt.id===provenance?.attemptId)??[];
        // 沿原pending/currentOutput及图库agentRun身份核当前来源，不把未完成生产者的旧结果洗成静态ready。
        if(!provenance||owners.length!==1||tasks.length!==1||claims.length!==1||claims[0].run!==owner||claims[0].task!==producer||owner.boardId!==source.boardId||owner.boardId!==identity.boardId||source.nodeId!==producer.nodeId||!owner.applied||['canceled','planning','running'].includes(owner.status)||pending(owner)||producer.status!=='succeeded'||producer.contentReviewPending||!producer.outputAssetIds.includes(source.id)||attempts.length!==1||attempts[0].status!=='done'||nodes.length!==1||nodes[0].type!==producer.kind||!p.currentOutput(producer.kind,nodes[0],source))fail('图库图片的原生产任务未完成、当前输出或唯一归属尚待核对；不能把旧结果作为新的静态来源。');
      }
      if(referenceBoards.has(identity.boardId))fail('此画布正在准备图片引用，请勿并发重投。');referenceBoards.add(identity.boardId);
      const prior=referenceSaves.get(key),resumed=prior?.phase==='unknown';let save:ReferenceSave|undefined=resumed?prior:undefined,expected=save?.expected??referenceState(s),projected:string|undefined,writing=false,inserted=false,off=()=>{},drift:unknown;
      const checkTurn=()=>{if(turn&&(!turn.matchesTurn(p.peek!().userTextTurn)||selection(p.peek!())!==selected))fail('准备期间本轮新图、用户消息或完整选区已变化。');};
      const check=()=>{channel(ctx);if(drift)throw drift;if(stable(p.identity())!==stable(identity))fail('准备期间画布或对话已变化。');checkTurn();const latest=p.peek!(),value=referenceState(latest,save?.owned?save.nodeId:undefined);if(value!==expected&&!(writing&&value===projected))fail('准备期间资产、完整节点/连线、选区或原任务已变化。');};
      try{
        off=p.watchInputReference(()=>{try{check();}catch(error){drift=error;}});check();
        const proof=await p.readInputReference(q.assetId,ctx.signal!,check);check();const a=candidates[0],media=proof.media;
        const ownership=(v:AgentInputRebindAsset|AssetItem)=>({id:v.id,kind:v.kind,path:v.path,boardId:v.boardId,nodeId:v.nodeId,agentRun:v.agentRun,director:v.director,lineage:v.lineage});
        if(stable(ownership(media))!==stable(ownership(a))||media.kind!=='image'||proof.format!==expectedFormat||!/^[a-f0-9]{64}$/u.test(media.sha256)||!Number.isSafeInteger(proof.byteLength)||proof.byteLength<=0||proof.byteLength>128*1024*1024||!Number.isSafeInteger(media.width)||!Number.isSafeInteger(media.height)||media.width<=0||media.height<=0)fail('原图片实际格式、SHA、尺寸、字节或完整归属未通过核对。');
        if(replacement&&(replacement.sha256!==media.sha256||replacement.byteLength!==proof.byteLength||replacement.format!==proof.format))fail('本轮新图与指定图库文件的实际字节不一致。');
        if(resumed){if(stable(save!.proof)!==stable(proof)||!s.board.nodes.some(n=>n.id===save!.nodeId))fail('待保存原引用缺失或文件身份变化，未盲补节点。');}
        else{
          const matches=s.board.nodes.flatMap(n=>{try{const source=staticImage(s,n.id);return source.asset.id===a.id?[n]:[];}catch{return [];}});if(matches.length>1)fail('已有多个合格引用，来源多义，未新增节点。');
          if(!matches.length&&s.runs.some(r=>r.boardId===identity.boardId&&[r.inputRebind,r.inputRebindBatch,r.assetReplacement,r.groupInputAdoption,...(r.outputConsumerReceipts??[])].some(i=>i&&!['committed','abandoned'].includes(i.phase))))fail('同板已有未完成的输入、输出或组采用事务，请先沿原恢复入口核对；未新增引用。');
          const node:AppNode=matches[0]??{id:'n_input_ref_'+id(nonce()),type:'image',selected:false,position:{x:Math.max(0,...s.board.nodes.filter(n=>!n.parentId).map(n=>n.position.x+(n.measured?.width??n.width??340)))+120,y:100},data:{src:p.inputReferenceSource(a),status:'done',name:name(a)}};
          const next={...s,board:{...s.board,nodes:[...s.board.nodes,...(matches.length?[]:[node])]}};if(s.board.nodes.filter(n=>n.id===node.id).length!==(matches.length?1:0))fail('引用节点标识冲突。');
          // 必须通过原staticImage全库唯一映射；本板visible唯一不能掩盖同path外板别名。
          if(staticImage(next,node.id).asset.id!==a.id)fail('引用与原图库身份不一致。');
          if(referenceSaves.size>=MAX_HANDLES&&!referenceSaves.has(key)){for(const [k,v]of referenceSaves)if(v.phase==='saved')referenceSaves.delete(k);if(referenceSaves.size>=MAX_HANDLES)fail('待核引用过多，请先核对原保存结果。');}
          const owned=!matches.length||!!prior?.owned&&prior.nodeId===node.id;save={nodeId:node.id,owned,needsFlush:!matches.length,expected:referenceState(next,owned?node.id:undefined),proof:structuredClone(proof),phase:'saving'};
          if(!matches.length){check();projected=save.expected;writing=true;referenceSaves.set(key,save);p.insertInputReference(structuredClone(node),identity.boardId,()=>{channel(ctx);checkTurn();if(referenceState(p.peek!())!==expected)fail('插入前完整来源快照变化。');});inserted=true;writing=false;expected=save.expected;check();}
          else{expected=save.expected;referenceSaves.set(key,save);check();}
        }
        const selected=staticImage(p.peek!(),save!.nodeId);if(selected.asset.id!==q.assetId)fail('原引用已不对应指定图库素材。');save!.phase='saving';
        if(save!.needsFlush){await p.flushInputReferences(ctx.signal!,check);save!.needsFlush=false;}check();const after=await p.readInputReference(q.assetId,ctx.signal!,check);check();if(stable(after)!==stable(proof))fail('保存期间图片实际文件发生变化。');if(replacement){const actual=await p.readUserImageReference!(s.userTextTurn!.images![replacement.index-1],ctx.signal!,check);check();if(stable(actual)!==stable({sha256:replacement.sha256,byteLength:replacement.byteLength,format:replacement.format}))fail('引用保存期间本轮原始图片文件已变化。');}save!.phase='saved';save!.expected='';
        const data={kind:'agent-input-reference',status:'ready',boardId:identity.boardId,assetId:q.assetId,nodeId:save!.nodeId,reused:resumed||!inserted,...(resumed?{resumed:true}:{}),sourceSHA256:media.sha256,modelsAdded:0,autoExecute:false};return{text:JSON.stringify(data),data};
      }catch(error){if(save&&referenceSaves.get(key)===save)save.phase='unknown';throw Error(`${publicText(error instanceof Error?error.message:error)}${save?(save.needsFlush?'；原引用保存待核对，再次准备只核原节点并补保存，不重复插入。':'；原引用文件读取待核对，再次准备只核原节点和文件，不写入。'):'；未新增引用。'}`);}
      finally{off();referenceBoards.delete(identity.boardId);}
    },
  };
  return Object.assign([...createAgentConversationComfyReferenceTools(p,{read,target:mediaTarget}),context,prepareInputReference, preview, applyTool("output"), previewInput, applyTool("input"), previewText, applyTool("static-text"),previewGroupReference,applyTool("group-reference")] as CapabilityDef[],{verifyStaticReceipt,verifyManualReceipt:(value:unknown,handle:string,ctx:CallerCtx)=>verifyOutputReceipt(value,handle,ctx,'complete-manual'),verifyCurrentReceipt:(value:unknown,handle:string,ctx:CallerCtx)=>verifyOutputReceipt(value,handle,ctx,'adopt-current')});
}

// 仅注册定义；实际读取/原Bridge全部延迟加载，避免builtin注册时形成Runtime循环。
let original: {
  board: typeof import("../stores/boardStore"); assets: typeof import("../stores/assetStore");
  agent: typeof import("../stores/agentStore"); runs: typeof import("./store"); files: typeof import("../services/assetFiles");
  slots: typeof import("./assetReplacement");
  manual:typeof import('./outputConsumers'); video:typeof import('./manualVideoCompletion');
} | undefined;
const originalPorts: AgentConversationMediaPorts = {
  identity: () => original ? { boardId: original.board.useBoard.getState().activeId, conversationId: original.agent.useAgent.getState().conversationId } : undefined,
  peek: () => {
    if (!original) fail("原store尚未读取。");
    const b = original.board.useBoard.getState(), a = original.agent.useAgent.getState(), r = original.runs.useAgentRuns.getState();
    if (!r.loaded || r.error) fail("原任务记录尚待核对。");
    return { conversationId: a.conversationId,userTextTurn:readAgentConversationUserTextTurn(a), linkedRunIds: a.messages.flatMap(m => m.agentRunId ? [m.agentRunId] : []), board: { loaded: b.loaded, activeId: b.activeId, nodes: b.nodes, edges: b.edges }, runs: r.runs, assets: original.assets.useAssets.getState().items, assetsLoaded: original.assets.useAssets.getState().loaded };
  },
  async read(ctx) {
    ctx.signal?.throwIfAborted();
    const [board, assets, agent, runs, files, slots,manual,video] = await Promise.all([import("../stores/boardStore"), import("../stores/assetStore"), import("../stores/agentStore"), import("./store"), import("../services/assetFiles"), import("./assetReplacement"),import('./outputConsumers'),import('./manualVideoCompletion')]);
    original = { board, assets, agent, runs, files, slots,manual,video };
    const start = { boardId: board.useBoard.getState().activeId, conversationId: agent.useAgent.getState().conversationId };
    try { await runs.loadAgentRuns(); } catch (e) { throw Error(publicText(e instanceof Error ? e.message : e)); } ctx.signal?.throwIfAborted();
    const b = board.useBoard.getState(), a = agent.useAgent.getState(), r = runs.useAgentRuns.getState();
    if (!r.loaded || r.error || b.activeId !== start.boardId || a.conversationId !== start.conversationId) fail("原任务记录未就绪或对话/画布变化，未读取旧快照。");
    return { conversationId: a.conversationId,userTextTurn:readAgentConversationUserTextTurn(a), linkedRunIds: a.messages.flatMap(m => m.agentRunId ? [m.agentRunId] : []), board: { loaded: b.loaded, activeId: b.activeId, nodes: b.nodes, edges: b.edges }, runs: r.runs, assets: assets.useAssets.getState().items, assetsLoaded: assets.useAssets.getState().loaded };
  },
  isLocal: asset => !!original?.files.localAssetPath(asset.path),
  currentOutput: (kind, node, asset) => !!original && !!(original.slots.agentOutputSlotFor(kind, node.data as Record<string, unknown>, asset.path) || original.slots.agentOutputSlotFor(kind, node.data as Record<string, unknown>, original.files.assetUrl(asset.path))),
  imageSource: (node, asset) => !!original && node.type === "image" && [asset.path, original.files.assetUrl(asset.path)].includes(String(node.data.src ?? "")),
  inputReferenceSource:asset=>{if(!original)fail('原store尚未读取。');return original.files.assetUrl(asset.path);},
  async readInputReference(assetId,signal,check){signal.throwIfAborted();check();const host=await import('./assetReplacementHost');check();const media=await host.readAgentReplacementMedia(assetId);signal.throwIfAborted();check();if(!original||media.kind!=='image'||!original.files.localAssetPath(media.path))fail('原引用来源不是本地图片。');const{bytes}=await original.files.fetchBytes(media.path);signal.throwIfAborted();check();const format=original.files.sniffExt(bytes);if(!bytes.length||bytes.length>128*1024*1024||format!=='png'&&format!=='jpg'&&format!=='webp')fail('原实际文件不是有界PNG、JPEG或WebP。');const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(bytes).buffer)),n=>n.toString(16).padStart(2,'0')).join('');check();if(digest!==media.sha256)fail('两次读取间图片字节已变化。');return{media:media as AgentInputRebindAsset,byteLength:bytes.length,format};},
  readUserImageReference:(src,signal,check)=>{if(!original)fail('原Store尚未读取。');return readAgentConversationUserImageReference(original.files,src,signal,check);},
  async importUserImage(src,proof,signal,check,observe){
    signal.throwIfAborted();check();if(!original)fail('原Store尚未读取。');const{bytes,mime}=await original.files.fetchBytes(src,{maxBytes:128*1024*1024,assertCurrent:()=>{signal.throwIfAborted();check();}});signal.throwIfAborted();check();const format=original.files.sniffExt(bytes),digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(bytes).buffer)),v=>v.toString(16).padStart(2,'0')).join('');signal.throwIfAborted();check();
    if(format!==proof.format||bytes.length!==proof.byteLength||digest!==proof.sha256||mime!=={png:'image/png',jpg:'image/jpeg',webp:'image/webp'}[proof.format])fail('导入前本轮图片实际文件已变化。');
    const item=await original.assets.useAssets.getState().importFileGetItem(new File([new Uint8Array(bytes)],`助手参考图.${proof.format}`,{type:mime}),{boardId:original.board.useBoard.getState().activeId,sha256:proof.sha256,assertCurrent:()=>{signal.throwIfAborted();check();},onImporting:observe});signal.throwIfAborted();check();if(!item)fail('本轮图片收录未完成。');return item;
  },
  async flushInputAssets(signal,check){signal.throwIfAborted();check();if(!original)fail('原Store尚未读取。');await original.assets.flushAssets();signal.throwIfAborted();check();},
  insertInputReference:(node,boardId,check)=>{check();if(!original)fail('原store尚未读取。');original.board.useBoard.getState().insertFragment([node],[],{expectedBoardId:boardId,preserveSelection:true});},
  async flushInputReferences(signal,check){signal.throwIfAborted();check();if(!original)fail('原store尚未读取。');await original.board.flushBoards();signal.throwIfAborted();check();},
  watchInputReference:changed=>{if(!original)fail('原store尚未读取。');const off=[original.board.useBoard.subscribe(changed),original.agent.useAgent.subscribe(changed),original.assets.useAssets.subscribe(changed),original.runs.useAgentRuns.subscribe(changed)];return()=>off.forEach(f=>f());},
  linkInputContinuation:async(runId,turn,signal,check)=>{signal.throwIfAborted();check();if(!original)fail('原Store尚未读取。');return persistAgentConversationInputLink(original.agent,{boardId:original.board.useBoard.getState().activeId,conversationId:original.agent.useAgent.getState().conversationId},turn,runId,signal,check);},
  preview: async (runId,revision,request,signal) => {if(request.operation==='adopt-current')fail('当前产物同步不能降级单目标。');return (await import("./canvasBridge")).previewAgentCanvasOutputReplacement(runId,revision,request as Omit<typeof request,'operation'>&{operation?:'complete-manual'},signal);},
  isCurrent: async plan => { const original = await import("./incrementalPreview"); return plan.intent.kind === "asset-replacement" ? original.agentAssetReplacementImpactCurrent(plan) : original.agentOutputReplacementImpactCurrent(plan); },
  apply: async (plan, signal, beforeApply) => { signal?.throwIfAborted(); const bridge = await import("./canvasBridge"); signal?.throwIfAborted(); beforeApply?.(); signal?.throwIfAborted(); return bridge.applyAgentCanvasOutputReplacement(plan, signal, beforeApply); },
  previewComfyReference:async(...args)=>(await import("./runtime")).previewAgentComfyReferenceTransition(...args),
  applyComfyReference:async(preview,signal)=>{signal.throwIfAborted();const runtime=await import("./runtime");signal.throwIfAborted();return runtime.confirmAgentComfyReferenceTransition(preview,signal);},
  previewInput: async (...args) => (await import("./canvasBridge")).previewAgentCanvasInputConnection(...args),
  applyInput: async (plan, signal, beforeApply) => { signal?.throwIfAborted(); const bridge = await import("./canvasBridge"); signal?.throwIfAborted(); beforeApply?.(); signal?.throwIfAborted(); return bridge.applyAgentCanvasInputConnection(plan, signal, beforeApply); },
  watchIdentity:changed=>{if(!original)fail('原Store尚未读取。');const off=[original.board.useBoard.subscribe(changed),original.agent.useAgent.subscribe(changed)];return()=>off.forEach(f=>f());},
  validateManualProof:(record,plan)=>{if(!original)fail('原证明宿主尚未读取。');original.manual.validateAgentManualMediaRecord(record);if(plan.manualVideo){if(!record.manualCompletion?.video)fail('人工视频缺原完整解码证明。');original.video.assertAgentManualVideoCurrent(plan.manualVideo,record.manualCompletion.video,record.newAsset);}},
  validateCurrentProof:(record,runs)=>{if(!original)fail('原证明宿主尚未读取。');original.manual.validateAgentCurrentOutputRecord(record,runs);},
  verifyCurrentReceipt:async(runId,transactionId,signal)=>{signal.throwIfAborted();const runtime=await import('./runtime');signal.throwIfAborted();const result=await runtime.inspectAgentAssetReplacement(runId);signal.throwIfAborted();if(result.position!=='committed'||result.record.id!==transactionId||result.record.operation!=='adopt-current')fail('当前产物原回执或真实文件尚待核对。');},
  outputConsumerScope: async (s, runId, taskId, selection,operation,assetId) => {
    const [outputs, groups, { agentFingerprint }] = await Promise.all([import("./outputConsumers"), import("./groupedOutputConsumers"), import("./fingerprint")]);
    const board = { activeId: s.board.activeId, nodes: [...s.board.nodes], edges: [...(s.board.edges ?? [])] }, node = board.nodes.find(n => n.id === s.runs.find(r => r.id === runId)?.tasks.find(t => t.id === taskId)?.nodeId);
    if(operation==='complete-manual'){const consumers=selection??outputs.agentManualOutputConsumerCandidates(s.runs,board,runId,taskId,agentFingerprint);return outputs.agentManualOutputConsumerScope(s.runs,board,runId,taskId,consumers,agentFingerprint);}
    if(operation==='adopt-current'){if(!assetId)fail('缺原当前资产。');const consumers=selection??outputs.agentCurrentOutputConsumerCandidates(s.runs,board,runId,taskId,assetId,agentFingerprint);return outputs.agentCurrentOutputConsumerScope(s.runs,board,runId,taskId,assetId,consumers,agentFingerprint);}
    const consumers = selection ?? (node?.parentId ? groups.agentGroupedOutputConsumerCandidates(s.runs, board, runId, taskId, agentFingerprint) : outputs.agentTransitiveOutputConsumerCandidates(s.runs, board, runId, taskId, agentFingerprint));
    return outputs.agentOutputConsumerScope(s.runs, board, runId, taskId, consumers, agentFingerprint);
  },
  previewShared: async (runId, request, signal) => (await import("./incrementalPreview")).previewAgentSharedOutputReplacement(runId, request, signal),
  applyShared: async (preview, signal, beforeApply) => { signal?.throwIfAborted(); const runtime = await import("./runtime"); signal?.throwIfAborted(); beforeApply?.(); signal?.throwIfAborted(); return runtime.applyAgentSharedOutputReplacement(preview, signal); },
  previewInputBatch: async (request, signal) => (await import("./incrementalPreview")).previewAgentConsumerAssetReplacement(request, signal),
  assertInputBatchCurrent: async (plan, signal) => (await import("./incrementalPreview")).assertAgentConsumerReplacementPlanCurrent(plan, signal),
  applyInputBatch: async (plan, signal, beforeApply) => { signal?.throwIfAborted(); const runtime = await import("./runtime"); signal?.throwIfAborted(); beforeApply?.(); signal?.throwIfAborted(); return runtime.applyAgentConsumerAssetReplacementPlan(plan, signal); },
  previewGroupReference:async(request,signal)=>(await import("./runtime")).previewAgentGroupReference(request,signal),
  applyGroupReference:async(preview,signal,beforeApply)=>{signal.throwIfAborted();const runtime=await import("./runtime");signal.throwIfAborted();beforeApply();signal.throwIfAborted();return runtime.applyAgentGroupInputs(preview,signal,beforeApply);},
  previewStaticText: async (request, signal) => (await import("./canvasBridge")).previewAgentCanvasTextUpdate(request, signal),
  applyStaticText: async (preview, signal, beforeApply) => { signal.throwIfAborted(); const bridge = await import("./canvasBridge"); signal.throwIfAborted(); beforeApply(); signal.throwIfAborted(); return bridge.applyAgentCanvasTextUpdate(preview, signal); },
};
const originalTools=createAgentConversationMediaTools(originalPorts);
for (const definition of originalTools) registerCapability(definition);
export const verifyAgentConversationManualMediaReceipt=(value:unknown,handle:string,ctx:CallerCtx)=>originalTools.verifyManualReceipt(value,handle,ctx);
export const verifyAgentConversationCurrentOutputReceipt=(value:unknown,handle:string,ctx:CallerCtx)=>originalTools.verifyCurrentReceipt(value,handle,ctx);
export const verifyAgentConversationStaticTextReceipt=(value:unknown,handle:string,ctx:CallerCtx)=>originalTools.verifyStaticReceipt(value,handle,ctx);
