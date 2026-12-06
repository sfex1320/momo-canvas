import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createServer } from "vite";

const cache = resolve("work/build-cache/momo-workbench/feedback");
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? "work/agent-runs/momo-workbench/feedback");
await Promise.all([cache, evidence].map(path => mkdir(path, { recursive: true })));
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache, VITE_MOMO_WORKBENCH: "1", VITE_APP_MODE: "desktop", VITE_CLOUD_API_BASE_URL: "" });
const require = createRequire(import.meta.url);
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? "C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules", "playwright"));
const url = "http://127.0.0.1:14652/";
const server = await createServer({ cacheDir: join(cache, "vite"), server: { host: "127.0.0.1", port: 14652, strictPort: true, watch: null, hmr: false } });
let browser, page;
const passed = [], errors = [];
async function check(name, body) { await body(); passed.push(name); console.log(`PASS ${name}`); }
const button = name => page.getByRole("button", { name, exact: true });
const titlebar = () => page.locator(".workbench-titlebar");
const goHome = () => titlebar().getByRole("button", { name: "项目", exact: true }).click();
const capture = name => page.screenshot({ path: join(evidence, name + ".png"), animations: "disabled" });
const fit = async () => { await titlebar().locator(".wb-nav > span").click(); await page.keyboard.press("f"); };
const boardState = () => page.evaluate(async () => {
  const { useBoard } = await import("/src/core/stores/boardStore.ts");
  const state = useBoard.getState();
  return { id: state.activeId, nodes: state.nodes, edges: state.edges };
});
try {
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.MOMO_QA_CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
    args: ["--enable-unsafe-swiftshader", "--disk-cache-dir=" + join(cache, "chrome-cache")] });
  page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  page.setDefaultTimeout(15_000);
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => route.request().url().startsWith(url) ? route.continue() : route.abort());
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 120_000 });

  await check("启动等待实际加载，黑洞带光融合，LOGO 淡出与水纹同步", async () => {
    const startup = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: "no-preference" });
    let release;
    const requestHeld = new Promise(resolve => { release = resolve; });
    await startup.route("**/src/main.tsx", async route => { await requestHeld; await route.continue(); });
    try {
      await startup.goto(url, { waitUntil: "commit", timeout: 120_000 });
      const loading = startup.locator("#momo-splash-cv");
      await loading.waitFor();
      await startup.waitForFunction(() => Number(document.querySelector("#momo-splash")?.style.getPropertyValue("--brand-opacity")) > .95);
      await startup.waitForTimeout(1950); // Hold startup long enough to detect a timed transition before readiness.
      assert.equal(await startup.locator("#momo-splash").evaluate(el => el.style.getPropertyValue("--merge")), "0");
      assert.equal(await startup.locator("#momo-splash").getAttribute("data-phase"), "loading");
      assert.equal(await startup.locator("#momo-splash-message").textContent(), "正在加载工作台…");
      await startup.screenshot({ path: join(evidence, "splash-aurora.png"), timeout: 3000 });
      assert.equal(await startup.locator("#momo-splash.is-revealing").count(), 0);
      release();
      await startup.locator('#momo-splash[data-phase="absorbing"]').waitFor();
      const convergence = startup.locator('#momo-splash[data-phase="converging"]');
      await convergence.locator('#momo-splash-volume:visible, .momo-splash-nucleus:visible').waitFor();
      const centralLogo = startup.locator('#momo-splash[data-phase="centered"] .momo-splash-logo');
      await centralLogo.waitFor();
      const logoBounds = await centralLogo.boundingBox();
      assert.ok(Math.abs(logoBounds.x + logoBounds.width / 2 - 640) < 1);
      assert.equal(await startup.locator(".momo-splash-copy").isHidden(), true);
      assert.equal(await startup.locator(".momo-splash-nucleus").isHidden(), true);
      await startup.waitForFunction(() => {
        const splash = document.querySelector("#momo-splash.is-revealing");
        const opacity = Number(splash?.style.getPropertyValue("--brand-opacity"));
        return opacity > .1 && opacity < .9;
      });
      await startup.getByRole("button", { name: "打开海报样例" }).waitFor();
      await loading.waitFor({ state: "detached" });
    } finally {
      release();
      await startup.close();
    }
  });

  await check("首页样板 4 秒轮换，交互暂停，固定同一画框", async () => {
    const cover = page.locator(".wb-sample-art");
    const height = (await cover.boundingBox()).height;
    await page.mouse.move(4, 4);
    await page.getByRole("button", { name: "切换到图片生成", pressed: true }).waitFor({ timeout: 6200 });
    assert.ok(Math.abs((await cover.boundingBox()).height - height) < 0.5, "样板切换时展示框高度需保持稳定");
    await cover.hover();
    await page.waitForTimeout(4200);
    assert.equal(await button("切换到图片生成").getAttribute("aria-pressed"), "true");
    await button("切换到品牌海报").click();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.mouse.move(4, 4);
  });

  await check("单一新版工作台，首页引导和画布标签仍打开原工程", async () => {
    await button("新手引导").click();
    await page.getByText("选一份样板开始", { exact: true }).waitFor();
    assert.equal(await titlebar().getByRole("button", { name: "项目", exact: true }).count(), 0);
    await capture("projects");
    await button("打开海报样例").click();
    await page.getByText("添加素材", { exact: true }).waitFor();
    await button("下一步，看结果").click();
    await page.getByText("对比成品", { exact: true }).waitFor();
    await button("下一步，导出").click();
    await page.getByText("导出作品", { exact: true }).waitFor();
    await button("完成引导").click();
    await button("关闭结果区").click();
    assert.equal(await button("素材").count(), 1);
    assert.equal(await button("结果").count(), 1);
    assert.equal(await titlebar().locator(".wb-nav").count(), 1);
    const first = await boardState();
    assert.equal(await button("经典画布").count(), 0);
    assert.equal(await button("试验工作台").count(), 0);
    await goHome();
    await titlebar().locator(".btab").filter({ hasText: "北屿 · 品牌展览海报" }).click();
    await page.locator(".wb-workbench.wb-workbench .react-flow__edge").first().waitFor();
    assert.equal((await boardState()).id, first.id);
  });

  await check("首页封面是实物素材，样板带成品，关闭的画布可回开", async () => {
    for (const project of [{ action: "使用商品主图样板", type: "imageGen" }, { action: "使用人物设定样板", type: "imageGen" }, { action: "使用视频分镜样板", type: "videoGen" }]) {
      await goHome();
      await button(project.action.includes("商品") ? "切换到图片生成" : project.action.includes("人物") ? "人物设计" : "视频生成").click();
      const cover = page.locator(".wb-sample-art img");
      await cover.waitFor();
      assert.ok(await cover.evaluate(img => img.decode().then(() => img.naturalWidth >= 960)));
      await capture(project.action.includes("商品") ? "sample-product" : project.action.includes("人物") ? "sample-character" : "sample-video");
      await button(project.action).click();
      const preview = page.locator(`.react-flow__node-${project.type} .image-result-preview`);
      await preview.waitFor();
      const board = await boardState();
      assert.equal(board.edges.length, project.type === "videoGen" ? 2 : 3);
      assert.ok(board.nodes.some(node => node.type === "prompt" && node.data.text));
      const output = board.nodes.find(node => node.type === project.type);
      assert.equal(output.data.status, "done");
      if (project.type === "videoGen") {
        assert.match(output.data.resultUrl, /^\/workbench-samples\/gallery\.mp4$/);
        if (!await page.locator(".gallery-dock").isVisible()) await button("结果").click();
        await button("播放视频成品").click();
        await page.waitForFunction(() => document.querySelector(".lightbox video")?.currentTime >= 0.2);
        assert.equal(await page.locator(".lightbox video").evaluate(video => video.duration), 5);
        await capture("sample-video-playback");
        await page.keyboard.press("Escape");
        await button("关闭结果区").click();
        await preview.hover();
        const savedVideo = page.waitForEvent("download");
        await page.locator(".react-flow__node-videoGen").getByTitle("保存到本地", { exact: true }).click();
        const download = await savedVideo;
        assert.match(download.suggestedFilename(), /\.mp4$/);
        assert.deepEqual(await readFile(await download.path()), await readFile("public/workbench-samples/gallery.mp4"));
      } else {
        assert.match(output.data.results[0], /^data:image\/webp;/);
      }
    }
    const video = await boardState();
    await fit();
    await page.locator(".react-flow__node-videoGen .image-result-preview").click({ position: { x: 45, y: 35 } });
    await button("节奏").click();
    await page.getByRole("dialog", { name: "节奏" }).getByRole("button", { name: /缓起缓收/ }).click();
    await button("机位").click();
    await page.getByRole("dialog", { name: "机位" }).getByRole("button", { name: /人眼平视/ }).click();
    assert.deepEqual((await boardState()).nodes.find(node => node.type === "videoGen").data.creativeContext.presets.map(item => item.name), ["缓起缓收", "人眼平视"]);
    await titlebar().locator(".btab.on .bt-close").click();
    await goHome();
    await button("画布历史").click();
    await page.getByRole("region", { name: "画布历史" }).getByRole("button", { name: "展览开场 · 视频分镜", exact: true }).click();
    assert.equal((await boardState()).id, video.id);
    await goHome();
    await page.getByRole("region", { name: "最近项目" }).getByRole("button", { name: "北屿 · 品牌展览海报", exact: true }).locator("img").waitFor();
    await button("打开海报样例").click();
  });

  await check("空媒体节点可拖动且仍能点击导入，端口从邻近区域激活", async () => {
    for (const media of [{ name: "图片", type: "image" }, { name: "视频", type: "video" }]) {
      await page.locator(".dock").getByRole("button", { name: media.name, exact: true }).click();
      await fit();
      const surface = page.locator(`.react-flow__node-${media.type} [data-node-drag-surface]`);
      await surface.hover({ position: { x: 24, y: 24 } });
      const id = await surface.evaluate(element => element.closest(".react-flow__node").dataset.id);
      const before = (await boardState()).nodes.find(node => node.id === id).position;
      const rect = await surface.boundingBox();
      await page.mouse.move(rect.x + 24, rect.y + 24);
      await page.mouse.down();
      await page.mouse.move(rect.x + 109, rect.y + 62, { steps: 9 });
      await page.mouse.up();
      assert.notDeepEqual((await boardState()).nodes.find(node => node.id === id).position, before, `${media.name}空节点应能移动`);
      await fit();
      const [chooser] = await Promise.all([page.waitForEvent("filechooser", { timeout: 15_000 }), surface.click({ position: { x: 14, y: 14 } })]);
      assert.ok(chooser);
      const handle = page.locator(`[data-id="${id}"] .port.source`);
      const port = await handle.boundingBox();
      await page.mouse.move(port.x + port.width / 2 + 39, port.y + port.height / 2);
      await handle.locator("xpath=self::*[contains(@class,'port-near')]").waitFor();
      assert.equal(await handle.evaluate(element => getComputedStyle(element, "::before").width), "18px");
    }
  });

  await check("未碰到端口也能在新增的吸附范围内连线", async () => {
    await fit();
    const board = await boardState();
    const image = board.nodes.find(node => node.type === "image" && !node.data.src);
    const generation = board.nodes.find(node => node.type === "imageGen");
    const start = page.locator(`[data-id="${image.id}"] .port.source`);
    const end = page.locator(`[data-id="${generation.id}"] .port.target`);
    await start.hover();
    const center = box => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
    const origin = center(await start.boundingBox());
    const destination = center(await end.boundingBox());
    const zoom = await page.locator(".react-flow__viewport").evaluate(v => new DOMMatrix(getComputedStyle(v).transform).a);
    await page.mouse.move(origin.x, origin.y);
    await page.mouse.down();
    await page.mouse.move(destination.x - zoom * 55, destination.y + zoom * 76, { steps: 18 });
    await page.mouse.up();
    assert.ok((await boardState()).edges.some(edge => edge.source === image.id && edge.target === generation.id));
    await page.keyboard.press("Control+z");
    assert.ok(!(await boardState()).edges.some(edge => edge.source === image.id && edge.target === generation.id));
  });

  await check("提示词有实体底色，只统计文字，节点和助手保留技能条", async () => {
    await fit();
    const node = page.locator(".react-flow__node-prompt").first();
    await node.press("Enter");
    const editor = node.locator(".at-edit");
    await editor.fill("　，Hello\n北屿 A1！");
    assert.equal(await node.locator(".ta-count").innerText(), "9 字");
    const surface = node.locator(".prompt-node-editor");
    const background = await surface.evaluate(element => getComputedStyle(element).backgroundColor);
    assert.match(background, /^rgb\(\d+, \d+, \d+\)$/, "提示词输入区需要实体底色");
    assert.notEqual(background, await page.locator(".react-flow__pane").evaluate(element => getComputedStyle(element).backgroundColor));
    await node.getByRole("button", { name: "应用 Skill", exact: true }).click();
    const skill = page.locator(".ag-skill-card").first().getByRole("button", { name: /^预览 / });
    await skill.click();
    const fields = page.locator(".ag-skill-fields input[placeholder]");
    for (const input of await fields.all()) { if (!await input.inputValue() && (await input.getAttribute("type")) !== "number") await input.fill("北屿设计展"); }
    await button("预览本次 Skill").click();
    await button("应用到提示词").click();
    await node.getByLabel("已应用的 Skills").waitFor();
    assert.equal((await boardState()).nodes.find(item => item.type === "prompt").data.appliedSkills.length, 1);
    await page.getByTitle(/^创作助手/).first().click();
    await page.locator(".ag-compose").waitFor();
    await page.locator(".ag-compose textarea").fill("【任务 Skill · 品牌规范 · 1.0】\n沿用品牌主色。");
    await page.locator(".ag-compose .applied-skills").getByText("品牌规范", { exact: true }).waitFor();
    await page.getByTitle(/^收起创作助手/).first().click();
    await capture("prompt-skills");
  });

  await check("生成栏应用构图、配色、影视指导，并可接入外部预设提示词", async () => {
    await fit();
    await page.locator(".react-flow__node-imageGen .image-result-preview").click({ position: { x: 60, y: 50 } });
    const creative = await page.locator(".gd-composer-head .gc-tools").boundingBox();
    const actions = await page.locator(".gd-composer-head .gd-side").boundingBox();
    assert.ok(actions.x > creative.x && Math.abs(actions.y - creative.y) < 8);
    const editor = page.locator(".gd-composer .at-edit");
    const originalHeight = (await editor.boundingBox()).height;
    await button("展开提示词").click();
    assert.ok((await editor.boundingBox()).height > originalHeight + 60);
    await button("收起提示词").click();
    await button("构图").click();
    await capture("composition");
    await page.getByRole("dialog", { name: "构图" }).getByRole("button", { name: /三分构图/ }).click();
    await button("配色").click();
    await button("新建配色").click();
    await page.locator(".gc-custom").getByLabel("名称").fill("北屿定制色");
    await page.locator(".gc-custom").getByLabel("色值").fill("#267073 #ecf0de");
    await button("保存到本项目").click();
    await page.getByRole("dialog", { name: "配色" }).getByRole("button", { name: /北屿定制色/ }).click();
    await button("影视指导").click();
    await button("预设提示词").click();
    await page.getByRole("dialog", { name: "预设提示词" }).getByRole("button", { name: /品牌海报层级/ }).click();
    const board = await boardState();
    const generation = board.nodes.find(node => node.type === "imageGen");
    assert.equal(generation.data.creativeContext.filmGuide, true);
    assert.deepEqual(generation.data.creativeContext.presets.map(item => item.name), ["三分构图", "北屿定制色"]);
    assert.ok(board.edges.some(edge => edge.target === generation.id && board.nodes.find(node => node.id === edge.source)?.data.name === "品牌海报层级"));
    await fit();
    await page.locator(`.react-flow__node[data-id="${generation.id}"] .image-result-preview`).click({ position: { x: 60, y: 60 } });
    await page.locator(".gen-panel .gd-send").click();
    const deadline = Date.now() + 30_000;
    let receipt;
    while (Date.now() < deadline) {
      receipt = (await boardState()).nodes.find(node => node.id === generation.id).data.workbenchDelivery;
      if (receipt?.delivered) break;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    assert.equal(receipt?.delivered, true);
    assert.match(receipt.prompt, /以单一主视觉建立焦点/);
    assert.match(receipt.prompt, /#267073/);
    assert.match(receipt.prompt, /三分交点/);
    assert.match(receipt.prompt, /统一视线和光向/);
  });

  await check("未选中可悬浮使用工具，选段生成只发送原区间，确认替换并可撤销", async () => {
    await fit();
    const node = page.locator(".react-flow__node-prompt").filter({ hasText: "创作简报" }).first();
    const editor = node.locator(".at-edit");
    await editor.hover();
    await node.getByRole("button", { name: "应用 Skill", exact: true }).waitFor();
    assert.equal(await node.locator(".mnode-toolbar").evaluate(el => getComputedStyle(el).pointerEvents), "auto");
    const original = "保留这一段构图。\n保留这一段构图。\n末尾保留。";
    await editor.fill(original);
    const requests = [];
    await page.route("**/qa/chat/completions", async route => {
      requests.push(route.request().postDataJSON());
      await route.fulfill({
        contentType: "text/event-stream",
        body: 'data: {"choices":[{"delta":{"content":"第二段改成斜向构图。"}}]}\n\ndata: [DONE]\n\n',
      });
    });
    await page.evaluate(async () => {
      const { useSettings } = await import("/src/core/stores/settingsStore.ts");
      const state = useSettings.getState();
      const models = state.settings.models;
      state.update("models", { ...models, defaults: { ...models.defaults, chat: "qa-text::qa-chat" },
        providers: [...models.providers, { id: "qa-text", name: "提示词测试", baseUrl: location.origin + "/qa", apiKey: "fixture",
          models: { chat: { protocol: "openai", models: ["qa-chat"] } } }] });
    });
    await editor.evaluate(el => {
      const line = [...el.childNodes].flatMap(child => child.nodeType === Node.TEXT_NODE ? [child] : [...child.childNodes])
        .filter(child => child.nodeType === Node.TEXT_NODE && child.textContent.includes("保留这一段构图。"));
      const range = document.createRange();
      if (line.length === 1) {
        const start = line[0].textContent.lastIndexOf("保留这一段构图。");
        range.setStart(line[0], start);
        range.setEnd(line[0], start + "保留这一段构图。".length);
      } else range.selectNodeContents(line[1]);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    });
    await node.getByRole("button", { name: "工具", exact: true }).click();
    await page.getByText("文字工具仅调整选段", { exact: true }).waitFor();
    await button("优化扩写").click();
    await page.getByRole("dialog", { name: "审阅选段优化" }).waitFor();
    const id = await node.getAttribute("data-id");
    const read = async () => (await boardState()).nodes.find(item => item.id === id).data.text;
    assert.equal(await read(), original);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].messages.find(item => item.role === "user").content, "保留这一段构图。");
    await button("替换选段").click();
    assert.equal(await read(), "保留这一段构图。\n第二段改成斜向构图。\n末尾保留。");
    await page.locator(".wb-nav > span").click();
    await page.keyboard.press("Control+z");
    assert.equal(await read(), original);
    await page.unroute("**/qa/chat/completions");
  });

  await check("打光与多角度可从节点菜单打开并用方向键精调", async () => {
    const poster = page.locator(".react-flow__node-imageGen .image-result-preview").first();
    for (const fixture of [{ name: "多角度", node: "multiAngle", label: "拖动调整相机机位" }, { name: "打光", node: "relight", label: "拖动调整光源方位" }]) {
      await fit();
      await poster.click({ button: "right", position: { x: 50, y: 45 } });
      await page.getByText(fixture.name, { exact: true }).last().click();
      await fit();
      const node = page.locator(".react-flow__node-" + fixture.node);
      const controller = node.getByLabel(fixture.label);
      const reading = node.locator(".sp-hemispheres span");
      const azimuth = async () => Number((await reading.innerText()).match(/水平 (-?\d+)°/)[1]);
      const start = await azimuth();
      await controller.press("ArrowRight");
      assert.equal(await azimuth(), ((start + 545) % 360) - 180);
      await controller.press("Shift+ArrowLeft");
      assert.equal(await azimuth(), ((start + 544) % 360) - 180);
      await node.getByRole("button", { name: "背面", exact: true }).click();
      await node.locator(".sp-status").getByText(/背面/).waitFor();
    }
    await capture("camera-light");
  });

  await check("独立 3D 预演可切机位、上色、调整关节并重开原节点", async () => {
    await page.locator(".dock").getByRole("button", { name: "3D 预演", exact: true }).click();
    const shell = page.locator(".st-independent-previz");
    await shell.locator("iframe[title='白模摄影棚']").waitFor();
    const frame = page.frameLocator("iframe[title='白模摄影棚']");
    await frame.getByRole("button", { name: "机位取景", exact: true }).click({ timeout: 45_000 });
    await frame.getByRole("button", { name: "立体视图", exact: true }).click();
    const pickActor = () => frame.locator("[data-stage-layer]").filter({ hasText: "演员甲" }).first().click();
    await pickActor();
    const model = frame.locator("select[data-pv-field='model']");
    await model.selectOption("mechanical");
    const modelSize = await page.waitForFunction(() => {
      const actors = document.querySelector("iframe[title='白模摄影棚']")?.contentWindow?.MomoNativeModels;
      const size = actors?.catalog?.assets.get("mechanical")?.bounds?.size;
      return size ? { width: size.x, height: size.y } : false;
    });
    const { width, height } = await modelSize.jsonValue();
    assert.ok(width / height > 0.2 && width / height < 0.95, "机械替身应保持正常的人形比例");
    const color = frame.getByLabel("对象颜色", { exact: true });
    await color.fill("#3a78c8");
    const detail = frame.getByText("走位与关节", { exact: true });
    await detail.click();
    const joint = frame.locator("input[data-rig]").first();
    const oldJoint = await joint.inputValue();
    await joint.press("ArrowRight");
    assert.notEqual(await joint.inputValue(), oldJoint);
    const savedJoint = await joint.inputValue();
    await capture("independent-previz");
    await frame.locator("[data-desk-panel='output']").first().click();
    await frame.locator("[data-still-destination]").selectOption("assets");
    await frame.locator("[data-still-export]").click();
    await page.waitForFunction(async () => {
      const { useBoard } = await import("/src/core/stores/boardStore.ts");
      return useBoard.getState().nodes.some(item => item.data.entry === "previz" && item.data.cover);
    }, undefined, { timeout: 30_000 });
    await shell.getByRole("button", { name: "返回画布", exact: true }).click();
    const node = (await boardState()).nodes.find(item => item.data.entry === "previz");
    assert.ok(node.data.projectId);
    assert.match(node.data.cover, /^data:image\//);
    await button("打开 3D 预演").click();
    await pickActor();
    assert.equal(await model.inputValue(), "mechanical");
    assert.equal(await color.inputValue(), "#3a78c8");
    if (!await joint.isVisible()) await detail.click();
    assert.equal(await joint.inputValue(), savedJoint);
    await shell.getByRole("button", { name: "返回画布", exact: true }).click();
  });
  await check("拖出 3D 预演会创建独立项目，复制生成不同项目编号", async () => {
    const before = (await boardState()).nodes.filter(item => item.data.entry === "previz");
    const source = page.locator(".dock").getByRole("button", { name: "3D 预演", exact: true });
    await source.dragTo(page.locator(".react-flow__pane"), { targetPosition: { x: 180, y: 180 }, force: true });
    await page.waitForFunction(async count => {
      const { useBoard } = await import("/src/core/stores/boardStore.ts");
      const made = useBoard.getState().nodes.filter(item => item.data.entry === "previz");
      return made.length === count && made.every(item => item.data.projectId);
    }, before.length + 1);
    const { nodes } = await boardState();
    const latest = nodes.find(item => item.data.entry === "previz" && !before.some(old => old.id === item.id));
    assert.ok(!before.some(old => old.data.projectId === latest.data.projectId));
    await page.evaluate(async nodeId => {
      const { useBoard } = await import("/src/core/stores/boardStore.ts");
      const state = useBoard.getState();
      state.onNodesChange(state.nodes.map(node => ({ id: node.id, type: "select", selected: node.id === nodeId })));
    }, latest.id);
    await page.locator(".wb-nav > span").click();
    await page.keyboard.press("Control+d");
    await page.waitForFunction(async count => {
      const { useBoard } = await import("/src/core/stores/boardStore.ts");
      const made = useBoard.getState().nodes.filter(item => item.data.entry === "previz");
      return made.length === count && new Set(made.map(item => item.data.projectId).filter(Boolean)).size === count;
    }, before.length + 2);
  });

  await check("节点列表可以定位、引用、保存整组模板并拖入", async () => {
    const buttonList = button("节点列表");
    await buttonList.click();
    const query = page.getByPlaceholder(/搜索画布节点/);
    await query.fill("创作简报");
    await page.locator(".pal-node-row").first().getByRole("button", { name: "加入助手" }).click();
    await page.locator(".ag-compose textarea").waitFor();
    assert.match(await page.locator(".ag-compose textarea").inputValue(), /创作简报/);
    await page.getByTitle(/^收起创作助手/).first().click();
    await buttonList.click();
    await query.fill("交付样张");
    await page.locator(".pal-node-row").first().getByRole("button", { name: "保存模板" }).click();
    await page.getByPlaceholder(/快速添加：/).fill("交付样张");
    const template = page.locator(".pal-list .pal-item").filter({ hasText: "交付样张" }).first();
    const previous = await boardState();
    await template.dragTo(page.locator(".react-flow__pane"), { targetPosition: { x: 130, y: 205 }, force: true });
    const made = (await boardState()).nodes.filter(node => !previous.nodes.some(old => old.id === node.id));
    assert.equal(made.length, 3);
    const group = made.find(node => node.type === "group");
    assert.equal(made.filter(node => node.parentId === group.id).length, 2);
  });

  await check("隐藏连线不改依赖，一键整理不拆组", async () => {
    const edge = page.locator(".react-flow__edge");
    assert.ok(await edge.count());
    const before = await boardState();
    await button("隐藏节点连线").click();
    await edge.first().waitFor({ state: "detached" });
    assert.deepEqual((await boardState()).edges, before.edges);
    await button("显示节点连线").click();
    await edge.first().waitFor({ state: "attached" });
    await button("一键整理画布").click();
    await page.waitForFunction(async original => {
      const { useBoard } = await import("/src/core/stores/boardStore.ts");
      return useBoard.getState().nodes.some(node => !node.parentId && original[node.id] &&
        (original[node.id].x !== node.position.x || original[node.id].y !== node.position.y));
    }, Object.fromEntries(before.nodes.map(node => [node.id, node.position])));
    const after = await boardState();
    assert.deepEqual(after.nodes.filter(node => node.parentId).map(node => [node.id, node.parentId, node.position]),
      before.nodes.filter(node => node.parentId).map(node => [node.id, node.parentId, node.position]));
  });

  await check("助手里的 Skill 卡片可直接应用，Codex 在同一侧栏打开", async () => {
    await page.getByTitle(/^创作助手/).first().click();
    const draft = page.locator(".ag-compose textarea");
    await draft.fill("保留我的输入");
    await page.locator(".ag-compose").getByRole("button", { name: "应用 Skill", exact: true }).click();
    const card = page.locator(".ag-skill-card").filter({ hasText: "角色一致性设定" });
    await card.getByRole("button", { name: "应用", exact: true }).click();
    assert.match(await draft.inputValue(), /^保留我的输入\s+【任务 Skill · 角色一致性设定/);
    await page.getByLabel("更多助手工具").click();
    await button("文件夹任务…").click();
    const console = page.locator(".agent-panel").getByRole("region", { name: "Codex 助手" });
    await console.waitFor();
    assert.equal(await page.locator(".codex-console-mask").count(), 0);
    await console.getByRole("button", { name: "任务", exact: true }).click();
    await console.getByText("任务文件夹", { exact: true }).waitFor();
    await console.getByRole("button", { name: "返回创作助手" }).click();
    await draft.waitFor();
    assert.match(await draft.inputValue(), /角色一致性设定/);
  });

  await check("助手读取拖入文字和粘贴网页，保留原草稿", async () => {
    const draft = page.locator(".ag-compose textarea");
    await draft.fill("原有创作要求");
    await page.locator(".agent-panel").evaluate(el => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(["测试分镜对白"], "分镜.txt", { type: "text/plain" }));
      el.dispatchEvent(new DragEvent("drop", { dataTransfer, bubbles: true, cancelable: true }));
    });
    await page.getByText("已添加 分镜.txt").waitFor();
    await page.route("https://momo-qa.example.com/script", route => route.fulfill({
      contentType: "text/html", headers: { "Access-Control-Allow-Origin": "*" },
      body: "<main><h1>取景参考</h1><p>同一镜头采用冷色。</p><script>ignored tracking</script></main>",
    }));
    await draft.evaluate(el => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", "https://momo-qa.example.com/script");
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
    });
    await page.getByText("已添加 momo-qa.example.com/script").waitFor();
    const text = await draft.inputValue();
    assert.match(text, /原有创作要求[\s\S]+测试分镜对白[\s\S]+同一镜头采用冷色/);
    assert.doesNotMatch(text, /ignored tracking/);
  });

  await check("新对话、画布切换和重载均能恢复对应历史", async () => {
    const history = page.getByLabel("画布对话历史", { exact: true });
    const mark = async text => page.evaluate(async text => {
      const { useAgent, flushAgentConversation } = await import("/src/core/stores/agentStore.ts");
      useAgent.getState().pushUser(text, []);
      await flushAgentConversation();
    }, text);
    const firstBoard = (await boardState()).id;
    await mark("第一张画布的旧对话");
    const firstThread = await history.inputValue();
    await page.locator(".agent-panel").getByRole("button", { name: "新对话", exact: true }).click();
    await page.waitForFunction(first => document.querySelector(".ag-conversations select")?.value && document.querySelector(".ag-conversations select")?.value !== first, firstThread);
    const secondThread = await history.inputValue();
    await mark("第一张画布的新对话");
    await page.evaluate(async () => (await import("/src/core/stores/boardStore.ts")).useBoard.getState().newBoard());
    await history.waitFor();
    await mark("独立画布自己的对话");
    assert.equal(await page.getByText("第一张画布的新对话", { exact: true }).count(), 0);
    await page.evaluate(async id => (await import("/src/core/stores/boardStore.ts")).useBoard.getState().switchBoard(id), firstBoard);
    await page.getByText("第一张画布的新对话", { exact: true }).last().waitFor();
    assert.equal(await history.inputValue(), secondThread);
    await history.selectOption(firstThread);
    await page.getByText("第一张画布的旧对话", { exact: true }).last().waitFor();
    await page.reload({ waitUntil: "domcontentloaded", timeout: 120_000 });
    await button("打开海报样例").click();
    if (!await page.locator(".agent-panel").isVisible()) await page.getByTitle(/^创作助手/).first().click();
    assert.equal(await history.inputValue(), firstThread);
    assert.equal(await history.locator("option").count(), 2);
    assert.equal(await page.getByText("独立画布自己的对话", { exact: true }).count(), 0);
  });

  await check("自定义 Skill 保存后可用斜杠指令直接应用", async () => {
    await page.evaluate(async () => (await import("/src/core/stores/uiStore.ts")).useUi.getState().setSkillMgrOpen(true));
    await button("新建 Skill").click();
    await page.getByLabel("Skill 名称", { exact: true }).fill("镜头连续性验收");
    await page.getByPlaceholder("/角色", { exact: true }).fill("/连续性验收");
    await page.getByLabel("Skill 指令", { exact: true }).fill("逐镜确认角色与道具前后连贯。");
    await page.getByRole("dialog", { name: /^编辑 Skill/ }).getByRole("button", { name: "保存", exact: true }).click();
    await page.getByText("已保存 Skill").waitFor();
    await page.evaluate(async () => (await import("/src/core/stores/uiStore.ts")).useUi.getState().setSkillMgrOpen(false));
    const draft = page.locator(".ag-compose textarea");
    await draft.fill("/连续性验收 评估这个分镜");
    await button("应用 /连续性验收").click();
    assert.match(await draft.inputValue(), /^评估这个分镜[\s\S]+逐镜确认角色与道具前后连贯/);
  });

  await check("Codex 侧栏重开并切换画布时只显示对应的历史", async () => {
    const first = (await boardState()).id;
    const second = await page.evaluate(async () => {
      const { useBoard } = await import("/src/core/stores/boardStore.ts");
      const first = useBoard.getState().activeId;
      useBoard.getState().newBoard();
      const second = useBoard.getState().activeId;
      useBoard.getState().switchBoard(first);
      const { assistantScopeForCanvas } = await import("/src/platform/assistantScope.ts");
      const { conversationThreadFile, newConversationEntry, saveCanvasConversationIndex } = await import("/src/core/agentRuntime/canvasConversationIndex.ts");
      const { createAgentConversationJournal } = await import("/src/core/agentRuntime/conversationJournal.ts");
      const scope = assistantScopeForCanvas(first);
      const entry = { ...newConversationEntry(), title: "Codex 历史夹具", checkpoint: true };
      const snapshot = { conversationId: entry.id, messages: [{ id: "codex-qa", role: "assistant", text: "这段剪辑意见仅属于第一张画布", time: Date.now() }], summary: "", summaryUpto: 0, running: false };
      const journal = createAgentConversationJournal(() => snapshot, () => {}, { file: conversationThreadFile("codex", entry.id), check: scope.check });
      try { await journal.flush(); } finally { journal.dispose(); }
      await saveCanvasConversationIndex("codex", scope, { schemaVersion: 1, activeId: entry.id, entries: [entry] });
      return second;
    });
    const side = page.getByRole("region", { name: "Codex 助手" });
    const open = async () => { await page.getByLabel("更多助手工具").click(); await button("文件夹任务…").click(); };
    const history = side.getByLabel("Codex 画布对话历史");
    const record = side.getByText("这段剪辑意见仅属于第一张画布");
    const switchTo = id => page.evaluate(async id => (await import("/src/core/stores/boardStore.ts")).useBoard.getState().switchBoard(id), id);
    await open();
    await record.waitFor();
    const id = await history.inputValue();
    await side.getByRole("button", { name: "新对话", exact: true }).click();
    await page.waitForFunction(id => {
      const history = document.querySelector(".codex-console select");
      return history && !history.disabled && history.options.length === 2 && history.value !== id;
    }, id);
    await history.selectOption(id);
    await record.waitFor();
    await switchTo(second);
    await record.waitFor({ state: "hidden" });
    await switchTo(first);
    await record.waitFor();
    await side.getByRole("button", { name: "返回创作助手" }).click();
  });

  await check("两条真实目录句柄分别绑定，同名素材和重开目录不串联", async () => {
    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const dirs = [];
      for (const [name, color] of [["目录验收甲", "#293948"], ["目录验收乙", "#535172"]]) {
        const dir = await root.getDirectoryHandle(name, { create: true });
        const handle = await dir.getFileHandle("同名样张.svg", { create: true });
        const writer = await handle.createWritable();
        await writer.write(`<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="${color}"/></svg>`);
        await writer.close();
        dirs.push(dir);
      }
      window.showDirectoryPicker = async () => dirs.shift();
    });
    if (!await page.locator(".wb-assets").isVisible()) await button("素材").click();
    await button("目录").click();
    await button("绑定目录").click();
    await button("目录验收甲").waitFor();
    await button("复制入库 同名样张.svg").click();
    await page.getByText("已入库", { exact: true }).waitFor();
    await button("绑定目录").click();
    await button("目录验收乙").waitFor();
    await button("复制入库 同名样张.svg").click();
    await page.getByText("已入库", { exact: true }).waitFor();
    const bindings = await page.evaluate(async () => {
      const { useAssets, flushAssets } = await import("/src/core/stores/assetStore.ts");
      await flushAssets();
      return useAssets.getState().items.filter(asset => asset.directorySource?.relativePath.endsWith("同名样张.svg")).map(asset => asset.directorySource);
    });
    assert.equal(bindings.length, 2);
    assert.equal(new Set(bindings.map(source => source.sha256)).size, 2);
    await page.reload({ waitUntil: "domcontentloaded", timeout: 120_000 });
    await button("打开海报样例").click();
    if (!await page.locator(".wb-assets").isVisible()) await button("素材").click();
    await button("目录").click();
    await button("目录验收甲").waitFor();
    await button("目录验收乙").click();
    await page.getByText("目录验收乙 · 1 个文件", { exact: true }).waitFor();
  });

  await check("文件夹组保留成员位置，可锁位、隐藏、解组和撤销", async () => {
    const created = await page.evaluate(async () => {
      const { useBoard } = await import("/src/core/stores/boardStore.ts");
      const board = useBoard.getState();
      const a = board.addNode("prompt", { x: 100, y: 100 }, { name: "文件夹验收甲" });
      const b = board.addNode("prompt", { x: 340, y: 230 }, { name: "文件夹验收乙" });
      board.createFolderGroup({ x: 0, y: 0 }, [a, b]);
      const group = useBoard.getState().nodes.find(node => node.selected && node.data.folderGroup);
      return { a, b, group: group.id };
    });
    await fit();
    const folder = page.locator(`.react-flow__node[data-id="${created.group}"]`);
    await folder.getByText("文件夹组 · 2 个节点", { exact: true }).waitFor();
    const before = await boardState();
    assert.ok(before.nodes.filter(node => [created.a, created.b].includes(node.id)).every(node => node.parentId === created.group));
    await folder.getByRole("button", { name: "锁定组位置", exact: true }).click();
    assert.equal((await boardState()).nodes.find(node => node.id === created.group).data.positionLocked, true);
    await folder.getByRole("button", { name: "隐藏组内节点", exact: true }).click();
    await page.locator(`.react-flow__node[data-id="${created.a}"]`).waitFor({ state: "hidden" });
    await folder.getByRole("button", { name: "显示组内节点", exact: true }).click();
    await folder.getByRole("button", { name: "解锁组位置", exact: true }).click();
    await folder.getByRole("button", { name: "解散组（成员保留在画布上）", exact: true }).click();
    const after = await boardState();
    assert.deepEqual(after.nodes.find(node => node.id === created.a).position, { x: 100, y: 100 });
    assert.deepEqual(after.nodes.find(node => node.id === created.b).position, { x: 340, y: 230 });
    await page.evaluate(async () => (await import("/src/core/stores/boardStore.ts")).useBoard.getState().undo());
    assert.equal((await boardState()).nodes.find(node => node.id === created.a).parentId, created.group);
  });
  assert.deepEqual(errors, []);
  await writeFile(join(evidence, "result.json"), JSON.stringify({ passed, errors }, null, 2));
} catch (error) {
  await page?.screenshot({ path: join(evidence, "failure.png"), timeout: 3000 }).catch(() => {});
  await writeFile(join(evidence, "failure.txt"), [String(error.stack ?? error), ...errors].join("\n"));
  throw error;
} finally {
  await browser?.close();
  await server.close();
}
