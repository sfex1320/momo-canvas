/** 真实 TS 编排/合成/面板；只隔离视觉模型、本地 SAM 和应用存储边界。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute} from 'node:path';
import {createServer} from 'node:http';
const ROOT=resolve('.'),CACHE=resolve(process.env.MOMO_QA_CACHE??process.env.TEMP??join(ROOT,'work/build-cache/p18-w13')),OUT=resolve(process.env.MOMO_QA_EVIDENCE??join(CACHE,'flow'));
const rel=relative(ROOT,OUT);if(rel.startsWith('..')||isAbsolute(rel)||!/^g:/i.test(OUT))throw Error('证据必须在本工作区 G 盘');
for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]=CACHE;await mkdir(CACHE,{recursive:true});await mkdir(OUT,{recursive:true});
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild'),port=Number(process.env.MOMO_QA_PORT??1751);

const stubs={
  backgroundSession:`import {useState,useRef} from 'react';export const useBackgroundSession=()=>({useState,useRef});`,
  runControl:`export const beginTask=()=>new AbortController().signal;export const endTask=()=>{};export const updateTask=()=>{};`,
  boardStore:`import {create} from 'zustand';export const useBoard=create(()=>({activeId:'qa',boards:{},nodes:[],connectNodes(){},addNode(type,position,data){const id='cutout-output-'+this.nodes.length;useBoard.setState(s=>({nodes:[...s.nodes,{id,type,position,data}]}));return id;},updateData(id,patch){useBoard.setState(s=>({nodes:s.nodes.map(n=>n.id===id?{...n,data:{...n.data,...patch}}:n)}));}}));window.p18Board=useBoard;`,
  nodeImages:`export const nodeMainImage=n=>n?.data?.src;`,
  ModelPicker:`export const ModelPicker=()=>null;`,
  useScenePreview:`export const sceneUiError=e=>e?.message??String(e);`,
  assetStore:`export const useAssets={getState:()=>({collect:async(input,guard)=>{guard?.assertCurrent();(window.p18Test.collected??=[]).push(input);return{id:'qa-asset',...input};}})};`,
  uiStore:`export const pushError=(...args)=>(window.p18Test.errors??=[]).push(args);export const toast=()=>{};`,
  settingsStore:`export const resolveModelCard=()=>({id:'qa',model:'qa'});`,
  modelMeta:`export const chatCaps=()=>({vision:true});`,
  runtime:`export async function sceneVision(){window.p18Test.visionCalls++;return window.p18Test.plan;}`,
  posterLocal:`export const refineScenePixelBatch=(src,regions,signal)=>window.p18Test.refine(src,regions,signal);`,
  maskCanvas:`export const loadImg=src=>new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(Error('图片读取失败'));im.src=src;});`,
};
const code=`import React from 'react';import {createRoot} from 'react-dom/client';import {SemanticCutoutCard} from './src/modules/canvas/SemanticCutoutCard';import {semanticCutout} from './src/core/semanticCutout';import {composeSemanticMask} from './src/core/semanticMask';import {inspectSemanticMask} from './scripts/qa/p18-scene-sam-browser';
window.p18Flow={semanticCutout,composeSemanticMask,inspectSemanticMask,mount:()=>createRoot(document.getElementById('app')).render(React.createElement(SemanticCutoutCard,{id:'qa',onBack(){},onDone(){}}))};`;
const bundle=await build({stdin:{contents:code,resolveDir:ROOT,loader:'tsx'},bundle:true,platform:'browser',format:'iife',write:false,jsx:'automatic',loader:{'.css':'empty'},plugins:[{name:'boundary-only',setup(b){b.onResolve({filter:/.*/},a=>{const name=a.path.split('/').pop();return stubs[name]?{path:name,namespace:'p18'}:undefined;});b.onLoad({filter:/.*/,namespace:'p18'},a=>({contents:stubs[a.path],loader:'tsx',resolveDir:ROOT}));}}]});
let browser,server;const report={checks:[],screenshots:[],browserErrors:[]};
try{
  server=createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/bundle.js'?'text/javascript':'text/html');res.end(req.url==='/bundle.js'?bundle.outputFiles[0].contents:'<!doctype html><meta charset="utf-8"><div id="app"></div><script src="/bundle.js"></script>');});
  await new Promise((res,rej)=>{server.once('error',rej);server.listen(port,'127.0.0.1',res);});
  const {chromium}=require(join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
  browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:520,height:760}});page.on('pageerror',e=>report.browserErrors.push(e.message));await page.goto('http://127.0.0.1:'+port, { timeout: 120000 });await page.waitForFunction(()=>window.p18Flow);
  await page.evaluate(()=>{
    const w=96,h=80,c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d'),pixels=ctx.createImageData(w,h);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){const inside=x>=12&&x<84&&y>=12&&y<68;pixels.data.set(inside?[70+(x+y)%9,84+(x*3+y)%7,46,255]:[208,190,161,255],(y*w+x)*4);}
    pixels.data[(20*w+20)*4+3]=0;ctx.putImageData(pixels,0,0);const source=c.toDataURL();
    function mask(kind){for(let y=0;y<h;y++)for(let x=0;x<w;x++){const included=kind==='escape'||(x>=12&&x<84&&y>=12&&y<68&&(kind==='full'||!((x>=38&&x<56)||(x>=25&&x<32&&y>=28&&y<36))));const a=included?255:0;pixels.data.set([a,a,a,255],(y*w+x)*4);}ctx.putImageData(pixels,0,0);return c.toDataURL();}
    const test=window.p18Test={source,initial:mask('initial'),full:mask('full'),escape:mask('escape'),calls:0,visionCalls:0,mode:'good',plan:{regions:[{id:'object',name:'对象',box:[.1,.1,.9,.9],positivePoints:[[.25,.25],[.7,.7],[.48,.48]],negativePoints:[]}]}};
    test.refine=async(src,regions,signal)=>{if(src!==source)throw Error('源图变更');test.calls++;test.last=regions;
      if(test.calls===2&&test.mode==='fail')throw Error('本地环境不可用');if(test.calls===2&&test.mode==='abort')test.controller.abort();
      return {regions:[{id:'object',src:test.calls===1||test.mode==='no-progress'?test.initial:test.mode==='escape'?test.escape:test.full,method:'SAM 2.1 Small CPU',snappedEdges:0,visibleFraction:.4}]};};
    test.run=async(options,mode='good')=>{test.calls=0;test.visionCalls=0;test.mode=mode;test.controller=new AbortController();const result=await window.p18Flow.semanticCutout(source,'对象',undefined,test.controller.signal,()=>{},options);const inspect=await window.p18Flow.inspectSemanticMask(source,result.src,result.regions[0],'alpha');return {result:{...result,src:undefined},calls:test.calls,visionCalls:test.visionCalls,metrics:inspect.metrics};};
  });
  for(const fillHoles of [false,true])for(const retryMissing of [false,true]){
    const r=await page.evaluate(o=>window.p18Test.run(o),{fillHoles,retryMissing});
    assert.equal(r.calls,retryMissing?2:1);assert.equal(r.visionCalls,1,'补点不再次请求视觉模型');assert.equal(r.metrics.outsidePixels,0);assert.equal(r.result.repairReport.retryCount,retryMissing?1:0);
    if(retryMissing){assert.equal(r.result.repairReport.regions[0].retry,'accepted');assert.equal(r.metrics.foregroundPixels,4031,'完整对象与原始透明度均保留');}
    else {assert.equal(r.result.repairReport.regions[0].holesFilled,fillHoles?1:0);assert.equal(r.metrics.enclosedHoleCount,fillHoles?1:2,'只剩源图本身的透明像素，不能把原孔切成针孔');}
    report.checks.push({name:'开关组合 '+JSON.stringify({fillHoles,retryMissing}),exitCode:0,metrics:r.metrics});
  }
  for(const mode of ['escape','fail','no-progress']){
    const r=await page.evaluate(mode=>window.p18Test.run({},mode),mode);assert.equal(r.calls,2,'无进展也不能开始第三次本地分割');assert.equal(r.result.repairReport.regions[0].retry,mode==='fail'?'failed':'rejected');assert.equal(r.metrics.outsidePixels,0);assert.match(r.result.repairSummary,/保留原蒙版/);assert.ok(r.metrics.foregroundPixels>0&&r.metrics.foregroundPixels<4031);report.checks.push({name:mode+' 保留原结果',exitCode:0});
  }
  assert.equal(await page.evaluate(async()=>{try{await window.p18Test.run({},'abort');return 'unexpected-success';}catch(e){return e.name;}}),'AbortError');report.checks.push({name:'补点中取消不发布结果',exitCode:0});
  const native=await page.evaluate(async()=>{
    const w=1920,h=1200,c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d');ctx.fillStyle='rgb(72,82,46)';ctx.fillRect(0,0,w,h);const source=c.toDataURL();
    ctx.fillStyle='black';ctx.fillRect(0,0,w,h);ctx.fillStyle='white';ctx.fillRect(240,180,1440,840);ctx.fillStyle='black';ctx.fillRect(601,533,99,59);const mask=c.toDataURL();
    const region={id:'large',name:'对象',polygon:[[.1,.1],[.9,.1],[.9,.9],[.1,.9]],holes:[],positivePoints:[[.3,.3]]};
    const result=await window.p18Flow.composeSemanticMask(source,[{id:'large',src:mask}],new AbortController().signal,{regions:[region],options:{retryMissing:false}});
    const inspect=await window.p18Flow.inspectSemanticMask(source,result.src,region,'alpha');return {metrics:inspect.metrics,repairs:result.repairReport};
  });
  assert.equal(native.metrics.enclosedHoleCount,0,'非整数缩放下须填完整孔洞，不能残留网格针孔');assert.equal(native.metrics.foregroundPixels,1209600);assert.equal(native.repairs.regions[0].holesFilled,1);assert.equal(native.repairs.regions[0].filledPixels,5841);report.checks.push({name:'1920×1200 原尺寸填孔不残留针孔',exitCode:0,metrics:native.metrics});
  await page.addStyleTag({content:(await Promise.all(['src/styles/theme.css','src/styles/base.css','src/modules/canvas/sceneComposite/sceneComposite.css'].map(f=>readFile(f,'utf8')))).join('\n')+'\nbody{margin:16px;background:var(--bg);color:var(--text-1)}#app{max-width:420px;background:var(--panel-solid);border:1px solid var(--panel-border);border-radius:12px}'});
  await page.evaluate(()=>{const t=window.p18Test;t.calls=0;t.mode='good';window.p18Board.setState({nodes:[{id:'qa',type:'image',position:{x:0,y:0},data:{src:t.source,name:'沙发原图'}}]});window.p18Flow.mount();});
  await page.getByRole('textbox',{name:'抠图关键词'}).fill('对象');await page.getByRole('button',{name:'开始抠图',exact:true}).click();await page.getByAltText('透明抠图预览').waitFor();
  const status=page.locator('.sc-cutout [role=status]');await status.waitFor();assert.match(await status.innerText(),/已填补内部缺口 1 处/);assert.match(await status.innerText(),/补点重算 1 次/);
  for(const theme of ['light','dark','black']){
    await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await page.locator('#app').screenshot({path:join(OUT,'status-'+theme+'.png')});report.screenshots.push('status-'+theme+'.png');
  }
  await page.setViewportSize({width:320,height:760});await page.locator('#app').screenshot({path:join(OUT,'status-narrow.png')});
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);assert.equal(overflow,false,'窄窗口不能横向溢出');report.screenshots.push('status-narrow.png');
  assert.equal(await page.evaluate(()=>window.p18Test.collected?.length??0),0,'预览与未采用结果不收录');
  await page.getByRole('button',{name:'生成图片节点',exact:true}).click();await page.waitForFunction(()=>window.p18Test.collected?.length===1);
  const adopted=await page.evaluate(()=>{const t=window.p18Test,asset=t.collected[0],node=window.p18Board.getState().nodes.find(n=>n.id===asset.nodeId);return{asset:{...asset,src:undefined},matches:asset.src===node.data.src,detail:node.data.reportDetail,errors:t.errors??[]};});
  assert.equal(adopted.asset.boardId,'qa');assert.equal(adopted.asset.kind,'image');assert.equal(adopted.asset.model,'关键词抠图');assert.equal(adopted.asset.deduplicate,true);assert.match(adopted.asset.prompt,/沙发原图.*关键词抠图.*对象/);assert.equal(adopted.matches,true);assert.match(adopted.detail,/已存入资产库/);assert.deepEqual(adopted.errors,[]);report.checks.push({name:'采用透明结果后按实际操作收录，预览不收录',exitCode:0});
  assert.deepEqual(report.browserErrors,[]);report.exitCode=0;
}catch(e){report.exitCode=1;report.error=e.stack;process.exitCode=1;}
finally{await browser?.close();if(server)await new Promise(r=>server.close(r));await writeFile(join(OUT,'flow.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));}
