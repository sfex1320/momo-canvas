import type { SceneCompositeData } from '../types';
import { checkAbort } from './raster.ts';
import { hasCurrentFusion, sceneBackgrounds } from './background.ts';

type ReadResource=(src:string)=>Promise<{bytes:Uint8Array;mime:string}>;
type BlobUrls=Pick<typeof URL,'createObjectURL'|'revokeObjectURL'>;

function abortableRead(read:ReadResource,src:string,signal?:AbortSignal):ReturnType<ReadResource> {
  checkAbort(signal);
  if(!signal)return read(src);
  return new Promise((resolve,reject)=>{
    const abort=()=>{signal.removeEventListener('abort',abort);reject(new DOMException('已取消合成','AbortError'));};
    signal.addEventListener('abort',abort,{once:true});
    // 现有读取器没有 signal 参数；停止等待并丢弃迟到字节，不创建临时 URL。
    read(src).then(value=>{signal.removeEventListener('abort',abort);resolve(value);},error=>{signal.removeEventListener('abort',abort);reject(error);});
  });
}

/** 外部资源在主线程走已有桌面读取通道，Worker 只接收同源临时 URL。
 * data/blob 已可直接读取，不重新编码；临时 URL 仅由本次任务拥有。
 */
export async function prepareSceneResources(data:SceneCompositeData,read:ReadResource,opts:{signal?:AbortSignal;urls?:BlobUrls;cache?:Map<string,string>}={}) {
  const urls=opts.urls??URL,prepared=opts.cache??new Map<string,string>(),owned=new Set<string>();
  const release=()=>{for(const url of owned)urls.revokeObjectURL(url);owned.clear();};
  const prepare=async(src:string)=>{
    checkAbort(opts.signal);
    if(/^(data:|blob:)/i.test(src))return src;
    const cached=prepared.get(src);if(cached)return cached;
    // fetchBytes 识别 asset.localhost/本地路径并用 plugin-fs 读取；远程 HTTP 用 xfetch。
    const {bytes,mime}=await abortableRead(read,src,opts.signal);checkAbort(opts.signal);
    const url=urls.createObjectURL(new Blob([bytes as BlobPart],{type:mime||'application/octet-stream'}));
    if(!opts.cache)owned.add(url);prepared.set(src,url);return url;
  };
  try {
    checkAbort(opts.signal);
    const backgrounds = hasCurrentFusion(data)
      ? [{src:data.fusedBackground!.src,label:'融合场景'}]
      : sceneBackgrounds(data);
    const readyBackgrounds = [];
    for (const input of backgrounds) readyBackgrounds.push({...input,src:await prepare(input.src)});
    const [background,...extraBackgrounds] = readyBackgrounds;
    const layers:SceneCompositeData['layers']=[];
    for(const layer of data.layers)layers.push(layer.hidden||layer.opacity===0?layer:{...layer,source:{...layer.source,src:await prepare(layer.source.src)}});
    const regions:SceneCompositeData['regions']=[];
    const used=new Set(data.layers.filter(l=>!l.hidden&&l.opacity>0).flatMap(l=>l.surfacePatches?.map(p=>p.regionId)??(l.regionId?[l.regionId]:[])));
    for(const region of data.regions??[])regions.push(region.visibilityMask&&used.has(region.id)?{...region,visibilityMask:await prepare(region.visibilityMask)}:region);
    checkAbort(opts.signal);
    // 仅投影本次渲染输入，避免临时 blob 地址改变来源键；融合图不再读取原始背景。
    return {data:{...data,background,extraBackgrounds,fusedBackground:undefined,layers,regions},release};
  } catch(error) {release();throw error;}
}
