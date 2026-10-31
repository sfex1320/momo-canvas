import type { ProgressListener, StructuredRedrawInput, StructuredRedrawResult, WorkerResponse } from './types';

/** 不转移调用方像素所有权；取消、成功和异常都会释放本次 Worker 与监听器。 */
export function startStructuredRedraw(input: StructuredRedrawInput, options: {signal?: AbortSignal; onProgress?: ProgressListener} = {}): {promise: Promise<StructuredRedrawResult>; cancel: ()=>void} {
  let cancel = () => {};
  const promise = new Promise<StructuredRedrawResult>((resolve,reject)=>{
    if(options.signal?.aborted){reject(new DOMException('结构化重绘已取消','AbortError'));return;}
    let worker: Worker;
    try { worker=new Worker(new URL('./structuredWorker.ts',import.meta.url),{type:'module'}); }
    catch { reject(Error('无法创建结构化重绘工作线程，请检查浏览器支持'));return; }
    let settled=false;
    const finish=(error?: Error,result?: StructuredRedrawResult)=>{
      if(settled)return;settled=true;worker.terminate();options.signal?.removeEventListener('abort',cancel);
      if(error)reject(error);else resolve(result!);
    };
    cancel=()=>finish(new DOMException('结构化重绘已取消','AbortError'));
    worker.onmessage=({data}: MessageEvent<WorkerResponse>)=>{
      if(settled)return;
      if(data.type==='progress'){try{options.onProgress?.(data.progress);}catch{finish(Error('结构化重绘进度处理失败'));}}
      else if(data.type==='result')finish(undefined,data.result);
      else if(data.type==='error')finish(Error(data.error));
      else finish(Error('结构化重绘返回无效消息'));
    };
    worker.onerror=()=>finish(Error('结构化重绘工作线程运行失败'));
    worker.onmessageerror=()=>finish(Error('结构化重绘结果无法读取'));
    options.signal?.addEventListener('abort',cancel,{once:true});
    try{worker.postMessage({type:'run',input});}catch{finish(Error('结构化重绘输入无法发送'));}
  });
  return {promise,cancel:()=>cancel()};
}
