import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(new URL('../package.json', import.meta.url));
const { build } = createRequire(require.resolve('vite'))('esbuild');
const memory = new Map();
globalThis.__grsaiMigration = { memory };
globalThis.fetch = async () => { throw Error('离线迁移测试禁止网络'); };
globalThis.document = { documentElement: { setAttribute() {}, classList: { toggle() {} } } };
const original = '{"model":"{{model}}","prompt":"{{prompt}}","images":{{?images}}{{images}}{{/images}}{{^images}}[]{{/images}},"aspectRatio":"1:1","imageSize":"1K","replyType":"json"}';
const protocol = (body = original, extra = {}) => ({ id: 'old-grsai', name: 'Grsai 生图', role: 'image', submit: { url: '{{baseUrl}}/v1/api/generate', method: 'POST', headers: { Authorization: 'Bearer {{apiKey}}', 'Content-Type': 'application/json' }, body }, resultPath: 'results[].url', verifiedAt: 123, ...extra });
const provider = (baseUrl = 'https://grsai.dakka.com.cn', protocolId = 'old-grsai') => ({ id: 'grsai', name: '脱敏夹具', baseUrl, apiKey: '', models: { image: { protocol: 'custom:' + protocolId, models: ['nano-banana-2.1'] } } });
const raw = (proto = protocol(), pv = provider()) => ({ onboarding: { version: 1, skipped: true }, models: { providers: [pv], defaults: { image: 'grsai::nano-banana-2.1' } }, customProtocols: [proto] });
async function bundle(contents = "export * from './src/core/stores/settingsStore';") {
  const built = await build({ stdin: { contents, resolveDir: root }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent', define: { 'import.meta.env.DEV': 'false' }, plugins: [{ name: '只隔离本机与存储', setup(b) {
    b.onResolve({ filter: /(^|\/)(persist|cursorTheme|localGgufStore|localAsrStore|uiStore|logStore)$/ }, a => ({ path: a.path.split('/').at(-1), namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: ({
      persist: 'export const loadJSON=async(f,v)=>globalThis.__grsaiMigration.memory.get(f+v)??null;export const saveJSON=async(f,v,s)=>{globalThis.__grsaiMigration.memory.set(f+v,structuredClone(s));};',
      cursorTheme: 'export const normalizeCursorStyle=v=>v??"system";export const applyCursorStyle=()=>{};',
      localGgufStore: 'export const useLocalGguf={getState:()=>({models:[],init:async()=>{}})};',
      localAsrStore: 'export const useLocalAsr={getState:()=>({loaded:true,status:{models:[]},init:async()=>{}})};',
      uiStore: 'export const toast=()=>{};', logStore: 'export const registerSecretSource=()=>{};',
    })[a.path], loader: 'js' }));
  } }] });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(mod, mod.exports, require); return mod.exports;
}
const rows = [];
async function test(name, run) {
  memory.clear();
  try { await run(); rows.push({ name, exitCode: 0 }); console.log('PASS ' + name); }
  catch (e) { rows.push({ name, exitCode: 1, error: String(e.stack ?? e) }); console.error('FAIL ' + name + ' — ' + e.message); }
}
await test('加载旧 Grsai 字面量协议必须绑定比例和像素档并备份原请求体', async () => {
  const { useSettings } = await bundle(); useSettings.getState().importSettings(raw());
  const s = useSettings.getState().settings;
  assert(s.customProtocols[0].submit.body.includes('{{aspect}}'), '比例仍被模板写死');
  assert(s.customProtocols[0].submit.body.includes('{{resolution}}'), '像素档仍被模板写死');
  assert.equal(s.protocolBackups[0].body, original);
});
const migrationApi = await bundle("export * from './src/core/grsaiProtocolMigration'; export * from './src/core/grsaiHosts';");
const ts = require('typescript');
const source = await readFile(path.join(root, 'src/core/services/customProto.ts'), 'utf8');
const ast = ts.createSourceFile('customProto.ts', source, 99, true);
const renderer = ast.statements.filter(n => ts.isFunctionDeclaration(n) && ['isBlank', 'render'].includes(n.name?.text)).map(n => n.getText(ast)).join('\n');
const render = new Function(ts.transpile(renderer.replace('export function render', 'function render'), { target: 99, module: ts.ModuleKind.None }) + ';return render;')();
const migrate = (proto = protocol(), pv = provider(), backups = []) => migrationApi.migrateGrsaiImageProtocols([pv], [proto], backups, 1000);
await test('迁移仅改两个值；鉴权、条件图片、轮询、名称和校验时间逐项保持', () => {
  const p = protocol(original, { name: '手改名称', poll: { url: '{{baseUrl}}/poll/{{taskId}}', statusPath: 'status', doneValue: 'done', intervalMs: 2300 }, taskIdPath: 'id' });
  const r = migrate(p), expected = structuredClone(p); expected.submit.body = r.protocols[0].submit.body;
  assert.deepEqual(r.protocols[0], expected); assert.equal(r.backups[0].createdAt, 1000);
  assert.equal(r.protocols[0].submit.body.replace('"{{?aspect}}{{aspect}}{{/aspect}}{{^aspect}}1:1{{/aspect}}"', '"1:1"').replace('"{{?resolution}}{{resolution}}{{/resolution}}{{^resolution}}1K{{/resolution}}"', '"1K"'), original);
  for (const aspect of ['1:1', '16:9', '9:16', '4:3', '3:4', '21:9']) for (const resolution of ['1K', '2K', '4K']) {
    const body = JSON.parse(render(r.protocols[0].submit.body, { model: 'nano-banana-2.1', prompt: '花瓶', aspect, resolution, images: '[]' }));
    assert.equal(body.aspectRatio, aspect); assert.equal(body.imageSize, resolution); assert.deepEqual(body.images, []); assert.equal(body.replyType, 'json');
  }
  const empty = JSON.parse(render(r.protocols[0].submit.body, { model: 'nano-banana-2.1', prompt: '花瓶', images: '["data:image/png;base64,fixture"]' }));
  assert.equal(empty.aspectRatio, '1:1'); assert.equal(empty.imageSize, '1K'); assert.equal(empty.images.length, 1);
});
await test('重复迁移不改内容、不重复备份，恢复后跨加载仍保持原值', async () => {
  const first = migrate(), again = migrationApi.migrateGrsaiImageProtocols([provider()], first.protocols, first.backups, 9999);
  assert.deepEqual(again, first); assert.equal(again.protocols, first.protocols); assert.equal(again.backups, first.backups);
  const restored = migrationApi.restoreGrsaiProtocolBackup(first.protocols, first.backups, 'old-grsai', 3000);
  assert.equal(restored.protocols[0].submit.body, original); assert.equal(restored.backups[0].restoredAt, 3000);
  assert.deepEqual(migrationApi.migrateGrsaiImageProtocols([provider()], restored.protocols, restored.backups, 4000), restored);
  const { useSettings } = await bundle(); useSettings.getState().importSettings(raw());
  const saved = structuredClone(useSettings.getState().settings); useSettings.getState().importSettings(saved); assert.deepEqual(useSettings.getState().settings, saved);
  useSettings.getState().restoreProtocolBackup('old-grsai');
  const s = structuredClone(useSettings.getState().settings); assert.equal(s.customProtocols[0].submit.body, original);
  useSettings.getState().importSettings(s); assert.deepEqual(useSettings.getState().settings, s);
});
await test('空白、键顺序、其他字面量与转义键能精确定位，嵌套同名键不改', () => {
  for (const body of ['{ "imageSize" : "2K", "extra":{"aspectRatio":"3:4","imageSize":"1K"}, "aspectRatio" : "9:16" }', '{"imageSize":"4K","aspectRatio":"21:9","note":"\\\"aspectRatio\\\":\\\"1:1\\\""}', '{"imageSize":"2K","aspectRati\\u006f":"4:3"}']) {
    const r = migrate(protocol(body)); assert.equal(r.backups.length, 1);
    const value = JSON.parse(render(r.protocols[0].submit.body, { aspect: '16:9', resolution: '4K' }));
    assert.equal(value.aspectRatio, '16:9'); assert.equal(value.imageSize, '4K');
    if (value.extra) assert.deepEqual(value.extra, { aspectRatio: '3:4', imageSize: '1K' });
  }
});
await test('已接变量、单项变量、嵌套伪键、重复键与损坏模板不迁移', () => {
  for (const body of [original.replace('"1:1"', '"{{aspect}}"'), original.replace('"1K"', '"{{resolution}}"'), '{"x":{"aspectRatio":"1:1","imageSize":"1K"}}', '{"aspectRatio":"1:1","aspectRatio":"16:9","imageSize":"1K"}', '{"aspectRatio":"1:1","aspectRatio":123,"imageSize":"1K"}', '{"aspectRatio":"1:1","imageSize":"1K"', '{"aspectRatio":"1:1","imageSize":123}', '{"aspectRatio":"1:1","imageSize":"{{broken"}']) {
    const p = protocol(body), r = migrate(p); assert.equal(r.protocols[0], p, body); assert.deepEqual(r.backups, []);
  }
});
for (const [name, body] of [
  ['缺逗号', '{"aspectRatio":"1:1" "imageSize":"1K"}'],
  ['尾逗号', '{"aspectRatio":"1:1","imageSize":"1K",}'],
  ['对象后多余文本', '{"aspectRatio":"1:1","imageSize":"1K"} garbage'],
]) await test(`异常 JSON ${name}不迁移、不保存或恢复损坏备份`, () => {
  const p = protocol(body), r = migrate(p);
  assert.equal(r.protocols[0], p, '损坏请求体不应被自动改写'); assert.deepEqual(r.backups, []);
  assert.deepEqual(migrationApi.normalizeProtocolBackups([{ protocolId: p.id, reason: 'grsai-image-spec-v1', createdAt: 1, body }]), []);
  const valid = migrate();
  const restored = migrationApi.restoreGrsaiProtocolBackup([p], valid.backups, p.id);
  assert.equal(restored.protocols[0], p, '当前请求体损坏时不能声称已完成恢复');
  const invalidBackup = [{ protocolId: p.id, reason: 'grsai-image-spec-v1', createdAt: 1, body }];
  assert.equal(migrationApi.restoreGrsaiProtocolBackup(valid.protocols, invalidBackup, p.id).protocols, valid.protocols, '损坏备份不能写回合法协议');
});
await test('合法动态 JSON 可选字段与图片条件块仍可迁移', () => {
  const body = original.slice(0, -1) + '{{?seed}},"seed":{{seed}}{{/seed}}}';
  const r = migrate(protocol(body)); assert.equal(r.backups.length, 1);
  for (const seed of ['', '42']) {
    const value = JSON.parse(render(r.protocols[0].submit.body, { aspect: '16:9', resolution: '4K', images: '[]', seed }));
    assert.equal(value.aspectRatio, '16:9'); assert.equal(value.imageSize, '4K');
    assert.equal(value.seed, seed ? 42 : undefined);
  }
});
await test('非 Grsai、图片槽未引用、GET、其他地址或内置预设逐字节不动', () => {
  for (const [p, pv] of [[protocol(), provider('https://other.invalid')], [protocol(), provider('https://grsaiapi.com.evil.invalid')], [protocol(), provider('https://evil.invalid/grsaiapi.com')], [protocol(), provider(undefined, 'different')], [protocol(undefined, { id: 'preset-any' }), provider(undefined, 'preset-any')], [protocol(undefined, { role: 'video' }), provider()], [protocol(undefined, { submit: { ...protocol().submit, method: 'GET' } }), provider()], [protocol(undefined, { submit: { ...protocol().submit, url: '{{baseUrl}}/v1/images/generations' } }), provider()]]) {
    const before = JSON.stringify(p), r = migrate(p, pv); assert.equal(JSON.stringify(r.protocols[0]), before); assert.equal(r.backups.length, 0);
  }
  for (const host of ['grsai.dakka.com.cn', 'grsaiapi.com', 'api.grsai.com', 'api.grsai.ai']) assert.equal(migrate(protocol(), provider('https://' + host)).backups.length, 1);
});
await test('备份不复制明文鉴权头；body凭据脱敏，恢复保留现有凭据与用户补充字段', async () => {
  const body = original.slice(0, -1) + ',"apiKey":"fixture-secret","nested":{"access_token":"fixture-token","password":"fixture-password"},"authPlaceholder":"{{apiKey}}","api_keys":["fixture-array"],"credential":{"secret":"fixture-object"},"passwordNumber":123456789}';
  const p = protocol(body); p.submit.headers.Authorization = 'Bearer fixture-header-secret';
  const r = migrate(p); const exported = JSON.stringify(r.backups);
  for (const secret of ['fixture-secret', 'fixture-token', 'fixture-password', 'fixture-header-secret', 'fixture-array', 'fixture-object', '123456789']) assert(!exported.includes(secret));
  assert(r.backups[0].body.includes('{{apiKey}}'));
  const changed = structuredClone(r.protocols); changed[0].submit.body = changed[0].submit.body.replace('fixture-secret', 'new-secret').replace('"replyType":"json"', '"replyType":"json","userAdded":true');
  const restored = migrationApi.restoreGrsaiProtocolBackup(changed, r.backups, 'old-grsai');
  const value = JSON.parse(render(restored.protocols[0].submit.body, { model: 'model', prompt: '花瓶', images: '[]', apiKey: '' }));
  assert.equal(value.aspectRatio, '1:1'); assert.equal(value.imageSize, '1K'); assert.equal(value.apiKey, 'new-secret'); assert.equal(value.userAdded, true);
  const normalized = migrationApi.normalizeProtocolBackups([{ ...r.backups[0], apiKey: 'must-drop', headers: { Authorization: 'must-drop' } }]);
  assert(!JSON.stringify(normalized).includes('must-drop'));
  assert.deepEqual(migrationApi.normalizeProtocolBackups(undefined), []);
  assert.deepEqual(migrationApi.normalizeProtocolBackups([{ reason: 'other', protocolId: 'x', body, createdAt: 1 }]), []);
});
await test('v1/v2/v3/v4与备份加载均迁移并持久化；不读用户文件', async () => {
  for (const version of ['v1', 'v2', 'v3', 'v4', 'backup']) {
    memory.clear(); let value = raw();
    if (version === 'v1') value = { image: { baseUrl: provider().baseUrl, apiKey: '', model: 'nano-banana-2.1', protocol: 'custom:old-grsai' }, customProtocols: [protocol()] };
    if (version === 'v2') value = { ...raw(), models: { cards: [{ ...provider(), role: 'image', model: 'nano-banana-2.1', protocol: 'custom:old-grsai' }], defaults: { image: 'grsai' } } };
    memory.set(version === 'backup' ? 'settings.backup.jsonv4' : 'settings.json' + version, value);
    const { useSettings } = await bundle(); await useSettings.getState().init(); await new Promise(resolve => setTimeout(resolve, 0));
    const s = useSettings.getState().settings; assert(s.customProtocols[0].submit.body.includes('{{aspect}}'), version); assert.equal(s.protocolBackups.length, 1, version);
    assert(memory.get('settings.jsonv4')?.protocolBackups?.length === 1, '迁移应落盘：' + version);
  }
});
await test('纯迁移不改设置其余部分或无关协议，normalize只增加迁移字段', async () => {
  const { useSettings } = await bundle(); useSettings.getState().importSettings({ ...raw(), customProtocols: [{ ...protocol(), submit: { ...protocol().submit, body: original.replace('"1:1"', '"{{aspect}}"') } }] });
  const before = structuredClone(useSettings.getState().settings); useSettings.getState().importSettings({ ...before, customProtocols: [protocol()] });
  const after = structuredClone(useSettings.getState().settings); after.customProtocols = before.customProtocols; after.protocolBackups = before.protocolBackups;
  assert.deepEqual(after, before);
});
await test('实际配置导出再次白名单化备份，明文凭据或伪造鉴权头不带出', async () => {
  const api = await bundle("export {exportCfg} from './src/modules/settings/cfgIO'; export {useSettings} from './src/core/stores/settingsStore';");
  api.useSettings.getState().importSettings(raw());
  const s = structuredClone(api.useSettings.getState().settings);
  s.protocolBackups[0].headers = { Authorization: 'must-not-export' };
  s.protocolBackups[0].body = s.protocolBackups[0].body.slice(0, -1) + ',"access_token":"must-not-export"}';
  api.useSettings.setState({ settings: s });
  let blob; const originalCreate = URL.createObjectURL, originalRevoke = URL.revokeObjectURL;
  URL.createObjectURL = value => { blob = value; return 'blob:offline'; }; URL.revokeObjectURL = () => {};
  globalThis.document.createElement = () => ({ click() {} });
  try { await api.exportCfg(true); }
  finally { URL.createObjectURL = originalCreate; URL.revokeObjectURL = originalRevoke; }
  assert(blob, '应实际生成导出文件'); const exported = JSON.parse(await blob.text());
  assert.equal(exported.protocolBackups.length, 1); assert(!JSON.stringify(exported.protocolBackups).includes('must-not-export'));
  assert.equal(exported.protocolBackups[0].protocolId, 'old-grsai'); assert.equal(exported.protocolBackups[0].body.includes('"aspectRatio":"1:1"'), true);
});
const evidence = process.env.MOMO_QA_EVIDENCE ?? path.join(root, 'work/build-cache/grsai/migration');
await mkdir(evidence, { recursive: true }); await writeFile(path.join(evidence, 'results.json'), JSON.stringify({ rows }, null, 2));
if (rows.some(r => r.exitCode)) process.exitCode = 1;
