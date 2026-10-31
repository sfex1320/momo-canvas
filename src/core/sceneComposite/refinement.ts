import type {ScenePoint,SceneRegion} from '../types';
import {sceneModelImage} from './modelImages';
import {refineScenePixels,refineScenePixelBatch,type ScenePixelResult} from '../services/posterLocal';
import {validSceneQuad} from './state';
import {isTauri} from '../utils';

/** 只放大目标附近，模型坐标在返回时统一映射回原图。 */
export async function sceneRegionCrop(src:string,region:SceneRegion,signal:AbortSignal){
  const image=new Image();image.src=await sceneModelImage(src,signal);await image.decode();signal.throwIfAborted();
  const points=region.quad??region.polygon;
  if(!points.length)throw Error('当前区域没有有效轮廓，请先选择已有平面');
  const x=Math.max(0,Math.min(...points.map(p=>p[0]))-.09),y=Math.max(0,Math.min(...points.map(p=>p[1]))-.09);
  const right=Math.min(1,Math.max(...points.map(p=>p[0]))+.09),bottom=Math.min(1,Math.max(...points.map(p=>p[1]))+.09);
  const leftPx=Math.floor(x*image.naturalWidth),topPx=Math.floor(y*image.naturalHeight),widthPx=Math.ceil(right*image.naturalWidth)-leftPx,heightPx=Math.ceil(bottom*image.naturalHeight)-topPx;
  const canvas=document.createElement('canvas');const scale=Math.min(2,1600/Math.max(widthPx,heightPx));canvas.width=Math.round(widthPx*scale);canvas.height=Math.round(heightPx*scale);
  canvas.getContext('2d')!.drawImage(image,leftPx,topPx,widthPx,heightPx,0,0,canvas.width,canvas.height);
  const toOriginal=(p:ScenePoint):ScenePoint=>[(leftPx+p[0]*widthPx)/image.naturalWidth,(topPx+p[1]*heightPx)/image.naturalHeight];
  return {src:canvas.toDataURL('image/jpeg',.95),toOriginal,widthScale:widthPx/image.naturalWidth};
}

export async function refineSceneRegionPixels(src:string,region:SceneRegion,signal:AbortSignal):Promise<SceneRegion>{
  if(!isTauri)throw Error('像素边缘和遮挡细化需在 MOMO 桌面应用运行');
  const result=await refineScenePixels(src,region,signal);signal.throwIfAborted();
  return applyScenePixels(region,result);
}
export function applyScenePixels(region:SceneRegion,result:ScenePixelResult):SceneRegion{
  const quad=result.quad&&validSceneQuad(result.quad,-2,3)?result.quad:region.quad;
  // 像素蒙版承担家具细边；支撑平面作为外边界，避免粗多边形再次截掉细化结果。
  return {...region,planeCalibrationVersion:1,quad,path:result.path??region.path,polygon:result.polygon??quad??region.polygon,holes:result.holes??[],visibilityMask:result.src,
    refinement:`${result.method} · ${result.snappedEdges} 条可见棱线 · 遮挡处棱线为估计`};
}
export async function refineSceneRegionsPixels(src:string,regions:SceneRegion[],signal:AbortSignal){
  const result=await refineScenePixelBatch(src,regions,signal);signal.throwIfAborted();
  const warnings:string[]=[];
  const refined=regions.flatMap(r=>{const match=result.regions.find(p=>p.id===r.id);if(!match||match.error){warnings.push(`${r.name}：${match?.error??'缺少分割结果'}`);return match?.duplicate?[]:[r];}return [applyScenePixels(r,match)];});
  return {regions:refined,warnings};
}
