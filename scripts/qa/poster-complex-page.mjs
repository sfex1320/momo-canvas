import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {join} from 'node:path';
const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
 const page=await browser.newPage({viewport:{width:1600,height:1100}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://[::1]:1430/docs/qa/poster-rebuild/complex-five-20260927/index.html', { timeout: 120000 });
 await page.locator('canvas[data-ready="41"]').waitFor();assert.equal(await page.locator('nav button').count(),5);
 for(let n=41;n<=45;n++){
  await page.locator(`nav button[data-id="${n}"]`).click();await page.locator(`canvas[data-ready="${n}"]`).waitFor();
  const original=await page.locator('canvas').evaluate(c=>c.toDataURL());
  await page.locator('#move').fill('-12');await page.locator('#move').dispatchEvent('input');await page.waitForFunction(()=>document.getElementById('offset').textContent==='-12%');
  assert.notEqual(await page.locator('canvas').evaluate(c=>c.toDataURL()),original,'产品联动应改变合成像素');assert.ok(await page.locator('#target option').count()>=2,'复杂海报必须可选不同移动对象');
  await page.locator('#bg').selectOption('#ffe0ed');await page.locator(`canvas[data-ready="${n}"]`).waitFor();
  const links=await page.locator('.downloads a').evaluateAll(a=>a.map(v=>v.href));for(const url of links){const response=await page.request.head(url);assert.equal(response.status(),200,url);}
 }
 await page.locator('nav button[data-id="42"]').click();await page.locator('canvas[data-ready="42"]').waitFor();await page.locator('#bg').selectOption('#ffe0ed');
 await page.screenshot({path:'.codex/poster-complex-five-20260927/gallery-check.png',fullPage:true});
 await page.setViewportSize({width:390,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
 console.log('通过：5稿切换、产品联动像素变化、换底、下载链接、宽窄屏，无页面异常');
}finally{await browser.close();}
