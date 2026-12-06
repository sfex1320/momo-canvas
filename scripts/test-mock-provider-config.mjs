/** 开发服务商的选择、迁移与导出边界；不访问磁盘偏好或模型服务。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(new URL('../package.json', import.meta.url));
const { build } = createRequire(require.resolve('vite'))('esbuild');
const project = fileURLToPath(new URL('..', import.meta.url));
const provider = { id: 'momo-test', name: '测试服务商 · 不计费', baseUrl: '', apiKey: '', models: { image: { protocol: 'mock', models: ['测试生图', '测试生图（透明）'] }, video: { protocol: 'mock', models: ['测试视频'] } } };
const memory = new Map();
const prefs = { enabled: false };
let changed = () => {};
globalThis.__mockConfigQA = { memory, prefs, provider, subscribe(fn) { changed = fn; return () => {}; } };
globalThis.document = { documentElement: { setAttribute() {}, classList: { toggle() {} } } };
async function load(dev) {
  const result = await build({ stdin: { contents: "export * from './src/core/mockProviderPolicy.ts'; export * from './src/core/stores/settingsStore.ts'; export * from './src/core/modelMeta.ts'; export * from './src/core/imageCount.ts';", resolveDir: project }, bundle: true, format: 'cjs', platform: 'node', write: false, define: { 'import.meta.env.DEV': String(dev) }, plugins: [{ name: '隔离本机读写', setup(b) {
    b.onResolve({ filter: /(^|\/)(persist|cursorTheme|localGgufStore|localAsrStore|uiStore|logStore|mockPreferences)$/ }, a => ({ path: a.path.split('/').at(-1), namespace: 'host' }));
    b.onLoad({ filter: /.*/, namespace: 'host' }, a => ({ loader: 'js', contents: ({
      persist: 'export const loadJSON=async(f,k)=>globalThis.__mockConfigQA.memory.get(f+k)??null;export const saveJSON=async(f,k,v)=>{globalThis.__mockConfigQA.memory.set(f+k,structuredClone(v));};',
      cursorTheme: 'export const normalizeCursorStyle=v=>v??"system";export const applyCursorStyle=()=>{};',
      localGgufStore: 'export const useLocalGguf={getState:()=>({models:[],init:async()=>{}})};',
      localAsrStore: 'export const useLocalAsr={getState:()=>({loaded:true,status:{models:[]},init:async()=>{}})};',
      uiStore: 'export const toast=()=>{};', logStore: 'export const registerSecretSource=()=>{};',
      mockPreferences: 'export const getMockPreferences=()=>globalThis.__mockConfigQA.prefs;export const getMockProviderCard=()=>globalThis.__mockConfigQA.provider;export const subscribeMockPreferences=fn=>globalThis.__mockConfigQA.subscribe(fn);',
    })[a.path] }));
  } }] });
  const module = { exports: {} }; new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, require);
  for (let i = 0; i < 5; i++) await Promise.resolve();
  return module.exports;
}
const dev = await load(true);
const real = { id: 'real', name: '已有服务商', baseUrl: 'https://invalid.example', apiKey: '', models: { image: { protocol: 'openai', models: ['real-image'] }, video: { protocol: 'openai', models: ['real-video'] } } };
const snapshot = { models: { providers: [provider, real], defaults: { image: 'momo-test::测试生图', video: 'real::real-video' }, restoreDefaults: { image: 'momo-test::测试生图' } }, imageModelId: 'momo-test::测试生图', videoModelId: 'real::real-video', retry: { fallbackImage: 'momo-test::测试生图', fallbackVideo: 'real::real-video' }, prompt: '说明 momo-test::测试生图' };
const cleaned = dev.cleanMockSelections(snapshot);
assert.equal(cleaned.models.defaults.image, undefined);
assert.equal(cleaned.models.restoreDefaults.image, undefined);
assert.equal(cleaned.imageModelId, undefined);
assert.equal(cleaned.models.defaults.video, 'real::real-video');
assert.equal(cleaned.videoModelId, 'real::real-video');
assert.equal(cleaned.retry.fallbackImage, undefined);
assert.equal(cleaned.retry.fallbackVideo, 'real::real-video');
assert.equal(cleaned.prompt, snapshot.prompt);
assert.equal(cleaned.models.providers.length, 1);
assert.equal(snapshot.models.providers.length, 2, '清理不能修改原配置');
assert.equal(dev.isMockModelKey('momo-test'), true);
assert.equal(dev.isMockModelKey('momo-test::测试生图'), true);
assert.equal(dev.isMockModelKey('momo-test-other::x'), false);
assert.equal(dev.isMockCard({ id: 'other', protocol: 'mock' }), true);
const state = () => dev.useSettings.getState();
const base = structuredClone(state().settings);
dev.useSettings.setState({ settings: { ...base, models: { providers: [real], defaults: {} } } });
assert.equal(dev.providersOfRole('image').some(p => p.id === 'momo-test'), false);
prefs.enabled = true; changed();
assert.equal(dev.providersOfRole('image').some(p => p.id === 'momo-test'), true);
assert.equal(state().settings.models.providers.some(p => p.id === 'momo-test'), false, '虚拟服务商不污染可持久化配置');
assert.equal(dev.resolveModelCard('video').id, 'real', '第一家可用不能选测试服务商');
dev.useSettings.setState({ settings: { ...base, models: { providers: [], defaults: {} } } });
assert.throws(() => dev.resolveModelCard('video'), /没有可用/, '仅有测试服务商时仍不能自动选中');
dev.useSettings.setState({ settings: { ...base, models: { providers: [real], defaults: {} } } });
assert.equal(dev.resolveModelCard('image', 'momo-test::测试生图').protocol, 'mock');
state().setDefault('image', 'momo-test::测试生图');
assert.equal(dev.resolveModelCard('image').id, 'momo-test');
state().importSettings(state().settings);
assert.equal(state().settings.models.defaults.image, 'momo-test::测试生图', '开发版加载保留显式测试默认');
prefs.enabled = false; changed();
assert.throws(() => dev.resolveModelCard('image', 'momo-test::测试生图'), /测试服务商/);
const card = { ...provider, role: 'image', model: '测试生图', protocol: 'mock' };
assert.equal(dev.transparentBackgroundSupport(card).supported, true);
assert.deepEqual(dev.gptImage26Features(card), { gif: true, svg: true, complexity: true });
assert.equal(dev.gptMarkupSupport(card).supported, true);
assert.equal(dev.imageFamily(card), 'gpt');
assert.equal(dev.requireImageCount(card, 10), 10);
assert.throws(() => dev.requireImageCount(card, 11), /数量/);
const prod = await load(false);
prod.useSettings.getState().importSettings(snapshot);
assert.equal(prod.useSettings.getState().settings.models.defaults.image, 'real::real-image');
assert.equal(prod.useSettings.getState().settings.models.restoreDefaults.image, undefined);
assert.equal(prod.providersOfRole('video').some(p => p.id === 'momo-test'), false);
assert.throws(() => prod.resolveModelCard('image', 'momo-test::测试生图'), /测试服务商只在开发版可用，请换一个模型/);
assert.equal(prod.transparentBackgroundSupport(card).supported, false);
console.log('通过：开发服务商配置、导出清理、显式选择、兜底隔离、生产加载及能力说明');
