import type { PosterBox, PosterMatrix, PosterSize } from '../types';
import { layerOutputSize } from '../layerGeometry.ts';

function validSize(size: PosterSize) {
  if (![size.width, size.height].every(v => Number.isFinite(v) && v > 0)) throw Error('海报尺寸必须为有限正数');
}

/** 新任务精确输出只生效一次；旧组继续沿用已有倍率规则。 */
export function posterOutputSize(group: { posterJob?: { outputSize: PosterSize }; layerCanvasSize?: PosterSize; layerOutputScale?: number }): PosterSize {
  const explicit = group.posterJob?.outputSize;
  const size = explicit ?? group.layerCanvasSize;
  if (!size) throw Error('缺少海报输出尺寸');
  validSize(size);
  if (!explicit) return layerOutputSize(size.width, size.height, group.layerOutputScale);
  if (![size.width, size.height].every(Number.isInteger)) throw Error('海报输出尺寸必须为整数像素');
  if (Math.max(size.width,size.height)>8192 || size.width*size.height>24_000_000) throw Error('海报输出超过单边8192或2400万像素上限');
  return { ...size };
}

export function mapPosterRect(box: PosterBox, m: PosterMatrix) {
  if (!box.every(Number.isFinite) || box[2]<=0 || box[3]<=0) throw Error('海报矩形尺寸无效');
  if (!m.every(Number.isFinite) || Math.abs(m[0]*m[3]-m[1]*m[2])<1e-12) throw Error('海报坐标矩阵无效');
  const [x,y,w,h]=box, [a,b,c,d,e,f]=m;
  const corners=[[x,y],[x+w,y],[x,y+h],[x+w,y+h]].map(([px,py])=>[a*px+c*py+e,b*px+d*py+f]);
  const left=Math.round(Math.min(...corners.map(p=>p[0]))),top=Math.round(Math.min(...corners.map(p=>p[1])));
  return {left,top,width:Math.max(1,Math.round(Math.max(...corners.map(p=>p[0])))-left),height:Math.max(1,Math.round(Math.max(...corners.map(p=>p[1])))-top)};
}

/** 等比留边，不裁切；所有变换均为像素空间，与DPR和画布视口无关。 */
export function containPosterMatrix(from: PosterSize, to: PosterSize): PosterMatrix {
  validSize(from); validSize(to);
  const k=Math.min(to.width/from.width,to.height/from.height);
  return [k,0,0,k,(to.width-from.width*k)/2,(to.height-from.height*k)/2];
}
export function multiplyPosterMatrices(outer: PosterMatrix, inner: PosterMatrix): PosterMatrix {
  const [a,b,c,d,e,f]=outer,[g,h,i,j,k,l]=inner;
  return [a*g+c*h,b*g+d*h,a*i+c*j,b*i+d*j,a*k+c*l+e,b*k+d*l+f];
}
export function acceptsPosterResult(originBoardId: string, inputRevision: number, destinationBoardId: string, currentRevision: number): boolean {
  return !!originBoardId && originBoardId===destinationBoardId && Number.isInteger(inputRevision) && inputRevision>=0 && inputRevision===currentRevision;
}
