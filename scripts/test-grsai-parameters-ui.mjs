// Grsai 参数与结果快照：真实界面、独立浏览器存储，所有模型网络均拦截。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile, stat } from 'node:fs/promises';
import { resolve, join, relative, isAbsolute } from 'node:path';
import { createServer } from './qa/p13-integ-vite.mjs';

const root = process.cwd();
const cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/grsai/ui/cache');
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/grsai/ui');
const phase = process.env.MOMO_QA_PHASE ?? 'after';
const inside = file => { const rel = relative(root, file); return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('../') && !rel.startsWith('..\\'); };
for (const file of [cache, evidence]) assert.ok(/^G:[\\/]/i.test(file) && inside(file), '缓存与证据必须在当前 G 盘工作区');
const temp = resolve('work/build-cache/grsai/tmp');
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = temp;
for (const dir of [cache, evidence, temp]) await mkdir(dir, { recursive: true });
const port = Number(process.env.MOMO_QA_PORT ?? 2096);
assert.ok(Number.isInteger(port) && port >= 1 && port <= 65535, 'Grsai QA 端口必须是 1–65535 的整数');
const origin = 'http://127.0.0.1:' + port;
const require = createRequire(import.meta.url);
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const checks = [], screenshots = [], errors = [], blockedRequests = [], layouts = [];
let browser, context, page, requestBoundaryTransforms = 0;
const server = await createServer({ root, configFile: false, configLoader: 'runner', cacheDir: join(cache, 'vite'), logLevel: 'error',
  esbuild: { jsx: 'automatic' }, optimizeDeps: { entries: ['index.html'] },
  server: { host: '127.0.0.1', port, strictPort: true, hmr: false, open: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } },
  plugins: [{ name: 'grsai-ui-offline-request-boundary', enforce: 'pre', transform(source, id) {
    if (!id.replaceAll('\\', '/').split('?')[0].endsWith('/src/core/services/http.ts')) return;
    const needle = '): Promise<Response> {\n  const started = performance.now();';
    const normalized = source.replaceAll('\r\n', '\n');
    assert.ok(normalized.includes(needle), '离线请求边界必须准确定位');
    requestBoundaryTransforms++;
    return normalized.replace(needle, '): Promise<Response> {\n  (window as unknown as { __grsaiUiModelCalls: number }).__grsaiUiModelCalls++;\n  throw new Error("QA：禁止提交模型请求");\n  const started = performance.now();');
  } }],
});

async function frames(count = 4) { await page.evaluate(async count => { for (let i = 0; i < count; i++) await new Promise(resolve => requestAnimationFrame(resolve)); }, count); }
async function check(name, run) {
  const started = Date.now();
  try { const detail = await run(); checks.push({ name, passed: true, elapsedMs: Date.now() - started, ...(detail === undefined ? {} : { detail }) }); console.log('PASS ' + name); }
  catch (error) { checks.push({ name, passed: false, elapsedMs: Date.now() - started, error: error.stack ?? String(error) }); console.error('FAIL ' + name + ': ' + error.message); }
}
const panel = () => page.locator('.image-params-pop');
const review = () => page.locator('.input-review-pop');
const data = () => page.evaluate(() => window.__momo.useBoard.getState().nodes.find(n => n.id === 'grsai-ui-node').data);
async function setData(patch) { await page.evaluate(patch => window.__momo.useBoard.getState().updateData('grsai-ui-node', patch), patch); await frames(); }
async function openParams() { await page.keyboard.press('Escape'); await page.locator('.gen-panel button[title="生成参数"]').click(); await panel().waitFor(); }
async function openReview() { await page.keyboard.press('Escape'); await page.locator('.gen-panel button[title="生成输入"]').click(); await review().waitFor(); }
async function screenshot(name) { const file = join(evidence, name); await page.screenshot({ path: file, animations: 'disabled' }); screenshots.push({ file: name, bytes: (await stat(file)).size }); }
async function geometry(pop, label) {
  const value = await pop.evaluate(element => { const r = element.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth, viewport: { width: innerWidth, height: innerHeight } }; });
  layouts.push({ label, ...value });
  assert.ok(value.left >= 7 && value.right <= value.viewport.width - 7, '浮层必须处于视口内');
  assert.ok(value.top >= 7 && value.bottom <= value.viewport.height - 7, '浮层必须处于视口内');
  assert.ok(value.scrollWidth <= value.clientWidth + 1, '浮层不可横向溢出');
}
async function fixture(migrated) {
  await page.keyboard.press('Escape');
  const value = await page.evaluate(async migrated => {
    const { useSettings } = await import('/src/core/stores/settingsStore.ts');
    const proto = { id: 'grsai-ui-proto', name: 'Grsai 生图', role: 'image', submit: { method: 'POST', url: '{{baseUrl}}/v1/api/generate', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer {{apiKey}}' }, body: '{"model":"{{model}}","prompt":"{{prompt}}","images":{{?images}}{{images}}{{/images}}{{^images}}[]{{/images}},"aspectRatio":"1:1","imageSize":"1K","replyType":"json"}' }, resultPath: 'results[].url', verifiedAt: 7 };
    const provider = { id: 'grsai-ui', name: '离线 Grsai', baseUrl: migrated ? 'https://grsai.dakka.com.cn' : 'https://fixture.invalid', apiKey: '', models: { image: { protocol: 'custom:grsai-ui-proto', models: ['nano-banana-2.1'] } } };
    const settings = { ...useSettings.getState().settings, customProtocols: [proto], models: { providers: [provider], defaults: { image: 'grsai-ui::nano-banana-2.1' } } };
    if (migrated) useSettings.getState().importSettings(settings);
    else useSettings.setState({ settings });
    window.__momo.useBoard.setState({ nodes: [{ id: 'grsai-ui-node', type: 'imageGen', position: { x: 120, y: 100 }, selected: true,
      data: { prompt: '桌面上的一只花瓶', aspect: '16:9', resolution: '4K', quality: 'auto', count: 1, parallel: 1, status: 'idle', modelId: 'grsai-ui::nano-banana-2.1' } }], edges: [] });
    window.__momo.useUi.setState({ genPanelSuppressed: false, agentOpen: false });
    return useSettings.getState().settings.customProtocols.find(p => p.id === 'grsai-ui-proto')?.submit.body;
  }, migrated);
  await frames(); await page.locator('.gen-panel').waitFor();
  return value;
}
async function resultFixture(kind) {
  await page.evaluate(async kind => {
    const { imageRequestNotice } = await import('/src/core/imageInfo.ts');
    const base = { selectedAspect: '16:9', selectedResolution: '4K', requestSpecKnown: true, protocolId: 'grsai-ui-proto', protocolName: 'Grsai 生图' };
    const spec = kind === 'missing' ? base : kind === 'fixed' ? { ...base, requestedAspect: '1:1', requestedResolution: '1K', fixedParameters: ['aspect', 'resolution'] }
      : { ...base, requestedAspect: '16:9', requestedResolution: '4K' };
    const actual = kind === 'fixed' ? { w: 1024, h: 1024 } : kind === 'consistent' ? { w: 4096, h: 2304 } : { w: 1376, h: 768 };
    const canvas = document.createElement('canvas'); canvas.width = actual.w; canvas.height = actual.h;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#c8c8c8'; ctx.fillRect(0, 0, actual.w, actual.h);
    const src = canvas.toDataURL('image/png');
    window.__momo.useBoard.getState().updateData('grsai-ui-node', { results: [src], picked: 0, status: 'done', resultDiagnostics: [{ ...spec, actual, notice: imageRequestNotice(spec, actual) }] });
  }, kind);
  await frames(); await openReview();
}

try {
  await server.listen();
  browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', downloadsPath: join(cache, 'downloads'), args: ['--disk-cache-dir=' + join(cache, 'chrome-cache')], env: process.env });
  context = await browser.newContext({ viewport: { width: 1366, height: 1000 }, serviceWorkers: 'block' });
  await context.route('**/*', route => { const url = new URL(route.request().url()); if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) return route.continue(); blockedRequests.push({ method: route.request().method(), url: route.request().url() }); return route.abort(); });
  await context.addInitScript(() => {
    window.__grsaiUiModelCalls = 0; localStorage.clear();
    localStorage.setItem('momo:settings.json:v4', JSON.stringify({ theme: 'light', onboarding: { skipped: true }, save: { autoSave: false }, models: { providers: [], defaults: {} } }));
    localStorage.setItem('momo:boards.json:v1', JSON.stringify({ order: ['grsai-ui'], activeId: 'grsai-ui', boards: { 'grsai-ui': { meta: { id: 'grsai-ui', name: 'Grsai · 离线参数验收', createdAt: 1, updatedAt: 1, viewport: { x: 100, y: 80, zoom: 1 } }, nodes: [], edges: [] } }, archived: {} }));
    localStorage.setItem('momo:assets.json:v1', JSON.stringify({ items: [], folders: [], trash: [] }));
  });
  page = await context.newPage(); page.setDefaultTimeout(7000); page.on('pageerror', error => errors.push(error.stack ?? error.message));
  await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 120000 }); await page.locator('.react-flow').waitFor({ timeout: 120000 }); await page.waitForFunction(() => window.__momo?.useBoard.getState().loaded);
  await check('旧固定模板不显示比例/分辨率，显示底注，保存值不清空', async () => {
    await fixture(false); await openParams();
    assert.equal(await panel().locator('.gp-grid.ratios').count(), 0, '固定模板没有接入比例，不应显示有效比例控件');
    assert.equal(await panel().getByRole('button', { name: '4K', exact: true }).count(), 0, '固定模板没有接入分辨率');
    assert.match(await panel().locator('.gp-hidden-notice').innerText(), /此协议未接入：比例、分辨率（不会发送）/);
    assert.equal((await data()).aspect, '16:9'); assert.equal((await data()).resolution, '4K');
  });
  if (phase !== 'red') {
    await check('模板未知时保留比例/分辨率入口，不清空节点保存值', async () => {
      await page.keyboard.press('Escape');
      await page.evaluate(async () => {
        const { useSettings } = await import('/src/core/stores/settingsStore.ts');
        useSettings.setState(s => ({ settings: { ...s.settings, customProtocols: [] } }));
      }); await frames(); await openParams();
      assert.equal(await panel().locator('.gp-grid.ratios').count(), 1); assert.equal(await panel().getByRole('button', { name: '4K', exact: true }).count(), 1);
      assert.equal((await data()).aspect, '16:9'); assert.equal((await data()).resolution, '4K');
    });
    await check('设置导入执行迁移后控件恢复，旧节点值保留', async () => {
      const body = await fixture(true); assert.ok(body.includes('{{aspect}}') && body.includes('{{resolution}}'), '已保存协议必须经设置加载迁移'); await openParams();
      assert.equal(await panel().locator('.gp-grid.ratios').count(), 1); assert.equal(await panel().getByRole('button', { name: '4K', exact: true }).count(), 1);
      assert.doesNotMatch(await panel().innerText(), /此协议未接入：比例、分辨率/);
      await panel().getByRole('button', { name: '9:16', exact: true }).click(); await panel().getByRole('button', { name: '2K', exact: true }).click();
      assert.equal((await data()).aspect, '9:16'); assert.equal((await data()).resolution, '2K'); await setData({ aspect: '16:9', resolution: '4K' });
    });
    await check('三种结果提示区分未发送/模板写死/返回低档，始终读取结果快照', async () => {
      for (const kind of ['missing', 'fixed', 'low']) {
        await resultFixture(kind); const text = await review().locator('.image-result-notice').innerText();
        if (kind === 'missing') { assert.match(text, /本次请求未按所选规格发送/); assert.match(text, /未发送/); }
        if (kind === 'fixed') { assert.match(text, /实际发送 1:1 · 1K/); assert.match(text, /当前协议模板写死/); assert.doesNotMatch(text, /服务商.*降档/); }
        if (kind === 'low') { assert.match(text, /已按 4K 请求/); assert.match(text, /1376×768/); assert.match(text, /低于所选档位/); assert.doesNotMatch(text, /未按所选规格发送/); }
        await setData({ aspect: '1:1', resolution: '1K' }); assert.equal(await review().locator('.image-result-notice').innerText(), text, '编辑下次参数不得改变旧结果说明'); await setData({ aspect: '16:9', resolution: '4K' });
      }
      await resultFixture('consistent'); assert.equal((await data()).resultDiagnostics[0].notice, undefined); assert.doesNotMatch(await review().locator('.image-result-notice').innerText(), /未按所选|低于所选|模板写死/);
    });
    await check('协议偏差提示可打开模型设置', async () => {
      await resultFixture('fixed'); await review().getByRole('button', { name: /查看协议/ }).click();
      await page.waitForFunction(() => window.__momo.useUi.getState().settingsOpen);
      assert.deepEqual(await page.evaluate(() => ({ open: window.__momo.useUi.getState().settingsOpen, tab: window.__momo.useUi.getState().settingsTab })), { open: true, tab: 'models' });
      await page.evaluate(() => window.__momo.useUi.setState({ settingsOpen: false })); await frames();
    });
    await check('三主题与窄窗口截图：隐藏底注、迁移正常、三类结果提示', async () => {
      for (const theme of ['light', 'dark', 'black']) {
        await page.evaluate(async theme => { const { useSettings } = await import('/src/core/stores/settingsStore.ts'); useSettings.getState().update('theme', theme); }, theme);
        for (const narrow of [false, true]) {
          await page.setViewportSize({ width: narrow ? 370 : 1366, height: 1000 }); await frames();
          const suffix = theme + (narrow ? '-narrow' : '');
          await fixture(false); await openParams(); await panel().locator('.gp-hidden-notice').scrollIntoViewIfNeeded(); await frames(); await geometry(panel(), 'hidden-' + suffix); await screenshot('hidden-' + suffix + '.png');
          await fixture(true); await openParams(); await geometry(panel(), 'migrated-' + suffix); await screenshot('migrated-' + suffix + '.png');
          for (const kind of ['missing', 'fixed', 'low']) { await resultFixture(kind); await review().locator('.image-result-notice').scrollIntoViewIfNeeded(); await frames(); await geometry(review(), kind + '-' + suffix); await screenshot(kind + '-' + suffix + '.png'); }
        }
      }
    });
    await check('设置展示实际模板接入，恢复按钮只还原规格且重载不重复迁移', async () => {
      await page.setViewportSize({ width: 1366, height: 1000 });await fixture(true);await page.keyboard.press('Escape');
      await page.evaluate(() => window.__momo.useUi.getState().openSettings('models'));
      await page.locator('.pcard').filter({ hasText: '离线 Grsai' }).click();
      const summary = page.getByText('当前图片协议：Grsai 生图 · 参数接入', { exact: true });await summary.click();
      const details = summary.locator('..');assert.match(await details.innerText(), /比例：跟随节点设置；分辨率：跟随节点设置/);
      for (const theme of ['light', 'dark', 'black']) {
        await page.evaluate(async theme => { const { useSettings } = await import('/src/core/stores/settingsStore.ts');useSettings.getState().update('theme', theme); }, theme);
        await frames();await screenshot('protocol-settings-' + theme + '.png');
      }
      await details.getByRole('button', { name: '恢复迁移前规格' }).click();
      await page.waitForFunction(async () => { const { useSettings } = await import('/src/core/stores/settingsStore.ts');return useSettings.getState().settings.protocolBackups.some(b => b.restoredAt != null); });
      const restored = await page.evaluate(async () => {
        const { useSettings } = await import('/src/core/stores/settingsStore.ts');const before = structuredClone(useSettings.getState().settings);
        useSettings.getState().importSettings(before);const after = useSettings.getState().settings;
        return { body: after.customProtocols[0].submit.body, unchanged: JSON.stringify(after.customProtocols) === JSON.stringify(before.customProtocols), backups: after.protocolBackups.length };
      });
      assert.match(restored.body, /"aspectRatio":"1:1"/);assert.match(restored.body, /"imageSize":"1K"/);assert.equal(restored.unchanged, true);assert.equal(restored.backups, 1);
      assert.match(await details.innerText(), /未接入/);assert.equal((await data()).aspect, '16:9');assert.equal((await data()).resolution, '4K');
      await page.evaluate(() => window.__momo.useUi.setState({ settingsOpen: false }));
    });
    await check('浏览器没有异常、未调用模型或外部网络', async () => { assert.deepEqual(errors, []); assert.ok(requestBoundaryTransforms > 0); assert.equal(await page.evaluate(() => window.__grsaiUiModelCalls), 0); assert.deepEqual(blockedRequests, []); });
  }
} catch (error) { checks.push({ name: '浏览器夹具初始化或执行', passed: false, error: error.stack ?? String(error) }); console.error(error.stack ?? error); }
finally {
  const result = { phase, exitCode: checks.some(c => !c.passed) ? 1 : 0, pass: checks.filter(c => c.passed).length, fail: checks.filter(c => !c.passed).length, checks, screenshots, layouts, errors, blockedRequests, requestBoundaryTransforms, modelCalls: page ? await page.evaluate(() => window.__grsaiUiModelCalls).catch(() => null) : null };
  await writeFile(join(evidence, phase === 'red' ? 'red-results.json' : 'results.json'), JSON.stringify(result, null, 2)); await context?.close(); await browser?.close(); await server.close();
  console.log(JSON.stringify({ phase, pass: result.pass, fail: result.fail, exitCode: result.exitCode, screenshots: screenshots.length })); process.exitCode = result.exitCode;
}
