import type {ElementAlphaCheck, ModelCard, QuickElementConfig, QuickElementItem, QuickElementJob} from './types';
import type {ImageGenReq} from './services/imageGen';
import {resolveImageSize} from './imageAutoSize';

/** 只检查真实像素 Alpha；不把棋盘格或全图半透明当作抠除背景。 */
export function inspectElementPixels(data: Uint8ClampedArray, width: number, height: number): ElementAlphaCheck {
  const count = width * height;
  if (!count || data.length !== count * 4) throw Error('无法读取元素像素');
  let visible = 0, transparent = 0, soft = 0;
  for (let p = 3; p < data.length; p += 4) {
    if (data[p] >= 16) visible++;
    if (data[p] <= 8) transparent++;
    if (data[p] < 240) soft++;
  }
  const minimum = Math.max(4, Math.ceil(count * .0001));
  const kind = visible < minimum ? 'empty' : transparent >= minimum ? 'transparent' :
    soft ? 'soft-only' : 'opaque';
  const messages = {empty: '空层或前景过少，请重新提取', opaque: '没有透明底，请抠图后检查',
    'soft-only': '只有半透明像素，未检测到透明底', transparent: '检测到真实透明底，仍需检查边缘和元素完整性'};
  return {kind, transparentFraction: transparent / count, visibleFraction: visible / count, message: messages[kind]};
}

export function quickElementMeetsSize(actual: {w: number; h: number}, requestedSize: string | undefined,
  resolution: QuickElementConfig['resolution'], original: {w: number; h: number}) {
  const match = requestedSize?.match(/^(\d+)x(\d+)$/);
  if (match) return actual.w >= +match[1] * .98 && actual.h >= +match[2] * .98;
  if (resolution === 'original') return actual.w >= original.w * .98 && actual.h >= original.h * .98;
  return Math.max(actual.w, actual.h) >= (resolution === '4K' ? 4096 : 2048) * .98;
}

export function quickElementRequest(card: ModelCard, config: QuickElementConfig, item: QuickElementItem,
  source: {width: number; height: number}): ImageGenReq {
  const crop = quickElementPixelBox(item.box, source);
  const resolution = config.resolution === 'original' ? undefined : config.resolution;
  const size = resolveImageSize(card, {size: 'default', resolution}, crop);
  const prompt = [
    '只重绘一件独立素材。图1是完整原图，用于锁定身份、设计风格、配色和组成；图2是局部参考，用于锁定本件元素。',
    `本件：${item.name}。要求：${item.description || '保留原设计、轮廓、比例和配色，补齐被遮挡部分。'}`,
    config.view === 'front' ? '输出正面正投影平面稿，去除透视、厚度及立体投影，不生成展开图或多视图。' : '保持原图的朝向、轮廓、比例和设计关系。',
    item.role === 'text' && item.text ? `文字逐字使用用户确认的「${item.text}」，保持原字形风格。` : '不猜测乱码，不增加标签、文字或水印。',
    '本件若包含多个物件，保留其相对位置，作为一组完整素材输出。排除范围之外的独立物件。',
    '主体完整居中，四周保留少量空白。输出真正透明 PNG，背景 Alpha 为0。禁止把棋盘格、网格或白色背景画进图片。',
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

export function quickElementFingerprint(job: QuickElementJob, item: QuickElementItem) {
  return JSON.stringify([job.sourceSrc, job.sourceSize, job.requirements, {...job.config, ...item.config},
    item.name, item.role, item.description, item.text, item.box]);
}
export function quickElementReady(job: QuickElementJob, item: QuickElementItem) {
  const r = item.result;
  return !!r && r.inputFingerprint === quickElementFingerprint(job, item) && r.alpha.kind === 'transparent' &&
    !!r.reviewed && (r.meetsTarget || !!r.allowLowerResolution);
}
export function quickElementTargets(job: QuickElementJob, ids?: string[], failuresOnly = false) {
  return job.items.filter(item => (ids ? ids.includes(item.id) : item.selected) &&
    (!failuresOnly || !item.result || ['idle', 'failed', 'stopped'].includes(item.status) ||
      item.result.inputFingerprint !== quickElementFingerprint(job, item)));
}
export function mergeQuickItems(items: QuickElementItem[], ids: string[]) {
  const selected = items.filter(item => ids.includes(item.id));
  if (selected.length < 2) throw Error('请至少选择两件需要组合的元素');
  const left = Math.min(...selected.map(i => i.box[0])), top = Math.min(...selected.map(i => i.box[1]));
  const right = Math.max(...selected.map(i => i.box[0] + i.box[2])), bottom = Math.max(...selected.map(i => i.box[1] + i.box[3]));
  const merged: QuickElementItem = {...selected[0], name: selected.map(i => i.name).join('＋'),
    description: `作为一件组合素材，保持相对位置。${selected.map(i => `${i.name}：${i.description}`).join('；')}`,
    box: [left, top, right - left, bottom - top], role: 'decoration', text: selected.map(i => i.text).filter(Boolean).join(' / ') || undefined,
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
