import type { AgentRuntimeRun, AgentGroupInputState } from "../types";
import { validateAgentGroupInputRun } from "./groupInputAdoption";

/**
 * 旧输入事务的组声明时间投影（纯函数，只读原 run 与其组输入历史）：
 * 把任务在指定 revision 时的 {dependsOn, groupInputs} 还原出来，供主控把历史输入
 * 回执与当时真实组声明比较——不能把旧依赖永远强行等同当前依赖。
 *
 * 回退规则：自最新组历史向前，仅 phase committed/conflict 的已发布记录生效；
 * baseRevision+1 > 查询 revision 的记录发生在查询点之后，须在「change.after 与
 * 当前投影逐字衔接（JSON 键顺序忽略、数组有序，含 groupInputs 不只比 dependsOn）」
 * 之后回退到 change.before；无该任务变更、或已发布记录早于查询点则保持投影。
 * prepared/board_saved（未发布）与 abandoned（隔离）记录从不参与投影。
 * 每条记录必须归属同一 run/board；查询 revision ∈ 1..run.revision；历史循环或
 * 超过 32 层拒绝。返回深克隆，不改原 run/原历史。
 */
export type AgentInputTaskMetadata = { dependsOn: string[]; groupInputs?: AgentGroupInputState };

const order = (v: unknown): unknown => Array.isArray(v) ? v.map(order)
  : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, order(x)])) : v;
const sameMeta = (a: unknown, b: unknown): boolean => JSON.stringify(order(a)) === JSON.stringify(order(b));

export function agentInputTaskMetadataAt(run: AgentRuntimeRun, taskId: string, revision: number): AgentInputTaskMetadata {
  validateAgentGroupInputRun(run);
  if (!Number.isSafeInteger(revision) || revision < 1 || revision > run.revision) throw Error("查询 revision 超出原 run 的 1..revision 范围");
  const task = run.tasks.find(t => t.id === taskId);
  if (!task) throw Error("查询任务不属于原 run");
  let dependsOn: string[] = task.dependsOn;
  let groupInputs: AgentGroupInputState | undefined = task.groupInputs;
  let hasPublishedSource = false;
  const seen = new Set<string>();
  for (let r = run.groupInputAdoption; r; r = r.previous) {
    if (seen.size >= 32 || seen.has(r.id)) throw Error("组输入历史循环或超过 32 层");
    seen.add(r.id);
    if (r.runId !== run.id || r.boardId !== run.boardId) throw Error("组输入历史记录不属于原 run/画布");
    const change = r.changes.find(c => c.taskId === taskId);
    if (!change) continue;
    if (r.phase !== "committed" && r.phase !== "conflict") continue; // 未发布/隔离记录从不参与投影
    hasPublishedSource = true;
    if (r.baseRevision + 1 > revision) {
      const after = { dependsOn: change.after.dependsOn, groupInputs: change.after.groupInputs };
      if (!sameMeta(after, { dependsOn, groupInputs })) throw Error("组输入历史与查询投影不衔接，不能回退");
      dependsOn = change.before.dependsOn;
      groupInputs = change.before.groupInputs;
    }
  }
  if (!hasPublishedSource && groupInputs !== undefined) throw Error("任务组声明缺少原已发布采用历史");
  return { dependsOn: structuredClone(dependsOn), ...(groupInputs !== undefined ? { groupInputs: structuredClone(groupInputs) } : {}) };
}
