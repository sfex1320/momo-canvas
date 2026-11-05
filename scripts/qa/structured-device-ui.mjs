/** V3 设备控件、草稿持久化、回退提示与三主题三宽度；真实组件/Worker。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=path.resolve('work/build-cache/tmp');
const {chromium}=createRequire(import.meta.url)('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const out=process.env.STRUCTURED_DEVICE_EVIDENCE??'docs/qa/structured-speed-20261103';await fs.mkdir(out,{recursive:true});const browser=await chromium.launch({headless:true,env:process.env,args:['--disk-cache-dir='+path.resolve('work/build-cache/structured-simplify/ui-chrome-cache')]}),page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[],layouts=[];
page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(120000);
try{
 await page.goto('http://[::1]:1430/scripts/qa/structured-adjust.html');await page.waitForFunction(()=>window.structuredAdjustReady);
 await page.locator('[data-vr-step="2"] > summary').evaluate(e=>e.parentElement.open=true);
 const device=page.locator('[data-vr-compute-device]');await device.scrollIntoViewIfNeeded();
 for(const [label,value] of [['CPU','cpu'],['GPU','gpu'],['自动','auto']]){
  await device.locator('.pop-trigger').click();await page.locator('.pop-item').filter({has:page.locator('.pi-label',{hasText:new RegExp('^'+label+'$')})}).click();
  await page.waitForFunction(value=>window.structuredAdjustQA.get().config.computeDevice===value,value);
  await page.evaluate(()=>window.structuredAdjustQA.mount());await page.locator('[data-vr-step="2"] > summary').evaluate(e=>e.parentElement.open=true);
  assert.match(await device.innerText(),new RegExp(label));
 }
 await page.locator('[data-vr-step="3"] > summary').evaluate(e=>e.parentElement.open=true);await page.locator('[data-vr-part] .vr-part-name').first().click();
 const adjustment=page.locator('[data-vr-adjustment]');assert.match(await adjustment.locator('.vr-adjustment-scale').innerText(),/简化 \d+%/);
 for(const theme of ['light','dark','black'])for(const width of [1024,1280,1440]){
  await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await page.setViewportSize({width,height:900});await device.scrollIntoViewIfNeeded();
  const layout=await device.evaluate(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,scroll:el.scrollWidth,client:el.clientWidth,text:el.innerText};});
  assert.ok(layout.left>=0&&layout.right<=width&&layout.scroll<=layout.client+1,JSON.stringify(layout));layouts.push({theme,width,...layout});
  await page.screenshot({path:`${out}/device-${theme}-${width}.png`});
  await adjustment.scrollIntoViewIfNeeded();const bounds=await adjustment.evaluate(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,scroll:el.scrollWidth,client:el.clientWidth};});assert.ok(bounds.left>=0&&bounds.right<=width&&bounds.scroll<=bounds.client+1,JSON.stringify(bounds));
  await page.screenshot({path:`${out}/adjustment-${theme}-${width}.png`});
 }
 assert.match(await page.locator('[data-vr-anchor-comparison]').innerText(),/实际 \d+/);
 assert.match(await page.locator('[data-vr-compute-report]').innerText(),/栅格检查：CPU.*几何拟合：CPU/s);
 assert.deepEqual(errors,[]);await fs.writeFile(out+'/device-ui.json',JSON.stringify({scope:'浏览器真实组件/Worker；非原生GUI',layouts,errors},null,2));console.log('PASS：3设备草稿持久化/重挂载、实际CPU回退、实际锚点、3主题×3宽度无溢出');
}catch(error){await page.screenshot({path:out+'/device-failure.png'});await fs.writeFile(out+'/device-failure.txt',String(error)+'\n'+await page.locator('body').innerText());throw error;}finally{await browser.close();}
