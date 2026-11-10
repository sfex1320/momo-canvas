/** 无掩码时只按前景几何成组，不借用手/鞋等语义先验。 */
import type { Part, Detection, LayerOrder, LayerRelation, LayerEvidence, PartState, Purified, Point } from './types';
import { components, extractContours } from './raster';
import { inside } from './baseGeometry';
import { inferLayers, orderParts, voteParts } from './parts';

export function geometricParts(purified: Purified, width: number, height: number,includeBackground=false): PartState {
  const white = purified.palette.reduce((a, b, i) => purified.palette[a].rgb.reduce((a,b)=>a+b) < b.rgb.reduce((a,b)=>a+b) ? i : a, 0);
  const transparent = purified.transparent ?? purified.labels.includes(-1);
  const cc=components(purified.labels,width,height),foreground=new Uint8Array(purified.labels.length);
  for(let i=0;i<foreground.length;i++)if(purified.labels[i]>=0)foreground[i]=1;
  for (const r of cc.regions) if (!includeBackground && !transparent && r.color === white && (r.bbox[0] === 0 || r.bbox[1] === 0 || r.bbox[2] === width || r.bbox[3] === height)) for (const i of r.pixels) foreground[i] = 0;
  // 不透明叠放图先独立最大贴边色区，避免实底把全部前景连成一件。
  const background=includeBackground&&!transparent?cc.regions.filter(r=>r.bbox[0]===0||r.bbox[1]===0||r.bbox[2]===width||r.bbox[3]===height).sort((a,b)=>b.area-a.area)[0]:undefined;
  const backgroundRegions=background?cc.regions.filter(r=>r.color===background.color):[];
  if(background)for(const r of backgroundRegions)for(const i of r.pixels)foreground[i]=0;
  const foregroundCC=components(foreground,width,height),groups=foregroundCC.regions.filter(r => r.color === 1);
  if(background)groups.unshift({...background,pixels:backgroundRegions.flatMap(r=>r.pixels),area:backgroundRegions.reduce((n,r)=>n+r.area,0)});
  if(background){
    if(groups.length>32767)throw Error('几何分块过多，请缩小图片或减少噪点');
    // 已知几何分区直接写归属，避免为大量小连通区分配 n×原图大小的掩码。
    const owners=new Int16Array(width*height).fill(-1),parts:Part[]=groups.map((r,i)=>{
      for(const pixel of r.pixels)owners[pixel]=i;
      return {id:'part-geometry-'+(i+1),index:i,part:i===0?'背景':'部件 '+(i+1),label:i===0?'背景':'部件 '+(i+1),detection:{source:'geometry-'+(i+1),score:1,box:r.bbox,area:r.area},semantic:false,pixels:r.area,semanticNotes:['按背景色区与前景连通区成组；仅使用几何层序']};
    });
    const black=purified.palette.reduce((a,b,i)=>purified.palette[a].rgb.reduce((a,b)=>a+b)>b.rgb.reduce((a,b)=>a+b)?i:a,0);
    return {pureGeometry:true,parts,allParts:parts,owners,votes:owners.slice(),faces:cc.regions.filter(r=>r.color>=0).map(r=>({...r,owner:owners[r.firstPixel],voteCounts:{[owners[r.firstPixel]]:r.area},voteConfidence:1})),foreground:Uint8Array.from(purified.labels,c=>c>=0?1:0),background:new Uint8Array(width*height),black,white,ties:[],cc,diagnostics:{foregroundCount:groups.reduce((n,r)=>n+r.area,0),fallbackOnlyMasks:[],bodyGroups:0,maskPixelsWithoutVote:0,unassignedBlack:0,boundary:'背景单列；其余前景按像素连通区成组'}};
  }
  const detections: Detection[] = groups.map((r, i) => {
    const mask = new Uint8Array(width * height); for (const p of r.pixels) mask[p] = 1;
    return { label: `部件 ${i+1}`, source: `geometry-${i+1}`, score: 1, box_xyxy: r.bbox, mask_pixels: r.area, mask, part: '其他' };
  });
  const state = voteParts(includeBackground?{...purified,transparent:true}:purified, detections, width, height,false,{colors:cc,foreground:foregroundCC});
  for (const [i, p] of state.parts.entries()) {
    p.part = p.label = `部件 ${i+1}`; p.semantic = false;
    p.semanticNotes = ['按前景连通面与黑线成组；没有语义识别，层序仅使用包含关系与 T 接点证据'];
  }
  return state;
}

export function geometricLayers(state: PartState, labels: Int16Array, width: number, height: number): LayerOrder {
  // 复用原型 T 接点测量，丢弃其解剖先验关系；等距归属保持几何稳定顺序。
  const owners = state.owners;
  let evidence: LayerEvidence[] = [];
  // T 接点必须有两个不同的所有者；单件的测量必为空，不必细化整幅厚黑区域。
  if(state.parts.length>1){const saved=owners.slice();evidence=inferLayers(state,labels,width,height).evidence??[];owners.set(saved);}
  const relations: LayerRelation[] = [];
  const background=state.pureGeometry?state.parts.find(p=>p.part==='背景'&&p.detection?.source==='geometry-1'):undefined;
  if(background)for(const p of state.parts)if(p!==background)relations.push({lower:background.id,upper:p.id,confidence:1,basis:'几何背景',evidence:[]});
  const contours = new Map<string,Point[][]>();
  // 仅可能包含另一部件的框才需要轮廓；沿用原始轮廓与逐点判定，不用框替代判定。
  const contoursFor = (p: Part): Point[][] => {
    const cached=contours.get(p.id);if(cached)return cached;
    // 归属仅有0/1；一次顺序写入两份缓冲，跳过不消费的背景连通块。
    const mask=new Uint8Array(owners.length),coverage=new Float32Array(owners.length);
    for(let i=0;i<owners.length;i++)if(owners[i]===p.index){mask[i]=1;coverage[i]=1;}
    const cc=components(mask,width,height,0);
    const loops=cc.regions.filter(r=>r.color===1).flatMap(r=>extractContours(r,cc.ids,mask,[null,coverage],width,height));
    contours.set(p.id,loops);return loops;
  };
  const parentArea = new Map<string,number>();
  for (const a of state.parts) for (const b of state.parts) if (a !== b) {
    const x = a.detection?.box, y = b.detection?.box;
    if (!x || !y || x[0] > y[0] || x[1] > y[1] || x[2] < y[2] || x[3] < y[3] || (x[2]-x[0])*(x[3]-x[1]) <= (y[2]-y[0])*(y[3]-y[1]))continue;
    const child=contoursFor(b),outer=contoursFor(a);
    if (child.length>0 && outer.some(loop=>child.every(c=>c.every(point=>inside(point,loop))))) {
      const area=(x[2]-x[0])*(x[3]-x[1]);
      if(area<(parentArea.get(b.id)??Infinity)){b.parentId=a.id;parentArea.set(b.id,area);}
      relations.push({ lower: a.id, upper: b.id, confidence: .5, basis: '几何包含', evidence: [] });
    }
  }
  for (const e of evidence) relations.push({ lower: e.stemPart, upper: e.barPart, confidence: e.confidence, basis: 'T 接点（几何推断）', evidence: [e] });
  const order = orderParts(state.parts, relations,!!state.pureGeometry), z = new Map(order.ordered.map(p => [p.index, p.z]));
  for (const [i,a,b] of state.ties) if (state.owners[i] === a || state.owners[i] === b) state.owners[i] = (z.get(a)! ?? 0) > (z.get(b)! ?? 0) ? a : b;
  return { ...order, evidence };
}
