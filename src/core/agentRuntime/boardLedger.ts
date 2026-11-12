import { create } from "zustand";

/** 只含画布身份的桥接，避免任务存储反向依赖整个画布模块。 */
export type AgentLedgerBoards = { openBoardIds: string[]; archivedBoardIds: string[]; protected: boolean };
let boardSource: (() => Promise<AgentLedgerBoards>) | undefined;
export function configureAgentLedgerBoards(source: () => Promise<AgentLedgerBoards>): void { boardSource = source; }
export const readAgentLedgerBoards = () => boardSource?.();
export const useAgentRunArchives = create<{ counts: Record<string, number>; runBoards: Record<string, string> }>(() => ({ counts: {}, runBoards: {} }));
const settlers = new Set<(boardId: string) => Promise<void>>();
/** 只有已加载的运行宿主登记在途工作，冷存储模块不主动加载执行引擎。 */
export function registerAgentLedgerSettler(settle: (boardId: string) => Promise<void>): void { settlers.add(settle); }
export async function settleAgentLedgerBoard(boardId: string): Promise<void> { await Promise.all([...settlers].map(settle => settle(boardId))); }
export async function waitAgentLedgerIdle(idle: () => boolean): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!idle()) {
    if (Date.now() >= deadline) throw Error("该画布的任务正在停止，任务记录暂时保留，请稍后重试收起");
    await new Promise(resolve => setTimeout(resolve, 25));
  }
}
type AgentLedgerHost = {
  load(): Promise<void>;
  inspect(boardId: string): { count: number; unfinished: boolean };
  archive(boardId: string, deleted: boolean): Promise<void>;
  restore(boardId: string): Promise<void>;
};
let host: AgentLedgerHost | undefined;
let loadHost: (() => Promise<void>) | undefined;
export function configureAgentLedgerHost(value: AgentLedgerHost): void { host = value; }
export function configureAgentLedgerLoader(loader: () => Promise<void>): void { loadHost = loader; }
async function ledgerHost(): Promise<AgentLedgerHost> {
  if (!host) await loadHost?.();
  if (!host) throw Error("任务记录尚未准备好，请稍后重试");
  return host;
}

export async function inspectBoardAgentRuns(boardId: string): Promise<{ count: number; unfinished: boolean }> {
  const ledger = await ledgerHost();
  await ledger.load();
  return ledger.inspect(boardId);
}
export async function archiveBoardAgentRuns(boardId: string, deleted = false): Promise<void> {
  const ledger = await ledgerHost();
  await ledger.archive(boardId, deleted);
}
export async function restoreBoardAgentRuns(boardId: string): Promise<void> {
  const ledger = await ledgerHost();
  await ledger.restore(boardId);
}
