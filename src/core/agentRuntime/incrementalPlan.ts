import {agentOutputSourceCompletion,agentOutputSourceProof,validateAgentOutputSourceIdentity} from './outputSourceIdentity';
import type { AgentRuntimeRun, AgentRuntimeTask, AgentInputRebindEdge, AppNode, AssetItem, DirectorProject, DirectorSegment, AgentAssetReplacementSlot } from '../types';
import { agentOutputSlotFor, agentCommittedAssetReplacements, agentManualMediaChecks, agentAssetReplacementSuperseded } from './assetReplacement';
import { AGENT_FIELDS, affectedAgentTasks } from './plan';
import { semanticSignature } from '../canvasTask/plan';
import { directorDeliverySources, directorProjectSignature } from '../directorDeliveryInputs';
import {agentOutputGroupScope} from '../canvasTask/outputGroupScope';
import {agentGroupOutputConsumers,agentTaskPhysicalSources} from './groupInputs';
import {validateAgentGroupInputRun} from './groupInputAdoption';
import {agentInputDownstreamScope} from './inputDownstreamScope';
import {assertAgentInputDownstreamProjection} from './inputRebind';
import {agentManualMediaGroupContext} from './groupedOutputConsumers';
import {agentInputPolicySignature,isAgentComfyOrderedInputPolicy} from './inputRebindPolicy';
import {isAgentComfyMappedInputPolicy} from './inputRebindPolicy';
import {agentComfyMappedChange,agentComfyMappedReverse,agentComfyMappedPrior} from './inputReferenceScope';
import {AGENT_VIDEO_FRAME_PAIR_POLICY,AGENT_COMFY_ORDERED_INPUT_POLICY} from './inputReferenceScope';
import {isAgentInitialManualMediaCandidate} from './manualVideoCompletion';
import { AGENT_IMAGE_OUTPUT_FIELDS, validateAgentImageOutputData } from './imageOutputOptions';

/** 仅接收宿主已读取的事实，不读文件/store、不写节点或账本。SHA证据由宿主真实重读产生，格式检查不冒充重新摘要。 */
export type AgentIncrementalSnapshot = {
  runs?:AgentRuntimeRun[];manualScope?:import('../types').AgentOutputConsumerScope;manualMedia?:import('../types').AgentAssetReplacementMedia;manualVideo?:import('../types').AgentManualVideoCompletionProof;
  run: AgentRuntimeRun; board: { activeId: string; nodes: AppNode[]; edges: AgentInputRebindEdge[] };
  assets: AssetItem[]; files: Array<{ assetId: string; path: string; sha256: string; byteLength: number }>;
  inFlightNodeIds: string[]; project?: DirectorProject;
  /** 宿主本次真实重读所得；sourceExact只参与当次匹配，不进入持久计划。 */
  outputSource?:import('../types').AgentOutputSourceIdentity&{sourceExact:string};
};
export type AgentIncrementalIntent =
  | { kind: 'task-rework'; taskId: string; instruction: string }
  | { kind: 'asset-replacement'; mappedBatch?:true;oldAssetId: string; newAssetId: string; targetTaskId?: string; oldNodeId?: string; newNodeId?: string; reason: string }
  /** 人工采用同kind图库资产替换本run生产任务的当前有效输出；不生成、不新增attempt。 */
  | { kind: 'output-replacement'; oldAssetId: string; newAssetId: string; targetTaskId: string; reason: string; operation?:'adopt-current'|'complete-manual' };
export type AgentIncrementalPorts = {
  fingerprint: (value: unknown) => string;
  callCount: (run: AgentRuntimeRun) => number;
  /** 必须注入真实bridge签名/产物指纹/输入ID与原合同requiredReferences；不能抄旧attempt.signature。 */
  describeTask: (run: AgentRuntimeRun, task: AgentRuntimeTask) => { signature: string; outputFingerprint: string; inputAssetIds: string[]; requiredAssetIds: string[] };
  sourceUrl: (asset: AssetItem) => string;
  /** 注入原agentReworkPatch，包含真实Comfy分支/唯一正向入口解析；仅算patch，不更新原节点。 */
  previewRework: (run: AgentRuntimeRun, task: AgentRuntimeTask, instruction: string) => Record<string, unknown>;
  /** 与首次规划同源的最终模型能力校验；仅设置了新增输出选项的旧任务需要它。 */
  validateImageOutput?: (task: AgentRuntimeTask, hasImageInput: boolean) => void;
  /** 注入现有inputRebind.targetPolicy同源快照，不读取/修改全局配置。 */
  rebindPolicy?: (task: AgentRuntimeTask, node: AppNode) => import('../types').AgentInputRebindPolicy;
  rebindImageSourceOrder?: (task: AgentRuntimeTask, node: AppNode, edges: import('../types').AgentInputRebindEdge[]) => string[];
  /** 复用directorBridge原shotSignature，不以通用project签名冒充镜头稿签名。缺省只拒绝导演绑定的计划。 */
  shotSignature?: (project: DirectorProject, segment: DirectorSegment) => string;
};
export type AgentIncrementalConflict = { code: string; targetId?: string; message: string; severity: 'conflict' | 'unsupported' | 'warning' };
export type AgentIncrementalRoute =
  | { kind: 'runtime-rework'; taskId: string; instruction: string; previewFingerprint: string; changedFields: string[] }
  | { kind: 'runtime-input-rebind'; taskId: string; oldNodeId: string; newNodeId: string; reason: string; policySignature: string; consumerKind?:'imageGen'|'videoGen'; referenceMode?:'ordered'|'first-last-frame'|'comfy-default-pair'|'comfy-mapped'; referenceOrder?:string[]; comfyBinding?:{variantId:string;imageParamKeys:string[]}; mappedInput?:Pick<import('../types').AgentComfyMappedInputScope,'beforeMap'|'afterMap'|'beforeTaskMap'|'afterTaskMap'|'beforeAssignments'|'afterAssignments'|'positions'|'selectedNodeIds'>&{sourceOrderAfter:string[]};downstreamScope?:import('../types').AgentInputDownstreamScope }
  | { kind: 'runtime-output-replacement'; taskId: string; oldAssetId: string; newAssetId: string; outputKind: 'image' | 'video'; slot: AgentAssetReplacementSlot; reason: string };
export type AgentIncrementalPlan = {
  schemaVersion: 1; intent: AgentIncrementalIntent; status: 'ready' | 'unsupported' | 'conflict'; route?: AgentIncrementalRoute;
  rootTaskIds: string[]; affectedTaskIds: string[]; preservedTaskIds: string[]; retainAssetIds: string[]; freezePassedAssetIds: string[];
  taskEffects: Array<{taskId:string;action:'preserve-current-output';preservedAttemptIds:string[];retainedOutputAssetIds:string[];clearOldQualityAndSignatures:false} | { taskId: string; action: "mark-pending"; preservedAttemptIds: string[]; retainedOutputAssetIds: string[]; clearOldQualityAndSignatures: true } | { taskId: string; action: "adopt-manual-output"; preservedAttemptIds: string[]; retainedOutputAssetIds: string[]; adoptedOutputAssetIds: string[]; clearOldQualityAndSignatures: true }>;
  conflicts: AgentIncrementalConflict[];
  director?: { projectId: string; shots: Array<{ taskId: string; segmentId: string; action: 'mark-pending' | 'preserve-manual-and-mark-pending'; replaceApprovedTake: false; retainedTakeIds: string[] }>; staleDeliveryIds: string[]; alreadyStaleDeliveryIds: string[]; bible: Array<{ entity: 'script' | 'character' | 'definition'; id: string; taskId: string; action: 'append-version-only'; requiresManualAdoption: true }> };
  budget: { callsAlreadySpent: number; maxCalls: number; remainingCalls: number; callsLowerBound: number; regenerationCallsLowerBound?: number; estimatedCost: null; canIncreaseBudget: false };
  /** 同步原入口仅复用本plan的fresh冻结事实；提交仍重读，不携带sourceExact/Base64。 */
  outputEvidence?:{source:import('../types').AgentOutputSourceIdentity;files:AgentIncrementalSnapshot['files']};
  manualMedia?:import('../types').AgentAssetReplacementMedia;manualVideo?:import('../types').AgentManualVideoCompletionProof;
  frozen: { manual?:string;outputSource?:string;runId: string; boardId: string; revision: number; run: string; tasks: Array<{ id: string; kind?:AgentRuntimeTask['kind']; signature: string; outputFingerprint: string }>; edges: string; nodes: string; assets: string; files: string; references?:string; director?: string };
  guarantees: { dryRunOnly: true; canChangeTopology: false; canRewriteHistory: false; canSubmitModels: false }; fingerprint: string;
};
const reserved = new Set(['__proto__', 'prototype', 'constructor']);
function check(value: unknown, message: string): asserts value { if (!value) throw Error(`增量影响计划拒绝：${message}`); }
function plain(v: unknown): v is Record<string, unknown> { return !!v && typeof v === 'object' && !Array.isArray(v) && [Object.prototype, null].includes(Object.getPrototypeOf(v)); }
function id(v: unknown): asserts v is string { check(typeof v === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(v) && !reserved.has(v), '标识无效或为保留原型键'); }
function text(v: unknown): asserts v is string { check(typeof v === 'string' && !!v.trim() && v === v.trim() && v.length <= 2400 && !/data:[^;]+;base64,|[\u0000-\u0008\u000b-\u001f\u007f]/iu.test(v), '指令/原因须完整、明确且不超2400字符'); }
function unique(values: string[], label: string) { values.forEach(id); check(new Set(values).size === values.length, `${label}ID重复`); }
function ordered(v: unknown): unknown { return Array.isArray(v) ? v.map(ordered) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, ordered(x)])) : v; }
const same = (a: unknown, b: unknown) => JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));
/** 人工完成后的连续采用不产生模型attempt；沿同任务资产父链回到真实人工完成凭证。 */
function acceptedManualOutputOrigin(latest:NonNullable<AgentRuntimeRun['assetReplacement']>,signature:string):boolean{
  const seen=new Set<NonNullable<AgentRuntimeRun['assetReplacement']>>();let expected=latest.afterOutputAssetIds;
  for(let p:typeof latest|undefined=latest;p;p=p.previous){
    if(seen.has(p)||seen.size>=32)return false;seen.add(p);if(p.taskId!==latest.taskId||p.phase==='abandoned')continue;
    if(p.phase!=='committed'||!same(p.afterOutputAssetIds,expected))return false;
    if(p.operation==='complete-manual')return p.producerSignature===signature&&p.manualCompletion?.inputSignature===signature;
    expected=p.beforeOutputAssetIds;
  }
  return false;
}
const assetVersion = (a: AssetItem) => ({ id: a.id, kind: a.kind, path: a.path, contentHash: a.contentHash, createdAt: a.createdAt, width: a.width, height: a.height, deletedAt: a.deletedAt, boardId: a.boardId, nodeId: a.nodeId, groupId: a.groupId, groupSlot: a.groupSlot, agentRun: a.agentRun, director: a.director, lineage: a.lineage });
function intentValue(value: AgentIncrementalIntent): AgentIncrementalIntent {
  check(plain(value), '意图须为无原型结构对象'); const fields = value.kind === 'task-rework' ? ['kind', 'taskId', 'instruction'] : value.kind === 'asset-replacement' ? ['kind', 'oldAssetId', 'newAssetId', 'targetTaskId', 'oldNodeId', 'newNodeId', 'reason','mappedBatch'] : value.kind === 'output-replacement' ? ['kind','oldAssetId','newAssetId','targetTaskId','reason','operation'] : [];
  check(fields.length && Object.keys(value).every(k => fields.includes(k)), '未知意图或未授权字段');
  if(value.kind==='asset-replacement'&&value.mappedBatch!==undefined&&value.mappedBatch!==true)throw Error('集合输入投影标记必须为明确true');
  if (value.kind === 'task-rework') { id(value.taskId); if (value.instruction !== '') text(value.instruction); }
  else { if(value.kind==='output-replacement'&&value.operation!==undefined&&!['adopt-current','complete-manual'].includes(String(value.operation)))throw Error('未知输出采用操作');id(value.oldAssetId); id(value.newAssetId); text(value.reason); if(value.kind==='output-replacement')id(value.targetTaskId);else [value.targetTaskId, value.oldNodeId, value.newNodeId].filter(v => v !== undefined).forEach(id); }
  return structuredClone(value);
}
/** 当前事实→显式影响预览。ready仅代表可交给原入口审阅，绝不表示已变更、已授权执行或已完成通用重规划。 */
export function planAgentIncrementalChange(snapshot: AgentIncrementalSnapshot, value: AgentIncrementalIntent, ports: AgentIncrementalPorts, signal?: AbortSignal): AgentIncrementalPlan {
  const abort = () => signal?.throwIfAborted(); abort(); const intent = intentValue(value), { run, board, assets, files } = snapshot;
  check(run.schemaVersion === 1 && run.applied && !run.applying && !run.activeSince && !['running', 'planning', 'canceled'].includes(run.status) && Number.isSafeInteger(run.revision) && run.revision >= 1, '原run未落图、在途、取消或revision无效');
  id(run.id); id(run.boardId); check(board.activeId === run.boardId, '必须在原画布建立计划');
  unique(run.tasks.map(t => t.id), '任务'); unique(board.nodes.map(n => n.id), '节点'); unique(board.edges.map(e => e.id), '连线'); unique(assets.map(a => a.id), '资产'); unique(files.map(f => f.assetId), '文件证据'); unique(snapshot.inFlightNodeIds, '在途节点');
  check(!snapshot.inFlightNodeIds.length && !run.tasks.some(t => t.status === 'running' || board.nodes.find(n => n.id === t.nodeId)?.data.status === 'running'), '有原生/手动/排队任务在途');
  const tasks = new Map(run.tasks.map(t => [t.id, t])), nodes = new Map(board.nodes.map(n => [n.id, n])), byAsset = new Map(assets.map(a => [a.id, a]));
  const validateImage = (task: AgentRuntimeTask) => {
    if (task.kind !== 'imageGen') return;
    // 已落图任务可能保留imageOperation等运行字段；增量只重验输出选项，新patch仍按规划白名单检查。
    validateAgentImageOutputData(task.data);
    if (!AGENT_IMAGE_OUTPUT_FIELDS.some(field => task.data[field] !== undefined)) return;
    check(ports.validateImageOutput, '生图输出选项缺少当前模型能力校验，请重新查看影响');
    const hasImageInput = [...task.inputs, ...task.dependsOn.map(id => tasks.get(id)?.nodeId ?? '')].some(id => {
      const node = nodes.get(id);
      return node && !node.data.ignored && (Array.isArray(node.data.results) && node.data.results.length > 0 || ['image', 'imageGen', 'comfy', 'enhanceLocal', 'vectorize'].includes(node.type ?? ''));
    });
    ports.validateImageOutput(task, hasImageInput);
  };
  if(run.groupInputAdoption||run.tasks.some(t=>t.groupInputs))validateAgentGroupInputRun(run);
  for (const t of run.tasks) {
    const n = nodes.get(t.nodeId); check(Object.prototype.hasOwnProperty.call(AGENT_FIELDS, t.kind), '节点类型不在原Agent注册范围'); check(t.nodeId === `${run.id}_${t.id}` && n?.type === t.kind, 'task/node/run所有权或类型变化');
    unique(t.dependsOn, '依赖'); unique(t.inputs, '上下文'); check(t.dependsOn.every(d => tasks.has(d) && d !== t.id) && t.inputs.every(i => nodes.has(i) && !run.tasks.some(t => t.nodeId === i)), '依赖或上下文缺失/错归属');
    validateImage(t);
    const actual = board.edges.filter(e => e.target === t.nodeId).map(e => e.source), expected = t.groupInputs?agentTaskPhysicalSources(run,t,board):[...t.dependsOn.map(d => tasks.get(d)!.nodeId), ...t.inputs];
    check(actual.length === expected.length && new Set(actual).size === actual.length && expected.every(i => actual.includes(i)), '现有画布连线与原DAG不符，不能自动修剪拓扑');
  }
  const done = new Set<string>(), visiting = new Set<string>(); const visit = (id: string) => { check(!visiting.has(id), 'DAG存在循环'); if (done.has(id)) return; visiting.add(id); tasks.get(id)!.dependsOn.forEach(visit); visiting.delete(id); done.add(id); }; run.tasks.forEach(t => visit(t.id));
  for (const f of files) check(byAsset.has(f.assetId) && f.path === byAsset.get(f.assetId)!.path && /^[a-f0-9]{64}$/.test(f.sha256) && Number.isSafeInteger(f.byteLength) && f.byteLength > 0, '实际文件版本证据格式或路径不符');
  const conflicts: AgentIncrementalConflict[] = [], add = (severity: AgentIncrementalConflict['severity'], code: string, message: string, targetId?: string) => conflicts.push({ severity, code, message, ...(targetId ? { targetId } : {}) });
  if (run.inputRebind && !['committed', 'abandoned'].includes(run.inputRebind.phase)) add('conflict', 'pending-input-rebind', '原输入意图尚待恢复/核对，不能另立变更计划');
  if (run.assetReplacement && !['committed', 'abandoned'].includes(run.assetReplacement.phase)) add('conflict', 'pending-asset-replacement', '原资产替换事务尚待恢复/核对，不能另立变更计划');
  const descriptions = run.tasks.map(t => { const d = ports.describeTask(run, t); abort(); check(typeof d.signature === 'string' && !!d.signature && typeof d.outputFingerprint === 'string', '缺真实任务签名'); unique(d.inputAssetIds, '实际输入资产'); unique(d.requiredAssetIds, '合同引用'); return { task: t, ...structuredClone(d) }; });
  const described = new Map(descriptions.map(d => [d.task.id, d])); let roots: string[] = [], route: AgentIncrementalRoute | undefined,initialOutputImport=false;
  if (intent.kind === 'task-rework') {
    const target = tasks.get(intent.taskId); check(target, '返工任务不存在'); roots = [target.id];
    if (target.kind === 'llmText' && target.data.op !== 'custom') add('unsupported', 'non-custom-text', '原非custom文字操作不保证使用追加指令，请在原节点核对', target.id);
    else { try { const patch = intent.instruction ? ports.previewRework(run, target, intent.instruction) : {}; abort(); check(plain(patch) && (!intent.instruction || Object.keys(patch).length > 0), '原返工解析没有有效patch'); if (target.kind === 'imageGen') check(Object.keys(patch).every(field => AGENT_FIELDS.imageGen.includes(field)), '生图任务包含未开放的参数'); validateImage({ ...target, data: { ...target.data, ...patch } }); route = { kind: 'runtime-rework', taskId: target.id, instruction: intent.instruction, previewFingerprint: ports.fingerprint(patch), changedFields: Object.keys(patch).sort() }; } catch (error) { abort(); add('unsupported', 'rework-not-supported', String(error).slice(0, 400), target.id); } }
  } else if (intent.kind === 'output-replacement') {
    const old = byAsset.get(intent.oldAssetId), next = byAsset.get(intent.newAssetId); check(old && next, '原/新资产缺失');
    if(intent.operation==='adopt-current'&&(old.id!==next.id||old.path!==next.path))add('conflict','current-output-different','同步当前产物不能夹带媒体替换');
    const target = tasks.get(intent.targetTaskId); check(target, '生产任务不存在'); roots = [target.id];
    const node = nodes.get(target.nodeId), producers = run.tasks.filter(t => t.outputAssetIds.includes(old.id));
    const initialImport=intent.operation==='complete-manual'&&!snapshot.manualScope&&old.id===next.id&&node&&isAgentInitialManualMediaCandidate(run,target,node,board.edges);
    initialOutputImport=!!initialImport;
    if (intent.operation!=='adopt-current'&&!initialImport&&(old.id === next.id || old.path === next.path)) add('unsupported', 'in-place-asset-edit', '同ID/同路径原位改写不作为新版本接纳，须保留旧文件并明确新资产');
    if (old.deletedAt || next.deletedAt) add('conflict', 'deleted-source', '原/新资产已经删除，不能认领', old.id);
    const adopted=agentCommittedAssetReplacements(run.assetReplacement).find(p=>p.taskId===target.id);
    const owned=old.agentRun?.runId===run.id&&old.agentRun.taskId===target.id;
    if (initialImport?producers.length!==0:producers.length !== 1 || producers[0]?.id !== target.id || !owned&&(!adopted||adopted.newAsset.id!==old.id||adopted.newAsset.path!==old.path)) add('conflict', 'ambiguous-asset-owner', '生成或原明确采用资产的run/task归属不明确', old.id);
    if (!['image', 'video'].includes(old.kind) || next.kind !== old.kind) add('unsupported', 'output-kind-unsupported', '原runner仅图片/视频生产输出支持人工替换；audio/pdf/vector/other无生产输出语义，明确阻断', old.id);
    if (!['imageGen', 'videoGen', 'comfy'].includes(target.kind) || !node || node.data.ignored || node.data.status === 'running' || (intent.operation==='complete-manual'?target.status!=='pending':target.status !== 'succeeded')) add('unsupported', 'producer-not-ready', '生产任务须已完成且节点空闲，才能人工采用其输出', target.id);
    else {
      const d = node.data as Record<string, unknown>;let found = [...new Set([old.path, ports.sourceUrl(old)])].map(src => ({ src, slot: agentOutputSlotFor(target.kind, d, src) })).find(x => x.slot);
      if(!found&&snapshot.outputSource){try{const p=snapshot.outputSource;validateAgentOutputSourceIdentity(p);const file=files.find(f=>f.assetId===old.id),completion=agentOutputSourceCompletion(run,target,{...old,kind:old.kind as 'image'|'video',sha256:p.mediaSHA256});if(p.runId!==run.id||p.taskId!==target.id||p.assetId!==old.id||file?.sha256!==p.mediaSHA256||file.byteLength!==p.byteLength||!same(completion,p.completion)||p.slot.field!=='results'||p.sourceIndex!==(Number.isSafeInteger(d.picked)?Number(d.picked):0)||!Array.isArray(d.results)||d.results[p.sourceIndex!]!==p.sourceExact)throw Error('source identity与当前槽/任务不一致');if(intent.operation||snapshot.manualScope)throw Error('内联原生输出仅普通单run替换');found={src:p.sourceExact,slot:p.slot};}catch{/* 缺fresh/错归属/错槽不补造别名。 */}}

      if (!found) add('conflict', 'output-not-current', '原资产不是节点当前有效输出（可能已被改选或覆盖），保留旧版', old.id);
      else if (found.slot!.field === 'results' && old.kind !== 'image' || found.slot!.field !== 'results' && old.kind !== 'video') add('conflict', 'slot-kind-mismatch', '输出槽位与媒体类型不一致', old.id);
      else route = { kind: 'runtime-output-replacement', taskId: target.id, oldAssetId: old.id, newAssetId: next.id, outputKind: old.kind as 'image' | 'video', slot: found.slot!, reason: intent.reason };
    }
    if(intent.operation==='complete-manual'){try{if(!snapshot.manualMedia||snapshot.manualMedia.id!==next.id)throw Error('缺真实解码媒体证明');agentManualMediaChecks(run,target,node!,snapshot.manualMedia,snapshot.manualVideo);if(snapshot.manualVideo?.director&&(!snapshot.project||ports.fingerprint({...snapshot.project,updatedAt:undefined})!==snapshot.manualVideo.director.projectSignature||ports.fingerprint(run.directorBinding)!==ports.fingerprint(snapshot.manualVideo.director.binding)))throw Error('人工导演视频预览原项目或完整绑定变化');if(snapshot.manualMedia.kind==='video'&&snapshot.manualScope&&(!snapshot.manualScope.manualOutput||snapshot.manualScope.currentOutput||snapshot.manualScope.transitive||snapshot.manualScope.groupOutputs||run.directorBinding||snapshot.manualVideo?.director))throw Error('人工视频共享仅原flat直接manual范围，导演与组集合不支持');agentManualMediaGroupContext(snapshot.runs??[run],board,run.id,target.id,ports.fingerprint,false,snapshot.manualScope);}catch(e){add('unsupported','manual-media-unverified',String(e).slice(0,400),target.id)}}
    try{if(intent.operation==='complete-manual')agentManualMediaGroupContext(snapshot.runs??[run],board,run.id,target.id,ports.fingerprint,false,snapshot.manualScope);else agentOutputGroupScope(board,target.nodeId,agentGroupOutputConsumers(run,board,target.nodeId))}catch(e){add('unsupported','group-consumer-scope',String(e).slice(0,400),target.id)}
    const closure = new Set(affectedAgentTasks(run.tasks, target.id));
    for (const d of descriptions) if ([...d.inputAssetIds, ...d.requiredAssetIds].includes(old.id) && !closure.has(d.task.id)) add('conflict', 'consumer-outside-closure', '有消费者不在原DAG下游闭包内，不能静默扩大范围', d.task.id);
  } else {
    const old = byAsset.get(intent.oldAssetId), next = byAsset.get(intent.newAssetId); check(old && next, '原/新资产缺失');
    const consumers = descriptions.filter(d => [...d.inputAssetIds, ...d.requiredAssetIds].includes(old.id)).map(d => d.task.id), producers = run.tasks.filter(t => t.outputAssetIds.includes(old.id)); roots = [...consumers];
    if (old.id === next.id || old.path === next.path) add('unsupported', 'in-place-asset-edit', '同ID/同路径原位改写不作为新版本接纳，须保留旧文件并明确新资产');
    if (old.deletedAt || next.deletedAt) add('conflict', 'deleted-source', '原/新资产已经删除，不能认领', old.id);
    if (producers.length > 1 || producers.some(t => old.agentRun?.runId !== run.id || old.agentRun.taskId !== t.id)) add('conflict', 'ambiguous-asset-owner', '生成资产的run/task归属不明确', old.id);
    const bibleUsers = snapshot.project ? [...snapshot.project.characters, ...(snapshot.project.assetDefinitions ?? [])].filter(e => e.assetIds?.includes(old.id)) : [];
    if (bibleUsers.length && !intent.targetTaskId) add('unsupported', 'bible-asset-reference-needs-mapping', '角色/场景素材也引用原资产；不能猜新的Bible身份或扩大镜头影响，须显式映射', old.id);
    if (!intent.targetTaskId || !intent.oldNodeId || !intent.newNodeId) {
      if (producers.length) { roots = [...new Set([...producers.map(t => t.id), ...consumers])]; add('unsupported', 'owned-output-replacement', '不能替换原完成attempt的输出。可明确返工生产任务，或只重绑受支持叶任务的显式输入', old.id); }
      else if (consumers.length > 1) add('unsupported', 'shared-source', '共有素材影响多个消费者，须逐一明确变更范围，不自动重构DAG', old.id);
      else add('unsupported', 'explicit-binding-required', '资产替换须明确原/新静态图节点和原目标任务；不猜节点别名', old.id);
    } else {
      const target = tasks.get(intent.targetTaskId); check(target && consumers.includes(target.id), '目标未实际消费原资产'); roots = [target.id];
      if (consumers.some(id => id !== target.id)) add('warning', 'other-consumers-retained', '显式仅换目标输入；其他消费者保留原来源', target.id);
      const n = nodes.get(target.nodeId)!, oldNode = nodes.get(intent.oldNodeId), newNode = nodes.get(intent.newNodeId);
      const staticImage = (source: AppNode | undefined, a: AssetItem) => source?.type === 'image' && !source.parentId && !source.data.ignored && source.data.status !== 'running' && !board.edges.some(e => e.target === source.id) && typeof source.data.src === 'string' && !/^(data:|blob:)/i.test(source.data.src) && [a.path, ports.sourceUrl(a)].includes(source.data.src);
      let downstreamScope:import('../types').AgentInputDownstreamScope|undefined,scopeValid=true;try{downstreamScope=agentInputDownstreamScope(run,board,target.id,target.kind==='imageGen'||target.kind==='videoGen'?target.kind:'comfy');}catch{scopeValid=false;}
      if (!['comfy','imageGen','videoGen'].includes(target.kind) || n.parentId&&!(target.kind==='comfy'&&downstreamScope) || n.data.ignored || !scopeValid || old.kind !== 'image' || next.kind !== 'image' || !staticImage(oldNode, old) || !staticImage(newNode, next)) add('unsupported', 'rebind-outside-existing-slice', '原重绑只支持独立静态图→明确同run普通DAG消费者；组内Comfy须有原组出口scope，其他分组或未管理消费者不推定可执行', target.id);
      else if (!target.inputs.includes(oldNode!.id) || target.inputs.includes(newNode!.id) || board.edges.filter(e => e.source === oldNode!.id && e.target === n.id).length !== 1) add('conflict', 'input-binding-conflict', '原输入不唯一或新来源已接入', target.id);
      else if (!ports.rebindPolicy) add('unsupported', 'rebind-policy-unavailable', '缺现有模板图片入口策略端口', target.id);
      else { try { assertAgentInputDownstreamProjection(run,board,target.id,target.inputs.map(id=>id===oldNode!.id?newNode!.id:id),board.edges.filter(e=>e.target===n.id).map(e=>e.source===oldNode!.id?{...e,source:newNode!.id}:e)); const p = ports.rebindPolicy(target, n); abort(); agentInputPolicySignature(target,n,p);
        let comfyOrder:string[]|undefined,mappedInput:Extract<AgentIncrementalPlan['route'],{kind:'runtime-input-rebind'}>['mappedInput'];
        if(isAgentComfyMappedInputPolicy(p)){
          check(ports.rebindImageSourceOrder,'缺原Comfy映射runner来源顺序');const before=board.edges.filter(e=>e.target===n.id),after=before.map(e=>e.source===oldNode!.id?{...e,source:newNode!.id}:e);
          comfyOrder=ports.rebindImageSourceOrder(target,n,before);const sourceOrderAfter=ports.rebindImageSourceOrder(target,n,after),source=(id:string)=>{const n=nodes.get(id);check(n?.type==='image'&&typeof n.data.src==='string','映射实际来源缺失');return{nodeId:id,src:n.data.src as string}};
          check(same(comfyOrder,p.mapped.sourceOrder),'Comfy映射策略与实际物理来源不符');
          const prior=agentComfyMappedPrior(run,target.id),restore=intent.mappedBatch&&prior?.scope.kind==='comfy-mapped'&&prior.newNodeId===oldNode!.id&&prior.oldNodeId===newNode!.id?prior.scope:agentComfyMappedReverse(run.inputRebind,target.id,oldNode!.id,newNode!.id);
          mappedInput={selectedNodeIds:board.nodes.filter(n=>n.selected).map(n=>n.id).sort(),...agentComfyMappedChange(p.imageParamKeys,comfyOrder.map(source),sourceOrderAfter.map(source),oldNode!.id,newNode!.id,p.mapped.map,target.data.imageSlotMap as Record<string,string>|undefined,restore),sourceOrderAfter,positions:[...new Set([...comfyOrder,newNode!.id])].map(nodeId=>({nodeId,position:structuredClone(nodes.get(nodeId)!.position)}))};
        }
        if(isAgentComfyOrderedInputPolicy(p)){
          check(ports.rebindImageSourceOrder,'缺原Comfy runner有序图片入口');const before=board.edges.filter(e=>e.target===n.id),after=before.map(e=>e.source===oldNode!.id?{...e,source:newNode!.id}:e);
          comfyOrder=ports.rebindImageSourceOrder(target,n,before);const actual=ports.rebindImageSourceOrder(target,n,after);
          check(comfyOrder.length===2&&new Set(comfyOrder).size===2&&same(actual,comfyOrder.map(id=>id===oldNode!.id?newNode!.id:id)),'新来源物理位置会倒置原Comfy图片入口职责，请先核对画布位置');
        }
        if(p.kind==='videoGen'&&p.referenceSource==='first-last-frame'){
          // 本切片仅flat；与原runner orderedInEdges一样按物理y/x及原边稳定顺序预测，不移动来源或伪造角色。
          const projected=board.edges.filter(e=>e.target===n.id).map(e=>e.source===oldNode!.id?newNode!.id:e.source).filter(id=>nodes.get(id)?.type==='image').sort((a,b)=>nodes.get(a)!.position.y-nodes.get(b)!.position.y||nodes.get(a)!.position.x-nodes.get(b)!.position.x),expected=p.referenceOrder.map(id=>id===oldNode!.id?newNode!.id:id);
          check(same(projected,expected),'新来源物理位置会倒置原首尾帧职责，请先核对画布位置');
        }
        route = { kind: 'runtime-input-rebind', taskId: target.id, oldNodeId: oldNode!.id, newNodeId: newNode!.id, reason: intent.reason, policySignature: p.signature,...(p.kind==='imageGen'&&p.referenceSource==='upstream-ordered'?{referenceMode:'ordered' as const,referenceOrder:[...p.referenceOrder]}:p.kind==='videoGen'&&p.referenceSource==='first-last-frame'?{referenceMode:'first-last-frame' as const,referenceOrder:[...p.referenceOrder]}:isAgentComfyMappedInputPolicy(p)?{referenceMode:'comfy-mapped' as const,referenceOrder:comfyOrder!,comfyBinding:{variantId:p.variantId,imageParamKeys:[...p.imageParamKeys]},mappedInput}:isAgentComfyOrderedInputPolicy(p)?{referenceMode:'comfy-default-pair' as const,referenceOrder:comfyOrder!,comfyBinding:{variantId:p.variantId||'default',imageParamKeys:[...p.imageParamKeys]}}:{}),...(target.kind==='imageGen'||target.kind==='videoGen'?{consumerKind:target.kind}:{}),...(downstreamScope?{downstreamScope}:{}) }; } catch (error) { abort(); add('unsupported', 'rebind-policy-conflict', String(error).slice(0, 400), target.id); } }
    }
  }
  const union = new Set(roots.flatMap(id => affectedAgentTasks(run.tasks, id))), affected = run.tasks.filter(t => union.has(t.id)), preserved = run.tasks.filter(t => !union.has(t.id));
  for (const t of affected) {
    const last = t.attempts[t.attempts.length - 1], reviews = last?.contentReviews, latestReview = reviews?.[reviews.length - 1];
    // task-rework只读预览可识别明确已通过的新稿；旧unknown审核诊断保留、仍计预算，不改其状态。
    const acceptedCurrent = intent.kind === 'task-rework' && t.status === 'succeeded' && !t.contentReviewPending && last?.status === 'done'
      && latestReview?.status === 'done' && Array.isArray(latestReview.checks) && latestReview.checks.length > 0
      && [...t.quality, ...(last.contentChecks ?? []), ...latestReview.checks].every(c => c.passed || c.severity === 'warning');
    if (t.attempts.some(a => a.status === 'submitted' || a.status === 'unknown' || a.contentReviews?.some(v => v.status === 'submitted' || v.status === 'unknown' && !acceptedCurrent))) add('conflict', 'unresolved-remote-result', '原远端生成/审核结果待核对，先恢复同一请求，不能重投', t.id);
    if (t.textContract?.repair) add('unsupported', 'scoped-repair-requires-explicit-contract', '已有字段保护合同；此首版意图未显式给新字段范围，不经普通返工清除原scope', t.id);
    if (t.textContract?.skillScope?.skills.some(s => s.status === 'needs-review')) add('conflict', 'professional-scope-needs-review', '现有专业范围待明确审阅，不能把计划预览当作自动执行授权', t.id);
    const n = nodes.get(t.nodeId)!;
    let grouped=!!n.parentId;
    if(grouped&&intent.kind==='asset-replacement'&&route?.kind==='runtime-input-rebind'&&route.taskId===t.id&&t.kind==='comfy'&&route.downstreamScope)grouped=false;
    if(grouped&&intent.kind==='output-replacement'){try{if(intent.operation==='complete-manual'&&t.id===intent.targetTaskId)agentManualMediaGroupContext(snapshot.runs??[run],board,run.id,t.id,ports.fingerprint,false,snapshot.manualScope);else agentOutputGroupScope(board,n.id,agentGroupOutputConsumers(run,board,n.id));grouped=false}catch{/* 未明确映射的聚合和特殊组继续阻断。 */}}
    let mapped=false;if(t.groupInputs){try{const sources=agentTaskPhysicalSources(run,t,board),actual=board.edges.filter(e=>e.target===t.nodeId).map(e=>e.source);mapped=sources.length===actual.length&&sources.every(id=>actual.includes(id));}catch{/* 旧声明不能自动接纳新成员。 */}}
    if (grouped || !mapped&&t.inputs.some(id => nodes.get(id)?.type === 'group' || nodes.get(id)?.parentId)) add('unsupported', 'group-context', '组聚合输入或其他成员的隐式依赖仍须明确核对', t.id);
    if (board.edges.some(e => e.source === n.id && !run.tasks.some(t => t.nodeId === e.target)&&!(intent.kind==='output-replacement'&&intent.operation==='complete-manual'&&snapshot.manualScope?.manualOutput&&snapshot.manualScope.edges.some(x=>x.id===e.id&&x.source===e.source&&x.target===e.target&&(x.sourceHandle??'out')===(e.sourceHandle??'out')&&(x.targetHandle??'in')===(e.targetHandle??'in'))))) add('unsupported', 'unmanaged-downstream', '有原DAG之外的下游，原闭包不能冒充全部画布影响', t.id);
  }
  const passed = preserved.filter(t => t.status === 'succeeded' && !t.contentReviewPending && ![...t.quality, ...(t.attempts[t.attempts.length - 1]?.contentChecks ?? [])].some(c => !c.passed && c.severity !== 'warning'));
  const manualOutputs=new Map(agentCommittedAssetReplacements(run.assetReplacement).map(p=>[p.taskId,p]));
  for (const t of passed) { const d = described.get(t.id)!, a = t.attempts[t.attempts.length - 1],manual=manualOutputs.get(t.id),hasManual=manual&&same(t.outputAssetIds,manual.afterOutputAssetIds);
    if(!a&&manual&&manual.operation!=='complete-manual'&&hasManual&&!agentAssetReplacementSuperseded(run,manual)&&t.inputSignature===manual.producerSignature&&d.signature===manual.producerSignature&&!!t.outputFingerprint&&t.outputFingerprint===d.outputFingerprint&&Object.entries(manual.afterOutputs).every(([k,v])=>same(nodes.get(t.nodeId)?.data[k],v))&&acceptedManualOutputOrigin(manual,d.signature))continue;
    if(manual?.operation==='complete-manual'&&!agentAssetReplacementSuperseded(run,manual)&&same(t.outputAssetIds,manual.afterOutputAssetIds)&&t.inputSignature===manual.producerSignature&&d.signature===manual.producerSignature&&t.outputFingerprint===manual.afterOutputFingerprint&&d.outputFingerprint===manual.afterOutputFingerprint)continue; if (!['prompt', 'note'].includes(t.kind) && !a || a && (a.status !== 'done' || a.signature !== d.signature || !hasManual&&a.outputFingerprint && a.outputFingerprint !== d.outputFingerprint) || t.outputFingerprint && t.outputFingerprint !== d.outputFingerprint) add('conflict', 'preserved-output-drift', '未受影响的已通过任务实际签名/产物发生变化，不能冻结为有效版本', t.id); }
  const requiredAssets = new Set(descriptions.flatMap(d => [...d.inputAssetIds, ...d.requiredAssetIds, ...d.task.outputAssetIds]));
  if (intent.kind === 'asset-replacement' || intent.kind === 'output-replacement') { requiredAssets.add(intent.oldAssetId); requiredAssets.add(intent.newAssetId); }
  if (run.designBinding) {
    if (run.designBinding.phase !== 'ready') add('conflict', 'design-binding-not-ready', '原设计冻结/保存意图未完成，先恢复原绑定，不建立并行变更计划');
    for (const source of run.designBinding.sources) requiredAssets.add(source.id);
    for (const [variantId, deliveryId] of Object.entries(run.designBinding.current)) { const d = run.designBinding.deliveries.find(d => d.id === deliveryId); if (!d || d.variantId !== variantId || d.status !== 'current') add('conflict', 'design-current-conflict', '原设计current指针/尺寸/阶段不一致；须原入口先核对', deliveryId); else d.parts.forEach(p => requiredAssets.add(p.assetId)); }
  }
  let director: AgentIncrementalPlan['director'];
  if (run.directorBinding) {
    const b = run.directorBinding, p = snapshot.project, dn = nodes.get(b.nodeId);
    check(p?.id === b.projectId && p.boardId === run.boardId && p.nodeId === b.nodeId && dn?.type === 'director' && dn.data.projectId === p.id, '导演项目/node/board绑定归属变化');
    unique(b.shots.map(s => s.taskId), '绑定镜头任务'); unique(b.shots.map(s => s.segmentId), '绑定片段');
    const segments = p.scenes.flatMap(s => s.segments); unique(segments.map(s => s.id), '导演片段'); unique(segments.flatMap(s => (s.takes ?? []).map(t => t.id)), '导演Take'); const shots: NonNullable<AgentIncrementalPlan['director']>['shots'] = [];
    for (const link of b.shots.filter(s => union.has(s.taskId))) {
      const segment = segments.find(s => s.id === link.segmentId); check(segment?.agentSource?.runId === run.id && segment.agentSource.taskId === link.taskId, '绑定镜头删除或被其他run/task占用');
      const approved = segment.takes?.find(t => t.id === segment.approvedTakeId);
      if (segment.approvedTakeId && !approved) add('conflict', 'missing-approved-take', '导演当前采用Take已缺失', segment.id);
      if (approved && approved.id === link.approvedTakeId && link.lastTakeId === approved.id && (!approved.agentSource || approved.agentSource.runId !== run.id || approved.agentSource.taskId !== link.taskId || approved.agentSource.assetId !== approved.assetId)) add('conflict', 'bound-take-ownership-conflict', '绑定声称的原采用Take缺同run/task/asset来源', approved.id);
      if (!ports.shotSignature) add('unsupported', 'director-signature-unavailable', '缺原镜头稿签名，不能建议自动同步', link.taskId);
      const safe = ports.shotSignature && ports.shotSignature(p, segment) === link.inputSignature && (segment.approvedTakeId ?? null) === (link.approvedTakeId ?? null); abort();
      shots.push({ taskId: link.taskId, segmentId: segment.id, action: safe ? 'mark-pending' : 'preserve-manual-and-mark-pending', replaceApprovedTake: false, retainedTakeIds: (segment.takes ?? []).map(t => t.id) });
      if (!safe) add('warning', 'manual-director-version', '原导演稿或采用已手改；原入口只标pending且保留稿件/采用，后续不得声称自动安全采用', segment.id);
    }
    const projected = { ...p, scenes: p.scenes.map(s => ({ ...s, segments: s.segments.map(seg => shots.some(s => s.segmentId === seg.id) ? { ...seg, agentSource: { ...seg.agentSource!, pending: true } } : seg) })) };
    const beforeDelivery = directorProjectSignature(p), afterDelivery = directorProjectSignature(projected), currentDeliveries = (p.deliveries ?? []).filter(d => d.status === 'current');
    const staleDeliveryIds = currentDeliveries.filter(d => d.projectSignature === beforeDelivery && d.projectSignature !== afterDelivery).map(d => d.id), alreadyStaleDeliveryIds = currentDeliveries.filter(d => d.projectSignature !== beforeDelivery).map(d => d.id);
    if (alreadyStaleDeliveryIds.length) add('warning', 'already-stale-delivery', '已有current交付签名先前已不一致，单列保留，不冒称由本次变更造成');
    const bible: NonNullable<AgentIncrementalPlan['director']>['bible'] = [];
    for (const [entity, list] of [['script', p.scripts ?? []], ['character', p.characters], ['definition', p.assetDefinitions ?? []]] as const) for (const e of list) if (e.agentBible?.runId === run.id && union.has(e.agentBible.taskId)) bible.push({ entity, id: e.id, taskId: e.agentBible.taskId, action: 'append-version-only', requiresManualAdoption: true });
    director = { projectId: p.id, shots, staleDeliveryIds, alreadyStaleDeliveryIds, bible };
    directorDeliverySources(p).sourceAssetIds.forEach(id => requiredAssets.add(id)); if (p.exportAssetId) requiredAssets.add(p.exportAssetId);
  }
  for (const assetId of requiredAssets) {
    const a = byAsset.get(assetId); if (!a || a.deletedAt) add('conflict', 'missing-current-asset', '当前消费/输出/交付资产缺失或已删除，不能冻结为有效版本', assetId);
    else if (!files.some(f => f.assetId === assetId)) add('conflict', 'missing-file-evidence', '缺真实文件重读SHA/长度证据，元数据或contentHash不能替代', assetId);
  }
  if (route?.kind === 'runtime-input-rebind' && run.tasks.some(t => t.attempts.some(a => ['submitted', 'unknown'].includes(a.status) || a.contentReviews?.some(v => ['submitted', 'unknown'].includes(v.status))))) add('conflict', 'rebind-unresolved-run', '原重绑入口要求整个run没有待核对远端/审核结果');
  const callsAlreadySpent = ports.callCount(run), maxCalls = run.limits.maxCalls, regenerationCallsLowerBound = affected.reduce((n, t) => n + (['prompt', 'note'].includes(t.kind) ? 0 : t.kind === 'llmText' && t.textContract && run.contentPolicy ? 2 : 1), 0);
  const callsLowerBound = intent.kind === 'asset-replacement' || intent.kind === 'output-replacement' ? 0 : regenerationCallsLowerBound; abort();
  check(Number.isSafeInteger(callsAlreadySpent) && callsAlreadySpent >= 0 && Number.isSafeInteger(maxCalls) && maxCalls >= 0, '缺原预算计数或上限');
  if (maxCalls - callsAlreadySpent < callsLowerBound) add('conflict', 'insufficient-call-budget', '原剩余调用数低于最少生成/审核次数；不能自动加预算或另建run绕过');
  abort(); const status = conflicts.some(c => c.severity === 'conflict') ? 'conflict' : conflicts.some(c => c.severity === 'unsupported') ? 'unsupported' : 'ready';
  const plan: AgentIncrementalPlan = {
    schemaVersion: 1, intent, status, ...(snapshot.outputSource?{outputEvidence:{source:agentOutputSourceProof(snapshot.outputSource),files:structuredClone(files)}}:{}),...(intent.kind==='output-replacement'&&intent.operation==='complete-manual'&&snapshot.manualMedia?{manualMedia:structuredClone(snapshot.manualMedia),...(snapshot.manualVideo?{manualVideo:structuredClone(snapshot.manualVideo)}:{})}:{}), ...(status === 'ready' && route ? { route } : {}), rootTaskIds: roots, affectedTaskIds: affected.map(t => t.id), preservedTaskIds: preserved.map(t => t.id), retainAssetIds: assets.map(a => a.id), freezePassedAssetIds: [...new Set(passed.flatMap(t => t.outputAssetIds))], taskEffects: affected.map(t => intent.kind==='output-replacement'&&intent.operation==='adopt-current'&&t.id===intent.targetTaskId?{taskId:t.id,action:'preserve-current-output' as const,preservedAttemptIds:t.attempts.map(a=>a.id),retainedOutputAssetIds:[...t.outputAssetIds],clearOldQualityAndSignatures:false as const}:intent.kind === 'output-replacement' && t.id === intent.targetTaskId
      ? { taskId: t.id, action: "adopt-manual-output" as const, preservedAttemptIds: t.attempts.map(a => a.id), retainedOutputAssetIds: [...t.outputAssetIds], adoptedOutputAssetIds: initialOutputImport?[intent.newAssetId]:t.outputAssetIds.map(a => a === intent.oldAssetId ? intent.newAssetId : a), clearOldQualityAndSignatures: true as const }
      : { taskId: t.id, action: "mark-pending" as const, preservedAttemptIds: t.attempts.map(a => a.id), retainedOutputAssetIds: [...t.outputAssetIds], clearOldQualityAndSignatures: true as const }), conflicts, ...(director ? { director } : {}),
    budget: { callsAlreadySpent, maxCalls, remainingCalls: Math.max(0, maxCalls - callsAlreadySpent), callsLowerBound, ...(intent.kind === 'asset-replacement' || intent.kind === 'output-replacement' ? { regenerationCallsLowerBound } : {}), estimatedCost: null, canIncreaseBudget: false },
    frozen: { ...(snapshot.outputSource?{outputSource:ports.fingerprint(agentOutputSourceProof(snapshot.outputSource))}:{}),...(intent.kind==='output-replacement'&&intent.operation==='complete-manual'?{manual:ports.fingerprint({media:snapshot.manualMedia,...(snapshot.manualVideo?{video:snapshot.manualVideo}:{}),...(snapshot.manualScope?{scope:snapshot.manualScope}:{}),context:(()=>{try{return agentManualMediaGroupContext(snapshot.runs??[run],board,run.id,intent.targetTaskId,ports.fingerprint,false,snapshot.manualScope)}catch{return null}})()})}:{}),runId: run.id, boardId: run.boardId, revision: run.revision, run: ports.fingerprint(run), tasks: descriptions.map(d => ({ id: d.task.id, kind:d.task.kind, signature: d.signature, outputFingerprint: d.outputFingerprint })), edges: ports.fingerprint(board.edges.map(e => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? null, targetHandle: e.targetHandle ?? null }))), nodes: ports.fingerprint(board.nodes.map(n => ({ id: n.id, signature: semanticSignature(n, board.edges) }))), assets: ports.fingerprint(assets.map(assetVersion)), files: ports.fingerprint(files), ...(route?.kind==='runtime-input-rebind'&&route.referenceMode==='comfy-mapped'?{references:ports.fingerprint({order:route.referenceOrder,binding:route.comfyBinding,mapped:route.mappedInput})}:{}), ...(route?.kind==='runtime-input-rebind'&&route.referenceMode==='ordered'?{references:ports.fingerprint(route.referenceOrder)}:route?.kind==='runtime-input-rebind'&&route.referenceMode==='first-last-frame'?{references:ports.fingerprint({order:route.referenceOrder,positions:[...new Set([...route.referenceOrder!,route.newNodeId])].map(nodeId=>({nodeId,position:nodes.get(nodeId)!.position}))})}:{}), ...(route?.kind==='runtime-input-rebind'&&route.referenceMode==='comfy-default-pair'?{references:ports.fingerprint({order:route.referenceOrder,positions:[...new Set([...route.referenceOrder!,route.newNodeId])].map(nodeId=>({nodeId,position:nodes.get(nodeId)!.position})),variantId:route.comfyBinding!.variantId,imageParamKeys:route.comfyBinding!.imageParamKeys})}:{}), ...(snapshot.project ? { director: ports.fingerprint({ ...snapshot.project, updatedAt: undefined }) } : {}) },
    guarantees: { dryRunOnly: true, canChangeTopology: false, canRewriteHistory: false, canSubmitModels: false }, fingerprint: '',
  };
  plan.fingerprint = ports.fingerprint({ ...plan, fingerprint: undefined }); abort(); return plan;
}
/** 供原runtime在持锁/真实文件重读后调用。重算完整计划而非信任UI传来的route/fingerprint；随后仍须原入口自己的授权/提交/取消守卫。 */
export function assertAgentIncrementalPlanCurrent(plan: AgentIncrementalPlan, snapshot: AgentIncrementalSnapshot, ports: AgentIncrementalPorts, signal?: AbortSignal): void {
  check(plan?.schemaVersion === 1 && plan.status === 'ready' && plan.route, '只有明确ready计划可交给原入口；unsupported/conflict不能绕过');
  const current = planAgentIncrementalChange(snapshot, plan.intent, ports, signal); check(same(plan, current), '计划后run/revision/任务/连线/资产/文件/导演版本或意图变化，请重新预览'); signal?.throwIfAborted();
}

export type AgentConsumerReplacementRequest={reason:string;consumers:Array<{runId:string;boardId:string;taskId:string;oldNodeId:string;newNodeId:string}>};
export type AgentConsumerReplacementPlan={schemaVersion:2;mappedInputVersion?:1;kind:'consumer-image-replacement';boardId:string;reason:string;consumers:AgentConsumerReplacementRequest['consumers'];status:'ready'|'unsupported'|'conflict';children:AgentIncrementalPlan[];newModelCalls:0;canIncreaseBudget:false;fingerprint:string};
/** 每个显式消费者仍走原单目标计划；这里只合并集合，不偷换共享图片本体或扩大未列DAG。 */
export function planAgentConsumerReplacement(children:AgentIncrementalPlan[],request:AgentConsumerReplacementRequest,fingerprint:(value:unknown)=>string):AgentConsumerReplacementPlan{
  check(plain(request)&&Array.isArray(request.consumers)&&request.consumers.length>=2&&request.consumers.length<=8,'显式消费者须为2至8项');text(request.reason);
  check(Object.keys(request).every(k=>['reason','consumers'].includes(k))&&children.length===request.consumers.length,'批量请求含未知字段或子计划不完整');
  const boardId=request.consumers[0].boardId,keys=new Set<string>(),targets=new Set<string>();
  request.consumers.forEach((consumer,index)=>{
    check(plain(consumer)&&Object.keys(consumer).every(k=>['runId','boardId','taskId','oldNodeId','newNodeId'].includes(k)),'消费者字段无效');Object.values(consumer).forEach(id);
    const key=consumer.runId+':'+consumer.taskId,child=children[index];check(!keys.has(key)&&consumer.boardId===boardId,'消费者重复或跨画布');keys.add(key);
    if(child.route?.kind==='runtime-input-rebind'&&child.route.referenceMode==='comfy-mapped'){const r=child.route;check(r.consumerKind===undefined&&!!r.mappedInput&&!!r.comfyBinding&&Array.isArray(r.referenceOrder)&&typeof child.frozen.references==='string'&&child.frozen.references===fingerprint({order:r.referenceOrder,binding:r.comfyBinding,mapped:r.mappedInput}),'集合mapped缺完整原私有消费凭证');}
    check(child.intent.kind==='asset-replacement'&&child.frozen.runId===consumer.runId&&child.frozen.boardId===boardId&&child.intent.targetTaskId===consumer.taskId&&child.intent.oldNodeId===consumer.oldNodeId&&child.intent.newNodeId===consumer.newNodeId&&child.intent.reason===request.reason,'子计划run/board/task/input归属不匹配');
    check(child.affectedTaskIds.length===1&&child.affectedTaskIds[0]===consumer.taskId&&(!child.route||child.route.kind==='runtime-input-rebind'&&!child.route.downstreamScope&&(child.route.consumerKind===undefined||['imageGen','videoGen'].includes(child.route.consumerKind))),'批量仍只接受原叶消费者，不借单目标中间scope扩大集合');
    if(child.route?.kind==='runtime-input-rebind'&&child.route.referenceMode==='first-last-frame'){check(child.route.consumerKind==='videoGen'&&child.route.policySignature.startsWith(AGENT_VIDEO_FRAME_PAIR_POLICY)&&Array.isArray(child.route.referenceOrder)&&child.route.referenceOrder.length===2&&new Set(child.route.referenceOrder).size===2&&typeof child.frozen.references==='string'&&!!child.frozen.references,'集合首尾帧缺少明确双帧策略或完整预览凭证');child.route.referenceOrder.forEach(id);}
    if(child.route?.kind==='runtime-input-rebind'&&child.route.referenceMode==='comfy-default-pair'){const r=child.route,b=r.comfyBinding;check(r.consumerKind===undefined&&r.policySignature.startsWith(AGENT_COMFY_ORDERED_INPUT_POLICY)&&Array.isArray(r.referenceOrder)&&r.referenceOrder.length===2&&new Set(r.referenceOrder).size===2&&plain(b)&&Object.keys(b).every(k=>['variantId','imageParamKeys'].includes(k))&&typeof b.variantId==='string'&&!!b.variantId&&b.variantId.length<=128&&Array.isArray(b.imageParamKeys)&&b.imageParamKeys.length===2&&new Set(b.imageParamKeys).size===2&&typeof child.frozen.references==='string'&&!!child.frozen.references,'集合Comfy双入口缺少原分支、入口职责/顺序或完整预览凭证');r.referenceOrder!.forEach(id);b!.imageParamKeys.forEach(k=>{text(k);check(k.length<=512,'集合Comfy图片入口key超过原上限');});}
    const target=child.frozen.tasks.find(t=>t.id===consumer.taskId);check(!child.route||child.route.kind==='runtime-input-rebind'&&(child.route.consumerKind?target?.kind===child.route.consumerKind:!target?.kind||target.kind==='comfy'),'消费者类别与冻结任务不符');check(target&&!targets.has(consumer.runId+':'+target.id),'消费者目标重复');targets.add(consumer.runId+':'+target.id);
  });
  for(const child of children){check(child.intent.kind==='asset-replacement','集合每项须为原明确图片输入映射');id(child.intent.oldAssetId);id(child.intent.newAssetId);check(!child.route||child.route.kind==='runtime-input-rebind'&&child.route.oldNodeId===child.intent.oldNodeId&&child.route.newNodeId===child.intent.newNodeId,'集合每项路由须与该消费者的原/新图片映射一致，不借主项替换其它来源');}
  const status=children.some(c=>c.status==='conflict')?'conflict':children.some(c=>c.status==='unsupported')?'unsupported':'ready';
  const plan:AgentConsumerReplacementPlan={schemaVersion:2,...(children.some(c=>c.route?.kind==='runtime-input-rebind'&&c.route.referenceMode==='comfy-mapped')?{mappedInputVersion:1 as const}:{}),kind:'consumer-image-replacement',boardId,reason:request.reason,consumers:structuredClone(request.consumers),status,children:structuredClone(children),newModelCalls:0,canIncreaseBudget:false,fingerprint:''};
  plan.fingerprint=fingerprint({...plan,fingerprint:undefined});return plan;
}
