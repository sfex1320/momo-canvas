export {
  BLEED_PRESETS_MM,
  PAGE_PRESETS,
  createDefaultPageSpec,
  mmToPx,
  pxToMm,
  computeCanvasPixelBoxes,
  mmRectToBleedCanvasPx,
} from './types.ts';

export type {
  PagePresetId,
  BleedPresetMm,
  ReplicaPageSpec,
  MmRect,
  CanvasPixelBoxes,
  BleedCanvasPixelRect,
  ReplicaElementRole,
  ParametricShapeKind,
  ReplicaFill,
  ReplicaElementBase,
  ParametricVectorElement,
  SvgVectorElement,
  SmartBitmapElement,
  EditableTextElement,
  ReplicaElement,
  ReplicaElementKind,
  LayoutBlueprint,
  RawDetectedElement,
  PatchPixelStats,
  BleedEdge,
  BleedAdjustment,
  PreflightWarningCode,
  PreflightWarning,
  ReplicaHotCell,
  ReplicaAlignmentReport,
} from './types.ts';

export {
  classifyElementRoute,
  computePatchPixelStats,
} from './classifier.ts';

export {
  solveBleedAndSafeConstraints,
  collectAssetPreflightWarnings,
} from './bleedSolver.ts';
export type { BleedSolveResult } from './bleedSolver.ts';

export {
  HOT_CELL_DIFF_THRESHOLD,
  evaluateReplicaAlignment,
} from './reviewDiff.ts';
