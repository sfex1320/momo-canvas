const { completeAgentUnusedModule } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 纯内存集成：只替换状态/画布边界与模型运输，Factory/Store/审核路径均为主库真实实现。
// 本测试不包含调度器授权入口；不证明当前unknown获准续审，也不提交真实任务。
import fs from 'node:fs/promises';
import syncFs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const root=process.cwd(),main=process.env.AGENT_MAIN_ROOT??process.cwd();
const require=createRequire(main+'/package.json'),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const fixturePath=process.env.AGENT_EXPLANATION_SCHEMA_FIXTURE??main+'/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v13-structured-review-settled.json';
const fixtureRaw=await readAgentFixture(fixturePath,'utf8'),fixture=JSON.parse(fixtureRaw),original=fixture.run,taskId='delivery_note',originalTask=original.tasks.find(t=>t.id===taskId),originalAttempt=originalTask.attempts.at(-1),frozen=JSON.parse(originalAttempt.request.user).upstreamSourceTexts;
let prohibitedCalls=0;globalThis.fetch=()=>{prohibitedCalls++;throw Error('禁止真实网络/模型')};
const denyPersistence=`export const loadJSONChecked=async()=>{throw Error('禁止AppData持久读取')};export const loadJSON=loadJSONChecked;export const saveJSON=async()=>{throw Error('禁止AppData持久写入')};`;
const storeBuilt=await build({logLimit:0,loader:{'.md':'text'},stdin:{resolveDir:main,contents:"export {validateAgentRunRecords} from './src/core/agentRuntime/store';"},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'完整真实Store只替换外部边界',setup(b){b.onResolve({filter:/^\./},a=>{const key=a.path.replaceAll('\\','/').split('/').at(-1).replace(/\.ts$/,'');if(['models','persist'].includes(key))return{path:key,namespace:'store'};});b.onLoad({filter:/.*/,namespace:'store'},a=>({contents:a.path==='models'?completeAgentUnusedModule(`export {agentFingerprint} from ${JSON.stringify(main.replaceAll('\\','/')+'/src/core/agentRuntime/fingerprint.ts')};`,'src/core/agentRuntime/models.ts'):denyPersistence,loader:'ts',resolveDir:main}));}}]});
const sm={exports:{}};new Function('module','exports','require',storeBuilt.outputFiles[0].text)(sm,sm.exports,require);const realStore=sm.exports;
realStore.validateAgentRunRecords([original]);
const mocks={
  store:`export const getAgentRun=()=>globalThis.__explanationIntegration.run;`,
  bridge:`import {agentFingerprint} from ${JSON.stringify(main+'/src/core/agentRuntime/fingerprint.ts')};export const agentTaskNode=()=>globalThis.__explanationIntegration.node;export const agentTaskSignature=()=>globalThis.__explanationIntegration.signature;export const agentTaskOutputFingerprint=()=>agentFingerprint({result:globalThis.__explanationIntegration.node.data.result});`,
  runner:`export const collectUpstream=()=>({texts:globalThis.__explanationIntegration.liveTexts,images:[]});`,
  models:`export {agentFingerprint} from ${JSON.stringify(main+'/src/core/agentRuntime/fingerprint.ts')};export const exactAgentModel=(role,key)=>{const h=globalThis.__explanationIntegration;h.resolved={role,key};return{id:'w5gKFyrb',model:'qwen3.5:27b',protocol:'ollama'}};export const safeAgentText=(s,n=60000)=>String(s).slice(0,n);`,
  llm:`export const chatStream=async(card,messages,options)=>{const h=globalThis.__explanationIntegration;if(!h.validatedSubmitted||h.reserves!==1)throw Error('真实Store提交校验必须先于受控模型运输');h.transportCalls++;h.sent={card,messages,options};h.raw=globalThis.__explanationIntegrationReply(JSON.parse(messages[0].text),h.mode);return{text:h.raw,completion:{protocol:'ollama',complete:true,doneReason:'stop',evalCount:321}}};`
};
for(const [key,file] of [['models','src/core/agentRuntime/models.ts'],['llm','src/core/services/llm.ts'],['runner','src/core/runner.ts'],['ollama','src/core/services/ollama.ts']])if(mocks[key])mocks[key]=completeAgentUnusedModule(mocks[key],file);
const helper=path.join(root,'src/core/agentRuntime/explanationReviewScope.ts');
assert(syncFs.existsSync(helper),'必须加载候选封板helper');
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{resolveDir:main,contents:"export {reviewAgentText} from './src/core/agentRuntime/contentReview';export {agentTextReviewRequest,agentProfessionalReferences} from './src/core/agentRuntime/content';export {agentExplanationReviewSchema} from './src/core/agentRuntime/explanationReviewScope';"},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'单一helper覆盖及不可外调的边界',setup(b){b.onResolve({filter:/^\./},a=>{const key=a.path.replaceAll('\\','/').split('/').at(-1).replace(/\.ts$/,'');if(mocks[key])return{path:key,namespace:'qa'};if(key==='explanationReviewScope')return{path:helper};let file=path.resolve(a.resolveDir||main,a.path);if(file.startsWith(root))file=path.join(main,path.relative(root,file));for(const ext of ['','.ts','.tsx','/index.ts'])if(syncFs.existsSync(file+ext)&&syncFs.statSync(file+ext).isFile())return{path:file+ext};});b.onLoad({filter:/.*/,namespace:'qa'},a=>({contents:mocks[a.path],loader:'ts',resolveDir:main}));}}]});
const m={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,require);const api=m.exports;
let checks=0;const ok=(v,message)=>{assert(v,message);checks++;},equal=(a,b,message)=>{assert.deepEqual(a,b,message);checks++;};
const getTask=r=>r.tasks.find(t=>t.id===taskId),getAttempt=r=>getTask(r).attempts.at(-1);
globalThis.__explanationIntegrationReply=(input,mode)=>{
  const constraints=input.taskReviewScope.constraints;
  const value={passed:true,checks:Object.fromEntries(constraints.map(c=>[c.id,{constraintId:c.id,ownerTaskId:c.ownerTaskId,subject:c.subject,sourceQuote:c.source.text,rule:c.rule,quote:input.allowedEvidenceQuotes[0],reason:'受控结构集成结果，不声称此真实候选语义通过',passed:true}])),violations:[]};
  if(mode==='done-false'){const item=value.checks[constraints[0].id];item.passed=false;item.reason='受控合法false：当前候选夹带剧本，不能当说明交付';value.passed=false;const {passed:_p,...violation}=item;value.violations=[violation];}
  if(mode==='invalid-duplicate')value.checks[constraints[1].id]=structuredClone(value.checks[constraints[0].id]);
  if(mode==='invalid-missing')delete value.checks[constraints[1].id];
  if(mode==='invalid-v1-array')return originalAttempt.contentReviews.at(-1).responseText;
  return ' \n'+JSON.stringify(value,null,2)+'\n ';
};
const results=[];
for(const mode of ['done-pass','done-false','invalid-duplicate','invalid-missing','invalid-v1-array']){
  const h=globalThis.__explanationIntegration={run:structuredClone(original),node:{id:originalTask.nodeId,type:'llmText',data:{...structuredClone(originalTask.data),result:originalAttempt.textOutput}},signature:originalAttempt.signature,liveTexts:structuredClone(frozen),mode,transportCalls:0,reserves:0,validatedSubmitted:false};
  const before=structuredClone(h.run),saved=getAttempt(h.run);let output,error;
  try{output=await api.reviewAgentText(h.run,getTask(h.run),{status:'done',outputs:[saved.textOutput],outputFingerprint:saved.outputFingerprint,assetIds:[]},async request=>{
    h.reserves++;h.request=structuredClone(request);const user=JSON.parse(request.user),{skillScope:_professional,...lean}=originalTask.textContract;
    ok(user.taskReviewScope.version===2,mode+' v2声明');equal(user.originalRequirements,original.contentPolicy.source,mode+' 原goal完整');equal(user.currentContract,lean,mode+' lean实际合同');equal(request.contractSnapshot,originalTask.textContract,mode+' 外层完整skillScope合同');equal(user.professionalSkillReferences,api.agentProfessionalReferences(originalTask.textContract),mode+' 专业片段实际来源');
    equal(user.candidateText,saved.textOutput,mode+' 正文完整');equal(user.upstreamSourceTexts,frozen,mode+' 上游完整');equal(user.currentLocalInstruction.instruction,user.taskReviewScope.currentInstruction.text,mode+' 最新局部指令');equal(user.scope,{runId:h.run.id,boardId:h.run.boardId,taskId,nodeId:originalTask.nodeId,revision:h.run.revision},mode+' scope');
    const submitted=structuredClone(h.run),a=getAttempt(submitted);a.contentReviews.push({id:'controlled-v2-'+mode,startedAt:Date.now(),status:'submitted',estimatedCost:0,model:a.model,request});
    realStore.validateAgentRunRecords([submitted]);h.submitted=submitted;h.validatedSubmitted=true;
    equal(a.contentReviews.slice(0,-1),originalAttempt.contentReviews,mode+' submitted保留原全部审核');equal(a.request,originalAttempt.request,mode+' submitted保留原生成请求');
    // 两个曾真实触发的专业Store门必须仍然严格，不能靠删skillScope绕过。
    const noRefs=structuredClone(submitted),nr=getAttempt(noRefs).contentReviews.at(-1),ni=JSON.parse(nr.request.user);delete ni.professionalSkillReferences;nr.request.user=JSON.stringify(ni);assert.throws(()=>realStore.validateAgentRunRecords([noRefs]),/专业片段/);checks++;
    const fullInner=structuredClone(submitted),fr=getAttempt(fullInner).contentReviews.at(-1),fi=JSON.parse(fr.request.user);fi.currentContract=structuredClone(originalTask.textContract);fr.request.user=JSON.stringify(fi);assert.throws(()=>realStore.validateAgentRunRecords([fullInner]),/实际合同/);checks++;
  },new AbortController().signal);}catch(e){error=e;}
  ok(h.validatedSubmitted,mode+' submitted已通过完整Store');ok(h.reserves===1&&h.transportCalls===1,mode+' 仅一次受控运输且先reserve');equal(h.resolved,{role:'chat',key:originalTask.data.modelId},mode+' 冻结选模未改变');equal(h.sent.messages,[{role:'user',text:h.request.user}],mode+' 真实运输完整user');equal(h.sent.options.system,h.request.system,mode+' 真实运输完整system');ok(h.sent.options.enableThinking===h.request.enableThinking&&h.sent.options.ollamaNumPredict===h.request.ollamaNumPredict,mode+' options原样');equal(h.sent.options.jsonSchema,api.agentExplanationReviewSchema(JSON.parse(h.request.user).taskReviewScope,saved.textOutput),mode+' actual chatStream收到v2 grammar');
  const invalid=mode.startsWith('invalid');ok(invalid?!!error:!error,mode+' 正确结果分类');
  const response=invalid?error.contentReviewResponse:output.contentReviewResponse;equal(response,h.raw,mode+' 完整raw逐字回传');
  if(!invalid){ok(output.contentRejected===(mode==='done-false'),mode+' false阻断');ok(mode==='done-false'?output.quality.some(q=>!q.passed):output.quality.every(q=>q.passed),mode+' 实际quality保留判定');}
  const settled=structuredClone(h.submitted),a=getAttempt(settled),newReview=a.contentReviews.at(-1);newReview.status=invalid?'unknown':'done';newReview.finishedAt=Math.max(Date.now(),newReview.startedAt);newReview.responseText=response;if(output)newReview.checks=output.quality;if(error)newReview.error=String(error);
  // 原bf91 unknown仍保留，因此此处不冒充实际任务已成功或已获得再审许可。
  getTask(settled).status='needs_review';realStore.validateAgentRunRecords([settled]);
  equal(newReview.request,h.request,mode+' Store保存同一请求');equal(newReview.responseText,h.raw,mode+' Store保存完整raw');equal(a.contentReviews.slice(0,-1),originalAttempt.contentReviews,mode+' 所有旧v1审核/raw保留');equal(a.request,originalAttempt.request,mode+' 旧生成请求保留');equal(a.modelResponseText,originalAttempt.modelResponseText,mode+' 原生成raw保留');equal(a.textOutput,originalAttempt.textOutput,mode+' 原正文保留');
  equal(settled.tasks.filter(t=>t.id!==taskId),original.tasks.filter(t=>t.id!==taskId),mode+' 其它13任务含script PASS保留');equal(settled.goalSupervisor,original.goalSupervisor,mode+' g全账本保留');equal(settled.limits,original.limits,mode+' limits保留');ok(settled.planningCalls===original.planningCalls,mode+' 纯封包测试未冒充真实预算调用');equal(h.run,before,mode+' 输入run无改写');
  results.push({mode,submittedStore:'PASS',settledStore:'PASS',status:newReview.status,contentRejected:output?.contentRejected??null,rawChars:response.length,controlledTransportCalls:h.transportCalls});
}
ok(fixtureRaw===await readAgentFixture(fixturePath,'utf8'),'真实fixture未改');ok(prohibitedCalls===0,'0真实App/模型/网络调用');
console.log(JSON.stringify({status:'GREEN',checks,cases:results,fixture:fixturePath,overlayFiles:['src/core/agentRuntime/explanationReviewScope.ts'],boundary:'真实contentReview/Factory/完整Store；受控状态/画布/模型运输。手动在内存构造保存记录，未跑调度器授权或预算入口；旧unknown仍阻止真实执行。',actualAppCalls:0,actualModelCalls:0,networkCalls:prohibitedCalls}));
