// 仅在内存执行真实规划与资源校验；不读取用户图片，不调用模型或放大算法。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const bundled = await build({ stdin: { contents: "export * from './src/core/agentRuntime/plan';", resolveDir: resolve('.') }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'silent' });
const mod = { exports: {} }; new Function('module', 'exports', 'require', bundled.outputFiles[0].text)(mod, mod.exports, require);
const { validateAgentPlan, validateAgentPlanResources } = mod.exports;
const task = (data, id = 'upscale', input = 'source') => ({ id, kind: 'enhanceLocal', data, goal: '处理图片', dependsOn: [], inputs: [input], agent: 'production', skills: [] });
const base = { skills: [], comfyTemplates: [], imageNodeIds: ['source'], imageSizes: { source: { w: 849, h: 849 } } };
const plan = (tasks, options = {}) => validateAgentPlan({ summary: '放大目标检查', assumptions: [], questions: [], tasks }, ['source', 'second'], options);
const validate = (data, userText, extra = {}) => validateAgentPlanResources(plan([task(data)]), { ...base, userText, ...extra });
const results = [];
async function check(name, fn) { try { await fn(); results.push({ name, passed: true }); } catch (error) { results.push({ name, passed: false, error: String(error.stack ?? error) }); } }
const targetError = /用户要求.*4K.*target\s*:\s*["']4k["']/;
await check('VOSR本地超分原话保持所选方式且仍核对目标像素', () => {
  const ready = { vosr: { available: true } };
  assert.doesNotThrow(() => validate({ target: '4k', engine: 'vosr' }, '用 VOSR 2.0 本地超分把原图放大到4K', ready));
  assert.throws(() => validate({ target: '4k', engine: 'local' }, '用 VOSR 2.0 本地超分把原图放大到4K'), /VOSR.*engine.*vosr/);
  assert.throws(() => validate({ factor: 2, engine: 'vosr' }, '用VOSR把图片放大到4K', ready), targetError);
  assert.doesNotThrow(() => validate({ target: '4k', engine: 'local' }, '不要VOSR，只用本地把原图放大到4K'));
  assert.doesNotThrow(() => validate({ target: '4k', engine: 'local' }, '不使用VOSR，把原图用本地放大到4K'));
});
await check('同一句双图分别指定VOSR和本地时，方式不跨来源传播', () => {
  const tasks = [task({ target: '4k', engine: 'vosr' }), task({ target: '8k', engine: 'local' }, 'secondUpscale', 'second')];
  const resources = { ...base, imageNodeIds: ['source', 'second'], imageSizes: { ...base.imageSizes, second: { w: 500, h: 400 } }, vosr: { available: true }, userText: '第一张用VOSR本地超分到4K，第二张用本地放大到8K' };
  assert.doesNotThrow(() => validateAgentPlanResources(plan(tasks), resources));
  assert.throws(() => validateAgentPlanResources(plan([tasks[0], { ...tasks[1], data: { target: '8k', engine: 'vosr' } }]), resources), /本地.*engine.*local/);
  assert.doesNotThrow(() => validateAgentPlanResources(plan(tasks), { ...resources, userText: '第一张用VOSR放大到4K，第二张放大到8K' }));
  assert.doesNotThrow(() => validate({ target: '4k', engine: 'local' }, '视频用VOSR放大到4K，图片放大到4K'));
});
await check('849实际源图factor1.02不能代替用户的4K目标', () => assert.throws(() => validate({ factor: 1.02, engine: 'local' }, '请把已有线稿用免费本地放大到4K，只用本地放大，不要付费。'), targetError));
await check('target4k与足够倍率都达到3840', () => { assert.doesNotThrow(() => validate({ target: '4k' }, '把线稿放大到4K')); assert.doesNotThrow(() => validate({ factor: 3840 / 849 }, '把线稿放大到4K')); });
await check('倍率四舍五入后仍小于3840就拒绝', () => assert.throws(() => validate({ factor: 3839 / 849 }, '把线稿放大到4K'), targetError));
for (const [label, target, rejected] of [['8K', '8k', '4k'], ['16K', '16k', '8k']]) await check(`${label}使用真实长边映射`, () => { assert.throws(() => validate({ target: rejected }, `图片放大到${label}`), new RegExp(`用户要求.*${label}`)); assert.doesNotThrow(() => validate({ target }, `图片放大到${label}`)); });
await check('长边N像素目标拒绝不足计划', () => { assert.throws(() => validate({ target: '4k' }, '把图片放大，长边至少6000像素'), /用户要求.*6000/); assert.doesNotThrow(() => validate({ target: { longEdge: 6000 } }, '把图片放大，长边至少6000像素')); });
await check('英文pixel与全角数字保持目标含义', () => { assert.throws(() => validate({ target: '4k' }, 'upscale image to a long edge of 6000 pixels'), /6000/); assert.throws(() => validate({ factor: 2 }, '图片放大到４Ｋ'), targetError); });
await check('N倍按实际源图计算', () => { assert.throws(() => validate({ factor: 2 }, '同一张图片放大4倍'), /用户要求.*4倍/); assert.doesNotThrow(() => validate({ factor: 4 }, '同一张图片放大4倍')); assert.doesNotThrow(() => validate({ target: '4k' }, '同一张图片放大4倍')); });
await check('倍数要求不能用未知源图猜测target', () => assert.throws(() => validate({ target: '4k' }, '把图片放大4倍', { imageSizes: {} }), /实际.*源图尺寸|源图.*实际.*尺寸/));
await check('像素要求下倍率缺实际源尺寸就给target纠正提示', () => assert.throws(() => validate({ factor: 5 }, '图片放大到4K', { imageSizes: {} }), targetError));
await check('像素要求的显式target可独立比较', () => assert.doesNotThrow(() => validate({ target: '4k' }, '图片放大到4K', { imageSizes: {} })));
await check('登记的原始要求也进入确定性约束', () => assert.throws(() => validate({ factor: 1.02 }, '处理图片并整理画布', { requirementTexts: ['将原图放大到4K'] }), targetError));
await check('模型task.goal不能自造用户目标', () => { const p = plan([{ ...task({ factor: 2 }), goal: '图片放大到16K' }]); assert.doesNotThrow(() => validateAgentPlanResources(p, { ...base, userText: '请稍微放大图片' })); });
await check('无分辨率要求保持原倍率行为', () => assert.doesNotThrow(() => validate({ factor: 2 }, '请放大图片')));
await check('否定8K不污染当前4K目标', () => { assert.doesNotThrow(() => validate({ target: '4k' }, '不要放大到8K，请把图片放大到4K')); assert.throws(() => validate({ factor: 2 }, '不要放大到8K，请把图片放大到4K'), targetError); });
await check('否定放大要求不触发目标', () => assert.doesNotThrow(() => validate({ factor: 2 }, '不要把图片放大到8K，只整理画布')));
await check('视频4K与图片2倍分开解释', () => assert.doesNotThrow(() => validate({ factor: 2 }, '把视频放大到4K；图片只放大2倍')));
await check('视频封面与截图属于图片放大', () => { assert.throws(() => validate({ factor: 2 }, '把视频封面图放大到4K'), targetError); assert.throws(() => validate({ factor: 2 }, '把视频截图放大到4K'), targetError); });
await check('原图生成后的视频目标不约束图片放大', () => assert.doesNotThrow(() => validate({ factor: 2 }, '从原图生成视频并放大到4K；图片放大2倍')));
await check('中文倍数与不低于像素的目标同样生效', () => { assert.throws(() => validate({ factor: 2 }, '把图片放大四倍'), /用户要求.*4倍/); assert.throws(() => validate({ target: '4k' }, '图片放大，长边不低于6000像素'), /6000/); });
await check('提醒不要忘记不等于否定放大', () => assert.throws(() => validate({ factor: 2 }, '别忘记把图片放大到4K'), targetError));
await check('原图已有4K不是要求达到的目标', () => assert.doesNotThrow(() => validate({ factor: 2 }, '原图是4K，请放大2倍')));
await check('多源按原话节点ID分别约束', () => {
  const p = plan([task({ target: '4k' }, 'upscale', 'source'), task({ factor: 2 }, 'upscaleSecond', 'second')]);
  const resources = { ...base, imageNodeIds: ['source', 'second'], imageSizes: { ...base.imageSizes, second: { w: 500, h: 400 } }, userText: 'source放大到4K；second放大2倍' };
  assert.doesNotThrow(() => validateAgentPlanResources(p, resources));
  p.tasks[0].data = { factor: 2 }; assert.throws(() => validateAgentPlanResources(p, resources), targetError);
});
await check('多源按第N张顺序分别约束', () => {
  const p = plan([task({ target: '4k' }), task({ factor: 2 }, 'upscaleSecond', 'second')]);
  assert.doesNotThrow(() => validateAgentPlanResources(p, { ...base, imageNodeIds: ['source', 'second'], imageSizes: { ...base.imageSizes, second: { w: 500, h: 400 } }, userText: '第一张图片放大到4K；第二张图片放大2倍' }));
});
await check('相同目标对同源多个放大任务都生效', () => {
  const p = plan([task({ target: '4k' }), task({ factor: 2 }, 'upscaleSecond')]);
  assert.throws(() => validateAgentPlanResources(p, { ...base, userText: '把同一张图片放大到4K' }), targetError);
});
await check('历史资源读取不按新目标重新判无效', () => {
  const p = plan([task({ factor: 1 })], { mode: 'historical' });
  assert.doesNotThrow(() => validateAgentPlanResources(p, { ...base, userText: '图片放大到4K', mode: 'historical' }));
});
await check('历史任务跳过新要求但新增任务仍严格', () => {
  const p = plan([task({ factor: 1 }), task({ factor: 1.02 }, 'newUpscale')], { historicalTaskIds: ['upscale'] });
  assert.throws(() => validateAgentPlanResources(p, { ...base, userText: '图片放大到4K', historicalTaskIds: ['upscale'] }), targetError);
});
await check('上游计划声明的像素不能冒充实际源尺寸，须读到像素或使用明确target', () => {
  // 该用例没有已有图片：检验生成后的放大不能信任请求尺寸；已有唯一原图的绑定另有覆盖。
  const generatedResources = { ...base, imageNodeIds: [], requirementImageNodeIds: [], imageSizes: {} };
  const image = { id: 'generated', kind: 'imageGen', data: { prompt: '线稿', width: 1024, height: 512 }, goal: '画线稿', dependsOn: [], inputs: [], agent: 'production', skills: [] };
  const p = plan([image, { ...task({ factor: 2 }), inputs: [], dependsOn: ['generated'] }]);
  assert.throws(() => validateAgentPlanResources(p, { ...generatedResources, userText: '图片放大到4K' }), targetError);
  p.tasks[1].data = { factor: 4 }; assert.throws(() => validateAgentPlanResources(p, { ...generatedResources, userText: '图片放大到4K' }), /实际源图尺寸/);
  assert.doesNotThrow(() => validateAgentPlanResources(p, { ...generatedResources, imageSizes: { generated: { w: 1024, h: 512 } }, userText: '图片放大到4K' }));
  p.tasks[1].data = { target: '4k' }; assert.doesNotThrow(() => validateAgentPlanResources(p, { ...generatedResources, userText: '图片放大到4K' }));
});
await check('第N张依照冻结来源顺序，不受模型排列任务次序影响', () => {
  const p = plan([task({ factor: 2 }, 'upscaleSecond', 'second'), task({ target: '4k' })]);
  const resources = { ...base, imageNodeIds: ['second', 'source'], requirementImageNodeIds: ['source', 'second'], imageSizes: { ...base.imageSizes, second: { w: 500, h: 400 } }, userText: '第一张图片放大到4K；第二张图片放大2倍' };
  assert.doesNotThrow(() => validateAgentPlanResources(p, resources));
  p.tasks[1].data = { factor: 2 }; assert.throws(() => validateAgentPlanResources(p, resources), targetError);
});
await check('追加引用已完成任务的实际尺寸可以验证倍数，低于4K仍拒绝', () => {
  const draft = { tasks: [{ ...task({ target: '4k' }), inputs: [], dependsOn: ['completedImage'] }] };
  const resources = { skills: [], comfyTemplates: [], imageNodeIds: ['completedImage'], imageSizes: { completedImage: { w: 849, h: 849 } }, userText: '把图片放大4倍' };
  assert.doesNotThrow(() => validateAgentPlanResources(draft, resources));
  draft.tasks[0].data = { factor: 1.02 }; assert.throws(() => validateAgentPlanResources(draft, { ...resources, userText: '把图片放大到4K' }), targetError);
});
const failed = results.filter(r => !r.passed), report = { passed: results.length - failed.length, failed: failed.length, results, externalCalls: 0 };
if (process.env.MOMO_QA_EVIDENCE) { mkdirSync(process.env.MOMO_QA_EVIDENCE, { recursive: true }); writeFileSync(resolve(process.env.MOMO_QA_EVIDENCE, 'summary.json'), JSON.stringify(report, null, 2)); }
for (const failure of failed) console.error(`FAIL ${failure.name}\n${failure.error}`);
console.log(`${failed.length ? 'FAIL' : 'PASS'} ${report.passed}/${results.length} ctx enhance requirements; model/network/GPU calls=0`);
if (failed.length) process.exitCode = 1;
