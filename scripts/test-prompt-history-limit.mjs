// 使用真实历史 store，隔离落盘；验证旧数据迁移、收藏和重复使用都遵守最近十条。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const saved = Array.from({ length: 15 }, (_, i) => ({ id: String(i), text: `测试提示词${i}`, ts: i, pin: i === 0 }));
globalThis.__historyQa = { saved, writes: [], seq: 0 };
const dir = await mkdtemp(join(tmpdir(), 'momo-history-'));
try {
  const mocks = {
    '../persist': 'export const loadJSON=async()=>globalThis.__historyQa.saved; export const saveJSON=async(file,key,value)=>{globalThis.__historyQa.writes.push({file,key,value})};',
    '../utils': 'export const uid=()=>"new-"+(++globalThis.__historyQa.seq);',
  };
  const built = await build({ entryPoints: [resolve('src/core/stores/promptHistStore.ts')], bundle: true, platform: 'node', format: 'cjs', write: false, plugins: [{ name: '隔离落盘', setup(b) {
    b.onResolve({ filter: /.*/ }, a => mocks[a.path] ? { path: a.path, namespace: 'mock' } : undefined);
    b.onLoad({ filter: /.*/, namespace: 'mock' }, a => ({ contents: mocks[a.path], loader: 'js' }));
  } }] });
  const file = join(dir, 'store.cjs'); await writeFile(file, built.outputFiles[0].contents);
  const { usePromptHist } = require(file);
  await usePromptHist.getState().init();
  assert.deepEqual(usePromptHist.getState().items.map(i => i.id), ['14','13','12','11','10','9','8','7','6','5']);
  assert.equal(globalThis.__historyQa.writes.find(w => w.file === 'prompt-history-before-limit.json')?.value.length, 15);
  usePromptHist.getState().togglePin('5');
  usePromptHist.getState().record('新增提示词');
  assert.equal(usePromptHist.getState().items.length, 10);
  assert.ok(!usePromptHist.getState().items.some(i => i.id === '5'), '收藏仅置顶，不突破最近十条');
  usePromptHist.getState().record('测试提示词10');
  assert.equal(usePromptHist.getState().items.length, 10);
  assert.equal(usePromptHist.getState().items[0].id, '10');
  assert.equal(usePromptHist.getState().items.filter(i => i.id === '10').length, 1);
  const last = globalThis.__historyQa.writes.at(-1);
  assert.equal(last.file, 'prompt-history.json'); assert.equal(last.value.length, 10);
  console.log('通过：旧历史备份后缩至最近10条，收藏/新增/重复使用及落盘均遵守上限');
} finally { delete globalThis.__historyQa; await rm(dir, { recursive: true, force: true }); }
