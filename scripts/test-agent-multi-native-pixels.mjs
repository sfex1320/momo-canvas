// 浏览器只用真实canvas像素；模型端口固定为本脚本生成的内存图片。
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from './qa/p13-integ-vite.mjs';
const root = process.cwd(), require = createRequire(import.meta.url), cache = path.resolve('work/build-cache/p19-multiint/native-pixels'), evidence = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/multi/native-pixels');
await fs.mkdir(cache, { recursive: true }); await fs.mkdir(evidence, { recursive: true }); Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
const { chromium } = require(path.join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const port = Number(process.env.MOMO_QA_PORT ?? 2201); assert(Number.isInteger(port) && port >= 1024 && port <= 65535 && !(port >= 1761 && port <= 1860), '多阶段QA只使用2080到2099');
const origin = `http://127.0.0.1:${port}`, server = await createServer({ root, configFile: false, cacheDir: path.join(cache, 'vite'), optimizeDeps: { entries: ['scripts/qa/multiNativePixels.html'] }, server: { host: '127.0.0.1', port, strictPort: true, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } }, esbuild: { jsx: 'automatic' } });
let browser; const errors = [], external = [];
try {
  await server.listen(); browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: [`--explicitly-allowed-ports=${port}`] });
  const page = await browser.newPage(); page.on('pageerror', e => errors.push(String(e)));
  await page.route('**/*', route => { const url = new URL(route.request().url()); if (url.origin !== origin && !['data:', 'blob:'].includes(url.protocol)) { external.push(url.origin); return route.abort(); } return route.continue(); });
  await page.goto(origin + '/scripts/qa/multiNativePixels.html', { timeout: 120000 }); await page.waitForFunction(() => window.multiNativePixels?.done, { timeout: 60000 });
  const result = await page.evaluate(() => window.multiNativePixels); await fs.writeFile(path.join(evidence, 'summary.json'), JSON.stringify({ ...result, errors, external, exitCode: result.error || errors.length || external.length ? 1 : 0 }, null, 2) + '\n');
  assert.equal(result.error, undefined, result.error); assert.deepEqual(errors, []); assert.deepEqual(external, []); console.log(`PASS ${result.checks} native real-canvas/pixel/continuity/stitch/delivery checks; requests=${result.imageRequests} injected, real-model=0`);
} finally { await browser?.close(); await server.close(); }
