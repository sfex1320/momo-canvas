import type { AgentGoalDeliverable, AgentRuntimeRun, AppNode } from '../../core/types';
import { isAgentTaskDisposed } from '../../core/agentRuntime/taskDisposition';
import { readReusedAssetReceipt } from '../../core/agentRuntime/reusedAssetEvidence';

type BoardView = { boardId: string; nodes: readonly AppNode[] };
export type AgentRunResultView = { id: string; kind: 'text' | 'reuse' | 'section'; title: string; nodeId: string; taskId?: string; text?: string; review: string; available: boolean; overview?: boolean; locationNote: string };
type RequirementView = { id: string; title: string; kind: string; scope?: string; minCount?: number; delivered: boolean; candidateCount?: number; adopted: boolean };
type SnapshotView = { state: 'missing' | 'invalid' | 'valid'; note: string; candidateCount?: number; receiptId?: string; rows?: Record<string, number> };
export type AgentRunPresentation = { boardId: string; delivered: boolean; stats: { active: number; disposed: number; activeDone: number }; dispositionIssue?: string; requirements: RequirementView[]; manifestNote?: string; snapshot: SnapshotView; results: AgentRunResultView[]; lastIssue?: string };
const object = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string' && x.length > 0);
const unique = (v: string[]) => new Set(v).size === v.length;
const validFingerprint = (v: unknown) => typeof v === 'string' && /^[a-f0-9]+:\d+$/u.test(v);

/** 上次模型请求中的只读事实快照，绝不当作当前来源重验或已采用判断。 */
function previousSnapshot(run: AgentRuntimeRun, required: AgentGoalDeliverable[]): SnapshotView {
  const receipts = run.goalSupervisor?.receipts ?? [];
  for (let i = receipts.length - 1; i >= 0; i--) {
    const receipt = receipts[i], user = receipt.request?.user;
    if (typeof user !== 'string' || user.length > 60000) return { state: 'invalid', note: '上次请求无法安全读取，未采用其中的候选记录' };
    let request: unknown;
    try { request = JSON.parse(user); } catch { return { state: 'invalid', note: '上次请求格式无效，未采用其中的候选记录' }; }
    if (!object(request) || !('deliveryEvidence' in request)) continue;
    const p = request.deliveryEvidence, ids = required.map(d => d.id);
    const bad = (): SnapshotView => ({ state: 'invalid', note: '上次证据快照不完整或归属不符，未采用其中的候选记录' });
    if (!object(p) || !required.length || p.schemaVersion !== 1 || p.authority !== 'facts-only-not-pass' || p.runId !== run.id || p.boardId !== run.boardId || p.conversationId !== run.conversationId || p.revision !== run.revision || !validFingerprint(p.sourceFingerprint) || !validFingerprint(p.ledgerFingerprint) || !validFingerprint(p.contextFingerprint) || !strings(p.requiredIds) || !unique(p.requiredIds) || p.requiredIds.length !== ids.length || p.requiredIds.some((id: string, j: number) => id !== ids[j]) || !Array.isArray(p.rows) || p.rows.length !== ids.length || !Array.isArray(p.candidates) || p.candidates.length > 128) return bad();
    const candidates = p.candidates;
    if (candidates.some((c: unknown) => !object(c) || typeof c.id !== 'string' || !c.id || c.runId !== run.id || !['creative', 'media', 'reuse', 'layout'].includes(c.kind) || typeof c.currentSourceVerified !== 'boolean' || !strings(c.taskIds) || !strings(c.toolReceiptIds) || !strings(c.assetIds)) || !unique(candidates.map((c: any) => c.id))) return bad();
    if (!object(p.assessments) || Object.keys(p.assessments).length !== ids.length || Object.keys(p.assessments).some(id => !ids.includes(id)) || ids.some(id => !object(p.assessments[id]) || p.assessments[id].verdict !== 'unverified' || !Array.isArray(p.assessments[id].candidateIds) || p.assessments[id].candidateIds.length !== 0 || typeof p.assessments[id].reason !== 'string')) return bad();
    const pool = new Set(candidates.map((c: any) => c.id)), rows: Record<string, number> = {};
    for (let j = 0; j < required.length; j++) {
      const d = required[j], row = p.rows[j];
      if (!object(row) || row.id !== d.id || row.kind !== d.kind || row.title !== d.title || row.sourceText !== d.sourceText || row.scope !== d.scope || row.minCount !== d.minCount || row.status !== 'unverified' || !strings(row.candidateIds) || !unique(row.candidateIds) || row.candidateIds.some((id: string) => !pool.has(id))) return bad();
      rows[d.id] = row.candidateIds.length;
    }
    return { state: 'valid', note: '上次核对快照；候选数量仅为当时记录，当前来源及内容判断未重验', candidateCount: candidates.length, receiptId: receipt.id, rows };
  }
  return { state: 'missing', note: '尚无新版证据快照；保留原记录，不补写历史判断' };
}

/** 纯展示投影：不写 Store、不执行工具、不把任务成功或候选升格为交付。 */
export function deriveAgentRunPresentation(run: AgentRuntimeRun, board: BoardView): AgentRunPresentation {
  const g = run.goalSupervisor, delivered = g?.phase === 'completed', disposed = new Set<string>();
  let dispositionIssue: string | undefined;
  try { for (const t of run.tasks) if (isAgentTaskDisposed(run, t.id)) disposed.add(t.id); }
  catch { dispositionIssue = '封存凭证待核对，成果入口暂不采用相关任务记录'; }
  const active = run.tasks.filter(t => !disposed.has(t.id));
  const validManifest = !!g?.manifestFrozen && Array.isArray(g.deliverables) && g.deliverables.length >= 1 && g.deliverables.length <= 24 && g.deliverables.every(d => d.required === true && typeof d.id === 'string' && d.id && typeof d.title === 'string') && unique(g.deliverables.map(d => d.id));
  const required = validManifest ? g!.deliverables : [], snapshot = previousSnapshot(run, required), nodes = new Map(board.nodes.map(n => [n.id, n])), sameBoard = board.boardId === run.boardId;
  const requirements = required.map(d => ({ id: d.id, title: d.title, kind: d.kind, scope: d.scope, minCount: d.minCount, delivered, candidateCount: snapshot.rows?.[d.id], adopted: !!g?.coverage.some(c => c.deliverableId === d.id) }));
  const results: AgentRunResultView[] = [];
  if (!dispositionIssue) for (const t of active) {
    const attempt = t.attempts[t.attempts.length - 1];
    if (t.kind !== 'llmText' || t.status !== 'succeeded' || attempt?.status !== 'done' || typeof attempt.textOutput !== 'string' || !attempt.textOutput.trim()) continue;
    const text = attempt.textOutput, node = nodes.get(t.nodeId), review = attempt.contentReviews?.[attempt.contentReviews.length - 1];
    const available = sameBoard && !!node && node.type === 'llmText' && node.data.result === text;
    const reviewLabel = !review ? '尚无内容审核记录' : review.status !== 'done' ? '原内容审核待核对' : review.checks?.some(c => c.rule === 'semantic-content' && c.passed) && !review.checks.some(c => !c.passed && c.severity !== 'warning') ? '原内容审核记录通过' : '原内容审核未通过或不完整';
    results.push({ id: 'text:' + t.id, kind: 'text', title: t.goal, nodeId: t.nodeId, taskId: t.id, text, review: reviewLabel, available, locationNote: available ? '定位现有正文节点' : '节点缺失、来源已变或已切换画布，待核对' });
  }
  for (const tool of g?.toolReceipts ?? []) {
    if (tool.tool === 'assets.reuse') {
      try {
        const receipt = readReusedAssetReceipt(run, tool.id), node = nodes.get(receipt.nodeId), available = sameBoard && !!node && node.type === (receipt.kind === 'text' ? 'prompt' : 'image');
        results.push({ id: 'reuse:' + tool.id, kind: 'reuse', title: receipt.kind === 'text' ? '复用文本' : '复用图片', nodeId: receipt.nodeId, review: '真实原样复用记录；当前来源未重新核验', available, locationNote: available ? '定位现有复用节点' : '节点缺失、类型变化或已切换画布，待核对' });
      } catch { /* 不采用未知、错误归属或无完整绑定的工具回执。 */ }
    }
    if (tool.tool !== 'canvas.arrange' || tool.status !== 'done' || tool.result?.kind !== 'done' || tool.args.operation !== 'apply') continue;
    const data = tool.result.data as any, p = data?.receipt;
    if (data?.applied !== true || p?.schemaVersion !== 1 || p.boardId !== run.boardId || !['board', 'task'].includes(p.scope) || p.runId !== undefined && p.runId !== run.id || p.runId === undefined && p.sectionSource?.runId !== run.id || !Array.isArray(p.nodePositions) || !p.nodePositions.length || p.nodePositions.some((n: any) => !object(n) || typeof n.id !== 'string' || !Number.isFinite(n.x) || !Number.isFinite(n.y)) || !Array.isArray(p.sections) || p.sections.length > 100) continue;
    for (const section of p.sections) {
      if (!object(section) || typeof section.groupId !== 'string' || !section.groupId || typeof section.title !== 'string' || !section.title || results.some(r => r.kind === 'section' && r.nodeId === section.groupId)) continue;
      const n = nodes.get(section.groupId), position = p.nodePositions.find((v: any) => v.id === section.groupId);
      if (!position) continue;
      const available = sameBoard && !!n && n.type === 'group' && n.data.title === section.title && n.position.x === position.x && n.position.y === position.y && n.parentId === position.parentId;
      results.push({ id: 'section:' + tool.id + ':' + section.groupId, kind: 'section', overview: section.category !== 'records' && section.category !== 'history', title: section.title, nodeId: section.groupId, review: p.scope === 'board' ? '真实整画布应用记录；当前来源未重新核验' : '真实本任务应用记录；当前来源未重新核验', available, locationNote: available ? '定位现有分区' : '分区缺失、已改名/移动或已切换画布，待核对' });
    }
  }
  const lastInvalid = g?.receipts.slice().reverse().find(r => ['invalid', 'unknown'].includes(r.status) && r.error);
  return { boardId: run.boardId, delivered, stats: { active: active.length, disposed: disposed.size, activeDone: active.filter(t => t.status === 'succeeded').length }, dispositionIssue, requirements, ...(!validManifest && g ? { manifestNote: '尚无完整冻结交付清单，保留原任务记录' } : {}), snapshot, results, lastIssue: g?.stopReason || lastInvalid?.error };
}

/** 定位只取本次明确显示的真实结果，调用方仍须在点击时重取当前画布。 */
export function selectAgentRunResultNodes(view: AgentRunPresentation, board: BoardView, nodeId?: string): string[] {
  if (board.boardId !== view.boardId) return [];
  const present = new Set(board.nodes.map(n => n.id));
  return [...new Set(view.results.filter(r => r.available && present.has(r.nodeId) && (nodeId ? r.nodeId === nodeId : r.overview !== false)).map(r => r.nodeId))];
}

