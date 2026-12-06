/** 图片读取共用入口；资产/远程地址必须先取字节，再解码到像素安全画布。 */
import {compactError} from './errorText';
import {dataUrlToBytes} from './utils';
import {sniffImageBytes,sniffImageMime,imageResultDimensions} from './services/imageResult';
import {sanitizeSvg} from './sanitizeSvg';
export type ImagePixels = {width:number;height:number;data:Uint8ClampedArray};
export type ImagePixelOptions = {signal?:AbortSignal;sizeError?:string;contextError?:string};
export type PixelResource = {src?:string;key?:string;bytes?:ArrayBuffer;mime?:string;sizeError?:string;contextError?:string};
function sourceHint(src:string) {
  if(/^data:/i.test(src))return '内嵌图片';if(/^blob:/i.test(src))return '本地临时图片';
  try {const u=new URL(src);return u.hostname==='asset.localhost'||/^(asset|file):$/.test(u.protocol)?'本地资产':u.host?u.host.slice(0,80):'图片地址';}catch{return '本地图片';}
}
const decodeError=(src:string,e:unknown)=>Error(`读取图片失败（${sourceHint(src)}）：${compactError(e instanceof Error?e.message:String(e)).slice(0,320)}`);
export function checkImageSize(width:number,height:number,error?:string) {
  if(error&&(Math.max(width,height)>8192||width*height>24_000_000))throw Error(error);
}
/** GIF 固定取第一帧，SVG 先清理再按固有尺寸栅格化；上传与本地像素处理共用。 */
export async function rasterizeImageBytes(bytes:Uint8Array,mime:string,options:{signal?:AbortSignal;maxEdge?:number;maxMP?:number;rejectOversize?:boolean}={}) {
  options.signal?.throwIfAborted();
  const kind=sniffImageBytes(bytes)??mime.split(';')[0].toLowerCase();
  if(kind!=='image/gif'&&kind!=='image/svg+xml')return {bytes,mime,converted:undefined};
  let source=new Uint8Array(bytes),dims:{w:number;h:number}|null=null;
  if(kind==='image/svg+xml'){
    const svg=sanitizeSvg(new TextDecoder().decode(bytes));dims=imageResultDimensions(svg);
    if(!dims)throw Error('SVG 矢量图没有固定尺寸，请先设置宽高或 viewBox，再用作参考图或本地处理');
    if(dims.w>Number.MAX_SAFE_INTEGER||dims.h>Number.MAX_SAFE_INTEGER)throw Error('SVG 矢量图尺寸过大，请先设置合理的宽高再处理');
    // viewBox-only 的 SVG 在浏览器中会得到 300×150，显式写入固有尺寸。
    source=new TextEncoder().encode(svg.replace(/<svg\b([^>]*)>/i,(_,attrs:string)=>`<svg${attrs.replace(/\s+(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*')/gi,'')} width="${dims!.w}" height="${dims!.h}">`));
  }
  let bitmap:ImageBitmap|undefined,image:HTMLImageElement|undefined,url:string|undefined;
  const blob=new Blob([new Uint8Array(source)],{type:kind});
  try{
    if(kind==='image/gif'){
      if(typeof createImageBitmap!=='function')throw Error('当前环境无法读取 GIF 第一帧，请先将图片另存为 PNG');
      bitmap=await createImageBitmap(blob);dims={w:bitmap.width,h:bitmap.height};
    }else{
      if(typeof Image==='undefined')throw Error('当前环境无法栅格化 SVG，请先将图片另存为 PNG');
      url=URL.createObjectURL(blob);image=await new Promise<HTMLImageElement>((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error('无法读取 SVG 图形，请检查矢量文件'));img.src=url!;});
    }
    options.signal?.throwIfAborted();
    const {w,h}=dims!,maxEdge=options.maxEdge&&options.maxEdge>0?options.maxEdge:8192,maxMP=options.maxMP&&options.maxMP>0?options.maxMP:24;
    if(options.rejectOversize&&(Math.max(w,h)>maxEdge||w*h>maxMP*1_000_000))throw Error(`原图尺寸 ${w}×${h} 超出本次处理上限，请先缩小图片`);
    const scale=Math.min(1,maxEdge/Math.max(w,h),Math.sqrt(maxMP*1_000_000/(w*h)));
    const width=Math.max(1,Math.floor(w*scale)),height=Math.max(1,Math.floor(h*scale));
    const canvas=typeof document==='undefined'?new OffscreenCanvas(width,height):document.createElement('canvas');canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d') as CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D|null;if(!ctx)throw Error('无法创建 PNG 转换画布');
    try{
      ctx.drawImage(bitmap??image!,0,0,width,height);
      const png='convertToBlob' in canvas?await canvas.convertToBlob({type:'image/png'}):await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNG 转换失败')),'image/png'));
      options.signal?.throwIfAborted();return {bytes:new Uint8Array(await png.arrayBuffer()),mime:'image/png',originalSize:{w,h},converted:(kind==='image/gif'?'GIF 已转成 PNG 第一帧':'SVG 已栅格化为 PNG')+(width!==w||height!==h?`（${width}×${height}，已按处理上限缩小）`:'')};
    }finally{canvas.width=canvas.height=1;}
  }catch(e){if(e instanceof DOMException&&e.name==='AbortError')throw e;throw Error(`${kind==='image/gif'?'GIF 第一帧':'SVG 栅格化'}处理失败：${compactError(e instanceof Error?e.message:String(e))}`);}
  finally{bitmap?.close();if(url)URL.revokeObjectURL(url);}
}
export async function imagePixelBytes(src:string,signal?:AbortSignal,onProgress?:(stage:string)=>void) {
  signal?.throwIfAborted();
  // data: 直接内存解码（不经 fetch，避免受 WebView CSP connect-src 影响）；blob: 交浏览器读取；本地资产与远程地址走 fetchBytes。
  const result=/^data:/i.test(src)
    ? {bytes:dataUrlToBytes(src),mime:src.match(/^data:([^;]+)/i)?.[1]??'application/octet-stream'}
    : /^blob:/i.test(src)
      ? await (async()=>{const r=await fetch(src);if(!r.ok)throw Error(`下载资源失败 ${r.status}`);return {bytes:new Uint8Array(await r.arrayBuffer()),mime:r.headers.get('content-type')??'application/octet-stream'};})()
      : await (await import('./services/assetFiles')).fetchBytes(src);
  signal?.throwIfAborted();const output=await rasterizeImageBytes(result.bytes,result.mime,{signal});if(output.converted)onProgress?.(output.converted);return output;
}
export async function loadImage(src:string):Promise<HTMLImageElement> {
  let objectUrl:string|undefined;
  try {
    let input=src;
    // 调用方的 blob 地址保持原加载方式（不回收、不改地址）；只有 data: 形式的 GIF/SVG 需要先转成静态 PNG。
    if(!/^(data|blob):/i.test(src)||/^data:/i.test(src)&&(['image/gif','image/svg+xml'].includes(sniffImageMime(src)??'')||/^data:image\/(?:gif|svg\+xml)[;,]/i.test(src))){const {bytes,mime}=await imagePixelBytes(src);input=objectUrl=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:mime}));}
    return await new Promise<HTMLImageElement>((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(Error('图片解码失败'));image.src=input;});
  }catch(e){throw decodeError(src,e);}finally{if(objectUrl)URL.revokeObjectURL(objectUrl);}
}
export async function imageCanvas(src:string,options:ImagePixelOptions={}) {
  options.signal?.throwIfAborted();const image=await loadImage(src);options.signal?.throwIfAborted();
  checkImageSize(image.naturalWidth,image.naturalHeight,options.sizeError);
  const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error(options.contextError??'无法读取图片像素');
  ctx.drawImage(image,0,0);return canvas;
}
export async function readImagePixels(src:string,options:ImagePixelOptions={}):Promise<ImagePixels> {
  const c=await imageCanvas(src,options);try{return {width:c.width,height:c.height,data:c.getContext('2d')!.getImageData(0,0,c.width,c.height).data};}finally{c.width=c.height=1;}
}
/** Worker 内关闭 ImageBitmap，画布及时缩回；原始大字节不跨任务保留。 */
export async function decodeImagePixels(resource:PixelResource):Promise<ImagePixels> {
  let bitmap:ImageBitmap;
  // GIF/SVG 转换失败保留中文原因；普通解码失败仍统一为「图片解码失败」，不把浏览器英文原文带给用户。
  let input:{bytes:Uint8Array;mime:string};
  try {input=await rasterizeImageBytes(new Uint8Array(resource.bytes!),resource.mime??'application/octet-stream');}catch(e){throw decodeError(resource.src??'',e);}
  try {bitmap=await createImageBitmap(new Blob([new Uint8Array(input.bytes)],{type:input.mime}));}catch{throw decodeError(resource.src??'',Error('图片解码失败'));}
  try {
    checkImageSize(bitmap.width,bitmap.height,resource.sizeError);
    const c=new OffscreenCanvas(bitmap.width,bitmap.height),ctx=c.getContext('2d',{willReadFrequently:true});if(!ctx)throw Object.assign(Error(resource.contextError??'无法读取图片像素'),{workerUnavailable:true});
    try{ctx.drawImage(bitmap,0,0);return {width:c.width,height:c.height,data:ctx.getImageData(0,0,c.width,c.height).data};}finally{c.width=c.height=1;}
  }finally{bitmap.close();}
}
export const blobDataUrl=(blob:Blob)=>new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(Error('图片编码失败'));reader.readAsDataURL(blob);});
export async function canvasPng(canvas:HTMLCanvasElement|OffscreenCanvas) {
  const blob='convertToBlob' in canvas?await canvas.convertToBlob({type:'image/png'}):await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('图片编码失败')),'image/png'));
  return blobDataUrl(blob);
}
export async function pixelsPng(image:ImagePixels) {
  const c=typeof document==='undefined'?new OffscreenCanvas(image.width,image.height):document.createElement('canvas');c.width=image.width;c.height=image.height;
  const ctx=c.getContext('2d') as CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D|null;if(!ctx)throw Error('无法读取图片像素');
  try {ctx.putImageData(new ImageData(new Uint8ClampedArray(image.data),image.width,image.height),0,0);return await canvasPng(c);}finally{c.width=c.height=1;}
}
export async function imagePng(src:string,options:ImagePixelOptions={}) {
  const c=await imageCanvas(src,options);try{return await canvasPng(c);}finally{c.width=c.height=1;}
}
