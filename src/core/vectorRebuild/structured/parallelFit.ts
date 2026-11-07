import type {DrawingPart,DrawingSource} from './types';
import {fitDrawing} from './drawing';

export const PARALLEL_FIT_MAX_WORKERS=16,PARALLEL_FIT_RESERVED_CORES=2;
// 每个线程仅保留一批轮廓；大轮廓独立，小轮廓合批，避免数百次重复克隆元数据。
const PARALLEL_FIT_BATCH_POINTS=2048,PARALLEL_FIT_INFLIGHT_POINTS=262144;
export interface ParallelFitDiagnostics { mode:'parallel'|'serial-fallback'|'serial'; reason?:string; threads?:number }
export type PartFitter = ((source:DrawingSource,tolerance:number,smoothing?:number,onContour?:()=>void)=>Promise<DrawingPart>) & {
  fitSources:(sources:DrawingSource[],tolerance:number,smoothing?:number,onContour?:()=>void)=>Promise<DrawingPart[]>;
  dispose:()=>void;
  readonly diagnostics:ParallelFitDiagnostics; readonly disabled:boolean; readonly lastError?:Error;
};
/** ErrorEvent 的字段通常不可枚举，显式提取，并保留原始事件作为 cause。 */
function workerError(label:string,raw:unknown):Error {
  const event=raw as {message?:unknown;filename?:unknown;lineno?:unknown;colno?:unknown;error?:{message?:unknown;stack?:unknown};stack?:unknown}|null;
  const text=(value:unknown,limit=1000)=>value===undefined?'':String(value).slice(0,limit);
  const details={message:text(event?.message??raw),filename:text(event?.filename),lineno:text(event?.lineno),colno:text(event?.colno),errorMessage:text(event?.error?.message),stack:text(event?.error?.stack??event?.stack,2000)};
  return Object.assign(Error(`${label}：${Object.entries(details).filter(([,v])=>v).map(([k,v])=>`${k}=${v}`).join('；')}`),{cause:raw,details});
}
/** 跨部件按完整原轮廓调度，不切开闭合曲线，不改变拟合公式与最终路径顺序。 */
export function createParallelPartFitter():PartFitter {
  const workers:Worker[]=[];
  let disabled=false,disposed=false,busy=false,lastError:Error|undefined,diagnostics:ParallelFitDiagnostics={mode:'serial'},cancelPending:(()=>void)|undefined;
  const terminate=()=>{for(const worker of workers)worker.terminate();workers.length=0;};
  const dispose=()=>{disposed=true;terminate();cancelPending?.();};
  const fitSources=async(sources:DrawingSource[],tolerance:number,smoothing?:number,onContour?:()=>void):Promise<DrawingPart[]>=>{
    if(disposed)throw new DOMException('部件轮廓拟合已取消','AbortError');
    if(busy)throw Error('部件轮廓拟合仍在运行');
    if(disabled)return fitDrawing(sources,tolerance,smoothing,undefined,onContour);
    const tasks:{source:number;indices:number[];points:number;weight:number}[]=[];
    for(let si=0;si<sources.length;si++){
      let small:typeof tasks[number]|undefined;
      for(const {geometry,index} of sources[si].geometries.map((geometry,index)=>({geometry,index})).sort((a,b)=>b.geometry.points.length-a.geometry.points.length)){
        const points=geometry.points.length;
        if(points>PARALLEL_FIT_BATCH_POINTS){tasks.push({source:si,indices:[index],points,weight:points**2});continue;}
        if(!small||small.points+points>PARALLEL_FIT_BATCH_POINTS){small={source:si,indices:[],points:0,weight:0};tasks.push(small);}
        small.indices.push(index);small.points+=points;small.weight+=points**2;
      }
    }
    const cores=typeof navigator==='undefined'?4:navigator.hardwareConcurrency||4,cap=Math.max(1,Math.min(PARALLEL_FIT_MAX_WORKERS,cores-PARALLEL_FIT_RESERVED_CORES));
    const maxPoints=Math.max(1,...tasks.map(t=>t.points)),threads=Math.min(cap,tasks.length,Math.max(1,Math.floor(PARALLEL_FIT_INFLIGHT_POINTS/maxPoints)));
    if(threads<2){diagnostics={mode:'serial',threads:1};return fitDrawing(sources,tolerance,smoothing,undefined,onContour);}
    tasks.sort((a,b)=>b.weight-a.weight||a.source-b.source||a.indices[0]-b.indices[0]);for(const t of tasks)t.indices.sort((a,b)=>a-b);
    busy=true;let reported=0,timer:ReturnType<typeof setTimeout>|undefined;
    const report=()=>{reported++;onContour?.();};
    try{
      // 池只随本次需求增长，首次小部件不再锁死线程数；上限与在途点数均有界。
      while(workers.length<threads)try{workers.push(new Worker(new URL('./refitGeometryWorker.ts',import.meta.url),{type:'module'}));}catch(error){throw workerError('部件轮廓工作线程创建失败',error);}
      diagnostics={mode:'parallel',threads};
      const paths=sources.map(s=>new Array<DrawingPart['paths'][number]>(s.geometries.length)),parts:(DrawingPart|undefined)[]=sources.map(()=>undefined),alpha=sources.map(s=>s.hasAlphaBase??s.geometries.some(g=>g.role==='base-face'&&g.preserveAlpha));
      const weight=tasks.reduce((n,t)=>n+t.weight,0),timeoutMs=Math.min(600000,Math.max(30000,Math.ceil(weight/threads/100)));
      let next=0;
      await new Promise<void>((resolve,reject)=>{
        cancelPending=()=>reject(new DOMException('部件轮廓拟合已取消','AbortError'));
        timer=setTimeout(()=>reject(Error(`部件轮廓并行拟合超时（${timeoutMs}ms，${tasks.length}批轮廓）`)),timeoutMs);
        Promise.all(workers.slice(0,threads).map(async worker=>{
          while(next<tasks.length){
            const task=tasks[next++],source=sources[task.source];
            const part=await new Promise<DrawingPart>((resolve,reject)=>{
              worker.onmessage=({data}:{data:{part?:DrawingPart;error?:string;contour?:boolean}})=>{
                if(data?.contour){report();return;}
                if(data?.error)reject(workerError('部件轮廓拟合失败',data.error));
                else if(!data?.part||!Array.isArray(data.part.paths)||data.part.paths.length!==task.indices.length)reject(Error('部件轮廓结果无效'));
                else resolve(data.part);
              };
              worker.onerror=event=>{event.preventDefault();reject(workerError('部件轮廓工作线程运行失败',event));};
              worker.onmessageerror=event=>reject(workerError('部件轮廓结果无法读取',event));
              try{worker.postMessage({source:{...source,hasAlphaBase:alpha[task.source],geometries:task.indices.map(i=>source.geometries[i]),laceEntries:[]},tolerance,smoothing,indices:task.indices});}catch(error){reject(workerError('部件轮廓任务发送失败',error));}
            });
            if(disposed)throw new DOMException('部件轮廓拟合已取消','AbortError');
            parts[task.source]??=part;part.paths.forEach((path,i)=>paths[task.source][task.indices[i]]=path);
          }
        })).then(()=>resolve(),reject);
      });
      // 鞋带有交叉关联，仍在父线程按原顺序合成；结果元数据与串行来源相同。
      const result=sources.map((source,i)=>{const base=parts[i]??fitDrawing([{...source,geometries:[],laceEntries:[]}],tolerance,smoothing)[0],laces=source.laceEntries.length?fitDrawing([{...source,geometries:[]}],tolerance,smoothing,undefined,report)[0].paths:[];return {...base,paths:[...paths[i],...laces]};});
      diagnostics={mode:'parallel',threads};return result;
    }catch(error){
      if(disposed)throw new DOMException('部件轮廓拟合已取消','AbortError');
      disabled=true;lastError=error instanceof Error?error:workerError('部件轮廓并行拟合失败',error);diagnostics={mode:'serial-fallback',reason:lastError.message.slice(0,300)};
      terminate();
    }finally{
      if(timer!==undefined)clearTimeout(timer);cancelPending=undefined;busy=false;
      for(const worker of workers){worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;}
    }
    let fallbackCompleted=0;
    return fitDrawing(sources,tolerance,smoothing,undefined,()=>{if(++fallbackCompleted>reported)onContour?.();});
  };
  const fitter=async(source:DrawingSource,tolerance:number,smoothing?:number,onContour?:()=>void)=>(await fitSources([source],tolerance,smoothing,onContour))[0];
  return Object.defineProperties(fitter,{fitSources:{value:fitSources},dispose:{value:dispose},diagnostics:{get:()=>({...diagnostics})},disabled:{get:()=>disabled},lastError:{get:()=>lastError}}) as PartFitter;
}
