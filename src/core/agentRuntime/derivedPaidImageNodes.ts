import type { ModelCard } from '../types';
import type { AgentPaidImageNodeFacts, AgentPaidImageNodeKind } from './derivedCapabilities/paidImageNodes';
import { loadImage } from '../imagePixels';
import { resolveImageSize } from '../imageAutoSize';
import { grsaiGptRoute, imageFamily, nearestAspect, normalizeGptImageSize } from '../modelMeta';

/** 与原绘画入口的自动尺寸相同；不把仅支持比例的协议伪称为精确像素请求。 */
export function agentPaidImageNodeTarget(card: ModelCard, source: { w: number; h: number }): Pick<AgentPaidImageNodeFacts['outputs'][number], 'dimensionMode' | 'expectedWidth' | 'expectedHeight' | 'expectedAspect' | 'expectedMinLongEdge'> {
  const routed = grsaiGptRoute(card), size = resolveImageSize(routed, { size: 'auto' }, source, true);
  if (routed.protocol === 'gemini') return { dimensionMode: 'aspect', expectedAspect: size.aspect, expectedMinLongEdge: 1024 };
  // 自定义模板可能没有size占位符；缺实际模板证明时不能声称宽高已发送。
  if (routed.protocol.startsWith('custom:')) return { dimensionMode: 'unverified' };
  const match = /^(\d+)x(\d+)$/u.exec(size.size ?? '');
  if (!match) return { dimensionMode: 'unverified' };
  let w = Number(match[1]), h = Number(match[2]);
  if (routed.protocol !== 'codex' && imageFamily(routed) === 'gpt') ({ w, h } = normalizeGptImageSize(w, h));
  return { dimensionMode: 'exact', expectedWidth: w, expectedHeight: h };
}
/** 重读原图与全部实际文件；调用方传入冻结且核验有效的绘画模型。 */
export async function inspectAgentPaidImageNode(kind: AgentPaidImageNodeKind, source: string, outputs: Array<{ src: string; w: number; h: number }>, _data: Record<string, unknown>, card: ModelCard, signal?: AbortSignal): Promise<AgentPaidImageNodeFacts> {
  signal?.throwIfAborted();
  if (kind !== 'relight' && kind !== 'multiAngle') throw Error('当前任务不是打光或多角度图片');
  const original = await loadImage(source); signal?.throwIfAborted();
  const sourceSize = { w: original.naturalWidth, h: original.naturalHeight };
  if (![sourceSize.w, sourceSize.h].every(value => Number.isSafeInteger(value) && value > 0)) throw Error('无法读取原图真实尺寸');
  const target = agentPaidImageNodeTarget(card, sourceSize);
  const facts: AgentPaidImageNodeFacts = { sourceWidth: sourceSize.w, sourceHeight: sourceSize.h, expectedCount: 1, actualCount: outputs.length, countPassed: outputs.length === 1, outputs: [], productionReady: false };
  for (const output of outputs) {
    signal?.throwIfAborted();
    try {
      const image = await loadImage(output.src); signal?.throwIfAborted();
      const width = image.naturalWidth, height = image.naturalHeight, valid = [width, height].every(value => Number.isSafeInteger(value) && value > 0);
      const dimensionsPassed = valid && (target.dimensionMode === 'exact' ? width === target.expectedWidth && height === target.expectedHeight : target.dimensionMode === 'aspect' && typeof target.expectedAspect === 'string' && nearestAspect(width / height) === target.expectedAspect && typeof target.expectedMinLongEdge === 'number' && Math.max(width, height) >= target.expectedMinLongEdge);
      facts.outputs.push({ ...target, width, height, dimensionsPassed });
    } catch { signal?.throwIfAborted(); facts.outputs.push({ ...target, dimensionsPassed: false }); }
  }
  facts.productionReady = facts.countPassed && facts.outputs.every(row => row.dimensionsPassed);
  return facts;
}
