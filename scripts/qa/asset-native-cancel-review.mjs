import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
const require=createRequire(import.meta.url),{chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const out=path.resolve('work/agent-runs/20261031-interaction-clipboard/qa',process.argv[2]??'native-cancel');await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),checks=[],errors=[];page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));
await page.addInitScript(()=>{let id=1;window.__nativeCalls=[];window.__TAURI_INTERNALS__={transformCallback:()=>id++,unregisterCallback:()=>{},convertFileSrc:path=>path,invoke:async(cmd,args)=>{if(cmd==='plugin:drag|start_drag')window.__nativeCalls.push({cmd,item:args.item,image:args.image});return null}}});
try{
 await page.goto(`http://[::1]:${process.env.MOMO_QA_PORT??'14431'}/scripts/qa/asset-clipboard-review.html`, { timeout: 120000 });const card=page.locator('[data-sel-ids="review-a"]');await card.waitFor();
 await page.evaluate(()=>{const real=window.fetch;window.__baseFetch=real;window.__readStarted=false;window.fetch=async(input,init)=>{if(String(input).startsWith('data:')){window.__readStarted=true;await new Promise(resolve=>window.__releaseCover=resolve)}return real(input,init)}});
 await card.dispatchEvent('dragstart',{dataTransfer:await page.evaluateHandle(()=>new DataTransfer())});await page.waitForFunction(()=>window.__readStarted);await page.keyboard.press('Escape');await page.evaluate(()=>window.__releaseCover());await page.waitForTimeout(250);
 checks.push({name:'封面准备期间取消后不启动原生拖拽',passed:await page.evaluate(()=>window.__nativeCalls.length===0),actualCalls:await page.evaluate(()=>window.__nativeCalls.length)});
 checks.push({name:'取消后资产库按原Esc行为关闭',passed:await page.locator('.assetlib').count()===0});
 await page.evaluate(()=>window.__assetReview.open(true));await card.waitFor();const callsBeforeRelease=await page.evaluate(()=>window.__nativeCalls.length);
 await page.evaluate(()=>window.__readStarted=false);await page.locator('[data-sel-ids="review-b"]').dispatchEvent('dragstart',{dataTransfer:await page.evaluateHandle(()=>new DataTransfer())});await page.waitForFunction(()=>window.__readStarted);await page.evaluate(()=>window.dispatchEvent(new PointerEvent('pointerup',{pointerId:1,button:0})));await page.evaluate(()=>window.__releaseCover());await page.waitForTimeout(200);checks.push({name:'封面准备期间松手后不启动原生拖拽',passed:await page.evaluate(before=>window.__nativeCalls.length===before,callsBeforeRelease)});
 await page.evaluate(()=>window.fetch=window.__baseFetch);
 const retry=await page.evaluate(async()=>{const {warmAssetDragPreview}=await import('/src/modules/assets/assetDragPreview.ts'),card=document.querySelector('[data-sel-ids="review-b"]'),item={id:'retry-boundary',kind:'image',path:card.querySelector('img').src,name:'封面恢复测试',mime:'image/png'};let reads=0;window.fetch=async(input,init)=>{reads++;if(reads===1)throw Error('一次性读取失败');return window.__baseFetch(input,init)};let firstFailed=false,secondSucceeded=false,firstError='',secondError='';try{await warmAssetDragPreview(item,card,1)}catch(e){firstFailed=true;firstError=String(e)}try{await warmAssetDragPreview(item,card,1);secondSucceeded=true}catch(e){secondError=String(e)}window.fetch=window.__baseFetch;return{reads,firstFailed,secondSucceeded,firstError,secondError}});
 checks.push({name:'封面读取失败后可重试恢复',passed:retry.firstFailed&&retry.secondSucceeded&&retry.reads===2,...retry});checks.push({name:'无未处理异常',passed:errors.length===0});
}catch(e){checks.push({name:'原生协议隔离验收',passed:false,error:String(e)});}finally{await writeFile(path.join(out,'result.json'),JSON.stringify({checks,errors},null,2));await browser.close();}
console.log(JSON.stringify(checks,null,2));assert.ok(checks.length>=3&&checks.every(c=>c.passed),'原生拖拽取消边界未通过');
