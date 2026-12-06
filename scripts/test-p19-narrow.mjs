/** P19：真实 App 的窄窗口标签、延迟面板避让与助手输入高度；全程离线。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile, stat } from 'node:fs/promises';
import { resolve, join, relative, isAbsolute } from 'node:path';
import { createServer } from './qa/p13-integ-vite.mjs';

const root = process.cwd(), cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p19-narrow/browser');
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/narrow');
const inside = file => { const rel = relative(root, file); return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('../') && !rel.startsWith('..\\'); };
for (const path of [cache, evidence]) assert.ok(/^G:[\\/]/i.test(path) && inside(path), '缓存与证据必须在当前 G 盘工作区');
for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = cache;
await mkdir(cache, { recursive: true }); await mkdir(evidence, { recursive: true });
const require = createRequire(import.meta.url);
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const port = Number(process.env.MOMO_QA_PORT ?? process.env.MOMO_QA_PORT_START ?? 2280);
assert.ok(Number.isInteger(port) && port >= 1 && port <= 65535, 'QA 端口必须是 1–65535 的整数');
const origin = 'http://127.0.0.1:' + port, checks = [], layouts = [], inputMetrics = [], screenshots = [], errors = [], blockedRequests = [], moduleRequests = [];
const phase = process.env.MOMO_QA_PHASE ?? 'after';
const transforms = { windowControls: 0, sysMonitor: 0 };
const server = await createServer({ root, configFile: false, cacheDir: join(cache, 'vite'), logLevel: 'error',
  esbuild: { jsx: 'automatic' }, optimizeDeps: { entries: ['index.html'] },
  server: { host: '127.0.0.1', port, strictPort: true, hmr: false, open: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } },
  plugins: [{ name: 'p19-narrow-desktop-surfaces', enforce: 'pre', transform(source, id) {
    const file = id.replaceAll('\\', '/').split('?')[0];
    if (file.endsWith('/src/modules/canvas/SysMonitor.tsx')) {
      const needle = 'if (!isTauri) return null;'; assert.ok(source.includes(needle), 'SysMonitor 的浏览器显示门槛必须可定位');
      transforms.sysMonitor++; return source.replace(needle, '/* QA：仅显示监控按钮和真实 RunChips，原生服务守卫仍保留。 */');
    }
    if (file.endsWith('/src/modules/shell/Titlebar.tsx')) {
      const needle = /\{isTauri\s*\?\s*\(\s*(<div className="win-ctrls">)/;
      assert.ok(needle.test(source), '标题栏原生窗口按钮 JSX 门槛必须可定位');
      transforms.windowControls++; return source.replace(needle, '{true ? ($1');
    }
  } }],
});
let browser, context, page, releasePanel, panelRequested;
const panelGate = new Promise(resolve => { releasePanel = resolve; });
const panelRequest = new Promise(resolve => { panelRequested = resolve; });
const frames = async (count = 4) => page.evaluate(async count => { for (let i = 0; i < count; i++) await new Promise(resolve => requestAnimationFrame(resolve)); }, count);
async function check(name, run) {
  const started = Date.now();
  try { const detail = await run(); checks.push({ name, passed: true, elapsedMs: Date.now() - started, ...(detail === undefined ? {} : { detail }) }); console.log('PASS ' + name); }
  catch (error) { checks.push({ name, passed: false, elapsedMs: Date.now() - started, error: error.stack ?? String(error) }); console.error('FAIL ' + name + ': ' + error.message); }
}
async function tabGeometry(label) {
  const value = await page.evaluate(() => {
    const view = document.querySelector('.bt-scroll'), current = document.querySelector('.btab.on');
    const rect = element => { if (!element) return null; const r = element.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
    return { viewport: { width: innerWidth, height: innerHeight }, scroll: rect(view), active: rect(current), activeName: current?.querySelector('.bt-name')?.textContent,
      scrollLeft: view?.scrollLeft, scrollWidth: view?.scrollWidth, compact: document.querySelector('.titlebar')?.classList.contains('compact'),
      brand: rect(document.querySelector('.brand-label')), comfyLabel: rect(document.querySelector('.comfy-launch-label')), windowControls: rect(document.querySelector('.win-ctrls')) };
  });
  layouts.push({ label, kind: 'tabs', ...value }); return value;
}
async function visibleTab(label) {
  await frames(); const value = await tabGeometry(label);
  assert.ok(value.scroll && value.active, '当前标签与横向滚动区必须存在');
  assert.ok(value.active.left >= value.scroll.left - 1 && value.active.right <= value.scroll.right + 1,
    `当前标签必须完整可见：${JSON.stringify(value)}`);
  return value;
}
async function dockGeometry(label, panelSelector) {
  const value = await page.evaluate(selector => {
    const rect = element => { if (!element) return null; const r = element.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
    const dock = document.querySelector('.dock'), canvas = document.querySelector('.canvas-wrap'), panel = selector ? document.querySelector(selector) : null;
    const bounds = rect(canvas), box = rect(dock), css = dock && getComputedStyle(dock), controls = document.querySelector('.view-ctrl');
    return { viewport: { width: innerWidth, height: innerHeight }, canvas: bounds, dock: box, panel: rect(panel), controls: rect(controls),
      density: dock?.dataset.density, controlDensity: controls?.dataset.density, layout: document.querySelector('.workspace')?.dataset.layout,
      chips: [...document.querySelectorAll('.run-chip,.run-chips-more')].map(rect), chipsWrap: rect(document.querySelector('.run-chips')),
      gap: parseFloat(css?.getPropertyValue('--sp-2') ?? '0'), restBottom: parseFloat(css?.getPropertyValue('--dock-rest-bottom') ?? '0'),
      borderBottom: parseFloat(getComputedStyle(canvas).borderBottomWidth),
      itemRows: [...document.querySelectorAll('.dock-item')].map(element => Math.round(element.getBoundingClientRect().top)),
      centerError: box ? (box.left + box.right) / 2 - (bounds.left + bounds.right) / 2 : null };
  }, panelSelector ?? null);
  layouts.push({ label, kind: 'dock', ...value }); return value;
}
async function settleLayout() {
  await page.evaluate(async () => {
    const elements = [...document.querySelectorAll('.gallery-dock,.dock,.sysmon-wrap')];
    await Promise.all(elements.flatMap(element => element.getAnimations()).map(animation => animation.finished.catch(() => {})));
  });
  await frames(3);
}
async function assertDock(label, selector) {
  await settleLayout(); const value = await dockGeometry(label, selector);
  assert.ok(value.dock?.width > 0 && value.canvas?.width > 0, '添加坞和画布必须可见');
  assert.ok(['full', 'icons', 'compact', 'scroll'].includes(value.density), '必须由画布宽度选择紧凑档位');
  if (selector) {
    assert.ok(value.panel?.width > 0, '目标面板必须可见');
    if (value.layout === 'split') assert.ok(value.canvas.right <= value.panel.left - value.gap + 1, '两张卡片之间必须保留间距');
  }
  if (['full', 'icons'].includes(value.density)) assert.ok(Math.abs(value.centerError) <= 2, '添加坞应在画布卡片内居中，误差 ' + value.centerError + 'px');
  else {
    assert.equal(value.controlDensity, 'compact', '添加坞贴边前视图条必须紧凑');
    assert.ok(value.dock.left >= value.controls.right + value.gap - 1, '紧凑添加坞贴在视图条右侧');
  }
  assert.equal(new Set(value.itemRows).size, 1, '全部添加入口始终只有一行');
  assert.ok(Math.abs(value.canvas.bottom - value.borderBottom - value.dock.bottom - value.restBottom) <= 1, '添加坞底距始终保持原来一行');
  const intersects = value.controls.left < value.dock.right && value.controls.right > value.dock.left && value.controls.top < value.dock.bottom && value.controls.bottom > value.dock.top;
  assert.equal(intersects, false, '视图条不能与添加坞相交');
  assert.ok(value.dock.left >= value.canvas.left - 1 && value.dock.right <= value.canvas.right + 1, '添加坞必须在画布卡片内');
  return value;
}
async function assertChips(label, selector) {
  await settleLayout(); const value = await dockGeometry(label, selector);
  assert.equal(value.chips.length, 1, '必须真实显示一个运行状态小窗');
  const chip = value.chips[0];
  assert.ok(chip.width > 0, '运行状态小窗不能被压缩隐藏');
  assert.ok(chip.left >= value.canvas.left - 1 && chip.right <= value.canvas.right + 1, '运行状态小窗必须在画布卡片左右边界内');
  assert.ok(chip.top >= value.canvas.top - 1 && chip.bottom <= value.canvas.bottom + 1, '运行状态小窗必须在画布卡片上下边界内');
  if (selector && value.layout === 'split') assert.ok(chip.right <= value.panel.left - value.gap + 1, '并排时运行状态小窗不能进入侧栏');
  return value;
}
async function inputGeometry(label) {
  const value = await page.locator('.ag-input-row textarea').evaluate(element => {
    const css = getComputedStyle(element), r = element.getBoundingClientRect(), parent = element.closest('.agent-panel');
    return { rows: element.rows, height: r.height, clientHeight: element.clientHeight, scrollHeight: element.scrollHeight, overflowY: css.overflowY,
      lineHeight: parseFloat(css.lineHeight), padding: parseFloat(css.paddingTop) + parseFloat(css.paddingBottom), border: parseFloat(css.borderTopWidth) + parseFloat(css.borderBottomWidth),
      panelHeight: parent.getBoundingClientRect().height, toolLeft: element.closest('.ag-input-row').querySelector('.ag-in-tools').getBoundingClientRect().left,
      toolBottom: element.closest('.ag-input-row').querySelector('.ag-in-tools').getBoundingClientRect().bottom, sendTop: element.closest('.ag-input-row').querySelector('.send-btn').getBoundingClientRect().top,
      inputLeft: r.left, inputRight: r.right, sendLeft: element.closest('.ag-input-row').querySelector('.send-btn').getBoundingClientRect().left };
  });
  inputMetrics.push({ label, ...value }); return value;
}
async function theme(value) { await page.evaluate(async value => { const { useSettings } = await import('/src/core/stores/settingsStore.ts'); useSettings.getState().update('theme', value); }, value); await frames(20); }
async function screenshot(name) { const path = join(evidence, name); await page.screenshot({ path, animations: 'disabled' }); screenshots.push({ file: name, bytes: (await stat(path)).size }); }

try {
  await server.listen();
  browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    downloadsPath: join(cache, 'downloads'), args: ['--disk-cache-dir=' + join(cache, 'chrome-cache')], env: process.env });
  context = await browser.newContext({ viewport: { width: 1014, height: 551 } });
  await context.route('**/*', route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === origin || url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
    blockedRequests.push({ method: request.method(), url: request.url() }); return route.abort();
  });
  await context.route('**/src/modules/agent/AgentPanel.tsx*', async route => {
    moduleRequests.push(route.request().url()); panelRequested(); await panelGate; await route.continue();
  });
  await context.addInitScript(() => {
    localStorage.clear();
    localStorage.setItem('momo:settings.json:v4', JSON.stringify({ theme: 'light', codexChatEnabled: false, codexImageEnabled: false, onboarding: { skipped: true }, save: { autoSave: false }, models: { providers: [], defaults: {} } }));
    const record = (i, archived = false) => { const id = 'narrow-' + i; return { meta: { id, name: '画布 ' + (10 + i), createdAt: i, updatedAt: i, viewport: { x: 40, y: 90, zoom: 1 } },
      nodes: archived ? [] : [{ id: id + '-note', type: 'prompt', position: { x: 80, y: 100 }, data: { text: '窄窗口操作验收', status: 'idle' } }], edges: [] }; };
    localStorage.setItem('momo:boards.json:v1', JSON.stringify({ order: [1, 2, 3, 4].map(i => 'narrow-' + i), activeId: 'narrow-4', boards: Object.fromEntries([1, 2, 3, 4].map(i => ['narrow-' + i, record(i)])), archived: {} }));
    localStorage.setItem('momo:assets.json:v1', JSON.stringify({ items: [], folders: [], trash: [] }));
  });
  page = await context.newPage(); page.setDefaultTimeout(5000);
  page.on('pageerror', error => errors.push(error.stack ?? error.message));
  await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.locator('.react-flow').waitFor({ timeout: 120000 }); await page.waitForFunction(() => window.__momo?.useBoard.getState().loaded);
  await frames(20);

  await check('1014×551：恢复启动后第4张当前标签完整可见', async () => {
    assert.equal(await page.locator('.btab').count(), 4); assert.equal(await page.evaluate(() => window.__momo.useBoard.getState().activeId), 'narrow-4');
    return visibleTab('narrow-startup-active-fourth');
  });
  await check('1014×551：紧凑标题栏只留品牌与ComfyUI图标', async () => {
    const value = await tabGeometry('narrow-titlebar'); assert.equal(value.compact, true);
    assert.equal(await page.locator('.brand-label').isVisible(), false); assert.equal(await page.locator('.comfy-launch-label').isVisible(), false);
    assert.equal(await page.locator('.comfy-launch-icon').isVisible(), true);
    assert.equal(await page.locator('.win-ctrls button').count(), 3); return value;
  });
  await check('1014×551：全部画布菜单列4项，当前带勾，点第1项切换并可见', async () => {
    const trigger = page.locator('.bt-all-trigger'); await trigger.waitFor(); assert.match(await trigger.innerText(), /4\s*个画布/);
    await trigger.click(); const items = page.locator('.bt-all-menu .pop-item'); assert.equal(await items.count(), 4);
    assert.deepEqual((await items.allTextContents()).map(text => text.trim()), ['画布 11', '画布 12', '画布 13', '画布 14']);
    const current = items.filter({ hasText: '画布 14' }); assert.equal(await current.locator('svg').count(), 2, '当前项必须包含画布图标和勾选图标');
    assert.equal(await items.filter({ hasText: '画布 11' }).locator('svg').count(), 1, '非当前项只显示画布图标');
    await items.first().click(); assert.equal(await page.evaluate(() => window.__momo.useBoard.getState().activeId), 'narrow-1');
    assert.equal(await page.locator('.bt-all-menu').count(), 0); return visibleTab('narrow-menu-first');
  });
  await check('1014×551：切到第4张自动滚入；用户手动横滚不被无关更新拉回', async () => {
    await page.keyboard.press('Escape'); await page.evaluate(() => window.__momo.useBoard.getState().switchBoard('narrow-4')); await visibleTab('narrow-switch-fourth');
    const scroll = page.locator('.bt-scroll'); const initialScroll = await scroll.evaluate(element => element.scrollLeft);
    const box = await scroll.boundingBox(); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(-1600, 0); await frames(12);
    const before = await scroll.evaluate(element => element.scrollLeft); assert.ok(before < initialScroll - 1, '横向滚轮必须实际改变标签位置');
    await page.evaluate(() => window.__momo.useBoard.getState().renameBoard('narrow-2', '画布 12'));
    await frames(12); const after = await scroll.evaluate(element => element.scrollLeft); assert.ok(Math.abs(after - before) <= 1, '无关重渲染不得抢用户横向滚动');
    await page.evaluate(() => window.__momo.useBoard.getState().switchBoard('narrow-1')); await frames();
    await page.evaluate(() => window.__momo.useBoard.getState().switchBoard('narrow-4'));
    return visibleTab('narrow-return-fourth');
  });
  await check('1014×551：新建、关闭和从历史恢复后当前标签仍完整可见', async () => {
    await page.locator('button[title="新建画布"]').click(); const id = await page.evaluate(() => window.__momo.useBoard.getState().activeId);
    try {
      assert.notEqual(id, 'narrow-4'); await visibleTab('narrow-new-board');
      await page.locator('.btab.on .bt-close').click(); await page.waitForFunction(id => !window.__momo.useBoard.getState().order.includes(id), id);
      await page.locator('button[title^="画布历史"]').click(); await page.locator('.bcard').filter({ hasText: '画布 5' }).click();
      await page.waitForFunction(id => window.__momo.useBoard.getState().activeId === id, id); await visibleTab('narrow-restored-board');
    } finally {
      await page.keyboard.press('Escape');
      await page.evaluate(async id => { const board = window.__momo.useBoard.getState(); if (board.order.includes(id)) await board.archiveBoard(id); window.__momo.useBoard.getState().switchBoard('narrow-4'); }, id);
    }
    assert.equal(await page.locator('.btab').count(), 4);
  });
  await check('1014×551：双击重命名、Enter提交保留原交互', async () => {
    await page.keyboard.press('Escape'); await page.evaluate(() => window.__momo.useBoard.getState().switchBoard('narrow-4'));
    await page.locator('.btab.on').dblclick(); const input = page.locator('.btab.on input'); await input.fill('画布 14·重命名'); await input.press('Enter');
    assert.equal(await page.locator('.btab.on .bt-name').innerText(), '画布 14·重命名');
    await page.evaluate(() => window.__momo.useBoard.getState().renameBoard('narrow-4', '画布 14')); await visibleTab('narrow-renamed-board');
  });
  await check('1014×551：助手关闭时坞按画布卡片分级紧凑、真实运行状态条可见', async () => {
    await page.evaluate(async () => { const run = await import('/src/core/runControl.ts'); const board = window.__momo.useBoard.getState();
      run.beginTask('narrow-layout-task', 'llmText', { nodeId: board.nodes[0].id, boardId: board.activeId, title: '本地布局检查', progress: '检查布局', percent: 25 }); });
    await page.locator('.run-chip').waitFor(); await assertChips('closed-running-chip'); return assertDock('closed-before-agent');
  });
  await check('首次懒加载：打开前无AgentPanel请求，挂起模块40帧后才挂载', async () => {
    assert.equal(moduleRequests.length, 0); assert.equal(await page.locator('.agent-panel:not(.workspace-panel-loading)').count(), 0);
    await page.locator('.titlebar button[title^="创作助手"]').click();
    let timeout; try { await Promise.race([panelRequest, new Promise((_, reject) => { timeout = setTimeout(() => reject(Error('首次助手模块请求没有到达')), 15000); })]); } finally { clearTimeout(timeout); }
    await frames(40); assert.equal(await page.locator('.agent-panel:not(.workspace-panel-loading)').count(), 0);
    assert.equal(await page.locator('.workspace-panel-loading').count(), 1, '懒加载期间必须有同宽卡片占位');
    const pending = await page.locator('.canvas-wrap').boundingBox(), placeholder = await page.locator('.workspace-panel-loading').boundingBox();
    assert.ok(placeholder.width > 0); releasePanel();
    await page.locator('.agent-panel:not(.workspace-panel-loading)').waitFor({ timeout: 120000 }); await frames(20); assert.ok(moduleRequests.length >= 1);
    const mounted = await page.locator('.canvas-wrap').boundingBox(), panel = await page.locator('.agent-panel').boundingBox();
    assert.deepEqual(mounted, pending, '真实助手挂载不得使画布再次缩小'); assert.equal(panel.width, placeholder.width, '占位与真实助手必须同宽');
    return { delayedFrames: 40, moduleRequests: [...moduleRequests], pending, mounted, placeholder };
  });
  releasePanel();
  await check('延迟助手挂载后添加坞保持固定行并依画布宽度紧凑', () => assertDock('agent-late-mounted', '.agent-panel'));
  await check('延迟助手挂载后RunChips右缘不进入面板', () => assertChips('agent-late-mounted-chip', '.agent-panel'));
  await check('1014×551：助手输入初始2行，工具和发送在右侧且上下排列', async () => {
    const value = await inputGeometry('narrow-empty'); assert.equal(value.rows, 2);
    assert.ok(value.height <= value.lineHeight * 2 + value.padding + value.border + 2, '短窗口初始应为2行高度');
    assert.ok(value.toolLeft >= value.inputRight && value.sendLeft >= value.inputRight, '工具与发送均在输入框右侧'); assert.ok(value.toolBottom <= value.sendTop + 1, '工具必须位于发送按钮上方'); return value;
  });
  await check('1014×551：输入10行自动长高，最多6行后内部滚动；清空回缩', async () => {
    const before = await inputGeometry('before-ten-lines');
    await page.locator('.ag-input-row textarea').fill(Array.from({ length: 10 }, (_, i) => '第' + (i + 1) + '行文字').join('\n')); await frames(8);
    const grown = await inputGeometry('ten-lines'); assert.ok(grown.height > before.height + grown.lineHeight, '内容增长后输入框必须增高');
    assert.ok(grown.height <= grown.lineHeight * 6 + grown.padding + grown.border + 2, '最多约6行');
    assert.ok(grown.scrollHeight > grown.clientHeight, '10行时应出现内部滚动'); assert.ok(['auto', 'scroll'].includes(grown.overflowY));
    await page.locator('.ag-input-row textarea').fill(''); await frames(8); const cleared = await inputGeometry('cleared');
    assert.ok(Math.abs(cleared.height - before.height) <= 2, '删文后恢复起始高度'); return { before, grown, cleared };
  });
  await check('1014×551：关闭助手后添加坞按画布卡片恢复布局', async () => {
    await page.locator('.titlebar button[title^="收起创作助手"]').click(); await page.locator('.agent-panel').waitFor({ state: 'hidden' });
    await assertChips('agent-closed-chip'); return assertDock('agent-closed');
  });
  await check('生成记录：画布卡片随面板缩放，坞与RunChips始终在卡片内', async () => {
    await page.locator('.titlebar button[title^="生成记录"]').click(); await page.locator('.gallery-dock').waitFor();
    const open = await assertDock('gallery-open', '.gallery-dock'); await assertChips('gallery-open-chip', '.gallery-dock');
    await page.locator('.gallery-dock button[title="关闭"]').click(); await page.locator('.gallery-dock').waitFor({ state: 'hidden' });
    const closed = await assertDock('gallery-closed'); await assertChips('gallery-closed-chip'); return { open, closed };
  });
  await check('三主题1014×551截图：4画布、创作助手和运行状态条', async () => {
    await page.keyboard.press('Escape'); await page.evaluate(() => { window.__momo.useUi.getState().setAgentOpen(true); window.__momo.useBoard.getState().switchBoard('narrow-4'); });
    await page.locator('.agent-panel').waitFor(); await page.locator('.ag-input-row textarea').fill('');
    for (const value of ['light', 'dark', 'black']) { await theme(value); await screenshot('narrow-' + value + '-1014x551.png'); }
    assert.equal(await page.locator('.btab').count(), 4);
  });
  await check('1600×900：全部画布菜单消失，品牌文字保留，助手起始4行', async () => {
    await page.setViewportSize({ width: 1600, height: 900 }); await frames(20); await theme('light');
    assert.equal(await page.locator('.bt-all-trigger').count(), 0); assert.equal(await page.locator('.brand-label').isVisible(), true);
    assert.equal(await page.locator('.comfy-launch-label').isVisible(), true); assert.equal(await page.locator('.titlebar.compact').count(), 0);
    const input = await inputGeometry('wide-empty'); assert.equal(input.rows, 4);
    assert.ok(input.height >= input.lineHeight * 4 + input.padding - 2 && input.height <= input.lineHeight * 4 + input.padding + input.border + 2, '高窗口保持4行起始高度');
    await visibleTab('wide-fourth'); await assertDock('wide-agent-open', '.agent-panel'); await assertChips('wide-agent-open-chip', '.agent-panel');
    await screenshot('wide-light-1600x900.png'); return input;
  });
  await check('浏览器运行无页面错误，外部请求全部拦截且无生成提交', async () => {
    assert.deepEqual(errors, []); assert.ok(transforms.windowControls > 0 && transforms.sysMonitor > 0);
    assert.deepEqual(blockedRequests.filter(request => request.method !== 'GET'), []); return { transforms, blockedGetRequests: blockedRequests.length };
  });
} catch (error) { checks.push({ name: '测试基础环境或页面启动', passed: false, error: error.stack ?? String(error) }); console.error(error.stack ?? error); }
finally {
  releasePanel(); await browser?.close(); await server.close();
  const summary = { phase, at: new Date().toISOString(), port, scope: '真实index/App/Titlebar/SmartCanvas/AgentPanel/GalleryDock/RunChips；内存与浏览器localStorage，零真实生成、零原生业务IO',
    harness: '仅显示原生窗口三个按钮和SysMonitor的原DOM，useWindowControls与系统采样的isTauri服务守卫保留；首次AgentPanel HTTP请求挂起40帧',
    checks, passed: checks.filter(row => row.passed).length, failed: checks.filter(row => !row.passed).length, layouts, inputMetrics, screenshots,
    screenshotBytes: screenshots.reduce((sum, row) => sum + row.bytes, 0), errors, blockedRequests, moduleRequests, transforms };
  await writeFile(join(evidence, 'narrow-results.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ passed: summary.passed, failed: summary.failed, screenshots: screenshots.length, evidence }));
  if (summary.failed) process.exitCode = 1;
}
