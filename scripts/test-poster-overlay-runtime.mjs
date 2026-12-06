/** 海报框选组件回归：使用海报原有单选属性，不开启拆件多选。 */
import assert from 'node:assert/strict';
import http from 'node:http';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const {chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
const dir=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/test-poster-overlay-runtime');await mkdir(dir,{recursive:true});
const source=`import React from 'react';import {createRoot} from 'react-dom/client';import {PosterPlanOverlay} from './src/modules/canvas/PosterPlanOverlay';
const initial=[{id:'inner',name:'内件',role:'subject',description:'',box:[.25,.25,.2,.2]},{id:'outer',name:'外件',role:'subject',description:'',box:[.1,.1,.8,.8]},{id:'middle',name:'中件',role:'decoration',description:'',box:[.2,.2,.5,.5]},{id:'background',name:'背景',role:'background',description:'',box:[0,0,1,1]},{id:'text',name:'文字',role:'text',description:'',box:[0,0,1,1]}];
function View(){const [plan,setPlan]=React.useState(initial),[selected,setSelected]=React.useState('outer'),[disabled,setDisabled]=React.useState(false),[aspect,setAspect]=React.useState(undefined);
window.posterQA={disabled,aspect,reset(){setPlan(initial);setSelected('outer');setDisabled(false);setAspect(undefined);},selected,plan,setDisabled,setAspect,changes:window.posterQA?.changes??[]};
return <main className="poster-dialog" style={{width:800,margin:32,padding:16}}><h2>海报范围编辑</h2><div id="stage" style={{position:'relative',width:600,height:400,background:'var(--bg-canvas)'}}><PosterPlanOverlay plan={plan} selectedId={selected} size={{width:600,height:400}} disabled={disabled} aspect={aspect} onSelect={setSelected} onChange={(id,box)=>{window.posterQA.changes.push({id,box});setPlan(p=>p.map(i=>i.id===id?{...i,box}:i));}}/></div></main>};createRoot(document.getElementById('root')).render(<View/>);`;
const bundle=await build({stdin:{contents:source,resolveDir:process.cwd(),loader:'tsx'},bundle:true,platform:'browser',format:'esm',write:false});
let css='';for(const p of ['src/styles/theme.css','src/styles/base.css','src/modules/canvas/posterRebuild.css'])css+=await readFile(p,'utf8');
const server=http.createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/app.js'?'text/javascript':req.url==='/style.css'?'text/css':'text/html');res.end(req.url==='/app.js'?bundle.outputFiles[0].contents:req.url==='/style.css'?css:'<html data-theme="light"><meta charset="utf-8"><link rel="stylesheet" href="/style.css"><div id="root"></div><script type="module" src="/app.js"></script></html>');});
await new Promise(r=>server.listen(Number(process.env.MOMO_QA_PORT??1960),'127.0.0.1',r));const origin=`http://127.0.0.1:${server.address().port}`;
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1280,height:900}}),checks=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(6000);
await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
const check=async(name,fn)=>{await fn();checks.push(name);console.log('通过：'+name);};
const selected=()=>page.evaluate(()=>window.posterQA.selected);
try{
 await page.goto(origin, { timeout: 120000 });await page.waitForFunction(()=>window.posterQA);
 const stage=await page.locator('#stage').boundingBox(),point={x:stage.x+180,y:stage.y+120};
 await check('海报嵌套命中取最小内框，已选外框也不遮挡',async()=>{await page.mouse.click(point.x,point.y);assert.equal(await selected(),'inner');});
 await check('海报视觉堆叠按面积，小框永远在上',async()=>{const order=await page.locator('.poster-plan-box').evaluateAll(els=>els.map(e=>({name:e.getAttribute('aria-label'),z:+getComputedStyle(e).zIndex})));assert.ok(order.find(i=>i.name.endsWith('内件')).z>order.find(i=>i.name.endsWith('外件')).z);});
 await check('Alt 连续循环中框、外框、内框',async()=>{for(const id of ['middle','outer','inner']){await page.keyboard.down('Alt');await page.mouse.click(point.x,point.y);await page.keyboard.up('Alt');assert.equal(await selected(),id);}});
 await check('未开启多选时 Shift 仍为原海报单选，背景和文字不出框',async()=>{await page.locator('[aria-label="编辑元素范围：外件"]').click({position:{x:420,y:240},modifiers:['Shift']});assert.equal(await selected(),'outer');assert.equal(await page.locator('.poster-plan-box').count(),3);assert.equal(await page.locator('[data-merge-selected="true"]').count(),0);});
 await check('移动只在松手提交一次，保持原海报归一化几何',async()=>{const box=page.locator('[aria-label="编辑元素范围：外件"]'),r=await box.boundingBox(),before=await page.evaluate(()=>window.posterQA.changes.length);await page.mouse.move(r.x+420,r.y+240);await page.mouse.down();await page.mouse.move(r.x+450,r.y+260,{steps:4});assert.equal(await page.evaluate(()=>window.posterQA.changes.length),before);await page.mouse.up();const after=await page.evaluate(()=>window.posterQA.plan.find(i=>i.id==='outer').box);assert.ok(Math.abs(after[0]-.15)<1e-9);assert.ok(Math.abs(after[1]-.15)<1e-9);assert.equal(await page.evaluate(()=>window.posterQA.changes.length),before+1);});
 await check('键盘方向键与 Shift 十像素微调保留',async()=>{await page.locator('[aria-label="编辑元素范围：外件"]').focus();await page.keyboard.press('ArrowLeft');await page.keyboard.press('Shift+ArrowDown');const box=await page.evaluate(()=>window.posterQA.plan.find(i=>i.id==='outer').box);assert.ok(Math.abs(box[0]-(.15-1/600))<1e-9);assert.ok(Math.abs(box[1]-.175)<1e-9);});
 await check('四角缩放及比例约束保留',async()=>{await page.evaluate(()=>window.posterQA.reset());await page.evaluate(()=>window.posterQA.setAspect(3));await page.waitForFunction(()=>window.posterQA.aspect===3&&window.posterQA.selected==='outer');const handle=page.locator('[aria-label="编辑元素范围：外件"] [data-resize="se"]'),r=await handle.boundingBox();await page.mouse.move(r.x+r.width/2,r.y+r.height/2);await page.mouse.down();await page.mouse.move(r.x+r.width/2+30,r.y+r.height/2+20);await page.mouse.up();await page.waitForFunction(()=>window.posterQA.plan.find(i=>i.id==='outer').box[2]!==.8);const b=await page.evaluate(()=>window.posterQA.plan.find(i=>i.id==='outer').box);assert.ok(Math.abs(b[2]*600/(b[3]*400)-3)<1e-8,JSON.stringify({box:b,changes:await page.evaluate(()=>window.posterQA.changes)}));});
 await check('禁用态不选择、不拖动',async()=>{await page.evaluate(()=>{window.posterQA.reset();window.posterQA.setDisabled(true);});await page.waitForFunction(()=>window.posterQA.disabled&&window.posterQA.selected==='outer');const before=await selected();await page.mouse.click(point.x,point.y);assert.equal(await selected(),before);});
 assert.deepEqual(errors,[]);
}finally{await writeFile(join(dir,'results.json'),JSON.stringify({passed:checks.length,checks,errors},null,2));await browser.close();await new Promise(r=>server.close(r));console.log(JSON.stringify({passed:checks.length}));}
