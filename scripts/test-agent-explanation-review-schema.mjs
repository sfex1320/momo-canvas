const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 仅真实冻结夹具及纯函数：不提交审核、不读AppData、不调用模型/网络。
import fs from 'node:fs/promises';
import syncFs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const root=process.cwd(),main=process.env.AGENT_MAIN_ROOT??process.cwd();
const require=createRequire(main+'/package.json'),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const pnpm=path.join(main,'node_modules/.pnpm'),ajvDir=syncFs.readdirSync(pnpm).find(n=>/^ajv@6\./.test(n));
assert(ajvDir,'必须使用现有AJV，不安装新依赖');
const Ajv=require(path.join(pnpm,ajvDir,'node_modules/ajv'));
const fixturePath=process.env.AGENT_EXPLANATION_SCHEMA_FIXTURE??path.join(main,'work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v13-structured-review-settled.json');
const fixtureRaw=await readAgentFixture(fixturePath,'utf8'),fixture=JSON.parse(fixtureRaw),run=fixture.run,task=run.tasks.find(t=>t.id==='delivery_note'),attempt=task.attempts.at(-1),review=attempt.contentReviews.at(-1),oldInput=JSON.parse(review.request.user),oldRaw=review.responseText,oldReply=JSON.parse(oldRaw),text=attempt.textOutput;
assert.equal(review.id,'bf91a5ab-cd77-4625-a362-ddfb036f1aff');assert.equal(review.status,'unknown');
let prohibitedCalls=0;globalThis.fetch=()=>{prohibitedCalls++;throw Error('禁止网络/模型')};
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{resolveDir:root,contents:"export * from './src/core/agentRuntime/explanationReviewScope';export {agentTextReviewContext} from './src/core/agentRuntime/textReviewContext';export {agentTextReviewQuotes} from './src/core/agentRuntime/content';export {agentFingerprint} from './src/core/agentRuntime/fingerprint';"},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'候选helper加主库只读纯依赖',setup(b){b.onResolve({filter:/^\./},a=>{let target=path.resolve(a.resolveDir||root,a.path);if(target.startsWith(root)&&!target.endsWith('/explanationReviewScope')&&!target.endsWith('\\explanationReviewScope'))target=path.join(main,path.relative(root,target));for(const ext of ['','.ts','.tsx','/index.ts'])if(syncFs.existsSync(target+ext)&&syncFs.statSync(target+ext).isFile())return{path:target+ext};});}}]});
const mod={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(mod,mod.exports,require);const api=mod.exports;
const context=api.agentTextReviewContext(run,task,attempt.id,text,attempt.signature,attempt.outputFingerprint,()=>JSON.parse(attempt.request.user).upstreamSourceTexts);
const scope=api.agentExplanationReviewScope(run,task,context,text),schema=api.agentExplanationReviewSchema(scope,text),validate=new Ajv({allErrors:true,strictKeywords:true}).compile(schema);
let checks=0;const ok=(v,m)=>{assert(v,m);checks++;};
// RED：原数组grammar实际接受这份6项仅2个ID的真实坏回包。
ok(oldReply.checks.length===6&&new Set(oldReply.checks.map(c=>c.constraintId)).size===2,'真实重复/缺项故障夹具');
ok(!validate(oldReply),'RED：实际JSON Schema必须拒绝真实v13重复/缺项数组，而不是等模型自行完整覆盖');
ok(scope.version===2,'新逐项对象协议必须使用稳定v2，不改旧v1请求');
const stripVersion=s=>{const {version:_v,sourceFingerprint:_f,...rest}=s;return rest;};
assert.deepEqual(stripVersion(scope),stripVersion(oldInput.taskReviewScope));checks++;
const quotes=api.agentTextReviewQuotes(text),ids=scope.constraints.map(c=>c.id);
function valid(){return{passed:true,checks:Object.fromEntries(scope.constraints.map(c=>[c.id,{constraintId:c.id,ownerTaskId:c.ownerTaskId,subject:c.subject,sourceQuote:c.source.text,rule:c.rule,quote:quotes[0],reason:'受控结构检查，不声称真实正文语义已通过',passed:true}])),violations:[]};}
function failure(v,id=ids[0]){v.passed=false;v.checks[id].passed=false;const {passed:_p,...violation}=v.checks[id];v.violations.push(violation);return v;}
function accept(v,label){ok(validate(v),label+' schema '+JSON.stringify(validate.errors));return api.parseAgentExplanationReview(v,text,scope);}
function reject(v,label,schemaMustReject=true){if(schemaMustReject)ok(!validate(v),label+' grammar应拒绝');assert.throws(()=>api.parseAgentExplanationReview(v,text,scope),undefined,label+' parser应独立拒绝');checks++;}
// 不用Ollama已知兼容隐患的未锚定pattern；纯空白可被grammar接受，但独立trim守卫必须拒绝。
{const v=valid();v.checks[ids[0]].reason=' \t\n ';ok(validate(v),'兼容grammar允许非空白字符之外的空白reason');reject(v,'纯空白reason本地拒绝',false);}
{const reasons=[];const visit=v=>{if(!v||typeof v!=='object')return;if(v.properties?.reason)reasons.push(v.properties.reason);for(const child of Object.values(v))visit(child);};visit(schema);ok(reasons.length>0&&reasons.every(r=>r.pattern===undefined&&r.minLength===1&&r.maxLength===500),'actual grammar所有reason保留min/max且无unanchored pattern');}
const pass=valid();ok(accept(pass,'完整PASS').every(c=>c.passed),'合法完整PASS');
for(const id of ids){const fail=failure(valid(),id),parsed=accept(fail,'单项真实FAIL');ok(parsed.some(c=>!c.passed),'合法单项false不得过滤成PASS');ok(!parsed.some(c=>c.rule==='semantic-content'&&c.passed),'FAIL不追加语义PASS');}
const multiple=failure(failure(valid()),ids[1]);ok(accept(multiple,'多项FAIL').filter(c=>!c.passed).length===2,'多项FAIL保留');
for(const [label,mutate]of [
 ['缺项',v=>delete v.checks[ids[0]]],['额外key',v=>v.checks.foreign=structuredClone(v.checks[ids[0]])],['重复ID错key',v=>v.checks[ids[1]]=structuredClone(v.checks[ids[0]])],['旧数组',v=>v.checks=Object.values(v.checks)],['null检查',v=>v.checks[ids[0]]=null],['漏checks',v=>delete v.checks],['空对象',v=>v.checks={}],
 ['错source',v=>v.checks[ids[0]].sourceQuote='必须有分镜一分镜二'],['错owner',v=>v.checks[ids[0]].ownerTaskId='script_generation'],['错subject',v=>v.checks[ids[0]].subject='upstream-script'],['错rule',v=>v.checks[ids[0]].rule='length'],['假ID',v=>v.checks[ids[0]].constraintId='foreign'],['改quote',v=>v.checks[ids[0]].quote='不在候选中的原文'],['漏reason',v=>delete v.checks[ids[0]].reason],['空reason',v=>v.checks[ids[0]].reason=''],['多字段',v=>v.checks[ids[0]].instruction='新增要求'],['真假非boolean',v=>v.checks[ids[0]].passed='true'],['假PASS false检查',v=>v.checks[ids[0]].passed=false],['假PASS非空violation',v=>v.violations=[{...v.checks[ids[0]]}]],['顶层额外key',v=>v.extra=true]
 ]){const v=valid();mutate(v);reject(v,label);}
for(const [label,mutate]of [
 ['缺失对应violation',v=>v.violations=[]],['错violation reason',v=>v.violations[0].reason='与失败检查不一致'],['重复violation',v=>v.violations.push(structuredClone(v.violations[0]))],['violation冒用通过项',v=>{const {passed:_p,...x}=v.checks[ids[1]];v.violations=[x]}]
 ]){const v=failure(valid());mutate(v);reject(v,label,false);}
for(const [label,mutate]of [['violation错source',v=>v.violations[0].sourceQuote='伪来源'],['violation错owner',v=>v.violations[0].ownerTaskId='foreign'],['violation额外passed',v=>v.violations[0].passed=false]]){const v=failure(valid());mutate(v);reject(v,label);}
reject({...valid(),passed:false},'false无失败项',false);
// 逐项false是有效输出，不把当前实际夹带剧本的正文判为可交付。
const actualFalse=failure(valid());actualFalse.checks[ids[0]].quote=oldReply.checks[0].quote;actualFalse.checks[ids[0]].reason=oldReply.checks[0].reason;const {passed:_p,...actualViolation}=actualFalse.checks[ids[0]];actualFalse.violations=[actualViolation];ok(accept(actualFalse,'实际intent失败证据').some(c=>!c.passed),'实际夹带剧本失败理由保持false');
// 字段/对象键顺序不改变约束覆盖；约束数组仍保序。原请求/响应/账本逐字保留。
const reversed=valid();reversed.checks=Object.fromEntries(Object.entries(reversed.checks).reverse());assert.deepEqual(api.parseAgentExplanationReview(reversed,text,scope),api.parseAgentExplanationReview(pass,text,scope));checks++;
assert.throws(()=>api.parseAgentExplanationReview(oldReply,text,oldInput.taskReviewScope));checks++;
const baseRequest={...review.request,user:JSON.stringify(Object.fromEntries(Object.entries(oldInput).filter(([k])=>k!=='taskReviewScope')))},baseBefore=JSON.stringify(baseRequest),withScope=api.withAgentExplanationReviewScope(baseRequest,scope),newInput=JSON.parse(withScope.user);
assert.deepEqual(Object.fromEntries(Object.entries(newInput).filter(([k])=>k!=='taskReviewScope')),JSON.parse(baseRequest.user));checks++;
ok(newInput.taskReviewScope.version===2,'新请求区分scope v2');ok(baseBefore===JSON.stringify(baseRequest),'不改请求来源');ok(withScope.enableThinking===baseRequest.enableThinking&&withScope.ollamaNumPredict===baseRequest.ollamaNumPredict,'选项预算原样保留');
for(const mutate of [r=>{r.tasks.find(t=>t.id==='script_generation').attempts.at(-1).contentReviews.at(-1).model='foreign'},r=>{r.tasks.find(t=>t.id===task.id).attempts.at(-1).textOutput+='x'},r=>{r.tasks.find(t=>t.id==='script_generation').inputSignature+='x'},r=>{r.tasks.find(t=>t.id==='script_generation').attempts.at(-1).contentReviews.at(-1).responseText='{"passed":false,"violations":[]}'},r=>{r.contentPolicy.source=r.contentPolicy.source.replace('随后在下一批追加约50字的真实llmText交付说明。','随后在下一批追加约50字的真实llmText交付说明，必须包含【意图】。')}]){const changed=structuredClone(run);mutate(changed);const t=changed.tasks.find(t=>t.id===task.id);assert.throws(()=>api.agentExplanationReviewScope(changed,t,context,text));checks++;}
ok(fixtureRaw===await readAgentFixture(fixturePath,'utf8'),'真实夹具字节未改');ok(JSON.stringify(run)===JSON.stringify(JSON.parse(fixtureRaw).run),'内存原run账本无改动');ok(review.request.user===JSON.stringify(oldInput),'旧v1原请求字符串保留');ok(review.responseText===oldRaw,'旧unknown raw保留');ok(prohibitedCalls===0,'0网络/模型');
console.log(JSON.stringify({status:'GREEN',checks,fixture:fixturePath,reviewId:review.id,oldScopeVersion:oldInput.taskReviewScope.version,newScopeVersion:scope.version,constraints:ids.length,oldChecks:oldReply.checks.length,oldUniqueIds:new Set(oldReply.checks.map(c=>c.constraintId)).size,schemaChars:JSON.stringify(schema).length,actualModelCalls:0,actualAppCalls:0}));
