/** MOMO_DEV_MOCK_PROVIDER：仅由 DEV 分支加载，本机开发偏好不属于 Settings。 */
import type { ProviderCard } from '../types';

export type MockFailureMode = 'none' | 'always' | 'first' | 'timeout' | 'random';
export type MockPreferences = { enabled: boolean; delaySeconds: number; failureMode: MockFailureMode; seed: number };
const key = 'momo.dev.mock-provider';
const defaults: MockPreferences = { enabled: false, delaySeconds: 2, failureMode: 'none', seed: 1 };
const modes: MockFailureMode[] = ['none', 'always', 'first', 'timeout', 'random'];
function normalize(value: Partial<MockPreferences>): MockPreferences {
  return { enabled: value.enabled === true,
    delaySeconds: typeof value.delaySeconds === 'number' && Number.isFinite(value.delaySeconds) ? Math.max(0, Math.min(30, value.delaySeconds)) : 2,
    failureMode: modes.includes(value.failureMode!) ? value.failureMode! : 'none',
    seed: typeof value.seed === 'number' && Number.isFinite(value.seed) ? Math.trunc(value.seed) >>> 0 : 1 };
}
let preferences = defaults;
try { preferences = normalize(JSON.parse(localStorage.getItem(key) ?? '{}')); } catch { /* 不可用或损坏的开发偏好采用关闭状态。 */ }
const listeners = new Set<() => void>();
export function getMockPreferences(): MockPreferences { return preferences; }
export function subscribeMockPreferences(listener: () => void): () => void { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function updateMockPreferences(patch: Partial<MockPreferences>): void {
  preferences = normalize({ ...preferences, ...patch });
  try { localStorage.setItem(key, JSON.stringify(preferences)); } catch { /* 隐私模式仍允许本次会话使用。 */ }
  listeners.forEach(listener => listener());
}
export function getMockProviderCard(): ProviderCard {
  return { id: 'momo-test', name: '测试服务商 · 不计费', baseUrl: '', apiKey: '',
    models: { image: { protocol: 'mock', models: ['测试生图', '测试生图（透明）'] }, video: { protocol: 'mock', models: ['测试视频'] } } };
}
