/** P9d 三种真实节点：容量、原索引选用、PopLayer 退出与三主题截图。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
const dir=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/test-result-strip-runtime');await mkdir(dir,{recursive:true});
import {createServer} from './qa/p13-integ-vite.mjs';
const qaServer=await createServer({root:process.cwd(),configFile:false,cacheDir:(process.env.MOMO_QA_CACHE??process.env.TEMP)+'/vite',esbuild:{jsx:'automatic'},optimizeDeps:{entries:[],noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','zustand','zustand/shallow','zustand/react/shallow','nanoid','@xyflow/react','ag-psd','jszip','pdf-lib','pdfjs-dist','opencc-js','opencc-js/t2cn']},server:{host:'::1',port:Number(process.env.MOMO_QA_PORT??1430),strictPort:true,hmr:false,open:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});
await qaServer.listen();
const origin=`http://[::1]:${process.env.MOMO_QA_PORT??1430}`,browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1280,height:900}});
page.setDefaultTimeout(5000);page.setDefaultNavigationTimeout(120000);const checks=[],errors=[],screenshots=[],layouts=[];
page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||/^(data:|blob:)/.test(r.request().url())?r.continue():r.abort());
const check=async(name,fn)=>{if(process.env.P9D_CASE_FILTER&&!name.includes(process.env.P9D_CASE_FILTER))return;try{await fn();checks.push({name,pass:true});}catch(e){checks.push({name,pass:false,error:e.stack});}console.log(JSON.stringify(checks.at(-1)));};
const seed=async(kind,count,shape='square',mixed=false)=>{await page.keyboard.press('Escape');await page.evaluate(async({kind,count,shape,mixed})=>window.p9d.node(kind,count,shape,mixed),{kind,count,shape,mixed});await page.locator('.media-thumbs').waitFor();await page.waitForTimeout(300);};
const shot=async(name)=>{const file=name+'.png';await page.screenshot({path:join(dir,file),animations:'disabled'});screenshots.push(file);};
try{
 await page.goto(origin+'/scripts/qa/p9d.html');await page.waitForFunction(()=>window.p9d);
 for(const kind of ['imageGen','comfy','videoGen'])for(const count of [4,12])for(const shape of ['narrow','square','wide'])await check(`${kind} ${count}张 ${shape}：可见数量、+N、宽度边界、网格选用与Esc`,async()=>{
  await seed(kind,count,shape);
  // 40px格、4px间距、两侧各4px内边距；图像额外保留一格对比按钮。
  const width=await page.locator('.mnode').evaluate(e=>e.getBoundingClientRect().width),compare=kind==='videoGen'?0:1;
  // 手工推导三档的图片格数：230/330/470 节点分别为 4/7/10 格，减去图像对比按钮。
  const slots=width<250?4:width<400?7:10,thumbSlots=slots-compare,want=count<=thumbSlots?count:thumbSlots-1;
  assert.equal(await page.locator('.media-thumbs .result-thumb').count(),want);
  const overflow=page.locator('.media-thumbs .result-more');assert.equal(await overflow.count(),count>want?1:0);
  const geometry=await page.locator('.media-thumbs').evaluate(e=>{const r=e.getBoundingClientRect(),n=e.closest('.mnode').getBoundingClientRect();return {x:r.x,right:r.right,w:r.width,nodeX:n.x,nodeRight:n.right,nodeW:n.width,scroll:e.scrollWidth,client:e.clientWidth};});layouts.push({kind,count,shape,width,want,geometry});assert.ok(geometry.x>=geometry.nodeX+7&&geometry.right<=geometry.nodeRight-7);assert.ok(geometry.scroll<=geometry.client+1);
  if(count>want){assert.match(await overflow.innerText(),new RegExp('\\+'+(count-want)));await overflow.click();const grid=page.getByRole('dialog',{name:'全部生成结果',exact:true});await grid.waitFor();assert.equal(await grid.locator('.result-thumb').count(),count);assert.equal(await grid.locator('[aria-pressed="true"]').count(),1);await page.keyboard.press('Escape');assert.equal(await grid.count(),0);await overflow.click();await page.locator('body').click({position:{x:1100,y:800}});assert.equal(await grid.count(),0);
   await overflow.click();await grid.getByRole('button',{name:`选用第 ${count} ${kind==='videoGen'?'段视频':'张图片'}`,exact:true}).click();assert.equal(await grid.count(),0);const d=await page.evaluate(()=>window.p9d.picked());assert.equal(d.picked,count-1);if(kind==='videoGen')assert.equal(d.resultUrl,d.resultUrls[count-1]);await overflow.click();assert.equal(await grid.getByRole('button',{name:`选用第 ${count} ${kind==='videoGen'?'段视频':'张图片'}`,exact:true}).getAttribute('aria-pressed'),'true');await page.keyboard.press('Escape');
  }else{await page.locator('.media-thumbs .result-thumb').last().click();assert.equal((await page.evaluate(()=>window.p9d.picked())).picked,count-1);}
  if(compare){await page.locator('.media-thumbs').getByRole('button',{name:'对比视图',exact:true}).click();assert.equal(await page.locator('.lb-grid-body img').count(),count);await page.keyboard.press('Escape');}
 });
 await check('Comfy 视频分支与无效空项保留实际picked索引，视频网格显示封面或图标',async()=>{
  await seed('comfy',12,'narrow',true);await page.locator('.result-more').click();const grid=page.getByRole('dialog',{name:'全部生成结果',exact:true});assert.equal(await grid.locator('.result-thumb').count(),12);assert.equal(await grid.locator('.vthumb,.result-video-icon').count(),12);await grid.getByRole('button',{name:'选用第 12 段视频',exact:true}).click();assert.equal((await page.evaluate(()=>window.p9d.picked())).picked,11);
  await seed('comfy',12,'narrow');await page.evaluate(()=>window.p9d.stores.useBoard.getState().updateData('result',{results:['',...window.p9d.picked().results],picked:1}));await page.locator('.result-more').click();await page.getByRole('dialog',{name:'全部生成结果',exact:true}).getByRole('button',{name:'选用第 13 张图片',exact:true}).click();assert.equal((await page.evaluate(()=>window.p9d.picked())).picked,12);
  // 同一来源可能在多次输出中重复，选中状态必须跟随实际 picked，不能总指向首个相同 URL。
  await page.evaluate(()=>{const q=window.p9d,results=q.picked().results.slice(1);results[11]=results[0];q.stores.useBoard.getState().updateData('result',{results,picked:0});});
  await page.locator('.result-more').click();await page.getByRole('dialog',{name:'全部生成结果',exact:true}).getByRole('button',{name:'选用第 12 张图片',exact:true}).click();assert.equal((await page.evaluate(()=>window.p9d.picked())).picked,11);
  await page.locator('.result-more').click();assert.equal(await page.getByRole('dialog',{name:'全部生成结果',exact:true}).getByRole('button',{name:'选用第 12 张图片',exact:true}).getAttribute('aria-pressed'),'true');await page.keyboard.press('Escape');
 });
 await check('缩放画布后的容量按逻辑节点宽度，网格Portal不受节点裁剪且主图和节点尺寸不变',async()=>{
  await seed('imageGen',12,'narrow');await page.evaluate(()=>window.p9d.zoom(.6));await page.waitForTimeout(100);assert.equal(await page.locator('.media-thumbs .result-thumb').count(),2);const before=await page.locator('.mnode').boundingBox();assert.ok(Math.abs(before.width-138)<1);await page.locator('.result-more').click();const grid=page.getByRole('dialog',{name:'全部生成结果',exact:true});assert.equal(await grid.evaluate(e=>e.closest('.react-flow')===null),true);const after=await page.locator('.mnode').boundingBox();assert.deepEqual({w:after.width,h:after.height},{w:before.width,h:before.height});await page.keyboard.press('Escape');await page.evaluate(()=>window.p9d.zoom(1));
 });
 if(!process.env.P9D_SKIP_SHOTS)for(const theme of ['light','dark','black'])for(const width of [1280,1440]){await page.setViewportSize({width,height:900});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await seed('imageGen',12,'square');await shot(`strip-overflow-${theme}-${width}`);await page.locator('.result-more').click();await shot(`strip-grid-${theme}-${width}`);await page.keyboard.press('Escape');}
 await check('无未处理页面异常',()=>assert.deepEqual(errors,[]));
}finally{await writeFile(join(dir,'results.json'),JSON.stringify({checks,errors,layouts,screenshots},null,2));await browser.close();await qaServer.close();}
console.log(JSON.stringify({passed:checks.filter(c=>c.pass).length,total:checks.length}));process.exitCode=checks.some(c=>!c.pass)?1:0;
