// 缓存泄漏、共享预算、LRU 命中更新与淘汰后重算但不重复写盘。
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {blobHost,dataURL,report} from './p10d1-save-harness.mjs';
if(!global.gc){const r=spawnSync(process.execPath,['--expose-gc',...process.argv.slice(1)],{env:process.env,stdio:'inherit'});process.exit(r.status??1);}
const phase=process.env.MOMO_QA_PHASE??'after',checks=[];
async function check(name,fn){try{await fn();checks.push({name,ok:true});}catch(e){checks.push({name,ok:false,error:e.stack?.slice(0,1400)});process.exitCode=1;}}
await check('两缓存共用预算，近期命中留下；淘汰后相同引用且不重写文件',async()=>{
 const b=await blobHost({phase,budget:1050000}),a=dataURL(250000,1),c=dataURL(250000,2),d=dataURL(250000,3);
 const ref=(await b.externalizeBoards({src:a})).src,evicted=(await b.externalizeBoards({src:c})).src;await b.hydrateBoards({src:ref});await b.externalizeBoards({src:d});
 const before=b.hashes.length,writes=b.writes.length;const same=(await b.externalizeBoards({src:a})).src;assert.equal(same,ref);assert.equal(b.writes.length,writes);
 assert.equal(b.hashes.length,before,'hydrate 后近期使用的原文仍应命中');
 assert.equal((await b.externalizeBoards({src:c})).src,evicted);assert(b.hashes.length>before,'已淘汰的 hash 索引须重新 SHA-256');assert.equal(b.writes.length,writes);
 const warm=b.hashes.length;await b.externalizeBoards({src:c});assert.equal(b.hashes.length,warm);
});
await check('分享包 hash 不冒充已写盘；hydrate 与 gc 保留原文件清理规则',async()=>{
 const b=await blobHost({phase}),assets=new Map(),a=dataURL(220000,5),c=dataURL(220000,6),packed=await b.externalizeToMap({src:a},assets);
 assert.equal(b.writes.length,0);assert.deepEqual(await b.hydrateFromMap(packed,Object.fromEntries(assets)),{src:a});await b.externalizeBoards({src:a});await b.externalizeBoards({src:c});assert.equal(b.writes.length,2);
 await b.gcBlobs(packed);assert.equal(b.files.size,1);assert.deepEqual(await b.hydrateBoards(packed),{src:a});
});
await check('单条超过预算时不强留原文，重算 hash 仍不重复写盘',async()=>{
 const b=await blobHost({phase,budget:200001}),src=dataURL(250000,7),first=await b.externalizeBoards({src}),count=b.hashes.length;
 assert.deepEqual(await b.externalizeBoards({src}),first);assert(b.hashes.length>count);assert.equal(b.writes.length,1);
});
const stress={phase,samples:[]};
await check('200 张 2MiB dataURL 逐张保存删除，后半程 GC 堆进入平台',async()=>{
 const b=await blobHost({phase,retainContent:false}),size=2*1024**2;
 // 文件边界只保留路径，模拟删除后的外存不成为 JS 根。
 const baseWrite=b.writes;let first;
 global.gc();stress.baseHeap=process.memoryUsage().heapUsed;
 for(let i=0;i<200;i++){
  let shape={boards:{active:{meta:{id:'active'},nodes:[{data:{src:dataURL(size,i)}}],edges:[]}},archived:{}};
  const out=await b.externalizeBoards(shape);if(i===0)first=out.boards.active.nodes[0].data.src;
  shape=null;
  if((i+1)%20===0){global.gc();stress.samples.push({images:i+1,heap:process.memoryUsage().heapUsed,hashes:b.hashes.length});}
 }
 const hashBefore=b.hashes.length,writesBefore=baseWrite.length;assert.equal((await b.externalizeBoards({src:dataURL(size,0)})).src,first);stress.rehashes=b.hashes.length-hashBefore;assert.equal(baseWrite.length,writesBefore,'written 只存 hash，淘汰后不得重写');
 stress.tailGrowthBytes=stress.samples.at(-1).heap-stress.samples[6].heap;
 if(phase==='after'){assert(stress.rehashes>0);assert(stress.tailGrowthBytes<20*1024**2,'140→200张回收后堆增长应小于20MiB');}
});
await report('blob-lru-'+phase,{pass:checks.filter(c=>c.ok).length,fail:checks.filter(c=>!c.ok).length,checks,stress});
