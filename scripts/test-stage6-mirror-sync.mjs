import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("vite/package.json"))("esbuild");
const readConfig = async name => JSON.parse(await readFile(new URL("../config/" + name, import.meta.url), "utf8"));
const defaults = await readConfig("mirrors.default.json");
const { schemaVersion, components } = await readConfig("runtime-components.json");

assert.equal(schemaVersion, 1);
assert.equal(new Set(components.map(row => row.id)).size, components.length);
assert.equal(new Set(components.map(row => row.relativePath)).size, components.length);
assert.deepEqual([...new Set(components.map(row => row.engineId))].sort(),
  ["comfyCore", "gpuUpscale", "mediaTools", "pythonCore"]);
let reserved = 0;
for (const row of components) {
  assert.ok(row.id && row.name && row.description);
  assert.match(row.relativePath, /^(?:[\w-]+\/)+[\w.-]+$/);
  assert.ok(Object.hasOwn(defaults.groups, row.sourceKind));
  assert.equal(new URL(row.officialUrl).protocol, "https:");
  assert.match(row.sha256, /^(?:[a-f0-9]{64}|admin-prewarm)$/);
  assert.ok(Number.isSafeInteger(row.size ?? row.maxSize) && (row.size ?? row.maxSize) > 0);
  reserved += row.size ?? row.maxSize;
}
assert.ok(reserved < 5_000_000_000);
const dryRun = execFileSync(process.execPath, ["scripts/sync-nas-mirrors.mjs", "--dry-run", "--push"],
  { cwd: root, encoding: "utf8", timeout: 10_000 });
assert.match(dryRun, new RegExp(`体积预算 ${reserved} / 5000000000`));
assert.match(dryRun, /sfex1320@192\.168\.2\.30:\/volume1\/docker\/momo-canvas\/mirrors\//);
for (const row of components) {
  const [, paths] = dryRun.split(`${defaults.nasMirror.baseUrlPath}/${row.relativePath}\n`);
  // 各组件的镜像地址连续打印，下一条组件记录结束当前链。
  assert.ok(paths?.startsWith("  https://"));
  const ownChain = paths.split(/\n(?!  )/, 1)[0].split("\n").map(line => line.trim());
  assert.ok(ownChain.length >= 2);
  assert.equal(ownChain.at(-1), row.officialUrl);
  if (!row.domesticUrls) {
    const sources = defaults.groups[row.sourceKind].filter(source => source.region === "cn")
      .sort((a, b) => a.priority - b.priority);
    assert.deepEqual(ownChain.slice(0, -1), sources.map(source => source.prefix + row.officialUrl));
  } else {
    assert.deepEqual(ownChain.slice(0, -1), row.domesticUrls);
  }
}

const { outputFiles } = await build({
  stdin: { resolveDir: root, contents: `
    export { useRuntimeCenter, ensureRuntimeReady } from "./src/core/runtimeCenter";
    export { useUi } from "./src/core/stores/uiStore";
    export { pairLocalBridge } from "./src/platform/localBridgeClient";
  ` },
  bundle: true, platform: "node", format: "cjs", write: false,
  define: { "import.meta.env": JSON.stringify({ VITE_APP_MODE: "web", VITE_CLOUD_API_BASE_URL: "https://cloud.test" }),
    "import.meta.hot": "undefined" },
  plugins: [{
    name: "runtime-config-fixture",
    setup(build) {
      build.onResolve({ filter: /^\.\/persist$/ }, args =>
        args.importer.endsWith("mirrorConfig.ts") ? { path: "mirror-config", namespace: "fixture" } : undefined);
      build.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
        contents: "export const loadJSON = async () => null; export const saveJSON = async () => {};",
      }));
    },
  }],
});

const storage = new Map();
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
};
globalThis.location = new URL("https://ui.test/");
let online = false;
let authorised = true;
let managed = false;
let finishInstall;
const calls = [];
const pending = new Promise(resolve => { finishInstall = resolve; });
const gpu = { vendor: "nvidia", name: "测试显卡", vramMb: 4096, supportsDirectMl: true, supportsCuda: true };
globalThis.fetch = async (input, options) => {
  const url = new URL(input);
  assert.equal(url.origin, "http://127.0.0.1:14310");
  if (url.pathname === "/api/health") return new Response(JSON.stringify({ paired: storage.size > 0 }), { status: online ? 200 : 503 });
  if (url.pathname === "/api/pair") {
    assert.deepEqual(JSON.parse(options.body), { code: "012345" });
    return Response.json({ token: "fixture-token" });
  }
  assert.equal(options.headers.Authorization, "Bearer fixture-token");
  if (!authorised) return new Response(null, { status: 401 });
  if (url.pathname.startsWith("/api/events/")) {
    return new Response('event: progress\ndata: {"downloadedBytes":1024,"totalBytes":2048,"speedBps":512}\n\n',
      { headers: { "content-type": "text/event-stream" } });
  }
  assert.equal(url.pathname, "/api/rpc");
  const { command, params } = JSON.parse(options.body);
  calls.push([command, params]);
  switch (command) {
    case "runtime_env_detect":
      return Response.json({ result: { gpu, engines: [
        { id: "gpuUpscale", name: "本地 GPU 超分", status: "ready", source: "managed", detectedPath: "G:/test/model.onnx" },
        { id: "pythonCore", name: "绿色 Python", status: "partial", missingItems: [{ id: "uv", name: "uv" }] },
        { id: "comfyCore", name: "ComfyUI", status: "ready" },
        { id: "mediaTools", name: "FFmpeg", status: "missing" },
      ] } });
    case "runtime_install_component": await pending; return Response.json({ result: true });
    case "runtime_mirror_cancel":
      finishInstall();
      // 模拟安装请求在取消回执之前结束。
      await new Promise(resolve => setImmediate(resolve));
      return Response.json({ result: true });
    case "comfy_bg_start": managed = true; return Response.json({ result: true });
    case "comfy_bg_stop": managed = false; return Response.json({ result: true });
    case "comfy_bg_status": return Response.json({ result: { managed, online: managed, pid: managed ? 123 : null, port: 8188 } });
    case "comfy_bg_logs": return Response.json({ result: { lines: ["测试日志"] } });
    default: assert.fail(`未知命令 ${command}`);
  }
};

const module = { exports: {} };
new Function("module", "exports", "require", outputFiles[0].text)(module, module.exports, require);
const { useRuntimeCenter, ensureRuntimeReady, useUi, pairLocalBridge } = module.exports;
const runtime = useRuntimeCenter.getState();
assert.equal((await runtime.detectEnv()).engines.localBridge.status, "missing");
assert.equal(await ensureRuntimeReady("gpuUpscale"), false);
assert.equal(useUi.getState().settingsTab, "runtimeCenter");
assert.equal(useUi.getState().settingsHighlight.engineId, "localBridge");
online = true;
assert.equal((await runtime.detectEnv({ forceRefresh: true })).engines.localBridge.status, "missing");
assert.equal(calls.length, 0);
await pairLocalBridge("012345");
const snapshot = await runtime.detectEnv({ forceRefresh: true });
assert.equal(snapshot.engines.localBridge.status, "ready");
assert.deepEqual(snapshot.gpu, gpu);
assert.equal(snapshot.engines.gpuUpscale.path, "G:/test/model.onnx");
assert.deepEqual(snapshot.engines.pythonCore.missingComponents, ["uv"]);
assert.equal(snapshot.engines.comfyCore.status, "ready");
assert.equal(snapshot.engines.mediaTools.status, "missing");

const install = runtime.installEngine("pythonCore");
assert.equal(install, runtime.installEngine("pythonCore"));
await new Promise(resolve => setImmediate(resolve));
const [, request] = calls.find(([command]) => command === "runtime_install_component");
assert.deepEqual(request.options, { nasMirrorBaseUrl: "https://cloud.test/api/mirrors" });
assert.equal(request.componentId, "pythonCore");
assert.equal(useRuntimeCenter.getState().downloads.pythonCore.downloadedBytes, 1024);
await runtime.cancelDownload("pythonCore");
assert.deepEqual(calls.at(-1), ["runtime_mirror_cancel", { taskId: request.taskId }]);
await install;
assert.equal(useRuntimeCenter.getState().downloads.pythonCore.status, "cancelled");
await runtime.updateMirrorConfig({ disabledIds: ["nas"] });
await runtime.installEngine("mediaTools");
assert.deepEqual(calls.filter(([command]) => command === "runtime_install_component").at(-1)[1].options, {});
assert.equal(useRuntimeCenter.getState().downloads.mediaTools.status, "completed");

await runtime.startComfyBg();
await runtime.refreshComfyBg();
await runtime.fetchComfyBgLogs();
assert.equal(useRuntimeCenter.getState().comfyBg.status, "running");
assert.equal(useRuntimeCenter.getState().comfyBg.pid, 123);
assert.deepEqual(useRuntimeCenter.getState().comfyBg.logs, ["测试日志"]);
assert.deepEqual(calls.slice(-3), [["comfy_bg_start", {}], ["comfy_bg_status", {}], ["comfy_bg_logs", { maxLines: 150 }]]);
await runtime.stopComfyBg();
assert.equal(useRuntimeCenter.getState().comfyBg.status, "stopped");
authorised = false;
assert.equal((await runtime.detectEnv({ forceRefresh: true })).engines.localBridge.status, "missing");
assert.equal(await ensureRuntimeReady("comfyCore"), false);
assert.equal(useUi.getState().settingsHighlight.engineId, "localBridge");

console.log("阶段 6 验收通过：组件预算、离线候选链、配对、体检、下载进度与取消、ComfyUI 后台及断线跳转");
