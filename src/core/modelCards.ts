import type {LocalGgufModel, ModelCard, ModelRole, ProviderCard} from './types';
import {grsaiGptRoute} from './modelMeta';

/** 服务商卡片 + 角色（+ 指定模型，缺省取该槽第一个）→ 扁平化模型配置（服务层消费） */
export function flattenModelCard(p: ProviderCard, role: ModelRole, model?: string, localModels: readonly LocalGgufModel[] = []): ModelCard | null {
  const slot = p.models[role];
  if (!slot?.models.length) return null;
  const card: ModelCard = {
    id: p.id,
    role,
    name: p.name,
    protocol: slot.protocol,
    baseUrl: p.baseUrl,
    apiKey: p.apiKey,
    model: model && slot.models.includes(model) ? model : slot.models[0],
  };
  if (role === "chat") {
    // 与实际选中的模型一同传递，元数据层不回读设置或本地注册表。
    const vision = slot.visionOverrides?.[card.model] ??
      (card.protocol === "llamacpp" || p.id.startsWith("local-gguf")
        ? localModels.find(m => m.name === card.model)?.capabilities?.vision : undefined);
    if (typeof vision === "boolean") card.visionOverride = vision;
  }
  return role === "image" ? grsaiGptRoute(card) : card;
}

