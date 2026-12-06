import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import test from "node:test";
import { fixture } from "../apps/nas-server/test/fixture.mjs";

const run = resolve(process.env.MOMO_QA_EVIDENCE ?? "work/agent-runs/project-storyboard/browser");
await mkdir(run, { recursive: true });
Object.assign(process.env, { TEMP: run, TMP: run, TMPDIR: run });
const require = createRequire(import.meta.url);
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES
  ?? "C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules", "playwright"));
const cloudMode = process.argv.includes("--nas");
const editing = process.argv.includes("--editing");
const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jv1sAAAAASUVORK5CYII=", "base64");

test(`${cloudMode ? "NAS" : "本地预览"} 项目保存、画布、共享素材和双向分镜`, { timeout: 240_000 }, async t => {
  let origin, cloud, user;
  if (cloudMode) {
    const staticDir = resolve(process.env.MOMO_QA_DIST ?? "work/agent-runs/project-storyboard/nas-dist");
    cloud = await fixture(t, { staticDir });
    user = await cloud.user("storyboard-qa");
    origin = cloud.url;
    const old = { order: ["legacy-qa"], activeId: "legacy-qa", boards: {
      "legacy-qa": { meta: { id: "legacy-qa", name: "升级前画布", updatedAt: 1 },
        nodes: [{ id: "before-qa", type: "prompt", position: { x: 0, y: 0 }, data: { text: "迁移保留正文", status: "idle" } }], edges: [] },
    } };
    const seeded = await cloud.call("PUT", `/api/workspace/user%3A${user.id}/store/boards.json/v1`, { expectedRev: 0, value: old }, user.token);
    assert.equal(seeded.status, 200);
  } else {
    Object.assign(process.env, { VITE_APP_MODE: "desktop", VITE_CLOUD_API_BASE_URL: "", VITE_MOMO_WORKBENCH: "1" });
    const { createServer } = await import("vite");
    const server = await createServer({ cacheDir: join(run, "vite"), server: { host: "127.0.0.1", port: 0, watch: null, hmr: false } });
    t.after(() => server.close());
    await server.listen();
    origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  }
  const browser = await chromium.launch({ executablePath: process.env.MOMO_QA_CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const failures = [];
  page.on("pageerror", error => { failures.push(error.message); console.error(error); });
  page.setDefaultTimeout(30_000);
  const btn = (name, root = page) => root.getByRole("button", { name, exact: true });
  const story = page.getByRole("region", { name: "故事板", exact: true });
  async function storyValue(label, expected, position = "first") {
    try {
      assert.equal(await story.getByRole("textbox", { name: label, exact: true })[position]().inputValue({ timeout: 3000 }), expected);
    } catch (error) {
      console.error(await story.locator("textarea").evaluateAll(areas => areas.map(area => ({
        labels: [...area.labels].map(node => node.textContent), value: area.value,
      }))));
      throw error;
    }
  }
  const assets = page.getByRole("complementary", { name: "项目素材", exact: true });
  const tab = name => page.locator(".bt-name").getByText(name, { exact: true });
  const projectCard = name => page.locator(".wb-project-card").getByText(name, { exact: true });
  await page.goto(origin, { timeout: 120_000 });
  if (cloudMode) {
    await page.getByLabel("账号", { exact: true }).fill("storyboard-qa");
    await page.getByLabel("密码", { exact: true }).fill("test-password-123");
    await btn("登录").click();
    await projectCard("升级前画布").click();
    await storyValue("正文", "迁移保留正文");
    await btn("项目").click();
  }
  await btn("新建项目").click();
  await story.waitFor();
  await page.getByRole("button", { name: /^项目设置/ }).click();
  await page.getByLabel("项目名称", { exact: true }).fill("岚岛短片");
  await page.getByLabel("项目名称", { exact: true }).press("Enter");
  await btn("项目设置 岚岛短片").click();
  await btn("新建分镜", story).click();
  await story.getByLabel("剧本", { exact: true }).fill("晨雾中的码头");
  await btn("添加镜头", story).click();
  await story.getByLabel("镜头描述", { exact: true }).first().fill("远景：码头");
  await btn("添加镜头", story).click();
  await story.getByLabel("镜头描述", { exact: true }).last().fill("近景：水滴");
  await btn("为镜头创建生图节点", story).click();
  await btn("上移", story).last().click();
  await storyValue("镜头描述", "近景：水滴");
  await assets.getByLabel("选择项目素材", { exact: true }).setInputFiles({ name: "共享角色.png", mimeType: "image/png", buffer: pixel });
  await btn("共享角色", assets).waitFor();
  await page.getByTitle("新建画布", { exact: true }).click();
  await tab("画布 2").waitFor();
  await btn("共享角色", assets).waitFor();
  await tab("画布 1").click();
  await btn("返回节点画布", story).click();
  await page.locator(".react-flow__node-storyboard textarea").last().fill("远景：码头与白帆");
  await btn("故事板").click();
  await storyValue("镜头描述", "远景：码头与白帆", "last");
  await page.screenshot({ path: join(run, "storyboard.png") });
  if (cloud) {
    await t.test("真实 NAS API 持久化、连接重排和空间隔离", async () => {
      const path = `/api/workspace/user%3A${user.id}/store/boards.json/v1`;
      let updated;
      for (let retry = 0; retry < 40; retry++) {
        const response = await cloud.call("GET", path, undefined, user.token);
        updated = response.data.value;
        if (Object.values(updated?.boards ?? {}).some(board => JSON.stringify(board.nodes).includes("远景：码头与白帆"))) break;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      const project = Object.values(updated.projects).find(project => project.name === "岚岛短片");
      const members = Object.values(updated.boards).filter(board => board.meta.projectId === project.id);
      assert.equal(members.length, 2);
      const first = members.find(board => board.meta.name === "画布 1");
      assert.deepEqual(first.nodes.find(node => node.type === "storyboard").data.shots.map(shot => shot.prompt), ["近景：水滴", "远景：码头与白帆"]);
      assert.deepEqual(first.edges.map(edge => edge.sourceHandle), ["shot-1", "shot-0"]);
      assert.equal(updated.boards["legacy-qa"].nodes[0].id, "before-qa");
      const other = await cloud.user("storyboard-other");
      assert.equal((await cloud.call("GET", path, undefined, other.token)).status, 403);
    });
  } else {
    const saved = await page.evaluate(async () => {
      const { loadJSON } = await import("/src/core/persist.ts");
      for (let attempt = 0; attempt < 50; attempt++) {
        const snapshot = await loadJSON("boards.json", "v1");
        if (JSON.stringify(snapshot).includes("远景：码头与白帆")) return snapshot;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    });
    assert.ok(saved, "浏览器预览需要先由正常保存流程写盘");
    assert.ok(Object.values(saved.projects).some(project => project.name === "岚岛短片"));
  }
  await page.reload({ timeout: 120_000 });
  try { await projectCard("岚岛短片").click({ timeout: 10_000 }); }
  catch (error) {
    console.error("重开后项目列表", await page.locator(".wb-project-card").allTextContents());
    await page.screenshot({ path: join(run, "reload-failed.png") });
    throw error;
  }
  await tab("画布 2").waitFor();
  await tab("画布 1").click();
  await storyValue("镜头描述", "远景：码头与白帆", "last");
  await btn("共享角色", assets).waitFor();
  let completedEditing = false;
  if (editing) await t.test("共享参考与视频、镜头时长、剪辑节点、裁切和重开", async () => {
    const studio = page.locator(".director-studio");
    const outpoint = studio.locator(".st-field").filter({ has: page.getByText("出点（秒）", { exact: true }) }).locator("input");
    const inpoint = studio.locator(".st-field").filter({ has: page.getByText("入点（秒）", { exact: true }) }).locator("input");
    const shot = index => story.locator(".wb-story-shots > li").nth(index);
    const choose = (index, label, name) => shot(index).getByRole("combobox", { name: label, exact: true }).selectOption({ label: name });
    const upload = async path => await assets.getByLabel("选择项目素材", { exact: true }).setInputFiles(path);
    const sample = join(run, "gallery.mp4");
    execFileSync(process.env.MOMO_QA_FFMPEG ?? "ffmpeg", ["-y", "-loglevel", "error", "-i", "public/workbench-samples/gallery.mp4",
      "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000", "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-shortest", sample]);
    await tab("画布 2").click();
    await upload(sample);
    await btn("gallery", assets).waitFor();
    await tab("画布 1").click();
    await choose(0, "参考图", "共享角色");
    await choose(0, "剪辑选片", "gallery");
    const duration = shot(0).getByRole("spinbutton", { name: "计划时长（秒）", exact: true });
    await duration.fill("2.25");
    await duration.press("Enter");
    await story.getByText("0-2.25秒", { exact: true }).waitFor();
    await btn("下移", shot(0)).click();
    await story.getByText("5-7.25秒", { exact: true }).waitFor();
    assert.equal(await shot(1).getByRole("combobox", { name: "剪辑选片" }).locator("option:checked").textContent(), "gallery");
    await btn("创建生图节点", shot(1)).click();
    await btn("创建生图节点", shot(1)).click();
    await btn("创建视频节点", shot(1)).click();
    await btn("返回节点画布", story).click();
    assert.equal(await page.locator(".react-flow__node-imageGen").count(), 2);
    assert.equal(await page.locator(".react-flow__node-videoGen").count(), 1);
    await page.keyboard.press("f");
    await page.locator(".react-flow__node-videoGen .gen-empty").click();
    await btn("上游 1段 1图").waitFor();
    await page.getByRole("button", { name: "故事板", exact: true }).click();
    await btn("移出项目素材 gallery", assets).click();
    await shot(1).getByRole("combobox", { name: "剪辑选片" }).getByText("素材已移出项目").waitFor({ state: "attached" });
    await btn("送入剪辑时间线", story).click();
    await story.getByRole("status").getByText("分镜选中的视频已移出当前项目，请重新选片").waitFor();
    await btn("撤销", assets).click();
    await page.screenshot({ path: join(run, "editing-storyboard.png") });
    await btn("送入剪辑时间线", story).evaluate(button => { button.click(); button.click(); });
    await btn("顺序预演", studio).waitFor();
    await studio.getByText("缺片：远景：码头与白帆", { exact: true }).waitFor();
    await studio.locator(".po-monitor video").waitFor();
    await page.waitForFunction(() => document.querySelector(".po-monitor video")?.readyState >= 2, undefined, { timeout: 60000 });
    await outpoint.fill("1.7");
    await outpoint.press("Tab");
    await inpoint.fill("0.25");
    await inpoint.press("Tab");
    await btn("顺序预演", studio).click();
    await page.waitForFunction(() => {
      const video = document.querySelector(".seq-wrap video");
      return video && !video.paused && video.currentTime > 0.25;
    }, undefined, { timeout: 60000 });
    await btn("关闭", page.locator(".seq-wrap")).click();
    await btn("关闭", studio).click();
    await choose(0, "剪辑选片", "gallery");
    await btn("同步新增镜头到剪辑", story).click();
    await btn("顺序预演", studio).waitFor();
    assert.equal(await studio.getByText("缺片：远景：码头与白帆", { exact: true }).count(), 0);
    const clipTitles = studio.locator(".ds-tl-track.v .ds-tl-clip");
    await clipTitles.first().click();
    await btn("片段后移", studio).click();
    assert.match(await clipTitles.first().getAttribute("title"), /近景：水滴/);
    await btn("片段前移", studio).click();
    assert.match(await clipTitles.first().getAttribute("title"), /远景：码头/);
    const output = join(run, "粗剪验收.webm");
    const download = page.waitForEvent("download", { timeout: 60000 });
    await btn("导出粗剪 WebM", studio).click();
    await (await download).saveAs(output);
    const probe = JSON.parse(execFileSync(process.env.MOMO_QA_FFPROBE ?? "ffprobe", [
      "-v", "error", "-show_entries", "stream=codec_type,width,height:packet=pts_time", "-select_streams", "v:0", "-of", "json", output,
    ], { encoding: "utf8" }));
    assert.ok(probe.streams[0].width > 0 && probe.streams[0].height > 0);
    const lastFrame = Math.max(...probe.packets.map(packet => Number(packet.pts_time)).filter(Number.isFinite));
    assert.ok(lastFrame > 5.9 && lastFrame < 7.2, `预期成片约 6.45 秒，最后一帧 ${lastFrame} 秒`);
    const audio = execFileSync(process.env.MOMO_QA_FFPROBE ?? "ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_type", "-of", "csv=p=0", output], { encoding: "utf8" }).trim();
    assert.equal(audio, "audio");
    const { stderr } = await new Promise((resolve, reject) => {
      const decode = spawn(process.env.MOMO_QA_FFMPEG ?? "ffmpeg", ["-hide_banner", "-xerror", "-i", output, "-map", "0:a:0", "-af", "volumedetect", "-f", "null", "-"],
        { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
      let stderr = "";
      decode.stderr.on("data", chunk => { stderr += chunk; });
      decode.on("error", reject);
      decode.on("close", code => code === 0 ? resolve({ stderr }) : reject(Error(stderr)));
    });
    const measured = Number(stderr.match(/mean_volume:\s+(-?[\d.]+) dB/)?.[1]);
    assert.ok(measured > -40, `成片必须含可解码的原声，实际平均电平 ${measured} dB`);
    await page.screenshot({ path: join(run, "editing-timeline.png") });
    await btn("关闭", studio).click();
    const removed = page.waitForEvent("dialog").then(dialog => dialog.accept());
    await btn("移除镜头", shot(0)).click();
    await removed;
    await story.getByText("0-2.25秒", { exact: true }).waitFor();
    await btn("返回节点画布", story).click();
    const director = page.locator(".react-flow__node-director");
    assert.equal(await director.count(), 1);
    await page.keyboard.press("f");
    await btn("打开剪辑时间线", director).click();
    await btn("顺序预演", studio).waitFor();
    await btn("关闭", studio).click();
    const readStore = async name => {
      const path = `/api/workspace/user%3A${user?.id}/store/${name}.json/v1`;
      if (cloud) return (await cloud.call("GET", path, undefined, user.token)).data.value;
      return page.evaluate(async name => (await import("/src/core/persist.ts")).loadJSON(`${name}.json`, "v1"), name);
    };
    let persisted;
    for (let attempt = 0; attempt < 60; attempt++) {
      persisted = (await readStore("director-projects"))?.projects?.find(project => project.name.endsWith(" · 剪辑"));
      if (persisted?.scenes[0].segments.every(segment => segment.approvedTakeId)) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(persisted);
    const segments = persisted.scenes.flatMap(scene => scene.segments);
    assert.deepEqual(segments.map(item => item.summary), ["远景：码头与白帆", "近景：水滴"]);
    assert.ok(segments.every(item => item.takes.length === 1 && item.durationSec > 1.7));
    assert.equal(persisted.postTimeline.clipOverrides[segments[1].id].inSec, 0.25);
    assert.equal(persisted.postTimeline.clipOverrides[segments[1].id].outSec, 1.7);
    await page.reload({ timeout: 120_000 });
    await projectCard("岚岛短片").click();
    await tab("画布 1").click();
    await btn("打开剪辑时间线", story).click();
    await btn("顺序预演", studio).waitFor();
    assert.ok(await studio.locator(".po-monitor video").count());
    await btn("关闭", studio).click();
    if (cloud) {
      const denied = await cloud.user("cut-outsider");
      assert.equal((await cloud.call("GET", `/api/workspace/user%3A${user.id}/store/director-projects.json/v1`, undefined, denied.token)).status, 403);
    }
    completedEditing = true;
  });
  if (editing && !completedEditing) return;
  await btn("项目").click();
  await btn("新建项目").click();
  await assets.waitFor();
  assert.equal(await btn("共享角色", assets).count(), 0);
  assert.deepEqual(failures, []);
});
