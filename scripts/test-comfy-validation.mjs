import assert from 'node:assert/strict';
import { randomComfySeed, comfySubmitError } from '../src/core/services/comfyValidation.ts';
const info = { SeedVR2VideoUpscaler: { input: { required: { seed: ['INT', { min: 0, max: 4294967295 }] } } } };
for (const r of [0, 0.5, 0.9999999999999999]) {
  const seed = randomComfySeed(info, 'SeedVR2VideoUpscaler', 'seed', () => r);
  assert.ok(Number.isInteger(seed) && seed >= 0 && seed <= 4294967295);
}
assert.equal(randomComfySeed(null, '未知', 'seed', () => 0.9999999999999999), 4294967295);
assert.equal(randomComfySeed({ X: { input: { optional: { seed: ['INT', { min: 4, max: 12, step: 4 }] } } } }, 'X', 'seed', () => 0.99), 12);
const text = comfySubmitError(400, JSON.stringify({node_errors: {'128': {class_type:'SeedVR2VideoUpscaler',errors:[{type:'value_bigger_than_max',extra_info:{input_name:'seed',received_value:95840117812489,input_config:['INT',{max:4294967295}]}}]}}}));
assert.match(text, /#128 SeedVR2VideoUpscaler · seed/);
assert.match(text, /超过上限 4294967295/);
console.log('ComfyUI 种子范围与错误摘要通过');
