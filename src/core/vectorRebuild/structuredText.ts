/** 桌面文字前处理；只调用既有本地 OCR/LaMa，不调用绘画或对话模型。 */
import type {PosterOcrCandidate,PosterText,QuickElementItem,VectorRebuildDraft} from '../types';
import type {RasterPixels} from './structured/types';
import {structuredTextsFromOcr,structuredTextSettings,validateStructuredTextDraft,validateStructuredTextLayer,fillStructuredTextBackground,type StructuredTextDraft,type StructuredTextLayer,type StructuredTextInput} from './structured/text';
import {isTauri,errMsg} from '../utils';
import {checkPosterEnvironment} from '../posterEnv';
import {imageCanvas,canvasPng} from '../imagePixels';
import {repairPoster} from '../services/posterLocal';
import {sampleTextColor} from '../partsTextColor';
import {autoMatchPartFonts} from '../partsFontMatch';
import {partTextJob} from '../partsTextLayout';
import {cachedStructuredInput,cacheHash,structuredInputCache} from './structured/stageCache';

export async function structuredTextAvailability() {
  if(!isTauri)return {ready:false,lamaReady:false,fonts:[],message:'浏览器预览不支持本地 OCR / LaMa，请在桌面版使用；当前按描摹处理'};
  try{const env=await checkPosterEnvironment(),ready=env.ocr.status==='ready'&&env.fonts.status==='ready';
    return {ready,lamaReady:env.lama.status==='ready',fonts:env.fontList,message:!ready?`本地文字环境不可用：${env.ocr.status!=='ready'?env.ocr.hint:env.fonts.hint}；当前按描摹处理`:env.lama.status==='ready'?'仅使用本机 OCR、字体与 LaMa':'LaMa 不可用，去字将使用局部背景填充'};
  }catch(error){return {ready:false,lamaReady:false,fonts:[],message:'本地文字环境检查失败：'+errMsg(error)+'；当前按描摹处理'};}
}
export async function recognizeStructuredText(source:VectorRebuildDraft['source'],signal:AbortSignal):Promise<StructuredTextDraft> {
  const available=await structuredTextAvailability();signal.throwIfAborted();if(!available.ready)throw Error(available.message);
  const {recognizePartTextSource}=await import('../partsText');
  const detected=await recognizePartTextSource(source.src,signal);signal.throwIfAborted();
  const converted=structuredTextsFromOcr(detected,source),canvas=await imageCanvas(source.src),ctx=canvas.getContext('2d',{willReadFrequently:true})!;
  if(canvas.width!==source.width||canvas.height!==source.height)throw Error('文字识别原图尺寸已变化');
  const rgba=ctx.getImageData(0,0,canvas.width,canvas.height).data;
  const texts=converted.rows.map(t=>({...t,color:sampleTextColor(rgba,canvas.width,canvas.height,{box:t.sourceBox,polygon:t.sourcePolygon}).color}));
  const item={id:'structured-text',box:[0,0,1,1],textMode:'editable',textConversion:{source:'sheet',baseSrc:source.src,sourceSize:{width:source.width,height:source.height},sheetBox:[0,0,1,1],mode:'editable',texts}} as QuickElementItem;
  const matched=await autoMatchPartFonts(item,partTextJob(item),available.fonts,signal);signal.throwIfAborted();
  return validateStructuredTextDraft({schemaVersion:1,sourceHash:source.hash,width:source.width,height:source.height,rows:matched.textConversion!.texts,ignored:converted.ignored,selectedIds:texts.map(t=>t.id)},source);
}
const protectedRow=(t:PosterText):PosterOcrCandidate=>({text:t.confirmedText,confidence:t.confidence??null,polygon:t.sourcePolygon});
export function selectedStructuredText(draft:StructuredTextDraft):StructuredTextLayer {
  const selected=new Set(draft.selectedIds);return {recognized:draft.rows.length,rows:draft.rows.filter(t=>selected.has(t.id)),protected:[...draft.ignored,...draft.rows.filter(t=>!selected.has(t.id)).map(protectedRow)],removalMethod:'none',guard:'graphics-only'};
}
/** 与拆件复用相同的字高外扩和 ignored 保护；未选行同样受保护。 */
export async function structuredTextRemovalMask(width:number,height:number,layer:StructuredTextLayer) {
  const {partTextRemovalMask}=await import('../partsText');return partTextRemovalMask(width,height,layer.rows,layer.protected);
}
export async function prepareStructuredTextInput(pixels:RasterPixels,src:string,rawLayer:StructuredTextLayer,signal:AbortSignal,available?:Awaited<ReturnType<typeof structuredTextAvailability>>,exactMethod=false):Promise<StructuredTextInput> {
  const layer=validateStructuredTextLayer(rawLayer,pixels.width,pixels.height);signal.throwIfAborted();
  if(!layer.rows.length)return {layer:{...layer,removalMethod:'none'},cleaned:pixels.rgba.slice(),mask:new Uint8Array(pixels.width*pixels.height)};
  const env=available??await structuredTextAvailability();signal.throwIfAborted();
  const mask=await structuredTextRemovalMask(pixels.width,pixels.height,layer),maskPixels=mask.getContext('2d')!.getImageData(0,0,pixels.width,pixels.height).data,binary=Uint8Array.from({length:pixels.width*pixels.height},(_,i)=>maskPixels[i*4]?1:0);
  let note:string|undefined,cleaned:Uint8ClampedArray|undefined,method:StructuredTextLayer['removalMethod']='background-fill';
  const useLama=exactMethod?layer.removalMethod==='lama':env.lamaReady;
  if(useLama){
    if(!env.lamaReady&&exactMethod)throw Error('原候选使用 LaMa 去字，当前不可用，无法按原底板恢复部件调节');
    try{const result=await repairPoster(src,await canvasPng(mask),signal,'lama');signal.throwIfAborted();
      if(!/lama/i.test(result.method))throw Error(result.fallbackReason||'LaMa 未返回有效去字结果');
      const image=await imageCanvas(result.src);signal.throwIfAborted();if(image.width!==pixels.width||image.height!==pixels.height)throw Error('LaMa 去字尺寸与原图不一致');
      const repaired=image.getContext('2d')!.getImageData(0,0,image.width,image.height).data;cleaned=pixels.rgba.slice();for(let i=0;i<binary.length;i++)if(binary[i])cleaned.set(repaired.subarray(i*4,i*4+4),i*4);method='lama';
    }catch(error){signal.throwIfAborted();if(exactMethod)throw error;note=('LaMa 不可用，已使用局部背景填充：'+errMsg(error)).slice(0,400);}
  }else note='LaMa 不可用，已使用局部背景填充；复杂背景请检查补底';
  if(!cleaned)cleaned=fillStructuredTextBackground(pixels.rgba,binary,pixels.width,pixels.height);
  signal.throwIfAborted();return {cleaned,mask:binary,layer:{...layer,removalMethod:method,...(note?{note}:{})}};
}
/** 去字缓存只读取选中几何和保护框；改字体/字号/颜色复用同一底板。 */
export async function prepareStructuredTextForRun(pixels:RasterPixels,source:VectorRebuildDraft['source'],config:unknown,signal:AbortSignal,progress:(s:string)=>void) {
  const settings=structuredTextSettings(config);if(settings.textMode!=='font')return {};
  const available=await structuredTextAvailability();signal.throwIfAborted();if(!available.ready)return {notice:available.message};
  if(!settings.textDraft)throw Error('请先识别文字并勾选需要换成真字体的行');
  const draft=validateStructuredTextDraft(settings.textDraft,source),layer=selectedStructuredText(draft);
  // textRepairPadding 读取字号；只按实际蒙版像素缓存，字号变化但蒙版相同时仍复用。
  const mask=await structuredTextRemovalMask(pixels.width,pixels.height,layer),maskPixels=mask.getContext('2d')!.getImageData(0,0,pixels.width,pixels.height).data;
  const key='native-text-clean:'+await cacheHash(maskPixels)+':'+(available.lamaReady?'lama':'background-fill');signal.throwIfAborted();
  progress('文字去字：'+(available.lamaReady?'LaMa':'背景填充'));
  const cached=await cachedStructuredInput(source.hash,key,()=>prepareStructuredTextInput(pixels,source.src,layer,signal,available),signal);signal.throwIfAborted();
  // LaMa 失败后的补底可以采用，但不能占住 LaMa 成功缓存；下次手动重建仍可恢复。
  if(available.lamaReady&&layer.rows.length&&cached.value.layer.removalMethod!=='lama')structuredInputCache.delete(source.hash,key);
  if(cached.reused)progress('复用：文字去字底板');
  return {text:{cleaned:cached.value.cleaned,mask:cached.value.mask,layer:{...layer,removalMethod:cached.value.layer.removalMethod,...(cached.value.layer.note?{note:cached.value.layer.note}:{})}}};
}
