import {guardPageRoutes,installBrowserCleanup} from './qa/test-lifecycle.mjs';
/** 真实节点与执行器，隔离 HTTP/WS ComfyUI；不接真实服务、不发模型请求。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {resolve,join,relative} from 'node:path';
import {createRequire} from 'node:module';
import {createServer} from "./qa/p13-integ-vite.mjs";

const root=process.cwd(),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p18-w12/browser');
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-enhance-seedvr-video");
await fs.mkdir(cache,{recursive:true});await fs.mkdir(evidence,{recursive:true});
assert.ok(existsSync('src/core/enhanceSeedvrVideo.ts'),'缺少视频放大运行核心');
const port=Number(process.env.MOMO_QA_PORT??1740);
const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const schema=JSON.parse(await fs.readFile('scripts/fixtures/seedvr-video-object-info.json','utf8'));
const video=await fs.readFile('scripts/fixtures/agent-retained-video.mp4'),input='data:video/mp4;base64,'+video.toString('base64');
const checks=[],errors=[],remote=[],cases=new Map(),sockets=new Map(),timers=new Set();let serial=0,server,browser,page,fatal;const pendingRequests=new Set(),consoleErrors=[];
installBrowserCleanup({browser:()=>browser,server:()=>server});
const source=`import React from 'react';import {createRoot} from 'react-dom/client';
import {ReactFlow,ReactFlowProvider} from '@xyflow/react';
import {VideoNode} from '/src/modules/canvas/nodes/VideoNode';import {VideoEnhanceNode} from '/src/modules/canvas/nodes/VideoEnhanceNode';
import {VideoEnhanceConfigPanel} from '/src/modules/canvas/VideoEnhanceConfigPanel';
import {useBoard,defaultData,NODE_INPUTS,NODE_LABEL,outPortType} from '/src/core/stores/boardStore';import {useSettings} from '/src/core/stores/settingsStore';import {useAssets} from '/src/core/stores/assetStore';import {useUi} from '/src/core/stores/uiStore';
import {runFlow,collectUpstream,RUNNABLE_KINDS,isNodeDirty} from '/src/core/runner';import {abortNode,useRunTasks} from '/src/core/runControl';
import {nodePreviewMedia} from '/src/core/nodePreview';import {NODE_CATALOG} from '/src/modules/canvas/nodeCatalog';import * as core from '/src/core/enhanceSeedvrVideo';
import '@xyflow/react/dist/style.css';import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/canvas/canvas.css';
const q=window.videoQa={core,useBoard,useSettings,useUi,runFlow,collectUpstream,abortNode,useRunTasks,nodePreviewMedia,defaultData,NODE_INPUTS,NODE_LABEL,outPortType,NODE_CATALOG,RUNNABLE_KINDS,isNodeDirty,collected:[]};
useAssets.setState({loaded:false,collect:async(value,guard)=>{guard?.assertCurrent();if(q.collectError)return null;q.collected.push(value);return {...value,id:'video-'+q.collected.length,path:value.src};}});
// 先完成画布初始化，避免首轮任务账本加载覆盖注入节点。
await useBoard.getState().init();
q.setup=(input,host,patch={})=>{q.collected=[];q.collectError=false;const nodes=[{id:'source',type:'video',position:{x:50,y:130},data:{status:'done',src:input,name:'短视频'},selected:false},{id:'upscale',type:'videoEnhance',position:{x:560,y:130},data:{...defaultData('videoEnhance'),...patch},selected:true}];const edges=[{id:'input',source:'source',target:'upscale',sourceHandle:'out',targetHandle:'in'}];useBoard.setState({activeId:'w12',loaded:true,nodes,edges,boards:{w12:{meta:{id:'w12',name:'视频放大验收',createdAt:1,updatedAt:1},nodes,edges}},archived:{}});useSettings.setState(s=>({settings:{...s.settings,comfy:{...s.settings.comfy,host}}}));};
q.data=()=>useBoard.getState().nodes.find(n=>n.id==='upscale').data;
function App(){const nodes=useBoard(s=>s.nodes),edges=useBoard(s=>s.edges);return <div className="canvas-root" style={{height:'100vh'}}><ReactFlow nodes={nodes} edges={edges} nodeTypes={{video:VideoNode,videoEnhance:VideoEnhanceNode}} onNodesChange={useBoard.getState().onNodesChange} onEdgesChange={useBoard.getState().onEdgesChange} onInit={instance=>q.flow=instance} minZoom={.3} fitView fitViewOptions={{padding:.3,maxZoom:1}}/><VideoEnhanceConfigPanel/></div>}
createRoot(document.getElementById('root')).render(<ReactFlowProvider><App/></ReactFlowProvider>);q.ready=true;`;
await fs.writeFile(join(cache,'case.tsx'),source);await fs.writeFile(join(cache,'index.html'),'<html><meta charset="utf-8"><title>视频放大隔离验收</title><div id="root"></div><script type="module" src="./case.tsx"></script></html>');
const later=(fn,ms)=>{const t=setTimeout(()=>{timers.delete(t);fn();},ms);timers.add(t);};
const fixture=(patch={})=>{const id='c'+(++serial),f={id,info:structuredClone(schema),uploads:[],submissions:[],interrupts:0,clears:0,frees:0,...patch};f.host=`http://127.0.0.1:${port}/fake/${id}`;cases.set(id,f);return f;};
async function test(name,fn){const started=performance.now();try{await fn();checks.push({name,exitCode:0,ms:performance.now()-started});console.log('PASS '+name);}catch(e){checks.push({name,exitCode:1,error:e.stack});console.error('FAIL '+name+'\n'+e.stack);}}
const setup=async(f,patch={})=>{await page.keyboard.press('Escape');await page.evaluate(({input,host,patch})=>videoQa.setup(input,host,patch),{input,host:f.host,patch});await page.locator('.react-flow__node-videoEnhance').waitFor();await page.evaluate(async()=>{const flow=videoQa.flow;if(!flow)return;await flow.fitView({padding:.3,maxZoom:1,duration:0});const viewport=flow.getViewport();await flow.setViewport({...viewport,y:viewport.y-200},{duration:0});});};
const data=()=>page.evaluate(()=>videoQa.data());
const run=()=>page.evaluate(async()=>{await videoQa.runFlow('upscale');return videoQa.data();});
const shot=name=>page.screenshot({path:join(evidence,name),fullPage:true});
try {
 server=await createServer({configFile:false,root,cacheDir:join(cache,'vite'),esbuild:{jsx:'automatic'},logLevel:'error',optimizeDeps:{entries:[],noDiscovery:true,include:['react','react/jsx-runtime','react/jsx-dev-runtime','react-dom','react-dom/client','zustand','zustand/shallow','zustand/react/shallow','nanoid','@xyflow/react','ag-psd','jszip','pdf-lib','pdfjs-dist','opencc-js','@tauri-apps/api/core','@tauri-apps/api/path','@tauri-apps/plugin-fs','@tauri-apps/plugin-store','@tauri-apps/plugin-http']},server:{host:'127.0.0.1',port,strictPort:true,hmr:false,open:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}}});await server.listen();
 browser=await chromium.launchPersistentContext(join(cache,'profile'),{headless:true,args:['--disable-gpu']});page=await browser.newPage();await page.setViewportSize({width:1440,height:960});
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text());});page.on('request',r=>{if(r.url().startsWith('http'))pendingRequests.add(r.url());});for(const event of ['requestfinished','requestfailed'])page.on(event,r=>pendingRequests.delete(r.url()));
 await guardPageRoutes(page).route('**/*',route=>{const u=new URL(route.request().url());if(u.hostname==='127.0.0.1'||['data:','blob:'].includes(u.protocol))return route.continue();remote.push(u.href);return route.abort();});
 await guardPageRoutes(page).route(`http://127.0.0.1:${port}/fake/**`,async route=>{
  const req=route.request(),u=new URL(req.url()),[,,id,...tail]=u.pathname.split('/'),f=cases.get(id),endpoint='/'+tail.join('/');
  const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
  if(!f)return json({error:'不存在的夹具'},404);
  if(endpoint==='/system_stats')return json({system:{os:'qa'},devices:[]},f.offline?503:200);
  if(endpoint==='/object_info')return json(f.info);
  if(endpoint==='/upload/image'){f.uploads.push(req.postDataBuffer());return json({name:'momo_input.mp4',subfolder:'momo'});}
  if(endpoint==='/prompt'){
   const body=req.postDataJSON();f.submissions.push(body);f.promptId='video-'+id;
   await json(f.reject?{error:'模拟工作流拒绝'}:{prompt_id:f.promptId},f.reject?400:200);
   const emit=(attempt=0)=>{const ws=sockets.get(body.client_id);if(!ws&&attempt<30){later(()=>emit(attempt+1),40);return;}if(!ws)return;
    const events=[{type:'executing',data:{node:'3',prompt_id:f.promptId}},{type:'executing',data:{node:'5',prompt_id:f.promptId}},{type:'progress',data:{node:'5',value:50,max:100,prompt_id:f.promptId}}];
    events.forEach((event,i)=>later(()=>{try{ws.send(JSON.stringify(event));}catch{}},i*50));};emit();return;
  }
  if(endpoint.startsWith('/history/'))return json(f.hold?{}:{[f.promptId]:f.fail?{status:{status_str:'error',messages:[['execution_error',{exception_message:'CUDA out of memory'}]]}}:{status:{status_str:'success',completed:true},outputs:f.empty?{}:{'7':{images:[{filename:'result.mp4',subfolder:'momo_tmp',type:'output'}]}}}});
  if(endpoint==='/view'){assert.equal(u.searchParams.get('momo_job_id'),f.promptId);assert.equal(u.searchParams.get('subfolder'),'momo_tmp');f.downloading=true;if(f.slowDownload)await new Promise(r=>later(r,1500));try{return await route.fulfill({status:f.downloadFail?503:200,contentType:'video/mp4',body:f.downloadFail?Buffer.from('error'):video});}catch(e){if(!f.slowDownload)throw e;return;}}
  if(endpoint==='/interrupt'){f.interrupts++;return json({});}
  if(endpoint==='/queue'){if(req.method()==='POST'){f.clears++;return json({});}return json({queue_running:f.hold?[[0,f.promptId]]:[],queue_pending:[]});}
  if(endpoint==='/free'){f.frees++;return json({});}
  return json({error:endpoint},404);
 });
 await page.routeWebSocket(`ws://127.0.0.1:${port}/fake/**`,ws=>{const u=new URL(ws.url());sockets.set(u.searchParams.get('clientId'),ws);ws.onClose(()=>sockets.delete(u.searchParams.get('clientId')));});
 await page.goto(`http://127.0.0.1:${port}/${relative(root,join(cache,'index.html')).replaceAll('\\','/')}`,{timeout:120000});await page.waitForFunction(()=>window.videoQa?.ready,{},{timeout:120000});
 const sourceMeta=await page.evaluate(input=>videoQa.core.readSeedvrVideoMetadata(input),input);
 const sized=patch=>{const f=fixture(patch);f.info.SeedVR2VideoUpscaler.input.required.resolution[1].max=Math.min(sourceMeta.width,sourceMeta.height);return f;};
 await test('新类型默认值、目录、运行登记、输出端口和统一预览',async()=>{
  const r=await page.evaluate(()=>({defaults:videoQa.defaultData('videoEnhance'),input:videoQa.NODE_INPUTS.videoEnhance,label:videoQa.NODE_LABEL.videoEnhance,out:videoQa.outPortType('videoEnhance'),catalog:videoQa.NODE_CATALOG.filter(x=>x.kind==='videoEnhance').length,runnable:videoQa.RUNNABLE_KINDS.includes('videoEnhance'),preview:videoQa.nodePreviewMedia({type:'videoEnhance',data:{resultUrl:'asset://out.mp4'}})}));
  assert.equal(r.defaults.status,'idle');assert.equal(r.defaults.batchSize,5);assert.equal(r.defaults.keepAudio,true);assert.deepEqual(r.input,{video:true});assert.equal(r.label,'视频放大');assert.equal(r.out,'video');assert.equal(r.catalog,1);assert.equal(r.runnable,true);assert.equal(r.preview.kind,'video');
 });
 await test('视频编辑菜单创建右侧新节点和连线，不自动运行',async()=>{
  const f=sized();await setup(f);await page.evaluate(()=>videoQa.useBoard.setState(s=>({nodes:s.nodes.map(n=>({...n,selected:n.id==='source'}))})));
  await page.getByTestId('rf__node-source').getByRole('button',{name:'编辑视频',exact:true}).click();await shot('menu-light.png');await page.getByRole('button',{name:/视频放大（SeedVR2）/}).click();
  const r=await page.evaluate(()=>{const s=videoQa.useBoard.getState(),n=s.nodes.find(n=>n.selected);return {type:n.type,data:n.data,x:n.position.x,linked:s.edges.some(e=>e.source==='source'&&e.target===n.id)};});
  assert.equal(r.type,'videoEnhance');assert.equal(r.data.status,'idle');assert.ok(r.x>50);assert.equal(r.linked,true);assert.equal(f.submissions.length,0);
 });
 await test('上传完整视频、提交一次、真实下载视频入库并向下游传递',async()=>{
  const f=sized();await setup(f);const d=await run();assert.equal(d.status,'done',JSON.stringify(d));assert.equal(f.uploads.length,1);assert.ok(f.uploads[0].includes(video),'上传使用完整原视频字节');assert.equal(f.submissions.length,1);
  const wf=f.submissions[0].prompt;assert.equal(wf['1'].inputs.file,'momo/momo_input.mp4');assert.equal(wf['5'].inputs.seed,42);assert.equal(wf['7'].inputs['format.codec'],'h264');
  assert.equal(d.resultW,sourceMeta.width);assert.equal(d.resultH,sourceMeta.height);assert.ok(d.elapsedMs>=0);assert.match(d.reportDetail,/模型|批大小|帧数|各阶段耗时|output\/momo_tmp/);
  const r=await page.evaluate(()=>{const s=videoQa.useBoard.getState();videoQa.useBoard.setState({edges:[...s.edges,{id:'down',source:'upscale',target:'down'}]});return {assets:videoQa.collected,up:videoQa.collectUpstream('down'),tasks:Object.keys(videoQa.useRunTasks.getState().tasks)};});
  assert.equal(r.assets.length,1);assert.equal(r.assets[0].kind,'video');assert.equal(r.assets[0].boardId,'w12');assert.deepEqual(r.up.videos,[d.resultUrl]);assert.deepEqual(r.tasks,[]);assert.equal(f.frees,0);
 });
 await test('关闭音轨/选7B/调整批大小实际发送，参数变化标为待更新',async()=>{
  const f=sized();await setup(f,{keepAudio:false,ditModel:'seedvr2_ema_7b-Q4_K_M.gguf',batchSize:6});const d=await run();assert.equal(d.status,'done',JSON.stringify(d));const w=f.submissions[0].prompt;assert.ok(!('audio' in w['6'].inputs));assert.equal(w['3'].inputs.model,'seedvr2_ema_7b-Q4_K_M.gguf');assert.equal(w['5'].inputs.batch_size,5);
  assert.equal(await page.evaluate(()=>videoQa.isNodeDirty('upscale')),false);await page.evaluate(()=>videoQa.useBoard.getState().updateData('upscale',{resolution:1440}));assert.equal(await page.evaluate(()=>videoQa.isNodeDirty('upscale')),true);
 });
 await test('运行中百分比与停止：interrupt+clear一次，不入库不补跑',async()=>{
  const f=sized({hold:true});await setup(f);await page.evaluate(()=>{window.pendingVideo=videoQa.runFlow('upscale');});await page.waitForFunction(()=>videoQa.data().progressPct>0);await shot('running-light.png');
  await page.getByRole('button',{name:'停止视频放大',exact:true}).click();await page.evaluate(()=>window.pendingVideo);assert.equal((await data()).status,'idle');assert.equal(f.submissions.length,1);assert.equal(f.interrupts,1);assert.equal(f.clears,1);assert.equal(await page.evaluate(()=>videoQa.collected.length),0);
 });
 await test('预先取消不会上传或中断他人任务，下载阶段取消也不全局中断',async()=>{
  const f=sized();const r=await page.evaluate(async({input,host})=>{const c=new AbortController();c.abort();return videoQa.core.runSeedvrVideoUpscale(input,{host},{signal:c.signal});},{input,host:f.host});assert.equal(r.reason,'cancelled');assert.equal(f.submissions.length,0);assert.equal(f.interrupts,0);
  const g=sized({slowDownload:true});await setup(g);await page.evaluate(()=>{window.pendingVideo=videoQa.runFlow('upscale');});await page.waitForFunction(()=>videoQa.data().progress?.includes('回传视频'));await page.evaluate(async()=>{videoQa.abortNode('upscale');await window.pendingVideo;});assert.equal((await data()).status,'idle');assert.equal(g.interrupts,0);
 });
 await test('离线、缺节点、推理/下载失败均报中文错误，无自动换方式',async()=>{
  for(const mode of ['offline','missing','fail','empty','reject','downloadFail']){const f=sized({[mode]:true});if(mode==='missing')delete f.info.SeedVR2LoadVAEModel;await setup(f);const d=await run();assert.equal(d.status,'error',mode+JSON.stringify(d));assert.ok(d.error.length>5);assert.equal(await page.evaluate(()=>videoQa.collected.length),0);assert.equal(f.submissions.length,mode==='offline'||mode==='missing'?0:1);}
 });
 await test('默认模型标签跟随实际可用模型，不把仅有7B标成3B',async()=>{const f=sized();f.info.SeedVR2LoadDiTModel.input.required.model[1].options=f.info.SeedVR2LoadDiTModel.input.required.model[1].options.filter(m=>/7b/i.test(m));await setup(f);await page.waitForFunction(()=>document.querySelector('.video-enhance-panel')?.textContent?.includes('ComfyUI 已连接'));assert.match(await page.getByRole('button',{name:'SeedVR2 模型',exact:true}).textContent(),/7b.*默认/i);});
 await test('多视频拒绝、资产失败保留失败状态、显存清理按节点开关',async()=>{
  const f=sized();await setup(f);await page.evaluate(()=>videoQa.useBoard.setState(s=>({nodes:[...s.nodes,{...s.nodes[0],id:'source2'}],edges:[...s.edges,{id:'second',source:'source2',target:'upscale'}]})));assert.equal((await run()).status,'error');assert.equal(f.submissions.length,0);
  const g=sized();await setup(g);await page.evaluate(()=>videoQa.collectError=true);assert.equal((await run()).status,'error');
  const h=sized();await setup(h,{freeAfter:true});assert.equal((await run()).status,'done');assert.equal(h.frees,1);
 });
 await test('三主题、窄窗口：菜单/空态/运行/完成与参数栏不溢出',async()=>{
  for(const [theme,width,height]of [['light',1440,960],['dark',1440,960],['black',1440,960],['light',760,820]]){
   const suffix=width===760?'narrow':theme;await page.setViewportSize({width,height});await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
   const f=sized();await setup(f);await page.locator('.video-enhance-panel').waitFor();await shot('empty-'+suffix+'.png');
   const b=await page.locator('.video-enhance-panel').evaluate(el=>({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,scroll:el.scrollWidth,client:el.clientWidth}));assert.ok(b.left>=0&&b.right<=width&&b.scroll<=b.client+1,JSON.stringify(b));
   await page.evaluate(()=>videoQa.useBoard.setState(s=>({nodes:s.nodes.map(n=>({...n,selected:n.id==='source'}))})));await page.getByTestId('rf__node-source').getByRole('button',{name:'编辑视频',exact:true}).click();await shot('menu-'+suffix+'.png');await page.keyboard.press('Escape');
   const g=sized({hold:true});await setup(g);await page.evaluate(()=>{window.pendingVideo=videoQa.runFlow('upscale');});await page.waitForFunction(()=>videoQa.data().progressPct>0);await shot('running-'+suffix+'.png');g.hold=false;await page.evaluate(()=>window.pendingVideo);assert.equal((await data()).status,'done');await shot('done-'+suffix+'.png');
  }
 });
 assert.deepEqual(errors,[],'真实组件无未捕获异常');assert.deepEqual(remote,[],'禁止连接真实外部服务');
} catch(error) {fatal=error.stack??String(error);throw error;} finally {
 for(const t of timers)clearTimeout(t);await browser?.close();await server?.close();
 await fs.writeFile(join(evidence,'summary.json'),JSON.stringify({task:'w12',port,checks,errors,remote,consoleErrors,pendingRequests:[...pendingRequests],fatal,realComfy:false,exitCode:!checks.length||fatal||checks.some(c=>c.exitCode)||errors.length||remote.length?1:0},null,2)+'\n');
}
assert.ok(checks.length>0);assert.equal(checks.filter(c=>c.exitCode).length,0,'视频放大隔离验收存在失败');
console.log('视频放大隔离验收通过：'+checks.length+' 项');
