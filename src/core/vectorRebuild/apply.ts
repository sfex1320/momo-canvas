/** 图片与applied草稿在同一次boardStore事务提交，撤销一步恢复两者。 */
import type { VectorRebuildDraft } from "../types";
import { useBoard } from "../stores/boardStore";
import { toast } from "../stores/uiStore";
import { isTauri, errMsg, fileToDataUrl } from "../utils";
import { localAssetPath } from "../services/assetFiles";
import { auditSvg } from "./svgAudit";
import { sourceMatches } from "./draft";
import { planVectorRebuildPatch } from "./writePlan";
import { assertHostProbe, assertHostSnapshot, nodeRevision, probeVectorAsset, probeVectorSource, readVectorDraft, requireActiveDraft } from "./store";
const applying = new Map<string, Promise<void>>();
export function applyVectorRebuild(draft: VectorRebuildDraft, signal?: AbortSignal): Promise<void> {
  if (!isTauri) return Promise.reject(new Error("矢量重建仅桌面版支持"));
  const pending = applying.get(draft.id);
  if (pending) return pending;
  const promise = apply(draft, signal).catch((error) => { if (!signal?.aborted) toast(errMsg(error), "err"); throw error; }).finally(() => {
    if (applying.get(draft.id) === promise) applying.delete(draft.id);
  });
  applying.set(draft.id, promise);
  return promise;
}
async function apply(draft: VectorRebuildDraft, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  const node = requireActiveDraft(draft);
  const authority = readVectorDraft(node) ?? draft;
  const candidate = authority.candidates.find((c) => c.id === authority.selectedCandidateId);
  if (!candidate) throw new Error("请先选择候选");
  if (!candidate.previewHash) throw new Error("旧候选缺少预览校验信息，请重新重建后应用");
  if (candidate.quality.status === "FAIL") throw new Error("质量门禁未通过，不可应用");
  if (authority.attachment === "applied") {
    const host = authority.host;
    if (host?.src === candidate.preview) throw new Error("该候选已应用；如需再次应用请先撤销或选择新候选");
  }
  const probe = await probeVectorSource(node, signal);
  signal?.throwIfAborted();
  assertHostProbe(authority, probe);
  const audit = auditSvg(candidate.svg);
  if (!audit.ok) throw new Error(`候选SVG未通过安全校验：${audit.reason}`);
  const preview = await probeVectorAsset(candidate.preview, 0, signal);
  signal?.throwIfAborted();
  if (preview.hash !== candidate.previewHash) throw new Error("候选预览内容已变化，不能证明与SVG一致，请重新重建");
  // 节点主图遵循既有dataURL约定；本地asset协议可能被WebView scope拒绝。
  // 使用刚完成SHA/尺寸复核的同一字节，不重新下载或以原图冒充候选。
  const displayPreview = localAssetPath(candidate.preview)
    ? await fileToDataUrl(new File([preview.bytes.slice()], "MOMO-vector-preview.png", { type: "image/png" }))
    : candidate.preview;
  signal?.throwIfAborted();
  assertHostSnapshot(authority, probe.src, probe.revision);
  assertHostProbe(authority, await probeVectorSource(requireActiveDraft(authority), signal));
  signal?.throwIfAborted();
  if (preview.width !== authority.source.width || preview.height !== authority.source.height) throw new Error("候选预览尺寸与原图不一致");
  // 已应用时承载图是预览，仍须证明保留的原图未被外部替换。
  const original = authority.source.src === probe.src ? probe : await probeVectorAsset(authority.source.src, authority.source.revision, signal);
  signal?.throwIfAborted();
  if (!sourceMatches(authority.source, { ...original, revision: authority.source.revision })) throw new Error("保留的原图内容已变化，请恢复原图后重新重建");
  // 原图读取之后重新核对主图/rev及草稿CAS，以下至事务提交不再await。
  assertHostSnapshot(authority, probe.src, probe.revision);
  const freshNode = requireActiveDraft(authority);
  const patch = planVectorRebuildPatch(freshNode, probe.src, displayPreview);
  const applied: VectorRebuildDraft = {
    ...authority, attachment: "applied", operationRevision: authority.operationRevision + 1,
    // boardStore.updateData缺省内容patch增加rev一次；写入与该版本在同一事务。
    host: { src: displayPreview, hash: preview.hash, width: preview.width, height: preview.height, revision: nodeRevision(freshNode) + 1 },
    candidates: authority.candidates.map((c) => c.id === candidate.id ? { ...c, svg: audit.svg, preview: displayPreview } : c),
  };
  useBoard.getState().updateData(authority.nodeId, { ...patch, vectorRebuild: applied }, { commit: true, historyStep: true, boardId: authority.boardId });
}
