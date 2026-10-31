import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { comfyWidgetMeta } from '../src/core/comfyWidgetMeta.ts';

// 新版 COMBO 丢失 options 会使比例重新退成文本框；这里使用实际 Qwen 2.1 的声明形状。
const info = {
  Qwen21Canvas: { input: { required: {
    aspect_ratio: ['COMBO', { display_name: '比例', default: '16:9', multiselect: false, options: ['1:1', '4:3', '3:4', '3:2', '2:3', '16:9', '9:16', '跟随参考图1'] }],
    alignment: ['COMBO', { display_name: '对齐倍数', options: ['8', '16', '32'] }],
    custom_width: ['INT', { display_name: '自定义宽', min: 256, max: 4096, step: 8, tooltip: '仅在“自定义宽高”档生效，此时覆盖比例选项。' }],
  } } },
  Legacy: { input: { required: {
    mode: [['normal', 'fast'], { tooltip: '选择执行方式' }],
    numeric: [[0, 0.5, 2], {}],
    flag: [[false, true], {}],
    custom: [['normal', 5, false, null, {}, []], {}],
  }, optional: {
    strength: ['FLOAT', { display: 'slider', min: 0, max: 1, step: 0.05, display_name: '强度' }],
    prompt: ['STRING', { multiline: true, display_name: '提示词' }],
    enabled: ['BOOLEAN', { display_name: '启用' }],
    model: ['MODEL', { tooltip: '模型连接' }],
    invalid: ['FLOAT', { min: '0', max: Infinity, step: -1 }],
  } } },
  ObjectForm: { input: { required: {
    count: { type: 'INT', options: { min: 1, max: 10, step: 1, display_name: '数量' } },
  } } },
};

assert.deepEqual(comfyWidgetMeta(info, 'Qwen21Canvas', 'aspect_ratio'), {
  options: ['1:1', '4:3', '3:4', '3:2', '2:3', '16:9', '9:16', '跟随参考图1'], displayName: '比例', widget: 'combo',
});
assert.deepEqual(comfyWidgetMeta(info, 'Qwen21Canvas', 'custom_width'), {
  displayName: '自定义宽', tooltip: '仅在“自定义宽高”档生效，此时覆盖比例选项。', min: 256, max: 4096, step: 8, widget: 'number',
});
assert.deepEqual(comfyWidgetMeta(info, 'Legacy', 'mode'), { options: ['normal', 'fast'], tooltip: '选择执行方式', widget: 'combo' });
assert.deepEqual(comfyWidgetMeta(info, 'Legacy', 'numeric')?.options, [0, 0.5, 2]);
assert.deepEqual(comfyWidgetMeta(info, 'Legacy', 'flag')?.options, [false, true]);
assert.deepEqual(comfyWidgetMeta(info, 'Legacy', 'custom')?.options, ['normal', 5, false]);
assert.deepEqual(comfyWidgetMeta(info, 'Legacy', 'strength'), { displayName: '强度', min: 0, max: 1, step: 0.05, widget: 'slider' });
assert.deepEqual(comfyWidgetMeta(info, 'Legacy', 'prompt'), { displayName: '提示词', widget: 'text', multiline: true });
assert.deepEqual(comfyWidgetMeta(info, 'Legacy', 'enabled'), { displayName: '启用', widget: 'toggle' });
assert.deepEqual(comfyWidgetMeta(info, 'Legacy', 'model'), { tooltip: '模型连接' });
assert.deepEqual(comfyWidgetMeta(info, 'Legacy', 'invalid'), { widget: 'number' });
assert.deepEqual(comfyWidgetMeta(info, 'ObjectForm', 'count'), { displayName: '数量', min: 1, max: 10, step: 1, widget: 'number' });
assert.equal(comfyWidgetMeta(null, 'Qwen21Canvas', 'aspect_ratio'), undefined);
assert.equal(comfyWidgetMeta(info, 'Missing', 'mode'), undefined);
assert.equal(comfyWidgetMeta(info, 'Legacy', 'Missing'), undefined);
assert.deepEqual(info.Legacy.input.required.numeric[0], [0, 0.5, 2]);

// 调用真实模板构建器验证保存结果；只构建参数，不初始化持久配置或调用网络。
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const built = await build({ entryPoints: ['src/modules/comfy/templateIO.ts'], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
const module = { exports: {} };
new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require);
const { paramsFromExpose, packTemplates, templatesFromJson, autoExposeMap } = module.exports;
const loraAuto = autoExposeMap([
  { nodeId: '14', nodeTitle: '加载 LoRA', classType: 'LoraLoaderModelOnly', input: 'lora_name', value: 'sample.safetensors', kind: 'text' },
  { nodeId: '14', nodeTitle: '加载 LoRA', classType: 'LoraLoaderModelOnly', input: 'strength_model', value: 1, kind: 'number' },
]);
assert.deepEqual(Object.keys(loraAuto), ['14.lora_name', '14.strength_model']);
const workflow = { '9': { class_type: 'Qwen21Canvas', inputs: { aspect_ratio: '2:3', custom_width: 1920 }, _meta: { title: '画幅设置' } } };
const expose = { '9.aspect_ratio': { label: '画幅设置 · aspect_ratio', kind: 'text' }, '9.custom_width': { label: '我的输出宽度', kind: 'number' } };
const saved = paramsFromExpose(workflow, expose, info);
assert.equal(saved[0].label, '画幅设置 · 比例');
assert.equal(saved[0].classType, 'Qwen21Canvas');
assert.deepEqual(saved[0].options, ['1:1', '4:3', '3:4', '3:2', '2:3', '16:9', '9:16', '跟随参考图1']);
assert.equal(saved[1].label, '我的输出宽度');
assert.equal(saved[1].step, 8);
assert.equal(saved[1].value, 1920);
const offline = paramsFromExpose(workflow, expose, null, saved);
assert.deepEqual(offline[0].options, saved[0].options);
assert.equal(offline[1].max, 4096);
assert.equal(offline[1].label, '我的输出宽度');
const changedType = { '9': { ...workflow['9'], class_type: 'DifferentCanvas' } };
const changed = paramsFromExpose(changedType, expose, null, saved);
assert.equal(changed[0].options, undefined);
assert.equal(changed[1].step, undefined);
const restored = templatesFromJson(JSON.parse(packTemplates([{ id: 'meta-test', name: '参数缓存', workflow, params: saved, createdAt: 1 }])));
assert.deepEqual(restored[0].params, saved);
assert.equal(workflow['9'].inputs.aspect_ratio, '2:3');
console.log('通过：ComfyUI 新旧控件、中文名称、原值保留、约束、滑块、模板存储、离线缓存和类型变化失效。');
