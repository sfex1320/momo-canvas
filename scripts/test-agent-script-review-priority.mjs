// 真实四候选只读提取；审核优先级按规则语义验证，纯请求/renderer/审核协议，无模型或网络。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadAgentTestModule } from './qa/agent-test-support.mjs';
const fixturePath=new URL('./fixtures/agent-host-contract-review.json',import.meta.url),fixtureText=readFileSync(fixturePath,'utf8'),fixture=JSON.parse(fixtureText);
const api=await loadAgentTestModule('src/core/agentRuntime/content.ts');
const run=fixture.run,original=structuredClone(run),task=run.tasks.find(t=>t.id==='script_generation'),saved=task.attempts.find(a=>a.id===fixture.selectedAttemptId);
const failed=saved.contentReviews.find(r=>r.id===fixture.originalFalseReviewId),oldVerdict=JSON.parse(failed.responseText);
assert.equal(task.attempts.length,4);assert.equal(saved.textOutput.length,121);assert.equal(oldVerdict.passed,false);assert.equal(oldVerdict.violations.length,1);
const freeze=value=>{if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;};freeze(run);
const originalFetch=globalThis.fetch;let network=0;globalThis.fetch=()=>{network++;throw Error('本专项禁止模型/网络请求');};
let checks=0;function test(name,action){action();checks++;console.log('PASS '+name);}
try{
 test('原始事实优先，默认结构只是传输容器，明确映射与真实剧情仍须检查',()=>{
  const request=api.agentTextReviewRequest(run.contentPolicy,task.textContract,saved.textOutput),rules=request.system;
  assert.match(rules,/原始(?:用户)?事实[\s\S]{0,40}硬约束[\s\S]{0,40}当前(?:节点|合同)/);
  assert.match(rules,/默认[\s\S]{0,30}(?:不能|不得|不应)[\s\S]{0,25}硬要求/);
  assert.match(rules,/起因、发展、结果[\s\S]{0,40}(?:传输|容器)/);
  assert.match(rules,/标题、人物、分镜[\s\S]{0,90}(?:映射|核对)/);
  assert.match(rules,/剧情推进[\s\S]{0,12}因果完整/);
  assert.match(rules,/(?:原用户|当前合同)[\s\S]{0,40}明确要求[\s\S]{0,70}(?:核对|遗漏)/);
  const input=JSON.parse(request.user);assert.equal(input.originalRequirements,run.contentPolicy.source);assert.deepEqual(input.currentContract,{kind:task.textContract.kind,instruction:task.textContract.instruction});assert.deepEqual(input.professionalSkillReferences,api.agentProfessionalReferences(task.textContract));assert.deepEqual(request.contractSnapshot,task.textContract);
 });
 if(process.argv.includes('--red-only')){console.log('规则专项通过；未调用模型。');}
 else{
 test('审核保留完整原目标、当前合同、候选、双计数及可引用证据',()=>{
  const input=JSON.parse(api.agentTextReviewRequest(run.contentPolicy,task.textContract,saved.textOutput).user);
  assert.equal(input.originalRequirements,run.contentPolicy.source);assert.equal(input.candidateText,saved.textOutput);assert.equal(input.currentContract.instruction,task.textContract.instruction);
  const han=[...saved.textOutput.matchAll(/\p{Script=Han}/gu)].length,visible=[...saved.textOutput.replace(/\s/g,'')].length;
  assert.equal(han,95);assert.equal(visible,116);assert(input.candidateLengthEvidence.evidence.includes(han+'个汉字/'+visible+'个可见字符'));
  assert.deepEqual(input.allowedEvidenceQuotes,api.agentTextReviewQuotes(saved.textOutput));assert(input.allowedEvidenceQuotes.every(quote=>saved.textOutput.includes(quote)));
 });
 test('生成继续使用原结构Schema和真实当前合同，审核不把生成默认职责升为原始要求',()=>{
  const generation=api.agentTextRequest(run,task,{texts:[]}),input=JSON.parse(generation.user),review=api.agentTextReviewRequest(run.contentPolicy,task.textContract,saved.textOutput);
  assert.equal(generation.outputKind,'script');assert.equal(input.currentContract,task.textContract.instruction);assert.equal(input.originalRequirements,run.contentPolicy.source);
  assert.deepEqual(input.outputSchema,generation.jsonSchema);assert.deepEqual(Object.keys(generation.jsonSchema.properties.content.properties),['起因','发展','结果']);
  const defaultRule=generation.system.split('\n')[0].split('节点。')[1];assert(defaultRule);assert(!review.system.includes(defaultRule));
 });
 test('四次历史raw/request仍逐字重建显示正文，历史false不覆盖为PASS',()=>{
  for(const attempt of task.attempts)assert.equal(api.renderAgentTextCandidate(attempt.request,JSON.parse(attempt.modelResponseText)),attempt.textOutput);
  assert(api.parseAgentTextReview(oldVerdict,saved.textOutput,run.contentPolicy).some(check=>!check.passed));assert.deepEqual(run,original);
 });
 for(const kind of ['scene','character','storyboard','style','prop','text'])test('其他种类保留自己的审核范围：'+kind,()=>{
  const contract={kind,instruction:'本项明确合同，不代写其他工位。'},request=api.agentTextReviewRequest(run.contentPolicy,contract,'实际候选正文'),input=JSON.parse(request.user);
  assert.deepEqual(input.currentContract,contract);assert.equal(input.originalRequirements,run.contentPolicy.source);assert.equal(input.candidateText,'实际候选正文');assert(!/软件默认三字段/.test(request.system));
 });
 for(const [name,text,reason] of [
  ['缺明确分镜二标签',saved.textOutput.replace('【分镜二】',''),'原始要求明确须有分镜二标签，候选缺失。'],
  ['结尾追加无关文字',saved.textOutput+'稍后再见','合同要求以明天见结束，候选之后仍有文字。'],
 ])test('真实格式失败仍可通过真实引文被拒绝：'+name,()=>{
  const request=api.agentTextReviewRequest(run.contentPolicy,task.textContract,text),input=JSON.parse(request.user);assert.equal(input.candidateText,text);assert.equal(input.currentContract.instruction,task.textContract.instruction);
  const quote=input.allowedEvidenceQuotes.at(-1);assert(api.parseAgentTextReview({passed:false,violations:[{rule:'explicit-facts',quote,reason}]},text,run.contentPolicy).some(check=>!check.passed));
 });
 test('明确字数与声音白名单继续核查整稿',()=>{
  const policy=api.agentContentPolicy('编写剧本，正文总长80–150汉字。环境音仅脚步。'),text=saved.textOutput+'雨声轰鸣'+'字'.repeat(100),checks=api.agentTextRuleChecks(policy,{kind:'script',instruction:'当前明确剧本结构'},text);
  assert(checks.some(check=>check.rule==='text-length'&&!check.passed&&check.severity!=='warning'));assert(checks.some(check=>check.rule==='environment-sound-allowlist'&&!check.passed));assert.equal(JSON.parse(api.agentTextReviewRequest(policy,task.textContract,text).user).candidateText,text);
 });
 test('字段修正不扩大新指令范围，完整正文和原事实均保留',()=>{
  const field={sourceAttemptId:saved.id,sourceSignature:saved.signature,artifactInstruction:task.textContract.instruction,fieldInstruction:'只修结果字段末尾',fields:{'content.结果':'【分镜二】告别：明天见'}},request=api.agentTextReviewRequest(run.contentPolicy,task.textContract,saved.textOutput,false,field),input=JSON.parse(request.user);
  assert.deepEqual(input.fieldRepair,field);assert.equal(input.reviewScopeVersion,2);assert.equal(input.currentContract.instruction,field.artifactInstruction);assert.equal(input.candidateText,saved.textOutput);assert.equal(input.originalRequirements,run.contentPolicy.source);assert.deepEqual(request.contractSnapshot,task.textContract);
  assert.match(request.system,/fieldRepair\.fieldInstruction只约束fieldRepair\.fields/);assert.match(request.system,/合并后整稿[\s\S]{0,25}原始事实/);
 });
 }
 assert.deepEqual(run,original);assert.equal(readFileSync(fixturePath,'utf8'),fixtureText);assert.equal(network,0);
 console.log('PASS '+checks+'项：真实四候选可重建、审核来源优先级、完整事实与失败保留；0模型/网络，提示效果不冒充真实模型审阅通过。');
}finally{globalThis.fetch=originalFetch;}
