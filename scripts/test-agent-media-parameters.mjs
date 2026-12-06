// 真实多步记录的离线提示词回放；不请求模型、不读取运行中的应用。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const fixturePath = resolve(process.env.MOMO_QA_MULTISTEP_FIXTURE ?? 'work/build-cache/stk-fixtures/multistep-story-run.json');
if (!existsSync(fixturePath)) throw Error(`缺少真实故事插图记录：${fixturePath}`);
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')), originalFixture = structuredClone(fixture);
const bundled = await build({ stdin: { contents: "export * from './src/core/agentRuntime/mediaText';export * from './src/core/agentRuntime/mediaPromptExecution';export {agentTextRequest} from './src/core/agentRuntime/content';export {MEDIA_PROMPT_RULES} from './src/core/mediaPromptRules';", resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'silent' });
const module = { exports: {} }; new Function('module', 'exports', 'require', bundled.outputFiles[0].text)(module, module.exports, require);
const api = module.exports, results = [];
const check = (name, action) => { try { action(); results.push({ name, passed: true }); } catch (error) { results.push({ name, passed: false, error: error.stack }); } };
const creek = fixture.tasks.find(task => task.id === 'creek_prompt'), originalText = creek.attempts.at(-1).textOutput;

check('真实溪流正文的低档画质只在媒体提交副本剥除，并保留参数来源', () => {
  assert(originalText.includes('低档画质'));
  const cleaned = api.cleanAgentMediaText(originalText);
  assert(!cleaned.body.includes('低档画质'));
  assert(cleaned.body.includes('金毛幼犬豆豆戴着红围巾')); assert(cleaned.body.includes('温暖水彩儿童绘本风'));
  assert(cleaned.metadata.parameters.includes('低档画质'));
  assert.equal(api.agentMediaPrompt({ prompt: '' }, [originalText], { cleanText: true }), cleaned.body);
  assert.equal(api.agentMediaPrompt({ prompt: '' }, [originalText]), originalText, '普通画布继续读取原文');
  assert.equal(creek.attempts.at(-1).textOutput, originalText, '节点显示正文逐字保持');
});

check('中文和英文的明确画质、尺寸、分辨率和模型参数不进入画面', () => {
  const phrases = ['低档画质', '高质量档位', '画质用低档', '质量：high', '分辨率4K', '尺寸：1024×1024', '模型：gpt-image-2.6-flare', '高清', '4K', 'quality=low', 'resolution=2048x2048', 'size: 1024x1024', 'model=gpt-image-2.6-flare'];
  for (const phrase of phrases) {
    const cleaned = api.cleanAgentMediaText(`小狗站在溪流圆石上，${phrase}，温暖水彩风，无文字、无水印。`);
    assert.equal(cleaned.body, '小狗站在溪流圆石上，温暖水彩风，无文字、无水印。', phrase);
    assert(cleaned.metadata.parameters?.some(value => value.includes(phrase)), `需保存实际被剥除的参数：${phrase}`);
  }
});

check('画面中的物体、颜色、数目、台词和真实产品名称完整保留', () => {
  for (const text of ['两只小狗站在4K电视旁，屏幕播放森林画面。', '小狗举起写着“4K”的木牌，红围巾飘起。', '森林里一高一低的石阶，低矮灌木，明亮高光。', '狗狗对伙伴说：“模型名是我给玩具起的名字。”']) {
    assert.equal(api.cleanAgentMediaText(text).body, text, text);
  }
});

check('严格执行仅改提交副本，参数元数据入账，普通信号及结束后的请求不受影响', () => {
  const signal = new AbortController().signal, stop = api.registerAgentMediaPromptExecution('media-parameter-test', { kind: 'imageGen', cleanText: true });
  try {
    api.bindAgentMediaPromptSignal('media-parameter-test', signal);
    const request = { prompt: originalText, signal }, prepared = api.normalizeAgentMediaRequest(request);
    assert(!prepared.prompt.includes('低档画质')); assert.equal(request.prompt, originalText);
    assert(stop.metadata.some(value => value.parameters?.includes('低档画质')));
    assert.equal(api.normalizeAgentMediaRequest({ ...prepared }).prompt, prepared.prompt, '重复准备不重复清洗');
    const ordinary = { prompt: originalText, signal: new AbortController().signal };
    assert.equal(api.normalizeAgentMediaRequest(ordinary), ordinary);
  } finally { stop(); }
  const after = { prompt: originalText, signal }; assert.equal(api.normalizeAgentMediaRequest(after), after);
  const editSignal = new AbortController().signal, stopEdit = api.registerAgentMediaPromptExecution('media-parameter-edit', { kind: 'imageGen', cleanText: true, operation: 'edit' });
  try { api.bindAgentMediaPromptSignal('media-parameter-edit', editSignal); assert.equal(api.normalizeAgentMediaRequest({ prompt: '把木牌上的字改成“4K高清”', signal: editSignal }).prompt, '把木牌上的字改成“4K高清”'); }
  finally { stopEdit(); }
});

check('H3字段顺序、声音与正文关系保持，尺寸参数只从画面句剥除', () => {
  const original = 'subject_definitions: dog\nsummary: wave\nretention_analysis: keep dog\ndetailed_description: dog waves, quality=low, 4K\noverall_soundscape: wind\nnon_diegetic_music: N/A';
  const cleaned = api.cleanAgentMediaText(original);
  assert.equal(cleaned.body, 'subject_definitions: dog\nsummary: wave\nretention_analysis: keep dog\ndetailed_description: dog waves\noverall_soundscape: wind\nnon_diegetic_music: N/A');
  assert.equal(api.agentMediaPrompt({ prompt: '' }, [original]), original);
});

check('为两幅插图编写描述的实际文字请求带共同画面规则，真实故事请求不附加该限制', () => {
  const fresh = structuredClone(fixture);
  for (const task of fresh.tasks) { task.attempts = []; task.quality = []; }
  for (const id of ['forest_prompt', 'creek_prompt']) {
    const task = fresh.tasks.find(value => value.id === id), request = api.agentTextRequest(fresh, task, { texts: ['小狗进入森林。它帮助小兔渡溪。它们一起回家。'] });
    assert(request.system.includes(api.MEDIA_PROMPT_RULES), id);
    assert.match(request.system, /画质|质量档位/); assert.match(request.system, /尺寸|分辨率/);
    assert.equal(JSON.parse(request.user).currentContract, task.textContract.instruction, '不篡改冻结的创作合同');
  }
  const story = { ...structuredClone(fresh.tasks.find(task => task.id === 'forest_prompt')), id: 'story_text', goal: '写三句话的小狗冒险故事', data: { op: 'custom', custom: '写三句话的小狗冒险故事。' }, textContract: { kind: 'text', instruction: '写三句话的小狗冒险故事。' } };
  fresh.tasks.push(story); fresh.tasks.find(task => task.id === 'forest_prompt').dependsOn = [story.id];
  const request = api.agentTextRequest(fresh, story, { texts: [fixture.goal] });
  assert(!request.system.includes(api.MEDIA_PROMPT_RULES), '故事本身是成品，即使供图片取材也不限定成画面提示词');
});

check('真实运行记录的节点、合同、候选与原回包保持逐字不变', () => assert.deepEqual(fixture, originalFixture));
const report = { passed: results.filter(value => value.passed).length, failed: results.filter(value => !value.passed).length, fixture: fixturePath, actualModelRequests: 0, actualAppCalls: 0, results };
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk3-v/evidence/media-parameters'); mkdirSync(evidence, { recursive: true });
writeFileSync(resolve(evidence, 'media-parameters.json'), JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify(report)); if (report.failed) process.exitCode = 1;
