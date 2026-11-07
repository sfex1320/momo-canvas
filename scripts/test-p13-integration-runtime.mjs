/** 合并交互：真实 React 组件和产品管线，模型/本地服务/原生文件仅替换边界。 */
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {runtimeQA as textQA} from './qa/p13-parts-runtime.mjs';
import {fixture,realJob} from './qa/p13-text-harness.mjs';
import {runtimeQA as speedQA} from './p13-speed-harness.mjs';
import {recognitionHarness} from './qa/p13-recognition-harness.mjs';
import {realHarness} from './test-parts-perf-real-runtime.mjs';
const out=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/p13-integ/integration');await mkdir(out,{recursive:true});
const result={checks:[],cases:{}};
async function check(name,fn){try{result.cases[name]=await fn();result.checks.push(name);console.log('通过：'+name);}catch(error){result.cases[name]={failure:error.stack};process.exitCode=1;console.error(name+'\n'+error.stack);}await writeFile(join(out,'integration.json'),JSON.stringify(result,null,2));}
const job=await realJob(),src=await fixture('real-20261106/assets/blob-68007130e305.png');
const exportUI=`
import {ExportStep} from './src/modules/canvas/parts/ExportStep';
function ExportUI(){useBoard(s=>s.nodes);return <ExportStep job={job()} current busy={false} onError={error=>window.qa.error=error} onAction={fn=>{window.qa.exportPending=fn().catch(error=>window.qa.error=error.message);}}/>;}
window.qa.exportUI=()=>root.render(<ExportUI/>);
`;
await check('W2+W5 纯文字件与内存缓存',()=>textQA(async page=>{
 const values=await page.evaluate(async({job,src})=>{
  const q=window.qa;q.reset(src,job.sourceSize);const old=job.items.at(-1),analysis=await q.pixels.runPartsPixelTask({type:'textOnly',sheet:{src},box:old.box,texts:old.textConversion.texts,ignored:old.textConversion.ignored}),item={...old,result:undefined,placement:undefined,previousResults:undefined,status:'idle',textConversion:{...old.textConversion,baseSrc:src,sourceSize:job.sourceSize,sheetBox:old.box,textOnly:analysis.textOnly,rendered:undefined}};
  const j=q.save({...q.job(),items:[item]}),quote=q.engine.quoteQuickElements(j);await q.engine.runQuickElements(j,[item.id],'redraw',()=>{},quote);
  const data=await q.assembly.partsExportData(q.job()),c=data.job.items[0].textConversion,layers=c.rendered;
  const cached=q.text.cachePartTextRendered(c,layers),cold=JSON.parse(JSON.stringify(data.job));q.save(cold);const restored=await q.assembly.partsExportData(cold);q.save(restored.job);q.render();
  return {requests:q.requests.length,method:restored.job.items[0].result.method,cached:!!cached.rendered?.length,enumerable:Object.keys(cached).includes('rendered'),serialized:JSON.stringify(cold).includes('"rendered"'),texts:restored.layers.filter(l=>l.posterText).map(l=>l.posterText.confirmedText),ready:q.rules.quickElementReady(restored.job,restored.job.items[0])};
 },{job,src});
 await page.getByRole('button',{name:'重新匹配字体和颜色',exact:true}).waitFor();
 assert.equal(values.requests,0);assert.equal(values.method,'text-only');assert.equal(values.cached,true);assert.equal(values.enumerable,false);assert.equal(values.serialized,false);assert.deepEqual(values.texts,['2027']);assert.equal(values.ready,true);return values;
}));
await check('W11+W2 PDF 图层与纯文字件',()=>textQA(async page=>{
 await page.evaluate(async({job,src})=>{const q=window.qa;q.reset(src,job.sourceSize);const old=job.items.at(-1),analysis=await q.pixels.runPartsPixelTask({type:'textOnly',sheet:{src},box:old.box,texts:old.textConversion.texts,ignored:old.textConversion.ignored}),item={...old,result:undefined,placement:undefined,previousResults:undefined,status:'idle',textConversion:{...old.textConversion,baseSrc:src,sourceSize:job.sourceSize,sheetBox:old.box,textOnly:analysis.textOnly,rendered:undefined}};const j=q.save({...q.job(),assembly:{outputScale:1,background:'sampled'},items:[item]});await q.engine.runQuickElements(j,[item.id],'redraw',()=>{},q.engine.quoteQuickElements(j));const prepared=await q.assembly.partsExportData(q.job());q.save(prepared.job);q.exportUI();},{job,src});
 await page.getByRole('checkbox',{name:'包含未矢量化部件',exact:true}).uncheck();
 await page.getByRole('button',{name:'导出原位矢量总稿 PDF',exact:true}).click();
 await page.waitForFunction(()=>window.qa.calls.some(c=>c.cmd==='parts_vector_pdf')||window.qa.error);
 const values=await page.evaluate(async()=>{const q=window.qa;await q.exportPending;const call=q.calls.find(c=>c.cmd==='parts_vector_pdf'),b=q.files[call?.args.svgPath],svg=new TextDecoder().decode(new Uint8Array(b??[])),doc=new DOMParser().parseFromString(svg,'image/svg+xml');return {error:q.error,requests:q.requests.length,call,texts:[...doc.querySelectorAll('text')].map(t=>t.textContent),images:doc.querySelectorAll('image').length,groups:doc.querySelectorAll('g[data-part-group]').length};});
 assert.equal(values.error,'');assert.equal(values.requests,0);assert.ok(values.call);assert.equal(values.call.args.allowLiveText,true);assert.deepEqual(values.texts,['2027']);assert.equal(values.images,0);assert.equal(values.groups,1);return values;
},{extraSource:exportUI}));
await check('W10+W1+W4 撤销、模型菜单与溯源打开',async()=>{
 const h=await recognitionHarness('integ-undo-model-link'),{page}=h;
 try{
  await h.seed();await page.getByRole('button',{name:'部件 1',exact:true}).click();await page.keyboard.press('Delete');
  assert.equal(await page.evaluate(()=>window.qeQA.job().items.length),2);await page.getByRole('button',{name:'撤销本步',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.qeQA.job().items.length),3);
  await page.getByRole('button',{name:'更多框选方式',exact:true}).click();await page.locator('.qe-recognition-menu .model-picker button').click();await page.locator('.pop-item').filter({has:page.getByText('gpt-4.1',{exact:true})}).click();await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'关闭拆件重绘',exact:true}).click();await page.locator('.qe-dialog').waitFor({state:'hidden'});
  const before=await page.evaluate(()=>{const q=window.qeQA,j=q.job(),s=q.useBoard.getState(),sheet={...s.nodes[0],id:'integ-linked-sheet',position:{x:400,y:0},data:{...s.nodes[0].data,planarSheet:{sourceNodeId:'qa-source',linked:false},quickElementJob:{...j,id:'integ-linked-job',sourceNodeId:'integ-linked-sheet',step:2}}};q.useBoard.setState({nodes:[...s.nodes,sheet]});q.useUi.getState().setLayerEditorNodeId('qa-source');return {model:j.recognitionModelId,items:j.items.map(i=>i.id)};});
  await page.waitForFunction(()=>window.qeQA.useUi.getState().layerEditorNodeId==='integ-linked-sheet');await page.locator('.qe-dialog[data-parts-step="2"]').waitFor();
  const after=await page.evaluate(()=>{const q=window.qeQA,j=q.useBoard.getState().nodes.find(n=>n.id==='integ-linked-sheet').data.quickElementJob;return {model:j.recognitionModelId,items:j.items.map(i=>i.id),requests:q.modelCalls.length};});
  assert.equal(before.model,'qa::gpt-4.1');assert.equal(after.model,before.model);assert.deepEqual(after.items,before.items);assert.equal(after.requests,0);assert.deepEqual(h.errors,[]);return {before,after};
 }finally{await h.close();}
});
await check('W3+W7 并行重绘、分段耗时与小窗百分比',()=>speedQA(async page=>{
 await page.evaluate(()=>{const q=window.qa;q.reset(6,true);q.modelMs=350;q.residual=true;q.showChips();window.integRun=q.run();});
 await page.locator('.run-chip').waitFor();const observed=[];
 await page.waitForFunction(()=>window.qa.progress.some(p=>p.percent>0&&p.percent<100));
 observed.push(await page.locator('.run-chip-value').innerText());
 const values=await page.evaluate(async()=>{const j=await window.integRun,q=window.qa;return {peak:q.modelPeak,requests:q.requests.length,usage:q.usage.length,status:j.items.map(i=>i.status),timings:j.items.map(i=>i.result.timings),percent:q.progress.filter(p=>Number.isFinite(p.percent)).map(p=>p.percent)};});
 await page.waitForFunction(()=>!document.querySelector('.run-chip'));
 assert.ok(observed.every(s=>/^\d+%$/.test(s)));assert.equal(values.peak,3);assert.equal(values.requests,6);assert.equal(values.usage,6);assert.deepEqual(values.status,Array(6).fill('done'));assert.equal(values.percent.at(-1),100);assert.ok(values.percent.every((v,n,a)=>v>=0&&v<=100&&(!n||v>=a[n-1])));assert.ok(values.timings.every(t=>['preprocessMs','modelMs','checkMs','removeTextMs'].every(k=>Number.isFinite(t[k])&&t[k]>=0)&&t.checkMs>0&&t.removeTextMs>0));return {...values,observed};
},{extraSource:`import React from 'react';import {createRoot} from 'react-dom/client';import {RunChips} from './src/modules/canvas/RunChips';const chipRoot=createRoot(document.getElementById('root'));window.qa.showChips=()=>chipRoot.render(<RunChips monitorOpen={false} shift={0}/>);`}));
await check('W6+W5 优化切换与候选瘦身',async()=>{
 const h=await realHarness('integ-optimize-compact'),{page}=h;
 try{
  await page.evaluate(async()=>{const q=window.realQA,c=document.createElement('canvas');c.width=192;c.height=128;const x=c.getContext('2d'),g=x.createLinearGradient(0,0,192,0);g.addColorStop(0,'#f8d18a');g.addColorStop(1,'#a8634e');x.fillStyle=g;x.fillRect(0,0,192,128);x.fillStyle='#231a19';x.fillRect(48,30,96,72);x.fillStyle=g;x.fillRect(60,42,72,18);x.fillRect(60,72,72,18);q.target='integ-vector';const s=q.useBoard.getState();q.useBoard.setState({nodes:[...s.nodes,{id:q.target,type:'image',position:{x:0,y:0},data:{src:c.toDataURL(),rev:1,status:'done'}}]});const d=await q.vectorCore.openVectorRebuild(q.target);q.vectorStore.saveVectorDraft({...d,config:{...d.config,engine:'structured-redraw',colorCount:4,gradient:'auto',layering:'stacked',computeDevice:'cpu',structureOptimize:'auto'}});q.render('vector');});
  await page.locator('[data-vr-step="3"] > summary').evaluate(e=>e.parentElement.open=true);await page.locator('[data-vr-run]').click();
  await page.waitForFunction(()=>{const q=window.realQA,d=q.vectorStore.readVectorDraft(q.vectorStore.currentMainImage(q.target).node);return ['done','failed'].includes(d?.execution);});
  let state=await page.evaluate(()=>{const q=window.realQA,d=q.vectorStore.readVectorDraft(q.vectorStore.currentMainImage(q.target).node);q.integSvg=d.candidates.at(-1)?.svg;return {execution:d.execution,error:d.error};});assert.equal(state.execution,'done',state.error);
  await page.locator('[data-vr-optimization]').waitFor();await page.getByRole('button',{name:'优化前',exact:true}).click();
  await page.waitForFunction(()=>{const q=window.realQA,d=q.vectorStore.readVectorDraft(q.vectorStore.currentMainImage(q.target).node);return d.candidates.find(c=>c.id===d.selectedCandidateId)?.structured.optimization.active==='before';});
  const compact=await page.evaluate(()=>{const q=window.realQA,d=q.vectorStore.readVectorDraft(q.vectorStore.currentMainImage(q.target).node),c=d.candidates.find(c=>c.id===d.selectedCandidateId),copies=Array.from({length:7},(_,i)=>({...c,id:'integ-copy-'+i,createdAt:Date.now()+i}));const saved=q.vectorStore.saveVectorDraft({...d,candidates:copies,selectedCandidateId:copies.at(-1).id});q.render('closed');q.render('vector');return {count:saved.candidates.length,selected:saved.selectedCandidateId,svg:saved.candidates[0].svg,active:saved.candidates[0].structured.optimization.active};});
  assert.equal(compact.count,1);assert.equal(compact.selected,'integ-copy-0');assert.equal(compact.active,'before');await page.locator('[data-vr-optimization]').waitFor();await page.getByRole('button',{name:'优化后',exact:true}).click();
  await page.waitForFunction(()=>{const q=window.realQA,d=q.vectorStore.readVectorDraft(q.vectorStore.currentMainImage(q.target).node);return d.candidates[0]?.structured.optimization.active==='after';});
  const final=await page.evaluate(()=>{const q=window.realQA,d=q.vectorStore.readVectorDraft(q.vectorStore.currentMainImage(q.target).node);return {count:d.candidates.length,svgRestored:d.candidates[0].svg===q.integSvg,execution:d.execution};});assert.equal(final.count,1);assert.equal(final.svgRestored,true);assert.deepEqual(h.errors,[]);return {compact:{...compact,svg:undefined},final};
 }finally{await h.close();}
});
assert.equal(result.checks.length,5,'五组集成交互均须通过');
