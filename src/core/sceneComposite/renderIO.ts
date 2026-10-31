import type { SceneCompositeData } from '../types';
import { renderRaster, checkAbort } from './raster';
import type { Raster } from './raster';
import { backgroundLayout, effectiveBackgroundSrc, sceneBackgrounds } from './background';
type Surface=OffscreenCanvas|HTMLCanvasElement;
// 仅预览 Worker 复用已解码像素；正式导出始终按原尺寸重新读取。
const rasterCache=new Map<string,Raster>();
const backgroundCache=new Map<string,{raster:Raster;scale:number}>();
function cacheRaster(key:string,value:Raster){rasterCache.set(key,value);while(rasterCache.size>10)rasterCache.delete(rasterCache.keys().next().value!);}
function surface(w:number,h:number):Surface {if(typeof OffscreenCanvas!=='undefined')return new OffscreenCanvas(w,h);const c=document.createElement('canvas');c.width=w;c.height=h;return c;}
function context(c:Surface) {const ctx=c.getContext('2d',{willReadFrequently:true}) as OffscreenCanvasRenderingContext2D|CanvasRenderingContext2D|null;if(!ctx)throw Error('无法建立合成画布');return ctx;}
async function decode(src:string,signal?:AbortSignal):Promise<ImageBitmap|HTMLImageElement> {
  if(typeof createImageBitmap!=='undefined') {const res=await fetch(src,{signal});if(!res.ok)throw Error(`读取合成图片失败（${res.status}）`);return createImageBitmap(await res.blob());}
  return new Promise((resolve,reject)=>{const img=new Image();img.crossOrigin='anonymous';const abort=()=>{img.src='';reject(new DOMException('已取消合成','AbortError'));};signal?.addEventListener('abort',abort,{once:true});img.onload=()=>{signal?.removeEventListener('abort',abort);resolve(img);};img.onerror=()=>{signal?.removeEventListener('abort',abort);reject(Error('读取合成图片失败'));};img.src=src;});
}
function raster(img:ImageBitmap|HTMLImageElement,w:number,h:number):Raster {const c=surface(w,h),ctx=context(c);ctx.drawImage(img,0,0,w,h);const result=ctx.getImageData(0,0,w,h);return {width:w,height:h,data:result.data};}
export async function renderDecoded(data:SceneCompositeData,opts:{maxEdge?:number;signal?:AbortSignal}={}) {
  checkAbort(opts.signal);
  const effective=effectiveBackgroundSrc(data),inputs=effective?[effective]:sceneBackgrounds(data).map(s=>s.src);
  if(!inputs.length)throw Error('请先连接场景背景图');
  const decoded:Array<ImageBitmap|HTMLImageElement>=[];
  let background:Raster,scale:number,w:number,h:number;
  const backgroundKey=opts.maxEdge?JSON.stringify([inputs,data.backgroundLayout,opts.maxEdge]):undefined;
  const reused=backgroundKey?backgroundCache.get(backgroundKey):undefined;
  if(reused){background=reused.raster;scale=reused.scale;w=background.width;h=background.height;}
  else {try {
    for(const src of inputs){checkAbort(opts.signal);decoded.push(await decode(src,opts.signal));}
    checkAbort(opts.signal);
    const layout=backgroundLayout(decoded,data.backgroundLayout),ow=layout.width,oh=layout.height;
    if(!opts.maxEdge&&(ow*oh>32_000_000||Math.max(ow,oh)>16384))throw Error('原图超过 3200 万像素或 16384 边长，请先缩小背景后再导出');
    scale=opts.maxEdge?Math.min(1,opts.maxEdge/Math.max(ow,oh)):1;
    if(!Number.isFinite(scale)||!(scale>0))throw Error('预览尺寸无效');
    w=Math.max(1,Math.round(ow*scale));h=Math.max(1,Math.round(oh*scale));
    if(w*h>32_000_000||Math.max(w,h)>16384)throw Error('请求的合成画幅过大');
    if(decoded.length===1)background=raster(decoded[0],w,h);
    else {
      // 待融合时只提供位置预览；正式输出是否允许排布由执行层决定。
      const canvas=surface(w,h),ctx=context(canvas);
      layout.tiles.forEach((tile,i)=>{checkAbort(opts.signal);const x=Math.round(tile.x*scale),y=Math.round(tile.y*scale);
        ctx.drawImage(decoded[i],x,y,Math.max(1,Math.round((tile.x+tile.width)*scale)-x),Math.max(1,Math.round((tile.y+tile.height)*scale)-y));});
      background={width:w,height:h,data:ctx.getImageData(0,0,w,h).data};
    }
  } finally {for(const image of decoded)if('close'in image)image.close();}
  if(backgroundKey){backgroundCache.set(backgroundKey,{raster:background,scale});while(backgroundCache.size>3)backgroundCache.delete(backgroundCache.keys().next().value!);}
  }
  const sources=new Map<string,Raster>();
  const used=new Set(data.layers.filter(l=>!l.hidden&&l.opacity>0).flatMap(l=>l.surfacePatches?.map(p=>p.regionId)??(l.regionId?[l.regionId]:[])));
  for(const region of data.regions)if(used.has(region.id)&&region.visibilityMask&&!sources.has(region.visibilityMask)){
    const key=`${region.visibilityMask}:${w}:${h}`,cached=opts.maxEdge?rasterCache.get(key):undefined;
    if(cached){sources.set(region.visibilityMask,cached);continue;}
    const img=await decode(region.visibilityMask,opts.signal);
    try{const pixels=raster(img,w,h);sources.set(region.visibilityMask,pixels);if(opts.maxEdge)cacheRaster(key,pixels);}finally{if('close' in img)img.close();}
  }
  for(const layer of data.layers) {
    checkAbort(opts.signal);if(layer.hidden||layer.opacity===0||sources.has(layer.source.src))continue;
    const key=`${layer.source.src}:${w}:${h}`,cached=opts.maxEdge?rasterCache.get(key):undefined;
    if(cached){sources.set(layer.source.src,cached);continue;}
    const img=await decode(layer.source.src,opts.signal);
    try {
      checkAbort(opts.signal);
      const ss=opts.maxEdge?Math.min(1,Math.max(w,h)*2/Math.max(img.width,img.height)):1;
      const sw=Math.max(1,Math.round(img.width*ss)),sh=Math.max(1,Math.round(img.height*ss));
      if(sw*sh>32_000_000||Math.max(sw,sh)>16384)throw Error('素材超过 3200 万像素或 16384 边长，请先缩小素材');
      const pixels=raster(img,sw,sh);sources.set(layer.source.src,pixels);if(opts.maxEdge)cacheRaster(key,pixels);
    } finally {if('close'in img)img.close();}
  }
  const result=await renderRaster(data,background,sources,{signal:opts.signal,scale});checkAbort(opts.signal);
  const c=surface(w,h);context(c).putImageData(new ImageData(new Uint8ClampedArray(result.data),w,h),0,0);
  const blob= 'convertToBlob'in c?await c.convertToBlob({type:'image/png'}):await new Promise<Blob>((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('合成图编码失败')),'image/png'));
  checkAbort(opts.signal);return {blob,width:w,height:h};
}
