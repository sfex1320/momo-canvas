/** 批量放大的纯计划与调度；不访问 store，不提交模型请求。 */
import type { Edge } from '@xyflow/react';
import type { AppNode, EnhanceLocalData } from './types';
import { assertEnhanceEngineActive } from './types';
import { absoluteNodePosition, groupNodeSize } from './groupLayout';
import { nodePreviewMedia } from './nodePreview';
import { mediaNodeWidth } from './imageInfo';

export type EnhanceBatchEngine = NonNullable<EnhanceLocalData['engine']>;
export type EnhanceBatchSettings = Pick<EnhanceLocalData, 'target' | 'skinTexture' | 'skinTextureStrength'> & { engine: EnhanceBatchEngine };
export type EnhanceBatchSource = { sourceId?: string; assetId?: string; src: string; name?: string; dims?: { w: number; h: number } };
export type EnhanceBatchJob = { nodeId: string; sourceId: string; src: string };
export type EnhanceBatchPlan = { nodes: AppNode[]; edges: Edge[]; jobs: EnhanceBatchJob[] };
export type EnhanceBatchProgress = {
  total: number; completed: number; succeeded: number; failed: number; cancelled: number;
  errors: { nodeId: string; message: string }[];
};

/** 每个节点取当前预览主图，多选中其他媒体不会被误当图片。 */
export function batchCanvasSources(nodes: AppNode[], ids: string[]): EnhanceBatchSource[] {
  const selected = new Set(ids);
  return nodes.flatMap(node => {
    if (!selected.has(node.id)) return [];
    const media = nodePreviewMedia(node);
    return media?.kind === 'image' ? [{ sourceId: node.id, src: media.src, name: String(node.data.name ?? '') }] : [];
  });
}

type Rect = { x: number; y: number; width: number; height: number };
const HEIGHT = 400, GAP = 32, LINK_GAP = 140;
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width + GAP && a.x + a.width + GAP > b.x &&
  a.y < b.y + b.height + GAP && a.y + a.height + GAP > b.y;
/** 沿下方边界跳过障碍，不逐像素扫描；无限画布始终能找到落点。 */
function freeRect(rect: Rect, occupied: Rect[]): Rect {
  let next = { ...rect };
  for (;;) {
    const hits = occupied.filter(old => overlaps(next, old));
    if (!hits.length) return next;
    next = { ...next, y: Math.max(...hits.map(old => old.y + old.height + GAP)) };
  }
}

export function planEnhanceBatch(input: {
  nodes: AppNode[]; sources: EnhanceBatchSource[]; settings: EnhanceBatchSettings;
  defaults: Record<string, unknown>; id: () => string; origin?: { x: number; y: number };
}): EnhanceBatchPlan {
  const { nodes, settings, defaults, id } = input;
  assertEnhanceEngineActive(settings.engine);
  if (settings.engine !== 'vosr' && (settings.skinTexture !== undefined || settings.skinTextureStrength !== undefined)) throw Error('皮肤质感参数仅适用于 VOSR 方式');
  const skinTexture = settings.skinTexture !== undefined ? settings.skinTexture : settings.engine === 'vosr' ? defaults.skinTexture : undefined;
  const skinTextureStrength = settings.skinTextureStrength !== undefined ? settings.skinTextureStrength : settings.engine === 'vosr' ? defaults.skinTextureStrength : undefined;
  if (skinTexture !== undefined && (typeof skinTexture !== 'string' || !['off', 'light', 'medium'].includes(skinTexture))) throw Error('皮肤质感档位无效');
  if (skinTextureStrength !== undefined && (typeof skinTextureStrength !== 'number' || !Number.isFinite(skinTextureStrength) || skinTextureStrength < 0 || skinTextureStrength > 1)) throw Error('皮肤质感强度必须是 0 到 1 的有限数值');
  const textureSettings = { ...(skinTexture === undefined ? {} : { skinTexture }), ...(skinTextureStrength === undefined ? {} : { skinTextureStrength }) };
  const plan: EnhanceBatchPlan = { nodes: [], edges: [], jobs: [] };
  const occupied = nodes.map(node => {
    const pos = absoluteNodePosition(nodes, node), size = groupNodeSize(node);
    return { ...pos, width: size.width, height: node.measured?.height || node.height || node.style?.height ? size.height : HEIGHT };
  });
  const seen = new Set<string>();
  const sources = input.sources.filter(source => {
    const key = source.sourceId ?? source.assetId ?? source.src;
    if (!source.src || seen.has(key)) return false;
    seen.add(key);
    return !source.sourceId || nodes.some(node => node.id === source.sourceId);
  });
  const cardSize = (source: EnhanceBatchSource) => {
    const dims = source.dims && source.dims.w > 0 && source.dims.h > 0 && Number.isFinite(source.dims.w / source.dims.h) ? source.dims : undefined;
    const original = nodes.find(node => node.id === source.sourceId), old = original ? groupNodeSize(original) : undefined;
    // 与放大节点同一宽度公式；同时容纳运行前的 330px 占位和结果报告。
    const width = Math.max(330, mediaNodeWidth(dims, dims ? 330 : 470));
    const height = Math.max(HEIGHT, Math.ceil(dims ? width * dims.h / dims.w : old ? old.height * width / old.width : HEIGHT) + 64);
    return { width, height };
  };
  const assets = sources.filter(source => !source.sourceId), columns = Math.min(3, Math.ceil(Math.sqrt(assets.length)));
  const gridWidth = Math.max(330, ...assets.map(source => cardSize(source).width)), gridHeight = Math.max(HEIGHT, ...assets.map(source => cardSize(source).height));
  const strideX = gridWidth * 2 + LINK_GAP + 80, strideY = gridHeight + 64;
  const grid = assets.length ? freeRect({ ...(input.origin ?? { x: 0, y: 0 }),
    width: columns * strideX - 80, height: Math.ceil(assets.length / columns) * strideY - 64 }, occupied) : undefined;
  let assetIndex = 0;
  for (const source of sources) {
    const size = cardSize(source);
    let sourceId = source.sourceId, x: number, y: number;
    if (!sourceId) {
      const at = assetIndex++;
      x = grid!.x + (at % columns) * strideX; y = grid!.y + Math.floor(at / columns) * strideY;
      sourceId = `n_${id()}`;
      plan.nodes.push({ id: sourceId, type: 'image', position: { x, y }, data: { src: source.src, name: source.name || '批量放大原图', status: 'done' } });
      occupied.push({ x, y, width: gridWidth, height: gridHeight });
      x += gridWidth + LINK_GAP;
    } else {
      const original = nodes.find(node => node.id === sourceId)!;
      const pos = absoluteNodePosition(nodes, original);
      x = pos.x + groupNodeSize(original).width + LINK_GAP; y = pos.y;
      const parents = new Set<string>();
      let parentId = original.parentId;
      while (parentId && !parents.has(parentId)) {
        parents.add(parentId);
        const parent = nodes.find(node => node.id === parentId);
        if (!parent) break;
        x = Math.max(x, absoluteNodePosition(nodes, parent).x + groupNodeSize(parent).width + LINK_GAP);
        parentId = parent.parentId;
      }
    }
    const at = freeRect({ x, y, ...size }, occupied);
    occupied.push(at);
    // 只带配置字段，不复制运行报告、旧结果或旧错误；每个目标对象独立。
    const data = Object.fromEntries(['preset', 'tileSize', 'detailStrength', 'contentMode', 'dejpeg', 'faceRestore',
      'bitDepth', 'outputFormat', 'modelId', 'imageModelId', 'modelFocus', 'seedvrDitModel', 'vectorColorCount']
      .filter(key => defaults[key] !== undefined).map(key => [key, defaults[key]]));
    const nodeId = `n_${id()}`;
    plan.nodes.push({ id: nodeId, type: 'enhanceLocal', position: { x: at.x, y: at.y }, selected: false,
      data: { ...data, ...settings, ...textureSettings, target: structuredClone(settings.target), status: 'idle' } as EnhanceLocalData });
    plan.edges.push({ id: `e_${id()}`, source: sourceId, target: nodeId, sourceHandle: 'out', targetHandle: 'in', interactionWidth: 28 });
    plan.jobs.push({ nodeId, sourceId, src: source.src });
  }
  return plan;
}

export const enhanceBatchConcurrency = (engine: EnhanceBatchEngine) => engine === 'vector' ? 2 : 1;

// 重叠批次共用资源池；本地、VOSR 与 SeedVR2 一起限为 1，避免同时占显存。
type ResourceQueue = { active: number; limit: number; waiting: (() => void)[] };
const queues: Record<'heavy' | 'vector' | 'model', ResourceQueue> = {
  heavy: { active: 0, limit: 1, waiting: [] }, vector: { active: 0, limit: 2, waiting: [] }, model: { active: 0, limit: 1, waiting: [] },
};
function batchSlot(engine: EnhanceBatchEngine, signal: AbortSignal): Promise<() => void> {
  const queue = queues[engine === 'vector' ? 'vector' : engine === 'model' ? 'model' : 'heavy'];
  return new Promise((resolve, reject) => {
    const stop = () => {
      const index = queue.waiting.indexOf(enter);
      if (index >= 0) queue.waiting.splice(index, 1);
      reject(new DOMException('批量放大已取消', 'AbortError'));
    };
    const enter = () => {
      signal.removeEventListener('abort', stop);
      if (signal.aborted) { stop(); return; }
      queue.active++;
      let released = false;
      resolve(() => {
        if (released) return;
        released = true; queue.active--;
        while (queue.active < queue.limit && queue.waiting.length) queue.waiting.shift()!();
      });
    };
    if (signal.aborted) { stop(); return; }
    if (queue.active < queue.limit) enter();
    else { queue.waiting.push(enter); signal.addEventListener('abort', stop, { once: true }); }
  });
}

/** 每项只调用一次 runner；付费串行以便下一张看到上一张已记账的预算。 */
export async function scheduleEnhanceBatch(jobs: EnhanceBatchJob[], options: {
  engine: EnhanceBatchEngine; signal: AbortSignal;
  run: (job: EnhanceBatchJob, signal: AbortSignal) => Promise<boolean>;
  onProgress?: (progress: EnhanceBatchProgress) => void;
}): Promise<EnhanceBatchProgress> {
  const progress: EnhanceBatchProgress = { total: jobs.length, completed: 0, succeeded: 0, failed: 0, cancelled: 0, errors: [] };
  let cursor = 0;
  const publish = () => options.onProgress?.({ ...progress, errors: [...progress.errors] });
  publish();
  async function worker() {
    while (!options.signal.aborted && cursor < jobs.length) {
      const job = jobs[cursor++];
      try {
        const release = await batchSlot(options.engine, options.signal);
        let ok: boolean;
        try { options.signal.throwIfAborted(); ok = await options.run(job, options.signal); }
        finally { release(); }
        // 已完成的结果保留；停止时只把未完成的项算取消。
        if (ok) progress.succeeded++;
        else if (options.signal.aborted) progress.cancelled++;
        else throw Error('未产生新的放大结果，请查看节点说明');
      } catch (error) {
        if (options.signal.aborted || error instanceof Error && error.name === 'AbortError') progress.cancelled++;
        else { progress.failed++; progress.errors.push({ nodeId: job.nodeId, message: error instanceof Error ? error.message : String(error) }); }
      }
      progress.completed++;
      publish();
    }
  }
  await Promise.all(Array.from({ length: Math.min(enhanceBatchConcurrency(options.engine), jobs.length) }, worker));
  const queued = jobs.length - cursor;
  progress.cancelled += queued; progress.completed += queued;
  publish();
  return { ...progress, errors: [...progress.errors] };
}
