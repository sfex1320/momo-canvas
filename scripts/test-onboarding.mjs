import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const project = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(new URL('../package.json', import.meta.url));
const { build } = createRequire(require.resolve('vite'))('esbuild');
const memory = new Map();
globalThis.__onboardingQA = { memory };
globalThis.document = { documentElement: { setAttribute() {}, classList: { toggle() {} } } };
async function settingsBundle() {
  const built = await build({
    stdin: { contents: "export * from './src/core/stores/settingsStore.ts';", resolveDir: project },
    bundle: true, platform: 'node', format: 'cjs', write: false,
    plugins: [{ name: '隔离本机与持久化', setup(b) {
      b.onResolve({ filter: /(^|\/)(persist|cursorTheme|localGgufStore|localAsrStore|uiStore|logStore)$/ }, a => ({ path: a.path.split('/').at(-1), namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: ({
        persist: 'export const loadJSON=async(f,v)=>globalThis.__onboardingQA.memory.get(f+v)??null;export const saveJSON=async(f,v,s)=>{globalThis.__onboardingQA.memory.set(f+v,structuredClone(s));};',
        cursorTheme: 'export const normalizeCursorStyle=v=>v??"system";export const applyCursorStyle=()=>{};',
        localGgufStore: 'export const useLocalGguf={getState:()=>({models:[],init:async()=>{}})};',
        localAsrStore: 'export const useLocalAsr={getState:()=>({loaded:true,status:{models:[]},init:async()=>{}})};',
        uiStore: 'export const toast=()=>{};',
        logStore: 'export const registerSecretSource=()=>{};',
      })[a.path] }));
    } }],
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require);
  return module.exports.useSettings;
}
const rows = [];
async function test(name, run) {
  memory.clear();
  try { await run(); rows.push({ name, passed: true }); console.log('通过：' + name); }
  catch (e) { rows.push({ name, passed: false, error: e.message }); console.error('失败：' + name + ' — ' + e.message); }
}
const provider = { id: 'other', name: '其他服务商', baseUrl: 'https://example.invalid', apiKey: '', models: { chat: { protocol: 'openai', models: ['chat-a', 'chat-b'] }, image: { protocol: 'openai', models: ['image-a'] } } };
await test('新用户导入空配置：补 version=1，保留未完成', async () => {
  const store = await settingsBundle();
  store.getState().importSettings({});
  assert.deepEqual(store.getState().settings.onboarding, { version: 1 });
});
await test('老用户导入非 Codex 服务商：直接完成，不改默认模型', async () => {
  const store = await settingsBundle();
  store.getState().importSettings({ models: { providers: [provider], defaults: { chat: 'other::chat-b' } } });
  assert.ok(store.getState().settings.onboarding?.doneAt > 0);
  assert.equal(store.getState().settings.models.defaults.chat, 'other::chat-b');
});
await test('已跳过、已完成：导入后保留原标记', async () => {
  const store = await settingsBundle();
  store.getState().importSettings({ onboarding: { version: 1, skipped: true } });
  assert.deepEqual(store.getState().settings.onboarding, { version: 1, skipped: true });
  store.getState().importSettings({ onboarding: { version: 1, doneAt: 123, skipped: false } });
  assert.deepEqual(store.getState().settings.onboarding, { version: 1, doneAt: 123, skipped: false });
});
await test('首次初始化：Codex 成功记录视为老用户；只有失败记录仍需向导', async () => {
  for (const fails of [0, 1]) {
    memory.clear();
    memory.set('settings.jsonv4', {});
    memory.set('usage.jsonv1', { '2026-11-09|codex-membership|codex-chat': { calls: 1, fails } });
    const store = await settingsBundle();
    await store.getState().init();
    assert.equal(!!store.getState().settings.onboarding?.doneAt, fails === 0);
  }
});
await test('老 v1/v2 配置与备份恢复：使用迁移后的服务商判定完成', async () => {
  const sources = [
    ['v1', { chat: { baseUrl: 'https://example.invalid', apiKey: '', model: 'chat-a' } }],
    ['v2', { models: { cards: [{ id: 'legacy', name: '旧服务商', role: 'image', protocol: 'openai', baseUrl: '', apiKey: '', model: 'image-a' }], defaults: {} } }],
    ['v3', { models: { providers: [provider], defaults: {} } }],
    ['backup', { models: { providers: [provider], defaults: {} } }],
  ];
  for (const [version, raw] of sources) {
    memory.clear();
    memory.set(version === 'backup' ? 'settings.backup.jsonv4' : 'settings.json' + version, raw);
    const store = await settingsBundle();
    await store.getState().init();
    assert.ok(store.getState().settings.onboarding?.doneAt > 0, version);
  }
});
await test('Codex 成功记录且没有 settings：也视为完成', async () => {
  memory.set('usage.jsonv1', { '2026-01-01|codex-membership|codex-image': { calls: 3, fails: 2 } });
  const store = await settingsBundle();
  await store.getState().init();
  assert.ok(store.getState().settings.onboarding?.doneAt > 0);
});
await test('导入缺失或非法向导字段：规整为 version=1，不能误判已完成', async () => {
  const store = await settingsBundle();
  for (const raw of [undefined, null, { version: 1, doneAt: -1, skipped: 'yes' }, { doneAt: Infinity }]) {
    store.getState().importSettings({ onboarding: raw });
    assert.deepEqual(store.getState().settings.onboarding, { version: 1 });
  }
});

const pureBuild = await build({ stdin: { contents: "export * from './src/core/onboarding.ts';", resolveDir: project }, bundle: true, platform: 'node', format: 'cjs', write: false });
const pureModule = { exports: {} };
new Function('module', 'exports', 'require', pureBuild.outputFiles[0].text)(pureModule, pureModule.exports, require);
const api = pureModule.exports;
await test('检测状态：桌面可用、未安装、未登录、API Key 登录、未知错误、浏览器降级', () => {
  assert.equal(api.codexAvailability(true, { account: { type: 'chatgpt' } }).state, 'ready');
  assert.equal(api.codexAvailability(true, undefined, Error('未找到 Codex。请安装 Codex 桌面端或 CLI')).state, 'missing');
  assert.equal(api.codexAvailability(true, { account: {} }).state, 'signed-out');
  assert.equal(api.codexAvailability(true, { account: { type: 'apiKey' } }).state, 'signed-out');
  assert.equal(api.codexAvailability(true, undefined, '请先在 Codex 中使用 ChatGPT 账号登录').state, 'signed-out');
  assert.equal(api.codexAvailability(true, undefined, '读取超时').state, 'error');
  assert.equal(api.codexAvailability(false).label, '需要桌面版');
});
await test('并行只读检测：两项同时开始，单项失败不影响另一项', async () => {
  const started = [];
  let codexDone, comfyDone;
  const pending = api.detectOnboardingServices(true,
    () => { started.push('codex'); return new Promise(resolve => { codexDone = resolve; }); },
    () => { started.push('comfy'); return new Promise(resolve => { comfyDone = resolve; }); });
  assert.deepEqual(started, ['codex', 'comfy']);
  comfyDone({ ok: true }); codexDone({ account: { type: 'chatgpt' } });
  assert.equal((await pending).comfy.state, 'ready');
  const failed = await api.detectOnboardingServices(true, async () => { throw Error('未找到 Codex'); }, async () => ({ ok: true }));
  assert.equal(failed.codex.state, 'missing'); assert.equal(failed.comfy.state, 'ready');
  const offline = await api.detectOnboardingServices(false, () => { throw Error('浏览器不得调用 Codex'); }, async () => { throw Error('离线'); });
  assert.equal(offline.codex.state, 'desktop'); assert.equal(offline.comfy.state, 'offline');
});
await test('选择状态：服务商顺序、空槽过滤、首模型复合键、未配置用途与其他默认保持', () => {
  const chatOnly = { ...provider, id: 'chat-only', models: { chat: provider.models.chat } };
  const codex = { ...provider, id: 'codex-membership' };
  const videoOnly = { ...provider, id: 'video', models: { video: { protocol: 'openai', models: ['video-a'] } } };
  const cfg = { providers: [videoOnly, provider, codex, chatOnly], defaults: { chat: 'codex-membership::codex-chat', image: 'original::image', video: 'video::video-a' }, restoreDefaults: { chat: 'old::chat', video: 'old::video' } };
  assert.deepEqual(api.onboardingProviders(cfg.providers).map(p => p.id), ['other', 'chat-only']);
  const selected = api.onboardingModels(cfg, 'other');
  assert.deepEqual(selected.defaults, { chat: 'other::chat-a', image: 'other::image-a', video: 'video::video-a' });
  assert.deepEqual(selected.restoreDefaults, { video: 'old::video' });
  assert.equal(cfg.defaults.chat, 'codex-membership::codex-chat');
  const partial = api.onboardingModels(cfg, 'chat-only');
  assert.equal(partial.defaults.image, cfg.defaults.image);
  assert.equal(api.onboardingModels(cfg, 'missing'), null);
  const member = api.onboardingModels(selected, 'codex-membership');
  assert.equal(member.defaults.chat, 'codex-membership::codex-chat');
  assert.equal(member.defaults.image, 'codex-membership::codex-image');
  assert.equal(member.restoreDefaults.chat, 'other::chat-a');
  assert.deepEqual(api.onboardingModels(member, 'codex-membership'), member);
});
await test('完成与跳过状态：只对待引导的新用户自动打开', () => {
  assert.equal(api.needsOnboarding(undefined), true);
  assert.equal(api.needsOnboarding({ version: 1 }), true);
  assert.equal(api.needsOnboarding({ version: 1, skipped: true }), false);
  assert.equal(api.needsOnboarding({ version: 1, doneAt: 123 }), false);
  // 自动弹出只限桌面版；浏览器预览需手动打开。
  assert.equal(api.autoOpenOnboarding(true, { version: 1 }), true);
  assert.equal(api.autoOpenOnboarding(false, { version: 1 }), false);
  assert.equal(api.autoOpenOnboarding(true, { version: 1, skipped: true }), false);
});
await test('报错动作判定：覆盖真实解析/桥接文案，不误匹配普通失败、额度或蒙版错误', () => {
  const yes = ['还没有可用的生视频：请到「设置 → 模型配置」添加服务商并配置模型', 'Codex 会员生图需要 MOMO 桌面端', '请先在 Codex 使用 ChatGPT 会员登录。此通道不接受 API Key', '未找到 Codex。请安装 Codex 桌面端或 CLI', 'Codex 启动失败（codex.exe）：系统找不到指定文件', 'Codex 后台进程已退出，请检查版本与登录状态'];
  for (const text of yes) assert.equal(api.isOnboardingError(text), true, text);
  const no = ['HTTP 401', 'Codex 请求超时。请检查网络或代理', 'CODEX_IMAGE_NOT_DISPATCHED: Codex 会员额度已用完', 'Codex 图片桥暂不支持像素蒙版约束', '生成失败：无返回图像', '用户取消'];
  for (const text of no) assert.equal(api.isOnboardingError(text), false, text);
});

const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/p18-w8/evidence');
await mkdir(evidence, { recursive: true });
await writeFile(resolve(evidence, 'unit.json'), JSON.stringify({ rows, exitCode: rows.some(r => !r.passed) ? 1 : 0 }, null, 2));
process.exitCode = rows.some(r => !r.passed) ? 1 : 0;
