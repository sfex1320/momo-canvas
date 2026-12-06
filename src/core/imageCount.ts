import type { CustomProtocol, ModelCard } from './types';
import { familyMaxCount, grsaiGptRoute, imageFamily } from './modelMeta';

/** 沿原家族/适配器的请求构造边界；不是供应商型号已实测支持的承诺。 */
export const AGENT_IMAGE_MAX_COUNT = 10;
export function imageCountCapability(source: ModelCard, proto?: CustomProtocol) {
  const card = grsaiGptRoute(source), family = Math.min(AGENT_IMAGE_MAX_COUNT, familyMaxCount(imageFamily(card)));
  const result = (max: number, reason: string, requests: 'batch' | 'per-image' = 'batch') => ({ min: 1, max, requests, evidence: 'request-builder' as const, reason });
  if (import.meta.env?.DEV && card.protocol === 'mock') return result(AGENT_IMAGE_MAX_COUNT, '本地样图一次按请求数量生成，无模型请求');
  if (card.protocol === 'codex') return result(1, '原Codex图片通道仅单张，不能拆成多次会员请求');
  if (card.protocol === 'gemini') return result(4, '原Gemini适配器最多四笔串行POST，每笔先保存图库回执', 'per-image');
  if (card.protocol === 'openai') return result(family, '原OpenAI图片请求在单POST的n字段消费数量；实际返回仍需核对');
  if (card.protocol.startsWith('custom:')) {
    if (!proto || proto.id !== card.protocol.slice(7) || proto.role && proto.role !== 'image' || (proto.submit.method ?? (proto.submit.body ? 'POST' : 'GET')) !== 'POST' || !/"n"\s*:\s*\{\{n\}\}(?=\s*[,}])/u.test(proto.submit.body ?? '')) return result(1, '原预设缺可核定的图片n提交字段，不接受多张');
    if (proto.taskIdPath?.includes('[]')) {
      const poll = proto.poll, sentBody = poll && (poll.method ?? (poll.body ? 'POST' : 'GET')) !== 'GET' ? poll.body ?? '' : '';
      if (!poll || !(poll.url.split('#')[0] + sentBody).includes('{{taskId}}')) return result(1, '原多任务预设缺逐任务ID查询入口，不接受多张');
    }
    return result(family, '原预设同一POST消费n，完整任务集合先保存再逐项收录，实际返回仍需核对');
  }
  return result(1, '此图片协议尚无多张请求构造证据');
}
export function requireImageCount(card: ModelCard, value: unknown, proto?: CustomProtocol): number {
  const count = value === undefined ? 1 : value;
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1 || count > AGENT_IMAGE_MAX_COUNT) throw Error('图片数量必须为1–10的整数，不静默截断');
  const capability = imageCountCapability(card, proto);
  if (count > capability.max) throw Error(`图片数量${count}超出本通道本地上限${capability.max}：${capability.reason}；不截断、不换模型`);
  return count;
}
