/** 无掩码时只按前景几何成组，不借用手/鞋等语义先验。 */
import type { Detection, LayerOrder, LayerRelation, PartState, Purified } from './types';
import { components, extractContours } from './raster';
import { inside } from './baseGeometry';
import { inferLayers, orderParts, voteParts } from './parts';

export function geometricParts(purified: Purified, width: number, height: number): PartState {
  const white = purified.palette.reduce((a, b, i) => purified.palette[a].rgb.reduce((a,b)=>a+b) < b.rgb.reduce((a,b)=>a+b) ? i : a, 0);
  const transparent = purified.transparent ?? purified.labels.includes(-1);
  const cc = components(purified.labels, width, height), foreground = Uint8Array.from(purified.labels,c=>c>=0?1:0);
  for (const r of cc.regions) if (!transparent && r.color === white && (r.bbox[0] === 0 || r.bbox[1] === 0 || r.bbox[2] === width || r.bbox[3] === height)) for (const i of r.pixels) foreground[i] = 0;
  const groups = components(foreground, width, height).regions.filter(r => r.color === 1);
  const detections: Detection[] = groups.map((r, i) => {
    const mask = new Uint8Array(width * height); for (const p of r.pixels) mask[p] = 1;
    return { label: `部件 ${i+1}`, source: `geometry-${i+1}`, score: 1, box_xyxy: r.bbox, mask_pixels: r.area, mask, part: '其他' };
  });
  const state = voteParts(purified, detections, width, height);
  for (const [i, p] of state.parts.entries()) {
    p.part = p.label = `部件 ${i+1}`; p.semantic = false;
    p.semanticNotes = ['按前景连通面与黑线成组；没有语义识别，层序仅使用包含关系与 T 接点证据'];
  }
  return state;
}

export function geometricLayers(state: PartState, labels: Int16Array, width: number, height: number): LayerOrder {
  // 复用原型 T 接点测量，丢弃其解剖先验关系；等距归属保持几何稳定顺序。
  const owners = state.owners.slice(), measured = inferLayers(state, labels, width, height);
  state.owners.set(owners);
  const relations: LayerRelation[] = [];
  const contours = new Map(state.parts.map(p=>{
    const mask=Uint8Array.from(owners,v=>v===p.index?1:0),cc=components(mask,width,height),coverage=Float32Array.from(mask);
    const loops=cc.regions.filter(r=>r.color===1).flatMap(r=>extractContours(r,cc.ids,mask,[null,coverage],width,height));
    return [p.id,loops] as const;
  }));
  const parentArea = new Map<string,number>();
  for (const a of state.parts) for (const b of state.parts) if (a !== b) {
    const x = a.detection?.box, y = b.detection?.box;
    const child=contours.get(b.id)??[],outer=contours.get(a.id)??[];
    if (x && y && x[0] <= y[0] && x[1] <= y[1] && x[2] >= y[2] && x[3] >= y[3] && (x[2]-x[0])*(x[3]-x[1]) > (y[2]-y[0])*(y[3]-y[1]) && child.length>0 && outer.some(loop=>child.every(c=>c.every(point=>inside(point,loop))))) {
      const area=(x[2]-x[0])*(x[3]-x[1]);
      if(area<(parentArea.get(b.id)??Infinity)){b.parentId=a.id;parentArea.set(b.id,area);}
      relations.push({ lower: a.id, upper: b.id, confidence: .5, basis: '几何包含', evidence: [] });
    }
  }
  for (const e of measured.evidence ?? []) relations.push({ lower: e.stemPart, upper: e.barPart, confidence: e.confidence, basis: 'T 接点（几何推断）', evidence: [e] });
  const order = orderParts(state.parts, relations), z = new Map(order.ordered.map(p => [p.index, p.z]));
  for (const [i,a,b] of state.ties) if (state.owners[i] === a || state.owners[i] === b) state.owners[i] = (z.get(a)! ?? 0) > (z.get(b)! ?? 0) ? a : b;
  return { ...order, evidence: measured.evidence };
}
