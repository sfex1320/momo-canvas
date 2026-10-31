/** 从本机 P1/P2c 原型移植；数学公式、阈值与遍历顺序保持不变。 */
import type { DrawingPath, DrawingPlan } from './types';
import {pathD} from './baseGeometry';
const f=(n: number)=>Number(n.toFixed(3));
const escape=(s: string)=>String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
export const drawingPathD=(p: DrawingPath)=>p.subpaths?p.subpaths.map(pathD).join(' '):pathD(p);
export function layeredSvg(plan: Pick<DrawingPlan,"parts"|"width"|"height"|"name"|"palette"|"white">) {
  const content=[];
  for(const part of plan.parts) {
    const fills=new Map<string,DrawingPath[]>(),draw: string[]=[];
    for(const p of part.paths.filter(p=>!['detail','shoelace','lace','occlusion-face'].includes(p.role))){const key=p.role+':'+p.color;if(!fills.has(key))fills.set(key,[]);fills.get(key)!.push(p);}
    for(const paths of fills.values())draw.push(`<path data-role="${paths[0].role}" fill="${paths[0].color}" fill-rule="evenodd" d="${paths.map(drawingPathD).join(' ')}"/>`);
    const strokes=new Map<string,DrawingPath[]>();
    for(const p of part.paths.filter(p=>['detail','shoelace'].includes(p.role))) {
      if(p.paintMode==='filled'){const key=p.role+':'+p.color;if(!strokes.has(key))strokes.set(key,[]);strokes.get(key)!.push(p);}
      else draw.push(`<path id="${escape(p.id)}" data-role="${p.role}" fill="none" stroke="${p.color}" stroke-width="${f(p.width!)}" stroke-linecap="round" stroke-linejoin="round" d="${pathD(p)}"/>`);
    }
    for(const paths of strokes.values())draw.push(`<path data-role="${paths[0].role}" data-paint-mode="filled-stroke" fill="${paths[0].color}" fill-rule="evenodd" d="${paths.map(pathD).join(' ')}"/>`);
    for(const p of part.paths.filter(p=>p.role==='lace'))draw.push(`<path id="${escape(p.id)}" data-role="lace" data-lace-index="${p.laceIndex}" data-over="${p.over!.join(' ')}" data-under="${p.under!.join(' ')}" data-paint-mode="filled-stroke" fill="${p.color}" fill-rule="evenodd" d="${drawingPathD(p)}"/>`);
    for(const p of part.paths.filter(p=>p.role==='occlusion-face'))draw.push(`<path id="${escape(p.id)}" data-role="occlusion-face" fill="${p.color}" fill-rule="evenodd" d="${drawingPathD(p)}"/>`);
    content.push(`<g id="${escape(part.id)}" data-part="${escape(part.part)}" data-z="${part.z}"${part.parentShoe?` data-parent-shoe="${part.parentShoe}"`:''}>${draw.join('\n')}</g>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${plan.width}" height="${plan.height}" viewBox="0 0 ${plan.width} ${plan.height}"><title>${escape(plan.name)} 结构化重绘</title><desc>部件从下至上：黑剪影、白蓝面、内部中心线及各根鞋带笔画。推断及失败见 plan.json。</desc><path id="paper" fill="${plan.palette[plan.white].hex}" d="M0,0L${plan.width},0L${plan.width},${plan.height}L0,${plan.height}Z"/>${content.join('\n')}</svg>`;
}
