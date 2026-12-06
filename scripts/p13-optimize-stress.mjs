/** 额外600轮廓压力复现；正式Worker仅展开既有错误栈，不改算法/超时，不启动MOMO。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {createRequire} from 'node:module';
const taskCache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p13-optfix/stress');await fs.mkdir(taskCache,{recursive:true});for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=taskCache;process.env.MOMO_QA_CACHE=taskCache;
const {build,out}=await import('./vector-structured-test-utils.mjs');
const root=process.cwd(),dist=path.resolve(process.env.MOMO_QA_DIST??'work/build-cache/p13-optfix/dist'),tmp=path.join(out,'fx1-chrome');
await fs.mkdir(tmp,{recursive:true});
const workers=(await fs.readdir(path.join(dist,'assets'))).filter(n=>/^structuredWorker-.*\.js$/.test(n));
assert.equal(workers.length,1,'先运行 pnpm build，必须使用当前正式产物');
const bundle=await build({stdin:{contents:"export {StructuredRefitSessions,createReplay} from './src/core/vectorRebuild/structured/refit';export {compactStructuredResult} from './src/core/vectorRebuild/structuredCandidate';export {createOffscreenRasterBackend} from './src/core/vectorRebuild/structured/backend';",resolveDir:root},bundle:true,write:false,format:'esm',platform:'browser'});
const server=http.createServer(async(req,res)=>{
 try{
  if(req.url==='/fx1.html'){res.setHeader('content-type','text/html');res.end('<meta charset="utf-8"><title>FX1 隔离测试</title>');return;}
  if(req.url==='/helper.js'){res.setHeader('content-type','text/javascript');res.end(bundle.outputFiles[0].text);return;}
  const file=path.resolve(dist,'.'+decodeURIComponent(req.url));
  if(!file.startsWith(dist+path.sep)){res.writeHead(404);res.end();return;}
  res.setHeader('content-type',file.endsWith('.js')?'text/javascript':'application/octet-stream');let body=await fs.readFile(file);if(path.basename(file)===workers[0]){const code=body.toString('utf8'),anchor=':"请检查输入像素与浏览器离屏画布支持"';assert.ok(code.includes(anchor),'必须只替换现有错误脱敏分支');const at=code.indexOf(anchor),match=/catch\(([\w$]+)\)\{[^{}]*$/.exec(code.slice(Math.max(0,at-500),at));assert.ok(match,'必须识别原catch变量');body=Buffer.from(code.replace(anchor,':String('+match[1]+'?.stack??'+match[1]+')'));}res.end(body);
 }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(Number(process.env.MOMO_QA_PORT??1477),'127.0.0.1',r));
const {chromium}=createRequire(path.resolve(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','placeholder.js'))('playwright');
let context;
try{
 context=await chromium.launchPersistentContext(path.join(tmp,'profile'),{headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',env:process.env,args:['--disk-cache-dir='+path.join(tmp,'cache')],downloadsPath:path.join(tmp,'downloads')});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto(`http://127.0.0.1:${server.address().port}/fx1.html`, { timeout: 120000 });
 const results=[];
 for(const transparent of (process.argv.includes('--transparent-only')?[true]:[false,true])){results.push(await page.evaluate(async ({workerFile,transparent})=>{
  const api=await import('/helper.js'),backend=api.createOffscreenRasterBackend();
  const width=256,height=192,rgba=new Uint8ClampedArray(width*height*4),mask=new Uint8Array(width*height);if(!transparent)rgba.fill(255);
  for(let n=0;n<600;n++){const left=6+n%30*8,top=6+Math.floor(n/30)*8;for(let y=top;y<top+5;y++)for(let x=left;x<left+5;x++){const i=y*width+x;mask[i]=1;rgba[i*4]=rgba[i*4+1]=rgba[i*4+2]=0;rgba[i*4+3]=255;if(transparent&&x>left+1&&x<left+4&&y>top+1&&y<top+4)rgba.set([10,120,220,255],i*4);}}
  const input={width,height,rgba,masks:[{label:'text',score:.99,bbox:[0,0,width,height],mask}],options:{tolerance:1}};
  const worker=new Worker('/assets/'+workerFile,{type:'module'});
  const progress=[];
  const call=request=>new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('正式 Worker 测试超时')),90000);
   worker.onerror=e=>{clearTimeout(timer);reject(Error(e.message));};
   worker.onmessage=({data})=>{if(data.type==='progress'){if(request.type==='refitParts'&&data.progress.stage==='几何')progress.push(data.progress);return;}clearTimeout(timer);data.type==='error'?reject(Error(data.error)):resolve(data.result);};
   worker.postMessage(request);
  });
  try{
   const result=await call({type:'run',candidateId:'fx1',input}),serial=new api.StructuredRefitSessions(),expected=await serial.run('serial',input,backend);
   if(JSON.stringify(result.plan.parts)!==JSON.stringify(expected.plan.parts)||result.svg!==expected.svg)throw Error('正式并行结果与串行逐字段不一致');
   if(result.optimization?.failure)throw Error('正式 Worker 优化异常降级：'+result.optimization.failure);
   const candidate=api.compactStructuredResult(result,1);candidate.replay=await api.createReplay(result,input.masks);
   const adjustments=Object.fromEntries(candidate.parts.map(p=>[p.id,{tolerance:2,smoothing:75}]));
   const refit=await call({type:'refitParts',candidateId:'fx1',candidate,adjustments}),serialRefit=await serial.refit('serial',candidate,adjustments,backend);
   if(refit.svg!==serialRefit.svg||JSON.stringify(refit.candidate)!==JSON.stringify(serialRefit.candidate))throw Error('正式 M1 与串行逐字段不一致');
   if(progress.length<3||progress.some((p,i)=>p.completed!==i)||progress.at(-1).completed!==progress[0].total)throw Error('正式并行 Worker 必须逐轮廓上报完整进度');
   return {workerFile,transparent,run:result.timings.parallelFit,refit:refit.notes.parallelFit,parts:result.parts.length,paths:result.plan.parts.reduce((n,p)=>n+p.paths.length,0),optimization:{before:result.optimization?.before,after:result.optimization?.after,attempts:result.optimization?.attempts},interiorPaths:result.plan.parts.flatMap(p=>p.paths).filter(p=>p.description==='透明内区底色承托').length,byteEqual:true};
  }finally{worker.terminate();}
 },{workerFile:workers[0],transparent}));console.log('600轮廓阶段结果',JSON.stringify(results.at(-1)));await fs.writeFile(path.join(tmp,'partial.json'),JSON.stringify(results,null,2));}
 assert.deepEqual(errors,[]);for(const result of results){assert.equal(result.run.mode,'parallel');assert.equal(result.refit.mode,'parallel');if(result.transparent)assert.ok(result.interiorPaths>0,'正式并行必须实际覆盖透明内区承托');}
 await fs.writeFile(path.join(tmp,'result.json'),JSON.stringify(results,null,2));console.log('PASS：Chrome 正式打包 Worker、非透明/透明内区承托、run/M1 mode=parallel、完整几何与串行一致',JSON.stringify(results));
}finally{await context?.close();await new Promise(r=>server.close(r));}
