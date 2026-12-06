// 真实解析函数 + 原助手/任务/消息组件；仅替换模型传输，禁止真实网络与生成。
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import { createServer } from './qa/p13-integ-vite.mjs';

const root = process.cwd(), require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const ts = require('typescript');
const cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p19-actparse/test');
const out = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/p19-actparse/evidence');
await mkdir(cache, { recursive: true }); await mkdir(out, { recursive: true });
const tests = [], errors = [], external = [], pages = [];
async function check(name, run) {
  try { await run(); tests.push({ name, exitCode: 0 }); console.log('PASS ' + name); }
  catch (error) { tests.push({ name, exitCode: 1, error: String(error.stack ?? error) }); console.error('FAIL ' + name + ': ' + error); }
  finally { for (const page of pages.splice(0)) if (!page.isClosed()) await page.close(); }
}

// AST 逐字提取私有纯函数，调用真实归一化器与 utils；不复制解析实现。
const source = await readFile(join(root, 'src/core/agentEngine.ts'), 'utf8');
const ast = ts.createSourceFile('agentEngine.ts', source, ts.ScriptTarget.Latest, true);
const functions = ['cleanActionReply', 'parseActionObject', 'parseAction'].map(name => {
  const node = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name);
  assert(node || name !== 'parseAction', '缺少真实 parseAction');
  return node ? source.slice(node.getStart(ast), node.end) : '';
}).join('\n');
const built = await build({ stdin: { contents: `import {normalizeAgentAction} from './src/core/agentProtocol';\nimport {parseJsonLoose} from './src/core/utils';\n${functions}\nexport {parseAction,parseJsonLoose};`, loader: 'ts', resolveDir: root }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
const bundle = join(cache, 'parse.cjs'); await writeFile(bundle, built.outputFiles[0].contents);
const { parseAction, parseJsonLoose } = require(bundle);
const raw = (await readFile(join(root, 'scripts/fixtures/agent-action-run9-trailing.txt'), 'utf8')).trimEnd();
const valid = raw.slice(0, -1), expected = JSON.parse(valid);
await check('脱敏真实记录解析为 workflow/create，goal 逐字保持', () => {
  const action = parseAction(raw);
  assert.equal(action?.action, 'workflow'); assert.equal(action.operation, 'create');
  assert.equal(action.goal, expected.goal); assert.equal(parseJsonLoose(raw), null, '共享解析器不得放宽');
});
const originalPath = join(root, 'work/build-cache/p19-actparse/real/run9-raw-reply.json');
let original;
try { original = JSON.parse(await readFile(originalPath, 'utf8')).text; }
catch (error) { if (error.code !== 'ENOENT') throw error; }
if (original) await check('本机只读完整原记录回放，goal 逐字保持', () => {
  const action = parseAction(original), corrected = JSON.parse(original.slice(0, -1));
  assert.equal(action?.action, 'workflow'); assert.equal(action.operation, 'create'); assert.equal(action.goal, corrected.goal);
});
for (const suffix of ['}}', ']', ' } ] } \r\n\t', ' \r\n\t']) await check('接受完整对象后多余闭括号或空白 ' + JSON.stringify(suffix), () => {
  assert.deepEqual(parseAction(valid + suffix), expected);
});
await check('字符串花括号、转义引号、反斜杠及嵌套对象数组不打断配对', () => {
  for (const goal of ['先保留 {原图}，再检查 } 和 {', '写上 "{引号内的花括号}"，路径 C:\\图\\；最后一个字是反斜杠\\', '引号前两条反斜杠 \\" 后仍有 }']) {
    const action = { action: 'workflow', operation: 'create', goal };
    assert.deepEqual(parseAction(JSON.stringify(action) + '}]'), action);
  }
  const action = { action: 'tool', tool: 'canvas.node_list', args: { list: [{ text: '"}]{' }], nested: { value: '\\' } } };
  assert.deepEqual(parseAction(JSON.stringify(action) + '}}]'), action);
});
await check('思考块和代码围栏仍沿原规则剥离', () => {
  assert.deepEqual(parseAction('<think>先看 { 这不是动作 }</think>\n```json\n' + raw + '\n```'), expected);
});
await check('尾随普通说明文字与原 parseJsonLoose 结果逐字段一致', () => {
  for (const suffix of [' 请开始执行', '\n这是本次操作的说明。', ' 可继续查看{说明']) {
    const text = valid + suffix, legacy = parseJsonLoose(text);
    assert.notEqual(legacy, null, '原规则能解析的回复必须继续接受');
    assert.deepEqual(parseAction(text), legacy);
  }
});
await check('连续两个动作、含闭括号的尾文及不完整对象一律不执行', () => {
  for (const text of [valid + valid, valid + '\n' + valid, valid + ' 请检查 } 的说明', valid + '}}接着做', valid.slice(0, -1), '{"action":"workflow","goal":[}]}']) {
    assert.equal(parseJsonLoose(text), null, '原规则本来就应解析失败');
    assert.equal(parseAction(text), null, text);
  }
});

const port = Number(process.env.MOMO_QA_PORT);
assert(Number.isInteger(port) && port >= 1 && port <= 65535, '请通过 MOMO_QA_PORT 提供合法端口');
const origin = `http://127.0.0.1:${port}`, virtual = '\0actparse-offline-model';
const model = `
export const state=window.actparseModel={calls:[],plans:[],responses:[],pending:[]};
export async function chatStream(card,messages,opts={}){
  opts.signal?.throwIfAborted();
  if(opts.system?.startsWith('你是 Momo 原生自主创作规划师')){
    state.plans.push({messages:structuredClone(messages)});
    return {text:JSON.stringify({summary:'同源免费4K放大和矢量',assumptions:[],questions:[],tasks:[
      {id:'up',kind:'enhanceLocal',goal:'免费本地放大到4K',data:{engine:'local',target:{longEdge:4096}},dependsOn:[],inputs:['source'],agent:'production',skills:[]},
      {id:'vec',kind:'vectorize',goal:'同源智能矢量',data:{preset:'line-art'},dependsOn:[],inputs:['source'],agent:'production',skills:[]}
    ]}),reasoning:''};
  }
  if(!opts.system?.includes('创作 Agent')&&!opts.system?.includes('创作助手'))throw Error('禁止其他模型调用');
  state.calls.push({messages:structuredClone(messages),model:card.id+'::'+card.model});
  const text=state.responses.shift();
  if(text==='__hold__')return new Promise((resolve,reject)=>{opts.signal.addEventListener('abort',()=>reject(new DOMException('已取消','AbortError')),{once:true});state.pending.push(value=>resolve({text:value}));});
  if(typeof text!=='string')throw Error('隔离响应已用完，不允许额外请求');
  opts.onText?.(text);
  return {text,reasoning:''};
}
export const chatOnce=async()=>{throw Error('禁止额外模型调用')};
export const chatPromptResult=chatOnce;
`;
const server = await createServer({ root, configFile: false, cacheDir: join(cache, 'vite'), esbuild: { jsx: 'automatic' },
  optimizeDeps: { entries: ['scripts/qa/agent-runtime.html'] }, logLevel: 'error',
  plugins: [{ name: 'actparse-offline-transport', enforce: 'pre', resolveId(id, importer) {
    if (id.endsWith('/services/llm') && /(?:agentRuntime\/runtime|agentEngine)\.ts$/.test(importer?.replaceAll('\\', '/') ?? '')) return virtual;
  }, load(id) { if (id === virtual) return model; } }],
  server: { host: '127.0.0.1', port, strictPort: true, open: false, hmr: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } },
});
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
let browser, context;
const goal = '把当前图片免费放大到4K，并从同一原图转成智能矢量。';
const broken = '{"action":"workflow","operation":"create","goal":"保留原图"';
const brokenAgain = '{"action":"workflow",完全非法}';
async function fixture(responses, earlierGeneration = false) {
  const page = await context.newPage();
  pages.push(page);
  page.on('pageerror', e => errors.push(String(e)));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
    external.push(url.origin); return route.abort();
  });
  await page.goto(origin + '/scripts/qa/agent-runtime.html', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.agentRuntimeQA && window.actparseModel);
  await page.evaluate(async ({ responses, goal, earlierGeneration }) => {
    const q = window.agentRuntimeQA, a = q.useAgent;
    await a.getState().initPrefs();
    q.useSettings.getState().update('theme', 'light');
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64; canvas.getContext('2d').strokeRect(8, 8, 48, 48);
    const source = { id: 'source', type: 'image', position: { x: 0, y: 0 }, selected: true, data: { src: canvas.toDataURL('image/png') } };
    const board = q.useBoard.getState(), boardId = board.activeId;
    q.useBoard.setState({ nodes: [source], edges: [], boards: { [boardId]: { ...board.boards[boardId], nodes: [source], edges: [] } } });
    await q.store.changeAgentRuns(() => []);
    a.setState({ conversationId: 'actparse-chat', mode: 'agent', messages: earlierGeneration ? [{id:'old-picture',role:'assistant',text:'上一轮图片',time:1,results:[{kind:'image',src:source.data.src}]}] : [], running: false, resolver: null, epoch: 0, summary: '', summaryUpto: 0, attachments: [], draft: goal, webSearch: false,
      autonomousPrefs: { mode: 'confirm', limits: { maxCalls: 8, maxCost: 1, maxRetries: 0, maxParallel: 1, perModelParallel: 1, timeoutMs: 3600000, allowUnknownCost: true }, modelAdmissionIntervalMs: 0 } });
    Object.assign(window.actparseModel, { calls: [], plans: [], responses, pending: [] });
    window.actparseEngine = await import('/src/core/agentEngine.ts');
  }, { responses, goal, earlierGeneration });
  return page;
}
async function send(page) { await page.evaluate(() => window.actparseEngine.sendAgentMessage()); }
async function state(page) {
  return page.evaluate(() => ({ message: window.agentRuntimeQA.useAgent.getState().messages.at(-1), calls: window.actparseModel.calls, plans: window.actparseModel.plans.length, runs: window.agentRuntimeQA.store.useAgentRuns.getState().runs, running: window.agentRuntimeQA.useAgent.getState().running }));
}
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  await check('agentLoop 瑕疵 JSON 只请求一次理解，实际建立原 workflow', async () => {
    const page = await fixture([raw]); await send(page); const s = await state(page);
    await writeFile(join(out, 'workflow.json'), JSON.stringify(s, null, 2));
    assert.equal(s.calls.length, 1); assert.equal(s.plans, 1); assert.equal(s.runs.length, 1); assert.equal(s.message.agentRunId, s.runs[0].id);
    assert.equal(s.runs[0].goal, goal, '补充含 runId/工具 ID，整段不进目标，只留用户原话'); assert(!s.runs[0].goal.includes('Agent补充执行要点')); assert(!s.runs[0].goal.includes(expected.goal.slice(0, 40))); assert(!s.message.text.includes('"action"')); assert.equal(s.running, false);
    await page.close();
  });
  await check('agentLoop 对象后跟普通说明文字一次请求直接执行，不触发纠错', async () => {
    const page = await fixture([valid + '\n这是本次操作的说明。']); await send(page); const s = await state(page);
    assert.equal(s.calls.length, 1); assert.equal(s.plans, 1); assert.equal(s.runs.length, 1);
    assert.equal(s.message.agentRunId, s.runs[0].id); assert.equal(s.message.details, undefined);
    assert.equal(s.runs[0].goal, goal, '补充含 runId/工具 ID，整段不进目标，只留用户原话'); assert(!s.runs[0].goal.includes('Agent补充执行要点')); assert(!s.runs[0].goal.includes(expected.goal.slice(0, 40))); assert.equal(s.running, false);
    await page.close();
  });
  await check('非法动作仅纠错一次，第二次合法动作沿真实 workflow 执行', async () => {
    const page = await fixture(['<think>推理 {}</think>\n```json\n' + broken + '\n```', valid]); await send(page); const s = await state(page);
    await writeFile(join(out, 'corrected-workflow.json'), JSON.stringify(s, null, 2));
    assert.equal(s.calls.length, 2); assert.equal(s.runs.length, 1); assert.equal(s.plans, 1);
    assert(s.calls[1].messages.some(m => /不是合法.*JSON|不合法.*JSON/.test(m.text) && /一个.*JSON.*动作/.test(m.text)), '纠错提示必须通过原 scratch 进入第二次请求');
    assert.equal(s.calls[0].model, s.calls[1].model); assert.equal(s.message.agentRunId, s.runs[0].id);
    await page.close();
  });
  await check('两次非法即停止：可读正文、折叠原文、持久恢复、仅两次请求', async () => {
    const page = await fixture([broken, brokenAgain], true); await send(page); const s = await state(page);
    assert.equal(s.calls.length, 2); assert.equal(s.plans, 0); assert.equal(s.runs.length, 0); assert.equal(s.running, false);
    assert.match(s.message.text, /回复格式有误/); assert.match(s.message.text, /重新发送|换个说法/);
    assert(!s.message.text.includes('"action"')); assert(s.message.details.includes(broken)); assert(s.message.details.includes(brokenAgain));
    const message = page.locator('.ag-msg.assistant').last(), detail = message.locator('details.ag-run-details');
    assert.equal(await detail.getAttribute('open'), null); assert.match(await detail.locator('summary').innerText(), /详细记录/);
    assert(!((await message.locator('.ag-bubble').innerText()).includes('"action"')));
    await page.screenshot({ path: join(out, 'format-error-light.png'), animations: 'disabled' });
    await detail.locator('summary').click(); assert((await detail.innerText()).includes(brokenAgain));
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => window.agentRuntimeQA);
    await page.evaluate(() => window.agentRuntimeQA.useAgent.getState().initPrefs());
    const restored = await page.evaluate(() => window.agentRuntimeQA.useAgent.getState().messages.at(-1));
    assert.equal(restored.details, s.message.details); assert.equal(restored.text, s.message.text);
    await page.close();
  });
  await check('普通文字回复不触发格式纠错', async () => {
    const text = '可以先讨论构图，再决定下一步。'; const page = await fixture([text]); await send(page); const s = await state(page);
    assert.equal(s.calls.length, 1); assert.equal(s.message.text, text); assert.equal(s.message.details, undefined); assert.equal(s.runs.length, 0); await page.close();
  });
  await check('纠错后仍是普通文字时按失败处理，不再请求', async () => {
    const page = await fixture([broken, '我会马上建立任务。']); await send(page); const s = await state(page);
    assert.equal(s.calls.length, 2); assert.equal(s.runs.length, 0); assert.match(s.message.text, /回复格式有误/); assert(s.message.details.includes('我会马上建立任务。')); await page.close();
  });
  await check('function-calling 兜底识别先于格式纠错', async () => {
    const page = await fixture(['{"action":"not-a-momo-action","name":"canvas.node_list","arguments":{}}', '{"action":"reply","text":"已读取当前画布。"}']); await send(page); const s = await state(page);
    assert.equal(s.calls.length, 2); assert.equal(s.message.text, '已读取当前画布。'); assert.equal(s.message.details, undefined); assert.equal(s.runs.length, 0); await page.close();
  });
  await check('纠错请求仍可停止，迟到合法动作不得建立任务', async () => {
    const page = await fixture([broken, '__hold__']);
    await page.evaluate(() => { window.actparseSending = window.actparseEngine.sendAgentMessage(); });
    await page.waitForFunction(() => window.actparseModel.calls.length === 2 && window.actparseModel.pending.length === 1);
    await page.evaluate(async text => { window.actparseEngine.stopAssistant(); window.actparseModel.pending[0](text); await window.actparseSending; }, valid);
    const s = await state(page); assert.equal(s.calls.length, 2); assert.equal(s.runs.length, 0); assert.equal(s.running, false); assert.match(s.message.text, /已停止/); await page.close();
  });
  await check('纠错与其他动作共用原十二轮上限', async () => {
    const page = await fixture([broken, ...Array(12).fill('{"action":"search","query":"不会联网"}')]); await send(page); const s = await state(page);
    assert.equal(s.calls.length, 12); assert.equal(s.plans, 0); assert.equal(s.runs.length, 0); assert.match(s.message.text, /轮数较多/); await page.close();
  });
  await check('本轮较晚出现第二个非法动作也不再次纠错', async () => {
    const page = await fixture([broken, '{"action":"search","query":"不联网"}', brokenAgain]); await send(page); const s = await state(page);
    assert.equal(s.calls.length, 3); assert.equal(s.runs.length, 0); assert.match(s.message.text, /回复格式有误/); await page.close();
  });
  await check('最后一轮非法不越过轮次上限，也不把 JSON 当正文', async () => {
    const page = await fixture([...Array(11).fill('{"action":"search","query":"不联网"}'), broken]); await send(page); const s = await state(page);
    assert.equal(s.calls.length, 12); assert.equal(s.runs.length, 0); assert.match(s.message.text, /回复格式有误/); assert(s.message.details.includes(broken)); await page.close();
  });
} finally { await context?.close(); await browser?.close(); await server.close(); }
await check('浏览器无异常、零外部网络请求', () => { assert.deepEqual(errors, []); assert.deepEqual(external, []); });
const result = { at: new Date().toISOString(), tests, passed: tests.filter(t => t.exitCode === 0).length, failed: tests.filter(t => t.exitCode !== 0).length, errors, external, realReplay: !!original, screenshot: 'format-error-light.png', paidModelCalls: 0 };
await writeFile(join(out, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ passed: result.passed, failed: result.failed, out }));
if (result.failed) process.exitCode = 1;
