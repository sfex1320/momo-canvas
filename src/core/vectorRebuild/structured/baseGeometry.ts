/** 从本机 P1/P2c 原型移植；数学公式、阈值与遍历顺序保持不变。 */
import type { Point, Segment, FitPath } from './types';
// 几何计划：角点固定；平滑段使用共享切线的三次贝塞尔，失败则细分。
export const add=(a: Point,b: Point): Point=>[a[0]+b[0],a[1]+b[1]];
export const sub=(a: Point,b: Point): Point=>[a[0]-b[0],a[1]-b[1]];
export const mul=(a: Point,s: number): Point=>[a[0]*s,a[1]*s];
export const dot=(a: Point,b: Point)=>a[0]*b[0]+a[1]*b[1];
export const cross=(a: Point,b: Point)=>a[0]*b[1]-a[1]*b[0];
export const length=(a: Point)=>Math.hypot(...a);
export const dist=(a: Point,b: Point)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
export const unit=(a: Point)=>mul(a,1/(length(a)||1));
export const signedArea=(p: Point[])=>p.reduce((s,a,i)=>s+cross(a,p[(i+1)%p.length]),0)/2;
const clamp=(v: number,a: number,b: number)=>Math.max(a,Math.min(b,v));
export function pointSegment(p: Point,a: Point,b: Point){const dx=b[0]-a[0],dy=b[1]-a[1],t=clamp(((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1),0,1);return Math.hypot(p[0]-(a[0]+dx*t),p[1]-(a[1]+dy*t));}
export function inside(p: Point,poly: Point[]){let hit=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit;}return hit;}
export function resample(points: Point[],closed: boolean,step=.65): Point[]{
  const p=[...points];if(closed)p.push(points[0]);
  const total=p.slice(1).reduce((s,q,i)=>s+dist(p[i],q),0);step=Math.min(step,total/(closed?8:4)||step);
  let out=[p[0]],remaining=step;
  for(let i=1;i<p.length;i++){let a=p[i-1],b=p[i],n=dist(a,b);while(n>=remaining&&n>1e-9){a=add(a,mul(sub(b,a),remaining/n));out.push(a);n=dist(a,b);remaining=step;}remaining-=n;}
  if(!closed){if(dist(out[out.length-1]!,p[p.length-1]!)>1e-6)out.push(p[p.length-1]!);else out[out.length-1]=p[p.length-1]!;}if(closed&&dist(out[0],out[out.length-1]!)<step*.3)out.pop();return out;
}
export function cubicAt(s: Segment,t: number): Point{
  // 保持原型的加法括号与乘法次序，只消除每次求值的中间二维数组。
  const u=1-t,a=u*u*u,b=3*u*u*t,c=3*u*t*t,d=t*t*t;
  return [(s.p0[0]*a+s.c1![0]*b)+(s.c2![0]*c+s.p1[0]*d),(s.p0[1]*a+s.c1![1]*b)+(s.c2![1]*c+s.p1[1]*d)];
}
export function flattenSegment(s: Segment,step=.2): Point[]{
  if(s.type==='line')return [s.p0,s.p1];
  const l=dist(s.p0,s.c1!)+dist(s.c1!,s.c2!)+dist(s.c2!,s.p1),n=Math.max(4,Math.ceil(l/step));return Array.from({length:n+1},(_,i)=>cubicAt(s,i/n));
}
// 空间格装的是线段；最近距离计算到线段本身，而不是仅计算到顶点。
export function segmentIndex(points: Point[],closed=false,cell=4): (p: Point)=>number{
  const segs: Point[][]=[],grid=new Map<number,Map<number,number[]>>();
  for(let i=1;i<points.length+(closed?1:0);i++){
    const a=points[i-1],b=points[i%points.length],id=segs.length;segs.push([a,b]);
    for(let y=Math.floor(Math.min(a[1],b[1])/cell);y<=Math.floor(Math.max(a[1],b[1])/cell);y++)for(let x=Math.floor(Math.min(a[0],b[0])/cell);x<=Math.floor(Math.max(a[0],b[0])/cell);x++){let row=grid.get(y);if(!row){row=new Map();grid.set(y,row);}if(!row.has(x))row.set(x,[]);row.get(x)!.push(id);}
  }
  const visited=new Uint32Array(segs.length);let epoch=0;
  return p=>{
    if(++epoch===0xffffffff){visited.fill(0);epoch=1;}
    let best=Infinity,seenCount=0;const x=Math.floor(p[0]/cell),y=Math.floor(p[1]/cell);
    for(let r=0;r<10000;r++){
      for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){if(r&&Math.abs(dx)!==r&&Math.abs(dy)!==r)continue;for(const id of grid.get(y+dy)?.get(x+dx)||[]){if(visited[id]===epoch)continue;visited[id]=epoch;seenCount++;best=Math.min(best,pointSegment(p,segs[id][0],segs[id][1]));}}
      const bound=Math.min(p[0]-(x-r)*cell,(x+r+1)*cell-p[0],p[1]-(y-r)*cell,(y+r+1)*cell-p[1]);if(best<=bound||seenCount===segs.length)return Number.isFinite(best)?best:0;
    }throw Error('最近距离搜索超限');
  };
}
export function deviation(source: Point[],segments: Segment[],closed=false,step=.2){
  const flat=segments.flatMap(s=>flattenSegment(s,step).slice(0,-1));flat.push(segments[segments.length-1]!.p1);
  const toFit=segmentIndex(flat),toSource=segmentIndex(source,closed);let max=0,sum=0,count=0;
  for(const [list,query] of [[resample(source,closed,step),toFit],[flat,toSource]] as [Point[],(p: Point)=>number][])for(const p of list){const d=query(p);max=Math.max(max,d);sum+=d;count++;}
  return {max,mean:sum/(count||1),samples:count,samplingStep:step,reference:closed?'亚像素测量轮廓':'骨架中心线',method:'双向采样点到折线段最近距离；非真实设计真值'};
}
export function checkG1(path: Pick<FitPath,"anchors"|"segments">){let maxSin=0,checked=0;for(let i=0;i<path.anchors.length;i++){
  const a=path.anchors[i];if(a.type!=='smooth')continue;
  const prev=path.segments[(i-1+path.segments.length)%path.segments.length],next=path.segments[i];if(!prev||!next)continue;
  const u=unit(sub(a.position,a.handleIn||prev.p0)),v=unit(sub(a.handleOut||next.p1,a.position));maxSin=Math.max(maxSin,Math.abs(cross(u,v)),dot(u,v)<0?1:0);checked++;
}return {checked,maxSin};}
const n=(x: number)=>Number(x.toFixed(4));
export function pathD(p: Pick<FitPath,"anchors"|"segments"|"closed">){let d=`M${p.anchors[0].position.map(n).join(',')}`;for(const s of p.segments)d+=s.type==='line'?`L${s.p1.map(n).join(',')}`:`C${s.c1!.map(n).join(',')} ${s.c2!.map(n).join(',')} ${s.p1.map(n).join(',')}`;return d+(p.closed?'Z':'');}
