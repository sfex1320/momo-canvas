import { Command } from "@langchain/langgraph";
import { createDeepAgent, registerHarnessProfile } from "deepagents/browser";
import { createControlledMomoToolPort } from "./canvasPort.mjs";
import { DeterministicToolModel, DETERMINISTIC_MODEL_SPEC } from "./deterministicModel.mjs";
import { IndexedDBCheckpointSaver } from "./indexedDbSaver.mjs";

const HIDDEN_TOOLS = [
  "ls", "read_file", "write_file", "edit_file", "delete", "glob", "grep", "execute", "task", "write_todos",
];

// 只关闭本 spike 的通用子 Agent，并隐藏所有内置文件/命令工具。
registerHarnessProfile(DETERMINISTIC_MODEL_SPEC, {
  generalPurposeSubagent: { enabled: false },
  excludedTools: HIDDEN_TOOLS,
});

export function createSpikeAgent({ checkpointer, port, observation }) {
  const model = new DeterministicToolModel(observation);
  return createDeepAgent({
    model,
    tools: [port.inspectCanvas],
    systemPrompt: "本验证只允许 inspectCanvas；禁止文件、命令、网络和子 Agent。",
    checkpointer,
    interruptOn: { inspectCanvas: { allowedDecisions: ["approve", "reject"] } },
  });
}

function eventSummary(chunk) {
  const [mode, data] = Array.isArray(chunk) && chunk.length === 2 && typeof chunk[0] === "string"
    ? chunk
    : ["values", chunk];
  const keys = data && typeof data === "object" ? Object.keys(data).slice(0, 12) : [];
  return { mode, keys, hasInterrupt: Boolean(data?.__interrupt__) };
}

function interruptFromChunk(chunk) {
  const data = Array.isArray(chunk) && chunk.length === 2 ? chunk[1] : chunk;
  if (data?.__interrupt__?.[0]) return data.__interrupt__[0];
  if (data && typeof data === "object") {
    for (const value of Object.values(data)) {
      if (value && typeof value === "object" && value.__interrupt__?.[0]) return value.__interrupt__[0];
    }
  }
  return undefined;
}

function interruptFromState(state) {
  return state?.tasks?.flatMap((task) => task.interrupts ?? [])[0];
}

async function streamPhase(agent, input, config, phase, events) {
  const stream = await agent.stream(input, { ...config, streamMode: ["updates", "messages"] });
  let interrupt;
  for await (const chunk of stream) {
    events.push({ phase, ...eventSummary(chunk) });
    interrupt ??= interruptFromChunk(chunk);
  }
  return interrupt;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/**
 * 在同一 IndexedDB 数据库上关闭并重建 saver/agent，验证恢复不会重放工具。
 * indexedDB 由调用方注入，因此浏览器入口不依赖 Node 或 fake-indexeddb。
 */
export async function runCheckpointInterruptSpike({ indexedDB, dbName, threadId }) {
  const observation = { boundToolNames: [], bindCount: 0, modelCalls: 0 };
  const port = createControlledMomoToolPort();
  const config = { configurable: { thread_id: threadId } };
  const events = [];
  let saver = new IndexedDBCheckpointSaver({ indexedDB, dbName });
  let agent = createSpikeAgent({ checkpointer: saver, port, observation });

  const firstInterrupt = await streamPhase(
    agent,
    { messages: [{ role: "user", content: "只读检查固定画布" }] },
    config,
    "initial",
    events,
  );
  const interruptedState = await agent.getState(config);
  const interrupt = firstInterrupt ?? interruptFromState(interruptedState);
  assert(interrupt, "初次运行没有出现 inspectCanvas interrupt");
  assert(port.calls.length === 0, "interrupt 前工具不应执行");
  const interruptedCheckpointId = interruptedState.config.configurable.checkpoint_id;
  assert(interruptedCheckpointId, "interrupt 后没有持久 checkpoint id");

  // 模拟新实例：关闭旧连接，使用同一数据库和同一受控工具端口重建 agent。
  await saver.close();
  saver = new IndexedDBCheckpointSaver({ indexedDB, dbName });
  agent = createSpikeAgent({ checkpointer: saver, port, observation });
  const restoredState = await agent.getState(config);
  const restoredInterrupt = interruptFromState(restoredState);
  assert(restoredState.config.configurable.checkpoint_id === interruptedCheckpointId,
    "新实例没有恢复同一 checkpoint");
  assert(restoredInterrupt, "新实例没有恢复待处理 interrupt");
  assert(port.calls.length === 0, "仅恢复状态不应执行工具");

  await streamPhase(
    agent,
    new Command({ resume: { decisions: [{ type: "approve" }] } }),
    config,
    "resume-new-instance",
    events,
  );
  const finalState = await agent.getState(config);
  const finalMessages = finalState.values?.messages ?? [];
  const toolMessages = finalMessages.filter((message) => message.getType?.() === "tool");
  assert(port.calls.length === 1, `恢复后 inspectCanvas 应恰好执行一次，实际 ${port.calls.length} 次`);
  assert(toolMessages.length === 1, `恢复后应恰好有一条工具结果，实际 ${toolMessages.length} 条`);
  assert(finalState.next.length === 0, "批准后图不应仍有待执行节点");
  assert(observation.boundToolNames.length === 1 && observation.boundToolNames[0] === "inspectCanvas",
    `模型可见工具越界：${observation.boundToolNames.join(",")}`);
  assert(observation.modelCalls === 2, `确定性模型应只在初次和工具结果后各调用一次，实际 ${observation.modelCalls}`);
  assert(events.some((event) => event.mode === "updates"), "缺少 updates streaming 事件");
  assert(events.some((event) => event.mode === "messages"), "缺少 messages streaming 事件");

  let checkpointCount = 0;
  for await (const _tuple of saver.list(config)) checkpointCount += 1;
  const result = {
    status: "PASS",
    nonRealGeneration: true,
    network: "not-used",
    threadId,
    checkpoint: {
      backend: "IndexedDBCheckpointSaver (LangGraph BaseCheckpointSaver + JsonPlusSerializer)",
      memorySaverUsed: false,
      restoredCheckpointId: restoredState.config.configurable.checkpoint_id,
      checkpointCount,
    },
    interrupt: {
      actionNames: interrupt.value?.actionRequests?.map((action) => action.name) ?? [],
      restoredBeforeResume: true,
      resumedWith: "approve",
    },
    streaming: {
      eventCount: events.length,
      modes: [...new Set(events.map((event) => event.mode))],
      events,
    },
    tools: {
      visibleToModel: observation.boundToolNames,
      calls: port.calls,
      callCountAfterRecovery: port.calls.length,
      toolResultMessages: toolMessages.length,
      snapshot: JSON.parse(toolMessages[0].content),
    },
    deterministicModel: {
      modelCalls: observation.modelCalls,
      note: "仅按 ToolMessage 是否存在返回固定动作/文本；未调用真实 LLM 或生图。",
    },
  };
  await saver.close();
  return result;
}
