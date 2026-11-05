import type {Point} from './types';
import {cross,dist,sub} from './baseGeometry';

/**
 * 正长度固定切线三次曲线必在两个端点及两条控制射线的凸包内。
 * 只排除距该凸包超过误差门的源点；不限制候选跨度，也不改变 DP 顺序。
 */
export function cubicCandidateBounds(points:Point[],candidates:number[],tangents:Point[],maxError:number) {
  const scanned=Int32Array.from(candidates),lower=new Float64Array(candidates.length),upper=new Float64Array(candidates.length);
  const endLower=new Float64Array(points.length),endUpper=new Float64Array(points.length);let endIndex=-1;
  let scale=1;for(let i=0;i<points.length;i++)scale=Math.max(scale,Math.abs(points[i][0]),Math.abs(points[i][1]));
  // 控制柄最长为弧长的两倍。留出比坐标/叉积舍入误差更宽的保护带，近边界仍走原算法。
  for(let i=1;i<points.length;i++)scale+=2*dist(points[i-1],points[i]);
  const roundoff=scale*1e-7;
  const allowances=tangents.map(t=>maxError*Math.hypot(...t)+roundoff);
  return (u:number,v:number)=>{
    const a=candidates[u],b=candidates[v],start=points[a],end=points[b],t0=tangents[u],t1=tangents[v],turn=cross(t0,t1);
    if(Math.abs(turn)<1e-10)return true;
    // DP 的终点单调递增；每条起点切线的区间极值只向前扫描一次。
    for(let k=scanned[u]+1;k<=b;k++){
      const side=t0[0]*(points[k][1]-start[1])-t0[1]*(points[k][0]-start[0]);
      lower[u]=Math.min(lower[u],side);upper[u]=Math.max(upper[u],side);
    }
    scanned[u]=b;
    const endSide=cross(t0,sub(end,start)),allow0=allowances[u];
    if(turn<0?lower[u]<Math.min(0,endSide)-allow0:upper[u]>Math.max(0,endSide)+allow0)return false;
    // 同一终点的反向区间极值供所有起点共享；总计 O(n²)，不逐候选扫描整段。
    if(endIndex!==v){
      let lo=0,hi=0;
      for(let k=b;k>=0;k--){const side=t1[0]*(points[k][1]-end[1])-t1[1]*(points[k][0]-end[0]);endLower[k]=lo=Math.min(lo,side);endUpper[k]=hi=Math.max(hi,side);}
      endIndex=v;
    }
    const startSide=cross(t1,sub(start,end)),allow1=allowances[v];
    return !(turn<0?endLower[a]<Math.min(0,startSide)-allow1:endUpper[a]>Math.max(0,startSide)+allow1);
  };
}
