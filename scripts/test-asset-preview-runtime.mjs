/** P9d 真实组件测试：缩放、菜单、组状态与 Lightbox 行为；隔离浏览器、零模型调用。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
const dir=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/test-asset-preview-runtime');await mkdir(dir,{recursive:true});
import {createServer} from './qa/p13-integ-vite.mjs';
const qaServer=await createServer({root:process.cwd(),configFile:false,cacheDir:(process.env.MOMO_QA_CACHE??process.env.TEMP)+'/vite',esbuild:{jsx:'automatic'},optimizeDeps:{entries:[],noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','zustand','zustand/shallow','zustand/react/shallow','nanoid','@xyflow/react','ag-psd','jszip','pdf-lib','pdfjs-dist','opencc-js','opencc-js/t2cn']},server:{host:'::1',port:Number(process.env.MOMO_QA_PORT??1430),strictPort:true,hmr:false,open:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});
await qaServer.listen();
const origin=`http://[::1]:${process.env.MOMO_QA_PORT??1430}`,browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1280,height:900}});
page.setDefaultTimeout(5000);page.setDefaultNavigationTimeout(120000);const checks=[],errors=[],screenshots=[];
page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||/^(data:|blob:)/.test(r.request().url())?r.continue():r.abort());
const check=async(name,fn)=>{try{await fn();checks.push({name,pass:true});}catch(e){checks.push({name,pass:false,error:e.stack});}console.log(JSON.stringify(checks.at(-1)));};
const settle=()=>page.waitForTimeout(100);
const open=async(group=false,vector=false)=>{await page.evaluate(({group,vector})=>window.p9d.assets(group,vector),{group,vector});await settle();await page.locator(group?'.a-group-card':'.a-card').first().click();await page.locator(group?'.a-group-panel':'.a-preview').waitFor();};
const scale=async(root='.a-preview')=>Number((await page.locator(root+' .lb-zoom span').first().innerText()).replace('%',''));
const transform=async(root='.a-preview')=>page.locator(root+' .lb-stage img').evaluate(e=>{const m=new DOMMatrix(getComputedStyle(e).transform);return {s:m.a,x:m.e,y:m.f,w:e.offsetWidth,h:e.offsetHeight,sw:e.parentElement.clientWidth,sh:e.parentElement.clientHeight};});
const title=()=>page.locator('.ap-info h4').innerText();
const shot=async(name)=>{const file=name+'.png';await page.screenshot({path:join(dir,file),animations:'disabled'});screenshots.push(file);};
try{
 await page.goto(origin+'/scripts/qa/p9d.html');await page.waitForFunction(()=>window.p9d);await page.locator('.a-card').waitFor();
 await check('资产原图支持滚轮、拖动、按钮、双击、键盘与夹边，拖动不会关闭预览',async()=>{
  await open();assert.equal(await page.locator('.ap-stage img').getAttribute('src'),await page.evaluate(()=>window.p9d.stores.useAssets.getState().items[0].path));
  const img=page.locator('.ap-stage img'),box=await img.boundingBox();
  const anchor={x:box.x+box.width*.73,y:box.y+box.height*.32};
  await page.mouse.move(anchor.x,anchor.y);await page.mouse.wheel(0,-120);await settle();
  const enlarged=await img.boundingBox();
  assert.ok(Math.abs(enlarged.x+enlarged.width*.73-anchor.x)<1);
  assert.ok(Math.abs(enlarged.y+enlarged.height*.32-anchor.y)<1);
  await page.keyboard.press('0');
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.wheel(0,-120);await settle();assert.equal(await scale(),120);
  const b=page.locator('.a-preview .lb-zoom');await b.getByRole('button',{name:'放大',exact:true}).click();assert.equal(await scale(),144);
  await page.mouse.move(480,400);await page.mouse.down();await page.mouse.move(560,460,{steps:8});await page.mouse.up();await settle();assert.equal(await page.locator('.a-preview').count(),1);const moved=await transform();assert.ok(Math.abs(moved.x)>1||Math.abs(moved.y)>1);
  await page.mouse.move(400,400);await page.mouse.down();await page.mouse.move(1150,850,{steps:6});await page.mouse.up();const clamped=await transform();assert.ok(Math.abs(clamped.x)<=Math.max(0,(clamped.w*clamped.s-clamped.sw)/2)+1);assert.ok(Math.abs(clamped.y)<=Math.max(0,(clamped.h*clamped.s-clamped.sh)/2)+1);
  await page.keyboard.press('0');assert.equal(await scale(),100);assert.equal((await transform()).x,0);await page.keyboard.press('+');assert.equal(await scale(),120);await page.keyboard.press('-');assert.equal(await scale(),100);
  await img.dispatchEvent('dblclick',{clientX:450,clientY:350});assert.equal(await scale(),300);await img.dispatchEvent('dblclick',{clientX:450,clientY:350});assert.equal(await scale(),100);
  await b.getByRole('button',{name:'缩小',exact:true}).click();assert.equal(await scale(),83);await b.getByRole('button',{name:/适应/}).click();assert.equal(await scale(),100);
  await page.locator('.tag-add').fill('编辑');await page.keyboard.press('+');assert.equal(await scale(),100,'输入框中的 + 不触发缩放');await page.keyboard.press('Escape');
 });
 await check('矢量原图同样缩放；换图立即复位',async()=>{await open(false,true);assert.equal(await page.locator('.ap-stage img.svg-bg').count(),1);await page.keyboard.press('+');assert.equal(await scale(),120);await page.keyboard.press('Escape');await open(true);await page.locator('.a-group-member').first().click();await page.locator('.a-preview').waitFor();await page.keyboard.press('+');assert.equal(await scale(),120);await page.keyboard.press('ArrowRight');assert.equal(await scale(),100);await page.keyboard.press('Escape');await page.keyboard.press('Escape');});
 await check('成员关闭预览后组仍展开，前后循环按组顺序且不跳出组；Esc 先预览再组',async()=>{
  await open(true);assert.deepEqual(await page.locator('.a-group-member-name').allTextContents(),['山野 · 第一张','山野 · 第二张','最终长图']);await page.locator('.a-group-member').first().click();await page.locator('.a-preview').waitFor();assert.equal(await page.locator('.a-group-panel').count(),1);
  await page.keyboard.press('ArrowLeft');assert.equal(await title(),'山野 · 最终图');await page.keyboard.press('ArrowRight');assert.equal(await title(),'山野 · 第一张');await page.locator('.ap-nav.next').click();assert.equal(await title(),'山野 · 第二张');await page.keyboard.press('ArrowRight');assert.equal(await title(),'山野 · 最终图');await page.keyboard.press('ArrowRight');assert.equal(await title(),'山野 · 第一张');
  await page.locator('.ap-close').click();assert.equal(await page.locator('.a-group-panel').count(),1);await page.locator('.a-group-member').nth(1).click();await page.keyboard.press('Escape');assert.equal(await page.locator('.a-preview').count(),0);assert.equal(await page.locator('.a-group-panel').count(),1);await page.keyboard.press('Escape');assert.equal(await page.locator('.a-group-panel').count(),0);assert.equal(await page.locator('.assetlib').count(),1);
 });
 await check('组内删除回到组，剩一张自动收起',async()=>{await open(true);for(const remaining of [2,1]){await page.locator('.a-group-member').first().click();await page.locator('.ap-info').getByRole('button',{name:'删除资产',exact:true}).click();await page.locator('.ap-info').getByRole('button',{name:'再点一次确认删除',exact:true}).click();await page.locator('.a-preview').waitFor({state:'detached'});assert.equal(await page.locator('.a-group-panel').count(),remaining>1?1:0);assert.equal(await page.evaluate(()=>window.p9d.stores.useAssets.getState().items.filter(a=>a.groupId==='series').length),remaining);}});
 await check('Lightbox 滚轮与按钮倍率、拖动夹边、双击、0复位、换图、单击关闭和对比模式回归',async()=>{
  await page.evaluate(()=>window.p9d.lightbox());await page.locator('.lightbox .lb-stage img').waitFor();const img=page.locator('.lightbox .lb-stage img');await page.mouse.move(640,400);await page.mouse.wheel(0,-120);await settle();assert.equal(await scale('.lightbox'),120);await page.locator('.lightbox .lb-zoom').getByRole('button',{name:'放大',exact:true}).click();assert.equal(await scale('.lightbox'),144);
  await page.mouse.move(600,440);await page.mouse.down();await page.mouse.move(680,490,{steps:6});await page.mouse.up();assert.equal(await page.locator('.lightbox').count(),1);const t=await transform('.lightbox');assert.ok(Math.abs(t.x)>1||Math.abs(t.y)>1);assert.ok(Math.abs(t.x)<=Math.max(0,(t.w*t.s-t.sw)/2)+1);
  await page.keyboard.press('0');assert.equal(await scale('.lightbox'),100);await img.dispatchEvent('dblclick',{clientX:500,clientY:400});assert.equal(await scale('.lightbox'),300);await img.dispatchEvent('dblclick',{clientX:500,clientY:400});assert.equal(await scale('.lightbox'),100);await page.locator('.lb-zoom').getByRole('button',{name:'缩小',exact:true}).click();assert.equal(await scale('.lightbox'),83);
  await page.evaluate(()=>window.p9d.lightbox(1));await page.waitForFunction(()=>document.querySelector('.lightbox .lb-zoom span')?.textContent==='100%');assert.equal(await scale('.lightbox'),100);await img.click({button:'right'});await page.locator('.cm-root').waitFor();await page.keyboard.press('Escape');assert.equal(await page.locator('.cm-root').count(),0);assert.equal(await page.locator('.lightbox').count(),1);await img.click();assert.equal(await page.locator('.lightbox').count(),0);
  await page.evaluate(()=>window.p9d.lightbox(0,true));await page.getByRole('button',{name:/对比原图/}).click();assert.equal(await page.locator('.cmp-wipe').count(),1);assert.equal(await page.locator('.lb-zoom').count(),0);await page.getByRole('button',{name:'退出对比',exact:true}).click();assert.equal(await scale('.lightbox'),100);await page.keyboard.press('Escape');assert.equal(await page.locator('.lightbox').count(),0);
 });
 if(!process.env.P9D_SKIP_SHOTS)for(const theme of ['light','dark','black'])for(const width of [1280,1440]){await page.setViewportSize({width,height:900});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await open();await page.locator('.ap-stage img').dispatchEvent('dblclick',{clientX:400,clientY:400});await shot(`asset-zoom-${theme}-${width}`);await page.keyboard.press('Escape');await open(true);await shot(`asset-group-${theme}-${width}`);await page.locator('.a-group-member').first().click();await shot(`asset-group-preview-${theme}-${width}`);await page.keyboard.press('Escape');await page.keyboard.press('Escape');}
 await check('无未处理页面异常',()=>assert.deepEqual(errors,[]));
}finally{await writeFile(join(dir,'results.json'),JSON.stringify({checks,errors,screenshots},null,2));await browser.close();await qaServer.close();}
console.log(JSON.stringify({passed:checks.filter(c=>c.pass).length,total:checks.length}));process.exitCode=checks.some(c=>!c.pass)?1:0;
