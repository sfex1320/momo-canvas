import type { CanvasPlanRecord } from "../types";
import { useBoard } from "../stores/boardStore";
import { useAgent } from "../stores/agentStore";
import { resolveModelCard } from "../stores/settingsStore";
import { modelKey } from "../modelKeys";
import { nodeMainImage } from "../nodeImages";
import { imageDims } from "../imageInfo";
import { uid } from "../utils";
import { applyWirePlan, buildReferencedWirePlan } from "../aiWire";
import { assertPlanContext, planImageSpec, validateBranchPlan } from "./plan";
import { planPlacement, readCanvasContext } from "./context";
import { changeCanvasPlans, getCanvasPlan, loadCanvasPlans, useCanvasPlans } from "./store";

export async function proposeCanvasPlan(goal: string, boardId: string, selectedIds: string[], signal?: AbortSignal, reviseTaskId?: string) {
  await loadCanvasPlans();
  const previous = reviseTaskId ? getCanvasPlan(reviseTaskId) : undefined;
  if (previous && (previous.boardId !== boardId || previous.status !== "preview")) throw new Error("只能修订当前画布中尚未应用的计划；已落图内容请直接手动编辑");
  const ids = previous ? [previous.sourceNodeId] : selectedIds;
  const context = readCanvasContext(boardId, ids);
  const board = useBoard.getState();
  const candidates = context.nodes.filter(n => ids.includes(n.id) && n.output?.media === "image");
  if (candidates.length !== 1 || ids.length !== 1) throw new Error("请在画布中只选中一张已有产品图或一个已出图节点，再提出三个广告方案");
  const sourceNodeId = candidates[0].id, source = board.nodes.find(n => n.id === sourceNodeId)!;
  if (source.data.status === "running" || (source.data as { ignored?: boolean }).ignored) throw new Error("参考节点正在运行或已被忽略，请等待或恢复节点后重试");
  const image = nodeMainImage(source)!;
  const dims = await imageDims(image);
  if (!dims?.w || !dims.h) throw new Error("参考图片无法读取，请重新导入图片");
  signal?.throwIfAborted();
  assertPlanContext(context.snapshot, useBoard.getState().activeId, useBoard.getState().nodes, useBoard.getState().edges);
  const card = resolveModelCard("image", useAgent.getState().imageModelId);
  const taskId = previous?.taskId ?? `canvas_${uid(16)}`;
  const spec = planImageSpec(goal);
  const plan = await buildReferencedWirePlan(goal, image, JSON.stringify({ ...context, imageSpec: spec }), useAgent.getState().modelId, signal);
  signal?.throwIfAborted();
  const current = useBoard.getState();
  assertPlanContext(context.snapshot, current.activeId, current.nodes, current.edges);
  const record: CanvasPlanRecord = { schemaVersion: 1, taskId, boardId, goal, planRevision: (previous?.planRevision ?? 0) + 1,
    status: "preview", createdAt: previous?.createdAt ?? Date.now(), updatedAt: Date.now(), plan, snapshot: context.snapshot, sourceNodeId,
    model: { key: modelKey(card.id, card.model), name: `${card.name} · ${card.model}`, protocol: card.protocol },
    aspect: spec.aspect, resolution: spec.resolution, nodeIds: Object.fromEntries(plan.nodes.map(n => [n.ref, `${taskId}_${n.ref}`])) };
  await changeCanvasPlans(records => {
    signal?.throwIfAborted();
    const current = useBoard.getState();
    assertPlanContext(record.snapshot, current.activeId, current.nodes, current.edges);
    if (previous && records.find(r => r.taskId === taskId) !== previous) throw new Error("计划已被应用、取消或修订，请查看最新计划卡");
    return [...records.filter(r => r.taskId !== taskId), record];
  });
  return record;
}

const applying = new Map<string, Promise<CanvasPlanRecord>>();
/** 只由用户点击计划卡调用；模型的 tool 调用没有应用入口。 */
export function applyCanvasPlan(taskId: string): Promise<CanvasPlanRecord> {
  const pending = applying.get(taskId);
  if (pending) return pending;
  const promise = apply(taskId).finally(() => applying.delete(taskId));
  applying.set(taskId, promise);
  return promise;
}
async function apply(taskId: string) {
  await loadCanvasPlans();
  let record = getCanvasPlan(taskId);
  if (record.status === "applied") return record;
  if (record.status !== "preview") throw new Error(record.status === "applying" ? "上次落图状态待核对，请检查原画布；为避免重复，不会自动重新落图" : "该计划已取消");
  const check = () => {
    const board = useBoard.getState();
    if (!board.boards[record.boardId]) throw new Error("目标画布已不存在");
    assertPlanContext(record.snapshot, board.activeId, board.nodes, board.edges);
    validateBranchPlan(record.plan);
    const card = resolveModelCard("image", record.model.key);
    if (modelKey(card.id, card.model) !== record.model.key || card.protocol !== record.model.protocol) throw new Error("计划模型已移除或协议已变更，请重新规划");
    if (Object.values(record.nodeIds).some(id => board.nodes.some(n => n.id === id))) throw new Error("计划节点已存在，请检查原画布，不能重复落图");
  };
  check();
  const src = nodeMainImage(useBoard.getState().nodes.find(n => n.id === record.sourceNodeId));
  if (!src) throw new Error("参考图片已丢失");
  const dims = await imageDims(src);
  if (!dims?.w || !dims.h) throw new Error("参考图片无法读取");
  check();
  await changeCanvasPlans(records => {
    if (records.find(r => r.taskId === taskId) !== record) throw new Error("计划已变更，请重新查看计划卡");
    check();
    return records.map(r => r.taskId === taskId ? { ...r, status: "applying", updatedAt: Date.now() } : r);
  });
  record = getCanvasPlan(taskId);
  try {
    // 持久化期间用户可能切画布或换图，写入前同步复核，检查与插入之间不 await。
    check();
    const board = useBoard.getState();
    const spec = planImageSpec(`${record.aspect} ${record.resolution}`);
    applyWirePlan({ ...record.plan, nodes: record.plan.nodes.map(n => ({ ...n, data: n.kind === "imageGen"
      ? { ...n.data, modelId: record.model.key, ...spec, size: `${spec.width}x${spec.height}` }
      : n.data })) }, planPlacement(board.nodes, record.sourceNodeId), {
      boardId: record.boardId, existingRefs: { source: record.sourceNodeId }, nodeIds: record.nodeIds,
    });
  } catch (e) {
    await changeCanvasPlans(records => records.map(r => r.taskId === taskId ? { ...r, status: "preview" } : r));
    throw e;
  }
  await changeCanvasPlans(records => records.map(r => r.taskId === taskId ? { ...r, status: "applied", updatedAt: Date.now() } : r));
  return getCanvasPlan(taskId);
}

export async function cancelCanvasPlan(taskId: string) {
  await changeCanvasPlans(records => records.map(r => {
    if (r.taskId !== taskId) return r;
    if (r.status !== "preview") throw new Error("只能取消尚未应用的计划");
    return { ...r, status: "cancelled", updatedAt: Date.now() };
  }));
}

export function canvasPlansSummary(boardId: string) {
  return useCanvasPlans.getState().records.filter(r => r.boardId === boardId && r.status !== "cancelled")
    .map(r => ({ taskId: r.taskId, revision: r.planRevision, status: r.status, goal: r.goal, sourceNodeId: r.sourceNodeId,
      execution: r.execution ? { status: r.execution.status, attempts: r.execution.attempts.map(a => ({ nodeId: a.nodeId, status: a.status, error: a.error })), candidates: r.execution.candidates.map((c, i) => ({ id: c.id, nodeId: c.nodeId, kind: c.kind, version: i + 1 })), selectedId: r.execution.selectedId } : undefined,
      videoStage: r.videoStage,
    }));
}
