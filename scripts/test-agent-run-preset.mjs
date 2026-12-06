/** 直达模板：只替换模型/原生计算边界，附件入板、模板建点、拆分与像素检查均用生产实现。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createServer } from './qa/p13-integ-vite.mjs';
import { stickerRealArgs, stickerUserRequest } from './qa/stk3-w-fixture.mjs';

const root = process.cwd(), require = createRequire(import.meta.url);
const cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/stk2-a1/run-preset');
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? join(cache, 'evidence'));
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = cache;
await mkdir(cache, { recursive: true }); await mkdir(evidence, { recursive: true });
const port = Number(process.env.MOMO_QA_PORT);
assert.ok(Number.isInteger(port) && port > 0 && port <= 65535, '通过 MOMO_QA_PORT 提供合法 QA 端口');
const origin = `http://127.0.0.1:${port}`, cases = [], pageErrors = [], external = [];
const check = async (name, fn) => {
  try { const data = await fn(); cases.push({ name, passed: true, ...(data === undefined ? {} : { data }) }); console.log('PASS ' + name); }
  catch (error) { cases.push({ name, passed: false, error: String(error.stack ?? error) }); console.error('FAIL ' + name + ': ' + error.message); }
};

await check('品牌规范只追加已填写字段，空包与占位行不进入提示词', async () => {
  const ts = require('typescript'), source = await readFile(join(root, 'src/core/stores/designStore.ts'), 'utf8');
  const ast = ts.createSourceFile('designStore.ts', source, ts.ScriptTarget.Latest, true);
  const actual = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'brandPrompt');
  assert.ok(actual, '使用真实品牌提示词函数');
  const code = ts.transpileModule(actual.getText(ast), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const state = { brands: {} }, module = { exports: {} };
  new Function('exports', 'useDesign', code)(module.exports, { getState: () => state });
  const run = kit => { state.brands.board = kit; return module.exports.brandPrompt('board', '一只柯基'); };
  const empty = { enabled: true, name: '', colors: [], fonts: '', rules: '', forbidden: '' };
  assert.equal(run(empty), '一只柯基');
  assert.equal(run({ ...empty, name: '品牌', fonts: '  ', colors: ['', ' '], rules: '\n ' }), '一只柯基\n【品牌规范：品牌】');
  assert.equal(run({ ...empty, name: '小狗', colors: ['#0055AA'], rules: '保留胸背带' }), '一只柯基\n【品牌规范：小狗】\n标准色：#0055AA\n保留胸背带');
  assert.equal(run({ ...empty, fonts: '幼圆', forbidden: '不加标志' }), '一只柯基\n【品牌规范】\n字体要求：幼圆\n禁止：不加标志');
  assert.equal(run({ ...empty, rules: '保留胸背带\n \n保持黄白毛色' }), '一只柯基\n【品牌规范】\n保留胸背带\n保持黄白毛色');
  assert.equal(run({ ...empty, enabled: false, rules: '不应追加' }), '一只柯基');
});

await check('简单请求只注入直达规则，多步骤和原任务按需展开', async () => {
  const ts = require('typescript'), source = await readFile(join(root, 'src/core/agentEngine.ts'), 'utf8');
  const ast = ts.createSourceFile('agentEngine.ts', source, ts.ScriptTarget.Latest, true);
  const selected = ast.statements.filter(node => ts.isVariableStatement(node)
    ? node.declarationList.declarations.some(declaration => /^AGENT_(?:SYSTEM|[A-Z_]+_RULES)$/.test(declaration.name.getText(ast)))
    : ts.isFunctionDeclaration(node) && node.name?.text === 'agentSystemForTurn');
  assert.ok(selected.some(node => ts.isFunctionDeclaration(node)), '按需提示词必须有可独立核对的构造入口');
  const code = ts.transpileModule(selected.map(node => node.getFullText(ast)).join('\n') + '\n;globalThis.__presetPromptTest={agentSystemForTurn,AGENT_SYSTEM};', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const toolHint = ids => '\nTOOLS:' + JSON.stringify(ids ?? ['expanded']);
  new Function('agentToolHint', code)(toolHint);
  const api = globalThis.__presetPromptTest; delete globalThis.__presetPromptTest;
  const simple = ['做一套9个卡通表情包，透明背景，配字收到，卡通字体', '做多机位九宫格', '把照片本地放大到4K', '把照片转矢量'];
  const rows = simple.map(input => ({ input, prompt: api.agentSystemForTurn(input, [], [], []) }));
  for (const row of rows) {
    assert.match(row.prompt, /canvas\.run_preset/);
    assert.match(row.prompt, /只填短字段|短字段/);
    assert.match(row.prompt, /同名型号有多家时.*modelId.*服务商名::型号/);
    assert.match(row.prompt, /多步|多步骤/);
    const tools = /矢量/u.test(row.input) ? ["canvas.draw_svg", "canvas.run_preset", "canvas.node_list"] : ["canvas.run_preset", "canvas.node_list"];
    assert.ok(row.prompt.includes("TOOLS:" + JSON.stringify(tools)), "只展开本轮矢量与原直达工具，保持窄目录");
    assert.equal(row.prompt.includes('canvas.preview_output_replacement'), false);
    assert.equal(row.prompt.includes('fontPostScriptNames'), false);
    assert.equal(row.prompt.includes('operation":"rework'), false);
  }
  const multi = api.agentSystemForTurn('先做表情包，再把每张放大到4K', [], [], []);
  assert.match(multi, /workflow/); assert.match(multi, /TOOLS:\["expanded"\]/);
  const original = api.agentSystemForTurn('继续原来的任务', [{ id: 'original' }], [], []);
  assert.match(original, /canvas\.media_context/); assert.match(original, /canvas\.media_recovery_context/);
  assert.match(original, /operation":"continue/); assert.ok(original.length > rows[0].prompt.length);
  return { simple: rows.map(row => ({ input: row.input, characters: row.prompt.length })), multiCharacters: multi.length, originalCharacters: original.length };
});

const denied = `const denied=(...args)=>{(globalThis.__presetUnexpected??=[]).push(args);throw Error('直达模板测试禁止真实模型、原生计算或其他执行边界')};`;
const runner = denied + `
export async function runFlow(id,signal,guard={}){
 signal?.throwIfAborted();globalThis.__presetHarness.flowCalls++;guard.beforeNode?.(id);
 if(!guard.runNode)throw Error('直达模板必须沿runFlow使用严格单次节点入口');
 await guard.runNode(id,async()=>denied('default-runner'));guard.afterNode?.(id);
 const {useBoard}=await import('/src/core/stores/boardStore.ts');
 return useBoard.getState().nodes.find(node=>node.id===id)?.data.status==='done';
}
export const runCanvasTaskNode=(id,options)=>globalThis.__presetHarness.runNode(id,options);
export const runCurrentNode=denied,llmTextTransform=denied,runImageGen=denied,runEnhanceLocal=denied,runVectorize=denied,runVideoGen=denied,runComfy=denied,runLlmText=denied,runRelight=denied,runMultiAngle=denied,runAudioGen=denied,runVideoDub=denied,runVideoEnhance=denied,runAllFlows=denied;
export const collectUpstreamParts=()=>[],collectUpstream=()=>({texts:[],images:[],videos:[],audios:[]}),orderedInEdges=()=>[],readCanvasNodeOutput=collectUpstream,imagePromptInput=()=>({prompt:'',images:[]}),flowRunNodeIds=()=>[],isNodeDirty=()=>false,collectImageRefsFor=()=>[],RUNNABLE_KINDS=[];
`;
const server = await createServer({ root, configFile: false, cacheDir: join(cache, 'vite'), logLevel: 'error', optimizeDeps: { entries: [], noDiscovery: true, include: ["react","react/jsx-runtime","react/jsx-dev-runtime","react-dom","react-dom/client","zustand","zustand/shallow","zustand/react/shallow","nanoid","ag-psd","jszip","@xyflow/react","@tauri-apps/api/core","@tauri-apps/api/path","@tauri-apps/api/event","@tauri-apps/api/app","@tauri-apps/api/window","@tauri-apps/plugin-dialog","@tauri-apps/plugin-fs","@tauri-apps/plugin-store","@tauri-apps/plugin-http","@tauri-apps/plugin-opener","@tauri-apps/plugin-updater","@tauri-apps/plugin-process","@crabnebula/tauri-plugin-drag","pdfjs-dist","pdf-lib","opencc-js","opencc-js/t2cn"] }, resolve: { dedupe: ['react', 'react-dom'] },
  plugins: [{ name: 'assistant-preset-offline', enforce: 'pre',
    resolveId(id, importer) {
      if (id === '/__assistant-preset-ui.ts') return '\0assistant-preset:ui';
      const from = importer?.replaceAll('\\', '/'), key = id.replaceAll('\\', '/');
      if (from?.includes('/src/') && /(?:^|\/)runner(?:\.ts)?$/.test(key)) return '\0assistant-preset:runner';
      if (from?.includes('/src/') && /(?:^|\/)imageGeneration(?:\.ts)?$/.test(key)) return '\0assistant-preset:image';
    },
    load(id) { if (id === '\0assistant-preset:runner') return runner; if (id === '\0assistant-preset:image') return denied + 'export const generateImage=denied;'; if (id === '\0assistant-preset:ui') return 'export {createElement,Fragment,useState} from "react";export {createRoot} from "react-dom/client";'; },
    configureServer(vite) { vite.middlewares.use('/__assistant-preset', (_req, res) => { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><html><head><meta charset="utf-8"></head><body>直达模板离线检查</body></html>'); }); },
  }],
  server: { host: '127.0.0.1', port, strictPort: true, open: false, hmr: false, preTransformRequests: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } },
});
let browser, page;
try {
  await server.listen();
  const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
  browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--explicitly-allowed-ports=' + port, '--disk-cache-dir=' + join(cache, 'chrome-cache')] });
  page = await browser.newPage(); page.on('pageerror', error => pageErrors.push(String(error)));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
    external.push(url.href); return route.abort();
  });
  await page.goto(origin + '/__assistant-preset', { timeout: 120000 });
  await page.evaluate(async () => {
    const { assistantPresetCapability, assistantPresetSchema, validateAssistantPreset } = await import('/src/core/assistantPreset.ts');
    const { registerCapability, executeCapability, getCapability } = await import('/src/core/capability/index.ts');
    const { useBoard } = await import('/src/core/stores/boardStore.ts');
    const { useAgent } = await import('/src/core/stores/agentStore.ts');
    const { useSettings } = await import('/src/core/stores/settingsStore.ts');
    const { useUsage } = await import('/src/core/stores/usageStore.ts');
    const { useAssets } = await import('/src/core/stores/assetStore.ts');
    const { estimateCost } = await import('/src/core/pricing.ts');
    registerCapability(assistantPresetCapability);
    const need = (pass, message) => { if (!pass) throw Error(message); };
    let generation = 0;
    function image(green = false) {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 32;
      const ctx = canvas.getContext('2d'); ctx.fillStyle = green ? '#00ff00' : '#ad784d'; ctx.fillRect(0, 0, 32, 32);
      return canvas.toDataURL('image/png');
    }
    function sheet(data) {
      const n = data.gridPresetId === 'sticker16' ? 4 : data.gridPresetId === 'story4' ? 2 : 3, canvas = document.createElement('canvas'); canvas.width = canvas.height = n * 128;
      const ctx = canvas.getContext('2d');
      if (data.stickerBackground === 'key') { ctx.fillStyle = String(data.stickerKeyColor); ctx.fillRect(0, 0, canvas.width, canvas.height); }
      for (let i = 0; i < n * n; i++) { ctx.fillStyle = `rgb(${80 + i * 7},${40 + i * 2},${110 + i * 5})`; ctx.fillRect(i % n * 128 + 36, Math.floor(i / n) * 128 + 28, 56, 72); }
      return canvas.toDataURL('image/png');
    }
    const harness = {
      useBoard, useAgent, useSettings, useUsage, assistantPresetSchema, validateAssistantPreset, getCapability, estimateCost, need,
      flowCalls: 0, generationCalls: 0, submitted: 0, phase: 'idle', mode: 'normal', inputs: [], snapshots: [],
      seed({ model = 'api', green = false, images = 1, budget = {} } = {}) {
        const id = 'preset-board-' + (++generation), conversationId = 'preset-conversation-' + generation;
        const provider = { id: 'api', name: '离线绘画模型', baseUrl: 'https://offline.invalid', apiKey: 'offline', enabled: true, models: { image: { protocol: 'openai', models: ['gpt-image-2.6-flare', 'gpt-image-1'] } } };
        const codex = { id: 'codex-membership', name: 'Codex 会员', baseUrl: '', apiKey: '', models: { image: { protocol: 'codex', models: ['codex-image'] } } };
        const modelId = model === 'codex' ? 'codex-membership::codex-image' : model === 'key' ? 'api::gpt-image-1' : 'api::gpt-image-2.6-flare';
        useSettings.setState(state => ({ settings: { ...state.settings, codexImageEnabled: model === 'codex', pricing: { ...state.settings.pricing, overrides: {} }, models: { providers: [provider, codex], defaults: { image: modelId } }, budget: { dailyCap: 0, perRunCap: 0, confirmOverCost: 0, ...budget } } }));
        useUsage.setState({ rows: {}, loaded: true }); useAssets.setState({ items: [], loaded: true });
        const sources = Array.from({ length: images }, () => image(green));
        const user = { id: 'preset-user-' + generation, role: 'user', text: '做一套9个卡通表情包，透明背景，配字收到，卡通字体', images: sources, time: Date.now() };
        const assistant = { id: 'preset-assistant-' + generation, role: 'assistant', text: '', time: Date.now() };
        useAgent.setState({ conversationId, messages: [user, assistant], imageModelId: modelId, attachments: [], running: false, referenceMode: 'auto' });
        const nodes = [], edges = [], meta = { id, name: '直达模板测试', createdAt: Date.now(), updatedAt: Date.now() };
        useBoard.setState({ activeId: id, nodes, edges, boards: { [id]: { nodes, edges, meta } }, order: [id], archived: {}, loaded: true });
        this.controller = new AbortController(); this.context = { channel: 'assistant', boardId: id, signal: this.controller.signal, assistantTurn: { conversationId, messageId: assistant.id, userMessageId: user.id, images: [...sources] } };
        this.flowCalls = 0; this.generationCalls = 0; this.submitted = 0; this.phase = 'idle'; this.mode = 'normal'; this.inputs = []; this.snapshots = []; this.release = undefined;
        return this.context;
      },
      async runNode(id, options) {
        need(options?.beforeSubmit && options?.assertCurrent && options?.signal, '必须继承严格执行、检查与取消入口');
        need(!options.agentCapability, '直达模板不能进入 Agent 多步骤执行器');
        options.signal.throwIfAborted(); options.assertCurrent();
        const board = useBoard.getState(), node = board.nodes.find(row => row.id === id);
        need(node?.type === 'imageGen', '此夹具只允许单次生图，禁止真实放大或矢量计算');
        this.inputs.push(structuredClone(node.data)); this.snapshots.push({ nodes: board.nodes.map(row => ({ id: row.id, type: row.type })), edges: structuredClone(board.edges) });
        await options.beforeSubmit(); this.submitted++; this.generationCalls++;
        useBoard.getState().updateData(id, { status: 'running' }, { result: true }); this.phase = 'submitted';
        if (this.mode === 'delay') await new Promise(resolve => { this.release = resolve; });
        const generated = sheet(node.data);
        // 故意模拟取消后仍到达的服务端响应；生产外层须自行阻断后续拆分和交付。
        if (useBoard.getState().activeId === board.activeId && useBoard.getState().nodes.some(row => row.id === id)) useBoard.getState().updateData(id, { status: 'done', results: [generated], picked: 0 }, { result: true });
        this.phase = 'returned';
        return { status: 'done', outputs: [generated] };
      },
      async execute(args, confirmed = false) {
        try { return await executeCapability('canvas.run_preset', args, this.context, confirmed ? { confirmed: true } : undefined); }
        catch (error) { return { kind: 'thrown', error: String(error.message ?? error) }; }
      },
      snapshot() {
        const state = useBoard.getState();
        return { boardId: state.activeId, nodes: state.nodes.map(node => ({ id: node.id, type: node.type, parentId: node.parentId, data: node.data })), edges: state.edges, generationCalls: this.generationCalls, flowCalls: this.flowCalls, submitted: this.submitted, inputs: this.inputs, atSubmit: this.snapshots };
      },
    };
    window.__presetHarness = harness;
  });

  await check('工具注册为显式扣费能力，短字段 schema 无环视和反向引用', async () => {
    const facts = await page.evaluate(() => {
      const h = window.__presetHarness, definition = h.getCapability('canvas.run_preset'), patterns = [];
      const walk = value => { if (!value || typeof value !== 'object') return; if (typeof value.pattern === 'string') patterns.push(value.pattern); for (const child of Object.values(value)) if (typeof child === 'object') walk(child); };
      walk(h.assistantPresetSchema);
      return { id: definition.id, risk: definition.risk, allowed: definition.agentSpendAllowed, fields: Object.keys(definition.inputSchema.properties), schema: h.assistantPresetSchema, patterns };
    });
    assert.equal(facts.risk, 'spend'); assert.equal(facts.allowed, true);
    assert.deepEqual(facts.fields.sort(), ['preset', 'expressions', 'captions', 'captionPosition', 'captionStyle', 'style', 'subject', 'background', 'modelId', 'quality', 'target'].sort());
    for (const pattern of facts.patterns) { assert.doesNotThrow(() => new RegExp(pattern, 'u')); assert.equal(/\(\?(?:[=!]|<[=!])|\\[1-9]|\\k</.test(pattern), false, pattern); }
    const builtin = await readFile(join(root, 'src/core/capability/builtin.ts'), 'utf8'); assert.match(builtin, /registerCapability\(assistantPresetCapability\)/);
    return facts;
  });

  await check('合理描述可压缩，未知模板、滥用字段、越界配字及内部用语仍拒绝', async () => {
    const facts = await page.evaluate(() => {
      const h = window.__presetHarness, invalid = [
        { preset: 'made-up' }, { preset: 'ai-sticker9', style: '风'.repeat(61) }, { preset: 'ai-sticker9', subject: '柯'.repeat(12001) },
        { preset: 'ai-sticker9', subject: '柯基；data:image/png;base64,AAAA' },
        { preset: 'ai-sticker9', subject: '保持毛色\u0007' }, { preset: 'ai-sticker9', subject: '总控读取nodeId后重试' },
        { preset: 'ai-sticker9', expressions: ['开心\u0007'] }, { preset: 'ai-sticker9', expressions: ['开心，runId=内部编号'] },
        { preset: 'ai-sticker9', expressions: Array(10).fill('开心') }, { preset: 'ai-sticker9', captions: ['字'.repeat(41)] },
        { preset: 'ai-sticker9', captions: ['一\n二\n三'] }, { preset: 'ai-sticker9', captionStyle: 'comic' },
        { preset: 'ai-sticker9', runId: 'internal' }, { preset: 'upscale', target: '16k' },
      ];
      return invalid.map(args => { try { h.validateAssistantPreset(args); return { args, rejected: false }; } catch (error) { return { args, rejected: true, message: String(error.message) }; } });
    });
    assert.ok(facts.every(row => row.rejected), JSON.stringify(facts)); return facts;
  });

  await check('用户真实柯基要求不因字数失败，动作与拟声词逐格对应', async () => {
    const facts = await page.evaluate(async ({ args, request }) => {
      const h = window.__presetHarness; h.seed({ model: 'codex' });
      h.useAgent.setState(state => ({ messages: state.messages.map(row => row.role === 'user' ? { ...row, text: request } : row) }));
      const validated = h.validateAssistantPreset(args), result = await h.execute(args);
      return { validated, result, state: h.snapshot() };
    }, { args: stickerRealArgs, request: stickerUserRequest });
    assert.deepEqual(facts.validated, stickerRealArgs);
    assert.equal(facts.result.kind, 'done', JSON.stringify(facts.result));
    const node = facts.state.nodes.find(row => row.type === 'imageGen');
    assert.ok(node.data.prompt.length <= 1200); assert.match(node.data.prompt, /去除蓝紫背带/); assert.match(node.data.prompt, /不拟人化/);
    assert.doesNotMatch(node.data.prompt, /保留[^。；\n]*配饰/);
    assert.equal(facts.state.generationCalls, 1); assert.equal(facts.result.data.results.length, 9);
    const cells = facts.state.nodes.filter(row => row.parentId);
    assert.deepEqual(cells.map(row => row.data.name), stickerRealArgs.expressions);
    assert.deepEqual(cells.map(row => row.data.caption.text), stickerRealArgs.captions);
    for (const [index, expression] of stickerRealArgs.expressions.entries()) assert.ok(node.data.prompt.includes(`${index + 1}.${expression}`));
    return { prompt: node.data.prompt, count: cells.length, captions: cells.map(row => row.data.caption.text), calls: facts.state.generationCalls };
  });

  await check('四百字主体确定性压缩且截断前拒绝隐藏的不安全文字', async () => {
    const facts = await page.evaluate(() => {
      const h = window.__presetHarness, args = { preset: 'ai-sticker9', subject: '去掉背带，保留黄白毛色。'.repeat(40), style: '风'.repeat(60) };
      const one = h.validateAssistantPreset(args), two = h.validateAssistantPreset(args);
      const invalid = ['柯'.repeat(400) + 'data:image/png;base64,AAAA', '柯'.repeat(400) + '总控读取nodeId'];
      return { one, two, rejected: invalid.map(subject => { try { h.validateAssistantPreset({ preset: 'ai-sticker9', subject }); return false; } catch { return true; } }) };
    });
    assert.deepEqual(facts.one, facts.two); assert.ok(facts.one.subject.length <= 160); assert.ok(facts.one.subject.includes('去掉背带'));
    assert.ok(facts.rejected.every(Boolean)); return facts;
  });

  await check('动物要求只在用户原话中出现时也进入生成及复验的同一提示词', async () => {
    const facts = await page.evaluate(async () => {
      const h = window.__presetHarness; h.seed({ model: 'codex' });
      h.useAgent.setState(state => ({ messages: state.messages.map(row => row.role === 'user' ? { ...row, text: '这是宠物，请不要拟人化，做九宫格表情包' } : row) }));
      const result = await h.execute({ preset: 'ai-sticker9', subject: '去掉背带，保留立耳和黄白毛色' });
      return { result, prompt: h.snapshot().inputs[0]?.prompt };
    });
    assert.equal(facts.result.kind, 'done', JSON.stringify(facts.result)); assert.match(facts.prompt, /不拟人化/); return facts;
  });

  await check('API 先确认一次，真实附件入板后仅一次生图并拆成9个透明配字表情', async () => {
    const facts = await page.evaluate(async () => {
      const h = window.__presetHarness; h.seed();
      const args = { preset: 'ai-sticker9', style: 'Q版', subject: '柯基，黄白毛', background: 'transparent', captions: ['收到', '', '好呀'], captionStyle: 'cartoon' };
      const pending = await h.execute(args), before = h.snapshot(), result = await h.execute(args, true), state = h.snapshot();
      return { pending, before, result, state };
    });
    assert.equal(facts.pending.kind, 'confirm'); assert.equal(facts.before.generationCalls, 0); assert.equal(facts.before.nodes.length, 0, '等待确认时不应先创建附件或生成节点');
    assert.equal(facts.pending.prompt, '将用「离线绘画模型 · gpt-image-2.6-flare」生成 1 张整图（预计约 ¥0.12），再在本机拆分和配字。');
    assert.equal(facts.result.kind, 'done', JSON.stringify(facts.result));
    const { data } = facts.result, state = facts.state; assert.equal(data.kind, 'preset-result'); assert.equal(data.checks.passed, true);
    assert.equal(state.flowCalls, 1); assert.equal(state.generationCalls, 1); assert.equal(state.submitted, 1); assert.equal(data.results.length, 9);
    const generationNode = state.nodes.find(node => node.type === 'imageGen'), group = state.nodes.find(node => node.type === 'group');
    const photo = state.nodes.find(node => node.type === 'image' && !node.parentId);
    assert.ok(photo?.data.conversationAttachment, '照片通过真实附件入口落入画布'); assert.ok(generationNode && group);
    assert.equal(state.nodes.filter(node => node.type === 'prompt').length, 0);
    assert.equal(state.edges.some(edge => edge.source === photo.id && edge.target === generationNode.id), true);
    const members = state.nodes.filter(node => node.parentId === group.id); assert.equal(members.length, 9);
    assert.equal(members.every(member => state.edges.some(edge => edge.source === generationNode.id && edge.target === member.id)), true);
    assert.equal(generationNode.data.modelId, 'api::gpt-image-2.6-flare'); assert.equal(generationNode.data.count, 1); assert.equal(generationNode.data.parallel, 1);
    assert.ok(generationNode.data.prompt.length <= 1200); assert.equal(generationNode.data.prompt.includes('收到'), false);
    assert.equal(members[0].data.caption.text, '收到'); assert.ok(members[0].data.reportDetail.includes(members[0].data.caption.fontUsed));
    assert.equal(members[1].data.caption, undefined); assert.equal(members[2].data.caption.text, '好呀');
    assert.ok(members.every(node => node.data.stickerSplit.transparentRatio > 0));
    for (const result of data.results) assert.ok(members.some(member => member.data.src === result.src));
    return { calls: { dialogue: 0, image: state.generationCalls }, scope: '此项直接从真实能力信封开始，不调用对话模型；对话一次结束由路由测试另验', result: { text: facts.result.text, kind: data.kind, checks: data.checks, count: data.results.length }, nodeStructure: state.nodes.map(({ id, type, parentId }) => ({ id, type, parentId })), edges: state.edges, promptCharacters: generationNode.data.prompt.length };
  });

  await check('真实柯基参数原样回放：裸型号选择OpenAI卡，低画质写入生成节点', async () => {
    const facts = await page.evaluate(async () => {
      const h = window.__presetHarness; h.seed({ model: 'codex' });
      h.useSettings.setState(state => ({ settings: { ...state.settings, models: { ...state.settings.models, providers: state.settings.models.providers.map(p => p.id === 'api' ? { ...p, id: 'EF1pBdXH', name: 'OpenAI' } : p) } } }));
      const args = { preset: 'ai-sticker9', subject: '照片中的黄白柯基，保留大立耳、额头白纹和蓝紫胸背带', style: '可爱Q版卡通，圆润线条，表情鲜明', expressions: ['开心', '比心', '点赞', '哭泣', '生气', '震惊', '害羞', '疑问', '晚安'], captions: ['开心', '比心', '点赞', '哭泣', '生气', '震惊', '害羞', '疑问', '晚安'], captionPosition: 'bottom', captionStyle: 'cartoon', background: 'transparent', modelId: 'gpt-image-2.6-flare', quality: 'low' };
      const validated = h.validateAssistantPreset(args), pending = await h.execute(args), result = await h.execute(args, true);
      return { args, validated, pending, result, state: h.snapshot() };
    });
    assert.deepEqual(facts.validated, facts.args);
    assert.equal(facts.pending.kind, 'confirm', JSON.stringify(facts.pending)); assert.match(facts.pending.prompt, /OpenAI/);
    assert.equal(facts.result.kind, 'done', JSON.stringify(facts.result));
    const node = facts.state.nodes.find(row => row.type === 'imageGen');
    assert.equal(node.data.modelId, 'EF1pBdXH::gpt-image-2.6-flare'); assert.equal(node.data.quality, 'low');
    assert.equal(facts.state.inputs[0].quality, 'low'); assert.equal(facts.state.generationCalls, 1); assert.equal(facts.result.data.results.length, 9);
    assert.deepEqual(facts.state.nodes.filter(row => row.parentId).map(row => row.data.caption.text), facts.args.captions);
    return { modelId: node.data.modelId, quality: node.data.quality, calls: facts.state.generationCalls, count: facts.result.data.results.length };
  });

  await check('型号重名、未知裸名和不存在的完整键均在建点前拒绝，不兜底', async () => {
    const rows = await page.evaluate(async () => {
      const h = window.__presetHarness, rows = [];
      for (const modelId of ['gpt-image-2.6-flare', 'missing-image', 'api::missing-image', 'missing::gpt-image-2.6-flare']) {
        h.seed({ model: 'codex' });
        if (modelId === 'gpt-image-2.6-flare') h.useSettings.setState(state => ({ settings: { ...state.settings, models: { ...state.settings.models, providers: [...state.settings.models.providers, { ...state.settings.models.providers[0], id: 'other', name: '另一服务商' }] } } }));
        rows.push({ modelId, result: await h.execute({ preset: 'ai-sticker9', modelId }), state: h.snapshot() });
      }
      return rows;
    });
    for (const row of rows) {
      assert.ok(['thrown', 'error', 'blocked'].includes(row.result.kind), JSON.stringify(row.result));
      assert.equal(row.state.nodes.length, 0); assert.equal(row.state.generationCalls, 0);
      const error = row.result.error ?? row.result.reason;
      if (row.modelId === 'gpt-image-2.6-flare') assert.equal(error, '本机有多家提供 gpt-image-2.6-flare：离线绘画模型、另一服务商。请说明用哪一家，例如「用 离线绘画模型 的」。');
      else assert.ok(error.includes('没有找到名为 ' + row.modelId + ' 的绘画模型'), error);
    }
    return rows.map(({ modelId, result }) => ({ modelId, result }));
  });

  await check('同名裸型号沿助手默认绘画模型执行，完成回复说明实际选择', async () => {
    const facts = await page.evaluate(async () => {
      const h = window.__presetHarness; h.seed();
      h.useSettings.setState(state => ({ settings: { ...state.settings, models: { ...state.settings.models, providers: [
        { ...state.settings.models.providers[0], id: 'relay', name: 'grsai' },
        { ...state.settings.models.providers[0], name: 'OPENAI' },
        ...state.settings.models.providers.slice(1),
      ] } } }));
      const args = { preset: 'ai-sticker9', modelId: 'gpt-image-2.6-flare', quality: 'low' };
      const pending = await h.execute(args), result = await h.execute(args, true);
      return { pending, result, state: h.snapshot() };
    });
    assert.equal(facts.pending.kind, 'confirm'); assert.match(facts.pending.prompt, /OPENAI · gpt-image-2.6-flare/);
    assert.equal(facts.result.kind, 'done', JSON.stringify(facts.result));
    assert.match(facts.result.text, /使用 OPENAI · gpt-image-2.6-flare（创作助手默认绘画模型）/);
    assert.equal(facts.state.inputs[0].modelId, 'api::gpt-image-2.6-flare'); assert.equal(facts.state.inputs[0].quality, 'low');
    assert.equal(facts.state.generationCalls, 1); return { prompt: facts.pending.prompt, text: facts.result.text, calls: facts.state.generationCalls };
  });

  await check('服务商名称限定型号优先于另一家同名默认，支持四种用户写法', async () => {
    const rows = await page.evaluate(async () => {
      const h = window.__presetHarness, rows = [];
      for (const modelId of ['OPENAI::gpt-image-2.6-flare', 'OpenAI · gpt-image-2.6-flare', 'OpenAI gpt-image-2.6-flare', 'OpenAI 的 gpt-image-2.6-flare']) {
        h.seed();
        h.useSettings.setState(state => ({ settings: { ...state.settings, models: { ...state.settings.models, providers: [...state.settings.models.providers, { ...state.settings.models.providers[0], id: 'openai-account', name: 'OPENAI' }] } } }));
        const result = await h.execute({ preset: 'ai-story4', modelId }, true);
        rows.push({ modelId, result, state: h.snapshot() });
      }
      return rows;
    });
    for (const row of rows) {
      assert.equal(row.result.kind, 'done', JSON.stringify(row.result)); assert.equal(row.state.inputs[0].modelId, 'openai-account::gpt-image-2.6-flare');
      assert.doesNotMatch(row.result.text, /创作助手默认绘画模型/); assert.equal(row.state.generationCalls, 1);
    }
    return rows.map(row => ({ input: row.modelId, used: row.state.inputs[0].modelId, calls: row.state.generationCalls }));
  });

  await check('开发开关关闭时测试卡被拒，已有API模型也不兜底', async () => {
    const rows = await page.evaluate(async () => {
      const { updateMockPreferences, getMockProviderCard } = await import('/src/core/dev/mockPreferences.ts');
      const h = window.__presetHarness, provider = getMockProviderCard(), rows = [];
      updateMockPreferences({ enabled: false });
      const modelId = provider.id + '::' + provider.models.image.models[0];
      for (const selection of ['explicit', 'assistant', 'default']) {
        h.seed();
        const args = { preset: 'ai-sticker9' };
        if (selection === 'explicit') args.modelId = modelId;
        else if (selection === 'assistant') h.useAgent.setState({ imageModelId: modelId });
        else {
          h.useAgent.setState({ imageModelId: undefined });
          h.useSettings.setState(state => ({ settings: { ...state.settings, models: { ...state.settings.models, defaults: { image: modelId } } } }));
        }
        const result = await h.execute(args, true); rows.push({ selection, modelId, result, state: h.snapshot() });
      }
      return rows;
    });
    for (const row of rows) {
      assert.equal(row.result.kind, 'thrown'); assert.equal(row.result.error, row.selection === 'explicit' ? `没有找到名为 ${row.modelId} 的绘画模型，请在设置中核对型号` : '测试服务商尚未开启，请到设置的开发者卡片打开开关，或换一个模型');
      assert.equal(row.state.nodes.length, 0); assert.equal(row.state.generationCalls, 0); assert.equal(row.state.flowCalls, 0); assert.equal(row.state.submitted, 0); assert.deepEqual(row.state.inputs, []);
    }
    return rows.map(({ selection, result }) => ({ selection, result }));
  });

  await check('测试卡按ID或协议识别：估价0且跳过确认与已耗尽的API预算', async () => {
    const rows = await page.evaluate(async () => {
      const { updateMockPreferences, getMockProviderCard } = await import('/src/core/dev/mockPreferences.ts');
      const h = window.__presetHarness, provider = getMockProviderCard(), rows = [];
      updateMockPreferences({ enabled: true });
      try {
        for (const [index, [id, protocol]] of [['momo-test', 'openai'], ['test-protocol', 'mock']].entries()) {
          h.seed({ budget: { dailyCap: .01, perRunCap: .01, confirmOverCost: .001 } });
          // M 的虚拟开发卡不从 Settings 读取；使用真实入口提供的两种测试型号。
          const modelId = provider.id + '::' + provider.models.image.models[index];
          h.useAgent.setState({ imageModelId: modelId });
          const now = new Date(), today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
          h.useUsage.setState({ rows: { [today + '|other|api']: { calls: 1, fails: 0, images: 1, videoSec: 0, audioSec: 0, inTok: 0, outTok: 0, estCost: 50, durs: [] } } });
          const def = h.getCapability('canvas.run_preset'), args = { preset: 'ai-sticker9' };
          const estimate = def.estimate(args, h.context), policy = def.confirm('assistant', args, h.context);
          const directCost = h.estimateCost('gpt-image-2.6-flare', { images: 1 }, { id, protocol });
          const result = await h.execute(args); rows.push({ id, protocol, modelId, estimate, policy, directCost, result, state: h.snapshot() });
        }
        return rows;
      } finally { updateMockPreferences({ enabled: false }); }
    });
    for (const row of rows) {
      assert.equal(row.directCost, 0); assert.equal(row.estimate.cost, 0); assert.equal(row.estimate.billing, 'test'); assert.equal(row.policy.type, 'immediate');
      assert.equal(row.result.kind, 'done', JSON.stringify(row.result)); assert.equal(row.state.generationCalls, 1);
      assert.equal(row.state.inputs[0].modelId, row.modelId); assert.equal(row.state.submitted, 1);
    }
    return rows.map(({ id, protocol, modelId, estimate, policy, result }) => ({ id, protocol, modelId, estimate, policy, kind: result.kind }));
  });

  await check('付费确认复用预算估价：覆盖单价、明确0元与未知单价分别展示', async () => {
    const rows = await page.evaluate(async () => {
      const h = window.__presetHarness, rows = [];
      for (const [model, perImage] of [['gpt-image-2.6-flare', .3789], ['gpt-image-2.6-flare', 0], ['unknown-price-image', null]]) {
        h.seed();
        h.useSettings.setState(state => ({ settings: { ...state.settings, pricing: { ...state.settings.pricing, overrides: perImage === null ? {} : { [model]: { perImage } } }, models: { ...state.settings.models, providers: state.settings.models.providers.map(p => p.id === 'api' ? { ...p, models: { image: { protocol: 'openai', models: [model] } } } : p) } } }));
        const args = { preset: 'ai-sticker9', modelId: model }, def = h.getCapability('canvas.run_preset');
        const estimate = def.estimate(args, h.context), result = await h.execute(args); rows.push({ model, perImage, estimate, result, state: h.snapshot() });
      }
      return rows;
    });
    for (const row of rows) {
      assert.equal(row.result.kind, 'confirm'); assert.equal(row.state.nodes.length, 0); assert.equal(row.state.generationCalls, 0);
      if (row.perImage === null) { assert.match(row.result.prompt, /费用以服务商账单为准/); assert.doesNotMatch(row.result.prompt, /¥0\.00/); }
      else { assert.equal(row.estimate.cost, row.perImage); assert.ok(row.result.prompt.includes(`预计约 ¥${row.estimate.cost.toFixed(2)}`), row.result.prompt); }
      assert.doesNotMatch(row.result.prompt, /会使用模型额度/);
    }
    return rows.map(({ model, perImage, estimate, result }) => ({ model, perImage, estimate, prompt: result.prompt }));
  });

  await check('完成配字回复使用中文字体显示名，未知字体保留原名', async () => {
    const ts = require('typescript'), source = await readFile(join(root, 'src/core/assistantPreset.ts'), 'utf8');
    const ast = ts.createSourceFile('assistantPreset.ts', source, ts.ScriptTarget.Latest, true);
    const declaration = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'captionFontLabel');
    assert.ok(declaration, '独立核对生产字体显示名入口');
    const code = ts.transpileModule(declaration.getText(ast) + '\nreturn captionFontLabel;', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const labels = await page.evaluate(async code => {
      const { CAPTION_FONTS, CARTOON_CAPTION_FONTS } = await import('/src/core/imageCaption.ts');
      const label = new Function('CAPTION_FONTS', 'CARTOON_CAPTION_FONTS', code)(CAPTION_FONTS, CARTOON_CAPTION_FONTS);
      return ['HYDaBaiTu', 'Microsoft YaHei', 'unlisted-local-font'].map(label);
    }, code);
    assert.deepEqual(labels, ['汉仪大白兔', '微软雅黑', 'unlisted-local-font']);
    const facts = await page.evaluate(async () => {
      const h = window.__presetHarness; h.seed();
      const result = await h.execute({ preset: 'ai-sticker9', captions: ['收到'], captionStyle: 'cartoon' }, true);
      const { CAPTION_FONTS, CARTOON_CAPTION_FONTS } = await import('/src/core/imageCaption.ts');
      const used = h.snapshot().nodes.find(row => row.data.caption)?.data.caption.fontUsed;
      return { result, used, label: [...CAPTION_FONTS, ...CARTOON_CAPTION_FONTS].find(row => row.value === used)?.label ?? used };
    });
    assert.equal(facts.result.kind, 'done', JSON.stringify(facts.result)); assert.ok(facts.label);
    assert.ok(facts.result.text.includes(`实际字体：${facts.label}。`), facts.result.text);
    if (facts.used !== facts.label) assert.equal(facts.result.text.includes(`实际字体：${facts.used}`), false);
    return { labels, used: facts.used, label: facts.label, text: facts.result.text };
  });

  await check('画质档位按所选型号校验，2.5与2.6六档、其他GPT四档', async () => {
    const rows = await page.evaluate(async () => {
      const h = window.__presetHarness, rows = [];
      for (const [model, quality] of [['gpt-image-2.5-flare', 'max'], ['gpt-image-2.6-flare', 'xhigh'], ['gpt-image-1', 'max'], ['gpt-image-1', 'ultra']]) {
        h.seed();
        h.useSettings.setState(state => ({ settings: { ...state.settings, models: { ...state.settings.models, providers: state.settings.models.providers.map(p => p.id === 'api' ? { ...p, models: { image: { protocol: 'openai', models: [model] } } } : p) } } }));
        const result = await h.execute({ preset: 'ai-story4', modelId: model, quality }, true);
        rows.push({ model, quality, result, state: h.snapshot() });
      }
      return rows;
    });
    for (const row of rows) {
      if (row.model.includes('2.')) { assert.equal(row.result.kind, 'done', JSON.stringify(row.result)); assert.equal(row.state.inputs[0].quality, row.quality); }
      else { assert.ok(['thrown', 'error'].includes(row.result.kind)); assert.equal(row.state.nodes.length, 0); assert.equal(row.state.generationCalls, 0); assert.match(row.result.error, /画质/); assert.match(row.result.error, /auto.*high.*medium.*low/); if (row.quality === 'max') assert.doesNotMatch(row.result.error, /xhigh|可选.*max/); else assert.match(row.result.error, /quality.*不合法|不合法.*quality/); }
    }
    return rows.map(({ model, quality, result }) => ({ model, quality, kind: result.kind, error: result.error }));
  });

  await check('Codex和非GPT不携带画质，仍生成一次并说明按默认生成', async () => {
    const rows = await page.evaluate(async () => {
      const h = window.__presetHarness, rows = [];
      for (const model of ['codex', 'flux-offline']) {
        h.seed({ model: model === 'codex' ? 'codex' : 'api' });
        if (model !== 'codex') {
          h.useSettings.setState(state => ({ settings: { ...state.settings, models: { ...state.settings.models, providers: state.settings.models.providers.map(p => p.id === 'api' ? { ...p, models: { image: { protocol: 'openai', models: [model] } } } : p) } } }));
          h.useAgent.setState({ imageModelId: 'api::' + model });
        }
        const result = await h.execute({ preset: 'ai-story4', quality: 'low' }, true);
        rows.push({ model, result, state: h.snapshot() });
      }
      return rows;
    });
    for (const row of rows) {
      assert.equal(row.result.kind, 'done', JSON.stringify(row.result)); assert.match(row.result.text, /该模型不支持画质档位，已按默认生成/);
      assert.equal(row.state.generationCalls, 1); assert.equal(row.state.inputs[0].quality, undefined);
      assert.equal(row.state.nodes.find(node => node.type === 'imageGen').data.quality, undefined);
    }
    return rows.map(({ model, result, state }) => ({ model, kind: result.kind, text: result.text, calls: state.generationCalls }));
  });

  await check('Codex也在建点前拒绝六档之外的非法画质值', async () => {
    const facts = await page.evaluate(async () => {
      const h = window.__presetHarness; h.seed({ model: 'codex' });
      return { result: await h.execute({ preset: 'ai-story4', quality: 'ultra' }, true), state: h.snapshot() };
    });
    assert.equal(facts.result.kind, 'error'); assert.equal(facts.result.phase, 'validate');
    assert.match(facts.result.error, /画质.*quality.*不合法/); assert.match(facts.result.error, /auto.*max.*xhigh.*high.*medium.*low/);
    assert.equal(facts.state.nodes.length, 0); assert.equal(facts.state.generationCalls, 0);
    return facts.result;
  });

  await check('本地预设拒绝画质，未知参数逐项报字段名且整单不执行', async () => {
    const rows = await page.evaluate(async () => {
      const h = window.__presetHarness, rows = [];
      for (const args of [{ preset: 'upscale', quality: 'low' }, { preset: 'vectorize', quality: 'low' }, { preset: 'ai-sticker9', quality: 'low', xxx: 1, unexpected: true }]) {
        h.seed(); rows.push({ args, result: await h.execute(args, true), state: h.snapshot() });
      }
      return rows;
    });
    for (const row of rows) {
      assert.equal(row.result.kind, 'error'); assert.equal(row.result.phase, 'validate');
      assert.equal(row.state.nodes.length, 0); assert.equal(row.state.generationCalls, 0);
      if (row.args.preset === 'ai-sticker9') assert.match(row.result.error, /不支持的参数：xxx、unexpected/);
      else assert.match(row.result.error, /本地放大和矢量.*不支持.*quality|本地放大和矢量.*画质/);
    }
    return rows.map(({ args, result }) => ({ args, result }));
  });

  await check('普通宫格沿原模板建点并只生成一张整图，切片像素检查通过', async () => {
    const facts = await page.evaluate(async () => {
      const h = window.__presetHarness; h.seed();
      const result = await h.execute({ preset: 'ai-story4', style: '雪地小屋' }, true), state = h.snapshot();
      return { result, state };
    });
    assert.equal(facts.result.kind, 'done', JSON.stringify(facts.result)); assert.equal(facts.result.data.checks.passed, true);
    assert.equal(facts.state.generationCalls, 1); assert.equal(facts.result.data.results.length, 4);
    const node = facts.state.nodes.find(row => row.type === 'imageGen'); assert.equal(node.data.gridPresetId, 'story4'); assert.match(node.data.prompt, /雪地小屋/);
    assert.equal(facts.state.nodes.filter(row => row.type === 'group').length, 1); assert.equal(facts.state.nodes.filter(row => row.parentId).length, 4);
    return { count: facts.result.data.results.length, calls: facts.state.generationCalls, checks: facts.result.data.checks };
  });

  await check('放大和矢量使用本地节点；执行边界阻断时不调用图片模型', async () => {
    const facts = await page.evaluate(async () => {
      const h = window.__presetHarness, rows = [];
      for (const preset of ['upscale', 'vectorize']) {
        h.seed(); const args = { preset, ...(preset === 'upscale' ? { target: '8k' } : {}) };
        h.validateAssistantPreset(args);
        const def = h.getCapability('canvas.run_preset'), policy = def.confirm('assistant', args, h.context), estimate = def.estimate(args, h.context);
        const result = await h.execute(args), state = h.snapshot();
        rows.push({ preset, policy, estimate, result, state });
      }
      return rows;
    });
    for (const row of facts) {
      assert.equal(row.policy.type, 'immediate'); assert.equal(row.estimate, null);
      assert.equal(row.result.kind, 'error'); assert.equal(row.state.generationCalls, 0); assert.equal(row.state.submitted, 0);
      const node = row.state.nodes.find(node => node.type === (row.preset === 'upscale' ? 'enhanceLocal' : 'vectorize'));
      assert.ok(node); assert.equal(row.state.edges.some(edge => edge.target === node.id), true);
      if (row.preset === 'upscale') { assert.equal(node.data.engine, 'local'); assert.equal(node.data.target, '8k'); assert.equal(node.data.modelId, undefined); }
    }
    return facts.map(({ preset, result, state }) => ({ preset, result, imageCalls: state.generationCalls, processingNode: state.nodes.find(node => node.type === (preset === 'upscale' ? 'enhanceLocal' : 'vectorize'))?.type }));
  });

  await check('不支持透明的模型走单次键色整图，本机去底保留16个表情', async () => {
    const facts = await page.evaluate(async () => {
      const h = window.__presetHarness; h.seed({ model: 'key', green: true });
      const result = await h.execute({ preset: 'ai-sticker16' }, true), state = h.snapshot();
      return { result, state };
    });
    assert.equal(facts.result.kind, 'done', JSON.stringify(facts.result)); assert.equal(facts.result.data.checks.passed, true);
    assert.equal(facts.state.generationCalls, 1); assert.equal(facts.result.data.results.length, 16);
    const node = facts.state.nodes.find(row => row.type === 'imageGen'); assert.equal(node.data.stickerBackground, 'key'); assert.equal(node.data.stickerKeyColor, '#FF00FF');
    assert.equal(node.data.background, undefined); assert.equal(facts.state.nodes.filter(row => row.parentId).length, 16);
    assert.ok(facts.state.nodes.filter(row => row.parentId).every(row => row.data.stickerSplit.transparentRatio > 0));
    return { count: facts.result.data.results.length, calls: facts.state.generationCalls, keyColor: node.data.stickerKeyColor, checks: facts.result.data.checks };
  });

  await check('API 预算在执行前拦截，Codex 会员沿原订阅规则免确认和API预算', async () => {
    const facts = await page.evaluate(async () => {
      const h = window.__presetHarness; h.seed({ budget: { perRunCap: .01 } });
      const api = await h.execute({ preset: 'ai-sticker9' }), apiCalls = h.generationCalls;
      h.seed({ model: 'codex', budget: { dailyCap: .01, perRunCap: .01, confirmOverCost: .001 } });
      const now = new Date(), today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      h.useUsage.setState({ rows: { [today + '|other|api']: { calls: 1, fails: 0, images: 1, videoSec: 0, audioSec: 0, inTok: 0, outTok: 0, estCost: 50, durs: [] } } });
      const args = { preset: 'ai-sticker9' }, def = h.getCapability('canvas.run_preset');
      const estimate = def.estimate(args, h.context), policy = def.confirm('assistant', args, h.context);
      const subscription = await h.execute(args), state = h.snapshot();
      return { api, apiCalls, estimate, policy, subscription, state };
    });
    assert.equal(facts.api.kind, 'blocked'); assert.equal(facts.apiCalls, 0);
    assert.equal(facts.estimate.cost, 0); assert.equal(facts.estimate.billing, 'subscription'); assert.equal(facts.policy.type, 'immediate');
    assert.equal(facts.subscription.kind, 'done', JSON.stringify(facts.subscription)); assert.equal(facts.state.generationCalls, 1);
    assert.equal(facts.state.nodes.find(node => node.type === 'imageGen').data.modelId, 'codex-membership::codex-image');
    return { api: facts.api, estimate: facts.estimate, policy: facts.policy, subscriptionKind: facts.subscription.kind, subscriptionCalls: facts.state.generationCalls };
  });

  await check('只认本轮单张附件，历史成图、多个附件和伪造本轮来源均不提交', async () => {
    const facts = await page.evaluate(async () => {
      const h = window.__presetHarness, rows = [];
      h.seed({ images: 0 });
      const state = h.useAgent.getState(); h.useAgent.setState({ messages: [{ id: 'historical', role: 'assistant', text: '上次成图', time: 1, results: [{ kind: 'image', src: 'data:image/png;base64,not-current' }] }, ...state.messages] });
      rows.push({ name: 'history', result: await h.execute({ preset: 'ai-sticker9' }, true), calls: h.generationCalls });
      h.seed({ images: 2 }); rows.push({ name: 'multiple', result: await h.execute({ preset: 'ai-sticker9' }, true), calls: h.generationCalls });
      h.seed(); h.context.assistantTurn.images = ['data:image/png;base64,forged']; rows.push({ name: 'forged', result: await h.execute({ preset: 'ai-sticker9' }, true), calls: h.generationCalls });
      return rows;
    });
    for (const row of facts) { assert.ok(['error', 'blocked', 'thrown'].includes(row.result.kind), JSON.stringify(row)); assert.equal(row.calls, 0); }
    return facts;
  });

  await check('取消、删节点、换画布或改原图后，迟到响应不再拆分或交付', async () => {
    const rows = [];
    for (const mutation of ['cancel', 'delete', 'board', 'source', 'size', 'quality']) {
      await page.evaluate(() => { const h = window.__presetHarness; h.seed(); h.mode = 'delay'; h.pending = h.execute({ preset: 'ai-sticker9' }, true); });
      await page.waitForFunction(() => window.__presetHarness.phase === 'submitted' && typeof window.__presetHarness.release === 'function');
      const facts = await page.evaluate(async mutation => {
        const h = window.__presetHarness, original = h.useBoard.getState(), generated = original.nodes.find(node => node.type === 'imageGen');
        if (mutation === 'size') h.useBoard.getState().updateData(generated.id, { width: 4096, height: 4096 });
        if (mutation === 'quality') h.useBoard.getState().updateData(generated.id, { quality: 'low' });
        if (mutation === 'cancel') h.controller.abort(new DOMException('测试取消', 'AbortError'));
        if (mutation === 'delete') h.useBoard.setState({ nodes: original.nodes.filter(node => node.id !== generated.id) });
        if (mutation === 'source') { const source = original.nodes.find(node => node.type === 'image' && !node.parentId); h.useBoard.getState().updateData(source.id, { src: source.data.src + '#changed' }); }
        if (mutation === 'board') { const id = original.activeId + '-other', nodes = [], edges = [], meta = { id, name: '另一画布', createdAt: Date.now(), updatedAt: Date.now() }; h.useBoard.setState({ activeId: id, nodes, edges, boards: { ...original.boards, [original.activeId]: { ...original.boards[original.activeId], nodes: original.nodes, edges: original.edges }, [id]: { nodes, edges, meta } } }); }
        h.release(); const result = await h.pending, state = h.snapshot(), all = Object.values(h.useBoard.getState().boards).flatMap(board => board.nodes ?? []);
        return { mutation, result, state, anySavedGroup: all.some(node => node.type === 'group' && node.data.stickerPack) };
      }, mutation);
      assert.ok(['error', 'blocked', 'thrown'].includes(facts.result.kind), JSON.stringify(facts.result));
      assert.equal(facts.state.generationCalls, 1); assert.equal(facts.state.nodes.some(node => node.type === 'group'), false); assert.equal(facts.anySavedGroup, false);
      if (mutation === 'board') assert.equal(facts.state.nodes.length, 0, '另一画布不应收到任何结果节点');
      rows.push({ mutation, kind: facts.result.kind, error: facts.result.error, imageCalls: facts.state.generationCalls, activeNodeCount: facts.state.nodes.length });
    }
    return rows;
  });

  await check('检查失败保留整图但不把失败结果报成完成，也不重投模型', async () => {
    const facts = await page.evaluate(async () => {
      const h = window.__presetHarness; h.seed();
      const run = h.runNode; h.runNode = async function (id, options) {
        const result = await run.call(this, id, options), node = h.useBoard.getState().nodes.find(row => row.id === id);
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = 384;
        const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 384, 384);
        h.useBoard.getState().updateData(node.id, { results: [canvas.toDataURL('image/png')] }, { result: true });
        return { ...result, outputs: [canvas.toDataURL('image/png')] };
      };
      try { return { result: await h.execute({ preset: 'ai-sticker9', background: 'transparent' }, true), state: h.snapshot() }; }
      finally { h.runNode = run; }
    });
    assert.ok(['error', 'blocked', 'thrown'].includes(facts.result.kind), JSON.stringify(facts.result)); assert.equal(facts.state.generationCalls, 1);
    assert.ok(facts.state.nodes.some(node => node.type === 'imageGen' && node.data.results?.length === 1), '失败时保留生成整图供查看');
    return { result: facts.result, calls: facts.state.generationCalls };
  });

  await check('确认金额和完成文案在原助手组件中可读：三主题及窄窗口', async () => {
    const ts = require('typescript'), source = await readFile(join(root, 'src/modules/agent/AgentPanel.tsx'), 'utf8');
    const ast = ts.createSourceFile('AgentPanel.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const components = ast.statements.filter(node => ts.isFunctionDeclaration(node) && ['MsgBubble', 'AgentAssistantMsg'].includes(node.name?.text));
    assert.equal(components.length, 2, '只提取生产消息和确认组件；不另写UI');
    const code = ts.transpileModule(components.map(node => node.getText(ast)).join('\n') + '\nreturn AgentAssistantMsg;', { compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React } }).outputText;
    const facts = await page.evaluate(async code => {
      const h = window.__presetHarness; h.seed();
      h.useSettings.setState(state => ({ settings: { ...state.settings, models: { ...state.settings.models, providers: [{ ...state.settings.models.providers[0], name: 'OPENAI' }, { ...state.settings.models.providers[0], id: 'relay', name: 'grsai' }] } } }));
      const args = { preset: 'ai-sticker9', modelId: 'gpt-image-2.6-flare', captions: ['收到'], captionStyle: 'cartoon' };
      const pending = await h.execute(args), completed = await h.execute(args, true);
      h.need(pending.kind === 'confirm' && completed.kind === 'done', '使用真实能力返回的确认和完成文案');
      const React = await import('/__assistant-preset-ui.ts'), { createRoot } = React;
      const { IcChat, IcCheck } = await import('/src/ui/icons.tsx');
      await import('/src/styles/theme.css'); await import('/src/styles/base.css'); await import('/src/modules/agent/agent.css');
      const Component = new Function('React', 'useState', 'IcChat', 'IcCheck', code)(React, React.useState, IcChat, IcCheck);
      const host = document.createElement('div'); host.id = 'q2-message-proof';
      host.style.cssText = 'box-sizing:border-box;width:100%;padding:16px;background:var(--panel);color:var(--text);'; document.body.replaceChildren(host);
      createRoot(host).render(React.createElement(React.Fragment, null,
        React.createElement(Component, { m: { id: 'confirm-proof', question: { text: pending.prompt, options: ['确认生成', '取消'] } }, active: false }),
        React.createElement(Component, { m: { id: 'reply-proof', text: completed.text }, active: false })));
      return { prompt: pending.prompt, text: completed.text };
    }, code);
    await page.locator('.ag-q-text').waitFor(); assert.equal(await page.locator('.ag-bubble').innerText(), facts.text);
    const captures = [];
    for (const theme of ['light', 'dark', 'black']) for (const width of [520, 320]) {
      await page.setViewportSize({ width, height: 680 });
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      await page.evaluate(() => document.fonts.ready);
      const bounds = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, viewport: window.innerWidth }));
      assert.ok(bounds.content <= bounds.viewport, JSON.stringify({ theme, width, ...bounds }));
      const file = `q2-messages-${theme}-${width}.png`; await page.screenshot({ path: join(evidence, file), fullPage: true });
      captures.push({ theme, width, file, ...bounds });
    }
    return { ...facts, captures, scope: '生产消息/确认组件与真实工具返回文案；仅消息区，不代表整软件桌面验收' };
  });

  await check('无外部请求、真实模型调用和未处理页面异常', async () => {
    assert.deepEqual(pageErrors, []); assert.deepEqual(external, []);
    assert.deepEqual(await page.evaluate(() => window.__presetUnexpected ?? []), []);
  });
} catch (error) {
  cases.push({ name: '浏览器宿主启动与加载', passed: false, error: String(error.stack ?? error) }); console.error(error);
} finally {
  await browser?.close(); await server.close();
  await writeFile(join(evidence, 'summary.json'), JSON.stringify({ passed: cases.filter(row => row.passed).length, failed: cases.filter(row => !row.passed).length, cases, pageErrors, externalRequests: external, realModelCalls: 0, scope: 'runner为离线执行边界桩；真实模型路由语义和真实GPU未验证' }, null, 2) + '\n');
}
console.log(JSON.stringify({ passed: cases.filter(row => row.passed).length, total: cases.length }));
if (cases.some(row => !row.passed)) process.exitCode = 1;
