/** 旧开发数据的识别与配置清理；样图、偏好和虚拟服务商定义不进入此模块。 */
import type { ModelCard, ProviderCard } from './types';

export const MOCK_PROVIDER_ID = 'momo-test';

export function isMockModelKey(key?: string): boolean {
  return typeof key === 'string' && (key === MOCK_PROVIDER_ID || key.startsWith(MOCK_PROVIDER_ID + '::'));
}

export function isMockCard(card: Pick<ModelCard, 'id' | 'protocol'>): boolean {
  return card.id === MOCK_PROVIDER_ID || card.protocol === 'mock';
}

export function isMockProvider(provider: Pick<ProviderCard, 'id' | 'models'>): boolean {
  return provider.id === MOCK_PROVIDER_ID || Object.values(provider.models ?? {}).some(slot => slot?.protocol === 'mock');
}

const selectionFields = new Set(['modelId', 'imageModelId', 'videoModelId', 'planningModelKey', 'reviewModelId', 'fallbackModel', 'fallbackImage', 'fallbackVideo', 'fallbackAudio']);
const modelRoles = new Set(['chat', 'image', 'video', 'audio', 'asr']);

/** 只清理选择字段与服务商卡片，提示词、节点图片和普通文字保持原样。 */
export function cleanMockSelections<T>(value: T): T {
  const visit = (item: unknown, context = ''): unknown => {
    if (Array.isArray(item)) return item.filter(row => context !== 'providers' || !row || typeof row !== 'object' || !isMockProvider(row as ProviderCard)).map(row => visit(row));
    if (!item || typeof item !== 'object') return item;
    const result: Record<string, unknown> = {};
    for (const [key, field] of Object.entries(item)) {
      const selection = selectionFields.has(key) || (context === 'defaults' || context === 'restoreDefaults') && modelRoles.has(key);
      if (selection && typeof field === 'string' && isMockModelKey(field)) continue;
      result[key] = visit(field, key);
    }
    return result;
  };
  return visit(value) as T;
}
