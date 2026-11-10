/** P12-T5：真实面板、runner、Worker 的离线交互；不访问模型或原生宿主。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from './qa/p13-integ-vite.mjs';
import react from '@vitejs/plugin-react';
const root=process.cwd(),tmp=path.resolve(process.env.MOMO_QA_CACHE??process.env.TEMP??'work/build-cache/p12x-final','color-runtime'),out=path.resolve(process.env.MOMO_QA_EVIDENCE??process.env.MOMO_QA_OUT??'work/build-cache/vector-structured-p12/color-runtime'),port=Number(process.env.MOMO_QA_PORT??1434),origin='http://127.0.0.1:'+port;
for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]??=path.dirname(tmp);
await fs.mkdir(tmp,{recursive:true});await fs.mkdir(out,{recursive:true});
await fs.writeFile(path.join(tmp,'index.html'),'<meta charset="utf-8"><div id="root"></div><script type="module" src="./harness.tsx"></script>');
await fs.writeFile(path.join(tmp,'harness.tsx'),`
import React from 'react';import {createRoot} from 'react-dom/client';
import {VectorRebuildEditor} from '/src/modules/canvas/VectorRebuildPanel';
import {useBoard} from '/src/core/stores/boardStore';
import {asVectorRebuildDraft} from '/src/core/vectorRebuild/draft';
import {paletteSwatch} from '/src/modules/canvas/VectorStructuredControls';
import '/src/styles/theme.css';import '/src/styles/base.css';
let root=createRoot(document.getElementById('root'));
const canvas=document.createElement('canvas');canvas.width=180;canvas.height=140;const ctx=canvas.getContext('2d');
ctx.fillStyle='#ffffff';ctx.fillRect(0,0,180,140);ctx.fillStyle='#b02020';ctx.fillRect(15,20,45,90);ctx.fillStyle='#d05020';ctx.fillRect(60,20,40,90);ctx.fillStyle='#303090';ctx.fillRect(100,20,60,90);
window.getDraft=()=>useBoard.getState().nodes[0].data.vectorRebuild;
window.getCandidate=()=>{const d=window.getDraft();return d?.candidates.find(c=>c.id===d.selectedCandidateId);};
window.mount=(src)=>{root.unmount();const node={id:'merge-node',type:'image',position:{x:0,y:0},data:{src,rev:Date.now(),status:'idle'}};useBoard.setState({activeId:'merge-board',loaded:true,boards:{'merge-board':{meta:{id:'merge-board',name:'颜色合并离线验收',updatedAt:Date.now()},nodes:[node],edges:[]}},nodes:[node],edges:[]});root=createRoot(document.getElementById('root'));root.render(<VectorRebuildEditor nodeId="merge-node"/>);};
window.reopen=()=>{const saved=asVectorRebuildDraft(JSON.parse(JSON.stringify(window.getDraft())));if(!saved)throw Error('草稿回开失败');root.unmount();const node=useBoard.getState().nodes[0];useBoard.setState({nodes:[{...node,data:{...node.data,vectorRebuild:saved}}]});root=createRoot(document.getElementById('root'));root.render(<VectorRebuildEditor nodeId="merge-node"/>);};
window.swatch=paletteSwatch;
window.mount(canvas.toDataURL());window.ready=true;
`);
const server=await createServer({configFile:false,root,plugins:[react({include:/\.(jsx|tsx)$/})],cacheDir:path.join(tmp,'vite-cache'),server:{host:'127.0.0.1',port,strictPort:true,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},optimizeDeps:{entries:[path.join(tmp,'index.html')]}});
await server.listen();console.log('隔离 Vite '+port+' 已启动');
const req=createRequire(path.join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','placeholder.js')),{chromium}=req('playwright');
let browser;
try{
 browser=await chromium.launchPersistentContext(path.join(tmp,'profile'),{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,viewport:{width:1620,height:1100},downloadsPath:path.join(tmp,'downloads'),args:['--disk-cache-dir='+path.join(tmp,'chrome-cache')],env:process.env});
 const page=await browser.newPage(),errors=[],requests=[];page.setDefaultTimeout(40000);page.on('pageerror',e=>{errors.push(String(e));console.log('页面错误',String(e));});
 page.on('request',r=>{const u=r.url();if(/^https?:/.test(u)&&!u.startsWith(origin+'/'))requests.push(u);});
 await page.goto(origin+'/'+path.relative(root,path.join(tmp,'index.html')).replaceAll('\\','/'),{waitUntil:'commit',timeout:120000});
 await page.waitForSelector('[data-vr-run]',{state:'attached',timeout:120000});
 const candidate=()=>page.evaluate(()=>window.getCandidate());
 let lastId;
 const waitResult=async()=>{await page.waitForFunction(id=>(window.getDraft()?.execution==='done'&&window.getCandidate()?.id!==id)||window.getDraft()?.execution==='failed',lastId,{timeout:300000});lastId=(await candidate())?.id;const d=await page.evaluate(()=>window.getDraft());assert.equal(d.execution,'done',d.error);await page.locator('[data-vr-colors]').evaluate(el=>el.open=true);try{await page.waitForFunction(()=>document.querySelectorAll('[data-vr-color]').length>0&&!document.querySelector('[data-vr-colors] fieldset').disabled);}catch(error){console.error('色板等待诊断',await page.evaluate(()=>({draft:window.getDraft()?.structureCorrections,candidate:window.getCandidate()?.structured?.corrections,text:document.querySelector('[data-vr-colors]')?.textContent})));throw error;}return candidate();};
 const run=async()=>{await page.locator('[data-vr-step="3"] > summary').click();await page.locator('[data-vr-run]').click();return waitResult();};
 const colors=()=>page.locator('[data-vr-color]');
 const summary=async()=>({colors:await colors().count(),objects:(await candidate()).structured.parts.reduce((n,p)=>n+p.paints.length,0)+((await candidate()).structured.paper==='none'?0:1),parts:(await candidate()).structured.parts.length,nodes:(await candidate()).structured.metrics.anchors,svgNodes:((await candidate()).svg.match(/<path\b/g)??[]).length});
 await run();const initial=await candidate(),before=await summary();console.log('测试图初始',before);
 assert.ok(before.colors>=3);
 assert.match(await page.evaluate(()=>window.swatch({hex:'#111111',gradient:{stops:[{color:'#111111'},{color:'#eeeeee'}]}})),/linear-gradient/);
 assert.equal(await page.evaluate(()=>window.swatch({hex:'#111111'})),'#111111');
 await colors().nth(0).click();await colors().nth(1).click({modifiers:['Control']});assert.equal(await page.locator('[data-vr-color][aria-selected="true"]').count(),2);await page.waitForFunction(()=>document.querySelectorAll('[data-vr-color-highlight="true"]').length>0); 
 await colors().nth(2).click({modifiers:['Shift']});assert.equal(await page.locator('[data-vr-color][aria-selected="true"]').count(),2);
 const chosenTarget=await colors().nth(2).getAttribute('data-vr-color');
 const targetPicker=page.locator('[data-vr-colors] .vr-tool-row').last().locator('button').first();await targetPicker.click();await page.locator('.pop-layer').getByText(chosenTarget,{exact:true}).click();
 await page.getByRole('button',{name:'合并所选',exact:true}).click();await waitResult();assert.equal((await candidate()).structured.corrections[0].into,chosenTarget);assert.ok(await colors().count()<before.colors);assert.equal((await candidate()).structured.corrections[0].kind,'paletteMerge');
 await page.locator('[data-vr-part] .vr-part-name').first().click();await page.locator('[data-vr-corrections]').evaluate(el=>el.open=true);await page.getByRole('button',{name:'删除校对1',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[data-vr-colors] fieldset').disabled);assert.equal(await page.getByRole('slider',{name:'部件点数',exact:true}).isDisabled(),true);await page.getByRole('button',{name:'按校对重新生成',exact:true}).click();await waitResult();assert.equal(await colors().count(),before.colors);assert.equal((await candidate()).svg,initial.svg);console.log('多选合并、删除完整恢复通过');
 const range=page.getByRole('slider',{name:'相近色色差'});await range.fill('0');const zero=await page.locator('[data-vr-color-preview]').textContent();await range.fill('40');const preview=await page.locator('[data-vr-color-preview]').textContent();assert.notEqual(preview,zero);await page.getByRole('button',{name:'合并',exact:true}).click();await waitResult();assert.ok(await colors().count()<before.colors);
 await page.locator('[data-vr-corrections]').evaluate(el=>el.open=true);await page.getByRole('button',{name:'删除校对1',exact:true}).click();await page.getByRole('button',{name:'按校对重新生成',exact:true}).click();await waitResult();
 await page.locator('[data-vr-corrections]').evaluate(el=>el.open=true);await page.getByRole('button',{name:'框选合并',exact:true}).click();
 const box=await page.locator('[data-vr-correction-stage]').boundingBox();await page.mouse.move(box.x+10/180*box.width,box.y+10/140*box.height);await page.mouse.down();await page.mouse.move(box.x+165/180*box.width,box.y+120/140*box.height,{steps:8});await page.mouse.up();
 await page.waitForFunction(()=>/3 色 · 3 块/.test(document.querySelector('[data-vr-region-preview]')?.textContent??''));
 const scope=page.locator('[data-vr-correction-choice] label').filter({hasText:'选框范围'}).locator('button').first();await scope.click();await page.locator('.pop-layer').getByText('相交',{exact:true}).click();await page.waitForFunction(()=>/4 色 · 4 块/.test(document.querySelector('[data-vr-region-preview]')?.textContent??''));await scope.click();await page.locator('.pop-layer').getByText('完全在框内',{exact:true}).click();await page.waitForFunction(()=>/3 色 · 3 块/.test(document.querySelector('[data-vr-region-preview]')?.textContent??''));
 await page.getByRole('button',{name:'确认合并',exact:true}).click();await waitResult();assert.equal((await candidate()).structured.corrections[0].kind,'regionMerge');assert.equal(await colors().count(),2);console.log('框选包含/相交、确认自动重建通过');
 const saved=await candidate();await page.evaluate(()=>window.reopen());await page.locator('[data-vr-colors]').waitFor();assert.equal((await candidate()).svg,saved.svg);
 await page.locator('[data-vr-corrections]').evaluate(el=>el.open=true);await page.getByRole('button',{name:'删除校对1',exact:true}).click();await page.getByRole('button',{name:'按校对重新生成',exact:true}).click();await waitResult();assert.equal((await candidate()).svg,initial.svg);
 // 原始实测截图只裁左侧海报，不缩放；完整 Worker 产物用于统计。
 const fixture='data:image/png;base64,'+(await fs.readFile(path.resolve(process.env.MOMO_QA_IMAGE??'work/build-cache/parts-fixtures/autumn-poster-screenshot.png'))).toString('base64');
 await page.evaluate(async src=>{const image=new Image();image.src=src;await image.decode();const c=document.createElement('canvas');c.width=407;c.height=709;c.getContext('2d').drawImage(image,0,0,407,709,0,0,407,709);window.mount(c.toDataURL());},fixture);
 await page.locator('[data-vr-run]').waitFor({state:'attached'});console.log('开始实测海报完整重建');await run();const realBefore=await summary();await fs.writeFile(path.join(out,'real-before.json'),JSON.stringify(await candidate()));console.log('海报合并前',realBefore);
 await page.getByRole('slider',{name:'相近色色差'}).fill('40');const realPreview=await page.locator('[data-vr-color-preview]').textContent();
 const merge=page.getByRole('button',{name:'合并',exact:true});if(await merge.isEnabled()){await merge.click();await waitResult();}else{await colors().nth(0).click();await colors().nth(1).click({modifiers:['Control']});await page.getByRole('button',{name:'合并所选',exact:true}).click();await waitResult();}
 const realAfter=await summary();console.log('海报合并后',realAfter);assert.ok(realAfter.colors<realBefore.colors);
 await fs.writeFile(path.join(out,'real-after.json'),JSON.stringify(await candidate()));
 for(const theme of ['light','dark','black']){await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await page.locator('[data-vr-colors]').evaluate(el=>el.scrollIntoView({block:'start'}));await page.screenshot({path:path.join(out,theme+'.png')});}
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 await fs.writeFile(path.join(out,'runtime-result.json'),JSON.stringify({before,zero,preview,real:{crop:[0,0,407,709],before:realBefore,preview:realPreview,after:realAfter},tests:['色板单击/Ctrl/Shift','舞台所选颜色描边','相近色滑块预览与合并','框选包含与相交','确认后完整 Worker 重建','删除校对恢复原 SVG 字节','JSON 回开','三主题','无外部请求'],errors,requests},null,2));
 console.log('PASS：颜色合并完整隔离运行时');
}finally{await browser?.close();await server.close();}
