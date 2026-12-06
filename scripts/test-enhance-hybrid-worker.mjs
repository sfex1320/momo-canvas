/** P18-W11：从正式构建中取独立 Worker，真实浏览器执行分区/合成/取消；无服务器与付费调用。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
const root=process.cwd(),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p18-w11/worker');
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/enhance-hybrid-worker'),dist=resolve(process.env.MOMO_QA_DIST??'work/build-cache/p18-w11fix/dist');
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
await fs.mkdir(cache,{recursive:true});await fs.mkdir(evidence,{recursive:true});
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const {chromium}=require(join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const checks=[],errors=[];let browser;
async function test(name,fn){try{await fn();checks.push({name,exitCode:0});console.log('通过：'+name);}catch(e){checks.push({name,exitCode:1,error:e.stack});console.error('失败：'+name+' / '+e.message);}}
try{
  let workerFile;
  for(const file of await fs.readdir(join(dist,'assets')).catch(error=>{if(error.code!=='ENOENT')throw error;throw Error('缺少生产构建产物：'+join(dist,'assets')+'；请在主仓完成前端生产构建，并用 MOMO_QA_DIST 指向该 dist。本项未执行 Worker 验收，按失败退出（1），不自动构建。');})){if(!file.endsWith('.js'))continue;const s=await fs.readFile(join(dist,'assets',file),'utf8');
    const m=s.match(/new Worker\(new URL\("([^"]*enhanceHybrid-[^"/]+\.js)"\s*,\s*import\.meta\.url\)/);
    if(m){workerFile=m[1].split('/').at(-1);break;}
  }
  assert.ok(workerFile,'正式构建缺少独立分区 Worker，不能把依赖应用入口的主分块当作 Worker');
  const workerSource=await fs.readFile(join(dist,'assets',workerFile),'utf8');
  const api=await build({stdin:{contents:"export * from './src/core/enhanceHybrid';",resolveDir:root},bundle:true,write:false,format:'esm',platform:'browser',logLevel:'silent'});
  browser=await chromium.launch({headless:true});const page=await browser.newPage();page.on('pageerror',e=>errors.push(e.message));
  // 使用普通本地源；about:blank 的 opaque origin 会拒绝模块 Blob Worker，不能当产品错误。
  await page.route('http://127.0.0.1:1737/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><title>分区像素 Worker 离线验收</title>'}));
  await page.goto('http://127.0.0.1:1737/', { timeout: 120000 });
  await page.evaluate(async({main,worker})=>{window.hybridApi=await import(URL.createObjectURL(new Blob([main],{type:'text/javascript'})));window.workerUrl=URL.createObjectURL(new Blob([worker],{type:'text/javascript'}));
    window.askWorker=task=>new Promise((resolve,reject)=>{const w=new Worker(window.workerUrl,{type:'module',name:'momo-enhance-hybrid'});const timer=setTimeout(()=>{w.terminate();reject(Error('Worker 超时'));},15000);w.onmessage=e=>{clearTimeout(timer);w.terminate();e.data.error?reject(Error(e.data.error)):resolve(e.data.result);};w.onerror=e=>{clearTimeout(timer);w.terminate();reject(Error(e.message));};w.postMessage(task);});
    window.makeImage=(width,height,fn)=>{const rgba=new Uint8ClampedArray(width*height*4);for(let y=0;y<height;y++)for(let x=0;x<width;x++)rgba.set(fn(x,y),(y*width+x)*4);return {width,height,rgba};};
  },{main:api.outputFiles[0].text,worker:`try {\n${workerSource}\n} catch (error) { self.postMessage({error: 'Worker 启动异常：'+(error.stack??String(error))}); }`});
  await test('正式构建 Worker 的原尺寸分区与纯函数完全一致',async()=>{
    const result=await page.evaluate(async()=>{const source=window.makeImage(96,64,(x,y)=>x<48?[240,230,210,255]:[40+x,220-x,120+y,255]);
      const a=window.hybridApi.segmentHybrid(source),b=await window.askWorker({kind:'segment',source});return {same:a.mask.every((v,i)=>v===b.mask[i]),a:a.flatRatio,b:b.flatRatio};});
    assert.equal(result.same,true);assert.equal(result.a,result.b);
  });
  await test('正式构建 Worker 合成、全图回评和接缝检查与纯合成一致',async()=>{
    const result=await page.evaluate(async()=>{const source=window.makeImage(32,24,()=>[120,120,120,255]),local=window.makeImage(64,48,()=>[120,120,120,255]),vector=window.makeImage(64,48,()=>[124,124,124,255]);
      const mask=new Float32Array(32*24);for(let y=0;y<24;y++)for(let x=0;x<32;x++)mask[y*32+x]=Math.max(0,Math.min(1,(x-8)/12));
      const segmentation={width:32,height:24,mask,flatRatio:.5,continuousRatio:.5,elapsedMs:0};
      const actual=await window.askWorker({kind:'compose',source,local,vector,segmentation}),expected=window.hybridApi.composeHybrid(source,local,vector,mask);
      const artifacts=window.hybridApi.measureHybridArtifacts(expected,local,segmentation);
      return {same:actual.pixels.rgba.every((v,i)=>v===expected.rgba[i]),metrics:actual.metrics,artifacts};});
    assert.equal(result.same,true);assert.ok(result.metrics.fidelity.maeRGB<=4);assert.ok(result.metrics.seam.samples>0);assert.ok(result.metrics.seam.maxExcess<=1);assert.deepEqual(result.metrics.artifacts,result.artifacts);
  });
  await test('主流程使用独立 Worker，低平面占比采用原本地结果',async()=>{
    const result=await page.evaluate(async()=>{let seed=71,calls=0;const source=window.makeImage(96,64,()=>{const c=[];for(let k=0;k<3;k++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;c.push(seed>>>24);}return [...c,255];});
      const result=await window.hybridApi.hybridUpscale(source,source,{}, {createPixelWorker:()=>{calls++;return new Worker(window.workerUrl,{type:'module',name:'momo-enhance-hybrid'});}});return {calls,usedLocal:result.usedLocal,same:result.pixels===source,report:result.report};});
    assert.equal(result.calls,1);assert.equal(result.usedLocal,true);assert.equal(result.same,true);assert.match(result.report,/平面区不足 5%/);
  });
  await test('主流程中止时终止真实 Worker，不把取消标记为本地退回',async()=>{
    const name=await page.evaluate(async()=>{const source=window.makeImage(512,512,()=>[120,120,120,255]),ctrl=new AbortController();const pending=window.hybridApi.hybridUpscale(source,source,{}, {signal:ctrl.signal,createPixelWorker:()=>new Worker(window.workerUrl,{type:'module',name:'momo-enhance-hybrid'})});ctrl.abort();try{await pending;return '未取消';}catch(e){return e.name;}});
    assert.equal(name,'AbortError');
  });
  await test('真实 Worker 无页面启动异常',()=>assert.deepEqual(errors,[]));
  await fs.writeFile(join(evidence,'worker-asset.json'),JSON.stringify({workerFile,bytes:Buffer.byteLength(workerSource),source:'正式 Vite 构建产物；Worker 通过 Blob 启动，不启动 MOMO'},null,2));
}catch(e){checks.push({name:'初始化',exitCode:1,error:e.stack});console.error(e.stack);}
finally{await browser?.close();await fs.writeFile(join(evidence,'summary.json'),JSON.stringify({checks,errors,realPaidRequests:0,realRustRuns:0,noListen:true},null,2));process.exitCode=checks.some(c=>c.exitCode)?1:0;}
