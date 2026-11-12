import type { AgentLocalExecutionPolicy, AgentLocalExecutionScope, AgentRuntimeRun, AgentRuntimeTask, AgentTaskDraft, AssetItem, ComfyTemplate, ModelCard } from '../types';
import { agentFingerprint as fp } from './fingerprint';
import {isAgentUnlandedAppendWithdrawal} from './appendLanding';
import { agentModelsSignature } from './modelsSignature';
import { useComfy } from '../stores/comfyStore';
import { useSettings,resolveModelCard } from '../stores/settingsStore';
import {useAssets} from '../stores/assetStore';
import {localAssetPath} from '../services/assetFiles';

const tools = ['assets.search', 'assets.reuse', 'canvas.arrange', 'goal.read_output'] as const;
const localKinds = new Set(['prompt', 'note', 'llmText', 'comfy']);
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const id = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 512 && !/[\u0000-\u001f]/.test(v) && !['__proto__', 'constructor', 'prototype'].includes(v);
const same = (a: unknown, b: unknown) => fp(a) === fp(b);
const own = (v: object, key: string) => Object.prototype.hasOwnProperty.call(v, key);
const goalMarker='\n\nAgent补充执行要点（不得覆盖上面的原始需求及禁止约束）：\n';
function assertGoalSource(original:string,compiled:string,kind:string){if(!original?.trim()||original.length>12000||!['public-goal','conversation'].includes(kind)||!(compiled===original||kind==='conversation'&&compiled.startsWith(original+goalMarker)&&compiled.length>(original+goalMarker).length))throw Error('本地执行权限缺可信原始目标或精确公开编译来源');}
export function parseAgentLocalExecutionPolicy(value: unknown): AgentLocalExecutionPolicy {
  if (!object(value) || value.schemaVersion !== 1 || Object.keys(value).some(k => !['schemaVersion', 'chatModelKey', 'comfyTemplateIds', 'maxComfyCalls', 'toolIds'].includes(k)) || !id(value.chatModelKey) || !value.chatModelKey.includes('::') || !Number.isSafeInteger(value.maxComfyCalls) || Number(value.maxComfyCalls)<1 || Number(value.maxComfyCalls)>12 || !Array.isArray(value.comfyTemplateIds) || !value.comfyTemplateIds.length || value.comfyTemplateIds.length > 8 || value.comfyTemplateIds.some(v => !id(v)) || new Set(value.comfyTemplateIds).size !== value.comfyTemplateIds.length || value.toolIds !== undefined && (!Array.isArray(value.toolIds) || value.toolIds.length > tools.length || value.toolIds.some(v => !tools.includes(v as typeof tools[number])) || new Set(value.toolIds).size !== value.toolIds.length)) throw Error('本地混合执行范围格式无效，未降级到默认模型或模板');
  return { schemaVersion: 1, chatModelKey: value.chatModelKey, comfyTemplateIds: [...value.comfyTemplateIds] as string[], maxComfyCalls:Number(value.maxComfyCalls), ...(value.toolIds !== undefined ? { toolIds: [...value.toolIds] as AgentLocalExecutionPolicy['toolIds'] } : {}) };
}
function loopback(raw: string, rootOnly = false): string {
  let u: URL; try { u = new URL(raw); } catch { throw Error('本地执行来源地址无效'); }
  if (!['http:', 'https:'].includes(u.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname.toLowerCase()) || u.username || u.password || u.search || u.hash || rootOnly && u.pathname !== '/' || !rootOnly && !['/','/v1','/v1/'].includes(u.pathname)) throw Error('本地范围仅允许明确回环服务，禁止远程、认证URL或隐藏路径');
  return u.origin + u.pathname.replace(/\/+$/, '');
}
const fileName = (v: unknown) => typeof v === 'string' && !!v && v.length <= 512 && !/[\u0000-\u001f:]/.test(v) && !v.startsWith('/') && !v.startsWith('\\') && !v.split(/[\\/]/).some(s => s === '..');

/** 有界已知图像闭包；不是以Comfy名称推断媒体或网络权限。 */
export function proveAgentLocalImageTemplate(template: ComfyTemplate): void {
  if (!template || !id(template.id) || !object(template.workflow) || template.disabledNodes?.length) throw Error('本地模板缺完整原图或含隐藏剔除节点');
  const wf = template.workflow, classes = ['UNETLoader', 'CLIPLoader', 'VAELoader', 'Qwen21UnifiedEncode', 'QwenImage21Cache', 'KSampler', 'VAEDecode', 'SaveImage', 'Qwen21Canvas'];
  if (Object.keys(wf).length !== classes.length || classes.some(c => Object.values(wf).filter(n => n.class_type === c).length !== 1)) throw Error('本地范围只接受已知九节点纯图片闭包，未知/视频/音频/API节点均拒绝');
  const entry = (type: string) => Object.entries(wf).find(([, n]) => n.class_type === type)!;
  const node = (type: string) => entry(type)[1], key = (type: string) => entry(type)[0];
  const link = (type: string, input: string, upstream: string, port: number) => { if (!same(node(type).inputs[input], [key(upstream), port])) throw Error('本地图片模板拓扑或端口变化：' + type + '.' + input); };
  for (const n of Object.values(wf)) {
    if (!object(n.inputs)) throw Error('本地模板输入无效');
    for (const value of Object.values(n.inputs)) if (Array.isArray(value) && (value.length !== 2 || !id(value[0]) || !own(wf, value[0]) || !Number.isSafeInteger(value[1]) || Number(value[1]) < 0)) throw Error('模板含外部或无效节点引用');
  }
  link('QwenImage21Cache', 'model', 'UNETLoader', 0); link('Qwen21UnifiedEncode', 'clip', 'CLIPLoader', 0); link('Qwen21UnifiedEncode', 'vae', 'VAELoader', 0); link('Qwen21UnifiedEncode', 'width', 'Qwen21Canvas', 0); link('Qwen21UnifiedEncode', 'height', 'Qwen21Canvas', 1);
  link('KSampler', 'model', 'QwenImage21Cache', 0); link('KSampler', 'positive', 'Qwen21UnifiedEncode', 0); link('KSampler', 'negative', 'Qwen21UnifiedEncode', 1); link('KSampler', 'latent_image', 'Qwen21Canvas', 2); link('VAEDecode', 'samples', 'KSampler', 0); link('VAEDecode', 'vae', 'VAELoader', 0); link('SaveImage', 'images', 'VAEDecode', 0);
  if (Object.keys(node('Qwen21UnifiedEncode').inputs).some(k => /^image(?:_|$)/.test(k)) || own(node('Qwen21Canvas').inputs, 'image') || node('Qwen21UnifiedEncode').inputs.mode !== '文生图' || typeof node('Qwen21UnifiedEncode').inputs.prompt !== 'string' || !fileName(node('UNETLoader').inputs.unet_name) || !fileName(node('CLIPLoader').inputs.clip_name) || !fileName(node('VAELoader').inputs.vae_name) || !fileName(node('SaveImage').inputs.filename_prefix)) throw Error('本地纯图片模板存在参考输入、非本地权重或输出路径');
  const allowed = new Map([[key('Qwen21UnifiedEncode') + '.prompt', ['text', key('Qwen21UnifiedEncode'), 'prompt']], [key('KSampler') + '.seed', ['seed', key('KSampler'), 'seed']]]);
  const checkParams = (params: ComfyTemplate['params']) => { if (!Array.isArray(params) || params.length > 2 || new Set(params.map(p => p.key)).size !== params.length || params.some(p => !same(allowed.get(p.key), [p.kind, p.nodeId, p.input]))) throw Error('本地模板只暴露真实提示词与种子，不得覆盖模型/路径/媒体类型'); };
  checkParams(template.params);
  const variants = template.variants;
  if (template.outputNodeId !== key('SaveImage') || !Array.isArray(variants) || variants.length !== 1 || variants[0].id !== 'default' || !same([...variants[0].nodeIds].sort(), Object.keys(wf).sort()) || !same(variants[0].outputNodeIds, [key('SaveImage')]) || variants[0].disabledNodes?.length || variants[0].slots?.length || !same(variants[0].params, template.params)) throw Error('本地图片模板必须是同一完整default输出，不能藏其它分支/槽位');
  checkParams(variants[0].params ?? []);
}

export type AgentLocalExecutionSources = { model: Pick<ModelCard, 'id' | 'model' | 'protocol' | 'baseUrl'>; modelsSignature: string; comfyHost: string; templates: ComfyTemplate[] };
export function createAgentLocalExecutionScope(policyValue: unknown, owner: { id: string; boardId: string; createdAt: number; originalGoal:string; compiledGoal:string; sourceKind:'public-goal'|'conversation' }, sources: AgentLocalExecutionSources): AgentLocalExecutionScope {
  const policy = parseAgentLocalExecutionPolicy(policyValue), card = sources.model;
  if (!id(owner.id) || !id(owner.boardId) || !Number.isSafeInteger(owner.createdAt) || owner.createdAt <= 0 || card.protocol !== 'ollama' || `${card.id}::${card.model}` !== policy.chatModelKey || !id(sources.modelsSignature)) throw Error('本地执行目标或明确Ollama模型来源不符');
  assertGoalSource(owner.originalGoal,owner.compiledGoal,owner.sourceKind);
  const modelOrigin = loopback(card.baseUrl), host = loopback(sources.comfyHost, true);
  const templates = policy.comfyTemplateIds.map(templateId => { const matches = sources.templates.filter(t => t.id === templateId); if (matches.length !== 1) throw Error('本地模板缺失或不唯一：' + templateId); const template = structuredClone(matches[0]); proveAgentLocalImageTemplate(template); return { id: templateId, fingerprint: fp(template), template }; });
  const core = { schemaVersion: 1 as const, runId: owner.id, boardId: owner.boardId, createdAt: owner.createdAt, originalGoal:owner.originalGoal,compiledGoalFingerprint:fp(owner.compiledGoal),sourceKind:owner.sourceKind, policy, modelsSignature: sources.modelsSignature, chat: { key: policy.chatModelKey, protocol: 'ollama' as const, origin: modelOrigin, fingerprint: fp({ key: policy.chatModelKey, protocol: card.protocol, baseUrl: modelOrigin }) }, comfy: { host, fingerprint: fp(host), templates } };
  return { ...core, fingerprint: fp(core) };
}
export function validateAgentLocalExecutionScope(run: Pick<AgentRuntimeRun, 'id' | 'boardId' | 'goal' | 'localExecutionScope' | 'textRouting' | 'tasks' | 'goalSupervisor' | 'planningReceipts'>): void {
  const s = run.localExecutionScope; if (s === undefined) return;
  if (run.textRouting || s.runId !== run.id || s.boardId !== run.boardId || s.schemaVersion !== 1 || !Number.isSafeInteger(s.createdAt) || s.createdAt <= 0 || !id(s.modelsSignature)) throw Error('本地执行范围不能混用纯文字策略或其它目标身份');
  assertGoalSource(s.originalGoal,run.goal,s.sourceKind);if(s.compiledGoalFingerprint!==fp(run.goal))throw Error('本地范围原始目标/公开编译结果已变化');
  const policy = parseAgentLocalExecutionPolicy(s.policy); if (!same(policy, s.policy) || s.chat?.key !== policy.chatModelKey || s.chat.protocol !== 'ollama' || !same(s.comfy.templates.map(t => t.id), policy.comfyTemplateIds) || loopback(s.chat.origin) !== s.chat.origin || loopback(s.comfy.host, true) !== s.comfy.host || s.comfy.fingerprint !== fp(s.comfy.host) || s.chat.fingerprint !== fp({ key: policy.chatModelKey, protocol: 'ollama', baseUrl: s.chat.origin })) throw Error('本地范围模型、模板或主机来源无效');
  for (const t of s.comfy.templates) { proveAgentLocalImageTemplate(t.template); if (t.id !== t.template.id || t.fingerprint !== fp(t.template)) throw Error('冻结本地模板与原指纹不符'); }
  const { fingerprint, ...core } = s; if (fingerprint !== fp(core)) throw Error('冻结本地执行范围指纹不符');
  if (run.goalSupervisor && run.goalSupervisor.modelKey !== policy.chatModelKey || run.planningReceipts?.some(r => r.model !== policy.chatModelKey || r.protocol !== 'ollama')) throw Error('本地目标规划或总控没有沿原明确Ollama模型');
  assertAgentLocalExecutionTasks(run, run.tasks, true);assertAgentLocalComfyBudget(run);
}
export function readAgentLocalExecutionSources(policy: AgentLocalExecutionPolicy): AgentLocalExecutionSources { const comfy = useComfy.getState(); if (!comfy.loaded) throw Error('本地模板Store未加载，不能猜测允许目录'); const settings=useSettings.getState().settings,card=resolveModelCard('chat',policy.chatModelKey);if(card.protocol!=='ollama'||card.id+'::'+card.model!==policy.chatModelKey)throw Error('本地指定模型失效，禁止采用resolver默认回退');const model={id:card.id,model:card.model,protocol:card.protocol,baseUrl:loopback(card.baseUrl)};return {model,modelsSignature:agentModelsSignature(),comfyHost:settings.comfy.host,templates:comfy.templates}; }
/** 主助手委托前只核来源，不创建run或代写模型动作。 */
export function agentLocalExecutionEntry(policyValue:unknown){const policy=parseAgentLocalExecutionPolicy(policyValue),sources=readAgentLocalExecutionSources(policy);const snapshot=createAgentLocalExecutionScope(policy,{id:'entry-source',boardId:'entry-source',createdAt:1,originalGoal:'入口来源核对',compiledGoal:'入口来源核对',sourceKind:'public-goal'},sources);return{modelKey:policy.chatModelKey,fingerprint:snapshot.fingerprint,policy};}
export function assertAgentLocalExecutionEntryAction(policy:unknown,action:{action:string}){if(policy!==undefined&&!['reply','workflow'].includes(action.action))throw Error('本地混合范围仅允许普通答复或原持久任务，不直接调用图片、视频、搜索或其它工具');}
export function assertAgentLocalComfyBudget(run:Pick<AgentRuntimeRun,'localExecutionScope'|'tasks'>,phase:'ledger'|'before-intent'|'after-intent'='ledger',taskId?:string){const s=run.localExecutionScope;if(!s)return;const count=run.tasks.filter(t=>t.kind==='comfy').reduce((n,t)=>n+t.attempts.length,0);if(count>s.policy.maxComfyCalls||phase==='before-intent'&&count>=s.policy.maxComfyCalls)throw Error('达到本目标原Comfy调用子预算；未知、失败和完成均不退款');if(phase==='after-intent'){const task=run.tasks.find(t=>t.id===taskId),last=task?.attempts[task.attempts.length-1];if(task?.kind!=='comfy'||last?.status!=='submitted')throw Error('Comfy运输没有当前已持久化提交意图');}}
function agentLocalExecutionSourcesLive(run: Pick<AgentRuntimeRun, 'id' | 'boardId' | 'goal' | 'localExecutionScope'>): boolean {
  const s = run.localExecutionScope; if (!s) return false;
  const current = createAgentLocalExecutionScope(s.policy, { id: run.id, boardId: run.boardId, createdAt: s.createdAt,originalGoal:s.originalGoal,compiledGoal:run.goal,sourceKind:s.sourceKind }, readAgentLocalExecutionSources(s.policy));
  const { modelsSignature: _frozenModels, fingerprint: _frozenFingerprint, ...frozen } = s, { modelsSignature: _liveModels, fingerprint: _liveFingerprint, ...live } = current;
  return same(frozen, live);
}
/** 本地目标仅认冻结来源；仍有效时沿用原注册表签名，失效或非本地目标交回全局签名闸门。 */
export function agentRunModelsSignature(run: Pick<AgentRuntimeRun, 'id' | 'boardId' | 'goal' | 'localExecutionScope'>): string {
  const current = agentModelsSignature(); if (!run.localExecutionScope) return current;
  try { return agentLocalExecutionSourcesLive(run) ? run.localExecutionScope.modelsSignature : current; } catch { return current; }
}
export function assertAgentLocalExecutionScopeLive(run: Pick<AgentRuntimeRun, 'id' | 'boardId' | 'goal' | 'localExecutionScope' | 'textRouting' | 'tasks' | 'goalSupervisor' | 'planningReceipts'>): void { if (!run.localExecutionScope) return; validateAgentLocalExecutionScope(run); if (!agentLocalExecutionSourcesLive(run)) throw Error('本地模型/服务地址/模板已变化，未沿旧范围提交'); }
export function agentLocalExecutionHasImageProof(run:Pick<AgentRuntimeRun,'localExecutionScope'>):boolean{const s=run.localExecutionScope;if(!s)return false;try{const {fingerprint,...core}=s;if(fingerprint!==fp(core)||!s.comfy.templates.length)return false;for(const t of s.comfy.templates){proveAgentLocalImageTemplate(t.template);if(t.id!==t.template.id||t.fingerprint!==fp(t.template))return false;}return true;}catch{return false;}}
export function agentLocalExecutionKindAllowed(run: Pick<AgentRuntimeRun, 'localExecutionScope'>, kind: string): boolean { return !run.localExecutionScope || localKinds.has(kind); }
export function assertAgentLocalExecutionTasks(run: Pick<AgentRuntimeRun, 'localExecutionScope'>, tasks: ReadonlyArray<Pick<AgentTaskDraft, 'kind' | 'data'>>, frozen = false): void {
  const s = run.localExecutionScope; if (!s) return;
  for (const t of tasks) {
    if (!localKinds.has(t.kind)) throw Error('本目标仅允许原本地文字与已证明图片Comfy，禁止其它生成种类');
    if (t.kind === 'llmText' && (t.data.op !== 'custom' || frozen && t.data.modelId !== s.policy.chatModelKey || t.data.modelId !== undefined && t.data.modelId !== s.policy.chatModelKey)) throw Error('本地文字任务必须沿明确Ollama模型和custom正文，不使用默认或其它模型');
    if (t.kind === 'comfy') { const template = s.comfy.templates.find(v => v.id === t.data.templateId)?.template; if (!template || t.data.variantId !== undefined && t.data.variantId !== 'default') throw Error('Comfy不属于本目标指定的本地图片模板/分支'); const allowed = new Set(template.params.map(p => p.key)); if (t.data.params !== undefined && (!object(t.data.params) || Object.keys(t.data.params).some(k => !allowed.has(k)))) throw Error('Comfy参数超出本目标实际允许模板'); }
  }
}
export function assertAgentLocalComfyUpstream(run:Pick<AgentRuntimeRun,'localExecutionScope'>,task:Pick<AgentTaskDraft,'kind'>,upstream:{images:readonly unknown[];videos:readonly unknown[];audios:readonly unknown[]}):void{if(!run.localExecutionScope||task.kind!=='comfy')return;if(!upstream||[upstream.images,upstream.videos,upstream.audios].some(v=>!Array.isArray(v)||v.length))throw Error('本目标仅许可无参考文生图，实际上游图片/视频/音频必须全空；签名稳定不能代替资格核验');}
/** 首次/追加资格用真实已有输出；计划内Comfy输出尚未执行也不能作为参考输入。 */
export function assertAgentLocalComfyPlanInputs(run:Pick<AgentRuntimeRun,'localExecutionScope'|'tasks'>,drafts:ReadonlyArray<Pick<AgentTaskDraft,'id'|'kind'|'data'|'dependsOn'|'inputs'>>,readOutput:(id:string)=>{images:readonly unknown[];videos:readonly unknown[];audios:readonly unknown[]}):void{if(!run.localExecutionScope)return;const known=new Map([...run.tasks,...drafts].map(t=>[t.id,t]));for(const task of drafts.filter(t=>t.kind==='comfy')){for(const source of task.dependsOn){const parent=known.get(source);if(!parent||!['prompt','note','llmText'].includes(parent.kind))throw Error('无参考Comfy不能依赖任何媒体生产任务或未知来源');}for(const nodeId of task.inputs)assertAgentLocalComfyUpstream(run,task,readOutput(nodeId));}}
export function freezeAgentLocalExecutionTask(run: Pick<AgentRuntimeRun, 'localExecutionScope'>, task: Pick<AgentRuntimeTask, 'kind' | 'data'>) { assertAgentLocalExecutionTasks(run, [task]); return run.localExecutionScope && task.kind === 'llmText' ? { ...task.data, modelId: run.localExecutionScope.policy.chatModelKey } : task.data; }
export function assertAgentLocalExecutionTool(run: Pick<AgentRuntimeRun, 'localExecutionScope'>, tool: string): void { const s = run.localExecutionScope; if (s && !(s.policy.toolIds ?? tools).includes((tool === 'goal.read_capability' ? 'goal.read_output' : tool) as typeof tools[number])) throw Error('本目标工具不在本地允许范围：' + tool); }
export function assertAgentLocalExecutionToolArgs(run:Pick<AgentRuntimeRun,'localExecutionScope'|'goalSupervisor'>,tool:string,args:Record<string,unknown>,assets?:AssetItem[]):void{
  if(!run.localExecutionScope)return;assertAgentLocalExecutionTool(run,tool);if(tool!=='assets.reuse')return;
  const matches=(run.goalSupervisor?.toolReceipts??[]).filter(t=>t.tool==='assets.search'&&t.status==='done'&&t.result?.kind==='done').flatMap(t=>{const data=t.result?.data as{assets?:Array<{id?:string;handle?:string}>}|undefined;return data?.assets?.filter(a=>a.handle===args.handle)??[];}),ids=[...new Set(matches.map(a=>a.id))];
  const library=assets??useAssets.getState().items,found=library.filter(a=>a.id===ids[0]&&!a.deletedAt);if(ids.length!==1||!id(ids[0])||found.length!==1)throw Error('本地复用缺真实搜索句柄或唯一当前资产');
  const asset=found[0];if(args.as==='text'){if(!asset.prompt?.trim())throw Error('本地文字复用缺已有正文');return;}
  const local=localAssetPath(asset.path);if(asset.kind!=='image'||!(/^data:image\/(?:png|jpe?g|webp|gif|avif|bmp);base64,/i.test(asset.path)||!!local&&/^[A-Za-z]:[\\/]/.test(local)&&/\.(?:png|jpe?g|webp|gif|avif|bmp)$/i.test(local)))throw Error('本地范围只复用本机图片文件或已有像素，禁止远程URL、UNC或其它媒体');
}
/** 仅投影本次未来任务，不删除历史任务或篡改模型原回复。 */
export function projectAgentLocalExecutionTaskSchema(run: Pick<AgentRuntimeRun, 'localExecutionScope'>, schema: Record<string, unknown>): Record<string, unknown> {
  if (!run.localExecutionScope) return schema;
  const result = structuredClone(schema) as any, s = run.localExecutionScope;
  result.properties.tasks.items.anyOf = result.properties.tasks.items.anyOf.filter((v: any) => localKinds.has(v.properties.kind.const)).filter((v: any) => v.properties.kind.const !== 'llmText' || v.properties.data.properties.op.const === 'custom').map((v: any) => { const kind = v.properties.kind.const, data = v.properties.data; if (kind === 'llmText') data.properties.modelId = { const: s.policy.chatModelKey }; if (kind === 'comfy') { data.properties.templateId = { enum: s.policy.comfyTemplateIds }; data.properties.variantId = { const: 'default' }; } return v; });
  return result;
}
export function agentLocalExecutionScopeSummary(run: Pick<AgentRuntimeRun, 'localExecutionScope'>) { const s = run.localExecutionScope; return s ? { schemaVersion: 1, fingerprint: s.fingerprint, chatModelKey: s.policy.chatModelKey, comfyHost: s.comfy.host, imageOnlyTemplates: s.comfy.templates.map(t => ({ id: t.id, fingerprint: t.fingerprint, mediaKind: 'image' })), tools: s.policy.toolIds ?? tools, rule: '仅本目标冻结的回环本地Ollama文字及已证明纯图片模板；禁止其它模型、生成种类和外部工具，仍受原费用/调用/质量门' } : undefined; }
export function assertAgentLocalExecutionTransition(before: AgentRuntimeRun | undefined, after: AgentRuntimeRun, frozenBefore = before?.localExecutionScope): void {
  if (before && !same(frozenBefore, after.localExecutionScope)) throw Error('已有目标不能追补、删除或改写本地执行范围');
  validateAgentLocalExecutionScope(after);
  if (!after.localExecutionScope) return;
  for(const old of before?.tasks.filter(t=>t.kind==='comfy')??[]){const next=after.tasks.find(t=>t.id===old.id);if(!next&&before&&isAgentUnlandedAppendWithdrawal(before,after))continue;if(!next||next.kind!=='comfy'||old.attempts.some((a,i)=>next.attempts[i]?.id!==a.id))throw Error('本地Comfy已消耗的尝试不得删除或回退');}
  for(const task of after.tasks.filter(t=>t.kind==='comfy')){const old=before?.tasks.find(t=>t.id===task.id);for(const a of task.attempts.slice(old?.attempts.length??0))if(a.status!=='submitted')throw Error('新本地Comfy调用必须先保存submitted意图');}
  const oldTools = new Set(before?.goalSupervisor?.toolReceipts?.map(t => t.id) ?? []); for (const t of after.goalSupervisor?.toolReceipts ?? []) if (!oldTools.has(t.id)) {if(t.status!=='intent')throw Error('本地工具必须先保存真实intent，不能直接追加完成回执');assertAgentLocalExecutionToolArgs(after,t.tool,t.args);}
  const intents = (r?: AgentRuntimeRun) => new Set([...(r?.planningReceipts ?? []).map(v => 'p:' + v.id), ...(r?.goalSupervisor?.receipts ?? []).map(v => 'g:' + v.id), ...(r?.goalSupervisor?.toolReceipts ?? []).map(v => 't:' + v.id), ...(r?.goalLifecycle?.reviews ?? []).map(v => 'q:' + v.id), ...(r?.tasks ?? []).flatMap(t => t.attempts.flatMap(a => ['a:' + a.id, ...(a.contentReviews ?? []).map(v => 'r:' + v.id)]))]);
  const prior = intents(before); if ([...intents(after)].some(v => !prior.has(v))) assertAgentLocalExecutionScopeLive(after);
}
