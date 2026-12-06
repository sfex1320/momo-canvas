/** GPT Image 2.6 参数：真实 App 界面，隔离服务请求；不提交模型请求。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile, stat } from 'node:fs/promises';
import { resolve, join, relative, isAbsolute } from 'node:path';
import { createServer } from './qa/p13-integ-vite.mjs';

const root = process.cwd();
const cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/g26-ui/params');
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/g26/ui/params');
const phase = process.env.MOMO_QA_PHASE ?? 'after';
const inside = file => { const rel = relative(root, file); return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('../') && !rel.startsWith('..\\'); };
for (const path of [cache, evidence]) assert.ok(/^G:[\\/]/i.test(path) && inside(path), '缓存与证据必须在当前 G 盘工作区');
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = cache;
await mkdir(cache, { recursive: true }); await mkdir(evidence, { recursive: true });
const port = Number(process.env.MOMO_QA_PORT);
assert.ok(Number.isInteger(port) && port >= 1 && port <= 65535, '请提供合法的 MOMO_QA_PORT');
const origin = 'http://127.0.0.1:' + port;
const require = createRequire(import.meta.url);
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const checks = [], screenshots = [], errors = [], blockedRequests = [], layouts = [];
let browser, context, page, requestBoundaryTransforms = 0;
const server = await createServer({ root, configFile: false, cacheDir: join(cache, 'vite'), logLevel: 'error',
  esbuild: { jsx: 'automatic' }, optimizeDeps: { entries: ['index.html'] },
  server: { host: '127.0.0.1', port, strictPort: true, hmr: false, open: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } },
  plugins: [{ name: 'g26-gen-offline-request-boundary', enforce: 'pre', transform(source, id) {
    if (!id.replaceAll('\\', '/').split('?')[0].endsWith('/src/core/services/http.ts')) return;
    const needle = '): Promise<Response> {\n  const started = performance.now();';
    const normalized = source.replaceAll('\r\n', '\n');
    assert.ok(normalized.includes(needle), '离线请求边界必须准确定位，禁止漏掉真实请求');
    requestBoundaryTransforms++;
    return normalized.replace(needle, '): Promise<Response> {\n  (window as unknown as { __g26RequestCalls: number }).__g26RequestCalls++;\n  throw new Error("QA：参数测试禁止发起模型请求");\n  const started = performance.now();');
  } }],
});

async function frames(count = 4) { await page.evaluate(async count => { for (let i = 0; i < count; i++) await new Promise(resolve => requestAnimationFrame(resolve)); }, count); }
async function check(name, run) {
  const started = Date.now();
  try { const detail = await run(); checks.push({ name, passed: true, elapsedMs: Date.now() - started, ...(detail === undefined ? {} : { detail }) }); console.log('PASS ' + name); }
  catch (error) { checks.push({ name, passed: false, elapsedMs: Date.now() - started, error: error.stack ?? String(error) }); console.error('FAIL ' + name + ': ' + error.message); }
}
const panel = () => page.locator('.image-params-pop');
const output = () => panel().getByRole('button', { name: '输出', exact: true });
const complexity = () => panel().getByRole('button', { name: '复杂度', exact: true });
const data = () => page.evaluate(() => window.__momo.useBoard.getState().nodes.find(n => n.id === 'g26-params').data);
async function setData(patch) { await page.evaluate(patch => window.__momo.useBoard.getState().updateData('g26-params', patch), patch); await frames(); }
async function openParams() {
  if (!await panel().count()) await page.locator('.gen-panel button[title="生成参数"]').click();
  await panel().waitFor();
}
async function select(trigger, label) {
  await trigger.click();
  await page.locator('.pop-layer .pop-item').filter({ has: page.locator('.pi-label', { hasText: new RegExp('^' + label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$') }) }).click();
  await frames();
}
async function chooseOutput(label) { await openParams(); await select(output(), label); }
async function model(key) {
  await page.keyboard.press('Escape');
  const picker = page.locator('.gen-panel .model-picker .pop-trigger');
  await picker.click(); await page.locator('.mp-layer .pop-item').filter({ has: page.locator('.pi-label', { hasText: new RegExp('^' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$') }) }).click();
  await frames(); await openParams();
}
async function screenshot(name) {
  const path = join(evidence, name); await page.screenshot({ path, animations: 'disabled' });
  screenshots.push({ file: name, bytes: (await stat(path)).size });
}
async function geometry(label) {
  const value = await panel().evaluate(element => {
    const r = element.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth, viewport: { width: innerWidth, height: innerHeight } };
  });
  const fields = await panel().evaluate(element => [...element.querySelectorAll('.gpt26-frames label')].map(label => {
    const bounds = label.getBoundingClientRect(), control = label.querySelector('.pop-wrap,input').getBoundingClientRect();
    return { name: label.textContent, left: control.left, right: control.right, fieldLeft: bounds.left, fieldRight: bounds.right };
  }));
  await panel().evaluate(element => {
    for(const field of element.querySelectorAll('.gpt26-field')) {
      const r=field.getBoundingClientRect();
      for(const child of field.children) {
        const c=child.getBoundingClientRect();
        if(c.bottom>r.bottom+1)throw Error('网格被压缩导致控件越过字段下沿');
      }
    }
  });
  for (const field of fields) assert.ok(field.left >= field.fieldLeft - 1 && field.right <= field.fieldRight + 1, 'GIF 控件不能越过本列遮挡邻项：' + JSON.stringify(field));
  layouts.push({ label, ...value, fields });
  assert.ok(value.left >= 7 && value.right <= value.viewport.width - 7, '浮层横向必须留在视口内');
  assert.ok(value.top >= 7 && value.bottom <= value.viewport.height - 7, '浮层纵向必须留在视口内');
  assert.ok(value.scrollWidth <= value.clientWidth + 1, '浮层不可横向溢出');
  return value;
}

try {
  await server.listen();
  browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    downloadsPath: join(cache, 'downloads'), args: ['--disk-cache-dir=' + join(cache, 'chrome-cache')], env: process.env });
  context = await browser.newContext({ viewport: { width: 1366, height: 1000 }, serviceWorkers: 'block' });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
    blockedRequests.push({ method: route.request().method(), url: route.request().url() }); return route.abort();
  });
  await context.addInitScript(() => {
    window.__g26RequestCalls = 0;
    localStorage.clear();
    localStorage.setItem('momo:settings.json:v4', JSON.stringify({ theme: 'light', codexChatEnabled: false, codexImageEnabled: false, onboarding: { skipped: true }, save: { autoSave: false }, models: { providers: [], defaults: {} } }));
    localStorage.setItem('momo:boards.json:v1', JSON.stringify({ order: ['g26-ui'], activeId: 'g26-ui', boards: { 'g26-ui': { meta: { id: 'g26-ui', name: 'GPT Image 2.6 · 参数验收', createdAt: 1, updatedAt: 1, viewport: { x: 100, y: 80, zoom: 1 } }, nodes: [], edges: [] } }, archived: {} }));
    localStorage.setItem('momo:assets.json:v1', JSON.stringify({ items: [], folders: [], trash: [] }));
  });
  page = await context.newPage(); page.setDefaultTimeout(5000);
  page.on('pageerror', error => errors.push(error.stack ?? error.message));
  await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.locator('.react-flow').waitFor({ timeout: 120000 });
  await page.waitForFunction(() => window.__momo?.useBoard.getState().loaded);
  await page.evaluate(async () => {
    const { useSettings } = await import('/src/core/stores/settingsStore.ts');
    const providers = [
      { id: 'g26-openai', name: '离线 OpenAI', baseUrl: 'https://example.invalid/v1', apiKey: 'qa-offline', models: { image: { protocol: 'openai', models: ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst', 'gpt-image-2.5', 'flux-image'] } } },
      { id: 'g26-custom', name: '离线其他协议', baseUrl: 'https://example.invalid', apiKey: 'qa-offline', models: { image: { protocol: 'custom:qa', models: ['gpt-image-2.6-flare-custom'] } } },
    ];
    useSettings.setState(s => ({ settings: { ...s.settings, modelPickerMode: 'flat', models: { providers, defaults: { image: 'g26-openai::gpt-image-2.6-flare' } } } }));
    window.__momo.useBoard.setState({ nodes: [{ id: 'g26-params', type: 'imageGen', position: { x: 120, y: 100 }, selected: true,
      data: { prompt: '画一朵缓缓绽放的花', quality: 'auto', count: 3, parallel: 2, status: 'idle', modelId: 'g26-openai::gpt-image-2.6-flare' } }], edges: [] });
    window.__momo.useUi.setState({ genPanelSuppressed: false, agentOpen: false });
  });
  await page.locator('.gen-panel').waitFor(); await openParams();

  await check('2.6 Flare：输出与复杂度入口显示，旧节点默认静态图片/自动且不落盘', async () => {
    assert.equal(await output().count(), 1, '2.6 必须显示输出控件'); assert.equal(await complexity().count(), 1, '2.6 必须显示复杂度控件');
    assert.match(await output().innerText(), /静态图片/); assert.match(await complexity().innerText(), /自动/);
    const d = await data(); assert.equal(d.outputFormat, undefined); assert.equal(d.complexity, undefined);
    assert.equal(d.gifFrameCount, undefined); assert.equal(d.gifFrameMs, undefined);
    assert.equal(await panel().locator('.gp-seed').count(), 0, '不支持的种子控件直接隐藏');
  });

  if (phase !== 'red') {
    await check('输出与复杂度下拉：所有选项有图标；复杂度自动清除字段', async () => {
      await output().click(); const options = page.locator('.pop-layer .pop-item').filter({ hasText: /静态图片|动图 GIF|矢量 SVG/ });
      assert.equal(await options.count(), 3);
      for (const option of await options.all()) assert.ok(await option.locator('svg').count() >= 1, '输出选项必须有图标');
      await page.keyboard.press('Escape');
      await complexity().click();
      const complexityOptions = page.locator('.pop-layer .pop-item').filter({ has: page.locator('.pi-label', { hasText: /^(自动|低|中|高)$/ }) });
      assert.equal(await complexityOptions.count(), 4);
      for (const option of await complexityOptions.all()) assert.ok(await option.locator('svg').count() >= 1, '复杂度选项必须有图标');
      await page.keyboard.press('Escape');
      await select(complexity(), '低'); assert.equal((await data()).complexity, 'low');
      await select(complexity(), '中'); assert.equal((await data()).complexity, 'medium');
      await select(complexity(), '高'); assert.equal((await data()).complexity, 'high');
      await select(complexity(), '自动'); assert.equal((await data()).complexity, undefined);
      const info = panel().getByRole('button', { name: '复杂度说明', exact: true });
      await info.focus();
      assert.match(await page.getByRole('tooltip').innerText(), /越高越细致、越慢，不额外收费/);
      await page.keyboard.press('Escape');
      await complexity().focus(); await info.hover();
      assert.match(await page.getByRole('tooltip').innerText(), /越高越细致、越慢，不额外收费/);
      await page.keyboard.press('Escape');
    });
    await check('GIF：默认9帧/200毫秒与1.8秒总时长，权限/蒙版说明可见', async () => {
      await chooseOutput('动图 GIF');
      const frame = panel().getByRole('spinbutton', { name: '帧数', exact: true });
      const ms = panel().getByRole('spinbutton', { name: /每帧时长/ });
      assert.equal(await frame.inputValue(), '9'); assert.equal(await ms.inputValue(), '200');
      assert.match(await panel().innerText(), /总时长\s*1\.8\s*秒/);
      assert.match(await panel().innerText(), /需要账号开通 GIF 预览权限；不支持蒙版/);
      assert.equal((await data()).outputFormat, 'gif');
    });
    await check('GIF：帧数2–16、每帧20–2000毫秒，空值不保存成0；总时长随值更新', async () => {
      const frame = panel().getByRole('spinbutton', { name: '帧数', exact: true });
      const ms = panel().getByRole('spinbutton', { name: /每帧时长/ });
      assert.equal(await frame.getAttribute('min'), '2'); assert.equal(await frame.getAttribute('max'), '16');
      assert.equal(await ms.getAttribute('min'), '20'); assert.equal(await ms.getAttribute('max'), '2000');
      await ms.fill('2001'); await ms.blur(); assert.equal((await data()).gifFrameMs, 2000); assert.equal(await ms.inputValue(), '2000');
      await frame.fill('1'); await frame.blur(); assert.equal((await data()).gifFrameCount, 2); assert.equal(await frame.inputValue(), '2');
      await frame.fill('17'); await frame.blur(); assert.equal((await data()).gifFrameCount, 16); assert.equal(await frame.inputValue(), '16');
      await ms.fill('1'); await ms.blur(); assert.equal((await data()).gifFrameMs, 20); assert.equal(await ms.inputValue(), '20');
      assert.match(await panel().innerText(), /总时长\s*0\.32\s*秒/);
      await frame.fill(''); await frame.blur(); assert.equal((await data()).gifFrameCount, 16);
      await ms.fill(''); await ms.blur(); assert.equal((await data()).gifFrameMs, 20);
      await frame.fill('9'); await frame.blur(); await ms.fill('200'); await ms.blur();
      assert.match(await panel().innerText(), /总时长\s*1\.8\s*秒/);
    });
    await check('GIF 单帧尺寸默认自动、可沿用上方尺寸，选项带图标且解释总图上限', async () => {
      const size = panel().getByRole('button', { name: '单帧尺寸', exact: true });
      assert.match(await size.innerText(), /自动（推荐）/);assert.equal((await data()).gifSize, undefined);
      await size.click();const options = page.locator('.pop-layer .pop-item');assert.equal(await options.count(), 2);
      for (const option of await options.all()) assert.ok(await option.locator('svg').count());await page.keyboard.press('Escape');
      await select(size, '沿用上方尺寸');assert.equal((await data()).gifSize, 'inherit');
      await select(size, '自动（推荐）');assert.equal((await data()).gifSize, 'auto');
      assert.match(await panel().innerText(), /帧会拼成一张总图，总图长边不超过 3840；帧数越多，可用单帧越小/);
    });
    await check('GIF 与 SVG：透明背景禁用并说明，静态图片恢复型号原有能力判断', async () => {
      await chooseOutput('静态图片');
      const transparent = panel().getByRole('checkbox', { name: '透明背景', exact: true });
      const staticDisabled = await transparent.isDisabled();
      // 此工作区的核心支持表暂只登记2.5；如2.6静态不支持，保持真实能力表，不伪造core结果。
      await setData({ background: 'transparent' });
      await chooseOutput('动图 GIF'); assert.equal(await transparent.isDisabled(), true);
      assert.match(await panel().innerText(), /GIF.*不支持透明背景|不支持透明背景.*GIF/);
      assert.equal((await data()).background, undefined, '选择GIF需清楚关闭不兼容的透明背景');
      await chooseOutput('矢量 SVG'); assert.equal(await transparent.isDisabled(), true);
      assert.match(await panel().innerText(), /SVG.*不支持透明背景|不支持透明背景.*SVG/);
      await chooseOutput('静态图片'); assert.equal(await transparent.isDisabled(), staticDisabled);
      return { staticTransparencyDisabledByCurrentCore: staticDisabled };
    });
    await check('SVG：数量和并行锁为1，选择和重开旧保存值都统一限制', async () => {
      await setData({ count: 3, parallel: 2 }); await chooseOutput('矢量 SVG');
      assert.equal((await data()).count, 1); assert.equal((await data()).parallel, 1);
      assert.match(await page.locator('.gen-panel').innerText(), /单路\s*·\s*1 张/);
      assert.match(await panel().innerText(), /SVG.*只能.*1 张|SVG.*每次.*1 张/);
      assert.equal(await page.locator('.gen-panel button').filter({ hasText: /^\s*[23] 路\s*$/ }).count(), 0);
      await setData({ count: 4, parallel: 3 });
      assert.equal((await data()).count, 1); assert.equal((await data()).parallel, 1);
      await chooseOutput('静态图片');
      assert.equal(await page.locator('.gen-panel .gd-count .pop-trigger').count(), 2);
    });
    await check('SVG 生成模型和推理强度：选项带图标，自定义型号与自动清除可保存', async () => {
      await chooseOutput('矢量 SVG');
      const model = panel().getByRole('button', { name: 'SVG 生成模型', exact: true });
      const reasoning = panel().getByRole('button', { name: '推理强度', exact: true });
      assert.match(await model.innerText(), /不指定/);assert.match(await reasoning.innerText(), /自动/);
      await model.click();const options = page.locator('.pop-layer .pop-item');assert.equal(await options.count(), 5);
      for (const option of await options.all()) assert.ok(await option.locator('svg').count());
      assert.doesNotMatch((await options.allTextContents()).join(' '), /astra/);await page.keyboard.press('Escape');
      for (const value of ['gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6-luna']) { await select(model, value);assert.equal((await data()).svgModel, value); }
      for (const [label, value] of [['低','low'],['中','medium'],['高','high'],['自动',undefined]]) { await select(reasoning, label);assert.equal((await data()).svgReasoning, value); }
      await select(model, '自定义…');const custom = panel().getByRole('textbox', { name: '自定义 SVG 生成模型', exact: true });
      await custom.fill('o3');await custom.blur();assert.equal((await data()).svgModel, 'o3');await screenshot('params-svg-custom.png');
      await select(model, '不指定');assert.equal((await data()).svgModel, undefined);assert.equal(await custom.count(), 0);
      assert.match(await panel().innerText(), /部分账号必须指定；由该文本模型编写 SVG，按其用量另计费/);
    });
    await check('SVG 上游图片禁用发送并解释，断开后恢复；固定参考图同样拦截', async () => {
      const message = 'SVG 只能文字生成，不能带参考图：请断开上游图片，或改用静态图片/GIF';
      await page.evaluate(async () => {
        const { pixelsPng } = await import('/src/core/imagePixels.ts');
        const src = await pixelsPng({ width: 1, height: 1, data: new Uint8ClampedArray([20,70,180,255]) });
        window.__g26Ref = src;
        window.__momo.useBoard.setState(s => ({ nodes: [...s.nodes, { id: 'g26-ref', type: 'image', position: { x: 10, y: 10 }, data: { src, status: 'done' } }], edges: [{ id: 'g26-ref-edge', source: 'g26-ref', target: 'g26-params' }] }));
      });await frames();
      assert.equal(await page.locator('.gen-panel .gd-send').isDisabled(), true);assert.ok((await panel().innerText()).includes(message));
      assert.equal(await page.locator('.gen-panel .gd-send').getAttribute('title'), message);await panel().locator('.gpt26-controls').scrollIntoViewIfNeeded();await screenshot('params-svg-reference-blocked.png');
      await page.evaluate(() => window.__momo.useBoard.setState({ edges: [] }));await frames();
      assert.equal(await page.locator('.gen-panel .gd-send').isDisabled(), false);assert.ok(!(await panel().innerText()).includes(message));
      await setData({ referenceImages: [await page.evaluate(() => window.__g26Ref)] });
      assert.equal(await page.locator('.gen-panel .gd-send').isDisabled(), true);assert.ok((await panel().innerText()).includes(message));
      await chooseOutput('静态图片');assert.equal(await page.locator('.gen-panel .gd-send').isDisabled(), false);
      await setData({ referenceImages: undefined });
    });
    await check('SVG 模型与推理强度沿用上次设置，新节点默认值可恢复', async () => {
      await chooseOutput('矢量 SVG');await select(panel().getByRole('button', { name: 'SVG 生成模型', exact: true }), 'gpt-6.1-terra');
      await select(panel().getByRole('button', { name: '推理强度', exact: true }), '高');
      const prefs = await page.evaluate(async () => { const { genPrefFor } = await import('/src/core/stores/genPrefStore.ts');return genPrefFor('imageGen'); });
      assert.equal(prefs.svgModel, 'gpt-6.1-terra');assert.equal(prefs.svgReasoning, 'high');
    });
    await check('2.5/其他家族/非OpenAI协议：隐藏新控件，保留已存参数并说明已不发送', async () => {
      await chooseOutput('动图 GIF'); await select(complexity(), '高');
      const snapshot = await data();
      for (const value of ['gpt-image-2.5', 'flux-image', 'gpt-image-2.6-flare-custom']) {
        await model(value); assert.equal(await output().count(), 0); assert.equal(await complexity().count(), 0);
        assert.match(await panel().innerText(), /此模型不支持：/);
        const d = await data(); for (const key of ['outputFormat', 'gifFrameCount', 'gifFrameMs', 'complexity']) assert.equal(d[key], snapshot[key], '换型号不可清除 ' + key);
      }
      await model('gpt-image-2.6-sunburst'); assert.equal(await output().count(), 1); assert.match(await output().innerText(), /动图 GIF/); assert.match(await complexity().innerText(), /高/);
    });
    await check('老2.5和其他家族节点无新字段时不显示2.6提示', async () => {
      await setData({ outputFormat: undefined, complexity: undefined, gifFrameCount: undefined, gifFrameMs: undefined, gifSize: undefined, svgModel: undefined, svgReasoning: undefined });
      for (const value of ['gpt-image-2.5', 'flux-image']) { await model(value); assert.equal(await output().count(), 0); assert.doesNotMatch(await panel().innerText(), /当前型号不支持，已不发送/); }
      await model('gpt-image-2.6-flare');
    });
    await check('三主题与窄窗口：静态/GIF/SVG参数可操作、浮层无横向溢出并截图', async () => {
      for (const theme of ['light', 'dark', 'black']) {
        await page.evaluate(async theme => { const { useSettings } = await import('/src/core/stores/settingsStore.ts'); useSettings.getState().update('theme', theme); }, theme);
        await frames();
        for (const [label, suffix] of [['静态图片', 'static'], ['动图 GIF', 'gif'], ['矢量 SVG', 'svg']]) {
          await chooseOutput(label); await panel().locator('.gpt26-controls').scrollIntoViewIfNeeded(); await frames();
          await geometry(theme + '-' + suffix); await screenshot('params-' + theme + '-' + suffix + '.png');
        }
      }
      await page.setViewportSize({ width: 1014, height: 551 }); await frames();
      for (const [label, suffix] of [['静态图片', 'static'], ['动图 GIF', 'gif'], ['矢量 SVG', 'svg']]) {
        await chooseOutput(label);
        await panel().evaluate(element => { const controls = element.querySelector('.gpt26-controls'); element.scrollTop += controls.getBoundingClientRect().top - element.getBoundingClientRect().top - 24; });
        await frames();
        const visibleControls = await panel().evaluate(element => {
          const bounds = element.getBoundingClientRect();
          return [...element.querySelectorAll('.gpt26-controls .pop-trigger,.gpt26-controls input')].map(control => {
            const r = control.getBoundingClientRect(); return { name: control.getAttribute('aria-label'), visible: r.top >= bounds.top && r.bottom <= bounds.bottom };
          });
        });
        assert.ok(visibleControls.length >= 2 && visibleControls.every(control => control.visible), '窄窗截图必须完整显示新参数控件：' + JSON.stringify(visibleControls));
        await geometry('narrow-' + suffix); await screenshot('params-narrow-' + suffix + '.png');
      }
    });
    await check('隐藏参数保留数据，切回支持模型恢复；空值不显示底注', async () => {
      await page.setViewportSize({ width: 1366, height: 1000 });
      await model('gpt-image-2.6-flare');
      await setData({ outputFormat: undefined, seed: 0, negative: '文字、水印' });
      const seed = panel().locator('.gp-seed input'), negative = panel().getByPlaceholder('如：多余手指、文字水印、低质量、变形、模糊');
      assert.equal(await seed.count(), 0);assert.equal(await negative.count(), 0);
      assert.match(await panel().locator('.gp-hidden-notice').innerText(), /随机种子、反向提示词（已并入提示词）/);
      assert.equal((await data()).seed, 0);assert.equal((await data()).negative, '文字、水印');
      await model('flux-image');
      assert.equal(await seed.inputValue(), '0');assert.equal(await negative.inputValue(), '文字、水印');
      await model('gpt-image-2.6-flare');
      await setData({ seed: undefined, negative: '  ' });
      assert.equal(await panel().locator('.gp-hidden-notice').count(), 0);
      assert.doesNotMatch(await panel().innerText(), /自动按首图原尺寸请求；选择像素档位后/);
    });
    await check('并排布局、单项铺满、三主题与真正窄窗截图', async () => {
      const ref = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mP8/x8AAwMCAO+jhWQAAAAASUVORK5CYII=';
      async function reference(on) {
        await page.evaluate(({on,ref}) => {
          const b=window.__momo.useBoard;
          b.setState(s=>({nodes:[...s.nodes.filter(n=>n.id!=='ux-ref'),...(on?[{id:'ux-ref',type:'image',position:{x:650,y:80},data:{src:ref,name:'参考图'}}]:[])],edges:on?[{id:'ux-ref-edge',source:'ux-ref',target:'g26-params'}]:[]}));
        },{on,ref});await frames();
      }
      async function pair(narrow, kind) {
        const bounds=await panel().evaluate(element=>{
          const controls=kind => [...element.querySelectorAll(kind)].map(e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,bottom:r.bottom}});
          return {fields:controls('.gpt26-controls > .gpt26-field'), creative:controls('.gp-param-pair:not(.gpt26-controls) > .gp-param-field')};
        });
        if(kind==='gpt') {
          assert.equal(bounds.fields.length,2);
          if(narrow) assert.ok(bounds.fields[1].y>=bounds.fields[0].bottom,'窄浮层字段应换行');
          else {assert.ok(Math.abs(bounds.fields[0].y-bounds.fields[1].y)<1,'输出/复杂度应并排');assert.ok(Math.abs(bounds.fields[0].w-bounds.fields[1].w)<1);}
        }
        if(bounds.creative.length===1) assert.ok(bounds.creative[0].w> (narrow?240:340),'单项必须铺满');
        if(bounds.creative.length===2&&!narrow) assert.ok(Math.abs(bounds.creative[0].y-bounds.creative[1].y)<1,'创意度/种子应并排');
        return bounds;
      }
      for(const theme of ['light','dark','black']) {
        await page.evaluate(async theme=>{const {useSettings}=await import('/src/core/stores/settingsStore.ts');useSettings.getState().update('theme',theme)},theme);
        for(const narrow of [false,true]) {
          await page.setViewportSize({width:narrow?370:1366,height:1000});await frames();
          for(const hasRef of [false,true]) {
            await model('gpt-image-2.6-flare');await setData({seed:42,negative:'文字、水印'});await reference(hasRef);
            await panel().locator('.gpt26-controls').scrollIntoViewIfNeeded();await frames();
            await pair(narrow,'gpt');await geometry(theme+'-gpt-'+hasRef+'-'+narrow);
            await screenshot('ux-'+theme+'-gpt-'+(hasRef?'ref':'text')+(narrow?'-narrow':'')+'.png');
          }
          await model('flux-image');await reference(true);await panel().locator('.gp-seed').scrollIntoViewIfNeeded();await frames();
          await pair(narrow,'flux');await geometry(theme+'-flux-'+narrow);
          await screenshot('ux-'+theme+'-flux'+(narrow?'-narrow':'')+'.png');
        }
      }
      await reference(false);
      await page.setViewportSize({width:1366,height:1000});
    });
    await check('代表模型面板集合与共用能力一致，旧值切换不清除', async () => {
      const cases=[['gpt-image-2.6-flare','openai',false,true],['gpt-image-2.5','openai',false,false],['gemini-2.5-flash-image','gemini',false,false],['nano-banana','openai',true,false],['seedream-4','openai',true,false],['flux-dev','openai',true,false],['qwen-image','openai',true,false],['kolors','openai',true,false],['relay-unknown','openai',true,false],['default','codex',false,false],['gpt-image-2.6-unknown','custom:unresolved',true,false]];
      for(const [name,protocol,fields,outputFields] of cases) {
        await page.evaluate(async ({name,protocol})=>{
          const {useSettings}=await import('/src/core/stores/settingsStore.ts');
          useSettings.setState(s=>({settings:{...s.settings,models:{...s.settings.models,providers:[...s.settings.models.providers.filter(p=>p.id!=='ux-matrix'),{id:'ux-matrix',name:'离线模型',baseUrl:'https://example.invalid/v1',apiKey:'qa-offline',models:{image:{protocol,models:[name]}}}]}}}));
          window.__momo.useBoard.getState().updateData('g26-params',{modelId:'ux-matrix::'+name,seed:42,negative:'文字、水印',outputFormat:'png',complexity:undefined});
        },{name,protocol});await frames();await openParams();
        assert.equal(await panel().locator('.gp-seed input').count(),fields?1:0,name+'种子');
        assert.equal(await panel().locator('textarea').count(),fields?1:0,name+'反向提示');
        assert.equal(await output().count(),outputFields?1:0,name+'输出');
        if(protocol==='custom:unresolved')assert.equal(await panel().locator('.gp-sec-title').filter({hasText:/^生成质量/}).count(),1,'未知模板保留质量入口');
        const saved=await data();assert.equal(saved.seed,42);assert.equal(saved.negative,'文字、水印');
      }
    });
    await check('视频与音频显隐、原值恢复和三主题窄窗口截图', async () => {
      await page.keyboard.press('Escape');
      await page.evaluate(async()=>{
        const {useSettings}=await import('/src/core/stores/settingsStore.ts');
        useSettings.setState(s=>({settings:{...s.settings,models:{...s.settings.models,providers:[...s.settings.models.providers,{id:'ux-video',name:'离线视频',baseUrl:'https://example.invalid',apiKey:'qa',models:{video:{protocol:'google',models:['veo-3']}}},{id:'ux-ark',name:'离线首尾帧',baseUrl:'https://example.invalid',apiKey:'qa',models:{video:{protocol:'ark',models:['seedance-2.0']}}}]}}}));
        window.__momo.useBoard.setState({nodes:[{id:'ux-video-node',type:'videoGen',selected:true,position:{x:120,y:100},data:{status:'idle',prompt:'风吹麦田',modelId:'ux-video::veo-3',audio:false,useTail:true,refMode:'reference',duration:'5',resolution:'720p',aspect:'16:9'}}],edges:[]});
      });await frames();
      const pop=()=>page.locator('.video-params-pop');
      await page.locator('.gen-panel button[title="生成参数"]').click();await pop().waitFor();
      assert.equal(await pop().getByRole('checkbox').count(),0,'Google原请求不发音频或尾帧');
      assert.match(await pop().locator('.gp-hidden-notice').innerText(),/生成音频、尾帧过渡、参考图模式/);
      const snapshot=await page.evaluate(()=>window.__momo.useBoard.getState().nodes[0].data);
      for(const theme of ['light','dark','black']) {
        await page.evaluate(async theme=>{const {useSettings}=await import('/src/core/stores/settingsStore.ts');useSettings.getState().update('theme',theme)},theme);
        for(const narrow of [false,true]) {
          await page.setViewportSize({width:narrow?370:1366,height:1000});await frames();
          const bounds=await pop().evaluate(e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,w:innerWidth,scroll:e.scrollWidth,client:e.clientWidth}});
          assert.ok(bounds.left>=7&&bounds.right<=bounds.w-7);assert.ok(bounds.scroll<=bounds.client+1,'视频窄窗不能溢出');
          await screenshot('ux-'+theme+'-video'+(narrow?'-narrow':'')+'.png');
        }
      }
      await page.evaluate(()=>window.__momo.useBoard.getState().updateData('ux-video-node',{modelId:'ux-ark::seedance-2.0'}));await frames();
      assert.equal(await pop().getByRole('checkbox',{name:'生成音频',exact:true}).count(),1);
      assert.equal(await pop().getByRole('checkbox',{name:/尾帧过渡/}).count(),1);
      const saved=await page.evaluate(()=>window.__momo.useBoard.getState().nodes[0].data);
      for(const key of ['audio','useTail','refMode','duration','resolution','aspect'])assert.equal(saved[key],snapshot[key]);
      // 海螺没有独立比例选择器，但旧节点的比例仍会参与原请求尺寸，不能误称已不发送。
      await page.evaluate(async()=>{
        const {useSettings}=await import('/src/core/stores/settingsStore.ts');
        useSettings.setState(s=>({settings:{...s.settings,models:{...s.settings.models,providers:[...s.settings.models.providers,{id:'ux-hailuo',name:'离线海螺',baseUrl:'https://example.invalid',apiKey:'qa',models:{video:{protocol:'openai',models:['hailuo-02']}}}]}}}));
        window.__momo.useBoard.getState().updateData('ux-video-node',{modelId:'ux-hailuo::hailuo-02',aspect:'9:16'});
      });await frames();
      assert.equal(await pop().locator('.gp-sec-title').filter({hasText:/^宽高比$/}).count(),0);
      assert.doesNotMatch(await pop().locator('.gp-hidden-notice').innerText(),/宽高比/);
      await page.keyboard.press('Escape');
      await page.evaluate(async()=>{
        const {useSettings}=await import('/src/core/stores/settingsStore.ts');
        useSettings.setState(s=>({settings:{...s.settings,customProtocols:[...s.settings.customProtocols,{id:'ux-no-voice',name:'无音色',role:'audio',submit:{url:'https://example.invalid',body:'{"text":"{{prompt}}"}'},resultPath:'url'}],models:{...s.settings.models,providers:[...s.settings.models.providers,{id:'ux-audio',name:'离线音频',baseUrl:'https://example.invalid',apiKey:'qa',models:{audio:{protocol:'custom:ux-no-voice',models:['music']}}},{id:'ux-tts',name:'离线配音',baseUrl:'https://example.invalid',apiKey:'qa',models:{audio:{protocol:'openai',models:['tts-1']}}}]}}}));
        window.__momo.useBoard.setState({nodes:[{id:'ux-audio-node',type:'audioGen',selected:true,position:{x:120,y:100},data:{status:'idle',text:'你好',modelId:'ux-audio::music',voice:'alloy'}}],edges:[]});
      });await frames();
      assert.equal(await page.locator('.gen-panel .gd-voice').count(),0);assert.match(await page.locator('.gen-panel').innerText(),/此模型不支持：音色/);
      await page.evaluate(()=>window.__momo.useBoard.getState().updateData('ux-audio-node',{modelId:'ux-tts::tts-1'}));await frames();
      assert.equal(await page.locator('.gen-panel .gd-voice').inputValue(),'alloy');
    });
    await check('角色卡质量与电商长图种子：不支持隐藏，换回模型仍可调整', async () => {
      await page.evaluate(async()=>{
        const {useSettings}=await import('/src/core/stores/settingsStore.ts');
        useSettings.setState(s=>({settings:{...s.settings,models:{...s.settings.models,providers:[...s.settings.models.providers,{id:'ux-codex-gpt',name:'离线会员',baseUrl:'https://example.invalid',apiKey:'qa',models:{image:{protocol:'codex',models:['gpt-image-2.6-flare']}}}]}}}));
        window.__momo.useBoard.setState({nodes:[{id:'ux-char',type:'charCard',selected:true,position:{x:120,y:100},data:{status:'idle',imageModelId:'ux-codex-gpt::gpt-image-2.6-flare',quality:'high',style:'auto',deliverables:['portrait'],prompts:{},results:{},outMode:'image'}}],edges:[]});
      });await frames();
      await page.locator('.gen-panel button[title="图片比例 / 分辨率"]').click();
      const shared=()=>page.locator('.gd-param-pop.gp-scope');await shared().waitFor();
      assert.equal(await shared().locator('.gp-sec-title').filter({hasText:/^质量$/}).count(),0);
      assert.match(await shared().innerText(),/此模型不支持：生成质量/);
      await page.evaluate(()=>window.__momo.useBoard.getState().updateData('ux-char',{imageModelId:'g26-openai::gpt-image-2.6-flare'}));await frames();
      assert.equal(await shared().locator('.gp-sec-title').filter({hasText:/^质量$/}).count(),1);
      assert.equal(await page.evaluate(()=>window.__momo.useBoard.getState().nodes[0].data.quality),'high');
      await page.keyboard.press('Escape');
      await page.evaluate(()=>window.__momo.useBoard.setState({nodes:[{id:'ux-ecom',type:'ecomImage',selected:true,position:{x:120,y:100},data:{status:'idle',imageModelId:'ux-codex-gpt::gpt-image-2.6-flare',seed:42,mode:'product',outMode:'image',slides:[],userRefs:[],sliceCount:6}}],edges:[]}));await frames();
      assert.equal(await page.locator('.gen-panel button[title="随机种子"]').count(),0);assert.match(await page.locator('.gen-panel').innerText(),/此模型不支持：随机种子/);
      await page.evaluate(()=>window.__momo.useBoard.getState().updateData('ux-ecom',{imageModelId:'g26-openai::flux-image'}));await frames();
      assert.equal(await page.locator('.gen-panel button[title="随机种子"]').count(),1);
      assert.equal(await page.evaluate(()=>window.__momo.useBoard.getState().nodes[0].data.seed),42);
    });
    await check('运行时和网络隔离：无页面异常、无模型调用', async () => {
      assert.deepEqual(errors, []); assert.ok(requestBoundaryTransforms > 0); assert.equal(await page.evaluate(() => window.__g26RequestCalls), 0); assert.deepEqual(blockedRequests, []);
    });
  }
} catch (error) {
  checks.push({ name: '浏览器夹具初始化或执行', passed: false, error: error.stack ?? String(error) }); console.error(error.stack ?? error);
} finally {
  const result = { phase, exitCode: checks.some(c => !c.passed) ? 1 : 0, pass: checks.filter(c => c.passed).length, fail: checks.filter(c => !c.passed).length,
    checks, screenshots, layouts, errors, blockedRequests, requestBoundaryTransforms, modelCalls: page ? await page.evaluate(() => window.__g26RequestCalls).catch(() => null) : null };
  await writeFile(join(evidence, phase === 'red' ? 'red-results.json' : 'results.json'), JSON.stringify(result, null, 2));
  await context?.close(); await browser?.close(); await server.close();
  console.log(JSON.stringify({ phase, pass: result.pass, fail: result.fail, exitCode: result.exitCode, screenshots: screenshots.length }));
  process.exitCode = result.exitCode;
}
