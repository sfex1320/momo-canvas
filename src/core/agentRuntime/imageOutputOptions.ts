import type { ImageGenData, ModelCard } from '../types';
import { gptImage26Features, gptMarkupSupport, grsaiGptRoute, transparentBackgroundSupport } from '../modelMeta';
import { gptImageOutputOptions, validateGptImageOutputRequest } from '../gptImageOptions';

/** 规划、增量与本机 MCP 共用；这些字段最终由原生生图节点执行。 */
const fields = {
  background: { type: 'string', enum: ['transparent'] },
  outputFormat: { type: 'string', enum: ['png', 'gif', 'svg'] },
  gifFrameCount: { type: 'integer', minimum: 2, maximum: 16 },
  gifFrameMs: { type: 'number', minimum: 20, maximum: 2000 },
  gifSize: { type: 'string', enum: ['auto', 'inherit'] },
  complexity: { type: 'string', enum: ['low', 'medium', 'high'] },
  svgModel: { type: 'string', maxLength: 100 },
  svgReasoning: { type: 'string', enum: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] },
} as const satisfies Partial<Record<keyof ImageGenData, unknown>>;
export const AGENT_IMAGE_OUTPUT_FIELDS = Object.keys(fields) as Array<keyof typeof fields>;
type FieldSchema = { type: string; enum?: readonly string[]; minimum?: number; maximum?: number; maxLength?: number };
export function agentImageOutputFieldSchema(field: string): FieldSchema | undefined {
  return Object.prototype.hasOwnProperty.call(fields, field) ? fields[field as keyof typeof fields] : undefined;
}

export type AgentImageFeatures = { transparent?: true; gif?: true; svg?: true; complexity?: true; markup?: true };
export function agentImageFeatures(card: ModelCard): AgentImageFeatures {
  const routed = grsaiGptRoute(card), features = gptImage26Features(routed);
  return { ...(transparentBackgroundSupport(routed).supported ? { transparent: true as const } : {}),
    ...(features.gif ? { gif: true as const } : {}), ...(features.svg ? { svg: true as const } : {}),
    ...(features.complexity ? { complexity: true as const } : {}), ...(gptMarkupSupport(routed).supported ? { markup: true as const } : {}) };
}

/** 单字段规则来自解码 schema；组合规则复用实际请求校验，不靠提示词兜底。 */
export function validateAgentImageOutputData(data: Record<string, unknown>, hasImageInput = false): void {
  for (const field of AGENT_IMAGE_OUTPUT_FIELDS) {
    const value = data[field], schema: FieldSchema = fields[field];
    if (value === undefined) continue;
    if (schema.type === 'string' ? typeof value !== 'string' || schema.enum && !schema.enum.includes(value) || schema.maxLength !== undefined && value.length > schema.maxLength
      : typeof value !== 'number' || !Number.isFinite(value) || schema.type === 'integer' && !Number.isInteger(value) || value < schema.minimum! || value > schema.maximum!) {
      const allowed = schema.enum?.join('/') ?? (schema.maxLength !== undefined ? `最多 ${schema.maxLength} 字符` : `${schema.minimum}–${schema.maximum}${schema.type === 'integer' ? ' 的整数' : ''}`);
      throw Error(`生图参数 ${field} 无效，须为${allowed}`);
    }
  }
  validateGptImageOutputRequest({ ...data, n: Number(data.count ?? 1), ...(hasImageInput ? { refImages: ['上游图片'] } : {}) } as Partial<ImageGenData> & { n: number; refImages?: string[] });
}

type ImageTask = { id?: string; goal?: string; data: Record<string, unknown> };
/** 只校验已经解析的最终模型；Agent 不能沿用手动节点的静默参数过滤。 */
export function validateAgentImageOutputModel(task: ImageTask, card: ModelCard, available: Array<{ key: string; card: ModelCard }>, hasImageInput = false): void {
  const label = `任务 ${task.id ?? task.goal ?? '生图'}（模型 ${card.name} · ${card.model}）`, routed = grsaiGptRoute(card);
  try { validateAgentImageOutputData(task.data); } catch (error) { throw Error(`${label}：${error instanceof Error ? error.message : String(error)}`); }
  const features = agentImageFeatures(card);
  const requireFeature = (feature: keyof AgentImageFeatures, capability: string, reason?: string) => {
    if (features[feature]) return;
    const keys = available.filter(row => agentImageFeatures(row.card)[feature]).map(row => row.key);
    throw Error(`${label}不支持${capability}${reason ? `：${reason}` : ''}；${keys.length ? `支持${capability}的可用模型键：${keys.join('、')}` : `当前没有可用的支持${capability}的模型`}`);
  };
  const data = task.data, gpt = gptImage26Features(routed);
  if (data.background === 'transparent') requireFeature('transparent', '透明背景', transparentBackgroundSupport(routed).reason);
  if (data.outputFormat === 'gif' || ['gifFrameCount', 'gifFrameMs', 'gifSize'].some(field => data[field] !== undefined)) requireFeature('gif', '动图', gpt.reason);
  if (data.outputFormat === 'svg' || data.svgModel !== undefined || data.svgReasoning !== undefined) requireFeature('svg', 'SVG 矢量图', gpt.reason);
  if (data.complexity !== undefined) requireFeature('complexity', '画面复杂度设置', gpt.reason);
  try { gptImageOutputOptions(routed, { ...data, n: Number(data.count ?? 1), ...(hasImageInput ? { refImages: ['上游图片'] } : {}) } as Partial<ImageGenData> & { n: number; refImages?: string[] }); }
  catch (error) { throw Error(`${label}：${error instanceof Error ? error.message : String(error)}`); }
}
