/** 图片读取共用入口；资产/远程地址必须先取字节，再解码到像素安全画布。 */
import {compactError} from './errorText';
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
export async function imagePixelBytes(src:string,signal?:AbortSignal) {
  signal?.throwIfAborted();
  // data/blob 交浏览器异步解码 base64；本地资产和远程地址仍走 P6a 的 fetchBytes。
  const result=/^(data|blob):/i.test(src)?await (async()=>{const r=await fetch(src);if(!r.ok)throw Error(`下载资源失败 ${r.status}`);return {bytes:new Uint8Array(await r.arrayBuffer()),mime:r.headers.get('content-type')??'application/octet-stream'};})():await (await import('./services/assetFiles')).fetchBytes(src);
  signal?.throwIfAborted();return result;
}
export async function loadImage(src:string):Promise<HTMLImageElement> {
  let objectUrl:string|undefined;
  try {
    let input=src;
    if(!/^(data|blob):/i.test(src)){const {bytes,mime}=await (await import('./services/assetFiles')).fetchBytes(src);input=objectUrl=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:mime}));}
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
  try {bitmap=await createImageBitmap(new Blob([resource.bytes!],{type:resource.mime}));}catch{throw decodeError(resource.src??'',Error('图片解码失败'));}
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
