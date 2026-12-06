/** 图片编辑的矢量重建能力；UI与后续批量入口共用此接口。 */
import type { VectorRebuildDraft } from "./types";
import { useBoard } from "./stores/boardStore";
import { createVectorRebuildDraft, markInterruptedIfRunning, sourceMatches } from "./vectorRebuild/draft";
import { currentMainImage, nodeRevision, probeVectorSource, readVectorDraft, replaceVectorDraft, saveVectorDraft } from "./vectorRebuild/store";
import { prepareVectorReference, analyzeVectorStructure, analyzeVectorText, vectorTextFonts, cancelVectorRebuild, isVectorRebuildRunning, runVectorRebuild, runVectorRebuildLocal } from "./vectorRebuild/runner";
import { applyVectorRebuild } from "./vectorRebuild/apply";
export type { VectorRebuildReference, VectorRebuildEngine, VectorRebuildRegion, VectorRebuildObject, VectorRebuildIssue, VectorRebuildQuality, VectorRebuildCandidate, VectorRebuildDraft } from "./types";
export { VECTOR_REBUILD_ENGINES, ENGINE_LABELS, constraintRefusal, normalizeLlmSvgConfig, estimateLlmSvgCost } from "./vectorRebuild/draft";
export { auditSvg, extractSvgObjects } from "./vectorRebuild/svgAudit";

export async function openVectorRebuild(nodeId: string, signal?: AbortSignal): Promise<VectorRebuildDraft> {

  const s = useBoard.getState();
  const initial = currentMainImage(nodeId);
  if (!initial) throw new Error("当前节点没有可重建的图片");
  const revision = nodeRevision(initial.node);
  const probe = await probeVectorSource(initial.node, signal);
  signal?.throwIfAborted();
  const fresh = currentMainImage(nodeId);
  if (useBoard.getState().activeId !== s.activeId || !fresh || fresh.src !== initial.src || nodeRevision(fresh.node) !== revision) throw new Error("图片在打开期间已变化，请重新打开");
  const old = readVectorDraft(fresh.node);
  if ((fresh.node.data as Record<string, unknown>).vectorRebuild && !old) throw new Error("矢量草稿格式损坏，原记录已保留，请恢复有效版本");
  if (old?.boardId === s.activeId && old.nodeId === nodeId && sourceMatches(old.host ?? old.source, probe)) {
    if (old.execution !== "running" || isVectorRebuildRunning(old.id)) return old;
    return saveVectorDraft(markInterruptedIfRunning(old));
  }
  // 复制/导入只更换草稿身份与归属，保留原图和已验候选；运行状态不能跨节点继承。
  if (old && (old.nodeId !== nodeId || old.boardId !== s.activeId) && sourceMatches({ ...(old.host ?? old.source), revision: probe.revision }, probe)) {
    return replaceVectorDraft(fresh.node, {
      ...markInterruptedIfRunning(old), id: `vrd_${crypto.randomUUID()}`, boardId: s.activeId, nodeId, operationRevision: 0,
      host: { src: probe.src, hash: probe.hash, width: probe.width, height: probe.height, revision: probe.revision },
    }, old);
  }
  return replaceVectorDraft(fresh.node, createVectorRebuildDraft({ nodeId, boardId: s.activeId, probe, previous: old }), old);
}
export function saveVectorRebuild(draft: VectorRebuildDraft): VectorRebuildDraft { return saveVectorDraft(draft); }
export { prepareVectorReference, analyzeVectorStructure, analyzeVectorText, vectorTextFonts, runVectorRebuild, runVectorRebuildLocal, cancelVectorRebuild, applyVectorRebuild };

export type { FineVectorConfig, LlmSvgConfig, LlmSvgRoundReport, VectorRebuildConfig } from "./types";
export { DEFAULT_FINE_VECTOR_CONFIG, normalizeFineVectorConfig, probeExternalVectorTools, type ExternalVectorToolStatus } from "./vectorRebuild/fineConfig";
export { reapplyCandidateLiveText, runVectorLocalRetrace, refineVectorCandidateByLlm, importSourceSvgCandidate, updateCandidateSvgGrouping } from "./vectorRebuild/runner";
export { getExportFormatAvailability, exportVectorCandidate, type UnifiedVectorExportFormat, type UnifiedVectorExportOptions,
  type VectorExportApps, type VectorExportAvailability } from "./vectorRebuild/unifiedExport";
