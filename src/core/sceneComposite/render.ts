import type { SceneCompositeData } from '../types';
import { fetchBytes } from '../services/assetFiles';
import { checkAbort } from './raster';
import { renderDecoded } from './renderIO';
import { prepareSceneResources } from './renderResources';
import { sceneBackgrounds } from './background';
type Encoded={blob:Blob;width:number;height:number};
/** 每个编辑器拥有自己的工作线程与临时资源；不共享任务取消状态。 */
export function createScenePreviewRenderer(){
  const cache=new Map<string,string>();let worker:Worker|undefined,disposed=false;
  const dispose=()=>{disposed=true;worker?.terminate();worker=undefined;for(const url of cache.values())URL.revokeObjectURL(url);cache.clear();};
  const render=async(data:SceneCompositeData,opts:{maxEdge:number;signal:AbortSignal})=>{
    if(disposed)throw new DOMException('已取消预览','AbortError');
    const prepared=await prepareSceneResources(data,fetchBytes,{...opts,cache});
    try{
      let result:Encoded;
      if(typeof Worker!=='undefined'&&typeof OffscreenCanvas!=='undefined'&&typeof createImageBitmap!=='undefined'){
        worker??=new Worker(new URL('./renderWorker.ts',import.meta.url),{type:'module'});
        const active=worker;
        result=await new Promise<Encoded>((resolve,reject)=>{
          const cleanup=()=>opts.signal.removeEventListener('abort',abort);
          const abort=()=>{cleanup();dispose();reject(new DOMException('已取消预览','AbortError'));};
          opts.signal.addEventListener('abort',abort,{once:true});
          active.onmessage=e=>{cleanup();e.data.ok?resolve(e.data):reject(Error(e.data.error??'预览失败'));};
          active.onerror=()=>{cleanup();active.terminate();worker=undefined;reject(Error('预览工作线程异常，请重试'));};
          if(opts.signal.aborted){abort();return;}active.postMessage({data:prepared.data,maxEdge:opts.maxEdge});
        });
      }else result=await renderDecoded(prepared.data,opts);
      checkAbort(opts.signal);
      return {src:URL.createObjectURL(result.blob),width:result.width,height:result.height};
    }finally{prepared.release();}
  };
  return {render,dispose};
}
function workerRender(data:SceneCompositeData,opts:{maxEdge?:number;signal?:AbortSignal}):Promise<Encoded> {
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./renderWorker.ts',import.meta.url),{type:'module'});
    const cleanup=()=>{worker.terminate();opts.signal?.removeEventListener('abort',abort);};
    const abort=()=>{cleanup();reject(new DOMException('已取消合成','AbortError'));};
    opts.signal?.addEventListener('abort',abort,{once:true});
    worker.onmessage=(event:MessageEvent<Encoded&{ok:boolean;error?:string}>)=>{cleanup();if(event.data.ok)resolve(event.data);else reject(Error(event.data.error??'合成失败'));};
    worker.onerror=()=>{cleanup();reject(Object.assign(Error('合成工作线程无法启动'),{workerUnavailable:true}));};
    if(opts.signal?.aborted){abort();return;}worker.postMessage({data,maxEdge:opts.maxEdge});
  });
}
/** 结果为 PNG data URL，调用方仍须按任务版本决定是否采用。取消不会发布结果。 */
export async function renderScene(data:SceneCompositeData,opts:{maxEdge?:number;signal?:AbortSignal}={}):Promise<{src:string;width:number;height:number}> {
  checkAbort(opts.signal);
  if(!sceneBackgrounds(data).length)throw Error('请先连接场景背景图');
  const prepared=await prepareSceneResources(data,fetchBytes,opts);
  try {
    let result:Encoded;
    if(typeof Worker!=='undefined'&&typeof OffscreenCanvas!=='undefined'&&typeof createImageBitmap!=='undefined') {
      try {result=await workerRender(prepared.data,opts);} catch(error) {if((error as {workerUnavailable?:boolean})?.workerUnavailable || error instanceof DOMException&&error.name==='SecurityError')result=await renderDecoded(prepared.data,opts);else throw error;}
    }
    else result=await renderDecoded(prepared.data,opts);
    checkAbort(opts.signal);
    const src=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(Error('合成结果读取失败'));reader.readAsDataURL(result.blob);});
    checkAbort(opts.signal);return {src,width:result.width,height:result.height};
  } finally {prepared.release();}
}
