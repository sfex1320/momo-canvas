import { agentTaskNodeKind, isAgentMultiStage } from '../../core/agentRuntime/multiStepPolicy';
import { isAgentDerivedKind } from "../../core/agentRuntime/derivedTask";
import { agentDerivedEvidenceCurrent, agentDerivedNodeOutputFingerprint } from "../../core/agentRuntime/derivedQuality";
import type { AgentGoalDeliverable, AgentRuntimeRun, AppNode } from '../../core/types';
import { isAgentTaskDisposed } from '../../core/agentRuntime/taskDisposition';
import { readReusedAssetReceipt } from '../../core/agentRuntime/reusedAssetEvidence';
import { nodePreviewMedia } from '../../core/nodePreview';
import { agentPlainText } from '../../core/agentRuntime/agentUserStatus';
import { agentTaskDisplayTitle } from '../../core/agentRuntime/taskDisplayTitle';
import { agentTextDisplayText } from '../../core/canvasTask/textContract';
import { agentFingerprint } from '../../core/agentRuntime/fingerprint';

type BoardView = { boardId: string; nodes: readonly AppNode[] };
export type AgentRunResultView = { id: string; kind: 'text' | 'media' | 'reuse' | 'section' | 'derived'; previewSrc?: string; previewKind?: 'image' | 'video' | 'audio'; dimensions?: string; title: string; goal?: string; nodeId: string; taskId?: string; text?: string; rawText?: string; review: string; available: boolean; outputCurrent?: boolean; overview?: boolean; locationNote: string; versionNote?: string };
export type AgentRunPlanView = { id: string; nodeId: string; goal: string; title: string; status: string; metric?: string; progress?: number; available: boolean; previewSrc?: string; previewKind?: 'image' | 'video' | 'audio' };
type RequirementView = { id: string; title: string; kind: string; scope?: string; minCount?: number; delivered: boolean; candidateCount?: number; adopted: boolean };
type SnapshotView = { state: 'missing' | 'invalid' | 'valid'; note: string; candidateCount?: number; receiptId?: string; rows?: Record<string, number> };
export type AgentRunPresentation = { boardId: string; delivered: boolean; stats: { active: number; disposed: number; activeDone: number }; plan: AgentRunPlanView[]; dispositionIssue?: string; requirements: RequirementView[]; manifestNote?: string; snapshot: SnapshotView; results: AgentRunResultView[]; oldVersions: AgentRunResultView[]; layoutStatus?: string; lastIssue?: string };
const object = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string' && x.length > 0);
const unique = (v: string[]) => new Set(v).size === v.length;
const validFingerprint = (v: unknown) => typeof v === 'string' && /^[a-f0-9]+:\d+$/u.test(v);
const dimensions = (width: unknown, height: unknown): string | undefined => typeof width === 'number' && width > 0 && typeof height === 'number' && height > 0 ? `${width}×${height}` : undefined;

function planRows(run: AgentRuntimeRun, board: BoardView, disposed: Set<string>): AgentRunPlanView[] {
  const nodes = new Map(board.nodes.map(n => [n.id, n]));
  return run.tasks.filter(t => !disposed.has(t.id)).map(t => {
    const node = nodes.get(t.nodeId), data = node?.data as Record<string, unknown> | undefined;
    const attempt = t.attempts[t.attempts.length - 1], proof = attempt?.derived?.assets[0];
    const available = board.boardId === run.boardId && !!node;
    const media = available && node ? nodePreviewMedia(node) ?? (t.kind === 'audioGen' && typeof data?.resultUrl === 'string' ? {src:data.resultUrl,kind:'audio' as const} : null) : null;
    const size = dimensions(data?.resultW, data?.resultH) ?? dimensions(proof?.width, proof?.height);
    const paths = attempt?.derived?.objects ?? data?.pathCount;
    const pathCount = t.kind === 'vectorize' && typeof paths === 'number' ? `${paths} 条路径` : undefined;
    const title = agentTaskDisplayTitle(t, t.status === 'succeeded' && attempt?.status === 'done' ? { width: proof?.width ?? data?.resultW, height: proof?.height ?? data?.resultH, pathCount: paths } : undefined, { tasks: run.tasks.filter(item => !disposed.has(item.id)), originalGoal: run.goalSupervisor?.originalUserGoal ?? run.goal });
    const elapsed = typeof data?.elapsedMs === 'number' ? data.elapsedMs : attempt?.finishedAt !== undefined && attempt.startedAt !== undefined ? attempt.finishedAt - attempt.startedAt : undefined;
    const measured = t.status === 'succeeded' ? pathCount ?? size ?? (elapsed !== undefined && elapsed >= 0 ? `用时 ${(elapsed / 1000).toFixed(1)} 秒` : undefined) : undefined;
    const metric = measured && !title.endsWith(' · ' + measured) ? measured : undefined;
    const progress = t.status === 'running' && typeof data?.progressPct === 'number' && Number.isFinite(data.progressPct) ? Math.min(100, Math.max(0, data.progressPct)) : undefined;
    return { id: t.id, nodeId: t.nodeId, goal: t.goal, title: agentPlainText(title), status: t.status, available, metric, progress, ...(media ? { previewSrc: media.src, previewKind: media.kind } : {}) };
  });
}

/** 只读已采用 note 的明确主语，不从修正任务的名字、依赖或正文相似度推断作废。 */
function noteVoidedTasks(run: AgentRuntimeRun): Set<string> {
  const ids = new Set<string>();
  for (const note of run.tasks) {
    const text = note.acceptedStaticText?.text;
    if (note.kind !== 'note' || note.status !== 'succeeded' || !text || text !== note.data.text) continue;
    for (const match of text.matchAll(/(?:节点|任务)\s*(?:「([^」]+)」|“([^”]+)”|"([^"]+)"|『([^』]+)』)/gu)) {
      const subject = match[1] ?? match[2] ?? match[3] ?? match[4], tail = text.slice(match.index! + match[0].length).trimStart();
      if (!/^[:：]?\s*(?:为旧版[，,\s]*)?(?:已(?:被)?(?:标记为|标为|标)?作废|标记为作废)(?=$|[，,；;。\s])/u.test(tail)) continue;
      const targets = run.tasks.filter(t => t.id !== note.id && [t.id, t.nodeId, t.goal].includes(subject));
      if (targets.length === 1) ids.add(targets[0].id);
    }
  }
  return ids;
}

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
    if (candidates.some((c: unknown) => !object(c) || typeof c.id !== 'string' || !c.id || c.runId !== run.id || !['creative', 'media', 'reuse', 'layout', 'derived'].includes(c.kind) || typeof c.currentSourceVerified !== 'boolean' || !strings(c.taskIds) || !strings(c.toolReceiptIds) || !strings(c.assetIds)) || !unique(candidates.map((c: any) => c.id))) return bad();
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
  const titleContext = { tasks: active, originalGoal: g?.originalUserGoal ?? run.goal };
  const validManifest = !!g?.manifestFrozen && Array.isArray(g.deliverables) && g.deliverables.length >= 1 && g.deliverables.length <= 24 && g.deliverables.every(d => d.required === true && typeof d.id === 'string' && d.id && typeof d.title === 'string') && unique(g.deliverables.map(d => d.id));
  const required = validManifest ? g!.deliverables : [], snapshot = previousSnapshot(run, required), nodes = new Map(board.nodes.map(n => [n.id, n])), sameBoard = board.boardId === run.boardId;
  const requirements = required.map(d => ({ id: d.id, title: d.title, kind: d.kind, scope: d.scope, minCount: d.minCount, delivered, candidateCount: snapshot.rows?.[d.id], adopted: !!g?.coverage.some(c => c.deliverableId === d.id) }));
  const results: AgentRunResultView[] = [], oldVersions: AgentRunResultView[] = [], voided = noteVoidedTasks(run);
  let layoutStatus: string | undefined;
  // 放大/矢量等派生任务在下方单独展示（含尺寸与确定性校验），这里不重复列为媒体成果。
  if (!dispositionIssue) for (const t of active.filter(t => !isAgentDerivedKind(t.kind))) {
    const produced = t.attempts.map((attempt, index) => ({ attempt, index })).filter(({ attempt }) => attempt.status === 'done' && (t.kind === 'llmText' ? typeof attempt.textOutput === 'string' && !!attempt.textOutput.trim() : !!attempt.assetIds?.length));
    const latest = produced[produced.length - 1];
    for (const { attempt, index } of produced) {
      const superseded = t.status === 'succeeded' && latest!.attempt === t.attempts[t.attempts.length - 1] && index < latest!.index, retired = superseded || voided.has(t.id);
      if (!retired && (t.status !== 'succeeded' || attempt !== t.attempts[t.attempts.length - 1])) continue;
      const text = t.kind === 'llmText' ? attempt.textOutput : undefined, node = nodes.get(t.nodeId), review = attempt.contentReviews?.[attempt.contentReviews.length - 1];
      const displayText = text === undefined ? undefined : agentTextDisplayText(text);
      const available = sameBoard && !!node && node.type === agentTaskNodeKind(t.kind) && (retired || text === undefined || node.data.result === text);
      const reviewLabel = text === undefined ? '原任务已保存媒体产出；内容审核沿用原记录' : !review ? '尚无内容审核记录' : review.status !== 'done' ? '原内容审核待核对' : review.checks?.some(c => c.rule === 'semantic-content' && c.passed) && !review.checks.some(c => !c.passed && c.severity !== 'warning') ? '原内容审核记录通过' : '原内容审核未通过或不完整';
      // 旧版封面不能读当前节点的新版输出；只为可定位的当前结果取统一预览。
      const media = available && !retired && text === undefined && node ? nodePreviewMedia(node) : null;
      const size = dimensions(node?.data.resultW, node?.data.resultH);
      // 定位可用不等于当前作品仍是原输出；与执行端保持相同输出字段口径。
      const sameAssets = text !== undefined || !!attempt.assetIds?.length && attempt.assetIds.length === t.outputAssetIds.length && attempt.assetIds.every(id => t.outputAssetIds.includes(id));
      const outputCurrent = available && !retired && sameAssets && !!attempt.outputFingerprint && t.outputFingerprint === attempt.outputFingerprint && !!node && agentFingerprint(Object.fromEntries(Object.entries(node.data).filter(([key]) => ['text', 'result', 'results', 'resultUrl', 'resultUrls', 'videoResults', 'textOut', 'picked'].includes(key)))) === attempt.outputFingerprint;
      // 旧版位于详细记录，保留原稿短标题与版号，避免作品短名合并后无法区分。
      const result: AgentRunResultView = { id: (text === undefined ? 'media:' : 'text:') + t.id + (retired ? ':' + attempt.id : ''), kind: text === undefined ? 'media' : 'text', title: retired ? `${agentTaskDisplayTitle(t)} · 第 ${index + 1} 版` : agentTaskDisplayTitle(t, {}, titleContext), goal: t.goal, nodeId: t.nodeId, taskId: t.id, ...(text !== undefined ? { text: displayText, ...(displayText !== text ? { rawText: text } : {}) } : {}), ...(media ? { previewSrc: media.src, previewKind: media.kind } : {}), ...(size ? { dimensions: size } : {}), review: reviewLabel, available, locationNote: available ? retired ? '定位原任务节点，节点可能已显示新版；旧版内容保留在账本中' : text === undefined ? '定位现有媒体节点' : '定位现有正文节点' : '节点缺失、来源已变或已切换画布，待核对', ...(retired ? { overview: false, versionNote: superseded ? `已被第 ${latest!.index + 1} 版替换` : '已标作废' } : {}) };
      result.outputCurrent = outputCurrent;
      (retired ? oldVersions : results).push(result);
    }
  }
  if (!dispositionIssue) for (const t of active.filter(t => isAgentDerivedKind(t.kind))) {
    const a = t.attempts[t.attempts.length - 1], node = nodes.get(t.nodeId), d = a?.derived;
    if (!a || a.status !== 'done' || !d || !['succeeded', 'needs_review'].includes(t.status)) continue;
    const available = sameBoard && !!node && node.type === agentTaskNodeKind(t.kind) && t.outputFingerprint === a.outputFingerprint && agentDerivedNodeOutputFingerprint(node.data) === a.outputFingerprint;
    const proof = d.assets[0], passed = !!agentDerivedEvidenceCurrent(run, t), dimensions = proof?.width && proof.height ? `${proof.width}×${proof.height}` : undefined;
    results.push({ id: 'derived:' + t.id, kind: 'derived', taskId: t.id, title: agentTaskDisplayTitle(t, { width: proof?.width, height: proof?.height, pathCount: d.objects ?? (available ? node.data.pathCount : undefined) }), goal: t.goal, nodeId: t.nodeId, available,
      ...(available && typeof (node.data.resultUrl ?? node.data.result) === 'string' ? { previewSrc: t.kind === 'vectorize' && typeof node.data.svg === 'string' ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(node.data.svg) : String(node.data.resultUrl ?? node.data.result), previewKind: proof?.kind === 'audio' ? 'audio' as const : proof?.kind === 'video' ? 'video' as const : 'image' as const } : {}), dimensions,
      review: `${d.costClass === 'paid' ? '按所选模型计费' : d.costClass === 'chat' ? '对话模型辅助处理' : '免费本地'} · ${isAgentMultiStage(t.kind) ? String(node?.data.agentSummary ?? '按已确认步骤生成') : t.kind === 'audioGen' ? '音频生成' : t.kind === 'videoDub' ? '视频配音' : t.kind === 'sceneComposite' ? '人工合成' : t.kind === 'imageEdit' ? String(node?.data.agentSummary ?? '图片处理') : t.kind === 'vectorize' ? '智能矢量 SVG' : '放大 · ' + d.engine}${dimensions ? ' · ' + dimensions : ''} · ${passed ? '确定性校验记录通过' : '待核对：' + d.checks.filter(q => !q.passed).map(q => q.evidence).join('；')}`,
      outputCurrent: available,
      locationNote: available ? '定位现有派生节点；预览与定位不触发重跑' : '原节点缺失或已切换画布，待核对' });
  }
  for (const tool of g?.toolReceipts ?? []) {
    if (tool.tool === 'assets.reuse') {
      try {
        const receipt = readReusedAssetReceipt(run, tool.id), node = nodes.get(receipt.nodeId), available = sameBoard && !!node && node.type === (receipt.kind === 'text' ? 'prompt' : 'image');
        const media = available && node && receipt.kind !== 'text' ? nodePreviewMedia(node) : null;
        results.push({ id: 'reuse:' + tool.id, kind: 'reuse', title: receipt.kind === 'text' ? '复用文本' : '复用图片', nodeId: receipt.nodeId, ...(media ? { previewSrc: media.src, previewKind: media.kind } : {}), review: '真实原样复用记录；当前来源未重新核验', available, locationNote: available ? '定位现有复用节点' : '节点缺失、类型变化或已切换画布，待核对' });
      } catch { /* 不采用未知、错误归属或无完整绑定的工具回执。 */ }
    }
    if (tool.tool !== 'canvas.arrange' || tool.status !== 'done' || tool.result?.kind !== 'done') continue;
    const outcome = tool.result.data as any;
    if (outcome?.satisfied === false && Array.isArray(outcome.unmet)) layoutStatus = '排版未应用：' + outcome.unmet.filter((v: unknown) => typeof v === 'string').join('；');
    else if (tool.args.operation === 'preview' && typeof outcome?.handle === 'string') layoutStatus = '排版预览已生成，等待应用';
    if (tool.args.operation !== 'apply') continue;
    const data = tool.result.data as any, p = data?.receipt;
    if (data?.applied === true && p?.schemaVersion === 1 && p.boardId === run.boardId && ['board', 'task', 'selection'].includes(p.scope) && (p.scope !== 'task' || p.runId === run.id) && Array.isArray(p.nodePositions) && p.nodePositions.every((n: any) => object(n) && typeof n.id === 'string' && Number.isFinite(n.x) && Number.isFinite(n.y))) layoutStatus = `排版记录：${data.preview ? '已一次预览并应用' : '已采用预览方案'}${Number.isInteger(data.moved) ? `；移动 ${data.moved} 个节点` : ''}`;
    if (data?.applied !== true || p?.schemaVersion !== 1 || p.boardId !== run.boardId || !['board', 'task'].includes(p.scope) || p.runId !== undefined && p.runId !== run.id || p.runId === undefined && p.sectionSource?.runId !== run.id || !Array.isArray(p.nodePositions) || !p.nodePositions.length || p.nodePositions.some((n: any) => !object(n) || typeof n.id !== 'string' || !Number.isFinite(n.x) || !Number.isFinite(n.y)) || !Array.isArray(p.sections) || p.sections.length > 100) continue;
    if (typeof p.sectionSource?.text === 'string') layoutStatus = `分区来源：${p.sectionSource.text}${Array.isArray(p.sectionSource.unmappedNodeIds) && p.sectionSource.unmappedNodeIds.length ? `；${p.sectionSource.unmappedNodeIds.length} 个未映射成果已归入「其他」` : ''}${Array.isArray(p.sectionSource.processNodeIds) && p.sectionSource.processNodeIds.length ? `；${p.sectionSource.processNodeIds.length} 个过程记录保留在成果分区外` : ''}${data.preview ? '；已一次预览并应用' : ''}`;
    const sectionPolicy = '原连线保留；分区按依赖分列，同列按原文顺序排列';
    if (typeof data.edgePolicy === 'string' && data.edgePolicy.startsWith(sectionPolicy)) layoutStatus += '；分区按连线排列，重复排版沿用分区' + data.edgePolicy.slice(sectionPolicy.length);
    for (const section of p.sections) {
      if (!object(section) || typeof section.groupId !== 'string' || !section.groupId || typeof section.title !== 'string' || !section.title || results.some(r => r.kind === 'section' && r.nodeId === section.groupId)) continue;
      const n = nodes.get(section.groupId), position = p.nodePositions.find((v: any) => v.id === section.groupId);
      if (!position) continue;
      const available = sameBoard && !!n && n.type === 'group' && n.data.title === section.title && n.position.x === position.x && n.position.y === position.y && n.parentId === position.parentId;
      results.push({ id: 'section:' + tool.id + ':' + section.groupId, kind: 'section', overview: section.category !== 'records' && section.category !== 'history', title: section.title, nodeId: section.groupId, review: p.scope === 'board' ? '真实整画布应用记录；当前来源未重新核验' : '真实本任务应用记录；当前来源未重新核验', available, locationNote: available ? '定位现有分区' : '分区缺失、已改名/移动或已切换画布，待核对' });
    }
  }
  const lastInvalid = g?.receipts.slice().reverse().find(r => ['invalid', 'unknown'].includes(r.status) && r.error);
  const lastToolFailure = g?.toolReceipts?.slice().reverse().find(r => r.status === 'blocked' && (r.result?.error || r.result?.reason));
  return { boardId: run.boardId, delivered, stats: { active: active.length, disposed: disposed.size, activeDone: active.filter(t => t.status === 'succeeded').length }, plan: planRows(run, board, disposed), dispositionIssue, requirements, ...(!validManifest && g ? { manifestNote: '尚无完整冻结交付清单，保留原任务记录' } : {}), snapshot, results, oldVersions, layoutStatus, lastIssue: g?.stopReason || lastInvalid?.error || lastToolFailure?.result?.error || lastToolFailure?.result?.reason };
}

/** 定位只取本次明确显示的真实结果，调用方仍须在点击时重取当前画布。 */
export function selectAgentRunResultNodes(view: AgentRunPresentation, board: BoardView, nodeId?: string): string[] {
  if (board.boardId !== view.boardId) return [];
  const present = new Set(board.nodes.map(n => n.id));
  return [...new Set((nodeId ? [...view.results, ...(view.oldVersions ?? [])] : view.results).filter(r => r.available && present.has(r.nodeId) && (nodeId ? r.nodeId === nodeId : r.overview !== false)).map(r => r.nodeId))];
}

