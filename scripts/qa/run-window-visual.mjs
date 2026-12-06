/** 真实隔离批次的同一通知在三主题九布局重放，分别保留通知与窗口截图。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]='G:/Project/momo智能画布/work/build-cache/tmp';
const {chromium}=createRequire(import.meta.url)('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'),out='docs/qa/run-window-20261103';
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1280,height:900}}),layouts=[];let image='',held=true,pending=[];
const release=()=>{held=false;pending.splice(0).forEach(f=>f());};
await page.route('http://127.0.0.1:1494/**',async r=>{if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});if(held)await new Promise(resolve=>pending.push(resolve));try{await r.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{data:[{b64_json:image}]}});}catch{}});
page.on('dialog',d=>void d.accept());
try{
 await page.goto(`http://[::1]:${process.env.MOMO_QA_PORT??1430}/scripts/qa/run-window.html`, { timeout: 120000 });await page.waitForFunction(()=>window.backgroundQA?.openPoster);image=await page.evaluate(()=>window.backgroundQA.source.split(',')[1]);
 await page.evaluate(()=>{const q=window.backgroundQA,s=q.useBoard.getState();q.useBoard.setState({nodes:s.nodes.map(n=>({...n,data:{...n.data,ignored:!['flow','light','planar'].includes(n.id)}}))});void q.runAllFlows();});await page.waitForFunction(()=>Object.values(window.backgroundQA.runControl.useRunTasks.getState().tasks).some(t=>t.batchNodes));release();await page.waitForFunction(()=>!Object.keys(window.backgroundQA.runControl.useRunTasks.getState().tasks).length);await page.locator('.toast-action').waitFor();
 await page.evaluate(()=>window.actualBatchToast=window.backgroundQA.useUi.getState().toasts.find(t=>t.action));held=true;await page.evaluate(()=>{void window.backgroundQA.runCurrentNode('flow');});await page.waitForFunction(()=>!!window.backgroundQA.runControl.taskSignal('flow'));
 const settle=()=>page.evaluate(async()=>{await new Promise(r=>requestAnimationFrame(r));await Promise.all([...document.querySelectorAll('.running-list,.toast')].flatMap(el=>el.getAnimations({subtree:true})).map(a=>a.finished));});
 for(const theme of ['light','dark','black'])for(const width of [1024,1280,1440]){
  await page.setViewportSize({width,height:900});await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;window.backgroundQA.useUi.setState({toasts:[window.actualBatchToast]});},theme);await settle();await page.locator('.toast-action').waitFor();await page.screenshot({path:`${out}/completion-toast-${theme}-${width}.png`});
  await page.getByRole('button',{name:/^运行中节点 \d+$/}).click();await page.locator('.running-recent').waitFor();await settle();const bounds=await page.locator('.running-list').boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=width+1&&bounds.y>=0&&bounds.y+bounds.height<=901);assert.equal(await page.locator('.running-recent .running-target').count(),2);layouts.push({theme,width,bounds,recent:2,toast:await page.locator('.toast:has(.toast-action)').innerText()});await page.screenshot({path:`${out}/running-recent-${theme}-${width}.png`});await page.keyboard.press('Escape');
 }
 await fs.writeFile(out+'/visual-results.json',JSON.stringify({scope:'真实runAllFlows隔离HTTP批次+真实在途生图；九布局复用该通知的原始对象',layouts},null,2));console.log('PASS 三主题×三宽度：9张最近完成窗口+9张可见查看操作的完成提示');
}finally{await page.evaluate(()=>window.backgroundQA?.runControl.abortAll()).catch(()=>{});release();await browser.close();}
