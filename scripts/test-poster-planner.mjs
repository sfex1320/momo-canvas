import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const models=[{id:'a',role:'chat',name:'甲',model:'MiniMax-M3',protocol:'openai',baseUrl:'https://example.test/a',apiKey:'secret'},{id:'b',role:'chat',name:'乙',model:'k3',protocol:'openai',baseUrl:'https://example.test/b',apiKey:'secret'}];
const layers=[{id:'product',name:'礼盒',role:'subject',attachments:['彩带'],description:'Gift box and ribbon.',box:[.2,.2,.5,.6]},{id:'bg',name:'背景',role:'background',description:'Background.',box:[0,0,1,1]}];
globalThis.posterQa={models,calls:[],layers};
await mkdir((process.env.MOMO_QA_CACHE??'work/build-cache/qa/test-poster-planner')+"/",{recursive:true});
const out=resolve((process.env.MOMO_QA_CACHE??'work/build-cache/qa/test-poster-planner')+"/test.cjs");
const stubs={
 settings:`export const splitModelKey=k=>{const [pid,model]=(k??'').split('::');return {pid,model};}; export const modelKey=(p,m)=>p+'::'+m; export const providersOfRole=()=>globalThis.posterQa.models.map(c=>({id:c.id,models:{chat:{models:[c.model]}}})); export const resolveModelCard=(r,k)=>globalThis.posterQa.models.find(c=>c.id===splitModelKey(k).pid)??globalThis.posterQa.models[0];`,
 skill:`export const useSkills={getState:()=>({getById:()=>undefined})};`,
 llm:`export async function chatStream(c,m,o){const q=globalThis.posterQa;q.calls.push({card:c,messages:m,options:o});if(q.failModels?.includes(c.id))throw Error('模拟服务不可用');return {text:JSON.stringify({layers:q.layers})};}`,
 capability:`export function registerCapability(d){globalThis.posterQa.def=d;} export async function executeCapability(){throw Error('此处仅检查能力的真实校验/预估/执行定义');}`,
};
stubs.settings += ` export const useSettings={getState:()=>({settings:{pricing:{overrides:{}},models:{providers:[],defaults:{}}}})};`;
await build({entryPoints:['src/core/poster/planner.ts'],bundle:true,platform:'node',format:'cjs',outfile:out,plugins:[{name:'隔离外部通道',setup(b){
 b.onResolve({filter:/stores\/settingsStore$/},()=>({path:'settings',namespace:'stub'}));
 b.onResolve({filter:/stores\/skillStore$/},()=>({path:'skill',namespace:'stub'}));
 b.onResolve({filter:/services\/llm$/},()=>({path:'llm',namespace:'stub'}));
 b.onResolve({filter:/\/capability$/},()=>({path:'capability',namespace:'stub'}));
 b.onResolve({filter:/SKILL\.md\?raw$/},()=>({path:resolve('skills/poster-reconstruction/SKILL.md'),namespace:'raw'}));
 b.onLoad({filter:/.*/,namespace:'stub'},args=>({contents:stubs[args.path],loader:'js'}));
 b.onLoad({filter:/.*/,namespace:'raw'},async args=>({contents:'export default '+JSON.stringify(await readFile(args.path,'utf8')),loader:'js'}));
}}]});
require(out);
const {def}=globalThis.posterQa,job={sourceSrc:'image.png',sourceHash:'source',sourceSize:{width:100,height:200},texts:[],recognitionConfig:{modelId:'a::MiniMax-M3',reviewerIds:['b::k3']}};
assert.throws(()=>def.validate({job:{...job,recognitionConfig:{modelId:'deleted::missing'}}}),/不可用/,'不得静默回退计费模型');
const args=def.validate({job});assert.equal(args.cards.length,2);
const result=await def.run(args,{signal:new AbortController().signal});
assert.equal(result.data.report.candidates.length,2);assert.equal(globalThis.posterQa.calls.length,2);
assert.equal(globalThis.posterQa.calls[1].card.model,'k3','真实可用 Kimi 别名可走统一视觉接口');
assert.match(globalThis.posterQa.calls[0].options.system,/固定在产品上的彩带/);
assert.doesNotMatch(JSON.stringify(result),/secret/,'识别草稿不含 API 密钥');
assert.equal(def.estimate(def.validate({job:{...job,recognition:result.data.report}})).cost,0);
await def.run(def.validate({job:{...job,recognition:result.data.report}}),{signal:new AbortController().signal});
assert.equal(globalThis.posterQa.calls.length,2,'能力入口实际复用缓存');
const single=await def.run(def.validate({job:{...job,recognitionConfig:{modelId:'a::MiniMax-M3'}}}),{signal:new AbortController().signal});
globalThis.posterQa.calls=[];
await def.run(def.validate({job:{...job,recognition:single.data.report}}),{signal:new AbortController().signal});
assert.equal(globalThis.posterQa.calls.length,1,'增加复核模型只调用新模型');
models.push({...models[0],id:'alias'});
assert.equal(def.validate({job:{...job,recognitionConfig:{modelId:'a::MiniMax-M3',reviewerIds:['alias::MiniMax-M3']}}}).cards.length,1,'同端点同模型跨服务商去重');
globalThis.posterQa.failModels=['a','b'];globalThis.posterQa.calls=[];
const allFailed=await def.run(def.validate({job}),{signal:new AbortController().signal});
assert.equal(allFailed.data.report.candidates.every(c=>!!c.error&&!c.layers),true);
assert.match(allFailed.text,/没有有效|未获得有效/,'能力入口全失败不能声明已生成候选');
assert.ok(def.estimate(def.validate({job:{...job,recognition:allFailed.data.report}})).cost>0,'失败重试须重新预估所选模型费用');
globalThis.posterQa.failModels=['a'];
const partial=await def.run(def.validate({job}),{signal:new AbortController().signal});
const retryArgs=def.validate({job:{...job,recognition:partial.data.report}});
assert.equal(def.estimate(retryArgs).cost,def.estimate(def.validate({job:{...job,recognitionConfig:{modelId:'a::MiniMax-M3'}}})).cost,'仅重试失败模型计入费用，复用成功模型不计入');
globalThis.posterQa.failModels=[];globalThis.posterQa.calls=[];
await def.run(retryArgs,{signal:new AbortController().signal});
assert.deepEqual(globalThis.posterQa.calls.map(c=>c.card.id),['a']);
console.log('通过：真实能力入口选模、Kimi别名、预算缓存、增加复核不重复调用、跨配置去重、密钥不入草稿');
