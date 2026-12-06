/** 画布图片与applied草稿同事务进入撤销；拆件目标只更新作业草稿。 */
import type { VectorRebuildDraft } from "../types";
import { useBoard } from "../stores/boardStore";
import { pushError } from "../stores/uiStore";
import { isTauri, errMsg, fileToDataUrl, uid } from "../utils";
import { localAssetPath } from "../services/assetFiles";
import { sha256Hex } from "./hash";
import { svgSourceUrl } from "./svgSource";
import { auditSvg } from "./svgAudit";
import { sourceMatches } from "./draft";
import { planVectorRebuildPatch } from "./writePlan";
import { assertHostProbe, assertHostSnapshot, nodeRevision, probeVectorAsset, probeVectorSource, readVectorDraft, requireActiveDraft, resolvePartVectorTarget, saveVectorDraft } from "./store";
const applying = new Map<string, Promise<void>>();
export function applyVectorRebuild(draft: VectorRebuildDraft, signal?: AbortSignal, target: "replace" | "new-node" = "replace"): Promise<void> {
  if (!isTauri && target === "replace" && !resolvePartVectorTarget(draft.nodeId,draft.boardId)) return Promise.reject(new Error("矢量重建仅桌面版支持"));
  const pending = applying.get(draft.id);
  if (pending) return pending;
  const promise = apply(draft, signal, target).catch((error) => { if (!signal?.aborted) pushError("矢量重建输出", errMsg(error)); throw error; }).finally(() => {
    if (applying.get(draft.id) === promise) applying.delete(draft.id);
  });
  applying.set(draft.id, promise);
  return promise;
}
async function apply(draft: VectorRebuildDraft, signal: AbortSignal | undefined, target: "replace" | "new-node"): Promise<void> {
  signal?.throwIfAborted();
  const node = requireActiveDraft(draft);
  const authority = readVectorDraft(node) ?? draft;
  const candidate = authority.candidates.find((c) => c.id === authority.selectedCandidateId);
  if (!candidate) throw new Error("请先选择候选");
  if (!candidate.previewHash) throw new Error("旧候选缺少预览校验信息，请重新重建后应用");
  if (candidate.quality.status === "FAIL") throw new Error("质量门禁未通过，不可应用");
  const probe = await probeVectorSource(node, signal);
  signal?.throwIfAborted();
  assertHostProbe(authority, probe);
  const audit = auditSvg(candidate.svg);
  if (!audit.ok) throw new Error(`候选SVG未通过安全校验：${audit.reason}`);
  const partTarget = resolvePartVectorTarget(authority.nodeId, authority.boardId);
  const src = partTarget ? "" : svgSourceUrl(audit.svg);
  if (target === "replace" && authority.attachment === "applied" && authority.host?.src === (partTarget ? candidate.preview : src)) {
    throw new Error("该候选已应用；如需再次应用请先撤销或选择新候选");
  }
  const hash = partTarget ? "" : await sha256Hex(new TextEncoder().encode(audit.svg));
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
  if (authority.execution === "running") throw new Error("任务运行中不能输出，请等待当前候选完成");
  if (partTarget) {
    // 单件矢量是位图结果的附加产物；应用只选定候选，不改变重绘就绪与输入指纹。
    saveVectorDraft({...authority,attachment:"applied",
      candidates:authority.candidates.map(c=>c.id===candidate.id?{...c,svg:audit.svg,preview:displayPreview}:c)});
    return;
  }
  if (target === "new-node") {
    const state = useBoard.getState(), id = `n_${uid(8)}`;
    const parent = freshNode.parentId ? state.nodes.find(n => n.id === freshNode.parentId) : undefined;
    // 图片和连线一次进入撤销历史；保留原节点的完整 data 与选择状态。
    // 新节点独立拥有冻结原图、PNG 与 SVG 候选，后续导出和重建不借用原节点身份。
    const outputDraft: VectorRebuildDraft = { ...structuredClone(authority), id: `vrd_${uid(12)}`, nodeId: id,
      operationRevision: 1, attachment: "applied", execution: "done",
      host: { src, hash, width: preview.width, height: preview.height, revision: 0 },
      candidates: authority.candidates.map(c => c.id === candidate.id ? { ...structuredClone(c), svg: audit.svg, preview: displayPreview } : structuredClone(c)),
    };
    state.insertFragment([{ id, type: "image", selected: false,
      position: { x: freshNode.position.x + (parent?.position.x ?? 0) + (freshNode.measured?.width ?? 300) + 100, y: freshNode.position.y + (parent?.position.y ?? 0) },
      data: { src, name: "矢量重建结果", status: "done", vectorRebuild: outputDraft },
    }], [{ id: `e_${uid(8)}`, source: authority.nodeId, target: id, sourceHandle: "out", targetHandle: "in" }],
    { expectedBoardId: authority.boardId, preserveSelection: true });
    await collectAppliedVector(authority.boardId, id, src, freshNode.data.name);
    return;
  }
  const patch = planVectorRebuildPatch(freshNode, probe.src, src);
  const applied: VectorRebuildDraft = {
    ...authority, attachment: "applied", operationRevision: authority.operationRevision + 1,
    // boardStore.updateData缺省内容patch增加rev一次；写入与该版本在同一事务。
    host: { src, hash, width: preview.width, height: preview.height, revision: nodeRevision(freshNode) + 1 },
    candidates: authority.candidates.map((c) => c.id === candidate.id ? { ...c, svg: audit.svg, preview: displayPreview } : c),
  };
  useBoard.getState().updateData(authority.nodeId, { ...patch, vectorRebuild: applied }, { commit: true, historyStep: true, boardId: authority.boardId });
  await collectAppliedVector(authority.boardId, authority.nodeId, src, freshNode.data.name);
}

async function collectAppliedVector(boardId: string, nodeId: string, src: string, sourceName: unknown) {
  try {
    const { collectLocalEditLanding } = await import('../localEditLandingAssets');
    const source = typeof sourceName === "string" && sourceName ? sourceName : "图片";
    await collectLocalEditLanding({ boardId, operation: "矢量重建", source, kind: "vector",
      outputs: [{ nodeId, src, name: source.replace(/\.(png|jpe?g|webp|svg)$/i, "") + " · 矢量" }] });
  } catch (error) { pushError("矢量重建收录", `SVG 已应用，资产库收录失败：${errMsg(error)}`); }
}
