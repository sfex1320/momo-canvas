import type {ModelCard, QuickElementConfig, QuickElementItem, QuickElementJob} from './types';
import type {ImageGenReq} from './services/imageGen';
import {resolveImageSize} from './imageAutoSize';
import {imageFamily,transparentBackgroundSupport} from './modelMeta';
import {composeItemPrompt,partPromptWithoutCopy,partRemoveCopyPrompt,partDescriptionStale} from './partsPrompt';
import {imageFingerprint,keyedForFingerprint} from './imageKey';
import {mergePartTextState} from './partsTextSheet';
export {composeItemPrompt} from './partsPrompt';

// 扫描与蒙版共用无 store 依赖入口，保留既有规则模块 API。
export {inspectElementPixels,FULL_BLEED_COLOR_DELTA,FULL_BLEED_EDGE_FRACTION} from './partsMask';

export function quickElementMeetsSize(actual: {w: number; h: number}, requestedSize: string | undefined,
  resolution: QuickElementConfig['resolution'], original: {w: number; h: number}) {
  const match = requestedSize?.match(/^(\d+)x(\d+)$/);
  if (match) return actual.w >= +match[1] * .98 && actual.h >= +match[2] * .98;
  if (resolution === 'original') return actual.w >= original.w * .98 && actual.h >= original.h * .98;
  return Math.max(actual.w, actual.h) >= (resolution === '4K' ? 4096 : 2048) * .98;
}

type PartMask = NonNullable<QuickElementItem['mask']>;
export type PartRedrawBackground = {background:'transparent'|'opaque';localMask:boolean;keyColor?:[number,number,number];prompt:string};
/** 透明能力与后处理仅在拆件链路决策，不放宽通用生图协议。 */
export function partRedrawBackground(card: Pick<ModelCard,'protocol'|'model'>, mask?: PartMask, colors: readonly (readonly number[])[] = []): PartRedrawBackground {
  if ((mask?.mode ?? 'auto') !== 'none' && transparentBackgroundSupport(card).supported)
    return {background:'transparent',localMask:false,prompt:'输出真正透明 PNG，背景 Alpha 为0。禁止把棋盘格、网格或白色背景画进图片。'};
  if (mask?.mode === 'none') return {background:'opaque',localMask:true,
    prompt:'保留图2中本件原有背景并铺满整张画布，输出完全不透明图片，不增加透明边或额外边距。'};
  const candidates:[number,number,number][]=[[255,255,255],[0,0,0],[0,255,0],[255,0,255],[0,0,255]];
  const valid=colors.filter(c=>c.length>=3&&c.slice(0,3).every(Number.isFinite));
  const score=(c:number[])=>valid.length?Math.min(...valid.map(v=>c.reduce((s,n,i)=>s+(n-v[i])**2,0))):0;
  const keyColor=candidates.reduce((best,c)=>score(c)>score(best)?c:best,candidates[0]);
  const hex='#'+keyColor.map(v=>v.toString(16).padStart(2,'0')).join('');
  return {background:'opaque',localMask:true,keyColor,
    prompt:`背景使用均匀纯键色 ${hex}（RGB ${keyColor.join(', ')}），本件之外全部铺此单一颜色。禁止阴影、光晕、描边、渐变、棋盘格和网格，不增加任何其他物件。输出完全不透明图片，便于本地应用蒙版。`};
}
export function quickElementRequest(card: ModelCard, config: QuickElementConfig, item: QuickElementItem,
  source: {width: number; height: number}, opts?: {withOrigin?: boolean; referenceBounds?: {w: number; h: number};background?:PartRedrawBackground;textPreprocessed?:boolean}): ImageGenReq {
  const crop = opts?.referenceBounds ?? quickElementPixelBox(item.fgBox ?? item.box, source);
  const resolution = config.resolution === 'original' ? undefined : config.resolution;
  // Comfy 卡片的 model 是模板显示名，不能用其中的模型关键词推断通道能力。
  const sizingCard: ModelCard = card.id?.startsWith('comfy-template:') ? {...card, protocol: 'openai', model: 'parts-local-comfy'} : card;
  const nativeGemini = imageFamily(sizingCard) === 'banana' && sizingCard.protocol === 'gemini';
  const limited = imageFamily(sizingCard) === 'gpt' || !!resolution || nativeGemini;
  const upper = nativeGemini ? 21 / 9 : 2.95, lower = nativeGemini ? 9 / 16 : 1 / 2.95;
  const wide = limited && crop.w / crop.h > upper, tall = limited && crop.w / crop.h < lower;
  // 只扩请求画布的短边；裁片仍保留原有上下文，Alpha对位负责消除留白。
  const canvas = {w: tall ? Math.ceil(crop.h * lower) : crop.w, h: wide ? Math.ceil(crop.w / upper) : crop.h};
  const size = resolveImageSize(sizingCard, {size: 'default', resolution}, canvas);
  if ((wide || tall) && size.size) {
    let [w, h] = size.size.split('x').map(Number);
    // 档位的16像素独立取整仍可能吃掉余量，继续向外补齐短边。
    if (wide && w / h > upper) h = Math.ceil(w / upper / 16) * 16;
    if (tall && w / h < lower) w = Math.ceil(h * lower / 16) * 16;
    size.size = `${w}x${h}`;
  }
  const stale=partDescriptionStale(item),text = stale ? undefined : item.spec ? item.spec.text : item.text, background=opts?.background??partRedrawBackground(card,item.mask), transparent=background.background==='transparent';
  const prompt = [
    stale ? '只重绘图2当前框选范围中的一件素材。图1仅参考设计风格和配色，不按旧名称或旧描述补回框外内容。' : '只重绘一件独立素材。图1是完整原图，用于锁定身份、设计风格、配色和组成；图2是局部参考，用于锁定本件元素。',
    ...(opts?.withOrigin ? ['图3是原始立体效果图，只用于核对本件的细节、文字和材质；不得引入透视、厚度、投影，也不得引入图3中的其他物件。'] : []),
    `本件：${stale?'图2当前框选中的素材':partPromptWithoutCopy(item,item.name)||'独立底板或装饰'}。要求：${composeItemPrompt(item) || '保留原设计、轮廓、比例和配色，补齐被遮挡部分。'}`,
    config.view === 'front' ? '输出正面正投影平面稿，去除透视、厚度及立体投影，不生成展开图或多视图。' : '保持原图的朝向、轮廓、比例和设计关系。',
    item.textMode!=='editable' && item.role === 'text' && text ? `文字逐字使用用户确认的「${text}」，保持原字形风格。` : '不猜测乱码，不增加标签、文字或水印。',
    '本件若包含多个物件，保留其相对位置，作为一组完整素材输出。排除范围之外的独立物件。',
    `本件外轮廓须铺满画布：最左、最右、最上、最下各贴近画布边缘${transparent?'（约留 1% 透明边）':''}，严格保持图2中本件的外轮廓宽高比例，不缩小、不加额外边距。`,
    ...(wide || tall ? [`本件为${wide ? '扁长' : '细长'}素材，主体完整居中，多余区域${transparent?'保持透明':'使用上述指定的不透明背景'}；仅沿长轴贴近边缘，不拉伸主体填满补出的区域。`] : []),
    background.prompt,
    ...(item.textMode==='editable'?[partRemoveCopyPrompt(item,opts?.textPreprocessed)]:[]),
  ].join('\n');
  return {operation: 'edit', prompt, ...size, resolution, quality: config.quality, ...(transparent?{background:'transparent' as const}:{}), n: 1, newConversation: true};
}

/** 精确原像素矩形，最小1px；不补出源图外的透明画布。 */
export function quickElementPixelBox(box: QuickElementItem['box'], source: {width: number; height: number}) {
  if (!box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0 || source.width < 1 || source.height < 1) throw Error('元素范围无效');
  const x = Math.max(0, Math.min(source.width - 1, Math.round(box[0] * source.width)));
  const y = Math.max(0, Math.min(source.height - 1, Math.round(box[1] * source.height)));
  const right = Math.max(x + 1, Math.min(source.width, Math.round((box[0] + box[2]) * source.width)));
  const bottom = Math.max(y + 1, Math.min(source.height, Math.round((box[1] + box[3]) * source.height)));
  return {x, y, w: right - x, h: bottom - y};
}

// 草稿与构件均不可变更新；同一轮渲染只计算一次，旧草稿可随引用回收。
const fingerprints=new WeakMap<QuickElementJob,WeakMap<QuickElementItem,string>>();
export function quickElementFingerprint(job: QuickElementJob, item: QuickElementItem) {
  let cache=fingerprints.get(job);if(!cache){cache=new WeakMap();fingerprints.set(job,cache);}
  const hit=cache.get(item);if(hit!==undefined)return hit;
  const value=JSON.stringify(keyedForFingerprint([job.sourceSrc, job.sourceSize, job.requirements, {...job.config, ...item.config},
    item.name, item.role, item.description, item.text, item.box,
    ...(job.origin ? [{origin: job.origin.src, ref: job.useOriginRef !== false}] : []),
    ...(item.spec ? [{spec: [item.spec.appearance, item.spec.colors, item.spec.shape, item.spec.material,
      item.spec.text, item.spec.completion, item.spec.extra, item.spec.source]}] : []),
    ...(item.textMode==='editable'?[{textMode:'editable'}]:[])]));
  cache.set(item,value);return value;
}

function compactFingerprint(value:string) {
  if(typeof value!=='string'||value.startsWith('legacy-invalid:')||!value.includes('"data:'))return value;
  try {
    const parsed:unknown=JSON.parse(value);
    const hasData=(v:unknown):boolean=>typeof v==='string'?v.startsWith('data:')&&v.length>=256:
      Array.isArray(v)?v.some(hasData):!!v&&typeof v==='object'&&Object.values(v).some(hasData);
    return hasData(parsed)?JSON.stringify(keyedForFingerprint(parsed)):value;
  } catch {return 'legacy-invalid:'+imageFingerprint(value);}
}
/** 只压缩旧指纹，保留已付费结果和 revision；无变化时不触发保存或重渲染。 */
export function compactQuickElementJob(job:QuickElementJob):QuickElementJob {
  let changed=false;
  const compactResult=(r:NonNullable<QuickElementItem['result']>)=>{
    const inputFingerprint=compactFingerprint(r.inputFingerprint);
    return inputFingerprint===r.inputFingerprint?r:{...r,inputFingerprint};
  };
  const items=job.items.map(item=>{
    const result=item.result?compactResult(item.result):item.result;
    const previous=item.previousResults?.map(compactResult),historyChanged=previous?.some((r,n)=>r!==item.previousResults![n]);
    if(result===item.result&&!historyChanged)return item;
    changed=true;return {...item,...(result!==item.result?{result}:{}),...(historyChanged?{previousResults:previous}:{})};
  });
  const fingerprint=job.assembly?compactFingerprint(job.assembly.fingerprint):undefined;
  const assembly=job.assembly&&fingerprint!==job.assembly.fingerprint?{...job.assembly,fingerprint:fingerprint!}:job.assembly;
  return changed||assembly!==job.assembly?{...job,...(changed?{items}:{}),...(assembly!==job.assembly?{assembly}:{})}:job;
}
export function quickElementReady(job: QuickElementJob, item: QuickElementItem) {
  const r = item.result;
  return !!r && r.inputFingerprint === quickElementFingerprint(job, item) && (r.method==='text-only'?quickElementTextOnly(item,job):r.alpha.kind !== 'empty');
}
/** 仅派生缓存生效；框或总稿变化立即失效，重绘指纹的输入保持原样。 */
export function quickElementTextOnly(item:QuickElementItem,job?:Pick<QuickElementJob,'sourceSrc'|'sourceSize'>) {
  const c=item.textConversion;return item.textMode==='editable'&&c?.mode==='editable'&&c.source==='sheet'&&c.textOnly===true&&c.texts.some(t=>t.confirmedText.trim())&&
    JSON.stringify(c.sheetBox)===JSON.stringify(item.box)&&(!job||c.baseSrc===job.sourceSrc&&c.sourceSize?.width===job.sourceSize.width&&c.sourceSize.height===job.sourceSize.height);
}
export function quickElementTargets(job: QuickElementJob, ids?: string[], failuresOnly = false) {
  return job.items.filter(item => (ids ? ids.includes(item.id) : item.selected) &&
    (!failuresOnly || !quickElementReady(job, item)));
}
export const quickElementBoxLocked=(job:QuickElementJob,item:QuickElementItem)=>quickElementReady(job,item)&&item.boxUnlocked!==true;
/** 重新检测只替换未锁件；任何与锁框相交的新框均排除，防止重复部件。 */
export function preserveQuickElementBoxes(job:QuickElementJob,detected:QuickElementItem[]) {
  const locked=job.items.filter(item=>quickElementBoxLocked(job,item));
  const overlaps=(a:QuickElementItem['box'],b:QuickElementItem['box'])=>Math.min(a[0]+a[2],b[0]+b[2])>Math.max(a[0],b[0])&&Math.min(a[1]+a[3],b[1]+b[3])>Math.max(a[1],b[1]);
  return [...locked,...detected.filter(item=>!locked.some(old=>overlaps(old.box,item.box)))];
}
function lockedWithoutJob(item:QuickElementItem) {
  if(item.boxUnlocked===true||!item.result||item.result.alpha.kind==='empty')return false;
  // 旧调用没有总稿上下文，保守核对指纹中的本件字段；明确解锁仍始终允许。
  try {
    const old=JSON.parse(item.result.inputFingerprint),fields=[item.name,item.role,item.description,item.text,item.box];
    if(JSON.stringify(old.slice(4,9))!==JSON.stringify(fields))return false;
    if(Object.entries(item.config??{}).some(([k,v])=>old[3]?.[k]!==v))return false;
    const extra=old.slice(9),spec=item.spec?[item.spec.appearance,item.spec.colors,item.spec.shape,item.spec.material,item.spec.text,item.spec.completion,item.spec.extra,item.spec.source]:undefined;
    return JSON.stringify(extra.find((v:{spec?:unknown})=>v?.spec)?.spec)===JSON.stringify(spec)&&!!extra.find((v:{textMode?:string})=>v?.textMode==='editable')===(item.textMode==='editable');
  } catch {return false;}
}
export function mergeQuickItems(items: QuickElementItem[], ids: string[], job?:QuickElementJob) {
  const selected = items.filter(item => ids.includes(item.id));
  if (selected.length < 2) throw Error('请至少选择两件需要组合的元素');
  if(selected.some(item=>job?quickElementBoxLocked(job,item):lockedWithoutJob(item)))throw Error('请先解锁已完成部件的识别框，再组合');
  const left = Math.min(...selected.map(i => i.box[0])), top = Math.min(...selected.map(i => i.box[1]));
  const right = Math.max(...selected.map(i => i.box[0] + i.box[2])), bottom = Math.max(...selected.map(i => i.box[1] + i.box[3]));
  const foreground = selected.map(i => i.fgBox);
  let fgBox: QuickElementItem['fgBox'];
  if (foreground.every((b): b is NonNullable<typeof b> => !!b)) {
    const x = Math.min(...foreground.map(b => b[0])), y = Math.min(...foreground.map(b => b[1]));
    fgBox = [x, y, Math.max(...foreground.map(b => b[0] + b[2])) - x, Math.max(...foreground.map(b => b[1] + b[3])) - y];
  }
  const sum = (key: 'appearance' | 'colors' | 'shape' | 'material' | 'completion' | 'extra') => selected.flatMap(item => {
    const value = item.spec?.[key] || (key === 'appearance' && !item.spec ? item.description : '');
    return value ? [`${item.name}：${value}`] : [];
  }).join('；');
  const merged: QuickElementItem = {...selected[0], name: selected.map(i => i.name).join('＋'),
    description: `作为一件组合素材，保持相对位置。${selected.map(i => `${i.name}：${i.description}`).join('；')}`,
    ...(selected.some(i => i.spec) ? {spec: {appearance: sum('appearance'), colors: sum('colors'), shape: sum('shape'), material: sum('material'), text: selected.map(i => i.spec?.text ?? i.text).filter(Boolean).join(' / '), completion: ['保持各件相对位置，作为一组完整素材', sum('completion')].filter(Boolean).join('；'),
      extra: sum('extra'), source: selected.some(i => i.spec?.source === 'user') ? 'user' as const : 'ai' as const}} : {}),
    box: [left, top, right - left, bottom - top], ...(selected.some(i => i.fgBox) ? {fgBox} : {}), role: 'decoration', text: selected.map(i => i.text).filter(Boolean).join(' / ') || undefined,
    result: undefined, previousResults: undefined, status: 'idle', error: undefined, selected: true};
  if(selected.some(i=>i.textMode==='editable'||i.textMode===undefined&&i.textConversion?.mode==='editable')){merged.textMode='editable';merged.textConversion=mergePartTextState(selected,merged.box,job);}
  return items.flatMap(item => item.id === merged.id ? [merged] : ids.includes(item.id) ? [] : [item]);
}

/** 本地像素/OCR/LaMa 不占模型额度；跨批次共用两路，排队可立即取消。 */
export const QUICK_LOCAL_CONCURRENCY=2,QUICK_QUEUE_CONCURRENCY=6;
let localActive=0;
const localWaiters:Array<{wake:()=>void;cancel:()=>void;signal:AbortSignal}>=[];
export async function withQuickLocalTask<T>(signal:AbortSignal,work:()=>Promise<T>):Promise<T> {
  signal.throwIfAborted();
  await new Promise<void>((resolve,reject)=>{
    const entry={signal,wake:()=>{signal.removeEventListener('abort',entry.cancel);localActive++;resolve();},cancel:()=>{const i=localWaiters.indexOf(entry);if(i>=0)localWaiters.splice(i,1);signal.removeEventListener('abort',entry.cancel);reject(new DOMException('已取消','AbortError'));}};
    if(localActive<QUICK_LOCAL_CONCURRENCY)entry.wake();else {localWaiters.push(entry);signal.addEventListener('abort',entry.cancel,{once:true});}
  });
  try{signal.throwIfAborted();return await work();}
  finally{localActive--;while(localActive<QUICK_LOCAL_CONCURRENCY&&localWaiters.length){const next=localWaiters.shift()!;if(next.signal.aborted)next.cancel();else next.wake();}}
}
/** 每项独立结束；提交回调同步执行，取消立即结束队列且不认领任何迟到结果。 */
export async function runQuickQueue<T>(ids:string[],signal:AbortSignal,process:(id:string)=>Promise<T>,
  onState:(id:string,state:QuickElementItem['status'],value?:T,error?:unknown)=>void,concurrency=QUICK_QUEUE_CONCURRENCY) {
  let cursor=0;
  const finished=new Set<string>();
  await new Promise<void>(resolve=>{
    const stop=()=>{for(const id of ids)if(!finished.has(id)){finished.add(id);onState(id,'stopped');}resolve();};
    if(signal.aborted){stop();return;}
    signal.addEventListener('abort',stop,{once:true});
    const worker=async()=>{
      while(cursor<ids.length&&!signal.aborted){
        const id=ids[cursor++];onState(id,'running');
        try{const result=await process(id);if(!finished.has(id)){finished.add(id);onState(id,signal.aborted?'stopped':'done',signal.aborted?undefined:result);}}
        catch(error){if(!finished.has(id)){finished.add(id);onState(id,signal.aborted?'stopped':'failed',undefined,error);}}
      }
    };
    void Promise.all(Array.from({length:Math.min(ids.length,Math.max(1,Math.floor(concurrency)||1))},worker)).finally(()=>{signal.removeEventListener('abort',stop);resolve();});
  });
}
