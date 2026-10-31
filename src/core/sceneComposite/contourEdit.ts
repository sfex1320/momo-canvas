import type {ScenePoint} from '../types';
/** 加点沿最近边插入，避免把新顶点接到最后一条边而产生自交。 */
export function insertContourPoint(points:ScenePoint[],at:ScenePoint,aspect=1):ScenePoint[]{
  let best=Infinity,index=0,point:ScenePoint=at;
  points.forEach((a,i)=>{const b=points[(i+1)%points.length],dx=(b[0]-a[0])*aspect,dy=b[1]-a[1];
    const t=Math.max(0,Math.min(1,((at[0]-a[0])*aspect*dx+(at[1]-a[1])*dy)/(dx*dx+dy*dy||1)));
    const p:ScenePoint=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t],d=Math.hypot((p[0]-at[0])*aspect,p[1]-at[1]);
    if(d<best){best=d;index=i;point=p;}});
  if(points.some(p=>Math.hypot(p[0]-point[0],p[1]-point[1])<1e-6))return points;
  return [...points.slice(0,index+1),point,...points.slice(index+1)];
}
export function removeContourPoint(points:ScenePoint[],index:number):ScenePoint[]{return points.length>3?points.filter((_,i)=>i!==index):points;}
