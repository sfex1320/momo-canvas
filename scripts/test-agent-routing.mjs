// 真实助手引擎 + 隔离的服务/存储替身，验证路由与请求正文，不调用任何收费模型。
import {createRequire} from 'node:module';
import {mkdtemp,writeFile,unlink,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
const dependencyRoot=process.env.MOMO_TEST_DEPENDENCY_ROOT?resolve(process.env.MOMO_TEST_DEPENDENCY_ROOT):process.cwd();
const sourceRoot=process.env.MOMO_TEST_SOURCE_ROOT?resolve(process.env.MOMO_TEST_SOURCE_ROOT):process.cwd();
const require=createRequire(resolve(dependencyRoot,'package.json'));
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const q={requests:[],chats:0,answer:'确认生成',nodes:[],errors:[],card:{id:'test',model:'test-image',name:'测试模型',protocol:'openai'}};
const state={autonomousPrefs:{},mode:'edit',draft:'只把衣服改成红色，其余不变。',attachments:['selected-image'],messages:[{role:'assistant',text:'旧方案',results:[{kind:'image',src:'old-image',prompt:'旧整图长词'.repeat(1000)}]}],running:false,referenceMode:'auto',summary:'',summaryUpto:0,epoch:0,webSearch:false,
 setDraft(v){this.draft=v},pushUser(text,images){this.messages.push({id:"user-"+this.messages.length,role:'user',text,images,referenceMode:this.referenceMode})},beginAssistant(){const id='reply-'+this.messages.length;this.messages.push({id,role:'assistant',steps:[]});return id},updateMsg(id,patch){Object.assign(this.messages.find(m=>m.id===id),patch)},addStep(id,type,text){const message=this.messages.find(row=>row.id===id),sid='step-'+message.steps.length;message.steps.push({id:sid,type,text,status:'running'});return sid},setStep(id,sid,patch){const step=this.messages.find(row=>row.id===id)?.steps?.find(row=>row.id===sid);if(step)Object.assign(step,patch)},appendResults(id,results){this.updateMsg(id,{results})},async askQuestion(id,text){q.question=text;q.onAsk?.();return q.answer},setSummary(){}};
q.agent={getState:()=>state,setState:patch=>Object.assign(state,patch)};
state.conversationId='assistant-qa';
q.board={getState:()=>({activeId:'board',boards:{},nodes:q.selectedNodes??[],addNode(type,pos,data){q.nodes.push({type,data});return String(q.nodes.length)},onConnect(){},updateData(){}})};
globalThis.__qa=q;globalThis.window={...(()=>{const events=new EventTarget();return{addEventListener:events.addEventListener.bind(events),removeEventListener:events.removeEventListener.bind(events),dispatchEvent:events.dispatchEvent.bind(events)}})(),innerWidth:1200,innerHeight:900};globalThis.document??={querySelector:()=>null};
const mocks={
 './agentRuntime/store':'export const getAgentRun=()=>({});',
 './agentRuntime/runtime':'export const verifyAgentTaskInputBinding=async()=>{throw Error("隔离宿主未开放任务输入绑定")};',
 './agentRuntime/preferences':'export const AGENT_ASSISTANT_LOCAL_SCOPE_ERROR="隔离宿主未开放本地执行";',
 './agentRuntime/localExecutionScope':'export const agentLocalExecutionEntry=()=>{throw Error("隔离宿主未开放本地执行")};export const assertAgentLocalExecutionEntryAction=policy=>{if(policy!==undefined)throw Error("隔离宿主未开放本地执行")};',
 './agentRuntime/conversationRecoveryTools':'export const verifyAgentConversationMediaRecoveryReceipt=async()=>{throw Error("该宿主未开放恢复回执")};',
 './agentRuntime/conversationMediaTools':'export const verifyAgentConversationStaticTextReceipt=async()=>{throw Error("该宿主未开放静态回执")};export const verifyAgentConversationManualMediaReceipt=async()=>{throw Error("该宿主未开放人工回执")};export const verifyAgentConversationCurrentOutputReceipt=async()=>{throw Error("该宿主未开放当前回执")};',
 './agentRuntime/conversation':'export const verifyAgentConversationDesignReceipt=()=>undefined;export const captureAgentConversationDecisionScope=(context,turn)=>{const scope={context,turn};(globalThis.__qa.decisionScopes??=[]).push(scope);return scope;};export const verifyAgentConversationFilmPostReceipt=()=>{throw Error("该宿主未开放后期回执")};export const prepareAgentConversationContext=(signal,expected)=>{const q=globalThis.__qa;(q.contextRequests??=[]).push({signal,expected});return q.prepareContext?q.prepareContext(signal,expected):q.contextPromise??Promise.resolve(q.workflowContext??[]);};export const agentConversationContext=()=>globalThis.__qa.workflowContext??[];export const answerPendingAgentConversation=async()=>{(globalThis.__qa.pendingAnswerCalls??=[]).push(true);return globalThis.__qa.pendingAnswer===true;};export const executeAgentConversationWorkflow=async(...a)=>{(globalThis.__qa.workflowCalls??=[]).push(a);return "original-runtime-run";};',
 './stores/agentStore':'export const useAgent=globalThis.__qa.agent;',
 './stores/boardStore':'export const useBoard=globalThis.__qa.board;',
 './stores/settingsStore':'export const useSettings={getState:()=>({settings:{search:{}}})};export const resolveModelCard=()=>globalThis.__qa.card;',
 './stores/assetStore':'export const useAssets={getState:()=>({collect:async()=>{}})};',
 './stores/uiStore':'export const useUi={getState:()=>({addGallery(){}})};export const pushError=(...a)=>globalThis.__qa.errors.push(a);export const toast=pushError;',
 './services/llm':`export async function chatStream(card,msgs,opts){const q=globalThis.__qa;q.chats++;(q.contexts??=[]).push({card,msgs,opts});if(q.failBuiltin&&opts?.builtinSearch){q.failBuiltin=false;throw Error('400 unsupported search tools');}if(q.partial){opts?.onText?.(q.partial,q.partial);q.preview=q.agent.getState().messages.at(-1).text;}return {text:q.chatReplies?.shift()??'普通对话回复'};}`,
 './services/webSearch':'export const searchContext=()=>"";export const webSearchForModel=async()=>({hits:[]});',
 './stores/designStore':'export const brandPrompt=(id,p)=>"品牌额外词："+p;',
 './imageInfo':'export const imageDims=async()=>({w:1536,h:2048});',
 './imageGeneration':'export const generateImage=async(c,r)=>{globalThis.__qa.requests.push(r);return ["edited-result"]};',
 './services/videoGen':'export const generateVideo=async()=>{throw Error("不应调用视频")};',
 './runner':'export const runFlow=()=>{};',
 './services/assetFiles':'export const assetUrl=x=>x;',
 './utils':'export const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));export const errMsg=e=>String(e.message??e);export const isTauri=false;export const parseJsonLoose=t=>{try{return JSON.parse(t)}catch{return null}};export const uid=()=>"test-id";',
 './runControl':"export const abortNode=()=>false;export const taskSignal=()=>undefined;export const updateTask=()=>{};export const markRunViewed=()=>{};export const isRunTaskError=()=>false;export const configureRunTaskNotifications=()=>{};export const trackRunCommand=async(kind,details,command)=>command();export const beginTask=()=>new AbortController().signal;export const endTask=()=>{};export const isAbortError=e=>String(e).includes(\"取消\");",
 './modelMeta':'export const chatCaps=()=>({vision:true,builtinSearch:globalThis.__qa.builtinSearch===true});export const familyPresets=()=>[];export const gptSize=()=>({w:768,h:1024});export const imageFamily=()=>"gpt";export const nearestAspect=x=>String(x);export const parseRatio=s=>{const a=s?.split(":").map(Number);return a?.length===2?a[0]/a[1]:null};export const scalePresetToTier=x=>x;',
 './capability':'export const executeCapability=(...args)=>{const q=globalThis.__qa;(q.toolCalls??=[]).push(args);return q.toolResults?.shift()??q.toolResult};export const agentToolHint=(ids,detailIds)=>{(globalThis.__qa.toolHintCalls??=[]).push(ids);(globalThis.__qa.toolDetailCalls??=[]).push(detailIds??[]);return "\\n【真实工具提示QA】"+(ids??["canvas.media_context"]).join(",")+"\\n【已调用参数】"+(detailIds??[]).join(",")};export const getCapability=()=>null;',
 './studio/assistantPromptReview':'export const assistantPromptDecisionContext=async()=>globalThis.__qa.promptContext??[];export const reviewAssistantPromptProposal=async(data,ctx)=>{const q=globalThis.__qa;(q.promptReviews??=[]).push({data,boardId:ctx.boardId,conversationId:ctx.conversationId,expectedPrompt:ctx.expectedPrompt});await ctx.ask("原稿与新稿差异",["采用修改","保留原稿"]);return {status:"applied",text:"本片段提示词已采用并保存，后续生成沿原任务执行。"}};',
 './capability/builtin':'export const captureDirectorCapabilityScope=()=>globalThis.__qa.directorScope;',
 './capability/budget':'export const budgetGate=()=>({});',
 './pricing':'export const estimateCost=()=>0;',
 './stores/usageStore':'export const useUsage={getState:()=>({record(){}})};',
};
const dir=await mkdtemp(join(tmpdir(),'momo-agent-route-'));
try{
 const result=await build({logLimit:0,loader:{'.md':'text'},entryPoints:[resolve(sourceRoot,'src/core/agentEngine.ts')],bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'隔离服务',setup(b){b.onResolve({filter:/.*/},a=>{if(!a.importer.endsWith('agentEngine.ts'))return;if(Object.hasOwn(mocks,a.path))return {path:a.path,namespace:'mock'};if(['./agentTurn','./agentProtocol'].includes(a.path))return {path:resolve(dependencyRoot,'src/core',a.path.slice(2)+'.ts')};});b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
 const file=join(dir,'engine.cjs');await writeFile(file,result.outputFiles[0].contents);const engine=require(file);
 await engine.sendAgentMessage();
 assert.equal(q.chats,0,'编辑不可调用对话模型扩写');assert.equal(q.requests.length,1,JSON.stringify(q.errors));
 assert.equal(q.requests[0].prompt,'只把衣服改成红色，其余不变。');assert.equal(q.requests[0].operation,'edit');assert.deepEqual(q.requests[0].refImages,['selected-image']);
 assert.equal(q.requests[0].size,'1536x2048','未要求改尺寸的编辑必须保留首图尺寸，不能自动降到1K');
 assert.match(q.question,/原尺寸/);
 assert.ok(!q.question.includes('旧整图长词'));assert.equal(q.nodes.find(n=>n.type==='imageGen').data.imageOperation,'edit');
 assert.equal(q.nodes.filter(n=>n.type==='image').length,0,'编辑不能复制参考图到画布');
 assert.deepEqual(q.nodes.find(n=>n.type==='imageGen').data.referenceImages,['selected-image'],'重试所需的参考图快照应保存在生成节点');
 console.log('通过：参考图 + 修改原文直达编辑，跳过 LLM 扩写、品牌词与旧长提示词；节点保留编辑类型。');
 state.draft='只修改背景';state.attachments=['second-source'];q.answer='再想想';await engine.sendAgentMessage();assert.equal(q.requests.length,1);assert.equal(state.running,false);
 console.log('通过：取消编辑确认不调用模型，任务正常结束。');
 state.draft='改成蓝色';state.attachments=[];state.messages=[];q.answer='确认编辑';await engine.sendAgentMessage();assert.equal(q.requests.length,1);assert.match(state.messages.at(-1).text,/编辑这张图.*附上要修改的图片/);
 console.log('通过：缺少原图时阻止编辑，不降级成文生图。');
 state.mode='chat';state.draft='解释一下配色';state.messages=[];state.attachments=[];await engine.sendSideChat();assert.equal(q.requests.length,1);assert.equal(q.chats,1);
 console.log('通过：对话只走文字通道，不执行生图。');
 state.mode='agent';state.draft='画一只猫，方图1K';state.messages=[];state.attachments=[];q.answer='确认生成';q.chatReplies=[JSON.stringify({action:'image',prompt:'新图完整方案',aspect:'1:1',resolution:'1K',count:1,useRefs:false}),JSON.stringify({action:'reply',text:'已交付'})];
 await engine.sendAgentMessage();assert.equal(q.requests.length,2,JSON.stringify(q.errors));assert.equal(q.requests[1].operation,'generate');assert.equal(q.requests[1].prompt,'品牌额外词：新图完整方案');assert.equal(q.requests[1].refImages,undefined);
 console.log('通过：生图仍走规划方案，且不会自动携带历史图片。');
 // 不带附件的上一轮编辑只给引导，用户明确附图后才执行编辑。
 state.draft='把刚才的猫改成白色，背景保持不变';state.attachments=[];q.answer='确认编辑';
 q.chatReplies=[JSON.stringify({action:'edit',prompt:'错误的整图重写词',useRefs:true})];
 const beforeEditNodes=q.nodes.length;
 await engine.sendAgentMessage();assert.equal(q.requests.length,2,JSON.stringify(q.errors));
 assert.equal(q.nodes.length,beforeEditNodes);assert.match(state.messages.at(-1).text,/编辑这张图.*附上要修改的图片/);
 state.draft='把这只猫改成白色，背景保持不变';state.attachments=['current-cat'];
 q.chatReplies=[JSON.stringify({action:'edit',prompt:'错误的整图重写词',useRefs:true})];
 await engine.sendAgentMessage();assert.equal(q.requests.length,3,JSON.stringify(q.errors));
 assert.equal(q.requests[2].operation,'edit');assert.equal(q.requests[2].prompt,'把这只猫改成白色，背景保持不变');
 assert.deepEqual(q.requests[2].refImages,['current-cat']);assert.equal(q.nodes.length,beforeEditNodes+1);
 assert.equal(q.nodes.at(-1).type,'imageGen');assert.deepEqual(q.nodes.at(-1).data.referenceImages,['current-cat']);
 state.draft='这个配色为什么显得柔和？只解释';state.attachments=[];
 const beforeDiscussion=q.chats;
 q.chatReplies=[JSON.stringify({action:'reply',text:'因为明度接近'}),JSON.stringify({action:'reply',text:'因为明度接近'})];
 await engine.sendAgentMessage();assert.equal(q.requests.length,3);assert.equal(state.messages.at(-1).text,'因为明度接近');
 assert.equal(state.mode,'agent');
 assert.equal(q.chats-beforeDiscussion,1,'明确的 reply 不应因历史出过图就再请求一次模型');
 console.log('通过：同一对话连续生成→无附图编辑引导→本轮附图原文编辑→普通讨论，编辑仅新增一个结果节点。');
 // 摘要尚未覆盖的消息不能因固定窗口而消失，换模型也要带上早期决定。
 state.messages=Array.from({length:20},(_,i)=>({id:'history-'+i,role:i%2?'assistant':'user',text:i===0?'项目主角叫阿青，禁止改名':'讨论-'+i}));
 state.summary='';state.summaryUpto=0;state.draft='主角叫什么？';q.chatReplies=[JSON.stringify({action:'reply',text:'阿青'})];
 await engine.sendAgentMessage();
 assert.ok(q.contexts.findLast(c=>c.opts?.system?.includes('创作 Agent')).msgs.some(m=>m.text.includes('主角叫阿青')),'未压缩的早期决定必须保留');
 console.log('通过：长对话不丢弃摘要尚未覆盖的消息。');
 state.messages=[{id:'pic',role:'assistant',text:'完成',results:[{kind:'image',src:'latest-picture',prompt:'蓝色猫'}]}];
 state.draft='刚才的图是什么颜色？';state.summary='';state.summaryUpto=0;
 await engine.sendSideChat();
 assert.ok(q.contexts.at(-1).msgs.some(m=>m.images?.includes('latest-picture')),'普通聊天必须看得到上一轮成图');
 assert.ok(q.contexts.at(-1).msgs.some(m=>m.text.includes('蓝色猫')),'切换模型后仍能读到图片交付信息');
 console.log('通过：普通聊天与创作模式共享图片交付上下文。');
 state.messages=[];state.draft='解释一下构图';q.partial='{"action":"reply","text":"前景清晰，背景';q.chatReplies=[JSON.stringify({action:'reply',text:'前景清晰，背景柔和。'})];
 await engine.sendAgentMessage();assert.equal(q.preview,'前景清晰，背景','JSON 回复未完成时也应逐步显示正文');
 assert.equal(state.messages.at(-1).text,'前景清晰，背景柔和。');q.partial=undefined;
 console.log('通过：连续创作入口流式显示普通回复，不露出内部 JSON。');
 state.messages=[];state.draft='用选中产品图做三个广告方案';state.attachments=[];
 q.toolResult={kind:'done',text:'计划等待审阅',data:{taskId:'task'}};
 q.chatReplies=[JSON.stringify({action:'tool',tool:'canvas.propose_branches',args:{goal:state.draft}}),JSON.stringify({action:'image',prompt:'不得越过计划执行',count:1,aspect:'1:1',resolution:'1K'})];
 const beforePlanRequests=q.requests.length;await engine.sendAgentMessage();
 assert.equal(q.requests.length,beforePlanRequests,'计划预览后必须结束本轮，不执行下一条生成动作');
 assert.equal(state.messages.at(-1).text,'计划等待审阅');assert.equal(q.toolCalls.at(-1)[2].boardId,'board');
 console.log('通过：助手计划能力绑定原画布，预览后结束本轮，不越过人工应用边界。');
 for(const tool of ['canvas.review_execution','canvas.propose_video']){
   state.messages=[];state.draft='继续任务';q.chatReplies=[JSON.stringify({action:'tool',tool,args:{taskId:'task'}}),JSON.stringify({action:'image',prompt:'不得越过确认',count:1})];
   const count=q.requests.length;await engine.sendAgentMessage();assert.equal(q.requests.length,count);assert.equal(state.messages.at(-1).text,'计划等待审阅');
 }
 console.log('通过：剩余执行与选版视频提案结束本轮，不能绕过任务卡另行生成。');
 state.messages=[];state.draft='完整写剧本和分镜，禁止音效但保留对白';q.chatReplies=[JSON.stringify({action:'workflow',operation:'create',goal:'安排编剧和分镜任务'}),JSON.stringify({action:'image',prompt:'不应再次执行',aspect:'1:1',resolution:'1K'})];
 const beforeWorkflowImages=q.requests.length,beforeWorkflowChats=q.chats;await engine.sendAgentMessage();
 assert.equal(q.workflowCalls.length,1);assert.equal(q.workflowCalls[0][1].goal,'完整写剧本和分镜，禁止音效但保留对白');assert.equal(q.workflowCalls[0][2],q.decisionScopes.at(-1));assert.equal(q.workflowCalls[0][2].turn.signal,q.workflowCalls[0][1].signal);assert.equal(q.chats-beforeWorkflowChats,1);assert.equal(q.requests.length,beforeWorkflowImages);assert.equal(state.messages.at(-1).agentRunId,'original-runtime-run');
 console.log('通过：同一发送入口委托原持久Runtime一次，保留原始约束，不再执行直连生成。');
 state.messages=[];state.draft='第二片段改成雨夜，只采用提示词，不生成';q.answer='采用修改';q.promptReviews=[];
 q.toolResult={kind:'done',text:'待审提示词提案',data:{kind:'director-prompt-proposal',proposalId:'prompt-proposal',projectId:'project',segmentId:'segment'}};
 q.chatReplies=[JSON.stringify({action:'tool',tool:'director.propose_prompt',args:{segment_index:2,prompt:'完整雨夜片段提示词'}}),JSON.stringify({action:'reply',text:'不应再次调用模型汇报'})];
 const beforePromptChats=q.chats,beforePromptImages=q.requests.length;await engine.sendAgentMessage();
 assert.equal(q.promptReviews.length,1,'导演提示词必须在原对话预览并采用');assert.equal(q.chats-beforePromptChats,1,'采用后不能再调用模型汇报');assert.equal(q.requests.length,beforePromptImages);
 assert.equal(q.promptReviews[0].boardId,'board');assert.equal(q.promptReviews[0].expectedPrompt,'完整雨夜片段提示词');assert.equal(state.messages.at(-1).text,'本片段提示词已采用并保存，后续生成沿原任务执行。');
 console.log('通过：导演提示词在原对话预览/一次确认/直接回执，不要求跳工位或追加模型总结。');
 state.messages=[];state.draft='继续上次待确认的提示词修改';q.answer='采用修改';q.promptReviews=[];q.promptContext=[{proposalId:'original-pending-proposal',projectId:'project',segmentId:'segment',position:'before'}];
 q.toolResult={kind:'done',text:'恢复原提案',data:{kind:'director-prompt-proposal',operation:'resume',proposalId:'original-pending-proposal',projectId:'project',segmentId:'segment',prompt:'原持久提案完整正文'}};
 q.chatReplies=[JSON.stringify({action:'tool',tool:'director.review_prompt',args:{proposal_id:'original-pending-proposal'}}),JSON.stringify({action:'reply',text:'不应追加模型总结'})];const beforeResumeChats=q.chats,beforeResumeImages=q.requests.length;
 await engine.sendAgentMessage();assert.equal(q.promptReviews.length,1,'冷恢复必须复用原提案确认链');assert.equal(q.promptReviews[0].expectedPrompt,'原持久提案完整正文');assert.equal(q.promptReviews[0].data.proposalId,'original-pending-proposal');assert.equal(q.chats-beforeResumeChats,1,'恢复确认后不追加模型调用');assert.equal(q.requests.length,beforeResumeImages);assert.ok(q.contexts.findLast(c=>c.opts.system.includes('original-pending-proposal')),'真实待审ID必须进入原模型上下文');q.promptContext=[];
 console.log('通过：原待审ID进入同对话上下文，恢复仅重新确认原提案，不重propose或生成。');

 const adoption={kind:'done',text:'原任务已采用已有图片，未生成新媒体。',data:{kind:'agent-output-adoption',status:'committed',runId:'original-run',taskId:'shot',boardId:'board',modelsAdded:0}};
 for(const choice of ['确认执行','再想想']){
   state.messages=[];state.draft='把原镜头换成图库这张图片';q.answer=choice;
   q.toolResults=[{kind:'confirm',prompt:'将替换原镜头并保留旧版，是否采用？'},adoption];
   q.chatReplies=[JSON.stringify({action:'tool',tool:'canvas.apply_output_replacement',args:{handle:'private-preview'}}),JSON.stringify({action:'image',prompt:'不应在采用后生成'})];
   const before={images:q.requests.length,chats:q.chats,tools:q.toolCalls.length};
   await engine.sendAgentMessage();assert.equal(q.requests.length,before.images);assert.equal(q.chats-before.chats,1,'采用和取消都不再请求一次模型');
   const calls=q.toolCalls.slice(before.tools);assert.equal(calls.length,choice==='确认执行'?2:1);
   if(choice==='确认执行'){assert.equal(calls[1][3].confirmed,true);assert.equal(state.messages.at(-1).agentRunId,'original-run');assert.equal(state.messages.at(-1).text,adoption.text);}
   else {assert.equal(state.messages.at(-1).agentRunId,undefined);assert.match(state.messages.at(-1).text,/保留原结果/);}
   q.toolResults=[];
 }
 console.log('通过：中间素材采用由对话确认一次，原run关联；取消零写入，不追加模型或媒体生成。');
 for(const result of [{...adoption,data:{...adoption.data,boardId:'other'}},{kind:'error',error:'原版本已变化，请重新预览'},{kind:'blocked',reason:'原事务尚待恢复'}]){
   state.messages=[];state.draft='采用已有图片';q.toolResult=result;
   q.chatReplies=[JSON.stringify({action:'tool',tool:'canvas.apply_output_replacement',args:{handle:'private-preview'}}),JSON.stringify({action:'image',prompt:'不得失败后绕过事务生成'})];
   const before={images:q.requests.length,chats:q.chats};await engine.sendAgentMessage();
   assert.equal(q.chats-before.chats,1);assert.equal(q.requests.length,before.images);assert.equal(state.messages.at(-1).agentRunId,undefined);
 }
 console.log('通过：采用回执不符、冲突与未完事务直接保留待核对，不让后续模型重试或生成。');
 for(const choice of ['确认执行','再想想']){
   state.messages=[];state.draft='把原任务输入换成另一张已有参考图';q.answer=choice;
   q.toolResults=[{kind:'confirm',prompt:'替换原参考输入，保留已有结果，是否采用？'},{kind:'done',text:'已重绑原图片输入，本次未生成。',data:{kind:'agent-input-adoption',status:'committed',runId:'original-input-run',boardId:'board',modelsAdded:0}}];
   q.chatReplies=[JSON.stringify({action:'tool',tool:'canvas.apply_input_replacement',args:{handle:'input-preview'}}),JSON.stringify({action:'image',prompt:'换输入后不应自动生成'})];
   const before={images:q.requests.length,chats:q.chats,tools:q.toolCalls.length};await engine.sendAgentMessage();
   assert.equal(q.requests.length,before.images);assert.equal(q.chats-before.chats,1);assert.equal(q.toolCalls.length-before.tools,choice==='确认执行'?2:1);
   if(choice==='确认执行')assert.equal(state.messages.at(-1).agentRunId,'original-input-run');else assert.match(state.messages.at(-1).text,/保留原输入/);
   q.toolResults=[];
 }
 console.log('通过：换原图片输入也只在同一对话确认一次，不追加模型或自动生成下游。');
 const addedFailures=[];
 const check=async(name,fn)=>{try{await fn();console.log('通过：'+name);}catch(e){addedFailures.push(e);console.error('失败：'+name+'：'+e.message);}};
 q.workflowContext=[{runId:'pending-direction',status:'waiting_approval',questions:[{questionId:'ending',text:'结局？'}],tasks:[]}];
 await check('待答问题不盲吞普通新目标，原发送仍交由本轮意图路由',async()=>{
   state.messages=[];state.draft='另开一个目标，写雨天故事';q.pendingAnswer=true;q.pendingAnswerCalls=[];
   q.chatReplies=[JSON.stringify({action:'workflow',operation:'create',goal:'雨天故事'})];
   const before=q.workflowCalls.length;await engine.sendAgentMessage();assert.equal(q.pendingAnswerCalls.length,0);assert.equal(q.workflowCalls.length,before+1);assert.equal(q.workflowCalls.at(-1)[0].operation,'create');
 });
 await check('模型answer只携原question ID，用户原文交给原Workflow',async()=>{
   state.messages=[];state.draft='保持开放结局，禁止添加音效';q.pendingAnswer=false;q.chatReplies=[JSON.stringify({action:'workflow',operation:'answer',runId:'pending-direction',questionId:'ending',answer:'模型不得改写'})];
   const before=q.workflowCalls.length;await engine.sendAgentMessage();assert.equal(q.workflowCalls.length,before+1);assert.equal(q.workflowCalls.at(-1)[0].questionId,'ending');assert.equal(q.workflowCalls.at(-1)[1].goal,'保持开放结局，禁止添加音效');
 });
 await check('内置联网fallback保留全部原任务/问题ID及工具提示，只关闭联网',async()=>{
   state.messages=[];state.draft='继续原任务';state.webSearch=true;q.pendingAnswer=false;q.builtinSearch=true;q.failBuiltin=true;
   q.chatReplies=[JSON.stringify({action:'workflow',operation:'continue',runId:'pending-direction'})];
   const before=q.contexts.length;await engine.sendAgentMessage();const calls=q.contexts.slice(before).filter(c=>c.opts?.system?.includes('创作 Agent'));
   assert.equal(calls.length,2);assert.equal(calls[0].opts.builtinSearch,true);assert.equal(calls[1].opts.builtinSearch,false);assert.equal(calls[1].opts.system,calls[0].opts.system.split('\n\n【联网——已启用】')[0]);assert.ok(!calls[1].opts.system.includes('【联网——已启用】'));
   assert.match(calls[1].opts.system,/pending-direction/);assert.match(calls[1].opts.system,/questionId/);assert.match(calls[1].opts.system,/canvas.media_context/);
   state.webSearch=false;q.builtinSearch=false;
 });

 await check('冷任务上下文未准备前零模型，完成后首次请求含原ID且只续接一次',async()=>{
   Object.assign(state,{mode:'agent',messages:[],draft:'继续原任务',running:false,resolver:null,attachments:[],conversationId:'assistant-qa',webSearch:false});q.chats=0;q.contexts=[];q.workflowContext=[];let release;q.contextPromise=new Promise(r=>release=r);q.chatReplies=[JSON.stringify({action:'workflow',operation:'continue',runId:'cold-original'})];const count=q.workflowCalls.length,pending=engine.sendAgentMessage();try{await new Promise(r=>setImmediate(r));assert.equal(q.chats,0,'任务库未加载前必须零模型请求');q.workflowContext=[{runId:'cold-original',status:'paused',questions:[{questionId:'ending',text:'结局？'}],tasks:[]}];release(q.workflowContext);await pending;assert.equal(q.chats,1);assert.match(q.contexts[0].opts.system,/cold-original/);assert.match(q.contexts[0].opts.system,/ending/);assert.equal(q.workflowCalls.length,count+1);assert.equal(q.workflowCalls.at(-1)[0].operation,'continue');assert.equal(q.workflowCalls.at(-1)[0].runId,'cold-original');}finally{release(q.workflowContext);await pending;delete q.contextPromise;}
 });
 await check('准备失败即使长历史也不请求路由或摘要',async()=>{
   Object.assign(state,{mode:'agent',messages:Array.from({length:20},(_,i)=>({id:'old-'+i,role:i%2?'assistant':'user',text:'已有记录'})),draft:'继续原任务',running:false,resolver:null,attachments:[],summaryUpto:0,epoch:421});q.chats=0;q.contextPromise=Promise.reject(Error('原任务读取失败'));q.contextPromise.catch(()=>{});const count=q.workflowCalls.length;try{await engine.sendAgentMessage();await new Promise(r=>setImmediate(r));assert.equal(q.chats,0,'失败不能通过finally偷偷请求摘要');assert.equal(q.workflowCalls.length,count);assert.match(state.messages.at(-1).text,/原任务读取失败/);}finally{delete q.contextPromise;}
 });
 await check('暖态新目标仍只沿原路由委托一次',async()=>{
   Object.assign(state,{mode:'agent',messages:[],draft:'另写一个新故事',running:false,resolver:null,attachments:[],summaryUpto:0,epoch:422});q.chats=0;q.chatReplies=[JSON.stringify({action:'workflow',operation:'create',goal:'新故事'})];const count=q.workflowCalls.length;await engine.sendAgentMessage();assert.equal(q.chats,1);assert.equal(q.workflowCalls.length,count+1);assert.equal(q.workflowCalls.at(-1)[0].operation,'create');
 });
 await check('首轮只读工具后第二轮准备选区漂移失败，不追加摘要模型请求',async()=>{
   Object.assign(state,{mode:'agent',messages:Array.from({length:20},(_,i)=>({id:'tail-'+i,role:i%2?'assistant':'user',text:'已有长历史'})),draft:'核对已有素材',running:false,resolver:null,attachments:[],summary:'',summaryUpto:0,epoch:423});
   q.chats=0;q.selectedNodes=[{id:'source-a',selected:true},{id:'source-b',selected:false}];q.chatReplies=[JSON.stringify({action:'tool',tool:'canvas.media_context',args:{}})];q.toolResults=[{kind:'done',text:'已读取现有素材上下文',data:{runs:[]}}];let prepares=0,release;
   // 原上下文函数的等待/选区守卫已由runtime脚本直接验证；此处仅控制该端口第二次拒绝，实际运行引擎两轮及finally摘要。
   q.prepareContext=()=>++prepares===1?Promise.resolve([]):new Promise((_,reject)=>release=()=>reject(Error('读取原任务期间选中节点已变化，请重新发送')));
   const before={tools:q.toolCalls.length,images:q.requests.length,contexts:q.contexts.length,prepares:q.contextRequests.length},pending=engine.sendAgentMessage();
   try{
     await new Promise(resolve=>setImmediate(resolve));assert.equal(prepares,2,'必须真实到达第二轮prepare');assert.equal(q.chats,1);assert.equal(q.toolCalls.length-before.tools,1);q.selectedNodes[0].selected=false;q.selectedNodes[1].selected=true;release();await pending;await new Promise(resolve=>setImmediate(resolve));
     const chats=q.contexts.slice(before.contexts);assert.equal(q.chats,1,'第二轮prepare失败后不得在finally额外请求摘要');assert.equal(chats.length,1);assert.equal(chats.filter(c=>c.opts?.conversationId?.endsWith(':summary')).length,0);assert.equal(q.contextRequests.length-before.prepares,2);assert.equal(q.toolCalls.length-before.tools,1);assert.equal(q.toolCalls.at(-1)[0],'canvas.media_context');assert.deepEqual(q.toolCalls.at(-1)[2].selectedNodeIds,['source-a']);assert.equal(q.requests.length,before.images);assert.match(state.messages.at(-1).text,/选中节点已变化/);assert.equal(state.running,false);
   }finally{release?.();await pending;delete q.prepareContext;delete q.selectedNodes;q.toolResults=[];}
 });
 for(const drift of [false,true])await check(`当前画布自主目标冻结及确认后节点漂移/${drift?'拒绝':'沿用'}`,async()=>{
  Object.assign(state,{mode:'agent',messages:[],draft:'补齐当前画布的缺片',running:false,resolver:null,attachments:[],summary:'',summaryUpto:0,epoch:drift?425:424});q.chats=0;q.answer='确认执行';q.workflowContext=[];q.directorScope={projectId:'auto-board-project',boardId:'board',nodeId:'original-director'};
  q.toolResults=[{kind:'confirm',prompt:'现有项目缺片确认'},{kind:'done',text:'原批次结果'}];q.chatReplies=[JSON.stringify({action:'tool',tool:'director.run_batch',args:{op:'missing'}}),JSON.stringify({action:'reply',text:drift?'项目变化，本轮未执行':'原任务处理结束'})];const before=q.toolCalls.length;
  if(drift)q.onAsk=()=>{q.directorScope={...q.directorScope,nodeId:'changed-director'};};
  try{await engine.sendAgentMessage();const calls=q.toolCalls.slice(before);assert.equal(calls[0][2].projectId,'auto-board-project','确认前必须绑定实际自主项目');assert.equal(calls.length,drift?1:2,'确认后映射漂移不能执行新目标');if(!drift){assert.equal(calls[1][2].projectId,'auto-board-project');assert.deepEqual(calls[1][2],calls[0][2]);}}finally{delete q.onAsk;delete q.directorScope;q.toolResults=[];}
 });
 await check('真实workflow字段selector保留且只委托原单对话返工，不直连生成',async()=>{
   Object.assign(state,{mode:'agent',messages:[],draft:'只修交接字段，保留禁止音效及其他正文',running:false,resolver:null,attachments:[],summary:'',summaryUpto:0,epoch:426});q.workflowContext=[{runId:'field-run',tasks:[{taskId:'script',fieldRepair:{candidates:[{sourceAttemptId:'real-source',editableFields:['content.发展']}]}}]}];const repair={sourceAttemptId:'real-source',editableFields:['content.发展']};q.chatReplies=[JSON.stringify({action:'workflow',operation:'rework',runId:'field-run',taskId:'script',repair}),JSON.stringify({action:'image',prompt:'不得继续直连生图'})];const before={calls:q.workflowCalls.length,images:q.requests.length,chats:q.chats};await engine.sendAgentMessage();assert.equal(q.workflowCalls.length,before.calls+1);assert.deepEqual(q.workflowCalls.at(-1)[0].repair,repair);assert.equal(q.workflowCalls.at(-1)[1].goal,'只修交接字段，保留禁止音效及其他正文');assert.equal(q.workflowCalls.at(-1)[2],q.decisionScopes.at(-1));assert.equal(q.requests.length,before.images);assert.equal(q.chats,before.chats+1);q.workflowContext=[];
 });
 await check('U2 Codex 生图/编辑不询问额度确认，付费生图/编辑仍确认',async()=>{
  const oldCard=q.card;
  try{for(const protocol of ['codex','openai'])for(const operation of ['edit','create']){
   Object.assign(state,{mode:operation==='edit'?'edit':'agent',messages:[],draft:operation==='edit'?'仅将主体改为蓝色':'画一只蓝色的猫，方图1K',attachments:operation==='edit'?['selected-image']:[],running:false,summary:'',summaryUpto:0,resolver:null});
   q.card={...oldCard,protocol};q.answer=operation==='edit'?'确认编辑':'确认生成';q.chatReplies=[JSON.stringify({action:'image',prompt:'一只蓝色的猫',aspect:'1:1',resolution:'1K',count:1,useRefs:false}),JSON.stringify({action:'reply',text:'已交付'})];let asks=0;q.onAsk=()=>asks++;const before=q.requests.length;
   await engine.sendAgentMessage();assert.equal(q.requests.length,before+1,JSON.stringify(q.errors));assert.equal(asks,protocol==='codex'?0:1,protocol+' '+operation+' 生成前确认次数');
  }}finally{q.card=oldCard;delete q.onAsk;}
 });
 await check('直达模板成功/失败/取消均终止本轮，不追加总结或改路重投',async()=>{
  const oldCard=q.card;
  try { for(const outcome of ['done','blocked','error','cancel']) {
   Object.assign(state,{mode:'agent',messages:[],draft:'用这张照片做9个卡通表情包，配字收到',attachments:['current-sticker-photo'],running:false,resolver:null,summary:'',summaryUpto:0});q.workflowContext=[];q.promptContext=[];
   const success={kind:'done',text:'已完成9个表情，配字在本机完成。',data:{kind:'preset-result',boardId:'board',nodeId:'sticker-group',results:[{kind:'image',src:'sticker-1'}],checks:{passed:true}}};
   q.toolResults=outcome==='cancel'?[{kind:'confirm',prompt:'本次制作费用'}]:[outcome==='done'?success:outcome==='blocked'?{kind:'blocked',reason:'本次制作超出当前额度'}:{kind:'error',error:'图片生成失败，请查看模型返回信息'}];
   q.answer=outcome==='cancel'?'再想想':'确认执行';q.chatReplies=[JSON.stringify({action:'tool',tool:'canvas.run_preset',args:{preset:'ai-sticker9',captionStyle:'cartoon',captions:['收到']}}),JSON.stringify({action:'image',prompt:'不应改路逐张生成'})];
   const before={chats:q.chats,tools:q.toolCalls.length,images:q.requests.length,workflows:q.workflowCalls.length};await engine.sendAgentMessage();
   assert.equal(q.chats,before.chats+1,outcome+'不能追加模型总结');assert.equal(q.toolCalls.length,before.tools+1);assert.equal(q.requests.length,before.images);assert.equal(q.workflowCalls.length,before.workflows);
   const call=q.toolCalls.at(-1),turn=call[2].assistantTurn;assert.equal(turn.conversationId,'assistant-qa');assert.equal(turn.messageId,state.messages.at(-1).id);assert.equal(turn.userMessageId,state.messages.findLast(m=>m.role==='user').id);assert.deepEqual(turn.images,['current-sticker-photo']);
   assert.deepEqual(q.toolHintCalls.at(-1),['canvas.run_preset','canvas.node_list'],'简单表情包只注入直达与基础查询工具');
   if(outcome==='done'){assert.deepEqual(state.messages.at(-1).results,success.data.results);assert.equal(state.messages.at(-1).text,success.text);} else assert.match(state.messages.at(-1).text,outcome==='cancel'?/取消/:outcome==='blocked'?/额度/:/失败/);
  }} finally {q.card=oldCard;q.toolResults=[];}
 });
 await check('直达参数未执行时沿原模型纠正一次，成功后只交付一套成果',async()=>{
  Object.assign(state,{mode:'agent',messages:[],draft:'做九宫格表情包，按对应拟声词配字',attachments:['pet'],running:false,resolver:null,summary:'',summaryUpto:0});q.workflowContext=[];q.promptContext=[];
  const args={preset:'ai-sticker9',expressions:['开心'],captions:['汪汪！']},success={kind:'done',text:'已完成九宫格表情包。',data:{kind:'preset-result',boardId:'board',results:[{kind:'image',src:'sticker'}],checks:{passed:true}}};
  q.toolResults=[{kind:'error',phase:'validate',error:'参数不合法：表情列表每项须为1–40字，最多9项'},success];
  q.chatReplies=[JSON.stringify({action:'tool',tool:'canvas.run_preset',args:{...args,expressions:['字'.repeat(41)]}}),JSON.stringify({action:'tool',tool:'canvas.run_preset',args}),JSON.stringify({action:'image',prompt:'不应再画'})];
  const before={chats:q.contexts.length,tools:q.toolCalls.length,images:q.requests.length,workflows:q.workflowCalls.length};await engine.sendAgentMessage();
  const calls=q.contexts.slice(before.chats);assert.equal(calls.length,2);assert.equal(calls[0].card,calls[1].card);assert.equal(calls[0].opts.signal,calls[1].opts.signal);assert.equal(calls[0].opts.conversationId,calls[1].opts.conversationId);
  assert.ok(calls[1].msgs.some(row=>row.text?.includes('表情列表每项须为1–40字')),'原校验错误须回注');assert.match(calls[1].opts.system,/【已调用参数】canvas\.run_preset/);
  assert.equal(q.toolCalls.length-before.tools,2);assert.equal(q.requests.length,before.images);assert.equal(q.workflowCalls.length,before.workflows);assert.equal(state.messages.at(-1).text,success.text);q.toolResults=[];
 });
 await check('直达校验仍失败只纠正一次，最终说明问题和改法，不显示内部错误标题',async()=>{
  Object.assign(state,{mode:'agent',messages:[],draft:'做表情包',attachments:['pet'],running:false,resolver:null,summary:'',summaryUpto:0});q.workflowContext=[];q.promptContext=[];
  q.toolResults=Array.from({length:3},()=>({kind:'error',phase:'validate',error:'参数不合法：配字列表须为文字，最多9项'}));
  q.chatReplies=Array.from({length:3},()=>JSON.stringify({action:'tool',tool:'canvas.run_preset',args:{preset:'ai-sticker9',captions:[null]}}));
  const before={chats:q.chats,tools:q.toolCalls.length,images:q.requests.length};await engine.sendAgentMessage();
  assert.equal(q.chats-before.chats,2);assert.equal(q.toolCalls.length-before.tools,2);assert.equal(q.requests.length,before.images);assert.match(state.messages.at(-1).text,/配字/);assert.ok(state.messages.at(-1).steps.every(row=>row.status!=='running'),'纠正失败后不能留下仍在运行的步骤');assert.match(state.messages.at(-1).text,/请/);assert.doesNotMatch(state.messages.at(-1).text,/参数不合法|canvas\.run_preset/);q.toolResults=[];
 });
 await check('直达纠正不能切到其他生成路径，格式错误和工具参数共用一次机会',async()=>{
  for(const next of [JSON.stringify({action:'image',prompt:'不应改路'}),JSON.stringify({action:'workflow',operation:'create'}),JSON.stringify({action:'tool',tool:'canvas.run_preset',args:{preset:'ai-sticker16'}}),'{"action":"tool"']){
   Object.assign(state,{mode:'agent',messages:[],draft:'做表情包',attachments:['pet'],running:false,resolver:null,summary:'',summaryUpto:0});q.workflowContext=[];q.promptContext=[];
   q.toolResults=[{kind:'error',phase:'validate',error:'参数不合法：表情列表每项须为1–40字，最多9项'}];q.chatReplies=[JSON.stringify({action:'tool',tool:'canvas.run_preset',args:{preset:'ai-sticker9'}}),next,JSON.stringify({action:'tool',tool:'canvas.run_preset',args:{preset:'ai-sticker9'}})];
   const before={chats:q.chats,tools:q.toolCalls.length,images:q.requests.length,workflows:q.workflowCalls.length};await engine.sendAgentMessage();
   assert.equal(q.chats-before.chats,2);assert.equal(q.toolCalls.length-before.tools,1);assert.equal(q.requests.length,before.images);assert.equal(q.workflowCalls.length,before.workflows);assert.match(state.messages.at(-1).text,/请/);assert.doesNotMatch(state.messages.at(-1).text,/参数不合法/);q.toolResults=[];
  }
 });
 await check('原功能漏填或写错时可补选，先发生格式纠正后不再追加参数纠正',async()=>{
  for(const original of [{},{preset:'made-up'}]){
   Object.assign(state,{mode:'agent',messages:[],draft:'做九宫格表情包',attachments:['pet'],running:false,resolver:null,summary:'',summaryUpto:0});q.workflowContext=[];q.promptContext=[];
   q.toolResults=[{kind:'error',phase:'validate',error:'参数不合法：请选择现有创意模板、本地放大或矢量'},{kind:'done',text:'九宫格完成',data:{kind:'preset-result',boardId:'board',results:[{kind:'image',src:'sticker'}],checks:{passed:true}}}];
   q.chatReplies=[JSON.stringify({action:'tool',tool:'canvas.run_preset',args:original}),JSON.stringify({action:'tool',tool:'canvas.run_preset',args:{preset:'ai-sticker9'}})];const before=q.chats;
   await engine.sendAgentMessage();assert.equal(q.chats-before,2);assert.equal(state.messages.at(-1).text,'九宫格完成');
  }
  Object.assign(state,{mode:'agent',messages:[],draft:'做表情包',attachments:['pet'],running:false,resolver:null,summary:'',summaryUpto:0});
  q.toolResults=[{kind:'error',phase:'validate',error:'参数不合法：配字列表须为文字，最多9项'}];q.chatReplies=['{"action":"tool"',JSON.stringify({action:'tool',tool:'canvas.run_preset',args:{preset:'ai-sticker9'}}),JSON.stringify({action:'tool',tool:'canvas.run_preset',args:{preset:'ai-sticker9'}})];
  const before={chats:q.chats,tools:q.toolCalls.length};await engine.sendAgentMessage();assert.equal(q.chats-before.chats,2);assert.equal(q.toolCalls.length-before.tools,1);assert.match(state.messages.at(-1).text,/配字/);assert.doesNotMatch(state.messages.at(-1).text,/参数不合法/);q.toolResults=[];
 });
 await check('SVG参数同轮只纠正一次，沿同一模型和工具成功后直接交付',async()=>{
  Object.assign(state,{mode:'agent',messages:[],draft:'画一个咖啡杯矢量图标',attachments:[],running:false,resolver:null,summary:'',summaryUpto:0});q.workflowContext=[];q.promptContext=[];
  const args={brief:'蓝色圆形咖啡杯',palette:'蓝色、白色'},success={kind:'done',text:'矢量已绘制并检查。',data:{kind:'svg-draw-result',boardId:'board',results:[{kind:'image',src:'coffee.svg'}],checks:{passed:true}}};
  q.toolResults=[{kind:'error',phase:'validate',error:'参数不合法：palette须为不超过160字的简短文字'},success];
  q.chatReplies=[JSON.stringify({action:'tool',tool:'canvas.draw_svg',args:{...args,palette:['蓝色']}}),JSON.stringify({action:'tool',tool:'canvas.draw_svg',args}),JSON.stringify({action:'image',prompt:'不能改路'})];
  const before={chats:q.contexts.length,tools:q.toolCalls.length,images:q.requests.length,workflows:q.workflowCalls.length};await engine.sendAgentMessage();
  const calls=q.contexts.slice(before.chats);assert.equal(calls.length,2);assert.equal(calls[0].card,calls[1].card);assert.equal(calls[0].opts.signal,calls[1].opts.signal);assert.equal(calls[0].opts.conversationId,calls[1].opts.conversationId);
  assert.deepEqual(q.toolCalls.slice(before.tools).map(row=>row[0]),['canvas.draw_svg','canvas.draw_svg']);assert.match(calls[1].opts.system,/【已调用参数】canvas\.draw_svg/);
  assert.ok(calls[1].msgs.some(row=>row.text?.includes('palette须为不超过160字')),'必须给模型具体校验原因');assert.equal(q.requests.length,before.images);assert.equal(q.workflowCalls.length,before.workflows);
  const message=state.messages.at(-1);assert.equal(message.text,success.text);assert.deepEqual(message.results,success.data.results);assert.ok(message.steps.every(row=>row.status!=='running'));assert.doesNotMatch(message.details??'',/参数不合法/);q.toolResults=[];
 });
 await check('SVG纠正不能切换工具、改路生图或工作流，失败用一句普通话结束',async()=>{
  const original={action:'tool',tool:'canvas.draw_svg',args:{brief:''}},issue={kind:'error',phase:'validate',error:'参数不合法：brief须填写绘制要求'};
  for(const next of [original,{action:'tool',tool:'canvas.run_preset',args:{preset:'vectorize'}},{action:'image',prompt:'不能改路'},{action:'workflow',operation:'create'},{action:'reply',text:'不能口头代替'},'{"action":"tool"']){
   Object.assign(state,{mode:'agent',messages:[],draft:'画一个咖啡杯矢量图标',attachments:[],running:false,resolver:null,summary:'',summaryUpto:0});q.workflowContext=[];q.promptContext=[];
   q.toolResults=[issue,issue,issue];q.chatReplies=[JSON.stringify(original),typeof next==='string'?next:JSON.stringify(next),JSON.stringify(original)];
   const before={chats:q.chats,tools:q.toolCalls.length,images:q.requests.length,workflows:q.workflowCalls.length};await engine.sendAgentMessage();
   assert.equal(q.chats-before.chats,2);assert.equal(q.toolCalls.length-before.tools,next===original?2:1);assert.ok(q.toolCalls.slice(before.tools).every(row=>row[0]==='canvas.draw_svg'));
   assert.equal(q.requests.length,before.images);assert.equal(q.workflowCalls.length,before.workflows);const message=state.messages.at(-1);assert.match(message.text,/绘制要求|描述/);assert.match(message.text,/请/);assert.doesNotMatch(message.text,/参数不合法|brief|canvas\.draw_svg|palette/);assert.equal((message.text.match(/[。！？]/gu)??[]).length,1);assert.ok(message.steps.every(row=>row.status!=='running'));q.toolResults=[];
  }
 });
 await check('先发生格式纠正后SVG参数失败不再追加机会，执行失败也不自动重试',async()=>{
  for(const formatFirst of [true,false]){
   Object.assign(state,{mode:'agent',messages:[],draft:'画一个咖啡杯矢量图标',attachments:[],running:false,resolver:null,summary:'',summaryUpto:0});q.workflowContext=[];q.promptContext=[];
   const action=JSON.stringify({action:'tool',tool:'canvas.draw_svg',args:{brief:'咖啡杯'}});
   q.toolResults=[formatFirst?{kind:'error',phase:'validate',error:'参数不合法：brief须填写绘制要求'}:{kind:'error',error:'对话服务暂不可用，请稍后重新发送。'}];q.chatReplies=formatFirst?['{"action":"tool"',action,action]:[action,action];
   const before={chats:q.chats,tools:q.toolCalls.length};await engine.sendAgentMessage();assert.equal(q.chats-before.chats,formatFirst?2:1);assert.equal(q.toolCalls.length-before.tools,1);assert.doesNotMatch(state.messages.at(-1).text,/参数不合法/);q.toolResults=[];
  }
 });
 await check('MCP 参数失败后下轮展开已调用工具并回注错误，保留同轮纠正路径',async()=>{
  Object.assign(state,{mode:'agent',messages:[],draft:'帮我查一下',attachments:[],running:false,resolver:null,summary:'',summaryUpto:0});q.workflowContext=[];q.promptContext=[];
  q.toolResults=[{kind:'error',error:'远程参数无效'},{kind:'done',text:'已查到结果'}];
  q.chatReplies=[JSON.stringify({action:'tool',tool:'mcp__offline__probe',args:{}}),JSON.stringify({action:'tool',tool:'mcp__offline__probe',args:{query:'信息'}}),JSON.stringify({action:'reply',text:'已查到结果'})];
  const before={chats:q.contexts.length,tools:q.toolCalls.length};
  await engine.sendAgentMessage();const calls=q.contexts.slice(before.chats).filter(c=>c.opts?.system?.includes('创作 Agent'));
  assert.equal(calls.length,3);assert.doesNotMatch(calls[0].opts.system,/【已调用参数】mcp__offline__probe/);
  assert.match(calls[1].opts.system,/【已调用参数】mcp__offline__probe/,'下一轮须展开刚调用的工具');
  assert.ok(calls[1].msgs.some(m=>m.text?.includes('远程参数无效')),'原错误须回注模型');
  assert.deepEqual(q.toolCalls.slice(before.tools).map(call=>call[1]),[{}, {query:'信息'}]);
  assert.equal(state.messages.at(-1).text,'已查到结果');q.toolResults=[];
 });
 await check('工作流工具校验失败后可按实际参数纠正，执行仍须原确认',async()=>{
  Object.assign(state,{mode:'agent',messages:[],draft:'用我那个 H3 工作流跑一下',attachments:[],running:false,resolver:null,summary:'',summaryUpto:0});q.workflowContext=[];q.promptContext=[];q.answer='确认执行';
  q.toolResults=[{kind:'error',phase:'validate',error:'参数不合法：template（模板名称或 id）不能为空'},{kind:'confirm',prompt:'运行本地模板'},{kind:'done',text:'本地模板已执行'}];
  q.chatReplies=[JSON.stringify({action:'tool',tool:'comfy.run_template',args:{}}),JSON.stringify({action:'tool',tool:'comfy.run_template',args:{template:'H3'}}),JSON.stringify({action:'reply',text:'本地模板已执行'})];
  const before={chats:q.contexts.length,tools:q.toolCalls.length};
  await engine.sendAgentMessage();const calls=q.contexts.slice(before.chats).filter(c=>c.opts?.system?.includes('创作 Agent'));
  assert.equal(calls.length,3);assert.match(calls[1].opts.system,/【已调用参数】comfy\.run_template/);
  assert.ok(calls[1].msgs.some(m=>m.text?.includes('template（模板名称或 id）不能为空')),'真实错误格式必须反馈模型');
  const tools=q.toolCalls.slice(before.tools);assert.equal(tools.length,3);assert.deepEqual(tools[0][1],{});assert.deepEqual(tools[1][1],{template:'H3'});assert.equal(tools[2][3].confirmed,true);
  assert.equal(state.messages.at(-1).text,'本地模板已执行');q.toolResults=[];
 });
 await check('未展开的导演提案参数未通过时可补正，再走原确认',async()=>{
  Object.assign(state,{mode:'agent',messages:[],draft:'把这一段改成雨夜',attachments:[],running:false,resolver:null,summary:'',summaryUpto:0});q.workflowContext=[];q.promptContext=[];q.answer='采用修改';q.promptReviews=[];
  q.toolResults=[{kind:'error',phase:'validate',error:'参数不合法：prompt 必须非空'},{kind:'done',text:'待审提示词提案',data:{kind:'director-prompt-proposal',proposalId:'new-proposal',projectId:'project',segmentId:'segment'}}];
  q.chatReplies=[JSON.stringify({action:'tool',tool:'director.propose_prompt',args:{}}),JSON.stringify({action:'tool',tool:'director.propose_prompt',args:{segment_index:2,prompt:'雨夜'}})];
  const before={chats:q.contexts.length,tools:q.toolCalls.length};await engine.sendAgentMessage();
  const calls=q.contexts.slice(before.chats).filter(c=>c.opts?.system?.includes('创作 Agent'));
  assert.equal(calls.length,2);assert.match(calls[1].opts.system,/【已调用参数】director\.propose_prompt/);
  assert.ok(calls[1].msgs.some(m=>m.text?.includes('prompt 必须非空')));assert.equal(q.toolCalls.length-before.tools,2);
  assert.equal(q.promptReviews.length,1,'仅参数补全后进入原提案确认');assert.match(state.messages.at(-1).text,/已采用并保存/);q.toolResults=[];
 });
 await check('已展开的导演提案校验失败保持原有立即停止',async()=>{
  Object.assign(state,{mode:'agent',messages:[],draft:'在导演台处理这段',attachments:[],running:false,resolver:null,summary:'',summaryUpto:0});q.workflowContext=[];q.promptContext=[];
  q.toolResults=[{kind:'error',phase:'validate',error:'参数不合法：prompt 必须非空'}];q.chatReplies=[JSON.stringify({action:'tool',tool:'director.propose_prompt',args:{}}),JSON.stringify({action:'reply',text:'不得追加模型'})];
  const before={chats:q.chats,tools:q.toolCalls.length};await engine.sendAgentMessage();
  assert.equal(q.chats-before.chats,1);assert.equal(q.toolCalls.length-before.tools,1);assert.match(state.messages.at(-1).text,/prompt 必须非空/);q.toolResults=[];
 });
 await check('提示词按原任务与本轮能力展开，简单任务保持短字段直达',async()=>{
  Object.assign(state,{mode:'agent',messages:[],draft:'做一套9个卡通表情包',attachments:[],running:false,resolver:null,summary:'',summaryUpto:0});q.workflowContext=[];q.chatReplies=[JSON.stringify({action:'reply',text:'说明'})];await engine.sendAgentMessage();const simple=q.contexts.at(-1).opts.system;
  assert.match(simple,/canvas\.run_preset/);assert.match(simple,/只填短字段/);assert.match(simple,/主体＋关键约束/);assert(!simple.includes('宁详勿略'));assert(!simple.includes('【采用已有素材】'));assert(!simple.includes('四比例品牌排版'));assert(!simple.includes('reviewContinuation'));assert.match(simple,/普通单图 count 最多4张/);assert.match(simple,/9个或16个不受单图 count 上限限制/);
  state.messages=[];state.draft='继续原任务';q.workflowContext=[{runId:'original-protected-run',tasks:[]}];q.chatReplies=[JSON.stringify({action:'reply',text:'说明'})];await engine.sendAgentMessage();const original=q.contexts.at(-1).opts.system;
  assert.match(original,/original-protected-run/);assert.match(original,/reviewContinuation/);assert.match(original,/【采用已有素材】/);assert.match(original,/preview_media_recovery/);assert(original.length>simple.length+3000);q.workflowContext=[];
 });
 if(addedFailures.length)throw new AggregateError(addedFailures,'对话路由增量失败 '+addedFailures.length);
 assert.ok(q.contexts.filter(c=>c.opts?.system?.includes('创作 Agent')).every(c=>c.opts.conversationId==='assistant-qa'),'助手内部步骤和后续用户轮次必须共用会话身份');
}finally{delete globalThis.__qa;await unlink(join(dir,"engine.cjs")).catch(()=>{});await rmdir(dir);}
