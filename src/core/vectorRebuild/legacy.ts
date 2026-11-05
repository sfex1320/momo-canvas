/** 旧节点只读迁移：建立独立图片草稿，旧参数/连线/资产及历史结果全部留在原节点。 */
import type { SmartVectorConfig } from "../types";
import { useBoard } from "../stores/boardStore";
import { useUi } from "../stores/uiStore";
import { uid } from "../utils";
import { createVectorRebuildDraft } from "./draft";
import { probeVectorAsset, saveVectorDraft } from "./store";
import { normalizeSmartVectorConfig } from "./smartConfig";

export async function migrateLegacyVectorize(nodeId: string): Promise<string> {
  const state = useBoard.getState(), old = state.nodes.find(n => n.id === nodeId);
  if (!old || old.type !== "vectorize") throw Error("旧智能矢量节点不存在");
  if (old.data.status === "running") throw Error("请等待旧节点运行完成后再打开");
  const { collectUpstream } = await import("../runner");
  const src = collectUpstream(nodeId).images[0];
  if (!src) throw Error("请先为旧智能矢量连接有效的上游图片");
  const probe = await probeVectorAsset(src, 0);
  const fresh = useBoard.getState();
  if (fresh.activeId !== state.activeId || fresh.nodes.find(n => n.id === nodeId) !== old || collectUpstream(nodeId).images[0] !== src) throw Error("迁移期间节点或源图已变化，请重试");
  const id = `n_${uid(8)}`, draft = createVectorRebuildDraft({ nodeId: id, boardId: state.activeId, probe });
  draft.config = { ...draft.config, engine: "smart-vector", smart: normalizeSmartVectorConfig(old.data), protectDetails: false, lockedPalette: [] };
  const parent = state.nodes.find(n => n.id === old.parentId);
  fresh.insertFragment([{ id, type: "image", selected: false,
    position: { x: old.position.x + (parent?.position.x ?? 0) + (old.measured?.width ?? 330) + 100, y: old.position.y + (parent?.position.y ?? 0) },
    data: { src, name: "智能矢量 · 迁移草稿", status: "done", vectorRebuild: draft },
  }], [],
  { expectedBoardId: state.activeId, preserveSelection: true });
  useUi.getState().setVectorRebuildNodeId(id);
  return id;
}

/** 平面稿继续使用图片草稿，不再偷偷新建退役的计算节点。 */
export async function openSmartVectorRebuild(nodeId: string, config: Partial<SmartVectorConfig> = {}): Promise<void> {
  const { openVectorRebuild } = await import("../vectorRebuild");
  const draft = await openVectorRebuild(nodeId);
  if (draft.execution === "running") throw Error("当前矢量任务仍在运行");
  saveVectorDraft({ ...draft, config: { ...draft.config, engine: "smart-vector", smart: normalizeSmartVectorConfig({ ...draft.config.smart, ...config }) } });
  useUi.getState().setVectorRebuildNodeId(nodeId);
}
