import type { AgentMediaAttachment, AppNode, ImageData, VideoData } from '../types';
import type { Edge } from '@xyflow/react';
import { semanticSignature } from '../canvasTask/plan';
import { agentFingerprint } from './fingerprint';

type Board = { loaded?: boolean; activeId: string; nodes: AppNode[]; edges: Edge[] };
type Source = NonNullable<ImageData['conversationAttachment']> | NonNullable<VideoData['conversationAttachment']>;
type Request = { boardId: string; conversationId: string; images: string[]; media?: AgentMediaAttachment[]; signal: AbortSignal; expectedNodes?: AppNode[]; expectedEdges?: Edge[] };
type Ports = {
  getBoard: () => Board;
  getConversationId: () => string;
  getReferencedNodeIds?: () => string[];
  isLocalAssetSource?: (src: string, kind?: 'image' | 'video') => boolean;
  read: (src: string) => Promise<{ bytes: Uint8Array; mime: string }>;
  toDataUrl: (bytes: Uint8Array, mime: string) => Promise<string>;
  decode: (src: string) => Promise<{ width: number; height: number } | null>;
  imageSource: (node: AppNode, board: Board) => string | undefined;
  videoSource?: (node: AppNode, board: Board) => string | undefined;
  insert: (nodes: AppNode[], options: { expectedBoardId: string; preserveSelection: true }) => void;
  flush: () => Promise<void>;
};
const digest = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer))).map(n => n.toString(16).padStart(2, '0')).join('');
const textDigest = (text: string) => digest(new TextEncoder().encode(text));
type Prepared = { original: string; src: string; sha256: string; byteLength: number; mime: string } & ({ kind: 'image'; width: number; height: number } | { kind: 'video'; name: string; dur?: number });

/** 仅绑定首次委托的本轮附件，全部核验完成后批量落画布。 */
export function createConversationAttachmentBinder(p: Ports) {
  return { async bind(q: Request): Promise<string[]> {
    if (!Array.isArray(q.images) || q.images.length > 6 || q.images.some(src => typeof src !== 'string' || !src)) throw Error('附件须为最多六张有效图片');
    const media = q.media ?? [];
    if (!Array.isArray(media) || media.length > 3 || media.some(item => !item || item.kind !== 'video' || typeof item.src !== 'string' || !item.src || /^(?:blob:|data:)/i.test(item.src) || typeof item.name !== 'string' || (item.dur !== undefined && (!Number.isFinite(item.dur) || item.dur < 0)))) throw Error('视频附件须为最多三段已保存的视频');
    let board = p.getBoard();
    const business = (nodes: AppNode[], edges: Edge[]) => agentFingerprint({ nodes: nodes.map(n => ({ id: n.id, type: n.type, parentId: n.parentId, position: n.position, selected: n.selected, status: n.data.status, rev: n.data.rev, name: n.data.name, signature: semanticSignature(n, edges) })), edges });
    let expected = business(q.expectedNodes ?? board.nodes, q.expectedEdges ?? board.edges);
    const localSources = new Map<string, 'image' | 'video'>();
    const current = () => {
      q.signal.throwIfAborted(); const b = p.getBoard();
      if (b.loaded === false || b.activeId !== q.boardId || p.getConversationId() !== q.conversationId || business(b.nodes, b.edges) !== expected || [...localSources].some(([src, kind]) => !p.isLocalAssetSource?.(src, kind))) throw Error('附件准备期间画布、选区或对话已变化，未继续原委托');
      return b;
    };
    current(); if (!q.images.length && !media.length) return [];
    const imageMatches = (src: string) => board.nodes.some(n => p.imageSource(n, board) === src);
    const videoMatches = (src: string) => board.nodes.some(n => p.videoSource?.(n, board) === src);
    for (const [src, kind] of [...q.images.map(src => [src, 'image'] as const), ...media.map(item => [item.src, 'video'] as const)]) {
      if (kind === 'image' && (/^data:image\//i.test(src) || imageMatches(src)) || kind === 'video' && videoMatches(src)) continue;
      if (p.isLocalAssetSource?.(src, kind)) localSources.set(src, kind);
      else throw Error('附件须为本轮上传图片、原画布媒体或已保存的本地素材，不能使用任意远程地址');
    }
    const prepared: Prepared[] = [];
    for (const original of [...q.images]) {
      current(); const { bytes, mime } = await p.read(original); current();
      if (!(bytes instanceof Uint8Array) || !bytes.length || !['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'].includes(mime)) throw Error('附件格式暂不可核对，请先通过原画布导入可解码的 PNG/JPEG/WebP/GIF/BMP');
      const sha256 = await digest(bytes); current();
      const src = await p.toDataUrl(bytes, mime); current();
      const size = await p.decode(src); current();
      if (!size || !Number.isSafeInteger(size.width) || !Number.isSafeInteger(size.height) || size.width <= 0 || size.height <= 0) throw Error('附件图片解码或尺寸核对失败');
      if (!prepared.some(i => i.kind === 'image' && i.sha256 === sha256)) prepared.push({ kind: 'image', original, src, sha256, byteLength: bytes.length, mime, ...size });
    }
    for (const item of media) {
      if (prepared.some(i => i.kind === 'video' && i.src === item.src)) continue;
      current(); const { bytes, mime } = await p.read(item.src); current();
      if (!(bytes instanceof Uint8Array) || !bytes.length || !['video/mp4', 'video/webm', 'video/quicktime', 'video/x-matroska', 'video/x-m4v'].includes(mime)) throw Error('视频附件无法识别，请重新导入视频文件');
      const sha256 = await digest(bytes); current();
      prepared.push({ ...item, original: item.src, sha256, byteLength: bytes.length, mime });
    }
    // 纯图片批次保留原身份算法，旧任务不会因新增视频能力而丢失来源。
    const identity = media.length ? [2, q.boardId, q.conversationId, prepared.map(i => [i.kind, i.sha256, ...(i.kind === 'video' ? [i.src] : [])])] : [1, q.boardId, q.conversationId, prepared.map(i => i.sha256)];
    const batchId = await textDigest(JSON.stringify(identity)); current();
    const ids = prepared.map((_, index) => 'n_attachment_' + batchId + '_' + index);
    board = current();
    const sourceOf = (n: AppNode) => n.type === 'image' ? (n.data as ImageData).conversationAttachment : n.type === 'video' ? (n.data as VideoData).conversationAttachment : undefined;
    const prior = board.nodes.filter(n => sourceOf(n)?.batchId === batchId);
    let createdNodeIds: string[] | undefined;
    if (prior.length) {
      createdNodeIds = sourceOf(prior[0])?.createdNodeIds;
      if (!Array.isArray(createdNodeIds) || !createdNodeIds.length || new Set(createdNodeIds).size !== createdNodeIds.length || createdNodeIds.some(id => !ids.includes(id)) || prior.some(n => !createdNodeIds!.includes(n.id) || JSON.stringify(sourceOf(n)?.createdNodeIds) !== JSON.stringify(createdNodeIds)) || createdNodeIds.some(id => !prior.some(n => n.id === id))) throw Error('原附件批次仅剩部分节点或来源已修改，拒绝补插；请核对原任务/撤销记录');
    }
    const evidence = (item: Prepared, index: number): Source => ({ schemaVersion: 1, boardId: q.boardId, conversationId: q.conversationId, batchId, createdNodeIds: createdNodeIds!, index, sha256: item.sha256, byteLength: item.byteLength, mime: item.mime, ...(item.kind === 'image' ? {width: item.width, height: item.height} : {src: item.src, name: item.name, ...(item.dur === undefined ? {} : {dur: item.dur})}) });
    const bindings = prepared.map((item, index) => {
      const fixed = board.nodes.find(n => n.id === ids[index]);
      if (fixed) {
        if (!createdNodeIds?.includes(fixed.id)) throw Error('原附件固定节点或来源冲突');
        if (fixed.type !== item.kind || fixed.data.status === 'running' || fixed.data.src !== item.src || agentFingerprint(sourceOf(fixed)) !== agentFingerprint(evidence(item, index))) throw Error('原附件内容或来源已修改，拒绝覆盖');
        return fixed.id;
      }
      if (createdNodeIds?.includes(ids[index]) || p.getReferencedNodeIds?.().includes(ids[index])) throw Error('原任务已引用此缺失附件，请沿原任务恢复，拒绝重新插入');
      const existing = board.nodes.find(n => { const src = item.kind === 'image' ? p.imageSource(n, board) : p.videoSource?.(n, board); return src === item.original || src === item.src; });
      if (existing) {
        if (existing.data.status === 'running') throw Error('原附件匹配节点仍在执行');
        const source = sourceOf(existing);
        if (item.kind === 'video' && source && (source.sha256 !== item.sha256 || source.byteLength !== item.byteLength || source.mime !== item.mime)) throw Error('原视频附件内容已变化，请重新导入后核对');
        return existing.id;
      }
      return ids[index];
    });
    const missing = bindings.filter(id => !board.nodes.some(n => n.id === id));
    if (prior.length && missing.length) throw Error('原附件批次部分来源缺失，拒绝补插');
    if (missing.length) {
      createdNodeIds = [...missing];
      const x = Math.max(0, ...board.nodes.filter(n => !n.parentId).map(n => n.position.x + (n.measured?.width ?? n.width ?? 340))) + 120;
      const nodes: AppNode[] = prepared.flatMap((item, index) => missing.includes(bindings[index]) ? [{ id: bindings[index], type: item.kind, position: { x: x + index * 360, y: 100 }, selected: false, data: { status: 'idle', src: item.src, name: item.kind === 'video' ? item.name || '助手参考视频 ' + (index + 1) : '助手参考图 ' + (index + 1), ...(item.kind === 'video' && item.dur !== undefined ? {dur: item.dur} : {}), conversationAttachment: evidence(item, index) } } as AppNode] : []);
      current(); p.insert(nodes, { expectedBoardId: q.boardId, preserveSelection: true });
      expected = business(p.getBoard().nodes, p.getBoard().edges); current();
    }
    await p.flush(); current(); return bindings;
  } };
}

/** 读取原字节核验，视频保持原持久地址；不调用模型或复制视频编码。 */
export async function ensureAgentConversationAttachments(q: Request): Promise<string[]> {
  q.signal.throwIfAborted();
  const [{ useBoard, flushBoards }, { useAgent }, files, { imageDims }, { fileToDataUrl }, { nodeMainImage }, { useAgentRuns }, { useAssets }, { nodePreviewMedia }] = await Promise.all([
    import('../stores/boardStore'), import('../stores/agentStore'), import('../services/assetFiles'), import('../imageInfo'), import('../utils'), import('../nodeImages'), import('./store'), import('../stores/assetStore'), import('../nodePreview'),
  ]);
  q.signal.throwIfAborted();
  return createConversationAttachmentBinder({
    getBoard: () => useBoard.getState(), getConversationId: () => useAgent.getState().conversationId,
    getReferencedNodeIds: () => useAgentRuns.getState().runs.filter(r => r.boardId === q.boardId && r.conversationId === q.conversationId).flatMap(r => Object.keys(r.contextSignatures ?? {})),
    isLocalAssetSource: (src, kind = 'image') => { const path = files.localAssetPath(src), assets = useAssets.getState(); return !!path && assets.loaded && assets.items.some(a => a.kind === kind && a.path === path && !a.deletedAt); },
    read: async src => { const result = await files.fetchBytes(src), ext = files.sniffExt(result.bytes); return { bytes: result.bytes, mime: ext ? files.mimeFromExt(ext) : result.mime }; },
    toDataUrl: (bytes, mime) => fileToDataUrl(new File([new Uint8Array(bytes)], 'assistant-attachment', { type: mime })),
    decode: async src => { const size = await imageDims(src); return size ? { width: size.w, height: size.h } : null; },
    imageSource: (node, board) => nodeMainImage(node, board.nodes, board.edges),
    videoSource: node => { const media = nodePreviewMedia(node); return media?.kind === 'video' ? media.src : undefined; },
    insert: (nodes, options) => useBoard.getState().insertFragment(nodes, [], options), flush: flushBoards,
  }).bind(q);
}
