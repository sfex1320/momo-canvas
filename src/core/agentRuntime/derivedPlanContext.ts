import type { AgentTaskDraft } from '../types';
import { imageDims } from '../imageInfo';

/** 规划只读取本次派生步骤真正引用的图片，不扫描全部画布或改变原图。 */
export async function agentDerivedPlanImageSizes(tasks: readonly AgentTaskDraft[], readImages: (nodeId: string) => string[], signal?: AbortSignal): Promise<Record<string, { w: number; h: number }>> {
  const ids = [...new Set(tasks.filter(t => t.kind === 'enhanceLocal').flatMap(t => t.inputs))];
  const entries = await Promise.all(ids.map(async id => {
    signal?.throwIfAborted(); const images = readImages(id);
    if (images.length !== 1) throw Error('放大规划必须引用唯一实际图片');
    const size = await imageDims(images[0]); signal?.throwIfAborted();
    if (!size) throw Error('放大规划无法读取源图尺寸');
    return [id, size] as const;
  }));
  return Object.fromEntries(entries);
}
