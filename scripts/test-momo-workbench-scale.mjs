import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { createServer } from "vite";

const cache = resolve("work/build-cache/momo-workbench/scale");
const report = resolve("work/agent-runs/momo-workbench/scale");
await mkdir(cache, { recursive: true });
await mkdir(report, { recursive: true });
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache, VITE_MOMO_WORKBENCH: "1", VITE_APP_MODE: "desktop", VITE_CLOUD_API_BASE_URL: "" });
const require = createRequire(import.meta.url);
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? "C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules", "playwright"));
const port = 14646;
const server = await createServer({ cacheDir: join(cache, "vite"), server: { host: "127.0.0.1", port, strictPort: true, watch: null, hmr: false } });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.MOMO_QA_CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", args: ["--disk-cache-dir=" + join(cache, "chrome-cache"), "--enable-precise-memory-info"] });
const rows = [];
const url = `http://127.0.0.1:${port}`;
const target = join(report, "measurements-single-workbench.json");
try {
  for (const count of [1000, 5000, 10000]) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
    page.setDefaultTimeout(60_000);
    try {
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.route("**/*", route => route.request().url().startsWith(url + "/") ? route.continue() : route.abort());
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 120000 });
      const button = name => page.getByRole("button", { name, exact: true });
      await page.getByRole("main", { name: "项目", exact: true }).getByRole("button", { name: "新建画布", exact: true }).click();
      const saved = await page.evaluate(async count => {
        const { useBoard, flushBoards } = await import("/src/core/stores/boardStore.ts");
        const { SAMPLE_POSTERS } = await import("/src/modules/workbench/sampleProject.ts");
        const board = useBoard.getState();
        const name = `规模测试 ${count} 节点`;
        const nodes = Array.from({ length: count }, (_, index) => {
          const image = index % 20 === 3;
          const combine = index % 20 === 2;
          return { id: `scale-${index}`, type: image ? "image" : combine ? "combine" : "prompt", position: { x: 100 + index % 70 * 320, y: 98 + Math.floor(index / 70) * 180 },
            data: image ? { status: "done", src: SAMPLE_POSTERS[index % 40 ? 1 : 0], name: `图 ${index}` }
              : combine ? { status: "idle", separator: "comma", extra: "" } : { status: "idle", text: `测试节点 ${index}` } };
        });
        const edges = nodes.flatMap((node, index) => index % 20 === 1 && index + 1 < nodes.length
          ? [{ id: `scale-edge-${index}`, source: node.id, target: nodes[index + 1].id, sourceHandle: "out", targetHandle: "in" }] : []);
        board.renameBoard(board.activeId, name);
        board.insertFragment(nodes, edges, { expectedBoardId: board.activeId, preserveSelection: true });
        board.setViewport({ x: 0, y: 0, zoom: 1 });
        const started = performance.now();
        await flushBoards();
        return { name, saveMs: performance.now() - started, edges: edges.length, images: nodes.filter(node => node.type === "image").length };
      }, count);
      await page.reload({ waitUntil: "domcontentloaded", timeout: 120000 });
      const reopened = performance.now();
      await button(saved.name).click();
      const first = page.locator('[data-id="scale-0"].react-flow__node');
      await first.waitFor({ timeout: 60000 });
      const reopenMs = performance.now() - reopened;
      await first.waitFor({ timeout: 60000 });
      const take = performance.now();
      await first.click({ position: { x: 24, y: 14 } });
      await first.locator(".at-edit").fill(`测试编辑 ${count}`);
      const editMs = performance.now() - take;
      const media = await page.evaluate(async () => {
        const images = Array.from(document.querySelectorAll(".react-flow__node-image img"));
        const started = performance.now();
        const results = await Promise.allSettled(images.map(img => img.decode()));
        return { mediaMs: performance.now() - started, decoded: results.filter(result => result.status === "fulfilled").length };
      });
      const frameCapture = page.evaluate(() => new Promise(resolve => {
        const marks = [];
        let observedPeak = 0;
        const end = performance.now() + 1350;
        function tick(now) {
          marks.push(now);
          observedPeak = Math.max(observedPeak, performance.memory?.usedJSHeapSize ?? 0);
          if (now < end) requestAnimationFrame(tick);
          else {
            const frameMs = marks.slice(1).map((value, i) => value - marks[i]).sort((a, b) => a - b);
            resolve({ frames: frameMs.length, p95FrameMs: frameMs[Math.ceil(frameMs.length * .95) - 1], interactionPeakHeapMiB: observedPeak / 1024 ** 2 });
          }
        }
        requestAnimationFrame(tick);
      }));
      await page.mouse.move(690, 420);
      await page.mouse.down({ button: "middle" });
      await page.mouse.move(920, 515, { steps: 12 });
      await page.mouse.move(690, 420, { steps: 12 });
      await page.mouse.up({ button: "middle" });
      await page.mouse.wheel(0, 140);
      await page.mouse.wheel(0, -140);
      const frames = await frameCapture;
      const cdp = await page.context().newCDPSession(page);
      const heap = await cdp.send("Runtime.getHeapUsage");
      await cdp.detach();
      const state = await page.evaluate(async () => {
        const { useBoard } = await import("/src/core/stores/boardStore.ts");
        const data = useBoard.getState();
        return { nodes: data.nodes.length, edges: data.edges.length, renderedNodes: document.querySelectorAll(".react-flow__node").length };
      });
      assert.equal(state.nodes, count);
      assert.equal(state.edges, saved.edges);
      assert.deepEqual(errors, []);
      const round = { ...saved, ...state, mode: "workbench", reopenMs, editMs, ...media, ...frames, heapMiB: heap.usedSize / 1024 ** 2 };
      rows.push(round);
      console.log(JSON.stringify(round));
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press("f");
      await page.waitForFunction(() => document.querySelector(".react-flow__viewport")?.style.transform.includes("scale(0.15)"));
      await page.locator(".react-flow__node").first().waitFor();
    } finally { await page.close(); }
    await writeFile(target, JSON.stringify({ environment: "Windows Chrome headless, loopback, 1440 × 940", samples: rows }, null, 2));
  }
} finally {
  await browser.close();
  await server.close();
}
