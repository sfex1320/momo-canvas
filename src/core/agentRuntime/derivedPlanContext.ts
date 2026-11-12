import { getAgentDerivedCapability } from './derivedCapabilities/index';
import type { AgentTaskDraft } from '../types';
import { imageDims } from '../imageInfo';

/** 只读取宿主已冻结并明确提供的唯一图片，尺寸来自原始像素，不采用节点显示宽高。 */
export async function agentPlanSourceImageSizes(nodeIds: readonly string[], readImages: (nodeId: string) => string[], signal?: AbortSignal): Promise<Record<string, { w: number; h: number }>> {
  signal?.throwIfAborted();
  const entries = await Promise.all([...new Set(nodeIds)].map(async id => {
    signal?.throwIfAborted(); const images = readImages(id);
    if (images.length !== 1) throw Error('放大规划必须引用唯一实际图片');
    let src = images[0], objectUrl: string | undefined;
    try {
      // 资产协议和文件地址须先取原始字节；新临时URL也避免同路径换图后命中旧尺寸缓存。
      if (!/^(data|blob):/i.test(src)) {
        const { fetchBytes } = await import('../services/assetFiles'); signal?.throwIfAborted();
        const { bytes, mime } = await fetchBytes(src, { maxBytes: 256 * 1024 * 1024, assertCurrent: () => signal?.throwIfAborted() }); signal?.throwIfAborted();
        src = objectUrl = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime }));
      }
      const size = await imageDims(src); signal?.throwIfAborted();
      if (!size || !Number.isSafeInteger(size.w) || !Number.isSafeInteger(size.h) || size.w < 1 || size.h < 1) throw Error('放大规划无法读取源图尺寸');
      return [id, { w: size.w, h: size.h }] as const;
    } finally { if (objectUrl) URL.revokeObjectURL(objectUrl); }
  }));
  signal?.throwIfAborted(); return Object.fromEntries(entries);
}

/** 规划只读取本次派生步骤真正引用的图片，不扫描全部画布或改变原图。 */
export async function agentDerivedPlanImageSizes(tasks: readonly AgentTaskDraft[], readImages: (nodeId: string) => string[], signal?: AbortSignal, sourceNodeIds: Readonly<Record<string, string>> = {}): Promise<Record<string, { w: number; h: number }>> {
  const ids = tasks.filter(t => getAgentDerivedCapability(t.kind)?.source.needsDimensions && getAgentDerivedCapability(t.kind)?.source.media === 'image').flatMap(t => [...t.inputs, ...(t.dependsOn ?? []).filter(id => Object.prototype.hasOwnProperty.call(sourceNodeIds, id))]);
  return agentPlanSourceImageSizes(ids, id => readImages(sourceNodeIds[id] ?? id), signal);
}
