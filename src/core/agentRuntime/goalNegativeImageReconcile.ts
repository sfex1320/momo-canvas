import type { AgentRuntimeRun } from '../types';
import { getAgentRun, changeAgentRun, loadAgentRuns } from './store';
import { useBoard } from '../stores/boardStore';
import { useAgent } from '../stores/agentStore';
import { useAssets } from '../stores/assetStore';
import { agentModelsSignature } from './models';
import { fetchBytes, assetToDataUrl } from '../services/assetFiles';
import { imageDims } from '../imageInfo';
import { agentFingerprint } from './fingerprint';
import { agentGoalHasPendingReceipt } from './goalResume';
import { verifyReusedAssetEvidence, type ReusedAssetEvidencePorts } from './reusedAssetEvidence';
import { assertNegativeImageNoNewMedia, assertNegativeImageSources, negativeImageReconciliations, validateNegativeImageReconciliations, NEGATIVE_IMAGE_LEGACY_VERSION, NEGATIVE_IMAGE_LEGACY_FINGERPRINT, NEGATIVE_IMAGE_LEGACY_SOURCE_SHA256, type NegativeImageReconciliation } from './goalNegativeImage';

export type NegativeImageReconcilePorts = {
  load: () => Promise<void>; get: (id: string) => AgentRuntimeRun;
  change: (id: string, update: (run: AgentRuntimeRun) => AgentRuntimeRun) => Promise<void>;
  own: (id: string, signal: AbortSignal, work: (signal: AbortSignal) => Promise<void>) => Promise<void>;
  scope: () => { loaded: boolean; boardId: string | null; conversationId: string; modelsSignature: string };
  evidence: ReusedAssetEvidencePorts;
};
const defaults: NegativeImageReconcilePorts = {
  load: loadAgentRuns, get: getAgentRun, change: changeAgentRun,
  own: async (id, signal, work) => { const runtime = await import('./runtime'); await runtime.withAgentGoalRunOwnership(id, signal, work); },
  scope: () => ({ loaded: useBoard.getState().loaded, boardId: useBoard.getState().activeId, conversationId: useAgent.getState().conversationId, modelsSignature: agentModelsSignature() }),
  evidence: {
    current: () => ({ boardId: useBoard.getState().activeId!, conversationId: useAgent.getState().conversationId, nodes: useBoard.getState().nodes, assets: useAssets.getState().items }),
    readBytes: async (path, signal) => { signal.throwIfAborted(); const result = await fetchBytes(path, { maxBytes: 256 * 1024 * 1024, assertCurrent: () => signal.throwIfAborted() }); signal.throwIfAborted(); return result.bytes; },
    dataUrl: async (path, signal) => { signal.throwIfAborted(); const url = await assetToDataUrl(path); signal.throwIfAborted(); return url; }, dimensions: imageDims,
  },
};
/** 仅真人显式维护入口；不注册为模型工具、不执行复用、不重写旧行/回执、不恢复运行。 */
export async function reconcileAgentGoalNegativeImage(id: string, input: { requirementId: string; positiveRequirementId: string; toolReceiptIds: string[] }, signal = new AbortController().signal, ports = defaults): Promise<NegativeImageReconciliation> {
  signal.throwIfAborted(); await ports.load(); signal.throwIfAborted();
  const initial = structuredClone(ports.get(id)), fingerprint = agentFingerprint(initial);
  const requested = structuredClone(input);
  if (!requested || !Array.isArray(requested.toolReceiptIds) || !requested.toolReceiptIds.length || requested.toolReceiptIds.length > 16 || new Set(requested.toolReceiptIds).size !== requested.toolReceiptIds.length) throw Error('须先完成真实原样复用，再显式核对足量成功工具回执');
  const check = (s: AbortSignal, run = ports.get(id)) => {
    s.throwIfAborted(); const scope = ports.scope(), g = run.goalSupervisor;
    if (agentFingerprint(run) !== fingerprint) throw Error('误释核对期间原run、请求、预算或账本已经变化');
    if (!scope.loaded || scope.boardId !== run.boardId || !run.conversationId || scope.conversationId !== run.conversationId || scope.modelsSignature !== g?.modelsSignature) throw Error('请在原画布、对话和模型配置中核对');
    if (!g?.enabled || run.mode !== 'autonomous' || !run.applied || run.applying || run.activeSince || ['planning', 'waiting_approval', 'running', 'canceled', 'succeeded'].includes(run.status) || g.phase !== 'stopped' || g.pauseReason === 'user' || run.goalLifecycle?.pauseReason === 'user'
      || run.questions.some(q => !q.answer) || g.question && !g.question.answer || run.tasks.some(t => t.status === 'running' || t.contentReviewPending) || agentGoalHasPendingReceipt(run)) throw Error('仅允许已停止且没有未知、待审或在途工作的原目标显式核对');
    assertNegativeImageSources(run, requested.requirementId, requested.positiveRequirementId); assertNegativeImageNoNewMedia(run); validateNegativeImageReconciliations(run);
    const old = negativeImageReconciliations(g)[0];
    if (old && (old.requirementId !== requested.requirementId || old.positiveRequirementId !== requested.positiveRequirementId || JSON.stringify(old.receipts.map(r => r.id)) !== JSON.stringify(requested.toolReceiptIds))) throw Error('既有核对只能原样读取，不能重复追加或更换复用来源');
    return old;
  };
  check(signal); let saved: NegativeImageReconciliation | undefined;
  await ports.own(id, signal, async s => {
    check(s); const guards: Array<() => void> = [], receipts: NegativeImageReconciliation['receipts'] = [], assets: Array<{ id: string; name: string }> = [];
    const { positive } = assertNegativeImageSources(initial, requested.requirementId, requested.positiveRequirementId);
    for (const receiptId of requested.toolReceiptIds) {
      const proof = await verifyReusedAssetEvidence(initial, receiptId, s, { ...ports.evidence, onVerified: (_p, guard) => { guards.push(guard); } }); check(s);
      const asset = ports.evidence.current().assets.find(a => a.id === proof.assetId);
      if (proof.kind !== 'image' || !asset || !Number.isSafeInteger(asset.createdAt) || asset.createdAt > initial.createdAt || asset.agentRun?.runId === id || asset.boardId !== initial.boardId) throw Error('核对只接受原画布中本目标开始前已存在的真实图片，不能重新导入或本轮生成');
      const tool = initial.goalSupervisor!.toolReceipts!.find(t => t.id === receiptId)!;
      receipts.push({ id: receiptId, fingerprint: agentFingerprint(tool), assetId: asset.id, assetVersion: proof.assetVersion, assetCreatedAt: asset.createdAt });
      assets.push({ id: asset.id, name: asset.name });
    }
    const names = [...(positive.sourceText ?? '').matchAll(/[“「"‘]([^”」"’]{1,200})[”」"’]/gu)].map(m => m[1]);
    const normalize = (name: string) => name.trim().replace(/\.(?:png|jpe?g|webp|gif|svg)$/iu, '').replace(/\s+/gu, '').toLocaleLowerCase();
    const assetIds = [...(positive.sourceText ?? '').matchAll(/assetId\s*[:：]\s*([A-Za-z0-9_-]+)/gu)].map(m => m[1]);
    if (names.some(name => !assets.some(a => name === a.id || normalize(name) === normalize(a.name))) || assetIds.some(assetId => !assets.some(a => a.id === assetId))) throw Error('真实复用图片不对应原文明确指定的名称或ID');
    saved = check(s); guards.forEach(guard => guard());
    if (saved) return; // 原样重复只读返回，避免Store例行updatedAt造成第二次写入。
    await ports.change(id, run => {
      const old = check(s, run); guards.forEach(guard => guard());
      if (old) { saved = old; return run; }
      const { row, positive } = assertNegativeImageSources(run, requested.requirementId, requested.positiveRequirementId);
      saved = { schemaVersion: 1, source: 'explicit-local-negative-image-reconciliation', outcome: 'exact-existing-image-reuse', runId: run.id, boardId: run.boardId, conversationId: run.conversationId!, revision: run.revision, checkedAt: Date.now(),
        originalGoalFingerprint: agentFingerprint(run.goal), legacyInferenceVersion: NEGATIVE_IMAGE_LEGACY_VERSION, legacyInferenceFingerprint: NEGATIVE_IMAGE_LEGACY_FINGERPRINT, legacyInferenceSourceSha256: NEGATIVE_IMAGE_LEGACY_SOURCE_SHA256, requirementId: row.id, requirementFingerprint: agentFingerprint(row), positiveRequirementId: positive.id, positiveRequirementFingerprint: agentFingerprint(positive), receipts };
      const next = { ...run, goalSupervisor: { ...run.goalSupervisor!, negativeImageReconciliations: [saved] } }; validateNegativeImageReconciliations(next); return next;
    });
  });
  if (!saved) throw Error('误释核对凭证未保存'); return structuredClone(saved);
}
