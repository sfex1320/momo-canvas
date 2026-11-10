const { completeAgentMockExports } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {access,readFile} from 'node:fs/promises';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const q=globalThis.__agentDirector={nodes:[],projects:[],items:[],runs:[],flushes:0,saveFailure:false};
q.board={activeId:'board',boards:{board:{}},get nodes(){return q.nodes},insertFragment(nodes){q.nodes.push(...nodes)},updateData(id,patch){const n=q.nodes.find(n=>n.id===id);if(n)n.data={...n.data,...patch}}};
q.director={init:async()=>{},getById:id=>q.projects.find(p=>p.id===id),createProject(nodeId,boardId,name){let p=q.projects.find(p=>p.nodeId===nodeId&&p.boardId===boardId);if(p)return p;p={id:'project',nodeId,boardId,name,scenes:[],characters:[],assetDefinitions:[],script:'',scripts:[],recipes:[],timeline:[],postTimeline:{clipOverrides:{},titleCards:[],subtitles:[],fit:'contain'}};q.projects.push(p);return p},updateProject(id,patch){const p=this.getById(id);Object.assign(p,patch)},patchSegment(pid,sid,patch){const s=this.getById(pid).scenes.flatMap(s=>s.segments).find(s=>s.id===sid);Object.assign(s,patch)}};
const mocks={
 './runtime':`export const assertAgentBoardInputReady=()=>{};export const verifyAgentTaskInputBinding=async id=>{if(globalThis.__agentDirector.runs.find(r=>r.id===id)?.inputRebind)throw Error('此导演兼容用例未模拟输入重绑，不能绕过其核验');};`,
 '../stores/boardStore':`export const useBoard={getState:()=>globalThis.__agentDirector.board};export const defaultData=()=>({status:'idle'});export const flushBoards=async()=>{};`,
 '../stores/directorStore':`export const useDirector={getState:()=>globalThis.__agentDirector.director};export const flushDirectorProjects=async()=>{const q=globalThis.__agentDirector;q.flushes++;if(q.saveFailure)throw Error('磁盘失败');await q.onFlush?.();};`,
 '../stores/assetStore':`export const useAssets={getState:()=>({items:globalThis.__agentDirector.items,patchItem(id,p){Object.assign(globalThis.__agentDirector.items.find(a=>a.id===id),p)}})};`,
 '../stores/comfyStore':`export const useComfy={getState:()=>({templates:[]})};`,
 '../directorQuality':`export const probeAsset=async()=>{await globalThis.__agentDirector.onProbe?.();return {durationSec:2,width:640,height:360,fps:24,hasAudio:true}};`,
 '../directorEngine':`export const approveTake=(pid,sid,tid)=>{const q=globalThis.__agentDirector;const s=q.director.getById(pid).scenes.flatMap(s=>s.segments).find(s=>s.id===sid);s.approvedTakeId=tid;s.takes=s.takes.map(t=>({...t,approved:t.id===tid}));};`,
 '../runner':`export const collectUpstream=()=>({texts:['执行稿'],images:['asset:reference.png'],videos:[],audios:[]});export const collectUpstreamParts=()=>[];`,
 './rework':`export const agentComfyPromptState=()=>{throw Error('此隔离用例使用videoGen；Comfy解析另有真实模块回归')};`,
 '../services/assetFiles':completeAgentMockExports(`export const assetUrl=p=>'asset:'+p;export const fetchBytes=async()=>{throw Error('本导演协议用例禁止真实媒体IO');};export const assetToDataUrl=async()=>{throw Error('旧视频用例不得读取Bible图片');};`,[{name:"localAssetPath",source:"export const localAssetPath=()=>{throw Error(\"隔离测试未覆盖端口：localAssetPath\")};"}]),
 '../services/comfy':`const unavailable=()=>{throw Error('旧视频用例不得进入Comfy服务');};export const analyzeCaps=unavailable,extractAndPruneVariant=unavailable,resolveComfyVariantId=unavailable;`,
 './store':`const q=globalThis.__agentDirector;export const useAgentRuns={getState:()=>({runs:q.runs,loaded:true})};export const loadAgentRuns=async()=>{};export const getAgentRun=id=>{const r=q.runs.find(r=>r.id===id);if(!r)throw Error('运行不存在');return r};export const changeAgentRun=async(id,fn)=>{q.runs=q.runs.map(r=>r.id===id?fn(r):r);await q.onRunSave?.();};`,
 './models':`export const agentFingerprint=v=>JSON.stringify(v);export const safeAgentText=s=>s;`,
 './bridge':`export const agentTaskOutputFingerprint=(_r,t)=>JSON.stringify({data:globalThis.__agentDirector.nodes.find(n=>n.id===t.nodeId)?.data,outputAssetIds:t.outputAssetIds});export const agentTaskSignature=(r,t)=>globalThis.__agentDirector.currentSignatures?.[t.id]??t.attempts[t.attempts.length-1]?.signature;export const collectAgentInputAssetIds=()=>{throw Error('此旧视频兼容用例无正文合同，不得伪造Bible输入');};`,
};

// 原宿主漏掉生产已使用的deriveTimeline；只补实际源码函数，不替换为空结果或削弱断言。
const ts=require('typescript'),timelineSource=await readFile('src/core/directorEngine.ts','utf8');
const timelineAst=ts.createSourceFile('directorEngine.ts',timelineSource,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
const timelineDeclaration=timelineAst.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='deriveTimeline');
assert.ok(timelineDeclaration,'生产时间线派生函数缺失');
mocks['../directorEngine']+='\n'+timelineDeclaration.getText(timelineAst);
try{
 let api={};try{await access('src/core/agentRuntime/directorBridge.ts');const built=await build({logLimit:0,loader:{'.md':'text'},entryPoints:['src/core/agentRuntime/directorBridge.ts'],bundle:true,write:false,platform:'node',format:'cjs',logLevel:'error',plugins:[{name:'隔离导演宿主',setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:'host'}:undefined);b.onLoad({filter:/.*/,namespace:'host'},a=>({contents:mocks[a.path],loader:'ts'}));}}]});const m={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,require);api=m.exports;}catch(e){if(e.code!=='ENOENT')throw e;}
 assert.equal(typeof api.createAgentDirector,'function','缺少原Agent到导演台的受控绑定');
 const reset=()=>{q.nodes=[{id:'node-a',type:'videoGen',position:{x:0,y:0},data:{prompt:'镜头一',duration:'2'}},{id:'node-b',type:'videoGen',position:{x:400,y:0},data:{prompt:'镜头二',duration:'2'}}];q.projects=[];q.flushes=0;q.saveFailure=false;q.onProbe=undefined;q.items=['a','b'].map(id=>({id:'asset-'+id,kind:'video',path:id+'.mp4',boardId:'board',nodeId:'node-'+id,agentRun:{runId:'run',taskId:id,attemptId:'attempt-'+id,version:1,inputAssetIds:[]}}));q.runs=[{id:'run',boardId:'board',revision:1,goal:'两镜小样',summary:'两镜',applied:true,status:'succeeded',mode:'confirm',tasks:['a','b'].map(id=>({id,nodeId:'node-'+id,kind:'videoGen',reviewBeforeAdoption:false,goal:'镜头'+id,agent:'production',data:{duration:'2'},dependsOn:[],inputs:[],status:'succeeded',quality:[{rule:'file',passed:true,evidence:'ok'}],outputAssetIds:['asset-'+id],attempts:[{id:'attempt-'+id,status:'done',signature:'input-'+id,startedAt:1,finishedAt:2}]})),events:[]}];};
 reset();const id=await api.createAgentDirector('run');assert.equal(id,'project');assert.equal(q.runs[0].directorBinding.shots.length,2);assert.ok(q.flushes>0);assert.equal(q.nodes.filter(n=>n.type==='director').length,1);
 await api.syncAgentDirector('run');await api.createAgentDirector('run');await api.syncAgentDirector('run');let segs=q.projects[0].scenes.flatMap(s=>s.segments);assert.equal(segs.length,2);assert.deepEqual(segs.map(s=>s.takes.length),[1,1]);assert.ok(segs.every(s=>s.approvedTakeId));assert.equal(q.items[0].director.projectId,'project');assert.equal(q.items[0].agentRun.attemptId,'attempt-a');
 api.assertAgentDirectorReady('run','project');q.currentSignatures={a:'原节点刚修改'};assert.throws(()=>api.assertAgentDirectorReady('run','project'),/输入|凭证|审阅|本轮生成attempt/);q.currentSignatures=undefined;
 const priorPrompt=segs[0].promptOverride;segs[0].promptOverride='用户亲自修改的新执行稿';await api.syncAgentDirector('run');assert.equal(segs[0].promptOverride,'用户亲自修改的新执行稿','重复同步不得覆盖已采用镜头的人工改稿');segs[0].promptOverride=priorPrompt;
 const firstTake=segs[0].approvedTakeId,secondOld=segs[1].approvedTakeId;
 q.runs[0].tasks[1].status='pending';await api.prepareAgentDirectorRework('run',['b']);assert.equal(segs[0].agentSource.pending,false);assert.equal(segs[1].agentSource.pending,true);assert.equal(segs[0].approvedTakeId,firstTake);
 q.items.push({...q.items[1],id:'asset-b2',path:'b2.mp4',agentRun:{...q.items[1].agentRun,attemptId:'attempt-b2',version:2}});q.runs[0].tasks[1]={...q.runs[0].tasks[1],status:'succeeded',outputAssetIds:['asset-b2'],attempts:[...q.runs[0].tasks[1].attempts,{id:'attempt-b2',status:'done',signature:'input-b2',startedAt:3,finishedAt:4}]};await api.syncAgentDirector('run');segs=q.projects[0].scenes.flatMap(s=>s.segments);assert.equal(segs[0].approvedTakeId,firstTake);assert.equal(segs[1].takes.length,2);assert.notEqual(segs[1].approvedTakeId,secondOld);assert.ok(segs[1].takes.some(t=>t.id===secondOld));
 // 探测期间用户改稿：保留新候选，但不能覆盖旧采用。
 q.items.push({...q.items[1],id:'asset-b3',path:'b3.mp4',agentRun:{...q.items[1].agentRun,attemptId:'attempt-b3',version:3}});q.runs[0].tasks[1]={...q.runs[0].tasks[1],outputAssetIds:['asset-b3'],attempts:[...q.runs[0].tasks[1].attempts,{id:'attempt-b3',status:'done',signature:'input-b3',startedAt:5,finishedAt:6}]};const oldApproved=segs[1].approvedTakeId;q.onProbe=()=>{segs[1].promptOverride='用户新稿'};await api.syncAgentDirector('run');assert.equal(segs[1].approvedTakeId,oldApproved);assert.equal(segs[1].takes.length,3);
 // 当前来源核验比旧宿主更早拒绝原节点变更和已删除输出；仍验证拒绝及零Take写入。
 reset();q.items[0].agentRun.runId='other';await api.createAgentDirector('run');await assert.rejects(api.syncAgentDirector('run'),/归属|来源|本轮/);
 reset();await api.createAgentDirector('run');q.items.push({...q.items[0],id:'asset-a-more'});q.runs[0].tasks[0].outputAssetIds.push('asset-a-more');await assert.rejects(api.syncAgentDirector('run'),/多|选择|明确/);
 reset();q.saveFailure=true;await assert.rejects(api.createAgentDirector('run'),/磁盘/);assert.equal(q.runs[0].directorBinding,undefined,'导演项目未保存时不能标绑定完成');
 q.saveFailure=false;q.projects[0].scenes[0].segments[0].promptOverride='保存失败之后的人工改稿';await api.createAgentDirector('run');await api.syncAgentDirector('run');assert.equal(q.projects[0].scenes[0].segments[0].promptOverride,'保存失败之后的人工改稿','重试建立绑定不能把改稿当自动覆盖授权');
 reset();await api.createAgentDirector('run');q.onProbe=()=>{q.currentSignatures={a:'用户改了原节点'};};await assert.rejects(api.syncAgentDirector('run'),/输入|版本|签名|本轮生成attempt/);assert.equal(q.projects[0].scenes[0].segments[0].takes.length,0);q.currentSignatures=undefined;
 reset();await api.createAgentDirector('run');q.onProbe=()=>{q.items[0].deletedAt=9;};await assert.rejects(api.syncAgentDirector('run'),/资产|删除|来源|不是本任务当前有效输出/);assert.equal(q.projects[0].scenes[0].segments[0].takes.length,0);
 reset();await api.createAgentDirector('run');q.onFlush=()=>{q.currentSignatures={a:'写盘时改原节点'};};await assert.rejects(api.syncAgentDirector('run'),/输入|签名|保存|版本|本轮生成attempt/);q.onFlush=undefined;q.currentSignatures=undefined;
 reset();await api.createAgentDirector('run');q.onFlush=()=>{q.projects[0].scenes[0].segments[0].promptOverride='写盘时改导演稿';};await assert.rejects(api.syncAgentDirector('run'),/导演|保存|采用|变化/);q.onFlush=undefined;
 reset();await api.createAgentDirector('run');q.onFlush=()=>{q.runs[0]={...q.runs[0],status:'canceled'};};await assert.rejects(api.syncAgentDirector('run'),/停止|取消|保存|变化/);q.onFlush=undefined;
 reset();await api.createAgentDirector('run');q.onRunSave=()=>{q.currentSignatures={a:'绑定保存时改原节点'};};await assert.rejects(api.syncAgentDirector('run'),/输入|签名|保存|版本|本轮生成attempt/);q.onRunSave=undefined;q.currentSignatures=undefined;
 reset();q.board.activeId='other';await assert.rejects(api.createAgentDirector('run'),/画布/);q.board.activeId='board';
 console.log('通过：真实绑定模块幂等、原资产归属、单镜返工、旧Take保留、改稿候选保护、多输出选择、写盘失败和跨画布阻断（隔离宿主）。');
}finally{delete globalThis.__agentDirector;}
