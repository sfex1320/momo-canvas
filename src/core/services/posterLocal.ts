import { invoke } from '@tauri-apps/api/core';
import type { PosterFont, PosterOcrCandidate } from '../types';
import type {SceneRegion,SceneQuad,ScenePoint,ScenePathPoint} from '../types';
import { fetchBytes } from './assetFiles';
import { isTauri, uid } from '../utils';

/** 仅拆件结果复检传入；未传时海报与总稿保持原始全图加切块。 */
export type PosterOcrOptions={maxLongEdge?:number;tiles?:'auto'|'always'|'never';minTextHeight?:number};
async function run<T>(operation:string,src?:string,mask?:string,signal?:AbortSignal,options?:PosterOcrOptions):Promise<T> {
  if(!isTauri)throw Error('本地 OCR 和修补需在 MOMO 桌面应用运行');
  signal?.throwIfAborted();
  const taskId=`poster_${uid(16)}`;
  const source=src?Array.from((await fetchBytes(src)).bytes):[],maskBytes=mask?Array.from((await fetchBytes(mask)).bytes):[];
  signal?.throwIfAborted();
  const cancel=()=>{void invoke('poster_cancel',{taskId});};
  // 轮询取消覆盖进程尚未登记时的竞态；停止仅作用于本任务。
  const timer=setInterval(()=>{if(signal?.aborted)cancel();},200);
  signal?.addEventListener('abort',cancel,{once:true});
  try { const result=await invoke<T>('poster_local',{taskId,operation,source,mask:maskBytes,options});signal?.throwIfAborted();return result; }
  finally {clearInterval(timer);signal?.removeEventListener('abort',cancel);}
}
let fonts:Promise<PosterFont[]>|undefined;
/** 普通编辑沿用缓存；冻结或采用新设计时显式读取当前原生字体登记。 */
export function posterFonts(refresh=false,signal?:AbortSignal):Promise<PosterFont[]> {
  if(signal)return run<{fonts:PosterFont[]}>('fonts',undefined,undefined,signal).then(r=>r.fonts);
  if(fonts&&!refresh)return fonts;
  const pending=run<{fonts:PosterFont[]}>('fonts').then(r=>r.fonts).catch(e=>{if(fonts===pending)fonts=undefined;throw e;});
  fonts=pending;return pending;
}
export async function recognizePoster(src:string,signal:AbortSignal,options?:PosterOcrOptions) {return (await run<{texts:PosterOcrCandidate[]}>('ocr',src,undefined,signal,options)).texts;}
export async function repairPoster(src:string,mask:string,signal:AbortSignal,method:'telea'|'lama'|'erase'='telea') {return run<{src:string;method:string;needsReview:boolean;device?:'cpu'|'cuda';fallbackReason?:string}>(method==='lama'?'inpaint_lama':method==='erase'?'erase_alpha':'inpaint',src,mask,signal);}

export type ScenePixelResult={src:string;quad?:SceneQuad;path?:ScenePathPoint[];polygon?:ScenePoint[];holes?:ScenePoint[][];method:string;snappedEdges:number;visibleFraction:number};
/** 旧稿只校准方向，复用既有轮廓，不加载 SAM 或再次请求视觉模型。 */
export async function calibrateScenePlanes(src:string,regions:SceneRegion[],signal:AbortSignal){
  const payload={geometryOnly:true,regions:regions.map(({id,name,semantic,polygon,holes,quad,manual})=>({id,name,semantic,polygon,holes,quad,manual}))};
  const url=URL.createObjectURL(new Blob([JSON.stringify(payload)],{type:'application/json'}));
  try{return await run<{regions:{id:string;quad?:SceneQuad;evidence:number}[]}>('scene_refine',src,url,signal);}
  finally{URL.revokeObjectURL(url);}
}
export async function refineScenePixels(src:string,region:SceneRegion,signal:AbortSignal) {
  const payload={manual:region.manual,name:region.name,semantic:region.semantic,polygon:region.polygon,holes:region.holes,quad:region.quad,path:region.path,positivePoints:region.positivePoints,negativePoints:region.negativePoints};
  const bytes=new TextEncoder().encode(JSON.stringify(payload));
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/json'}));
  try{return await run<ScenePixelResult>('scene_refine',src,url,signal);}
  finally{URL.revokeObjectURL(url);}
}
export async function refineScenePixelBatch(src:string,regions:SceneRegion[],signal:AbortSignal){
  const payload={regions:regions.map(r=>({id:r.id,manual:r.manual,name:r.name,semantic:r.semantic,polygon:r.polygon,holes:r.holes,quad:r.quad,path:r.path,positivePoints:r.positivePoints,negativePoints:r.negativePoints}))};
  const url=URL.createObjectURL(new Blob([JSON.stringify(payload)],{type:'application/json'}));
  try{return await run<{regions:(ScenePixelResult&{id:string;error?:string;duplicate?:boolean})[]}>('scene_refine',src,url,signal);}
  finally{URL.revokeObjectURL(url);}
}
