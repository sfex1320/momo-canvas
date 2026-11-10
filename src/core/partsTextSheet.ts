import type {PosterOcrCandidate, PosterSize, PosterText, QuickElementItem, QuickElementJob, PartOcrReading} from './types';
import {mergeOcrCandidates, textsFromOcr} from './poster/ocr';
import type {PixelBounds} from './partsAssemble';

export const PART_TEXT_MIN_CONFIDENCE=.6;
export const PART_TEXT_SMALL_REPAIR_COVERAGE=.04;
/** 路线与质量审阅分开；保持纯函数，调用方桩不必加载绘画服务或 store。 */
export function partTextRepairPlan(policy:'auto'|'local'|undefined,coverage:number,blurred:boolean,hasModel:boolean) {
  const large=coverage>PART_TEXT_SMALL_REPAIR_COVERAGE,localOnly=policy==='local';
  return {local:localOnly||!large||!hasModel,model:!localOnly&&hasModel&&(large||blurred),review:large||blurred};
}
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
  const low=(row:PosterOcrCandidate)=>(row.confidence!==null&&row.confidence<PART_TEXT_MIN_CONFIDENCE)||!/[\p{L}\p{N}\p{Sc}]/u.test(row.text);
  options?.ignored?.push(...rows.filter(low));
  return textsFromOcr(mergeSheetTextLines(options?.restoreIgnored?rows:rows.filter(r=>!low(r)),size),size,size).map(t=>{
    const d=sheetTextDirection({text:t.rawText,polygon:t.sourcePolygon,confidence:t.confidence}),[x,y,w,h]=t.sourceBox;
    const count=Math.max(1,[...t.confirmedText.replace(/\s/g,'')].length);
    const round=(n:number)=>Math.round(n*10)/10,fontSizePx=round(Math.max(1,(d.orientation==='vertical'?Math.min(w,h/count):d.rotationDeg?w:h)*.9));
    const tx=d.orientation==='vertical'?x+w/2:d.rotationDeg===90?x+w:x,ty=d.rotationDeg===-90?y+h:y;
    return {...t,...d,source:'sheet',mode:'editable',fontManual:false,colorManual:false,fontSizePx,lineHeightPx:round(fontSizePx*1.2),baselinePx:round(fontSizePx*.85),align:d.orientation==='vertical'?'center':'left',transform:[1,0,0,1,tx,ty]};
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

/** 合并件统一总稿像素空间，已有校对只变几何，不重新匹配字体或取色。 */
export function mergePartTextState(items:QuickElementItem[],box:QuickElementItem['box'],job?:QuickElementJob):QuickElementItem['textConversion'] {
  const size=job?.sourceSize??items.find(i=>i.textConversion?.sourceSize)?.textConversion?.sourceSize;
  if(!size)throw Error('合并文字需要总稿尺寸');
  const texts:PosterText[]=[],ignored:PosterOcrCandidate[]=[],colorCandidates:Record<string,string[]>={},ids=new Set<string>();
  for(const item of items){const c=item.textConversion;if(!c)continue;
    const old=c.source==='sheet'?{x:(c.sheetBox??item.box)[0]*(c.sourceSize??size).width,y:(c.sheetBox??item.box)[1]*(c.sourceSize??size).height,w:(c.sheetBox??item.box)[2]*(c.sourceSize??size).width,h:(c.sheetBox??item.box)[3]*(c.sourceSize??size).height}:
      {x:0,y:0,w:item.result?.width??size.width*item.box[2],h:item.result?.height??size.height*item.box[3]};
    const dest={x:item.box[0]*size.width,y:item.box[1]*size.height,w:item.box[2]*size.width,h:item.box[3]*size.height},sx=dest.w/old.w,sy=dest.h/old.h;
    const map=([x,y]:[number,number]):[number,number]=>[dest.x+(x-old.x)*sx,dest.y+(y-old.y)*sy];
    const mappedIds=new Map<string,string>();
    for(const t of c.texts){let id=t.id,n=1;while(ids.has(id))id=t.id+'@'+item.id+'-'+n++;ids.add(id);mappedIds.set(t.id,id);
      const [x,y,w,h]=t.sourceBox,[left,top]=map([x,y]);
      const conflict=t.partsOcrConflict,mapReading=(r:PartOcrReading)=>{
        const [x,y,w,h]=r.sourceBox,[left,top]=map([x,y]);
        return ocrReading({...sheetTextToOutput({...t,...r},old,dest,size),sourceBox:[left,top,w*sx,h*sy],sourcePolygon:r.sourcePolygon.map(map)});
      };
      texts.push({...sheetTextToOutput(t,old,dest,size),id,source:'sheet',sourceBox:[left,top,w*sx,h*sy],sourcePolygon:t.sourcePolygon.map(map),
        ...(conflict?{partsOcrConflict:{...conflict,previous:mapReading(conflict.previous),incoming:mapReading(conflict.incoming)}}:{})});
    }
    for(const [key,colors] of Object.entries(c.colorCandidates??{})){let id=mappedIds.get(key)??key,n=1;while(colorCandidates[id])id=key+'@'+item.id+'-'+n++;colorCandidates[id]=colors;}
    ignored.push(...(c.ignored??[]).map(r=>({...r,polygon:r.polygon.map(map)})));
  }
  return {source:'sheet',baseSrc:job?.sourceSrc??items.find(i=>i.textConversion?.source==='sheet')?.textConversion?.baseSrc??'',sourceSize:size,sheetBox:[...box],mode:'editable',texts,ignored,colorCandidates,mergeOcrPending:true};
}
export const MERGED_TEXT_OVERLAP_IOU=.3;
export const MERGED_TEXT_EXPAND_AREA_RATIO=1.15,MERGED_TEXT_CONTAINMENT_RATIO=.6,MERGED_IGNORED_COVERAGE_RATIO=.6;
const overlapArea=(a:PosterText['sourceBox'],b:PosterText['sourceBox'])=>Math.max(0,Math.min(a[0]+a[2],b[0]+b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[1]+a[3],b[1]+b[3])-Math.max(a[1],b[1]));
const coveredRatio=(a:PosterText['sourceBox'],b:PosterText['sourceBox'])=>overlapArea(a,b)/Math.max(1,a[2]*a[3]);
/** 补行按位置去重，人工改文案不影响覆盖判断。 */
export function partTextOverlaps(a:PosterText['sourceBox'],b:PosterText['sourceBox']) {
  const area=overlapArea(a,b);
  return area/Math.max(1,a[2]*a[3]+b[2]*b[3]-area)>=MERGED_TEXT_OVERLAP_IOU;
}

const manualCopy=(t:PosterText)=>t.textManual===true||t.confirmedText!==t.rawText||t.id.startsWith('manual-');
const normalizedOcrCopy=(s:string)=>s.normalize('NFKC').replace(/\s/g,'').toLowerCase();
function nearOcrCopy(a:string,b:string) {
  const x=[...normalizedOcrCopy(a)],y=[...normalizedOcrCopy(b)],limit=Math.max(1,Math.min(3,Math.floor(Math.max(x.length,y.length)*.2)));
  if(Math.min(x.length,y.length)<2||Math.abs(x.length-y.length)>limit)return false;
  let row=Array.from({length:y.length+1},(_,i)=>i);
  for(let i=0;i<x.length;i++){const next=[i+1];for(let j=0;j<y.length;j++)next.push(Math.min(next[j]+1,row[j+1]+1,row[j]+Number(x[i]!==y[j])));row=next;}
  return row[y.length]<=limit;
}
function sameOcrLine(a:PosterText,b:PosterText) {
  const area=overlapArea(a.sourceBox,b.sourceBox),iou=area/Math.max(1,a.sourceBox[2]*a.sourceBox[3]+b.sourceBox[2]*b.sourceBox[3]-area);
  if(iou<.5||(a.orientation??'horizontal')!==(b.orientation??'horizontal')||(a.rotationDeg||0)!==(b.rotationDeg||0))return false;
  const cross=a.orientation==='vertical'||Math.abs(a.rotationDeg||0)===90?0:1,size=cross+2;
  return Math.abs(a.sourceBox[cross]+a.sourceBox[size]-b.sourceBox[cross]-b.sourceBox[size])<=.2*Math.max(a.sourceBox[size],b.sourceBox[size]);
}
function ocrReading(t:PosterText):PartOcrReading {
  const {rawText,confirmedText,confidence,sourceBox,sourcePolygon,orientation,rotationDeg,fontSizePx,lineHeightPx,baselinePx,transform,partsOcrOrigin,partsOcrClipped}=t;
  return {rawText,confirmedText,confidence,sourceBox,sourcePolygon,orientation,rotationDeg,fontSizePx,lineHeightPx,baselinePx,transform,partsOcrOrigin,partsOcrClipped};
}
/** 仅同一行且少数字符不同才仲裁。人工校对永远优先；其次避免裁切边缘；
 *  两份置信度都已知且相差至少 0.08 才按置信度选，否则优先整图上下文，同范围保留较早识别。
 *  不按某张夹具纠字；包含关系仍走 P17 的完整行补回规则，不截短旧文案。 */
export function resolvePartOcrConflict(old:PosterText,next:PosterText):PosterText|undefined {
  const a=normalizedOcrCopy(old.rawText),b=normalizedOcrCopy(next.rawText);
  if(a===b||a.includes(b)||b.includes(a)||!sameOcrLine(old,next)||!nearOcrCopy(a,b))return;
  let selected:'previous'|'incoming'='previous',reason:NonNullable<PosterText['partsOcrConflict']>['reason']='context';
  if(manualCopy(old))reason='manual';
  else if(!!old.partsOcrClipped!==!!next.partsOcrClipped){selected=old.partsOcrClipped?'incoming':'previous';reason='crop-edge';}
  else if(old.confidence!==null&&next.confidence!==null&&Math.abs(old.confidence-next.confidence)>=.08){selected=next.confidence>old.confidence?'incoming':'previous';reason='confidence';}
  else if(next.partsOcrOrigin==='sheet'&&old.partsOcrOrigin!=='sheet')selected='incoming';
  return {...old,...(selected==='incoming'?ocrReading(next):{}),partsOcrConflict:{previous:ocrReading(old),incoming:ocrReading(next),selected,reason}};
}
/** 明确点选另一份视作人工校对；ID、字体、颜色继续承接，不静默重新 OCR。 */
export function useAlternatePartOcrReading(t:PosterText):PosterText {
  const conflict=t.partsOcrConflict;if(!conflict)return t;
  const selected=conflict.selected==='previous'?'incoming':'previous';
  return {...t,...conflict[selected],textManual:true,partsOcrConflict:{...conflict,selected,reason:'manual-choice'}};
}

/** 完整行只补回未经改文案的截断几何；已有字体、颜色、字距及校对状态不变。 */
export function supplementPartTextLines(previous:PosterText[],incoming:PosterText[]) {
  const texts:PosterText[]=[],fresh:PosterText[]=[],refit=new Set<string>(),removed=new Set<string>(),seen=new Set<string>();
  // 旧版会把多个片段扩成同文同框；再次补行时先收敛这些旧重复，OCR 无命中也能修复。
  // 仅处理未改文案且框完全相同的重复；同文异位和用户校对过文案的行保留。
  for(const old of previous){
    const raw=old.rawText.trim(),key=JSON.stringify([raw,old.sourceBox]);
    if(raw&&!manualCopy(old)){if(seen.has(key)){removed.add(old.id);continue;}seen.add(key);}
    texts.push(old);
  }
  for(const next of incoming){
    const covered=texts.map((old,index)=>({old,index})).filter(({old})=>!removed.has(old.id)&&(partTextOverlaps(old.sourceBox,next.sourceBox)||coveredRatio(old.sourceBox,next.sourceBox)>=MERGED_TEXT_CONTAINMENT_RATIO));
    if(!covered.length){fresh.push(next);continue;}
    const conflicts=covered.flatMap(({old,index})=>{const text=resolvePartOcrConflict(old,next);return text?[{old,index,text}]:[];})
      .sort((a,b)=>coveredRatio(b.old.sourceBox,next.sourceBox)-coveredRatio(a.old.sourceBox,next.sourceBox));
    if(conflicts.length){const {old,index,text}=conflicts[0];texts[index]=text;if(text.partsOcrConflict?.selected==='incoming')refit.add(old.id);continue;}
    const after=next.rawText.trim(),matches=covered.filter(({old})=>{
      const before=old.rawText.trim();
      // 必须是新完整行内的原文；不能因位置覆盖就吞掉无关行或截短更长的旧文案。
      return !manualCopy(old)&&!!before&&!!after&&after.includes(before)&&
        (before===after||next.sourceBox[2]*next.sourceBox[3]/Math.max(1,old.sourceBox[2]*old.sourceBox[3])>MERGED_TEXT_EXPAND_AREA_RATIO);
    });
    if(!matches.length)continue;
    // 按旧行顺序让第一条符合条件的行承接，保留其 ID 和人工样式；其余片段只吸收，不各扩一遍。
    const [{old,index},...absorbed]=matches;
    if(next.sourceBox[2]*next.sourceBox[3]/Math.max(1,old.sourceBox[2]*old.sourceBox[3])>MERGED_TEXT_EXPAND_AREA_RATIO){
      texts[index]={...old,rawText:next.rawText,confirmedText:next.confirmedText,sourceBox:next.sourceBox,sourcePolygon:next.sourcePolygon,confidence:next.confidence,
        orientation:next.orientation,rotationDeg:next.rotationDeg,fontSizePx:next.fontSizePx,lineHeightPx:next.lineHeightPx,baselinePx:next.baselinePx,transform:next.transform,partsOcrOrigin:next.partsOcrOrigin,partsOcrClipped:next.partsOcrClipped};refit.add(old.id);
    }
    for(const {old} of absorbed){removed.add(old.id);refit.delete(old.id);}
  }
  return {texts:texts.filter(t=>!removed.has(t.id)),fresh,refit,removed};
}
/** 只消除被完整高置信度行取代的自动低置信度碎片；用户删除的图形必须继续保护。 */
export function mergedPartIgnoredText(ignored:PosterOcrCandidate[],incoming:PosterText[]) {
  return ignored.filter(row=>{
    if(row.dismissed||row.confidence===null||row.confidence>=PART_TEXT_MIN_CONFIDENCE)return true;
    const b=bounds(row),box:PosterText['sourceBox']=[b.x,b.y,b.w,b.h];
    return !incoming.some(t=>coveredRatio(box,t.sourceBox)>=MERGED_IGNORED_COVERAGE_RATIO);
  });
}

/** 删除 OCR 误识别只退出文字转换，保留图中像素与恢复入口；手动行沿用 manual- ID 区分。 */
export function dismissPartText(conversion:NonNullable<QuickElementItem['textConversion']>,text:PosterText) {
  const ignored=text.id.startsWith('manual-')||!text.rawText.trim()?conversion.ignored:
    [...(conversion.ignored??[]),{text:text.rawText,polygon:text.sourcePolygon,confidence:text.confidence,dismissed:true}];
  return {texts:conversion.texts.filter(t=>t.id!==text.id),ignored,candidate:undefined,rendered:undefined,textOnly:undefined,textOnlyResidualRatio:undefined};
}
/** 旧合并缺少成员记录，按名称成员数作保守提示，补 OCR 后标记已复核。 */
export function legacyMergedPartText(item:QuickElementItem) {
  const c=item.textConversion;return item.textMode==='editable'&&!c?.mergeOcrPending&&!c?.mergeOcrChecked&&item.name.includes('＋')&&(c?.texts.length??0)<item.name.split('＋').filter(Boolean).length;
}
