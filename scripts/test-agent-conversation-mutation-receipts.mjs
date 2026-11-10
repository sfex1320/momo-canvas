const { agentEvidenceDir, readAgentFixture } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 逐字复用原路由宿主，执行当前生产Engine；仅模型与能力IO受控，不调用真实服务。
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';import {createHash} from 'node:crypto';
const root=process.cwd(),out=path.join(agentEvidenceDir('conversation-mutation-receipts'));
await fs.mkdir(out,{recursive:true});const route=await fs.readFile('scripts/test-agent-routing.mjs','utf8'),boundary=/\r?\n[ \t]*await engine\.sendAgentMessage\(\);/,at=route.search(boundary);assert(at>0);
let prefix=route.slice(0,at).replace('createRequire(import.meta.url)',`createRequire(${JSON.stringify(pathToFileURL(path.join(root,'scripts/test-agent-routing.mjs')).href)})`);
prefix=prefix.replace("entryPoints:[resolve('src/core/agentEngine.ts')]",`entryPoints:[${JSON.stringify(path.join(root,'src/core/agentEngine.ts'))}]`);
const body=`
state.mode='chat';state.attachments=[];const rows=[];
for(const [tool,kind,operation,status]of [['canvas.apply_group_inputs','agent-group-adoption','adopt','committed'],['canvas.apply_group_inputs','agent-group-adoption','abandon','abandoned'],['canvas.apply_task_parameters','agent-parameter-adoption',undefined,'committed']]){
 for(const scenario of ['success','cancel','error','wrong-board','bad-status']){
  state.messages=[];state.draft='按原任务采用这次修改';q.answer=scenario==='cancel'?'再想想':'确认执行';
  const receipt={kind,status,operation,runId:'original_mutation',boardId:scenario==='wrong-board'?'other':'board',modelsAdded:0};if(scenario==='bad-status')receipt.status='running';
  q.toolResult={kind:'error',error:'禁止后续能力调用'};q.toolResults=scenario==='error'?[{kind:'error',error:'原状态变化'}]:[{kind:'confirm',prompt:'确认采用原任务变更？'},{kind:'done',text:'原任务变更已采用，本次未生成。',data:receipt}];
  q.chatReplies=[JSON.stringify({action:'tool',tool,args:{handle:'original_private_handle'}}),JSON.stringify({action:'image',prompt:'不得继续生成'})];
  const before={chats:q.chats,images:q.requests.length};await engine.sendAgentMessage();
  assert.equal(q.chats-before.chats,1,tool+'/'+scenario+' 不得再请求模型');assert.equal(q.requests.length,before.images,'不得生成');
  const last=state.messages.at(-1);if(scenario==='success')assert.equal(last.agentRunId,'original_mutation');else assert.notEqual(last.agentRunId,'original_mutation');
  if(scenario==='wrong-board'||scenario==='bad-status')assert.match(last.text,/待核对/);
  rows.push({tool,operation,scenario,status:'PASS'});
 }
}
globalThis.__mutationReceiptResult=rows;
}finally{delete globalThis.__qa;await unlink(join(dir,'engine.cjs')).catch(()=>{});await rmdir(dir);}`;
const host=path.join(out,'root-engine-host.mjs');await fs.writeFile(host,prefix+body,{flag:'wx'});await import(pathToFileURL(host).href);const rows=globalThis.__mutationReceiptResult;delete globalThis.__mutationReceiptResult;assert.equal(rows.length,15);
const result={status:'PASS_CONTROLLED_CURRENT_ENGINE_MUTATION_RECEIPTS',pass:15,fail:0,sourceSHA256:createHash('sha256').update(await fs.readFile('src/core/agentEngine.ts')).digest('hex'),tests:rows,realModelCalls:0,appCalls:0};await fs.writeFile(path.join(out,'root-engine-result.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({status:result.status,pass:15,fail:0,realModelCalls:0}));
