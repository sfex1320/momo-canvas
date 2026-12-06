/** 多选命令桥；执行依旧交给既有运行器、保存器、资产库和本地编辑入口。 */
import type { AppNode, ResizeParams } from './types';
import { nodePreviewMedia } from './nodePreview';
import { selectedNodeText, selectedRunOrder } from './multiSelectActions';

export type BatchActionResult = { succeeded: number; failed: number; errors: { id: string; name: string; message: string }[]; cancelled?: boolean };
export type MultiSelectLocalEdit = { kind: 'denoise'; strength: number } | { kind: 'resize'; params: ResizeParams };
const emptyResult = (): BatchActionResult => ({ succeeded: 0, failed: 0, errors: [] });
const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);
const nameOf = (node: AppNode) => {
  if (typeof node.data.name === 'string' && node.data.name.trim()) return node.data.name.trim();
  const media = nodePreviewMedia(node);
  return media?.kind === 'video' ? '视频' : media?.kind === 'image' ? '图片' : node.type === 'prompt' ? '提示词' : '文本';
};
const selectSnapshot = (nodes: AppNode[], ids: readonly string[]) => {
  const selected = new Set(ids);
  return nodes.filter(node => selected.has(node.id));
};
function failure(result: BatchActionResult, node: AppNode, error: unknown) {
  result.failed++; result.errors.push({ id: node.id, name: nameOf(node), message: messageOf(error) });
}
async function summary(label: string, result: BatchActionResult) {
  const { toast } = await import('./stores/uiStore');
  const details = result.errors.map(error => `${error.name}：${error.message}`).join('；');
  toast(`${label} ${result.succeeded} 个${result.failed ? `，失败 ${result.failed} 个：${details}` : ''}${result.cancelled ? '，其余已取消' : ''}`, result.failed ? 'info' : 'ok');
}

/** 逐目标按依赖运行，已有的上游结果由 runFlow 复用；换画布立即停止剩余目标。 */
export async function runSelectedNodes(ids: readonly string[]): Promise<BatchActionResult> {
  const [{ useBoard }, { runFlow, RUNNABLE_KINDS }, { pushError }] = await Promise.all([
    import('./stores/boardStore'), import('./runner'), import('./stores/uiStore'),
  ]);
  const origin = useBoard.getState(), result = emptyResult(), controller = new AbortController();
  const order = selectedRunOrder(origin.nodes, origin.edges, ids, RUNNABLE_KINDS);
  const unsubscribe = useBoard.subscribe(state => { if (state.activeId !== origin.activeId) controller.abort(); });
  try {
    for (const id of order) {
      if (controller.signal.aborted) { result.cancelled = true; break; }
      const node = useBoard.getState().nodes.find(current => current.id === id);
      if (!node) continue;
      try {
        const ok = await runFlow(id, controller.signal, { beforeNode: () => {
          controller.signal.throwIfAborted();
          if (useBoard.getState().activeId !== origin.activeId) throw new DOMException('画布已切换，已停止运行所选', 'AbortError');
        } });
        if (ok) result.succeeded++;
        else failure(result, node, '节点未完成，请查看节点状态或报错中心');
      } catch (error) {
        if (controller.signal.aborted) { result.cancelled = true; break; }
        failure(result, node, error); pushError('运行所选', messageOf(error));
      }
    }
  } finally { unsubscribe(); }
  return result;
}

/** 保存冻结的当前主图/视频及文本；桌面版同批次只确定一次目录。 */
export async function saveSelectedMedia(ids: readonly string[]): Promise<BatchActionResult> {
  const [{ useBoard }, { useSettings }, utils, saver] = await Promise.all([
    import('./stores/boardStore'), import('./stores/settingsStore'), import('./utils'), import('./services/imageSaver'),
  ]);
  const rows = selectSnapshot(useBoard.getState().nodes, ids).map(node => ({ node, media: nodePreviewMedia(node), text: selectedNodeText(node) }))
    .filter(row => row.media || row.text);
  const cfg = { ...useSettings.getState().settings.save }, result = emptyResult();
  if (!rows.length) return result;
  if (utils.isTauri && !cfg.dir) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const chosen = await open({ directory: true, multiple: false, title: '保存所选内容到文件夹' });
    if (!chosen || typeof chosen !== 'string') return { ...result, cancelled: true };
    cfg.dir = chosen;
  }
  for (const [index, { node, media, text }] of rows.entries()) {
    const meta = { prompt: typeof node.data.prompt === 'string' ? node.data.prompt : nameOf(node),
      model: typeof node.data.modelId === 'string' ? node.data.modelId : undefined,
      seed: typeof node.data.seed === 'number' || typeof node.data.seed === 'string' ? node.data.seed : undefined };
    try {
      if (media?.kind === 'image') {
        if (utils.isTauri) await saver.autoSaveImage(media.src, cfg, meta);
        else await saver.saveImageAs(media.src, cfg, { ...meta, prompt: meta.prompt || `图片${index + 1}` });
      } else if (!utils.isTauri) {
        if (media?.kind === 'video') await saver.saveVideoAs(media.src, cfg, meta);
        else {
          const url = URL.createObjectURL(new Blob([text!], { type: 'text/plain;charset=utf-8' }));
          try { const link = document.createElement('a'); link.href = url; link.download = `${utils.buildFilename(cfg.pattern, { ...meta, n: index + 1 })}.txt`; link.click(); }
          finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
        }
      } else {
        // 视频/文本沿用保存器的命名模板及碰撞递增规则，避免每项重复弹另存为。
        const fs = await import('@tauri-apps/plugin-fs');
        if (!await fs.exists(cfg.dir)) await fs.mkdir(cfg.dir, { recursive: true });
        const ext = media?.kind === 'video' ? 'mp4' : 'txt';
        const base = utils.buildFilename(cfg.pattern, { ...meta, n: index + 1 });
        let path = `${cfg.dir}\\${base}.${ext}`;
        for (let suffix = 2; await fs.exists(path); suffix++) path = `${cfg.dir}\\${base}_${suffix}.${ext}`;
        const bytes = media ? (await (await import('./services/assetFiles')).fetchBytes(media.src)).bytes : new TextEncoder().encode(text!);
        await fs.writeFile(path, bytes);
      }
      result.succeeded++;
    } catch (error) { failure(result, node, error); }
  }
  await summary(utils.isTauri ? '已保存' : '已发起下载', result);
  return result;
}

/** 当前主图一次成组收录，保留来源节点与画布，不把文本或视频当图片。 */
export async function collectSelectedImages(ids: readonly string[]): Promise<BatchActionResult> {
  const [{ useBoard }, { useAssets }, { uid }] = await Promise.all([
    import('./stores/boardStore'), import('./stores/assetStore'), import('./utils'),
  ]);
  const board = useBoard.getState(), result = emptyResult(), groupId = `selection_${uid()}`;
  const rows = selectSnapshot(board.nodes, ids).flatMap(node => {
    const media = nodePreviewMedia(node); return media?.kind === 'image' ? [{ node, src: media.src }] : [];
  });
  for (const [index, { node, src }] of rows.entries()) {
    try {
      const item = await useAssets.getState().collect({ src, kind: 'image', boardId: board.activeId, nodeId: node.id,
        name: nameOf(node), prompt: typeof node.data.prompt === 'string' ? node.data.prompt : undefined,
        group: rows.length >= 2 ? { groupId, groupLabel: '多选图片', groupKind: 'generation', groupSlot: `selection-${index + 1}`, groupCover: index === 0 } : undefined,
      }, { assertCurrent: () => {
        const current = useBoard.getState();
        const source = (current.activeId === board.activeId ? current.nodes : current.boards[board.activeId]?.nodes)?.find(row => row.id === node.id);
        if (!source || nodePreviewMedia(source)?.src !== src) throw Error('原图已变化，未收录旧图片');
      } });
      if (!item) throw Error('资产库未能保存此图片');
      result.succeeded++;
    } catch (error) { failure(result, node, error); }
  }
  await summary('已存入资产库', result);
  return result;
}

/** 复用跨批次本地限流；每项生成新节点，不修改原图，不调用付费编辑。 */
export async function runSelectedLocalEdit(ids: readonly string[], operation: MultiSelectLocalEdit): Promise<BatchActionResult> {
  const [{ useBoard }, edit, { withQuickLocalTask }, placement, { beginTask, endTask, abortNodeTasks, updateTask }, { uid }, { pushError }] = await Promise.all([
    import('./stores/boardStore'), import('./nodeEdit'), import('./quickElementRules'), import('./nodePlacement'),
    import('./runControl'), import('./utils'), import('./stores/uiStore'),
  ]);
  const origin = useBoard.getState(), result = emptyResult(), label = operation.kind === 'denoise' ? '批量本地去噪' : '批量调整尺寸';
  const rows = selectSnapshot(origin.nodes, ids).flatMap(node => {
    const media = nodePreviewMedia(node); return media?.kind === 'image' ? [{ node, src: media.src }] : [];
  });
  const groupId = rows.length > 1 ? `edit:${origin.activeId}:selection:${operation.kind}:${rows.map(row => row.node.id).join(',')}` : undefined;
  const taskId = `multiLocal:${uid()}`, signal = beginTask(taskId, label, { boardId: origin.activeId, scope: 'global', batchNodes: rows.map(row => row.node.id), batchProgress: { completed: 0, total: rows.length } });
  let currentId: string | undefined;
  const cancelCurrent = () => { if (currentId) abortNodeTasks(currentId); };
  signal.addEventListener('abort', cancelCurrent);
  try {
    for (const [index, { node, src }] of rows.entries()) {
      if (signal.aborted || useBoard.getState().activeId !== origin.activeId) { result.cancelled = true; break; }
      try {
        await withQuickLocalTask(signal, async () => {
          const board = useBoard.getState(), current = board.nodes.find(row => row.id === node.id);
          if (board.activeId !== origin.activeId || !current || nodePreviewMedia(current)?.src !== src) throw Error('原图已变化，未执行旧任务');
          const assetGroup = groupId ? { groupId, groupLabel: label, groupKind: 'generation' as const, groupSlot: `source-${node.id}`, groupCover: index === 0 } : undefined;
          if (operation.kind === 'denoise') {
            currentId = node.id;
            const before = new Set(board.nodes.map(row => row.id));
            await edit.applyDenoiseLocal(node.id, operation.strength, assetGroup);
            const after = useBoard.getState();
            const nodes = after.activeId === origin.activeId ? after.nodes : after.boards[origin.activeId]?.nodes ?? [];
            const edges = after.activeId === origin.activeId ? after.edges : after.boards[origin.activeId]?.edges ?? [];
            if (!signal.aborted && !nodes.some(row => !before.has(row.id) && row.type === 'image' &&
              edges.some(edge => edge.source === node.id && edge.target === row.id))) throw Error('去噪未产生新图片，请查看报错中心');
          } else {
            // 就地尺寸函数作用于本次新建图片，保留原节点与所有原参数。
            const rect = placement.nodePlacementRects(board.nodes).find(row => row.id === node.id)!;
            const data = { src, status: 'done', name: `${nameOf(node)} · 调整尺寸`, dims: current.data.dims };
            const position = placement.findNodePlacement({ nodes: board.nodes, anchor: { x: rect.x + rect.width + 140, y: rect.y }, size: placement.estimateNodeSize({ type: 'image', data }) });
            const outputId = `n_${uid(8)}`;
            board.insertFragment([{ id: outputId, type: 'image', position, data }],
              [{ id: `e_${uid(8)}`, source: node.id, target: outputId, sourceHandle: 'out', targetHandle: 'in' }],
              { expectedBoardId: origin.activeId, preserveSelection: true, background: true });
            currentId = outputId;
            await edit.applyResize(outputId, operation.params, assetGroup);
            const after = useBoard.getState();
            const output = (after.activeId === origin.activeId ? after.nodes : after.boards[origin.activeId]?.nodes)?.find(row => row.id === outputId);
            if (!signal.aborted && (!output || output.data.status !== 'done')) throw Error(String(output?.data.error ?? '尺寸调整未完成'));
          }
        });
        if (signal.aborted) { result.cancelled = true; break; }
        result.succeeded++;
      } catch (error) {
        if (signal.aborted) { result.cancelled = true; break; }
        failure(result, node, error); pushError(label, messageOf(error));
      } finally { currentId = undefined; updateTask(taskId, { batchProgress: { completed: index + 1, total: rows.length }, progress: `${index + 1}/${rows.length}` }, signal); }
    }
  } finally { signal.removeEventListener('abort', cancelCurrent); endTask(taskId, signal, { cancelled: result.cancelled, error: result.failed ? `${result.failed} 项未完成` : undefined }); }
  await summary(label, result);
  return result;
}
