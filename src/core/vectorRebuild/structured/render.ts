/** 从本机 P1/P2c 原型移植；数学公式、阈值与遍历顺序保持不变。 */
import type { DrawingPart, DrawingPath, DrawingPlan } from './types';
import {pathD} from './baseGeometry';
import {paintGroups,partGroupId,splitPaint,stickerBaseFirst,xmlEscape as escape,type SvgPaint,stackPaints} from './svgObjects';
export const drawingPathD=(p: DrawingPath)=>p.subpaths?p.subpaths.map(pathD).join(' '):pathD(p);
/** 同色轮廓先恢复外环/孔洞归属，最终每个连通元素是独立对象。 */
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
    return part.paths.some(p=>p.description==='透明内区底色承托')?stickerBaseFirst(paints):paints;
}
export function layeredSvg(plan: Pick<DrawingPlan,"parts"|"width"|"height"|"name"|"palette"|"white"|"transparent"> & {options?:DrawingPlan['options']}) {
  const content=plan.parts.map(part=>`<g id="${escape(partGroupId(part.part,part.id))}" data-part-id="${escape(part.id)}" data-part="${escape(part.part)}" data-z="${part.z}"${part.parentShoe?` data-parent-shoe="${escape(part.parentShoe)}"`:''}>${paintGroups(drawingPaints(part,plan.options?.layering),part.id)}</g>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${plan.width}" height="${plan.height}" viewBox="0 0 ${plan.width} ${plan.height}"><title>${escape(plan.name)} 结构化重绘</title><desc>按部件、填色和线条分组；每个连通元素独立，复合路径仅保留自身孔洞。推断及失败见 plan.json。</desc>${plan.transparent||plan.options?.gradient==='auto'||plan.options?.layering==='stacked'?'':`<path id="背景纸张" data-element="背景纸张" fill="${plan.palette[plan.white].hex}" d="M0,0L${plan.width},0L${plan.width},${plan.height}L0,${plan.height}Z"/>`}${content.join('\n')}</svg>`;
}
