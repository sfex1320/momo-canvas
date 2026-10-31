import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';

// ComfyUI 字段映射 / 输入映射 / 倍率换算的聚焦回归：
// 执行真实服务 runComfyTemplate 与 runner/boardStore 源码函数；外部协议与依赖全部隔离，不联网、不运行模型、不读写用户配置。
const require = createRequire(import.meta.url);
const { build, transform } = createRequire(require.resolve('vite/package.json'))('esbuild');
const ts = require('typescript');

const saved = new Map(['fetch', 'WebSocket', 'FileReader', '__inputMapHarness', '__inputMapRunner'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1cAAAAASUVORK5CYII=', 'base64');
const imgA = `data:image/png;base64,${bytes.toString('base64')}`;
const imgB = `data:image/png;base64,${Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64').toString('base64')}`;
const imgStale = `data:image/png;base64,${Buffer.from('c3RhbGU6b2xkLXVwc3RyZWFtLWltYWdl', 'utf8').toString('base64')}`;

const schema = {
  MockPromptBox: { input: { required: {
    system_prompt: ['STRING', { multiline: true }],
    value: ['STRING', { multiline: true }],
    prompt: ['STRING', { multiline: true }],
    negative_prompt: ['STRING', { multiline: true }],
  } } },
  MockRenderer: { input: { required: { prompt: ['STRING', {}] } } },
  MockImageMix: { input: { required: { image_a: ['IMAGE', {}] }, optional: { image_b: ['IMAGE', {}] } } },
  LoadImage: { input: { required: { image: ['STRING', {}] } } },
  SaveImage: { input: { required: { images: ['IMAGE', {}], filename_prefix: ['STRING', {}] } }, output_node: true },
};
const fixtures = new Map();
let sequence = 0;
function fixture() {
  const host = `http://offline-input-map-${++sequence}.invalid`;
  const state = { host, promptId: `input-map-${sequence}`, requests: [], submissions: [] };
  fixtures.set(host, state);
  return state;
}

globalThis.fetch = async () => { throw Error('输入映射回归禁止真实联网'); };
globalThis.WebSocket = class { constructor(url) { assert.ok(fixtures.has(new URL(url.replace(/^ws/, 'http')).origin)); } close() {} };
globalThis.FileReader = class {
  readAsDataURL(blob) {
    void blob.arrayBuffer().then((b) => { this.result = `data:${blob.type};base64,${Buffer.from(b).toString('base64')}`; this.onload?.(); }, (e) => { this.error = e; this.onerror?.(e); });
  }
};
globalThis.__inputMapHarness = { async fetch(input, init = {}) {
  init.signal?.throwIfAborted();
  const url = new URL(String(input));
  const state = fixtures.get(url.origin);
  assert.ok(state, `请求必须来自离线测试地址：${url.origin}`);
  state.requests.push(url.pathname);
  if (url.pathname === '/object_info') return Response.json(schema);
  if (url.pathname === '/prompt') { state.submissions.push(JSON.parse(init.body).prompt); return Response.json({ prompt_id: state.promptId }); }
  if (url.pathname === '/upload/image') return Response.json({ name: `上传_${state.requests.filter((p) => p === '/upload/image').length}.png`, subfolder: '', type: 'input' });
  if (url.pathname === `/history/${state.promptId}`) {
    const wf = state.submissions.at(-1);
    const outputs = Object.fromEntries(Object.entries(wf).filter(([, n]) => n.class_type === 'SaveImage').map(([id]) => [id, { images: [{ filename: `结果_${id}.png`, type: 'output' }] }]));
    return Response.json({ [state.promptId]: { status: { status_str: 'success' }, outputs } });
  }
  if (url.pathname === '/view') return new Response(bytes, { headers: { 'content-type': 'image/png' } });
  throw Error(`不允许的协议请求 ${url.pathname}`);
} };

const dependencyPlugin = { name: '隔离外部通道', setup(b) {
  b.onResolve({ filter: /services\/http$|^\.\/http$/ }, () => ({ path: 'http', namespace: 'input-map-stub' }));
  b.onResolve({ filter: /modules\/comfy\/wfGraph$/ }, () => ({ path: 'graph', namespace: 'input-map-stub' }));
  b.onLoad({ filter: /.*/, namespace: 'input-map-stub' }, ({ path }) => ({ loader: 'js', contents: {
    http: `export const trimBase=u=>u.replace(/\\/+$/,'');export const xfetch=(...args)=>globalThis.__inputMapHarness.fetch(...args);export const readErrorBody=async r=>(await r.text()).slice(0,400);`,
    graph: `export const zhNode=n=>n._meta?.title??n.class_type;export const zhInput=i=>i;`,
  }[path] }));
} };
async function bundle(entry) {
  const built = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent', plugins: [dependencyPlugin] });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require);
  return module.exports;
}
/** 从源码提取单个函数声明（与 test-comfy-branches 同款 TS 变换；只执行命中分支，未命中分支的自由变量不触值） */
async function extractFn(file, name, globals) {
  const source = await readFile(file, 'utf8');
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const decl = ast.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === name);
  assert.ok(decl, `${file} 应存在函数 ${name}`);
  const text = decl.getText(ast).replace(/^export\s+/, '');
  const names = Object.keys(globals);
  globalThis.__inputMapRunner = globals;
  const compiled = await transform(`const {${names.join(',')}}=globalThis.__inputMapRunner;\n${text}\nmodule.exports=${name};`, { loader: 'ts', format: 'cjs' });
  const module = { exports: {} };
  new Function('module', 'exports', compiled.code)(module, module.exports);
  return module.exports;
}

const { runComfyTemplate } = await bundle('src/core/services/comfy.ts');
const { analyzeTextInputs, resolveImageAssignments, COMFY_SLOT_NONE } = await bundle('src/core/comfyInputMap.ts');
const { calculateScale, scaleValueForParam } = await bundle('src/core/pixelCalculator.ts');

const p = (nodeId, input, value, kind = 'text') => ({ key: `${nodeId}.${input}`, nodeId, input, value, kind, label: input });
function textTemplate() {
  return {
    id: 'input-map-text', name: '文本字段映射回归', createdAt: 1, outputNodeId: '4',
    workflow: {
      '1': { class_type: 'MockPromptBox', inputs: { system_prompt: '系统模板', value: '正文模板', prompt: '', negative_prompt: '反向模板' }, _meta: { title: '文字参数' } },
      '2': { class_type: 'MockRenderer', inputs: { prompt: ['1', 0] } },
      '4': { class_type: 'SaveImage', inputs: { images: ['2', 0], filename_prefix: 'T' } },
    },
    params: [p('1', 'system_prompt', '系统模板'), p('1', 'value', '正文模板'), p('1', 'prompt', ''), p('1', 'negative_prompt', '反向模板')],
  };
}
function imageTemplate() {
  return {
    id: 'input-map-image', name: '图片输入映射回归', createdAt: 1, outputNodeId: '9',
    workflow: {
      '5': { class_type: 'LoadImage', inputs: { image: '占位A.png' }, _meta: { title: '主图入口' } },
      '6': { class_type: 'LoadImage', inputs: { image: '占位B.png' }, _meta: { title: '参考入口' } },
      '7': { class_type: 'MockImageMix', inputs: { image_a: ['5', 0], image_b: ['6', 0] } },
      '9': { class_type: 'SaveImage', inputs: { images: ['7', 0], filename_prefix: 'I' } },
    },
    params: [p('5', 'image', '', 'image')],
  };
}
const uploads = (state) => state.requests.filter((x) => x === '/upload/image').length;
const passed = [], failed = [];
async function test(name, run) { try { await run(); passed.push(name); } catch (error) { failed.push({ name, error }); console.error(`失败：${name}\n${error.stack}`); } }

try {
  /* ---------- 服务级：真实 runComfyTemplate（离线协议替身） ---------- */
  await test('指定 system_prompt/value/negative_prompt 映射覆盖本轮提交，留空正向仍自动合并，模板只读', async () => {
    const tpl = textTemplate(), snapshot = structuredClone(tpl), state = fixture();
    const parts = [
      { nodeId: 'up-qwen', from: 'Qwen 文字结果', text: 'Qwen 实时输出' },
      { nodeId: 'up-other', from: '第二段', text: '风格说明' },
    ];
    await runComfyTemplate(state.host, tpl, { '1.system_prompt': '系统手填', '1.value': '正文手填' }, {
      upstreamTexts: parts.map((x) => x.text), upstreamTextParts: parts,
      textInputMap: {
        '1.system_prompt': { from: 'node', nodeId: 'up-other' },
        '1.value': { from: 'node', nodeId: 'up-qwen' },
        '1.negative_prompt': { from: 'merge' },
      },
    });
    const submitted = state.submissions[0]['1'].inputs;
    assert.equal(submitted.system_prompt, '风格说明');
    assert.equal(submitted.value, 'Qwen 实时输出');
    assert.equal(submitted.negative_prompt, 'Qwen 实时输出\n风格说明');
    assert.equal(submitted.prompt, 'Qwen 实时输出\n风格说明', '首个留空正向字段自动合并上游全部文本');
    assert.deepEqual(tpl, snapshot, '运行只改提交副本，源模板不变');
  });

  await test('来源断线先拦截零提交；断线后清除文本映射恢复手填值', async () => {
    const tpl = textTemplate();
    const broken = fixture();
    await assert.rejects(runComfyTemplate(broken.host, tpl, {}, {
      upstreamTexts: [], upstreamTextParts: [], textInputMap: { '1.value': { from: 'node', nodeId: 'up-qwen' } },
    }), /没有文本输出/);
    assert.equal(broken.submissions.length, 0, '来源失效不得提交旧文本');
    const cleared = fixture();
    await runComfyTemplate(cleared.host, tpl, { '1.value': '我的手填正文' }, {});
    assert.equal(cleared.submissions[0]['1'].inputs.value, '我的手填正文', '清除映射后本地手填值恢复生效');
    assert.equal(cleared.submissions[0]['1'].inputs.prompt, '', '无上游时不再自动填充');
  });

  await test('失效图片映射 + 本地手填值：不拦截、提交本地值、不上传断线图', async () => {
    const tpl = imageTemplate(), state = fixture();
    await runComfyTemplate(state.host, tpl, { '5.image': '手填图.png' }, {
      upstreamImages: [], imageSlotMap: { '5.image': imgStale },
    });
    assert.equal(state.submissions.length, 1, '本地值优先时失效映射是惰性数据，不得拦截');
    assert.equal(state.submissions[0]['5'].inputs.image, '手填图.png', '提交本地手填值');
    assert.equal(uploads(state), 0, '断线旧图不得悄悄上传');
    assert.ok(!state.submissions[0]['6'], '无图的另一入口按既有规则旁路');
  });

  await test('失效图片映射无本地值：提交前报错且零提交', async () => {
    const tpl = imageTemplate(), state = fixture();
    await assert.rejects(runComfyTemplate(state.host, tpl, {}, {
      upstreamImages: [], imageSlotMap: { '5.image': imgStale },
    }), /已不在当前上游/);
    assert.equal(state.submissions.length, 0);
  });

  await test('本地值入口的有效映射不扣队列：绑定图自动让给另一空入口，手填值仍严格优先', async () => {
    const tpl = imageTemplate(), state = fixture();
    await runComfyTemplate(state.host, tpl, { '5.image': '本地图.png' }, {
      upstreamImages: [imgA], imageSlotMap: { '5.image': imgA },
    });
    assert.equal(state.submissions[0]['5'].inputs.image, '本地图.png', '手填值（非 data: 文件名）严格优先于有效映射');
    assert.equal(state.submissions[0]['6'].inputs.image, '上传_1.png', '绑定图留在队列，自动分配给未占用的 LoadImage 入口');
    assert.equal(uploads(state), 1, '只上传这一张上游图');
  });

  await test('无本地值入口的有效映射仍精确占用图片（旧行为零回归）', async () => {
    const tpl = imageTemplate(), state = fixture();
    await runComfyTemplate(state.host, tpl, {}, {
      upstreamImages: [imgA, imgB], imageSlotMap: { '5.image': imgB },
    });
    assert.equal(state.submissions[0]['5'].inputs.image, '上传_1.png', '映射图按映射上传（参数循环先于 LoadImage 队列）');
    assert.equal(state.submissions[0]['6'].inputs.image, '上传_2.png', '剩余队列首图进另一入口');
    assert.equal(uploads(state), 2);
  });

  /* ---------- 纯函数：UI 与提交器同源解析 ---------- */
  await test('analyzeTextInputs：非空本地值不误报覆盖，不接入不占自动名额，来源失效报错', () => {
    const params = [p('1', 'system_prompt', '系统模板'), p('1', 'value', '正文模板'), p('1', 'prompt', ''), p('1', 'negative_prompt', '反向模板')];
    const parts = [{ nodeId: 'up', from: '上游', text: '动态输出' }];
    const positive = new Set(['1.prompt']);
    let r = analyzeTextInputs(params, positive, { '1.value': '手填正文' }, parts, undefined);
    assert.equal(r.states['1.value'], undefined, '本地有值字段不得误报覆盖');
    assert.equal(r.states['1.prompt']?.how, 'auto');
    r = analyzeTextInputs(params, positive, {}, parts, { '1.prompt': { from: 'none' } });
    assert.equal(r.states['1.prompt'], undefined, '不接入字段不回退自动');
    assert.equal(r.autoKey, undefined, '唯一正向字段不接入后不再自动填充');
    r = analyzeTextInputs(params, positive, {}, [], { '1.value': { from: 'node', nodeId: 'up' } });
    assert.equal(r.states['1.value']?.how, 'error', '来源断开必须报错');
    assert.match(r.errors[0], /没有文本输出/);
  });

  await test('resolveImageAssignments 与提交器一致：本地值入口不分配不扣队列，失效映射仍提示可清', () => {
    const entries = [{ key: '5.image' }, { key: '6.image' }];
    let r = resolveImageAssignments(entries, [imgA], { '5.image': imgA }, { '5.image': '本地图.png' });
    assert.equal(r.assignments['5.image'], undefined, '本地值入口本轮不参与预演分配');
    assert.equal(r.assignments['6.image'], imgA, '绑定图未被扣掉，自动让给下一空入口');
    assert.deepEqual(r.stale, []);
    r = resolveImageAssignments(entries, [], { '5.image': imgStale }, { '5.image': '本地图.png' });
    assert.deepEqual(r.stale.map((s) => s.key), ['5.image'], '失效映射 + 本地值仍提示（不拦截，可在面板清除）');
    assert.equal(r.assignments['5.image'], undefined);
    r = resolveImageAssignments(entries, [], { '5.image': imgStale }, {});
    assert.deepEqual(r.stale.map((s) => s.key), ['5.image'], '无本地值时失效映射同样标记（提交器会拦截）');
    r = resolveImageAssignments(entries, [imgA], { '5.image': COMFY_SLOT_NONE }, {});
    assert.equal(r.assignments['5.image'], undefined, 'NONE 哨兵不给图');
    assert.equal(r.assignments['6.image'], imgA);
  });

  await test('calculateScale：精确小数、比例不一致如实标注、循环小数标近似且回填不截断', () => {
    let s = calculateScale(1024, 768, 1536, 1152, 'width');
    assert.equal(s?.ratioText, '1.5');
    assert.equal(s?.aspectMismatch, false);
    s = calculateScale(1024, 768, 2048, 1000, 'width');
    assert.equal(s?.ratio, 2);
    assert.equal(s?.height, 1536);
    assert.equal(s?.aspectMismatch, true, '两维比例不同不得虚报同时命中');
    assert.equal(s?.otherLabel, '高');
    s = calculateScale(3, 3, 1, 1, 'width');
    assert.equal(s?.approx, true, '循环小数必须标近似');
    assert.equal(scaleValueForParam(s.ratio), 1 / 3, '回填保留完整精度');
    assert.equal(calculateScale(1024, 768, -1, 100, 'width'), null);
  });

  /* ---------- runner / boardStore 真实源码函数：纯文本端口与下游收集 ---------- */
  await test('outPortType：纯文本 Comfy 节点出端口标 text，混合媒体保持兼容', async () => {
    const outPortType = await extractFn('src/core/stores/boardStore.ts', 'outPortType', {});
    assert.equal(outPortType('comfy', { results: [], videoResults: [], textOut: ' Qwen 文本 ' }), 'text', '纯文字输出端口应为文本');
    assert.equal(outPortType('comfy', { results: ['图'], textOut: '文' }), 'image', '图文混合维持图片口');
    assert.equal(outPortType('comfy', { results: [], videoResults: ['视'], textOut: '文' }), 'video', '只出视频维持视频口');
    assert.equal(outPortType('comfy', { results: [] }), 'image', '无产出保持缺省图片口');
  });

  await test('nodeOutput：Comfy textOut 沿连线进入下游 texts（Qwen 文本 → z-image 链路）', async () => {
    const nodeOutput = await extractFn('src/core/runner.ts', 'nodeOutput', {
      SEPARATORS: undefined, collectUpstream: undefined, sceneOutputFresh: undefined, sceneOutputImages: undefined,
      buildRelightPrompt: undefined, buildAnglePrompt: undefined, charOutMode: undefined, ecomContinuityPrompt: undefined,
    });
    const pureText = nodeOutput({ id: 'n1', type: 'comfy', data: { results: [], picked: 0, textOut: '  Qwen 段落  ' } }, new Set());
    assert.deepEqual(pureText.texts, ['Qwen 段落'], '纯文本输出进入下游文本收集');
    assert.deepEqual(pureText.images, []);
    const mixed = nodeOutput({ id: 'n2', type: 'comfy', data: { results: ['图A', '图B'], picked: 1, videoResults: ['视A'], textOut: '附带文本' } }, new Set());
    assert.deepEqual(mixed.texts, ['附带文本'], '混合媒体文本同样下传');
    assert.deepEqual(mixed.images, ['图B'], '图片仍取 picked');
    assert.deepEqual(mixed.videos, ['视A']);
  });

  await test('hasFreshOutput：comfy 认可图片/视频/文本任一输出，status 与 inputSig 规则不变，imageGen 语义不动', async () => {
    const hasFreshOutput = await extractFn('src/core/runner.ts', 'hasFreshOutput', {
      sigOf: () => 'sig-current', sceneOutputFresh: undefined, charOutMode: undefined,
    });
    const comfy = (data) => ({ id: 'c1', type: 'comfy', data });
    assert.equal(hasFreshOutput(comfy({ status: 'done', results: [], textOut: 'Qwen 文本' })), true, '纯文本输出视为新鲜，不重复执行上游');
    assert.equal(hasFreshOutput(comfy({ status: 'done', results: [], videoResults: ['视A'] })), true, '纯视频输出视为新鲜');
    assert.equal(hasFreshOutput(comfy({ status: 'done', results: ['图A'] })), true, '图片输出维持新鲜');
    assert.equal(hasFreshOutput(comfy({ status: 'done', results: [] })), false, '无任何输出不算新鲜');
    assert.equal(hasFreshOutput(comfy({ status: 'done', results: [], textOut: '   ' })), false, '空白文本不算输出');
    assert.equal(hasFreshOutput(comfy({ status: 'running', results: [], textOut: '文' })), false, 'status 非 done 不算');
    assert.equal(hasFreshOutput(comfy({ status: 'done', results: [], textOut: '文', inputSig: 'sig-old' })), false, 'inputSig 脏标记仍强制重算');
    assert.equal(hasFreshOutput(comfy({ status: 'done', results: [], textOut: '文', inputSig: 'sig-current' })), true, '签名一致保持新鲜');
    assert.equal(hasFreshOutput({ id: 'g1', type: 'imageGen', data: { status: 'done', results: [], textOut: '不应算数' } }), false, 'imageGen 维持只认 results');
  });

  console.log(`通过：${passed.length} 组字段映射 / 输入映射 / 倍率聚焦回归；失败：${failed.length}。外部协议为离线替身，没有真实 ComfyUI/模型请求。`);
  for (const name of passed) console.log(`  ✓ ${name}`);
  if (failed.length) process.exitCode = 1;
} finally {
  for (const [key, descriptor] of saved) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; }
}
