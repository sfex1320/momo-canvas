/** 放大及智能矢量 runner 写回的运行状态和结果；不能将其视为用户输入。 */
export const DERIVED_OUTPUT_FIELDS = [
  'status', 'error', 'progress', 'progressPct', 'result', 'svg',
  'resultW', 'resultH', 'elapsedMs', 'tiles', 'tileSizeUsed', 'estimatedVramMb',
  'analysisMapPath', 'vectorGuidePath', 'fidelityScore', 'sourceConsistencyMae',
  'correctedBlockRatio', 'rejectedCandidateRatio', 'qualityGate', 'productionReady',
  'qualityMessage', 'timedOut', 'report', 'reportDetail', 'detectedContentType',
  'blockedReason', 'pathCount', 'qualityScore', 'resultEngine', 'modelLocalUsed',
  'hybridMaskPreview', 'hybridUsedLocal',
  'paidOriginalAssetIds', 'derivedAssetIds', 'imageEditFacts', 'agentSummary', 'resultDimensions', 'videoFacts',
  'mediaExecution', 'mediaFacts', 'agentManualMedia', 'agentMarkApplied',
  'multiStepFacts', 'multiStepState', 'multiStepSource', 'multiStepImageCount', 'multiStepFiles', 'quickElementJob', 'analysis', 'profile', 'prompts', 'slides', 'step',
] as const;
