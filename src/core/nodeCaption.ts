/** 本地配字的手动入口：冻结原图与画布，完成后派生新图片。 */
import { absoluteNodePosition } from './groupLayout';
import { normalizeCaptionSpec, renderCaption, type CaptionSpec } from './imageCaption';
import { nodeMainImage } from './nodeImages';
import { abortNode, beginTask, endTask, isAbortError, taskSignal } from './runControl';
import { useBoard } from './stores/boardStore';
import { pushError, toast, useUi } from './stores/uiStore';
import { errMsg } from './utils';

export async function applyCaptionToNewNode(sourceId: string, spec: CaptionSpec): Promise<string | undefined> {
  const board = useBoard.getState(), source = board.nodes.find(node => node.id === sourceId);
  const src = nodeMainImage(source), taskId = `media:${sourceId}`;
  if (taskSignal(taskId) || taskSignal(sourceId)) return;
  let signal: AbortSignal | undefined, failure: string | undefined;
  let stopBoard = () => {}, stopSession = () => {};
  try {
    const frozen = normalizeCaptionSpec(spec);
    if (!source || !src) throw Error('当前节点还没有可配字的图片');
    const session = useUi.getState().mediaEdit;
    signal = beginTask(taskId, '本地配字', { nodeId: sourceId, boardId: board.activeId, editor: 'media', mediaMode: 'caption' });
    const assertCurrent = () => {
      signal!.throwIfAborted();
      const current = useBoard.getState();
      if (current.activeId !== board.activeId || nodeMainImage(current.nodes.find(node => node.id === sourceId)) !== src) {
        abortNode(taskId);
        throw new DOMException('原图或画布已变化，配字已停止', 'AbortError');
      }
    };
    stopBoard = useBoard.subscribe(() => { try { assertCurrent(); } catch { /* 取消信号由本次命令收尾。 */ } });
    if (session?.nodeId === sourceId && session.mode === 'caption') {
      stopSession = useUi.subscribe(state => {
        const current = state.mediaEdit;
        if (!current || current.nodeId !== sourceId || current.mode !== 'caption' || current.caption !== session.caption) abortNode(taskId);
      });
    }
    const output = await renderCaption(src, frozen, signal);
    assertCurrent();
    const position = absoluteNodePosition(board.nodes, source);
    const reportDetail = `本地配字 · ${output.fontUsed} · ${Number(output.fontSize.toFixed(2))} px；原图 ${output.width}×${output.height}；不调用模型、不计费${output.fontFallback ? '；本机未找到卡通字体，已使用默认字体' : ''}`;
    const id = useBoard.getState().addNode('image', { x: position.x + (source.measured?.width ?? 320) + 140, y: position.y }, {
      src: output.src, status: 'done', name: `配字 · ${frozen.text.replace(/\n/g, ' ').slice(0, 16)}`, reportDetail,
      caption: { sourceNodeId: sourceId, text: frozen.text, fontUsed: output.fontUsed, fontSize: output.fontSize, box: output.box, lines: output.lines,
        color: frozen.color, strokeColor: frozen.strokeColor, strokeWidth: frozen.strokeWidth, bold: frozen.bold, captionStyle: frozen.captionStyle },
    });
    useBoard.getState().connectNodes(sourceId, id, 'in', 'out');
    stopSession();
    const current = useUi.getState().mediaEdit;
    if (current?.nodeId === sourceId && current.mode === 'caption') useUi.getState().closeMediaEdit();
    toast(`已生成配字图 · ${output.fontUsed} · ${Number(output.fontSize.toFixed(1))} px`, 'ok');
    return id;
  } catch (error) {
    if (!isAbortError(error)) {
      failure = errMsg(error);
      const current = useUi.getState().mediaEdit;
      if (current?.nodeId === sourceId && current.mode === 'caption') useUi.getState().patchMediaEdit({ captionError: failure });
      pushError('本地配字', failure);
    }
  } finally {
    stopBoard(); stopSession();
    if (signal) endTask(taskId, signal, { error: failure, cancelled: signal.aborted });
  }
}
