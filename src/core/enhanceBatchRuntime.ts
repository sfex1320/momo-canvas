/** 画布批量放大：只创建既有节点并调用 runFlow，不另建处理或计费路径。 */
import { planEnhanceBatch, scheduleEnhanceBatch, type EnhanceBatchPlan, type EnhanceBatchSettings, type EnhanceBatchSource } from './enhanceBatch';
import { nodePreviewMedia } from './nodePreview';
import { abortNode, beginTask, endTask, updateTask } from './runControl';
import { runFlow } from './runner';
import { defaultData, useBoard } from './stores/boardStore';
import { useAssets } from './stores/assetStore';
import { pushError, useUi } from './stores/uiStore';
import { errMsg, isTauri, uid } from './utils';

export function createEnhanceBatch(input: {
  boardId: string; sources: EnhanceBatchSource[]; settings: EnhanceBatchSettings;
  origin?: { x: number; y: number }; runImmediately: boolean;
}) {
  const board = useBoard.getState();
  if (board.activeId !== input.boardId || !board.loaded) throw Error('原画布已变化，请重新选择图片');
  for (const source of input.sources) {
    if (!source.sourceId) continue;
    const node = board.nodes.find(node => node.id === source.sourceId), media = node && nodePreviewMedia(node);
    if (!media || media.kind !== 'image' || media.src !== source.src) throw Error('选中的图片已变化，请重新打开批量放大');
  }
  const plan = planEnhanceBatch({ ...input, nodes: board.nodes, defaults: defaultData('enhanceLocal'), id: () => uid(8) });
  if (!plan.jobs.length) throw Error('没有可放大的图片');
  // 同步插入整个子图，一步撤销；不逐张调用 addNode/spawnEdit 产生多份历史。
  board.insertFragment(plan.nodes, plan.edges, { expectedBoardId: input.boardId, preserveSelection: true });
  const done = input.runImmediately ? runEnhanceBatch(plan, input.settings, input.boardId) : undefined;
  if (!done) useUi.getState().toast(`已创建 ${plan.jobs.length} 个放大节点，选中节点后可单独运行`, 'ok');
  return { plan, done };
}

/** 新节点的本轮产物合为一组；不改原资产，也不新增重复资产。 */
function groupBatchResults(plan: EnhanceBatchPlan, boardId: string, batchId: string) {
  const slots = new Map(plan.jobs.map((job, index) => [job.nodeId, index]));
  const assets = useAssets.getState().items.filter(item => item.boardId === boardId && slots.has(item.nodeId ?? ''));
  if (assets.length < 2) return;
  for (const item of assets) useAssets.getState().patchItem(item.id, {
    groupId: batchId, groupLabel: '批量放大', groupKind: 'generation',
    groupSlot: `${slots.get(item.nodeId!)}:${item.groupSlot ?? item.mime}`, groupCover: false,
  });
}

export async function runEnhanceBatch(plan: EnhanceBatchPlan, settings: EnhanceBatchSettings, boardId: string) {
  const batchId = `enhance-batch:${uid(8)}`;
  const focus = (nodeId?: string) => {
    if (nodeId) useUi.getState().navigateRun({ kind: 'enhanceLocal', boardId, nodeId, startedAt: Date.now() });
  };
  let currentNodeId = plan.jobs[0]?.nodeId;
  const startedNodes = new Set<string>();
  const signal = beginTask(batchId, '批量放大', { scope: 'global', boardId, title: '批量放大',
    batchNodes: plan.jobs.map(job => job.nodeId), batchProgress: { completed: 0, total: plan.jobs.length },
    cancellable: true, reopen: () => focus(currentNodeId) });
  // 排队期间切板即停止；撤销整批也停止，避免同 ID 的恢复认领旧请求。
  const unwatch = useBoard.subscribe(state => {
    if (state.activeId !== boardId || !plan.jobs.some(job => state.nodes.some(node => node.id === job.nodeId))) {
      // 复用已有停止通道，运行中的 runFlow 同时收到该信号。
      abortNode(batchId);
    }
  });
  try {
    const result = await scheduleEnhanceBatch(plan.jobs, { engine: settings.engine, signal,
      onProgress: progress => updateTask(batchId, {
        batchProgress: { completed: progress.completed, total: progress.total },
        percent: Math.round(progress.completed / progress.total * 100),
        progress: `已完成 ${progress.completed}/${progress.total} · 成功 ${progress.succeeded}，失败 ${progress.failed}${progress.cancelled ? `，取消 ${progress.cancelled}` : ''}`,
      }, signal),
      run: async (job, taskSignal) => {
        currentNodeId = job.nodeId;
        const state = useBoard.getState(), node = state.nodes.find(node => node.id === job.nodeId);
        const fail = (message: string): never => {
          if (node && useBoard.getState().activeId === boardId) {
            const live = useBoard.getState().nodes.find(node => node.id === job.nodeId);
            if (live && live.data.error !== message) {
              useBoard.getState().updateData(job.nodeId, { status: 'error', error: message, progress: undefined }, { result: true, boardId });
              pushError('批量放大', message, { silent: true });
            }
          }
          throw Error(message);
        };
        try {
          taskSignal.throwIfAborted();
          if (state.activeId !== boardId) throw new DOMException('已切换画布，批量放大已取消', 'AbortError');
          if (!node) return fail('放大节点已删除，本张未运行');
          const source = state.nodes.find(node => node.id === job.sourceId), media = source && nodePreviewMedia(source);
          if (media?.kind !== 'image' || media.src !== job.src) return fail('原图片已变化，本张未运行；请重新创建批量任务');
          if (node.data.engine !== settings.engine || JSON.stringify(node.data.target) !== JSON.stringify(settings.target)) return fail('排队期间放大参数已变化，本张未运行；请单独运行此节点');
          if (!isTauri && settings.engine !== 'model') return fail('当前方式仅桌面版支持；节点已保留，请在桌面版运行');
          // runEnhanceLocal 内部逐张走 capability/budget.ts；串行付费使预算及时累计。
          startedNodes.add(job.nodeId);
          const ok = await runFlow(job.nodeId, taskSignal, { beforeNode: id => {
            if (id !== job.nodeId) throw Error('上游结果已过期，本批未重新生成上游；请先确认原图后再运行');
          } });
          if (!ok && !taskSignal.aborted) {
            const after = useBoard.getState().nodes.find(node => node.id === job.nodeId);
            return fail(String(after?.data.error || after?.data.blockedReason || '本张未产生放大结果，请查看节点说明'));
          }
          return ok;
        } catch (error) {
          if (taskSignal.aborted || error instanceof Error && error.name === 'AbortError') throw error;
          return fail(errMsg(error));
        }
      },
    });
    groupBatchResults(plan, boardId, batchId);
    for (const job of plan.jobs) {
      const board = useBoard.getState(), nodes = board.activeId === boardId ? board.nodes : board.boards[boardId]?.nodes;
      const node = nodes?.find(node => node.id === job.nodeId);
      if (signal.aborted && node?.data.status === 'idle' && !board.archived[boardId]) board.updateData(job.nodeId, {
        progress: startedNodes.has(job.nodeId) ? node.data.progress || '批量放大已取消' : '批量放大已取消，尚未运行',
      }, { result: true, boardId });
    }
    const failed = result.errors[0]?.nodeId;
    endTask(batchId, signal);
    useUi.getState().toast(`批量放大${signal.aborted ? '已取消' : '完成'}：成功 ${result.succeeded}，失败 ${result.failed}${result.cancelled ? `，取消 ${result.cancelled}` : ''}`,
      result.failed ? 'err' : signal.aborted ? 'info' : 'ok', failed ? { label: '查看首个失败', run: () => focus(failed) } : undefined);
    return result;
  } finally { unwatch(); endTask(batchId, signal); }
}
