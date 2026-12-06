/** 手动表情包只组织现有生图节点和本地处理，不在此提交模型请求。 */
import { useBoard, outPortType } from './stores/boardStore';
import { resolveModelCard } from './stores/settingsStore';
import { beginTask, endTask, abortNode, isAbortError, taskSignal } from './runControl';
import { nodeMainImage } from './nodeImages';
import { absoluteNodePosition } from './groupLayout';
import { tileLayout } from './gridGeometry';
import { imageFamily, grsaiGptRoute, transparentBackgroundSupport } from './modelMeta';
import { isStickerPreset, normalizeStickerExpressions } from './stickerPresets';
import { presetById } from './gridPresets';
import { isTauri, sanitizeFilename, uid } from './utils';
import type { AiPreset } from './aiPresets';
import type { AppNode, ImageGenData, GroupData, NodeKind } from './types';
import type { StickerBackground, StickerKeyColor } from './stickerSplit';
import type { StickerCaptionOptions } from './stickerCaption';

function boardSnapshot(boardId: string) {
  const state = useBoard.getState();
  if (!state.loaded || !state.boards[boardId] || state.archived[boardId]) throw new DOMException('原画布已关闭，处理已取消', 'AbortError');
  return state.activeId === boardId ? state : state.boards[boardId];
}

/** 原图变更、删除或关闭画布均取消旧处理；切换画布时结果仍归原画布。 */
async function stickerCommand<T>(nodeId: string, label: string, command: (context: { boardId: string; node: AppNode; signal: AbortSignal; check: () => void }) => Promise<T>, externalSignal?: AbortSignal): Promise<T> {
  const initial = useBoard.getState(), boardId = initial.activeId;
  const node = initial.nodes.find(row => row.id === nodeId);
  if (!node) throw Error('当前节点已不存在，请重新选择图片');
  const source = nodeMainImage(node, initial.nodes, initial.edges), key = `sticker:${boardId}:${nodeId}`;
  if (taskSignal(key)) throw Error('这项处理正在进行，请稍候');
  const signal = beginTask(key, label, { nodeId, boardId, cancellable: true });
  const check = () => {
    signal.throwIfAborted(); externalSignal?.throwIfAborted();
    const current = boardSnapshot(boardId), latest = current.nodes.find(row => row.id === nodeId);
    if (!latest || nodeMainImage(latest, current.nodes, current.edges) !== source) throw new DOMException('原图已变化，处理已取消', 'AbortError');
  };
  const cancel = () => abortNode(key);
  externalSignal?.addEventListener('abort', cancel, { once: true });
  const unsubscribe = useBoard.subscribe(() => { try { check(); } catch { cancel(); } });
  let error: string | undefined;
  try { check(); return await command({ boardId, node, signal, check }); }
  catch (failure) { if (!isAbortError(failure)) error = failure instanceof Error ? failure.message : String(failure); throw failure; }
  finally { unsubscribe(); externalSignal?.removeEventListener('abort', cancel); endTask(key, signal, { error }); }
}

/** 配置完成后仅铺节点，用户仍需手动点击生成。 */
export async function spawnStickerPresetNode(srcId: string, preset: AiPreset, scene: string, expressions?: string[], background?: StickerBackground, signal?: AbortSignal, captionOptions?: StickerCaptionOptions, options: { modelId?: string; subject?: string } = {}): Promise<string | undefined> {
  if (!isStickerPreset(preset.gridPresetId)) throw Error('请选择表情包模板');
  return stickerCommand(srcId, '准备表情包', async context => {
    const source = nodeMainImage(context.node);
    if (!source) throw Error('当前节点还没有参考图片');
    const card = resolveModelCard('image', options.modelId), support = transparentBackgroundSupport(grsaiGptRoute(card));
    let keyColor: StickerKeyColor | undefined;
    if (background === 'key' || !support.supported) {
      const { chooseStickerKeyColorFromImage } = await import('./stickerPixelClient'); context.check();
      keyColor = await chooseStickerKeyColorFromImage(source, context.signal); context.check();
    }
    const { buildAgentCreativePreset } = await import('./agentRuntime/derivedCapabilities/creativePreset'); context.check();
    const plan = buildAgentCreativePreset({ presetId: preset.id, scene, modelId: options.modelId, ...(options.subject ? { subject: options.subject } : {}), ...(expressions ? { expressions } : {}), ...(background ? { background: support.supported ? background : 'key' } : {}), ...captionOptions }, imageFamily(card), { transparentSupported: support.supported, keyColor });
    const current = boardSnapshot(context.boardId), position = absoluteNodePosition(current.nodes, context.node), id = 'n_' + uid(8);
    const image: AppNode = { id, type: 'imageGen', position: { x: position.x + (context.node.measured?.width ?? 320) + 140, y: position.y },
      data: { size: 'default', results: [], picked: 0, ...plan.imageData, name: preset.label } };
    context.check();
    useBoard.getState().insertFragment([image], [{ id: 'e_' + uid(8), source: srcId, target: id, sourceHandle: 'out', targetHandle: 'in' }], { expectedBoardId: context.boardId, preserveSelection: true, background: true });
    return id;
  }, signal);
}

/** 表情缩略图之间留出说明文字空间；只改变画布排布，不改图片像素。 */
function stickerLayout(cells: Array<{ w: number; h: number }>, cols: number, scale: number) {
  const layout = tileLayout(cells, cols, scale), gap = 16, foot = 32;
  return { w: layout.w + Math.max(0, Math.min(cols, cells.length) - 1) * gap, h: layout.h + Math.ceil(cells.length / cols) * foot,
    positions: layout.positions.map((pos, i) => ({ ...pos, x: pos.x + i % cols * gap, y: pos.y + Math.floor(i / cols) * foot })) };
}

/** 表情包重排保留图片下方的拆分说明区域。 */
export function reflowStickerGroup(gid: string, cols: number): void {
  const state = useBoard.getState(), group = state.nodes.find(node => node.id === gid && node.type === 'group');
  if (!group?.data.stickerPack) return;
  const members = groupImageMembers(state.nodes, state.edges, gid);
  if (!members.length) return;
  cols = Math.max(1, Math.min(members.length, Math.floor(cols) || 3));
  const layout = stickerLayout(members.map(node => (node.data as { tileSize?: { w: number; h: number } }).tileSize ?? { w: 240, h: 240 }), cols, 1);
  state.placeGroupMembers(gid, Object.fromEntries(members.map((node, i) => [node.id, { x: 24 + layout.positions[i].x, y: 56 + layout.positions[i].y }])), { w: layout.w + 48, h: layout.h + 80 });
  useBoard.getState().updateData(gid, { storyCols: cols });
}

/** 按模板阅读顺序拆出透明 PNG；一次插入整组，可一步撤销。 */
export async function createStickerGroup(srcId: string, signal?: AbortSignal): Promise<string | undefined> {
  return stickerCommand(srcId, '拆出表情', async context => {
    const source = nodeMainImage(context.node), data = context.node.data as ImageGenData, preset = presetById(data.gridPresetId);
    if (!source || !preset || !isStickerPreset(preset.id)) throw Error('请先生成一张表情宫格，再拆出表情');
    const background = data.stickerBackground ?? (data.background === 'transparent' ? 'transparent' : 'key');
    const keyColor = background === 'key' ? data.stickerKeyColor ?? '#00FF00' : undefined;
    const expressions = normalizeStickerExpressions(preset.n, data.stickerExpressions);
    const { splitStickerImage } = await import('./stickerPixelClient'); context.check();
    const result = await splitStickerImage(source, { n: preset.n, background, keyColor }, context.signal); context.check();
    const { captionStickerCells } = await import('./stickerCaption'); context.check();
    const cells = await captionStickerCells(result.cells, { captions: data.stickerCaptions, captionPosition: data.stickerCaptionPosition, captionStyle: data.stickerCaptionStyle }, context.signal, context.check); context.check();
    const current = boardSnapshot(context.boardId), position = absoluteNodePosition(current.nodes, context.node), gid = 'n_' + uid(8), ids = result.cells.map(() => 'n_' + uid(8));
    const layout = stickerLayout(result.cells, preset.n, 240 / Math.max(...result.cells.map(cell => cell.w)));
    const split = { method: result.method, reason: result.reason, background, keyColor };
    const group: AppNode = { id: gid, type: 'group', selected: false, position: { x: position.x + (context.node.measured?.width ?? 320) + 140, y: position.y },
      style: { width: layout.w + 48, height: layout.h + 80 }, data: { status: 'idle', title: '表情包', layerGroup: true, frameless: true, stickerPack: true, storyOrder: ids, storyCols: preset.n, showOrder: false, stickerSplit: split } };
    const members: AppNode[] = cells.map((cell, i) => ({ id: ids[i], type: 'image', parentId: gid, position: { x: 24 + layout.positions[i].x, y: 56 + layout.positions[i].y },
      data: { src: cell.src, status: 'done', resultTestModel: data.resultTestModel === true, name: expressions[i], storyTile: true, tileSize: { w: layout.positions[i].w, h: layout.positions[i].h },
        ...(cell.caption ? { caption: { ...cell.caption, sourceNodeId: srcId }, reportDetail: `配字「${cell.caption.text}」；本机字体 ${cell.caption.fontUsed}，字号 ${cell.caption.fontSize.toFixed(1)} 像素；${cell.caption.captionStyle === 'cartoon' ? '卡通样式，加粗描边' : '白字黑描边'}${cell.caption.fontFallback ? '（本机未找到卡通字体，已使用默认字体）' : ''}，配字范围外保留原像素。` } : {}),
        stickerSplit: { ...split, index: i, rect: cell.rect, offset: cell.offset, transparentRatio: cell.transparentRatio, edgeChangedPixels: cell.edgeChangedPixels, edgeMaxDifference: cell.edgeMaxDifference } } }));
    context.check();
    useBoard.getState().insertFragment([group, ...members], ids.map(id => ({ id: 'e_' + uid(8), source: srcId, target: id, sourceHandle: 'out', targetHandle: 'in' })), { expectedBoardId: context.boardId, preserveSelection: true, background: true });
    // 拆出的每张表情成组收录资产库（同组一张叠卡）；收录失败不影响已拆出的画布结果。
    void import('./stores/assetStore').then(({ useAssets }) => Promise.all(cells.map((cell, i) => useAssets.getState().collect({
      src: cell.src, kind: 'image', prompt: `表情包 · ${expressions[i]}${cell.caption ? ` · ${cell.caption.text}` : ''}`, nodeId: ids[i], boardId: context.boardId,
      group: { groupId: gid, groupLabel: '表情包', groupSlot: `sticker-${i}`, ...(i === 0 ? { groupCover: true } : {}) } })))).catch(() => {});
    return gid;
  }, signal);
}

/** 只接受有真实图片输出的直接成员；已保存顺序优先，余下成员按阅读序补在末尾。 */
export function groupImageMembers(nodes: AppNode[], edges: Parameters<typeof nodeMainImage>[2], gid: string): AppNode[] {
  const group = nodes.find(node => node.id === gid && node.type === 'group'), members = nodes.filter(node => node.parentId === gid);
  if (!group || !members.length || members.some(node => outPortType(node.type as NodeKind, node.data) !== 'image' || !nodeMainImage(node, nodes, edges))) return [];
  const order = (group.data as GroupData).storyOrder ?? [];
  return [...members].sort((a, b) => {
    const ai = order.indexOf(a.id), bi = order.indexOf(b.id);
    if (ai >= 0 || bi >= 0) return (ai < 0 ? order.length : ai) - (bi < 0 ? order.length : bi);
    return a.position.y - b.position.y || a.position.x - b.position.x;
  });
}

/** 图片统一编码 PNG，图片包只含成员图片；没有模型或网络执行权限。 */
export async function exportGroupImagePackage(gid: string): Promise<string | null> {
  return stickerCommand(gid, '导出图片包', async context => {
    const current = boardSnapshot(context.boardId), members = groupImageMembers(current.nodes, current.edges, gid);
    if (!members.length) throw Error('请选一个所有成员都有图片的组');
    const snapshots = members.map(node => ({ id: node.id, src: nodeMainImage(node, current.nodes, current.edges)!, name: String(node.data.name ?? node.data.title ?? '图片') }));
    const check = () => {
      context.check();
      const latest = boardSnapshot(context.boardId), rows = groupImageMembers(latest.nodes, latest.edges, gid);
      if (rows.length !== snapshots.length || rows.some((row, i) => row.id !== snapshots[i].id || nodeMainImage(row, latest.nodes, latest.edges) !== snapshots[i].src || String(row.data.name ?? row.data.title ?? '图片') !== snapshots[i].name)) throw new DOMException('组内图片或顺序已变化，请重新导出', 'AbortError');
    };
    const { default: JSZip } = await import('jszip'); check();
    const { imagePng, imagePixelBytes } = await import('./imagePixels'); check();
    const zip = new JSZip();
    for (const [i, row] of snapshots.entries()) {
      const png = await imagePng(row.src, { signal: context.signal }); check();
      const { bytes } = await imagePixelBytes(png, context.signal); check();
      zip.file(`${String(i + 1).padStart(2, '0')}_${sanitizeFilename(row.name) || '图片'}.png`, bytes);
    }
    const bytes = await zip.generateAsync({ type: 'uint8array' }); check();
    const filename = `${sanitizeFilename(String(context.node.data.title ?? '图片包')) || '图片包'}.zip`;
    if (isTauri) {
      const { save } = await import('@tauri-apps/plugin-dialog'); check();
      const path = await save({ defaultPath: filename, filters: [{ name: '图片包', extensions: ['zip'] }] }); check();
      if (!path) return null;
      const { writeFile } = await import('@tauri-apps/plugin-fs'); check();
      await writeFile(path, bytes); return path;
    }
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' })), link = document.createElement('a');
    link.href = url; link.download = filename; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    return filename;
  });
}
