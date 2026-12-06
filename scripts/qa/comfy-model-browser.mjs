import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const { chromium } = require('playwright');
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 660, height: 500 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
try {
  await page.goto(`http://127.0.0.1:${process.env.MOMO_QA_PORT ?? '14300'}/scripts/qa/comfy-model-browser.html`, { waitUntil: 'networkidle', timeout: 120000 });
  await page.getByRole('button', { name: 'LoRA 文件' }).click();
  await page.getByRole('button', { name: /2.FLUX/ }).click();
  await page.getByRole('button', { name: /NSFW/ }).click();
  await page.getByRole('button', { name: 'second.safetensors' }).click();
  assert.equal(await page.evaluate(() => window.__modelBrowser.current), '2.FLUX\\NSFW\\second.safetensors');
  await page.getByRole('button', { name: 'LoRA 文件' }).click();
  await page.getByRole('searchbox', { name: '搜索模型文件' }).fill('portrait');
  await page.getByRole('button', { name: /portrait.safetensors/ }).click();
  assert.equal(await page.evaluate(() => window.__modelBrowser.current), 'Qwen\\portrait.safetensors');
  assert.deepEqual(errors, []);
  console.log('通过：真实浏览器中逐级选择和标题栏实时搜索，提交保留原始模型路径。');
} finally { await browser.close(); }
