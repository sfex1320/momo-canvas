import { sha256Hex } from "./vectorRebuild/hash";
import { flushAssets, useAssets, type CollectInput } from "./stores/assetStore";
import { flushBoards, useBoard } from "./stores/boardStore";
import type { ImageGenData } from "./types";
import { loadJSONChecked } from "./persist";
import { isWebCloudApp } from "../platform/env";

type Receipt = NonNullable<ImageGenData["workbenchDelivery"]>;
const inFlight = new Map<string, Promise<void>>();

async function imageHashes(results: string[]) {
  return Promise.all(results.map(src => sha256Hex(new TextEncoder().encode(src))));
}

export async function imageDeliveryReceipt(boardId: string, nodeId: string, results: string[], meta: Omit<CollectInput, "src">): Promise<Receipt> {
  return {
    id: "workbench-" + crypto.randomUUID(),
    boardId, nodeId,
    outputs: await imageHashes(results),
    prompt: meta.prompt ?? "",
    model: meta.model ?? "",
    gen: meta.gen, durationMs: meta.durationMs, testModel: meta.testModel,
  };
}

function readJob(boardId: string, nodeId: string) {
  const state = useBoard.getState();
  const nodes = state.activeId === boardId ? state.nodes : state.boards[boardId]?.nodes;
  const node = nodes?.find(item => item.id === nodeId && item.type === "imageGen");
  return node?.data as ImageGenData | undefined;
}

export function finishWorkbenchImageDelivery(boardId: string, nodeId: string): Promise<void> {
  const data = readJob(boardId, nodeId);
  const receipt = data?.workbenchDelivery;
  const results = data?.results;
  if (!receipt || receipt.delivered || !results?.length) return Promise.resolve();
  if (receipt.boardId !== boardId || receipt.nodeId !== nodeId) return Promise.reject(Error("入库记录属于原画布的生成节点"));
  const key = JSON.stringify([boardId, nodeId, receipt.id]);
  const pending = inFlight.get(key);
  if (pending) return pending;

  const assertCurrent = () => {
    const live = readJob(boardId, nodeId);
    if (live?.workbenchDelivery !== receipt || live.results !== results || live.status !== "done") throw Error("原生成成品已变化，停止入库");
  };
  const perform = async () => {
    assertCurrent();
    const actual = await imageHashes(results);
    if (actual.length !== receipt.outputs.length || actual.some((hash, index) => hash !== receipt.outputs[index])) {
      throw Error("当前图片与原任务成品不符");
    }
    await flushBoards();
    if (!isWebCloudApp) {
      const saved = await loadJSONChecked<{ items: import("./types").AssetItem[] }>("assets.json", "v1");
      if (!saved.ok) throw Error("无法核对已入库的成品");
      if (saved.value?.items.some(item => item.groupId === receipt.id
        && !useAssets.getState().items.some(live => live.id === item.id))) throw Error("其他窗口已处理此成品，请刷新后核对");
    }
    for (const [i, src] of results.entries()) {
      assertCurrent();
      const { items, trash } = useAssets.getState();
      const groupSlot = `result:${i}`;
      const belongs = (item: import("./types").AssetItem) =>
        item.boardId === boardId && item.nodeId === nodeId && item.groupId === receipt.id && item.groupSlot === groupSlot;
      if (trash.some(belongs)) throw Error("原成品已移入回收站，可从回收站恢复");
      if (items.some(belongs)) continue;
      const item = await useAssets.getState().collect({
        src, kind: "image", boardId, nodeId, prompt: receipt.prompt, model: receipt.model,
        gen: receipt.gen, testModel: receipt.testModel, durationMs: receipt.durationMs,
        group: { groupId: receipt.id, groupSlot, groupKind: "generation", groupLabel: receipt.prompt, groupCover: i === 0 },
      }, { assertCurrent });
      if (!item) throw Error("此成品尚未入库");
    }
    await flushAssets();
    assertCurrent();
    useBoard.getState().updateData(nodeId, { workbenchDelivery: { ...receipt, delivered: true } }, { boardId, result: true });
    await flushBoards();
  };
  // Chromium/WebView2 的同源锁同时约束同一项目在多个标签中补入库。
  const task = navigator.locks ? navigator.locks.request(key, perform) : perform();
  inFlight.set(key, task);
  const release = () => { if (inFlight.get(key) === task) inFlight.delete(key); };
  void task.then(release, release);
  return task;
}
