// 本专项不执行多阶段收费任务；阻止新动态边界拖入未授权模型或原生模块。
function blockUncoveredMultiStage(b) {
  b.onResolve({filter:/multiStepParts(?:\.ts)?$/},()=>({path:'parts-file-check',namespace:'p19-uncovered-parts'}));
  b.onLoad({filter:/.*/,namespace:'p19-uncovered-parts'},()=>({loader:'js',contents:`export const inspectAgentPartsFile=async()=>{throw Error('本排版专项未覆盖拆件导出检查');};`}));
  b.onResolve({filter:/(?:^|[\/])multiStep(?:Human|Runner)(?:\.ts)?$/}, a=>({path:a.path.includes('multiStepHuman')?'human':'runner',namespace:'p19-uncovered-multi'}));
  b.onLoad({filter:/.*/,namespace:'p19-uncovered-multi'}, a=>({loader:'js',contents:a.path==='human'?
    `const ordinary=new Set(['prompt','note','llmText','imageGen','videoGen','comfy','enhanceLocal','vectorize','imageEdit','videoEnhance']);export const prepareAgentMultiTask=async(_id,task)=>{if(!ordinary.has(task.kind))throw Error('本专项未覆盖多阶段准备');return true;};export const answerAgentMultiQuestion=async(run,id)=>{if(String(id).startsWith('multi_')||(run.tasks??[]).some(t=>!ordinary.has(t.kind)))throw Error('本专项未覆盖多阶段人工确认');};`:
    `export const runAgentMultiNode=async()=>{throw Error('本专项未覆盖多阶段生成');};export const inspectAgentMultiOutput=async()=>{throw Error('本专项未覆盖多阶段交付检查');};export const createAgentMultiImageGenerator=()=>{throw Error('本专项未覆盖多阶段图片请求');};` }));
}
const { withAgentSignatureMock } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
const { completeAgentMockExports } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 实际生命周期Host、复用证据和布局验证器；仅模型/原生Store/文件边界隔离。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const mocks=withAgentSignatureMock({
 './store':'export const getAgentRun=()=>{throw Error("须指定fixture")};export const changeAgentRun=async()=>{};export const loadAgentRuns=async()=>{};export const useAgentRuns={getState:()=>({runs:[]})};',
 './bridge':'export const agentTaskSignature=()=>"input";export const agentTaskOutputFingerprint=()=>"output";',
 './models':'export const agentFingerprint=JSON.stringify;export const agentModelsSignature=()=>"models";export const exactAgentModel=()=>({});',
 // PSD写盘与文件复查不属于本专项；误入新分支必须失败。
 './psdExportHost': `export const inspectAgentPsdExport=()=>{throw Error("本专项未开放PSD导出、保存或文件复查")};export const executeAgentPsdExport=inspectAgentPsdExport;export const reviewAgentPsdExport=inspectAgentPsdExport;export const exportCanvasPsd=inspectAgentPsdExport;`,
 '../stores/assetStore':'export const useAssets={getState:()=>({items:[]})};',
 '../stores/boardStore':'export const useBoard={getState:()=>({activeId:"board",nodes:[]})};',
 '../stores/agentStore':'export const useAgent={getState:()=>({conversationId:"conversation"})};',
 '../services/assetFiles':completeAgentMockExports('export const fetchBytes=async()=>{throw Error("禁止真实文件读取")};export const assetToDataUrl=async()=>{throw Error("禁止真实图片读取")};',[{name:"localAssetPath",source:"export const localAssetPath=()=>{throw Error(\"隔离测试未覆盖端口：localAssetPath\")};"}]),
 '../services/llm':'export const chatStream=async()=>{throw Error("禁止真实模型")};',
 '../modelMeta':completeAgentMockExports('export const chatCaps=()=>({vision:true});',[{name:"grsaiGptRoute",source:"export {grsaiGptRoute} from "+JSON.stringify(process.cwd().replaceAll("\\","/")+"/src/core/modelMeta.ts?agent-test-real")+";"},{name:"normalizeGptImageSize",source:"export {normalizeGptImageSize} from "+JSON.stringify(process.cwd().replaceAll("\\","/")+"/src/core/modelMeta.ts?agent-test-real")+";"}]),
 '../pricing':'export const estimateCost=()=>0;export const unitPriceFor=()=>({});',
 '../imageInfo':'export const imageDims=async()=>({w:1,h:1});',
 '../services/comfy':completeAgentMockExports('export const queryComfyJob=async()=>{throw Error("禁止网络")};',[{name:"pingComfy",source:"export const pingComfy=()=>{throw Error(\"隔离测试未覆盖端口：pingComfy\")};"}]),
 './derivedVideo':'export const inspectAgentDerivedVideo=async()=>{throw Error("本测试未开放视频本地检查")};',
 // 音频/人工编辑文件检查不属于本图片Host用例；若意外调用必须失败。
 './derivedNodeHost':'export const readAgentNewDerivedFacts=async()=>{throw Error("本测试未开放音频或人工编辑文件检查")};',
 './runtime':'export const reworkAgentGoalTask=async()=>{throw Error("禁止实际返工")};export const recoverAgentComfyTask=async()=>{throw Error("禁止实际恢复")};export const withAgentGoalRunOwnership=async()=>{throw Error("禁止启动")};',
 './goalSupervisorHost':'export const continueAgentGoalSupervision=async()=>{throw Error("禁止实际总控")};',
});

const hostDir=resolve('src/core/agentRuntime'),portsByPath=new Map(Object.entries(mocks).map(([p,contents])=>[resolve(hostDir,p),contents]));
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:"export * from './src/core/agentRuntime/goalLifecycleHost.ts';export * from './src/core/agentRuntime/reusedAssetEvidence.ts';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:[{name:'仅隔离生命周期外部边界',setup(b){blockUncoveredMultiStage(b);b.onResolve({filter:/\?agent-test-real$/},a=>({path:a.path.replace(/\?agent-test-real$/,''),namespace:'file'}));b.onResolve({filter:/^\./},a=>{const path=resolve(a.resolveDir,a.path).replace(/\.tsx?$/,'');return portsByPath.has(path)?{path,namespace:'layout-boundary'}:undefined});b.onLoad({filter:/.*/,namespace:'layout-boundary'},a=>({contents:portsByPath.get(a.path),loader:'js',resolveDir:hostDir}));}}]});
const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);const api=module.exports;
const bytes=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP3UAAAAASUVORK5CYII=','base64')),url='data:image/png;base64,'+Buffer.from(bytes).toString('base64');
async function fixture(scopes=['board','board']){
 const sources=['规范排版整个画布','将整个画布的已有内容清晰分区排版'],goal='交付一张红色产品图；复用已有素材“已有红圆”到画布；'+sources.slice(0,scopes.length).join('；');
 const imageTask={id:'image',nodeId:'image-node',goal:'红色产品图',kind:'imageGen',data:{},dependsOn:[],inputs:[],status:'succeeded',quality:[],outputFingerprint:'output',outputAssetIds:['generated'],attempts:[{id:'attempt',signature:'input',status:'done',outputFingerprint:'output',assetIds:['generated'],estimatedCost:0}]},briefTask={id:'brief',nodeId:'brief-node',kind:'prompt',goal:'原目标',data:{text:goal},dependsOn:[],inputs:[],status:'succeeded',outputFingerprint:'brief',outputAssetIds:[],quality:[],attempts:[]};
 const generated={id:'generated',kind:'image',name:'红色产品图',path:'G:/isolated-fixture-generated.png',boardId:'board',agentRun:{runId:'run',taskId:'image',attemptId:'attempt'}},reused={id:'existing',kind:'image',name:'已有红圆',path:'G:/isolated-fixture-existing.png',boardId:'board',source:'import'};
 const nodes=[{id:'image-node',type:'imageGen',position:{x:0,y:0},data:{src:url}},{id:'brief-node',type:'prompt',position:{x:500,y:0},data:{text:goal}},{id:'reuse-node',type:'image',position:{x:1000,y:0},data:{src:url}}],board={activeId:'board',nodes};
 const deliverables=[{id:'full-goal',title:'原完整目标',kind:'goal',sourceText:goal,source:'original-goal',required:true},{id:'image',title:'红色产品图',kind:'image',sourceText:'一张红色产品图',source:'original-goal',minCount:1,required:true},{id:'reuse',title:'复用已有红圆',kind:'assets',sourceText:'复用已有素材“已有红圆”到画布',source:'original-goal',minCount:1,required:true},...scopes.map((scope,i)=>({id:'layout-'+i,title:sources[i],kind:'layout',sourceText:sources[i],scope,source:'original-goal',required:true})),{id:'delivery',title:'完整交付',kind:'delivery',sourceText:goal,source:'original-goal',required:true}];
 let run={schemaVersion:1,id:'run',boardId:'board',conversationId:'conversation',mode:'autonomous',goal,status:'paused',revision:1,createdAt:1,updatedAt:1,summary:'独立布局核对',assumptions:[],questions:[],events:[],applied:true,planningCalls:1,limits:{maxCalls:20,maxCost:0,maxRetries:1,maxParallel:1,perModelParallel:1,timeoutMs:600000,allowUnknownCost:false},tasks:[imageTask,briefTask],goalSupervisor:{schemaVersion:1,enabled:true,originalGoal:goal,modelKey:'local::vision',modelsSignature:'models',phase:'ready',round:2,maxRounds:16,manifestFrozen:true,autoResume:true,deliverables,coverage:[],receipts:[],toolReceipts:[],reworkCount:0,reworkedTaskIds:[],createdAt:1,updatedAt:1},goalLifecycle:api.createAgentGoalLifecycleState(true)};
 const receipt=await api.createReusedAssetReceipt(reused,nodes[2],'board','conversation',false),result={kind:'done',data:{receipt}};
 run.goalSupervisor.toolReceipts.push({id:'reuse-tool',tool:'assets.reuse',status:'intent',round:1,args:{handle:'original-issued-handle'},at:1});api.bindReusedAssetReceipt(run,'reuse-tool',result);run.goalSupervisor.toolReceipts[0]={...run.goalSupervisor.toolReceipts[0],status:'done',result};
 const layoutReceipt={schemaVersion:1,boardId:'board',scope:scopes[0],...(scopes[0]==='task'?{runId:'run'}:{}),nodePositions:nodes.map(n=>({id:n.id,...n.position}))};
 run.goalSupervisor.toolReceipts.push({id:'layout-tool',tool:'canvas.arrange',status:'done',round:2,args:{operation:'apply'},at:2,result:{kind:'done',data:{applied:true,receipt:layoutReceipt}}});
 const coverage=deliverables.map((d,i)=>d.id==='reuse'?{deliverableId:d.id,taskIds:[],toolReceiptIds:['reuse-tool'],evidence:'实际原样复用'}:{deliverableId:d.id,taskIds:d.id==='layout-1'?['brief']:['image'],...(d.kind==='layout'?{toolReceiptIds:['reuse-tool']}:{ }),evidence:'实际原作品与采用后的布局'});
 const ports={get:()=>run,change:async(id,update)=>{const before=run,next=update(structuredClone(run));api.validateAgentGoalLifecycle(next);api.assertAgentGoalLifecycleTransition(before,next);run=next;},list:()=>[run],load:async()=>{},assets:()=>[generated,reused],source:()=> 'fixed-source',readBytes:async()=>bytes,dataUrl:async()=>url,dimensions:async image=>{assert.equal(image,url);return{w:1,h:1}},reuseContext:()=>({boardId:board.activeId,conversationId:'conversation',nodes:board.nodes}),model:()=>({card:{id:'local',model:'vision',protocol:'ollama'},vision:true,estimate:0}),callChat:async(card,msgs)=>{assert.deepEqual(msgs[0].images,[url]);const req=JSON.parse(msgs[0].text);return{text:JSON.stringify({status:'PASS',findings:req.criteria.map(c=>({criterion:c.id,status:'PASS',evidence:'隔离视觉边界：实际图片为红色产品',artifactIds:['generated']}))})}},rework:async()=>{throw Error('本例不应返工')},continueGoal:async()=>{throw Error('本例不启动总控')},queryOriginal:async()=> 'unverified',recoverOriginal:async()=>{throw Error('本例不恢复网络任务')},layoutVerified:(r,layout)=>api.verifyAgentGoalLayoutReceipt(r,layout,board)};
 const signal=new AbortController().signal;return{get run(){return run},board,layoutReceipt,coverage,signal,deliver:()=>api.createAgentGoalLifecycleHost(ports).verifyAgentGoalDelivery('run',coverage,signal)};
}
let checks=0;
if(process.argv.includes('--red-membership')){const x=await fixture(['board']);x.board.nodes.push({id:'late',type:'prompt',position:{x:2000,y:0},data:{text:'排版后新节点'}});assert.equal((await x.deliver()).ok,false,'全板回执缺少当前新增节点必须失败');console.log('PASS board current membership');process.exit(0);}
let x=await fixture(),before=structuredClone(x.run.goalSupervisor.deliverables),coverageBefore=structuredClone(x.coverage),report=await x.deliver();
assert.equal(report.ok,true,'同scope board的两条原文排版要求应由一个真实全画布回执覆盖');
assert.deepEqual(x.run.goalSupervisor.deliverables,before,'不能删除/降格任一原要求');assert.deepEqual(x.coverage,coverageBefore,'各原文coverage必须保留');
assert.deepEqual([...x.run.goalLifecycle.manifest.layout.taskIds].sort(),['brief','image']);assert.deepEqual([...x.run.goalLifecycle.manifest.layout.nodeIds].sort(),['brief-node','image-node','reuse-node']);checks+=5;
x=await fixture();x.coverage.splice(x.coverage.findIndex(c=>c.deliverableId==='layout-1'),1);assert.equal((await x.deliver()).ok,false,'第二条原要求缺coverage仍阻断');checks++;
for(const scopes of [['task','task'],['board','task'],['task','board']]){x=await fixture(scopes);assert.equal((await x.deliver()).ok,false,'不合并不同task范围或混合scope：'+scopes);checks++;}
const badLayouts=[['复用节点遗漏',x=>x.layoutReceipt.nodePositions=x.layoutReceipt.nodePositions.filter(p=>p.id!=='reuse-node')],['第二要求节点遗漏',x=>x.layoutReceipt.nodePositions=x.layoutReceipt.nodePositions.filter(p=>p.id!=='brief-node')],['重复位置身份',x=>x.layoutReceipt.nodePositions.push({...x.layoutReceipt.nodePositions[0]})],['节点被移动',x=>x.board.nodes[0].position={x:3,y:0}],['节点换父组',x=>x.board.nodes[0].parentId='new-parent'],['错board',x=>x.layoutReceipt.boardId='other'],['task回执冒全板',x=>{x.layoutReceipt.scope='task';x.layoutReceipt.runId='run'}],['新增未排节点',x=>x.board.nodes.push({id:'late',type:'prompt',position:{x:2000,y:0},data:{text:'新节点'}})]];
for(const[name,mutate]of badLayouts){x=await fixture();mutate(x);assert.equal((await x.deliver()).ok,false,name);checks++;}
x=await fixture(['task']);x.layoutReceipt.nodePositions=x.layoutReceipt.nodePositions.filter(p=>p.id!=='brief-node');assert.equal((await x.deliver()).ok,true,'单task范围不因未覆盖无关节点而被误拒');checks++;
x=await fixture(['task']);x.layoutReceipt.runId='other';assert.equal((await x.deliver()).ok,false,'单task仍核原run');checks++;
x=await fixture(['board']);assert.equal((await x.deliver()).ok,true,'原单board流程保留');checks++;
console.log(`PASS ${checks}项：实际Host双board原要求覆盖、完整保留原清单/coverage、task与mixed拒绝、当前全板完整位置/身份、复用节点、单scope兼容。`);
