// 真实任务卡的浏览器交互与三主题截图；模型、账户、落图等执行边界全部拒绝。
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const root = process.cwd().replaceAll('\\', '/');
const cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/stk4-ux/details-browser');
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? join(cache, 'evidence'));
const port = Number(process.env.MOMO_QA_PORT);
assert(Number.isInteger(port) && port > 0 && port <= 65535, '请用 MOMO_QA_PORT 指定合法端口');
assert(/^G:[\\/]/iu.test(cache) && /^G:[\\/]/iu.test(evidence), '浏览器缓存与证据必须位于 G 盘');
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
await mkdir(cache, { recursive: true });
await mkdir(evidence, { recursive: true });
const require = createRequire(root + '/package.json');
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const fixturePath = resolve('work/build-cache/stk-fixtures/real-runs-today.json');
const fixtureText = await readFile(fixturePath, 'utf8');
const fixtures = JSON.parse(fixtureText);
assert(Array.isArray(fixtures) && fixtures.length === 3, '必须使用今天的三条真实运行记录');
const completedIndex = fixtures.findIndex(run => run.goalSupervisor?.phase === 'completed');
assert(completedIndex >= 0, '缺已完成的真实记录');
const origin = 'http://127.0.0.1:' + port;
const reject = name => `export const ${name}=async()=>{globalThis.__detailsBrowser.forbidden.push('${name}');throw Error('本展示测试禁止执行：${name}');};`;
const stubs = {
  // 任务记录展示保留真实PSD卡片；点击导出涉及保存，不属于本专项授权。
  psd: ['inspectAgentPsdExport', 'executeAgentPsdExport', 'reviewAgentPsdExport', 'exportCanvasPsd'].map(reject).join('\n'),
  board: `const h=globalThis.__detailsBrowser;export const useBoard=Object.assign(f=>f(h.board),{getState:()=>h.board,subscribe:()=>()=>{}});export const flushBoards=()=>{throw Error('详细记录展示测试禁止PSD画布保存');};`,
  agent: `const h=globalThis.__detailsBrowser;const state=()=>({running:false,conversationId:h.runs[0]?.conversationId});export const useAgent=Object.assign(f=>f(state()),{getState:state,subscribe:()=>()=>{}});`,
  runs: `const h=globalThis.__detailsBrowser;const state=()=>({runs:h.runs,loaded:true});export const useAgentRuns=Object.assign(f=>f(state()),{getState:state});export const getAgentRun=id=>h.runs.find(run=>run.id===id);export const loadAgentRuns=async()=>{};`,
  archives: `export const useAgentRunArchives=f=>f({counts:{},runBoards:{}});`,
  runtime: ['allowAgentUnknownCost', 'answerAgentGoal', 'recoverAgentCodexTask', 'retryAgentGoalPlanning', 'decideAgentRunCallLimit'].map(reject).join('\n')
    + `export const stopAgentRun=async id=>{const h=globalThis.__detailsBrowser;h.calls.push({kind:'stop',id});const run=h.runs[0];h.runs=[{...run,status:'paused',activeSince:undefined,goalSupervisor:{...run.goalSupervisor,phase:'stopped'}}];h.refresh();};`,
  bridge: ['materializeAgentCanvasRun', 'executeAgentCanvasRun'].map(reject).join('\n'),
  supervisor: ['answerAgentPersistentGoal', 'continueAgentGoalSupervision', 'resumeAgentPersistentGoal'].map(reject).join('\n')
    + `export const isAgentGoalSupervisionRunning=()=>globalThis.__detailsBrowser.supervisionRunning;`,
  resume: `export const agentGoalHasPendingReceipt=()=>false;export const agentKnownGoalResumeBlockReason=()=>'';`,
  models: `export const safeAgentText=(text,max)=>String(text).slice(0,max);`,
  design: `export const agentDesignDeliveryPending=()=>false;`,
  delivery: reject('renderAgentDesignDeliveries'),
  codex: reject('codexOriginalTasks'),
  flow: `export const useReactFlow=()=>({fitView:()=>{throw Error('本测试未授权定位操作');}});`,
  // 夹具没有历史画布，空画布不提供预览；不创建虚构图片补齐截图。
  media: `export const AgentRunMedia=()=>null;`,
};
const routes = {
  '/agentRuntime/psdExportHost': 'psd',
  '/stores/boardStore': 'board', '/stores/agentStore': 'agent', '/agentRuntime/store': 'runs',
  '/agentRuntime/boardLedger': 'archives', '/agentRuntime/runtime': 'runtime', '/agentRuntime/canvasBridge': 'bridge',
  '/agentRuntime/goalSupervisorHost': 'supervisor', '/agentRuntime/goalResume': 'resume', '/agentRuntime/models': 'models',
  '/agentRuntime/designVariantRework': 'design', '/agentRuntime/designDelivery': 'delivery', '/core/codexBridge': 'codex',
  '/AgentRunMedia': 'media',
};
const pending = {
  assetReplacement: 'hasPendingAgentAssetReplacement', inputRebind: 'hasPendingAgentInputRebind',
  seedUpdate: 'hasPendingAgentSeedUpdate', imageSizeUpdate: 'hasPendingAgentImageSizeUpdate',
  videoDurationUpdate: 'hasPendingAgentVideoDurationUpdate', groupInputs: 'hasPendingAgentGroupInput',
};
const entry = `
import React,{useEffect} from 'react';
import {createRoot} from 'react-dom/client';
import {AgentRunFeed} from '${root}/src/modules/agent/AgentRunFeed.tsx';
const h=globalThis.__detailsBrowser,root=createRoot(document.getElementById('root'));
let instance=0;
function App({generation}){
  useEffect(()=>{h.renderedGeneration=generation;},[generation]);
  return <main><AgentRunFeed runId={h.runs[0].id}/><div className="ag-input-wrap"><textarea aria-label="说明修改要求" placeholder="说明需要调整的地方"/></div></main>;
}
const draw=(remount=false)=>{if(remount)instance++;const generation=++h.generation;root.render(<App key={instance} generation={generation}/>);return generation;};
h.refresh=()=>draw(false);h.remount=()=>draw(true);
h.setRun=index=>{h.runs=[structuredClone(h.fixtures[index])];h.board={activeId:h.runs[0].boardId,nodes:[],onNodesChange(){throw Error('禁止写入画布');}};h.supervisionRunning=false;return draw(true);};
globalThis.fetch=()=>{h.forbidden.push('fetch');return Promise.reject(Error('本展示测试禁止请求模型或外部服务'));};
h.ready=true;draw();
`;
const bundled = await build({
  stdin: { contents: entry, resolveDir: root, loader: 'tsx' }, bundle: true, write: false,
  format: 'iife', platform: 'browser', jsx: 'automatic', loader: { '.md': 'text' }, logLevel: 'error',
  define: { 'process.env.NODE_ENV': '"development"' },
  plugins: [{ name: '仅隔离执行边界', setup(b) {
    b.onResolve({ filter: /.*/ }, a => {
      const value = a.path.replaceAll('\\', '/').replace(/\.(?:tsx?|jsx?)$/u, '');
      if (value === '@xyflow/react') return { path: 'flow', namespace: 'details-browser-stub' };
      if (value.endsWith('.css')) return { path: value, namespace: 'details-browser-css' };
      for (const [suffix, name] of Object.entries(routes)) if (value.endsWith(suffix)) return { path: name, namespace: 'details-browser-stub' };
      for (const [file, name] of Object.entries(pending)) if (value.endsWith('/agentRuntime/' + file)) return { path: name, namespace: 'details-browser-pending' };
    });
    b.onLoad({ filter: /.*/, namespace: 'details-browser-stub' }, a => ({ contents: stubs[a.path], loader: 'tsx', resolveDir: root }));
    b.onLoad({ filter: /.*/, namespace: 'details-browser-pending' }, a => ({ contents: `export const ${a.path}=()=>false;`, loader: 'ts' }));
    b.onLoad({ filter: /.*/, namespace: 'details-browser-css' }, () => ({ contents: '', loader: 'js' }));
  } }],
});
const css = (await Promise.all(['src/styles/theme.css', 'src/styles/cursors.css', 'src/styles/base.css', 'src/modules/agent/agent.css', 'src/modules/agent/autonomous.css'].map(file => readFile(file, 'utf8')))).join('\n').replace('@import "./cursors.css";', '');
// 仅设置测试宿主的宽度和页面滚动，任务卡使用产品原样式。
const hostCss = `html,body,#root{height:auto!important;overflow:visible!important}body{margin:0;background:var(--bg-app);color:var(--text-1)}main{width:100%;max-width:720px;padding:12px;margin:0 auto}.ag-input-wrap{margin:var(--sp-3)}.ag-input-wrap textarea{width:100%;min-width:0}`;
const serialFixtures = JSON.stringify(fixtures).replaceAll('<', '\\u003c');
const html = `<!doctype html><html data-theme="light"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>任务卡详细记录 · 离线验收</title><link rel="stylesheet" href="/app.css"><div id="root"></div><script>const fixtures=${serialFixtures};window.__detailsBrowser={fixtures,runs:[structuredClone(fixtures[${completedIndex}])],board:{activeId:fixtures[${completedIndex}].boardId,nodes:[]},generation:0,renderedGeneration:0,supervisionRunning:false,calls:[],forbidden:[]};</script><script src="/app.js"></script></html>`;
const unexpectedPaths = [];
const server = createServer((request, response) => {
  const pathname = new URL(request.url ?? '/', origin).pathname;
  const entries = { '/': ['text/html; charset=utf-8', html], '/app.js': ['text/javascript; charset=utf-8', bundled.outputFiles[0].text], '/app.css': ['text/css; charset=utf-8', css + '\n' + hostCss] };
  if (pathname === '/favicon.ico') { response.writeHead(204); response.end(); return; }
  const found = entries[pathname];
  if (!found) { unexpectedPaths.push(pathname); response.writeHead(404); response.end(); return; }
  response.writeHead(200, { 'content-type': found[0], 'cache-control': 'no-store' }); response.end(found[1]);
});
const tests = [], screenshots = [], pageErrors = [], externalRequests = [], consoleErrors = [];
let browser;
async function test(name, fn) {
  try { await fn(); tests.push({ name, passed: true }); }
  catch (error) { tests.push({ name, passed: false, error: String(error.stack ?? error) }); }
}
const clipboardInit = () => {
  window.__detailsCopied = [];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.__detailsCopied.push(text); } } });
};
async function prepareContext(options = {}) {
  const context = await browser.newContext({ viewport: { width: 720, height: 1100 } });
  await context.addInitScript(clipboardInit);
  if (options.storageDenied) await context.addInitScript(() => {
    Storage.prototype.getItem = () => { throw new DOMException('测试拒绝存储读取', 'SecurityError'); };
    Storage.prototype.setItem = () => { throw new DOMException('测试拒绝存储写入', 'SecurityError'); };
  });
  await context.route('**/*', route => {
    const url = route.request().url();
    if (url.startsWith(origin + '/')) return route.continue();
    externalRequests.push(url); return route.abort();
  });
  const page = await context.newPage(); page.setDefaultTimeout(12000);
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  return { context, page };
}
async function ready(page) {
  await page.waitForFunction(() => window.__detailsBrowser?.ready && window.__detailsBrowser.renderedGeneration === window.__detailsBrowser.generation && !!document.querySelector('.ag-run-details'));
}
const detailSelector = {
  main: '.ag-run-details', steps: '.ag-run-detail-body > details:nth-child(1)', checks: '.ag-run-detail-body > details:nth-child(2)',
  usage: '.ag-run-detail-body > details:nth-child(3)', technical: '.ag-run-technical',
};
async function openDetail(page, name, open) {
  const locator = page.locator(detailSelector[name]);
  if (await locator.evaluate(node => node.open) !== open) await locator.locator(':scope > summary').click();
  await page.waitForFunction(([selector, expected]) => document.querySelector(selector)?.open === expected, [detailSelector[name], open]);
}
async function states(page) {
  return page.evaluate(selectors => Object.fromEntries(Object.entries(selectors).map(([name, selector]) => [name, document.querySelector(selector)?.open])), detailSelector);
}
async function setRun(page, index) { await page.evaluate(index => window.__detailsBrowser.setRun(index), index); await ready(page); }

try {
  await new Promise((resolveListen, rejectListen) => { server.once('error', rejectListen); server.listen(port, '127.0.0.1', resolveListen); });
  browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', downloadsPath: join(cache, 'downloads'), args: ['--disk-cache-dir=' + join(cache, 'chrome-cache')], env: process.env });
  const { context, page } = await prepareContext();
  await page.goto(origin + '/', { timeout: 120000 }); await ready(page);
  await test('默认只展开做了什么，技术记录折叠', async () => {
    assert.deepEqual(await states(page), { main: false, steps: true, checks: false, usage: false, technical: false });
    await openDetail(page, 'main', true);
    assert.equal(await page.locator('.ag-run-step').count(), fixtures[completedIndex].tasks.length);
    assert.equal(await page.locator('.ag-run-technical-text').isVisible(), false);
  });
  await test('四层展开偏好跨重挂载与页面重新加载保留', async () => {
    for (const [name, open] of [['steps', false], ['checks', true], ['usage', true], ['technical', true]]) await openDetail(page, name, open);
    await page.waitForFunction(() => ['main', 'checks', 'usage', 'technical'].every(name => localStorage.getItem('momo.agent.details.' + name) === 'true') && localStorage.getItem('momo.agent.details.steps') === 'false');
    const expected = { main: true, steps: false, checks: true, usage: true, technical: true };
    await page.evaluate(() => window.__detailsBrowser.remount()); await ready(page);
    assert.deepEqual(await states(page), expected);
    await page.reload(); await ready(page); assert.deepEqual(await states(page), expected);
  });
  await test('复制按钮复制技术记录 pre 的完整文字', async () => {
    await openDetail(page, 'main', true); await openDetail(page, 'technical', true);
    const original = await page.locator('pre.ag-run-technical-text').textContent();
    await page.getByRole('button', { name: '复制技术记录全文' }).click();
    await page.getByText('已复制全部记录', { exact: true }).waitFor();
    const copied = await page.evaluate(() => window.__detailsCopied.at(-1));
    assert.equal(copied, original, '剪贴板文本必须与完整技术记录逐字相同');
    assert(copied.includes(fixtures[completedIndex].goal));
    for (const event of fixtures[completedIndex].events) assert(copied.includes(event.technicalMessage ?? event.message), '复制内容不得遗漏原事件');
  });
  await test('三条真实记录均可挂载且逐条对应检查要求', async () => {
    for (let index = 0; index < fixtures.length; index++) {
      await setRun(page, index); await openDetail(page, 'main', true); await openDetail(page, 'checks', true);
      assert.equal(await page.locator('.ag-run-step').count(), fixtures[index].tasks.length);
      assert.deepEqual(await page.locator('.ag-run-check').evaluateAll(nodes => nodes.map(node => node.dataset.requirementId)), fixtures[index].goalSupervisor.deliverables.map(row => row.id));
      assert.equal(await page.locator('.ag-run-message').getAttribute('data-agent-run-id'), fixtures[index].id);
    }
  });
  await test('说明修改按钮聚焦真实输入框且不自动发送', async () => {
    await setRun(page, 0); await openDetail(page, 'main', true); await openDetail(page, 'checks', true);
    const textarea = page.locator('.ag-input-wrap textarea'); await textarea.fill('我准备补充的修改要求');
    await page.getByRole('button', { name: '在输入框说明修改', exact: true }).first().click();
    await page.waitForFunction(() => document.activeElement?.matches('.ag-input-wrap textarea'));
    assert.equal(await textarea.inputValue(), '我准备补充的修改要求', '聚焦不得覆盖用户已输入的内容');
    assert.deepEqual(await page.evaluate(() => window.__detailsBrowser.calls), []);
  });
  await test('真实执行器在两轮之间仍运行时隐藏继续任务', async () => {
    await setRun(page, completedIndex);
    await page.evaluate(() => { const h = window.__detailsBrowser, run = h.runs[0]; run.status = 'ready'; run.goalSupervisor.phase = 'ready'; delete run.activeSince; h.supervisionRunning = true; h.refresh(); });
    await ready(page);
    assert.equal(await page.getByRole('button', { name: '继续任务', exact: true }).count(), 0);
    assert.equal(await page.getByRole('button', { name: '停止任务', exact: true }).count(), 1);
    await page.evaluate(() => { const h = window.__detailsBrowser; h.supervisionRunning = false; h.runs[0].status = 'paused'; h.runs[0].goalSupervisor.phase = 'stopped'; h.refresh(); });
    await ready(page); assert.equal(await page.getByRole('button', { name: '继续任务', exact: true }).count(), 1);
  });
  await test('规划已用时间每秒递增，停止复用现有动作', async () => {
    await setRun(page, 0);
    await page.evaluate(() => { const h = window.__detailsBrowser, run = h.runs[0], start = Date.now() - 65000; run.status = 'planning'; run.tasks = []; run.updatedAt = start; run.activeSince = start; run.planningReceipts = []; run.goalSupervisor.phase = 'planning'; h.refresh(); });
    await ready(page);
    const timer = page.locator('.ag-run-planning-wait'), before = await timer.textContent();
    assert.match(before, /正在规划（通常 1–4 分钟）· 已用 \d{2,}:\d{2}/u);
    await page.waitForFunction(previous => document.querySelector('.ag-run-planning-wait')?.textContent !== previous, before, { timeout: 3500 });
    const after = await timer.textContent();
    const seconds = value => { const [, minutes, seconds] = /已用 (\d+):(\d+)/u.exec(value); return Number(minutes) * 60 + Number(seconds); };
    assert(seconds(before) >= 65, '计时应从本次规划开始时间计算');
    assert(seconds(after) > seconds(before), '显示计时必须随真实 React interval 更新');
    await page.getByRole('button', { name: '停止任务', exact: true }).click();
    await page.waitForFunction(() => window.__detailsBrowser.calls.some(call => call.kind === 'stop'));
    assert.deepEqual(await page.evaluate(() => window.__detailsBrowser.calls), [{ kind: 'stop', id: fixtures[0].id }]);
    await page.waitForFunction(() => !document.querySelector('.ag-run-planning-wait'));
    assert.equal(await page.getByRole('button', { name: '停止任务', exact: true }).count(), 0, '停止完成后应退出规划等待状态');
  });
  await test('localStorage 拒绝读写时仍能展开及复制，不崩溃', async () => {
    const isolated = await prepareContext({ storageDenied: true });
    try {
      await isolated.page.goto(origin + '/', { timeout: 120000 }); await ready(isolated.page);
      assert.deepEqual(await states(isolated.page), { main: false, steps: true, checks: false, usage: false, technical: false });
      await openDetail(isolated.page, 'main', true); await openDetail(isolated.page, 'checks', true); await openDetail(isolated.page, 'technical', true);
      assert.equal(await isolated.page.locator('.ag-run-check').count(), fixtures[completedIndex].goalSupervisor.deliverables.length);
      await isolated.page.getByRole('button', { name: '复制技术记录全文' }).click();
      await isolated.page.getByText('已复制全部记录', { exact: true }).waitFor();
      assert.equal(await isolated.page.evaluate(() => window.__detailsCopied.at(-1)), await isolated.page.locator('pre.ag-run-technical-text').textContent());
      assert.equal(await isolated.page.locator('.ag-run-message').count(), 1);
      assert.deepEqual(await isolated.page.evaluate(() => window.__detailsBrowser.forbidden), []);
    } finally { await isolated.context.close(); }
  });
  await test('三主题 320/720 宽截图且页面无横向溢出', async () => {
    await page.evaluate(() => localStorage.clear()); await setRun(page, completedIndex);
    await openDetail(page, 'main', true); await openDetail(page, 'checks', true);
    for (const width of [320, 720]) for (const theme of ['light', 'dark', 'black']) {
      await page.setViewportSize({ width, height: 1100 });
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; scrollTo(0, 0); }, theme);
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${theme} ${width}px 页面不得横向溢出`);
      const file = `details-${theme}-${width}.png`;
      await page.screenshot({ path: join(evidence, file), fullPage: true, animations: 'disabled' });
      screenshots.push({ file, theme, width, expanded: ['做了什么', '检查结果'], fixtureRunId: fixtures[completedIndex].id, historicalBoardAvailable: false });
    }
    assert.equal(screenshots.length, 6);
  });
  await test('无页面错误、外部请求、模型调用或真实记录改动', async () => {
    assert.deepEqual(pageErrors, []); assert.deepEqual(consoleErrors, []); assert.deepEqual(externalRequests, []); assert.deepEqual(unexpectedPaths, []);
    assert.deepEqual(await page.evaluate(() => window.__detailsBrowser.forbidden), []);
    assert.equal(await readFile(fixturePath, 'utf8'), fixtureText);
  });
  await context.close();
} catch (error) {
  tests.push({ name: '浏览器宿主启动与执行', passed: false, error: String(error.stack ?? error) });
} finally {
  if (browser) await browser.close();
  server.closeAllConnections();
  if (server.listening) await new Promise(resolveClose => server.close(resolveClose));
  const result = { scope: '真实 AgentRunFeed/AgentRunDetails React 挂载、真实三条只读运行记录、空画布；不伪造预览图或历史交付证明', tests, pass: tests.filter(row => row.passed).length, fail: tests.filter(row => !row.passed).length, screenshots, pageErrors, consoleErrors, externalRequests, unexpectedPaths, modelCalls: 0, systemClipboardWrites: 0 };
  await writeFile(join(evidence, 'summary.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
  if (result.fail) process.exitCode = 1;
}
