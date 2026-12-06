import path from 'node:path';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
const root=process.cwd(), req=createRequire(path.join(root,'package.json'));
const {build}=createRequire(req.resolve('vite'))('esbuild');
const {chromium}=createRequire('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')('playwright');
const out=path.join(root,'.tmp/edit-resolution-qa');await mkdir(out,{recursive:true});
// 沙箱内默认暂存；整合验收时可指定 brief 约定的 evidence/edit-ui 目录。
const evidence=path.resolve(process.env.EDIT_UI_EVIDENCE_DIR??path.join(out,'evidence/edit-ui'));await mkdir(evidence,{recursive:true});
const core=path.join(root,'src/core');
const unused=['applyCropToNewNode','applyEnhance','applyGridSplitFractional','applyInpaint','applyMark','applyOutpaint','applyResize','createStoryboardGroup','redrawElementImage','retouchElementText','spawnAiPresetNode'];
const ports=new Map([
 ['nodeEdit',`export const nodeMainImage=n=>n?.data.src;${unused.map(n=>`export const ${n}=()=>{throw Error('隔离页面禁止生成')};`).join('')}`],
 ['stores/boardStore',`import {create} from 'zustand';export const useBoard=create(()=>({nodes:[{id:'qa-image',type:'image',data:{status:'done',src:''}}]}));export const outPortType=()=>'image';`],
 ['stores/settingsStore',`import {create} from 'zustand';const p={id:'qa',name:'隔离服务商',models:{image:{models:['codex-image','gpt-image-2.5']}}};export const useSettings=create(()=>({settings:{models:{defaults:{image:'qa::codex-image'},providers:[p]},modelPickerMode:'model'}}));export const providersOfRole=()=>[p],modelKey=(id,m)=>id+'::'+m,splitModelKey=k=>({pid:k?.split('::')[0]});export const resolveModelCard=(role,id)=>({id:'qa',name:'隔离服务商',model:id?.split('::')[1]??'codex-image',protocol:id?.includes('gpt-image')?'openai':'codex'});`],
 ['stores/localGgufStore',`export const useLocalGguf=()=>[];`],
 ['stores/localAsrStore',`export const useLocalAsr=()=>null;`],
 ['utils',`export const uid=()=>String(Math.random());`],
 ['sound',`export const notifyError=()=>{};`],
 ['runner',`export const collectUpstreamParts=()=>[];`],
 ['errorHelp',`export const humanizeError=()=>undefined;`],
 ['canvas-cutout',`export const SemanticCutoutCard=()=>null;`],
]);
await build({entryPoints:['scripts/qa/edit-resolution.tsx'],bundle:true,outfile:path.join(out,'app.js'),platform:'browser',format:'esm',jsx:'automatic',banner:{js:'globalThis.__editQAIsolated=true;'},plugins:[{name:'隔离界面依赖',setup(b){
 b.onResolve({filter:/^\./},a=>{let key=path.relative(core,path.resolve(a.resolveDir,a.path)).replaceAll('\\','/').replace(/\.tsx?$/,'');if(a.path.endsWith('SemanticCutoutCard'))key='canvas-cutout';return ports.has(key)?{path:key,namespace:'qa'}:undefined;});
 b.onLoad({filter:/.*/,namespace:'qa'},a=>({contents:ports.get(a.path),loader:'js',resolveDir:core}));
}}]});
await writeFile(path.join(out,'index.html'),'<html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><div id="root"></div><script type="module" src="/app.js"></script></html>');
const server=createServer(async(req,res)=>{try{const file=path.join(out,req.url==='/'?'index.html':req.url.slice(1));if(path.dirname(file)!==out)throw Error('范围外');res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(await readFile(file));}catch{res.statusCode=404;res.end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1280,height:800}}),errors=[];
page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*',route=>{const url=new URL(route.request().url());if(url.hostname==='127.0.0.1')return route.continue();errors.push('禁止外部请求：'+url.origin);return route.abort();});
try{
 await page.goto(`http://127.0.0.1:${server.address().port}`, { timeout: 120000 });await page.waitForFunction(()=>window.__editQA);
 const checks=await page.evaluate(async()=>{const q=window.__editQA;q.board.setState(s=>({nodes:s.nodes.map(n=>({...n,data:{...n.data,src:q.source}}))}));return await q.composeChecks();});assert(checks.pass);
 await page.getByRole('button',{name:'编辑',exact:true}).click();await page.getByRole('button',{name:'扩图 向四周延展画面'}).click();
 await page.waitForSelector('.ne-out-frame');
 const card=await page.locator('.ne-outpaint').boundingBox();assert(card.x>=0&&card.y>=0&&card.y+card.height<=800);
 await page.screenshot({path:path.join(out,'outpaint.png')});
 assert.equal(await page.getByText('480 × 180',{exact:true}).count(),1);
 await page.locator('.ne-out-sliders input').first().fill('50');assert.equal(await page.locator('.ne-out-sliders input').nth(1).inputValue(),'50');
 await page.getByRole('checkbox',{name:'上下联动'}).uncheck();await page.locator('.ne-out-sliders input').nth(2).fill('25');assert.equal(await page.locator('.ne-out-sliders input').nth(3).inputValue(),'0');
 await page.locator('.model-picker .pop-trigger').click();await page.getByText('gpt-image-2.5',{exact:true}).last().click();
 assert.equal(await page.evaluate(()=>window.__editQA.ui.getState().mediaEdit.modelId),'qa::gpt-image-2.5');
 await page.getByRole('button',{name:'返回',exact:true}).click();await page.getByRole('button',{name:'局部重绘 涂选区域，修改画面'}).click();
 await page.waitForSelector('.es-mask');await page.getByRole('button',{name:'椭圆',exact:true}).click();
 const canvas=page.locator('.es-mask'),box=await canvas.boundingBox();
 await page.keyboard.down('Shift');await page.mouse.move(box.x+60,box.y+30);await page.mouse.down();await page.mouse.move(box.x+180,box.y+100);await page.mouse.up();await page.keyboard.up('Shift');
 const ellipse=await page.evaluate(async()=>{const q=window.__editQA,p=await q.pixels(q.ui.getState().mediaEdit.mask);let minX=p.w,maxX=-1,minY=p.h,maxY=-1;for(let y=0;y<p.h;y++)for(let x=0;x<p.w;x++)if(p.data[(y*p.w+x)*4+3]){minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);}return {w:maxX-minX+1,h:maxY-minY+1};});assert.equal(ellipse.w,ellipse.h);
 await page.getByRole('button',{name:'框选',exact:true}).click();await page.keyboard.down('Alt');await page.mouse.move(box.x+50,box.y+20);await page.mouse.down();await page.mouse.move(box.x+200,box.y+120);await page.mouse.up();await page.keyboard.up('Alt');await page.screenshot({path:path.join(out,'subtract-debug.png')});const remaining=await page.evaluate(async()=>{const q=window.__editQA,src=q.ui.getState().mediaEdit.mask;if(!src)return 0;const p=await q.pixels(src);let n=0;for(let i=3;i<p.data.length;i+=4)if(p.data[i])n++;return n;});assert.equal(remaining,0);
 await page.getByRole('button',{name:'涂抹',exact:true}).click();const before=await page.evaluate(()=>window.__editQA.ui.getState().mediaEdit.brush);await page.keyboard.press(']');assert(await page.evaluate(()=>window.__editQA.ui.getState().mediaEdit.brush)>before);
 const input=page.getByRole('spinbutton',{name:'笔刷大小（原图像素）'});await input.fill('96');await input.blur();assert.equal(await page.evaluate(()=>window.__editQA.ui.getState().mediaEdit.brush),96);
 await page.getByPlaceholder('选区改成什么（留空 = 自然修复）').focus();await page.keyboard.press(']');assert.equal(await page.evaluate(()=>window.__editQA.ui.getState().mediaEdit.brush),96);
 await page.screenshot({path:path.join(out,'inpaint.png')});
 const memory=await page.evaluate(()=>{const q=window.__editQA;q.ui.getState().patchMediaEdit({tool:'ellipse'});q.ui.getState().closeMediaEdit();q.ui.getState().openMediaEdit('qa-image','outpaint');return q.ui.getState().mediaEdit;});assert.equal(memory.brush,96);assert.equal(memory.tool,'ellipse');assert.equal(memory.modelId,'qa::gpt-image-2.5');assert(memory.preserveInpaint&&memory.preserveOutpaint);
 await page.setViewportSize({width:800,height:600});await page.evaluate(()=>window.__editQA.ui.getState().closeMediaEdit());await page.getByRole('button',{name:'编辑',exact:true}).click();await page.getByRole('button',{name:'扩图 向四周延展画面'}).click();const small=await page.locator('.ne-outpaint').boundingBox();assert(small.y+small.height<=600&&small.x+small.width<=800);await page.screenshot({path:path.join(out,'outpaint-small.png')});
 // 六种主题/视口组合都使用真实组件与真实主题令牌，不覆盖组件样式。
 const screenshots=[];
 const inspect=async(selector)=>page.locator(selector).evaluate(el=>{
   const rect=el.getBoundingClientRect(),issues=[];
   const bounds=r=>r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1;
   if(!bounds(rect))issues.push('组件超出视口');
   if(el.scrollWidth>el.clientWidth+1)issues.push('组件横向溢出');
   for(const child of el.querySelectorAll('button,input,label,.ne-out-preview,.ne-out-size,.ne-edit-hint')){
     const r=child.getBoundingClientRect();if(!r.width||!r.height)continue;
     if(!bounds(r))issues.push(`控件超出视口：${child.getAttribute('aria-label')||child.textContent||child.getAttribute('placeholder')}`);
     if(r.left<rect.left-1||r.right>rect.right+1||r.top<rect.top-1||r.bottom>rect.bottom+1)issues.push(`控件被裁切：${child.textContent||child.getAttribute('aria-label')||child.getAttribute('placeholder')}`);
   }
   return {rect:{x:rect.x,y:rect.y,w:rect.width,h:rect.height},issues};
 });
 const capture=async(theme,width,mode,selector)=>{
   await page.evaluate(()=>document.fonts.ready);
   await page.locator(selector).evaluate(el=>Promise.all(el.getAnimations({subtree:true}).filter(a=>a.effect?.getComputedTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))));
   const record={theme,width,mode,...await inspect(selector),file:`${mode}-${theme}-${width}.png`};
   await page.screenshot({path:path.join(evidence,record.file),animations:'disabled'});screenshots.push(record);
 };
 for(const theme of ['light','dark','black'])for(const width of [1280,800]){
   await page.setViewportSize({width,height:width===800?600:800});await page.reload();await page.waitForFunction(()=>window.__editQA);
   await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;const q=window.__editQA;q.board.setState(s=>({nodes:s.nodes.map(n=>({...n,data:{...n.data,src:q.source}}))}));q.ui.getState().openMediaEdit('qa-image','inpaint');q.ui.getState().patchMediaEdit({tool:'brush',brush:96,modelId:'qa::codex-image',mask:q.mask});},theme);
   await page.getByRole('spinbutton',{name:'笔刷大小（原图像素）'}).waitFor();
   assert(await page.getByRole('button',{name:'椭圆',exact:true}).isVisible());assert(await page.getByRole('checkbox',{name:'保持原图尺寸'}).isChecked());
   await capture(theme,width,'inpaint','.mnode-toolbar');
   await page.locator('.model-picker .pop-trigger').click();await page.locator('.mp-layer').waitFor();await capture(theme,width,'inpaint-models','.mp-layer');
   await page.getByText('gpt-image-2.5',{exact:true}).last().click();assert.equal(await page.evaluate(()=>window.__editQA.ui.getState().mediaEdit.modelId),'qa::gpt-image-2.5');
   await page.getByRole('button',{name:'取消',exact:true}).click();await page.getByRole('button',{name:'编辑',exact:true}).click();await page.getByRole('button',{name:'扩图 向四周延展画面'}).click();await page.waitForSelector('.ne-out-frame');
   assert(await page.getByRole('checkbox',{name:'左右联动'}).isChecked());assert(await page.getByRole('checkbox',{name:'上下联动'}).isChecked());assert(await page.getByRole('checkbox',{name:'保留原图像素'}).isChecked());
   await capture(theme,width,'outpaint','.ne-outpaint');
   await page.locator('.model-picker .pop-trigger').click();await page.locator('.mp-layer').waitFor();await capture(theme,width,'outpaint-models','.mp-layer');
 }
 await writeFile(path.join(evidence,'result.json'),JSON.stringify({checks,ellipse,card,small,screenshots,errors},null,2));
 assert.deepEqual(errors,[]);assert.deepEqual(screenshots.filter(s=>s.issues.length),[]);
 console.log(`PASS 浏览器：真实 canvas 像素/尺寸、圆形/减选、笔刷、模型记忆、对称联动；三主题 × 两档宽度，${screenshots.length} 张组件及模型菜单截图无溢出/裁切；${evidence}`);
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}

