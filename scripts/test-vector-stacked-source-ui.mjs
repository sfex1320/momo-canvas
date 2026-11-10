/** P16-V：隔离真实 React/Worker，确认回源状态、候选回开和三主题窄窗口。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from './qa/p13-integ-vite.mjs';
import react from '@vitejs/plugin-react';
const root=process.cwd(),cacheRoot=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p16-v'),cache=path.join(cacheRoot,'ui'),out=path.resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-vector-stacked-source-ui"),port=Number(process.env.MOMO_QA_PORT??1660);
await fs.mkdir(cache,{recursive:true});for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
// 冷缓存和调度器的独立目录没有 V 阶段产物；按同一真实夹具和参数生成一次。
const sofaResult=path.resolve(process.env.MOMO_QA_STACKED_SOURCE_RESULT??path.join(cacheRoot,'sofa-after-stacked.json'));
if(!await fs.stat(sofaResult).catch(()=>undefined)){
  const {loadApi,backend}=await import('./p16-v-utils.mjs'),api=await loadApi();
  const input=await backend.decode(await fs.readFile('work/build-cache/p16-fixtures/sofa-src.png'));
  const result=await api.structuredRedraw({...input,options:{tolerance:1,gradient:'auto',layering:'stacked',structureOptimize:'auto',partEngine:'geometry',computeDevice:'cpu'}},backend);
  await fs.mkdir(path.dirname(sofaResult),{recursive:true});await fs.writeFile(sofaResult,JSON.stringify(result));
}
await fs.writeFile(path.join(cache,'index.html'),'<meta charset="utf-8"><title>P16 叠放回源检查</title><div id="root"></div><script type="module" src="./harness.tsx"></script>');
await fs.writeFile(path.join(cache,'harness.tsx'),`
import React from 'react';import {createRoot} from 'react-dom/client';
import {VectorRebuildEditor} from '/src/modules/canvas/VectorRebuildPanel';
import {VectorSourceStatus} from '/src/modules/canvas/VectorPartsStatus';
import {useBoard} from '/src/core/stores/boardStore';
import {asVectorRebuildDraft} from '/src/core/vectorRebuild/draft';
import {validateStructured,compactStructuredResult} from '/src/core/vectorRebuild/structuredCandidate';
import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/canvas/canvas.css';
const cv=document.createElement('canvas');cv.width=160;cv.height=128;const ctx=cv.getContext('2d');ctx.fillStyle='#101010';ctx.fillRect(16,16,128,96);ctx.fillStyle='#f8f8f8';ctx.fillRect(28,28,104,72);ctx.fillStyle='#eeb923';ctx.fillRect(40,45,22,20);ctx.fillStyle='#101010';ctx.fillRect(72,44,8,36);
const node={id:'p16-source-node',type:'image',position:{x:0,y:0},data:{src:cv.toDataURL(),rev:1,status:'done'}},boardId='p16-source-qa';
useBoard.setState({activeId:boardId,loaded:true,boards:{[boardId]:{meta:{id:boardId,name:'P16叠放',updatedAt:0},nodes:[node],edges:[]}},nodes:[node],edges:[]});
let view=createRoot(document.getElementById('root'));const mount=()=>view.render(<VectorRebuildEditor nodeId={node.id} partMasks={[]}/>);
window.getDraft=()=>useBoard.getState().nodes[0].data.vectorRebuild;
window.configure=()=>{const n=useBoard.getState().nodes[0],d=n.data.vectorRebuild;useBoard.setState({nodes:[{...n,data:{...n.data,vectorRebuild:{...d,config:{...d.config,layering:'stacked',gradient:'auto',partEngine:'geometry',computeDevice:'cpu'}}}}]});};
window.reopen=()=>{view.unmount();const d=asVectorRebuildDraft(JSON.parse(JSON.stringify(window.getDraft())));if(!d)throw Error('候选回开失败');const n=useBoard.getState().nodes[0];useBoard.setState({nodes:[{...n,data:{...n.data,vectorRebuild:d}}]});view=createRoot(document.getElementById('root'));mount();};
window.check=()=>{const d=window.getDraft(),c=d.candidates.find(c=>c.id===d.selectedCandidateId);return {layering:d.config.layering,candidate:validateStructured(c.structured),tauri:!!window.__TAURI_INTERNALS__};};
window.actualWarning=async()=>{const result=await fetch('/${path.relative(root,sofaResult).replaceAll('\\','/')}').then(r=>r.json());if(!result.metrics.sourceComparison.noticeableDifference)throw Error('真实sofa没有警示记录');const host=document.createElement('div');host.id='actual-warning';host.style.cssText='position:fixed;left:24px;top:24px;width:640px;max-width:calc(100vw - 48px);padding:16px;background:var(--panel-solid);z-index:9999';document.body.append(host);createRoot(host).render(<VectorSourceStatus value={compactStructuredResult(result,1)}/>);return result.metrics.sourceComparison;};
mount();
`);
const {chromium}=createRequire(path.resolve(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','placeholder.js'))('playwright');
const server=await createServer({configFile:false,root,configLoader:'runner',plugins:[react()],cacheDir:path.join(cache,'vite-cache'),server:{host:'127.0.0.1',port,strictPort:true,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},optimizeDeps:{entries:[path.join(cache,'index.html')]}});
let browser;const results={layouts:[],errors:[]};
try{
  await server.listen();browser=await chromium.launchPersistentContext(path.join(cache,'chrome-profile'),{headless:true,env:process.env,viewport:{width:1440,height:960},args:['--disable-gpu','--disk-cache-dir='+path.join(cache,'chrome-cache')]});
  const page=await browser.newPage();page.setDefaultTimeout(120000);page.on('pageerror',e=>results.errors.push(e.message));
  await page.goto('http://127.0.0.1:'+port+'/'+path.relative(root,path.join(cache,'index.html')).replaceAll('\\','/'));
  await page.waitForSelector('[data-vr-step="2"]',{state:'attached'});await page.evaluate(()=>window.configure());
  await page.locator('[data-vr-step="3"] > summary').evaluate(e=>e.parentElement.open=true);await page.locator('[data-vr-run]').click();
  await page.waitForFunction(()=>['done','failed'].includes(window.getDraft()?.execution));const draft=await page.evaluate(()=>window.getDraft());assert.equal(draft.execution,'done',draft.error);
  const status=page.locator('[data-vr-source-comparison]');await status.waitFor();const note=await status.innerText();assert.match(note,/回源检查：叠放 MAE.*核心差异/);assert.doesNotMatch(note,/挖空|差异较大的区域/);assert.match(await status.getAttribute('title'),/核心占比大于0.5%或MAE大于12/);assert.equal((await page.evaluate(()=>window.check())).tauri,false);
  await page.evaluate(()=>window.reopen());await page.locator('[data-vr-step="3"] > summary').evaluate(e=>e.parentElement.open=true);assert.equal(await status.innerText(),note);results.persisted=true;
  await page.getByRole('button',{name:'优化前',exact:true}).click();await page.waitForFunction(()=>window.check().candidate.optimization.active==='before');const beforeNote=await status.innerText();assert.match(beforeNote,/回源检查：叠放 MAE/);
  await page.getByRole('button',{name:'优化后',exact:true}).click();await page.waitForFunction(()=>window.check().candidate.optimization.active==='after');assert.equal(await status.innerText(),note);results.optimizationReportSwitch={before:beforeNote,after:note};
  for(const theme of ['light','dark','black']){
    await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await status.scrollIntoViewIfNeeded();
    const layout=await status.evaluate(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return {width:r.width,left:r.left,right:r.right,scroll:e.scrollWidth,client:e.clientWidth,fontSize:s.fontSize,color:s.color,text2:getComputedStyle(document.documentElement).getPropertyValue('--text-2').trim()};});assert.ok(layout.scroll<=layout.client+1);assert.equal(layout.fontSize,'12px');
    await page.screenshot({path:path.join(out,'ui-'+theme+'.png')});results.layouts.push({theme,...layout});
  }
  await page.setViewportSize({width:800,height:800});await status.scrollIntoViewIfNeeded();const narrow=await status.evaluate(e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width,viewport:innerWidth,scroll:e.scrollWidth,client:e.clientWidth};});assert.ok(narrow.left>=0&&narrow.right<=narrow.viewport+1);assert.ok(narrow.scroll<=narrow.client+1);await page.screenshot({path:path.join(out,'ui-narrow.png')});results.narrow=narrow;
  assert.equal((await page.evaluate(()=>window.check())).layering,'stacked','回源检查不改变用户模式');assert.deepEqual(results.errors,[]);results.note=note;results.passed=true;
  await page.evaluate(()=>document.documentElement.dataset.theme='light');results.actualWarning=await page.evaluate(()=>window.actualWarning());const warning=page.locator('#actual-warning [data-vr-source-comparison]');await warning.waitFor();assert.match(await warning.innerText(),/与原图差异较大的区域约占 10.448%/);assert.ok(await warning.evaluate(e=>e.classList.contains('vr-hint')));await page.locator('#actual-warning').screenshot({path:path.join(out,'ui-source-warning.png')});
}finally{await browser?.close();await server.close();await fs.writeFile(path.join(out,'ui-results.json'),JSON.stringify(results,null,2));}
console.log(JSON.stringify(results));
