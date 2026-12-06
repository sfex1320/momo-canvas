import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createServer } from "vite";

const cache = resolve("work/build-cache/momo-workbench/browser-test");
const polished = process.argv.includes("--polished");
const remaining = process.argv.includes("--remaining");
const fixtures = resolve("work/agent-runs/momo-workbench");
const evidence = resolve(process.env.MOMO_QA_EVIDENCE
  ?? join(fixtures, remaining ? "browser-remaining" : polished ? "browser-polished" : "browser"));
await mkdir(cache, { recursive: true });
await mkdir(evidence, { recursive: true });
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache, VITE_MOMO_WORKBENCH: "1", VITE_APP_MODE: "desktop", VITE_CLOUD_API_BASE_URL: "" });

const require = createRequire(import.meta.url);
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? "C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules", "playwright"));
const preview = process.argv.includes("--preview");
const origin = preview ? `http://127.0.0.1:${remaining ? 14644 : polished ? 14643 : 14641}` : "http://127.0.0.1:14642";
const originalJob = { id: "wb-qa-original-image", ready: false, posts: 0, queries: 0 };
function originalImageFixture(req, res, next) {
  let value;
  if (req.method === "POST" && req.url === "/v1/images/generations") {
    originalJob.posts++;
    value = { task_id: originalJob.id, status: "queued", status_url: `/workbench-qa-provider/v1/tasks/${originalJob.id}` };
  } else if (req.method === "GET" && req.url === `/v1/tasks/${originalJob.id}`) {
    originalJob.queries++;
    value = { task_id: originalJob.id, status: originalJob.ready ? "done" : "pending", ...(originalJob.ready ? {
      data: [{ b64_json: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jv1sAAAAASUVORK5CYII=" }],
    } : {}) };
  } else return next();
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify(value));
}
const server = preview ? null : await createServer({ cacheDir: join(cache, "vite"),
  plugins: [{ name: "momo-qa-original-image", configureServer(vite) { vite.middlewares.use("/workbench-qa-provider", originalImageFixture); } }],
  server: { host: "127.0.0.1", port: 14642, strictPort: true, watch: null, hmr: false } });
const passed = [];
const errors = [];
let browser, page, failure;
async function check(name, run) {
  await run();
  passed.push(name);
  console.log("PASS " + name);
}
try {
  await server?.listen();
  browser = await chromium.launch({
    executablePath: process.env.MOMO_QA_CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
    downloadsPath: join(cache, "downloads"),
    args: ["--disk-cache-dir=" + join(cache, "chrome-cache")],
  });
  page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  page.setDefaultTimeout(12000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error" && message.text().startsWith("Encountered two children with the same key")) {
      errors.push(message.text());
    }
  });
  await page.route("**/*", route => route.request().url().startsWith(origin + "/") ? route.continue() : route.abort());
  await page.goto(origin, { waitUntil: "domcontentloaded", timeout: 120000 });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const node = page.locator(".react-flow__node-imageGen");
  const selectImage = () => node.locator(".image-result-preview").click({ position: { x: 80, y: 70 } });
  await check("项目页打开海报样例", async () => {
    await button("打开海报样例").waitFor();
    await page.screenshot({ path: join(evidence, "projects.png"), animations: "disabled" });
    await button("打开海报样例").click();
    await node.waitFor();
    await page.locator(".react-flow__edge").first().waitFor();
    const sample = await page.evaluate(async () => {
      const { useBoard } = await import("/src/core/stores/boardStore.ts");
      const board = useBoard.getState();
      const id = board.activeId;
      return { activeId: id, order: [id], boards: { [id]: { meta: board.boards[id].meta, nodes: board.nodes, edges: board.edges } } };
    });
    await writeFile(join(evidence, "poster-project.json"), JSON.stringify(sample, null, 2));
  });
  await check("打开素材侧栏、原生生成参数和结果", async () => {
    await button("素材").click();
    await page.getByRole("complementary", { name: "项目素材" }).waitFor();
    await page.locator(".gen-panel:visible .model-picker").waitFor();
    await page.locator(".gen-panel:visible").getByTitle("生成参数", { exact: true }).click();
    await page.locator(".gd-param-pop:visible").waitFor();
    await page.screenshot({ path: join(evidence, "parameters.png"), animations: "disabled" });
    await page.keyboard.press("Escape");
    await button("结果").click();
    await button("对比版本 2").waitFor();
    assert.deepEqual(errors, []);
    await page.locator(".gallery-dock").waitFor();
    await page.screenshot({ path: join(evidence, "workbench.png"), animations: "disabled" });
  });
  await check("三种主题的工具坞悬浮形状和提示词实体底色", async () => {
    const item = page.locator(".dock-item").first();
    const previous = await page.locator("html").getAttribute("data-theme");
    for (const theme of ["light", "dark", "black"]) {
      await page.locator("html").evaluate((html, value) => { html.dataset.theme = value; }, theme);
      await item.hover();
      const style = await item.evaluate(el => [getComputedStyle(el).borderRadius, getComputedStyle(el).transform]);
      assert.deepEqual(style, ["10px", "none"]);
      const colors = await page.locator(".prompt-node-editor").evaluate(editor => {
        const actual = getComputedStyle(editor).backgroundColor;
        const sample = document.createElement("span");
        editor.append(sample);
        sample.style.backgroundColor = "var(--bg-canvas)";
        const canvas = getComputedStyle(sample).backgroundColor;
        sample.style.backgroundColor = "var(--node-bg)";
        const token = getComputedStyle(sample).backgroundColor;
        sample.remove();
        return { actual, canvas, token };
      });
      assert.match(colors.actual, /^rgb\(\d+, \d+, \d+\)$/);
      assert.equal(colors.actual, colors.token);
      assert.notEqual(colors.actual, colors.canvas);
      await page.screenshot({ path: join(evidence, `hover-${theme}.png`), animations: "disabled" });
    }
    await page.locator("html").evaluate((html, value) => { if (value) html.dataset.theme = value; else delete html.dataset.theme; }, previous);
  });
  await check("生成栏展开和收起保留同一提示词编辑器", async () => {
    const editor = page.locator(".gd-composer .at-edit");
    const before = (await editor.boundingBox()).height;
    await button("展开提示词").click();
    assert.ok((await editor.boundingBox()).height > before * 2);
    await editor.fill("保持海报的留白和标题层级");
    await page.screenshot({ path: join(evidence, "expanded-composer.png"), animations: "disabled" });
    await editor.press("Escape");
    await button("展开提示词").waitFor();
    assert.equal(await editor.innerText(), "保持海报的留白和标题层级");
    await editor.fill("");
  });
  await check("A/B 对比、采用候选后立即导出分层 PSD 与快捷键撤销", async () => {
    await button("对比版本 2").click();
    const dialog = page.getByRole("dialog", { name: "对比版本" });
    await dialog.waitFor();
    await page.screenshot({ path: join(evidence, "comparison.png"), animations: "disabled" });
    await button("采用版本 2").click();
    await page.getByText("图层组 · 2 层", { exact: true }).click({ button: "right", position: { x: 8, y: 8 } });
    const download = page.waitForEvent("download");
    await button("导出分层 PSD").click();
    const psd = await download;
    const { readPsd } = require("ag-psd");
    const data = readPsd(await readFile(await psd.path()), { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true });
    assert.deepEqual([data.width, data.height], [600, 720]);
    assert.deepEqual(data.children.map(layer => layer.name), ["北屿 · 暖色", "北屿 · 青色"]);
    await psd.saveAs(join(evidence, "adopted-layer-group.psd"));
    await button("预览当前成品 2").waitFor();
    await page.locator(".react-flow__pane").click({ position: { x: 420, y: 35 } });
    await page.keyboard.press("Control+z");
    await selectImage();
    await button("预览当前成品 1").waitFor();
  });
  await check("目录授权后按需复制 SVG 到当前素材", async () => {
    const directory = join(cache, "sample-folder");
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, "folder-sample.svg"), '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#ed9956"/></svg>');
    await button("目录").click();
    await page.getByLabel("选择目录文件").setInputFiles(directory);
    await button("复制入库 folder-sample.svg").click();
    await button("当前素材").click();
    await button("folder-sample").waitFor();
  });
  await check("从素材侧栏拖入真实图片节点", async () => {
    const images = page.locator(".react-flow__node-image");
    const before = await images.count();
    await button("folder-sample").dragTo(page.locator(".react-flow__pane"), { targetPosition: { x: 370, y: 70 } });
    await page.waitForFunction(expected => document.querySelectorAll(".react-flow__node-image").length === expected, before + 1);
    await page.keyboard.press("Control+z");
    await page.waitForFunction(expected => document.querySelectorAll(".react-flow__node-image").length === expected, before);
  });
  await check("导入新版素材保留原件和版本关系", async () => {
    await button("folder-sample").hover();
    await button("导入新版 folder-sample").click();
    await page.getByLabel("选择素材新版").setInputFiles({
      name: "folder-revision.svg", mimeType: "image/svg+xml",
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#41726d"/></svg>'),
    });
    await button("folder-revision").waitFor();
    await button("folder-sample").waitFor();
    await page.locator(".wb-asset-card").filter({ has: button("folder-revision") }).getByRole("button", { name: "上一版", exact: true }).waitFor();
  });
  await check("视觉预设添加、连线及撤销", async () => {
    const edge = page.locator(".react-flow__edge");
    await selectImage();
    const before = await edge.count();
    await button("预设").click();
    await button("瑞士网格").first().click();
    await page.locator(".react-flow__node-stylePreset").waitFor();
    assert.equal(await edge.count(), before + 1);
    await page.keyboard.press("Control+z");
    await page.locator(".react-flow__node-stylePreset").waitFor({ state: "detached" });
  });
  await check("新版工作台从首页回到原画布，保留节点和连线", async () => {
    await page.locator(".workbench-titlebar").getByRole("button", { name: "项目", exact: true }).click();
    await page.locator(".workbench-titlebar .btab").filter({ hasText: "北屿 · 品牌展览海报" }).click();
    await node.waitFor();
    await page.locator(".react-flow__edge").first().waitFor();
  });
  await check("刷新后重新打开已保存的样例", async () => {
    await page.reload({ waitUntil: "domcontentloaded", timeout: 120000 });
    await button("打开海报样例").click();
    await node.waitFor();
    await page.locator(".react-flow__edge").first().waitFor();
  });
  await check("新版工作台使用原有出口保存 SVG 和分层 PSD", async () => {
    await page.locator(".wb-nav > span").click();
    await page.keyboard.press("f");
    await selectImage();
    const svgEvent = page.waitForEvent("download");
    await node.getByTitle("保存到本地", { exact: true }).click();
    const svg = await svgEvent;
    assert.match(svg.suggestedFilename(), /\.svg$/);
    assert.match(await readFile(await svg.path(), "utf8"), /<svg[\s>]/);
    const exportName = "workbench-poster";
    await svg.saveAs(join(evidence, exportName + ".svg"));
    await page.locator(".react-flow__node-group").click({ button: "right", position: { x: 20, y: 18 } });
    const psdEvent = page.waitForEvent("download");
    await page.getByText("导出分层 PSD", { exact: true }).click();
    const psd = await psdEvent;
    assert.match(psd.suggestedFilename(), /\.psd$/);
    const bytes = await readFile(await psd.path());
    assert.equal(bytes.subarray(0, 4).toString(), "8BPS");
    const { readPsd } = require("ag-psd");
    const data = readPsd(bytes, { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true });
    assert.equal(data.children.length, 2);
    await psd.saveAs(join(evidence, exportName + ".psd"));
  });
  await check("测试生图通过真实运行器写回节点、生成记录及资产库", async () => {
    await selectImage();
    await page.locator(".gen-panel:visible .model-picker").filter({ hasText: "测试生图" }).waitFor();
    await page.locator(".gen-panel:visible .gd-send").click();
    await node.getByText("测试", { exact: true }).waitFor({ timeout: 60000 });
    if (!(await page.locator(".gallery-dock").isVisible())) await button("结果").click();
    await page.locator(".gallery-dock .g-item").first().waitFor();
    const count = await page.locator(".gallery-dock .g-item").count();
    assert.ok(count >= 1);
    if (!(await page.getByRole("complementary", { name: "项目素材" }).isVisible())) await button("素材").click();
    await page.getByRole("complementary", { name: "项目素材" }).getByText("测试", { exact: true }).first().waitFor({ timeout: 60000 });
  });
  await check("提示词二维拖动、保存及送入创作助手草稿", async () => {
    await button("关闭素材侧栏").click();
    await button("关闭结果区").click();
    await page.locator(".wb-nav > span").click();
    await page.keyboard.press("f");
    const prompt = page.locator(".react-flow__node-prompt");
    await prompt.press("Enter");
    const handle = button("调整提示词框大小");
    await handle.waitFor();
    await handle.hover();
    const before = await prompt.boundingBox();
    const corner = await handle.boundingBox();
    await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
    await page.mouse.down();
    await page.mouse.move(corner.x + 72, corner.y + 60, { steps: 8 });
    await page.mouse.up();
    const after = await prompt.boundingBox();
    assert.ok(after.width > before.width + 30 && after.height > before.height + 30);
    const agentToggle = page.getByTitle(/^创作助手/).first();
    await agentToggle.click();
    const draft = page.locator(".ag-compose textarea");
    await draft.fill("按品牌要求整理");
    await button("引用所选提示词").click();
    assert.match(await draft.inputValue(), /^按品牌要求整理\s+北屿设计展/);
    await page.getByTitle(/^收起创作助手/).first().click();
  });
  await check("640px 窄窗的素材和结果入口可切换", async () => {
    await page.setViewportSize({ width: 640, height: 800 });
    const assets = page.getByRole("complementary", { name: "项目素材" });
    const results = page.locator(".gallery-dock");
    if (await assets.isVisible()) await button("关闭素材侧栏").click();
    await button("素材").click();
    await assets.waitFor();
    await results.waitFor({ state: "hidden" });
    await button("结果").click();
    await results.waitFor();
    await assets.waitFor({ state: "hidden" });
    await page.screenshot({ path: join(evidence, "narrow.png"), animations: "disabled" });
  });
  await check("重开工程保留提示词框宽高", async () => {
    const savedSize = await page.evaluate(async () => {
      const { loadJSON } = await import("/src/core/persist.ts");
      for (let attempt = 0; attempt < 50; attempt++) {
        const saved = await loadJSON("boards.json", "v1");
        const data = saved?.boards[saved.activeId]?.nodes.find(node => node.type === "prompt")?.data;
        if (data?.editorWidth > 290 && data?.editorHeight > 134) return [data.editorWidth, data.editorHeight];
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      return null;
    });
    assert.ok(savedSize, "尺寸必须已由正常的画布保存流程写入");
    await page.setViewportSize({ width: 1440, height: 940 });
    await page.reload({ waitUntil: "domcontentloaded", timeout: 120000 });
    await button("打开海报样例").click();
    const shell = page.locator(".react-flow__node-prompt .mnode");
    await shell.waitFor();
    assert.equal(await shell.evaluate(el => parseFloat(el.style.width)), savedSize[0]);
    assert.equal(await shell.locator(".at-edit").evaluate(el => parseFloat(el.style.height)), savedSize[1]);
  });
  if (remaining) {
    await check("目录原件重定位校验字节，拒绝不同内容", async () => {
      await button("素材").click();
      await button("目录").click();
      await page.getByText("folder-sample.svg", { exact: true }).waitFor();
      const previous = await readFile(join(cache, "sample-folder", "folder-sample.svg"));
      const choose = async (buffer, name) => {
        await button("重新定位 folder-sample").click();
        await page.getByLabel("选择原件").setInputFiles({ name, mimeType: "image/svg+xml", buffer });
      };
      await choose(Buffer.from("<svg/>"), "other.svg");
      await page.getByText("文件内容与原件不同", { exact: false }).waitFor();
      await choose(previous, "relocated.svg");
      await page.getByText("relocated.svg", { exact: true }).waitFor();
    });
    await check("创作助手 Skill 预览后加入草稿，取消不改原文", async () => {
      await page.getByTitle(/^创作助手/).first().click();
      const draft = page.locator(".ag-compose textarea");
      await draft.fill("已有创作草稿");
      await page.locator(".ag-compose").getByRole("button", { name: "应用 Skill", exact: true }).click();
      await page.getByRole("button", { name: /商业海报与延展/ }).click();
      await button("预览本次 Skill").click();
      await page.getByLabel("Skill 本次指令").waitFor();
      assert.equal(await draft.inputValue(), "已有创作草稿");
      await button("加入草稿").click();
      assert.match(await draft.inputValue(), /^已有创作草稿[\s\S]*商业海报与延展/);
    });
    await check("成品入库中断，刷新后只续接剩余成品", async () => {
      await page.getByTitle(/^收起创作助手/).first().click();
      await button("关闭素材侧栏").click();
      await selectImage();
      await button("结果").click();
      await page.evaluate(async () => {
        const { useAssets } = await import("/src/core/stores/assetStore.ts");
        const original = useAssets.getState().collect;
        useAssets.setState({ collect: (input, guard) => {
          if (input.group?.groupSlot === "result:1") return Promise.reject(new Error("测试夹具：第二张的入库故障"));
          return original(input, guard);
        } });
      });
      await page.locator(".gen-panel:visible .gd-send").click();
      const before = async page => page.evaluate(async () => {
        const { loadJSON } = await import("/src/core/persist.ts");
        const board = await loadJSON("boards.json", "v1");
        const asset = await loadJSON("assets.json", "v1");
        const node = board?.boards[board.activeId]?.nodes.find(node => node.type === "imageGen");
        const receipt = node?.data.workbenchDelivery;
        return { receipt, history: node?.data.history?.length, assets: asset?.items.filter(item => item.groupId === receipt?.id).map(item => [item.id, item.groupSlot]) };
      });
      await page.getByText("成品已返回。可在结果区继续入库。", { exact: true }).waitFor();
      const interrupted = await before(page);
      assert.equal(interrupted.receipt.delivered, undefined);
      assert.equal(interrupted.assets.length, 1);
      await page.reload({ waitUntil: "domcontentloaded", timeout: 120000 });
      await button("打开海报样例").click();
      await selectImage();
      await button("结果").click();
      await button("继续入库").click();
      await page.getByText("已将原成品入库", { exact: true }).waitFor();
      const completed = await before(page);
      assert.equal(completed.receipt.id, interrupted.receipt.id);
      assert.equal(completed.receipt.delivered, true);
      assert.equal(completed.history, interrupted.history);
      assert.equal(completed.assets.length, 2);
      assert.deepEqual(completed.assets.find(([, slot]) => slot === "result:0"), interrupted.assets[0]);
    });
    await check("项目品牌保存、预设预览和三种画幅草稿", async () => {
      await button("素材").click();
      await button("预设").click();
      await button("预览 瑞士网格").click();
      await page.getByText(/Swiss graphic design poster/).waitFor();
      await page.getByText("项目品牌规范", { exact: true }).click();
      await page.getByLabel("品牌名称").fill("北屿");
      await page.getByLabel("品牌色与角色").fill("主色 #267073\n辅色 #B74836");
      await page.getByLabel("应用于本项目后续新图").check();
      await button("保存品牌规范").click();
      await page.getByText("项目品牌规范 · 已启用", { exact: true }).waitFor();
      await button("瑞士网格").click();
      await button("创建多画幅草稿").click();
      const drafts = await page.evaluate(async () => {
        const { useBoard, flushBoards } = await import("/src/core/stores/boardStore.ts");
        const { loadJSON } = await import("/src/core/persist.ts");
        await flushBoards();
        const state = useBoard.getState();
        const nodes = state.nodes.filter(node => node.type === "imageGen" && / · (1:1|4:5|16:9)$/.test(node.data.name ?? ""));
        return { nodes: nodes.map(node => ({ id: node.id, aspect: node.data.aspect, results: node.data.results?.length ?? 0,
          inputs: state.edges.filter(edge => edge.target === node.id).length })), brand: (await loadJSON("design-kits.json", "v1"))?.[state.activeId] };
      });
      assert.deepEqual(drafts.nodes.map(node => node.aspect), ["1:1", "4:5", "16:9"]);
      assert.ok(drafts.nodes.every(node => !node.results && node.inputs === 2));
      assert.equal(drafts.brand.name, "北屿");
      assert.equal(drafts.brand.enabled, true);
      const material = await page.evaluate(async ids => {
        const { runCurrentNode } = await import("/src/core/runner.ts");
        const { useBoard } = await import("/src/core/stores/boardStore.ts");
        const { finishWorkbenchImageDelivery } = await import("/src/core/workbenchImageDelivery.ts");
        const boardId = useBoard.getState().activeId;
        const results = [];
        for (const id of ids) {
          await runCurrentNode(id);
          await finishWorkbenchImageDelivery(boardId, id);
          const data = useBoard.getState().nodes.find(node => node.id === id).data;
          const thumbnail = new Image();
          thumbnail.src = data.results[0];
          await thumbnail.decode();
          results.push({ width: thumbnail.naturalWidth, height: thumbnail.naturalHeight, aspect: data.aspect, receipt: data.workbenchDelivery.gen.visualDesign });
        }
        return results;
      }, drafts.nodes.map(node => node.id));
      for (const result of material) {
        const [width, height] = result.aspect.split(":").map(Number);
        assert.ok(Math.abs(result.width / result.height - width / height) < 0.025);
        assert.equal(result.receipt.brand.name, "北屿");
        assert.equal(result.receipt.presets[0].version, 1);
      }
      await writeFile(join(evidence, "multi-aspect.json"), JSON.stringify(material, null, 2));
    });
    await check("视频素材进入真实导演台时间线并可预演", async () => {
      const directory = join(cache, "timeline-folder");
      await mkdir(directory, { recursive: true });
      await copyFile(join(fixtures, "timeline-fixture.webm"), join(directory, "timeline-fixture.webm"));
      await button("目录").click();
      await page.getByLabel("选择目录文件").setInputFiles(directory);
      await button("复制入库 timeline-fixture.webm").click();
      await button("当前素材").click();
      await button("送入后期 timeline-fixture").click();
      await button("加入并打开时间线").click();
      await page.getByRole("button", { name: "顺序预演", exact: true }).waitFor();
      assert.equal(await page.getByRole("button", { name: "顺序预演", exact: true }).isEnabled(), true);
      await page.screenshot({ path: join(evidence, "timeline.png"), animations: "disabled" });
      await button("顺序预演").click();
      await page.waitForFunction(() => document.querySelector(".seq-wrap video")?.currentTime > 0.1);
      await page.locator(".seq-wrap").getByRole("button", { name: "关闭", exact: true }).click();
      const project = await page.evaluate(async () => {
        const { loadJSON } = await import("/src/core/persist.ts");
        return (await loadJSON("director-projects.json", "v1"))?.projects.find(item => item.studioUi.station === "post");
      });
      assert.ok(Math.abs(project.scenes[0].segments[0].durationSec - 1.25) < 0.03);
      assert.equal(project.scenes[0].segments[0].takes[0].status, "done");
      await writeFile(join(evidence, "director-project.json"), JSON.stringify(project, null, 2));
    });
    if (server) await check("本地模型断线后按原编号只查询，不重复提交", async () => {
      await page.reload({ waitUntil: "domcontentloaded", timeout: 120000 });
      await button("打开海报样例").click();
      const sourceId = await page.evaluate(async origin => {
        const { useBoard, flushBoards } = await import("/src/core/stores/boardStore.ts");
        const { useSettings } = await import("/src/core/stores/settingsStore.ts");
        useSettings.getState().upsertProvider({ id: "workbench-qa-provider", name: "原任务恢复夹具", baseUrl: origin + "/workbench-qa-provider/v1", apiKey: "qa-fixture",
          models: { image: { protocol: "openai", models: ["qa-image"], enabled: true } } });
        const board = useBoard.getState();
        const source = board.nodes.find(node => node.type === "imageGen" && node.data.name === "海报 · 版式探索");
        board.updateData(source.id, { modelId: "workbench-qa-provider::qa-image", count: 1, lang: "zh" });
        board.onNodesChange(board.nodes.map(node => ({ type: "select", id: node.id, selected: node.id === source.id })));
        await flushBoards();
        return source.id;
      }, origin);
      await page.locator(".gen-panel:visible .model-picker").filter({ hasText: "qa-image" }).waitFor();
      await page.locator(".gen-panel:visible .gd-send").click();
      const savedReceipt = await page.evaluate(async ({ sourceId, jobId }) => {
        const { loadJSON } = await import("/src/core/persist.ts");
        for (let attempt = 0; attempt < 80; attempt++) {
          const state = await loadJSON("boards.json", "v1");
          const remote = state.boards[state.activeId].nodes.find(node => node.id === sourceId)?.data.workbenchRemote;
          if (remote?.job?.id === jobId) return remote;
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      }, { sourceId, jobId: originalJob.id });
      if (!savedReceipt) {
        const diagnostic = await page.evaluate(async sourceId => {
          const { useBoard } = await import("/src/core/stores/boardStore.ts");
          const { status, error, workbenchRemote } = useBoard.getState().nodes.find(node => node.id === sourceId).data;
          return { status, error, workbenchRemote };
        }, sourceId);
        console.info("本地原任务夹具", JSON.stringify({ posts: originalJob.posts, queries: originalJob.queries, diagnostic }));
      }
      assert.equal(savedReceipt?.nodeId, sourceId, "刷新前必须有实际落盘的原任务编号");
      await page.reload({ waitUntil: "domcontentloaded", timeout: 120000 });
      await button("打开海报样例").click();
      await page.locator(`.react-flow__node[data-id="${sourceId}"] .image-result-preview`).click({ position: { x: 50, y: 45 } });
      await button("结果").click();
      await button("查询原任务").click();
      await page.getByText("原任务仍在生成，稍后可再次查询。", { exact: true }).waitFor();
      originalJob.ready = true;
      await button("查询原任务").click();
      await page.getByText("已找回并入库原成品。", { exact: true }).waitFor();
      assert.equal(originalJob.posts, 1);
      assert.ok(originalJob.queries >= 2);
      await page.getByText("历次生成", { exact: true }).click();
      await page.locator(".wb-history-button").first().click();
      await page.getByRole("dialog", { name: "对比版本" }).waitFor();
      await button("恢复历史成品与参数").click();
      await button("对比版本 2").waitFor();
      await page.keyboard.press("Control+z");
      await button("对比版本 2").waitFor({ state: "hidden" });
    });
  }
  assert.deepEqual(errors, []);
} catch (error) {
  failure = String(error.stack ?? error);
  if (page) await page.screenshot({ path: join(evidence, "failure.png") }).catch(() => {});
  console.error(failure);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await server?.close();
  await writeFile(join(evidence, "result.json"), JSON.stringify({ origin, passed, errors, failure }, null, 2));
}
