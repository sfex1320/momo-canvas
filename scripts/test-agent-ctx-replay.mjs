// 真实 run3 的可移植回放；只隔离模型与文件边界，不补文本凑请求字数。
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';

const root=process.cwd(),require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/p19-ctx/replay');await mkdir(evidence,{recursive:true});
const fixtureText=await readFile('scripts/fixtures/p19-ctx-replay.json','utf8'),fixture=JSON.parse(fixtureText),fixtureBefore=JSON.stringify(fixture);
const localRecord=process.argv.find(a=>a.startsWith('--record='))?.slice(9),localBoard=process.argv.find(a=>a.startsWith('--board='))?.slice(8);
assert.equal(!!localRecord,!!localBoard,'完整本机记录回放须同时显式指定--record和--board；默认只读入库夹具');
for(const path of [localRecord,localBoard].filter(Boolean))assert(resolve(path).toLowerCase().startsWith(root.toLowerCase()+'\\'),'本机回放来源必须在当前工作区内');
const record=localRecord?JSON.parse(await readFile(resolve(localRecord),'utf8')):fixture.run;
const board=localBoard?JSON.parse(await readFile(resolve(localBoard),'utf8')):fixture.board;
const planBase=localRecord?JSON.parse(record.planningReceipts[0].request.messages[0].text):fixture.planning;
const goalDirectory=localRecord?JSON.parse(record.goalSupervisor.receipts[0].request.user):fixture.supervisorDirectory;
const planned=localRecord?JSON.parse(record.planningReceipts[0].responseText):fixture.planned;
const originalFetch=globalThis.fetch;let network=0;globalThis.fetch=()=>{network++;throw Error('回放禁止网络');};
async function bundle(contents,plugins=[]){const result=await build({stdin:{resolveDir:root,contents,loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false,loader:{'.md':'text'},logLevel:'silent',plugins});const m={exports:{}};new Function('module','exports','require',result.outputFiles[0].text)(m,m.exports,require);return m.exports;}
const api=await bundle([
 "export * from './src/core/agentRuntime/goalContext';",
 "export * from './src/core/agentRuntime/goalSupervisor';",
 "export * from './src/core/agentRuntime/plan';",
 "export * from './src/core/agentRuntime/derivedTask';",
 "export * from './src/core/agentRuntime/derivedQuality';",
 "export * from './src/core/agentRuntime/goalDeliveryEvidence';",
 "export * from './src/core/agentRuntime/capabilityDemand';",
 "export * from './src/core/agentRuntime/goalReadCapability';",
 "import './src/core/capability/builtin';",
 "export * from './src/core/capability/index';",
].join('\n'));
// 本轮同时修改压缩器，旧对照必须固定到任务起点，不能让新版兜底压缩掩盖历史超限。
// 直接读取本工作区固定提交的真实源码，不复制算法、不补正文；完整schema/目录仍来自生产登记。
const baselineRevision='4752c0ab';
const baselineContextSource=execFileSync('git',['show',baselineRevision+':src/core/agentRuntime/goalContext.ts'],{cwd:root,encoding:'utf8',maxBuffer:1024*1024});
const baseline=await bundle("export * from './src/core/agentRuntime/goalContext';",[{name:'固定已交付压缩器并关闭需求投影复现历史请求',setup(b){
 b.onResolve({filter:/goalContext(?:\.ts)?$/},()=>({path:'goal-context',namespace:'ctx-replay-baseline'}));
 b.onLoad({filter:/.*/,namespace:'ctx-replay-baseline'},()=>({loader:'ts',contents:baselineContextSource,resolveDir:join(root,'src/core/agentRuntime')}));
 b.onResolve({filter:/capabilityDemand(?:\.ts)?$/},a=>a.namespace==='ctx-replay-before'?{path:join(root,'src/core/agentRuntime/capabilityDemand.ts')}:{path:'demand',namespace:'ctx-replay-before'});
 // 只关闭需求投影；新增只读工具仍走生产实现，不能用空桩改变分级压缩器的判断。
 b.onLoad({filter:/.*/,namespace:'ctx-replay-before'},()=>({loader:'js',contents:'export const projectAgentCapabilityContext=input=>input;export {selectAgentCapabilityKinds,agentTaskSchemaVariants} from '+JSON.stringify(join(root,'src/core/agentRuntime/capabilityDemand.ts'))+';'}));
}}]);
const tools=api.agentGoalToolCatalog().map(c=>({id:c.id,risk:c.risk,description:c.description,inputSchema:c.inputSchema,category:c.meta?.category,costClass:c.meta?.costClass}));
const oldTools=baseline.compactAgentGoalCatalog([fixture.textReader,...tools]);
const readCapability={id:'goal.read_capability',risk:'read',category:'read',costClass:'none',description:'读取当前允许能力的完整参数说明；kind填任务种类或工具ID。仅读取说明，不运行任务、不改变费用授权。',inputSchema:api.agentGoalReadCapabilityInputSchema};
const currentTools=api.compactAgentGoalCatalog([fixture.textReader,readCapability,...tools]);
const skills=planBase.skills.map(s=>s.id),inputIds=Object.keys(record.contextSignatures),schema=api.agentPlanJsonSchema(skills,inputIds),schemaBefore=JSON.stringify(schema);
const sourceImageSizes={[fixture.source.id]:fixture.source.pixels};
function ready(){const r=structuredClone(record);r.status='paused';Object.assign(r.goalSupervisor,{phase:'ready',pauseReason:undefined,stopReason:undefined,contextLimitDetails:undefined});return r;}
function packetFor(r){const assets=r.tasks.flatMap(t=>t.attempts.at(-1).derived.assets.map(p=>({id:p.assetId,kind:p.kind,path:p.path,boardId:r.boardId,nodeId:t.nodeId,agentRun:{runId:r.id,taskId:t.id,attemptId:t.attempts.at(-1).id}}))),ctx={boardId:r.boardId,conversationId:r.conversationId,nodes:board.nodes,edges:board.edges,assets,assetVersions:{},nodeSourceHashes:{},reuseSourceHashes:{},assetByteHashes:Object.fromEntries(r.tasks.flatMap(t=>t.attempts.at(-1).derived.assets.map(p=>[p.assetId,p.sha256]))),taskSources:Object.fromEntries(r.tasks.map(t=>[t.id,{input:t.inputSignature,output:t.outputFingerprint}]))};
 const packet=api.buildAgentGoalDeliveryEvidence(r,ctx);assert.equal(packet.candidates.filter(c=>c.kind==='derived').length,2,'采用真实866像素/矢量历史证明，不伪造4K产物');assert(packet.rows.every(row=>!row.reasons.includes('冻结要求原文来源无效')));return packet;
}
function observation(r){return {...goalDirectory,...api.agentGoalObservation(r),taskSchema:schema,derivedTaskKinds:api.AGENT_DERIVED_TASK_CONTEXT,sourceImageSizes};}
function harness(r,view){let live=r;const requests=[];return{get:()=>live,requests,ports:{get:()=>live,change:async fn=>{live=fn(live);},model:()=>({key:live.goalSupervisor.modelKey,signature:live.goalSupervisor.modelsSignature,estimatedCost:0}),observation:()=>view,toolCatalog:()=>currentTools,deliveryEvidence:packetFor,callModel:async request=>{requests.push(request);return JSON.stringify({action:'wait',summary:'离线回放结束；不宣称历史866像素产物达到4K',question:{id:'offline',text:'是否继续？',options:['继续','暂停'],requirementChange:false}});},appendTasks:async()=>{throw Error('禁止追加')},reworkTask:async()=>{throw Error('禁止返工')},executeBatch:async()=>{throw Error('禁止执行')}}};}
const tests=[],metrics={source:localRecord?'full-local-record':'sanitized-portable-fixture',baselineRevision,baselineContract:'固定任务基线的真实goalContext源码，关闭需求投影；与当前新版压缩器比较，原超限与有界断言均不变。',provenance:fixture.provenance,fixtureBytes:Buffer.byteLength(fixtureText),counting:'JSON.stringify后的JavaScript字符数；60000上限与生产fit一致。独立传输的完整输出grammar单列，不算入user视图。'};
async function check(name,fn){try{await fn();tests.push({name,status:'PASS'});}catch(error){tests.push({name,status:'FAIL',error:error.stack??String(error)});}}
function assertRequirementView(sent,view){
 assert.deepEqual(sent.deliverables.map(d=>d.id),view.deliverables.map(d=>d.id));const rows=api.expandAgentGoalEvidenceView(sent.deliveryEvidence).rows;
 for(const expected of view.deliverables){const actual=sent.deliverables.find(d=>d.id===expected.id),row=rows.find(r=>r.id===expected.id);for(const key of ['id','title','kind','scope','minCount'])assert.equal(actual[key],expected[key],expected.id+':'+key);assert.equal(actual.sourceText??row?.sourceText,expected.sourceText,expected.id+':完整要求原文');if(expected.required)assert(sent.deliveryEvidence.requiredIds.includes(expected.id),expected.id+':仍为必需要求');}
}

await check('脱敏真实夹具保留用户原话/24项要求/两项真实产物；无本机路径或内嵌媒体',async()=>{
 assert.equal(fixture.provenance.runId,'agent_80Nbxygzxk1A1z');assert.equal(fixture.schemaVersion,2);assert.equal(fixture.run.goalSupervisor.deliverables.length,24);assert.equal(fixture.run.tasks.length,2);
 assert(!/[A-Za-z]:[\\/](?:Users|用户)[\\/]/i.test(fixtureText.replaceAll('\\\\','\\')),'入库夹具不得有本机用户路径');assert(!/data:image\//i.test(fixtureText));assert(!fixtureText.includes('"svg"'));assert(Buffer.byteLength(fixtureText)<180000,'只保留回放必要字段，不能原样入库335KB记录');
 const n=fixture.board.nodes.find(n=>n.id===fixture.source.id);for(const key of ['width','height','w','h']){assert.equal(n[key],undefined);assert.equal(n.data[key],undefined);}assert.deepEqual(fixture.source.pixels,{w:849,h:849});
 const r=ready();for(const t of r.tasks)assert(api.agentDerivedEvidenceCurrent(r,t),'历史派生证明仍采用原规则');const p=packetFor(r),enhance=p.candidates.find(c=>c.facts.kind==='enhanceLocal');assert.equal(enhance.facts.width,866);assert.equal(enhance.facts.height,866);
});

await check('真实规划请求：完整能力对照与按需视图；user≤45000且完整严格schema保持不变',async()=>{
 const base={...planBase,goal:record.goal,hardConstraints:record.contentPolicy,mode:record.mode,limits:record.limits};
 const full={...base,derivedTasks:api.AGENT_DERIVED_TASK_CONTEXT,taskSchema:schema};
 const before=baseline.fitAgentGoalContext(full);
 const caps=api.compactAgentGoalContext(api.projectAgentCapabilityContext({originalGoal:record.goal,tasks:[],deliverables:[],answeredQuestions:[],taskSchema:schema,derivedTasks:api.AGENT_DERIVED_TASK_CONTEXT}));
 const planning={...base,derivedTasks:caps.derivedTasks,taskSchema:caps.taskSchema,_momoCapabilityView:caps._momoCapabilityView,sourceImageSizes};
 const text=JSON.stringify(planning);metrics.planning={before:before.characters,after:text.length,sections:Object.fromEntries(Object.entries(planning).map(([key,value])=>[key,JSON.stringify(value).length])),baselineLevel:before.level,strictSchemaCharacters:schemaBefore.length,recordedUser:fixture.provenance.recordedCharacters.planningUser,recordedStrictGrammar:fixture.provenance.recordedCharacters.planningJsonSchema,recordedUserAndGrammar:fixture.provenance.recordedCharacters.planningUser+fixture.provenance.recordedCharacters.planningJsonSchema};
 const schemaIndexes=planning.taskSchema._momoCapabilityIndex??[];for(const [kind,description]of Object.entries(planning.derivedTasks)){if(description.detail!=='index')continue;assert(!schemaIndexes.some(row=>row.kind===kind),kind+':已由派生目录提供的索引不重复发送');assert.deepEqual(description.fields,api.AGENT_DERIVED_TASK_CONTEXT[kind].fields,kind+':完整字段仍保留');for(const key of ['purpose','costClass'])assert(key in description,kind+':'+key);}
 assert(text.length<=45000,`规划请求${text.length}>45000`);assert(planning._momoCapabilityView.fullKinds.includes('enhanceLocal'));assert(planning._momoCapabilityView.fullKinds.includes('vectorize'));assert.equal(JSON.stringify(schema),schemaBefore);assert.deepEqual(planning.sourceImageSizes,sourceImageSizes);
});

await check('真实第1轮总控对照复现超60000，采用后≤45000且证据、原话、要求、预算不变',async()=>{
 const r=ready(),view=observation(r),packet=packetFor(r),full={...view,deliveryEvidence:packet,capabilityCatalog:oldTools};delete full.sourceImageSizes;
 const before=baseline.fitAgentGoalContext(full);assert(before.characters>60000,`必须实际复现旧请求超限，得到${before.characters}`);assert.equal(before.level,4);
 const inputSnapshot=JSON.stringify(view),h=harness(r,view);await api.runAgentGoalSupervisor(h.ports,new AbortController().signal);assert.equal(h.requests.length,1,h.get().goalSupervisor.stopReason);const user=h.requests[0].user,sent=JSON.parse(user);assert(user.length<=45000,`第1轮总控请求${user.length}>45000`);
 for(const key of ['originalGoal','budget'])assert.deepEqual(sent[key],view[key],key);assertRequirementView(sent,view);assert.deepEqual(api.expandAgentGoalEvidenceView(sent.deliveryEvidence),JSON.parse(JSON.stringify(packet)));assert.equal(JSON.stringify(view),inputSnapshot);assert.deepEqual(sent.sourceImageSizes,sourceImageSizes);
 metrics.supervisor={before:before.characters,after:user.length,baselineLevel:before.level,baselineLargest:before.largest,reportedStopped:fixture.provenance.recordedCharacters.stoppedFirstDecision,deltaFromReported:before.characters-fixture.provenance.recordedCharacters.stoppedFirstDecision,requiredRows:packet.rows.length,derivedCandidates:packet.candidates.length};
});

await check('真实原规划factor:1.02被4K校验拒绝，target:4k通过；历史866像素记录不受影响',async()=>{
 const draft=api.validateAgentPlan(structuredClone(planned),inputIds),resources={skills,comfyTemplates:[],imageNodeIds:inputIds,imageSizes:sourceImageSizes,userText:record.goal,requirementTexts:record.goalSupervisor.deliverables.map(d=>d.sourceText)};
 assert.equal(draft.tasks.find(t=>t.kind==='enhanceLocal').data.factor,1.02);assert.throws(()=>api.validateAgentPlanResources(draft,resources),/用户要求放大到 4K.*target:"4k"/u);
 const corrected=structuredClone(draft),enhance=corrected.tasks.find(t=>t.kind==='enhanceLocal');delete enhance.data.factor;enhance.data.target='4k';assert.doesNotThrow(()=>api.validateAgentPlanResources(corrected,resources));
 assert.doesNotThrow(()=>api.validateAgentPlanResources(draft,{...resources,mode:'historical'}));assert.equal(record.tasks.find(t=>t.kind==='enhanceLocal').attempts.at(-1).derived.assets[0].width,866);
 metrics.enhance={source:sourceImageSizes[fixture.source.id],rejectedFactor:1.02,rejectedOutputLongEdge:Math.round(849*1.02),correctedTarget:'4k',correctedLongEdge:3840,historicalOutputPreserved:866};
});

await check('30轮32任务/四次8000字读取/450条事件：每次实际Supervisor提交≤60000',async()=>{
 const lengths=[],beforeLengths=[];
 for(let round=1;round<=30;round++){
  const live=ready();live.goalSupervisor.round=round-1;live.goalSupervisor.maxRounds=40;const base=observation(live);
  const view={...base,round,lastFailure:{round,error:'最近失败：第三分区尚缺可核实矢量。'},lastDeliveryRejection:{round,error:'最近交付拒绝：尚未整理原图、放大、矢量三个分区。'},answerHistory:[{text:'放大目标？',answer:'保持原话4K和免费本地。',requirementChange:true}],
   tasks:[...base.tasks,...Array.from({length:30},(_,i)=>({id:'history-text-'+i,kind:'llmText',goal:'已完成文字'+i,status:'succeeded',dependsOn:[],nodeId:'node-history-'+i,outputAssetIds:[],outputFingerprint:'output-'+i,attempts:[{id:'attempt-history-'+i,status:'done',assetIds:[],text:{sourceAttemptId:'attempt-history-'+i,outputFingerprint:'output-'+i,content:'第'+i+'篇正文。'+'文'.repeat(8500)+'末尾。',length:8510,complete:false,nextOffset:1000}}]}))],
   tools:Array.from({length:4},(_,i)=>{const data={taskId:'history-text-'+i,attemptId:'attempt-history-'+i,offset:0,content:'按需读取。'+'文'.repeat(7995),length:9000,complete:false,nextOffset:8000};return{id:'read-'+i,round:i,tool:'goal.read_output',status:'done',args:{taskId:data.taskId,attemptId:data.attemptId,offset:0,length:8000},result:{kind:'done',data,text:JSON.stringify(data)}};}),
   events:Array.from({length:round*15},(_,i)=>({id:'event-'+i,at:i,type:'goal-supervisor',message:'第'+i+'轮过程记录。'+'历史细节。'.repeat(200)})),
  };
  const input={...view,deliveryEvidence:packetFor(live),capabilityCatalog:currentTools},snapshot=JSON.stringify(input),fitted=api.fitAgentGoalContext(input),again=api.fitAgentGoalContext(input);assert.deepEqual(fitted,again);assert.equal(JSON.stringify(input),snapshot);assert(fitted.characters<=60000,`第${round}轮${fitted.characters}>60000`);
  for(const key of ['originalGoal','budget','lastFailure','lastDeliveryRejection','answerHistory'])assert.deepEqual(fitted.context[key],input[key],key);assertRequirementView(fitted.context,input);assert.equal(fitted.context.tools.filter(t=>t.tool==='goal.read_output').at(-1).result.data.content,view.tools.at(-1).result.data.content,'最新读取整段保留');
  const before=baseline.fitAgentGoalContext({...input,capabilityCatalog:oldTools});beforeLengths.push(before.characters);
  const h=harness(live,view);await api.runAgentGoalSupervisor(h.ports,new AbortController().signal);assert.equal(h.requests.length,1,h.get().goalSupervisor.stopReason);assert(h.requests[0].user.length<=60000);lengths.push(h.requests[0].user.length);
 }
 metrics.stress={rounds:30,tasks:32,maxEvents:450,readReceipts:4,latestReadCharacters:8000,beforeMax:Math.max(...beforeLengths),afterMin:Math.min(...lengths),afterMax:Math.max(...lengths),requestCharacters:lengths};
});

assert.equal(JSON.stringify(fixture),fixtureBefore);assert.equal(JSON.stringify(schema),schemaBefore);assert.equal(network,0);globalThis.fetch=originalFetch;
const result={pass:tests.filter(t=>t.status==='PASS').length,fail:tests.filter(t=>t.status==='FAIL').length,networkRequests:network,metrics,tests};
await writeFile(join(evidence,'ctx-replay.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));if(result.fail)process.exitCode=1;
