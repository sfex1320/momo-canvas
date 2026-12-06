import type { AgentQualityCheck } from '../../types';
import type { AgentValidationMode } from '../validationMode';

/** 描述层只依赖纯类型；本机执行经原runner端口注入。 */
export type DerivedCostClass = 'free-local' | 'paid' | 'chat';
export type DerivedAvailability = { available: boolean; reason?: string };
export type DerivedResources = { seedvr?: DerivedAvailability; vosr?: DerivedAvailability; sam?: DerivedAvailability; userText?: string; imageSizes?: Record<string, { w: number; h: number }> };
export type AgentDerivedOutputFacts = { width?: number; height?: number; sourceWidth?: number; sourceHeight?: number; svg?: string; [key: string]: unknown };
export type DerivedExecutionContext = { id: string; data: Record<string, unknown>; sources: string[]; original: (id: string) => Promise<void>; assertCurrent?: () => void; prepareEnhance?: () => Promise<void> };
export type DerivedCapability = {
  requirements?: (data: Record<string, unknown>) => Array<'seedvr' | 'vosr' | 'sam'>;
  evidenceEngine?: (data: Record<string, unknown>) => string; evidenceFields?: (data: Record<string, unknown>) => { objects?: number; qualityScore?: number };
  outputPaths?: (data: Record<string, unknown>) => string[];
  retainRejectedOutputs?: boolean; maxChecks?: number; editActions?: Record<string, string | true>;
  plannerContext?: Record<string, unknown>;
  textInputInstruction?: string;
  /** 多阶段仍复用现有节点；描述本身不载入执行器。 */
  nodeKind?: import('../../types').NodeKind; multiStage?: boolean; requestCount?: (data: Record<string, unknown>) => number;
  kind: string; fields: string[]; defaults?: Record<string, unknown>;
  fieldSchema: (field: string) => Record<string, unknown> | undefined;
  validate: (data: Record<string, unknown>, mode?: AgentValidationMode) => void;
  modelRole?: 'audio';
  source: { media: 'image' | 'video' | 'text' | 'mixed'; min: number; max: number; dependencyKinds: string[]; needsDimensions?: boolean };
  schemaVariants?: () => Array<{ required: string[]; properties: Record<string, unknown> }>; requiredFields?: string[];
  validateSource?: (data: Record<string, unknown>, source: { w: number; h: number }) => void;
  costClass: DerivedCostClass; costClassFor?: (data: Record<string, unknown>) => DerivedCostClass;
  assertAvailable: (data: Record<string, unknown>, resources: DerivedResources) => void;
  prepare?: (context: DerivedExecutionContext) => Promise<void>;
  execute: (context: DerivedExecutionContext) => Promise<void>;
  outputChecks: (data: Record<string, unknown>, actual: AgentDerivedOutputFacts) => AgentQualityCheck[];
  requiredChecks: string[]; requiredChecksFor?: (data: Record<string, unknown>, mode?: AgentValidationMode) => string[];
  engines: string[]; maxOutputs: number; maxEvidenceAssets?: number; outputKind: 'image' | 'vector' | 'video' | 'audio' | 'other';
  purpose: string; assetName: string; sectionPattern: RegExp; sectionPatternFor?: (data: Record<string, unknown>) => RegExp;
};

/** 图片编辑操作的纯描述；imageEdit描述合并操作参数，重型处理另由runner加载。 */
export type ImageEditOperation = {
  operation: string; label: string; fields: string[];
  fieldSchema: DerivedCapability['fieldSchema']; validate: DerivedCapability['validate'];
  costClass: DerivedCostClass; assertAvailable: DerivedCapability['assertAvailable'];
  outputChecks: DerivedCapability['outputChecks']; requiredChecks: string[];
  sectionPattern: RegExp;
};
export type ImageEditExecutionResult = {
  outputs: Array<{ src: string; w: number; h: number }>;
  report: string; reportDetail?: string; facts?: Record<string, unknown>;
};
