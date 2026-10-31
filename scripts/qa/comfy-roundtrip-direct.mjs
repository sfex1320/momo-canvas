import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// 真实 ComfyUI 前端的独立无痕浏览器；只读取现有工作流，不保存或运行模型。
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.MOMO_QA_PLAYWRIGHT ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const host = process.env.MOMO_QA_COMFY_HOST ?? 'http://127.0.0.1:8909';
const path = process.env.MOMO_QA_COMFY_WORKFLOW ?? 'workflows/MOMO_image2.1.json';
const response = await fetch(`${host}/userdata/${encodeURIComponent(path)}`);
assert.equal(response.status, 200);
const graph = await response.json();

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const url = new URL(host);
  url.searchParams.set('momoWorkflow', path);
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => {
    const workflow = document.querySelector('#vue-app')?.__vue_app__?.config?.globalProperties?.$pinia?._s?.get('workspace')?.workflow?.activeWorkflow;
    return !!workflow;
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
  assert.equal(state.path, path, '一键编辑应直接打开目标工作流，而不是首页或默认图');
  assert.equal(state.persisted, true, '目标必须关联原保存文件');
  assert.equal(state.nodes, graph.nodes.length);
  console.log(`通过：URL 定向打开 ${path} 并保持保存路径`);
} finally {
  await browser.close();
}
