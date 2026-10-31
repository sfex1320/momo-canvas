// 验证真实计划校验与语义签名，不调用模型或生成服务。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const dir = await mkdtemp(join(tmpdir(), 'momo-canvas-task-'));
try {
  const result = await build({ entryPoints: [resolve('src/core/canvasTask/plan.ts')], bundle: true, platform: 'node', format: 'cjs', write: false });
  const file = join(dir, 'plan.cjs'); await writeFile(file, result.outputFiles[0].contents);
  const { semanticSignature, validateBranchPlan, assertPlanContext, planImageSpec } = require(file);
  assert.deepEqual(planImageSpec('横屏 2K'), { aspect: '16:9', resolution: '2K', width: 2048, height: 1152 });
  assert.equal(planImageSpec('竖屏 9:16 4K').height, 4096);
  const source = { id: 'product', type: 'image', position: { x: 0, y: 0 }, data: { src: 'product.png', status: 'done' } };
  const snapshot = { boardId: 'board-a', signatures: { product: semanticSignature(source, []) } };
  const raw = { summary: '三个广告方向', nodes: [], edges: [], branches: [] };
  for (let i = 1; i <= 3; i++) {
    raw.nodes.push({ ref: 'p'+i, kind: 'prompt', note: '提示词'+i, data: { text: '真实产品广告方向'+i } }, { ref: 'g'+i, kind: 'imageGen', note: '方案'+i, data: { prompt: '', count: 1 } });
    raw.edges.push({ from: 'p'+i, to: 'g'+i, port: 'text' }, { from: 'source', to: 'g'+i, port: 'image' });
    raw.branches.push({ id: 'b'+i, title: '方向'+i, promptRef: 'p'+i, outputRef: 'g'+i });
  }
  const plan = validateBranchPlan(raw);
  assert.equal(plan.nodes.length, 6); assert.equal(plan.edges.length, 6);
  for (const mutate of [
    p => p.nodes.push(p.nodes[0]),
    p => p.edges[0].from = 'missing',
    p => p.edges.pop(),
    p => p.edges.push({ from: 'g1', to: 'p1', port: 'image' }),
    p => p.nodes[1].data.count = 4,
    p => p.nodes[1].data.modelId = 'untrusted',
    p => p.nodes[0].data.text = '',
    p => p.branches[1].outputRef = 'g1',
  ]) { const p = structuredClone(raw); mutate(p); assert.throws(() => validateBranchPlan(p)); }
  assert.doesNotThrow(() => assertPlanContext(snapshot, 'board-a', [{ ...source, selected: true, position: { x: 99, y: 87 } }], []));
  assert.throws(() => assertPlanContext(snapshot, 'board-b', [source], []), /画布/);
  assert.throws(() => assertPlanContext(snapshot, 'board-a', [], []), /不存在/);
  assert.throws(() => assertPlanContext(snapshot, 'board-a', [{ ...source, data: { ...source.data, src: 'new.png' } }], []), /变化/);
  assert.throws(() => assertPlanContext(snapshot, 'board-a', [source], [{ source: 'other', target: 'product' }]), /变化/);
  const generated = { ...source, type: 'imageGen', data: { prompt: '广告', modelId: 'a', results: ['a.png', 'b.png'], picked: 0, status: 'done' } };
  assert.notEqual(semanticSignature(generated, []), semanticSignature({ ...generated, data: { ...generated.data, picked: 1 } }, []));
  assert.equal(semanticSignature(generated, []), semanticSignature({ ...generated, data: { ...generated.data, progress: '已完成', error: undefined, rev: 8 } }, []));
  console.log('通过：三分支严格校验、缺失与重复引用、缺输入、环、白名单、画布隔离、布局稳定与素材变更冲突。');
} finally { await rm(dir, { recursive: true, force: true }); }
