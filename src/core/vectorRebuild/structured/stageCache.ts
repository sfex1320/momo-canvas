import {masksWithoutNativeText} from './text';
/** 只缓存确定性阶段；入口/出口深拷贝，算法不能持有缓存内的可变引用。 */
import type { StructuredRedrawInput, StructuredProgress, StructuredStage, StructuredTimings } from './types';

export const STRUCTURED_CACHE_IMAGES = 2;
export const STRUCTURED_STAGE_CACHE_BYTES = 768 * 1024 * 1024;
export const STRUCTURED_INPUT_CACHE_BYTES = 256 * 1024 * 1024;
export const STRUCTURED_RETAINED_BYTES = 1024 * 1024 * 1024;
type Cached = { value: unknown; bytes: number; timings: Partial<StructuredTimings> };
const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
export async function cacheHash(value: string | ArrayBufferView): Promise<string> {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return hex(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)));
}
/** 估算保留对象的上界：数组槽和数字均计入，缓冲区/共享对象只计一次；不等同进程 RSS。 */
export function retainedBytes(value: unknown): number {
  const seen = new Set<object>(), pending = [value]; let bytes = 0;
  const add = (v:unknown) => { if(typeof v === 'number' || typeof v === 'bigint')bytes+=8;else if(typeof v === 'string')bytes+=16+v.length*2;else if(v&&typeof v === 'object')pending.push(v); };
  while (pending.length) {
    const v = pending.pop();
    if (typeof v === 'string') { bytes += 16 + v.length * 2; continue; }
    if (typeof v === 'number' || typeof v === 'bigint') { bytes += 8; continue; }
    if (!v || typeof v !== 'object' || seen.has(v)) continue;
    seen.add(v); bytes += 32;
    if (ArrayBuffer.isView(v)) { pending.push(v.buffer); continue; }
    if (v instanceof ArrayBuffer) { bytes += v.byteLength; continue; }
    if (v instanceof Map) { bytes += v.size * 32; for (const [k, item] of v) {add(k);add(item);} continue; }
    if (v instanceof Set) { bytes += v.size * 16; for(const item of v)add(item); continue; }
    if (Array.isArray(v)) { bytes += v.length * 8; for (const item of v) add(item); continue; }
    for (const [k, item] of Object.entries(v)) { bytes += 16 + k.length * 2; add(item); }
  }
  return bytes;
}
export class StructuredStageCache {
  private images = new Map<string, Map<string, Cached>>();
  private used = 0;
  onAccess?: (source:string)=>void;
  constructor(readonly maxBytes = STRUCTURED_STAGE_CACHE_BYTES, readonly maxImages = STRUCTURED_CACHE_IMAGES) {}
  has(source: string, key: string) { return this.images.get(source)?.has(key) ?? false; }
  get bytes() { return this.used; }
  get imageCount() { return this.images.size; }
  hasImage(source:string) { return this.images.has(source); }
  private touch(source: string) {
    let image = this.images.get(source);
    if (!image) image = new Map();
    this.images.delete(source); this.images.set(source, image);
    return image;
  }
  get<T>(source: string, key: string): { value: T; timings: Partial<StructuredTimings> } | undefined {
    const entry = this.images.get(source)?.get(key); if (!entry) return;
    const image = this.touch(source); image.delete(key); image.set(key, entry);
    const value=structuredClone(entry.value) as T;this.onAccess?.(source);
    return { value, timings: { ...entry.timings } };
  }
  set(source: string, key: string, value: unknown, timings: Partial<StructuredTimings> = {}) {
    const bytes = retainedBytes(value) + key.length * 2 + 128;
    this.delete(source, key);
    if (bytes > this.maxBytes) return;
    const image = this.touch(source);
    image.set(key, { value: structuredClone(value), bytes, timings: { ...timings } }); this.used += bytes;
    this.trimTo(this.maxBytes);
    this.onAccess?.(source);
  }
  delete(source: string, key?: string) {
    const image = this.images.get(source); if (!image) return;
    if (key !== undefined) { const entry = image.get(key); if (entry) this.used -= entry.bytes; image.delete(key); }
    else { for (const entry of image.values()) this.used -= entry.bytes; this.images.delete(source); }
  }
  clear() { this.images.clear(); this.used = 0; }
  trimTo(limit: number) {
    // 先淘汰整张旧图；只剩一张时按阶段条目的访问顺序收缩。
    while (this.images.size > this.maxImages || this.used > Math.max(0, limit)) {
      const source = this.images.keys().next().value; if (source === undefined) break;
      if (this.images.size > 1) this.delete(source);
      else { const image = this.images.get(source)!; const key = image.keys().next().value; if (key === undefined) this.images.delete(source); else this.delete(source, key); }
    }
  }
  /** 验收对真实保留对象做内容哈希；不暴露可写引用，不在产品热路径调用。 */
  async fingerprints(): Promise<Record<string, string>> {
    const encode = async (v: unknown): Promise<unknown> => {
      if (!v || typeof v !== 'object') return v;
      if (ArrayBuffer.isView(v)) return [v.constructor.name, await cacheHash(v)];
      if (v instanceof ArrayBuffer) return ['ArrayBuffer', await cacheHash(new Uint8Array(v))];
      if (v instanceof Map) { const out = []; for (const [k, item] of v) out.push([await encode(k), await encode(item)]); return ['Map', out]; }
      if (v instanceof Set) return ['Set', await encode([...v])];
      if (Array.isArray(v)) { const out = []; for (const item of v) out.push(await encode(item)); return out; }
      const out: Record<string, unknown> = {}; for (const [k, item] of Object.entries(v)) out[k] = await encode(item); return out;
    };
    const out: Record<string, string> = {};
    for (const [source, image] of this.images) for (const [key, entry] of image) out[source + '/' + key] = await cacheHash(JSON.stringify(await encode(entry.value)));
    return out;
  }
}
export const structuredInputCache = new StructuredStageCache(STRUCTURED_INPUT_CACHE_BYTES);
const pendingInputs = new Map<string, Promise<unknown>>();
/** 同图同配置的并发识别共享一次请求；失败/取消不缓存，也不自动重试。 */
export async function cachedStructuredInput<T>(source: string, key: string, load: () => Promise<T>, signal?: AbortSignal, refresh = false): Promise<{value:T;reused:boolean;elapsedMs:number}> {
  signal?.throwIfAborted();
  if (refresh) structuredInputCache.delete(source, key);
  const cached = structuredInputCache.get<T>(source, key);
  if (cached) return { value: cached.value, reused: true, elapsedMs: cached.timings.total ?? 0 };
  const pendingKey = source + '/' + key, existing = pendingInputs.get(pendingKey), start = performance.now();
  const pending = existing ?? (async () => {
    const value = await load(); signal?.throwIfAborted();
    structuredInputCache.set(source, key, value, {total:performance.now()-start});return value;
  })();
  if (!existing) pendingInputs.set(pendingKey, pending);
  let abort: (()=>void) | undefined;
  try {
    const canceled = new Promise<never>((_,reject)=>{abort=()=>reject(new DOMException('结构化输入已取消','AbortError'));signal?.addEventListener('abort',abort,{once:true});});
    const value = await Promise.race([pending,canceled]); signal?.throwIfAborted();
    return { value: structuredClone(value) as T, reused: !!existing, elapsedMs: performance.now()-start };
  } finally {
    if(abort)signal?.removeEventListener('abort',abort);
    // 单个等候者取消不能删掉仍在进行的收费请求。
    if(!existing)void pending.finally(()=>{if(pendingInputs.get(pendingKey)===pending)pendingInputs.delete(pendingKey);}).catch(()=>{});
  }
}
export async function structuredStageKeys(input: StructuredRedrawInput, masks = masksWithoutNativeText(input)) {
  const sourceSha256 = await cacheHash(input.rgba), source = `${input.width}x${input.height}:${sourceSha256}`;
  const {textMode,...baseOptions} = input.options ?? {}, o = textMode==='font'?{...baseOptions,textMode}:baseOptions, corrections = input.structureCorrections ?? [];
  const detections = [];
  for (const { mask, ...metadata } of masks ?? []) detections.push({ ...metadata, hash: await cacheHash(mask) });
  const key = async (stage: string, value: unknown) => stage + ':' + await cacheHash(JSON.stringify(value));
  // 未知选项及校对宁可提前失效；显式缺省和省略也不混用，输出计划须原样保留。
  const { tolerance: _t, structureOptimize: _s, computeDevice: _d, partEngine: _e, partVisionModelId: _v, textMode: _textMode, ...color } = o as typeof input.options & {textMode?:string};
  const text = textMode==='font'?input.text:undefined;
  const pixelsSource=text?`${input.width}x${input.height}:${await cacheHash(text.cleaned)}`:source;
  const palette = await key('palette', [pixelsSource, color, corrections.filter(c => c.kind !== 'ownershipLine' && c.kind !== 'laceRegion')]);
  const parts = await key('parts', [palette, detections, corrections.filter(c => c.kind === 'ownershipLine' || c.kind === 'laceRegion'), o.gradient, o.layering]);
  const strokes = await key('strokes', [parts, o.layering]);
  const geometry = await key('geometry', [strokes, o.tolerance ?? 1]);
  const output = await key('output', [geometry, o, corrections,...(text?[text.layer]:[])]);
  return { source, sourceSha256, palette, parts, strokes, geometry, output };
}
export function reuseProgress(stages: StructuredStage[], timings: Partial<StructuredTimings>, from: StructuredStage): StructuredProgress {
  const saved = stages.reduce((n, stage) => n + (timings[stage] ?? 0), 0);
  return { stage: from, completed: 0, total: 8, detail: `复用：${stages.join('、')} · ${from === '输出' && stages.includes('输出') ? '结果已就绪' : `从${from}开始`} · 节省约 ${Math.max(0, Math.round(saved / 1000))} 秒` };
}
