// 关键词只按肯定要求展开；否定费用与提醒语不能吞掉真正的动作。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const built = await build({ stdin: { contents: "export * from './src/core/agentRuntime/capabilityDemand';", resolveDir: resolve('.') }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
const module = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require);
const api = module.exports, results = [];
const check = (name, fn) => { try { fn(); results.push({ name, passed: true }); } catch (error) { results.push({ name, passed: false, error: error.stack }); } };
const selected = text => api.selectAgentCapabilityKinds({ originalGoal: text });

for (const negation of ['不', '不要', '不用', '无需', '禁止', '不得', '避免', '别']) {
  for (const [word, kind] of [['裁切', 'imageEdit'], ['局部重绘', 'imageEdit'], ['抠图', 'imageEdit'], ['转矢量', 'vectorize'], ['生成音频', 'audioGen']]) {
    check(`${negation}${word}不展开`, () => assert(!selected(`${negation}${word}`).includes(kind)));
  }
}
for (const [text, kind] of [
  ['裁切原图', 'imageEdit'], ['请抠图', 'imageEdit'], ['局部重绘', 'imageEdit'], ['把原图转矢量', 'vectorize'],
  ['请生成音频', 'audioGen'], ['不要付费的本地放大到4K', 'enhanceLocal'], ['无需额外付费，放大到4K', 'enhanceLocal'],
  ['不要忘记裁切', 'imageEdit'], ['别忘了抠图', 'imageEdit'], ['不裁切但要放大到4K', 'enhanceLocal'],
  ['把不透明图片放大到4K', 'enhanceLocal'], ['裁切不同尺寸的照片', 'imageEdit'],
  ['不用抠图，另请裁切', 'imageEdit'], ['不要裁剪；请把第二张裁剪成方图', 'imageEdit'],
]) check(`肯定动作：${text}`, () => assert(selected(text).includes(kind)));
for (const text of ['不裁切、不重绘，只用本地放大到4K', '不要使用裁剪或抠图', '不得自动进行局部重绘', '无需抠图，只需排版']) {
  check(`排除编辑：${text}`, () => assert(!selected(text).includes('imageEdit')));
}
check('否定放大不能由同句4K重新展开', () => assert(!selected('不要放大到4K').includes('enhanceLocal')));
check('明确登记的种类与已存在任务不受否定过滤', () => {
  assert(api.selectAgentCapabilityKinds({ originalGoal: '不抠图', tasks: [{ kind: 'imageEdit' }] }).includes('imageEdit'));
  assert(api.selectAgentCapabilityKinds({ originalGoal: '不抠图', requirements: [{ taskKind: 'imageEdit' }] }).includes('imageEdit'));
  assert(api.selectAgentCapabilityKinds({ originalGoal: '不抠图', tools: [{ tool: 'goal.read_capability', status: 'done', args: { kind: 'imageEdit' }, result: { kind: 'done', data: { kind: 'imageEdit' } } }] }).includes('imageEdit'));
});
const catalog = [{ id: 'canvas.arrange', risk: 'write', description: '整理画布', inputSchema: { type: 'object' } }, { id: 'director.segment_status', risk: 'read', description: '查看分镜', inputSchema: { type: 'object' } }];
for (const [text, full] of [['不要排版', false], ['禁止整理整个画布', false], ['无需排版，只用本地放大', false], ['不要排版，但请整理整个画布', true], ['请排版', true]]) check(`工具说明肯定命中：${text}`, () => {
  const view = api.projectAgentCapabilityContext({ originalGoal: text, capabilityCatalog: catalog });
  assert.equal(view._momoCapabilityView.fullTools.includes('canvas.arrange'), full);
});
check('规则表可逐项复用且重复匹配不改变正则状态', () => {
  const rule = api.AGENT_CAPABILITY_KEYWORDS.find(rule => rule.kinds.includes('imageEdit'));
  const before = rule.pattern.lastIndex;
  assert(rule.pattern.test('裁剪')); assert.deepEqual(selected('裁剪'), selected('裁剪'));
  assert.equal(rule.pattern.lastIndex, before);
});
const report = { passed: results.filter(r => r.passed).length, failed: results.filter(r => !r.passed).length, results, externalCalls: 0 };
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/p19-ctx/planreq-capability'); mkdirSync(evidence, { recursive: true });
writeFileSync(resolve(evidence, 'summary.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ passed: report.passed, failed: report.failed, results: results.filter(r => !r.passed) }, null, 2));
if (report.failed) process.exitCode = 1;
