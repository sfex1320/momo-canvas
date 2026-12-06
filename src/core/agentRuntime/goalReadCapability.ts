import type { ExecOutcome } from '../capability';
import { agentTaskSchemaVariants } from './capabilityDemand';
import { AGENT_IMAGE_GENERATION_RULES } from './imageGenerationRules';

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export const agentGoalReadCapabilityInputSchema = { type: 'object', additionalProperties: false, required: ['kind'], properties: { kind: { type: 'string', minLength: 1, maxLength: 128, description: '当前索引中的任务种类或工具ID' } } };
/** 只能读取调用方本次实际允许的完整目录；不查询外部服务、不改变任务或授权。 */
export function readAgentCapability(args: Record<string, unknown>, schema: Record<string, unknown>, catalog: ReadonlyArray<{ id: string }>, descriptions: Record<string, unknown>): ExecOutcome {
  if (!object(args) || Object.keys(args).some(k => k !== 'kind') || typeof args.kind !== 'string' || !args.kind.trim() || args.kind.length > 128) return { kind: 'error', phase: 'validate', error: '能力说明读取参数无效，请仅填写 kind（任务种类或工具ID）' };
  const kind = args.kind, variants = agentTaskSchemaVariants(schema).filter(v => object(v.properties) && object(v.properties.kind) && v.properties.kind.const === kind);
  if (variants.length) {
    const properties = schema.properties as Record<string, unknown>, tasks = properties.tasks as Record<string, unknown>;
    const data = { kind, taskSchema: { ...schema, properties: { ...properties, tasks: { ...tasks, items: { anyOf: variants } } } }, ...(kind === 'imageGen' ? { imageGenerationRules: AGENT_IMAGE_GENERATION_RULES } : {}), ...(Object.prototype.hasOwnProperty.call(descriptions, kind) ? { derivedTaskKind: descriptions[kind] } : {}) };
    return { kind: 'done', data, text: JSON.stringify(data) };
  }
  const tool = catalog.find(t => t.id === kind);
  if (!tool) return { kind: 'error', phase: 'validate', error: '该能力不在本目标当前允许目录中，请使用索引列出的种类或工具ID' };
  const data = { kind, capability: tool };
  return { kind: 'done', data, text: JSON.stringify(data) };
}
