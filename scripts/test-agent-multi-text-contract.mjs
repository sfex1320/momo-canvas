// 新能力与原文字合同真实衔接，不能只靠执行器桩直接提供原生JSON。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const built = await build({ stdin: { contents: "export * from './src/core/agentRuntime/plan';export {agentTextContract,renderAgentTextCandidate} from './src/core/agentRuntime/content';export {prepareAgentNativeStages} from './src/core/agentRuntime/multiStepNative';", resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'silent' });
const mod = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(mod, mod.exports, require); const api = mod.exports;
const base = kind => ({ id: 'analyze', kind: 'llmText', goal: kind === 'charCard' ? '写角色资料和各素材分析JSON' : '写电商切片分析JSON', data: { op: 'custom', customMode: 'create', custom: kind === 'charCard' ? '输出角色profile和prompts JSON' : '输出product和slides JSON' }, dependsOn: [], inputs: ['source'], agent: 'production', skills: [] });
const raw = {
  charCard: { profile: { name: '小鱼', appearance: ['黑发'], outfit: ['红衣'] }, prompts: { portrait: '红衣角色立绘' } },
  ecomImage: { product: { name: '水杯' }, slides: [{ title: '开场', prompt: '产品正面', entryEdge: '白色', exitEdge: '橙色' }, { title: '细节', prompt: '产品细节', entryEdge: '橙色', exitEdge: '白色' }] },
};
let checks = 0;
for (const kind of ['charCard', 'ecomImage']) {
  const analysis = base(kind), original = analysis.data.custom;
  const plan = api.validateAgentPlan({ summary: '分析后出图', questions: [], assumptions: [], tasks: [analysis, { id: 'draw', kind, goal: '按分析逐项出图', data: kind === 'charCard' ? { deliverables: ['portrait'] } : { sliceCount: 2 }, dependsOn: ['analyze'], inputs: ['source'], agent: 'production', skills: [] }] }, ['source']);
  const textTask = plan.tasks[0], contract = api.agentTextContract(textTask.goal, textTask.data.custom);
  assert.equal(contract.kind, 'text', '原文字合同必须保留可解析的分析JSON'); checks++;
  assert(textTask.data.custom.includes(original), '完整保留原分析要求'); checks++;
  const body = api.renderAgentTextCandidate({ outputKind: 'text', genericTextProtocol: 1, requiredAssetIds: [], environmentSoundAllowed: false }, { artifact: 'text', content: JSON.stringify(raw[kind]), references: [], environmentSoundSources: [] });
  assert.doesNotThrow(() => api.prepareAgentNativeStages(kind, plan.tasks[1].data, [body])); checks++;
  const referenced = api.renderAgentTextCandidate({ outputKind:'text', genericTextProtocol:1, requiredAssetIds:['source-asset'], environmentSoundAllowed:[] }, { artifact:'text', content:JSON.stringify(raw[kind]), references:['source-asset'], environmentSoundSources:[] });
  assert.doesNotThrow(() => api.prepareAgentNativeStages(kind, plan.tasks[1].data, [referenced]), '原程序引用尾注保留时仍可读取正文JSON'); checks++;
  assert.equal(api.validateAgentPlan(plan, ['source']).tasks[0].data.custom, textTask.data.custom, '重载不重复添加格式约束'); checks++;
}
const normal = base('charCard'); const before = api.agentTextContract(normal.goal, normal.data.custom); assert.equal(before.kind, 'character', '普通角色定义合同仍保留'); checks++;
const out = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/multi/text-contract'); await fs.mkdir(out, { recursive: true }); await fs.writeFile(path.join(out, 'summary.json'), JSON.stringify({ checks, realRequests: 0, exitCode: 0 }, null, 2) + '\n');
console.log(`PASS ${checks} 原文字合同与多阶段JSON衔接检查`);
