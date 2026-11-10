import type {PosterFont,PosterJob,PosterText,QuickElementItem} from './types';
import * as posterTextLayout from './poster/textLayout';

const cjk=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000\uff01-\uff60\uffe0-\uffe6]/u;
const name=(f:PosterFont)=>`${f.family} ${f.postScriptName} ${f.label}`;
const chinese=/CJK|(?:Sans|Serif)[ -]?(?:SC|TC|HK|JP|KR)\b|S Chinese|Source Han|思源|LXGW|霞鹜|WenKai|Smiley|得意|ZCOOL|站酷|HarmonyOS|MiSans|SimSun|宋体|SimHei|黑体|YaHei|雅黑|KaiShu|KaiTi|SongTi|MingTi|HeiTi|XingShu|CaoShu|LiShu|ShouXie|楷体|FangSong|仿宋|DengXian|等线|PingFang|苹方|中文|汉|华文|方正|汉仪|[宋明楷隶魏篆行草]|书法|手写|毛笔/i;
const open=/Source Han|思源|Noto|LXGW|霞鹜|WenKai|ChillLongCangKaiShu|寒蝉龙藏楷书|Smiley|得意|ZCOOL|站酷|Source Sans|Source Serif|Inter\b|Roboto|Open Sans|Lato\b|Playfair Display|Merriweather/i;
const free=/HarmonyOS|MiSans|Alimama DongFangDaKai|阿里妈妈东方大楷/i;
const preferred=(f:PosterFont)=>open.test(name(f))?0:free.test(name(f))?1:2;
export const partFontIsOpen=(f:PosterFont)=>open.test(name(f));
export const PART_FONT_LIMIT=24;
export const PART_FONT_STYLE_QUOTAS={song:6,kai:4,brush:6,hei:6,other:2,serif:8,sans:8,hand:6} as const;
// 绝对阈值保留自匹配校准；异款字体须明显优于兜底，且不超过拒绝上限，见 P12x 证据。
export const PART_FONT_MAX_DISTANCE=.73;
export const PART_FONT_FALLBACK_MARGIN=.05,PART_FONT_REJECT_DISTANCE=.9;
export const PART_FONT_OPEN_WEIGHT=.85,PART_FONT_FREE_WEIGHT=.93;
export const PART_FONT_GLYPH_LIMIT=512,PART_FONT_GLYPH_CACHE_LIMIT=32768;
export const PART_FONT_SCAN_BATCH=4;
export const PART_FONT_CLUSTER_SIZE_RATIO=1.4;
export const PART_FONT_MAX_INK_HEIGHT_RATIO=1.25;
export const PART_FONT_FIT_MIN_SCALE=.05,PART_FONT_FIT_MAX_SCALE=4;
export const PART_FONT_FIT_TOLERANCE_PX=2,PART_FONT_TITLE_MIN_AREA_RATIO=.55;
const excluded=/ToneOZ|Pinyin|拼音|注音|Zhuyin|Bopomofo|Ruby|Furigana|Wingdings|Webdings|Symbol|Dingbats|Icon|Emoji|Barcode/i;
export type PartFontStyle=keyof typeof PART_FONT_STYLE_QUOTAS;
/** 登记表将字重拆成独立 family；先剥离后缀，避免 Black/Bold 占满候选池。 */
export function partFontBaseFamily(family:string) {
  const words='extra[\\s_-]*light|ultra[\\s_-]*light|extra[\\s_-]*bold|semi[\\s_-]*bold|demi[\\s_-]*bold|demi[\\s_-]*light|hairline|regular|normal|medium|italic|oblique|black|heavy|light|thin|bold|book';
  let base=family.toLowerCase(),previous='';
  while(base!==previous){previous=base;base=base.replace(new RegExp(`(?:^|[\\s_-])(?:${words})(?=$|[\\s_-])`,'gi'),' ').replace(new RegExp(`(?:${words}|特粗|超粗|特细|超细|中等|常规|标准|粗体?|细体?|中体?)$`,'i'),'').trim();}
  return base.replace(/[\s_-]+/g,'');
}
export function partFontStyle(font:PosterFont,han:boolean):PartFontStyle {
  const n=name(font);
  if(han){
    if(/行|草|隶|魏|篆|书法|書法|手写|手寫|毛笔|毛筆|brush|calligraph|hand|xing(?:kai|shu)|caoshu|li(?:shu|su)|shouxie|KuaiLe|快乐/i.test(n))return 'brush';
    if(/楷|Kai(?:Shu|Ti)?|WenKai/i.test(n))return 'kai';
    if(/宋|明|Serif|Ming(?:Ti)?|SongTi|SimSun|FangSong|XiaoWei|小薇/i.test(n))return 'song';
    if(/黑|Sans|Hei(?:Ti)?|YaHei|MiSans|HarmonyOS|DengXian|等线|PingFang|苹方|Gothic|Smiley|得意/i.test(n))return 'hei';
  }else{
    if(/hand|script|brush|calligraph|chancery|cursive|Comic|Papyrus|Ink|Kristen|Kunstler/i.test(n))return 'hand';
    if(/sans|Arial|Helvetica|Inter\b|Roboto|Lato\b|Verdana|Tahoma|Calibri|Segoe|Gothic/i.test(n))return 'sans';
    if(/serif|Times|Georgia|Cambria|Garamond|Baskerville|Bodoni|Palatino|Book Antiqua|Playfair|Merriweather/i.test(n))return 'serif';
  }
  return 'other';
}
function fontWeight(f:PosterFont) {
  const n=f.family;return /black|heavy|特粗|超粗/i.test(n)?900:/extra[\s_-]*bold/i.test(n)?800:/semi[\s_-]*bold|demi[\s_-]*bold/i.test(n)?600:/bold|粗/i.test(n)?700:/medium|中(?:等|体)$|(?:^|[\s_-])中$/i.test(n)?500:/thin|hairline/i.test(n)?100:/extra[\s_-]*light|ultra[\s_-]*light/i.test(n)?200:/light|细/i.test(n)?300:f.weight??400;
}
/** 名称乱码只影响显示；登记 face/family 和保存字段仍保留原值。 */
export function partFontDisplayName(font:PosterFont) {
  const garbled=/_{2,}|[?\uFFFD\u0080-\u00bf]|[\u00c0-\u00ff]{2,}/u;
  const clean=(value:string)=>!!value.trim()&&!garbled.test(value);
  return clean(font.label)?font.label:clean(font.family)?font.family:font.postScriptName;
}
export const roundPartTextNumber=(n:number)=>Math.round(n*10)/10;
const uniqueGlyphs=(text:string)=>[...new Set([...text].filter(c=>! /\s/u.test(c)))];
const checkedGlyphs=(text:string)=>uniqueGlyphs(text).slice(0,PART_FONT_GLYPH_LIMIT);
type GlyphProbe={covered:boolean;inkRatio:number};
/** 同一探测实现供主线程降级与 OffscreenCanvas 使用，避免慢字体的原生测量阻塞界面。 */
function createGlyphProbe(context:()=>CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D,limit:number) {
  const glyphCache=new Map<string,GlyphProbe>(),genericGlyphCache=new Map<string,{metrics:TextMetrics;pixels?:Uint8ClampedArray}>();
  let probe:CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D|null=null;
  return function(font:PosterFont,glyph:string) {
    const key=JSON.stringify([font.family,font.postScriptName,font.weight??400,font.style??'normal',glyph]);
    const cached=glyphCache.get(key);if(cached){glyphCache.delete(key);glyphCache.set(key,cached);return cached;}
    probe??=context();
    const ctx=probe,size=48,css=`${font.style??'normal'} ${font.weight??400} ${size}px`,family=`"${font.family.replace(/["\\]/g,'')}"`;
    const signature=(stack:string)=>{ctx.clearRect(0,0,144,144);ctx.font=`${css} ${stack}`;ctx.textAlign='left';ctx.textBaseline='alphabetic';ctx.fillText(glyph,24,86);return ctx.getImageData(0,0,144,144).data;};
    let covered=false;
    const metricKeys=['width','actualBoundingBoxLeft','actualBoundingBoxRight','actualBoundingBoxAscent','actualBoundingBoxDescent'] as const;
    for(const generic of ['serif','sans-serif']){
      const key=JSON.stringify([css,generic,glyph]);let fallback=genericGlyphCache.get(key);
      if(!fallback){ctx.font=`${css} ${generic}`;fallback={metrics:ctx.measureText(glyph)};}
      genericGlyphCache.delete(key);genericGlyphCache.set(key,fallback);while(genericGlyphCache.size>128)genericGlyphCache.delete(genericGlyphCache.keys().next().value!);
      ctx.font=`${css} ${family}, ${generic}`;const metrics=ctx.measureText(glyph);
      // 度量不同即可证明不是该通用族的回退；度量相同仍逐像素核对，不能把等宽字形漏掉。
      if(metricKeys.some(k=>metrics[k]!==fallback.metrics[k])){covered=true;continue;}
      fallback.pixels??=signature(generic);
      const actual=signature(`${family}, ${generic}`),a=new Uint32Array(actual.buffer,actual.byteOffset,actual.length/4),b=new Uint32Array(fallback.pixels.buffer,fallback.pixels.byteOffset,fallback.pixels.length/4);
      if(a.some((v,i)=>v!==b[i]))covered=true;
    }
    ctx.font=`${css} ${family}`;const m=ctx.measureText(glyph),inkRatio=(m.actualBoundingBoxAscent+m.actualBoundingBoxDescent)/size;
    const result={covered,inkRatio};glyphCache.set(key,result);while(glyphCache.size>limit)glyphCache.delete(glyphCache.keys().next().value!);
    return result;
  };
}
const glyphCache=new Map<string,GlyphProbe>();
const glyphKey=(font:PosterFont,glyph:string)=>JSON.stringify([font.family,font.postScriptName,font.weight??400,font.style??'normal',glyph]);
const rememberGlyph=(key:string,result:GlyphProbe)=>{glyphCache.delete(key);glyphCache.set(key,result);while(glyphCache.size>PART_FONT_GLYPH_CACHE_LIMIT)glyphCache.delete(glyphCache.keys().next().value!);};
const localGlyphProbe=createGlyphProbe(()=>{const canvas=document.createElement('canvas');canvas.width=144;canvas.height=144;return canvas.getContext('2d',{willReadFrequently:true})!;},PART_FONT_GLYPH_CACHE_LIMIT);
function probeGlyph(font:PosterFont,glyph:string) {
  const key=glyphKey(font,glyph),cached=glyphCache.get(key);if(cached){rememberGlyph(key,cached);return cached;}
  const result=localGlyphProbe(font,glyph);rememberGlyph(key,result);return result;
}
const glyphWorkers:Worker[]=[];let workerFailed=false,workerRequest=0;
const glyphRequests=new Map<number,{fonts:PosterFont[];resolve:(fonts:PosterFont[])=>void;reject:(reason:unknown)=>void}>();
async function scanGlyphsInWorker(fonts:PosterFont[],text:string,allowMissing:boolean,signal?:AbortSignal,slot?:number):Promise<PosterFont[]|undefined> {
  if(slot===undefined&&fonts.length<128||workerFailed||typeof Worker==='undefined'||typeof OffscreenCanvas==='undefined')return;
  if(slot===undefined){
    const groups=await Promise.all([0,1].map(index=>scanGlyphsInWorker(fonts.filter((_,i)=>i%2===index),text,allowMissing,signal,index)));
    return groups.every((group):group is PosterFont[]=>!!group)?groups.flat():undefined;
  }
  try{
    let glyphWorker=glyphWorkers[slot];
    if(!glyphWorker){
      glyphWorker=glyphWorkers[slot]=new Worker(new URL('./partsFontMatch.ts',import.meta.url),{type:'module'});
      glyphWorker.onmessage=({data}:{data:{id:number;batch?:Array<[number,string,GlyphProbe]>;supported?:number[]}})=>{
        const request=glyphRequests.get(data.id);if(!request)return;
        for(const [index,glyph,result] of data.batch??[])rememberGlyph(glyphKey(request.fonts[index],glyph),result);
        if(data.supported){glyphRequests.delete(data.id);request.resolve(data.supported.map(index=>request.fonts[index]));}
      };
      glyphWorker.onerror=event=>{event.preventDefault();workerFailed=true;for(const worker of glyphWorkers)worker.terminate();glyphWorkers.length=0;for(const request of glyphRequests.values())request.reject(Error('字体覆盖探测 Worker 不可用'));glyphRequests.clear();};
    }
    signal?.throwIfAborted();const id=++workerRequest;
    const aborted=()=>{glyphRequests.get(id)?.reject(signal!.reason);glyphRequests.delete(id);};
    try{return await new Promise<PosterFont[]>((resolve,reject)=>{glyphRequests.set(id,{fonts,resolve,reject});signal?.addEventListener('abort',aborted,{once:true});glyphWorker!.postMessage({id,fonts,glyphs:checkedGlyphs(text),allowMissing});});}
    finally{signal?.removeEventListener('abort',aborted);glyphRequests.delete(id);}
  }catch{signal?.throwIfAborted();workerFailed=true;}
}
// 同文件 module Worker 保持同源，沿用桌面 CSP，无需放开 blob 或脚本权限。
if(typeof document==='undefined'&&typeof self!=='undefined'){
  const probe=createGlyphProbe(()=>new OffscreenCanvas(144,144).getContext('2d',{willReadFrequently:true})!,PART_FONT_GLYPH_CACHE_LIMIT);
  const scope=self as unknown as {onmessage:((event:MessageEvent<{id:number;fonts:PosterFont[];glyphs:string[];allowMissing:boolean}>)=>void)|null;postMessage:(message:unknown)=>void};
  scope.onmessage=({data:{id,fonts,glyphs,allowMissing}})=>{
    let batch:Array<[number,string,GlyphProbe]>=[];const first:number[]=[],supported:number[]=[];
    const flush=()=>{if(batch.length){scope.postMessage({id,batch});batch=[];}};
    const check=(index:number,glyph:string)=>{const result=probe(fonts[index],glyph);batch.push([index,glyph,result]);if(batch.length>=32)flush();return result;};
    for(let index=0;index<fonts.length;index++)if(allowMissing||!glyphs.length||check(index,glyphs[0]).covered)first.push(index);
    for(const index of first)if(glyphs.every(glyph=>{const result=check(index,glyph);return (allowMissing||result.covered)&&result.inkRatio<=PART_FONT_MAX_INK_HEIGHT_RATIO;}))supported.push(index);
    flush();scope.postMessage({id,supported});
  };
}
/** Canvas 只能检测浏览器回退，不能代替 PDF 的精确 face/cmap 核验。超长文本提示检查上限。 */
export function partFontCoversText(font:PosterFont,text:string) {
  return typeof document==='undefined'||checkedGlyphs(text).every(c=>probeGlyph(font,c).covered);
}
export function partFontHasNormalMetrics(font:PosterFont,text:string) {
  return typeof document==='undefined'||checkedGlyphs(text).every(c=>probeGlyph(font,c).inkRatio<=PART_FONT_MAX_INK_HEIGHT_RATIO);
}
const safeFont=(f:PosterFont,text:string)=>!excluded.test(name(f))&&partFontHasNormalMetrics(f,text);
/** 专用脚本含拉丁字形不等于拉丁字体；CJK 名称仍交原中文规则与字形覆盖检查。 */
export function partFontLatinEligible(f:PosterFont) {
  const family=partFontBaseFamily(f.family);
  return !/^noto(?:sans|serif|kufi|naskh)/i.test(family)||/^noto(?:sans|serif)(?:display|(?:cjk)?(?:sc|tc|hk|jp|kr))?$/i.test(family);
}
const languageFont=(f:PosterFont,han:boolean)=>han||!chinese.test(name(f))&&partFontLatinEligible(f);
const missingGlyphs=(f:PosterFont,text:string)=>typeof document==='undefined'?[]:checkedGlyphs(text).filter(c=>!probeGlyph(f,c).covered);
const limitNotice=(text:string)=>uniqueGlyphs(text).length>PART_FONT_GLYPH_LIMIT?`；全文超过 ${PART_FONT_GLYPH_LIMIT} 个不同字符，仅检查前 ${PART_FONT_GLYPH_LIMIT} 个非空白字符`:'';
const withLimitNotice=(notice:string|undefined,text:string)=>(notice??'').replace(/；全文超过 \d+ 个不同字符，仅检查前 \d+ 个非空白字符/g,'')+limitNotice(text);
/** 原生登记无字符表；候选必须通过逐字覆盖和异常墨迹检查，支持桩只替代覆盖检测。 */
export function partFontCandidates(text:string,fonts:PosterFont[],supports?:(font:PosterFont)=>boolean) {
  const han=cjk.test(text),styles:PartFontStyle[]=han?['song','kai','brush','hei','other']:['serif','sans','hand','other'];
  const groups=new Map<string,PosterFont[]>();
  for(const f of fonts.filter(f=>!excluded.test(name(f))&&languageFont(f,han)&&(supports?supports(f):partFontCoversText(f,checkedGlyphs(text)[0]??'')&&partFontCoversText(f,text))&&partFontHasNormalMetrics(f,text))){
    const base=partFontBaseFamily(f.family);groups.set(base,[...(groups.get(base)??[]),f]);
  }
  const pools=styles.map(style=>{
    const families=[...groups.values()].filter(fs=>partFontStyle(fs[0],han)===style);
    const licensed=families.some(fs=>fs.some(f=>preferred(f)<2));
    return families.map(fs=>{
      const eligible=licensed?fs.filter(f=>preferred(f)<2):fs;
      return [400,700].map(weight=>[...eligible].sort((a,b)=>Number(a.style==='italic')-Number(b.style==='italic')||Math.abs(fontWeight(a)-weight)-Math.abs(fontWeight(b)-weight)||preferred(a)-preferred(b))[0]).filter((f,i,all):f is PosterFont=>!!f&&all.indexOf(f)===i);
    }).filter(fs=>fs.length).sort((a,b)=>preferred(a[0])-preferred(b[0]));
  });
  const chosen:PosterFont[]=[],remaining:PosterFont[][]=[];
  pools.forEach((pool,i)=>{
    // 每家族常规/粗档成对入池，避免粗标题只与常规字重比较。
    const ordered=pool.flat(),quota=PART_FONT_STYLE_QUOTAS[styles[i]];
    chosen.push(...ordered.slice(0,quota));remaining.push(ordered.slice(quota));
  });
  // 空缺名额轮流分给仍有候选的风格，总量保持有界。
  while(chosen.length<PART_FONT_LIMIT&&remaining.some(pool=>pool.length))for(const pool of remaining){if(pool.length&&chosen.length<PART_FONT_LIMIT)chosen.push(pool.shift()!);}
  return chosen.slice(0,PART_FONT_LIMIT);
}
/** 第一阶段仍按风格选常规/粗体；只为入围家族补实际登记的中等/中粗 face，不伪造加粗。 */
export function partFontWeightCandidates(fonts:PosterFont[],selected:PosterFont[]) {
  const result=[...selected];
  for(const seed of selected){
    const family=partFontBaseFamily(seed.family);
    for(const weight of [500,600,700]){
      const face=fonts.find(f=>partFontBaseFamily(f.family)===family&&(f.style??'normal')===(seed.style??'normal')&&f.weight===weight);
      if(face&&!result.includes(face))result.push(face);
    }
  }
  return result;
}
/** 面积/周长适合匀线宽的黑体、无衬线；书写字体的粗细变化不能当作字重证据。 */
export function partFontWeightComparable(font:PosterFont,han:boolean) {
  return ['hei','sans'].includes(partFontStyle(font,han));
}
export type PartFontInkFeatures={hasInk:boolean;strokeWidth:number;density:number;box:[number,number,number,number]};
/** 用局部底色的反差分离深/浅墨迹；2×面积/四邻域周长近似笔画宽度，再除墨迹短轴以消除字号影响。 */
export function partFontInkFeatures(pixels:Uint8ClampedArray,width:number,height:number):PartFontInkFeatures {
  const empty:PartFontInkFeatures={hasInk:false,strokeWidth:0,density:0,box:[0,0,width,height]};
  if(!width||!height||pixels.length<width*height*4)return empty;
  const rgb=(n:number,k:number)=>pixels[n*4+k]*pixels[n*4+3]/255+255-pixels[n*4+3],edges:number[][]=[[],[],[]];
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(!x||!y||x===width-1||y===height-1)for(let k=0;k<3;k++)edges[k].push(rgb(y*width+x,k));
  const bg=edges.map(a=>a.sort((a,b)=>a-b)[Math.floor(a.length/2)]),diff=new Uint8Array(width*height),hist=new Uint32Array(256);
  let total=0;
  for(let n=0;n<diff.length;n++){const r=rgb(n,0)-bg[0],g=rgb(n,1)-bg[1],b=rgb(n,2)-bg[2];diff[n]=Math.round(Math.sqrt((r*r+g*g+b*b)/3));hist[diff[n]]++;total+=diff[n];}
  let count=0,sum=0,best=-1,threshold=16;
  for(let n=0;n<255;n++){count+=hist[n];sum+=n*hist[n];if(!count||count===diff.length)continue;const v=count*(diff.length-count)*(sum/count-(total-sum)/(diff.length-count))**2;if(v>best){best=v;threshold=Math.max(16,n);}}
  const mask=diff.map(v=>v>threshold?1:0);let area=0,perimeter=0,left=width,right=-1,top=height,bottom=-1;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){const n=y*width+x;if(!mask[n])continue;
    // 单独噪点不参与笔画宽度，也不扩大墨迹框。
    if(!(x&&mask[n-1]||x+1<width&&mask[n+1]||y&&mask[n-width]||y+1<height&&mask[n+width]))continue;
    area++;left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
    perimeter+=Number(!x||!mask[n-1])+Number(x+1===width||!mask[n+1])+Number(!y||!mask[n-width])+Number(y+1===height||!mask[n+width]);
  }
  if(area<4||!perimeter)return empty;
  const w=right-left+1,h=bottom-top+1;
  return {hasInk:true,strokeWidth:2*area/perimeter/Math.min(w,h),density:area/(w*h),box:[left,top,w,h]};
}
export function partFontStrokeDistance(a:PartFontInkFeatures,b:PartFontInkFeatures) {
  if(!a.hasInk||!b.hasInk)return 0;
  const relative=(x:number,y:number)=>Math.abs(x-y)/Math.max(x,y,1e-6);
  return .8*relative(a.strokeWidth,b.strokeWidth)+.2*relative(a.density,b.density);
}
const PART_FONT_STROKE_WEIGHT=.45;
async function partFontInkSource(t:PosterText,job:PosterJob) {
  if(typeof document==='undefined'||typeof Image==='undefined')return;
  if(!t.sourceBox.every(Number.isFinite)||t.sourceBox[2]<=0||t.sourceBox[3]<=0)return;
  // 复用排字模块已有的安全字节加载；无图像读取能力时不制造笔画宽度证据。
  const loadSource=Reflect.get(posterTextLayout,'loadPosterImage') as typeof posterTextLayout.loadPosterImage;
  if(typeof loadSource!=='function')return;
  const image=await loadSource(job.sourceSrc!),[x,y,w,h]=t.sourceBox,scale=Math.min(1,1024/Math.max(w,h));
  const c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*scale));c.height=Math.max(1,Math.round(h*scale));
  c.getContext('2d')!.drawImage(image,x,y,w,h,0,0,c.width,c.height);
  let canvas=c;
  if(Math.abs(t.rotationDeg||0)===90){canvas=document.createElement('canvas');canvas.width=c.height;canvas.height=c.width;const ctx=canvas.getContext('2d')!;ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(-(t.rotationDeg||0)*Math.PI/180);ctx.drawImage(c,-c.width/2,-c.height/2);}
  return partFontInkFeatures(canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height);
}
function partFontRenderedInk(t:PosterText,font:PosterFont,target:PartFontInkFeatures) {
  const c=document.createElement('canvas'),ctx=c.getContext('2d',{willReadFrequently:true})!,vertical=t.orientation==='vertical',size=48;
  const nominal=Number.isFinite(t.fontSizePx)&&t.fontSizePx>0?t.fontSizePx:48,lineHeight=Number.isFinite(t.lineHeightPx)&&t.lineHeightPx>0?t.lineHeightPx:nominal*1.2,spacing=Number.isFinite(t.letterSpacingPx)?t.letterSpacingPx:0;
  const css=`${font.style??'normal'} ${font.weight??400} ${size}px "${font.family.replace(/["\\]/g,'')}"`;
  ctx.font=css;ctx.letterSpacing=`${vertical?0:spacing*size/nominal}px`;
  const lines=t.confirmedText.split('\n'),runs=vertical?lines.flatMap((line,j)=>[...line].map((text,i)=>({text,x:-j*lineHeight*size/nominal,y:i*size*(1+spacing/nominal)}))):lines.map((text,i)=>({text,x:0,y:i*lineHeight*size/nominal}));
  const metrics=runs.map(r=>ctx.measureText(r.text)),left=Math.min(...runs.map((r,i)=>r.x-metrics[i].actualBoundingBoxLeft)),right=Math.max(...runs.map((r,i)=>r.x+metrics[i].actualBoundingBoxRight)),top=Math.min(...runs.map((r,i)=>r.y-metrics[i].actualBoundingBoxAscent)),bottom=Math.max(...runs.map((r,i)=>r.y+metrics[i].actualBoundingBoxDescent));
  if(![left,right,top,bottom].every(Number.isFinite)||right<=left||bottom<=top)return partFontInkFeatures(new Uint8ClampedArray(),0,0);
  // 以原稿墨迹短轴的实际像素栅格比较，避免 48px 字体与 12px 截图抗锯齿密度不同。
  const scale=Math.min(2,Math.min(target.box[2],target.box[3])/Math.max(1,Math.min(right-left,bottom-top)));
  c.width=Math.max(1,Math.ceil((right-left)*scale)+4);c.height=Math.max(1,Math.ceil((bottom-top)*scale)+4);
  ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.translate(2,2);ctx.scale(scale,scale);ctx.font=css;ctx.letterSpacing=`${vertical?0:spacing*size/nominal}px`;ctx.fillStyle='#000';runs.forEach(r=>ctx.fillText(r.text,r.x-left,r.y-top));
  return partFontInkFeatures(ctx.getImageData(0,0,c.width,c.height).data,c.width,c.height);
}
export function partFontFallback(text:string,fonts:PosterFont[],supports=(f:PosterFont)=>partFontCoversText(f,text)) {
  const han=cjk.test(text);
  const available=fonts.filter(f=>!excluded.test(name(f))&&supports(f)&&partFontHasNormalMetrics(f,text));
  for(const pattern of standardFallbacks(han)){const found=available.find(f=>pattern.test(f.family)||pattern.test(f.postScriptName));if(found)return found;}
  return available.find(f=>han?chinese.test(name(f)):languageFont(f,han))??(typeof document!=='undefined'?available[0]:undefined);
}
const standardFallbacks=(han:boolean)=>han?[/^(SimSun|宋体)$/i,/^(?:NSimSun|新宋体|Songti(?: SC)?|STSong)$/i,/^(?:Noto ?Serif(?: ?CJK)? ?SC|Source ?Han ?Serif ?(?:CN|SC))$/i,/^(?:Microsoft ?YaHei|微软雅黑)$/i,/^(?:Noto ?Sans(?: ?CJK)? ?SC|Source ?Han ?Sans ?(?:CN|SC)|HarmonyOS ?Sans ?SC)$/i,/^(?:SimHei|黑体|DengXian|等线|PingFang ?SC)$/i]:
  [/^Times ?New ?Roman(?:PSMT)?$/i,/^Liberation ?Serif$/i,/^Noto ?Serif$/i,/^Source ?Serif(?: ?4)?$/i,/^(?:Georgia|Cambria)$/i,/^Arial(?:MT)?$/i,/^(?:Helvetica|Liberation ?Sans)$/i,/^Noto ?Sans$/i,/^(?:Inter(?: UI)?|Roboto|Segoe ?UI|Calibri|Tahoma|Verdana)$/i];
const fallbackNotice=(font:PosterFont|undefined,text:string)=>font&&!standardFallbacks(cjk.test(text)).some(p=>p.test(font.family)||p.test(font.postScriptName))?`；常见标准字体不可用，已用本机替代字体 ${partFontDisplayName(font)}，请检查字形`:'';
/** 未知装饰风格和书写字体同样只接受绝对命中；常规宋/黑/楷和西文衬线不受影响。 */
export function partFontIsDecorative(font:PosterFont) {
  return /ZCOOL|站酷|KuaiLe|KuHei|qingkehuangyou|黄油|文艺|wenyi|(?:^|[\s_-])gdh(?:$|[\s_-])|851CHIKARA/i.test(name(font))||['brush','hand','other'].includes(partFontStyle(font,chinese.test(name(font))));
}
/** 手选仍优先保留；缺失或卸载的字体改用本机兜底，不丢文字。 */
export function ensurePartTextFont(t:PosterText,fonts:PosterFont[]):PosterText {
  const installed=fonts.find(f=>f.postScriptName===t.fontPostScriptName&&(!t.fontFamily||f.family===t.fontFamily));
  const missing=installed?missingGlyphs(installed,t.confirmedText):[],usable=installed&&safeFont(installed,t.confirmedText)&&!missing.length;
  const f=usable?installed:partFontFallback(t.confirmedText,fonts)??installed;
  const reason=!installed?'字体不可用':missing.length?`字体缺少字形「${missing.join('')}」`:'字体为注音、符号或墨迹异常字体';
  const notice=!usable?`${reason}${f&&f!==installed?`，已自动替换为本机字体：${partFontDisplayName(f)}`:'，没有覆盖全文的可用兜底，导出可能失败或出现方框'}`:t.partsFontNotice;
  return {...t,...(f?{fontPostScriptName:f.postScriptName,fontFamily:f.family,fontWeight:f.weight??400,fontStyle:f.style??'normal',fontConfirmed:true}:{}),
    confirmed:true,fontSizePx:roundPartTextNumber(t.fontSizePx),lineHeightPx:roundPartTextNumber(t.lineHeightPx),baselinePx:roundPartTextNumber(t.baselinePx),
    partsFontNotice:withLimitNotice((notice??'')+(!usable?fallbackNotice(f,t.confirmedText):''),t.confirmedText)};
}
const pause=()=>new Promise<void>(resolve=>setTimeout(resolve,0));
type Match={font:PosterFont;distance:number;rawDistance?:number;hasInk?:boolean;strokeDistance?:number};
type Ranking={matches:Match[];fallback?:Match};
const cache=new Map<string,{source:string;key:string;ranking:Ranking}>();
/** 每次只比较一个字体，复用海报边缘算法；拆件独立加权，不改变海报匹配行为。 */
async function rankPartFonts(item:QuickElementItem,t:PosterText,job:PosterJob,fonts:PosterFont[],signal?:AbortSignal,allowMissing=false):Promise<Ranking> {
  const supported=new Set<PosterFont>(),han=cjk.test(t.confirmedText),firstGlyph=checkedGlyphs(t.confirmedText)[0]??'';
  async function scan(pool:PosterFont[],accept:(font:PosterFont)=>boolean){
    const found:PosterFont[]=[];let start=0;
    for(let i=0;i<pool.length;i++){
      if(i%PART_FONT_SCAN_BATCH===0||performance.now()-start>=8){await pause();start=performance.now();}
      signal?.throwIfAborted();if(accept(pool[i]))found.push(pool[i]);
    }
    return found;
  }
  // 中文名称可能只有拼音或乱码：先对整表测首字，再逐字校验通过者，均分片让出主线程。
  const scanPool=fonts.filter(f=>!excluded.test(name(f))&&languageFont(f,han));
  let covered=await scanGlyphsInWorker(scanPool,t.confirmedText,allowMissing,signal);
  if(!covered){const firstPass=await scan(scanPool,f=>allowMissing||partFontCoversText(f,firstGlyph));covered=await scan(firstPass,f=>(allowMissing||partFontCoversText(f,t.confirmedText))&&safeFont(f,t.confirmedText));}
  for(const font of covered)supported.add(font);
  const shortlist=partFontCandidates(t.confirmedText,fonts,f=>supported.has(f));
  // 许可优先级仍参与评分；本机标准 UI 字体也必须能参与精排，不能因开源黑体存在而漏掉原稿字形。
  const sans=partFontFallback(t.confirmedText,fonts.filter(f=>partFontStyle(f,han)===(han?'hei':'sans')),f=>supported.has(f));
  const coarse=sans&&!shortlist.includes(sans)?[...shortlist,sans]:[...shortlist];
  const sansBold=sans&&covered.find(f=>partFontBaseFamily(f.family)===partFontBaseFamily(sans.family)&&f.weight===700&&(f.style??'normal')==='normal');
  if(sansBold&&!coarse.includes(sansBold))coarse.push(sansBold);
  const weightSeeds=coarse.filter(f=>partFontWeightComparable(f,han));
  const candidates=[...coarse,...partFontWeightCandidates(covered,weightSeeds).filter(f=>!coarse.includes(f))];
  // 扫描已分片完成；复用覆盖缓存挑兜底，避免为相对比对再次同步探测全登记表。
  const fallback=partFontFallback(t.confirmedText,fonts,f=>supported.has(f)&&(!allowMissing||partFontCoversText(f,t.confirmedText)));
  const key=JSON.stringify([t.confirmedText,t.sourceBox,t.orientation,t.rotationDeg,t.letterSpacingPx,t.lineHeightPx,t.fontSizePx,candidates.map(f=>[f.postScriptName,f.family,f.weight,f.style,preferred(f)]),fallback&&[fallback.postScriptName,fallback.family,fallback.weight,fallback.style],allowMissing]),id=item.id+':'+t.id;
  const hit=cache.get(id);if(hit&&hit.source===job.sourceSrc&&hit.key===key){cache.delete(id);cache.set(id,hit);return hit.ranking;}
  const ranking:Ranking={matches:[]},pool=fallback&&!coarse.includes(fallback)?[...coarse,fallback]:[...coarse],coarseCount=pool.length;
  const sourceInk=await partFontInkSource(t,job);
  for(let index=0;index<pool.length;index++){
    const font=pool[index];
    await pause();signal?.throwIfAborted();
    // Worker 的字体缓存不在主线程；先单独预热候选，避免冷字形测量与边缘计算合成一个长任务。
    if(typeof document!=='undefined'){
      const ctx=document.createElement('canvas').getContext('2d')!;ctx.font=`${font.style??'normal'} ${font.weight??400} 48px "${font.family.replace(/["\\]/g,'')}"`;ctx.measureText(t.confirmedText);
      await pause();signal?.throwIfAborted();
    }
    const [shape]=await posterTextLayout.matchPosterFonts(t,job,[font],{orientation:t.orientation,tightInk:true});
    const strokeDistance=sourceInk?.hasInk&&partFontWeightComparable(font,han)?partFontStrokeDistance(sourceInk,partFontRenderedInk(t,font,sourceInk)):undefined;
    // 只加不匹配惩罚，不放宽原绝对/相对接受阈值；同字号簇随后用同一 face（含字重）合并证据。
    const match=shape&&{...shape,strokeDistance,distance:shape.distance+(strokeDistance??0)*PART_FONT_STROKE_WEIGHT};
    if(match&&Number.isFinite(match.distance)){
      if(font===fallback)ranking.fallback=match; // 兜底始终保存未加权距离，候选许可优先级不影响它。
      if(candidates.includes(font))ranking.matches.push({...match,rawDistance:match.distance,distance:match.distance*(preferred(font)===0?PART_FONT_OPEN_WEIGHT:preferred(font)===1?PART_FONT_FREE_WEIGHT:1)});
    }
    if(index===coarseCount-1){
      // 先用常规/粗体比较家族；只为最接近的两家黑体/无衬线及标准 UI 家族补中粗 face。
      // 避免给全部风格逐一扩四档，拖慢 OCR 后首屏；比较的仍全部是登记表原 face。
      const families=new Set<string>(),seeds:PosterFont[]=[];
      for(const m of [...ranking.matches].sort((a,b)=>a.distance-b.distance)){if(!partFontWeightComparable(m.font,han))continue;const base=partFontBaseFamily(m.font.family);if(families.has(base))continue;families.add(base);seeds.push(m.font);if(families.size===2)break;}
      if(sans&&!seeds.includes(sans))seeds.push(sans);
      for(const face of partFontWeightCandidates(covered,seeds))if(!pool.includes(face))pool.push(face);
    }
  }
  ranking.matches.sort((a,b)=>a.distance-b.distance);
  cache.delete(id);cache.set(id,{source:job.sourceSrc!,key,ranking});while(cache.size>64)cache.delete(cache.keys().next().value!);
  return ranking;
}
export async function matchPartFonts(item:QuickElementItem,t:PosterText,job:PosterJob,fonts:PosterFont[],signal?:AbortSignal):Promise<Match[]> {
  return (await rankPartFonts(item,t,job,fonts,signal)).matches;
}
/** 与 renderText 相同的逐字竖排、基线、字距和先局部旋转再平移；自动匹配与合并补行共用。 */
export async function fitPartText(t:PosterText):Promise<PosterText> {
  if(typeof document==='undefined'||!Number.isFinite(t.fontSizePx)||t.fontSizePx<=0)return t;
  const ctx=document.createElement('canvas').getContext('2d')!,vertical=t.orientation==='vertical';
  const css=(s:PosterText)=>`${s.fontStyle??'normal'} ${s.fontWeight??400} ${s.fontSizePx}px "${(s.fontFamily||s.fontPostScriptName).replace(/["\\]/g,'')}"`;
  await document.fonts.load(css(t),t.confirmedText);
  function bounds(s:PosterText){
    ctx.font=css(s);ctx.textAlign=s.align??'left';ctx.textBaseline='alphabetic';ctx.letterSpacing=`${vertical?0:s.letterSpacingPx||0}px`;
    const lines=s.confirmedText.replace(/\r\n?/g,'\n').split('\n'),runs=vertical?lines.flatMap((line,j)=>[...line].map((text,i)=>({text,x:-j*s.lineHeightPx,y:i*(s.fontSizePx+(s.letterSpacingPx||0))}))):lines.map((text,i)=>({text,x:0,y:i*s.lineHeightPx}));
    const metrics=runs.map(r=>ctx.measureText(r.text));
    const left=Math.min(...runs.map((r,i)=>r.x-metrics[i].actualBoundingBoxLeft)),right=Math.max(...runs.map((r,i)=>r.x+metrics[i].actualBoundingBoxRight));
    const top=Math.min(...runs.map((r,i)=>s.baselinePx+r.y-metrics[i].actualBoundingBoxAscent)),bottom=Math.max(...runs.map((r,i)=>s.baselinePx+r.y+metrics[i].actualBoundingBoxDescent));
    const angle=(s.rotationDeg||0)*Math.PI/180,c=Math.cos(angle),d=Math.sin(angle),points=[[left,top],[right,top],[right,bottom],[left,bottom]].map(([x,y])=>[c*x-d*y,d*x+c*y]);
    return {left:Math.min(...points.map(p=>p[0])),right:Math.max(...points.map(p=>p[0])),top:Math.min(...points.map(p=>p[1])),bottom:Math.max(...points.map(p=>p[1]))};
  }
  const [x,y,w,h]=t.sourceBox,b= bounds(t),width=b.right-b.left,height=b.bottom-b.top;
  if(!(width>0&&height>0&&w>0&&h>0))return t;
  const scale=Math.max(PART_FONT_FIT_MIN_SCALE,Math.min(PART_FONT_FIT_MAX_SCALE,w/width,h/height));
  // 向下取一位小数，避免字号四舍五入造成超框；行高和基线仍为实际字号的同一比例。
  const resize=(size:number):PosterText=>{const ratio=size/t.fontSizePx;return {...t,fontSizePx:size,lineHeightPx:roundPartTextNumber(t.lineHeightPx*ratio),baselinePx:roundPartTextNumber(t.baselinePx*ratio)};};
  let fitted=resize(Math.max(.1,Math.floor(t.fontSizePx*scale*10)/10)),ink=bounds(fitted);
  // 字距不随字号改变，复测并有界收缩；仍遵守最小缩放限制。
  for(let i=0;i<6&&(ink.right-ink.left>w||ink.bottom-ink.top>h);i++){
    const factor=Math.min(w/(ink.right-ink.left),h/(ink.bottom-ink.top));
    const size=Math.max(.1,Math.ceil(t.fontSizePx*PART_FONT_FIT_MIN_SCALE*10)/10,Math.floor((fitted.fontSizePx*factor-.1)*10)/10);
    if(size>=fitted.fontSizePx)break;fitted=resize(size);ink=bounds(fitted);
  }
  return {...fitted,transform:[1,0,0,1,roundPartTextNumber(x+(w-ink.right-ink.left)/2),roundPartTextNumber(y+(h-ink.bottom-ink.top)/2)]};
}
const acceptDistance=(distance:number,fallback?:number)=>distance<=PART_FONT_REJECT_DISTANCE&&(distance<=PART_FONT_MAX_DISTANCE||fallback!==undefined&&distance<=fallback-PART_FONT_FALLBACK_MARGIN);
const acceptMatch=(match:Match,fallback?:number)=>match.hasInk!==false&&(partFontIsDecorative(match.font)?(match.rawDistance??match.distance)<=PART_FONT_MAX_DISTANCE:acceptDistance(match.distance,fallback));
/** 候选已经按距离排序；首个装饰候选被拒绝后仍继续查普通候选。 */
export const selectPartFontMatch=(matches:Match[],fallback?:number)=>matches.find(match=>acceptMatch(match,fallback));
export async function autoMatchPartFonts(item:QuickElementItem,job:PosterJob,fonts:PosterFont[],signal?:AbortSignal) {
  const rows:Array<{original:PosterText;matches:Match[];match?:Match;fallback?:Match;accepted:boolean;hasInk?:boolean;font?:PosterFont;notice:string}>=[];
  for(const t of item.textConversion?.texts??[]){
    let ranking:Ranking={matches:[]};
    try{ranking=await rankPartFonts(item,t,job,fonts,signal);}catch{signal?.throwIfAborted();}
    const {matches,fallback}=ranking,best=selectPartFontMatch(matches,fallback?.distance),hasInk=best?.hasInk??matches[0]?.hasInk??fallback?.hasInk;
    const accepted=!!best;
    let f=accepted?best.font:fallback?.font??partFontFallback(t.confirmedText,fonts);
    if(!f){
      let nearest:Match[]=[];try{nearest=(await rankPartFonts(item,t,job,fonts,signal,true)).matches;}catch{signal?.throwIfAborted();}
      f=nearest[0]?.font??fonts.find(f=>safeFont(f,t.confirmedText)&&languageFont(f,cjk.test(t.confirmedText)));
    }
    rows.push({original:t,matches,match:best,fallback,accepted,hasInk,font:f,notice:f?`${accepted?'字体候选':'未找到更接近的字体，已用兜底'}：${partFontDisplayName(f)}（可调整）${accepted?'':fallbackNotice(f,t.confirmedText)}`:'没有覆盖全文的可用字体，导出可能失败或出现方框（可调整）'});
    await pause();signal?.throwIfAborted();
  }
  const directions=new Map<string,typeof rows>();
  for(const row of rows){const t=row.original,key=`${t.orientation??'horizontal'}:${((t.rotationDeg||0)%180+180)%180}`;directions.set(key,[...(directions.get(key)??[]),row]);}
  for(const group of directions.values()){
    const sorted=[...group].sort((a,b)=>a.original.fontSizePx-b.original.fontSizePx),clusters:Array<typeof rows>=[];
    for(const row of sorted){const last=clusters[clusters.length-1],previous=last?.[last.length-1];if(previous&&row.original.fontSizePx/previous.original.fontSizePx<=PART_FONT_CLUSTER_SIZE_RATIO)last.push(row);else clusters.push([row]);}
    for(const cluster of clusters){
      const common:Match[]=[];
      if(cluster.length>1&&cluster.every(row=>row.hasInk!==false))for(const candidate of cluster[0].matches){
        const matches=cluster.map(row=>row.matches.find(m=>m.font===candidate.font));
        if(matches.every((m):m is Match=>!!m&&m.hasInk!==false&&(!partFontIsDecorative(m.font)||acceptMatch(m)))&&cluster.every(row=>partFontCoversText(candidate.font,row.original.confirmedText)&&safeFont(candidate.font,row.original.confirmedText)))
          common.push({...candidate,rawDistance:matches.reduce((sum,m)=>sum+(m.rawDistance??m.distance),0)/cluster.length,distance:matches.reduce((sum,m)=>sum+m.distance,0)/cluster.length});
      }
      common.sort((a,b)=>a.distance-b.distance);
      const fallback=cluster.every(row=>row.fallback)?cluster.reduce((sum,row)=>sum+row.fallback!.distance,0)/cluster.length:undefined,best=selectPartFontMatch(common,fallback);
      // 距离已含许可权重；同簇合并证据后仍使用原绝对、相对和拒绝阈值。
      if(best){
        for(const row of cluster){row.font=best.font;row.notice=`与同组文字保持一致，字体候选：${partFontDisplayName(best.font)}（可调整）`;}
        continue;
      }
      const accepted=cluster.filter(row=>row.accepted).sort((a,b)=>a.match!.distance-b.match!.distance);
      for(const row of cluster.filter(row=>!row.accepted&&row.hasInk!==false)){
        const peer=accepted.find(peer=>(!partFontIsDecorative(peer.font!)||row.matches.some(m=>m.font===peer.font&&acceptMatch(m)))&&partFontCoversText(peer.font!,row.original.confirmedText)&&safeFont(peer.font!,row.original.confirmedText));
        if(peer){row.font=peer.font;row.notice=`与同组文字保持一致，字体候选：${partFontDisplayName(peer.font!)}（可调整）`;}
      }
    }
  }
  const texts:PosterText[]=[];
  for(const {original:t,matches,font:f,notice} of rows){
    const selected=ensurePartTextFont({...t,fontPostScriptName:f?.postScriptName??'',fontFamily:f?.family??'',fontWeight:f?.weight??400,fontStyle:f?.style??'normal',partsFontCandidates:matches.map(m=>m.font.postScriptName),partsFontNotice:notice+(f?` · 字重 ${f.weight??400}${matches.some(m=>m.strokeDistance!==undefined)?'（已比较笔画宽度）':''}`:'')},fonts);
    texts.push(f?await fitPartText(selected):selected);await pause();signal?.throwIfAborted();
  }
  return {...item,textConversion:{...item.textConversion!,texts}};
}
