const { withAgentSignatureMock } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 真实停止态只读夹具；仅隔离Store、文件与运输，不启动服务或调用真实模型。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const fixturePath=(process.cwd()+"/work/agent-runs/20261102-m1-resume/fixtures/m1-stopped-20261103.json"),bytes=await readAgentFixture(fixturePath),hash=b=>createHash('sha256').update(b).digest('hex');
const expectedHash='4904c99e2d30c6979897a754b3fe04d6f3b8c4dc936c82abb468d1d5601467a9';
assert.equal(hash(bytes),expectedHash);
const fixture=JSON.parse(bytes),original=JSON.stringify(fixture),scope=fixture.run.localExecutionScope;
let network=0,passed=0,failed=0;
const oldFetch=globalThis.fetch;globalThis.fetch=()=>{network++;throw Error('禁止网络请求');};
const state=globalThis.__reviewScope={};
const [providerId,model]=scope.chat.key.split('::');
const card={id:providerId,name:'Ollama 本地',model,protocol:'ollama',baseUrl:scope.chat.origin};
const mocks=withAgentSignatureMock({
 store:`export const getAgentRun=()=>globalThis.__reviewScope.run;export const changeAgentRun=async()=>{throw Error('禁止持久化')};export const loadAgentRuns=async()=>{};export const useAgentRuns={getState:()=>({runs:[globalThis.__reviewScope.run]})};`,
 bridge:`export const agentTaskSignature=(r,t)=>t.inputSignature;export const agentTaskOutputFingerprint=(r,t)=>t.outputFingerprint;`,
 models:`export {agentFingerprint} from './src/core/agentRuntime/fingerprint.ts';export const agentModelsSignature=()=> 'unrelated-global';export const exactAgentModel=()=>globalThis.__reviewScope.card;`,
 settingsStore:`export const useSettings={getState:()=>({settings:globalThis.__reviewScope.settings})};export const resolveModelCard=()=>globalThis.__reviewScope.card;`,
 comfyStore:`export const useComfy={getState:()=>({loaded:true,templates:globalThis.__reviewScope.templates})};`,
 // PSD写盘与文件复查不属于本专项；误入新分支必须失败。
 psdExportHost: `export const inspectAgentPsdExport=()=>{throw Error("本专项未开放PSD导出、保存或文件复查")};export const executeAgentPsdExport=inspectAgentPsdExport;export const reviewAgentPsdExport=inspectAgentPsdExport;export const exportCanvasPsd=inspectAgentPsdExport;`,
 assetStore:`export const useAssets={getState:()=>({items:globalThis.__reviewScope.assets})};`,
 boardStore:`export const useBoard={getState:()=>globalThis.__reviewScope.board};`,
 agentStore:`export const useAgent={getState:()=>({conversationId:globalThis.__reviewScope.run.conversationId})};`,
 assetFiles:`export const localAssetPath=p=>p;export const fetchBytes=async()=>{throw Error('禁止文件读取')};export const assetToDataUrl=async()=>{throw Error('禁止文件读取')};`,
 llm:`export const chatStream=async()=>{throw Error('禁止真实模型')};`,
 pricing:`export const estimateCost=()=>0;export const unitPriceFor=()=>({});`,
 imageInfo:`export const imageDims=async()=>({w:1024,h:1024});`,
 comfy:`export const queryComfyJob=async()=>{throw Error('禁止网络')};export const pingComfy=async()=>{throw Error('禁止网络')};`,
 multiStepParts:"export const inspectAgentPartsFile=()=>{throw Error('本旧测试未开放多阶段拆件文件检查');};export const inspectAgentParts=inspectAgentPartsFile;export const agentPartsSelectionSignature=inspectAgentPartsFile;export const prepareAgentParts=inspectAgentPartsFile;export const runAgentParts=inspectAgentPartsFile;export const agentPartsFileSha256=inspectAgentPartsFile;",
 derivedVideo:'export const inspectAgentDerivedVideo=async()=>{throw Error("本测试未开放视频本地检查")};',
 // 本旧任务审核范围专项不执行音频或人工步骤；保留实际图片/文字路径。
 derivedNodeHost:'export const readAgentNewDerivedFacts=async()=>{throw Error("本测试未开放音频或人工编辑文件检查")};',
 runtime:`export const reworkAgentTask=async()=>{throw Error('禁止执行')};export const recoverAgentComfyTask=async()=>{throw Error('禁止恢复')};`,
 goalSupervisorHost:`export const continueAgentGoalSupervision=async()=>{throw Error('禁止总控')};`,
});
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:`export * from './src/core/agentRuntime/goalLifecycleHost.ts';export * from './src/core/agentRuntime/goalLifecycleRecords.ts';export * from './src/core/agentRuntime/goalResume.ts';export * from './src/core/agentRuntime/reusedAssetEvidence.ts';export * from './src/core/agentRuntime/goalRecovery.ts';export * from './src/core/agentRuntime/goalQuality.ts';export * from './src/core/agentRuntime/goalLocalSourceReview.ts';`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:[{name:'禁网边界',setup(b){
 b.onResolve({filter:/\?raw$/},()=>({path:'raw',namespace:'boundary'}));
 b.onResolve({filter:/.*/},a=>{const name=a.path.replaceAll('\\','/').split('/').at(-1).replace(/\.tsx?$/,'');if(mocks[name])return{path:name,namespace:'boundary'};});
 b.onLoad({filter:/.*/,namespace:'boundary'},a=>({contents:a.path==='raw'?`export default '';`:mocks[a.path],loader:'ts',resolveDir:process.cwd()}));
}}]});
const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);const api=module.exports;
const signal=new AbortController().signal;
function reset(){
 Object.assign(state,{run:structuredClone(fixture.run),card:structuredClone(card),templates:scope.comfy.templates.map(t=>structuredClone(t.template)),settings:{models:{providers:[]},customProtocols:[],comfy:{host:scope.comfy.host}},assets:structuredClone(fixture.assets),board:{activeId:fixture.boardId,nodes:structuredClone(fixture.board.nodes),edges:structuredClone(fixture.board.edges)}});
 const image=state.board.nodes.find(n=>n.type==='comfy').data.results[0],imageBytes=Buffer.from(image.split(',')[1],'base64');
 const calls={model:0,metadata:0},source=(_r,t)=>JSON.stringify([t.data,t.outputFingerprint,t.attempts.map(a=>[a.id,a.signature,a.providerJob])]);
 const ports={get:()=>state.run,change:async(_id,fn)=>{const before=state.run,next=fn(structuredClone(before));api.validateAgentGoalLifecycle(next);api.assertAgentGoalLifecycleTransition(before,next);state.run=next;},list:()=>[state.run],load:async()=>{},assets:()=>state.assets,source,readBytes:async()=>imageBytes,dataUrl:async()=>image,dimensions:async()=>({w:1024,h:1024}),reuseContext:()=>({boardId:fixture.boardId,conversationId:fixture.conversationId,nodes:state.board.nodes}),model:()=>({card:state.card,vision:true,estimate:0}),resolveVisualCapability:async()=>{calls.metadata++;return true;},callChat:async(_c,msgs)=>{calls.model++;const request=JSON.parse(msgs[0].text);assert.ok(state.run.goalLifecycle.reviews.some(r=>r.status==='intent'));return{text:JSON.stringify({status:'PASS',findings:request.criteria.map(c=>({criterion:c.id,status:'PASS',evidence:'实际图片可见书架与静物',artifactIds:request.artifacts.map(a=>a.id)}))})};},rework:async()=>{throw Error('来源失败不得内容返工');},continueGoal:async()=>{},queryOriginal:async()=>{throw Error('不得查询');},recoverOriginal:async()=>{throw Error('不得恢复');},layoutVerified:()=>false};
 return{ports,calls,host:api.createAgentGoalLifecycleHost(ports)};
}
const check=async(name,fn)=>{try{await fn();passed++;console.log('PASS '+name);}catch(e){failed++;console.error('FAIL '+name+': '+e.stack);}};
const imageReview=()=>state.run.goalLifecycle.reviews.filter(r=>r.taskId==='img_gen').at(-1);
const prepare=async h=>h.host.prepareAgentGoalLifecycle(state.run.id,signal);
try{
 await check('A 来源定语与原样复用正反例',()=>{
  for(const text of [fixture.run.goalSupervisor.deliverables.find(d=>d.id==='assets').sourceText,'复用已有素材到画布','引用已有图片','使用已有提示词','复用本次创作的插画','复用此次已实际设计的新图片','复用已生成的图片','复用已经生成的图','复用实际设计的画作'])assert.equal(api.isExactReuseRequirement(text),true,text);
  for(const text of ['复用后重新生成','生成一张新图并复用','复用并修改','复用已有图片并重绘','创作一张插画并复用','复用本次生成的新图后重新生成'])assert.equal(api.isExactReuseRequirement(text),false,text);
 });
 await check('B/C 真实Host排除复用判据、程序来源PASS、旧记录保留及幂等',async()=>{
  const h=reset(),old=structuredClone(state.run.goalLifecycle.reviews);assert.equal((await prepare(h)).blocked,false);
  const review=imageReview();assert.equal(review.report.verdict,'PASS');assert.deepEqual(review.report.findings.map(f=>f.criterion),['req-extra-5']);
  const evidence=review.report.findings[0].evidence;for(const value of [scope.comfy.templates[0].id,scope.comfy.templates[0].fingerprint,scope.comfy.host])assert.ok(evidence.includes(value),value);
  const text=state.run.goalLifecycle.reviews.filter(r=>r.taskId==='desc_gen').at(-1).report.findings.find(f=>f.criterion==='req-extra-4');assert.equal(text.status,'PASS');assert.ok(text.evidence.includes(scope.chat.key));
  assert.notEqual(review.key,old.find(r=>r.taskId==='img_gen').key);assert.deepEqual(state.run.goalLifecycle.reviews.slice(0,old.length),old);assert.equal(h.calls.model,0);assert.equal(h.calls.metadata,0);
  const count=state.run.goalLifecycle.reviews.length;await prepare(h);assert.equal(state.run.goalLifecycle.reviews.length,count);assert.equal(h.calls.model,0);
 });
 for(const [name,mutate]of [
  ['host',r=>r.tasks.find(t=>t.id==='img_gen').attempts.at(-1).providerJob.host='http://127.0.0.1:8910'],
  ['模板指纹',r=>r.localExecutionScope.comfy.templates[0].fingerprint='损坏'],
  ['模板内容',r=>r.localExecutionScope.comfy.templates[0].template.name+='变化'],
  ['分支',r=>r.tasks.find(t=>t.id==='img_gen').data.variantId='other'],
  ['提交来源签名',r=>r.tasks.find(t=>t.id==='img_gen').attempts.at(-1).signature='other'],
  ['文字实际模型',r=>r.tasks.find(t=>t.id==='desc_gen').data.modelId='other::model'],
 ])await check('B '+name+'不符拒绝且不调用模型',async()=>{
  // 直接质量入口检验报告；Host本身的冻结来源闸可能更早拒绝损坏范围。
  const h=reset();mutate(state.run);let result;try{result=await prepare(h);}catch(e){assert.match(String(e),/来源|模板|范围|分支|模型/);}
  if(result){assert.equal(result.blocked,true);const r=name.startsWith('文字')?state.run.goalLifecycle.reviews.filter(r=>r.taskId==='desc_gen').at(-1):imageReview();assert.equal(r.report.verdict,'FAIL');assert.notEqual(r.report.repair,'content-rework');}
  assert.equal(h.calls.model,0);
 });
 await check('C 判据集合顺序幂等，id/instruction/source变化分别新审',async()=>{
  const h=reset();await prepare(h);const first=imageReview().key,count=state.run.goalLifecycle.reviews.length;
  state.run.goalSupervisor.deliverables.reverse();await prepare(h);assert.equal(state.run.goalLifecycle.reviews.length,count);assert.equal(imageReview().key,first);
  const d=state.run.goalSupervisor.deliverables.find(d=>d.id==='req-extra-5');d.title+='（来源核对）';await prepare(h);assert.notEqual(imageReview().key,first);const second=imageReview().key;
  state.run.goalSupervisor.deliverables.find(d=>d.id==='req-extra-5').id='source-only-image';await prepare(h);assert.notEqual(imageReview().key,second);const third=imageReview().key;
  state.run.goalSupervisor.deliverables.find(d=>d.id==='source-only-image').sourceText='只使用上述指定本地ComfyUI模板';await prepare(h);assert.notEqual(imageReview().key,third);assert.equal(h.calls.model,0);
 });
 for(const [name,mutate]of [
  ['host',r=>r.tasks.find(t=>t.id==='img_gen').attempts.at(-1).providerJob.host='http://127.0.0.1:8910'],
  ['模板指纹',r=>r.localExecutionScope.comfy.templates[0].fingerprint='损坏'],
 ])await check('B 质量程序钩子将'+name+'不符报告为FAIL而非内容返工',async()=>{
  const h=reset(),run=state.run,task=run.tasks.find(t=>t.id==='img_gen'),a=task.attempts.at(-1);mutate(run);
  const artifacts=[{id:'jgsSQu8Ngp',assetId:'jgsSQu8Ngp',kind:'image',runId:run.id,boardId:run.boardId,taskId:task.id,attemptId:a.id,revision:run.revision,attemptSignature:a.signature,sourceSignature:a.outputFingerprint,path:'G:/isolated.png'}];
  const report=await api.reviewGoalTaskQuality({run,taskId:task.id,artifacts,criteria:[{id:'req-extra-5',instruction:'核对模板来源',source:'图片只使用上述指定本地ComfyUI模板'}],signal},{readCurrentSource:async()=> 'source',inspectTechnical:async()=>[],inspectCriteria:async(r,t,items,checks)=>api.reviewAgentGoalLocalSources(r,t,items,checks,{signature:()=>t.inputSignature,model:()=>state.card}),visualReview:async()=>{h.calls.model++;throw Error('来源判据不交模型');},loadImage:async()=>{throw Error('无需看图');}});
  assert.equal(report.verdict,'FAIL');assert.equal(report.findings[0].status,'FAIL');assert.notEqual(report.repair,'content-rework');assert.equal(h.calls.model,0);
 });
 await check('B 来源FAIL在混合内容判据前阻断，重复准备仍不冒充PASS',async()=>{
  const h=reset();state.run.tasks.find(t=>t.id==='img_gen').attempts.at(-1).providerJob.host='http://127.0.0.1:8910';
  state.run.goalSupervisor.deliverables.push({id:'content',kind:'image',title:'阅读角静物',sourceText:'无文字、无人物的阅读角静物插画',required:true});
  assert.equal((await prepare(h)).blocked,true);assert.equal(imageReview().report.verdict,'FAIL');assert.equal(h.calls.model,0);assert.equal((await prepare(h)).blocked,true);assert.equal(h.calls.model,0);
 });
 await check('D 完整UNVERIFIED已结算，缺报告/error/intent继续待决',()=>{
  const old=fixture.run.goalLifecycle.reviews.find(r=>r.status==='unknown');assert.equal(api.agentGoalLifecycleReviewPending(old),false);
  for(const patch of [{status:'intent'},{report:undefined},{error:'运输异常'},{finishedAt:undefined},{report:{}}])assert.equal(api.agentGoalLifecycleReviewPending({...old,...patch}),true);
  reset();assert.equal(api.agentGoalHasPendingReceipt(state.run),false);assert.equal(api.agentKnownGoalResumeBlockReason(state.run,{boardId:'xlQAX5lr',conversationId:'AopDbzOp0ad-gaSQnx'}),'');
  state.run.goalLifecycle.reviews.find(r=>r.status==='unknown').report=undefined;assert.equal(api.agentGoalHasPendingReceipt(state.run),true);assert.notEqual(api.agentKnownGoalResumeBlockReason(state.run,{boardId:'xlQAX5lr',conversationId:'AopDbzOp0ad-gaSQnx'}),'');
 });
 await check('D 自动恢复评估只阻断真正待决的质检',()=>{
  reset();const run=state.run,authorization={schemaVersion:1,source:'goal-supervisor',runId:run.id,boardId:run.boardId,revision:run.revision,goal:run.goal,autoResume:true,pauseReason:'none'},budget={remainingCalls:5,remainingCost:0};assert.equal(api.assessGoalRecovery({run,authorization,budget}).allowed,true);
  run.goalLifecycle.reviews.find(r=>r.status==='unknown').report=undefined;assert.equal(api.assessGoalRecovery({run,authorization,budget}).allowed,false);
 });
 await check('内容判据仍调用看图模型、同源同判据仅调用一次',async()=>{
  const h=reset();state.run.goalSupervisor.deliverables.push({id:'content',kind:'image',title:'阅读角静物',sourceText:'无文字、无人物的阅读角静物插画',required:true});
  await prepare(h);assert.equal(h.calls.model,1);const report=imageReview().report;assert.equal(report.verdict,'PASS');assert.deepEqual(report.findings.map(f=>f.criterion).sort(),['content','req-extra-5']);await prepare(h);assert.equal(h.calls.model,1);
 });
 await check('同key完整UNVERIFIED仍阻断，不冒充PASS、不重复收费',async()=>{
  const h=reset();state.run.goalSupervisor.deliverables.push({id:'content',kind:'image',title:'阅读角静物',sourceText:'无文字、无人物的阅读角静物插画',required:true});h.ports.callChat=async(_c,msgs)=>{h.calls.model++;const req=JSON.parse(msgs[0].text);return{text:JSON.stringify({status:'UNVERIFIED',findings:req.criteria.map(c=>({criterion:c.id,status:'UNVERIFIED',evidence:'细节无法核实',artifactIds:req.artifacts.map(a=>a.id)}))})};};
  assert.equal((await prepare(h)).blocked,true);assert.equal(imageReview().status,'unknown');assert.equal(api.agentGoalLifecycleReviewPending(imageReview()),false);assert.equal((await prepare(h)).blocked,true);assert.equal(h.calls.model,1);
 });
 await check('非本地run来源判据仍走既有模型审核',async()=>{
  const h=reset();delete state.run.localExecutionScope;state.run.goalSupervisor.deliverables=state.run.goalSupervisor.deliverables.filter(d=>d.id==='req-extra-5');
  await prepare(h);assert.equal(h.calls.model,1);assert.equal(imageReview().report.verdict,'PASS');
 });
 await check('B 正式manifest映射也不把未完成复用要求交图片模型',async()=>{
  const h=reset(),coverage=state.run.goalSupervisor.deliverables.map(d=>({deliverableId:d.id,taskIds:[d.kind==='text'?'desc_gen':'img_gen'],evidence:'原任务实际产物'}));
  const result=await h.host.verifyAgentGoalDelivery(state.run.id,coverage,signal);assert.equal(result.ok,false,'缺真实复用与布局回执不得交付');assert.deepEqual(imageReview().report.findings.map(f=>f.criterion),['req-extra-5']);assert.equal(h.calls.model,0);
 });
 await check('B 服务商显示名称变化不改变已提交的实际模型身份',async()=>{
  const h=reset();state.card.name='本地服务新显示名称';assert.equal((await prepare(h)).blocked,false);const report=state.run.goalLifecycle.reviews.filter(r=>r.taskId==='desc_gen').at(-1).report;assert.equal(report.findings.find(f=>f.criterion==='req-extra-4').status,'PASS');assert.equal(h.calls.model,0);
 });
}finally{
 assert.equal(JSON.stringify(fixture),original,'内存夹具原样');assert.equal(hash(await readAgentFixture(fixturePath)),expectedHash,'磁盘夹具原样');assert.equal(network,0);globalThis.fetch=oldFetch;delete globalThis.__reviewScope;
 console.log(JSON.stringify({passed,failed,network,fixtureHash:expectedHash}));
}
if(failed)process.exitCode=1;
