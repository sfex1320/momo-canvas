/** P18-W9：批量计划和受控调度；无模型、显卡或原生依赖。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p18-w9/unit'),out=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/p18-w9/unit-evidence');
await mkdir(cache,{recursive:true});await mkdir(out,{recursive:true});
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
const bundle=await build({entryPoints:['src/core/enhanceBatch.ts'],bundle:true,write:false,platform:'node',format:'cjs'});
const mod={exports:{}};new Function('module','exports','require',bundle.outputFiles[0].text)(mod,mod.exports,require);
const {batchCanvasSources,planEnhanceBatch,scheduleEnhanceBatch,enhanceBatchConcurrency}=mod.exports;
const estimateBundle=await build({entryPoints:['src/core/enhanceEstimate.ts'],bundle:true,write:false,platform:'node',format:'cjs'}),estimateModule={exports:{}};
new Function('module','exports','require',estimateBundle.outputFiles[0].text)(estimateModule,estimateModule.exports,require);
const checks=[];
async function test(name,fn){await fn();checks.push(name);console.log('PASS '+name);}
const image=(id,x=0,y=0,data={})=>({id,type:'image',position:{x,y},measured:{width:260,height:220},data:{src:'data:image/png;base64,'+id,status:'done',...data}});
const base={status:'idle',preset:'balanced',target:'4k',tileSize:0,detailStrength:0,contentMode:'auto',outputFormat:'png'};
await test('下架的图片放大方式在创建批量节点前明确拒绝',()=>{
 for(const engine of ['seedvr','hybrid']) assert.throws(()=>planEnhanceBatch({nodes:[],sources:[{src:'source'}],settings:{engine,target:'4k'},defaults:base,id:()=> 'unused'}),/已下架.*local/);
});
await test('VOSR估算只采用目标与输出参数，不把本地档位和细节模型算入',()=>{
 const data={...base,engine:'vosr',target:{longEdge:3000}};
 const first=estimateModule.exports.estimateEnhanceResources(512,384,data);
 const ignored=estimateModule.exports.estimateEnhanceResources(512,384,{...data,preset:'professional',tileSize:128,detailStrength:85,contentMode:'portrait'});
 assert.deepEqual(ignored,first);
 assert.deepEqual([first.width,first.height],[3000,2250]);
 assert.match(first.note,/VOSR 2.0/);assert.match(first.note,/4×.*重采样/);
 assert.doesNotMatch(first.note,/细节模型|去纹理/);
 const tiff=estimateModule.exports.estimateEnhanceResources(512,384,{...data,outputFormat:'tiff',bitDepth:8});
 assert.deepEqual(estimateModule.exports.estimateEnhanceResources(512,384,{...data,outputFormat:'tiff',bitDepth:16}),tiff);
});
let serial=0;const id=()=>String(++serial);
const nodes=[image('image'),{...image('gen',0,320),type:'imageGen',data:{results:['first','picked'],picked:1,status:'done'}},{...image('enh',0,640),type:'enhanceLocal',data:{result:'enhanced',status:'done'}},{...image('text'),type:'llmText',data:{result:'不是图片'}},{...image('vid'),type:'comfy',data:{videoResults:['movie.mp4']}},{...image('empty'),data:{src:''}}];
await test('图片解析复用 nodePreview：采用选中结果，排除文本、视频和空输出',()=>{
 const sources=batchCanvasSources(nodes,nodes.map(n=>n.id));assert.deepEqual(sources.map(s=>s.sourceId),['image','gen','enh']);assert.deepEqual(sources.map(s=>s.src),[nodes[0].data.src,'picked','enhanced']);
});
const intersects=(a,b)=>a.position.x<b.position.x+b.width+24&&a.position.x+a.width+24>b.position.x&&a.position.y<b.position.y+b.height+24&&a.position.y+a.height+24>b.position.y;
await test('可选方式每图一节点一连线、参数独立且落点避开所有现有及新节点',()=>{
 for(const engine of ['local','vosr','vector','model']){
  const existing=[...nodes.slice(0,3),{...image('block',400,0),measured:{width:390,height:1000}}];
  const target={longEdge:2048};const plan=planEnhanceBatch({nodes:existing,sources:batchCanvasSources(existing,['image','gen','enh']),settings:{engine,target},defaults:base,id});
  assert.equal(plan.nodes.length,3);assert.equal(plan.edges.length,3);assert.equal(plan.jobs.length,3);
  for(const [i,n]of plan.nodes.entries()){
   const source=existing.find(x=>x.id===plan.edges[i].source);assert.equal(n.type,'enhanceLocal');assert.equal(plan.edges[i].target,n.id);assert.equal(plan.edges[i].sourceHandle,'out');assert.equal(plan.edges[i].targetHandle,'in');assert.equal(n.data.engine,engine);assert.deepEqual(n.data.target,target);assert.equal(n.data.preset,'balanced');assert.equal(n.data.status,'idle');assert.equal(n.data.result,undefined);assert.ok(n.position.x>=source.position.x+260+100);
   for(const old of existing)assert.ok(!intersects({...n,width:300,height:400},{...old,width:old.measured.width,height:old.measured.height}),'与旧节点重叠');
   for(const prior of plan.nodes.slice(0,i))assert.ok(!intersects({...n,width:300,height:400},{...prior,width:300,height:400}),'与同批结果重叠');
  }
  if(plan.nodes.length>1){assert.notEqual(plan.nodes[0].data.target,plan.nodes[1].data.target);assert.notEqual(plan.nodes[0].data.target,target);}
 }
});
await test('组内源使用多层绝对坐标，放大节点摆在组外',()=>{
 const group={id:'group',type:'group',position:{x:100,y:200},measured:{width:600,height:700},data:{}},inner={...group,id:'inner',parentId:'group',position:{x:40,y:50},measured:{width:400,height:500}},child={...image('child',20,30),parentId:'inner'};
 const plan=planEnhanceBatch({nodes:[group,inner,child],sources:batchCanvasSources([group,inner,child],['child']),settings:{engine:'local',target:'8k'},defaults:base,id});assert.ok(plan.nodes[0].position.x>=700+24);assert.equal(plan.nodes[0].parentId,undefined);assert.ok(plan.nodes[0].position.y>=280);
});
await test('资产先建图片节点再接放大，图片按网格排列，所有位置无碰撞',()=>{
 const sources=Array.from({length:5},(_,i)=>({assetId:'a'+i,src:'asset:'+i,name:'素材 '+i})),existing=[{...image('block',0,0),measured:{width:1000,height:1000}}];
 const plan=planEnhanceBatch({nodes:existing,sources,origin:{x:0,y:0},settings:{engine:'vosr',target:{mode:'print',wMm:100,hMm:70,dpi:150}},defaults:base,id});
 assert.equal(plan.nodes.filter(n=>n.type==='image').length,5);assert.equal(plan.nodes.filter(n=>n.type==='enhanceLocal').length,5);assert.equal(plan.edges.length,5);assert.equal(plan.jobs.length,5);
 const images=plan.nodes.filter(n=>n.type==='image');assert.ok(new Set(images.map(n=>n.position.x)).size>1);assert.ok(new Set(images.map(n=>n.position.y)).size>1);
 for(const [i,n]of plan.nodes.entries())for(const other of [...existing,...plan.nodes.slice(0,i)])assert.ok(!intersects({...n,width:300,height:400},{...other,width:other.measured?.width??300,height:other.measured?.height??400}));
 for(const job of plan.jobs){assert.equal(plan.nodes.find(n=>n.id===job.sourceId).data.src,job.src);assert.ok(plan.edges.some(e=>e.source===job.sourceId&&e.target===job.nodeId));}
});
await test('重复源不创建重复任务，原节点和选项不被修改',()=>{
 const input=structuredClone(nodes),options={engine:'local',target:'4k'};const source=batchCanvasSources(input,['image','image']);const plan=planEnhanceBatch({nodes:input,sources:source,settings:options,defaults:{...base,result:'旧结果',error:'旧错误'},id});assert.equal(plan.jobs.length,1);assert.deepEqual(input,nodes);assert.deepEqual(options,{engine:'local',target:'4k'});assert.equal(plan.nodes[0].data.result,undefined);assert.equal(plan.nodes[0].data.error,undefined);
});
await test('VOSR批量仅复制质感配置，不复制旧结果或源图蒙版，其他方式不带质感参数',()=>{
 const defaults={...base,skinTexture:'medium',skinTextureStrength:0.65,skinTextureMask:{src:'mask',width:300,height:400},skinTextureResult:{applied:true},skinTexturePreview:{before:'old',after:'old'}};
 for(const engine of ['local','vosr','vector','model']){
  const plan=planEnhanceBatch({nodes,sources:batchCanvasSources(nodes,['image','gen']),settings:{engine,target:'4k'},defaults,id});
  assert.equal(plan.jobs.length,2);
  for(const n of plan.nodes){assert.equal(n.data.skinTexture,engine==='vosr'?'medium':undefined);assert.equal(n.data.skinTextureStrength,engine==='vosr'?0.65:undefined);assert.equal(n.data.skinTextureMask,undefined);assert.equal(n.data.skinTextureResult,undefined);assert.equal(n.data.skinTexturePreview,undefined);}
 }
 assert.equal(defaults.skinTexture,'medium');assert.equal(defaults.skinTextureStrength,0.65);
});
await test('批量API质感参数覆盖默认值且严格限制VOSR和0到1强度',()=>{
 const sources=batchCanvasSources(nodes,['image','gen']),defaults={...base,skinTexture:'medium',skinTextureStrength:0.8};
 for(const [skinTexture,skinTextureStrength]of [['off',0],['light',0.35],['medium',1]]){
  const settings={engine:'vosr',target:'4k',skinTexture,skinTextureStrength};
  const plan=planEnhanceBatch({nodes,sources,settings,defaults,id});
  assert.ok(plan.nodes.every(n=>n.data.skinTexture===skinTexture&&n.data.skinTextureStrength===skinTextureStrength));
  assert.deepEqual(settings,{engine:'vosr',target:'4k',skinTexture,skinTextureStrength});
 }
 for(const engine of ['local','vector','model'])for(const extra of [{skinTexture:'off'},{skinTexture:'light'},{skinTextureStrength:0}])
  assert.throws(()=>planEnhanceBatch({nodes,sources,settings:{engine,target:'4k',...extra},defaults,id}),/皮肤质感.*VOSR/);
 for(const skinTextureStrength of [-1,1.01,NaN,Infinity,'0.8',null])
  assert.throws(()=>planEnhanceBatch({nodes,sources,settings:{engine:'vosr',target:'4k',skinTextureStrength},defaults,id}),/强度/);
 assert.throws(()=>planEnhanceBatch({nodes,sources,settings:{engine:'vosr',target:'4k',skinTexture:'strong'},defaults,id}),/档位/);
 assert.deepEqual(defaults,{...base,skinTexture:'medium',skinTextureStrength:0.8});
});
await test('宽图出结果后的 470px 节点也避开已有节点',()=>{
 const source={...image('wide'),measured:{width:470,height:160}},block={...image('block',1000,0),measured:{width:300,height:800}};
 const plan=planEnhanceBatch({nodes:[source,block],sources:[{sourceId:'wide',src:source.data.src,dims:{w:1800,h:600}}],settings:{engine:'local',target:'4k'},defaults:base,id});
 assert.ok(!intersects({...plan.nodes[0],width:470,height:400},{...block,width:300,height:800}),'宽图结果覆盖了已有节点');
});
await test('长图资产为图片和放大结果预留真实纵向空间',()=>{
 const sources=Array.from({length:3},(_,i)=>({assetId:'long'+i,src:'long:'+i,dims:{w:100,h:1000}}));
 const plan=planEnhanceBatch({nodes:[],sources,settings:{engine:'local',target:'4k'},defaults:base,id});
 for(const [i,n]of plan.nodes.entries())for(const prior of plan.nodes.slice(0,i))assert.ok(!intersects({...n,width:230,height:2348},{...prior,width:230,height:2348}),'长图在同批节点间重叠');
});
const jobs=Array.from({length:8},(_,i)=>({nodeId:'n'+i,sourceId:'s'+i,src:'src'+i}));
await test('本地/VOSR/SeedVR2/付费串行，矢量最多两个；单张失败不拦整批',async()=>{
 for(const engine of ['local','vosr','seedvr','vector','model']){
  let active=0,max=0;const calls=[],updates=[];
  const result=await scheduleEnhanceBatch(jobs,{engine,signal:new AbortController().signal,run:async(job)=>{calls.push(job.nodeId);active++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,2));active--;if(job.nodeId==='n2')throw Error('本张超预算');return job.nodeId!=='n5';},onProgress:p=>updates.push(p)});
  assert.equal(enhanceBatchConcurrency(engine),engine==='vector'?2:1);assert.equal(max,engine==='vector'?2:1);assert.equal(calls.length,8);assert.equal(result.succeeded,6);assert.equal(result.failed,2);assert.equal(result.cancelled,0);assert.equal(result.errors[0].nodeId,'n2');assert.equal(result.errors[0].message,'本张超预算');assert.equal(updates.at(-1).completed,8);
 }
});
await test('整体取消传递信号，正在运行和排队项目都停止，不再启动后续项',async()=>{
 const ctrl=new AbortController(),started=[];let calls=0;
 const result=await scheduleEnhanceBatch(jobs,{engine:'vector',signal:ctrl.signal,run:async(job,signal)=>{started.push(job.nodeId);calls++;if(calls===2)queueMicrotask(()=>ctrl.abort());await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));signal.throwIfAborted();return true;}});
 assert.equal(started.length,2);assert.equal(result.cancelled,8);assert.equal(result.failed,0);assert.equal(result.succeeded,0);assert.equal(result.completed,8);
});
await test('启动前取消不会调用 runner',async()=>{
 const ctrl=new AbortController();ctrl.abort();let count=0;const result=await scheduleEnhanceBatch(jobs,{engine:'local',signal:ctrl.signal,run:async()=>{count++;return true;}});assert.equal(count,0);assert.equal(result.cancelled,8);
});
await test('重叠批次也共用资源上限，本地、VOSR与SeedVR2不同时占用',async()=>{
 for(const engines of [['local','seedvr'],['local','vosr'],['vosr','seedvr'],['local','vosr','seedvr'],['vector','vector'],['model','model']]){
  let active=0,maximum=0;
  const run=async()=>{active++;maximum=Math.max(maximum,active);await new Promise(resolve=>setTimeout(resolve,2));active--;return true;};
  await Promise.all(engines.map(engine=>scheduleEnhanceBatch(jobs,{engine,signal:new AbortController().signal,run})));
  assert.ok(maximum<=(engines[0]==='vector'?2:1),'多个批次超过资源上限：'+maximum);
 }
});
await test('取消等待资源的批次不会调用 runner，也不会泄漏执行槽',async()=>{
 let entered,release;const started=new Promise(resolve=>entered=resolve);
 const first=scheduleEnhanceBatch(jobs.slice(0,1),{engine:'local',signal:new AbortController().signal,run:async()=>{entered();await new Promise(resolve=>release=resolve);return true;}});
 await started;const ctrl=new AbortController();let calls=0;
 const second=scheduleEnhanceBatch(jobs,{engine:'seedvr',signal:ctrl.signal,run:async()=>{calls++;return true;}});ctrl.abort();
 assert.equal((await second).cancelled,8);assert.equal(calls,0);release();assert.equal((await first).succeeded,1);
 assert.equal((await scheduleEnhanceBatch(jobs.slice(0,1),{engine:'seedvr',signal:new AbortController().signal,run:async()=>true})).succeeded,1);
});
const ledgerBundle=await build({entryPoints:['src/core/runControl.ts'],bundle:true,write:false,platform:'node',format:'cjs'}),ledger={exports:{}};
new Function('module','exports','require',ledgerBundle.outputFiles[0].text)(ledger,ledger.exports,require);
await test('显式批次显示总进度，普通占位仍隐藏，成员历史保留但通知不重复',()=>{
 const r=ledger.exports,notices=[];r.configureRunTaskContext(()=>({boardId:'qa'}));r.configureRunTaskNotifications({isViewing:()=>false,onComplete:rows=>notices.push(rows)});
 const batch=r.beginTask('batch','批量放大',{scope:'global',boardId:'qa',batchNodes:['one'],batchProgress:{completed:0,total:1}}),child=r.beginTask('one','enhanceLocal',{boardId:'qa',nodeId:'one'});
 assert.ok(r.useRunTasks.getState().tasks.one.batchId);assert.equal(r.mergeRunTasks(r.useRunTasks.getState().tasks).length,2);
 r.updateTask('batch',{batchProgress:{completed:1,total:1}},batch);assert.equal(r.mergeRunTasks(r.useRunTasks.getState().tasks)[0].batchProgress.completed,1);
 r.endTask('one',child,{error:'测试失败'});r.flushRunNotifications();assert.equal(notices.length,0);r.endTask('batch',batch);r.flushRunNotifications();assert.equal(notices.length,0);assert.equal(r.useRunTasks.getState().recent[0].status,'failed');
 assert.deepEqual(r.mergeRunTasks({old:{kind:'旧占位',startedAt:0,batchNodes:['one']}}),[]);
});
await writeFile(join(out,'unit.json'),JSON.stringify({checks,passed:checks.length,exitCode:0},null,2));
