/** U7：真实节点/面板/runner，ComfyUI HTTP 伪服务与离线矢量后端。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import {resolve,join,relative} from 'node:path';
import {createHash} from 'node:crypto';
import {createServer} from './qa/p13-integ-vite.mjs';
import {prepareVirtualVite,routeVirtualServer} from './qa/no-listen-server.mjs';

const root=process.cwd(),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p15-u7/engines'),evidence=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-enhance-engines");
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
await fs.mkdir(cache,{recursive:true});await fs.mkdir(evidence,{recursive:true});
const port=Number(process.env.MOMO_QA_PORT??1640),require=createRequire(import.meta.url);
const {chromium}=require(join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const source=`import React from 'react';import {createRoot} from 'react-dom/client';
import {ReactFlow,ReactFlowProvider} from '@xyflow/react';
import {EnhanceLocalNode} from '/src/modules/canvas/nodes/EnhanceLocalNode';import {EnhanceConfigPanel} from '/src/modules/canvas/EditPanels';
import {runEnhanceLocal} from '/src/core/runner';import {beginTask,endTask,abortNode} from '/src/core/runControl';
import {useBoard} from '/src/core/stores/boardStore';import {useAssets} from '/src/core/stores/assetStore';import {useSettings} from '/src/core/stores/settingsStore';import {useUi} from '/src/core/stores/uiStore';
import {readImagePixels,pixelsPng} from '/src/core/imagePixels';
import '@xyflow/react/dist/style.css';import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/canvas/canvas.css';
const q=window.enhanceQa=Object.assign(window.enhanceQa,{useBoard,useSettings,useUi,runEnhanceLocal,beginTask,endTask,abortNode,collected:[]});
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
const nodeTypes={enhanceLocal:EnhanceLocalNode};function View(){const nodes=useBoard(s=>s.nodes);return <ReactFlowProvider><div style={{position:'absolute',inset:0}}><ReactFlow nodes={nodes.filter(n=>n.id==='enhance')} nodeTypes={nodeTypes} defaultViewport={{x:100,y:90,zoom:1}} nodesDraggable={false} proOptions={{hideAttribution:true}}/><EnhanceConfigPanel/></div></ReactFlowProvider>;}
q.setup();createRoot(document.getElementById('root')).render(<View/>);q.ready=true;`;
await fs.writeFile(join(cache,'engines.tsx'),source);
await fs.writeFile(join(cache,'index.html'),'<!doctype html><html data-theme="light"><meta charset="utf-8"><title>三种放大方式验收</title><div id="root"></div><script type="module" src="./engines.tsx"></script></html>');
const cases=new Map(),sockets=new Set();let serial=0,server,browser,page;
const checks=[],screenshots=[],errors=[],requests=[],remote=[];
function schema(){const loader=values=>({input:{required:{model:[values],device:[['cuda:0','cpu']]},optional:{cache_model:['BOOLEAN',{default:false}],offload_device:[['none','cpu']]}},output:[]});return {
 LoadImage:{input:{required:{image:[['image.png'],{image_upload:true}]}},output:['IMAGE','MASK']},
 SeedVR2LoadDiTModel:{...loader(['seedvr2_ema_3b-Q4_K_M.gguf','seedvr2_ema_7b-Q4_K_M.gguf']),output:['SEEDVR2_DIT']},
 SeedVR2LoadVAEModel:{...loader(['ema_vae_fp16.safetensors']),output:['SEEDVR2_VAE']},
 SeedVR2VideoUpscaler:{input:{required:{image:['IMAGE'],dit:['SEEDVR2_DIT'],vae:['SEEDVR2_VAE'],seed:['INT',{default:42,min:0,max:4294967295}],resolution:['INT',{default:96,min:2,max:16384,step:2}],max_resolution:['INT',{default:128,min:2,max:16384,step:2}],batch_size:['INT',{default:1,min:1,max:10}]}},output:['IMAGE']},
 PreviewImage:{input:{required:{images:['IMAGE']}},output:[],output_node:true},
};}
function fixture(patch={}){const id='case'+(++serial),f={id,info:schema(),submissions:[],interrupts:0,clears:0,stats:0,objects:0,...patch};f.host=`http://127.0.0.1:${port}/comfy/${id}`;cases.set(id,f);return f;}
function json(res,value,status=200){res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value));}
function frame(socket,data){const b=Buffer.from(JSON.stringify(data)),header=b.length<126?Buffer.from([129,b.length]):Buffer.from([129,126,b.length>>8,b.length&255]);socket.write(Buffer.concat([header,b]));}
const plugin={name:'enhance-u7-offline',enforce:'pre',async load(id){
 const p=id.replaceAll('\\','/');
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
  if(!req.url?.startsWith('/comfy/'))return next();
  try{const u=new URL(req.url,'http://127.0.0.1'),[, ,id,...tail]=u.pathname.split('/'),f=cases.get(id),endpoint='/'+tail.join('/');if(!f)return json(res,{},404);requests.push({id,endpoint});
   const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=Buffer.concat(chunks);
   if(endpoint==='/system_stats'){f.stats++;return json(res,{system:{os:'qa'},devices:[]},f.offline?503:200);}
   if(endpoint==='/object_info'){f.objects++;return json(res,f.info);}
   if(endpoint==='/upload/image')return json(res,{name:'input.png',subfolder:'momo'});
   if(endpoint==='/prompt'){const data=JSON.parse(body);assert.ok(Object.values(data.prompt).some(n=>n.class_type==='PreviewImage'));assert.ok(!Object.values(data.prompt).some(n=>n.class_type==='SaveImage'));f.submissions.push(data);f.promptId='prompt-'+f.id;json(res,{prompt_id:f.promptId});
    for(const socket of sockets)if(socket.client===data.client_id){for(const [key,node] of Object.entries(data.prompt))if(!/Preview/.test(node.class_type))frame(socket,{type:'executing',data:{node:key,prompt_id:f.promptId}});}
    return;
   }
   if(endpoint.startsWith('/history/'))return json(res,f.hold?{}:{[f.promptId]:{status:{completed:true,status_str:'success'},outputs:{'5':{images:[{filename:f.blank?'blank.png':'normal.png',subfolder:'seedvr',type:'temp'}]}}}});
   if(endpoint==='/view'){assert.equal(u.searchParams.get('type'),'temp');res.writeHead(200,{'Content-Type':'image/png'});return res.end(f.blank?blankBytes:normalBytes);}
   if(endpoint==='/queue'&&req.method==='GET')return json(res,{queue_running:f.hold?[[0,f.promptId]]:[],queue_pending:[]});
   if(endpoint==='/queue'){f.clears++;return json(res,{});}
   if(endpoint==='/interrupt'){f.interrupts++;return json(res,{});}
   return json(res,{},404);
  }catch(error){errors.push(String(error));json(res,{error:String(error)},500);}
 });
 s.httpServer.on('upgrade',(req,socket)=>{if(!req.url?.startsWith('/comfy/'))return;const u=new URL(req.url,'http://127.0.0.1');const accept=createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n');socket.client=u.searchParams.get('clientId');sockets.add(socket);socket.on('data',d=>{if((d[0]&15)===8)socket.end(Buffer.from([136,0]));});socket.on('close',()=>sockets.delete(socket));socket.on('error',()=>{});});
}};
const include=['react','react/jsx-runtime','react/jsx-dev-runtime','react-dom','react-dom/client','zustand','zustand/shallow','zustand/react/shallow','nanoid','@xyflow/react','ag-psd','jszip','pdf-lib','pdfjs-dist','opencc-js','@tauri-apps/api/core','@tauri-apps/api/path','@tauri-apps/plugin-fs','@tauri-apps/plugin-store','@tauri-apps/plugin-http'];
let normalBytes,blankBytes;
async function test(name,fn){const start=performance.now();try{await fn();checks.push({name,exitCode:0,ms:performance.now()-start});console.log('通过：'+name);}catch(e){checks.push({name,exitCode:1,error:e.stack});console.error('失败：'+name+'\n'+e.stack);}}
async function setup(patch={},f){await page.keyboard.press('Escape');await page.evaluate(({patch,host})=>{const q=window.enhanceQa;q.setup(patch);if(host)q.useSettings.getState().update('comfy',{...q.useSettings.getState().settings.comfy,host});}, {patch,host:f?.host});}
async function run(patch={},f){await setup(patch,f);await page.evaluate(()=>window.enhanceQa.run());return page.evaluate(()=>window.enhanceQa.data());}
async function shot(name){await page.mouse.move(0,0);await page.screenshot({path:join(evidence,name),animations:'disabled'});screenshots.push(name);}
try{
 server=await createServer({configFile:false,root,cacheDir:join(cache,'vite'),plugins:[plugin],esbuild:{jsx:'automatic'},optimizeDeps:{entries:[],noDiscovery:true,include},logLevel:'error',server:{host:'127.0.0.1',port,strictPort:true,open:false,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}}});if(process.argv.includes('--no-listen'))await prepareVirtualVite(server,port);await server.listen();
 browser=await chromium.launch({headless:true});page=await browser.newPage({viewport:{width:1440,height:960}});page.setDefaultTimeout(20000);
 page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.request().url().startsWith(`http://127.0.0.1:${port}/`)||/^(data:|blob:)/.test(r.request().url())?r.continue():(remote.push(r.request().url()),r.abort()));
 await page.addInitScript(()=>{const q=window.enhanceQa={calls:[],files:{},filesCount:0,launches:0};window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:'qa'},currentWebview:{label:'qa'}},convertFileSrc:path=>q.files[path]??q.preview,transformCallback:()=>1,unregisterCallback:()=>{},invoke:async(cmd,args={})=>{q.calls.push(cmd);if(cmd==='enhance_upscale')return {outPath:q.preview,width:128,height:96,elapsedMs:3000,tiles:1,tileSizeUsed:384,estimatedVramMb:300,backend:'离线桩',pipeline:'原图推理；平坦区去纹理',steps:['原图推理','平坦区去纹理'],quality:null,fidelity:null,analysisPath:null,vectorGuidePath:null,faceReport:null};if(cmd==='layer_export_rgb_tiff'){q.lastTiff=args;q.files[args.outPath]=q.preview;return {path:args.outPath};}if(cmd==='plugin:path|join')return args.paths.join('/');if(cmd==='plugin:path|resolve_directory')return '/qa';if(cmd==='plugin:fs|exists')return true;if(cmd==='plugin:store|load')return 1;if(cmd==='plugin:store|get')return [null,false];if(cmd.startsWith('plugin:store|'))return cmd.endsWith('|entries')?[]:null;throw Error('未预期IPC '+cmd);}};});
 if(process.argv.includes('--no-listen'))await routeVirtualServer(page,server.httpServer,port);
 await page.goto(`http://127.0.0.1:${port}/${relative(root,join(cache,'index.html')).replaceAll('\\','/')}`,{timeout:120000});await page.waitForFunction(()=>window.enhanceQa?.ready);
 const pics=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=128;c.height=96;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,128,96);return {blank:c.toDataURL(),normal:window.enhanceQa.preview};});normalBytes=Buffer.from(pics.normal.split(',')[1],'base64');blankBytes=Buffer.from(pics.blank.split(',')[1],'base64');
 await test('旧节点缺方式仍走本地，摘要详情保留',async()=>{const d=await run();assert.equal(d.status,'done',JSON.stringify(d));assert.match(d.report,/本地处理|去纹理/);assert.match(d.reportDetail,/方式：本地放大/);assert.match(await page.getByRole('button',{name:'方式',exact:true}).textContent(),/本地放大/);});
 await test('三种方式的控件显隐与节点参数持久化',async()=>{
  await setup();await page.getByRole('button',{name:'高级',exact:true}).click();assert.equal(await page.locator('.gp-scope').getByText('Tile 边长',{exact:false}).count(),1);await page.keyboard.press('Escape');
  const f=fixture();await setup({},f);await page.getByRole('button',{name:'方式',exact:true}).click();await page.getByRole('button',{name:/SeedVR2 增强.*通过本机/}).click();await page.getByRole('button',{name:'高级',exact:true}).click();await page.getByRole('button',{name:'DiT 模型',exact:true}).waitFor();assert.equal(await page.locator('.enh-preset-control').count(),0);assert.equal(await page.locator('.gp-scope').getByText('Tile 边长',{exact:false}).count(),0);await page.getByRole('button',{name:'DiT 模型',exact:true}).click();await page.getByRole('button',{name:/seedvr2_ema_7b/}).click();assert.match((await page.evaluate(()=>window.enhanceQa.data())).seedvrDitModel,/7b/);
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
if(!process.exitCode)await import('./test-enhance-model.mjs');
