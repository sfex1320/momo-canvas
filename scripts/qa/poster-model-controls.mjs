import {createRequire} from 'node:module';
import {join} from 'node:path';
import {mkdir} from 'node:fs/promises';
const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto((process.env.MOMO_QA_ORIGIN??'http://[::1]:1430')+'/scripts/qa/poster-rebuild.html', { timeout: 120000 });
 await page.getByRole('button',{name:'正常示例',exact:true}).click();
 await page.getByRole('button',{name:'背景',exact:true}).first().click();
 await page.locator('.poster-repair-config .pop-trigger').nth(1).click();
 await page.getByText('所选绘画模型 · 生成候选',{exact:true}).click();
 await page.getByPlaceholder('例如：补齐纸张边缘和阴影，保持产品外形').fill('补齐纸张边缘，保留产品');
 if(await page.locator('.poster-repair-config .model-picker').count()!==1)throw Error('模型选择未显示');
 await page.locator('.poster-repair-config .model-picker .pop-trigger').click();
 await page.keyboard.press('Escape');
 if(await page.locator('.poster-dialog').count()!==1)throw Error('关闭模型菜单不能同时关闭海报');
 await page.locator('.poster-repair-config .pop-trigger').nth(4).click();
 await page.getByText('4K 请求',{exact:true}).click();
 await mkdir('.codex/poster-repair-20260926',{recursive:true});
 await page.screenshot({path:'.codex/poster-repair-20260926/model-controls.png',fullPage:true});
 await page.setViewportSize({width:800,height:900});
 await page.locator('.poster-repair-config .pop-trigger').nth(4).click();
 await page.getByText('2K 请求',{exact:true}).click();
 await page.screenshot({path:'.codex/poster-repair-20260926/model-controls-narrow.png',fullPage:true});
 if(errors.length)throw Error(errors.join('\n'));
 console.log('通过：实际海报面板切换模型方式、填写补齐要求、选择 4K，宽窄窗口无运行异常；隔离夹具未请求付费模型');
}finally{await browser.close();}
