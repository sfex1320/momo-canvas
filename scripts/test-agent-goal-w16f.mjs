// W16f：实际媒体规划守卫与结构正文候选；仅隔离 Store/模型/原生文件边界。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
let network=0;globalThis.fetch=()=>{network++;throw Error('W16f 禁止网络和模型');};
const deny="()=>{throw Error('隔离测试不允许访问用户状态或模型')}",root=process.cwd().replaceAll('\\','/');
const mocks={
 store:'export const getAgentRun=()=>globalThis.__w16fRun;export const loadAgentRuns='+deny+';export const changeAgentRun='+deny+';export const useAgentRuns={getState:()=>({runs:[]})};',
 models:"export {agentFingerprint} from '"+root+"/src/core/agentRuntime/fingerprint.ts';export const inspectAgentModel=()=>{throw Error('本宿主未提供模型估价')};export const exactAgentModel="+deny+';export const agentModelsSignature='+deny+';export const agentModelRegistry=()=>[{key:"chat::local",role:"chat"}];export const agentPlanningModelContext=models=>({models});export const safeAgentText=(s,n)=>s.slice(0,n);',
 modelsSignature:'export const agentModelsSignature='+deny+';',
 agentStore:'export const useAgent={getState:()=>({conversationId:"conversation"})};',
 skillStore:'export const useSkills={getState:()=>({skills:[]})};',
 bridge:'export const agentTaskNode='+deny+';export const agentTaskSignature=(_r,t)=>t.inputSignature;export const agentTaskOutputFingerprint=(_r,t)=>t.outputFingerprint;',
 assetStore:'export const useAssets={getState:()=>({loaded:true,items:[],trash:[]})};',
 boardStore:'export const useBoard={getState:()=>({activeId:"board",loaded:true,nodes:[],edges:[]})};',
 settingsStore:'export const useSettings={getState:'+deny+'};export const resolveModelCard='+deny+';',
 comfyStore:'export const useComfy={getState:()=>({templates:[]})};',
 assetFiles:'export const localAssetPath='+deny+';export const fetchBytes='+deny+';',
};
const built=await build({stdin:{contents:['goalPlan','goalMediaScope','goalDeliveryEvidence','goalSupervisor','goalSupervisorHost','content','plan'].map(n=>"export * from './src/core/agentRuntime/"+n+"';").join('\n'),resolveDir:resolve('.')},bundle:true,platform:'node',format:'cjs',write:false,loader:{'.md':'text'},logLevel:'error',plugins:[{name:'只读规则边界',setup(b){b.onResolve({filter:/.*/},a=>{if(a.kind==='dynamic-import')return{path:a.path,external:true};const n=a.path.replaceAll('\\','/').split('/').at(-1).replace(/\.tsx?$/,'');if(mocks[n])return{path:n,namespace:'boundary'};});b.onLoad({filter:/.*/,namespace:'boundary'},a=>({contents:mocks[a.path],loader:'ts',resolveDir:resolve('.')}));}}]});
const mod={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(mod,mod.exports,require);const api=mod.exports;
let checks=0;
const kinds=api.agentPlanJsonSchema().properties.tasks.items.anyOf.map(v=>v.properties.kind.const);
for(const kind of ['svgDraw','psdExport']){assert(kinds.includes(kind),'新派生能力仍须进入媒体范围矩阵：'+kind);checks++;}
for(const [goal,questions,excluded]of [
 ['写剧本',[],[]],
 ['不要生成图片。写剧本',[],['imageGen','svgDraw','comfy','relight','multiAngle','parts','storyboard','ecomImage','charCard','creativePreset']],
 ['不要生成视频。写剧本',[],['videoGen','comfy']],
 ['不要生成图片。不要生成视频。写剧本',[],['imageGen','videoGen','comfy','enhanceLocal','vectorize','imageEdit','videoEnhance','videoDub','sceneComposite','relight','multiAngle','parts','storyboard','ecomImage','charCard','creativePreset','svgDraw']],
 ['写剧本',[{text:'限制？',answer:'不要生成图片或视频'}],['imageGen','videoGen','comfy','enhanceLocal','vectorize','imageEdit','videoEnhance','videoDub','sceneComposite','relight','multiAngle','parts','storyboard','ecomImage','charCard','creativePreset','svgDraw']],
 ['不要生成图片',[{text:'限制？',answer:'不要生成视频'}],['imageGen','videoGen','comfy','enhanceLocal','vectorize','imageEdit','videoEnhance','videoDub','sceneComposite','relight','multiAngle','parts','storyboard','ecomImage','charCard','creativePreset','svgDraw']],
 ['不要生成音频。写剧本',[],['audioGen']],
 ['不要生成图片。不要生成音频。写剧本',[],['imageGen','svgDraw','comfy','relight','multiAngle','parts','storyboard','ecomImage','charCard','creativePreset','audioGen']],
 ['不要生成视频。不要生成音频。写剧本',[],['videoGen','comfy','audioGen']],
 ['不要生成图片。不要生成视频。不要生成音频。写剧本',[],['imageGen','videoGen','comfy','enhanceLocal','vectorize','imageEdit','videoEnhance','videoDub','sceneComposite','relight','multiAngle','parts','storyboard','ecomImage','charCard','creativePreset','svgDraw','audioGen']],
 ['写剧本',[{text:'不要生成图片或视频？'}],[]],
 ['不要把图片降到1K，请生成图片和视频',[],[]],
]){
 const r={id:'scope',boardId:'board',conversationId:'conversation',goal,questions,tasks:[],events:[],applied:true,goalSupervisor:api.createAgentGoalState(goal,'chat::local','models')} ,before=structuredClone(r);
 const catalogKinds=new Set(api.agentGoalFutureTaskSchema(r,[],[]).properties.tasks.items.anyOf.map(v=>v.properties.kind.const));
 for(const kind of kinds){
  const label=JSON.stringify({goal,questions,kind}),execute=()=>api.assertAgentGoalTaskScope(r,[{kind}]);
  if(excluded.includes(kind))assert.throws(execute,/明确禁止该媒体生成/,label);else assert.doesNotThrow(execute,label);
  if(catalogKinds.has(kind))assert.doesNotThrow(execute,'目录允许 '+label);else assert.throws(execute,/明确禁止该媒体生成/,'目录排除 '+label);
  checks+=2;
 }
 for(const kind of ['enhanceLocal','vectorize']){const draft={id:'new-'+kind,goal:'处理原图',kind,data:kind==='enhanceLocal'?{target:'4k'}:{},inputs:['source'],dependsOn:[],agent:'production',skills:[]};if(excluded.includes(kind))assert.throws(()=>api.appendAgentGoalPlan(r,[draft],['source']),/明确禁止该媒体生成/);else assert.equal(api.appendAgentGoalPlan(r,[draft],['source']).at(-1).kind,kind);checks++;}
 globalThis.__w16fRun=r;const observed=api.createAgentGoalSupervisorPorts(r.id,10000).observation(r).derivedTaskKinds;
 for(const kind of ['enhanceLocal','vectorize','svgDraw','psdExport']){assert.equal(Object.hasOwn(observed,kind),!excluded.includes(kind),'观测目录 '+goal+' '+kind);checks++;}
 const defaultCatalog=api.agentGoalObservation(r).derivedTaskKinds;
 for(const kind of ['svgDraw','psdExport']){assert.equal(Object.hasOwn(defaultCatalog,kind),!excluded.includes(kind),'总控默认目录 '+goal+' '+kind);checks++;}
 const allowedDerived=kinds.some(kind=>!['prompt','note','llmText','imageGen','videoGen','comfy'].includes(kind)&&!excluded.includes(kind));
 assert.equal(Object.hasOwn(observed,'dependency'),allowedDerived);checks++;
 assert.deepEqual(r,before);checks++;
}
for(const [ban,hasProof,allowed] of [[['video'],true,true],[['video'],false,false],[['image'],true,false],[['image','video'],true,false]]){
 assert.equal(api.agentGoalMediaKindAllowed('comfy',{},new Set(ban),hasProof),allowed);checks++;
}
const noImage={goal:'不要生成图片',questions:[]};
for(const draft of [{kind:'enhanceLocal',data:{engine:'model'}},{kind:'imageEdit',data:{operation:'outpaint'}}]){
 assert.throws(()=>api.assertAgentGoalTaskScope(noImage,[draft]),/明确禁止该媒体生成/);checks++;
}
// 旧记录可缺补答列表，仍按原话筛选未来任务。
const legacy={goal:'不要生成图片'};
assert.equal(api.agentGoalFutureTaskSchema(legacy,[],[]).properties.tasks.items.anyOf.some(v=>v.properties.kind.const==='svgDraw'),false);
assert.doesNotThrow(()=>api.assertAgentGoalTaskScope(legacy,[{kind:'psdExport'}]));checks+=2;
const manifestGoal='直接绘制 SVG。复用已有图片。导出已有成果为 PSD。';
const manifestRun={goal:manifestGoal,questions:[{text:'限制？',answer:'不要生成图片。不要生成视频。不要生成音频。'}],goalSupervisor:api.createAgentGoalState(manifestGoal,'chat::local','models')};
const row=(id,kind,sourceText)=>({id,kind,sourceText,title:sourceText});
const svg=row('svg','image','直接绘制 SVG'),reused=row('reuse','image','复用已有图片'),psd=row('psd','delivery','导出已有成果为 PSD');
assert.throws(()=>api.freezeAgentGoalManifest(manifestRun,[svg]),/明确禁止/);
assert(api.freezeAgentGoalManifest(manifestRun,[reused,psd]).some(item=>item.id==='psd'));
assert.doesNotThrow(()=>api.freezeAgentGoalManifest({...manifestRun,questions:[{text:'不要生成图片？'}]},[svg]));checks+=3;
const goal='写剧本并生成3张角色参考图',r={schemaVersion:1,id:'role',boardId:'board',conversationId:'conversation',goal,revision:1,tasks:[],questions:[],goalSupervisor:api.createAgentGoalState(goal,'chat::local','model-signature')};
r.goalSupervisor.manifestFrozen=true;r.contentPolicy=api.agentContentPolicy(goal);
const t={id:'script',nodeId:'script-node',kind:'llmText',goal:'完整剧本',data:{op:'custom',customMode:'create',custom:'完整剧本'},dependsOn:[],inputs:[],status:'succeeded',inputSignature:'input',outputFingerprint:'output',outputAssetIds:[],quality:[],attempts:[]};
t.textContract=api.agentTextContract(t.goal,t.data.custom);r.tasks.push(t);
const request=api.agentTextRequest(r,t,{texts:[]});assert.equal(request.outputKind,'script');request.contractSnapshot=structuredClone(t.textContract);
const raw={artifact:'script',content:{起因:'小雨撑伞进入书店。',发展:'她找到一本旧书。',结果:'她带着旧书回家。'},references:[],environmentSoundSources:[]};
const body=api.renderAgentTextCandidate(request,raw),reviewRequest=api.agentTextReviewRequest(r.contentPolicy,t.textContract,body);reviewRequest.user=JSON.stringify({...JSON.parse(reviewRequest.user),scope:JSON.parse(request.user).scope});reviewRequest.contractSnapshot=structuredClone(t.textContract);
const a={id:'attempt',status:'done',signature:t.inputSignature,outputFingerprint:t.outputFingerprint,model:'chat::local',request,modelResponseText:JSON.stringify(raw),textOutput:body,contentReviews:[{id:'review',status:'done',model:'chat::local',request:reviewRequest,responseText:JSON.stringify({passed:true,violations:[]}),checks:[{rule:'semantic-content',passed:true,evidence:'受控正文审核'}]}]};t.attempts.push(a);
const ctx={boardId:r.boardId,conversationId:r.conversationId,nodes:[{id:t.nodeId,type:t.kind,position:{x:0,y:0},data:{...t.data,result:body}}],edges:[],assets:[],assetVersions:{},nodeSourceHashes:{},assetByteHashes:{},reuseSourceHashes:{},taskSources:{script:{input:t.inputSignature,output:t.outputFingerprint}}};
const packet=()=>api.buildAgentGoalDeliveryEvidence(r,ctx);
for(const [title,expected]of [['完整剧本/分镜正文',true],['完整剧本／分镜正文',true],['完整剧本正文',true],['角色定义/剧本',true],['角色定义/场景定义',false],['分镜正文',false],['交付说明',false],['正文内容',false]]){
 r.goalSupervisor.deliverables=[{id:'text',kind:'text',source:'original-goal',sourceText:goal,title,required:true,minCount:1}];
 const before=structuredClone(r),p=packet(),c=p.candidates.find(c=>c.kind==='creative');assert(c.currentSourceVerified);assert.equal(c.facts.textRole,'script');assert.deepEqual(p.rows[0].candidateIds,expected?[c.id]:[],title);
 const decision={action:'complete',summary:'受控逐行判断',evidenceSchemaVersion:1,evidenceFingerprint:p.sourceFingerprint,assessments:{text:{candidateIds:[c.id],verdict:'supported',reason:'受控判断，来源与角色仍由实际交付协议核验'}}};
 assert.equal(api.resolveAgentGoalDeliveryEvidence(r,p,packet(),decision).ready,expected,title);assert.deepEqual(r,before);checks+=5;
}
r.goalSupervisor.deliverables[0].title='完整剧本/分镜正文';
const p=packet(),c=p.candidates[0];assert.deepEqual(p.rows[0].candidateIds,[c.id]);
ctx.taskSources.script.input='changed';assert.deepEqual(packet().rows[0].candidateIds,[]);checks++;
ctx.taskSources.script.input=t.inputSignature;t.contentReviewPending=true;assert.equal(packet().candidates.some(c=>c.kind==='creative'),false);checks++;
assert.equal(network,0);console.log('PASS '+checks+' W16f media-scope and structured-role checks; network=0');
