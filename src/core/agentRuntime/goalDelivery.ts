import { isReconciledNegativeImageReuse } from './goalNegativeImage';
import { isAgentTaskDisposed } from './taskDisposition';
import type { AgentRuntimeRun } from '../types';
import { goalQualityArtifactCurrent } from './goalQuality.ts';
import type { GoalQualityArtifact, GoalQualityReport } from './goalQuality.ts';
import { expectedReusedAssetKind, isExactReuseRequirement, type VerifiedReusedAsset } from './reusedAssetEvidence.ts';

/** 总控从原需求冻结的逐项交付合同；source 保留需求原文，不让完成模型新增或删除必需项。 */
export type GoalDeliveryRequirement = {
  id: string; description: string; source: string; taskIds: string[]; toolReceiptIds?: string[];
  kind: GoalQualityArtifact['kind']; minCount: number; requireFile?: boolean; requireQuality: boolean;
};
export type GoalDeliveryIssue = { code: 'contract' | 'missing-task' | 'task-incomplete' | 'missing-artifact' | 'origin' | 'missing-file' | 'file-version' | 'quality'; message: string; unverified?: boolean };
export type GoalDeliveryItem = {
  requirement: GoalDeliveryRequirement; status: 'PASS' | 'FAIL' | 'UNVERIFIED';
  artifacts: GoalQualityArtifact[]; reusedAssets?: VerifiedReusedAsset[]; issues: GoalDeliveryIssue[];
};
export type GoalDeliveryReport = {
  schemaVersion: 1; runId: string; boardId: string; revision: number; originalGoal: string; checkedAt: number;
  verdict: 'COMPLETE' | 'INCOMPLETE' | 'UNVERIFIED'; complete: boolean;
  items: GoalDeliveryItem[]; issues: GoalDeliveryIssue[]; todo: string[];
};
export type GoalDeliveryPorts = {
  /** 接本机真实文件系统；不得以资产记录存在代替文件存在。 */
  inspectFile: (path: string, signal: AbortSignal) => Promise<{ exists: boolean; byteLength?: number; sha256?: string; sourceSignature?: string }>;
  readCurrentSource: (runId: string, taskId: string) => Promise<string>;
  inspectReusedAsset?: (run: AgentRuntimeRun, toolReceiptId: string, signal: AbortSignal) => Promise<VerifiedReusedAsset>;
  assertReusedAssetsCurrent?: () => void;
};

function reportOwnsArtifact(report: GoalQualityReport, artifact: GoalQualityArtifact, run: AgentRuntimeRun): boolean {
  const b = report.binding, task = run.tasks.find(t => t.id === artifact.taskId), saved = b.artifacts.find(a => a.id === artifact.id);
  return !!task && report.originalGoal === run.goal && b.runId === run.id && b.boardId === run.boardId && Number.isSafeInteger(b.revision) && b.revision >= 1 && b.revision <= run.revision && b.taskId === task.id && b.nodeId === task.nodeId
    && b.attemptId === artifact.attemptId && b.attemptSignature === artifact.attemptSignature && !!saved
    && saved.assetId === artifact.assetId && saved.path === artifact.path && saved.sha256 === artifact.sha256 && saved.sourceSignature === artifact.sourceSignature;
}

/** 逐项核对真实任务、版本、文件和质量；modelClaim 仅接受为背景，不参与放行。 */
export async function verifyGoalDelivery(input: {
  run: AgentRuntimeRun; requirements: GoalDeliveryRequirement[]; artifacts: GoalQualityArtifact[];
  qualityReports: GoalQualityReport[]; modelClaim?: unknown; signal: AbortSignal;
  /** 原目标尚未覆盖的要求由总控保留；任何模型complete声明都不能清除此待办。 */
  uncoveredRequirements?: string[];
}, ports: GoalDeliveryPorts): Promise<GoalDeliveryReport> {
  const { run, signal } = input; signal.throwIfAborted();
  const issues: GoalDeliveryIssue[] = [], items: GoalDeliveryItem[] = [];
  for (const missing of input.uncoveredRequirements ?? []) issues.push({ code: 'contract', message: `原始目标仍有未覆盖的交付要求：${missing || '尚未识别的要求'}` });
  if (!input.requirements.length) issues.push({ code: 'contract', message: '原始需求尚未形成可核对的交付清单，不能以任务成功代替目标完成', unverified: true });
  if (!run.goal?.trim()) issues.push({ code: 'contract', message: '缺少原始目标，无法核对交付', unverified: true });
  if (new Set(input.requirements.map(r => r.id)).size !== input.requirements.length) issues.push({ code: 'contract', message: '交付合同条目ID重复' });
  if (new Set(input.artifacts.map(a => a.id)).size !== input.artifacts.length) issues.push({ code: 'origin', message: '交付产物ID重复，不能重复计数' });
  for (const requirement of input.requirements) {
    signal.throwIfAborted();
    const local: GoalDeliveryIssue[] = [];
    if (!requirement.id?.trim() || !requirement.description?.trim() || !requirement.source?.trim() || !run.goal.includes(requirement.source)
      || !Number.isSafeInteger(requirement.minCount) || requirement.minCount < 1 || !requirement.taskIds.length && !requirement.toolReceiptIds?.length
      || new Set(requirement.taskIds).size !== requirement.taskIds.length || typeof requirement.requireQuality !== 'boolean') local.push({ code: 'contract', message: `${requirement.description || requirement.id}：交付合同缺少原需求来源、有效数量或明确任务关联` });
    const tasks = requirement.taskIds.map(id => run.tasks.find(t => t.id === id));
    if(requirement.taskIds.some(id=>isAgentTaskDisposed(run,id)))local.push({code:'task-incomplete',message:`${requirement.description}：永久封存任务不能用于交付覆盖`});
    if (tasks.some(t => !t)) local.push({ code: 'missing-task', message: `${requirement.description}：缺少对应的真实任务` });
    if (tasks.some(t => t && (t.status !== 'succeeded' || t.contentReviewPending))) local.push({ code: 'task-incomplete', message: `${requirement.description}：对应任务尚未成功或正文仍待审核` });
    const reusedAssets: VerifiedReusedAsset[] = [];
    if (requirement.toolReceiptIds?.length) {
      const exactReuse = isExactReuseRequirement(requirement.source) || isReconciledNegativeImageReuse(run, requirement.id, requirement.source, requirement.toolReceiptIds, input.requirements.map(r => ({ deliverableId: r.id, taskIds: r.taskIds, toolReceiptIds: r.toolReceiptIds, evidence: r.description })));
      if (!exactReuse || requirement.kind !== expectedReusedAssetKind(requirement.source) || !ports.inspectReusedAsset || new Set(requirement.toolReceiptIds).size !== requirement.toolReceiptIds.length) local.push({ code: 'contract', message: `${requirement.description}：只有原文指定类型的原样复用可采用工具证据，泛资产默认媒体，不能以提示词替代` });
      else for (const receiptId of requirement.toolReceiptIds) {
        try {
          const proof = await ports.inspectReusedAsset(run, receiptId, signal); signal.throwIfAborted();
          if (proof.runId !== run.id || proof.boardId !== run.boardId || proof.conversationId !== run.conversationId || proof.toolReceiptId !== receiptId || proof.kind !== requirement.kind || proof.qualityScope !== 'exact-source-only') throw Error('工具证明归属或种类不符');
          reusedAssets.push(proof);
        } catch (e) { signal.throwIfAborted(); local.push({ code: 'origin', message: `${requirement.description}：实际复用来源核对失败：${String(e).slice(0, 300)}` }); }
      }
      const requestedNames = [...requirement.source.matchAll(/[“「"]([^”」"]{1,200})[”」"]/gu)].map(m => m[1]);
      const normalizedName = (name: string) => name.trim().replace(/\.(?:png|jpe?g|webp|gif|svg)$/iu, '').replace(/\s+/gu, '').toLocaleLowerCase();
      if (requestedNames.some(name => !reusedAssets.some(a => a.assetId === name || normalizedName(a.assetName) === normalizedName(name)))) local.push({ code: 'origin', message: `${requirement.description}：真实复用资产没有对应原文明确指定的名称或ID` });
    }
    const candidates = input.artifacts.filter(a => requirement.taskIds.includes(a.taskId) && a.kind === requirement.kind);
    const artifacts: GoalQualityArtifact[] = [];
    for (const artifact of candidates) {
      if (!goalQualityArtifactCurrent(run, artifact)) { local.push({ code: 'origin', message: `${requirement.description}：产物 ${artifact.id} 引用了其他run、尝试或旧版本` }); continue; }
      artifacts.push(structuredClone(artifact));
    }
    // 同一个资产不能通过改ID重复充当多张；文本也不能复用同一版本凑数。
    const unique = new Set([...artifacts.map(a => a.assetId ? `asset:${a.assetId}` : `${a.taskId}:${a.attemptId}:${a.path ?? a.sourceSignature}`), ...reusedAssets.map(a => `asset:${a.assetId}`)]);
    if (unique.size < requirement.minCount) local.push({ code: 'missing-artifact', message: `${requirement.description}：需要 ${requirement.minCount} 项，当前只有 ${unique.size} 项有效产物` });
    for (const artifact of artifacts) {
      signal.throwIfAborted();
      if (artifact.kind === 'text' && !artifact.text?.trim()) local.push({ code: 'missing-artifact', message: `${requirement.description}：未读取实际文字内容` });
      if (requirement.requireFile) {
        if (!artifact.path) local.push({ code: 'missing-file', message: `${requirement.description}：产物 ${artifact.id} 尚无真实文件路径` });
        else {
          try {
            const file = await ports.inspectFile(artifact.path, signal); signal.throwIfAborted();
            if (!file.exists || file.byteLength !== undefined && file.byteLength <= 0) local.push({ code: 'missing-file', message: `${requirement.description}：文件不存在或为空：${artifact.path}` });
            else if (artifact.sha256 && file.sha256 !== artifact.sha256 || file.sourceSignature && file.sourceSignature !== artifact.sourceSignature) local.push({ code: 'file-version', message: `${requirement.description}：实际文件哈希或版本与原产物不一致：${artifact.path}` });
          } catch (e) { signal.throwIfAborted(); local.push({ code: 'missing-file', message: `${requirement.description}：文件无法核实：${artifact.path}；${String(e).slice(0, 300)}`, unverified: true }); }
        }
      }
      const task = run.tasks.find(t => t.id === artifact.taskId)!;
      if ((task.quality ?? []).some(q => !q.passed && q.severity !== 'warning')) local.push({ code: 'quality', message: `${requirement.description}：原Runtime仍有未通过的质量结论` });
      if (requirement.requireQuality) {
        const owned = input.qualityReports.filter(r => reportOwnsArtifact(r, artifact, run));
        // 所有原问题保留；不能用稍后一个自称通过的模型报告覆盖同版本FAIL。
        if (owned.some(r => r.verdict === 'FAIL' || r.verdict === 'TECHNICAL_FAILURE')) local.push({ code: 'quality', message: `${requirement.description}：此版本仍有质量失败，须产出修复后的新版本` });
        else {
          const passed = owned.filter(r => r.verdict === 'PASS');
          if (!passed.length || owned.some(r => r.verdict === 'UNVERIFIED')) local.push({ code: 'quality', message: `${requirement.description}：内容质量尚未核实`, unverified: true });
          else {
            const current = await ports.readCurrentSource(run.id, task.id); signal.throwIfAborted();
            if (!current || passed.some(r => r.binding.sourceSnapshot !== current)) local.push({ code: 'origin', message: `${requirement.description}：审核后来源或画布版本已经变化` });
          }
        }
      }
    }
    items.push({ requirement: structuredClone(requirement), status: local.some(i => !i.unverified) ? 'FAIL' : local.length ? 'UNVERIFIED' : 'PASS', artifacts, ...(reusedAssets.length ? { reusedAssets } : {}), issues: local });
  }
  signal.throwIfAborted();
  try { ports.assertReusedAssetsCurrent?.(); } catch (e) { signal.throwIfAborted(); issues.push({ code: 'origin', message: `交付提交前实际复用来源已经变化：${String(e).slice(0, 300)}` }); }
  const allIssues = [...issues, ...items.flatMap(i => i.issues)], verdict: GoalDeliveryReport['verdict'] = allIssues.some(i => !i.unverified) ? 'INCOMPLETE' : allIssues.length ? 'UNVERIFIED' : 'COMPLETE';
  return { schemaVersion: 1, runId: run.id, boardId: run.boardId, revision: run.revision, originalGoal: run.goal, checkedAt: Date.now(), verdict,
    complete: verdict === 'COMPLETE', items, issues, todo: [...new Set(allIssues.map(i => i.message))] };
}
