import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const dir=await mkdtemp(join(tmpdir(),'momo-scene-runtime-'));
const test={ state:null, listeners:[], calls:[], geometry:[], deferred:[], writes:[], renders:[], fusions:[], errors:[], vision:true, tasks:new Map() };
globalThis.__sceneRuntimeTest=test;
const n=(id,data)=>({id,type:'sceneComposite',data,position:{x:0,y:0}});
const image=(id,src)=>({id,type:'image',data:{src},position:{x:0,y:0}});
const state=(nodes,edges=[])=>{test.state={activeId:'b1',boards:{b1:{nodes,edges},b2:{nodes:[],edges:[]}},nodes,edges,updateData(id,patch){const item=this.nodes.find(x=>x.id===id);if(item){item.data={...item.data,...patch};test.writes.push({board:this.activeId,id,patch});}test.listeners.forEach(fn=>fn(this));},insertFragment(){}};};
const emit=()=>test.listeners.forEach(fn=>fn(test.state));
const tick=()=>new Promise(r=>setTimeout(r,0));
try {
  const mocks={
    '../services/posterLocal':`export const calibrateScenePlanes=(src,regions,signal)=>new Promise(resolve=>globalThis.__sceneRuntimeTest.geometry.push({src,regions,signal,resolve}));`,
    '../stores/boardStore':`export const useBoard={getState:()=>globalThis.__sceneRuntimeTest.state,subscribe:f=>{globalThis.__sceneRuntimeTest.listeners.push(f);return()=>{}}};export const defaultData=()=>({});`,
    '../stores/settingsStore':`export const resolveModelCard=(_role,key)=>({id:'m',model:key||'vision',protocol:'openai',baseUrl:'x'});export const useSettings={getState:()=>({settings:{save:{}}})};`,
    '../stores/assetStore':`export const useAssets={getState:()=>({collect:async()=>null})};`,
    '../stores/usageStore':`export const useUsage={getState:()=>({record(){}})};`,
    '../stores/uiStore':`export const pushError=(a,b)=>globalThis.__sceneRuntimeTest.errors.push([a,b]);export const toast=()=>{};`,
    '../modelMeta':`export const chatCaps=()=>({vision:globalThis.__sceneRuntimeTest.vision});`,
    '../services/llm':`export const chatStream=(card,msgs,opts)=>{const t=globalThis.__sceneRuntimeTest;if(msgs[0].text.startsWith('复核最终合成图'))return Promise.resolve({text:JSON.stringify({prompt:'主体位于画面中部，与背景的光照和接触阴影自然融合。'})});return new Promise((resolve,reject)=>{t.calls.push({card,msgs,signal:opts.signal,resolve,reject});});};`,
    '../imageGeneration':`export const generateImage=(card,req)=>new Promise((resolve,reject)=>globalThis.__sceneRuntimeTest.fusions.push({card,req,resolve,reject}));`,
    '../services/assetFiles':`export const assetUrl=s=>s;export const fetchBytes=async(src)=>src==='binary-png'?{bytes:new Uint8Array([137,80,78,71,13,10,26,10]),mime:'application/octet-stream'}:{bytes:new TextEncoder().encode(src),mime:'image/png'};export const sniffExt=b=>b[0]===137?'png':null;export const mimeFromExt=e=>'image/'+e;export const storeAssetFile=async()=>({path:'x'});`,
    '../services/customProto':`export const resolveCustomProto=async()=>({submit:{url:'',body:'{{images}}'}});`,
    '../services/imageSaver':`export const saveImageAs=async()=>{};`,
    '../imageInfo':`export const imageDims=async()=>({w:1000,h:1000});`,
    '../capability/budget':`export const budgetGate=()=>({block:false,confirm:false});`,
    '../pricing':`export const estimateCost=()=>0;`,
    '../runControl':`const tasks=globalThis.__sceneRuntimeTest.tasks;export const acquireSlot=async()=>()=>{};export const abortNode=id=>tasks.get(id)?.abort();export const beginTask=id=>{tasks.get(id)?.abort();const c=new AbortController();tasks.set(id,c);return c.signal};export const endTask=id=>tasks.delete(id);export const isAbortError=e=>e?.name==='AbortError'||/已取消/.test(String(e));export const taskSignal=id=>tasks.get(id)?.signal;`,
    '../errorText':`export const compactError=e=>String(e);`,
    '../utils':`export const errMsg=e=>String(e?.message||e);export const fileToDataUrl=async()=>'';export let isTauri=false;export const setDesktop=()=>{isTauri=true};export const parseJsonLoose=JSON.parse;export const uid=()=>'';`,
    './render':`export const renderScene=async(data)=>{const t=globalThis.__sceneRuntimeTest;return new Promise(resolve=>t.renders.push({data,resolve}));};`,
    './refinement':`export const refineSceneRegionsPixels=async(src,regions)=>({regions,warnings:[]});export const sceneRegionCrop=async src=>({src,toOriginal:p=>p});export const refineSceneRegionPixels=async(src,r)=>({...r,refinement:'测试像素边界',visibilityMask:'mask'});`,
  };
  const result=await build({stdin:{contents:'export {setDesktop} from "../utils"; export * from "./src/core/sceneComposite/runtime"; export {sceneSignature} from "./src/core/sceneComposite/state"; export * from "./src/core/sceneComposite/modelImages"; export {parseScenePlacement} from "./src/core/sceneComposite/analysis";',resolveDir:resolve('.')},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'io-mock',setup(b){b.onResolve({filter:/.*/},a=>mocks[a.path]?{path:a.path,namespace:'mock'}:undefined);b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
  const file=join(dir,'runtime.cjs');await writeFile(file,result.outputFiles[0].contents);
  const rt=require(file);
  assert.throws(()=>rt.assertSceneImageCapacity('gemini',15),/14/);
  assert.throws(()=>rt.assertSceneImageCapacity('openai',17),/16/);
  assert.throws(()=>rt.assertSceneImageCapacity('custom:test',2,'{{image}}'),/1/);
  assert.throws(()=>rt.assertSceneImageCapacity('custom:test',3,'{{image}} {{image2}}'),/2/);
  rt.assertSceneImageCapacity('custom:test',3,'{{images}}');
  assert.throws(()=>rt.parseScenePlacement({mode:'free'},[]),/缺少位置/);
  assert.throws(()=>rt.parseScenePlacement({mode:'plane',regionId:'missing'},[]),/匹配/);
  const actualData=await rt.sceneModelImage('http://asset.localhost/local.png',new AbortController().signal);
  assert.equal(atob(actualData.split(',')[1]),'http://asset.localhost/local.png');
  assert.match(await rt.sceneModelImage('binary-png',new AbortController().signal),/^data:image\/png;base64,/);
  const cancelledRead=new AbortController();cancelledRead.abort();
  await assert.rejects(rt.sceneModelImage('local',cancelledRead.signal),{name:'AbortError'});
  const empty={schemaVersion:1,status:'idle',autoAnalyze:true,autoPlace:true,layers:[],regions:[],promptExtra:''};
  state([n('s',{...empty})]);
  rt.patchScene('s',{background:{src:'first',label:'首图'}});
  assert.equal(test.state.nodes[0].data.needsCalibration,false,'首次导入不应要求校准');
  
  state([n('s',{...empty}),image('bg','old')],[{source:'bg',target:'s'}]);
  rt.syncSceneInputs('s');
  const first=rt.analyzeScene('s');await tick();
  assert.equal(test.calls.length,1);
  test.state.nodes.find(x=>x.id==='bg').data.src='new';emit();
  rt.syncSceneInputs('s');
  assert.equal(test.state.nodes[0].data.needsCalibration,true);
  assert.equal(test.state.nodes[0].data.analysisStatus,'idle');
  const second=rt.analyzeScene('s');await tick();
  assert.equal(test.calls.length,2,'新源应立即发起分析');
  test.calls[1].resolve({text:JSON.stringify({summary:'新',regions:[{id:'r',name:'新路',semantic:'路',polygon:[[0,0],[1,0],[1,1]],holes:[]}]})});await second;
  test.calls[0].resolve({text:JSON.stringify({summary:'旧',regions:[{id:'old',name:'旧路',semantic:'路',polygon:[[0,0],[1,0],[1,1]],holes:[]}]})});await first;
  assert.equal(test.state.nodes[0].data.analysis.summary,'新','旧回包不可覆盖新源');
  
  // R1：仅切换可见画布不取消原任务；源版本未变时继续发布原画布。
  const third=rt.analyzeScene('s',true);await tick();
  test.state.activeId='b2';emit();test.state.activeId='b1';emit();
  test.calls[2].resolve({text:JSON.stringify({summary:'穿越',regions:[{id:'x',name:'穿越',semantic:'路',polygon:[[0,0],[1,0],[1,1]],holes:[]}]})});await third;
  assert.equal(test.state.nodes[0].data.analysis.summary,'穿越');
  
  // 删除再恢复同 id，旧请求不能写入新节点。
  const fourth=rt.analyzeScene('s',true);await tick();
  const replacement=n('s',{...empty,background:{src:'new',label:'新'}});
  test.state.nodes=test.state.nodes.filter(x=>x.id!=='s');emit();test.state.nodes.push(replacement);emit();
  test.calls[3].resolve({text:JSON.stringify({summary:'幽灵',regions:[{id:'x',name:'幽灵',semantic:'路',polygon:[[0,0],[1,0],[1,1]],holes:[]}]})});await fourth;
  assert.equal(replacement.data.analysis,undefined);
  
  // 分析期间旧输出不可导出；取消后的状态须恢复。
  const drawable={...empty,background:{src:'bg',label:'背景'},layers:[{id:'l',name:'素材',source:{src:'d',label:'素材'},hidden:false,quad:[[0,0],[1,0],[1,1],[0,1]],path:[],mode:'free',opacity:1,blend:'normal',fill:'contain',repeat:[1,1],offset:[0,0],flipX:false,flipY:false,crop:[0,0,1,1],brightness:1,temperature:0,feather:0,strokes:[]}],result:'old',status:'done'};
  drawable.outputKey=rt.sceneSignature(drawable);
  state([n('s',drawable)]);
  const pending=rt.analyzeScene('s',true);await tick();
  await rt.saveSceneOutput('s');
  assert.equal(test.renders.length,0,'分析中不可渲染旧位置');
  assert.match(test.errors.at(-1)?.[1]||'',/识别中/);
  rt.stopScene('s');await tick();
  assert.notEqual(test.state.nodes[0].data.analysisStatus,'running','取消后不能卡在运行中');
  const retry=rt.analyzeScene('s',true);await tick();
  assert.equal(test.calls.length,6,'取消后同源可立即重试');
  rt.stopScene('s');
  test.calls[4].resolve({text:'{}'});test.calls[5].resolve({text:'{}'});await Promise.all([pending,retry]);
  
  // 真实合成 IO 迟到：改源后不能把旧像素发布为新结果。
  state([n('s',{...drawable,autoAnalyze:false,status:'idle',result:undefined,outputKey:undefined})]);
  const renderPending=rt.runSceneComposite('s');await tick();
  assert.equal(test.renders.length,1);
  rt.patchScene('s',{background:{src:'different',label:'新背景'}});
  test.renders[0].resolve({src:'late-pixels',width:100,height:100});await renderPending;
  assert.notEqual(test.state.nodes[0].data.result,'late-pixels');
  assert.notEqual(test.state.nodes[0].data.status,'running');

  // 运行画布时必须先完成真实的背景识别与素材摆放，再进入像素渲染。
  state([n('s',{...drawable,status:'idle',result:undefined,outputKey:undefined,analysis:undefined,analysisAttempt:undefined,analysisStatus:'idle'})]);
  const callsBefore=test.calls.length, rendersBefore=test.renders.length;
  const sequenced=rt.runSceneComposite('s');await tick();
  assert.equal(test.calls.length,callsBefore+1,'应先请求背景识别');
  assert.equal(test.renders.length,rendersBefore,'背景识别未完成前不能渲染');
  test.calls[callsBefore].resolve({text:JSON.stringify({summary:'路面',regions:[{id:'road',name:'路面',semantic:'道路',polygon:[[0,0],[1,0],[1,1]],holes:[]}]})});await tick();
  assert.equal(test.calls.length,callsBefore+2,'应继续识别素材位置');
  assert.equal(test.renders.length,rendersBefore);
  test.calls[callsBefore+1].resolve({text:JSON.stringify({name:'素材',mode:'free',quad:[[0.1,0.1],[0.4,0.1],[0.4,0.4],[0.1,0.4]]})});await tick();
  assert.equal(test.renders.length,rendersBefore+1,'完成摆放后才渲染');
  test.renders[rendersBefore].resolve({src:'composited',width:100,height:100});await sequenced;
  assert.equal(test.state.nodes[0].data.result,'composited');

  // 无视觉模型时默认位置不能偷偷输出，明确手工摆放后可继续。
  test.vision=false;
  state([n('s',{...drawable,status:'idle',result:undefined,outputKey:undefined,analysisStatus:'idle',layers:drawable.layers.map(l=>({...l,manual:false}))})]);
  const blockedCount=test.renders.length;
  await rt.runSceneComposite('s');
  assert.equal(test.renders.length,blockedCount);
  assert.match(test.state.nodes[0].data.error||'',/手工|视觉/);
  test.state.nodes[0].data.layers[0].manual=true;
  const manual=rt.runSceneComposite('s');await tick();
  assert.equal(test.renders.length,blockedCount+1);
  test.renders[blockedCount].resolve({src:'manual',width:100,height:100});await manual;
  assert.equal(test.state.nodes[0].data.result,'manual');

  test.vision=true;
  state([n('s',{...drawable,background:{src:'old-bg',label:'背景',nodeId:'bg',slot:'main'},inputsBound:true,
    status:'idle',result:undefined,outputKey:undefined,analysis:undefined,analysisAttempt:undefined,analysisStatus:'idle'}),image('bg','old-bg')],[{source:'bg',target:'s'}]);
  const beforeChangeCalls=test.calls.length, beforeChangeRenders=test.renders.length;
  const changing=rt.runSceneComposite('s');await tick();
  assert.equal(test.calls.length,beforeChangeCalls+1);
  test.state.nodes.find(x=>x.id==='bg').data.src='new-bg';emit();rt.syncSceneInputs('s');
  test.calls[beforeChangeCalls].resolve({text:JSON.stringify({summary:'旧',regions:[{id:'r',name:'旧',semantic:'路',polygon:[[0,0],[1,0],[1,1]],holes:[]}]})});
  await changing;
  assert.equal(test.renders.length,beforeChangeRenders,'等待识别时换源，旧任务不能进入渲染');
  // 多背景先融合，按原顺序发送全部背景；同源复用，失败不自动反复提交。
  const multi={...empty,background:{src:'photo-a',label:'客厅'},extraBackgrounds:[{src:'photo-b',label:'阳台'}],backgroundMode:'fusion',autoAnalyze:false};
  state([n('s',multi)]);
  const fused=rt.fuseSceneBackground('s');await tick();
  assert.deepEqual(test.fusions.at(-1).req.refImages,['photo-a','photo-b'].map(s=>'data:image/png;base64,'+btoa(s)), '本地地址必须转真实图片数据');
  assert.equal(test.fusions.at(-1).req.operation,'edit');
  test.fusions.at(-1).resolve(['joined-scene']);await fused;
  assert.equal(test.state.nodes[0].data.fusedBackground.src,'joined-scene');
  assert.equal(test.state.nodes[0].data.fusionStatus,'done');
  const fusedCount=test.fusions.length;await rt.fuseSceneBackground('s');
  assert.equal(test.fusions.length,fusedCount,'同源复用融合背景');
  // 上游背景精修使融合结果失效，旧任务返回也不得采用。
  rt.patchScene('s',{extraBackgrounds:[{src:'photo-refined',label:'阳台'}]});
  const staleFusion=rt.fuseSceneBackground('s');await tick();
  const oldFusion=test.fusions.at(-1);
  rt.patchScene('s',{extraBackgrounds:[{src:'photo-final',label:'阳台'}]});
  assert.equal(oldFusion.req.signal.aborted,true);
  oldFusion.resolve(['stale-fusion']);await staleFusion;
  assert.notEqual(test.state.nodes[0].data.fusedBackground?.src,'stale-fusion');
  const failedFusion=rt.fuseSceneBackground('s');await tick();test.fusions.at(-1).reject(new Error('模型故障'));await failedFusion;
  const failedCount=test.fusions.length;await rt.fuseSceneBackground('s');
  assert.equal(test.fusions.length,failedCount,'失败不自动循环付费');
  const noOutput=test.renders.length;await rt.runSceneComposite('s');
  assert.equal(test.renders.length,noOutput,'融合失败不能静默导出临时拼图');
  const retryFusion=rt.fuseSceneBackground('s',true);await tick();test.fusions.at(-1).resolve(['fresh-fusion']);await retryFusion;
  const fusionOnly=rt.runSceneComposite('s');await tick();
  assert.equal(test.renders.length,noOutput+1,'没有产品也允许多背景输出');
  test.renders.at(-1).resolve({src:'fusion-output',width:1000,height:1000});await fusionOnly;
  assert.equal(test.state.nodes[0].data.result,'fusion-output');
  // 名称和显隐不是用户摆放，不应误锁默认位置。
  state([n('s',{...drawable,layers:drawable.layers.map(l=>({...l,manual:false}))})]);
  rt.patchScene('s',{layers:test.state.nodes[0].data.layers.map(l=>({...l,name:'自定义名字',hidden:true}))});
  assert.equal(test.state.nodes[0].data.layers[0].manual,false);

  // 连续多个产品使用统一背景并把已摆好的位置交给后续产品。
  state([n('s',{...drawable,status:'idle',result:undefined,outputKey:undefined,analysis:undefined,analysisAttempt:undefined,
    layers:[{...drawable.layers[0],id:'p1',manual:false},{...drawable.layers[0],id:'p2',source:{src:'second-product',label:'第二产品'},manual:false}]})]);
  const multiCalls=test.calls.length, multiRender=test.renders.length;
  const products=rt.runSceneComposite('s');await tick();
  test.calls[multiCalls].resolve({text:JSON.stringify({summary:'室内',regions:[{id:'wall',name:'墙',semantic:'墙面',polygon:[[0,0],[1,0],[1,1],[0,1]],quad:[[0,0],[1,0],[1,1],[0,1]],holes:[]}]})});await tick();
  const cutout=[[.1,.1],[.9,.1],[.9,.9],[.1,.9]];
  test.calls[multiCalls+1].resolve({text:JSON.stringify({name:'产品一',mode:'free',quad:[[.1,.2],[.4,.2],[.4,.7],[.1,.7]],sourcePolygon:cutout})});await tick();
  assert.match(test.calls[multiCalls+2].msgs[0].text,/已安排的其他产品：.*quad/,'后续产品必须获知已占位置');
  assert.equal(test.state.nodes[0].data.layers[0].name,drawable.layers[0].name,'智能识别不覆盖用户素材名称');
  test.calls[multiCalls+2].resolve({text:JSON.stringify({name:'产品二',mode:'plane',regionId:'wall',quad:[[.1,.2],[.9,.2],[.9,.8],[.1,.8]],fill:'repeat',repeat:[3,2],blend:'multiply'})});await tick();
  assert.deepEqual(test.renders[multiRender].data.layers[0].sourcePolygon,cutout);
  assert.equal(test.renders[multiRender].data.layers[1].fill,'repeat');
  assert.deepEqual(test.renders[multiRender].data.layers[1].repeat,[3,2]);
  assert.deepEqual(test.renders[multiRender].data.layers[1].quad,[[0,0],[1,0],[1,1],[0,1]],'已绑定平面使用校准棱线，摆放模型的粗框不能覆盖它');
  test.renders[multiRender].resolve({src:'products',width:1000,height:1000});await products;
  // 标题栏 abortNode(id) 的真实语义：停止父任务后不能提交下一次产品请求。
  state([n('s',{...drawable,status:'idle',result:undefined,outputKey:undefined,analysis:undefined,analysisAttempt:undefined,analysisStatus:'idle'})]);
  const cancelCalls=test.calls.length, cancelRenders=test.renders.length;
  const cancelFlow=rt.runSceneComposite('s');await tick();
  test.tasks.get('s').abort();
  assert.equal(test.calls[cancelCalls].signal.aborted,true);
  test.calls[cancelCalls].resolve({text:JSON.stringify({summary:'迟到',regions:[{id:'wall',name:'墙',semantic:'墙',polygon:[[0,0],[1,0],[1,1]],holes:[]}]})});await cancelFlow;
  assert.equal(test.calls.length,cancelCalls+1);assert.equal(test.renders.length,cancelRenders);
  state([n('s',multi)]);
  const cancelFusionFlow=rt.runSceneComposite('s');await tick();const activeFusion=test.fusions.at(-1);
  test.tasks.get('s').abort();assert.equal(activeFusion.req.signal.aborted,true);
  activeFusion.resolve(['ignored-fusion']);await cancelFusionFlow;
  assert.notEqual(test.state.nodes[0].data.fusedBackground?.src,'ignored-fusion');
  // 输出复用已经自动启动的识别任务时，父取消也必须掐掉子请求。
  state([n('s',{...drawable,status:'idle',result:undefined,outputKey:undefined,analysis:undefined,analysisAttempt:undefined,analysisStatus:'idle'})]);
  const auto=rt.analyzeScene('s');await tick();const autoRequest=test.calls.at(-1);
  const reuse=rt.runSceneComposite('s');await tick();test.tasks.get('s').abort();
  assert.equal(autoRequest.signal.aborted,true);
  autoRequest.resolve({text:'{}'});await Promise.all([auto,reuse]);
  const rq=[[.1,.1],[.8,.1],[.8,.7],[.1,.7]],rr={id:'target',name:'目标面',semantic:'墙',polygon:rq,quad:rq,holes:[],manual:true};
  state([n('s',{...drawable,regions:[rr,{...rr,id:'other',name:'其它面'}]})]);
  const layerBefore=test.state.nodes[0].data.layers.map(l=>({id:l.id,source:l.source,quad:l.quad,mode:l.mode}));
  const refine=rt.refineSceneSurface('s','target');await tick();
  const refineRequest=test.calls.at(-1);
  rt.patchScene('s',{regions:test.state.nodes[0].data.regions.map(r=>r.id==='target'?{...r,name:'人工改名'}:r)});
  refineRequest.resolve({text:JSON.stringify({regions:[{...rr,id:'returned',name:'模型名'}]})});await refine;
  assert.equal(test.state.nodes[0].data.regions[0].name,'人工改名','单面识别迟到不能覆盖人工编辑');
  assert.equal(test.state.nodes[0].data.regions[0].visibilityMask,undefined);
  const accepted=rt.refineSceneSurface('s','target');await tick();test.calls.at(-1).resolve({text:JSON.stringify({regions:[rr]})});await accepted;
  assert.equal(test.state.nodes[0].data.regions[0].visibilityMask,'mask');
  assert.equal(test.state.nodes[0].data.regions[0].name,'人工改名','模型不覆盖名称');
  assert.equal(test.state.nodes[0].data.regions[1].visibilityMask,undefined,'单面校准只更改目标蒙版');
  assert.deepEqual(test.state.nodes[0].data.layers.map(l=>({id:l.id,source:l.source,quad:l.quad,mode:l.mode})),layerBefore,'不重排其它产品');
  state([n('s',{...drawable,autoPlace:false,autoAnalyze:true,analysisStatus:'error',analysisError:'未返回有效区域',needsCalibration:true})]);
  const freeCallsBefore=test.calls.length,freeRendersBefore=test.renders.length;
  const free=rt.runSceneComposite('s');await tick();
  assert.equal(test.calls.length,freeCallsBefore,'自由合成不被动调用摆放模型');
  assert.equal(test.renders.length,freeRendersBefore+1,'识别失败不阻断自由输出');
  test.renders.at(-1).resolve({src:'free-composite',width:1000,height:1000});await free;
  assert.equal(test.state.nodes[0].data.result,'free-composite');
  assert.match(test.state.nodes[0].data.outputPrompt,/主体位于画面中部/,'最终图的视觉描述与几何说明一起输出');
  assert.equal(test.state.nodes[0].data.outputDescriptionWarning,undefined);
  // 两个模型逐次检查同一图，第二模型失败不抹掉首轮有效面。
  const crossData={...drawable,autoPlace:false,modelId:'primary',calibrationModelId:'reviewer',analysis:undefined,analysisAttempt:undefined,regions:[]};
  state([n('s',crossData)]);
  const crossRun=rt.analyzeScene('s',true);await tick();const firstCall=test.calls.at(-1);
  firstCall.resolve({text:JSON.stringify({regions:[{...rr,manual:false}]})});await tick();
  const secondCall=test.calls.at(-1);assert.equal(secondCall.card.model,'reviewer');assert.deepEqual(secondCall.msgs[0].images,firstCall.msgs[0].images,'复核必须发送同一张真实背景');
  secondCall.resolve({text:JSON.stringify({regions:[{...rr,quad:[[.1,-.1],[.8,-.2],[.8,.7],[.1,.6]]}]})});await crossRun;
  assert.equal(test.state.nodes[0].data.regions.length,1);assert.equal(test.state.nodes[0].data.regions[0].quad[0][1],-.1);
  state([n('s',crossData)]);const failedReview=rt.analyzeScene('s',true);await tick();
  test.calls.at(-1).resolve({text:JSON.stringify({regions:[rr]})});await tick();test.calls.at(-1).reject(Error('复核服务不可用'));await failedReview;
  assert.equal(test.state.nodes[0].data.analysisStatus,'done');assert.deepEqual(test.state.nodes[0].data.regions[0].quad,rr.quad);
  assert.ok(test.state.nodes[0].data.analysis.warnings.some(w=>w.includes('第二模型校准未完成')));
  state([n('s',crossData)]);const staleReview=rt.analyzeScene('s',true);await tick();
  test.calls.at(-1).resolve({text:JSON.stringify({regions:[rr]})});await tick();const lateReview=test.calls.at(-1);
  rt.patchScene('s',{calibrationModelId:'different'});lateReview.resolve({text:JSON.stringify({regions:[rr]})});await staleReview;
  assert.equal(test.state.nodes[0].data.regions.length,0,'换复核模型后旧请求不得写入');

  rt.setDesktop();
  const wall={...rr,id:'wall',name:'主墙',semantic:'墙面',manual:false,quad:[[.4,0],[1,0],[1,.8],[.4,.8]],visibilityMask:'保留蒙版'};
  const upgraded=[[.4,-.1],[1,-.2],[1,.8],[.4,.5]];
  const oldData={...drawable,analysisStatus:'done',regions:[wall],layers:[{...drawable.layers[0],regionId:'wall',quad:wall.quad,mode:'plane',preserveArtwork:false}]};
  state([n('s',oldData)]);
  const upgrade=rt.upgradeScenePerspective('s');await tick();
  test.geometry.at(-1).resolve({regions:[{id:'wall',quad:upgraded,evidence:3}]});await upgrade;
  assert.deepEqual(test.state.nodes[0].data.layers[0].quad,upgraded,'旧稿自动校准同步绑定材质');
  assert.equal(test.state.nodes[0].data.regions[0].visibilityMask,'保留蒙版');
  const calls=test.geometry.length;await rt.upgradeScenePerspective('s');assert.equal(test.geometry.length,calls,'重开已升级稿不重复校准');
  state([n('s',{...oldData,regions:[{...wall,manual:true}]})]);await rt.upgradeScenePerspective('s');assert.equal(test.geometry.length,calls,'不覆盖人工四角');
  state([n('s',oldData)]);const delayed=rt.upgradeScenePerspective('s');await tick();
  test.state.nodes[0].data={...test.state.nodes[0].data,layers:[]};
  test.geometry.at(-1).resolve({regions:[{id:'wall',quad:upgraded,evidence:3}]});await delayed;
  assert.deepEqual(test.state.nodes[0].data.regions[0].quad,wall.quad,'在途操作发生编辑时丢弃旧几何结果');
  state([n('s',oldData)]);const stoppedUpgrade=rt.upgradeScenePerspective('s');await tick();rt.stopScene('s');
  assert.ok(test.geometry.at(-1).signal.aborted);test.geometry.at(-1).resolve({regions:[{id:'wall',quad:upgraded,evidence:3}]});await stoppedUpgrade;
  assert.deepEqual(test.state.nodes[0].data.regions[0].quad,wall.quad,'停止后不写回');
  console.log('通过：旧稿自动透视升级、素材同步、人工保护与迟到/停止保护');
  console.log('通过：双模型同图交叉校准、失败保留首轮、换模型防迟到覆盖');
  console.log('通过：智能合成异步生命周期、单面迟到保护、自动多产品、多背景融合及识别失败后的自由输出');
} finally { delete globalThis.__sceneRuntimeTest;await rm(dir,{recursive:true,force:true}); }
