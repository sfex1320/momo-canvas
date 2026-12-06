import { agentTaskNodeKind } from './multiStepPolicy';
import { agentDerivedOutputKind, getAgentDerivedCapability } from './derivedCapabilities/index';
import { isAgentDerivedKind } from "./derivedTask";
import { reviewAgentDerivedArtifacts } from "./derivedLifecycle";
import type { AgentGoalCoverage, AgentRuntimeRun, AgentRuntimeTask, AppNode, AssetItem, ModelCard } from '../types';
import type { AgentReworkFixScope } from './rework';
import { isAgentTaskDisposed } from './taskDisposition';
import {agentComfyTasksInClosure} from './comfyAvailability';
import { getAgentRun, changeAgentRun, loadAgentRuns, useAgentRuns } from './store';
import { agentTaskSignature, agentTaskOutputFingerprint } from './bridge';
import { agentFingerprint, exactAgentModel } from './models';
import {agentRunModelsSignature,assertAgentLocalExecutionScopeLive} from './localExecutionScope';
import { agentCallsWithImageRequests, agentCostWithImageRequests } from './imageRequestLedger';
import { useAssets } from '../stores/assetStore';
import { useBoard } from '../stores/boardStore';
import { useAgent } from '../stores/agentStore';
import { useSettings } from '../stores/settingsStore';
import { fetchBytes, assetToDataUrl } from '../services/assetFiles';
import { chatStream } from '../services/llm';
import { chatCaps } from '../modelMeta';
import { readLocalOllamaCapabilities } from '../services/ollama';
import { estimateCost, unitPriceFor } from '../pricing';
import { imageDims } from '../imageInfo';
import { queryComfyJob, pingComfy } from '../services/comfy';
import { collectGoalQualityUpstream, createGoalQualityChatReviewer, reviewGoalTaskQuality, repairGoalTaskQuality } from './goalQuality';
import type { GoalQualityArtifact, GoalQualityReport, GoalQualityReviewRequest, GoalQualityUpstreamReader, GoalQualityCriterion, GoalQualityProgramFacts } from './goalQuality';
import { verifyGoalDelivery } from './goalDelivery';
import type { GoalDeliveryRequirement, GoalDeliveryReport } from './goalDelivery';
import { assessGoalRecovery, recoverGoalRun } from './goalRecovery';
import type { GoalRecoveryAuthorization } from './goalRecovery';
import type { AgentGoalLifecycleState, AgentGoalLifecycleReview, AgentGoalLifecycleManifest } from './goalLifecycleRecords';
import { agentGoalLifecycleReviewPending } from './goalLifecycleRecords';
import { expectedReusedAssetKind, isExactReuseRequirement, readReusedAssetReceipt, verifyReusedAssetEvidence } from './reusedAssetEvidence';
import { isReconciledNegativeImageReuse } from './goalNegativeImage';
import {requiresSemanticCanvasSections,verifySemanticCanvasSections} from './semanticCanvasSections';
import {agentGoalLocalSourceConstraint,reviewAgentGoalLocalSources} from './goalLocalSourceReview';
import { goalMediaParameters } from './goalMediaParameters';
import { agentTextDeliverableRequirements, agentTextDeliverableTaskIds } from './textDeliverables';
import { agentQualityStopMessage } from './agentUserStatus';
export type { AgentGoalLifecycleState, AgentGoalLifecycleReview, AgentGoalLifecycleManifest } from './goalLifecycleRecords';
export { createAgentGoalLifecycleState, validateAgentGoalLifecycle, assertAgentGoalLifecycleTransition, recoverAgentGoalLifecycleRecords, agentGoalLifecycleCalls, agentGoalLifecycleCost } from './goalLifecycleRecords';
type Deliverable = { id: string; title: string; sourceText?: string; kind?: 'goal' | 'text' | 'image' | 'video' | 'audio' | 'assets' | 'layout' | 'delivery'; minCount?: number; required: true; scope?: 'board' | 'task' };
type Coverage = AgentGoalCoverage;
type GoalSupervisor = { enabled: true; originalGoal: string; modelKey: string; modelsSignature: string; manifestFrozen?: true; phase: string; autoResume?: boolean; pauseReason?: string; deliverables: Deliverable[]; coverage: Coverage[]; receipts: Array<{ status: string; estimatedCost: number | null }>; toolReceipts?: Array<{ tool: string; status: string; result?: { data?: unknown } }> };
export type AgentGoalLifecycleRun = AgentRuntimeRun & { goalLifecycle?: AgentGoalLifecycleState; goalSupervisor?: GoalSupervisor };
export type GoalLifecycleHostPorts = {
  get: (id: string) => AgentGoalLifecycleRun;
  change: (id: string, update: (run: AgentGoalLifecycleRun) => AgentGoalLifecycleRun) => Promise<void>;
  list: () => AgentGoalLifecycleRun[]; load: () => Promise<void>;
  assets: () => AssetItem[];
  source: (run: AgentGoalLifecycleRun, task: AgentRuntimeTask) => string;
  readUpstreamText?: GoalQualityUpstreamReader;
  recoverySource?: (run: AgentGoalLifecycleRun) => string;
  readBytes: (path: string, signal: AbortSignal) => Promise<Uint8Array>;
  dataUrl: (path: string, signal: AbortSignal) => Promise<string>;
  dimensions: (dataUrl: string) => Promise<{ w: number; h: number } | null>;
  inspectDerivedMedia?: (run: AgentRuntimeRun, task: AgentRuntimeTask, path: string, signal: AbortSignal) => Promise<Record<string, unknown>>;
  inspectDerivedVideo?: (run: AgentRuntimeRun, task: AgentRuntimeTask, path: string, signal: AbortSignal) => Promise<import('./derivedCapabilities/videoEnhance').AgentDerivedVideoFacts>;
  reuseContext?: () => { boardId: string; conversationId: string; nodes: readonly AppNode[] };
  model: (run: AgentGoalLifecycleRun) => { card: ModelCard; vision: boolean; estimate: number | null };
  /** 本轮实际本机metadata；缺端口的原注入宿主不增加网络调用。 */
  resolveVisualCapability?: (card: ModelCard, signal: AbortSignal) => Promise<boolean>;
  callChat: typeof chatStream;
  rework: (runId: string, taskId: string, instruction: string, signal: AbortSignal, fixScope?: AgentReworkFixScope) => Promise<void>;
  comfyReachable?: (run: AgentGoalLifecycleRun, signal: AbortSignal) => Promise<boolean>;
  continueGoal: (runId: string, signal: AbortSignal) => Promise<void>;
  queryOriginal: (run: AgentGoalLifecycleRun, task: AgentRuntimeTask, signal: AbortSignal) => Promise<'pending' | 'succeeded' | 'failed' | 'unverified'>;
  recoverOriginal: (runId: string, taskId: string, signal: AbortSignal) => Promise<void>;
  layoutVerified: (run: AgentGoalLifecycleRun, layout: NonNullable<AgentGoalLifecycleManifest['layout']>) => boolean;
};
const digest = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer)), b => b.toString(16).padStart(2, '0')).join('');
const imageBytes = (url: string) => { const body = url.split(',')[1]; if (!/^data:image\/[^;]+;base64,/i.test(url) || !body) throw Error('实际图片未返回有效dataURL'); return Uint8Array.from(atob(body), c => c.charCodeAt(0)); };
function outputKind(task: AgentRuntimeTask): GoalQualityArtifact['kind'] { return ['prompt', 'note', 'llmText'].includes(task.kind) ? 'text' : agentDerivedOutputKind(task.kind) === 'audio' ? 'audio' : task.kind === 'videoGen' || agentDerivedOutputKind(task.kind) === 'video' ? 'video' : 'image'; }
function layoutApplyNodeIds(run:AgentRuntimeRun,id:string,scope?:'board'|'task'):string[]|undefined{
 const rows=run.goalSupervisor?.toolReceipts?.filter(t=>t.id===id)??[],t=rows[0],d=t?.result?.data as any,r=d?.receipt;
 if(rows.length!==1||t.tool!=='canvas.arrange'||t.status!=='done'||t.result?.kind!=='done'||t.args.operation!=='apply'||d.applied!==true||r?.schemaVersion!==1||r.boardId!==run.boardId||r.runId!==undefined&&r.runId!==run.id||!['board','task'].includes(r.scope)||r.scope==='task'&&r.runId!==run.id||scope==='board'&&r.scope!=='board'||!Array.isArray(r.nodePositions)||!r.nodePositions.length)return;
 const ids=r.nodePositions.map((n:any)=>n?.id);if(new Set(ids).size!==ids.length||r.nodePositions.some((n:any)=>typeof n.id!=='string'||!n.id||!Number.isFinite(n.x)||!Number.isFinite(n.y)))return;return ids;
}
/** S1冻结清单经精确覆盖映射到实际任务；未冻结的关键词清单仍不足以宣告完整交付。 */
function manifestFrom(run: AgentGoalLifecycleRun, coverage: Coverage[]): AgentGoalLifecycleManifest {
  const g = run.goalSupervisor!, requirements: GoalDeliveryRequirement[] = [], uncoveredRequirements: string[] = [];
  let layout: AgentGoalLifecycleManifest['layout'];
  if (!g.manifestFrozen) uncoveredRequirements.push('完整交付清单尚未按原始需求冻结');
  const reusedNodeIds: string[] = [];
  for (const c of coverage) for (const id of c.toolReceiptIds ?? []) {
    if(g.deliverables.find(d=>d.id===c.deliverableId)?.kind==='layout'&&layoutApplyNodeIds(run,id))continue;
    try { reusedNodeIds.push(readReusedAssetReceipt(run, id).nodeId); } catch { uncoveredRequirements.push('复用工具回执不属于当前原目标'); }
  }
  for (const d of g.deliverables) {
    const row = coverage.find(c => c.deliverableId === d.id), tasks = row?.taskIds.map(id => run.tasks.find(t => t.id === id));
    if (!d.sourceText || !run.goal.includes(d.sourceText) || !row || !tasks || tasks.some(t => !t) || !tasks.length && !row.toolReceiptIds?.length) { uncoveredRequirements.push(d.title); continue; }
    if (d.kind === 'layout') {
      // 仅派生缺省范围；原文同句须明确肯定全画布排版，不补写冻结行或覆盖显式scope。
      const sourceClauses = run.goal.split(/[，,。；;\n！？!?]/u).filter(clause => clause.includes(d.sourceText!));
      const wholeBoardLayout = /排版(?:整个|全部|全)画布|(?:整个|全部|全)画布(?:的(?:已有)?内容)?(?:进行|规范|清晰|分区|统一|重新)*排版/u.test(d.sourceText);
      const affirmative = sourceClauses.length > 0 && sourceClauses.every(clause => !/不|无须|无需|禁止|勿|别|避免|是否|能否|可否|如果|若|除非|可能|也许|考虑|或|建议|视情况|酌情|尝试/u.test(clause));
      const scope = d.scope ?? (d.scope === undefined && wholeBoardLayout && affirmative ? 'board' : 'task');
      const appliedIds=(row.toolReceiptIds??[]).flatMap(id=>{const tool=g.toolReceipts?.find(t=>(t as any).id===id);if(tool?.tool!=='canvas.arrange')return[];const ids=layoutApplyNodeIds(run,id,scope);if(!ids)uncoveredRequirements.push('布局apply回执与原要求范围不符');return ids??[];});
      const referencedBoardApply=(row.toolReceiptIds??[]).some(id=>!!layoutApplyNodeIds(run,id,'board'));
      const requested = { source: d.sourceText, taskIds: row.taskIds, nodeIds: [...new Set([...tasks.map(t => t!.nodeId), ...reusedNodeIds, ...appliedIds])], scope:referencedBoardApply?'board' as const:scope };
      // 各原文要求及coverage已逐项核过；仅全板同范围可共用一个完整真实回执。
      if (!layout) layout = requested;
      else if (layout.scope === 'board' && requested.scope === 'board') layout = { ...layout, taskIds: [...new Set([...layout.taskIds, ...requested.taskIds])], nodeIds: [...new Set([...layout.nodeIds, ...requested.nodeIds])] };
      else uncoveredRequirements.push('多个独立排版要求尚未全部绑定真实回执');
      continue;
    }
    if (d.kind === 'goal' || d.kind === 'delivery') {
      if (tasks.every(t => ['prompt', 'note'].includes(t!.kind)) && !row.toolReceiptIds?.some(id=>{try{return !!readReusedAssetReceipt(run,id);}catch{return false;}})) uncoveredRequirements.push(`${d.title}不能由静态清单自证`);
      continue;
    }
    if (!d.kind) { uncoveredRequirements.push(`${d.title}尚无明确产物类型`); continue; }
    if (['assets', 'image'].includes(d.kind) && (isExactReuseRequirement(d.sourceText) || isReconciledNegativeImageReuse(run, d.id, d.sourceText, row.toolReceiptIds ?? [], coverage))) {
      let receipts: ReturnType<typeof readReusedAssetReceipt>[] = [];
      try { receipts = (row.toolReceiptIds ?? []).map(id => readReusedAssetReceipt(run, id)); } catch { uncoveredRequirements.push(`${d.title}没有真实原样复用证明`); continue; }
      const expectedKind = d.kind === 'image' ? 'image' : expectedReusedAssetKind(d.sourceText);
      if (!receipts.length || receipts.some(r => r.kind !== expectedKind)) { uncoveredRequirements.push(`${d.title}缺少原文指定类型的实际复用资产，不能由提示词替代媒体`); continue; }
      requirements.push({ id: d.id, description: d.title, source: d.sourceText, taskIds: [], toolReceiptIds: row.toolReceiptIds, kind: expectedKind, minCount: d.minCount ?? 1, requireFile: expectedKind !== 'text', requireQuality: d.scope !== 'board' });
      continue;
    }
    const kind = d.kind === 'assets' ? outputKind(tasks[0]!) : d.kind;
    requirements.push({ id: d.id, description: d.title, source: d.sourceText, taskIds: row.taskIds, kind, minCount: d.minCount ?? 1, requireFile: kind !== 'text', requireQuality: d.scope !== 'board' });
  }
  if (!requirements.length) uncoveredRequirements.push('尚无具体作品的交付合同');
  return { originalGoal: run.goal, complete: !uncoveredRequirements.length, requirements, uncoveredRequirements, ...(layout ? { layout } : {}) };
}
/** 首轮完整coverage尚未提出时，只审核已完成的本任务作品；此映射不证明完整需求交付。 */
function auditManifestFrom(run: AgentGoalLifecycleRun): AgentGoalLifecycleManifest | undefined {
  const g = run.goalSupervisor!; if (!g.manifestFrozen) return undefined;
  const finished = run.tasks.filter(t => !isAgentTaskDisposed(run,t.id) && t.status === 'succeeded' && t.attempts[t.attempts.length - 1]?.status === 'done');
  const requirements: GoalDeliveryRequirement[] = [];
  for (const d of g.deliverables) {
    // 画布级要求留给正式交付门核对，单图无法证明全板数量与存在性。
    if (d.scope === 'board' || !d.sourceText || !run.goal.includes(d.sourceText) || !d.kind || ['goal', 'layout', 'delivery'].includes(d.kind)) continue;
    if (['assets', 'image'].includes(d.kind) && (isExactReuseRequirement(d.sourceText) || isReconciledNegativeImageReuse(run, d.id, d.sourceText, g.coverage.find(c => c.deliverableId === d.id)?.toolReceiptIds ?? [], g.coverage))) continue;
    const known = g.coverage.find(c => c.deliverableId === d.id)?.taskIds;
    const textRequirement = d.kind === 'text' ? agentTextDeliverableRequirements(d.sourceText)[0] : undefined;
    const textIds = textRequirement ? agentTextDeliverableTaskIds(textRequirement, run.tasks, run.goal) : undefined;
    let tasks = finished.filter(t => (!textIds || textIds.includes(t.id)) && (known?.includes(t.id) || !known?.length && (d.kind === 'assets' ? ['text', 'image', 'video'].includes(outputKind(t)) : outputKind(t) === d.kind)));
    const numbered = d.kind === 'image' && !known?.length ? /(?:第\s*([1-9]\d*|[一二两三四五六七八九十])\s*|首)(?:张|幅)/u.exec(d.sourceText) : null;
    if (numbered) {
      const number = numbered[1], ordinal = number ? Number(number) || ({ 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 } as Record<string, number>)[number] : 1;
      let offset = ordinal - 1, selected: AgentRuntimeTask | undefined;
      for (const candidate of tasks) { const count = new Set(candidate.outputAssetIds).size; if (offset < count) { if (count === 1) selected = candidate; break; } offset -= count; }
      // 同节点多图无法仅靠任务ID区分，留给正式逐项覆盖，不在准备阶段猜测参数作用域。
      tasks = selected ? [selected] : [];
    }
    if (tasks.length) requirements.push({ id: d.id, description: d.title, source: d.sourceText, taskIds: tasks.map(t => t.id), kind: d.kind === 'assets' ? outputKind(tasks[0]) : d.kind as GoalDeliveryRequirement['kind'], minCount: d.minCount ?? 1, requireFile: d.kind !== 'text', requireQuality: true });
  }
  return { originalGoal: run.goal, complete: false, requirements, uncoveredRequirements: ['此映射仅用于逐任务质量检查，完整交付必须核对正式覆盖清单'] };
}

export function createAgentGoalLifecycleHost(ports: GoalLifecycleHostPorts) {
  const active = new Map<string, Promise<{ reworked: boolean; blocked: boolean; reason?: string; appendedReviewIds:string[] }>>();
  const recoveryHandoffs = new Set<string>(); // 本进程相同核对点只交接一次；跨进程仍由原账本和总控锁核对。
  const source = async (id: string, taskId: string) => { const run = ports.get(id), task = run.tasks.find(t => t.id === taskId); if (!task) throw Error('目标任务已变化'); return ports.source(run, task); };
  const current = (id: string, signal: AbortSignal) => {
    signal.throwIfAborted(); const run = ports.get(id);
    assertAgentLocalExecutionScopeLive(run);
    if (!run.goalSupervisor?.enabled || !run.goalLifecycle || run.goalLifecycle.pauseReason === 'user' || run.goalSupervisor.pauseReason === 'user' || run.status === 'canceled') throw Error('原目标没有生命周期授权、已暂停或取消');
    return run;
  };
  const mutate = (id: string, update: (l: AgentGoalLifecycleState) => AgentGoalLifecycleState) => ports.change(id, run => ({ ...run, goalLifecycle: update(run.goalLifecycle!) }));
  const upstreamFor = (run: AgentGoalLifecycleRun, task: AgentRuntimeTask) => collectGoalQualityUpstream(run, task, ports.readUpstreamText ?? ((r, t) => {
    const board = useBoard.getState(), node = board.nodes.find(n => n.id === t.nodeId);
    if (board.activeId !== r.boardId || !node || node.type !== agentTaskNodeKind(t.kind) || node.data.ignored) throw Error('上游节点来源已变化');
    return { text: t.kind === 'llmText' ? (node.data as Record<string, unknown>).result : (node.data as Record<string, unknown>).text, outputFingerprint: agentTaskOutputFingerprint(r, t) };
  }));
  const relatedFor = (manifest: AgentGoalLifecycleManifest, artifacts: GoalQualityArtifact[], taskId: string) => {
    const relatedIds = new Set(manifest.requirements.filter(r => r.requireQuality && r.kind === 'image' && r.taskIds.includes(taskId)).flatMap(r => r.taskIds));
    return artifacts.filter(a => a.kind === 'image' && a.taskId !== taskId && relatedIds.has(a.taskId));
  };
  const reviewKey = (run: AgentGoalLifecycleRun, task: AgentRuntimeTask, owned: GoalQualityArtifact[], criteria: GoalQualityCriterion[], snapshot: string, related: GoalQualityArtifact[] = []) => {
    const upstream = !isAgentDerivedKind(task.kind) && owned.some(a => a.kind === 'image') ? upstreamFor(run, task) : undefined;
    return { upstream, key: agentFingerprint({ taskId: task.id, attemptId: owned[0].attemptId, snapshot, criteriaFingerprint: agentFingerprint([...criteria].sort((a,b) => a.id.localeCompare(b.id))),
      artifacts: owned.map(a => ({ id: a.id, sha256: a.sha256, sourceSignature: a.sourceSignature, text: a.text })), ...(upstream ? { reviewContext: 4, upstreamFingerprint: agentFingerprint(upstream),
        programFacts: programFactsFor(run, task, owned, [...owned, ...related]), relatedArtifacts: related.map(a => ({ id: a.id, taskId: a.taskId, attemptId: a.attemptId, sha256: a.sha256, sourceSignature: a.sourceSignature })),
        relatedSources: [...new Set(related.map(a => a.taskId))].map(taskId => { const t = run.tasks.find(t => t.id === taskId); return t ? { taskId, source: ports.source(run, t), upstream: upstreamFor(run, t) } : { taskId, missing: true }; }) } : {}) }) };
  };
  /** 与产物读取采用同一账本/资产归属，只统计当前采用项，不读请求数量或模型自述。 */
  const programFactsFor = (run: AgentGoalLifecycleRun, task: AgentRuntimeTask, owned: GoalQualityArtifact[], available: GoalQualityArtifact[] = owned): GoalQualityProgramFacts => {
    const assets = ports.assets();
    return { currentAttempt: { taskId: task.id, attemptId: owned[0].attemptId,
      imageCount: owned.filter(a => a.kind === 'image').length, videoCount: owned.filter(a => a.kind === 'video').length },
      runAdoptedOutputs: run.tasks.flatMap(t => {
        if (outputKind(t) === 'text') return [];
        const a = t.attempts[t.attempts.length - 1];
        const adopted = a?.status === 'done' && t.outputFingerprint && !isAgentTaskDisposed(run, t.id) ? assets.filter(item => !item.deletedAt
          && t.outputAssetIds.includes(item.id) && a.assetIds?.includes(item.id) && item.boardId === run.boardId
          && item.agentRun?.runId === run.id && item.agentRun.taskId === t.id && item.agentRun.attemptId === a.id) : [];
        return (['image', 'video'] as const).flatMap(kind => {
          const count = new Set(adopted.filter(item => item.kind === kind).map(item => item.id)).size;
          const parameters = kind === 'image' ? goalMediaParameters(run, t, adopted.filter(item => item.kind === kind).map(item => item.id), available) : undefined;
          return count || outputKind(t) === kind ? [{ taskId: t.id, kind, count, ...(parameters ? { parameters } : {}) }] : [];
        });
      }) };
  };
  const visualSnapshot = (r: AgentGoalLifecycleRun, taskId: string, selected: ReturnType<GoalLifecycleHostPorts['model']>) => agentFingerprint({ id: r.id, boardId: r.boardId, conversationId: r.conversationId, revision: r.revision, goal: r.goal, questions: r.questions, policy: r.contentPolicy,
    modelKey: r.goalSupervisor?.modelKey, modelsSignature: r.goalSupervisor?.modelsSignature, requirements: r.goalSupervisor?.deliverables, task: r.tasks.find(t => t.id === taskId), model: selected });
  const assertVisualInputCurrent = (id: string, taskId: string, input: { frozen: string; snapshot: string }, s: AbortSignal, latest = current(id, s)) => {
    current(id, s); const context = ports.reuseContext?.(), target = latest.tasks.find(t => t.id === taskId);
    if (visualSnapshot(latest, taskId, ports.model(latest)) !== input.frozen
      || context && (context.boardId !== latest.boardId || !!latest.conversationId && context.conversationId !== latest.conversationId)) throw Error('图片能力核对期间原任务、模型或画布/对话来源变化');
    if (!target || ports.source(latest, target) !== input.snapshot) throw Error('图片能力核对期间实际来源变化');
  };
  const artifactsFor = async (run: AgentGoalLifecycleRun, taskIds: string[], signal: AbortSignal): Promise<GoalQualityArtifact[]> => {
    const artifacts: GoalQualityArtifact[] = [];
    for (const task of run.tasks.filter(t => taskIds.includes(t.id) && !isAgentTaskDisposed(run,t.id))) {
      const a = task.attempts[task.attempts.length - 1]; if (a?.status !== 'done' || !task.outputFingerprint) continue;
      const base = { runId: run.id, boardId: run.boardId, taskId: task.id, attemptId: a.id, revision: run.revision, attemptSignature: a.signature, sourceSignature: a.outputFingerprint ?? task.outputFingerprint };
      if (outputKind(task) === 'text') { if (a.textOutput?.trim()) artifacts.push({ ...base, id: `${a.id}:text`, kind: 'text', text: a.textOutput, description: task.goal }); continue; }
      for (const asset of ports.assets().filter(item => !item.deletedAt && task.outputAssetIds.includes(item.id) && a.assetIds?.includes(item.id))) {
        if (asset.agentRun?.runId !== run.id || asset.agentRun.taskId !== task.id || asset.agentRun.attemptId !== a.id || asset.boardId !== run.boardId) continue;
        signal.throwIfAborted(); const before = await source(run.id, task.id), bytes = await ports.readBytes(asset.path, signal); signal.throwIfAborted();
        if (await source(run.id, task.id) !== before) throw Error('读取产物期间来源变化');
        const dimensions = asset.kind === 'image' ? await ports.dimensions(await ports.dataUrl(asset.path, signal)) : undefined;
        signal.throwIfAborted(); if (await source(run.id, task.id) !== before) throw Error('读取实际尺寸期间来源变化');
        artifacts.push({ ...base, ...(dimensions?.w && dimensions.h ? { width: dimensions.w, height: dimensions.h } : {}), id: asset.id, assetId: asset.id, path: asset.path, sha256: await digest(bytes), kind: asset.kind === 'video' ? 'video' : asset.kind === 'audio' ? 'audio' : 'image', description: asset.name });
      }
    }
    return artifacts;
  };
  const prepare = async (id: string, signal: AbortSignal, appendedReviewIds:string[]) => {
    let run = current(id, signal), lifecycle = run.goalLifecycle!, manifest = lifecycle.manifest ?? auditManifestFrom(run);
    if (!manifest) return { reworked: false, blocked: false, reason: '等待总控冻结具体交付清单，未虚构质量通过' };
    const ids = [...new Set(manifest.requirements.filter(r => r.requireQuality).flatMap(r => r.taskIds))].filter(id=>!isAgentTaskDisposed(run,id));
    // 读字节和尺寸前先冻结配置；本机能力查询仍在同源历史回执检查之后，避免重复审核。
    const visualInputs = new Map<string, { model: ReturnType<GoalLifecycleHostPorts['model']>; frozen: string; snapshot: string }>(), visualErrors = new Map<string, unknown>();
    for (const task of run.tasks.filter(t => ids.includes(t.id) && !isAgentDerivedKind(t.kind) && outputKind(t) === 'image' && t.attempts[t.attempts.length - 1]?.status === 'done' && t.outputFingerprint)) {
      try { const model = structuredClone(ports.model(run)); visualInputs.set(task.id, { model, frozen: visualSnapshot(run, task.id, model), snapshot: ports.source(run, task) }); }
      catch (error) { visualErrors.set(task.id, error); } // 已有回执不依赖当前模型可用；只有新审核才传播选模错误。
    }
    const artifacts = await artifactsFor(run, ids, signal);
    for (const [taskId, input] of visualInputs) assertVisualInputCurrent(id, taskId, input, signal);
    for (const taskId of ids) {
      run = current(id, signal); lifecycle = run.goalLifecycle!;
      const task = run.tasks.find(t => t.id === taskId), owned = artifacts.filter(a => a.taskId === taskId); if (!task || !owned.length) continue;
      const required = manifest.requirements.filter(r => r.requireQuality && r.taskIds.includes(taskId)), criteria = required.map(r => ({ id: r.id, instruction: r.description, source: r.source, taskIds: r.taskIds }));
      const related = relatedFor(manifest, artifacts, taskId);
      // 明确图片交付未齐时继续生产；未声明图片产出的ComfyUI不能仅凭缺省类型阻止上游审核与离线返工守卫。
      const pendingImage = run.tasks.some(t => !isAgentTaskDisposed(run, t.id) && outputKind(t) === 'image' && ['pending', 'ready', 'running'].includes(t.status) && (t.kind !== 'comfy' || !!run.localExecutionScope
        || manifest.requirements.some(r => r.kind === 'image' && (r.taskIds.includes(t.id) || (r.minCount ?? 1) > artifacts.filter(a => a.kind === 'image' && r.taskIds.includes(a.taskId)).length))
        || run.goalSupervisor!.coverage.some(c => c.taskIds.includes(t.id) && run.goalSupervisor!.deliverables.some(d => d.id === c.deliverableId && d.kind === 'image'))));
      if (owned.some(a => a.kind === 'image') && pendingImage) continue;
      const snapshot = visualInputs.get(taskId)?.snapshot ?? await source(id, taskId), { key, upstream } = reviewKey(run, task, owned, criteria, snapshot, related);
      const assertUpstreamCurrent = (latest = current(id, signal)) => {
        const target = latest.tasks.find(t => t.id === taskId);
        if (upstream && (!target || reviewKey(latest, target, owned, criteria, ports.source(latest, target), related).key !== key)) throw Error('质量审核上游或相关图片来源已变化，拒绝采用旧报告');
      };
      assertUpstreamCurrent();
      if (upstream && lifecycle.reviews.some(r => r.taskId === taskId && r.attemptId === owned[0].attemptId && agentGoalLifecycleReviewPending(r))) return { reworked: false, blocked: true, reason: '原质量调用结果未知，保留原回执，不重复收费审核' };
      if (task.kind === 'parts') {
        const node = useBoard.getState().nodes.find(n => n.id === task.nodeId);
        if (!node || node.data.agentCapability !== 'parts') return { reworked: false, blocked: true, reason: '拆件结果节点已变化' };
        const parts = await import('./multiStepParts');
        try {
          for (const file of (node.data.multiStepFiles ?? []) as import('./multiStepParts').AgentPartsExportFact[]) {
            const bytes = await ports.readBytes(file.path, signal); signal.throwIfAborted();
            await parts.inspectAgentPartsFile(file.format, bytes, file, signal);
          }
        } catch (error) { return { reworked: false, blocked: true, reason: '拆件导出文件无法回读或已变化：' + String(error instanceof Error ? error.message : error) }; }
        current(id, signal); if (await source(id, taskId) !== snapshot) throw Error('导出文件检查期间拆件来源变化');
      }
      const saved = lifecycle.reviews.find(r => r.key === key);
      if (saved) {
        if (saved.status !== 'done' || saved.report?.verdict !== 'PASS') return { reworked: false, blocked: true, reason: '原质量调用或内容未通过，保留原回执，不重复收费审核' };
        continue;
      }
      if (run.goalContinuationWindow && owned.some(a => a.kind === 'image')) return { reworked: false, blocked: true, reason: '有限排版窗口禁止新的图片审核，原记录保留' };
      if (isAgentDerivedKind(task.kind)) {
        const report = await reviewAgentDerivedArtifacts({ run, task, artifacts: owned, criteria, snapshot, signal }, ports);
        current(id, signal); if (await source(id, taskId) !== snapshot) throw Error('派生本地核验期间实际来源变化');
        const receipt: AgentGoalLifecycleReview = { id: crypto.randomUUID(), key, taskId, attemptId: owned[0].attemptId, startedAt: Date.now(), finishedAt: Date.now(), estimatedCost: 0, model: 'local-evidence', sourceSnapshot: snapshot, status: 'done', report };
        await ports.change(id, latest => { signal.throwIfAborted(); const target = latest.tasks.find(t => t.id === taskId); if (!target || ports.source(latest, target) !== snapshot || latest.goalLifecycle!.reviews.some(r => r.key === key)) throw Error('派生校验保存前来源变化或回执重复'); return { ...latest, goalLifecycle: { ...latest.goalLifecycle!, reviews: [...latest.goalLifecycle!.reviews, receipt] } }; });
        appendedReviewIds.push(receipt.id);
        if (report.verdict !== 'PASS') return { reworked: false, blocked: true, reason: '派生文件/确定性校验未通过，保留原产物待核对，不发视觉审核' };
        continue;
      }
      let intent: AgentGoalLifecycleReview | undefined, callLimitReached = false, costLimitReached = false;
      if (visualErrors.has(taskId)) throw visualErrors.get(taskId);
      const model = visualInputs.get(taskId)?.model ?? structuredClone(ports.model(run));
      const hasContentCriteria = !run.localExecutionScope || criteria.some(c => !agentGoalLocalSourceConstraint(c.source));
      const metadataReview = hasContentCriteria && run.mode === 'autonomous' && model.card.protocol === 'ollama' && owned.some(a => a.kind === 'image') && !!ports.resolveVisualCapability;
      const frozen = visualInputs.get(taskId)?.frozen ?? visualSnapshot(run, taskId, model);
      // source契约为同步字符串；也在串行updater内核对，不能用入队前快照代替实际保存来源。
      const assertVisualCurrent = (s: AbortSignal, latest = current(id, s)) => assertVisualInputCurrent(id, taskId, { frozen, snapshot }, s, latest);
      let vision = model.vision;
      if (metadataReview) {
        await assertVisualCurrent(signal);
        try { vision = await ports.resolveVisualCapability!(structuredClone(model.card), signal) === true; }
        catch { signal.throwIfAborted(); vision = false; }
        await assertVisualCurrent(signal);
      }
      const beforeRequest = async (_request: GoalQualityReviewRequest, requestSignal: AbortSignal) => {
        if (metadataReview) await assertVisualCurrent(requestSignal);
        if (await source(id, taskId) !== snapshot) throw Error('质量审核来源变化或已提交');
        if (metadataReview) await assertVisualCurrent(requestSignal);
        const checkBudget = (latest: AgentGoalLifecycleRun) => {
          requestSignal.throwIfAborted();
          assertUpstreamCurrent(latest);
          if (latest.goalContinuationWindow) throw Error('有限排版窗口禁止新审核模型请求');
          if (latest.goalLifecycle!.reviews.some(r => r.key === key)) throw Error('质量审核来源变化或已提交');
          const calls = agentCallsWithImageRequests(latest), cost = agentCostWithImageRequests(latest);
          if (calls >= latest.limits.maxCalls) { callLimitReached = true; throw Error(AGENT_CALL_LIMIT_ERROR); }
          if ((latest.elapsedMs ?? 0) >= latest.limits.timeoutMs) throw Error('质量审核达到原时间上限，未提交');
          if (model.estimate === null && !latest.limits.allowUnknownCost) throw Error('质量审核费用未知，需原任务单独授权');
          if (model.estimate !== null && cost + model.estimate > latest.limits.maxCost + 1e-8) { costLimitReached = true; throw Error(AGENT_COST_LIMIT_ERROR); }
        };
        checkBudget(current(id, requestSignal));
        const pending: AgentGoalLifecycleReview = { id: crypto.randomUUID(), key, taskId, attemptId: owned[0].attemptId, status: 'intent', startedAt: Date.now(), estimatedCost: model.estimate, model: `${model.card.id}::${model.card.model}`, sourceSnapshot: snapshot };
        await ports.change(id, latest => {
          if (metadataReview) assertVisualCurrent(requestSignal, latest);
          checkBudget(latest);
          intent = pending;
          return { ...latest, goalLifecycle: { ...latest.goalLifecycle!, reviews: [...latest.goalLifecycle!.reviews, pending] } };
        });
        current(id, requestSignal); assertUpstreamCurrent(); if (await source(id, taskId) !== snapshot) throw Error('审核意图持久化后来源变化，未调用模型');
        if (metadataReview) await assertVisualCurrent(requestSignal);
      };
      let report: GoalQualityReport;
      try {
        report = await reviewGoalTaskQuality({ run, taskId, artifacts: owned, relatedArtifacts: related, criteria, programFacts: programFactsFor(run, task, owned, [...owned, ...related]), ...(upstream ? { upstream: upstream.upstream, upstreamOmitted: upstream.upstreamOmitted } : {}), signal }, {
          readCurrentSource: async (rid, tid) => { assertUpstreamCurrent(); return source(rid, tid); },
          inspectCriteria: async (r,t,items,checks) => reviewAgentGoalLocalSources(r,t,items,checks,{signature:()=>agentTaskSignature(r,t),model:()=>exactAgentModel('chat',String(t.data.modelId ?? ''))}),
          inspectTechnical: async (_r, _t, items, s) => {
            const findings = [];
            for (const a of items.filter(a => a.kind === 'image')) {
              s.throwIfAborted(); const url = await ports.dataUrl(a.path!, s), dimensions = await ports.dimensions(url); s.throwIfAborted();
              if (!dimensions?.w || !dimensions.h) findings.push({ criterion: 'image-decode', status: 'FAIL' as const, evidence: '实际图片未能解码', artifactIds: [a.id], repair: 'local-recovery' as const });
            }
            return findings;
          },
          textReview: async request => {
            const a = task.attempts[task.attempts.length - 1], checks = [...(a.contentChecks ?? []), ...task.quality], reviews = a.contentReviews ?? [];
            const verified = !task.contentReviewPending && reviews.some(r => r.status === 'done' && !!r.responseText && r.checks?.length) && checks.length > 0;
            const fail = checks.filter(q => !q.passed && q.severity !== 'warning');
            return { status: fail.length ? 'FAIL' : verified ? 'PASS' : 'UNVERIFIED', findings: request.criteria.map(c => ({ criterion: c.id, status: fail.length ? 'FAIL' : verified ? 'PASS' : 'UNVERIFIED', evidence: verified ? checks.map(q => q.evidence).join('\n').slice(0, 2200) : '原正文审核尚无完整可核验回执，不重复调用文本模型', ...(fail.length ? { suggestion: fail.map(q => q.evidence).join('\n').slice(0, 1200) } : {}), artifactIds: request.artifacts.map(a => a.id) })) };
          },
          loadImage: async (a, s) => { const url = await ports.dataUrl(a.path!, s); return { dataUrl: url, sha256: await digest(imageBytes(url)) }; },
          ...(vision ? { visualReview: createGoalQualityChatReviewer({ card: model.card, vision, chatStream: async (card, messages, options) => { current(id, options.signal); assertUpstreamCurrent(); if (metadataReview) await assertVisualCurrent(options.signal); else if (await source(id, taskId) !== snapshot) throw Error('调用前图片来源已变化'); return ports.callChat(card, messages, options); }, beforeRequest }) } : {}),
        });
        current(id, signal); assertUpstreamCurrent(); if (await source(id, taskId) !== snapshot) throw Error('审核完成后产物来源变化，禁止采用');
        if (metadataReview) await assertVisualCurrent(signal);
        // 质量层会把请求前拒绝转成 UNVERIFIED；次数不足未提交时保留可续做状态，不能写失败终态。
        if (callLimitReached && !intent) return { reworked: false, blocked: true, reason: AGENT_CALL_LIMIT_ERROR };
        if (costLimitReached && !intent) {
          await ports.change(id, latest => {
            signal.throwIfAborted(); assertUpstreamCurrent(latest);
            return pauseAgentCostLimit(latest, 'budget-exhausted', { kind: 'cost', estimatedCost: agentCostWithImageRequests(latest) + model.estimate!, remainingCost: model.estimate!, remainingSteps: 0 });
          });
          return { reworked: false, blocked: true, reason: AGENT_COST_LIMIT_ERROR };
        }
        // 最终回执也在同一catch范围内；排队后来源变化保留原intent为unknown，不采用旧PASS。
        const receipt: AgentGoalLifecycleReview = { ...(intent ?? { id: crypto.randomUUID(), key, taskId, attemptId: owned[0].attemptId, startedAt: Date.now(), estimatedCost: 0, model: 'local-evidence', sourceSnapshot: snapshot }), status: intent && report.verdict === 'UNVERIFIED' ? 'unknown' : 'done', finishedAt: Date.now(), report };
        await ports.change(id, latest => {
          signal.throwIfAborted();
          assertUpstreamCurrent(latest);
          if (metadataReview) assertVisualCurrent(signal, latest);
          const state = latest.goalLifecycle!;
          if (intent ? !state.reviews.some(r => r.id === intent!.id && r.key === key && r.status === 'intent') : state.reviews.some(r => r.key === key)) throw Error('质量回执保存前原记录变化，未采用');
          return { ...latest, goalLifecycle: { ...state, reviews: intent ? state.reviews.map(r => r.id === intent!.id ? receipt : r) : [...state.reviews, receipt] } };
        });
        appendedReviewIds.push(receipt.id);
      } catch (e) {
        // 未知回写不再要求旧源仍有效；只终结本次仍为intent的原行，不重写其他终态。
        if (intent) await mutate(id, state => ({ ...state, reviews: state.reviews.map(r => r.id === intent!.id && r.status === 'intent' ? { ...r, status: 'unknown', finishedAt: Date.now(), error: String(e).slice(0, 600) } : r) }));
        throw e;
      }
      if (report.verdict === 'FAIL' && report.repair === 'content-rework') {
        if(current(id,signal).goalContinuationWindow)return{reworked:false,blocked:true,reason:'有限排版窗口禁止新的质量返工'};
        let latest = current(id, signal);
        if(agentComfyTasksInClosure(latest,taskId,id=>isAgentTaskDisposed(latest,id))&&ports.comfyReachable){
          const reachable=await ports.comfyReachable(latest,signal);latest=current(id,signal);
          if(!reachable)return{reworked:false,blocked:true,reason:'质量复审要求返工，但本地ComfyUI当前不可达：未启动返工、未计入返工次数、未写提交意图；原产物与审核结论保留，服务恢复后可继续'};
        }
        const count = latest.goalLifecycle!.reworkCount;
        if (count >= latest.limits.maxRetries) return { reworked: false, blocked: true, reason: '目标局部返工次数已达上限' };
        await mutate(id, state => ({ ...state, reworkCount: state.reworkCount + 1, reworkedTaskIds: [...state.reworkedTaskIds, taskId] }));
        const repaired = await repairGoalTaskQuality({ run: ports.get(id), report, repairCount: count, signal }, { readCurrentSource: source, reworkAgentTask: (runId, tid, instruction, fixScope) => ports.rework(runId, tid, instruction, signal, fixScope) });
        return { reworked: repaired.action === 'reworked', blocked: repaired.action !== 'reworked', reason: repaired.reason };
      }
      if (report.verdict !== 'PASS') return { reworked: false, blocked: true, reason: agentQualityStopMessage(report, { imageLabel: /插图|插画/u.test(run.goal) ? '插图' : '图片', imageCount: programFactsFor(run, task, owned).runAdoptedOutputs.filter(r => r.kind === 'image').reduce((n, r) => n + r.count, 0) }) };
    }
    return { reworked: false, blocked: false };
  };
  return {
    prepareAgentGoalLifecycle(id: string, signal: AbortSignal) {
      // 共享正在进行的核验不认领其它调用追加的回执。
      const old = active.get(id); if (old) return old.then(result=>({...result,appendedReviewIds:[]}));
      const appendedReviewIds:string[]=[];
      const pending = prepare(id, signal,appendedReviewIds).then(result=>({...result,appendedReviewIds})).finally(() => active.delete(id)); active.set(id, pending); return pending;
    },
    async verifyAgentGoalDelivery(id: string, coverage: Coverage[], signal: AbortSignal): Promise<{ ok: boolean; reason?: string; reworked?: boolean; report?: GoalDeliveryReport; assertCurrent?: () => void; appendedReviewIds:string[] }> {
      let run = current(id, signal); const manifest = manifestFrom(run, coverage);
      await mutate(id, l => ({ ...l, manifest }));
      const prepared = await this.prepareAgentGoalLifecycle(id, signal);
      if (prepared.reworked) return { ok: false, reworked: true, reason: '质量问题已建立原任务局部返工，完成前须执行和重审',appendedReviewIds:prepared.appendedReviewIds };
      run = current(id, signal); const artifacts = await artifactsFor(run, [...new Set(manifest.requirements.flatMap(r => r.taskIds))], signal);
      const imageContexts = new Map<string, { key: string; owned: GoalQualityArtifact[]; related: GoalQualityArtifact[]; criteria: GoalQualityCriterion[] }>();
      for (const task of run.tasks) {
        const owned = artifacts.filter(a => a.taskId === task.id); if (isAgentDerivedKind(task.kind) || !owned.some(a => a.kind === 'image')) continue;
        const criteria = manifest.requirements.filter(r => r.requireQuality && r.taskIds.includes(task.id)).map(r => ({ id: r.id, instruction: r.description, source: r.source, taskIds: r.taskIds }));
        const related = relatedFor(manifest, artifacts, task.id), context = reviewKey(run, task, owned, criteria, await source(id, task.id), related);
        imageContexts.set(task.id, { key: context.key, owned, related, criteria });
      }
      const uncovered = [...manifest.uncoveredRequirements];
      if (manifest.layout && !ports.layoutVerified(run, manifest.layout)) uncovered.push('原目标要求的画布排版缺少同源真实布局工具回执');
      const reuseGuards: Array<() => void> = [];
      const assertReusedCurrent = () => {
        const latest = current(id, signal); for (const guard of reuseGuards) guard();
        for (const [taskId, context] of imageContexts) {
          const task = latest.tasks.find(t => t.id === taskId);
          if (!task || reviewKey(latest, task, context.owned, context.criteria, ports.source(latest, task), context.related).key !== context.key) throw Error('交付核验期间图片审核上游或相关成果来源已变化');
        }
      };
      // 图片内容只采用当前上下文回执；旧记录保持原样，实质FAIL仍按原规则阻断交付。
      const qualityReports = run.goalLifecycle!.reviews.flatMap(r => r.status === 'done' && r.report
        && (!imageContexts.has(r.taskId) || r.key === imageContexts.get(r.taskId)!.key || ['FAIL', 'TECHNICAL_FAILURE'].includes(r.report.verdict)) ? [r.report] : []);
      const report = await verifyGoalDelivery({ run, requirements: manifest.requirements, artifacts, qualityReports, uncoveredRequirements: uncovered, signal }, {
        readCurrentSource: source, inspectFile: async (path, s) => { const bytes = await ports.readBytes(path, s); return { exists: bytes.byteLength > 0, byteLength: bytes.byteLength, sha256: await digest(bytes) }; },
        inspectReusedAsset: async (original, receiptId, s) => {
          if (!ports.reuseContext) throw Error('原生复用来源宿主尚未绑定，不能假通过');
          current(id, s);
          return verifyReusedAssetEvidence(original, receiptId, s, { current: () => { current(id, s); return { ...ports.reuseContext!(), assets: ports.assets() }; }, readBytes: ports.readBytes, dataUrl: ports.dataUrl, dimensions: ports.dimensions, onVerified: (_proof, guard) => { reuseGuards.push(guard); } });
        },
        assertReusedAssetsCurrent: assertReusedCurrent,
      });
      assertReusedCurrent(); await mutate(id, l => { assertReusedCurrent(); return { ...l, deliveryReport: report }; });
      return { ok: report.complete && !prepared.blocked, ...(!report.complete || prepared.blocked ? { reason: prepared.reason ?? report.todo.join('；').slice(0, 1600) } : {}), report, assertCurrent: assertReusedCurrent,appendedReviewIds:prepared.appendedReviewIds };
    },
    async resumeAgentGoalLifecycles(signal = new AbortController().signal): Promise<void> {
      await ports.load(); signal.throwIfAborted();
      for (const initial of ports.list()) {
        // 已启动窗口重载即封口；扩大额度绝不送入通用DAG恢复。
        if(initial.goalContinuationWindow)continue;
        const eligible = (run: AgentGoalLifecycleRun) => {
          const l = run.goalLifecycle, g = run.goalSupervisor;
          return !!l?.autoResume && l.pauseReason !== 'user' && !!g?.enabled && g.autoResume !== false && (!g.pauseReason || ['app-restart', 'none'].includes(g.pauseReason))
            && !['stopped', 'waiting_user', 'completed'].includes(g.phase) && run.status !== 'canceled'
            && ports.list().some(r => r.id === initial.id && r.boardId === initial.boardId && r.conversationId === initial.conversationId);
        };
        if (!eligible(initial)) continue;
        const recoveryState = (id: string) => {
          const run = ports.get(id), state = run.goalLifecycle;
          const authorization: GoalRecoveryAuthorization | undefined = state && eligible(run) ? { schemaVersion: 1, source: 'goal-supervisor', runId: run.id, boardId: run.boardId, revision: run.revision, goal: run.goal, autoResume: state.autoResume, pauseReason: state.pauseReason } : undefined;
          return { run, authorization, budget: { remainingCalls: run.limits.maxCalls - agentCallsWithImageRequests(run), remainingCost: run.limits.maxCost - agentCostWithImageRequests(run) } };
        };
        const recoverySource = async (id: string) => { const run = ports.get(id); return ports.recoverySource?.(run) ?? agentFingerprint({ goal: run.goal, boardId: run.boardId, models: run.goalSupervisor?.modelsSignature, tasks: run.tasks.map(t => [t.id, ports.source(run, t)]) }); };
        const recovered = await recoverGoalRun({ runId: initial.id, signal }, {
          readState: async id => recoveryState(id),
          readCurrentSource: recoverySource,
          readReceipt: async key => ports.get(initial.id).goalLifecycle!.recoveryReceipts.find(r => r.key === key),
          writeReceipt: async receipt => mutate(initial.id, state => ({ ...state, recoveryReceipts: [...state.recoveryReceipts.filter(r => r.key !== receipt.key), receipt].slice(-32) })),
          queryOriginal: async (query, s) => { const run = ports.get(query.runId), task = run.tasks.find(t => t.id === query.taskId)!; return { ...query, state: await ports.queryOriginal(run, task, s), evidence: '已通过原Runtime适配核对原job；没有新提交' }; },
          reconcileOriginal: async (query, result, s) => { if (result.state === 'succeeded') await ports.recoverOriginal(query.runId, query.taskId, s); },
          resumeUnsubmitted: async (id, _taskIds, s) => { current(id, s); await ports.continueGoal(id, s); },
        });
        // 已知终态交回同一总控；finished落盘与来源/授权复核先于下一外部动作。
        if (!['complete', 'supervise'].includes(recovered.status)) continue;
        const source = await recoverySource(initial.id), state = recoveryState(initial.id), run = state.run;
        if (!assessGoalRecovery(state).allowed || !eligible(run) || recovered.status === 'complete' && !run.tasks.filter(t=>!isAgentTaskDisposed(run,t.id)).every(t => t.status === 'succeeded')) continue;
        const receipt = run.goalLifecycle!.recoveryReceipts.find(r => r.phase === 'finished' && r.key === JSON.stringify(['goal-recovery', run.id, run.boardId, run.revision, source]) && r.result?.status === recovered.status);
        if (!receipt) continue;
        const handoff = JSON.stringify([receipt.key, run.goalSupervisor!.round, run.planningCalls]);
        if (recoveryHandoffs.has(handoff)) continue;
        current(run.id, signal); recoveryHandoffs.add(handoff);
        await ports.continueGoal(run.id, signal);
      }
    },
  };
}

const defaultPorts: GoalLifecycleHostPorts = {
  get: id => getAgentRun(id) as AgentGoalLifecycleRun,
  change: (id, update) => changeAgentRun(id, r => update(r as AgentGoalLifecycleRun)),
  list: () => useAgentRuns.getState().runs.filter(r => r.boardId === useBoard.getState().activeId && !!r.conversationId && r.conversationId === useAgent.getState().conversationId) as AgentGoalLifecycleRun[], load: loadAgentRuns,
  assets: () => useAssets.getState().items,
  source: (run, task) => agentFingerprint({ input: agentTaskSignature(run, task), output: agentTaskOutputFingerprint(run, task), goal: run.goal, models: agentRunModelsSignature(run), assets: useAssets.getState().items.filter(a => task.outputAssetIds.includes(a.id)).map(a => ({ id: a.id, path: a.path, boardId: a.boardId, owner: a.agentRun, deletedAt: a.deletedAt })) }),
  recoverySource: run => agentFingerprint({ goal: run.goal, boardId: run.boardId, models: agentRunModelsSignature(run), tasks: run.tasks.map(t => [t.id, agentTaskSignature(run, t)]) }),
  readBytes: async (path, signal) => { signal.throwIfAborted(); const data = await fetchBytes(path, { maxBytes: 256 * 1024 * 1024, assertCurrent: () => signal.throwIfAborted() }); signal.throwIfAborted(); if (!data.bytes.byteLength || data.bytes.byteLength > 256 * 1024 * 1024) throw Error('交付文件为空或超过有界核对上限'); return data.bytes; },
  dataUrl: async (path, signal) => { signal.throwIfAborted(); const value = await assetToDataUrl(path); signal.throwIfAborted(); return value; },
  dimensions: imageDims,
  inspectDerivedMedia: async (_run, task, path, signal) => {
    const board = useBoard.getState(), node = board.nodes.find(n => n.id === task.nodeId);
    if (!node) throw Error('原媒体节点已不存在');
    const { readAgentDerivedSources } = await import('./derivedSources');
    const media = getAgentDerivedCapability(task.kind)!.source.media;
    const sources = media === 'text' ? [] : readAgentDerivedSources(board.nodes, board.edges, task.nodeId, media === 'mixed' ? 'video' : media);
    if (task.kind === 'videoDub') {
      const audios = readAgentDerivedSources(board.nodes, board.edges, task.nodeId, 'audio'), recorded = node.data.mediaExecution as {sourceAudio?: string} | undefined;
      if (sources.length !== 1 || audios.length !== 1 || audios[0] !== recorded?.sourceAudio) throw Error('配音的原视频或音频来源已变化');
    }
    return (await import('./derivedNodeHost')).readAgentNewDerivedFacts(task.kind, sources[0] ?? '', [{src:path,w:0,h:0}], node.data, signal);
  },
  inspectDerivedVideo: async (_run, task, path, signal) => {
    const board = useBoard.getState(), sources = (await import('./derivedSources')).readAgentDerivedSources(board.nodes, board.edges, task.nodeId, 'video');
    if (sources.length !== 1) throw Error('视频来源已变化，无法核对原视频');
    const source = sources[0];
    const node = useBoard.getState().nodes.find(n => n.id === task.nodeId), c = getAgentDerivedCapability(task.kind)!;
    const data = Object.fromEntries(Object.entries(node?.data ?? task.data).filter(([key]) => c.fields.includes(key)));
    return (await import('./derivedVideo')).inspectAgentDerivedVideo(source, path, data, signal);
  },
  reuseContext: () => { const board = useBoard.getState(); return { boardId: board.activeId, nodes: board.nodes, conversationId: useAgent.getState().conversationId }; },
  model: run => { const card = exactAgentModel('chat', run.goalSupervisor!.modelKey), price = unitPriceFor(card.model); return { card, vision: chatCaps(card).vision, estimate: ['ollama', 'llamacpp', 'codex'].includes(card.protocol) ? 0 : price.perIn1K === undefined || price.perOut1K === undefined ? null : estimateCost(card.model, { inTok: 16384, outTok: 4096 }) }; },
  resolveVisualCapability: async (card, signal) => (await readLocalOllamaCapabilities(card, signal)).vision,
  callChat: chatStream,
  rework: async (id, taskId, instruction, signal, fixScope) => { signal.throwIfAborted(); const runtime = await import('./runtime'); const owner = runtime as typeof runtime & { reworkAgentGoalTask: (id: string, taskId: string, instruction: string, signal?: AbortSignal, fixScope?: AgentReworkFixScope) => Promise<void> }; if (!owner.reworkAgentGoalTask) throw Error('原总控锁所属返工接口尚未接入，未绕过原锁'); await owner.reworkAgentGoalTask(id, taskId, instruction, signal, fixScope); },
  comfyReachable: async (run,signal) => { const host=run.localExecutionScope?.comfy.host??useSettings.getState().settings.comfy.host;const result=await pingComfy(host);signal.throwIfAborted();return result.ok; },
  continueGoal: async (id, signal) => { const host = await import('./goalSupervisorHost'); await host.continueAgentGoalSupervision(id, signal); },
  queryOriginal: async (_run, task, signal) => { const a = task.attempts[task.attempts.length - 1]; if (!a.providerJob) return 'unverified'; const job = await queryComfyJob(a.providerJob, signal); return job.state === 'succeeded' || job.state === 'failed' ? job.state : ['running', 'pending'].includes(job.state) ? 'pending' : 'unverified'; },
  recoverOriginal: async (id, taskId, signal) => { signal.throwIfAborted(); const runtime = await import('./runtime'); await runtime.recoverAgentComfyTask(id, taskId, { beforeOutputs: () => signal.throwIfAborted(), afterOutputs: () => signal.throwIfAborted() }); },
  layoutVerified: (run, layout) => verifyAgentGoalLayoutReceipt(run, layout, useBoard.getState(),{runs:useAgentRuns.getState().runs,conversationId:useAgent.getState().conversationId}),
};
/** 只接受原canvas.arrange实际apply回执；预览、模型文字和错scope均不能证明布局已交付。 */
export function verifyAgentGoalLayoutReceipt(run: AgentGoalLifecycleRun, layout: NonNullable<AgentGoalLifecycleManifest['layout']>, board: { activeId: string | null; nodes: Array<{ id: string; position: { x: number; y: number }; parentId?: string }>;edges?:Array<{id?:string;source:string;target:string}> }, semanticContext={runs:[run] as readonly AgentRuntimeRun[],conversationId:run.conversationId??''}): boolean {
  if (board.activeId !== run.boardId || !layout.nodeIds.length || layout.nodeIds.some(id => !board.nodes.some(n => n.id === id))) return false;
  for (const tool of [...(run.goalSupervisor?.toolReceipts ?? [])].reverse()) {
    if (tool.tool !== 'canvas.arrange' || tool.status !== 'done' || !tool.result?.data || typeof tool.result.data !== 'object') continue;
    const data = tool.result.data as Record<string, unknown>, raw = data.receipt;
    if (data.applied !== true || !raw || typeof raw !== 'object') continue;
    const receipt = raw as Record<string, unknown>;
    if (receipt.schemaVersion !== 1 || receipt.boardId !== run.boardId || receipt.scope !== layout.scope || layout.scope === 'task' && receipt.runId !== run.id || !Array.isArray(receipt.nodePositions)) continue;
    const positions = receipt.nodePositions as Array<{ id: string; x: number; y: number; parentId?: string }>;
    if (new Set(positions.map(p => p.id)).size !== positions.length || positions.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) continue;
    if (layout.scope === 'board' && board.nodes.some(n => !positions.some(p => p.id === n.id))) continue;
    if (layout.nodeIds.every(id => positions.some(p => p.id === id)) && positions.every(p => board.nodes.some(n => n.id === p.id && n.position.x === p.x && n.position.y === p.y && n.parentId === p.parentId))) {
      if(requiresSemanticCanvasSections(run)&&!verifySemanticCanvasSections({conversationId:semanticContext.conversationId,runs:semanticContext.runs,board:{activeId:board.activeId!,nodes:board.nodes as AppNode[],edges:board.edges??[]}},run.id,receipt.sections,receipt.sectionSource))continue;
      return true;
    }
  }
  return false;
}
const production = createAgentGoalLifecycleHost(defaultPorts);
export const prepareAgentGoalLifecycle = (id: string, signal: AbortSignal) => production.prepareAgentGoalLifecycle(id, signal);
export const verifyAgentGoalDelivery = (id: string, coverage: Coverage[], signal: AbortSignal) => production.verifyAgentGoalDelivery(id, coverage, signal);
export const resumeAgentGoalLifecycles = (signal?: AbortSignal) => production.resumeAgentGoalLifecycles(signal);
import { AGENT_CALL_LIMIT_ERROR, AGENT_COST_LIMIT_ERROR } from './callLimitPolicy';
import { pauseAgentCostLimit } from './callLimits';
