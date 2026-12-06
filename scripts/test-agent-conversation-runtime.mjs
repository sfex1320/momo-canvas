// 真正的对话协调模块，隔离原模型/持久层边界；本脚本不调用模型或连接用户应用。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
let require=createRequire(import.meta.url);try{require.resolve('vite/package.json')}catch{require=createRequire((process.cwd()+"/package.json"))}const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const dependencyRoot=process.env.MOMO_TEST_DEPENDENCY_ROOT?resolve(process.env.MOMO_TEST_DEPENDENCY_ROOT):process.cwd();
const q={calls:[],board:{activeId:'board',nodes:[],edges:[]},runs:[],agent:{conversationId:'chat',messages:[],autonomousPrefs:{mode:'autonomous',limits:{maxCalls:12,maxCost:10,allowUnknownCost:false},modelAdmissionIntervalMs:0}},updates:[]};
q.agent.updateMsg=(id,value)=>q.updates.push([id,value]);globalThis.__conversationQA=q;
const mocks={
 './conversationDesign':'export const claimAgentConversationDesign=()=>{throw Error("本宿主不开放设计新调用")};export const finishAgentConversationDesign=()=>{throw Error("本宿主不开放设计交付")};export const agentConversationDesignReceipt=()=>undefined;',
 './designDelivery':'export const prepareAgentDesignRequest=()=>{throw Error("本宿主不开放设计准备")};',
 './filmWorkflow':'export const getAgentFilmPostPlan=()=>undefined;export const loadAgentFilmPostPlans=async()=>{throw Error("该宿主未开放后期计划IO")};',
 './conversationAttachments':`export const ensureAgentConversationAttachments=async request=>{const q=globalThis.__conversationQA;(q.attachmentRequests??=[]).push(request);const ids=request.images.map(src=>q.board.nodes.find(n=>n.data?.results?.[n.data.picked??0]===src||n.data?.src===src)?.id);if(ids.some(id=>!id))throw Error('无效参考图；完整上传绑定由独立真实函数集成回归覆盖');return [...new Set(ids)]};`,
 '../stores/agentStore':'export const useAgent={getState:()=>globalThis.__conversationQA.agent};',
 '../stores/boardStore':'export const useBoard={getState:()=>globalThis.__conversationQA.board};',
 './store':'export const useAgentRuns={getState:()=>({runs:globalThis.__conversationQA.runs,loaded:globalThis.__conversationQA.loaded??true,error:globalThis.__conversationQA.loadError})};export const loadAgentRuns=async()=>{await globalThis.__conversationQA.onLoad?.();};',
 './preferences':'export const normalizeAgentAssistantPreferences=v=>structuredClone(v);',
 './runtime':`export const startAgentFilmPost=async()=>{throw Error("该宿主未开放后期执行")};export const stopAgentFilmPost=()=>{throw Error("该宿主未开放后期停止")};const q=globalThis.__conversationQA;export async function proposeAgentGoal(...a){q.calls.push(['propose',...a.slice(0,4)]);q.options=a[4];const r={id:'run',boardId:'board',status:'ready',mode:a[1],revision:1,tasks:[],questions:[],applied:true,conversationId:a[4].conversationId,sourceMessageId:a[4].sourceMessageId};q.runs.push(r);a[4].onCreated?.(r.id);if(q.hold)await q.hold;return r.id;}export async function answerAgentGoal(...a){q.calls.push(['answer',...a]);}export async function stopAgentRun(...a){q.calls.push(['stop',...a]);}export async function recoverAgentComfyTask(...a){q.calls.push(['recover',...a]);return {restored:true};}export async function recoverAgentCodexTask(...a){q.calls.push(['recoverCodex',...a]);const t=q.runs.find(r=>r.id===a[0]).tasks.find(t=>t.id===a[1]);t.attempts[0].status='done';t.status='succeeded';return {restored:true};}`,
 '../codexBridge':'export const codexOriginalTasks=async()=>({records:globalThis.__conversationQA.records??[],errors:[]});',
 './canvasBridge':`const q=globalThis.__conversationQA;export async function executeAgentCanvasRun(...a){q.calls.push(['execute',...a]);}export async function materializeAgentCanvasRun(...a){q.calls.push(['materialize',...a]);q.runs.find(r=>r.id===a[0]).applied=true;}export async function reworkAgentCanvasTask(...a){q.calls.push(['rework',...a]);q.runs.find(r=>r.id===a[0]).revision++;}`,
};
const dir=await mkdtemp(join(tmpdir(),'momo-conversation-'));
try{
 const bundle=await build({logLimit:0,loader:{'.md':'text'},entryPoints:[resolve('src/core/agentRuntime/conversation.ts')],bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'只隔离外部边界',setup(b){b.onResolve({filter:/.*/},a=>{if(!a.importer.endsWith('conversation.ts'))return;if(Object.hasOwn(mocks,a.path))return {path:a.path,namespace:'qa'};if(['../agentTurn','../agentProtocol'].includes(a.path))return {path:resolve(dependencyRoot,'src/core',a.path.slice(3)+'.ts')};});b.onLoad({filter:/.*/,namespace:'qa'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
 const file=join(dir,'conversation.cjs');await writeFile(file,bundle.outputFiles[0].contents);const m=require(file);
 const turn=()=>({messageId:'message',goal:'场景A下雨但禁止音效，保留对白',signal:new AbortController().signal});
 await m.executeAgentConversationWorkflow({action:'workflow',operation:'create',goal:'写剧本和分镜'},turn());
 assert.equal(q.calls.filter(c=>c[0]==='propose').length,1);assert.equal(q.calls[0][1],turn().goal,'模型执行方案不得追加到用户原目标');assert.ok(!q.calls[0][1].includes('写剧本和分镜'),'原话未写的模型执行方案应整段丢弃');assert.equal(q.calls[0][2],'autonomous');assert.deepEqual(q.calls[0][3],q.agent.autonomousPrefs.limits);assert.deepEqual(q.updates[0],['message',{agentRunId:'run'}]);assert.equal(q.options.conversationId,'chat');assert.equal(q.options.sourceMessageId,'message');
 console.log('PASS 单次委托、原需求保留、原预算、早期消息关联');
 q.calls=[];q.runs[0].status='paused';await m.executeAgentConversationWorkflow({action:'workflow',operation:'continue',runId:'run'},turn());assert.deepEqual(q.calls,[['execute','run',1]]);
 q.calls=[];q.runs[0].boardId='other';await assert.rejects(m.executeAgentConversationWorkflow({action:'workflow',operation:'continue',runId:'run'},turn()),/画布/);assert.equal(q.calls.length,0);q.runs[0].boardId='board';q.runs[0].conversationId='foreign';await assert.rejects(m.executeAgentConversationWorkflow({action:'workflow',operation:'continue',runId:'run'},turn()),/对话|选中/);assert.equal(q.calls.length,0);q.runs[0].conversationId='chat';
 console.log('PASS 原版本继续、错画布与其他对话隔离');
 q.calls=[];q.runs[0].tasks=[{id:'scene',attempts:[]}];await m.executeAgentConversationWorkflow({action:'workflow',operation:'rework',runId:'run',taskId:'scene'},turn());assert.deepEqual(q.calls,[['rework','run',1,'scene',turn().goal,undefined,undefined,undefined,undefined],['execute','run',2]]);
 q.calls=[];q.runs[0].mode='confirm';await m.executeAgentConversationWorkflow({action:'workflow',operation:'rework',runId:'run',taskId:'scene'},turn());assert.equal(q.calls.length,1);assert.equal(q.calls[0][0],'rework');q.runs[0].mode='autonomous';q.calls=[];
 console.log('PASS 自主返工在新版本接续执行，确认模式不自动执行');
 q.runs[0].tasks=[{id:'image',nodeId:'node',attempts:[{status:'unknown'}]}];await assert.rejects(m.executeAgentConversationWorkflow({action:'workflow',operation:'continue',runId:'run'},turn()),/结果|核对/);assert.equal(q.calls.length,0);
 console.log('PASS 未知结果不重投、不伪造采用');
 q.calls=[];q.runs[0].tasks=[{id:'image',nodeId:'node',kind:'imageGen',status:'needs_review',attempts:[{id:'own-attempt',status:'unknown'}]}];q.records=[{id:'foreign',turnId:'turn',scope:{runId:'other',taskId:'image',attemptId:'own-attempt',boardId:'board',nodeId:'node'}}];await assert.rejects(m.executeAgentConversationWorkflow({action:'workflow',operation:'continue',runId:'run'},turn()),/回执/);assert.equal(q.calls.length,0);
 q.records=[{id:'original',turnId:'turn',scope:{runId:'run',taskId:'image',attemptId:'own-attempt',boardId:'board',nodeId:'node'}}];await m.executeAgentConversationWorkflow({action:'workflow',operation:'continue',runId:'run'},turn());assert.equal(q.calls[0][0],'recoverCodex');assert.equal(q.calls[0][3].id,'original');assert.equal(q.calls.filter(c=>c[0]==='propose').length,0);assert.equal(q.runs[0].tasks[0].attempts.length,1);q.calls=[];
 console.log('PASS 继续只查询精确原图片回执，拒绝其他任务，保留一次原attempt');
 q.runs[0].tasks=[];q.runs[0].applied=false;q.runs[0].status='waiting_approval';q.runs[0].questions=[{id:'direction',text:'结局？',answer:undefined}];assert.equal(await m.answerPendingAgentConversation('开放结局'),true);assert.deepEqual(q.calls.at(-1).slice(0,3),['answer','run',{direction:'开放结局'}]);q.calls=[];q.runs.push({...q.runs[0],id:'second'});assert.equal(await m.answerPendingAgentConversation('新的要求'),false);assert.equal(q.calls.length,0);q.runs.pop();
 console.log('PASS 关键回答续接原任务、多目标歧义不猜测');
 const ctl=new AbortController();ctl.abort();await assert.rejects(m.executeAgentConversationWorkflow({action:'workflow',operation:'create'}, {...turn(),signal:ctl.signal}));assert.equal(q.calls.length,0);
 q.agent.messages=[{id:'message',images:['unmapped-upload']}];await assert.rejects(m.executeAgentConversationWorkflow({action:'workflow',operation:'create'},turn()),/参考图/);assert.equal(q.calls.length,0);q.agent.messages=[];
 console.log('PASS 已取消不建立任务、非法参考图不静默丢弃');
 q.board.nodes=[{id:'generated',type:'imageGen',selected:true,position:{x:0,y:0},data:{results:['old-image','selected-result'],picked:1}}];q.agent.messages=[{id:'user-reference',role:'user',images:['selected-result']}];await m.executeAgentConversationWorkflow({action:'workflow',operation:'create'},turn());assert.equal(q.calls.at(-1)[0],'propose');q.board.nodes=[];q.agent.messages=[];
 q.calls=[];q.agent.autonomousPrefsError='选模策略失效';await assert.rejects(m.executeAgentConversationWorkflow({action:'workflow',operation:'create'},turn()),/策略失效/);assert.equal(q.calls.length,0);delete q.agent.autonomousPrefsError;
 console.log('PASS 已选生成图沿统一入口识别，失效策略阻止委托');
 q.calls=[];q.runs=[];let release;q.hold=new Promise(resolve=>release=resolve);const live=new AbortController();
 const work=m.executeAgentConversationWorkflow({action:'workflow',operation:'create'}, {...turn(),signal:live.signal});
 for(let i=0;i<12&&!q.calls.some(c=>c[0]==='propose');i++)await Promise.resolve();
 assert.equal(q.calls.filter(c=>c[0]==='propose').length,1);live.abort();assert.deepEqual(q.calls.at(-1),['stop','run']);release();await assert.rejects(work);delete q.hold;
 console.log('PASS 委托建立后停止原run，迟到结果不宣称成功');
 // 增量：只验证真实协议/函数；存储、规划及网络端口仍受控，零模型调用。
 const addedFailures=[];
 const check=async(name,fn)=>{try{await fn();console.log('PASS '+name);}catch(e){addedFailures.push(e);console.error('FAIL '+name+': '+e.message);}};
 const waiting=(id='waiting')=>({id,boardId:'board',conversationId:'chat',goal:'保持原目标',mode:'autonomous',status:'waiting_approval',applied:false,revision:1,tasks:[],questions:[{id:'ending',text:'结局？'},{id:'tone',text:'基调？'}]});
 await check('协议承认精确answer ID，不接模型改写的答案',async()=>{
   const built=await build({logLimit:0,loader:{'.md':'text'},entryPoints:[resolve(dependencyRoot,'src/core/agentProtocol.ts')],bundle:true,platform:'node',format:'cjs',write:false});
   const path=join(dir,'protocol.cjs');await writeFile(path,built.outputFiles[0].contents);const p=require(path);
   const selector={sourceAttemptId:'source-real',editableFields:['content.发展']};
   assert.deepEqual(p.normalizeAgentAction({action:'workflow',operation:'rework',runId:'waiting',taskId:'script',repair:selector})?.repair,selector,'原workflow必须保留字段selector');
   for(const operation of ['create','continue','answer','post'])assert.equal(p.normalizeAgentAction({action:'workflow',operation,runId:'waiting',taskId:'script',questionId:'tone',repair:selector}),null);
   for(const repair of [{...selector,instruction:'模型伪造指令'},{...selector,modelResponseText:'伪造raw'},{...selector,editableFields:['references.0']},{...selector,editableFields:['content.发展','content.发展']},{...selector,editableFields:[]},{...selector,editableFields:new Array(1)},Object.assign(Object.create({sourceAttemptId:'source-real'}),{editableFields:['content.发展']})])assert.equal(p.normalizeAgentAction({action:'workflow',operation:'rework',runId:'waiting',taskId:'script',repair}),null);
   for(const bad of [{raw:'{}'},{sourceRequest:{}},{instruction:'模型改写'},{structureVersion:2},{approved:true},{modelId:'other'}])assert.equal(p.normalizeAgentAction({action:'workflow',operation:'rework',runId:'waiting',taskId:'script',repair:selector,...bad}),null);
   const action=p.normalizeAgentAction({action:'workflow',operation:'answer',runId:'waiting',questionId:'tone',answer:'模型改写不得使用'});
   assert.deepEqual(action,{action:'workflow',operation:'answer',runId:'waiting',questionId:'tone'});
   for(const a of [{runId:'waiting'},{runId:'waiting',questionId:''},{runId:'bad/id',questionId:'tone'},{runId:'waiting',questionId:'bad/id'}])assert.equal(p.normalizeAgentAction({action:'workflow',operation:'answer',...a}),null);
 });
 await check('多问题多run精确选答，只转交本轮原文',async()=>{
   q.calls=[];q.runs=[waiting('first'),waiting('second')];q.agent.messages=[];
   assert.deepEqual(m.agentConversationContext()[0].questions.map(v=>v.questionId),['ending']);
   const text='  采用开放结局，禁止添加音效\n保留原对白  ';
   await m.executeAgentConversationWorkflow({action:'workflow',operation:'answer',runId:'second',questionId:'tone',goal:'不得替换原回答'}, {...turn(),goal:text});
   assert.equal(q.calls.length,1);assert.deepEqual(q.calls[0].slice(0,3),['answer','second',{tone:text}]);assert.equal(q.calls[0][3].partial,true);assert.equal(q.calls[0][3].expectedBoardId,'board');
 });
 await check('答题拒错板/错会话/错ID/已答/已落图/取消及await换会话',async()=>{
   const reject=async(change,action={questionId:'ending'},control)=>{q.calls=[];q.runs=[waiting()];q.agent.conversationId='chat';q.agent.messages=[];q.board.nodes=[];change(q.runs[0]);await assert.rejects(m.executeAgentConversationWorkflow({action:'workflow',operation:'answer',runId:'waiting',...action}, {...turn(),...(control?{signal:control.signal}:{})}));assert.equal(q.calls.length,0);};
   await reject(r=>r.boardId='other');await reject(r=>{r.conversationId='other';r.tasks=[{nodeId:'selected'}];q.board.nodes=[{id:'selected',selected:true}];});
   await reject(()=>{},{questionId:'missing'});await reject(r=>r.questions[0].answer='原回答');await reject(r=>r.applied=true);await reject(r=>r.status='canceled');await reject(r=>r.status='running');
   const c=new AbortController();c.abort();await reject(()=>{},undefined,c);
   q.onLoad=()=>{q.agent.conversationId='changed';};try{await reject(()=>{});}finally{delete q.onLoad;q.agent.conversationId='chat';}
 });
 await check('唯一原对话多题自由回答按顺序partial，foreign/多run不自动猜归属',async()=>{
   q.agent.conversationId='chat';q.agent.messages=[];q.board.nodes=[];q.calls=[];q.runs=[waiting()];
   assert.equal(await m.answerPendingAgentConversation('开放结局',turn()),true);assert.deepEqual(q.calls[0].slice(0,3),['answer','waiting',{ending:'开放结局'}]);assert.equal(q.calls[0][3].partial,true);assert.equal(q.calls[0][3].expectedBoardId,'board');
   q.runs[0].questions[0].answer='开放结局';q.calls=[];assert.equal(await m.answerPendingAgentConversation('暖色且禁止音效',turn()),true);assert.deepEqual(q.calls[0].slice(0,3),['answer','waiting',{tone:'暖色且禁止音效'}]);assert.equal(q.calls[0][3].partial,true);
   q.calls=[];q.runs=[waiting('a'),waiting('b')];assert.equal(await m.answerPendingAgentConversation('不猜目标',turn()),false);assert.equal(q.calls.length,0);
   q.runs=[{...waiting(),conversationId:'foreign',tasks:[{nodeId:'selected',attempts:[]}]}];q.board.nodes=[{id:'selected',selected:true}];assert.equal(await m.answerPendingAgentConversation('不得接管foreign',turn()),false);assert.equal(q.calls.length,0);
   q.runs=[{...waiting(),conversationId:undefined}];q.agent.messages=[{id:'link',agentRunId:'waiting'}];q.board.nodes=[];assert.equal(await m.answerPendingAgentConversation('原关联旧run',turn()),true);assert.equal(q.calls.at(-1)[3].partial,true);
 });
 await check('自由回答保留取消与load后归属检查',async()=>{
   q.calls=[];q.runs=[waiting()];q.agent.messages=[];q.agent.conversationId='chat';q.board.nodes=[];
   const c=new AbortController();c.abort();await assert.rejects(m.answerPendingAgentConversation('答',{...turn(),signal:c.signal}));assert.equal(q.calls.length,0);
   q.onLoad=()=>{q.agent.conversationId='changed';};try{await assert.rejects(m.answerPendingAgentConversation('答',turn()),/对话/);}finally{delete q.onLoad;q.agent.conversationId='chat';}assert.equal(q.calls.length,0);
 });
 // 逐字提取实际生产answer函数及三个纯依赖，不复制函数实现。
 const ts=require('typescript');
 const extract=async(path,names)=>{const source=await readFile(resolve(dependencyRoot,path),'utf8'),ast=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true);return names.map(name=>{const node=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);assert.ok(node,'缺实际函数 '+name);return source.slice(node.getStart(ast),node.end);}).join('\n');};
 await check('真实主发送函数经受控workflow.answer意图转交首题原文，非零模型语义验收',async()=>{
   const sent=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:`const q=globalThis.__conversationQA,useAgent={getState:()=>q.agent,setState:p=>Object.assign(q.agent,p)},useBoard={getState:()=>q.board};let activeTurn=null;const agentLoop=(messageId,signal)=>q.routeIntent(messageId,signal),isAbortError=e=>e?.name==='AbortError',pushError=()=>{},resolveModelCard=()=>({}),maybeCompressHistory=async()=>{};\n${await extract('src/core/agentEngine.ts',['sendAgentMessage'])}`,loader:'ts',resolveDir:resolve(dependencyRoot,'src/core')},bundle:true,platform:'node',format:'cjs',write:false});
   const sentPath=join(dir,'actual-main-send.cjs');await writeFile(sentPath,sent.outputFiles[0].contents);const send=require(sentPath);
   q.calls=[];q.runs=[waiting()];q.agent.messages=[];q.agent.running=false;q.agent.resolver=null;q.agent.attachments=[];q.agent.draft='  开放结局，禁止音效且保留对白  ';q.agent.pushUser=(text,images)=>q.agent.messages.push({id:'sent-user',role:'user',text,images});q.agent.beginAssistant=()=>{q.agent.messages.push({id:'sent-assistant',role:'assistant'});return 'sent-assistant';};
   q.routeIntent=async(messageId,signal)=>m.executeAgentConversationWorkflow({action:'workflow',operation:'answer',runId:'waiting',questionId:'ending'},{messageId,signal,goal:q.agent.messages.find(v=>v.role==='user').text});
   await send.sendAgentMessage();assert.deepEqual(q.calls.map(v=>v.slice(0,3)),[['answer','waiting',{ending:'开放结局，禁止音效且保留对白'}]]);assert.equal(q.calls[0][3].partial,true);assert.equal(q.agent.draft,'');assert.equal(q.agent.running,false);assert.equal(q.agent.messages.filter(v=>v.role==='user').length,1);assert.deepEqual(q.updates.at(-1),['sent-assistant',{agentRunId:'waiting'}]);delete q.routeIntent;
 });
 const actual=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:`import {agentAudioTrackContract} from './src/core/agentRuntime/audioContract';import {agentNeedsCostLimitConsent} from ${JSON.stringify(resolve(dependencyRoot,'src/core/agentRuntime/callLimits.ts'))};import {agentFingerprint} from ${JSON.stringify(resolve(dependencyRoot,'src/core/agentRuntime/fingerprint.ts'))};\nconst q=globalThis.__conversationQA,controllers=new Map(),useBoard={getState:()=>q.board},useAgent={getState:()=>q.agent},useSettings={getState:()=>({settings:{models:{providers:[]},search:{}}})};const getAgentRun=()=>q.answerRun;const changeAgentRun=async(id,change)=>{q.beforeChange?.();q.answerRun=change(q.answerRun);};const requestAgentRunCostLimit=()=>{throw Error('本答题宿主不处理费用授权')},stopAgentRun=()=>{throw Error('本答题宿主不停止任务')};const proposeAgentGoal=async(...args)=>{q.plans.push(args);return args[3];};\n${await extract('src/core/agentRuntime/models.ts',['safeAgentText'])}\n${await extract('src/core/agentRuntime/content.ts',['agentEffectiveGoal','agentContentPolicy'])}\n${await extract('src/core/agentRuntime/runtime.ts',['answerAgentGoal'])}`,loader:'ts',resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false});
 const actualPath=join(dir,'actual-answer.cjs');await writeFile(actualPath,actual.outputFiles[0].contents);const real=require(actualPath);
 await check('费用问题的继续或暂不生成仍先拒绝外来对话',async()=>{
   for(const text of ['已调高预算，继续','暂不生成']){q.answerRun=waiting();q.answerRun.conversationId='foreign';q.answerRun.questions[0].text='费用上限为0元，请继续还是暂不生成？';q.plans=[];const before=structuredClone(q.answerRun);await assert.rejects(real.answerAgentGoal('waiting',{ending:text},{expectedBoardId:'board',partial:true}),/原对话/);assert.deepEqual(q.answerRun,before);assert.equal(q.plans.length,0);}
 });
 await check('实际Runtime部分回答零规划，最后一题原规划一次且硬约束保留',async()=>{
   q.answerRun=waiting();q.plans=[];const opts={expectedBoardId:'board',partial:true,signal:new AbortController().signal};
   assert.equal(await real.answerAgentGoal('waiting',{ending:'环境音仅雨声'},opts),'waiting');assert.equal(q.plans.length,0);assert.equal(q.answerRun.questions[1].answer,'');assert.deepEqual(q.answerRun.contentPolicy.environmentSound.allowed,['雨声']);
   await real.answerAgentGoal('waiting',{tone:'温暖'},opts);assert.equal(q.plans.length,1);assert.equal(q.plans[0][3],'waiting');assert.equal(q.answerRun.questions[0].answer,'环境音仅雨声');
 });
 await check('实际Runtime原批答缺省仍拒不完整，取消/换板/原记录漂移与完整目标超限仍拒',async()=>{
   q.answerRun=waiting();q.plans=[];await assert.rejects(real.answerAgentGoal('waiting',{ending:'开放结局'}),/关键问题/);assert.equal(q.plans.length,0);
   const c=new AbortController();c.abort();await assert.rejects(real.answerAgentGoal('waiting',{ending:'答'},{partial:true,signal:c.signal}));
   await assert.rejects(real.answerAgentGoal('waiting',{ending:'答'},{partial:true,expectedBoardId:'other'}),/画布/);
   q.beforeChange=()=>{q.answerRun={...q.answerRun,revision:2};};try{await assert.rejects(real.answerAgentGoal('waiting',{ending:'答'},{partial:true}),/变化/);}finally{delete q.beforeChange;}
   q.answerRun=waiting();q.beforeChange=()=>{q.agent.conversationId='other';};try{await assert.rejects(real.answerAgentGoal('waiting',{ending:'答'},{partial:true}),/对话/);}finally{delete q.beforeChange;q.agent.conversationId='chat';}
   q.answerRun=waiting();for(const answers of [{missing:'答'},{ending:'答',tone:'答'},{ending:''},{ending:'答'.repeat(2401)}])await assert.rejects(real.answerAgentGoal('waiting',answers,{partial:true}),/回答无效/);
   q.answerRun={...waiting(),goal:'原'.repeat(12000)};await assert.rejects(real.answerAgentGoal('waiting',{ending:'回答'},{partial:true}),/12000/);assert.equal(q.plans.length,0);
 });

 await check('实际上下文准备等待原加载，保持原run及首题ID',async()=>{
   q.loaded=false;q.loadError=undefined;q.runs=[];q.agent.messages=[];q.board.activeId='board';q.agent.conversationId='chat';let release;q.onLoad=()=>new Promise(r=>release=()=>{q.loaded=true;q.runs=[waiting()];r();});let done=false;const pending=m.prepareAgentConversationContext(new AbortController().signal,{boardId:'board',conversationId:'chat'}).then(v=>{done=true;return v;});await new Promise(r=>setImmediate(r));assert.equal(done,false);release();const context=await pending;assert.equal(context[0].runId,'waiting');assert.equal(context[0].questions[0].questionId,'ending');delete q.onLoad;
 });
 await check('实际准备在共享读盘仍挂起时可以取消且不会委托',async()=>{
   q.calls=[];q.loaded=false;let release;q.onLoad=()=>new Promise(r=>release=r);const c=new AbortController(),pending=m.prepareAgentConversationContext(c.signal,{boardId:'board',conversationId:'chat'});c.abort();await Promise.race([assert.rejects(pending,/取消|abort/i),new Promise((_,reject)=>setTimeout(()=>reject(Error('取消未及时返回')),300))]);assert.equal(q.calls.length,0);release();delete q.onLoad;q.loaded=true;
 });
 for(const kind of ['board','conversation'])await check('实际准备拒绝等待中'+kind+'变化',async()=>{
   q.calls=[];q.loaded=false;q.board.activeId='board';q.agent.conversationId='chat';q.onLoad=()=>{q.loaded=true;if(kind==='board')q.board.activeId='elsewhere';else q.agent.conversationId='another';};try{await assert.rejects(m.prepareAgentConversationContext(new AbortController().signal,{boardId:'board',conversationId:'chat'}),/画布|对话|变化/);assert.equal(q.calls.length,0);}finally{delete q.onLoad;q.board.activeId='board';q.agent.conversationId='chat';}
 });
 await check('实际准备拒绝读盘失败和未加载空数组，保留错误',async()=>{
   q.calls=[];q.onLoad=()=>{throw Error('磁盘原错误');};await assert.rejects(m.prepareAgentConversationContext(new AbortController().signal),/磁盘原错误/);delete q.onLoad;q.loaded=false;await assert.rejects(m.prepareAgentConversationContext(new AbortController().signal),/读取|加载/);q.loaded=true;q.loadError='原持久任务损坏';await assert.rejects(m.prepareAgentConversationContext(new AbortController().signal),/损坏/);delete q.loadError;assert.equal(q.calls.length,0);
 });

 await check('较早明确选中任务不会被五个新任务挤掉，仍保持五个上限',async()=>{
   q.agent.messages=[];q.agent.conversationId='chat';q.board.activeId='board';q.board.nodes=[{id:'selected-node',selected:true}];const picked={...waiting(),id:'selected-old',conversationId:'foreign',tasks:[{id:'old-task',nodeId:'selected-node',goal:'原任务',status:'pending',attempts:[]}]},recent=Array.from({length:5},(_,i)=>({...waiting(),id:'new-'+i,tasks:[]}));q.runs=[picked,...recent];const ids=m.agentConversationContext().map(r=>r.runId);assert.deepEqual(ids,['selected-old','new-1','new-2','new-3','new-4']);assert.equal(ids.length,5);
 });
 await check('无选择保持原最近五个，外对话且未选择的旧任务不泄漏',async()=>{
   q.board.nodes=[];assert.deepEqual(m.agentConversationContext().map(r=>r.runId),['new-0','new-1','new-2','new-3','new-4']);
 });
 await check('恰好五个选中run不再补其他任务，六个明确run拒绝静默截断',async()=>{
   const picked=Array.from({length:6},(_,i)=>({...waiting(),id:'picked-'+i,conversationId:'foreign',tasks:[{id:'task-'+i,nodeId:'node-'+i,goal:'原任务',status:'pending',attempts:[]}]})),recent=Array.from({length:5},(_,i)=>({...waiting(),id:'recent-'+i,tasks:[]}));q.runs=[...picked.slice(0,5),...recent];q.board.nodes=picked.slice(0,5).map((r,i)=>({id:'node-'+i,selected:true}));assert.deepEqual(m.agentConversationContext().map(r=>r.runId),picked.slice(0,5).map(r=>r.id));q.runs=[...picked,...recent];q.board.nodes.push({id:'node-5',selected:true});assert.throws(()=>m.agentConversationContext(),/选中|明确|5/);q.board.nodes=[];
 });
 // 只冻结prepare等待窗口内的选择集合，原工具及等待后的画布行为不另加限制。
 const duringContextLoad=async(beforeNodes,change,expectedIds)=>{
   q.calls=[];q.loaded=false;q.loadError=undefined;q.agent.messages=[];q.agent.conversationId='chat';q.board.activeId='board';q.board.nodes=structuredClone(beforeNodes);
   q.runs=['a','b'].map(id=>({...waiting('run-'+id),conversationId:'foreign',tasks:[{id:'task-'+id,nodeId:id,goal:'原任务'+id,status:'pending',attempts:[]}]}));
   const runsBefore=structuredClone(q.runs);let release;q.onLoad=()=>new Promise(resolve=>release=()=>{q.loaded=true;resolve();});
   const pending=m.prepareAgentConversationContext(new AbortController().signal,{boardId:'board',conversationId:'chat'});
   try{
     await new Promise(resolve=>setImmediate(resolve));assert.equal(typeof release,'function');change();const boardAfterChange=structuredClone(q.board);release();
     if(expectedIds===undefined)await assert.rejects(pending,/选中|选择|选区/);else assert.deepEqual((await pending).map(r=>r.runId),expectedIds);
     assert.deepEqual(q.runs,runsBefore);assert.deepEqual(q.board,boardAfterChange);assert.equal(q.calls.length,0);
   }finally{delete q.onLoad;q.loaded=true;}
 };
 await check('上下文加载期间A切B在模型前拒绝，不返回新选择任务',()=>duringContextLoad([{id:'a',selected:true},{id:'b'}],()=>{q.board.nodes[0].selected=false;q.board.nodes[1].selected=true;}));
 await check('上下文加载期间无选择变有选择在模型前拒绝',()=>duringContextLoad([{id:'a'},{id:'b'}],()=>{q.board.nodes[1].selected=true;}));
 await check('上下文加载期间选中目标删除在模型前拒绝',()=>duringContextLoad([{id:'a',selected:true},{id:'b'}],()=>{q.board.nodes=q.board.nodes.filter(n=>n.id!=='a');}));
 await check('上下文加载期间同一选择集合重排仍可读取原任务',()=>duringContextLoad([{id:'a',selected:true},{id:'b',selected:true}],()=>{q.board.nodes.reverse();},['run-a','run-b']));
 await check('上下文加载期间未选节点普通变化不冻结整板',()=>duringContextLoad([{id:'a',selected:true},{id:'b',position:{x:0,y:0},data:{text:'旧值'}}],()=>{q.board.nodes[1].position.x=50;q.board.nodes[1].data.text='新值';},['run-a']));
 if(addedFailures.length)throw new AggregateError(addedFailures,'显式答题增量失败 '+addedFailures.length);
}finally{await rm(dir,{recursive:true,force:true});delete globalThis.__conversationQA;}
