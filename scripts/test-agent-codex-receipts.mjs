const { agentEvidenceDir, readAgentFixture } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
import assert from 'node:assert/strict';import fs from 'node:fs/promises';
import {agentCodexReceipt,validateAgentCodexReceipt,validateAgentCodexReceipts,assertAgentCodexReceiptTransition} from '../src/core/agentRuntime/codexReceipt.ts';
import {agentLongTaskRecords} from '../src/core/agentRuntime/longTaskRecords.ts';
import path from 'node:path';
import {actualStore,memoryDisk,fixtureRun} from './test-agent-cold-storage.mjs';
const dir=agentEvidenceDir('codex-receipts');await fs.mkdir(dir,{recursive:true});
function fixture(){const task={id:'task',nodeId:'node',kind:'imageGen',dependsOn:[],status:'succeeded',outputAssetIds:['asset'],attempts:[{id:'attempt',status:'done',startedAt:1,finishedAt:2,assetIds:['asset']}]},run={id:'run',boardId:'board',revision:1,updatedAt:2,tasks:[task]},record={schemaVersion:1,id:'journal-task',revision:3,state:'complete',requestSha256:'a'.repeat(64),threadId:'provider-thread',turnId:'provider-turn',scope:{runId:'run',boardId:'board',taskId:'task',nodeId:'node',attemptId:'attempt',inputSignature:'b'.repeat(64)},outputs:[{itemId:'image-item',sha256:'c'.repeat(64)}],prompt:'SECRET-PROMPT',executable:'SECRET-PATH'};task.attempts[0].codexOriginalReceipt=agentCodexReceipt(run,task,record,['asset']);return{run,task,attempt:task.attempts[0],record};}
const tests=[];async function test(name,fn){try{await fn();tests.push({name,status:'PASS'})}catch(e){tests.push({name,status:'FAIL',error:String(e)})}}
await test('最小真实回执字段/JSON持久化，不把本地journal当provider任务，不带正文/路径/SHA出投影',async()=>{const {run}=fixture();await fs.writeFile(dir+'/run.json',JSON.stringify(run));const cold=JSON.parse(await fs.readFile(dir+'/run.json','utf8'));validateAgentCodexReceipts([cold]);const p=agentLongTaskRecords(cold)[0];assert.equal(p.provider_kind,'codex');assert.equal(p.provider_task_id,'provider-turn');assert.equal(p.provider_task_source,'codex-turn');assert.equal(p.provider_thread_id,'provider-thread');assert.equal(p.provider_turn_id,'provider-turn');assert.equal(p.original_task_ref,'codex-original-tasks#journal-task');assert.equal(p.thread_id,'run');assert.equal(p.thread_source,'momo-run');assert.equal(p.idempotency_key,null);assert(p.missing_fields.includes('idempotency_key'));assert(!JSON.stringify(p).includes('SECRET'));assert(!JSON.stringify(p).includes('a'.repeat(64)));assert(!JSON.stringify(cold).includes('SECRET'));});
await test('旧记录无凭证保持null；未知turn不得借journal或请求SHA造任务ID',()=>{const q=fixture();delete q.attempt.codexOriginalReceipt;let p=agentLongTaskRecords(q.run)[0];assert.equal(p.provider_kind,null);assert.equal(p.provider_task_id,null);assert.equal(p.provider_thread_id,null);assert.equal(p.provider_turn_id,null);assert.equal(p.original_task_ref,null);assert(p.missing_fields.includes('provider_thread_id'));assert(p.missing_fields.includes('provider_turn_id'));assert(p.missing_fields.includes('provider_task_id'));q.record.threadId=null;q.record.turnId=null;q.attempt.codexOriginalReceipt=agentCodexReceipt(q.run,q.task,q.record,['asset']);p=agentLongTaskRecords(q.run)[0];assert.equal(p.provider_kind,'codex');assert.equal(p.provider_task_id,null);assert.equal(p.provider_task_source,null);assert(p.missing_fields.includes('provider_task_id'));});
await test('跨run/task/attempt/board/node、非法SHA和未知字段拒绝，不比较两种不同签名',()=>{for(const change of [r=>r.scope.runId='foreign',r=>r.scope.taskId='foreign',r=>r.scope.attemptId='foreign',r=>r.scope.boardId='foreign',r=>r.scope.nodeId='foreign',r=>r.scope.inputSignature='not-sha',r=>r.prompt='forbidden',r=>r.threadId=null]){const q=fixture(),r=structuredClone(q.attempt.codexOriginalReceipt);change(r);assert.throws(()=>validateAgentCodexReceipt(q.run,q.task,q.attempt,r));}const q=fixture();q.attempt.signature='Agent签名并非scope文件签名';validateAgentCodexReceipts([q.run]);});
await test('非图片/非完成/并存Comfy凭证/重复item或资产映射拒绝',()=>{for(const change of [q=>q.task.kind='comfy',q=>q.attempt.status='blocked',q=>q.attempt.status='unknown',q=>q.attempt.providerJob={kind:'comfy'},q=>q.attempt.assetIds=['other'],q=>q.attempt.codexOriginalReceipt.outputs.push({...q.attempt.codexOriginalReceipt.outputs[0]})]){const q=fixture();change(q);assert.throws(()=>validateAgentCodexReceipts([q.run]));}});
await test('同一journal或同一provider thread/turn不能被另一attempt认领',()=>{for(const duplicate of ['journal','turn']){const a=fixture(),b=fixture();b.run.id='run-two';b.record.scope.runId=b.run.id;if(duplicate==='turn')b.record.id='journal-two';else{b.record.threadId='other-thread';b.record.turnId='other-turn';}b.attempt.codexOriginalReceipt=agentCodexReceipt(b.run,b.task,b.record,['asset']);assert.throws(()=>validateAgentCodexReceipts([a.run,b.run]),/重复认领/);}});
await test('原凭证不可删除、覆盖身份或回退revision；同记录只准补齐未知thread/turn',()=>{const q=fixture(),old=q.attempt.codexOriginalReceipt;for(const change of [r=>r.recordId='other',r=>r.requestSha256='d'.repeat(64),r=>r.scope.nodeId='other',r=>r.turnId='other',r=>r.outputs[0].assetId='other',r=>r.journalRevision=2]){const next=structuredClone(old);change(next);assert.throws(()=>assertAgentCodexReceiptTransition(old,next));}assert.throws(()=>assertAgentCodexReceiptTransition(old,undefined));const unknown={...structuredClone(old),threadId:null,turnId:null};assertAgentCodexReceiptTransition(unknown,old);assertAgentCodexReceiptTransition(old,JSON.parse(JSON.stringify(old)));});
await test('完整store队列在updater原地篡改时隔离凭证；拒绝后live和磁盘均保留原历史',async()=>{
 // 使用完整生产Store及其全部校验，不再手工摘取队列或以空桩代替新增守门。
 const fullFixture=()=>{
  const {run:partial}=fixture(),task=partial.tasks[0];
  return {...fixtureRun(partial.id,partial.boardId),revision:1,updatedAt:2,status:'succeeded',tasks:[{...task,goal:'保留本次图片与原Codex凭证',data:{prompt:'离线图片任务'},inputs:[],agent:'production',skills:[],priority:50,quality:[],attempts:task.attempts.map(a=>({...a,signature:'Agent签名并非scope文件签名',estimatedCost:0}))}]};
 };
 const setup=async(label,run)=>{
  const folder=path.join(dir,label);await fs.mkdir(folder,{recursive:true});
  const disk=memoryDisk({'agent-runtime.json':[run]}),hotFile=path.join(folder,'agent-runtime.json');
  await fs.writeFile(hotFile,JSON.stringify([run]));
  // 内存端口之外同步保存实际JSON；拒绝路径还须证明已有磁盘文件逐字不变。
  const port={...disk.port,save:async(file,value)=>{await disk.port.save(file,value);const target=path.join(folder,file);await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,JSON.stringify(value));}};
  const store=await actualStore({port});store.configureAgentLedgerBoards(async()=>({openBoardIds:['board'],archivedBoardIds:[],protected:false}));
  await store.loadAgentRuns();store.validateAgentRunRecords(store.useAgentRuns.getState().runs);disk.resetTrace();
  return {store,disk,hotFile};
 };
 const changes=[['record-id',r=>r.tasks[0].attempts[0].codexOriginalReceipt.recordId='other'],['remove-receipt',r=>delete r.tasks[0].attempts[0].codexOriginalReceipt],['asset-owner',r=>r.tasks[0].attempts[0].codexOriginalReceipt.outputs[0].assetId='other']];
 for(const [label,change] of changes){
  const {store,disk,hotFile}=await setup(label,fullFixture()),before=JSON.stringify(store.useAgentRuns.getState().runs),beforeDisk=JSON.stringify(disk.snapshot()),beforeFile=await fs.readFile(hotFile,'utf8');
  await assert.rejects(store.changeAgentRuns(runs=>{change(runs[0]);return runs}));
  assert.equal(JSON.stringify(store.useAgentRuns.getState().runs),before);assert.equal(JSON.stringify(disk.snapshot()),beforeDisk);assert.equal(await fs.readFile(hotFile,'utf8'),beforeFile);assert.equal(disk.trace.filter(e=>e.operation==='after-save').length,0);
 }
 {
  const run=fullFixture();delete run.tasks[0].attempts[0].codexOriginalReceipt;
  const {store,disk,hotFile}=await setup('malformed-new-receipt',run),before=JSON.stringify(store.useAgentRuns.getState().runs),beforeDisk=JSON.stringify(disk.snapshot()),beforeFile=await fs.readFile(hotFile,'utf8');
  await assert.rejects(store.changeAgentRuns(runs=>{runs[0].tasks[0].attempts[0].codexOriginalReceipt={schemaVersion:99};return runs}));
  assert.equal(JSON.stringify(store.useAgentRuns.getState().runs),before);assert.equal(JSON.stringify(disk.snapshot()),beforeDisk);assert.equal(await fs.readFile(hotFile,'utf8'),beforeFile);assert.equal(disk.trace.filter(e=>e.operation==='after-save').length,0);
 }
 const {store,disk,hotFile}=await setup('valid-save',fullFixture());
 await store.changeAgentRuns(runs=>runs.map(r=>({...r,status:'paused'})));
 assert.equal(disk.trace.filter(e=>e.operation==='after-save').length,2);
 const saved=JSON.parse(await fs.readFile(hotFile,'utf8'));assert.equal(saved[0].status,'paused');validateAgentCodexReceipts(saved);store.validateAgentRunRecords(saved);assert.deepEqual(saved,disk.files.get('agent-runtime.json'));
});
const result={at:new Date().toISOString(),scope:'原凭证纯函数/只读长任务投影/完整生产Store与全部校验、冷存储初始化和实际JSON；受控record及持久端口，不是真实provider回执或native验收',tests,pass:tests.filter(t=>t.status==='PASS').length,fail:tests.filter(t=>t.status==='FAIL').length,newMomoGeneration:0};await fs.writeFile(dir+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));if(result.fail)process.exitCode=1;
