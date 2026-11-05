import type {PosterOcrCandidate, PosterSize, PosterText} from './types';
import {mergeOcrCandidates, textsFromOcr} from './poster/ocr';
import type {PixelBounds} from './partsAssemble';

const bounds=(row:PosterOcrCandidate)=>{
  const x=Math.min(...row.polygon.map(p=>p[0])),y=Math.min(...row.polygon.map(p=>p[1]));
  return {x,y,w:Math.max(...row.polygon.map(p=>p[0]))-x,h:Math.max(...row.polygon.map(p=>p[1]))-y};
};
/** 中文竖幅逐字排列；拉丁/数字竖幅保持横排字形，只旋转整行。 */
export function sheetTextDirection(row:PosterOcrCandidate): Pick<PosterText,'orientation'|'rotationDeg'> {
  const b=bounds(row);
  if(b.h<=b.w*1.5)return {orientation:'horizontal',rotationDeg:0};
  const han=(row.text.match(/\p{Script=Han}/gu)??[]).length,latin=(row.text.match(/[a-z0-9]/gi)??[]).length;
  if(han>latin)return {orientation:'vertical',rotationDeg:0};
  const [p0,p1,,p3]=row.polygon,edge=Math.abs(p1[1]-p0[1])>Math.abs(p1[0]-p0[0])?p1:p3;
  return {orientation:'horizontal',rotationDeg:edge[1]<p0[1]?-90:90};
}
/** 先用海报 OCR 去重，再按字高、基线和相邻间隙连接同一行。 */
export function mergeSheetTextLines(rows:PosterOcrCandidate[],size:PosterSize):PosterOcrCandidate[] {
  const groups:PosterOcrCandidate[][]=[];
  for(const row of mergeOcrCandidates(rows,size)) {
    const a=bounds(row),d=sheetTextDirection(row),upright=d.orientation==='vertical'||!!d.rotationDeg;
    // 倾斜词框的包围盒含基线斜率；字高使用短边，原高度比阈值不变。
    const glyphHeight=(r:PosterOcrCandidate,b:ReturnType<typeof bounds>)=>upright?b.w:Math.min(b.h,Math.hypot(r.polygon[3][0]-r.polygon[0][0],r.polygon[3][1]-r.polygon[0][1]));
    const height=glyphHeight(row,a),along=upright?a.y:a.x,cross=upright?a.x:a.y;
    const matches=groups.filter(g=>g.some(other=>{
      const b=bounds(other),direction=sheetTextDirection(other),bh=glyphHeight(other,b);
      if(direction.orientation!==d.orientation||direction.rotationDeg!==d.rotationDeg||Math.min(height,bh)<Math.max(height,bh)*.75)return false;
      const crossB=upright?b.x:b.y,centerError=Math.abs(cross+height/2-crossB-bh/2),baselineError=Math.abs(cross+height-crossB-bh);
      const start=upright?b.y:b.x,end=start+(upright?b.h:b.w),gap=Math.max(start-along-(upright?a.h:a.w),along-end);
      return Math.min(centerError,baselineError)<.3*Math.max(height,bh)&&gap>=-.35*Math.max(height,bh)&&gap<1.2*Math.max(height,bh);
    }));
    if(matches.length){const group=matches[0];group.push(row,...matches.slice(1).flat());for(const other of matches.slice(1))groups.splice(groups.indexOf(other),1);}else groups.push([row]);
  }
  return groups.map(group=>{
    if(group.length===1)return group[0];
    const d=sheetTextDirection(group[0]),upright=d.orientation==='vertical'||!!d.rotationDeg;
    group.sort((a,b)=>(upright?bounds(a).y-bounds(b).y:bounds(a).x-bounds(b).x)*(d.rotationDeg===-90?-1:1));
    const boxes=group.map(bounds),x=Math.min(...boxes.map(b=>b.x)),y=Math.min(...boxes.map(b=>b.y)),r=Math.max(...boxes.map(b=>b.x+b.w)),bottom=Math.max(...boxes.map(b=>b.y+b.h));
    const text=group.reduce((s,row)=>s+(s&&/[a-z0-9]$/i.test(s)&&/^[a-z0-9]/i.test(row.text.trim())?' ':'')+row.text.trim(),'');
    return {text,confidence:group.some(r=>r.confidence===null)?null:Math.min(...group.map(r=>r.confidence!)),polygon:(d.rotationDeg===-90?[[x,bottom],[x,y],[r,y],[r,bottom]]:[[x,y],[r,y],[r,bottom],[x,bottom]]) as Array<[number,number]>};
  }).sort((a,b)=>bounds(a).y-bounds(b).y||bounds(a).x-bounds(b).x);
}

export function sheetTextsFromOcr(rows:PosterOcrCandidate[],size:PosterSize,options?:{ignored?:PosterOcrCandidate[];restoreIgnored?:boolean}):PosterText[] {
  const low=(row:PosterOcrCandidate)=>row.confidence!==null&&row.confidence<.6;
  options?.ignored?.push(...rows.filter(low));
  return textsFromOcr(mergeSheetTextLines(options?.restoreIgnored?rows:rows.filter(r=>!low(r)),size),size,size).map(t=>{
    const d=sheetTextDirection({text:t.rawText,polygon:t.sourcePolygon,confidence:t.confidence}),[x,y,w,h]=t.sourceBox;
    const count=Math.max(1,[...t.confirmedText.replace(/\s/g,'')].length);
    const fontSizePx=Math.max(1,(d.orientation==='vertical'?Math.min(w,h/count):d.rotationDeg?w:h)*.9);
    const tx=d.orientation==='vertical'?x+w/2:d.rotationDeg===90?x+w:x,ty=d.rotationDeg===-90?y+h:y;
    return {...t,...d,source:'sheet',mode:'editable',fontSizePx,lineHeightPx:fontSizePx*1.2,baselinePx:fontSizePx*.85,align:d.orientation==='vertical'?'center':'left',transform:[1,0,0,1,tx,ty]};
  });
}

/** 手动框选或切方向后重置原点；字号保留用户输入，不拉伸字形。 */
export function positionSheetText(text:PosterText,box= text.sourceBox):PosterText {
  const [x,y,w,h]=box,vertical=text.orientation==='vertical',rotation=text.rotationDeg;
  return {...text,sourceBox:box,sourcePolygon:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]],align:vertical?'center':'left',
    transform:[1,0,0,1,vertical?x+w/2:rotation===90?x+w:x,rotation===-90?y+h:y]};
}

/** 位置分轴映射，字形保持等比；字号与字距按文字方向选择同一缩放轴。 */
export function sheetTextToOutput(text:PosterText,ref:PixelBounds,visible:PixelBounds,output:PosterSize):PosterText {
  if(![ref.x,ref.y,ref.w,ref.h,visible.x,visible.y,visible.w,visible.h,output.width,output.height,...text.transform].every(Number.isFinite)||Math.min(ref.w,ref.h,visible.w,visible.h,output.width,output.height)<=0)throw Error('总稿文字映射尺寸无效');
  const sx=visible.w/ref.w,sy=visible.h/ref.h,s=text.orientation==='vertical'||Math.abs(text.rotationDeg)===90?sx:sy;
  const [a,b,c,d,x,y]=text.transform;
  return {...text,fontSizePx:text.fontSizePx*s,lineHeightPx:text.lineHeightPx*s,letterSpacingPx:text.letterSpacingPx*s,baselinePx:text.baselinePx*s,
    transform:[a,b,c,d,visible.x+(x-ref.x)*sx,visible.y+(y-ref.y)*sy]};
}
