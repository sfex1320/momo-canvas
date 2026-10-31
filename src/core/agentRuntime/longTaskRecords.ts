import type { AgentRuntimeRun, AgentRuntimeTask, AgentTaskAttempt } from "../types";
import {validateAgentCodexReceipts} from './codexReceipt.ts';

/**
 * V2 长任务数据契约（OPEN_SOURCE_MASTER_V2 §4「长任务最小数据契约」）只读投影。
 * 纯函数：不落盘、不建第二持久化、不修改传入对象；只从已持久化的
 * AgentRuntimeRun/Task/Attempt 真实字段映射，旧数据缺字段一律 null 并列入
 * missing_fields，禁止虚构 provider thread / idempotency key / 实际费用 / 重试计数。
 *
 * 记录粒度：每个已提交（非 blocked）attempt 一条记录（tool_call_id＝attempt.id，
 * source＝momo-attempt，本地已提交 intent）；没有任何已提交 attempt 的任务出一条
 * task 占位记录（tool_call_id＝null）。blocked 从未真正提交，绝不冒充 tool call。
 * thread_id＝run.id 且 thread_source＝"momo-run"（Momo 协议线程，不是 provider thread；
 * provider凭证沿原Comfy job或已验证的原Codex恢复receipt，不把本地journal ID当provider任务）。checkpoint_ref＝
 * `run.id@revision`，指向原 agent-runtime.json 的既有 run 记录，不新建检查点存储。
 * 隐私：error 原文/request/raw/正文/签名/密钥不出投影，只给派生 error_code。
 */
export type AgentLongTaskRecord = {
  project_id: string | null;
  run_id: string;
  task_id: string;
  thread_id: string;
  thread_source: "momo-run";
  /** Momo 计划步与任务一一对应，step_id＝task.id。 */
  step_id: string;
  dependency_ids: string[];
  node_ids: string[];
  tool_call_id: string | null;
  tool_call_source: "momo-attempt" | null;
  provider_task_id: string | null;
  provider_kind: "comfy" | "codex" | null;
  provider_task_source:'comfy-prompt'|'codex-turn'|null;
  provider_thread_id:string|null;
  provider_turn_id:string|null;
  original_task_ref:string|null;
  idempotency_key: string | null;
  input_asset_ids: string[] | null;
  output_asset_ids: string[];
  /** pending/ready/running/waiting_approval/blocked/succeeded/failed/canceled/needs_review；
      attempt 的 unknown 为 Momo 扩展值——结果未知，不冒充成功或失败。 */
  status: string;
  retry_count: number | null;
  updated_at: number;
  checkpoint_ref: string;
  error_code: string | null;
  cost_observed: number | null;
  record_kind: "task" | "attempt";
  missing_fields: string[];
};

/** 有界校验：与运行限额同量级（maxCalls≤100、maxRetries≤3）的宽松上限，防异常输入撑爆投影。 */
const MAX_TASKS = 32;
const MAX_CALLS = 512;
/** 契约字段固定顺序，missing_fields 输出稳定。 */
const CONTRACT_FIELDS = ["project_id", "tool_call_id", "provider_task_id", "provider_thread_id", "provider_turn_id", "idempotency_key", "input_asset_ids", "retry_count", "cost_observed", "output_asset_ids"] as const;

const attemptStatusOf = (a: AgentTaskAttempt): string =>
  a.status === "submitted" ? "running" : a.status === "done" ? "succeeded" : a.status === "failed" ? "failed" : a.status === "unknown" ? "unknown" : a.status;

const base = (run: AgentRuntimeRun, task: AgentRuntimeTask): Omit<AgentLongTaskRecord, "status" | "updated_at" | "error_code" | "cost_observed" | "record_kind" | "tool_call_id" | "tool_call_source" | "provider_task_id" | "provider_kind" | "missing_fields"> => ({
  project_id: run.directorBinding?.projectId ?? null,
  run_id: run.id,
  task_id: task.id,
  thread_id: run.id,
  thread_source: "momo-run",
  provider_task_source:null,provider_thread_id:null,provider_turn_id:null,original_task_ref:null,
  step_id: task.id,
  dependency_ids: [...task.dependsOn],
  node_ids: [task.nodeId],
  idempotency_key: null, // 无持久提交幂等键凭证，不虚构
  input_asset_ids: null, // inputs 是画布节点 id，无逐任务输入资产账本，不从文本猜
  output_asset_ids: [...task.outputAssetIds],
  retry_count: null, // 无自动重试计数账本；attempts.length-1 不是准确重试数，不冒充
  checkpoint_ref: `agent-runtime.json#${run.id}@${run.revision}`,
});

export function agentLongTaskRecords(run: AgentRuntimeRun): AgentLongTaskRecord[] {
  const validId=(v:unknown)=>typeof v==='string'&&!!v&&v.length<=256&&!/[\r\n]/.test(v);
  if(!validId(run.id)||!validId(run.boardId)||!Number.isSafeInteger(run.revision)||run.revision<1||!Number.isFinite(run.updatedAt)||!Array.isArray(run.tasks))throw Error('长任务投影身份或版本无效');
  if (run.tasks.length > MAX_TASKS) throw Error(`长任务投影任务数 ${run.tasks.length} 超出有界校验上限 ${MAX_TASKS}`);
  validateAgentCodexReceipts([run]);
  const records: AgentLongTaskRecord[] = [];
  let calls = 0;
  const taskIds=new Set<string>(),attemptIds=new Set<string>();
  for (const task of run.tasks) {
    if(!validId(task.id)||!validId(task.nodeId)||taskIds.has(task.id)||!Array.isArray(task.dependsOn)||task.dependsOn.length>31||task.dependsOn.some(id=>!validId(id))||!Array.isArray(task.outputAssetIds)||task.outputAssetIds.length>128||task.outputAssetIds.some(id=>!validId(id))||!Array.isArray(task.attempts))throw Error('长任务投影任务身份或引用无效');taskIds.add(task.id);
    for(const a of task.attempts){if(!validId(a.id)||attemptIds.has(a.id)||attemptIds.size>=MAX_CALLS||!Number.isFinite(a.startedAt)||a.finishedAt!==undefined&&!Number.isFinite(a.finishedAt)||a.actualCost!==undefined&&(!Number.isFinite(a.actualCost)||a.actualCost<0)||a.assetIds!==undefined&&(!Array.isArray(a.assetIds)||a.assetIds.length>128||a.assetIds.some(id=>!validId(id))))throw Error('长任务投影调用身份/资产/费用超出有界校验');attemptIds.add(a.id);}
    const submitted = task.attempts.filter(a => a.status !== "blocked");
    calls += submitted.length;
    if (calls > MAX_CALLS) throw Error(`长任务投影已提交调用数 ${calls} 超出有界校验上限 ${MAX_CALLS}`);
    if (submitted.length === 0) {
      const missing = CONTRACT_FIELDS.filter(f => f === "project_id" ? !run.directorBinding?.projectId : f !== "output_asset_ids");
      records.push({
        ...base(run, task),
        tool_call_id: null,
        tool_call_source: null,
        provider_task_id: null,
        provider_kind: null,
        status: task.status,
        updated_at: run.updatedAt,
        error_code: task.status === "failed" ? "task_failed" : null,
        cost_observed: null,
        record_kind: "task",
        missing_fields: [...missing],
      });
      continue;
    }
    for (const attempt of submitted) {
      const job = attempt.providerJob,original=attempt.codexOriginalReceipt;
      records.push({
        ...base(run, task),
        tool_call_id: attempt.id,
        output_asset_ids: [...(attempt.assetIds??[])],
        tool_call_source: "momo-attempt",
        provider_task_id: job?.id ?? original?.turnId ?? null,
        provider_kind: job ? job.kind : original?'codex':null,
        provider_task_source:job?'comfy-prompt':original?.turnId?'codex-turn':null,
        provider_thread_id:original?.threadId??null,provider_turn_id:original?.turnId??null,
        original_task_ref:original?`codex-original-tasks#${original.recordId}`:null,
        status: attemptStatusOf(attempt),
        updated_at: attempt.finishedAt ?? attempt.startedAt,
        error_code: attempt.status === "failed" ? "attempt_failed" : null,
        cost_observed: attempt.actualCost ?? null, // 只认 actualCost；estimatedCost 是预估，禁用
        record_kind: "attempt",
        missing_fields: CONTRACT_FIELDS.filter(f =>
          (f === "project_id" && !run.directorBinding?.projectId) ||
          (f === "provider_task_id" && !job&&!original?.turnId) ||
          (f === "provider_thread_id" && !original?.threadId) ||
          (f === "provider_turn_id" && !original?.turnId) ||
          (f === "idempotency_key") ||
          (f === "input_asset_ids") ||
          (f === "retry_count") ||
          (f === "output_asset_ids" && attempt.assetIds === undefined) ||
          (f === "cost_observed" && attempt.actualCost === undefined),
        ),
      });
    }
  }
  return records;
}
