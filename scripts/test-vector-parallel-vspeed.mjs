/** 真子 Worker 的跨部件调度、首小后大扩池、路径逐项一致与主动取消回收。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {browserHarness,evidence} from './vector-vspeed-utils.mjs';
const harness=await browserHarness(`
import {createParallelPartFitter} from '/src/core/vectorRebuild/structured/parallelFit.ts';
import {fitDrawing} from '/src/core/vectorRebuild/structured/drawing.ts';
const source=(id,count)=>({id,index:0,part:'部件',label:'部件',detection:null,semanticNotes:[],bbox:[0,0,100,100],geometries:Array.from({length:count},(_,i)=>({role:i%2?'face':'silhouette',color:i%2?'#ffffff':'#000000',closed:true,materialSide:1,points:Array.from({length:64},(_,j)=>[50+i*2+Math.cos(j/64*Math.PI*2)*(12+i),50+Math.sin(j/64*Math.PI*2)*(8+i)])})),laceEntries:[],laceColor:'#000000',crossings:[],strokeCalibrations:[],hasFaces:true});
window.test=async()=>{
 const fitter=createParallelPartFitter(),first=source('first',2),large=source('large',48),sources=[source('a',1),source('b',1),source('c',3)],original=globalThis.Worker;
 let created=0,terminated=0,maxLive=0;globalThis.Worker=class extends original{constructor(...a){super(...a);created++;maxLive=Math.max(maxLive,created-terminated);}terminate(){terminated++;return super.terminate();}};
 try{
  const firstResult=await fitter(first,1),firstDiagnostics=fitter.diagnostics,largeResult=await fitter(large,1),largeDiagnostics=fitter.diagnostics;
  const batch=typeof fitter.fitSources==='function'?await fitter.fitSources(sources,1):undefined,batchDiagnostics=fitter.diagnostics;
  const many=Array.from({length:20},(_,i)=>source('many-'+i,1)),manyResult=typeof fitter.fitSources==='function'?await fitter.fitSources(many,1):undefined,manyDiagnostics=fitter.diagnostics;
  const alpha=source('alpha',40);alpha.geometries[0]={...alpha.geometries[0],role:'base-face',preserveAlpha:true};alpha.geometries[39].description='原像素墨迹';
  const alphaResult=await fitter(alpha,1);
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const result={firstEqual:equal(firstResult,fitDrawing([first],1)[0]),largeEqual:equal(largeResult,fitDrawing([large],1)[0]),batchEqual:equal(batch,fitDrawing(sources,1)),manyEqual:equal(manyResult,fitDrawing(many,1)),alphaEqual:equal(alphaResult,fitDrawing([alpha],1)[0]),firstDiagnostics,largeDiagnostics,batchDiagnostics,manyDiagnostics,hasDispose:typeof fitter.dispose==='function',hardwareConcurrency:navigator.hardwareConcurrency};
  if(fitter.dispose){const pending=fitter(large,1);fitter.dispose();result.canceled=await pending.then(()=>'',e=>e.name);}
  const CountingWorker=globalThis.Worker;globalThis.Worker=class extends CountingWorker{postMessage(){throw Error('测试：无法克隆部件轮廓');}};
  const failed=createParallelPartFitter();try{const fallback=await failed.fitSources(sources,1);result.fallbackEqual=equal(fallback,fitDrawing(sources,1));result.fallbackDiagnostics=failed.diagnostics;result.failedDisabled=failed.disabled;}finally{failed.dispose();globalThis.Worker=CountingWorker;}
  return {...result,created,terminated,maxLive};
 }finally{fitter.dispose?.();globalThis.Worker=original;}
};window.ready=true;`,{name:'parallel-fit'});
try{
 const result=await harness.page.evaluate(()=>window.test());await fs.writeFile(path.join(evidence,'parallel-fit.json'),JSON.stringify(result,null,2));
 assert.equal(result.firstEqual,true);assert.equal(result.largeEqual,true);assert.equal(result.batchEqual,true,'跨部件调度结果须与串行全部字段一致');assert.equal(result.manyEqual,true);assert.equal(result.alphaEqual,true,'拆批仍使用整个部件的 Alpha 底形判定');
 assert.equal(result.fallbackEqual,true);assert.equal(result.failedDisabled,true);assert.equal(result.fallbackDiagnostics.mode,'serial-fallback');assert.match(result.fallbackDiagnostics.reason,/无法克隆部件轮廓/);
 const cap=Math.max(1,Math.min(16,result.hardwareConcurrency-2));assert.ok(result.largeDiagnostics.threads>result.firstDiagnostics.threads,'首次小部件不能锁住后续池大小');assert.ok(result.largeDiagnostics.threads<=cap);assert.ok(result.batchDiagnostics.threads>1);
 assert.equal(result.manyDiagnostics.threads,Math.min(cap,20));assert.equal(result.hasDispose,true);assert.equal(result.canceled,'AbortError');assert.equal(result.created,result.terminated);assert.ok(result.maxLive<=cap);assert.deepEqual(harness.errors,[]);console.log('PASS：串并行路径全等、动态扩池、跨部件调度、最多16线程及取消回收');
}finally{await harness.close();}
