import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { preview } from 'vite';

const cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p18-w4');
const dist = resolve(process.env.MOMO_QA_DIST ?? 'work/build-cache/p18-w4/after/dist');
const bundleReport = resolve(process.env.MOMO_QA_BUNDLE_REPORT ?? join(dist,'../production-bundle.json'));
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/qa/p18-w4-panels');
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = cache;
const runtime = createRequire(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'placeholder.js'));
const { chromium } = runtime('playwright');
const port = Number(process.env.MOMO_QA_PORT ?? 1601);
assert(Number.isSafeInteger(port) && port >= 1 && port <= 65535, 'QA 端口必须为合法整数');
const origin = `http://127.0.0.1:${port}`;
await mkdir(cache, { recursive: true });
const required = [bundleReport, join(dist, 'index.html')];
for (const file of required) {
  await readFile(file).catch(async error => {
    if (error.code !== 'ENOENT') throw error;
    const message = '缺少生产构建产物或报告：' + file + '；请先在主仓生成 W4 构建报告及对应 dist，通过 MOMO_QA_BUNDLE_REPORT / MOMO_QA_DIST 指定。本项未执行面板验收，按失败退出（1），不自动构建。';
    await mkdir(evidence, { recursive: true });
    await writeFile(join(evidence, 'missing-artifact.json'), JSON.stringify({ exitCode: 1, status: 'missing-artifact', required, message }, null, 2));
    throw Error(message);
  });
}
const report = JSON.parse(await readFile(bundleReport, 'utf8'));
await mkdir(evidence, { recursive: true });
const server = await preview({ configFile: false, build: { outDir: dist },
  server: { watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } },
  preview: { host: '127.0.0.1', port, strictPort: true, open: false }, logLevel: 'error' });
const checks = [], errors = [], requests = [], screenshots = [];
const extraOnly = process.argv.includes('--extra');
let browser, image;
const chunksFor = module => report.chunks.filter(chunk => chunk.modules.includes(module)).map(chunk => '/' + chunk.file);
const defaults = {
  imageGen: { prompt: '', size: 'default', count: 1, results: [], picked: 0 }, videoGen: { prompt: '' }, audioGen: { text: '' },
  charCard: { outMode: 'image', lang: 'zh', style: 'auto', deliverables: ['turnaround', 'expressions', 'outfits', 'portrait', 'sheet'], prompts: {}, results: {} },
  ecomImage: { outMode: 'image', mode: 'product', sliceCount: 6, aspect: '3:4', styleTone: '', h5StyleTone: '', productDesc: '', userRefs: [], slides: [] },
  comfy: { params: {}, results: [], picked: 0 },
  enhanceLocal: { preset: 'balanced', target: '4k', tileSize: 0, detailStrength: 0, contentMode: 'auto', dejpeg: 'auto', bitDepth: 8, faceRestore: 'identity', outputFormat: 'png' },
  vectorize: { preset: 'auto', colorMode: 'auto', hierarchical: 'stacked', colorPrecision: 0, filterSpeckle: 0, pathPrecision: 2, geometry: false, quality: 'balanced' },
  videoEnhance: { resolution: 1080, batchSize: 5, keepAudio: true, freeAfter: false },
  sceneComposite: { layers: [], regions: [], autoAnalyze: false, autoPlace: false },
};
async function check(name, run) {
  if (extraOnly && !name.startsWith('资产库')) return;
  try { await run(); checks.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { checks.push({ name, passed: false, error: error.stack }); throw error; }
}
async function openFixture(nodes = [], theme = 'light', assets = []) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const requested = [];
  await context.route('**/*', route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === origin) { requested.push(url.pathname); return route.continue(); }
    requests.push({ method: request.method(), url: request.url() });
    // 仅离线 GET 探活，绝不连真实 ComfyUI、模型或用户账户。
    if (request.method() === 'GET') return route.fulfill({ json: {} });
    return route.abort();
  });
  await context.addInitScript(({ nodes, theme, assets }) => {
    localStorage.setItem('momo:settings.json:v4', JSON.stringify({ theme, codexChatEnabled: false, codexImageEnabled: false, onboarding: { skipped: true } }));
    const board = { meta: { id: 'w4-qa', name: 'P18-W4 加载验收', updatedAt: 1, viewport: { x: 120, y: 120, zoom: 1 } }, nodes, edges: [] };
    localStorage.setItem('momo:boards.json:v1', JSON.stringify({ order: ['w4-qa'], activeId: 'w4-qa', boards: { 'w4-qa': board } }));
    localStorage.setItem('momo:assets.json:v1', JSON.stringify({ items: assets, folders: [], trash: [] }));
  }, { nodes, theme, assets });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.locator('.react-flow').waitFor();
  return { context, page, requested };
}
const node = (type, id = 'fixture', selected = true, x = 80) => ({ id, type, selected, position: { x, y: 80 }, data: { status: 'idle', ...defaults[type], ...(type === 'image' ? { src: image, name: 'QA 图片' } : {}) } });
async function screenshot(page, name) {
  const file = name + '.png';
  await page.screenshot({ path: join(evidence, file), animations: 'disabled' }); screenshots.push(file);
}
try {
  browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', env: process.env,
    downloadsPath: join(cache, 'downloads'), args: ['--disk-cache-dir=' + join(cache, 'chrome-panels-cache')] });
  const source = await browser.newPage();
  image = await source.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#d7e7e2'; ctx.fillRect(0, 0, 640, 360);
    ctx.fillStyle = '#244b42'; ctx.fillRect(60, 60, 220, 240); ctx.fillStyle = '#f7f3e8'; ctx.font = '48px sans-serif'; ctx.fillText('W4', 120, 200);
    ctx.fillStyle = '#244b42'; ctx.font = '24px sans-serif'; ctx.fillText('MOMO QA', 345, 190); return canvas.toDataURL('image/png');
  });
  await source.close();
  await check('空画布不下载面板；创作助手首次打开和首条消息无初始化错误', async () => {
    const { page, context, requested } = await openFixture();
    for (const module of ['src/modules/agent/AgentPanel.tsx', 'src/modules/canvas/GenConfigPanel.tsx', 'src/modules/canvas/EditPanels.tsx', 'src/modules/canvas/sceneComposite/SceneEditor.tsx']) {
      assert.ok(chunksFor(module).every(chunk => !requested.includes(chunk)), module + ' 提前加载');
    }
    await page.locator('button[title^="创作助手"]').click();
    const input = page.locator('.agent-panel textarea'); await input.waitFor();
    await page.getByRole('separator', { name: '调整助手宽度', exact: true }).waitFor();
    assert.equal(await page.locator('.agent-panel input[type="file"]').getAttribute('accept'), 'image/*,video/*');
    assert.ok(chunksFor('src/modules/agent/AgentPanel.tsx').some(chunk => requested.includes(chunk)));
    await input.fill('请问当前有哪些可用工具？'); await input.press('Enter');
    await page.waitForFunction(() => !document.querySelector('.agent-panel .send-btn svg.ic-loading'));
    await screenshot(page, 'panel-agent-first-message');
    assert.equal(await page.locator('.react-flow').count(), 1);
    await context.close();
  });
  for (const kind of ['imageGen', 'videoGen', 'audioGen', 'charCard', 'ecomImage', 'comfy', 'enhanceLocal', 'vectorize', 'videoEnhance']) {
    await check('选中节点首次加载参数栏：' + kind, async () => {
      const { page, context } = await openFixture([node(kind)]);
      await page.locator('.gen-panel').waitFor();
      assert.ok(!(await page.locator('body').innerText()).includes('底部参数栏出错'));
      await screenshot(page, 'panel-' + kind);
      if (kind === 'imageGen') {
        const textarea = page.locator('.gen-panel [contenteditable="true"]').first();
        await textarea.fill('按需加载后保留草稿');
        await page.locator('.react-flow__pane').click({ position: { x: 800, y: 120 } });
        await page.locator('.react-flow__node[data-id="fixture"]').click();
        assert.equal(await page.locator('.gen-panel [contenteditable="true"]').first().innerText(), '按需加载后保留草稿');
      }
      await context.close();
    });
  }
  for (const theme of ['light', 'dark', 'black']) {
    await check('智能合成首次打开：' + theme, async () => {
      const { page, context, requested } = await openFixture([node('sceneComposite')], theme);
      const chunks = chunksFor('src/modules/canvas/sceneComposite/SceneEditor.tsx');
      assert.ok(chunks.every(chunk => !requested.includes(chunk)), '编辑器未打开前不加载');
      await page.getByRole('button', { name: '编辑合成', exact: true }).click();
      await page.getByRole('dialog', { name: '智能合成编辑' }).waitFor();
      assert.ok(chunks.some(chunk => requested.includes(chunk)));
      await screenshot(page, 'panel-scene-' + theme);
      if (theme === 'light') { await page.setViewportSize({ width: 800, height: 720 }); await screenshot(page, 'panel-scene-narrow'); }
      await context.close();
    });
  }
  await check('画布批量放大首次打开；创建前无生成提交', async () => {
    const { page, context } = await openFixture([node('image', 'image1', true, 50), node('image', 'image2', true, 760)]);
    await page.locator('.react-flow__node[data-id="image1"]').click({ button: 'right' });
    await page.getByText('批量放大…', { exact: true }).click();
    await page.getByRole('dialog', { name: '批量放大设置' }).waitFor();
    await screenshot(page, 'panel-batch-canvas'); await context.close();
  });
  await check('资产库批量放大首次打开；复用按需模块', async () => {
    const assets = ['asset1', 'asset2'].map((id, index) => ({ id, kind: 'image', path: image, name: 'QA 图片 ' + (index + 1), width: 640, height: 360, createdAt: index + 1, source: 'import', boardId: 'w4-qa', folderId: null }));
    const { page, context } = await openFixture([], 'light', assets);
    await page.locator('button[title^="资产库"]').click();
    await page.locator('.a-check').first().click({ force: true });
    if (await page.locator('.a-check').count() > 1) await page.locator('.a-check').nth(1).click({ force: true });
    await page.getByRole('button', { name: '批量放大…', exact: true }).click();
    await page.getByRole('dialog', { name: '批量放大设置' }).waitFor();
    await page.getByRole('dialog', { name: '批量放大设置' }).getByText('2 张图片', { exact: true }).waitFor();
    await screenshot(page, 'panel-batch-assets'); await context.close();
  });
  assert.deepEqual(errors, [], '生产面板控制台错误');
  assert.ok(requests.every(request => request.method === 'GET'), '不得提交生成或付费请求');
} finally {
  await writeFile(join(evidence, extraOnly ? 'panels-extra.json' : 'panels.json'), JSON.stringify({ checks, errors, externalRequests: requests, screenshots }, null, 2) + '\n');
  await browser?.close(); await new Promise(resolve => server.httpServer.close(resolve));
}
