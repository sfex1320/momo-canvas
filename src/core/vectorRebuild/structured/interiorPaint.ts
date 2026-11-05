/** 白底形、隐藏承托和重复Alpha外缘统一使用可编辑三次贝塞尔。 */
import type {FitPath,Point} from './types';
import {fitPath} from './geometry';
import {simplificationParameters} from './simplification';

export function fitInteriorPaint(points:Point[],materialSide?:number,adjustment:{tolerance:number;smoothing:number;maxTolerance?:number}={tolerance:1,smoothing:50}):FitPath {
  const p=simplificationParameters(adjustment.tolerance,points,adjustment.smoothing);
  if(adjustment.maxTolerance!==undefined)return fitPath(points,true,{...p,tolerance:2+p.s,smoothing:adjustment.smoothing,sidePolicy:'face',materialSide,bias:.15,strategy:'adaptive'});
  return fitPath(points,true,{...p,tolerance:Math.max(.3,p.tolerance),contourBudget:adjustment.tolerance<=1?.04+.08*(adjustment.tolerance-.3)/.7:.12+1.5*p.s,curveRounding:.01+.25*p.s,smoothing:adjustment.smoothing,sidePolicy:'face',materialSide,bias:0,strategy:'adaptive'});
}

/** 重复填色外缘微收，避免抗锯齿重叠抬高Alpha；按原外缘实测而非移位轮廓。 */
export function fitAlphaPaint(points:Point[],materialSide?:number,inset=.2,adjustment={tolerance:1,smoothing:50}):FitPath {
  const p=simplificationParameters(adjustment.tolerance,points,adjustment.smoothing);
  const fit=fitPath(points,true,{...p,tolerance:Math.max(.3,p.tolerance),contourBudget:adjustment.tolerance<=1?.03+.03*(adjustment.tolerance-.3)/.7:.06+1.5*p.s,curveRounding:.01+.25*p.s,smoothing:adjustment.smoothing,sidePolicy:'face',materialSide,bias:inset*1.2,strategy:'adaptive'});
  fit.optimizer.method+='；重复Alpha外缘微收并按原轮廓复检';
  return fit;
}
