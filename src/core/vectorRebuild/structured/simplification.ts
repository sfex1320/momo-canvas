/** 点数参数的同一源像素预算：1 为默认，3 为最简，0.3 为最细。 */
import type {Point} from './types';
export function simplificationParameters(tolerance:number,points:Point[],smoothing=50){
  // 简端集中释放预算，避免大图在0–50区间过早撞上有界跨度的点数下限。
  const s=Math.max(0,Math.min(1,(tolerance-1)/2))**2,detail=Math.max(0,(1-tolerance)/.7);
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for(const [x,y] of points){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}
  const scale=Math.max(1,Math.min(2,Math.sqrt(Math.max(x1-x0,y1-y0)/192)));
  return {s,tolerance:(.4-.18*detail)+1.1*s*scale,outerLimit:.27+.98*s*scale,
    smoothingSigma:(.4-.2*detail)+.8*s*scale+(smoothing-50)*.001,
    cornerTurn:55+45*s+.4*(smoothing-50),cornerWindowPx:4.8+2*s*scale};
}
