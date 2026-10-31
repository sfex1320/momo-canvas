import type { AppNode, ImageData } from '../types';
import type { Edge } from '@xyflow/react';
import { semanticSignature } from '../canvasTask/plan';
import { agentFingerprint } from './fingerprint';

type Board = { loaded?: boolean; activeId: string; nodes: AppNode[]; edges: Edge[] };
type Source = NonNullable<ImageData['conversationAttachment']>;
type Request = { boardId: string; conversationId: string; images: string[]; signal: AbortSignal; expectedNodes?: AppNode[]; expectedEdges?: Edge[] };
type Ports = {
  getBoard: () => Board;
  getConversationId: () => string;
  getReferencedNodeIds?: () => string[];
  isLocalAssetSource?: (src: string) => boolean;
  read: (src: string) => Promise<{ bytes: Uint8Array; mime: string }>;
  toDataUrl: (bytes: Uint8Array, mime: string) => Promise<string>;
  decode: (src: string) => Promise<{ width: number; height: number } | null>;
  imageSource: (node: AppNode, board: Board) => string | undefined;
  insert: (nodes: AppNode[], options: { expectedBoardId: string; preserveSelection: true }) => void;
  flush: () => Promise<void>;
};
const digest = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer))).map(n => n.toString(16).padStart(2, '0')).join('');
const textDigest = (text: string) => digest(new TextEncoder().encode(text));

/** 仅绑定首次多步骤委托的附件；来源跟随原图片节点保存，不建立另一份执行账本。 */
export function createConversationAttachmentBinder(p: Ports) {
  return { async bind(q: Request): Promise<string[]> {
    if (!Array.isArray(q.images) || q.images.length > 6 || q.images.some(src => typeof src !== 'string' || !src)) throw Error('附件须为最多六张有效图片');
    let board = p.getBoard();
    const business = (nodes: AppNode[], edges: Edge[]) => agentFingerprint({ nodes: nodes.map(n => ({ id: n.id, type: n.type, parentId: n.parentId, position: n.position, selected: n.selected, status: n.data.status, rev: n.data.rev, name: n.data.name, signature: semanticSignature(n, edges) })), edges });
    let expected = business(q.expectedNodes ?? board.nodes, q.expectedEdges ?? board.edges);
    const localSources = new Set<string>();
    const current = () => {
      q.signal.throwIfAborted(); const b = p.getBoard();
      if (b.loaded === false || b.activeId !== q.boardId || p.getConversationId() !== q.conversationId || business(b.nodes, b.edges) !== expected || [...localSources].some(src => !p.isLocalAssetSource?.(src))) throw Error('附件准备期间画布、选区或对话已变化，未继续原委托');
      return b;
    };
    current(); if (!q.images.length) return [];
    for (const src of q.images) {
      if (/^data:image\//i.test(src) || board.nodes.some(n => p.imageSource(n, board) === src)) continue;
      if (p.isLocalAssetSource?.(src)) localSources.add(src);
      else throw Error('附件来源须为本轮上传图片、原画布匹配媒体或已登记的本地图片，拒绝任意远程地址');
    }
    const images: Array<{ original: string; src: string; sha256: string; byteLength: number; mime: string; width: number; height: number }> = [];
    for (const original of [...q.images]) {
      current(); const { bytes, mime } = await p.read(original); current();
      if (!(bytes instanceof Uint8Array) || !bytes.length || !['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'].includes(mime)) throw Error('附件格式暂不可核对，请先通过原画布导入可解码的 PNG/JPEG/WebP/GIF/BMP');
      const sha256 = await digest(bytes); current();
      const src = await p.toDataUrl(bytes, mime); current();
      const size = await p.decode(src); current();
      if (!size || !Number.isSafeInteger(size.width) || !Number.isSafeInteger(size.height) || size.width <= 0 || size.height <= 0) throw Error('附件图片解码或尺寸核对失败');
      if (!images.some(i => i.sha256 === sha256)) images.push({ original, src, sha256, byteLength: bytes.length, mime, ...size });
    }
    const batchId = await textDigest(JSON.stringify([1, q.boardId, q.conversationId, images.map(i => i.sha256)])); current();
    const ids = images.map((_, index) => `n_attachment_${batchId}_${index}`);
    board = current();
    const sourceOf = (n: AppNode) => n.type === 'image' ? (n.data as ImageData).conversationAttachment : undefined;
    const prior = board.nodes.filter(n => sourceOf(n)?.batchId === batchId);
    let createdNodeIds: string[] | undefined;
    if (prior.length) {
      createdNodeIds = sourceOf(prior[0])?.createdNodeIds;
      if (!Array.isArray(createdNodeIds) || !createdNodeIds.length || new Set(createdNodeIds).size !== createdNodeIds.length || createdNodeIds.some(id => !ids.includes(id)) || prior.some(n => !createdNodeIds!.includes(n.id) || JSON.stringify(sourceOf(n)?.createdNodeIds) !== JSON.stringify(createdNodeIds)) || createdNodeIds.some(id => !prior.some(n => n.id === id))) throw Error('原附件批次仅剩部分节点或来源已修改，拒绝补插；请核对原任务/撤销记录');
    }
    const bindings = images.map((image, index) => {
      const fixed = board.nodes.find(n => n.id === ids[index]);
      if (fixed) {
        if (!createdNodeIds?.includes(fixed.id)) throw Error('原附件固定节点或来源冲突');
        const expected: Source = { schemaVersion: 1, boardId: q.boardId, conversationId: q.conversationId, batchId, createdNodeIds, index, sha256: image.sha256, byteLength: image.byteLength, mime: image.mime, width: image.width, height: image.height };
        if (fixed.type !== 'image' || fixed.data.status === 'running' || fixed.data.src !== image.src || agentFingerprint(sourceOf(fixed)) !== agentFingerprint(expected)) throw Error('原附件图片或来源已修改，拒绝覆盖');
        return fixed.id;
      }
      if (createdNodeIds?.includes(ids[index]) || p.getReferencedNodeIds?.().includes(ids[index])) throw Error('原任务已引用此缺失附件，请沿原任务恢复，拒绝重新插入');
      const existing = board.nodes.find(n => { const src = p.imageSource(n, board); return src === image.original || src === image.src; });
      if (existing) { if (existing.data.status === 'running') throw Error('原附件匹配节点仍在执行'); return existing.id; }
      return ids[index];
    });
    const missing = bindings.filter(id => !board.nodes.some(n => n.id === id));
    if (prior.length && missing.length) throw Error('原附件批次部分来源缺失，拒绝补插');
    if (missing.length) {
      createdNodeIds = [...missing];
      const x = Math.max(0, ...board.nodes.filter(n => !n.parentId).map(n => n.position.x + (n.measured?.width ?? n.width ?? 340))) + 120;
      const nodes: AppNode[] = images.flatMap((image, index) => missing.includes(bindings[index]) ? [{ id: bindings[index], type: 'image', position: { x: x + index * 360, y: 100 }, selected: false, data: { status: 'idle', src: image.src, name: `助手参考图 ${index + 1}`, conversationAttachment: { schemaVersion: 1, boardId: q.boardId, conversationId: q.conversationId, batchId, createdNodeIds: [...createdNodeIds!], index, sha256: image.sha256, byteLength: image.byteLength, mime: image.mime, width: image.width, height: image.height } } }] : []);
      current(); p.insert(nodes, { expectedBoardId: q.boardId, preserveSelection: true });
      expected = business(p.getBoard().nodes, p.getBoard().edges); current();
    }
    await p.flush(); current(); return bindings;
  } };
}

/** 浏览器宿主仍走原字节、图片解码、批量入图及严格保存接口；没有模型或图库调用。 */
export async function ensureAgentConversationAttachments(q: Request): Promise<string[]> {
  q.signal.throwIfAborted();
  const [{ useBoard, flushBoards }, { useAgent }, files, { imageDims }, { fileToDataUrl }, { nodeMainImage }, { useAgentRuns }, { useAssets }] = await Promise.all([
    import('../stores/boardStore'), import('../stores/agentStore'), import('../services/assetFiles'), import('../imageInfo'), import('../utils'), import('../nodeImages'), import('./store'), import('../stores/assetStore'),
  ]);
  q.signal.throwIfAborted();
  return createConversationAttachmentBinder({
    getBoard: () => useBoard.getState(), getConversationId: () => useAgent.getState().conversationId,
    getReferencedNodeIds: () => useAgentRuns.getState().runs.filter(r => r.boardId === q.boardId && r.conversationId === q.conversationId).flatMap(r => Object.keys(r.contextSignatures ?? {})),
    isLocalAssetSource: src => { const path = files.localAssetPath(src), assets = useAssets.getState(); return !!path && assets.loaded && assets.items.some(a => a.kind === 'image' && a.path === path && !a.deletedAt); },
    read: async src => { const result = await files.fetchBytes(src), ext = files.sniffExt(result.bytes); return { bytes: result.bytes, mime: ext ? files.mimeFromExt(ext) : result.mime }; },
    toDataUrl: (bytes, mime) => fileToDataUrl(new File([new Uint8Array(bytes)], 'assistant-attachment', { type: mime })),
    decode: async src => { const size = await imageDims(src); return size ? { width: size.w, height: size.h } : null; },
    imageSource: (node, board) => nodeMainImage(node, board.nodes, board.edges),
    insert: (nodes, options) => useBoard.getState().insertFragment(nodes, [], options), flush: flushBoards,
  }).bind(q);
}
