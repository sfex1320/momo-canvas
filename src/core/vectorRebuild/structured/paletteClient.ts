/** 色板与框选预览沿用结构化 Worker 的单任务/终止模式；只缓存紧凑结果。 */
import {imagePixelBytes} from '../../imagePixels';
import {imageFingerprint} from '../../imageKey';
import type {ColorBox} from './colorMerge';
import type {StructuredOptions, StructureCorrection} from './types';
import type {MergePalette, PaletteRequest, PaletteResponse} from './paletteWorker';

export type MergePaletteInput={src:string; width:number; height:number; options?:StructuredOptions; corrections:StructureCorrection[]};
export const MERGE_PALETTE_CACHE_BYTES=64*1024*1024;

/** 标签最多两份、总量最多 64MiB；不保存 RGBA、覆盖率或连通块列表。 */
export class MergePaletteCache {
  private values=new Map<string,{value:MergePalette;bytes:number}>();
  private bytes=0;
  constructor(private limit=MERGE_PALETTE_CACHE_BYTES){}
  get(key:string){const hit=this.values.get(key);if(hit){this.values.delete(key);this.values.set(key,hit);}return hit?.value;}
  set(key:string,value:MergePalette){
    const old=this.values.get(key);if(old){this.bytes-=old.bytes;this.values.delete(key);}
    const bytes=value.labels.byteLength+2*(key.length+JSON.stringify([value.palette,value.diagnostics]).length);
    if(bytes>this.limit)return;
    while(this.values.size>=2||this.bytes+bytes>this.limit){const [first,entry]=this.values.entries().next().value!;this.values.delete(first);this.bytes-=entry.bytes;}
    this.values.set(key,{value,bytes});this.bytes+=bytes;
  }
}
const cache=new MergePaletteCache();
export function mergePaletteKey(src:string|undefined,width:number,height:number,options:StructuredOptions|undefined,corrections:StructureCorrection[]){
  return JSON.stringify([imageFingerprint(src),width,height,options,corrections]);
}
export const cachedMergePalette=(key:string)=>cache.get(key);
const aborted=()=>new DOMException('颜色分析已取消','AbortError');

function request<T>(message:PaletteRequest,transfer:Transferable[],signal?:AbortSignal):Promise<T>{
  return new Promise((resolve,reject)=>{
    if(signal?.aborted){reject(aborted());return;}
    let worker:Worker;
    try{worker=new Worker(new URL('./paletteWorker.ts',import.meta.url),{type:'module'});}catch{reject(Error('无法创建颜色分析工作线程，请检查浏览器支持'));return;}
    let settled=false;
    const finish=(error?:unknown,value?:T)=>{
      if(settled)return;settled=true;signal?.removeEventListener('abort',abort);
      worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;worker.terminate();
      error?reject(error):resolve(value!);
    };
    const abort=()=>finish(aborted());
    worker.onmessage=({data}:MessageEvent<PaletteResponse>)=>'error' in data?finish(Error(data.error)):finish(undefined,data.value as T);
    worker.onerror=()=>finish(Error('颜色分析工作线程运行失败'));
    worker.onmessageerror=()=>finish(Error('颜色分析结果无法读取'));
    signal?.addEventListener('abort',abort,{once:true});
    try{if(signal?.aborted)abort();else worker.postMessage(message,transfer);}catch(error){finish(error);}
  });
}

export async function probeImageTransparency(bytes:Uint8Array,mime:string,signal?:AbortSignal):Promise<boolean>{
  signal?.throwIfAborted();const buffer=bytes.slice().buffer;
  const result=await request<{transparent:boolean}>({type:'transparency',image:{bytes:buffer,mime}},[buffer],signal);
  signal?.throwIfAborted();return result.transparent;
}

export async function analyzeMergePalette(key:string,input:MergePaletteInput,signal?:AbortSignal):Promise<MergePalette>{
  signal?.throwIfAborted();
  const hit=cache.get(key);if(hit){await Promise.resolve();signal?.throwIfAborted();return hit;}
  // P6a：只在主线程取安全字节，解码、读像素和所有颜色运算都在 Worker。
  const {bytes,mime}=await imagePixelBytes(input.src,signal);
  const buffer=bytes.byteOffset===0&&bytes.byteLength===bytes.buffer.byteLength?bytes.buffer as ArrayBuffer:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) as ArrayBuffer;
  const value=await request<MergePalette>({type:'analyze',image:{bytes:buffer,mime},width:input.width,height:input.height,options:input.options,corrections:input.corrections},[buffer],signal);
  // 交付与 effect 清理相邻时，取消优先；迟到结果也不能进入缓存。
  await Promise.resolve();signal?.throwIfAborted();cache.set(key,value);return value;
}

export async function mergePaletteRegions(value:MergePalette,box:ColorBox,width:number,height:number,partial:boolean,signal?:AbortSignal):Promise<Uint32Array>{
  signal?.throwIfAborted();
  // 原生缓冲区拷贝保留缓存的所有权；传递副本，避免结构化克隆整图。
  const labels=value.labels.slice();
  const result=await request<{blocks:Uint32Array}>({type:'regions',labels,colors:value.palette.length,width,height,box,partial},[labels.buffer as ArrayBuffer],signal);
  signal?.throwIfAborted();return result.blocks;
}
