import assert from 'node:assert/strict';
import { buildModelFileTree, searchModelFiles } from '../src/ui/modelFileTree.ts';

const files = [
  '2.FLUX\\NSFW\\first.safetensors',
  '2.FLUX\\NSFW\\second.safetensors',
  '2.FLUX\\details\\third.safetensors',
  'Qwen\\portrait.safetensors',
  'root.safetensors',
];
const tree = buildModelFileTree(files);
assert.deepEqual(tree.map(item => item.name), ['2.FLUX', 'Qwen', 'root.safetensors']);
assert.deepEqual(tree[0].children.map(item => item.name).sort(), ['NSFW', 'details'].sort());
assert.equal(tree[0].children.find(item => item.name === 'NSFW').children[1].value, '2.FLUX\\NSFW\\second.safetensors');
assert.equal(tree[2].value, 'root.safetensors');
assert.deepEqual(searchModelFiles(files, 'nsfw').map(item => item.value), files.slice(0, 2));
assert.deepEqual(searchModelFiles(files, 'portrait').map(item => item.value), ['Qwen\\portrait.safetensors']);
console.log('通过：模型目录逐级显示，搜索命中完整路径，选择保留 ComfyUI 原始值。');
