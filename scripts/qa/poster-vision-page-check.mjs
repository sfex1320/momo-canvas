// 真实报告页面：图片加载、透明底切换、光效开关和产品位移。
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
 const page=await browser.newPage({viewport:{width:1500,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const response=await page.goto('http://[::1]:1430/docs/qa/poster-rebuild/vision-five-20260926/index.html', { timeout: 120000 });
 await page.locator('img').evaluateAll(images=>images.forEach(i=>{i.loading='eager';}));
 await page.waitForFunction(()=>[...document.images].every(i=>i.complete&&i.naturalWidth>0));
 const sections=await page.locator('section').count();if(sections!==5)throw Error('样本数不符');
 await page.getByRole('button',{name:'蓝色',exact:true}).click();
 const bg=await page.evaluate(()=>getComputedStyle(document.body).getPropertyValue('--alpha-bg'));if(!bg.includes('93c5e5'))throw Error('透明底切换未应用');
 const first=page.locator('section').first();await first.locator('summary').filter({hasText:'交互检查'}).click();
 await first.locator('input[type=checkbox]').uncheck();if(await first.locator('.fx:not([hidden])').count())throw Error('光效关闭失败');
 await first.locator('input[type=checkbox]').check();
 await first.locator('input[type=range]').evaluate(el=>{el.value='-10';el.dispatchEvent(new Event('input',{bubbles:true}));});
 if(!(await first.locator('.product').getAttribute('style')).includes('-10%'))throw Error('联动位移未应用');
 await page.getByRole('button',{name:'棋盘',exact:true}).click();await page.screenshot({path:'docs/qa/poster-rebuild/vision-five-20260926/page-preview.png'});
 if(errors.length)throw Error(errors.join('\n'));console.log(JSON.stringify({http:response.status(),sections,images:await page.locator('img').count(),errors,backgroundToggle:true,effectToggle:true,productMovement:true}));
}finally{await browser.close();}
