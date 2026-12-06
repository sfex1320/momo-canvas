/** U7：真实节点/面板/runner，ComfyUI HTTP 伪服务与离线矢量后端。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import {resolve,join,relative} from 'node:path';
import {createHash} from 'node:crypto';
import {createServer} from './qa/p13-integ-vite.mjs';
import {prepareVirtualVite,routeVirtualServer} from './qa/no-listen-server.mjs';

const root=process.cwd(),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p15-u7/engines'),evidence=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-enhance-engines");
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]??=cache;
await fs.mkdir(cache,{recursive:true});await fs.mkdir(evidence,{recursive:true});
const port=Number(process.env.MOMO_QA_PORT??1640),require=createRequire(import.meta.url);
const {chromium}=require(join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const source=`import React from 'react';import {createRoot} from 'react-dom/client';
import {ReactFlow,ReactFlowProvider} from '@xyflow/react';
import {EditSurface} from '/src/modules/canvas/EditSurface';import {EnhanceLocalNode} from '/src/modules/canvas/nodes/EnhanceLocalNode';import {EnhanceConfigPanel} from '/src/modules/canvas/EditPanels';
import {runEnhanceLocal,runFlow,isNodeDirty,qaSigOf,qaHasFreshOutput} from '/src/core/runner';import {beginTask,endTask,abortNode} from '/src/core/runControl';
import {useBoard} from '/src/core/stores/boardStore';import {useAssets} from '/src/core/stores/assetStore';import {useSettings} from '/src/core/stores/settingsStore';import {useUi} from '/src/core/stores/uiStore';
import {readImagePixels,pixelsPng} from '/src/core/imagePixels';import {ENHANCE_ENGINES} from '/src/core/types';
import '@xyflow/react/dist/style.css';import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/canvas/canvas.css';
const q=window.enhanceQa=Object.assign(window.enhanceQa??{calls:[],files:{}},{ENHANCE_ENGINES,readImagePixels,useBoard,useSettings,useUi,runEnhanceLocal,runFlow,isNodeDirty,qaSigOf,qaHasFreshOutput,beginTask,endTask,abortNode,collected:[]});
useAssets.setState({loaded:false,collect:async x=>{q.collected.push(x);return {...x,id:'qa-'+q.collected.length};}});
const image=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle='#efe5cf';x.fillRect(0,0,w,h);x.fillStyle='#246785';x.fillRect(w*.2,h*.2,w*.6,h*.6);return c.toDataURL('image/png');};
q.input=image(80,60);q.preview=image(128,96);q.base={status:'idle',preset:'balanced',target:{longEdge:128},tileSize:0,detailStrength:0,contentMode:'auto',outputFormat:'png'};
q.setup=(patch={})=>{q.collected=[];const nodes=[{id:'source',type:'image',position:{x:-500,y:0},data:{src:q.input,status:'done'}},{id:'enhance',type:'enhanceLocal',position:{x:0,y:0},selected:true,data:{...q.base,...patch}}];const edges=[{id:'input',source:'source',target:'enhance'}];useBoard.setState({activeId:'u7-qa',loaded:false,nodes,edges,boards:{'u7-qa':{meta:{id:'u7-qa',name:'放大方式验收',createdAt:1,updatedAt:1},nodes,edges}}});};
q.data=()=>useBoard.getState().nodes.find(n=>n.id==='enhance').data;q.patch=p=>useBoard.getState().updateData('enhance',p);
q.run=async()=>{const signal=beginTask('enhance','enhanceLocal');try{await runEnhanceLocal('enhance');}finally{endTask('enhance',signal);}};
q.raster={decode:async bytes=>{const u=URL.createObjectURL(new Blob([bytes],{type:'image/png'}));try{const p=await readImagePixels(u);return {width:p.width,height:p.height,rgba:p.data};}finally{URL.revokeObjectURL(u);}},
renderToPixels:async(svg,w,h)=>{const u=URL.createObjectURL(new Blob([svg.replace(/<svg\\b([^>]*)>/,(_,a)=>'<svg'+a.replace(/\\s(?:width|height)="[^"]*"/g,'')+' width="'+w+'" height="'+h+'">')],{type:'image/svg+xml'}));try{const raw=await readImagePixels(u),p={width:raw.width,height:raw.height,rgba:raw.data};if(q.vectorMode==='full')for(let i=0;i<p.rgba.length;i+=4)p.rgba.set([210,20,20,255],i);if(q.vectorMode==='shift')for(let i=0;i<p.rgba.length;i+=4)for(let c=0;c<3;c++)p.rgba[i+c]=Math.max(0,p.rgba[i+c]-10);return p;}finally{URL.revokeObjectURL(u);}},
renderPng:async(svg,w,h)=>{const p=await q.raster.renderToPixels(svg,w,h);const src=await pixelsPng({width:p.width,height:p.height,data:p.rgba});return new Uint8Array(await (await fetch(src)).arrayBuffer());}};
q.noise=()=>{const c=document.createElement('canvas');c.width=c.height=256;const x=c.getContext('2d'),p=x.createImageData(256,256);let seed=71;for(let i=0;i<p.data.length;i+=4){for(let k=0;k<3;k++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;p.data[i+k]=seed>>>24;}p.data[i+3]=255;}x.putImageData(p,0,0);return c.toDataURL();};
const nodeTypes={enhanceLocal:EnhanceLocalNode};function View(){const nodes=useBoard(s=>s.nodes);const legacy=useUi(s=>s.mediaEdit?.nodeId==='legacy');return <ReactFlowProvider><div style={{position:'absolute',inset:0}}><ReactFlow nodes={nodes.filter(n=>n.id==='enhance')} nodeTypes={nodeTypes} defaultViewport={{x:100,y:90,zoom:1}} nodesDraggable={false} proOptions={{hideAttribution:true}}/><EnhanceConfigPanel/>{legacy?<div className='legacy-mask-test' style={{position:'absolute',top:50,left:580,width:400}}><EditSurface id='legacy' src={q.input}><img src={q.input} style={{display:'block',width:'100%'}}/></EditSurface></div>:null}</div></ReactFlowProvider>;}
// 先完成单例初始化，真实 runFlow 读取任务账本时不会覆盖验收画布与连接设置。
await useBoard.getState().init();q.setup();createRoot(document.getElementById('root')).render(<React.StrictMode><View/></React.StrictMode>);q.ready=true;`;
await fs.writeFile(join(cache,'engines.tsx'),source);
await fs.writeFile(join(cache,'index.html'),'<!doctype html><html data-theme="light"><meta charset="utf-8"><title>三种放大方式验收</title><div id="root"></div><script type="module" src="./engines.tsx"></script></html>');
const cases=new Map(),sockets=new Set();let serial=0,server,browser,page,vosrCase;
const selected=process.env.MOMO_QA_SKIN_ONLY ? '皮肤质感' : process.argv.find(arg=>arg.startsWith('--case='))?.slice(7);
const checks=[],screenshots=[],errors=[],requests=[],remote=[];
function schema(){const loader=values=>({input:{required:{model:[values],device:[['cuda:0','cpu']]},optional:{cache_model:['BOOLEAN',{default:false}],offload_device:[['none','cpu']]}},output:[]});return {
 LoadImage:{input:{required:{image:[['image.png'],{image_upload:true}]}},output:['IMAGE','MASK']},
 SeedVR2LoadDiTModel:{...loader(['seedvr2_ema_3b-Q4_K_M.gguf','seedvr2_ema_7b-Q4_K_M.gguf']),output:['SEEDVR2_DIT']},
 SeedVR2LoadVAEModel:{...loader(['ema_vae_fp16.safetensors']),output:['SEEDVR2_VAE']},
 SeedVR2VideoUpscaler:{input:{required:{image:['IMAGE'],dit:['SEEDVR2_DIT'],vae:['SEEDVR2_VAE'],seed:['INT',{default:42,min:0,max:4294967295}],resolution:['INT',{default:96,min:2,max:16384,step:2}],max_resolution:['INT',{default:128,min:2,max:16384,step:2}],batch_size:['INT',{default:1,min:1,max:10}]}},output:['IMAGE']},
 PreviewImage:{input:{required:{images:['IMAGE']}},output:[],output_node:true},
};}
function fixture(patch={}){const id='case'+(++serial),f={id,info:schema(),submissions:[],interrupts:0,clears:0,stats:0,objects:0,cancellations:0,...patch};f.host=`http://127.0.0.1:${port}/comfy/${id}`;
 if(patch.vosr){Object.assign(f.info,{VOSR2ModelLoader:{input:{required:{model:[['VOSR2']],dtype:[['bf16']]}},output:['VOSR2_MODEL']},VOSR2Upscale:{input:{required:{image:['IMAGE'],model:['VOSR2_MODEL'],upscale:['INT',{min:2,max:4}],seed:['INT',{default:42}]}},output:['IMAGE']},JoinImageWithAlpha:{input:{required:{image:['IMAGE'],alpha:['MASK']}},output:['IMAGE']},ThresholdMask:{input:{required:{mask:['MASK'],value:['FLOAT']}}},EmptyImage:{input:{required:{width:['INT'],height:['INT'],batch_size:['INT'],color:['INT']}}},ImageCompositeMasked:{input:{required:{destination:['IMAGE'],source:['IMAGE'],x:['INT'],y:['INT'],resize_source:['BOOLEAN'],mask:['MASK']}}}});f.host=`http://127.0.0.1:${port}`;vosrCase=f;}
 cases.set(id,f);return f;}
function json(res,value,status=200){res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value));}
function frame(socket,data){const b=Buffer.from(JSON.stringify(data)),header=b.length<126?Buffer.from([129,b.length]):Buffer.from([129,126,b.length>>8,b.length&255]);socket.write(Buffer.concat([header,b]));}
const plugin={name:'enhance-u7-offline',enforce:'pre',async load(id){
 const p=id.replaceAll('\\','/');
 // 仅公开真实缓存函数供验收，不加载或改写用户的 Agent 持久任务。
 if(p.endsWith('/src/core/runner.ts'))return (await fs.readFile(id,'utf8'))+'\nexport {sigOf as qaSigOf,hasFreshOutput as qaHasFreshOutput};';
 if(p.endsWith('/src/core/localModelRegistry.ts'))return `export const LOCAL_MODELS=[];export const modelStatus=async()=>({downloaded:true});export const modelFilePath=async id=>'/qa/'+id;export const bundledModelPath=modelFilePath;export const resolveLocalModel=async id=>({path:'/qa/'+id,model:{scale:4,displayName:'离线本地主模型',license:'测试桩'}});`;
 if(p.endsWith('/src/core/sound.ts'))return 'export const notifyDone=()=>{};export const notifyError=()=>{};';
 if(p.endsWith('/src/core/services/http.ts'))return (await fs.readFile(id,'utf8')).replace(/import \{ isTauri, errMsg \} from "\.\.\/utils.ts";/,"import {errMsg} from '../utils.ts';const isTauri=false;");
 if(p.endsWith('/src/core/comfyRuntime.ts'))return (await fs.readFile(id,'utf8')).replace('export async function launchComfy()', 'async function nativeLaunchComfy()')+`\nexport async function launchComfy(){globalThis.enhanceQa.launches++;}`;
 if(p.endsWith('/src/core/services/assetFiles.ts'))return (await fs.readFile(id,'utf8')).replace('export async function storeAssetFile(', 'async function nativeStoreAssetFile(').replace('export async function assetToDataUrl(', 'async function nativeAssetToDataUrl(')+`
 export async function storeAssetFile(bytes,ext,kind){const q=globalThis.enhanceQa,path='/qa/result-'+(++q.filesCount)+'.'+ext;const src=await new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.readAsDataURL(new Blob([bytes],{type:ext==='jpg'?'image/jpeg':'image/png'}));});q.files[path]=src;return {path,size:bytes.length};}
 export async function assetToDataUrl(path){return globalThis.enhanceQa.files[path]??globalThis.enhanceQa.preview;}`;
 if(p.endsWith('/src/core/enhanceVector.ts'))return `import {vectorUpscale as real} from './enhanceVector.ts?actual';export * from './enhanceVector.ts?actual';export const vectorUpscale=(src,target,options,callbacks)=>real(src,target,{...options,rasterBackend:globalThis.enhanceQa.raster},callbacks);`;
 },configureServer(s){
 s.middlewares.use(async(req,res,next)=>{
  const vosrEndpoint=vosrCase&&/^\/(?:system_stats|object_info|upload\/image|prompt|history\/|view\?|queue|api\/jobs\/|interrupt)/.test(req.url??'');
  if(!req.url?.startsWith('/comfy/')&&!vosrEndpoint)return next();
  try{const u=new URL(req.url,'http://127.0.0.1'),[, ,caseId,...tail]=u.pathname.split('/'),f=vosrEndpoint?vosrCase:cases.get(caseId),id=f?.id,endpoint=vosrEndpoint?u.pathname:'/'+tail.join('/');if(!f)return json(res,{},404);requests.push({id,endpoint});
   const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=Buffer.concat(chunks);
   if(endpoint==='/system_stats'){f.stats++;return json(res,{system:{os:'qa'},devices:[]},f.offline?503:200);}
   if(endpoint==='/object_info'){f.objects++;return json(res,f.info);}
   if(endpoint==='/upload/image')return json(res,{name:'input.png',subfolder:'momo'});
   if(endpoint==='/prompt'){const data=JSON.parse(body);assert.ok(Object.values(data.prompt).some(n=>n.class_type==='PreviewImage'));assert.ok(!Object.values(data.prompt).some(n=>n.class_type==='SaveImage'));f.submissions.push(data);f.promptId='prompt-'+f.id;if(f.reject)return json(res,{error:'VOSR 测试拒绝'},400);json(res,{prompt_id:f.promptId});
    for(const socket of sockets)if(socket.client===data.client_id){for(const [key,node] of Object.entries(data.prompt))if(!/Preview/.test(node.class_type))frame(socket,{type:'executing',data:{node:key,prompt_id:f.promptId}});f.progressDelivered=true;}
    return;
   }
   // 替身须实际发送执行事件后再宣告完成，覆盖 HTTP 提交早于 WebSocket 握手的合法顺序。
   if(endpoint.startsWith('/history/'))return json(res,f.hold||!f.vosr&&!f.progressDelivered?{}:{[f.promptId]:{status:{completed:true,status_str:'success'},outputs:{'5':{images:[{filename:f.blank?'blank.png':'normal.png',subfolder:'seedvr',type:'temp'}]}}}});
   if(endpoint==='/view'){assert.equal(u.searchParams.get('type'),'temp');res.writeHead(200,{'Content-Type':'image/png'});return res.end(f.blank?blankBytes:normalBytes);}
   if(endpoint==='/queue'&&req.method==='GET')return json(res,{queue_running:f.hold?[[0,f.promptId]]:[],queue_pending:[]});
   if(endpoint==='/queue'){f.clears++;return json(res,{});}
   if(endpoint==='/interrupt'){f.interrupts++;return json(res,{});}
   if(endpoint===`/api/jobs/${f.promptId}/cancel`){f.cancellations++;return json(res,{cancelled:true});}
   return json(res,{},404);
  }catch(error){errors.push(String(error));json(res,{error:String(error)},500);}
 });
 s.httpServer.on('upgrade',(req,socket)=>{if(!req.url?.startsWith('/comfy/'))return;const u=new URL(req.url,'http://127.0.0.1');const accept=createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n');socket.client=u.searchParams.get('clientId');sockets.add(socket);for(const f of cases.values())for(const submission of f.submissions)if(submission.client_id===socket.client){for(const [key,node]of Object.entries(submission.prompt))if(!/Preview/.test(node.class_type))frame(socket,{type:'executing',data:{node:key,prompt_id:f.promptId}});f.progressDelivered=true;}socket.on('data',d=>{if((d[0]&15)===8)socket.end(Buffer.from([136,0]));});socket.on('close',()=>sockets.delete(socket));socket.on('error',()=>{});});
}};
const include=['react','react/jsx-runtime','react/jsx-dev-runtime','react-dom','react-dom/client','zustand','zustand/shallow','zustand/react/shallow','nanoid','@xyflow/react','ag-psd','jszip','pdf-lib','pdfjs-dist','opencc-js','@tauri-apps/api/core','@tauri-apps/api/path','@tauri-apps/plugin-fs','@tauri-apps/plugin-store','@tauri-apps/plugin-http'];
let normalBytes,blankBytes;
async function test(name,fn){if(selected&&!new RegExp(selected).test(name))return;const start=performance.now();try{await fn();checks.push({name,exitCode:0,ms:performance.now()-start});console.log('通过：'+name);}catch(e){checks.push({name,exitCode:1,error:e.stack});console.error('失败：'+name+'\n'+e.stack);}}
async function setup(patch={},f){await page.keyboard.press('Escape');await page.evaluate(({patch,host,clock})=>{if(clock){Date.__qaNow??=Date.now.bind(Date);Date.now=()=>Date.__qaNow()+clock;}const q=window.enhanceQa;q.setup(patch);if(host)q.useSettings.getState().update('comfy',{...q.useSettings.getState().settings.comfy,host});}, {patch,host:f?.host,clock:f?.vosr?serial*61000:0});}
async function run(patch={},f){await setup(patch,f);await page.evaluate(()=>window.enhanceQa.run());return page.evaluate(()=>window.enhanceQa.data());}
async function shot(name){await page.mouse.move(0,0);await page.screenshot({path:join(evidence,name),animations:'disabled'});screenshots.push(name);}
try{
 server=await createServer({configFile:false,root,cacheDir:join(cache,'vite'),plugins:[plugin],esbuild:{jsx:'automatic'},optimizeDeps:{entries:[],noDiscovery:true,include},logLevel:'error',server:{host:'127.0.0.1',port,strictPort:true,open:false,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}}});if(process.argv.includes('--no-listen'))await prepareVirtualVite(server,port);await server.listen();
 browser=await chromium.launch({headless:true});page=await browser.newPage({viewport:{width:1440,height:960}});page.setDefaultTimeout(20000);
 page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.request().url().startsWith(`http://127.0.0.1:${port}/`)||/^(data:|blob:)/.test(r.request().url())?r.continue():(remote.push(r.request().url()),r.abort()));
 await page.addInitScript(()=>{const q=window.enhanceQa={calls:[],files:{},filesCount:0,launches:0},storePaths=new Map(),stores=new Map();window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:'qa'},currentWebview:{label:'qa'}},convertFileSrc:path=>q.files[path]??q.preview,transformCallback:()=>1,unregisterCallback:()=>{},invoke:async(cmd,args={},options={})=>{q.calls.push(cmd);
  if(cmd==='plugin:fs|write_file'){const path=decodeURIComponent(options.headers.path);q.files[path]=await new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.readAsDataURL(new Blob([args],{type:'image/png'}));});q.staged??=[];q.staged.push(path);return;}
  if(cmd==='plugin:fs|remove'){q.removed??=[];q.removed.push(args.path);delete q.files[args.path];return;}
  if(cmd==='skin_texture_cancel'){q.skinCancelled??=[];q.skinCancelled.push(args.taskId);q.releaseSkin?.();return;}
  if(cmd==='skin_texture_run'){
    q.skinRequests??=[];q.skinRequests.push({...args,onEvent:undefined});q.skinBase=q.files[args.basePath];
    if(q.skinHold)await new Promise(resolve=>q.releaseSkin=resolve);
    if(q.skinThrows)throw Error('FaceUpDAT 测试推理失败');
    const reason=q.skinReason??'applied',applied=reason==='applied',outPath=applied?'G:/qa/skin-faceupdat-output.png':args.basePath;
    q.skinMask=args.maskPath?q.files[args.maskPath]:undefined;if(applied)q.files[outPath]=q.skinUseBase?q.skinBase:q.preview;
    return {outPath,width:128,height:96,applied,reason,faceCount:reason==='no-face'?0:1,skinPixels:applied?340:0,lumaHfRmsBefore:2,lumaHfRmsAfter:applied?2.4:2,elapsedMs:140,model:'4xFaceUpDAT_fp32_opset17.onnx',backend:'原生命令替身',timings:{detectionMs:10,loadMs:20,inferenceMs:80,compositeMs:20,writeMs:10},previewRect:{x:.2,y:.2,w:.6,h:.6}};
  }if(cmd==='enhance_upscale')return {outPath:q.preview,width:128,height:96,elapsedMs:3000,tiles:1,tileSizeUsed:384,estimatedVramMb:300,backend:'离线桩',pipeline:'原图推理；平坦区去纹理',steps:['原图推理','平坦区去纹理'],quality:null,fidelity:null,analysisPath:null,vectorGuidePath:null,faceReport:null};if(cmd==='layer_export_rgb_tiff'){q.lastTiff=args;q.files[args.outPath]=q.preview;return {path:args.outPath};}if(cmd==='plugin:resources|close')return null;if(cmd==='plugin:path|join')return args.paths.join('/');if(cmd==='plugin:path|resolve_directory')return 'G:/qa';if(cmd==='plugin:fs|exists')return true;
  // 任务账本会保存后重新读取；IPC 边界用按文件隔离的内存存储，仍不接触用户数据。
  if(cmd==='plugin:store|load'){const rid=storePaths.get(args.path)??storePaths.size+1;storePaths.set(args.path,rid);if(!stores.has(rid))stores.set(rid,new Map());return rid;}
  if(cmd==='plugin:store|set'){stores.get(args.rid).set(args.key,structuredClone(args.value));return;}
  if(cmd==='plugin:store|get'){const store=stores.get(args.rid);return [structuredClone(store.get(args.key)??null),store.has(args.key)];}
  if(cmd.startsWith('plugin:store|'))return cmd.endsWith('|entries')?[...stores.get(args.rid).entries()]:null;throw Error('未预期IPC '+cmd);}};});
 if(process.argv.includes('--no-listen'))await routeVirtualServer(page,server.httpServer,port);
 await page.goto(`http://127.0.0.1:${port}/${relative(root,join(cache,'index.html')).replaceAll('\\','/')}`,{timeout:120000});await page.waitForFunction(()=>window.enhanceQa?.ready);
 const pics=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=128;c.height=96;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,128,96);return {blank:c.toDataURL(),normal:window.enhanceQa.preview};});normalBytes=Buffer.from(pics.normal.split(',')[1],'base64');blankBytes=Buffer.from(pics.blank.split(',')[1],'base64');
 await test('旧节点缺方式仍走本地，摘要详情保留',async()=>{const d=await run();assert.equal(d.status,'done',JSON.stringify(d));assert.match(d.report,/本地处理|去纹理/);assert.match(d.reportDetail,/方式：本地放大/);assert.match(await page.getByRole('button',{name:'方式',exact:true}).textContent(),/本地放大/);});
 await test('VOSR 正常入口只走指定模型，报告及入库写实际方式',async()=>{
  const f=fixture({vosr:true});const before=await page.evaluate(()=>window.enhanceQa.calls.filter(c=>c==='enhance_upscale').length);const d=await run({engine:'vosr'},f);
  assert.equal(d.status,'done',JSON.stringify(d));assert.equal(d.resultEngine,'vosr');assert.match(d.report,/VOSR 超分 · 2×/);for(const text of ['模型输出','目标','Alpha','各阶段耗时'])assert.ok(d.reportDetail.includes(text),text);
  assert.equal(f.submissions.length,1);assert.equal((await page.evaluate(()=>window.enhanceQa.collected))[0].model,'VOSR 2.0');assert.equal(await page.evaluate(()=>window.enhanceQa.calls.filter(c=>c==='enhance_upscale').length),before);
 });

 await test('皮肤质感关闭不调用原生命令或加载纹理模块',async()=>{
  const before=await page.evaluate(()=>window.enhanceQa.calls.filter(c=>c==='skin_texture_run').length);
  const f=fixture({vosr:true});const d=await run({engine:'vosr',skinTexture:'off'},f);
  assert.equal(d.status,'done');assert.equal(await page.evaluate(()=>window.enhanceQa.calls.filter(c=>c==='skin_texture_run').length),before);
  assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').some(row=>row.name.includes('/enhanceSkinTexture.ts'))),false,'关闭不加载质感执行模块');
  assert.equal((await page.evaluate(()=>window.enhanceQa.collected))[0].model,'VOSR 2.0');
 });
 for(const [tier,strength] of [['light',undefined],['medium',.35]])await test(`皮肤质感${tier}传参、报告、资产与裁片`,async()=>{
  const f=fixture({vosr:true});await setup({engine:'vosr',skinTexture:tier,skinTextureStrength:strength},f);
  await page.evaluate(()=>{const q=window.enhanceQa;q.skinRequests=[];q.skinReason='applied';q.removed=[];});
  await page.evaluate(()=>window.enhanceQa.run());const d=await page.evaluate(()=>window.enhanceQa.data());
  assert.equal(d.status,'done',JSON.stringify(d));assert.equal(d.skinTextureResult?.applied,true);
  const request=await page.evaluate(()=>window.enhanceQa.skinRequests[0]);assert.ok(request,'必须调用皮肤原生命令');assert.equal(request.tier,tier);assert.equal(request.strength,strength??null);
  assert.match(request.basePath,/^[A-Za-z]:/);assert.match(request.originalPath,/^[A-Za-z]:/);
  assert.equal(d.skinTextureResult.amount,strength??.8);assert.equal(d.skinTextureResult.textureGain,tier==='light'?1:1.3);assert.equal(d.skinTextureResult.residualCap,4);
  for(const text of ['皮肤质感','强度','增益','限幅','人脸','皮肤像素','高频 RMS','检测','加载','推理','合成'])assert.ok(d.reportDetail.includes(text),text);
  assert.equal((await page.evaluate(()=>window.enhanceQa.collected))[0].model,`VOSR 2.0 + FaceUpDAT 皮肤质感（${tier==='light'?'轻':'中'}）`);
  assert.ok(d.skinTextureResult.preview?.before?.startsWith('data:image/png'));assert.ok(d.skinTextureResult.preview?.after?.startsWith('data:image/png'));
  assert.ok((await page.evaluate(()=>window.enhanceQa.removed)).length>=3,'底图、源图和原生中间成品清理');
 });
 for(const [reason,pattern]of [['no-face',/未检测到人脸/],['empty-mask',/皮肤区域|空蒙版/],['misaligned',/未对齐/],['zero-strength',/强度为零|强度为 0/]])await test(`皮肤质感跳过${reason}保留底图并完成`,async()=>{
  const f=fixture({vosr:true});await setup({engine:'vosr',skinTexture:'light',skinTextureStrength:reason==='zero-strength'?0:undefined},f);
  await page.evaluate(reason=>{const q=window.enhanceQa;q.skinReason=reason;q.skinThrows=false;},reason);await page.evaluate(()=>window.enhanceQa.run());
  const d=await page.evaluate(()=>window.enhanceQa.data());assert.equal(d.status,'done',JSON.stringify(d));assert.equal(d.skinTextureResult?.applied,false);assert.equal(d.skinTextureResult?.reason,reason);assert.match(d.report,pattern);
  assert.equal(d.result,await page.evaluate(()=>window.enhanceQa.skinBase));assert.equal((await page.evaluate(()=>window.enhanceQa.collected))[0].model,'VOSR 2.0');assert.equal(f.submissions.length,1);
 });
 await test('皮肤质感原生异常保留底图且报告原因',async()=>{
  const f=fixture({vosr:true});await setup({engine:'vosr',skinTexture:'medium'},f);await page.evaluate(()=>window.enhanceQa.skinThrows=true);await page.evaluate(()=>window.enhanceQa.run());
  const d=await page.evaluate(()=>window.enhanceQa.data());assert.equal(d.status,'done');assert.equal(d.skinTextureResult?.reason,'error');assert.match(d.reportDetail,/FaceUpDAT 测试推理失败/);assert.equal(d.result,await page.evaluate(()=>window.enhanceQa.skinBase));assert.equal((await page.evaluate(()=>window.enhanceQa.collected))[0].model,'VOSR 2.0');await page.evaluate(()=>window.enhanceQa.skinThrows=false);
  assert.equal(d.skinTextureResult.metricsAvailable,false);assert.match(d.reportDetail,/原生步骤未返回/);assert.doesNotMatch(d.reportDetail,/人脸 0；皮肤像素 0/);
 });
 await test('皮肤质感取消、换源、换画布、删节点及外部守卫不采用迟到成品',async()=>{
  for(const action of ['cancel','source','board','delete','guard']){
   const f=fixture({vosr:true});await setup({engine:'vosr',skinTexture:'light',result:pics.normal},f);
   await page.evaluate(action=>{const q=window.enhanceQa;q.skinReason='applied';q.skinHold=true;q.skinRequests=[];q.staged=[];q.removed=[];q.guardFailed=false;window.pendingEnhance=(async()=>{const signal=q.beginTask('enhance','enhanceLocal');try{await q.runEnhanceLocal('enhance',action==='guard'?{assertCurrent:()=>{if(q.guardFailed)throw Error('任务已失效');}}:undefined);}finally{q.endTask('enhance',signal);}})();},action);
   await page.waitForFunction(()=>window.enhanceQa.skinRequests.length===1);
   await page.evaluate(action=>{const q=window.enhanceQa,b=q.useBoard;if(action==='cancel')q.abortNode('enhance');if(action==='source')b.getState().updateData('source',{src:q.preview});if(action==='board')b.setState({activeId:'other',nodes:[{id:'enhance',type:'enhanceLocal',position:{x:0,y:0},data:{...q.base,result:'新画布结果'}}],edges:[]});if(action==='delete')b.setState({nodes:b.getState().nodes.filter(n=>n.id!=='enhance')});if(action==='guard')q.guardFailed=true;q.releaseSkin?.();q.skinHold=false;},action);
   await page.evaluate(()=>window.pendingEnhance);assert.equal(await page.evaluate(()=>window.enhanceQa.collected.length),0,action);assert.equal(await page.evaluate(()=>{const q=window.enhanceQa;return q.staged.some(path=>path in q.files)||'G:/qa/skin-faceupdat-output.png' in q.files;}),false,'取消后临时输入和原生中间成品全部清理');
   if(action!=='delete')assert.equal((await page.evaluate(()=>window.enhanceQa.data())).result,action==='board'?'新画布结果':pics.normal,action);
  }
 });
 await test('皮肤质感只追加VOSR签名，旧方式逐字不变',async()=>{
  for(const engine of [undefined,'local','seedvr','vector','hybrid','model']){await setup({engine,skinTexture:'medium',skinTextureStrength:.4});assert.equal(await page.evaluate(()=>window.enhanceQa.qaSigOf('enhance')),'source:0:^self:balanced:c128::0:png:auto:0:auto::8');}
  await setup({engine:'vosr'});const old=await page.evaluate(()=>window.enhanceQa.qaSigOf('enhance'));assert.equal(old,'source:0:^self:balanced:c128::0:png:auto:0:auto::8:vosr');await page.evaluate(()=>window.enhanceQa.patch({skinTexture:'light'}));assert.notEqual(await page.evaluate(()=>window.enhanceQa.qaSigOf('enhance')),old);
 });

 await test('皮肤质感手工蒙版复用画笔、撤销、原图坐标与底图栅格',async()=>{
  const f=fixture({vosr:true});await setup({engine:'vosr',skinTexture:'light',skinTextureStrength:.35},f);
  await page.getByRole('button',{name:'高级',exact:true}).click();const strength=page.getByRole('spinbutton',{name:'皮肤质感强度'});await strength.fill('');await strength.blur();assert.equal((await page.evaluate(()=>window.enhanceQa.data())).skinTextureStrength,undefined);await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'调整皮肤区',exact:true}).click();const dialog=page.getByRole('dialog',{name:'调整皮肤区'});await dialog.waitFor();
  await dialog.getByRole('button',{name:'皮肤区工具',exact:true}).click();await page.getByRole('button',{name:'椭圆',exact:true}).click();
  const canvas=dialog.getByLabel('蒙版涂抹画布');await page.waitForFunction(()=>document.querySelector('.skin-mask-editor .es-mask')?.width===80);const box=await canvas.boundingBox();
  await page.mouse.move(box.x+box.width*.2,box.y+box.height*.2);await page.mouse.down();await page.keyboard.down('Shift');await page.mouse.move(box.x+box.width*.7,box.y+box.height*.7,{steps:6});await page.mouse.up();await page.keyboard.up('Shift');
  const nonzero=()=>canvas.evaluate(el=>Array.from(el.getContext('2d').getImageData(0,0,el.width,el.height).data).filter((v,i)=>i%4===3&&v>0).length);
  assert.ok(await nonzero()>0);await dialog.getByRole('button',{name:'撤销',exact:true}).click();assert.equal(await nonzero(),0);
  await page.mouse.move(box.x+box.width*.25,box.y+box.height*.25);await page.mouse.down();await page.mouse.move(box.x+box.width*.75,box.y+box.height*.75,{steps:6});await page.mouse.up();await dialog.getByRole('button',{name:'保存皮肤区',exact:true}).click();await dialog.waitFor({state:'hidden'});
  const mask=(await page.evaluate(()=>window.enhanceQa.data())).skinTextureMask;assert.equal(mask.width,80);assert.equal(mask.height,60);assert.equal(mask.source,await page.evaluate(()=>window.enhanceQa.input));
  await page.evaluate(()=>{const q=window.enhanceQa;q.skinReason='applied';q.skinThrows=false;q.skinRequests=[];});await page.evaluate(()=>window.enhanceQa.run());assert.equal((await page.evaluate(()=>window.enhanceQa.data())).status,'done');
  const pixels=await page.evaluate(async()=>{const p=await window.enhanceQa.readImagePixels(window.enhanceQa.skinMask);return {w:p.width,h:p.height,alpha:Array.from(p.data).filter((_,i)=>i%4===3),selected:Array.from(p.data).filter((v,i)=>i%4===0&&v>0).length};});assert.equal(pixels.w,128);assert.equal(pixels.h,96);assert.ok(pixels.alpha.every(v=>v===255));assert.ok(pixels.selected>0&&pixels.selected<128*96);
  await page.getByRole('button',{name:'自动皮肤区',exact:true}).click();assert.equal((await page.evaluate(()=>window.enhanceQa.data())).skinTextureMask,undefined);
 });
 await test('皮肤质感透明PNG从原生回传到成品保持Alpha',async()=>{
  const f=fixture({vosr:true});await setup({engine:'vosr',skinTexture:'light'},f);const original=await page.evaluate(()=>window.enhanceQa.input);
  await page.evaluate(()=>{const q=window.enhanceQa,c=document.createElement('canvas');c.width=80;c.height=60;const x=c.getContext('2d');x.fillStyle='rgba(120,80,60,.5)';x.fillRect(12,10,50,40);q.useBoard.getState().updateData('source',{src:c.toDataURL()});q.skinUseBase=true;q.skinReason='applied';});await page.evaluate(()=>window.enhanceQa.run());
  const alpha=await page.evaluate(async()=>{const q=window.enhanceQa;const a=await q.readImagePixels(q.skinBase),b=await q.readImagePixels(q.data().result);return {a:Array.from(a.data).filter((_,i)=>i%4===3),b:Array.from(b.data).filter((_,i)=>i%4===3)};});assert.deepEqual(alpha.b,alpha.a);assert.ok(alpha.a.some(v=>v<255));await page.evaluate(()=>window.enhanceQa.skinUseBase=false);
 });
 await test('皮肤质感三主题和窄窗：面板、高级、蒙版、结果详情',async()=>{
  const layouts=[];
  for(const [theme,width,height]of [['light',1440,960],['dark',1440,960],['black',1440,960],['light',640,860]]){
   await page.setViewportSize({width,height});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);const suffix=width===640?'narrow':theme;
   const f=fixture({vosr:true});await setup({engine:'vosr',skinTexture:'medium'},f);await page.getByRole('button',{name:'皮肤质感',exact:true}).waitFor();await shot('skin-panel-'+suffix+'.png');
   await page.getByRole('button',{name:'高级',exact:true}).click();await page.getByRole('spinbutton',{name:'皮肤质感强度'}).waitFor();await shot('skin-advanced-'+suffix+'.png');await page.keyboard.press('Escape');
   await page.getByRole('button',{name:'调整皮肤区',exact:true}).click();await page.getByRole('dialog',{name:'调整皮肤区'}).waitFor();await shot('skin-mask-'+suffix+'.png');await page.getByRole('button',{name:'取消',exact:true}).click();
   await page.evaluate(()=>{const q=window.enhanceQa;q.skinReason='applied';q.skinHold=false;});await page.evaluate(()=>window.enhanceQa.run());await page.getByText('VOSR 超分 · 皮肤质感 中',{exact:true}).waitFor();
   await page.getByRole('button',{name:'质感详情 · 局部对照',exact:true}).click();await page.getByAltText('质感处理前，同一人脸裁片').waitFor();await shot('skin-details-'+suffix+'.png');
   for(const selector of ['.enh-config-panel','.skin-detail-pop']){const b=await page.locator(selector).evaluate(el=>({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,scroll:el.scrollWidth,client:el.clientWidth}));assert.ok(b.left>=0&&b.right<=width&&b.scroll<=b.client+1,JSON.stringify(b));layouts.push({theme,width,selector,...b});}await page.keyboard.press('Escape');
  }
  await fs.writeFile(join(evidence,'skin-layouts.json'),JSON.stringify(layouts,null,2));await page.setViewportSize({width:1440,height:960});
 });
 await test('皮肤质感浏览器预览禁用并说明桌面限制',async()=>{
  const preview=await browser.newPage({viewport:{width:1000,height:850}});
  try{if(process.argv.includes('--no-listen'))await routeVirtualServer(preview,server.httpServer,port);await preview.goto(`http://127.0.0.1:${port}/${relative(root,join(cache,'index.html')).replaceAll('\\','/')}`,{timeout:120000});await preview.waitForFunction(()=>window.enhanceQa?.ready);await preview.evaluate(()=>window.enhanceQa.setup({engine:'vosr'}));assert.equal(await preview.getByRole('button',{name:'皮肤质感',exact:true}).isDisabled(),true);assert.equal(await preview.getByRole('button',{name:'调整皮肤区',exact:true}).isDisabled(),true);await preview.getByText(/皮肤质感仅桌面版支持/).waitFor();await preview.screenshot({path:join(evidence,'skin-browser-disabled.png')});}finally{await preview.close();}
 });

 await test('皮肤质感共用蒙版画笔：旧全局会话正圆、减选、撤销与清空兼容',async()=>{
  await setup({engine:'vosr'});await page.evaluate(()=>{const q=window.enhanceQa;q.useUi.getState().openMediaEdit('legacy','inpaint');q.useUi.getState().patchMediaEdit({tool:'ellipse',brush:8,mask:undefined});});
  const canvas=page.locator('.legacy-mask-test .es-mask');await canvas.waitFor();await page.waitForFunction(()=>document.querySelector('.legacy-mask-test .es-mask')?.width===80);const b=await canvas.boundingBox();
  const shape=async(x1,y1,x2,y2,key)=>{if(key)await page.keyboard.down(key);await page.mouse.move(b.x+b.width*x1,b.y+b.height*y1);await page.mouse.down();await page.mouse.move(b.x+b.width*x2,b.y+b.height*y2,{steps:5});await page.mouse.up();if(key)await page.keyboard.up(key);};
  await shape(.25,.25,.75,.7,'Shift');const bounds=await page.evaluate(async()=>{const q=window.enhanceQa,p=await q.readImagePixels(q.useUi.getState().mediaEdit.mask);let l=p.width,t=p.height,r=0,b=0;for(let y=0;y<p.height;y++)for(let x=0;x<p.width;x++)if(p.data[(y*p.width+x)*4+3]){l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);}return {w:r-l+1,h:b-t+1};});assert.equal(bounds.w,bounds.h);
  await page.evaluate(()=>window.enhanceQa.useUi.getState().patchMediaEdit({tool:'rect'}));await shape(.05,.05,.95,.95,'Alt');assert.equal(await page.evaluate(()=>window.enhanceQa.useUi.getState().mediaEdit.mask),undefined);
  await page.keyboard.press('Control+z');assert.ok(await page.evaluate(()=>window.enhanceQa.useUi.getState().mediaEdit.mask));await page.evaluate(()=>{const q=window.enhanceQa;q.useUi.getState().patchMediaEdit({clearTick:q.useUi.getState().mediaEdit.clearTick+1});});await page.waitForFunction(()=>!window.enhanceQa.useUi.getState().mediaEdit.mask);await page.evaluate(()=>window.enhanceQa.useUi.getState().closeMediaEdit());
 });

 await test('皮肤质感手工选区输入与真实运行器同序：文字、分组及多图',async()=>{
  for(const kind of ['text','group','order']){
   const f=fixture({vosr:true});await setup({engine:'vosr',skinTexture:'light'},f);
   const expected=await page.evaluate(kind=>{const q=window.enhanceQa,b=q.useBoard,source=b.getState().nodes.find(n=>n.id==='source'),enhance=b.getState().nodes.find(n=>n.id==='enhance');if(kind==='text'){b.setState({nodes:[{id:'txt',type:'prompt',position:{x:-600,y:-100},data:{text:'说明'}},source,enhance],edges:[{id:'text',source:'txt',target:'enhance'},{id:'pic',source:'source',target:'enhance'}]});return q.input;}if(kind==='group'){b.setState({nodes:[{id:'group',type:'group',position:{x:0,y:0},data:{}},{...source,parentId:'group'},enhance],edges:[{id:'pic',source:'group',target:'enhance'}]});return q.input;}b.setState({nodes:[source,{id:'first',type:'image',position:{x:-500,y:-100},data:{src:q.preview,status:'done'}},enhance],edges:[{id:'pic',source:'source',target:'enhance'},{id:'other',source:'first',target:'enhance'}]});return q.preview;},kind);
   await page.waitForFunction(()=>!document.querySelector('button[title="调整皮肤区"]')?.disabled).catch(()=>{});
   assert.equal(await page.getByRole('button',{name:'调整皮肤区',exact:true}).isDisabled(),false,kind);await page.getByRole('button',{name:'调整皮肤区',exact:true}).click();const image=page.getByAltText('原图皮肤选区');await image.waitFor();assert.equal(await image.getAttribute('src'),expected,kind);await page.getByRole('button',{name:'取消',exact:true}).click();
  }
 });
 await test('VOSR 失败保留旧成品，不回退本地或其他模型',async()=>{
  const f=fixture({vosr:true,reject:true});const old={result:pics.normal,resultW:128,resultH:96,resultEngine:'local',report:'旧结果',reportDetail:'旧详情',fidelityScore:94};const d=await run({engine:'vosr',...old},f);
  assert.equal(d.status,'error',JSON.stringify(d));for(const [key,value]of Object.entries(old))assert.equal(d[key],value,key);assert.match(d.error,/VOSR|ComfyUI/);assert.equal(f.submissions.length,1);
 });
 await test('VOSR 面板只显示有效参数，并显示未就绪原因与倍率提示',async()=>{
  const f=fixture({vosr:true});await setup({},f);await page.getByRole('button',{name:'方式',exact:true}).click();await page.getByRole('button',{name:/VOSR 超分.*通过本机/}).click();await page.getByText('本机 ComfyUI VOSR 超分 已就绪',{exact:true}).waitFor();
  assert.equal((await page.evaluate(()=>window.enhanceQa.data())).engine,'vosr');assert.equal(await page.getByRole('button',{name:'高级',exact:true}).count(),1);await page.getByRole('button',{name:'皮肤质感',exact:true}).waitFor();assert.equal(await page.locator('.enh-preset-control,.enh-est').count(),0);
  await page.getByRole('button',{name:'目标尺寸',exact:true}).waitFor();await page.getByRole('button',{name:'输出格式',exact:true}).waitFor();await page.getByText(/按目标选最小可达的 2–4/).waitFor();
  const offline=fixture({vosr:true,offline:true});await setup({engine:'vosr'},offline);await page.getByRole('button',{name:'重新检查',exact:true}).click();await page.getByText(/ComfyUI 未启动或已离线/).waitFor();assert.equal(offline.submissions.length,0);
  offline.offline=false;delete offline.info.JoinImageWithAlpha;await page.getByRole('button',{name:'重新检查',exact:true}).click();await page.getByText(/缺少 VOSR 超分 所需节点：JoinImageWithAlpha/).waitFor();
 });
 await test('VOSR 三主题、窄窗口面板与结果截图无横向溢出',async()=>{
  const layouts=[];
  for(const [theme,width,height] of [['light',1440,960],['dark',1440,960],['black',1440,960],['light',760,780]]){
   await page.setViewportSize({width,height});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);const suffix=width===760?'narrow':theme;
   const f=fixture({vosr:true});await setup({engine:'vosr'},f);await page.getByRole('button',{name:'重新检查',exact:true}).click();await page.getByText('本机 ComfyUI VOSR 超分 已就绪',{exact:true}).waitFor();await shot('vosr-panel-'+suffix+'.png');
   await page.getByRole('button',{name:'方式',exact:true}).click();await shot('vosr-engines-'+suffix+'.png');await page.keyboard.press('Escape');
   await setup({engine:'vosr',status:'done',result:pics.normal,resultEngine:'vosr',report:'VOSR 2.0 · 4× · 12.3 秒',reportDetail:'方式：VOSR 超分；模型 4× 后重采样到目标（布局桩）'},f);await shot('vosr-result-'+suffix+'.png');
   await page.locator('.enh-fidelity').filter({hasText:/^VOSR 超分$/}).waitFor();const box=await page.locator('.enh-config-panel').evaluate(el=>({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,scroll:el.scrollWidth,width:el.clientWidth}));assert.ok(box.left>=0&&box.right<=width&&box.scroll<=box.width+1,JSON.stringify(box));layouts.push({theme,viewport:width,...box});
  }
  await fs.writeFile(join(evidence,'vosr-layouts.json'),JSON.stringify(layouts,null,2));await page.setViewportSize({width:1440,height:960});
 });
 await test('VOSR 换源、删节点和换画布取消本任务且不写回',async()=>{
  for(const kind of ['source','delete','board']){const f=fixture({vosr:true,hold:true});await setup({engine:'vosr',result:pics.normal},f);const before=await page.evaluate(()=>window.enhanceQa.collected.length);await page.evaluate(()=>{window.pendingEnhance=window.enhanceQa.run();});await page.waitForFunction(()=>window.enhanceQa.data().progress?.includes('排队'));assert.equal(f.submissions.length,1);
   await page.evaluate(kind=>{const q=window.enhanceQa,b=q.useBoard;if(kind==='source')b.getState().updateData('source',{src:q.preview});if(kind==='delete')b.setState({nodes:b.getState().nodes.filter(n=>n.id!=='enhance')});if(kind==='board'){const nodes=[{id:'enhance',type:'enhanceLocal',position:{x:0,y:0},data:{...q.base,engine:'vosr',report:'新画布',result:'新结果'}}];b.setState({activeId:'other',nodes,edges:[]});}},kind);
   await page.evaluate(()=>window.pendingEnhance);assert.equal(f.cancellations,1);assert.equal(f.interrupts,0);assert.equal(f.clears,0);assert.equal(await page.evaluate(()=>window.enhanceQa.collected.length),before);
   if(kind==='board')assert.equal(await page.evaluate(()=>window.enhanceQa.data().result),'新结果');if(kind==='source'){assert.equal(await page.evaluate(()=>window.enhanceQa.data().result),pics.normal);assert.equal(await page.evaluate(()=>window.enhanceQa.data().status),'idle','原任务结束后应可再次运行');}
  }
 });
 // 手写升级前的完整签名，避免用当前实现给旧画布夹具盖章而漏掉格式变更。
 for(const engine of [undefined,'local','seedvr','vector','hybrid','model'])await test(`旧画布签名兼容：${engine??'缺省方式'}`,async()=>{
  const f=fixture();
  for(const [patch,inputSig]of [
   [{},'source:0:^self:balanced:c128::0:png:auto:0:auto::8'],
   [{target:'4k'},'source:0:^self:balanced:4k::0:png:auto:0:auto::8'],
   [{target:{mode:'print',wMm:25.4,hMm:19.05,dpi:128},outputFormat:'tiff',bitDepth:16},'source:0:^self:balanced:print:25.4×19.05@128::0:tiff:auto:0:auto::16'],
  ]){
   await setup({engine,...patch,status:'done',result:pics.normal,inputSig},f);
   const state=await page.evaluate(()=>{const q=window.enhanceQa;return {signature:q.qaSigOf('enhance'),dirty:q.isNodeDirty('enhance'),fresh:q.qaHasFreshOutput(q.useBoard.getState().nodes.find(n=>n.id==='enhance'))};});
   assert.equal(state.signature,inputSig,'未改参数的旧节点签名必须逐字符一致');assert.equal(state.dirty,false);assert.equal(state.fresh,true);
  }
 });
 await test('local 与 VOSR 互切判脏，runFlow 成功统一盖章后保持新鲜',async()=>{
  const inputSig='source:0:^self:balanced:c128::0:png:auto:0:auto::8',f=fixture({vosr:true});
  await setup({engine:'local',status:'done',result:pics.normal,inputSig},f);
  await page.evaluate(()=>window.enhanceQa.patch({engine:'vosr'}));
  const cacheState=()=>page.evaluate(()=>{const q=window.enhanceQa;return {signature:q.qaSigOf('enhance'),inputSig:q.data().inputSig,dirty:q.isNodeDirty('enhance'),fresh:q.qaHasFreshOutput(q.useBoard.getState().nodes.find(n=>n.id==='enhance'))};});
  const changed=await cacheState();assert.notEqual(changed.signature,inputSig);assert.equal(changed.dirty,true);assert.equal(changed.fresh,false);
  assert.equal(await page.evaluate(()=>window.enhanceQa.runFlow('enhance')),true);
  const d=await page.evaluate(()=>window.enhanceQa.data());assert.equal(d.status,'done');assert.equal(d.resultEngine,'vosr');assert.equal(f.submissions.length,1);
  const completed=await cacheState();assert.equal(completed.inputSig,changed.signature,'必须由真实 gated 路径盖章');assert.equal(completed.signature,changed.signature);assert.equal(completed.dirty,false);assert.equal(completed.fresh,true);
  await page.evaluate(()=>window.enhanceQa.patch({engine:'local'}));const local=await cacheState();assert.equal(local.signature,inputSig);assert.equal(local.dirty,true);assert.equal(local.fresh,false);
 });
 await test('VOSR 运行中改方式清理原任务终态，允许再次增强',async()=>{
  const f=fixture({vosr:true,hold:true});await setup({engine:'vosr',result:pics.normal},f);await page.evaluate(()=>{window.pendingEnhance=window.enhanceQa.run();});await page.waitForFunction(()=>window.enhanceQa.data().progress?.includes('排队'));
  await page.evaluate(()=>window.enhanceQa.patch({engine:'local'}));f.hold=false;await page.evaluate(()=>window.pendingEnhance);const d=await page.evaluate(()=>window.enhanceQa.data());assert.equal(d.status,'idle');assert.equal(d.result,pics.normal);assert.equal(f.cancellations,1);
  await page.evaluate(()=>window.enhanceQa.run());assert.equal(await page.evaluate(()=>window.enhanceQa.data().status),'done');assert.equal(await page.evaluate(()=>window.enhanceQa.data().resultEngine),'local');
 });
 await test('SeedVR2图片下架：旧成品与签名保留、参数只读、重跑拒绝且不探活',async()=>{
  const f=fixture();await setup({engine:'seedvr',status:'done',result:pics.normal,resultEngine:'seedvr',seedvrDitModel:'seedvr2_ema_7b-Q4_K_M.gguf',report:'SeedVR2 7B · 旧成品',reportDetail:'历史详细记录'},f);
  const before=await page.evaluate(()=>({data:window.enhanceQa.data(),sig:window.enhanceQa.qaSigOf('enhance'),calls:window.enhanceQa.calls.filter(c=>c==='enhance_upscale').length}));
  await page.getByRole('status').filter({hasText:'已下架'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'目标尺寸',exact:true}).isDisabled(),true);
  assert.equal(await page.getByRole('button',{name:'输出格式',exact:true}).isDisabled(),true);
  await page.getByRole('button',{name:'高级',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'DiT 模型',exact:true}).count(),0);await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'增强',exact:true}).click();
  assert.ok(await page.evaluate(()=>window.enhanceQa.useUi.getState().toasts.some(t=>t.msg==='此方式已下架，请先选择新的放大方式')));
  await page.evaluate(()=>window.enhanceQa.run());
  assert.deepEqual(await page.evaluate(()=>window.enhanceQa.data()),before.data);
  assert.equal(await page.evaluate(()=>window.enhanceQa.qaSigOf('enhance')),before.sig);
  assert.equal(await page.evaluate(()=>window.enhanceQa.calls.filter(c=>c==='enhance_upscale').length),before.calls);
  assert.equal(f.stats,0);assert.equal(f.objects,0);assert.equal(f.submissions.length,0);
  for(const theme of ['light','dark','black']){await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await shot('seedvr-retired-'+theme+'.png');}
  await page.setViewportSize({width:760,height:780});await shot('seedvr-retired-narrow.png');
  const box=await page.locator('.enh-config-panel').evaluate(el=>({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,width:el.clientWidth,scroll:el.scrollWidth}));
  assert.ok(box.left>=0&&box.right<=760&&box.scroll<=box.width+1,JSON.stringify(box));await page.setViewportSize({width:1440,height:960});
  await page.getByRole('button',{name:'方式',exact:true}).click();assert.equal(await page.getByRole('button',{name:/^SeedVR2/}).count(),0);
  await page.getByRole('button',{name:/^本地放大/}).click();assert.equal(await page.evaluate(()=>window.enhanceQa.data().engine),'local');
  assert.equal(await page.evaluate(()=>window.enhanceQa.data().result),before.data.result);
  await page.evaluate(()=>document.documentElement.dataset.theme='light');
 });
 // 只在隔离测试页关闭标记，以下实测保留图片实现仍能完整运行；不更改产品清单。
 await page.evaluate(()=>{window.enhanceQa.ENHANCE_ENGINES.find(e=>e.value==='seedvr').retired=false;});
 await test('三种方式的控件显隐与节点参数持久化',async()=>{
  await setup();await page.getByRole('button',{name:'高级',exact:true}).click();assert.equal(await page.locator('.gp-scope').getByText('Tile 边长',{exact:false}).count(),1);await page.keyboard.press('Escape');
  const f=fixture();await setup({engine:'seedvr'},f);await page.getByRole('button',{name:'高级',exact:true}).click();await page.getByRole('button',{name:'DiT 模型',exact:true}).waitFor();assert.equal(await page.locator('.enh-preset-control').count(),0);assert.equal(await page.locator('.gp-scope').getByText('Tile 边长',{exact:false}).count(),0);await page.getByRole('button',{name:'DiT 模型',exact:true}).click();await page.getByRole('button',{name:/seedvr2_ema_7b/}).click();assert.match((await page.evaluate(()=>window.enhanceQa.data())).seedvrDitModel,/7b/);
  await setup({engine:'vector'});await page.getByRole('button',{name:'高级',exact:true}).click();await page.getByRole('button',{name:'颜色数',exact:true}).click();await page.getByRole('button',{name:'24 色',exact:true}).click();assert.equal((await page.evaluate(()=>window.enhanceQa.data())).vectorColorCount,24);assert.equal(await page.locator('.enh-preset-control').count(),0);assert.equal(await page.locator('.enh-est').count(),0);await page.keyboard.press('Escape');
 });
 await test('SeedVR2 在线与 60 秒缓存，不轮询',async()=>{const f=fixture();await setup({engine:'seedvr'},f);await page.getByRole('status').filter({hasText:'ComfyUI 已连接'}).waitFor();await page.getByRole('button',{name:'高级',exact:true}).click();await page.getByRole('button',{name:'DiT 模型',exact:true}).waitFor();assert.equal(f.stats,1);assert.equal(f.objects,1);await page.keyboard.press('Escape');await shot('seedvr-online.png');});
 await test('未启动显示现有启动入口，缺模型显示中文原因',async()=>{const offline=fixture({offline:true});await setup({engine:'seedvr'},offline);await page.getByRole('button',{name:'启动 ComfyUI',exact:true}).waitFor();await shot('seedvr-offline.png');await page.getByRole('button',{name:'启动 ComfyUI',exact:true}).click();assert.equal(await page.evaluate(()=>window.enhanceQa.launches),1);const missing=fixture();missing.info.SeedVR2LoadDiTModel.input.required.model[0]=[];await setup({engine:'seedvr'},missing);await page.getByText(/SeedVR2 没有可用的 DiT/).waitFor();const d=await page.evaluate(async()=>{await window.enhanceQa.run();return window.enhanceQa.data();});assert.equal(d.status,'error');assert.match(d.error,/可把方式改为本地放大/);});
 await test('SeedVR2 正常临时结果入库，摘要含模型和阶段详情',async()=>{const f=fixture();const d=await run({engine:'seedvr'},f);assert.equal(d.status,'done',JSON.stringify(d));assert.match(d.report,/SeedVR2 3B/);for(const text of ['实际请求','无需对齐','疑似预热：否','各阶段耗时','加载模型'])assert.ok(d.reportDetail.includes(text),text);const assets=await page.evaluate(()=>window.enhanceQa.collected);assert.equal(assets.length,1);assert.match(assets[0].model,/SeedVR2/);assert.equal(f.submissions.length,1);await shot('seedvr-result.png');});
 await test('SeedVR2 读取已选模型，JPEG真实编码与TIFF命令接线',async()=>{
  const f=fixture(),d=await run({engine:'seedvr',seedvrDitModel:'seedvr2_ema_7b-Q4_K_M.gguf',outputFormat:'jpeg'},f);assert.equal(d.status,'done',JSON.stringify(d));assert.equal(f.submissions[0].prompt['2'].inputs.model,'seedvr2_ema_7b-Q4_K_M.gguf');assert.match(d.report,/SeedVR2 7B/);assert.match((await page.evaluate(()=>window.enhanceQa.collected))[0].src,/^data:image\/jpeg;/);
  const f2=fixture(),tiff=await run({engine:'seedvr',outputFormat:'tiff',target:{mode:'print',wMm:25.4,hMm:19.05,dpi:128}},f2);assert.equal(tiff.status,'done',JSON.stringify(tiff));const args=await page.evaluate(()=>window.enhanceQa.lastTiff);assert.equal(args.dpi,128);assert.match(args.pngPath,/\.png$/);assert.match(args.outPath,/\.tif$/);
 });
 await test('SeedVR2 缺节点的中文原因直接显示，不静默回退',async()=>{const f=fixture();delete f.info.SeedVR2LoadVAEModel;await setup({engine:'seedvr'},f);await page.getByText(/ComfyUI 未安装或未加载所需 SeedVR2 节点/).waitFor();const before=await page.evaluate(()=>window.enhanceQa.calls.filter(c=>c==='enhance_upscale').length);await page.evaluate(()=>window.enhanceQa.run());const d=await page.evaluate(()=>window.enhanceQa.data());assert.equal(d.status,'error');assert.match(d.error,/SeedVR2LoadVAEModel/);assert.equal(await page.evaluate(()=>window.enhanceQa.calls.filter(c=>c==='enhance_upscale').length),before);});
 await test('SeedVR2 空白只补跑本地一次，并明确报告原因',async()=>{const f=fixture({blank:true});const before=await page.evaluate(()=>window.enhanceQa.calls.filter(c=>c==='enhance_upscale').length);const d=await run({engine:'seedvr'},f);assert.equal(d.status,'done',JSON.stringify(d));assert.match(d.report,/已改用本地/);assert.match(d.reportDetail,/SeedVR2 输出空白，已改用本地放大/);assert.match(d.reportDetail,/实际请求：短边 96/);assert.match(d.reportDetail,/未采用、未执行尺寸对齐/);assert.match(d.reportDetail,/seedvr2_ema_3b-Q4_K_M.gguf/);assert.equal(f.submissions.length,1);assert.equal(await page.evaluate(()=>window.enhanceQa.calls.filter(c=>c==='enhance_upscale').length),before+1);});
 await test('加载超过60秒提示，120秒疑似预热只进入结果报告',async()=>{
  const f=fixture({hold:true});await setup({engine:'seedvr'},f);
  await page.evaluate(()=>{window.pendingEnhance=window.enhanceQa.run();});
  await page.waitForFunction(()=>window.enhanceQa.data().progress?.includes('加载模型与初始化'));
  await page.evaluate(()=>{const q=window.enhanceQa;q.realNow=performance.now.bind(performance);q.clock=61_000;performance.now=()=>q.realNow()+q.clock;});
  try{await page.waitForFunction(()=>window.enhanceQa.data().progress?.includes('正在加载模型，首次较慢'));await shot('seedvr-loading.png');await page.evaluate(()=>window.enhanceQa.clock=125_000);f.hold=false;await page.evaluate(()=>window.pendingEnhance);const d=await page.evaluate(()=>window.enhanceQa.data());assert.equal(d.status,'done',JSON.stringify(d));assert.match(d.report,/含预热/);assert.match(d.reportDetail,/疑似预热：是/);}
  finally{await page.evaluate(()=>{performance.now=window.enhanceQa.realNow;});f.hold=false;}
 });
 await test('SeedVR2 取消中断 ComfyUI，不触发本地回退',async()=>{const f=fixture({hold:true});await setup({engine:'seedvr'},f);const before=await page.evaluate(()=>window.enhanceQa.calls.filter(c=>c==='enhance_upscale').length);await page.evaluate(()=>{window.pendingEnhance=window.enhanceQa.run();});await page.waitForFunction(()=>window.enhanceQa.data().status==='running'&&window.enhanceQa.data().progress?.includes('SeedVR2'));await new Promise(r=>setTimeout(r,1500));assert.equal(f.submissions.length,1);await page.evaluate(async()=>{window.enhanceQa.abortNode('enhance');await window.pendingEnhance;});assert.equal((await page.evaluate(()=>window.enhanceQa.data())).status,'idle');assert.equal(f.interrupts,1);assert.equal(f.clears,1);assert.equal(await page.evaluate(()=>window.enhanceQa.calls.filter(c=>c==='enhance_upscale').length),before);});
 await test('矢量适用输出 PNG 与 SVG 同组收录',async()=>{await page.evaluate(()=>window.enhanceQa.vectorMode='normal');const d=await run({engine:'vector'});assert.equal(d.status,'done',JSON.stringify(d));const assets=await page.evaluate(()=>window.enhanceQa.collected);assert.deepEqual(assets.map(a=>a.kind),['image','vector']);assert.equal(assets[0].group.groupId,assets[1].group.groupId);assert.match(d.report,/矢量 · \d+ 对象/);assert.match(d.reportDetail,/原尺寸回评：MAE/);await shot('vector-result.png');});
 await test('矢量完整回评拒绝不入报错中心，清除旧结果',async()=>{await page.evaluate(()=>window.enhanceQa.vectorMode='full');const errorsBefore=await page.evaluate(()=>window.enhanceQa.useUi.getState().errlog.length);const d=await run({engine:'vector',result:'旧结果',report:'旧摘要'});assert.equal(await page.evaluate(()=>window.enhanceQa.useUi.getState().errlog.length),errorsBefore);assert.equal(d.status,'idle',JSON.stringify(d));assert.equal(d.result,undefined);assert.match(d.blockedReason,/建议改用本地放大/);assert.match(d.reportDetail,/原尺寸回评：MAE/);assert.equal((await page.evaluate(()=>window.enhanceQa.collected)).length,0);assert.equal(d.error,undefined);await shot('vector-blocked.png');});
 await test('矢量快速预检在完整几何之前拒绝纹理',async()=>{await setup({engine:'vector'});await page.evaluate(()=>{window.enhanceQa.useBoard.getState().updateData('source',{src:window.enhanceQa.noise()});window.enhanceQa.vectorMode='normal';});await page.evaluate(()=>window.enhanceQa.run());const d=await page.evaluate(()=>window.enhanceQa.data());assert.equal(d.status,'idle',JSON.stringify(d));assert.match(d.blockedReason,/快速预检/);assert.match(d.reportDetail,/未进入完整矢量化/);});
 await test('颜色偏移只提醒仍出图，详情与悬停一致',async()=>{await page.evaluate(()=>window.enhanceQa.vectorMode='shift');const d=await run({engine:'vector'});assert.equal(d.status,'done',JSON.stringify(d));assert.match(d.reportDetail,/部分大面积颜色与原图有偏差，请核对/);assert.match(d.report,/请核对颜色/);assert.equal(await page.locator('.enh-report').getAttribute('title'),d.reportDetail);});
 await test('三主题与窄窗口覆盖方式、在线、离线、拒绝和结果',async()=>{
  const layouts=[];
  for(const [theme,width,height] of [['light',1440,960],['dark',1440,960],['black',1440,960],['light',760,780]]){
    await page.setViewportSize({width,height});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);const suffix=width===760?'narrow':theme;
    await setup();await page.getByRole('button',{name:'方式',exact:true}).click();await shot('engines-'+suffix+'.png');await page.keyboard.press('Escape');
    const online=fixture();await setup({engine:'seedvr'},online);await page.getByRole('status').filter({hasText:'ComfyUI 已连接'}).waitFor();await shot('seedvr-online-'+suffix+'.png');
    const offline=fixture({offline:true});await setup({engine:'seedvr'},offline);await page.getByRole('button',{name:'启动 ComfyUI',exact:true}).waitFor();await shot('seedvr-offline-'+suffix+'.png');
    await setup({engine:'vector',blockedReason:'快速预检：照片纹理较多，矢量会丢细节，建议改用本地放大',report:'矢量 · 不适用 · 2.3 秒',reportDetail:'方式：矢量放大；快速预检拦下（布局桩）'});await shot('vector-blocked-'+suffix+'.png');
    await setup({engine:'vector',status:'done',result:pics.normal,report:'矢量 · 312 对象 · 4.1 秒',reportDetail:'方式：矢量放大（布局桩）'});await page.locator('.enh-report').waitFor();await shot('vector-result-'+suffix+'.png');
    const box=await page.locator('.enh-config-panel').evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,right:el.getBoundingClientRect().right,left:el.getBoundingClientRect().left,viewport:innerWidth}));assert.ok(box.left>=0&&box.right<=width&&box.scroll<=box.width+1,JSON.stringify(box));layouts.push({theme,width,...box});
    if(width===760){await page.getByRole('button',{name:'高级',exact:true}).click();await page.getByRole('button',{name:'颜色数',exact:true}).waitFor();await shot('vector-params-narrow.png');const b=await page.locator('.gp-scope').evaluate(el=>({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,scroll:el.scrollWidth,client:el.clientWidth}));assert.ok(b.left>=0&&b.right<=width&&b.scroll<=b.client+1,JSON.stringify(b));await page.keyboard.press('Escape');}
  }
  await fs.writeFile(join(evidence,'layouts.json'),JSON.stringify(layouts,null,2));
 });

 assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
}catch(e){checks.push({name:'验收基础设施',exitCode:1,error:e.stack});console.error(e.stack);}finally{
 await browser?.close();for(const socket of sockets)socket.destroy();await server?.close();
 const exitCode=checks.some(c=>c.exitCode)?1:0;await fs.writeFile(join(evidence,'engines-summary.json'),JSON.stringify({exitCode,checks,screenshots,errors,remote,requests},null,2));process.exitCode=exitCode;
}
// 统一入口继续覆盖第四种方式；复用已分配的缓存、证据目录和端口，旧伪服务已在 finally 关闭。
if(!process.exitCode&&!selected)await import('./test-enhance-model.mjs');
