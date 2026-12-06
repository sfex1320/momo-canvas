import {readAgentOutputSourceIdentity,compactAgentOutputShape,compactAgentOutputShapeSync} from './outputSourceIdentity';
import {agentManualVideoRequest,assertAgentManualVideoCurrent} from './manualVideoCompletion';
import type { AgentInputRebindRecord, AgentRuntimeTask } from '../types';
import { useBoard } from '../stores/boardStore';
import { useAssets } from '../stores/assetStore';
import { useDirector } from '../stores/directorStore';
import { useComfy } from '../stores/comfyStore';
import { useRunTasks } from '../runControl';
import { hasCanvasNodeFlight } from '../canvasTask/runnerPolicy';
import { assetUrl, fetchBytes, localAssetPath } from '../services/assetFiles';
import { collectUpstream, collectUpstreamParts } from '../runner';
import { getAgentRun, useAgentRuns } from './store';
import { agentFingerprint, safeAgentText, validateAgentImageTask } from './models';
import { agentTaskNode, agentTaskSignature, agentTaskOutputFingerprint, collectAgentInputAssetIds } from './bridge';
import { agentRequiredTextReferences, agentCallCount } from './content';
import { agentReworkPatch } from './rework';
import { assertAgentInputRebindReady, agentInputRebindRestoreSource } from './inputRebind';
import { assertAgentAssetReplacementReady, agentAssetReplacementRestoreSource } from './assetReplacement';
import type { AgentAssetReplacementRecord } from '../types';
import { agentDirectorOperationActive, agentDirectorShotSignature } from './directorBridge';
import { assertAgentIncrementalPlanCurrent, planAgentIncrementalChange, type AgentIncrementalIntent, type AgentIncrementalPlan, type AgentIncrementalPorts, type AgentIncrementalSnapshot } from './incrementalPlan';
import {planAgentConsumerReplacement,type AgentConsumerReplacementRequest,type AgentConsumerReplacementPlan} from './incrementalPlan';
import {agentManualOutputConsumerScope,agentOutputConsumerScope,agentCurrentOutputConsumerScope,agentOutputScopeForProof} from './outputConsumers';
import {agentOutputConsumerState} from './outputConsumerReceipts';
import {AGENT_VIDEO_FRAME_PAIR_POLICY,AGENT_VIDEO_FRAME_PAIR_TEXT_GROUP_POLICY,AGENT_COMFY_ORDERED_INPUT_POLICY} from './inputReferenceScope';

/** 只补显式双帧与原私有预览的绑定；旧ordered/组/Comfy仍走原复核。 */
function assertVideoFramePreview(plan:AgentIncrementalPlan,member:Pick<AgentInputRebindRecord,'policySignature'|'consumerKind'|'referenceScope'|'oldSource'|'newSource'|'groupInputs'>,snapshot?:AgentIncrementalSnapshot):void{
 const route=plan.route,scope=member.referenceScope,frame=route?.kind==='runtime-input-rebind'&&route.referenceMode==='first-last-frame';
 if(!frame){if(scope?.kind==='native-video-first-last')throw Error('首尾帧scope不能冒用旧单图或有序图片预览');return;}
 const frameTextGroup=member.policySignature.startsWith(AGENT_VIDEO_FRAME_PAIR_TEXT_GROUP_POLICY);
 if(route.consumerKind!=='videoGen'||member.consumerKind!=='videoGen'||(frameTextGroup?!member.groupInputs:!!member.groupInputs)||member.policySignature!==route.policySignature||(!frameTextGroup&&!member.policySignature.startsWith(AGENT_VIDEO_FRAME_PAIR_POLICY))||scope?.kind!=='native-video-first-last'||scope.before.length!==2||scope.after.length!==2||!Array.isArray(route.referenceOrder)||route.referenceOrder.length!==2||new Set(route.referenceOrder).size!==2||member.oldSource.nodeId!==route.oldNodeId||member.newSource.nodeId!==route.newNodeId||agentFingerprint(scope.before.map(s=>s.nodeId))!==agentFingerprint(route.referenceOrder)||agentFingerprint(scope.after.map(s=>s.nodeId))!==agentFingerprint(route.referenceOrder.map(id=>id===route.oldNodeId?route.newNodeId:id)))throw Error('首尾帧scope、原消费者或完整预览顺序不一致');
 const ids=[...new Set([...route.referenceOrder,route.newNodeId])];
 if(!Array.isArray(scope.positions)||scope.positions.length!==3||agentFingerprint(scope.positions.map(p=>p.nodeId))!==agentFingerprint(ids)||scope.positions.some(p=>!p.position||!Number.isFinite(p.position.x)||!Number.isFinite(p.position.y))||agentFingerprint({order:route.referenceOrder,positions:scope.positions})!==plan.frozen.references)throw Error('首尾帧原/新/KEEP完整位置与私有预览凭证不一致');
 if(snapshot){
  const ownership=(a:{id:string;kind:unknown;path:string;boardId?:string;nodeId?:string;director?:unknown;agentRun?:unknown;lineage?:unknown})=>({id:a.id,kind:a.kind,path:a.path,boardId:a.boardId,nodeId:a.nodeId,director:a.director,agentRun:a.agentRun,lineage:a.lineage});
  for(const source of [member.oldSource,member.newSource,...scope.before,...scope.after]){const assets=snapshot.assets.filter(a=>a.id===source.asset.id&&!a.deletedAt);if(assets.length!==1||agentFingerprint(ownership(assets[0]))!==agentFingerprint(ownership(source.asset)))throw Error('首尾帧原/新/KEEP完整资产归属与真实预览不一致');}
 }
}

/** 默认双图只绑定原buildImageEntries职责与真实runner来源顺序，不推定显式映射。 */
function assertComfyPairPreview(plan:AgentIncrementalPlan,member:Pick<AgentInputRebindRecord,'policySignature'|'consumerKind'|'referenceScope'|'oldSource'|'newSource'|'groupInputs'>,snapshot?:AgentIncrementalSnapshot):void{
 const mapped=plan.route?.kind==='runtime-input-rebind'&&plan.route.referenceMode==='comfy-mapped';
 if(mapped){
  const r=plan.route as Extract<AgentIncrementalPlan['route'],{kind:'runtime-input-rebind'}>,s=member.referenceScope;
  if(s?.kind!=='comfy-mapped'||member.consumerKind!==undefined||member.groupInputs||member.policySignature!==r.policySignature||!r.comfyBinding||member.oldSource.nodeId!==r.oldNodeId||member.newSource.nodeId!==r.newNodeId||agentFingerprint(r.comfyBinding)!==agentFingerprint({variantId:s.variantId,imageParamKeys:s.imageParamKeys})||agentFingerprint(s.before.map(p=>p.nodeId))!==agentFingerprint(r.referenceOrder)||agentFingerprint({beforeMap:s.beforeMap,afterMap:s.afterMap,beforeTaskMap:s.beforeTaskMap,afterTaskMap:s.afterTaskMap,beforeAssignments:s.beforeAssignments,afterAssignments:s.afterAssignments,positions:s.positions,selectedNodeIds:s.selectedNodeIds,sourceOrderAfter:s.after.map(p=>p.nodeId)})!==agentFingerprint(r.mappedInput)||agentFingerprint({order:r.referenceOrder,binding:r.comfyBinding,mapped:r.mappedInput})!==plan.frozen.references)throw Error('Comfy显式映射来源、每入口消费或完整node/task map与原预览不一致');
  if(snapshot){const ownership=(a:{id:string;kind:unknown;path:string;boardId?:string;nodeId?:string;director?:unknown;agentRun?:unknown;lineage?:unknown})=>({id:a.id,kind:a.kind,path:a.path,boardId:a.boardId,nodeId:a.nodeId,director:a.director,agentRun:a.agentRun,lineage:a.lineage});for(const proof of [member.oldSource,member.newSource,...s.before,...s.after]){const a=snapshot.assets.filter(a=>a.id===proof.asset.id&&!a.deletedAt);if(a.length!==1||agentFingerprint(ownership(a[0]))!==agentFingerprint(ownership(proof.asset)))throw Error('Comfy映射完整来源资产归属与原预览不一致');}}
  return;
 }
 if(member.referenceScope?.kind==='comfy-mapped')throw Error('Comfy新映射scope不能借旧预览采用');
 const route=plan.route,scope=member.referenceScope,pair=route?.kind==='runtime-input-rebind'&&route.referenceMode==='comfy-default-pair';
 if(!pair){if(scope?.kind==='comfy-default-pair')throw Error('Comfy默认双图scope不能冒用旧预览');return;}
 if(route.consumerKind!==undefined||member.consumerKind!==undefined||member.groupInputs||member.policySignature!==route.policySignature||!member.policySignature.startsWith(AGENT_COMFY_ORDERED_INPUT_POLICY)||scope?.kind!=='comfy-default-pair'||scope.before.length!==2||scope.after.length!==2||!Array.isArray(route.referenceOrder)||route.referenceOrder.length!==2||new Set(route.referenceOrder).size!==2||!route.comfyBinding||agentFingerprint(route.comfyBinding)!==agentFingerprint({variantId:scope.variantId,imageParamKeys:scope.imageParamKeys})||member.oldSource.nodeId!==route.oldNodeId||member.newSource.nodeId!==route.newNodeId||agentFingerprint(scope.before.map(s=>s.nodeId))!==agentFingerprint(route.referenceOrder)||agentFingerprint(scope.after.map(s=>s.nodeId))!==agentFingerprint(route.referenceOrder.map(id=>id===route.oldNodeId?route.newNodeId:id)))throw Error('Comfy默认双图入口、分支、原消费者或完整预览顺序不一致');
 const ids=[...new Set([...route.referenceOrder,route.newNodeId])];
 if(!Array.isArray(scope.positions)||scope.positions.length!==3||agentFingerprint(scope.positions.map(p=>p.nodeId))!==agentFingerprint(ids)||scope.positions.some(p=>!p.position||!Number.isFinite(p.position.x)||!Number.isFinite(p.position.y))||agentFingerprint({order:route.referenceOrder,positions:scope.positions,variantId:scope.variantId,imageParamKeys:scope.imageParamKeys})!==plan.frozen.references)throw Error('Comfy原/新/KEEP完整位置与入口职责的私有预览凭证不一致');
 if(snapshot){const ownership=(a:{id:string;kind:unknown;path:string;boardId?:string;nodeId?:string;director?:unknown;agentRun?:unknown;lineage?:unknown})=>({id:a.id,kind:a.kind,path:a.path,boardId:a.boardId,nodeId:a.nodeId,director:a.director,agentRun:a.agentRun,lineage:a.lineage});for(const source of [member.oldSource,member.newSource,...scope.before,...scope.after]){const assets=snapshot.assets.filter(a=>a.id===source.asset.id&&!a.deletedAt);if(assets.length!==1||agentFingerprint(ownership(assets[0]))!==agentFingerprint(ownership(source.asset)))throw Error('Comfy原/新/KEEP完整资产归属与真实预览不一致');}}
}

/** 仅读同板生产输出的显式消费者范围；尚不是可提交的跨run采用事务。 */
export function inspectAgentOutputConsumerScope(id:string,taskId:string,consumers:import('../types').AgentOutputConsumerSelection[]):import('../types').AgentOutputConsumerScope{
  getAgentRun(id);const b=useBoard.getState();if(!b.activeId)throw Error('没有当前画布');
  return agentOutputConsumerScope(useAgentRuns.getState().runs,{activeId:b.activeId,nodes:b.nodes,edges:b.edges},id,taskId,consumers,agentFingerprint);
}

/** 只读查看原返工入口影响；不加载/写库、不建立意图、不更改授权，也不调用任何生成。 */
const MAX_FILES = 128, MAX_FILE = 128 * 1024 * 1024, MAX_TOTAL = 256 * 1024 * 1024;
const ports: AgentIncrementalPorts = {
  fingerprint: agentFingerprint, callCount: agentCallCount, sourceUrl: a => assetUrl(a.path),
  validateImageOutput: (task, hasImageInput) => validateAgentImageTask(task, hasImageInput || collectUpstream(task.nodeId).images.length > 0),
  describeTask: (run, task) => ({ signature: agentTaskSignature(run, task), outputFingerprint: agentTaskOutputFingerprint(run, task), inputAssetIds: collectAgentInputAssetIds(run, task), requiredAssetIds: run.contentPolicy && task.textContract ? agentRequiredTextReferences(run.contentPolicy, task.textContract) : [] }),
  previewRework: (run, task, instruction) => {
    const node = agentTaskNode(run, task), template = task.kind === 'comfy' ? useComfy.getState().templates.find(t => t.id === node.data.templateId) : undefined;
    const upstream = collectUpstream(node.id), parts = collectUpstreamParts(node.id).filter(p => p.kind === 'text').map(p => ({ nodeId: p.nodeId, from: p.from, text: p.value }));
    return agentReworkPatch(task.kind, node.data as Record<string, unknown>, safeAgentText(instruction, 2400), template, { texts: upstream.texts, parts });
  },
  shotSignature: agentDirectorShotSignature,
};
function capture(id: string, prepared?: AgentInputRebindRecord | AgentAssetReplacementRecord): AgentIncrementalSnapshot {
  const run = getAgentRun(id), board = useBoard.getState(), assets = useAssets.getState();
  if (!useAgentRuns.getState().loaded || !board.loaded || !assets.loaded || board.activeId !== run.boardId || !board.boards[run.boardId]) throw Error('请在已加载的原画布和图库查看影响');
  for (const other of useAgentRuns.getState().runs.filter(r => r.boardId === run.boardId)) {
    if (!(prepared && other.id === prepared.runId && other.inputRebind?.id === prepared.id && other.inputRebind.phase === 'prepared')) assertAgentInputRebindReady(other);
    const sharedPeer=prepared&&'sharedOutput'in prepared&&prepared.sharedOutput?.beforePeers.find(p=>p.id===other.id);
    const preparedPeer=sharedPeer&&getAgentRun(prepared.runId).assetReplacement?.id===prepared.id&&getAgentRun(prepared.runId).assetReplacement?.phase==='prepared'&&agentFingerprint(other)===agentFingerprint(agentOutputConsumerState(sharedPeer,prepared as AgentAssetReplacementRecord));
    if (!(prepared && other.id === prepared.runId && (other.assetReplacement?.id === prepared.id && other.assetReplacement.phase === 'prepared'))&&!preparedPeer) assertAgentAssetReplacementReady(other);
    if (agentDirectorOperationActive(other.id) || ['running', 'planning'].includes(other.status) || other.applying || other.activeSince) throw Error('画布仍在执行或更新，请停止后查看影响');
  }
  const inFlightNodeIds = board.nodes.filter(n => n.data.status === 'running' || useRunTasks.getState().tasks[n.id] || hasCanvasNodeFlight(run.boardId, n.id)).map(n => n.id);
  const project = run.directorBinding ? useDirector.getState().getById(run.directorBinding.projectId) : undefined;
  if (run.directorBinding && (!useDirector.getState().loaded || !project)) throw Error('请先载入原导演项目后查看影响');
  return structuredClone({ run,runs:useAgentRuns.getState().runs, board: { activeId: board.activeId, nodes: board.nodes, edges: board.edges }, assets: assets.items, files: [], inFlightNodeIds, ...(project ? { project } : {}) });
}
const withoutFiles = ({ files: _files, outputSource:_outputSource, ...rest }: AgentIncrementalPlan['frozen']) => rest;
const sameVersion = (a: AgentIncrementalPlan, b: AgentIncrementalPlan) => agentFingerprint(withoutFiles(a.frozen)) === agentFingerprint(withoutFiles(b.frozen));
let assetPolicy: AgentIncrementalPorts['rebindPolicy'];
let assetOrder: AgentIncrementalPorts['rebindImageSourceOrder'];
async function replacementPorts(): Promise<AgentIncrementalPorts> {
  const runtime = await import('./runtime'); assetPolicy = runtime.agentTaskInputRebindPolicy; assetOrder = runtime.agentTaskInputImageSourceOrder;
  return { ...ports, rebindPolicy: assetPolicy, rebindImageSourceOrder: assetOrder };
}
/** 仅让界面清除已知过期展示；不重读文件，不作为执行/导出授权。 */
export function agentTaskReworkImpactCurrent(plan: AgentIncrementalPlan): boolean {
  try { return sameVersion(plan, planAgentIncrementalChange(capture(plan.frozen.runId), plan.intent, ports)); } catch { return false; }
}
/** 同步只清已知失效显示；文件同路径改写仍由预览和锁内真实重读拦截。 */
export function agentAssetReplacementImpactCurrent(plan: AgentIncrementalPlan): boolean {
  try { return plan.intent.kind === 'asset-replacement' && !!assetPolicy && sameVersion(plan, planAgentIncrementalChange(capture(plan.frozen.runId), plan.intent, { ...ports, rebindPolicy: assetPolicy, rebindImageSourceOrder: assetOrder })); } catch { return false; }
}
/** 空要求沿用原参数重做；旧返工对象/预算规则保持。 */
export async function previewAgentTaskReworkImpact(id: string, taskId: AgentRuntimeTask['id'], instruction = '', signal: AbortSignal = new AbortController().signal): Promise<AgentIncrementalPlan> {
  return previewImpact(id, { kind: 'task-rework', taskId, instruction: instruction.trim() }, signal, ports);
}
export async function previewAgentAssetReplacementImpact(id: string, request: { taskId: string; oldNodeId: string; newNodeId: string; reason: string }, signal: AbortSignal = new AbortController().signal,proposalTaskIds?:string[]): Promise<AgentIncrementalPlan> {
  signal.throwIfAborted(); const currentPorts = await replacementPorts(); signal.throwIfAborted();
  const runtime=await import('./runtime');await runtime.verifyAgentInputRebindProposal(id,request.taskId,signal,proposalTaskIds);signal.throwIfAborted();
  const snapshot = capture(id), resolve = (nodeId: string) => {
    const node = snapshot.board.nodes.find(n => n.id === nodeId), matches = snapshot.assets.filter(a => !a.deletedAt && a.kind === 'image' && [a.path, assetUrl(a.path)].includes(String(node?.data.src ?? '')));
    if (node?.type !== 'image' || matches.length !== 1 || !localAssetPath(matches[0].path)) throw Error('原/新来源须对应唯一未删本地图库图片');
    return matches[0].id;
  };
  const reason = request.reason.trim(); if (!reason || reason.length > 1200) throw Error('图片输入更新原因须为1至1200字符');
  return previewImpact(id, { kind: 'asset-replacement',...(proposalTaskIds?{mappedBatch:true as const}:{}), oldAssetId: resolve(request.oldNodeId), newAssetId: resolve(request.newNodeId), targetTaskId: request.taskId, oldNodeId: request.oldNodeId, newNodeId: request.newNodeId, reason }, signal, currentPorts);
}
export type AgentInputRestorePreview = { schemaVersion: 1; kind: 'input-restore'; sourceId: string; sourceFingerprint: string; plan: AgentIncrementalPlan };
function restoreSource(preview: AgentInputRestorePreview, prepared?: AgentInputRebindRecord) {
  const p=preview.plan,run=getAgentRun(p.frozen.runId),record=prepared?run.inputRebind?.previous:run.inputRebind;
  if(preview.schemaVersion!==1||preview.kind!=='input-restore'||p.intent.kind!=='asset-replacement'||p.route?.kind!=='runtime-input-rebind')throw Error('不是明确的旧输入恢复预览');
  const source=agentInputRebindRestoreSource({...run,inputRebind:record},p.route.taskId);
  if(source.id!==preview.sourceId||agentFingerprint(source)!==preview.sourceFingerprint||p.route.oldNodeId!==source.newSource.nodeId||p.route.newNodeId!==source.oldSource.nodeId||p.intent.oldAssetId!==source.newSource.asset.id||p.intent.newAssetId!==source.oldSource.asset.id)throw Error('前一已提交事务/真实来源或恢复方向已变化');
  return source;
}
/** 只读反向提案；仍用原替换计划，不回写旧事务、不恢复旧输出、不生成。 */
export async function previewAgentInputRestoreImpact(id:string,taskId:string,signal:AbortSignal=new AbortController().signal):Promise<AgentInputRestorePreview>{
  const snapshot=capture(id),source=agentInputRebindRestoreSource(snapshot.run,taskId),frozen=agentFingerprint(snapshot.run);
  const guard=()=>{signal.throwIfAborted();if(agentFingerprint(capture(id).run)!==frozen)throw Error('恢复预览期间原账本/父历史变化');};
  const runtime=await import('./runtime');guard();await runtime.verifyAgentTaskInputBinding(id,signal);guard();
  const plan=await previewAgentAssetReplacementImpact(id,{taskId,oldNodeId:source.newSource.nodeId,newNodeId:source.oldSource.nodeId,reason:`明确恢复事务 ${source.id} 之前的图片输入；以新事务保留全部历史，不生成`},signal);guard();
  await runtime.verifyAgentTaskInputBinding(id,signal);guard();
  const preview:AgentInputRestorePreview={schemaVersion:1,kind:'input-restore',sourceId:source.id,sourceFingerprint:agentFingerprint(source),plan};restoreSource(preview);return preview;
}
export function agentInputRestoreImpactCurrent(preview:AgentInputRestorePreview):boolean{try{restoreSource(preview);return agentAssetReplacementImpactCurrent(preview.plan);}catch{return false;}}
/** 与原beforePrepare共用锁内完整文件/计划CAS；prepared只投影自己已核定的控制变更。 */
export async function assertAgentInputRestorePlanCurrent(preview:AgentInputRestorePreview,record:AgentInputRebindRecord,signal:AbortSignal):Promise<(phase?:'prepared')=>void>{
  restoreSource(preview);if(record.reversesId!==preview.sourceId)throw Error('新事务没有绑定明确恢复的父记录');
  const confirm=await assertAgentAssetReplacementPlanCurrent(preview.plan,record,signal);restoreSource(preview);
  return phase=>{signal.throwIfAborted();restoreSource(preview,phase==='prepared'?record:undefined);confirm(phase);};
}
/** 只能由原rebind锁内、首次prepared前调用；不建立另一套意图或自行写图。 */
export async function assertAgentAssetReplacementPlanCurrent(plan: AgentIncrementalPlan, record: AgentInputRebindRecord, signal: AbortSignal): Promise<(phase?: 'prepared') => void> {
  if (plan?.status !== 'ready' || plan.intent?.kind !== 'asset-replacement' || plan.route?.kind !== 'runtime-input-rebind') throw Error('只有明确ready的原图片输入替换预览可采用');
  assertVideoFramePreview(plan,record);assertComfyPairPreview(plan,record);
  const currentPorts = await replacementPorts(); let proof: AgentIncrementalSnapshot | undefined;
  await previewImpact(plan.frozen.runId, plan.intent, signal, currentPorts, plan, record, snapshot => { proof = structuredClone(snapshot); });
  if (!proof) throw Error('缺少本次实际文件复核证据');
  // 首次prepared前与替边前复用同一原凭证；仅剔除已核实的本事务首阶段控制字段。
  return phase => {
    assertVideoFramePreview(plan,record);assertComfyPairPreview(plan,record);
    signal.throwIfAborted(); const current = capture(plan.frozen.runId, phase === 'prepared' ? record : undefined); current.files = proof!.files;current.outputSource=proof!.outputSource;if(plan.manualMedia)current.manualMedia=plan.manualMedia;if(plan.manualVideo)current.manualVideo=plan.manualVideo;assertVideoFramePreview(plan,record,current);assertComfyPairPreview(plan,record,current);
    if (phase === 'prepared') {
      const r = current.run;
      const ordered = (v: unknown): unknown => Array.isArray(v) ? v.map(ordered) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, ordered(x)])) : v;
      if (r.status !== 'paused' || r.authorization !== undefined || r.inputRebind?.id !== record.id || r.inputRebind.phase !== 'prepared' || r.revision !== proof!.run.revision || JSON.stringify(ordered(r.inputRebind)) !== JSON.stringify(ordered(record))) throw Error('首次prepared控制状态或原来源记录已变化');
      current.run = { ...r, status: proof!.run.status, authorization: proof!.run.authorization, inputRebind: proof!.run.inputRebind, updatedAt: proof!.run.updatedAt };
    }
    assertAgentIncrementalPlanCurrent(plan, current, currentPorts, signal);
  };
}
async function previewImpact(id: string, intent: AgentIncrementalIntent, signal: AbortSignal, currentPorts: AgentIncrementalPorts, expected?: AgentIncrementalPlan, record?: AgentInputRebindRecord | AgentAssetReplacementRecord, onValidated?: (snapshot: AgentIncrementalSnapshot) => void,project:(snapshot:AgentIncrementalSnapshot)=>AgentIncrementalSnapshot=s=>s): Promise<AgentIncrementalPlan> {
  signal.throwIfAborted();
  const currentSnapshot=()=>project(capture(id,record));
  const initial = currentSnapshot(), baseline = planAgentIncrementalChange(initial, intent, currentPorts, signal);
  const guard = () => { signal.throwIfAborted(); const current = planAgentIncrementalChange(currentSnapshot(), intent, currentPorts, signal); if (!sameVersion(baseline, current)) throw Error('查看期间任务或素材已变化，请重新查看影响'); };
  const required = [...new Set(baseline.conflicts.filter(c => c.code === 'missing-file-evidence' && c.targetId).map(c => c.targetId!))], files: AgentIncrementalSnapshot['files'] = [];
  let total = 0;
  for (const assetId of required.slice(0, MAX_FILES)) {
    guard(); const asset = initial.assets.find(a => a.id === assetId);
    if (!asset || asset.deletedAt || !localAssetPath(asset.path) || asset.size > MAX_FILE || total + Math.max(0, asset.size || 0) > MAX_TOTAL) continue;
    try {
      const { bytes } = await fetchBytes(asset.path); guard();
      if (!bytes.length || bytes.length > MAX_FILE || total + bytes.length > MAX_TOTAL) continue;
      const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer); guard();
      files.push({ assetId, path: asset.path, byteLength: bytes.length, sha256: Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('') }); total += bytes.length;
    } catch { guard(); /* 未读到的文件留作明确待核对，不凭旧contentHash放行。 */ }
  }
  // 同路径文件也可能在读取期间改写；最终返回前复读已有证据，结果只保留此次事实。
  for (const file of files) {
    const { bytes } = await fetchBytes(file.path); guard();
    const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer); guard();
    const sha = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
    if (bytes.length !== file.byteLength || sha !== file.sha256) throw Error('素材读取期间发生变化，请重新查看影响');
  }
  let outputSource:AgentIncrementalSnapshot['outputSource'];
  if(intent.kind==='output-replacement'&&baseline.conflicts.some(c=>c.code==='output-not-current')){
    const task=initial.run.tasks.find(t=>t.id===intent.targetTaskId)!,node=initial.board.nodes.find(n=>n.id===task.nodeId)!,asset=initial.assets.find(a=>a.id===intent.oldAssetId)!,file=files.find(f=>f.assetId===asset.id);
    if(file&&['image','video'].includes(asset.kind))outputSource=await readAgentOutputSourceIdentity({run:initial.run,task,node,asset:{id:asset.id,kind:asset.kind as 'image'|'video',path:asset.path,sha256:file.sha256,boardId:asset.boardId,nodeId:asset.nodeId,agentRun:asset.agentRun,director:asset.director,lineage:asset.lineage},sourceUrl:assetUrl,assertCurrent:guard,signal});guard();
  }
  if(outputSource){await compactAgentOutputShape(outputSource.sourceExact);guard();}
  guard(); const final = currentSnapshot(); final.files = files;if(outputSource)final.outputSource=outputSource;
  const result = planAgentIncrementalChange(final, intent, currentPorts, signal);
  if (!sameVersion(baseline, result)) throw Error('查看期间任务或素材已变化，请重新查看影响');
  if (expected) assertAgentIncrementalPlanCurrent(expected, final, currentPorts, signal);
  if (record && intent.kind === 'output-replacement' && 'oldAsset' in record) {
    if (record.runId !== id || record.boardId !== final.run.boardId || record.baseRevision !== final.run.revision || record.taskId !== intent.targetTaskId || record.operation!==intent.operation||record.reason !== intent.reason || result.route?.kind !== 'runtime-output-replacement' || record.slot.field !== result.route.slot.field || (record.slot.field === 'videoResults' && result.route.slot.field === 'videoResults' && record.slot.index !== result.route.slot.index)) throw Error('输出替换事务与预览归属/槽位不一致');
    if(intent.operation==='complete-manual'&&agentFingerprint(record.newAsset)!==agentFingerprint(result.manualMedia))throw Error('人工完成媒体解码与预览证明不一致');
    for (const [proof, assetId] of [[record.oldAsset, intent.oldAssetId], [record.newAsset, intent.newAssetId]] as const) {
      const file = final.files.find(f => f.assetId === assetId);
      if (proof.id !== assetId || proof.path !== file?.path || proof.sha256 !== file?.sha256) throw Error('原/新资产实际SHA与预览/事务证据不一致');
    }
  }
  if (record && intent.kind === 'asset-replacement' && 'oldSource' in record) {
    assertVideoFramePreview(result,record,final);assertComfyPairPreview(result,record,final);
    if (record.runId !== id || record.boardId !== final.run.boardId || record.baseRevision !== final.run.revision || record.taskId !== intent.targetTaskId || record.reason !== intent.reason || result.route?.kind !== 'runtime-input-rebind' || record.policySignature !== result.route.policySignature || record.consumerKind !== result.route.consumerKind || !!record.referenceScope !== (result.route.referenceMode==='ordered'||result.route.referenceMode==='first-last-frame'||result.route.referenceMode==='comfy-default-pair'||result.route.referenceMode==='comfy-mapped')) throw Error('输入事务与替换预览归属/模板不一致');
    if(record.referenceScope&&agentFingerprint(record.referenceScope.before.map(s=>s.nodeId))!==agentFingerprint(result.route.referenceOrder))throw Error('有序参考图号与原预览不一致');
    for(const source of record.referenceScope?.before??[]){const file=final.files.find(f=>f.assetId===source.asset.id);if(!file||file.path!==source.asset.path||file.sha256!==source.asset.sha256)throw Error('未替换参考的实际SHA与原预览不一致');}
    for (const [source, nodeId, assetId] of [[record.oldSource, intent.oldNodeId, intent.oldAssetId], [record.newSource, intent.newNodeId, intent.newAssetId]] as const) {
      const file = final.files.find(f => f.assetId === assetId);
      if (source.nodeId !== nodeId || source.asset.id !== assetId || source.asset.path !== file?.path || source.asset.sha256 !== file?.sha256) throw Error('原/新来源实际SHA与预览/事务证据不一致');
    }
  }
  signal.throwIfAborted(); onValidated?.(final); return result;
}

/** 显式有界集合；各子计划真读文件后再逐一核现场，任何一项变更都不返回ready。 */
export async function previewAgentConsumerAssetReplacement(request:AgentConsumerReplacementRequest,signal:AbortSignal=new AbortController().signal):Promise<AgentConsumerReplacementPlan>{
  request=structuredClone(request);
  if(!Array.isArray(request?.consumers)||request.consumers.length<2||request.consumers.length>8)throw Error('显式消费者须为2至8项');
  const children:AgentIncrementalPlan[]=[];
  for(const consumer of request.consumers){
    signal.throwIfAborted();if(getAgentRun(consumer.runId).boardId!==consumer.boardId)throw Error('消费者不属于声明原画布');
    children.push(await previewAgentAssetReplacementImpact(consumer.runId,{taskId:consumer.taskId,oldNodeId:consumer.oldNodeId,newNodeId:consumer.newNodeId,reason:request.reason},signal,request.consumers.filter(c=>c.runId===consumer.runId).map(c=>c.taskId))); signal.throwIfAborted();
  }
  const currentPorts=await replacementPorts();signal.throwIfAborted();
  for(const child of children){const snapshot=capture(child.frozen.runId);snapshot.files=[];const fresh=planAgentIncrementalChange(snapshot,child.intent,currentPorts,signal);if(!sameVersion(child,fresh))throw Error('集合预览期间原run/消费者/素材或导演现场已变化');}
  return planAgentConsumerReplacement(children,request,agentFingerprint);
}
export async function assertAgentConsumerReplacementPlanCurrent(plan:AgentConsumerReplacementPlan,signal:AbortSignal,members?:import('../types').AgentInputRebindBatchMember[]):Promise<void>{
 if(plan.status!=='ready'||members&&members.length!==plan.children.length)throw Error('集合预览或成员数量无效');
 const currentPorts=await replacementPorts(),children:AgentIncrementalPlan[]=[];
 for(const child of plan.children){
  let proof:AgentIncrementalSnapshot|undefined;const fresh=await previewImpact(child.frozen.runId,child.intent,signal,currentPorts,child,undefined,snapshot=>{proof=snapshot});if(!proof)throw Error('缺集合本次真实文件证据');children.push(fresh);
  if(members){const m=members.find(m=>m.runId===child.frozen.runId&&child.route?.kind==='runtime-input-rebind'&&child.route.taskId===m.taskId);if(!m||child.route?.kind!=='runtime-input-rebind'||m.policySignature!==child.route.policySignature||!!m.referenceScope!==(child.route.referenceMode==='ordered'||child.route.referenceMode==='first-last-frame'||child.route.referenceMode==='comfy-default-pair'||child.route.referenceMode==='comfy-mapped'))throw Error('集合成员策略与原预览不一致');assertVideoFramePreview(child,m,proof);assertComfyPairPreview(child,m,proof);if(m.referenceScope&&agentFingerprint(m.referenceScope.before.map(s=>s.nodeId))!==agentFingerprint(child.route.referenceOrder))throw Error('集合参考图号与原预览不一致');
   for(const source of [m.oldSource,m.newSource,...(m.referenceScope?.before??[])]){const f=proof.files.find(f=>f.assetId===source.asset.id);if(!f||f.path!==source.asset.path||f.sha256!==source.asset.sha256)throw Error('集合全部参考的真实SHA与原预览不一致');}
  }
 }
 for(const child of children){const snapshot=capture(child.frozen.runId);snapshot.files=[];const fresh=planAgentIncrementalChange(snapshot,child.intent,currentPorts,signal);if(!sameVersion(child,fresh))throw Error('集合核对期间原消费者或参考顺序变化');}
 const current=planAgentConsumerReplacement(children,{reason:plan.reason,consumers:plan.consumers},agentFingerprint);signal.throwIfAborted();if(agentFingerprint(current)!==agentFingerprint(plan))throw Error('批量计划/真实文件/消费者集合已变化，请重新预览');
}

/** 仅读预览：人工采用同kind图库资产替换本run生产任务的当前有效输出。不修改账本、不生成。 */
export async function previewAgentOutputReplacementImpact(id: string, request: { taskId: string; oldAssetId: string; newAssetId: string; reason: string;operation?:'complete-manual' }, signal: AbortSignal = new AbortController().signal): Promise<AgentIncrementalPlan> {
  signal.throwIfAborted(); const snapshot = capture(id);
  const old = snapshot.assets.find(a => a.id === request.oldAssetId), next = snapshot.assets.find(a => a.id === request.newAssetId);
  if (!old || !next || old.deletedAt || next.deletedAt || !localAssetPath(old.path) || !localAssetPath(next.path)) throw Error('原/新资产须为未删除的本地图库资产');
  const reason = request.reason.trim(); if (!reason || reason.length > 1200) throw Error('替换原因须为1至1200字符');
  if(request.operation!==undefined&&request.operation!=='complete-manual')throw Error('未知人工完成操作');
  if(request.operation==='complete-manual')await (await import('./runtime')).verifyAgentTaskInputBinding(id,signal,request.taskId);
  const before=agentFingerprint(snapshot),guard=()=>{signal.throwIfAborted();if(agentFingerprint(capture(id))!==before)throw Error('完整视频预览期间原任务/版本/画布变化')};guard();
  const media=request.operation==='complete-manual'?await (await import('./assetReplacementHost')).readAgentReplacementMedia(request.newAssetId):undefined;guard();
  const video=media?.kind==='video'?await (await import('./assetReplacementHost')).readAgentManualReplacementVideo(request.newAssetId,agentManualVideoRequest(snapshot.board.nodes.find(n=>n.id===snapshot.run.tasks.find(t=>t.id===request.taskId)?.nodeId)!.data as Record<string,unknown>),guard,signal,{runId:id,taskId:request.taskId}):undefined;guard();
  return previewImpact(id, { kind: 'output-replacement', oldAssetId: request.oldAssetId, newAssetId: request.newAssetId, targetTaskId: request.taskId, reason,...(request.operation?{operation:request.operation}:{}) }, signal, ports,undefined,undefined,undefined,s=>({...s,...(media?{manualMedia:media}:{}),...(video?{manualVideo:video}:{})}));
}
export type AgentSharedOutputPreview={schemaVersion:1;kind:'shared-output';scope:import('../types').AgentOutputConsumerScope;plan:AgentIncrementalPlan};
function sharedOutputProjection(scope:import('../types').AgentOutputConsumerScope,record?:AgentAssetReplacementRecord,manualMedia?:import('../types').AgentAssetReplacementMedia,manualVideo?:import('../types').AgentManualVideoCompletionProof){return(snapshot:AgentIncrementalSnapshot):AgentIncrementalSnapshot=>{
 const shared=record?.sharedOutput;if(record&&(!shared||agentFingerprint(shared.scope)!==agentFingerprint(scope)))throw Error('原输出集合与预览范围不符');
 const prepared=!!record&&snapshot.run.assetReplacement?.id===record.id;
 if(prepared){if(snapshot.run.assetReplacement?.phase!=='prepared'||snapshot.run.status!=='paused'||agentFingerprint(snapshot.run.assetReplacement)!==agentFingerprint(record))throw Error('输出集合prepared已变化');snapshot={...snapshot,run:{...shared!.ownerBefore,...(record.previous?{assetReplacement:record.previous}:{})}};}
 const runs=useAgentRuns.getState().runs.map(r=>{if(r.id===snapshot.run.id)return snapshot.run;const before=shared?.beforePeers.find(p=>p.id===r.id);if(!before)return r;if(agentFingerprint(r)!==agentFingerprint(prepared?agentOutputConsumerState(before,record!):before))throw Error('原输出集合参与者账本变化');return before;});
 const actual=agentOutputScopeForProof(runs,snapshot.board,scope,agentFingerprint);if(agentFingerprint(actual)!==agentFingerprint(scope))throw Error('原输出集合消费者/端口/DAG或版本变化');
 if(scope.manualOutput){const media=record?.manualCompletion?.media??manualMedia,video=manualVideo??record?.manualCompletion?.video;if(record&&manualVideo){if(!record.manualCompletion?.video)throw Error('共享人工视频缺本次事务技术证明');assertAgentManualVideoCurrent(manualVideo,record.manualCompletion.video,record.newAsset);}if(!media)throw Error('共享人工完成缺真实解码媒体证明');return{...snapshot,runs,manualScope:scope,manualMedia:media,...(video?{manualVideo:video}:{})};}
 // 原计划仅计算本run；其外部物理边已由上方完整集合逐项证明，原图仍只读保留。
 const own=new Set(snapshot.run.tasks.map(t=>t.nodeId)),externalGroupEdges=new Set(scope.groupOutputs?.bindings.filter(b=>b.runId!==snapshot.run.id).flatMap(b=>snapshot.board.edges.filter(e=>e.source===b.groupId&&runs.find(r=>r.id===b.runId)?.tasks.some(t=>t.id===b.taskId&&t.nodeId===e.target)).map(e=>e.id))??[]);return{...snapshot,board:{...snapshot.board,edges:snapshot.board.edges.filter(e=>(!own.has(e.source)||own.has(e.target))&&!externalGroupEdges.has(e.id))}};
};}
export async function previewAgentSharedOutputReplacement(id:string,request:{taskId:string;oldAssetId:string;newAssetId:string;reason:string;operation?:'adopt-current'|'complete-manual';consumers:import('../types').AgentOutputConsumerSelection[]},signal:AbortSignal=new AbortController().signal):Promise<AgentSharedOutputPreview>{
 signal.throwIfAborted();const snapshot=capture(id),before=agentFingerprint(snapshot),guard=()=>{signal.throwIfAborted();if(agentFingerprint(capture(id))!==before)throw Error('共享人工预览期间原任务/版本/完整画布变化')};guard();const b=useBoard.getState(),scope=request.operation==='complete-manual'?agentManualOutputConsumerScope(useAgentRuns.getState().runs,{activeId:b.activeId,nodes:b.nodes,edges:b.edges},id,request.taskId,request.consumers,agentFingerprint):request.operation==='adopt-current'?agentCurrentOutputConsumerScope(useAgentRuns.getState().runs,{activeId:b.activeId,nodes:b.nodes,edges:b.edges},id,request.taskId,request.oldAssetId,request.consumers,agentFingerprint):inspectAgentOutputConsumerScope(id,request.taskId,request.consumers);if(!scope.participants.some(p=>p.runId!==id))throw Error('没有外部任务消费者，请使用原产物替换入口');
 const reason=request.reason.trim();if(!reason||reason.length>1200)throw Error('采用原因须为1至1200字符');
 if(request.operation!==undefined&&!['adopt-current','complete-manual'].includes(request.operation))throw Error('未知共享输出操作');if(request.operation==='complete-manual')await(await import('./runtime')).verifyAgentTaskInputBinding(id,signal,request.taskId);guard();const media=request.operation==='complete-manual'?await(await import('./assetReplacementHost')).readAgentReplacementMedia(request.newAssetId):undefined;guard();
 const video=media?.kind==='video'?await(await import('./assetReplacementHost')).readAgentManualReplacementVideo(request.newAssetId,agentManualVideoRequest(snapshot.board.nodes.find(n=>n.id===snapshot.run.tasks.find(t=>t.id===request.taskId)?.nodeId)!.data as Record<string,unknown>),guard,signal,{runId:id,taskId:request.taskId}):undefined;guard();
 const plan=await previewImpact(id,{kind:'output-replacement',targetTaskId:request.taskId,oldAssetId:request.oldAssetId,newAssetId:request.newAssetId,reason,...(request.operation?{operation:request.operation}:{})},signal,ports,undefined,undefined,undefined,sharedOutputProjection(scope,undefined,media,video));return{schemaVersion:1,kind:'shared-output',scope,plan};
}
export async function assertAgentSharedOutputPreviewCurrent(preview:AgentSharedOutputPreview,record:AgentAssetReplacementRecord,signal:AbortSignal):Promise<(phase?:'prepared')=>void>{
 if(preview.schemaVersion!==1||preview.kind!=='shared-output'||preview.plan.status!=='ready'||preview.plan.intent.kind!=='output-replacement'||preview.plan.route?.kind!=='runtime-output-replacement')throw Error('只有明确ready的跨任务输出预览可采用');let proof:AgentIncrementalSnapshot|undefined;const project=sharedOutputProjection(preview.scope,record,undefined,preview.plan.manualVideo);
 await previewImpact(record.runId,preview.plan.intent,signal,ports,preview.plan,record,snapshot=>{proof=snapshot},project);if(!proof)throw Error('缺本次原/新媒体文件证据');
 return phase=>{signal.throwIfAborted();const snapshot=project(capture(record.runId,phase==='prepared'?record:undefined));snapshot.files=proof!.files;snapshot.outputSource=proof!.outputSource;assertAgentIncrementalPlanCurrent(preview.plan,snapshot,ports,signal);};
}
/** 同步只清已知失效显示；文件同路径改写仍由预览和锁内真实重读拦截。 */
export function agentOutputReplacementImpactCurrent(plan: AgentIncrementalPlan): boolean {
  try {
    const intent=plan.intent;if(intent.kind!=='output-replacement')return false;
    const current={...capture(plan.frozen.runId),...(plan.manualMedia?{manualMedia:plan.manualMedia}:{}),...(plan.manualVideo?{manualVideo:plan.manualVideo}:{})};
    if(plan.frozen.outputSource){
      const evidence=plan.outputEvidence,p=evidence?.source,task=current.run.tasks.find(t=>t.id===intent.targetTaskId),node=current.board.nodes.find(n=>n.id===task?.nodeId);
      if(!evidence||!p||agentFingerprint(p)!==plan.frozen.outputSource||agentFingerprint(evidence.files)!==plan.frozen.files||p.slot.field!=='results'||!node||!Array.isArray(node.data.results))return false;
      const sourceExact=node.data.results[p.sourceIndex!];
      if(typeof sourceExact!=='string'||compactAgentOutputShapeSync(sourceExact)!==`momo-output-source:v1:${p.source.literalSHA256}:${p.source.literalLength}`)return false;
      current.files=structuredClone(evidence.files);current.outputSource={...structuredClone(p),sourceExact};
      assertAgentIncrementalPlanCurrent(plan,current,ports);return true;
    }
    return sameVersion(plan,planAgentIncrementalChange(current,plan.intent,ports));
  } catch { return false; }
}
export type AgentOutputRestorePreview = { schemaVersion: 1; kind: 'output-restore'; sourceId: string; sourceFingerprint: string; plan: AgentIncrementalPlan; scope?:import('../types').AgentOutputConsumerScope };
function restoreOutputSource(preview: AgentOutputRestorePreview, prepared?: AgentAssetReplacementRecord) {
  const p = preview.plan, run = getAgentRun(p.frozen.runId), record = prepared ? run.assetReplacement?.previous : run.assetReplacement;
  if (preview.schemaVersion !== 1 || preview.kind !== 'output-restore' || p.intent.kind !== 'output-replacement' || p.route?.kind !== 'runtime-output-replacement') throw Error('不是明确的旧输出恢复预览');
  const source = agentAssetReplacementRestoreSource({ ...run, assetReplacement: record }, p.route.taskId);
  if (source.id !== preview.sourceId || agentFingerprint(source) !== preview.sourceFingerprint || p.route.oldAssetId !== source.newAsset.id || p.route.newAssetId !== source.oldAsset.id || p.intent.oldAssetId !== source.newAsset.id || p.intent.newAssetId !== source.oldAsset.id) throw Error('前一已提交事务/真实资产或恢复方向已变化');
  if (!!source.sharedOutput!==!!preview.scope||preview.scope&&(preview.scope.producerRunId!==run.id||preview.scope.producerTaskId!==p.route.taskId||agentFingerprint(preview.scope.consumers)!==agentFingerprint(source.sharedOutput!.scope.consumers)))throw Error('旧输出恢复必须保留明确的完整原消费者集合');
  return source;
}
/** 只读反向提案；仍用原替换计划，不回写旧事务、不恢复旧输出、不生成。 */
export async function previewAgentOutputRestoreImpact(id: string, taskId: string, signal: AbortSignal = new AbortController().signal): Promise<AgentOutputRestorePreview> {
  const snapshot = capture(id), source = agentAssetReplacementRestoreSource(snapshot.run, taskId), frozen = agentFingerprint(snapshot.run);
  const guard = () => { signal.throwIfAborted(); if (agentFingerprint(capture(id).run) !== frozen) throw Error('恢复预览期间原账本/父历史变化'); };
  const runtime = await import('./runtime'); guard(); await runtime.verifyAgentAssetReplacement(id, signal); guard();
  const request={taskId,oldAssetId:source.newAsset.id,newAssetId:source.oldAsset.id,reason:`明确恢复事务 ${source.id} 之前的输出；以新事务保留全部历史，不生成`};
  const shared=source.sharedOutput?await previewAgentSharedOutputReplacement(id,{...request,consumers:source.sharedOutput.scope.consumers},signal):undefined;
  const plan = shared?.plan??await previewAgentOutputReplacementImpact(id,request,signal); guard();
  await runtime.verifyAgentAssetReplacement(id, signal); guard();
  const preview: AgentOutputRestorePreview = { schemaVersion: 1, kind: 'output-restore', sourceId: source.id, sourceFingerprint: agentFingerprint(source), plan,...(shared?{scope:shared.scope}:{}) }; restoreOutputSource(preview); return preview;
}
export function agentOutputRestoreImpactCurrent(preview: AgentOutputRestorePreview): boolean { try { restoreOutputSource(preview); return preview.scope?sameVersion(preview.plan,planAgentIncrementalChange(sharedOutputProjection(preview.scope)(capture(preview.plan.frozen.runId)),preview.plan.intent,ports)):agentOutputReplacementImpactCurrent(preview.plan); } catch { return false; } }
/** 只能由原replacer锁内、首次prepared前调用；不建立另一套意图或自行写图。 */
export async function assertAgentOutputReplacementPlanCurrent(plan: AgentIncrementalPlan, record: AgentAssetReplacementRecord, signal: AbortSignal): Promise<(phase?: 'prepared') => void> {
  if (plan?.status !== 'ready' || plan.intent?.kind !== 'output-replacement' || plan.route?.kind !== 'runtime-output-replacement') throw Error('只有明确ready的输出替换预览可采用');
  let proof: AgentIncrementalSnapshot | undefined;
  if(plan.manualVideo){if(!record.manualCompletion?.video)throw Error('人工视频缺本次事务技术证明');assertAgentManualVideoCurrent(plan.manualVideo,record.manualCompletion.video,record.newAsset);}
  await previewImpact(plan.frozen.runId, plan.intent, signal, ports, plan, record, snapshot => { proof = structuredClone(snapshot); },s=>({...s,...(plan.manualMedia?{manualMedia:plan.manualMedia}:{}),...(plan.manualVideo?{manualVideo:plan.manualVideo}:{})}));
  if (!proof) throw Error('缺少本次实际文件复核证据');
  return phase => {
    signal.throwIfAborted(); const current = capture(plan.frozen.runId, phase === 'prepared' ? record : undefined); current.files = proof!.files;current.outputSource=proof!.outputSource;if(plan.manualMedia)current.manualMedia=plan.manualMedia;if(plan.manualVideo)current.manualVideo=plan.manualVideo;
    if (phase === 'prepared') {
      const r = current.run;
      const ordered = (v: unknown): unknown => Array.isArray(v) ? v.map(ordered) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, ordered(x)])) : v;
      if (r.status !== 'paused' || r.authorization !== undefined || r.assetReplacement?.id !== record.id || r.assetReplacement.phase !== 'prepared' || r.revision !== proof!.run.revision || JSON.stringify(ordered(r.assetReplacement)) !== JSON.stringify(ordered(record))) throw Error('首次prepared控制状态或原替换记录已变化');
      current.run = { ...r, status: proof!.run.status, authorization: proof!.run.authorization, assetReplacement: proof!.run.assetReplacement, updatedAt: proof!.run.updatedAt };
    }
    assertAgentIncrementalPlanCurrent(plan, current, ports, signal);
  };
}
/** 恢复旧输出仍走原替换事务；新事务绑定明确父记录，不回写旧事务。 */
export async function assertAgentOutputRestorePlanCurrent(preview: AgentOutputRestorePreview, record: AgentAssetReplacementRecord, signal: AbortSignal): Promise<(phase?: 'prepared') => void> {
  restoreOutputSource(preview); if (record.reversesId !== preview.sourceId) throw Error('新事务没有绑定明确恢复的父记录');
  const confirm = await (preview.scope?assertAgentSharedOutputPreviewCurrent({schemaVersion:1,kind:'shared-output',scope:preview.scope,plan:preview.plan},record,signal):assertAgentOutputReplacementPlanCurrent(preview.plan, record, signal)); restoreOutputSource(preview);
  return phase => { signal.throwIfAborted(); restoreOutputSource(preview, phase === 'prepared' ? record : undefined); confirm(phase); };
}
