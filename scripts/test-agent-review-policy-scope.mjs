const { completeAgentMockExports } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
const { agentEvidenceDir, readAgentFixture } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 实际正文审核入口和纯协议函数；只隔离模型传输、当前Store与节点读取。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
const root=process.cwd(),req=createRequire(path.join(root,'package.json')),{build}=createRequire(req.resolve('vite/package.json'))('esbuild');
const label=process.argv.find(a=>a.startsWith('--label='))?.slice(8)??'green';assert(/^[a-z0-9_-]+$/.test(label));
const dir=path.join(agentEvidenceDir('review-policy-scope'),label);await fs.mkdir(dir,{recursive:true});
const qa=globalThis.__reviewPolicyScopeQA={calls:0,requests:[],beforeRequests:[]};let networkRequests=0;const originalFetch=globalThis.fetch;globalThis.fetch=async()=>{networkRequests++;throw Error('本检查禁止实际网络请求');};
const mocks={
 './models':completeAgentMockExports('export const exactAgentModel=()=>({id:"local",model:"qwen",protocol:"ollama"});export const safeAgentText=s=>s;',[{name:"agentFingerprint",source:"export {agentFingerprint} from "+JSON.stringify(process.cwd().replaceAll("\\","/")+"/src/core/agentRuntime/fingerprint.ts?agent-test-real")+";"}]),
 './store':'export const getAgentRun=()=>globalThis.__reviewPolicyScopeQA.run;',
 './bridge':'export const agentTaskSignature=()=>"input";export const agentTaskOutputFingerprint=()=>"output";export const agentTaskNode=()=>({data:{result:globalThis.__reviewPolicyScopeQA.text}});',
 '../services/llm':'export const chatStream=async(_card,messages,options)=>{const q=globalThis.__reviewPolicyScopeQA;q.calls++;q.requests.push({messages,options});return{text:JSON.stringify(q.response),reasoning:"",completion:{protocol:"ollama",complete:true,doneReason:"stop",evalCount:200,promptEvalCount:600}}};',
};

const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{resolveDir:root,contents:"export * from './src/core/agentRuntime/content';export {reviewAgentText} from './src/core/agentRuntime/contentReview';"},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'只隔离审核宿主',setup(b){b.onResolve({filter:/\?agent-test-real$/},a=>({path:a.path.replace(/\?agent-test-real$/,''),namespace:'file'}));b.onResolve({filter:/.*/},a=>a.importer.replaceAll('\\','/').endsWith('/contentReview.ts')&&Object.hasOwn(mocks,a.path)?{path:a.path,namespace:'qa'}:undefined);b.onLoad({filter:/.*/,namespace:'qa'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
const file=path.join(dir,'production.cjs');await fs.writeFile(file,built.outputFiles[0].contents);const api=req(file);
const text='分镜一：雨声中，公交驶入；引擎轰鸣。',contract={kind:'text',instruction:'只审核当前二镜头正文，不替其他工位编写内容'};
const noAllowlist=api.agentContentPolicy('写二镜头短剧本，必须包含分镜一和分镜二。允许描写雨声和引擎轰鸣。');
const allowlist=api.agentContentPolicy('环境音仅脚步和远处列车低鸣。写二镜头短剧本。');
const soundViolation={rule:'sound-policy',quote:'引擎轰鸣',reason:'该环境声音超出原文明确白名单'};
const missingScene={rule:'completeness',quote:'分镜一：雨声中，公交驶入',reason:'原文明确要求两个分镜，当前候选缺少分镜二'};
const payload=violations=>({passed:violations.length===0,violations});
const rules=s=>s.properties.violations.items.properties.rule.enum;
async function review(policy,response,candidate=text){
 const task={id:'script',nodeId:'run_script',kind:'llmText',data:{op:'custom',custom:'创作正文',customMode:'create',modelId:'local::qwen'},textContract:contract,attempts:[{id:'attempt',status:'done',signature:'input',textOutput:candidate}],quality:[]};
 const run={id:'run',boardId:'board',revision:1,contentPolicy:policy,tasks:[task]};qa.run=run;qa.text=candidate;qa.response=response;
 return api.reviewAgentText(run,task,{status:'done',outputs:[candidate],assetIds:[],quality:[]},async request=>qa.beforeRequests.push(structuredClone(request)),new AbortController().signal);
}
const tests=[];async function test(name,fn){try{await fn();tests.push({name,status:'PASS'});}catch(e){tests.push({name,status:'FAIL',error:String(e)});}}
await test('未设白名单时请求不构造默认禁声规则，Schema移除sound-policy',()=>{assert.equal(noAllowlist.environmentSound,undefined);const request=api.agentTextReviewRequest(noAllowlist,contract,text);assert(request.system.includes('未设置环境音白名单'));assert(request.system.includes('sound-policy不适用'));assert(!request.system.includes('用语义识别同义声音'));assert(!rules(api.agentTextReviewSchema(text,noAllowlist)).includes('sound-policy'));assert.deepEqual(api.agentEnvironmentSoundChecks(noAllowlist,text),[]);});
await test('有原文明示白名单时仍拒绝广播，不能用范围修复豁免',async()=>{assert.deepEqual(allowlist.environmentSound.allowed,['脚步','远处列车低鸣']);const broadcast='扬声器播出到站提示。';assert(api.agentEnvironmentSoundChecks(allowlist,broadcast).some(c=>!c.passed));assert(rules(api.agentTextReviewSchema(broadcast,allowlist)).includes('sound-policy'));assert(api.agentTextReviewRequest(allowlist,contract,broadcast).system.includes('用语义识别同义声音'));const parsed=api.parseAgentTextReview(payload([{rule:'sound-policy',quote:'扬声器播出到站提示',reason:'广播超出原环境音白名单'}]),broadcast,allowlist);assert.equal(parsed[0].passed,false);const before=qa.calls,result=await review(allowlist,payload([]),broadcast);assert.equal(result.contentRejected,true);assert.equal(qa.calls,before,'原白名单本地失败仍在模型请求前阻断');});
await test('无白名单收到越界sound-policy时整体审核无效，不过滤成PASS',()=>{assert.throws(()=>api.parseAgentTextReview(payload([soundViolation]),text,noAllowlist),/规则.*不适用|越界/);assert.throws(()=>api.parseAgentTextReview(payload([soundViolation,missingScene]),text,noAllowlist),/规则.*不适用|越界/);});
await test('真实reviewAgentText按policy收窄Schema并保留越界原包待核对',async()=>{const invalid=payload([soundViolation]);await assert.rejects(review(noAllowlist,invalid),error=>{assert.match(String(error),/规则.*不适用|越界/);assert.equal(error.contentReviewResponse,JSON.stringify(invalid));return true;});assert(!rules(qa.requests.at(-1).options.jsonSchema).includes('sound-policy'));assert.equal(JSON.parse(qa.beforeRequests.at(-1).user).structuredHardConstraints.environmentSound,undefined);});
await test('缺分镜二的真实completeness违例仍然FAIL',async()=>{const response=payload([missingScene]);assert.equal(api.parseAgentTextReview(response,text,noAllowlist)[0].passed,false);const result=await review(noAllowlist,response);assert.equal(result.contentRejected,true);assert(result.quality.some(c=>c.rule==='semantic-completeness'&&!c.passed));});
await test('无台词及BGM禁令独立生效，原audioTrack合同保持',async()=>{const source='全片无台词。禁止台词和背景音乐。写二镜头短剧本。',policy=api.agentContentPolicy(source),candidate='甲说：“明天见”。';assert.equal(policy.environmentSound,undefined);assert.deepEqual(policy.audioTrack.rules.map(r=>r.category),['dialogue','background-music']);const response=payload([{rule:'explicit-facts',quote:'甲说：“明天见”',reason:'原文明确要求全片无台词，当前候选加入了台词'}]);const result=await review(policy,response,candidate);assert.equal(result.contentRejected,true);assert(result.quality.some(c=>c.rule==='semantic-explicit-facts'&&!c.passed));assert.deepEqual(JSON.parse(qa.beforeRequests.at(-1).user).structuredHardConstraints.audioTrack,policy.audioTrack);});
await test('旧两参parse与未传policy的Schema保留历史规则，不追写历史回执',()=>{const legacy=api.parseAgentTextReview(payload([soundViolation]),text);assert.equal(legacy[0].rule,'semantic-sound-policy');assert.equal(legacy[0].passed,false);assert(rules(api.agentTextReviewSchema(text)).includes('sound-policy'));assert(rules(api.AGENT_TEXT_REVIEW_SCHEMA).includes('sound-policy'));const ok=api.parseAgentTextReview(payload([]),text,noAllowlist);assert.equal(ok[0].passed,true);});
await test('其余五类审核规则全部保留，不能借范围修复放行真实硬失败',()=>{const retained=['artifact-type','explicit-facts','completeness','references','length'];assert.deepEqual(rules(api.agentTextReviewSchema(text,noAllowlist)),retained);for(const rule of retained){const checks=api.parseAgentTextReview(payload([{rule,quote:'分镜一',reason:'违反原文当前工位对应明确约束'}]),text,noAllowlist);assert.equal(checks[0].rule,'semantic-'+rule);assert.equal(checks[0].passed,false);}});
const user=api.agentTextReviewRequest(noAllowlist,contract,text).user,userSHA256=createHash('sha256').update(user).digest('hex');
assert.equal(userSHA256,'1cfea3147407836c110fd81e757545731722022d77c9b22cd03a2745e94a7feb','历史审核请求user逐字重构保持，条件化仅改变system和新回包规则范围');
assert.equal(networkRequests,0);globalThis.fetch=originalFetch;
const result={at:new Date().toISOString(),label,pass:tests.filter(t=>t.status==='PASS').length,fail:tests.filter(t=>t.status==='FAIL').length,tests,requestUserSHA256:userSHA256,isolatedModelCalls:qa.calls,actualModelCalls:0,networkRequests,note:'执行实际reviewAgentText、策略提取/请求/Schema/解析；未修改旧review或attempt。'};
await fs.writeFile(path.join(dir,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));if(result.fail)process.exitCode=1;
