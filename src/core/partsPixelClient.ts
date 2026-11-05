/** 有界 module Worker 池；同一总稿固定槽位、只传一次字节，高清件不跨操作缓存。 */
import {imageFingerprint as imageKey} from './imageKey';
import {imagePixelBytes,readImagePixels,type PixelResource} from './imagePixels';
import type {PartsPixelTask,PartsPixelTasks,PartsPixelResults} from './partsPixelWorker';
type Entry={worker:Worker;busy:boolean;key?:string;pixels:number;used:number;sheetUsed:number;timer?:ReturnType<typeof setTimeout>;cancel?:()=>void};
type Pending={task:PartsPixelTask;signal?:AbortSignal;resolve:(value:unknown)=>void;reject:(e:unknown)=>void;abort:()=>void;settled:boolean;entry?:Entry};
const entries:Entry[]=[],queue:Pending[]=[],pins=new Map<string,number>();let unavailable=false;
let mainExecutor:Promise<ReturnType<typeof import('./partsPixelWorker')['createPartsPixelExecutor']>>|undefined,mainTimer:ReturnType<typeof setTimeout>|undefined;
const abortError=()=>new DOMException('拆件像素处理已取消','AbortError');
const supported=()=>!unavailable&&typeof Worker!=='undefined'&&typeof OffscreenCanvas!=='undefined'&&typeof createImageBitmap!=='undefined';
const limit=()=>Math.max(0,Math.min(2,(typeof navigator==='undefined'?2:navigator.hardwareConcurrency||2)-1));
function remove(entry:Entry){clearTimeout(entry.timer);entry.worker.terminate();const n=entries.indexOf(entry);if(n>=0)entries.splice(n,1);}
function idle(entry:Entry){clearTimeout(entry.timer);if(!entry.key||!pins.has(entry.key))entry.timer=setTimeout(()=>remove(entry),15_000);}
function idleMain(){clearTimeout(mainTimer);if(!pins.size&&mainExecutor){const execute=mainExecutor;mainTimer=setTimeout(()=>{void execute.then(e=>e.clear());if(mainExecutor===execute)mainExecutor=undefined;},15_000);}}
/** 模型等待期间保留本批总稿；批量结束才开始空闲回收计时。 */
export function retainPartsPixelSheet(src:string){const key=imageKey(src)!;pins.set(key,(pins.get(key)??0)+1);let released=false;return ()=>{if(released)return;released=true;const n=(pins.get(key)??1)-1;if(n)pins.set(key,n);else pins.delete(key);for(const e of entries)if(!e.busy&&e.key===key)idle(e);idleMain();};}
export function releasePartsPixelWorkers(){for(const job of [...queue])job.abort();for(const e of [...entries]){if(e.cancel)e.cancel();else remove(e);}clearTimeout(mainTimer);void mainExecutor?.then(e=>e.clear());mainExecutor=undefined;}
const resources=['sheet','image','repaired','maskImage'] as const;
function evict(){let pixels=entries.reduce((n,e)=>n+e.pixels,0);for(const e of [...entries].sort((a,b)=>a.sheetUsed-b.sheetUsed)){if(pixels<=60_000_000)break;if(e.busy)continue;pixels-=e.pixels;e.pixels=0;e.key=undefined;e.worker.postMessage({type:'releaseCache'});}}
async function fallback(task:PartsPixelTask,signal?:AbortSignal){signal?.throwIfAborted();clearTimeout(mainTimer);mainExecutor??=import('./partsPixelWorker').then(({createPartsPixelExecutor})=>createPartsPixelExecutor(r=>readImagePixels(r.src!,r),2));const execute=await mainExecutor;try{const result=await execute.run(task);signal?.throwIfAborted();return result;}finally{idleMain();}}
function pump(){
  for(const job of [...queue]){
    if(job.settled)continue;
    const sheet='sheet' in job.task?job.task.sheet:undefined,key=sheet?.key;
    let entry=key?entries.find(e=>e.key===key):undefined;if(entry?.busy)continue;
    const idleEntry=entries.filter(e=>!e.busy).sort((a,b)=>(key?a.sheetUsed-b.sheetUsed:a.used-b.used))[0];
    if(!key||entries.length>=limit()||!idleEntry?.key)entry??=idleEntry;
    if(!entry&&entries.length<limit()){
      try{entry={worker:new Worker(new URL('./partsPixelWorker.ts',import.meta.url),{type:'module'}),busy:false,pixels:0,used:0,sheetUsed:0};entries.push(entry);}catch{unavailable=true;}
    }
    if(!entry){if(unavailable||limit()===0){queue.splice(queue.indexOf(job),1);void fallback(job.task,job.signal).then(job.resolve,job.reject).finally(()=>{job.settled=true;job.signal?.removeEventListener('abort',job.abort);});}continue;}
    queue.splice(queue.indexOf(job),1);job.entry=entry;entry.busy=true;if(key&&entry.key!==key){entry.key=key;entry.pixels=0;}clearTimeout(entry.timer);const active=entry;
    const finish=(error?:unknown,value?:unknown,broken=false)=>{
      if(job.settled)return;job.settled=true;job.signal?.removeEventListener('abort',job.abort);active.cancel=undefined;active.worker.onmessage=null;active.worker.onerror=null;active.worker.onmessageerror=null;
      if(broken)remove(active);else {active.busy=false;active.used=Date.now();if(key)active.sheetUsed=active.used;idle(active);evict();}
      if(error)job.reject(error);else job.resolve(value);pump();
    };
    active.cancel=()=>finish(abortError(),undefined,true);
    const broken=()=>{if(job.settled)return;unavailable=true;remove(active);void fallback(job.task,job.signal).then(v=>finish(undefined,v,true),e=>finish(e,undefined,true));};
    active.worker.onmessage=({data})=>{if(data.unavailable){broken();return;}if(data.cache){active.key=data.cache.key;active.pixels=data.cache.pixels;}else{active.key=undefined;active.pixels=0;}data.error?finish(Error(data.error)):finish(undefined,data.result);};
    active.worker.onerror=broken;active.worker.onmessageerror=broken;
    void (async()=>{
      try {
        const task={...job.task},transfer:Transferable[]=[];
        for(const field of resources){const resource=(task as Partial<Record<typeof resources[number],PixelResource>>)[field];if(!resource)continue;
          const value={...resource};if(!(field==='sheet'&&active.pixels&&active.key===value.key)){const {bytes,mime}=await imagePixelBytes(value.src!,job.signal);value.bytes=bytes.byteOffset===0&&bytes.byteLength===bytes.buffer.byteLength?bytes.buffer as ArrayBuffer:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) as ArrayBuffer;value.mime=mime;transfer.push(value.bytes);}
          // 已传原始字节，不再结构化克隆数 MB 的 dataURL；仅保留错误来源类别。
          if(value.src?.startsWith('data:'))value.src='data:';else if(value.src?.startsWith('blob:'))value.src='blob:';
          (task as Partial<Record<typeof resources[number],PixelResource>>)[field]=value;
        }
        if(!job.settled){job.signal?.throwIfAborted();active.worker.postMessage({task},transfer);}
      }catch(e){finish(e,undefined,true);}
    })();
  }
}
export async function runPartsPixelTask<K extends keyof PartsPixelTasks>(input:{type:K}&PartsPixelTasks[K],options:{signal?:AbortSignal;mainThread?:boolean}={}):Promise<PartsPixelResults[K]> {
  options.signal?.throwIfAborted();const task={...input} as PartsPixelTask;
  if('sheet' in task&&task.sheet)task.sheet={...task.sheet,key:task.sheet.key??imageKey(task.sheet.src)};
  if(options.mainThread||!supported()||limit()===0)return await fallback(task,options.signal) as PartsPixelResults[K];
  const value=await new Promise<unknown>((resolve,reject)=>{
    const job:Pending={task,signal:options.signal,resolve,reject,settled:false,abort:()=>{if(job.settled)return;if(job.entry?.cancel){job.entry.cancel();return;}job.settled=true;const n=queue.indexOf(job);if(n>=0)queue.splice(n,1);job.signal?.removeEventListener('abort',job.abort);reject(abortError());}};
    options.signal?.addEventListener('abort',job.abort,{once:true});queue.push(job);pump();
  });options.signal?.throwIfAborted();return value as PartsPixelResults[K];
}
