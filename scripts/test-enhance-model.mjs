/** P17-A3：真实放大 runner / 面板 / 编辑入口，绘画和原生 IPC 全部离线桩。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve, join, relative} from 'node:path';
import {createServer} from './qa/p13-integ-vite.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const root = process.cwd(), cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p17-a3/model');
const evidence = resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/test-enhance-model');
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = process.env.TEMP ?? cache;
await fs.mkdir(cache, {recursive:true}); await fs.mkdir(evidence, {recursive:true});
const port = Number(process.env.MOMO_QA_PORT ?? 1820), require = createRequire(import.meta.url);
const {chromium} = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const baselineRunner=process.argv.includes('--baseline-red')?(await promisify(execFile)('git',['show','f97265c:src/core/runner.ts'],{cwd:root,maxBuffer:8*1024*1024})).stdout:undefined;
const source = `import React from 'react';import {createRoot} from 'react-dom/client';
import {ReactFlow,ReactFlowProvider} from '@xyflow/react';
import {EnhanceLocalNode} from '/src/modules/canvas/nodes/EnhanceLocalNode';import {EnhanceConfigPanel} from '/src/modules/canvas/EditPanels';
import {NodeEditMenu} from '/src/modules/canvas/NodeEditMenu';
import {runEnhanceLocal} from '/src/core/runner';import {beginTask,endTask,abortNode,useRunTasks} from '/src/core/runControl';
import {useBoard} from '/src/core/stores/boardStore';import {useAssets} from '/src/core/stores/assetStore';import {useSettings} from '/src/core/stores/settingsStore';
import {useUsage} from '/src/core/stores/usageStore';import {useUi} from '/src/core/stores/uiStore';import {imageDims} from '/src/core/imageInfo';
import {readImagePixels} from '/src/core/imagePixels';import {normalizeScene,sceneSignature} from '/src/core/sceneComposite/state';
import '@xyflow/react/dist/style.css';import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/canvas/canvas.css';
const q=Object.assign(window.enhanceModelQa,{useBoard,useSettings,useUsage,useUi,useRunTasks,abortNode,imageDims,readImagePixels,normalizeScene,sceneSignature});
useAssets.setState({loaded:false,collect:async x=>{q.collected.push(x);return {...x,id:'qa-'+q.collected.length};}});
q.image=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle='#eee5d2';x.fillRect(0,0,w,h);x.fillStyle='#28576a';x.fillRect(w*.15,h*.18,w*.7,h*.62);x.fillStyle='#fff';x.font='600 '+Math.round(w*.1)+'px sans-serif';x.fillText('MOMO',w*.31,h*.55);return c.toDataURL();};
q.input=q.image(320,240);q.preview=q.image(480,360);q.modelOutput=q.image(400,300);
const models=[{id:'qa',name:'离线绘画',enabled:true,baseUrl:'https://qa.invalid',apiKey:'offline-only',models:{image:{protocol:'openai',models:['gpt-image-2','nano-banana-pro','flux-qa']}}}];
const settings=useSettings.getState().settings;
useSettings.setState({settings:{...settings,models:{providers:models,defaults:{image:'qa::gpt-image-2'}},codexImageEnabled:false,pricing:{...settings.pricing,overrides:{'gpt-image-2':{perImage:1},'nano-banana-pro':{perImage:1}}},budget:{dailyCap:0,perRunCap:0,confirmOverCost:0}}});
q.base={engine:'model',status:'idle',preset:'balanced',target:{longEdge:512},tileSize:0,detailStrength:0,contentMode:'auto',outputFormat:'png'};
q.setup=(patch={},source=q.input)=>{q.collected=[];q.requests=[];q.local=[];q.fail=false;q.empty=false;q.hold=false;q.modelAborted=false;q.localHold=false;q.localFail=false;useUsage.setState({loaded:true,rows:{}});useSettings.setState({settings:{...useSettings.getState().settings,budget:{dailyCap:0,perRunCap:0,confirmOverCost:0}}});const nodes=[{id:'source',type:'image',position:{x:-500,y:0},data:{src:source,status:'done'}},{id:'enhance',type:'enhanceLocal',position:{x:0,y:0},selected:true,data:{...q.base,...patch}}];const edges=[{id:'input',source:'source',target:'enhance',sourceHandle:'out',targetHandle:'in'}];useBoard.setState({activeId:'p17-a3',loaded:false,nodes,edges,boards:{'p17-a3':{meta:{id:'p17-a3',name:'模型重绘隔离验收',createdAt:1,updatedAt:1},nodes,edges}}});};
q.data=()=>useBoard.getState().nodes.find(n=>n.id==='enhance')?.data;
q.usage=()=>Object.values(useUsage.getState().rows).reduce((a,r)=>({calls:a.calls+r.calls,fails:a.fails+r.fails,images:a.images+r.images,cost:a.cost+r.estCost}),{calls:0,fails:0,images:0,cost:0});
q.run=async()=>{const signal=beginTask('enhance','enhanceLocal');try{await runEnhanceLocal('enhance');}finally{endTask('enhance',signal);}};
const nodeTypes={enhanceLocal:EnhanceLocalNode};function View(){const nodes=useBoard(s=>s.nodes);return <ReactFlowProvider><div style={{position:'absolute',inset:0}}><ReactFlow nodes={nodes.filter(n=>n.type==='enhanceLocal')} nodeTypes={nodeTypes} defaultViewport={{x:90,y:100,zoom:1}} nodesDraggable={false} proOptions={{hideAttribution:true}}/><div id="qa-edit-source" style={{position:'absolute',top:20,left:30}}><NodeEditMenu id="source"/></div><EnhanceConfigPanel/></div></ReactFlowProvider>;}
q.setup();createRoot(document.getElementById('root')).render(<View/>);q.ready=true;`;
await fs.writeFile(join(cache, 'model.tsx'), source);
await fs.writeFile(join(cache, 'index.html'), '<!doctype html><html data-theme="light"><meta charset="utf-8"><title>模型重绘离线验收</title><div id="root"></div><script type="module" src="./model.tsx"></script></html>');

const plugin = {name:'enhance-model-offline', enforce:'pre', async load(id) {
  const p = id.replaceAll('\\','/');
  if(baselineRunner&&p.endsWith('/src/core/runner.ts'))return baselineRunner;
  if (p.endsWith('/src/core/imageGeneration.ts')) return `export async function generateImage(card,req){const q=window.enhanceModelQa;req.signal?.throwIfAborted();q.requests.push({model:card.model,request:{...req,signal:undefined},hasSignal:!!req.signal});req.onRequestSpec?.({requestedSize:req.size,requestedResolution:req.resolution});if(q.hold)await new Promise((resolve,reject)=>req.signal.addEventListener('abort',()=>{q.modelAborted=true;reject(new DOMException('已取消','AbortError'));},{once:true}));if(q.fail)throw Error('离线模型服务拒绝请求');return q.empty?[]:[q.modelOutput];}`;
  if (p.endsWith('/src/core/localModelRegistry.ts')) return `export const LOCAL_MODELS=[];export const modelStatus=async()=>({downloaded:true});export const modelFilePath=async id=>'/qa/'+id;export const bundledModelPath=modelFilePath;export const resolveLocalModel=async id=>({path:'/qa/'+id,model:{scale:4,displayName:'离线本地主模型',license:'测试桩'}});`;
  if (p.endsWith('/src/core/sound.ts')) return 'export const notifyDone=()=>{};export const notifyError=()=>{};';
  if (p.endsWith('/src/core/services/assetFiles.ts')) return (await fs.readFile(id,'utf8')).replace('export async function storeAssetFile(', 'async function nativeStoreAssetFile(').replace('export async function assetToDataUrl(', 'async function nativeAssetToDataUrl(')+`
export async function storeAssetFile(bytes,ext,kind){const q=window.enhanceModelQa;const src=await new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.readAsDataURL(new Blob([bytes],{type:ext==='jpg'?'image/jpeg':'image/png'}));});const path=q.tauri?'/qa/model-'+(++q.filesCount)+'.'+ext:src;q.files[path]=src;return {path,size:bytes.length};}
export async function assetToDataUrl(path){return window.enhanceModelQa.files[path]??path;}`;
}};
const include=['react','react/jsx-runtime','react/jsx-dev-runtime','react-dom','react-dom/client','zustand','zustand/shallow','zustand/react/shallow','nanoid','@xyflow/react','ag-psd','jszip','pdf-lib','pdfjs-dist','opencc-js','@tauri-apps/api/core','@tauri-apps/api/path','@tauri-apps/plugin-fs','@tauri-apps/plugin-store','@tauri-apps/plugin-http'];
const checks=[],screenshots=[],errors=[],remote=[]; let server,browser,page,offlineFiles;
const noListen = process.argv.includes('--no-listen');
async function test(name,fn){const start=performance.now();try{await fn();checks.push({name,exitCode:0,ms:performance.now()-start});console.log('通过：'+name);}catch(e){checks.push({name,exitCode:1,error:e.stack});console.error('失败：'+name+'\n'+e.stack);}}
async function setup(patch={}){await page.keyboard.press('Escape');await page.evaluate(p=>window.enhanceModelQa.setup(p),patch);}
async function run(patch={}){await setup(patch);await page.evaluate(()=>window.enhanceModelQa.run());return page.evaluate(()=>window.enhanceModelQa.data());}
async function state(){return page.evaluate(()=>{const q=window.enhanceModelQa;return {d:q.data(),requests:q.requests,local:q.local,usage:q.usage(),collected:q.collected.length,source:q.useBoard.getState().nodes.find(n=>n.id==='source').data.src===q.input};});}
async function shot(name){await page.mouse.move(0,0);await page.screenshot({path:join(evidence,name),animations:'disabled'});screenshots.push(name);}
async function openPage(tauri){const p=await browser.newPage({viewport:{width:1440,height:960}});p.setDefaultTimeout(12000);p.on('pageerror',e=>errors.push(e.message));await p.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:'+port+'/')||/^(data:|blob:)/.test(r.request().url())?r.continue():(remote.push(r.request().url()),r.abort()));
  await p.addInitScript(tauri=>{const q=window.enhanceModelQa={tauri,requests:[],local:[],collected:[],files:{},filesCount:0,dialogs:0};window.confirm=()=>{q.dialogs++;return true;};if(tauri)window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:'qa'},currentWebview:{label:'qa'}},convertFileSrc:path=>q.files[path]??path,transformCallback:()=>1,unregisterCallback:()=>{},invoke:async(cmd,args={})=>{
    if(cmd==='enhance_upscale'){q.local.push({inputBytes:Array.from(args.inputBytes),config:args.config});if(q.localHold)await new Promise((res,rej)=>q.localReject=rej);if(q.localFail)throw Error('离线本地放大失败');const long=args.config.targetLongEdge;const path='/qa/local-'+long+'.png';q.files[path]??=q.image(long,Math.round(long*.75));return {outPath:path,width:long,height:Math.round(long*.75),elapsedMs:3000,tiles:1,tileSizeUsed:384,estimatedVramMb:300,backend:'离线IPC桩',pipeline:'原图推理；平坦区去纹理；硬边防振铃',steps:['原图推理','平坦区去纹理','硬边防振铃'],stageTimings:[{stage:'主模型推理',ms:2000}],quality:null,fidelity:null,analysisPath:null,vectorGuidePath:null,faceReport:null};}
    if(cmd==='denoise_run'){q.denoiseStrength=args.strength;const path='/qa/clean.png';q.files[path]=q.image(320,240);return {outPath:path,width:320,height:240,strength:args.strength,tiles:1,elapsedMs:100,model:'本地 CPU',backend:'CPU'};}
    if(cmd==='enhance_cancel'){q.localReject?.(new DOMException('已取消','AbortError'));return;}
    if(cmd==='layer_export_rgb_tiff'){q.tiff=args;q.files[args.outPath]=q.files[args.pngPath];return {path:args.outPath};}
    if(cmd==='plugin:path|join')return args.paths.join('/');if(cmd==='plugin:path|resolve_directory')return '/qa';if(cmd==='plugin:fs|exists')return true;if(cmd==='plugin:store|load')return 1;if(cmd==='plugin:store|get')return [null,false];if(cmd.startsWith('plugin:store|'))return cmd.endsWith('|entries')?[]:null;throw Error('未预期IPC '+cmd);
  }};},tauri);
  if(noListen)await p.route('http://127.0.0.1:'+port+'/**',r=>{
    const url=new URL(r.request().url());
    if(url.pathname==='/model.mjs')return r.fulfill({contentType:'application/javascript',body:offlineFiles.js});
    if(url.pathname==='/model.css')return r.fulfill({contentType:'text/css',body:offlineFiles.css});
    if(url.pathname.endsWith('/index.html'))return r.fulfill({contentType:'text/html',body:'<!doctype html><html data-theme="light"><meta charset="utf-8"><link rel="stylesheet" href="/model.css"><div id="root"></div><script type="module" src="/model.mjs"></script></html>'});
    errors.push('离线页面请求未预期资源：'+url.pathname);return r.fulfill({status:404,body:''});
  });
  await p.goto('http://127.0.0.1:'+port+'/'+relative(root,join(cache,'index.html')).replaceAll('\\','/'),{timeout:120000});await p.waitForFunction(()=>window.enhanceModelQa?.ready);return p;
}

try {
  if(noListen){
    // 系统保留端口时，页面资源由 Playwright 离线路由提供；不监听或改用其他端口。
    const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
    const result=await build({stdin:{contents:source,sourcefile:'model.tsx',resolveDir:root,loader:'tsx'},bundle:true,write:false,format:'esm',platform:'browser',outfile:join(cache,'model.mjs'),jsx:'automatic',loader:{'.md':'text','.txt':'text'},logLevel:'silent',plugins:[{name:'offline-page',setup(b){
      b.onResolve({filter:/^\/src\//},args=>b.resolve('.'+args.path,{resolveDir:root,kind:args.kind}));
      b.onLoad({filter:/\.ts$/},async args=>{const contents=await plugin.load(args.path);return contents===undefined?undefined:{contents,loader:'ts'};});
    }}]});
    offlineFiles={js:result.outputFiles.find(f=>f.path.endsWith('.mjs')).text,css:result.outputFiles.find(f=>f.path.endsWith('.css'))?.text??''};
  }else{
    server=await createServer({configFile:false,root,cacheDir:join(cache,'vite'),plugins:[plugin],esbuild:{jsx:'automatic'},optimizeDeps:{entries:[],noDiscovery:true,include},logLevel:'error',server:{host:'127.0.0.1',port,strictPort:true,open:false,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}}});await server.listen();
  }
  browser=await chromium.launch({headless:true});page=await openPage(true);
  await test('目标未超上限：一次绘画请求，真实无振铃对齐到512×384，原图保留并入库',async()=>{const d=await run();const s=await state();assert.equal(d.status,'done',JSON.stringify(d));assert.equal(s.requests.length,1);assert.equal(s.local.length,0);assert.equal(s.requests[0].model,'gpt-image-2');assert.equal(s.requests[0].request.size,'512x384');assert.equal(s.requests[0].request.quality,'high');assert.equal(s.requests[0].request.singleSubmit,true);assert.equal(s.requests[0].hasSignal,true);assert.equal(s.source,true);assert.equal(s.collected,1);assert.deepEqual(s.usage,{calls:1,fails:0,images:1,cost:1});assert.deepEqual(await page.evaluate(()=>window.enhanceModelQa.imageDims(window.enhanceModelQa.data().result)),{w:512,h:384});assert.match(d.report,/模型重绘.*gpt-image-2/);assert.match(d.reportDetail,/400×300/);assert.match(d.reportDetail,/计费次数：1/);});
  if(process.argv.includes('--red')||process.argv.includes('--baseline-red')){assert.equal(checks[0].exitCode,0);}
  await test('失效的指定模型不静默回落默认，不请求不记账',async()=>{const d=await run({imageModelId:'missing::gpt-image-2'}),s=await state();assert.equal(d.status,'error');assert.match(d.error,/未自动切换模型/);assert.equal(s.requests.length,0);assert.equal(s.usage.calls,0);});
  await test('超大目标在计费前被资源安全门拦截',async()=>{const d=await run({target:{longEdge:50000}}),s=await state();assert.equal(d.status,'error');assert.match(d.error,/安全上限/);assert.equal(s.requests.length,0);assert.equal(s.usage.calls,0);});
  await test('空模型选择随新的全局image默认变化',async()=>{
    await setup();
    await page.evaluate(()=>{const q=window.enhanceModelQa,s=q.useSettings.getState().settings;q.savedModels=s.models;q.useSettings.setState({settings:{...s,models:{...s.models,defaults:{image:'qa::nano-banana-pro'}}}});});
    try{await page.evaluate(()=>window.enhanceModelQa.run());const s=await state();assert.equal(s.requests[0].model,'nano-banana-pro');assert.equal(s.requests[0].request.size,'2048x1536');assert.equal(s.requests[0].request.resolution,'2K');}
    finally{await page.evaluate(()=>{const q=window.enhanceModelQa;q.useSettings.setState({settings:{...q.useSettings.getState().settings,models:q.savedModels}});});}
  });
  await test('超过上限：模型之后接本地，IPC输入是模型结果而非原图',async()=>{const d=await run({target:'8k'}),s=await state();assert.equal(d.status,'done',JSON.stringify(d));assert.equal(s.requests.length,1);assert.equal(s.requests[0].request.size,'3312x2496');assert.equal(s.local.length,1);assert.equal(s.local[0].config.targetLongEdge,7680);const modelBytes=await page.evaluate(async()=>Array.from(new Uint8Array(await(await fetch(window.enhanceModelQa.modelOutput)).arrayBuffer())));assert.deepEqual(s.local[0].inputBytes,modelBytes);assert.deepEqual(s.usage,{calls:1,fails:0,images:1,cost:1});assert.match(d.report,/模型重绘→本地/);assert.match(d.reportDetail,/模型重绘 → 本地放大/);assert.match(d.reportDetail,/本地放大.*3.00 秒/s);assert.equal(d.resultW,7680);});
  await test('banana沿用2K/4K与侧重，明确模型覆盖默认',async()=>{let d=await run({imageModelId:'qa::nano-banana-pro',modelFocus:'face',target:{longEdge:1800}});let s=await state();assert.equal(d.status,'done',JSON.stringify(d));assert.equal(s.requests[0].model,'nano-banana-pro');assert.equal(s.requests[0].request.resolution,'2K');assert.equal(s.requests[0].request.aspect,'4:3');assert.match(s.requests[0].request.prompt,/人物面部/);await run({imageModelId:'qa::nano-banana-pro',target:'8k'});s=await state();assert.equal(s.requests[0].request.resolution,'4K');assert.equal(s.local.length,1);});
  await test('低上限家族：Flux 2048以上自动接本地',async()=>{const d=await run({imageModelId:'qa::flux-qa',target:{longEdge:2200}}),s=await state();assert.equal(d.status,'done',JSON.stringify(d));assert.equal(s.requests[0].request.size,'2048x1536');assert.equal(s.local.length,1);});
  await test('单次/日预算拦截均不提交不记账',async()=>{for(const budget of [{perRunCap:.5},{dailyCap:.5}]){await setup();await page.evaluate(b=>window.enhanceModelQa.useSettings.setState({settings:{...window.enhanceModelQa.useSettings.getState().settings,budget:b}}),budget);await page.evaluate(()=>window.enhanceModelQa.run());const s=await state();assert.equal(s.requests.length,0);assert.equal(s.usage.calls,0);assert.equal(s.local.length,0);assert.match(s.d.error,/预算|上限/);}});
  await test('只有预算确认阈值可弹确认，不额外确认普通付费运行',async()=>{await run();assert.equal(await page.evaluate(()=>window.enhanceModelQa.dialogs),0);await setup();await page.evaluate(()=>window.enhanceModelQa.useSettings.setState({settings:{...window.enhanceModelQa.useSettings.getState().settings,budget:{confirmOverCost:.5}}}));await page.evaluate(()=>window.enhanceModelQa.run());assert.equal((await state()).requests.length,1);assert.equal(await page.evaluate(()=>window.enhanceModelQa.dialogs),1);});
  await test('预算确认拒绝：零提交零记账',async()=>{await setup();await page.evaluate(()=>{const q=window.enhanceModelQa;q.useSettings.setState({settings:{...q.useSettings.getState().settings,budget:{confirmOverCost:.5}}});window.confirm=()=>false;});try{await page.evaluate(()=>window.enhanceModelQa.run());const s=await state();assert.equal(s.requests.length,0);assert.equal(s.usage.calls,0);assert.equal(s.d.status,'idle');}finally{await page.evaluate(()=>window.confirm=()=>true);}});
  await test('模型失败只记一次失败，不换模型、不重试、不接本地',async()=>{await setup();await page.evaluate(()=>window.enhanceModelQa.fail=true);await page.evaluate(()=>window.enhanceModelQa.run());const s=await state();assert.equal(s.d.status,'error');assert.match(s.d.error,/模型重绘.*离线模型服务拒绝请求/);assert.equal(s.requests.length,1);assert.equal(s.local.length,0);assert.deepEqual(s.usage,{calls:1,fails:1,images:0,cost:0});});
  await test('空返回按失败记账，不生成伪结果',async()=>{await setup();await page.evaluate(()=>window.enhanceModelQa.empty=true);await page.evaluate(()=>window.enhanceModelQa.run());const s=await state();assert.equal(s.d.status,'error');assert.equal(s.d.result,undefined);assert.equal(s.usage.fails,1);assert.equal(s.collected,0);});
  await test('停止中断绘画请求，记一次失败且无结果入库',async()=>{await setup();await page.evaluate(()=>{window.enhanceModelQa.hold=true;window.pendingModel=window.enhanceModelQa.run();});await page.waitForFunction(()=>window.enhanceModelQa.requests.length===1);await page.evaluate(async()=>{window.enhanceModelQa.abortNode('enhance');await window.pendingModel;});const s=await state();assert.equal(s.d.status,'idle');assert.equal(await page.evaluate(()=>window.enhanceModelQa.modelAborted),true);assert.equal(s.usage.calls,1);assert.equal(s.usage.fails,1);assert.equal(s.collected,0);assert.equal(s.local.length,0);});
  await test('本地段失败不再记模型失败，保留一次成功调用',async()=>{await setup({target:'8k'});await page.evaluate(()=>window.enhanceModelQa.localFail=true);await page.evaluate(()=>window.enhanceModelQa.run());const s=await state();assert.equal(s.d.status,'error');assert.match(s.d.error,/本地.*失败/);assert.match(s.d.reportDetail,/最终输出：未生成最终结果/);assert.match(s.d.reportDetail,/接续本地放大：已开始但未完成/);assert.deepEqual(s.usage,{calls:1,fails:0,images:1,cost:1});assert.equal(s.requests.length,1);});
  await test('停止接续本地段时保持模型成功记账，不发布结果',async()=>{await setup({target:'8k'});await page.evaluate(()=>{window.enhanceModelQa.localHold=true;window.pendingModel=window.enhanceModelQa.run();});await page.waitForFunction(()=>window.enhanceModelQa.local.length===1);await page.evaluate(async()=>{window.enhanceModelQa.abortNode('enhance');await window.pendingModel;});const s=await state();assert.equal(s.d.status,'idle');assert.deepEqual(s.usage,{calls:1,fails:0,images:1,cost:1});assert.equal(s.collected,0);});
  await test('模型已成功后在尺寸对齐阶段停止，不重计失败或发布结果',async()=>{
    await setup({target:{longEdge:3000}});await page.evaluate(()=>{window.pendingModel=window.enhanceModelQa.run();});
    await page.waitForFunction(()=>window.enhanceModelQa.data().progress?.includes('对齐目标尺寸'));
    await page.evaluate(async()=>{window.enhanceModelQa.abortNode('enhance');await window.pendingModel;});
    const s=await state();assert.equal(s.d.status,'idle');assert.equal(s.d.result,undefined);assert.deepEqual(s.usage,{calls:1,fails:0,images:1,cost:1});assert.equal(s.collected,0);
  });
  await test('模型方式的JPEG真实编码与TIFF容器、印刷DPI',async()=>{await run({outputFormat:'jpeg'});assert.match(await page.evaluate(()=>window.enhanceModelQa.files[Object.keys(window.enhanceModelQa.files).at(-1)]),/^data:image\/jpeg;/);const d=await run({outputFormat:'tiff',target:{mode:'print',wMm:25.4,hMm:19.05,dpi:512}});assert.equal(d.status,'done',JSON.stringify(d));assert.equal(await page.evaluate(()=>window.enhanceModelQa.tiff.dpi),512);});
  await test('方式切换显示image角色模型和侧重，并保留原有目标/格式',async()=>{await setup({engine:'local'});await page.getByRole('button',{name:'方式',exact:true}).click();await page.getByRole('button',{name:/模型重绘.*按次计费/}).click();assert.equal((await state()).d.engine,'model');assert.equal(await page.locator('.enh-preset-control').count(),0);await page.getByRole('button',{name:'高级',exact:true}).click();await page.locator('.gp-scope .model-picker').click();await page.getByRole('button',{name:/nano-banana-pro.*离线绘画/}).click();await page.getByRole('button',{name:'增强侧重',exact:true}).click();await page.getByRole('button',{name:'人物面部',exact:true}).click();const s=await state();assert.equal(s.d.imageModelId,'qa::nano-banana-pro');assert.equal(s.d.modelFocus,'face');assert.equal(await page.locator('.gp-scope').getByText('Tile 边长',{exact:false}).count(),0);await page.keyboard.press('Escape');await page.getByRole('button',{name:'目标尺寸',exact:true}).waitFor();await page.getByRole('button',{name:'输出格式',exact:true}).waitFor();});
  await test('高清四项、图标及本地放大入口',async()=>{
    await setup();await page.locator('#qa-edit-source').getByRole('button',{name:/^编辑/}).click();await page.getByRole('button',{name:/^高清 /}).click();
    const menu=page.locator('.ne-quality');assert.deepEqual(await menu.locator('.pi-label').allTextContents(),['本地去噪','蒙版去纹理','本地放大','参考图重绘']);assert.deepEqual(await menu.locator('.ne-section-label').allTextContents(),[]);
    const icons=await menu.locator('.pi-icon svg').evaluateAll(els=>els.map(el=>el.innerHTML));assert.equal(new Set(icons).size,4);
    await menu.getByRole('button',{name:/^本地放大 /}).click();await page.waitForFunction(()=>window.enhanceModelQa.useBoard.getState().nodes.length===3);
    const b=await page.evaluate(()=>{const q=window.enhanceModelQa;return {node:q.useBoard.getState().nodes.at(-1),requests:q.requests.length,local:q.local.length};});assert.equal(b.node.type,'enhanceLocal');assert.equal(b.node.data.engine??'local','local');assert.equal(b.node.data.status,'idle');assert.equal(b.requests,0);assert.equal(b.local,0);
    assert.match(await page.getByRole('button',{name:'方式',exact:true}).textContent(),/本地放大/);
  });
  await test('各类带图节点可手动收录，合成与矢量只开放收录',async()=>{
    for(const kind of ['image','imageGen','enhanceLocal','comfy','sceneComposite','vectorize','director']){
      await setup();await page.evaluate(kind=>{const q=window.enhanceModelQa,b=q.useBoard.getState();let data={name:'手动来源',status:'done',src:q.input,result:q.input,results:[q.input],cover:q.input,svg:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80"><rect width="100" height="80" fill="red"/></svg>'};if(kind==='sceneComposite'){data=q.normalizeScene({background:{src:q.input,label:'背景'},layers:[],result:q.input,status:'done'});data.outputKey=q.sceneSignature(data);}q.useBoard.setState({nodes:b.nodes.map(n=>n.id==='source'?{...n,type:kind,data}:n),edges:[]});},kind);
      await page.locator('#qa-edit-source').getByRole('button',{name:/^编辑/}).click();
      const menu=page.locator('.ne-tools');if(['sceneComposite','vectorize','director'].includes(kind))assert.deepEqual(await menu.locator('.pi-label').allTextContents(),['存入资产库']);else await menu.locator('summary').click();
      const save=menu.getByRole('button',{name:/^存入资产库 /});await save.waitFor();await save.click();await page.waitForFunction(()=>window.enhanceModelQa.collected.length===1);
      const item=await page.evaluate(()=>window.enhanceModelQa.collected[0]);assert.equal(item.boardId,'p17-a3');assert.equal(item.nodeId,'source');assert.equal(item.model,'手动收录');assert.equal(item.kind,kind==='vectorize'?'vector':'image');assert.equal((await state()).requests.length,0);
    }
  });
  async function openQuality() {
    await page.locator('#qa-edit-source').getByRole('button',{name:/^编辑/}).click();
    await page.getByRole('button',{name:/^高清 /}).click();
  }
  await test('一键本地去噪保留输入并生成下游图片', async()=>{
    await setup();
    await page.evaluate(()=>window.enhanceModelQa.useBoard.setState({loaded:true}));
    await openQuality();
    await page.getByRole('button',{name:/^本地去噪 /}).click();
    await page.waitForFunction(()=>window.enhanceModelQa.useBoard.getState().nodes.length===3 || window.enhanceModelQa.useRunTasks.getState().recent.some(r=>r.nodeId==='source' && r.error));
    const diagnostic=await page.evaluate(()=>window.enhanceModelQa.useRunTasks.getState().recent.filter(r=>r.nodeId==='source').map(r=>r.error).filter(Boolean));
    assert.deepEqual(diagnostic,[]);
    const result=await page.evaluate(()=>{
      const q=window.enhanceModelQa,b=q.useBoard.getState();
      return {strength:q.denoiseStrength,output:b.nodes.at(-1).type,edge:b.edges.at(-1).source,requests:q.requests.length};
    });
    assert.deepEqual(result,{strength:55,output:'image',edge:'source',requests:0});
    assert.equal((await state()).source,true);
  });
  await test('参考图重绘只在主动生成时提交', async()=>{
    await setup();await openQuality();
    await page.getByRole('button',{name:/^参考图重绘 /}).click();
    await page.getByText('高级设置',{exact:true}).waitFor();
    assert.equal((await state()).requests.length,0);
    await page.keyboard.press('Escape');
  });
  await test('VOSR 在统一放大节点的方式菜单中选择',async()=>{
    await setup({engine:'local'});
    await page.getByRole('button',{name:'方式',exact:true}).click();
    await page.getByRole('button',{name:/VOSR 超分/}).click();
    assert.equal((await state()).d.engine,'vosr');
    assert.equal((await state()).requests.length,0);
  });
  await test('旧节点无engine仍走本地',async()=>{const d=await run({engine:undefined});const s=await state();assert.equal(d.status,'done',JSON.stringify(d));assert.equal(s.requests.length,0);assert.equal(s.local.length,1);assert.equal(s.usage.calls,0);assert.match(d.reportDetail,/方式：本地放大/);});
  await test('旧印刷节点缺DPI沿用300，缺方式仍走本地',async()=>{const d=await run({engine:undefined,target:{mode:'print',wMm:25.4,hMm:19.05}}),s=await state();assert.equal(d.status,'done',JSON.stringify(d));assert.equal(s.local[0].config.targetLongEdge,300);assert.equal(s.local[0].config.outputDpi,300);assert.equal(s.requests.length,0);assert.equal(s.usage.calls,0);});
  await test('旧人像档统一采用轻量本地流程',async()=>{
    const d=await run({engine:'local',preset:'portrait',detailStrength:100});
    const s=await state();
    assert.equal(d.status,'done',JSON.stringify(d));
    assert.equal(s.local.length,1);
    assert.equal(s.local[0].config.detailWeight,0);
    assert.equal(s.requests.length,0);
  });
  await test('三主题与窄窗：方式下拉、参数、结果，底栏与浮层无横向溢出',async()=>{const layouts=[];for(const [theme,width,height] of [['light',1440,960],['dark',1440,960],['black',1440,960],['light',760,780]]){await page.setViewportSize({width,height});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);const suffix=width===760?'narrow':theme;await setup();await page.locator('#qa-edit-source').getByRole('button',{name:/^编辑/}).click();await page.getByRole('button',{name:/^高清 /}).click();await shot('quality-menu-'+suffix+'.png');await page.keyboard.press('Escape');await page.getByRole('button',{name:'方式',exact:true}).click();await shot('model-engines-'+suffix+'.png');await page.keyboard.press('Escape');await page.getByRole('button',{name:'高级',exact:true}).click();await page.locator('.gp-scope .model-picker').waitFor();await shot('model-params-'+suffix+'.png');const b=await page.locator('.gp-scope').evaluate(el=>({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,width:el.clientWidth,scroll:el.scrollWidth}));assert.ok(b.left>=0&&b.right<=width&&b.scroll<=b.width+1,JSON.stringify(b));await page.keyboard.press('Escape');await run({target:'8k'});await shot('model-result-'+suffix+'.png');const p=await page.locator('.enh-config-panel').evaluate(el=>({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,width:el.clientWidth,scroll:el.scrollWidth}));assert.ok(p.left>=0&&p.right<=width&&p.scroll<=p.width+1,JSON.stringify(p));assert.equal(await page.locator('.enh-report').getAttribute('title'),(await state()).d.reportDetail);layouts.push({theme,viewport:width,panel:p,params:b});}await fs.writeFile(join(evidence,'model-layouts.json'),JSON.stringify(layouts,null,2));});
  await test('浏览器超上限保留模型实际尺寸并提示，不调用原生本地放大',async()=>{const nativePage=page;page=await openPage(false);try{const d=await run({target:'8k'}),s=await state();assert.equal(d.status,'done',JSON.stringify(d));assert.equal(s.requests.length,1);assert.equal(s.local.length,0);assert.equal(s.usage.calls,1);assert.equal(d.resultW,400);assert.equal(d.resultH,300);assert.match(d.reportDetail,/浏览器预览.*本地放大/);assert.match(d.report,/预览.*上限|上限.*预览/);await shot('model-browser-limited.png');}finally{await page.close();page=nativePage;}});
  assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
} catch(e) {checks.push({name:'验收执行',exitCode:1,error:e.stack});console.error(e.stack);}
finally {await browser?.close();await server?.close();const exitCode=checks.some(c=>c.exitCode)?1:0;await fs.writeFile(join(evidence,'model-summary.json'),JSON.stringify({exitCode,checks,screenshots,errors,remote,port,noListen,realPaidRequests:0},null,2));process.exitCode=exitCode;}
