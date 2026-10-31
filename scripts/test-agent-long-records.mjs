#!/usr/bin/env node
/**
 * V2 长任务契约只读投影定向检查（Node strip types，0 模型、无新依赖）。
 * 运行：node scripts/test-agent-long-records.mjs
 */
let failed = 0;
const ok = (name, cond, detail = "") => {
  if (cond) console.log(`  PASS ${name}`);
  else { failed += 1; console.log(`  FAIL ${name}${detail ? `：${detail}` : ""}`); }
};
const { agentLongTaskRecords } = await import("../src/core/agentRuntime/longTaskRecords.ts");

const attempt = (id, status, extra = {}) => ({ id, startedAt: 2000, signature: "SAME-SIG", status, estimatedCost: 0.5, ...extra });
const task = (id, status, attempts = [], extra = {}) => ({
  id, goal: `SECRET-GOAL-${id}`, kind: "comfy", data: { prompt: "SECRET-DATA" }, dependsOn: id === "t2" ? ["t1"] : [],
  inputs: ["node-9"], agent: "production", skills: [], nodeId: `run-1_${id}`, status, attempts,
  outputAssetIds: status === "succeeded" ? ["asset-1"] : [], quality: [],
  error: status === "failed" ? "SECRET-ERROR-TEXT" : undefined, ...extra,
});
const run = (over = {}) => ({
  schemaVersion: 1, id: "run-1", boardId: "board-1", goal: "广告分镜", mode: "confirm", status: "running",
  revision: 2, createdAt: 1000, updatedAt: 5000, summary: "SECRET-SUMMARY", assumptions: [], questions: [], tasks: [],
  limits: { maxCalls: 100, maxCost: 10, maxRetries: 3, maxParallel: 2, perModelParallel: 1, timeoutMs: 60000, allowUnknownCost: false },
  events: [], applied: true,
  directorBinding: { projectId: "proj-7", nodeId: "director-1", shots: [] },
  ...over,
});
const pj = { kind: "comfy", host: "SECRET-HOST", id: "comfy-job-9", acceptedAt: 3000 };

console.log("[真实字段与粒度]");
const full = agentLongTaskRecords(run({ tasks: [
  task("t1", "succeeded", [attempt("a1", "done", { finishedAt: 2600, assetIds: ["asset-1"], actualCost: 0.12, providerJob: pj, modelResponseText: "SECRET-RAW", textOutput: "SECRET-CANDIDATE", request: { system: "SECRET-SYSTEM", user: "SECRET-USER" }, error: undefined })]),
  task("t2", "failed", [attempt("a2", "failed", { finishedAt: 2800, error: "SECRET-ERR", providerJob: pj })]),
] }));
ok("每任务每已提交 attempt 一条记录", full.length === 2 && full.every(r => r.record_kind === "attempt"));
const r1 = full[0];
ok("字段按真实账本映射", r1.project_id === "proj-7" && r1.run_id === "run-1" && r1.task_id === "t1" && r1.step_id === "t1"
  && r1.thread_id === "run-1" && r1.thread_source === "momo-run" && r1.node_ids[0] === "run-1_t1" && r1.dependency_ids.length === 0);
ok("checkpoint_ref 指向原持久 run@revision", r1.checkpoint_ref === "agent-runtime.json#run-1@2");
ok("tool_call_id＝attempt.id 且标 source", r1.tool_call_id === "a1" && r1.tool_call_source === "momo-attempt");
ok("Comfy providerJob.id 原值透出", r1.provider_task_id === "comfy-job-9" && r1.provider_kind === "comfy");
ok("cost_observed 只认 actualCost", r1.cost_observed === 0.12 && !("estimatedCost" in r1));
ok("output_asset_ids 原账本", r1.output_asset_ids.length === 1 && r1.output_asset_ids[0] === "asset-1");
ok("updated_at 用 attempt 落定时间", r1.updated_at === 2600);
ok("missing_fields 不含已具备字段", !r1.missing_fields.includes("project_id") && !r1.missing_fields.includes("provider_task_id") && !r1.missing_fields.includes("cost_observed"));
const r2 = full[1];
ok("failed attempt：状态与派生 error_code，无错误原文", r2.status === "failed" && r2.error_code === "attempt_failed" && r2.dependency_ids[0] === "t1");

console.log("[legacy 缺失 / 不虚构]");
const legacy = agentLongTaskRecords(run({ directorBinding: undefined, tasks: [task("t1", "succeeded", [attempt("a1", "done", { finishedAt: 2600 })])] }))[0];
ok("旧数据缺字段 → null 并列 missing_fields", legacy.project_id === null && legacy.missing_fields.includes("project_id")
  && legacy.idempotency_key === null && legacy.missing_fields.includes("idempotency_key")
  && legacy.input_asset_ids === null && legacy.missing_fields.includes("input_asset_ids"));
ok("无 provider 凭证（Codex 等）→ null 不猜", legacy.provider_task_id === null && legacy.provider_kind === null && legacy.missing_fields.includes("provider_task_id"));
ok("费用未知 → null（estimatedCost 不冒充）", legacy.cost_observed === null && legacy.missing_fields.includes("cost_observed"));
const three = agentLongTaskRecords(run({ tasks: [task("t1", "succeeded", [attempt("a1", "done", { finishedAt: 1 }), attempt("a2", "done", { finishedAt: 2 }), attempt("a3", "done", { finishedAt: 3 })])] }));
ok("retry_count 恒 null，attempts.length-1 不冒充", three.every(r => r.retry_count === null && r.missing_fields.includes("retry_count")) && three.length === 3);
ok("同签名旧 attempt 不猜幂等键", three.every(r => r.idempotency_key === null) && new Set(three.map(r => r.tool_call_id)).size === 3);

console.log("[unknown / blocked / 状态语义]");
const unknownRec = agentLongTaskRecords(run({ tasks: [task("t1", "running", [attempt("a1", "unknown", { providerJob: pj })])] }))[0];
ok("Comfy unknown 不冒充成功", unknownRec.status === "unknown" && unknownRec.provider_task_id === "comfy-job-9" && unknownRec.cost_observed === null);
const blocked = agentLongTaskRecords(run({ tasks: [task("t1", "pending", [attempt("a9", "blocked")])] }));
ok("blocked 未提交不伪造 tool call（占位记录）", blocked.length === 1 && blocked[0].record_kind === "task" && blocked[0].tool_call_id === null
  && blocked[0].tool_call_source === null && blocked[0].missing_fields.includes("tool_call_id") && blocked[0].status === "pending");
const empty = agentLongTaskRecords(run({ tasks: [task("t1", "needs_review", [])] }))[0];
ok("无 attempt 任务仍有占位记录且状态如实", empty.record_kind === "task" && empty.status === "needs_review" && empty.updated_at === 5000 && empty.error_code === null);
const failedTask = agentLongTaskRecords(run({ tasks: [task("t1", "failed", [])] }))[0];
ok("占位记录 failed → 派生 task_failed", failedTask.error_code === "task_failed");

console.log("[不可变 / 边界 / 隐私]");
const deepFreeze = (v) => { if (v && typeof v === "object") { Object.freeze(v); for (const k of Object.values(v)) deepFreeze(k); } return v; };
const imm = run({ tasks: [task("t1", "succeeded", [attempt("a1", "done", { assetIds: ["asset-1"] })], { outputAssetIds: ["asset-1"] })] });
const frozen = deepFreeze(structuredClone(imm));
const before = JSON.stringify(frozen);
const out = agentLongTaskRecords(frozen);
ok("不修改传入对象", before === JSON.stringify(frozen));
ok("输出数组与输入不共享可写引用", out[0].dependency_ids !== imm.tasks[0].dependsOn && out[0].output_asset_ids !== imm.tasks[0].outputAssetIds && out[0].node_ids !== imm.tasks[0].inputs);
ok("输出可安全追加修改（独立数组）", (() => { out[0].output_asset_ids.push("x"); return !imm.tasks[0].outputAssetIds.includes("x"); })());
ok("32 任务 / 512 调用内放行", agentLongTaskRecords(run({ tasks: Array.from({ length: 32 }, (_, i) => task(`t${i}`, "running", [attempt(`a${i}`, "submitted")])) })).length === 32
  && agentLongTaskRecords(run({ tasks: Array.from({ length: 2 }, (_, i) => task(`t${i}`, "running", Array.from({ length: 256 }, (_, j) => attempt(`a${i}_${j}`, "submitted")))) })).length === 512);
const throws = (fn, kw) => { try { fn(); return false; } catch (e) { return String(e.message).includes(kw); } };
ok("33 任务拒绝", throws(() => agentLongTaskRecords(run({ tasks: Array.from({ length: 33 }, (_, i) => task(`t${i}`, "pending")) })), "有界校验"));
ok("513 调用拒绝", throws(() => agentLongTaskRecords(run({ tasks: [task("t1", "running", Array.from({ length: 513 }, (_, j) => attempt(`a${j}`, "submitted")))] })), "有界校验"));
ok("隐私：错误原文/raw/request/正文/host 不出投影", !JSON.stringify(full).includes("SECRET"));

const history=agentLongTaskRecords(run({tasks:[task("history","succeeded",[attempt("old","done",{assetIds:["old-asset"]}),attempt("new","done",{assetIds:["new-asset"]})])]}));
ok("历史attempt不能借用任务当前资产",history[0].output_asset_ids.join() === "old-asset"&&history[1].output_asset_ids.join() === "new-asset");
ok("没有原输出凭证时不猜当前资产",agentLongTaskRecords(run({tasks:[task("x","needs_review",[attempt("x1","unknown")])]}))[0].missing_fields.includes("output_asset_ids"));
console.log(failed === 0 ? "\n全部通过 ✔" : `\n${failed} 项失败 ✘`);
process.exit(failed === 0 ? 0 : 1);
