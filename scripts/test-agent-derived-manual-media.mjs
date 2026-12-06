// 人工步骤使用真实节点状态和总控等待协议；模型、图片字节及存储边界全部离线。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const root=process.cwd(),cache=path.resolve(process.env.TEMP??'work/build-cache/p19-media');
assert(cache.replaceAll('\\','/').startsWith('G:/'),'临时文件必须在G盘');
const file='src/core/agentRuntime/manualMedia.ts';
assert(await fs.stat(file).then(()=>true,()=>false),'人工步骤必须有实际的受控等待和采用实现');
const h=globalThis.__manualMedia={nodes:[],edges:[],sizes:{},bytes:{},ui:{},changes:0};
const boundaries={
  // 本专项只验证媒体人工步骤；多阶段模块只允许确认自己没有适用任务。
  multiStepHuman:`export const answerAgentMultiQuestion=async run=>{if(run.tasks.some(t=>['parts','storyboard','ecomImage','charCard','creativePreset'].includes(t.kind)))throw Error('本媒体人工专项未开放多阶段问答');};`,

  boardStore:`export const useBoard={getState:()=>({loaded:true,activeId:'board',nodes:globalThis.__manualMedia.nodes,edges:globalThis.__manualMedia.edges,updateData:(id,patch)=>{const h=globalThis.__manualMedia,n=h.nodes.find(n=>n.id===id);if(!n)throw Error('节点缺失');h.nodes=h.nodes.map(n=>n.id===id?{...n,data:{...n.data,...patch}}:n);h.changes++;}})};`,
  uiStore:`export const useUi={getState:()=>({openMediaEdit:(nodeId,mode)=>{globalThis.__manualMedia.ui.mediaEdit={nodeId,mode};}}),setState:patch=>Object.assign(globalThis.__manualMedia.ui,patch)};`,
  assetFiles:`export const fetchBytes=async(src,guard)=>{guard?.assertCurrent();const h=globalThis.__manualMedia,bytes=h.bytes[src];if(!bytes)throw Error('文件不可读：'+src);const copy=new Uint8Array(bytes);await h.onRead?.(src);guard?.assertCurrent();return{bytes:copy};};export const assetToDataUrl=async src=>src;export const assetUrl=src=>src;`,
  imageInfo:`export const imageDims=async src=>{const h=globalThis.__manualMedia,value=h.sizes[src]??null;await h.onDims?.(src);return value;};`,
};
const bundle=await build({stdin:{contents:`export * from './${file}';export {sceneCompositeCapability} from './src/core/agentRuntime/derivedCapabilities/sceneComposite';export {markOperation} from './src/core/agentRuntime/derivedCapabilities/mark';export {normalizeScene,sceneSignature} from './src/core/sceneComposite/state';`,resolveDir:root},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent',plugins:[{name:'离线边界',setup(b){b.onResolve({filter:/.*/},a=>{const n=a.path.replaceAll('\\','/').split('/').at(-1).replace(/\.tsx?$/,'');if(boundaries[n])return{path:n,namespace:'manual-boundary'};});b.onLoad({filter:/.*/,namespace:'source-read-boundary'},()=>({contents:'export const readCanvasNodeOutput=()=>{throw Error("本人工步骤不应读取放大来源")};',loader:'ts'}));b.onLoad({filter:/.*/,namespace:'manual-boundary'},a=>({contents:boundaries[a.path],loader:'ts'}));}}]});
const mod={exports:{}};new Function('module','exports','require',bundle.outputFiles[0].text)(mod,mod.exports,require);const a=mod.exports;
const rows=[],oldFetch=globalThis.fetch;let network=0;
globalThis.fetch=()=>{network++;throw Error('禁止真实请求');};
const check=async(name,fn)=>{await fn();rows.push({name,status:'PASS'});console.log('PASS '+name);};
const img=(id,src=id)=>({id,type:'image',data:{src,status:'done'},position:{x:0,y:0}});
const make=(kind,data,inputs)=>({id:'run',boardId:'board',revision:1,goal:'人工操作后交付',mode:'autonomous',status:'paused',applied:true,questions:[],events:[],tasks:[{id:'edit',nodeId:'edit-node',goal:'人工处理',kind,data,dependsOn:[],inputs,skills:[],agent:'production',priority:50,status:'blocked',attempts:[],outputAssetIds:[],quality:[]}],goalSupervisor:{enabled:true,phase:'ready',answerHistory:[],question:undefined}});
function reset(kind,data,inputs){const run=make(kind,data,inputs);h.nodes=[...inputs.map(id=>img(id)),{id:'edit-node',type:kind,data:{...data,status:'idle'},position:{x:100,y:0}}];h.edges=inputs.map(source=>({source,target:'edit-node'}));h.ui={};h.changes=0;h.bytes={};h.sizes={};h.onRead=undefined;h.onDims=undefined;for(const id of inputs){h.bytes[id]=[id.length,1,2];h.sizes[id]={w:160,h:90};}return run;}
const prepare=async run=>{const prepared=await a.prepareAgentManualMediaQuestion(run,new AbortController().signal);assert(prepared);return prepared;};
const applyPrepared=(run,p)=>({...run,tasks:run.tasks.map(t=>t.id===p.task.id?p.task:t),goalSupervisor:{...run.goalSupervisor,phase:'waiting_user',question:p.question}});
const accepted=(run,q,answer)=>a.acceptAgentManualMediaAnswer(run,q,answer,new AbortController().signal);
try{
await check('schema只开放明确背景和人工标记，不接受Agent画迹',async()=>{
 a.sceneCompositeCapability.validate({backgroundInput:'background'});assert.throws(()=>a.sceneCompositeCapability.validate({backgroundInput:'background',quad:[[0,0]]}),/参数|字段/);
 a.markOperation.validate({operation:'mark'});assert.throws(()=>a.markOperation.validate({operation:'mark',strokes:[]}),/参数|字段/);
 assert(a.sceneCompositeCapability.purpose.includes('人工'));assert(a.markOperation.label.includes('标记'));
});
await check('标记提问后没有实际合并，点击已画好仍拒绝且不提交',async()=>{
 let run=reset('imageEdit',{operation:'mark'},['source']);const p=await prepare(run);run=applyPrepared(run,p);assert.deepEqual(p.question.options,['已画好','取消']);assert.equal(h.ui.mediaEdit.nodeId,'edit-node');
 await assert.rejects(()=>accepted(run,p.question.id,'已画好'),/标记|合并|完成/);assert.equal(run.tasks[0].attempts.length,0);assert.throws(()=>a.assertAgentManualMediaReady(run,run.tasks[0],h.nodes.at(-1)),/人工|标记|完成/);
});
await check('标记必须由实际合并记录采用，尺寸与源图一致，源图不改写',async()=>{
 let run=reset('imageEdit',{operation:'mark'},['source']);const source=structuredClone(h.nodes[0]),p=await prepare(run);run=applyPrepared(run,p);
 h.bytes.marked=[9,8,7];h.sizes.marked={w:160,h:90};h.nodes.at(-1).data.results=['marked'];h.nodes.at(-1).data.result='marked';h.nodes.at(-1).data.status='done';a.recordAgentManualMark('edit-node','source','marked','drawn');
 const next=await accepted(run,p.question.id,'已画好');assert(next);assert.equal(next.tasks[0].manualMedia.status,'completed');assert.equal(next.tasks[0].status,'pending');assert.deepEqual(h.nodes[0],source);
 a.assertAgentManualMediaReady(next,next.tasks[0],h.nodes.at(-1));const f=await a.readAgentManualMediaFacts('imageEdit','source',[{src:'marked',w:160,h:90}],h.nodes.at(-1).data);assert.equal(f.manualFacts.completed,true);assert.equal(f.manualFacts.dimensionsMatch,true);
});
await check('合成绑定明确背景，关闭自动模型，未输出/旧输出拒绝',async()=>{
 let run=reset('sceneComposite',{backgroundInput:'background'},['product','background']);const p=await prepare(run);run=applyPrepared(run,p);const n=h.nodes.at(-1);
 assert.equal(n.data.background.nodeId,'background');assert.equal(n.data.layers[0].source.nodeId,'product');assert.equal(n.data.autoAnalyze,false);assert.equal(n.data.autoPlace,false);assert.deepEqual(p.question.options,['已放好','取消']);
 await assert.rejects(()=>accepted(run,p.question.id,'已放好'),/输出|合成|完成/);
 h.bytes.composite=[4,5,6];h.sizes.composite={w:160,h:90};Object.assign(n.data,{result:'composite',status:'done',outputKey:'stale',outputSize:{width:160,height:90}});await assert.rejects(()=>accepted(run,p.question.id,'已放好'),/输出|合成|完成/);
});
await check('合成完成后验证原尺寸与新鲜签名，不以口头回答冒认交付',async()=>{
 let run=reset('sceneComposite',{backgroundInput:'background'},['product','background']);const p=await prepare(run);run=applyPrepared(run,p);const n=h.nodes.at(-1);h.bytes.composite=[4,5,6];h.sizes.composite={w:160,h:90};Object.assign(n.data,{result:'composite',status:'done',outputSize:{width:160,height:90}});n.data.outputKey=a.sceneSignature(a.normalizeScene(n.data));
 const next=await accepted(run,p.question.id,'已放好');assert.equal(next.tasks[0].manualMedia.status,'completed');a.assertAgentManualMediaReady(next,next.tasks[0],h.nodes.at(-1));
 h.sizes.composite={w:159,h:90};await assert.rejects(()=>a.readAgentManualMediaFacts('sceneComposite','background',[{src:'composite',w:159,h:90}],h.nodes.at(-1).data),/尺寸/);
});
await check('配音总要真实选择；方案中的mode不能代替用户选择',async()=>{
 let run=reset('videoDub',{mode:'replace'},['video','audio']);h.nodes[0].type='video';h.nodes[1].type='audio';const p=await prepare(run);run=applyPrepared(run,p);assert.deepEqual(p.question.options,['替换原音轨','与原音轨混音','取消']);assert.throws(()=>a.assertAgentManualMediaReady(run,run.tasks[0],h.nodes.at(-1)),/选择|人工|完成/);
 const next=await accepted(run,p.question.id,'与原音轨混音');assert.equal(next.tasks[0].data.mode,'mix');assert.equal(h.nodes.at(-1).data.mode,'mix');assert.equal(next.tasks[0].manualMedia.answer,'与原音轨混音');a.assertAgentManualMediaReady(next,next.tasks[0],h.nodes.at(-1));
});
await check('取消不可交付且不自动再问，源节点变化拒绝采用',async()=>{
 let run=reset('sceneComposite',{backgroundInput:'background'},['product','background']);const p=await prepare(run);run=applyPrepared(run,p);const next=await accepted(run,p.question.id,'取消');assert.equal(next.tasks[0].status,'canceled');assert.equal(next.tasks[0].manualMedia.status,'canceled');assert.equal(await a.prepareAgentManualMediaQuestion(next,new AbortController().signal),undefined);
 run=reset('imageEdit',{operation:'mark'},['source']);const p2=await prepare(run);run=applyPrepared(run,p2);h.nodes[0].data.src='changed';await assert.rejects(()=>accepted(run,p2.question.id,'已画好'),/来源|原图|素材/);
});
await check('异步准备时节点被不可变更新，不能覆盖用户编辑',async()=>{
 const run=reset('imageEdit',{operation:'mark'},['source']);let once=false;h.onRead=async()=>{if(!once){once=true;h.nodes=h.nodes.map(n=>n.id==='edit-node'?{...n,data:{...n.data,name:'用户新改稿'}}:n);}};
 await assert.rejects(()=>prepare(run),/节点已变化|覆盖/);assert.equal(h.nodes.at(-1).data.name,'用户新改稿');assert.equal(h.nodes.at(-1).data.agentManualMedia,undefined);
});
await check('回答核对途中同尺寸结果被替换，旧节点对象不能通过',async()=>{
 let run=reset('imageEdit',{operation:'mark'},['source']);const p=await prepare(run);run=applyPrepared(run,p);h.bytes.marked=[9,8,7];h.sizes.marked={w:160,h:90};Object.assign(h.nodes.at(-1).data,{results:['marked'],result:'marked',status:'done'});a.recordAgentManualMark('edit-node','source','marked','drawn');let once=false;
 h.onDims=async src=>{if(src==='marked'&&!once){once=true;h.nodes=h.nodes.map(n=>n.id==='edit-node'?{...n,data:{...n.data,results:['changed'],result:'changed'}}:n);}};
 await assert.rejects(()=>accepted(run,p.question.id,'已画好'),/检查期间已变化/);assert.equal(run.tasks[0].manualMedia.status,'waiting');
});
await check('交付检查途中不可变节点更新及同路径坏文件都被拒绝',async()=>{
 let run=reset('imageEdit',{operation:'mark'},['source']);const p=await prepare(run);run=applyPrepared(run,p);h.bytes.marked=[9,8,7];h.sizes.marked={w:160,h:90};Object.assign(h.nodes.at(-1).data,{results:['marked'],result:'marked',status:'done'});a.recordAgentManualMark('edit-node','source','marked','drawn');await accepted(run,p.question.id,'已画好');const data=h.nodes.at(-1).data;let once=false;
 h.onDims=async src=>{if(src==='marked'&&!once){once=true;h.nodes=h.nodes.map(n=>n.id==='edit-node'?{...n,data:{...n.data,agentSummary:'用户修改'}}:n);}};
 await assert.rejects(()=>a.readAgentManualMediaFacts('imageEdit','source',[{src:'marked',w:160,h:90}],data),/节点已变化/);
 h.onDims=undefined;h.bytes.marked=[7,7,7];await assert.rejects(()=>a.readAgentManualMediaFacts('imageEdit','source',[{src:'marked',w:160,h:90}],h.nodes.at(-1).data),/文件内容已变化/);
});
await check('同一问题允许继续标记两次合并，始终绑定原图，错源拒绝',async()=>{
 let run=reset('imageEdit',{operation:'mark'},['source']);const p=await prepare(run);run=applyPrepared(run,p);h.bytes.first=[3,4,5];h.bytes.second=[6,7,8];h.sizes.first=h.sizes.second={w:160,h:90};Object.assign(h.nodes.at(-1).data,{results:['first'],result:'first',status:'done'});a.recordAgentManualMark('edit-node','source','first','drawn-first');const firstProof=structuredClone(h.nodes.at(-1).data.agentMarkApplied);
 Object.assign(h.nodes.at(-1).data,{results:['second'],result:'second',status:'done'});a.recordAgentManualMark('edit-node','first','second','drawn-second');const proof=h.nodes.at(-1).data.agentMarkApplied;assert.equal(proof.sourceFingerprint,firstProof.sourceFingerprint);assert.notEqual(proof.outputFingerprint,firstProof.outputFingerprint);assert.equal(proof.questionId,p.question.id);
 assert.throws(()=>a.recordAgentManualMark('edit-node','foreign','another','foreign-mark'),/原图|来源|画迹/);assert.deepEqual(h.nodes.at(-1).data.agentMarkApplied,proof);const next=await accepted(run,p.question.id,'已画好');assert.equal(next.tasks[0].manualMedia.status,'completed');a.assertAgentManualMediaReady(next,next.tasks[0],h.nodes.at(-1));
});
await check('已完成人工步骤后继续手改保留新稿，并使旧交付检查失效',async()=>{
 let run=reset('imageEdit',{operation:'mark'},['source']);const p=await prepare(run);run=applyPrepared(run,p);h.bytes.first=[3,4,5];h.sizes.first={w:160,h:90};Object.assign(h.nodes.at(-1).data,{results:['first'],result:'first',status:'done'});a.recordAgentManualMark('edit-node','source','first','drawn-first');const next=await accepted(run,p.question.id,'已画好'),history=structuredClone(next.tasks[0].manualMedia);
 Object.assign(h.nodes.at(-1).data,{results:['edited'],result:'edited',status:'done'});a.recordAgentManualMark('edit-node','first','edited','user-next-edit');assert.equal(h.nodes.at(-1).data.result,'edited');assert.equal(h.nodes.at(-1).data.status,'done');assert.equal(h.nodes.at(-1).data.productionReady,false);assert.equal(h.nodes.at(-1).data.agentMarkApplied,undefined);assert.match(h.nodes.at(-1).data.agentSummary,/重新核对/);assert.deepEqual(next.tasks[0].manualMedia,history);assert.throws(()=>a.assertAgentManualMediaReady(next,next.tasks[0],h.nodes.at(-1)),/结果已变化|标记/);
});
await check('实际Host提问与回答入口完整接续，未完成保持等待，取消停止',async()=>{
 const ts=require('typescript'),hostFile=path.resolve('src/core/agentRuntime/goalSupervisorHost.ts'),source=ts.createSourceFile(hostFile,await fs.readFile(hostFile,'utf8'),ts.ScriptTarget.Latest,true),names=['createAgentGoalSupervisorPorts','answerAgentPersistentGoal'];
 const declarations=names.map(name=>{const node=source.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);assert(node,'缺少实际Host函数：'+name);return node.getText(source);}).join('\n');
 // 抽取真实函数，不复制问答实现；只替换当前Store与续接边界，不调用模型。
 boundaries.bridge='export const readCanvasNodeOutput=()=>{throw Error("人工步骤不应读取放大来源")};';
 const code=`import {agentFingerprint as preflightFingerprint} from './fingerprint';
 import {estimateAgentCallLimit,estimateAgentCostLimit} from './callLimitEstimate';
 import {agentCallLimitPending,pauseAgentCallLimit} from './callLimits';
 const lifecycleHooks={},assetHandleHost=()=>({}),getAgentRun=()=>globalThis.__manualMedia.run,useAgentRuns={getState:()=>({runs:[globalThis.__manualMedia.run]})};
 const changeAgentRun=async(id,fn)=>{const h=globalThis.__manualMedia;h.run=fn(structuredClone(h.run));};
 import {useBoard} from '../stores/boardStore';const useAgent={getState:()=>({conversationId:undefined})},assertAgentLocalExecutionScopeLive=()=>{},agentGoalReworkEligible=()=>false;
 const continueAgentGoalSupervision=async()=>{globalThis.__manualMedia.resumed=(globalThis.__manualMedia.resumed??0)+1;};
 ${declarations}`;
 // 预估和次数守卫仍用真实纯实现；只隔离预估器读取的模型/设置端口，避免加载整棵执行图。
 const callLimitReadPorts={models:'export const inspectAgentModel=()=>{throw Error("人工步骤专项未提供模型估价")};export const exactAgentModel=()=>{throw Error("人工步骤专项未提供生图模型配置")};',settingsStore:'export const useSettings={getState:()=>({settings:{customProtocols:[]}})};'};
 const compiled=await build({stdin:{contents:code,resolveDir:path.dirname(hostFile),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent',plugins:[{name:'实际Host离线边界',setup(b){b.onResolve({filter:/.*/},arg=>{const n=arg.path.replaceAll('\\','/').split('/').at(-1).replace(/\.tsx?$/,'');if(path.basename(arg.importer)==='callLimitEstimate.ts'&&Object.hasOwn(callLimitReadPorts,n))return{path:n,namespace:'manual-limit-read'};if(n==='runtime')return{path:n,namespace:'runtime-boundary'};if(boundaries[n])return{path:n,namespace:'manual-boundary'};});b.onLoad({filter:/.*/,namespace:'manual-limit-read'},arg=>({contents:callLimitReadPorts[arg.path],loader:'js'}));b.onLoad({filter:/.*/,namespace:'manual-boundary'},arg=>({contents:boundaries[arg.path],loader:'ts'}));b.onLoad({filter:/.*/,namespace:'runtime-boundary'},()=>({contents:'export const startAgentGoalBatch=()=>{throw Error("禁止生成")};export const appendAgentGoalTasks=()=>{throw Error("禁止生成")};export const reworkAgentGoalTask=()=>{throw Error("禁止生成")};',loader:'ts'}));}}]});
 const m={exports:{}};new Function('module','exports','require',compiled.outputFiles[0].text)(m,m.exports,require);const host=m.exports;
 h.run=reset('sceneComposite',{backgroundInput:'background'},['product','background']);h.resumed=0;const ports=host.createAgentGoalSupervisorPorts('run',10000);await ports.beforeDecision(h.run,new AbortController().signal);const question=h.run.goalSupervisor.question;
 assert.equal(h.run.goalSupervisor.phase,'waiting_user');assert.equal(h.run.tasks[0].status,'waiting_approval');await assert.rejects(()=>host.answerAgentPersistentGoal('run',question.id,'已放好'),/输出|完成/);assert.equal(h.run.goalSupervisor.phase,'waiting_user');assert.equal(h.resumed,0);
 const node=h.nodes.at(-1);h.bytes.composite=[4,5,6];h.sizes.composite={w:160,h:90};Object.assign(node.data,{result:'composite',status:'done',outputSize:{width:160,height:90}});node.data.outputKey=a.sceneSignature(a.normalizeScene(node.data));await host.answerAgentPersistentGoal('run',question.id,'已放好');
 assert.equal(h.run.goalSupervisor.phase,'ready');assert.equal(h.run.tasks[0].status,'pending');assert.equal(h.run.goalSupervisor.answerHistory.at(-1).answer,'已放好');assert.equal(h.resumed,1);a.assertAgentManualMediaReady(h.run,h.run.tasks[0],h.nodes.at(-1));
 h.run=reset('videoDub',{},['video','audio']);h.nodes[0].type='video';h.nodes[1].type='audio';const cancelPorts=host.createAgentGoalSupervisorPorts('run',10000);await cancelPorts.beforeDecision(h.run,new AbortController().signal);await host.answerAgentPersistentGoal('run',h.run.goalSupervisor.question.id,'取消');assert.equal(h.run.goalSupervisor.phase,'stopped');assert.equal(h.run.tasks[0].status,'canceled');assert.equal(h.run.goalSupervisor.autoResume,false);
});
assert.equal(network,0);const out=path.resolve(process.env.MOMO_QA_EVIDENCE??'docs/qa/p19/media/manual');await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,'manual-summary.json'),JSON.stringify({exitCode:0,rows,network},null,2));
}finally{globalThis.fetch=oldFetch;delete globalThis.__manualMedia;}
