import assert from 'node:assert/strict';
import { syncQwenImageMode } from '../src/core/comfyQwenInputs.ts';

const make = () => ({
  '4': { class_type: 'Qwen21UnifiedEncode', inputs: { mode: ['13', 1], image_1: ['10', 0] } },
  '13': { class_type: 'Qwen21PEWorkbench', inputs: { task: '文生图' } },
  '10': { class_type: 'LoadImage', inputs: { image: 'ref.png' } },
});
const automatic = make();
syncQwenImageMode(automatic);
assert.equal(automatic['13'].inputs.task, '单图编辑');
const manual = make();
syncQwenImageMode(manual, { '13.task': '单图编辑' });
assert.equal(manual['13'].inputs.task, '单图编辑');
assert.throws(() => syncQwenImageMode(make(), { '13.task': '文生图' }), /手动.*参考图|参考图.*手动/);
console.log('通过：Qwen task 自动随图切换；手动选择可固定，图数不匹配时明确阻止。');
