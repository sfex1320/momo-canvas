import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(new URL('../package.json', import.meta.url));
const { build } = createRequire(require.resolve('vite'))('esbuild');
const memory = new Map();
const local = { models: [] };
const asr = { loaded: true, status: { models: [] } };
const toasts = [];
const jsx = (type, props) => ({ type, props: props ?? {} });
const react = { useSyncExternalStore: (_subscribe, get) => get(), useDebugValue() {}, useCallback: fn => fn, useEffect() {}, useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}], useRef: initial => ({ current: initial }) };
globalThis.__codexDefaultsQA = { memory, local, asr, react, jsx, toasts };
globalThis.document = { documentElement: { setAttribute() {}, classList: { toggle() {} } } };
async function bundle(contents, ui = false) {
const built = await build({
  stdin: { contents, resolveDir: project },
  bundle: true, platform: 'node', format: 'cjs', write: false,
  plugins: [{ name: '隔离持久化与本机边界', setup(b) {
    b.onResolve({ filter: /(^|\/)(persist|cursorTheme|localGgufStore|localAsrStore|uiStore|logStore)$/ }, a => ({ path: a.path.split('/').at(-1), namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ loader: 'js', contents: ({
      persist: 'export const loadJSON=async(f,v)=>globalThis.__codexDefaultsQA.memory.get(f+v)??null;export const saveJSON=async(f,v,s)=>{globalThis.__codexDefaultsQA.memory.set(f+v,structuredClone(s));};',
      cursorTheme: 'export const normalizeCursorStyle=v=>v??"system";export const applyCursorStyle=()=>{};',
      localGgufStore: 'export const useLocalGguf=Object.assign(s=>s(globalThis.__codexDefaultsQA.local),{getState:()=>({...globalThis.__codexDefaultsQA.local,init:async()=>{}})});',
      localAsrStore: 'export const useLocalAsr=Object.assign(s=>s(globalThis.__codexDefaultsQA.asr),{getState:()=>({...globalThis.__codexDefaultsQA.asr,init:async()=>{}})});',
      uiStore: 'export const toast=(msg)=>globalThis.__codexDefaultsQA.toasts.push(msg);const noop=()=>{};const state={setSideEditorOpen:noop,closeSettings:noop,setAgentOpen:noop};export const useUi=Object.assign(s=>s(state),{getState:()=>state});',
      logStore: 'export const registerSecretSource=()=>{};',
    })[a.path] }));
  } }, ...(ui ? [{ name: '只隔离组件宿主与外部操作', setup(b) {
    b.onResolve({ filter: /^(react|react\/jsx-runtime|react-dom)$/ }, a => ({ path: a.path, namespace: 'host' }));
    b.onResolve({ filter: /(^|\/)(PopSelect|kit|SetUI|CodexConsole|CodexOriginalTasks|agentStore|codexBridge|ModelCatalogTools|GgufImportDialog|shared|modelList)$/ }, a => ({ path: a.path.split('/').at(-1), namespace: 'host' }));
    b.onLoad({ filter: /.*/, namespace: 'host' }, a => ({ loader: 'js', contents: ({
      react: 'module.exports=globalThis.__codexDefaultsQA.react;',
      'react/jsx-runtime': 'exports.jsx=exports.jsxs=globalThis.__codexDefaultsQA.jsx;exports.Fragment="fragment";',
      'react-dom': 'export const createPortal=x=>x;',
      PopSelect: 'export const PopSelect="PopSelect";',
      kit: 'export const Switch="Switch";export const Field="Field";export const Row="Row";',
      SetUI: 'export const SetCard="SetCard";export const SetRow="SetRow";export const SetCollapse="SetCollapse";',
      CodexConsole: 'export const CodexConsole="CodexConsole";',
      CodexOriginalTasks: 'export const CodexOriginalTasks="CodexOriginalTasks";',
      agentStore: 'export const selectCodexCreation=()=>{throw Error("不可调用助手");};',
      codexBridge: 'export const codexStatus=()=>{throw Error("不可检查连接");};export const codexExecutable=()=>"";export const saveCodexExecutable=()=>{throw Error("不可写本机配置");};',
      ModelCatalogTools: 'export const ModelCatalogTools="ModelCatalogTools";',
      GgufImportDialog: 'export const GgufManageDialog="GgufManageDialog";',
      modelList: 'export const fetchModelList=()=>{throw Error("不可发网络请求");};',
      shared: 'export const ROLES=["chat","image","video","audio","asr"];export const ROLE_ICON={};export const ROLE_SHORT={};export const MODEL_PLACEHOLDER={};export const SecHelp="SecHelp";export const fromDraft=x=>x;export const toDraft=x=>x;',
    })[a.path] }));
  } }] : [])],
});
const module = { exports: {} };
new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require);
return module.exports;
}
const { useSettings, describeModelSelection, resolveModelCard } = await bundle("export * from './src/core/stores/settingsStore.ts';");
const base = structuredClone(useSettings.getState().settings);
const provider = (id, models = { chat: ['chat-a', 'chat-b'], image: ['image-a'] }) => ({ id, name: id.toUpperCase(), baseUrl: 'https://example.invalid', apiKey: '', models: Object.fromEntries(Object.entries(models).map(([r, list]) => [r, { protocol: 'openai', models: list }])) });
const reset = (models = {}) => {
  local.models = [];
  asr.loaded = true;
  asr.status = { models: [] };
  useSettings.setState({ settings: { ...structuredClone(base), models: { providers: [provider('one'), provider('two')], defaults: { chat: 'one::chat-b', image: 'one::image-a' }, ...models } } });
};
const state = () => useSettings.getState();
const rows = [];
async function test(name, fn) {
  reset();
  try { await fn(); rows.push(true); console.log('通过：' + name); }
  catch (e) { rows.push(false); console.error('失败：' + name + ' — ' + e.message); }
}
await test('开启记录原默认，重复开启保留，关闭恢复并清记录', () => {
  state().setCodexDefault('chat', true);
  assert.equal(state().settings.models.defaults.chat, 'codex-membership::codex-chat');
  assert.equal(state().settings.models.restoreDefaults.chat, 'one::chat-b');
  state().setCodexDefault('chat', true);
  assert.equal(state().settings.models.restoreDefaults.chat, 'one::chat-b');
  assert.deepEqual(state().setCodexDefault('chat', false), { restored: 'one::chat-b' });
  assert.equal(state().settings.models.defaults.chat, 'one::chat-b');
  assert.equal(state().settings.models.restoreDefaults.chat, undefined);
});
await test('原模型或服务商失效时回退第一个非 Codex 模型', () => {
  for (const restore of ['gone::chat', 'one::deleted', 'codex-membership::codex-chat']) {
    reset({ defaults: { chat: 'codex-membership::codex-chat' }, restoreDefaults: { chat: restore } });
    assert.deepEqual(state().setCodexDefault('chat', false), { restored: 'one::chat-a', fallback: true });
    assert.equal(state().settings.models.defaults.chat, 'one::chat-a');
    assert.equal(state().settings.models.restoreDefaults.chat, undefined);
  }
});
await test('无其他可用模型时清空，未设置默认的开启不伪造恢复记录', () => {
  reset({ providers: [], defaults: { chat: 'codex-membership::codex-chat' } });
  assert.equal(state().setCodexDefault('chat', false).fallback, true);
  assert.equal(state().settings.models.defaults.chat, undefined);
  state().setCodexDefault('image', true);
  assert.equal(state().settings.models.restoreDefaults.image, undefined);
  state().setCodexDefault('image', false);
  assert.equal(state().settings.models.defaults.image, undefined);
});
await test('对话与生图独立，直接选非 Codex 清理本角色记录', () => {
  state().setCodexDefault('chat', true);
  assert.equal(state().settings.models.defaults.image, 'one::image-a');
  state().setCodexDefault('image', true);
  state().setDefault('chat', 'two::chat-b');
  assert.equal(state().settings.models.restoreDefaults.chat, undefined);
  assert.equal(state().settings.models.restoreDefaults.image, 'one::image-a');
  assert.equal(state().settings.models.defaults.image, 'codex-membership::codex-image');
  state().setCodexDefault('image', false);
  assert.equal(state().settings.models.defaults.chat, 'two::chat-b');
});
await test('其他入口选择 Codex 也保留恢复值，服务商更新排序不丢记录', () => {
  state().setDefault('chat', 'codex-membership::codex-chat');
  assert.equal(state().settings.models.restoreDefaults.chat, 'one::chat-b');
  state().upsertProvider(provider('two'));
  state().reorderProviders(0, 1);
  state().removeProvider('two');
  assert.equal(state().settings.models.restoreDefaults.chat, 'one::chat-b');
});
await test('本地非 Codex 模型也可恢复和兜底', () => {
  reset({ providers: [], defaults: { chat: 'local-gguf::本地模型' } });
  local.models = [{ name: '本地模型' }];
  state().setCodexDefault('chat', true);
  assert.deepEqual(state().setCodexDefault('chat', false), { restored: 'local-gguf::本地模型' });
});
await test('旧配置 normalize 不更换合法默认，restore 只保留角色字符串', () => {
  const old = structuredClone(state().settings);
  old.models.defaults.image = 'codex-membership::codex-image';
  state().importSettings(old);
  assert.deepEqual(state().settings.models.defaults, { ...old.models.defaults, video: undefined, audio: undefined, asr: undefined });
  assert.deepEqual(state().settings.models.restoreDefaults, {});
  state().importSettings({ ...old, models: { ...old.models, restoreDefaults: { chat: 'one::chat-b', image: 12, video: false, unknown: 'bad' } } });
  assert.deepEqual(state().settings.models.restoreDefaults, { chat: 'one::chat-b' });
});
await test('恢复记录随持久化及 normalize 保留，加载不会自行切换 Codex', async () => {
  state().setCodexDefault('chat', true);
  await new Promise(resolve => setImmediate(resolve));
  const saved = memory.get('settings.jsonv4');
  state().importSettings(saved);
  assert.equal(state().settings.models.defaults.chat, 'codex-membership::codex-chat');
  assert.equal(state().settings.models.restoreDefaults.chat, 'one::chat-b');
  state().setCodexDefault('chat', false);
  assert.equal(state().settings.models.defaults.chat, 'one::chat-b');
});
await test('描述与运行解析共用节点、默认、首个模型回退及 Codex 选择', () => {
  for (const [role, key, defaults, expected, source, missing] of [
    ['chat', 'two::chat-b', { chat: 'one::chat-a' }, 'two::chat-b', 'node'],
    ['chat', 'two', { chat: 'one::chat-a' }, 'two::chat-a', 'node'],
    ['chat', undefined, { chat: 'one::chat-b' }, 'one::chat-b', 'default'],
    ['chat', 'gone::old', { chat: 'one::chat-b' }, 'one::chat-b', 'default', 'gone::old'],
    ['chat', 'two::old', { chat: 'one::chat-b' }, 'two::chat-a', 'fallback', 'two::old'],
    ['chat', 'two::', { chat: 'one::chat-b' }, 'two::chat-a', 'fallback', 'two::'],
    ['chat', '::invalid', { chat: 'one::chat-b' }, 'one::chat-b', 'default', '::invalid'],
    ['chat', undefined, { chat: 'gone::old' }, 'one::chat-a', 'fallback', 'gone::old'],
    ['chat', undefined, { chat: 'one::old' }, 'one::chat-a', 'fallback', 'one::old'],
    ['chat', undefined, {}, 'one::chat-a', 'fallback'],
    ['chat', undefined, { chat: 'codex-membership::codex-chat' }, 'codex-membership::codex-chat', 'default'],
    ['image', 'codex-membership::codex-image', {}, 'codex-membership::codex-image', 'node'],
  ]) {
    reset({ defaults });
    const before = JSON.stringify(state().settings);
    const selection = describeModelSelection(role, key), card = resolveModelCard(role, key);
    assert.equal(selection.key, expected);
    assert.equal(selection.key, card.id + '::' + card.model);
    assert.equal(selection.providerName, card.name);
    assert.equal(selection.source, source);
    assert.equal(selection.missing, missing);
    if (expected.startsWith('codex-membership::')) {
      assert.equal(selection.codex, true);
      assert.equal(selection.modelLabel, role === 'chat' ? 'Codex 对话' : 'Codex 生图');
    } else assert.equal(selection.modelLabel, card.model);
    assert.equal(JSON.stringify(state().settings), before, '读取不能改默认或节点');
  }
});
await test('无角色可用时描述为 none，运行时保留报错', () => {
  reset({ providers: [], defaults: { video: 'gone::video' } });
  assert.deepEqual(describeModelSelection('video'), { source: 'none', missing: 'gone::video' });
  assert.throws(() => resolveModelCard('video'), /还没有可用的/);
});
await test('本地 ASR 未就绪不显示网络回退，就绪后描述与运行一致', () => {
  reset({ providers: [provider('remote', { asr: ['cloud'] })], defaults: { asr: 'local-asr::whisper' } });
  assert.equal(describeModelSelection('asr').source, 'none');
  assert.throws(() => resolveModelCard('asr'), /不会上传/);
  asr.loaded = false;
  assert.throws(() => resolveModelCard('asr'), /正在加载/);
  asr.loaded = true;
  asr.status.models = [{ id: 'whisper', name: '离线模型', ready: true }];
  assert.equal(describeModelSelection('asr').key, 'local-asr::whisper');
  assert.equal(describeModelSelection('asr').modelLabel, '离线模型');
  assert.equal(resolveModelCard('asr').model, 'whisper');
});
const ui = await bundle("export {ModelPicker} from './src/ui/ModelPicker.tsx';export {CodexBridgeCard} from './src/modules/settings/CodexBridgeCard.tsx';export {ModelsTab} from './src/modules/settings/tabs/ModelsTab.tsx';export {useSettings} from './src/core/stores/settingsStore.ts';", true);
const render = (name, props) => { ui.useSettings.setState({ settings: state().settings }); return ui[name](props); };
const nodes = (tree, match) => {
  const found = [];
  const walk = n => { if (Array.isArray(n)) return n.forEach(walk); if (!n || typeof n !== 'object') return; if (match(n)) found.push(n); walk(n.props?.children); };
  walk(tree); return found;
};
await test('默认项显示实际模型与服务商，Codex 两角色均使用可读名称', () => {
  let picker = render('ModelPicker', { role: 'chat' });
  assert.equal(picker.props.options[0].label, '默认 · chat-b');
  assert.equal(picker.props.options[0].desc, 'ONE');
  state().setDefault('chat', 'codex-membership::codex-chat');
  picker = render('ModelPicker', { role: 'chat' });
  assert.equal(picker.props.options[0].label, '默认 · Codex 对话');
  assert.equal(picker.props.options[0].desc, 'Codex 会员 · 模型由 Codex 决定');
  assert.equal(picker.props.options.find(o => o.value === 'codex-membership::codex-chat').label, 'Codex 对话');
  assert.equal(render('ModelPicker', { role: 'image' }).props.options.find(o => o.value === 'codex-membership::codex-image').label, 'Codex 生图');
});
await test('悬停名称区分跟随默认、指定、失效及未配置', () => {
  let picker = render('ModelPicker', { role: 'chat' });
  assert.equal(picker.props.triggerTitle, '跟随默认 · ONE · chat-b');
  picker = render('ModelPicker', { role: 'chat', value: 'two::chat-a' });
  assert.equal(picker.props.triggerTitle, '已指定 · TWO · chat-a');
  state().update('modelPickerMode', 'provider');
  picker = render('ModelPicker', { role: 'chat', value: 'two::chat-b' });
  assert.equal(picker.props.triggerTitle, '已指定 · TWO · chat-b');
  picker = render('ModelPicker', { role: 'chat', value: 'two::deleted' });
  assert.equal(picker.props.triggerTitle, '已失效 · TWO · deleted；实际使用 TWO · chat-a');
  assert.equal(render('ModelPicker', { role: 'video' }).props.triggerTitle, '跟随默认 · 未配置');
  state().setDefault('chat', 'codex-membership::codex-chat');
  assert.equal(render('ModelPicker', { role: 'chat' }).props.triggerTitle, '跟随默认 · Codex 会员 · 本机桥接 · Codex 对话');
  reset({ providers: [provider('one'), provider('two', { image: ['image-a'] })] });
  picker = render('ModelPicker', { role: 'chat', value: 'two::deleted' });
  assert.equal(picker.props.triggerTitle, '已失效 · TWO · deleted；实际使用 ONE · chat-b');
});
await test('本地 ASR 未就绪和加载中默认项显示实际原因', () => {
  reset({ providers: [provider('remote', { asr: ['cloud'] })], defaults: { asr: 'local-asr::whisper' } });
  for (const loaded of [true, false]) {
    asr.loaded = loaded;
    const option = render('ModelPicker', { role: 'asr' }).props.options[0];
    assert.equal(option.label, '默认 · 本地 ASR（未就绪）');
    assert.equal(option.desc, describeModelSelection('asr').error);
    assert.match(option.desc, loaded ? /不会上传/ : /正在加载/);
  }
});
await test('失效默认显示回退，节点失效仍回显原值且不写节点', () => {
  reset({ defaults: { chat: 'one::gone' } });
  let picker = render('ModelPicker', { role: 'chat', value: 'two::deleted', onChange: () => assert.fail('读取不能写节点') });
  assert.equal(picker.props.options[0].label, '默认 · chat-a');
  assert.equal(picker.props.options[0].desc, '默认已失效，实际使用第一个可用');
  assert.equal(picker.props.value, 'two::deleted');
  const missing = picker.props.options.find(o => o.value === picker.props.value);
  assert.equal(missing.label, '已失效 · deleted');
  assert.equal(missing.desc, '运行时将改用 chat-a');
  assert.equal(missing.disabled, true);
  picker = render('ModelPicker', { role: 'chat', value: 'removed-provider' });
  assert.equal(picker.props.value, 'removed-provider');
  assert.equal(picker.props.options[1].label, '已失效 · removed-provider');
  assert.equal(render('ModelPicker', { role: 'video' }).props.options[0].label, '默认 · 未配置');
});
await test('分组列表仍保留失效显示和 Codex 可读名称', () => {
  state().update('modelPickerMode', 'provider');
  const picker = render('ModelPicker', { role: 'chat', value: 'one::deleted' });
  assert.equal(picker.props.options[1].label, '已失效 · deleted');
  assert.equal(picker.props.options.find(o => o.value === 'provider:codex-membership').children[0].label, 'Codex 对话');
});
await test('Codex 未检查也能独立切换，警告可见，关闭反馈真实恢复', () => {
  let tree = render('CodexBridgeCard');
  let switches = nodes(tree, n => n.type === 'Switch'&&n.props.label.startsWith('默认'));
  assert.equal(switches.length, 2);
  assert.equal(switches[0].props.disabled, undefined);
  switches[0].props.onChange(true);
  assert.equal(ui.useSettings.getState().settings.models.defaults.image, 'one::image-a');
  useSettings.setState({ settings: ui.useSettings.getState().settings });
  tree = render('CodexBridgeCard');
  assert.ok(nodes(tree, n => n.props?.className === 'set-hint warn' && n.props.children === 'Codex 未连接，调用时会失败').length);
  switches = nodes(tree, n => n.type === 'Switch'&&n.props.label.startsWith('默认'));
  switches[0].props.onChange(false);
  assert.match(toasts.at(-1), /已恢复为 ONE · chat-b/);
  assert.equal(ui.useSettings.getState().settings.models.defaults.chat, 'one::chat-b');
});
await test('默认卡在仅 Codex 可用时仍有选择器及本机来源', () => {
  reset({ providers: [], defaults: { chat: 'codex-membership::codex-chat', image: 'codex-membership::codex-image' } });
  const tree = render('ModelsTab');
  assert.equal(nodes(tree, n => n.type === ui.ModelPicker).length, 5);
  assert.equal(nodes(tree, n => n.props?.title === 'Codex 会员 · 本机桥接').length, 2);
});
await test('关闭仅 Codex 的默认生图时，反馈及说明如实显示运行回退', () => {
  reset({ providers: [], defaults: { image: 'codex-membership::codex-image' } });
  let tree = render('CodexBridgeCard');
  nodes(tree, n => n.type === 'Switch'&&n.props.label==='默认生图使用 Codex')[0].props.onChange(false);
  assert.match(toasts.at(-1), /没有其他可用的生图模型：默认已清空，未单独指定时仍会使用 Codex/);
  useSettings.setState({ settings: ui.useSettings.getState().settings });
  assert.equal(resolveModelCard('image').id, 'codex-membership');
  tree = render('CodexBridgeCard');
  const row = nodes(tree, n => n.type === 'SetRow' && n.props.label === '默认生图使用 Codex')[0];
  assert.match(row.props.desc.props.children, /未单独指定时仍会使用 Codex/);
});
await test('积分开关独立持久化，不改变默认模型',()=>{
  const tree=render('CodexBridgeCard'),before=structuredClone(ui.useSettings.getState().settings.models);
  const toggle=nodes(tree,n=>n.type==='Switch'&&n.props.label==='Codex 套餐额度用尽后使用积分继续（会消耗积分）')[0];
  assert(toggle);assert.equal(toggle.props.on,false);toggle.props.onChange(true);
  assert.equal(ui.useSettings.getState().settings.codexAllowCredits,true);
  assert.deepEqual(ui.useSettings.getState().settings.models,before);
  toggle.props.onChange(false);assert.equal(ui.useSettings.getState().settings.codexAllowCredits,false);
});
await test('积分开关缺省关闭，加载和导入共用normalize且只接受布尔true',async()=>{
  for(const value of [undefined,false,true,'true',1,null]){
    const raw={...structuredClone(base),codexAllowCredits:value};
    memory.set('settings.jsonv4',raw);
    const {useSettings:fresh}=await bundle("export * from './src/core/stores/settingsStore.ts';");await fresh.getState().init();
    assert.equal(fresh.getState().settings.codexAllowCredits,value===true,'加载 '+String(value));
    await state().importSettings(raw);
    assert.equal(state().settings.codexAllowCredits,value===true,'导入 '+String(value));
  }
});
await new Promise(resolve => setImmediate(resolve));
console.log(JSON.stringify({ pass: rows.filter(Boolean).length, fail: rows.filter(v => !v).length, modelCalls: 0 }));
delete globalThis.__codexDefaultsQA;
delete globalThis.document;
if (rows.some(v => !v)) process.exitCode = 1;
