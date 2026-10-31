import type {PosterJob,PosterLayer,PosterPlanLayer,PosterIssue} from '../types';
import type {PosterRenderer} from './export';
import {polygonOverlap,posterTextPolygon} from './quality.ts';
import type {PosterOcrCandidate} from '../types';
import {productLinkErrors} from './products.ts';
import {repairOwnership} from './semantics.ts';

export function isolationFingerprint(layer:PosterLayer){return JSON.stringify([layer.id,layer.src,layer.name,layer.role,layer.box,layer.productId,layer.effect,layer.attachments]);}
export function separationTextFingerprint(job:PosterJob){return JSON.stringify([job.sourceHash,job.sourceSize,job.layers.filter(l=>!l.textId&&l.role!=='text').map(l=>[l.id,l.src,l.box,l.role]),job.texts.map(t=>[t.id,t.rawText,t.confirmedText,t.sourceBox,t.sourcePolygon])]);}
export function isolationIssues(job:PosterJob,requireTextCheck=false):PosterIssue[]{
 const issues:PosterIssue[]=productLinkErrors(job.layers).map((message,i)=>({code:`isolation:product:${i}`,message,severity:'error',resolved:false}));
 if(!job.separationReviewRequired)return issues;
 const layers=job.layers.filter(l=>!l.textId&&l.role!=='text');
 const issue=(code:string,message:string,layerId?:string)=>issues.push({code:`isolation:${code}`,message,layerId,severity:'error',resolved:false});
 if(layers.filter(l=>l.role==='background').length!==1)issue('background','独立拆分需保留一层干净背景');
 if(!layers.some(l=>l.role!=='background'))issue('foreground','请先分离主体或辅助元素，不能用一张背景代替元素拆分');
 if(requireTextCheck&&job.separationTextFingerprint!==separationTextFingerprint(job))issue('text-check','图层内容已变化，请更新合成预览以重新检查文字串层');
 for(const [i,l]of layers.entries()){
  if(l.isolationReviewed!==isolationFingerprint(l))issue(l.id,`「${l.name}」需单独检查：无其他物体夹带、无重复元素、遮挡部位已补齐`,l.id);
  if(layers.slice(0,i).some(other=>other.src===l.src))issue(`duplicate:${l.id}`,`「${l.name}」与另一层使用同一图像，请去除重复内容`,l.id);
 }return issues;
}

/** 对照原图文字位置与内容，拦下被复制进主体/背景的海报文案；不把任意 OCR 命中当错误。 */
export function foreignPosterTextIssues(job:PosterJob,layer:PosterLayer,items:PosterOcrCandidate[],size:{width:number;height:number}):PosterIssue[]{
 const clean=(s:string)=>s.replace(/[\s\p{P}\p{S}]/gu,'').toLowerCase(),issues:PosterIssue[]=[];
 for(const item of items){
  const text=clean(item.text);if(text.length<2||(item.confidence??0)<.65)continue;
  const polygon=item.polygon.map(([x,y]):[number,number]=>[(layer.box[0]+x/size.width*layer.box[2])*job.sourceSize.width,(layer.box[1]+y/size.height*layer.box[3])*job.sourceSize.height]);
  for(const original of job.texts){const candidates=[clean(original.rawText),clean(original.confirmedText)].filter(t=>t.length>=2);
   if(candidates.some(t=>t.includes(text)||text.includes(t))&&polygonOverlap(polygon,posterTextPolygon(original))>1){
    issues.push({code:`isolation-text:${layer.id}:${original.id}`,layerId:layer.id,severity:'error',resolved:false,message:`「${layer.name}」夹带海报文字「${item.text}」，请擦除或分离后补齐本层`});break;
   }
  }
 }return issues;
}

/** MING 每层只有一个归属；原位遮挡不等于把两件物体烘焙在同一层。 */
export function isolatedDescription(layer:PosterPlanLayer,plan:PosterPlanLayer[]){
 const others=plan.filter(l=>l.id!==layer.id).map(l=>l.name).join(', ');
 const rule=layer.role==='background'?'Clean background only. Remove all foreground objects, accessories, leaves, symbols and typography; reconstruct the surface behind them.':`Only the named ${layer.role} belongs to this layer. Isolate it on transparent RGBA. Do not include any attached or occluding object from other layers. Preserve its original position and visible shape.`;
 return `${layer.description} ${rule} ${repairOwnership(layer)} Exclude these other layer contents: ${others}. No duplicated object across layers.`;
}

/** 把精修选择的元素从原层移走。原层留下的缺口再补齐，不把原层整张复制成新元素。 */
export async function splitSelectedPixels(src:string,selection:string,renderer:PosterRenderer){
 const original=await renderer.loadImage(src) as HTMLImageElement,selected=await renderer.loadImage(selection) as HTMLImageElement;
 const w=original.naturalWidth||original.width,h=original.naturalHeight||original.height;
 if((selected.naturalWidth||selected.width)!==w||(selected.naturalHeight||selected.height)!==h)throw Error('分离蒙版必须保持原层完整画布尺寸');
 const a=renderer.createCanvas(w,h),b=renderer.createCanvas(w,h),ac=a.getContext('2d')!,bc=b.getContext('2d')!;
 ac.drawImage(original,0,0,w,h);bc.drawImage(selected,0,0,w,h);const source=ac.getImageData(0,0,w,h),mask=bc.getImageData(0,0,w,h),cut=bc.createImageData(w,h);
 let moved=0,remaining=0;
 for(let i=0;i<source.data.length;i+=4){
  // 一个原始可见像素只归属一层，避免复制出第二份同物体；后续精修可恢复柔边。
  if(mask.data[i+3]>=128&&source.data[i+3]){cut.data.set(source.data.subarray(i,i+4),i);source.data[i+3]=0;moved++;}
  else if(source.data[i+3])remaining++;
 }
 if(moved<4||remaining<4)throw Error('请只保留要分出的元素，不能选择空区域或整张原层');
 ac.putImageData(source,0,0);bc.putImageData(cut,0,0);return {remaining:a.toDataURL('image/png'),element:b.toDataURL('image/png')};
}
