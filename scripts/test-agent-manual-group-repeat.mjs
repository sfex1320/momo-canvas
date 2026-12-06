const { agentRuntimeFunction, loadAgentImageModelGuards } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
const agentFunction = await agentRuntimeFunction();
const imageGuards=await loadAgentImageModelGuards({exactAgentModel:()=>({id:'original',name:'原静态图片模型',model:'fixture-static-image',protocol:'openai'})});
const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 原groupedManual宿主/控制器、真实临时PNG/JSON；不执行旧测试或App/模型。
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';

const base=agentEvidenceDir('manual-group-repeat');
const dir=path.resolve(process.env.MOMO_MANUAL_GROUP_REPEAT_EVIDENCE??base+'/green').replaceAll('\\','/');
await fs.mkdir(dir,{recursive:true});
const sha=v=>createHash('sha256').update(v).digest('hex');
const nested=await fs.readFile('scripts/test-agent-nested-group-output.mjs','utf8');
const shared=await fs.readFile('scripts/test-agent-shared-output.mjs','utf8');
const prefix=nested.slice(0,nested.indexOf('\nconst tests=[];'));
const grouped=shared.slice(shared.indexOf('async function groupedManual('),shared.indexOf("await test('普通组成员imageGen/Comfy"));
assert(prefix.includes('async function fixture(')&&/}\r?\n$/.test(grouped));
let host=prefix.replace("root=agentEvidenceDir('nested-group-output')",`root='${dir}'`)
 .replace("export * from './src/core/agentRuntime/assetReplacement';","export * from './src/core/agentRuntime/assetReplacement';export * from './src/core/agentRuntime/outputConsumerReceipts';export * from './src/core/agentRuntime/outputConsumers';export {agentManualMediaGroupContext} from './src/core/agentRuntime/groupedOutputConsumers';export {agentFingerprint} from './src/core/agentRuntime/fingerprint';export {semanticSignature} from './src/core/canvasTask/plan';export {affectedAgentTasks} from './src/core/agentRuntime/plan';")
 .replace('bundle:true,write:false,','bundle:true,write:false,metafile:true,')
 .replace(/await fs\.writeFile\(file,built\.outputFiles\[0\]\.text(?:,\{flag:'wx'\})?\);/,match=>match+"await fs.writeFile(root+'/inputs.json',JSON.stringify(built.metafile,null,2));");
host="import fsSync from 'node:fs';\n"+host+'\n'+grouped+'\nexport {groupedManual,api,canonical,signal};';
const hostFile=dir+'/fixture-host.mjs';await fs.writeFile(hostFile,host);
const {groupedManual,api,canonical,signal}=await import('file:///'+hostFile);

// 实际原reworkAgentTask函数体；仅注入既有内存/本地JSON端口，调用不含instruction的原分支。
const runtime=await fs.readFile('src/core/agentRuntime/runtime.ts','utf8');
const begin=runtime.indexOf('export async function reworkAgentTask('),end=runtime.indexOf('\n}',begin)+2;
const reworkSource=runtime.slice(begin,end);assert(reworkSource.includes('onOwnMutation?.("reworked")'));
const req=createRequire(path.resolve('package.json')),esbuild=createRequire(req.resolve('vite'))('esbuild');
const js=(await esbuild.transform(reworkSource.replace(/^export /,''),{loader:'ts',target:'es2022'})).code;
const makeRework=agentFunction('ports',`const {assertInputMutationReady,getAgentRun,affectedAgentTasks,agentTaskNode,useRunTasks,hasCanvasNodeFlight,agentFingerprint,agentTaskSignature,agentTaskOutputFingerprint,useBoard,flushBoards,changeAgentRun,event,publishAgentQuality,freezeAgentModel,collectUpstream}=ports;const running=new Set(),locks=new Set();${js};return reworkAgentTask;`);
await fs.writeFile(dir+'/rework-original.ts',reworkSource);
async function rework(f){const before=structuredClone(f.runs),outputs=structuredClone(f.f.board.nodes.find(n=>n.id==='run_p').data);const fn=makeRework({
 assertInputMutationReady:id=>assert(!api.hasPendingAgentAssetReplacement(f.runs.find(r=>r.id===id))),
 getAgentRun:id=>f.runs.find(r=>r.id===id),affectedAgentTasks:api.affectedAgentTasks,
 agentTaskNode:(_r,t)=>f.f.board.nodes.find(n=>n.id===t.nodeId),useRunTasks:{getState:()=>({tasks:{}})},hasCanvasNodeFlight:()=>false,
 agentFingerprint:api.agentFingerprint,agentTaskSignature:f.ports.producerSignature,agentTaskOutputFingerprint:f.ports.outputFingerprint,
 useBoard:{getState:()=>f.f.board},flushBoards:f.ports.flushBoards,changeAgentRun:f.ports.changeRun,
 freezeAgentModel:imageGuards.freezeAgentModel,collectUpstream:id=>{assert(!f.f.board.edges.some(edge=>edge.target===id),'本手动输出生产者没有上游输入');return{images:[]};},
 event:(type,message,taskId)=>({id:crypto.randomUUID(),at:Date.now(),type,message,taskId}),publishAgentQuality:()=>{}
 });await fn('run','p');assert.equal(f.runs[0].revision,before[0].revision+1);assert.equal(f.runs[0].tasks[0].status,'pending');
 assert.deepEqual(f.runs[0].tasks[0].outputAssetIds,before[0].tasks[0].outputAssetIds);
 assert.deepEqual(f.f.board.nodes.find(n=>n.id==='run_p').data,outputs);
 assert.deepEqual(f.runs.map(r=>r.tasks.map(t=>t.attempts)),before.map(r=>r.tasks.map(t=>t.attempts)));
 assert.deepEqual(f.runs.map(r=>r.limits),before.map(r=>r.limits));
}
async function first(name,kind='imageGen'){const f=await groupedManual(name,kind);await f.api.replace(f.request);assert.equal(f.runs[0].assetReplacement.phase,'committed');assert.deepEqual(f.f.board.nodes.find(n=>n.id==='run_p').data.results,[f.f.assets.old.path,f.f.assets.next.path]);await rework(f);return f;}
const second=f=>({...f.request,oldAssetId:'next',newAssetId:'old'});
const tests=[];
async function test(name,fn){try{await fn();tests.push({name,status:'PASS'});console.log('PASS '+name)}catch(e){tests.push({name,status:'FAIL',error:String(e),stack:e.stack});console.log('FAIL '+name+' '+e)}}

await test('imageGen/Comfy原A→B、原返工pending、B→A：历史完整且唯一当前picked发布',async()=>{for(const kind of ['imageGen','comfy']){
 const f=await first('repeat-'+kind,kind),before=structuredClone(f.runs),previous=structuredClone(f.runs[0].assetReplacement),layout=canonical(f.f.board.nodes.map(({data,...n})=>n)),edges=canonical(f.f.board.edges);
 const request=second(f);assert.equal(request.consumers.manualOutput.board.nodes.find(n=>n.id==='run_p').data.picked,1);await f.api.replace(request);
 const record=f.runs[0].assetReplacement;assert.equal(record.phase,'committed');assert.notEqual(record.id,previous.id);assert.deepEqual(record.previous,previous);
 assert.deepEqual(f.f.board.nodes.find(n=>n.id==='run_p').data.results,[f.f.assets.old.path,f.f.assets.next.path,f.f.assets.old.path]);assert.equal(f.f.board.nodes.find(n=>n.id==='run_p').data.picked,2);
 assert.deepEqual(f.runs[0].tasks[0].outputAssetIds,['old']);assert.equal(f.runs[0].tasks[0].status,'succeeded');assert.equal(f.runs[0].revision,4);assert.equal(f.f.undo,2);
 for(const peer of f.runs.slice(1)){assert.equal(peer.revision,3);assert(peer.tasks.every(t=>t.status==='pending'));assert.equal(peer.outputConsumerReceipts.length,2);assert(peer.outputConsumerReceipts.every(r=>r.phase==='committed'));assert.equal(peer.contextSignatures.run_p,record.sharedOutput.newContextSignature);}
 assert.deepEqual(f.runs.map(r=>r.tasks.map(t=>t.attempts)),before.map(r=>r.tasks.map(t=>t.attempts)));assert.deepEqual(f.runs.map(r=>r.limits),before.map(r=>r.limits));assert.equal(canonical(f.f.board.edges),edges);assert.equal(canonical(f.f.board.nodes.map(({data,...n})=>n)),layout);
 await f.cold();await f.api.verifyCommitted('run',signal());assert.equal(canonical(f.runs[0].assetReplacement.previous),canonical(previous));
}});
if(!process.argv.includes('--red')){
await test('第二次prepared真实JSON同ID冷恢复：完整候选/picked proof及旧事务保持、重复零CAS',async()=>{for(const kind of ['imageGen','comfy']){
 const f=await first('cold-'+kind,kind),request=second(f);f.interrupt='prepared';await assert.rejects(f.api.replace(request),/真实人工JSON中断/);const original=structuredClone(f.runs[0].assetReplacement),id=original.id;
 assert.deepEqual(original.beforeOutputs.results,[f.f.assets.old.path,f.f.assets.next.path]);assert.equal(original.beforeOutputs.picked,1);assert.deepEqual(original.sharedOutput.scope.manualOutput.board.nodes.find(n=>n.id==='run_p').data.results,original.beforeOutputs.results);
 f.interrupt='';await f.cold();await f.api.recover('run','finish',signal());assert.equal(f.runs[0].assetReplacement.id,id);assert.equal(f.runs[0].assetReplacement.phase,'committed');assert.equal(canonical(f.runs[0].assetReplacement.previous),canonical(original.previous));assert.equal(f.f.undo,2);const writes=f.writes;await f.api.recover('run','finish',signal());assert.equal(f.writes,writes);await f.api.verifyCommitted('run',signal());
}});
await test('历史可多项但count=2、非法picked、非唯一或不符当前资产仍零新增CAS',async()=>{for(const [name,change]of [
 ['count',f=>f.f.board.nodes.find(n=>n.id==='run_p').data.count=2],['picked-negative',f=>f.f.board.nodes.find(n=>n.id==='run_p').data.picked=-1],['picked-oob',f=>f.f.board.nodes.find(n=>n.id==='run_p').data.picked=2],['picked-fraction',f=>f.f.board.nodes.find(n=>n.id==='run_p').data.picked=0.5],['asset-multiple',f=>f.runs[0].tasks[0].outputAssetIds=['next','old']],['asset-mismatch',f=>f.runs[0].tasks[0].outputAssetIds=['old']],['picked-mismatch',f=>f.f.board.nodes.find(n=>n.id==='run_p').data.picked=0]
 ]){const f=await first('deny-'+name),writes=f.writes,undo=f.f.undo;change(f);await assert.rejects(async()=>f.api.replace(second(f)));assert.equal(f.writes,writes,name);assert.equal(f.f.undo,undo,name);}});
await test('第二次采用布局/边漂移拒绝；prepared冷proof伪造picked不能对应别的当前资产',async()=>{
 for(const [name,change]of [['layout',f=>f.f.board.nodes.find(n=>n.id==='outer').style.width++],['edge',f=>f.f.board.edges.push({id:'late-member',source:'run_q',target:'run_c'})]]){const f=await first('drift-'+name),request=second(f),writes=f.writes;request.beforePrepare=async()=>change(f);await assert.rejects(f.api.replace(request));assert.equal(f.writes,writes);assert.equal(f.f.undo,1);}
 const f=await first('proof-picked'),request=second(f);f.interrupt='prepared';await assert.rejects(f.api.replace(request),/真实人工JSON中断/);const record=structuredClone(f.runs[0].assetReplacement),shared=record.sharedOutput,board=shared.scope.manualOutput.board;
 board.nodes.find(n=>n.id==='run_p').data.picked=0;for(const peer of shared.beforePeers)peer.contextSignatures.run_p=api.semanticSignature(board.nodes.find(n=>n.id==='run_p'),board.edges);const owner={...shared.ownerBefore,assetReplacement:record.previous},runs=[owner,...shared.beforePeers];shared.scope=api.agentManualOutputConsumerScope(runs,board,record.runId,record.taskId,shared.scope.consumers,api.agentFingerprint);record.manualCompletion.context=api.agentManualMediaGroupContext(runs,board,record.runId,record.taskId,api.agentFingerprint,false,shared.scope);record.groupScope=record.manualCompletion.context.groupScope;
 assert.throws(()=>api.validateAgentManualSharedOutputRecord(record),/当前选片与唯一原资产/);
});
}
const inputs=JSON.parse(await readAgentFixture(dir+'/inputs.json','utf8'));assert(Object.keys(inputs.inputs).includes('src/core/agentRuntime/outputConsumers.ts'));
const result={status:tests.some(t=>t.status==='FAIL')?'FAIL':'PASS_CONTROLLED_GROUPED_MANUAL_REPEAT',tests,pass:tests.filter(t=>t.status==='PASS').length,fail:tests.filter(t=>t.status==='FAIL').length,targetRoot:process.cwd(),productionSHA256:sha(await fs.readFile('src/core/agentRuntime/outputConsumers.ts')),reworkSourceSHA256:sha(reworkSource),originalGroupedManualSHA256:sha(grouped),appCalls:0,modelCalls:0,networkCalls:0,qualification:'原replacer/receipts/validators/rework函数与受控本地PNG/JSON；非App/native/真实模型验收'};
await fs.writeFile(dir+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));if(result.fail)process.exitCode=1;
