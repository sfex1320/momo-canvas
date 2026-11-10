/** P12-T4：独立 Vite1434、真实 React/Runner/Worker，全部本地像素，无模型请求。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from './qa/p13-integ-vite.mjs';
import react from '@vitejs/plugin-react';
import {ensureBaseline} from './vector-structured-gradient-utils.mjs';
const root=process.cwd(),tmp=path.resolve(process.env.MOMO_QA_CACHE??process.env.TEMP??'work/build-cache/p12x-final','gradient-runtime'),out=path.resolve(process.env.MOMO_QA_EVIDENCE??process.env.MOMO_QA_OUT??'work/build-cache/vector-structured-p12/gradient-runtime'),port=Number(process.env.MOMO_QA_PORT??1434);
const baselineUrl='/'+path.relative(root,await ensureBaseline()).replaceAll('\\','/');
await fs.mkdir(tmp,{recursive:true});await fs.mkdir(out,{recursive:true});for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=tmp;
const {chromium}=createRequire(path.resolve(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','placeholder.js'))('playwright');
await fs.writeFile(path.join(tmp,'index.html'),'<meta charset="utf-8"><title>P12 结构化渐变验收</title><div id="root"></div><script type="module" src="./harness.tsx"></script>');
await fs.writeFile(path.join(tmp,'harness.tsx'),`
import React from 'react';import {createRoot} from 'react-dom/client';
import {VectorRebuildEditor} from '/src/modules/canvas/VectorRebuildPanel';
import {useBoard} from '/src/core/stores/boardStore';
import {asVectorRebuildDraft} from '/src/core/vectorRebuild/draft';
import {startStructuredRedraw,startRefitParts,releaseStructuredSession} from '/src/core/vectorRebuild/structured/client';
import {compactStructuredResult,structuredSvg,validateStructured,commitPartMove} from '/src/core/vectorRebuild/structuredCandidate';
import {structuredPng} from '/src/core/vectorRebuild/structuredRender';
import {createOffscreenRasterBackend} from '/src/core/vectorRebuild/structured/backend';
import {prepareColorPalette,paletteColorKey} from '/src/core/vectorRebuild/structured/colorMerge';
import {createReplay} from '/src/core/vectorRebuild/structured/refit';
import {auditSvg} from '/src/core/vectorRebuild/svgAudit';
import {buildPartsSvg} from '/src/core/partsVector';
import * as baseline from ${JSON.stringify(baselineUrl)};
import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/canvas/canvas.css';
const canvas=document.createElement('canvas');canvas.width=canvas.height=96;const ctx=canvas.getContext('2d'),gradient=ctx.createLinearGradient(0,0,96,0);gradient.addColorStop(0,'#f8d18a');gradient.addColorStop(1,'#a8634e');ctx.fillStyle=gradient;ctx.fillRect(0,0,96,96);ctx.fillStyle='#231a19';ctx.fillRect(24,18,48,60);ctx.fillStyle=gradient;ctx.fillRect(30,24,36,21);ctx.fillRect(30,51,36,21);
const node={id:'gradient-node',type:'image',position:{x:0,y:0},data:{src:canvas.toDataURL(),rev:1,status:'done'}},boardId='p12-gradient-qa';
useBoard.setState({activeId:boardId,loaded:true,boards:{[boardId]:{meta:{id:boardId,name:'渐变测试',updatedAt:0},nodes:[node],edges:[]}},nodes:[node],edges:[]});
let root=createRoot(document.getElementById('root'));const mount=()=>root.render(<VectorRebuildEditor nodeId={node.id} partMasks={[]}/>);
window.getDraft=()=>useBoard.getState().nodes[0].data.vectorRebuild;
window.reopen=()=>{root.unmount();const d=asVectorRebuildDraft(JSON.parse(JSON.stringify(window.getDraft())));if(!d)throw Error('回开失败');const n=useBoard.getState().nodes[0];useBoard.setState({nodes:[{...n,data:{...n.data,vectorRebuild:d}}]});root=createRoot(document.getElementById('root'));mount();};
window.check=async()=>{
 const backend=createOffscreenRasterBackend(),d=window.getDraft(),c=d.candidates[d.candidates.length-1],s=c.structured;
 if(!s)throw Error('没有结构化候选');validateStructured(JSON.parse(JSON.stringify(s)));
 const audit=auditSvg(c.svg);if(!audit.ok)throw Error(audit.reason);
 const px=await backend.decode(await structuredPng(s,96,96)),svgPx=await backend.renderToPixels(c.svg,96,96),left=Array.from(px.rgba.slice((10*96+8)*4,(10*96+8)*4+4)),right=Array.from(px.rgba.slice((10*96+86)*4,(10*96+86)*4+4));
 const refit=await startRefitParts(c.id,s,{[s.parts[0].id]:{tolerance:1.2,smoothing:65}},{recover:async()=>backend.decode(new Uint8Array(await fetch(d.source.src).then(r=>r.arrayBuffer())))}).promise;
 const next=validateStructured(refit.candidate),nextSvg=structuredSvg(next,96,96);if(!auditSvg(nextSvg).ok)throw Error('调节后审计失败');
 const moved=commitPartMove(s,s.parts[0].id,[3,2],{past:[],future:[]}),movedPng=await backend.decode(await structuredPng(moved,96,96)),movedSvg=await backend.renderToPixels(structuredSvg(moved,96,96),96,96);
 const mae=(a,b)=>a.reduce((n,v,i)=>n+Math.abs(v-b[i]),0)/a.length;
 const composed=buildPartsSvg([{id:'a',name:'甲',box:[0,0,.5,1],svg:c.svg},{id:'b',name:'乙',box:[.5,0,.5,1],svg:c.svg}],{width:192,height:96});
 const composedAudit=auditSvg(composed);if(!composedAudit.ok)throw Error('拆件总稿：'+composedAudit.reason);
 const bad=['<script/>','<defs><linearGradient id="a" href="https://bad.test/x"/></defs>','<defs><linearGradient id="a" href="#a"/></defs>'].map(body=>auditSvg('<svg xmlns="http://www.w3.org/2000/svg">'+body+'</svg>').ok);
 const ctrl=new AbortController(),pixels={width:4096,height:4096,rgba:new Uint8ClampedArray(4096*4096*4).fill(255)},job=startStructuredRedraw({...pixels,options:{gradient:'auto'}},{signal:ctrl.signal,onProgress:p=>{if(p.stage==='主色')ctrl.abort();}});const canceled=await job.promise.then(()=>'',e=>e.name);
 return {audit:true,left,right,previewMae:mae(px.rgba,svgPx.rgba),moveMae:mae(movedPng.rgba,movedSvg.rgba),gradientsBefore:s.parts.flatMap(p=>p.paints).filter(p=>p.gradient).length,gradientsAfter:next.parts.flatMap(p=>p.paints).filter(p=>p.gradient).length,options:s.options,parameters:c.parameters,canceled,cancelPixels:4096*4096,bad,composedAudit:composedAudit.ok,tauri:!!window.__TAURI_INTERNALS__};
};
window.sample=async()=>{
 const bitmap=await createImageBitmap(await fetch(${JSON.stringify('/'+path.relative(root,path.resolve(process.env.MOMO_QA_IMAGE??'work/build-cache/parts-fixtures/autumn-poster-screenshot.png')).replaceAll('\\','/'))}).then(r=>r.blob())),cv=new OffscreenCanvas(407,709),ct=cv.getContext('2d');ct.drawImage(bitmap,0,0);bitmap.close();const image={width:407,height:709,rgba:ct.getImageData(0,0,407,709).data},backend=createOffscreenRasterBackend(),rows=[];
 for(const [label,options] of [['改前',{}],['改后',{gradient:'auto',layering:'stacked'}]]){
  const id='poster-'+label,start=performance.now(),result=label==='改前'?await baseline.structuredRedraw(image,backend):await startStructuredRedraw({...image,options},{candidateId:id}).promise;
  rows.push({label,objects:(result.svg.match(/data-element=/g)||[]).length,anchors:result.metrics.anchors.total,colors:result.plan.palette.filter(c=>c.pixels>0).length,gradients:result.plan.palette.filter(c=>c.gradient).length,mae:result.metrics.color.maeRGB,rmse:result.metrics.color.rmseRGB,elapsedMs:performance.now()-start,svg:result.svg});releaseStructuredSession(id);
 }
 return rows;
};
window.paletteCheck=async()=>{const d=window.getDraft(),c=d.candidates.find(c=>c.id===d.selectedCandidateId),s=c.structured,backend=createOffscreenRasterBackend(),image=await backend.decode(new Uint8Array(await fetch(d.source.src).then(r=>r.arrayBuffer()))),p=prepareColorPalette(image.rgba,image.width,image.height,s.options,s.corrections);return p.palette.map(color=>({key:paletteColorKey(color),label:color.hex+(color.gradient?' · 渐变':''),gradient:!!color.gradient}));};
mount();window.ready=true;
`);
const server=await createServer({configFile:false,root,plugins:[react({include:/\.(jsx|tsx)$/})],cacheDir:path.join(tmp,'vite-cache'),server:{host:'127.0.0.1',port,strictPort:true,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},optimizeDeps:{entries:[path.join(tmp,'index.html')]}});
let browser;
try{
 await server.listen();browser=await chromium.launch({headless:true,env:process.env,args:['--disk-cache-dir='+path.join(tmp,'chrome-cache')]});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.setDefaultTimeout(120000);page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+port+'/'+path.relative(root,path.join(tmp,'index.html')).replaceAll('\\','/'));await page.waitForSelector('[data-vr-structured-colors]',{state:'attached'});
 let d=await page.evaluate(()=>window.getDraft());assert.equal(d.config.gradient,'auto');assert.equal(d.config.layering,'stacked');
 await page.locator('[data-vr-step="2"] > summary').evaluate(e=>e.parentElement.open=true);
 const controls=page.locator('[data-vr-structured-colors]');
 for(const [title,label] of [['颜色数','8'],['渐变','关闭'],['文字孔洞','挖空']]){
  
  await controls.locator('label').filter({hasText:title}).locator('.pop-trigger').click();await page.locator('.pop-item').filter({has:page.locator('.pi-label',{hasText:new RegExp('^'+label+'$')})}).click();
 }
 await page.waitForFunction(()=>window.getDraft().config.colorCount===8&&window.getDraft().config.gradient==='off'&&window.getDraft().config.layering==='cutout');
 await page.evaluate(()=>window.reopen());await page.waitForSelector('[data-vr-structured-colors]',{state:'attached'});
 d=await page.evaluate(()=>window.getDraft());assert.equal(d.config.colorCount,8);assert.equal(d.config.gradient,'off');assert.equal(d.config.layering,'cutout');
 await page.locator('[data-vr-step="2"] > summary').evaluate(e=>e.parentElement.open=true);
 for(const [title,label] of [['渐变','自动'],['文字孔洞','叠放']]){await controls.locator('label').filter({hasText:title}).locator('.pop-trigger').click();await page.locator('.pop-item').filter({has:page.locator('.pi-label',{hasText:new RegExp('^'+label+'$')})}).click();}
 await page.locator('[data-vr-step="3"] > summary').evaluate(e=>e.parentElement.open=true);await page.locator('[data-vr-run]').click();
 await page.waitForFunction(()=>['done','failed'].includes(window.getDraft()?.execution),{timeout:180000});d=await page.evaluate(()=>window.getDraft());assert.equal(d.execution,'done',d.error);
 const checks=await page.evaluate(()=>window.check());assert.equal(checks.tauri,false);assert.ok(checks.left[0]-checks.right[0]>40);assert.ok(checks.previewMae<.01);assert.ok(checks.moveMae<.01);assert.ok(checks.gradientsAfter>0);assert.deepEqual(checks.bad,[false,false,false]);assert.equal(checks.canceled,'AbortError');assert.equal(checks.options.colorCount,8);assert.equal(checks.parameters.gradient,'auto');
 await page.evaluate(()=>window.reopen());await page.waitForSelector('[data-vr-structured-metrics]',{state:'attached'});await page.locator('[data-vr-step="3"] > summary').evaluate(e=>e.parentElement.open=true);assert.match(await page.locator('[data-vr-structured-metrics]').innerText(),/颜色数.*渐变数.*对象数/s);

 // W5 色板改为按展开懒算；真实打开入口后仍逐项比较同源主色结果。
 await page.locator('[data-vr-colors] > summary').click();
 const palette=await page.evaluate(()=>window.paletteCheck());await page.waitForFunction(expected=>{const keys=[...document.querySelectorAll('[data-vr-color]')].map(e=>e.dataset.vrColor);return JSON.stringify(keys)===JSON.stringify(expected);},palette.map(c=>c.key));
 const gradientColor=palette.find(c=>c.gradient),solidColor=palette.find(c=>!c.gradient);assert.ok(gradientColor&&solidColor,'固定 8 色＋渐变的色板同时包含渐变和文字');
 await page.locator('[data-vr-color]').filter({hasText:gradientColor.label.split(' · ')[0]}).first().click();await page.locator('[data-vr-color]').filter({hasText:solidColor.label}).first().click({modifiers:['Control']});
 const picker=page.locator('[data-vr-colors] .vr-tool-row').last().locator('button').first();await picker.click();await page.locator('.pop-layer').getByText(gradientColor.label,{exact:true}).click();await page.getByRole('button',{name:'合并所选',exact:true}).click();
 const waitMerge=async()=>{await page.waitForFunction(()=>['done','failed'].includes(window.getDraft()?.execution));const state=await page.evaluate(()=>window.getDraft());assert.equal(state.execution,'done',state.error);const colors=page.locator('[data-vr-colors]');if(!await colors.evaluate(e=>e.open))await colors.locator(':scope > summary').click();await page.waitForFunction(()=>!!document.querySelector('[data-vr-colors] fieldset')&&!document.querySelector('[data-vr-colors] fieldset').disabled);};await waitMerge();
 const mergeState=await page.evaluate(()=>{const d=window.getDraft();return d.candidates.find(c=>c.id===d.selectedCandidateId).structured;});assert.equal(mergeState.corrections[0].into,gradientColor.key);assert.ok(mergeState.parts.some(p=>p.paints.some(p=>p.gradient)));
 const restore=async()=>{await page.locator('[data-vr-corrections]').evaluate(e=>e.open=true);await page.getByRole('button',{name:'删除校对1',exact:true}).click();await page.getByRole('button',{name:'按校对重新生成',exact:true}).click();await waitMerge();};await restore();
 await page.locator('[data-vr-corrections]').evaluate(e=>e.open=true);await page.getByRole('button',{name:'框选合并',exact:true}).click();const stageBox=await page.locator('[data-vr-correction-stage]').boundingBox();await page.mouse.move(stageBox.x+stageBox.width*5/96,stageBox.y+stageBox.height*5/96);await page.mouse.down();await page.mouse.move(stageBox.x+stageBox.width*20/96,stageBox.y+stageBox.height*15/96,{steps:4});await page.mouse.up();
 for(const [label,text] of [['选框范围','相交'],['合并方式','合并为渐变']]){await page.locator('[data-vr-correction-choice] label').filter({hasText:label}).locator('button').first().click();await page.locator('.pop-layer').getByText(text,{exact:true}).click();}
 await page.getByRole('button',{name:'确认合并',exact:true}).click();await waitMerge();const manual=await page.evaluate(()=>{const d=window.getDraft();return d.candidates.find(c=>c.id===d.selectedCandidateId).structured;});assert.equal(manual.corrections[0].mode,'gradient');assert.ok(manual.parts.some(p=>p.paints.some(p=>p.gradient)));await page.evaluate(()=>window.reopen());await page.locator('[data-vr-colors]').waitFor();await restore();
 checks.paletteReplay=palette;checks.gradientTargetMerge=true;checks.manualGradientReplay=true;
 const layouts=[];
 for(const theme of ['light','dark','black']){await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await page.locator('[data-vr-step="2"] > summary').evaluate(e=>e.parentElement.open=true);await controls.scrollIntoViewIfNeeded();const bounds=await controls.evaluate(e=>({client:e.clientWidth,scroll:e.scrollWidth,rows:[...e.querySelectorAll('label')].map(label=>{const r=label.getBoundingClientRect(),trigger=label.querySelector('.pop-trigger').getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,triggerRight:trigger.right,height:r.height};})}));assert.ok(bounds.scroll<=bounds.client+1);assert.equal(bounds.rows.length,3);for(let i=0;i<bounds.rows.length;i++){const r=bounds.rows[i];assert.ok(r.triggerRight<=r.right+1,'控件不裁切');assert.ok(r.height<40,'标签不竖排');if(i)assert.ok(r.top>=bounds.rows[i-1].bottom,'设置逐行排列');}layouts.push({theme,...bounds});await page.screenshot({path:path.join(out,theme+'.png')});}
 console.log('PASS：UI、草稿回开、真实 Worker、渐变预览/回评、移动、调节、审计、取消与拆件总稿');
 const samples=await page.evaluate(()=>window.sample());for(const s of samples){await fs.writeFile(path.join(out,s.label==='改前'?'poster-before.svg':'poster-after.svg'),s.svg);delete s.svg;}
 assert.deepEqual(errors,[]);await fs.writeFile(path.join(out,'runtime.json'),JSON.stringify({checks,layouts,samples,errors},null,2));console.log(JSON.stringify({checks,layouts,samples,errors},null,2));
}finally{await browser?.close();await server.close();}
