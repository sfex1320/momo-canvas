import {agentPlanningReceiptHasPendingResult} from './planningPolicy';
import type { AgentRuntimeRun, AppNode, AssetItem } from '../types';

export type AgentOutputIsolationTarget = { runId: string; taskId: string; oldAssetId: string; newAssetId: string; operation?: 'adopt-current' | 'complete-manual'; consumers?: unknown };
type Board = { activeId: string; nodes: readonly AppNode[]; edges: readonly { source: string; target: string }[] };
const terminal = new Set(['committed', 'abandoned']);
const recordFields = ['inputRebind', 'inputRebindBatch', 'assetReplacement', 'staticTextAdoption', 'seedUpdate', 'imageSizeUpdate', 'videoDurationUpdate', 'groupInputAdoption'] as const;
const id = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(v);
const requireProof = (v: unknown): void => { if (!v) throw Error('输出隔离证据不足'); };
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(v));

/** 只归一化本地路径及原asset URL的词法别名；真实文件/来源校验仍由原采用宿主负责。 */
function localPath(value: string): string | undefined {
  let s = value;
  const url = /^(?:https?:\/\/asset\.localhost\/|asset:\/\/localhost\/|file:\/\/\/)(.*)$/i.exec(s);
  if (url) { try { s = decodeURIComponent(url[1]); } catch { return; } }
  s = s.replace(/\\/g, '/');
  if (/^\/[a-z]:\//i.test(s)) s = s.slice(1);
  const windows = /^[a-z]:\//i.test(s), unc = /^\/\/[^/?]+\/[^/?]+/.test(s);
  if (!windows && !unc && !/^\/(?!\/)/.test(s) || /[\u0000-\u001f?#]|^\/\/[?.]\//.test(s)) return;
  const prefix = windows ? s.slice(0, 3) : unc ? s.match(/^\/\/[^/]+\/[^/]+\/?/)![0] : '/';
  const parts: string[] = [];
  for (const part of s.slice(prefix.length).split('/')) { if (!part || part === '.') continue; if (part === '..') { if (!parts.length) return; parts.pop(); } else parts.push(part); }
  const result = prefix.replace(/\/$/, '') + '/' + parts.join('/');
  return windows || unc ? result.toLowerCase() : result;
}
function ended(value: unknown): boolean {
  const seen = new Set<object>(); let current = value;
  while (current !== undefined) { if (!object(current) || seen.has(current) || seen.size >= 32 || !terminal.has(String(current.phase))) return false; seen.add(current); current = current.previous; }
  return true;
}
function quiet(run: AgentRuntimeRun, allowUnknown: boolean, ownReplacement?: unknown): boolean {
  if (!run.applied || run.applying || run.activeSince != null || ['running', 'planning'].includes(run.status) || run.directorBinding || run.designBinding) return false;
  if (recordFields.some(k => !(k === 'assetReplacement' && run[k] === ownReplacement && ownReplacement !== undefined) && !ended(run[k])) || run.outputConsumerReceipts?.some(p => !ended(p))) return false;
  if (run.planningReceipts?.some(p => agentPlanningReceiptHasPendingResult(run,p) || !Number.isFinite(p.finishedAt))) return false;
  return run.tasks.every(t => !t.textContract && !t.groupInputs && !t.contentReviewPending && !['running', 'queued'].includes(String(t.status)) && t.attempts.every(a =>
    a.status !== 'submitted' && (allowUnknown || a.status !== 'unknown') && !(a.status === 'unknown' && (a.providerJob || a.codexOriginalReceipt)) &&
    (a.contentReviews ?? []).every(v => v.status !== 'submitted' && (allowUnknown || v.status !== 'unknown'))));
}

/** 纯范围证明，不持久化豁免、不授权执行；任何缺失/复杂证据均返回空集合。 */
export function isolatedCanceledOutputRuns(board: Board, runs: readonly AgentRuntimeRun[], assets: readonly AssetItem[], target: AgentOutputIsolationTarget): ReadonlySet<string> {
  const none = new Set<string>();
  try {
    requireProof(id(board.activeId) && Array.isArray(board.nodes) && Array.isArray(board.edges) && Array.isArray(runs) && Array.isArray(assets));
    requireProof(board.nodes.length <= 8192 && runs.length <= 200 && assets.length <= 20000 && target && target.operation === undefined && target.consumers === undefined);
    const index = <T extends { id: string }>(rows: readonly T[]) => { const m = new Map<string, T>(); for (const r of rows) { requireProof(r && id(r.id) && !m.has(r.id)); m.set(r.id, r); } return m; };
    const nodes = index(board.nodes), allRuns = index(runs), allAssets = index(assets), graph = new Map<string, Set<string>>(), unsafe = new Set<string>(), refs = new Map<string, Set<string>>();
    const vertex = (key: string) => { if (!graph.has(key)) graph.set(key, new Set()); return key; };
    const link = (a: string, b: string) => { vertex(a); vertex(b); graph.get(a)!.add(b); graph.get(b)!.add(a); };
    // 冻结资产追溯自己的输入；历史派生成品没有对原文件的反向实时写权限。
    const lineage = (consumer: string, input: string) => { vertex(consumer); vertex(input); graph.get(consumer)!.add(input); };
    const register = (key: string, value: string) => { vertex(value); if (!refs.has(key)) refs.set(key, new Set()); refs.get(key)!.add(value); };
    for (const n of board.nodes) register(n.id, 'n:' + n.id);
    for (const r of runs) register(r.id, 'r:' + r.id);
    for (const a of assets) register(a.id, 'a:' + a.id);
    const directed = new Map<string, Set<string>>(board.nodes.map(n => [n.id, new Set()]));
    for (const e of board.edges) { requireProof(nodes.has(e.source) && nodes.has(e.target) && e.source !== e.target); link('n:' + e.source, 'n:' + e.target); directed.get(e.source)!.add(e.target); }
    for (const n of board.nodes) if (n.parentId) { requireProof(nodes.get(n.parentId)?.type === 'group'); link('n:' + n.id, 'n:' + n.parentId); directed.get(n.id)!.add(n.parentId); }
    const done = new Set<string>(), visiting = new Set<string>();
    const acyclic = (key: string) => { requireProof(!visiting.has(key)); if (done.has(key)) return; visiting.add(key); for (const next of directed.get(key)!) acyclic(next); visiting.delete(key); done.add(key); };
    for (const n of board.nodes) acyclic(n.id);
    const ownership = new Map<string, string>();
    for (const r of runs) {
      requireProof(id(r.boardId) && Array.isArray(r.tasks)); if (r.boardId !== board.activeId) { unsafe.add('r:' + r.id); continue; }
      requireProof(r.tasks.length <= 32); const tasks = index(r.tasks);
      for (const t of r.tasks) {
        requireProof(id(t.nodeId) && !ownership.has(t.nodeId) && Array.isArray(t.inputs) && Array.isArray(t.dependsOn) && Array.isArray(t.outputAssetIds) && Array.isArray(t.attempts));
        if (!nodes.has(t.nodeId)) {
          const draft = r.applied === false && r.status === 'waiting_approval' && !r.applying && r.activeSince == null && !r.directorBinding && !r.designBinding && recordFields.every(k => ended(r[k])) && !(r.outputConsumerReceipts ?? []).some(p => !ended(p)) && !(r.planningReceipts ?? []).some(p => !['accepted', 'invalid', 'unsubmitted'].includes(p.status) || !Number.isFinite(p.finishedAt)) &&
            r.tasks.every(p => id(p.nodeId) && !nodes.has(p.nodeId) && Array.isArray(p.inputs) && p.inputs.length === 0 && Array.isArray(p.dependsOn) && p.dependsOn.length === 0 && Array.isArray(p.attempts) && p.attempts.length === 0 && Array.isArray(p.outputAssetIds) && p.outputAssetIds.length === 0 && !p.groupInputs && !p.contentReviewPending);
          requireProof(draft); register(t.nodeId, 'n:' + t.nodeId); unsafe.add('n:' + t.nodeId); unsafe.add('r:' + r.id);
        } else requireProof(nodes.get(t.nodeId)!.type === t.kind);
        ownership.set(t.nodeId, r.id); link('r:' + r.id, 'n:' + t.nodeId);
        for (const dep of t.dependsOn) { requireProof(tasks.has(dep)); link('n:' + t.nodeId, 'n:' + tasks.get(dep)!.nodeId); }
        for (const input of t.inputs) { requireProof(nodes.has(input)); link('n:' + t.nodeId, 'n:' + input); }
        const ids = [...t.outputAssetIds, ...t.attempts.flatMap(a => a.assetIds ?? [])];
        for (const asset of ids) { requireProof(allAssets.has(asset)); link('n:' + t.nodeId, 'a:' + asset); }
      }
    }
    for (const a of assets) {
      const key = 'a:' + a.id, path = typeof a.path === 'string' ? localPath(a.path) : undefined;
      if (path) link(key, 'p:' + path); else unsafe.add(key);
      if (a.nodeId && nodes.has(a.nodeId)) { link(key, 'n:' + a.nodeId); if (a.boardId && a.boardId !== board.activeId) unsafe.add(key); }
      else if (a.boardId === board.activeId && a.nodeId) unsafe.add(key);
      if (a.agentRun) {
        const r = allRuns.get(a.agentRun.runId), t = r?.tasks.find(t => t.id === a.agentRun!.taskId);
        if (!r || !t || a.nodeId !== t.nodeId || a.boardId !== r.boardId) unsafe.add(key);
        if (r) link(key, 'r:' + r.id);
        for (const input of a.agentRun.inputAssetIds ?? []) { if (!allAssets.has(input)) unsafe.add(key); else lineage(key, 'a:' + input); }
      }
    }
    // 只遍历普通数据值，缓存共享子树；不序列化大图、不读取getter或调用toJSON。
    let budget = 200000, chars = 0; const cache = new WeakMap<object, Set<string>>(), walking = new WeakSet<object>();
    const dataRefs = (value: unknown): Set<string> => {
      requireProof(--budget >= 0); const found = new Set<string>();
      if (typeof value === 'string') {
        chars += value.length; requireProof(chars <= 8 * 1024 * 1024);
        for (const token of value.match(/[A-Za-z0-9_-]{1,256}/g) ?? []) for (const ref of refs.get(token) ?? []) found.add(ref);
        const p = localPath(value); if (p) found.add(vertex('p:' + p));
        else requireProof(!/^(?:[a-z]:[\\/]|\\\\|asset:\/\/|file:\/\/|https?:\/\/asset\.localhost\/)/i.test(value));
        return found;
      }
      if (value == null || typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value)) return found;
      if (typeof value === 'undefined') return found;
      requireProof(typeof value === 'object' && (Array.isArray(value) || object(value))); const v = value as object;
      requireProof(!walking.has(v)); const prior = cache.get(v); if (prior) return prior; walking.add(v);
      for (const key of Reflect.ownKeys(v)) { requireProof(typeof key === 'string'); for (const ref of dataRefs(key)) found.add(ref); const d = Object.getOwnPropertyDescriptor(v, key)!; requireProof('value' in d); for (const ref of dataRefs(d.value)) found.add(ref); }
      walking.delete(v); cache.set(v, found); return found;
    };
    for (const n of board.nodes) { requireProof(object(n.data)); for (const ref of dataRefs(n.data)) link('n:' + n.id, ref); }
    for (const r of runs.filter(r => r.boardId === board.activeId)) for (const t of r.tasks) { requireProof(object(t.data)); for (const ref of dataRefs(t.data)) link('n:' + t.nodeId, ref); }
    const closure = (start: string): Set<string> => { const seen = new Set([start]), queue = [start]; for (let i = 0; i < queue.length; i++) for (const next of graph.get(queue[i]) ?? []) if (!seen.has(next)) { seen.add(next); queue.push(next); } return seen; };
    const provable = (scope: Set<string>) => [...scope].every(key => {
      if (unsafe.has(key)) return false;
      if (key.startsWith('r:')) { const r = allRuns.get(key.slice(2))!; return r.boardId === board.activeId && !r.directorBinding && !r.designBinding && r.tasks.every(t => !t.textContract && !t.groupInputs && !t.contentReviewPending); }
      if (!key.startsWith('n:')) return true;
      const n = nodes.get(key.slice(2))!; if (!n || !['prompt', 'note', 'llmText', 'image', 'imageGen', 'videoGen', 'comfy', 'group'].includes(n.type!) || ['running', 'queued'].includes(String(n.data.status))) return false;
      return n.type !== 'group' || Object.keys(n.data).every(k => ['status', 'title', 'error'].includes(k));
    });
    const owner = allRuns.get(target.runId), task = owner?.tasks.find(t => t.id === target.taskId), old = allAssets.get(target.oldAssetId), next = allAssets.get(target.newAssetId);
    const sameIds = (a: unknown, b: unknown) => a === undefined && b === undefined || Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]);
    const sameMedia = (proof: unknown, a: AssetItem) => {
      if (!object(proof) || proof.id !== a.id || proof.path !== a.path || proof.kind !== a.kind || proof.boardId !== a.boardId || proof.nodeId !== a.nodeId) return false;
      const p = proof.agentRun; if (p === undefined || a.agentRun === undefined) return p === a.agentRun;
      return object(p) && (['runId', 'taskId', 'attemptId', 'version'] as const).every(k => p[k] === a.agentRun![k]) && sameIds(p.inputAssetIds, a.agentRun.inputAssetIds);
    };
    const record = owner?.assetReplacement;
    // 只认可原单目标记录的精确生命周期；全记录/SHA/输出CAS仍由原replacer校验。
    const matching = !!record && !!task && !!old && !!next && record.schemaVersion === 1 && id(record.id) && record.runId === target.runId && record.boardId === board.activeId && record.taskId === target.taskId && record.targetNodeId === task.nodeId && record.operation === undefined && record.sharedOutput === undefined && record.manualCompletion === undefined &&
      ['prepared', 'output_applied', 'board_saved', 'committed'].includes(record.phase) && Number.isSafeInteger(record.baseRevision) && record.baseRevision > 0 && owner!.revision === record.baseRevision + (record.phase === 'committed' ? 1 : 0) && ended(record.previous) && sameMedia(record.oldAsset, old) && sameMedia(record.newAsset, next) &&
      Array.isArray(record.beforeOutputAssetIds) && new Set(record.beforeOutputAssetIds).size === record.beforeOutputAssetIds.length && record.beforeOutputAssetIds.includes(old.id) && !record.beforeOutputAssetIds.includes(next.id) && sameIds(record.afterOutputAssetIds, record.beforeOutputAssetIds.map(v => v === old.id ? next.id : v)) && sameIds(task.outputAssetIds, record.phase === 'committed' ? record.afterOutputAssetIds : record.beforeOutputAssetIds);
    const ownReplacement = matching ? record : undefined;
    requireProof(owner && owner.boardId === board.activeId && quiet(owner, false, ownReplacement) && !['canceled', 'planning', 'running'].includes(owner.status) && task?.status === 'succeeded' && ['imageGen', 'videoGen', 'comfy'].includes(task.kind) && old && next && old.id !== next.id && old.kind === next.kind && ['image', 'video'].includes(old.kind) && (task.outputAssetIds.includes(old.id) || matching && record!.phase === 'committed'));
    const stableAsset = (a: AssetItem) => {
      if (a.deletedAt || a.boardId !== board.activeId || !localPath(a.path) || !Number.isSafeInteger(a.size) || a.size <= 0) return false;
      const claims = runs.flatMap(r => r.tasks.filter(t => t.outputAssetIds.includes(a.id)).map(t => ({ r, t })));
      if (!a.agentRun) return claims.every(c => c.r === owner && c.t === task) && a.source === 'import';
      const p = a.agentRun, r = allRuns.get(p.runId), t = r?.tasks.find(t => t.id === p.taskId), attempt = t?.attempts.filter(v => v.id === p.attemptId);
      return !!r && quiet(r, false, r === owner ? ownReplacement : undefined) && !['canceled', 'planning', 'running'].includes(r.status) && !!t && ['succeeded', 'failed'].includes(t.status) && a.nodeId === t.nodeId && r.boardId === a.boardId && claims.every(c => c.r === r && c.t === t || c.r === owner && c.t === task) && attempt?.length === 1 && attempt[0].status === 'done' && !!attempt[0].assetIds?.includes(a.id);
    };
    requireProof(stableAsset(old!) && stableAsset(next!));
    link('r:' + owner!.id, 'a:' + old!.id); link('r:' + owner!.id, 'a:' + next!.id);
    const protectedScope = closure('r:' + owner!.id); requireProof(provable(protectedScope));
    const result = new Set<string>();
    for (const r of runs) {
      if (r.id === owner!.id || r.boardId !== board.activeId || r.status !== 'canceled' || !quiet(r, true) || !r.tasks.some(t => t.attempts.some(a => a.status === 'unknown' || a.contentReviews?.some(v => v.status === 'unknown')))) continue;
      const scope = closure('r:' + r.id); if (provable(scope) && ![...scope].some(k => protectedScope.has(k))) result.add(r.id);
    }
    return result;
  } catch { return none; }
}
