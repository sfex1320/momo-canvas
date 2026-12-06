import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const runtime = process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
const { chromium } = require(join(runtime, 'playwright'));
const port = process.env.MOMO_QA_PORT ?? '14300';
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1250, height: 650 } });
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
try {
  await page.goto(`http://[::1]:${port}/scripts/qa/edge-cut-multiple.html`, { waitUntil: 'networkidle', timeout: 120000 });
  const cuts = page.locator('.edge-cut[data-edge-id="cross-middle"]');
  await cuts.first().waitFor();
  assert.equal(await cuts.count(), 2, '中间节点左右应各有一个剪刀热点');
  const left = await cuts.nth(0).boundingBox();
  const right = await cuts.nth(1).boundingBox();
  const blocker = await page.locator('.react-flow__node[data-id="middle"]').boundingBox();
  assert.ok(left && right && blocker);
  assert.ok(left.x + left.width <= blocker.x && right.x >= blocker.x + blocker.width, '剪刀完整落在中间节点两侧的露线段');
  await cuts.nth(0).hover();
  await page.waitForTimeout(450);
  assert.ok(Number(await cuts.nth(0).locator('button').evaluate((element) => getComputedStyle(element).opacity)) > 0.99, '悬停时左侧剪刀可见');
  assert.ok(Number(await cuts.nth(1).locator('button').evaluate((element) => getComputedStyle(element).opacity)) > 0.99, '悬停同一条边时右侧剪刀也可见');
  await page.screenshot({ path: 'docs/qa/edge-cut-multiple-20261015.png' });
  await cuts.nth(0).locator('button').click();
  await page.waitForFunction(() => !document.querySelector('.react-flow__edge[data-id="cross-middle"]'));
  assert.equal(await cuts.count(), 0, '点击任一剪刀都删除整条连线');
  assert.deepEqual(errors, [], '浏览器无运行错误');
  console.log('通过：真实画布边在遮挡节点两侧各有剪刀，位置不压节点，点击可删除连线。');
} finally { await browser.close(); }
