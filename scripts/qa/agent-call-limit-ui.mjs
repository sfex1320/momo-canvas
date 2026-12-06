// 实际任务卡与设置页的无端口组件预览；模型选择/账户 Store 隔离，不读取用户数据。
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';

export async function captureAgentCallLimitUI(out) {
  const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
  const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
  const contents = `import React from 'react';import {createRoot} from 'react-dom/client';import {AgentCallLimitCard} from './src/modules/agent/AgentCallLimitCard';import {AgentTab} from './src/modules/settings/tabs/AgentTab';
  const limits={maxCalls:12,maxCost:10,maxRetries:0,maxParallel:2,perModelParallel:1,timeoutMs:600000,allowUnknownCost:false};
  globalThis.__limitUIAgent={autonomousPrefs:{mode:'autonomous',limits},setAutonomousPrefs(){},toggleWebSearch(){},toggleThinking(){}};
  const base={id:'preview',goal:'根据照片制作一套卡通表情包',mode:'autonomous',status:'paused',tasks:[],limits,events:[],planningCalls:12};
  const plan={...base,planningCalls:1,callLimitState:{estimatedCalls:20,remainingCalls:19,remainingSteps:16,maxCalls:12,reason:'plan-estimate',decision:'pending'}};
  const exhausted={...base,callLimitState:{estimatedCalls:18,remainingCalls:6,remainingSteps:4,maxCalls:12,reason:'budget-exhausted',decision:'pending'}};
  const costPlan={...base,limits:{...limits,maxCost:0},callLimitState:{kind:'cost',estimatedCost:3,remainingCost:3,remainingSteps:3,maxCost:0,reason:'plan-estimate',decision:'pending'}};
  const costExtra={...base,limits:{...limits,maxCost:1},callLimitState:{kind:'cost',estimatedCost:3,remainingCost:2,remainingSteps:2,maxCost:1,reason:'budget-exhausted',decision:'pending'}};
  createRoot(document.getElementById('root')).render(<main><section className='ag-run-message' id='plan'><b>表情包 · 准备执行</b><small className='gp-hint'>上限 12 次 · 按设置</small><AgentCallLimitCard run={plan} disabled={false} decide={()=>{}} end={()=>{}}/></section><section className='ag-run-message' id='exhausted'><b>表情包 · 还有步骤未完成</b><small className='gp-hint'>上限 12 次 · 按设置</small><AgentCallLimitCard run={exhausted} disabled={false} decide={()=>{}} end={()=>{}}/></section><section className='ag-run-message' id='cost-plan'><b>费用 · 准备执行</b><AgentCallLimitCard run={costPlan} currentMaxCost={10} disabled={false} decide={()=>{}} end={()=>{}}/></section><section className='ag-run-message' id='cost-extra'><b>费用 · 保留成果后继续</b><AgentCallLimitCard run={costExtra} currentMaxCost={10} disabled={false} decide={()=>{}} end={()=>{}}/></section><section id='settings'><AgentTab/></section></main>);`;
  const result = await build({ stdin: { contents, resolveDir: process.cwd(), loader: 'tsx' }, bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic', loader: { '.md': 'text' }, logLevel: 'error', plugins: [{ name: '组件预览端口', setup(b) {
    b.onResolve({ filter: /agentStore$/ }, () => ({ path: 'agentStore', namespace: 'limit-ui' }));
    b.onResolve({ filter: /\/models$/ }, () => ({ path: 'models', namespace: 'limit-ui' }));
    b.onResolve({ filter: /ModelPicker$/ }, () => ({ path: 'picker', namespace: 'limit-ui' }));
    b.onLoad({ filter: /.*/, namespace: 'limit-ui' }, a => ({ loader: 'tsx', resolveDir: process.cwd(), contents: a.path === 'agentStore' ? 'export const useAgent=()=>globalThis.__limitUIAgent;useAgent.getState=()=>globalThis.__limitUIAgent;' : a.path === 'models' ? 'export const agentLocalTextRoutingModels=()=>[];' : 'export const ModelPicker=()=> <button className="btn sm">跟随默认模型</button>;' }));
  } }] });
  const css = (await Promise.all(['src/styles/theme.css', 'src/styles/base.css', 'src/modules/agent/autonomous.css', 'src/modules/settings/settings.css'].map(p => readFile(p, 'utf8')))).join('\n');
  const html = `<!doctype html><meta charset="utf-8"><style>${css}html,body,#root{height:auto!important;overflow:visible!important}body{margin:0;background:var(--bg-app);color:var(--text-1)}main{max-width:820px;margin:auto;padding:16px;display:flex;flex-direction:column;gap:16px}.ag-run-message{background:var(--bg-panel)}#settings{min-width:0}.gp-hint{color:var(--text-3);font-size:12px}button{max-width:100%}</style><div id="root"></div>`;
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage(), errors = [], requests = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.route('**/*', route => { requests.push(route.request().url()); return route.abort(); });
  const screenshots = [];
  try {
    await page.setContent(html); await page.addScriptTag({ content: result.outputFiles[0].text });
    await page.getByRole('button', { name: '放宽到 20 次并继续' }).waitFor();
    await page.getByRole('button', { name: /高级：运行默认、预算与调度/ }).click();
    await page.getByText('任务需要更多次时会在任务卡上询问', { exact: false }).waitFor();
    await page.getByText('任务需要更多费用时会在任务卡上询问。', { exact: true }).waitFor();
    await page.getByRole('button', { name: '追加到 ¥3 并继续' }).waitFor();
    for (const width of [1000, 360]) for (const theme of ['light', 'dark', 'black']) {
      await page.setViewportSize({ width, height: 1180 }); await page.evaluate(theme => { document.documentElement.dataset.theme = theme; scrollTo(0, 0); }, theme);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, '窄窗口不应横向溢出');
      const file = `call-limits-${theme}-${width}.png`; await page.screenshot({ path: join(out, file), fullPage: true, animations: 'disabled' }); screenshots.push(file);
    }
    assert.deepEqual(errors, []); assert.deepEqual(requests, []);
    await writeFile(join(out, 'ui-summary.json'), JSON.stringify({ exitCode: 0, screenshots, errors, externalRequests: requests, scope: '真实 AgentCallLimitCard / AgentTab，隔离模型选择器和账户数据；无端口、无真实模型' }, null, 2));
  } finally { await browser.close(); }
}
