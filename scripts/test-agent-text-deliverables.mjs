// 多步文字交付与用途命名：回放真实运行记录，所有执行均为离线纯规则。
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadAgentTestModule } from './qa/agent-test-support.mjs';

const fixturePath = resolve(process.env.MOMO_QA_MULTISTEP_FIXTURE ?? 'work/build-cache/stk-fixtures/multistep-story-run.json');
if (!existsSync(fixturePath)) throw Error(`缺少真实多步故事夹具：${fixturePath}`);
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')), snapshot = JSON.stringify(fixture);
const { validateAgentPlanResources } = await loadAgentTestModule('src/core/agentRuntime/plan.ts');
const { agentTextDeliverableRequirements } = await loadAgentTestModule('src/core/agentRuntime/textDeliverables.ts');
const { agentCanvasTaskTitle, agentTaskDisplayTitle } = await loadAgentTestModule('src/core/agentRuntime/taskDisplayTitle.ts');
const { deriveAgentRunPresentation } = await loadAgentTestModule('src/modules/agent/agentRunPresentation.ts');
const results = [], check = (name, action) => { try { action(); results.push({ name, passed: true }); } catch (error) { results.push({ name, passed: false, error: String(error.stack ?? error) }); } };
const goal = fixture.goalSupervisor.originalUserGoal, tasks = structuredClone(fixture.tasks);
const resources = { skills: [...new Set(tasks.flatMap(t => t.skills))], comfyTemplates: [], userText: goal, imageNodeIds: [] };
const story = { id: 'story_text', kind: 'llmText', goal: '写出恰好三句话的小狗冒险故事正文。', data: { op: 'custom', customMode: 'create', custom: '写一段恰好三句话的小狗冒险故事，完整输出故事正文。' }, dependsOn: ['story'], inputs: [], agent: 'script', skills: [], priority: 90 };
const corrected = [tasks[0], story, ...tasks.slice(1).map(t => ({ ...t, dependsOn: t.dependsOn.map(id => id === 'story' ? 'story_text' : id) }))];
const recognitionCases = [
  ['剧本标题属于剧本字段', '仅写一份二镜头短剧本，正文总长80–150字，必须有标题、人物、分镜一、分镜二，剧本末尾出现“明天见”；随后在下一批追加约50字的真实llmText交付说明。', ['剧本']],
  ['括号内字段不借用剧本前的生成动作', '生成二镜头短剧本（标题、人物、分镜一、分镜二，80–150字，结尾含“明天见”）。', ['剧本']],
  ['海报已经指定的标题不是新文字作品', '海报标题写秋日', []],
  ['设计海报的动作不扩大到画面标题', '请设计海报，标题写“秋日”。', []],
  ['已指定画面标题的包含约束不另立文字作品', '画一张海报，标题要包含“秋日”两个字。', []],
  ['画面宣传语的风格约束不另立文案作品', '画一张海报，宣传语要有感染力。', []],
  ['画面文案的组成约束不另立文案作品', '画一张海报，文案要有标题和三条卖点。', []],
  ['文案的标题和卖点属于同一作品', '文案要有标题和三条卖点', ['文案']],
  ['故事自带标题不新增标题作品', '故事要带标题', ['故事']],
  ['内部标题的风格约束不另立作品', '写一个故事，标题要有趣。', ['故事']],
  ['内部标题的关键词约束不另立作品', '写一篇文章，标题要包含关键词。', ['文章']],
  ['必须写明的标题仍是剧本字段', '写剧本，必须写明标题和人物。', ['剧本']],
  ['画面写上的指定文字不另立标题作品', '画海报，必须写上标题“秋日”。', []],
  ['文章的必填字段不另立作品', '写一篇文章，必须包含标题、简介和正文。', ['文章']],
  ['文章内部简介的组成约束不另立作品', '写一篇文章，简介要包含主题。', ['文章']],
  ['带标题修饰的是故事', '写一个带标题的故事。', ['故事']],
  ['明确先起标题再画海报需要标题作品', '先起一个标题，再画海报', ['标题']],
  ['为海报另写标题仍是明确的文字创作', '为海报写一个标题。', ['标题']],
  ['海报修饰文案不改变明确的写作要求', '写海报文案。', ['文案']],
  ['视频修饰脚本不改变明确的写作要求', '生成视频脚本。', ['剧本']],
  ['新创作的宣传语即使上图也要交付文案', '写一句宣传语放在图上', ['文案']],
  ['故事后另起标题保留两个独立要求', '先写一段故事，再起一个标题。', ['故事', '标题']],
  ['文案后另写简介保留两个独立要求', '写一段文案并另外写一段简介。', ['文案', '简介']],
  ['小狗故事与后续插图保持v原要求', '写一段三句话的小狗冒险故事，然后根据故事画2张插图。', ['故事']],
  ['已有故事配图不要求重写故事', '给已有故事配图。', []],
];
for (const [name, userText, labels] of recognitionCases) check(name, () => {
  assert.deepEqual(agentTextDeliverableRequirements(userText).map(requirement => requirement.label), labels);
});
check('名词开头的整份作品约束保留给交付检查再次识别', () => {
  for (const [userText, label] of [['文案要有标题和三条卖点', '文案'], ['故事要带标题', '故事']]) {
    const requirement = agentTextDeliverableRequirements(userText)[0];
    assert.deepEqual(agentTextDeliverableRequirements(requirement.sourceText).map(row => row.label), [label]);
  }
});
check('真实历史原话只要求剧本，补充执行要点中的标题仍为字段', () => {
  const historical = JSON.parse(readFileSync('work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/semantic-layout-native-source-before-tools.json', 'utf8')).run;
  assert.deepEqual(agentTextDeliverableRequirements(historical.contentPolicy?.source ?? historical.goal).map(requirement => requirement.label), ['剧本']);
});
check('字段约束由一个剧本文案或故事任务完整承接', () => {
  for (const [userText, label] of [['写剧本，必须有标题、人物、分镜一、分镜二。', '剧本'], ['文案要有标题和三条卖点', '文案'], ['故事要带标题', '故事'], ['写海报文案。', '文案'], ['生成视频脚本。', '剧本'], ['写一个故事，标题要有趣。', '故事'], ['写一篇文章，标题要包含关键词。', '文章']]) {
    const output = { ...story, dependsOn: [], goal: `创作${label}`, data: { op: 'custom', customMode: 'create', custom: `完整${label}正文` } };
    assert.throws(() => validateAgentPlanResources({ tasks: [] }, { ...resources, userText }), /成品.*实际产出任务/);
    assert.doesNotThrow(() => validateAgentPlanResources({ tasks: [output] }, { ...resources, userText }));
  }
});
check('先起标题或新写上图宣传语都不能用静态原话冒充', () => {
  for (const [userText, label] of [['先起一个标题，再画海报', '标题'], ['写一句宣传语放在图上', '文案']]) {
    assert.throws(() => validateAgentPlanResources({ tasks: [tasks[0]] }, { ...resources, userText }), /成品.*实际产出任务/);
    const output = { ...story, dependsOn: [], goal: `创作${label}`, data: { op: 'custom', customMode: 'create', custom: `写出${label}正文` } };
    assert.doesNotThrow(() => validateAgentPlanResources({ tasks: [output] }, { ...resources, userText }));
  }
});
const record = { id: 'independent_record', kind: 'note', goal: '记录独立来源索引', data: { text: '来源索引仅供查阅。' }, dependsOn: [], inputs: [], agent: 'production', skills: [] };
const legacyResources = { ...resources, existingRun: fixture, historicalTaskIds: tasks.map(task => task.id) };
check('旧计划原本缺故事，追加无关任务不追溯拒绝整单', () => {
  assert.doesNotThrow(() => validateAgentPlanResources({ tasks: [...tasks, record] }, legacyResources));
  assert.doesNotThrow(() => validateAgentPlanResources({ tasks: [record] }, legacyResources));
  assert.doesNotThrow(() => validateAgentPlanResources({ tasks: [...tasks, record] }, { ...resources, historicalTaskIds: tasks.map(task => task.id) }));
  assert.doesNotThrow(() => validateAgentPlanResources({ tasks: [record] }, { ...resources, existingRun: fixture }));
});
check('追加的是依故事取材的插图时仍拒绝缺少故事的旧计划', () => {
  const image = { ...tasks.find(task => task.kind === 'imageGen'), id: 'new_story_image' };
  assert.throws(() => validateAgentPlanResources({ tasks: [...tasks, image] }, legacyResources), /故事.*成品.*实际产出任务/);
  assert.throws(() => validateAgentPlanResources({ tasks: [image] }, legacyResources), /故事.*成品.*实际产出任务/);
});
check('追加明确写故事的静态任务仍不能代替真实成品', () => {
  const staticStory = { ...record, goal: '写一段三句话的小狗冒险故事' };
  assert.throws(() => validateAgentPlanResources({ tasks: [staticStory] }, legacyResources), /故事.*成品.*实际产出任务/);
});
check('原来未接故事的旧插图不阻断无关追加，新插图仍须接线', () => {
  const oldTasks = [tasks[0], story, ...tasks.slice(1)];
  const incremental = { ...resources, existingRun: { ...fixture, tasks: oldTasks }, historicalTaskIds: oldTasks.map(task => task.id) };
  assert.doesNotThrow(() => validateAgentPlanResources({ tasks: [...oldTasks, record] }, incremental));
  const image = { ...tasks.find(task => task.kind === 'imageGen'), id: 'new_disconnected_image' };
  assert.throws(() => validateAgentPlanResources({ tasks: [image] }, incremental), /故事.*(?:取材|依赖|下游)|(?:插图|媒体).*故事/);
  assert.doesNotThrow(() => validateAgentPlanResources({ tasks: [{ ...image, dependsOn: ['story_text'] }] }, incremental));
});
check('真实五任务计划缺三句故事成品，进入原规划纠正回路', () => assert.throws(() => validateAgentPlanResources({ tasks }, resources), /故事.*(?:成品|正文|llmText)|文字成品.*故事/));
check('新增story_text并让下游从故事取材后通过', () => assert.doesNotThrow(() => validateAgentPlanResources({ tasks: corrected }, resources)));
check('历史模式不改写真实已保存计划', () => assert.doesNotThrow(() => validateAgentPlanResources({ tasks }, { ...resources, mode: 'historical' })));
check('插图需求提及现有故事，不强加额外文字生成', () => assert.doesNotThrow(() => validateAgentPlanResources({ tasks }, { ...resources, userText: '根据已有故事画2张不同场景的插图，画质用低档。' })));
check('明确否定或引用中的写故事不扩大范围', () => {
  for (const userText of ['不用写故事，根据已有故事画2张插图。', '用户以前说“写三句话的故事”，这次只画2张插图。', 'Do not write a story, draw two illustrations only.']) assert.doesNotThrow(() => validateAgentPlanResources({ tasks }, { ...resources, userText }));
});
check('只把产物名字改为故事，指令仍提炼画面描述，不能冒充故事成品', () => {
  const disguised = tasks.map(t => t.id === 'forest_prompt' ? { ...t, goal: '故事' } : t);
  assert.throws(() => validateAgentPlanResources({ tasks: disguised }, resources), /故事.*(?:成品|正文|llmText)|文字成品.*故事/);
});
check('普通文字成品覆盖文案剧本诗标题，描述关键词不能冒充产出', () => {
  for (const label of ['文案', '剧本', '诗', '标题', '歌词', '文章', '短文', '简介']) {
    const userText = `请写一段小狗冒险${label}，然后画一张插图。`, output = { ...story, goal: `写出小狗冒险${label}正文`, data: { ...story.data, custom: `请创作小狗冒险${label}，只输出${label}正文。` } };
    assert.throws(() => validateAgentPlanResources({ tasks }, { ...resources, userText }), /文字成品|正文|llmText/);
    assert.doesNotThrow(() => validateAgentPlanResources({ tasks: [tasks[0], output, ...tasks.slice(1)] }, { ...resources, userText }));
  }
});
check('任务叫故事但实际指令只写广告文案，不能冒充故事成品', () => {
  const fake={...story,goal:'故事',data:{op:'custom',customMode:'create',custom:'写一句商品广告文案'}};
  assert.throws(()=>validateAgentPlanResources({tasks:[fake]},resources),/故事.*(?:成品|正文)/);
});
check('简短完整剧本标题和合同仍是实际文字成品', () => {
  const full={...story,goal:'完整剧本',data:{op:'custom',custom:'完整剧本',customMode:'create'},dependsOn:[]};
  assert.doesNotThrow(()=>validateAgentPlanResources({tasks:[full]},{...resources,userText:'写剧本'}));
});
check('多轮追加可以复用本任务已生成故事，不重复要求新故事', () => {
  const adoptedStory = { ...story, status: 'succeeded', attempts: [{ id: 'story-attempt', status: 'done', textOutput: '清晨，小狗进入森林。午后，它帮助小兔渡过小溪。傍晚，它带着新的友谊回家。' }] };
  const existingRun = { ...fixture, tasks: [tasks[0], adoptedStory] };
  assert.doesNotThrow(() => validateAgentPlanResources({ tasks: corrected.slice(2) }, { ...resources, existingRun, historicalTaskIds: ['story', 'story_text'] }));
  assert.throws(() => validateAgentPlanResources({ tasks: tasks.slice(1) }, { ...resources, existingRun, historicalTaskIds: ['story', 'story_text'] }), /故事.*(?:取材|依赖|下游)|(?:插图|媒体).*故事/, '已有故事不会让仍仅读原话的坏连线自动合格');
});
check('五个真实任务按输出用途命名，任务卡复用画布短名', () => {
  const context = { tasks, originalGoal: goal }, expected = ['原话', '画面描述 1', '插图 1', '画面描述 2', '插图 2'];
  const canvas = tasks.map(t => agentCanvasTaskTitle(t, undefined, context));
  assert.deepEqual(canvas, expected);
  assert.deepEqual(tasks.map(t => agentTaskDisplayTitle(t, {}, context)), expected);
  assert(canvas.every(title => Array.from(title).length <= 16));
  const presentation = deriveAgentRunPresentation(fixture, { boardId: fixture.boardId, nodes: [] });
  assert.deepEqual(presentation.plan.map(t => t.title), expected);
  for (const result of presentation.results) assert.equal(result.title, expected[tasks.findIndex(t => t.id === result.taskId)]);
});
check('真正故事即使被插图消费仍命名故事', () => {
  const context = { tasks: corrected, originalGoal: goal };
  assert.equal(agentCanvasTaskTitle(story, undefined, context), '故事');
});
check('明确要求根据故事配图时，媒体必须依赖实际故事成品', () => {
  const disconnected = [tasks[0], story, ...tasks.slice(1)];
  assert.throws(() => validateAgentPlanResources({ tasks: disconnected }, resources), /故事.*(?:取材|依赖|下游)|(?:插图|媒体).*故事/);
  assert.doesNotThrow(() => validateAgentPlanResources({ tasks: corrected }, resources));
});
check('仅通过第一张图片间接连到故事不等于第二张实际读取故事', () => {
  const imageOnly = corrected.map(task => task.id === 'creek_image' ? { ...task, dependsOn: ['forest_image'] } : task);
  assert.throws(() => validateAgentPlanResources({ tasks: imageOnly }, resources), /故事.*(?:取材|依赖|下游)|(?:插图|媒体).*故事/);
});
check('独立Logo不被故事取材关系扩大约束', () => {
  const logo = { id: 'independent_logo', kind: 'imageGen', goal: '设计一个独立的抽象Logo', data: { prompt: '蓝绿色几何圆环构成的简洁抽象标志' }, dependsOn: [], inputs: [], agent: 'production', skills: [] };
  assert.doesNotThrow(() => validateAgentPlanResources({ tasks: [...corrected, logo] }, { ...resources, userText: goal + '再设计一个独立的Logo。' }));
});
check('补答明确新增写作要求时也参与同一规划校验', () => {
  const base = { ...resources, userText: '画2张不同场景的小狗插图。', requirementTexts: ['请先写一段三句话故事，然后根据故事画插图。'] };
  assert.throws(() => validateAgentPlanResources({ tasks }, base), /故事.*(?:成品|正文|llmText)|文字成品.*故事/);
  assert.doesNotThrow(() => validateAgentPlanResources({ tasks: corrected }, base));
});
check('明确包含故事正文与分镜描述的JSON成品仍命名故事', () => {
  const combined = JSON.parse(readFileSync('scripts/qa/fixtures/agent-canvas-clean.json', 'utf8'));
  const body = combined.tasks.find(task => task.id === 'story');
  assert.equal(agentCanvasTaskTitle(body, undefined, { tasks: combined.tasks, originalGoal: combined.goal }), '故事');
});
check('只读回放不改变真实记录', () => assert.equal(JSON.stringify(fixture), snapshot));
const report = { fixture: fixturePath, passed: results.filter(r => r.passed).length, failed: results.filter(r => !r.passed).length, results, externalCalls: 0 };
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk3-v/evidence/text-deliverables'); mkdirSync(evidence, { recursive: true });
writeFileSync(resolve(evidence, 'text-deliverables.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
if (report.failed) process.exitCode = 1;
