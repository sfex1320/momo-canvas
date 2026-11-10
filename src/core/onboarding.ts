import type { ModelsCfg, ProviderCard, Settings } from './types';
import { modelKey, splitModelKey } from './modelKeys';

export type OnboardingUsage = Record<string, { calls: number; fails: number }>;
export type ServiceCheck = {
  state: 'ready' | 'missing' | 'signed-out' | 'desktop' | 'offline' | 'error';
  label: string;
  reason: string;
};
type CodexAccount = { account: { type?: string } };

/** 加载与导入共用迁移；失败调用不视为已成功使用，已跳过的选择原样保留。 */
export function normalizeOnboarding(raw: Settings['onboarding'], providers: readonly ProviderCard[], usage: OnboardingUsage = {}, now = Date.now()): NonNullable<Settings['onboarding']> {
  const doneAt = typeof raw?.doneAt === 'number' && Number.isFinite(raw.doneAt) && raw.doneAt > 0 ? raw.doneAt : undefined;
  const skipped = typeof raw?.skipped === 'boolean' ? raw.skipped : undefined;
  const current = { version: 1 as const, ...(doneAt ? { doneAt } : {}), ...(skipped !== undefined ? { skipped } : {}) };
  if (doneAt || skipped) return current;
  const configured = providers.some(p => p.id !== 'codex-membership' && Object.values(p.models).some(slot => slot.protocol !== 'codex' && slot.models.length > 0));
  const usedCodex = Object.entries(usage).some(([key, row]) => key.split('|')[1] === 'codex-membership' && row?.calls > (row.fails ?? 0));
  return configured || usedCodex ? { ...current, doneAt: now } : current;
}

export const needsOnboarding = (value: Settings['onboarding']) => !value?.doneAt && !value?.skipped;

/** 只在桌面版首次启动时自动弹出：浏览器预览用于开发、测试与演示，Codex 本来不可用，
 *  自动弹窗会挡住所有从空存储起步的界面测试；浏览器里仍可从「设置 → 关于与更新」或报错提示打开。 */
export const autoOpenOnboarding = (desktop: boolean, value: Settings['onboarding']) => desktop && needsOnboarding(value);

/** 只列出实际配置了对话或绘画模型的其他服务商，保持用户排序。 */
export function onboardingProviders(providers: readonly ProviderCard[]): ProviderCard[] {
  return providers.filter(p => p.id !== 'codex-membership' && (['chat', 'image'] as const).some(role => p.models[role]?.protocol !== 'codex' && p.models[role]?.models.length));
}

/** 一次写入两种默认；未配置的用途与其他默认值保留，Codex 原默认恢复记录沿用既有语义。 */
export function onboardingModels(models: ModelsCfg, providerId: string): ModelsCfg | null {
  const codex = providerId === 'codex-membership';
  const provider = onboardingProviders(models.providers).find(p => p.id === providerId);
  if (!codex && !provider) return null;
  const defaults = { ...models.defaults }, restoreDefaults = { ...models.restoreDefaults };
  for (const role of ['chat', 'image'] as const) {
    if (codex) {
      if (defaults[role] && splitModelKey(defaults[role]).pid !== 'codex-membership') restoreDefaults[role] = defaults[role];
      defaults[role] = modelKey('codex-membership', role === 'chat' ? 'codex-chat' : 'codex-image');
    } else {
      const slot = provider!.models[role];
      if (!slot?.models.length || slot.protocol === 'codex') continue;
      defaults[role] = modelKey(provider!.id, slot.models[0]);
      delete restoreDefaults[role];
    }
  }
  return { ...models, defaults, restoreDefaults };
}

export function codexAvailability(desktop: boolean, status?: CodexAccount, error?: unknown): ServiceCheck {
  if (!desktop) return { state: 'desktop', label: '需要桌面版', reason: '请在 MOMO 桌面版连接本机 Codex。' };
  if (error !== undefined) {
    const message = error instanceof Error ? error.message : String(error);
    if (/未找到 Codex|请选择有效的 codex\.exe|not found|ENOENT/i.test(message)) return { state: 'missing', label: '未安装', reason: '未找到本机 Codex，请先安装 Codex 桌面端或 CLI。' };
    if (/登录|unauthenticated|unauthorized|not authenticated/i.test(message)) return { state: 'signed-out', label: '未登录', reason: '请先在 Codex 中使用 ChatGPT 账号登录。' };
    return { state: 'error', label: '检测失败', reason: message.slice(0, 160) || '无法读取 Codex 状态，请到设置检查连接。' };
  }
  return status?.account?.type === 'chatgpt'
    ? { state: 'ready', label: '可用', reason: '已连接本机 Codex 的 ChatGPT 会员。' }
    : { state: 'signed-out', label: '未登录', reason: '请先在 Codex 中使用 ChatGPT 账号登录。' };
}

/** 两项只读检查并行；浏览器绝不调用桌面 Codex 接口，单项失败不遮住另一项结果。 */
export async function detectOnboardingServices(desktop: boolean, readCodex: () => Promise<CodexAccount>, testComfy: () => Promise<{ ok: boolean; err?: string }>): Promise<{ codex: ServiceCheck; comfy: ServiceCheck }> {
  const [codex, comfy] = await Promise.all([
    desktop ? readCodex().then(status => codexAvailability(true, status), error => codexAvailability(true, undefined, error)) : Promise.resolve(codexAvailability(false)),
    testComfy().then(result => result.ok
      ? { state: 'ready' as const, label: '在线', reason: '已连接 ComfyUI，可使用本机工作流。' }
      : { state: 'offline' as const, label: '离线', reason: '未连接到 ComfyUI；需要时请先自行启动。' }, () => ({ state: 'offline' as const, label: '离线', reason: '未连接到 ComfyUI；需要时请先自行启动。' })),
  ]);
  return { codex, comfy };
}

/** 匹配现有模型解析/桥接错误，保留错误文案；普通生成、额度、蒙版错误不加配置动作。 */
export function isOnboardingError(message: string): boolean {
  return /还没有可用的[^\n：]+：请到「设置 → 模型配置」添加服务商并配置模型|无可用模型|未找到 Codex|请选择有效的 codex\.exe|请先在 Codex[^\n。；]*登录|Codex[^\n。；]*(?:需要 MOMO 桌面端|启动失败|后台进程已退出|未登录|未安装|不可用)/i.test(message);
}
