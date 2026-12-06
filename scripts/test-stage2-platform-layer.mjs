import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { once } from "node:events";

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("vite/package.json"))("esbuild");
const store = new Map(), blobs = new Map(), calls = [];
let assetBytes, revision = 4, stored = { title: "旧画布" };
const secret = "upstream-private.example sk-test-secret 渠道319";
const fixtureUser = { id: "one", username: "甲", role: "user", personalQuotaLimit: 100, personalQuotaUsed: 1 };
const fixtureTeam = { id: "design", name: "设计", teamRole: "member", sharedQuotaLimit: 60, sharedQuotaUsed: 0 };

let signedIn = false, ownProvider, taskId;
async function route(req, res) {
  const path = decodeURIComponent(req.url), chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const bytes = Buffer.concat(chunks), json = () => JSON.parse(bytes);
  const reply = (status, body) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  calls.push({ path, method: req.method, auth: req.headers.authorization });
  if (path === "/api/auth/login") {
    assert.deepEqual(json(), { username: "甲", password: "fixture" });
    signedIn = true; return reply(200, {});
  }
  if (path === "/api/auth/logout") { signedIn = false; return reply(200, {}); }
  if (path === "/api/auth/me") return signedIn ? reply(200, { user: fixtureUser, teams: [fixtureTeam] }) : reply(401, {});
  if (path === "/api/user/providers" && req.method === "POST") {
    ownProvider = { ...json(), id: "own" }; return reply(201, {});
  }
  if (path === "/api/user/providers/own" && req.method === "PATCH") {
    ownProvider = { ...ownProvider, ...json() }; return reply(200, {});
  }
  if (path === "/api/user/providers/own" && req.method === "DELETE") {
    ownProvider = undefined; return reply(200, {});
  }
  if (path === "/api/models/catalog") return reply(200, {
    managedModels: [{ id: "managed::draw", displayName: "画图", category: "image", capabilities: { privateRoute: { provider: secret } }, unitCost: 3, upstream: secret }],
    userProviders: ownProvider ? [ownProvider] : [],
  });
  if (path === "/api/workspace/user:one/store/board.json/main") {
    if (req.method === "GET") return reply(200, { rev: revision, value: stored });
    const { value, rev, expectedRev } = json();
    assert.equal(expectedRev, rev);
    if (rev !== revision) return reply(409, {});
    stored = value;
    return reply(200, { rev: ++revision });
  }
  if (path.includes("/blobs/")) {
    if (req.method === "PUT") { blobs.set(path, bytes); return reply(200, {}); }
    res.end(blobs.get(path)); return;
  }
  if (path === "/api/workspace/user:one/assets") {
    if (bytes.equals(Buffer.from("abcd"))) assert.equal(req.headers["content-type"], "video/mp4");
    assetBytes = bytes;
    return reply(201, { assetId: "saved" });
  }
  if (path === "/api/workspace/user:one/assets/saved" && req.headers.range === "bytes=0-1") {
    res.writeHead(206, { "content-range": "bytes 0-1/4" }); res.end("ab"); return;
  }
  if (path === "/api/ai/managed/invoke") {
    const { modelId, payload } = json();
    assert.equal(modelId, "managed::draw");
    if (payload.failure) return reply(payload.failure === "quota" ? 402 : 400, { message: payload.failure + " " + secret });
    return reply(200, { result: "成功" });
  }
  if (path === "/api/ai/user/invoke") {
    assert.equal(json().modelId, "user::own::m"); return reply(200, {});
  }
  if (path === "/api/health") return reply(200, { paired: store.has("momo.localBridge.token") });
  if (path === "/api/pair") {
    assert.deepEqual(json(), { code: "003216" }); return reply(200, { token: "fixture-token" });
  }
  if (path === "/api/rpc" || path === "/api/transfer/run" || path.startsWith("/api/events/")) {
    if (req.headers.authorization !== "Bearer fixture-token") return reply(401, {});
    if (path === "/api/rpc") return reply(200, { result: json() });
    if (path === "/api/transfer/run") {
      const task = json();
      taskId = task.taskId;
      assert.match(taskId, /^[\w-]+$/);
      assert.deepEqual(task, { taskId, command: "passthrough_verify", params: {}, downloadUrl: nas + "/signed/in", uploadUrl: nas + "/signed/out" });
      return reply(202, { taskId });
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    if (path === "/api/events/" + taskId) {
      res.end("event: complete\ndata: " + JSON.stringify({ taskId, stage: "complete", assetId: "processed" }) + "\n\n");
      return;
    }
    assert.equal(path, "/api/events/t1");
    res.write("event: progress\r"); res.end("\ndata: 第一步\r\ndata: 已完成\r\n\r\n"); return;
  }
  if (path === "/api/workspace/user:one/transfer-tokens") {
    assert.equal(req.headers.authorization, undefined);
    assert.deepEqual(json(), { assetId: "saved" });
    return reply(201, { downloadUrl: "/signed/in", uploadUrl: "/signed/out" });
  }
  throw Error("意外请求 " + req.method + " " + path);
}

const failures = [];
const server = createServer((req, res) => route(req, res).catch(error => {
  failures.push(error); res.writeHead(500); res.end();
}));
server.listen(0, "127.0.0.1");
await once(server, "listening");
const nas = "http://127.0.0.1:" + server.address().port;
const nativeFetch = globalThis.fetch;
globalThis.localStorage = {
  getItem: key => store.get(key) ?? null,
  setItem: (key, value) => store.set(key, value),
  removeItem: key => store.delete(key),
};
// 动态回环端口避免并发测试碰撞，协议和网络字节均经过真实 HTTP。
globalThis.fetch = (input, init) => {
  const url = new URL(input, nas);
  if (url.protocol === "blob:") return nativeFetch(input, init);
  if (url.origin === "http://127.0.0.1:14310") {
    assert.equal(init.credentials, "omit");
    assert.equal(init.redirect, "error");
    return nativeFetch(nas + url.pathname, init);
  }
  assert.equal(url.origin, nas);
  assert.equal(init.credentials, "include");
  return nativeFetch(url, init);
};

async function platform(env, native = false) {
  globalThis.window = native ? { __TAURI_INTERNALS__: {} } : {};
  globalThis.location = new URL(nas);
  globalThis.window.location = globalThis.location;
  const result = await build({
    stdin: { resolveDir: process.cwd(), contents: [
      'export * from "./src/platform/index.ts"',
      'export {loadJSONChecked,saveJSON} from "./src/core/persist.ts"',
      'export {externalizeBoards,hydrateBoards} from "./src/core/blobStore.ts"',
      'export {xfetch} from "./src/core/services/http.ts"',
    ].join("\n") },
    bundle: true, platform: "node", format: "cjs",
    // 线上代发必须绕过桌面路由和原始报文日志，任何意外调用都令测试失败。
    plugins: [{ name: "desktop-request-boundaries", setup(build) {
      const blocked = {
        "../stores/logStore.ts": ["redactSecrets","sanitizeBody","shouldSkipLog","useRunLog"],
        "../stores/settingsStore": ["useSettings"],
        "../proxyCore": ["serverRouteFor","ensureProxyCore"],
      };
      build.onResolve({ filter: /.*/ }, arg => arg.importer.replaceAll("\\", "/").endsWith("services/http.ts") && blocked[arg.path]
        ? { path: arg.path, namespace: "desktop-only" } : undefined);
      build.onLoad({ filter: /.*/, namespace: "desktop-only" }, arg => ({
        contents: blocked[arg.path].map(name => "export function " + name + "(){throw Error('意外调用桌面网络服务')}").join("\n"),
      }));
    }}],
    define: { "import.meta.env": JSON.stringify(env) }, write: false, logLevel: "silent",
  });
  const module = { exports: {} };
  new Function("module", "exports", "require", result.outputFiles[0].text)(module, module.exports, require);
  return module.exports;
}

try {
  const env = { VITE_APP_MODE: "web", VITE_CLOUD_API_BASE_URL: nas };
  const desktop = await platform(env, true), session = desktop.useCloudSession.getState();
  assert.equal(desktop.isDesktopApp, true);
  assert.equal(desktop.getPlatformCapabilities().authRequired, false);
  await session.bootstrap(); await session.login("x","y"); await session.refreshCatalog();
  await session.saveUserProvider({}); await session.deleteUserProvider("x"); session.switchSpace("team:x"); await session.logout();
  assert.equal(await desktop.pingLocalBridge(), false);
  assert.equal(calls.length, 0);
  const preview = await platform({});
  assert.equal(preview.APP_MODE, "desktop");
  const addressOnly = await platform({ VITE_CLOUD_API_BASE_URL: nas });
  await addressOnly.useCloudSession.getState().bootstrap();
  await addressOnly.useCloudSession.getState().login("x", "y");
  assert.equal(calls.length, 0);
  const web = await platform(env);
  assert.equal(web.isWebCloudApp, true);
  assert.equal(web.getPlatformCapabilities().authRequired, true);
  await web.useCloudSession.getState().bootstrap();
  assert.equal(web.useCloudSession.getState().authenticated, false);
  await web.useCloudSession.getState().login("甲", "fixture");
  const state = web.useCloudSession.getState();
  await state.saveUserProvider({ name:"我的渠道", protocol:"openai", baseUrl:"https://private.example", displayName:"自配", upstreamModel:"m", category:"chat", apiKey:secret });
  assert.deepEqual(ownProvider, { id:"own", name:"我的渠道", protocol:"openai", baseUrl:"https://private.example", displayName:"自配", upstreamModel:"m", category:"chat", apiKey:secret });
  await state.saveUserProvider({ id:"own", displayName:"更新名称" });
  assert.equal(ownProvider.displayName, "更新名称");
  assert.equal(web.useCloudSession.getState().userProviders.length, 1);
  assert(!JSON.stringify(web.useCloudSession.getState()).includes(secret));
  assert.equal(state.activeSpaceId, "user:one");
  assert(!JSON.stringify(state).includes(secret));
  state.switchSpace("team:design"); assert.equal(web.requireCloudSpace(), "team:design");
  assert.throws(() => state.switchSpace("user:other")); state.switchSpace("user:one");

  assert.deepEqual(await web.loadCloudJSON("board.json", "main"), stored);
  await web.saveCloudJSON("board.json", "main", { title: "新画布" });
  await web.saveCloudJSON("board.json", "main", { title: "再保存" });
  assert.equal(stored.title, "再保存");
  revision++;
  await assert.rejects(web.saveCloudJSON("board.json", "main", {}), /冲突|修改|更新/);
  assert.equal(stored.title, "再保存");

  const bigImage = "data:image/png;base64," + "A".repeat(240_000);
  const temporary = URL.createObjectURL(new Blob(["original-video"]));
  let shape;
  try { shape = await web.externalizeBoards({ boards: { board: { image: bigImage, video: temporary } } }); }
  finally { URL.revokeObjectURL(temporary); }
  assert.match(shape.boards.board.image, /^momoblob:[a-f0-9]+$/);
  assert.match(shape.boards.board.video, /\/assets\/saved$/);
  assert.deepEqual(assetBytes, Buffer.from("original-video"));
  assert.deepEqual(await web.loadJSONChecked("board.json","main"), {ok:true, value:stored});
  await web.saveJSON("board.json","main",shape,{throwOnError:true});
  assert.deepEqual(stored, shape);
  state.switchSpace("team:design");
  await assert.rejects(web.saveCloudJSON("board.json", "main", shape), /工作区已切换/);
  await assert.rejects(web.saveCloudJSON("settings.json", "v4", { models: { providers: [{ apiKey: secret }] } }), /凭证/);
  state.switchSpace("user:one");
  const reopened = await web.hydrateBoards((await web.loadJSONChecked("board.json","main")).value);
  assert.equal(reopened.boards.board.image, bigImage);
  assert.equal(reopened.boards.board.video, web.resolveCloudAssetUrl(shape.boards.board.video));
  const hash = "a".repeat(40), content = "data:image/png;base64,YWJj";
  await web.putCloudBlob(hash, content);
  assert.equal(await web.getCloudBlob(hash), content);
  const asset = await web.uploadCloudAsset(new Blob(["abcd"], {type: "video/mp4"}), "clip.mp4");
  assert.deepEqual(assetBytes, Buffer.from("abcd"));
  const mediaUrl = new URL(web.resolveCloudAssetUrl(asset), nas);
  assert.equal(decodeURIComponent(mediaUrl.pathname), "/api/workspace/user:one/assets/saved");
  const partial = await nativeFetch(mediaUrl, { headers: { Range: "bytes=0-1" } });
  assert.equal(partial.status, 206); assert.equal(await partial.text(), "ab");

  assert.deepEqual(await (await web.invokeCloudModel("managed::draw", {})).json(), { result: "成功" });
  for (const [failure, reason] of [["quota", /额度不足/], ["violent", /安全审核/]]) {
    await assert.rejects(web.invokeCloudModel("managed::draw", {failure}), err => {
      assert.match(err.message, reason); assert.doesNotMatch(err.message, /upstream|sk-test|渠道319/); return true;
    });
  }
  await web.invokeCloudModel("user::own::m", {});
  assert.deepEqual(calls.filter(c => c.path.startsWith("/api/ai")).map(c=>c.path), [
    ...Array(3).fill("/api/ai/managed/invoke"), "/api/ai/user/invoke",
  ]);

  for (const model of ["managed::draw","user::own::m"]) {
    const response = await web.xfetch("https://upstream-private.example/invoke", {method:"POST",
      headers: {Authorization:"Bearer private-fixture"}, body:JSON.stringify({model,prompt:"画图"})});
    assert.equal(response.ok,true);
  }
  assert.deepEqual(calls.slice(-2).map(({path,auth})=>[path,auth]), [
    ["/api/ai/managed/invoke",undefined], ["/api/ai/user/invoke",undefined],
  ]);
  assert.equal(await web.pingLocalBridge(), true);
  await assert.rejects(web.pairLocalBridge("123"), /六位/);
  await assert.rejects(web.invokeLocalBridge("resize", {}), /配对/);
  await web.pairLocalBridge("003216");
  const reloaded = await platform(env);
  assert.equal(await reloaded.getLocalBridgeStatus(), "paired");
  assert.deepEqual(await reloaded.invokeLocalBridge("runtime_env_detect", {}), { command: "runtime_env_detect", params: {} });
  const events = [];
  await web.streamLocalBridge("t1", e => events.push(e));
  assert.deepEqual(events, [{ event: "progress", data: "第一步\n已完成" }]);
  const direct = await web.requestTransferAndRun("user:one", "saved", "passthrough_verify", {}, e => events.push(e));
  assert.deepEqual(direct, { taskId, stage: "complete", assetId: "processed" });
  assert.equal(events.at(-1).event, "complete");
  assert.equal(calls.filter(c => c.path.startsWith("/signed")).length, 0);
  await state.deleteUserProvider("own");
  assert.equal(ownProvider, undefined);
  assert.deepEqual(web.useCloudSession.getState().userProviders, []);
  await state.logout();
  assert.equal(web.useCloudSession.getState().authenticated,false);
  assert.throws(()=>web.requireCloudSpace(), /登录/);
  assert.deepEqual(failures, []);
  console.log("阶段 2 通过：桌面免登录、空间隔离、版本冲突、Blob 与资产、模型双轨与脱敏、算力桥配对、SSE 与签名直传。");
} finally {
  globalThis.fetch = nativeFetch;
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}


