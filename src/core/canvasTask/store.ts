import { create } from "zustand";
import type { CanvasPlanRecord } from "../types";
import { loadJSONChecked, saveJSON } from "../persist";
import { validateBranchPlan, validatePhotoshopImagePlan, validatePhotoshopPlanOrigin } from "./plan";

const FILE = "canvas-task-plans.json";
export const useCanvasPlans = create<{ records: CanvasPlanRecord[]; loaded: boolean; error?: string }>(() => ({ records: [], loaded: false }));
let init: Promise<void> | undefined;
let chain: Promise<unknown> = Promise.resolve();

export function loadCanvasPlans(): Promise<void> {
  if (init) return init;
  init = (async () => {
    const result = await loadJSONChecked<CanvasPlanRecord[]>(FILE, "v1");
    if (!result.ok) throw new Error(`画布计划读取失败：${result.reason}`);
    const records = result.value ?? [];
    if (!Array.isArray(records)) throw new Error("画布计划记录格式不正确，已停止写入以保留原记录");
    const ids = new Set<string>();
    for (const r of records) {
      if (r.schemaVersion !== 1 || !r.taskId || ids.has(r.taskId) || !r.boardId || !r.snapshot?.signatures || !r.model?.key || !r.nodeIds || !["preview", "applying", "applied", "cancelled"].includes(r.status)) throw new Error("画布计划版本或记录异常，已停止写入");
      if (r.origin) { validatePhotoshopPlanOrigin(r.origin); validatePhotoshopImagePlan(r.plan,r.origin.taskType==='reference-style'); }
      else validateBranchPlan(r.plan);
      ids.add(r.taskId);
      if (r.execution) {
        r.execution.attempts = r.execution.attempts.map(a => a.status === "submitted" ? { ...a, status: "unknown", error: "应用中断，远端结果待核对；不会自动重新提交" } : a);
        if (r.execution.status === "running") r.execution.status = "paused";
      }
    }
    useCanvasPlans.setState({ records, loaded: true, error: undefined });
  })().catch(e => { useCanvasPlans.setState({ error: String(e.message ?? e) }); throw e; });
  return init;
}

/** 先持久化再公开新状态；落盘失败不能声称已记录执行意图。 */
export async function changeCanvasPlans(change: (records: CanvasPlanRecord[]) => CanvasPlanRecord[]): Promise<void> {
  await loadCanvasPlans();
  const next = chain.catch(() => {}).then(async () => {
    const records = change(useCanvasPlans.getState().records);
    await saveJSON(FILE, "v1", records, { throwOnError: true });
    useCanvasPlans.setState({ records });
  });
  chain = next;
  await next;
}

export function getCanvasPlan(taskId: string) {
  const r = useCanvasPlans.getState().records.find(r => r.taskId === taskId);
  if (!r) throw new Error("找不到该画布计划");
  return r;
}
