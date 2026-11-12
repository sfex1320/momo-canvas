import type { AgentGoalCoverage, AgentGoalDeliverable, AgentGoalSupervisorState, AgentRuntimeRun } from '../types';
import { agentFingerprint } from './fingerprint';
import { isExactReuseRequirement, readReusedAssetReceipt } from './reusedAssetEvidence';

/** 仅识别同一否定统辖“重新导入或生成图片”；不把降尺寸等质量约束变为禁生成。 */
export const isNegativeImageReimportSource = (source: string) => /^(?:不|不要|不得|无需|禁止)(?:再|重新)?导入(?:或|和|及|、)(?:重新)?生成(?:图片|图像)$/u.test(source.trim());
// 旧记录没有版本标签：这是可重放的历史推导规则标识，而非声称旧记录曾保存版本。
export const NEGATIVE_IMAGE_LEGACY_VERSION = 'infer-goal-images/pre-negative-reimport-v1';
export const NEGATIVE_IMAGE_LEGACY_SOURCE_SHA256 = '38af49b52dc7c843dffa6441a0bef920c6b3bb1126bdc8486e19fe140c7e3191';
const legacyNegative = '不要|不必|无需|不得|禁止|不生成|不制作|不输出|不写|不调整|不排版|先不|暂不|避免|不需要';
export const NEGATIVE_IMAGE_LEGACY_FINGERPRINT = agentFingerprint({ split: '[，,。；;\\n]|但是|不过|然而|但', negative: legacyNegative, nouns: '图片|图像|海报|关键帧|参考图|生图|张.*图', verbs: '生成|制作|绘制|画|设计|产出|提供|交付|生图', ids: 'first=images;next=images-positiveClauseIndex', count: 'Arabic/Chinese1..10 张幅个套;default1' });
export type NegativeImageReconciliation = {
  schemaVersion: 1; source: 'explicit-local-negative-image-reconciliation'; outcome: 'exact-existing-image-reuse';
  runId: string; boardId: string; conversationId: string; revision: number; checkedAt: number;
  originalGoalFingerprint: string; legacyInferenceVersion: typeof NEGATIVE_IMAGE_LEGACY_VERSION; legacyInferenceFingerprint: string; legacyInferenceSourceSha256: typeof NEGATIVE_IMAGE_LEGACY_SOURCE_SHA256;
  requirementId: string; requirementFingerprint: string; positiveRequirementId: string; positiveRequirementFingerprint: string;
  receipts: Array<{ id: string; fingerprint: string; assetId: string; assetVersion: string; assetCreatedAt: number }>;
};
type ExtendedGoal = AgentGoalSupervisorState & { negativeImageReconciliations?: NegativeImageReconciliation[] };
export const negativeImageReconciliations = (g: AgentGoalSupervisorState | undefined) => (g as ExtendedGoal | undefined)?.negativeImageReconciliations ?? [];

function legacyImageRows(goal: string): AgentGoalDeliverable[] {
  const positive = goal.split(/[，,。；;\n]|但是|不过|然而|但/).map(s => s.trim()).filter(Boolean).filter(s => !new RegExp(legacyNegative).test(s));
  const rows: AgentGoalDeliverable[] = [], cn: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  for (const [index, clause] of positive.entries()) if (/图片|图像|海报|关键帧|参考图|生图|张.*图/.test(clause) && /生成|制作|绘制|画|设计|产出|提供|交付|生图/.test(clause)) {
    const count = clause.match(/([0-9]+|[一二两三四五六七八九十])\s*(?:张|幅|个|套)/);
    rows.push({ id: rows.length ? `images-${index}` : 'images', title: clause, kind: 'image', sourceText: clause, minCount: count ? Number(count[1]) || cn[count[1]] || 1 : 1, source: 'original-goal', required: true });
  }
  return rows;
}
/** 锚点必须是原文明确复用已有图片的命令；排版中顺带提及“复用图片”不能自授解释。 */
export function assertNegativeImageSources(run: AgentRuntimeRun, requirementId: string, positiveRequirementId: string) {
  const g = run.goalSupervisor, row = g?.deliverables.find(d => d.id === requirementId), positive = g?.deliverables.find(d => d.id === positiveRequirementId);
  if (!g?.enabled || !g.manifestFrozen || g.originalGoal !== run.goal || !row || !positive || row.id === positive.id || row.source !== 'original-goal' || !isNegativeImageReimportSource(row.sourceText ?? '')
    || !legacyImageRows(run.goal).some(d => agentFingerprint(d) === agentFingerprint(row)) || positive.source !== 'original-goal' || positive.required !== true || positive.kind !== 'image' || !run.goal.includes(positive.sourceText ?? '')
    || !isExactReuseRequirement(positive.sourceText ?? '') || !/^(?:\d+[.、]\s*)?(?:调用资产工具搜索并)?复用(?:本)?画布已有图片资产/u.test(positive.sourceText ?? '')) throw Error('误释核对必须精确重放旧推导行并绑定同一原目标明确的原样图片复用要求');
  return { row, positive };
}
/** 此特殊解释不能伴随本轮图片生成、重新导入或来源不明的写工具。普通目标规则不受影响。 */
export function assertNegativeImageNoNewMedia(run: AgentRuntimeRun): void {
  if (run.tasks.some(t => ['imageGen', 'comfy'].includes(t.kind)) || (run.goalSupervisor?.toolReceipts ?? []).some(t => !['assets.search', 'assets.reuse', 'assets.organize', 'canvas.arrange', 'goal.read_output', 'goal.read_capability'].includes(t.tool))) throw Error('原文禁止本轮新图片生成或重新导入，存在媒体任务或无法核实的工具账本');
}
function assertProof(run: AgentRuntimeRun, p: NegativeImageReconciliation): void {
  const { row, positive } = assertNegativeImageSources(run, p.requirementId, p.positiveRequirementId);
  assertNegativeImageNoNewMedia(run);
  if (p.schemaVersion !== 1 || p.source !== 'explicit-local-negative-image-reconciliation' || p.outcome !== 'exact-existing-image-reuse' || p.runId !== run.id || p.boardId !== run.boardId || p.conversationId !== run.conversationId || !p.conversationId
    || !Number.isSafeInteger(p.revision) || p.revision < 1 || p.revision > run.revision || !Number.isSafeInteger(p.checkedAt) || p.checkedAt < run.createdAt
    || p.originalGoalFingerprint !== agentFingerprint(run.goal) || p.legacyInferenceVersion !== NEGATIVE_IMAGE_LEGACY_VERSION || p.legacyInferenceFingerprint !== NEGATIVE_IMAGE_LEGACY_FINGERPRINT || p.legacyInferenceSourceSha256 !== NEGATIVE_IMAGE_LEGACY_SOURCE_SHA256 || p.requirementFingerprint !== agentFingerprint(row) || p.positiveRequirementFingerprint !== agentFingerprint(positive)
    || !Array.isArray(p.receipts) || !p.receipts.length || p.receipts.length > 16 || new Set(p.receipts.map(r => r.id)).size !== p.receipts.length) throw Error('误释核对凭证的原文、历史版本、范围或数量无效');
  for (const receipt of p.receipts) {
    const actual = readReusedAssetReceipt(run, receipt.id), tool = run.goalSupervisor!.toolReceipts!.find(t => t.id === receipt.id)!;
    if (actual.kind !== 'image' || !Number.isSafeInteger(tool.at) || tool.at < run.createdAt || tool.at > p.checkedAt || receipt.fingerprint !== agentFingerprint(tool) || receipt.assetId !== actual.assetId || receipt.assetVersion !== actual.assetVersion || !Number.isSafeInteger(receipt.assetCreatedAt) || receipt.assetCreatedAt > run.createdAt || receipt.assetCreatedAt < 0) throw Error('误释核对没有绑定本目标足量的既有图片真实复用回执');
  }
  if (new Set(p.receipts.map(r => r.assetId)).size < Math.max(row.minCount ?? 1, positive.minCount ?? 1)) throw Error('误释核对不得降低任一冻结行原数量');
}
export function validateNegativeImageReconciliations(run: AgentRuntimeRun): void {
  const raw = (run.goalSupervisor as ExtendedGoal | undefined)?.negativeImageReconciliations;
  if (raw === undefined) return;
  if (!Array.isArray(raw) || raw.length !== 1) throw Error('误释核对只能显式追加一次');
  assertProof(run, raw[0]);
}
export function assertNegativeImageTransition(before: AgentGoalSupervisorState | undefined, after: AgentGoalSupervisorState | undefined): void {
  const old = negativeImageReconciliations(before), next = negativeImageReconciliations(after);
  if (next.length < old.length || next.length > 1 || next.length > old.length + 1 || old.some((p, i) => JSON.stringify(p) !== JSON.stringify(next[i]))) throw Error('既有误释核对凭证不能删除、改写或重复追加');
}
/** 不改source/kind/minCount。无显式凭证或覆盖未共用同一真实复用来源时继续拒绝。 */
export function isReconciledNegativeImageReuse(run: AgentRuntimeRun, requirementId: string, source: string, receiptIds: readonly string[], coverage?: readonly AgentGoalCoverage[]): boolean {
  try {
    validateNegativeImageReconciliations(run);
    const p = negativeImageReconciliations(run.goalSupervisor).find(p => p.requirementId === requirementId);
    if (!p) return false;
    if (run.goalSupervisor!.deliverables.find(d => d.id === requirementId)?.sourceText !== source || receiptIds.length !== p.receipts.length || p.receipts.some(r => !receiptIds.includes(r.id))) return false;
    if (coverage) {
      const positive = coverage.filter(c => c.deliverableId === p.positiveRequirementId);
      if (positive.length !== 1 || p.receipts.some(r => !positive[0].toolReceiptIds?.includes(r.id))) return false;
    }
    return true;
  } catch { return false; }
}
