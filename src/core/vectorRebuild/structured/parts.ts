/** 从本机 P1/P2c 原型移植；数学公式、阈值与遍历顺序保持不变。 */
import type { Purified, Detection, SuppressedDetection, Part, Face, PartState, LayerEvidence, LayerRelation, LayerOrder, Components } from './types';
import {components,distanceTransform,skeletonize,skeletonGraph} from './raster';
import {pairTangents} from './strokes';
import {sub,unit,dot,dist} from './baseGeometry';

export const english: Record<string,string>={'手':'hand','手臂':'arm','腿':'leg','袜子':'sock','鞋':'shoe','鞋带':'shoelace','文字':'text','感叹/装饰':'decoration','主体':'body','其他':'other'};
export const priors: Record<string,number>={'主体':0,'其他':0,'腿':1,'手臂':2,'袜子':3,'手':4,'鞋':5,'鞋带':6,'文字':7,'感叹/装饰':8};
export function validTJunction(branchRadii: number[],nodeRadius: number) {
  return branchRadii.every(r=>r<=4.5)&&nodeRadius<=6&&Math.max(...branchRadii)/Math.max(1,Math.min(...branchRadii))<=2.5;
}
export function normalizeLabel(label: string) {
  const s=label.toLowerCase();
  if(/shoelace|shoe lace/.test(s))return '鞋带';
  if(/shoe|sneaker|sole/.test(s))return '鞋';
  if(/sock/.test(s))return '袜子';
  if(/finger|hand|glove/.test(s))return '手';
  if(/arm/.test(s))return '手臂';
  if(/leg/.test(s))return '腿';
  if(/text|letter/.test(s))return '文字';
  if(/exclamation|megaphone|decoration/.test(s))return '感叹/装饰';
  if(/body|stripe|block/.test(s))return '主体';
  return '其他';
}
const area=(b: number[])=>Math.max(0,b[2]-b[0])*Math.max(0,b[3]-b[1]);
function overlap(a: number[],b: number[]){return Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1]));}
export function mergeDetections(input: Detection[],{score=.3,nms=.55}={}) {
  const sorted=input.filter(d=>d.score>=score).map(d=>{
    let part=normalizeLabel(d.label),semanticNote=d.semanticNote;
    if(/^stripes?$/.test(d.label.toLowerCase())) {
      const shoe=input.find(p=>/shoe|sneaker|sole/.test(p.label)&&overlap(d.box_xyxy,p.box_xyxy)/Math.max(1,area(d.box_xyxy))>.9);
      const leg=input.find(p=>/leg/.test(p.label)&&overlap(d.box_xyxy,p.box_xyxy)/Math.max(1,area(d.box_xyxy))>.85&&area(d.box_xyxy)<area(p.box_xyxy)*.25);
      if(shoe||leg){part=shoe?'鞋':'袜子';semanticNote=`泛称 stripe 与${shoe?'鞋':'腿'}框重叠，归并为${part}；几何位置推断`;} 
    }
    return {...d,part,semanticNote};
  }).sort((a,b)=>b.score-a.score||area(a.box_xyxy)-area(b.box_xyxy)),detections: Detection[]=[],suppressed: SuppressedDetection[]=[];
  for(const d of sorted) {
    const hit=detections.find(p=>p.part===d.part&&overlap(p.box_xyxy,d.box_xyxy)/(area(p.box_xyxy)+area(d.box_xyxy)-overlap(p.box_xyxy,d.box_xyxy)||1)>nms);
    if(hit){suppressed.push({label:d.label,source:d.source,reason:'同归一标签框 NMS',kept:hit.source});continue;}
    detections.push(d);
  }
  for(const d of detections.filter(d=>d.part==='感叹/装饰')) {
    const t=detections.find(t=>t.part==='文字'&&overlap(d.box_xyxy,t.box_xyxy)/(area(d.box_xyxy)||1)>.85&&(d.mask_pixels||area(d.box_xyxy))<(t.mask_pixels||area(t.box_xyxy))*.5);
    if(t){d.part='文字';d.mergeInto=t.source;d.semanticNote='文字框内的小感叹号检测并入文字；不认定为真实标点';}
  }
  // 总文字框内的 letter 子检测共享一个文字组，保留逐字来源，避免人为切碎白面。
  for(const d of detections.filter(d=>d.part==='文字'&&!d.mergeInto)) {
    const parent=detections.filter(p=>p!==d&&p.part==='文字'&&!p.mergeInto&&area(p.box_xyxy)>area(d.box_xyxy)*1.5&&overlap(d.box_xyxy,p.box_xyxy)/Math.max(1,area(d.box_xyxy))>.85).sort((a,b)=>area(b.box_xyxy)-area(a.box_xyxy))[0];
    if(parent)d.mergeInto=parent.source;
  }
  return {detections,suppressed};
}
export function decideOrder(a: Pick<Part,"id"|"part">,b: Pick<Part,"id"|"part">,evidence: LayerEvidence[]=[]): LayerRelation {
  // 中轴分支的直角/直线分数不能证明材料轮廓在此终止。只有已复核的轮廓遮挡证据可推翻先验。
  const valid=evidence.filter(e=>e.confidence>=.95&&e.contourOcclusionConfirmed===true&&e.position?.every(Number.isFinite)&&((e.stemPart===a.id&&e.barPart===b.id)||(e.stemPart===b.id&&e.barPart===a.id)));
  const votes=new Map<string,number>();for(const e of valid)votes.set(e.barPart,(votes.get(e.barPart)!||0)+e.confidence);
  if(votes.size){const [upper,confidence]=[...votes].sort((a,b)=>b[1]-a[1])[0];return {lower:upper===a.id?b.id:a.id,upper,basis:'T 接点',confidence:Math.min(.99,confidence),evidence:valid};}
  const upper=(priors[a.part]??0)>(priors[b.part]??0)?a.id:(priors[a.part]??0)<(priors[b.part]??0)?b.id:[a.id,b.id].sort()[[a.id,b.id].sort().length-1]!;
  return {lower:upper===a.id?b.id:a.id,upper,basis:'先验',confidence:.4,evidence:[],rule:'主体 < 手臂 < 手；腿 < 袜子 < 鞋 < 鞋带；文字和装饰最上；同类按稳定 ID'};
}
export function orderParts<T extends Pick<Part,"id"|"part">>(parts: T[],relations: LayerRelation[],pureGeometry=false): {ordered:(T & {z:number})[];accepted:LayerRelation[];rejected:LayerRelation[]} {
  const children=new Map(parts.map(p=>[p.id,new Set<string>()])),accepted: LayerRelation[]=[],rejected: LayerRelation[]=[];
  const reaches=(a: string,b: string,seen=new Set<string>()): boolean=>a===b||!seen.has(a)&&(seen.add(a),[...(children.get(a)!||[])].some(c=>reaches(c,b,seen)));
  for(const r of [...relations].sort((a,b)=>(b.confidence||0)-(a.confidence||0))) {
    if(!children.has(r.lower)||!children.has(r.upper))throw Error('层序关系引用不存在的部件');
    if(reaches(r.upper,r.lower)){rejected.push({...r,rejectedReason:'产生遮挡循环，较弱关系未采纳'});continue;}
    children.get(r.lower)!.add(r.upper);accepted.push(r);
  }
  const remaining=new Set(parts.map(p=>p.id)),ordered: (T & {z:number})[]=[];
  while(remaining.size) {
    const ready=parts.filter(p=>remaining.has(p.id)&&!parts.some(q=>remaining.has(q.id)&&children.get(q.id)!.has(p.id))).sort((a,b)=>(pureGeometry?0:(priors[a.part]??0)-(priors[b.part]??0))||a.id.localeCompare(b.id));
    if(!ready.length)throw Error('层序排序存在未处理循环');
    const p=ready[0];remaining.delete(p.id);ordered.push({...p,z:ordered.length+1});
  }
  return {ordered,accepted,rejected};
}
const adjacent=(i: number,w: number,h: number)=>{const x=i%w,y=Math.floor(i/w);return [x?i-1:-1,x<w-1?i+1:-1,y?i-w:-1,y<h-1?i+w:-1].filter(i=>i>=0);};
export function voteParts(purified: Pick<Purified,"labels"|"palette"|"transparent">,detections: Detection[],w: number,h: number, pureGeometry=false,connected?:{colors:Components;foreground:Components}): PartState {
  const {labels,palette}=purified,N=w*h,black=palette.reduce((a,b,i)=>palette[a].rgb.reduce((a,b)=>a+b)>b.rgb.reduce((a,b)=>a+b)?i:a,0),white=palette.reduce((a,b,i)=>palette[a].rgb.reduce((a,b)=>a+b)<b.rgb.reduce((a,b)=>a+b)?i:a,0);
  const transparent=purified.transparent??labels.includes(-1);
  const cc=connected?.colors??components(labels,w,h),foregroundCount=N-labels.reduce((n,c)=>n+(c<0?1:0),0)-cc.regions.filter(r=>!transparent&&r.color===white&&(r.bbox[0]===0||r.bbox[1]===0||r.bbox[2]===w||r.bbox[3]===h)).reduce((s,r)=>s+r.area,0),fallbackOnlyMasks: string[]=[];
  if(pureGeometry)detections=[...detections].sort((a,b)=>a.mask_pixels-b.mask_pixels);
  detections=detections.map(d=>{const actual=d.mask.reduce((s,v)=>s+v,0),fallbackOnly=actual>foregroundCount*.3;if(fallbackOnly)fallbackOnlyMasks.push(d.source);return {...d,fallbackOnly};});
  const parts: Part[]=[],counts: Record<string,number>={},detToPart=new Map<string,number>();
  for(const d of detections) {
    if(d.mergeInto)continue;
    counts[d.part]=(counts[d.part]||0)+1;
    const p={id:pureGeometry?`part-${d.source.startsWith('vision-')?'vision':'geometry'}-${parts.length+1}`:`part-${english[d.part]}-${counts[d.part]}`,part:d.part,label:d.label,detection:{source:d.source,score:d.score,box:d.box_xyxy,area:d.mask_pixels},semanticNotes:d.semanticNote?[d.semanticNote]:[],index:parts.length};
    parts.push(p);detToPart.set(d.source,p.index);
  }
  for(const d of detections)if(d.mergeInto)detToPart.set(d.source,detToPart.get(d.mergeInto)!);
  const votes=new Int16Array(N).fill(-1),chosenArea=new Float64Array(N).fill(Infinity);
  const specific=(a: string,b: string)=>!pureGeometry&&(a==='手'&&b==='手臂'||a==='鞋带'&&['鞋','腿','袜子'].includes(b)||a==='鞋'&&['腿','袜子'].includes(b)||a==='袜子'&&b==='腿');
  for(const d of detections.filter(d=>!d.fallbackOnly)) {
    const id=detToPart.get(d.source)!;if(id===undefined)continue;
    for(let i=0;i<N;i++)if(d.mask[i]) {
      const old=votes[i];if(old<0||specific(d.part,parts[old].part)||!specific(parts[old].part,d.part)&&d.mask_pixels<chosenArea[i]){votes[i]=id;chosenArea[i]=d.mask_pixels;}
    }
  }
  // 大掩码仅填尚未投票处；没有具体语义时仍允许最低优先级兜底。
  for(const d of detections.filter(d=>d.fallbackOnly)) {
    const id=detToPart.get(d.source)!;if(id===undefined)continue;
    for(let i=0;i<N;i++)if(d.mask[i]&&votes[i]<0){votes[i]=id;chosenArea[i]=d.mask_pixels;}
  }
  const faces: Face[]=[],foreground=new Uint8Array(N),owners=new Int16Array(N).fill(-1),background=new Uint8Array(N);
  for(const r of cc.regions) {
    if(!transparent&&r.color===white&&(r.bbox[0]===0||r.bbox[1]===0||r.bbox[2]===w||r.bbox[3]===h)){for(const i of r.pixels)background[i]=1;continue;}
    for(const i of r.pixels)foreground[i]=1;
    if(r.color===black&&!pureGeometry)continue;
    const sums=new Map<number,number>();for(const i of r.pixels)if(votes[i]>=0)sums.set(votes[i],(sums.get(votes[i])!||0)+1);
    const rank=[...sums].filter(([id])=>{
      const part=parts[id],box=part.detection?.box;if(pureGeometry||!box||!['手','鞋带','鞋','袜子','手臂','腿'].includes(part.part))return true;
      const center=[(r.bbox[0]+r.bbox[2])/2,(r.bbox[1]+r.bbox[3])/2];return center[0]>=box[0]-3&&center[0]<=box[2]+3&&center[1]>=box[1]-3&&center[1]<=box[3]+3;
    }).sort((a,b)=>b[1]-a[1]);
    let owner=rank[0]?.[0];
    if(owner===undefined||rank[0][1]<Math.min(3,r.area*.1))owner=-1;
    faces.push({...r,owner,voteCounts:Object.fromEntries(sums),voteConfidence:(rank[0]?.[1]||0)/r.area});
  }
  // 未检测到的封闭面保留像素连通性，不凭空补 SAM 边界。
  const foregroundCC=connected?.foreground??components(foreground,w,h),fallback=new Map<number,number>(),textNeighbor=new Map<number,number>();
  for(const r of foregroundCC.regions)if(r.color===1) {
    const candidates=new Map<number,number>();for(const i of r.pixels)if(votes[i]>=0)candidates.set(votes[i],(candidates.get(votes[i])!||0)+1);
    const anatomy=[...candidates.keys()].some(id=>['手','手臂','腿','袜子','鞋','鞋带'].includes(parts[id].part));
    const text=[...candidates].filter(([id])=>parts[id].part==='文字').sort((a,b)=>b[1]-a[1])[0];
    if(!pureGeometry&&text&&!anatomy)textNeighbor.set(r.index,text[0]);
  }
  for(const face of faces.filter(f=>f.owner<0)) {
    const connected=foregroundCC.ids[face.firstPixel];let id=fallback.get(connected)!;
    if(textNeighbor.has(connected)){face.owner=textNeighbor.get(connected)!;continue;}
    if(id===undefined){id=parts.length;parts.push({id:`part-body-${(counts['主体']=(counts['主体']||0)+1)}`,part:'主体',label:'uncovered-face',index:id,detection:null,semanticNotes:['无掩码覆盖的像素闭合面；同一前景连通区的未归属面合为主体/其他，具体语义为推断']});fallback.set(connected,id);}
    face.owner=id;
  }
  // 无面黑块（实心手臂/腿等）只能由部件掩码投票提供内部种子，边界仍取原黑像素。
  const ink=new Uint8Array(N);for(let i=0;i<N;i++)if(labels[i]===black)ink[i]=1;
  const seeds: number[][]=parts.map(()=>[]),inkRadius=distanceTransform(ink,w,h);for(const f of faces)for(const i of f.pixels){owners[i]=f.owner;seeds[f.owner].push(i);}
  // 未检测的粗黑主体也必须有种子，否则整片黑网会被邻近的手臂/鞋面吞并。
  for(let i=0;i<N;i++)if(!pureGeometry&&labels[i]===black&&votes[i]<0&&inkRadius[i]>=2.5) {
    const connected=foregroundCC.ids[i];let id=fallback.get(connected)!;
    if(textNeighbor.has(connected)){seeds[textNeighbor.get(connected)!].push(i);continue;}
    if(id===undefined){id=parts.length;parts.push({id:`part-body-${(counts['主体']=(counts['主体']||0)+1)}`,part:'主体',label:'uncovered-black-body',index:id,detection:null,semanticNotes:['未覆盖的粗黑前景内部按前景连通区成为主体；不是独立语义识别结果']});seeds.push([]);fallback.set(connected,id);}
    seeds[id].push(i);
  }
  for(const p of parts)if(!seeds[p.index].length) {
    for(let i=0;i<N;i++)if(votes[i]===p.index&&labels[i]===black&&(p.part==='鞋带'||inkRadius[i]>=2.5))seeds[p.index].push(i);
    if(!pureGeometry&&seeds[p.index].length)p.semanticNotes.push('无白/蓝面；仅以黑色内距≥2.5px的实心内部作种子，避免 SAM 边缘抢占相邻细轮廓；鞋带细线例外');
  }
  // 精确欧氏距离。等距边界归先验上层；后续 T 接点排序后再解决同距像素。
  const nearest=new Float32Array(N).fill(Infinity),ties: number[][]=[];
  for(const p of parts)if(!pureGeometry&&seeds[p.index].length) {
    const m=new Uint8Array(N).fill(1);for(const i of seeds[p.index])m[i]=0;
    const ds=distanceTransform(m,w,h,false);
    for(let i=0;i<N;i++)if(labels[i]===black) {
      // 面的最近距离不是解剖范围证据；尤其不能让手的白面吸走几十像素外的主体条纹。
      if(p.part==='手'&&p.detection){const [x0,y0,x1,y1]=p.detection.box,x=i%w,y=Math.floor(i/w);if(x<x0-3||x>x1+3||y<y0-3||y>y1+3)continue;}
      if(ds[i]<nearest[i]-1e-5){nearest[i]=ds[i];owners[i]=p.index;}
      else if(Math.abs(ds[i]-nearest[i])<1e-5&&owners[i]!==p.index){ties.push([i,owners[i],p.index]);if(priors[p.part]>priors[parts[owners[i]]?.part])owners[i]=p.index;}
    }
  }
  // 孤立黑图无可用面时按连通区兜底；本三图仍有面，不会走此分支。
  for(const r of cc.regions.filter(r=>r.color===black))if(r.pixels.some(i=>owners[i]<0)) {
    const neighbors=new Map<number,number>();for(const i of r.pixels)for(const j of adjacent(i,w,h))if(owners[j]>=0)neighbors.set(owners[j],(neighbors.get(owners[j])!||0)+1);
    let owner=[...neighbors].sort((a,b)=>b[1]-a[1])[0]?.[0];
    if(owner===undefined){owner=parts.length;parts.push({id:`part-other-${owner}`,part:'其他',index:owner,label:'uncovered-black',detection:null,semanticNotes:['无覆盖的独立黑色连通区']});}
    for(const i of r.pixels)if(owners[i]<0)owners[i]=owner;
  }
  const bodies=parts.filter(p=>p.part==='主体');
  if(!pureGeometry&&bodies.length){const primary=bodies.find(p=>p.detection&&!fallbackOnlyMasks.includes(p.detection.source))||bodies[0],ids=new Set(bodies.map(p=>p.index));
    primary.subparts=bodies.map(p=>({id:p.id,label:p.label,detection:p.detection}));
    for(let i=0;i<N;i++){if(ids.has(owners[i]))owners[i]=primary.index;if(ids.has(votes[i]))votes[i]=primary.index;}
    for(const f of faces)if(ids.has(f.owner))f.owner=primary.index;
    for(const t of ties){if(ids.has(t[1]))t[1]=primary.index;if(ids.has(t[2]))t[2]=primary.index;}
  }
  const pixelCounts=parts.map(()=>0);for(const o of owners)if(o>=0)pixelCounts[o]++;
  const active=parts.filter(p=>pixelCounts[p.index]>0).map(p=>({...p,pixels:pixelCounts[p.index]}));
  const diagnosticsExtra={foregroundCount,fallbackOnlyMasks,bodyGroups:active.filter(p=>p.part==='主体').length};
  let maskPixelsWithoutVote=0,unassignedBlack=0;
  for(let i=0;i<N;i++){if(foreground[i]&&votes[i]<0)maskPixelsWithoutVote++;if(labels[i]===black&&owners[i]<0)unassignedBlack++;}
  return {...(pureGeometry?{pureGeometry:true}:{}),parts:active,allParts:parts,owners,votes,faces,foreground,background,black,white,ties,cc,diagnostics:{...diagnosticsExtra,maskPixelsWithoutVote,unassignedBlack,boundary:pureGeometry?'框只投票；最终按原图颜色连通面归属，小框优先，大框补空':'SAM 只投票；最终由主色连通面及其最近黑像素决定，不沿 SAM 边界描线'}};
}
export function inferLayers(state: PartState,labels: Int16Array,w: number,h: number): LayerOrder {
  const {parts,allParts,owners,black}=state,pairs=new Map<string,{a:number;b:number;boundaryPixels:number}>();
  for(let y=0;y<h;y++)for(let x=0;x<w;x++) {
    const i=y*w+x,a=owners[i];if(a<0)continue;
    for(const j of [x<w-1?i+1:-1,y<h-1?i+w:-1])if(j>=0&&owners[j]>=0&&owners[j]!==a){const b=owners[j],key=[a,b].sort((a,b)=>a-b).join(',');if(!pairs.has(key))pairs.set(key,{a,b,boundaryPixels:0});pairs.get(key)!.boundaryPixels++;}
  }
  const ink=Uint8Array.from(labels,c=>c===black?1:0),radius=distanceTransform(ink,w,h),graph=skeletonGraph(skeletonize(ink,w,h),w,h),evidence: LayerEvidence[]=[];
  for(const node of graph.nodes)if(node.type==='junction') {
    const incident=graph.paths.flatMap((p,id)=>(['from','to'] as const).filter(e=>p[e]===node.id).map(end=>({p,id,end})));if(incident.length!==3)continue;
    const branches=incident.map(({p,end})=>{const q=end==='from'?p.points:[...p.points].reverse();let j=1;while(j<q.length-1&&dist(q[0],q[j])<7)j++;const point=q[j],i=Math.max(0,Math.min(h-1,Math.floor(point[1])))*w+Math.max(0,Math.min(w-1,Math.floor(point[0])));return {owner:owners[i],direction:unit(sub(point,q[0])),length:dist(point,q[0]),radius:radius[i]};});
    const match=pairTangents(branches.map(b=>b.direction)),[u,v]=match.pairs[0],s=match.unpaired[0],a=branches[u],b=branches[v],stem=branches[s];
    const straight=-dot(a.direction,b.direction),right=1-Math.abs(dot(a.direction,stem.direction));
    const nodePixel=Math.floor(node.position[1])*w+Math.floor(node.position[0]);
    if(a.owner>=0&&a.owner===b.owner&&stem.owner>=0&&stem.owner!==a.owner&&straight>.92&&right>.65&&branches.every(b=>b.length>3)&&validTJunction(branches.map(b=>b.radius),radius[nodePixel]))evidence.push({position:node.position,barPart:allParts[a.owner].id,stemPart:allParts[stem.owner].id,confidence:Math.min(.98,(straight+right)/2),straightness:straight,perpendicularity:right,branchRadii:branches.map(b=>b.radius),note:'细描边骨架三分支：连续横笔两支同部件、竖笔异部件，排除粗黑块中轴；局部启发式，不是设计真值'});
  }
  // 非接触部件也必须满足全局先验，不能只在有邻接像素时建边。
  const relations: LayerRelation[]=[];
  for(let a=0;a<parts.length;a++)for(let b=a+1;b<parts.length;b++) {
    const key=[parts[a].index,parts[b].index].sort((a,b)=>a-b).join(',');
    relations.push({...decideOrder(parts[a],parts[b],evidence),boundaryPixels:pairs.get(key)!?.boundaryPixels||0});
  }
  const ordered=orderParts(parts,relations),z=new Map(ordered.ordered.map(p=>[p.index,p.z]));
  for(const [i,a,b] of state.ties)if(owners[i]===a||owners[i]===b)owners[i]=(z.get(a)!||0)>(z.get(b)!||0)?a:b;
  return {...ordered,evidence,graph};
}
