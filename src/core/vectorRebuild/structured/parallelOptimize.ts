/** 原路径彼此独立：只并行生成候选，合并/退回仍按原部件、路径顺序执行。 */
import type { DrawingPath } from './types';
import { optimizePathCandidate } from './optimize';
import { PARALLEL_FIT_MAX_WORKERS, PARALLEL_FIT_RESERVED_CORES, type ParallelFitDiagnostics } from './parallelFit';

// 候选路径比原轮廓轻，限制到六路以免线程启动/元数据复制抵消收益。
const MAX_WORKERS=6,BATCH_SEGMENTS=128,INFLIGHT_SEGMENTS=16384;
export interface PathOptimizationTimes { refit:number; simplify:number; pathGuard:number }
export interface PathOptimizationBatch { paths:DrawingPath[]; times:PathOptimizationTimes }
export interface PathOptimizer {
  fit(paths:DrawingPath[],tolerance:number):Promise<PathOptimizationBatch>;
  dispose():void;
  readonly diagnostics:ParallelFitDiagnostics;
}
export function optimizePathBatch(paths:DrawingPath[],tolerance:number):PathOptimizationBatch {
  const times:PathOptimizationTimes={refit:0,simplify:0,pathGuard:0};
  return {paths:paths.map(path=>optimizePathCandidate(path,tolerance,times)),times};
}
/** 与几何拟合相同的核数预留；批大小、在途几何和超时都有上限。 */
export function createParallelPathOptimizer():PathOptimizer {
  const workers:Worker[]=[];let disposed=false,disabled=false,busy=false,cancelPending:(()=>void)|undefined;
  let diagnostics:ParallelFitDiagnostics={mode:'serial',threads:1};
  const terminate=()=>{for(const worker of workers)worker.terminate();workers.length=0;};
  const dispose=()=>{disposed=true;terminate();cancelPending?.();};
  const fit=async(paths:DrawingPath[],tolerance:number):Promise<PathOptimizationBatch>=>{
    if(disposed)throw new DOMException('结构优化已取消','AbortError');
    if(busy)throw Error('结构优化仍在运行');
    if(disabled)return optimizePathBatch(paths,tolerance);
    const tasks:{indices:number[];segments:number;weight:number}[]=[];let small:typeof tasks[number]|undefined;
    for(const {path,index} of paths.map((path,index)=>({path,index})).sort((a,b)=>b.path.segments.length-a.path.segments.length||a.index-b.index)){
      const segments=path.segments.length;
      if(segments>BATCH_SEGMENTS){tasks.push({indices:[index],segments,weight:segments**2});continue;}
      if(!small||small.segments+segments>BATCH_SEGMENTS){small={indices:[],segments:0,weight:0};tasks.push(small);}
      small.indices.push(index);small.segments+=segments;small.weight+=segments**2;
    }
    const cores=typeof navigator==='undefined'?4:navigator.hardwareConcurrency||4;
    const cap=Math.max(1,Math.min(MAX_WORKERS,PARALLEL_FIT_MAX_WORKERS,cores-PARALLEL_FIT_RESERVED_CORES));
    const threads=Math.min(cap,tasks.length,Math.max(1,Math.floor(INFLIGHT_SEGMENTS/Math.max(1,...tasks.map(t=>t.segments)))));
    if(threads<2){diagnostics={mode:'serial',threads:1};return optimizePathBatch(paths,tolerance);}
    busy=true;let timer:ReturnType<typeof setTimeout>|undefined;
    try{
      if(typeof Worker==='undefined')throw Error('当前环境不支持 Worker');
      while(workers.length<threads)workers.push(new Worker(new URL('./optimizePathWorker.ts',import.meta.url),{type:'module'}));
      diagnostics={mode:'parallel',threads};tasks.sort((a,b)=>b.weight-a.weight||a.indices[0]-b.indices[0]);
      const result=new Array<DrawingPath>(paths.length),times:PathOptimizationTimes={refit:0,simplify:0,pathGuard:0};let next=0;
      const timeoutMs=Math.min(600000,Math.max(30000,Math.ceil(tasks.reduce((n,t)=>n+t.weight,0)/threads/10)));
      await new Promise<void>((resolve,reject)=>{
        cancelPending=()=>reject(new DOMException('结构优化已取消','AbortError'));
        timer=setTimeout(()=>reject(Error(`结构优化并行计算超时（${timeoutMs}ms）`)),timeoutMs);
        Promise.all(workers.slice(0,threads).map(async worker=>{
          while(next<tasks.length){
            const task=tasks[next++];task.indices.sort((a,b)=>a-b);
            const batch=await new Promise<PathOptimizationBatch>((resolve,reject)=>{
              worker.onmessage=({data}:{data:PathOptimizationBatch&{error?:string}})=>{
                if(data?.error)reject(Error(data.error));
                else if(!Array.isArray(data?.paths)||data.paths.length!==task.indices.length||!data.times||(['refit','simplify','pathGuard'] as const).some(k=>!Number.isFinite(data.times[k])||data.times[k]<0))reject(Error('结构优化线程返回无效结果'));
                else resolve(data);
              };
              worker.onerror=event=>{event.preventDefault();reject(Error(`结构优化线程失败：${event.message||'无法加载'} ${event.filename||''}:${event.lineno||0}`));};
              worker.onmessageerror=()=>reject(Error('结构优化线程结果无法读取'));
              try{worker.postMessage({paths:task.indices.map(i=>paths[i]),tolerance});}catch(error){reject(error);}
            });
            if(disposed)throw new DOMException('结构优化已取消','AbortError');
            batch.paths.forEach((path,i)=>result[task.indices[i]]=path);
            for(const key of ['refit','simplify','pathGuard'] as const)times[key]+=batch.times[key];
          }
        })).then(()=>resolve(),reject);
      });
      return {paths:result,times};
    }catch(error){
      if(disposed)throw new DOMException('结构优化已取消','AbortError');
      if(error instanceof DOMException&&error.name==='AbortError')throw error;
      disabled=true;diagnostics={mode:'serial-fallback',threads:1,reason:(error instanceof Error?error.message:String(error)).slice(0,300)};terminate();
    }finally{
      if(timer!==undefined)clearTimeout(timer);cancelPending=undefined;busy=false;
      for(const worker of workers){worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;}
    }
    return optimizePathBatch(paths,tolerance);
  };
  return {fit,dispose,get diagnostics(){return {...diagnostics};}};
}
