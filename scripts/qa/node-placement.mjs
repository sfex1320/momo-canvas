// 独立浏览器预览：只用隔离 localStorage，不连接原生宿主，也不发送模型请求。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createServer } from 'vite';

const root = process.cwd();
const cache = resolve(process.env.MOMO_QA_CACHE ?? join(root, 'work/build-cache/p18-w1'));
const out = resolve(process.env.MOMO_QA_EVIDENCE ?? join(cache, 'browser'));
await mkdir(cache, { recursive: true }); await mkdir(out, { recursive: true });
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = cache;
const require = createRequire(import.meta.url);
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const baseline = process.argv.includes('--baseline');
const original = baseline ? execFileSync('git', ['show', '9410a9e:src/modules/canvas/SmartCanvas.tsx'], { encoding: 'utf8' }) : null;
const port = Number(process.env.MOMO_QA_PORT ?? 1610);
assert.ok(Number.isInteger(port) && port >= 1 && port <= 65535, 'QA 端口必须是 1–65535 的整数');
const server = await createServer({
  root, configFile: false, cacheDir: join(cache, `${baseline ? 'vite-before' : 'vite-after'}-${port}`),
  esbuild: { jsx: 'automatic' },
  plugins: original ? [{ name: '本工作树基线源码', enforce: 'pre', load(id) {
    if (id.replaceAll('\\', '/') === root.replaceAll('\\', '/') + '/src/modules/canvas/SmartCanvas.tsx') return original;
  } }] : [],
  optimizeDeps: { entries: ['index.html'] },
  server: { host: '127.0.0.1', port, strictPort: true, hmr: false, open: false,
    watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } },
  logLevel: 'error',
});
let browser;
const results = [], errors = [], blocked = [];
const measures = {};
const check = async (name, fn) => {
  if (process.env.MOMO_QA_FILTER && !name.includes(process.env.MOMO_QA_FILTER)) return;
  try { await fn(); results.push({ name, ok: true }); console.log('通过：' + name); }
  catch (e) { results.push({ name, ok: false, error: e.stack }); process.exitCode = 1; console.error('失败：' + name + '：' + e.message); }
};
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
  page.setDefaultTimeout(12000);
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (['data:', 'blob:'].includes(url.protocol) || url.hostname === '127.0.0.1' && url.port === String(port)) return route.continue();
    blocked.push(url.origin); return route.abort();
  });
  console.log('预览服务就绪，加载隔离浏览器');
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.__momo?.useBoard.getState().loaded, null, { timeout: 120000 });
  console.log('画布已载入');
  await page.evaluate(async () => {
    const { useSettings } = await import('/src/core/stores/settingsStore.ts');
    const { DEFAULT_HOTKEYS } = await import('/src/core/types.ts');
    Object.assign(window.__momo, { useSettings });
    useSettings.getState().update('hotkeys', DEFAULT_HOTKEYS);
    window.__momo.useUi.getState().setAgentOpen(false);
    window.__momo.useBoard.getState().newBoard();
  });
  await page.locator('.dock-item').first().waitFor();
  // 新画布的 60ms 初次适应先在空画布完成，避免第一个落点被随后移动的视图干扰。
  await page.waitForTimeout(250);
  const state = () => page.evaluate(() => {
    const b = window.__momo.useBoard.getState();
    return { nodes: b.nodes.map(n => ({ id: n.id, type: n.type, position: n.position, measured: n.measured, selected: n.selected, parentId: n.parentId })), edges: b.edges };
  });
  const measured = () => page.waitForFunction(() => window.__momo.useBoard.getState().nodes.every(n => n.measured?.width && n.measured?.height));
  const select = id => page.evaluate(id => {
    const b = window.__momo.useBoard.getState();
    b.onNodesChange(b.nodes.map(n => ({ type: 'select', id: n.id, selected: n.id === id })));
    document.activeElement?.blur();
  }, id);
  const fresh = async () => { await page.evaluate(() => { window.__momo.useBoard.getState().newBoard(); document.activeElement?.blur(); }); await page.waitForTimeout(80); };
  const fit = async () => { const button = page.locator('.view-ctrl .vc-zoom-controls button[title^="适应全部"]'); if (await button.isVisible()) await button.click(); else { await page.locator('.view-ctrl .vc-zoom-trigger').click(); await page.locator('.vc-zoom-pop button[title="适应全部"]').click(); } await page.waitForTimeout(450); };
  const screenshot = name => page.screenshot({ path: join(out, `${name}.png`) });
  const clearPairs = nodes => {
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j];
      const overlap = a.position.x < b.position.x + b.measured.width + 47.9 && a.position.x + a.measured.width + 47.9 > b.position.x &&
        a.position.y < b.position.y + b.measured.height + 47.9 && a.position.y + a.measured.height + 47.9 > b.position.y;
      assert.equal(overlap, false, `实测节点 ${a.id}/${b.id} 未保留 48px 间距`);
    }
  };
  await check(baseline ? '基线实测：连点 5 次存在节点重叠' : '添加栏连点 5 次：实测卡片不重叠', async () => {
    for (let i = 0; i < 5; i++) await page.locator('.dock-item[aria-label="图片"]').click();
    await measured(); const s = await state(); assert.equal(s.nodes.length, 5);
    measures.fiveClicks = s;
    const unique = new Set(s.nodes.map(n => JSON.stringify(n.position))).size;
    measures.uniquePositions = unique;
    // 初次自动适应可能移动一次视图；基线核验真实重叠，不假定五次点击的相机始终不变。
    if (baseline) assert.throws(() => clearPairs(s.nodes), /间距/);
    else { assert.equal(unique, 5); clearPairs(s.nodes); }
    await fit(); await screenshot(baseline ? 'before-five-overlap' : 'after-five-clear');
  });
  if (!baseline) {
    await check('无选中与多选：可见中心附近寻找空位', async () => {
      await fresh();
      for (let i = 0; i < 5; i++) { await select(null); await page.locator('.dock-item[aria-label="图片"]').click(); await measured(); }
      const before = await state(); clearPairs(before.nodes);
      await page.evaluate(() => {
        const b = window.__momo.useBoard.getState();
        b.onNodesChange(b.nodes.map(n => ({ type: 'select', id: n.id, selected: true })));
      });
      await page.locator('.dock-item[aria-label="生成图像"]').click(); await measured();
      const after = await state(); assert.equal(after.nodes.length, 6); assert.equal(after.edges.length, 0); clearPairs(after.nodes);
      measures.center = after; await fit(); await screenshot('center-and-multiselect');
    });
    await check('图片 → 生成图像：自动接线、唯一选中、一次撤销与重做', async () => {
      await fresh();
      await page.locator('.dock-item[aria-label="图片"]').click(); await measured();
      const [source] = (await state()).nodes;
      // 真实点击图片卡片选择，再点添加栏。
      await page.locator(`.react-flow__node[data-id="${source.id}"]`).click({ position: { x: 30, y: 30 } });
      await page.locator('.dock-item[aria-label="生成图像"]').click(); await measured();
      const linked = await state(); assert.equal(linked.nodes.length, 2); assert.equal(linked.edges.length, 1);
      const added = linked.nodes.find(n => n.id !== source.id);
      assert.equal(linked.edges[0].source, source.id); assert.equal(linked.edges[0].target, added.id);
      assert.deepEqual(linked.nodes.filter(n => n.selected).map(n => n.id), [added.id]);
      assert.equal(added.position.y, source.position.y); clearPairs(linked.nodes);
      assert.ok(await page.evaluate(() => window.__momo.useUi.getState().toasts.some(t => t.msg === '已接在『图片』后面')));
      await fit(); await screenshot('connected-before-undo');
      await page.keyboard.press('Control+z');
      const undone = await state(); assert.deepEqual(undone.nodes.map(n => n.id), [source.id]); assert.equal(undone.edges.length, 0);
      await screenshot('once-undo-node-and-edge');
      await page.keyboard.press('Control+y'); await measured();
      const redone = await state(); assert.equal(redone.nodes.length, 2); assert.equal(redone.edges.length, 1);
      measures.transaction = { linked, undone, redone };
      for (const theme of ['light', 'dark', 'black']) {
        await page.evaluate(theme => window.__momo.useSettings.getState().update('theme', theme), theme);
        await page.waitForTimeout(120); await screenshot(`theme-${theme}`);
      }
      await page.setViewportSize({ width: 760, height: 820 });
      // 点击空白收起既有生成参数面板，窄屏截图完整展示两个节点及连线。
      await page.locator('.react-flow__pane').click({ position: { x: 700, y: 200 } });
      await fit(); await screenshot('narrow-760');
      await page.setViewportSize({ width: 1500, height: 950 });
    });
    await check('右侧被占：保持右侧列并向下寻找空位', async () => {
      await fresh(); await page.locator('.dock-item[aria-label="图片"]').click(); await measured();
      const [source] = (await state()).nodes;
      await page.locator('.dock-item[aria-label="生成图像"]').click(); await measured();
      const first = (await state()).nodes.find(n => n.id !== source.id);
      await select(source.id); await page.locator('.dock-item[aria-label="生成图像"]').click(); await measured();
      const after = await state(), next = after.nodes.at(-1);
      assert.equal(next.position.x, first.position.x); assert.ok(next.position.y >= first.position.y + first.measured.height + 48);
      clearPairs(after.nodes); measures.down = after;
    });
    await check('快捷键连续添加：每次独立撤销，不合并最近 300ms 的操作', async () => {
      await fresh();
      const keys = await page.evaluate(() => window.__momo.useSettings.getState().settings.hotkeys);
      await page.keyboard.press(keys.addImage); await page.keyboard.press(keys.addImageGen); await page.keyboard.press(keys.addImageGen); await measured();
      const s = await state(); assert.equal(s.nodes.length, 3); assert.equal(s.edges.length, 2); clearPairs(s.nodes);
      await page.keyboard.press('Control+z'); assert.equal((await state()).nodes.length, 2); assert.equal((await state()).edges.length, 1);
      await page.keyboard.press('Control+z'); assert.equal((await state()).nodes.length, 1); assert.equal((await state()).edges.length, 0);
      await page.keyboard.press('Control+z'); assert.equal((await state()).nodes.length, 0);
      measures.hotkeys = s;
    });
    await check('测量尚未回传时连续点击 10 次，仍使用预估尺寸避让', async () => {
      await fresh();
      await page.evaluate(() => {
        const button = [...document.querySelectorAll('.dock-item')].find(el => el.getAttribute('aria-label') === '图片');
        for (let i = 0; i < 10; i++) button.click();
      });
      await measured(); const s = await state(); assert.equal(s.nodes.length, 10); clearPairs(s.nodes);
      measures.beforeMeasurement = s;
    });
    await check('助手面板打开时，无选中节点落在画布卡片中心', async () => {
      await fresh();
      await page.evaluate(() => window.__momo.useUi.getState().setAgentOpen(true));
      await page.locator('.agent-panel').waitFor();
      const beforeTransform = await page.locator('.react-flow__viewport').getAttribute('style');
      const handle = page.getByRole('separator', { name: '调整助手宽度', exact: true });
      await handle.focus(); await handle.press('End'); await measured();
      await page.locator('.dock-item[aria-label="图片"]').click(); await measured();
      const geometry = await page.locator('.react-flow__node').evaluate(el => {
        const node = el.getBoundingClientRect(), panel = document.querySelector('.agent-panel').getBoundingClientRect();
        const canvas = document.querySelector('.react-flow').getBoundingClientRect();
        return { centerX: node.x + node.width / 2, expectedX: (canvas.left + canvas.right) / 2, right: node.right, panelLeft: panel.left,
          position: window.__momo.useBoard.getState().nodes[0].position,
          transform: document.querySelector('.react-flow__viewport').getAttribute('style') };
      });
      measures.visibleArea = { beforeTransform, ...geometry };
      console.log(JSON.stringify(measures.visibleArea));
      assert.ok(Math.abs(geometry.centerX - geometry.expectedX) < 1, JSON.stringify(geometry));
      assert.ok(geometry.right < geometry.panelLeft, '并排侧栏不得盖住新节点');
      assert.equal(Math.round((await page.locator('.agent-panel').boundingBox()).width), 720, '在调宽后的实际面板边缘核对落点');
      await handle.dblclick();
      await page.evaluate(() => window.__momo.useUi.getState().setAgentOpen(false));
    });
    await check('粘贴文字以当前画布卡片中心落点，侧栏宽度不再重复扣除', async () => {
      await fresh();
      await page.evaluate(() => window.__momo.useUi.getState().setAgentOpen(true));
      await page.locator('.agent-panel').waitFor();
      const expected = await page.evaluate(() => {
        document.activeElement?.blur();
        const canvas = document.querySelector('.react-flow').getBoundingClientRect();
        const matrix = new DOMMatrixReadOnly(getComputedStyle(document.querySelector('.react-flow__viewport')).transform);
        const expected = { x: (canvas.width / 2 - matrix.e) / matrix.a, y: (canvas.height / 2 - matrix.f) / matrix.a };
        const data = new DataTransfer(); data.setData('text/plain', '卡片中心粘贴验收');
        window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data }));
        return expected;
      });
      await measured(); const result = await state(); assert.equal(result.nodes.length, 1);
      assert.equal(result.nodes[0].type, 'prompt');
      assert.ok(Math.abs(result.nodes[0].position.x - expected.x) < 1 && Math.abs(result.nodes[0].position.y - expected.y) < 1, JSON.stringify({ expected, actual: result.nodes[0].position }));
      measures.paste = { expected, actual: result.nodes[0].position };
      await page.evaluate(() => window.__momo.useUi.getState().setAgentOpen(false));
    });
    await check('创作助手共用空位查找，签名不变且同输入确定', async () => {
      await fresh();
      const s = await page.evaluate(async () => {
        const { canvasCenterPos } = await import('/src/core/agentEngine.ts');
        const b = window.__momo.useBoard.getState(), positions = [];
        for (let i = 0; i < 10; i++) {
          const p = canvasCenterPos(-165, -120);
          if (JSON.stringify(p) !== JSON.stringify(canvasCenterPos(-165, -120))) throw Error('相同输入落点不同');
          positions.push(p); b.addNode('imageGen', p);
        }
        return positions;
      });
      await measured(); assert.equal(new Set(s.map(p => JSON.stringify(p))).size, 10);
      clearPairs((await state()).nodes); measures.assistant = s;
    });
    await check('[agent-switch] 平移后切到新空画布，助手首个节点仍在当前可见中心', async () => {
      await fresh();
      await page.mouse.move(1050, 250); await page.mouse.down();
      await page.mouse.move(1230, 310, { steps: 5 }); await page.mouse.up();
      await page.waitForTimeout(100);
      const moved = await page.locator('.react-flow__viewport').getAttribute('style');
      assert.ok(!moved.includes('translate(0px, 0px)'), moved);
      await fresh();
      await page.evaluate(async () => {
        const { canvasCenterPos } = await import('/src/core/agentEngine.ts');
        window.__momo.useBoard.getState().addNode('imageGen', canvasCenterPos(-165, -120));
      });
      await measured();
      const geometry = await page.locator('.react-flow__node').evaluate(el => {
        const r = el.getBoundingClientRect(), canvas = document.querySelector('.react-flow').getBoundingClientRect();
        return { centerX: r.x + r.width / 2, expectedX: (canvas.left + canvas.right) / 2,
          transform: document.querySelector('.react-flow__viewport').getAttribute('style') };
      });
      measures.agentSwitch = geometry; console.log(JSON.stringify(geometry));
      assert.ok(Math.abs(geometry.centerX - geometry.expectedX) < 1, JSON.stringify(geometry));
    });
    await check('添加栏提示包含单选右侧、自动连线、中心空位与拖放', async () => {
      const title = await page.locator('.dock-item').first().getAttribute('title');
      for (const word of ['右侧', '兼容', '中心的空位', '拖到画布']) assert.ok(title.includes(word), word);
    });
    await check('浏览器运行无页面异常', () => assert.deepEqual(errors, []));
  }
} finally {
  await browser?.close(); await server.close();
  const summary = { phase: baseline ? 'before' : 'after', port, results, pass: results.filter(r => r.ok).length,
    fail: results.filter(r => !r.ok).length, errors, blockedOrigins: [...new Set(blocked)], measures };
  await writeFile(join(out, baseline ? 'browser-before.json' : 'browser-after.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ phase: summary.phase, pass: summary.pass, fail: summary.fail, evidence: out }));
}
