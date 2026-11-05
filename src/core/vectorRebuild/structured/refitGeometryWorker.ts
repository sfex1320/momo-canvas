/** 同一部件的独立原轮廓并行拟合；不修改拟合公式、阈值与路径顺序。 */
import {fitDrawing} from './drawing';
import type {DrawingSource,DrawingPart} from './types';
const scope=globalThis as unknown as {onmessage:((e:MessageEvent<{source:DrawingSource;tolerance:number;smoothing?:number;indices:number[]}>)=>void)|null;postMessage(value:{part?:DrawingPart;error?:string;contour?:boolean}):void};
scope.onmessage=({data})=>{
  try{
    const part=fitDrawing([data.source],data.tolerance,data.smoothing,undefined,()=>scope.postMessage({contour:true}))[0];
    part.paths.forEach((p,i)=>{if(i<data.source.geometries.length)p.id=`${part.id}-${data.source.geometries[i].role}-${data.indices[i]+1}`;});
    scope.postMessage({part});
  }catch(e){scope.postMessage({error:e instanceof Error?e.message:'部件轮廓拟合失败'});}
};
