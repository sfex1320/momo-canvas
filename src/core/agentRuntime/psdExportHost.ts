import type { AgentQualityCheck, AgentRuntimeRun, AgentRuntimeTask, AgentTextRequest, AppNode, PosterFont, AssetItem } from '../types';
import type { AgentStepResult } from './scheduler';
import type { PsdSaveReceipt } from '../psdExportSave';
import { useBoard, flushBoards } from '../stores/boardStore';
import { useSettings } from '../stores/settingsStore';
import { agentFingerprint } from './fingerprint';
import { getAgentRun } from './store';
import { isTauri, uid } from '../utils';

/** 文件记录独立于图片资产：保存到用户目录，不另复制到应用数据目录。 */
export type AgentPsdFile = PsdSaveReceipt & {
  id: string; title: string; width: number; height: number; layerCount: number; editableTextCount: number;
  fallbackText: string[]; checks: AgentQualityCheck[]; sourceNodeIds: string[]; sourceSignature: string;
  notices?: string[];
  resolutionNote?: string;
  pendingVerification?: boolean;
  layerNames: string[]; preview: string; createdAt: number;
};
type ExportOptions = { boardId: string; nodeIds: string[]; title?: string; recordNodeId?: string; signal?: AbortSignal; assertCurrent?: () => void; agentRun?: AssetItem['agentRun'] };
const exportOwners = new Set<string>();
export function psdFileSummary(file: Pick<AgentPsdFile, 'layerCount' | 'editableTextCount'>): string { return `PSD · ${file.layerCount} 层（文字 ${file.editableTextCount} 层可编辑）`; }

function sourceNodes(nodes: AppNode[], ids: string[]): AppNode[] {
  const included = new Set(ids); let changed = true;
  while (changed) {
    changed = false;
    for (const n of nodes) {
      if (n.parentId && (included.has(n.parentId) || included.has(n.id)) && !included.has(included.has(n.id) ? n.parentId : n.id)) { included.add(included.has(n.id) ? n.parentId : n.id); changed = true; }
      const referenceGroup = (n.data.quickElementJob as { assembly?: { groupId?: string } } | undefined)?.assembly?.groupId;
      if (referenceGroup && included.has(referenceGroup) && !included.has(n.id)) { included.add(n.id); changed = true; }
      const captionSource = (n.data.caption as { sourceNodeId?: string } | undefined)?.sourceNodeId;
      if (included.has(n.id) && captionSource && nodes.some(v => v.id === captionSource) && !included.has(captionSource)) { included.add(captionSource); changed = true; }
    }
  }
  return nodes.filter(n => included.has(n.id));
}
function sourceSignature(nodes: AppNode[], ids: string[]) {
  return agentFingerprint(sourceNodes(nodes, ids).map(n => ({ id: n.id, type: n.type, parentId: n.parentId, position: n.position, measured: n.measured, style: n.style, width: n.width, height: n.height, zIndex: n.zIndex, hidden: n.hidden,
    data: Object.fromEntries(Object.entries(n.data).filter(([key]) => !['psdExports'].includes(key))) })));
}
function thumbnail(src: string): Promise<string> {
  return new Promise((resolve, reject) => { const image = new Image(); image.onload = () => { const scale = Math.min(1, 360 / Math.max(image.naturalWidth, image.naturalHeight)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(image.naturalWidth * scale)); c.height = Math.max(1, Math.round(image.naturalHeight * scale)); c.getContext('2d')!.drawImage(image, 0, 0, c.width, c.height); resolve(c.toDataURL('image/png')); }; image.onerror = () => reject(Error('无法生成 PSD 成果预览')); image.src = src; });
}
function appendFiles(nodeId: string, files: AgentPsdFile[], boardId: string) {
  const board = useBoard.getState(), node = (board.activeId === boardId ? board.nodes : board.boards[boardId]?.nodes)?.find(n => n.id === nodeId);
  if (!node) return; // 用户已删除记录时不重建节点，错误信息仍会列出已写文件路径。
  const previous = Array.isArray(node.data.psdExports) ? node.data.psdExports as AgentPsdFile[] : [];
  useBoard.getState().updateData(nodeId, { psdExports: [...previous.filter(f => !files.some(v => v.id === f.id)), ...files].slice(-32) }, { result: true, boardId });
}
async function registerFile(file: AgentPsdFile, options: ExportOptions, guard: () => void) {
  const { useAssets, flushAssets } = await import('../stores/assetStore'); guard();
  if (!useAssets.getState().loaded) { await useAssets.getState().init(); guard(); }
  const item: AssetItem = { id: file.id, kind: 'other', name: file.fileName, path: file.path, externalFile: true, mime: 'image/vnd.adobe.photoshop', size: file.byteLength,
    width: file.width, height: file.height, thumb: file.preview, source: 'canvas', boardId: options.boardId, nodeId: options.recordNodeId,
    model: '本地分层 PSD', createdAt: file.createdAt, agentRun: options.agentRun, tags: ['PSD', '分层设计'] };
  guard(); useAssets.setState(state => ({ items: [item, ...state.items] }));
  await flushAssets(); guard();
}

/** 选区在每个异步边界复核；编码和字体读取按需加载。 */
export async function exportCanvasPsd(options: ExportOptions): Promise<AgentPsdFile[]> {
  const { boardId, signal } = options;
  if (exportOwners.has(boardId)) throw Error('当前画布正在导出 PSD，请等待完成');
  const initial = useBoard.getState();
  if (!initial.loaded || initial.activeId !== boardId || !options.nodeIds.length || options.nodeIds.some(id => !initial.nodes.some(n => n.id === id))) throw Error('请选择当前画布的成果节点或图层组');
  const ids = [...new Set(options.nodeIds)], stamp = sourceSignature(initial.nodes, ids), cfg = { ...useSettings.getState().settings.save }, cfgStamp = agentFingerprint(cfg);
  const guard = () => { signal?.throwIfAborted(); options.assertCurrent?.(); const b = useBoard.getState(); if (!b.loaded || b.activeId !== boardId || options.recordNodeId && !b.nodes.some(n => n.id === options.recordNodeId) || ids.some(id => !b.nodes.some(n => n.id === id)) || sourceSignature(b.nodes, ids) !== stamp || agentFingerprint(useSettings.getState().settings.save) !== cfgStamp) throw Error('导出期间画布成果、排版或保存设置已变化，旧结果未继续采用'); };
  exportOwners.add(boardId);
  const completed: AgentPsdFile[] = [], written: AgentPsdFile[] = [];
  try {
    guard(); let fonts: PosterFont[] = [];
    if (isTauri) { const { posterFonts } = await import('../services/posterLocal'); guard(); try { fonts = await posterFonts(true); } catch { signal?.throwIfAborted(); /* 真实清单不可读时保留位图并逐行说明。 */ } guard(); }
    const { collectCanvasPsdLayers } = await import('../canvasPsdLayers'), { buildVerifiedPsd, verifyPsdBytes } = await import('../psdExportCodec'), { savePsdExport } = await import('../psdExportSave'); guard();
    const groups = ids.filter(id => { const n = initial.nodes.find(n => n.id === id)!; return n.type === 'group' && (n.data.layerCanvasSize || n.data.posterJob); });
    const batches = groups.length === ids.length ? groups.map(id => [id]) : [ids];
    for (const batch of batches) {
      guard(); const layers = await collectCanvasPsdLayers(initial.nodes, batch, { title: batches.length === 1 ? options.title : undefined, fonts, boardId, assertCurrent: guard }); guard();
      const built = await buildVerifiedPsd(layers, fonts); guard();
      const recordBase = { id: `psd_${uid(16)}`, title: layers.title, width: layers.width, height: layers.height, layerCount: built.layerCount, editableTextCount: built.editableTextCount, fallbackText: built.fallbackText, notices: layers.notices, resolutionNote: layers.resolutionNote,
        sourceNodeIds: layers.nodeIds, sourceSignature: sourceSignature(initial.nodes, layers.nodeIds), layerNames: built.manifest.layers.map(l => l.name), preview: '', createdAt: Date.now() };
      const saved = await savePsdExport({ bytes: built.bytes, title: layers.title, width: layers.width, height: layers.height, onWritten(receipt) {
        const file: AgentPsdFile = { ...receipt, ...recordBase, pendingVerification: true, checks: [...built.checks, { rule: 'psd-saved', passed: false, evidence: '文件已写入，本次导出检查尚未完成' }] };
        written.push(file);
        // 只补记本轮已写路径，允许定向写回原画布；不采用变化后的旧图像结果。
        if (options.recordNodeId) appendFiles(options.recordNodeId, [file], boardId);
      } }, cfg, guard); guard();
      const { fetchBytes } = await import('../services/assetFiles'); guard();
      const actual = await fetchBytes(saved.path, { maxBytes: saved.byteLength, assertCurrent: guard }); guard(); const checks = await verifyPsdBytes(actual.bytes, built.manifest); guard();
      checks.push({ rule: 'psd-saved', passed: true, evidence: saved.storage === 'file' ? '已按保存目录和命名模板写入，读回字节与 PSD 内容检查均通过' : '浏览器下载已发起，下载源字节读回校验通过；浏览器最终落盘位置由下载设置决定' });
      const preview = await thumbnail(built.preview); guard();
      const file: AgentPsdFile = { ...saved, ...recordBase, pendingVerification: false, checks, preview };
      if (options.recordNodeId) { appendFiles(options.recordNodeId, [file], boardId); guard(); await flushBoards(); guard(); }
      await registerFile(file, options, guard); guard();
      completed.push(file);
    }
    return completed;
  } catch (error) {
    // 多比例中已保存的文件仍保留真实路径，不将部分交付说成全部通过。
    if (written.length) {
      if (options.recordNodeId) await flushBoards();
      const failure = Error(`${error instanceof Error ? error.message : String(error)}；已保存 ${written.length} 份 PSD，本次导出未完成：${written.map(f => f.path).join('；')}`);
      if (error instanceof Error) failure.name = error.name; throw failure;
    }
    throw error;
  } finally { exportOwners.delete(boardId); }
}

function taskSources(run: AgentRuntimeRun, task: AgentRuntimeTask): string[] {
  if (run.designBinding && task.dependsOn.includes(run.designBinding.taskId)) return Object.values(run.designBinding.current).flatMap(id => { const d = run.designBinding!.deliveries.find(d => d.id === id); return d?.status === 'current' ? [d.groupId] : []; });
  return [...task.dependsOn.map(id => run.tasks.find(t => t.id === id)?.nodeId).filter((id): id is string => !!id), ...task.inputs];
}
export async function inspectAgentPsdExport(run: AgentRuntimeRun, task: AgentRuntimeTask): Promise<void> {
  if (useBoard.getState().activeId !== run.boardId || task.kind !== 'psdExport') throw Error('PSD 导出不属于当前画布');
  if (!run.designBinding && !taskSources(run, task).length) throw Error('PSD 导出缺少已完成的图片、文字或图层组');
}
export async function executeAgentPsdExport(run: AgentRuntimeRun, task: AgentRuntimeTask,
  submit: (request?: AgentTextRequest) => Promise<void | import('../types').AgentImageRequestHooks>, signal: AbortSignal, assertCurrent?: () => void): Promise<AgentStepResult> {
  const guard = () => { signal.throwIfAborted(); assertCurrent?.(); };
  guard(); await submit(); guard();
  const update = (patch: Record<string, unknown>) => { guard(); useBoard.getState().updateData(task.nodeId, patch, { result: true }); };
  update({ status: 'running', progress: '准备分层 PSD…', error: undefined, productionReady: false, psdExports: [] });
  try {
    if (run.designBinding) { const { ensureAgentPsdDesignDeliveries } = await import('./designDelivery'); guard(); await ensureAgentPsdDesignDeliveries(run.id, signal); guard(); }
    const live = getAgentRun(run.id), ids = taskSources(live, task);
    update({ progress: '正在保存并读回校验 PSD…' });
    const attempt = live.tasks.find(t => t.id === task.id)?.attempts.slice(-1)[0]; if (!attempt) throw Error('PSD 导出缺少本轮提交记录');
    const files = await exportCanvasPsd({ boardId: run.boardId, nodeIds: ids, title: typeof task.data.title === 'string' ? task.data.title : undefined, recordNodeId: task.nodeId, signal, assertCurrent: guard,
      agentRun: { runId: run.id, taskId: task.id, attemptId: attempt.id, inputAssetIds: task.dependsOn.flatMap(id => live.tasks.find(t => t.id === id)?.outputAssetIds ?? []), version: run.revision } }); guard();
    update({ status: 'done', progress: undefined, progressPct: 100, productionReady: true, agentSummary: files.map(psdFileSummary).join('；'), resultW: files[0].width, resultH: files[0].height });
    return reviewAgentPsdExport(getAgentRun(run.id), task, { status: 'done', outputs: files.map(f => f.path), assetIds: files.map(f => f.id) }, guard, signal);
  } catch (error) { update({ status: 'error', progress: undefined, error: error instanceof Error ? error.message : String(error) }); throw error; }
}

/** 保存检查与输入快照绑定；重新审核只读取原文件，不重新导出或调用模型。 */
export async function reviewAgentPsdExport(run: AgentRuntimeRun, task: AgentRuntimeTask, result: AgentStepResult,
  assertCurrent?: () => void, signal?: AbortSignal): Promise<AgentStepResult> {
  signal?.throwIfAborted(); assertCurrent?.();
  const node = useBoard.getState().nodes.find(n => n.id === task.nodeId), files = node?.data.psdExports as AgentPsdFile[] | undefined;
  const liveTask = getAgentRun(run.id).tasks.find(t => t.id === task.id), attempt = liveTask?.attempts.slice(-1)[0];
  if (!files?.length || !attempt || files.length !== result.outputs.length || files.some((f, i) => f.path !== result.outputs[i])) throw Error('PSD 文件记录与本轮输出不符');
  const recordSignature = agentFingerprint(files);
  const guard = () => {
    signal?.throwIfAborted(); assertCurrent?.();
    const board = useBoard.getState(), live = getAgentRun(run.id), current = live.tasks.find(t => t.id === task.id), currentAttempt = current?.attempts.slice(-1)[0];
    if (!board.loaded || board.activeId !== run.boardId || live.revision !== run.revision || live.status === 'canceled' || current?.nodeId !== task.nodeId || current.kind !== 'psdExport' || currentAttempt?.id !== attempt.id || currentAttempt.signature !== attempt.signature) throw Error('PSD 检查期间任务、画布或提交记录已变化');
    const recorded = board.nodes.find(n => n.id === task.nodeId)?.data.psdExports;
    if (agentFingerprint(recorded) !== recordSignature || files.some(file => sourceSignature(board.nodes, file.sourceNodeIds) !== file.sourceSignature)) throw Error('PSD 对应图层已变化或文件记录变化，请重新导出');
  };
  guard();
  const { fetchBytes } = await import('../services/assetFiles'), { psdBytesHash } = await import('../psdExportSave'), { readPsd } = await import('ag-psd'); guard();
  const checks: AgentQualityCheck[] = [{ rule: 'derived-output', passed: true, evidence: `本轮保存 ${files.length} 份 PSD；路径记录随任务保存，不冒称已收录图片资产` }];
  for (const file of files) {
    if (sourceSignature(useBoard.getState().nodes, file.sourceNodeIds) !== file.sourceSignature || !file.checks.length || !file.checks.every(c => c.passed)) throw Error('PSD 对应图层已变化或此前检查未通过，请重新导出');
    const actual = await fetchBytes(file.path, { maxBytes: file.byteLength, assertCurrent: guard }); guard(); if (await psdBytesHash(actual.bytes) !== file.sha256 || actual.bytes.length !== file.byteLength) throw Error(`PSD 文件已变化或损坏：${file.fileName}`); guard();
    const psd = readPsd(actual.bytes, { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true }), flat = (layers: import('ag-psd').Layer[]): import('ag-psd').Layer[] => layers.flatMap(l => l.children ? flat(l.children) : [l]), layers = flat(psd.children ?? []);
    if (psd.width !== file.width || psd.height !== file.height || layers.length !== file.layerCount || agentFingerprint(layers.map(l => l.name)) !== agentFingerprint(file.layerNames) || layers.filter(l => l.text).length !== file.editableTextCount) throw Error('PSD 读回图层、文字或尺寸与原校验记录不同');
    checks.push(...file.checks);
  }
  guard();
  const { agentTaskOutputFingerprint } = await import('./bridge'); guard(); const outputFingerprint = agentTaskOutputFingerprint(run, task);
  return { ...result, assetIds: files.map(f => f.id), outputFingerprint, quality: checks,
    derived: { schemaVersion: 1, kind: 'psdExport', costClass: 'free-local', runId: run.id, boardId: run.boardId, taskId: task.id, nodeId: task.nodeId, attemptId: attempt.id,
      inputSignature: attempt.signature, outputFingerprint, sourceTaskIds: [...task.dependsOn], inputNodeIds: [...task.inputs], assets: files.map(f => ({ assetId: f.id, kind: 'other', path: f.path, sha256: f.sha256, width: f.width, height: f.height })), checks, engine: 'psdExport', facts: { fileRecords: true, files: files.map(f => ({ name: f.fileName, layerCount: f.layerCount, editableTextCount: f.editableTextCount, fallbackText: f.fallbackText, storage: f.storage })) } } };
}
