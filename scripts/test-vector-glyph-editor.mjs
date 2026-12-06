#!/usr/bin/env node
/** 真实字形编辑器组件回归：仅隔离productionTools原生计算，不启动MOMO或模型。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const evidence=process.env.MOMO_QA_EVIDENCE||process.env.VECTOR_GLYPH_EVIDENCE_DIR||path.join(root,"work/build-cache/qa/test-vector-glyph-editor");
const runtime='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
const req=createRequire(path.join(root,'package.json')),{build}=createRequire(req.resolve('vite/package.json'))('esbuild');
const {chromium}=createRequire(path.join(runtime,'package.json'))('playwright');
const sourceFile=path.join(root,'src/modules/canvas/PrecisionCutout.tsx');
const testedSourceFile=process.env.VECTOR_GLYPH_SOURCE_FILE||sourceFile;
const testedSource=await fs.readFile(testedSourceFile,'utf8');
const sourceSha256=createHash('sha256').update(testedSource).digest('hex');
const normalized=p=>p.replaceAll('\\','/');
const nativeBoundary=normalized(path.join(root,'src/core/productionTools'));
const compiled=await build({stdin:{contents:`
import {createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {PrecisionCutout} from './src/modules/canvas/PrecisionCutout';
import './src/styles/theme.css';import './src/styles/base.css';import './src/modules/canvas/canvas.css';import './src/modules/canvas/designTools.css';
const host=createRoot(document.getElementById('root'));
window.__nativeCalls=0;window.__saved=null;window.__closed=0;
window.__mount=props=>host.render(createElement(PrecisionCutout,{...props,onSave:png=>window.__saved=png,onClose:()=>window.__closed++}));
`,resolveDir:root,loader:'tsx'},bundle:true,format:'esm',platform:'browser',loader:{'.md':'text'},jsx:'automatic',define:{'import.meta.env.DEV':'false'},write:false,outdir:'glyph-editor-qa',plugins:[{name:'仅隔离原生计算边界',setup(b){b.onLoad({filter:/PrecisionCutout\.tsx$/},a=>normalized(a.path)===normalized(sourceFile)?{loader:'tsx',contents:testedSource,resolveDir:path.dirname(sourceFile)}:undefined);b.onResolve({filter:/.*/},a=>{if(!a.path.startsWith('.'))return;return normalized(path.resolve(path.dirname(a.importer),a.path))===nativeBoundary?{path:'native',namespace:'glyph-qa'}:undefined;});b.onLoad({filter:/.*/,namespace:'glyph-qa'},()=>({loader:'js',contents:'export async function productionRun(){window.__nativeCalls++;throw Error("测试禁止原生计算/模型/下载");}export async function productionPrefs(){window.__nativeCalls++;throw Error("测试禁止读取原生计算配置");}'}));}}]});
const js=compiled.outputFiles.find(f=>f.path.endsWith('.js')).text,css=compiled.outputFiles.find(f=>f.path.endsWith('.css')).text;
const server=http.createServer((q,r)=>{if(q.url==='/bundle.mjs'){r.setHeader('content-type','text/javascript; charset=utf-8');r.end(js);}else if(q.url==='/style.css'){r.setHeader('content-type','text/css; charset=utf-8');r.end(css);}else if(q.url==='/'){r.setHeader('content-type','text/html; charset=utf-8');r.end('<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><link rel="stylesheet" href="/style.css"></head><body><div id="root"></div><script type="module" src="/bundle.mjs"></script></body></html>');}else{r.statusCode=404;r.end();}});
const rows=[];let browser;
async function fixture(manualOnly){
 const page=await browser.newPage({viewport:{width:1280,height:900}});page.setDefaultTimeout(3000);const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto(`http://127.0.0.1:${server.address().port}`, { timeout: 120000 });await page.waitForFunction(()=>!!window.__mount);
 await page.evaluate(manualOnly=>{const source=document.createElement('canvas');source.width=80;source.height=64;const c=source.getContext('2d');c.fillStyle='rgba(36,72,108,0.5)';c.fillRect(0,0,80,64);c.clearRect(60,0,20,64);const empty=document.createElement('canvas');empty.width=80;empty.height=64;const props={src:source.toDataURL('image/png'),item:{id:'glyph-manual',name:'真实手绘字形',role:'text',box:[0,0,1,1],cutout:empty.toDataURL('image/png')}};if(manualOnly!==null)props.manualOnly=manualOnly;window.__mount(props);},manualOnly);
 await page.getByRole('dialog',{name:'精细蒙版',exact:true}).waitFor();return{page,errors};
}
async function test(name,fn){try{const details=await fn();rows.push({name,passed:true,...details});console.log('PASS '+name);}catch(e){rows.push({name,passed:false,error:e.message});console.log('FAIL '+name+' '+e.message.split('\n')[0]);}}
const preview=page=>page.locator('canvas[aria-label="手绘透明蒙版预览"]');
async function pixels(page,selector){return page.$eval(selector,c=>{const p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let count=0,maxAlpha=0;for(let i=3;i<p.length;i+=4){if(p[i])count++;maxAlpha=Math.max(maxAlpha,p[i]);}return{width:c.width,height:c.height,count,maxAlpha};});}
try{
 await fs.mkdir(evidence,{recursive:true});
 await new Promise(r=>server.listen(Number(process.env.MOMO_QA_PORT??0),'127.0.0.1',r));
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--disable-gpu']});
 await test('manualOnly初始即真实手绘且异步原图加载后保持',async()=>{const{page,errors}=await fixture(true);try{await preview(page).waitFor({state:'visible'});const p=await pixels(page,'canvas[aria-label="手绘透明蒙版预览"]');assert.equal(p.width,80);assert.equal(p.height,64);assert.equal(p.count,0);assert.deepEqual(errors,[]);return{initial:p,nativeCalls:await page.evaluate(()=>window.__nativeCalls)};}finally{await page.close();}});
 await test('manualOnly没有标记自动初稿或下载操作',async()=>{const{page,errors}=await fixture(true);try{for(const name of ['标记精修','按标记精修','生成初稿'])assert.equal(await page.getByRole('button',{name,exact:true}).count(),0,`不应显示${name}`);assert.equal(await page.locator('summary').filter({hasText:'自动初稿'}).count(),0);assert.doesNotMatch(await page.getByRole('dialog').innerText(),/U2Net|下载|自动初稿/);assert.equal(await page.evaluate(()=>window.__nativeCalls),0);assert.deepEqual(errors,[]);}finally{await page.close();}});
 await test('真实指针描画Alpha并保存原尺度PNG且不恢复原透明像素',async()=>{const{page,errors}=await fixture(true);try{await preview(page).waitFor({state:'visible'});const mark=page.getByRole('dialog').locator('canvas:not([aria-label])').first();const b=await mark.boundingBox();assert.ok(b?.width>0);const draw=async(x1,y1,x2,y2)=>{await page.mouse.move(b.x+b.width*x1,b.y+b.height*y1);await page.mouse.down();await page.mouse.move(b.x+b.width*x2,b.y+b.height*y2,{steps:8});await page.mouse.up();};await draw(.82,.5,.92,.5);const transparent=await pixels(page,'canvas[aria-label="手绘透明蒙版预览"]');assert.equal(transparent.count,0,'原图透明区不能被恢复');await draw(.2,.5,.4,.5);const painted=await pixels(page,'canvas[aria-label="手绘透明蒙版预览"]');assert.ok(painted.count>10,'真实绘制必须改变Alpha');assert.equal(painted.maxAlpha,128,'恢复上限是源Alpha而非255');await page.getByRole('button',{name:'应用蒙版',exact:true}).click();await page.waitForFunction(()=>!!window.__saved);const saved=await page.evaluate(async()=>{const image=new Image();image.src=window.__saved;await image.decode();const c=document.createElement('canvas');c.width=image.naturalWidth;c.height=image.naturalHeight;const ctx=c.getContext('2d');ctx.drawImage(image,0,0);const p=ctx.getImageData(0,0,c.width,c.height).data;let count=0,maxAlpha=0;for(let i=3;i<p.length;i+=4){if(p[i])count++;maxAlpha=Math.max(maxAlpha,p[i]);}return{width:c.width,height:c.height,count,maxAlpha,nativeCalls:window.__nativeCalls,closed:window.__closed};});assert.equal(saved.width,80);assert.equal(saved.height,64);assert.equal(saved.count,painted.count);assert.equal(saved.maxAlpha,128);assert.equal(saved.nativeCalls,0);assert.equal(saved.closed,1);assert.deepEqual(errors,[]);await fs.writeFile(path.join(evidence,'painted-mask.png'),Buffer.from((await page.evaluate(()=>window.__saved)).split(',')[1],'base64'));await page.getByRole('dialog').screenshot({path:path.join(evidence,'painted-editor.png')});return{transparent,painted,saved};}finally{await page.close();}});
 await test('未传manualOnly的旧调用仍保留标记及自动初稿控件',async()=>{const{page,errors}=await fixture(null);try{await page.getByRole('button',{name:'标记精修',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'标记精修',exact:true}).getAttribute('aria-pressed'),'true');assert.equal(await page.getByRole('button',{name:'按标记精修',exact:true}).count(),1);await page.locator('summary').filter({hasText:'自动初稿'}).click();assert.equal(await page.getByRole('button',{name:'生成初稿',exact:true}).count(),1);assert.equal(await page.evaluate(()=>window.__nativeCalls),0);assert.deepEqual(errors,[]);}finally{await page.close();}});
}finally{
 await browser?.close();await new Promise(r=>server.close(r));await fs.mkdir(evidence,{recursive:true});await fs.writeFile(path.join(evidence,'results.json'),JSON.stringify({sourceFile,testedSourceFile,sourceSha256,headless:true,nativeBoundaryOnly:true,rows},null,2));
}
console.log(`${rows.filter(r=>r.passed).length}/${rows.length} PASS; 精细蒙版源码SHA ${sourceSha256}`);process.exitCode=rows.every(r=>r.passed)?0:1;
