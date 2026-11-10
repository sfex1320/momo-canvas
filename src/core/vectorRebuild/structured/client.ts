import type { ProgressListener, StructuredRedrawInput, StructuredRedrawResult, WorkerRequest, WorkerResponse, PartAdjustments } from './types';
import type { StructuredCandidate } from '../structuredCandidate';
import type { RefitResult } from './refit';
import { cacheHash, retainedBytes, structuredInputCache, STRUCTURED_CACHE_IMAGES, STRUCTURED_RETAINED_BYTES } from './stageCache';
import type { OptimizationTiming } from './optimizationTiming';
// 最多八个只读报告，随本页生命周期保留；不进入持久候选或像素缓存。
const optimizationReports=new Map<string,OptimizationTiming>();
export function optimizationParallelLabel(id:string):string {
  const p=optimizationReports.get(id)?.parallel;
  return p?`（${p.mode==='parallel'?'并行 ×'+p.threads:'串行'}${p.reason?'，回退：'+p.reason:''}）`:'';
}
type Entry={worker:Worker;busy:boolean;bytes:number};
const workers=new Map<string,Entry>(),sources=new Map<string,string>(),imageOrder=new Map<string,true>();
function touchImage(source:string){imageOrder.delete(source);imageOrder.set(source,true);}
structuredInputCache.onAccess=source=>{touchImage(source);trim();};
const checkpoints=new Map<string,import('./refit').RefitCheckpoint>();
function sourceFor(id:string){return sources.get(id)??id;}
function bind(id:string,source:string){sources.delete(id);sources.set(id,source);while(sources.size>128)sources.delete(sources.keys().next().value!);}
export function releaseStructuredSession(id:string){checkpoints.delete(id);const entry=workers.get(sourceFor(id));if(entry&&!entry.busy)entry.worker.postMessage({type:'release',candidateId:id});}
function discard(source:string){imageOrder.delete(source);const entry=workers.get(source);entry?.worker.terminate();workers.delete(source);structuredInputCache.delete(source);for(const [id,key] of sources)if(key===source)checkpoints.delete(id);}
export function structuredCacheStats(){
  const workerBytes=[...workers.values()].reduce((n,e)=>n+e.bytes,0),checkpointBytes=retainedBytes([...checkpoints.values()]),inputBytes=structuredInputCache.bytes;
  return {workerCount:workers.size,imageCount:[...imageOrder.keys()].filter(source=>workers.has(source)||structuredInputCache.hasImage(source)).length,workerBytes,checkpointBytes,inputBytes,totalBytes:workerBytes+checkpointBytes+inputBytes,limitBytes:STRUCTURED_RETAINED_BYTES};
}
function trim(){
  const bytes=()=>structuredInputCache.bytes+[...workers.values()].reduce((n,e)=>n+e.bytes,0)+retainedBytes([...checkpoints.values()]);
  for(const source of imageOrder.keys())if(!workers.has(source)&&!structuredInputCache.hasImage(source))imageOrder.delete(source);
  for(const source of imageOrder.keys())if((imageOrder.size>STRUCTURED_CACHE_IMAGES||bytes()>STRUCTURED_RETAINED_BYTES)&&!workers.get(source)?.busy)discard(source);
}
// 检查点淘汰只释放内存，不终止其它在途请求。
function remember(id:string,value:import('./refit').RefitCheckpoint){checkpoints.delete(id);checkpoints.set(id,value);while(checkpoints.size>2)checkpoints.delete(checkpoints.keys().next().value!);}
function entryFor(id:string){
  const source=sourceFor(id);let entry=workers.get(source);
  if(!entry){entry={worker:new Worker(new URL('./structuredWorker.ts',import.meta.url),{type:'module'}),busy:false,bytes:0};workers.set(source,entry);}
  workers.delete(source);workers.set(source,entry);touchImage(source);return entry;
}
function request<T>(id:string,message:WorkerRequest,options:{signal?:AbortSignal;onProgress?:ProgressListener;recover?:()=>Promise<StructuredRedrawInput>}={}){
  let cancel=()=>{},canceled=false;
  const promise=new Promise<T>((resolve,reject)=>{
    if(options.signal?.aborted){reject(new DOMException('结构化重绘已取消','AbortError'));return;}
    let entry:Entry;try{entry=entryFor(id);}catch{reject(Error('无法创建结构化重绘工作线程，请检查浏览器支持'));return;}
    if(entry.busy){reject(Error('此候选正在调节，请等待当前部件完成'));return;}entry.busy=true;trim();
    const worker=entry.worker;let settled=false,optimization:OptimizationTiming|undefined;if(message.type==='run')optimizationReports.delete(id);
    const finish=(error?:Error,result?:T)=>{
      if(settled)return;settled=true;entry.busy=false;worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;options.signal?.removeEventListener('abort',cancel);
      if(error){discard(sourceFor(id));reject(error);}else {trim();resolve(result!);}
    };
    cancel=()=>{canceled=true;optimizationReports.delete(id);finish(new DOMException('结构化重绘已取消','AbortError'));};
    worker.onmessage=async({data}:MessageEvent<WorkerResponse>)=>{
      if(settled)return;
      try{
        if(data.type==='progress'){if(data.progress.optimization)optimization=data.progress.optimization;options.onProgress?.(data.progress);}
        else if(data.type==='cacheMiss'){
          if(message.type!=='refitParts'||!options.recover)throw Error('结构化会话缓存缺失，无法读取原图');
          options.onProgress?.({stage:'主色',completed:0,total:1,detail:'会话已释放，正在按原图恢复；耗时可能接近首次重建'});
          const input=await options.recover();if(!settled)worker.postMessage({...message,input});
        }else if(data.type==='error')finish(Error(data.error));
        else if(data.type==='result'||data.type==='refitResult'){if(data.type==='result'&&optimization){optimizationReports.set(id,optimization);while(optimizationReports.size>8)optimizationReports.delete(optimizationReports.keys().next().value!);}entry.bytes=(data as WorkerResponse&{retainedBytes?:number}).retainedBytes??entry.bytes;if(data.checkpoint)remember(id,data.checkpoint);finish(undefined,data.result as T);}
        else finish(Error('结构化重绘返回无效消息'));
      }catch(error){finish(error instanceof Error?error:Error('结构化重绘进度处理失败'));}
    };
    worker.onerror=()=>finish(Error('结构化重绘工作线程运行失败'));
    worker.onmessageerror=()=>finish(Error('结构化重绘结果无法读取'));
    options.signal?.addEventListener('abort',cancel,{once:true});
    try{const checkpoint=checkpoints.get(id);worker.postMessage(message.type==='refitParts'&&checkpoint?{...message,checkpoint}:message);}catch{finish(Error('结构化重绘输入无法发送'));}
  });
  // Worker 完成和消费结果之间仍可能取消；同轮微任务内的取消优先。
  const delivered=promise.then(async result=>{
    await Promise.resolve();
    if(canceled||options.signal?.aborted)throw new DOMException('结构化重绘已取消','AbortError');
    return result;
  });
  return {promise:delivered,cancel:()=>{canceled=true;cancel();}};
}
export function startStructuredRedraw(input:StructuredRedrawInput,options:{candidateId?:string;sourceHash?:string;signal?:AbortSignal;onProgress?:ProgressListener}={}){
  const candidateId=options.candidateId??crypto.randomUUID();let active:ReturnType<typeof request<StructuredRedrawResult>>|undefined,canceled=false;
  const launch=(source:string)=>{if(canceled||options.signal?.aborted)return Promise.reject(new DOMException('结构化重绘已取消','AbortError'));bind(candidateId,source);active=request<StructuredRedrawResult>(candidateId,{type:'run',candidateId,input},options);return active.promise;};
  const promise=options.sourceHash?launch(options.sourceHash):cacheHash(input.rgba).then(hash=>launch(input.width+'x'+input.height+':'+hash));
  return {promise,cancel:()=>{canceled=true;active?.cancel();}};
}
export function startRefitParts(candidateId:string,candidate:StructuredCandidate,adjustments:PartAdjustments,options:{signal?:AbortSignal;qualityParts?:string[];onProgress?:ProgressListener;recover:()=>Promise<StructuredRedrawInput>}){
  return request<RefitResult>(candidateId,{type:'refitParts',candidateId,candidate,adjustments,qualityParts:options.qualityParts},options);
}

/** 收尾线程仅存活到本次结果交付/取消；不占用可恢复的拟合会话。 */
export async function prepareStructuredOutput(input:import('../structuredRender').StructuredOutputRequest,options:{signal?:AbortSignal;onProgress?:(message:string)=>void}={}):Promise<import('../structuredRender').PreparedStructuredOutput> {
  options.signal?.throwIfAborted();
  if(typeof Worker==='undefined'){
    await new Promise<void>(resolve=>setTimeout(resolve,0));options.signal?.throwIfAborted();
    return (await import('../structuredRender')).prepareStructuredOutputLocal(input,options.signal,options.onProgress);
  }
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('../structuredRender.ts',import.meta.url),{type:'module'});
    let settled=false;
    const finish=(error?:unknown,value?:import('../structuredRender').PreparedStructuredOutput)=>{
      if(settled)return;settled=true;options.signal?.removeEventListener('abort',abort);worker.terminate();
      error?reject(error):resolve(value!);
    };
    const abort=()=>finish(new DOMException('结构化结果保存已取消','AbortError'));
    worker.onmessage=({data})=>{
      try{if(data.stage)options.onProgress?.(data.stage);else if(data.error)finish(Error(data.error));else if(data.value)finish(undefined,data.value);else finish(Error('结构化结果消息无效'));}
      catch(e){finish(e);}
    };
    worker.onerror=()=>finish(Error('结构化结果工作线程运行失败'));
    worker.onmessageerror=()=>finish(Error('结构化结果无法读取'));
    options.signal?.addEventListener('abort',abort,{once:true});
    try{if(options.signal?.aborted)abort();else worker.postMessage(input);}catch(e){finish(e);}
  });
}
