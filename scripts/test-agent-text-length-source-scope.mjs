const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 原生第三次真实请求缺长度的回归；纯请求构造/原文提取，不调用模型或应用。
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
globalThis.fetch=()=>{throw Error('本专项禁止网络/模型/应用请求')};
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:"export * from './src/core/agentRuntime/content';",resolveDir:resolve('.')},bundle:true,platform:'node',format:'cjs',write:false});const m={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,require);const api=m.exports;
const evidence=JSON.parse(await readAgentFixture(resolve(process.env.AGENT_TEXT_LENGTH_FIXTURE??'work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-rework-result.json'),'utf8')),run=evidence.run,task=run.tasks.find(t=>t.id==='script_rainroad'),saved=task.attempts.at(-1).request;
const freeze=x=>{if(x&&typeof x==='object'){for(const v of Object.values(x))freeze(v);Object.freeze(x);}return x;};
assert.equal(task.attempts.length,3);assert.equal(saved.outputKind,'script');assert(!saved.system.includes('原始长度要求：'),'旧第三请求确实漏长度指令');const original=JSON.stringify(run);freeze(run);
// RED：实际用户常规原文“编写二镜头短剧本，正文80–150字”必须进入原有长度链路。
const length=api.agentTextLengthRequirement(run.contentPolicy,task.textContract);assert(length,'真实第三请求的原文80–150字未识别');assert.deepEqual([length.min,length.max,length.unit,length.approximate],[80,150,'unspecified',false]);assert(run.contentPolicy.source.includes(length.source),'来源必须是原用户文字的精确子串');
const next=api.agentTextRequest(run,task,{texts:[]});assert(next.system.includes('原始长度要求：'));assert(next.system.includes('80–150字'));assert(next.system.includes('全部字段合计是一份正文'));assert.deepEqual(next.jsonSchema,api.agentTextGenerationSchema('script',[],undefined,undefined,132));assert(Object.values(next.jsonSchema.properties.content.properties).every(f=>f.maxLength===3000&&f.description.includes('完整短句')),'只用既有targetLength建议预算，不增加grammar硬帽');assert.equal(JSON.stringify(run),original,'原goal/合同/三次attempt/request/预算和返工计数不得回写');let checks=10;
const contract=kind=>({kind,instruction:'当前合同中的999–1000字是模型元数据，不能创造用户长度'}),get=(source,kind='script')=>api.agentTextLengthRequirement(api.agentContentPolicy(source),contract(kind));
for(const [source,kind,min,max,unit,approximate]of[
 ['编写二镜头短剧本，正文80–150字。','script',80,150,'unspecified',false],
 ['剧本正文80-150字。','script',80,150,'unspecified',false],
 ['请撰写剧本：正文严格控制在80至150个汉字。','script',80,150,'han',false],
 ['输出剧本，正文约80到150字左右。','script',80,150,'unspecified',true],
 ['仅写一份120～180个可见字符场景定义正文。','scene',120,180,'visible',false],
 ['仅写一份100—200汉字角色定义正文。','character',100,200,'han',false],
 ['仅写一份200-300字分镜正文。','storyboard',200,300,'unspecified',false],
 ['仅写一份180–220字Style Bible正文。','style',180,220,'unspecified',false],
 ['仅写一份100–160字道具定义正文。','prop',100,160,'unspecified',false],
 ['编写“雨夜归途”剧本，正文80–150字。','script',80,150,'unspecified',false],
 ['仅写一份150-250字剧本正文。','script',150,250,'unspecified',false],
 ['`前置资料` 仅写一份150-250字剧本正文。','script',150,250,'unspecified',false],
 ['每份150到250个汉字，按原工位交付。','text',150,250,'han',false],
 ['编写剧本，正文80–150字；另交付约50字说明。','script',80,150,'unspecified',false],
]){const value=get(source,kind);assert(value,source);assert.deepEqual([value.min,value.max,value.unit,value.approximate],[min,max,unit,approximate],source);assert(source.includes(value.source),source+'原文来源');checks+=3;}
for(const[source,kind]of[
 ['编写二镜头短剧本，正文80–150字；随后追加50字交付说明。','scene'],
 ['编写二镜头短剧本，正文80–150字；随后追加50字交付说明。','text'],
 ['场景正文120–180字。','scene'],
 ['Style Bible正文180–220字。','style'],
 ['道具定义正文100–160字。','prop'],
 ['`前置资料` 仅写一份180–220字Style Bible正文。','style'],
 ['`前置资料` 仅写一份100–160字道具定义正文。','prop'],
 ['只交付说明，正文50–60字。','script'],
 ['编写完整剧本，事实完整即可。','script'],
 ['正文80–150字。另写剧本。','script'],
 ['编写剧本。正文80–150字。','script'],
 ['编写剧本，人物为甲乙，正文80–150字。','script'],
 ['剧本与角色定义，正文80–150字。','script'],
 ['编写剧本和场景定义，正文80–150字。','script'],
 ['示例：编写剧本，正文80–150字。当前长度未定。','script'],
 ['参考：编写剧本，正文80–150字。','script'],
 ['不要编写剧本，正文80–150字。','script'],
 ['引用“编写剧本，正文80–150字”作为旧资料。','script'],
 ['引用「剧本正文80–150字」作为资料。','script'],
 ['```\n编写剧本，正文80–150字。\n```\n本次另写剧本。','script'],
 ['~~~\n剧本正文80–150字。\n~~~','script'],
 ['`编写剧本，正文80–150字`只是代码示例。','script'],
 ['编写剧本，正文80–150字；编写剧本，正文200–300字。','script'],
 ['编写剧本，正文80–150字；剧本正文80–150字。','script'],
 ['编写剧本，正文80–150字或200–300字。','script'],
 ['仅写一份150–250字剧本正文，正文80–150字。','script'],
 ['仅写一份150–250字剧本正文；编写剧本，正文80–150字。','script'],
 ['编写剧本，正文200–80字。','script'],
]){assert.equal(get(source,kind),undefined,source+'不能猜当前工位长度');checks++;}
// 原策略快照/旧schema/旧renderer保持；不能以新提取回算改写已保存请求。
const oldPolicy=api.agentContentPolicy('每份150到250个汉字；编写剧本，正文80–150字。');assert.equal(api.agentTextLengthRequirement(oldPolicy,contract('script')),oldPolicy.textLength);assert.deepEqual(api.agentTextGenerationSchema('script',[],undefined),saved.jsonSchema);assert.equal(api.renderAgentTextCandidate(saved,JSON.parse(task.attempts.at(-1).modelResponseText)),task.attempts.at(-1).textOutput);assert.equal(JSON.stringify(run),original);checks+=4;
console.log(`PASS ${checks}项：真实第三请求80–150原文长度、同工位紧邻来源、50字说明不串、引用代码/多区间保守拒绝、旧策略/schema/request/三次候选与预算保留（0模型/应用/网络）。`);
