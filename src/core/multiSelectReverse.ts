/** 多选图片直接反推到文本；不建生成节点，不改连线。 */
import { useBoard } from './stores/boardStore';
import { resolveModelCard } from './stores/settingsStore';
import { useUsage } from './stores/usageStore';
import { pushError, toast, useUi } from './stores/uiStore';
import { chatCaps } from './modelMeta';
import { nodePreviewMedia } from './nodePreview';
import { prepareImageReference } from './imageUpload';
import { chatPromptResult } from './services/llm';
import { abortNode, beginTask, endTask, isAbortError, updateTask, useRunTasks } from './runControl';
import { errMsg } from './utils';
import type { AppNode } from './types';

export type ReversePromptOptions = {
  imageIds: string[];
  targetId: string;
  mode: 'replace' | 'append';
  language: 'zh' | 'en';
};
export type ReversePromptOutcome = 'written' | 'cancelled' | 'unavailable' | 'failed';
export const reversePromptTaskId = (nodeId: string) => `reverse-prompt:${nodeId}`;

function textField(node: AppNode | undefined): 'text' | 'result' | undefined {
  if (node?.type === 'prompt') return 'text';
  if (node?.type === 'llmText') return 'result';
  return undefined;
}

/** 组内成员也按画布绝对位置排序，与组输出的先上后下、再左后右一致。 */
function positionOf(node: AppNode, nodes: AppNode[]) {
  let x = node.position.x, y = node.position.y, parentId = node.parentId;
  const seen = new Set([node.id]);
  while (parentId && !seen.has(parentId)) {
    seen.add(parentId);
    const parent = nodes.find(item => item.id === parentId);
    if (!parent) break;
    x += parent.position.x; y += parent.position.y; parentId = parent.parentId;
  }
  return { x, y };
}

function imageSignature(node: AppNode | undefined): string {
  return JSON.stringify([node?.type, node ? nodePreviewMedia(node) : null]);
}

/** 模型即使忽略 signal，也立即结束取消中的本地任务，并丢弃迟到正文。 */
function cancellable<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  return new Promise<T>((resolve, reject) => {
    const aborted = () => { cleanup(); reject(signal.reason ?? new DOMException('已取消', 'AbortError')); };
    const cleanup = () => signal.removeEventListener('abort', aborted);
    signal.addEventListener('abort', aborted, { once: true });
    pending.then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
  });
}

/** 取消由 abortNode(reversePromptTaskId(targetId)) 或节点任务停止按钮完成。 */
export async function startReversePrompt(options: ReversePromptOptions): Promise<ReversePromptOutcome> {
  const initial = useBoard.getState(), target = initial.nodes.find(node => node.id === options.targetId), key = textField(target);
  const selectedSources = [...new Set(options.imageIds)].map(id => initial.nodes.find(node => node.id === id))
    .filter((node): node is AppNode => !!node && nodePreviewMedia(node)?.kind === 'image');
  if (!initial.loaded || !initial.boards[initial.activeId] || !target || !key || !selectedSources.length) {
    toast('请选择带图节点和一个提示词或文本节点', 'info'); return 'unavailable';
  }
  const boardId = initial.activeId, taskId = reversePromptTaskId(target.id);
  const busy = () => Object.entries(useRunTasks.getState().tasks).some(([id, task]) => id !== taskId && task.nodeId === target.id && task.boardId === boardId);
  if (target.data.status === 'running' || useRunTasks.getState().tasks[taskId] || busy()) {
    toast('这个文本节点正在处理，请完成或停止后再反推', 'info'); return 'unavailable';
  }
  let card: ReturnType<typeof resolveModelCard>;
  try { card = resolveModelCard('chat'); }
  catch (error) { pushError('反推提示词', errMsg(error)); return 'failed'; }
  if (!chatCaps(card).vision) {
    useUi.getState().toast('当前对话模型不能看图，请在设置里换一个支持识图的模型', 'info', {
      label: '打开设置', run: () => useUi.getState().openSettings('models'),
    });
    return 'unavailable';
  }
  const original = typeof target.data[key] === 'string' ? target.data[key] as string : '';
  const signatures = new Map(selectedSources.map(node => [node.id, imageSignature(node)]));
  selectedSources.sort((a, b) => {
    const pa = positionOf(a, initial.nodes), pb = positionOf(b, initial.nodes);
    return pa.y - pb.y || pa.x - pb.x || a.id.localeCompare(b.id);
  });
  const images = selectedSources.flatMap(node => {
    const media = nodePreviewMedia(node)!;
    return media.images?.length ? media.images : [media.src];
  });
  const signal = beginTask(taskId, '反推提示词', { nodeId: target.id, boardId, cancellable: true, progress: `准备 ${images.length} 张图片` });
  let committed = false, failure: string | undefined;
  const current = () => {
    signal.throwIfAborted();
    const board = useBoard.getState(), node = board.nodes.find(item => item.id === target.id);
    if (!board.loaded || board.activeId !== boardId || !board.boards[boardId] || board.archived[boardId] || !node || node.type !== target.type ||
        textField(node) !== key || (typeof node.data[key] === 'string' ? node.data[key] : '') !== original || node.data.status !== target.data.status || busy() ||
        selectedSources.some(source => imageSignature(board.nodes.find(item => item.id === source.id)) !== signatures.get(source.id)))
      throw new DOMException('已取消：画布、节点或图片已变化，反推结果未写回', 'AbortError');
    return board;
  };
  const unsubscribe = useBoard.subscribe(() => {
    if (committed) return;
    try { current(); } catch { abortNode(taskId); }
  });
  const system = `你是图像反推提示词专家。仔细观察用户发来的图片，输出一段可直接用于 AI 绘画复现该图的${options.language === 'en' ? '英文' : '中文'}提示词：主体、构图、风格、光影、色彩、镜头、质感。只描述看得见的内容，不编造看不清的文字，不加模型、参数、操作步骤或解释。只输出提示词本身。`;
  const user = '请分析这张图片，写出用于复现画面的提示词。';
  try {
    const paragraphs: string[] = [];
    for (let i = 0; i < images.length; i++) {
      current();
      updateTask(taskId, { progress: `反推图片 ${i + 1}/${images.length}`, percent: Math.round(i / images.length * 100) }, signal);
      // GIF/SVG 先走同一转换入口；服务层继续复用所有视觉协议共用的压缩流程。
      const image = await cancellable(prepareImageReference(images[i], { enabled: false, maxEdge: 1600, maxMP: 0, maxMB: 0 }, signal), signal);
      current();
      const started = Date.now();
      let text: string;
      try {
        text = await cancellable(chatPromptResult(card, [{ role: 'user', text: user, images: [image] }], system, signal), signal);
        if (!text.trim()) throw Error(`第 ${i + 1} 张图片没有返回可用提示词，已保留原正文`);
        useUsage.getState().record(card, { ok: true, inTok: Math.ceil((system.length + user.length) / 2) + 1600, outTok: Math.ceil(text.length / 2), durMs: Date.now() - started });
      } catch (error) {
        if (!signal.aborted && !isAbortError(error)) useUsage.getState().record(card, { ok: false, durMs: Date.now() - started });
        throw error;
      }
      current();
      paragraphs.push(images.length > 1 ? `图${i + 1}：${text.trim()}` : text.trim());
    }
    const board = current(), result = paragraphs.join('\n\n');
    if (!result.trim()) throw Error('模型没有返回可用提示词，已保留原正文');
    const next = options.mode === 'append' && original.trim() ? `${original}\n\n${result}` : result;
    committed = true;
    board.updateData(target.id, { [key]: next }, { boardId, commit: true, historyStep: true });
    updateTask(taskId, { progress: `已写入 ${images.length} 张图片的提示词`, percent: 100 }, signal);
    toast(`已${options.mode === 'append' && original.trim() ? '追加' : '写入'}反推提示词，可撤销`, 'ok');
    return 'written';
  } catch (error) {
    if (signal.aborted || isAbortError(error)) return 'cancelled';
    failure = errMsg(error); updateTask(taskId, { error: failure }, signal); pushError('反推提示词', failure);
    return 'failed';
  } finally {
    unsubscribe(); endTask(taskId, signal, { error: failure });
  }
}
