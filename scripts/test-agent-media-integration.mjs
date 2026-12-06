// P19 音频与人工媒体共用协议：真实登记/模型预算/证据模块，只隔离配置与原生边界。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const q=globalThis.__p19MediaIntegration={audio:true};
const mocks={
 // PSD 文件检查/写盘不属于音频协议用例；误入新分支时必须失败，不能访问真实保存链。
 psdExportHost:`export const inspectAgentPsdExport=()=>{throw Error('当前媒体链路不允许检查PSD')};export const executeAgentPsdExport=()=>{throw Error('当前媒体链路不允许导出PSD')};export const reviewAgentPsdExport=()=>{throw Error('当前媒体链路不允许读回PSD')};`,
 settings:`const q=globalThis.__p19MediaIntegration;const card={id:'sound',name:'音频服务',model:'test-tts',protocol:'openai',baseUrl:'http://invalid.local'};export const providersOfRole=r=>r==='audio'&&q.audio?[{id:'sound',name:'音频服务',models:{audio:{models:['test-tts']}}}]:[];export const flattenCard=()=>card;export const resolveModelCard=(r,k)=>{if(r!=='audio'||!q.audio||k&&k!=='sound::test-tts')throw Error('未配置模型');return card};export const useSettings={getState:()=>({settings:{models:{providers:[]},customProtocols:[],comfy:{host:''}}})};`,
 agent:`export const useAgent={getState:()=>({})};`,
 runner:`export const readCanvasNodeOutput=()=>({images:[],videos:[],audios:[],texts:[]});export const collectUpstream=readCanvasNodeOutput;export const llmTextTransform=()=>{throw Error('禁止模型')};export const runCanvasTaskNode=()=>{throw Error('测试不允许执行节点')};`,
 budget:`export const budgetGate=()=>({});`,
 pricing:`export const unitPriceFor=()=>({});export const estimateCost=()=>99;`,
};
const b=await build({stdin:{contents:["plan","models","derivedQuality","goalPlan","derivedLifecycle"].map(n=>`export * from './src/core/agentRuntime/${n}';`).join('\n'),resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,loader:{'.md':'text'},logLevel:'silent',plugins:[{name:'配置与费用边界',setup(b){b.onResolve({filter:/.*/},a=>{const name=a.path.endsWith('/psdExportHost')?'psdExportHost':a.path.endsWith('/runner')?'runner':(a.path.endsWith('/stores/settingsStore')||a.path==='./settingsStore')?'settings':a.path.endsWith('/stores/agentStore')?'agent':a.path.endsWith('/capability/budget')?'budget':a.path.endsWith('/pricing')?'pricing':undefined;if(name)return{path:name,namespace:'p19-media-config'};});b.onLoad({filter:/.*/,namespace:'p19-media-config'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
const m={exports:{}};new Function('module','exports','require',b.outputFiles[0].text)(m,m.exports,require);const api=m.exports;
const task=(kind,data={},inputs=[],dependsOn=[])=>({id:'media',goal:'生成可交付媒体',kind,data,inputs,dependsOn,agent:'production',skills:[]});
const plan=t=>({summary:'媒体处理',assumptions:[],questions:[],tasks:Array.isArray(t)?t:[t]});
const audio=api.validateAgentPlan(plan(task('audioGen',{text:'你好，世界。'})),[]);
assert.equal(audio.tasks[0].kind,'audioGen');
assert.doesNotThrow(()=>api.validateAgentPlanResources(audio,{skills:[],comfyTemplates:[],imageNodeIds:[],videoNodeIds:[],audioNodeIds:[]}));
assert.throws(()=>api.validateAgentPlan(plan(task('audioGen',{text:'你好',resultUrl:'forged'})),[]),/未授权|未开放|字段/);
assert.throws(()=>api.validateAgentPlan(plan(task('audioGen',{voice:42})),[]),/音|字段|参数/);
const upstream=task('prompt',{text:'台词'});upstream.id='words';
assert.doesNotThrow(()=>api.validateAgentPlan(plan([upstream,task('audioGen',{},[],['words'])]),[]));
const dub=api.validateAgentPlan(plan(task('videoDub',{},['clip','voice'])),['clip','voice']);
assert.doesNotThrow(()=>api.validateAgentPlanResources(dub,{skills:[],comfyTemplates:[],imageNodeIds:[],videoNodeIds:['clip'],audioNodeIds:['voice']}));
assert.throws(()=>api.validateAgentPlanResources(dub,{skills:[],comfyTemplates:[],imageNodeIds:[],videoNodeIds:['clip','voice'],audioNodeIds:[]}),/视频|音频/);
assert.throws(()=>api.validateAgentPlan(plan(task('videoDub',{},['clip'])),['clip']),/视频|音频|来源/);
assert.throws(()=>api.validateAgentPlan(plan(task('imageEdit',{operation:'mark',strokes:[]} ,['picture'])),['picture']),/参数|字段/);
const modelTask={...audio.tasks[0],nodeId:'node',status:'ready',attempts:[],quality:[],outputAssetIds:[]};
assert.equal(api.freezeAgentModel(modelTask).modelId,'sound::test-tts');
assert.equal(api.inspectAgentModel({...modelTask,data:api.freezeAgentModel(modelTask)}).estimatedCost,null,'音频未知费用不得按0或视频价格放行');
assert.equal(api.agentModelRegistry().find(c=>c.role==='audio').costEstimate.unitPrices.perAudioSec,null);
q.audio=false;
assert.doesNotThrow(()=>api.freezeAgentModel(modelTask),'未配置音频保留任务，以blocked说明下一步');
assert.throws(()=>api.inspectAgentModel(modelTask),/设置 → 模型配置里添加音频模型/);
q.audio=true;
assert.throws(()=>api.freezeAgentModel({...modelTask,data:{...modelTask.data,modelId:'wrong::tts'}}),/失效|未配置|切换/);
const sha='a'.repeat(64),signature='input',outputFingerprint='output';
const checks=['derived-output','derived-audio-decode','derived-audio-duration','derived-audio-format','derived-production','derived-inspection-bytes'].map(rule=>({rule,passed:true,evidence:'真实解码'}));
const proof={schemaVersion:1,kind:'audioGen',costClass:'paid',runId:'run',boardId:'board',taskId:'media',nodeId:'node',attemptId:'attempt',inputSignature:signature,outputFingerprint,sourceTaskIds:[],inputNodeIds:[],assets:[{assetId:'asset',kind:'audio',path:'voice.wav',sha256:sha}],checks,engine:'audioGen',facts:{audioFacts:{decoded:true,durationSec:2,format:'wav',sha256:sha,frames:96000,channels:1,sampleRate:48000}}};
const finished={...modelTask,status:'succeeded',inputSignature:signature,outputFingerprint,outputAssetIds:['asset'],quality:checks,attempts:[{id:'attempt',status:'done',startedAt:1,signature,outputFingerprint,assetIds:['asset'],derived:proof}]};
const run={id:'run',boardId:'board',revision:1,goal:'生成一段可解码的音频',tasks:[finished],questions:[],events:[]};
assert.doesNotThrow(()=>api.validateAgentDerivedRecords([run]));
assert(api.agentDerivedEvidenceCurrent(run,finished),'音频证据不伪造图片宽高');

const stale=structuredClone(run);stale.tasks[0].attempts[0].derived.checks[1].passed=false;
assert.equal(api.agentDerivedEvidenceCurrent(stale,stale.tasks[0]),undefined,'不可解码的音频不能交付');
run.goalSupervisor=api.createAgentGoalState(run.goal,'chat::configured','models');run.goalSupervisor.manifestFrozen=true;
const coverage=run.goalSupervisor.deliverables.map(d=>({deliverableId:d.id,taskIds:['media'],evidence:'实际音频文件及解码结果'}));
assert(api.inferAgentGoalDeliverables(run.goal).some(r=>r.kind==='audio'));
assert(api.verifyAgentGoalCompletion(run,coverage).ok);
const unfinished={...finished,id:'manual',kind:'imageEdit',data:{operation:'mark'},status:'waiting_approval',attempts:[],outputAssetIds:[]};
assert.equal(api.verifyAgentGoalCompletion({...run,tasks:[finished,unfinished]},coverage).ok,false,'人工步骤未完成不能借其他产物交付');
const artifact={id:'asset',assetId:'asset',path:'voice.wav',sha256:sha,attemptId:'attempt',sourceSignature:outputFingerprint,kind:'audio'};
const lifecycle={run,task:finished,artifacts:[artifact],criteria:[{id:'sound',instruction:'音频可解码',source:run.goal}],snapshot:'snapshot',signal:new AbortController().signal};
const ports={dataUrl:async()=>{throw Error('音频不应按图片解码')},dimensions:async()=>{throw Error('音频不应伪造尺寸')},inspectDerivedMedia:async()=>proof.facts};
assert.equal((await api.reviewAgentDerivedArtifacts(lifecycle,ports)).verdict,'PASS');
assert.equal((await api.reviewAgentDerivedArtifacts(lifecycle,{...ports,inspectDerivedMedia:undefined})).verdict,'FAIL');
assert.equal((await api.reviewAgentDerivedArtifacts(lifecycle,{...ports,inspectDerivedMedia:async()=>({audioFacts:{...proof.facts.audioFacts,decoded:false}})})).verdict,'FAIL');
assert.equal((await api.reviewAgentDerivedArtifacts(lifecycle,{...ports,inspectDerivedMedia:async()=>({audioFacts:{...proof.facts.audioFacts,sha256:'b'.repeat(64)}})})).verdict,'FAIL');
console.log('PASS P19 media plan/model/typed audio evidence integration; real model requests=0');
