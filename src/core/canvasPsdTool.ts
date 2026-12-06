import type { CapabilityDef } from './capability/types';
import { useBoard, flushBoards } from './stores/boardStore';
import { agentFingerprint } from './agentRuntime/fingerprint';

/** 未保存文件时清掉临时记录；部分保存保留真实路径与失败原因。 */
export async function discardFailedPsdRecord(boardId: string, nodeId: string, error: unknown): Promise<void> {
  const current = useBoard.getState(), original = current.activeId === boardId ? undefined : current.boards[boardId];
  const record = (current.activeId === boardId ? current.nodes : original?.nodes)?.find(n => n.id === nodeId), saved = record?.data.psdExports;
  if (Array.isArray(saved) && saved.some(file => file && typeof file.path === 'string' && file.path.trim())) {
    current.updateData(nodeId, { status: 'error', progress: undefined, error: error instanceof Error ? error.message : String(error) }, { result: true, boardId });
  } else if (record) {
    if (current.activeId === boardId) current.removeNode(nodeId);
    else if (original) {
      // 切板后只清理本次未产出文件的记录，不切换画布或动用户当前选区。
      useBoard.setState({ boards: { ...current.boards, [boardId]: { ...original, nodes: original.nodes.filter(n => n.id !== nodeId), edges: original.edges.filter(e => e.source !== nodeId && e.target !== nodeId) } } });
      await flushBoards();
    }
  }
}

export const canvasPsdExportTool: CapabilityDef<{ nodeIds?: string[]; title?: string }> = {
  id: 'canvas.export_psd', title: '导出分层 PSD', risk: 'write',
  meta: { category: 'asset', costClass: 'free-local', output: 'asset', landsOnCanvas: true },
  description: '将选中普通组、图片和文字按原图分辨率与当前位置本地导出分层PSD，设计稿沿用画板。配字独立文字层，本机字体可编辑，否则位图并说明。免费无模型；按保存目录与命名模板落盘，浏览器下载。nodeIds默认本轮选区，title可选；单张图片只一层，不自动拆层。',
  inputSchema: { type: 'object', properties: { nodeIds: { type: 'array', minItems: 1, maxItems: 128, uniqueItems: true, items: { type: 'string', maxLength: 256 } }, title: { type: 'string', maxLength: 200 } } },
  validationIsPure: true,
  validate(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k => !['nodeIds', 'title'].includes(k))) throw Error('PSD 导出只接受成果节点和作品标题');
    const args = value as { nodeIds?: string[]; title?: string };
    if (args.nodeIds !== undefined && (!Array.isArray(args.nodeIds) || !args.nodeIds.length || args.nodeIds.length > 128 || args.nodeIds.some(id => typeof id !== 'string' || !id || id.length > 256) || new Set(args.nodeIds).size !== args.nodeIds.length)) throw Error('请选择有效且不重复的成果节点');
    if (args.title !== undefined && (typeof args.title !== 'string' || !args.title.trim() || args.title.length > 200 || /[\u0000-\u001f]/u.test(args.title))) throw Error('作品标题须为1至200字');
    return { ...(args.nodeIds ? { nodeIds: [...args.nodeIds] } : {}), ...(args.title ? { title: args.title.trim() } : {}) };
  },
  confirm: () => ({ type: 'none' }),
  idemKey(args, ctx) {
    const b = useBoard.getState(), ids = args.nodeIds ?? ctx?.selectedNodeIds ?? b.nodes.filter(n => n.selected).map(n => n.id);
    return agentFingerprint({ boardId: ctx?.boardId ?? b.activeId, turn: ctx?.assistantTurn?.messageId, args, nodes: b.nodes.filter(n => ids.includes(n.id) || n.parentId && ids.includes(n.parentId)) });
  },
  async run(args, ctx) {
    const b = useBoard.getState(), boardId = ctx.boardId ?? b.activeId, ids = args.nodeIds ?? ctx.selectedNodeIds ?? b.nodes.filter(n => n.selected).map(n => n.id);
    if (b.activeId !== boardId || !b.loaded || !ids.length || ids.some(id => !b.nodes.some(n => n.id === id))) throw Error('请选择当前画布上的图片、文字或图层组');
    ctx.signal?.throwIfAborted();
    const { exportCanvasPsd, psdFileSummary } = await import('./agentRuntime/psdExportHost'); ctx.signal?.throwIfAborted();
    if (useBoard.getState().activeId !== boardId) throw Error('已切换画布，请在当前画布重新选择成果');
    const selected = b.nodes.filter(n => ids.includes(n.id)), x = Math.max(...selected.map(n => n.position.x + (n.measured?.width ?? 320))) + 48;
    const nodeId = useBoard.getState().addNode('imageEdit', { x, y: selected[0].position.y }, { agentCapability: 'psdExport', operation: 'psdExport', status: 'running', progress: '正在导出分层 PSD…' }, boardId);
    try {
      const files = await exportCanvasPsd({ boardId, nodeIds: ids, title: args.title, recordNodeId: nodeId, signal: ctx.signal });
      useBoard.getState().updateData(nodeId, { status: 'done', progress: undefined, productionReady: true, agentSummary: files.map(psdFileSummary).join('；') }, { result: true });
      return { text: files.map(file => `${psdFileSummary(file)} · ${file.storage === 'file' ? file.path : '已交给浏览器下载：' + file.fileName}\n${file.resolutionNote ?? `实际尺寸 ${file.width}×${file.height} 像素。`}${file.fallbackText.length ? '\n位图文字：' + file.fallbackText.join('；') : ''}${file.notices?.length ? '\n' + file.notices.join('\n') : ''}`).join('\n'),
        data: { files: files.map(({ preview: _preview, ...file }) => file), nodeId } };
    } catch (error) { await discardFailedPsdRecord(boardId, nodeId, error); throw error; }
  },
};
