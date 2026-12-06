import type { ProviderCard } from './types';

/** 「服务商 + 模型」复合键（节点选择 / 角色默认 都用它） */
export function modelKey(providerId: string, model: string) {
  return `${providerId}::${model}`;
}

export function splitModelKey(key?: string): { pid?: string; model?: string } {
  if (!key) return {};
  const i = key.indexOf("::");
  if (i < 0) return { pid: key }; // 旧数据：只有服务商 id
  return { pid: key.slice(0, i), model: key.slice(i + 2) };
}

/** 明确型号只在本角色精确匹配；重名时可采用入口传入的助手默认，不读取 store。 */
export function resolveAssistantModelKey(role: 'image' | 'video', requested: string, providers: readonly ProviderCard[], options?: { defaultKey?: string; onDefault?: () => void }): string {
  const name = requested.trim(), label = role === 'image' ? '绘画' : '视频';
  const normalizeProvider = (value: string) => value.replace(/\s/gu, '').toLowerCase();
  const candidates = new Map<string, { provider: ProviderCard; model: string }>();
  for (const provider of providers) for (const model of provider.models[role]?.models ?? []) candidates.set(modelKey(provider.id, model), { provider, model });
  // 已保存的真实复合键优先，避免某家名称恰好与另一家的内部 ID 相同。
  if (candidates.has(name)) return name;
  const bare = [...candidates].filter(([, row]) => row.model.trim().toLowerCase() === name.toLowerCase());
  const separator = name.indexOf('::');
  const matches = bare.length ? bare : [...candidates].filter(([, { provider, model }]) => {
    if (separator >= 0) {
      const owner = name.slice(0, separator).trim();
      return (owner === provider.id || normalizeProvider(owner) === normalizeProvider(provider.name)) && name.slice(separator + 2).trim().toLowerCase() === model.trim().toLowerCase();
    }
    const suffix = model.trim();
    if (!name.toLowerCase().endsWith(suffix.toLowerCase())) return false;
    const owner = name.slice(0, -suffix.length);
    if (!/(?:\s|·|的)$/u.test(owner)) return false;
    return [owner.trim(), owner.trim().replace(/[·的]$/u, '').trim()].some(value => normalizeProvider(value) === normalizeProvider(provider.name));
  });
  if (!matches.length) throw Error(`没有找到名为 ${name} 的${label}模型，请在设置中核对型号`);
  if (matches.length > 1) {
    if (bare.length && options?.defaultKey && matches.some(([key]) => key === options.defaultKey)) { options.onDefault?.(); return options.defaultKey; }
    const owners = [...new Set(matches.map(([, row]) => row.provider.name))];
    throw Error(`本机有多家提供 ${name}：${owners.join('、')}。请说明用哪一家，例如「用 ${owners[0]} 的」。`);
  }
  return matches[0][0];
}
