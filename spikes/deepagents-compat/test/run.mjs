import { mkdir, readFile, writeFile } from "node:fs/promises";
import { indexedDB } from "fake-indexeddb";

process.env.LANGSMITH_TRACING = "false";
process.env.LANGCHAIN_TRACING_V2 = "false";

const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const resultPath = new URL("../result.json", import.meta.url);
const evidenceDir = new URL("../evidence/", import.meta.url);
await mkdir(evidenceDir, { recursive: true });

const base = {
  task: "V2 独立兼容验证：Deep Agents 浏览器与检查点",
  command: "npm run test",
  timestamp: new Date().toISOString(),
  platform: `${process.platform}/${process.arch}`,
  node: process.version,
  packages: {
    ...packageJson.dependencies,
    ...packageJson.devDependencies,
  },
  install: "npm install --ignore-scripts --no-audit --no-fund --legacy-peer-deps --cache .npm-cache",
  persistenceScope: "同一测试进程内关闭并重建 IndexedDB saver/agent；未宣称真实浏览器磁盘或 Tauri 重启验收。",
  realModelOrImageGeneration: false,
};

const originalFetch = globalThis.fetch;
const networkCalls = [];
globalThis.fetch = async (input) => {
  networkCalls.push(String(input));
  throw new Error("本 spike 禁止网络请求");
};

try {
  const { runCheckpointInterruptSpike } = await import("../src/spike.mjs");
  const unique = `${process.pid}-${Date.now()}`;
  const spikeResult = await runCheckpointInterruptSpike({
    indexedDB,
    dbName: `momo-deepagents-compat-${unique}`,
    threadId: `momo-spike-thread-${unique}`,
  });
  const result = {
    ...base,
    ...spikeResult,
    networkCalls,
    assertions: {
      browserEntryImported: true,
      readonlyInspectOnly: spikeResult.tools.visibleToModel.length === 1
        && spikeResult.tools.visibleToModel[0] === "inspectCanvas",
      interruptBeforeTool: spikeResult.tools.callCountAfterRecovery === 1,
      persistentCheckpointAcrossNewInstances: spikeResult.checkpoint.restoredCheckpointId.length > 0,
      streamingUpdatesAndMessages: spikeResult.streaming.modes.includes("updates")
        && spikeResult.streaming.modes.includes("messages"),
      noToolReplayAfterRecovery: spikeResult.tools.callCountAfterRecovery === 1
        && spikeResult.tools.toolResultMessages === 1,
      noNetwork: networkCalls.length === 0,
    },
  };
  if (networkCalls.length > 0) throw new Error(`发生意外网络请求：${networkCalls.join(", ")}`);
  await writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  await writeFile(new URL("test-log.json", evidenceDir), `${JSON.stringify(result, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({ status: result.status, assertions: result.assertions, tools: result.tools.callCountAfterRecovery, checkpointCount: result.checkpoint.checkpointCount }, null, 2));
} catch (error) {
  const result = {
    ...base,
    status: "FAIL",
    networkCalls,
    error: error instanceof Error ? { name: error.name, message: error.message, stack: error.stack } : String(error),
  };
  await writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  await writeFile(new URL("test-log.json", evidenceDir), `${JSON.stringify(result, null, 2)}\n`, "utf8");
  console.error(error);
  process.exitCode = 1;
} finally {
  globalThis.fetch = originalFetch;
}
