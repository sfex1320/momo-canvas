
async function openProfessional(page) {
 const step=page.locator('[data-vr-step="1"]');
 if(await step.count()){
  if(!await step.evaluate(el=>el.open))await step.locator(':scope > summary').click();
  const show=page.locator('[data-vr-show-professional]');if(await show.count())await show.click();
  await page.locator('[data-vr-mode="professional"]').click();
 }
 await page.locator('[data-vr-reference-redraw]').waitFor();
}
async function proMore(page) {
 const more=page.locator('[data-vr-redraw-more]');if(!await more.evaluate(el=>el.open))await more.locator(':scope > summary').click();
}
async function waitProperty(page,locator,property,value){
 const element=await locator.elementHandle();
 try{await page.waitForFunction(([el,key,expected])=>el[key]===expected,[element,property,value],{timeout:15000});}finally{await element?.dispose();}
}
/** 实际 React + 已安装系统 Chrome；仅合成数据和可控持久宿主，不运行桌面/引擎。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const root=process.cwd(),out=path.resolve(process.env.MOMO_QA_EVIDENCE||process.env.VECTOR_REFERENCE_EDITOR_EVIDENCE_DIR||'work/agent-runs/20261027-vector-reference-production/t4a');
const tmp=path.resolve('work/build-cache/tmp');
process.env.TEMP=process.env.TMP=process.env.TMPDIR=tmp;
const req=createRequire(import.meta.url),{build}=createRequire(req.resolve('vite/package.json'))('esbuild');
export async function browserBundle(name,contents,check){
  await fs.mkdir(tmp,{recursive:true});await fs.mkdir(path.join(out,name),{recursive:true});
  // 大图性能合同核对实际发行配置；React开发Profiler本身会序列化变动props。
  const bundle=await build({stdin:{contents,resolveDir:root,loader:'tsx'},bundle:true,format:'esm',platform:'browser',jsx:'automatic',write:false,outdir:path.join(out,name,'bundle'),...(name==='large-reference'?{define:{'process.env.NODE_ENV':'"production"'}}:{})});
  const js=bundle.outputFiles.find(f=>f.path.endsWith('.js'))?.text,css=bundle.outputFiles.find(f=>f.path.endsWith('.css'))?.text??'';
  const server=http.createServer((q,r)=>{r.setHeader('content-type',q.url==='/bundle.js'?'text/javascript':q.url==='/style.css'?'text/css':'text/html');r.end(q.url==='/bundle.js'?js:q.url==='/style.css'?css:'<!doctype html><html><meta charset="UTF-8"><link rel="stylesheet" href="/style.css"><body><div id="root"></div><script type="module" src="/bundle.js"></script></body></html>');});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const {chromium}=req('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
  let context;
  try{context=await chromium.launchPersistentContext(path.join(out,name,'chrome-profile'),{headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',viewport:{width:1200,height:1000},downloadsPath:path.join(out,name,'downloads'),args:['--disk-cache-dir='+path.join(out,name,'cache')],env:{...process.env,TEMP:tmp,TMP:tmp,TMPDIR:tmp}});const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(String(e)));await page.goto(`http://127.0.0.1:${server.address().port}`, { timeout: 120000 });await page.waitForFunction(()=>!!window.api||!!window.ready);await check(page);assert.deepEqual(errors,[],'真实组件无未处理异常');}
  finally{await context?.close();await new Promise(r=>server.close(r));}
}
export async function runUi(){
  await assert.doesNotReject(fs.access('src/modules/canvas/VectorReferenceRedrawStage.tsx'),'可视测点舞台必须存在');
  await browserBundle('ui',`
    import React,{useState} from 'react';import{createRoot}from'react-dom/client';
    import{VectorReferenceRedrawControls}from'./src/modules/canvas/VectorReferenceRedrawControls';
    import{normalizeReferenceRedrawEditor}from'./src/core/vectorRebuild/referenceRedrawEditor';
    import './src/styles/theme.css';import './src/styles/base.css';import './src/modules/canvas/vectorRebuild.css';
    const canvas=document.createElement('canvas');canvas.width=200;canvas.height=160;canvas.getContext('2d').fillRect(0,0,200,160);
    const src=canvas.toDataURL('image/png');const bytes=Uint8Array.from(atob(src.split(',')[1]),c=>c.charCodeAt(0));
    const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
    let initial={schemaVersion:1,id:'d',boardId:'b',nodeId:'n',source:{src,hash:'a'.repeat(64),width:100,height:80,revision:1},reference:{src,hash,width:200,height:160},config:{engine:'inkvec-constrained',tolerance:.5,protectDetails:false,lockedPalette:[]},candidates:[],protectedRegions:[],selectedObjectIds:[],execution:'idle',attachment:'draft',operationRevision:0};
    function Host(){const[d,set]=useState(initial),[frozen,freeze]=useState(false);window.draft=d;window.swapRef=()=>set(v=>({...v,reference:{...v.reference,hash:'c'.repeat(64)}}));window.restoreRef=()=>set(v=>({...v,reference:initial.reference}));window.swapSource=()=>set(v=>({...v,source:{...v.source,revision:2}}));window.freeze=freeze;window.reopen=()=>{const next=JSON.parse(localStorage.saved);next.referenceRedrawEditor=normalizeReferenceRedrawEditor(next.referenceRedrawEditor);set(next);};return <div style={{maxWidth:680,margin:8}}><VectorReferenceRedrawControls draft={d} frozen={frozen} onChange={editor=>set(v=>{const normalized=normalizeReferenceRedrawEditor(editor);if(!normalized)throw Error('持久宿主拒绝损坏editor');const n={...v,referenceRedrawEditor:normalized};localStorage.saved=JSON.stringify(n);window.saved=JSON.parse(localStorage.saved);return n;})} onRun={()=>window.runCalled=true}/></div>};
    createRoot(document.getElementById('root')).render(<Host/>);window.ready=true;
  `,async page=>{
    await openProfessional(page);
    await page.getByRole('button',{name:'新建校准编辑稿',exact:true}).click();
    await page.getByRole('button',{name:'创建矩形母版',exact:true}).click();
    await page.waitForFunction(()=>window.draft.referenceRedrawEditor?.plan.objects.length===1);
    await page.getByRole('button',{name:'添加对应点',exact:true}).click();
    const model=page.locator('[data-vr-redraw-stage="model"] svg');
    const rect=await model.boundingBox();await model.click({position:{x:rect.width*.25,y:rect.height*.5}});
    await page.waitForFunction(()=>window.draft.referenceRedrawEditor.plan.objects[0].surfaces[0].points[0].model!==null);
    const ref=page.locator('[data-vr-redraw-stage="reference"] svg');await ref.waitFor();const rr=await ref.boundingBox();await ref.click({position:{x:rr.width*.5,y:rr.height*.5}});
    await page.waitForFunction(()=>window.draft.referenceRedrawEditor.plan.objects[0].surfaces[0].points[0].reference!==null);
    const p=await page.evaluate(()=>window.draft.referenceRedrawEditor.plan.objects[0].surfaces[0].points[0]);assert.ok(Math.abs(p.reference[0]-100)<1);assert.ok(Math.abs(p.reference[1]-80)<1);
    await page.getByRole('button',{name:'4×',exact:true}).click();
    const refScroll=page.locator('[data-vr-redraw-stage="reference"] .vr-redraw-scroll');await refScroll.scrollIntoViewIfNeeded();await refScroll.evaluate(e=>{e.scrollLeft=80;e.scrollTop=100;});
    const high=await ref.boundingBox(),scroll=await refScroll.boundingBox(),click={x:scroll.x+140,y:scroll.y+150};
    await page.mouse.click(click.x,click.y);const afterZoom=await page.evaluate(()=>window.draft.referenceRedrawEditor.plan.objects[0].surfaces[0].points[0].reference);
    assert.ok(Math.abs(afterZoom[0]-(click.x-high.x)/high.width*200)<.1);assert.ok(Math.abs(afterZoom[1]-(click.y-high.y)/high.height*160)<.1);
    const marker=page.getByRole('button',{name:'参考对应点 1',exact:true});const mb=await marker.boundingBox();await page.mouse.move(mb.x+mb.width/2,mb.y+mb.height/2);await page.mouse.down();await page.mouse.move(mb.x+mb.width/2+26,mb.y+mb.height/2+26,{steps:4});await page.mouse.up();
    const dragged=await page.evaluate(()=>window.draft.referenceRedrawEditor.plan.objects[0].surfaces[0].points[0].reference);assert.ok(Math.abs(dragged[0]-afterZoom[0]-5)<.15);assert.ok(Math.abs(dragged[1]-afterZoom[1]-5)<.15);
    await marker.focus();await marker.press('ArrowRight');const keyed=await page.evaluate(()=>window.draft.referenceRedrawEditor.plan.objects[0].surfaces[0].points[0].reference);assert.ok(Math.abs(keyed[0]-dragged[0]-1)<.01);
    const choose=async(label,value)=>{await page.locator('label').filter({hasText:label}).getByRole('button').click();await page.getByRole('button',{name:value,exact:true}).click();};
    await choose('测点来源','实测');await choose('测点用途','留出验证');assert.equal(await page.evaluate(()=>window.draft.referenceRedrawEditor.plan.objects[0].surfaces[0].points[0].role),'holdout');
    await choose('测点来源','估计');assert.equal(await page.evaluate(()=>window.draft.referenceRedrawEditor.plan.objects[0].surfaces[0].points[0].role),'unused');
    await page.getByRole('button',{name:'添加背面',exact:true}).click();const back=await page.evaluate(()=>window.draft.referenceRedrawEditor.plan.objects[0].surfaces[1]);assert.equal(back.status,'unknown');assert.deepEqual(back.points,[]);assert.equal(back.supportDepth,null);
    await page.getByRole('button',{name:'添加侧面',exact:true}).click();assert.equal(await page.evaluate(()=>window.draft.referenceRedrawEditor.plan.objects[0].surfaces[2].role),'side');
    await choose('独立面','正面 · 未知');await page.getByRole('button',{name:'选择对应点 1',exact:true}).click();
    await page.getByLabel('母版横坐标').fill('12');await page.getByLabel('母版纵坐标').fill('14');await page.getByLabel('母版纵坐标').press('Tab');
    await page.waitForFunction(()=>window.draft.referenceRedrawEditor.plan.objects[0].surfaces[0].points[0].model?.[0]===12);
    await page.getByLabel('测点不确定度',{exact:true}).fill('0.25');await page.getByLabel('测点不确定度',{exact:true}).press('Tab');
    assert.equal(await page.evaluate(()=>window.draft.referenceRedrawEditor.plan.objects[0].surfaces[0].points[0].uncertaintyPx),0.25);
    await page.getByLabel('测点不确定度',{exact:true}).fill('');await page.getByLabel('测点不确定度',{exact:true}).press('Tab');
    assert.equal(await page.evaluate(()=>window.draft.referenceRedrawEditor.plan.objects[0].surfaces[0].points[0].uncertaintyPx),null,'数值控件清空仍表示未知，不能变为0或恢复旧数值');
    await page.evaluate(()=>window.reopen());await page.waitForFunction(()=>window.draft.referenceRedrawEditor.plan.objects[0].surfaces[0].points[0].model?.[1]===14);
    await page.evaluate(()=>window.freeze(true));await waitProperty(page,page.getByRole('button',{name:'添加对应点',exact:true}),'disabled',true);assert.equal(await page.getByRole('button',{name:'添加对应点',exact:true}).isDisabled(),true);await page.evaluate(()=>window.freeze(false));await waitProperty(page,page.getByRole('button',{name:'添加对应点',exact:true}),'disabled',false);
    await page.getByLabel('确认当前母版形状').check();await page.locator('[data-vr-master-details] > summary').click({position:{x:5,y:8}});await page.getByLabel('母版版本').fill('2');await waitProperty(page,page.getByLabel('确认当前母版形状'),'checked',false);assert.equal(await page.getByLabel('确认当前母版形状').isChecked(),false);await page.getByText(/母版几何\/版本已变化/).waitFor();
    await page.getByRole('button',{name:'已核对当前母版与对应点，重新绑定',exact:true}).click();await page.getByText(/母版几何\/版本已变化/).waitFor({state:'detached'});assert.equal(await page.getByText(/母版几何\/版本已变化/).count(),0);
    await page.getByRole('button',{name:'1×',exact:true}).click();await page.screenshot({path:path.join(out,'ui','wide.png'),fullPage:true});
    await page.getByRole('button',{name:'删除对应点 1',exact:true}).click();assert.equal(await page.evaluate(()=>window.draft.referenceRedrawEditor.plan.objects[0].surfaces[0].points.length),0);
    await page.locator('input[type=file]').setInputFiles({name:'synth.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0L10 0L10 10Z"/></svg>')});
    await page.waitForFunction(()=>window.draft.referenceRedrawEditor.plan.objects.length===2);
    // 真File读取暂停边界，取消/冻结/换参考后释放旧读取，不能把结果接到新稿。
    await page.evaluate(()=>{const original=File.prototype.arrayBuffer;File.prototype.arrayBuffer=function(){const file=this;if(file.name!=='delayed.svg')return original.call(file);return new Promise(resolve=>{window.deliverFile=async()=>resolve(await original.call(file));});};});
    const delayed={name:'delayed.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>')};
    for(const mode of ['cancel','freeze','reference']){
      await page.locator('input[type=file]').setInputFiles(delayed);await page.waitForFunction(()=>!!window.deliverFile);
      if(mode==='cancel')await page.getByRole('button',{name:'取消导入',exact:true}).click();else if(mode==='freeze'){await page.evaluate(()=>window.freeze(true));await waitProperty(page,page.getByRole('button',{name:'添加对应点',exact:true}),'disabled',true);}else await page.evaluate(()=>window.swapRef());
      await page.evaluate(async()=>{await window.deliverFile();delete window.deliverFile;});await page.getByRole('alert').filter({hasText:/取消|变化/}).waitFor();assert.equal(await page.evaluate(()=>window.draft.referenceRedrawEditor.plan.objects.length),2);
      if(mode==='freeze'){await page.evaluate(()=>window.freeze(false));await waitProperty(page,page.getByRole('button',{name:'添加对应点',exact:true}),'disabled',false);}if(mode==='reference')await page.evaluate(()=>window.restoreRef());
    }
    for(const theme of ['light','dark','black']){await page.locator('html').evaluate((e,t)=>e.setAttribute('data-theme',t),theme);await page.setViewportSize({width:360,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));}
    await page.screenshot({path:path.join(out,'ui','narrow.png'),fullPage:true});
    await page.evaluate(()=>window.swapRef());await page.getByText(/参考身份已变化/).first().waitFor();assert.equal(await page.getByRole('button',{name:'生成投影重绘候选',exact:true}).isDisabled(),true);assert.equal(await page.locator('[data-vr-redraw-stage="reference"] img').count(),0);
    await page.evaluate(()=>window.swapSource());await page.getByText(/原图身份已变化/).waitFor();assert.equal(await page.evaluate(()=>!!window.runCalled),false);
    console.log('reference editor UI: actual React import / 4x scroll click / drag / keyboard / fit-holdout-source / independent surfaces / numeric edit / save reopen / version stale / freeze / delete / late cancellation and input swap / narrow themes PASS');
  });
}
export async function runLargeReferenceUi(){
  await browserBundle('large-reference',`
    import React,{useLayoutEffect,useState}from'react';import{createRoot}from'react-dom/client';
    import * as controls from './src/modules/canvas/VectorReferenceRedrawControls';
    import{createReferenceRedrawEditor,createRectangleMaster,addEditorObjects}from'./src/core/vectorRebuild/referenceRedrawEditor';
    import './src/styles/theme.css';import './src/styles/base.css';import './src/modules/canvas/vectorRebuild.css';
    const canvas=document.createElement('canvas');canvas.width=200;canvas.height=160;canvas.getContext('2d').fillRect(0,0,200,160);
    const png=Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]),c=>c.charCodeAt(0));
    const bytes=new Uint8Array(png.length+4*1024*1024);bytes.set(png);
    let encoded='';for(let i=0;i<bytes.length;i+=16384)encoded+=String.fromCharCode(...bytes.subarray(i,i+16384));
    const payload=btoa(encoded),src='data:image/png;base64,'+payload,alias='data:image/png;name=alias;base64,'+payload;
    const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');
    const source={src,hash:'a'.repeat(64),width:100,height:80,revision:1},reference={src,hash,width:200,height:160};
    let editor=addEditorObjects(createReferenceRedrawEditor(source,reference),[await createRectangleMaster(0,0,100,100,'large-fixture')]);
    editor.plan.objects[0].surfaces[0].points=[{id:'large-point',model:[50,50],reference:[100,80],role:'unused',source:'unknown',uncertaintyPx:null}];editor.selectedPointId='large-point';
    const initial={schemaVersion:1,id:'large-draft',boardId:'b',nodeId:'n',source,reference,referenceRedrawEditor:editor,candidates:[],protectedRegions:[],selectedObjectIds:[],config:{engine:'inkvec-constrained',protectDetails:false,tolerance:.5,lockedPalette:[]},execution:'idle',attachment:'draft',operationRevision:0};
    window.perfStats={largeSourceSerializations:0,largeSourceStacks:[],geometrySerializations:0,saveCount:0,swapImages:[]};
    const original=JSON.stringify;
    JSON.stringify=function(value,replacer,space){if(replacer!==undefined)return original.call(JSON,value,replacer,space);return original.call(JSON,value,(key,v)=>{if(typeof v==='string'&&v.length>1000000&&v.startsWith('data:')){window.perfStats.largeSourceSerializations++;window.perfStats.largeSourceStacks.push(new Error('large source serialization').stack);}if(v&&typeof v==='object'&&(v.kind==='rectangle'||v.kind==='bezier'))window.perfStats.geometrySerializations++;return v;},space);};
    function Host(){const[d,set]=useState(initial),[frozen,freeze]=useState(false);window.largeDraft=d;window.largeFreeze=freeze;
      window.largeAlias=()=>{window.captureAlias=true;set(v=>({...v,reference:{...v.reference,src:alias}}));};
      window.largeGeometry=()=>set(v=>{const next={...v,referenceRedrawEditor:structuredClone(v.referenceRedrawEditor)};next.referenceRedrawEditor.plan.objects[0].geometry.width+=1;return next;});
      window.exerciseInputGuard=()=>{const guard=controls.sameReferenceRedrawInputs;if(typeof guard!=='function')return{available:false};return{available:true,same:guard(d,d),sourceSrc:guard(d,{...d,source:{...d.source,src:alias}}),refSrc:guard(d,{...d,reference:{...d.reference,src:d.reference.src===src?alias:src}}),revision:guard(d,{...d,source:{...d.source,revision:2}}),refHash:guard(d,{...d,reference:{...d.reference,hash:'d'.repeat(64)}})};};
      useLayoutEffect(()=>{if(window.captureAlias){window.perfStats.swapImages.push(document.querySelectorAll('[data-vr-redraw-stage="reference"] img').length);window.captureAlias=false;}},[d.reference.src]);
      return <div style={{maxWidth:680,margin:8}}><controls.VectorReferenceRedrawControls draft={d} frozen={frozen} onChange={next=>set(v=>{if(controls.sameReferenceRedrawInputs&&!controls.sameReferenceRedrawInputs(v,d))return v;window.perfStats.saveCount++;window.savedLargeEditor=JSON.parse(JSON.stringify(next));return{...v,referenceRedrawEditor:next};})} onRun={()=>{throw Error('不允许生成');}}/></div>;
    }createRoot(document.getElementById('root')).render(<Host/>);window.ready=true;
  `,async page=>{
    await openProfessional(page);
    const img=page.locator('[data-vr-redraw-stage="reference"] img');await img.waitFor();
    const statsBefore=await page.evaluate(()=>({...window.perfStats}));
    assert.equal(statsBefore.largeSourceSerializations,0,'初次预览身份/作用域不能JSON序列化大图src');
    const marker=page.getByRole('button',{name:'参考对应点 1',exact:true});await marker.scrollIntoViewIfNeeded();
    const dragStart=async()=>{const b=await marker.boundingBox();await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));return{x:b.x+b.width/2,y:b.y+b.height/2};};
    const start=await dragStart(),traversals=await page.evaluate(()=>window.perfStats.geometrySerializations);
    await page.mouse.move(start.x+30,start.y+20,{steps:24});await page.evaluate(()=>new Promise(requestAnimationFrame));
    assert.equal(await page.evaluate(()=>window.perfStats.geometrySerializations),traversals,'本地多步拖动重绘不能重新JSON遍历未变几何/面');
    await page.mouse.up();await page.waitForFunction(()=>window.perfStats.saveCount>0);
    const committed=await page.evaluate(()=>window.largeDraft.referenceRedrawEditor.plan.objects[0].surfaces[0].points[0].reference);
    const oldImg=await img.getAttribute('src'),beforeAlias=await dragStart();await page.mouse.move(beforeAlias.x+20,beforeAlias.y+15,{steps:5});await page.evaluate(()=>window.largeAlias());await page.mouse.up();
    assert.deepEqual(await page.evaluate(()=>window.largeDraft.referenceRedrawEditor.plan.objects[0].surfaces[0].points[0].reference),committed,'same hash/dim但src变动必须拒绝旧drag');
    assert.deepEqual(await page.evaluate(()=>window.perfStats.swapImages),[0],'src变化的第一个React commit必须撤下旧预览');await img.waitFor();assert.notEqual(await img.getAttribute('src'),oldImg);
    const freezeStart=await dragStart();await page.mouse.move(freezeStart.x+15,freezeStart.y+10,{steps:5});await page.evaluate(()=>window.largeFreeze(true));await waitProperty(page,page.getByRole('button',{name:'创建矩形母版',exact:true}),'disabled',true);await page.mouse.up();assert.deepEqual(await page.evaluate(()=>window.largeDraft.referenceRedrawEditor.plan.objects[0].surfaces[0].points[0].reference),committed);await page.evaluate(()=>window.largeFreeze(false));await waitProperty(page,page.getByRole('button',{name:'创建矩形母版',exact:true}),'disabled',false);
    const geometryStart=await dragStart();await page.mouse.move(geometryStart.x+15,geometryStart.y+10,{steps:5});await page.evaluate(()=>window.largeGeometry());await page.mouse.up();assert.deepEqual(await page.evaluate(()=>window.largeDraft.referenceRedrawEditor.plan.objects[0].surfaces[0].points[0].reference),committed);
    const guard=await page.evaluate(()=>window.exerciseInputGuard());assert.deepEqual(guard,{available:true,same:true,sourceSrc:false,refSrc:false,revision:false,refHash:false});
    await page.getByRole('button',{name:'创建矩形母版',exact:true}).click();await page.waitForFunction(()=>window.largeDraft.referenceRedrawEditor.plan.objects.length===2);
    const result=await page.evaluate(()=>({...window.perfStats,sourceChars:window.largeDraft.source.src.length,referenceChars:window.largeDraft.reference.src.length}));
    await fs.writeFile(path.join(out,'large-reference','RESULT.json'),JSON.stringify(result,null,2));
    assert.equal(result.largeSourceSerializations,0,'拖动/保存guard/异步导入不能JSON序列化大图src');
    console.log('large reference: >5MiB real PNG data URI / 24-step drag memo / same-hash-src replacement / stale drag and preview rejection / scalar Panel guard / async import snapshot PASS');
  });
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){if(process.env.VECTOR_EDITOR_PERF_ONLY!=='1')await runUi();await runLargeReferenceUi();}
