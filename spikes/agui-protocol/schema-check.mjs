#!/usr/bin/env node
/**
 * 官方 schema 验证：用本 spike 独立安装的 @ag-ui/core（1.0.3，MIT）EventSchema，
 * 逐事件校验 src/core/agentRuntime/aguiAdapter.ts 实际产生的全部事件与快照。
 * 生产适配器不依赖本目录；本脚本是把「严格字面类型」钉死在官方协议上的唯一关卡。
 * 运行（在 spikes/agui-protocol 内）：node schema-check.mjs
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { EventSchema } from "@ag-ui/core/schemas";
import { EventType, PROTOCOL_VERSION } from "@ag-ui/core";
import { agentRunToAguiSnapshot, agentRunToAguiEvents, MOMO_AGUI_PROTOCOL_VERSION } from "../../src/core/agentRuntime/aguiAdapter.ts";

const here = dirname(fileURLToPath(import.meta.url));
mkdirSync(join(here, "logs"), { recursive: true });
const log = [];
let failed = 0;
const ok = (name, cond, detail = "") => {
  log.push(`${cond ? "PASS" : "FAIL"} ${name}${detail ? `：${detail}` : ""}`);
  if (cond) console.log(`  PASS ${name}`);
  else { failed += 1; console.log(`  FAIL ${name}${detail ? `：${detail}` : ""}`); }
};

// —— 与 scripts/test-agent-agui.mjs 同源的最小 fixture（0 模型，仅持久字段） ——
const attempt = (id, status, extra = {}) => ({ id, startedAt: 2000, signature: `sig-${id}`, status, estimatedCost: 0, ...extra });
const task = (id, status, attempts = []) => ({
  id, goal: `目标-${id}`, kind: "imageGen", data: {}, dependsOn: [], inputs: [], agent: "production", skills: [],
  nodeId: `run-1_${id}`, status, attempts, outputAssetIds: status === "succeeded" ? ["asset-1"] : [], quality: [],
});
const run = (over = {}) => ({
  schemaVersion: 1, id: "run-1", boardId: "board-1", goal: "做新能源汽车广告分镜", mode: "confirm", status: "planning",
  revision: 1, createdAt: 1000, updatedAt: 1000, summary: "", assumptions: [], questions: [], tasks: [],
  limits: { maxCalls: 10, maxCost: 1, maxRetries: 2, maxParallel: 2, perModelParallel: 1, timeoutMs: 60000, allowUnknownCost: false },
  events: [], applied: false, ...over,
});

const scenarios = {};
const walk = (name, states) => {
  const events = [agentRunToAguiSnapshot(states[0])];
  for (let i = 1; i < states.length; i++) events.push(...(states[i-1].revision===states[i].revision?agentRunToAguiEvents(states[i - 1], states[i]):[agentRunToAguiSnapshot(states[i])]));
  scenarios[name] = events;
};
walk("success", [
  run(),
  run({ status: "ready", updatedAt: 1100, tasks: [task("t1", "pending")] }),
  run({ status: "running", updatedAt: 1200, tasks: [task("t1", "running")] }),
  run({ status: "running", updatedAt: 1300, tasks: [task("t1", "running", [attempt("a1", "submitted")])] }),
  run({ status: "running", updatedAt: 1400, tasks: [task("t1", "running", [attempt("a1", "done", { finishedAt: 1350, assetIds: ["asset-1"], textOutput: "正文" })])] }),
  run({ status: "running", updatedAt: 1500, tasks: [task("t1", "succeeded", [attempt("a1", "done", { finishedAt: 1350, assetIds: ["asset-1"] })])] }),
  run({ status: "succeeded", updatedAt: 1600, tasks: [task("t1", "succeeded", [attempt("a1", "done", { finishedAt: 1350, assetIds: ["asset-1"] })])] }),
]);
walk("failed", [run(), run({ status: "running", updatedAt: 1200 }), run({ status: "failed", error: "模型请求超时", updatedAt: 2000 })]);
walk("canceled", [run(), run({ status: "running", updatedAt: 1200 }), run({ status: "canceled", updatedAt: 2100 })]);
walk("needs_review", [run(), run({ status: "running", updatedAt: 1200 }), run({ status: "needs_review", updatedAt: 2200 })]);
walk("paused-resume", [
  run(), run({ status: "running", updatedAt: 1200 }),
  run({ status: "paused", updatedAt: 2300 }), run({ status: "running", updatedAt: 2400 }), run({ status: "running", updatedAt: 2500 }),
]);
walk("cold-restore-paused", [run(), run({ status: "running", updatedAt: 1200 }), run({ status: "paused", updatedAt: 3000 })]);
walk("attempt-unknown", [
  run(), run({ status: "running", updatedAt: 1200, tasks: [task("t1", "running")] }),
  run({ status: "running", updatedAt: 3200, tasks: [task("t1", "running", [attempt("a1", "submitted")])] }),
  run({ status: "running", updatedAt: 3300, tasks: [task("t1", "running", [attempt("a1", "unknown")])] }),
  run({ status: "running", updatedAt: 3400, tasks: [task("t1", "running", [attempt("a1", "failed", { finishedAt: 3350, error: "远端无产出" })])] }),
]);
walk("rework-revision", [
  run(), run({ status: "running", updatedAt: 1200, tasks: [task("t1", "succeeded", [attempt("a1", "done", { finishedAt: 1350 })])] }),
  run({ status: "paused", updatedAt: 2300, revision: 2, tasks: [task("t1", "pending", [attempt("a1", "done", { finishedAt: 1350 })])] }),
  run({ status: "running", updatedAt: 2400, revision: 2, tasks: [task("t1", "running", [attempt("a1", "done", { finishedAt: 1350 })])] }),
  run({ status: "running", updatedAt: 2500, revision: 2, tasks: [task("t1", "running", [attempt("a1", "done", { finishedAt: 1350 }), attempt("a2", "submitted")])] }),
]);

console.log("[官方 schema 验证]");
let total = 0;
const perScenario = {};
for (const [name, events] of Object.entries(scenarios)) {
  perScenario[name] = { events: events.length, types: {} };
  let allPass = true;
  for (const e of events) {
    total += 1;
    perScenario[name].types[e.type] = (perScenario[name].types[e.type] ?? 0) + 1;
    const parsed = EventSchema.safeParse(e);
    if (!parsed.success) { allPass = false; log.push(`  invalid ${name} ${e.type}: ${JSON.stringify(parsed.error.issues)}`); }
  }
  ok(`场景 ${name} 全部 ${events.length} 条事件通过官方 EventSchema`, allPass);
}
ok("协议版本与官方 PROTOCOL_VERSION 一致", MOMO_AGUI_PROTOCOL_VERSION === PROTOCOL_VERSION, `${MOMO_AGUI_PROTOCOL_VERSION} vs ${PROTOCOL_VERSION}`);
// 反向探针：证明校验器是活的，不是恒真。
const probe = EventSchema.safeParse({ type: EventType.RUN_STARTED, threadId: "t", timestamp: 1 });
ok("反向探针：缺 runId 被官方 schema 拒绝", !probe.success);
// 冷恢复关键语义：previous 为空时只允许快照，绝不回放/伪造生命周期。
const coldPaused = run({ status: "paused", updatedAt: 3000 });
const coldEvents = agentRunToAguiEvents(undefined, coldPaused);
const coldSnap = agentRunToAguiSnapshot(coldPaused);
ok("冷恢复只有快照无生命周期回放", coldEvents.length === 0 && coldSnap.type === "STATE_SNAPSHOT" && coldSnap.snapshot.status === "paused" && EventSchema.safeParse(coldSnap).success);

writeFileSync(join(here, "result.json"), JSON.stringify({
  pass: failed === 0, failed, validatedEvents: total, officialPackage: { name: "@ag-ui/core", version: "1.0.3", license: "MIT", protocolVersion: PROTOCOL_VERSION },
  adapter: "src/core/agentRuntime/aguiAdapter.ts", scenarios: perScenario, command: "node spikes/agui-protocol/schema-check.mjs",
}, null, 2));
writeFileSync(join(here, "logs", "schema-check.log"), log.join("\n") + "\n");
console.log(failed === 0 ? `\n全部通过 ✔（共验证 ${total} 条事件）` : `\n${failed} 项失败 ✘`);
process.exit(failed === 0 ? 0 : 1);
