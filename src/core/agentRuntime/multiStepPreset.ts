import { buildAgentCreativePreset } from './derivedCapabilities/creativePreset';
import type { ImageEditExecutionResult } from './derivedCapabilities/types';

type Output = ImageEditExecutionResult['outputs'][number];
export type AgentCreativePresetPorts = {
  family?: string; signal?: AbortSignal; assertCurrent?: () => void;
  prepareImageGen?: (data: Record<string, unknown>) => Promise<string>;
  /** 主执行层在此沿原生图单步、预算和图片请求记录提交，不允许本模块直连模型。 */
  generate: (data: Record<string, unknown>, childNodeId?: string) => Promise<{ status: 'done' | 'failed' | 'unknown' | 'blocked'; outputs: string[]; error?: string; nodeId?: string }>;
  split?: (source: string, rows: number, cols: number) => Promise<Output[]>;
  inspect?: (source: string) => Promise<{ w: number; h: number } | null | undefined>;
};
export type AgentCreativePresetFacts = {
  presetId: string; gridPresetId?: string; expectedCount: number; actualCount: number; childNodeId: string;
  prompt: string; generatedSource: string; templateMatched?: boolean; countPassed?: boolean; geometryFacts?: Record<string, unknown>;
};
function failed(message: string, status: 'failed' | 'blocked' | 'unknown' = 'failed'): Error {
  return Object.assign(Error(message), { agentMultiStatus: status, knownContentFailure: status === 'failed' });
}

/** 模板只组织已有生图与切图步骤，不持有网络或重试权限。 */
export async function runAgentCreativePreset(data: Record<string, unknown>, ports: AgentCreativePresetPorts): Promise<ImageEditExecutionResult> {
  const check = () => { ports.signal?.throwIfAborted(); ports.assertCurrent?.(); };
  const plan = buildAgentCreativePreset(data, ports.family); check();
  const child = await ports.prepareImageGen?.(structuredClone(plan.imageData)); check();
  const generated = await ports.generate(structuredClone(plan.imageData), child); check();
  if (generated.status !== 'done') throw failed(generated.error ?? (generated.status === 'unknown' ? '已提交的模板图片结果待核对，不会自动重投' : '模板图片未生成，已停止后续处理'), generated.status);
  if (generated.outputs.length !== 1 || typeof generated.outputs[0] !== 'string' || !generated.outputs[0]) throw failed('创意模板每次须生成一张完整图片，实际结果数量无效');
  const source = generated.outputs[0], childNodeId = generated.nodeId ?? child;
  if (!childNodeId) throw failed('模板下游生成节点未保存，请检查画布中的生成结果');
  const inspect = ports.inspect ?? (async (src: string) => (await import('../imageInfo')).imageDims(src));
  const dimensions = await inspect(source); check();
  if (!dimensions || !Number.isSafeInteger(dimensions.w) || !Number.isSafeInteger(dimensions.h) || dimensions.w < 1 || dimensions.h < 1) throw failed('模板生成图片无法读取实际像素尺寸');
  let outputs: Output[];
  if (plan.expectedCount === 1) outputs = [{ src: source, ...dimensions }];
  else {
    outputs = ports.split ? await ports.split(source, plan.rows, plan.cols)
      : (await (await import('./derivedImageGeometry')).runAgentImageGeometry(source, { operation: 'gridSplit', rows: plan.rows, cols: plan.cols }, ports.signal, undefined, check)).outputs;
    check();
    if (outputs.length !== plan.expectedCount || outputs.some(output => !output.src || !Number.isSafeInteger(output.w) || !Number.isSafeInteger(output.h) || output.w < 1 || output.h < 1)) throw failed(`模板要求切出${plan.expectedCount}张图片，实际切片不完整或没有像素`);
  }
  const facts: AgentCreativePresetFacts = { presetId: plan.presetId, ...(plan.gridPresetId ? { gridPresetId: plan.gridPresetId } : {}), expectedCount: plan.expectedCount, actualCount: outputs.length, childNodeId, prompt: String(plan.imageData.prompt), generatedSource: source };
  check();
  const report = `Agent 模板 · ${outputs.length}张`;
  return { outputs, facts, report, reportDetail: `已在源图下游建立生图节点，使用「${plan.label}」原模板提示词${plan.gridPresetId ? `，按${plan.gridPresetId}的阅读顺序免费切分为${outputs.length}张` : '，生成一张图片'}。原图和生成整图保留。` };
}

/** 从保存的整图与每张切片重读像素；不采信执行阶段宣称的尺寸或通过标记。 */
export async function inspectAgentCreativePreset(outputs: Output[], data: Record<string, unknown>, saved: Record<string, unknown> | undefined, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const plan = buildAgentCreativePreset(data), persisted = saved as Partial<AgentCreativePresetFacts> | undefined;
  const templateMatched = persisted?.presetId === plan.presetId && persisted.gridPresetId === plan.gridPresetId && persisted.expectedCount === plan.expectedCount && persisted.prompt === plan.imageData.prompt && typeof persisted.childNodeId === 'string' && !!persisted.childNodeId;
  let geometryFacts: Record<string, unknown> = { countPassed: false, outputs: outputs.map(() => ({ dimensionsPassed: false, pixelsEqual: false })) };
  signal?.throwIfAborted();
  if (typeof persisted?.generatedSource === 'string' && persisted.generatedSource) geometryFacts = await (await import('./derivedImageGeometry')).inspectAgentImageGeometry(persisted.generatedSource, outputs, { operation: 'gridSplit', rows: plan.rows, cols: plan.cols }, signal);
  signal?.throwIfAborted();
  return { presetId: persisted?.presetId, gridPresetId: persisted?.gridPresetId, expectedCount: plan.expectedCount, actualCount: outputs.length, templateMatched,
    countPassed: outputs.length === plan.expectedCount && geometryFacts.countPassed === true, geometryFacts };
}
