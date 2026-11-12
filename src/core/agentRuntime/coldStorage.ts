import type { AgentRuntimeRun } from "../types";
import type { LoadResult } from "../persist";
import type { AgentLedgerBoards } from "./boardLedger";

export const AGENT_COLD_INDEX_FILE = "agent-runtime-archive.json";
const INDEX_BACKUP = "agent-runtime-archive.backup.json";
const HOT_FILE = "agent-runtime.json";
const ORPHAN_SWEEP_VERSION = 1;
type Claims = { nodeOwners: string[]; codexRecords: string[]; codexTurns: string[]; imageRequestIds: string[] };
const claimKeys = ["nodeOwners", "codexRecords", "codexTurns", "imageRequestIds"] as const;
type Row = { id: string; revision: number; claims: Claims };
type Entry = { file: string; deleted: boolean; runs: Row[] };
type Index = { schemaVersion: 1; migrated: boolean; boards: Record<string, Entry>; preColdBackupFile?: string; preOrphanBackupFile?: string; orphanSweepVersion?: 1; pending?: { boardId: string; entry: Entry }; hotWrite?: { beforeHash: string; afterHash: string } };
type Payload = { schemaVersion: 1; boardId: string; deleted: boolean; runs: { id: string; revision: number; json: string }[] };
export type AgentColdStoragePort = {
  load(file: string): Promise<LoadResult<unknown>>;
  save(file: string, value: unknown): Promise<void>;
  release?(file: string): Promise<void>;
  log?(message: string): void;
  now?(): number;
  validate?(runs: AgentRuntimeRun[]): void;
};

// 原生存储会重排对象键。先固定键序，再比较 JSON 字节串；不改字段、数组顺序或内容。
function ordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ordered);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, item]) => [key, ordered(item)]));
}
export const serializeAgentRun = (run: AgentRuntimeRun): string => JSON.stringify(ordered(run));
const bytes = (value: unknown) => JSON.stringify(ordered(value));
async function digest(value: unknown): Promise<string> {
  const hash = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(bytes(value)));
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
}
const emptyIndex = (): Index => ({ schemaVersion: 1, migrated: false, boards: {} });
const fileFor = (boardId: string, slot: "a" | "b") => `agent-runtime-archive-board-${encodeURIComponent(boardId)}-${slot}.json`;
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
function claimsFor(run: AgentRuntimeRun): Claims {
  const attempts = run.tasks.flatMap(task => task.attempts);
  return {
    nodeOwners: run.tasks.map(task => `${run.boardId}:${task.nodeId}`),
    codexRecords: attempts.flatMap(attempt => attempt.codexOriginalReceipt ? [attempt.codexOriginalReceipt.recordId] : []),
    codexTurns: attempts.flatMap(attempt => { const receipt = attempt.codexOriginalReceipt; return receipt?.threadId && receipt.turnId ? [JSON.stringify([receipt.threadId, receipt.turnId])] : []; }),
    imageRequestIds: attempts.flatMap(attempt => (attempt.imageRequests ?? []).map(request => request.id)),
  };
}
function rowFor(run: AgentRuntimeRun): Row { return { id: run.id, revision: run.revision, claims: claimsFor(run) }; }
function validateEntry(boardId: string, entry: unknown): asserts entry is Entry {
  if (!object(entry) || ![fileFor(boardId, "a"), fileFor(boardId, "b")].includes(String(entry.file)) || typeof entry.deleted !== "boolean" || !Array.isArray(entry.runs)) throw Error("收起的任务清单无效，原文件已保留");
  const ids = new Set<string>();
  for (const row of entry.runs) {
    if (!object(row) || typeof row.id !== "string" || !row.id || !Number.isSafeInteger(row.revision) || Number(row.revision) < 0 || ids.has(row.id)) throw Error("收起的任务清单重复或无效，原文件已保留");
    const claims = row.claims;
    if (!object(claims) || claimKeys.some(key => !Array.isArray(claims[key]) || (claims[key] as unknown[]).some(value => typeof value !== "string" || !value) || new Set(claims[key] as string[]).size !== (claims[key] as string[]).length)) throw Error("收起的任务归属清单无效，原文件已保留");
    ids.add(row.id);
  }
}
function validateIndex(value: unknown): asserts value is Index {
  if (!object(value) || value.schemaVersion !== 1 || typeof value.migrated !== "boolean" || !object(value.boards)) throw Error("收起的任务清单读取待核对，原文件已保留");
  if (value.orphanSweepVersion !== undefined && value.orphanSweepVersion !== ORPHAN_SWEEP_VERSION) throw Error("任务整理版本读取待核对，原文件已保留");
  if (value.preOrphanBackupFile !== undefined && (typeof value.preOrphanBackupFile !== "string" || !/^agent-runtime\.pre-orphan-[\dTZ-]+\.json$/.test(value.preOrphanBackupFile))) throw Error("任务整理前的备份名称无效，原文件已保留");
  const ids = new Set<string>();
  const used = Object.fromEntries(claimKeys.map(key => [key, new Set<string>()])) as Record<typeof claimKeys[number], Set<string>>;
  for (const [boardId, entry] of Object.entries(value.boards)) {
    validateEntry(boardId, entry);
    for (const row of entry.runs) {
      if (ids.has(row.id)) throw Error("收起的任务在多个画布重复，原文件已保留"); ids.add(row.id);
      for (const key of claimKeys) for (const claim of row.claims[key]) {
        if (used[key].has(claim)) throw Error("收起的任务存在重复归属，原文件已保留"); used[key].add(claim);
      }
    }
  }
  if (value.pending !== undefined) {
    if (!object(value.pending) || typeof value.pending.boardId !== "string") throw Error("任务收起进度读取待核对，原文件已保留");
    validateEntry(value.pending.boardId, value.pending.entry);
  }
  if (value.hotWrite !== undefined && (!object(value.hotWrite) || !/^[a-f0-9]{64}$/.test(String(value.hotWrite.beforeHash)) || !/^[a-f0-9]{64}$/.test(String(value.hotWrite.afterHash)))) throw Error("任务保存进度读取待核对，原文件已保留");
}

/** 专用迁移通道：目的地保存并重新读取一致以后，才允许清理来源。 */
export function createAgentColdStorage(port: AgentColdStoragePort) {
  let index: Index = emptyIndex();
  const log = (message: string) => { port.log?.(`[Agent 任务记录] ${message}`); };
  const now = () => port.now?.() ?? Date.now();
  async function read(file: string): Promise<unknown | null> {
    try {
      const result = await port.load(file);
      if (!result.ok) { log(`读取 ${file} 失败：${result.reason}`); throw Error("任务记录读取失败，原记录已保留，请稍后重试"); }
      return result.value;
    } finally { await port.release?.(file); }
  }
  async function write(file: string, value: unknown): Promise<void> {
    try {
      await port.save(file, value);
      const saved = await read(file);
      if (bytes(saved) !== bytes(value)) { log(`保存后读回不一致：${file}`); throw Error("任务记录保存后核对不一致，原记录尚未移除"); }
    } finally { await port.release?.(file); }
  }
  async function readIndex(): Promise<void> {
    let failure: unknown;
    try {
      const raw = await read(AGENT_COLD_INDEX_FILE);
      if (raw !== null) { validateIndex(raw); index = raw; return; }
    } catch (error) { failure = error; }
    const backup = await read(INDEX_BACKUP);
    if (backup === null) { if (failure) throw failure; index = emptyIndex(); return; }
    validateIndex(backup);
    // 主索引缺失和读坏一样，不能误当成从未有过冷记录。
    index = backup;
    log("索引读取失败，已从上次保存的索引恢复；原文件未覆盖");
  }
  async function saveIndex(next: Index): Promise<void> {
    validateIndex(next);
    await write(INDEX_BACKUP, index);
    await write(AGENT_COLD_INDEX_FILE, next);
    index = next;
  }
  async function saveUpgradeBackup(hot: AgentRuntimeRun[], kind: "cold" | "orphan"): Promise<string> {
    const date = new Date(now()).toISOString().replace(/[:.]/g, "-");
    // 独立于日常滚动备份；同名异内容另存，中断重试不能覆盖完整原记录。
    const base = `agent-runtime.pre-${kind}-${date}`;
    let file = `${base}.json`, suffix = 0, existing = await read(file);
    while (existing !== null && bytes(existing) !== bytes(hot)) { file = `${base}-${++suffix}.json`; existing = await read(file); }
    if (existing === null) await write(file, hot);
    return file;
  }
  async function payload(boardId: string, entry: Entry, allowMissing = false): Promise<Payload | null> {
    const raw = await read(entry.file);
    if (raw === null && allowMissing) return null;
    if (!object(raw) || raw.schemaVersion !== 1 || raw.boardId !== boardId || raw.deleted !== entry.deleted || !Array.isArray(raw.runs) || raw.runs.length !== entry.runs.length) throw Error("收起的任务记录与清单不一致，原记录已保留");
    const ids = new Set<string>();
    for (const row of raw.runs) {
      if (!object(row) || typeof row.json !== "string") throw Error("收起的任务内容无效，原记录已保留");
      const run = JSON.parse(row.json) as AgentRuntimeRun;
      if (!run || run.id !== row.id || run.boardId !== boardId || run.revision !== row.revision || ids.has(run.id) || !entry.runs.some(r => r.id === run.id && r.revision === run.revision)) throw Error("收起的任务身份或版本不一致，原记录已保留");
      if (bytes(claimsFor(run)) !== bytes(entry.runs.find(r => r.id === run.id)!.claims)) throw Error("收起的任务归属与清单不一致，原记录已保留");
      ids.add(run.id);
    }
    return raw as Payload;
  }
  async function conflict(hot: AgentRuntimeRun, cold: Payload["runs"][number], boardId: string): Promise<never> {
    const evidence = { schemaVersion: 1, boardId, runId: hot.id, hotRevision: hot.revision, coldRevision: cold.revision, hotJson: serializeAgentRun(hot), coldJson: cold.json };
    const base = `agent-runtime-conflict-${now()}-${encodeURIComponent(hot.id)}`;
    let file = `${base}.json`, suffix = 0, existing = await read(file);
    while (existing !== null && bytes(existing) !== bytes(evidence)) { file = `${base}-${++suffix}.json`; existing = await read(file); }
    if (existing === null) await write(file, evidence);
    log(`任务 ${hot.id} 的两份内容不同（版本 ${hot.revision}/${cold.revision}），双份证据：${file}`);
    throw Error("任务记录的两份内容不同，已保留两份详细记录，请先核对后再恢复画布");
  }
  async function same(hot: AgentRuntimeRun, cold: Payload["runs"][number], boardId: string): Promise<void> {
    // 同版本也必须逐字节相同；不同版本绝不静默覆盖或拼接。
    if (hot.boardId !== boardId || hot.revision !== cold.revision || serializeAgentRun(hot) !== cold.json) await conflict(hot, cold, boardId);
  }
  async function writeHot(previous: AgentRuntimeRun[], next: AgentRuntimeRun[]): Promise<void> {
    port.validate?.(next);
    await write("agent-runtime.backup.json", previous);
    // 证明只属于本次专用迁移；普通保存失败不能借此覆盖无法核对的热文件。
    await saveIndex({ ...index, hotWrite: { beforeHash: await digest(previous), afterHash: await digest(next) } });
    await write(HOT_FILE, next);
    const finished = { ...index }; delete finished.hotWrite;
    await saveIndex(finished);
  }
  async function settleHotWrite(hot: AgentRuntimeRun[]): Promise<void> {
    if (!index.hotWrite) return;
    const hash = await digest(hot);
    if (![index.hotWrite.beforeHash, index.hotWrite.afterHash].includes(hash)) throw Error("上次任务保存的两份内容不同，当前记录和备份均已保留，请先核对");
    const finished = { ...index }; delete finished.hotWrite;
    await saveIndex(finished);
    log("已核对上次中断时的任务保存内容，继续按画布归属整理");
  }
  async function recoverHotBackup(): Promise<AgentRuntimeRun[] | undefined> {
    await readIndex();
    if (!index.hotWrite) return;
    const saved = await read("agent-runtime.backup.json");
    if (!Array.isArray(saved) || await digest(saved) !== index.hotWrite.beforeHash) throw Error("上次任务备份的内容未能核对，原文件已保留");
    port.validate?.(saved);
    await write(HOT_FILE, saved);
    log("已凭上次任务迁移证明找回完整备份，花费和调用记录保留");
    return saved;
  }
  async function settlePending(hot: AgentRuntimeRun[]): Promise<void> {
    const pending = index.pending;
    if (!pending) return;
    const destination = await payload(pending.boardId, pending.entry, true);
    const next = { ...index }; delete next.pending;
    if (destination) {
      for (const row of destination.runs) {
        const source = hot.find(r => r.id === row.id);
        if (source) await same(source, row, pending.boardId);
      }
      next.boards = { ...index.boards, [pending.boardId]: pending.entry };
      log(`已找回上次已保存、尚未完成收起的 ${destination.runs.length} 个任务`);
    } else {
      const old = index.boards[pending.boardId];
      if (pending.entry.runs.some(r => !hot.some(h => h.id === r.id && h.revision === r.revision) && !old?.runs.some(h => h.id === r.id && h.revision === r.revision))) throw Error("任务收起尚未完成且来源待核对，原文件已保留");
      log("上次收起尚未写入目的文件，继续保留来源记录");
    }
    await saveIndex(next);
  }
  async function archive(hot: AgentRuntimeRun[], boardId: string, deleted = false): Promise<AgentRuntimeRun[]> {
    await readIndex(); await settleHotWrite(hot); await settlePending(hot);
    const source = hot.filter(r => r.boardId === boardId), old = index.boards[boardId];
    if (!source.length && (!old || old.deleted === deleted)) return hot;
    const oldPayload = old ? await payload(boardId, old) : null;
    const rows = oldPayload?.runs.slice() ?? [];
    for (const run of source) {
      const existing = rows.find(r => r.id === run.id);
      if (existing) await same(run, existing, boardId);
      else rows.push({ id: run.id, revision: run.revision, json: serializeAgentRun(run) });
    }
    if (!rows.length) return hot;
    port.validate?.(rows.map(r => JSON.parse(r.json) as AgentRuntimeRun));
    // 两个轮换文件保证写入中断时，不覆盖唯一的旧记录。
    const file = old?.file === fileFor(boardId, "a") ? fileFor(boardId, "b") : fileFor(boardId, "a");
    const entry: Entry = { file, deleted, runs: rows.map(row => rowFor(JSON.parse(row.json) as AgentRuntimeRun)) };
    await saveIndex({ ...index, pending: { boardId, entry } });
    await write(file, { schemaVersion: 1, boardId, deleted, runs: rows } satisfies Payload);
    const nextIndex = { ...index, boards: { ...index.boards, [boardId]: entry } }; delete nextIndex.pending;
    await saveIndex(nextIndex);
    const next = hot.filter(r => r.boardId !== boardId);
    if (source.length) await writeHot(hot, next);
    log(`${boardId} 的 ${rows.length} 个任务已收起${deleted ? "，画布已彻底删除，花费和调用记录保留" : ""}`);
    return next;
  }
  async function restore(hot: AgentRuntimeRun[], boardId: string): Promise<AgentRuntimeRun[]> {
    await readIndex(); await settleHotWrite(hot); await settlePending(hot);
    const entry = index.boards[boardId];
    if (!entry) return hot;
    if (entry.deleted) throw Error("该任务所在画布已彻底删除，花费和调用记录仍已保留");
    const saved = (await payload(boardId, entry))!, next = hot.slice();
    for (const row of saved.runs) {
      const existing = next.find(r => r.id === row.id);
      if (existing) { await same(existing, row, boardId); log(`任务 ${row.id}（版本 ${row.revision}）两份内容一致，保留打开画布中的一份`); }
      else next.push(JSON.parse(row.json) as AgentRuntimeRun);
    }
    await writeHot(hot, next);
    // 先确认热文件，再移除冷索引；中断在两者都有时仍可核对恢复。
    const boards = { ...index.boards }; delete boards[boardId];
    await saveIndex({ ...index, boards });
    // 清空已恢复的内容，不让原生 store 或浏览器冷文件继续持有第二份任务。
    try { await write(entry.file, { schemaVersion: 1, boardId, deleted: false, runs: [] } satisfies Payload); }
    catch { log("任务已恢复；旧文件的空内容清理未完成，恢复结果和原记录均已保存"); }
    log(`${boardId} 的 ${saved.runs.length} 个任务已随画布恢复`);
    return next;
  }
  async function initialize(hot: AgentRuntimeRun[], boards?: AgentLedgerBoards): Promise<AgentRuntimeRun[]> {
    // 未装配画布宿主的独立账本调用保持旧行为；生产入口总是在画布初始化后装配。
    if (!boards) return hot;
    if (boards.protected) { log("画布处于保护模式，任务记录未迁移"); return hot; }
    await readIndex();
    await settleHotWrite(hot);
    const sweepPending = index.orphanSweepVersion !== ORPHAN_SWEEP_VERSION;
    if (!index.migrated && !index.preColdBackupFile) {
      const file = await saveUpgradeBackup(hot, "cold");
      await saveIndex({ ...index, preColdBackupFile: file });
      log(`首次整理前已保存原任务记录：${file}`);
    } else if (index.migrated && sweepPending && !index.preOrphanBackupFile) {
      const file = await saveUpgradeBackup(hot, "orphan");
      // 引用先落盘，后续哪张画布迁移中断都沿用同一份完整备份。
      await saveIndex({ ...index, preOrphanBackupFile: file });
      log(`补充检查前已保存原任务记录：${file}`);
    }
    await settlePending(hot);
    const open = new Set(boards.openBoardIds), closed = new Set(boards.archivedBoardIds);
    let next = hot;
    // 只读涉及恢复或双份记录的冷文件，其他已关闭画布只保留轻量索引。
    for (const boardId of Object.keys(index.boards)) {
      // 不能只按 boardId 找双份；热记录的归属变化本身也可能是冲突证据。
      const entry = index.boards[boardId], duplicates = entry.runs.some(row => next.some(r => r.id === row.id));
      if (duplicates) {
        const saved = (await payload(boardId, entry))!;
        for (const row of saved.runs) { const source = next.find(r => r.id === row.id); if (source) await same(source, row, boardId); }
      }
      if (open.has(boardId)) next = await restore(next, boardId);
      else if (next.some(r => r.boardId === boardId) || !closed.has(boardId) && !index.boards[boardId].deleted) next = await archive(next, boardId, !closed.has(boardId));
    }
    const boardIds = [...new Set(next.filter(r => !open.has(r.boardId)).map(r => r.boardId))];
    // 历史之外的画布也要移出热文件，并保留已删除标记；每次启动的中断核对不受版本标记影响。
    for (const boardId of boardIds) next = await archive(next, boardId, !closed.has(boardId));
    if (!index.migrated || sweepPending) {
      // 必须等全部目的文件读回及热记录移除成功，才能记本版检查完成。
      await saveIndex({ ...index, migrated: true, orphanSweepVersion: ORPHAN_SWEEP_VERSION });
      const deletedRuns = Object.values(index.boards).filter(entry => entry.deleted).reduce((sum, entry) => sum + entry.runs.length, 0);
      log(`画布任务整理完成：已删除画布共保留 ${deletedRuns} 个任务的详细记录，花费和调用记录保留`);
    }
    return next;
  }
  return {
    initialize, archive, restore, recoverHotBackup,
    /** 开发诊断只聚合轻量索引，不读取已收起的任务正文。 */
    diagnostics: () => {
      const entries = Object.values(index.boards), deleted = entries.filter(entry => entry.deleted);
      return { orphanSweepVersion: index.orphanSweepVersion ?? 0, archivedBoards: entries.length, archivedRuns: entries.reduce((sum, entry) => sum + entry.runs.length, 0), deletedBoards: deleted.length, deletedRuns: deleted.reduce((sum, entry) => sum + entry.runs.length, 0) };
    },
    counts: (): Record<string, number> => Object.fromEntries(Object.entries(index.boards).map(([id, entry]) => [id, entry.runs.length])),
    findClosedRun: (id: string): string | undefined => Object.entries(index.boards).find(([, entry]) => entry.runs.some(r => r.id === id))?.[0],
    runBoards: (): Record<string, string> => Object.fromEntries(Object.entries(index.boards).flatMap(([boardId, entry]) => entry.runs.map(row => [row.id, boardId]))),
    /** 只读轻量归属清单，保留跨冷热集合的原节点、原调用和请求 ID 唯一性。 */
    assertHotClaims(runs: AgentRuntimeRun[]): void {
      const archived = Object.values(index.boards).flatMap(entry => entry.runs);
      const ids = new Set(archived.map(row => row.id));
      const reserved = Object.fromEntries(claimKeys.map(key => [key, new Set(archived.flatMap(row => row.claims[key]))])) as Record<typeof claimKeys[number], Set<string>>;
      for (const run of runs) {
        if (ids.has(run.id)) throw Error("该任务所在画布已关闭，恢复画布后可查看");
        const claims = claimsFor(run);
        if (claims.nodeOwners.some(value => reserved.nodeOwners.has(value))) throw Error("多个自主任务不能认领同一画布节点");
        if (claims.codexRecords.some(value => reserved.codexRecords.has(value)) || claims.codexTurns.some(value => reserved.codexTurns.has(value))) throw Error("同一原Codex记录/turn被多个attempt重复认领");
        if (claims.imageRequestIds.some(value => reserved.imageRequestIds.has(value))) throw Error("图片请求ID已由收起的任务保存，不能重复认领");
      }
    },
  };
}
