/** 矢量草稿桥：CAS保存不增图片rev；应用才进入undo。 */
import type { AppNode, VectorRebuildDraft } from "../types";
import { useBoard } from "../stores/boardStore";
import { nodeMainImage } from "../nodeImages";
import { fetchBytes } from "../services/assetFiles";
import { asVectorRebuildDraft, sourceMatches, vectorSourceTransparency, type VectorSourceProbe } from "./draft";

import { sha256Hex } from "./hash";
export { sha256Hex } from "./hash";
export async function probeVectorAsset(src: string, revision: number, signal?: AbortSignal): Promise<VectorSourceProbe & { bytes: Uint8Array }> {
  signal?.throwIfAborted();
  const { bytes } = await fetchBytes(src);
  if (!bytes.byteLength || bytes.byteLength > 96 * 1024 * 1024) throw new Error("图片为空或超过96MB预算");
  signal?.throwIfAborted();
  const url = URL.createObjectURL(new Blob([bytes.slice()]));
  try {
    const [hash, image] = await Promise.all([sha256Hex(bytes), new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      const done = (error?: Error) => { clearTimeout(timer); img.onload = img.onerror = null; signal?.removeEventListener("abort", abort); if (error) { img.src = ""; reject(error); } else resolve(img); };
      const abort = () => done(Error("已取消"));
      const timer = setTimeout(() => done(Error("图片探测超时")), 8000);
      img.onload = () => done(); img.onerror = () => done(Error("图片无法解码"));
      signal?.addEventListener("abort", abort, { once: true }); img.src = url;
      if (signal?.aborted) abort();
    })]);
    const dims = { w: image.naturalWidth, h: image.naturalHeight };
    signal?.throwIfAborted();
    if (!dims || dims.w < 1 || dims.h < 1 || Math.max(dims.w, dims.h) > 16384 || dims.w * dims.h > 64_000_000) throw new Error("图片无法解码或超过16384边长/64MP预算");
    let hasTransparency = vectorSourceTransparency(hash);
    if (hasTransparency === undefined) {
      // 复用已加载的源图，分条读取像素，避免大图额外分配整幅RGBA或再次解码。
      const canvas = document.createElement("canvas"); canvas.width = dims.w; canvas.height = Math.min(256, dims.h);
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw Error("无法探测原图透明像素");
      hasTransparency = false;
      for (let y = 0; y < dims.h && !hasTransparency; y += canvas.height) {
        signal?.throwIfAborted();
        const h = Math.min(canvas.height, dims.h - y);
        context.clearRect(0, 0, dims.w, canvas.height);
        context.drawImage(image, 0, y, dims.w, h, 0, 0, dims.w, h);
        const pixels = context.getImageData(0, 0, dims.w, h).data;
        for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 255) { hasTransparency = true; break; }
      }
      canvas.width = canvas.height = 0;
      vectorSourceTransparency(hash, hasTransparency);
    }
    return { src, hash, width: dims.w, height: dims.h, revision, bytes, hasTransparency };
  } finally { URL.revokeObjectURL(url); }
}
export function currentMainImage(nodeId: string, boardId?: string): { node: AppNode; src: string } | undefined {
  const s = useBoard.getState();
  const board=boardId ? (s.activeId===boardId?s:s.boards[boardId]) : s.nodes.some(n=>n.id===nodeId)?s:Object.values(s.boards).find(b=>b.nodes.some(n=>n.id===nodeId));
  const node = board?.nodes.find((n) => n.id === nodeId);
  const src = node && nodeMainImage(node, board?.nodes, board?.edges);
  return node && src ? { node, src } : undefined;
}
export function nodeRevision(node: AppNode): number {
  const v = (node.data as Record<string, unknown>).rev;
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
export async function probeVectorSource(node: AppNode, signal?: AbortSignal): Promise<VectorSourceProbe & { bytes: Uint8Array }> {
  const s = useBoard.getState();
  const board=s.nodes.some(n=>n===node)?s:Object.values(s.boards).find(b=>b.nodes.some(n=>n===node));
  const src = nodeMainImage(node, board?.nodes, board?.edges);
  if (!src) throw new Error("当前节点没有可重建的主图");
  return probeVectorAsset(src, nodeRevision(node), signal);
}
export function readVectorDraft(node: AppNode | undefined): VectorRebuildDraft | undefined {
  return node ? asVectorRebuildDraft((node.data as Record<string, unknown>).vectorRebuild) : undefined;
}
export function assertDraftCas(node: AppNode, draft: VectorRebuildDraft): void {
  if (node.id !== draft.nodeId) throw new Error("草稿节点归属不符，请重新打开");
  const p = readVectorDraft(node);
  if ((node.data as Record<string, unknown>).vectorRebuild && !p) throw new Error("矢量草稿格式损坏，已保留原记录，请恢复有效版本");
  if (!p) { if (draft.operationRevision !== 0) throw new Error("草稿已被移除，请重新打开"); return; }
  if (p.nodeId !== draft.nodeId || p.boardId !== draft.boardId || p.id !== draft.id) throw new Error("草稿归属不符（可能复制了节点），请重新打开");
  if (p.operationRevision !== draft.operationRevision) throw new Error("草稿已被更新，请重新打开后重试");
}
export function requireActiveDraft(draft: VectorRebuildDraft): AppNode {
  const s = useBoard.getState();
  if (!s.boards[draft.boardId]) throw new Error("原画布已不存在");
  const node = (s.activeId===draft.boardId?s.nodes:s.boards[draft.boardId].nodes).find((n) => n.id === draft.nodeId);
  if (!node) throw new Error("节点已删除");
  assertDraftCas(node, draft);
  return node;
}
/** 草稿保存、节点移动不影响源槽与图片版本。 */
export function assertHostSnapshot(draft: VectorRebuildDraft, src: string, revision: number): void {
  const node = requireActiveDraft(draft);
  const current = currentMainImage(node.id,draft.boardId);
  if (!current || current.src !== src || nodeRevision(node) !== revision) throw new Error("节点图片已变化，结果已拒绝");
}
export function assertHostProbe(draft: VectorRebuildDraft, probe: VectorSourceProbe): void {
  assertHostSnapshot(draft, probe.src, probe.revision);
  if (!sourceMatches(draft.host ?? draft.source, probe)) throw new Error("源图内容或版本已变化，请重新打开");
}
export function saveVectorDraft(draft: VectorRebuildDraft): VectorRebuildDraft {
  requireActiveDraft(draft);
  if (!Number.isSafeInteger(draft.operationRevision) || draft.operationRevision < 0 || draft.operationRevision >= Number.MAX_SAFE_INTEGER - 1) throw new Error("草稿操作版本超出安全范围");
  const saved = { ...draft, operationRevision: draft.operationRevision + 1 };
  useBoard.getState().updateData(draft.nodeId, { vectorRebuild: saved }, { result: true, boardId: draft.boardId });
  return saved;
}
/** 新源/复制时显式替换，expected来自最后同步读取；普通save不能绕过CAS。 */
export function replaceVectorDraft(node: AppNode, next: VectorRebuildDraft, expected: VectorRebuildDraft | undefined): VectorRebuildDraft {
  const s = useBoard.getState();
  if (s.activeId !== next.boardId || node.id !== next.nodeId || s.nodes.find((n) => n.id === node.id) !== node) throw new Error("节点在打开期间已变化，请重试");
  const actual = readVectorDraft(node);
  if (actual?.id !== expected?.id || actual?.operationRevision !== expected?.operationRevision) throw new Error("草稿已被另一窗口更新");
  const history = (node.data as Record<string, unknown>).vectorRebuildHistory;
  const saved = { ...next, operationRevision: 1 };
  const patch: Record<string, unknown> = { vectorRebuild: saved };
  if (actual) patch.vectorRebuildHistory = [...(Array.isArray(history) ? history : []), actual];
  s.updateData(node.id, patch, { result: true, boardId: next.boardId });
  return saved;
}
