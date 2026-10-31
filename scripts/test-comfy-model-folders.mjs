import assert from 'node:assert/strict';
import { buildSafeModelRegistrations } from '../src/core/comfyModelFolders.ts';

const file = (relativePath, category) => ({ relativePath, category });
const simple = buildSafeModelRegistrations([{ path: 'G:\\extra', files: [
  file('2.FLUX/NSFW/a.safetensors', 'loras'), file('Qwen/b.safetensors', 'loras'),
] }]);
assert.deepEqual(simple.safe, [{ path: 'G:\\extra', category: 'loras' }]);
assert.equal(simple.skipped, 0);

const mixed = buildSafeModelRegistrations([{ path: 'G:\\mixed', files: [
  file('loras/sub/a.safetensors', 'loras'), file('checkpoints/b.safetensors', 'checkpoints'),
] }]);
assert.deepEqual(mixed.safe, [
  { path: 'G:\\mixed\\loras', category: 'loras' },
  { path: 'G:\\mixed\\checkpoints', category: 'checkpoints' },
]);
assert.equal(mixed.skipped, 0);

const unsafe = buildSafeModelRegistrations([{ path: 'G:\\mixed', files: [
  file('a.safetensors', 'loras'), file('b.safetensors', 'diffusion_models'),
] }]);
assert.equal(unsafe.safe.length, 0);
assert.equal(unsafe.skipped, 2);

const defaultDir = buildSafeModelRegistrations([{ path: 'G:\\ComfyUI\\models\\loras', files: [file('a.safetensors', 'loras')] }], 'G:\\ComfyUI');
assert.equal(defaultDir.safe.length, 0);
const wholeModels = buildSafeModelRegistrations([{ path: 'G:\\ComfyUI\\models', files: [file('loras/sub/a.safetensors', 'loras')] }], 'G:\\ComfyUI');
assert.equal(wholeModels.safe.length, 0);
console.log('通过：按最大同类目录登记并保留子目录层级；混放目录跳过；ComfyUI 自带目录不重复登记。');
