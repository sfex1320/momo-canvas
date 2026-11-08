/** 从本机 P1/P2c 原型移植；数学公式、阈值与遍历顺序保持不变。 */
import type { Point, NumericArray, Purified, GraphPath, Stroke, StrokeDetail, Part, PartState, LayerOrder, DrawingGeometry, DrawingSource, DrawingPart } from './types';
import {rgbToLab,components,extractContours,distanceTransform,skeletonize,skeletonGraph} from './raster';
import {signedArea,dist,inside} from './baseGeometry';
import {continueStrokes,strokePaintOrder,calibrateWidth} from './strokes';
import {fitPath} from './geometry';
import {separateLaces,compoundPath} from './laces';
import {laceCorrectionNote} from './corrections';
import type {ResolvedCorrection} from './corrections';
import {fitInteriorPaint,fitAlphaPaint} from './interiorPaint';
import {simplificationParameters} from './simplification';
import {gradientRgb} from './gradientPaint';
import {splitPaint,stackPaints,type SvgPaint} from './svgObjects';

/** 在拟合前删冗余内环与孤岛，后续调节点数、手动编辑和保存共用真实剩余路径。 */
function stackGeometries(geometries:DrawingGeometry[]):DrawingGeometry[] {
  const paths=geometries.map(g=>`M${g.points.map(p=>p.join(',')).join('L')}Z`),groups=new Map<string,SvgPaint>();
  geometries.forEach((g,i)=>{const key=g.role+g.color+JSON.stringify(g.gradient??null),paint=groups.get(key);if(paint)paint.d+=' '+paths[i];else groups.set(key,{d:paths[i],fill:g.color,stroke:'none',width:0,gradient:g.gradient,role:g.role});});
  const paints=stackPaints([...groups.values()].flatMap(splitPaint));
  const used=new Set<number>();
  return paints.flatMap(p=>(p.d.match(/M[^M]*/g)??[]).map(d=>{
    const i=geometries.findIndex((g,i)=>!used.has(i)&&paths[i]===d.trim()&&g.color===p.fill&&JSON.stringify(g.gradient)===JSON.stringify(p.gradient));
    if(i<0)throw Error('叠放轮廓与原始填色不一致');used.add(i);return geometries[i];
  }));
}

const median=(a: number[])=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)]||1;
export function bboxOf(mask: NumericArray,w: number,h: number) {
  let x0=w,y0=h,x1=0,y1=0;for(let i=0;i<mask.length;i++)if(mask[i]){const x=i%w,y=Math.floor(i/w);x0=Math.min(x0,x);x1=Math.max(x1,x+1);y0=Math.min(y0,y);y1=Math.max(y1,y+1);}return [x0,y0,x1,y1];
}
function outlines(mask: Uint8Array,coverage: Float32Array,w: number,h: number): Point[][] {
  const cc=components(mask,w,h,0),loops=[];
  for(const r of cc.regions)if(r.color===1&&r.area>=2)for(const c of extractContours(r,cc.ids,mask,[null,coverage],w,h))if(Math.abs(signedArea(c))>.3)loops.push(c);
  return loops;
}
export function strokeSources(ink: Uint8Array,partMask: Uint8Array,w: number,h: number,{lace=false}={}): StrokeDetail {
  const [x0,y0,x1,y1]=bboxOf(partMask,w,h),left=Math.max(0,x0-3),top=Math.max(0,y0-3),rw=Math.min(w,x1+3)-left,rh=Math.min(h,y1+3)-top;
  if(rw<2||rh<2)return {strokes:[],crossings:[],inkMask:new Uint8Array(w*h)};
  const local=new Uint8Array(rw*rh),solid=new Uint8Array(rw*rh);
  for(let y=0;y<rh;y++)for(let x=0;x<rw;x++){const i=(y+top)*w+x+left,j=y*rw+x;solid[j]=partMask[i];local[j]=ink[i]&&partMask[i]?1:0;}
  const widths=distanceTransform(local,rw,rh),interior=distanceTransform(solid,rw,rh),graph=skeletonGraph(skeletonize(local,rw,rh),rw,rh);
  const selected: (GraphPath & {width:number;startWidth:number;endWidth:number})[]=[];
  for(const p of graph.paths) {
    const ws=p.pixels.map(i=>Math.max(1,2*widths[i]-1)),width=median(ws),inside=p.pixels.filter(i=>interior[i]>Math.max(2.8,widths[i]*1.4)).length/(p.pixels.length||1),length=p.points.slice(1).reduce((s,q,i)=>s+dist(q,p.points[i]),0);
    if(length<(lace?2:3)||!lace&&inside<.55)continue;
    selected.push({...p,width,startWidth:ws[0],endWidth:ws[ws.length-1]!});
  }
  const paired=continueStrokes({...graph,paths:selected},{continuityEvidence:(c,strokes)=>{
    if(c.edgeIds.length!==3||c.pairs.length!==1||c.unpaired.length!==1)return null;
    const upperStroke=strokes.findIndex(s=>c.pairs[0].every(e=>s.edgeIds.includes(e)));
    return upperStroke>=0&&c.strokeIds.length===2?{upperStroke,note:'T 形黑像素骨架中，配对横笔连续、第三支终止；仅为黑线局部遮挡证据'}:null;
  }}),paint=strokePaintOrder(paired.strokes.length,paired.crossings),inkMask=new Uint8Array(w*h),selectedMask=new Uint8Array(rw*rh).fill(1);
  for(const p of selected)for(const i of p.pixels)selectedMask[i]=0;
  const ds=distanceTransform(selectedMask,rw,rh,false),maxWidth=median(selected.map(p=>p.width));
  for(let i=0;i<local.length;i++)if(local[i]&&(lace||ds[i]<=Math.max(3,maxWidth/2+1.2)&&interior[i]>1.1))inkMask[(Math.floor(i/rw)+top)*w+i%rw+left]=1;
  const strokes: Stroke[]=paint.order.map(i=>{const s=paired.strokes[i];
    const ws=s.pixels.map(p=>Math.max(1,2*widths[p]-1));
    const calibration=calibrateWidth(s.points,local,rw,rh,{maxWidth:Math.min(24,Math.max(8,median(ws)*2+2))});
    return {id:`stroke-${i+1}`,sourceStrokeIndex:i,role:lace?'shoelace':'detail',points:s.points.map(([x,y])=>[x+left,y+top]),closed:s.closed,edgeIds:s.edgeIds,width:calibration.width,startWidth:calibration.localWidths[0]||1,endWidth:calibration.localWidths[calibration.localWidths.length-1]!||1,calibration,widthPolicy:'中心线邻域像素 XOR 最小；变化>35%必须填充；非恒宽残差同样保留原始两侧轮廓',sourcePixelCount:s.pixels.length};
  });
  const crossings=paired.crossings.map(c=>({...c,position:c.position?.map((v,i)=>v+(i?top:left)),orderConflicts:paint.rejected.filter(r=>r.node===c.node)}));
  return {strokes,crossings,inkMask};
}
/** 单次归属扫描生成只读掩码；仅在归属校对和鞋带推断结束后创建。 */
export function partMasks(state: PartState,parts=state.parts): Map<number,Uint8Array> {
  const masks=new Map(parts.map(p=>[p.index,new Uint8Array(state.owners.length)])),lookup: Uint8Array[]=[];
  for(const [index,mask] of masks)lookup[index]=mask;
  for(let i=0;i<state.owners.length;i++){const mask=lookup[state.owners[i]];if(mask)mask[i]=1;}
  return masks;
}
export function buildDrawingSources(purified: Purified,state: PartState,layers: LayerOrder,w: number,h: number,masks=partMasks(state,layers.ordered),layering?:'cutout'|'stacked'): DrawingSource[] {
  const {labels,coverages,palette}=purified,sources: DrawingSource[]=[];
  let ink:Uint8Array|undefined;
  for(const part of layers.ordered) {
    const mask=masks.get(part.index)!,hasFaces=state.faces.some(f=>f.owner===part.index),bbox=bboxOf(mask,w,h),lace=!state.pureGeometry&&part.part==='鞋带';
    // 不能铺全黑剪影：它既把眼睛连入外轮廓，也会在色面收缩后伪造黑边。
    // 所有普通部件使用实际主色区域；鞋带保留已有逐根分离与隐藏补全。
    if(!lace){
      const geometries:DrawingGeometry[]=[],interior=distanceTransform(mask,w,h);
      // 有层间隐藏补全时保留白色材料底形，遮住下层推断；墨迹仍独立在最上层。
      // 不能用黑底形承担遮挡，否则又会把所有黑色元素连在一起。
      const materialBase=layering!=='stacked'&&!state.pureGeometry&&!!part.semantic&&state.parts.length>1;
      if(materialBase){
        const coverage=Float32Array.from(mask,v=>v?1:0);
        for(const points of outlines(mask,coverage,w,h))geometries.push({role:'base-face',color:palette[state.white].hex,points,closed:true,materialSide:materialSide(points,mask,w,h)});
      }
      if(purified.transparent){
        const counts=palette.map(()=>0);for(let i=0;i<mask.length;i++)if(mask[i]&&labels[i]>=0)counts[labels[i]]++;
        let boundary=0,whiteBoundary=0;
        for(let i=0;i<mask.length;i++)if(mask[i]&&interior[i]<=1){boundary++;if(labels[i]===state.white)whiteBoundary++;}
        // 白色包边的透明贴纸保留独立白色材料底形；覆盖率来自源Alpha，而非补黑。
        const whiteSticker=!!boundary&&whiteBoundary/boundary>.98;
        // 单一连续渐变场没有白色贴纸材料；均值色承托会在优化前就盖住整片真实色场。
        const continuousField=palette[0]?.continuousField,continuousOnly=!!continuousField&&palette.every(c=>c.gradient&&c.continuousField===continuousField);
        if(whiteSticker&&!materialBase&&!continuousOnly){
          const coverage=new Float32Array(w*h);
          for(const c of coverages)for(let i=0;i<coverage.length;i++)coverage[i]+=c[i];
          for(const points of outlines(mask,coverage,w,h))geometries.push({role:'base-face',color:palette[state.white].hex,points,closed:true,materialSide:materialSide(points,mask,w,h),description:'透明内区底色承托',preserveAlpha:true});
        }
        const color=counts.reduce((best,n,i)=>i!==state.black&&n>counts[best]?i:best,state.white);
        // 叠放只能从真实色区向上层的隐藏区域承托；整件内缩会包含下层可见的粗墨迹。
        // 后面的 stackGeometries 按实际填色填孔，不能另铺一张接近外轮廓的均值底面。
        if(layering!=='stacked'&&counts.filter(n=>n>0).length>1&&color!==state.black&&(!(materialBase||whiteSticker)||color!==state.white)){
          const inner=Uint8Array.from(mask,(v,i)=>v&&interior[i]>=1.5&&(color===state.white||labels[i]!==state.white)?1:0),coverage=Float32Array.from(inner);
          for(const points of outlines(inner,coverage,w,h)){
            const clearance=points.reduce((n,[x,y])=>Math.min(n,interior[Math.min(h-1,Math.max(0,Math.floor(y)))*w+Math.min(w-1,Math.max(0,Math.floor(x)))]),Infinity);
            geometries.push({role:'base-face',color:palette[color].hex,...(palette[color].gradient?{gradient:palette[color].gradient}:{}),points,closed:true,materialSide:materialSide(points,inner,w,h),underlayMax:Math.min(3,Math.max(.26,clearance-1.5)),description:'透明内区底色承托'});
          }
        }
      }
      // 白底形在最底，彩色在中间，实际存在的墨迹在最上；没有自动描边。
      const colors=[state.white,...palette.map((_,i)=>i).filter(i=>i!==state.white&&i!==state.black),state.black];
      for(const color of [...new Set(colors)]){
        const material=new Uint8Array(mask.length),coverage=new Float32Array(w*h);
        // TypedArray.from 的逐像素回调会创建中间列表；这里只需按原索引填 0/1。
        for(let i=0;i<mask.length;i++)if(mask[i]&&labels[i]===color)material[i]=1;
        // 像素归属线不是可见墨迹边缘；同色黑线跨部件时仅在原黑像素内搭接2px。
        // 否则两条独立抗锯齿边会在黑线内部透底，造成核心漏黑。
        if(color===state.black&&state.parts.length>1)for(let step=0;step<2;step++){
          const added:number[]=[];
          for(let i=0;i<material.length;i++)if(!material[i]&&labels[i]===state.black&&state.owners[i]>=0){const x=i%w,y=Math.floor(i/w);if(x>0&&material[i-1]||x<w-1&&material[i+1]||y>0&&material[i-w]||y<h-1&&material[i+w])added.push(i);}
          for(const i of added)material[i]=1;
        }
        for(let i=0;i<material.length;i++)coverage[i]=material[i]?Math.max(.500001,coverages[color][i]):mask[i]||state.owners[i]<0?Math.min(.499999,coverages[color][i]):0;
        const loops=outlines(material,coverage,w,h),backgroundUnderlay=state.pureGeometry&&part.part==='背景'&&part.detection?.source==='geometry-1'&&layering==='stacked';
        // 独立背景层的封闭孔洞由上层前景遮住；叠放可省去内环，挖空仍保留全部原轮廓。
        for(const points of backgroundUnderlay?loops.filter(loop=>!loops.some(outer=>outer!==loop&&Math.abs(signedArea(outer))>Math.abs(signedArea(loop))&&inside(loop[0],outer))):loops){
          // 几何背景已经承托的同场渐变小岛无需重复绘制；不同色与视觉部件始终保留。
          const base=state.pureGeometry&&layering==='stacked'&&palette[color].gradient?sources.find(s=>s.part==='背景'&&s.detection?.source==='geometry-1'):undefined;
          if(base?.geometries.some(g=>g.gradient&&points.every(([x,y])=>{if(!inside([x,y],g.points))return false;const a=rgbToLab(gradientRgb(g.gradient!,x,y)),b=rgbToLab(gradientRgb(palette[color].gradient!,x,y));return Math.hypot(...a.map((v,i)=>v-b[i]))<=4.5;})))continue;
          // 透明外缘的填色也可能盖出白底形；同样使用原尺寸安全边界，不能只保护最底层。
          const preserveAlpha=!!purified.transparent&&points.some(([px,py])=>{const x=Math.floor(px),y=Math.floor(py);for(let yy=Math.max(0,y-1);yy<=Math.min(h-1,y+1);yy++)for(let xx=Math.max(0,x-1);xx<=Math.min(w-1,x+1);xx++)if(labels[yy*w+xx]<0)return true;return false;});
          geometries.push({role:color===state.black?'silhouette':'face',color:palette[color].hex,...(palette[color].gradient?{gradient:palette[color].gradient}:{}),points,closed:true,materialSide:materialSide(points,material,w,h),...(preserveAlpha?{preserveAlpha:true,...(color!==state.black&&geometries.some(g=>g.preserveAlpha&&g.role==='base-face')?{alphaInset:.2}:{})}:{}),description:color===state.black?'原像素墨迹':points.every(([x,y])=>interior[Math.min(h-1,Math.max(0,Math.floor(y)))*w+Math.min(w-1,Math.max(0,Math.floor(x)))]>1.5)?'内部填色交界':'原像素填色'});
        }
      }
      if(geometries.some(g=>g.role==='base-face'&&g.preserveAlpha)){
        // 白底形已承担内部白色；重复白色外缘只补Alpha，彩色承托随后覆盖其内部。
        // 因此无需再把黄色孔洞和白色小岛重复铺进白色层，独立透明孔洞仍由外缘保留。
        const redundant=geometries.filter(g=>g.role==='face'&&g.color===palette[state.white].hex&&!g.preserveAlpha);
        const hidden=geometries.filter(g=>g.role==='base-face'&&!g.preserveAlpha);
        const ordered=geometries.filter(g=>!redundant.includes(g)&&!hidden.includes(g));let index=-1;ordered.forEach((g,i)=>{if(g.preserveAlpha)index=i;});
        ordered.splice(index+1,0,...hidden);geometries.splice(0,geometries.length,...ordered);
      }
      sources.push({...part,...(layering==='stacked'?{layering}:{}),bbox,geometries:layering==='stacked'?stackGeometries(geometries):geometries,laceEntries:[],laceColor:palette[state.black].hex,crossings:[],strokeCalibrations:[],hasFaces});
      continue;
    }
    ink??=Uint8Array.from(labels,c=>c===state.black?1:0);
    const detail=hasFaces||lace?strokeSources(ink,mask,w,h,{lace}):{strokes:[],crossings:[],inkMask:new Uint8Array(w*h)};
    const silhouetteCoverage=new Float32Array(w*h);
    for(let i=0;i<mask.length;i++)silhouetteCoverage[i]=mask[i]?(labels[i]===state.black?Math.max(.500001,coverages[state.black][i]):1):state.owners[i]<0?Math.min(.499999,coverages[state.black][i]):0;
    const geometries: DrawingGeometry[]=[];
    if(!lace)for(const points of outlines(mask,silhouetteCoverage,w,h))geometries.push({role:'silhouette',color:palette[state.black].hex,points,closed:true});
    // 保留真实面，不再将黑线补白。变宽笔触以两侧轮廓闭合，置于面之上。
    const faceLabels=new Int16Array(w*h).fill(-1),faceCoverage=new Float32Array(w*h),byColor=new Map<number,boolean>();
    for(const f of state.faces.filter(f=>f.owner===part.index))for(const i of f.pixels){faceLabels[i]=f.color;faceCoverage[i]=coverages[f.color][i];}
    for(const f of state.faces.filter(f=>f.owner===part.index))byColor.set(f.color,true);
    for(const color of byColor.keys()) {
      const m=Uint8Array.from(faceLabels,c=>c===color?1:0),coverage=new Float32Array(w*h);
      for(let i=0;i<m.length;i++)coverage[i]=m[i]?Math.max(.500001,faceCoverage[i]):labels[i]===state.black?Math.min(.499999,coverages[color][i]):0;
      for(const points of outlines(m,coverage,w,h))geometries.push({role:'face',color:palette[color].hex,...(palette[color].gradient?{gradient:palette[color].gradient}:{}),points,closed:true});
    }
    const inkCoverage=new Float32Array(w*h);
    for(let i=0;i<w*h;i++)inkCoverage[i]=detail.inkMask[i]?Math.max(.500001,coverages[state.black][i]):ink[i]?0:Math.min(.499999,coverages[state.black][i]);
    // 接点相连的笔画共用闭合笔触，避免逐根分割产生人工白缝；配对/上下关系仍逐根保留。
    let laceEntries: DrawingSource["laceEntries"]=[];
    if(lace) {
      const separate=separateLaces(detail,detail.inkMask,w,h);detail.crossings=separate.crossings;
      laceEntries=separate.entries.map(e=>({...e,mask:undefined,contours:outlines(e.mask,inkCoverage,w,h).map(points=>({points,materialSide:materialSide(points,e.mask,w,h)}))}));
    } else for(const points of outlines(detail.inkMask,inkCoverage,w,h))geometries.push({role:'detail',color:palette[state.black].hex,points,closed:true,paintMode:'filled',description:'笔触（填充式）',sourceStrokeIndices:detail.strokes.map(s=>s.sourceStrokeIndex)});
    // 同部件同色的面复用同一只读二值数组，消除逐轮廓重复扫描全图；像素归属不变。
    const materialMasks=new Map<string,Uint8Array>();
    for(const source of geometries) {
      if(source.role==='face'&&!materialMasks.has(source.color))materialMasks.set(source.color,Uint8Array.from(faceLabels,c=>palette[c]?.hex===source.color?1:0));
      const m=source.role==='face'?materialMasks.get(source.color)!:source.role==='silhouette'?mask:detail.inkMask;
      source.materialSide=materialSide(source.points,m,w,h);
    }
    sources.push({...part,bbox,geometries,laceEntries,laceColor:palette[state.black].hex,crossings:detail.crossings,strokeCalibrations:detail.strokes.map(({points,...s})=>s),hasFaces});
  }
  return sources;
}

export function inferMissingLaces(state: PartState,labels: Int16Array,w: number,h: number,corrections: ResolvedCorrection[]=[]) {
  const ink=Uint8Array.from(labels,c=>c===state.black?1:0);
  for(const shoe of [...state.parts].filter(p=>p.part==='鞋')) {
    const mask=Uint8Array.from(state.owners,c=>c===shoe.index?1:0),box=bboxOf(mask,w,h);
    const correction=corrections.find((c): c is Extract<ResolvedCorrection,{kind:'laceRegion'}>=>c.kind==='laceRegion'&&c.shoe===shoe),localBox=correction?.box;
    const detected=state.parts.filter(p=>p.part==='鞋带'&&p.detection&&p.detection.box[0]>=box[0]-5&&p.detection.box[2]<=box[2]+5&&p.detection.box[1]>=box[1]-5&&p.detection.box[3]<=box[3]+5);
    if(detected.length){if(correction)for(const p of detected)p.semanticNotes.push(laceCorrectionNote(correction)+'；已有独立检测，不执行缺失鞋带推断');continue;}
    const candidates=strokeSources(ink,mask,w,h).strokes.filter(s=>s.width<=5.5&&s.points.length>=4&&s.points.reduce((sum,p)=>sum+p[1],0)/s.points.length<box[1]+(box[3]-box[1])*.6);
    if(!candidates.length){shoe.semanticNotes.push('鞋带掩码缺失，几何细线候选为空；未虚构鞋带');continue;}
    const seeds=new Uint8Array(w*h).fill(1);for(const s of candidates)for(const [x,y] of s.points){const xx=Math.floor(x),yy=Math.floor(y);if(xx>=0&&yy>=0&&xx<w&&yy<h)seeds[yy*w+xx]=0;}
    const ds=distanceTransform(seeds,w,h,false),radius=median(candidates.map(s=>s.width))/2+1,idx=state.allParts.length;
    const p: Part={id:`part-shoelace-inferred-${shoe.id}`,index:idx,part:'鞋带',label:'inferred-shoe-thin-lines',detection:null,semanticNotes:['推断：无独立鞋带掩码，采用鞋内上部的细黑线；可能含鞋面接缝，不保证一条黑轮廓等于一根完整白色鞋带'],parentShoe:shoe.id,pixels:0};
    if(correction)p.semanticNotes.push(laceCorrectionNote(correction));
    for(let i=0;i<mask.length;i++)if(mask[i]&&ink[i]&&ds[i]<=radius&&(!localBox||i%w>=localBox[0]&&i%w<localBox[2]&&Math.floor(i/w)>=localBox[1]&&Math.floor(i/w)<localBox[3])){state.owners[i]=idx;p.pixels!++;}
    if(p.pixels){state.parts.push(p);state.allParts.push(p);}
  }
  const shoes=state.parts.filter(p=>p.part==='鞋');
  for(const lace of state.parts.filter(p=>p.part==='鞋带'))if(!lace.parentShoe) {
    const box=bboxOf(Uint8Array.from(state.owners,c=>c===lace.index?1:0),w,h),center=[(box[0]+box[2])/2,(box[1]+box[3])/2];
    lace.parentShoe=shoes.map(shoe=>{const b=bboxOf(Uint8Array.from(state.owners,c=>c===shoe.index?1:0),w,h);return {shoe,d:dist(center,[(b[0]+b[2])/2,(b[1]+b[3])/2])};}).sort((a,b)=>a.d-b.d)[0]?.shoe.id;
  }
}
export function fitDrawing(sources: DrawingSource[],tolerance: number,smoothing?: number,distanceFor?: (points:Point[],side?:number)=>((p:Point)=>number),onContour?:()=>void): DrawingPart[] {
  return sources.map(part=>{const {hasAlphaBase:_,layering:__,...partData}=part;return {...partData,paths:[...part.geometries.map((source,i)=>{
    const {points,...rest}=source;
    if(source.preserveAlpha){onContour?.();return {...rest,id:`${part.id}-${source.role}-${i+1}`,...(source.alphaInset?fitAlphaPaint(points,source.materialSide,source.alphaInset,{tolerance,smoothing:smoothing??50}):fitInteriorPaint(points,source.materialSide,{tolerance,smoothing:smoothing??50,maxTolerance:undefined}))};}
    if(source.description==='透明内区底色承托'){onContour?.();return {...rest,id:`${part.id}-${source.role}-${i+1}`,...fitInteriorPaint(points,source.materialSide,source.preserveAlpha?undefined:{tolerance,smoothing:smoothing??50,maxTolerance:source.underlayMax})};}
    // 内部色面向交界搭接0.2px，减少两条抗锯齿边透底；外部 Alpha 边界仍沿用原偏置。
    const sticker=part.hasAlphaBase??part.geometries.some(g=>g.role==='base-face'&&g.preserveAlpha);
    // 叠放下面已有完整承托，顶面沿原色区边界拟合，不再为挖空接缝向可见墨迹外扩。
    const biases=part.layering==='stacked'&&source.role==='face'?[0]:source.description==='内部填色交界'?[-.2]:source.description==='原像素墨迹'?[sticker?.03:.08]:part.part==='手'&&source.role==='silhouette'?[Math.min(.25,tolerance*.5),Math.max(0,(tolerance-.3)/2)]:[.08];
    // 标准档1映射为0.4px，调节全程沿用同一层级；不因默认参数跳回另一套高点数解。
    const profile=simplificationParameters(tolerance,points,smoothing);
    const fitTolerance=sticker&&source.role==='face'?(tolerance<=1?.22+1.78*(tolerance-.3)/.7:2+profile.s*1.5):profile.tolerance;
    const candidates=[...new Set(biases)].map(bias=>fitPath(points,source.closed,{...profile,tolerance:fitTolerance,smoothingSigma:Math.sqrt(profile.s)*profile.smoothingSigma,additiveSmoothing:true,bias,sidePolicy:source.role==='face'||source.role==='base-face'?'face':'silhouette',materialSide:source.materialSide,smoothing,signedDistance:distanceFor?.(points,source.materialSide),strategy:'adaptive',symmetricLimit:sticker?3:.5+profile.s}));
    candidates.sort((a,b)=>a.anchors.length-b.anchors.length||a.deviation.mean-b.deviation.mean);
    onContour?.();return {...rest,id:`${part.id}-${source.role}-${i+1}`,...candidates[0]};
  }),...(part.laceEntries||[]).map(e=>{
    const id=`${part.id}-lace-${e.index}`,indices=part.laceEntries.map(e=>e.stroke.sourceStrokeIndex),relations=part.crossings.filter(c=>c.strokeIds.includes(e.stroke.sourceStrokeIndex)),over=new Set<string>(),under=new Set<string>();
    for(const c of relations)for(const i of c.strokeIds.filter(i=>i!==e.stroke.sourceStrokeIndex)) {
      const other=`${part.id}-lace-${indices.indexOf(i)+1}`;
      if(c.upperStroke===e.stroke.sourceStrokeIndex)over.add(other);else if(c.upperStroke===i)under.add(other);
    }
    const fitted=e.contours.map(c=>{const fit=fitPath(c.points,true,{tolerance,bias:.08,sidePolicy:'silhouette',materialSide:c.materialSide,smoothing,signedDistance:distanceFor?.(c.points,c.materialSide)});onContour?.();return fit;});
    if(!fitted.length)throw Error(`${id} 无填充轮廓`);
    return compoundPath(fitted,{id,role:'lace',laceIndex:e.index,color:part.laceColor,paintMode:'filled',description:'逐根独立可变宽填充笔触',sourceStrokeIndices:[e.stroke.sourceStrokeIndex],width:e.stroke.width,startWidth:e.stroke.startWidth,endWidth:e.stroke.endWidth,calibration:e.stroke.calibration,centerline:e.centerline,start:e.centerline[0],end:e.centerline[e.centerline.length-1]!,hiddenExtensions:e.hiddenExtensions,over:[...over],under:[...under]});
  })],geometries:undefined,laceEntries:undefined};});
}

function materialSide(points: Point[],mask: Uint8Array,w: number,h: number) {
  let vote=0;
  const value=(x: number,y: number)=>x>=0&&y>=0&&x<w&&y<h?mask[Math.floor(y)*w+Math.floor(x)]:0;
  for(let i=0;i<points.length;i++){const a=points[i],b=points[(i+1)%points.length],dx=b[0]-a[0],dy=b[1]-a[1],l=Math.hypot(dx,dy);if(l<.1)continue;const x=(a[0]+b[0])/2,y=(a[1]+b[1])/2;vote+=value(x-dy/l*.7,y+dx/l*.7)-value(x+dy/l*.7,y-dx/l*.7);}
  return Math.sign(vote)||Math.sign(signedArea(points))||1;
}
