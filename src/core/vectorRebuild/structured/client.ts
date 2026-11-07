import type { ProgressListener, StructuredRedrawInput, StructuredRedrawResult, WorkerRequest, WorkerResponse, PartAdjustments } from './types';
import type { StructuredCandidate } from '../structuredCandidate';
import type { RefitResult } from './refit';
type Entry={worker:Worker;busy:boolean;ready?:boolean};
const workers=new Map<string,Entry>();
const checkpoints=new Map<string,import('./refit').RefitCheckpoint>();
export function releaseStructuredSession(id:string){const entry=workers.get(id);entry?.worker.terminate();workers.delete(id);checkpoints.delete(id);}
// 检查点的淘汰只释放内存；Worker 池已有独立的空闲淘汰，不能终止其它在途请求。
function remember(id:string,value:import('./refit').RefitCheckpoint){checkpoints.delete(id);checkpoints.set(id,value);while(checkpoints.size>2)checkpoints.delete(checkpoints.keys().next().value!);}
function entryFor(id:string){
  let entry=workers.get(id);
  if(!entry){entry={worker:new Worker(new URL('./structuredWorker.ts',import.meta.url),{type:'module'}),busy:false};workers.set(id,entry);}
  workers.delete(id);workers.set(id,entry);
  for(const [key,value] of workers)if(workers.size>2&&key!==id&&!value.busy)releaseStructuredSession(key);
  return entry;
}
function request<T>(id:string,message:WorkerRequest,options:{signal?:AbortSignal;onProgress?:ProgressListener;recover?:()=>Promise<StructuredRedrawInput>}={}){
  let cancel=()=>{},canceled=false;
  const promise=new Promise<T>((resolve,reject)=>{
    if(options.signal?.aborted){reject(new DOMException('结构化重绘已取消','AbortError'));return;}
    let entry:Entry;try{entry=entryFor(id);}catch{reject(Error('无法创建结构化重绘工作线程，请检查浏览器支持'));return;}
    if(entry.busy){reject(Error('此候选正在调节，请等待当前部件完成'));return;}entry.busy=true;
    const worker=entry.worker;let settled=false;
    const finish=(error?:Error,result?:T)=>{
      if(settled)return;settled=true;entry.busy=false;worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;options.signal?.removeEventListener('abort',cancel);
      if(error){worker.terminate();workers.delete(id);reject(error);}else {for(const [key,value] of workers)if(workers.size>2&&key!==id&&!value.busy)releaseStructuredSession(key);resolve(result!);}
    };
    cancel=()=>{canceled=true;finish(new DOMException('结构化重绘已取消','AbortError'));};
    worker.onmessage=async({data}:MessageEvent<WorkerResponse>)=>{
      if(settled)return;
      try{
        if(data.type==='progress')options.onProgress?.(data.progress);
        else if(data.type==='cacheMiss'){
          if(message.type!=='refitParts'||!options.recover)throw Error('结构化会话缓存缺失，无法读取原图');
          options.onProgress?.({stage:'主色',completed:0,total:1,detail:'会话已释放，正在按原图恢复；耗时可能接近首次重建'});
          const input=await options.recover();if(!settled)worker.postMessage({...message,input});
        }else if(data.type==='error')finish(Error(data.error));
        else if(data.type==='result'||data.type==='refitResult'){entry.ready=true;if(data.checkpoint)remember(id,data.checkpoint);finish(undefined,data.result as T);}
        else finish(Error('结构化重绘返回无效消息'));
      }catch(error){finish(error instanceof Error?error:Error('结构化重绘进度处理失败'));}
    };
    worker.onerror=()=>finish(Error('结构化重绘工作线程运行失败'));
    worker.onmessageerror=()=>finish(Error('结构化重绘结果无法读取'));
    options.signal?.addEventListener('abort',cancel,{once:true});
    try{const checkpoint=!entry.ready?checkpoints.get(id):undefined;worker.postMessage(message.type==='refitParts'&&checkpoint?{...message,checkpoint}:message);}catch{finish(Error('结构化重绘输入无法发送'));}
  });
  // Worker 完成和消费结果之间仍可能取消；同轮微任务内的取消优先。
  const delivered=promise.then(async result=>{
    await Promise.resolve();
    if(canceled||options.signal?.aborted)throw new DOMException('结构化重绘已取消','AbortError');
    return result;
  });
  return {promise:delivered,cancel:()=>{canceled=true;cancel();}};
}
export function startStructuredRedraw(input:StructuredRedrawInput,options:{candidateId?:string;signal?:AbortSignal;onProgress?:ProgressListener}={}){
  const candidateId=options.candidateId??crypto.randomUUID();
  return request<StructuredRedrawResult>(candidateId,{type:'run',candidateId,input},options);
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
