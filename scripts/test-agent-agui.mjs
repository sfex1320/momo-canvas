#!/usr/bin/env node
/**
 * AG-UI 薄适配定向检查（0 模型、无网络、无 AppData）：
 * ① 源码检查 src/core/agentRuntime/aguiAdapter.ts 的纯度（无 store/网络/文件/订阅/非类型 import）
 *    与事件映射白名单（不出现 TEXT_MESSAGE、TOOL_CALL_ARGS、STATE_DELTA 等无证据事件）；
 * ② 功能断言：终态语义、冷恢复不伪造 success、attempt unknown、重复快照、跨 run/revision
 *    拒绝、输入不可变、隐私（敏感字段不出协议）、最大边界。
 * 官方 schema 验证在 spikes/agui-protocol/schema-check.mjs（独立安装 @ag-ui/core）。
 * 运行：node scripts/test-agent-agui.mjs
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const adapterPath = join(root, "src", "core", "agentRuntime", "aguiAdapter.ts");
const source = readFileSync(adapterPath, "utf8");
let failed = 0;
const ok = (name, cond, detail = "") => {
  if (cond) console.log(`  PASS ${name}`);
  else { failed += 1; console.log(`  FAIL ${name}${detail ? `：${detail}` : ""}`); }
};

console.log("[1] 源码纯度与映射白名单");
ok("无运行期 import（仅 import type）", !/^\s*import\s+(?!type\b)/m.test(source) && !source.includes("require("));
for (const bad of ["fetch(", "saveJSON", "loadJSON", "useAgentRuns", "changeAgentRun", "setInterval", "setTimeout", "localStorage", "XMLHttpRequest", "document.", "window.", "addEventListener", "node:fs", "node:path"]) {
  ok(`不包含 ${bad}`, !source.includes(bad));
}
const emitted = [...new Set([...source.matchAll(/type:\s*"([A-Z][A-Z_]+)"/g)].map(m => m[1]))];
const allowed = ["RUN_STARTED", "RUN_FINISHED", "RUN_ERROR", "STEP_STARTED", "STEP_FINISHED", "STATE_SNAPSHOT", "TOOL_CALL_START", "TOOL_CALL_END", "TOOL_CALL_RESULT"];
ok("事件类型全部在白名单内", emitted.every(t => allowed.includes(t)), `实际: ${emitted.join(",")}`);
for (const required of allowed) ok(`映射包含 ${required}`, emitted.includes(required));
for (const forbidden of ["TEXT_MESSAGE", "TOOL_CALL_ARGS", "TOOL_CALL_BODY", "STATE_DELTA", "STATE_APPEND", "MESSAGES_SNAPSHOT", "RAW", "SYNC_ANNOUNCE"]) {
  ok(`不伪造 ${forbidden}`, !source.includes(`"${forbidden}`) && !new RegExp(`"\\w*${forbidden}\\w*"`).test(source));
}
for (const exported of ["agentRunToAguiSnapshot", "agentRunToAguiEvents", "aguiThreadIdOf", "aguiRunIdOf"]) {
  ok(`导出 ${exported}`, new RegExp(`export (const|function) ${exported}\\b`).test(source));
}

console.log("[2] 功能断言（0 模型）");
const adapter = await import("../src/core/agentRuntime/aguiAdapter.ts");
const { agentRunToAguiSnapshot, agentRunToAguiEvents } = adapter;

const attempt = (id, status, extra = {}) => ({
  id, startedAt: 2000, signature: `sig-${id}`, status, estimatedCost: 0, ...extra,
});
const task = (id, status, attempts = []) => ({
  id, goal: `SECRET-GOAL-${id}`, kind: "imageGen", data: { prompt: "SECRET-DATA-PROMPT" },
  dependsOn: [], inputs: [], agent: "production", skills: [], nodeId: `run-1_${id}`,
  status, attempts, outputAssetIds: [], quality: [],
  ...(status === "succeeded" ? { outputAssetIds: ["asset-1"] } : {}),
});
const run = (over = {}) => ({
  schemaVersion: 1, id: "run-1", boardId: "board-1", goal: "做新能源汽车广告分镜", mode: "confirm",
  status: "planning", revision: 1, createdAt: 1000, updatedAt: 1000, summary: "SECRET-SUMMARY",
  assumptions: ["SECRET-ASSUME"], questions: [], tasks: [],
  limits: { maxCalls: 10, maxCost: 1, maxRetries: 2, maxParallel: 2, perModelParallel: 1, timeoutMs: 5120, allowUnknownCost: false },
  events: [{ id: "e1", at: 1000, type: "planner", message: "SECRET-EVENT" }],
  applied: false, error: undefined,
  contextSignatures: { "node-x": "SECRET-CTX" },
  authorization: { revision: 1, confirmedAt: 1500, signatures: { "run-1_t1": "SECRET-SIG" } },
  ...over,
});
// 敏感字段统一投毒：任何 SECRET 出现在输出里即隐私泄漏。
const poison = (a) => ({ ...a, model: "SECRET-MODEL", error: a.error, modelResponseText: "SECRET-RAW", textOutput: "SECRET-CANDIDATE", request: { system: "SECRET-SYSTEM", user: "SECRET-USER" }, providerJob: { kind: "comfy", host: "SECRET-HOST", id: "SECRET-PROVIDER-ID", acceptedAt: 1 } });

const walk = (states) => {
  const all = [agentRunToAguiSnapshot(states[0])];
  for (let i = 1; i < states.length; i++) all.push(...agentRunToAguiEvents(states[i - 1], states[i]));
  return all;
};
const types = (evts) => evts.map(e => e.type).join(",");

// success 全程
const success = walk([
  run(),
  run({ status: "ready", updatedAt: 1100, tasks: [task("t1", "pending")] }),
  run({ status: "running", updatedAt: 1200, tasks: [task("t1", "running")] }),
  run({ status: "running", updatedAt: 1300, tasks: [task("t1", "running", [poison(attempt("a1", "submitted"))])] }),
  run({ status: "running", updatedAt: 1400, tasks: [task("t1", "running", [poison(attempt("a1", "done", { finishedAt: 1350, assetIds: ["asset-1"] }))])] }),
  run({ status: "running", updatedAt: 1500, tasks: [task("t1", "succeeded", [poison(attempt("a1", "done", { finishedAt: 1350, assetIds: ["asset-1"] }))])] }),
  run({ status: "succeeded", updatedAt: 1600, tasks: [task("t1", "succeeded", [poison(attempt("a1", "done", { finishedAt: 1350, assetIds: ["asset-1"] }))])] }),
]);
const successEvt = success.filter(e => e.type !== "STATE_SNAPSHOT");
ok("success 事件序列", types(successEvt) === "RUN_STARTED,STEP_STARTED,TOOL_CALL_START,TOOL_CALL_END,TOOL_CALL_RESULT,STEP_FINISHED,RUN_FINISHED", types(successEvt));
ok("success 终态 outcome", successEvt.at(-1).outcome?.type === "success");
ok("threadId＝run.id（Momo 线程稳定 ID）", successEvt[0].threadId === "run-1" && successEvt[0].runId === "run-1@1");
ok("RUN_STARTED 带协议版本", successEvt[0].protocolVersion === "1.0");
ok("toolCallId＝真实 attempt.id", successEvt.some(e => e.type === "TOOL_CALL_START" && e.toolCallId === "a1" && e.toolCallName === "imageGen"));
const result = successEvt.find(e => e.type === "TOOL_CALL_RESULT");
ok("RESULT 载荷只含可观察结论", result.content === JSON.stringify({ status: "done", taskId: "t1", attemptId: "a1", assetIds: ["asset-1"], textCandidate: true }), result.content);

// failed / canceled / needs_review / paused
const failedEvt = agentRunToAguiEvents(run({ status: "running" }), run({ status: "failed", error: "模型请求超时", updatedAt: 2000 }));
ok("failed 只发 RUN_ERROR", types(failedEvt) === "RUN_ERROR" && failedEvt[0].message === "运行失败，详情保留在原任务");
ok("failed 无错误详情时兜底文案", agentRunToAguiEvents(run({ status: "running" }), run({ status: "failed" }))[0].message === "运行失败，详情保留在原任务");
const canceled = agentRunToAguiEvents(run({ status: "running" }), run({ status: "canceled", updatedAt: 2100 }));
ok("canceled → outcome cancelled", types(canceled) === "RUN_FINISHED" && canceled[0].outcome.type === "cancelled");
const review = agentRunToAguiEvents(run({ status: "running" }), run({ status: "needs_review", updatedAt: 2200 }));
ok("needs_review → interrupt 不伪造成功", types(review) === "RUN_FINISHED" && review[0].outcome.type === "interrupt" && review[0].outcome.interrupts[0].reason === "momo:yield:needs_review");

// paused：让出→恢复（同 revision 复用 runId 为已知边界）→ 幂等
const toPaused = agentRunToAguiEvents(run({ status: "running" }), run({ status: "paused", updatedAt: 2300 }));
ok("paused → interrupt", toPaused[0].outcome.type === "interrupt");
const resumed = agentRunToAguiEvents(run({ status: "paused", updatedAt: 2300 }), run({ status: "running", updatedAt: 2400 }));
ok("paused → running 恢复重发 RUN_STARTED", types(resumed) === "RUN_STARTED" && resumed[0].runId === "run-1@1");
ok("running → running 无重复 RUN_STARTED", agentRunToAguiEvents(run({ status: "running" }), run({ status: "running", updatedAt: 2500 })).length === 0);

// 冷恢复：previous 为空只允许快照，不回放生命周期，绝不伪造 success
const coldEvents = agentRunToAguiEvents(undefined, run({ status: "paused", updatedAt: 3000 }));
ok("冷恢复增量恒为空", Array.isArray(coldEvents) && coldEvents.length === 0);
const coldSnap = agentRunToAguiSnapshot(run({ status: "paused", updatedAt: 3000 }));
ok("冷恢复快照如实 paused", coldSnap.snapshot.status === "paused" && !JSON.stringify(coldSnap).includes("success"));

// attempt unknown：不能当完成
const unknownStates = [
  run({ status: "running", updatedAt: 3100, tasks: [task("t1", "running")] }),
  run({ status: "running", updatedAt: 3200, tasks: [task("t1", "running", [attempt("a1", "submitted")])] }),
  run({ status: "running", updatedAt: 3300, tasks: [task("t1", "running", [attempt("a1", "unknown")])] }),
  run({ status: "running", updatedAt: 3400, tasks: [task("t1", "running", [attempt("a1", "done", { finishedAt: 3350, assetIds: ["asset-9"] })])] }),
];
ok("unknown 不产生 END/RESULT", agentRunToAguiEvents(unknownStates[1], unknownStates[2]).length === 0);
const resolved = agentRunToAguiEvents(unknownStates[2], unknownStates[3]);
ok("unknown→done 后补 END+RESULT", types(resolved) === "TOOL_CALL_END,TOOL_CALL_RESULT");
ok("blocked 尝试不算 tool call", agentRunToAguiEvents(
  run({ status: "running", tasks: [task("t1", "running")] }),
  run({ status: "running", tasks: [task("t1", "running", [attempt("a9", "blocked")])] }),
).length === 0);

// 重复快照 / 终态不重复发
const terminal = run({ status: "succeeded", updatedAt: 1600, tasks: [task("t1", "succeeded")] });
ok("终态对终态不重复发", agentRunToAguiEvents(terminal, { ...terminal, updatedAt: 5000 }).length === 0);
ok("快照确定性（两次调用同值）", JSON.stringify(agentRunToAguiSnapshot(terminal)) === JSON.stringify(agentRunToAguiSnapshot(terminal)));

// 跨 run / 画布 / revision 倒退拒绝
const otherRun = (over = {}) => run({ id: "run-2", ...over });
const throws = (fn, keyword) => { try { fn(); return false; } catch (e) { return String(e.message).includes(keyword); } };
ok("跨 run 拒绝", throws(() => agentRunToAguiEvents(run({ status: "running" }), otherRun({ status: "running" })), "同一自主任务"));
ok("跨画布拒绝", throws(() => agentRunToAguiEvents(run({ status: "running" }), run({ boardId: "board-2", status: "running" })), "画布"));
ok("revision 倒退拒绝", throws(() => agentRunToAguiEvents(run({ status: "running", revision: 2 }), run({ status: "running", revision: 1 })), "revision"));

// 输入不可变
const deepFreeze = (v) => { if (v && typeof v === "object") { Object.freeze(v); for (const k of Object.values(v)) deepFreeze(k); } return v; };
const before = JSON.stringify(success.at(-1));
deepFreeze(structuredClone(success)); // 快照/事件输出只读校验
const immA = run({ status: "running", updatedAt: 1200, tasks: [task("t1", "running", [attempt("a1", "done", { finishedAt: 1350 })])] });
const immB = run({ status: "succeeded", updatedAt: 1600, tasks: [task("t1", "succeeded", [attempt("a1", "done", { finishedAt: 1350 })])] });
const immFrozenA = deepFreeze(structuredClone(immA)), immFrozenB = deepFreeze(structuredClone(immB));
const immBefore = JSON.stringify(immFrozenA) + JSON.stringify(immFrozenB);
agentRunToAguiEvents(immFrozenA, immFrozenB);
agentRunToAguiSnapshot(immFrozenB);
ok("不修改传入对象", immBefore === JSON.stringify(immFrozenA) + JSON.stringify(immFrozenB));
ok("输出对象与输入无引用共享", (() => {
  const out = [...agentRunToAguiEvents(immA, immB), agentRunToAguiSnapshot(immB)];
  return !out.some(e => e.snapshot?.tasks?.[0] === immB.tasks[0] || e.snapshot?.tasks?.[0]?.outputAssetIds === immB.tasks[0].outputAssetIds);
})());
ok("先前快照未被改动", JSON.stringify(success.at(-1)) === before);

// 隐私：所有输出不得携带投毒字段
const allOutput = JSON.stringify([...success, coldSnap, ...failedEvt, ...canceled, ...review, ...toPaused, ...resumed, ...resolved]);
ok("敏感字段/原始模型响应/keys 不出协议", !allOutput.includes("SECRET"), allOutput.match(/SECRET[\w-]*/)?.[0] ?? "");

// 最大边界：32 任务 × 16 尝试一次差分 + 500 条 UI 事件
const bigTasks = Array.from({ length: 32 }, (_, i) => task(`t${i}`, "running", Array.from({ length: 16 }, (_, j) => attempt(`a${i}_${j}`, "submitted"))));
const bigEvents = Array.from({ length: 500 }, (_, i) => ({ id: `e${i}`, at: 1, type: "planner", message: "SECRET-EVENT" }));
const bigRun = run({ status: "running", updatedAt: 9000, tasks: bigTasks, events: bigEvents });
const bigDiff = agentRunToAguiEvents(run({ status: "ready", updatedAt: 8000, tasks: [] }), bigRun);
ok("边界差分 1 条 RUN_STARTED + 512 条 TOOL_CALL_START", bigDiff.length === 513 && bigDiff[0].type === "RUN_STARTED" && bigDiff.slice(1).every(e => e.type === "TOOL_CALL_START"));
const bigSnap = agentRunToAguiSnapshot(bigRun);
ok("边界快照计数正确", bigSnap.snapshot.counts.tasks === 32 && bigSnap.snapshot.counts.attempts === 512);
ok("边界输出不带事件正文", !JSON.stringify(bigSnap).includes("SECRET-EVENT"));

ok("跨revision新段必须从快照开始", throws(() => agentRunToAguiEvents(run(), run({revision:2})), "revision"));
ok("超大任务集合拒绝而非无限展开", throws(() => agentRunToAguiSnapshot(run({tasks:Array.from({length:33},(_,i)=>task(`t${i}`,"pending"))})), "边界"));
const privateRun=run({goal:"SECRET-KEY-PASTED",error:"SECRET-URL",tasks:[task("p","failed",[attempt("p1","failed",{error:"SECRET-PROVIDER"})])]});privateRun.tasks[0].error="SECRET-TASK";
ok("用户目标及各层错误不外泄", !JSON.stringify([agentRunToAguiSnapshot(privateRun),...agentRunToAguiEvents(run(),privateRun)]).includes("SECRET"));
console.log(failed === 0 ? "\n全部通过 ✔" : `\n${failed} 项失败 ✘`);
process.exit(failed === 0 ? 0 : 1);
