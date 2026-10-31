/** 从本机 P1/P2c 原型移植；数学公式、阈值与遍历顺序保持不变。 */
import type { Point, Segment, FitPath, DrawingPath, DrawingPathMetadata, Crossing, StrokeDetail, LaceEntry } from './types';
import {dist} from './baseGeometry';

const distance=(p: Point,a: Point,b: Point)=>{const dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1)));return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);};
const nearest=(p: Point,points: Point[])=>{let d=Infinity;for(let i=1;i<points.length;i++)d=Math.min(d,distance(p,points[i-1],points[i]));return d;};

// 每条配对链独立拥有墨迹。外侧完全保留 P2b 的两侧像素，内部接缝留重叠，避免人工分割白缝。
export function separateLaces(detail: Pick<StrokeDetail,"strokes"|"crossings">,ink: Uint8Array,w: number,h: number) {
  const {strokes}=detail,rank=new Map(strokes.map((s,i)=>[s.sourceStrokeIndex,i]));
  const crossings: Crossing[]=detail.crossings.map(c=>{
    const ids=c.strokeIds.filter(i=>rank.has(i)),upper=ids.reduce((a,b)=>rank.get(a)!>rank.get(b)!?a:b,ids[0]);
    const changed=upper!==c.upperStroke;
    return {...c,strokeIds:ids,upperStroke:upper,originalUpperStroke:c.upperStroke,basis:changed?'推断：原局部 T 顺序成环，采用已记录的无环绘制序':c.basis,hiddenCompletion:[],orderResolved:changed};
  });
  const entries: LaceEntry[]=strokes.map((s,i)=>({stroke:s,index:i+1,mask:new Uint8Array(w*h),centerline:s.points.map(p=>[...p]),hiddenExtensions:[]}));
  for(const e of entries)for(const c of crossings.filter(c=>c.strokeIds.includes(e.stroke.sourceStrokeIndex)&&c.upperStroke!==e.stroke.sourceStrokeIndex)) {
    // 未配对的 T 端点延续进入横笔内部；X 配对本身已贯穿交点。
    for(const end of [0,1]) {
      const q=end?[...e.centerline].reverse():e.centerline,at=q[0];
      if(dist(at,c.position)>4)continue;
      let j=1;while(j<q.length-1&&dist(at,q[j])<3)j++;
      const l=dist(at,q[j])||1,d=[(at[0]-q[j][0])/l,(at[1]-q[j][1])/l],length=Math.max(1.5,Math.min(4,e.stroke.width/2+1));
      const to=[at[0]+d[0]*length,at[1]+d[1]*length];
      if(end)e.centerline.push(to);else e.centerline.unshift(to);
      const extension={node:c.node,from:at,to,length,basis:'推断：沿原末端切线补入上层黑笔触，墨迹外侧不扩张'};
      e.hiddenExtensions.push(extension);c.hiddenCompletion!.push({stroke:e.stroke.sourceStrokeIndex,...extension});
    }
  }
  for(let i=0;i<ink.length;i++)if(ink[i]) {
    const p=[i%w+.5,Math.floor(i/w)+.5],ds=entries.map(e=>nearest(p,e.centerline)),best=Math.min(...ds);
    // 0.9px 是内部重叠，不是导出宽度；宽度仍取每链 XOR 及其两侧墨迹的可变宽残差。
    for(let k=0;k<entries.length;k++)if(ds[k]<=best+.9)entries[k].mask[i]=1;
  }
  // 交点双方保留完整墨迹，在隐藏上层根时下层不被挖孔。
  for(const c of crossings)for(const id of c.strokeIds) {
    const e=entries.find(e=>e.stroke.sourceStrokeIndex===id)!,radius=Math.min(4,Math.max(1.8,e.stroke.width/2+.8));
    for(let y=Math.max(0,Math.floor(c.position[1]-radius));y<Math.min(h,Math.ceil(c.position[1]+radius));y++)for(let x=Math.max(0,Math.floor(c.position[0]-radius));x<Math.min(w,Math.ceil(c.position[0]+radius));x++)if(ink[y*w+x]&&dist([x+.5,y+.5],c.position)<=radius)e.mask[y*w+x]=1;
  }
  return {entries,crossings};
}

export function compoundPath(paths: FitPath[],metadata: DrawingPathMetadata): DrawingPath {
  let offset=0;
  const segments: Segment[]=[];for(const p of paths){segments.push(...p.segments.map(s=>({...s,from:s.from!+offset,to:s.to!+offset})));offset+=p.anchors.length;}
  const samples=paths.reduce((n,p)=>n+p.deviation.samples,0);
  return {...paths[0],...metadata,closed:true,subpaths:paths,anchors:paths.flatMap(p=>p.anchors),segments,
    deviation:{max:Math.max(...paths.map(p=>p.deviation.max)),mean:paths.reduce((n,p)=>n+p.deviation.mean*p.deviation.samples,0)/(samples||1),samples},
    sidedDeviation:{inward:Math.max(...paths.map(p=>p.sidedDeviation!.inward)),outward:Math.max(...paths.map(p=>p.sidedDeviation!.outward)),samplingStep:.125,limit:.3},g1:{maxSin:Math.max(...paths.map(p=>p.g1.maxSin))}};
}
