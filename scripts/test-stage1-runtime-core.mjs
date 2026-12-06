import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("vite/package.json"))("esbuild");
const stored = new Map();
globalThis.localStorage = {
  getItem: key => stored.get(key) ?? null,
  setItem: (key, value) => stored.set(key, value),
  removeItem: key => stored.delete(key),
};

const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: [
      'export * from "./src/core/mirrorConfig";',
      'export * from "./src/core/cloudErrorCatalog";',
      'export * from "./src/core/runtimeCenter";',
      'export { useUi } from "./src/core/stores/uiStore";',
      'export { LOCAL_MODELS, resolveLocalModel } from "./src/core/localModelRegistry";',
    ].join("\n"),
  },
  bundle: true,
  platform: "node",
  format: "cjs",
  define: { "import.meta.env": "{}", "import.meta.hot": "undefined" },
  plugins: [{
    name: "local-model-download-fixtures",
    setup(build) {
      const mocks = {
        "./utils": "export const isTauri = true;",
        "./services/http": "export const xfetch = (...args) => globalThis.modelDownloadFixture.fetch(...args);",
        "@tauri-apps/api/path": 'export const join = async (...parts) => parts.join("/"); export const appDataDir = async () => "appdata"; export const resourceDir = async () => "resources";',
        "@tauri-apps/plugin-fs": "export const exists = async path => globalThis.modelDownloadFixture.files.has(path); export const mkdir = async () => {}; export const writeFile = async (path, data) => globalThis.modelDownloadFixture.files.set(path, data); export const remove = async path => globalThis.modelDownloadFixture.files.delete(path); export const stat = async () => ({size: 0});",
      };
      build.onResolve({ filter: /^(\.\/utils|\.\/services\/http|@tauri-apps\/(api\/path|plugin-fs))$/ }, args =>
        args.importer.endsWith("localModelRegistry.ts") ? { path: args.path, namespace: "model-fixture" } : undefined);
      build.onLoad({ filter: /.*/, namespace: "model-fixture" }, args => ({ contents: mocks[args.path] }));
    },
  }],
  write: false,
});
const module = { exports: {} };
new Function("module", "exports", "require", outputFiles[0].text)(module, module.exports, require);
const { loadMirrorConfig, resolveMirrorUrls, classifyAndSanitizeCloudError, useRuntimeCenter, ensureRuntimeReady, useUi,
  LOCAL_MODELS, resolveLocalModel } = module.exports;

const pypi = "https://pypi.org/simple/";
const cfg = { nasMirrorUrl: "https://nas.example/cache//", disabledIds: ["aliyun"],
  customSources: [{ kind: "pypi", id: "custom", name: "自定义", url: "https://custom.example/simple", priority: 15 }] };
const candidates = resolveMirrorUrls(pypi, "pypi", cfg, { nasRelativePath: "/pypi//simple/" });
assert.deepEqual(candidates.map(row => row.id), ["nas", "tuna", "custom", "ustc", "pypi-official"]);
assert.equal(candidates[0].url, "https://nas.example/cache/pypi/simple");
assert.deepEqual(resolveMirrorUrls(pypi, "pypi").map(row => row.id), ["tuna", "aliyun", "ustc", "pypi-official"]);
const hf = "https://hf-mirror.com/org/repo/resolve/main/model.onnx";
assert.deepEqual(resolveMirrorUrls(hf, "huggingface").map(row => row.id), ["hf-mirror", "modelscope", "hf-official"]);
assert.equal(resolveMirrorUrls(hf, "huggingface", undefined, { isWebMode: true, nasRelativePath: "models/model.onnx" })[0].url, "/api/mirrors/models/model.onnx");
assert.equal(resolveMirrorUrls(hf, "huggingface").at(-1).url, "https://huggingface.co/org/repo/resolve/main/model.onnx");
assert.deepEqual(resolveMirrorUrls(pypi, "pypi", { priorities: { ustc: 1 } }).map(row => row.id),
  ["ustc", "tuna", "aliyun", "pypi-official"]);
assert.equal(resolveMirrorUrls(pypi, "pypi", cfg, { nasRelativePath: "../private" })[0].id, "tuna");
assert.equal(resolveMirrorUrls(pypi, "pypi", { customSources: [
  { kind: "pypi", id: "duplicate", name: "重复地址", url: pypi, priority: 1 },
] }).length, 4);
const runtime = useRuntimeCenter.getState();
await Promise.all([runtime.updateMirrorConfig(cfg), runtime.updateMirrorConfig({ priorities: { ustc: 1 } })]);
assert.equal((await loadMirrorConfig()).nasMirrorUrl, "https://nas.example/cache");
assert.equal((await loadMirrorConfig()).priorities.ustc, 1);
assert.ok(stored.has("momo:mirror-config.json:v1"));
await runtime.resetMirrors();
assert.equal((await loadMirrorConfig()).nasMirrorUrl, undefined);

// 让同一模型先遇到大小不符，再遇到哈希不符，最后从官方源取得正确文件。
const model = LOCAL_MODELS[0];
const bytes = new Uint8Array([1, 2, 3]);
model.size = bytes.length;
model.sha256 = Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");
const attempted = [];
const files = new Map();
globalThis.modelDownloadFixture = { files, fetch: async url => {
  attempted.push(url);
  return new Response([new Uint8Array([1]), new Uint8Array([1, 2, 0]), bytes][attempted.length - 1]);
} };
const [resolved, concurrent] = await Promise.all([resolveLocalModel(model.id), resolveLocalModel(model.id)]);
assert.deepEqual(attempted, resolveMirrorUrls(model.url, model.sourceKind).map(row => row.url));
assert.equal(concurrent.path, resolved.path);
assert.deepEqual(files.get(resolved.path), bytes);
files.clear();
globalThis.modelDownloadFixture.fetch = async () => new Response(null, { status: 503 });
await assert.rejects(resolveLocalModel(model.id), /下载失败.*HTTP 503.*请检查网络或镜像设置/);
assert.equal(files.size, 0);

const sensitive = "at openai apimart grsai https://api.secret-relay.example sk-1234567890";
for (const [input, code, hint] of [
  [{ status: 429, message: "insufficient_quota" }, "QUOTA_EXCEEDED", /额度不足/],
  [{ status: 403, message: "violent content_filter" }, "CONTENT_SAFETY_BLOCKED", /暴力.*违规/],
  [{ status: 400, message: "prompt too long" }, "INVALID_PROMPT_OR_PARAMS", /提示词过长/],
  [{ status: 413 }, "MEDIA_INPUT_INVALID", /压缩图片/],
  [{ status: 429 }, "RATE_LIMITED", /稍等/],
  [{ status: 504, message: "deadline exceeded" }, "MODEL_TIMEOUT", /超时/],
  [{ status: 504 }, "MODEL_UNAVAILABLE", /维护/],
  [{ status: 401 }, "ACCOUNT_DISABLED", /重新登录/],
  [{ status: 500 }, "GENERATION_FAILED", /生成未能完成/],
]) {
  const result = classifyAndSanitizeCloudError({ ...input, rawBody: sensitive, traceId: sensitive });
  assert.equal(result.code, code);
  assert.match(result.userMessage, hint);
  assert.doesNotMatch(JSON.stringify(result), /openai|apimart|grsai|secret-relay|sk-1234567890|at openai/i);
}

const snapshot = await useRuntimeCenter.getState().detectEnv();
assert.equal(snapshot.engines.localBridge.status, "missing");
useRuntimeCenter.setState({ snapshot: { ...snapshot, engines: { ...snapshot.engines, gpuUpscale: { status: "ready" } } } });
assert.equal(await ensureRuntimeReady("gpuUpscale"), true);
assert.equal(useUi.getState().settingsOpen, false);
assert.equal(await ensureRuntimeReady("gpuUpscale", { forceRefresh: true, autoJump: false }), false);
useRuntimeCenter.setState({ snapshot: { ...snapshot, engines: { ...snapshot.engines, comfyCore: { status: "partial" } } } });
const toasts = [];
useUi.setState({ toast: message => toasts.push(message) });
assert.equal(await ensureRuntimeReady("localBridge", { autoJump: false }), false);
assert.equal(toasts.length, 0);
const returnAction = () => {};
const originalNow = Date.now;
try {
  Date.now = () => 100;
  assert.equal(await ensureRuntimeReady("localBridge", { reason: "运行测试", returnAction }), false);
  const first = useUi.getState().settingsHighlight;
  assert.equal(useUi.getState().settingsTab, "runtimeCenter");
  assert.deepEqual(first, { engineId: "localBridge", reason: "运行测试", returnAction, nonce: 100 });
  useUi.getState().closeSettings();
  assert.equal(useUi.getState().settingsHighlight, null);
  await ensureRuntimeReady("localBridge");
  assert.ok(useUi.getState().settingsHighlight.nonce > first.nonce);
  useUi.getState().openSettings("models");
  assert.equal(useUi.getState().settingsHighlight, null);
} finally {
  Date.now = originalNow;
}
assert.equal(toasts.length, 2);
assert.equal(await ensureRuntimeReady("comfyCore"), false);
assert.equal(useUi.getState().settingsHighlight.engineId, "comfyCore");
assert.match(toasts.at(-1), /缺少必需组件/);
useUi.getState().clearSettingsHighlight();
assert.equal(useUi.getState().settingsHighlight, null);
console.log("阶段 1 核心验收通过");
