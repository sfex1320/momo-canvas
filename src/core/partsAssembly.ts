import type {AppNode, GroupData, ImageData, QuickElementJob, QuickElementItem, PosterFont, PosterText} from './types';
import {useBoard} from './stores/boardStore';
import {nodeMainImage} from './nodeEdit';
import {quickElementsBusy} from './quickElements';
import {quickElementReady} from './quickElementRules';
import {imageFingerprint,keyedForFingerprint} from './imageKey';
import {imagePng} from './imagePixels';
import {runPartsPixelTask,retainPartsPixelSheet} from './partsPixelClient';
import {placementFor, type PixelBounds} from './partsAssemble';
import {layerOutputSize, layerRect} from './layerGeometry';
import {composePositionedLayers, layeredPsdBytes, exportPhotoshopTiff, type ExportLayer} from './layering';
import {dataUrlToBytes, isTauri, sanitizeFilename, uid} from './utils';
import {productionPrefs, productionRun} from './productionTools';
import {partBitmapSrc, partTextState, partTextActive, preparePartText} from './partsText';
import {posterFonts} from './services/posterLocal';
import {partMember, readPartVector, buildPartsSvg, type PartVectorRow} from './partsVector';

export type AssemblyOptions = Partial<Pick<NonNullable<QuickElementJob['assembly']>, 'outputScale' | 'background' | 'backgroundColor' | 'order' | 'hidden'>>;
/** 草稿层序为底→顶；旧稿沿用 items 顺序，未知或重复 ID 不影响其余构件。 */
export function partsAssemblyItems(job: QuickElementJob, includeHidden = false) {
  const targets = job.items.filter(i => i.selected && quickElementReady(job, i));
  const byId = new Map(targets.map(i => [i.id, i])), ordered: QuickElementItem[] = [];
  for (const id of job.assembly?.order ?? []) {const item = byId.get(id); if (item) {ordered.push(item); byId.delete(id);}}
  ordered.push(...targets.filter(i => byId.has(i.id)));
  const hidden = new Set(job.assembly?.hidden ?? []);
  return includeHidden ? ordered : ordered.filter(i => !hidden.has(i.id));
}
const chosen = (job: QuickElementJob) => partsAssemblyItems(job);
const textUsable = (job:QuickElementJob,item:QuickElementItem) => (!job.assembly?.warnings?.[item.id]||!!partTextState(item)?.rendered?.length) && partTextActive(item);
export const partTextLayerId=(itemId:string,textId:string)=>itemId+'::text::'+textId;
/** 面板、画布与各格式共用文字缓存；单行可降级位图，字体环境失效才退回整件。 */
export const partsAssemblyTexts=(job:QuickElementJob,item:QuickElementItem)=>textUsable(job,item)?partTextState(item)?.rendered??[]:[];
const textVisible=(job:QuickElementJob,itemId:string,textId:string)=>!job.assembly?.hidden?.includes(partTextLayerId(itemId,textId));
const bitmapFor = (job:QuickElementJob,item:QuickElementItem) => job.assembly?.warnings?.[item.id]&&!partTextState(item)?.rendered?.length ? item.result!.src : partBitmapSrc(item);
// 整件文字准备失败时保留含原字位图，不能以去字矢量覆盖兜底图。
const readAssemblyVector=(job:QuickElementJob,id:string)=>job.assembly?.warnings?.[id]&&!partTextState(job.items.find(i=>i.id===id)!)?.rendered?.length?undefined:readPartVector(partMember(job,id,true));
const partLayerSrc=(job:QuickElementJob,item:QuickElementItem)=>{
  const vector=readAssemblyVector(job,item.id);if(!vector)return bitmapFor(job,item);
  const bytes=new TextEncoder().encode(vector.svg);let binary='';
  for(let n=0;n<bytes.length;n+=32768)binary+=String.fromCharCode(...bytes.subarray(n,n+32768));
  return 'data:image/svg+xml;base64,'+btoa(binary);
};
/** 总稿文字已把字形缩放写入字号；结果图文字则仍以完整变换矩阵定位。 */
function scaleAssemblyText(text:PosterText,sx:number,sy:number,source:'sheet'|'result'|undefined):PosterText {
  if(source!=='sheet')return {...text,transform:text.transform.map((v,n)=>v*(n%2===0?sx:sy)) as import('./types').PosterMatrix};
  const scale=text.orientation==='vertical'||Math.abs(text.rotationDeg)===90?sx:sy;
  const [a,b,c,d,x,y]=text.transform;
  return {...text,fontSizePx:text.fontSizePx*scale,lineHeightPx:text.lineHeightPx*scale,
    letterSpacingPx:text.letterSpacingPx*scale,baselinePx:text.baselinePx*scale,transform:[a,b,c,d,x*sx,y*sy]};
}
type Bounds = {width:number;height:number;alpha:PixelBounds|null};
type CachedText = {key:string;rendered:NonNullable<QuickElementItem['textConversion']>['rendered'];warning?:string};
type AssemblyCache = {
  source:string; keys?:Set<string>; prepared?:QuickElementJob; preview?:{key:string;src:string};foreground?:{key:string;src:string};reference?:{width:number;height:number;src:string};
  output?:{key:string;composite:string;width:number;height:number}; color?:string;
  bounds:Map<string,Bounds>; refs:Map<string,{key:string;value:PixelBounds}>; texts:Map<string,CachedText>;
  placements:Map<string,{key:string;value:NonNullable<QuickElementItem['placement']>}>;
  pending?:{key:string;promise:Promise<QuickElementJob>};
};
// 只保留最近四个作业；不保留解码像素或任意历史版本。
const assemblyCache = new Map<string,AssemblyCache>();
function cacheFor(job:QuickElementJob, create = true) {
  const source = JSON.stringify([imageFingerprint(job.sourceSrc),job.sourceSize,job.boardId,job.sourceNodeId]);
  let entry = assemblyCache.get(job.id);
  if (entry?.source !== source) {assemblyCache.delete(job.id); entry = undefined;}
  if (!entry && create) entry = {source,bounds:new Map(),refs:new Map(),texts:new Map(),placements:new Map()};
  if (entry) {assemblyCache.delete(job.id); assemblyCache.set(job.id,entry);}
  while (assemblyCache.size > 4) assemblyCache.delete(assemblyCache.keys().next().value!);
  return entry;
}
// 候选选择与 SVG 内容改变立即刷新合成，不影响重绘或画布组装指纹。
const assemblyCacheKey = (job:QuickElementJob) => JSON.stringify([job.id,partsAssemblyFingerprint(job),partsAssemblyItems(job,true).map(i=>[i.id,i.box,i.fgBox,imageFingerprint(readAssemblyVector(job,i.id)?.svg)])]);
const itemPreparationKey=(item:QuickElementItem)=>{
  const text=partTextState(item);
  return JSON.stringify(keyedForFingerprint([item.box,item.fgBox,item.result?.src,item.result?.rawSrc,item.result?.mask?.mode,item.placement?.fit ?? 'contain',item.placement?.manual?item.placement.box:undefined,item.textMode,text?{...text,rendered:undefined}:undefined]));
};
/** 缓存只合入派生的 placement / rendered，当前名称、勾选及 revision 始终来自调用草稿。 */
function mergePrepared(job:QuickElementJob, prepared:QuickElementJob):QuickElementJob {
  const cached = new Map(prepared.items.map(i=>[i.id,i]));
  return {...job,items:job.items.map(item=>{
    const ready = cached.get(item.id); if (!ready?.placement || !quickElementReady(job,item)) return item;
    return {...item,placement:ready.placement,...(item.textConversion ? {textConversion:{...item.textConversion,rendered:ready.textConversion?.rendered}} : {})};
  }),assembly:{...configFor(job),backgroundColor:job.assembly?.backgroundColor ?? prepared.assembly?.backgroundColor,warnings:prepared.assembly?.warnings}};
}
export function cachedPartsAssembly(job:QuickElementJob):QuickElementJob|undefined {
  const entry = cacheFor(job,false);
  return entry?.prepared && entry.keys?.has(assemblyCacheKey(job)) ? mergePrepared(job,entry.prepared) : undefined;
}
export function cachedPartsPreview(job:QuickElementJob):string|undefined {
  const entry = cacheFor(job,false);
  return entry?.preview && entry.prepared && entry.preview.key===assemblyCacheKey(entry.prepared) && entry.keys?.has(assemblyCacheKey(job)) ? entry.preview.src : undefined;
}
function guard(job: QuickElementJob) {
  const s = useBoard.getState(), node = s.nodes.find(n => n.id === job.sourceNodeId);
  const latest = (node?.data as ImageData | undefined)?.quickElementJob;
  if (s.activeId !== job.boardId) throw Error('请回到总稿所在画布再组装或导出，不能跨画布操作');
  if (!node || nodeMainImage(node) !== job.sourceSrc || latest?.id !== job.id || latest.revision !== job.revision)
    throw Error('总稿或草稿已变化，请使用当前草稿重试');
  if (quickElementsBusy(job.id)) throw Error('请等待当前拆件任务结束');
}
const configFor = (job: QuickElementJob, opts: AssemblyOptions = {}) => {
  const config = {outputScale: 2 as 1 | 2 | 4, background: 'sampled' as 'sampled' | 'transparent', fingerprint: '', ...job.assembly, ...opts};
  if (![1, 2, 4].includes(config.outputScale)) throw Error('输出倍率只支持1、2或4倍');
  if (!['sampled', 'transparent'].includes(config.background)) throw Error('组装背景无效');
  return config;
};
/** 指纹含顺序、源结果、位置和输出设置；不含组ID或人工名称。 */
export function partsAssemblyFingerprint(job: QuickElementJob) {
  const c = configFor(job);
  const items=partsAssemblyItems(job,true);
  return JSON.stringify(keyedForFingerprint([job.sourceSrc, job.sourceSize, items.map(i => {
    const placement=i.placement?Object.fromEntries(Object.entries(i.placement).filter(([key])=>key!=='alpha')):undefined;
    const vector=readAssemblyVector(job,i.id);
    const base=[i.id,i.box,i.fgBox,i.result?.src,i.result?.mask?.mode,i.result?.mask?.mode==='none'?i.result.rawSrc:undefined,placement,i.textMode,...(vector?[imageFingerprint(vector.svg)]:[])],t=partTextState(i);
    return t?[...base,{baseSrc:t.baseSrc,source:t.source,mode:t.mode,texts:t.texts,candidate:t.candidate}]:base;
  }),c.outputScale,c.background,c.backgroundColor,items.flatMap(i=>[i.id,...(partTextState(i)?.texts??[]).map(t=>partTextLayerId(i.id,t.id))]).filter(id=>c.hidden?.includes(id))]));
}
const memberKeys=new WeakMap<object,{id:string;boardId:string;key:unknown}>();
/** 组装订阅不含画布 position；仍感知顺序、内容、文字、矢量有效性及组设置。 */
export function partsAssemblyKey(job:QuickElementJob|undefined) {
  if(!job?.assembly?.groupId)return '';
  const s=useBoard.getState(),id=job.assembly.groupId,group=s.nodes.find(n=>n.id===id),d=group?.data as GroupData|undefined;
  const members=s.nodes.filter(n=>n.parentId===id).map(n=>{
    const hit=memberKeys.get(n.data);if(hit?.id===n.id&&hit.boardId===s.activeId)return hit.key;
    const data=n.data as ImageData,vector=readPartVector(n);
    const key=keyedForFingerprint([n.id,data.partsSource?.sourceNodeId,data.partsSource?.itemId,data.elemMeta?.box,data.posterText,imageFingerprint(data.src),imageFingerprint(vector?.draft.source.src)]);
    memberKeys.set(n.data,{id:n.id,boardId:s.activeId,key});return key;
  });
  return JSON.stringify([s.activeId,group?.type,d?.layerGroup,d?.layerOutputScale,d?.layerCanvasSize,members]);
}
/** 旧稿没有 order/hidden 时按原指纹只读核验，仍需下方逐成员校验，免强制迁移旧镜像。 */
function legacyAssemblyFingerprintMatches(job:QuickElementJob) {
  const c=configFor(job),items=job.items.filter(i=>i.selected&&quickElementReady(job,i));
  if(items.some(i=>[i.id,...(partTextState(i)?.texts??[]).map(t=>partTextLayerId(i.id,t.id))].some(id=>c.hidden?.includes(id)))||partsAssemblyItems(job,true).some((item,n)=>item.id!==items[n]?.id))return false;
  const fingerprint=JSON.stringify(keyedForFingerprint([job.sourceSrc,job.sourceSize,items.map(i=>{
    const placement=i.placement?Object.fromEntries(Object.entries(i.placement).filter(([key])=>key!=='alpha')):undefined;
    const base=[i.id,i.result?.src,placement],text=partTextState(i);
    return text?[...base,{baseSrc:text.baseSrc,mode:text.mode,texts:text.texts,candidate:text.candidate}]:base;
  }),c.outputScale,c.background,c.backgroundColor]));
  return c.fingerprint===fingerprint;
}
export function partsAssemblyCurrent(job: QuickElementJob) {
  const s = useBoard.getState(), c = job.assembly, items = chosen(job);
  if (s.activeId !== job.boardId || !c?.groupId || !partsAssemblyItems(job,true).length || (c.fingerprint !== partsAssemblyFingerprint(job)&&!legacyAssemblyFingerprintMatches(job))) return false;
  const group = s.nodes.find(n => n.id === c.groupId && n.type === 'group'), data = group?.data as GroupData | undefined;
  if (!data?.layerGroup || data.layerOutputScale !== c.outputScale || data.layerCanvasSize?.width !== job.sourceSize.width || data.layerCanvasSize.height !== job.sourceSize.height) return false;
  const members = s.nodes.filter(n => n.parentId === c.groupId);
  const expected = [...(c.background === 'sampled' ? [{id:'__background__',src:undefined,box:undefined,text:undefined}] : []),
    ...items.flatMap(item => [{id:item.id,src:partLayerSrc(job,item),box:item.placement?.box,text:undefined as import('./types').PosterText|undefined},
      ...partsAssemblyTexts(job,item).filter(r=>textVisible(job,item.id,r.text.id)).map(r=>({id:partTextLayerId(item.id,r.text.id),src:r.src,box:r.box,text:r.bitmapFallback?undefined:r.text}))])];
  return members.length === expected.length && members.every((n, index) => {
    const d = n.data as ImageData, e = expected[index];
    const vector = d.src!==e.src && e.id!=='__background__' && !e.text ? readPartVector(n) : undefined;
    return d.partsSource?.sourceNodeId === job.sourceNodeId && d.partsSource.itemId === e.id &&
      (e.id === '__background__' || ((d.src === e.src || vector?.draft.source.src===e.src) && JSON.stringify(d.elemMeta?.box) === JSON.stringify(e.box) && JSON.stringify(d.posterText)===JSON.stringify(e.text)));
  });
}
/** 画布镜像的初始布局；组装与导出一致性检查共用。 */
function assemblyMemberPosition(size:QuickElementJob['sourceSize'],id:string,box:QuickElementItem['box']) {
  const width=720,height=Math.round(width*size.height/size.width),ratio=box[2]*size.width/(box[3]*size.height);
  const memberHeight=Math.max(48,Math.min(420,Math.round(240/ratio)));
  return id==='__background__'?{x:20,y:56}:{x:Math.round(20+(box[0]+box[2]/2)*width-120),y:Math.round(56+(box[1]+box[3]/2)*height-memberHeight/2)};
}
/** 导出才要求画布位置和背景仍与拆件镜像一致，不改变面板的已组装判定。 */
export function partsAssemblyExportable(job:QuickElementJob) {
  if(!partsAssemblyCurrent(job))return false;
  const layers=partsPreviewLayers(job),members=useBoard.getState().nodes.filter(n=>n.parentId===job.assembly!.groupId);
  return members.every((node,index)=>{
    const data=node.data as ImageData,layer=layers[index],id=data.partsSource!.itemId;
    if(!layer?.box)return false;
    const position=assemblyMemberPosition(job.sourceSize,id,layer.box);
    return node.position.x===position.x&&node.position.y===position.y&&(id!=='__background__'||
      data.src===layer.src&&JSON.stringify(data.elemMeta?.box)===JSON.stringify(layer.box)&&data.posterText===undefined);
  });
}
function solid(color: string) {
  const c = document.createElement('canvas'); c.width = c.height = 1;
  const ctx = c.getContext('2d')!; ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1); return c.toDataURL('image/png');
}
/** 只准备变化的构件；底色、倍率、隐藏和排序变更不重新扫描像素。 */
export async function preparePartsAssembly(input: QuickElementJob, opts: AssemblyOptions = {}):Promise<QuickElementJob> {
  guard(input);
  const job:QuickElementJob={...input,assembly:configFor(input,opts)};
  const hit=cachedPartsAssembly(job);if(hit)return hit;
  const entry=cacheFor(job)!,key=assemblyCacheKey(job);
  // 已持久化并校验一致的准备结果在重启或 LRU 驱逐后仍直接可用。
  const targets=partsAssemblyItems(job,true);
  if(job.assembly?.fingerprint===partsAssemblyFingerprint(job)&&targets.length&&targets.every(item=>item.placement)){
    const warnings={...job.assembly.warnings};
    for(const item of targets)if(partTextActive(item)&&!partTextState(item)?.rendered?.length)warnings[item.id]='文字缓存不可用，已保留原位图';
    const prepared={...job,assembly:{...job.assembly,warnings}};
    entry.prepared=prepared;entry.keys=new Set([key]);entry.color=job.assembly.backgroundColor;
    return prepared;
  }
  if(entry.pending?.key===key)return mergePrepared(job,await entry.pending.promise);
  const work=async():Promise<QuickElementJob>=>{
    const targets=partsAssemblyItems(job,true);
    if(!targets.length)throw Error('没有可组装的部件，请先勾选并重绘至少一件');
    const releasePixels=retainPartsPixelSheet(job.sourceSrc),controller=new AbortController(),unsubscribe=useBoard.subscribe(()=>{try{guard(input);}catch{controller.abort();}}),signal=controller.signal;
    try {
      const limits={sizeError:'图片超过8192边或2400万像素的组装范围',contextError:'无法读取组装像素'};
      const refKey=(item:QuickElementItem)=>JSON.stringify([item.box,item.fgBox]);
      const previous=entry.prepared,previousItems=new Map(previous?.items.map(i=>[i.id,i]));
      const reusable=new Set(targets.filter(item=>{
        const old=previousItems.get(item.id);return old?.placement&&itemPreparationKey(old)===itemPreparationKey(item);
      }).map(item=>item.id));
      const changed=targets.filter(i=>!reusable.has(i.id)&&entry.refs.get(i.id)?.key!==refKey(i));
      if(changed.length || !entry.color) {
        const {detection,refs}=await runPartsPixelTask({type:'references',sheet:{src:job.sourceSrc,...limits},items:changed.map(i=>({box:i.box,fgBox:i.fgBox}))},{signal});
        entry.color=Array.isArray(detection.background)?`#${detection.background.map(v=>v.toString(16).padStart(2,'0')).join('')}`:'#ffffff';
        changed.forEach((item,n)=>entry.refs.set(item.id,{key:refKey(item),value:refs[n]}));
      }
      const assembly=configFor(job);assembly.backgroundColor=assembly.backgroundColor ?? entry.color;
      if(!/^#[0-9a-f]{6}$/i.test(assembly.backgroundColor!))throw Error('底色必须是有效的六位颜色');
      const targetIds=new Set(targets.map(i=>i.id)),boundsKeys=new Set<string>(),warnings:Record<string,string>={};
      const items:QuickElementItem[]=[];
      // 文字在最高安全输出空间渲染一次；低档只下采样，倍率变化不重渲染。
      const canonical=layerOutputSize(job.sourceSize.width,job.sourceSize.height,4),output=layerOutputSize(job.sourceSize.width,job.sourceSize.height,assembly.outputScale);
      let fonts:PosterFont[]|undefined,fontError:string|undefined;
      for(const original of job.items) {
        if(!targetIds.has(original.id)){items.push(original);continue;}
        const boundsKey=JSON.stringify([imageFingerprint(original.result!.src),original.result!.mask?.mode,original.result!.mask?.mode==='none'?imageFingerprint(original.result!.rawSrc):undefined]);
        boundsKeys.add(boundsKey);
        if(reusable.has(original.id)){
          const old=previousItems.get(original.id)!,oldOutput=layerOutputSize(job.sourceSize.width,job.sourceSize.height,previous?.assembly?.outputScale);
          const sx=output.width/oldOutput.width,sy=output.height/oldOutput.height;
          const rendered=old.textConversion?.rendered?.map(layer=>({...layer,text:scaleAssemblyText(layer.text,sx,sy,old.textConversion?.source)}));
          if(previous?.assembly?.warnings?.[original.id])warnings[original.id]=previous.assembly.warnings[original.id];
          items.push({...original,placement:old.placement,...(original.textConversion?{textConversion:{...original.textConversion,rendered}}:{})});continue;
        }
        let hd=entry.bounds.get(boundsKey);
        if(!hd) {
          const src=original.result!.mask?.mode==='none'?(original.result!.rawSrc ?? original.result!.src):original.result!.src;
          hd=await runPartsPixelTask({type:'bounds',image:{src,...limits}},{signal});
          entry.bounds.set(boundsKey,hd);
        }
        const ref=entry.refs.get(original.id)!.value,alpha=hd.alpha;
        const placementKey=JSON.stringify([boundsKey,ref,original.placement?.fit ?? 'contain',original.placement?.manual?original.placement.box:undefined]);
        let placement=entry.placements.get(original.id);
        if(placement?.key!==placementKey){
          const value={...placementFor({hdSize:hd,hdAlpha:alpha,ref,sheetSize:job.sourceSize,fit:original.placement?.fit ?? 'contain'}),alpha:[alpha!.x/hd.width,alpha!.y/hd.height,alpha!.w/hd.width,alpha!.h/hd.height] as [number,number,number,number]};
          placement={key:placementKey,value:original.placement?.manual?{...value,box:original.placement.box,manual:true}:value};entry.placements.set(original.id,placement);
        }
        let item:QuickElementItem={...original,placement:placement.value};
        const c=partTextState(item),textKey=JSON.stringify(keyedForFingerprint([imageFingerprint(item.result!.src),item.placement,c?{...c,rendered:undefined}:undefined,item.textMode,ref]));
        let text=entry.texts.get(item.id);
        if(text?.key!==textKey) {
          try {
            if(partTextActive(item)&&!fonts&&!fontError){try{fonts=await posterFonts(true);}catch(e){fontError=e instanceof Error?e.message:String(e);}}
            if(partTextActive(item)&&fontError)throw Error(fontError);
            const prepared=await preparePartText(item,canonical,fonts ?? [],ref,job);
            const rendered=prepared.textConversion?.rendered;
            text={key:textKey,rendered,warning:rendered?.filter(r=>r.bitmapFallback).map(r=>'文字「'+r.text.confirmedText+'」渲染失败，已从原稿裁片保留位图').join('；')||undefined};
          }catch(e){signal.throwIfAborted();text={key:textKey,rendered:undefined,warning:'文字未组装，已保留原位图：'+(e instanceof Error?e.message:String(e))};}
          entry.texts.set(item.id,text);
        }
        if(text.warning)warnings[item.id]=text.warning;
        if(item.textConversion) {
          const sx=output.width/canonical.width,sy=output.height/canonical.height;
          const rendered=text.rendered?.map(layer=>({...layer,text:scaleAssemblyText(layer.text,sx,sy,item.textConversion?.source)}));
          item={...item,textConversion:{...item.textConversion,rendered}};
        }
        items.push(item);
      }
      for(const id of entry.refs.keys())if(!targetIds.has(id))entry.refs.delete(id);
      for(const id of entry.texts.keys())if(!targetIds.has(id))entry.texts.delete(id);
      for(const id of entry.placements.keys())if(!targetIds.has(id))entry.placements.delete(id);
      for(const value of entry.bounds.keys())if(!boundsKeys.has(value))entry.bounds.delete(value);
      guard(input);
      const prepared:QuickElementJob={...job,items,assembly:{...assembly,warnings}};
      entry.prepared=prepared;entry.keys=new Set([key,assemblyCacheKey(prepared)]);
      if(entry.preview?.key!==assemblyCacheKey(prepared))entry.preview=undefined;
      if(entry.output?.key!==assemblyCacheKey(prepared))entry.output=undefined;
      return prepared;
    }finally{unsubscribe();releasePixels();}
  };
  const promise=work();entry.pending={key,promise};
  try{return await promise;}finally{if(entry.pending?.promise===promise)entry.pending=undefined;}
}
/** 小预览避免拖框时编码整张 4K；导出仍使用完整输出尺寸。 */
export async function partsAssemblyPreview(job:QuickElementJob):Promise<{job:QuickElementJob;preview:string;reference:string}> {
  const prepared=await preparePartsAssembly(job),entry=cacheFor(job)!,key=assemblyCacheKey(prepared);
  if(entry.preview?.key===key&&entry.reference)return {job:prepared,preview:entry.preview.src,reference:entry.reference.src};
  const output=layerOutputSize(prepared.sourceSize.width,prepared.sourceSize.height,prepared.assembly?.outputScale),factor=Math.min(1,1280/Math.max(output.width,output.height));
  const width=Math.max(1,Math.round(output.width*factor)),height=Math.max(1,Math.round(output.height*factor));
  // 叠加开关只挂载预览尺寸的原稿，避免每次解码/绘制整张 4K；导出仍保留源图。
  if(entry.reference?.width!==width||entry.reference.height!==height){
    const src=await composePositionedLayers([{name:'原总稿预览',src:job.sourceSrc,box:[0,0,1,1]}],width,height);guard(job);
    entry.reference={width,height,src};
  }
  const foregroundJob:QuickElementJob={...prepared,assembly:{...prepared.assembly!,background:'transparent',backgroundColor:undefined}};
  const foregroundKey=JSON.stringify([assemblyCacheKey(foregroundJob),prepared.assembly?.warnings]);
  let foreground=entry.foreground;
  if(foreground?.key!==foregroundKey){
    const src=await composePositionedLayers(partsPreviewLayers(foregroundJob),width,height);guard(job);
    foreground={key:foregroundKey,src};if(entry.keys?.has(key))entry.foreground=foreground;
  }
  const preview=prepared.assembly?.background==='sampled'?await composePositionedLayers([
    {name:'底色',src:solid(prepared.assembly.backgroundColor ?? '#ffffff'),box:[0,0,1,1]},
    {name:'构件前景',src:foreground.src,box:[0,0,1,1]},
  ],width,height):foreground.src;
  guard(job);if(entry.keys?.has(key))entry.preview={key,src:preview};
  return {job:prepared,preview,reference:entry.reference.src};
}
export function partsPreviewLayers(job: QuickElementJob, includeHidden = false): ExportLayer[] {
  const c = configFor(job);
  return [...(c.background === 'sampled' ? [{name: '底色', src: solid(c.backgroundColor ?? '#ffffff'), box: [0, 0, 1, 1] as [number, number, number, number]}] : []),
    ...partsAssemblyItems(job,includeHidden).filter(i=>i.placement).flatMap<ExportLayer>(i=>{
      const hidden=job.assembly?.hidden?.includes(i.id)||undefined,texts=partsAssemblyTexts(job,i);
      if(!texts.length)return [{name:i.name,src:partLayerSrc(job,i),box:i.placement!.box,hidden}];
      const group={id:i.id,name:i.name,hidden};
      return [{name:i.name,src:partLayerSrc(job,i),box:i.placement!.box,group},
        ...texts.filter(r=>includeHidden||textVisible(job,i.id,r.text.id)).map(r=>({name:'文字 · '+r.text.confirmedText,src:r.src,box:r.box,posterText:r.bitmapFallback?undefined:r.text,group,hidden:!textVisible(job,i.id,r.text.id)||undefined}))];
    })];
}
/** 完整结果先在内存准备，再一次快照、同步提交；单件透明组同样支持。 */
export async function assembleParts(input: QuickElementJob, opts: AssemblyOptions = {}, prepared?:QuickElementJob): Promise<QuickElementJob> {
  const configured:QuickElementJob={...input,assembly:configFor(input,opts)},cached=cachedPartsAssembly(configured);
  // 调用者持有的已准备结果不依赖 LRU 生存期；先核构件输入，再合入当前 revision。
  const targetsForInput=partsAssemblyItems(configured,true),targetsForPrepared=prepared?partsAssemblyItems(prepared,true):[];
  const supplied=prepared&&prepared.boardId===input.boardId&&prepared.sourceNodeId===input.sourceNodeId&&targetsForInput.length===targetsForPrepared.length&&targetsForInput.every((item,n)=>item.id===targetsForPrepared[n].id&&itemPreparationKey(item)===itemPreparationKey(targetsForPrepared[n]))?mergePrepared(configured,prepared):undefined;
  const ready=supplied&&assemblyCacheKey(supplied)===assemblyCacheKey(prepared!)?supplied:cached ?? await preparePartsAssembly(input,opts);guard(input);
  const state = useBoard.getState(), source = state.nodes.find(n => n.id === input.sourceNodeId)!;
  const old = state.nodes.find(n => n.id === input.assembly?.groupId && n.type === 'group');
  if ((old?.data as GroupData | undefined)?.posterJob) throw Error('此组属于海报精修，请重新建立拆件图层组');
  if (old && state.nodes.some(n => n.parentId === old.id && (n.data as ImageData).partsSource?.sourceNodeId !== input.sourceNodeId))
    throw Error('图层组含有手动加入的其他成员，请先移出这些成员再更新，避免覆盖人工内容');
  const groupId = old?.id ?? `n_${uid(8)}`, targets = chosen(ready).filter(i => quickElementReady(ready, i));
  const layers = partsPreviewLayers(ready), ids = [...(ready.assembly!.background === 'sampled' ? ['__background__'] : []), ...targets.flatMap(i => [i.id,...partsAssemblyTexts(ready,i).filter(r=>textVisible(ready,i.id,r.text.id)).map(r=>partTextLayerId(i.id,r.text.id))])];
  const CW = 720, CH = Math.round(CW * input.sourceSize.height / input.sourceSize.width);
  const members: AppNode[] = layers.map((l, index) => {
    const itemId = ids[index], existing = state.nodes.find(n => n.parentId === groupId && (n.data as ImageData).partsSource?.sourceNodeId === input.sourceNodeId && (n.data as ImageData).partsSource?.itemId === itemId);
    const b = l.box!;
    const item = targets.find(i => i.id === itemId);
    return {...existing, id: existing?.id ?? `n_${uid(8)}`, type: 'image', parentId: groupId, selected: false,
      position: assemblyMemberPosition(input.sourceSize,itemId,b),
      data: {...existing?.data, src: l.src, status: 'done', name: (existing?.data as ImageData | undefined)?.name ?? l.name,
        ...(item?.vectorRebuild?{vectorRebuild:item.vectorRebuild}:{}),
        posterText: l.posterText, elemMeta: {role: l.posterText ? 'text' : item?.role ?? 'decoration', text: item?.text, box: b}, partsSource: {sourceNodeId: input.sourceNodeId, itemId}}};
  });
  const parent = state.nodes.find(n => n.id === source.parentId);
  const group: AppNode = {...old, id: groupId, type: 'group', selected: true,
    position: old?.position ?? {x: source.position.x + (parent?.position.x ?? 0) + 420, y: source.position.y + (parent?.position.y ?? 0)},
    style: {...old?.style, width: CW + 40, height: CH + 110},
    data: {...old?.data, status: 'idle', layoutMode: 'auto', layerGroup: true, layerOutputScale: ready.assembly!.outputScale,
      layerCanvasSize: input.sourceSize, title: (old?.data as GroupData | undefined)?.title ?? `图层组 · ${(source.data as ImageData).name || '拆件总稿'}`}};
  const job: QuickElementJob = {...ready, revision: input.revision + 1, assembly: {...ready.assembly!, groupId, fingerprint: partsAssemblyFingerprint(ready)}};
  const removed = new Set(state.nodes.filter(n => n.parentId === groupId && !members.some(m => m.id === n.id)).map(n => n.id));
  const remaining = state.nodes.filter(n => n.id !== groupId && n.parentId !== groupId).map(n => n.id === input.sourceNodeId ? {...n, selected: false, data: {...n.data, quickElementJob: job}} : {...n, selected: false});
  // 新组与更新组都只产生这一个强制快照；不调用逐节点历史接口。
  state.snapshot(true);
  useBoard.setState({nodes: [...remaining, group, ...members], edges: state.edges.filter(e => !removed.has(e.source) && !removed.has(e.target))});
  useBoard.getState().updateData(input.sourceNodeId, {}, {result: true});
  return job;
}
export function focusPartsAssembly(job: QuickElementJob) {
  guard(job); const s = useBoard.getState(), g = s.nodes.find(n => n.id === job.assembly?.groupId);
  if (!g) throw Error('图层组已删除，请重新组装');
  s.onNodesChange(s.nodes.map(n => ({id: n.id, type: 'select' as const, selected: n.id === g.id})));
  const width = Number(g.style?.width ?? 760), height = Number(g.style?.height ?? 600), zoom = Math.min(1, 640 / Math.max(width, height));
  s.setViewport({x: 480 - (g.position.x + width / 2) * zoom, y: 360 - (g.position.y + height / 2) * zoom, zoom});
}
export async function partsExportData(job: QuickElementJob) {
  guard(job);const input=job;job=await preparePartsAssembly(input);
  const entry=cacheFor(job)!,key=assemblyCacheKey(job),size=layerOutputSize(job.sourceSize.width,job.sourceSize.height,job.assembly!.outputScale);
  let output=entry.output;
  if(output?.key!==key){
    const composite=await composePositionedLayers(partsPreviewLayers(job),size.width,size.height);guard(input);
    output={key,composite,...size};if(entry.keys?.has(key))entry.output=output;
  }
  // 一致的画布镜像保留人工改名；几何、顺序及显隐始终来自 job。
  const layers=partsPreviewLayers(job,true);
  if(partsAssemblyCurrent(job)){
    const members=useBoard.getState().nodes.filter(n=>n.parentId===job.assembly?.groupId);
    const names=new Map(members.map(n=>[(n.data as ImageData).partsSource?.itemId,(n.data as ImageData).name]));
    let index=0;
    if(job.assembly?.background==='sampled'){layers[0]={...layers[0],name:names.get('__background__') ?? layers[0].name};index++;}
    for(const item of partsAssemblyItems(job,true)){
      layers[index]={...layers[index],name:names.get(item.id) ?? layers[index].name};index++;
      if(textUsable(job,item))for(const layer of partTextState(item)?.rendered??[]){
        layers[index]={...layers[index],name:names.get(item.id+'::text::'+layer.text.id) ?? layers[index].name};index++;
      }
    }
  }
  const factor=Math.min(output.width/job.sourceSize.width,output.height/job.sourceSize.height);
  const w=job.sourceSize.width*factor/output.width,h=job.sourceSize.height*factor/output.height;
  const reference:ExportLayer={name:'原总稿（参考）',src:job.sourceSrc,hidden:true,box:[(1-w)/2,(1-h)/2,w,h]};
  return {job,width:output.width,height:output.height,composite:output.composite,layers:[reference,...layers]};
}
function sourceName(job: QuickElementJob) {
  return sanitizeFilename((useBoard.getState().nodes.find(n => n.id === job.sourceNodeId)?.data as ImageData | undefined)?.name || '拆件总稿');
}
export function partsFilename(job: QuickElementJob) {
  const size = layerOutputSize(job.sourceSize.width, job.sourceSize.height, job.assembly?.outputScale ?? 2);
  return `${sourceName(job)}_${size.width}×${size.height}`;
}
async function saveBytes(bytes: Uint8Array, filename: string, extension: string, mime: string) {
  if (isTauri) {
    const {save} = await import('@tauri-apps/plugin-dialog'), {writeFile} = await import('@tauri-apps/plugin-fs');
    const path = await save({defaultPath: filename, filters: [{name: extension.toUpperCase(), extensions: [extension]}]});
    if (!path) throw Error('已取消导出'); await writeFile(path, bytes); return path;
  }
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], {type: mime})), a = document.createElement('a');
  a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); return filename;
}
/** SVG 与 PDF 共用部件、原生文字、底色及放置坐标。 */
async function partsVectorSvg(job: QuickElementJob, data: {width:number;height:number}, vectors: Map<string, ReturnType<typeof readPartVector>>, options: {includeBitmaps?:boolean;includeBackground?:boolean}) {
  const rows: PartVectorRow[]=[];
  for(const item of chosen(job)) {
    const vector=vectors.get(item.id);
    const texts=partsAssemblyTexts(job,item),group=texts.length?{id:item.id,name:item.name}:undefined;
    rows.push({id:item.id,name:item.name,box:item.placement!.box,svg:vector?.svg,bitmap:await imagePng(bitmapFor(job,item)),group});
    for(const layer of texts.filter(r=>textVisible(job,item.id,r.text.id)))
      rows.push({id:partTextLayerId(item.id,layer.text.id),name:layer.text.confirmedText,box:layer.box,...(layer.bitmapFallback?{bitmap:await imagePng(layer.src)}:{text:layer.text}),group});
  }
  const texts=rows.flatMap(row=>row.text?[row.text]:[]);
  if (!options.includeBitmaps && !texts.length && ![...vectors.values()].some(Boolean)) throw Error('请先矢量化至少一件，或勾选“包含未矢量化部件”');
  return {svg:buildPartsSvg(rows,data,{includeBitmaps:options.includeBitmaps,backgroundColor:options.includeBackground&&job.assembly?.background==='sampled'?job.assembly.backgroundColor:undefined}),texts};
}
export const PART_PDF_FONT_MAX_RETRIES=3;
/** 严格匹配 Rust 缺字错误；文案变化或其他错误原样抛出，避免误判重试。 */
export function parsePartsPdfMissingGlyph(error:unknown):{font:string;glyph:string}|null {
  const message=error instanceof Error?error.message:typeof error==='string'?error:'';
  const match=/^字体 (.+) 缺少字形「([^」]+)」，不允许替换字体$/.exec(message);
  return match?{font:match[1],glyph:match[2]}:null;
}
export async function exportParts(job: QuickElementJob, format: 'psd' | 'tiff' | 'rgb' | 'cmyk' | 'zip' | 'svg' | 'pdf', dpi = 300, vectorOptions: {includeBitmaps?:boolean;includeBackground?:boolean} = {}) {
  if (format === 'pdf' && !isTauri) throw Error('原位矢量总稿 PDF 仅桌面版支持');
  const data = await partsExportData(job);job=data.job;const filename = partsFilename(job);
  const vectors = new Map(chosen(job).map(item=>[item.id,readAssemblyVector(job,item.id)]));
  const guardVectors=()=>{guard(job);for(const item of chosen(job))if(readAssemblyVector(job,item.id)?.svg!==vectors.get(item.id)?.svg)throw Error('矢量选择已变化，请重新导出');};
  if (format === 'svg' || format === 'pdf') {
    if (format === 'svg') {
      const {svg}=await partsVectorSvg(job,data,vectors,vectorOptions);guardVectors();
      return saveBytes(new TextEncoder().encode(svg),`${filename}_原位矢量总稿.svg`,'svg','image/svg+xml');
    }
    const {save}=await import('@tauri-apps/plugin-dialog');
    const outPath=await save({defaultPath:`${filename}_原位矢量总稿.pdf`,filters:[{name:'PDF',extensions:['pdf']}]});
    if (!outPath) throw Error('已取消导出');guardVectors();
    let {svg,texts}=await partsVectorSvg(job,data,vectors,vectorOptions);guardVectors();
    const fonts=texts.length?await posterFonts(true):[];guardVectors();
    if(texts.length){
      for(const text of texts){const family=text.fontFamily?.trim()||text.fontPostScriptName;
        if(!fonts.some(f=>f.family.toLowerCase()===family.toLowerCase()&&f.postScriptName.toLowerCase()===text.fontPostScriptName.toLowerCase()))throw Error(`文字「${text.confirmedText}」缺少本机字体：${family}（${text.fontPostScriptName}）`);
      }
    }
    const {writeFile,remove}=await import('@tauri-apps/plugin-fs'),{join}=await import('@tauri-apps/api/path');
    const {assetsDir}=await import('./services/assetFiles'),{invoke}=await import('@tauri-apps/api/core');
    const svgPath=await join(await assetsDir(),`.momo_export_${uid()}_svg.bin`);
    try {
      const {partFontFallback,partFontBaseFamily}=await import('./partsFontMatch'),{toast}=await import('./stores/uiStore');
      const failed=new Set<string>(),replacements=new Map<PosterText,PosterText>(),notices=new Map<string,string>();
      // 只复制本次导出使用的文字；缓存、job、PSD、SVG 与面板字体均保留原样。
      const originalTexts=texts;
      for(let retry=0;;retry++){
        await writeFile(svgPath,new TextEncoder().encode(svg));guardVectors();
        try {
          await invoke('parts_vector_pdf',{svgPath,outPath,wMm:data.width/dpi*25.4,hMm:data.height/dpi*25.4,allowEmbeddedImages:!!vectorOptions.includeBitmaps,allowLiveText:texts.length>0});
        }catch(error){
          const missing=parsePartsPdfMissingGlyph(error);
          if(!missing||retry>=PART_PDF_FONT_MAX_RETRIES)throw error;
          const key=missing.font.toLowerCase(),bad=fonts.filter(f=>f.postScriptName.toLowerCase()===key||f.family.toLowerCase()===key);
          for(const font of bad)failed.add(partFontBaseFamily(font.family));
          const affected=originalTexts.filter(t=>{const current=replacements.get(t)??t;return current.fontPostScriptName.toLowerCase()===key||(current.fontFamily||'').toLowerCase()===key||bad.some(f=>partFontBaseFamily(f.family)===partFontBaseFamily(current.fontFamily||current.fontPostScriptName));});
          if(!affected.length||!bad.length)throw error;
          for(const text of affected){
            const fallback=partFontFallback(text.confirmedText,fonts.filter(f=>!failed.has(partFontBaseFamily(f.family))));
            if(!fallback)throw error;
            replacements.set(text,{...text,fontFamily:fallback.family,fontPostScriptName:fallback.postScriptName,fontWeight:fallback.weight??400,fontStyle:fallback.style??'normal'});
            notices.set(text.fontFamily||text.fontPostScriptName,fallback.family);
          }
          const copy:QuickElementJob={...job,items:job.items.map(item=>({...item,textConversion:item.textConversion?{...item.textConversion,rendered:item.textConversion.rendered?.map(layer=>({...layer,text:replacements.get(layer.text)??layer.text}))}:undefined}))};
          ({svg,texts}=await partsVectorSvg(copy,data,vectors,vectorOptions));guardVectors();continue;
        }
        guardVectors();
        for(const [from,to] of notices)toast(`字体 ${from} 无法嵌入 PDF，本次导出已换用 ${to}`);
        return outPath;
      }
    } finally { await remove(svgPath).catch(()=>{}); }
  }
  if (format === 'tiff') { guard(job); return exportPhotoshopTiff(data, dpi); }
  if (format === 'psd') {
    const bytes = await layeredPsdBytes(data, dpi); guard(job);
    return saveBytes(bytes, `${filename}.psd`, 'psd', 'image/vnd.adobe.photoshop');
  }
  if (format === 'zip') {
    const {default: JSZip} = await import('jszip'), zip = new JSZip(), manifest = [];
    for (const [index, item] of chosen(job).entries()) {
      const r = item.result!, name = `${String(index + 1).padStart(2, '0')}-${sanitizeFilename(item.name)}.png`;
      zip.file(name, dataUrlToBytes(await imagePng(bitmapFor(job,item))));
      const vector=vectors.get(item.id),svgName=vector?name.replace(/\.png$/i,'.svg'):undefined;
      if(vector&&svgName)zip.file(svgName,vector.svg);
      const conversion=partTextState(item),textLayers=[];
      let originalFilename: string|undefined;
      if(textUsable(job,item)){
        originalFilename=name.replace(/\.png$/i,'_原高清.png');
        zip.file(originalFilename,dataUrlToBytes(await imagePng(r.src)));
        for(const [textIndex,layer]of partsAssemblyTexts(job,item).filter(r=>textVisible(job,item.id,r.text.id)).entries()){
          const filename=name.replace(/\.png$/i,`_文字${textIndex+1}.png`);zip.file(filename,dataUrlToBytes(layer.src));textLayers.push({filename,box:layer.box,text:layer.text});
        }
      }
      manifest.push({vector:svgName?{filename:svgName,status:'已矢量化'}:{status:'未矢量化'},textConversion:conversion?{mode:conversion.mode,texts:conversion.texts,originalFilename,textLayers}:undefined,name: item.name, filename: name, width: r.width, height: r.height, alpha: r.alpha, mask:r.mask ?? {mode:'auto',inset:0,radius:12,feather:1}, method: r.method, model: r.model, requestedSize: r.requestedSize,
        meetsTarget: r.meetsTarget, acceptedLowerResolution: !!r.allowLowerResolution, placement: {...layerRect(item.placement!.box, data.width, data.height), fit: item.placement!.fit, deviation: item.placement!.deviation, manual: !!item.placement!.manual}});
    }
    zip.file('原总稿.png', dataUrlToBytes(await imagePng(job.sourceSrc))); zip.file('组装合成图.png', dataUrlToBytes(data.composite));
    zip.file('素材信息.json', JSON.stringify({sourceSize: job.sourceSize, outputSize: {width: data.width, height: data.height}, background: job.assembly!.background, backgroundColor: job.assembly!.backgroundColor, items: manifest}, null, 2));
    const bytes = await zip.generateAsync({type: 'uint8array'}); guardVectors();
    return saveBytes(bytes, `${filename}_素材包.zip`, 'zip', 'application/zip');
  }
  if (!isTauri) throw Error('印刷 TIF 仅桌面版可用');
  const {save} = await import('@tauri-apps/plugin-dialog');
  const output = await save({defaultPath: `${filename}_${format.toUpperCase()}.tif`, filters: [{name: '印刷 TIF', extensions: ['tif']}]});
  if (!output) throw Error('已取消导出'); guard(job);
  const image = await composePositionedLayers([{name: '白底', src: solid('#ffffff'), box: [0, 0, 1, 1]}, {name: '合成', src: data.composite, box: [0, 0, 1, 1]}], data.width, data.height);
  if (format === 'cmyk') {
    const prefs = await productionPrefs(); if (!prefs.pythonPath || !prefs.iccPath) throw Error('请先在 设计工具→生产 配置 Python 与 ICC');
    guard(job); await productionRun({op: 'cmyk', image, profile: prefs.iccPath, dpi, output}); return output;
  }
  const {invoke} = await import('@tauri-apps/api/core');
  const {writeFile, remove} = await import('@tauri-apps/plugin-fs');
  const {join} = await import('@tauri-apps/api/path');
  const {assetsDir} = await import('./services/assetFiles');
  const pngPath = await join(await assetsDir(), `.momo_export_${uid()}_png.bin`);
  try {
    await writeFile(pngPath, dataUrlToBytes(image));
    await invoke('layer_export_rgb_tiff', {pngPath, outPath: output, dpi}); return output;
  } finally {
    await remove(pngPath).catch(() => {});
  }
}
