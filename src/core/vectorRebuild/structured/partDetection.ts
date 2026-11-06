/** I2 宿主薄适配：不可用返回几何回退，已安装后的执行错误由调用方明确展示。 */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { isTauri, uid } from '../../utils';
import type { PartMask, RasterPixels } from './types';

export type VectorPartsState = 'checking' | 'notInstalled' | 'installing' | 'installed' | 'damaged' | 'needsUpdate';
export type VectorPartsStatus = { state: VectorPartsState; modelVersion?: string; message?: string; jobMemoryLimit?: number; partialBytes?: number };
export type VectorPartsProgress = { taskId: string; step: number; stage: string; received: number; total: number; completed: number; steps: number };
export type PartsHost = {
  desktop: boolean;
  invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T>;
  listen: (event: string, callback: (event: {payload: VectorPartsProgress}) => void) => Promise<() => void>;
};
export const partsHost: PartsHost = { desktop: isTauri, invoke, listen };
export type PartDetection = { available: boolean; semantic: boolean; masks: PartMask[]; modelVersion?: string; reason?: string };
type DetectionResult = { width: number; height: number; modelVersion: string; error?: string; detections: { label: string; score: number; box_xyxy: number[]; group: number; index: number; sam_iou: number; mask: {format: 'rle'; counts: number[]} | {format: 'png'; base64: string} }[] };
const aborted = () => new DOMException('部件识别已取消', 'AbortError');

const statusCache = new WeakMap<PartsHost, { status?: VectorPartsStatus; at: number; pending?: Promise<VectorPartsStatus> }>();
/** 只在当前进程内复用成功状态，安装/卸载/完整校验前失效。 */
export function invalidatePartDetectionStatus(host = partsHost) { statusCache.delete(host); }
export async function partDetectionStatus(host = partsHost, force = false): Promise<VectorPartsStatus> {
  if (!host.desktop) return {state:'notInstalled', message:'浏览器预览使用几何分块'};
  const cached = statusCache.get(host);
  if (cached?.pending) return cached.pending;
  if (!force && cached?.status?.state === 'installed' && Date.now() >= cached.at && Date.now() - cached.at < 10 * 60 * 1000) return cached.status;
  const entry: { status?: VectorPartsStatus; at: number; pending?: Promise<VectorPartsStatus> } = {at:0};
  statusCache.set(host, entry);
  entry.pending = host.invoke<VectorPartsStatus>('vector_parts_status').then(status => {
    entry.status = status; entry.at = Date.now(); return status;
  }).finally(() => { entry.pending = undefined; });
  return entry.pending;
}
async function decodeMask(value: DetectionResult['detections'][number]['mask'], width: number, height: number): Promise<Uint8Array> {
  const mask = new Uint8Array(width * height);
  if (value.format === 'rle') {
    if (!Array.isArray(value.counts) || value.counts.length > mask.length + 1) throw Error('部件 RLE 掩码无效');
    let offset = 0;
    for (let i = 0; i < value.counts.length; i++) {
      const n = value.counts[i];
      if (!Number.isSafeInteger(n) || n < 0 || (i > 0 && n === 0) || offset + n > mask.length) throw Error('部件 RLE 掩码尺寸无效');
      if (i % 2) mask.fill(1, offset, offset + n); offset += n;
    }
    if (offset !== mask.length) throw Error('部件 RLE 掩码尺寸不符');
  } else if (value.format === 'png') {
    if (typeof value.base64 !== 'string' || value.base64.length > 45 * 1024 * 1024) throw Error('部件 PNG 掩码超出预算');
    const bytes = Uint8Array.from(atob(value.base64), c => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], {type:'image/png'}));
    try {
      if (bitmap.width !== width || bitmap.height !== height) throw Error('部件 PNG 掩码尺寸不符');
      const canvas = new OffscreenCanvas(width,height), ctx = canvas.getContext('2d', {willReadFrequently:true});
      if (!ctx) throw Error('无法读取部件掩码'); ctx.drawImage(bitmap,0,0);
      const rgba = ctx.getImageData(0,0,width,height).data;
      for (let i=0; i<mask.length; i++) { if (![0,255].includes(rgba[i*4]) || rgba[i*4+1]!==rgba[i*4] || rgba[i*4+2]!==rgba[i*4] || rgba[i*4+3]!==255) throw Error('部件掩码不是二值 PNG'); mask[i] = rgba[i*4] ? 1 : 0; }
    } finally { bitmap.close(); }
  } else throw Error('未知部件掩码格式');
  return mask;
}
export async function partDetectionPng(pixels: RasterPixels): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(pixels.width,pixels.height), ctx = canvas.getContext('2d');
  if (!ctx) throw Error('无法准备部件识别图片');
  ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels.rgba),pixels.width,pixels.height),0,0);
  return new Uint8Array(await (await canvas.convertToBlob({type:'image/png'})).arrayBuffer());
}

export async function detectParts(png: Uint8Array, size: {width:number;height:number}, signal?: AbortSignal, host = partsHost, onProgress?: (message:string)=>void): Promise<PartDetection> {
  if (signal?.aborted) throw aborted();
  if (!host.desktop) return {available:false,semantic:false,masks:[],reason:'浏览器预览使用几何分块'};
  const status = await partDetectionStatus(host); if (signal?.aborted) throw aborted();
  if (status.state !== 'installed') return {available:false,semantic:false,masks:[],reason:status.message ?? '部件识别未安装，使用几何分块'};
  if (!Number.isSafeInteger(size.width) || !Number.isSafeInteger(size.height) || size.width < 1 || size.height < 1 || size.width*size.height > 16_777_216) throw Error('部件识别原图尺寸无效');
  const taskId = `parts_${uid(20)}`;
  let unlisten: (()=>void) | undefined, abort: (()=>void) | undefined;
  try {
    unlisten = await host.listen('vector-parts-progress', event => { if (event.payload.taskId === taskId && !signal?.aborted) onProgress?.(event.payload.stage); });
    if (signal?.aborted) throw aborted();
    const canceled = new Promise<never>((_,reject) => {
      abort = () => { void host.invoke('vector_parts_cancel',{taskId}).catch(()=>{}); reject(aborted()); };
      signal?.addEventListener('abort',abort,{once:true});
    });
    onProgress?.('识别部件 · 加载本地模型');
    const result = await Promise.race([host.invoke<DetectionResult>('vector_parts_detect',{taskId,png:Array.from(png)}),canceled]);
    if (signal?.aborted) throw aborted();
    if (result.error) throw Error(result.error);
    if (result.width !== size.width || result.height !== size.height) throw Error('部件识别结果尺寸与原图不符');
    if (!Array.isArray(result.detections) || result.detections.length > 256 || typeof result.modelVersion !== 'string' || !result.modelVersion) throw Error('部件识别结果无效');
    if (result.detections.length*size.width*size.height>256*1024*1024) throw Error('部件掩码超过 256MB 内存预算，请缩小原图');
    const masks: PartMask[] = [];
    for (const item of result.detections) {
      if (signal?.aborted) throw aborted();
      const box = item.box_xyxy;
      if (typeof item.label !== 'string' || !item.label || !Number.isFinite(item.score) || item.score<0 || item.score>1 || !Number.isFinite(item.sam_iou) || !Number.isInteger(item.group) || item.group<1 || item.group>3 || !Number.isInteger(item.index) || item.index<1 || !Array.isArray(box) || box.length!==4 || box.some(n=>!Number.isFinite(n)) || box[0]<0 || box[1]<0 || box[2]>size.width || box[3]>size.height || box[0]>=box[2] || box[1]>=box[3]) throw Error('部件识别检测框或分数无效');
      masks.push({label:item.label,score:item.score,bbox:[...box],mask:await decodeMask(item.mask,size.width,size.height),source:`gsam-${item.group}/${item.index}`});
    }
    if (signal?.aborted) throw aborted();
    return {available:true,semantic:masks.length>0,masks,modelVersion:result.modelVersion};
  } finally { if (abort) signal?.removeEventListener('abort',abort); unlisten?.(); }
}
