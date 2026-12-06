// 只验证真实纯规则，不初始化设置或访问模型。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const bundled = await build({ stdin: { contents: "export * from './src/core/mediaPromptRules';", resolveDir: resolve('.') }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
const module = { exports: {} }; new Function('module', 'exports', 'require', bundled.outputFiles[0].text)(module, module.exports, require);
const { validateMediaPrompt, MEDIA_PROMPT_RULES } = module.exports;
const results = [], check = (name, fn) => { try { fn(); results.push({ name, passed: true }); } catch (error) { results.push({ name, passed: false, error: String(error.stack) }); } };
const valid = (text, options) => assert.deepEqual(validateMediaPrompt(text, options), [], text);
const invalid = (text, pattern, options) => { const issues = validateMediaPrompt(text, options); assert(issues.length > 0, text); assert(issues.some(issue => pattern.test(issue)), JSON.stringify(issues)); };

check('规则是简短可复用的规划说明', () => { assert.equal(typeof MEDIA_PROMPT_RULES, 'string'); assert(MEDIA_PROMPT_RULES.length < 500); assert.match(MEDIA_PROMPT_RULES, /600/); assert.match(MEDIA_PROMPT_RULES, /1200/); });
check('空词保留上游，非文本拒绝', () => { for (const text of ['', '  ', undefined, null]) valid(text); invalid(13, /文字/); });
check('画面描述与合理负向词可通过', () => {
  for (const text of ['一只毛茸茸的小狗在柔和窗光下歪头微笑，淡蓝背景。', '无文字、无水印，完整保留狗耳和尾巴。', '城市规划沙盘的俯视照片，预算报告摊在桌上。', '路边牌子写着“禁止停车”，雨夜霓虹倒映在水面。', 'A puppy with soft fur and a blue scarf, no text, no watermark.']) valid(text);
});
for (const [name, text, pattern] of [
  ['预算', '一只小狗，预算10元', /预算|费用/],
  ['预算字段', '预算；一只小狗', /预算|费用/],
  ['规划字段', '规划：一只小狗', /内部|流程/],
  ['费用', '费用不超过10元，白色小狗', /预算|费用/],
  ['请求次数', '最多请求次数8次；白色小狗', /次数|调用/],
  ['重试', '失败重试1次，白色小狗', /重试/],
  ['超时', '超时600000，白色小狗', /超时|时间/],
  ['毫秒', '白色小狗，等待300毫秒', /毫秒|时间/],
  ['节点编号', '沿用节点ID n_abcdef 的小狗', /编号|标识/],
  ['n前缀', '参考 n_photo123，白色小狗', /编号|标识/],
  ['agent前缀', '参考 agent_abc123，白色小狗', /编号|标识/],
  ['runId', '白色小狗 runId=xyz', /编号|标识/],
  ['assetId', '白色小狗 assetId=photo', /编号|标识/],
  ['modelId', '白色小狗 modelId=p::gpt-image', /编号|标识|模型/],
  ['模型与质量', 'gpt-image-2.6-flare quality=high 画一只狗', /模型|参数/],
  ['模型与尺寸', 'nano-banana size=1024x1024 白色小狗', /模型|参数/],
  ['流程约束', '不得重试或更换模型，一只小狗', /流程|重试/],
  ['核验约束', '照片尚待读取核验，不得声称已经查看', /流程/],
  ['Agent', 'Agent补充执行要点：画一只小狗', /内部|流程/],
  ['总控', '总控确认后生成小狗', /内部|流程/],
  ['规划', '本节点模型规划内容：画一只小狗', /内部|流程/],
]) check(`拒绝${name}`, () => invalid(text, pattern));
check('可识别调用方提供的实际模型名', () => invalid('用 ModelFoo 生成小狗，quality=high', /模型|参数/, { modelNames: ['ModelFoo'] }));
check('不同内部问题分别返回，说明为中文且不抛异常', () => { const issues = validateMediaPrompt('预算10元；重试一次；runId=abc；超时300毫秒'); assert(issues.length >= 4); assert(issues.every(issue => typeof issue === 'string' && /[\u4e00-\u9fff]/u.test(issue))); });
check('单张与视频600字边界', () => { for (const kind of ['image', 'video']) { valid('景'.repeat(600), { kind }); invalid('景'.repeat(601), /600/, { kind }); } });
check('模板1200字边界', () => { valid('景'.repeat(1200), { kind: 'template' }); invalid('景'.repeat(1201), /1200/, { kind: 'template' }); });
check('字符按Unicode码点计算，表情不算两字', () => { valid('🐶'.repeat(600)); invalid('🐶'.repeat(601), /600/); });
check('本地配字不要求模型画字', () => {
  for (const text of ['画面顶部写上中文“你好呀”', '每格添加文字：开心', '带有中文短句的小狗贴纸', 'Render the caption text: Hello', 'A puppy with the words HELLO above its head']) invalid(text, /配字|文字/, { localCaption: true });
  for (const text of ['无文字的小狗，背景留白。', '不要画文字和水印，保留完整主体。', 'A puppy without text or lettering.', 'Text-free puppy illustration.', '空白对话框，红色背景。']) valid(text, { localCaption: true });
  valid('画面顶部写上中文“你好呀”');
});
const report = { passed: results.filter(result => result.passed).length, failed: results.filter(result => !result.passed).length, results, externalCalls: 0 };
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk2-a2/evidence/media-prompt-rules'); mkdirSync(evidence, { recursive: true });
writeFileSync(resolve(evidence, 'media-prompt-rules.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report)); if (report.failed) process.exitCode = 1;
