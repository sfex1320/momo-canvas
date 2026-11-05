import type {PosterJob, PosterText, PosterFont, PosterMatrix, PosterOcrCandidate, QuickElementJob, QuickElementItem, QuickElementResult} from './types';
import {useBoard} from './stores/boardStore';
import {nodeMainImage} from './nodeEdit';
import {recognizePoster, repairPoster, posterFonts} from './services/posterLocal';
import {loadImg} from './maskCanvas';
import {mergeOcrCandidates} from './poster/ocr';
import {fontRenderer, fitPosterText, matchPosterFonts} from './poster/textLayout';
import {renderText} from './poster/export';
import {multiplyPosterMatrices} from './poster/geometry';
import {posterTextMask,textRepairPadding} from './poster/originalSplit';
import {residualTextIssues} from './poster/quality';
import {beginTask, endTask, abortNode} from './runControl';
import {quickElementsBusy,editQuickElements} from './quickElements';
import {quickElementReady,quickElementPixelBox,quickElementFingerprint} from './quickElementRules';
import {errMsg,uid} from './utils';
import {sampleTextColor} from './partsTextColor';
import {sheetTextsFromOcr,sheetTextToOutput,mergeSheetTextLines} from './partsTextSheet';
import {alphaBounds,referenceBoundsFor,visibleBox,type PixelBounds} from './partsAssemble';
import {detectSheetParts} from './partsDetect';
import {posterModelFiles} from './posterEnv';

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
  const image=await loadImg(src),c=document.createElement('canvas');c.width=image.naturalWidth;c.height=image.naturalHeight;
  if(c.width>8192||c.height>8192||c.width*c.height>24_000_000)throw Error('文字处理图片超过安全尺寸');
  c.getContext('2d',{willReadFrequently:true})!.drawImage(image,0,0);return c;
}
/** 黑白衬底各识别一次，合并重叠行；透明原件始终保留。 */
async function recognize(src:string,signal:AbortSignal) {
  const c=await canvasFrom(src),ctx=c.getContext('2d')!,pixels=ctx.getImageData(0,0,c.width,c.height);
  if(!pixels.data.some((v,i)=>i%4===3&&v<255))return recognizePoster(src,signal);
  const items=[];
  for(const color of ['#ffffff','#000000']) {
    signal.throwIfAborted();const b=document.createElement('canvas');b.width=c.width;b.height=c.height;const bc=b.getContext('2d')!;
    bc.fillStyle=color;bc.fillRect(0,0,b.width,b.height);bc.drawImage(c,0,0);items.push(...await recognizePoster(b.toDataURL('image/png'),signal));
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
export function recognizeSheetPartText(job:QuickElementJob,id:string) {
  return task(job,id,async(item,signal,guard)=>{
    const sheet=await canvasFrom(job.sourceSrc),box=quickElementPixelBox(item.box,job.sourceSize),c=document.createElement('canvas');
    c.width=box.w;c.height=box.h;const ctx=c.getContext('2d')!;
    ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(sheet,box.x,box.y,box.w,box.h,0,0,box.w,box.h);
    const rows=await recognizePoster(c.toDataURL('image/png'),signal);guard();
    const data=ctx.getImageData(0,0,c.width,c.height).data,colorCandidates:Record<string,string[]>={},ignored:PosterOcrCandidate[]=[];
    const texts=sheetTextsFromOcr(rows,{width:c.width,height:c.height},{ignored}).map(t=>{
      const sampled=sampleTextColor(data,c.width,c.height,{box:t.sourceBox,polygon:t.sourcePolygon});colorCandidates[t.id]=sampled.candidates.map(c=>c.color);
      return {...t,color:sampled.color,sourceBox:[t.sourceBox[0]+box.x,t.sourceBox[1]+box.y,t.sourceBox[2],t.sourceBox[3]] as PosterText['sourceBox'],
        sourcePolygon:t.sourcePolygon.map(([x,y])=>[x+box.x,y+box.y] as [number,number]),transform:[...t.transform.slice(0,4),t.transform[4]+box.x,t.transform[5]+box.y] as PosterMatrix};
    });
    return {...item,textMode:'editable',textConversion:{source:'sheet',baseSrc:job.sourceSrc,sourceSize:job.sourceSize,sheetBox:[...item.box],mode:'editable',texts,colorCandidates,
      ignored:ignored.map(r=>({...r,polygon:r.polygon.map(([x,y])=>[x+box.x,y+box.y])}))}};
  },false);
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
    return {...item,...(existingResult?{textMode:'editable' as const}:{}),textConversion:{source:'result',baseSrc:item.result!.src,mode:'editable',texts,ignored,colorCandidates}};
  },!existingResult);
}
/** 恢复只转换已存行并本地取色，不重复 OCR；保留原条目的人工校对。 */
export function restoreIgnoredPartText(job:QuickElementJob,id:string) {
  return task(job,id,async(item,_signal,guard)=>{
    const c=partTextState(item);if(!c?.ignored?.length)return item;
    const canvas=await canvasFrom(c.baseSrc);guard();
    const pixels=canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height).data,colorCandidates={...c.colorCandidates};
    const restored=sheetTextsFromOcr(c.ignored,{width:canvas.width,height:canvas.height},{restoreIgnored:true}).map(t=>{
      const id='restored-'+uid(8),sampled=sampleTextColor(pixels,canvas.width,canvas.height,{box:t.sourceBox,polygon:t.sourcePolygon});
      colorCandidates[id]=sampled.candidates.map(c=>c.color);
      return {...t,id,source:c.source??'result',color:sampled.color};
    });
    return {...item,textConversion:{...c,texts:[...c.texts,...restored],ignored:undefined,colorCandidates,candidate:undefined,rendered:undefined}};
  },false);
}
export async function partFontMatches(item:QuickElementItem,text:PosterText,fonts:PosterFont[]) {
  return matchPosterFonts(text,partTextJob(item),fonts);
}
export function removePartText(job:QuickElementJob,id:string) {
  const item=job.items.find(i=>i.id===id);if(!item||!partTextCanUseResult(job,item))return Promise.reject(Error('已有高清件已过期，请先重绘本件'));
  return task(job,id,async(item,signal,guard)=>{
    const conversion=partTextState(item);if(!conversion||!conversion.texts.length||conversion.texts.some(t=>!t.confirmed||!t.confirmedText.trim()||!t.fontConfirmed))throw Error('请逐条校对文字并选择本机字体');
    const fonts=await posterFonts(true,signal);guard();const renderer=fontRenderer(fonts),adapter=partTextJob({...item,textConversion:{...conversion,source:'result'}}),texts=[];
    let sheetMapping:{ref:PixelBounds;visible:PixelBounds}|undefined;
    if(conversion.source==='sheet'){
      const sheet=await canvasFrom(conversion.baseSrc),p=sheet.getContext('2d')!.getImageData(0,0,sheet.width,sheet.height),d=detectSheetParts(p.data,p.width,p.height);
      const result=await canvasFrom(item.result!.src),r=result.getContext('2d')!.getImageData(0,0,result.width,result.height),alpha=alphaBounds(r.data,r.width,r.height);
      if(!alpha)throw Error('本件没有可见内容');sheetMapping={ref:referenceBoundsFor(p.data,p.width,p.height,item,d.uniform?d.background:null),visible:alpha};guard();
    }
    for(const t of conversion.texts){if(!fonts.some(f=>f.postScriptName===t.fontPostScriptName&&(!t.fontFamily||f.family===t.fontFamily)))throw Error('所选字体已卸载，请重新选择');
      if(sheetMapping){const {ref,visible}=sheetMapping,map=([x,y]:[number,number]):[number,number]=>[visible.x+(x-ref.x)*visible.w/ref.w,visible.y+(y-ref.y)*visible.h/ref.h];
        const [x,y,w,h]=t.sourceBox,[left,top]=map([x,y]);texts.push({...sheetTextToOutput(t,ref,visible,adapter.outputSize),sourceBox:[left,top,w*visible.w/ref.w,h*visible.h/ref.h] as PosterText['sourceBox'],sourcePolygon:t.sourcePolygon.map(map)});
      }else texts.push(t.orientation==='vertical'||t.rotationDeg? t:await fitPosterText(t,adapter));guard();}
    const original=await canvasFrom(item.result!.src),mask=document.createElement('canvas');mask.width=original.width;mask.height=original.height;const mc=mask.getContext('2d')!;mc.fillStyle='#000';mc.fillRect(0,0,mask.width,mask.height);
    // 各多边形用 lighten 取并集；黑底不会覆盖先前条目的白色区域。
    mc.globalCompositeOperation='lighten';for(const t of texts)mc.drawImage(posterTextMask({...adapter,texts},t,renderer,mask.width,mask.height,textRepairPadding(t)),0,0);
    const repaired=await repairPoster(item.result!.src,mask.toDataURL('image/png'),signal,'lama');guard();
    const result=await canvasFrom(repaired.src);if(result.width!==original.width||result.height!==original.height)throw Error('去字候选尺寸变化，未采用');
    const ctx=original.getContext('2d')!,p=ctx.getImageData(0,0,mask.width,mask.height),r=result.getContext('2d')!.getImageData(0,0,mask.width,mask.height),m=mc.getImageData(0,0,mask.width,mask.height);
    for(let k=0;k<p.data.length;k+=4)if(m.data[k]){p.data.set(r.data.subarray(k,k+4),k);}
    ctx.putImageData(p,0,0);const src=original.toDataURL('image/png'),recognized=await recognize(src,signal);guard();
    const normalize=(s:string)=>s.normalize('NFKC').replace(/\s/g,'');
    const residuals=residualTextIssues({...adapter,texts},recognized).map(i=>i.message);
    for(const hit of recognized)if(texts.some(t=>[t.rawText,t.confirmedText].some(copy=>normalize(copy)&&normalize(hit.text).includes(normalize(copy))))){
      const message='去字候选仍命中原文字：'+hit.text;if(!residuals.includes(message))residuals.push(message);
    }
    return {...item,textConversion:{...conversion,texts:conversion.source==='sheet'?conversion.texts:texts,rendered:undefined,candidate:{src,residuals,adopted:false}}};
  },false);
}
/** 自动复检只读结果；OCR 缺失或失败保留素材，不再调用模型。 */
export async function checkPartResultText(item:QuickElementItem,result:QuickElementResult,signal:AbortSignal):Promise<QuickElementResult> {
  const texts=partTextState(item)?.texts.filter(t=>t.confirmed&&t.confirmedText.trim())??[];
  if(item.textMode!=='editable'||!texts.length)return result;
  try {
    const rows=mergeSheetTextLines(await recognize(result.src,signal),{width:result.width,height:result.height});
    const normalize=(s:string)=>s.normalize('NFKC').replace(/\s/g,'').toLowerCase();
    const residuals=rows.filter(hit=>texts.some(t=>{const a=normalize(t.confirmedText),b=normalize(hit.text);return b&&(b.includes(a)||b.length>=2&&a.includes(b));})).map(hit=>hit.text);
    return {...result,textResiduals:[...new Set(residuals)]};
  }catch(e){signal.throwIfAborted();return {...result,textCheckError:errMsg(e)};}
}
/** 文字语义与缓存同用输出空间；框用实际字形缓存边界。 */
export async function preparePartText(item:QuickElementItem,output:{width:number;height:number},fonts:PosterFont[],reference?:PixelBounds) {
  const c=partTextState(item);if(item.textMode==='editable'&&!c)throw Error('文字来源或范围已变化，请重新识别总稿裁片');if(!partTextActive(item))return item;
  const matrix=partTextTransform(item.placement!.box,item.result!,output),renderer=fontRenderer(fonts),rendered=[];
  for(const t of c!.texts){
    if(!fonts.some(f=>f.postScriptName===t.fontPostScriptName&&(!t.fontFamily||f.family===t.fontFamily)))throw Error(`缺少本机字体：${t.fontFamily||t.fontPostScriptName}`);
    let text:PosterText;
    if(c!.source==='sheet'){
      if(!reference)throw Error('缺少总稿文字紧框');const b=visibleBox(item.placement!.box,item.placement!.alpha);
      text=sheetTextToOutput(t,reference,{x:b[0]*output.width,y:b[1]*output.height,w:b[2]*output.width,h:b[3]*output.height},output);
    }else text={...t,transform:multiplyPosterMatrices(matrix,t.transform),mode:'editable'};
    const layer=renderText(text,renderer);
    rendered.push({src:layer.canvas.toDataURL('image/png'),text,box:[layer.left/output.width,layer.top/output.height,layer.canvas.width/output.width,layer.canvas.height/output.height] as [number,number,number,number]});}
  return {...item,textConversion:{...c!,rendered}};
}
