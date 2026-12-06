/** 模糊锐化的画布桥：冻结编辑会话，只交付仍归当前原图的原尺寸结果。 */
import { processBlurSharpenImage } from './blurSharpenClient';
import { nodeMainImage } from './nodeImages';
import { estimateNodeSize, findNodePlacement, nodePlacementRects } from './nodePlacement';
import { abortNode, beginTask, endTask, isAbortError, taskSignal, updateTask, useRunTasks } from './runControl';
import { useAssets } from './stores/assetStore';
import { useBoard } from './stores/boardStore';
import { pushError, toast, useUi } from './stores/uiStore';
import { errMsg, uid } from './utils';

export const blurSharpenTaskId = (nodeId: string) => `blurSharpen:${nodeId}`;

export async function applyBlurSharpen(id: string): Promise<string | undefined> {
  const initial = useBoard.getState(), source = initial.nodes.find(node => node.id === id);
  const src = nodeMainImage(source, initial.nodes, initial.edges), session = useUi.getState().mediaEdit;
  if (!session || session.nodeId !== id || session.mode !== 'blurSharpen') return;
  if (!initial.loaded || !source || !src) { pushError('模糊锐化', '当前节点没有可处理的图片'); return; }
  const taskId = blurSharpenTaskId(id), boardId = initial.activeId;
  if (source.data.status === 'running' || taskSignal(id) || taskSignal('media:' + id) || taskSignal(taskId) ||
      Object.values(useRunTasks.getState().tasks).some(task => task.nodeId === id && task.boardId === boardId)) return;
  const frozen = { token: session.filterSessionId, source: session.filterSource, mode: session.filterMode ?? 'blur',
    radius: session.blurRadius ?? 8, amount: session.sharpenAmount ?? 60, mask: session.mask, brush: session.brush };
  if (!frozen.token || frozen.source && frozen.source !== src) { pushError('模糊锐化', '编辑原图已变化，请重新打开模糊锐化'); return; }
  const previousStatus = source.data.status;
  const signal = beginTask(taskId, '模糊锐化', { nodeId: id, boardId, editor: 'media', mediaMode: 'blurSharpen' });
  let failure: string | undefined, committedId: string | undefined;
  let stopBoard = () => {}, stopSession = () => {};
  const assertCurrent = () => {
    signal.throwIfAborted();
    const board = useBoard.getState(), node = board.nodes.find(item => item.id === id), current = useUi.getState().mediaEdit;
    if (!board.loaded || board.activeId !== boardId || !board.boards[boardId] || board.archived[boardId] || !node ||
        node.data.status !== previousStatus || nodeMainImage(node, board.nodes, board.edges) !== src ||
        !current || current.mode !== 'blurSharpen' || current.nodeId !== id || current.filterSessionId !== frozen.token ||
        current.filterSource !== frozen.source || (current.filterMode ?? 'blur') !== frozen.mode ||
        (current.blurRadius ?? 8) !== frozen.radius || (current.sharpenAmount ?? 60) !== frozen.amount ||
        current.mask !== frozen.mask || current.brush !== frozen.brush) {
      abortNode(taskId);
      throw new DOMException('原图、画布或编辑会话已变化，已取消旧结果写回', 'AbortError');
    }
    return { board, node };
  };
  const watchOwnership = () => { try { assertCurrent(); } catch { abortNode(taskId); } };
  stopBoard = useBoard.subscribe(watchOwnership);
  stopSession = useUi.subscribe(watchOwnership);
  try {
    assertCurrent();
    useUi.getState().patchMediaEdit({ filterError: undefined });
    // 预览上限不进入正式请求；半径和笔刷均采用原图像素。
    const output = await processBlurSharpenImage(src, { mode: frozen.mode, radius: frozen.radius, amount: frozen.amount, mask: frozen.mask, brush: frozen.brush },
      { signal, onProgress: progress => updateTask(taskId, { progress }, signal) });
    const { board, node } = assertCurrent();
    const operation = frozen.mode === 'blur' ? `高斯模糊 · ${frozen.radius}px` : `锐化 · ${frozen.amount}%`;
    const model = operation + (output.local ? ' · 局部' : '');
    const report = `${model} · ${(output.elapsedMs / 1000).toFixed(2)}秒`;
    const reportDetail = [report, `原尺寸：${output.width}×${output.height}；${output.local ? `只处理选区内，向内羽化 ${Number(output.featherPx.toFixed(2))} px；选区外逐像素保留` : '整张图片处理'}`,
      frozen.mode === 'blur' ? `高斯半径（σ）：${frozen.radius} px；在线性光内预乘 Alpha 处理，边缘延伸填充` :
        `反锐化强度：${frozen.amount}%；半径 ${Number(output.radiusPx.toFixed(2))} px（长边÷1600，限定 0.6–2.4 px）；3 级噪声软阈值，单通道变化最多 8 级，暗亮端衰减；Alpha 不变`,
      '本地免费，不调用模型；8 位 sRGB PNG，与现有本地编辑相同，不保留源 ICC/高位深。',
    ].join('\n');
    const outputId = 'n_' + uid(8), absolute = nodePlacementRects(board.nodes).find(rect => rect.id === id)!;
    const dims = { w: output.width, h: output.height };
    const position = findNodePlacement({ nodes: board.nodes, anchor: { x: absolute.x + absolute.width + 140, y: absolute.y },
      size: estimateNodeSize({ type: 'image', data: { dims } }) });
    const name = String(node.data.name || node.data.title || '图片');
    board.insertFragment([{ id: outputId, type: 'image', position, data: { src: output.url, dims, name: `${name} · ${model}`, status: 'done',
      model, report, reportDetail, blurSharpen: { schemaVersion: 1, sourceNodeId: id, mode: frozen.mode, radius: frozen.radius, amount: frozen.amount,
        local: output.local, elapsedMs: output.elapsedMs, radiusPx: output.radiusPx, featherPx: output.featherPx } } }],
      [{ id: 'e_' + uid(8), source: id, target: outputId, sourceHandle: 'out', targetHandle: 'in' }], { expectedBoardId: boardId, preserveSelection: true });
    committedId = outputId;
    // 成品落定后才收录；取消或成品失权会阻止迟到入库，已落定的图片不回滚。
    const assertAssetCurrent = () => {
      assertCurrent();
      const current = useBoard.getState(), resultNode = current.nodes.find(item => item.id === outputId);
      if (!resultNode || nodeMainImage(resultNode, current.nodes, current.edges) !== output.url) {
        abortNode(taskId);
        throw new DOMException('新图片已变化，已取消旧结果收录', 'AbortError');
      }
    };
    try {
      assertAssetCurrent();
      const asset = await useAssets.getState().collect({ src: output.url, kind: 'image', name: `${name} · ${model}`, prompt: `${name} · ${reportDetail}`,
        model, nodeId: outputId, boardId, deduplicate: true, durationMs: output.elapsedMs }, { assertCurrent: assertAssetCurrent });
      assertAssetCurrent();
      if (!asset) throw Error('资产库未收录新图片，可稍后手动收录');
      useBoard.getState().updateData(outputId, { reportDetail: reportDetail + '\n已存入资产库' }, { boardId, result: true });
    } catch (error) {
      if (!isAbortError(error)) pushError('模糊锐化收录', `画布已完成，资产库收录失败：${errMsg(error)}`);
    }
    stopBoard(); stopSession();
    const current = useUi.getState().mediaEdit;
    if (!signal.aborted && current?.nodeId === id && current.mode === 'blurSharpen' && current.filterSessionId === frozen.token) {
      useUi.getState().closeMediaEdit();
      toast(`${model}，已生成下游图片，可撤销`, 'ok');
    }
    return outputId;
  } catch (error) {
    if (!isAbortError(error)) {
      failure = errMsg(error);
      const current = useUi.getState().mediaEdit;
      if (current?.nodeId === id && current.mode === 'blurSharpen' && current.filterSessionId === frozen.token)
        useUi.getState().patchMediaEdit({ filterError: failure });
      updateTask(taskId, { error: failure }, signal);
      pushError('模糊锐化', failure);
    }
    return committedId;
  } finally {
    stopBoard(); stopSession(); endTask(taskId, signal, { error: failure, cancelled: signal.aborted });
  }
}
