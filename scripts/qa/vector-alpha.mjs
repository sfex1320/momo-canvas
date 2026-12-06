import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const runtime=createRequire('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/placeholder.js');
const {chromium}=runtime('playwright'),dir=path.resolve('docs/qa/vector-slim-20261103/vector-alpha');
await fs.mkdir(dir,{recursive:true});
for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]=path.resolve('work/build-cache/tmp');
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});const rows=[],errors=[];
try{
 const page=await browser.newPage({viewport:{width:1550,height:1100},acceptDownloads:true});page.on('pageerror',e=>errors.push(String(e)));
 await page.goto('http://[::1]:1430/scripts/qa/vector-alpha.html', { timeout: 120000 });await page.waitForFunction(()=>!!window.__alpha,{timeout:60000});
 await page.waitForFunction(()=>window.__alpha.get().nodes[0].data.vectorRebuild);
 const result=await page.evaluate(async()=>{const q=window.__alpha;const r=await q.run('a');return{draft:r,sample:await q.sample(r.candidates.at(-1).preview)};});
 assert.deepEqual(result.sample.corner,[0,0,0,0]);assert.deepEqual(result.sample.white,[255,255,255,255]);assert.deepEqual(result.sample.hole,[0,0,0,0]);rows.push({test:'真实 Offscreen/Worker/runner/PNG alpha',...result.sample});
 await page.evaluate(()=>window.__alpha.mount('a'));await page.waitForFunction(()=>!Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='输出为新节点')?.disabled);
 const before=await page.evaluate(()=>JSON.stringify(window.__alpha.get().nodes[0].data));await fs.writeFile(path.join(dir,'node-before-output.json'),before);await fs.writeFile(path.join(dir,'node-initial-data.json'),JSON.stringify(await page.evaluate(()=>window.__alpha.baseline),null,2));
 for(const label of ['白底','黑底','棋盘底']){await page.getByRole('button',{name:label,exact:true}).click();assert.equal(await page.evaluate(()=>JSON.stringify(window.__alpha.get().nodes[0].data)),before);await page.screenshot({path:path.join(dir,'stage-'+({'白底':'white','黑底':'black','棋盘底':'checker'})[label]+'.png')});}
 rows.push({test:'舞台三种衬底不写节点或候选',passed:true});await page.screenshot({path:path.join(dir,'panel-transparent.png')});
 for(const ext of ['SVG','PNG']){await page.locator('.vr-footer').getByRole('button',{name:'导出',exact:true}).click();const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('menuitem',{name:ext,exact:true}).click()]);await download.saveAs(path.join(dir,'browser-export.'+ext.toLowerCase()));}
 assert.equal(await page.evaluate(()=>JSON.stringify(window.__alpha.get().nodes[0].data)),before);
 const exported=await page.evaluate(async()=>window.__alpha.sample('/docs/qa/vector-slim-20261103/vector-alpha/browser-export.png'));assert.equal(exported.corner[3],0);assert.equal(exported.white[0],255);rows.push({test:'浏览器 SVG/PNG 导出及原节点 data 完整不变',passed:true});
 await page.getByRole('button',{name:'输出为新节点',exact:true}).click();await page.waitForFunction(()=>window.__alpha.get().nodes.length===3);
 const after=await page.evaluate(()=>{const q=window.__alpha,s=q.get();return{same:JSON.stringify(s.nodes[0].data),nodes:s.nodes.length,edges:s.edges,output:s.nodes[2].data.vectorRebuild};});assert.equal(after.same,before);await fs.writeFile(path.join(dir,'node-after-output.json'),after.same);await fs.writeFile(path.join(dir,'output-draft.json'),JSON.stringify(after.output,null,2));assert.equal(after.edges[0].source,'a');assert.equal(after.output.nodeId,after.edges[0].target);assert.equal(after.output.candidates.at(-1).structured.paper,'none');rows.push({test:'真实 boardStore 原子新节点/连线、原 data 不动、SVG 随结果保留',passed:true});
 const filled=await page.evaluate(async()=>{const q=window.__alpha,r=await q.run('a','#ffffff');return q.sample(r.candidates.at(-1).preview);});assert.equal(filled.corner[3],255);assert.equal(filled.hole[3],255);rows.push({test:'显式填白改变输出背景',passed:true});
 const custom=await page.evaluate(async()=>{const q=window.__alpha,r=await q.run('a','#1944aa');return q.sample(r.candidates.at(-1).preview);});assert.deepEqual(custom.corner,[25,68,170,255]);assert.deepEqual(custom.white,[255,255,255,255]);rows.push({test:'指定背景色仍保留白图案',passed:true});
 const opaqueFilled=await page.evaluate(async()=>{const q=window.__alpha,r=await q.run('b','#1944aa');return q.sample(r.candidates.at(-1).preview);});assert.deepEqual(opaqueFilled.corner,[255,255,255,255]);rows.push({test:'背景填充只补透明区域，不抹去不透明白底',passed:true});
 const parallel=await page.evaluate(async()=>{const q=window.__alpha;const [a,b]=await Promise.all([q.run('a'),q.run('b')]);return{a:a.nodeId,b:b.nodeId,ap:await q.sample(a.candidates.at(-1).preview),bp:await q.sample(b.candidates.at(-1).preview)};});assert.equal(parallel.ap.corner[3],0);assert.equal(parallel.bp.corner[3],255);rows.push({test:'真实不同图片双 Worker 并发候选归属',passed:true});
 const unchanged=await page.evaluate(()=>window.__alpha.get().nodes.slice(0,2).map((n,i)=>{const {vectorRebuild,...rest}=n.data;return JSON.stringify(rest)===JSON.stringify(window.__alpha.baseline[i]);}));assert.deepEqual(unchanged,[true,true]);rows.push({test:'全程原始图片槽、版本、rev、名称和状态未修改（草稿元数据按既有结构更新）',passed:true});
 await page.screenshot({path:path.join(dir,'panel-result.png')});assert.deepEqual(errors,[]);console.log('PASS',rows.length,'真实浏览器透明和原图安全检查');
}finally{await browser.close();await fs.writeFile(path.join(dir,'browser-results.json'),JSON.stringify({rows,errors,scope:'真实 React/Worker/Offscreen/runner/boardStore，独立浏览器上下文；非 Tauri GUI'},null,2));}
