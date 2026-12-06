// 真实助手、来源守卫与任务创建；仅隔离模型传输、原生环境和字体读取。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { createServer } from './qa/p13-integ-vite.mjs';
import { designValidationCases, designRequestValidationCases, validDesignBoundaryCases } from './fixtures/agent-design-validation-cases.mjs';

const root = process.cwd(), require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p19-actvalid/test');
const out = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/p19-actvalid/evidence');
await mkdir(cache, { recursive: true }); await mkdir(out, { recursive: true });
const tests = [], errors = [], external = [], pages = [];
async function check(name, run) {
  try { await run(); tests.push({ name, exitCode: 0 }); console.log('PASS ' + name); }
  catch (e) { tests.push({ name, exitCode: 1, error: String(e.stack ?? e) }); console.error('FAIL ' + name + ': ' + e); }
  finally { for (const page of pages.splice(0)) if (!page.isClosed()) await page.close(); }
}
const fixture = JSON.parse(await readFile(join(root, 'scripts/fixtures/agent-action-t22-validation.json'), 'utf8'));
const invalid = fixture.replies;
const label = 'Momo 品牌 E2E 测试样稿';
const fixtureRule = 'design.input.fixture 为 true 时必须同时提供 fixtureLabel 字段，值与 requiredCopy 中样稿标识那条的 text 逐字相同';
const validAction = JSON.parse(invalid[1]); validAction.design.input.fixtureLabel = label;
const fixed = JSON.stringify(validAction);
const broken = '{"action":"workflow","operation":"create","goal":"未闭合"';

const protocolBuild = await build({ entryPoints: [join(root, 'src/core/agentProtocol.ts')], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
const bundleFile = join(cache, 'protocol.cjs'); await writeFile(bundleFile, protocolBuild.outputFiles[0].contents);
const protocol = require(bundleFile);
const legacyProtocolSource = execFileSync('git', ['show', '6c14c653:src/core/agentProtocol.ts'], { cwd: root, encoding: 'utf8' });
const legacyBuild = await build({ stdin: { contents: legacyProtocolSource, loader: 'ts', resolveDir: join(root, 'src/core') }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
const legacyFile = join(cache, 'legacy-protocol.cjs'); await writeFile(legacyFile, legacyBuild.outputFiles[0].contents);
const legacy = require(legacyFile);
await check('T22 两次原回复都是合法 JSON，均仅因缺 fixtureLabel 被拒', () => {
  for (const raw of invalid) {
    const action = JSON.parse(raw);
    assert.equal(action.design.input.fixture, true);
    assert.equal(action.design.input.fixtureLabel, undefined);
    assert.equal(protocol.normalizeAgentAction(action), null);
  }
  assert.deepEqual(protocol.normalizeAgentAction(validAction), validAction);
});
const requiredCases = [
  [{ action: 'search' }, /query/], [{ action: 'search', query: 1 }, /query.*字符串/], [{ action: 'web_search', arguments: { query: '' } }, /query/],
  [{ action: 'ask' }, /question/], [{ action: 'ask', question: false }, /question.*字符串/],
  ...['image', 'edit', 'video'].flatMap(action => [[{ action }, /prompt/], [{ action, prompt: 1 }, /prompt.*字符串/], [{ action, prompt: '  ' }, /prompt.*非空/]]),
  [{ action: 'tool' }, /tool/], [{ action: 'use_tool', tool: 1 }, /tool.*字符串/],
  [{ action: 'reply' }, /text/], [{ action: 'reply', text: [] }, /text.*字符串/],
  [{ action: 'workflow', operation: 'wrong' }, /operation/], [{ action: 'workflow', operation: 'continue' }, /runId/],
  [{ action: 'workflow', operation: 'rework', runId: 'run' }, /taskId/], [{ action: 'workflow', operation: 'answer', runId: 'run' }, /questionId/],
  [{ action: 'workflow', goal: 7 }, /goal.*字符串/], [{ action: 'workflow', operation: 'post', runId: 'run', goal: 'extra' }, /post/],
  [{ action: 'workflow', operation: 'rework', runId: 'run', taskId: 'task', repair: {} }, /repair/],
  [{ action: 'workflow', operation: 'rework', runId: 'run', taskId: 'task', variantId: '' }, /variantId/],
  [{ action: 'unknown' }, /action/],
];
await check('动作必填字段给出可执行原因，合法宽容归一化仍保持', () => {
  assert.equal(typeof protocol.validateAgentAction, 'function', '缺少动作校验原因接口');
  for (const [action, issue] of requiredCases) {
    assert.equal(protocol.normalizeAgentAction(action), null);
    assert.deepEqual(protocol.normalizeAgentAction(action), legacy.normalizeAgentAction(action));
    assert.match(protocol.validateAgentAction(action).issue, issue, JSON.stringify(action));
  }
  for (const action of [validAction, { action: 'workflow' }, { name: 'web_search', arguments: { query: '资料' } }, { action: 'ask', question: '', options: [1, 'a', 'b'] }, { action: 'image', prompt: '图', count: '2', useRefs: 'true' }, { action: 'video', prompt: '片', duration: '3' }, { action: 'tool', name: 'canvas.node_list', arguments: {} }, { action: 'reply', text: '' }]) {
    assert.deepEqual(protocol.validateAgentAction(action).value, legacy.normalizeAgentAction(action));
    assert.deepEqual(protocol.normalizeAgentAction(action), legacy.normalizeAgentAction(action));
  }
});
await check('设计每条拒绝规则透传到动作入口，所有合法边界与快照的归一化输出一致', () => {
  for (const row of designValidationCases) {
    const action = { ...validAction, design: { contextHandle: 'design_t22', input: row.make() } };
    assert.equal(protocol.validateAgentAction(action).issue, row.issue, row.name);
    assert.deepEqual(protocol.normalizeAgentAction(action), legacy.normalizeAgentAction(action), row.name);
  }
  for (const row of designRequestValidationCases) {
    const action = { ...validAction, design: row.make() };
    assert.equal(protocol.validateAgentAction(action).issue, row.issue, row.name);
    assert.deepEqual(protocol.normalizeAgentAction(action), legacy.normalizeAgentAction(action), row.name);
  }
  for (const row of validDesignBoundaryCases) {
    const action = { ...validAction, design: { contextHandle: 'design_t22', input: row.make() } };
    assert.deepEqual(protocol.validateAgentAction(action).value, legacy.normalizeAgentAction(action), row.name);
  }
});

const port = Number(process.env.MOMO_QA_PORT);
assert(Number.isInteger(port) && port >= 1 && port <= 65535, '请通过 MOMO_QA_PORT 提供合法端口');
const origin = `http://127.0.0.1:${port}`, virtual = '\0actvalid-model';
const model = `
import {agentConversationDesignContextTool} from '/src/core/agentRuntime/conversationDesign.ts';
export const state=window.actvalidModel={calls:[],plans:[],responses:[],outputs:[],pending:[],handle:'',nativePrepare:[]};
export async function chatStream(card,messages,opts={}){
 opts.signal?.throwIfAborted();
 if(opts.system?.startsWith('你是 Momo 原生自主创作规划师')){
  state.plans.push({messages:structuredClone(messages)});
  return {text:JSON.stringify({summary:'四比例品牌排版',assumptions:[],questions:[],tasks:[{id:'layout',kind:'llmText',goal:'四比例布局',data:{op:'custom',custom:'按原文和四比例合同排版',customMode:'create'},dependsOn:[],inputs:['copy'],agent:'production',skills:[]}]}),reasoning:''};
 }
 if(!opts.system?.includes('创作 Agent')&&!opts.system?.includes('创作助手'))throw Error('禁止其他模型调用');
 state.calls.push({messages:structuredClone(messages),model:card.id+'::'+card.model,system:opts.system});
 let text=state.responses.shift();
 if(text==='__hold__')return new Promise((resolve,reject)=>{opts.signal.addEventListener('abort',()=>reject(new DOMException('已取消','AbortError')),{once:true});state.pending.push(value=>resolve({text:value}));});
 if(typeof text!=='string')throw Error('隔离响应已用完，不允许额外请求');
 if(text.includes('design_t22')){
  if(!state.handle){const q=window.agentRuntimeQA;const r=await agentConversationDesignContextTool.run({}, {channel:'assistant',boardId:q.useBoard.getState().activeId,signal:opts.signal});state.handle=r.data.contextHandle;}
  text=text.replaceAll('design_t22',state.handle);
 }
 state.outputs.push(text);opts.onText?.(text);return {text,reasoning:''};
}
export const chatOnce=async()=>{throw Error('禁止额外模型调用')};export const chatPromptResult=chatOnce;
`;
const server = await createServer({ root, configFile: false, cacheDir: join(cache, 'vite'), esbuild: { jsx: 'automatic' },
  optimizeDeps: { entries: ['scripts/qa/agent-runtime.html'] }, logLevel: 'error',
  plugins: [{ name: 'actvalid-offline-ports', enforce: 'pre', resolveId(id, importer) {
    const file = importer?.replaceAll('\\', '/') ?? '';
    if (id.endsWith('/services/llm') && /(?:agentRuntime\/runtime|agentEngine)\.ts$/.test(file)) return virtual;
    if (file.endsWith('/agentRuntime/conversationDesign.ts') && id === '../utils') return '\0actvalid-native-utils';
    if (file.endsWith('/agentRuntime/conversationDesign.ts') && id === '../services/posterLocal') return '\0actvalid-fonts';
    if (file.endsWith('/agentRuntime/runtime.ts') && id === './designDelivery') return '\0actvalid-native-prepare';
  }, load(id) {
    if (id === virtual) return model;
    if (id === '\0actvalid-native-utils') return `export * from '/src/core/utils.ts';export const isTauri=true;`;
    if (id === '\0actvalid-fonts') return `export const posterFonts=async()=>[{postScriptName:'NotoSansCJK-Regular',family:'Noto Sans CJK',label:'常规'},{postScriptName:'NotoSansCJK-Bold',family:'Noto Sans CJK',label:'粗体'}];`;
    // 原生来源副本保存由既有设计回归覆盖；此处只验证动作合法后沿真实 Runtime 建立任务。
    if (id === '\0actvalid-native-prepare') return `export async function prepareAgentDesignRequest(id,options){options.signal.throwIfAborted();window.actvalidModel.nativePrepare.push(id);}`;
  } }],
  server: { host: '127.0.0.1', port, strictPort: true, open: false, hmr: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } },
});
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
let browser, context;
const goal = '请用当前 Logo 和主图制作四比例品牌样稿，文案逐字保留：' + validAction.design.input.requiredCopy.map(c => c.text).join('；');
async function setup(responses) {
  const page = await context.newPage(); pages.push(page);
  page.on('pageerror', e => errors.push(String(e)));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
    external.push(url.origin); return route.abort();
  });
  await page.goto(origin + '/scripts/qa/agent-runtime.html', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.agentRuntimeQA && window.actvalidModel);
  await page.evaluate(async ({ responses, goal }) => {
    const q = window.agentRuntimeQA, a = q.useAgent;
    await a.getState().initPrefs(); q.useSettings.getState().update('theme', 'light');
    const board = q.useBoard.getState(), boardId = board.activeId;
    const nodes = [{id:'copy',type:'prompt',selected:true,position:{x:0,y:0},data:{text:goal}}];
    q.useBoard.setState({ nodes, edges: [], boards: { [boardId]: { ...board.boards[boardId], nodes, edges: [] } } });
    q.useAssets.setState({ loaded: true, items: [{ id: 'logo_asset', kind: 'image', path: 'G:/fixture/logo.png', name: 'Logo', boardId }, { id: 'photo_asset', kind: 'image', path: 'G:/fixture/photo.png', name: '办公主图', boardId }] });
    await q.store.changeAgentRuns(() => []);
    a.setState({ conversationId: 'actvalid-chat', mode: 'agent', messages: [], running: false, resolver: null, epoch: 0, summary: '', summaryUpto: 0, attachments: [], draft: goal, webSearch: false,
      autonomousPrefs: { mode: 'confirm', limits: { maxCalls: 8, maxCost: 1, maxRetries: 0, maxParallel: 1, perModelParallel: 1, timeoutMs: 3600000, allowUnknownCost: true }, modelAdmissionIntervalMs: 0 } });
    Object.assign(window.actvalidModel, { calls: [], plans: [], responses, outputs: [], pending: [], handle: '', nativePrepare: [] });
    window.actvalidEngine = await import('/src/core/agentEngine.ts');
  }, { responses, goal });
  return page;
}
async function send(page) { await page.evaluate(() => window.actvalidEngine.sendAgentMessage()); }
async function state(page) {
  return page.evaluate(() => ({ message: window.agentRuntimeQA.useAgent.getState().messages.at(-1), calls: window.actvalidModel.calls, outputs: window.actvalidModel.outputs, plans: window.actvalidModel.plans.length, runs: window.agentRuntimeQA.store.useAgentRuns.getState().runs, running: window.agentRuntimeQA.useAgent.getState().running }));
}
try {
  await server.listen(); browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  for (const [index, raw] of invalid.entries()) await check(`T22 第${index + 1}次回复补上 fixtureLabel 后建立真实 workflow`, async () => {
    const page = await setup([raw, fixed]); await send(page); const s = await state(page);
    await writeFile(join(out, `corrected-${index + 1}.json`), JSON.stringify(s, null, 2));
    assert.equal(s.calls.length, 2); assert.equal(s.plans, 1); assert.equal(s.runs.length, 1); assert.notEqual(s.runs[0].status, 'failed');
    const correction = s.calls[1].messages.map(m => m.text).join('\n');
    assert(correction.includes(fixtureRule)); assert(!correction.includes('不是合法的 JSON'));
    assert.equal(s.calls[0].model, s.calls[1].model); assert.equal(s.runs[0].designRequest.fixtureLabel, label);
    assert.equal(s.message.agentRunId, s.runs[0].id); assert.equal(s.running, false);
    assert(s.message.steps.some(step => /参数已补全/.test(step.text)));
    assert(s.message.details.includes(s.outputs[0])); assert(s.message.details.includes(fixtureRule));
    const designLine = s.calls[0].system.split('\n').find(line => line.startsWith('四比例品牌排版'));
    const example = designLine.match(/design:(\{.*?\})。/s)?.[1];
    assert(example, '非样稿主示例需要可单独作为对象读取');
    const { runInNewContext } = await import('node:vm');
    const sample = JSON.parse(JSON.stringify(runInNewContext('(' + example + ')')));
    assert.equal(sample.input.fixture, false); assert(!Object.hasOwn(sample.input, 'fixtureLabel'));
    assert.deepEqual(sample.input.requiredCopy, [{ id: 'brand', text: '用户或选中原稿的逐字文案', minFontSizePx: 24 }]);
    assert(designLine.includes('仅当用户明确说明是样稿/测试稿时改为fixture:true,fixtureLabel:"与 requiredCopy 中样稿标识那条 text 逐字相同"'));
    assert(!s.calls[0].system.includes(label), '系统提示不得包含具体的验收样稿文案');
    assert(/fixture:false.*不带.*fixtureLabel/.test(designLine));
    await page.close();
  });
  await check('T22 两次都缺字段：仅两次请求，正文/过程是参数不完整，详细记录含两次原因和原文，保存后可读', async () => {
    const page = await setup(invalid); await send(page); const s = await state(page);
    assert.equal(s.calls.length, 2); assert.equal(s.plans, 0); assert.equal(s.runs.length, 0); assert.equal(s.running, false);
    assert.match(s.message.text, /任务参数不完整.*未能建立任务/); assert(!s.message.text.includes('格式有误'));
    assert(s.message.steps.some(step => step.status === 'error' && /参数仍不完整/.test(step.text)));
    assert(s.message.steps.every(step => !/格式有误|格式仍有误/.test(step.text)));
    for (const raw of s.outputs) assert(s.message.details.includes(raw));
    assert.equal(s.message.details.split(fixtureRule).length - 1, 2);
    const message = page.locator('.ag-msg.assistant').last(), detail = message.locator('details.ag-run-details');
    assert.equal(await detail.getAttribute('open'), null); assert.match(await detail.locator('summary').innerText(), /详细记录/);
    assert(!((await message.locator('.ag-bubble').innerText()).includes('"action"')));
    const screenshots = [];
    for (const [theme, width, height, file] of [['light', 1440, 900, 'parameter-error-light.png'], ['dark', 1440, 900, 'parameter-error-dark.png'], ['black', 1440, 900, 'parameter-error-black.png'], ['light', 700, 900, 'parameter-error-narrow.png']]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(theme => window.agentRuntimeQA.useSettings.getState().update('theme', theme), theme);
      await message.scrollIntoViewIfNeeded(); await page.screenshot({ path: join(out, file), animations: 'disabled' }); screenshots.push(file);
      assert.match(await message.locator('.ag-bubble').innerText(), /参数不完整/);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '窄窗口不产生页面横向溢出');
    }
    await detail.locator('summary').click(); assert((await detail.innerText()).includes(fixtureRule));
    await writeFile(join(out, 'parameter-error.json'), JSON.stringify({ ...s, screenshots }, null, 2));
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => window.agentRuntimeQA);
    await page.evaluate(() => window.agentRuntimeQA.useAgent.getState().initPrefs());
    const restored = await page.evaluate(() => window.agentRuntimeQA.useAgent.getState().messages.at(-1));
    assert.equal(restored.details, s.message.details); assert.equal(restored.text, s.message.text); await page.close();
  });
  await check('真正非法 JSON 仍沿格式纠错，第二次合法 reply 正常显示', async () => {
    const page = await setup([broken, '{"action":"reply","text":"已重新整理。"}']); await send(page); const s = await state(page);
    assert.equal(s.calls.length, 2); assert.match(s.calls[1].messages.map(m => m.text).join('\n'), /不是合法.*JSON/);
    assert.equal(s.message.text, '已重新整理。'); assert.equal(s.runs.length, 0); await page.close();
  });
  await check('格式纠错后改成参数错误时，最后状态据当前失败分类且不第三次请求', async () => {
    const page = await setup([broken, invalid[1]]); await send(page); const s = await state(page);
    assert.equal(s.calls.length, 2); assert.equal(s.runs.length, 0); assert.match(s.message.text, /参数不完整/);
    assert(s.message.details.includes(broken)); assert(s.message.details.includes(fixtureRule)); await page.close();
  });
  await check('参数纠错后变成非法 JSON 时，最后状态是格式失败且不第三次请求', async () => {
    const page = await setup([invalid[0], broken]); await send(page); const s = await state(page);
    assert.equal(s.calls.length, 2); assert.match(s.message.text, /回复格式有误/);
    assert(s.message.steps.some(step => step.status === 'error' && /格式仍有误/.test(step.text))); await page.close();
  });
  await check('其他已知动作缺字段也得到具体纠错原因，停止后迟到结果不执行', async () => {
    const page = await setup(['{"action":"image","prompt":false}', '__hold__']);
    await page.evaluate(() => { window.actvalidSending = window.actvalidEngine.sendAgentMessage(); });
    await page.waitForFunction(() => window.actvalidModel.pending.length === 1);
    const pending = await state(page); assert.equal(pending.calls.length, 2);
    assert.match(pending.calls[1].messages.map(m => m.text).join('\n'), /prompt.*字符串/);
    await page.evaluate(async fixed => { window.actvalidEngine.stopAssistant(); window.actvalidModel.pending[0](fixed); await window.actvalidSending; }, fixed);
    const s = await state(page); assert.equal(s.runs.length, 0); assert.equal(s.running, false); assert.match(s.message.text, /已停止/); await page.close();
  });
} finally { await context?.close(); await browser?.close(); await server.close(); }
await check('浏览器无异常、零外部网络请求', () => { assert.deepEqual(errors, []); assert.deepEqual(external, []); });
const result = { at: new Date().toISOString(), tests, passed: tests.filter(t => t.exitCode === 0).length, failed: tests.filter(t => t.exitCode !== 0).length, errors, external, paidModelCalls: 0 };
await writeFile(join(out, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ passed: result.passed, failed: result.failed, out })); if (result.failed) process.exitCode = 1;
