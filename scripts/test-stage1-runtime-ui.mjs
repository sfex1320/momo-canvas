import assert from "node:assert/strict";
import { readFile, mkdir, readdir, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { createServer } from "vite";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.MOMO_QA_PLAYWRIGHT ??
  "C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright");
const cacheDir = path.resolve("work/build-cache/stage1-runtime-ui");
await mkdir(cacheDir, { recursive: true });
for (const name of ["TEMP", "TMP", "TMPDIR"]) process.env[name] = cacheDir;

const fixture = `<div id="root"></div><script type="module">
  import React from "react";
  import { createRoot } from "react-dom/client";
  import { SettingsDialog } from "/src/modules/settings/SettingsDialog.tsx";
  import { useUi } from "/src/core/stores/uiStore.ts";
  import { useRuntimeCenter } from "/src/core/runtimeCenter.ts";
  import "/src/styles/theme.css";
  import "/src/modules/settings/settings.css";
  window.runtime = useRuntimeCenter;
  window.ui = useUi;
  createRoot(document.getElementById("root")).render(React.createElement(SettingsDialog));
</script>`;
const server = await createServer({
  configLoader: "runner",
  cacheDir: path.join(cacheDir, "vite"),
  server: { watch: null, host: "127.0.0.1", port: 0 },
  plugins: [{
    name: "stage1-runtime-ui-fixture",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url !== "/stage1-runtime-ui") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await server.transformIndexHtml(req.url, fixture));
      });
    },
  }],
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.MOMO_QA_CHROMIUM });
  const page = await browser.newPage();
  const url = new URL("/stage1-runtime-ui", server.resolvedUrls.local[0]);
  await page.goto(url.href, { timeout: 120000 });
  await page.waitForFunction(() => Boolean(window.ui && window.runtime), undefined, { timeout: 120000 });

  const reason = "VOSR 2.0 超分需要 ComfyUI 后台引擎，请下载或选择已有目录";
  const open = (reason) => page.evaluate(reason => window.ui.getState().openSettings("runtimeCenter", {
    highlightEngineId: "comfyCore",
    reason,
    returnAction: () => { window.continued = true; },
  }), reason);
  const card = page.locator('[data-engine-id="comfyCore"]');
  await open(reason);
  await card.getByText(reason, { exact: true }).waitFor();
  const flash = card.and(page.locator(".rt-card--flash-alert"));
  await flash.waitFor();
  assert.equal(await flash.evaluate(el => getComputedStyle(el.querySelector(".rt-card-outline")).animationIterationCount), "3");
  assert.equal(await flash.evaluate(el => getComputedStyle(el.querySelector(".rt-card-outline")).animationDuration), "0.7s");
  await card.and(page.locator(".rt-card--attention-rest")).waitFor();
  await open("请重新检查 ComfyUI 后台引擎");
  await flash.waitFor();
  await card.getByText("请重新检查 ComfyUI 后台引擎").waitFor();

  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(reason);
  await card.and(page.locator(".rt-card--attention-rest")).waitFor();
  assert.equal(await card.and(page.locator(".rt-card--attention-rest")).evaluate(el => getComputedStyle(el.querySelector(".rt-card-outline")).animationName), "none");

  await page.getByRole("button", { name: /中国大陆多镜像/ }).click();
  const nasInput = page.getByRole("textbox", { name: "NAS 优先镜像地址" });
  await nasInput.fill("https://nas.example.test/api/mirrors/");
  await page.getByRole("button", { name: "保存地址" }).click();
  await page.waitForFunction(() => window.runtime.getState().mirrorConfig.nasMirrorUrl === "https://nas.example.test/api/mirrors");
  for (const name of [/清华.*TUNA/, /阿里云 PyPI/, /中科大/, /ModelScope/, /HF-Mirror/]) {
    await page.getByText(name).waitFor();
  }
  const tuna = page.getByRole("switch", { name: /清华.*TUNA/ });
  await tuna.click();
  await page.waitForFunction(() => window.runtime.getState().mirrorConfig.disabledIds.includes("tuna"));
  await page.getByRole("button", { name: "恢复默认" }).click();
  await page.waitForFunction(() => !window.runtime.getState().mirrorConfig.disabledIds.includes("tuna"));
  assert.equal(await nasInput.inputValue(), "");

  await page.evaluate(() => {
    const snapshot = window.runtime.getState().snapshot;
    window.runtime.setState({ snapshot: { ...snapshot, engines: { ...snapshot.engines, comfyCore: { status: "ready" } } } });
  });
  await card.getByRole("button", { name: "返回并继续刚才的操作" }).click();
  await page.waitForFunction(() => window.continued && !window.ui.getState().settingsOpen);
  await page.evaluate(() => window.ui.getState().openSettings("engines"));
  await card.getByRole("button", { name: "展开后台监控" }).click();
  await card.getByText("本机后台监控暂不可用").waitFor();
  assert.equal(await card.getByRole("button", { name: "停止托管实例" }).isDisabled(), true);
  await page.getByRole("button", { name: "ComfyUI", exact: true }).click();
  await page.getByRole("button", { name: "展开后台监控" }).click();
  await page.getByText("本机后台监控暂不可用").waitFor();
  await page.getByRole("button", { name: "本地引擎与环境", exact: true }).last().click();
  await card.waitFor();
  console.log("PASS 设置跳转、重复闪烁、减少动态效果、镜像配置、就绪返回及两处监控入口");
} finally {
  await browser?.close();
  await server.close();
}

const css = await readFile("src/modules/settings/runtimeCenter.css", "utf8");
assert.match(css, /animation-iteration-count:\s*3\b/);
assert.match(css, /prefers-reduced-motion:\s*reduce/);
const dist = process.env.MOMO_QA_DIST ?? "dist";
const html = await readFile(path.join(dist, "index.html"), "utf8");
const entry = html.match(/<script[^>]+type="module"[^>]+src="([^"]+)"/)?.[1];
assert.ok(entry, "构建产物缺少主入口");
const { size } = await stat(path.join(dist, entry.replace(/^\.?\//, "")));
assert.ok(size < 2_000_000, `主包 ${size} 字节，要求 < 2,000,000`);
const assets = await readdir(path.join(dist, "assets"));
for (const chunk of ["RuntimeCenterTab", "ComfyBackgroundDrawer"]) {
  assert.ok(assets.some(file => file.startsWith(chunk + "-") && file.endsWith(".js")), `${chunk} 缺少独立按需产物`);
}
console.log(`PASS 主包 ${size} 字节，两处面板均有独立按需产物`);
