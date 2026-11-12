import type { AgentRuntimeRun } from '../../core/types';

type ViewNode = {
  type?: string;
  position: { x: number; y: number };
  style?: { width?: unknown; height?: unknown };
  measured?: { width?: number; height?: number };
};
type FitOptions = { nodes: { id: string }[]; padding: number; maxZoom: number; duration: number };
type Ports = {
  activeBoardId: () => string;
  boardNode: (id: string) => ViewNode | undefined;
  flowNode: (id: string) => ViewNode | undefined;
  fitView: (options: FitOptions) => unknown;
  requestFrame: (callback: () => void) => number;
  cancelFrame: (id: number) => void;
};

/** 只响应本次会话中新出现的排版意图及其成功回执，绝不重放历史记录。 */
export function createAgentArrangeAutoFit(ports: Ports, initialRuns: readonly AgentRuntimeRun[]) {
  const seen = new Map<string, string>();
  const pending = new Map<string, { boardId: string; viewVersion: number }>();
  const frames = new Set<number>();
  const measuring = new Map<string, { boardId: string; version: number; ids: string[]; stable: string; scheduled: boolean }>();
  let viewVersion = 0, disposed = false;
  const keyFor = (runId: string, receiptId: string) => JSON.stringify([runId, receiptId]);
  for (const run of initialRuns) for (const tool of run.goalSupervisor?.toolReceipts ?? []) {
    if (tool.tool === 'canvas.arrange') seen.set(keyFor(run.id, tool.id), tool.status);
  }

  const cancelFrames = () => { for (const frame of frames) ports.cancelFrame(frame); frames.clear(); };
  const invalidateView = () => { viewVersion++; pending.clear(); measuring.clear(); cancelFrames(); };
  const scheduleMeasurement = (key: string) => {
    const target = measuring.get(key);
    if (!target || target.scheduled) return;
    target.scheduled = true;
    const tick = () => {
      target.scheduled = false;
      if (disposed || measuring.get(key) !== target || target.version !== viewVersion || ports.activeBoardId() !== target.boardId) return;
      const sizes: string[] = [];
      for (const id of target.ids) {
        const board = ports.boardNode(id), flow = ports.flowNode(id);
        const width = flow?.measured?.width, height = flow?.measured?.height;
        // 排版已完成而分区又被删除时，不再等待；尚未同步/测量则等下一次变化通知。
        if (!board || board.type !== 'group') { measuring.delete(key); return; }
        if (!flow || flow.type !== 'group' || !width || !height ||
          board.position.x !== flow.position.x || board.position.y !== flow.position.y ||
          typeof board.style?.width === 'number' && Math.abs(board.style.width - width) > 1 ||
          typeof board.style?.height === 'number' && Math.abs(board.style.height - height) > 1) {
          target.stable = ''; return;
        }
        sizes.push(`${id}:${flow.position.x}:${flow.position.y}:${width}:${height}`);
      }
      const signature = sizes.join('|');
      if (signature !== target.stable) { target.stable = signature; scheduleMeasurement(key); return; }
      measuring.delete(key);
      void ports.fitView({ nodes: target.ids.map(id => ({ id })), padding: .15, maxZoom: 1, duration: 250 });
    };
    const frame = ports.requestFrame(() => { frames.delete(frame); tick(); });
    frames.add(frame);
  };
  return {
    update(runs: readonly AgentRuntimeRun[]) {
      if (disposed) return;
      for (const run of runs) for (const tool of run.goalSupervisor?.toolReceipts ?? []) {
        if (tool.tool !== 'canvas.arrange') continue;
        const key = keyFor(run.id, tool.id), previous = seen.get(key);
        seen.set(key, tool.status);
        if (tool.status === 'intent' && previous === undefined && tool.args.operation === 'apply' && ports.activeBoardId() === run.boardId) {
          pending.set(key, { boardId: run.boardId, viewVersion });
        }
        if (previous !== 'intent' || tool.status === 'intent') continue;
        const started = pending.get(key);
        pending.delete(key);
        if (!started || started.boardId !== run.boardId || started.viewVersion !== viewVersion || ports.activeBoardId() !== run.boardId ||
          tool.status !== 'done' || tool.result?.kind !== 'done') continue;
        const data = tool.result.data as { applied?: unknown; receipt?: { schemaVersion?: unknown; boardId?: unknown; sections?: unknown } } | undefined;
        const receipt = data?.receipt;
        if (data?.applied !== true || receipt?.schemaVersion !== 1 || receipt.boardId !== run.boardId || !Array.isArray(receipt.sections) || !receipt.sections.length || receipt.sections.length > 100) continue;
        const ids = receipt.sections.map(section => section?.groupId);
        if (ids.some(id => typeof id !== 'string' || !id) || new Set(ids).size !== ids.length) continue;
        measuring.set(key, { boardId: run.boardId, version: started.viewVersion, ids, stable: '', scheduled: false });
        scheduleMeasurement(key);
      }
    },
    measurementsChanged() { for (const key of measuring.keys()) scheduleMeasurement(key); },
    userMoved: invalidateView,
    boardChanged: invalidateView,
    dispose() { disposed = true; pending.clear(); measuring.clear(); cancelFrames(); },
  };
}
