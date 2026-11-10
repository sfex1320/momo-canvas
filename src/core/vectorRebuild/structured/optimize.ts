/** 管线末尾的可撤回优化：主色/检测结果只读，所有预算都是源图像素。 */
import type { DrawingGeometry, DrawingPart, DrawingPath, DrawingSource, FitPath, Point, Segment, StructuredRedrawInput, StructuredRedrawResult, RasterBackend, PaletteColor } from './types';
import { fitDrawing } from './drawing';
import { drawingPaints, drawingPathD, layeredSvg, normalizeProximityWinding } from './render';
import { similarColorGroups } from './colorMerge';
import { rgbToLab, components, extractContours } from './raster';
import { gradientRgb } from './gradientPaint';
import { inside, signedArea, flattenSegment, pointSegment, segmentIndex, checkG1, dist } from './baseGeometry';
import { svgStructure, pixelMetrics } from './metrics';
import { compactStructuredResult, packStructureSnapshot } from '../structuredCandidate';
import { createReplay } from './refit';
import { auditSvg } from '../svgAudit';
import { gradientDef } from './gradientPaint';
import { fitPath } from './geometry';
import { checkCore } from './compute';
import { pathD } from './baseGeometry';
import type { SvgPaint } from './svgObjects';
import { optimizePathBatch, type PathOptimizationTimes, type PathOptimizer } from './parallelOptimize';
import { optimizationTiming, type OptimizationPhase } from './optimizationTiming';
import type { PixelMetricReference } from './metrics';
import type { RasterPixels, ProgressListener } from './types';
export interface OptimizationRuntime {
  createPathOptimizer?:()=>PathOptimizer;
  rendered?:{svg:string;pixels:RasterPixels}; reference?:PixelMetricReference;
  onRendered?:(svg:string,pixels:RasterPixels)=>void; onProgress?:ProgressListener;
}

export const STRUCTURE_OPTIMIZE_LIMITS={
  mergeDeltaE:4.5,fragmentDeltaE:6,fragmentAreaRatio:.0005,adjacencyPx:1.5,
  scaleStart:1024,scaleEnd:3840,largeTolerance:3,maxTolerance:4.5,
  g1Sin:.06,collinearPx:.0001,mergePasses:6,
  objectColorDeltaE:6,maeIncrease:1,localInkRetention:.95,maxAttempts:3,
  objectSamples:8,darkChannelMax:100,
  alphaVisibleMin:1,
  visibleBlockChannelDelta:48,visibleBlockMinRadius:2,visibleBlockMinPixels:16,visibleBlockAreaRatio:.00002,visibleBlockSampleCell:16,
  nearbyDistanceRatio:.02,nearbyMaxAreaRatio:.08,nearbyMaxSpanRatio:.35,nearbyGroupSpanRatio:.6,
  nearbyCellBudget:512,nearbyCandidateBudget:256,
  continuousFragmentThickness:3,continuousFragmentRadius:8,continuousSourceDelta:5,continuousMinGain:.4,continuousSubpixelArea:.5,continuousFeatherArea:4,continuousFeatherAlpha:250,
} as const;
export function structureTolerance(tolerance:number,width:number,height:number):number {
  const t=Math.max(0,Math.min(1,(Math.max(width,height)-STRUCTURE_OPTIMIZE_LIMITS.scaleStart)/(STRUCTURE_OPTIMIZE_LIMITS.scaleEnd-STRUCTURE_OPTIMIZE_LIMITS.scaleStart)));
  return Math.min(STRUCTURE_OPTIMIZE_LIMITS.maxTolerance,tolerance*(1+t*(STRUCTURE_OPTIMIZE_LIMITS.largeTolerance-1)));
}
const unit=(p:Point):Point=>{const l=Math.hypot(...p)||1;return p.map(v=>v/l);};
const tangent=(s:Segment,end:boolean)=>unit(end?[s.p1[0]-(s.c2??s.p0)[0],s.p1[1]-(s.c2??s.p0)[1]]:[(s.c1??s.p1)[0]-s.p0[0],(s.c1??s.p1)[1]-s.p0[1]]);
const continuous=(a:Segment,b:Segment)=>{const u=tangent(a,true),v=tangent(b,false);return u[0]*v[0]+u[1]*v[1]>0&&Math.abs(u[0]*v[1]-u[1]*v[0])<=STRUCTURE_OPTIMIZE_LIMITS.g1Sin;};
/** 两段共用首尾切线，最小二乘只求两个手柄长度；保留 G1，双向误差再验。 */
function joinSegments(a:Segment,b:Segment,tolerance:number):Segment|null {
  if(!continuous(a,b)||dist(a.p0,b.p1)<1e-6)return null;
  if(a.type==='line'&&b.type==='line')return pointSegment(a.p1,a.p0,b.p1)<=STRUCTURE_OPTIMIZE_LIMITS.collinearPx?{type:'line',p0:a.p0,p1:b.p1}:null;
  const points=[...flattenSegment(a,.75).slice(0,-1),...flattenSegment(b,.75)],u=tangent(a,false),v=tangent(b,true),lengths=[0];
  for(let i=1;i<points.length;i++)lengths.push(lengths[i-1]+dist(points[i-1],points[i]));
  const length=lengths[lengths.length-1];let aa=0,ab=0,bb=0,ay=0,by=0;
  for(let i=0;i<points.length;i++){
    const t=lengths[i]/(length||1),q=1-t,k=3*q*q*t,l=-3*q*t*t;
    const base=[(q*q*q+3*q*q*t)*a.p0[0]+(3*q*t*t+t*t*t)*b.p1[0],(q*q*q+3*q*q*t)*a.p0[1]+(3*q*t*t+t*t*t)*b.p1[1]],d=[points[i][0]-base[0],points[i][1]-base[1]];
    aa+=k*k;ab+=k*l*(u[0]*v[0]+u[1]*v[1]);bb+=l*l;ay+=k*(u[0]*d[0]+u[1]*d[1]);by+=l*(v[0]*d[0]+v[1]*d[1]);
  }
  const det=aa*bb-ab*ab;if(Math.abs(det)<1e-10)return null;
  const x=(ay*bb-by*ab)/det,y=(by*aa-ay*ab)/det;if(x<=0||y<=0||Math.max(x,y)>length*1.5)return null;
  const joined:Segment={type:'curve',p0:a.p0,p1:b.p1,c1:a.p0.map((n,i)=>n+x*u[i]),c2:b.p1.map((n,i)=>n-y*v[i])};
  const flat=flattenSegment(joined,.5),toNew=segmentIndex(flat),toOld=segmentIndex(points);
  if(points.some(p=>toNew(p)>tolerance)||flat.some(p=>toOld(p)>tolerance))return null;
  return joined;
}
function assembled(path:FitPath,segments:Segment[]):FitPath {
  const anchors=segments.map((s,i)=>{
    const prev=segments[(i-1+segments.length)%segments.length],old=path.anchors.find(a=>dist(a.position,s.p0)<1e-7);
    return {position:s.p0,type:old?.type??'smooth',angle:old?.angle??null,handleIn:prev.type==='curve'?prev.c2!:null,handleOut:s.type==='curve'?s.c1!:null};
  });
  if(!path.closed){anchors[0].handleIn=null;const last=segments[segments.length-1];anchors.push({position:last.p1,type:'corner',angle:0,handleIn:last.c2??null,handleOut:null});}
  const next={...path,anchors,segments};next.g1=checkG1(next);return next;
}
/** 每轮缩短路径，误差始终对原路径复核，不能多轮累积漂移。 */
export function simplifyAnchors(path:FitPath,tolerance:number):FitPath {
  if(path.segments.length<2)return path;
  const original=path.segments.flatMap(s=>flattenSegment(s,.5).slice(0,-1));original.push(path.segments[path.segments.length-1].p1);
  const distance=segmentIndex(original,path.closed);let segments=path.segments;
  for(let pass=0;pass<STRUCTURE_OPTIMIZE_LIMITS.mergePasses;pass++){
    const next:Segment[]=[];let changed=false;
    for(let i=0;i<segments.length;i++){
      const a=segments[i],b=segments[i+1],candidate=b&&(!path.closed||segments.length>3)?joinSegments(a,b,tolerance):null;
      if(candidate&&flattenSegment(candidate,.5).every(p=>distance(p)<=tolerance)){next.push(candidate);i++;changed=true;}else next.push(a);
    }
    segments=next;if(!changed)break;
  }
  const next=assembled(path,segments),toNew=segmentIndex(segments.flatMap(s=>flattenSegment(s,.5)),path.closed);
  return original.some(p=>toNew(p)>tolerance)?path:next;
}
const paintRgb=(p:DrawingPath,x:number,y:number)=>p.gradient?gradientRgb(p.gradient,x,y):[1,3,5].map(i=>parseInt(p.color.slice(i,i+2),16));
const delta=(a:number[],b:number[])=>Math.hypot(...rgbToLab(a).map((v,i)=>v-rgbToLab(b)[i]));
const pointsOf=(p:DrawingPath)=>p.segments.flatMap(s=>flattenSegment(s,.5).slice(0,-1));
const bounds=(p:Point[])=>{const box=[Infinity,Infinity,-Infinity,-Infinity];for(const [x,y] of p){box[0]=Math.min(box[0],x);box[1]=Math.min(box[1],y);box[2]=Math.max(box[2],x);box[3]=Math.max(box[3],y);}return box;};
/** 邻接只查预算内的网格；不能为相距数千像素的点做无界最近邻搜索。 */
function nearBoundaries(polygons:Point[][],limit:number):(p:Point)=>boolean {
  const cell=Math.max(4,limit*2),grid=new Map<string,[Point,Point][]>();
  for(const b of polygons)for(let i=0;i<b.length;i++){
    const p=b[i],q=b[(i+1)%b.length];
    for(let y=Math.floor((Math.min(p[1],q[1])-limit)/cell);y<=Math.floor((Math.max(p[1],q[1])+limit)/cell);y++)for(let x=Math.floor((Math.min(p[0],q[0])-limit)/cell);x<=Math.floor((Math.max(p[0],q[0])+limit)/cell);x++){
      const key=x+','+y,list=grid.get(key)??[];list.push([p,q]);grid.set(key,list);
    }
  }
  return p=>(grid.get(Math.floor(p[0]/cell)+','+Math.floor(p[1]/cell))??[]).some(([x,y])=>pointSegment(p,x,y)<=limit);
}
const touches=(a:Point[],b:Point[],limit:number)=>a.some(nearBoundaries([b],limit));
/** 叠放的承托色已在后方：相同预测色的内区只需一份；高反差小字始终留下。 */
export function absorbFragments(part:DrawingPart,width:number,height:number,strength=1,layering:'cutout'|'stacked'='stacked'):{part:DrawingPart;removed:string[]} {
  const removed=new Set<string>(),polygons=new Map(part.paths.map(p=>[p.id,pointsOf(p)])),boxes=new Map([...polygons].map(([id,p])=>[id,bounds(p)]));
  const palette=part.paths.map((p,i)=>({id:String(i),hex:p.color,rgb:paintRgb(p,0,0),lab:rgbToLab(paintRgb(p,0,0)),pixels:1,share:1/part.paths.length}));
  const groups=similarColorGroups(palette,STRUCTURE_OPTIMIZE_LIMITS.mergeDeltaE*strength),similar=(a:number,b:number)=>groups.some(g=>g.some(p=>p.id===String(a))&&g.some(p=>p.id===String(b)));
  // 使用现有分环/叠放结果识别内腔，孔洞不能当作可吸收的小对象。
  // 挖空的复合外环也需保护；只删外环会让剩余孔洞反变成独立填色。
  const paints=drawingPaints(part,layering),holes=new Set(paints.flatMap(p=>{const rings=p.d.match(/M[^M]*/g)??[];return (layering==='cutout'&&rings.length>1?rings:rings.slice(1)).map(d=>d.trim());}));
  for(let i=0;i<part.paths.length;i++){
    const p=part.paths[i],polygon=polygons.get(p.id)!,box=boxes.get(p.id)!;
    if(!p.closed||p.subpaths?.length||['lace','detail','shoelace'].includes(p.role)||holes.has(drawingPathD(p).trim()))continue;
    const area=Math.abs(signedArea(polygon)),small=area<width*height*STRUCTURE_OPTIMIZE_LIMITS.fragmentAreaRatio*strength;
    for(let j=0;j<i;j++){
      const base=part.paths[j],outer=polygons.get(base.id)!,b=boxes.get(base.id)!;
      if(removed.has(base.id)||!base.closed||base.subpaths?.length||!['base-face','face'].includes(base.role)||Math.abs(signedArea(outer))<=area||box[0]<b[0]||box[1]<b[1]||box[2]>b[2]||box[3]>b[3])continue;
      // 必须贴着或覆盖当前对象；远处的同色细节不参与近邻吸收。
      if(!polygon.filter((_,k)=>k%Math.max(1,Math.floor(polygon.length/48))===0).every(q=>inside(q,outer)))continue;
      const limit=(small?STRUCTURE_OPTIMIZE_LIMITS.fragmentDeltaE:STRUCTURE_OPTIMIZE_LIMITS.mergeDeltaE)*strength;
    if(!small&&!p.gradient&&!base.gradient&&!similar(i,j))continue;
      const samples=polygon.filter((_,k)=>k%Math.max(1,Math.floor(polygon.length/48))===0);
      samples.push([(box[0]+box[2])/2,(box[1]+box[3])/2]);
      if(samples.every(([x,y])=>delta(paintRgb(p,x,y),paintRgb(base,x,y))<=limit)){removed.add(p.id);break;}
    }
  }
  return {part:{...part,paths:part.paths.filter(p=>!removed.has(p.id))},removed:[...removed]};
}
/** 只合并实际接壤的近色填色。栅格并集复用现有连通块/轮廓提取和拟合，内腔随复合环保留。 */
export async function mergeAdjacentObjects(part:DrawingPart,width:number,height:number,backend:RasterBackend,tolerance=1,strength=1,layering:'cutout'|'stacked'='stacked'):Promise<{part:DrawingPart;svg:string;updates:Map<string,DrawingGeometry>;merged:string[][]}> {
  const sourcePaths=part.paths.map(path=>({path,d:drawingPathD(path)})),paints=drawingPaints(part,layering),objects=paints.map(p=>{
    const paths=sourcePaths.filter(({d})=>p.d.includes(d)).map(({path})=>path),outer=paths[0],polygon=outer?pointsOf(outer):[];
    return {paint:p,paths,outer,polygon,box:bounds(polygon),area:Math.abs(signedArea(polygon))};
  }),parents=objects.map((_,i)=>i),root=(i:number):number=>parents[i]===i?i:parents[i]=root(parents[i]);
  const groups=new Map<number,typeof objects>(),updates=new Map<string,DrawingGeometry>(),deleted=new Set<string>(),replacements=new Map<string,DrawingPath[]>(),merged:string[][]=[];
  for(let i=0;i<objects.length;i++)for(let j=i+1;j<objects.length;j++){
    const a=objects[i],b=objects[j];if(!a.outer||!b.outer||a.outer.role!==b.outer.role||a.paint.stroke!=='none'||b.paint.stroke!=='none'||['lace','detail','shoelace','base-face'].includes(a.outer.role)||a.box[0]>b.box[2]+STRUCTURE_OPTIMIZE_LIMITS.adjacencyPx||a.box[2]<b.box[0]-STRUCTURE_OPTIMIZE_LIMITS.adjacencyPx||a.box[1]>b.box[3]+STRUCTURE_OPTIMIZE_LIMITS.adjacencyPx||a.box[3]<b.box[1]-STRUCTURE_OPTIMIZE_LIMITS.adjacencyPx)continue;
    const sample=[...a.polygon,...b.polygon].filter((_,k)=>k%Math.max(1,Math.floor((a.polygon.length+b.polygon.length)/48))===0);
    const fragment=Math.min(a.area,b.area)<width*height*STRUCTURE_OPTIMIZE_LIMITS.fragmentAreaRatio*strength;
    if(!sample.every(([x,y])=>delta(paintRgb(a.outer!,x,y),paintRgb(b.outer!,x,y))<=(fragment?STRUCTURE_OPTIMIZE_LIMITS.fragmentDeltaE:STRUCTURE_OPTIMIZE_LIMITS.mergeDeltaE)*strength))continue;
    if(!touches(a.polygon,b.polygon,STRUCTURE_OPTIMIZE_LIMITS.adjacencyPx)&&!touches(b.polygon,a.polygon,STRUCTURE_OPTIMIZE_LIMITS.adjacencyPx))continue;
    parents[root(j)]=root(i);
  }
  objects.forEach((o,i)=>{const key=root(i);if(!groups.has(key))groups.set(key,[]);groups.get(key)!.push(o);});
  for(const group of groups.values()){
    if(group.length<2)continue;
    const members=group.flatMap(o=>o.paths),base=group.slice().sort((a,b)=>b.area-a.area)[0].outer!;
    // 单链只提供候选；最终仍逐对象核对目标色，禁止首尾色差累计。
    if(group.some(o=>o.polygon.some(([x,y])=>delta(paintRgb(o.outer!,x,y),paintRgb(base,x,y))>STRUCTURE_OPTIMIZE_LIMITS.objectColorDeltaE*strength)))continue;
    const box=bounds(group.flatMap(o=>o.polygon)).map((v,i)=>i<2?Math.floor(v)-2:Math.ceil(v)+2),rw=box[2]-box[0],rh=box[3]-box[1];if(rw<2||rh<2||rw*rh>width*height*1.1)continue;
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${rw}" height="${rh}" viewBox="${box[0]} ${box[1]} ${rw} ${rh}">${group.map(o=>`<path d="${o.paint.d}" fill="#ffffff" fill-rule="evenodd"/>`).join('')}</svg>`;
    const pixels=await backend.renderToPixels(svg,rw,rh),coverage=Float32Array.from({length:rw*rh},(_,i)=>pixels.rgba[i*4+3]/255),mask=Uint8Array.from(coverage,v=>v>=.5?1:0),cc=components(mask,rw,rh,0);
    const regions=cc.regions.filter(r=>r.color===1),loops=regions.flatMap(r=>extractContours(r,cc.ids,mask,[null,coverage],rw,rh)).map(points=>points.map(([x,y])=>[x+box[0],y+box[1]]));
    if(!loops.length||loops.length>members.length||regions.length>=group.length)continue;
    const geometries:DrawingGeometry[]=loops.map(points=>({role:base.role,color:base.color,...(base.gradient?{gradient:base.gradient}:{}),points,closed:true,materialSide:Math.sign(signedArea(points))||1}));
    const source:DrawingSource={...part,geometries,laceEntries:[]},fits=fitDrawing([source],tolerance)[0].paths;
    if(fits.some(p=>p.deviation.max>tolerance))continue;
    const paths=fits.map((p,i)=>({...p,...simplifyAnchors(p,tolerance*.5),id:members[i].id}));
    for(const p of members)deleted.add(p.id);replacements.set(members[0].id,paths);paths.forEach((p,i)=>updates.set(p.id,geometries[i]));merged.push(members.map(p=>p.id));
  }
  const next={...part,paths:part.paths.flatMap(p=>replacements.get(p.id)??(deleted.has(p.id)?[]:[p]))};
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${drawingPaints(next,layering).map((p,i)=>`${p.gradient?gradientDef(p.gradient,'merge'+i):''}<path d="${p.d}" fill="${p.gradient?'url(#merge'+i+')':p.fill}" fill-rule="evenodd" stroke="${p.stroke}" stroke-width="${p.width}"/>`).join('')}</svg>`;
  return {part:next,svg,updates,merged};
}
/** 相近的独立小对象只组合原绘制轮廓；不补桥、不改锚点，也不跨部件/渐变归属。 */
export async function mergeNearbyObjects(part:DrawingPart,width:number,height:number,backend:RasterBackend,strength=1,tolerance=structureTolerance(1,width,height)*strength,layering:'cutout'|'stacked'='stacked'):Promise<{part:DrawingPart;merged:string[][];rejected:number}> {
  const paints=drawingPaints(part,layering),long=Math.max(width,height),distance=long*STRUCTURE_OPTIMIZE_LIMITS.nearbyDistanceRatio*strength,cell=Math.max(1,distance*2);
  // 透明填面的外环可与另一填色的内腔同形；归属须同时匹配角色、填色与渐变。
  const ringKey=(role:string|undefined,color:string,gradient:DrawingPath['gradient'],d:string)=>JSON.stringify([role,color,gradient??null,d.trim()]);
  const ringSources=new Map(part.paths.flatMap(p=>(p.subpaths??[p]).map(r=>[ringKey(p.role,p.color,p.gradient,pathD(r)),{path:p,ring:r}] as const)));
  const objects=paints.map((paint,index)=>{
    const rings=(paint.d.match(/M[^M]*/g)??[]).map(d=>ringSources.get(ringKey(paint.role,paint.fill,paint.gradient,d))),outer=rings[0]?.path;
    const polygons=rings.map(r=>r?pointsOf({...r.path,...r.ring}):[]),points=polygons.flat(),box=bounds(points),area=polygons.reduce((n,p,i)=>n+(i?-1:1)*Math.abs(signedArea(p)),0);
    const winding=Math.sign(signedArea(polygons[0]??[]));
    const eligible=!!outer&&!outer.subpaths&&rings.every(Boolean)&&outer.closed&&paint.stroke==='none'&&paint.fill!=='none'&&!['lace','shoelace','detail','occlusion-face','joint-face'].includes(outer.role)&&area>0&&area<=width*height*STRUCTURE_OPTIMIZE_LIMITS.nearbyMaxAreaRatio&&Math.max(box[2]-box[0],box[3]-box[1])<=long*STRUCTURE_OPTIMIZE_LIMITS.nearbyMaxSpanRatio;
    return {paint,index,outer,polygons,box,area,winding,eligible};
  });
  // 挖空中的同色内嵌岛属于独立墨迹（如眼睛/嘴）；不能由距离链穿过共同轮廓的孔洞合为一件。
  if(layering==='cutout'){
    const holes=objects.filter(o=>o.paint.role==='silhouette').flatMap(o=>o.polygons.slice(1).map(p=>({owner:o,polygon:p,box:bounds(p)})));
    for(const o of objects)if(o.eligible&&o.paint.role==='silhouette'&&holes.some(h=>h.owner!==o&&h.owner.paint.fill===o.paint.fill&&JSON.stringify(h.owner.paint.gradient)===JSON.stringify(o.paint.gradient)&&o.box[0]>=h.box[0]&&o.box[1]>=h.box[1]&&o.box[2]<=h.box[2]&&o.box[3]<=h.box[3]&&o.polygons[0].every(p=>inside(p,h.polygon))))o.eligible=false;
  }
  type ObjectInfo=typeof objects[number];
  const gap=(a:number[],b:number[])=>Math.hypot(Math.max(0,a[0]-b[2],b[0]-a[2]),Math.max(0,a[1]-b[3],b[1]-a[3]));
  const joinedBox=(a:number[],b:number[])=>[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[2],b[2]),Math.max(a[3],b[3])];
  const grid=new Map<string,number[]>(),range=(box:number[],extra=0)=>[Math.floor((box[0]-extra)/cell),Math.floor((box[1]-extra)/cell),Math.floor((box[2]+extra)/cell),Math.floor((box[3]+extra)/cell)];
  for(const o of objects.filter(o=>o.eligible)){
    const r=range(o.box);if((r[2]-r[0]+1)*(r[3]-r[1]+1)>STRUCTURE_OPTIMIZE_LIMITS.nearbyCellBudget){o.eligible=false;continue;}
    for(let y=r[1];y<=r[3];y++)for(let x=r[0];x<=r[2];x++){const key=x+','+y,list=grid.get(key)??[];if(list.length<STRUCTURE_OPTIMIZE_LIMITS.nearbyCandidateBudget)list.push(o.index);grid.set(key,list);}
  }
  const nearby=(o:ObjectInfo)=>{
    const r=range(o.box,distance),found=new Set<number>();let visits=0;
    search:for(let y=r[1];y<=r[3];y++)for(let x=r[0];x<=r[2];x++)for(const i of grid.get(x+','+y)??[]){if(++visits>STRUCTURE_OPTIMIZE_LIMITS.nearbyCellBudget*4)break search;found.add(i);if(found.size>=STRUCTURE_OPTIMIZE_LIMITS.nearbyCandidateBudget)break search;}
    return [...found].map(i=>objects[i]).filter(p=>p!==o&&gap(o.box,p.box)<=distance).sort((a,b)=>gap(o.box,a.box)-gap(o.box,b.box)||a.index-b.index);
  };
  const samePaint=(a:ObjectInfo,b:ObjectInfo)=>{
    if(a.outer!.role!==b.outer!.role||!!a.paint.gradient!==!!b.paint.gradient)return false;
    // 不同渐变场即使代表色相同也独立；同一场仍按实际位置预测色比较。
    if(a.paint.gradient&&JSON.stringify(a.paint.gradient)!==JSON.stringify(b.paint.gradient))return false;
    const points=[...a.polygons.flat(),...b.polygons.flat()],step=Math.max(1,Math.floor(points.length/48));
    return points.filter((_,i)=>i%step===0).every(([x,y])=>delta(paintRgb(a.outer!,x,y),paintRgb(b.outer!,x,y))<=STRUCTURE_OPTIMIZE_LIMITS.mergeDeltaE*strength);
  };
  const assigned=new Set<number>(),accepted:string[][]=[],merged:string[][]=[];let rejected=0;
  const svg=(list:SvgPaint[],box:number[])=>`<svg xmlns="http://www.w3.org/2000/svg" width="${box[2]-box[0]}" height="${box[3]-box[1]}" viewBox="${box[0]} ${box[1]} ${box[2]-box[0]} ${box[3]-box[1]}">${list.map((p,i)=>`${p.gradient?gradientDef(p.gradient,'near'+i):''}<path d="${p.d}" fill="${p.gradient?'url(#near'+i+')':p.fill}" fill-rule="${p.fillRule??'evenodd'}"/>`).join('')}</svg>`;
  for(const base of objects.filter(o=>o.eligible).sort((a,b)=>b.area-a.area||a.index-b.index)){
    if(assigned.has(base.index))continue;
    const group=[base],included=new Set([base.index]);let box=base.box;
    for(let k=0;k<group.length;k++)for(const next of nearby(group[k])){
      if(assigned.has(next.index)||included.has(next.index)||!samePaint(base,next))continue;
      const combined=joinedBox(box,next.box);if(Math.max(combined[2]-combined[0],combined[3]-combined[1])>long*STRUCTURE_OPTIMIZE_LIMITS.nearbyGroupSpanRatio)continue;
      group.push(next);included.add(next.index);box=combined;
    }
    if(group.length<2)continue;
    group.forEach(o=>assigned.add(o.index));
    const ordered=group.slice().sort((a,b)=>a.index-b.index),crop=box.map((v,i)=>i<2?Math.floor(v)-2:Math.ceil(v)+2),w=crop[2]-crop[0],h=crop[3]-crop[1];
    const ids=[base,...group.filter(o=>o!==base)].map(o=>o.outer!.id),normalized=normalizeProximityWinding({...part,proximityGroups:[ids]},layering);
    const compound=drawingPaints(normalized,layering).find(p=>p.compound);
    if(!compound){rejected++;continue;}
    const before=await backend.renderToPixels(svg(ordered.map(o=>o.paint),crop),w,h),after=await backend.renderToPixels(svg([compound],crop),w,h);
    let bad=before.rgba.length!==w*h*4||after.rgba.length!==w*h*4,ink=0,kept=0;
    const boundary=nearBoundaries(group.flatMap(o=>o.polygons),1+tolerance);
    for(let i=0;i<before.rgba.length&&!bad;i+=4){
      const a=before.rgba,b=after.rgba,aa=a[i+3],ba=b[i+3],aRgb=[a[i]*aa/255+255-aa,a[i+1]*aa/255+255-aa,a[i+2]*aa/255+255-aa],bRgb=[b[i]*ba/255+255-ba,b[i+1]*ba/255+255-ba,b[i+2]*ba/255+255-ba];
      if(Math.max(...aRgb)<STRUCTURE_OPTIMIZE_LIMITS.darkChannelMax){ink++;if(Math.max(...bRgb)<STRUCTURE_OPTIMIZE_LIMITS.darkChannelMax)kept++;}
      if(a[i]===b[i]&&a[i+1]===b[i+1]&&a[i+2]===b[i+2]&&a[i+3]===b[i+3])continue;
      if(boundary([(i/4)%w+crop[0]+.5,Math.floor(i/4/w)+crop[1]+.5]))continue;
      if(a[i+3]>=STRUCTURE_OPTIMIZE_LIMITS.alphaVisibleMin&&b[i+3]<STRUCTURE_OPTIMIZE_LIMITS.alphaVisibleMin||delta(aRgb,bRgb)>STRUCTURE_OPTIMIZE_LIMITS.objectColorDeltaE){bad=true;break;}
    }
    if(bad||ink&&kept/ink<STRUCTURE_OPTIMIZE_LIMITS.localInkRetention){rejected++;continue;}
    accepted.push(ids);
    merged.push([...new Set(group.flatMap(o=>(o.paint.d.match(/M[^M]*/g)??[]).map(d=>ringSources.get(ringKey(o.paint.role,o.paint.fill,o.paint.gradient,d))!.path.id)))]);
  }
  return {part:accepted.length?normalizeProximityWinding({...part,proximityGroups:accepted},layering):part,merged,rejected};
}
function metric(result:StructuredRedrawResult){return {objects:svgStructure(result.svg).paths,anchors:svgStructure(result.svg).anchors,mae:result.metrics.color.maeRGB};}
function resultParts(parts:DrawingPart[]):StructuredRedrawResult['parts'] {return parts.map(p=>({id:p.id,name:p.sourcePartId?p.label:p.part,z:p.z!,parentId:p.parentShoe??p.parentId??null,semantic:p.semantic??false,anchors:p.paths.reduce((n,p)=>n+p.anchors.length,0),paths:p.paths.map(path=>({id:path.id,d:drawingPathD(path),role:path.role==='lace'?'鞋带':path.role==='face'||path.role.endsWith('-face')?'面':path.role==='detail'||path.role==='shoelace'?'笔触':'剪影',sourceRole:path.role,color:path.color,anchors:path.anchors.length}))}));}
/** 几何部件的近邻对象进入原部件合同；每组独立 ID/位移，保留源部件供局部再拟合回放。 */
export function exposeNearbyParts(parts:DrawingPart[],layering:'cutout'|'stacked'='stacked'):DrawingPart[] {
  const result:DrawingPart[]=[];
  for(const part of parts){
    // 挖空环归属在原部件内解释；不拆成重新推断孔洞/层序的新部件。
    if(layering==='cutout'||!part.proximityGroups?.length||part.semantic||part.paths.some(p=>['lace','shoelace','detail','occlusion-face','joint-face'].includes(p.role))){result.push(part);continue;}
    const paints=drawingPaints(part,'stacked'),rings=new Map(part.paths.map(p=>[drawingPathD(p).trim(),p]));
    const expanded=paints.map((paint,i)=>{
      const paths=(paint.d.match(/M[^M]*/g)??[]).map(d=>rings.get(d.trim()));if(paths.some(p=>!p))return null;
      const selected=paths as DrawingPath[],ids=new Set(selected.map(p=>p.id)),box=bounds(selected.flatMap(pointsOf));
      // 原像素归属仍使用源 index；源 ID 只记一次统计，其他绘制对象引用 sourcePartId。
      return {...part,id:i?`${part.id}-object-${i+1}`:part.id,sourcePartId:part.id,pixels:i?0:part.pixels,label:`${part.part} · ${paint.compound?'近邻组':'对象'} ${i+1}`,paths:selected,bbox:box,...(part.detection?{detection:{...part.detection,box}}:{}),proximityGroups:part.proximityGroups!.filter(g=>g.some(id=>ids.has(id)))};
    });
    const signature=(list:DrawingPart[])=>JSON.stringify(list.flatMap(p=>drawingPaints(p,'stacked')).map(({d,fill,stroke,width,gradient,compound,fillRule})=>({d,fill,stroke,width,gradient,compound,fillRule})));
    // 展示拆分只接受完全相同的绘制指令与顺序，不能重新推断叠放而改变渲染。
    if(expanded.some(p=>!p)||signature(expanded as DrawingPart[])!==signature([part]))result.push(part);else result.push(...expanded as DrawingPart[]);
  }
  return result.map((p,i)=>({...p,z:i+1}));
}
/** 单一连续场没有白色材料；旧贴纸承托误用了渐变均值，不能盖住真实渐变。 */
function continuousMeanUnderlay(path:DrawingPath,palette:PaletteColor[]):boolean {
 const field=palette[0]?.continuousField;
 return !!field&&palette.every(c=>c.gradient&&c.continuousField===field)&&path.role==='base-face'&&path.description==='透明内区底色承托'&&!path.gradient&&palette.some(c=>c.hex===path.color);
}
/** 同一软边场的断开抗锯齿轮廓共用填色对象；不补桥、不重拟合、不跨场吞并实体。 */
function groupContinuousFields(part:DrawingPart,palette:PaletteColor[],input:StructuredRedrawInput,labels?:Int16Array):{part:DrawingPart;merged:string[][];paints:Map<string,Pick<DrawingGeometry,'color'|'gradient'>>} {
 const paints=new Map<string,Pick<DrawingGeometry,'color'|'gradient'>>();
 const fields=new Map(palette.filter(c=>c.continuousField&&c.gradient).map(c=>[JSON.stringify(c.gradient),c.continuousField!]));
 if(!fields.size)return {part,merged:[],paints};
 const count=new Map<string,number>();for(const path of part.paths)if(path.gradient&&path.description!=='透明内区底色承托'){const field=fields.get(JSON.stringify(path.gradient));if(field)count.set(field,(count.get(field)??0)+1);}
 // 承托只服务抗锯齿；三个相接段已有真实填色与重叠覆盖，不能再成为第四个全幅渐变对象。
 const {width:w,height:h,rgba}=input,T=STRUCTURE_OPTIMIZE_LIMITS;
 const paths=part.paths.filter(p=>!continuousMeanUnderlay(p,palette)&&!(p.role==='base-face'&&p.description==='透明内区底色承托'&&p.gradient&&count.has(fields.get(JSON.stringify(p.gradient))??''))).flatMap<DrawingPath>(path=>{
  if(!labels||path.gradient||!path.closed||path.subpaths||!['face','silhouette'].includes(path.role))return path;
  const polygon=pointsOf(path),area=Math.abs(signedArea(polygon)),perimeter=polygon.reduce((n,p,i)=>n+dist(p,polygon[(i+1)%polygon.length]),0);
  if(area>w*h*T.fragmentAreaRatio||2*area/(perimeter||1)>T.continuousFragmentThickness)return path;
  const candidates=new Map<number,{votes:number;before:number;after:number}>(),feather=new Map<number,number>(),seen=new Set<number>(),step=Math.max(1,Math.floor(polygon.length/32)),r=T.continuousFragmentRadius;let maxAlpha=0;
  for(const [j,point] of polygon.entries())if(j%step===0){const x=Math.floor(point[0]),y=Math.floor(point[1]);
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
    const px=x+dx,py=y+dy,q=py*w+px;if(px<0||py<0||px>=w||py>=h||seen.has(q)||rgba[q*4+3]<128||labels[q]<0||palette[labels[q]].continuousField||palette[labels[q]].hex!==path.color)continue;seen.add(q);maxAlpha=Math.max(maxAlpha,rgba[q*4+3]);
    const source=[rgba[q*4],rgba[q*4+1],rgba[q*4+2]],lab=rgbToLab(source),near=new Set<number>();let target=-1,distance=Infinity;
    for(let yy=Math.max(0,py-r);yy<=Math.min(h-1,py+r);yy++)for(let xx=Math.max(0,px-r);xx<=Math.min(w-1,px+r);xx++){
     const n=yy*w+xx,color=labels[n];if(color<0||!palette[color].continuousField||!palette[color].gradient||!count.has(palette[color].continuousField!))continue;
     if(area<=T.continuousFeatherArea&&!near.has(color)&&delta(paintRgb(path,px+.5,py+.5),gradientRgb(palette[color].gradient!,px+.5,py+.5))<=T.objectColorDeltaE){near.add(color);feather.set(color,(feather.get(color)??0)+1);}
     const d=rgbToLab([rgba[n*4],rgba[n*4+1],rgba[n*4+2]]).reduce((n,v,c)=>n+(v-lab[c])**2,0);if(d<distance&&d<=T.continuousSourceDelta**2){target=color;distance=d;}
    }
    if(target<0)continue;const entry=palette[target],prediction=gradientRgb(entry.gradient!,px+.5,py+.5),current=paintRgb(path,px+.5,py+.5),c=candidates.get(target)??{votes:0,before:0,after:0};
    c.votes++;c.before+=source.reduce((n,v,k)=>n+Math.abs(v-current[k]),0)/3;c.after+=source.reduce((n,v,k)=>n+Math.abs(v-prediction[k]),0)/3;candidates.set(target,c);
   }
  }
  const best=[...candidates].sort((a,b)=>b[1].votes-a[1].votes)[0];
  if(!best||best[1].votes<seen.size*.8){
   // 极小半透明羽化片只按既有6ΔE并色预算归场，几何完全保留；不触碰不透明文字或实体。
   const edge=[...feather].sort((a,b)=>b[1]-a[1])[0];if(!edge||!seen.size||edge[1]<seen.size*.8||maxAlpha>=T.continuousFeatherAlpha)return path;
   const entry=palette[edge[0]],paint={color:entry.hex,gradient:entry.gradient};paints.set(path.id,paint);return {...path,...paint};
  }
  // 小于半个像素、源色又与相邻场连续的外沿突刺不作为实体对象；文字硬边没有该证据。
  if(area<T.continuousSubpixelArea)return [];
  if((best[1].before-best[1].after)/best[1].votes<T.continuousMinGain)return path;
  const entry=palette[best[0]],paint={color:entry.hex,gradient:entry.gradient};paints.set(path.id,paint);return {...path,...paint};
 }),groups=new Map<string,DrawingPath[]>();
 for(const path of paths)if(path.closed&&!path.subpaths&&!['lace','detail','shoelace'].includes(path.role)){
  let key=path.gradient&&fields.has(JSON.stringify(path.gradient))?JSON.stringify(path.gradient):undefined;
  // 同色外沿碎片只组合原轮廓，颜色与像素都保留；避免每一个抗锯齿断点各占一个对象。
  if(!path.gradient){const polygon=pointsOf(path),area=Math.abs(signedArea(polygon)),perimeter=polygon.reduce((n,p,i)=>n+dist(p,polygon[(i+1)%polygon.length]),0);if(area<=w*h*T.fragmentAreaRatio&&2*area/(perimeter||1)<=T.continuousFragmentThickness)key='纯色:'+path.color+':'+path.role;}
  if(!key)continue;const members=groups.get(key)??[];members.push(path);groups.set(key,members);
 }
 const merged=[...groups.values()].filter(ps=>ps.length>1).map(ps=>ps.sort((a,b)=>Math.abs(signedArea(pointsOf(b)))-Math.abs(signedArea(pointsOf(a)))).map(p=>p.id));
 const proximity=(part.proximityGroups??[]).filter(g=>!g.some(id=>merged.some(m=>m.includes(id))));
 return {part:normalizeProximityWinding({...part,paths,proximityGroups:[...proximity,...merged]},input.options?.layering??'cutout'),merged,paints};
}
/** 每个原对象的轮廓回评；只接受更少的锚点，失败仅退回这个对象。 */
export function guardPath(before:DrawingPath,after:DrawingPath,tolerance:number):boolean {
  if(after.anchors.length>before.anchors.length||after.closed!==before.closed||!!after.subpaths!==!!before.subpaths)return false;
  if(before.subpaths){
    if(before.subpaths.length!==after.subpaths!.length)return false;
    if(before.subpaths.some((p,i)=>!guardPath({...before,...p,subpaths:undefined},{...after,...after.subpaths![i],subpaths:undefined},tolerance)))return false;
  }
  const original=pointsOf(before),next=pointsOf(after);
  if(before.closed&&Math.sign(signedArea(original))!==Math.sign(signedArea(next)))return false;
  const a=segmentIndex(original,before.closed),b=segmentIndex(next,after.closed),limit=Math.max(tolerance,.05);
  return next.every(p=>a(p)<=limit)&&original.every(p=>b(p)<=limit)&&original.filter((_,i)=>i%Math.max(1,Math.floor(original.length/64))===0).every(([x,y])=>delta(paintRgb(before,x,y),paintRgb(after,x,y))<=STRUCTURE_OPTIMIZE_LIMITS.objectColorDeltaE);
}
/** 复用原拟合器释放旧 Alpha 轮廓的保守预算；仍以原路径双向守门。 */
export function refitOptimizedPath(path:DrawingPath,tolerance:number):DrawingPath {
  if(!path.closed||path.subpaths||['lace','detail','shoelace'].includes(path.role))return path;
  const points=pointsOf(path);if(points.length<4)return path;
  const fitted=fitPath(points,true,{tolerance,strategy:'adaptive',smoothing:50,symmetricLimit:tolerance});
  const candidate={...path,...fitted,sidedDeviation:fitted.sidedDeviation};return guardPath(path,candidate,tolerance)?candidate:path;
}
/** 全尺寸 RGBA 差异做方形腐蚀；两遍滑动窗口为 O(像素数)，不再调用渲染器。 */
export function visibleBlockDifference(before:Uint8ClampedArray,after:Uint8ClampedArray,w:number,h:number,tolerance:number){
  const T=STRUCTURE_OPTIMIZE_LIMITS,radius=Math.max(T.visibleBlockMinRadius,Math.ceil(tolerance)+1),limit=Math.max(T.visibleBlockMinPixels,w*h*T.visibleBlockAreaRatio),size=w*h;
  if(before.length!==size*4||after.length!==size*4)throw Error('可见块守门栅格尺寸不一致');
  const core=new Uint8Array(size),horizontal=new Uint8Array(size),span=radius*2+1;let different=0,corePixels=0;
  for(let p=0;p<size;p++){const i=p*4;if(Math.abs(before[i]-after[i])>T.visibleBlockChannelDelta||Math.abs(before[i+1]-after[i+1])>T.visibleBlockChannelDelta||Math.abs(before[i+2]-after[i+2])>T.visibleBlockChannelDelta||Math.abs(before[i+3]-after[i+3])>T.visibleBlockChannelDelta){core[p]=1;different++;}}
  if(!different||w<span||h<span)return {core:core.fill(0),corePixels,limit,radius};
  for(let y=0;y<h;y++){const row=y*w;let count=0;for(let x=0;x<w;x++){count+=core[row+x];if(x>=span)count-=core[row+x-span];if(x>=span-1&&count===span)horizontal[row+x-radius]=1;}}
  core.fill(0);
  for(let x=radius;x<w-radius;x++){let count=0;for(let y=0;y<h;y++){count+=horizontal[y*w+x];if(y>=span)count-=horizontal[(y-span)*w+x];if(y>=span-1&&count===span){core[(y-radius)*w+x]=1;corePixels++;}}}
  return {core,corePixels,limit,radius};
}
/** 只在原填色的可见内部取样；邻物遮挡与容差带不冒充本对象色差。 */
export function guardRenderedObjects(parts:DrawingPart[],before:Uint8ClampedArray,after:Uint8ClampedArray,w:number,h:number,tolerance:number,opaque=false,candidates?:DrawingPart[]):Set<string> {
  const rejected=new Set<string>(),rgb=(pixels:Uint8ClampedArray,i:number)=>{const a=pixels[i+3]/255;return [0,1,2].map(c=>pixels[i+c]*a+255*(1-a));};
  const blocks=visibleBlockDifference(before,after,w,h,tolerance);
  const boundary=nearBoundaries(parts.flatMap(p=>p.paths.flatMap(path=>(path.subpaths??[path]).map(p=>p.segments.flatMap(s=>flattenSegment(s,1).slice(0,-1))))),tolerance+1);
  // 复合排序可让另一组越层；受害对象恢复后仍会失败，须按坏像素追溯实际覆盖者。
  let covers:{path:DrawingPath;rings:Point[][];box:number[]}[]|undefined;
  const rejectCovering=(q:Point,color:number[])=>{if(!candidates)return;
    covers??=candidates.flatMap(part=>part.paths.filter(path=>path.closed).map(path=>{const rings=(path.subpaths??[path]).map(p=>p.segments.flatMap(s=>flattenSegment(s,1).slice(0,-1)));return {path,rings,box:bounds(rings.flat())};}));
    for(const {path,rings,box} of covers)if(q[0]>=box[0]&&q[0]<=box[2]&&q[1]>=box[1]&&q[1]<=box[3]&&rings.reduce((n,p)=>n+Number(inside(q,p)),0)%2===1&&delta(paintRgb(path,q[0],q[1]),color)<=STRUCTURE_OPTIMIZE_LIMITS.objectColorDeltaE)rejected.add(path.id);
  };
  const lost:Point[]=[];
  if(opaque)for(let i=0;i<w*h;i++)if(after[i*4+3]<STRUCTURE_OPTIMIZE_LIMITS.alphaVisibleMin&&before[i*4+3]>=STRUCTURE_OPTIMIZE_LIMITS.alphaVisibleMin)lost.push([i%w+.5,Math.floor(i/w)+.5]);
  for(const part of parts)for(const path of part.paths){
    if(!path.closed)continue;
    const rings=(path.subpaths??[path]).map(p=>p.segments.flatMap(s=>flattenSegment(s,1).slice(0,-1))),box=bounds(rings.flat()),margin=tolerance+1;
    const contains=(q:Point)=>rings.reduce((n,p)=>n+(inside(q,p)?1:0),0)%2===1;
    if(lost.some(([x,y])=>x>=box[0]-margin&&x<=box[2]+margin&&y>=box[1]-margin&&y<=box[3]+margin&&delta(rgb(before,(Math.floor(y)*w+Math.floor(x))*4),paintRgb(path,x,y))<=STRUCTURE_OPTIMIZE_LIMITS.objectColorDeltaE)){rejected.add(path.id);continue;}
    let ink=0,kept=0,bad=false;
    for(let y=0;y<STRUCTURE_OPTIMIZE_LIMITS.objectSamples&&!bad;y++)for(let x=0;x<STRUCTURE_OPTIMIZE_LIMITS.objectSamples;x++){
      const px=Math.floor(box[0]+(x+.5)/STRUCTURE_OPTIMIZE_LIMITS.objectSamples*(box[2]-box[0]))+.5,py=Math.floor(box[1]+(y+.5)/STRUCTURE_OPTIMIZE_LIMITS.objectSamples*(box[3]-box[1]))+.5,d=margin/Math.SQRT2;
      if(px<0||py<0||px>=w||py>=h||boundary([px,py])||![[0,0],[margin,0],[-margin,0],[0,margin],[0,-margin],[d,d],[-d,d],[d,-d],[-d,-d]].every(([dx,dy])=>contains([px+dx,py+dy])))continue;
      const i=(Math.floor(py)*w+Math.floor(px))*4,a=rgb(before,i),b=rgb(after,i);
      if(delta(a,paintRgb(path,px,py))>STRUCTURE_OPTIMIZE_LIMITS.objectColorDeltaE)continue;
      if(delta(a,b)>STRUCTURE_OPTIMIZE_LIMITS.objectColorDeltaE){rejectCovering([px,py],b);bad=true;break;}
      if(Math.max(...a)<STRUCTURE_OPTIMIZE_LIMITS.darkChannelMax){ink++;if(Math.max(...b)<STRUCTURE_OPTIMIZE_LIMITS.darkChannelMax)kept++;}
    }
    if(bad||ink&&kept/ink<STRUCTURE_OPTIMIZE_LIMITS.localInkRetention)rejected.add(path.id);
  }
  // 先修复逐对象已定位的失败，再检查复渲染后的核心；避免临时覆盖连带退回原本安全的曲线。
  if(!rejected.size&&blocks.corePixels>blocks.limit){
    // 每个核心网格取一个真实坏像素，定位受害对象和当前覆盖者；重渲染后仍超限会继续退回，最终退整稿。
    const cell=STRUCTURE_OPTIMIZE_LIMITS.visibleBlockSampleCell,cols=Math.ceil(w/cell),seen=new Uint8Array(cols*Math.ceil(h/cell)),points:Point[]=[];
    for(let i=0;i<blocks.core.length;i++)if(blocks.core[i]){const x=i%w,y=Math.floor(i/w),key=Math.floor(y/cell)*cols+Math.floor(x/cell);if(!seen[key]){seen[key]=1;points.push([x+.5,y+.5]);}}
    for(const [list,pixels] of [[parts,before],[candidates??[],after]] as const)for(const part of list)for(const path of part.paths){
      const rings=(path.subpaths??[path]).map(p=>p.segments.flatMap(s=>flattenSegment(s,1).slice(0,-1))),box=bounds(rings.flat());
      if(points.some(q=>q[0]>=box[0]&&q[0]<=box[2]&&q[1]>=box[1]&&q[1]<=box[3]&&(!path.closed||rings.reduce((n,p)=>n+Number(inside(q,p)),0)%2===1)&&delta(rgb(pixels,(Math.floor(q[1])*w+Math.floor(q[0]))*4),paintRgb(path,q[0],q[1]))<=STRUCTURE_OPTIMIZE_LIMITS.objectColorDeltaE))rejected.add(path.id);
    }
    // Alpha/混色可能无纯色归属；守门失败绝不能因定位不到对象而放行。
    if(!rejected.size)for(const part of parts)for(const path of part.paths)rejected.add(path.id);
  }
  return rejected;
}
/** 快照遵守原5MB和单文字200万字符限制；只量化已按4位小数绘制的锚点元数据。 */
export async function buildOptimizationSnapshot(before:StructuredRedrawResult,masks:StructuredRedrawInput['masks'],baseTolerance:number){
 const rounded=()=>{const round=(p:FitPath):FitPath=>({...p,anchors:p.anchors.map(a=>({...a,position:a.position.map(v=>Number(v.toFixed(4))),angle:a.angle===null?null:Number(a.angle.toFixed(4)),handleIn:a.handleIn?.map(v=>Number(v.toFixed(4)))??null,handleOut:a.handleOut?.map(v=>Number(v.toFixed(4)))??null}))});
  return {...before,plan:{...before.plan,parts:before.plan.parts.map(p=>({...p,paths:p.paths.map(path=>({...path,...round(path),...(path.subpaths?{subpaths:path.subpaths.map(round)}:{})}))}))}};
 };
 let source=before,snapshot:ReturnType<typeof compactStructuredResult>;
 try{snapshot=compactStructuredResult(source,baseTolerance);}catch(error){if(!(error instanceof Error)||!error.message.includes('单候选超过5MB'))throw error;source=rounded();snapshot=compactStructuredResult(source,baseTolerance);}
 const pack=async()=>{snapshot.options={...snapshot.options,structureOptimize:'off'};snapshot.replay=await createReplay(source,masks);return packStructureSnapshot(snapshot);};
 let alternate=await pack();
 // 原始JSON合格仍可能在压缩后超过单文字上限；沿用同一绘制精度压元数据，不提高任何门槛。
 if(alternate.data.length>=2_000_000&&source===before){source=rounded();snapshot=compactStructuredResult(source,baseTolerance);alternate=await pack();}
 if(alternate.data.length>=2_000_000)throw Error('结构优化快照超过候选文字限制，请减少细节');return alternate;
}
/** 与旧 map 中的执行顺序一致；Worker 与串行回退共用此函数。 */
export function optimizePathCandidate(path:DrawingPath,budget:number,times:PathOptimizationTimes):DrawingPath {
  let started=performance.now();const refitted=refitOptimizedPath(path,budget);times.refit+=performance.now()-started;
  started=performance.now();const simplified=simplifyAnchors(refitted,budget*.5);times.simplify+=performance.now()-started;
  if(simplified===refitted)return refitted;
  const candidate={...refitted,...simplified};started=performance.now();
  try{return guardPath(path,candidate,budget)?candidate:refitted;}finally{times.pathGuard+=performance.now()-started;}
}
export async function optimizeStructure(before:StructuredRedrawResult,sources:DrawingSource[],input:StructuredRedrawInput,backend:RasterBackend,sourceLabels?:Int16Array,runtime:OptimizationRuntime={}):Promise<StructuredRedrawResult> {
  const started=performance.now(),w=input.width,h=input.height,layering=before.plan.options?.layering??'cutout',baseTolerance=input.options?.tolerance??1,tolerance=structureTolerance(baseTolerance,w,h);
  const profile=optimizationTiming(),optimizer:PathOptimizer=runtime.createPathOptimizer?.()??{
    fit:async(paths,tolerance)=>optimizePathBatch(paths,tolerance),dispose(){},diagnostics:{mode:'serial',threads:1},
  };
  const measure=<T>(key:OptimizationPhase,fn:()=>T):T=>{const start=performance.now();try{return fn();}finally{profile[key]+=performance.now()-start;}};
  const measureAsync=async<T>(key:OptimizationPhase,fn:()=>Promise<T>):Promise<T>=>{const start=performance.now();try{return await fn();}finally{profile[key]+=performance.now()-start;}};
  runtime.onProgress?.({stage:'输出',completed:7,total:8,detail:'结构优化：生成独立路径候选'});
  // 只剔除已证明不存在实体材料的均值承托；真实填色、文字和所有轮廓继续受原护栏约束。
  const guardedParts=before.plan.parts.map(p=>({...p,paths:p.paths.filter(path=>!continuousMeanUnderlay(path,before.plan.palette))}));
  const alternate=await measureAsync('snapshot',()=>buildOptimizationSnapshot(before,input.masks,baseTolerance)),original=runtime.rendered?.svg===before.svg?runtime.rendered.pixels:await measureAsync('renderOriginal',()=>backend.renderToPixels(before.svg,w,h));let accepted=before,revertedObjects=0,attempts=0;
  runtime.onRendered?.(before.svg,original);
  try{
  for(let attempt=0;attempt<STRUCTURE_OPTIMIZE_LIMITS.maxAttempts;attempt++){
    attempts++;const strength=2**-attempt,budget=tolerance*strength;
    const rejected=new Set<string>(),groups:string[][]=[];
    const updates=new Map<string,DrawingGeometry>(),paintUpdates=new Map<string,Pick<DrawingGeometry,'color'|'gradient'>>(),parts:DrawingPart[]=[];
    const candidates=await measureAsync('candidatePaths',()=>optimizer.fit(before.plan.parts.flatMap(part=>part.paths),budget));
    profile.parallel=optimizer.diagnostics;for(const key of ['refit','simplify','pathGuard'] as const)profile[key]+=candidates.times[key];
    runtime.onProgress?.({stage:'输出',completed:7,total:8,detail:`结构优化：路径候选（${profile.parallel.mode==='parallel'?'并行 ×'+profile.parallel.threads:'串行'}${profile.parallel.reason?'，回退：'+profile.parallel.reason:''}）；逐对象回评`});
    let offset=0;
    for(const part of before.plan.parts){
      const optimized={...part,paths:candidates.paths.slice(offset,offset+part.paths.length)};offset+=part.paths.length;
      const absorbed=measure('absorb',()=>absorbFragments(optimized,w,h,strength,layering));
      const merged=await measureAsync('adjacent',()=>mergeAdjacentObjects(absorbed.part,w,h,backend,budget,strength,layering)),nearby=await measureAsync('nearby',()=>mergeNearbyObjects(merged.part,w,h,backend,strength,budget,layering));
      const continuous=measure('continuous',()=>groupContinuousFields(nearby.part,before.plan.palette,input,sourceLabels));
      for(const [id,paint] of continuous.paints)paintUpdates.set(id,paint);
      for(const [id,geometry] of merged.updates)updates.set(id,geometry);groups.push(...merged.merged,...nearby.merged,...continuous.merged);parts.push(continuous.part);
    }
    // Worker 没有 DOMParser；宿主 runner 在写入候选前仍必须执行完整 auditSvg。
    const plan={...before.plan,parts:exposeNearbyParts(parts,layering)};let svg=layeredSvg(plan),pixels=await measureAsync('renderCandidate',()=>backend.renderToPixels(svg,w,h));
    if(pixels.width!==w||pixels.height!==h||pixels.rgba.length!==w*h*4)throw Error('优化栅格尺寸不一致');
    let failures=measure('guard',()=>guardRenderedObjects(guardedParts,original.rgba,pixels.rgba,w,h,budget,!before.plan.transparent,parts));
    const restored=new Set<string>();
    // 退回会重新暴露被遮挡的对象；同轮最多修复六批，再逐对象复查，不因第二批失败废弃安全简化。
    for(let pass=0;failures.size&&pass<6;pass++){
      // 邻接并集的代表路径还可能参加距离分组；按所有分组的传递闭包整组退回。
      let expanded=true;while(expanded){expanded=false;for(const group of groups)if(group.some(id=>failures.has(id)))for(const id of group)if(!failures.has(id)){failures.add(id);expanded=true;}}
      if([...failures].every(id=>restored.has(id)))break;
      for(const id of failures)restored.add(id);
      before.plan.parts.forEach((part,i)=>{const current=new Map(parts[i].paths.map(p=>[p.id,p]));parts[i]={...parts[i],proximityGroups:parts[i].proximityGroups?.filter(g=>!g.some(id=>restored.has(id))),paths:part.paths.flatMap(p=>restored.has(p.id)?[p]:current.has(p.id)?[current.get(p.id)!]:[])};});
      for(const id of restored){rejected.add(id);updates.delete(id);paintUpdates.delete(id);}
      plan.parts=exposeNearbyParts(parts,layering);svg=layeredSvg(plan);pixels=await measureAsync('renderCandidate',()=>backend.renderToPixels(svg,w,h));
      failures=measure('guard',()=>guardRenderedObjects(guardedParts,original.rgba,pixels.rgba,w,h,budget,!before.plan.transparent,parts));
    }
    if(failures.size){revertedObjects=svgStructure(before.svg).paths;continue;}
    // 边界半透明像素可能不匹配任何纯色对象；全图另守不透明稿的透明针孔。
    if(!before.plan.transparent&&pixels.rgba.some((alpha,i)=>i%4===3&&alpha===0&&original.rgba[i]>0)){revertedObjects=svgStructure(before.svg).paths;continue;}
    const audit=typeof DOMParser==='undefined'?{ok:true}:auditSvg(svg);if(!audit.ok){revertedObjects=svgStructure(before.svg).paths;continue;}
    const white=(rgba:Uint8ClampedArray)=>{const p=rgba.slice();for(let i=0;i<p.length;i+=4){const a=p[i+3]/255;for(let c=0;c<3;c++)p[i+c]=Math.round(p[i+c]*a+255*(1-a));p[i+3]=255;}return p;};
    const measured=measure('metrics',()=>pixelMetrics(runtime.reference?.pixels??white(input.rgba),white(pixels.rgba),w,h,runtime.reference));
    if(measured.color.maeRGB>before.metrics.color.maeRGB+STRUCTURE_OPTIMIZE_LIMITS.maeIncrease){revertedObjects=svgStructure(before.svg).paths;continue;}
    const anchors=svgStructure(svg).anchors;
    accepted={...before,svg,plan,parts:resultParts(parts),metrics:{...before.metrics,...measured,anchors:{...before.metrics.anchors,total:anchors,byPart:parts.map(p=>({id:p.id,part:p.part,z:p.z!,anchors:p.paths.reduce((n,p)=>n+p.anchors.length,0),silhouetteAnchors:p.paths.filter(p=>p.role==='silhouette').reduce((n,p)=>n+p.anchors.length,0)}))}}};
    if(sourceLabels){const checked=await measureAsync('core',()=>checkCore(sourceLabels,pixels.rgba,plan.palette,plan.black,w,h,input.options?.computeDevice));accepted.metrics.core=checked.metrics;accepted.timings.compute=checked.report;}
    // 缓存只更新已采用的并集轮廓，局部再拟合仍能使用同一源几何，不重新量化主色。
    for(const source of sources)source.geometries=source.geometries.map((g,i)=>{const id=`${source.id}-${g.role}-${i+1}`,next=updates.get(id)??g,paint=paintUpdates.get(id);return paint?{...next,...paint}:next;});
    const exposed=plan.parts;
    accepted.plan={...accepted.plan,parts:exposed};accepted.svg=layeredSvg(accepted.plan);accepted.parts=resultParts(exposed);
    accepted.metrics.anchors.byPart=exposed.map(p=>({id:p.id,part:p.part,z:p.z!,anchors:p.paths.reduce((n,p)=>n+p.anchors.length,0),silhouetteAnchors:p.paths.filter(p=>p.role==='silhouette').reduce((n,p)=>n+p.anchors.length,0)}));
    runtime.onRendered?.(accepted.svg,pixels);revertedObjects=rejected.size;break;
  }
  }finally{optimizer.dispose();}
  const elapsedMs=performance.now()-started;profile.total=elapsedMs;
  runtime.onProgress?.({stage:'输出',completed:7,total:8,detail:`结构优化 ${(elapsedMs/1000).toFixed(2)} 秒（${profile.parallel.mode==='parallel'?'并行 ×'+profile.parallel.threads:'串行'}${profile.parallel.reason?'，回退：'+profile.parallel.reason:''}）`,optimization:profile});
  return {...accepted,optimization:{before:metric(before),after:metric(accepted),revertedObjects,elapsedMs,tolerance,attempts,active:'after',alternate}};
}
