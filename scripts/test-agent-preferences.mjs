import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const project = resolve(process.argv.find(v => v.startsWith('--project='))?.slice(10) ?? fileURLToPath(new URL('..', import.meta.url)));
const dependencyRoot = existsSync(join(project, 'node_modules/vite')) ? project : process.cwd();
const deps = createRequire(join(dependencyRoot, 'package.json'));
const esbuildDeps = createRequire(deps.resolve('vite'));
const { build } = esbuildDeps('esbuild');
const output = process.argv.find(v => v.startsWith('--out='))?.slice(6);
const rows = [];
const localModels = [{ key: 'local::qwen', name: '本地 Qwen', role: 'chat', protocol: 'ollama', local: true }, { key: 'local::small', name: '本地小模型', role: 'chat', protocol: 'llamacpp', local: true }];
let cells = [], cursor = 0;
const reactHost = { ...deps('react'), useSyncExternalStore: (_subscribe, get) => get(), useDebugValue() {}, useCallback: fn => fn, useState: initial => { const index = cursor++; if (!(index in cells)) cells[index] = typeof initial === 'function' ? initial() : initial; return [cells[index], next => { cells[index] = typeof next === 'function' ? next(cells[index]) : next; }]; } };
const jsx = (type, props) => ({ type, props: props ?? {} });
const memory = new Map();
globalThis.localStorage = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, String(value)) };
// 与 Vite / run-core-tests 一致，保留真实 Skill 原文，避免新调用链遇到 ?raw 时无法打包。
const rawImports = { name: 'vite-raw', setup(b) {
  b.onResolve({ filter: /\?raw$/ }, a => ({ path: resolve(a.resolveDir, a.path.slice(0, -4)), namespace: 'vite-raw' }));
  b.onLoad({ filter: /.*/, namespace: 'vite-raw' }, async a => ({ contents: await readFile(a.path, 'utf8'), loader: 'text' }));
} };
async function bundle(contents, ui = false) {
  const built = await build({ stdin: { contents, resolveDir: project }, bundle: true, platform: 'node', format: 'cjs', write: false, define: {'import.meta.env': '{}'}, nodePaths: [join(dependencyRoot, 'node_modules')], plugins: [rawImports, ...(ui ? [{ name: '只隔离界面与模型目录边界', setup(b) {
    b.onResolve({ filter: /^(react|react\/jsx-runtime)$/ }, a => ({ path: a.path, namespace: 'qa' }));
    b.onResolve({ filter: /core\/agentRuntime\/models$/ }, () => ({ path: 'catalog', namespace: 'qa' }));
    b.onLoad({ filter: /.*/, namespace: 'qa' }, a => ({ contents: a.path === 'react' ? 'module.exports=globalThis.__agentPrefsHost.react;' : a.path === 'react/jsx-runtime' ? 'exports.jsx=exports.jsxs=globalThis.__agentPrefsHost.jsx;exports.Fragment="fragment";' : 'export const agentLocalTextRoutingModels=()=>globalThis.__agentPrefsHost.models;', loader: 'js' }));
    b.onResolve({ filter: /ui\/(ModelPicker|NumberInput|kit|PopSelect)$|(^|\/)SetUI$/ }, a => ({ path: a.path.split('/').at(-1), namespace: 'widget' }));
    b.onLoad({ filter: /.*/, namespace: 'widget' }, a => ({ contents: a.path === 'ModelPicker' ? 'export const ModelPicker="ModelPicker";' : a.path === 'NumberInput' ? 'export const NumberInput="NumberInput";' : a.path === 'PopSelect' ? 'export const PopSelect="PopSelect";' : a.path === 'SetUI' ? 'export const SetPage="SetPage";export const SetCard="SetCard";export const SetRow="SetRow";export const SetCollapse="SetCollapse";' : 'export const Switch="Switch";export const Row="Row";export const Field="Field";', loader: 'js' }));
  } }] : [])] });
  const module = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, deps); return module.exports;
}
async function test(name, fn) { try { await fn(); rows.push({ name, pass: true }); console.log('通过：' + name); } catch (e) { rows.push({ name, pass: false, error: e.message }); console.log('失败：' + name + ' — ' + e.message); } }
const prefPath = 'src/core/agentRuntime/preferences.ts';
const pref = existsSync(join(project, prefPath)) ? await bundle(`export * from './${prefPath}';`) : {};
const normalize = value => { assert.equal(typeof pref.normalizeAgentAssistantPreferences, 'function', '缺少安全偏好归一化入口'); return pref.normalizeAgentAssistantPreferences(value); };
const loadStore = () => bundle("export {useAgent} from './src/core/stores/agentStore.ts';");
const flush = () => new Promise(resolve => setImmediate(resolve));
const expected = { mode: 'autonomous', limits: { maxCalls: 12, maxCost: 10, maxRetries: 1, maxParallel: 2, perModelParallel: 1, timeoutMs: 600000, allowUnknownCost: false }, modelAdmissionIntervalMs: 0 };
const routing = { schemaVersion: 1, planningModelKey: 'local::qwen', allowlist: ['local::qwen', 'local::small'], lockKey: 'local::small', excludeKeys: [], excludeProviders: [] };

await test('旧文件无新增字段时仍可直接自主处理且不打开未知费用', async () => {
  memory.set('momo:agent-prefs.json:v1', JSON.stringify({ modelId: 'old::chat', imageModelId: 'old::image', videoModelId: 'old::video', mode: 'chat', webSearch: false, thinkingOn: false }));
  const { useAgent } = await loadStore(); await useAgent.getState().initPrefs(); const s = useAgent.getState();
  assert.deepEqual(s.autonomousPrefs, expected); assert.equal(s.modelId, 'old::chat'); assert.equal(s.imageModelId, 'old::image'); assert.equal(s.videoModelId, 'old::video'); assert.equal(s.webSearch, false); assert.equal(s.thinkingOn, false); assert.equal(s.mode, 'agent');
});
await test('未知或错误类型不扩预算、不把字符串当授权', () => {
  for (const value of [null, [], true, 'manual', { mode: 'wrong', limits: { maxCalls: 999, maxCost: Infinity, maxRetries: 4, maxParallel: 9, perModelParallel: 3, timeoutMs: -1, allowUnknownCost: 'true' }, modelAdmissionIntervalMs: '1000' }]) assert.deepEqual(normalize(value), expected);
});
await test('明确保存的原合法边界与零费用上限完整保留', () => {
  const value = { mode: 'manual', limits: { maxCalls: 100, maxCost: 0, maxRetries: 3, maxParallel: 4, perModelParallel: 2, timeoutMs: 7200000, allowUnknownCost: true }, modelAdmissionIntervalMs: 600000, textRouting: routing };
  const actual = normalize(value); assert.deepEqual(actual, value); actual.limits.maxCalls = 1; actual.textRouting.allowlist.pop(); assert.equal(value.limits.maxCalls, 100); assert.equal(value.textRouting.allowlist.length, 2);
});
await test('损坏路由名单锁与排除组合不能变成新自动选模策略', () => {
  for (const textRouting of [{ ...routing, allowlist: ['local::qwen', 'local::qwen'] }, { ...routing, excludeKeys: ['local::qwen'] }, { ...routing, lockKey: 'other::unknown' }, { ...routing, allowlist: Array.from({ length: 17 }, (_, i) => 'local::m' + i) }, { ...routing, token: '不能保存额外凭据' }]) assert.equal(normalize({ textRouting }).textRouting, undefined);
  const stale = { ...routing, planningModelKey: 'old::missing', allowlist: ['old::missing'], lockKey: undefined }; assert.equal(normalize({ textRouting: stale }).textRouting.planningModelKey, 'old::missing', '语法有效的旧选择不能静默换成别的已配置模型');
});
await test('偏好快照串行持久化并在重载后保留旧三个模型选择', async () => {
  const { useAgent } = await loadStore(); await useAgent.getState().initPrefs(); assert.equal(typeof useAgent.getState().setAutonomousPrefs, 'function');
  const value = { ...structuredClone(expected), mode: 'confirm', textRouting: structuredClone(routing) }; useAgent.getState().setAutonomousPrefs(value); value.limits.maxCost = 77; value.textRouting.allowlist.pop();
  useAgent.getState().setImageModelId('chosen::image'); useAgent.getState().setVideoModelId('chosen::video'); await flush();
  const disk = JSON.parse(memory.get('momo:agent-prefs.json:v1')); assert.equal(disk.autonomousPrefs.limits.maxCost, 10); assert.equal(disk.autonomousPrefs.textRouting.allowlist.length, 2); assert.equal(disk.imageModelId, 'chosen::image');
  const reloaded = (await loadStore()).useAgent; await reloaded.getState().initPrefs(); assert.deepEqual(reloaded.getState().autonomousPrefs, disk.autonomousPrefs); assert.equal(reloaded.getState().videoModelId, 'chosen::video');
});
await test('载入前改一个角色也先合并旧偏好，图片和视频选择不丢', async () => {
  memory.set('momo:agent-prefs.json:v1', JSON.stringify({ modelId: 'saved::chat', imageModelId: 'saved::image', videoModelId: 'saved::video', webSearch: false, thinkingOn: false }));
  const { useAgent } = await loadStore();
  useAgent.getState().setModelId('chosen-before-load::chat');
  await useAgent.getState().initPrefs(); await flush();
  const s = useAgent.getState(), disk = JSON.parse(memory.get('momo:agent-prefs.json:v1'));
  assert.equal(s.modelId, 'chosen-before-load::chat'); assert.equal(s.imageModelId, 'saved::image'); assert.equal(s.videoModelId, 'saved::video');
  assert.equal(disk.modelId, s.modelId); assert.equal(disk.imageModelId, s.imageModelId); assert.equal(disk.videoModelId, s.videoModelId);
  assert.equal(s.webSearch, false); assert.equal(s.thinkingOn, false);
});
await test('异步载入期间的新选择优先，旧模块保存不能覆盖当前三个角色', async () => {
  const older = (await loadStore()).useAgent; await older.getState().initPrefs();
  const current = (await loadStore()).useAgent, loading = current.getState().initPrefs();
  current.getState().setImageModelId('during-load::image'); current.getState().setVideoModelId('during-load::video');
  await loading; await flush();
  assert.equal(current.getState().imageModelId, 'during-load::image'); assert.equal(current.getState().videoModelId, 'during-load::video');
  older.getState().setModelId('retired::chat'); older.getState().setImageModelId(undefined); older.getState().setVideoModelId(undefined); await flush();
  const disk = JSON.parse(memory.get('momo:agent-prefs.json:v1'));
  assert.equal(disk.modelId, current.getState().modelId); assert.equal(disk.imageModelId, 'during-load::image'); assert.equal(disk.videoModelId, 'during-load::video');
});
await test('热更新后保存模型偏好不重载或中断正在进行的对话', async () => {
  const { useAgent } = await loadStore();
  const messages = [{ id: 'active-message', role: 'assistant', text: '正在继续的正文', time: 1 }];
  useAgent.setState({ running: true, messages });
  useAgent.getState().setImageModelId('active::image'); await flush();
  assert.equal(useAgent.getState().running, true); assert.equal(useAgent.getState().messages, messages);
  assert.equal(useAgent.getState().videoModelId, 'during-load::video');
  assert.equal(JSON.parse(memory.get('momo:agent-prefs.json:v1')).imageModelId, 'active::image');
  // journal跨HMR保留有效内存，这条用例的活动会话须正常清空后再让后续冷恢复用例开始。
  useAgent.getState().clear(); await useAgent.getState().flushConversation(); await flush();
});
expected.limits.maxCost = 10;
await test('对话身份随原偏好恢复，正文只存独立检查点，清空才更换', async () => {
  const {useAgent}=await loadStore();await useAgent.getState().initPrefs();const id=useAgent.getState().conversationId;
  useAgent.getState().pushUser('独立检查点中的已发送正文',[]);useAgent.getState().beginAssistant();await useAgent.getState().flushConversation();await flush();
  const restored=(await loadStore()).useAgent;await restored.getState().initPrefs();assert.equal(restored.getState().conversationId,id);assert.equal(restored.getState().messages[0].text,'独立检查点中的已发送正文');assert.equal(restored.getState().messages.length,2);assert.ok(!memory.get('momo:agent-prefs.json:v1').includes('独立检查点中的已发送正文'));assert.ok(memory.get('momo:agent-conversation.json:v1').includes('独立检查点中的已发送正文'));
  restored.getState().clear();await restored.getState().flushConversation();await flush();const cleared=(await loadStore()).useAgent;await cleared.getState().initPrefs();assert.notEqual(cleared.getState().conversationId,id);assert.equal(cleared.getState().conversationId,restored.getState().conversationId);assert.deepEqual(cleared.getState().messages,[]);
});
await test('切换及清空会话不修改已有偏好或任何运行账本', async () => {
  const { useAgent } = await loadStore(); await useAgent.getState().initPrefs(); const before = JSON.stringify(useAgent.getState().autonomousPrefs); const files = [...memory.keys()]; useAgent.getState().clear(); await useAgent.getState().flushConversation();await flush(); assert.equal(JSON.stringify(useAgent.getState().autonomousPrefs), before); assert.deepEqual([...memory.keys()], files); assert.ok(files.every(p => ['momo:agent-prefs.json:v1','momo:agent-conversation.json:v1'].includes(p)));
});
await test('显式失效路由保存及重载均阻断，不能静默回到默认服务', async () => {
  const badPolicies = [{ ...routing, excludeKeys: ['local::qwen'] }, { ...routing, lockKey: 'other::missing' }, { ...routing, planningModelKey: 'other::missing' }];
  for (const textRouting of badPolicies) {
    memory.set('momo:agent-prefs.json:v1', JSON.stringify({ autonomousPrefs: { ...expected, textRouting } }));
    const { useAgent } = await loadStore(); await useAgent.getState().initPrefs(); assert.ok(useAgent.getState().autonomousPrefsError, '显式无效策略必须有执行阻断错误');
    useAgent.getState().setAutonomousPrefs({ ...expected, textRouting }); await flush(); assert.ok(useAgent.getState().autonomousPrefsError); const reloaded = (await loadStore()).useAgent; await reloaded.getState().initPrefs(); assert.ok(reloaded.getState().autonomousPrefsError, '保存后重载也不能解除阻断');
    reloaded.getState().setAutonomousPrefs({ ...expected, textRouting: structuredClone(routing) }); await flush(); assert.equal(reloaded.getState().autonomousPrefsError, undefined); assert.deepEqual(reloaded.getState().autonomousPrefs.textRouting, routing);
  }
});

const uiPath = 'src/modules/settings/tabs/AgentTab.tsx';
let ui;
globalThis.__agentPrefsHost = { react: reactHost, jsx, models: localModels };
if (existsSync(join(project, uiPath))) ui = await bundle(`export {AgentTab} from './${uiPath}';export {useAgent} from './src/core/stores/agentStore.ts';`, true);
function render() { assert.ok(ui?.AgentTab, '缺少创作助手设置页'); cursor = 0; return ui.AgentTab(); }
function nodes(tree, test) { const found = []; const walk = n => { if (Array.isArray(n)) return n.forEach(walk); if (!n || typeof n !== 'object') return; if (test(n)) found.push(n); walk(n.props?.children); }; walk(tree); return found; }
function control(tree, label) { const item = nodes(tree, n => n.props?.['aria-label'] === label || n.type === 'Switch' && n.props.label === label)[0]; assert.ok(item, '缺少控件：' + label); return item; }
await test('设置页复用三个原模型setter和联网思考开关', () => {
  const tree = render(), pickers = nodes(tree, n => n.type === 'ModelPicker'); assert.equal(pickers.length, 3); pickers.find(n => n.props.role === 'image').props.onChange('new::image'); assert.equal(ui.useAgent.getState().imageModelId, 'new::image'); const before = ui.useAgent.getState().webSearch; control(render(), '助手联网搜索').props.onChange(!before); assert.equal(ui.useAgent.getState().webSearch, !before); const thinking = ui.useAgent.getState().thinkingOn; control(render(), '助手思考模式').props.onChange(!thinking); assert.equal(ui.useAgent.getState().thinkingOn, !thinking);
});
await test('运行默认置于高级设置且保存不触发规划执行', () => {
  const tree = render(); assert.ok(nodes(tree, n => n.type === 'details' || n.type === 'SetCollapse').length); control(tree, '默认运行模式').props.onChange('manual'); assert.equal(ui.useAgent.getState().autonomousPrefs.mode, 'manual'); control(render(), '默认最多调用').props.onChange({ target: { value: '9' } }); assert.equal(ui.useAgent.getState().autonomousPrefs.limits.maxCalls, 9); assert.equal(ui.useAgent.getState().running, false); assert.equal(nodes(tree, n => n.type === 'button' && /采用|返工|执行此项/.test(String(n.props.children))).length, 0);
});
await test('本地路由需明确名单规划锁且配置漂移不能保存', () => {
  control(render(), '启用本地文字自动选择').props.onChange(true);
  control(render(), '候选模型 local::qwen').props.onChange({ target: { checked: true } });
  control(render(), '候选模型 local::small').props.onChange({ target: { checked: true } });
  control(render(), '默认规划模型').props.onChange('local::qwen');
  control(render(), '默认正文锁定').props.onChange('local::small');
  control(render(), '保存本地文字模型策略').props.onClick(); assert.deepEqual(ui.useAgent.getState().autonomousPrefs.textRouting, routing);
  control(render(), '排除模型 local::qwen').props.onChange({ target: { checked: true } });
  control(render(), '保存本地文字模型策略').props.onClick(); assert.deepEqual(ui.useAgent.getState().autonomousPrefs.textRouting, routing, '冲突策略不得覆盖原有效值'); assert.ok(nodes(render(), n => n.props?.role === 'status').length);
  control(render(), '排除模型 local::qwen').props.onChange({ target: { checked: false } }); globalThis.__agentPrefsHost.models = [];
  control(render(), '保存本地文字模型策略').props.onClick(); assert.deepEqual(ui.useAgent.getState().autonomousPrefs.textRouting, routing, '配置消失后不得静默换云端');
});
await test('失效策略在设置中可见，须明确清除或保存有效策略', () => {
  ui.useAgent.getState().setAutonomousPrefs({ ...expected, textRouting: { ...routing, excludeKeys: ['local::qwen'] } });
  const tree = render(); assert.ok(nodes(tree, n => n.props?.role === 'alert').length); assert.ok(nodes(tree, n => n.type === 'fieldset' && n.props.disabled).length);
  control(tree, '清除失效自动选模策略').props.onClick(); assert.equal(ui.useAgent.getState().autonomousPrefsError, undefined); assert.equal(ui.useAgent.getState().autonomousPrefs.textRouting, undefined);
});
await flush();
const sources = [];
for (const path of [prefPath, 'src/core/stores/agentStore.ts', uiPath, 'src/modules/settings/SettingsDialog.tsx']) if (existsSync(join(project, path))) { const raw = await readFile(join(project, path)); sources.push({ path, sha256: createHash('sha256').update(raw).digest('hex') }); }
const result = { project, pass: rows.filter(r => r.pass).length, fail: rows.filter(r => !r.pass).length, modelCalls: 0, appCalls: 0, sources, rows };
if (output) { const dir = resolve(project, output); await mkdir(dir, { recursive: true }); await writeFile(join(dir, 'result.json'), JSON.stringify(result, null, 2), { flag: 'wx' }); }
console.log(JSON.stringify({ pass: result.pass, fail: result.fail, modelCalls: 0, appCalls: 0 }));
if (result.fail) process.exitCode = 1;
delete globalThis.localStorage; delete globalThis.__agentPrefsHost;
