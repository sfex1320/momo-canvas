import type {DrawingPart,DrawingSource} from './types';
import {fitDrawing} from './drawing';

export interface ParallelFitDiagnostics { mode:'parallel'|'serial-fallback'|'serial'; reason?:string; threads?:number }
export type PartFitter = ((source:DrawingSource,tolerance:number,smoothing?:number,onContour?:()=>void)=>Promise<DrawingPart>) & {
  readonly diagnostics:ParallelFitDiagnostics; readonly disabled:boolean; readonly lastError?:Error;
};
/** ErrorEvent 的字段通常不可枚举，显式提取，并保留原始事件作为 cause。 */
function workerError(label:string,raw:unknown):Error {
  const event=raw as {message?:unknown;filename?:unknown;lineno?:unknown;colno?:unknown;error?:{message?:unknown;stack?:unknown};stack?:unknown}|null;
  const text=(value:unknown,limit=1000)=>value===undefined?'':String(value).slice(0,limit);
  const details={message:text(event?.message??raw),filename:text(event?.filename),lineno:text(event?.lineno),colno:text(event?.colno),errorMessage:text(event?.error?.message),stack:text(event?.error?.stack??event?.stack,2000)};
  return Object.assign(Error(`${label}：${Object.entries(details).filter(([,v])=>v).map(([k,v])=>`${k}=${v}`).join('；')}`),{cause:raw,details});
}
/** 最多八个轮廓线程；为宿主预留一个逻辑核，父线程终止时一并回收。 */
export function createParallelPartFitter():PartFitter {
  let workers:Worker[]|undefined;
  let disabled=false,lastError:Error|undefined,diagnostics:ParallelFitDiagnostics={mode:'serial'};
  const fitter=async(source:DrawingSource,tolerance:number,smoothing?:number,onContour?:()=>void):Promise<DrawingPart>=>{
    if(disabled)return fitDrawing([source],tolerance,smoothing,undefined,onContour)[0];
    let reported=0;const report=()=>{reported++;onContour?.();};
    let timer:ReturnType<typeof setTimeout>|undefined;
    try {
    if(!workers){
      workers=[];
      // 逐个登记，保证第二个构造失败时也能回收第一个线程。
      for(let i=0,n=Math.min(8,Math.max(2,(navigator.hardwareConcurrency||4)-1),source.geometries.length);i<n;i++){
        try{workers.push(new Worker(new URL('./refitGeometryWorker.ts',import.meta.url),{type:'module'}));}
        catch(error){throw workerError('部件轮廓工作线程创建失败',error);}
      }
    }
    const jobs=workers.map(()=>({indices:[] as number[],weight:0}));
    for(const {geometry,index} of source.geometries.map((geometry,index)=>({geometry,index})).sort((a,b)=>b.geometry.points.length-a.geometry.points.length)){
      const job=jobs.reduce((a,b)=>a.weight<=b.weight?a:b);job.indices.push(index);job.weight+=geometry.points.length**2;
    }
    for(const job of jobs)job.indices.sort((a,b)=>a-b);
    diagnostics={mode:'parallel',threads:jobs.filter(j=>j.indices.length>0).length};
    // 单部件总时限：至少30秒，并随最重分片的点数平方增长（DP 的主要规模）。
    const timeoutMs=Math.min(600000,Math.max(30000,Math.ceil(Math.max(0,...jobs.map(job=>job.weight))/100)));
    const parts=await new Promise<DrawingPart[]>((resolve,reject)=>{
    timer=setTimeout(()=>reject(Error(`部件轮廓并行拟合超时（${timeoutMs}ms，${source.geometries.length}条轮廓）`)),timeoutMs);
    Promise.all(workers!.map((worker,index)=>new Promise<DrawingPart>((resolve,reject)=>{
      worker.onmessage=({data}:{data:{part?:DrawingPart;error?:string;contour?:boolean}})=>{
        if(data?.contour){report();return;}
        if(data?.error)reject(workerError('部件轮廓拟合失败',data.error));
        else if(!data?.part||!Array.isArray(data.part.paths)||data.part.paths.length!==jobs[index].indices.length)reject(Error('部件轮廓结果无效'));
        else resolve(data.part);
      };
      worker.onerror=event=>{event.preventDefault();reject(workerError('部件轮廓工作线程运行失败',event));};
      worker.onmessageerror=event=>reject(workerError('部件轮廓结果无法读取',event));
      const indices=jobs[index].indices;
      try{worker.postMessage({source:{...source,hasAlphaBase:source.hasAlphaBase??source.geometries.some(g=>g.role==='base-face'&&g.preserveAlpha),geometries:indices.map(i=>source.geometries[i]),laceEntries:[]},tolerance,smoothing,indices});}
      catch(error){reject(workerError('部件轮廓任务发送失败',error));}
    }))).then(resolve,reject);
    });
    // 鞋带是有交叉关联的复合笔画，仍按原顺序在父线程处理。
    const laces=source.laceEntries.length?fitDrawing([{...source,geometries:[]}],tolerance,smoothing,undefined,report)[0].paths:[];
    const paths=parts.flatMap((p,group)=>p.paths.map((path,i)=>({path,index:jobs[group].indices[i]}))).sort((a,b)=>a.index-b.index).map(p=>p.path);
    diagnostics={mode:'parallel',threads:jobs.filter(j=>j.indices.length>0).length};
    return {...parts[0],paths:[...paths,...laces]};
    } catch(error) {
      disabled=true;lastError=error instanceof Error?error:workerError('部件轮廓并行拟合失败',error);
      diagnostics={mode:'serial-fallback',reason:lastError.message.slice(0,300)};
      // 首次失败永久关闭本 fitter 的池；串行仍用完全相同的输入和拟合公式。
      for(const worker of workers??[])worker.terminate();
    } finally {
      if(timer!==undefined)clearTimeout(timer);
      for(const worker of workers??[]){worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;}
      if(disabled)workers=undefined;
    }
    // 部分轮廓已上报后发生回退时，串行补跑只推进尚未计入的完成数。
    let fallbackCompleted=0;
    return fitDrawing([source],tolerance,smoothing,undefined,()=>{if(++fallbackCompleted>reported)onContour?.();})[0];
  };
  return Object.defineProperties(fitter,{diagnostics:{get:()=>({...diagnostics})},disabled:{get:()=>disabled},lastError:{get:()=>lastError}}) as PartFitter;
}
