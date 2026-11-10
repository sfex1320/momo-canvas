const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import * as quality from '../src/core/agentRuntime/goalQuality.ts';
import {agentFingerprint} from '../src/core/agentRuntime/fingerprint.ts';
const tests=[],test=(name,run)=>tests.push({name,run}),signal=new AbortController().signal;
const body='  雨夜，店主摊开书，守住最后一盏灯。\n“别怕，我给你留着灯。”  ';
const fixture=(text=body)=>{
 const upstream={id:'script',nodeId:'script-node',kind:'llmText',goal:'剧本正文',status:'succeeded',outputFingerprint:agentFingerprint({result:text}),attempts:[{status:'done',textOutput:'禁止采用的旧正文'}]};
 const task={id:'image',nodeId:'image-node',kind:'imageGen',goal:'关键一幕插画',status:'succeeded',dependsOn:['script'],outputAssetIds:[],quality:[],attempts:[{id:'attempt',status:'done',signature:'input',outputFingerprint:'image-output'}]};
 const run={id:'run',boardId:'board',revision:1,goal:'剧本关键一幕的无字插画',tasks:[upstream,task]};
 const nodes=[{id:upstream.nodeId,type:'llmText',data:{result:text}}];
 const read=(_run,t)=>{const n=nodes.find(n=>n.id===t.nodeId);if(!n)throw Error('节点缺失');return{text:n.data.result??n.data.text,outputFingerprint:agentFingerprint(n.data)}};
 return{run,task,upstream,nodes,read};
};
const collect=f=>quality.collectGoalQualityUpstream(f.run,f.task,f.read);
test('依赖取当前节点完整正文，保留空白且不采用attempt旧正文',()=>{
 const f=fixture(),c=collect(f);assert.deepEqual(c.upstream,[{taskId:'script',goal:'剧本正文',kind:'llmText',text:body}]);assert.deepEqual(c.upstreamOmitted,[]);
});
test('指纹不符、缺指纹、节点缺失和未成功任务均不泄漏正文',()=>{
 for(const change of [f=>f.nodes[0].data.result='人工修改的新稿',f=>delete f.upstream.outputFingerprint,f=>f.nodes.length=0,f=>f.upstream.status='failed']){
  const f=fixture();change(f);const c=collect(f);assert.deepEqual(c.upstream,[]);assert.equal(c.upstreamOmitted[0].taskId,'script');assert.ok(c.upstreamOmitted[0].reason);
 }
});
test('prompt/note同样读取当前text，仅取直接依赖的文字成功任务',()=>{
 for(const kind of ['prompt','note']){const f=fixture();f.upstream.kind=kind;f.nodes[0]={...f.nodes[0],type:kind,data:{text:body}};f.upstream.outputFingerprint=agentFingerprint({text:body});assert.equal(collect(f).upstream[0].text,body);}
 const f=fixture();f.task.dependsOn=[];assert.deepEqual(collect(f).upstream,[]);assert.deepEqual(collect(f).upstreamOmitted,[]);
});
test('总正文16000字边界完整纳入，超限整体省略而非截断或保留前几项',()=>{
 const f=fixture('甲'.repeat(16000));assert.equal(collect(f).upstream[0].text.length,16000);
 const other={...f.upstream,id:'note',nodeId:'note-node',kind:'note',goal:'设定',outputFingerprint:agentFingerprint({text:'乙'})};f.run.tasks.push(other);f.task.dependsOn.push('note');f.nodes.push({id:'note-node',type:'note',data:{text:'乙'}});
 const c=collect(f);assert.deepEqual(c.upstream,[]);assert.equal(c.upstreamOmitted.length,2);assert.ok(c.upstreamOmitted.every(o=>/16000|超限/.test(o.reason)));
 assert.deepEqual(collect(fixture('甲'.repeat(16001))).upstream,[]);
});
test('真实审核函数及chatStream的user JSON均包含upstream与省略原因，48000限制保留',async()=>{
 const f=fixture(),context=collect(f),artifact={id:'picture',kind:'image',runId:'run',boardId:'board',taskId:'image',attemptId:'attempt',revision:1,attemptSignature:'input',sourceSignature:'image-output'};
 let sent,calls=0,lastRequest;
 const reviewer=quality.createGoalQualityChatReviewer({card:{id:'v',model:'v'},vision:true,beforeRequest:async()=>{},chatStream:async(_card,msgs)=>{
  calls++;sent=JSON.parse(msgs[0].text);return{text:JSON.stringify({status:'PASS',findings:sent.criteria.map(c=>({criterion:c.id,status:'PASS',evidence:'实际画面与剧本关键场景一致',artifactIds:['picture']}))})};
 }});
 const ports={readCurrentSource:async()=> 'source',inspectTechnical:async()=>[],loadImage:async()=>({dataUrl:'data:image/png;base64,AAAA'}),visualReview:async request=>{lastRequest=request;return reviewer(request,signal)}};
 const report=await quality.reviewGoalTaskQuality({run:f.run,taskId:'image',artifacts:[artifact],...context,signal},ports);
 assert.equal(report.verdict,'PASS');assert.deepEqual(sent.upstream,context.upstream);assert.deepEqual(sent.upstreamOmitted,[]);
 await assert.rejects(reviewer({...lastRequest,originalGoal:'甲'.repeat(48000)},signal),/超限/);assert.equal(calls,1);
 f.nodes[0].data.result='指纹不符的新稿';const omitted=collect(f);await quality.reviewGoalTaskQuality({run:f.run,taskId:'image',artifacts:[artifact],...omitted,signal},ports);assert.deepEqual(sent.upstream,[]);assert.deepEqual(sent.upstreamOmitted,omitted.upstreamOmitted);
 f.task.dependsOn=[];await quality.reviewGoalTaskQuality({run:f.run,taskId:'image',artifacts:[artifact],signal},ports);assert.deepEqual(sent.upstream,[]);assert.deepEqual(sent.upstreamOmitted,[]);
});
test('真实run4只读组装：script节点结果与已存输出指纹一致，插画请求获得完整原正文',async()=>{
 const bytes=readAgentFixtureSync((process.cwd()+"/work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run4-unverified.json"));
 assert.equal(createHash('sha256').update(bytes).digest('hex').toUpperCase(),'D6500125C0FE21A5CE8844591E28F6B07CE2E11EBAD73F64AF3318019B68F489');
 const run=JSON.parse(bytes).v1.find(r=>r.id==='agent_MDzNQm5WWAAC3Y'),task=run.tasks.find(t=>t.id==='illustration'),script=run.tasks.find(t=>t.id==='script');
 // 快照不含画布；仅在内存按原回执还原节点，并与快照生产时的完整输出指纹核对。
 const text=script.attempts.at(-1).textOutput,nodes=[{id:script.nodeId,type:'llmText',data:{result:text}}];
 assert.equal(agentFingerprint(nodes[0].data),script.outputFingerprint);
 const context=quality.collectGoalQualityUpstream(run,task,(_r,t)=>{const n=nodes.find(n=>n.id===t.nodeId);return{text:n.data.result,outputFingerprint:agentFingerprint(n.data)}});
 const old=run.goalLifecycle.reviews.find(r=>r.taskId==='illustration').report,artifact={...old.binding.artifacts[0],kind:'image',runId:run.id,boardId:run.boardId,taskId:task.id,attemptId:old.binding.attemptId,attemptSignature:old.binding.attemptSignature,revision:run.revision};
 let observed;await quality.reviewGoalTaskQuality({run,taskId:task.id,artifacts:[artifact],...context,signal},{readCurrentSource:async()=>old.binding.sourceSnapshot,inspectTechnical:async()=>[],loadImage:async()=>({dataUrl:'data:image/png;base64,AAAA',sha256:artifact.sha256}),visualReview:async request=>{observed=request;return{status:'UNVERIFIED',findings:request.criteria.map(c=>({criterion:c.id,status:'UNVERIFIED',evidence:'仅只读组装，未调用视觉模型',artifactIds:[artifact.id]}))}}});
 assert.deepEqual(observed.upstream,[{taskId:'script',goal:script.goal,kind:'llmText',text}]);assert.deepEqual(observed.upstreamOmitted,[]);
});
let pass=0;for(const t of tests){try{await t.run();pass++;console.log(`PASS ${t.name}`)}catch(e){console.error(`FAIL ${t.name}\n${e.stack}`)}}
console.log(JSON.stringify({pass,fail:tests.length-pass,total:tests.length}));if(pass!==tests.length)process.exitCode=1;
