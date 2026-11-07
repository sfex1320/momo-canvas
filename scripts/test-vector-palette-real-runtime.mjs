/** P13-W5：真实大稿展开颜色、框选统计与回开；仅后台隔离浏览器。 */
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {realHarness,evidence} from './test-parts-perf-real-runtime.mjs';

let h;const result={steps:[],thresholdMs:200};
try{
 h=await realHarness('palette-real');const {page}=h;
 await page.evaluate(()=>{
  const q=window.realQA;q.reset();q.paletteWorkers=0;const Native=window.Worker;
  window.Worker=class extends Native{constructor(url,options){super(url,options);if(String(url).includes('paletteWorker'))q.paletteWorkers++;}};
  q.render('vector');
 });
 await page.locator('[data-vr-colors]').waitFor({state:'attached'});
 assert.equal(await page.evaluate(()=>window.realQA.counts.auditSvg??0),0,'结构化舞台不应审计未使用的 SVG 图片副本');
 const measure=async(name,action,wait)=>{
  await page.evaluate(()=>{window.realQA.reset();window.realQA.paletteWorkers=0;window.realQA.paletteStart=performance.now();});
  await action();await wait();await page.waitForTimeout(100);
  const row=await page.evaluate(name=>{const q=window.realQA,tasks=q.longtasks.filter(t=>t.start>=q.paletteStart);return {name,durationMs:performance.now()-q.paletteStart,maxBlocking:Math.max(0,...tasks.map(t=>t.duration)),longtasks:tasks,counts:q.counts,paletteWorkers:q.paletteWorkers,colors:document.querySelectorAll('[data-vr-color]').length,region:document.querySelector('[data-vr-region-preview]')?.textContent};},name);
  result.steps.push(row);console.log(JSON.stringify(row));assert.ok(row.maxBlocking<=200,name+' 主线程超过200ms');assert.equal(row.counts.prepareColorPalette??0,0);assert.equal(row.counts.removeNoise??0,0);return row;
 };
 const ready=()=>page.waitForFunction(()=>document.querySelectorAll('[data-vr-color]').length>0&&!document.querySelector('[data-vr-colors] fieldset').disabled,undefined,{timeout:180000});
 const first=await measure('expand-real-palette',()=>page.locator('[data-vr-colors]').evaluate(el=>el.open=true),ready);
 assert.equal(first.paletteWorkers,1);
 await page.locator('[data-vr-corrections]').evaluate(el=>el.open=true);
 await page.getByRole('button',{name:'框选合并',exact:true}).click();
 const box=await page.locator('[data-vr-correction-stage]').boundingBox();assert.ok(box);
 await measure('real-region-counts',async()=>{await page.mouse.move(box.x+box.width*.1,box.y+box.height*.1);await page.mouse.down();await page.mouse.move(box.x+box.width*.9,box.y+box.height*.9,{steps:6});await page.mouse.up();},()=>page.waitForFunction(()=>document.querySelector('[data-vr-region-preview]')&&!Array.from(document.querySelectorAll('[data-vr-correction-choice] [role="status"]')).some(el=>el.textContent.includes('正在分析颜色'))));
 await page.evaluate(()=>window.realQA.render('closed'));await page.evaluate(()=>window.realQA.render('vector'));await page.locator('[data-vr-colors]').waitFor({state:'attached'});
 const reopened=await measure('reopen-cached-real-palette',()=>page.locator('[data-vr-colors]').evaluate(el=>el.open=true),ready);assert.equal(reopened.paletteWorkers,0,'相同参数和校对回开必须命中缓存');
 assert.deepEqual(h.errors,[]);assert.deepEqual(h.blocked,[]);result.errors=h.errors;result.blocked=h.blocked;
 console.log('PASS：真实大稿颜色分析与框选无主线程长阻塞，回开零 Worker');
}catch(error){result.failure=error.stack;throw error;}finally{await h?.close();await writeFile(join(evidence,'palette-real.json'),JSON.stringify(result,null,2));}
