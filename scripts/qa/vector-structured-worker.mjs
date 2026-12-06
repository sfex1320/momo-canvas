/** I1 Chrome 隔离验收：实际 Vite 生产包和 Worker，无 Tauri、无应用启动。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {loadInput,requireEvidence,partSignature} from '../test-vector-structured-parity.mjs';
import {out,root} from '../vector-structured-test-utils.mjs';
const {build,preview}=await import('vite');
const {chromium}=createRequire('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/placeholder.js')('playwright');
await requireEvidence();const name='画板 1',input=await loadInput(name),node=JSON.parse(await fs.readFile(path.join(out,`${name}-result.json`),'utf8'));
const temp=path.resolve('work/build-cache/tmp/structured-worker');await fs.mkdir(temp,{recursive:true});
const encoded={png:(await fs.readFile(path.resolve('转矢量测试',name+'.png'))).toString('base64'),masks:input.masks.map(m=>({...m,mask:Buffer.from(m.mask).toString('base64')})),options:input.options,structureCorrections:input.structureCorrections};
await fs.writeFile(path.join(temp,'input.json'),JSON.stringify(encoded));
await fs.writeFile(path.join(temp,'decoder.ts'),`import {createOffscreenRasterBackend} from '/src/core/vectorRebuild/structured/backend';
self.onmessage=async({data})=>{try{const result=await createOffscreenRasterBackend().decode(data);self.postMessage({result},[result.rgba.buffer]);}catch(error){self.postMessage({error:String(error)});}};`);
await fs.writeFile(path.join(temp,'index.html'),`<!doctype html><meta charset="utf-8"><title>结构化重绘 Worker 隔离检查</title><script type="module" src="./harness.ts"></script>`);
await fs.writeFile(path.join(temp,'harness.ts'),`import {startStructuredRedraw} from '/src/core/vectorRebuild/structured/client';
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
window.ready=true;window.run=async encoded=>{
 const decoder=new Worker(new URL('./decoder.ts',import.meta.url),{type:'module'});
 const image=await new Promise((resolve,reject)=>{decoder.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.result);decoder.onerror=reject;decoder.postMessage(bytes(encoded.png));}).finally(()=>decoder.terminate());
 const input={...image,masks:encoded.masks.map(m=>({...m,mask:bytes(m.mask)})),options:encoded.options,structureCorrections:encoded.structureCorrections};
 const progress=[],start=performance.now(),job=startStructuredRedraw(input,{onProgress:p=>progress.push(p)});
 const result=await job.promise;return {result,progress,wallMs:performance.now()-start,decode:{width:image.width,height:image.height},tauri:!!window.__TAURI_INTERNALS__};
};
window.checkContract=async()=>{
 const input={width:8,height:8,rgba:new Uint8ClampedArray(256).fill(255)};
 const bad=await startStructuredRedraw({...input,options:{tolerance:3}}).promise.then(()=>'',e=>e.message);
 const control=new AbortController();const job=startStructuredRedraw(input,{signal:control.signal});control.abort();const cancelled=await job.promise.then(()=>'',e=>e.name);
 const job2=startStructuredRedraw(input);job2.cancel();const explicit=await job2.promise.then(()=>'',e=>e.name);
 const abort=new AbortController();abort.abort();const pre=await startStructuredRedraw(input,{signal:abort.signal}).promise.then(()=>'',e=>e.name);
 return {bad,cancelled,explicit,pre};
};`);
// 不改主应用入口；单独编译真实封装以确保 Vite 发现并输出 Worker。
const production=path.join(out,'browser-dist');
await build({configFile:false,root,cacheDir:path.join(out,'vite-cache'),build:{outDir:production,emptyOutDir:false,rollupOptions:{input:path.join(temp,'index.html')}}});
const assets=await fs.readdir(path.join(production,'assets'));assert.ok(assets.some(n=>/^structuredWorker-.*\.js$/.test(n)),'Vite 必须实际产出核心 Worker');
const server=await preview({configFile:false,root,build:{outDir:production},preview:{host:'127.0.0.1',port:0}});
let context;
try{
 context=await chromium.launchPersistentContext(path.join(out,'chrome-profile'),{executablePath:process.env.CHROME_PATH??'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,downloadsPath:path.join(out,'downloads'),args:['--disk-cache-dir='+path.join(out,'chrome-cache')],env:process.env});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(String(e)));
 const address=server.httpServer.address();await page.goto(`http://127.0.0.1:${address.port}/work/build-cache/tmp/structured-worker/index.html`, { timeout: 120000 });await page.waitForFunction(()=>window.ready);
 const contract=await page.evaluate(()=>window.checkContract());assert.match(contract.bad,/结构化重绘失败.*容差/);for(const key of ['cancelled','explicit','pre'])assert.equal(contract[key],'AbortError');
 const browser=await page.evaluate(data=>window.run(data),encoded),result=browser.result;
 const xml=await page.evaluate(svg=>{const doc=new DOMParser().parseFromString(svg,'image/svg+xml');return {errors:doc.querySelectorAll('parsererror').length,groups:doc.querySelectorAll('g[data-part][data-z]').length,bitmap:doc.querySelectorAll('image').length};},result.svg);
 assert.deepEqual(xml,{errors:0,groups:result.parts.length,bitmap:0});
 assert.equal(browser.tauri,false);assert.deepEqual(browser.decode,{width:849,height:849});assert.deepEqual(partSignature(result),partSignature(node));
 const maeDelta=result.metrics.color.maeRGB-node.metrics.color.maeRGB;assert.ok(Math.abs(maeDelta)<=.05,`Worker MAE 差 ${maeDelta}`);
 assert.equal(result.metrics.shoelaceStrokes,node.metrics.shoelaceStrokes);assert.equal(result.plan.sourceSha256,node.plan.sourceSha256,'Worker createImageBitmap 解码像素应与 Node 同源');
 assert.deepEqual(result.plan.structureCorrections,input.structureCorrections,'Worker 保留人工校对输入');
 assert.deepEqual(new Set(browser.progress.map(p=>p.stage)),new Set(['主色','部件','几何','笔触','鞋带','层序','补全','输出']));
 assert.deepEqual(errors,[]);
 const summary={name,backend:'Chrome OffscreenCanvas / Path2D + createImageBitmap',parts:result.parts.length,anchors:result.metrics.anchors.total,shoelaces:result.metrics.shoelaceStrokes,nodeMae:node.metrics.color.maeRGB,workerMae:result.metrics.color.maeRGB,maeDelta,wallMs:browser.wallMs,timings:result.timings,nodeTimings:node.timings,contract,progress:browser.progress,assets};
 await fs.writeFile(path.join(out,'worker.json'),JSON.stringify(summary,null,2));await fs.writeFile(path.join(out,'worker-result.json'),JSON.stringify(result));console.log(JSON.stringify(summary,null,2));console.log('PASS：Chrome 生产 Worker 与 Node 结构/锚点完全一致，MAE 差≤0.05；取消与中文错误通过');
}finally{await context?.close();await new Promise(resolve=>server.httpServer.close(resolve));}
