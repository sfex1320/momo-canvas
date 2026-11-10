/** P11-W2：不抠底透明铺底、键色与真实 Worker/主线程一致性，不调用模型。 */
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {createServer} from './qa/p13-integ-vite.mjs';
const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
const dir=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/parts-nomask-fill'),origin=`http://[::1]:${process.env.MOMO_QA_PORT??1432}`;
await mkdir(dir,{recursive:true});
const checks=[],errors=[];let browser;
const server=await createServer({configFile:false,root:process.cwd(),cacheDir:join(dir,'vite-nomask'),optimizeDeps:{entries:[]},server:{watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']},host:'::1',port:Number(process.env.MOMO_QA_PORT??1432),strictPort:true,hmr:false},logLevel:'error',plugins:[{name:'nomask-test',configureServer(s){s.middlewares.use((req,res,next)=>{if(req.url!=='/__nomask_test__')return next();res.setHeader('Content-Type','text/html');res.end('<!doctype html><script type="module">import * as client from "/src/core/partsPixelClient.ts";import * as clean from "/src/core/partsClean.ts";window.px={client,clean};</script>');});}}]});
try{
 await server.listen();browser=await chromium.launch({headless:true});const page=await browser.newPage();page.setDefaultTimeout(60000);page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{window.workerResults=0;const Native=window.Worker;window.Worker=class extends Native{constructor(...args){super(...args);this.addEventListener('message',e=>{if(e.data.result)window.workerResults++;});}};});
 await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||/^(data:|blob:)/.test(r.request().url())?r.continue():r.abort());
 await page.goto(origin+'/__nomask_test__');await page.waitForFunction(()=>window.px);
 checks.push(...await page.evaluate(async()=>{
  const {client,clean}=window.px,checks=[],assert=(v,m)=>{if(!v)throw Error(m);},same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const canvas=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return [c,c.getContext('2d')];};
  const [source,sx]=canvas(16,16);sx.fillStyle='#ff0000';sx.fillRect(4,4,8,8);sx.fillStyle='rgba(0,0,255,0.5019607843)';sx.fillRect(0,0,1,1);const raw=source.toDataURL();
  const [sheet,sh]=canvas(32,32);sh.fillStyle='#123456';sh.fillRect(0,0,32,32);sh.fillStyle='#228844';sh.fillRect(8,8,16,16);const sheetResource={src:sheet.toDataURL()},item={box:[.25,.25,.5,.5]};
  async function masked(extra={}){
   const task={type:'mask',image:{src:raw},mask:{mode:'none'},...extra},worker=await client.runPartsPixelTask(task),main=await client.runPartsPixelTask(task,{mainThread:true});
   assert(worker.png===main.png,'Worker与主线程PNG字节不同');assert(same(worker,main),'Worker与主线程诊断不同');
   const pixels=await client.runPartsPixelTask({type:'pixels',image:{src:worker.png}});return {result:worker,pixels};
  }
  for(const [extra,want] of [
   [{background:[100,150,200],sheet:sheetResource,item,assemblyBackgroundColor:'#334455'},'#6496c8'],
   [{background:'transparent',sheet:sheetResource,item,assemblyBackgroundColor:'#334455'},'#228844'],
   [{background:null,assemblyBackgroundColor:'#334455'},'#334455'],
   [{assemblyBackgroundColor:'#abc'},'#aabbcc'],
   [{assemblyBackgroundColor:'invalid'},'#ffffff'],
   [{},'#ffffff'],
  ]){
   const {result,pixels}=await masked(extra),rgb=want.slice(1).match(/../g).map(v=>parseInt(v,16));
   assert(result.fillColor===want,'铺底优先级错误：'+JSON.stringify({extra,want,result}));
   assert(result.notice?.includes(want)&&result.notice.includes('补满透明区域'),'铺底提示缺失');
   assert(result.maskHint===undefined,'不抠底仍出现满屏提示');
   assert(pixels.data.every((v,i)=>i%4!==3||v===255),'透明区域未变为不透明');
   assert(same([...pixels.data.slice((15*16+15)*4,(15*16+15)*4+4)],[...rgb,255]),'透明像素未使用底色');
   assert(same([...pixels.data.slice((6*16+6)*4,(6*16+6)*4+4)],[255,0,0,255]),'不透明前景被改变');
   if(want==='#6496c8')assert(same([...pixels.data.slice(0,4)],[50,75,228,255]),'半透明边缘未按Alpha合成');
  }checks.push('总稿底色→裁片边色→组装背景→白色；全透明/半透明铺底与不透明前景保真');
  const [emptySheet]=canvas(32,32),empty=await masked({sheet:{src:emptySheet.toDataURL()},item,assemblyBackgroundColor:'#334455'});
  assert(empty.result.fillColor==='#334455','无边色证据未回退组装背景');checks.push('透明裁片不把隐藏RGB当作底色');
  const [opaque,ox]=canvas(16,16);ox.fillStyle='#ddeeaa';ox.fillRect(0,0,16,16);const op=await masked({image:{src:opaque.toDataURL()},background:[100,150,200]});
  assert(!op.result.fillColor&&!op.result.notice,'不透明原图不应宣称已铺底');assert(op.result.maskHint===undefined,'不透明none不应提示full-bleed');assert(same([...op.pixels.data.slice(0,4)],[221,238,170,255]),'none改动不透明原图');checks.push('不透明none保留原RGBA，不产生铺底提示或满屏提示');
  const pixels=(w,h,rgba)=>{const data=new Uint8ClampedArray(w*h*4);for(let p=0;p<data.length;p+=4)data.set(rgba,p);return {data,width:w,height:h};},paint=(a,x,y,w,h,c)=>{for(let v=y;v<y+h;v++)for(let u=x;u<x+w;u++)a.data.set(c,(v*a.width+u)*4);};
  const keyed=pixels(80,80,[0,255,0,255]);paint(keyed,0,0,80,16,[255,255,255,255]);paint(keyed,0,64,80,16,[255,255,255,255]);paint(keyed,20,20,40,40,[40,80,130,255]);
  const before=keyed.data.slice(),kr=clean.cleanPartPixels(keyed,undefined,[0,255,0]);
  assert(kr.data[(40*80)*4+3]===0,'显式键色未替代边缘众数');assert(kr.data[3]===255&&kr.data[(40*80+40)*4+3]===255,'键色抠除破坏非键色前景');assert(keyed.data.every((v,i)=>v===before[i]),'键色纯函数修改输入');checks.push('显式键色清除真实键色并保留非键色前景');
  const [kc,kx]=canvas(80,80);kx.putImageData(new ImageData(keyed.data,80,80),0,0);const keyedTask={type:'mask',image:{src:kc.toDataURL()},mask:{mode:'auto'},keyColor:[0,255,0]};
  const kw=await client.runPartsPixelTask(keyedTask),km=await client.runPartsPixelTask(keyedTask,{mainThread:true});assert(kw.png===km.png&&same(kw,km),'键色Worker/主线程结果不同');const kp=await client.runPartsPixelTask({type:'pixels',image:{src:kw.png}});assert(kp.data[(40*80)*4+3]===0&&kp.data[3]===255,'mask任务未传键色');checks.push('auto任务键色实际传递，Worker/主线程PNG逐字节一致');
  // 宽键色通道连入内部，原总稿核心仍必须完整保留。
  const reference=pixels(96,76,[255,255,255,255]);paint(reference,8,8,80,60,[100,130,160,255]);const hd=pixels(400,320,[0,255,0,255]);paint(hd,40,40,320,240,[40,80,130,255]);paint(hd,56,56,288,208,[0,255,0,255]);paint(hd,120,40,160,16,[0,255,0,255]);
  const protectedResult=clean.cleanPartPixels(hd,{...reference,background:[255,255,255]},[0,255,0]);assert(protectedResult.usedReference,'键色丢失总稿轮廓');assert(protectedResult.data[3]===0,'外部键色未清除');assert(protectedResult.data[(160*400+200)*4+3]===255,'显式键色击穿核心保护');checks.push('显式键色仍保护总稿核心，宽通道不挖空内部');
  sx.clearRect(0,0,1,1);const alphaSrc=source.toDataURL(),original=await client.runPartsPixelTask({type:'pixels',image:{src:alphaSrc}});const automatic=await client.runPartsPixelTask({type:'mask',image:{src:alphaSrc},mask:{mode:'auto'}}),ap=await client.runPartsPixelTask({type:'pixels',image:{src:automatic.png}});
  assert(ap.data.every((v,i)=>v===original.data[i]),'已有透明auto路径被改变');checks.push('已有透明auto路径保持原RGBA');
  const [palette,pc]=canvas(128,128);pc.fillStyle='#ffffff';pc.fillRect(0,0,128,128);pc.fillStyle='#123456';pc.fillRect(32,32,64,64);pc.fillStyle='#00ff00';pc.fillRect(48,48,8,8);
  const cropTask={type:'crop',sheet:{src:palette.toDataURL()},box:[0,0,1,1]},cw=await client.runPartsPixelTask(cropTask),cm=await client.runPartsPixelTask(cropTask,{mainThread:true});
  assert(cw.png===cm.png&&same(cw,cm),'裁片主色Worker/主线程不同');assert(same(cw.colors,[[18,52,86],[0,255,0]]),'裁片主色未排除均匀总稿背景');
  pc.clearRect(0,0,128,128);pc.fillStyle='#123456';pc.fillRect(32,32,64,64);const transparentPalette=await client.runPartsPixelTask({type:'crop',sheet:{src:palette.toDataURL()},box:[0,0,1,1]});assert(same(transparentPalette.colors,[[18,52,86]]),'透明像素进入裁片主色');checks.push('裁片主色排除均匀背景和透明像素，按占比返回且两条执行路径一致');
  assert(window.workerResults>0,'没有经过真实module Worker');client.releasePartsPixelWorkers();return checks;
 }));
 assert.deepEqual(errors,[]);
}catch(e){errors.push(e.stack);process.exitCode=1;}finally{if(browser)await browser.close();await server.close();await writeFile(join(dir,'nomask-fill.json'),JSON.stringify({checks,errors},null,2));console.log(JSON.stringify({checks,errors},null,2));}
