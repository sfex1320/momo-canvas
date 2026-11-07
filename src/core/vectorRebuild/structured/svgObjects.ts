/** Illustrator 对象合同：只将同一外环及其直接孔洞组合；不按颜色吞并无关元素。 */
import type { Point, GradientFill } from './types';
import { gradientDef, gradientRgb } from './gradientPaint';
import { rgbToLab } from './raster';
import { GRADIENT_THRESHOLDS } from './gradientRegions';

export type SvgPaint = { d: string; fill: string; stroke: string; width: number; gradient?:GradientFill; compound?:boolean; fillRule?:'nonzero'; role?:string; sourceId?:string; laceIndex?:number; over?:string[]; under?:string[] };
export const xmlEscape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!));
const xmlName=(s:string)=>'对象_'+s.replace(/[^\p{L}\p{N}_.-]/gu,'_');
const pointInside=(p:Point,polygon:Point[])=>{
  let result=false;
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
    const a=polygon[i],b=polygon[j];
    if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])result=!result;
  }
  return result;
};
/** 产品拟合路径仅有绝对 M/L/C/Z；曲线自适应采样只判包含，不重写几何。 */
function polygon(d:string):Point[]|null {
  const tokens=d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/g)??[],points:Point[]=[];
  let i=0,current:Point=[0,0];
  const flatten=(a:Point,b:Point,c:Point,e:Point,depth=0):void=>{
    const dx=e[0]-a[0],dy=e[1]-a[1],length=Math.hypot(dx,dy);
    const distance=(p:Point)=>length?Math.abs(dx*(a[1]-p[1])-(a[0]-p[0])*dy)/length:Math.hypot(p[0]-a[0],p[1]-a[1]);
    if(depth>=14||Math.max(distance(b),distance(c))<=.025){points.push(e);return;}
    const mid=(p:Point,q:Point):Point=>[(p[0]+q[0])/2,(p[1]+q[1])/2],ab=mid(a,b),bc=mid(b,c),ce=mid(c,e),abc=mid(ab,bc),bce=mid(bc,ce),m=mid(abc,bce);
    flatten(a,ab,abc,m,depth+1);flatten(m,bce,ce,e,depth+1);
  };
  while(i<tokens.length){
    const cmd=tokens[i++];
    if(cmd==='Z')continue;
    const n=cmd==='C'?6:cmd==='M'||cmd==='L'?2:0;if(!n||i+n>tokens.length)return null;
    const v=tokens.slice(i,i+n).map(Number);i+=n;
    if(v.some(v=>!Number.isFinite(v)))return null;
    const end:Point=[v[n-2],v[n-1]];
    if(cmd==='C')flatten(current,[v[0],v[1]],[v[2],v[3]],end);else points.push(end);
    current=end;
  }
  return points.length>=3?points:null;
}
export function splitPaint(paint:SvgPaint):SvgPaint[] {
  if(paint.compound||paint.fill==='none'||paint.stroke!=='none')return [paint];
  const loops=paint.d.match(/M[^M]*/g);
  if(!loops||loops.length<2||loops.some(d=>!d.trimEnd().endsWith('Z')))return [paint];
  const polygons=loops.map(polygon);if(polygons.some(p=>!p))return [paint];
  const areas=polygons.map(p=>Math.abs(p!.reduce((n,a,i)=>{const b=p![(i+1)%p!.length];return n+a[0]*b[1]-a[1]*b[0];},0)));
  const parents=polygons.map((p,i)=>{
    let parent=-1;
    for(let j=0;j<polygons.length;j++)if(areas[j]>areas[i]&&(parent<0||areas[j]<areas[parent])&&p!.every(point=>pointInside(point,polygons[j]!)))parent=j;
    return parent;
  });
  const depth=(i:number):number=>parents[i]<0?0:1+depth(parents[i]);
  return loops.flatMap((d,i)=>depth(i)%2?[]:[{...paint,d:[d,...loops.filter((_,j)=>parents[j]===i)].map(s=>s.trim()).join(' ')}]);
}
/** 源轮廓扫描线覆盖，不借用浏览器或改变拟合路径；真正透明内腔没有覆盖。 */
function scanPixels(polygons:(Point[]|null)[],visit:(x:number,y:number)=>void):void {
 const buckets=new Map<number,{end:number;x:number;step:number}[]>();let start=Infinity,end=-Infinity;
 for(const p of polygons)if(p)for(let i=0;i<p.length;i++){
  let a=p[i],b=p[(i+1)%p.length];if(a[1]===b[1])continue;if(a[1]>b[1])[a,b]=[b,a];
  const y0=Math.ceil(a[1]-.5),y1=Math.ceil(b[1]-.5),step=(b[0]-a[0])/(b[1]-a[1]);if(y0>=y1)continue;
  const row=buckets.get(y0)??[];row.push({end:y1,x:a[0]+(y0+.5-a[1])*step,step});buckets.set(y0,row);start=Math.min(start,y0);end=Math.max(end,y1);
 }
 let active:{end:number;x:number;step:number}[]=[];
 for(let y=start;y<end;y++){active=active.filter(e=>e.end>y);for(const edge of buckets.get(y)??[])active.push(edge);active.sort((a,b)=>a.x-b.x);
  for(let i=0;i+1<active.length;i+=2)for(let x=Math.ceil(active[i].x-.5);x<Math.ceil(active[i+1].x-.5);x++)visit(x,y);
  for(const e of active)e.x+=e.step;
 }
}
/** 仅补被已知上层完整覆盖的孔洞；透明孔或没有匹配底色的孔保持原样。 */
export function stackPaints(paints:SvgPaint[]):SvgPaint[] {
  const loops=paints.map(p=>p.d.match(/M[^M]*/g)??[]),polys=loops.map(ls=>ls.map(polygon)),removed=new Set<number>(),filled=new Map<number,Set<number>>();
  const boxes=new Map<Point[],number[]>(),containment=new Map<Point[],Map<Point[],boolean>>();
  for(const ps of polys)for(const p of ps)if(p){const b=[Infinity,Infinity,-Infinity,-Infinity];for(const [x,y] of p){b[0]=Math.min(b[0],x);b[1]=Math.min(b[1],y);b[2]=Math.max(b[2],x);b[3]=Math.max(b[3],y);}boxes.set(p,b);}
  const within=(inner:Point[]|null,outer:Point[]|null):boolean=>{
    if(!inner||!outer)return false;const cached=containment.get(inner);if(cached?.has(outer))return cached.get(outer)!;
    const a=boxes.get(inner)!,b=boxes.get(outer)!;
    const value=a[0]>=b[0]-.75&&a[1]>=b[1]-.75&&a[2]<=b[2]+.75&&a[3]<=b[3]+.75&&inner.every(p=>pointInside(p,outer)||outer.some((a,i)=>{
    const b=outer[(i+1)%outer.length],dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1)));
    return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy)<=.75;
    }));
    if(cached)cached.set(outer,value);else containment.set(inner,new Map([[outer,value]]));return value;
  };
  const rgb=(p:SvgPaint,x:number,y:number)=>p.gradient?gradientRgb(p.gradient,x,y):/^#[\da-f]{6}$/i.test(p.fill)?[1,3,5].map(i=>parseInt(p.fill.slice(i,i+2),16)):null;
  const same=(a:SvgPaint,b:SvgPaint,points:Point[])=>{
    if(!points.length)return false;const delta=[0,0,0];
    for(const [x,y] of points){const c=rgb(a,x,y),d=rgb(b,x,y);if(!c||!d)return false;const l=rgbToLab(c),m=rgbToLab(d);if((!a.gradient||b.gradient)&&Math.hypot(...l.map((v,k)=>v-m[k]))>(a.gradient?GRADIENT_THRESHOLDS.ownershipDelta:4.5))return false;for(let k=0;k<3;k++)delta[k]+=(l[k]-m[k])/points.length;}
    return Math.hypot(...delta)<=(a.gradient?GRADIENT_THRESHOLDS.ownershipDelta:4.5);
  };
  // 外环面积大的底形先处理；只在同一部件内建立叠放，不跨语义部件改归属。
  const area=(p:Point[]|null)=>p?Math.abs(p.reduce((n,a,i)=>{const b=p[(i+1)%p.length];return n+a[0]*b[1]-a[1]*b[0];},0)):0;
  const areas=polys.map(p=>area(p[0])),order=paints.map((_,i)=>i).sort((a,b)=>areas[b]-areas[a]);
  const hasGradients=paints.some(p=>p.gradient);
  for(const base of order){
    if(removed.has(base)||paints[base].fill==='none'||paints[base].stroke!=='none')continue;
    // 渐变底已填孔后，墨迹外框不能再吞同色文字；其原始复合轮廓必须保留。
    // 没有角色的独立调用也保守保留纯色，旧纯色叠放路径仍不变。
    if(hasGradients&&!paints[base].gradient&&(!paints[base].role||paints[base].role==='silhouette'))continue;
    let covered:Uint8Array|undefined,bounds:number[]=[];
    if(hasGradients&&polys[base].length>1&&!paints[base].gradient?.opaqueSource){bounds=boxes.get(polys[base][0]!)!.map((n,i)=>i<2?Math.floor(n):Math.ceil(n));const width=bounds[2]-bounds[0],height=bounds[3]-bounds[1];
      if(width*height<=16777216){covered=new Uint8Array(width*height);for(const i of order)if(i!==base&&!removed.has(i)&&area(polys[i][0])<area(polys[base][0])&&paints[i].fill!=='none'&&paints[i].stroke==='none')scanPixels(polys[i],(x,y)=>{if(x>=bounds[0]&&x<bounds[2]&&y>=bounds[1]&&y<bounds[3])covered![(y-bounds[1])*width+x-bounds[0]]=1;});}
    }
    for(let hole=1;hole<polys[base].length;hole++){
      const h=polys[base][hole];if(!h)continue;
      if(paints[base].gradient?.opaqueSource){if(!filled.has(base))filled.set(base,new Set());filled.get(base)!.add(hole);for(const i of order)if(i!==base&&!removed.has(i)&&within(polys[i][0],h)&&same(paints[base],paints[i],polys[i][0]??[]))removed.add(i);continue;}
      if(covered){let count=0,missing=0;scanPixels([h],(x,y)=>{count++;if(!covered![(y-bounds[1])*(bounds[2]-bounds[0])+x-bounds[0]])missing++;});
        if(count&&!missing){if(!filled.has(base))filled.set(base,new Set());filled.get(base)!.add(hole);for(const i of order)if(i!==base&&!removed.has(i)&&within(polys[i][0],h)&&same(paints[base],paints[i],polys[i][0]??[]))removed.add(i);continue;}
      }
      const upper=order.find(i=>i!==base&&!removed.has(i)&&within(h,polys[i][0])&&within(polys[i][0],polys[base][0])&&!same(paints[base],paints[i],polys[i][0]??[]));
      if(upper===undefined)continue;
      const islands=order.filter(i=>i!==base&&i!==upper&&!removed.has(i)&&within(polys[i][0],h));
      // 上层自身所有孔洞必须由匹配底色的岛覆盖，不能把真正透明孔填实。
      if(polys[upper].slice(1).some(p=>!islands.some(i=>within(p,polys[i][0])&&(!!paints[base].gradient||same(paints[base],paints[i],polys[i][0]??[])))))continue;
      if(!paints[base].gradient&&islands.some(i=>!same(paints[base],paints[i],polys[i][0]??[])))continue;
      if(!filled.has(base))filled.set(base,new Set());filled.get(base)!.add(hole);
      for(const i of islands)if(same(paints[base],paints[i],polys[i][0]??[]))removed.add(i);
    }
  }
  return order.filter(i=>!removed.has(i)).map(i=>({...paints[i],d:loops[i].filter((_,j)=>!filled.get(i)?.has(j)).join(' ').trim()}));
}
/** 只有白色外环包围整个部件时才置底；白高光仍在内区底色上方。 */
export function stickerBaseFirst(paints:SvgPaint[]):SvgPaint[] {
  if(paints[0]?.role==='base-face'&&/^#[ef][\da-f][ef][\da-f][ef][\da-f]$/i.test(paints[0].fill))return paints;
  const bounds=paints.map(p=>{
    const points=polygon(p.d.match(/M[^M]*/)?.[0]??'');
    if(!points)return null;
    return [Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))];
  });
  const index=paints.findIndex((p,i)=>/^#[ef][\da-f][ef][\da-f][ef][\da-f]$/i.test(p.fill)&&bounds[i]&&bounds.every(b=>!b||b[0]>=bounds[i]![0]-.01&&b[1]>=bounds[i]![1]-.01&&b[2]<=bounds[i]![2]+.01&&b[3]<=bounds[i]![3]+.01));
  return index<=0?paints:[paints[index],...paints.filter((_,i)=>i!==index)];
}
/** 偏移直接写入所有绝对坐标；同时兼容旧稿的相对/简写/圆弧命令。 */
export function absolutePath(d:string,offset:Point=[0,0]):string {
  const tokens=d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/g)??[],arity:Record<string,number>={M:2,L:2,H:1,V:1,C:6,S:4,Q:4,T:2,A:7};
  let i=0,command='',x=0,y=0,sx=0,sy=0;const out:string[]=[];
  while(i<tokens.length){
    if(/^[a-z]$/i.test(tokens[i]))command=tokens[i++];
    const upper=command.toUpperCase();
    if(upper==='Z'){out.push('Z');x=sx;y=sy;command='';continue;}
    const n=arity[upper];if(!n||i+n>tokens.length)throw Error('结构化路径命令不完整');
    const v=tokens.slice(i,i+n).map(Number);i+=n;const relative=upper!==command;
    if(upper==='H'){x=v[0]+(relative?x:0);out.push(`L${x+offset[0]},${y+offset[1]}`);}
    else if(upper==='V'){y=v[0]+(relative?y:0);out.push(`L${x+offset[0]},${y+offset[1]}`);}
    else{
      for(let k=upper==='A'?5:0;k<n;k+=2){v[k]+=(relative?x:0);v[k+1]+=(relative?y:0);}
      x=v[n-2];y=v[n-1];
      for(let k=upper==='A'?5:0;k<n;k+=2){v[k]+=offset[0];v[k+1]+=offset[1];}
      out.push(upper+v.join(','));if(upper==='M'){sx=x;sy=y;command=relative?'l':'L';}
    }
  }
  return out.join('');
}
const colorName=(color:string)=>{
  const rgb=color.match(/^#(..)(..)(..)$/)?.slice(1).map(v=>parseInt(v,16));
  if(!rgb)return '无填色';if(Math.max(...rgb)<100)return '黑色';if(Math.min(...rgb)>230)return '白色';
  return rgb[0]>200&&rgb[1]>150&&rgb[2]<130?'黄色':rgb[0]>rgb[1]*1.2?'红色':rgb[2]>rgb[0]?'蓝色':'彩色';
};
/** 连续同类对象放入填色/线条组；保持遮挡、鞋带交叉及旧稿的原绘制次序。 */
export function paintGroups(paints:SvgPaint[],key:string,offset:Point=[0,0]):string {
  const groups:{name:string;paths:string[]}[]=[];let index=0;
  for(const original of paints)for(const paint of splitPaint(original)){
    const name=colorName(paint.fill==='none'?paint.stroke:paint.fill),layer=name==='黑色'||paint.fill==='none'?'线条':name==='白色'&&groups.length===0?'白色底形':'填色';
    if(groups[groups.length-1]?.name!==layer)groups.push({name:layer,paths:[]});
    const element=`${layer}_${name}_连通元素_${++index}`,id=xmlName(`${key}_${element}`),d=absolutePath(paint.d,offset);
    const metadata=paint.role?` data-role="${xmlEscape(paint.role)}"${paint.sourceId?` data-source-path="${xmlEscape(paint.sourceId)}"`:''}${paint.laceIndex!==undefined?` data-lace-index="${paint.laceIndex}" data-over="${xmlEscape((paint.over??[]).join(' '))}" data-under="${xmlEscape((paint.under??[]).join(' '))}"`:''}`:'';
    let hash=2166136261;for(const c of `${key}_${index}`)hash=Math.imul(hash^c.charCodeAt(0),16777619);const gradientId=`vrg_${(hash>>>0).toString(16)}`;
    groups[groups.length-1].paths.push(`${paint.gradient?gradientDef(paint.gradient,gradientId,offset):''}<path id="${xmlEscape(id)}" data-element="${element}"${metadata} d="${d}" fill="${paint.gradient?`url(#${gradientId})`:paint.fill}" fill-rule="${paint.fillRule??'evenodd'}" stroke="${paint.stroke}" stroke-width="${paint.width}" stroke-linecap="round" stroke-linejoin="round"/>`);
  }
  return groups.map((g,i)=>`<g id="${xmlEscape(xmlName(`${key}_${g.name}_${i+1}`))}" data-layer="${g.name}">${g.paths.join('')}</g>`).join('');
}
export const partGroupId=(name:string,id:string)=>xmlName(`${id.length}_${name}_${id}`);
