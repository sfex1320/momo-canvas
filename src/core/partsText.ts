import type {PosterJob, PosterText, PosterFont, PosterMatrix, PosterOcrCandidate, QuickElementJob, QuickElementItem, QuickElementResult} from './types';
import {useBoard} from './stores/boardStore';
import {nodeMainImage} from './nodeEdit';
import {recognizePoster, repairPoster, posterFonts,type PosterOcrOptions} from './services/posterLocal';
import {imageCanvas,canvasPng} from './imagePixels';
import {runPartsPixelTask} from './partsPixelClient';
import {mergeOcrCandidates} from './poster/ocr';
import {fontRenderer, fitPosterText} from './poster/textLayout';
import {autoMatchPartFonts,ensurePartTextFont,matchPartFonts,fitPartText} from './partsFontMatch';
import {renderText} from './poster/export';
import {multiplyPosterMatrices} from './poster/geometry';
import {textRepairPadding} from './poster/originalSplit';
import {residualTextIssues} from './poster/quality';
import {beginTask, endTask, abortNode} from './runControl';
import {quickElementsBusy,editQuickElements} from './quickElements';
import {quickElementReady,quickElementTextOnly,quickElementPixelBox,quickElementFingerprint} from './quickElementRules';
import {errMsg,uid} from './utils';
import {sampleTextColor} from './partsTextColor';
import {sheetTextsFromOcr,sheetTextToOutput,mergeSheetTextLines,partTextOverlaps,supplementPartTextLines,mergedPartIgnoredText} from './partsTextSheet';
import {visibleBox,type PixelBounds} from './partsAssemble';
import {posterModelFiles} from './posterEnv';

type TextConversion=NonNullable<QuickElementItem['textConversion']>;
const renderedCache=new Map<object,{layers:NonNullable<TextConversion['rendered']>;chars:number}>();
let renderedChars=0;
/** 派生 PNG 仅存 32M 字符/128 项 LRU。非枚举读口兼容现有调用，JSON/展开/撤销快照均不携带 PNG。 */
export function cachePartTextRendered(conversion:TextConversion,layers:TextConversion['rendered']):TextConversion {
  const copy={...conversion};delete copy.rendered;
  if(!layers)return copy;
  const key={},chars=layers.reduce((n,l)=>n+l.src.length,0);
  if(chars<=32*1024*1024){renderedCache.set(key,{layers,chars});renderedChars+=chars;
    while(renderedChars>32*1024*1024||renderedCache.size>128){const [old,entry]=renderedCache.entries().next().value!;renderedChars-=entry.chars;renderedCache.delete(old);}
  }
  Object.defineProperty(copy,'rendered',{enumerable:false,configurable:true,get(){const entry=renderedCache.get(key);if(entry){renderedCache.delete(key);renderedCache.set(key,entry);}return entry?.layers;}});
  return copy;
}

/** placement 已经包含 contain/stretch 的最终整件画板，不能再做一次居中。 */
export function partTextTransform(box: number[], local: {width:number;height:number}, output: {width:number;height:number}): PosterMatrix {
  if (![...box,local.width,local.height,output.width,output.height].every(Number.isFinite) || Math.min(local.width,local.height,output.width,output.height,box[2],box[3])<=0) throw Error('文字放置尺寸无效');
  return [box[2]*output.width/local.width,0,0,box[3]*output.height/local.height,box[0]*output.width,box[1]*output.height];
}
/** 仅给旧排字/蒙版函数提供件内的恒等空间，不改变海报作业。 */
export function partTextJob(item: QuickElementItem): PosterJob {
  const c=item.textConversion,r=item.result!,sheet=c?.source==='sheet',size=sheet?c.sourceSize!:{width:r.width,height:r.height},src=sheet?c.baseSrc:r.src;
  return {schemaVersion:1,id:item.id,boardId:'',sourceNodeId:'',sourceHash:src,inputRevision:0,revision:0,stage:'review_text',sourceSrc:src,
    sourceSize:size,inferenceSize:size,outputSize:size,sourceToInference:[1,0,0,1,0,0],inferenceToOutput:[1,0,0,1,0,0],layers:[],texts:item.textConversion?.texts??[],issues:[],completedStages:{}};
}
export const partTextState=(item:QuickElementItem)=>item.textConversion?.source==='sheet'?
  (item.textMode==='editable'&&JSON.stringify(item.textConversion.sheetBox)===JSON.stringify(item.box)?item.textConversion:undefined):
  item.textConversion?.baseSrc===item.result?.src?item.textConversion:undefined;
export const partTextActive=(item:QuickElementItem)=>{const c=partTextState(item);return c?.mode==='editable'&&(c.source==='sheet'||!!c.candidate?.adopted);};
export function partBitmapSrc(item:QuickElementItem) {
  const c=partTextState(item);return c?.mode==='editable'&&c.candidate?.adopted?c.candidate.src:item.result!.src;
}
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
      return {...t,sourceBox:[t.sourceBox[0]+box.x,t.sourceBox[1]+box.y,t.sourceBox[2],t.sourceBox[3]] as PosterText['sourceBox'],
        sourcePolygon:t.sourcePolygon.map(([x,y])=>[x+box.x,y+box.y] as [number,number]),transform:[...t.transform.slice(0,4),t.transform[4]+box.x,t.transform[5]+box.y] as PosterMatrix};
    });
    // 满裁片的大字没有框外采样圈；取色使用总稿坐标与上下文，避免把底色回填成字色。
    const samples=await runPartsPixelTask({type:'textColors',image:{src:job.sourceSrc},texts:located},{signal});guard();
    const texts=located.map((t,n)=>{const sampled=samples[n];colorCandidates[t.id]=sampled.candidates.map(c=>c.color);return {...t,color:sampled.color};});
    if(supplement){
      const previous={...item.textConversion,source:'sheet' as const,baseSrc:job.sourceSrc,sourceSize:job.sourceSize,sheetBox:[...item.box] as QuickElementItem['box'],mode:'editable' as const,texts:item.textConversion?.texts??[]},merged=supplementPartTextLines(previous.texts,texts),fresh=merged.fresh;
      for(let n=0;n<merged.texts.length;n++)if(merged.refit.has(merged.texts[n].id)){merged.texts[n]=await fitPartText(merged.texts[n]);guard();}
      const freshColors=Object.fromEntries(fresh.map(t=>[t.id,colorCandidates[t.id]]));
      let updated:QuickElementItem={...item,textConversion:{...previous,texts:fresh,colorCandidates:freshColors,mergeOcrPending:undefined}};
      try{const fonts=await posterFonts(false,signal);guard();if(!fonts.length)throw Error('本机字体清单不可用');updated=await autoMatchPartFonts(updated,partTextJob(updated),fonts,signal);guard();}catch(e){guard();updated={...updated,textConversion:{...updated.textConversion!,ocrError:'合并件字体自动匹配未完成：'+errMsg(e)}};}
      const used=new Set(previous.texts.map(t=>t.id)),added=updated.textConversion!.texts.map(t=>{let id=t.id;while(used.has(id))id+='-new';used.add(id);if(freshColors[t.id])freshColors[id]=freshColors[t.id];return {...t,id};});
      return classifyPartText(job,{...updated,textConversion:{...updated.textConversion!,texts:[...merged.texts,...added],ignored:mergedPartIgnoredText([...(previous.ignored??[]),...ignored.map(r=>({...r,polygon:r.polygon.map(([x,y])=>[x+box.x,y+box.y] as [number,number])}))],texts),colorCandidates:{...previous.colorCandidates,...freshColors},mergeOcrChecked:true}},signal,guard);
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
  return task(job,id,(item,signal,guard)=>repairPartTextItem(item,signal,guard),false);
}
async function repairPartTextItem(item:QuickElementItem,signal:AbortSignal,guard:()=>void,checked?:PartResultOcr):Promise<QuickElementItem> {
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
    const ignored=partIgnoredInResult(item,item.result!);
    const reusable=checked?.src===item.result!.src?checked:undefined;
    const hits=(reusable?.rows??await recognize(item.result!.src,signal)).filter(hit=>partResidualHit(hit,texts,ignored));guard();
    const detected=sheetTextsFromOcr(hits,adapter.sourceSize,{restoreIgnored:true});
    const mask=partTextRemovalMask(original.width,original.height,[...texts,...detected],ignored);
    const {src}=await repairPartMask(item.result!.src,mask,signal);guard();
    const recognized=await recognize(src,signal,reusable?.options);guard();
    const residuals=[...new Set([...residualTextIssues({...adapter,texts},recognized.filter(hit=>knownPartText(hit,texts)||!ignoredPartText(hit,ignored))).map(i=>i.message),...recognized.filter(hit=>partResidualHit(hit,texts,ignored)).map(hit=>partResidualMessage(hit,texts))])];
    return {...item,textConversion:{...conversion,texts:conversion.source==='sheet'?conversion.texts:texts,rendered:undefined,candidate:{src,residuals,adopted:false}}};
}
/** OCR 后及重绘残字共用一次免费修补；失败只留提示，取消仍向上传播。 */
export async function autoCleanPartText(item:QuickElementItem,signal:AbortSignal,guard=()=>signal.throwIfAborted(),checked?:PartResultOcr):Promise<QuickElementItem> {
  const conversion=partTextState(item);if(!item.result||quickElementTextOnly(item)&&item.result.method==='text-only'||conversion?.mode!=='editable'||conversion.candidate?.adopted)return item;
  try {
    const [lama]=await posterModelFiles(['big-lama.pt']);guard();
    if(!lama)return {...item,result:{...item.result,textCheckError:'本地 LaMa 不可用，已保留高清结果，可安装环境后去字'}};
    const cleaned=await repairPartTextItem(item,signal,guard,checked),candidate=cleaned.textConversion!.candidate!;
    return {...cleaned,result:{...item.result,textResiduals:candidate.residuals,textCheckError:undefined},
      textConversion:{...cleaned.textConversion!,candidate:{...candidate,adopted:!candidate.residuals.length}}};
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
export const partResidualHit=(hit:PosterOcrCandidate,texts:PosterText[],ignored:PosterOcrCandidate[]=[])=>!!hit.text.trim()&&(knownPartText(hit,texts)||/[\p{L}\p{N}]/u.test(hit.text)&&!ignoredPartText(hit,ignored)&&(hit.confidence??0)>=UNKNOWN_PART_TEXT_CONFIDENCE);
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
    const merged=mergeSheetTextLines(rows.filter(hit=>knownPartText(hit,texts)||!ignoredPartText(hit,ignored)),{width:result.width,height:result.height});
    // 未知文字按原始命中置信度判定，不能被同行低置信度花纹拉低。
    const hits=[...merged.filter(hit=>knownPartText(hit,texts)),...rows.filter(hit=>!knownPartText(hit,texts)&&partResidualHit(hit,texts,ignored))];
    const residuals=hits.map(hit=>partResidualMessage(hit,texts));
    return {...result,textResiduals:[...new Set(residuals)]};
  }catch(e){signal.throwIfAborted();return {...result,textCheckError:errMsg(e)};}
}
/** 文字语义与缓存同用输出空间；框用实际字形缓存边界。 */
export async function preparePartText(item:QuickElementItem,output:{width:number;height:number},fonts:PosterFont[],reference?:PixelBounds,sheet?:Pick<QuickElementJob,'sourceSrc'|'sourceSize'>) {
  const c=partTextState(item);if(item.textMode==='editable'&&!c)throw Error('文字来源或范围已变化，请重新识别总稿裁片');if(!partTextActive(item))return item;
  const matrix=partTextTransform(item.placement!.box,item.result!,output),renderer=fontRenderer(fonts),rendered=[];
  if(!fonts.length&&c!.texts.length)throw Error('本机字体清单不可用：'+c!.texts.map(t=>t.fontFamily||t.fontPostScriptName).join('、'));
  const texts=c!.texts.map(t=>ensurePartTextFont(t,fonts));
  for(const original of texts){
    const toOutput=(t:PosterText):PosterText=>{
      if(c!.source==='sheet'){
        const only=quickElementTextOnly(item),ref=only?quickElementPixelBox(item.box,c!.sourceSize!):reference;if(!ref)throw Error('缺少总稿文字紧框');
        const b=only?item.placement!.box:visibleBox(item.placement!.box,item.placement!.alpha);
        return sheetTextToOutput(t,ref,{x:b[0]*output.width,y:b[1]*output.height,w:b[2]*output.width,h:b[3]*output.height},output);
      }
      return {...t,transform:multiplyPosterMatrices(matrix,t.transform),mode:'editable'};
    };
    let text=original,layer:ReturnType<typeof renderText>|undefined;
    try{text=toOutput(original);layer=renderText(text,renderer);}catch{
      // 单行先强制使用已安装兜底字体重试，不影响其他原生文字。
      try{text=toOutput(ensurePartTextFont({...original,fontFamily:'',fontPostScriptName:''},fonts));layer=renderText(text,renderer);}catch{}
    }
    if(layer){rendered.push({src:layer.canvas.toDataURL('image/png'),text,box:[layer.left/output.width,layer.top/output.height,layer.canvas.width/output.width,layer.canvas.height/output.height] as [number,number,number,number]});continue;}
    const [x,y,w,h]=original.sourceBox,crop=document.createElement('canvas');
    let sample=original.sourceBox,src=c!.baseSrc;
    if(c!.source!=='sheet'&&sheet){const b=item.box,s=sheet.sourceSize;src=sheet.sourceSrc;sample=[b[0]*s.width+x*b[2]*s.width/item.result!.width,b[1]*s.height+y*b[3]*s.height/item.result!.height,w*b[2]*s.width/item.result!.width,h*b[3]*s.height/item.result!.height];}
    const source=await canvasFrom(src);crop.width=Math.max(1,Math.ceil(sample[2]));crop.height=Math.max(1,Math.ceil(sample[3]));
    crop.getContext('2d')!.drawImage(source,...sample,0,0,crop.width,crop.height);
    let b:QuickElementItem['box'];
    if(c!.source==='sheet'){
      const v=quickElementTextOnly(item)?item.placement!.box:visibleBox(item.placement!.box,item.placement!.alpha),r=quickElementTextOnly(item)?quickElementPixelBox(item.box,c!.sourceSize!):reference!;
      b=[v[0]+(x-r.x)*v[2]/r.w,v[1]+(y-r.y)*v[3]/r.h,w*v[2]/r.w,h*v[3]/r.h];
    }else {const p=item.placement!.box;b=[p[0]+x*p[2]/item.result!.width,p[1]+y*p[3]/item.result!.height,w*p[2]/item.result!.width,h*p[3]/item.result!.height];}
    rendered.push({src:await canvasPng(crop),text:original,box:b,bitmapFallback:true});
  }
  return {...item,textConversion:cachePartTextRendered({...c!,texts},rendered)};
}

/** 仅处理上传副本；原图和已付费原始素材保持不动，失败不阻断重绘。 */
export async function partTextReference(job:QuickElementJob,item:QuickElementItem,cropSrc:string,signal:AbortSignal):Promise<{src:string;preprocessed:boolean;reason?:string;method?:'lama'|'median';maskCoverage?:number;repairCoverage?:number}> {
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
    const mask=partTextRemovalMask(canvas.width,canvas.height,texts,(conversion.ignored??[]).map(row=>({...row,polygon:row.polygon.map(map)}))),mc=mask.getContext('2d')!,maskCoverage=partMaskCoverage(mask);
    if(!maskCoverage)return {src:cropSrc,preprocessed:false,reason:'文字蒙版为空，请校准文字框',maskCoverage};
    let lama=false,reason='';try{[lama]=await posterModelFiles(['big-lama.pt']);}catch(e){signal.throwIfAborted();reason='无法检查 LaMa：'+errMsg(e);}signal.throwIfAborted();
    if(lama){try{
      const repaired=await repairPartMask(cropSrc,mask,signal,{sheet:{src:job.sourceSrc},box:item.box});
      return {...repaired,preprocessed:true,method:'lama'};
    }catch(e){signal.throwIfAborted();reason='LaMa：'+errMsg(e);}}
    // 无 LaMa 时从文字框周边非蒙版像素取中值色，填充副本中的蒙版范围。
    const ctx=canvas.getContext('2d')!,pixels=ctx.getImageData(0,0,canvas.width,canvas.height),maskPixels=mc.getImageData(0,0,mask.width,mask.height).data;
    let complete=true;
    for(const t of texts){
      const [x,y,w,h]=t.sourceBox,pad=textRepairPadding(t)+3,left=Math.max(0,Math.floor(x-pad)),top=Math.max(0,Math.floor(y-pad)),right=Math.min(canvas.width,Math.ceil(x+w+pad)),bottom=Math.min(canvas.height,Math.ceil(y+h+pad));
      const colors:number[][]=[[],[],[]];
      for(let py=top;py<bottom;py++)for(let px=left;px<right;px++){const i=(py*canvas.width+px)*4;if(!maskPixels[i]&&pixels.data[i+3]>=240)for(let k=0;k<3;k++)colors[k].push(pixels.data[i+k]);}
      if(!colors[0].length){complete=false;continue;}
      const rgb=colors.map(values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)]);
      for(let py=top;py<bottom;py++)for(let px=left;px<right;px++){const i=(py*canvas.width+px)*4;if(maskPixels[i])for(let k=0;k<3;k++)pixels.data[i+k]=rgb[k];}
      await new Promise<void>(resolve=>setTimeout(resolve,0));signal.throwIfAborted();
    }
    ctx.putImageData(pixels,0,0);return {src:await canvasPng(canvas),preprocessed:complete,method:'median',maskCoverage,reason:reason||(!lama?'本地 LaMa 未安装，仅用周边中值色补底':!complete?'文字框周边没有可用于补底的像素':undefined)};
  }catch(e){signal.throwIfAborted();const message=errMsg(e);return {src:cropSrc,preprocessed:false,reason:message.includes('区域为空或过大')?'文字蒙版为空或覆盖裁片超过 90%，请校准文字框或扩大裁片范围':message};}
}
