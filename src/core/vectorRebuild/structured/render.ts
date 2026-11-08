/** 从本机 P1/P2c 原型移植；数学公式、阈值与遍历顺序保持不变。 */
import type { DrawingPart, DrawingPath, DrawingPlan } from './types';
import {pathD,signedArea,flattenSegment} from './baseGeometry';
import {paintGroups,partGroupId,splitPaint,stickerBaseFirst,xmlEscape as escape,type SvgPaint,stackPaints} from './svgObjects';
export const drawingPathD=(p: DrawingPath)=>p.subpaths?p.subpaths.map(pathD).join(' '):pathD(p);
/** 非零复合路径统一外环/内腔绕向；原拟合的坐标、曲线和路径 ID 均保留。 */
export function normalizeProximityWinding(part:DrawingPart,layering:'cutout'|'stacked'='stacked'):DrawingPart {
  if(!part.proximityGroups?.length)return part;
  const paths=new Map(part.paths.map(p=>[drawingPathD(p).trim(),p])),selected=new Set(part.proximityGroups.flat()),reversed=new Set<string>();
  for(const paint of drawingPaints({...part,proximityGroups:undefined},layering)){
    const loops=paint.d.match(/M[^M]*/g)??[],outer=paths.get(loops[0]?.trim()??'');if(!outer||!selected.has(outer.id))continue;
    loops.forEach((d,i)=>{const p=paths.get(d.trim());if(p&&!p.subpaths&&Math.sign(signedArea(p.segments.flatMap(s=>flattenSegment(s,1).slice(0,-1))))!==(i?1:-1))reversed.add(p.id);});
  }
  return {...part,paths:part.paths.map(p=>{
    if(!reversed.has(p.id))return p;
    const segments=p.segments.slice().reverse().map(s=>({...s,p0:s.p1,p1:s.p0,...(s.type==='curve'?{c1:s.c2,c2:s.c1}:{})}));
    const anchors=segments.map((s,i)=>{const old=p.anchors.find(a=>a.position[0]===s.p0[0]&&a.position[1]===s.p0[1])??p.anchors[0],previous=segments[(i+segments.length-1)%segments.length];return {...old,position:s.p0,handleIn:previous.c2??null,handleOut:s.c1??null};});
    return {...p,segments,anchors,...(p.materialSide?{materialSide:-p.materialSide}:{})};
  })};
}
/** 同色轮廓先恢复外环/孔洞归属，优化稿再保留已验收的近邻复合对象。 */
export function drawingPaints(part:DrawingPart,layering?:'cutout'|'stacked'):SvgPaint[] {
    const fills=new Map<string,DrawingPath[]>(),draw: SvgPaint[]=[];
    for(const p of part.paths.filter(p=>!['detail','shoelace','lace','occlusion-face'].includes(p.role))){const key=p.role+':'+p.color+ (p.gradient?JSON.stringify(p.gradient):'');if(!fills.has(key))fills.set(key,[]);fills.get(key)!.push(p);}
    for(const paths of fills.values())draw.push({d:paths.map(drawingPathD).join(' '),fill:paths[0].color,...(paths[0].gradient?{gradient:paths[0].gradient}:{}),stroke:'none',width:0,role:paths[0].role});
    const strokes=new Map<string,DrawingPath[]>();
    for(const p of part.paths.filter(p=>['detail','shoelace'].includes(p.role))) {
      if(p.paintMode==='filled'){const key=p.role+':'+p.color;if(!strokes.has(key))strokes.set(key,[]);strokes.get(key)!.push(p);}
      else draw.push({d:pathD(p),fill:'none',stroke:p.color,width:Number(p.width!.toFixed(3)),role:p.role,sourceId:p.id});
    }
    for(const paths of strokes.values())draw.push({d:paths.map(pathD).join(' '),fill:paths[0].color,stroke:'none',width:0,role:paths[0].role});
    for(const p of part.paths.filter(p=>p.role==='lace'||p.role==='occlusion-face'))draw.push({d:drawingPathD(p),fill:p.color,stroke:'none',width:0,role:p.role,sourceId:p.id,...(p.role==='lace'?{laceIndex:p.laceIndex,over:p.over,under:p.under}:{})});
    const paints=layering==='stacked'?stackPaints(draw.flatMap(splitPaint)):draw.flatMap(splitPaint);
    const ordered=part.paths.some(p=>p.description==='透明内区底色承托')?stickerBaseFirst(paints):paints;
    if(!part.proximityGroups?.length)return ordered;
    // 先完成旧叠放与内腔归属，再组合已验收的近邻对象，不能将另一外环误当孔洞。
    const rings=new Map(part.paths.flatMap(p=>(p.subpaths??[p]).map(r=>[pathD(r).trim(),p.id] as const)));
    const ids=ordered.map(p=>rings.get(p.d.match(/M[^M]*/)?.[0].trim()??'')),deleted=new Set<number>(),groups=new Map<number,SvgPaint>();
    for(const group of part.proximityGroups){
      const members=ordered.map((_,i)=>i).filter(i=>ids[i]&&group.includes(ids[i]!));
      if(members.length<2)continue;
      const base=ordered[members.find(i=>ids[i]===group[0])??members[0]];
      members.forEach(i=>deleted.add(i));groups.set(members[members.length-1],{...base,d:members.map(i=>ordered[i].d).join(' '),compound:true,fillRule:'nonzero'});
    }
    return ordered.flatMap((p,i)=>groups.has(i)?[groups.get(i)!]:deleted.has(i)?[]:[p]);
}
export function layeredSvg(plan: Pick<DrawingPlan,"parts"|"width"|"height"|"name"|"palette"|"white"|"transparent"> & {options?:DrawingPlan['options']}) {
  const parts=plan.options?.layering==='stacked'?plan.parts.slice().sort((a,b)=>(a.z??0)-(b.z??0)):plan.parts;
  const content=parts.map(part=>`<g id="${escape(partGroupId(part.part,part.id))}" data-part-id="${escape(part.id)}" data-part="${escape(part.part)}" data-z="${part.z}"${part.parentShoe?` data-parent-shoe="${escape(part.parentShoe)}"`:''}>${paintGroups(drawingPaints(part,plan.options?.layering),part.id)}</g>`);
  const description=plan.parts.some(p=>p.proximityGroups?.length)?'按部件、填色和线条分组；近邻同色元素使用复合路径，内腔保留，远处元素独立。推断及失败见 plan.json。':'按部件、填色和线条分组；每个连通元素独立，复合路径仅保留自身孔洞。推断及失败见 plan.json。';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${plan.width}" height="${plan.height}" viewBox="0 0 ${plan.width} ${plan.height}"><title>${escape(plan.name)} 结构化重绘</title><desc>${description}</desc>${plan.transparent||plan.options?.gradient==='auto'||plan.options?.layering==='stacked'?'':`<path id="背景纸张" data-element="背景纸张" fill="${plan.palette[plan.white].hex}" d="M0,0L${plan.width},0L${plan.width},${plan.height}L0,${plan.height}Z"/>`}${content.join('\n')}</svg>`;
}
