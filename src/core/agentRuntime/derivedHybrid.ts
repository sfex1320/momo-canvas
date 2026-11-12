import type { ImageEditExecutionResult } from './derivedCapabilities/types';
import { hybridOperation } from './derivedCapabilities/hybrid';
import { imageDims } from '../imageInfo';

/** 原runEnhanceLocal已经包含本地像素、enhanceHybrid回评和回退；此端口只提取本轮真实结果。 */
export type AgentHybridNativeOutput = { src: string; w: number; h: number; productionReady?: boolean; qualityGate?: string; hybridUsedLocal?: boolean; report?: string; reportDetail?: string };
export type AgentHybridPorts = { userText: string; native?: () => Promise<AgentHybridNativeOutput> };

export async function inspectAgentHybrid(source: string, output: string, _data: Record<string, unknown>, savedFacts?: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>> {
  signal?.throwIfAborted();
  const [input, actual] = await Promise.all([imageDims(source), imageDims(output)]); signal?.throwIfAborted();
  return { ...savedFacts, width: actual?.w, height: actual?.h, sourceWidth: input?.w, sourceHeight: input?.h };
}

/** 无授权或无原生执行端口时阻断，不另外创建任务、不重跑或改换处理方式。 */
export async function runAgentHybrid(source: string, data: Record<string, unknown>, signal: AbortSignal = new AbortController().signal, onProgress: (message: string) => void = () => {}, assertCurrent: () => void = () => {}, ports?: AgentHybridPorts): Promise<ImageEditExecutionResult> {
  hybridOperation.validate(data);
  const check = () => { signal.throwIfAborted(); assertCurrent(); };
  check(); hybridOperation.assertAvailable(data, { userText: ports?.userText });
  if (!ports?.native) throw Object.assign(Error('本机分区放大执行端口不可用，未改用其他方式'), { agentDerivedBlocked: true, codexNotDispatched: true });
  onProgress('Agent 分区放大 · 沿用本地放大与分区回评');
  const native = await ports.native(); check();
  if (!native.src || !Number.isSafeInteger(native.w) || !Number.isSafeInteger(native.h) || native.w <= 0 || native.h <= 0) throw Error('本机分区放大未返回本轮有效图片，保留状态待检查');
  const saved: Record<string, unknown> = { productionReady: native.productionReady, qualityGate: native.qualityGate, hybridUsedLocal: native.hybridUsedLocal, report: native.report, reportDetail: native.reportDetail };
  const facts = await inspectAgentHybrid(source, native.src, data, saved, signal); check();
  const checks = hybridOperation.outputChecks(data, { width: facts.width as number | undefined, height: facts.height as number | undefined, sourceWidth: facts.sourceWidth as number | undefined, sourceHeight: facts.sourceHeight as number | undefined, hybridFacts: facts });
  const fallback = native.hybridUsedLocal === true || /已改用本地|已回退/u.test(String(native.report ?? '') + '\n' + String(native.reportDetail ?? ''));
  const report = fallback ? 'Agent 分区放大 · 已改用本地' : checks.every(q => q.passed) ? 'Agent 分区放大完成' : 'Agent 分区放大 · 待检查';
  onProgress(report);
  return { outputs: [{ src: native.src, w: native.w, h: native.h }], facts, report,
    reportDetail: [fallback ? '请求分区放大，实际已改用本地放大；未隐藏原方式的回评或回退原因。' : 'Agent按用户原话执行分区放大；结果沿用原节点的全图、接缝与色块门禁。', native.report, native.reportDetail, ...checks.map(q => `${q.passed ? '通过' : '待检查'}：${q.evidence}`)].filter(Boolean).join('\n') };
}
