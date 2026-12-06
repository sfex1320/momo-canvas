/** 本地编辑收录：执行真实 assetStore，仅替换文件、画布与界面边界。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite'))('esbuild');
const dir = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/ux-d/asset-dedup');
await mkdir(dir, { recursive: true });
const h = globalThis.__assetDedupHarness = {
  serial: 0, writes: [], deleted: [], failures: new Set(),
  sources: new Map([['data:first', [1, 2, 3]], ['blob:same', [1, 2, 3]], ['https://local/same', [1, 2, 3]], ['data:changed', [1, 2, 4]]]),
  board: { activeId: 'board-a', nodes: [], boards: {} },
};
const stubs = {
  '../persist': 'export const loadJSON=async()=>undefined,saveJSON=async()=>{};',
  '../utils': 'const h=globalThis.__assetDedupHarness;export const uid=()=>"asset-"+(++h.serial),errMsg=e=>String(e),hashDataUrl=s=>"legacy:"+s,isTauri=false,sanitizeFilename=s=>s,dataUrlToBytes=()=>new Uint8Array();',
  '../services/assetFiles': `const h=globalThis.__assetDedupHarness;
export const fetchBytes=async src=>{await Promise.resolve();await h.onFetch?.();if(h.failures.has(src))throw Error('测试读取失败');return{bytes:new Uint8Array(h.sources.get(src)),mime:'image/png'};};
export const storeAssetFile=async bytes=>{await new Promise(r=>setTimeout(r,2));const path='stored:'+h.writes.length;h.writes.push({path,bytes:[...bytes]});return{path,size:bytes.length,width:1,height:1};};
export const deleteAssetFile=async path=>h.deleted.push(path),extFromMime=()=> 'png',kindFromExt=()=> 'image',mimeFromExt=()=> 'image/png',sniffExt=()=> 'png';
export const assetToBlobUrl=()=>{},assetsDir=()=>{},controlledImageAssetId=()=>{},makeImageThumb=()=>{},makeVideoThumb=()=>{};`,
  './uiStore': 'export const toast=()=>{};',
  './boardStore': 'export const useBoard={getState:()=>globalThis.__assetDedupHarness.board};',
  '../mockProviderPolicy': 'export const isMockModelKey=()=>false;',
  '../eagleSyncEngine': 'export const queueEaglePush=()=>{};',
};
const result = await build({ entryPoints: ['src/core/stores/assetStore.ts'], bundle: true, write: false, platform: 'node', format: 'cjs', plugins: [{ name: '编辑收录边界替身', setup(b) {
  b.onResolve({ filter: /.*/ }, a => stubs[a.path] ? { path: a.path, namespace: 'stub' } : undefined);
  b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: stubs[a.path], loader: 'js' }));
} }] });
const module = { exports: {} };
new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, require);
const store = module.exports.useAssets;
const input = (src, extra = {}) => ({ src, kind: 'image', model: '裁剪', prompt: '原图 · 裁剪', boardId: 'board-a', deduplicate: true, ...extra });
const checks = [];
async function test(name, fn) { try { store.setState({ items: [], trash: [], folders: [] }); h.writes.length = 0; h.deleted.length = 0; h.failures.clear(); h.onFetch = undefined; await fn(); checks.push({ name, pass: true }); console.log('PASS ' + name); } catch (e) { checks.push({ name, pass: false, error: e.stack }); console.error('FAIL ' + name + ': ' + e.message); } }
await test('相同真实字节跨 data/blob/http 地址只收录一次', async () => {
  const a = await store.getState().collect(input('data:first'));
  const b = await store.getState().collect(input('blob:same'));
  const c = await store.getState().collect(input('https://local/same'));
  assert.equal(a.id, b.id); assert.equal(a.id, c.id); assert.equal(store.getState().items.length, 1); assert.equal(h.writes.length, 1);
  assert.match(a.contentHash, /^[a-f0-9]{64}$/); assert.equal(a.model, '裁剪'); assert.equal(a.prompt, '原图 · 裁剪');
});
await test('并发同字节编辑收录保持一份文件及条目', async () => {
  const items = await Promise.all(Array.from({ length: 8 }, (_, i) => store.getState().collect(input(i % 2 ? 'blob:same' : 'data:first'))));
  assert.equal(new Set(items.map(x => x.id)).size, 1); assert.equal(h.writes.length, 1); assert.equal(store.getState().items.length, 1);
});
await test('相同字节不同宫格槽各保留，重做复用同槽，变更字节原位替换', async () => {
  const group = slot => ({ groupId: 'grid-source', groupSlot: slot, groupLabel: '宫格切分 1×2', groupCover: slot === 'tile-r1c1' });
  const a = await store.getState().collect(input('data:first', { group: group('tile-r1c1') }));
  const b = await store.getState().collect(input('blob:same', { group: group('tile-r1c2') }));
  assert.notEqual(a.id, b.id); assert.equal(store.getState().items.length, 2);
  const redo = await store.getState().collect(input('https://local/same', { group: group('tile-r1c2') }));
  assert.equal(redo.id, b.id); assert.equal(h.writes.length, 2);
  const changed = await store.getState().collect(input('data:changed', { group: group('tile-r1c2') }));
  assert.notEqual(changed.id, b.id); assert.equal(store.getState().items.length, 2); assert.deepEqual(h.deleted, [b.path]); assert.equal(a.groupCover, true);
});
await test('普通生成仍保留同字节新版本，不受本地去重影响', async () => {
  const a = await store.getState().collect(input('data:first', { deduplicate: false }));
  const b = await store.getState().collect(input('data:first', { deduplicate: false }));
  assert.notEqual(a.id, b.id); assert.equal(h.writes.length, 2);
});
await test('同槽去重刷新分组名与封面，保留旧标签且不增加文件', async () => {
  const group = slot => ({ groupId: 'storyboard', groupSlot: slot, groupLabel: '原分镜组', groupCover: slot === 'tile-1' });
  const a = await store.getState().collect(input('data:first', { group: group('tile-1') }));
  const b = await store.getState().collect(input('data:changed', { group: group('tile-2') }));
  const moved = await store.getState().collect(input('data:changed', { model: '新操作标签', prompt: '新来源标签', group: { ...group('tile-2'), groupLabel: '重新排序的分镜组', groupCover: true } }));
  assert.equal(moved.id, b.id); assert.equal(moved.groupLabel, '重新排序的分镜组'); assert.equal(moved.groupCover, true);
  assert.equal(moved.model, b.model); assert.equal(moved.prompt, b.prompt); assert.equal(h.writes.length, 2);
  assert.deepEqual(store.getState().items.filter(x => x.groupCover).map(x => x.id), [b.id]);
  assert.equal(store.getState().items.find(x => x.id === a.id).groupCover, false);
});
await test('同字节不同资产类型不互相去重', async () => {
  const a = await store.getState().collect(input('data:first', { kind: 'image' }));
  const b = await store.getState().collect(input('blob:same', { kind: 'vector' }));
  assert.notEqual(a.id, b.id); assert.equal(b.kind, 'vector'); assert.equal(h.writes.length, 2);
});
await test('新字节替换为另一槽封面时清除同组旧封面', async () => {
  const group = (slot, cover) => ({ groupId: 'changed-storyboard', groupSlot: slot, groupLabel: '分镜组', groupCover: cover });
  const a = await store.getState().collect(input('data:first', { group: group('tile-1', true) }));
  const b = await store.getState().collect(input('data:first', { group: group('tile-2', false) }));
  const replacement = await store.getState().collect(input('data:changed', { group: group('tile-2', true) }));
  assert.notEqual(replacement.id, b.id); assert.equal(store.getState().items.length, 2);
  assert.deepEqual(store.getState().items.filter(x => x.groupCover).map(x => x.id), [replacement.id]);
  assert.equal(store.getState().items.find(x => x.id === a.id).groupCover, false); assert.deepEqual(h.deleted, [b.path]);
});
await test('相同组 ID 和槽位跨画布独立替换与设置封面', async () => {
  const group = { groupId: 'shared-caller-group', groupSlot: 'tile-1', groupCover: true };
  const a = await store.getState().collect(input('data:first', { group }));
  const b = await store.getState().collect(input('blob:same', { group, boardId: 'board-b' }));
  assert.equal(store.getState().items.length, 2); assert.equal(h.deleted.length, 0);
  const changed = await store.getState().collect(input('data:changed', { group, boardId: 'board-b' }));
  assert.equal(store.getState().items.length, 2); assert.ok(store.getState().items.some(x => x.id === a.id && x.groupCover));
  assert.ok(store.getState().items.some(x => x.id === changed.id && x.groupCover)); assert.deepEqual(h.deleted, [b.path]);
});
await test('不同画布保持来源，收录失败释放排队且返回 null', async () => {
  const a = await store.getState().collect(input('data:first'));
  const b = await store.getState().collect(input('blob:same', { boardId: 'board-b' }));
  assert.notEqual(a.id, b.id); assert.equal(b.boardId, 'board-b');
  h.failures.add('data:broken');
  assert.equal(await store.getState().collect(input('data:broken')), null);
  assert.ok(await store.getState().collect(input('data:changed')));
});
await test('带所有权守卫的并发编辑同样去重，读取中失去所有权不写文件或索引', async () => {
  const guard = { assertCurrent() {} };
  const items = await Promise.all(Array.from({ length: 4 }, () => store.getState().collect(input('data:first'), guard)));
  assert.equal(new Set(items.map(x => x.id)).size, 1); assert.equal(h.writes.length, 1);
  let current = true;
  h.onFetch = () => { current = false; };
  await assert.rejects(store.getState().collect(input('data:changed'), { assertCurrent() { if (!current) throw Error('来源已变化'); } }), /来源已变化/);
  assert.equal(h.writes.length, 1); assert.equal(store.getState().items.length, 1);
  h.onFetch = undefined;
  assert.ok(await store.getState().collect(input('data:changed'), guard));
});
await writeFile(path.join(dir, 'results.json'), JSON.stringify({ checks }, null, 2));
process.exitCode = checks.some(c => !c.pass) ? 1 : 0;
