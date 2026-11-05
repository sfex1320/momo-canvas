/** P1/P2c遮挡补全；I3b仅让联结黑边/白芯沿用外轮廓容差，单侧限制与补全阈值保持。 */
import type { Point, Purified, DrawingPath, PartState, DrawingPart, OcclusionRecord, FitOptions } from './types';
import {components,extractContours,distanceTransform} from './raster';
import {signedArea} from './baseGeometry';
import {fitPath as fitOriginal} from './geometry';
import {compoundPath} from './laces';
import {partMasks} from './drawing';

function contours(mask: Uint8Array,w: number,h: number): Point[][] {
  const cc=components(mask,w,h,0),coverage=new Float32Array(mask),result=[];
  for(const r of cc.regions)if(r.color===1&&r.area>=3)for(const points of extractContours(r,cc.ids,mask,[null,coverage],w,h))if(Math.abs(signedArea(points))>.5)result.push(points);
  return result;
}
const desired=[['腿','袜子'],['袜子','鞋'],['手臂','手']];
export interface CompletionSource { partId: string; path: DrawingPath; contours: {points:Point[];options:FitOptions}[] }
export function completeOcclusion(parts: DrawingPart[],state: PartState,purified: Purified,w: number,h: number,masks=partMasks(state,parts),tolerance=1,capture?: (source:CompletionSource)=>void): OcclusionRecord[] {
  const inputs=new Map<import('./types').FitPath,{points:Point[];options:FitOptions}>();
  const fitPath=(points:Point[],closed:boolean,options:FitOptions)=>{const path=fitOriginal(points,closed,options);if(capture)inputs.set(path,{points,options});return path;};
  const compound=(fitted:import('./types').FitPath[],metadata:import('./types').DrawingPathMetadata,partId:string)=>{const path=compoundPath(fitted,metadata);capture?.({partId,path,contours:fitted.map(p=>inputs.get(p)!)});return path;};
  const records: OcclusionRecord[]=[];
  const outsideDistances=new Map<number,Float32Array>(),insideDistances=new Map<number,Float32Array>();
  const outside=(index: number)=>{
    if(!outsideDistances.has(index)){const source=masks.get(index)!,inverse=new Uint8Array(source.length);for(let i=0;i<inverse.length;i++)inverse[i]=source[i]?0:1;outsideDistances.set(index,distanceTransform(inverse,w,h,false));}
    return outsideDistances.get(index)!;
  };
  const inside=(index: number)=>{if(!insideDistances.has(index))insideDistances.set(index,distanceTransform(masks.get(index)!,w,h));return insideDistances.get(index)!;};
  const contactKey=(a: number,b: number)=>a<b?a+','+b:b+','+a;
  const contact=new Map<string,Point[]>();
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x,a=state.owners[i];for(let axis=0;axis<2;axis++){const j=axis===0?(x<w-1?i+1:-1):(y<h-1?i+w:-1);if(j>=0&&a>=0&&state.owners[j]>=0&&a!==state.owners[j]){const b=state.owners[j],key=contactKey(a,b);if(!contact.has(key))contact.set(key,[]);contact.get(key)!.push([x+.5,y+.5]);}}}
  for(const [lowerType,upperType] of desired)for(const upper of parts.filter(p=>p.part===upperType)) {
    const candidates=parts.filter(p=>p.part===lowerType).map(lower=>({lower,points:contact.get(contactKey(lower.index,upper.index))!||[]})).sort((a,b)=>b.points.length-a.points.length);
    const {lower,points}=candidates[0]||{};
    if(!points?.length){upper.semanticNotes.push(`未补全：缺少「${lowerType}」接触证据，保留当前可见几何，不虚构隐藏延伸`);continue;}
    const lowerMask=masks.get(lower.index)!,upperMask=masks.get(upper.index)!,union=new Uint8Array(w*h);
    for(let i=0;i<union.length;i++)union[i]=lowerMask[i]||upperMask[i]?1:0;
    const interior=distanceTransform(union,w,h),toLower=outside(lower.index),toUpper=outside(upper.index),mask=new Uint8Array(w*h),face=new Uint8Array(w*h);
    const depth=8;
    // 仅在下层/上层联合实体的内部延长，距外缘1.8px；2px反向搭接避免新旧边界只相切。
    for(let i=0;i<mask.length;i++)if(interior[i]>=1.8&&(upperMask[i]&&toLower[i]<=depth||lowerMask[i]&&toUpper[i]<=2.5))mask[i]=1;
    const whiteSeeds=new Uint8Array(w*h).fill(1),blackSeeds=new Uint8Array(w*h).fill(1);
    const lowerInterior=inside(lower.index);
    for(let i=0;i<mask.length;i++)if(lowerMask[i]&&lowerInterior[i]>=1.8&&toUpper[i]>=2&&toUpper[i]<=8){if(purified.labels[i]===state.white)whiteSeeds[i]=0;else blackSeeds[i]=0;}
    const toWhite=distanceTransform(whiteSeeds,w,h,false),toBlack=distanceTransform(blackSeeds,w,h,false);
    for(let i=0;i<mask.length;i++)if(union[i]&&interior[i]>=3.5&&(upperMask[i]&&toLower[i]<=6||lowerMask[i]&&toUpper[i]<=2.5)&&toWhite[i]<toBlack[i]+1)face[i]=1;
    const id=`occlusion-${lower.id}-into-${upper.id}`,paths: DrawingPath[]=[];
    for(const [m,color,role] of [[mask,purified.palette[state.black].hex,'occlusion-silhouette'],[face,purified.palette[state.white].hex,'occlusion-face']] as [Uint8Array,string,string][]) {
      const fitted=contours(m,w,h).map(points=>fitPath(points,true,{tolerance:.3,bias:.08,sidePolicy:'face',materialSide:Math.sign(signedArea(points))||1}));
      if(fitted.length)paths.push(compound(fitted,{id:id+'-'+role,role,color,occlusionUpper:upper.id,paintMode:'filled'},lower.id));
    }
    if(!paths.length)throw Error(`${id} 隐藏补全为空`);
    lower.paths.unshift(...paths.filter(p=>p.role==='occlusion-silhouette'));
    lower.paths.push(...paths.filter(p=>p.role==='occlusion-face'));
    // 上层口沿向下层搭接：黑底+原白芯构成完整不透明材料，避免两条独立抗锯齿边界重复透底。
    // 口沿及白芯随上层移动/隐藏，连续下层仍在原位；不是锁定在下层的裁切蒙版。
    const rim=new Uint8Array(w*h);
    for(let i=0;i<rim.length;i++)if(union[i]&&interior[i]>=.8&&toLower[i]<=4&&toUpper[i]<=4)rim[i]=1;
    const rimPaths=contours(rim,w,h).map(points=>fitPath(points,true,{tolerance,bias:.08,sidePolicy:'silhouette',materialSide:Math.sign(signedArea(points))||1}));
    const rimFace=new Uint8Array(w*h);for(let i=0;i<rimFace.length;i++)rimFace[i]=rim[i]&&purified.labels[i]===state.white?1:0;
    const rimFacePaths=contours(rimFace,w,h).map(points=>fitPath(points,true,{tolerance,bias:.08,sidePolicy:'face',materialSide:Math.sign(signedArea(points))||1}));
    const rimGeometry: DrawingPath[]=[];
    if(rimPaths.length)rimGeometry.push(compound(rimPaths,{id:id+'-upper-rim',role:'joint-rim',color:purified.palette[state.black].hex,paintMode:'filled',jointLower:lower.id},upper.id));
    if(rimFacePaths.length)rimGeometry.push(compound(rimFacePaths,{id:id+'-upper-face',role:'joint-face',color:purified.palette[state.white].hex,paintMode:'filled',jointLower:lower.id},upper.id));
    upper.paths.unshift(...rimGeometry);
    const center=points.reduce((sum,p)=>sum.map((v,i)=>v+p[i]/points.length),[0,0]);
    const x=points.reduce((s,p)=>s+(p[0]-center[0])**2,0),y=points.reduce((s,p)=>s+(p[1]-center[1])**2,0),xy=points.reduce((s,p)=>s+(p[0]-center[0])*(p[1]-center[1]),0),angle=.5*Math.atan2(2*xy,x-y);
    const record={id,lower:lower.id,upper:upper.id,depth,overlap:2.5,interfaceCenter:center,tangent:[Math.cos(angle),Math.sin(angle)],contactSamples:points.length,paths:paths.map(p=>p.id),anchors:paths.reduce((n,p)=>n+p.anchors.length,0),hiddenPixels:mask.reduce((n,v,i)=>n+Number(v&&!!upperMask[i]),0),basis:'推断：沿可见下层接缝的主切向平滑延伸8px；联合实体外缘留1.8px安全距离，不改变原可见轮廓'};
    records.push(record);
  }
  return records;
}
