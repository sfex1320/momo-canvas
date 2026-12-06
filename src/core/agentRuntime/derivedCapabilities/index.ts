import { psdExportCapability } from './psdExport';
import { sceneCompositeCapability } from './sceneComposite';
import { audioGenCapability } from './audioGen';
import { videoDubCapability } from './videoDub';
import { partsCapability } from './parts';
import { storyboardCapability, ecomImageCapability, charCardCapability } from './multiNative';
import { creativePresetCapability } from './creativePreset';
import { enhanceLocalCapability } from './enhanceLocal';
import { relightCapability, multiAngleCapability } from './paidImageNodes';
import { imageEditCapability } from './imageEdit';
import { videoEnhanceCapability } from './videoEnhance';
import { vectorizeCapability } from './vectorize';
import { svgDrawCapability } from './svgDraw';
import type { DerivedCapability } from './types';
export type { DerivedCapability, DerivedResources, DerivedExecutionContext, DerivedCostClass, AgentDerivedOutputFacts } from './types';
/** 新能力只在此登记一行；不读取Store、不加载执行模块。 */
export const AGENT_DERIVED_CAPABILITIES = { enhanceLocal: enhanceLocalCapability, vectorize: vectorizeCapability, imageEdit: imageEditCapability, videoEnhance: videoEnhanceCapability, audioGen: audioGenCapability, videoDub: videoDubCapability, sceneComposite: sceneCompositeCapability, relight: relightCapability, multiAngle: multiAngleCapability, parts: partsCapability, storyboard: storyboardCapability, ecomImage: ecomImageCapability, charCard: charCardCapability, creativePreset: creativePresetCapability, svgDraw: svgDrawCapability, psdExport: psdExportCapability } satisfies Record<string, DerivedCapability>;
export type AgentDerivedKind = keyof typeof AGENT_DERIVED_CAPABILITIES;
export const getAgentDerivedCapability = (kind: string): DerivedCapability | undefined => Object.prototype.hasOwnProperty.call(AGENT_DERIVED_CAPABILITIES, kind) ? AGENT_DERIVED_CAPABILITIES[kind as AgentDerivedKind] : undefined;
export const agentDerivedCostClass = (kind: string, data: Record<string, unknown>) => { const c = getAgentDerivedCapability(kind); try { return c?.costClassFor?.(data) ?? c?.costClass; } catch { return undefined; } };
/** 单步付费图片编辑独立核对原图；多阶段使用各自逐笔图片合同。 */
export const isAgentPaidImageTask = (kind: string, data: Record<string, unknown>) => agentDerivedCostClass(kind, data) === 'paid' && getAgentDerivedCapability(kind)?.outputKind === 'image' && !getAgentDerivedCapability(kind)?.multiStage;
export const isAgentImageRequestTask = (kind: string, data: Record<string, unknown>) => kind === 'imageGen' || isAgentPaidImageTask(kind, data);
export const agentDerivedOutputKind = (kind: string) => getAgentDerivedCapability(kind)?.outputKind;

export const agentDerivedPaths = (kind: string, data: Record<string, unknown>): string[] => getAgentDerivedCapability(kind)?.outputPaths?.(data) ?? (typeof data.result === 'string' && data.result ? [data.result] : []);
export const agentDerivedRequirements = (kind: string, data: Record<string, unknown>) => getAgentDerivedCapability(kind)?.requirements?.(data) ?? [];
