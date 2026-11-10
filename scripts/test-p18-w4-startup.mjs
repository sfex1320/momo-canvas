import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { preview } from 'vite';

const phase = process.argv[2] ?? 'after';
assert.ok(['before', 'after'].includes(phase));
const cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p18-w4');
const dist = resolve(process.env.MOMO_QA_DIST ?? join(cache, phase, 'dist'));
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? join(cache,'evidence'));
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = cache;
const runtime = createRequire(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'placeholder.js'));
const { chromium } = runtime('playwright');
await mkdir(evidence, { recursive: true });
const port = Number(process.env.MOMO_QA_PORT ?? 1600);
const server = await preview({ configFile: false, build: { outDir: dist },
  server: { watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } },
  preview: { host: '127.0.0.1', port, strictPort: true, open: false }, logLevel: 'error' });
const samples = [], errors = [], external = [];
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    env: process.env, downloadsPath: join(cache, 'downloads'), args: ['--disk-cache-dir=' + join(cache, 'chrome-cache')] });
  for (let i = 0; i < 5; i++) {
    // 新上下文清空 HTTP 缓存与存储；前后都使用本机生产预览，不限速。
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === `http://127.0.0.1:${port}`) return route.continue();
      external.push(route.request().url()); return route.abort();
    });
    await context.addInitScript(() => {
      const observer = new MutationObserver(() => {
        if (!document.querySelector('.react-flow__pane')) return;
        observer.disconnect();
        requestAnimationFrame(() => requestAnimationFrame(() => { window.__w4Interactive = performance.now(); }));
      });
      observer.observe(document, { childList: true, subtree: true });
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(() => typeof window.__w4Interactive === 'number');
    await page.locator('.react-flow__pane').click({ position: { x: 350, y: 280 } });
    samples.push(await page.evaluate(() => ({ interactiveMs: window.__w4Interactive,
      resources: performance.getEntriesByType('resource').filter(entry => entry.name.endsWith('.js')).map(entry => ({ url: new URL(entry.name).pathname, bytes: entry.decodedBodySize, durationMs: entry.duration })) })));
    if (i === 0) {
      await page.screenshot({ path: join(evidence, phase + '-startup.png'), animations: 'disabled' });
      console.log((await page.locator('body').innerText()).slice(0, 2200));
    }
    await context.close();
  }
  assert.deepEqual(errors, [], '生产首屏控制台错误');
  const medianMs = samples.map(sample => sample.interactiveMs).sort((a, b) => a - b)[2];
  const summary = { phase, method: '5 fresh browser contexts; no HTTP cache/storage; unthrottled localhost production preview; .react-flow__pane + two animation frames; real pane click', samples, medianMs, errors, blockedExternalRequests: external };
  await writeFile(join(evidence, phase + '-startup.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify({ phase, medianMs, samples: samples.map(sample => sample.interactiveMs), errors }));
} finally {
  await browser?.close();
  await new Promise(resolve => server.httpServer.close(resolve));
}
