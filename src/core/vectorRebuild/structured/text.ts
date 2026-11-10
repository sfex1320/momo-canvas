import type {PartMask,StructuredRedrawInput} from './types';
import {fitTextBackground} from '../../partsTextColor';
/** 结构化真字体的纯数据、SVG 与像素补底；不依赖宿主或 store。 */
import type {PosterText,PosterOcrCandidate} from '../../types';
import {sheetTextsFromOcr} from '../../partsTextSheet';

export interface StructuredTextDraft {
  schemaVersion:1; sourceHash:string; width:number; height:number;
  rows:PosterText[]; ignored:PosterOcrCandidate[]; selectedIds:string[];
}
export interface StructuredTextSettings {textMode?:'trace'|'font'; textDraft?:StructuredTextDraft}
export interface StructuredTextLayer {
  recognized:number; rows:PosterText[]; protected:PosterOcrCandidate[];
  removalMethod:'lama'|'background-fill'|'none'; guard:'graphics-only'; note?:string;
}
export interface StructuredTextInput {layer:StructuredTextLayer; cleaned:Uint8ClampedArray; mask?:Uint8Array}
const fail=():never=>{throw Error('结构化文字数据无效：字体、坐标、内容或选择已损坏');};
const finite=(v:unknown,min=-100000,max=100000):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const string=(v:unknown,max=4096):v is string=>typeof v==='string'&&v.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v);
function polygon(value:unknown,w:number,h:number):Array<[number,number]> {
  if(!Array.isArray(value)||value.length!==4||!value.every(p=>Array.isArray(p)&&p.length===2&&finite(p[0],0,w)&&finite(p[1],0,h)))return fail();
  return value.map(p=>[p[0],p[1]]);
}
function textRow(value:unknown,w:number,h:number):PosterText {
  if(!plain(value))return fail();const t=value;
  if(!string(t.id,160)||!t.id||!string(t.rawText)||!string(t.confirmedText)||!t.confirmedText.trim()||!string(t.fontPostScriptName,112)||!string(t.fontFamily??'',112))return fail();
  if(!string(t.color,7)||!/^#[a-f0-9]{6}$/i.test(t.color)||!['left','center','right'].includes(String(t.align))||t.orientation!==undefined&&!['horizontal','vertical'].includes(String(t.orientation)))return fail();
  if(![t.fontPostScriptName,t.fontFamily??''].every(s=>!/[\\{}<>:]/.test(String(s))))return fail();
  if(!Array.isArray(t.sourceBox)||t.sourceBox.length!==4||!t.sourceBox.every(n=>finite(n,0,16384))||t.sourceBox[2]<=0||t.sourceBox[3]<=0||t.sourceBox[0]+t.sourceBox[2]>w+.001||t.sourceBox[1]+t.sourceBox[3]>h+.001)return fail();
  if(!Array.isArray(t.transform)||t.transform.length!==6||!t.transform.every(n=>finite(n))||Math.abs(t.transform[0]*t.transform[3]-t.transform[1]*t.transform[2])<1e-8)return fail();
  if(!finite(t.fontSizePx,.01,4096)||!finite(t.lineHeightPx,.01,8192)||!finite(t.baselinePx)||!finite(t.letterSpacingPx,-4096,4096)||!finite(t.rotationDeg,-360,360)||t.fontWeight!==undefined&&(!Number.isInteger(t.fontWeight)||!finite(t.fontWeight,1,1000))||t.fontStyle!==undefined&&!['normal','italic'].includes(String(t.fontStyle)))return fail();
  if(t.confidence!==null&&t.confidence!==undefined&&!finite(t.confidence,0,1))return fail();
  return {id:t.id,rawText:t.rawText,confirmedText:t.confirmedText,confirmed:t.confirmed===true,sourceBox:[...t.sourceBox] as PosterText['sourceBox'],sourcePolygon:polygon(t.sourcePolygon,w,h),confidence:t.confidence as number|null??null,
    fontPostScriptName:t.fontPostScriptName,fontFamily:String(t.fontFamily??''),fontWeight:(t.fontWeight??400) as number,fontStyle:(t.fontStyle??'normal') as 'normal'|'italic',fontSizePx:t.fontSizePx,lineHeightPx:t.lineHeightPx,baselinePx:t.baselinePx,letterSpacingPx:t.letterSpacingPx,color:t.color,align:t.align as PosterText['align'],rotationDeg:t.rotationDeg,transform:[...t.transform] as PosterText['transform'],orientation:(t.orientation??'horizontal') as PosterText['orientation'],mode:'editable',fontConfirmed:t.fontConfirmed===true};
}
function ocrRows(value:unknown,w:number,h:number):PosterOcrCandidate[] {
  if(!Array.isArray(value)||value.length>512)return fail();return value.map(v=>{if(!plain(v)||!string(v.text)||v.confidence!==null&&!finite(v.confidence,0,1))return fail();return {text:v.text,confidence:v.confidence as number|null,polygon:polygon(v.polygon,w,h)};});
}
function rows(value:unknown,w:number,h:number) {
  if(!Array.isArray(value)||value.length>256)return fail();const texts=value.map(t=>textRow(t,w,h));
  if(new Set(texts.map(t=>t.id)).size!==texts.length||texts.reduce((n,t)=>n+[...t.confirmedText].length,0)>16384)return fail();return texts;
}
export function validateStructuredTextDraft(value:unknown,source?:{hash:string;width:number;height:number}):StructuredTextDraft {
  if(!plain(value)||value.schemaVersion!==1||!string(value.sourceHash,64)||!/^[a-f0-9]{64}$/.test(value.sourceHash)||!Number.isInteger(value.width)||!Number.isInteger(value.height)||!finite(value.width,2,16384)||!finite(value.height,2,16384))return fail();
  if(source&&(source.hash!==value.sourceHash||source.width!==value.width||source.height!==value.height))throw Error('文字草稿与原图不一致，请重新识别文字');
  const texts=rows(value.rows,value.width,value.height);if(!Array.isArray(value.selectedIds)||value.selectedIds.length>texts.length||new Set(value.selectedIds).size!==value.selectedIds.length||!value.selectedIds.every(id=>texts.some(t=>t.id===id)))return fail();
  return {schemaVersion:1,sourceHash:value.sourceHash,width:value.width,height:value.height,rows:texts,ignored:ocrRows(value.ignored,value.width,value.height),selectedIds:[...value.selectedIds]};
}
export function structuredTextSettings(value:unknown):StructuredTextSettings {
  const c=plain(value)?value:{};if(c.textMode!==undefined&&!['trace','font'].includes(String(c.textMode)))return fail();
  return {...(c.textMode==='font'?{textMode:'font' as const}:{}),...(c.textDraft!==undefined?{textDraft:validateStructuredTextDraft(c.textDraft)}:{})};
}
export function validateStructuredTextLayer(value:unknown,w=16384,h=16384):StructuredTextLayer {
  if(!plain(value)||value.guard!=='graphics-only'||!Number.isInteger(value.recognized)||!finite(value.recognized,0,256)||!['lama','background-fill','none'].includes(String(value.removalMethod)))return fail();
  const texts=rows(value.rows,w,h);if(texts.length>value.recognized||texts.some(t=>!t.fontFamily&&!t.fontPostScriptName)||value.note!==undefined&&!string(value.note,400))return fail();
  return {recognized:value.recognized,rows:texts,protected:ocrRows(value.protected,w,h),removalMethod:value.removalMethod as StructuredTextLayer['removalMethod'],guard:'graphics-only',...(value.note?{note:String(value.note)}:{})};
}
/** 过滤与合行完全复用拆件；横排倾斜行保留 OCR 的基线方向。 */
export function structuredTextsFromOcr(candidates:PosterOcrCandidate[],size:{width:number;height:number}) {
  const ignored:PosterOcrCandidate[]=[],texts=sheetTextsFromOcr(candidates,size,{ignored}).map((t,i)=>{
    if(t.orientation==='vertical'||Math.abs(t.rotationDeg)===90)return {...t,id:`vector-text-${i+1}`};
    const [p0,p1]=t.sourcePolygon,angle=Math.atan2(p1[1]-p0[1],p1[0]-p0[0])*180/Math.PI;
    return {...t,id:`vector-text-${i+1}`,rotationDeg:Math.abs(angle)<=45?angle:0};
  });
  return {rows:texts,ignored};
}
/** 与拆件 textData 相同的 transform × rotation × baseline；不转曲。 */
export function structuredTextMatrix(t:PosterText):[number,number,number,number,number,number] {
  const [a,b,c,d,e,f]=t.transform,r=t.rotationDeg*Math.PI/180,cos=Math.cos(r),sin=Math.sin(r);
  const aa=a*cos+c*sin,bb=b*cos+d*sin,cc=-a*sin+c*cos,dd=-b*sin+d*cos;
  const clean=(v:number)=>Math.abs(v)<1e-12?0:Math.round(v*1e12)/1e12;
  return [aa,bb,cc,dd,e+cc*t.baselinePx,f+dd*t.baselinePx].map(clean) as [number,number,number,number,number,number];
}
export function structuredTextRuns(t:PosterText) {
  const lines=t.confirmedText.replace(/\r\n?/g,'\n').split('\n');return t.orientation==='vertical'?lines.flatMap((line,j)=>[...line].map((text,i)=>({text,x:-j*t.lineHeightPx,y:i*(t.fontSizePx+t.letterSpacingPx)}))):lines.map((text,i)=>({text,x:0,y:i*t.lineHeightPx}));
}
const xml=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!));
export function structuredTextFamily(t:PosterText) {
  const names=[...new Set([t.fontFamily,t.fontPostScriptName].filter((v):v is string=>!!v?.trim()).map(v=>`"${v.replace(/[\\"]/g,'')}"`))];return [...names,/serif|simsun|宋|明/i.test(t.fontFamily??'')?'serif':'sans-serif'].join(', ');
}
export function structuredTextSvg(layer:StructuredTextLayer):string {
  return layer.rows.map(t=>`<text transform="matrix(${structuredTextMatrix(t).join(' ')})" font-family="${xml(structuredTextFamily(t))}" font-size="${t.fontSizePx}" font-weight="${t.fontWeight??400}" font-style="${t.fontStyle??'normal'}" fill="${t.color}" text-anchor="${({left:'start',center:'middle',right:'end'} as const)[t.align]}" letter-spacing="${t.orientation==='vertical'?0:t.letterSpacingPx}" xml:space="preserve">${structuredTextRuns(t).map(run=>`<tspan x="${run.x}" y="${run.y}">${xml(run.text)}</tspan>`).join('')}</text>`).join('');
}
export function appendStructuredText(svg:string,layer:StructuredTextLayer):string {return svg.replace(/<\/svg>\s*$/,()=>structuredTextSvg(layer)+'</svg>');}
export function drawStructuredText(ctx:CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D,layer:StructuredTextLayer) {
  for(const t of layer.rows){ctx.save();ctx.transform(...structuredTextMatrix(t));ctx.font=`${t.fontStyle??'normal'} ${t.fontWeight??400} ${t.fontSizePx}px ${structuredTextFamily(t)}`;ctx.textAlign=t.align;ctx.textBaseline='alphabetic';ctx.fillStyle=t.color;ctx.letterSpacing=`${t.orientation==='vertical'?0:t.letterSpacingPx}px`;for(const run of structuredTextRuns(t))ctx.fillText(run.text,run.x,run.y);ctx.restore();}
}
export function structuredTextSummary(layer:StructuredTextLayer) {return `识别 ${layer.recognized} 行文字，换成真字体 ${layer.rows.length} 行，去字方式：${layer.removalMethod==='lama'?'LaMa':layer.removalMethod==='background-fill'?'背景填充':'未去字（未选文字）'}`;}
/** 局部背景填充：只写二值蒙版，复用拆件的稳健外圈背景平面。 */
/** 原检测中的旧字形不再参与归属投票；仅更改授权去字区，不改原掩码。 */
export function masksWithoutNativeText(input:StructuredRedrawInput):PartMask[]|undefined {
  if(input.options?.textMode!=='font'||!input.masks?.length||!input.text?.layer.rows.length)return input.masks;
  const removed=input.text.mask;
  if(!(removed instanceof Uint8Array)||removed.length!==input.width*input.height||removed.some(v=>v!==0&&v!==1))throw Error('缺少有效去字蒙版，不能清除旧文字的部件归属');
  if(!removed.some(Boolean))return input.masks;
  const kept:Array<{part:PartMask;index:number}>=[];let dropped=false;
  input.masks.forEach((part,index)=>{
    if(!(part.mask instanceof Uint8Array)||part.mask.length!==removed.length||part.mask.some(v=>v!==0&&v!==1))throw Error('部件掩码格式或二值像素无效');
    if(!part.mask.some((v,i)=>v&&removed[i])){kept.push({part,index});return;}
    const mask=part.mask.slice();for(let i=0;i<mask.length;i++)if(removed[i])mask[i]=0;
    if(mask.some(Boolean))kept.push({part:{...part,mask},index});else dropped=true;
  });
  return kept.map(({part,index})=>dropped?{...part,source:part.source??('mask-'+(index+1))}:part);
}

export function fillStructuredTextBackground(rgba:Uint8ClampedArray,mask:Uint8Array,w:number,h:number):Uint8ClampedArray {
  if(rgba.length!==w*h*4||mask.length!==w*h)throw Error('文字补底像素尺寸不一致');
  const out=rgba.slice(),seen=new Uint8Array(mask.length),queue=new Int32Array(mask.length);
  for(let start=0;start<mask.length;start++){
    if(!mask[start]||seen[start])continue;let head=0,count=1,left=w,top=h,right=0,bottom=0;queue[0]=start;seen[start]=1;
    while(head<count){const p=queue[head++],x=p%w,y=Math.floor(p/w);left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x+1);bottom=Math.max(bottom,y+1);
      for(const n of [x?p-1:-1,x<w-1?p+1:-1,y?p-w:-1,y<h-1?p+w:-1])if(n>=0&&mask[n]&&!seen[n]){seen[n]=1;queue[count++]=n;}
    }
    // 外圈稳健平面沿用拆件取色；排除其他授权区域，避免复制字迹与相邻图案形成轴向条纹。
    const pad=Math.max(3,Math.min(20,Math.round(Math.min(right-left,bottom-top)*.08))),step=Math.max(1,Math.ceil((right-left+bottom-top)/500));
    const samples:Array<{x:number;y:number;color:[number,number,number]}>=[],alphas:number[]=[];
    for(let y=Math.max(0,top-pad);y<Math.min(h,bottom+pad);y+=step)for(let x=Math.max(0,left-pad);x<Math.min(w,right+pad);x+=step){
      if(x>=left&&x<right&&y>=top&&y<bottom||mask[y*w+x])continue;const k=(y*w+x)*4;alphas.push(rgba[k+3]);
      if(rgba[k+3]>=200)samples.push({x,y,color:[rgba[k],rgba[k+1],rgba[k+2]]});
    }
    if(!alphas.length)throw Error('文字区域覆盖整图，无法从局部背景补底，请取消部分文字');
    alphas.sort((a,b)=>a-b);const alpha=alphas[Math.floor(alphas.length/2)];
    if(!samples.length&&alpha>=128)throw Error('文字外圈缺少可用背景，请缩小文字范围或使用 LaMa');
    const model=samples.length?fitTextBackground(samples,(left+right)/2,(top+bottom)/2,Math.max(1,(right-left)/2),Math.max(1,(bottom-top)/2)):()=>[0,0,0];
    for(let i=0;i<count;i++){const p=queue[i],color=model(p%w,Math.floor(p/w));for(let c=0;c<3;c++)out[p*4+c]=alpha<128?0:Math.round(color[c]);out[p*4+3]=alpha<128?0:alpha;}
  }
  return out;
}
