const { completeAgentUnusedModule } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
const { agentEvidenceDir, readAgentFixture } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 真实conversation/协议/Engine分支；只隔离原Store、Runtime与持久回执读取端口，零模型/原生/网络。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
const [sourceArg=process.cwd(),outArg=agentEvidenceDir('conversation-film-post'),depsArg=process.cwd()]=process.argv.slice(2);
const sourceRoot=resolve(sourceArg),out=resolve(outArg),deps=resolve(depsArg);
const require=createRequire(join(deps,'package.json')),{build}=createRequire(require.resolve('vite/package.json'))('esbuild'),ts=require('typescript');
await mkdir(out,{recursive:true});
const q={};globalThis.__filmPostQA=q;
const checks=[],hash=s=>createHash('sha256').update(s).digest('hex');
const sourceNames=['src/core/agentProtocol.ts','src/core/agentRuntime/conversation.ts','src/core/agentEngine.ts'];
const sources=Object.fromEntries(await Promise.all(sourceNames.map(async p=>[p,await readFile(join(sourceRoot,p),'utf8')])));
const bundle=async(name,options)=>{const built=await build({logLimit:0,loader:{'.md':'text'},bundle:true,platform:'node',format:'cjs',write:false,...options});const p=join(out,name+'.cjs');await writeFile(p,built.outputFiles[0].contents);return require(p);};
const boundary={
 '../stores/agentStore':`export const useAgent={getState:()=>globalThis.__filmPostQA.agent,subscribe:fn=>globalThis.__filmPostQA.subscribe('agent',fn)};`,
 '../stores/boardStore':`export const useBoard={getState:()=>globalThis.__filmPostQA.board,subscribe:fn=>globalThis.__filmPostQA.subscribe('board',fn)};`,
 './store':`export const useAgentRuns={getState:()=>({runs:globalThis.__filmPostQA.runs}),subscribe:fn=>globalThis.__filmPostQA.subscribe('runs',fn)};export const loadAgentRuns=async()=>{await globalThis.__filmPostQA.onLoad?.();};`,
 './conversationAttachments':`export const ensureAgentConversationAttachments=async()=>{throw Error('本检查禁止建立新参考节点')};`,
 './preferences':`export const normalizeAgentAssistantPreferences=v=>v??{};`,
 './runtime':`const q=globalThis.__filmPostQA;export const startAgentFilmPost=(...a)=>q.startPost(...a),stopAgentFilmPost=id=>q.stopPost(id);export async function stopAgentRun(id){q.calls.push(['stop-run',id]);}export async function proposeAgentGoal(){q.modelCalls++;throw Error('禁止规划/模型调用');}export async function answerAgentGoal(){q.modelCalls++;throw Error('禁止规划/模型调用');}export async function recoverAgentCodexTask(){throw Error('禁止恢复模型任务');}export async function recoverAgentComfyTask(){throw Error('禁止恢复模型任务');}`,
 './canvasBridge':`const q=globalThis.__filmPostQA;export const executeAgentCanvasRun=(...a)=>{q.calls.push(['execute',...a]);},materializeAgentCanvasRun=()=>{throw Error('禁止新落图')},reworkAgentCanvasTask=()=>{throw Error('禁止返工生成')};`,
 './filmWorkflow':`export const loadAgentFilmPostPlans=async()=>{await globalThis.__filmPostQA.onFilmLoad?.();};export const getAgentFilmPostPlan=id=>{const p=globalThis.__filmPostQA.plan;return p?.runId===id?structuredClone(p):undefined;};`,
};
let conversation,protocol,engine;
const authorityText='请用现有素材完成后期成片，不生成新素材。';
const file={assetId:'output',path:'C:/fixture/output.mp4',sha256:'a'.repeat(64),byteLength:10};
const receipt=()=>({schemaVersion:1,id:'film_original',runId:'run',boardId:'board',projectId:'project',nodeId:'director',revision:6,scope:'existing-media-post',newModelCalls:0,contentAcceptance:'unverified',options:{},sourceFingerprint:'original-source',sourceAssetIds:['video'],files:[{...file,assetId:'video',path:'C:/fixture/input.mp4'}],originalDeliveries:[],stage:'delivered',status:'delivered',outPath:file.path,taskId:'render_film_original',renderSignature:'render-original',projectSignature:'project-original',sourceTakeIds:['take'],deliveryId:'delivery',assetId:'output',outputFile:{...file},renderedFile:{...file},createdAt:1,updatedAt:2,elapsedMs:1});
function reset(text=authorityText){
 for(const k of Object.keys(q))delete q[k];
 q.calls=[];q.modelCalls=0;q.listeners={agent:new Set(),board:new Set(),runs:new Set()};
 q.subscribe=(kind,fn)=>{q.listeners[kind].add(fn);return()=>q.listeners[kind].delete(fn);};q.emit=kind=>{for(const fn of q.listeners[kind])fn();};
 q.board={loaded:true,activeId:'board',nodes:[{id:'video-node',type:'videoGen',data:{},position:{x:0,y:0},selected:false}],edges:[]};
 q.runs=[{id:'run',boardId:'board',conversationId:'chat',goal:'原目标禁止新增音效',status:'succeeded',applied:true,applying:false,revision:6,mode:'autonomous',limits:{maxCalls:1,maxCost:0,allowUnknownCost:false,timeoutMs:600000},elapsedMs:12,directorBinding:{projectId:'project',nodeId:'director'},tasks:[{id:'video',nodeId:'video-node',kind:'videoGen',goal:'原视频',data:{},dependsOn:[],inputs:[],quality:[],outputAssetIds:[],status:'succeeded',attempts:[]}],questions:[]}];
 q.agent={running:true,conversationId:'chat',messages:[{id:'user',role:'user',text},{id:'assistant',role:'assistant',text:''}],autonomousPrefs:{mode:'autonomous'},updateMsg:(id,patch)=>{const m=q.agent.messages.find(v=>v.id===id);if(m)Object.assign(m,patch);q.emit('agent');},addStep:()=>{q.steps??=[];q.steps.push({id:'step',status:'running'});return 'step';},setStep:(id,sid,patch)=>Object.assign(q.steps.find(s=>s.id===sid),patch)};
 q.startPost=(id,options)=>{q.calls.push(['post',id,options]);if(q.rejectStart)return Promise.reject(Error('原任务或画布正在执行'));return(async()=>{await q.hold;if(q.postError)throw Error(q.postError);const r=q.returnPlan??receipt();q.plan=structuredClone(q.persistedPlan??r);return structuredClone(r);})();};
 q.stopPost=id=>q.calls.push(['stop-post',id]);
}
const turn=(signal=new AbortController().signal)=>({messageId:'assistant',goal:q.agent.messages[0].text,signal});
const post={action:'workflow',operation:'post',runId:'run'};
const check=async(name,fn)=>{try{await fn();checks.push({name,passed:true});console.log('PASS '+name);}catch(e){checks.push({name,passed:false,error:e.stack??String(e)});console.error('FAIL '+name+': '+e.message);}};
const rejectNoPost=async(change,text=authorityText,action=post)=>{reset(text);change?.();await assert.rejects(conversation.executeAgentConversationWorkflow(action,turn()));assert.equal(q.calls.filter(v=>v[0]==='post').length,0);assert.equal(q.modelCalls,0);};
try{
 protocol=await bundle('actual-protocol',{stdin:{contents:sources['src/core/agentProtocol.ts'],sourcefile:'agentProtocol.ts',loader:'ts',resolveDir:join(deps,'src/core')}});
 boundary['./goalSupervisorHost']='export const answerAgentPersistentGoal=()=>{throw Error("后期专项不补答总控")},continueAgentGoalSupervision=()=>{throw Error("后期专项不执行总控")},resumeAgentPersistentGoal=()=>{throw Error("后期专项不恢复总控")};';boundary['./scheduler']='export const emptyReviewResumeCount=()=>undefined;';
for(const [key,value]of Object.entries(boundary)){const target=resolve(sourceRoot,'src/core/agentRuntime',key)+'.ts';if((await import('node:fs')).existsSync(target))boundary[key]=completeAgentUnusedModule(value,target);}
conversation=await bundle('actual-conversation',{stdin:{contents:sources['src/core/agentRuntime/conversation.ts'],sourcefile:'conversation.ts',loader:'ts',resolveDir:join(deps,'src/core/agentRuntime')},plugins:[{name:'原外部端口隔离',setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(boundary,a.path)?{path:a.path,namespace:'fixture'}:a.path==='../agentProtocol'?{path:a.path,namespace:'protocol'}:undefined);b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:boundary[a.path],loader:'js'}));b.onLoad({filter:/.*/,namespace:'protocol'},()=>({contents:sources['src/core/agentProtocol.ts'],loader:'ts',resolveDir:join(sourceRoot,'src/core')}));}}]});
 await check('post协议只接原runId，拒模型选项/路径/新生成/伪授权字段',async()=>{
   assert.deepEqual(protocol.normalizeAgentAction(post),post);
   for(const extra of [{goal:'模型声称已获授权'},{options:{presetId:'1080h'}},{audioSources:[]},{path:'C:/x.mp4'},{confirmed:true},{taskId:'video'},{questionId:'q'}])assert.equal(protocol.normalizeAgentAction({...post,...extra}),null);
   assert.equal(protocol.normalizeAgentAction({...post,runId:'bad/id'}),null);
 });
 await check('本轮真实显式请求一次调用原post({})，原持久回执私有核验，预算和attempt不改',async()=>{
   reset();const before=structuredClone(q.runs),t=turn();assert.equal(await conversation.executeAgentConversationWorkflow(post,t),'run');
   assert.deepEqual(q.calls,[['post','run',{}]]);assert.deepEqual(q.runs,before);assert.equal(q.modelCalls,0);
   assert.equal(conversation.verifyAgentConversationFilmPostReceipt('run',t).deliveryId,'delivery');
   assert.equal(Object.values(q.listeners).reduce((n,s)=>n+s.size,0),0);
 });
 await check('明确同义请求可用，不依赖某一句固定中文',async()=>{
   for(const text of ['仅使用当前已选视频，继续剪辑并导出成片，零新增模型调用。','请把已有片段合成成片，不调用模型。','现在基于原有镜头执行后期合成，只用现有素材。','请基于现有选片完成成片，不调用任何模型。','只用已选镜头剪成成片。','请用现有素材完成后期成片，保留片名‘Momo’，不重新生成素材。','请用现有素材完成后期成片，保留片名“能否？”，不重新生成素材。','可以帮我把现有素材剪成成片吗？不生成新素材。','能否帮我用现有素材完成后期？不调用模型。','请帮我把已有片段合成成片好吗？不生成新素材。']){reset(text);await conversation.executeAgentConversationWorkflow(post,turn());assert.deepEqual(q.calls,[['post','run',{}]]);}
 });
 await check('否定/询问/假设/引用/仅预览及没有零生成边界的正文不授权',async()=>{
   for(const text of ['不要用现有素材完成后期，不生成新素材。','能否用现有素材完成后期，不生成新素材？','如何用现有素材完成后期，不生成新素材','如果用现有素材完成后期，不生成新素材会怎样','请解释“用现有素材完成后期，不生成新素材”','用现有素材完成后期，不生成新素材；先别执行。','请用现有素材预览后期，不生成新素材。','请用现有素材完成后期。','请生成新素材再完成后期。','请用现有素材完成后期，不生成新素材；我不想执行。','请用现有素材完成后期，不生成新素材；先不做。','请用现有素材完成后期，不生成新素材，只想了解步骤。','“请用现有素材完成后期，不生成新素材。”','请执行‘用现有素材完成后期，不生成新素材’这句话。','请用现有素材完成后期，片名‘不生成新素材’。','可以帮我解释如何用现有素材完成后期吗？不生成新素材。','可以帮我用现有素材完成后期吗？不生成新素材，但先别执行。'])await rejectNoPost(undefined,text);
 });
 await check('模型JSON/turn.goal/旧用户消息/非真实尾对不能自称本轮授权',async()=>{
   await rejectNoPost(undefined,'普通聊天',{...post,goal:authorityText});
   reset('普通聊天');await assert.rejects(conversation.executeAgentConversationWorkflow(post,{...turn(),goal:authorityText}));assert.equal(q.calls.length,0);
   await rejectNoPost(()=>q.agent.messages.unshift({id:'old',role:'user',text:authorityText}),'普通聊天');
   await rejectNoPost(()=>q.agent.running=false);await rejectNoPost(()=>q.agent.messages[0].role='assistant');await rejectNoPost(()=>q.agent.messages[1].id='other');
 });
 await check('原continue保持，只执行原未完成DAG，已成功不默认启动后期',async()=>{
   reset('继续');await conversation.executeAgentConversationWorkflow({action:'workflow',operation:'continue',runId:'run'},turn());assert.deepEqual(q.calls,[]);
   q.runs[0].status='paused';await conversation.executeAgentConversationWorkflow({action:'workflow',operation:'continue',runId:'run'},turn());assert.deepEqual(q.calls,[['execute','run',6]]);
 });
 await check('错板/错对话/未落图/在途/取消run/未知模型结果均0post',async()=>{
   for(const change of [()=>q.runs[0].boardId='other',()=>q.runs[0].conversationId='other',()=>q.runs[0].applied=false,()=>q.runs[0].applying=true,()=>q.runs[0].status='running',()=>q.runs[0].status='planning',()=>q.runs[0].status='canceled',()=>q.runs[0].tasks[0].attempts.push({status:'unknown'}),()=>delete q.runs[0].directorBinding])await rejectNoPost(change);
 });
 await check('load期间原正文/板/对话/版本变化或预取消拒绝，不启动后期',async()=>{
   for(const change of [()=>q.agent.messages[0].text+='更改',()=>q.board.activeId='other',()=>q.agent.conversationId='other'])await rejectNoPost(()=>q.onLoad=change);
   await rejectNoPost(()=>q.onFilmLoad=()=>q.runs[0].revision++);
   reset();const c=new AbortController();c.abort();await assert.rejects(conversation.executeAgentConversationWorkflow(post,turn(c.signal)));assert.equal(q.calls.length,0);
 });
 await check('已有plan复用原冻结options；缺逐轨证据/预算拒绝原样返回，不新建或假称交付',async()=>{
   reset();q.plan={...receipt(),options:{presetId:'1080h',audioSources:[{trackId:'music',assetId:'music',kind:'music',provenance:'shared-imported',statement:'原明确来源',environmentSoundSources:[]}]}};q.returnPlan=structuredClone(q.plan);
   await conversation.executeAgentConversationWorkflow(post,turn());assert.deepEqual(q.calls,[['post','run',undefined]]);
   for(const error of ['每条已有音轨必须明确槽来源','原总时限已用尽，不重置后期预算']){reset();q.postError=error;await assert.rejects(conversation.executeAgentConversationWorkflow(post,turn()),new RegExp(error));assert.equal(q.calls.filter(v=>v[0]==='post').length,1);assert.equal(q.modelCalls,0);}
 });
 await check('后期在途取消/切板/切对话/编辑原文/任务归属漂移只暂停本次原post并拒迟到回执',async()=>{
   for(const drift of ['abort','board','conversation','text','run','removed']){
     reset();let release;q.hold=new Promise(r=>release=r);const c=new AbortController(),t=turn(c.signal),work=conversation.executeAgentConversationWorkflow(post,t);
     for(let i=0;i<30&&!q.calls.some(v=>v[0]==='post');i++)await Promise.resolve();await Promise.resolve();
     assert.equal(q.calls.filter(v=>v[0]==='post').length,1);
     let emissionError;try{if(drift==='abort')c.abort();else if(drift==='board'){q.board.activeId='other';q.emit('board');}else if(drift==='conversation'){q.agent.conversationId='other';q.emit('agent');}else if(drift==='text'){q.agent.messages[0].text+='变更';q.emit('agent');}else if(drift==='removed'){q.runs=[];q.stopPost=id=>{q.calls.push(['stop-post',id]);throw Error('原任务已移除');};q.emit('runs');}else{q.runs[0].directorBinding.projectId='other';q.emit('runs');}}catch(e){emissionError=e;}finally{release();}
     await assert.rejects(work);assert.equal(emissionError,undefined,'守卫不能向Store订阅者抛出异常');assert.deepEqual(q.calls.filter(v=>v[0].startsWith('stop')),[['stop-post','run']]);assert.equal(Object.values(q.listeners).reduce((n,s)=>n+s.size,0),0);
   }
 });
 await check('正常assistant流式文字不误失效；并发原锁拒绝不能暂停别人的flight',async()=>{
   reset();q.onFilmLoad=()=>{q.agent.messages[1].text='正在理解';q.emit('agent');};await conversation.executeAgentConversationWorkflow(post,turn());assert.equal(q.calls.filter(v=>v[0]==='post').length,1);
   reset();q.rejectStart=true;const c=new AbortController(),work=conversation.executeAgentConversationWorkflow(post,turn(c.signal));for(let i=0;i<30&&!q.calls.length;i++)await Promise.resolve();c.abort();await assert.rejects(work);assert.equal(q.calls.filter(v=>v[0].startsWith('stop')).length,0);
 });
 await check('回执必须原持久全值+归属一致，伪造/错signal/错消息/后续漂移拒绝',async()=>{
   reset();let t=turn();await conversation.executeAgentConversationWorkflow(post,t);for(const wrong of [{...t,signal:new AbortController().signal},{...t,messageId:'foreign'}])assert.throws(()=>conversation.verifyAgentConversationFilmPostReceipt('run',wrong));assert.throws(()=>conversation.verifyAgentConversationFilmPostReceipt('other',t));
   q.plan.deliveryId='tampered';assert.throws(()=>conversation.verifyAgentConversationFilmPostReceipt('run',t));
   for(const change of [p=>p.boardId='other',p=>p.projectId='other',p=>p.revision=7,p=>p.newModelCalls=1]){reset();q.returnPlan=receipt();change(q.returnPlan);await assert.rejects(conversation.executeAgentConversationWorkflow(post,turn()));}
   reset();q.persistedPlan={...receipt(),deliveryId:'different'};await assert.rejects(conversation.executeAgentConversationWorkflow(post,turn()));
 });
 // 取实际Engine workflow if分支和发送函数，执行原分支/原finally，不复制其判定逻辑。
 const engineSource=sources['src/core/agentEngine.ts'],ast=ts.createSourceFile('agentEngine.ts',engineSource,ts.ScriptTarget.Latest,true);let workflow;
 const visit=n=>{if(ts.isIfStatement(n)&&n.expression.getText(ast)==='act.action === "workflow"')workflow=n.getText(ast);ts.forEachChild(n,visit);};visit(ast);assert(workflow);
 const send=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='sendAgentMessage');assert(send);
 const engineEntry=`const q=globalThis.__filmPostQA,st=()=>q.agent,useBoard={getState:()=>q.board},useAgent={getState:()=>q.agent,setState:p=>Object.assign(q.agent,p)},mediaRecoveryTurns=new Set();let activeTurn=null;const checkAgentTurn=s=>s.throwIfAborted(),executeAgentConversationWorkflow=(a,t,scope)=>q.engineFake?Promise.resolve('run'):q.conversation.executeAgentConversationWorkflow(a,t,scope),verifyAgentConversationFilmPostReceipt=(...a)=>q.conversation.verifyAgentConversationFilmPostReceipt(...a);const toast=()=>{},isAbortError=e=>e?.name==='AbortError',errMsg=e=>e?.message??String(e),pushError=()=>{},resolveModelCard=()=>({}),maybeCompressHistory=async()=>{q.modelCalls++;};async function agentLoop(asstId,signal){const act=q.action,userInput=q.agent.messages[q.agent.messages.length-2].text;const workflowDecisionScope=q.conversation.captureAgentConversationDecisionScope(q.conversation.agentConversationContext(),{messageId:asstId,goal:userInput,signal});${workflow}}\n${send.getText(ast)}`;
 engine=await bundle('actual-engine-workflow-send',{stdin:{contents:engineEntry,loader:'ts',resolveDir:resolve(process.cwd(),'src/core')}});
 const prepareSend=()=>{q.conversation=conversation;q.action=post;q.agent.running=false;q.agent.mode='reply';q.agent.draft=authorityText;q.agent.attachments=[];q.agent.messages=[];q.agent.pushUser=(text,images)=>q.agent.messages.push({id:'user',role:'user',text,images});q.agent.beginAssistant=()=>{q.agent.messages.push({id:'assistant',role:'assistant',text:''});return 'assistant';};};
 await check('真实Engine成功/未知/失败/伪回执直接显示原结果，finally零额外总结模型',async()=>{
   for(const mode of ['delivered','unknown','failed','forged']){reset();prepareSend();if(mode==='unknown')q.returnPlan={...receipt(),status:'unknown',stage:'rendering',deliveryId:undefined,outputFile:undefined,renderedFile:undefined};if(mode==='failed')q.postError='原预算拒绝';if(mode==='forged')q.engineFake=true;
     await engine.sendAgentMessage();const text=q.agent.messages.at(-1).text;assert.equal(q.modelCalls,0);assert.equal(q.agent.running,false);
     if(mode==='delivered')assert.match(text,/已交付/);else assert.doesNotMatch(text,/成片已交付|已完成.*后期/);
     if(mode==='forged')assert.match(text,/出错|回执/);
   }
 });
}catch(e){checks.push({name:'直接脚本执行',passed:false,error:e.stack??String(e)});}
finally{
 const result={schemaVersion:1,status:checks.every(c=>c.passed)?'PASS_CONVERSATION_FILM_POST_PORTS':'FAIL_CONVERSATION_FILM_POST_PORTS',checks,sourceHashes:Object.fromEntries(Object.entries(sources).map(([k,v])=>[k,hash(v)])),modelCallsDuringChecks:q.modelCalls??0,AppConnections:0,realBackendCalls:0,businessWrites:0,scope:'真实conversation/协议/Engine分支；Runtime/持久回执读为局部端口fixture，不冒充真实后期导出或App验收'};
 await writeFile(join(out,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({status:result.status,passed:checks.filter(c=>c.passed).length,failed:checks.filter(c=>!c.passed).length}));delete globalThis.__filmPostQA;process.exitCode=result.status.startsWith('PASS')?0:1;
}
