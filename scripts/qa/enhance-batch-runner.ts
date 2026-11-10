/** 只由 test-enhance-batch-ui 的 Vite transform 引用；不进入产品运行路径。 */
import { abortNode, beginTask, endTask, updateTask } from '../../src/core/runControl';
import { useBoard } from '../../src/core/stores/boardStore';
import { useAssets } from '../../src/core/stores/assetStore';
import { budgetGate } from '../../src/core/capability/budget';
export async function runFlow(id: string, outer: AbortSignal, guard: { beforeNode?: (id: string) => void }) {
  const q = (window as any).batchQA, boardId = useBoard.getState().activeId, node = useBoard.getState().nodes.find(node => node.id === id)!;
  guard.beforeNode?.(id);
  const signal = beginTask(id, 'enhanceLocal', { boardId, nodeId: id }), stop = () => abortNode(id);
  outer.addEventListener('abort', stop, { once: true });
  let error: string | undefined;
  q.calls.push(id); q.active++; q.maximum = Math.max(q.maximum, q.active);
  useBoard.getState().updateData(id, { status: 'running', progress: '离线运行器 · 放大中', progressPct: 30 }, { result: true });
  updateTask(id, { percent: 30, progress: '离线运行器 · 放大中' }, signal);
  try {
    signal.throwIfAborted();
    if (node.data.engine === 'model') {
      const gate = budgetGate(2, '模型重绘 1 张图片'); if (gate.block) throw Error(gate.block); q.spent += 2;
    }
    await new Promise<void>(resolve => {
      q.pending.set(id, resolve); signal.addEventListener('abort', () => resolve(), { once: true });
      if (!q.hold) setTimeout(resolve, 10);
    });
    signal.throwIfAborted();
    if (q.failures.has(id)) throw Error('离线样例：本张放大失败');
    useBoard.getState().updateData(id, { status: 'done', result: q.pictures[q.calls.indexOf(id) % 8], progress: undefined, progressPct: 100 }, { result: true });
    useAssets.setState(state => ({ items: [...state.items, { id: `output-${id}`, kind: 'image', path: q.pictures[0], name: '放大结果', mime: 'image/png', source: 'canvas', size: 100,
      boardId, nodeId: id, createdAt: Date.now() }] }));
    return true;
  } catch (cause) {
    error = cause instanceof Error ? cause.message : String(cause);
    useBoard.getState().updateData(id, { status: signal.aborted ? 'idle' : 'error', error: signal.aborted ? undefined : error, progress: signal.aborted ? '已取消' : undefined }, { result: true });
    return false;
  } finally { q.active--; q.pending.delete(id); outer.removeEventListener('abort', stop); endTask(id, signal, { error, cancelled: signal.aborted }); }
}
