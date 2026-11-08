/** 真实常驻模块 Worker：耗时、SHA 等价、CDP 堆/外部缓冲区及十次重建稳定性。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {browserHarness,fixtures,evidence,url} from './vector-vspeed-utils.mjs';
const harness=await browserHarness(`
import {startStructuredRedraw,structuredCacheStats} from '/src/core/vectorRebuild/structured/client.ts';
import {createOffscreenRasterBackend} from '/src/core/vectorRebuild/structured/backend.ts';
const backend=createOffscreenRasterBackend();let pixels,sourceHash,index=0;
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join('');
window.prepare=async file=>{const bytes=new Uint8Array(await fetch(file).then(r=>r.arrayBuffer()));pixels=await backend.decode(bytes);sourceHash=await hash(bytes);};
window.clear=async()=>{const task=startStructuredRedraw({...pixels,options:{tolerance:1}},{candidateId:'cancel-'+index++,sourceHash});task.cancel();await task.promise.catch(()=>{});};
window.measure=async options=>{
 const start=performance.now(),events=[],result=await startStructuredRedraw({...pixels,options},{candidateId:'bench-'+index++,sourceHash,onProgress:p=>{if(p.detail?.startsWith('复用：'))events.push(p.detail);}}).promise;
 const elapsedMs=performance.now()-start,signatures={};for(const key of ['svg','plan','parts','metrics'])signatures[key]=await hash(new TextEncoder().encode(typeof result[key]==='string'?result[key]:JSON.stringify(result[key])));
 return {elapsedMs,timings:result.timings,signatures,reused:events,retained:structuredCacheStats()};
};window.ready=true;`,{name:'p14-stage-cache-bench',args:['--js-flags=--expose-gc','--enable-precise-memory-info']});
const cdp=await harness.browser.newBrowserCDPSession(),sessions=new Map(),pending=new Map();let requestId=0;
cdp.on('Target.receivedMessageFromTarget',({sessionId,message})=>{const response=JSON.parse(message),key=sessionId+'/'+response.id,done=pending.get(key);if(done){pending.delete(key);response.error?done.reject(Error(response.error.message)):done.resolve(response.result);}});
async function command(sessionId,method){const id=++requestId,key=sessionId+'/'+id;const result=new Promise((resolve,reject)=>{pending.set(key,{resolve,reject});});await cdp.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id,method})});return result;}
async function memory(gc=false){
 const {targetInfos}=await cdp.send('Target.getTargets'),targets=targetInfos.filter(t=>t.type==='worker'&&t.url.includes('/structuredWorker.ts'));
 const rows=[];for(const target of targets){let id=sessions.get(target.targetId);if(!id){id=(await cdp.send('Target.attachToTarget',{targetId:target.targetId,flatten:false})).sessionId;sessions.set(target.targetId,id);}if(gc)await command(id,'HeapProfiler.collectGarbage');const usage=await command(id,'Runtime.getHeapUsage');rows.push({targetId:target.targetId,...usage,totalBytes:usage.usedSize+(usage.backingStorageSize??0)});}return rows;
}
const rows=[],failures=[];
try{
 for(const fixture of fixtures){
  if(process.env.MOMO_QA_FIXTURE&&!fixture.name.includes(process.env.MOMO_QA_FIXTURE))continue;
  await harness.page.evaluate(file=>window.prepare(file),url(path.resolve(fixture.file)));
  const options={...fixture.options,colorCount:undefined,structureOptimize:'auto',computeDevice:'cpu',partEngine:'geometry'},measures={},memorySamples=[];let peak=0;
  const run=async(label,options)=>{
   let done=false;const task=harness.page.evaluate(options=>window.measure(options),options).then(value=>({value}),error=>({error})).finally(()=>done=true);
   while(!done){await new Promise(r=>setTimeout(r,350));try{for(const item of await memory()){peak=Math.max(peak,item.totalBytes);}}catch{/* 取消时目标立即消失；完整运行的采样仍须有效。 */}}
   const settled=await task;if(settled.error)throw settled.error;const row=settled.value;measures[label]=row;console.log(JSON.stringify({name:fixture.name,label,elapsedMs:row.elapsedMs,reused:row.reused,retained:row.retained}));return row;
  };
  const full=await run('整跑',options),tolerance=await run('改容差',{...options,tolerance:.75});
  const same=await run('同设置再次重建',{...options,tolerance:.75});assert.deepEqual(same.signatures,tolerance.signatures);assert.ok(same.reused.some(v=>v.includes('结果已就绪')));
  await run('回到原设置',options);
  await run('改叠放',{...options,layering:'cutout'});
  await run('改颜色数',{...options,colorCount:6});
  for(let i=0;i<10;i++){
   const r=await run('连续'+i,options);assert.deepEqual(r.signatures,full.signatures);const heap=await memory(true);assert.ok(heap.length,'必须测到真实常驻 Worker');memorySamples.push({iteration:i,retained:r.retained,heaps:heap,totalBytes:heap.reduce((n,h)=>n+h.totalBytes,0)});
  }
  const stable=memorySamples.slice(3),low=Math.min(...stable.map(s=>s.totalBytes)),high=Math.max(...stable.map(s=>s.totalBytes));
  // 严格记录 10 次数据；末次不得比稳定段最低值增长超过 5% 或 2MiB 的 GC 波动预算。
  assert.ok(memorySamples.at(-1).totalBytes<=low+Math.max(2*1024*1024,low*.05),'十次重建后内存持续增长');
  const checks={toleranceWithinHalf:tolerance.elapsedMs<=full.elapsedMs*.5,repeatWithin2s:same.elapsedMs<=2000,memoryStable:true};
  if(fixture.name.includes('启航')&&!checks.toleranceWithinHalf)failures.push(fixture.name+' 改容差超过整跑 50%');if(!checks.repeatWithin2s)failures.push(fixture.name+' 同设置超过 2 秒');
  rows.push({name:fixture.name,options,measures,peakWorkerBytes:peak,memorySamples,stableRangeBytes:high-low,checks});
  await fs.writeFile(path.join(evidence,'stage-cache-bench.json'),JSON.stringify({rows,failures,memory:'CDP Runtime.getHeapUsage usedSize + backingStorageSize；峰值每350ms采样，连续轮次强制GC后采样'},null,2));
  await harness.page.reload();await harness.page.waitForFunction(()=>window.ready);
 }
 assert.deepEqual(harness.errors,[]);assert.deepEqual(failures,[]);console.log('PASS：常驻 Worker 性能目标和十次重建内存稳定');
}finally{await cdp.detach();await harness.close();}
