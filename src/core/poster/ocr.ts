import type {PosterOcrCandidate,PosterSize,PosterText} from '../types';

export function resolvePosterCopy(supplied:string|undefined,recognized:string){return {text:supplied??recognized,needsReview:true};}
function bounds(p:Array<[number,number]>):[number,number,number,number]{
 if(p.length<4||p.some(v=>v.length!==2||v.some(n=>!Number.isFinite(n))))throw Error('OCR坐标无效');
 const x=Math.min(...p.map(v=>v[0])),y=Math.min(...p.map(v=>v[1]));
 return [x,y,Math.max(...p.map(v=>v[0]))-x,Math.max(...p.map(v=>v[1]))-y];
}
export function mergeOcrCandidates(items:PosterOcrCandidate[],size:PosterSize):PosterOcrCandidate[]{
 const out:PosterOcrCandidate[]=[];
 for(const item of [...items].sort((a,b)=>(b.confidence??0)-(a.confidence??0))){
  const a=bounds(item.polygon);
  if(a[2]<=0||a[3]<=0||a[0]<0||a[1]<0||a[0]+a[2]>size.width+1||a[1]+a[3]>size.height+1)throw Error('OCR坐标超出原图');
  if(!item.text.trim())continue;
  const duplicate=out.some(old=>{const b=bounds(old.polygon),overlap=Math.max(0,Math.min(a[0]+a[2],b[0]+b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[1]+a[3],b[1]+b[3])-Math.max(a[1],b[1]));
   const iou=overlap/(a[2]*a[3]+b[2]*b[3]-overlap);
   const normalize=(s:string)=>s.replace(/\s/g,'').normalize('NFKC');
   const previous=normalize(old.text),next=normalize(item.text);
   // 全图与切片的同一区域即使识别字不同，也只保留置信度最高的一次。
   return iou>.8||(previous===next&&iou>.65)||(previous.includes(next)&&overlap/(a[2]*a[3])>.9);
  });
  if(!duplicate)out.push(item);
 }
 return out.sort((a,b)=>bounds(a.polygon)[1]-bounds(b.polygon)[1]||bounds(a.polygon)[0]-bounds(b.polygon)[0]);
}
export function textsFromOcr(items:PosterOcrCandidate[],source:PosterSize,output:PosterSize):PosterText[]{
 const sx=output.width/source.width,sy=output.height/source.height;
 return mergeOcrCandidates(items,source).map((item,i)=>{
  const box=bounds(item.polygon),[p0,p1,,p3]=item.polygon;
  const height=Math.hypot(p3[0]-p0[0],p3[1]-p0[1]),width=Math.hypot(p1[0]-p0[0],p1[1]-p0[1]);
  if(height<1||width<1)throw Error('OCR文字四边形退化');
  const fontSize=Math.max(8,height*sy*.9);
  return {id:`text-${i+1}`,rawText:item.text,confirmedText:item.text,confirmed:false,sourceBox:box,sourcePolygon:item.polygon,confidence:item.confidence,fontPostScriptName:'',fontSizePx:fontSize,lineHeightPx:fontSize*1.2,letterSpacingPx:0,color:'#181818',align:'left',rotationDeg:0,baselinePx:fontSize,transform:[(p1[0]-p0[0])/width*sx/sy,(p1[1]-p0[1])/width,(p3[0]-p0[0])/height*sx/sy,(p3[1]-p0[1])/height,p0[0]*sx,p0[1]*sy],mode:'raster-preserved',fontConfirmed:false};
 });
}
