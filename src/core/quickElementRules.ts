import type {ModelCard, QuickElementConfig, QuickElementItem, QuickElementJob} from './types';
import type {ImageGenReq} from './services/imageGen';
import {resolveImageSize} from './imageAutoSize';
import {imageFamily} from './modelMeta';
import {composeItemPrompt,partPromptWithoutCopy} from './partsPrompt';
import {imageFingerprint,keyedForFingerprint} from './imageKey';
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

export function quickElementRequest(card: ModelCard, config: QuickElementConfig, item: QuickElementItem,
  source: {width: number; height: number}, opts?: {withOrigin?: boolean; referenceBounds?: {w: number; h: number}}): ImageGenReq {
  const crop = opts?.referenceBounds ?? quickElementPixelBox(item.fgBox ?? item.box, source);
  const resolution = config.resolution === 'original' ? undefined : config.resolution;
  const nativeGemini = imageFamily(card) === 'banana' && card.protocol === 'gemini';
  const limited = imageFamily(card) === 'gpt' || !!resolution || nativeGemini;
  const upper = nativeGemini ? 21 / 9 : 2.95, lower = nativeGemini ? 9 / 16 : 1 / 2.95;
  const wide = limited && crop.w / crop.h > upper, tall = limited && crop.w / crop.h < lower;
  // 只扩请求画布的短边；裁片仍保留原有上下文，Alpha对位负责消除留白。
  const canvas = {w: tall ? Math.ceil(crop.h * lower) : crop.w, h: wide ? Math.ceil(crop.w / upper) : crop.h};
  const size = resolveImageSize(card, {size: 'default', resolution}, canvas);
  if ((wide || tall) && size.size) {
    let [w, h] = size.size.split('x').map(Number);
    // 档位的16像素独立取整仍可能吃掉余量，继续向外补齐短边。
    if (wide && w / h > upper) h = Math.ceil(w / upper / 16) * 16;
    if (tall && w / h < lower) w = Math.ceil(h * lower / 16) * 16;
    size.size = `${w}x${h}`;
  }
  const text = item.spec ? item.spec.text : item.text;
  const prompt = [
    '只重绘一件独立素材。图1是完整原图，用于锁定身份、设计风格、配色和组成；图2是局部参考，用于锁定本件元素。',
    ...(opts?.withOrigin ? ['图3是原始立体效果图，只用于核对本件的细节、文字和材质；不得引入透视、厚度、投影，也不得引入图3中的其他物件。'] : []),
    `本件：${partPromptWithoutCopy(item,item.name)||'独立底板或装饰'}。要求：${composeItemPrompt(item) || '保留原设计、轮廓、比例和配色，补齐被遮挡部分。'}`,
    config.view === 'front' ? '输出正面正投影平面稿，去除透视、厚度及立体投影，不生成展开图或多视图。' : '保持原图的朝向、轮廓、比例和设计关系。',
    item.textMode!=='editable' && item.role === 'text' && text ? `文字逐字使用用户确认的「${text}」，保持原字形风格。` : '不猜测乱码，不增加标签、文字或水印。',
    '本件若包含多个物件，保留其相对位置，作为一组完整素材输出。排除范围之外的独立物件。',
    '本件外轮廓须铺满画布：最左、最右、最上、最下各贴近画布边缘（约留 1% 透明边），严格保持图2中本件的外轮廓宽高比例，不缩小、不加额外边距。',
    ...(wide || tall ? [`本件为${wide ? '扁长' : '细长'}素材，主体完整居中，多余区域保持透明；仅沿长轴贴近边缘，不拉伸主体填满补出的区域。`] : []),
    '输出真正透明 PNG，背景 Alpha 为0。禁止把棋盘格、网格或白色背景画进图片。',
  ].join('\n');
  return {operation: 'edit', prompt, ...size, resolution, quality: config.quality, background: 'transparent', n: 1, newConversation: true};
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
  return !!r && r.inputFingerprint === quickElementFingerprint(job, item) && r.alpha.kind !== 'empty';
}
export function quickElementTargets(job: QuickElementJob, ids?: string[], failuresOnly = false) {
  return job.items.filter(item => (ids ? ids.includes(item.id) : item.selected) &&
    (!failuresOnly || !quickElementReady(job, item)));
}
export function mergeQuickItems(items: QuickElementItem[], ids: string[]) {
  const selected = items.filter(item => ids.includes(item.id));
  if (selected.length < 2) throw Error('请至少选择两件需要组合的元素');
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
  return items.flatMap(item => item.id === merged.id ? [merged] : ids.includes(item.id) ? [] : [item]);
}

/** 每项独立结束；中途失败继续剩余项，停止则不认领迟到结果。 */
export async function runQuickQueue<T>(ids: string[], signal: AbortSignal, process: (id: string) => Promise<T>,
  onState: (id: string, state: QuickElementItem['status'], value?: T, error?: unknown) => void) {
  for (const id of ids) {
    if (signal.aborted) { onState(id, 'stopped'); continue; }
    onState(id, 'running');
    try {
      const result = await process(id);
      if (signal.aborted) onState(id, 'stopped'); else onState(id, 'done', result);
    } catch (error) {
      onState(id, signal.aborted ? 'stopped' : 'failed', undefined, error);
    }
  }
}
