import {createRequire} from 'node:module';
import {join} from 'node:path';
const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://[::1]:1430/scripts/qa/poster-rebuild.html', { timeout: 120000 });await page.getByRole('button',{name:'元素验收示例',exact:true}).click();
 await page.getByRole('button',{name:'背景',exact:true}).first().click();
 const controls=page.locator('.poster-repair-config');await controls.locator('.pop-trigger').first().click();await page.getByText('所选绘画模型 · 生成候选',{exact:true}).click();
 await controls.locator('.pop-trigger').nth(1).click();await page.getByText('整层替换（保留候选）',{exact:true}).click();
 await page.getByPlaceholder('例如：补齐纸张边缘和阴影，保持产品外形').fill('干净森林背景');
 await page.getByRole('button',{name:'叶子测试',exact:true}).click();
 if(!await controls.getByText('简单背景 · 本地',{exact:true}).count())throw Error('其他图层继承了不应继承的整层替换设置');
 await page.getByRole('button',{name:'背景',exact:true}).first().click();
 if(await page.getByPlaceholder('例如：补齐纸张边缘和阴影，保持产品外形').inputValue()!=='干净森林背景')throw Error('背景模型设置没有记住');
 await page.getByRole('button',{name:'从此层分出新元素',exact:true}).click();
 const cut=page.getByRole('dialog',{name:'精细蒙版'});await cut.getByRole('button',{name:'关闭',exact:true}).click();
 await page.getByRole('button',{name:'叶子测试',exact:true}).click();
 const review=page.getByRole('checkbox',{name:/已单独检查本层/});await review.check();
 await page.getByRole('textbox',{name:'图层名称'}).fill('独立叶子');
 if(await review.isChecked())throw Error('更改元素归属名称后确认没有失效');
 await page.screenshot({path:'.codex/poster-repair-20260926/isolation-controls.png',fullPage:true});
 if(errors.length)throw Error(errors.join('\n'));
 console.log('通过：逐层补齐设置隔离、整层替换、继续分离入口、确认失效；未调用模型');
}finally{await browser.close();}
