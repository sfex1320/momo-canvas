/** 真实直达能力→运行器→开发版测试服务商→拆分→本地配字→画布；没有生成边界替身。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createServer } from './qa/p13-integ-vite.mjs';
import { stickerRealArgs, stickerUserRequest } from './qa/stk3-w-fixture.mjs';

const root = process.cwd(), cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/stk3-w/mock-ui');
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? join(cache, 'evidence'));
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = cache;
await mkdir(cache, { recursive: true }); await mkdir(evidence, { recursive: true });
const port = Number(process.env.MOMO_QA_PORT);
assert.ok(Number.isInteger(port) && port > 0 && port <= 65535, '通过 MOMO_QA_PORT 提供合法 QA 端口');
const require = createRequire(import.meta.url);
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const origin = `http://127.0.0.1:${port}`, errors = [], blocked = [], screenshots = [], checks = [];
// 复用开发版测试服务商的真实界面宿主；不替换 runner/imageGen/拆分/配字。
const server = await createServer({ root, configFile: false, cacheDir: join(cache, 'vite'), logLevel: 'error', esbuild: { jsx: 'automatic' },
  optimizeDeps: { entries: ['scripts/qa/mock-provider-ui.html'] },
  server: { host: '127.0.0.1', port, strictPort: true, open: false, hmr: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } },
});
let browser, page, facts;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--disk-cache-dir=' + join(cache, 'chrome-cache')] });
  page = await browser.newPage({ viewport: { width: 1440, height: 1080 } });
  page.on('pageerror', error => errors.push(String(error.stack ?? error)));
  await page.route('**/*', route => route.request().url().startsWith(origin + '/') || /^(data:|blob:)/.test(route.request().url()) ? route.continue() : (blocked.push(route.request().url()), route.abort()));
  await page.goto(origin + '/scripts/qa/mock-provider-ui.html', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.mockUi);
  facts = await page.evaluate(async ({ args, request }) => {
    const api = window.mockUi;
    const { useAgent } = await import('/src/core/stores/agentStore.ts');
    const { useBoard } = await import('/src/core/stores/boardStore.ts');
    const { useSettings } = await import('/src/core/stores/settingsStore.ts');
    const { useUsage } = await import('/src/core/stores/usageStore.ts');
    const { executeCapability, registerCapability } = await import('/src/core/capability/index.ts');
    const { assistantPresetCapability, validateAssistantPreset } = await import('/src/core/assistantPreset.ts');
    const { nodeMainImage } = await import('/src/core/nodeImages.ts');
    api.setPrefs({ enabled: true, delaySeconds: 0, failureMode: 'none', seed: 17 });
    const sourceId = api.source(), before = useBoard.getState(), source = nodeMainImage(before.nodes.find(row => row.id === sourceId));
    const conversationId = 'stk3-w-mock', user = { id: 'stk3-w-user', role: 'user', text: request, images: [source], time: Date.now() };
    const assistant = { id: 'stk3-w-assistant', role: 'assistant', text: '', time: Date.now() };
    useAgent.setState({ conversationId, messages: [user, assistant], imageModelId: 'momo-test::测试生图（透明）', attachments: [], running: false });
    useSettings.setState(state => ({ settings: { ...state.settings, budget: { dailyCap: 0, perRunCap: 0, confirmOverCost: 0 } } }));
    registerCapability(assistantPresetCapability);
    const validated = validateAssistantPreset(args), outcome = await executeCapability('canvas.run_preset', args, {
      channel: 'assistant', boardId: before.activeId, signal: new AbortController().signal,
      assistantTurn: { conversationId, userMessageId: user.id, messageId: assistant.id, images: [source] },
    });
    const board = useBoard.getState(), generation = board.nodes.find(row => row.type === 'imageGen'), group = board.nodes.find(row => row.type === 'group' && row.data.stickerPack);
    const cells = group ? group.data.storyOrder.map(id => board.nodes.find(row => row.id === id)) : [];
    const outputs = [];
    for (const cell of cells) {
      const pixels = await api.readImagePixels(cell.data.src), box = cell.data.caption?.box;
      let ink = 0;
      if (box) for (let y = Math.floor(box.y); y < Math.min(pixels.height, Math.ceil(box.y + box.h)); y++) for (let x = Math.floor(box.x); x < Math.min(pixels.width, Math.ceil(box.x + box.w)); x++) if (pixels.data[(y * pixels.width + x) * 4 + 3] > 0) ink++;
      outputs.push({ id: cell.id, name: cell.data.name, caption: cell.data.caption, width: pixels.width, height: pixels.height, captionInk: ink, isTest: cell.data.resultTestModel });
    }
    const usage = Object.values(useUsage.getState().rows).map(row => ({ calls: row.calls, fails: row.fails, images: row.images, estCost: row.estCost }));
    if (group) api.show(group.id);
    return { validated, outcome: { kind: outcome.kind, text: outcome.text, error: outcome.error, data: outcome.data ? { kind: outcome.data.kind, checks: outcome.data.checks, imageCalls: outcome.data.imageCalls, count: outcome.data.results?.length } : undefined }, generation: generation ? { modelId: generation.data.modelId, prompt: generation.data.prompt, captions: generation.data.stickerCaptions, expressions: generation.data.stickerExpressions, status: generation.data.status } : undefined, group: group ? { id: group.id, count: cells.length } : undefined, outputs, usage };
  }, { args: stickerRealArgs, request: stickerUserRequest });
  assert.deepEqual(facts.validated, stickerRealArgs);
  assert.equal(facts.outcome.kind, 'done', JSON.stringify(facts.outcome));
  assert.equal(facts.outcome.data.checks.passed, true); assert.equal(facts.outcome.data.imageCalls, 1); assert.equal(facts.outcome.data.count, 9);
  assert.equal(facts.generation.modelId, 'momo-test::测试生图（透明）'); assert.equal(facts.generation.status, 'done');
  assert.ok(facts.generation.prompt.length <= 1200); assert.match(facts.generation.prompt, /去除蓝紫背带/); assert.match(facts.generation.prompt, /不拟人化/); assert.doesNotMatch(facts.generation.prompt, /保留[^。；\n]*配饰/);
  assert.equal(facts.group.count, 9); assert.deepEqual(facts.outputs.map(row => row.name), stickerRealArgs.expressions); assert.deepEqual(facts.outputs.map(row => row.caption.text), stickerRealArgs.captions);
  assert.ok(facts.outputs.every(row => row.captionInk > 0 && row.isTest === true && row.width === row.height));
  assert.equal(facts.usage.reduce((sum, row) => sum + row.calls, 0), 1); assert.equal(facts.usage.reduce((sum, row) => sum + row.estCost, 0), 0);
  checks.push({ name: '真实调用原样：一次免费测试生成、九个方形结果、逐格配字、全部完成检查', passed: true });
  console.log('PASS 真实调用原样走开发测试服务商完整链路：1次生成、9张、建组、9条本地配字');
  for (const theme of ['light', 'dark', 'black']) for (const width of [1440, 760]) {
    await page.setViewportSize({ width, height: 1080 });
    await page.evaluate(({ theme, id }) => { window.mockUi.theme(theme); window.mockUi.show(id); }, { theme, id: facts.group.id });
    await page.waitForFunction(() => document.querySelectorAll('.toast').length === 0, null, { timeout: 15000 });
    await page.evaluate(async () => { await Promise.all(document.getAnimations().filter(row => row.effect?.getComputedTiming().iterations !== Infinity).map(row => row.finished.catch(() => {}))); for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame); });
    const file = `sticker-${theme}-${width}.png`; await page.screenshot({ path: join(evidence, file), fullPage: true, animations: 'disabled' }); screenshots.push(file);
  }
  assert.deepEqual(blocked, [], '不得发出外部请求'); assert.deepEqual(errors, [], '真实界面不得报错');
} catch (error) {
  checks.push({ name: '完整链路', passed: false, error: String(error.stack ?? error) });
  if (page) await page.screenshot({ path: join(evidence, 'failure.png'), fullPage: true }).catch(() => {});
  throw error;
} finally {
  await browser?.close(); await server.close();
  await writeFile(join(evidence, 'summary.json'), JSON.stringify({ checks, facts, screenshots, blocked, errors }, null, 2));
}
