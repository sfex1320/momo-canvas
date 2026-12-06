import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.MOMO_QA_PLAYWRIGHT ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.goto('http://[::1]:14300/scripts/qa/comfy-roundtrip-momo.html', { waitUntil: 'domcontentloaded', timeout: 120000 });
  const result = await page.evaluate(() => window.runRoundTripQA('existing'));
  assert.equal(result.resumed, true);
  assert.equal(result.autoOpen, true);
  assert.equal(result.nodeCount, 2, '重新进入编辑应先保留 ComfyUI 新增的 LoRA 节点');
  assert.equal(result.lora, '新加入.safetensors');
  assert.equal(result.requests.filter((x) => x.method === 'POST').length, 0, '已有文件不得重新上传覆盖');
  assert.match(result.openedUrl, /momoWorkflow=workflows%2FMOMO_/);
  const created = await page.evaluate(() => window.runRoundTripQA('new'));
  assert.equal(created.resumed, false);
  assert.equal(created.requests.filter((x) => x.method === 'POST').length, 1, '首次编辑才上传');
  assert.equal(created.savedFormat, 'frontend', 'ComfyUI 工作流库必须收到可在界面打开的前端格式');
  assert.match(created.openedUrl, /momoWorkflow=workflows%2FMOMO_/);
  assert.equal(await page.evaluate(() => window.qaSimulateComfySave()), 2, 'ComfyUI 保存后应自动收回新增节点');
  const recovered = await page.evaluate(() => window.qaManualRecover());
  assert.equal(recovered.nodeCount, 2, '原文件不存在时应允许选择另存的 JSON 收回同一模板');
  assert.equal(recovered.lora, '新加入.safetensors');
  console.log('通过：已有版本不覆盖 LoRA；首次上传定向打开；保存自动收回；另存文件可手动收回');
} finally {
  await browser.close();
}
