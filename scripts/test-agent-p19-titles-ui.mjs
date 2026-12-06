// P19：真实任务卡的短标题、原文保留、三主题与窄窗口；不执行任务或访问外网。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from './qa/p13-integ-vite.mjs';

const root = process.cwd(), require = createRequire(import.meta.url);
const { chromium } = require(path.join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const cache = path.resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p19-titles/ui');
const out = path.resolve(process.env.MOMO_QA_EVIDENCE ?? path.join(cache, 'evidence'));
await fs.mkdir(cache, { recursive: true }); await fs.mkdir(out, { recursive: true });
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
const port = Number(process.env.MOMO_QA_PORT);
assert(Number.isInteger(port) && port > 0 && port <= 65535, '请用 MOMO_QA_PORT 指定合法端口');
const origin = `http://127.0.0.1:${port}`;
const server = await createServer({ root, configFile: false, cacheDir: path.join(cache, 'vite'), optimizeDeps: { entries: ['scripts/qa/agent-p19-titles.html'] }, server: { host: '127.0.0.1', port, strictPort: true, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } }, esbuild: { jsx: 'automatic' } });
const checks = [], errors = [], externalRequests = [], screenshots = [], themeColors = {};
const internal = /n_[\w-]+|agent_[\w-]+|QetqsZRY|[a-f\d]{16,}(?::\d+)?/iu;
const titles = ['本地放大 · 4096×4096', '智能矢量 · 35 条路径'];
const completedMessage = '已完成：本地放大（4096×4096）、智能矢量（35 条路径），并整理成「原图 / 放大 / 矢量」3 个分区。可点击成果查看，或继续提出修改要求。';
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  const context = await browser.newContext({ viewport: { width: 640, height: 1250 } });
  await context.route('**/*', route => { const url = new URL(route.request().url()); if (!['http:', 'https:'].includes(url.protocol) || url.origin === origin) return route.continue(); externalRequests.push(url.origin); return route.abort(); });
  const page = await context.newPage(); page.on('pageerror', error => errors.push(String(error))); page.setDefaultTimeout(8000);
  await page.goto(origin + '/scripts/qa/agent-p19-titles.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
  const card = page.locator('.ag-run-message'); await card.waitFor();
  const settled = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const goals = await page.evaluate(() => window.p19TitlesQA.goals);
  assert.equal(goals.length, 2); assert(goals.every(goal => internal.test(goal)), '真实精简夹具必须保留原始内部标识');
  const checkVisible = async scene => {
    assert.equal(await card.locator('.ag-run-details').getAttribute('open'), null, '详细记录默认收起');
    const text = await card.innerText(); assert(!internal.test(text), `${scene} 的可见卡片泄漏内部标识：${text}`);
    const accessibleNames = await card.locator('[aria-label]').evaluateAll(elements => elements.filter(element => element.getClientRects().length).map(element => element.getAttribute('aria-label')));
    for (const name of accessibleNames) assert(!internal.test(name), `可见控件的无障碍名称泄漏内部标识：${name}`);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '页面不能横向溢出');
    const bounds = await card.boundingBox(), viewport = page.viewportSize();
    assert(bounds.x >= 0 && bounds.x + bounds.width <= viewport.width + 1, '任务卡的左右边缘必须完整留在窗口内');
  };
  for (const scene of ['completed', 'running']) {
    await page.evaluate(scene => window.p19TitlesQA.setScene(scene), scene); await settled();
    const before = await page.evaluate(() => window.p19TitlesQA.snapshot());
    const plan = card.locator('details.ag-run-plan');
    if (scene === 'completed') {
      assert.equal(await plan.getAttribute('open'), null, '完成态计划默认收起');
      assert.equal(await card.locator('.ag-run-user-status').innerText(), completedMessage);
      assert.deepEqual(await card.locator('.ag-run-result:not(.ag-run-result-old)>.ag-run-result-heading>b').allInnerTexts(), [...titles, '原图', '放大', '矢量']);
      const headings = card.locator('.ag-run-result:not(.ag-run-result-old)>.ag-run-result-heading>b');
      for (let index = 0; index < 2; index++) assert.equal(await headings.nth(index).getAttribute('title'), titles[index], '成果悬停使用作品短名，完整要求只进技术记录');
      await plan.locator('summary').click();
      assert.deepEqual(await plan.locator('.ag-run-plan-title').allInnerTexts(), titles);
      await checkVisible(scene);
      await plan.locator('summary').click();
    } else {
      assert.equal(await plan.getAttribute('open'), '', '进行中计划自动展开');
      assert.equal(await card.locator('.ag-run-status').innerText(), '进行中');
      assert.match(await card.locator('.ag-run-user-status').innerText(), /^正在本地放大/u);
      assert.equal(await card.locator('.ag-run-results').count(), 0, '进行中不得展示旧产物为本轮成果');
    }
    const rows = plan.locator('.ag-run-plan-task');
    for (let index = 0; index < 2; index++) {
      const hover = await rows.nth(index).getAttribute('title'); assert(!internal.test(hover), '计划悬停同样不能泄漏来源编号或签名'); assert(hover.includes(scene === 'completed' ? titles[index] : index ? '智能矢量' : '本地放大'));
      const accessibleName = await rows.nth(index).getAttribute('aria-label');
      assert(!internal.test(accessibleName)); assert(accessibleName.includes(scene === 'completed' ? titles[index] : index ? '智能矢量' : '本地放大'));
    }
    await checkVisible(scene);
    await card.locator('.ag-run-details>summary').click();
    // 同一组件切换场景时，浏览器会保留内层 details 的展开状态。
    if (await card.locator('.ag-run-technical').getAttribute('open') === null) await card.locator('.ag-run-technical>summary').click();
    await settled();
    const records = await card.locator('.ag-run-technical pre.ag-run-technical-text').innerText();
    for (const goal of goals) assert(records.includes(goal), '详细记录必须保留原始 goal 全文');
    await card.locator('.ag-run-details>summary').click();
    for (const theme of ['light', 'dark', 'black']) {
      await page.setViewportSize({ width: 640, height: 1250 });
      await page.evaluate(theme => window.p19TitlesQA.setTheme(theme), theme); await settled(); await checkVisible(scene);
      themeColors[theme] = await page.evaluate(() => ({ background: getComputedStyle(document.body).backgroundColor, text: getComputedStyle(document.body).color }));
      const file = `${scene}-${theme}.png`; await page.screenshot({ path: path.join(out, file), fullPage: true, animations: 'disabled' }); screenshots.push(file);
    }
    await page.setViewportSize({ width: 390, height: 1250 });
    await page.evaluate(() => window.p19TitlesQA.setTheme('light')); await settled(); await checkVisible(scene);
    const narrow = `${scene}-narrow.png`; await page.screenshot({ path: path.join(out, narrow), fullPage: true, animations: 'disabled' }); screenshots.push(narrow);
    assert.equal(await page.evaluate(() => window.p19TitlesQA.snapshot()), before, '展示、悬停和展开详情不得改写原任务或触发任务执行');
    checks.push({ scene, titles: await plan.locator('.ag-run-plan-title').allTextContents(), status: await card.locator('.ag-run-user-status').innerText(), originalGoalsPreserved: true, dataUnchanged: true });
  }
  assert.equal(new Set(Object.values(themeColors).map(value => JSON.stringify(value))).size, 3, '三主题实际令牌必须不同');
  assert.deepEqual(errors, []); assert.deepEqual(externalRequests, []); assert.equal(screenshots.length, 8);
  await fs.writeFile(path.join(out, 'summary.json'), JSON.stringify({ checks, themeColors, screenshots, errors, externalRequests, exitCode: 0 }, null, 2));
  console.log('PASS P19 任务短标题、短名悬停/技术原文、完成和进行中状态、三主题与窄窗口 8 张截图');
} catch (error) {
  await fs.writeFile(path.join(out, 'failure.json'), JSON.stringify({ error: String(error.stack ?? error), checks, errors, externalRequests }, null, 2)); throw error;
} finally { await browser?.close(); await server.close(); }
