/** P18-W11：真实 runner/节点/面板，原生放大和分区计算为离线桩。无监听、外网、付费请求。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve,join,dirname} from 'node:path';
const root=process.cwd(),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p18-w11/runtime');
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-enhance-hybrid-runtime"),port=Number(process.env.MOMO_QA_PORT??1730);
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
await fs.mkdir(cache,{recursive:true});await fs.mkdir(evidence,{recursive:true});
const realReport=process.env.MOMO_QA_REAL_HYBRID_REPORT?JSON.parse(await fs.readFile(resolve(process.env.MOMO_QA_REAL_HYBRID_REPORT),'utf8')):undefined;
const realMask=realReport?'data:image/png;base64,'+(await fs.readFile(join(dirname(resolve(process.env.MOMO_QA_REAL_HYBRID_REPORT)),'mask-preview.png'))).toString('base64'):undefined;
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const {chromium}=require(join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const source=`import React from 'react';import {createRoot} from 'react-dom/client';
import {ReactFlow,ReactFlowProvider} from '@xyflow/react';
import {EnhanceLocalNode} from '/src/modules/canvas/nodes/EnhanceLocalNode';import {EnhanceConfigPanel} from '/src/modules/canvas/EditPanels';
import {runEnhanceLocal} from '/src/core/runner';import {beginTask,endTask,abortNode} from '/src/core/runControl';
import {useBoard} from '/src/core/stores/boardStore';import {useAssets} from '/src/core/stores/assetStore';import {useSettings} from '/src/core/stores/settingsStore';
import '@xyflow/react/dist/style.css';import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/canvas/canvas.css';
const q=window.hybridQa=Object.assign(window.hybridQa,{useBoard,useSettings,abortNode});
useAssets.setState({loaded:false,collect:async x=>{q.collected.push(x);return {...x,id:'qa-'+q.collected.length};}});
q.image=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle='#eee4d0';x.fillRect(0,0,w,h);x.fillStyle='#245f80';x.fillRect(w*.18,h*.2,w*.64,h*.6);return c.toDataURL();};
q.input=q.image(80,60);q.preview=q.image(160,120);
q.base={status:'idle',engine:'hybrid',preset:'balanced',target:{longEdge:160},tileSize:0,detailStrength:0,contentMode:'auto',outputFormat:'png'};
q.setup=(patch={})=>{q.collected=[];q.calls=[];q.hybridCalls=0;q.mode='ok';q.files={};q.failed=false;
const nodes=[{id:'source',type:'image',position:{x:-500,y:0},data:{src:q.input,status:'done'}},{id:'enhance',type:'enhanceLocal',position:{x:0,y:0},selected:true,data:{...q.base,...patch}}],edges=[{id:'e',source:'source',target:'enhance'}];
useBoard.setState({activeId:'w11',loaded:false,nodes,edges,boards:{w11:{meta:{id:'w11',name:'分区放大离线验收',createdAt:1,updatedAt:1},nodes,edges}}});};
q.data=()=>useBoard.getState().nodes.find(n=>n.id==='enhance').data;
q.run=async()=>{const signal=beginTask('enhance','enhanceLocal');try{await runEnhanceLocal('enhance');}finally{endTask('enhance',signal);}};
const nodeTypes={enhanceLocal:EnhanceLocalNode};function View(){const nodes=useBoard(s=>s.nodes);return <ReactFlowProvider><div style={{position:'absolute',inset:0}}><ReactFlow nodes={nodes.filter(n=>n.id==='enhance')} nodeTypes={nodeTypes} defaultViewport={{x:60,y:60,zoom:1}} nodesDraggable={false} proOptions={{hideAttribution:true}}/><EnhanceConfigPanel/></div></ReactFlowProvider>;}
q.setup();createRoot(document.getElementById('root')).render(<View/>);q.ready=true;`;
const plugin={name:'hybrid-offline',setup(b){
  b.onResolve({filter:/^\/src\//},args=>b.resolve('.'+args.path,{resolveDir:root,kind:args.kind}));
  b.onLoad({filter:/\.ts$/},async args=>{const p=args.path.replaceAll('\\','/');
    if(p.endsWith('/src/core/enhanceHybrid.ts'))return {loader:'ts',contents:`export async function hybridUpscale(source,local,options,callbacks){const q=window.hybridQa;q.hybridCalls++;q.colorCount=options.colorCount;callbacks.signal?.throwIfAborted();callbacks.onProgress?.('分区 · 测试阶段');if(q.mode==='hold')await new Promise((resolve,reject)=>callbacks.signal.addEventListener('abort',()=>reject(new DOMException('已取消','AbortError')),{once:true}));const usedLocal=q.mode!=='ok';return {pixels:local,maskPreview:{width:2,height:2,rgba:new Uint8ClampedArray([255,255,255,255,0,0,0,255,255,255,255,255,0,0,0,255])},usedLocal,report:usedLocal?q.mode==='small'?'平面区不足 5%，已改用本地放大':'分区放大未通过回评，已改用本地放大':'分区：平面 62% 矢量 · 连续 38% 像素',reportDetail:'方式：分区放大\\n平面区 MAE 1.2 / RMSE 2.0\\n全图 MAE 1.5 / RMSE 3.0\\n大色差核心 0.01%\\n接缝新增色差 0.8\\n分区耗时 0.2 秒；矢量 0.5 秒；合成耗时 0.1 秒',metrics:{fidelity:{maeRGB:1.5,rmseRGB:3,coreRatio:.0001,alphaMae:0}}};}`};
    if(p.endsWith('/src/core/localModelRegistry.ts'))return {loader:'ts',contents:`export const LOCAL_MODELS=[];export const modelStatus=async()=>({downloaded:true});export const modelFilePath=async id=>'/qa/'+id;export const bundledModelPath=modelFilePath;export const resolveLocalModel=async id=>({path:'/qa/'+id,model:{scale:4,displayName:'离线本地主模型',license:'测试桩'}});`};
    if(p.endsWith('/src/core/imageGeneration.ts'))return {loader:'ts',contents:`export const generateImage=async()=>{throw Error('此测试禁止模型请求');};`};
    if(p.endsWith('/src/core/sound.ts'))return {loader:'ts',contents:`export const notifyDone=()=>{};export const notifyError=()=>{};`};
    if(p.endsWith('/src/core/services/assetFiles.ts'))return {loader:'ts',contents:(await fs.readFile(p,'utf8')).replace('export async function storeAssetFile(','async function nativeStoreAssetFile(').replace('export async function assetToDataUrl(','async function nativeAssetToDataUrl(')+`
export async function storeAssetFile(bytes,ext){const q=window.hybridQa;const src=await new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.readAsDataURL(new Blob([bytes],{type:ext==='jpg'?'image/jpeg':'image/png'}));});const path=q.tauri?'/qa/hybrid-'+Object.keys(q.files).length+'.'+ext:src;q.files[path]=src;return {path,size:bytes.length};}
export async function assetToDataUrl(path){return window.hybridQa.files[path]??path;}`};
  });
}};
const checks=[],screenshots=[],errors=[],remote=[];let browser,page;
async function test(name,fn){try{await fn();checks.push({name,exitCode:0});console.log('通过：'+name);}catch(e){checks.push({name,exitCode:1,error:e.stack});console.error('失败：'+name+' / '+e.message);}}
async function setup(patch={}){await page.keyboard.press('Escape');await page.evaluate(p=>window.hybridQa.setup(p),patch);}
async function run(mode='ok',patch={}){await setup(patch);await page.evaluate(async mode=>{window.hybridQa.mode=mode;await window.hybridQa.run();},mode);return page.evaluate(()=>window.hybridQa.data());}
async function shot(name){await page.mouse.move(0,0);await page.screenshot({path:join(evidence,name),animations:'disabled'});screenshots.push(name);}
try{
  const bundled=await build({stdin:{contents:source,sourcefile:'hybrid-runtime.tsx',resolveDir:root,loader:'tsx'},bundle:true,write:false,format:'esm',platform:'browser',outfile:join(cache,'runtime.mjs'),jsx:'automatic',loader:{'.md':'text','.txt':'text'},plugins:[plugin],logLevel:'silent'});
  const js=bundled.outputFiles.find(f=>f.path.endsWith('.mjs')).text,css=bundled.outputFiles.find(f=>f.path.endsWith('.css'))?.text??'';
  browser=await chromium.launch({headless:true});
  async function open(tauri){const p=await browser.newPage({viewport:{width:1440,height:960}});p.setDefaultTimeout(10000);p.on('pageerror',e=>errors.push(e.message));
    await p.addInitScript(tauri=>{const q=window.hybridQa={tauri,files:{},calls:[],collected:[],hybridCalls:0};if(tauri)window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:'qa'},currentWebview:{label:'qa'}},convertFileSrc:path=>q.files[path]??q.preview,transformCallback:()=>1,unregisterCallback:()=>{},invoke:async(cmd,args={})=>{
      q.calls.push(cmd);if(cmd==='enhance_upscale'){q.config=args.config;if(q.failed)throw Error('本地放大失败桩');q.files['/qa/local.png']=q.preview;return {outPath:'/qa/local.png',width:160,height:120,elapsedMs:3000,tiles:1,tileSizeUsed:384,estimatedVramMb:300,backend:'离线桩',pipeline:'原图推理；平坦区去纹理',steps:['原图推理','平坦区去纹理'],stageTimings:[{stage:'主模型推理',ms:2000}],quality:null,fidelity:q.badQuality?{score:.6,sourceMaeBefore:.02,sourceMaeAfter:.04}:null,analysisPath:null,vectorGuidePath:null,faceReport:null};}
      if(cmd==='enhance_cancel')return;if(cmd==='layer_export_rgb_tiff'){q.tiff=args;q.files[args.outPath]=q.files[args.pngPath];return {path:args.outPath};}
      if(cmd==='plugin:path|join')return args.paths.join('/');if(cmd==='plugin:path|resolve_directory')return '/qa';if(cmd==='plugin:fs|exists')return true;if(cmd==='plugin:store|load')return 1;if(cmd==='plugin:store|get')return [null,false];if(cmd.startsWith('plugin:store|'))return cmd.endsWith('|entries')?[]:null;throw Error('未预期IPC '+cmd);
    }};},tauri);
    await p.route('**/*',r=>{const u=r.request().url();if(/^(data:|blob:)/.test(u))return r.continue();if(u.startsWith('http://127.0.0.1:'+port+'/')){const pathname=new URL(u).pathname;if(pathname==='/runtime.mjs')return r.fulfill({contentType:'application/javascript',body:js});if(pathname==='/runtime.css')return r.fulfill({contentType:'text/css',body:css});return r.fulfill({contentType:'text/html',body:'<!doctype html><html data-theme="light"><meta charset="utf-8"><link rel="stylesheet" href="/runtime.css"><div id="root"></div><script type="module" src="/runtime.mjs"></script></html>'});}remote.push(u);return r.abort();});
    await p.goto('http://127.0.0.1:'+port+'/', { timeout: 120000 });await p.waitForFunction(()=>window.hybridQa?.ready);return p;
  }
  page=await open(true);
  await test('模型重绘角标不显示本地保真分，说明评分范围',async()=>{
    await setup({engine:'model',result:'',fidelityScore:100});await page.evaluate(()=>window.hybridQa.useBoard.getState().updateData('enhance',{result:window.hybridQa.preview,modelLocalUsed:true,report:'模型重绘→本地 · 离线模型',reportDetail:'离线样例'}));
    const badge=page.locator('.enh-fidelity');assert.match(await badge.textContent(),/模型重绘/);assert.doesNotMatch(await badge.textContent(),/保真|100/);assert.match(await badge.getAttribute('title'),/保真分只评估本地放大段/);
  });
  if(process.argv.includes('--red')){assert.equal(checks[0].exitCode,0);}
  await test('方式列表包含分区，颜色设置写入节点，真实 runner 使用一次本地结果',async()=>{
    await setup();await page.getByRole('button',{name:'方式',exact:true}).click();assert.equal(await page.getByRole('button',{name:/分区放大.*照片/}).count(),1);await page.keyboard.press('Escape');
    const d=await run('ok',{vectorColorCount:24});assert.equal(d.status,'done',JSON.stringify(d));assert.match(d.report,/分区：平面 62% 矢量 · 连续 38% 像素/);assert.match(d.reportDetail,/接缝/);assert.ok(d.hybridMaskPreview?.startsWith('data:image/png;'));
    const q=await page.evaluate(()=>({calls:window.hybridQa.calls,count:window.hybridQa.hybridCalls,color:window.hybridQa.colorCount,n:window.hybridQa.collected.length,config:window.hybridQa.config}));
    assert.equal(q.calls.filter(c=>c==='enhance_upscale').length,1);assert.equal(q.count,1);assert.equal(q.color,24);assert.equal(q.n,1);assert.equal(q.config.outputFormat,'png');assert.equal(d.fidelityScore,undefined,'合成不能继续展示本地段分数');
  });
  await test('回评失败和低平面占比保留本地结果及原因，不重跑',async()=>{
    for(const mode of ['bad','small']){const d=await run(mode);assert.equal(d.status,'done',JSON.stringify(d));assert.match(d.report,/已改用本地放大/);assert.equal(await page.evaluate(()=>window.hybridQa.calls.filter(c=>c==='enhance_upscale').length),1);assert.equal(d.fidelityScore,100);}
  });
  await test('合成输出 JPEG/TIFF 真实容器、印刷 DPI 与一次本地调用',async()=>{
    const jpeg=await run('ok',{outputFormat:'jpeg'});assert.equal(jpeg.status,'done',JSON.stringify(jpeg));assert.match(await page.evaluate(()=>window.hybridQa.collected[0].src),/^data:image\/jpeg;/);
    const tiff=await run('ok',{outputFormat:'tiff',target:{mode:'print',wMm:25.4,hMm:19.05,dpi:160}});assert.equal(tiff.status,'done');assert.equal(await page.evaluate(()=>window.hybridQa.tiff.dpi),160);
  });
  await test('取消分区不写回迟到结果，重新运行先清除蒙版和路线',async()=>{
    await run();await page.evaluate(()=>{window.hybridQa.useBoard.getState().updateData('enhance',{status:'idle'});window.hybridQa.mode='hold';window.hybridQa.pending=window.hybridQa.run();});
    await page.waitForFunction(()=>window.hybridQa.hybridCalls===2);assert.equal((await page.evaluate(()=>window.hybridQa.data())).hybridMaskPreview,undefined);
    await page.evaluate(async()=>{window.hybridQa.abortNode('enhance');await window.hybridQa.pending;});const d=await page.evaluate(()=>window.hybridQa.data());assert.equal(d.status,'idle');assert.equal(d.result,undefined);
  });
  await test('回退保留原本本地质量门禁，不把不合格结果自动入库',async()=>{
    await setup();await page.evaluate(async()=>{window.hybridQa.mode='bad';window.hybridQa.badQuality=true;await window.hybridQa.run();});const d=await page.evaluate(()=>window.hybridQa.data());assert.equal(d.productionReady,false);assert.equal(await page.evaluate(()=>window.hybridQa.collected.length),0);await page.evaluate(()=>window.hybridQa.badQuality=false);
  });
  await test('窄窗口中的竖长蒙版按缩略图高度显示',async()=>{
    await page.setViewportSize({width:760,height:780});await run();await page.evaluate(()=>{const c=document.createElement('canvas');c.width=12;c.height=96;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,6,96);x.fillStyle='#000';x.fillRect(6,0,6,96);window.hybridQa.useBoard.getState().updateData('enhance',{hybridMaskPreview:c.toDataURL()});});
    await page.getByText('分区详情 · 查看蒙版',{exact:true}).click();const b=await page.locator('img[alt="分区蒙版：白色平面，黑色连续"]').evaluate(el=>({height:el.getBoundingClientRect().height,width:el.getBoundingClientRect().width}));
    assert.ok(b.height<=112.1,JSON.stringify(b));await shot('hybrid-tall-mask-narrow.png');await page.keyboard.press('Escape');
  });
  await test('三主题与窄窗口：下拉、分区摘要与蒙版详情、模型角标',async()=>{
    const layouts=[];
    for(const [theme,width,height] of [['light',1440,960],['dark',1440,960],['black',1440,960],['light',760,780]]){
      const suffix=width===760?'narrow':theme;await page.setViewportSize({width,height});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await setup();
      await page.getByRole('button',{name:'方式',exact:true}).click();await shot('hybrid-engines-'+suffix+'.png');await page.keyboard.press('Escape');
      await run();await page.getByText('分区详情 · 查看蒙版',{exact:true}).click();await page.locator('img[alt="分区蒙版：白色平面，黑色连续"]').waitFor();await shot('hybrid-result-'+suffix+'.png');
      const detail=await page.locator('.gp-scope').evaluate(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};});assert.ok(detail.left>=0&&detail.right<=width&&detail.top>=0&&detail.bottom<=height,JSON.stringify(detail));await page.keyboard.press('Escape');
      const layout=await page.locator('.enh-config-panel').evaluate(el=>{const b=el.getBoundingClientRect();return {left:b.left,right:b.right,width:el.clientWidth,scroll:el.scrollWidth};});assert.ok(layout.left>=0&&layout.right<=width&&layout.scroll<=layout.width+1,JSON.stringify(layout));layouts.push({theme,width,layout});
      await setup({engine:'model',fidelityScore:100,modelLocalUsed:true,report:'模型重绘→本地 · 离线模型',reportDetail:'保真分只评估本地放大段（相对模型输出），不代表与原图的一致性'});await page.evaluate(()=>window.hybridQa.useBoard.getState().updateData('enhance',{result:window.hybridQa.preview}));await shot('model-badge-'+suffix+'.png');
    }
    await fs.writeFile(join(evidence,'layouts.json'),JSON.stringify(layouts,null,2));
  });
  if(realReport)await test('真实图回退报告在三主题与窄窗口显示低频/块边原因和蒙版',async()=>{
    for(const [theme,width,height] of [['light',1440,960],['dark',1440,960],['black',1440,960],['light',760,780]]){
      await page.setViewportSize({width,height});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await run('bad');
      await page.evaluate(({report,mask})=>window.hybridQa.useBoard.getState().updateData('enhance',{report:report.report,reportDetail:report.reportDetail,hybridMaskPreview:mask,hybridUsedLocal:true}),{report:realReport,mask:realMask});
      await page.getByText('分区详情 · 查看蒙版',{exact:true}).click();const detail=page.locator('.gp-scope');
      assert.match(await detail.textContent(),/低频色差/);assert.match(await detail.textContent(),/块边\/台阶/);assert.match(await detail.textContent(),/已改用本地放大/);
      const bounds=await detail.evaluate(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:el.clientWidth,scroll:el.scrollWidth};});
      assert.ok(bounds.left>=0&&bounds.right<=width&&bounds.top>=0&&bounds.bottom<=height&&bounds.scroll<=bounds.width+1,JSON.stringify(bounds));
      await shot('hybrid-artifact-fallback-'+(width===760?'narrow':theme)+'.png');await page.keyboard.press('Escape');
    }
  });
  await test('浏览器分区灰显并提示桌面版，runner 不执行本地或分区',async()=>{
    await page.close();page=await open(false);await page.getByRole('button',{name:'方式',exact:true}).click();const item=page.getByRole('button',{name:/分区放大.*桌面版/});assert.equal(await item.isDisabled(),true);await shot('hybrid-browser-disabled.png');await page.keyboard.press('Escape');await page.evaluate(()=>window.hybridQa.run());assert.equal(await page.evaluate(()=>window.hybridQa.hybridCalls),0);assert.equal((await page.evaluate(()=>window.hybridQa.data())).status,'idle');
  });
  await test('无页面异常或外网请求',()=>{assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);});
}catch(e){checks.push({name:'初始化/执行',exitCode:1,error:e.stack});console.error(e.stack);}
finally{await browser?.close();await fs.writeFile(join(evidence,'summary.json'),JSON.stringify({checks,screenshots,errors,remote,realPaidRequests:0,port,noListen:true},null,2));process.exitCode=checks.some(c=>c.exitCode)?1:0;}
