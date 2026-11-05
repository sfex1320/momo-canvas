/** 浏览器真实 Worker/组件验收，不调用原生 GUI 或收费模型。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]='G:/Project/momo智能画布/work/build-cache/tmp';
const out=(process.env.STRUCTURED_ADJUST_EVIDENCE??'docs/qa/vector-slim-20261103/structured-adjust')+(process.env.STRUCTURED_ADJUST_RUN?`/runs/${process.env.STRUCTURED_ADJUST_RUN}`:'');await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[],checks=[],layouts=[];
page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(120000);
const range=async value=>page.getByRole('slider',{name:'部件点数',exact:true}).evaluate((el,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,String(v));el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));},value);
const select=async()=>{await page.locator('[data-vr-step="3"] > summary').evaluate(e=>{e.parentElement.open=true;});await page.locator('[data-vr-part] .vr-part-name').first().click();};
const snapshot=()=>page.evaluate(()=>({draft:JSON.stringify(window.structuredAdjustQA.get()),undo:document.querySelector('[aria-label="撤销部件调整"]').disabled,redo:document.querySelector('[aria-label="重做部件调整"]').disabled,boardUndo:window.structuredAdjustQA.board.getState().canUndo,boardRedo:window.structuredAdjustQA.board.getState().canRedo}));
const bounds=async width=>{await page.setViewportSize({width,height:900});const r=await page.locator('.vr-footer').evaluate(el=>{const box=el.getBoundingClientRect(),buttons=[...el.querySelectorAll('button')].filter(e=>e.getClientRects().length).map(e=>{const r=e.getBoundingClientRect();return{text:e.textContent,x:r.x,y:r.y,right:r.right,bottom:r.bottom};});return{width:innerWidth,scroll:el.scrollWidth,client:el.clientWidth,left:box.left,right:box.right,bottom:box.bottom,buttons};});assert.ok(r.scroll<=r.client+1,JSON.stringify(r));assert.ok(r.buttons.every(b=>b.x>=r.left&&b.right<=r.right+1&&b.bottom<=901),JSON.stringify(r));layouts.push(r);return r;};
try{
 await page.goto('http://[::1]:1430/scripts/qa/structured-adjust.html');await page.evaluate(()=>document.documentElement.dataset.theme='light');await page.waitForFunction(()=>window.structuredAdjustReady);
 await select();assert.equal(await page.getByText('鞋带根数',{exact:false}).count(),0);assert.equal(await page.getByText(/未识别出逐根鞋带/).count(),0);assert.match(await page.locator('[data-vr-part-source]').innerText(),/几何分块（CPU）/);checks.push('真实透明小黄鸭不显示鞋带指标，标注几何分块（CPU）');
 const before=await page.evaluate(()=>window.structuredAdjustQA.get().candidates[0].svg);
 const original=await snapshot();
 // 需求变更：完成后自动应用；取消同 tick 仍不得写入。
 for(const [index,order] of ['同一 tick','结果先一个微任务','取消先一个微任务'].entries()){
   await page.evaluate(()=>window.structuredAdjustQA.gate.hold());await range(34+index);
   await page.locator('[data-vr-adjustment-status]').waitFor();await page.waitForFunction(()=>window.structuredAdjustQA.gate.waiting()===1);
   for(const control of await page.locator('[data-vr-adjustment] input').all())assert.equal(await control.isDisabled(),false,'计算中允许更新最新参数');
   for(const name of ['导出','替换原图','输出为新节点','撤销','放弃草稿']){const b=page.locator('.vr-footer').getByRole('button',{name,exact:true});assert.ok(await b.isDisabled());assert.match(await b.getAttribute('title'),/部件调节计算中/);}
   await page.evaluate(async order=>{
     const cancel=document.querySelector('[data-vr-adjustment-status] button'),gate=window.structuredAdjustQA.gate;
     if(order==='取消先一个微任务'){cancel.click();await Promise.resolve();gate.release();}
     else {gate.release();if(order==='结果先一个微任务')await Promise.resolve();cancel.click();}
   },order);
   await page.waitForFunction(()=>!document.querySelector('[data-vr-adjustment-status]'));
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   assert.deepEqual(await snapshot(),original,order+'：候选、草稿、部件/画布撤销历史不变');
   assert.equal(await page.locator('[data-vr-pending-preview]').count(),0);
   checks.push(order+'取消与真实 Worker 结果竞态：旧稿和撤销历史不变');
 }
 await page.evaluate(()=>window.structuredAdjustQA.gate.hold());await range(29);
 await page.locator('[data-vr-adjustment-status]').waitFor();await page.waitForFunction(()=>window.structuredAdjustQA.gate.waiting()===1);
 for(const width of [1024,1280,1440]){await bounds(width);await page.screenshot({path:`${out}/calculating-${width}.png`});}
 await range(27); // 旧计算未交付时再改值，必须只提交27这一轮。
 await page.evaluate(()=>window.structuredAdjustQA.gate.release());
 await page.waitForFunction(()=>!document.querySelector('.vr-export-menu > button').disabled);
 await page.waitForFunction(()=>Math.abs(window.structuredAdjustQA.get().candidates[0].structured.adjustments?.[document.querySelector('[data-vr-adjustment]')?.dataset.vrAdjustment]?.tolerance-2.271)<.001);
 const applied=await page.evaluate(()=>window.structuredAdjustQA.get().candidates[0].svg);assert.notEqual(applied,before);
 for(const name of ['导出','替换原图','输出为新节点'])assert.equal(await page.locator('.vr-footer').getByRole('button',{name,exact:true}).isDisabled(),false);
 assert.equal(await page.locator('[data-vr-pending-preview]').count(),0);checks.push('计算中再次改值只应用最新值；自动保存完成立即可导出/替换/输出，无未应用预览');
 // 两种撤销入口与重做：一步回到调节前，再恢复结果。
 await page.locator('.vr-footer').getByRole('button',{name:'撤销',exact:true}).click();
 await page.waitForFunction(svg=>window.structuredAdjustQA.get().candidates[0].svg===svg,before);
 await page.getByRole('button',{name:'重做部件调整',exact:true}).click();await page.waitForFunction(svg=>window.structuredAdjustQA.get().candidates[0].svg===svg,applied);
 await page.getByRole('button',{name:'显示锚点',exact:true}).focus();await page.keyboard.press('Control+z');
 await page.waitForFunction(svg=>window.structuredAdjustQA.get().candidates[0].svg===svg,before);
 await page.getByRole('button',{name:'重做部件调整',exact:true}).click();await page.waitForFunction(svg=>window.structuredAdjustQA.get().candidates[0].svg===svg,applied);
 checks.push('底栏撤销与 Ctrl+Z 均一步还原调节前，部件重做恢复自动应用结果');
 for(const name of ['应用此部件','应用同类部件','应用全部部件']){
   await page.getByRole('button',{name,exact:true}).click();await page.locator('[data-vr-adjustment-status]').waitFor();
   await page.waitForFunction(()=>!document.querySelector('.vr-export-menu > button').disabled);
   assert.equal(await page.locator('[data-vr-pending-preview]').count(),0);assert.equal(await page.locator('.vr-footer').getByRole('button',{name:'输出为新节点',exact:true}).isDisabled(),false);
 }
 checks.push('此部件/同类/全部直接应用，计算完成不阻塞导出');
 // 三主题、三宽度：每张卡标签/图标同一行，数字在下一行；同一网格行的值基线一致。
 for(const theme of ['light','dark','black'])for(const width of [1024,1280,1440]){
   await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);await bounds(width);await page.locator('[data-vr-structured-metrics]').scrollIntoViewIfNeeded();
   const metrics=await page.locator('[data-vr-structured-metrics] > span').evaluateAll(cards=>cards.map(card=>{const box=card.getBoundingClientRect(),label=card.querySelector('.vr-metric-label').getBoundingClientRect(),value=card.querySelector('b').getBoundingClientRect(),tip=card.querySelector('.info-tip');return{x:box.x,y:box.y,width:box.width,height:box.height,labelY:label.y,valueY:value.y,tip:tip?.getBoundingClientRect().y};}));
   assert.equal(metrics.length,5);assert.ok(Math.max(...metrics.map(m=>m.width))-Math.min(...metrics.map(m=>m.width))<1);
   for(const m of metrics){assert.ok(m.valueY>m.labelY);for(const n of metrics.filter(n=>Math.abs(n.y-m.y)<1))assert.ok(Math.abs(n.valueY-m.valueY)<1);}
   layouts.push({theme,width,metrics});await page.screenshot({path:`${out}/quality-${theme}-${width}.png`});
 }
 await page.evaluate(()=>document.documentElement.dataset.theme='light');
 for(const width of [1024,1280,1440]){await bounds(width);await page.locator('.vr-footer').getByRole('button',{name:'导出',exact:true}).click();await page.getByRole('menu',{name:'导出候选'}).waitFor();await page.getByRole('menu',{name:'导出候选'}).evaluate(async el=>{await Promise.all(el.parentElement.getAnimations({subtree:true}).map(a=>a.finished));if(getComputedStyle(el.parentElement).backgroundColor==='rgba(0, 0, 0, 0)')throw Error('导出浮层主题令牌未生效');});await page.screenshot({path:`${out}/export-${width}.png`});await page.keyboard.press('Escape');}
 await page.locator('.vr-footer').getByRole('button',{name:'导出',exact:true}).click();let download=page.waitForEvent('download');await page.getByRole('menuitem',{name:'SVG',exact:true}).click();await (await download).saveAs(out+'/applied.svg');assert.equal(await fs.readFile(out+'/applied.svg','utf8'),await page.evaluate(()=>window.structuredAdjustQA.get().candidates[0].svg));
 await page.locator('.vr-footer').getByRole('button',{name:'导出',exact:true}).click();download=page.waitForEvent('download');await page.getByRole('menuitem',{name:'PNG',exact:true}).click();await (await download).saveAs(out+'/applied.png');
 await page.locator('.vr-footer').getByRole('button',{name:'导出',exact:true}).click();download=page.waitForEvent('download');await page.getByRole('menuitem',{name:'绘制说明 Markdown',exact:true}).click();await (await download).saveAs(out+'/applied.md');checks.push('真实浏览器导出 SVG 与保存候选逐字节一致；PNG/Markdown 下载成功；三种宽度底栏无溢出');
 const bench=await page.evaluate(()=>window.structuredAdjustQA.benchmark('/work/build-cache/vector-samples/duck-192.png'));assert.ok(bench.canceled);assert.ok(bench.stopMs<1000);assert.equal(bench.recoverCalls,0);assert.ok(!bench.stages.some(p=>p.stage==='主色'||p.stage==='部件'));await fs.writeFile(out+'/cancel-benchmark.json',JSON.stringify(bench,null,2));checks.push(`真实小黄鸭 192px 取消 ${bench.stopMs.toFixed(1)}ms；恢复 ${bench.restoredMs.toFixed(1)}ms，原图恢复调用 0 次`);
 await page.evaluate(()=>window.structuredAdjustQA.smart());await page.locator('.vr-smart-result').waitFor();assert.equal(await page.locator('.vr-smart-result').getByRole('button',{name:/^(SVG|PNG|PDF|AI|CDR|EPS)$/}).count(),0);assert.equal(await page.getByRole('button',{name:'收入资产库',exact:true}).count(),1);
 await page.locator('.vr-footer').getByRole('button',{name:'导出',exact:true}).click();for(const name of ['SVG','PNG','PDF','AI','CDR','EPS'])assert.equal(await page.getByRole('menuitem',{name,exact:true}).count(),1);assert.ok(await page.getByRole('menuitem',{name:'AI',exact:true}).isDisabled());await page.getByRole('menu',{name:'导出候选'}).evaluate(async el=>{await Promise.all(el.parentElement.getAnimations({subtree:true}).map(a=>a.finished));});await page.screenshot({path:out+'/smart-export.png'});checks.push('智能矢量额外格式统一在菜单中；原生能力门槛保留；收入资产库只保留一个入口');
 assert.deepEqual(errors,[]);await fs.writeFile(out+'/browser-results.json',JSON.stringify({scope:'真实浏览器组件/Worker/画布事务，非原生 GUI',checks,layouts,errors},null,2));console.log('PASS '+checks.join('\nPASS '));
}catch(e){await page.screenshot({path:out+'/failure.png'});await fs.writeFile(out+'/failure.txt',String(e)+'\n'+await page.locator('body').innerText());throw e;}finally{await browser.close();}
