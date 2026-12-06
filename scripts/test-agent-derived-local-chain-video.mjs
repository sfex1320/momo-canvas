// 视频派生的生产模块链路：计划→固定节点/溯源线→本机处理→原库→证据→complete→S3。
// 仅替换ComfyUI、FFmpeg、文件运输和Store，不伪造规划、调度、证据或交付逻辑。
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
const require=createRequire(import.meta.url),ts=require('typescript'),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const root=process.cwd().replaceAll('\\','/'),q=globalThis.__p19VideoChain={available:true,frames:48,audio:true,submits:0,nativeCalls:[],files:[],assets:[],board:null,tag:'pass',sourceVersion:0,audioSwap:false};
q.sourcePath=root+'/work/build-cache/p19-derived/video-chain/source.mp4';q.outPath=()=>root+'/work/build-cache/p19-derived/video-chain/'+q.tag+'.mp4';
q.which=src=>String(src).replaceAll('\\','/').endsWith('source.mp4')?'source':'output';
q.bytes=src=>new TextEncoder().encode(q.which(src)==='source'?'original-video-bytes-'+q.sourceVersion:'output-video-bytes');
q.sha=src=>createHash('sha256').update(q.bytes(src)).digest('hex');
const audioDecoder=class{constructor(_channels,_length,rate){this.rate=rate;}async decodeAudioData(buffer){const source=new TextDecoder().decode(buffer).startsWith('original-video');return{sampleRate:this.rate,numberOfChannels:2,length:4,getChannelData:channel=>Float32Array.from(channel?[.5,-.5,0,0]:[0,!source&&q.audioSwap?-.75:.25,-.25,0])};}};globalThis.OfflineAudioContext=audioDecoder;
q.probe=src=>q.which(src)==='source'?{width:480,height:270,durationSec:2,fps:24,hasAudio:true,audioMetadataVersion:1,audioStreamCount:1,audioSampleRate:48000,audioChannels:2}:{width:1280,height:720,durationSec:2,fps:24,hasAudio:q.audio,audioMetadataVersion:1,audioStreamCount:q.audio?1:0,audioSampleRate:q.audio?48000:undefined,audioChannels:q.audio?2:undefined};
function declarations(file,names){const ast=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);return ast.statements.filter(n=>ts.isFunctionDeclaration(n)?names.includes(n.name?.text):ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>names.includes(d.name.getText(ast)))).map(n=>n.getText(ast)).join('\n');}
const localPath=ts.transpileModule(declarations('src/core/services/assetFiles.ts',['localAssetPath']),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const mock={
 board:`const q=globalThis.__p19VideoChain;export const useBoard={getState:()=>q.board};`,
 assets:`const q=globalThis.__p19VideoChain;export const useAssets={getState:()=>({items:q.assets,collect:async input=>{const a={...input,id:'asset-'+q.tag,path:q.outPath(),createdAt:2};q.assets.push(a);return a;}})};`,
 image:`export const imageDims=async()=>null;`,
 files:localPath+`const q=globalThis.__p19VideoChain;export const fetchBytes=async src=>{q.files.push(src);return{bytes:q.bytes(src),mime:'video/mp4'}};export const assetToDataUrl=async()=> 'data:video/mp4;base64,AQID';export const assetUrl=p=>'http://asset.localhost/'+encodeURIComponent(p.replaceAll('/','\\\\'));`,
 utils:`export const isTauri=true;export const errMsg=e=>e instanceof Error?e.message:String(e);`,
 availability:`export const readAgentSeedvrAvailability=async()=>({available:globalThis.__p19VideoChain.available,reason:'本机ComfyUI离线'});`,
 settings:`export const useSettings={getState:()=>({settings:{comfy:{host:'http://127.0.0.1:8188'}}})};`,
 director:`export const useDirector={getState:()=>({mediaTool:{}})};`,
 http:`export const xfetch=async()=>({ok:true,json:async()=>({system:{ram_free:64*1024**3},devices:[{type:'cuda',vram_free:24*1024**3}]})});`,
 seedvr:`const q=globalThis.__p19VideoChain;export const checkSeedvrVideoAvailability=async()=>({ok:q.available,message:'本机ComfyUI离线',objectInfo:{}});export const readSeedvrVideoMetadata=async src=>q.probe(src);export const runSeedvrVideoUpscale=async()=>{q.submits++;return{ok:true,src:'blob:generated-video',width:1280,height:720,frames:48,framesEstimated:true,models:{dit:'3b-Q4'},durationMs:100,notices:[]}};`,
 workflow:`export const buildSeedvrVideoWorkflow=()=>({resolution:720,models:{dit:'3b-Q4'}});export const estimateSeedvrVideoResources=()=>({vramMb:8192,ramMb:4096});`,
 decode:`const q=globalThis.__p19VideoChain;export const readAgentFullVideoDecode=async path=>{q.nativeCalls.push(path);return{proof:{schemaVersion:1,requestId:'native-'+path,sha256:q.sha(path),byteLength:q.bytes(path).length,decodedFrames:q.which(path)==='source'?48:q.frames,videoScope:'all-moving',audioChecked:true,complete:true},meta:q.probe(path)}};`,
 native:`export const invoke=async(command,args)=>{if(command!=='media_probe')throw Error('禁止其他native');return globalThis.__p19VideoChain.probe(args.input)};`,
};
const runtimeNames=new Set(['derivedNodeHost.ts','derivedVideo.ts','derivedOutputHost.ts','derivedRunner.ts']);
const imports={
 '../stores/boardStore':'board','../stores/assetStore':'assets','../imageInfo':'image','../services/assetFiles':'files','../utils':'utils',
 './derivedAvailability':'availability','../stores/settingsStore':'settings','../stores/directorStore':'director','../services/http':'http','../enhanceSeedvrVideo':'seedvr','../enhanceSeedvrVideoWorkflow':'workflow','./videoDecodeHost':'decode','@tauri-apps/api/core':'native',
};
const entries=['multiStepPolicy','taskDisplayTitle','scheduler','derivedVideo','plan','derivedNodeHost','derivedQuality','derivedOutputHost','derivedLifecycle','goalPlan','goalDeliveryEvidence','goalDeliveryProtocol'];
const b=await build({stdin:{contents:entries.map(v=>`export * from './src/core/agentRuntime/${v}';`).join('\n')+"\nexport * from './src/core/canvasTask/derivedRunner';export * from './src/core/canvasTask/runnerPolicy';export * from './src/core/canvasTask/plan';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,loader:{'.md':'text'},logLevel:'silent',plugins:[{name:'只替换系统执行边界',setup(build){build.onResolve({filter:/.*/},a=>{if(runtimeNames.has(a.importer.split(/[\\/]/u).at(-1))&&imports[a.path])return{path:imports[a.path],namespace:'native-port'};});build.onLoad({filter:/.*/,namespace:'native-port'},a=>({contents:mock[a.path],loader:'js'}));}}]});
const m={exports:{}};new Function('module','exports','require',b.outputFiles[0].text)(m,m.exports,require);const api=m.exports;
const metadataCode=declarations('src/core/stores/boardStore.ts',['defaultData','outPortType','NODE_INPUTS']);const meta={exports:{}};
new Function('module','exports',ts.transpileModule(metadataCode,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(meta,meta.exports);
let id=0;
const landingCode=declarations('src/core/agentRuntime/bridge.ts',['prepareAgentNodes','validateAgentNodes','applyAgentNodes'])+'\n'+declarations('src/core/aiWire.ts',['prepareWirePlan','validateWirePlan','applyWirePlan']);
const env={agentCanvasTaskTitle:api.agentCanvasTaskTitle,agentTaskNodeKind:api.agentTaskNodeKind,isAgentMultiStage:api.isAgentMultiStage,...meta.exports,useBoard:{getState:()=>q.board},assertAgentLocalExecutionScopeLive(){},assertAgentLocalComfyPlanInputs(){},assertAgentContentTaskScope(){},readCanvasNodeOutput(){},assertPlanContext:api.assertPlanContext,agentRunModelsSignature:()=> 'models',uid:()=>String(++id),edgeClassFor:()=> 'video',wouldCycle:()=>false};
const landing={exports:{}};new Function('module','exports',...Object.keys(env),ts.transpileModule(landingCode,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(landing,landing.exports,...Object.values(env));
let checks=0;
const draft=()=>({summary:'保留原视频并放大',assumptions:[],questions:[],tasks:[{id:'up',kind:'videoEnhance',goal:'视频放大至720p',data:{resolution:720,keepAudio:true,batchSize:5},dependsOn:[],inputs:['source'],agent:'production',skills:[]}]});
function fresh(tag='pass'){
 q.tag=tag;q.sourceVersion=0;q.audioSwap=false;q.available=true;q.frames=48;q.audio=true;q.assets=[];q.submits=0;q.nativeCalls=[];q.files=[];
 const source={id:'source',type:'video',position:{x:17,y:29},data:{src:q.sourcePath,status:'done',name:'用户原片'}};
 q.board={activeId:'board',boards:{board:{}},nodes:[source],edges:[],updateData(id,patch){Object.assign(this.nodes.find(n=>n.id===id).data,patch)},insertFragment(nodes,edges){this.nodes.push(...nodes);this.edges.push(...edges)}};
 const parsed=api.validateAgentPlan(draft(),['source']);api.validateAgentPlanResources(parsed,{skills:[],comfyTemplates:[],imageNodeIds:[],videoNodeIds:['source'],seedvr:{available:true}});
 const run={schemaVersion:1,id:'run',boardId:'board',conversationId:'conv',goal:'把视频放大到720p并保留原音轨',summary:parsed.summary,mode:'autonomous',revision:1,status:'ready',applied:true,modelsSignature:'models',contextSignatures:{source:api.semanticSignature(source,[])},contentPolicy:{source:'把视频放大到720p并保留原音轨'},questions:[],assumptions:[],events:[],tasks:parsed.tasks.map(t=>({...t,nodeId:'run_'+t.id,status:'ready',attempts:[],outputAssetIds:[],quality:[]}))};
 run.goalSupervisor=api.createAgentGoalState(run.goal,'p::chat','models');run.goalSupervisor.manifestFrozen=true;
 return{run,task:run.tasks[0],original:JSON.stringify(source)};
}
async function execute(f){
 const {run,task}=f,node=q.board.nodes.find(n=>n.id===task.nodeId),signature='native-video-input';
 const policy=new api.CanvasRunnerPolicy('board',async()=>{await api.assertAgentNewDerivedAvailable(task.kind,node.data,run.goal,undefined,q.sourcePath);task.attempts.push({id:'attempt-video',status:'submitted',signature,startedAt:1});task.inputSignature=signature;});
 try{await api.runCanvasDerivedTask(task.nodeId,policy,id=>api.runAgentNewDerivedNode(id,[q.sourcePath],{assertCurrent(){},userText:run.goal}),[q.sourcePath]);}catch(error){policy.error=error;}
 return{policy,result:policy.result(),node,signature};
}
function packetContext(f){const t=f.task,a=t.attempts.at(-1);return{boardId:'board',conversationId:'conv',nodes:q.board.nodes,edges:q.board.edges,assets:q.assets,assetVersions:{},nodeSourceHashes:{},assetByteHashes:Object.fromEntries(q.assets.map(v=>[v.id,q.sha(v.path)])),reuseSourceHashes:{},taskSources:{[t.id]:{input:t.inputSignature,output:t.outputFingerprint}},runs:[f.run]};}
let f=fresh();landing.exports.validateAgentNodes(f.run);landing.exports.applyAgentNodes(f.run);assert.equal(q.board.nodes.length,2);assert.deepEqual(q.board.edges.map(e=>[e.source,e.target]),[['source','run_up']]);assert.equal(JSON.stringify(q.board.nodes[0]),f.original);checks+=3;
let e=await execute(f);assert.equal(e.result.status,'done',JSON.stringify(e.result));assert.equal(e.result.assetIds.length,1);assert.equal(e.node.data.productionReady,true,e.node.data.reportDetail);assert.equal(q.submits,1);assert.equal(q.assets[0].kind,'video');assert.equal(JSON.stringify(q.board.nodes[0]),f.original);assert(q.nativeCalls.every(p=>/^[A-Za-z]:[\\/]/u.test(p)),'实际localAssetPath必须解开Tauri asset URL再送原生');checks+=7;
const reviewed=await api.reviewAgentDerivedOutput({run:f.run,task:f.task,node:e.node,result:e.result,assets:q.assets,source:q.sourcePath,signature:e.signature,outputFingerprint:api.agentDerivedNodeOutputFingerprint(e.node.data),verify(){},signal:new AbortController().signal,readFacts:api.readAgentNewDerivedFacts});
assert(reviewed.quality.every(v=>v.passed||v.severity==='warning'),JSON.stringify(reviewed.quality));assert.equal(reviewed.derived.facts.videoFacts.sourceFrames,48);checks+=2;
Object.assign(f.task,{status:'succeeded',outputAssetIds:e.result.assetIds,outputFingerprint:reviewed.outputFingerprint,quality:reviewed.quality});Object.assign(f.task.attempts[0],{status:'done',outputFingerprint:reviewed.outputFingerprint,assetIds:e.result.assetIds,derived:reviewed.derived});q.assets[0].agentRun={runId:'run',taskId:'up',attemptId:'attempt-video'};
assert(api.agentDerivedEvidenceCurrent(f.run,f.task));api.validateAgentDerivedRecords([f.run]);checks+=2;
const inferred=api.inferAgentGoalDeliverables(f.run.goal);assert(!inferred.some(d=>d.kind==='image'),'视频放大不得冻结出图片交付要求');checks++;
const packet=api.buildAgentGoalDeliveryEvidence(f.run,packetContext(f));assert.equal(packet.candidates.length,1);assert.equal(packet.candidates[0].mediaKind,'video');assert(packet.candidates[0].currentSourceVerified);checks+=3;
const decision={action:'complete',summary:'已完成视频放大',evidenceSchemaVersion:1,evidenceFingerprint:packet.sourceFingerprint,assessments:Object.fromEntries(packet.rows.map(r=>[r.id,{candidateIds:[packet.candidates[0].id],verdict:'supported',reason:'以真实本地视频派生结果对应原要求'}]))};
const complete=api.resolveAgentGoalDeliveryEvidence(f.run,packet,packet,decision);assert(complete.ready,JSON.stringify(complete));assert(api.verifyAgentGoalCompletion(f.run,complete.coverage).ok);checks+=2;
const artifact={id:q.assets[0].id,assetId:q.assets[0].id,path:q.assets[0].path,sha256:q.sha(q.assets[0].path),runId:'run',boardId:'board',taskId:'up',attemptId:'attempt-video',attemptSignature:e.signature,sourceSignature:reviewed.outputFingerprint,kind:'video',revision:1};
const s3Input={run:f.run,task:f.task,artifacts:[artifact],criteria:[{id:'frames-audio',instruction:'放大视频保留帧数音轨',source:f.run.goal}],snapshot:'source',signal:new AbortController().signal};
const s3Ports={dataUrl:async()=> 'data:video/mp4;base64,AQID',dimensions:async()=>null,inspectDerivedVideo:(_run,task,path,signal)=>api.inspectAgentDerivedVideo(q.sourcePath,path,task.data,signal)};
const s3=await api.reviewAgentDerivedArtifacts(s3Input,s3Ports);assert.equal(s3.verdict,'PASS',JSON.stringify(s3.findings));checks++;
assert.equal((await api.reviewAgentDerivedArtifacts(s3Input,{...s3Ports,inspectDerivedVideo:undefined})).verdict,'FAIL','没有真实视频复查端口不得借图片尺寸交付');checks++;
q.frames=47;assert.equal((await api.reviewAgentDerivedArtifacts(s3Input,s3Ports)).verdict,'FAIL','保存证据后文件帧数改变仍须拦截');q.frames=48;checks++;
q.audio=false;assert.equal((await api.reviewAgentDerivedArtifacts(s3Input,s3Ports)).verdict,'FAIL','保存证据后音轨丢失仍须拦截');q.audio=true;checks++;
q.audioSwap=true;assert.equal((await api.reviewAgentDerivedArtifacts(s3Input,s3Ports)).verdict,'FAIL','音轨元数据相同但音乐内容替换仍须拦截');q.audioSwap=false;checks++;
delete globalThis.OfflineAudioContext;assert.equal((await api.reviewAgentDerivedArtifacts(s3Input,s3Ports)).verdict,'FAIL','无法解码音频内容不能只凭轨数交付');globalThis.OfflineAudioContext=audioDecoder;checks++;
q.sourceVersion=1;assert.equal((await api.reviewAgentDerivedArtifacts(s3Input,s3Ports)).verdict,'FAIL','源视频字节改变不能复用原证明');q.sourceVersion=0;checks++;
// 旧输入/新attempt或输出字节变化不能沿用旧完成。
const stale=structuredClone(f.run);stale.tasks[0].inputSignature='user-changed';assert.equal(api.agentDerivedEvidenceCurrent(stale,stale.tasks[0]),undefined);assert.equal(api.verifyAgentGoalCompletion(stale,complete.coverage).ok,false);checks+=2;
const staleCtx=packetContext(f);staleCtx.assetByteHashes[q.assets[0].id]='b'.repeat(64);const current=api.buildAgentGoalDeliveryEvidence(f.run,staleCtx);assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,packet,current,decision).ready,false);checks++;
for(const bad of ['frames','audio','audio-content']){
 f=fresh(bad);landing.exports.applyAgentNodes(f.run);if(bad==='frames')q.frames=47;else if(bad==='audio')q.audio=false;else q.audioSwap=true;e=await execute(f);assert.equal(e.result.status,'done');assert.equal(e.node.data.productionReady,false);assert.equal(e.result.assetIds.length,1);assert.match(e.node.data.agentSummary,/需要检查/);assert.equal(JSON.stringify(q.board.nodes[0]),f.original);checks+=5;
 const r=await api.reviewAgentDerivedOutput({run:f.run,task:f.task,node:e.node,result:e.result,assets:q.assets,source:q.sourcePath,signature:e.signature,outputFingerprint:api.agentDerivedNodeOutputFingerprint(e.node.data),verify(){},signal:new AbortController().signal,readFacts:api.readAgentNewDerivedFacts});assert(r.quality.some(c=>!c.passed));Object.assign(f.task,{status:'needs_review',quality:r.quality,outputAssetIds:e.result.assetIds,outputFingerprint:r.outputFingerprint});Object.assign(f.task.attempts[0],{status:'done',derived:r.derived,assetIds:e.result.assetIds,outputFingerprint:r.outputFingerprint});assert.equal(api.agentDerivedEvidenceCurrent(f.run,f.task),undefined);checks+=2;
}
f=fresh('offline');landing.exports.applyAgentNodes(f.run);q.available=false;e=await execute(f);assert.equal(e.result.status,'blocked');assert.equal(q.submits,0);assert.equal(q.assets.length,0);assert.equal(f.task.attempts.length,0);assert.equal(JSON.stringify(q.board.nodes[0]),f.original);checks+=5;

// 用实际调度器验证质量失败确实变成needs_review，并且不重跑失败的免费处理。
for(const mode of ['success','bad-frames','bad-audio-content','unavailable']){
 const fixture=fresh('scheduler-'+mode);landing.exports.applyAgentNodes(fixture.run);if(mode==='bad-frames')q.frames=47;if(mode==='bad-audio-content')q.audioSwap=true;if(mode==='unavailable')q.available=false;
 let saved={...fixture.run,limits:{maxCalls:12,maxCost:0,maxRetries:0,maxParallel:1,perModelParallel:1,timeoutMs:60000,allowUnknownCost:false},authorization:{revision:1,confirmedAt:1},createdAt:1,updatedAt:1};
 const signature='scheduler-native-input';
 const ports={get:()=>saved,change:async fn=>{saved=fn(structuredClone(saved));},inspect:async task=>({signature,resource:'local-gpu',estimatedCost:0,subscription:false,previousOutputFingerprint:api.agentDerivedNodeOutputFingerprint(q.board.nodes.find(n=>n.id===task.nodeId).data)}),execute:async(task,submit,signal)=>{
  const node=q.board.nodes.find(n=>n.id===task.nodeId),p=new api.CanvasRunnerPolicy('board',async()=>{await api.assertAgentNewDerivedAvailable(task.kind,node.data,saved.goal,signal,q.sourcePath);await submit();});
  try{await api.runCanvasDerivedTask(task.nodeId,p,id=>api.runAgentNewDerivedNode(id,[q.sourcePath],{signal,assertCurrent(){},userText:saved.goal}),[q.sourcePath]);}catch(error){p.error=error;}
  const result=p.result();if(result.status!=='done')return result;
  return api.reviewAgentDerivedOutput({run:saved,task:saved.tasks[0],node,result,assets:q.assets,source:q.sourcePath,signature,outputFingerprint:api.agentDerivedNodeOutputFingerprint(node.data),verify(){},signal,readFacts:api.readAgentNewDerivedFacts});
 }};
 await api.scheduleAgentRun(ports,new AbortController().signal);
 assert.equal(saved.tasks[0].status,mode==='success'?'succeeded':mode==='bad-frames'||mode==='bad-audio-content'?'needs_review':'blocked',JSON.stringify(saved.tasks[0]));
 assert.equal(q.submits,mode==='unavailable'?0:1);assert.equal(JSON.stringify(q.board.nodes[0]),fixture.original);checks+=3;
 if(mode==='bad-audio-content'){assert(saved.tasks[0].attempts.at(-1).derived.checks.some(c=>c.rule==='derived-video-audio'&&!c.passed));assert.equal(api.agentDerivedEvidenceCurrent(saved,saved.tasks[0]),undefined);checks+=2;}
 if(mode==='bad-frames'){assert(saved.tasks[0].attempts.at(-1).derived.checks.some(c=>c.rule==='derived-video-frames'&&!c.passed));assert.equal(api.agentDerivedEvidenceCurrent(saved,saved.tasks[0]),undefined);checks+=2;}
}
console.log(`PASS ${checks} real-module Agent video plan/node/execution/evidence/complete/S3 checks; real native/Comfy calls=0`);
