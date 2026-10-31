import type { AgentRuntimeRun, AgentRuntimeTask, AgentTaskAttempt } from "../types";

/**
 * AG-UI 协议薄事件适配（官方实现 @ag-ui/core 1.0.3，MIT）。
 * 把 AgentRuntimeRun 的持久状态/差分映射为官方事件子集，供根端原 UI 做观察态消费。
 * 纯函数：不读 store、不联网、不落盘、不订阅、不修改传入对象；生产代码不依赖
 * spikes/agui-protocol 的独立安装，事件形状用本文件的严格字面类型表达，并由
 * scripts/test-agent-agui.mjs 与 spikes/agui-protocol 的官方 EventSchema 校验保持一致。
 *
 * 映射子集（只含有真实持久证据的事件）：
 * - RUN_STARTED / RUN_FINISHED(success|interrupt|cancelled) / RUN_ERROR：run.status 迁移；
 * - STEP_STARTED / STEP_FINISHED：task.status 进入 running / 终态（succeeded|failed|canceled）；
 * - STATE_SNAPSHOT：run 的最小可观察投影；
 * - TOOL_CALL_START / END / RESULT：attempt 账本（toolCallId＝真实 attempt.id）。
 * 不映射 TEXT_MESSAGE_*（Agent 事件是 UI 便签，不是模型流式 delta）、TOOL_CALL_ARGS、
 * STATE_DELTA 与正文审核子调用（contentReviews）——没有对应证据。
 *
 * ID 归属：threadId＝run.id，是 Momo 线程稳定 ID，不是 provider 会话/线程；
 * runId＝`run.id@revision`（Momo 持久 revision 界定的一次执行段；同一 revision 内
 * 暂停→恢复会复用同一 runId 重新 RUN_STARTED，这是已知边界，不伪造执行计数器）；
 * provider 任务 id 在 attempt.providerJob，本层不出协议。
 */

export type MomoAguiProtocolVersion = "1.0";
export const MOMO_AGUI_PROTOCOL_VERSION: MomoAguiProtocolVersion = "1.0";

/** STATE_SNAPSHOT 载荷：仅持久可观察的状态/计数，敏感正文与请求快照一律不进协议。 */
export type MomoAguiSnapshotState = {
  kind: "momo.agent-run@1";
  threadId: string; runId: string; boardId: string;
  revision: number; status: AgentRuntimeRun["status"]; mode: AgentRuntimeRun["mode"];
  createdAt: number; updatedAt: number;
  counts: { tasks: number; attempts: number; done: number; failed: number; unknown: number };
  tasks: Array<{
    id: string; kind: AgentRuntimeTask["kind"]; status: AgentRuntimeTask["status"];
    attemptCount: number; outputAssetIds: string[]; error?: string;
  }>;
  elapsedMs?: number; activeSince?: number; error?: string;
};

export type MomoAguiRunStartedEvent = {
  type: "RUN_STARTED"; timestamp: number; threadId: string; runId: string; protocolVersion: MomoAguiProtocolVersion;
};
export type MomoAguiRunOutcome =
  | { type: "success" }
  /** paused/waiting_approval/needs_review：run 让出控制权等待用户，未完成也不能报成功。 */
  | { type: "interrupt"; interrupts: Array<{ id: string; reason: string }> }
  | { type: "cancelled" };
export type MomoAguiRunFinishedEvent = {
  type: "RUN_FINISHED"; timestamp: number; threadId: string; runId: string; outcome: MomoAguiRunOutcome;
};
export type MomoAguiRunErrorEvent = { type: "RUN_ERROR"; timestamp: number; message: string };
export type MomoAguiStepStartedEvent = { type: "STEP_STARTED"; timestamp: number; stepName: string };
export type MomoAguiStepFinishedEvent = { type: "STEP_FINISHED"; timestamp: number; stepName: string };
export type MomoAguiStateSnapshotEvent = { type: "STATE_SNAPSHOT"; timestamp: number; snapshot: MomoAguiSnapshotState };
export type MomoAguiToolCallStartEvent = { type: "TOOL_CALL_START"; timestamp: number; toolCallId: string; toolCallName: string };
export type MomoAguiToolCallEndEvent = { type: "TOOL_CALL_END"; timestamp: number; toolCallId: string };
export type MomoAguiToolCallResultEvent = {
  type: "TOOL_CALL_RESULT"; timestamp: number; messageId: string; toolCallId: string; content: string;
};
export type MomoAguiEvent =
  | MomoAguiRunStartedEvent | MomoAguiRunFinishedEvent | MomoAguiRunErrorEvent
  | MomoAguiStepStartedEvent | MomoAguiStepFinishedEvent
  | MomoAguiStateSnapshotEvent
  | MomoAguiToolCallStartEvent | MomoAguiToolCallEndEvent | MomoAguiToolCallResultEvent;

/** Momo 线程稳定 ID＝run.id；不是 provider thread。 */
export const aguiThreadIdOf = (run: Pick<AgentRuntimeRun, "id">): string => run.id;
/** 一次执行段＝run.id@revision；同 revision 内暂停→恢复复用同一 runId（已知边界）。 */
export const aguiRunIdOf = (run: Pick<AgentRuntimeRun, "id" | "revision">): string => `${run.id}@${run.revision}`;

const TASK_TERMINAL: ReadonlySet<string> = new Set(["succeeded", "failed", "canceled"]);
/** 仅投影有界身份和状态；原目标/错误可能含用户粘贴的凭证，正文保留在原UI。 */
function assertProjectionSource(run:AgentRuntimeRun){
  const id=(v:unknown)=>typeof v==='string'&&!!v&&v.length<=128&&!/[\r\n]/.test(v);
  if(!id(run.id)||!id(run.boardId)||!Number.isSafeInteger(run.revision)||run.revision<1||!Number.isFinite(run.updatedAt)||!Number.isFinite(run.createdAt)||!Array.isArray(run.tasks)||run.tasks.length>32)throw Error('AG-UI 运行身份或快照超过边界');
  const tasks=new Set<string>(),attempts=new Set<string>();
  for(const t of run.tasks){if(!id(t.id)||tasks.has(t.id)||!Array.isArray(t.attempts)||t.attempts.length>128||!Array.isArray(t.outputAssetIds)||t.outputAssetIds.length>128||t.outputAssetIds.some(x=>!id(x)))throw Error('AG-UI 任务/资产身份或数量超过边界');tasks.add(t.id);for(const a of t.attempts){if(!id(a.id)||attempts.has(a.id)||attempts.size>=512||!Number.isFinite(a.startedAt)||a.finishedAt!==undefined&&!Number.isFinite(a.finishedAt))throw Error('AG-UI 调用身份重复或超过边界');attempts.add(a.id);}}
}

const snapshotTask = (t: AgentRuntimeTask): MomoAguiSnapshotState["tasks"][number] => ({
  id: t.id,
  kind: t.kind,
  status: t.status,
  attemptCount: t.attempts.length,
  outputAssetIds: [...t.outputAssetIds],
  ...(t.error !== undefined ? { error: '详情保留在原任务' } : {}),
});

/** run 的 STATE_SNAPSHOT：首次 attach 或对账时由根端先发，旧 run 同样可用。 */
export function agentRunToAguiSnapshot(run: AgentRuntimeRun): MomoAguiStateSnapshotEvent {
  assertProjectionSource(run);
  let attempts = 0, done = 0, failed = 0, unknown = 0;
  for (const t of run.tasks) for (const a of t.attempts) {
    attempts += 1;
    if (a.status === "done") done += 1;
    else if (a.status === "failed") failed += 1;
    else if (a.status === "unknown") unknown += 1;
  }
  return {
    type: "STATE_SNAPSHOT",
    timestamp: run.updatedAt,
    snapshot: {
      kind: "momo.agent-run@1",
      threadId: aguiThreadIdOf(run),
      runId: aguiRunIdOf(run),
      boardId: run.boardId,
      revision: run.revision,
      status: run.status,
      mode: run.mode,
      createdAt: run.createdAt,
      updatedAt: run.updatedAt,
      counts: { tasks: run.tasks.length, attempts, done, failed, unknown },
      tasks: run.tasks.map(snapshotTask),
      ...(run.elapsedMs !== undefined ? { elapsedMs: run.elapsedMs } : {}),
      ...(run.activeSince !== undefined ? { activeSince: run.activeSince } : {}),
      ...(run.error !== undefined ? { error: '详情保留在原任务' } : {}),
    },
  };
}

/** TOOL_CALL_RESULT 载荷：只出持久可观察结论；request/modelResponseText/textOutput/providerJob 不出协议。 */
const toolResultContent = (task: AgentRuntimeTask, attempt: AgentTaskAttempt): string => JSON.stringify(
  attempt.status === "done"
    ? { status: "done", taskId: task.id, attemptId: attempt.id, assetIds: [...(attempt.assetIds ?? [])], textCandidate: attempt.textOutput !== undefined }
    : { status: "failed", taskId: task.id, attemptId: attempt.id, hasError: attempt.error !== undefined },
);

/**
 * 两次持久 run 快照的增量事件。previous 为 undefined（首次 attach）时返回空——
 * 生命周期不回放，由调用方先发 agentRunToAguiSnapshot；冷恢复 running→paused
 * 因此不可能被伪造成 success。终态对终态（succeeded→succeeded 等）不重复发。
 */
export function agentRunToAguiEvents(previous: AgentRuntimeRun | undefined, current: AgentRuntimeRun): MomoAguiEvent[] {
  if (!previous) return [];
  assertProjectionSource(previous);assertProjectionSource(current);
  if (previous.id !== current.id) throw Error("AG-UI 增量必须来自同一自主任务 run");
  if (previous.boardId !== current.boardId) throw Error("AG-UI 增量所属画布不一致");
  if (current.revision !== previous.revision) throw Error("AG-UI 跨 revision 必须重新发送快照，不能沿用旧执行事件");
  const out: MomoAguiEvent[] = [];
  const threadId = aguiThreadIdOf(current), runId = aguiRunIdOf(current);
  if (previous.status !== "running" && current.status === "running")
    out.push({ type: "RUN_STARTED", timestamp: current.updatedAt, threadId, runId, protocolVersion: MOMO_AGUI_PROTOCOL_VERSION });
  for (const task of current.tasks) {
    const prev = previous.tasks.find(t => t.id === task.id);
    if (prev && prev.status !== "running" && task.status === "running")
      out.push({ type: "STEP_STARTED", timestamp: current.updatedAt, stepName: task.id });
    const prevAttempts = new Map((prev?.attempts ?? []).map(a => [a.id, a] as const));
    for (const attempt of task.attempts) {
      const was = prevAttempts.get(attempt.id);
      // blocked＝从未真正提交的尝试，不算 tool call；首次观察到非 blocked 即 START。
      if (attempt.status !== "blocked" && (!was || was.status === "blocked"))
        out.push({ type: "TOOL_CALL_START", timestamp: attempt.startedAt, toolCallId: attempt.id, toolCallName: task.kind });
      // unknown 是「已提交但结果未知」：不能当完成，只有落到 done/failed 才 END+RESULT。
      const resolvable = attempt.status === "done" || attempt.status === "failed";
      const wasPending = !was || was.status === "submitted" || was.status === "unknown";
      if (resolvable && wasPending) {
        const ts = attempt.finishedAt ?? current.updatedAt;
        out.push({ type: "TOOL_CALL_END", timestamp: ts, toolCallId: attempt.id });
        out.push({ type: "TOOL_CALL_RESULT", timestamp: ts, messageId: `${attempt.id}:result`, toolCallId: attempt.id, content: toolResultContent(task, attempt) });
      }
    }
    if (prev && !TASK_TERMINAL.has(prev.status) && TASK_TERMINAL.has(task.status))
      out.push({ type: "STEP_FINISHED", timestamp: current.updatedAt, stepName: task.id });
  }
  // run 终态/让出放最后，消费者按序收尾。
  if (previous.status !== "succeeded" && current.status === "succeeded")
    out.push({ type: "RUN_FINISHED", timestamp: current.updatedAt, threadId, runId, outcome: { type: "success" } });
  if (previous.status !== "canceled" && current.status === "canceled")
    out.push({ type: "RUN_FINISHED", timestamp: current.updatedAt, threadId, runId, outcome: { type: "cancelled" } });
  if (previous.status !== "failed" && current.status === "failed")
    out.push({ type: "RUN_ERROR", timestamp: current.updatedAt, message: '运行失败，详情保留在原任务' });
  if (previous.status === "running" && (current.status === "paused" || current.status === "waiting_approval" || current.status === "needs_review"))
    out.push({
      type: "RUN_FINISHED", timestamp: current.updatedAt, threadId, runId,
      outcome: { type: "interrupt", interrupts: [{ id: `${current.id}:yield:${current.revision}`, reason: `momo:yield:${current.status}` }] },
    });
  return out;
}
