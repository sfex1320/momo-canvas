/** 生成栏只提供适配器确实会发送的档位；服务商实际输出仍以结果核验为准。 */
import type { CustomProtocol, ImageGenData, ModelCard } from './types';
import { grsaiGptRoute, imageFamily, imageGenerationSupport, imageQualityNotice } from './modelMeta';
import { submitTemplateUses } from './protocolTemplate';
import { imageTierToParams, TIER_LABEL, type GenTierIntent } from './tierMap';

export function imageTierControl(input: ModelCard | undefined, protocols: CustomProtocol[], aspect?: string) {
  const hidden = (notice: string) => ({ tiers: [] as { intent: GenTierIntent; label: string; description: string; patch: Record<string, unknown> }[], notice });
  if (!input) return hidden('选择模型后显示可用档位');
  const card = grsaiGptRoute(input);
  if (card.protocol === 'codex') return hidden('Codex 会员通道不接收质量档位');
  const family = imageFamily(card);
  const proto = protocols.find(p => `custom:${p.id}` === card.protocol);
  const custom = card.protocol.startsWith('custom:');
  const field = family === 'gpt' ? 'quality' : family === 'banana' ? 'resolution' : 'size';
  const support = imageGenerationSupport(card, protocols);
  if (custom && (field === 'quality' ? imageQualityNotice(card, protocols) : field === 'resolution' ? !support.resolution : !support.size)) {
    return hidden(field === 'quality' ? '此通道不接收质量参数，按所选型号生成' : '此通道未接入像素档位，请使用模型默认规格');
  }
  if (family === 'banana' && card.protocol !== 'gemini' && (!custom || proto && submitTemplateUses(proto, ['resolution']) === false) && (!aspect || aspect === 'auto')) {
    return hidden('选择明确比例后可使用像素档位');
  }
  const tiers = (['draft', 'standard', 'refine'] as GenTierIntent[]).map(intent => {
    const patch = imageTierToParams(intent, family, aspect);
    const detail = field === 'quality' ? `质量${intent === 'draft' ? '低' : intent === 'standard' ? '中' : '高'}`
      : field === 'resolution' ? String(patch.resolution) : patch.width && patch.height ? `${patch.width}×${patch.height}` : `${patch.resolution} · 跟随首图`;
    return { intent, patch, label: `${TIER_LABEL[intent]} · ${detail}`, description: `${detail}；${field === 'quality' ? '只调整生成质量，不改变像素尺寸' : '只调整请求像素规格'}；不改变张数或并发，实际输出以服务商结果为准` };
  });
  return { tiers, notice: '' };
}

/** 旧偏好、历史回填和切换默认模型后，在空闲时修正节点，执行器仍保留最后防线。 */
export function imageMultiplicityPatch(card: ModelCard | undefined, data: Pick<ImageGenData, 'count' | 'parallel'>): Partial<ImageGenData> {
  return card?.protocol === 'codex' && (data.count !== 1 || data.parallel !== 1) ? { count: 1, parallel: 1 } : {};
}
