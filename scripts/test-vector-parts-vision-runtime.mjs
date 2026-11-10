/** 真实 React、runner、模块 Worker；只替换 chatStream，不发送模型请求。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from './qa/p13-integ-vite.mjs';
import react from '@vitejs/plugin-react';
const root=process.cwd(),tmp=path.resolve(process.env.MOMO_QA_CACHE??process.env.TEMP??'work/build-cache/p12x-final','vision-runtime'),out=path.resolve(process.env.MOMO_QA_EVIDENCE??process.env.MOMO_QA_OUT??'work/build-cache/vector-structured-p12/vision-runtime'),port=Number(process.env.MOMO_QA_PORT??1446);
for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]??=path.dirname(tmp);
await fs.mkdir(tmp,{recursive:true});await fs.mkdir(out,{recursive:true});
await fs.writeFile(path.join(tmp,'index.html'),'<meta charset="utf-8"><title>视觉部件离线验收</title><div id="root"></div><script type="module" src="./harness.tsx"></script>');
await fs.writeFile(path.join(tmp,'llm-stub.ts'),`
export const OPTIMIZE_SYSTEM='';export const prepareVisionMessages=async(m:any)=>m;
export async function chatStream(card:any,messages:any,options:any){
 const q=(window as any).qa;q.calls.push({model:card.model,protocol:card.protocol,messages,system:options.system});
 if(q.fail)throw Error('桩视觉服务失败');if(q.pending)return new Promise(()=>{});
 return {text:'识别结果：'+JSON.stringify({parts:q.parts})};
}
export const chatOnce=()=>{throw Error('禁止额外请求')};export const chatPromptResult=chatOnce;
`);
await fs.writeFile(path.join(tmp,'harness.tsx'),`
import React from 'react';import {createRoot} from 'react-dom/client';
import {VectorRebuildEditor} from '/src/modules/canvas/VectorRebuildPanel';
import {useBoard} from '/src/core/stores/boardStore';
import {useSettings} from '/src/core/stores/settingsStore';
import {asVectorRebuildDraft} from '/src/core/vectorRebuild/draft';
import {detectPartsByVision} from '/src/core/vectorRebuild/structured/partVision';
import {createOffscreenRasterBackend} from '/src/core/vectorRebuild/structured/backend';
import {startRefitParts,releaseStructuredSession} from '/src/core/vectorRebuild/structured/client';
import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/canvas/canvas.css';
const q=(window as any).qa={calls:[],fail:false,pending:false,parts:[{label:'底板',box:[0,0,1,1]},{label:'标题文字',box:[.04,.15,.92,.32]},{label:'左侧花丛',box:[0,.48,.64,.52]},{label:'右侧银杏叶',box:[.66,.55,.3,.16]},{label:'底部田野',box:[.44,.75,.56,.25]}]};
const settings=useSettings.getState().settings;
useSettings.setState({settings:{...settings,budget:{...settings.budget,dailyCap:0,perRunCap:0,confirmOverCost:0},models:{...settings.models,providers:[{id:'qa',name:'离线桩',baseUrl:'https://no-network.invalid',apiKey:'stub',models:{chat:{protocol:'openai',models:['gpt-4o','gpt-4o-mini','text-only-test']}}}],defaults:{...settings.models.defaults,chat:'qa::gpt-4o'}}}});
const bitmap=await createImageBitmap(await fetch(${JSON.stringify('/'+path.relative(root,path.resolve(process.env.MOMO_QA_IMAGE??'work/build-cache/parts-fixtures/autumn-poster-screenshot.png')).replaceAll('\\','/'))}).then(r=>r.blob()));
const canvas=document.createElement('canvas');canvas.width=354;canvas.height=571;const ctx=canvas.getContext('2d')!;ctx.drawImage(bitmap,20,110,354,571,0,0,354,571);bitmap.close();
const src=canvas.toDataURL(),node={id:'vision-node',type:'image',position:{x:0,y:0},data:{src,rev:1,status:'done'}},boardId='vision-board';
useBoard.setState({activeId:boardId,loaded:true,boards:{[boardId]:{meta:{id:boardId,name:'视觉识别离线验收',updatedAt:0},nodes:[node],edges:[]}},nodes:[node],edges:[]});
let root=createRoot(document.getElementById('root'));const mount=()=>root.render(<VectorRebuildEditor nodeId={node.id}/>);
q.draft=()=>useBoard.getState().nodes[0].data.vectorRebuild;
q.candidate=()=>{const d=q.draft();return d?.candidates.find(c=>c.id===d.selectedCandidateId)};
q.reopen=()=>{const saved=asVectorRebuildDraft(JSON.parse(JSON.stringify(q.draft())));if(!saved)throw Error('回开失败');root.unmount();const n=useBoard.getState().nodes[0];useBoard.setState({nodes:[{...n,data:{...n.data,vectorRebuild:saved}}]});root=createRoot(document.getElementById('root'));mount();};
q.renameProvider=()=>{const settings=useSettings.getState().settings;useSettings.setState({settings:{...settings,models:{...settings.models,providers:settings.models.providers.map(p=>p.id==='qa'?{...p,name:'桩已改名'}:p)}}});};
q.probe=async()=>{
 const cv=document.createElement('canvas');cv.width=1497;cv.height=709;const ct=cv.getContext('2d')!;ct.fillStyle='#fff';ct.fillRect(0,0,1497,709);const px={width:1497,height:709,rgba:ct.getImageData(0,0,1497,709).data};
 const original=px.rgba.slice(),r=await detectPartsByVision(px);const image=await createImageBitmap(await fetch(q.calls.at(-1).messages[0].images[0]).then(r=>r.blob()));const resize={width:image.width,height:image.height,mime:q.calls.at(-1).messages[0].images[0].slice(0,23),sourceUnchanged:px.rgba.every((v,i)=>v===original[i])};image.close();
 q.pending=true;const ctrl=new AbortController(),job=detectPartsByVision({width:354,height:571,rgba:ctx.getImageData(0,0,354,571).data},undefined,ctrl.signal);setTimeout(()=>ctrl.abort(),10);const canceled=await job.then(()=>'',e=>e.name);q.pending=false;
 const c=q.candidate();releaseStructuredSession(c.id);const recovered=await startRefitParts(c.id,c.structured,{[c.structured.parts[0].id]:{tolerance:1.2,smoothing:50}},{recover:async()=>createOffscreenRasterBackend().decode(new Uint8Array(await fetch(src).then(r=>r.arrayBuffer())))}).promise;
 return {resize,canceled,recoveredNames:recovered.candidate.parts.map(p=>p.name),recoveredSource:recovered.candidate.modelVersion,replayBytes:JSON.stringify(c.structured).length};
};
mount();
`);
const server=await createServer({configFile:false,root,plugins:[{name:'视觉请求桩',enforce:'pre',resolveId(id){if(/(?:^|\/)services\/llm(?:\.ts)?$/.test(id))return path.join(tmp,'llm-stub.ts');}},react({include:/\.(jsx|tsx)$/})],cacheDir:path.join(tmp,'vite-cache'),optimizeDeps:{entries:[path.join(tmp,'index.html')]},server:{host:'127.0.0.1',port,strictPort:true,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}}});
const req=createRequire(path.join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','placeholder.js')),{chromium}=req('playwright');
let browser;
try{
 await server.listen();browser=await chromium.launchPersistentContext(path.join(tmp,'profile'),{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,viewport:{width:1440,height:1000},args:['--disk-cache-dir='+path.join(tmp,'chrome-cache')],env:process.env});
 const page=await browser.newPage(),errors=[],external=[],workers=[];page.setDefaultTimeout(60000);page.on('pageerror',e=>{errors.push(String(e));console.log('页面错误',String(e));});page.on('worker',w=>workers.push(w.url()));
 await page.route('**/*',r=>{const u=r.request().url();if(/^https?:/.test(u)&&!u.startsWith('http://127.0.0.1:'+port+'/')){external.push(u);return r.abort();}return r.continue();});
 await page.goto('http://127.0.0.1:'+port+'/'+path.relative(root,path.join(tmp,'index.html')).replaceAll('\\','/'),{waitUntil:'commit',timeout:120000});
 await page.waitForSelector('[data-vr-run]',{state:'attached',timeout:120000});
 const open=async n=>page.locator('[data-vr-step="'+n+'"] > summary').evaluate(e=>e.parentElement.open=true);
 await open(2);const engine=page.locator('[data-vr-part-engine]');await engine.locator('.pop-trigger').first().click();await page.locator('.pop-item').filter({has:page.locator('.pi-label',{hasText:/^视觉模型$/})}).click();
 await page.waitForFunction(()=>window.qa.draft().config.partEngine==='vision');assert.match(await engine.innerText(),/图片会发给所选模型，可能产生费用/);
 // 未选择时沿用默认对话模型，纯文本模型在请求前阻断。
 await page.evaluate(()=>{const d=window.qa.draft(),n=window.qa;n.originalDefault=undefined;});
 await engine.locator('.pop-trigger').last().click();await page.locator('.pop-item').filter({hasText:'text-only-test'}).click();await engine.getByRole('alert').waitFor();
 const run=async expected=>{await open(3);await page.locator('[data-vr-run]').click();await page.waitForFunction(()=>['done','failed'].includes(window.qa.draft()?.execution),undefined,{timeout:300000});const d=await page.evaluate(()=>window.qa.draft());assert.equal(d.execution,expected,d.error);return d;};
 await run('failed');assert.equal(await page.evaluate(()=>window.qa.calls.length),0);await open(2);await engine.locator('.pop-trigger').last().click();await page.locator('.pop-item').filter({hasText:'gpt-4o-mini'}).click();
 await page.evaluate(()=>window.qa.reopen());await page.waitForSelector('[data-vr-part-engine]',{state:'attached'});assert.equal(await page.evaluate(()=>window.qa.draft().config.partVisionModelId),'qa::gpt-4o-mini');
 let d=await run('done');const s=d.candidates.at(-1).structured;assert.ok(s.parts.length>=3&&s.parts.length<=8,JSON.stringify(s.parts.map(p=>p.name)));for(const name of ['标题文字','左侧花丛','底板'])assert.ok(s.parts.some(p=>p.name===name),JSON.stringify(s.parts.map(p=>p.name)));assert.equal(s.modelVersion,'vision:gpt-4o-mini');assert.equal(s.options.partEngine,'vision');assert.ok(workers.some(u=>u.includes('worker')),'必须真实 Worker');
 await page.locator('[data-vr-part-source]').waitFor();assert.match(await page.locator('[data-vr-part-source]').innerText(),/视觉模型（gpt-4o-mini）/);
 const row=page.locator('[data-vr-part]').filter({has:page.locator('.vr-part-name',{hasText:'标题文字'})});await row.getByRole('button',{name:'隐藏标题文字',exact:true}).click();await row.getByRole('button',{name:'显示标题文字',exact:true}).waitFor();await row.locator('.vr-part-name').dblclick();await page.getByRole('textbox',{name:'部件名称',exact:true}).fill('秋日标题');await page.getByRole('textbox',{name:'部件名称',exact:true}).press('Enter');
 await page.waitForFunction(()=>window.qa.candidate().structured.parts.some(p=>p.name==='秋日标题'));await page.evaluate(()=>window.qa.reopen());await page.waitForSelector('[data-vr-part-source]',{state:'attached'});await open(3);assert.equal(await page.locator('[data-vr-part]').filter({hasText:'秋日标题'}).count(),1);
 const checks=await page.evaluate(()=>window.qa.probe());assert.ok(checks.resize.width<=1024&&checks.resize.height<=1024);assert.match(checks.resize.mime,/image\/jpeg/);assert.ok(checks.resize.sourceUnchanged);assert.equal(checks.canceled,'AbortError');assert.ok(checks.recoveredNames.includes('秋日标题'));assert.equal(checks.recoveredSource,'vision:gpt-4o-mini');assert.ok(checks.replayBytes<5*1024*1024);
 const layouts=[];for(const theme of ['light','dark','black']){await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await open(2);await engine.scrollIntoViewIfNeeded();const box=await engine.evaluate(e=>({client:e.clientWidth,scroll:e.scrollWidth}));assert.ok(box.scroll<=box.client+1);layouts.push({theme,...box});await page.screenshot({path:path.join(out,'vision-'+theme+'.png')});}
 await page.setViewportSize({width:760,height:800});await engine.scrollIntoViewIfNeeded();const narrow=await engine.evaluate(e=>({client:e.clientWidth,scroll:e.scrollWidth}));assert.ok(narrow.scroll<=narrow.client+1);await page.setViewportSize({width:1440,height:1000});
 const repeatBefore=await page.evaluate(()=>({calls:window.qa.calls.length,workers:0})),workersBefore=workers.filter(u=>u.includes('structuredWorker')).length;
 await run('done');assert.equal(await page.evaluate(()=>window.qa.calls.length),repeatBefore.calls,'同图同视觉配置不能再次请求模型');assert.equal(workers.filter(u=>u.includes('structuredWorker')).length,workersBefore,'重建应复用常驻 Worker');
 await page.evaluate(()=>window.qa.renameProvider());await run('done');assert.equal(await page.evaluate(()=>window.qa.calls.length),repeatBefore.calls,'修改服务商显示名称不能使识别缓存失效或重复计费');
 await open(2);await engine.getByRole('button',{name:'重新识别',exact:true}).click();await page.waitForFunction(()=>['done','failed'].includes(window.qa.draft()?.execution),undefined,{timeout:300000});assert.equal(await page.evaluate(()=>window.qa.calls.length),repeatBefore.calls+1,'显式重新识别必须刷新桩视觉结果');assert.equal(await page.evaluate(()=>window.qa.draft().execution),'done');
 const before=await page.evaluate(()=>({calls:window.qa.calls.length,candidates:window.qa.draft().candidates.length}));await page.evaluate(()=>window.qa.fail=true);await open(2);await engine.getByRole('button',{name:'重新识别',exact:true}).click();await page.waitForFunction(()=>window.qa.draft()?.execution==='failed',undefined,{timeout:300000});d=await page.evaluate(()=>window.qa.draft());assert.match(d.error,/桩视觉服务失败/);assert.equal(d.candidates.length,before.candidates);assert.equal(await page.evaluate(()=>window.qa.calls.length),before.calls+1);await page.getByRole('alert').filter({hasText:'桩视觉服务失败'}).first().waitFor();
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);const calls=await page.evaluate(()=>window.qa.calls.map(c=>({model:c.model,system:c.system,imageMime:c.messages[0].images[0].slice(0,23)})));
 await fs.writeFile(path.join(out,'runtime-results.json'),JSON.stringify({status:'PASS',parts:s.parts.map(p=>p.name),checks,layouts,narrow,calls,workers,external,errors},null,2));console.log('PASS：视觉选择、真实海报/Worker、隐藏改名、回开/RLE恢复、取消、能力拒绝、失败不回落、三主题与窄窗');
}finally{await browser?.close();await server.close();}
