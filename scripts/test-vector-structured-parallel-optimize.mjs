/** P18-W5：线程乱序、复用、失败、超时和取消均不改变候选几何。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {build,out} from './vector-structured-test-utils.mjs';
const bundled=await build({stdin:{contents:"export * from './src/core/vectorRebuild/structured/parallelOptimize';export {fitDrawing} from './src/core/vectorRebuild/structured/drawing';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node'});
const file=path.join(out,'parallel-optimize-contract.mjs');await fs.writeFile(file,bundled.outputFiles[0].text);
const {createParallelPathOptimizer,optimizePathBatch,fitDrawing}=await import(pathToFileURL(file).href);
const source={id:'parallel-optimize',part:'测试',label:'测试',index:0,z:0,detection:null,semanticNotes:[],bbox:[0,0,500,500],laceEntries:[],laceColor:'#222222',crossings:[],strokeCalibrations:[],hasFaces:true,geometries:Array.from({length:18},(_,i)=>({role:i%2?'face':'silhouette',color:i%2?'#ffffff':'#222222',closed:true,points:Array.from({length:160},(_,j)=>{const t=j*2*Math.PI/160;return [50+i*15+30*Math.cos(t),100+20*Math.sin(t)*(1+.2*Math.cos(t*7))];})}))};
const paths=fitDrawing([source],.5)[0].paths,expected=optimizePathBatch(paths,1).paths;
// 用重复的真实路径越过合批阈值，保持每条任务的原始 ID 和输出顺序。
const input=Array.from({length:8},(_,i)=>paths.map(p=>({...p,id:p.id+'-'+i}))).flat(),original=structuredClone(input),serial=optimizePathBatch(input,1).paths;
const saved={Worker:globalThis.Worker,setTimeout:globalThis.setTimeout,clearTimeout:globalThis.clearTimeout};let mode='ok',workers=[],created=0,timers=new Map();
globalThis.setTimeout=(fn,ms)=>{const id=Symbol();timers.set(id,{fn,ms});return id;};
globalThis.clearTimeout=id=>timers.delete(id);
globalThis.Worker=class{
 constructor(){created++;this.index=created;if(mode==='construct'&&created===2)throw Error('桩：禁止创建嵌套Worker');workers.push(this);}
 terminate(){this.terminated=true;}
 postMessage(data){
  if(mode==='post')throw Error('桩：DataCloneError');
  if(mode==='silent')return;
  const deliver=()=>{if(this.terminated)return;
   if(mode==='error'){this.onerror?.({message:'桩：加载失败',filename:'worker.js',lineno:8,preventDefault(){}});return;}
   if(mode==='messageerror'){this.onmessageerror?.({});return;}
   if(mode==='reply-error'){this.onmessage?.({data:{error:'桩：候选失败'}});return;}
   if(mode==='invalid'){this.onmessage?.({data:{paths:[]}});return;}
   this.onmessage?.({data:optimizePathBatch(data.paths,data.tolerance)});
  };if(this.index%2)queueMicrotask(()=>queueMicrotask(deliver));else queueMicrotask(deliver);
 }
};
try{
 const pool=createParallelPathOptimizer();assert.deepEqual((await pool.fit(input,1)).paths,serial);assert.equal(pool.diagnostics.mode,'parallel');assert.ok(workers.length>=2);const size=created;
 assert.deepEqual((await pool.fit(input,.75)).paths,optimizePathBatch(input,.75).paths);assert.equal(created,size,'成功后复用同次优化池');assert.deepEqual(input,original,'输入路径不可修改');pool.dispose();assert.ok(workers.every(w=>w.terminated));assert.equal(timers.size,0);
 for(const failure of ['construct','post','error','messageerror','reply-error','invalid','silent']){
  mode=failure;workers=[];created=0;const pool=createParallelPathOptimizer(),pending=pool.fit(input,1);
  if(mode==='silent'){assert.ok(timers.size);for(const {fn,ms} of [...timers.values()]){assert.ok(ms>=30000);fn();}}
  assert.deepEqual((await pending).paths,serial,failure+'必须整批串行回退');assert.equal(pool.diagnostics.mode,'serial-fallback');assert.equal(pool.diagnostics.threads,1);assert.ok(pool.diagnostics.reason);assert.ok(workers.every(w=>w.terminated));assert.equal(timers.size,0);
  const count=created;assert.deepEqual((await pool.fit(input,1)).paths,serial);assert.equal(created,count,'失败后不再尝试创建线程');pool.dispose();
 }
 mode='silent';workers=[];created=0;const cancelPool=createParallelPathOptimizer(),pending=cancelPool.fit(input,1);cancelPool.dispose();await assert.rejects(pending,{name:'AbortError'});assert.ok(workers.every(w=>w.terminated));assert.equal(timers.size,0);await assert.rejects(()=>cancelPool.fit(input,1),{name:'AbortError'});
 delete globalThis.Worker;const unavailable=createParallelPathOptimizer();assert.deepEqual((await unavailable.fit(input,1)).paths,serial);assert.equal(unavailable.diagnostics.mode,'serial-fallback');unavailable.dispose();
 mode='ok';globalThis.Worker=saved.Worker;const small=createParallelPathOptimizer();assert.deepEqual((await small.fit(paths.slice(0,1),1)).paths,expected.slice(0,1));assert.equal(small.diagnostics.mode,'serial');small.dispose();
 console.log('PASS：串并行几何/顺序、池复用、输入隔离、7类故障回退、禁用、取消、无Worker和小任务');
}finally{for(const [key,value] of Object.entries(saved))if(value===undefined)delete globalThis[key];else globalThis[key]=value;}
