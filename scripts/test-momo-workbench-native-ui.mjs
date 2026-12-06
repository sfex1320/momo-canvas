import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { copyFile, mkdir, mkdtemp, readFile, realpath, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createServer } from "vite";

const cache = resolve("work/build-cache/momo-workbench/native-qa/run-01");
const evidence = resolve("work/agent-runs/momo-workbench");
await mkdir(cache, { recursive: true });
const profile = await mkdtemp(join(cache, "profile-"));
const exports = join(profile, "exports");
const nativeSvg = join(exports, "native-poster.svg");
const nativePsd = join(exports, "native-poster.psd");
const delivery = join(exports, "adobe-premiere");
await mkdir(delivery, { recursive: true });
const fixture = JSON.parse(await readFile(join(evidence, "browser/poster-project.json"), "utf8"));
await writeFile(join(profile, "boards.json"), JSON.stringify({ v1: fixture }));
await writeFile(join(profile, "settings.json"), JSON.stringify({ v4: { onboarding: { version: 1, skipped: true }, theme: "black", save: { dir: exports, pattern: "native-poster" } } }));
Object.assign(process.env, { TEMP: profile, TMP: profile, TMPDIR: profile, VITE_MOMO_WORKBENCH: "1", VITE_APP_MODE: "desktop",
  VITE_CLOUD_API_BASE_URL: "", VITE_MOMO_NATIVE_QA_PROFILE: profile.replaceAll("\\", "/") });
const require = createRequire(import.meta.url);
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? "C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules", "playwright"));
const endpoint = "http://127.0.0.1:14647";
const origin = "http://127.0.0.1:14649/";
const dialogId = "\0momo-qa-dialog";
const preview = await createServer({
  cacheDir: join(cache, "vite"),
  optimizeDeps: { exclude: ["@tauri-apps/plugin-dialog"] },
  plugins: [{
    name: "momo-native-qa-file-destinations",
    enforce: "pre",
    resolveId: id => id === "@tauri-apps/plugin-dialog" ? dialogId : null,
    load(id) {
      if (id !== dialogId) return null;
      const actual = require.resolve("@tauri-apps/plugin-dialog").replaceAll("\\", "/").replace(/index\.cjs$/, "index.js");
      return `
        export * from ${JSON.stringify(actual)};
        export async function save(options) {
          if (options?.filters?.some(filter => filter.extensions.includes("psd"))) return ${JSON.stringify(nativePsd)};
          if (!options?.filters?.some(filter => filter.extensions.includes("svg"))) throw Error("测试只指定 SVG 保存位置");
          return ${JSON.stringify(nativeSvg)};
        }
        export async function open(options) {
          if (!options?.directory || options.title !== "选择工程交付目录") throw Error("测试只指定 Premiere 工程交付目录");
          return ${JSON.stringify(delivery)};
        }
      `;
    },
  }],
  server: { host: "127.0.0.1", port: 14649, strictPort: true, watch: null, hmr: false },
});
let app, browser, page;
const processOutput = [];
const uiErrors = [];
try {
  await preview.listen();
  app = spawn(resolve("work/build-cache/momo-workbench/desktop-rust/debug/momo-canvas.exe"), [], {
    cwd: profile, windowsHide: true,
    env: { ...process.env, MOMO_WORKBENCH_QA_PROFILE: profile, WEBVIEW2_USER_DATA_FOLDER: join(profile, "webview2"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-address=127.0.0.1 --remote-debugging-port=14647 --disable-background-networking" },
  });
  app.on("error", error => processOutput.push(error.message));
  app.stdout.on("data", chunk => processOutput.push(String(chunk)));
  app.stderr.on("data", chunk => processOutput.push(String(chunk)));
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    if (app.exitCode !== null || !app.pid) throw Error(`Windows 原生实例启动失败：${processOutput.join("")}`);
    const status = await fetch(endpoint + "/json/version", { signal: AbortSignal.timeout(750) }).catch(() => null);
    if (status?.ok) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  browser = await chromium.connectOverCDP(endpoint, { timeout: 25_000 });
  const context = browser.contexts()[0];
  page = context.pages().find(candidate => candidate.url().startsWith(origin));
  if (!page) page = await context.waitForEvent("page", { timeout: 30_000 });
  await page.waitForURL(origin + "**", { timeout: 120_000 });
  await page.waitForFunction(() => "__TAURI_INTERNALS__" in window);
  const button = name => page.getByRole("button", { name, exact: true });
  page.on("pageerror", error => uiErrors.push(error.message));
  const native = await page.evaluate(async () => ({ native: "__TAURI_INTERNALS__" in window,
    version: await window.__TAURI_INTERNALS__.invoke("plugin:app|version") }));
  assert.equal(native.native, true);
  assert.match(native.version, /^0\.8\.2/);
  await button("北屿 · 品牌展览海报").click();
  await page.locator(".react-flow__edge").first().waitFor();
  const image = page.locator(".react-flow__node-imageGen .image-result-preview");
  await image.click({ position: { x: 70, y: 55 } });
  await button("结果").click();
  await button("对比版本 2").click();
  await button("采用版本 2").click();
  await button("预览当前成品 2").waitFor();
  await page.locator(".react-flow__node-imageGen").getByTitle("保存到本地", { exact: true }).click();
  const waitForFile = async (path, check) => {
    for (let attempt = 0; attempt < 80; attempt++) {
      const bytes = await readFile(path).catch(() => null);
      if (bytes && check(bytes)) return bytes;
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    throw new Error(`原生导出未写入 ${path}`);
  };
  await waitForFile(nativeSvg, bytes => /<svg[\s>]/.test(bytes.toString()));
  await copyFile(nativeSvg, join(evidence, "native-poster.svg"));
  await page.locator(".wb-nav > span").click();
  await page.keyboard.press("f");
  await page.locator(".react-flow__node-group").click({ button: "right", position: { x: 20, y: 18 } });
  await page.getByText("导出分层 PSD", { exact: true }).click();
  const psd = await waitForFile(nativePsd, bytes => bytes.subarray(0, 4).toString() === "8BPS");
  const { readPsd } = require("ag-psd");
  const layers = readPsd(psd, { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true }).children;
  assert.equal(layers.length, 2);
  await copyFile(nativePsd, join(evidence, "native-poster.psd"));
  await button("素材").click();
  await button("目录").click();
  const directory = join(profile, "qa-input");
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, "native-fixture.svg"), '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#267073"/></svg>');
  await page.getByLabel("选择目录文件").setInputFiles(directory);
  await button("复制入库 native-fixture.svg").click();
  await button("当前素材").click();
  await button("native-fixture").waitFor();
  const images = page.locator(".react-flow__node-image");
  const imageCount = await images.count();
  await button("native-fixture").dragTo(page.locator(".react-flow__pane"), { targetPosition: { x: 370, y: 70 } });
  await page.waitForFunction(expected => document.querySelectorAll(".react-flow__node-image").length === expected, imageCount + 1);
  await page.keyboard.press("Control+z");
  await page.waitForFunction(expected => document.querySelectorAll(".react-flow__node-image").length === expected, imageCount);
  await button("关闭素材侧栏").click();
  if (await button("关闭结果区").isVisible()) await button("关闭结果区").click();
  await page.locator(".wb-nav > span").click();
  await page.keyboard.press("f");
  const prompt = page.locator(".react-flow__node-prompt");
  await prompt.press("Enter");
  const handle = button("调整提示词框大小");
  await handle.hover();
  const before = await prompt.boundingBox();
  const corner = await handle.boundingBox();
  await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
  await page.mouse.down();
  await page.mouse.move(corner.x + 72, corner.y + 60, { steps: 8 });
  await page.mouse.up();
  const after = await prompt.boundingBox();
  assert.ok(after.width > before.width + 30 && after.height > before.height + 30);
  await page.evaluate(async () => {
    const { flushBoards } = await import("/src/core/stores/boardStore.ts");
    const { flushAssets } = await import("/src/core/stores/assetStore.ts");
    await flushBoards();
    await flushAssets();
  });
  const board = JSON.parse((await readFile(join(profile, "boards.json"), "utf8")).replace(/^\uFEFF/, "")).v1;
  assert.equal(board.boards[board.activeId].nodes.find(node => node.type === "imageGen").data.picked, 1);
  const savedPrompt = board.boards[board.activeId].nodes.find(node => node.type === "prompt").data;
  assert.ok(savedPrompt.editorWidth > 290 && savedPrompt.editorHeight > 134);
  const assets = JSON.parse((await readFile(join(profile, "assets.json"), "utf8")).replace(/^\uFEFF/, "")).v1;
  const asset = assets.items.find(item => item.name === "native-fixture");
  assert.match(asset.directorySource.sha256, /^[a-f\d]{64}$/);
  assert.ok((await realpath(asset.path)).toLowerCase().startsWith((await realpath(profile)).toLowerCase() + "\\"));
  await page.reload({ waitUntil: "domcontentloaded", timeout: 120_000 });
  await button("北屿 · 品牌展览海报").click();
  const shell = prompt.locator(".mnode");
  assert.equal(await shell.evaluate(el => parseFloat(el.style.width)), savedPrompt.editorWidth);
  assert.equal(await shell.locator(".at-edit").evaluate(el => parseFloat(el.style.height)), savedPrompt.editorHeight);
  await button("素材").click();
  await button("目录").click();
  await button("重新定位 native-fixture").waitFor();
  await page.screenshot({ path: join(evidence, "native-workbench.png"), animations: "disabled" });
  execFileSync(process.env.MOMO_QA_FFMPEG ?? "ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "color=c=0x267073:s=320x180:r=24",
    "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000", "-t", "1.25", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
    join(directory, "native-timeline.mp4")], { windowsHide: true });
  await page.getByLabel("选择目录文件").setInputFiles(directory);
  await button("复制入库 native-timeline.mp4").click();
  await button("当前素材").click();
  await button("送入后期 native-timeline").click();
  await button("加入并打开时间线").click();
  await button("顺序预演").waitFor({ timeout: 25_000 });
  await button("顺序预演").click();
  await page.waitForFunction(() => document.querySelector(".seq-wrap video")?.currentTime > 0.1);
  await page.locator(".seq-wrap").getByRole("button", { name: "关闭", exact: true }).click();
  const premierePath = await page.evaluate(async () => {
    const { useDirector } = await import("/src/core/stores/directorStore.ts");
    const { exportEditingProject } = await import("/src/core/studio/editingExport.ts");
    const project = useDirector.getState().projects.find(candidate => candidate.studioUi.station === "post");
    return exportEditingProject(project, "1080h", "premiere");
  });
  const xmlPath = join(premierePath, "Premiere.xml");
  const xml = await readFile(xmlPath, "utf8");
  assert.match(xml, /<xmeml version="4">/);
  assert.match(xml, /<duration>30<\/duration>/);
  assert.deepEqual(uiErrors, []);
  await writeFile(join(evidence, "native-ui-result.json"), JSON.stringify({ ...native, boardReload: true, adoptedVersion: 2, nativeStore: true, nativeAssetWrite: true,
    nativeSvgWrite: true, nativePsdLayers: layers.map(layer => layer.name), chosenPathsFromFixture: true, directoryRelinkEntry: true,
    assetDragAndUndo: true, reopenedPromptSize: [savedPrompt.editorWidth, savedPrompt.editorHeight],
    actualNativeVideoPlayback: true, premiereXml: xmlPath, uiErrors }, null, 2));
  console.log("PASS Windows Tauri 原生工作台、候选采用、素材文件与项目重开");
} catch (error) {
  const ui = await page?.locator("body").innerText({ timeout: 3000 }).catch(() => "");
  await writeFile(join(evidence, "final-native-ui-failure.txt"), [String(error.stack ?? error), ...uiErrors, ui].join("\n"));
  await page?.screenshot({ path: join(evidence, "final-native-ui-failure.png"), timeout: 3000 }).catch(() => {});
  throw error;
} finally {
  await page?.evaluate(() => window.__TAURI_INTERNALS__.invoke("plugin:window|close", { label: "main" })).catch(() => {});
  await browser?.close().catch(() => {});
  if (app && app.exitCode === null) {
    await new Promise(resolve => {
      const timeout = setTimeout(resolve, 2000);
      app.once("exit", () => { clearTimeout(timeout); resolve(); });
    });
    if (app.exitCode === null) app.kill();
  }
  await preview.close();
  await writeFile(join(evidence, "final-native-process.log"), processOutput.join(""));
}
