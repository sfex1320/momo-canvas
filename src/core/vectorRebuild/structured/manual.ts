/** 直接选择的纯几何操作。控制点均为源像素绝对坐标；复合路径只编辑指定子轮廓。 */
import type { CompactAnchor, CompactPath, CompactPart, StructuredCandidate } from '../structuredCandidate';
import { pathD } from './baseGeometry';
import type { Point, Segment } from './types';
export type AnchorGeometry = Pick<CompactPath,'closed'|'anchors'|'segments'>;
export type ManualGeometry = AnchorGeometry & {subpaths:AnchorGeometry[]};
const clone=<T,>(v:T):T=>structuredClone(v);
const mix=(a:Point,b:Point,t:number):Point=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
const pos=(a:CompactAnchor):Point=>[a[0],a[1]];
const handle=(a:CompactAnchor,k:3|5):Point=>a[k]===null?pos(a):[a[k]!,a[k+1]!];
export const manualGeometry=(p:CompactPath):ManualGeometry=>clone({closed:p.closed,anchors:p.anchors,segments:p.segments,subpaths:p.subpaths});
export const contours=(g:ManualGeometry):AnchorGeometry[]=>g.subpaths.length?g.subpaths:[g];
export function editSubpath(g:ManualGeometry,index:number,edit:(p:AnchorGeometry)=>AnchorGeometry):ManualGeometry {
  const next=clone(g);if(next.subpaths.length){next.subpaths[index]=edit(next.subpaths[index]);Object.assign(next,next.subpaths[0]);}else Object.assign(next,edit(next));return next;
}
export function geometrySegment(g:AnchorGeometry,i:number):Segment {
  const a=g.anchors[i],b=g.anchors[(i+1)%g.anchors.length];
  return {type:g.segments[i],p0:pos(a),p1:pos(b),c1:handle(a,5),c2:handle(b,3)};
}
export function geometryAt(g:AnchorGeometry,i:number,t:number):Point {
  const s=geometrySegment(g,i);if(s.type==='line')return mix(s.p0,s.p1,t);
  const a=mix(s.p0,s.c1!,t),b=mix(s.c1!,s.c2!,t),c=mix(s.c2!,s.p1,t);return mix(mix(a,b,t),mix(b,c,t),t);
}
export function compactGeometryD(g:AnchorGeometry):string {
  return pathD({closed:g.closed,anchors:g.anchors.map(a=>({position:pos(a),type:a[2]===null?'smooth':'corner',angle:a[2],handleIn:a[3]===null?null:handle(a,3),handleOut:a[5]===null?null:handle(a,5)})),segments:g.segments.map((_,i)=>geometrySegment(g,i))});
}
export const manualPathD=(g:ManualGeometry)=>contours(g).map(compactGeometryD).join(' ');
/** 手工控制点不再量化到原拟合的4位小数，避免加点导出时引入新的形状误差。 */
export function preciseManualPathD(g:ManualGeometry):string {
  return contours(g).map(g=>`M${g.anchors[0][0]},${g.anchors[0][1]}`+g.segments.map((_,i)=>{const s=geometrySegment(g,i);return s.type==='line'?`L${s.p1.join(',')}`:`C${s.c1!.join(',')} ${s.c2!.join(',')} ${s.p1.join(',')}`;}).join('')+(g.closed?'Z':'')).join(' ');
}
/** 首次加点以实际已绘制的4位小数曲线为基底；后续手工路径保留全部精度。 */
export function paintedManualGeometry(s:StructuredCandidate,path:CompactPath):ManualGeometry {
  const g=manualGeometry(path);if(s.manualEdits?.[path.id])return g;
  const round=(g:AnchorGeometry)=>{for(const a of g.anchors)for(const i of [0,1,3,4,5,6])if(a[i]!==null)a[i]=Number(a[i]!.toFixed(4));};
  round(g);g.subpaths.forEach(round);return g;
}
function angles(g:AnchorGeometry):AnchorGeometry {
  const orientation=Math.sign(g.anchors.reduce((sum,a,i)=>{const b=g.anchors[(i+1)%g.anchors.length];return sum+a[0]*b[1]-a[1]*b[0];},0))||1;
  for(let i=0;i<g.anchors.length;i++){
    const a=g.anchors[i];if(a[2]===null)continue;
    if(!g.closed&&(i===0||i===g.anchors.length-1)){a[2]=0;continue;}
    const prev=g.anchors[(i-1+g.anchors.length)%g.anchors.length],next=g.anchors[(i+1)%g.anchors.length];
    const incoming=handle(a,3),outgoing=handle(a,5),u=incoming[0]===a[0]&&incoming[1]===a[1]?pos(prev):incoming,v=outgoing[0]===a[0]&&outgoing[1]===a[1]?pos(next):outgoing;
    const ix=a[0]-u[0],iy=a[1]-u[1],ox=v[0]-a[0],oy=v[1]-a[1];
    a[2]=180-Math.atan2(ix*oy-iy*ox,ix*ox+iy*oy)*orientation*180/Math.PI;
  }return g;
}
export function constrainDelta(d:Point,shift:boolean):Point {
  if(!shift)return d;const angle=Math.round(Math.atan2(d[1],d[0])/(Math.PI/4))*Math.PI/4,c=Math.cos(angle),s=Math.sin(angle),n=d[0]*c+d[1]*s;return [Math.abs(c)<1e-14?0:n*c,Math.abs(s)<1e-14?0:n*s];
}
export function moveAnchors(g:AnchorGeometry,ids:number[],delta:Point):AnchorGeometry {
  const next=clone(g);for(const i of ids){const a=next.anchors[i];a[0]+=delta[0];a[1]+=delta[1];for(const k of [3,5] as const)if(a[k]!==null){a[k]!+=delta[0];a[k+1]!+=delta[1];}}return angles(next);
}
export function moveHandle(g:AnchorGeometry,i:number,side:'in'|'out',point:Point,alt:boolean):AnchorGeometry {
  const next=clone(g),a=next.anchors[i],k=side==='in'?3:5,op=k===3?5:3,old=handle(a,op),length=Math.hypot(old[0]-a[0],old[1]-a[1]);a[k]=point[0];a[k+1]=point[1];
  if(alt)a[2]=0;
  else if(a[2]===null){const dx=point[0]-a[0],dy=point[1]-a[1],n=Math.hypot(dx,dy);if(n){a[op]=a[0]-dx/n*length;a[op+1]=a[1]-dy/n*length;}}
  if(g.closed||i>0)next.segments[(i-1+next.segments.length)%next.segments.length]='curve';if(g.closed||i<g.anchors.length-1)next.segments[i]='curve';return angles(next);
}
export function toggleAnchor(g:AnchorGeometry,i:number):AnchorGeometry {
  const next=clone(g),a=next.anchors[i];if(a[2]===null){a[2]=0;return angles(next);}
  const prev=next.anchors[(i-1+next.anchors.length)%next.anchors.length],after=next.anchors[(i+1)%next.anchors.length],pin=handle(a,3),pout=handle(a,5);
  let dx=a[0]-pin[0],dy=a[1]-pin[1],ex=pout[0]-a[0],ey=pout[1]-a[1];
  const lin=Math.hypot(dx,dy)||Math.hypot(a[0]-prev[0],a[1]-prev[1])/3,lout=Math.hypot(ex,ey)||Math.hypot(after[0]-a[0],after[1]-a[1])/3;
  if(!Math.hypot(dx,dy)){dx=a[0]-prev[0];dy=a[1]-prev[1];}if(!Math.hypot(ex,ey)){ex=after[0]-a[0];ey=after[1]-a[1];}
  const n=Math.hypot(dx,dy)||1,m=Math.hypot(ex,ey)||1;let x=dx/n+ex/m,y=dy/n+ey/m;if(Math.hypot(x,y)<1e-12){x=ex;y=ey;}const l=Math.hypot(x,y)||1;
  a[3]=a[0]-x/l*lin;a[4]=a[1]-y/l*lin;a[5]=a[0]+x/l*lout;a[6]=a[1]+y/l*lout;a[2]=null;
  if(g.closed||i>0)next.segments[(i-1+next.segments.length)%next.segments.length]='curve';if(g.closed||i<g.anchors.length-1)next.segments[i]='curve';return next;
}
export function splitAnchor(g:AnchorGeometry,i:number,t:number):AnchorGeometry {
  if(!(t>0&&t<1)||!g.segments[i])throw Error('加点参数必须在线段内部');
  const next=clone(g),s=geometrySegment(g,i),j=(i+1)%g.anchors.length;
  if(s.type==='line'){const p=mix(s.p0,s.p1,t);next.anchors.splice(i+1,0,[p[0],p[1],null,null,null,null,null]);next.segments.splice(i,1,'line','line');}
  else {const a=mix(s.p0,s.c1!,t),b=mix(s.c1!,s.c2!,t),c=mix(s.c2!,s.p1,t),d=mix(a,b,t),e=mix(b,c,t),p=mix(d,e,t);next.anchors[i][5]=a[0];next.anchors[i][6]=a[1];next.anchors[j][3]=c[0];next.anchors[j][4]=c[1];next.anchors.splice(i+1,0,[p[0],p[1],null,d[0],d[1],e[0],e[1]]);next.segments.splice(i,1,'curve','curve');}return next;
}
/** 最近参数：全段粗采样找盆地，再在局部做黄金分割；不使用屏幕缩放相关容差。 */
export function nearestParameter(g:AnchorGeometry,i:number,p:Point):{t:number;distance:number} {
  const distance=(t:number)=>{const a=geometryAt(g,i,t);return Math.hypot(a[0]-p[0],a[1]-p[1]);};let best=0;
  for(let k=1;k<=64;k++)if(distance(k/64)<distance(best))best=k/64;
  let lo=Math.max(0,best-1/64),hi=Math.min(1,best+1/64);for(let k=0;k<50;k++){const a=lo+(hi-lo)*.38196601125,b=lo+(hi-lo)*.61803398875;if(distance(a)<distance(b))hi=b;else lo=a;}const t=(lo+hi)/2;return {t,distance:distance(t)};
}
/** 固定端点，按原两段各半参数采128点求两控制点的线性最小二乘；报告同参数最大采样偏差。 */
export function deleteAnchor(g:AnchorGeometry,i:number):{geometry:AnchorGeometry;deviation:number} {
  if(g.anchors.length<=(g.closed?3:2))throw Error(`闭合路径至少保留 3 个点，开放路径至少保留 2 个点`);
  const next=clone(g),n=g.anchors.length;
  if(!g.closed&&(i===0||i===n-1)){next.anchors.splice(i,1);next.segments.splice(i===0?0:next.segments.length-1,1);return {geometry:angles(next),deviation:0};}
  const before=(i-1+n)%n,after=(i+1)%n,p0=pos(g.anchors[before]),p1=pos(g.anchors[after]);let aa=0,ab=0,bb=0;const ra=[0,0],rb=[0,0];
  const original=(t:number)=>t<=.5?geometryAt(g,before,t*2):geometryAt(g,i,(t-.5)*2);
  for(let k=1;k<128;k++){const t=k/128,u=1-t,a=3*u*u*t,b=3*u*t*t,p=original(t);aa+=a*a;ab+=a*b;bb+=b*b;for(let d=0;d<2;d++){const r=p[d]-u*u*u*p0[d]-t*t*t*p1[d];ra[d]+=a*r;rb[d]+=b*r;}}
  const det=aa*bb-ab*ab,c1=ra.map((v,d)=>(v*bb-rb[d]*ab)/det) as Point,c2=rb.map((v,d)=>(v*aa-ra[d]*ab)/det) as Point;
  next.anchors[before][5]=c1[0];next.anchors[before][6]=c1[1];next.anchors[after][3]=c2[0];next.anchors[after][4]=c2[1];
  // 合并可能改变相邻平滑点的切线，显式标为转角，不能冒充G1。
  next.anchors[before][2]=0;next.anchors[after][2]=0;next.anchors.splice(i,1);next.segments.splice(i,1);const seg=i===0?next.segments.length-1:before;next.segments[seg]='curve';
  let deviation=0;for(let k=0;k<=512;k++){const a=original(k/512),b=geometryAt(next,seg,k/512);deviation=Math.max(deviation,Math.hypot(a[0]-b[0],a[1]-b[1]));}return {geometry:angles(next),deviation};
}
export function validateManualEdits(value:unknown,parts:CompactPart[],width:number,height:number):Record<string,ManualGeometry> {
  const fail=(why:string):never=>{throw Error(`结构化草稿无效：手动编辑${why}`);};
  if(!value||typeof value!=='object'||Array.isArray(value))return fail('必须为路径字典');
  const result:Record<string,ManualGeometry>={};
  const geometry=(raw:unknown,sub:boolean):ManualGeometry|AnchorGeometry=>{
    if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail('路径须为普通对象');const g=raw as ManualGeometry,keys=['closed','anchors','segments',...(sub?['subpaths']:[])];
    if(Object.keys(g).length!==keys.length||Object.keys(g).some(k=>!keys.includes(k))||typeof g.closed!=='boolean'||!Array.isArray(g.anchors)||!Array.isArray(g.segments))return fail('字段不完整');
    if(g.anchors.length<(g.closed?3:2)||g.anchors.length>50000||g.segments.length!==g.anchors.length-(g.closed?0:1)||g.segments.some(s=>s!=='line'&&s!=='curve'))return fail('点数或分段无效');
    for(const a of g.anchors){if(!Array.isArray(a)||a.length!==7||(a[3]===null)!==(a[4]===null)||(a[5]===null)!==(a[6]===null))return fail('手柄不完整');for(let i=0;i<7;i++){const v=a[i];if(i>1&&v===null)continue;if(typeof v!=='number'||!Number.isFinite(v))return fail('须为有限数值');if(i===2?(v<0||v>360):(v<-(i===0||i===3||i===5?width:height)*2||v>(i===0||i===3||i===5?width:height)*3))return fail('坐标超出画布外扩范围或角度越界');}}
    if(sub){if(!Array.isArray(g.subpaths)||g.subpaths.length>50000)return fail('子路径无效');g.subpaths.forEach(s=>geometry(s,false));if(g.subpaths.length&&JSON.stringify({closed:g.closed,anchors:g.anchors,segments:g.segments})!==JSON.stringify(g.subpaths[0]))return fail('复合主路径与首子路径不一致');}return clone(g);
  };
  const paths=parts.flatMap(p=>p.paths);
  for(const [id,g] of Object.entries(value)){if(!paths.some(p=>p.id===id)||['__proto__','constructor','prototype'].includes(id))return fail('路径 id 不存在');result[id]=geometry(g,true) as ManualGeometry;}return result;
}
/** 仅替换原绘制串中的该路径，保留原图层分组与其它路径字节。 */
export function applyManualEdits(s:StructuredCandidate,edits:Record<string,ManualGeometry>):StructuredCandidate {
  const parts=s.parts.map(part=>{
    if(!part.paths.some(p=>edits[p.id]))return part;
    // 按原渲染顺序分配每条路径在paint中的出现位置，包括未编辑路径。
    // 相同几何的黑剪影/白面也必须占用不同位置，不能误替换第一处同名d。
    const rank=(p:CompactPath)=>p.role==='occlusion-face'?3:p.role==='lace'?2:['detail','shoelace'].includes(p.role)?1:0;
    const used:{paint:number;at:number;end:number}[]=[],changes=new Map<number,{at:number;end:number;d:string}[]>();
    for(const path of part.paths.slice().sort((a,b)=>rank(a)-rank(b))){
      let location:{paint:number;at:number;end:number}|undefined;
      for(const oldD of [...new Set([manualPathD(path),preciseManualPathD(path)])]){
      for(let pi=0;pi<part.paints.length&&!location;pi++)for(let from=0;from<part.paints[pi].d.length;){
        const d=part.paints[pi].d,at=d.indexOf(oldD,from);if(at<0)break;const end=at+oldD.length;from=at+1;
        if((at===0||/\s/.test(d[at-1]))&&(end===d.length||/^\s+M/.test(d.slice(end)))&&!used.some(p=>p.paint===pi&&at<p.end&&end>p.at))location={paint:pi,at,end};
        if(location)break;
      }
      if(location)break;
      }
      if(location){used.push(location);if(edits[path.id]){const list=changes.get(location.paint)??[];list.push({...location,d:preciseManualPathD(edits[path.id])});changes.set(location.paint,list);}}
      else if(edits[path.id])throw Error('手动编辑路径与绘制数据不一致');
    }
    const paints=part.paints.map((paint,pi)=>{let d=paint.d;for(const c of (changes.get(pi)??[]).sort((a,b)=>b.at-a.at))d=d.slice(0,c.at)+c.d+d.slice(c.end);return d===paint.d?paint:{...paint,d};});
    const paths=part.paths.map(path=>edits[path.id]?{...path,...clone(edits[path.id])}:path);
    return {...part,paths,paints,anchors:paths.reduce((n,p)=>n+contours(p).reduce((n,g)=>n+g.anchors.length,0),0)};
  });return {...s,parts,metrics:{...s.metrics,anchors:parts.reduce((n,p)=>n+p.anchors,0)}};
}
export function replaceManualGeometry(s:StructuredCandidate,pathId:string,geometry:ManualGeometry,width:number,height:number):StructuredCandidate {
  const manualEdits=validateManualEdits({...s.manualEdits,[pathId]:geometry},s.parts,width,height);
  return {...applyManualEdits(s,{[pathId]:manualEdits[pathId]}),manualEdits,manualCanvas:[width,height]};
}
export const manualConflictCount=(s:StructuredCandidate,ids:string[])=>s.parts.filter(p=>ids.includes(p.id)).flatMap(p=>p.paths).filter(p=>s.manualEdits?.[p.id]).length;
/** 取消时保留同一个快照；确认只清覆盖声明，实际几何由重新拟合替换。 */
export function manualOverwrite(s:StructuredCandidate,ids:string[],confirmed:boolean):StructuredCandidate {
  if(!confirmed)return s;const removed=new Set(s.parts.filter(p=>ids.includes(p.id)).flatMap(p=>p.paths.map(p=>p.id)));
  return {...s,manualEdits:Object.fromEntries(Object.entries(s.manualEdits??{}).filter(([id])=>!removed.has(id)))};
}
