/** P10c1：真实 module Worker 与主线程逐字节、缓存、取消及兼容回退。 */
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {createServer} from './qa/p13-integ-vite.mjs';
assert.ok(existsSync('src/core/partsPixelWorker.ts'),'缺少拆件像素 Worker');
assert.ok(existsSync('src/core/partsPixelClient.ts'),'缺少拆件像素 Client');
const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
const dir=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-parts-pixel-worker"),cache=resolve(process.env.TEMP??'work/build-cache/p10c1'),port=Number(process.env.MOMO_QA_PORT??1433),origin=`http://[::1]:${port}`;
await mkdir(dir,{recursive:true});const checks=[],errors=[];let browser;
const server=await createServer({configFile:false,root:process.cwd(),cacheDir:join(cache,'vite-worker'),optimizeDeps:{entries:[]},server:{watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']},host:'::1',port,strictPort:true,hmr:false},logLevel:'error',plugins:[{name:'pixel-test',configureServer(s){s.middlewares.use((req,res,next)=>{if(req.url!=='/__pixel_test__')return next();res.setHeader('Content-Type','text/html');res.end('<!doctype html><script type="module">import * as client from "/src/core/partsPixelClient.ts";import * as mask from "/src/core/partsMask.ts";window.px={client,mask};</script>');});}}]});
try{
 await server.listen();browser=await chromium.launch({headless:true});const page=await browser.newPage();page.setDefaultTimeout(60000);page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{window.workerEvents=[];window.workerMessages=[];const Native=window.Worker;window.Worker=class extends Native{constructor(...args){super(...args);window.workerEvents.push('created');this.addEventListener('message',e=>window.workerEvents.push(e.data.error?'error: '+e.data.error:'result'));this.addEventListener('error',e=>window.workerEvents.push('crash: '+e.message));}postMessage(message,transfer){if(message.task)window.workerMessages.push({type:message.task.type,key:message.task.sheet?.key,bytes:message.task.sheet?.bytes?.byteLength,encodedSource:['sheet','image','repaired','maskImage'].some(k=>message.task[k]?.src?.startsWith('data:')&&message.task[k].src.length>6),transfer:transfer?.length??0});super.postMessage(message,transfer);}terminate(){window.workerEvents.push('terminated');super.terminate();}};});
 await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||/^(data:|blob:)/.test(r.request().url())?r.continue():r.abort());
 await page.goto(origin+'/__pixel_test__');await page.waitForFunction(()=>window.px);
 const result=await page.evaluate(async()=>{
  const {client,mask}=window.px,checks=[],assert=(v,m)=>{if(!v)throw Error(m);};
  const c=document.createElement('canvas');c.width=320;c.height=240;const x=c.getContext('2d');x.fillStyle='#f9e2bd';x.fillRect(0,0,c.width,c.height);x.fillStyle='#247746';x.fillRect(45,25,170,170);x.fillStyle='#78ad9d';x.fillRect(225,60,40,80);const opaque=c.toDataURL();x.clearRect(0,0,30,c.height);x.fillStyle='rgba(19,47,79,.45)';x.fillRect(280,20,20,60);const transparent=c.toDataURL();
  const source={src:opaque,key:'sheet'},image={src:transparent},item={box:[.05,.02,.85,.9]},background=[249,226,189];
  for(const task of [
   {type:'pixels',image},{type:'detect',sheet:source},{type:'crop',sheet:source,box:item.box},
   {type:'inspect',image,background},{type:'bounds',image},{type:'references',sheet:source,items:[item]},
   ...['auto','none','rect','roundRect','ellipse','circle'].map(mode=>({type:'mask',sheet:source,image,item,mask:{mode,inset:4,radius:23,feather:3},background})),
   {type:'textScan',image},{type:'textComposite',image,repaired:{src:opaque},maskImage:{src:opaque}},
  ]){
   const worker=await client.runPartsPixelTask(task),main=await client.runPartsPixelTask(task,{mainThread:true});
   if(worker.png){const a=await client.runPartsPixelTask({type:'pixels',image:{src:worker.png}}),b=await client.runPartsPixelTask({type:'pixels',image:{src:main.png}},{mainThread:true});assert(a.data.length===b.data.length&&a.data.every((v,i)=>v===b.data[i]),task.type+' PNG像素不一致');delete worker.png;delete main.png;}
   assert(JSON.stringify(worker)===JSON.stringify(main),task.type+' 路径不一致');
  }checks.push('检测、裁片、六种蒙版、检查、Alpha/参考框和文字扫描/合成逐字节一致');
  const expected=mask.shapeMaskPixels(x.getImageData(0,0,c.width,c.height),{mode:'ellipse',inset:2,feather:3});
  const a=await client.runPartsPixelTask({type:'mask',image,mask:{mode:'ellipse',inset:2,feather:3}}),p=await client.runPartsPixelTask({type:'pixels',image:{src:a.png}});
  assert(p.data.every((v,i)=>i%4===3?Math.abs(v-expected.data[i])<=1:true),'形状蒙版偏离纯函数');checks.push('Worker复用原始形状纯函数');
  assert(window.workerEvents.includes('result'),'未经过真实Worker：'+JSON.stringify(window.workerEvents));checks.push('实际经过 module Worker');
  client.releasePartsPixelWorkers();window.workerMessages=[];const sheet={src:opaque};for(let n=0;n<3;n++)await client.runPartsPixelTask({type:'detect',sheet});
  assert(window.workerMessages.filter(m=>m.type==='detect'&&m.bytes).length===1,'同总稿重复取字节/解码');assert(window.workerMessages[0].transfer===1,'原图字节未使用transferable');assert(!window.workerMessages.some(m=>m.encodedSource),'传输字节时不应再复制大dataURL');
  await client.runPartsPixelTask({type:'detect',sheet:{src:transparent}});x.fillStyle='#159871';x.fillRect(0,0,320,240);const third=x.canvas.toDataURL();await client.runPartsPixelTask({type:'detect',sheet:{src:third}});
  const before=window.workerMessages.length;await client.runPartsPixelTask({type:'detect',sheet});assert(window.workerMessages[before].bytes>0,'第三总稿没有淘汰LRU');checks.push('同批总稿仅传/解码一次；两图LRU淘汰后重新加载，字节使用transferable');
  // 高清读取不能污染总稿缓存；同一输入的像素返回也不能转移掉缓存自身的缓冲。
  const cached={src:transparent,key:'pixel-cache'};const once=await client.runPartsPixelTask({type:'pixels',image:cached}),twice=await client.runPartsPixelTask({type:'pixels',image:cached});assert(once.data.every((v,i)=>v===twice.data[i]),'像素回传转移了缓存所有权');checks.push('像素回传后缓存仍完整');
  const controller=new AbortController();controller.abort();let aborted=false;try{await client.runPartsPixelTask({type:'detect',sheet:source},{signal:controller.signal});}catch(e){aborted=e.name==='AbortError';}assert(aborted,'预取消未拒绝');
  const big=document.createElement('canvas');big.width=3840;big.height=2160;const bx=big.getContext('2d');bx.fillRect(100,100,3000,1800);const large=big.toDataURL();big.width=big.height=1;
  const running=new AbortController(),pending=client.runPartsPixelTask({type:'detect',sheet:{src:large,key:'large'}},{signal:running.signal});setTimeout(()=>running.abort(),10);aborted=false;try{await pending;}catch(e){aborted=e.name==='AbortError';}assert(aborted,'运行中取消未拒绝');await client.runPartsPixelTask({type:'inspect',image});checks.push('预取消和在途取消拒绝，取消后仍可继续处理');
  client.releasePartsPixelWorkers();window.workerEvents=[];const p1=client.runPartsPixelTask({type:'detect',sheet:{src:large,key:'concurrent-1'}}),p2=client.runPartsPixelTask({type:'detect',sheet:{src:large,key:'concurrent-2'}}),queued=new AbortController(),p3=client.runPartsPixelTask({type:'detect',sheet:{src:large,key:'queued'}},{signal:queued.signal});queued.abort();aborted=false;try{await p3;}catch(e){aborted=e.name==='AbortError';}assert(aborted,'排队取消未拒绝');await Promise.all([p1,p2]);assert(window.workerEvents.filter(e=>e==='created').length<=Math.min(2,navigator.hardwareConcurrency-1),'Worker超出池上限');assert(!window.workerMessages.some(m=>m.key==='queued'),'已取消排队任务仍被提交');checks.push('有界并发池，排队取消清除待办且不影响其他任务');
  const old=window.Worker;client.releasePartsPixelWorkers();window.Worker=undefined;const fallback=await client.runPartsPixelTask({type:'pixels',image});window.Worker=old;const direct=await client.runPartsPixelTask({type:'pixels',image},{mainThread:true});assert(fallback.data.every((v,i)=>v===direct.data[i]),'无Worker回退不一致');
  const offscreen=window.OffscreenCanvas;window.OffscreenCanvas=undefined;const noCanvas=await client.runPartsPixelTask({type:'pixels',image});window.OffscreenCanvas=offscreen;assert(noCanvas.data.every((v,i)=>v===direct.data[i]),'无OffscreenCanvas回退不一致');checks.push('Worker/OffscreenCanvas不可用时主线程逐字节回退');
  for(const mainThread of [false,true]){let error='';try{await client.runPartsPixelTask({type:'bounds',image:{src:'data:image/png;base64,broken'}},{mainThread});}catch(e){error=e.message;}assert(/读取图片失败/.test(error),'解码错误丢失中文上下文');}
  client.releasePartsPixelWorkers();return checks;
 });checks.push(...result);assert.deepEqual(errors,[]);
 await page.clock.install();await page.evaluate(async()=>{const src=document.createElement('canvas').toDataURL();window.px.releaseSheet=window.px.client.retainPartsPixelSheet(src);await window.px.client.runPartsPixelTask({type:'detect',sheet:{src}});window.workerEvents=[];});await page.clock.fastForward(16_000);assert.equal(await page.evaluate(()=>window.workerEvents.includes('terminated')),false,'批次持有期间不应回收总稿');await page.evaluate(()=>window.px.releaseSheet());await page.clock.fastForward(16_000);assert.ok(await page.evaluate(()=>window.workerEvents.includes('terminated')),'空闲Worker未回收');checks.push('批次等待保留总稿；结束后空闲15秒回收Worker');
}catch(e){errors.push(e.stack);process.exitCode=1;}finally{if(browser)await browser.close();await server.close();await writeFile(join(dir,'pixel-worker.json'),JSON.stringify({checks,errors},null,2));console.log(JSON.stringify({checks,errors},null,2));}
