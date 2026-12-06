import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { loadAgentTestModule } from './qa/agent-test-support.mjs';

// 真实文本展示、成果投影和节点组件；只替换节点外部宿主，不请求模型。
const require = createRequire(resolve('package.json'));
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
const { agentTextDisplayText } = await loadAgentTestModule('src/core/canvasTask/textContract.ts');
assert.equal(typeof agentTextDisplayText, 'function', '结构化结果应提供与执行无关的正文展示');
const story = '清晨，小狗豆豆在森林里遇见一只迷路的小松鼠。它们一起越过溪流，找到了发光的橡树。夕阳下，豆豆把新朋友送回家，也带回了一段勇敢的回忆。';
const raw = JSON.stringify({ story, shots: [{ prompt: '清晨森林相遇：豆豆和小松鼠站在苔藓石旁。' }, { prompt: '溪边渡河：豆豆托着小松鼠踏上木桥。' }] });
const rendered = agentTextDisplayText(raw);
assert(rendered.includes(story));
assert(rendered.includes('清晨森林相遇：豆豆和小松鼠站在苔藓石旁。'));
assert(rendered.includes('溪边渡河：豆豆托着小松鼠踏上木桥。'));
assert.doesNotMatch(rendered, /[{}]|"story"|"shots"|"prompt"/u);
assert.match(rendered, /1\./u);
assert.match(rendered, /2\./u);

const prose = '正文中的“引号”、"英文引号" 和 {花括号} 都是内容。\n  保留缩进与空格';
assert.equal(agentTextDisplayText(prose), prose, '普通正文必须逐字保留');
assert.equal(agentTextDisplayText('{"story":'), '{"story":', '流式或损坏JSON不能猜测补齐');
assert.equal(agentTextDisplayText(undefined), undefined, '尚未运行的文本节点没有结果，必须原样返回而不是让画布渲染失败');
assert.equal(agentTextDisplayText('说明\n' + raw), '说明\n' + raw, '不能从正文中抽取JSON丢掉其余内容');
assert.equal(agentTextDisplayText('```json\n' + raw + '\n```'), rendered);
const punctuation = agentTextDisplayText(JSON.stringify({ text: prose }));
assert(punctuation.includes(prose), '字符串叶子的引号、花括号、缩进不属于JSON标点');
const values = agentTextDisplayText(JSON.stringify({ level: 0, enabled: false, optional: null, blank: '', object: {}, list: [], nested: [{ title: '条目', tags: ['甲', '乙'], visible: true }] }));
for (const text of ['level：0', 'enabled：否', 'optional：空值', 'blank：空文本', 'object：空对象', 'list：空列表', '标题：条目', '甲', '乙', 'visible：是']) assert(values.includes(text), '不能丢掉字段或有意义空值：' + text);
const unknown = agentTextDisplayText(JSON.stringify({ custom_field: { another: ['正文', 123] } }));
for (const text of ['custom_field', 'another', '正文', '123']) assert(unknown.includes(text));
const legacy = '# 文字作品\n\n' + JSON.stringify({ variants: [{ width: 1024, height: 1024 }] });
assert.equal(agentTextDisplayText(legacy), legacy, '已渲染的正文与设计协议内容不得重新解析或改写');

const { deriveAgentRunPresentation } = await loadAgentTestModule('src/modules/agent/agentRunPresentation.ts');
const task = { id: 'story', nodeId: 'story-node', kind: 'llmText', goal: '产出恰好三句话的故事，并提供与正文一致的两条绘图场景描述。', data: { op: 'custom', customMode: 'create' }, dependsOn: [], inputs: [], skills: [], agent: 'production', status: 'succeeded', quality: [], attempts: [{ id: 'story-attempt', status: 'done', textOutput: raw, assetIds: [], startedAt: 1, finishedAt: 2 }], outputAssetIds: [] };
const node = { id: task.nodeId, type: 'llmText', position: { x: 0, y: 0 }, data: { status: 'done', op: 'custom', customMode: 'create', custom: '', result: raw } };
const run = { id: 'readable-run', boardId: 'readable-board', revision: 1, status: 'succeeded', tasks: [task], events: [], questions: [] };
const before = structuredClone({ run, node });
const view = deriveAgentRunPresentation(run, { boardId: run.boardId, nodes: [node] });
assert.equal(view.results[0].text, rendered);
assert.equal(view.results[0].rawText, raw, '详细记录保留未改写的原文');
assert.equal(view.results[0].available, true);
assert.deepEqual({ run, node }, before, '可读展示不写回节点和原任务');
node.data.result = '用户修改了原文';
assert.equal(deriveAgentRunPresentation(run, { boardId: run.boardId, nodes: [node] }).results[0].available, false, '来源核对仍比较原始文本');
node.data.result = raw;

globalThis.__readableNodeHost = { updates: [] };
const stubs = {
  '../NodeShell': 'import {jsx} from "react/jsx-runtime";export const NodeShell=p=>jsx("section",{children:p.children});export const PortIn=()=>null;export const PortOut=()=>null;',
  '../../../ui/ModelPicker': 'export const ModelPicker=()=>null;',
  '../../../ui/kit': 'export const OptGrid=()=>null;',
  '../../../core/stores/boardStore': 'export const useBoard=f=>f({updateData:(...args)=>globalThis.__readableNodeHost.updates.push(args)});',
  '../../../core/runner': 'export const isCaptionOp=()=>false;export const runFlow=()=>{throw Error("展示不得执行任务")};',
};
const built = await build({ entryPoints: [resolve('src/modules/canvas/nodes/LlmTextNode.tsx')], bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic', external: ['react', 'react/jsx-runtime'], plugins: [{ name: '只隔离节点宿主', setup(b) { b.onResolve({ filter: /.*/ }, args => Object.hasOwn(stubs, args.path) ? { path: args.path, namespace: 'host' } : undefined); b.onLoad({ filter: /.*/, namespace: 'host' }, args => ({ contents: stubs[args.path], loader: 'js' })); } }] });
const module = { exports: {} };
new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require);
const html = renderToStaticMarkup(React.createElement(module.exports.LlmTextNode, { id: node.id, data: node.data, selected: false }));
assert(html.includes(story), '真实节点结果显示正文');
assert(!html.includes('&quot;story&quot;'), '节点不直接显示JSON字段');
assert.match(html, /readonly=""/iu, '结构化结果的展示副本不可写回JSON');
assert.deepEqual(globalThis.__readableNodeHost.updates, []);
assert.equal(node.data.result, raw);
const plainHtml = renderToStaticMarkup(React.createElement(module.exports.LlmTextNode, { id: node.id, data: { ...node.data, result: '普通可编辑正文' }, selected: false }));
assert(plainHtml.includes('普通可编辑正文'));
assert.doesNotMatch(plainHtml, /readonly=""/iu, '普通结果保留原编辑方式');
// 是否 Agent 落图节点只看真实节点编号格式（agent_任务_子任务），节点组件不读取运行时状态。
const manualHtml=renderToStaticMarkup(React.createElement(module.exports.LlmTextNode,{id:node.id,data:{...node.data,custom:'内部要求：输出JSON story/shots'},selected:false}));
assert(manualHtml.includes('处理（读取上游文本）'),'普通文本节点保留原工作控件');
const ownedHtml=renderToStaticMarkup(React.createElement(module.exports.LlmTextNode,{id:'agent_readableRun01_story',data:{...node.data,custom:'内部要求：输出JSON story/shots'},selected:false}));
assert(ownedHtml.includes(story));assert(!ownedHtml.includes('内部要求'));assert(!ownedHtml.includes('编辑提示词'));assert(!ownedHtml.includes('处理（读取上游文本）'),'Agent节点工作控件留在任务流程里');

const out = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk3-n2/evidence/readable-text');
await mkdir(out, { recursive: true });
await writeFile(join(out, 'summary.json'), JSON.stringify({ passed: true, checks: ['完整JSON递归排版', '普通正文和叶子标点保持', '空值和未知字段保持', '成果原文来源核对', '真实节点只读结构化展示'], rendered }, null, 2));
console.log('PASS agent readable text: formatter, presentation, actual LlmTextNode');
