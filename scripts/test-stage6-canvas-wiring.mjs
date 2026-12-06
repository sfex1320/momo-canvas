import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { setImmediate as nextTurn } from "node:timers/promises";

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("vite/package.json"))("esbuild");
const disk = new Map(), requests = [];
globalThis.stage6Disk = disk;
globalThis.fetch = async (url) => {
  requests.push(url);
  assert.equal(url, "/api/auth/logout");
  return new Response("{}");
};
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

async function app(native) {
  globalThis.window = { addEventListener() {}, ...(native ? { __TAURI_INTERNALS__: {} } : {}) };
  const { outputFiles } = await build({
    stdin: { resolveDir: process.cwd(), contents: [
      'export * from "./src/core/stores/settingsStore";',
      'export {useCloudSession} from "./src/platform/cloudSession";',
      'export {useUi} from "./src/core/stores/uiStore";',
      'export {useRuntimeCenter,ensureRuntimeReady} from "./src/core/runtimeCenter";',
      'export {launchComfy,showUnavailableRuntime} from "./src/core/comfyRuntime";',
    ].join("\n") },
    bundle: true, platform: "node", format: "cjs", write: false,
    define: { "import.meta.env": JSON.stringify({ VITE_APP_MODE: "web" }), "import.meta.hot": "undefined" },
    plugins: [{ name: "stage6-offline", setup(build) {
      const mocks = {
        persist: "export const loadJSON=async()=>null, saveJSON=async(file,key,value)=>globalThis.stage6Disk.set(file,JSON.stringify(value));",
        dialog: "export const open=async()=>null;",
        comfy: "export const useComfy={getState(){throw Error('不应启动真实引擎')}};",
      };
      build.onResolve({filter: /(?:^|\/)persist$/}, () => ({path:"persist",namespace:"fixture"}));
      build.onResolve({filter: /^@tauri-apps\/plugin-dialog$/}, () => ({path:"dialog",namespace:"fixture"}));
      build.onResolve({filter: /stores\/comfyStore$/}, () => ({path:"comfy",namespace:"fixture"}));
      build.onLoad({filter: /.*/, namespace:"fixture"}, arg => ({contents:mocks[arg.path]}));
    }}],
  });
  const module = { exports: {} };
  new Function("module", "exports", "require", outputFiles[0].text)(module, module.exports, require);
  return module.exports;
}

const secret = "private-channel.invalid";
const roles = ["chat", "image", "video", "audio"];
const catalog = {
  authenticated: true, initialized: true, activeSpaceId: "user:one", user: { id: "one" },
  managedModels: roles.map(category => ({
    id: "managed::" + category, displayName: "平台" + category, category,
    capabilities: {}, upstream: secret, apiKey: secret,
  })),
  userProviders: [{ id: "own", displayName: "我的对话", category: "chat", models: ["m1", "m2"], keyMask: "••••", apiKey: secret, baseUrl: secret }],
};

// 取出实际节点入口；将图片解码、原生模型查找替换为离线边界，保留运行中心与 UI store。
async function runMissingEnhance(app, engine, native) {
  const ts = require("typescript");
  const file = ts.createSourceFile("runner.ts", readFileSync(new URL("../src/core/runner.ts", import.meta.url), "utf8"), ts.ScriptTarget.Latest, true);
  const pieces = file.statements.filter(s => s.name?.text === "runEnhanceLocal"
    || s.declarationList?.declarations.some(d => ["vosrRuntimeReason", "gpuRuntimeReason"].includes(d.name.text)));
  const code = ts.transpileModule(pieces.map(s => s.getText(file)).join("\n"), {
    compilerOptions: {module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022},
  }).outputText;
  const data = {engine, status:"idle", target:{longEdge:512}};
  const deps = {
    useBoard:{getState:()=>({nodes:[{id:"upscale",data}]})},
    useSettings:app.useSettings, isTauri:native, isWebCloudApp:!native,
    upd:(_id,patch)=>Object.assign(data,patch), collectUpstream:()=>({images:["fixture.png"]}),
    imageDims:async()=>({w:100,h:100}), taskSignal:()=>undefined,
    isEnhanceEngineRetired:()=>false, enhanceTargetLong:t=>t.longEdge,
    estimateEnhanceResources:()=>({}), checkEnhanceSafety(){},
    isAbortError:()=>false, errMsg:e=>e.message, pushError(){},
    showUnavailableRuntime:app.showUnavailableRuntime,
  };
  const boundary = path => {
    if (path === "./imagePixels") return {imagePixelBytes:async()=>({bytes:new Uint8Array(4)})};
    if (path === "./localModelRegistry") return {resolveLocalModel:async()=>{throw Error("本地主模型缺失")}};
    throw Error("意外进入其他引擎 " + path);
  };
  const exports = {};
  new Function("exports","require",...Object.keys(deps),code)(exports,boundary,...Object.values(deps));
  await exports.runEnhanceLocal("upscale");
  assert.equal(data.status, "error");
  assert.match(data.error, native ? /本地主模型缺失/ : /本地 GPU 超分|VOSR/);
}
const desktop = await app(true);
const before = desktop.useSettings.getState();
desktop.useCloudSession.setState(catalog);
assert.equal(desktop.useSettings.getState(), before);
assert.ok(desktop.providersOfRole("chat").every(p => !/^momo-(managed|user::)/u.test(p.id)));
assert.equal(disk.size, 0);
assert.equal(requests.length, 0);

function expectHighlight(app, id) {
  assert.equal(app.useUi.getState().settingsOpen, true);
  assert.equal(app.useUi.getState().settingsTab, "runtimeCenter");
  assert.equal(app.useUi.getState().settingsHighlight.engineId, id);
  app.useUi.getState().closeSettings();
}
function missingEngines(app) {
  app.useUi.setState({ toast() {} });
  const snapshot = { engines: Object.fromEntries(["gpuUpscale","comfyCore","localBridge"].map(key => [key, { status: "missing" }])) };
  app.useRuntimeCenter.setState({snapshot, detectEnv: async () => snapshot});
}
missingEngines(desktop);
await desktop.launchComfy();
expectHighlight(desktop, "comfyCore");
await runMissingEnhance(desktop, "local", true);
expectHighlight(desktop, "gpuUpscale");

const web = await app(false);
const saved = { id: "manual", name: "已有配置", baseUrl: "", apiKey: "", models: {video:{protocol:"openai",models:["original"]}} };
web.useSettings.getState().upsertProvider(saved);
web.useSettings.getState().setDefault("video", "manual::original");
web.useCloudSession.setState(catalog);
for (const role of roles) {
  const managed = web.providersOfRole(role).find(p => p.id === "momo-managed");
  assert.equal(managed?.name, "平台模型");
  assert.equal(managed.baseUrl, "/api/ai/managed/invoke");
  assert.equal(managed.apiKey, "");
  assert.equal(managed.protocol, "openai");
  assert.equal(managed.enabled, true);
  assert.deepEqual(managed.models[role].models, ["managed::" + role]);
  const key = web.modelKey(managed.id, "managed::" + role);
  assert.equal(web.describeModelSelection(role, key).modelLabel, "平台" + role);
  assert.equal(web.useSettings.getState().settings.models.defaults[role], role === "video" ? "manual::original" : key);
}
const own = web.providersOfRole("chat").find(p => p.id === "momo-user::own");
assert.deepEqual(own?.models.chat.models, ["user::own::m1", "user::own::m2"]);
assert.equal(own.apiKey, "");
assert.equal(own.baseUrl, "/api/ai/user/invoke");
const selection = web.modelKey(own.id, own.models.chat.models[1]);
web.useSettings.getState().setDefault("chat", selection);
web.useCloudSession.setState({ managedModels: [...catalog.managedModels] });
assert.equal(web.useSettings.getState().settings.models.defaults.chat, selection);
assert.equal(web.resolveModelCard("chat", selection).model, "user::own::m2");
assert.ok(!JSON.stringify(web.useSettings.getState().settings).includes(secret));
await nextTurn();
const persisted = JSON.parse(disk.get("settings.json"));
assert.deepEqual(persisted.models.providers.map(p => p.id), ["manual"]);
assert.ok(!JSON.stringify(persisted).includes(secret));
assert.equal(requests.length, 0);

await web.useCloudSession.getState().logout();
for (const role of roles) assert.ok(web.providersOfRole(role).every(p => !/^momo-(managed|user::)/u.test(p.id)));
assert.equal(web.useSettings.getState().settings.models.defaults.video, "manual::original");
assert.equal(web.useSettings.getState().settings.models.defaults.chat, undefined);
assert.deepEqual(requests, ["/api/auth/logout"]);
missingEngines(web);
await runMissingEnhance(web, "vosr", false);
expectHighlight(web, "localBridge");
await runMissingEnhance(web, "local", false);
expectHighlight(web, "localBridge");
console.log("通过：桌面隔离、线上画布模型与默认项、设置落盘、登出清理、缺引擎定位。");
