/** P18-W5 手动基准：同一 Chromium 后端、原尺寸冷跑与基线逐文件 SHA。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {build,browserHarness,cache,evidence,url} from './vector-vspeed-utils.mjs';

const baseline=process.argv.includes('--baseline'),tag=process.argv.find(v=>v.startsWith('--tag='))?.slice(6)??(baseline?'before':'after');
assert.match(tag,/^[a-z0-9-]+$/);
const ref='9410a9e',rows=[],artifacts=path.join(cache,tag);
await fs.mkdir(artifacts,{recursive:true});
const profile=String.raw`
const w5Profile=globalThis.__w5Profile={};
const w5Sync=(key,fn)=>{const t=performance.now();try{return fn();}finally{w5Profile[key]=(w5Profile[key]??0)+performance.now()-t;}};
const w5Async=async(key,fn)=>{const t=performance.now();try{return await fn();}finally{w5Profile[key]=(w5Profile[key]??0)+performance.now()-t;}};
`;
const replace=(text,from,to)=>{assert.ok(text.includes(from),'测量插桩位置不存在：'+from);return text.replaceAll(from,to);};
const bundle=await build({stdin:{contents:`export {StructuredRefitSessions} from './src/core/vectorRebuild/structured/refit';export {createParallelPartFitter} from './src/core/vectorRebuild/structured/parallelFit';export {createOffscreenRasterBackend} from './src/core/vectorRebuild/structured/backend';${baseline?'export const createParallelPathOptimizer=()=>undefined;':"export {createParallelPathOptimizer} from './src/core/vectorRebuild/structured/parallelOptimize';"}`,resolveDir:process.cwd(),loader:'ts'},bundle:true,write:false,format:'esm',platform:'browser',plugins:[{name:'w5-read-only-baseline-profile',setup(b){b.onLoad({filter:/\.ts$/},async args=>{
 const relative=path.relative(process.cwd(),args.path).replaceAll('\\','/');if(!relative.startsWith('src/'))return;
 let text=(baseline?execFileSync('git',['-c','core.excludesFile=','show',ref+':'+relative],{encoding:'utf8',maxBuffer:32*1024*1024}):await fs.readFile(args.path,'utf8')).replaceAll('\r\n','\n');
 if(relative.endsWith('/parallelFit.ts'))text=replace(text,"new URL('./refitGeometryWorker.ts',import.meta.url)","new URL('/src/core/vectorRebuild/structured/refitGeometryWorker.ts',location.href)");
 if(relative.endsWith('/parallelOptimize.ts'))text=text.replace("new URL('./optimizePathWorker.ts',import.meta.url)","new URL('/src/core/vectorRebuild/structured/optimizePathWorker.ts',location.href)");
 if(relative.endsWith('/optimize.ts')&&baseline){
  text=profile+text;
  for(const [key,from] of [
   ['refit','refitOptimizedPath(path,budget)'],['simplify','simplifyAnchors(refitted,budget*.5)'],
   ['absorb','absorbFragments(optimized,w,h,strength,layering)'],
   ['continuous','groupContinuousFields(nearby.part,before.plan.palette,input,sourceLabels)'],
   ['guard','guardRenderedObjects(guardedParts,original.rgba,pixels.rgba,w,h,budget,!before.plan.transparent,parts)'],
   ['metrics','pixelMetrics(white(input.rgba),white(pixels.rgba),w,h)'],
  ])text=replace(text,from,`w5Sync('${key}',()=>${from})`);
  for(const [key,from] of [
   ['snapshot','buildOptimizationSnapshot(before,input.masks,baseTolerance)'],
   ['renderOriginal','backend.renderToPixels(before.svg,w,h)'],
   ['renderCandidate','backend.renderToPixels(svg,w,h)'],
   ['adjacent','mergeAdjacentObjects(w5Sync(\'absorb\',()=>absorbFragments(optimized,w,h,strength,layering)).part,w,h,backend,budget,strength,layering)'],
   ['nearby','mergeNearbyObjects(merged.part,w,h,backend,strength,budget,layering)'],
  ])text=replace(text,'await '+from,`await w5Async('${key}',()=>${from})`);
 }
 return {contents:text,loader:'ts'};
});}}]});
const moduleFile=path.join(cache,tag+'-profile.mjs');await fs.writeFile(moduleFile,bundle.outputFiles[0].text);

// PNG IHDR 直接读尺寸，避免为找原图解码整套夹具。
const images=[];
for(const dir of ['work/build-cache/p16-fixtures','work/build-cache/vector-samples'])for(const name of await fs.readdir(dir))if(name.endsWith('.png')){
 const file=path.join(dir,name),handle=await fs.open(file);try{const bytes=Buffer.alloc(24);await handle.read(bytes,0,24,0);images.push({file,width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20)});}finally{await handle.close();}
}
const cartoon=images.find(p=>p.width===3296&&p.height===2512);assert.ok(cartoon,'必须找到3296×2512原图');
const fixtures=[
 {name:'board-2',file:'work/build-cache/vector-samples/board-2.png'},
 {name:'qihang',file:'work/build-cache/parts-fixtures/real-20261106/assets/1793975966184_gPwZZ1.png'},
 {name:'cartoon',file:cartoon.file},
];
const filter=process.argv.find(v=>v.startsWith('--fixture='))?.slice(10)??process.env.MOMO_QA_FIXTURE;
const selected=filter?fixtures.filter(f=>f.name.includes(filter)):fixtures;assert.ok(selected.length,'夹具选择不能为空');
const harness=await browserHarness(`
import {StructuredRefitSessions,createParallelPartFitter,createOffscreenRasterBackend,createParallelPathOptimizer} from ${JSON.stringify(url(moduleFile))};
window.measure=async fixture=>{
 const backend=createOffscreenRasterBackend(),pixels=await backend.decode(new Uint8Array(await fetch(fixture.url).then(r=>r.arrayBuffer()))),fitter=createParallelPartFitter(),session=new StructuredRefitSessions(fitter,undefined,createParallelPathOptimizer),events=[],start=performance.now();
 try{
  const result=await session.run('w5', {...pixels,options:fixture.options},backend,p=>events.push(p));
  return {width:pixels.width,height:pixels.height,elapsedMs:performance.now()-start,timings:result.timings,optimization:result.optimization,profile:events.findLast(p=>p.optimization)?.optimization??globalThis.__w5Profile,events:events.filter(p=>p.detail).map(p=>p.detail),outputs:Object.fromEntries(['svg','plan','parts','metrics'].map(k=>[k,typeof result[k]==='string'?result[k]:JSON.stringify(result[k])])),hardwareConcurrency:navigator.hardwareConcurrency,userAgent:navigator.userAgent};
 }finally{fitter.dispose();}
};window.ready=true;`,{name:'w5-'+tag});
const cdp=process.argv.includes('--profile')?await harness.page.context().newCDPSession(harness.page):null;
if(cdp){await cdp.send('Profiler.enable');await cdp.send('Profiler.setSamplingInterval',{interval:1000});}
try{
 for(const fixture of selected){
  if(cdp)await cdp.send('Profiler.start');
  const options={gradient:'auto',layering:'stacked',tolerance:1,computeDevice:'cpu',partEngine:'geometry',structureOptimize:'auto'},row=await harness.page.evaluate(f=>window.measure(f),{...fixture,options,url:url(path.resolve(fixture.file))});
  if(cdp){const {profile}=await cdp.send('Profiler.stop');await fs.writeFile(path.join(cache,tag+'-'+fixture.name+'.cpuprofile'),JSON.stringify(profile));const times=new Map(),nodes=new Map(profile.nodes.map(n=>[n.id,n]));for(let i=0;i<(profile.samples??[]).length;i++){const frame=nodes.get(profile.samples[i])?.callFrame,key=frame?.functionName??'unknown';times.set(key,(times.get(key)??0)+(profile.timeDeltas?.[i]??1000)/1000);}row.cpuSelfMs=[...times].sort((a,b)=>b[1]-a[1]).slice(0,35);}
  const hashes={};for(const [key,value] of Object.entries(row.outputs)){const file=fixture.name+'.'+(key==='svg'?'svg':key+'.json');await fs.writeFile(path.join(artifacts,file),value);hashes[file]={sha256:createHash('sha256').update(value).digest('hex'),bytes:Buffer.byteLength(value)};}
  delete row.outputs;const {alternate:_,...optimization}=row.optimization??{};row.optimization=optimization;
  rows.push({...fixture,options,...row,hashes});await fs.writeFile(path.join(evidence,tag+'.json'),JSON.stringify({baselineCommit:ref,measuredAt:new Date().toISOString(),backend:'Chromium OffscreenCanvas；CPU守门；原尺寸；每图新会话，无阶段缓存命中',rows},null,2));
  console.log(JSON.stringify({tag,name:fixture.name,width:row.width,height:row.height,elapsedMs:row.elapsedMs,timings:row.timings,profile:row.profile,optimization}));
  await harness.page.reload();await harness.page.waitForFunction(()=>window.ready===true);
 }
 assert.deepEqual(harness.errors,[]);
 if(!baseline){
  const before=JSON.parse(await fs.readFile(path.join(evidence,'before.json'),'utf8')),comparison=[];
  for(const row of rows){const original=before.rows.find(r=>r.name===row.name);assert.ok(original,'缺少同图基线');for(const [file,hash] of Object.entries(row.hashes)){const equal=hash.sha256===original.hashes[file]?.sha256;comparison.push({file,before:original.hashes[file],after:hash,equal});assert.ok(equal,file+'必须逐字节一致');}}
  await fs.writeFile(path.join(evidence,tag==='after'?'hash-comparison.json':tag+'-hash-comparison.json'),JSON.stringify(comparison,null,2));console.log('PASS：'+comparison.length+'个SVG/plan/parts/metrics文件与9410a9e逐字节一致');
 }
}finally{await harness.close();}
