import { rasterizeImageBytes } from './imagePixels';
import { sniffImageBytes } from './services/imageResult';
import type { MaskedTextureJob } from './maskedTextureWorker';
import type { FittedTone } from './fittedTone';

const maxBytes=128*1024*1024;
type Result={url:string;stripeApplied:boolean;unchanged?:boolean;toneKind?:FittedTone};

async function imageResource(src:string,signal:AbortSignal,requirePng=false) {
  signal.throwIfAborted();
  let raw:{bytes:Uint8Array;mime:string};
  if (/^(data|blob):/i.test(src)) {
    const response=await fetch(src,{signal});
    if(!response.ok)throw Error('无法读取纹理处理图片');
    const blob=await response.blob();
    if(!blob.size || blob.size>maxBytes)throw Error('局部处理输入须在 128 MiB 以内');
    raw={bytes:new Uint8Array(await blob.arrayBuffer()),mime:blob.type};
  } else {
    raw=await (await import('./services/assetFiles')).fetchBytes(src,{maxBytes,assertCurrent:()=>signal.throwIfAborted()});
  }
  signal.throwIfAborted();
  if(requirePng && sniffImageBytes(raw.bytes)!=='image/png')throw Error('请选择 PNG 格式的原底图');
  const converted=await rasterizeImageBytes(raw.bytes,raw.mime,{signal,maxEdge:8192,maxMP:24,rejectOversize:true});
  const {bytes,mime}=converted;
  return {bytes:bytes.byteOffset===0 && bytes.byteLength===bytes.buffer.byteLength && bytes.buffer instanceof ArrayBuffer ? bytes.buffer : bytes.slice().buffer,mime};
}

async function run(src:string,mask:Blob,stripes:boolean,signal:AbortSignal,candidate?:string, backgroundTone = false, exactSize = false):Promise<Result>{
  signal.throwIfAborted();
  if(!mask.size||mask.size>maxBytes)throw Error('请选择有效的局部编辑蒙版');
  const source=await imageResource(src,signal);
  const replacement=candidate===undefined?undefined:await imageResource(candidate,signal,exactSize);
  signal.throwIfAborted();
  const worker=new Worker(new URL('./maskedTextureWorker.ts',import.meta.url),{type:'module'});
  let onAbort:(()=>void)|undefined;
  try{
    return await new Promise<Result>((resolve,reject)=>{
      onAbort=()=>reject(new DOMException('已取消局部纹理处理','AbortError'));
      signal.addEventListener('abort',onAbort,{once:true});
      worker.onerror=()=>reject(Error('局部纹理处理器运行失败'));
      worker.onmessageerror=()=>reject(Error('无法读取局部纹理处理结果'));
      worker.onmessage=(e:MessageEvent<Result&{error?:string}>)=>{
        if(e.data.error)reject(Error(e.data.error));
        else if(!e.data.url)reject(Error('局部纹理处理没有返回图片'));
        else resolve({url:e.data.url,stripeApplied:e.data.stripeApplied,unchanged:e.data.unchanged,toneKind:e.data.toneKind});
      };
      const job:MaskedTextureJob={source,mask,stripes,candidate:replacement,backgroundTone,exactSize};
      worker.postMessage(job,[source.bytes,...(replacement?[replacement.bytes]:[])]);
    });
  }finally{if(onAbort)signal.removeEventListener('abort',onAbort);worker.terminate();}
}

export function filterMaskedTexture(src:string,mask:Blob,stripes:boolean,signal:AbortSignal):Promise<Result>{
  return run(src,mask,stripes,signal);
}

export function filterBackgroundTone(src:string,mask:Blob,signal:AbortSignal):Promise<Result>{
  return run(src,mask,false,signal,undefined,true);
}

export async function compositeMaskedTexture(src:string,candidate:string,mask:Blob,signal:AbortSignal,exactSize=false):Promise<string>{
  return (await run(src,mask,false,signal,candidate,false,exactSize)).url;
}

