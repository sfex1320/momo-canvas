import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import test from "node:test";
import { fixture } from "../apps/nas-server/test/fixture.mjs";

const root = resolve("work/build-cache/momo-workbench");
const fixtures = resolve("work/agent-runs/momo-workbench");
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? fixtures);
const staticDir = process.env.MOMO_QA_DIST ? resolve(process.env.MOMO_QA_DIST) : join(root, "nas-dist");
const tmp = join(root, "nas-test");
await mkdir(tmp, { recursive: true });
await mkdir(join(evidence, "feedback"), { recursive: true });
Object.assign(process.env, { TEMP: tmp, TMP: tmp, TMPDIR: tmp });

test("NAS 海报编辑、目录和 Skill，加上断线查询原生成任务", { timeout: 120_000 }, async t => {
  const cloud = await fixture(t, { staticDir });
  const videoHeader = await fetch(new URL("/workbench-samples/gallery.mp4", cloud.url), { method: "HEAD" });
  assert.equal(videoHeader.headers.get("content-type"), "video/mp4");
  const username = "workbench-test";
  const password = "test-password-123";
  const user = await cloud.user(username, 3);
  let receive, respond, submissions = 0;
  const received = new Promise(resolve => { receive = resolve; });
  const hold = new Promise(resolve => { respond = resolve; });
  const upstream = createServer(async (req, res) => {
    for await (const _ of req) { /* Read the whole fixture request. */ }
    submissions++;
    receive();
    await hold;
    res.writeHead(200, { "content-type": "application/json" });
    const b64_json = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jv1sAAAAASUVORK5CYII=";
    res.end(JSON.stringify({ data: [{ b64_json }] }));
  }).listen(0, "127.0.0.1");
  t.after(() => new Promise(resolve => { respond(); upstream.close(resolve); upstream.closeAllConnections(); }));
  await once(upstream, "listening");
  const provider = await cloud.call("POST", "/api/admin/providers", { name: "恢复测试夹具", baseUrl: `http://127.0.0.1:${upstream.address().port}/v1`, apiKey: "fixture-key", protocol: "openai" }, cloud.admin);
  assert.equal(provider.status, 201);
  const model = await cloud.call("POST", "/api/admin/models", { aliasId: "workbench-recovery", providerId: provider.data.id, displayName: "工作台恢复测试", upstreamModel: "fixture", category: "image", visibleScope: "all", unitCost: 1 }, cloud.admin);
  assert.equal(model.status, 201);
  const state = JSON.parse(await readFile(join(fixtures, "browser/poster-project.json"), "utf8"));
  const fixtureNode = state.boards[state.activeId].nodes.find(node => node.type === "imageGen");
  fixtureNode.data.modelId = "momo-managed::managed::workbench-recovery";
  fixtureNode.data.count = 1;
  const key = `/api/workspace/${encodeURIComponent("user:" + user.id)}/store/boards.json/v1`;
  const saved = await cloud.call("PUT", key, { value: state, expectedRev: 0 }, user.token);
  assert.equal(saved.status, 200);
  assert.equal((await cloud.call("GET", key)).status, 401);

  const require = createRequire(import.meta.url);
  const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? "C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules", "playwright"));
  const browser = await chromium.launch({
    executablePath: process.env.MOMO_QA_CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
    downloadsPath: join(tmp, "downloads"),
    args: ["--enable-unsafe-swiftshader", "--disk-cache-dir=" + join(tmp, "chrome-cache")],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errors = [];
  const conflicts = [];
  page.on("pageerror", error => errors.push(error.stack ?? error.message));
  page.on("response", response => {
    if (response.status() === 409) conflicts.push(new URL(response.url()).pathname.split("/").slice(-2).join("/"));
  });
  await page.route("**/*", route => route.request().url().startsWith(cloud.url + "/") ? route.continue() : route.abort());

  const button = name => page.getByRole("button", { name, exact: true });
  let resumeLoginCheck;
  const loginCheck = new Promise(resolve => { resumeLoginCheck = resolve; });
  await page.route("**/api/auth/me", async route => { await loginCheck; await route.fallback(); }, { times: 1 });
  try {
    await page.goto(cloud.url, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page.getByText("正在检查登录状态…", { exact: true }).waitFor();
    const waiting = page.locator("#momo-startup-wait");
    await waiting.waitFor({ timeout: 5500 });
    assert.equal(await page.locator("#momo-splash").count(), 0);
    assert.equal(await waiting.locator("#momo-splash-message").textContent(), "正在加载工作台…");
  } finally {
    resumeLoginCheck();
  }
  await page.locator("#momo-startup-wait").waitFor({ state: "detached" });
  await page.getByLabel("账号", { exact: true }).fill(username);
  await page.getByLabel("密码", { exact: true }).fill(password);
  await button("登录").click();
  await button("北屿 · 品牌展览海报").click();
  const node = page.locator(".react-flow__node-imageGen .image-result-preview");
  await node.waitFor();
  await page.locator(".react-flow__edge").first().waitFor();
  await node.click({ position: { x: 60, y: 60 } });
  await page.locator(".gen-panel .model-picker").waitFor();
  const editor = page.locator(".gd-composer .at-edit");
  const compactHeight = (await editor.boundingBox()).height;
  await button("展开提示词").click();
  await page.waitForFunction(height => document.querySelector(".gd-composer .at-edit")?.getBoundingClientRect().height > height * 2, compactHeight);
  assert.ok((await editor.boundingBox()).height > compactHeight * 2);
  await editor.press("Escape");
  await button("素材").click();
  await button("结果").click();
  await button("对比版本 2").click();
  const write = page.waitForResponse(response => response.request().method() === "PUT" && response.url().endsWith("/boards.json/v1") && response.ok());
  await button("采用版本 2").click();
  await page.getByText("图层组 · 2 层", { exact: true }).click({ button: "right", position: { x: 8, y: 8 } });
  const download = page.waitForEvent("download");
  await button("导出分层 PSD").click();
  const psd = await download;
  const { readPsd } = require("ag-psd");
  const data = readPsd(await readFile(await psd.path()), { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true });
  const exportedLayers = data.children.map(layer => layer.name);
  assert.deepEqual([data.width, data.height], [600, 720]);
  assert.deepEqual(exportedLayers, ["北屿 · 暖色", "北屿 · 青色"]);
  await psd.saveAs(join(evidence, "adopted-layer-group.psd"));
  await button("预览当前成品 2").waitFor();
  await write;
  const confirmed = await cloud.call("GET", key, undefined, user.token);
  assert.equal(confirmed.data.value.boards[state.activeId].nodes.find(node => node.type === "imageGen").data.picked, 1);
  await page.screenshot({ path: join(evidence, "nas-workbench.png"), animations: "disabled" });
  const directory = join(tmp, "source-folder");
  await mkdir(directory, { recursive: true });
  const svg = color => `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="${color}"/></svg>`;
  await writeFile(join(directory, "nas-original.svg"), svg("#66738a"));
  await button("目录").click();
  await page.getByLabel("选择目录文件").setInputFiles(directory);
  await button("复制入库 nas-original.svg").click();
  await button("当前素材").click();
  await button("nas-original").hover();
  await button("导入新版 nas-original").click();
  const revisionWrite = page.waitForResponse(response => response.request().method() === "PUT"
    && response.url().endsWith("/assets.json/v1") && response.ok()
    && response.request().postDataJSON().value.items.some(item => item.name === "nas-revision"));
  await page.getByLabel("选择素材新版").setInputFiles({ name: "nas-revision.svg", mimeType: "image/svg+xml", buffer: Buffer.from(svg("#42635e")) });
  await revisionWrite;
  const assets = await cloud.call("GET", key.replace("boards.json", "assets.json"), undefined, user.token);
  assert.equal(assets.status, 200);
  const original = assets.data.value.items.find(item => item.name === "nas-original");
  const revision = assets.data.value.items.find(item => item.name === "nas-revision");
  assert.equal(revision.previousVersionId, original.id);
  assert.match(original.directorySource.sha256, /^[a-f\d]{64}$/);
  await button("移出项目素材 nas-original").click();
  await button("nas-original").waitFor({ state: "hidden" });
  await page.getByRole("status").filter({ hasText: "已移出项目素材" }).getByRole("button", { name: "撤销" }).click();
  await button("nas-original").waitFor();
  await page.getByRole("button", { name: "关闭结果区", exact: true }).click();
  await page.locator(".react-flow__node-prompt").press("Enter");
  await page.getByTitle(/^创作助手/).first().click();
  await button("引用所选提示词").click();
  assert.match(await page.locator(".ag-compose textarea").inputValue(), /^北屿设计展/);
  await page.locator(".ag-compose").getByRole("button", { name: "应用 Skill", exact: true }).click();
  await page.getByRole("button", { name: /商业海报与延展/ }).click();
  await button("预览本次 Skill").click();
  await button("加入草稿").click();
  assert.match(await page.locator(".ag-compose textarea").inputValue(), /商业海报与延展/);
  await page.getByTitle(/^收起创作助手/).first().click();
  await node.click({ position: { x: 60, y: 60 } });
  await page.locator(".gen-panel .model-picker").filter({ hasText: "工作台恢复测试" }).waitFor();
  const sent = page.waitForRequest(request => request.method() === "POST" && request.url().endsWith("/api/ai/managed/invoke"));
  await page.locator(".gen-panel .gd-send").click();
  const request = await sent;
  await received;
  const receiptId = request.headers()["x-momo-recovery-id"];
  assert.match(receiptId, /^[a-f0-9-]{36}$/);
  const beforeReload = await cloud.call("GET", key, undefined, user.token);
  assert.equal(beforeReload.data.value.boards[state.activeId].nodes.find(node => node.id === fixtureNode.id).data.workbenchRemote.id, receiptId);
  await page.reload({ waitUntil: "domcontentloaded", timeout: 120000 });
  await button("北屿 · 品牌展览海报").click();
  await button("素材").click();
  await button("目录").click();
  await button("重新定位 nas-original").waitFor();
  await node.click({ position: { x: 60, y: 60 } });
  await button("结果").click();
  await button("查询原任务").click();
  await page.getByText("原任务仍在生成，稍后可再次查询。", { exact: true }).waitFor();
  respond();
  const receivedResult = await page.evaluate(async ({ receiptId, space }) => {
    for (let attempt = 0; attempt < 50; attempt++) {
      const response = await fetch(`/api/ai/image-recovery/${receiptId}`, { headers: { "x-momo-recovery-space": space } });
      if ((await response.json()).state === "ready") return true;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    return false;
  }, { receiptId, space: "user:" + user.id });
  assert.equal(receivedResult, true);
  await button("查询原任务").click();
  await page.getByText("已找回并入库原成品。", { exact: true }).waitFor();
  const final = await cloud.call("GET", key, undefined, user.token);
  const resumed = final.data.value.boards[state.activeId].nodes.find(node => node.id === fixtureNode.id).data;
  assert.equal(resumed.workbenchRemote, undefined);
  assert.equal(resumed.workbenchDelivery.delivered, true);
  const finalAssets = await cloud.call("GET", key.replace("boards.json", "assets.json"), undefined, user.token);
  assert.equal(finalAssets.data.value.items.filter(item => item.groupId === resumed.workbenchDelivery.id).length, 1);
  assert.equal(submissions, 1);
  await button("预设").click();
  await page.getByText("项目品牌规范", { exact: true }).click();
  await page.getByLabel("品牌名称").fill("北屿 NAS");
  await page.getByLabel("品牌色与角色").fill("主色 #267073");
  await page.getByLabel("应用于本项目后续新图").check();
  await button("保存品牌规范").click();
  await page.getByText("已保存此项目的品牌规范").waitFor();
  const kit = await cloud.call("GET", key.replace("boards.json", "design-kits.json"), undefined, user.token);
  assert.equal(kit.data.value[state.activeId].name, "北屿 NAS");
  await writeFile(join(directory, "timeline-fixture.webm"), await readFile(join(fixtures, "timeline-fixture.webm")));
  await button("目录").click();
  await page.getByLabel("选择目录文件").setInputFiles(directory);
  await button("复制入库 timeline-fixture.webm").click();
  await button("当前素材").click();
  await button("送入后期 timeline-fixture").click();
  await button("加入并打开时间线").click();
  await button("顺序预演").waitFor();
  assert.equal(await button("顺序预演").isEnabled(), true);
  await button("顺序预演").click();
  await page.waitForFunction(() => document.querySelector(".seq-wrap video")?.currentTime > 0.1);
  await page.locator(".seq-wrap").getByRole("button", { name: "关闭", exact: true }).click();
  const director = await cloud.call("GET", key.replace("boards.json", "director-projects.json"), undefined, user.token);
  assert.equal(director.data.value.projects[0].scenes[0].segments[0].durationSec, 1.25);
  await page.screenshot({ path: join(evidence, "nas-timeline.png"), animations: "disabled" });
  await page.getByTitle("关闭制片工作站", { exact: true }).click();
  await page.locator(".dock").getByRole("button", { name: "3D 预演", exact: true }).click();
  const stage = page.frameLocator("iframe[title='白模摄影棚']");
  await stage.getByRole("button", { name: "机位取景", exact: true }).click({ timeout: 35_000 });
  await stage.locator("[data-stage-layer]").filter({ hasText: "演员甲" }).first().click();
  await stage.locator("select[data-pv-field='model']").selectOption("mechanical");
  await stage.getByLabel("对象颜色", { exact: true }).fill("#387f99");
  await stage.locator("[data-desk-panel='output']").first().click();
  await stage.locator("[data-still-destination]").selectOption("assets");
  const previzWrite = page.waitForResponse(response => response.request().method() === "PUT" && response.url().endsWith("/boards.json/v1") &&
    response.ok() && response.request().postDataJSON().value.boards[state.activeId].nodes.some(node => node.data.entry === "previz" && node.data.cover));
  await stage.locator("[data-still-export]").click();
  await previzWrite;
  await page.screenshot({ path: join(evidence, "feedback/nas-independent-previz.png"), animations: "disabled" });
  await page.locator(".st-independent-previz").getByRole("button", { name: "返回画布", exact: true }).click();
  await button("打开 3D 预演").click();
  await stage.locator("[data-stage-layer]").filter({ hasText: "演员甲" }).first().click();
  assert.equal(await stage.locator("select[data-pv-field='model']").inputValue(), "mechanical");
  assert.equal(await stage.getByLabel("对象颜色", { exact: true }).inputValue(), "#387f99");
  await page.locator(".st-independent-previz").getByRole("button", { name: "返回画布", exact: true }).click();
  await page.locator(".workbench-titlebar").getByRole("button", { name: "项目", exact: true }).click();
  for (const sample of [
    { label: "图片生成", action: "使用商品主图样板", name: "商品主图 · 电商设计", file: "product.webp" },
    { label: "人物设计", action: "使用人物设定样板", name: "角色设定 · 人物参考", file: "character.webp" },
    { label: "视频生成", action: "使用视频分镜样板", name: "展览开场 · 视频分镜", file: "gallery.webp" },
  ]) {
    await button(sample.label).click();
    const cover = page.locator(".wb-sample-art img");
    assert.ok((await cover.getAttribute("src")).endsWith(sample.file));
    assert.ok(await cover.evaluate(img => img.decode().then(() => img.naturalWidth >= 960)));
    await button(sample.action).click();
    await page.locator(".wb-workbench .image-result-preview").first().waitFor();
    const saved = await cloud.call("GET", key, undefined, user.token);
    const board = saved.data.value.boards[saved.data.value.activeId];
    assert.equal(board.meta.name, sample.name);
    assert.ok(board.nodes.some(node => (node.type === "imageGen" && node.data.results?.[0]) || (node.type === "videoGen" && node.data.resultUrl)));
    assert.equal(await button("经典画布").count(), 0);
    if (sample.file === "gallery.webp") {
      if (!await page.locator(".gallery-dock").isVisible()) await button("结果").click();
      await button("播放视频成品").click();
      await page.waitForFunction(() => document.querySelector(".lightbox video")?.currentTime >= 0.2);
      await page.keyboard.press("Escape");
      await button("关闭结果区").click();
    }
    await page.locator(".workbench-titlebar").getByRole("button", { name: "项目", exact: true }).click();
  }
  const team = await cloud.call("POST", "/api/admin/teams", { name: "对话隐私测试组" }, cloud.admin);
  assert.equal(team.status, 201);
  const second = await cloud.user("workbench-history-reader");
  for (const member of [user, second]) {
    const bound = await cloud.call("POST", `/api/admin/teams/${team.data.id}/members`, { userId: member.id }, cloud.admin);
    assert.ok(bound.status < 300);
  }
  const teamScope = `team:${team.data.id}`;
  const teamStore = `/api/workspace/${encodeURIComponent(teamScope)}/store/`;
  const userStore = `/api/workspace/${encodeURIComponent(`user:${user.id}`)}/store/`;
  const teamFixture = await cloud.call("PUT", teamStore + "boards.json/v1", { value: state, expectedRev: 0 }, user.token);
  assert.equal(teamFixture.status, 200);
  await page.evaluate(({ id, space }) => sessionStorage.setItem(`momo.cloud.space.${id}`, space), { id: user.id, space: teamScope });
  await page.reload({ waitUntil: "domcontentloaded", timeout: 120000 });
  await button("北屿 · 品牌展览海报").click();
  if (!await page.locator(".agent-panel").isVisible()) await page.getByTitle(/^创作助手/).first().click();
  await page.locator(".agent-panel textarea").fill("团队画布中的个人对话验收文本");
  await page.route("**/api/ai/**", route => route.abort());
  const historyKey = `assistant-history.json/team.${team.data.id}.${state.activeId}`;
  const historyWrite = page.waitForResponse(response => response.request().method() === "PUT" && response.url().endsWith(historyKey) && response.ok());
  await page.locator(".agent-panel").getByRole("button", { name: "发送", exact: true }).click();
  await historyWrite;
  const index = await cloud.call("GET", userStore + historyKey, undefined, user.token);
  assert.equal(index.status, 200);
  const transcriptKey = `assistant-thread-${index.data.value.activeId}.json/v1`;
  const transcript = await cloud.call("GET", userStore + transcriptKey, undefined, user.token);
  assert.equal(transcript.data.value.messages[0].text, "团队画布中的个人对话验收文本");
  assert.equal((await cloud.call("GET", userStore + transcriptKey, undefined, second.token)).status, 403);
  assert.equal((await cloud.call("GET", teamStore + historyKey, undefined, second.token)).status, 404);
  assert.equal((await cloud.call("GET", teamStore + transcriptKey, undefined, second.token)).status, 404);
  assert.deepEqual({ errors, conflicts }, { errors: [], conflicts: [] });
  await writeFile(join(evidence, "sample-nas-browser-result.json"), JSON.stringify({ authenticated: true, savedCandidate: 2, exportedLayers, expandedComposer: true, agentDraft: true, taskSkill: true, assetRevision: true, directoryAfterReload: true, recoveredImage: true, brandKit: true, timeline: true, independentPreviz: true, starterMedia: true, privateAssistantHistory: true, submissions, source: "browser/poster-project.json", errors, conflicts }, null, 2));
});
