import { isWebCloudApp } from "../platform/env";
import { requireCloudSpace } from "../platform/cloudSession";
import { isCloudProvider } from "../platform/cloudModelBridge";
import { modelKey } from "./modelKeys";
import { flushBoards, useBoard } from "./stores/boardStore";
import { resolveModelCard } from "./stores/settingsStore";
import { useUi } from "./stores/uiStore";
import { usePromptHist } from "./stores/promptHistStore";
import { recoveredImageResults, type ImageGenReq } from "./services/imageGen";
import { queryRemotePinnedJob } from "./services/remoteSubmitGuard";
import { imageDeliveryReceipt, finishWorkbenchImageDelivery } from "./workbenchImageDelivery";
import type { ImageGenData, ModelCard, WorkbenchImageRemote } from "./types";

function readNode(boardId: string, nodeId: string) {
  const state = useBoard.getState();
  const nodes = state.activeId === boardId ? state.nodes : state.boards[boardId]?.nodes;
  return nodes?.find(node => node.id === nodeId && node.type === "imageGen");
}

function save(boardId: string, nodeId: string, patch: Partial<ImageGenData>) {
  useBoard.getState().updateData(nodeId, patch, { boardId, result: true });
  return flushBoards();
}

export function originalImageRequest(boardId: string, nodeId: string, card: ModelCard, prompt: string, inputRevision: number,
  visualDesign: WorkbenchImageRemote["visualDesign"], assertCurrent: () => void): Partial<ImageGenReq> {
  const id = crypto.randomUUID();
  const common = { id, boardId, nodeId, modelKey: modelKey(card.id, card.model), modelLabel: card.name, prompt, inputRevision, visualDesign };
  const receipt: WorkbenchImageRemote = isWebCloudApp && isCloudProvider(card.id)
    ? { ...common, platform: "nas", space: requireCloudSpace() }
    : { ...common, platform: "desktop" };
  const beforeOriginalImageSubmit = async () => {
    assertCurrent();
    const live = readNode(boardId, nodeId);
    const prior = live?.data.workbenchRemote as WorkbenchImageRemote | undefined;
    if (!live || (live.data.rev ?? 0) !== inputRevision || prior?.boardId === boardId && prior.nodeId === nodeId) throw Error("生成输入已变化或已有原任务登记");
    if (receipt.platform === "nas" && requireCloudSpace() !== receipt.space) throw Error("工作空间已切换");
    await save(boardId, nodeId, { workbenchRemote: receipt });
    assertCurrent();
  };
  if (receipt.platform === "nas") return { beforeOriginalImageSubmit, cloudRecovery: { id, space: receipt.space } };
  return { beforeOriginalImageSubmit, onOriginalImageJob: async (job) => {
    const live = readNode(boardId, nodeId)?.data.workbenchRemote as WorkbenchImageRemote | undefined;
    if (live?.id !== id) throw Error("原任务记录已变化，请重新查看任务状态");
    await save(boardId, nodeId, { workbenchRemote: { ...receipt, job } });
  } };
}

export async function recoverWorkbenchImage(boardId: string, nodeId: string): Promise<string> {
  const node = readNode(boardId, nodeId);
  const receipt = node?.data.workbenchRemote as WorkbenchImageRemote | undefined;
  if (!node || !receipt || node.data.status === "running") throw Error("当前没有可查询的原任务");
  if (receipt.boardId !== boardId || receipt.nodeId !== nodeId) throw Error("生成记录属于原画布的生成节点");
  const assertCurrent = () => {
    if (useBoard.getState().activeId !== boardId || readNode(boardId, nodeId)?.data.workbenchRemote !== receipt
      || (receipt.platform === "nas" && requireCloudSpace() !== receipt.space)) throw Error("原任务或工作空间已切换");
  };
  let status: { state: string; result?: unknown };
  let card: ModelCard | undefined;
  if (receipt.platform === "nas") {
    const { queryCloudImageRecovery } = await import("../platform/aiGateway");
    status = await queryCloudImageRecovery(receipt.id, receipt.space);
  }
  else {
    if (!receipt.job) return "原请求未留下查询地址。请在模型服务中核对原任务成品。";
    card = resolveModelCard("image", receipt.modelKey);
    if (modelKey(card.id, card.model) !== receipt.modelKey) throw Error("原生成模型已变更，请恢复原配置后再查询");
    const { protocol, model, routeSHA256 } = receipt.job;
    const { response } = await queryRemotePinnedJob(card, receipt.job, { kind: "image", protocol, model, routeSHA256 }, AbortSignal.timeout(12_000));
    const responseId = response?.task_id ?? response?.taskId ?? response?.job_id ?? response?.id;
    if (responseId != null && String(responseId) !== receipt.job.id) throw Error("查询返回的任务编号与原任务不符");
    const pending = ["queued", "pending", "processing", "running", "in_progress"];
    const failed = ["failed", "cancelled", "canceled", "rejected"];
    const state = String(response?.status ?? "").toLowerCase();
    status = { state: pending.includes(state) ? "running" : failed.includes(state) ? "failed" : "ready", result: response };
  }
  assertCurrent();
  if (status.state === "failed") {
    await save(boardId, nodeId, { workbenchRemote: undefined, status: "error", error: "原任务已结束，未生成成品" });
    return "原任务已结束，未生成成品。可检查参数后重新生成。";
  }
  if (status.state === "running") return "原任务仍在生成，稍后可再次查询。";
  if (status.state === "expired") return "原成品已超过服务器保留期。";
  if (status.state !== "ready") return "暂时无法确认原任务是否已完成。请稍后再查。";
  const results = await recoveredImageResults(status.result, card);
  if (!results.length) return "原任务尚无可恢复的成品。";
  const delivery = await imageDeliveryReceipt(boardId, nodeId, results, { prompt: receipt.prompt, model: receipt.modelLabel,
    gen: { nodeKind: "imageGen", prompt: receipt.prompt, modelId: receipt.modelKey, visualDesign: receipt.visualDesign } });
  assertCurrent();
  const current = readNode(boardId, nodeId)?.data;
  const revisionChanged = (current?.rev ?? 0) !== receipt.inputRevision;
  const history = (current as ImageGenData | undefined)?.history ?? [];
  await save(boardId, nodeId, { status: "done", error: undefined, progress: undefined, results, picked: 0,
    history: [{ ts: Date.now(), prompt: receipt.prompt, modelId: receipt.modelKey, params: { visualDesign: receipt.visualDesign, resultTestModel: false }, results }, ...history].slice(0, 10),
    workbenchRemote: undefined, workbenchDelivery: delivery, resultDiagnostics: undefined, resultTestModel: false });
  usePromptHist.getState().record(receipt.prompt);
  for (const src of results) useUi.getState().addGallery({ kind: "image", src, prompt: receipt.prompt, model: receipt.modelLabel, nodeId });
  try { await finishWorkbenchImageDelivery(boardId, nodeId); } catch { return "已找回原成品，可继续入库。"; }
  return revisionChanged ? "已找回并入库原成品，保留当前编辑的提示词和参数。" : "已找回并入库原成品。";
}
