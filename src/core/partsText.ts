import type {PosterText, PosterFont, PosterMatrix, PosterOcrCandidate, QuickElementJob, QuickElementItem, QuickElementResult} from './types';
import {useBoard} from './stores/boardStore';
import { providersOfRole } from './stores/settingsStore';
import { splitModelKey, modelKey } from './modelKeys';
import {nodeMainImage} from './nodeEdit';
import {recognizePoster, repairPoster, posterFonts,type PosterOcrOptions} from './services/posterLocal';
import {imageCanvas,canvasPng} from './imagePixels';
import {runPartsPixelTask} from './partsPixelClient';
import {mergeOcrCandidates} from './poster/ocr';
import {fitPosterText} from './poster/textLayout';
import {autoMatchPartFonts,ensurePartTextFont,matchPartFonts,fitPartText} from './partsFontMatch';
import {textRepairPadding} from './poster/originalSplit';
import {residualTextIssues} from './poster/quality';
import {beginTask, endTask, abortNode} from './runControl';
import {quickElementsBusy,editQuickElements} from './quickElements';
import {quickElementReady,quickElementTextOnly,quickElementPixelBox,quickElementFingerprint} from './quickElementRules';
import {errMsg,uid} from './utils';
import {sampleTextColor} from './partsTextColor';
import {sheetTextsFromOcr,sheetTextToOutput,mergeSheetTextLines,partTextOverlaps,supplementPartTextLines,mergedPartIgnoredText,partTextRepairPlan} from './partsTextSheet';
import type {PixelBounds} from './partsAssemble';
import {posterModelFiles} from './posterEnv';
import {annotateMaskOnImage} from './maskCanvas';
import {partTextAlphaMask,inspectPartTextRepair,modelPartTextRepair,PART_TEXT_SMALL_REPAIR_COVERAGE,type PartTextRepairReport} from './partsTextRepair';
import {partsRedrawCard} from './partsComfyEngine';
import {partRemoveCopyPrompt} from './partsPrompt';

import {partTextJob,partTextState} from './partsTextLayout';
export {cachePartTextRendered,partTextTransform,partTextJob,partTextState,partTextActive,partBitmapSrc,preparePartText} from './partsTextLayout';

type TextConversion=NonNullable<QuickElementItem['textConversion']>;
export async function partsTextAvailability() {
  try {
    const fonts=await posterFonts(true);
    const installed=await posterModelFiles(['PP-OCRv5_server_det','PP-OCRv5_server_rec','big-lama.pt']);
    return {fonts,ready:installed.every(Boolean),ocrReady:installed[0]&&installed[1],lamaReady:installed[2],message:installed.every(Boolean)?'':'本地海报环境未安装完整，请运行 tools/poster/setup.ps1 -WithLama'};
  } catch(e) {return {fonts:[] as PosterFont[],ready:false,ocrReady:false,lamaReady:false,message:errMsg(e)};}
}
async function canvasFrom(src:string) {
  return imageCanvas(src,{sizeError:'文字处理图片超过安全尺寸'});
}
/** 黑白衬底各识别一次，合并重叠行；透明原件始终保留。 */
export {recognize as recognizePartTextSource};
async function recognize(src:string,signal:AbortSignal,options?:PosterOcrOptions) {
  const scan=await runPartsPixelTask({type:'textScan',image:{src,sizeError:'文字处理图片超过安全尺寸'}},{signal});
  if(!scan.transparent)return recognizePoster(src,signal,options);
  const c=await canvasFrom(src);
  const items=[];
  for(const color of ['#ffffff','#000000']) {
    signal.throwIfAborted();const b=document.createElement('canvas');b.width=c.width;b.height=c.height;const bc=b.getContext('2d')!;
    bc.fillStyle=color;bc.fillRect(0,0,b.width,b.height);bc.drawImage(c,0,0);items.push(...await recognizePoster(await canvasPng(b),signal,options));b.width=b.height=1;
  }
  return mergeOcrCandidates(items,{width:c.width,height:c.height});
}
async function task(input:QuickElementJob,id:string,work:(item:QuickElementItem,signal:AbortSignal,guard:()=>void)=>Promise<QuickElementItem>,needsResult=true) {
  const state=useBoard.getState(),item=input.items.find(i=>i.id===id);
  const valid=()=>{const s=useBoard.getState(),n=s.nodes.find(n=>n.id===input.sourceNodeId),j=(n?.data as {quickElementJob?:QuickElementJob})?.quickElementJob;
    return s.activeId===input.boardId&&nodeMainImage(n)===input.sourceSrc&&j?.id===input.id&&j.revision===input.revision;};
  if(!item||needsResult&&!quickElementReady(input,item)||quickElementsBusy(input.id)||!valid())throw Error('请完成本件检查，并使用当前画布的最新草稿');
  const signal=beginTask(`quick-elements:${input.id}`,'部件文字处理',{nodeId:input.sourceNodeId,boardId:input.boardId,editor:'quick'});
  const guard=()=>{signal.throwIfAborted();if(!valid())throw Error('原图、画布或草稿已变化，文字结果未采用');};
  const unsubscribe=useBoard.subscribe(()=>{if(!valid())abortNode(`quick-elements:${input.id}`);});
  let failure:string|undefined;
  try {guard();const updated=await work(item,signal,guard);guard();const next={...input,revision:input.revision+1,items:input.items.map(i=>i.id===id?updated:i)};
    unsubscribe();state.updateData(input.sourceNodeId,{quickElementJob:next},{result:true,boardId:input.boardId});return next;
  } catch(e){failure=errMsg(e);throw e;} finally {unsubscribe();endTask(`quick-elements:${input.id}`,signal,{error:failure});}
}

/** 总稿裁片只做一次本地 OCR；取色在裁片内，保存时换回总稿像素。 */
export function recognizeSheetPartText(job:QuickElementJob,id:string,supplement=false) {
  return task(job,id,async(item,signal,guard)=>{
    const sheet=await canvasFrom(job.sourceSrc),box=quickElementPixelBox(item.box,job.sourceSize),c=document.createElement('canvas');
    c.width=box.w;c.height=box.h;const ctx=c.getContext('2d')!;
    ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(sheet,box.x,box.y,box.w,box.h,0,0,box.w,box.h);
    const rows=await recognizePoster(c.toDataURL('image/png'),signal);guard();
    const colorCandidates:Record<string,string[]>={},ignored:PosterOcrCandidate[]=[];
    const located=sheetTextsFromOcr(rows,{width:c.width,height:c.height},{ignored}).map(t=>{
      const [x,y,w,h]=t.sourceBox,pad=Math.max(2,Math.min(w,h)*.15);
      // 整图边缘不是裁片截断；只标实际切进总稿的边，供两次 OCR 仲裁。
      const clipped=box.x>0&&x<=pad||box.y>0&&y<=pad||box.x+box.w<job.sourceSize.width&&x+w>=box.w-pad||box.y+box.h<job.sourceSize.height&&y+h>=box.h-pad;
      return {...t,partsOcrOrigin:(box.x===0&&box.y===0&&box.w===job.sourceSize.width&&box.h===job.sourceSize.height?'sheet':supplement?'merged':'part') as PosterText['partsOcrOrigin'],partsOcrClipped:clipped,sourceBox:[x+box.x,y+box.y,w,h] as PosterText['sourceBox'],
        sourcePolygon:t.sourcePolygon.map(([x,y])=>[x+box.x,y+box.y] as [number,number]),transform:[...t.transform.slice(0,4),t.transform[4]+box.x,t.transform[5]+box.y] as PosterMatrix};
    });
    // 满裁片的大字没有框外采样圈；取色使用总稿坐标与上下文，避免把底色回填成字色。
    const samples=await runPartsPixelTask({type:'textColors',image:{src:job.sourceSrc},texts:located},{signal});guard();
    const texts=located.map((t,n)=>{const sampled=samples[n];colorCandidates[t.id]=sampled.candidates.map(c=>c.color);return {...t,color:sampled.color};});
    if(supplement){
      const previous={...item.textConversion,source:'sheet' as const,baseSrc:job.sourceSrc,sourceSize:job.sourceSize,sheetBox:[...item.box] as QuickElementItem['box'],mode:'editable' as const,texts:item.textConversion?.texts??[]},merged=supplementPartTextLines(previous.texts,texts),fresh=merged.fresh;
      for(let n=0;n<merged.texts.length;n++)if(merged.refit.has(merged.texts[n].id)){merged.texts[n]=await fitPartText(merged.texts[n]);guard();}
      const previousColors=Object.fromEntries(Object.entries(previous.colorCandidates??{}).filter(([id])=>!merged.removed.has(id)));
      const freshColors=Object.fromEntries(fresh.map(t=>[t.id,colorCandidates[t.id]])),addedColors:Record<string,string[]>={};
      // 字体选择随保留的文字行承接；被吸收 ID 的候选色和旧渲染缓存不再沿用。
      let updated:QuickElementItem={...item,textConversion:{...previous,texts:fresh,colorCandidates:freshColors,mergeOcrPending:undefined,rendered:undefined}};
      try{const fonts=await posterFonts(false,signal);guard();if(!fonts.length)throw Error('本机字体清单不可用');updated=await autoMatchPartFonts(updated,partTextJob(updated),fonts,signal);guard();}catch(e){guard();updated={...updated,textConversion:{...updated.textConversion!,ocrError:'合并件字体自动匹配未完成：'+errMsg(e)}};}
      const used=new Set(previous.texts.map(t=>t.id)),added=updated.textConversion!.texts.map(t=>{let id=t.id;while(used.has(id))id+='-new';used.add(id);if(freshColors[t.id])addedColors[id]=freshColors[t.id];return {...t,id};});
      return classifyPartText(job,{...updated,textConversion:{...updated.textConversion!,texts:[...merged.texts,...added],ignored:mergedPartIgnoredText([...(previous.ignored??[]),...ignored.map(r=>({...r,polygon:r.polygon.map(([x,y])=>[x+box.x,y+box.y] as [number,number])}))],texts),colorCandidates:{...previousColors,...addedColors},mergeOcrChecked:true}},signal,guard);
    }
    return completePartOcr(job,{...item,textMode:'editable',textConversion:{source:'sheet',baseSrc:job.sourceSrc,sourceSize:job.sourceSize,sheetBox:[...item.box],mode:'editable',texts,colorCandidates,
      ignored:ignored.map(r=>({...r,polygon:r.polygon.map(([x,y])=>[x+box.x,y+box.y])}))}},signal,guard);
  },false);
}

/** 同步合并提交后才运行；沿用 revision/source/board/停止守卫，不覆盖新稿。 */
export async function supplementMergedPartText(job:QuickElementJob,id:string):Promise<QuickElementJob> {
  try{return await recognizeSheetPartText(job,id,true);}catch(e){
    const s=useBoard.getState(),latest=(s.nodes.find(n=>n.id===job.sourceNodeId)?.data as {quickElementJob?:QuickElementJob})?.quickElementJob;
    if(s.activeId!==job.boardId||latest?.id!==job.id||latest.revision!==job.revision||nodeMainImage(s.nodes.find(n=>n.id===job.sourceNodeId))!==job.sourceSrc||e instanceof DOMException&&e.name==='AbortError')return latest??job;
    return editQuickElements(job,{items:job.items.map(i=>i.id===id?{...i,textConversion:{...i.textConversion!,mergeOcrPending:undefined,ocrError:'合并件本地 OCR 未完成：'+errMsg(e)}}:i)});
  }
}

/** 开关先保存，OCR 不可用仍允许手动补字；批量按件顺序执行，不调用绘画模型。 */
export async function setPartTextMode(input:QuickElementJob,ids:string[],mode:'raster'|'editable') {
  const active=()=>{if(useBoard.getState().activeId!==input.boardId)throw Error('画布已变化，文字模式未更新');};
  active();
  const available=mode==='editable'?await partsTextAvailability():undefined;
  active();
  const initializing=ids.filter(id=>{const item=input.items.find(i=>i.id===id);return item&&(item.textMode!=='editable'||partTextState(item)?.source!=='sheet');});
  let job=editQuickElements(input,{items:input.items.map(item=>!ids.includes(item.id)||mode==='editable'&&!initializing.includes(item.id)?item:{...item,textMode:mode,
    textConversion:mode==='raster'?(item.textConversion?{...item.textConversion,mode:'bitmap',rendered:undefined}:undefined):
      {source:'sheet',baseSrc:input.sourceSrc,sourceSize:input.sourceSize,sheetBox:[...item.box],mode:'editable',texts:[],ocrError:available?.ocrReady===false||!available?.ready&&!available?.ocrReady?available?.message:undefined}})});
  if(mode==='raster') {removePartTextMembers(job,ids);return job;}
  for(const id of initializing) {
    if(!job.items.some(i=>i.id===id))continue;
    if(!(available?.ocrReady??available?.ready))break;
    try {job=await recognizeSheetPartText(job,id);}catch(e){
      // 取消/换图不能作为 OCR 失败写回旧稿；真实环境错误保留手动入口。
      if(quickElementsBusy(job.id)||e instanceof DOMException&&e.name==='AbortError')throw e;
      job=editQuickElements(job,{items:job.items.map(i=>i.id===id?{...i,textConversion:{...i.textConversion!,ocrError:errMsg(e)}}:i)});
    }
  }
  return job;
}
function removePartTextMembers(job:QuickElementJob,ids:string[]) {
  if(!job.assembly?.groupId)return;
  const s=useBoard.getState(),removed=new Set(s.nodes.filter(n=>{
    const source=(n.data as {partsSource?:{sourceNodeId:string;itemId:string}}).partsSource;
    return n.parentId===job.assembly!.groupId&&source?.sourceNodeId===job.sourceNodeId&&ids.some(id=>source.itemId.startsWith(id+'::text::'));
  }).map(n=>n.id));
  if(removed.size){s.snapshot(true);useBoard.setState({nodes:s.nodes.filter(n=>!removed.has(n.id)),edges:s.edges.filter(e=>!removed.has(e.source)&&!removed.has(e.target))});s.updateData(job.sourceNodeId,{}, {result:true});}
}
export function partTextCanUseResult(job:QuickElementJob,item:QuickElementItem) {
  return !!item.result&&item.result.alpha.kind!=='empty'&&(quickElementReady(job,item)||item.result.inputFingerprint===quickElementFingerprint(job,{...item,textMode:'raster'}));
}
/** 明确选择免费路径后，OCR 来源切到已有结果；采用 LaMa 候选前不放行旧背景。 */
export function usePartResultText(job:QuickElementJob,id:string) {
  const item=job.items.find(i=>i.id===id);if(!item||!partTextCanUseResult(job,item))throw Error('已有高清件已过期，请先重绘本件');
  return recognizePartText(job,id,true);
}

export function recognizePartText(job:QuickElementJob,id:string,existingResult=false) {
  return task(job,id,async(item,signal,guard)=>{
    const rows=await recognize(item.result!.src,signal);guard();
    const adapter=partTextJob({...item,textConversion:undefined}),c=await canvasFrom(item.result!.src),ctx=c.getContext('2d')!;
    const pixels=ctx.getImageData(0,0,c.width,c.height).data,colorCandidates:Record<string,string[]>={},ignored:PosterOcrCandidate[]=[];
    const texts=sheetTextsFromOcr(rows,adapter.sourceSize,{ignored}).map(t=>{
      const sampled=sampleTextColor(pixels,c.width,c.height,{box:t.sourceBox,polygon:t.sourcePolygon});
      colorCandidates[t.id]=sampled.candidates.map(c=>c.color);
      return {...t,source:'result' as const,color:sampled.color,mode:'editable' as const};
    });
    return completePartOcr(job,{...item,...(existingResult?{textMode:'editable' as const}:{}),textConversion:{source:'result',baseSrc:item.result!.src,mode:'editable',texts,ignored,colorCandidates}},signal,guard);
  },!existingResult);
}
/** 恢复只转换已存行并本地取色，不重复 OCR；保留原条目的人工校对。 */
export function restoreIgnoredPartText(job:QuickElementJob,id:string) {
  return task(job,id,async(item,signal,guard)=>{
    const c=partTextState(item);if(!c?.ignored?.length)return item;
    const canvas=await canvasFrom(c.baseSrc);guard();
    const pixels=canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height).data,colorCandidates={...c.colorCandidates};
    const restored=sheetTextsFromOcr(c.ignored,{width:canvas.width,height:canvas.height},{restoreIgnored:true}).map(t=>{
      const id='restored-'+uid(8),sampled=sampleTextColor(pixels,canvas.width,canvas.height,{box:t.sourceBox,polygon:t.sourcePolygon});
      colorCandidates[id]=sampled.candidates.map(c=>c.color);
      return {...t,id,source:c.source??'result',color:sampled.color};
    });
    const updated=await completePartOcr(job,{...item,textConversion:{...c,texts:restored,ignored:undefined,colorCandidates,candidate:undefined,rendered:undefined}},signal,guard,false);
    // 恢复行以外的字体、文案和人工调整保持不变；合并后重新清底。
    const merged=await classifyPartText(job,{...updated,textConversion:{...updated.textConversion!,texts:[...c.texts,...updated.textConversion!.texts],candidate:undefined}},signal,guard);
    if(!partTextCanUseResult(job,merged))return merged;
    const cleaned=await autoCleanPartText(merged,signal,guard);guard();
    // 恢复行后采用免费清底，沿用首次 OCR 的模式迁移，不使已有高清件失效。
    return cleaned.textConversion?.candidate?.adopted?{...cleaned,result:{...cleaned.result!,inputFingerprint:quickElementFingerprint(job,cleaned)}}:cleaned;
  },false);
}
export async function partFontMatches(item:QuickElementItem,text:PosterText,fonts:PosterFont[]) {
  return matchPartFonts(item,text,partTextJob(item),fonts);
}
async function completePartOcr(job:QuickElementJob,item:QuickElementItem,signal:AbortSignal,guard:()=>void,clean=true) {
  let fonts:PosterFont[]=[];
  try{fonts=await posterFonts(false,signal);}catch{signal.throwIfAborted();}guard();
  const matched=await autoMatchPartFonts(item,partTextJob(item),fonts,signal);guard();
  const updated=await classifyPartText(job,matched,signal,guard);guard();
  if(quickElementTextOnly(updated,job))return updated;
  if(!clean||!partTextCanUseResult(job,updated))return updated;
  const cleaned=await autoCleanPartText(updated,signal,guard);guard();
  // 与原先手动采用候选一致：仅清底成功后迁入当前文字模式，不重跑付费模型。
  return cleaned.textConversion?.candidate?.adopted?{...cleaned,result:{...cleaned.result!,inputFingerprint:quickElementFingerprint(job,cleaned)}}:cleaned;
}
async function classifyPartText(job:QuickElementJob,item:QuickElementItem,signal:AbortSignal,guard:()=>void) {
  const c=partTextState(item);if(c?.source!=='sheet')return item;
  try{const result=await runPartsPixelTask({type:'textOnly',sheet:{src:job.sourceSrc},box:item.box,texts:c.texts,ignored:c.ignored},{signal});guard();
    return {...item,textConversion:{...c,textOnly:result.textOnly,textOnlyResidualRatio:result.residualRatio}};
  }catch(e){guard();return {...item,textConversion:{...c,textOnly:undefined,textOnlyResidualRatio:undefined,ocrError:'纯文字判定未完成：'+errMsg(e)}};}
}
/** 面板打开仅补空字体；按钮只刷新明确为自动的值，旧数据缺标记视为人工值。 */
export async function refreshPartText(input:QuickElementJob,ids:string[],emptyOnly=false) {
  let job=input;
  for(const id of ids){const item=job.items.find(i=>i.id===id),c=item&&partTextState(item);if(!item||item.textMode!=='editable'||!c)continue;
    job=await task(job,id,async(current,signal,guard)=>{
      const conversion=partTextState(current)!,fonts=await posterFonts(false,signal);guard();
      if(!fonts.length)throw Error('本机字体清单不可用');
      const candidates=conversion.texts.filter(t=>!t.fontPostScriptName||!emptyOnly&&t.fontManual===false);
      const matched=candidates.length?await autoMatchPartFonts({...current,textConversion:{...conversion,texts:candidates}},partTextJob(current),fonts,signal):current;guard();
      const selected=new Map((candidates.length?matched.textConversion!.texts:[]).map(t=>[t.id,{...t,fontManual:false}]));
      const colors=!emptyOnly?conversion.texts.filter(t=>t.colorManual===false):[];
      const samples=colors.length?await runPartsPixelTask({type:'textColors',image:{src:conversion.baseSrc},texts:colors},{signal}):[];guard();
      const sampled=new Map(samples.map(t=>[t.id,t])),colorCandidates={...conversion.colorCandidates};
      const texts=conversion.texts.map(t=>{const color=sampled.get(t.id);if(color)colorCandidates[t.id]=color.candidates.map(c=>c.color);return {...(selected.get(t.id)??t),...(color?{color:color.color,colorManual:false}:{})};});
      const updated={...current,textConversion:{...conversion,texts,colorCandidates,rendered:undefined}};
      return emptyOnly?updated:classifyPartText(job,updated,signal,guard);
    },false);
  }
  return job;
}
export function removePartText(job:QuickElementJob,id:string) {
  const item=job.items.find(i=>i.id===id);if(item&&quickElementTextOnly(item,job)&&item.result?.method==='text-only')return Promise.resolve(job);
  if(!item||!partTextCanUseResult(job,item))return Promise.reject(Error('已有高清件已过期，请先重绘本件'));
  return task(job,id,(item,signal,guard)=>repairPartTextItem(item,signal,guard,undefined,{mode:'lama',policy:job.textRepairPolicy}),false);
}
type PartTextRepairOptions={mode?:'auto'|'lama'|'model';policy?:QuickElementJob['textRepairPolicy'];card?:import('./types').ModelCard;onProgress?:(message:string)=>void};
/** 手动入口冻结本件已选模型；失效时只报错，不追随新的默认模型。 */
export function modelRemovePartText(job:QuickElementJob,id:string) {
  if(job.textRepairPolicy==='local')return Promise.reject(Error('本作业按设置只用本地补救；切换为自动后可使用模型局部去字'));
  const item=job.items.find(i=>i.id===id);if(!item||!partTextCanUseResult(job,item))return Promise.reject(Error('已有高清件已过期，请先重绘本件'));
  const key=item.result?.textRemoval?.modelId??item.config?.modelId??job.config.modelId;
  if(!key)return Promise.reject(Error('请先为本件选择模型，再用模型局部去字'));
  if(!key.startsWith('comfy-template:')){
    const {pid,model}=splitModelKey(key),provider=providersOfRole('image').find(p=>p.id===pid);
    if(!provider||!model||!provider.models.image?.models.includes(model))return Promise.reject(Error('所选模型已不可用，请重新选择；未改用默认模型'));
  }
  const card=partsRedrawCard(key);
  return task(job,id,(item,signal,guard)=>repairPartTextItem(item,signal,guard,undefined,{mode:'model',card}),false);
}
/** 保留原高清件中的文字并关闭原生文字回填，避免位图字与原生字重复。 */
export function keepPartOriginalText(job:QuickElementJob,id:string) {
  const item=job.items.find(i=>i.id===id);if(!item)return job;
  if(!partTextCanUseResult(job,item))throw Error('已有高清件已过期，请先重绘本件');
  const updated={...item,textMode:'raster' as const,textConversion:item.textConversion?{...item.textConversion,mode:'bitmap' as const,candidate:item.textConversion.candidate?{...item.textConversion.candidate,adopted:false}:undefined,rendered:undefined}:undefined};
  if(updated.result)updated.result={...updated.result,inputFingerprint:quickElementFingerprint(job,updated),...(updated.result.textRemoval?{textRemoval:{...updated.result.textRemoval,message:'已保留原文字，未采用去字候选'}}:{})};
  return editQuickElements(job,{items:job.items.map(i=>i.id===id?updated:i)});
}
async function repairPartTextItem(item:QuickElementItem,signal:AbortSignal,guard:()=>void,checked?:PartResultOcr,options:PartTextRepairOptions={}):Promise<QuickElementItem> {
    const conversion=partTextState(item);if(!conversion)throw Error('请先识别或添加文字');
    const fonts=await posterFonts(true,signal);guard();const adapter=partTextJob({...item,textConversion:{...conversion,source:'result'}}),texts:PosterText[]=[];
    let sheetMapping:{ref:PixelBounds;visible:PixelBounds}|undefined;
    if(conversion.source==='sheet'){
      const p=await runPartsPixelTask({type:'references',sheet:{src:conversion.baseSrc,sizeError:'文字处理图片超过安全尺寸'},items:[{box:item.box,fgBox:item.fgBox}]},{signal});
      const r=await runPartsPixelTask({type:'bounds',image:{src:item.result!.src,sizeError:'文字处理图片超过安全尺寸'}},{signal});
      if(!r.alpha)throw Error('本件没有可见内容');sheetMapping={ref:p.refs[0],visible:r.alpha};guard();
    }
    for(const original of conversion.texts.filter(t=>t.confirmedText.trim())){const t=ensurePartTextFont(original,fonts);
      if(sheetMapping){const {ref,visible}=sheetMapping,map=([x,y]:[number,number]):[number,number]=>[visible.x+(x-ref.x)*visible.w/ref.w,visible.y+(y-ref.y)*visible.h/ref.h];
        const [x,y,w,h]=t.sourceBox,[left,top]=map([x,y]);texts.push({...sheetTextToOutput(t,ref,visible,adapter.outputSize),sourceBox:[left,top,w*visible.w/ref.w,h*visible.h/ref.h] as PosterText['sourceBox'],sourcePolygon:t.sourcePolygon.map(map)});
      }else texts.push(t.orientation==='vertical'||t.rotationDeg? t:await fitPosterText(t,adapter));guard();}
    const original=await canvasFrom(item.result!.src);
    // 模型可能移动字块：补上结果 OCR 的真实位置，不能只依赖总稿映射框。
    const ignored=[...partIgnoredInResult(item,item.result!),...(sheetMapping?(conversion.ignored??[]).map(row=>({...row,polygon:row.polygon.map(([x,y])=>[sheetMapping!.visible.x+(x-sheetMapping!.ref.x)*sheetMapping!.visible.w/sheetMapping!.ref.w,sheetMapping!.visible.y+(y-sheetMapping!.ref.y)*sheetMapping!.visible.h/sheetMapping!.ref.h] as [number,number])})):[])];
    const reusable=checked?.src===item.result!.src?checked:undefined;
    const hits=(reusable?.rows??await recognize(item.result!.src,signal)).filter(hit=>partResidualHit(hit,texts,ignored));guard();
    const detected=sheetTextsFromOcr(hits,adapter.sourceSize,{restoreIgnored:true});
    // 重绘后的残字用当前 OCR 的真实框；无命中时手动修补才使用映射文字框。
    const mask=partTextRemovalMask(original.width,original.height,detected.length?detected:texts,ignored),coverage=partMaskCoverage(mask);
    if(!coverage)return {...item,result:{...item.result!,textResiduals:[],textCheckError:undefined},textConversion:{...conversion,candidate:{src:item.result!.src,residuals:[],adopted:true},rendered:undefined}};
    const previous=item.result!.textRemoval,report:PartTextRepairReport={method:'lama',extraCalls:previous?.extraCalls??0,modelId:options.card?(options.card.id.startsWith('comfy-template:')?options.card.id:modelKey(splitModelKey(options.card.id).pid!,options.card.model)):previous?.modelId,coverage};
    const residualsFor=async(src:string)=>{const recognized=await recognize(src,signal,reusable?.options);guard();return [...new Set([...residualTextIssues({...adapter,texts},recognized.filter(hit=>!ignoredPartText(hit,ignored))).map(i=>i.message),...recognized.filter(hit=>partResidualHit(hit,texts,ignored)).map(hit=>partResidualMessage(hit,texts))])];};
    let candidate:NonNullable<TextConversion['candidate']>|undefined=options.mode==='model'&&conversion.candidate?{...conversion.candidate,adopted:false}:undefined,lamaError='';
    if(candidate)report.blur=previous?.blur;
    const localRepair=async()=>{
      try{const [lama]=await posterModelFiles(['big-lama.pt']);guard();if(!lama)throw Error('本地 LaMa 不可用');
        options.onProgress?.('LaMa 去字');const {src}=await repairPartMask(item.result!.src,mask,signal);guard();
        report.blur=await inspectPartTextRepair(src,mask);report.lamaBlurred=report.blur.suspected;guard();candidate={src,residuals:await residualsFor(src),adopted:false};
      }catch(e){guard();lamaError=errMsg(e);}
    };
    const large=coverage>PART_TEXT_SMALL_REPAIR_COVERAGE,mode=options.mode??'lama',policy=options.policy??'auto';report.policy=policy;
    // 旧件 OCR 没有计费模型上下文时仍提供免费候选，但大面积候选只供审阅。
    if(mode==='lama'||mode==='auto'&&partTextRepairPlan(policy,coverage,false,!!options.card).local)await localRepair();
    if(mode==='model'&&policy!=='local'||mode==='auto'&&policy!=='local'&&(large||report.blur?.suspected)){
      if(options.card){
        report.method='model-inpaint';
        try{
          const prompt=['只删除蒙版内的文字，按周围颜色、背景和图案补全，不制造模糊色块；蒙版以外不变。','图1是带残字的原高清件。',...partRemoveCopyPrompt(item,true).split('\n').filter(line=>!/^图[12]/.test(line))].join('\n');
          const src=await modelPartTextRepair(item.result!.src,mask,options.card,prompt,signal,()=>{report.extraCalls++;options.onProgress?.(options.card!.id.startsWith('comfy-template:')?'模型局部去字 · 本地额外 1 次':'模型局部去字 · 多计费 1 次');});guard();
          const blur=await inspectPartTextRepair(src,mask);guard();const residuals=await residualsFor(src);
          // 模型同样不能自动采用明显模糊的结果；不再自动提交第二次模型请求。
          if(blur.suspected)throw Error('模型去字区域仍可能模糊，未自动采用');
          candidate={src,residuals,adopted:mode==='auto'&&!residuals.length};report.blur=blur;
          report.message=[report.lamaBlurred?'LaMa 去字区域可能模糊，已改用模型局部去字':'',residuals.length?'模型局部去字后仍有文字，请检查候选':'已按膨胀文字蒙版合回，蒙版外像素保持'].filter(Boolean).join('；');
        }catch(e){guard();const reason=errMsg(e);if(!candidate)await localRepair();
          report.message=`模型局部去字未完成：${reason}；${candidate?'已保留 LaMa 候选':'LaMa 候选也未完成：'+lamaError}`;
        }
      }else report.message='残字面积较大或去字区域可能模糊，请用模型局部去字；未自动调用计费模型';
    }
    const rejected=!!report.blur?.suspected;
    if(candidate){candidate={...candidate,adopted:candidate.adopted||mode==='auto'&&!large&&report.method==='lama'&&!candidate.residuals.length&&!rejected};if(rejected)candidate.adopted=false;}
    if(rejected)report.message=['去字区域可能模糊，未自动采用',report.message].filter(Boolean).join('；');
    if(policy==='local')report.message=['按设置只用本地补救',large||rejected?'候选待残字审阅':'',report.message,lamaError?'LaMa 未完成：'+lamaError:''].filter(Boolean).join('；');
    return {...item,result:{...item.result!,textRemoval:report,textResiduals:candidate?.adopted?candidate.residuals:item.result!.textResiduals,textCheckError:!candidate?(report.message||lamaError):undefined},textConversion:{...conversion,texts:conversion.source==='sheet'?conversion.texts:texts,rendered:undefined,candidate}};
}
/** OCR 后保持免费路径；已确认重绘的同模型最多额外局部去字一次。取消仍向上传播。 */
export async function autoCleanPartText(item:QuickElementItem,signal:AbortSignal,guard=()=>signal.throwIfAborted(),checked?:PartResultOcr,options:Omit<PartTextRepairOptions,'mode'>={}):Promise<QuickElementItem> {
  const conversion=partTextState(item);if(!item.result||quickElementTextOnly(item)&&item.result.method==='text-only'||conversion?.mode!=='editable'||conversion.candidate?.adopted)return item;
  try {
    // 重绘调用方只传冻结模型；按当前画布、本件 ID 与识别底图寻找所属 job，策略在本次修补开始时冻结。
    const state=useBoard.getState(),job=state.nodes.filter(n=>n.data.quickElementJob).map(n=>n.data.quickElementJob as QuickElementJob).find(j=>j.boardId===state.activeId&&j.items.some(i=>i.id===item.id&&i.textConversion?.baseSrc===conversion.baseSrc)),policy=options.policy??job?.textRepairPolicy;
    if(policy!=='local'&&options.card&&item.result.textRemoval?.extraCalls)return item; // 同一结果不自动重复计费；切为本地后仍可免费补救。
    return await repairPartTextItem(item,signal,guard,checked,{...options,policy,mode:'auto'});
  }catch(e){guard();return {...item,result:{...item.result,textCheckError:'本地自动去字未完成：'+errMsg(e)}};}
}
export const UNKNOWN_PART_TEXT_CONFIDENCE=.8;
const normalizedCopy=(s:string)=>s.normalize('NFKC').replace(/\s/g,'').toLowerCase();
function knownPartText(hit:PosterOcrCandidate,texts:PosterText[]) {
  const b=normalizedCopy(hit.text);return !!b&&texts.some(t=>[t.rawText,t.confirmedText].some(copy=>{const a=normalizedCopy(copy);return !!a&&(b.includes(a)||b.length>=2&&a.includes(b));}));
}
const ocrBox=(row:PosterOcrCandidate):PosterText['sourceBox']=>{
  const x=Math.min(...row.polygon.map(p=>p[0])),y=Math.min(...row.polygon.map(p=>p[1]));
  return [x,y,Math.max(...row.polygon.map(p=>p[0]))-x,Math.max(...row.polygon.map(p=>p[1]))-y];
};
function ignoredPartText(hit:PosterOcrCandidate,ignored:PosterOcrCandidate[]) {
  const copy=normalizedCopy(hit.text);
  return ignored.some(row=>{
    const value=normalizedCopy(row.text);
    return !!copy&&!!value&&(copy===value||Math.min(copy.length,value.length)>=2&&(copy.includes(value)||value.includes(copy)))||partTextOverlaps(ocrBox(hit),ocrBox(row));
  });
}
/** ignored 与 texts 使用相同来源空间；总稿像素按件框换到当前结果像素。 */
function partIgnoredInResult(item:QuickElementItem,result:QuickElementResult):PosterOcrCandidate[] {
  const c=partTextState(item),ignored=c?.ignored??[];
  if(c?.source!=='sheet')return ignored;
  const box=quickElementPixelBox(item.box,c.sourceSize!);
  return ignored.map(row=>({...row,polygon:row.polygon.map(([x,y])=>[(x-box.x)*result.width/box.w,(y-box.y)*result.height/box.h] as [number,number])}));
}
/** 在最终并集上保护忽略行，避免已知文字的外扩边缘擦入图形文字。 */
function protectIgnoredText(mask:HTMLCanvasElement,ignored:PosterOcrCandidate[]) {
  const ctx=mask.getContext('2d')!;ctx.globalCompositeOperation='source-over';ctx.fillStyle=ctx.strokeStyle='#000';ctx.lineWidth=4;
  for(const row of ignored){ctx.beginPath();row.polygon.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.fill();ctx.stroke();}
}
export const PART_TEXT_REPAIR_MAX_COVERAGE=.9,PART_TEXT_REPAIR_CONTEXT_RATIO=.2;
/** 所有已确认行一起去字，不能互相保护而把内嵌小行的蒙版清空；ignored 最后统一保护。 */
export function partTextRemovalMask(width:number,height:number,texts:PosterText[],ignored:PosterOcrCandidate[]=[]) {
  const mask=document.createElement('canvas');mask.width=width;mask.height=height;const ctx=mask.getContext('2d')!;
  ctx.fillStyle='#000';ctx.fillRect(0,0,width,height);ctx.fillStyle=ctx.strokeStyle='#fff';ctx.lineJoin='round';
  for(const t of texts){const [x,y,w,h]=t.sourceBox,p=t.sourcePolygon.length===4?t.sourcePolygon:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
    ctx.lineWidth=2*textRepairPadding(t);ctx.beginPath();p.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.fill();ctx.stroke();}
  const pixels=ctx.getImageData(0,0,width,height);for(let i=0;i<pixels.data.length;i+=4)pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=pixels.data[i]>0?255:0;ctx.putImageData(pixels,0,0);
  protectIgnoredText(mask,ignored);return mask;
}
const partMaskCoverage=(mask:HTMLCanvasElement)=>{const p=mask.getContext('2d')!.getImageData(0,0,mask.width,mask.height).data;let n=0;for(let i=0;i<p.length;i+=4)if(p[i])n++;return n/(mask.width*mask.height);};
/** 满片大字加修补上下文，修后逐像素合回并裁回原尺寸；不扩大最终素材或改蒙版外像素。 */
async function repairPartMask(src:string,mask:HTMLCanvasElement,signal:AbortSignal,context?:{sheet:{src:string};box:QuickElementItem['box']}) {
  const maskCoverage=partMaskCoverage(mask);
  let image=src,working=mask,px=0,py=0;
  if(maskCoverage>PART_TEXT_REPAIR_MAX_COVERAGE){
    px=Math.max(2,Math.ceil(mask.width*PART_TEXT_REPAIR_CONTEXT_RATIO));py=Math.max(2,Math.ceil(mask.height*PART_TEXT_REPAIR_CONTEXT_RATIO));
    image=(await runPartsPixelTask({type:'textContext',image:{src},...context,padding:[px,py]},{signal})).png;
    working=document.createElement('canvas');working.width=mask.width+2*px;working.height=mask.height+2*py;
    const ctx=working.getContext('2d')!;ctx.fillStyle='#000';ctx.fillRect(0,0,working.width,working.height);ctx.drawImage(mask,px,py);
  }
  const repairCoverage=partMaskCoverage(working),maskSrc=await canvasPng(working);signal.throwIfAborted();
  const repaired=await repairPoster(image,maskSrc,signal,'lama');signal.throwIfAborted();
  const composed=await runPartsPixelTask({type:'textComposite',image:{src:image},repaired:{src:repaired.src},maskImage:{src:maskSrc}},{signal});
  const result=px||py?await runPartsPixelTask({type:'textCrop',image:{src:composed.png},box:[px/working.width,py/working.height,mask.width/working.width,mask.height/working.height]},{signal}):composed;
  return {src:result.png,maskCoverage,repairCoverage};
}
export const partResidualHit=(hit:PosterOcrCandidate,texts:PosterText[],ignored:PosterOcrCandidate[]=[])=>!!hit.text.trim()&&!ignoredPartText(hit,ignored)&&(knownPartText(hit,texts)||/[\p{L}\p{N}]/u.test(hit.text)&&(hit.confidence??0)>=UNKNOWN_PART_TEXT_CONFIDENCE);
const partResidualMessage=(hit:PosterOcrCandidate,texts:PosterText[])=>knownPartText(hit,texts)?hit.text:'结果上新出现的文字：'+hit.text;
export const PART_RESULT_OCR_LONG_EDGE=2048;
/** 只在内存中沿本次复检传递，既不持久化也不参与指纹。 */
export type PartResultOcr={src:string;rows:PosterOcrCandidate[];options:PosterOcrOptions};
function resultOcrOptions(item:QuickElementItem,result:QuickElementResult):PosterOcrOptions {
  const c=partTextState(item),texts=c?.texts??[],scale=c?.source==='sheet'?result.height/(item.box[3]*c.sourceSize!.height):1;
  const sizes=texts.map(t=>Math.min(t.sourceBox[2],t.sourceBox[3])*scale).filter(n=>n>0&&Number.isFinite(n));
  return {maxLongEdge:PART_RESULT_OCR_LONG_EDGE,tiles:'auto',...(sizes.length?{minTextHeight:Math.min(...sizes)}:{})};
}
/** 自动复检只读结果；OCR 缺失或失败保留素材，不再调用模型。 */
export async function checkPartResultText(item:QuickElementItem,result:QuickElementResult,signal:AbortSignal,capture?:(scan:PartResultOcr)=>void):Promise<QuickElementResult> {
  const texts=partTextState(item)?.texts.filter(t=>t.confirmedText.trim())??[],ignored=partIgnoredInResult(item,result);
  if(item.textMode!=='editable')return result;
  try {
    const options=resultOcrOptions(item,result),rows=await recognize(result.src,signal,options);capture?.({src:result.src,rows,options});
    const merged=mergeSheetTextLines(rows.filter(hit=>!ignoredPartText(hit,ignored)),{width:result.width,height:result.height});
    // 未知文字按原始命中置信度判定，不能被同行低置信度花纹拉低。
    const hits=[...merged.filter(hit=>knownPartText(hit,texts)),...rows.filter(hit=>!knownPartText(hit,texts)&&partResidualHit(hit,texts,ignored))];
    const residuals=hits.map(hit=>partResidualMessage(hit,texts));
    return {...result,textResiduals:[...new Set(residuals)]};
  }catch(e){signal.throwIfAborted();return {...result,textCheckError:errMsg(e)};}
}
/** 仅标注上传副本；原图和已付费素材保持不动，定位失败由重绘入口阻止提交。 */
export async function partTextReference(job:QuickElementJob,item:QuickElementItem,cropSrc:string,signal:AbortSignal):Promise<{src:string;preprocessed:boolean;reason?:string;method?:'model-regions';maskCoverage?:number;repairCoverage?:number}> {
  const conversion=partTextState(item);if(item.textMode!=='editable'||!conversion?.texts.length)return {src:cropSrc,preprocessed:false};
  try {
    const canvas=await canvasFrom(cropSrc),box=quickElementPixelBox(item.box,job.sourceSize);
    let map=([x,y]:[number,number]):[number,number]=>[x-box.x,y-box.y];
    if(conversion.source!=='sheet'){
      const refs=await runPartsPixelTask({type:'references',sheet:{src:job.sourceSrc},items:[{box:item.box,fgBox:item.fgBox}]},{signal});
      const bounds=await runPartsPixelTask({type:'bounds',image:{src:item.result!.src}},{signal}),visible=bounds.alpha,ref=refs.refs[0];
      if(!visible)return {src:cropSrc,preprocessed:false,reason:'已有结果没有可见像素，无法定位文字'};
      map=([x,y])=>[ref.x-box.x+(x-visible.x)*ref.w/visible.w,ref.y-box.y+(y-visible.y)*ref.h/visible.h];
    }
    const texts=conversion.texts.map(t=>{const [x,y,w,h]=t.sourceBox,[left,top]=map([x,y]),[right,bottom]=map([x+w,y+h]);
      return {...t,sourceBox:[left,top,right-left,bottom-top] as PosterText['sourceBox'],sourcePolygon:t.sourcePolygon.map(map)};});
    const mask=partTextRemovalMask(canvas.width,canvas.height,texts,(conversion.ignored??[]).map(row=>({...row,polygon:row.polygon.map(map)}))),maskCoverage=partMaskCoverage(mask);
    if(!maskCoverage)return {src:cropSrc,preprocessed:false,reason:'文字蒙版为空，请校准文字框',maskCoverage};
    const src=await annotateMaskOnImage(cropSrc,await partTextAlphaMask(mask));signal.throwIfAborted();
    return {src,preprocessed:true,method:'model-regions',maskCoverage};
  }catch(e){signal.throwIfAborted();const message=errMsg(e);return {src:cropSrc,preprocessed:false,reason:message.includes('区域为空或过大')?'文字蒙版为空或覆盖裁片超过 90%，请校准文字框或扩大裁片范围':message};}
}
