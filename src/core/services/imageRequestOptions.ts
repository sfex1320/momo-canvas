/** 实际图片HTTP参数的安全摘要；只收固定参数，不保存正文、媒体、地址或凭据。 */
import type { AgentImageSentParameters } from '../types';

const fields = ['model', 'n', 'size', 'quality', 'background', 'output_format', 'frame_count', 'frame_duration_ms', 'complexity', 'svg'] as const;
const numeric = new Set(['n', 'frame_count', 'frame_duration_ms']);
const plain = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const modelName = (value: unknown, max = 256) => typeof value === 'string' && !!value.trim() && value.length <= max && !/[\u0000-\u001f]|data:|Bearer\s+|\bsk-[A-Za-z0-9_-]{8,}/iu.test(value);
const scalar = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 64 && /^[a-z0-9_.×x-]+$/iu.test(value);
const numberValue = (value: unknown) => typeof value === 'number' ? Number.isFinite(value) && value >= 0 && value <= 10_000_000 : typeof value === 'string' && value.length <= 24 && /^\d+(?:\.\d+)?$/.test(value) && Number(value) <= 10_000_000;
function svgValue(value: unknown): boolean {
  if (!plain(value) || !modelName(value.model, 100) || Object.keys(value).some(key => !['model', 'reasoning'].includes(key))) return false;
  return value.reasoning === undefined || plain(value.reasoning) && Object.keys(value.reasoning).length === 1 && typeof value.reasoning.effort === 'string' && ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].includes(value.reasoning.effort);
}

/** 持久历史也验证同一封闭形状，禁止借参数记录混入正文或凭据。 */
export function isAgentImageSentParameters(value: unknown): value is AgentImageSentParameters {
  if (!plain(value) || !Object.keys(value).length || Object.keys(value).some(key => !fields.includes(key as typeof fields[number]))) return false;
  return Object.entries(value).every(([key, item]) => key === 'svg' ? svgValue(item) : key === 'model' ? modelName(item) : numeric.has(key) ? numberValue(item) : scalar(item)) && JSON.stringify(value).length <= 2048;
}

/** 从适配器最终JSON/FormData读取，缺省未发送的字段不补造；multipart数字保持字符串。 */
export function agentImageSentParameters(body: RequestInit['body']): AgentImageSentParameters | undefined {
  let source: Record<string, unknown>;
  if (typeof body === 'string') {
    try { const value: unknown = JSON.parse(body); if (!plain(value)) return; source = value; } catch { return; }
  } else if (body instanceof FormData) {
    source = {};
    for (const key of fields) {
      const values = body.getAll(key);
      if (values.length !== 1 || typeof values[0] !== 'string') continue;
      if (key === 'svg') { try { source[key] = JSON.parse(values[0]); } catch { /* 无法确认安全形状就不记录。 */ } }
      else source[key] = values[0];
    }
  } else return;
  const out: Record<string, unknown> = {};
  for (const key of fields) if (Object.prototype.hasOwnProperty.call(source, key) && isAgentImageSentParameters({ [key]: source[key] })) out[key] = source[key];
  return Object.keys(out).length ? structuredClone(out) as AgentImageSentParameters : undefined;
}
