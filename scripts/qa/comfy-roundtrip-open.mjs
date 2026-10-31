import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// 隔离浏览器拦截同步桥请求，不接触用户浏览器或运行中的 MOMO 状态。
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.MOMO_QA_PLAYWRIGHT ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const host = process.env.MOMO_QA_COMFY_HOST ?? 'http://127.0.0.1:8909';
const path = process.env.MOMO_QA_COMFY_WORKFLOW ?? 'workflows/MOMO_image2.1.json';
const response = await fetch(`${host}/userdata/${encodeURIComponent(path)}`);
assert.equal(response.status, 200, `测试工作流 ${path} 需要先存在于 ComfyUI 工作流库`);
const text = await response.text();
const graph = JSON.parse(text);
assert.ok(Array.isArray(graph.nodes) && graph.nodes.length, '测试工作流应为非空前端格式');

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  let delivered = false;
  await page.route(/^http:\/\/127\.0\.0\.1:3987[1-5]\//, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/ping') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    } else if (url.pathname === '/pending-open') {
      const body = delivered ? '{}' : JSON.stringify({ path, text });
      delivered = true;
      await route.fulfill({ status: 200, contentType: 'application/json', body });
    } else {
      await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    }
  });
  await page.goto(host, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => !!window.comfyAPI?.app?.app?.canvas, { timeout: 30000 });
  await page.waitForFunction(() => {
    const pinia = document.querySelector('#vue-app')?.__vue_app__?.config?.globalProperties?.$pinia;
    return !!pinia?._s?.get('workspace')?.workflow?.activeWorkflow;
  }, { timeout: 20000 });
  await page.waitForFunction((expected) => {
    const pinia = document.querySelector('#vue-app')?.__vue_app__?.config?.globalProperties?.$pinia;
    return pinia?._s?.get('workspace')?.workflow?.activeWorkflow?.path === expected;
  }, path, { timeout: 20000 });
  const state = await page.evaluate(() => {
    const app = window.comfyAPI.app.app;
    const workflow = document.querySelector('#vue-app').__vue_app__.config.globalProperties.$pinia._s.get('workspace').workflow.activeWorkflow;
    return { path: workflow?.path, persisted: workflow?.isPersisted, nodes: app.rootGraph?._nodes?.length };
  });
  assert.equal(delivered, true, '同步桥应消费待打开请求');
  assert.equal(state.path, path, '打开后应绑定原工作流路径，Ctrl+S 才能保存回原文件');
  assert.equal(state.persisted, true, '打开后应为已保存工作流，而非临时副本');
  assert.equal(state.nodes, graph.nodes.length, '画布应载入目标工作流节点');
  console.log(`通过：${path} 自动打开并保持保存路径`);
} finally {
  await browser.close();
}
