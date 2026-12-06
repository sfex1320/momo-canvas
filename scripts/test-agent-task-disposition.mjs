const { agentEvidenceDir, readAgentFixture } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import syncFs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const root=process.cwd(),main=root,require=createRequire(main+'/package.json'),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
globalThis.fetch=()=>{throw Error('本专项禁止真实网络或模型')};
const fixture=JSON.parse(await readAgentFixture(process.env.AGENT_TASK_DISPOSITION_FIXTURE??main+'/scripts/fixtures/agent-task-disposition.json','utf8'));
const original=JSON.stringify(fixture),run=fixture.runs.find(r=>r.id===fixture.runId),grant=structuredClone(fixture.grant);
const candidate=root+'/src/core/agentRuntime/taskDisposition.ts';
let api={};
if(syncFs.existsSync(candidate)){
 const built=await build({logLimit:0,loader:{'.md':'text'},entryPoints:[candidate],bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:[{name:'仅G稀疏源码回退',setup(b){b.onResolve({filter:/^\./},a=>{let file=path.resolve(a.resolveDir,a.path);for(const suffix of ['','.ts','.tsx'])if(syncFs.existsSync(file+suffix)&&syncFs.statSync(file+suffix).isFile())return{path:file+suffix};const rel=path.relative(root,file);if(!rel.startsWith('..'))for(const suffix of ['','.ts','.tsx'])if(syncFs.existsSync(main+'/'+rel+suffix)&&syncFs.statSync(main+'/'+rel+suffix).isFile())return{path:main+'/'+rel+suffix};});}}]});
 const m={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,require);api=m.exports;
}
assert.equal(typeof api.createAgentTaskDispositionProof,'function','RED：必须有原任务源绑定的显式永久封存入口，不能清掉generation unknown');
let checks=1;
const live={boardId:fixture.board.activeId,conversationId:fixture.conversationId,nodes:structuredClone(fixture.board.nodes),edges:structuredClone(fixture.board.edges),runs:structuredClone(fixture.runs)};
const proof=api.createAgentTaskDispositionProof(run,grant,live,Date.parse(grant.approvedAt)+1),disposed={...structuredClone(run),limits:{...run.limits,maxCalls:12},taskDispositions:[proof]};
api.validateAgentTaskDispositions(disposed);api.assertAgentTaskDispositionTransition(run,disposed);api.assertAgentTaskDispositionLive(disposed,live);
assert.equal(proof.originalCalls,8);assert.equal(proof.tasks.length,2);assert.deepEqual(disposed.tasks,run.tasks);assert.equal(disposed.tasks.find(t=>t.id==='script_rework_1_exec').attempts.at(-1).status,'unknown');checks+=7;
for(const change of [g=>g.runId='other',g=>g.baseRevision++,g=>g.taskIds.push('script_generation'),g=>g.canonicalTaskIds=['script_rework_1'],g=>g.originalCallsUsed--,g=>g.expectedOriginalMaxCalls=11,g=>g.approvedMaxCost=1,g=>g.maxRounds=17,g=>g.preserveUnknown=false]){const g=structuredClone(grant);change(g);assert.throws(()=>api.createAgentTaskDispositionProof(run,g,live));checks++;}
for(const change of [r=>r.tasks.find(t=>t.id==='script_rework_1_exec').attempts.at(-1).status='done',r=>r.tasks.find(t=>t.id==='script_generation').attempts.at(-1).textOutput+='改稿',r=>r.limits.maxCalls=13,r=>r.goalSupervisor.deliverables.pop(),r=>r.taskDispositions[0].grant.taskIds.pop()]){const r=structuredClone(disposed);change(r);assert.throws(()=>api.validateAgentTaskDispositions(r));checks++;}
const progressed=structuredClone(disposed);progressed.planningCalls++;progressed.goalSupervisor.round++;progressed.goalSupervisor.receipts.push({id:'controlled-next',status:'accepted'});api.validateAgentTaskDispositions(progressed);checks++;
const moved=structuredClone(live);for(const n of moved.nodes)n.position.x+=123;const group={id:'controlled-record-group',type:'group',position:{x:0,y:0},data:{status:'idle',title:'任务定义/记录'}};moved.nodes.push(group);for(const id of ['brief',grant.taskIds[0]])moved.nodes.find(n=>n.id===run.tasks.find(t=>t.id===id).nodeId).parentId=group.id;api.assertAgentTaskDispositionLive(disposed,moved);checks++;
for(const owner of ['self','same-board','cross-board'])for(const field of ['inputs','groupInputs','contextSignatures']){const s=structuredClone(moved),r=structuredClone(run);s.runs=s.runs.map(v=>v.id===r.id?r:v);const consumer=owner==='self'?r:s.runs.find(v=>v.id!==r.id&&v.tasks.length);if(owner==='cross-board')consumer.boardId='controlled-other-board';if(field==='contextSignatures')consumer.contextSignatures={[group.id]:'controlled-source'};else if(field==='inputs')consumer.tasks[0].inputs=[group.id];else consumer.tasks[0].groupInputs={baseDependsOn:[],bindings:[{groupId:group.id,taskIds:[],contextNodeIds:[]}],contextSignatures:{}};assert.throws(()=>api.createAgentTaskDispositionProof(r,grant,s),'RED：封存成员的祖先group不能仍被实际输入/context引用');checks++;}
for(const board of [run.boardId,'controlled-other-board']){const s=structuredClone(moved),peer=s.runs.find(v=>v.id!==run.id&&v.tasks.length);peer.boardId=board;peer.tasks.push({...structuredClone(peer.tasks[0]),id:grant.taskIds[0],nodeId:'controlled-peer-local-'+board,dependsOn:[],inputs:[],groupInputs:undefined});peer.tasks[0].dependsOn=[grant.taskIds[0]];peer.tasks[0].groupInputs={baseDependsOn:[grant.taskIds[0]],bindings:[{groupId:'unrelated-peer-group',taskIds:[grant.taskIds[0]],contextNodeIds:[]}],contextSignatures:{}};api.createAgentTaskDispositionProof(run,grant,s);checks++;}
for(const ref of [`${run.id}:${grant.taskIds[0]}`,{runId:run.id,taskId:grant.taskIds[0]},{sourceRunId:run.id,sourceTaskId:grant.taskIds[0]}]){const s=structuredClone(moved),peer=s.runs.find(v=>v.id!==run.id&&v.tasks.length);peer.boardId='controlled-other-board';peer.tasks[0].inputs=[ref];assert.throws(()=>api.createAgentTaskDispositionProof(run,grant,s));checks++;}
for(const change of [s=>s.edges.push({source:run.tasks.find(t=>t.id===grant.taskIds[0]).nodeId,target:run.tasks.find(t=>t.id==='script_generation').nodeId}),s=>{s.runs.find(r=>r.id!==run.id&&r.tasks.length).tasks[0].inputs.push(run.tasks.find(t=>t.id===grant.taskIds[0]).nodeId)},s=>s.nodes.find(n=>n.id===run.tasks.find(t=>t.id==='delivery_note').nodeId).data.result+='改稿']){const s=structuredClone(live);change(s);assert.throws(()=>api.assertAgentTaskDispositionLive(disposed,s));checks++;}
const newConsumer=structuredClone(moved);newConsumer.edges.push({source:group.id,target:run.tasks.find(t=>t.id==='script_generation').nodeId});assert.throws(()=>api.assertAgentTaskDispositionLive(disposed,newConsumer));checks++;
assert.equal(JSON.stringify(fixture),original);
const dir=agentEvidenceDir('task-disposition'),result={fixtureKind:fixture._fixture.kind,checks,pass:checks,fail:0,networkRequests:0,actualAppCalls:0,actualModelCalls:0};
await fs.writeFile(path.join(dir,'results.json'),JSON.stringify(result,null,2));
console.log(`PASS ${checks} task-disposition source/closure/proof checks; 0 App/model/network`);
