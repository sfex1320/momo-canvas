/** T7：冻结算法快照，串行测量 Node 与真实浏览器嵌套 Worker；临时产物仅写 G 盘。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import v8 from 'node:v8';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import inspector from 'node:inspector';
import {build,backend} from '../vector-structured-test-utils.mjs';
const phase=process.argv[2]??'after',root=process.cwd(),cache=path.resolve('work/build-cache/structured-perf',phase),evidence=path.resolve(process.env.STRUCTURED_PERF_EVIDENCE??'docs/qa/structured-perf-20261102');
await fs.mkdir(cache,{recursive:true});await fs.mkdir(evidence,{recursive:true});
const only=process.argv.find(v=>v.startsWith('--only='))?.slice(7);
const files=['duck-2880','画板 1','画板 2','画板 3'].filter(name=>!only||only.split(',').includes(name)).map(name=>({name,file:path.resolve(name==='duck-2880'?'work/build-cache/vector-samples/duck-2880.png':`转矢量测试/${name}.png`)}));
const exports="export * from './src/core/vectorRebuild/structured/refit';export * from './src/core/vectorRebuild/structuredCandidate';export * from './src/core/vectorRebuild/structured/backend';";
const workerPlugin={name:'固定轮廓线程地址',setup(b){b.onLoad({filter:/parallelFit\.ts$/},async a=>({contents:(await fs.readFile(a.path,'utf8')).replace("new URL('./refitGeometryWorker.ts',import.meta.url)","new URL('/geometry-worker.js',globalThis.location.href)"),loader:'ts'}));}};
if(!process.argv.includes('--reuse')){
 for(const [name,options] of [
  ['node.mjs',{stdin:{contents:exports,resolveDir:root},platform:'node'}],
  ['api.js',{stdin:{contents:exports,resolveDir:root},platform:'browser'}],
  ['worker.js',{entryPoints:['src/core/vectorRebuild/structured/structuredWorker.ts'],platform:'browser',plugins:[workerPlugin]}],
  ['geometry-worker.js',{entryPoints:['src/core/vectorRebuild/structured/refitGeometryWorker.ts'],platform:'browser'}],
 ]){const r=await build({...options,bundle:true,write:false,format:'esm'});await fs.writeFile(path.join(cache,name),r.outputFiles[0].text);}
 const sources=Object.fromEntries(await Promise.all((await fs.readdir('src/core/vectorRebuild/structured')).filter(n=>n.endsWith('.ts')).map(async n=>[n,createHash('sha256').update(await fs.readFile('src/core/vectorRebuild/structured/'+n)).digest('hex')])));
 await fs.writeFile(path.join(cache,'sources.json'),JSON.stringify(sources,null,2));
}
if(process.argv.includes('--prepare')){console.log('已冻结',phase,cache);process.exit(0);}
const hash=x=>createHash('sha256').update(x).digest('hex');
// totalMs 是初次生成的计时，必须保留在原始数据中，但不属于质量一致性合同。
const qualityMetrics=({totalMs:_,...quality})=>quality;
assert.deepEqual(qualityMetrics({totalMs:1,coreMissing:2}),qualityMetrics({totalMs:3,coreMissing:2}));
assert.notDeepEqual(qualityMetrics({totalMs:1,coreMissing:2}),qualityMetrics({totalMs:1,coreMissing:3}));
const rows=[];let previous=os.cpus(),loads=[];
const sampler=setInterval(()=>{const current=os.cpus();let total=0,idle=0;for(let i=0;i<current.length;i++){for(const k of Object.keys(current[i].times))total+=current[i].times[k]-previous[i].times[k];idle+=current[i].times.idle-previous[i].times.idle;}previous=current;loads.push({at:new Date().toISOString(),busyPercent:100*(1-idle/total),freeMB:Math.round(os.freemem()/1048576)});},5000);sampler.unref();
async function record(mode,name,result,refit,initialMs,refitMs,part,progress,extra={}){
 const ticks=progress.filter(p=>p.stage==='几何');assert.ok(ticks.length>1);assert.deepEqual(ticks.map(p=>p.completed),Array.from({length:ticks[0].total+1},(_,i)=>i),'逐轮廓进度完整且不重复');
 if(mode==='browser-worker'&&result.plan.parts.some(p=>p.paths.length>=12))assert.equal(result.timings.parallelFit.mode,'parallel','浏览器首次生成必须实际使用轮廓子线程');
 for(const path of result.plan.parts.flatMap(p=>p.paths))for(const fit of path.subpaths??[path])if(fit.sidedDeviation)assert.ok(fit.sidedDeviation[fit.optimizer.sidePolicy==='face'?'outward':'inward']<=.3+1e-9,'单侧黑线门不放宽');
 const row={phase,mode,name,initialMs,refitMs,part,parts:result.parts.length,paths:result.plan.parts.reduce((n,p)=>n+p.paths.length,0),anchors:result.metrics.anchors.total,refitAnchors:refit.candidate.metrics.anchors,mae:result.metrics.color.maeRGB,core:result.metrics.core,refitCore:refit.candidate.metrics,refitPartMetrics:refit.candidate.refitMetrics,timings:result.timings,parallel:refit.notes?.parallelFit,geometrySha256:hash(JSON.stringify(result.plan.parts)),svgSha256:hash(result.svg),refitPartsSha256:hash(JSON.stringify(refit.candidate.parts)),refitSvgSha256:hash(refit.svg),progress,...extra};
 // 先保存完整原始行，长基准即使在断言处停止也不丢失计时与实际指标。
 await fs.writeFile(path.join(cache,name+'-'+mode+'-raw.json'),JSON.stringify(row,null,2));
 if(phase==='v3-after'){
  // V3 对照允许两份冻结bundle独立完成，最终配对门由 structured-speed-summary.mjs 严格执行。
  await fs.writeFile(path.join(evidence,name+'-'+mode+'.svg'),result.svg);await fs.writeFile(path.join(evidence,name+'-'+mode+'-refit.svg'),refit.svg);
 }
 const baseline=phase==='after'?JSON.parse(await fs.readFile(path.join(evidence,'before-results.json'),'utf8')).rows.find(r=>r.mode===mode&&r.name===name):null;
 if(baseline){
  for(const k of ['geometrySha256','svgSha256','refitPartsSha256','refitSvgSha256','anchors','refitAnchors','core','refitPartMetrics'])assert.deepEqual(row[k],baseline[k],`${mode}/${name} ${k} 必须不变`);
  assert.deepEqual(qualityMetrics(row.refitCore),qualityMetrics(baseline.refitCore),`${mode}/${name} 调节质量指标必须不变（仅排除计时 totalMs）`);
 }
 rows.push(row);await fs.writeFile(path.join(evidence,phase+'-results.json'),JSON.stringify({machine:{cpu:os.cpus()[0].model,logicalCPUs:os.cpus().length,totalMB:Math.round(os.totalmem()/1048576),node:process.version},loads,rows},null,2));
 console.log(JSON.stringify({phase,mode,name,initialMs,refitMs,anchors:row.anchors,refitAnchors:row.refitAnchors,coreMissing:row.core.coreMissingBlackPixels,coreExtra:row.core.coreExtraBlackPixels,parallel:row.parallel}));
}
try{
 const api=await import(pathToFileURL(path.join(cache,'node.mjs')).href);
 for(const {name,file} of (process.argv.includes('--browser-only')?[]:files)){
  const input={...await backend.decode(await fs.readFile(file)),masks:[],options:{tolerance:1,computeDevice:'cpu'}},sessions=new api.StructuredRefitSessions();let t=performance.now();
  const profiler=name==='duck-2880'?new inspector.Session():null;
  const post=(method)=>new Promise((resolve,reject)=>profiler.post(method,(e,r)=>e?reject(e):resolve(r)));
  if(profiler){profiler.connect();await post('Profiler.enable');await post('Profiler.start');t=performance.now();}
  console.log('开始',phase,'node-serial',name);
  const result=await sessions.run(name,input,backend),initialMs=performance.now()-t,candidate=api.compactStructuredResult(result,1);candidate.replay=await api.createReplay(result,[]);
  console.log('首次生成完成',phase,'node-serial',name,Math.round(initialMs)+'ms');
  if(phase==='before'||phase==='v3-after')await fs.writeFile(path.join(cache,name+'-checkpoint.bin'),v8.serialize(sessions.checkpoint(name)));
  const part=[...candidate.parts].sort((a,b)=>b.anchors-a.anchors)[0].id,progress=[];t=performance.now();
  const refit=await sessions.refit(name,candidate,{[part]:{tolerance:2.19,smoothing:73}},backend,p=>progress.push(p));
  await record('node-serial',name,result,refit,initialMs,performance.now()-t,part,progress);
  if(profiler){const {profile}=await post('Profiler.stop');await fs.writeFile(path.join(cache,'duck.cpuprofile'),JSON.stringify(profile));profiler.disconnect();}
 }
 const server=http.createServer(async(req,res)=>{try{
  if(req.url==='/'){res.setHeader('content-type','text/html');res.end('<meta charset="utf-8"><title>T7 性能隔离页</title>');return;}
  const match=/^\/sample-(\d+)$/.exec(req.url);if(match){res.end(await fs.readFile(files[Number(match[1])].file));return;}
  const file=path.join(cache,path.basename(req.url));res.setHeader('content-type','text/javascript');res.end(await fs.readFile(file));
 }catch(e){res.writeHead(404);res.end(String(e));}});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const {chromium}=createRequire('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/placeholder.js')('playwright');
 let browser;
 try{
  browser=await chromium.launch({headless:true,env:process.env,args:['--disk-cache-dir='+path.join(cache,'chrome-cache')]});const page=await browser.newPage();page.on('console',m=>{if(m.type()==='info')console.log('浏览器',m.text());});page.setDefaultTimeout(3600000);await page.goto(`http://127.0.0.1:${server.address().port}/`);
  for(let index=0;index<files.length;index++){
   console.log('开始',phase,'browser-worker',files[index].name);
   const data=await page.evaluate(async index=>{
    const api=await import('/api.js'),backend=api.createOffscreenRasterBackend(),input={...await backend.decode(new Uint8Array(await fetch('/sample-'+index).then(r=>r.arrayBuffer()))),masks:[],options:{tolerance:1,computeDevice:'cpu'}},worker=new Worker('/worker.js',{type:'module'}),progress=[];
    const call=request=>new Promise((resolve,reject)=>{worker.onerror=e=>reject(Error(e.message));worker.onmessage=({data})=>{if(data.type==='progress'){progress.push(data.progress);return;}if(data.type==='error')reject(Error(data.error));else resolve(data.result);};worker.postMessage(request);});
    try{let t=performance.now();const result=await call({type:'run',candidateId:'bench',input}),initialMs=performance.now()-t,candidate=api.compactStructuredResult(result,1);console.info('首次生成完成 '+Math.round(initialMs)+'ms');candidate.replay=await api.createReplay(result,[]);const part=[...candidate.parts].sort((a,b)=>b.anchors-a.anchors)[0].id;progress.length=0;t=performance.now();const refit=await call({type:'refitParts',candidateId:'bench',candidate,adjustments:{[part]:{tolerance:2.19,smoothing:73}}}),refitMs=performance.now()-t,normalProgress=[...progress];progress.length=0;t=performance.now();const simple=await call({type:'refitParts',candidateId:'bench',candidate,adjustments:{[part]:{tolerance:3,smoothing:50}}}),simpleRefitMs=performance.now()-t;return {result,refit,initialMs,refitMs,part,progress:normalProgress,simple,simpleRefitMs,hardwareConcurrency:navigator.hardwareConcurrency};}finally{worker.terminate();}
   },index);
   await record('browser-worker',files[index].name,data.result,data.refit,data.initialMs,data.refitMs,data.part,data.progress,{hardwareConcurrency:data.hardwareConcurrency,simpleRefitMs:data.simpleRefitMs,simpleAnchors:data.simple.candidate.metrics.anchors,simpleCore:data.simple.candidate.metrics});
   await fs.writeFile(path.join(evidence,`${phase}-${files[index].name}-simple.svg`),data.simple.svg);
  }
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
}finally{clearInterval(sampler);}
