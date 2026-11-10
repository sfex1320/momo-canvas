// 真实builtin能力定义＋隔离store/提案池/队列；不触发模型、生成或真实业务持久化。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
const dependencyRoot=resolve(process.env.MOMO_TEST_DEPENDENCY_ROOT??process.cwd());
const sourceRoot=resolve(process.env.MOMO_TEST_SOURCE_ROOT??process.cwd());
const require=createRequire(resolve(dependencyRoot,'package.json'));
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const q={caps:new Map(),projects:[],open:null,proposals:[],batches:[],collected:[]};
globalThis.__directorScope=q;
const mocks={
 '../stores/agentStore':'export const useAgent={getState:()=>({conversationId:globalThis.__directorScope.conversation??"scope-thread",messages:[]})};export const saveAgentConversationIdentity=async()=>{};',
 '../studio/assistantPromptReview':'export const readAssistantPromptProposalReceipt=async(id,ctx)=>{(globalThis.__directorScope.resumes??=[]).push({id,ctx});return {kind:"director-prompt-proposal",operation:"resume",proposalId:id,projectId:"resume-project",segmentId:"resume-segment",prompt:"原完整提案"}};export const captureAssistantPromptConversation=()=>{throw Error("此宿主未开放新会话绑定")};',
 '../canvasTask/capabilities':'', '../agentRuntime/conversationMediaTools':'', '../agentRuntime/conversationGroupTools':'', '../agentRuntime/conversationRecoveryTools':'',
 '../agentRuntime/conversationParameterTools':'export const agentConversationParameterTools=[];',
 '../stores/directorStore':'export const useDirector={getState:()=>({loaded:globalThis.__directorScope.directorLoaded!==false,projects:globalThis.__directorScope.projects,getById:id=>globalThis.__directorScope.projects.find(p=>p.id===id)})};',
 '../stores/uiStore':'export const useUi={getState:()=>({directorProjectId:globalThis.__directorScope.open})};',
 '../stores/boardStore':'export const useBoard={getState:()=>globalThis.__directorScope.board??{}};export const NODE_LABEL={};',
 '../stores/comfyStore':'export const useComfy={getState:()=>({templates:[]})};',
 '../studio/agentGateway':'export const initAgentProposals=async()=>{globalThis.__directorScope.onInit?.();};export const flushAgentProposals=async()=>{};export const capturePromptProposalBase=(projectId,segmentId)=>JSON.stringify({projectId,segmentId});export const readProjectContext=p=>`项目：${p.id}`;export const useAgentProposals={getState:()=>({proposals:globalThis.__directorScope.proposals,pendingOf:id=>globalThis.__directorScope.proposals.filter(p=>p.projectId===id),submit:p=>{const item={...p,id:`proposal-${globalThis.__directorScope.proposals.length}`,status:"pending"};globalThis.__directorScope.proposals.push(item);return item;}})};',
 '../directorQueue':'export const collectBatchTasks=(p)=>{globalThis.__directorScope.collected.push(p.id);return p.scenes.flatMap(s=>s.segments)};export const estimateBatchTasks=()=>({remote:1,cost:1});export const runBatch=async(id)=>{globalThis.__directorScope.batches.push(id);return {done:1,failed:0,cancelled:0}};',
 '../runner':'export const runFlow=()=>{throw Error("不应运行节点")};',
};
mocks['../agentRuntime/conversationDesign']='export const agentConversationDesignContextTool={id:"unused.design",risk:"read",inputSchema:{type:"object",properties:{}},validate:()=>({}),confirm:()=>({type:"none"}),run:()=>{throw Error("不应调用设计能力")}};';
const dir=await mkdtemp(join(tmpdir(),'momo-director-scope-'));
const failures=[]; let passed=0;
const project=id=>({id,name:id,scenes:[{id:`${id}-scene`,segments:[{id:`${id}-segment`,summary:`${id}片段`,durationSec:4,takes:[],promptOverride:`${id}原文`}]}]});
function reset(projects,open=null){q.projects=projects;q.open=open;q.board=undefined;q.directorLoaded=true;q.proposals=[];q.batches=[];q.collected=[];}
const ctx=id=>({channel:'assistant',...(id===undefined?{}:{projectId:id})});
const call=(id,context)=>{const def=q.caps.get(id);const args=def.validate(id==='director.propose_prompt'?{segment_index:1,prompt:'新提示词'}:id==='director.run_batch'?{op:'missing'}:{});return def.run(args,context);};
async function test(name,run){try{await run();passed++;console.log(`PASS ${name}`);}catch(error){failures.push({name,error:error.message});console.log(`FAIL ${name}: ${error.message}`);}}
try{
 const result=await build({stdin:{contents:`export * from ${JSON.stringify(resolve(sourceRoot,'src/core/capability/index.ts'))}; import ${JSON.stringify(resolve(sourceRoot,'src/core/capability/builtin.ts'))};`,resolveDir:sourceRoot,loader:'js'},bundle:true,loader:{'.md':'text'},platform:'node',format:'cjs',write:false,plugins:[{name:'隔离边界',setup(b){b.onResolve({filter:/.*/},a=>{if((a.importer.endsWith('/index.ts')||a.importer.endsWith('\\index.ts'))&&a.path==='./budget')return {path:'scope-budget',namespace:'scope-mock'};if(a.importer.endsWith('/builtin.ts')||a.importer.endsWith('\\builtin.ts')){if(Object.hasOwn(mocks,a.path))return {path:a.path,namespace:'scope-mock'};}});b.onLoad({filter:/.*/,namespace:'scope-mock'},a=>({contents:a.path==='scope-budget'?'export const budgetGate=()=>({});':mocks[a.path],loader:'js'}));}}]});
 const file=join(dir,'builtin.cjs');await writeFile(file,result.outputFiles[0].contents);const bus=require(file);q.caps=new Map(bus.listCapabilities().map(d=>[d.id,d]));
 for(const capability of ['director.project_summary','director.segment_status','director.propose_prompt','director.run_batch']){
  await test(`明确失效目标不串入最近项目/${capability}`,async()=>{reset([project('other')],'other');await assert.rejects(async()=>call(capability,ctx('missing')));assert.deepEqual(q.proposals,[]);assert.deepEqual(q.batches,[]);});
 }
 for(const capability of ['director.propose_prompt','director.run_batch']){
  await test(`已打开目标失效不改最近项目/${capability}`,async()=>{reset([project('other')],'deleted');await assert.rejects(async()=>call(capability,ctx()));assert.deepEqual(q.proposals,[]);assert.deepEqual(q.batches,[]);});
  await test(`无绑定多项目拒绝猜测写入/${capability}`,async()=>{reset([project('recent'),project('older')]);await assert.rejects(async()=>call(capability,ctx()));assert.deepEqual(q.proposals,[]);assert.deepEqual(q.batches,[]);});
 }
 await test('无绑定只读仍可明确标注最近项目',async()=>{reset([project('recent'),project('older')]);const res=await call('director.project_summary',ctx());assert.match(res.text,/最近项目/);assert.match(res.text,/recent/);assert.deepEqual(q.proposals,[]);});
 await test('唯一项目自主提交且不写正文',async()=>{const p=project('single');reset([p]);const original=JSON.stringify(p);await call('director.propose_prompt',ctx());assert.equal(q.proposals.length,1);assert.equal(q.proposals[0].projectId,'single');assert.equal(q.proposals[0].targetId,'single-segment');assert.equal(JSON.stringify(p),original);});
 await test('明确绑定优先于当前打开和排序',async()=>{reset([project('recent'),project('bound')],'recent');await call('director.propose_prompt',ctx('bound'));assert.equal(q.proposals[0].projectId,'bound');assert.equal(q.proposals[0].before,'bound原文');});
 await test('明确批次绑定不指向当前打开项目',async()=>{reset([project('recent'),project('bound')],'recent');await call('director.run_batch',ctx('bound'));assert.deepEqual(q.batches,['bound']);});
 await test('歧义项目不借另一项目预估或确认',async()=>{reset([project('recent'),project('older')]);const d=q.caps.get('director.run_batch');d.confirm('assistant',{op:'missing'});d.estimate({op:'missing'});assert.deepEqual(q.collected,[]);assert.deepEqual(q.batches,[]);});
 await test('真实能力信封的确认和预算预估沿用绑定项目',async()=>{
  reset([project('recent'),project('bound')],'recent');
  const result=await bus.executeCapability('director.run_batch',{op:'missing'},ctx('bound'));
  assert.equal(result.kind,'confirm');assert.deepEqual(q.collected,['bound','bound']);assert.deepEqual(q.batches,[]);
  q.collected=[];const committed=await bus.executeCapability('director.run_batch',{op:'missing'},ctx('bound'),{confirmed:true});
  assert.equal(committed.kind,'done');assert.deepEqual(q.collected,['bound','bound']);assert.deepEqual(q.batches,['bound']);
 });
 await test('完整草案幂等键区分相同80字前缀',async()=>{
  reset([project('idem-project')],'idem-project');const base='同'.repeat(100);
  const a=await bus.executeCapability('director.propose_prompt',{segment_index:1,prompt:base+'甲'},ctx('idem-project'));
  const b=await bus.executeCapability('director.propose_prompt',{segment_index:1,prompt:base+'乙'},ctx('idem-project'));
  assert.equal(a.kind,'done');assert.equal(b.kind,'done');assert.equal(q.proposals.length,2);assert.notEqual(a.data.proposalId,b.data.proposalId);assert.equal(q.proposals[1].after,base+'乙');
 });
 await test('唯一自动项目变化后不复用旧项目提案',async()=>{
  reset([project('unique-a')]);const args={segment_index:1,prompt:'唯一项目相同正文'};
  await bus.executeCapability('director.propose_prompt',args,ctx());q.projects=[project('unique-b')];
  const result=await bus.executeCapability('director.propose_prompt',args,ctx());
  assert.equal(result.kind,'done');assert.equal(q.proposals.length,2);assert.equal(q.proposals[1].projectId,'unique-b');
 });
 await test('锁定段继续拒绝提案',async()=>{const p=project('locked');p.scenes[0].segments[0].locks={executionEn:true};reset([p],'locked');await assert.rejects(async()=>call('director.propose_prompt',ctx('locked')));assert.deepEqual(q.proposals,[]);});
 await test('空项目与空显式ID都不提交',async()=>{reset([]);await assert.rejects(async()=>call('director.propose_prompt',ctx()));reset([project('other')]);await assert.rejects(async()=>call('director.propose_prompt',ctx('')));assert.deepEqual(q.proposals,[]);});
 await test('窄恢复能力只返回原提案，不走submit且无旧确认缓存',async()=>{reset([project('resume-project')]);const def=q.caps.get('director.review_prompt');assert.ok(def,'缺少原提案恢复能力');assert.equal(def.idemKey,undefined);const result=await bus.executeCapability('director.review_prompt',{proposal_id:'original-proposal'},ctx('resume-project'));assert.equal(result.kind,'done');assert.equal(result.data.proposalId,'original-proposal');assert.deepEqual(q.proposals,[]);assert.equal(q.resumes.at(-1).id,'original-proposal');});
 await test('两个会话同项目同草案不复用另一个会话提案缓存',async()=>{reset([project('thread-cache-project')]);q.conversation='thread-a';const args={segment_index:1,prompt:'跨会话相同草案'};const a=await bus.executeCapability('director.propose_prompt',args,ctx());q.conversation='thread-b';const b=await bus.executeCapability('director.propose_prompt',args,ctx());assert.equal(a.kind,'done');assert.equal(b.kind,'done');assert.equal(q.proposals.length,2);assert.notEqual(a.data.proposalId,b.data.proposalId);q.conversation=undefined;});
 q.onInit=undefined;
 const boardCtx={channel:'external',boardId:'current-board'};
 const bindBoard=(p=project('board-bound'))=>{p.boardId='current-board';p.nodeId='director-node';q.projects=[project('global-recent'),p];q.board={loaded:true,activeId:'current-board',boards:{'current-board':{nodes:[]}},nodes:[{id:'director-node',type:'director',data:{projectId:p.id}}]};return p;};
 for(const capability of ['director.project_summary','director.segment_status','director.propose_prompt','director.run_batch']){
  await test(`当前画布唯一双向关联优先全库排序/${capability}`,async()=>{reset([]);const p=bindBoard();const result=await call(capability,capability==='director.run_batch'?{...boardCtx,projectId:p.id}:boardCtx);assert.ok(result);if(capability==='director.project_summary'){assert.match(result.text,/board-bound/);assert.doesNotMatch(result.text,/最近项目/);}if(capability==='director.segment_status')assert.match(result.text,/board-bound/);if(capability==='director.propose_prompt')assert.equal(q.proposals[0].projectId,p.id);if(capability==='director.run_batch')assert.deepEqual(q.batches,[p.id]);});
 }
 for(const change of ['frozen-board','not-loaded','director-not-loaded','missing-board','empty-board','duplicate-node','duplicate-project','dangling-node','foreign-project','wrong-project-node','multiple-projects']){
  await test(`画布映射失效或歧义不回退全库/${change}`,async()=>{reset([]);const p=bindBoard();
   if(change==='frozen-board')q.board.activeId='other-board';if(change==='not-loaded')q.board.loaded=false;if(change==='director-not-loaded')q.directorLoaded=false;if(change==='missing-board')q.board.boards={};if(change==='empty-board')q.board.nodes=[];
   if(change==='duplicate-node')q.board.nodes.push({...q.board.nodes[0]});if(change==='duplicate-project')q.projects.push({...p});if(change==='dangling-node')q.board.nodes.push({id:'dangling',type:'director',data:{projectId:'missing'}});if(change==='foreign-project')p.boardId='other-board';if(change==='wrong-project-node')p.nodeId='another-node';if(change==='multiple-projects'){q.projects.push({...project('second-board-project'),boardId:'current-board',nodeId:'second-director'});q.board.nodes.push({id:'second-director',type:'director',data:{projectId:'second-board-project'}});}
   await assert.rejects(async()=>call('director.propose_prompt',boardCtx));await assert.rejects(async()=>call('director.run_batch',boardCtx));assert.deepEqual(q.proposals,[]);assert.deepEqual(q.batches,[]);
   const d=q.caps.get('director.run_batch');d.confirm('external',{op:'missing'},boardCtx);assert.equal(d.estimate({op:'missing'},boardCtx),null);assert.deepEqual(q.collected,[]);
  });
 }
 await test('当前画布空但全库唯一项目不认领',async()=>{reset([project('global-single')]);q.board={loaded:true,activeId:'current-board',boards:{'current-board':{}},nodes:[]};await assert.rejects(async()=>call('director.propose_prompt',boardCtx));assert.deepEqual(q.proposals,[]);});
 await test('显式跨板或失效ID不能被唯一当前映射掩盖',async()=>{reset([]);bindBoard();for(const projectId of ['global-recent','missing',''])await assert.rejects(async()=>call('director.propose_prompt',{...boardCtx,projectId}));assert.deepEqual(q.proposals,[]);});
 await test('确认估价与批次执行沿用当前画布唯一项目',async()=>{reset([]);bindBoard();const r=await bus.executeCapability('director.run_batch',{op:'missing'},boardCtx);assert.equal(r.kind,'confirm');assert.deepEqual(q.collected,['board-bound','board-bound']);assert.deepEqual(q.batches,[]);});
 await test('已知活动画布不从过期已保存节点推断',async()=>{reset([]);bindBoard();q.board.boards['current-board'].nodes=q.board.nodes;q.board.nodes=[];await assert.rejects(async()=>call('director.propose_prompt',boardCtx));assert.deepEqual(q.proposals,[]);});
 await test('提案准备期间同项目节点迁移不采用旧基线',async()=>{reset([]);const p=bindBoard();q.onInit=()=>{p.nodeId='migrated-director';q.board.nodes[0].id='migrated-director';};try{await assert.rejects(async()=>call('director.propose_prompt',boardCtx));assert.deepEqual(q.proposals,[]);}finally{q.onInit=undefined;}});
 await test('同项目物理映射变化不沿用旧提案幂等回执',async()=>{reset([]);const p=bindBoard(project('mapping-idem'));const args={segment_index:1,prompt:'物理映射不串用'};const a=await bus.executeCapability('director.propose_prompt',args,boardCtx);assert.equal(a.kind,'done');p.nodeId='migrated-director';q.board.nodes[0].id='migrated-director';const result=await bus.executeCapability('director.propose_prompt',args,boardCtx);assert.equal(result.kind,'done');assert.equal(q.proposals.length,2);assert.notEqual(a.data.proposalId,result.data.proposalId);});
 await test('其他caller确认后不允许无冻结projectId重新选B',async()=>{reset([]);bindBoard(project('confirmed-a'));const first=await bus.executeCapability('director.run_batch',{op:'missing'},boardCtx);assert.equal(first.kind,'confirm');bindBoard(project('changed-b'));const result=await bus.executeCapability('director.run_batch',{op:'missing'},boardCtx,{confirmed:true});assert.equal(result.kind,'error');assert.deepEqual(q.batches,[]);});
 await test('画布查询读取实时节点与边，不使用旧持久快照',async()=>{reset([]);q.board={loaded:true,activeId:'current-board',nodes:[{id:'live',type:'prompt',data:{name:'本轮实时草稿'}}],edges:[{id:'live-edge-1'},{id:'live-edge-2'}],boards:{'current-board':{meta:{name:'当前工作稿'},nodes:[{id:'old',type:'prompt',data:{name:'旧持久节点'}}],edges:[]}}};const result=await call('canvas.node_list',boardCtx);assert.match(result.text,/共 1 个节点、2 条连线/);assert.match(result.text,/本轮实时草稿/);assert.doesNotMatch(result.text,/旧持久节点/);});
 for(const kind of ['not-loaded','frozen-board','missing-record'])await test(`画布上下文未就绪或已变化不作为当前事实/${kind}`,async()=>{reset([]);q.board={loaded:true,activeId:'current-board',nodes:[],edges:[],boards:{'current-board':{meta:{name:'当前工作稿'},nodes:[],edges:[]}}};if(kind==='not-loaded')q.board.loaded=false;if(kind==='frozen-board')q.board.activeId='other-board';if(kind==='missing-record')q.board.boards={};await assert.rejects(async()=>call('canvas.node_list',boardCtx));});
 await test('当前空画布读取实时空值而非旧节点',async()=>{reset([]);q.board={loaded:true,activeId:'current-board',nodes:[],edges:[],boards:{'current-board':{meta:{name:'当前工作稿'},nodes:[{id:'old',type:'prompt',data:{name:'旧节点'}}],edges:[]}}};const result=await call('canvas.node_list',boardCtx);assert.match(result.text,/空的/);assert.doesNotMatch(result.text,/旧节点/);});
 console.log(JSON.stringify({passed,failed:failures.length,failures,newModelCalls:0}));if(failures.length)process.exitCode=1;
}finally{delete globalThis.__directorScope;await rm(dir,{recursive:true,force:true});}
