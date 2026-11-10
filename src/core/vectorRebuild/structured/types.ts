/** P1/P2c 结构化绘制协议。坐标均为源图像素；不依赖宿主、文件系统或 store。 */
export type Point = number[];
export type NumericArray = ArrayLike<number> & Iterable<number>;
export interface RasterPixels { rgba: Uint8ClampedArray; width: number; height: number }
export interface RasterBackend {
  decode(bytes: Uint8Array, mimeType?: string): Promise<RasterPixels>;
  renderToPixels(svg: string, width: number, height: number): Promise<RasterPixels>;
}
export interface PartMask {
  label: string;
  score: number;
  bbox: number[];
  mask: Uint8Array;
  /** 可选稳定来源，测试导入时保留原型 gsam-组/序号。 */
  source?: string;
}
/** 按类型与检测框中心距离定位，不依赖检测顺序或内部 id。 */
export interface PartRef { part: string; near: [number, number] }
/** 可序列化的人工结构校对；source 必须说明来源。坐标为源图像素。 */
export type StructureCorrection = { source: string } & (
  | { kind: 'ownershipLine'; partA: PartRef; partB: PartRef; line: [[number, number], [number, number]]; sideA: 'left' | 'right' }
  | { kind: 'laceRegion'; shoe: PartRef; box: [number, number, number, number] }
  | { kind: 'paletteMerge'; from: string[]; into: string }
  | { kind: 'regionMerge'; box: [number, number, number, number]; into?: string; partial?: boolean; mode?: 'solid'|'gradient' }
);
export type ComputeDevice = 'auto' | 'gpu' | 'cpu';
export interface ComputeReport { device:'GPU'|'CPU'; reason?:string; renderer?:string }
export interface StructuredOptions { textMode?: 'trace'|'font'; structureOptimize?: 'auto'|'off'; partEngine?: 'local'|'vision'|'geometry'; partVisionModelId?: string; tolerance?: number; computeDevice?: ComputeDevice; colorCount?: number; gradient?: 'off'|'auto'; layering?: 'cutout'|'stacked' }
export interface OptimizationMetrics { objects:number; anchors:number; mae:number }
export interface StructureOptimization {
  before:OptimizationMetrics; after:OptimizationMetrics; revertedObjects:number; elapsedMs:number; tolerance:number; attempts:number;
  active:'before'|'after'; failure?:string; alternate?:{encoding:'gzip-base64';data:string;rawBytes:number;bytes:number};
}
export interface StructuredRedrawInput extends RasterPixels { masks?: PartMask[]; options?: StructuredOptions; structureCorrections?: StructureCorrection[]; text?: import('./text').StructuredTextInput }
export const STRUCTURED_STAGES = ['主色', '部件', '几何', '笔触', '鞋带', '层序', '补全', '输出'] as const;
export type StructuredStage = typeof STRUCTURED_STAGES[number];
export interface StructuredProgress { stage: StructuredStage; completed: number; total: number; detail?:string; optimization?:import('./optimizationTiming').OptimizationTiming }
export type ProgressListener = (progress: StructuredProgress) => void;
export type GradientFill = ({type:'linear';x1:number;y1:number;x2:number;y2:number}|{type:'radial';cx:number;cy:number;r:number}) & {stops:{offset:number;color:string}[]; opaqueSource?:true};
export interface PaletteColor { id: string; rgb: number[]; lab: number[]; hex: string; pixels: number; share: number; gradient?: GradientFill; continuousField?: string }
export interface Purified {
  transparent?: boolean;
  labels: Int16Array; coverages: Float32Array[]; palette: PaletteColor[];
  diagnostics: { mergeWarnings?:string[]; stablePixels: number; mixedPixels: number; candidates: { k: number; labMse: number }[]; selected: number; selection: string; alphaPolicy: string };
}
export interface Region { index: number; color: number; pixels: number[]; area: number; bbox: number[]; firstPixel: number }
export interface Components { ids: Int32Array; regions: Region[] }
export interface GraphPath { points: Point[]; pixels: number[]; from: number | null; to: number | null; closed: boolean }
export interface GraphNode { id: number; position: Point; pixels: number[]; type: string }
export interface SkeletonGraph { nodes: GraphNode[]; endpoints: GraphNode[]; junctions: GraphNode[]; paths: GraphPath[] }
export interface Anchor { position: Point; type: string; angle: number | null; handleIn: Point | null; handleOut: Point | null }
export interface Segment {
  type: 'line' | 'curve'; p0: Point; p1: Point; c1?: Point; c2?: Point;
  from?: number; to?: number; geometry?: string; error?: number; loss?: number; fitMax?: number;
}
export interface Deviation { max: number; mean: number; samples: number; samplingStep?: number; reference?: string; method?: string }
export interface SidedDeviation { inward: number; outward: number; samplingStep: number; limit: number }
export interface Primitive { type: string; center?: Point; rx?: number; ry?: number; rotation?: number; residual?: number; radius?: number; sweep?: number }
export interface FitOptions { tolerance?: number; sidePolicy?: string; materialSide?: number; bias?: number; signedDistance?: ((p: Point) => number) | null; smoothing?: number; strategy?:'adaptive'; symmetricLimit?:number; outerLimit?:number; smoothingSigma?:number; additiveSmoothing?:boolean; cornerTurn?:number; cornerWindowPx?:number; contourBudget?:number; curveRounding?:number }
export interface FitPath {
  closed: boolean; anchors: Anchor[]; segments: Segment[]; primitive: Primitive | null; sourcePointCount: number;
  deviation: Deviation; sidedDeviation?: SidedDeviation; g1: { checked?: number; maxSin: number };
  optimizer: { method: string; candidateStep: number; tolerance: number; smoothing: string; cornerWindowPx: number; cornerTurn: number; sidePolicy?: string | null; fitBias?: number; signedCheckStep?: number; limitedSide?: number; feasibilityMargin?: number };
}
export interface WidthCandidate { width: number; xor: number; coverageLoss: number }
export interface WidthCalibration {
  width: number; method: string; samples: number; xor: number; coverageLoss?: number; candidates: WidthCandidate[]; localWidths: number[]; variation: number; paintMode: string;
}
export interface Stroke {
  id: string; sourceStrokeIndex: number; role: string; points: Point[]; closed: boolean; edgeIds: number[];
  width: number; startWidth: number; endWidth: number; calibration: WidthCalibration; widthPolicy: string; sourcePixelCount: number;
}
export interface HiddenExtension { node: number; from: Point; to: Point; length: number; basis: string }
export interface Crossing {
  node: number; position: Point; edgeIds: number[]; pairs: number[][]; unpaired: number[]; tangentCost: number;
  strokeIds: number[]; upperStroke: number; basis: string; evidence: { upperStroke: number; note: string } | null;
  orderConflicts?: StrokeConflict[]; originalUpperStroke?: number; hiddenCompletion?: (HiddenExtension & { stroke: number })[]; orderResolved?: boolean;
}
export interface StrokeConflict { lower: number; upper: number; node: number; reason: string }
export interface StrokeDetail { strokes: Stroke[]; crossings: Crossing[]; inkMask: Uint8Array }
export interface LaceEntry { stroke: Stroke; index: number; mask: Uint8Array; centerline: Point[]; hiddenExtensions: HiddenExtension[] }
export interface Detection {
  label: string; score: number; box_xyxy: number[]; mask_pixels: number; source: string; mask: Uint8Array;
  part: string; semanticNote?: string; mergeInto?: string; fallbackOnly?: boolean;
}
export interface SuppressedDetection { label: string; source: string; reason: string; kept: string }
export interface Part {
  id: string; index: number; part: string; label: string;
  detection: { source: string; score: number; box: number[]; area: number } | null;
  semanticNotes: string[]; pixels?: number; z?: number; parentShoe?: string; parentId?: string; semantic?: boolean;
  subparts?: { id: string; label: string; detection: Part['detection'] }[];
}
export interface Face extends Region { owner: number; voteCounts: Record<string, number>; voteConfidence: number }
export interface PartState {
  pureGeometry?: boolean;
  parts: Part[]; allParts: Part[]; owners: Int16Array; votes: Int16Array; faces: Face[]; foreground: Uint8Array; background: Uint8Array;
  black: number; white: number; ties: number[][]; cc: Components;
  diagnostics: { foregroundCount: number; fallbackOnlyMasks: string[]; bodyGroups: number; maskPixelsWithoutVote: number; unassignedBlack: number; boundary: string };
}
export interface LayerEvidence {
  position: Point; barPart: string; stemPart: string; confidence: number; contourOcclusionConfirmed?: boolean;
  straightness?: number; perpendicularity?: number; branchRadii?: number[]; note?: string;
}
export interface LayerRelation {
  lower: string; upper: string; confidence: number; basis: string; evidence: LayerEvidence[];
  boundaryPixels?: number; rule?: string; rejectedReason?: string;
}
export interface LayerOrder { ordered: (Part & { z: number })[]; accepted: LayerRelation[]; rejected: LayerRelation[]; evidence?: LayerEvidence[]; graph?: SkeletonGraph }
export interface DrawingGeometry { role: string; color: string; gradient?: GradientFill; points: Point[]; closed: boolean; materialSide?: number; paintMode?: string; description?: string; preserveAlpha?:boolean; alphaInset?:number; underlayMax?:number; sourceStrokeIndices?: number[] }
export interface DrawingSource extends Part {
  hasAlphaBase?: boolean;
  layering?: 'cutout'|'stacked';
  bbox: number[]; geometries: DrawingGeometry[]; laceEntries: (Omit<LaceEntry, 'mask'> & { mask?: undefined; contours: { points: Point[]; materialSide: number }[] })[];
  laceColor: string; crossings: Crossing[]; strokeCalibrations: Omit<Stroke, 'points'>[]; hasFaces: boolean;
}
export interface DrawingPathMetadata {
  id: string; role: string; color: string; gradient?: GradientFill; materialSide?: number; paintMode?: string; description?: string; sourceStrokeIndices?: number[];
  laceIndex?: number; width?: number; startWidth?: number; endWidth?: number; calibration?: WidthCalibration;
  centerline?: Point[]; start?: Point; end?: Point; hiddenExtensions?: HiddenExtension[]; over?: string[]; under?: string[];
  occlusionUpper?: string; jointLower?: string;
}
export interface DrawingPath extends FitPath, DrawingPathMetadata { subpaths?: FitPath[] }
export interface DrawingPart extends Part { bbox: number[]; paths: DrawingPath[]; proximityGroups?: string[][]; sourcePartId?: string; crossings: Crossing[]; strokeCalibrations: Omit<Stroke, 'points'>[]; hasFaces: boolean; laceColor: string }
export interface OcclusionRecord {
  id: string; lower: string; upper: string; depth: number; overlap: number; interfaceCenter: Point; tangent: Point;
  contactSamples: number; paths: string[]; anchors: number; hiddenPixels: number; basis: string;
}
export interface VariantSummary { tolerance: number; anchors: number; paths: number; maxDeviation: number; meanDeviation: number; overTolerance: number; g1MaxSin: number }
export interface DrawingPlan {
  transparent?: boolean;
  schema: 'momo-part-redraw-p2'; schemaVersion: 2; name: string; width: number; height: number; sourceSha256: string;
  options: StructuredOptions & { tolerance: number; scoreThreshold: number; nmsThreshold: number }; palette: PaletteColor[]; white: number; black: number;
  structureCorrections?: StructureCorrection[];
  sourceComparison?: SourceComparison;
  textLayer?: import('./text').StructuredTextLayer;
  textNotice?: string;
  parts: DrawingPart[]; occlusion: OcclusionRecord[]; variants: VariantSummary[];
  layers: { accepted: LayerRelation[]; rejected: LayerRelation[]; evidence: LayerEvidence[] };
  segmentation: { sources: { source: string }[]; missingDefaultGroups: number[]; suppressed: SuppressedDetection[]; detections: Omit<Detection, 'mask'>[]; diagnostics: PartState['diagnostics']; noise: { regions: number; pixels: number; minArea: number } };
}
export interface CoreBlackMetrics { blackPixels: number; renderMissingBlackPixels: number; renderMissingBlackRatio: number; coreBlackPixels: number; coreColorPixels: number; coreMissingBlackPixels: number; coreExtraBlackPixels: number; coreMissingBlackRatio: number; coreExtraBlackRatio: number; method: string }
export interface PixelMetrics {
  color: { maeRGB: number; rmseRGB: number; maxChannelError: number; range: string };
  edge: { mean: number; max: number; directional: { mean: number; max: number; pixels: number }[]; threshold: number; method: string };
}
/** 原尺寸最终合成对原图的可见差异；不以优化前结果充当原图。 */
export interface SourceFidelity { maeRGB:number; corePixels:number; coreRatio:number; radius:number; limit:number }
export interface SourceComparison { stacked:SourceFidelity; noticeableDifference:boolean }
export interface StructuredPart {
  id: string; name: string; z: number; parentId: string | null; semantic: boolean; anchors: number;
  paths: { id: string; d: string; role: '剪影' | '面' | '笔触' | '鞋带'; sourceRole: string; color: string; anchors: number }[];
}
export type StructuredTimings = Record<StructuredStage|'total',number> & {parallelFit?:import('./parallelFit').ParallelFitDiagnostics;rasterMs?:number;coreMs?:number;pixelMetricsMs?:number};
export interface StructuredRedrawResult {
  optimization?:StructureOptimization;
  svg: string; parts: StructuredPart[]; plan: DrawingPlan;
  metrics: PixelMetrics & { sourceComparison?:SourceComparison; anchors: { total: number; paper: number; byPart: { id: string; part: string; z: number; anchors: number; silhouetteAnchors: number }[] }; shoelaceStrokes: number; core: CoreBlackMetrics };
  timings: StructuredTimings & {compute?:ComputeReport};
}
export interface PartAdjustment { tolerance: number; smoothing: number }
export type PartAdjustments = Record<string, PartAdjustment>;
export type WorkerRequest = { type: 'run'; candidateId?: string; input: StructuredRedrawInput } | { type: 'refitParts'; candidateId: string; adjustments: PartAdjustments; qualityParts?:string[]; candidate: import('../structuredCandidate').StructuredCandidate; input?: StructuredRedrawInput; checkpoint?:import('./refit').RefitCheckpoint };
export type WorkerResponse = { type: 'progress'; progress: StructuredProgress } | { type: 'result'; result: StructuredRedrawResult; checkpoint?:import('./refit').RefitCheckpoint } | { type: 'refitResult'; result: import('./refit').RefitResult; checkpoint?:import('./refit').RefitCheckpoint } | { type: 'cacheMiss' } | { type: 'error'; error: string };
