/** P19：真实 App 的窄窗口标签、延迟面板避让与助手输入高度；全程离线。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile, stat, readFile } from 'node:fs/promises';
import { resolve, join, relative, isAbsolute } from 'node:path';
import { createServer } from './qa/p13-integ-vite.mjs';

const root = process.cwd(), cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/ux-l/test-worker/browser');
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/ux-l/test-worker/after');
const inside = file => { const rel = relative(root, file); return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('../') && !rel.startsWith('..\\'); };
for (const path of [cache, evidence]) assert.ok(/^G:[\\/]/i.test(path) && inside(path), '缓存与证据必须在当前 G 盘工作区');
const temp = resolve(process.env.TEMP ?? 'work/build-cache/ux-l/tmp');
for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = temp;
await mkdir(temp, { recursive: true }); await mkdir(cache, { recursive: true }); await mkdir(evidence, { recursive: true });
const require = createRequire(import.meta.url);
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const port = Number(process.env.MOMO_QA_PORT ?? process.env.MOMO_QA_PORT_START ?? 2060);
assert.ok(Number.isInteger(port) && port >= 1 && port <= 65535, 'QA 端口必须是 1–65535 的整数');
const origin = 'http://127.0.0.1:' + port, checks = [], layouts = [], inputMetrics = [], screenshots = [], errors = [], blockedRequests = [], moduleRequests = [];
const phase = process.env.MOMO_QA_PHASE ?? 'after';
const transforms = { windowControls: 0, sysMonitor: 0, zoomDisplay: 0 };
const server = await createServer({ root, configFile: false, cacheDir: join(cache, 'vite'), logLevel: 'error',
  esbuild: { jsx: 'automatic' }, optimizeDeps: { entries: ['index.html'] },
  server: { host: '127.0.0.1', port, strictPort: true, hmr: false, open: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } },
  plugins: [{ name: 'p19-narrow-desktop-surfaces', enforce: 'pre', transform(source, id) {
    const file = id.replaceAll('\\', '/').split('?')[0];
    if (file.endsWith('/src/modules/canvas/SmartCanvas.tsx')) {
      const needle = 'const [zoomPct, setZoomPct] = useState(100);';
      assert.ok(source.includes(needle), '缩放文字的真实 React 状态必须可定位');
      transforms.zoomDisplay++;
      return source.replace(needle, needle + '\n  Object.assign(window, { __uxlSetZoomPct: setZoomPct });');
    }
    if (file.endsWith('/src/modules/canvas/SysMonitor.tsx')) {
      const needle = /if \(!isTauri\) return (?:null|<div className="sysmon-wrap sysmon-browser-runs">[\s\S]*?<\/div>);/; assert.ok(needle.test(source), 'SysMonitor 的浏览器显示门槛必须可定位');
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
      density: dock?.dataset.density, controlLevel: Number(controls?.dataset.level ?? -1), layout: document.querySelector('.workspace')?.dataset.layout,
      controlsLeft: controls.offsetLeft, controlsBottom: getComputedStyle(controls).bottom,
      labelsVisible: [...dock.querySelectorAll('.di-label')].every(element => getComputedStyle(element).display !== 'none'),
      scrollWidth: dock.scrollWidth, clientWidth: dock.clientWidth, itemWidths: [...dock.querySelectorAll('.dock-item')].map(element => element.getBoundingClientRect().width),
      items: [...dock.querySelectorAll('.dock-item')].map(element => ({ label: element.textContent.trim(), ...rect(element) })),
      minimap: rect(document.querySelector('.react-flow__minimap')),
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
    const elements = [...document.querySelectorAll('.gallery-dock,.dock,.dock-item,.sysmon-wrap,.view-ctrl,.react-flow__minimap')];
    await Promise.all(elements.flatMap(element => element.getAnimations()).map(animation => animation.finished.catch(() => {})));
  });
  await frames(3);
}
async function assertMotion(label) {
  const snapshots = await page.evaluate(async () => {
    const snapshots = [];
    for (let frame = 0; frame < 12; frame++) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      const boxes = ['.dock', '.view-ctrl', '.react-flow__minimap'].map(selector => {
        const box = document.querySelector(selector)?.getBoundingClientRect();
        return box ? { left: box.left, right: box.right, top: box.top, bottom: box.bottom } : null;
      });
      snapshots.push({ boxes, level: Number(document.querySelector('.view-ctrl')?.dataset.level ?? -1) });
    }
    return snapshots;
  });
  for (const { boxes, level } of snapshots) for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (a && b) assert.equal(a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top, false, label + '：动效期间工具条不得相交 ' + JSON.stringify({ level, i, j, a, b }));
  }
}
async function assertDock(label, selector) {
  // 缩放和菜单点击后鼠标可能恰落在入口上；排除原有悬停上浮，不把视觉反馈误判为换行。
  await page.mouse.move(0, 0);
  await settleLayout(); const value = await dockGeometry(label, selector);
  assert.ok(value.dock?.width > 0 && value.canvas?.width > 0, '添加坞和画布必须可见');
  assert.ok(['full', 'scroll'].includes(value.density), '添加坞只允许完整或横向滚动');
  assert.equal(value.labelsVisible, true, '添加坞始终保留名称');
  assert.ok(value.itemWidths.every(width => Math.abs(width - 60) < 1), '入口始终保持原始宽度');
  if (selector) {
    assert.ok(value.panel?.width > 0, '目标面板必须可见');
    if (value.layout === 'split') assert.ok(value.canvas.right <= value.panel.left - value.gap + 1, '两张卡片之间必须保留间距');
  }
  if (value.controlLevel < 6) assert.ok(Math.abs(value.centerError) <= 2, '能放下时添加坞应在画布卡片内居中，误差 ' + value.centerError + 'px');
  else assert.ok(Math.abs(value.dock.left - value.controls.right - value.gap) <= 1, '第6级添加坞应从左下条右侧留间距起排');
  if (value.density === 'scroll') assert.ok(value.scrollWidth > value.clientWidth, '极窄时确实可横向滚动');
  assert.equal(new Set(value.itemRows).size, 1, '全部添加入口始终只有一行');
  assert.ok(Math.abs(value.canvas.bottom - value.borderBottom - value.dock.bottom - value.restBottom) <= 1, '添加坞底距始终保持原来一行');
  const intersects = value.controls.left < value.dock.right && value.controls.right > value.dock.left && value.controls.top < value.dock.bottom && value.controls.bottom > value.dock.top;
  assert.equal(value.controlsLeft, 14, '视图条左边位置不变');
  assert.equal(value.controlsBottom, '16px', '视图条底边位置不变');
  assert.ok(value.controlLevel >= 0 && value.controlLevel <= 6, '视图条必须使用逐级收窄状态');
  if (value.controlLevel < 6) assert.equal(intersects, false, '第6级前视图条不能与添加坞相交');
  assert.equal(intersects, false, '任何级别视图条都不能与添加坞相交');
  for (const item of value.items) {
    const visible = { left: Math.max(item.left, value.dock.left), right: Math.min(item.right, value.dock.right), top: Math.max(item.top, value.dock.top), bottom: Math.min(item.bottom, value.dock.bottom) };
    if (visible.left < visible.right && visible.top < visible.bottom) assert.equal(visible.left < value.controls.right && visible.right > value.controls.left && visible.top < value.controls.bottom && visible.bottom > value.controls.top, false, '添加坞可见项不能被左下条遮住：' + item.label);
  }
  if (value.minimap) {
    for (const [name, box] of [['添加坞', value.dock], ['左下条', value.controls]]) {
      assert.equal(box.left < value.minimap.right && box.right > value.minimap.left && box.top < value.minimap.bottom && box.bottom > value.minimap.top, false, name + '不能与小地图相交');
    }
  }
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

const levelSamples = new Map(), levelTransitions = [];
async function cardWidth(width) {
  await page.locator('.canvas-wrap').evaluate((element, width) => { element.style.flex = `0 0 ${width}px`; }, width);
  await frames(3);
}
async function clearCardWidth() { await page.locator('.canvas-wrap').evaluate(element => element.style.removeProperty('flex')); await frames(4); }
async function controlGeometry() {
  return page.evaluate(() => {
    const controls = document.querySelector('.view-ctrl'), css = getComputedStyle(controls);
    const visible = selector => { const element = controls.querySelector(selector); return !!element && getComputedStyle(element).display !== 'none' && element.getBoundingClientRect().width > 0; };
    return { level: Number(controls.dataset.level ?? -1), left: controls.offsetLeft, bottom: css.bottom, width: controls.getBoundingClientRect().width,
      visible: { label: visible('.vc-run-label'), fitView: visible('.vc-fit'), zoomOut: visible('.vc-zoom-out'), percent: visible('.zoom-pct'), zoomIn: visible('.vc-zoom-in'), zoomSep: visible('.vc-zoom-sep'), more: visible('.vc-more') },
      runTitle: controls.querySelector('.run-all-btn')?.title, runAria: controls.querySelector('.run-all-btn')?.getAttribute('aria-label'),
      percentText: controls.querySelector('.zoom-pct')?.textContent,
      visibleSeparators: [...controls.querySelectorAll('.vc-sep')].filter(element => getComputedStyle(element).display !== 'none').length };
  });
}
function assertControlSet(value, level) {
  assert.equal(value.level, level);
  assert.deepEqual(value.visible, { label: level === 0, fitView: level < 2, zoomOut: level < 3, percent: level < 4, zoomIn: level < 5, zoomSep: level < 5, more: level >= 2 }, `第${level}级可见内容`);
  assert.equal(value.left, 14); assert.equal(value.bottom, '16px');
  assert.equal(value.runTitle, '运行全部'); assert.equal(value.runAria, '运行全部');
  assert.equal(value.visibleSeparators, level >= 5 ? 1 : 2, '整组隐藏时不留孤立分隔线');
}
async function zoomValue() { return Number((await page.locator('.view-ctrl .zoom-pct').textContent()).replace('%', '')); }
async function settleViewport() {
  // 高刷新率下固定帧数不足以等完缩放动画，改为等待真实视口变换静止。
  await page.evaluate(async () => {
    const viewport = document.querySelector('.react-flow__viewport'), started = performance.now();
    let previous = viewport.style.transform, stableSince = started;
    while (performance.now() - started < 5000) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      const current = viewport.style.transform, now = performance.now();
      if (current !== previous) { previous = current; stableSince = now; }
      if (now - stableSince >= 180) return;
    }
    throw Error('缩放动画在5秒内未停止');
  });
}
async function more(action) {
  await page.locator('.vc-more-trigger').click();
  await page.locator(`.vc-more-pop .pop-item[data-action="${action}"]`).click();
  await settleViewport();
}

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
      nodes: archived ? [] : Array.from({ length: 4 }, (_, n) => ({ id: id + '-note' + (n || ''), type: 'prompt', position: { x: 80 + n * 400, y: 100 }, data: { text: n ? '布局参考 ' + n : '窄窗口操作验收', status: 'idle' } })), edges: [] }; };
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
  await check('1014×551：助手关闭时添加坞保留名称、真实运行状态条可见', async () => {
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
  await check('延迟助手挂载后添加坞保留名称并在卡片内居中', () => assertDock('agent-late-mounted', '.agent-panel'));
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
  await check('第6级1280px卡片：三主题贴右滚动，首尾入口可达且小地图让位', async () => {
    const detail = [];
    await page.evaluate(() => window.__momo.useUi.getState().setAgentOpen(false));
    await page.setViewportSize({ width: 1600, height: 1000 });
    try {
      await cardWidth(1280);
      for (const value of ['light', 'dark', 'black']) {
        await theme(value);
        await page.locator('.dock').evaluate(element => { element.scrollLeft = 0; });
        const geometry = await assertDock('第6级贴右-' + value);
        assert.equal(geometry.controlLevel, 6); assert.equal(geometry.density, 'scroll');
        assert.ok(geometry.minimap, '必须检查真实小地图的让位');
        const first = geometry.items[0]; assert.equal(first.label, '图片');
        assert.ok(first.left >= geometry.dock.left && first.right <= geometry.dock.right, '滚到最左时第一项必须完整可见');
        const hit = await page.locator('.dock-item').first().evaluate(element => { const r = element.getBoundingClientRect(); return element.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)); });
        assert.equal(hit, true, '第一项中心必须能实际命中图片入口');
        await screenshot('ux-l-level-6-scroll-' + value + '.png');
        if (value === 'light') { await page.locator('.vc-more-trigger').click(); await screenshot('ux-l-level-6-scroll-more-menu.png'); await page.keyboard.press('Escape'); }
        await page.locator('.dock').evaluate(element => { element.scrollLeft = element.scrollWidth; });
        const end = await assertDock('第6级滚到末尾-' + value), last = end.items.at(-1);
        assert.ok(last.left >= end.dock.left && last.right <= end.dock.right, '滚到最右时末项必须完整可见');
        detail.push({ theme: value, first, last, dock: geometry.dock, controls: geometry.controls, minimap: geometry.minimap });
      }
    } finally { await page.keyboard.press('Escape'); await clearCardWidth(); }
    return detail;
  });
  await check('逐步缩窄与放宽：按0→6及6→0逐级切换，位置固定且完整添加坞不缩字', async () => {
    await page.evaluate(() => window.__momo.useUi.getState().setAgentOpen(false));
    await page.setViewportSize({ width: 2600, height: 1000 }); await theme('light');
    await page.evaluate(() => window.__uxlSetZoomPct(100));
    const scan = await page.evaluate(async () => {
      const canvas = document.querySelector('.canvas-wrap'), controls = document.querySelector('.view-ctrl'), dock = document.querySelector('.dock');
      const wait = async () => { for (let i = 0; i < 3; i++) await new Promise(resolve => requestAnimationFrame(resolve)); };
      const rows = [], violations = [], transitions = [];
      for (const direction of [-1, 1]) {
        let last;
        for (let width = direction < 0 ? 2200 : 1100; direction < 0 ? width >= 1100 : width <= 2200; width += direction * 2) {
          canvas.style.flex = `0 0 ${width}px`; await wait();
          const a = controls.getBoundingClientRect(), b = dock.getBoundingClientRect(), level = Number(controls.dataset.level ?? -1);
          const row = { width, direction, level, controlsWidth: a.width, left: controls.offsetLeft, bottom: getComputedStyle(controls).bottom };
          rows.push(row);
          if (level !== last) transitions.push(row);
          last = level;
          if (row.left !== 14 || row.bottom !== '16px' || (level < 6 && a.right > b.left && a.left < b.right && a.top < b.bottom && a.bottom > b.top)) violations.push(row);
          for (const item of dock.querySelectorAll('.dock-item')) {
            const r = item.getBoundingClientRect(), visible = { left: Math.max(r.left, b.left), right: Math.min(r.right, b.right), top: Math.max(r.top, b.top), bottom: Math.min(r.bottom, b.bottom) };
            if (visible.left < visible.right && visible.top < visible.bottom && visible.left < a.right && visible.right > a.left && visible.top < a.bottom && visible.bottom > a.top) violations.push({ ...row, item: item.textContent.trim(), visible });
          }
        }
      }
      return { rows, violations, transitions };
    });
    assert.deepEqual(scan.violations, [], '所有中间宽度保持原位，第1–5级不重叠；任何级别的添加坞可见项均不被遮挡');
    assert.deepEqual(scan.transitions.filter(row => row.direction === -1).map(row => row.level), [0, 1, 2, 3, 4, 5, 6]);
    assert.deepEqual(scan.transitions.filter(row => row.direction === 1).map(row => row.level), [6, 5, 4, 3, 2, 1, 0]);
    levelTransitions.push(...scan.transitions);
    for (let level = 0; level <= 6; level++) {
      const rows = scan.rows.filter(row => row.direction === -1 && row.level === level);
      const representative = rows[Math.floor(rows.length / 2)]; levelSamples.set(level, representative.width);
      await cardWidth(representative.width);
      const value = await controlGeometry(); assertControlSet(value, level);
      await assertDock('逐级内容-' + level); await screenshot('ux-l-level-' + level + '.png');
    }
    await clearCardWidth();
    await page.setViewportSize({ width: 480, height: 1000 }); await frames(4);
    const narrow = await assertDock('极窄滚动'); assert.equal(narrow.controlLevel, 6); assert.equal(narrow.density, 'scroll');
    await page.locator('.dock').evaluate(element => { element.scrollLeft = element.scrollWidth; });
    assert.ok(await page.locator('.dock').evaluate(element => element.scrollLeft > 0), '极窄时横向滚动确实可达后面的入口');
    return { transitions: scan.transitions, sampledWidths: scan.rows.length, levels: Object.fromEntries(levelSamples) };
  });
  await check('临界宽度附近来回1px：收窄后不抖动，增加足够空间后才恢复', async () => {
    await page.setViewportSize({ width: 2600, height: 1000 });
    assert.equal(levelTransitions.length, 14, '须先得到实际逐级切换边界');
    const detail = [];
    for (const row of levelTransitions.filter(row => row.direction === -1 && row.level > 0)) {
      await cardWidth(2200); await cardWidth(row.width);
      const before = await controlGeometry(); assert.equal(before.level, row.level);
      const levels = [];
      for (let i = 0; i < 5; i++) for (const width of [row.width + 1, row.width]) { await cardWidth(width); levels.push((await controlGeometry()).level); }
      assert.ok(levels.every(level => level === before.level), '1px往返不能使等级来回横跳：' + JSON.stringify({ row, levels }));
      await cardWidth(row.width + 12);
      assert.ok((await controlGeometry()).level < before.level, '空位恢复后应逐级展开');
      detail.push({ width: row.width, level: before.level, repeated: levels });
    }
    await clearCardWidth(); return detail;
  });
  await check('更多菜单仅列当前隐藏的项，全部带图标和文字；第1级没有空菜单', async () => {
    const detail = [];
    try {
      for (let level = 0; level <= 6; level++) {
        await cardWidth(levelSamples.get(level)); assertControlSet(await controlGeometry(), level);
        if (level < 2) { assert.equal(await page.locator('.vc-more-trigger').isVisible(), false); continue; }
        await page.locator('.vc-more-trigger').click();
        const items = await page.locator('.vc-more-pop .pop-item').evaluateAll(elements => elements.map(element => ({ action: element.dataset.action, text: element.textContent.trim(), icons: element.querySelectorAll('svg').length })));
        const expected = [...(level >= 5 ? ['zoomIn'] : []), ...(level >= 3 ? ['zoomOut'] : []), ...(level >= 4 ? ['percent'] : []), 'fitView'];
        assert.deepEqual(items.map(item => item.action).sort(), expected.sort(), '菜单必须恰好覆盖被隐藏项');
        assert.ok(items.every(item => item.icons === 1 && /放大|缩小|当前百分比\s*\d+%|适应全部/.test(item.text)), '菜单项必须图标＋文字');
        if (level === 6) await screenshot('ux-l-more-menu.png');
        await page.keyboard.press('Escape'); assert.equal(await page.locator('.vc-more-pop').count(), 0);
        detail.push({ level, items });
      }
    } finally { await page.keyboard.press('Escape'); await clearCardWidth(); }
    return detail;
  });
  await check('隐藏功能点击与快捷键仍生效：放大、缩小、当前百分比和适应全部', async () => {
    try {
      await cardWidth(1100); assert.equal((await controlGeometry()).level, 6);
      await page.evaluate(() => window.__uxlSetZoomPct(100));
      await more('zoomIn'); const grown = await zoomValue(); assert.ok(grown > 100, '菜单放大需实际改变视图');
      await more('zoomOut'); assert.ok(await zoomValue() < grown, '菜单缩小需实际改变视图');
      await more('zoomIn'); await more('percent'); assert.equal(await zoomValue(), 100, '当前百分比点击恢复100%');
      await more('fitView'); const fitted = await zoomValue(); assert.ok(fitted < 100, '适应全部需看到整张画布的4个远隔节点');
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press('Equal'); await settleViewport(); const keyGrown = await zoomValue(); assert.ok(keyGrown > fitted, '隐藏的放大快捷键可用');
      await page.keyboard.press('Minus'); await settleViewport(); assert.ok(await zoomValue() < keyGrown, '隐藏的缩小快捷键可用');
      await page.keyboard.press('Equal'); await settleViewport(); await page.keyboard.press('f'); await settleViewport();
      const keyFitted = await zoomValue();
      assert.ok(Math.abs(keyFitted - fitted) <= 1, '隐藏的适应全部快捷键可用：' + JSON.stringify({ fitted, keyFitted }));
      await more('percent'); assert.equal(await zoomValue(), 100);
      const beforeNodes = await page.evaluate(() => window.__momo.useBoard.getState().nodes.length);
      await page.evaluate(() => window.__momo.useBoard.getState().addNode('note', { x: 1600, y: 900 }));
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press('Control+z'); await frames(4); assert.equal(await page.evaluate(() => window.__momo.useBoard.getState().nodes.length), beforeNodes, '最窄状态撤销快捷键保持可用');
      await page.keyboard.press('Control+y'); await frames(4); assert.equal(await page.evaluate(() => window.__momo.useBoard.getState().nodes.length), beforeNodes + 1, '最窄状态重做快捷键保持可用');
      await page.keyboard.press('Control+z'); await frames(4);
      return { grown, fitted, keyGrown };
    } finally { await page.keyboard.press('Escape'); await clearCardWidth(); }
  });
  await check('缩放文字9%/100%/1000%改变时重新测量，并保留画布卡片禁用属性约束', async () => {
    const detail = [];
    try {
      const boundary = levelTransitions.find(row => row.direction === -1 && row.level === 4); assert.ok(boundary);
      await cardWidth(boundary.width + 4);
      for (const percent of [9, 100, 1000, 9]) {
        await page.evaluate(value => window.__uxlSetZoomPct(value), percent); await frames(8);
        const value = await controlGeometry(); assert.equal(value.percentText, percent + '%');
        await assertDock('百分比位数-' + percent); detail.push({ percent, ...value });
      }
      assert.ok(detail[2].level > detail[3].level, '四位与一位百分比必须按真实文字宽度收窄及恢复');
      const css = await page.locator('.canvas-wrap').evaluate(element => { const css = getComputedStyle(element); return Object.fromEntries(['transform', 'filter', 'backdropFilter', 'contain', 'containerType', 'zIndex', 'isolation'].map(key => [key, css[key]])); });
      assert.deepEqual(css, { transform: 'none', filter: 'none', backdropFilter: 'none', contain: 'none', containerType: 'normal', zIndex: 'auto', isolation: 'auto' });
    } finally { await page.evaluate(() => window.__uxlSetZoomPct(100)); await clearCardWidth(); }
    return detail;
  });
  await check('三主题×宽中窄×助手开关：名称、尺寸、居中和面板切换均正确', async () => {
    for (const value of ['light', 'dark', 'black']) {
      await theme(value);
      for (const [size, width, height] of [['wide', 3011, 2000], ['medium', 1600, 1000], ['narrow', 800, 900]]) {
        await page.setViewportSize({ width, height });
        const geometries = [];
        for (const open of [false, true]) {
          await page.evaluate(open => window.__momo.useUi.getState().setAgentOpen(open), open); await assertMotion(value + '-' + size + '-' + open);
          const geometry = await assertDock(value + '-' + size + '-' + open, open ? '.agent-panel' : undefined);
          geometries.push(geometry);
          await screenshot('ux-l-' + value + '-' + size + '-assistant-' + (open ? 'open' : 'closed') + '.png');
          if (width === 3011) assert.equal(geometry.density, 'full', '图4窗口必须完整显示名称');
          if (open && width === 800) assert.equal(geometry.layout, 'overlay', '过窄时侧栏应退回覆盖');
        }
        if (width >= 1600 && geometries.every(value => value.density === 'full')) assert.ok(Math.abs(geometries[0].dock.width - geometries[1].dock.width) <= 1, '放得下时助手开合不改变添加坞宽度');
      }
    }
    assert.deepEqual(errors, [], '全部主题及布局切换不得有页面错误');
  });
  await check('用户截图场景：助手打开，画布卡片2150与1620 CSS像素均保持原位并记录等级', async () => {
    await theme('light'); await page.evaluate(() => window.__momo.useUi.getState().setAgentOpen(true));
    const detail = [];
    for (const target of [2150, 1620]) {
      await page.setViewportSize({ width: target + 424, height: 1200 }); await frames(12);
      const canvas = await page.locator('.canvas-wrap').boundingBox();
      await page.setViewportSize({ width: Math.round(target + 424 + target - canvas.width), height: 1200 }); await frames(12);
      const geometry = await assertDock('用户截图-' + target, '.agent-panel');
      assert.ok(Math.abs(geometry.canvas.width - target) <= 1, '按实测卡片宽度校准截图');
      await screenshot('ux-l-assistant-card-' + target + '-level-' + geometry.controlLevel + '.png'); detail.push(geometry);
    }
    return detail;
  });
  await check('图4物理尺寸3011×2000、150%缩放：完整添加坞与收窄视图条同一行', async () => {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 2007, height: 1333, deviceScaleFactor: 1.5, mobile: false });
    await theme('light');
    await page.evaluate(() => window.__momo.useUi.getState().setAgentOpen(true));
    await assertMotion('150%缩放');
    const geometry = await assertDock('图4-150%', '.agent-panel');
    assert.equal(geometry.density, 'full'); assert.ok(geometry.controlLevel > 0, '图4窄画布应收窄视图条');
    const file = 'ux-l-light-3011x2000-scale150.png';
    // 直接按设备像素截图，避免 Playwright 的已知 viewport 配置覆盖本次 CDP 缩放。
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    await writeFile(join(evidence, file), Buffer.from(data, 'base64'));
    screenshots.push({ file, bytes: (await stat(join(evidence, file))).size });
    const png = await readFile(join(evidence, file));
    assert.equal(png.readUInt32BE(16), 3011); assert.equal(png.readUInt32BE(20), 2000);
    await cdp.detach();
    return geometry;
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
