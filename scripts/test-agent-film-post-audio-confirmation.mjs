const { completeAgentUnusedModule } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
const { agentEvidenceDir, readAgentFixture } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 首次含已有音轨的单对话后期接线检查：真实 filmWorkflow.prepareAgentFilmPostPlan 与 conversation 接线；
// 只隔离持久/文件端口与 Runtime 入口，零模型/零原生/零网络，不使用 Mock 模型。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
const [sourceArg=process.cwd(),outArg=agentEvidenceDir('film-post-audio-confirmation'),depsArg=process.cwd()]=process.argv.slice(2);
const sourceRoot=resolve(sourceArg),out=resolve(outArg),deps=resolve(depsArg);
const require=createRequire(join(deps,'package.json')),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
await mkdir(out,{recursive:true});
const q={};globalThis.__filmAudioQ=q;
const checks=[],hash=s=>createHash('sha256').update(s).digest('hex'),sha256=s=>createHash('sha256').update(s).digest('hex');
const sources={};
for(const p of ['src/core/agentProtocol.ts','src/core/agentRuntime/conversation.ts','src/core/agentRuntime/filmWorkflow.ts'])sources[p]=await readFile(join(sourceRoot,p),'utf8');
const bundle=async(name,options)=>{const built=await build({logLimit:0,loader:{'.md':'text'},bundle:true,platform:'node',format:'cjs',write:false,...options});const p=join(out,name+'.cjs');await writeFile(p,built.outputFiles[0].contents);return require(p);};
const flush=async(cond,label)=>{for(let i=0;i<200&&!cond();i++)await Promise.resolve();};

/* ---------- filmWorkflow 真实源 + 持久/文件端口隔离 ---------- */
const filmBoundary={
 './agentRuntime/shotBiblePins':`export const shotBibleDependency=()=>{throw Error('音轨核对不应触发Bible处理')};export const shotBibleCanonical=()=>{throw Error('音轨核对不应触发Bible处理')};`,
 '../persist':`export const loadJSONChecked=async()=>({ok:true,value:globalThis.__filmAudioQ.filmRecords??[]});export const saveJSON=async(file,ver,value)=>{const q=globalThis.__filmAudioQ;q.saves.push({file,value:structuredClone(value)});if(file==='agent-workflow-phases.json')q.filmRecords=structuredClone(value);};`,
};
const film=await bundle('actual-film-workflow',{stdin:{contents:sources['src/core/agentRuntime/filmWorkflow.ts'],sourcefile:'filmWorkflow.ts',loader:'ts',resolveDir:join(deps,'src/core/agentRuntime')},plugins:[{name:'film持久隔离',setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(filmBoundary,a.path)?{path:a.path,namespace:'fixture'}:undefined);b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:filmBoundary[a.path],loader:'js'}));}}]});

function makeSource(runId='run'){
 const assets=[
  {id:'vid1',kind:'video',name:'clip.mp4',path:'C:/fixture/clip.mp4',boardId:'board',nodeId:'n-video',deletedAt:undefined,director:{projectId:'project',role:'take'},agentRun:undefined,lineage:[]},
  {id:'aud1',kind:'audio',name:'对白02.wav',path:'C:/fixture/dialogue02.wav',boardId:'board',nodeId:'n-aud1',deletedAt:undefined,director:{projectId:'project',segmentId:'seg-1'},agentRun:undefined,lineage:[]},
  {id:'aud2',kind:'audio',name:'bgm.wav',path:'C:/fixture/bgm.wav',boardId:'board',nodeId:'n-aud2',deletedAt:undefined,director:undefined,agentRun:undefined,lineage:[]},
 ];
 const project={id:'project',nodeId:'director',boardId:'board',title:'样片',scenes:[{id:'scene-1',title:'场景一',segments:[{id:'seg-1',title:'段一',approvedTakeId:'take-1',takes:[{id:'take-1',status:'done',kind:'video',target:'clip',assetId:'vid1'}]}]}],audioTracks:[
  {id:'track-dlg',kind:'dialogue',segmentId:'seg-1',text:'台词一句',assetId:'aud1',muted:false},
  {id:'track-bgm',kind:'music',sceneId:'scene-1',assetId:'aud2',muted:false},
 ],postTimeline:{subtitles:[{start:0,end:1,text:'字幕'}],titleCards:[]},deliveries:[]};
 const run={id:runId,boardId:'board',applied:true,applying:false,status:'succeeded',revision:6,goal:'原片',directorBinding:{projectId:'project',nodeId:'director'},contentPolicy:{version:1,source:'origin',referenceAssetIds:[],environmentSound:{scope:'environment-sfx',source:'用户原文',allowed:['风声','雨声']}},elapsedMs:5,limits:{timeoutMs:600000,maxCalls:1,maxCost:0,allowUnknownCost:false},tasks:[],questions:[],events:[]};
 return {run,project,assets,activeBoardId:'board',taskSignatures:[],mediaTool:undefined};
}
const confirmedSources=(over={})=>[
 {trackId:'track-dlg',assetId:'aud1',kind:'dialogue',provenance:'project-generated',statement:'用户本轮核对：对白轨（track-dlg）使用音频「对白02.wav」，来源本项目生成，无环境音来源',environmentSoundSources:[],...(over.dlg??{})},
 {trackId:'track-bgm',assetId:'aud2',kind:'music',provenance:'shared-imported',statement:'用户本轮核对：音乐轨（track-bgm）使用音频「bgm.wav」，来源图库导入，无环境音来源',environmentSoundSources:[],...(over.bgm??{})},
];
function makeFilmPorts(source,confirm){
 return {
  read:()=>source,assertReady:()=>{},fingerprint:v=>JSON.stringify(v),
  files:async ids=>{q.filesCalls.push([...ids]);return ids.map(id=>({assetId:id,path:source.assets.find(a=>a.id===id).path,sha256:sha256('file:'+id+':'+(q.fileVersions?.[id]??0)),byteLength:100}));},
  uid:()=>`uid${++q.seq}`,now:()=>123456,startedAt:1,
  ...(confirm?{confirmAudioSources:confirm}:{}),
 };
}
const makeConfirm=impl=>async(slots,context,signal)=>{
 q.confirmCalls.push({slots:structuredClone(slots),context:structuredClone(context)});
 const out=await impl(slots,context,signal);
 q.confirmResults.push(structuredClone(out));
 return out;
};
const defaultConfirm=makeConfirm(async()=>confirmedSources());
const signal=()=>new AbortController().signal;
const fileRows=()=>q.saves.filter(s=>s.file==='agent-workflow-phases.json').at(-1)?.value??[];
const hasNewPlan=runId=>fileRows().some(p=>p.runId===runId);
function resetFilm(runId='run'){const seq=(q.seq??0)+100;for(const k of Object.keys(q))delete q[k];q.seq=seq;q.saves=[];q.filesCalls=[];q.confirmCalls=[];q.confirmResults=[];q.filmRecords=[];q.source=makeSource(runId);}
const check=async(name,fn)=>{try{await fn();checks.push({name,passed:true});console.log('PASS '+name);}catch(e){checks.push({name,passed:false,error:e.stack??String(e)});console.error('FAIL '+name+': '+e.message);}};

try{
 /* ---------- A 组：真实 prepareAgentFilmPostPlan 核心路径 ---------- */
 await check('GREEN主线：首次两条现有对白/音乐音轨经真实逐槽确认抵达原prepare持久化',async()=>{
  resetFilm('run-main');
  const plan=await film.prepareAgentFilmPostPlan(makeFilmPorts(q.source,defaultConfirm),{},signal());
  assert.equal(q.confirmCalls.length,1);
  const call=q.confirmCalls[0];
  assert.equal(call.slots.length,2);
  assert.deepEqual(call.slots.map(s=>s.trackId),['track-dlg','track-bgm']);
  assert.equal(call.slots[0].asset.id,'aud1');assert.equal(call.slots[0].asset.director.projectId,'project');
  assert.equal(call.slots[1].asset.director,undefined);
  assert.equal(call.slots[0].segmentId,'seg-1');assert.equal(call.slots[0].kind,'dialogue');
  assert.equal(call.context.projectId,'project');
  assert.deepEqual(call.context.environmentSound.allowed,['风声','雨声']);
  assert.ok(hasNewPlan('run-main'));
  const saved=fileRows().find(p=>p.runId==='run-main');
  assert.deepEqual(saved.options.audioSources,confirmedSources());
  assert.equal(saved.newModelCalls,0);assert.equal(saved.contentAcceptance,'unverified');assert.equal(saved.scope,'existing-media-post');
  assert.deepEqual(saved.sourceAssetIds,['vid1','aud1','aud2']);
  assert.ok(q.filesCalls.length>=1);
  assert.deepEqual(plan.options.audioSources,confirmedSources());
 });
 await check('缺确认回调仍按原接口拒绝且不落库',async()=>{
  resetFilm('run-nocb');
  await assert.rejects(film.prepareAgentFilmPostPlan(makeFilmPorts(q.source,undefined),{},signal()),/每条已有音轨必须明确槽来源/);
  assert.ok(!hasNewPlan('run-nocb'));assert.ok(q.filesCalls.length<=1,'仅允许提问前只读核对；不提交文件或计划');
 });
 await check('用户暂不继续/空确认/异常不产出计划或媒体',async()=>{
  for(const impl of [async()=>{throw Error('用户选择暂不继续核对音轨来源');},async()=>[],async()=>undefined]){
   resetFilm('run-empty');
   await assert.rejects(film.prepareAgentFilmPostPlan(makeFilmPorts(q.source,makeConfirm(impl)),{},signal()));
   assert.ok(!hasNewPlan('run-empty'));assert.ok(q.filesCalls.length<=1,'仅允许提问前只读核对；不提交文件或计划');
  }
 });
 await check('伪来源/错资产/白名单外环境音/仅文件名声明被原inputs拒绝且不落库',async()=>{
  const bad=[
   {dlg:{},bgm:{provenance:'project-generated'}},
   {dlg:{assetId:'vid1'},bgm:{}},
   {dlg:{},bgm:{environmentSoundSources:['雷声']}},
   {dlg:{statement:'对白02.wav'},bgm:{}},
   {dlg:{kind:'music'},bgm:{}},
  ];
  for(const over of bad){
   resetFilm('run-bad');
   await assert.rejects(film.prepareAgentFilmPostPlan(makeFilmPorts(q.source,makeConfirm(async()=>confirmedSources(over))),{},signal()),/来源|环境音|音轨|文件名/);
   assert.ok(!hasNewPlan('run-bad'));assert.ok(q.filesCalls.length<=1,'仅允许提问前只读核对；不提交文件或计划');
  }
 });
 await check('确认等待期间换轨/加轨/改资产path/revision/policy/绑定/采用镜头全部拒绝且仅只读核对、零计划或媒体提交',async()=>{
  const drifts=[
   ['静音既有轨',()=>{q.source.project.audioTracks[1].muted=true;}],
   ['新增音轨',()=>{q.source.project.audioTracks.push({id:'track-new',kind:'music',assetId:'aud2',muted:false});}],
   ['改音频contentHash',()=>{q.source.assets.find(a=>a.id==='aud2').contentHash='changed';}],
   ['改视频contentHash',()=>{q.source.assets.find(a=>a.id==='vid1').contentHash='changed';}],
   ['改资产path',()=>{q.source.assets.find(a=>a.id==='aud2').path='C:/fixture/bgm2.wav';}],
   ['改run.revision',()=>{q.source.run.revision=7;}],
   ['改环境音policy',()=>{q.source.run.contentPolicy.environmentSound.allowed=['风声','雨声','雷声'];}],
   ['改资产director绑定',()=>{q.source.assets.find(a=>a.id==='aud1').director.projectId='other';}],
   ['改采用镜头',()=>{q.source.project.scenes[0].segments[0].approvedTakeId='take-x';}],
   ['删除音轨资产',()=>{q.source.assets.find(a=>a.id==='aud2').deletedAt=1;}],
  ];
  for(const [name,change] of drifts){
   resetFilm('run-drift');let release;q.hold=new Promise(r=>release=r);
   let settled=false;
   const work=film.prepareAgentFilmPostPlan(makeFilmPorts(q.source,makeConfirm(async()=>{await q.hold;return confirmedSources();})),{},signal());
   void work.catch(()=>{}).finally(()=>{settled=true;});
   await flush(()=>q.confirmCalls.length>0||settled,name);
   release();
   if(!q.confirmCalls.length){await assert.rejects(work,undefined,name+'（旧源无确认链：确认前即拒，属RED证据）');continue;}
   change();
   await assert.rejects(work,undefined,name);
   assert.ok(!hasNewPlan('run-drift'),name);
   assert.equal(q.filesCalls.length,1,name+'仅提问前只读核对');
  }
 });
 await check('确认等待期间signal取消及时拒绝且不落库',async()=>{
  resetFilm('run-abort');const c=new AbortController();let release;q.hold=new Promise(r=>release=r);
  const work=film.prepareAgentFilmPostPlan(makeFilmPorts(q.source,makeConfirm(async(slots,ctx,signal)=>{await q.hold;signal.throwIfAborted();return confirmedSources();})),{},c.signal);
  void work.catch(()=>{});
  await flush(()=>q.confirmCalls.length);
  c.abort(Error('本轮后期已取消'));release();
  await assert.rejects(work);
  assert.ok(!hasNewPlan('run-abort'));assert.ok(q.filesCalls.length<=1,'仅允许提问前只读核对；不提交文件或计划');
 });
 await check('同路径实际媒体字节在确认期间改变也必须拒绝，不首次认证新字节',async()=>{
  resetFilm('run-byte-change');
  await assert.rejects(film.prepareAgentFilmPostPlan(makeFilmPorts(q.source,makeConfirm(async()=>{
   q.fileVersions={aud2:1};return confirmedSources();
  })),{},signal()),/实际媒体字节|SHA/);
  assert.ok(!hasNewPlan('run-byte-change'));assert.equal(q.saves.length,0);
  assert.equal(q.filesCalls.length,2,'前后仅只读SHA检查，不提交媒体');
 });
 await check('原无未静音音轨不提问直接成计划',async()=>{
  resetFilm('run-notrack');q.source.project.audioTracks=[];
  const plan=await film.prepareAgentFilmPostPlan(makeFilmPorts(q.source,makeConfirm(async()=>{throw Error('无音轨不应提问');})),{},signal());
  assert.equal(q.confirmCalls.length,0);
  assert.deepEqual(plan.options,{});assert.ok(hasNewPlan('run-notrack'));
  resetFilm('run-muted');q.source.project.audioTracks.forEach(t=>t.muted=true);
  const muted=await film.prepareAgentFilmPostPlan(makeFilmPorts(q.source,makeConfirm(async()=>{throw Error('全静音不应提问');})),{},signal());
  assert.equal(q.confirmCalls.length,0);assert.deepEqual(muted.options,{});
 });
 await check('已有计划复用冻结options不再提问',async()=>{
  resetFilm('run-old');
  const first=await film.prepareAgentFilmPostPlan(makeFilmPorts(q.source,defaultConfirm),{},signal());
  assert.ok(hasNewPlan('run-old'));
  const initialConfirmCount=q.confirmCalls.length;
  const again=await film.prepareAgentFilmPostPlan(makeFilmPorts(q.source,makeConfirm(async()=>{throw Error('已有计划不应重新提问');})),first.options,signal());
  assert.equal(q.confirmCalls.length,initialConfirmCount);
  assert.equal(again.id,first.id);assert.deepEqual(again.options,first.options);
 });
 await check('原禁止SFX不连坐对白/音乐；白名单不含时sfx轨仍拒',async()=>{
  resetFilm('run-nosfx');q.source.run.contentPolicy.environmentSound.allowed=[];
  await film.prepareAgentFilmPostPlan(makeFilmPorts(q.source,defaultConfirm),{},signal());
  assert.ok(hasNewPlan('run-nosfx'));
  resetFilm('run-sfx');q.source.run.contentPolicy.environmentSound.allowed=[];
  q.source.project.audioTracks.push({id:'track-sfx',kind:'sfx',segmentId:'seg-1',text:'脚步',assetId:'aud2',muted:false});
  await assert.rejects(film.prepareAgentFilmPostPlan(makeFilmPorts(q.source,makeConfirm(async()=>[...confirmedSources(),{trackId:'track-sfx',assetId:'aud2',kind:'sfx',provenance:'shared-imported',statement:'用户本轮核对：音效轨（track-sfx）使用音频「bgm.wav」，来源图库导入，环境音来源：脚步声',environmentSoundSources:['脚步声']}])) ,{},signal()),/白名单|环境音/);
  assert.ok(!hasNewPlan('run-sfx'));
 });
 await check('无关图库与项目展示字段变化仍可完成原音轨事实确认',async()=>{
  resetFilm('run-unrelated');
  await film.prepareAgentFilmPostPlan(makeFilmPorts(q.source,makeConfirm(async()=>{
   q.source.assets.push({id:'unrelated',kind:'image',name:'其他项目',path:'C:/fixture/other.png'});
   q.source.project.updatedAt=999;q.source.project.studioUi={panel:'other'};q.source.project.uiState={open:true};
   return confirmedSources();
  })),{},signal());
  assert.ok(hasNewPlan('run-unrelated'));assert.equal(q.confirmCalls.length,1);
 });
 await check('确认槽位与环境音上下文是隔离clone，篡改不污染原状态',async()=>{
  resetFilm('run-clone');
  await film.prepareAgentFilmPostPlan(makeFilmPorts(q.source,makeConfirm(async(slots,ctx)=>{
   slots[0].asset.name='被篡改';slots[0].trackId='被篡改';ctx.environmentSound.allowed=['任意'];
   return confirmedSources();
  })),{},signal());
  assert.equal(q.source.assets.find(a=>a.id==='aud1').name,'对白02.wav');
  assert.equal(q.source.project.audioTracks[0].id,'track-dlg');
  assert.deepEqual(q.source.run.contentPolicy.environmentSound.allowed,['风声','雨声']);
  assert.ok(hasNewPlan('run-clone'));
 });

 /* ---------- B 组：conversation 接线（真实源 + 端口fixture） ---------- */
 const convBoundary={
  '../stores/agentStore':`const q=globalThis.__filmAudioQ;export const useAgent={getState:()=>q.agent,subscribe:fn=>q.subscribe('agent',fn)};`,
  '../stores/boardStore':`export const useBoard={getState:()=>globalThis.__filmAudioQ.board,subscribe:fn=>globalThis.__filmAudioQ.subscribe('board',fn)};`,
  './store':`export const useAgentRuns={getState:()=>({runs:globalThis.__filmAudioQ.runs}),subscribe:fn=>globalThis.__filmAudioQ.subscribe('runs',fn)};export const loadAgentRuns=async()=>{await globalThis.__filmAudioQ.onLoad?.();};`,
  './conversationAttachments':`export const ensureAgentConversationAttachments=async()=>{throw Error('本检查禁止建立新参考节点')};`,
  './preferences':`export const normalizeAgentAssistantPreferences=v=>v??{};`,
  './runtime':`const q=globalThis.__filmAudioQ;export const startAgentFilmPost=(...a)=>q.startPost(...a),stopAgentFilmPost=id=>q.stopPost(id);export async function stopAgentRun(id){q.calls.push(['stop-run',id]);}export async function proposeAgentGoal(){throw Error('禁止规划/模型调用');}export async function answerAgentGoal(){throw Error('禁止规划/模型调用');}export async function recoverAgentCodexTask(){throw Error('禁止恢复模型任务');}export async function recoverAgentComfyTask(){throw Error('禁止恢复模型任务');}`,
  './canvasBridge':`const q=globalThis.__filmAudioQ;export const executeAgentCanvasRun=(...a)=>{q.calls.push(['execute',...a]);},materializeAgentCanvasRun=()=>{throw Error('禁止新落图')},reworkAgentCanvasTask=()=>{throw Error('禁止返工生成')};`,
  './filmWorkflow':`const q=globalThis.__filmAudioQ;export const loadAgentFilmPostPlans=async()=>{await q.onFilmLoad?.();};export const getAgentFilmPostPlan=id=>{const p=q.filmPlansOf?q.filmPlansOf(id):q.plan;return p?.runId===id?structuredClone(p):undefined;};`,
 };
 let conversation;
 const protocol=await bundle('actual-protocol',{stdin:{contents:sources['src/core/agentProtocol.ts'],sourcefile:'agentProtocol.ts',loader:'ts',resolveDir:join(deps,'src/core')}});
 convBoundary['./goalSupervisorHost']='export const answerAgentPersistentGoal=()=>{throw Error("后期专项不补答总控")},continueAgentGoalSupervision=()=>{throw Error("后期专项不执行总控")},resumeAgentPersistentGoal=()=>{throw Error("后期专项不恢复总控")};';convBoundary['./scheduler']='export const emptyReviewResumeCount=()=>undefined;';
for(const [key,value]of Object.entries(convBoundary)){const target=resolve(sourceRoot,'src/core/agentRuntime',key)+'.ts';if((await import('node:fs')).existsSync(target))convBoundary[key]=completeAgentUnusedModule(value,target);}
conversation=await bundle('actual-conversation',{stdin:{contents:sources['src/core/agentRuntime/conversation.ts'],sourcefile:'conversation.ts',loader:'ts',resolveDir:join(deps,'src/core/agentRuntime')},plugins:[{name:'原外部端口隔离',setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(convBoundary,a.path)?{path:a.path,namespace:'fixture'}:a.path==='../agentProtocol'?{path:a.path,namespace:'protocol'}:undefined);b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:convBoundary[a.path],loader:'js'}));b.onLoad({filter:/.*/,namespace:'protocol'},()=>({contents:sources['src/core/agentProtocol.ts'],loader:'ts',resolveDir:join(sourceRoot,'src/core')}));}}]});
 const authorityText='请用现有素材完成后期成片，不生成新素材。';
 function makeAgent(text){
  const messages=[{id:'user',role:'user',text},{id:'assistant',role:'assistant',text:''}];
  const agent={running:true,conversationId:'chat',messages,resolver:null,
   updateMsg:(id,patch)=>{const m=messages.find(v=>v.id===id);if(m)Object.assign(m,patch);q.emit('agent');},
   askQuestion:(msgId,text,options)=>new Promise(resolve=>{
    q.askCalls=(q.askCalls??0)+1;agent.resolver=resolve;
    const m=messages.find(v=>v.id===msgId);if(m)m.question={text,options};
    const list=q.answers??[];const answer=list.length?list.shift():q.stickyAnswer;
    if(answer!==undefined)queueMicrotask(()=>agent.answer(msgId,answer));
   }),
   answer:(msgId,answer)=>{
    const pending=[...messages].reverse().find(m=>m.question&&m.question.answer===undefined);
    if(!pending||pending.id!==msgId||!agent.resolver)return;
    const r=agent.resolver;agent.resolver=null;pending.question.answer=answer;r(answer);
   }};
  return agent;
 }
 function resetConv(text=authorityText){
  const seq=(q.seq??0)+100;
  for(const k of Object.keys(q))delete q[k];
  q.calls=[];q.answers=[];q.stickyAnswer=undefined;q.seq=seq;
  q.listeners={agent:new Set(),board:new Set(),runs:new Set()};
  q.subscribe=(kind,fn)=>{q.listeners[kind].add(fn);return()=>q.listeners[kind].delete(fn);};q.emit=kind=>{for(const fn of q.listeners[kind])fn();};
  q.board={loaded:true,activeId:'board',nodes:[{id:'video-node',selected:false}],edges:[]};
  q.runs=[{id:'run',boardId:'board',conversationId:'chat',goal:'原目标',status:'succeeded',applied:true,applying:false,revision:6,mode:'autonomous',limits:{maxCalls:1,maxCost:0,allowUnknownCost:false,timeoutMs:600000},elapsedMs:12,directorBinding:{projectId:'project',nodeId:'director'},tasks:[{id:'video',nodeId:'video-node',status:'succeeded',attempts:[]}],questions:[]}];
  q.agent=makeAgent(text);
  q.saves=[];q.filesCalls=[];q.confirmCalls=[];q.confirmResults=[];q.filmRecords=[];
  q.startPost=(id,options,confirm)=>{q.calls.push(['post',id,options,typeof confirm]);
   return (async()=>{await q.hold;if(q.postError)throw Error(q.postError);const result=structuredClone(q.plan??{schemaVersion:1,id:'film_x',runId:id,boardId:'board',projectId:'project',nodeId:'director',revision:6,scope:'existing-media-post',newModelCalls:0,contentAcceptance:'unverified',options:{},sourceFingerprint:'f',sourceAssetIds:['vid1'],files:[],originalDeliveries:[],stage:'prepared',status:'ready',createdAt:1,updatedAt:1,elapsedMs:0});q.plan=structuredClone(result);return result;})();};
  q.stopPost=id=>q.calls.push(['stop-post',id]);
 }
 const turn=(s=new AbortController().signal)=>({messageId:'assistant',goal:q.agent.messages[0].text,signal:s});
 const post={action:'workflow',operation:'post',runId:'run'};
 const setupE2E=(runId,tracksExtra)=>{
  q.source=makeSource(runId);if(tracksExtra)q.source.project.audioTracks.push(...tracksExtra);
  q.runs[0].id=runId;
  const filmSignal=new AbortController();q.filmSignal=filmSignal;
  q.startPost=(id,options,confirm)=>{q.calls.push(['post',id,options,typeof confirm]);
   return film.prepareAgentFilmPostPlan({...makeFilmPorts(q.source,undefined),...(confirm?{confirmAudioSources:confirm}:{})},options??{},filmSignal.signal);};
  q.filmPlansOf=id=>structuredClone(fileRows().find(p=>p.runId===id));
 };

 await check('新计划post把确认回调作为第三参传入startAgentFilmPost',async()=>{
  resetConv();
  await conversation.executeAgentConversationWorkflow(post,turn());
  const call=q.calls.find(v=>v[0]==='post');
  assert.equal(call?.[2]!==undefined&&typeof call[2]==='object',true,'新计划仍传原{}默认选项');
  assert.equal(call?.[3],'function','旧代码未接线时此处FAIL即为RED缺口');
 });
 await check('已有计划post不传确认回调，维持原冻结options复用',async()=>{
  resetConv();
  q.plan={schemaVersion:1,id:'film_old',runId:'run',boardId:'board',projectId:'project',nodeId:'director',revision:6,scope:'existing-media-post',newModelCalls:0,contentAcceptance:'unverified',options:{presetId:'1080h',audioSources:confirmedSources()},sourceFingerprint:'f',sourceAssetIds:['vid1'],files:[],originalDeliveries:[],stage:'prepared',status:'ready',createdAt:1,updatedAt:1,elapsedMs:0};
  q.startPost=(id,options,confirm)=>{q.calls.push(['post',id,options,typeof confirm]);return Promise.resolve(structuredClone(q.plan));};
  await conversation.executeAgentConversationWorkflow(post,turn());
  const call=q.calls.find(v=>v[0]==='post');
  assert.equal(call[2],undefined);assert.equal(call[3],'undefined');
 });
 await check('端到端：真实回调+主对话批量确认后真实prepare落库（零模型调用）',async()=>{
  resetConv();setupE2E('run-e2e');
  q.stickyAnswer='来源与用途已核对，全部不含环境音';
  assert.equal(await conversation.executeAgentConversationWorkflow({...post,runId:'run-e2e'},turn()),'run-e2e');
  assert.ok(hasNewPlan('run-e2e'));
  const saved=fileRows().find(p=>p.runId==='run-e2e');
  assert.deepEqual(saved.options.audioSources.map(s=>s.trackId),['track-dlg','track-bgm']);
  assert.equal(saved.options.audioSources[0].provenance,'project-generated');
  assert.equal(saved.options.audioSources[1].provenance,'shared-imported');
  for(const s of saved.options.audioSources){
   assert.ok(s.statement.length>=4&&s.statement!=='对白02.wav'&&s.statement!=='bgm.wav'&&s.statement!=='dialogue02.wav','声明不能只是文件名');
   assert.ok(s.statement.includes('用户'),'声明须记录用户原回答');
  }
  assert.deepEqual(saved.options.audioSources.map(s=>s.environmentSoundSources),[[],[]]);
  const asked=q.agent.messages[1].question;
  assert.ok(asked.text.includes('音轨1')&&asked.text.includes('音轨2')&&asked.text.includes('对白02.wav')&&asked.text.includes('bgm.wav'),'批量问题须列清逐轨用途与来源候选');
  assert.ok(asked.text.includes('本项目生成')&&asked.text.includes('图库导入'),'来源候选须先列清');
 });
 await check('批量确认后追问不复发：同一计划一次问答完成',async()=>{
  resetConv();setupE2E('run-once');
  q.stickyAnswer='来源与用途已核对，全部不含环境音';
  await conversation.executeAgentConversationWorkflow({...post,runId:'run-once'},turn());
  assert.equal(q.askCalls,1);
 });
 await check('泛泛自由回答不当来源声明：批量转逐轨后仍无明确来源即拒绝且零落库',async()=>{
  resetConv();setupE2E('run-vague');
  q.answers=['逐轨说明','确认'];
  await assert.rejects(conversation.executeAgentConversationWorkflow({...post,runId:'run-vague'},turn()),/明确来源|环境音|未创建后期计划/);
  assert.ok(!hasNewPlan('run-vague'));
  assert.equal(q.agent.resolver,null,'失败后不得残留未答resolver');
 });
 await check('逐轨说明路径：两轨各自选项确认后落库',async()=>{
  resetConv();setupE2E('run-bytrack');
  q.answers=['逐轨说明','已核对 音轨1：本项目生成，无环境音','已核对 音轨2：图库导入，无环境音'];
  await conversation.executeAgentConversationWorkflow({...post,runId:'run-bytrack'},turn());
  const saved=fileRows().find(p=>p.runId==='run-bytrack');
  assert.ok(saved);
  assert.deepEqual(saved.options.audioSources.map(s=>[s.trackId,s.provenance]),[['track-dlg','project-generated'],['track-bgm','shared-imported']]);
 });
 await check('含ambient轨时逐轨核对并支持顿号环境音白名单项',async()=>{
  resetConv();setupE2E('run-ambient',[{id:'track-amb',kind:'ambient',sceneId:'scene-1',assetId:'aud2',muted:false}]);
  q.answers=['已核对 音轨1：本项目生成，无环境音','已核对 音轨2：图库导入，无环境音','音轨3 图库导入：风声、雨声'];
  await conversation.executeAgentConversationWorkflow({...post,runId:'run-ambient'},turn());
  const saved=fileRows().find(p=>p.runId==='run-ambient');
  const amb=saved.options.audioSources.find(s=>s.trackId==='track-amb');
  assert.equal(amb.kind,'ambient');assert.equal(amb.provenance,'shared-imported');
  assert.deepEqual(amb.environmentSoundSources,['风声','雨声']);
 });
 await check('ambient轨环境音超白名单/缺失来源拒绝且零落库',async()=>{
  resetConv();setupE2E('run-ambient2',[{id:'track-amb',kind:'ambient',sceneId:'scene-1',assetId:'aud2',muted:false}]);
  q.answers=['已核对 音轨1：本项目生成，无环境音','已核对 音轨2：图库导入，无环境音','音轨3 图库导入：雷声'];
  await assert.rejects(conversation.executeAgentConversationWorkflow({...post,runId:'run-ambient2'},turn()),/明确来源|环境音|未创建后期计划/);
  assert.ok(!hasNewPlan('run-ambient2'));
  resetConv();setupE2E('run-ambient3',[{id:'track-amb',kind:'ambient',sceneId:'scene-1',assetId:'aud2',muted:false}]);
  q.answers=['已核对 音轨1：本项目生成，无环境音','已核对 音轨2：图库导入，无环境音','已核对 音轨3：图库导入，无环境音'];
  await assert.rejects(conversation.executeAgentConversationWorkflow({...post,runId:'run-ambient3'},turn()),/环境音|未创建后期计划/);
  assert.ok(!hasNewPlan('run-ambient3'));
 });
 await check('等待回答期间turn取消：清自己未答问题且不动别人的新问题',async()=>{
  resetConv();setupE2E('run-cancel');
  const work=conversation.executeAgentConversationWorkflow({...post,runId:'run-cancel'},turn());
  void work.catch(()=>{});
  await flush(()=>q.agent.resolver,'等批量问题挂出');
  assert.ok(q.agent.resolver,'批量确认问题应挂出到当前助手消息');
  q.filmSignal.abort(Error('本轮后期已取消'));
  await assert.rejects(work);
  assert.equal(q.agent.resolver,null,'取消后必须清除自己拥有的未答resolver');
  assert.ok(String(q.agent.messages[1].question?.answer??'').includes('cancel'),'自己的未答问题须被标记清理');
  assert.ok(!hasNewPlan('run-cancel'));assert.ok(q.filesCalls.length<=1,'仅允许提问前只读核对；不提交文件或计划');
  // 别人随后的新问题不能被同一取消链路清除
  const foreignQuestion=q.agent.askQuestion('assistant','别的独立问题',['选A']);
  assert.ok(q.agent.resolver,'别人的新问题resolver应保留');
  q.filmSignal.abort();
  await Promise.resolve();
  assert.ok(q.agent.resolver,'重复abort不得清掉别人的新问题');
  q.agent.answer('assistant','选A');await foreignQuestion;
 });
 await check('否定/泛泛批量回答和未知逐轨事实不进入原计划',async()=>{
  for(const answers of [['不，来源与用途已核对，全部不含环境音'],['确认'],['逐轨说明','音轨1 本项目生成：不知道']]){
   resetConv();setupE2E('run-uncertain');q.answers=[...answers];
   await assert.rejects(conversation.executeAgentConversationWorkflow({...post,runId:'run-uncertain'},turn()),/明确来源|环境音|未创建后期计划/);
   assert.ok(!hasNewPlan('run-uncertain'));assert.ok(q.filesCalls.length<=1,'仅允许提问前只读核对；不提交文件或计划');
  }
 });
 await check('旧音轨选项不能回答下一轨，即使用途与来源相同也拒绝',async()=>{
  resetConv();setupE2E('run-stale-answer');q.source.assets[1].director=undefined;
  q.answers=['逐轨说明','已核对 音轨1：图库导入，无环境音','已核对 音轨1：图库导入，无环境音'];
  await assert.rejects(conversation.executeAgentConversationWorkflow({...post,runId:'run-stale-answer'},turn()),/明确来源|未创建后期计划/);
  assert.ok(!hasNewPlan('run-stale-answer'));assert.ok(q.filesCalls.length<=1,'仅允许提问前只读核对；不提交文件或计划');
 });
 await check('本轮取消不清除另一个resolver，也不遗留本次来源提交',async()=>{
  resetConv();setupE2E('run-foreign-question');const c=new AbortController();
  const work=conversation.executeAgentConversationWorkflow({...post,runId:'run-foreign-question'},turn(c.signal));void work.catch(()=>{});
  await flush(()=>q.agent.resolver);assert.ok(q.agent.resolver);
  const other=q.agent.askQuestion('assistant','另一个问题',['保留']);const foreign=q.agent.resolver;
  c.abort(Error('取消本轮'));await assert.rejects(work);
  assert.equal(q.agent.resolver,foreign);assert.equal(q.agent.messages[1].question.text,'另一个问题');
  assert.ok(!hasNewPlan('run-foreign-question'));assert.ok(q.filesCalls.length<=1,'仅允许提问前只读核对；不提交文件或计划');
  q.agent.answer('assistant','保留');await other;
 });
 await check('协议仍拒绝模型提供options/audioSources',async()=>{
  assert.equal(protocol.normalizeAgentAction({...post,options:{audioSources:[]}}),null);
  assert.equal(protocol.normalizeAgentAction({...post,audioSources:[]}),null);
  assert.deepEqual(protocol.normalizeAgentAction(post),post);
 });
}catch(e){checks.push({name:'直接脚本执行',passed:false,error:e.stack??String(e)});}
finally{
 const result={schemaVersion:1,status:checks.every(c=>c.passed)?'PASS_FILM_POST_AUDIO_CONFIRM':'FAIL_FILM_POST_AUDIO_CONFIRM',checks,sourceHashes:Object.fromEntries(Object.entries(sources).map(([k,v])=>[k,hash(v)])),modelCalls:0,AppConnections:0,realBackendCalls:0,businessWrites:0,scope:'真实filmWorkflow.prepareAgentFilmPostPlan与conversation接线；持久/文件/Runtime端口为局部fixture，不冒充真实后期导出或App验收'};
 await writeFile(join(out,'result.json'),JSON.stringify(result,null,2));
 console.log(JSON.stringify({status:result.status,passed:checks.filter(c=>c.passed).length,failed:checks.filter(c=>!c.passed).length}));
 delete globalThis.__filmAudioQ;process.exitCode=result.status.startsWith('PASS')?0:1;
}
