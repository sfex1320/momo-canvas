/** FX1：注入假 Worker 与虚拟时钟，不依赖浏览器或等待真实超时。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {build,out,backend} from './vector-structured-test-utils.mjs';
const bundle=await build({stdin:{contents:"export * from './src/core/vectorRebuild/structured/parallelFit';export {fitDrawing} from './src/core/vectorRebuild/structured/drawing';export * from './src/core/vectorRebuild/structured/refit';export * from './src/core/vectorRebuild/structuredCandidate';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node'});
const file=path.join(out,'parallel-fit-contract.mjs');await fs.writeFile(file,bundle.outputFiles[0].text);
const {createParallelPartFitter,fitDrawing,StructuredRefitSessions,compactStructuredResult}=await import(pathToFileURL(file).href+'?'+Date.now());
const source={id:'part-test',index:0,part:'手',label:'hand',detection:null,semanticNotes:['保留注记'],bbox:[0,0,100,100],laceEntries:[],laceColor:'#000000',crossings:[],strokeCalibrations:[],hasFaces:true,
 geometries:Array.from({length:15},(_,i)=>({role:i%2?'face':'silhouette',color:i%2?'#ffffff':'#000000',closed:true,materialSide:1,points:Array.from({length:160+i},(_,j)=>{const t=j*2*Math.PI/(160+i);return [30+15*Math.cos(t),30+10*Math.sin(t)];})}))};
source.crossings=[{strokeIds:[0,1],upperStroke:1}];
source.laceEntries=[0,1].map(i=>({index:i+1,stroke:{sourceStrokeIndex:i,width:2,startWidth:2,endWidth:2,calibration:{width:2}},centerline:[[0,0],[10,10]],hiddenExtensions:[],contours:[{points:[[0,0],[10,0],[10,10],[0,10]],materialSide:1}]}));
const original={Worker:globalThis.Worker,setTimeout:globalThis.setTimeout,clearTimeout:globalThis.clearTimeout};
let mode,created,workers,timers,delays;
function reset(next){mode=next;created=0;workers=[];timers=new Map();delays=[];}
globalThis.setTimeout=(fn,delay)=>{const id=Symbol();timers.set(id,fn);delays.push(delay);return id;};
globalThis.clearTimeout=id=>timers.delete(id);
globalThis.Worker=class {
 constructor(){created++;if(mode==='construct'&&created===2)throw Object.assign(Error('SecurityError: nested blocked'),{filename:'refit-original.js'});workers.push(this);}
 terminate(){this.terminated=true;}
 postMessage(data){
  if(mode==='silent')return;
  if(mode==='post')throw Error('DataCloneError: 原始发送错误');
  queueMicrotask(()=>{
   if(this.terminated)return;
   if(mode==='error'||mode==='messageerror'){
    this[mode==='error'?'onerror':'onmessageerror']?.({message:'原始加载错误',filename:'refit-original.js',lineno:17,colno:4,error:Error('底层错误'),preventDefault(){}});return;
   }
   if(mode==='partial-error'){this.onmessage?.({data:{contour:true}});this.onmessage?.({data:{error:'部分轮廓后失败'}});return;}
   if(mode==='reply-error'){this.onmessage?.({data:{error:'原始拟合错误'}});return;}
   const part=fitDrawing([data.source],data.tolerance,data.smoothing,undefined,()=>this.onmessage?.({data:{contour:true}}))[0];
   part.paths.forEach((p,i)=>p.id=`${part.id}-${data.source.geometries[i].role}-${data.indices[i]+1}`);
   this.onmessage?.({data:{part}});
  });
 }
};
try{
 // W8 小轮廓合批后不足两批走串行，不应创建线程或触发回退。
 reset('construct');const small={...source,geometries:source.geometries.map(g=>({...g,points:g.points.slice(0,8)}))},smallFitter=createParallelPartFitter();
 assert.deepEqual(await smallFitter(small,1,75),fitDrawing([small],1,75)[0]);assert.equal(created,0);assert.equal(smallFitter.disabled,false);assert.equal(smallFitter.diagnostics.mode,'serial');
 for(const failure of ['construct','error','messageerror','silent','post','reply-error']){
  reset(failure);const fitter=createParallelPartFitter(),expected=fitDrawing([source],1,75)[0];
  const promise=fitter(source,1,75);
  if(failure==='silent'){assert.ok(delays.length);assert.ok(delays.every(ms=>ms>=30000));for(const fn of [...timers.values()])fn();}
  assert.deepEqual(await promise,expected,`${failure} 回退逐字段一致`);
  assert.equal(fitter.disabled,true);assert.equal(fitter.diagnostics.mode,'serial-fallback');assert.ok(fitter.diagnostics.reason.length<=300);
  assert.ok(fitter.lastError instanceof Error);
  if(['construct','error','messageerror'].includes(failure)){
   assert.match(fitter.lastError.message,/nested blocked|原始加载错误/);assert.match(fitter.lastError.message,/refit-original.js/);
   assert.ok(fitter.lastError.cause);if(failure!=='construct'){assert.match(fitter.lastError.message,/17/);assert.match(fitter.lastError.message,/4/);assert.match(fitter.lastError.message,/底层错误/);}
  }
  assert.ok(workers.every(w=>w.terminated));assert.equal(timers.size,0);
  const count=created;assert.deepEqual(await fitter(source,.8,25),fitDrawing([source],.8,25)[0]);assert.equal(created,count,'后续部件不重建线程');
  assert.equal(fitter.diagnostics.mode,'serial-fallback');console.log(`PASS：${failure} 回退、全字段一致、池终止、后续禁用、诊断`);
 }
 reset('partial-error');let fallbackTicks=0;const partial=createParallelPartFitter();
 assert.deepEqual(await partial(source,1,75,()=>fallbackTicks++),fitDrawing([source],1,75)[0]);
 assert.equal(fallbackTicks,source.geometries.length+source.laceEntries.reduce((n,e)=>n+e.contours.length,0),'并行部分完成后回退不重复累计进度');
 reset('ok');const fitter=createParallelPartFitter();
 for(const smoothing of [0,50,100]){let completed=0;assert.deepEqual(await fitter(source,1,smoothing,()=>completed++),fitDrawing([source],1,smoothing)[0]);assert.equal(completed,source.geometries.length+source.laceEntries.reduce((n,e)=>n+e.contours.length,0),'并行与鞋带串行路径每轮廓上报');}
 assert.equal(fitter.diagnostics.mode,'parallel');assert.equal(fitter.disabled,false);assert.equal(timers.size,0);
 const sticker={...source,laceEntries:[],geometries:source.geometries.map((g,i)=>i?g:{...g,role:'base-face',color:'#ffffff',preserveAlpha:true})};
 for(const tolerance of [1,3])assert.deepEqual(await fitter(sticker,tolerance,50),fitDrawing([sticker],tolerance,50)[0],'分片后的每个轮廓继承完整部件白底形上下文，串并行逐字段一致');
 console.log('PASS：透明白底形上下文跨分片传递，默认与最简档串并行逐字段一致');
 const poolSize=created;await fitter(source,1);assert.equal(created,poolSize,'成功后复用池');
 mode='silent';const larger={...source,geometries:source.geometries.map(g=>({...g,points:Array.from({length:2000},(_,i)=>g.points[i%g.points.length])}))};
 const pending=fitter(larger,1);assert.ok(delays.at(-1)>30000,'超时随几何规模增加');
 // 不运行昂贵的串行输入；改回原输入后才触发超时的回退。
 larger.geometries=source.geometries;for(const fn of [...timers.values()])fn();await pending;
 assert.equal(fitter.diagnostics.mode,'serial-fallback');assert.equal(timers.size,0);
 console.log('PASS：成功路径逐字段一致、并行池复用、规模超时、成功后失败仍禁用');
 // 原 15 方块等比放大 6 倍，单部件总点数跨 2048，确保逐件 M1 也触发并行。
 globalThis.setTimeout=original.setTimeout;globalThis.clearTimeout=original.clearTimeout;
 const scale=6,width=96*scale,height=64*scale,rgba=new Uint8ClampedArray(width*height*4).fill(255),mask=new Uint8Array(width*height);
 for(let n=0;n<15;n++){const left=(10+n%5*15)*scale,top=(10+Math.floor(n/5)*15)*scale;for(let y=top;y<top+7*scale;y++)for(let x=left;x<left+7*scale;x++){const i=y*width+x;mask[i]=1;rgba[i*4]=rgba[i*4+1]=rgba[i*4+2]=0;}}
 const input={width,height,rgba,masks:[{label:'text',score:.99,bbox:[5*scale,5*scale,80*scale,50*scale],mask}],options:{tolerance:1}};
 const serial=new StructuredRefitSessions(),base=await serial.run('serial',input,backend),candidate=compactStructuredResult(base,1);
 assert.equal(base.timings.parallelFit.mode,'serial');
 for(const failAt of ['run','refit']){
  reset(failAt==='run'?'error':'ok');const fitter=createParallelPartFitter(),sessions=new StructuredRefitSessions(fitter),run=await sessions.run('test',input,backend);
  assert.ok(created>0,'真实管线必须实际使用并行 fitter');assert.deepEqual(run.plan.parts,base.plan.parts);
  assert.equal(run.timings.parallelFit.mode,failAt==='run'?'serial-fallback':'parallel');
  mode='error';const patch=Object.fromEntries(candidate.parts.map(p=>[p.id,{tolerance:2,smoothing:75}]));
  const refit=await sessions.refit('test',candidate,patch,backend),expected=await serial.refit('serial',candidate,patch,backend);
  assert.equal(refit.svg,expected.svg);assert.deepEqual(refit.candidate,expected.candidate);
  assert.equal(refit.notes.parallelFit.mode,'serial-fallback');assert.match(refit.notes.parallelFit.reason,/原始加载错误/);
  const count=created;await sessions.refit('test',candidate,Object.fromEntries(candidate.parts.map(p=>[p.id,{tolerance:3,smoothing:25}])),backend);
  assert.equal(created,count,'M1后续调节不重建线程');
  console.log(`PASS：${failAt} 首次失败后 run/M1 共用禁用状态、结果逐字段一致及诊断`);
 }
}finally{for(const [key,value] of Object.entries(original))if(value===undefined)delete globalThis[key];else globalThis[key]=value;}
