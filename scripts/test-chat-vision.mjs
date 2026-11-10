// 真实能力判断、设置迁移和配置导入导出；仅隔离桌面、持久化与网络边界。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';

const project = fileURLToPath(new URL('..', import.meta.url));
const cache = resolve(project, process.env.MOMO_QA_CACHE ?? 'work/build-cache/p16-m');
const evidence = resolve(project, process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/test-chat-vision');
for (const dir of [cache, evidence]) assert.match(dir, /^G:[\\/]/i, '缓存与证据必须在 G 盘');
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = cache;
await Promise.all([mkdir(cache, { recursive: true }), mkdir(evidence, { recursive: true })]);
const require = createRequire(new URL('../package.json', import.meta.url));
const { build } = createRequire(require.resolve('vite'))('esbuild');
const qa = { disk: new Map(), local: [], saved: '', imported: '', errors: [] };
globalThis.__chatVisionQA = qa;
globalThis.document = { documentElement: { setAttribute() {}, classList: { toggle() {} } } };
const built = await build({
  stdin: { contents: `export * from './src/core/modelMeta.ts';export * from './src/core/stores/settingsStore.ts';export * from './src/modules/settings/cfgIO.ts';export { toDraft, fromDraft } from './src/modules/settings/shared.tsx';`, resolveDir: project },
  bundle: true, platform: 'node', format: 'cjs', write: false,
  plugins: [{ name: '隔离宿主边界', setup(b) {
    b.onResolve({ filter: /(^|\/)(utils|persist|cursorTheme|localGgufStore|localAsrStore|uiStore|logStore)(\.ts)?$|^@tauri-apps\// }, a => ({ path: a.path.split('/').at(-1).replace(/\.ts$/, ''), namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ loader: 'js', contents: ({
      utils: 'export const isTauri=true,uid=()=>"qa-id",errMsg=e=>e?.message??String(e);',
      persist: 'export const loadJSON=async(f,v)=>globalThis.__chatVisionQA.disk.get(f+v)??null;export const saveJSON=async(f,v,s)=>{globalThis.__chatVisionQA.disk.set(f+v,structuredClone(s));};',
      cursorTheme: 'export const normalizeCursorStyle=v=>v??"system",applyCursorStyle=()=>{};',
      localGgufStore: 'export const useLocalGguf={getState:()=>({models:globalThis.__chatVisionQA.local,getByName:n=>globalThis.__chatVisionQA.local.find(m=>m.name===n),init:async()=>{}})};',
      localAsrStore: 'export const useLocalAsr={getState:()=>({loaded:true,status:{models:[]},init:async()=>{}})};',
      uiStore: 'export const toast=(message,kind)=>{if(kind==="err")globalThis.__chatVisionQA.errors.push(message);};',
      logStore: 'export const registerSecretSource=()=>{};',
      core: 'export const invoke=async(cmd,args)=>{if(cmd==="dpapi_encrypt")return args.s;if(cmd==="set_gpu_boost")return;throw Error("未授权桌面请求："+cmd);};',
      'plugin-dialog': 'export const save=async()=>"qa-settings.json",open=async()=>"qa-settings.json";',
      'plugin-fs': 'export const writeTextFile=async(p,s)=>{globalThis.__chatVisionQA.saved=s;},readTextFile=async()=>globalThis.__chatVisionQA.imported;',
    })[a.path] ?? 'throw Error("未隔离宿主：' + a.path + '");' }));
  } }],
});
const mod = { exports: {} };
new Function('module', 'exports', 'require', built.outputFiles[0].text)(mod, mod.exports, require);
const { chatCaps, useSettings, resolveModelCard, flattenCard, exportCfg, importCfg, toDraft, fromDraft } = mod.exports;
const base = structuredClone(useSettings.getState().settings);
const provider = (id = 'official', overrides) => ({ id, name: id, baseUrl: 'https://example.invalid/v1', apiKey: '', models: { chat: { protocol: 'openai', models: ['gpt-6-luna', 'gpt-6.1-terra', 'gpt-4o', 'text-only', 'o3'], ...(overrides ? { visionOverrides: overrides } : {}) } } });
const state = () => useSettings.getState();
const card = (model, protocol = 'openai', id = 'official') => ({ id, model, protocol });
function reset(providers = [provider()]) {
  qa.local = []; qa.errors = []; qa.saved = ''; qa.imported = '';
  useSettings.setState({ settings: { ...structuredClone(base), models: { providers, defaults: { chat: `${providers[0]?.id ?? 'official'}::gpt-4o` } } } });
}
const results = [];
async function test(name, fn) {
  reset();
  try { await fn(); results.push({ name, passed: true }); console.log('通过：' + name); }
  catch (e) { results.push({ name, passed: false, error: e.stack }); console.error('失败：' + name + '\n' + e.stack); }
}

await test('GPT 5 及以后含版本和后缀，GPT 4 现有名单保持', () => {
  for (const model of ['gpt-6-luna', 'gpt-6.1-terra', 'gpt-5', 'gpt-5.x', 'gpt-5.4-mini', 'gpt-7-fast', 'gpt-10.1', 'openai/gpt-6.1-terra', 'GPT-6-LUNA', 'gpt-4o', 'gpt-4.1', 'gpt-4v'])
    assert.equal(chatCaps(card(model)).vision, true, model);
});
await test('纯生图、旧文本和 o1/o3 排除规则保持', () => {
  for (const model of ['gpt-image-2', 'gpt-image-2.5', 'gpt-image-6', 'chatgpt-image-2', 'gpt-3.5-turbo', 'gpt-4', 'o1', 'o1-mini', 'o3', 'o3-mini', 'deepseek-chat', 'unknown-model'])
    assert.equal(chatCaps(card(model)).vision, false, model);
});
await test('手动支持与不支持优先，且不串服务商或模型', () => {
  reset([provider('official', { 'gpt-6-luna': false, 'text-only': true, o3: true }), provider('other')]);
  assert.equal(chatCaps(resolveModelCard('chat', 'official::gpt-6-luna')).vision, false);
  assert.equal(chatCaps(resolveModelCard('chat', 'official::text-only')).vision, true);
  assert.equal(chatCaps(resolveModelCard('chat', 'official::o3')).vision, true);
  assert.equal(chatCaps(resolveModelCard('chat', 'other::text-only')).vision, false);
  assert.equal(chatCaps(card('gpt-6.1-terra')).vision, true);
  assert.equal(chatCaps(card('gpt-6-luna', 'anthropic')).vision, true, '旧卡协议不匹配时不套用覆盖');
});
await test('草稿显式传入槽位时以草稿为准，自动不误用已保存的覆盖', () => {
  reset([provider('official', { 'gpt-4o': false })]);
  assert.equal(chatCaps({ ...card('gpt-4o'), visionOverride: false }, { protocol: 'openai', models: ['gpt-4o'] }).vision, true);
  assert.equal(chatCaps({ ...card('text-only'), visionOverride: false }, { protocol: 'openai', models: ['text-only'], visionOverrides: { 'text-only': true } }).vision, true);
  assert.equal(chatCaps({ ...card('gpt-4o'), visionOverride: true }, { protocol: 'openai', models: ['gpt-4o'], visionOverrides: { 'gpt-4o': false } }).vision, false);
  assert.equal(chatCaps({ ...card('text-only'), visionOverride: true }, { protocol: 'openai', models: ['text-only'] }).vision, false);
});
await test('无槽位时只按卡片覆盖判断，不隐式读取同名服务商设置', () => {
  reset([provider('official', { 'gpt-4o': false, 'text-only': true })]);
  assert.equal(chatCaps(card('gpt-4o')).vision, true, '未携带覆盖的旧卡只按名单');
  assert.equal(chatCaps(card('text-only')).vision, false);
  assert.equal(chatCaps({ ...card('gpt-4o'), visionOverride: false }).vision, false);
  assert.equal(chatCaps({ ...card('text-only'), visionOverride: true }).vision, true);
});
await test('flattenCard 与节点、默认、回退解析都携带实际模型的覆盖，非 chat 不携带', () => {
  const p = provider('official', { 'gpt-6-luna': false, 'text-only': true });
  p.models.image = { protocol: 'openai', models: ['text-only'], visionOverrides: { 'text-only': true } };
  reset([p]);
  assert.equal(flattenCard(p, 'chat', 'gpt-6-luna').visionOverride, false);
  assert.equal(flattenCard(p, 'chat', 'text-only').visionOverride, true);
  assert.equal(flattenCard(p, 'chat', 'missing').visionOverride, false, '按实际首个模型取覆盖');
  assert.equal(flattenCard(p, 'image', 'text-only').visionOverride, undefined);
  state().setDefault('chat', 'official::text-only');
  assert.equal(resolveModelCard('chat').visionOverride, true);
  assert.equal(resolveModelCard('chat', 'missing-provider::missing').visionOverride, true);
  assert.equal(chatCaps({ ...flattenCard(p, 'chat', 'text-only') }).vision, true, '复制卡片不丢覆盖');
});
await test('modelMeta 可独立打包运行，禁止依赖任何 store', async () => {
  const result = await build({ entryPoints: [join(project, 'src/core/modelMeta.ts')], bundle: true, platform: 'node', format: 'cjs', write: false,
    plugins: [{ name: '元数据层禁止访问 store', setup(b) {
      b.onResolve({ filter: /(?:^|[\\/])stores[\\/]/ }, a => { throw Error('modelMeta 不得依赖 store：' + a.path); });
    } }],
  });
  const pure = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(pure, pure.exports, require);
  assert.equal(pure.exports.chatCaps({ ...card('text-only'), visionOverride: true }).vision, true);
  assert.equal(pure.exports.chatCaps({ ...card('gpt-6-luna'), visionOverride: false }).vision, false);
});
await test('视觉备注随覆盖更新，自带联网能力保持', () => {
  const p = provider('official', { 'gpt-4o': false, 'text-only': true, 'glm-4.6v': false });
  p.models.chat.models.push('glm-4.6v'); reset([p]);
  assert.equal(chatCaps(resolveModelCard('chat', 'official::gpt-4o')).note, undefined);
  assert.equal(chatCaps(resolveModelCard('chat', 'official::text-only')).note, '视觉');
  assert.deepEqual(chatCaps(resolveModelCard('chat', 'official::glm-4.6v')), { vision: false, builtinSearch: true, note: 'GLM 自带联网' });
});
await test('旧配置 normalize 默认自动，已有非 GPT 能力不变', () => {
  const p = provider();
  p.models.chat.models.push('claude-sonnet', 'gemini-2.5-pro', 'minimax-m3', 'qwen3-vl', 'deepseek-chat');
  state().importSettings({ models: { providers: [p], defaults: { chat: 'official::gpt-4o' } } });
  assert.equal(state().settings.models.providers[0].models.chat.visionOverrides, undefined);
  for (const [model, want] of [['gpt-4o', true], ['text-only', false], ['claude-sonnet', true], ['gemini-2.5-pro', true], ['minimax-m3', true], ['qwen3-vl', true], ['deepseek-chat', false]])
    assert.equal(chatCaps(card(model)).vision, want, model);
  assert.equal(state().settings.models.defaults.chat, 'official::gpt-4o');
});
await test('导入规整：只保留当前 chat 模型的布尔覆盖，保留 false', () => {
  const p = provider('official', { 'gpt-6-luna': false, 'text-only': true, 'gpt-4o': 'false', deleted: true });
  p.models.image = { protocol: 'openai', models: ['gpt-image-2'], visionOverrides: { 'gpt-image-2': true } };
  state().importSettings({ models: { providers: [p], defaults: {} } });
  const saved = state().settings.models.providers[0];
  assert.deepEqual(saved.models.chat.visionOverrides, { 'gpt-6-luna': false, 'text-only': true });
  assert.equal(saved.models.image.visionOverrides, undefined);
  for (const bad of [null, [], '支持', 1, { 'gpt-4o': 'auto' }]) {
    state().importSettings({ models: { providers: [provider('official', bad)], defaults: {} } });
    assert.equal(state().settings.models.providers[0].models.chat.visionOverrides, undefined, JSON.stringify(bad));
  }
});
await test('v3 单模型槽位迁移仍生效，模型名去空去重', () => {
  const p = provider(); p.models.chat = { protocol: 'openai', model: 'gpt-4o' };
  state().importSettings({ models: { providers: [p], defaults: { chat: 'official' } } });
  assert.deepEqual(state().settings.models.providers[0].models.chat, { protocol: 'openai', models: ['gpt-4o'] });
  assert.equal(chatCaps(resolveModelCard('chat')).vision, true);
  p.models.chat = { protocol: 'openai', models: [' gpt-4o ', '', 'gpt-4o'], visionOverrides: { 'gpt-4o': false, deleted: true } };
  state().importSettings({ models: { providers: [p], defaults: {} } });
  assert.deepEqual(state().settings.models.providers[0].models.chat, { protocol: 'openai', models: ['gpt-4o'], visionOverrides: { 'gpt-4o': false } });
});
await test('服务商草稿来回保存保留覆盖且不共用可变引用', () => {
  const p = provider('official', { 'gpt-4o': false, 'text-only': true });
  const draft = toDraft(p);
  assert.deepEqual(draft.slots.chat.visionOverrides, p.models.chat.visionOverrides);
  assert.notEqual(draft.slots.chat.visionOverrides, p.models.chat.visionOverrides);
  const saved = fromDraft(draft);
  assert.deepEqual(saved.models.chat.visionOverrides, p.models.chat.visionOverrides);
  assert.notEqual(saved.models.chat.visionOverrides, draft.slots.chat.visionOverrides);
});
await test('删除及改名模型清理覆盖，不影响剩余模型', () => {
  reset([provider('official', { 'gpt-4o': false, 'text-only': true })]);
  const p = structuredClone(state().settings.models.providers[0]);
  p.models.chat.models = p.models.chat.models.filter(m => m !== 'gpt-4o');
  state().upsertProvider(p);
  assert.deepEqual(state().settings.models.providers[0].models.chat.visionOverrides, { 'text-only': true });
  const renamed = structuredClone(state().settings.models.providers[0]);
  renamed.models.chat.models = renamed.models.chat.models.map(m => m === 'text-only' ? 'renamed-text' : m);
  state().upsertProvider(renamed);
  assert.equal(state().settings.models.providers[0].models.chat.visionOverrides, undefined);
  const next = structuredClone(state().settings.models.providers[0]); next.models.chat.models.push('gpt-4o', 'text-only');
  state().upsertProvider(next);
  assert.equal(chatCaps(card('gpt-4o')).vision, true);
  assert.equal(chatCaps(card('text-only')).vision, false);
});
await test('配置实际导出与导入保留 true/false（去密钥与加密包）', async () => {
  for (const stripKeys of [true, false]) {
    reset([provider('official', { 'gpt-4o': false, 'text-only': true })]);
    await exportCfg(stripKeys);
    assert.ok(qa.saved, '应导出文件');
    qa.imported = qa.saved;
    useSettings.setState({ settings: structuredClone(base) });
    await importCfg();
    assert.deepEqual(qa.errors, []);
    assert.deepEqual(state().settings.models.providers[0].models.chat.visionOverrides, { 'gpt-4o': false, 'text-only': true });
    assert.equal(chatCaps(resolveModelCard('chat', 'official::text-only')).vision, true);
    assert.equal(chatCaps(resolveModelCard('chat', 'official::gpt-4o')).vision, false);
  }
});
await test('Codex 与本地 GGUF 自动能力保持', () => {
  assert.deepEqual(chatCaps(card('codex-chat', 'codex', 'codex-membership')), { vision: true, builtinSearch: false, note: 'Codex 会员 · 视觉与创作' });
  qa.local = [{ name: 'with-mmproj', capabilities: { vision: true } }, { name: 'no-mmproj', capabilities: { vision: false } }];
  const localVision = resolveModelCard('chat', 'local-gguf::with-mmproj');
  const localText = resolveModelCard('chat', 'local-gguf::no-mmproj');
  assert.equal(localVision.visionOverride, true);
  assert.equal(localText.visionOverride, false);
  assert.equal(chatCaps(localVision).vision, true);
  assert.equal(chatCaps(localText).vision, false);
  qa.local = [];
  assert.equal(chatCaps(localVision).vision, true, '已生成的卡片无需再次访问注册表');
  assert.equal(chatCaps(card('unknown', 'llamacpp', 'local-gguf')).vision, false);
});

const summary = { exitCode: results.some(r => !r.passed) ? 1 : 0, passed: results.filter(r => r.passed).length, total: results.length, realModelRequests: 0, cache, evidence, temp: { TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR }, results };
await writeFile(join(evidence, 'unit-summary.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(`${summary.passed}/${summary.total} 通过`);
process.exitCode = summary.exitCode;
