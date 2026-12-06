/** R2 修改前复现：真实平面面板与导航，外部图像接口隔离。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]='G:/Project/momo智能画布/work/build-cache/tmp';
const out='docs/qa/run-window-20261103/baseline';await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1280,height:900}});let pending=[],held=true,image='';
await page.route('http://127.0.0.1:1494/**',async r=>{if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});if(held)await new Promise(resolve=>pending.push(resolve));try{await r.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{data:[{b64_json:image}]}});}catch{}});
const report={scope:'浏览器真实组件+隔离HTTP，无付费生成',checks:[]};
try{
 await page.goto(`http://[::1]:${process.env.MOMO_QA_PORT??1430}/scripts/qa/background-run.html`, { timeout: 120000 });await page.waitForFunction(()=>window.backgroundQA);
 image=await page.evaluate(()=>window.backgroundQA.source.split(',')[1]);
 await page.evaluate(()=>window.backgroundQA.useUi.getState().setPlanarSheetNodeId('planar'));page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'生成平面总稿',exact:true}).click();await page.waitForFunction(()=>!!window.backgroundQA.runControl.taskSignal('planar-sheet:planar'));
 await page.getByRole('button',{name:'关闭平面总稿'}).click();await page.evaluate(()=>window.backgroundQA.useBoard.getState().switchBoard(window.backgroundQA.other));
 const nav=page.getByRole('button',{name:/^运行中节点 \d+$/});await nav.click();await page.screenshot({path:out+'/running.png'});await page.locator('.running-target').filter({hasText:'平面总稿'}).click();await page.getByRole('dialog',{name:'立体转平面矢量',exact:true}).waitFor();
 assert.match(await page.locator('.planar-progress').innerText(),/关闭后继续运行/);report.checks.push('运行条目出现、切回原画布并重开接回进度：通过');
 await page.getByRole('button',{name:'关闭平面总稿'}).click();held=false;pending.splice(0).forEach(f=>f());await page.waitForFunction(()=>!window.backgroundQA.runControl.taskSignal('planar-sheet:planar'));
 report.tasks=await page.evaluate(()=>window.backgroundQA.runControl.useRunTasks.getState());report.toasts=await page.evaluate(()=>window.backgroundQA.useUi.getState().toasts);
 report.checks.push('结束后运行按钮消失：'+(await nav.count()===0));report.checks.push('结束后无查看通知：'+!report.toasts.some(t=>t.action));
 await page.evaluate(()=>window.backgroundQA.useUi.getState().setPlanarSheetNodeId('planar'));await page.getByRole('dialog',{name:'立体转平面矢量',exact:true}).waitFor();report.resultVisible=await page.locator('.planar-previews figure').nth(1).locator('img').count();report.checks.push('原节点重开结果预览数：'+report.resultVisible);await page.screenshot({path:out+'/completed-reopen.png'});
 await fs.writeFile(out+'/results.json',JSON.stringify(report,null,2));console.log(report);
}finally{held=false;pending.splice(0).forEach(f=>f());await browser.close();}
