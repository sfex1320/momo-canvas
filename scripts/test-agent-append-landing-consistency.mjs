const { withAgentSignatureMock } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 真实Runtime/Bridge/继续入口与Store校验；只隔离模型、文件运输和画布提交边界。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const root=process.cwd(),require=createRequire(import.meta.url),ts=require('typescript'),{build,transform}=createRequire(require.resolve('vite/package.json'))('esbuild');
const fixturePath=path.resolve((process.cwd()+"/work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json")),bytes=await readAgentFixture(fixturePath),hash=b=>createHash('sha256').update(b).digest('hex');
assert.equal(hash(bytes),'b93c276bb8469d589cc8a44f8e17184af1768e321a688f5bd90b36c8040ace82');
const fixture=JSON.parse(bytes),original=JSON.stringify(fixture),q=globalThis.__landing={};let passed=0,failed=0,network=0;
globalThis.fetch=()=>{network++;throw Error('禁止网络/模型');};
const mocks=withAgentSignatureMock({
 models:`export {agentFingerprint} from './src/core/agentRuntime/fingerprint';export const agentModelsSignature=()=>globalThis.__landing.signature;export const exactAgentModel=()=>({id:'test',model:'test',protocol:'ollama'});export const agentModelRegistry=()=>[];export const safeAgentText=(s,n=12000)=>String(s).slice(0,n);`,
 modelsSignature:`export const agentModelsSignature=()=>globalThis.__landing.signature;`,
 boardStore:`export const useBoard={getState:()=>globalThis.__landing.board};`,
 assetStore:`export const useAssets={getState:()=>({loaded:true,items:globalThis.__landing.assets})};`,
 settingsStore:`export const useSettings={getState:()=>({settings:{}})};export const resolveModelCard=()=>{throw Error('禁止真实选模')};`,
 comfyStore:`export const useComfy={getState:()=>({loaded:true,templates:[]})};`,
 skillStore:`export const useSkills={getState:()=>({skills:[]})};`,
 assetFiles:`export const localAssetPath=p=>p;export const assetUrl=p=>p;export const fetchBytes=()=>{throw Error('禁止运输')};`,
 utils:`export const parseJsonLoose=JSON.parse;export const isTauri=false;export const errMsg=String;export const uid=()=>crypto.randomUUID();export const hashDataUrl=()=>{throw Error('禁止读取媒体')};`,
 comfy:`export const buildImageEntries=()=>{throw Error('禁止Comfy请求')};export const resolveComfyVariantId=()=>undefined;export const effectiveParams=()=>[];export const extractAndPruneVariant=()=>{throw Error('禁止Comfy请求')};`,
 llm:`export const chatStream=()=>{throw Error('禁止模型请求')};`,
 localGgufStore:`export const useLocalGguf={getState:()=>({models:[]})};`,
 pricing:`export const unitPriceFor=()=>({});export const estimateCost=()=>0;`,
 persist:`export const loadJSON=()=>{throw Error('禁止文件读取')};export const loadJSONChecked=async()=>({ok:true,value:[]});export const saveJSON=async(f,k,v)=>{globalThis.__landing.disk[f]=structuredClone(v)};`,
 bridge:`export const agentTaskNode=(r,t)=>globalThis.__landing.node(r,t);export const agentTaskSignature=(r,t)=>t.inputSignature;export const agentTaskOutputFingerprint=(r,t)=>t.outputFingerprint;`,
});
const helperPath=path.resolve('src/core/agentRuntime/appendLanding.ts');
const helperExists=await fs.stat(helperPath).then(()=>true,()=>false);
const entries=['multiStepPolicy','taskDisplayTitle','derivedTask','enhanceRequirementEvidence','content','plan','goalPlan','goalResume','localExecutionScope','store','taskDisposition','goalLifecycleRecords','modelRouting','skillContracts',...(helperExists?['appendLanding']:[])];
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{resolveDir:root,contents:entries.map(n=>`export * from './src/core/agentRuntime/${n}';`).join('\n')+"\nexport * from './src/core/canvasTask/plan';export {agentFingerprint} from './src/core/agentRuntime/fingerprint';"},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:[{name:'禁网与隔离持久化',setup(b){b.onResolve({filter:/.*/},a=>{const name=a.path.replaceAll('\\','/').split('/').at(-1).replace(/\.tsx?$/,'');if(mocks[name])return{path:name,namespace:'boundary'};});b.onLoad({filter:/.*/,namespace:'boundary'},a=>({contents:mocks[a.path],loader:'ts',resolveDir:root}));}}]});
const mod={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(mod,mod.exports,require);const api=mod.exports;
await api.loadAgentRuns();
async function functions(file,names,env){const source=await fs.readFile(file,'utf8'),ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true),rows=ast.statements.filter(n=>ts.isFunctionDeclaration(n)&&names.includes(n.name?.text));const code=await transform(rows.map(n=>n.getText(ast)).join('\n')+'\nmodule.exports={'+rows.map(n=>n.name.text).join(',')+'};',{loader:'ts',format:'cjs'}),m={exports:{}};new Function('module',...Object.keys(env),code.code)(m,...Object.values(env));return m.exports;}
const boardPort={getState:()=>q.board},assetPort={getState:()=>({loaded:true,items:q.assets})};
// 只读取该夹具的静态文本节点；生产输出结构须完整，不能用 undefined 跳过来源预检。
const {readCanvasNodeOutput}=await functions('src/core/runner.ts',['nodeOutput','readCanvasNodeOutput'],{useBoard:boardPort});
const cycle=await functions('src/core/stores/boardStore.ts',['wouldCycle'],{});
const wire=await functions('src/core/aiWire.ts',['prepareWirePlan','validateWirePlan','applyWirePlan'],{agentCanvasTaskTitle:api.agentCanvasTaskTitle,useBoard:boardPort,defaultData:()=>({}),edgeClassFor:()=>'',uid:()=>crypto.randomUUID(),...cycle});
const bridge=await functions('src/core/agentRuntime/bridge.ts',['agentTaskNode','applyAgentNodes','validateAgentNodes','prepareAgentNodes'],{...api,...wire,useBoard:boardPort,readCanvasNodeOutput,agentRunModelsSignature:()=>q.signature,agentModelsSignature:()=>q.signature,defaultData:()=>({}),outPortType:k=>['prompt','note','llmText'].includes(k)?'text':'image',NODE_INPUTS:{prompt:{text:true},note:{text:true},llmText:{text:true,image:true},imageGen:{text:true,image:true}},applyWirePlan:plan=>{q.applies++;if(q.land==='partial'){const t=plan.nodes[0];q.board.nodes.push({id:q.run.tasks.find(x=>x.id===t.ref).nodeId,type:t.kind,position:{x:0,y:0},data:t.data});throw Error('受控落图失败');}if(q.land==='fail')throw Error('受控落图失败');for(const n of plan.nodes)q.board.nodes.push({id:q.run.tasks.find(t=>t.id===n.ref).nodeId,type:n.kind,position:{x:0,y:0},data:n.data});}});
q.node=bridge.agentTaskNode;
const env={...api,...bridge,useBoard:boardPort,useAssets:assetPort,useAgentRuns:api.useAgentRuns,getAgentRun:()=>q.run,changeAgentRun:async(id,fn)=>{q.beforeChange?.();api.useAgentRuns.setState({runs:[q.run],loaded:true});await api.changeAgentRun(id,fn);q.run=api.useAgentRuns.getState().runs[0];q.writes++;},locks:new Set(),running:new Map(),boardLocks:new Map(),assertAgentBoardInputReady:()=>{},assertInputMutationReady:()=>{},activeSkills:()=>[],freezeAgentModel:t=>({...t.data}),useComfy:{getState:()=>({templates:[]})},useSkills:{getState:()=>({skills:[]})},readCanvasNodeOutput,uid:()=>crypto.randomUUID(),event:(type,message,taskId)=>({id:crypto.randomUUID(),at:Date.now(),type,message,...(taskId?{taskId}:{})}),agentTaskSignature:(_r,t)=>t.inputSignature,agentTaskOutputFingerprint:(_r,t)=>t.outputFingerprint};
const runtime=await functions('src/core/agentRuntime/runtime.ts',['appendAgentGoalTasks'],env);
// 动态import仍指向生产runtime；只替换该所有权边界，继续函数和其余语句均为真实AST。
const hostSource=await fs.readFile('src/core/agentRuntime/goalSupervisorHost.ts','utf8'),hostAst=ts.createSourceFile('host.ts',hostSource,ts.ScriptTarget.Latest,true),resumeSource=hostAst.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='resumeAgentPersistentGoal').getText(hostAst).replace('await import("./runtime")','__runtime');
const resumeCode=await transform(resumeSource+'\nmodule.exports={resumeAgentPersistentGoal};',{loader:'ts',format:'cjs'}),hm={exports:{}};
const hostEnv={...env,loadAgentRuns:async()=>{},useAgent:{getState:()=>({conversationId:q.run.conversationId})},AGENT_GOAL_CORRECTION_SEGMENT_MESSAGE:'真人显式继续：开启新的总控纠错段，调用、轮数、费用、时间不重置',continueAgentGoalSupervision:async()=>{q.continues++;for(const t of q.run.tasks)bridge.agentTaskNode(q.run,t);},__runtime:{withAgentGoalRunOwnership:async(_id,s,fn)=>fn(s)}};
new Function('module',...Object.keys(hostEnv),resumeCode.code)(hm,...Object.values(hostEnv));
function reset(legacy=false){q.run=structuredClone(fixture.run);q.board={...structuredClone(fixture.board),activeId:q.run.boardId,loaded:true,boards:{[q.run.boardId]:{}}};q.assets=[];q.disk={};q.signature=q.run.modelsSignature;q.applies=0;q.writes=0;q.continues=0;q.land='fail';q.beforeChange=undefined;if(!legacy){q.run.tasks=q.run.tasks.slice(0,2);q.run.revision=1;q.run.events=q.run.events.slice(0,q.run.events.findIndex(e=>e.message.startsWith('持久化 2 项续批落图意图')));}q.run.goalSupervisor.phase='stopped';q.run.goalSupervisor.pauseReason='error';q.run.goalSupervisor.autoResume=false;return q.run;}
const draft=id=>({id,kind:'note',goal:'独立记录已有作品来源',data:{text:'仅记录来源'},dependsOn:[],inputs:[],agent:'planner',skills:[]});
async function test(name,fn){try{await fn();passed++;console.log('PASS '+name);}catch(e){failed++;console.error('FAIL '+name+'\n'+e.stack);}}
await test('A 内容范围拒绝不写意图、不升版本',async()=>{reset();q.run.tasks=[];q.run.goalLifecycle=api.createAgentGoalLifecycleState();q.run.goal='本轮只做文字';q.run.contentPolicy=api.agentContentPolicy(q.run.goal);q.run.planningReceipts=[];q.run.goalSupervisor={...q.run.goalSupervisor,originalGoal:q.run.goal,receipts:[],round:0,deliverables:[{id:'full-goal',title:q.run.goal,sourceText:q.run.goal,source:'original-goal',kind:'goal',required:true}]};const before=structuredClone(q.run);await assert.rejects(runtime.appendAgentGoalTasks(q.run.id,1,[{...draft('bad'),kind:'imageGen',goal:'生成图片',data:{prompt:'一张插画'}}]),/范围|禁止|媒体|允许|文字/);assert.deepEqual(q.run,before);assert.equal(q.writes,0);assert.equal(q.applies,0);});
await test('B 零节点落图失败撤回本批意图，旧任务及画布不变',async()=>{reset();const old=structuredClone(q.run.tasks),board=structuredClone(q.board);await assert.rejects(runtime.appendAgentGoalTasks(q.run.id,1,[draft('record')]),/受控落图失败/);assert.deepEqual(q.run.tasks,old);assert.equal(q.run.revision,2);assert.equal(q.run.applying,false);assert.deepEqual(q.board,board);assert(q.run.events.some(e=>/未创建任何节点.*已撤回.*续批意图/.test(e.message)));assert.equal(q.applies,1);});
await test('B 部分节点存在时保留任务、applying与原报错',async()=>{reset();q.land='partial';await assert.rejects(runtime.appendAgentGoalTasks(q.run.id,1,[draft('one'),draft('two')]),/受控落图失败/);assert.equal(q.run.tasks.length,4);assert.equal(q.run.applying,true);assert.equal(q.board.nodes.length,4);assert(!q.run.events.some(e=>/已撤回/.test(e.message)));});
for(const [name,mutate,pattern]of[
 ['模型签名',()=>q.signature='changed',/模型配置/],
 ['原计划上下文',()=>q.run.contextSignatures[q.board.nodes[2].id]='stale',/素材、参数或依赖已变化/],
 ['固定ID冲突',()=>q.board.nodes.push({id:q.run.id+'_record',type:'note',data:{},position:{x:0,y:0}}),/已存在|重复/],
])await test('A '+name+'确定性预检失败不写账本',async()=>{reset();mutate();const before=structuredClone(q.run);await assert.rejects(runtime.appendAgentGoalTasks(q.run.id,1,[draft('record')]),pattern);assert.deepEqual(q.run,before);assert.equal(q.writes,0);assert.equal(q.applies,0);});
await test('B 撤回后允许总控重新追加同ID，旧尝试/预算不重置',async()=>{reset();const limits=structuredClone(q.run.limits);await assert.rejects(runtime.appendAgentGoalTasks(q.run.id,1,[draft('record')]),/受控落图失败/);q.land='ok';await runtime.appendAgentGoalTasks(q.run.id,2,[draft('record')]);assert.equal(q.run.tasks.length,3);assert.equal(q.run.revision,3);assert.equal(q.run.applying,false);assert.deepEqual(q.run.limits,limits);assert.equal(q.board.nodes.length,4);});
await test('B 原依赖投影为真实固定节点，并在预检与落图使用同一映射',async()=>{reset();const old=structuredClone(q.run.tasks);await assert.rejects(runtime.appendAgentGoalTasks(q.run.id,1,[{...draft('record'),kind:'llmText',data:{op:'shorten'},dependsOn:['script']}]),/受控落图失败/);assert.equal(q.applies,1);assert.deepEqual(q.run.tasks,old);});
await test('C 真实坏账本真人继续恢复，不插节点且完整保留原作品',async()=>{reset(true);const old=structuredClone(q.run),board=structuredClone(q.board);assert.throws(()=>bridge.agentTaskNode(q.run,q.run.tasks[2]),/任务节点已删除/);await hm.exports.resumeAgentPersistentGoal(q.run.id);assert.deepEqual(q.run.tasks,old.tasks.slice(0,2));assert.deepEqual(q.board,board);for(const key of ['limits','revision','planningCalls','goalLifecycle','planningReceipts','elapsedMs'])assert.deepEqual(q.run[key],old[key],key);assert.equal(q.applies,0);assert.equal(q.continues,1);assert.equal(q.run.goalSupervisor.round,old.goalSupervisor.round);assert.deepEqual(q.run.goalSupervisor.receipts,old.goalSupervisor.receipts);assert(q.run.events.some(e=>/未创建任何节点.*已撤回/.test(e.message)));});
for(const [name,mutate]of[
 ['context签名',r=>r.contextSignatures[r.tasks[2].nodeId]='曾存在'],
 ['attempt',r=>r.tasks[2].attempts.push({id:'old',status:'blocked',signature:'old',estimatedCost:0})],
 ['落图完成事件',r=>r.events.push({id:'landed',at:Date.now(),type:'canvas',message:'续批已通过原一次撤销事务落图 2 项；未移动或复制旧节点'})],
 ['任务事件',r=>r.events.push({id:'task',at:Date.now(),type:'canvas',taskId:r.tasks[2].id,message:'该任务已落图'})],
 ['资产',r=>q.assets.push({id:'asset',nodeId:r.tasks[2].nodeId})],
 ['资产任务来源',r=>q.assets.push({id:'asset',agentRun:{runId:r.id,taskId:r.tasks[2].id}})],
 ['部分固定节点',r=>q.board.nodes.push({id:r.tasks[2].nodeId,type:r.tasks[2].kind,data:{},position:{x:0,y:0}})],
 ['意图事件缺失',r=>r.events=r.events.filter(e=>!e.message.startsWith('持久化 2 项续批落图意图'))],
 ['输出签名',r=>r.tasks[2].outputFingerprint='once-produced'],
 ['依赖残边',r=>q.board.edges.push({source:r.tasks[2].nodeId,target:r.tasks[3].nodeId})],
 ['仍在applying',r=>r.applying=true],
])await test('D '+name+'不足以证明从未落图，保持原错误',async()=>{reset(true);mutate(q.run);const old=structuredClone(q.run.tasks);await assert.rejects(hm.exports.resumeAgentPersistentGoal(q.run.id),/任务节点已删除|未知|在途|审核|回执/);assert.deepEqual(q.run.tasks,old);assert.equal(q.applies,0);});
await test('夹具内存及磁盘未变，零网络',async()=>{assert.equal(JSON.stringify(fixture),original);assert.equal(hash(await readAgentFixture(fixturePath)),hash(bytes));assert.equal(network,0);});
await test('本地Comfy只允许完整零尝试撤回；有attempt仍被transition拒绝',async()=>{
 const localBytes=await readAgentFixture((process.cwd()+"/work/agent-runs/20261102-m1-resume/fixtures/m1-arrange-unknown-20261103.json")),f=JSON.parse(localBytes),r=structuredClone(f.run),base=r.tasks.length;
 const source=r.tasks.find(t=>t.kind==='comfy');assert(source);
 r.tasks.push({...structuredClone(source),id:'never_landed',nodeId:r.id+'_never_landed',status:'pending',attempts:[],outputAssetIds:[],quality:[],inputSignature:undefined,outputFingerprint:undefined,dependsOn:[],inputs:[]});
 r.events.push({id:'intent',at:Date.now(),type:'canvas',message:`持久化 1 项续批落图意图；保留 ${base} 项原任务与全部旧资产`});r.applying=true;
 const live={boardId:r.boardId,nodes:f.board.nodes,edges:f.board.edges,assets:f.assets},after=api.withdrawAgentUnlandedAppend(r,live,['never_landed']);assert.equal(after.tasks.length,base);api.assertAgentLocalExecutionTransition(r,after);
 const bad=structuredClone(r);bad.tasks.at(-1).attempts=[{id:'spent',status:'submitted',signature:'s',estimatedCost:0}];assert.equal(api.withdrawAgentUnlandedAppend(bad,live,['never_landed']),bad);assert.throws(()=>api.assertAgentLocalExecutionTransition(bad,after),/尝试不得删除/);
 assert.equal(hash(await readAgentFixture((process.cwd()+"/work/agent-runs/20261102-m1-resume/fixtures/m1-arrange-unknown-20261103.json"))),hash(localBytes));
});
await test('Wire共享预检无写入；正式提交仍只有一次原事务',async()=>{
 reset();let inserts=0;q.board.insertFragment=(nodes,edges)=>{inserts++;q.board.nodes.push(...nodes);q.board.edges.push(...edges);};
 const plan={summary:'验证原事务',nodes:[{ref:'a',kind:'note',data:{text:'新稿'},note:'记录'}],edges:[]},options={boardId:q.run.boardId,existingRefs:{},nodeIds:{a:'fixed'}};
 wire.validateWirePlan(plan,{x:5,y:8},options);assert.equal(inserts,0);assert.equal(q.board.nodes.length,3);
 assert.deepEqual(wire.applyWirePlan(plan,{x:5,y:8},options),{a:'fixed'});assert.equal(inserts,1);assert.deepEqual(q.board.nodes.at(-1).position,{x:5,y:8});
 assert.throws(()=>wire.validateWirePlan(plan,{x:5,y:8},options),/已存在|重复/);assert.equal(inserts,1);
});
console.log(JSON.stringify({passed,failed,network,fixtureHash:hash(bytes)}));process.exitCode=failed?1:0;
