import type { Node } from "@xyflow/react";
import type { SkillBinding, SkillRunSnapshot } from "./skillTypes";

/* ---------------- 节点 ---------------- */
export type NodeKind =
  | "imageEdit"
  | "image"
  | "video"
  | "audio"
  | "audioGen"
  | "videoDub"
  | "videoEnhance"
  | "prompt"
  | "chat"
  | "imageGen"
  | "videoGen"
  | "comfy"
  | "llmText"
  | "combine"
  | "sceneComposite"
  | "stylePreset"
  | "note"
  | "group"
  | "relight"
  | "multiAngle"
  | "charCard"
  | "storyboard"
  | "enhanceLocal"
  | "vectorize"
  | "ecomImage"
  | "director";

export type RunStatus = "idle" | "running" | "done" | "error";

/** 自主任务使用独立版本，旧画布与三广告方案格式保持兼容。 */
export type AgentRunMode = "autonomous" | "confirm" | "manual";
export type AgentTaskStatus = "pending" | "waiting_approval" | "ready" | "running" | "succeeded" | "failed" | "canceled" | "blocked" | "needs_review";
export type AgentTaskKind = "prompt" | "note" | "llmText" | "imageGen" | "videoGen" | "comfy" | import("./agentRuntime/derivedCapabilities/index").AgentDerivedKind;
export type AgentRole = "supervisor" | "planner" | "creative" | "script" | "storyboard" | "production" | "quality" | "repair";
export type AgentDerivedEvidence = {
  schemaVersion: 1; kind: import('./agentRuntime/derivedCapabilities/index').AgentDerivedKind; costClass: import('./agentRuntime/derivedCapabilities/index').DerivedCostClass;
  runId: string; boardId: string; taskId: string; nodeId: string; attemptId: string;
  inputSignature: string; outputFingerprint: string; sourceTaskIds: string[]; inputNodeIds: string[];
  assets: Array<{ assetId: string; kind: string; path: string; sha256: string; width?: number; height?: number }>;
  checks: AgentQualityCheck[]; facts?: Record<string, unknown>; engine: string; objects?: number; qualityScore?: number;
};
export type AgentQualityCheck = { rule: string; passed: boolean; evidence: string; severity?: "error" | "warning" };
/** 浏览器实际解码元数据；不从资产缓存或请求参数推断视频尺寸。 */
export type VideoFileMetadata={durationSec:number;width:number;height:number};
/** 完整主视频轨及音轨解码的新证据；不代表动作、身份或声音内容质量。 */
export type AgentVideoFullDecodeProof={schemaVersion:1;requestId:string;sha256:string;byteLength:number;decodedFrames:number;videoScope:'all-moving';audioChecked:true;complete:true};
/** 原始要求的显式范围；环境音规则不自动禁止对白、配音或背景音乐。 */
export type AgentAudioTrackCategory='environment-sfx'|'dialogue'|'voiceover'|'singing'|'background-music'|'speech';
/** 原用户完整明确否定的有界规范化；不代表提交前已冻结的音轨合同。 */
export type AgentAudioTrackContract={version:1;source:string;rules:Array<{category:AgentAudioTrackCategory;effect:'forbid';source:{text:string;start:number;end:number}}>;unverifiedClauses?:Array<{text:string;start:number;end:number}>};
export type AgentAudioTrackObservation={criterion:AgentAudioReviewReceipt['conclusions'][number]['criterion'];status:AgentAudioReviewReceipt['conclusions'][number]['status'];rule?:AgentAudioTrackCategory;verdict:'FAIL'|'PASS'|'UNKNOWN';reason:string};
export type AgentAudioTrackJudgment={verdict:'FAIL'|'PASS'|'UNVERIFIED';checks:Array<{category:AgentAudioTrackCategory;verdict:'FAIL'|'PASS'|'UNKNOWN';reason:string}>;observations:AgentAudioTrackObservation[]};
export type AgentAudioContractBinding={schemaVersion:1;purpose:'unverified-contract-preview';submissionVerified:false;runId:string;boardId:string;taskId:string;nodeId:string;attemptId:string;sourceRevision:number;attemptSignature:string;source:string;policyFingerprint:string;assetId:string;assetSha256:string;bindingFingerprint:string};
export type AgentContentPolicy = {
  version: 1; source: string; referenceAssetIds: string[];
  audioTrack?: AgentAudioTrackContract;
  referenceBindings?: Array<{ assetId: string; artifact: AgentTextContract["kind"] | "all"; source: string; replaces?: boolean }>;
  environmentSound?: { scope: "environment-sfx"; source: string; allowed: string[] };
  textLength?: { min: number; max: number; unit: "han" | "visible" | "unspecified"; approximate: boolean; source: string };
};
export type AgentTextRepair = { sourceAttemptId: string; editableFields: string[]; instruction?: string; structureVersion?: 2; currentSource?: { schemaVersion: 1; runId: string; boardId: string; taskId: string; nodeId: string; revision: number; historyLength: number; signature: string } };
export type AgentSkillScopeSection = { key: string; startLine: number; endLine: number; text: string; fingerprint: string };
export type AgentSkillScopeSnapshot = {
  schemaVersion: 1; selectorVersion: 1; artifact: AgentTextContract["kind"]; selectionInstruction: string;
  skills: Array<{ skillId: string; name: string; version: string; source: "builtin" | "import"; sourcePath?: string; sourceFingerprint: string;
    status: "applied" | "not-applicable" | "needs-review"; reason?: string; sections: AgentSkillScopeSection[] }>;
};
export type AgentTextContract = { kind: "script" | "character" | "scene" | "storyboard" | "style" | "prop" | "text"; instruction: string; repair?: AgentTextRepair; skillScope?: AgentSkillScopeSnapshot };
export type AgentTextRequest = { modelSelection?: AgentTextModelSelection; system: string; user: string; outputKind?: AgentTextContract["kind"]; requiredAssetIds?: string[]; environmentSoundAllowed?: string[]; jsonSchema?: Record<string, unknown>; expectedItems?: number; enableThinking?: boolean; ollamaNumPredict?: number; ollamaHeaderTimeoutMs?: number; repairBase?: AgentTextRepair & { modelResponseText: string; sourceRequest?: AgentTextRequest }; contractSnapshot?: AgentTextContract; designLayoutProtocol?: 2; fieldLengthProtocol?: 1; genericTextProtocol?: 1 };
export type AgentContentReviewAttempt = {
  id: string; startedAt: number; finishedAt?: number; status: "submitted" | "done" | "unknown";
  model?: string; estimatedCost: number | null; checks?: AgentQualityCheck[]; error?: string;
  request?: AgentTextRequest;
  responseText?: string;
};
/** 真人零模型核对：已收到的v1无效负面回包。原unknown及原计费记录永不改写。 */
export type AgentKnownInvalidContentReviewProof = {
  schemaVersion: 1; id: string; source: 'explicit-local-review-reconciliation'; outcome: 'received-invalid-rejected';
  runId: string; boardId: string; conversationId: string; baseRevision: number; checkedAt: number;
  taskId: string; nodeId: string; attemptId: string; reviewId: string;
  originalGoalFingerprint: string; generationFingerprint: string; reviewFingerprint: string; scopeFingerprint: string; sourceFingerprint: string;
  modelKey: string; modelsSignature: string; protocol: 'ollama'; local: true; estimatedCost: 0;
  rejectionCode: 'v1-duplicate-checks-missing-constraints';
};
/** 真人明确封存冗余闭包；不是供应商未产出证明，不退还任何调用。 */
export type AgentTaskDispositionGrant = {
  schemaVersion: 1; id: string; source: string; approvedAt: string;
  runId: string; boardId: string; conversationId: string; baseRevision: number;
  taskIds: string[]; canonicalTaskIds: string[];
  action: 'permanently-stop-future-dispatch-and-late-adoption-retain-original-ledgers';
  preserveUnknown: true; originalCallsUsed: number; expectedOriginalMaxCalls: number; approvedMaxCalls: number;
  approvedMaxCost: 0; maxRounds: number; modelKey: string;
  repeatedGenerationOrReviewAuthorized: false; newPaidServicesAuthorized: false;
};
export type AgentTaskDispositionProof = {
  schemaVersion: 1; id: string; source: 'explicit-user-task-disposition';
  outcome: 'permanently-excluded-retain-ledgers'; checkedAt: number;
  grant: AgentTaskDispositionGrant; sourceFingerprint: string;
  originalGoalFingerprint: string; manifestFingerprint: string;
  originalLimits: AgentRunLimits; originalCalls: number; originalPlanningCalls: number;
  tasks: Array<{ taskId: string; nodeId: string; fingerprint: string }>;
  canonical: Array<{ taskId: string; nodeId: string; attemptId: string; reviewId: string; fingerprint: string }>;
  nodeSources: Array<{ nodeId: string; type: string; dataFingerprint: string }>;
  initialTopologyFingerprint: string; initialPeersFingerprint: string;
};
/** 仅可信协调器事后核对的旧原生执行源；不是原调用已有typed前检。 */
export type AgentAssetNativeAttestation = {
  coordinatorSource: Record<string, unknown>;
  recoveryEpoch:number; beforeCalls:37; afterCalls:38; beforeModelReceiptCount:11; afterModelReceiptCount:12; checkedPlanningCalls:13; parentRound:12; originalModelPrefixFingerprint:string;
  schemaVersion:1;id:string;source:'explicit-coordinator-posthoc-native-source-audit';conclusion:'before-asset-reuse-write-stage';
  sourceAuditSha256:string;nativePid:number;pageEpoch:number;formalResumeAt:number;operationSettledAt:number;checkedAt:number;
  freshOwnedHostSignal:true;coldReviewedSource:true;workspaceReadMayHaveRun:true;
  reviewedSources:Array<{path:string;sha256:string}>;
  runId:string;boardId:string;conversationId:string;revision:number;modelReceiptId:string;toolReceiptId:string;oldSearchReceiptId:string;
  modelFingerprint:string;toolFingerprint:string;searchFingerprint:string;goalFingerprint:string;stopEventId:string;stopEventFingerprint:string;
};
export type AgentAssetHandleResolution={schemaVersion:1;transactionId:string;originalSearchReceiptId:string;freshSearchReceiptId:string;assetId:string;originalArgsFingerprint:string;effectiveArgsFingerprint:string};
export type AgentAssetHandleTransaction={
  schemaVersion:1;id:string;kind:'legacy-recovery'|'future-refresh';runId:string;boardId:string;conversationId:string;revision:number;
  modelReceiptId:string;modelFingerprint:string;oldSearchReceiptId:string;searchFingerprint:string;oldToolReceiptId?:string;
  originalArgs:Record<string,unknown>;query:Record<string,unknown>;assetId:string;assetMetadata:Record<string,unknown>;
  assetFingerprint:string;assetVersion:string;limitsFingerprint:string;sourceFingerprint:string;
  attestation?:AgentAssetNativeAttestation;searchReceiptId:string;reuseReceiptId?:string;effectiveArgs?:Record<string,unknown>;
  phase:'prepared'|'search-intent'|'search-done'|'reuse-intent'|'finished'|'unknown'|'blocked';createdAt:number;updatedAt:number;error?:string;
};
/** 真人批准的单次收尾窗口；原预算与历史账本不改，消耗以持久回执后缀计算。 */
export type AgentGoalContinuationWindow={schemaVersion:1;id:string;grant:Record<string,unknown>;runId:string;boardId:string;conversationId:string;revision:number;createdAt:number;startedAt?:number;closed?:{at:number;reason:string};baseCalls:40;baseRawReceipts:14;basePlanningCalls:15;baseRound:12;maxCalls:45;maxRawReceipts:19;maxNewCalls:5;maxCorrections:1;protectedFingerprint:string;modelPrefixFingerprint:string;toolPrefixFingerprint:string;reviewPrefixFingerprint:string;reviewPrefixLength:number;recoveryPrefixFingerprint:string;recoveryPrefixLength:number;eventPrefixFingerprint:string;eventPrefixLength:number;reuseReceiptId:string;reuseAssetId:string;reuseAssetVersion:string;sourceFingerprint:string};
/** 新目标可选的本机混合执行范围；不等于费用、执行或质量通过。 */
export type AgentLocalExecutionPolicy = { schemaVersion: 1; chatModelKey: string; comfyTemplateIds: string[]; maxComfyCalls: number; toolIds?: Array<'assets.search' | 'assets.reuse' | 'canvas.arrange' | 'goal.read_output'> };
export type AgentLocalExecutionScope = {
  schemaVersion: 1; runId: string; boardId: string; createdAt: number; originalGoal: string; compiledGoalFingerprint: string; sourceKind: 'public-goal' | 'conversation';
  policy: AgentLocalExecutionPolicy; modelsSignature: string;
  chat: { key: string; protocol: 'ollama'; origin: string; fingerprint: string };
  comfy: { host: string; fingerprint: string; templates: Array<{ id: string; fingerprint: string; template: ComfyTemplate }> };
  fingerprint: string;
};
export type AgentTaskDraft = {
  id: string; goal: string; kind: AgentTaskKind; data: Record<string, unknown>; dependsOn: string[]; inputs: string[];
  agent: AgentRole; skills: string[]; priority?: number;
};
export type AgentGoalQuestion = { id: string; text: string; options: string[]; answer?: string; requirementChange?: boolean };
export type AgentPlanDraft = { summary: string; assumptions: string[]; questions: AgentGoalQuestion[]; tasks: AgentTaskDraft[] };
/** 适配器最终HTTP载荷的有限安全参数；缺省未发送的参数不记录。 */
export type AgentImageSentParameters = {
  model?: string; n?: number | string; size?: string; quality?: string; background?: string; output_format?: string;
  frame_count?: number | string; frame_duration_ms?: number | string; complexity?: string;
  svg?: { model: string; reasoning?: { effort: 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' } };
};
/** 一笔实际图片生成提交的原attempt子回执；done只表示产物归属图库，不代表质量通过。 */
export type AgentImageRequestReceipt = {
  schemaVersion: 1; id: string; runId: string; boardId: string; taskId: string; nodeId: string; attemptId: string;
  revision: number; sequence: number; protocol: string; requestSha256: string; requestedImages: number;
  sentParameters?: AgentImageSentParameters;
  startedAt: number; estimatedCost: number | null; status: "submitted" | "receiving" | "received" | "done" | "unknown" | "failed";
  respondedAt?: number; finishedAt?: number; outputCount?: number; assetIds?: string[];
  /** 多任务响应先保存完整ID集合；部分输出数量只可递增，最终数量核定后锁定。 */
  providerTaskIds?: string[]; providerAcceptedAt?: number; responseComplete?: boolean;
  errorCode?: "request-error" | "canceled" | "persistence-error" | "interrupted" | "provider-rejected";
};
/** 原Scheduler交给单次图片执行器的私有端口；不进入模型参数或设置。 */
export type AgentImageRequestHooks = {
  owner: Pick<AgentImageRequestReceipt, "runId" | "boardId" | "taskId" | "nodeId" | "attemptId" | "revision">;
  inputAssetIds?: string[];
  /** 直接绘制矢量的同模型修正先消费原任务预算，不使用图片发票。 */
  svgDrawBeforeRequest?: (attempt: number) => Promise<void>;
  region?: {
    beforeRequest: (requestSha256: string) => Promise<void>;
    received: () => Promise<void>;
    failed: () => Promise<void>;
  };
  beforeRequest: (request: Pick<AgentImageRequestReceipt, "protocol" | "requestSha256" | "requestedImages" | "sentParameters">) => Promise<string>;
  assertCurrent: () => void;
  assertReceiptOwner: (requestId: string) => void;
  received: (requestId: string, outputCount: number) => Promise<void>;
  accepted: (requestId: string, providerTaskIds: string[]) => Promise<void>;
  progress: (requestId: string, outputCount: number, complete: boolean) => Promise<void>;
  assets: (requestId: string, assetIds: string[]) => Promise<void>;
  /** 仅请求边界的原Error可证明同步拒绝；字符串和持久化副本不能解除未知占位。 */
  failed: (requestId: string, code: NonNullable<AgentImageRequestReceipt["errorCode"]>, error?: unknown) => Promise<void>;
};
/** 本地外部音轨证据仅导入诊断；不冒充已配置Provider审核，也从不自动通过。 */
export type AgentAudioEvidenceRole='review'|'receipt'|'response'|'positive'|'positiveResponse'|'negative'|'negativeResponse'|'positiveModel'|'negativeModel'|'asr';
export type AgentAudioReviewImportRequest={sourceSha256:string;files:Partial<Record<AgentAudioEvidenceRole,{path:string;sha256:string}>>};
export type AgentAudioReviewReceipt={
 schemaVersion:2;id:string;at:number;runId:string;boardId:string;taskId:string;nodeId:string;attemptId:string;sourceRevision:number;
 source:{assetId:string;path:string;sha256:string};status:'UNVERIFIED';taskVerdict:'UNVERIFIED';externalReportStatus:string;taskContractBinding:'UNVERIFIED';taskVerdictReason:string;integrity:'VERIFIED'|'UNVERIFIED';
 provenance:'external-local-audio-caption';configuredProviderReview:false;automaticApproval:false;audioOnly:true;visualSynchronization:'UNVERIFIED';
 model:{id:string;revision:string};calibration:'VERIFIED'|'UNVERIFIED';
 files:Array<{role:AgentAudioEvidenceRole;path:string;expectedSha256:string;actualSha256?:string;error?:string}>;
 conclusions:Array<{criterion:'spokenSpeech'|'singing'|'instrumentalMusic';status:'AUDIBLE'|'NOT_AUDIBLE'|'UNVERIFIED';evidence:string}>;
 rawResponse:string;issues:string[];bindingFingerprint:string;
};
export type AgentOutputRecoveryReceipt={schemaVersion:1;receiptId:string;at:number;reason:string;runId:string;boardId:string;taskId:string;nodeId:string;attemptId:string;providerJob:{id:string;host:string;workflowSHA256?:string};before:{status:'done'|'unknown';finishedAt?:number;assetIds:string[];outputFingerprint?:string};after:{assetIds:string[];outputFingerprint:string;outputs:Array<{assetId:string;sha256:string}>}};
export type AgentTaskAttempt = {
  id: string; startedAt: number; finishedAt?: number; signature: string;
  status: "submitted" | "done" | "failed" | "unknown" | "blocked";
  estimatedCost: number | null; actualCost?: number; model?: string; error?: string;
  assetIds?: string[]; outputFingerprint?: string;
  previousOutputFingerprint?: string;
  /** 每次真实生成原文单独保留；审核/返工不得覆盖旧候选。 */
  derived?: AgentDerivedEvidence;
  textOutput?: string; modelResponseText?: string; request?: AgentTextRequest; contentReviews?: AgentContentReviewAttempt[]; contentChecks?: AgentQualityCheck[];
  /** 服务已受理的任务标识；只用于查询/取消同一任务，恢复绝不重新提交。 */
  providerJob?: AgentProviderJob;
  /** 仅新请求记录，旧attempt不回填；父意图与子请求不能双计。 */
  imageRequests?: AgentImageRequestReceipt[];
  /** 已持久化的矢量聊天请求数，包含首次与最多一次修正。 */
  svgDrawCalls?: number;
  /** 关键词定位单独占用真实调用预算，未知时不重投。 */
  regionRequest?: import("./agentRuntime/paidRegionLedger").AgentPaidRegionRequest;
  /** 多阶段在提交前冻结的逐笔图片请求上限，不随运行中的选择变化。 */
  imageRequestCount?: number;
  /** 只关联已验证的原Codex恢复回执；不是新增提交或自动补猜的provider身份。 */
  codexOriginalReceipt?: AgentCodexOriginalReceipt;
  /** 原job修复收录的有界追加审计；保留旧输出，不增加生成次数。 */
  outputRecoveryReceipts?: AgentOutputRecoveryReceipt[];
  /** 固定原资产/原attempt的有界外部音轨诊断，旧回执只追加。 */
  audioReviews?: AgentAudioReviewReceipt[];
};
export type AgentCodexOriginalReceipt={schemaVersion:1;recordId:string;requestSha256:string;journalRevision:number;scope:CodexOriginalScope;threadId:string|null;turnId:string|null;outputs:Array<{itemId:string;sha256:string;assetId:string}>};
export type AgentProviderJob = {
  kind: "comfy"; host: string; id: string; acceptedAt: number;
  /** 实际提交副本的规范JSON SHA；旧任务不从history回填此凭证。 */
  workflowSHA256?: string;
  outputNodeIds?: string[]; outputNodeId?: string; workflowNodeIds?: string[];
  cancellation?: { at: number; state: "cancelled" | "finished" | "unsupported" | "unknown"; message: string };
};
export type AgentRuntimeTask = AgentTaskDraft & {
  /** 模型规划正文保留在任务详情，不并入用户画布原话。 */
  planningText?: string;
  /** 最新修改单独保存在任务详情，不混入规划参数。 */
  promptModification?: string;
  /** 本次媒体读取时剥离的展示说明，保留在任务详情供核对。 */
  mediaTextMetadata?: import("./agentRuntime/mediaText").AgentMediaTextMetadata[];
  manualMedia?: import('./agentRuntime/manualMedia').AgentManualMediaStep;
  nodeId: string; status: AgentTaskStatus; attempts: AgentTaskAttempt[]; outputAssetIds: string[];
  quality: AgentQualityCheck[]; error?: string; inputSignature?: string; outputFingerprint?: string;
  textContract?: AgentTextContract; contentReviewPending?: boolean;
  /** 新生成的视频先保留候选并等待内容审阅；旧任务缺省沿用原采用行为。 */
  reviewBeforeAdoption?: boolean;
  modelSelection?: AgentTextModelSelection;
  /** 原静态节点实际读取/人工采用的精确文字；不代表模型正文或语义审核。旧任务不补造。 */
  acceptedStaticText?: { text: string; inputSignature: string; outputFingerprint: string; acceptedAt: number; source: 'canvas-static' | 'manual-adoption'; transactionId?: string };
  /** 用户明确采用的组聚合输入；原直接逻辑依赖保留，新增成员依赖可在取消聚合时准确撤销。 */
  groupInputs?: AgentGroupInputState;
};
/** 本轮原UI明确启用；缺省不回填，不是QPS/Token/熔断配额。 */
export type AgentModelAdmissionPolicy={schemaVersion:1;source:'ui-round';intervalMs:number};
export type AgentAdmissionIdentity={key:string;kind:'model'|'comfy-queue';role:string;protocol:string;configFingerprint:string;resource:string};
export type AgentAdmissionOwner={runId:string;boardId:string;revision:number;stage:'planning'|'generate'|'review';taskId?:string;intentId?:string};
export type AgentAdmissionLease={id:string;identity:AgentAdmissionIdentity;owner:AgentAdmissionOwner;intervalMs:number;reservedAt:number;deadlineAt:number;phase:'reserved'|'intent'|'unknown'};
export type AgentAdmissionLedger={schemaVersion:1;observedAt:number;entries:Array<{identity:AgentAdmissionIdentity;intervalMs:number;notBefore:number;lastTerminalAt?:number;lease?:AgentAdmissionLease}>};
export type AgentRunLimits = {
  maxCalls: number; maxCost: number; maxRetries: number; maxParallel: number; perModelParallel: number;
  timeoutMs: number; allowUnknownCost: boolean;
};
export type AgentCallLimitGrant = { kind?: 'calls' | 'cost'; approvedAt: number; from: number; to: number; reason: 'user-words' | 'plan-estimate' | 'budget-exhausted' };
export type AgentCallLimitEstimate = { estimatedCalls: number; remainingCalls: number; remainingSteps: number };
export type AgentCostLimitEstimate = { kind: 'cost'; estimatedCost: number | null; remainingCost: number | null; remainingSteps: number };
export type AgentLimitState = (AgentCallLimitEstimate & { kind?: 'calls'; maxCalls: number } | AgentCostLimitEstimate & { maxCost: number }) & { reason: 'plan-estimate' | 'budget-exhausted'; decision: 'pending' | 'keep' | 'raised' };
export type AgentRuntimeEvent = { id: string; at: number; taskId?: string; type: string; message: string; technicalMessage?: string };
/** 原导演台镜头绑定；稳定ID防止按标题或排列位置误认领。 */
export type AgentDirectorBinding = {
  projectId: string; nodeId: string;
  shots: Array<{ taskId: string; segmentId: string; inputSignature: string; approvedTakeId?: string | null; lastTakeId?: string }>;
};
/** 原目标交付项独立于DAG任务；只有显式证据覆盖全部必需项才允许目标完成。 */
export type AgentGoalDeliverable = { id: string; title: string; source: "original-goal" | "supervisor"; required: true; sourceText: string; kind: "goal" | "text" | "image" | "video" | "audio" | "assets" | "layout" | "delivery"; minCount?: number; scope?: "board" | "task" };
export type AgentGoalCoverage = { deliverableId: string; taskIds: string[]; toolReceiptIds?: string[]; evidence: string };
export type AgentGoalSupervisorReceipt = {
  id: string; round: number; status: "intent" | "received" | "accepted" | "invalid" | "unknown" | "unsubmitted";
  startedAt: number; finishedAt?: number; model: string; estimatedCost: number | null;
  continuationWindowId?:string;
  request: { system: string; user: string }; responseText?: string; error?: string;
  /** 用户停止且未收到决定；仅放弃采用，原调用仍计费、计数。 */
  abandoned?: 'user-stop';
  /** 本次完成交付门自身追加的审核；仅用于同源账本核对。 */
  deliveryReviewIds?: string[];
};
/** 只追加本机Ollama参数预检未提交证明；原unknown回执和用量不改写。 */
export type AgentGoalPreflightReconciliation = {
  schemaVersion: 1; id: string; source: 'local-ollama-header-preflight'; outcome: 'verified-not-submitted';
  runId: string; boardId: string; conversationId: string; baseRevision: number; receiptId: string; model: string; modelsSignature: string;
  receiptFingerprint: string; requestFingerprint: string; planningReceiptId: string; planningRequestFingerprint: string; limitsFingerprint: string;
  protocol: 'ollama'; loopback: true; error: '本轮Ollama响应头等待时限无效'; checkedAt: number;
  checkedElapsedMs: number; originalTimeoutMs: number; minimumRejectedHeaderTimeoutMs: number; maxHeaderTimeoutMs: 600000;
};
/** 原工具同步参数拒绝的只追加证明；原unknown与accepted账本不改写。 */
export type AgentGoalToolPreflightReconciliation = {
  schemaVersion: 1; id: string; outcome: 'verified-not-dispatched';
  runId: string; boardId: string; conversationId: string; baseRevision: number; toolReceiptId: string; supervisorReceiptId: string;
  model: string; modelsSignature: string; goalFingerprint: string; toolReceiptFingerprint: string; acceptedReceiptFingerprint: string;
  responseFingerprint: string; requestFingerprint: string; argsFingerprint: string; decisionFingerprint: string; limitsFingerprint: string;
  round: number; maxRounds: number; stopEventId: string; stopEventFingerprint: string;
  checkedAt: number; checkedElapsedMs: number; checkedPlanningCalls: number;
} & ({source:'local-goal-read-output-arguments';error:'正文读取参数无效';stopReason:'批次执行或增量落图停止：正文读取参数无效'}
  | {source:'capability-validate-preflight';error:`参数不合法：${string}`;stopReason:`批次执行或增量落图停止：工具写入结果需核对：参数不合法：${string}`});
export type AgentGoalSupervisorState = {
  schemaVersion: 1; enabled: true; originalGoal: string; phase: "ready" | "supervising" | "executing" | "waiting_user" | "completed" | "stopped";
  /** 新对话的用户原话前缀；与补充要点分开核验，历史缺省不追补。 */
  originalUserGoal?: string;
  round: number; maxRounds: number; modelKey: string; modelsSignature: string; deliverables: AgentGoalDeliverable[];
  receipts: AgentGoalSupervisorReceipt[]; coverage: AgentGoalCoverage[]; reworkCount: number; reworkedTaskIds: string[];
  /** 显式继续时确认旧取消决定，绑定原回执且不改写历史。 */
  decisionAbandonments?: Array<{ receiptId: string; receiptFingerprint: string }>;
  preflightReconciliations?: AgentGoalPreflightReconciliation[];
  toolPreflightReconciliations?: AgentGoalToolPreflightReconciliation[];
  manifestFrozen?: true;
  toolReceipts?: Array<{ id: string; round: number; tool: string; args: Record<string, unknown>; argumentResolution?:AgentAssetHandleResolution; continuationWindowId?:string; status: "intent" | "done" | "unknown" | "blocked"; result?: { kind: string; text?: string; data?: unknown; reason?: string; error?: string; prompt?: string }; at: number }>;
  /** 只对新目标明确启用；用户暂停/取消必须保留，启动恢复不得猜测授权。 */
  autoResume?: boolean; pauseReason?: "user" | "canceled" | "unknown" | "budget" | "error";
  /** 真实用户回答只追加；requirementChange缺省为true，false仅留操作历史，不加入创作约束。 */
  answerHistory?: AgentGoalQuestion[];
  /** 上下文极端超限的详细记录；用户停止原因只保留可读说明。 */
  contextLimitDetails?: { characters: number; limit: number; level: number; largest: Array<{ name: string; size: number }> };
  lastDecisionFingerprint?: string; lastProgressFingerprint?: string; question?: AgentGoalQuestion; stopReason?: string; createdAt: number; updatedAt: number;
};
export type AgentGoalLifecycleState = import("./agentRuntime/goalLifecycleRecords").AgentGoalLifecycleState;
export type AgentRuntimeRun = {
  /** 仅记录真人授权；历史记录缺省为空，不回填授权。 */
  limitGrants?: AgentCallLimitGrant[];
  callLimitSource?: 'user-words';
  callLimitState?: AgentLimitState;
  goalContinuationWindow?:AgentGoalContinuationWindow;
  assetHandleTransactions?:AgentAssetHandleTransaction[];
  taskDispositions?: AgentTaskDispositionProof[];
  knownInvalidContentReviews?: AgentKnownInvalidContentReviewProof[];
  goalLifecycle?: AgentGoalLifecycleState;
  /** 新自主委托默认开启；旧记录缺省保持固定DAG行为。 */
  goalSupervisor?: AgentGoalSupervisorState;
  /** 单对话入口的原始归属；旧记录不补造关联，也不从名称猜测。 */
  conversationId?: string; sourceMessageId?: string;
  schemaVersion: 1; id: string; boardId: string; goal: string; mode: AgentRunMode;
  status: "planning" | "waiting_approval" | "ready" | "running" | "paused" | "succeeded" | "failed" | "canceled" | "needs_review";
  revision: number; createdAt: number; updatedAt: number; summary: string; assumptions: string[];
  questions: AgentGoalQuestion[]; tasks: AgentRuntimeTask[]; limits: AgentRunLimits; events: AgentRuntimeEvent[];
  applied: boolean; applying?: boolean; error?: string; planningCalls?: number; elapsedMs?: number; activeSince?: number;
  planningReceipts?: AgentPlanningReceipt[];
  contextSignatures?: Record<string, string>; modelsSignature?: string;
  authorization?: { revision: number; confirmedAt: number; signatures?: Record<string, string> };
  inputRebind?: AgentInputRebindRecord;
  /** 当前配置的显式追加确认；原terminal输入回执永不改写。 */
  inputConfigurationApprovals?: AgentInputConfigurationApproval[];
  /** v2显式消费者集合事务；不改写原单目标历史，不自动生成。 */
  inputRebindBatch?: AgentInputRebindBatchRecord;
  assetReplacement?: AgentAssetReplacementRecord;
  /** 跨run生产输出采用的消费者回执；只引用原生产者，不冒充本run生成。 */
  outputConsumerReceipts?: AgentOutputConsumerReceipt[];
  staticTextAdoption?: AgentStaticTextAdoptionRecord;
  /** 明确采用的原生绘画种子更新；旧记录缺省不补造，不触发执行。 */
  seedUpdate?: AgentSeedUpdateRecord;
  /** 明确采用的绘画尺寸参数包；同一事务同步节点与task，不触发生成。 */
  imageSizeUpdate?: AgentImageSizeUpdateRecord;
  videoDurationUpdate?:AgentVideoParameterUpdateRecord;
  /** 原Comfy节点所选模板/分支的单公开标量参数事务；不修改源模板或触发执行。 */
  comfyParameterUpdate?: AgentComfyParameterUpdateRecord;
  /** 原项目最近一次稳定持久化的恢复凭证；仅关联原ID，不回滚调用或复制旧run。 */
  projectCheckpoint?: AgentProjectCheckpointReceipt;
  groupInputAdoption?: AgentGroupInputAdoptionRecord;
  directorBinding?: AgentDirectorBinding;
  designBinding?: AgentDesignBinding;
  /** 当前对话已核对的设计合同；首次执行前绑定，重启后仍沿原ID准备。 */
  designRequest?: AgentDesignPrepareInput;
  contentPolicy?: AgentContentPolicy;
  textRouting?: AgentTextRoutingSnapshot;
  localExecutionScope?: AgentLocalExecutionScope;
  modelAdmission?: AgentModelAdmissionPolicy;
};
/** 真实规划调用的原始记录；accepted仅指计划通过本地校验，不表示执行或成品通过。 */
export type AgentPlanningReceipt={
 schemaVersion:1;id:string;runId:string;boardId:string;revision:number;model:string;protocol:string;startedAt:number;finishedAt?:number;
 status:'intent'|'received'|'invalid'|'accepted'|'unknown'|'unsubmitted'|'rejected';
 request:{system:string;messages:Array<{role:string;text:string}>;disableThinking:boolean;ollamaNumPredict:number;ollamaHeaderTimeoutMs:number;jsonSchema?:Record<string,unknown>};
 requestFingerprint:string;responseText?:string;responseFingerprint?:string;error?:string;
 /** 仅规划传输中断；显式重试以新意图关联旧记录，不退款或改写旧终态。 */
 interruption?:'timeout'|'network';retryOf?:string;
};

export type AgentSeedValue={present:false}|{present:true;value:number};
export type AgentSeedUpdateRecord={
 schemaVersion:1;id:string;runId:string;boardId:string;taskId:string;nodeId:string;
 phase:'prepared'|'seed_applied'|'board_saved'|'committed'|'abandoned'|'conflict';
 baseRevision:number;before:AgentSeedValue;after:AgentSeedValue;affected:string[];
 runSignature:string;boardBeforeSignature:string;boardAfterSignature:string;modelSignature:string;
 reason:string;preparedAt:number;finishedAt?:number;previous?:AgentSeedUpdateRecord;reversesId?:string;
};
export type AgentImageSizeValue=Pick<Partial<ImageGenData>,'size'|'width'|'height'|'aspect'|'resolution'>;
export type AgentImageCountValue={present:false}|{present:true;value:number};
export type AgentVideoDurationValue={duration:string};
export type AgentVideoAudioValue={present:false}|{present:true;value:boolean};
export type AgentVideoAspectValue={present:false}|{present:true;value:string};
export type AgentVideoDurationUpdateRecord=Omit<AgentImageSizeUpdateRecord,'before'|'after'|'parameter'|'phase'|'previous'|'targetModelSignature'>&{
 parameter?:'duration';before:AgentVideoDurationValue;after:AgentVideoDurationValue;targetModelSignature:string;
 phase:'prepared'|'duration_applied'|'board_saved'|'committed'|'abandoned'|'conflict';previous?:AgentVideoParameterUpdateRecord;
};
export type AgentVideoAspectUpdateRecord=Omit<AgentVideoDurationUpdateRecord,'parameter'|'before'|'after'|'phase'|'previous'>&{
 parameter:'aspect';beforeAspect:AgentVideoAspectValue;afterAspect:AgentVideoAspectValue;aspectPolicySignature:string;
 phase:'prepared'|'aspect_applied'|'board_saved'|'committed'|'abandoned'|'conflict';previous?:AgentVideoParameterUpdateRecord;
};
export type AgentVideoAudioUpdateRecord=Omit<AgentVideoDurationUpdateRecord,'parameter'|'before'|'after'|'phase'|'previous'>&{
 parameter:'audio';beforeAudio:AgentVideoAudioValue;afterAudio:AgentVideoAudioValue;audioPolicySignature:string;
 phase:'prepared'|'audio_applied'|'board_saved'|'committed'|'abandoned'|'conflict';previous?:AgentVideoParameterUpdateRecord;
};
export type AgentVideoParameterUpdateRecord=AgentVideoDurationUpdateRecord|AgentVideoAspectUpdateRecord|AgentVideoAudioUpdateRecord;
export type AgentImageSizeUpdateRecord=Omit<AgentSeedUpdateRecord,'before'|'after'|'phase'|'previous'>&{
 /** 精确选模证明；早期无此字段记录只保留，不回填或用于执行。 */
 targetModelSignature?:string;
 phase:'prepared'|'size_applied'|'board_saved'|'committed'|'abandoned'|'conflict';
 previous?:AgentImageSizeUpdateRecord;
}&({parameter?:'size';before:AgentImageSizeValue;after:AgentImageSizeValue}|{parameter:'count';before:AgentImageCountValue;after:AgentImageCountValue});
export type AgentComfyParameterValue={key:string;present:false}|{key:string;present:true;value:string|number|boolean};
export type AgentComfyParameterUpdateRecord=Omit<AgentSeedUpdateRecord,'before'|'after'|'phase'|'previous'|'modelSignature'>&{
 templateId:string;variantId?:string;before:AgentComfyParameterValue;after:AgentComfyParameterValue;
 phase:'prepared'|'parameter_applied'|'board_saved'|'committed'|'abandoned'|'conflict';
 templateSignature:string;parameterSignature:string;previous?:AgentComfyParameterUpdateRecord;
};

/** 智能合成：坐标均相对背景归一化，素材裁剪相对素材归一化。 */
export type ScenePoint = [number, number];
/** 顺序：左上、右上、右下、左下。 */
export type SceneQuad = [ScenePoint, ScenePoint, ScenePoint, ScenePoint];
export type SceneInput = { src: string; label: string; nodeId?: string; slot?: string };
/** 切线控制点为绝对归一化坐标；左右半宽以背景宽度为单位。 */
export type ScenePathPoint = { p: ScenePoint; in?: ScenePoint; out?: ScenePoint; left: number; right: number };
/** cols/rows 是顶点数量，points 按行排列。 */
export type SceneMesh = { cols: number; rows: number; points: ScenePoint[]; uv?: ScenePoint[] };
export type SceneStroke = { points: ScenePoint[]; radius: number; erase: boolean; space?: 'source' };
export type SceneRegion = {
  id: string; name: string; semantic: string; polygon: ScenePoint[]; holes: ScenePoint[][];
  quad?: SceneQuad; path?: ScenePathPoint[]; hidden?: boolean;
  /** 同一墙体或门柱的各朝向面共享分组；手调面不被自动分析覆盖。 */
  surfaceGroup?: string; manual?: boolean;
  /** 用户校准的实际面宽/高，单位厘米；模型不得从单照片猜测实测尺寸。 */
  sizeCm?: ScenePoint;
  /** 原图坐标的精细可见性蒙版；白色可贴、黑色保留遮挡。 */
  visibilityMask?: string;
  refinement?: string;
  /** 本地透视方向校准版本；人工四角不自动覆盖。 */
  planeCalibrationVersion?: number;
  positivePoints?: ScenePoint[]; negativePoints?: ScenePoint[];
};
export type SceneLayer = {
  id: string; name: string; source: SceneInput; mode: "free" | "plane" | "path" | "mesh";
  quad: SceneQuad; path: ScenePathPoint[]; mesh?: SceneMesh; regionId?: string;
  hidden: boolean; opacity: number; blend: "normal" | "multiply" | "screen";
  fill: "contain" | "cover" | "stretch" | "repeat"; repeat: ScenePoint; offset: ScenePoint;
  /** 单片水平镜像；alternate 为棋盘式正反交替。 */
  tilePattern?: 'normal' | 'mirror' | 'alternate';
  surfaceFit?: 'contain' | 'stretch' | 'repeat';
  /** 相对最近一次赋予或四角校准；几何以 quad 为准。 */
  editScale?: ScenePoint; editRotation?: number; lockScale?: boolean;
  /** 重复纹理只在平面内变换，不缩小铺满范围。 */
  editOffset?: ScenePoint; tileAspect?: number;
  flipX: boolean; flipY: boolean; crop: [number, number, number, number];
  brightness: number; temperature: number; feather: number;
  /** 前景抠图多边形以素材为坐标系；遮挡笔刷以背景为坐标系。 */
  sourcePolygon?: ScenePoint[]; strokes: SceneStroke[];
  manual?: boolean; placementKey?: string;
  /** 完整设计禁止自动裁剪与重复；旧稿缺省保留原有填充行为。 */
  preserveArtwork?: boolean;
  /** 同一原稿跨相邻面连续展开；uv 为原稿左右上下边界，不修改源图。 */
  surfacePatches?: { regionId: string; quad: SceneQuad; uv: [number,number,number,number] }[];
  suggestion?: { name: string; mode: SceneLayer['mode']; regionId?: string; quad?: SceneQuad; sourcePolygon?: ScenePoint[];
    fill?: SceneLayer['fill']; repeat?: ScenePoint; blend?: SceneLayer['blend'] };
};
export type SceneAnalysis = { regions: SceneRegion[]; summary: string; warnings: string[] };
export type SceneCompositeData = {
  lastEditReport?: LastEditReport;
  schemaVersion: 1; status: RunStatus; error?: string; progress?: string;
  background?: SceneInput; layers: SceneLayer[]; regions: SceneRegion[];
  /** 主背景/融合背景上的非破坏蒙版；仅影响本节点输出。 */
  backgroundStrokes?: SceneStroke[];
  /** 默认自由摆放，识别背景不再隐式请求产品布局。 */
  autoPlace?: boolean;
  /** Delete 移除本地引用；断线后清除，重新连线可重新加入。 */
  excludedInputs?: string[];
  /** background 保留旧稿首张背景，其余背景共同参与场景融合。 */
  extraBackgrounds?: SceneInput[]; backgroundMode?: "fusion" | "layout";
  backgroundLayout?: "horizontal" | "vertical" | "grid"; fusionModelId?: string;
  fusedBackground?: { src: string; key: string; width: number; height: number };
  fusionStatus?: RunStatus; fusionError?: string; fusionAttempt?: string;
  modelId?: string; autoAnalyze: boolean; analysisKey?: string; analysis?: SceneAnalysis;
  /** 可选第二视觉模型，检查同一批区域，不叠加区域列表。 */
  calibrationModelId?: string;
  analysisStatus?: RunStatus; analysisError?: string; analysisAttempt?: string;
  /** 默认 auto：较大立体对象遮挡时附带原背景，作为辅助结构参考。 */
  backgroundReferenceMode?: 'auto'|'always'|'never'; outputBackgroundReference?: string;
  promptExtra: string; outputPrompt?: string; result?: string; outputKey?: string;
  /** 最终合成图的视觉复核失败时仍可输出，明确提示使用位置规则说明。 */
  outputDescriptionWarning?: string;
  outputSize?: { width: number; height: number }; inputsBound?: boolean;
  needsCalibration?: boolean;
};

export type SearchHit = { title: string; url: string; snippet: string };

/** 创作助手首批画布计划：仅普通提示词与生图分支，不代表已生成。 */
export type CanvasBranchPlan = {
  summary: string;
  nodes: { ref: string; kind: "prompt" | "imageGen"; note: string; data: Record<string, unknown> }[];
  edges: { from: string; to: string; port: "text" | "image" }[];
  branches: { id: string; title: string; promptRef: string; outputRef: string }[];
};
export type CanvasPlanSnapshot = { boardId: string; signatures: Record<string, string> };
export type CanvasPlanRecord = {
  schemaVersion: 1;
  taskId: string;
  boardId: string;
  goal: string;
  planRevision: number;
  status: "preview" | "applying" | "applied" | "cancelled";
  createdAt: number;
  updatedAt: number;
  plan: CanvasBranchPlan;
  snapshot: CanvasPlanSnapshot;
  sourceNodeId: string;
  model: { key: string; name: string; protocol: string };
  aspect: string;
  resolution: string;
  nodeIds: Record<string, string>;
  /** 专用 Photoshop 单项编辑；保留真实冻结素材，不扩宽助手的三分支入口。 */
  origin?: { kind: 'photoshop-image-edit'; jobId: string; inputAssetId: string; inputSha256: string; inputRevision: number; taskType?: 'image-edit'|'subject-mask'|'reference-style'|'texture'; referenceAssetId?:string; referenceSha256?:string };
  execution?: CanvasExecution;
  videoStage?: { nodeId: string; referenceId: string; candidateId: string; duration: number };
};

/** 持久执行账本：提交意图先落盘，未知结果不自动重试。 */
export type CanvasAttempt = {
  id: string; nodeId: string; signature: string; startedAt: number;
  status: "submitted" | "done" | "failed" | "unknown" | "blocked";
  assetIds: string[]; error?: string;
};
export type CanvasCandidate = { id: string; nodeId: string; assetId: string; kind: "image" | "video"; attemptId: string };
export type CanvasExecution = {
  status: "running" | "paused" | "review" | "failed" | "unknown";
  attempts: CanvasAttempt[]; candidates: CanvasCandidate[]; selectedId?: string;
  authorizations?: { id: string; revision: number; confirmedAt: number; steps: { nodeId: string; signature: string; model: string; cost?: number; subscription: boolean }[] }[];
};

export type ChatMsg = {
  role: "user" | "assistant";
  text: string;
  images?: string[];
  reasoning?: string;
  sources?: SearchHit[];
};

/* ---------------- Agent 模式（侧边创作助手：聊天 / 搜索 → 抉择 → 生图/生视频） ---------------- */
export type AgentStepKind = "search" | "think" | "ask" | "image" | "video" | "tool";

/** 一次工具调用的过程轨迹（展示在助手消息里） */
export type AgentStep = {
  id: string;
  kind: AgentStepKind;
  /** 展示文案，如「搜索：赛博朋克 参考」 */
  text: string;
  status: "running" | "done" | "error";
};

export type AgentResult = { kind: "image" | "video"; src: string; prompt?: string };

/** Agent 向用户发起的抉择（点选项或自由输入回答） */
export type AgentQuestion = { text: string; options: string[]; answer?: string };

/** 本轮视频参考保存原素材地址，不保存视频编码。 */
export type AgentMediaAttachment = { kind: "video"; src: string; name: string; dur?: number };

export type AgentMsg = {
  /** 同一对话委托的原持久任务；进度从原账本读取，不复制一套状态。 */
  agentRunId?: string;
  id: string;
  role: "user" | "assistant";
  text: string;
  /** 用户附带的参考图（dataURL） */
  images?: string[];
  /** 本轮视频参考；旧对话缺省为空。 */
  media?: AgentMediaAttachment[];
  /** 本轮生成是否允许使用图片参考；缺省沿用自动策略。 */
  referenceMode?: "auto" | "none";
  /** 助手消息的思考过程（聊天模式，可折叠展示） */
  reasoning?: string;
  /** 回复格式等技术记录，只在消息的折叠详细记录中展示，不作为正文或语音朗读。 */
  details?: string;
  /** 过程轨迹：搜索 / 思考 / 提问 / 生成 */
  steps?: AgentStep[];
  question?: AgentQuestion;
  /** 生成结果（内联展示，同时已收录资产库） */
  results?: AgentResult[];
  /** 这条助手消息由哪种模式产生：决定用哪种气泡渲染，切换面板模式后历史不会变形/消失 */
  kind?: "chat" | "agent" | "edit";
  time: number;
};

/** 元素工坊识别出的元素角色（elemMeta 挂在拆解产物图片节点上，驱动「元素重绘 / 改字」入口） */
export type ElementRole = "text" | "subject" | "logo" | "decoration";

/** 元素拆解的输出规格；毫米是用户指定画板尺寸，不从效果图推测工程尺寸。 */
export type ElementFlatOptions = {
  view: "front" | "back" | "bottom";
  backColor: string; bottomColor: string; background: string; transparent: boolean;
  width: number; height: number; unit: "px" | "mm"; dpi: number; modelId?: string;
};

/** 快速拆件与海报精修分别保存草稿，共用图片节点、模型与资产库。 */
export type QuickElementConfig = {
  modelId?: string; resolution: 'original' | '2K' | '4K'; quality: string;
  view: 'original' | 'front';
};
export type ElementAlphaCheck = {
  kind: 'empty' | 'opaque' | 'soft-only' | 'transparent';
  transparentFraction: number; visibleFraction: number; message: string;
};
export type QuickElementResult = {
  /** 分段毫秒数仅用于诊断，不参与重绘指纹。 */
  timings?: {preprocessMs:number;modelMs:number;checkMs:number;removeTextMs:number;totalMs?:number};
  mask?: {mode: 'auto' | 'none' | 'rect' | 'roundRect' | 'ellipse' | 'circle'; inset: number; radius: number; feather: number};
  maskHint?: 'full-bleed';
  textResiduals?: string[]; textCheckError?: string;
  /** 本次去字路线和守门结果，不参与重绘指纹。 */
  textRemoval?: {method:'model-regions'|'lama'|'model-inpaint'; extraCalls:number; modelId?:string; coverage?:number; message?:string; lamaBlurred?:boolean; policy?:'auto'|'local';
    blur?:{suspected:boolean;novelFraction:number;novelPatchFraction?:number;innerTexture:number;ringTexture:number;textureRatio:number;samples:number;ringSamples:number;reasons:string[]}};
  src: string; rawSrc: string; width: number; height: number;
  alpha: ElementAlphaCheck; inputFingerprint: string; meetsTarget: boolean;
  requestedSize?: string; requestedResolution?: string; notice?: string;
  method: 'crop' | 'redraw' | 'text-only'; model?: string; reviewed?: boolean;
  allowLowerResolution?: boolean; publishedNodeId?: string;
};
export type QuickElementItem = {
  /** 就绪结果的识别框缺省锁定；显式解锁不参与重绘指纹。 */
  boxUnlocked?: boolean;
  /** 描述的识别范围与 AI 原名；不参与重绘指纹，合并后以组合框为基准并清除原名。 */
  describedBox?: [number, number, number, number]; describedName?: string;
  /** 蒙版仅作后处理，不参与重绘指纹。 */
  mask?: {mode: 'auto' | 'none' | 'rect' | 'roundRect' | 'ellipse' | 'circle'; inset?: number; radius?: number; feather?: number};
  id: string; name: string; role: ElementRole; description: string; text?: string;
  /** 缺省保留位图；仅 editable 参与新的重绘指纹。 */
  textMode?: 'raster' | 'editable';
  spec?: {appearance: string; colors: string; shape: string; material: string; text: string; completion: string; extra: string; source: 'ai' | 'user'};
  box: [number, number, number, number]; selected: boolean;
  fgBox?: [number, number, number, number];
  placement?: {box: [number, number, number, number]; alpha?: [number, number, number, number]; fit: 'contain' | 'stretch'; deviation: number; manual?: boolean};
  status: 'idle' | 'running' | 'done' | 'failed' | 'stopped'; error?: string;
  config?: Partial<QuickElementConfig>; result?: QuickElementResult;
  previousResults?: QuickElementResult[];
  /** 单件矢量草稿以拆件作业为宿主，位图结果及重绘指纹保持独立。 */
  vectorRebuild?: VectorRebuildDraft;
  vectorRebuildHistory?: unknown[];
  textConversion?: {baseSrc: string; mode: 'bitmap' | 'editable'; texts: PosterText[]; ignored?: PosterOcrCandidate[]; colorCandidates?: Record<string, string[]>;
    /** 缺省 result 兼容 P4；sheet 的文字坐标为总稿原像素。 */
    source?: 'sheet' | 'result'; sourceSize?: PosterSize; sheetBox?: PosterBox; ocrError?: string; mergeOcrPending?: boolean;
    textOnly?: boolean; textOnlyResidualRatio?: number; mergeOcrChecked?: boolean;
    candidate?: {src: string; residuals: string[]; adopted: boolean};
    rendered?: Array<{src: string; box: PosterBox; text: PosterText; bitmapFallback?: boolean}>};
};
export type QuickElementJob = {
  /** 残字补救只属于本次作业；缺省自动，不参与重绘指纹。 */
  textRepairPolicy?: 'auto' | 'local';
  /** 拆件流程最近停留的步骤；①可随时查看，不覆盖后续工作进度。 */
  step?: 2 | 3 | 4 | 5;
  version: 1; id: string; boardId: string; sourceNodeId: string; sourceSrc: string;
  sourceSize: {width: number; height: number}; revision: number;
  requirements: string; recognitionModelId?: string; planError?: string; config: QuickElementConfig;
  items: QuickElementItem[];
  origin?: {nodeId: string; src: string}; useOriginRef?: boolean;
  detection?: 'local' | 'ai' | 'manual';
  assembly?: {groupId?: string; outputScale: 1 | 2 | 4; background: 'sampled' | 'transparent'; backgroundColor?: string; fingerprint: string; order?: string[]; hidden?: string[]; warnings?: Record<string,string>};
};

export type PosterSize = { width: number; height: number };
export type PosterOcrCandidate = {text:string;polygon:Array<[number,number]>;confidence:number|null;dismissed?:boolean};
export type PosterFont = {postScriptName:string;family:string;label:string;weight?:number;style?:'normal'|'italic';filePath?:string};
export type PosterEffect = 'shadow'|'glow'|'reflection';
export type PosterPlanLayer = {id:string;name:string;description:string;role:PosterLayer['role'];box:PosterBox;text?:string;productId?:string;effect?:PosterEffect;attachments?:string[];positivePoints?:Array<[number,number]>;negativePoints?:Array<[number,number]>;transparentMaterial?:boolean};
export type PosterRecognitionConfig = {modelId?:string;reviewerIds?:string[]};
export type PosterRecognitionModel = {key:string;label:string;revision?:string};
export type PosterRecognitionReport = {
  fingerprint:string;
  candidates:Array<PosterRecognitionModel & {layers?:PosterPlanLayer[];error?:string;inputFingerprint?:string}>;
  notes:string[];
};
export type ComfyImageOutput = {nodeId:string;batchIndex:number;src:string;promptId:string};
export type PosterBox = [number, number, number, number];
export type PosterMatrix = [number, number, number, number, number, number];
export type PosterStage = 'draft' | 'analyzing' | 'review_text' | 'decomposing' | 'repairing' | 'typesetting' | 'review_result' | 'exporting' | 'completed' | 'failed' | 'cancelled';
export type PosterIssue = { code: string; severity: 'info' | 'review' | 'error'; layerId?: string; message: string; resolved: boolean };
export type PosterText = {
  source?: 'sheet' | 'result';
  orientation?: 'horizontal' | 'vertical';
  oldPixelsCleared?:boolean;
  id: string; rawText: string; confirmedText: string; confirmed: boolean;
  /** 原图像素；不是屏幕或归一化坐标。 */
  sourceBox: PosterBox; sourcePolygon: Array<[number, number]>; confidence: number | null;
  fontPostScriptName: string;
  /** 浏览器使用字体族名，PSD使用PostScript名称；缺省时尝试后者。 */
  fontFamily?: string; fontWeight?:number; fontStyle?:"normal"|"italic";
  /** 拆件自动匹配的本机候选与缺字体现用提示，不参与重绘指纹。 */
  partsFontCandidates?: string[]; partsFontNotice?: string;
  /** confirmed 也由自动排字设置；人工校对单独记录，不能被合并 OCR 改写。 */
  textManual?: boolean;
  partsOcrOrigin?: 'sheet' | 'part' | 'merged'; partsOcrClipped?: boolean;
  partsOcrConflict?: {previous:PartOcrReading;incoming:PartOcrReading;selected:'previous'|'incoming';reason:'manual'|'crop-edge'|'confidence'|'context'|'manual-choice'};
  /** 缺省视为旧稿人工值；仅显式 false 的自动值允许批量重新匹配。 */
  fontManual?: boolean; colorManual?: boolean;
  fontSizePx: number; lineHeightPx: number; letterSpacingPx: number; color: string;
  align: 'left' | 'center' | 'right'; rotationDeg: number;
  /** 尺寸及基线均为最终输出像素；transform 为局部文字到输出画布的变换。 */
  baselinePx: number; transform: PosterMatrix;
  mode: 'editable' | 'raster-preserved'; fontConfirmed: boolean;
};
/** 两份 OCR 只保存文案与定位，不复制字体、颜色或候选位图。 */
export type PartOcrReading = Pick<PosterText,'rawText'|'confirmedText'|'confidence'|'sourceBox'|'sourcePolygon'|'orientation'|'rotationDeg'|'fontSizePx'|'lineHeightPx'|'baselinePx'|'transform'|'partsOcrOrigin'|'partsOcrClipped'>;
export type PosterLayer = {
  /** 光效与实体分开处理；主体附属品默认随主体保留，人工另列层时排除重复。 */
  effect?:PosterEffect;
  attachments?:string[];
  /** 附属层关联的主体 id；保留独立像素，移动与 PSD 图层链接跟随主体。 */
  productId?:string;
  /** 独立查看并确认当前像素无夹带、无重复且补齐完整；换图后签名失效。 */
  isolationReviewed?:string;
  /** 原像素文字块对应的文字；重建该条文字时只隐藏这一块。 */
  sourceTextId?:string;
  visibilityBeforeTextReplacement?:boolean;
  id: string; name: string; role: 'text' | 'subject' | 'logo' | 'decoration' | 'background';
  src: string; box: PosterBox; zIndex: number; visible: boolean;
  origin: 'original' | 'ming' | 'repaired' | 'text-render'; sourceHash: string;
  inferred: boolean; adopted: boolean; textId?: string;
};
export type PosterRepairConfig = { method:'telea'|'lama'|'erase'|'model'|'qwen21'; operation?:'repair'|'replace'|'regenerate'; base?:'layer'|'candidate'|'original'; modelId?:string; resolution:'original'|'2K'|'4K'; quality:string; prompt:string };
export type PosterRepairCandidate = {src:string;maskSrc:string;method:string;baseSrc?:string;inputSrc?:string;model?:string;diagnostic?:ImageResultDiagnostic;config?:PosterRepairConfig;createdAt?:number};
export type PosterJob = {
  splitEngine?:'ming'|'sam2'|'grabcut';
  splitWarnings?:string[];
  recognitionConfig?:PosterRecognitionConfig;
  recognition?:PosterRecognitionReport;
  recognitionReviewed?:string;
  separationReviewRequired?:boolean;
  separationTextFingerprint?:string;
  layerRepairConfigs?:Record<string,PosterRepairConfig>;
  repairConfig?:PosterRepairConfig;
  /** 去字底图与文字区域一致时复用 OCR 复检，任意相关修改都会失效。 */
  residualCheckFingerprint?:string;
  /** 保留原透明画布边界，避免模型把透明底变成不透明背景。 */
  preserveSourceAlpha?:boolean;
  schemaVersion: 1; id: string; boardId: string; sourceNodeId: string; sourceHash: string;
  inputRevision: number; revision: number; stage: PosterStage;
  sourceSize: PosterSize; inferenceSize: PosterSize; outputSize: PosterSize;
  sourceToInference: PosterMatrix; inferenceToOutput: PosterMatrix;
  layers: PosterLayer[]; texts: PosterText[]; issues: PosterIssue[];
  sourceSrc?: string; plan?: PosterPlanLayer[]; seed?: number; promptId?: string;
  partialOutputs?: ComfyImageOutput[];
  repairCandidates?: Record<string, PosterRepairCandidate | undefined>;
  /** 每层首次修补前的像素及后续候选；重拆层时清空，资产不删除。 */
  repairVersions?:Record<string,PosterRepairCandidate[]>;
  previewSrc?: string;
  originalTextCleared?: boolean;
  inferenceTier?:512|1024;
  decompositionFingerprint?:string;
  modelRevision?: string; workflowFingerprint?: string; layerPlanFingerprint?: string;
  planSkillFingerprint?: string; ocrRevision?: string; repairRevision?: string;
  completedStages: Partial<Record<PosterStage, { fingerprint: string; assetIds: string[] }>>;
};

/** 最近一次图片编辑的实际尺寸；模型尺寸与本地合成尺寸分别记录。 */
export type LastEditReport = {
  op: "inpaint" | "outpaint";
  model: string;
  source: { w: number; h: number };
  output: { w: number; h: number };
  result: { w: number; h: number };
  composited: boolean;
  reason?: string;
};

/** 表情包本地拆分说明；保留裁切位置，供检查和结果提示。 */
export type StickerSplitInfo = {
  method: "object" | "grid"; reason?: string; background: "transparent" | "key"; keyColor?: "#00FF00" | "#FF00FF";
  index?: number; rect?: { x: number; y: number; w: number; h: number }; offset?: { x: number; y: number };
  transparentRatio?: number; edgeChangedPixels?: number; edgeMaxDifference?: number;
};

export type ImageData = {
  /** 当前结果来自本机测试服务商；独立保存，不随之后选模变化。 */
  resultTestModel?: boolean;
  /** 纯本地配字的实际字体/尺寸，用于结果悬停说明与溯源。 */
  caption?: { sourceNodeId: string; text: string; fontUsed: string; fontSize: number; box: { x: number; y: number; w: number; h: number };
    lines?: Array<{ text: string; x: number; y: number; width: number }>; captionStyle?: 'default' | 'cartoon'; fontFallback?: boolean;
    color?: string; strokeColor?: string; strokeWidth?: number; bold?: boolean };
  reportDetail?: string;
  /** 本地背景重建的模型与实际评估；可选字段兼容旧画布，像素仍以 src 为真源。 */
  backgroundRepair?: import('./backgroundRepairLegacy').BackgroundRepairInfo;
  /** 本地模糊锐化输出；原图保持不变。 */
  blurSharpen?: { schemaVersion: 1; sourceNodeId: string; mode: 'blur' | 'sharpen'; radius: number; amount: number; local: boolean; elapsedMs: number; radiusPx: number; featherPx: number };
  stickerSplit?: StickerSplitInfo;
  lastEditReport?: LastEditReport;
  /** 首次多步骤委托的上传来源；原图片字节/批次身份随节点保存，不代表模型生成。 */
  conversationAttachment?: { schemaVersion: 1; boardId: string; conversationId: string; batchId: string; createdNodeIds: string[]; index: number; sha256: string; byteLength: number; mime: string; width: number; height: number };
  quickElementJob?: QuickElementJob;
  partsSource?: {sourceNodeId: string; itemId: string};
  quickElementSource?: {sourceNodeId: string; itemId: string; width: number; height: number; method: QuickElementResult['method']};
  /** 文字语义为真源，src 仅为派生的预览缓存；旧节点不补造文字数据。 */
  posterText?: PosterText;
  posterLayerId?: string;
  /** 采用海报后的产品联动标识，仅在同一海报组内生效。 */
  posterProductId?: string;
  /** 立体转平面矢量的溯源；与抠图图层元数据分开。 */
  planarSheet?: { sourceNodeId: string; prompt: string; modelId?: string; width: number; height: number; linked?: boolean };
  status: RunStatus;
  error?: string;
  src?: string;
  name?: string;
  /** 元素工坊拆解产物的元数据：有它 = 这是一个图层元素节点（透明 PNG），role=text 时 text 存识别出的原文；box 存原图归一化位置（按原位拼回/PSD 原位导出用） */
  elemMeta?: { role: ElementRole; text?: string; box?: [number, number, number, number] };
  /** 分镜组切片：渲染输入口，原图 → 切片的连线可见（纯溯源展示，不参与取值） */
  flatMeta?: ElementFlatOptions & { sourceNodeId: string; elementName: string; pixelWidth: number; pixelHeight: number };
  storyTile?: boolean;
  /** 切片显示尺寸：整组共用缩放，避免各节点按比例独立缩放而错缝。 */
  tileSize?: { w: number; h: number };
};

/** 视频源节点：承载本地/生成的视频（对标图片节点）。src 在 Tauri 下为资产文件的 asset: URL（跨重启有效），浏览器预览为 blob URL（会话内有效） */
export type VideoData = {
  /** 当前结果来自本机测试服务商；独立保存，不随之后选模变化。 */
  resultTestModel?: boolean;
  /** 首次委托上传的视频来源，保留原素材地址与字节校验。 */
  conversationAttachment?: { schemaVersion: 1; boardId: string; conversationId: string; batchId: string; createdNodeIds: string[]; index: number; sha256: string; byteLength: number; mime: string; src: string; name: string; dur?: number };
  status: RunStatus;
  error?: string;
  src?: string;
  name?: string;
  /** 时长（秒，导入时测得，供角标显示） */
  dur?: number;
};

/** 音频源节点：本地音频文件（配乐/配音/参考音频）。src 在 Tauri 下为资产文件的 asset: URL */
export type AudioData = {
  status: RunStatus;
  error?: string;
  src?: string;
  name?: string;
  /** 时长（秒） */
  dur?: number;
};

/** 生成音频：TTS 朗读 / 音乐生成（音频模型角色；OpenAI /audio/speech 或自定义协议） */
export type AudioGenData = {
  status: RunStatus;
  error?: string;
  /** 朗读文本 / 音乐描述（留空自动取上游文本，含分镜台词） */
  text: string;
  /** 音色（openai 协议的 voice 字段，如 alloy；自定义协议用 {{voice}} 占位） */
  voice?: string;
  resultUrl?: string;
  progress?: string;
  modelId?: string;
  /** 由备用模型生成时记录其名（徽标展示） */
  fallbackModel?: string;
};

/** 视频配音：上游视频 + 音频 → 本地重编码，把音频混入/替换原声 */
export type VideoDubData = {
  status: RunStatus;
  error?: string;
  /** replace = 替换原声（默认）；mix = 与原声混合 */
  mode: "replace" | "mix";
  resultUrl?: string;
  progress?: string;
};

/** 视频放大：用户本机 ComfyUI SeedVR2，原视频与原帧率保留。 */
export type VideoEnhanceData = {
  status: RunStatus;
  error?: string;
  resolution: number;
  ditModel?: string;
  batchSize: number;
  keepAudio: boolean;
  /** 默认保留模型缓存；主动开启后调用 ComfyUI /free。 */
  freeAfter?: boolean;
  resultUrl?: string;
  resultW?: number;
  resultH?: number;
  elapsedMs?: number;
  progress?: string;
  progressPct?: number;
  reportDetail?: string;
};

export type AppliedPromptSkill = { id: string; name: string; version: string; instruction: string };

export type PromptData = {
  status: RunStatus;
  error?: string;
  text: string;
  optimizing?: boolean;
  editorWidth?: number;
  editorHeight?: number;
  appliedSkills?: AppliedPromptSkill[];
};

export type ChatData = {
  status: RunStatus;
  error?: string;
  messages: ChatMsg[];
  draft: string;
  webSearch: boolean;
  showThinking: boolean;
  modelId?: string;
};

/** 九宫格抽卡整图画幅：N×N 等分网格的每格比例恒等于整图比例，选横屏/竖屏跟随目标视频画幅 */
export type GridAspect = "16:9" | "9:16" | "1:1";

/** 请求阶段耗时（毫秒）；轮询与结果下载单独记录。 */
export type ImageRequestTiming = {
  prepareMs: number;
  requestMs: number;
  bodyMs: number;
  downloadMs?: number;
  pollMs?: number;
  /** 可观测的实际 HTTP 提交次数；Codex / 自定义执行器仅提供整段耗时。 */
  attempts?: number;
  retryReason?: string;
  responseBytes?: number;
  /** Largest streamed JSON response, as observed by the webview after HTTP headers. */
  largestBody?: { bytes: number; chunks: number; firstChunkMs: number; maxGapMs: number; streamMs: number; parseMs: number };
  postMs?: number;
  totalMs?: number;
};

/** 用户所选与实际请求分开冻结；旧 requested 字段仍表示适配器采用的值。 */
export type ImageRequestSpec = {
  requestedSize?: string; requestedResolution?: string;
  requestedAspect?: string;
  selectedAspect?: string; selectedResolution?: string;
  requestSpecKnown?: boolean;
  protocolId?: string; protocolName?: string;
  fixedParameters?: ('aspect' | 'resolution')[];
};
/** 随一次结果保存，不跟随用户随后修改的参数。 */
export type ImageResultDiagnostic = ImageRequestSpec & {
  actual: { w: number; h: number } | null;
  notice?: string;
  timing?: ImageRequestTiming;
  alpha?: { requested: boolean; transparentFraction: number | null };
};
export type PromptOutputDiagnostic = {
  reasoningChars: number; removedThinking: boolean; outputChars: number;
};

export type ImageGenData = {
  creativeContext?: import("./workbenchCreative").CreativeContextData;
  workbenchRemote?: WorkbenchImageRemote;
  workbenchDelivery?: {
    id: string;
    boardId: string;
    nodeId: string;
    outputs: string[];
    prompt: string;
    model: string;
    gen?: AssetGenMeta;
    testModel?: true;
    durationMs?: number;
    delivered?: true;
  };
  /** 当前结果来自本机测试服务商；独立保存，不随之后选模变化。 */
  resultTestModel?: boolean;
  /** 最新一条修改，与完整提示词分开保存；提示词留空时继续使用上游正文。 */
  promptModification?: string;
  /** 编辑只发修改原文；再次重画时恢复这份完整原始提示词。 */
  generationPrompt?: string;
  lastEditReport?: LastEditReport;
  background?: "transparent";
  /** 智能合成上游的说明默认与本节点手写要求一起发送。 */
  useScenePrompt?: boolean;
  resultDiagnostics?: ImageResultDiagnostic[];
  /** 编辑节点保留修改原文，重试不注入整图风格模板。 */
  imageOperation?: "generate" | "edit";
  /** 助手确认时冻结的参考图；重试直接读取，避免复制参考节点或重跑旧生成。显式上游图片优先。 */
  referenceImages?: string[];
  progress?: string;
  /** Codex：不沿用参考图片的历史会话。 */
  newConversation?: boolean;
  status: RunStatus;
  error?: string;
  prompt: string;
  /** 通用家族预设尺寸（"default" = 跟随服务商配置） */
  size: string;
  count: number;
  results: string[];
  picked: number;
  modelId?: string;
  /** 创意度 0-100（仅图生图生效）：低 = 忠于参考图微调；高 = 大胆重新演绎。50 = 不干预 */
  creativity?: number;
  /** Nano Banana：宽高比（auto/1:1/16:9…） */
  aspect?: string;
  /** 目标像素（百万）：与 aspect 一起换算宽高写入工作流（模板的 megapixels/宽/高参数） */
  resolutionMP?: number;
  /** Nano Banana：分辨率档（1K/2K/4K） */
  resolution?: string;
  /** GPT Image：质量（auto/high/medium/low） */
  quality?: string;
  /** GPT Image 2.6：输出格式；缺省 = 静态图片（与旧节点一致）。gif/svg 只在 gptImage26Features 支持时发送 */
  outputFormat?: "png" | "gif" | "svg";
  /** GPT Image 2.6 动图：帧数 2–16，缺省按官方默认 9 */
  gifFrameCount?: number;
  /** GPT Image 2.6 动图：每帧时长（毫秒，20–2000），缺省按官方默认 200 */
  gifFrameMs?: number;
  /** GIF 单帧尺寸：缺省自动；inherit 沿用节点尺寸。 */
  gifSize?: "auto" | "inherit";
  /** SVG 作者文本模型；缺省不指定，由账号默认处理。 */
  svgModel?: string;
  svgReasoning?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
  /** GPT Image 2.6：画面复杂度；缺省 = 不发送，由模型按默认（官方说明为 high）处理 */
  complexity?: "low" | "medium" | "high";
  /** GPT Image / 通用：自定义宽高（同时填写才生效） */
  width?: number;
  height?: number;
  /** 提示词语言：zh 原文直发（默认）/ en 生成前先译成英文 */
  lang?: "zh" | "en";
  /** 并行请求数 1-3：同参数同时发多条，结果合并到 results（中转站普遍支持并发） */
  parallel?: number;
  /** 随机种子：锁定后同提示词+同参数可复现；不填 = 每次随机（仅支持的家族生效，如 seedream/flux/qwen/万相） */
  seed?: number;
  /** 负向提示词：描述不想出现的内容（如"多余手指、文字、低质量"），支持的家族生效 */
  negative?: string;
  /** 由备用模型生成时记录其名（徽标展示）；undefined = 主模型生成 */
  fallbackModel?: string;
  /** 九宫格抽卡：记录所用模板 id（gridPresets），供「更多 → 九宫格抽卡」重开时恢复切分入口 */
  gridPresetId?: string;
  /** 九宫格抽卡：整图画幅（N×N 等分网格每格比例 = 整图比例，故画幅应跟随下游视频画幅）；默认 16:9 */
  gridAspect?: GridAspect;
  /** 表情模板的表情顺序与实际背景方式；不写入全局设置。 */
  stickerExpressions?: string[];
  /** 本地批量配字；空项跳过，模型只绘制表情。 */
  stickerCaptions?: string[];
  stickerCaptionPosition?: "bottom" | "top";
  stickerCaptionStyle?: "default" | "cartoon";
  stickerSubject?: string;
  stickerBackground?: "transparent" | "key";
  stickerKeyColor?: "#00FF00" | "#FF00FF";
  /** 历次出图记录（最近 10 次） */
  history?: GenHistoryEntry[];
};

export type WorkbenchImageRemote = {
  id: string;
  boardId: string;
  nodeId: string;
  prompt: string;
  modelLabel: string;
  modelKey: string;
  inputRevision: number;
  visualDesign?: AssetGenMeta["visualDesign"];
} & (
  | { platform: "nas"; space: string }
  | { platform: "desktop"; job?: DirectorRemoteProviderJob }
);

/** 放大方式唯一清单，节点面板与批量入口共用；纯元数据，不依赖 store/UI。 */
export const ENHANCE_ENGINES = [
  { value: 'local', label: '本地放大', desc: '默认 · 保留文字、色块与原图结构', icon: 'upscale', desktopOnly: true },
  { value: 'vosr', label: 'VOSR 超分', desc: '通过本机 ComfyUI 运行，保留透明，需要显卡、VOSR 插件与权重', icon: 'superResolution', desktopOnly: true },
  { value: 'seedvr', label: 'SeedVR2 增强', desc: '通过本机 ComfyUI 运行，细节最好，需要显卡', icon: 'sparkles', desktopOnly: true, retired: true },
  { value: 'vector', label: '矢量放大', desc: '线稿、平面色块；照片和复杂渐变会被拦下', icon: 'vector', desktopOnly: true },
  { value: 'hybrid', label: '分区放大（实验）', desc: '照片与渐变用像素，文字与平面色块用矢量；质量守门不过会退回本地放大，目前多数海报会退回', icon: 'layers', desktopOnly: true, retired: true },
  { value: 'model', label: '模型重绘', desc: '用绘画模型重画细节，按次计费；会改动细节，适合想要更精致的效果', icon: 'brush', desktopOnly: false },
] as const;
export type EnhanceEngine = typeof ENHANCE_ENGINES[number]['value'];

/** 只控制图片新入口和重新执行；历史参数、签名、成品与视频能力不迁移。 */
export const isEnhanceEngineRetired = (value: unknown): boolean => ENHANCE_ENGINES.some(engine => engine.value === value && 'retired' in engine && engine.retired);
export function assertEnhanceEngineActive(value: unknown): void {
  const retired = ENHANCE_ENGINES.find(engine => engine.value === value && 'retired' in engine && engine.retired);
  if (retired) throw Error(retired.label + '已下架，请改用本地放大（local）');
}

/** 超清放大（本地 DirectML 超分）节点数据 — 非破坏：输出是新资产，原图不动 */
export type EnhanceLocalData = {
  /** 实际模型重绘结果来自本机测试服务商，与之后的模型选择独立保存。 */
  resultTestModel?: boolean;
  /** 缺省沿用本地放大；参数仅存节点，不改全局设置。 */
  engine?: EnhanceEngine;
  /** 仅 VOSR：缺省关闭；轻/中档只向皮肤区域补充有限亮度细纹。 */
  skinTexture?: 'off' | 'light' | 'medium';
  /** 0–1；留空使用档位默认强度，0 明确跳过。 */
  skinTextureStrength?: number;
  /** 原图坐标的白色选区 PNG，绑定原图；运行时缩放到底图尺寸。 */
  skinTextureMask?: { src: string; source: string; width: number; height: number };
  /** 本次结果快照；切换待运行参数后仍展示实际处理情况。 */
  skinTextureResult?: {
    tier: 'light' | 'medium'; applied: boolean;
    reason: import('./skinTextureLocal').SkinTextureReason | 'error'; message: string;
    faceCount: number; skinPixels: number; lumaHfRmsBefore: number; lumaHfRmsAfter: number;
    model: string; amount: number; textureGain: number; residualCap: number;
    timings: import('./skinTextureLocal').SkinTextureTimings;
    /** 原生失败未返回统计时为 false；不能把内部零初值显示成实测。 */
    metricsAvailable?: boolean;
    observedMs?: number;
    preview?: { before: string; after: string; rect: { x: number; y: number; w: number; h: number } };
    previewMessage?: string;
  };
  /** 模型重绘的绘画模型；空值跟随全局 image 默认，不与本地 modelId 混用。 */
  imageModelId?: string;
  /** 模型重绘侧重，缺省沿用细节纹理。 */
  modelFocus?: EnhanceParams["focus"];
  seedvrDitModel?: string;
  vectorColorCount?: 8 | 16 | 24 | 32;
  /** 适用性拒绝是正常筛查，不是运行故障。 */
  blockedReason?: string;
  lastEditReport?: LastEditReport;
  status: RunStatus;
  error?: string;
  /** 质量预设：极速(SPAN 单模型) / 海报·文化墙(Nomos+Lite 融合) / 专业印刷(保真融合+大重叠+无损容器) / 人像(RealPLKSR+人脸分支) */
  preset: "fast" | "balanced" | "professional" | "portrait";
  /** 目标长边：4k=3840 / 8k=7680 / 16k=15360；或自定义像素；或印刷物理尺寸(mm+DPI) */
  target: "4k" | "8k" | "16k" | { longEdge: number } | { mode: "print"; wMm: number; hMm: number; dpi: number };
  /** 本地模型注册表 id（留空 = 默认主模型） */
  modelId?: string;
  /** 输入 tile 边长（0 = 自动，按预设） */
  tileSize: number;
  /** 细节强度 0-100：0=自动（按内容模式查表），>0 手动覆盖双模型融合权重 detailWeight */
  detailStrength: number;
  /** 内容模式：决定细节模型融合权重查表行（面板「高级」里可调） */
  contentMode: "auto" | "photo" | "illustration" | "poster" | "portrait";
  /** 最近一次结果的内容判断；不覆盖用户选择，旧节点可缺省 */
  detectedContentType?: "photo" | "illustration" | "poster";
  /** 去压缩（1x-DeJPG 预处理）：auto=jpegScore>0.3 时自动跑；off=关闭；on=强制 */
  dejpeg?: "auto" | "on" | "off";
  /** 人脸处理：identity=原貌保护（默认，不生成五官）；faceup=FaceUpDAT ROI；gfpgan/codeformer=生成式修复 */
  faceRestore?: "identity" | "faceup" | "gfpgan" | "codeformer";
  /** 输出容器位深：8=普通；16=便于后续编辑的 16 位容器（模型源采样仍为 8 位，仅 PNG/TIFF 生效） */
  bitDepth?: 8 | 16;
  outputFormat: "png" | "jpeg" | "tiff";
  // 运行态（result:true 写回，不增 rev）
  progress?: string;
  progressPct?: number;
  /** 输出图（assetUrl，跨重启有效） */
  result?: string;
  resultW?: number;
  resultH?: number;
  elapsedMs?: number;
  tiles?: number;
  /** 实际推理 Tile（自动档可能因模型/显存回退而小于建议值） */
  tileSizeUsed?: number;
  /** 运行前保守显存估算，仅用于排期与风险提示 */
  estimatedVramMb?: number;
  /** 保真守卫评分：高清结果缩回源尺寸的一致性，0..100；不代表主观锐度 */
  fidelityScore?: number;
  /** 保真守卫后的源尺寸平均绝对误差，0..1 */
  sourceConsistencyMae?: number;
  /** 发生低频残差回投的源像素块比例，0..1 */
  correctedBlockRatio?: number;
  /** 候选细节因色偏/反相边缘/异常高频被明显削弱的比例，0..1 */
  rejectedCandidateRatio?: number;
  /** 生产质量门禁：通过可自动入库；警告/失败只保留节点结果，需人工确认后保存 */
  qualityGate?: "passed" | "warning" | "failed";
  /** 是否达到自动进入生产资产库的标准（当前要求保真分 >= 80 且缩回误差未增加） */
  productionReady?: boolean;
  /** 面向用户的质量门禁解释 */
  qualityMessage?: string;
  /** 是否由运行看门狗自动停止，而非用户主动取消 */
  timedOut?: boolean;
  /** 节点底部一行摘要：实际处理步骤与耗时，详见 reportDetail 悬停 */
  report?: string;
  /** 完整运行报告（管线/门禁/Tile/显存等），节点摘要不展示，悬停 title 查看 */
  reportDetail?: string;
  /** 本次结果的实际方式，切换待运行参数后仍按实际结果展示。 */
  resultEngine?: EnhanceEngine;
  /** 模型是否接续了本地段；本地评分不能代表模型相对原图的保真度。 */
  modelLocalUsed?: boolean;
  /** 小尺寸黑白软蒙版；白色平面，黑色连续。 */
  hybridMaskPreview?: string;
  hybridUsedLocal?: boolean;
  /** analysisMap JSON 资产路径（内容分析契约，供矢量化节点复用） */
  analysisMapPath?: string;
  /** vectorGuide PNG 资产路径（保结构引导图契约） */
  vectorGuidePath?: string;
};

/** 本地超清放大引擎设置（Settings 新增项；normalize 浅合并给老数据补默认） */
export type EnhanceCfg = {
  defaultTarget: "4k" | "8k" | "16k";
  tileSize: number;
  tileOverlap: number;
};

/** 智能矢量（本地 VTracer 位图→SVG）节点数据 — 非破坏：输出是新 SVG 资产 */
export type VectorizeData = {
  lastEditReport?: LastEditReport;
  status: RunStatus;
  error?: string;
  /** VTracer 预设：自动 / 海报色块 / 插画漫画(锐角) / 黑白 / 照片 / 线稿 */
  preset: "auto" | "poster" | "comic" | "bw" | "photo" | "line-art" | "flat";
  /** 平面拆件聚类色数与导出设置；旧节点缺省不启用色盘清理。 */
  flatColors?: number;
  exportWidthMm?: number;
  exportScale?: number;
  colorMode: "auto" | "color" | "binary";
  hierarchical: "stacked" | "cutout";
  /** 颜色精度 0=默认(随预设) / 1..10 */
  colorPrecision: number;
  /** 小碎片过滤 0=默认 */
  filterSpeckle: number;
  /** 路径坐标小数位 */
  pathPrecision: number;
  /** 几何图元识别：把圆/矩形/椭圆/圆角矩形拟合为图元，叠在 VTracer 结果上（打卡框/文化墙更干净） */
  geometry: boolean;
  /** 质量档：fast=单候选 / balanced=3 候选评分(默认) / high-fidelity=5 候选 / few-nodes=3 候选偏简化 */
  quality?: "fast" | "balanced" | "high-fidelity" | "few-nodes";
  // 运行态（result:true 写回，不增 rev）
  progress?: string;
  /** SVG 资产 assetUrl（预览/下游/拖出） */
  result?: string;
  /** SVG 文本（导出 AI/CDR/PDF 用，避免回读） */
  svg?: string;
  resultW?: number;
  resultH?: number;
  pathCount?: number;
  /** 重渲染质量门禁：true=可直接进入生产后期；false=建议人工复核/改用高保真档 */
  productionReady?: boolean;
  qualityScore?: number;
  /** 节点底部一行摘要：只放关键指标，详见 reportDetail 悬停 */
  report?: string;
  /** 完整运行报告（路径/锚点/门禁等），悬停 title 查看 */
  reportDetail?: string;
};

/** 生成节点的「历次结果」条目：每次成功出图/出片时快照一份，可回溯「第 N 次那版最好」 */
export type GenHistoryEntry = {
  ts: number;
  prompt: string;
  modelId?: string;
  /** 当时参数快照（aspect/resolution/quality/seed/size/count/duration 等，按节点类型存） */
  params: Record<string, unknown>;
  /** 当时结果（图片 dataURL 列表 / 视频 URL 列表）；大图由 blobStore 自动外置，不内联 boards.json */
  results: string[];
};

/** 原节点本次上传的安全审计；不是可反序列化授权，不含dataURL/Key/上传URL原文。 */
export type ApimartFrameUploadAudit={role:'first_frame'|'last_frame';sourceSHA256:string;bytes:number;mime:string;responseSHA256:string;createdAt?:number;uploadedAt:number;urlSHA256?:string;outcome:'validated'|'rejected';httpStatus:number;requestFilename:string;responseFilename?:string};
export type ApimartFrameUploadReport={schemaVersion:1;slot:number;startedAt:number;state:'uploading'|'prepared'|'dispatched'|'provider-known'|'complete'|'stopped';entries:ApimartFrameUploadAudit[];preparedProof?:DirectorRemotePreparedProof;providerJob?:DirectorRemoteProviderJob};
export type VideoGenData = {
  creativeContext?: import("./workbenchCreative").CreativeContextData;
  /** 当前结果来自本机测试服务商；独立保存，不随之后选模变化。 */
  resultTestModel?: boolean;
  /** 最新一条修改，不覆盖留空提示词的上游正文。 */
  promptModification?: string;
  status: RunStatus;
  error?: string;
  prompt: string;
  resultUrl?: string;
  /** 并行生成的全部结果（resultUrl = resultUrls[picked]） */
  resultUrls?: string[];
  /** 当前选中的结果下标 */
  picked?: number;
  progress?: string;
  modelId?: string;
  /** 提示词语言：zh 原文直发（默认）/ en 生成前先译成英文 */
  lang?: "zh" | "en";
  /** 时长档（按模型家族枚举，如 "5" / "10"，videoMeta 定义） */
  duration?: string;
  /** 分辨率档（如 "720p" / "1080p"，按家族） */
  resolution?: string;
  /** 宽高比（如 "16:9"，按家族） */
  aspect?: string;
  /** 生成音频（支持的家族才显示） */
  audio?: boolean;
  /** 第二路上游图片作为尾帧（家族支持首尾帧时可开） */
  useTail?: boolean;
  /** 参考模式：frame = 首帧/尾帧（默认）；reference = 全部上游图作为角色/主体参考（家族支持时） */
  refMode?: "frame" | "reference";
  /** 并行请求数 1-3：同参数同时发多条，结果进 resultUrls 可切换 */
  parallel?: number;
  /** 由备用模型生成时记录其名（徽标展示） */
  fallbackModel?: string;
  /** 历次出片记录（最近 10 次） */
  history?: GenHistoryEntry[];
  /** 仅审计已取得的回执/原任务ID；重启后不能据此授权上传或生成。 */
  frameUploadReport?: ApimartFrameUploadReport[];
};

/** 分镜：故事/剧本 → 完善 → 按风格与定调拆分镜（带时间轴），每镜独立输出口接生成节点 */
export type StoryShot = { img?: string;
  /** 编辑器分配的稳定身份，移动镜头时与内容一起移动。旧镜头可在原位补齐。 */
  id?: string;
  durationSec?: number;
  referenceAssetId?: string;
  videoAssetId?: string;
  /** 时间段标注，如 "0-5秒" */
  time: string;
  /** 该镜的生图/生视频提示词（已织入风格与定调） */
  prompt: string;
  /** 台词/对白（可选，如 "橘猫：欢迎光临！"；输出时附在提示词后，支持音频的视频模型会说出来） */
  line?: string;
};
export type StoryboardData = {
  status: RunStatus;
  error?: string;
  /** 故事/剧本原文（留空自动取上游文本；长剧本会先分小节整理再拆分镜） */
  story: string;
  /** 完善后的故事（可手改；拆分镜时优先用它） */
  refined?: string;
  /** 分镜数量 */
  count: number;
  /** 每镜时长（秒），用于时间轴标注与视频节点对齐 */
  shotSec: number;
  /** 风格提示词（全片统一，织入每一镜） */
  style: string;
  /** 定调：色调/画风基调（油画、胶片…） */
  tone: string;
  shots: StoryShot[];
  progress?: string;
  chatModelId?: string;
};

export type ComfyData = {
  lastEditReport?: LastEditReport;
  /** 参数面板列数；缺省按参数数量自适应。 */
  paramColumns?: 1 | 2 | 3 | 4 | 5 | 6;
  status: RunStatus;
  error?: string;
  templateId?: string;
  /** 当前选中的子工作流分支（多分支模板时选；单分支/老模板留空走 default） */
  variantId?: string;
  params: Record<string, string | number | boolean>;
  /** 各分支独立的参数记忆（切换分支不丢参数）；键为 variantId，值为该分支的 params */
  paramsByVariant?: Record<string, Record<string, string | number | boolean>>;
  /**
   * 输入映射：图片入口 key（"nodeId.input"，与暴露参数 key 同构）→ 上游图 dataURL。
   * 精确指定「哪张上游图进哪个入口」（深度图口 / 图生图口…）；未映射的入口走默认顺序分配（旧行为零回归）。
   */
  imageSlotMap?: Record<string, string>;
  /**
   * 输入映射（文本）：可编辑文本参数 key（"nodeId.input"）→ 上游文本来源。
   * 仅对当前分支有效参数里的普通文本字段生效；来源每轮取实时输出，只覆盖本轮提交值，
   * 手填值保留在 params 里，取消映射即恢复。
   */
  textInputMap?: Record<string, ComfyTextSource>;
  /** 运行结束后自动清理 ComfyUI 显存（/free：卸载模型+释放缓存；大工作流防堆积，代价是下次运行重新加载模型） */
  freeAfter?: boolean;
  results: string[];
  picked: number;
  /** 工作流的文本输出（ShowText 等节点），多段用空行分隔 */
  textOut?: string;
  /** 用户在画布上编辑过本次文本输出；再次运行工作流后清除。 */
  textOutEdited?: boolean;
  /** 工作流的视频输出（VHS 合成等，blob URL） */
  videoResults?: string[];
  /** 历次工作流运行记录（最近 10 次） */
  history?: GenHistoryEntry[];
  progress?: string;
  /** 实时进度百分比 0-100（WebSocket 可用时才有） */
  progressPct?: number;
};

/** 文本处理（融合原「反推描述」）：上游文本/图片 → LLM 加工 → 文本 */
/** cap* 三个操作消费上游图片，其余操作消费上游文本 */
export type LlmTextOp =
  | "optimize"
  | "zh2en"
  | "en2zh"
  | "expand"
  | "shorten"
  | "custom"
  | "capPrompt"
  | "capDetail"
  | "capTags";
export type LlmTextData = {
  status: RunStatus;
  error?: string;
  op: LlmTextOp;
  custom: string;
  /** 旧数据缺省保留提示词编辑；自主剧本/分镜显式生成实际作品。 */
  customMode?: "edit" | "create";
  result: string;
  modelId?: string;
};

/** 拼接文本：多路上游文本合并输出 */
export type CombineData = {
  status: RunStatus;
  error?: string;
  separator: "comma" | "newline" | "space";
  extra: string;
};

/** 风格预设：内置提示词片段库，多选输出 */
export type StylePresetData = {
  status: RunStatus;
  error?: string;
  category: string;
  selected: string[];
};

/** 备注：画布便签，无端口 */
export type NoteData = {
  status: RunStatus;
  error?: string;
  text: string;
  color: "yellow" | "blue" | "pink" | "green";
  /** 锁定后不可拖动（默认关闭） */
  locked?: boolean;
};

export type GroupLayoutMode = 'auto' | 'row' | 'column' | 'grid';

/** 组（主节点）：把区域内节点打包，按位置顺序聚合成员的文本/图片输出 */
export type GroupData = {
  /** 用于素材管理的文件夹组，复用普通组的成员、连线和模板能力。 */
  folderGroup?: boolean;
  membersHidden?: boolean;
  positionLocked?: boolean;
  stickerPack?: boolean;
  stickerSplit?: StickerSplitInfo;
  posterJob?: PosterJob;
  /** 底到顶的稳定图层 id，不由节点屏幕位置推导。 */
  posterLayerOrder?: string[];
  artboard?: ArtboardSpec;
  status: RunStatus;
  error?: string;
  title?: string;
  /** 普通组排布模式；旧组缺省为 auto，只有显式重排才改变成员位置。 */
  layoutMode?: GroupLayoutMode;
  /** 规则网格列数；仅 layoutMode=grid 时消费。 */
  layoutColumns?: 2 | 3;
  /** 图层组：成员创建顺序为底→顶；禁止瀑布流重排，按元素框合成。 */
  layerGroup?: boolean;
  /** 图层组合成与 PSD 的输出倍率；旧图层组缺省保持原尺寸。 */
  layerOutputScale?: 1 | 2 | 4;
  /** 拆解时的原海报尺寸；更换或移除背景后，元素坐标仍使用这个基准。 */
  layerCanvasSize?: { width: number; height: number };
  /** 无框组（分镜组）：默认隐藏虚线框与组头，悬停显示，成员统一尺寸严格网格贴片 */
  frameless?: boolean;
  /** 分镜组：切片 id 的分镜顺序（点击序；重排/序号/拼接都按它） */
  storyOrder?: string[];
  /** 分镜组：当前每行格数（严格网格重排用） */
  storyCols?: number;
  /** 分镜组：是否在切片上显示顺序角标 */
  showOrder?: boolean;
};

/** 生成类编辑节点的输出模式：image = 生成并输出图片；prompt = 不出图，向下游输出构造好的提示词 */
export type OutMode = "image" | "prompt";

export type LightPreset = "daylight" | "window" | "candle" | "lamp" | "neon" | "reflector" | "rim" | "fill" | "custom";
export type LightProperties = {
  enabled?: boolean;
  name?: string;
  preset?: LightPreset;
  /** 自定义光源属性的具体说明。 */
  description?: string;
  occlusion?: "none" | "partial" | "strong";
  occluder?: string;
};
export type AuxiliaryLight = LightProperties & {
  id: string;
  azimuth: number;
  elevation: number;
  brightness: number;
  color: string;
};

/** 打光：上游图片 → 按光源参数重新打光（图生图，内容不变只改光影） */
export type RelightData = {
  /** 旧字段仍承载主光方位/亮度/颜色；扩展字段缺省完全沿用旧行为。 */
  mainLight?: LightProperties;
  auxiliaryLights?: AuxiliaryLight[];
  lastEditReport?: LastEditReport;
  status: RunStatus;
  error?: string;
  /** 输出模式（默认 image） */
  outMode?: OutMode;
  /** 水平方位角：0 = 正前方（相机方向），负值偏左、正值偏右，±180 = 背后 */
  azimuth: number;
  /** 垂直仰角：正值从上方照射、负值从下方照射 */
  elevation: number;
  /** 亮度 0-100（50 = 正常曝光） */
  brightness: number;
  /** 光源颜色 hex；空 = 自然光不指定 */
  color: string;
  /** 轮廓光（rim light） */
  rim: boolean;
  /** 智能模式：让模型自行设计最佳打光方案（忽略方向/亮度/颜色） */
  smart: boolean;
  results: string[];
  picked: number;
  modelId?: string;
};

/** 多角度：上游图片 → 换机位重新取景（图生图，主体一致只改视角） */
export type AnglePreset = "custom" | "fisheye" | "dutch" | "topdown" | "lowangle" | "aerial" | "back";
export type MultiAngleData = {
  foregroundOcclusion?: "none" | "slight" | "strong";
  foregroundObject?: string;
  lastEditReport?: LastEditReport;
  status: RunStatus;
  error?: string;
  /** 输出模式（默认 image） */
  outMode?: OutMode;
  preset: AnglePreset;
  /** 水平环绕角 -180..180（0 = 原机位，正值向右环绕） */
  yaw: number;
  /** 垂直俯仰 -60..60（正值俯拍、负值仰拍） */
  pitch: number;
  /** 景别 0-4：特写/近景/中景/全景/远景 */
  shot: number;
  results: string[];
  picked: number;
  modelId?: string;
};

/* ---------------- 角色卡 / 角色库 ---------------- */
/** 角色档案：视觉模型分析上传图片得出，或来自角色库预设 */
export type CharProfile = {
  name: string;
  nameEn?: string;
  age?: string;
  occupation?: string;
  intro: string;
  appearance: string[];
  outfit: string[];
  accessories?: string[];
  /** 配色（hex） */
  palette: string[];
  /** 气质关键词 */
  keywords: string[];
  /** 画风/氛围概述（各素材生成时保持统一） */
  artStyle?: string;
};

/** 设定卡整版的排版风格；auto = 按提示词描述的风格倾向自动匹配版面，其余为预设版式 */
export type CharCardStyle = "auto" | "clean" | "magazine" | "letter" | "dossier" | "guofeng" | "illustration" | "other";
/** 角色卡可产出的素材种类（每张内容不堆砌：格子少、区域大，同主题可用「补一张」自动换组追加） */
export type CharDeliverable = "turnaround" | "closeup" | "expressions" | "poses" | "outfits" | "breakdown" | "portrait" | "sheet";

export type CharCardData = {
  lastEditReport?: LastEditReport;
  status: RunStatus;
  error?: string;
  progress?: string;
  /** 输出模式（默认 image）；prompt = 只分析出提示词，不调绘画模型 */
  outMode?: OutMode;
  /** 生图提示词语言 */
  lang: "zh" | "en";
  /** 设定卡整版排版风格 */
  style: CharCardStyle;
  /** 勾选要产出的素材 */
  deliverables: CharDeliverable[];
  /** 旧字段（已由 outMode 取代，读档兼容用） */
  genImages?: boolean;
  profile?: CharProfile;
  /** 每种素材的生图提示词（分析后可手动编辑） */
  prompts: Partial<Record<CharDeliverable, string>>;
  /** 每种素材的生成结果 */
  results: Partial<Record<CharDeliverable, string[]>>;
  /** 来自角色库预设时的预设名 */
  presetName?: string;
  chatModelId?: string;
  imageModelId?: string;
  /** 绘画参数（按所选绘画模型家族折算；undefined = 跟随参考图/服务端默认） */
  aspect?: string;
  resolution?: string;
  quality?: string;
  /**
   * 生成套件的参考图（dataURL 列表，与「分析用图」分离）：
   * undefined = 默认用上游传入第一张图；[] = 明确不参考图；非空 = 用这些图（支持多张局部参考）。
   * 分析（视觉提炼档案）始终用上游传入图，不受此字段影响。
   */
  genRefs?: string[];
};

/* ---------------- 电商长图设计 ---------------- */
/** 长图的一个切片（视觉分析产出，含生图提示词；生成后回填 img） */
export type EcomSlide = {
  /** 切片标题（如「主图」「卖点」「细节」「规格」「场景」） */
  title: string;
  /** 该切片的生图提示词（视觉分析产出，可手动编辑） */
  prompt: string;
  /** 连续长图的顶部/底部接缝计划，旧规划缺省由运行时补充。 */
  entryEdge?: string;
  exitEdge?: string;
  /** 配套文案（产品介绍 / 卖点 / 适用人群等，展示用） */
  copy?: string;
  /** 生成后的切片图（dataURL/assetUrl） */
  img?: string;
  /** 本片实际喂给模型的参考图缩略（生成时落盘，工作台左下展示用；历史切片为空） */
  refs?: string[];
};

/** 视觉分析 JSON 产物：产品属性 + 切片规划 */
export type EcomAnalysis = {
  product: {
    name: string;
    category?: string;
    material?: string;
    color?: string;
    /** 产品特征 */
    features?: string[];
    /** 卖点 */
    sellingPoints?: string[];
    /** 适用人群 */
    audience?: string;
    /** 风格/调性概述（各切片保持统一） */
    styleTone?: string;
  };
  /** 切片规划（长度即切片数，建议 4-8） */
  slides: EcomSlide[];
};

/** 电商长图节点：产品拍照图 → 视觉分析提属性/写介绍 → 按切片数与比例拆提示词 →
 *  统一风格逐片生成 → 纵向拼接成完整长图（H5 / 详情页长图） */
export type EcomImageData = {
  lastEditReport?: LastEditReport;
  status: RunStatus;
  error?: string;
  progress?: string;
  /** 输出模式：image = 全流程出图；prompt = 只分析+规划切片脚本，不调绘画模型（先审再出图，省钱） */
  outMode?: OutMode;
  /** 工作模式：product = 产品图驱动（分析产品→营销切片）；h5 = 长文案驱动（按内容切片→每段配图） */
  mode?: "product" | "h5";
  /** 固定随机种子：全片用同一 seed 生成，锁色调/笔触基底（seedream/flux/qwen 有效） */
  seed?: number;
  /** 视觉分析模型（分析产品图、产出属性与切片提示词） */
  chatModelId?: string;
  /** 绘画模型（逐片生成） */
  imageModelId?: string;
  /** 期望切片数（作为分析的提示，实际以模型返回为准）；默认 6 */
  sliceCount?: number;
  /** 切片比例（如 "3:4" / "9:16" / "1:1"）；也作为生成 aspect */
  aspect?: string;
  resolution?: string;
  quality?: string;
  /** 风格基调（喂给分析与生成，统一调性；product 模式用此） */
  styleTone?: string;
  /** H5 模式默认切片风格（h5 模式下读这个，与 product 的 styleTone 分开存） */
  h5StyleTone?: string;
  /** 用户文字描述（产品介绍/卖点/适用人群；也可从上游文本接入） */
  productDesc?: string;
  /** Step1 中间态（视觉分析产物；改绘画模型重跑不必重新分析） */
  analysis?: EcomAnalysis;
  /** 各切片（含生成图） */
  slides?: EcomSlide[];
  /** 用户在工作台上传/指定的参考图（dataURL[]，优先级最高，与上游风格参考图合并去重） */
  userRefs?: string[];
  /** Step3 最终长图（dataURL/assetUrl） */
  result?: string;
  /** 当前一轮切片与最终长图在资产库中的组 id；重生切片按槽位替换 */
  assetGroupId?: string;
  picked?: number;
};

/* ---------------- 图片直接编辑（局部重绘 / 扩图 / 增强 / 尺寸 / 裁剪 → 作用于节点自身，见 core/nodeEdit.ts） ---------------- */

/** 重绘/扩图的模型通道：
 *  auto = GPT 家族走真蒙版、其余走指令式；mask = 强制真蒙版（images/edits 的 mask 参数，需中转站如实转发）；
 *  instruct = 强制指令式（发原图 + 红色标注图，走普通图生图通道，兼容性最好）；
 *  markup = GPT Image 2.5/2.6 标注引导（OpenAI images/edits 的 markup 参数：与原图同尺寸的透明标注 PNG，不带蒙版） */
export type EditChannel = "auto" | "mask" | "instruct" | "markup";

/** 扩图方向幅度：每边扩展比例（0 = 不扩） */
export type OutpaintPads = { left: number; right: number; up: number; down: number };

/** 尺寸调整（直接编辑）参数：mp = 目标总像素（百万）· side = 单边定长 · scale = 倍率 */
export type ResizeParams = {
  mode: "mp" | "side" | "scale";
  /** mp 模式：目标总像素（单位百万，如 1 = 约 100 万像素） */
  mp: number;
  /** side 模式：参照边 + 目标边长（另一边按比例自动算） */
  sideRef: "long" | "short" | "width" | "height";
  sideLen: number;
  /** scale 模式：缩放百分比（100 = 原尺寸；>100 放大） */
  scalePct: number;
};

/** 高清增强（直接编辑）参数 */
export type EnhanceParams = {
  /** 放大倍率（2 / 4） */
  factor: number;
  /** 增强侧重：detail = 细节纹理；face = 人物面部；none = 纯放大不加戏 */
  focus: "detail" | "face" | "none" | "flat";
};

export type AppNode = Node<Record<string, unknown>, NodeKind>;

/* 端口数据类型 */
export type PortType = "text" | "image" | "video" | "audio";

/* ---------------- 模型配置（服务商卡片） ---------------- */
/** asr = 语音识别（语音输入/通话模式用）；纯新增角色，旧配置里没有该键，加载时按未配置处理 */
export type ModelRole = "chat" | "image" | "video" | "audio" | "asr";

export type ChatProtocol = "codex" | "openai" | "anthropic" | "gemini" | "ollama" | "llamacpp";
export type ImageProtocol = "openai" | "gemini";
export type VideoProtocol = "zhipu" | "siliconflow" | "openai" | "ark" | "dashscope" | "google";
export type AudioProtocol = "openai";
export type AsrProtocol = "openai" | "local-asr";

/** 本地 ASR 注册表由 Rust 独立持久化，设置只保留默认模型复合键。 */
export type LocalAsrModel = { id: string; name: string; path: string; ready: boolean };
export type LocalAsrPreset = { id: string; name: string; file: string; bytes: number; sha256: string; note: string };
export type LocalAsrStatus = { root: string; executable?: string; engineReady: boolean; models: LocalAsrModel[]; presets: LocalAsrPreset[] };
export type LocalAsrProgress = { stage: string; received: number; total: number };
export type LocalAsrScan = { candidates: { kind: "engine" | "model"; path: string }[]; truncated: boolean };
export type AnyProtocol = ChatProtocol | ImageProtocol | VideoProtocol | AudioProtocol | AsrProtocol;
/** 协议标识：内置协议，或自定义协议 "custom:<id>"（协议执行器） */
export type ProtocolId = AnyProtocol | (string & {});

/** 服务商卡片里某一角色的模型槽位（models 为空 = 该角色未启用），同一用途可配置多个模型 */
export type RoleSlot = {
  protocol: ProtocolId;
  models: string[];
  /** 仅 chat：按模型名覆盖识图能力；缺省为自动（按名单判断）。 */
  visionOverrides?: Record<string, boolean>;
};

/** v3 单模型槽位旧结构，用于迁移 */
export type LegacyRoleSlotV3 = {
  protocol: AnyProtocol;
  model?: string;
  models?: string[];
  size?: string;
};

/** 一张服务商（中转站）卡片：共用 Base URL / API Key，可同时配置 对话 / 绘画 / 视频 3 套模型 */
export type ProviderCard = {
  id: string;
  /** 显示名，例如「中转A」「智谱官方」 */
  name: string;
  baseUrl: string;
  apiKey: string;
  models: Partial<Record<ModelRole, RoleSlot>>;
  /** logo：URL / dataURL / 单字符文字徽标（预设导入时携带，可空） */
  logo?: string;
  route?: ProviderRoute;
};

/** 运行期扁平化的模型配置（由服务商卡片 + 角色解析而来，服务层直接消费） */
export type ModelCard = {
  id: string;
  role: ModelRole;
  name: string;
  protocol: ProtocolId;
  baseUrl: string;
  apiKey: string;
  model: string;
  size?: string;
  /** chat 识图覆盖；本地 GGUF 未手动覆盖时，由注册表填入自动能力。仅运行时传递。 */
  visionOverride?: boolean;
};

/* ---------------- 本地 GGUF 模型（llama-server 后端） ---------------- */
// 设计原则（§5）：
//  - 独立于 ProviderCard，本地模型注册表存独立 JSON（local-gguf-models.json）
//  - 运行期通过虚拟服务商（id 前缀 "local-gguf"）注入到 resolveModelCard，复用全链路
//  - 协议 "llamacpp"：对话时由 ensureRunning 启动 llama-server，动态注入 baseUrl
//  - 不复制/移动用户的 GGUF 文件，只保存路径

/** GPU 层卸载策略：auto 让 llama-server 自行决定；正整数表示指定层数 */
export type GpuLayers = "auto" | number;

/** 推理模式：auto = 跟随模型默认；on = 强制输出 reasoning；off = 不输出 */
export type ReasoningMode = "auto" | "on" | "off";

/** 一个本地 GGUF 模型的完整注册项 */
export type LocalGgufModel = {
  /** 稳定唯一 ID（uid），也是虚拟服务商复合键的 model 段 */
  id: string;
  /** MOMO 中显示的名称（默认从文件名推断，可改） */
  name: string;
  /** GGUF 主权重文件的绝对路径 */
  ggufPath: string;
  /** 视觉投影文件（mmproj）的绝对路径；有则视为视觉模型 */
  mmprojPath?: string;
  /** 文件大小（字节，来自 fs.stat） */
  sizeBytes?: number;
  /** 量化标识（如 Q4_K_M，来自 analyzeGguf 文件名解析） */
  quantization?: string;
  /** 架构标识（如 qwen / llama，来自 analyzeGguf 文件名解析） */
  architecture?: string;
  /** 能力标记：vision 由 mmprojPath 是否存在决定，不靠模型名猜 */
  capabilities: {
    chat: true;
    vision: boolean;
    reasoning: boolean;
  };
  /** 推理后端，当前固定 llama-server */
  runtime: "llama-server";
  /** 上下文长度（默认 4096） */
  contextSize: number;
  /** GPU 卸载层数（默认 auto） */
  gpuLayers: GpuLayers;
  /** 推理模式（默认 auto） */
  reasoningMode: ReasoningMode;
  /** 上次使用的端口（优先复用，避免每次变端口） */
  port?: number;
  /** llama-server 可执行文件路径（记录上次成功用的路径；为空则用全局设置） */
  executablePath?: string;
  createdAt: number;
  updatedAt: number;
};

/** llama-server 运行期状态（来自 Rust get_local_llm_status） */
export type LocalLlmStatus = {
  modelId: string;
  modelName: string;
  running: boolean;
  port?: number;
  pid?: number;
  startedAt?: number;
};

/** 本地 GGUF 引擎配置（llama-server 路径，一次性配置后所有本地模型复用） */
export type LocalLlmCfg = {
  /** llama-server 可执行文件路径；为空表示未配置（首次使用时引导用户选择） */
  executablePath?: string;
  /** 上次探测到的版本号（诊断展示用） */
  version?: string;
};

export type ModelsCfg = {
  providers: ProviderCard[];
  /** 各角色默认模型，复合键「providerId::model」（旧数据可能只有 providerId，加载时会规整） */
  defaults: Partial<Record<ModelRole, string>>;
  /** 启用 Codex 默认前的非 Codex 选择，关闭时按角色恢复 */
  restoreDefaults?: Partial<Record<ModelRole, string>>;
};

/** v2（按角色平铺多卡片）旧结构，用于迁移 */
export type LegacyModelsV2 = {
  cards: ModelCard[];
  defaults: Partial<Record<ModelRole, string>>;
};

export const ROLE_LABEL: Record<ModelRole, string> = {
  chat: "对话模型",
  image: "绘画模型",
  video: "视频模型",
  audio: "音频模型",
  asr: "语音识别",
};

export const PROTOCOLS: Record<ModelRole, { value: string; label: string }[]> = {
  chat: [
    { value: "openai", label: "OpenAI 兼容" },
    { value: "anthropic", label: "Anthropic Claude" },
    { value: "gemini", label: "Google Gemini" },
    { value: "ollama", label: "Ollama 本地" },
  ],
  image: [
    { value: "openai", label: "OpenAI 兼容 (images API)" },
    { value: "gemini", label: "Gemini 生图 (nano banana)" },
  ],
  video: [
    { value: "zhipu", label: "智谱 CogVideoX" },
    { value: "siliconflow", label: "硅基流动" },
    { value: "openai", label: "OpenAI 兼容 (任务轮询)" },
    // 3.3 §8 官方协议适配器（适配器已实现，填入对应 Key 后即可联调）
    { value: "ark", label: "火山方舟 Seedance（官方）" },
    { value: "dashscope", label: "阿里云 DashScope Wan（官方）" },
    { value: "google", label: "Google Gemini/Veo 视频（官方）" },
  ],
  audio: [{ value: "openai", label: "OpenAI 兼容 (audio/speech 朗读)" }],
  asr: [{ value: "openai", label: "OpenAI 兼容 (audio/transcriptions 转写)" }],
};

/* ---------------- 其他设置 ---------------- */
export type SearchProvider = "tavily" | "bocha" | "searxng" | "zhipu" | "langsearch" | "serper" | "jina";
export type SearchCfg = { provider: SearchProvider; apiKey: string; baseUrl: string; maxResults: number };
export type ImgFormat = "png" | "jpeg" | "webp";
export type SaveCfg = {
  dir: string;
  format: ImgFormat;
  pattern: string;
  autoSave: boolean;
  /** PNG 保存时嵌入元信息（提示词/模型/seed/时间，iTXt 文本块，不重编码图像） */
  embedMeta: boolean;
};
export type ComfyCfg = {
  host: string;
  /** ComfyUI 的用户工作流目录（如 …/ComfyUI/user/default/workflows）：模板往返编辑的落点 */
  workflowDir?: string;
  /** Comfy 工作流无感同步总开关（规格 §16.3 的功能开关；关掉回退旧读取路径，数据不动） */
  syncV2Enabled?: boolean;
};
export type CursorStyle = "system" | "ink" | "fine" | "paper" | "volume";
export type ThemeName = "light" | "dark" | "black";

/* ---------------- 音效提醒 ---------------- */
export type SoundCfg = {
  /** 总开关 */
  enabled: boolean;
  /** 语音播报：系统 TTS 念出节点名与结果（"生成图像完成" / "生成视频出错"） */
  speak: boolean;
  /** 音量 0-1 */
  volume: number;
  /** 自定义完成提示音（dataURL；留空用内置合成音） */
  doneAudio?: string;
  /** 自定义报错提示音（dataURL；留空用内置合成音） */
  errAudio?: string;
};

/* ---------------- 快捷键 ---------------- */
export type HotkeyAction =
  | "vectorStageSelect"
  | "vectorStageDirect"
  | "vectorAnchorToggle"
  | "vectorStageHand"
  | "vectorStageMove"
  | "moveTool"
  | "group"
  | "ignore"
  | "popLock"
  | "fitView"
  | "zen"
  | "undo"
  | "redo"
  | "duplicate"
  | "delete"
  | "runAll"
  | "runSelected"
  | "zoomIn"
  | "zoomOut"
  | "assets"
  | "gallery"
  | "search"
  | "spotlight"
  | "align"
  | "smartArrange"
  // 标题栏功能：与右上角那排按钮一一对应
  | "agent"
  | "charLib"
  | "settings"
  | "errCenter"
  | "runLog"
  | "theme"
  | "newBoard"
  | "voiceCall"
  | "director"
  | "comfyLaunch"
  | "comfySync"
  | "templateManager"
  | "skillManager"
  | "sendToAgent"
  | "modelSettings"
  // 下方工具坞：添加各类节点到视图中心（与 nodeCatalog 的条目一一对应）
  | "addImage"
  | "addVideo"
  | "addAudio"
  | "addAudioGen"
  | "addVideoDub"
  | "addVideoEnhance"
  | "addPrompt"
  | "addStylePreset"
  | "addNote"
  | "addChat"
  | "addLlmText"
  | "addCombine"
  | "addImageGen"
  | "addVideoGen"
  | "addComfy"
  | "addRelight"
  | "addSceneComposite"
  | "addMultiAngle"
  | "addCharCard"
  | "addStoryboard"
  | "addEnhanceLocal"
  | "addVectorize"
  | "addEcomImage"
  | "addDirector"
  // 导演台 2.0 监看器（导演工作区内生效，方案 §7.3；数字键 1~9 切 Take 为内置行为不入表）
  | "dirPlayPause"
  | "dirPrevFrame"
  | "dirNextFrame"
  | "dirPrevSeg"
  | "dirNextSeg"
  | "dirSetIn"
  | "dirSetOut"
  | "dirApprove"
  | "dirRegen"
  | "dirPrompt";

export const HOTKEY_LABEL: Record<HotkeyAction, string> = {
  vectorStageSelect: "矢量预览：选择工具",
  vectorStageDirect: "矢量预览：直接选择工具",
  vectorAnchorToggle: "矢量预览：切换转角/平滑",
  vectorStageHand: "矢量预览：抓手工具",
  vectorStageMove: "矢量预览：移动工具（当前候选不支持）",
  moveTool: "移动工具（激活/取消）",
  group: "建组（框画区域 / 打包所选）",
  ignore: "忽略/恢复所选节点",
  popLock: "弹窗锁定（上游传入预览不自动收起）",
  fitView: "视图适应全部节点",
  zoomIn: "放大画布",
  zoomOut: "缩小画布",
  assets: "打开/关闭资产库",
  gallery: "打开/关闭生成记录",
  search: "画布内搜索节点",
  spotlight: "快速添加（搜索节点/模板）",
  align: "对齐所选节点（多选按主轴对齐，单选吸到网格）",
  smartArrange: "智能排列所选节点",
  zen: "沉浸模式",
  agent: "打开/关闭创作助手",
  charLib: "旧角色预设（已停用）",
  settings: "打开设置",
  errCenter: "打开/关闭报错中心",
  runLog: "打开/关闭运行日志",
  theme: "切换主题（云白 → 深空蓝 → 深邃黑）",
  newBoard: "新建画布",
  voiceCall: "语音通话（开始/挂断）",
  director: "打开/关闭导演台",
  comfyLaunch: "一键启动 ComfyUI",
  comfySync: "打开 Comfy 工作流同步中心",
  templateManager: "打开 ComfyUI 模板管理",
  skillManager: "打开 Skill 管理",
  sendToAgent: "将所选图片/组加入创作助手",
  modelSettings: "打开模型配置",
  undo: "撤销",
  redo: "重做",
  duplicate: "创建副本",
  delete: "删除所选（请绑定单键）",
  runAll: "运行全部工作流",
  runSelected: "运行选中节点（焦点不在输入框时）",
  addImage: "添加节点：图片",
  addVideo: "添加节点：视频",
  addAudio: "添加节点：音频",
  addAudioGen: "添加节点：生成音频",
  addVideoDub: "添加节点：视频配音",
  addVideoEnhance: "添加节点：视频放大",
  addPrompt: "添加节点：提示词",
  addStylePreset: "添加节点：风格预设",
  addNote: "添加节点：备注",
  addChat: "添加节点：对话（已并入右侧「创作助手」，此绑定不再生效）",
  addLlmText: "添加节点：文本处理（已并入提示词弹窗「AI 工具」，此绑定不再生效）",
  addCombine: "添加节点：拼接文本",
  addImageGen: "添加节点：生成图像",
  addVideoGen: "添加节点：生成视频",
  addComfy: "添加节点：ComfyUI",
  addRelight: "添加节点：打光",
  addSceneComposite: "添加节点：智能合成",
  addMultiAngle: "添加节点：多角度",
  addCharCard: "添加节点：角色卡",
  addEcomImage: "添加节点：电商长图",
  addStoryboard: "添加节点：分镜",
  addDirector: "添加节点：导演台",
  addEnhanceLocal: "添加节点：超清放大",
  addVectorize: "智能矢量（旧快捷键已停用）",
  dirPlayPause: "导演台监看器：播放/暂停",
  dirPrevFrame: "导演台监看器：上一帧",
  dirNextFrame: "导演台监看器：下一帧",
  dirPrevSeg: "导演台监看器：上一片段",
  dirNextSeg: "导演台监看器：下一片段",
  dirSetIn: "导演台监看器：设置入点",
  dirSetOut: "导演台监看器：设置出点",
  dirApprove: "导演台监看器：采用当前版本",
  dirRegen: "导演台监看器：重新生成本段",
  dirPrompt: "导演台监看器：打开最终提示词",
};

/** 组合键格式：修饰键小写用 + 连接，如 "ctrl+z" / "ctrl+shift+s"；单键直接写键名 */
export const DEFAULT_HOTKEYS: Record<HotkeyAction, string> = {
  vectorStageSelect: "shift+v",
  vectorStageDirect: "shift+a",
  vectorAnchorToggle: "ctrl+alt+c",
  vectorStageHand: "shift+h",
  vectorStageMove: "m",
  moveTool: "v",
  group: "g",
  ignore: "i",
  popLock: "l",
  fitView: "f",
  zen: "Tab",
  undo: "ctrl+z",
  redo: "ctrl+y",
  duplicate: "ctrl+d",
  delete: "Delete",
  runAll: "ctrl+Enter",
  runSelected: "enter",
  zoomIn: "=",
  zoomOut: "-",
  assets: "b",
  gallery: "h",
  search: "ctrl+f",
  spotlight: "ctrl+k",
  align: "a",
  smartArrange: "ctrl+alt+a",
  // 标题栏功能（默认全走 Ctrl+Shift，避免和画布单键/浏览器快捷键打架）
  agent: "ctrl+shift+a",
  charLib: "",
  settings: "ctrl+,",
  errCenter: "ctrl+shift+e",
  runLog: "ctrl+shift+l",
  theme: "ctrl+shift+t",
  newBoard: "ctrl+shift+n",
  voiceCall: "ctrl+shift+v",
  director: "ctrl+shift+d",
  comfyLaunch: "ctrl+shift+c",
  comfySync: "ctrl+shift+s",
  templateManager: "ctrl+shift+m",
  skillManager: "ctrl+shift+k",
  sendToAgent: "ctrl+shift+i",
  modelSettings: "ctrl+shift+u",
  // 工具坞按排列顺序对应 1~9、0，编辑/角色类用 Alt+数字
  addImage: "1",
  addVideo: "6",
  addAudio: "alt+1",
  addAudioGen: "alt+0",
  addVideoDub: "alt+v",
  addVideoEnhance: "",
  addPrompt: "2",
  addStylePreset: "3",
  addNote: "4",
  addChat: "",
  addLlmText: "",
  addCombine: "alt+c",
  addImageGen: "8",
  addVideoGen: "9",
  addComfy: "0",
  addRelight: "alt+2",
  addSceneComposite: "",
  addMultiAngle: "alt+3",
  addCharCard: "alt+4",
  addEcomImage: "alt+6",
  addStoryboard: "alt+7",
  addDirector: "alt+5",
  addEnhanceLocal: "alt+8",
  addVectorize: "",
  // 导演台监看器（只在导演工作区生效；Space/箭头/IO/ARP 与 NLE 惯例一致，数字键 1~9 切 Take 为内置）
  dirPlayPause: "space",
  dirPrevFrame: "arrowleft",
  dirNextFrame: "arrowright",
  dirPrevSeg: "shift+arrowleft",
  dirNextSeg: "shift+arrowright",
  dirSetIn: "i",
  dirSetOut: "o",
  dirApprove: "a",
  dirRegen: "r",
  dirPrompt: "p",
};

/* ---------------- 快捷方式（资产库侧边栏） ---------------- */
export type ShortcutItem = {
  id: string;
  name: string;
  /** exe / 文件夹的绝对路径 */
  path: string;
  kind: "app" | "folder" | "website";
  icon?: string;
};

/* ---------------- 自定义生成协议（协议执行器） ----------------
   模板占位符：{{baseUrl}} {{apiKey}} {{model}} {{prompt}} {{size}} {{n}} {{taskId}}
   图片类：{{image}} 首图 dataURL · {{image2}} 第二图 · {{images}} 全部参考图 JSON 数组（不加引号）· {{mask}} 蒙版 PNG dataURL
   视频类：{{duration}} {{resolution}} {{aspect}} {{audio}} · {{video}} 参考视频 · {{refAudio}} 参考音频
   音频类：{{voice}} 音色
   条件块：{{?var}}…{{/var}} 变量非空时保留；{{^var}}…{{/var}} 变量为空时保留（端点切换/可选字段用） */
export type CustomProtocol = {
  id: string;
  name: string;
  /** 用途：图片 / 视频 / 音频生成（决定出现在哪个模型槽位、结果按哪种媒体处理） */
  role: "image" | "video" | "audio";
  /** 提交请求：url/headers/body 均为模板字符串，body 是 JSON 文本 */
  submit: { url: string; method?: "POST" | "GET"; headers?: Record<string, string>; body?: string };
  /** 提交响应里任务 id 的 JSON 路径（如 "task_id" / "data.id"）；留空 = 同步接口 */
  taskIdPath?: string;
  /** 异步轮询：查询请求 + 状态判定 */
  poll?: {
    url: string;
    method?: "POST" | "GET";
    headers?: Record<string, string>;
    body?: string;
    intervalMs?: number;
    /** 状态字段 JSON 路径与完成/失败取值 */
    statusPath: string;
    doneValue: string;
    failValue?: string;
  };
  /** 最终响应里图片的 JSON 路径（url 或 base64；支持数组，如 "data[].url"） */
  resultPath: string;
  /** 最近一次真实测试通过的时间戳（校准成功 / 自愈成功时盖章；无 = 从未验证过） */
  verifiedAt?: number;
};

/* ---------------- 重试 / 用量 / 预算（稳定性与成本控制） ---------------- */
/** 重试与备用模型配置：幂等请求自动重试 + 生成类显式重试 + 耗尽换备用模型 */
export type RetryCfg = {
  /** 幂等请求（轮询/列表/搜索/下载）自动重试次数，0=关 */
  idempotentMax: number;
  /** 生成类 POST 瞬时错误重试次数，0=关（默认关：生成重试有重复扣费风险，需用户显式开） */
  submitMax: number;
  /** 退避基数 / 上限（毫秒），指数退避 + ±20% 抖动 */
  backoffBaseMs: number;
  backoffMaxMs: number;
  /** 备用模型复合键 pid::model；主模型重试耗尽后换卡再试一次。空 = 不兜底 */
  fallbackImage: string;
  fallbackVideo: string;
  fallbackAudio: string;
};

/** 单项单价（CNY），任一维度留空 = 该维度不计费 */
export type UnitPrice = {
  perCall?: number;
  perImage?: number;
  perVideoSec?: number;
  perAudioSec?: number;
  /** 每千输入 / 输出 Token */
  perIn1K?: number;
  perOut1K?: number;
};

/** 网络出口：公网请求是否强制直连（不跟随 Windows 系统代理） */
export type ProxyEndpoint = { id: string; name: string; url: string; username?: string; password?: string };
export type ProviderRouteMode = "inherit" | "direct" | "system" | "proxy" | "server";
export type ProviderRoute = { mode: ProviderRouteMode; proxyId?: string };

export type ProxyCoreNode = { id: string; name: string; kind: "hysteria2" | "vless"; server: string; port: number; /** 含凭据的 mihomo 条目，仅 DPAPI 落盘，不导出。 */ secret: string };
export type ProxyCoreCfg = { mode: "auto" | "on" | "off"; nodes: ProxyCoreNode[]; primaryId?: string };

export type NetworkCfg = {
  directAll: boolean;
  proxies?: ProxyEndpoint[];
  core?: ProxyCoreCfg;
};

/** 绘画上传副本限制；0 表示不限制该项。 */
export type ImageUploadCfg = { enabled: boolean; maxMB: number; maxEdge: number; maxMP: number };
export type ImageRequestCfg = { timeoutSeconds: number; upload: ImageUploadCfg };

/** 预算护栏：日预算 / 单次上限 / 确认阈值，0 = 不限制 */
export type Budget = {
  dailyCap: number;
  perRunCap: number;
  confirmOverCost: number;
};

/** 协议规格迁移备份仅保留脱敏请求体，不保存鉴权头或账户凭据。 */
export type ProtocolBackup = { protocolId: string; createdAt: number; reason: "grsai-image-spec-v1"; body: string; restoredAt?: number };

export type Settings = {
  /** 首次启动向导；老配置由 normalize 迁移，跳过后不自动打扰。 */
  onboarding?: { doneAt?: number; version: 1; skipped?: boolean };
  /** 仅生图：套餐用尽后允许消耗现有积分，缺省关闭。 */
  codexAllowCredits: boolean;
  /** 模型选择器：平铺或按服务商显示二级列表。 */
  modelPickerMode: "flat" | "provider";
  models: ModelsCfg;
  search: SearchCfg;
  save: SaveCfg;
  comfy: ComfyCfg;
  theme: ThemeName;
  cursorStyle: CursorStyle;
  /** 画布 GPU 加速：节点提升为合成层，平移/缩放走 GPU（默认开；遇显卡兼容问题可关） */
  gpuBoost: boolean;
  /** 任务完成/报错音效与语音播报 */
  sound: SoundCfg;
  hotkeys: Record<HotkeyAction, string>;
  /** 资产库侧边栏快捷方式 */
  shortcuts: ShortcutItem[];
  /** 生成协议（内置预设自动绑定；.momoflow 分享包也可能携带） */
  customProtocols: CustomProtocol[];
  protocolBackups?: ProtocolBackup[];
  /** 重试与备用模型（稳定性：中转站 429/5xx/网络抖动不再让工作流白跑） */
  retry: RetryCfg;
  /** 预算护栏（超阈值确认 / 超日预算阻断） */
  budget: Budget;
  /** 单价覆盖（key=模型名前缀，最长前缀优先匹配；空 = 用内置估算） */
  pricing: { overrides: Record<string, UnitPrice> };
  /** 本地超清放大引擎（DirectML 本地推理，非破坏） */
  enhance: EnhanceCfg;
  /** 本地 GGUF 引擎配置（llama-server 路径，一次性配置） */
  localLlm: LocalLlmCfg;
  /** MOMO × Eagle 资产桥 */
  eagle: EagleCfg;
  /** MCP 服务器（Streamable HTTP；工具进能力层） */
  mcp: { servers: McpServerCfg[]; localServer: { enabled: boolean; port: number } };
  /** 网络出口（公网请求强制直连等） */
  network: NetworkCfg;
  imageRequest: ImageRequestCfg;
};

export const DEFAULT_SETTINGS: Settings = {
  onboarding: { version: 1 },
  codexAllowCredits: false,
  modelPickerMode: "flat",
  models: { providers: [], defaults: {} },
  search: { provider: "tavily", apiKey: "", baseUrl: "", maxResults: 5 },
  save: { dir: "", format: "png", pattern: "{date}_{time}_{model}", autoSave: false, embedMeta: true },
  comfy: { host: "http://127.0.0.1:8188", syncV2Enabled: true },
  theme: "black",
  cursorStyle: "system",
  gpuBoost: true,
  sound: { enabled: true, speak: false, volume: 0.6 },
  hotkeys: DEFAULT_HOTKEYS,
  shortcuts: [],
  customProtocols: [],
  protocolBackups: [],
  // submitMax 默认 0：生成类重试有重复扣费风险，需用户显式开；幂等 GET 默认重试 2 次无此问题
  retry: { idempotentMax: 2, submitMax: 0, backoffBaseMs: 500, backoffMaxMs: 8000, fallbackImage: "", fallbackVideo: "", fallbackAudio: "" },
  budget: { dailyCap: 0, perRunCap: 0, confirmOverCost: 0 },
  pricing: { overrides: {} },
  enhance: { defaultTarget: "4k", tileSize: 0, tileOverlap: 32 },
  localLlm: {},
  network: { directAll: false },
  imageRequest: { timeoutSeconds: 600, upload: { enabled: false, maxMB: 8, maxEdge: 4096, maxMP: 16 } },
  // 默认全关：首次启用必须明确目标根文件夹，自动写第三方软件由用户主动开启
  eagle: {
    enabled: false,
    host: "http://127.0.0.1:41595",
    apiToken: "",
    syncMode: "manual",
    autoPushGenerated: false,
    autoPullLinked: false,
    rootFolderName: "MOMO",
    pollIntervalMs: 5000,
    metadata: { name: "newer", annotation: "newer", tags: "union", rating: "newer" },
  },
  mcp: { servers: [], localServer: { enabled: false, port: 39881 } },
};

/* ---------------- Eagle 远端 DTO（Web API V2 宽容解析） ---------------- */

/** Eagle 单条素材的最小 DTO（raw 里没有的字段一律 optional，normalizeRemoteItem 兜底） */
export type EagleRemoteItem = {
  id: string;
  name: string;
  ext: string;
  size: number;
  width?: number;
  height?: number;
  /** Eagle 库内文件路径（V2 raw 不带，按 {库}/images/{id}.{ext} 推导） */
  filePath?: string;
  tags: string[];
  folders: string[];
  annotation?: string;
  url?: string;
  star: number;
  btime?: number;
  mtime?: number;
  modificationTime?: number;
  /** Eagle 端"任何修改"都会前移的时间戳（实测改名/评分只动它，不动 modificationTime）——增量扫描主游标 */
  lastModified?: number;
  isDeleted?: boolean;
};

/** v1（单套配置）旧结构，用于迁移 */
export type LegacySettingsV1 = {
  chat?: { baseUrl: string; apiKey: string; model: string };
  image?: { baseUrl: string; apiKey: string; model: string; size?: string; protocol?: ProtocolId };
  video?: { baseUrl: string; apiKey: string; model: string; style?: string };
  search?: SearchCfg;
  save?: SaveCfg;
  comfy?: ComfyCfg;
  theme?: ThemeName;
  /** 少量早期导入包已附带声明式图片协议；迁移时保留其绑定及脱敏备份。 */
  customProtocols?: CustomProtocol[];
  protocolBackups?: ProtocolBackup[];
};

/* ---------------- ComfyUI 模板（v2：支持子工作流分支） ---------------- */
export type ComfyWfNode = {
  class_type: string;
  inputs: Record<string, unknown>;
  _meta?: { title?: string };
  /** 节点在 ComfyUI 画布上的位置（前端格式导入/往返编辑时保留；API 格式导入为自动布局估算值） */
  pos?: [number, number];
  /** 节点在 ComfyUI 画布上的尺寸（同上，推回 ComfyUI 时不至于全部默认尺寸堆叠） */
  size?: [number, number];
};

export type ComfyParamKind = "text" | "number" | "seed" | "image" | "toggle";

/** ComfyUI 文本输入映射的来源选择（ComfyData.textInputMap 的值）：
 *  指定来源 / 合并全部只改本轮提交副本，不写回手填参数；「不接入」保持本地值，不回退自动。 */
export type ComfyTextSource =
  | { from: "node"; nodeId: string; index?: number } // 指定上游节点的第 index 段文本（0 起，缺省第 1 段）
  | { from: "merge" } // 合并全部上游文本（换行分隔）
  | { from: "none" }; // 明确不接入上游文本

/** ComfyUI 控件元数据；随模板保存，服务离线时仍可选择和输入。 */
export type ComfyWidgetMeta = {
  options?: (string | number | boolean)[];
  displayName?: string;
  tooltip?: string;
  min?: number;
  max?: number;
  step?: number;
  widget?: "slider" | "number" | "text" | "toggle" | "combo";
  multiline?: boolean;
};

export type ComfyExposedParam = {
  key: string; // `${nodeId}.${input}`
  nodeId: string;
  input: string;
  label: string;
  kind: ComfyParamKind;
  value: string | number | boolean;
  /** 缓存元数据的节点类型；类型变化时不能沿用旧控件约束。 */
  classType?: string;
} & ComfyWidgetMeta;

/** 子工作流分支的语义色名（样式通过主题 token + color-mix 生成，不硬编码 rgba） */
export type ComfyVariantColor = "blue" | "green" | "orange" | "purple" | "cyan" | "pink";

/** 子工作流分支的输入/输出能力标识，供后续导演台配方与绑定向导使用 */
export type ComfyCapability =
  | "text-to-image"
  | "image-to-image"
  | "text-to-video"
  | "image-to-video"
  | "first-last-to-video"
  | "reference-to-video"
  | "video-to-video"
  | "custom";

/** 语义槽标识：首帧/尾帧/角色参考/提示词等，供后续语义绑定使用 */
export type ComfySemantic =
  | "prompt"
  | "negativePrompt"
  | "firstFrame"
  | "lastFrame"
  | "referenceImage"
  | "referenceVideo"
  | "referenceAudio"
  | "layoutGuide"
  | "poseGuide"
  | "characterRef"
  | "shotScale"
  | "lighting"
  | "controlVideo"
  | "duration"
  | "width"
  | "height"
  | "fps"
  | "seed"
  | "loraName"
  | "loraStrength"
  | "custom";

/** 语义槽在 ComfyUI 工作流中的具体绑定位置 */
export type ComfySlotBinding = {
  nodeId: string;
  input: string;
  index?: number;
};

/** 一个语义槽的完整定义（属于具体 variant，不挂在整个模板上） */
export type ComfySemanticSlot = {
  id: string;
  label: string;
  semantic: ComfySemantic;
  media: "text" | "image" | "video" | "audio" | "number" | "boolean";
  required: boolean;
  maxItems?: number;
  bindings: ComfySlotBinding[];
};

/** 子工作流分支：一个工作流文件可拆成多个可命名、着色、独立运行的分支 */
export type ComfyVariant = {
  id: string;
  name: string;
  color: ComfyVariantColor;
  /** 归属此分支的节点 id（其余节点不参与本分支提交） */
  nodeIds: string[];
  /** 本分支的输出节点 id（可多个） */
  outputNodeIds: string[];
  /** 被多个分支共享的节点 id（如模型加载节点） */
  sharedNodeIds?: string[];
  /** 本分支内仍需忽略的节点（沿用现有 pruneDisabled 安全逻辑） */
  disabledNodes?: string[];
  /** 本分支暴露的可调参数（与顶层 params 同构） */
  params: ComfyExposedParam[];
  /** 语义槽（首版为空数组，阶段 1+ 的绑定向导填充） */
  slots?: ComfySemanticSlot[];
  /** 分支能力标识（阶段 1+ 填充） */
  capability?: ComfyCapability;
  /** 语义槽校验时间戳（工作流指纹变化后失效） */
  verifiedAt?: number;
  /** 工作流结构指纹（用于检测工作流内容变化后让 verifiedAt 失效） */
  fingerprint?: string;
};

export type ComfyTemplate = {
  /** 源目录派生的只读运行缓存；定制须复制后清除该标志与 workflowId。 */
  sourceManaged?: boolean;
  id: string;
  name: string;
  workflow: Record<string, ComfyWfNode>;
  /** v1 兼容字段：无 variants 时作为「默认分支」的参数来源 */
  params: ComfyExposedParam[];
  /** v1 兼容字段：无 variants 时作为「默认分支」的输出节点 */
  outputNodeId?: string;
  /** v1 兼容字段：被忽略的节点，运行时剔除，下游自动跨接到其上游 */
  disabledNodes?: string[];
  createdAt: number;
  /** v2：子工作流分支。无此字段或空数组时，comfyStore 加载会生成一个 default 分支 */
  variants?: ComfyVariant[];
  /** Comfy 工作流同步：关联的同步工作流 id（有值 = 该模板由同步服务派生/维护，源文件改了自动跟） */
  workflowId?: string;
};

/* ---------------- Comfy 工作流无感同步（插件规格 v1.0 · M1） ---------------- */

/** 同步模式（规格 §8）：默认 comfy_master（ComfyUI 主控，MOMO 只读，绝不写回） */
export type ComfySyncPolicy = "comfy_master" | "bidirectional" | "momo_master" | "manual";

/** 工作流同步状态（规格 §6.4） */
export type ComfySyncStatus =
  | "untracked" // 扫描发现但用户尚未勾选同步
  | "pending_import" // 已勾选、排队首次入库
  | "syncing" // 正在同步
  | "synced" // 已同步，与源一致
  | "source_changed" // 源有改动待同步（自动模式会立刻消费掉，通常停留极短）
  | "invalid" // 源文件当前不是有效 JSON / 不被识别（旧版本继续可用）
  | "source_offline" // 所属来源离线
  | "source_deleted" // 源文件被删除（快照与模板保留）
  | "detached" // 所属来源被删除（数据保留为 MOMO 本地副本，可重新关联）
  | "paused" // 用户暂停同步
  | "derive_failed"; // UI Workflow 已入库但 API Prompt 派生失败（多为 ComfyUI 离线/缺节点）

/** 来源路径形态 */
export type ComfySyncSourceKind = "local" | "removable" | "mapped_drive" | "unc";

/** 同步来源（规格 §9.1）：一个 ComfyUI 工作流目录 */
export type ComfySyncSource = {
  id: string;
  name: string;
  /** workflows 目录的绝对路径 */
  rootPath: string;
  kind: ComfySyncSourceKind;
  enabled: boolean;
  includeSubdirectories: boolean;
  /** 自动跟踪该来源新增的工作流（用户授权后才开，规格 FR-003） */
  autoTrackNewWorkflows: boolean;
  defaultPolicy: ComfySyncPolicy;
  /** 是否允许写回（M1 恒为 false；M2 双向同步的开关位） */
  allowWriteBack: boolean;
  ignorePatterns: string[];
  lastScanAt?: number;
  lastOnlineAt?: number;
  status: "online" | "offline" | "permission_denied" | "scanning";
};

/** 同步工作流的索引记录（正文与版本快照在 AppData/comfy-sync，由 Rust 读写） */
export type ComfySyncedWorkflow = {
  workflowId: string;
  sourceId: string;
  relativePath: string;
  absolutePath: string;
  displayName: string;
  format: "ui_v04" | "api_only";
  policy: ComfySyncPolicy;
  status: ComfySyncStatus;
  /** 源文件当前内容 SHA-256 */
  sourceHash: string;
  /** 上次成功入库的内容哈希（同步基线） */
  baseHash: string;
  /** 语义哈希（键排序后；识别“仅格式化/无关字段变化”与改名对账用） */
  semanticHash?: string;
  /** 结构指纹（节点类型序列+连线数；改名/移动识别的弱匹配信号） */
  structureFingerprint?: string;
  /** UI Workflow 自带的顶层 id（ComfyUI 1.x 保存通常有；身份识别优先级之一） */
  graphId?: string;
  revision: number;
  sourceModifiedAt: number;
  syncedAt?: number;
  /** 文件 stat 快照（mtime/size 变了才读正文算哈希，省 IO） */
  statSize?: number;
  statMtimeMs?: number;
  warnings: string[];
  /** 用户标记永久保留的版本号（版本清理策略，规格 FR-013） */
  pinnedRevisions?: number[];
  /** 由该工作流派生的模板 id（comfy-templates 里的关联） */
  templateId?: string;
  /** M2：上次派生时的参数基线值（key=`nodeId.input`→值）。写回时与模板当前值 diff 出补丁；
   *  也是字段级三方合并里「双方共同基线」（规格 FR-015） */
  baseParamValues?: Record<string, unknown>;
}

/** M2 写回的一条参数补丁（与 writeBack.ts 的 ParamPatch 同构；types 为唯一类型源） */
export type ComfyParamPatch = {
  key: string;
  nodeId: string;
  input: string;
  value: unknown;
  label?: string;
};

/** M2 写回冲突（规格 FR-015 / §11.3）。正文不落索引：基线从版本快照取、源文本解决时现读 */
export type ComfySyncConflict = {
  id: string;
  workflowId: string;
  createdAt: number;
  /** 基线对应的版本号（快照即双方上次同步内容） */
  baseRevision: number;
  /** MOMO 侧待写回的参数补丁 */
  patches: ComfyParamPatch[];
  /** 字段级冲突明细（双方同字段不同值） */
  fields: Array<{ key: string; label?: string; baseValue: unknown; sourceValue: unknown; momoValue: unknown }>;
  status: "open" | "resolved";
  resolvedAt?: number;
  resolution?: "source" | "momo" | "exported" | "later";
};;

/** 同步中心可见的一次同步事件（最近事件列表，规格 NFR-005） */
export type ComfySyncEventLog = {
  id: string;
  workflowId?: string;
  sourceId?: string;
  level: "info" | "warn" | "error";
  event: string;
  message: string;
  createdAt: number;
};

/* ---------------- 画布模板（组/所选打包保存，可反复实例化） ---------------- */
/** 模板内节点：位置为相对模板左上角的偏移；data 已清洗（无运行结果/大图） */
export type TemplateNode = {
  /** 模板内的局部 id（实例化时重新生成） */
  tid: string;
  kind: NodeKind;
  x: number;
  y: number;
  data: Record<string, unknown>;
  /** 组成员：父节点的 tid */
  parentTid?: string;
  /** 组框尺寸 */
  w?: number;
  h?: number;
};
export type TemplateEdge = { sourceTid: string; targetTid: string; sourceHandle?: string; targetHandle?: string };
export type BoardTemplate = {
  id: string;
  name: string;
  nodes: TemplateNode[];
  edges: TemplateEdge[];
  /** 内置示例模板（不可删除、不落盘） */
  builtin?: boolean;
  createdAt: number;
};

/* ---------------- .momoflow 分享包（v2：可内嵌素材） ---------------- */
/** 导入时检测对方缺少的服务商配置 */
export type MomoflowRequires = {
  /** 需要的模型名列表（提示对方在「模型配置」补齐） */
  models: string[];
  /** 随包附带的协议（密钥留空，对方按需填） */
  protocols?: CustomProtocol[];
};
/** .momoflow 文件载荷：v1 纯模板；v2 可内嵌素材（大图收进 assets，节点 data 用 momoblob:<hash> 引用） */
export type MomoflowPayload = {
  app: "momo-canvas";
  type: "boardflow";
  version: 2;
  template: BoardTemplate;
  /** hash → dataURL（含素材导出时存在；导入时回填到节点 data） */
  assets?: Record<string, string>;
  /** 对方导入时缺这些配置会被提示 */
  requires?: MomoflowRequires;
};
/** 导入结果：用于在 UI 提示缺失的服务商/协议配置 */
export type ImportResult = {
  name: string;
  missing: { models: string[]; protocols: CustomProtocol[] };
};

/* ---------------- 画板 ---------------- */
export type BoardMeta = {
  id: string;
  name: string;
  projectId?: string;
  updatedAt: number;
  /** 上次的视图位置/缩放（重开软件或切回画布时恢复） */
  viewport?: { x: number; y: number; zoom: number };
  hiddenProjectAssets?: string[];
};

/* ---------------- 生成记录（会话内时间线） ---------------- */
export type GalleryItem = {
  id: string;
  kind: "image" | "video";
  src: string;
  prompt?: string;
  model?: string;
  nodeId?: string;
  time: number;
};

/* ---------------- 资产库 ---------------- */
/** vector = 矢量文件（SVG）：智能矢量节点产物 / 导入的 .svg，单独分类 */
export type AssetKind = "image" | "video" | "audio" | "pdf" | "vector" | "other";

/** 生成参数快照：画布生成物收录时随资产落盘，「Remix」可据此还原一个配置好的生成节点 */
export type AssetGenMeta = {
  visualDesign?: {
    presets: { category: string; values: string[]; version?: number }[];
    brand?: BrandKit;
  };
  /** 还原成哪种节点 */
  nodeKind: "imageGen" | "videoGen";
  /** 发给模型的最终提示词 */
  prompt?: string;
  /** 复合键 providerId::model */
  modelId?: string;
  size?: string;
  aspect?: string;
  resolution?: string;
  quality?: string;
  /** 生图输出快照；旧资产缺省仍为静态图片。 */
  outputFormat?: "png" | "gif" | "svg";
  gifFrameCount?: number; gifFrameMs?: number; complexity?: "low" | "medium" | "high";
  gifSize?: ImageGenData["gifSize"];
  svgModel?: string;
  svgReasoning?: ImageGenData["svgReasoning"];
  width?: number;
  height?: number;
  lang?: "zh" | "en";
  creativity?: number;
  /** 随机种子（Remix/复现用） */
  seed?: number;
  /** 负向提示词 */
  negative?: string;
};

export type AssetItem = {
  directorySource?: { relativePath: string; sha256: string; bindingId?: string };
  /** Explicit library revision. Existing nodes keep their original media. */
  previousVersionId?: string;
  /** 测试结果来源，派生及重新拖入画布时继续保留。 */
  testModel?: true;
  /** 只读取回原Codex图片时的实际原输出身份，不代表新模型调用。 */
  codexOriginal?: {taskId:string;requestSha256:string;itemId:string;sha256:string};
  id: string;
  kind: AssetKind;
  /** 显示名 */
  name: string;
  /** 磁盘绝对路径（浏览器预览模式下为 blob/data URL） */
  path: string;
  /** 用户保存目录的文件引用；删除图库索引不得删除此原文件。 */
  externalFile?: true;
  /** 缩略图路径（图片/视频有；浏览器模式为 dataURL） */
  thumb?: string;
  mime: string;
  /** 字节数 */
  size: number;
  width?: number;
  height?: number;
  prompt?: string;
  /** 资产册中的中文生成提示词；与 promptEn 成对保存，不互相覆盖 */
  promptZh?: string;
  /** 资产册中的英文生成提示词；H3/MOMO 执行时优先使用英文空间说明 */
  promptEn?: string;
  /** 资产册稳定编号，如 SCENE-01 / LAYOUT-03 */
  catalogId?: string;
  /** 资产册来源 MD 的绝对路径或浏览器相对标识 */
  catalogSource?: string;
  /** 资产册声明的用途：普通外观参考或仅用于空间规划的站位图 */
  catalogRole?: "appearance" | "spatialLayout";
  /** 资产册「使用分段」（1-based 片段序号；-1 = 全部片段）——剧本重拆后按它把资产重新绑回参考槽 */
  catalogSegments?: number[];
  /** 站位图的中文空间锁；不等同于生图提示词 */
  spatialLockZh?: string;
  /** 站位图的英文空间锁；图片槽不足时转为文字继续约束视频 */
  spatialLockEn?: string;
  model?: string;
  folderId?: string | null;
  /** 标签（去重、保序） */
  tags?: string[];
  /** 来源：canvas 生成 / import 导入 / eagle 拉回 */
  source: "canvas" | "import" | "eagle";
  /** Eagle 端评分（0~5，未同步过无此字段） */
  rating?: number;
  /** Eagle 端说明（annotation 的本地镜像，双向按策略合并） */
  annotation?: string;
  /** 生成参数快照（画布生成物才有）：资产卡「Remix」按此还原生成节点 */
  gen?: AssetGenMeta;
  /** 资产所属画布，旧资产按节点归属回退。 */
  boardId?: string;
  /** 该资产来自哪个画布生成节点（资产卡「定位到画布节点」用；老资产无此字段） */
  nodeId?: string;
  /** 自主任务来源与输入资产引用；仍在原图库保存，不另建资产系统。 */
  agentRun?: { runId: string; taskId: string; attemptId: string; inputAssetIds: string[]; version: number };
  /** 同一次生成的多个结果共用；资产库据此折叠成一张组卡片 */
  groupId?: string;
  /** 组卡片标题；同组成员保持一致 */
  groupLabel?: string;
  /** 普通多图生成 / 电商长图切片组 */
  groupKind?: "generation" | "ecom";
  /** 组内稳定槽位；电商切片重生时替换原槽位，避免同组堆积旧版本 */
  groupSlot?: string;
  /** 组卡封面优先级：电商最终长图为 true */
  groupCover?: boolean;
  /** 导演台来源（可选，资产库可按导演项目/片段分组定位，方案 §8.3） */
  director?: {
    projectId: string;
    sceneId?: string;
    segmentId?: string;
    takeId?: string;
    role?: "firstFrame" | "lastFrame" | "reference" | "generated" | "export" | "previz" | "audio";
  };
  /** 内容指纹（导演台参考图去重用：同一 dataURL 反复同步只收录一次） */
  contentHash?: string;
  /** 3.5 P2：项目文件夹镜像路径（绑定目录后产物写入项目目录的绝对路径；未绑定为空） */
  projectRelPath?: string;
  /** 3.5：多项目镜像账本（同一去重资产被多个项目引用时，每个项目各自的落盘路径；键 = projectId） */
  projectMirrors?: Record<string, string>;
  /** 收藏：资产库「收藏」筛选置顶展示 */
  fav?: boolean;
  /** 回收站时间戳：非空 = 在回收站里（删除不再直接删文件，等彻底清理） */
  deletedAt?: number;
  /** 生成耗时（毫秒，画布生成物才有；老资产无此字段，卡片角标判空） */
  durationMs?: number;
  /** Eagle 绑定信息（同步过才写；重启后据此恢复绑定） */
  eagle?: EagleAssetLink;
  /** 版本谱系（Eagle 端编辑拉回/衍生导入时保留原资产并挂到谱系上） */
  lineage?: AssetLineage;
  createdAt: number;
};

/* ---------------- MOMO × Eagle 资产桥 ---------------- */

/** 同步模式：manual 手动 / push 只推送 / bidirectional 双向 */
export type EagleSyncMode = "manual" | "push" | "bidirectional";

/** 元数据冲突策略（字段级：谁赢 / 合并） */
export type EagleMetaPolicy = {
  name: "momo" | "eagle" | "newer";
  annotation: "momo" | "eagle" | "newer";
  tags: "union" | "momo" | "eagle";
  rating: "momo" | "eagle" | "newer";
};

export type EagleCfg = {
  enabled: boolean;
  host: string;
  /** Eagle API Token（Eagle 偏好 → 开发者里可查；非空时 DPAPI 加密落盘） */
  apiToken: string;
  syncMode: EagleSyncMode;
  autoPushGenerated: boolean;
  autoPullLinked: boolean;
  rootFolderId?: string;
  rootFolderName: string;
  pollIntervalMs: number;
  metadata: EagleMetaPolicy;
};

/** MCP 服务器（Streamable HTTP）——连接后工具自动注册进能力层，创作助手 tool 动作可调 */
export type McpServerCfg = {
  id: string;
  name: string;
  /** Streamable HTTP 端点（如 https://example.com/mcp）；stdio 服务器暂不支持 */
  url: string;
  enabled: boolean;
  /** 附加请求头（远程 MCP 的鉴权，如 { Authorization: "Bearer xxx" }） */
  headers?: Record<string, string>;
  /** Compatibility profile for an opted-in tool host on this PC. */
  localHost?: "browser" | "windows" | "blender" | "resolve";
};

/** 资产 ↔ Eagle 项目 的绑定状态机 */
export type EagleLinkState =
  | "synced"
  | "queued"
  | "pushing"
  | "pulling"
  | "local-dirty"
  | "remote-dirty"
  | "conflict"
  | "offline"
  | "error";

export type EagleAssetLink = {
  /** 对素材库路径规范化后的稳定指纹，不假设 Eagle 提供 libraryId */
  libraryKey: string;
  libraryName?: string;
  itemId: string;
  /** MOMO 生成的配对标识（主账本在本地映射） */
  pairId: string;
  linkedAt: number;
  lastRemoteModifiedAt?: number;
  lastLocalFingerprint?: string;
  lastRemoteFingerprint?: string;
  state: EagleLinkState;
  /** 最近一次错误摘要（角标 hover 说明用） */
  error?: string;
};

/** 非破坏版本谱系：原资产保留，新版本沿 parentAssetId 挂链 */
export type AssetLineage = {
  parentAssetId?: string;
  rootAssetId: string;
  revision: number;
  reason?: "eagle-edit" | "momo-regenerate" | "plugin-derived" | "manual-import";
};

export type AssetFolder = { id: string; name: string };

/* ---------------- 导演台（Director）---------------- */
//
// 方案 §5 数据层级：Project → Scene → Segment → Shot → Take
// 本轮（项目壳切片）只实现最小结构，后续切片逐步填充 scenes/segments/takes/recipes/timeline。
// 节点 data 只保存项目引用（projectId），完整项目数据由 directorStore 独立持久化到 director-projects.json。

/** 画布上的导演台节点 data（极简：只存项目引用 + 摘要字段） */
export type DirectorData = {
  status: RunStatus;
  entry?: "previz" | "edit";
  storyboardSourceNodeId?: string;
  error?: string;
  /** 关联的导演项目 id（directorStore 里的 DirectorProject.id） */
  projectId?: string;
  /** 当前成片地址（导出后写回，作为视频输出口的值） */
  outputUrl?: string;
  /** 成片封面 */
  cover?: string;
  /** 进度文案（如「生成中 3/8」） */
  progress?: string;
};

/** 导演角色（人物连续性描述） */
export type DirectorCharacter = {
  /** 仅明确合同正文的追加式来源版本；缺省旧记录不推断所有权。 */
  agentBible?: AgentBibleLink;
  id: string;
  name: string;
  /** 外观与服装说明（连续性约束） */
  continuity: string;
  /** 角色参考图资产 id（可选，从角色卡/资产库拖入） */
  assetIds?: string[];
  /* —— 3.0 角色库实体扩展（全部可选，v2 数据无感升级，方案 §6.3）—— */
  /** 基础身份一句话（年龄/体型/气质锚点） */
  identity?: string;
  /** 外貌锚点（五官/发型/肤色等固定特征，独立于服装） */
  appearanceAnchors?: string;
  /** 服装组（多套外观，如 日常 / 夜行 / 受伤），每套含说明与参考图 */
  outfits?: Array<{ id: string; name: string; desc: string; assetIds?: string[] }>;
  /** 参考图分类槽：正面/侧面/全身/表情/动作 */
  refViews?: Record<string, string[]>;
  /** 声音参考说明（音色描述/演员参考） */
  voiceDesc?: string;
  /** 默认 TTS 音色（audio 角色模型 voice） */
  ttsVoice?: string;
  /** 修订版本号（每次保存 +1；片段快照记当时的 rev，用于「角色来源已更新」判定） */
  rev?: number;
  /** 锁定身份：角色同步不覆盖其出场片段的提示词 */
  locked?: boolean;
  updatedAt?: number;
};

/** 镜头（片段内的景别/机位/剪辑变化，方案 §5） */
export type DirectorShot = {
  /** 本镜显式资料选择；缺省保留旧编译，不按active或姓名补写。 */
  biblePins?: DirectorShotBiblePins;
  id: string;
  startSec: number;
  endSec: number;
  /** 景别：大全景/全景/中景/近景/特写 */
  shotSize: string;
  /** 摄影机/运镜 */
  camera: string;
  /** 动作描述 */
  action: string;
  /** 音频提示（对白/音效/音乐） */
  audio: string;
};

/** 生成片段（一次视频模型任务，方案 §5） */
export type DirectorSegment = {
  /** 从故事板交给剪辑时的镜头身份，用来补交片段并保留剪辑决定。 */
  storyboardShotId?: string;
  bibleConstraint?: { state: "pending" | "save-unconfirmed"; inputFingerprint: string; at: number };
  agentStoryboard?: AgentStoryboardSegmentSource;
  id: string;
  /** Agent只使绑定的受影响镜头待更新；旧Take及其他镜头保留。 */
  agentSource?: { runId: string; taskId: string; pending: boolean; initialSignature?: string };
  /** 手动选定的出场角色；空数组表示明确无人，旧项目缺省仍按文本识别。 */
  characterIds?: string[];
  definitionIds?: string[];
  musicIntent?: "none" | "ambient" | "music";
  relayMode?: "auto" | "continue" | "cut";
  sceneId: string;
  durationSec: number;
  summary: string;
  /** 对白原文（逐句） */
  dialogue: string[];
  shots: DirectorShot[];
  /** 承接上一段的连续性说明 */
  continuityIn?: string;
  /** 本段结束状态（供下一段继承） */
  continuityOut?: string;
  /** 对应的原文范围（字符起止，防 LLM 丢段） */
  scriptRange?: [number, number];
  /** 用户锁定的片段（重新拆分时不覆盖） */
  locked?: boolean;
  /** 该片段采用的 Take id（null = 未选片） */
  approvedTakeId?: string | null;
  /** 该片段的所有 Take（图片/视频版本） */
  takes?: DirectorTake[];
  /** 片段级素材槽（首帧/尾帧/角色参考/动作参考，覆盖项目全局槽） */
  slots?: DirectorSlotValue[];
  /** 片段级生成配方 id（覆盖项目默认） */
  recipeId?: string;
  /** 片段级提示词覆盖 */
  promptOverride?: string;
  /** 最终提示词覆盖（编辑「预览最终提示词」所得的整段最终文本）：生成时跳过风格/Skill/负向的自动拼接，只前置参考素材编号说明 */
  promptFinalOverride?: string;
  /** 分段识别出的视频规格（分辨率/帧率/时长 + 来源原文；3.5） */
  videoSpec?: SegmentVideoSpec;
  /** H3 双语提示词（3.5 P3：中文审阅稿 + 英文执行稿；英文是模型请求真相） */
  h3Prompt?: H3BilingualPrompt;
  /** 中文写作与英文待审稿；采用前不进入模型执行请求。 */
  h3Authoring?: { zh: string; rules: string; enDraft?: string; reviewDraft?: string; baseEn?: string; context?: string; problems?: string[] };
  /** 分离锁（3.5：结构锁 ≠ 执行稿锁；旧 locked 迁移为 structure） */
  locks?: SegmentLocks;
  /** 该片段的剧本原文（规则切段时留存，供 AI 精读/重拆取全文；直录段不用——原文即 promptOverride） */
  scriptText?: string;
  /* —— 3.3 §7：model-adapter 阶段产物快照（哪版 Skill、按什么模式合同精炼的）—— */
  refinedBy?: { at: number; skills: string; mode: string };
};

/** 场景（同一地点/时间/戏剧事件，方案 §5） */
export type DirectorScene = {
  id: string;
  location: string;
  segments: DirectorSegment[];
  /** 场景级连续性规则（光线/色调/环境音） */
  continuityRule?: string;
};

/** 素材槽值（方案 §7.7） */
export type DirectorSlotValue = {
  semantic: ComfySemantic;
  /** 绑定的资产 id 列表（多参考时有序） */
  assetIds: string[];
  /**
   * 是否上游自动同步产物。缺省视为 true（旧数据槽位全是同步产物，断开上游会被清理）；
   * 手动添加的槽位必须显式设为 false，同步清理时保留。
   */
  auto?: boolean;
  /** 展示名（refsNote 编号说明里替代语义默认名；尾帧接力的虚拟槽用它标「上一段尾帧」） */
  label?: string;
  /** 普通外观参考或空间站位规划图；后者不得把俯视图、箭头、标签画进成片 */
  referenceRole?: "appearance" | "spatialLayout";
  /** 来自资产册的稳定编号，用于重复导入时原位同步而非堆叠 */
  catalogId?: string;  /** 自动空间接力素材：桥接帧或上一段末尾动作片段；关闭接力时保留资产但不参与生成 */
  relayKind?: "frame" | "clip";
  /** 接力素材来自哪个已完成 Take；相同来源重跑时复用，避免重复截取与落盘 */
  relaySourceTakeId?: string;
};

/** 生成配方（方案 §7.5 / §20.1）；3.3 §4.2：模式补全（l2v 仅尾帧反推等） */
export type DirectorRecipe = {
  id: string;
  name: string;
  engine: "comfy" | "provider";
  output: "image" | "video";
  mode: "t2i" | "i2i" | "t2v" | "i2v" | "fl2v" | "l2v" | "r2v" | "audio2v" | "extend" | "v2v" | "edit";
  /** ComfyUI 配方：模板 + 子分支 */
  templateId?: string;
  variantId?: string;
  /** 远程配方：服务商模型复合键 */
  providerModelKey?: string;
  /** 能力快照（切换配方时检查兼容性） */
  capabilitySnapshot?: {
    maxDurationSec?: number;
    durations?: number[];
    aspects?: string[];
    resolutions?: string[];
    firstFrame: boolean;
    lastFrame: boolean;
    referenceImages: number;
    referenceVideos: number;
    referenceAudio: number;
    nativeAudio: boolean;
  };
  defaultParams: Record<string, string | number | boolean>;
};

/** 版本快照（方案 §7.9，不可变） */
export type DirectorTake = {
  /** 只记录本次导演上传准备事实；不保存URL/原图/密钥，不作为重启后的owner授权。 */
  bibleFramePreparation?:{schemaVersion:1;state:'source-only'|'uploading'|'prepared'|'failed';at:number;entries:ApimartFrameUploadAudit[]};
  /** 新pin路径实际请求冻结；旧Take不回填。fingerprint不冒充文件SHA。 */
  bibleInput?: DirectorBibleTakeInput;
  /** 仅新pin请求：严格提交意图/原服务回执；unknown绝不自动重投。 */
  bibleSubmission?: { schemaVersion:1; state:"intent"|"accepted"|"unknown"|"complete"|"failed"|"not-submitted"; at:number; intentAt?:number; providerJob?:AgentProviderJob; remoteProviderJob?:DirectorRemoteProviderJob; remoteTerminal?:{source:"remote-provider-status";jobId:string;status:string;responseSHA256:string;at:number}; terminal?:{state:"failed";source:"comfy-history-error";providerJobId:string;at:number}; reason?:string;
    /** 原job只读回收的实际文件；先保存此凭证再收录，崩溃后按同scope/SHA复用，绝不补造旧历史。 */
    comfyRecovery?: { schemaVersion:1; jobFingerprint:string; inputFingerprint:string; outputNodeId:string; file:{filename:string;subfolder?:string;type?:string}; sha256:string; byteLength:number; assetId?:string; state:'output-read'|'asset-saved'|'complete'; at:number };
  };
  id: string;
  /** 原图库/原执行账本的不可变来源，不由名称推断版本。 */
  agentSource?: { runId: string; taskId: string; assetId: string; inputSignature: string } & (
    {kind?:'generated';attemptId:string} |
    {kind:'manual-replacement';replacementId:string;sha256:string;attemptId?:never}
  );
  segmentId: string;
  kind: "image" | "video";
  target: "storyboard" | "firstFrame" | "lastFrame" | "clip";
  status: "queued" | "running" | "done" | "error" | "cancelled" | "unknown";
  assetId?: string;
  error?: string;
  promptSnapshot: string;
  recipeSnapshot?: DirectorRecipe;
  slotSnapshot?: DirectorSlotValue[];
  paramSnapshot?: Record<string, unknown>;
  /* —— 3.5：统一视频规格快照（请求值/实际值/来源/调整，可追溯）—— */
  requestedVideoSpec?: ResolvedVideoSpec["requested"];
  appliedVideoSpec?: ResolvedVideoSpec["applied"];
  videoSpecSources?: ResolvedVideoSpec["source"];
  videoSpecAdjustments?: ResolvedVideoSpec["adjustments"];
  workflowFingerprint?: string;
  createdAt: number;
  /** 开始执行时刻（区别于 createdAt 的入队时刻；耗时展示用它算，排队等待不计入） */
  startedAt?: number;
  /** 结束时间戳（done/error/cancelled 时写入；与 startedAt 差值即生成耗时，版本卡展示用） */
  finishedAt?: number;
  /** 是否标记采用（进入时间线） */
  approved?: boolean;
  /** 星标/备注 */
  starred?: boolean;
  note?: string;
  /** 派生来源：本 Take 是从哪个原始 Take 经后处理派生而来（派生链，方案 §20.5） */
  derivedFrom?: { takeId: string; postRecipeId: string; postRecipeName: string };
  /** 生成时实际执行的 Skill 栈快照（方案 §17.4：结果可追溯用的是哪个版本规则） */
  skillSnapshots?: SkillRunSnapshot[];
};

/** 全局/场景/片段规则（方案 §20.4） */
export type DirectorRuleSet = {
  name: string;
  positive: {
    style?: string;
    visualTone?: string;
    lighting?: string;
    cameraLanguage?: string;
    sceneContinuity?: string;
    promptPrefix?: string;
    promptSuffix?: string;
  };
  negative: {
    noSubtitles?: boolean;
    noWatermark?: boolean;
    noBackgroundMusic?: boolean;
    noDialogue?: boolean;
    noText?: boolean;
    extra?: string[];
  };
  generation: {
    aspect?: string;
    resolution?: string;
    fps?: number;
    nativeAudio?: boolean;
  };
};

/* —— 3.5 统一视频规格：严格限定分辨率/帧率/时长三项（方案 §6）—— */
export type VideoResolution = {
  /** 标准标签（1080p / 1920×1080） */
  label: string;
  width?: number;
  height?: number;
};

export type VideoSpecValues = {
  resolution?: VideoResolution;
  fps?: number;
  durationSec?: number;
};

export type VideoSpecSource = "segment-title" | "segment-metadata" | "segment-body" | "project-prefix" | "project-default" | "recipe-default" | "user";

/** 分段识别出的规格与命中来源（原文可核对） */
export type SegmentVideoSpec = VideoSpecValues & {
  sources?: Partial<Record<keyof VideoSpecValues, { kind: VideoSpecSource; raw: string; line?: number }>>;
  /** 用户手动覆盖的项（逐项独立；恢复自动 = 删掉对应字段）。手改后 source 必须是 "user" */
  user?: VideoSpecValues;
};

/** 项目统一默认规格（未识别出分段值时的兜底） */
export type VideoSpecDefaults = {
  /** 用户确认的新项目画幅或帧率，旧交付沿用原签名。 */
  linkedOutput?: true;
  resolution?: VideoResolution;
  fps?: number;
  /** 仅作为未识别出分段时长时的默认值 */
  durationSec?: number;
};

/** resolveVideoSpec 的最终结果：请求值/实际值/逐项来源/引擎调整。
 *  applied 只写「真实注入成功」的项——引擎不支持或模板没有对应入口时该项缺省，
 *  差异必须出现在 adjustments 里（applied 为 null），不允许把 requested 复制成 applied。 */
export type ResolvedVideoSpec = {
  requested: { resolution: VideoResolution; fps: number; durationSec: number };
  applied: { resolution?: VideoResolution; fps?: number; durationSec?: number };
  source: Partial<Record<keyof VideoSpecValues, VideoSpecSource>>;
  adjustments: Array<{ field: "resolution" | "fps" | "durationSec"; requested: unknown; applied: unknown; reason: string }>;
};

/* —— 3.5 P3：H3 双语提示词 —— */
/** 单语言的 H3 结构化提示词（六段式的确定性提取结果） */
export type H3PromptLanguageData = {
  title: string;
  purpose?: string;
  continuityMode?: "opening" | "continuity_relay" | "hard_cut";
  continuityIn?: string;
  spatialLock?: string;
  continuityOut?: string;
  /** 参考提及顺序（RefImgN / <Picture N> 计划） */
  referenceOrder?: string[];
  characters?: string;
  scene?: string;
  props?: string;
  /** 原语言对白（<d>[语言]…</d> 或 Dialogue 行；TTS/字幕真源） */
  dialogue?: string[];
  camera?: string;
  /** 提示词正文（英文执行稿 = 模型请求真相；中文审阅稿仅供人读） */
  promptBody: string;
};

export type H3BilingualPrompt = {
  zh?: H3PromptLanguageData;
  /** 中文审阅稿待确认草稿：模型生成后对白校验未过时暂存（不覆盖已有 zh），用户核对后升级或丢弃 */
  zhDraft?: H3PromptLanguageData;
  en: H3PromptLanguageData;
  source: "paired-files" | "skill" | "manual" | "legacy";
  syncStatus: "synced" | "zh-newer" | "en-newer" | "conflict";
  generatedAt?: number;
};

export type SegmentLocks = {
  /** 结构锁：禁止重新拆段/删除/重排（成品直录默认开） */
  structure: boolean;
  /** 中文审阅稿锁 */
  reviewZh: boolean;
  /** 英文执行稿锁：任何 Skill/角色同步都不得改写，只标过期 */
  executionEn: boolean;
};

/** 3.5 项目文件夹绑定（P2 落地；类型先行） */
export type DirectorWorkspaceBinding = {
  mode: "managed" | "linked";
  rootPath: string;
  sourceScriptPath?: string;
  sourceScriptHash?: string;
  manifestPath: string;
  /** 资产册相对路径（相对 rootPath，如 "资产提示词.md" / "全部素材/资产提示词.md"）——绝不存 Markdown 内容 */
  assetCatalogPath?: string;
  segmentRootPath?: string;
  lastIndexedAt?: number;
  indexFingerprint?: string;
  status: "ready" | "missing" | "changed" | "conflict";
  writePolicy: "copy-into-project" | "reference-in-place";
  /** 绑定即导入的指纹（重复绑定同一目录幂等：内容没变就跳过对应导入步骤） */
  imported?: {
    fullScriptHash?: string;
    segEnHash?: string;
    segZhHash?: string;
    assetCatalogHash?: string;
    at: number;
  };
};

/** 时间线条目（采用版本顺序，方案 §7.10） */
export type DirectorTimelineEntry = {
  segmentId: string;
  takeId: string;
  /** 实际时长（秒，来自采用 Take） */
  durationSec: number;
  /** 入点/出点（可选裁切，默认整段） */
  inSec?: number;
  outSec?: number;
};

/** 后处理配方（方案 §20.5）：放大/补帧/修复分支 */
export type DirectorPostRecipe = {
  id: string;
  name: string;
  kind: "upscale-image" | "upscale-video" | "interpolate" | "denoise" | "restore" | "custom";
  templateId: string;
  variantId: string;
  inputKind: "image" | "video";
  outputKind: "image" | "video";
  defaultParams: Record<string, unknown>;
};

/** 音频绑定类型（方案 §23.5） */
export type DirectorAudioKind = "dialogue" | "narration" | "sfx" | "ambient" | "music";

/** 音频绑定（绑定到镜头/场景/剧情事件，方案 §23.5） */
export type DirectorAudioTrack = {
  /** 自动按台词排布后保存的起点，单位为裁剪后片段内秒数。 */
  dialogueOffsetSec?: number;
  id: string;
  kind: DirectorAudioKind;
  /** 绑定的片段 id（dialogue/narration/sfx）；ambient/music 绑定场景，可为空 */
  segmentId?: string;
  /** 绑定的场景 id（ambient/music） */
  sceneId?: string;
  /** 文本内容（对白/旁白/音效描述） */
  text: string;
  /** 音色（TTS voice） */
  voice?: string;
  /** 语速（TTS speed） */
  speed?: number;
  /** 情绪/语气标注 */
  emotion?: string;
  /** 生成的音频资产 id */
  assetId?: string;
  /** 多版本（同一句台词的多个 Take） */
  takes?: Array<{ id: string; assetId?: string; note?: string }>;
  /** 采用的版本 id */
  approvedTakeId?: string;
  /* —— 后期混音参数（成片工作区音轨，方案 §12.3）—— */
  /** 轨道音量（0~1.5，默认 1） */
  volume?: number;
  muted?: boolean;
  /** 淡入/淡出秒数 */
  fadeIn?: number;
  fadeOut?: number;
};

/** 导演项目（保存在 directorStore，不进画布 node.data） */
/** 成片历史；过期或失败记录不可作为当前交付，但文件不删除。 */
export type DirectorDelivery = {
  /** 仅显式Agent后期阶段的新回执；旧手动记录不回填。 */
  agentPost?: AgentFilmRenderOrigin;
  id: string; createdAt: number; presetId?: string; projectSignature: string; renderSignature: string;
  status: "current" | "stale" | "failed"; assetId: string; sourceTakeIds: string[]; sourceAssetIds: string[];
  parentDeliveryId?: string; quality: AgentQualityCheck[];
  /** 实际源资产与输出资产的身份/路径/存活/归属快照；旧记录缺省时须重新校验交付。 */
  sourceAssetSignature?: string;
  outputAssetSignature?: string;
};

/** 项目包文件位置映射；原历史来源保持原值，此映射不授予Agent执行/采用权限。 */
export type DirectorPackageArchive = {
  schemaVersion: 1; scope: "archive-only"; originProjectId: string;
  assets: Array<{ sourceAssetId: string; localAssetId?: string; contentHash?: string; status: "available" | "missing" }>;
};
export type DirectorProject = {
  packageArchive?: DirectorPackageArchive;
  /** 原项目风格的已核来源候选；同步不替换positive.style，明确采用后记录activeVersionId。 */
  agentStyleBible?: AgentBibleLink;
  agentStoryboard?: AgentStoryboardAdoptionRecord;
  id: string;
  /** 采用版本与抽样帧绑定的真实审片账本，未审核/失败记录不作为质量通过。 */
  visualReviews?: DirectorVisualReview[];
  /** 在素材页统一定义的场景与道具，不自动投喂未选中的片段。 */
  assetDefinitions?: DirectorAssetDefinition[];
  /** 关联的画布节点 id（删除节点时用于定位项目） */
  nodeId: string;
  /** 关联的画布 id（切换画布后结果仍写回正确位置） */
  boardId: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  /** 目标成片时长（秒） */
  targetDurationSec: number;
  /** 画幅，如 "16:9" */
  aspect: string;
  /** 目标像素（百万）：与 aspect 换算宽高，写入工作流的 megapixels/宽/高参数；缺省 1.0 */
  resolutionMP?: number;
  /** 成片检查·高清放大的参数覆盖：模板 id → 参数键值（未填的用模板默认值） */
  upscaleParams?: Record<string, Record<string, string | number | boolean>>;
  /** 剧本/故事文本 */
  script: string;
  /** 剧本导入设置（方案 §20.2） */
  scriptImport?: {
    format: "text" | "markdown" | "json";
    mode: "strict" | "preserve-and-split" | "advisory";
    /** 自定义分段标记：行内含此文本即在该行处切段 */
    delimiter?: string;
    /** 自定义分场标记：行内含此文本即在该行处切场（分层：场 → 片段） */
    sceneDelimiter?: string;
  };
  characters: DirectorCharacter[];
  scenes: DirectorScene[];
  recipes: DirectorRecipe[];
  /** 项目全局素材槽（所有片段继承） */
  globalSlots: DirectorSlotValue[];
  /** 手动排除的上游参考图资产 id（不再自动同步进槽位） */
  refExcluded?: string[];
  /** 参考图接入点记忆：资产 id → 上次配置的语义（上游断开重连后恢复原接入点，不回落默认参考图） */
  refSemMemory?: Record<string, ComfySemantic>;
  /** 项目级规则 */
  ruleSet?: DirectorRuleSet;
  /** 批量生成时每段结束后自动清理 ComfyUI 显存（大工作流防显存堆积，代价是下一段重新加载模型） */
  freeMemBetween?: boolean;
  /** 空间接力：从相邻上一段采用/最新成功 Take 自动提取稳定桥接帧，并在配方支持时截取末尾 2 秒动作视频，填入下一段参考槽；关闭时接力资产保留但不参与生成 */
  tailFrameRelay?: boolean;
  /** 最近一次导入的双语资产册来源与时间，仅用于重导提示和追溯 */
  assetCatalogSource?: string;
  assetCatalogImportedAt?: number;
  /** 项目定调前言识别出的统一规格（优先级低于分段识别，高于项目默认；3.5 §6.4） */
  videoSpecFromPrefix?: SegmentVideoSpec;
  /** 解绑时目录离线没能清理的 manifest 路径（目录重新上线后自动补清理，防止占着目录绑不了新项目） */
  pendingManifestCleanups?: string[];
  /** 项目默认生成配方 id（分镜页批量工具条选定；片段 recipeId > 项目默认 > 远程默认模型） */
  defaultRecipeId?: string;
  /** 时间线（采用版本顺序） */
  timeline: DirectorTimelineEntry[];
  /** 音频轨道（对白/旁白/音效/环境音/音乐，方案 §23.5） */
  audioTracks?: DirectorAudioTrack[];
  /** 提示词配方库（范例拆解保存的结果，随项目持久化，方案 §23.3） */
  promptRecipes?: Array<{
    id: string;
    name: string;
    category: string;
    breakdown: {
      subject: string;
      scene: string;
      action: string;
      shotSize: string;
      camera: string;
      lighting: string;
      style: string;
      negative: string[];
      modelSpecific: string;
      original: string;
    };
    createdAt: number;
  }>;
  /** 导出的成片资产 id */
  exportAssetId?: string;
  deliveries?: DirectorDelivery[];
  /** 3D 站位实体（持久化，方案 §23.7） */
  threedEntities?: PrevizEntity[];
  /** 白模摄影棚保存的整片或单片段工程，按工程键隔离。 */
  previsDrafts?: Record<string, Record<string, unknown>>;
  /** 项目级 Skill 绑定（作用于所有 Segment，方案 §17.8；3.0 带引擎路由 scope/modelPattern） */
  skillBindings?: SkillBinding[];
  /* —— 导演台 2.0（方案 §16.4 V2 扩展，全部可选，v1 项目经 directorMigration 升级 —— */
  /** 工作区模式：快速（隐藏技术细节）/ 专业（完整参数） */
  workspaceMode?: "quick" | "pro";
  /** 界面状态（当前工作区/检查器标签/选中片段等，跨会话恢复） */
  uiState?: DirectorUiState;
  /** 轻量后期时间线（成片工作区，方案 §11.2） */
  postTimeline?: PostTimelineData;
  /** 提示词修订历史（保存最终稿时留档，供差异对比，方案 §13.2） */
  promptRevisions?: PromptRevision[];
  /** 连续性上下文胶囊（方案 §10） */
  continuityCapsules?: ContinuityCapsule[];
  /** 质量报告（采用 Take 的确定性探测结果，方案 §15.4） */
  qualityReports?: DirectorQualityReport[];
  /** H3 快速模式的硬件档位（方案 §9.3） */
  hardwareTier?: "eco" | "balanced" | "quality" | "custom";
  /** 快速模式内置工作模式（方案 §9.2）：选择后自动匹配配方 */
  quickMode?: string;
  /* —— 导演台 3.0（MOMO AI 制片工作站，方案 §8.1 StudioProject v3 聚合）—— */
  /** 剧本库（正式内容库；正文 script 仍是主链剧本，送入项目时写入） */
  scripts?: ScriptDocument[];
  /** AI MV 项目 */
  mvProjects?: MVProject[];
  /** AI 制图历史与预设 */
  imageStudio?: { history?: ImageStudioRecord[] };
  /** AI 导演：项目级提案池（含外部 Agent 提案；应用/驳回记录持久审计，3.2 §3.3） */
  directorProposals?: DirectorProposal[];
  /** AI 导演：项目会话（跨工位/跨会话保留，3.2 P1-1） */
  directorSession?: DirectorSessionData;
  /* —— 3.5 —— */
  /** 主剧本（同故事的多文档仍是版本语义；不同故事应另建项目） */
  primaryScriptId?: string;
  /** 项目文件夹绑定（未绑定时 AppData 托管） */
  workspace?: DirectorWorkspaceBinding;
  /** 统一视频规格默认值（分辨率/帧率/时长） */
  videoSpecDefaults?: VideoSpecDefaults;
  /** 3.0 工位界面态（一壳七工位导航的恢复态；取代 workspaceMode/uiState 的导航职责） */
  studioUi?: StudioUiState;
  schemaVersion: number;
};

/** 3D 站位实体（角色/相机/光源/道具；x/y 为旧版俯视图 0-100 百分比坐标，3D 字段全部可选） */
export type PrevizEntity = {
  /** 导入骨骼的局部旋转偏移和独立关键帧；动画剪辑来自 GLB。 */
  skeletal?: { clip?: string; speed?: number; loop?: boolean; bones?: Record<string, [number, number, number]>; keys?: Array<{ time: number; bones: Record<string, [number, number, number]> }> };
  /** 仅在预演采样中填充，不作为项目时间真源。 */
  animationTime?: number;
  motion?: PrevizKeyframe[];
  id: string;
  kind: "character" | "camera" | "light" | "prop";
  name: string;
  /** 旧版 2D 俯视图坐标（0-100 百分比）；3D 页缺失 pos 时据此推导初始位置 */
  x: number;
  y: number;
  /** 朝向角度 0-360（0 = 向上/远方）；缺失 rotDeg 时作为初始偏航角 */
  angle: number;
  color: string;
  /** 体型/外形预设：male/female/strong/slim/teen/child/wide/chibi/crowd33/box/sphere/… */
  preset?: string;
  /** 3D 位置（米，地面 y=0） */
  pos?: [number, number, number];
  /** 3D 旋转（度） */
  rotDeg?: [number, number, number];
  /** 3D 三轴缩放 */
  scale3?: [number, number, number];
  /** 人偶表现风格；未指定沿用素模。 */
  appearance?: "mannequin" | "clay" | "costume";
  /** 人偶关节姿势：关节名 → 欧拉角（度），仅 character 有效 */
  pose?: Record<string, [number, number, number]>;
  /** 光源强度（仅 kind=light） */
  intensity?: number;
  /** 本地上传模型的资产路径（GLB/GLTF，经资产库落盘；blob URL 不持久化） */
  modelAssetPath?: string;
};

export type PrevizKeyframe = { time: number; pos: [number, number, number]; rotDeg: [number, number, number]; scale3: [number, number, number] };
export type BrandKit = { name: string; colors: string[]; fonts: string; rules: string; forbidden: string; logoAssetIds: string[]; enabled: boolean;
  creativePresets?: import("./workbenchCreative").CreativePreset[] };
export type ArtboardSpec = { widthMm: number; heightMm: number; dpi: number; bleedMm: number; safeMm: number; scale: number; background: string };

/* ---------------- 导演台 2.0（V2 扩展类型，方案 §16.4） ---------------- */

/** 四工作区（方案 §4.1）：策划 / 导演 / 成片 / 3D */
export type DirectorWorkspaceKey = "planning" | "directing" | "post" | "threed";

/** 导演台界面状态（跨会话恢复「打开后回到上次的工作区和片段」，验收 22.1-1） */
export type DirectorUiState = {
  workspace: DirectorWorkspaceKey;
  /** 右侧检查器当前标签 */
  inspectorTab: "content" | "prompt" | "refs" | "gen";
  /** 导演工作区视图：驾驶舱（默认）/ 详细分镜表（旧版保留入口，方案 §25.7） */
  cockpitView: "cockpit" | "detail";
  /** 项目 AI 导演抽屉 */
  agentDockOpen?: boolean;
  /** 场景树折叠（窄屏降级） */
  treeCollapsed?: boolean;
  /** 当前选中片段（跨工作区保持，方案 §4.3） */
  segId?: string | null;
};

/**
 * 连续性上下文胶囊（方案 §10）：把尾帧接力升级为显式的跨段状态包。
 * 素材基础沿用现有接力槽（relayKind=frame/clip），胶囊额外携带状态摘要与过期标记。
 */
export type ContinuityCapsule = {
  /** 胶囊归属的下游片段 id */
  segmentId: string;
  sourceSegmentId: string;
  sourceTakeId: string;
  bridgeFrameAssetId?: string;
  motionClipAssetId?: string;
  /** 微视频参考资产（H3 快速模式可选 16~32 帧，默认 22 帧） */
  microReferenceAssetId?: string;
  /* —— 3.0 微参考追溯字段（方案 §6.5：资产、来源 Take、帧区间、fps 和指纹必须可追溯）—— */
  /** 微参考帧数（默认 22） */
  microFrames?: number;
  /** 微参考在源 Take 上的提取区间（秒） */
  microRangeSec?: [number, number];
  /** 源 Take 帧率 */
  microFps?: number;
  /** 来源指纹（sourceTakeId + 帧区间 + 源资产 hash），同指纹重建直接复用 */
  microFingerprint?: string;
  /** 提取引擎：ffmpeg（桌面端完整链）/ web（浏览器降级） */
  microEngine?: "ffmpeg" | "web";
  /** 状态摘要：人物姿势/朝向/服装/道具/机位/光线/环境/未完成动作 */
  stateSummary: string;
  characterState?: string[];
  cameraState?: string;
  environmentState?: string;
  createdAt: number;
  /** 上游重新采用后标记过期，由用户确认重建（方案 §10.3） */
  stale?: boolean;
};

/** 片段局部时间映射点；坐标均相对应用入出点后的片段起点。 */
export type PostClipTimePoint = { sourceSec: number; targetSec: number };

/** 轻量后期：视频片段覆盖（入出点/转场/原声音量/镜像旋转，按 segmentId 索引；时间线本身由 deriveTimeline 派生） */
export type PostClipOverride = {
  segmentId: string;
  inSec?: number;
  outSec?: number;
  /** 与下一段之间的转场：硬切（默认）/ 短交叉淡化 */
  transition?: "cut" | "fade";
  transitionDur?: number;
  /** 片段原声音量（0~1） */
  volume?: number;
  muted?: boolean;
  fadeIn?: number;
  fadeOut?: number;
  /* —— 3.0 基础变换（方案 §6.7：真实进入预演与 MP4）—— */
  flipH?: boolean;
  flipV?: boolean;
  /** 顺时针旋转：0 / 90 / 180 / 270 */
  rotate?: 0 | 90 | 180 | 270;
  /** 可选局部动作时序；2–16 点，保持片段总时长。 */
  timeMap?: PostClipTimePoint[];
  /** 防止采用新 Take/资产后静默复用旧映射。 */
  timeMapTakeId?: string;
  timeMapAssetId?: string;
};

/** 标题卡 / 黑场 / 图片卡（T1 轨，方案 §11.2） */
export type PostTitleCard = {
  id: string;
  kind: "title" | "black" | "image";
  text?: string;
  /** 图片卡的资产 id */
  assetId?: string;
  durSec: number;
  /** 在成片时间轴上的起点（秒） */
  atSec: number;
};

/** 字幕（SUB 轨；导出 SRT 或烧录进 MP4） */
export type PostSubtitleStyle = {fontPercent:number;position:"bottom"|"top"};
export type PostSubtitle = {
  /** 自动台词的稳定出处。修订文字或时间后仍能识别同一条。 */
  sourceKey?: string;
  id: string;
  startSec: number;
  endSec: number;
  text: string;
};

/** 成片时间线数据（方案 §11.2：V1 采用视频 / T1 标题 / D1 N1 S1 A1 M1 音轨 / SUB 字幕） */
export type PostTimelineData = {
  /** 片段级覆盖（segmentId → 入出点/转场/音量） */
  clipOverrides: Record<string, PostClipOverride>;
  titleCards: PostTitleCard[];
  subtitles: PostSubtitle[];
  subtitleStyle?: PostSubtitleStyle;
  /** 人工编辑过字幕轨，即使删光也不回退为旧音轨自动字幕。 */
  subtitlesAuthored?: boolean;
  /** 画幅适配：包含（黑边）/ 裁切 / 模糊填充 */
  fit: "contain" | "cover" | "blur";
};

/** 音频轨混音参数（挂在 DirectorAudioTrack 上的扩展字段用 PostClipOverride 同构；这里只做整轨） */
export type PostAudioMix = {
  volume?: number;
  muted?: boolean;
  fadeIn?: number;
  fadeOut?: number;
};

/** 提示词修订（保存最终稿时留档，方案 §13.2） */
export type PromptRevision = {
  segmentId: string;
  /** 修订时的完整文本 */
  text: string;
  at: number;
  note?: string;
};

/** 质量报告（每个采用 Take 的确定性探测结果，方案 §15.4） */
export type DirectorQualityReport = {
  takeId: string;
  segmentId: string;
  assetId?: string;
  probedAt: number;
  width?: number;
  height?: number;
  fps?: number;
  durationSec?: number;
  hasAudio?: boolean;
  corrupt?: boolean;
  /** 音频峰值（0~1，峰值保护参考） */
  audioPeak?: number;
  /** 黑帧比例（0~1） */
  blackRatio?: number;
  issues?: Array<{ level: "error" | "warning" | "info"; message: string }>;
};

/* ==================================================================
 * 导演台 3.0 —— MOMO AI 制片工作站（方案 §8 数据模型重构 / §4 一壳七工位）
 *
 * StudioProject 不另起炉灶：DirectorProject（v2 聚合）仍是唯一存储真相，
 * 3.0 新实体（剧本库 / MV 项目 / 工位界面态 / 制图历史）作为可选字段挂在项目上，
 * schemaVersion 升到 3，迁移在 directorMigration.ts。执行层（runBatch / 参考槽 /
 * Take / 接力）完全复用，方案 §11.1「直接保留并接入新壳」。
 * ================================================================== */

/** 七个专业工位 + 底部共享工具（方案 §4.1；不编号、不表步骤，随时往返） */
export type StudioStation = "director" | "scripts" | "characters" | "image" | "h3" | "mv" | "post";
/** 共享工具位（导航底部，不参与主流程） */
export type StudioToolKey = "previz" | "assets" | "jobs" | "engine";

/** 剧本库：正式内容库实体（方案 §6.2）——不再是单页大文本框 */
export type ScriptDocument = {
  /** 仅明确合同正文的追加式来源版本；缺省旧记录不推断所有权。 */
  agentBible?: AgentBibleIdentity;
  id: string;
  title: string;
  /** 草稿 / 正式 / 归档 */
  status: "draft" | "official" | "archived";
  /** 类型标签（奇幻 / 现实 / 广告 …） */
  genre?: string;
  /** 预计成片时长（秒） */
  targetDurationSec?: number;
  /** 版本时间线（追加式，最新一版即当前正文） */
  versions: ScriptVersion[];
  activeVersionId?: string;
  /** 来源：AI 导演存入 / 文件导入 / 从项目另存 */
  origin: "ai-director" | "import" | "project";
  createdAt: number;
  updatedAt: number;
};

/** 剧本版本（不可变快照；正文或结构化分段二选一携带） */
export type ScriptVersion = {
  agentSource?: AgentBibleSource;
  id: string;
  label: string;
  body: string;
  note?: string;
  createdAt: number;
  /** 送入项目时拆分出的场景/片段 id 快照（传播失效判定用） */
  sceneIds?: string[];
};

/** AI MV 项目（方案 §6.6）：音乐分析 + 区间视觉绑定 + 口型支链 */
export type MVProject = {
  id: string;
  name: string;
  /** 音乐资产 id（资产库音频） */
  musicAssetId?: string;
  /** 音乐分析结果（探测 + Web Audio 节拍） */
  analysis?: MVAnalysis;
  /** 歌词（可选；LRC 导入或手填，带时间轴进字幕） */
  lyrics?: Array<{ startSec: number; endSec: number; text: string }>;
  /** 视觉区间（按音乐段落绑定图片/角色，逐区间生成） */
  regions: MVRegion[];
  /** 生成设置（与 H3 共用配方与模型体系） */
  settings: {
    recipeId?: string;
    aspect?: string;
    resolutionMP?: number;
    /** 口型配方（独立能力；未配置时口型分支明确不可用） */
    lipSyncRecipeId?: string;
  };
  /** 区间生成结果收进成片时间线的方式 */
  createdAt: number;
  updatedAt: number;
};

/** 音乐分析（方案 §6.6 首版：时长/节拍/段落/能量包络） */
export type MVAnalysis = {
  durationSec: number;
  bpm?: number;
  /** 节拍时间点（秒） */
  beats?: number[];
  /** 自动段落（副歌/主歌的粗切分，能量聚类） */
  sections?: Array<{ startSec: number; endSec: number; energy: number; label?: string }>;
  /** 能量包络（每秒 RMS，波形展示用） */
  envelope?: number[];
  analyzedAt: number;
};

/** MV 视觉区间：一段音乐绑一组图/角色，生成一段视频 */
export type MVRegion = {
  id: string;
  startSec: number;
  endSec: number;
  /** 绑定的图片资产 id（有序，进 Picture 槽） */
  imageAssetIds: string[];
  /** 绑定角色 id（角色库外观参考叠加） */
  characterIds: string[];
  /** 本区间运动/氛围提示词 */
  prompt?: string;
  /** 是否人物口型区间（需口型配方） */
  lipSync?: boolean;
  /** 区间生成结果（takeId 关联项目里一个虚拟片段或直接资产） */
  takes?: Array<{ id: string; assetId?: string; status: "queued" | "running" | "done" | "error"; error?: string }>;
  approvedTakeId?: string;
};

/** 统一任务中心记录（方案 §9.4）：所有耗时操作可观察、可恢复、可取消 */
export type JobRecord = {
  id: string;
  projectId?: string;
  /** 任务类别：生成 / 微参考提取 / 渲染 / 音乐分析 / 制图 / 音频 */
  kind: "generate" | "microref" | "render" | "analyze" | "image" | "audio" | "extract";
  label: string;
  /** 主线状态机：planned → prechecking → queued → running → reviewing → done */
  status: "planned" | "prechecking" | "queued" | "running" | "reviewing" | "done" | "cancelled" | "failed" | "blocked" | "stale";
  /** 0~100；无百分比的远程任务为 undefined（显示流动动画） */
  pct?: number;
  stage?: string;
  segmentId?: string;
  error?: string;
  /** 远程计费任务提交后不可撤销（按钮 title 提示用） */
  cancellable?: boolean;
  /** 会话内取消钩子（runBatch 等接线到自己的中止机制；不持久化） */
  cancelRun?: () => void;
  /** 失败后按原请求续跑；由任务中心展示确认再执行 */
  retryRun?: () => Promise<void>;
  retryNote?: string;
  createdAt: number;
  finishedAt?: number;
};

/** AI 制图工位（方案 §6.4）：一次生成的参数与结果（历史/预设/复用） */
export type ImageStudioRecord = {
  /** 仅记录本次采用的技能快照，不将技能全文拼入生图词。 */
  skillSnapshots?: SkillRunSnapshot[];
  id: string;
  mode: "t2i" | "i2i" | "edit";
  prompt: string;
  /** 图生图/编辑的输入资产 id */
  inputAssetIds?: string[];
  /** 引擎：本地 ComfyUI 配方 or 远程 Provider 模型 */
  engine: "comfy" | "provider";
  recipeId?: string;
  providerModelKey?: string;
  params: Record<string, string | number | boolean>;
  assetIds: string[];
  createdAt: number;
  durationMs?: number;
  fav?: boolean;
};

/** 3.0 工位界面态（跨会话恢复；挂在 project.studioUi） */
export type StudioUiState = {
  /** 当前工位（七工位 + 3D 预演全屏位） */
  station: StudioStation | "previz";
  segId?: string | null;
  /** H3 检查器分组展开态 */
  inspectorOpen?: Record<string, boolean>;
  /** 各停靠面板宽度（px；拖动调宽持久化） */
  panelWidths?: Record<string, number>;
  /** 剧本库选中 */
  scriptId?: string | null;
  /** 角色库选中 */
  characterId?: string | null;
  /** 制图工位模式 */
  imageMode?: "t2i" | "i2i" | "edit";
  /** MV 工位选中项目 */
  mvId?: string | null;
};

/* ---------------- AI 导演（3.2 方案 §3：项目级理解 / 诊断 / 提案 / 计划） ---------------- */

/** AI 导演的问题发现（有证据、可定位对象） */
export type DirectorFinding = {
  severity: "info" | "warning" | "blocker";
  category: "story" | "continuity" | "prompt" | "reference" | "engine" | "quality" | "delivery";
  targetId?: string;
  evidence: string;
  suggestion: string;
  frameIds?: string[];
  confidence?: number;
};

export type DirectorVisualReview = {
  schemaVersion: 1; id: string; projectId: string; segmentId: string; modelId: string;
  startedAt: number; finishedAt?: number; status: "submitted" | "received" | "reviewed" | "rejected" | "unknown";
  sourceSignature: string; scope: "sampled-still-frames";
  /** 明确只审候选，不更改采用；缺省仍沿原采用Take与跨镜流程。 */
  candidateTakeId?:string;includePrevious?:boolean;
  /** 本地协议重验的派生回执；原被拒回包与原调用不改写、不重复计数。 */
  sourceReviewId?:string;validationVersion?:2;
  frames: Array<{ id: string; segmentId: string; takeId: string; assetId: string; timeSec: number; durationSec: number; contentHash: string }>;
  request: { system: string; user: string; ollamaNumPredict?: number }; rawResponseText?: string; response?: DirectorResponse; error?: string;
  /** 仅长度诊断，不保存思考正文；旧回执不回填。 */
  outputDiagnostics?: { responseCharacters: number; reasoningCharacters: number };
};

/** 对象级提案 patch：targetType 决定 patch 的结构（见 directorAgent.applyDirectorProposal） */
export type DirectorProposal = {
  id: string;
  /** 提案标题（一句话） */
  title: string;
  targetType: "script" | "scene" | "segment" | "shot" | "characterState" | "prompt" | "slot" | "recipe" | "timeline";
  /** 目标对象 id（script 可空 = 新剧本草稿） */
  targetId: string;
  /** 为什么这么改（给用户看） */
  reason: string;
  /** 依据（引用项目事实/分析结果） */
  evidence: string[];
  /** 对象级变更（结构与 targetType 对应；应用前用户可编辑） */
  patch: unknown;
  /** 影响面（应用前计算展示；片段失效 / Take 过期 / 微参考重建） */
  impact?: {
    invalidatedSegmentIds: string[];
    staleTakeIds: string[];
    rebuildMicroRefIds: string[];
    estimatedRemoteJobs?: number;
  };
  status: "pending" | "applied" | "rejected";
  /** 驳回原因（审计） */
  rejectReason?: string;
  origin: "ai-director" | "external-agent";
  createdAt: number;
  appliedAt?: number;
};

/** 生产计划条目：交给专业工位执行的一步（AI 导演只计划不执行，3.2 §3.4） */
export type DirectorPlanItem = {
  id: string;
  /** 执行动作（对应现有专用函数/工位入口） */
  action: "analyze" | "refine" | "precheck" | "generate" | "probe" | "upscale" | "bind-ref" | "manual";
  title: string;
  /** 目标片段/对象 id 列表 */
  targetIds: string[];
  note?: string;
  /** 执行状态回流（工位完成后写回，§8.2） */
  done?: boolean;
  result?: string;
};

/** AI 导演每轮的结构化输出契约（3.2 §3.3） */
export type DirectorResponse = {
  reply: string;
  findings?: DirectorFinding[];
  proposals?: DirectorProposal[];
  plan?: DirectorPlanItem[];
  questions?: Array<{ id: string; text: string; options?: string[] }>;
};

/** AI 导演会话消息（持久化在 project.directorSession，与创作助手完全隔离） */
export type DirectorMsg = {
  id: string;
  role: "user" | "director";
  text: string;
  at: number;
  /** 本轮结构化输出（director 消息携带；解析失败降级为纯文本） */
  response?: DirectorResponse;
  /** 视觉审片附帧（dataURL，仅存引用不落库） */
  images?: string[];
  visualReviewId?: string;
};

/** 项目级导演会话（3.2 P1-1：按 projectId 持久化 + 前情摘要压缩） */
export type DirectorSessionData = {
  messages: DirectorMsg[];
  /** 前情摘要（旧消息压缩产物；epoch 守卫防旧摘要覆盖新会话） */
  summary?: string;
  summaryUpto?: number;
  epoch: number;
};
/** 本机 ComfyUI 目录只读识别出的启动入口。 */
export interface ComfyLauncherCandidate {
  directRoot?: string | null;
  path: string;
  name: string;
  reason: string;
  port: number | null;
}

/** T22 声明式原创排版；合并至 src/core/types.ts，未调用模型或原生字体的 CPU 测试不得冒称原生验收。 */
export type OriginalPosterCopy = { id: string; text: string; minFontSizePx: number };
export type OriginalPosterAssetRef = { id: string; role: 'logo' | 'image'; sha256: string };
export type OriginalPosterVariantRule = { id: string; width: number; height: number; safePx: number; bleedPx: 0 };
export type OriginalPosterContract = {
  schemaVersion: 1; fixture: boolean; fixtureLabel?: string;
  requiredCopy: OriginalPosterCopy[]; sourceAssets: OriginalPosterAssetRef[];
  variants: OriginalPosterVariantRule[];
};
export type OriginalPosterElement =
  | { id: string; type: 'background'; color: string }
  | { id: string; type: 'image'; assetId: string; fit: 'contain'; x: number; y: number; width: number; height: number }
  | { id: string; type: 'text'; copyId: string; fontPostScriptName: string; fontSizePx: number; minFontSizePx: number; lineHeightPx: number; color: string; x: number; y: number; width: number; height: number };
export type OriginalPosterSpec = Omit<OriginalPosterContract, 'variants'> & {
  variants: Array<OriginalPosterVariantRule & { elements: OriginalPosterElement[] }>;
};
export type OriginalPosterAssetBytes = { id: string; bytes: Uint8Array; sha256: string; width: number; height: number };
export type OriginalPosterCheck = { rule: string; passed: boolean; evidence: string; elementId?: string };
export type OriginalPosterRenderInput = {
  spec: OriginalPosterSpec; contract: OriginalPosterContract; variantId: string;
  identity: { boardId: string; nodeId: string; jobId: string };
  assets: OriginalPosterAssetBytes[]; fonts: PosterFont[];
  renderer?: import('./poster/export').PosterRenderer;
  /** 调用方须按登记的真实 family/weight/style 加载并在无法加载时抛错；不是 fonts.check。 */
  loadFont: (font: PosterFont, text: string) => Promise<void>;
  signal: AbortSignal; assertCurrent: () => void;
};
export type OriginalPosterRenderResult = {
  job: PosterJob; png: string; bytes: Uint8Array; sha256: string; signature: string;
  source: { src: string; bytes: Uint8Array; sha256: string };
  checks: OriginalPosterCheck[];
};

// 最终共享定义统一合入src/core/types.ts；依赖已审OriginalPoster*与Poster*类型。
export type AgentDesignPrepareInput = {
  requiredCopy: OriginalPosterCopy[];
  sourceAssetIds: Array<{ id: string; role: "logo" | "image" }>;
  variants: OriginalPosterVariantRule[];
  fontPostScriptNames: string[];
  fixture: boolean; fixtureLabel?: string;
};
export type AgentConversationDesignRequest = { contextHandle: string; input: AgentDesignPrepareInput };
export type AgentDesignSource = { id: string; role: "logo" | "image"; path: string; sha256: string; width: number; height: number };
export type AgentDesignPart = { key: string; assetId: string; path: string; sha256: string };
export type AgentDesignDelivery = {
  id: string; variantId: string; version: number; createdAt: number;
  attemptId: string; attemptSignature: string; rawSHA256: string;
  spec: OriginalPosterSpec; status: "pending" | "current" | "historical" | "needs_review";
  anchorNodeId: string; outputNodeId: string; jobId: string; groupId: string;
  parts: AgentDesignPart[]; job?: PosterJob; renderSignature?: string;
  checks?: OriginalPosterCheck[]; boardFingerprint?: string;
  parentDeliveryId?: string; error?: string;
};
export type AgentDesignBinding = {
  layoutProtocol?: 2;
  /** 排版格式要求单独进入设计请求，不伪装成用户修改。 */
  layoutInstruction?: string;
  schemaVersion: 1; id: string; runId: string; boardId: string; taskId: string; nodeId: string;
  createdAt: number; phase: "preparing" | "ready";
  originalInstruction: string; instruction: string; modelId: string;
  contract: OriginalPosterContract; sources: AgentDesignSource[]; fonts: PosterFont[];
  designSkillScope?: AgentDesignSkillScopeSnapshot;
  configFingerprint: string; deliveries: AgentDesignDelivery[];
  current: Record<string, string>; acceptedSpec?: OriginalPosterSpec;
  /** 只约束本修订的一个比例；core和历史attempt原包保持不变。 */
  variantRework?: { revision: number; variantId: string; base: OriginalPosterSpec; current: Record<string, string> };
};
// AgentRuntimeRun 增加可选designBinding?: AgentDesignBinding；旧记录不回填。
// CollectInput增加agentRun?: AssetItem["agentRun"]，初次构造AssetItem赋值agentRun:input.agentRun。

/** 设计审核格式范围仅指向已验证的同attempt真实content；完整展示正文仍为引用证据真源。 */
export type AgentDesignReviewSource = { schemaVersion: 1; modelContent: string; envelope: { artifact: "text"; references: string[]; environmentSoundSources: string[] } } | { schemaVersion: 2; modelContent: OriginalPosterSpec; envelope: { artifact: "text"; references: string[]; environmentSoundSources: string[] } };

/** 只重绑现有叶Comfy任务的一个静态图片输入；非终态记录阻止执行/重规划/返工。 */
export type AgentInputRebindAsset = {
  id: string; kind: 'image'; path: string; sha256: string; width: number; height: number;
  boardId?: string; nodeId?: string; director?: AssetItem['director']; agentRun?: AssetItem['agentRun']; lineage?: AssetItem['lineage'];
};
export type AgentInputRebindSource = { nodeId: string; semantic: string; src: string; asset: AgentInputRebindAsset };
/** 原resolver按入口解析的静态图片消费；null明确表示该入口没有上游图。 */
export type AgentComfyMappedInputState={sourceOrder:string[];assignments:(string|null)[];map?:Record<string,string>;resolvedVariantId?:string};
export type AgentComfyMappedInputScope={schemaVersion:1;kind:'comfy-mapped';variantId:string;imageParamKeys:string[];selectedNodeIds:string[];before:AgentInputRebindSource[];after:AgentInputRebindSource[];positions:{nodeId:string;position:{x:number;y:number}}[];beforeMap?:Record<string,string>;afterMap?:Record<string,string>;beforeTaskMap?:Record<string,string>;afterTaskMap?:Record<string,string>;priorPolicySignature?:string;beforeAssignments:(string|null)[];afterAssignments:(string|null)[]};
export type AgentInputReferenceScope={schemaVersion:1;kind:'native-image-ordered';before:AgentInputRebindSource[];after:AgentInputRebindSource[]}|{schemaVersion:1;kind:'native-video-first-last';before:AgentInputRebindSource[];after:AgentInputRebindSource[];positions:{nodeId:string;position:{x:number;y:number}}[]}|{schemaVersion:1;kind:'comfy-default-pair';variantId:string;imageParamKeys:string[];before:AgentInputRebindSource[];after:AgentInputRebindSource[];positions:{nodeId:string;position:{x:number;y:number}}[]}|{schemaVersion:1;kind:'native-image-nested-static-keep';groupId:string;adoptionId:string;before:AgentInputRebindSource[];after:AgentInputRebindSource[];nodes:{nodeId:string;parentId:string|null;position:{x:number;y:number}}[]}|AgentComfyMappedInputScope;
/** 原UI落图/执行的瞬时审阅命令；不创建第二份计划或持久账本。 */
export type AgentTextRepairSelector = Pick<AgentTextRepair, 'sourceAttemptId'|'editableFields'>;
export type AgentCanvasRunCommand = {schemaVersion:1;operation:'materializePlan'|'executeNodes'|'reworkTask';runId:string;boardId:string;baseRevision:number;baseRunSignature:string;baseBoardSignature:string;taskId?:string;instruction?:string;repair?:AgentTextRepairSelector;variantId?:string};
/** 只连接既有显式输入或采用既有图库输出；具体边/资产与闭包仍由原增量事务冻结。 */
export type AgentCanvasMediaCommand={schemaVersion:1;runId:string;boardId:string;nodeId:string;baseRevision:number;reason:string}&({operation:'replaceInputConnection';oldNodeId:string;newNodeId:string}|{operation:'adoptOutputAsset';oldAssetId:string;newAssetId:string;outputOperation?:'complete-manual'});
export type AgentInputRebindEdge = import('@xyflow/react').Edge;
/** 新中间节点切片显式冻结原同run DAG；缺省旧回执继续只认叶范围。 */
export type AgentInputDownstreamScope={schemaVersion:1;kind:'same-run-dag';taskIds:string[];topology:string};
/** 原输入事务给board CAS的组证明；根入边由独立before/afterEdges完整保护。 */
export type AgentInputGroupScopeProof={signature:string;consumerNodeIds:string[]};
/** 旧策略缺省Comfy；原生生图只放行已核实的单张显式上游图，不伪造模板参数。 */
export type AgentInputRebindPolicy={kind?:'comfy';signature:string;variantId:string;imageParamKeys:string[];mapped?:AgentComfyMappedInputState}|{kind:'imageGen';signature:string;referenceSource:'upstream-first';referenceCount:1}|{kind:'imageGen';signature:string;referenceSource:'upstream-ordered';referenceCount:number;referenceOrder:string[];evidence:'request-builder'}|{kind:'videoGen';signature:string;referenceSource:'first-frame';referenceCount:1;evidence:'request-builder'}|{kind:'videoGen';signature:string;referenceSource:'first-last-frame';referenceCount:2;referenceOrder:string[];evidence:'request-builder'};
export type AgentComfyReferenceConfiguration={templateId:string;variantId?:string;params:Record<string,string|number|boolean>;paramsByVariant?:Record<string,Record<string,string|number|boolean>>};
/** 明确单首帧→两张独立静态图；旧单图记录不回填。 */
export type AgentComfyReferenceTransition={bindingFingerprint:string;schemaVersion:1;kind:'single-to-first-last';beforeConfig:AgentComfyReferenceConfiguration;beforeTaskConfig:AgentComfyReferenceConfiguration;afterConfig:AgentComfyReferenceConfiguration;beforePolicySignature:string;variantId:string;imageParamKeys:string[];referenceOrder:string[];positions:{nodeId:string;position:{x:number;y:number}}[]};
export type AgentInputRebindRecord = {
  schemaVersion: 1; id: string; runId: string; boardId: string; taskId: string; targetNodeId: string;
  phase: 'prepared' | 'edges_applied' | 'board_saved' | 'committed' | 'abandoned' | 'conflict';
  baseRevision: number; runHash: string; protectedSignature: string; policySignature: string; targetSemantic: string;
  beforeInputs: string[]; afterInputs: string[]; dependsOn: string[]; affected: string[];
  downstreamScope?:AgentInputDownstreamScope;
  /** 新原生消费者须显式声明；缺省旧回执始终按Comfy合同处理。 */
  consumerKind?:'imageGen'|'videoGen';
  /** 冻结原组采用身份和当时声明；旧回执不回填，后续变化须由原组历史证明。 */
  groupAdoptionId?: string; groupInputs?: AgentGroupInputState;
  beforeEdges: AgentInputRebindEdge[]; afterEdges: AgentInputRebindEdge[];
  oldSource: AgentInputRebindSource; newSource: AgentInputRebindSource;
  /** 新多参考事务冻结全部有序来源；旧单图凭证不回填。 */
  referenceScope?:AgentInputReferenceScope;
  comfyReferenceTransition?:AgentComfyReferenceTransition;
  reason: string; preparedAt: number; finishedAt?: number;
  /** 新事务保留上一terminal原记录；旧记录不回填。 */
  previous?: AgentInputRebindRecord;
  /** 明确恢复旧输入时指向同task最近有效committed，不代表执行或恢复旧结果。 */
  reversesId?: string;
  /** 后续原单目标操作显式衔接已提交v2集合；原父链不改写。 */
  afterBatchId?: string;
};
export type AgentInputConfigurationApproval={schemaVersion:1;id:string;recordId:string;runId:string;boardId:string;taskId:string;baseRevision:number;oldPolicySignature:string;policySignature:string;bindingFingerprint:string;reason:string;at:number};
/** 仅新batch明确接纳同run已完成独立prompt任务；不改变旧single/静态context策略。 */
export type AgentInputBatchPromptTaskScope={schemaVersion:1;kind:'same-run-completed-prompt-tasks';consumerTaskId:string;adoptionId:string;policySignature:string;tasks:AgentRuntimeTask[];nodes:Array<Pick<AppNode,'id'|'type'|'parentId'|'position'|'data'>>;edges:AgentInputRebindEdge[]};
export type AgentComfyMappedPredecessor={id:string;baseRevision:number;policySignature:string;oldNodeId:string;newNodeId:string;scope:AgentInputReferenceScope};
export type AgentInputRebindBatchMember = Pick<AgentInputRebindRecord,'runId'|'boardId'|'taskId'|'targetNodeId'|'baseRevision'|'policySignature'|'targetSemantic'|'beforeInputs'|'afterInputs'|'dependsOn'|'affected'|'beforeEdges'|'afterEdges'|'oldSource'|'newSource'|'reason'|'groupAdoptionId'|'groupInputs'|'consumerKind'|'referenceScope'>&{promptTaskGroupScope?:AgentInputBatchPromptTaskScope;mappedPrevious?:AgentComfyMappedPredecessor};
export type AgentInputRebindBatchRecord = {
  schemaVersion:2; id:string; ownerRunId:string; boardId:string;
  /** 仅新显式映射集合声明；旧v2缺省保持原解释，不回填。 */
  mappedInputVersion?:1;
  phase:'prepared'|'edges_applied'|'board_saved'|'committed'|'abandoned'|'conflict';
  runIds:string[]; reason:string; preparedAt:number; finishedAt?:number; publishedAt?:number;
  members:AgentInputRebindBatchMember[];
  boardBefore:string; boardAfter:string;
  /** 只保存参与者原run，排除本字段递归；原attempt/raw/预算/旧单目标历史逐值保留。 */
  beforeRuns:Array<Omit<AgentRuntimeRun,'inputRebindBatch'>>;
  previous?:AgentInputRebindBatchRecord;
};

/** 中间媒体资产替换：人工明确采用同kind图库资产替换本run生产任务的当前有效输出；不是模型生成，不新增attempt。 */
export type AgentAssetReplacementMedia = {
  id: string; kind: 'image' | 'video' | 'audio'; path: string; sha256: string;
  /** 图片真实解码尺寸 / 视频真实时长；kind对应元数据必须齐备。 */
  width?: number; height?: number; durationSec?: number;
  boardId?: string; nodeId?: string; director?: AssetItem['director']; agentRun?: AssetItem['agentRun']; lineage?: AssetItem['lineage'];
};
/** 输出槽位：imageGen/comfy图片=追加results并picked指向；videoGen=替换resultUrl；comfy视频=原位替换videoResults单槽。 */
export type AgentAssetReplacementSlot =
  | { field: 'results'; action: 'append-pick' }
  | { field: 'resultUrl'; action: 'replace' }
  | { field: 'videoResults'; action: 'replace'; index: number };
/** 当前输出source的紧凑身份；exact literal只用于本次比对，不把大dataURL另存进账本。 */
export type AgentOutputSourceIdentity={schemaVersion:1;runId:string;taskId:string;assetId:string;completion:{kind:'attempt'|'asset-replacement';id:string};slot:AgentAssetReplacementSlot;mediaSHA256:string;byteLength:number;sourceIndex?:number;source:{kind:'local'|'data-url';literalSHA256:string;literalLength:number}};
export type AgentGroupMemberOutputMode='layer-members-v1';
export type AgentGroupInputTreeNode={groupId:string;parentId:string|null;memberNodeIds:string[];ignored:boolean;outputMode?:AgentGroupMemberOutputMode};
/** 外部任务不并入本run的dependsOn；只绑定明确选择的同板已完成媒体及版本。 */
export type AgentGroupForeignSelection={consumerTaskId:string;groupId:string;sources:Array<{runId:string;taskId:string;nodeId:string;revision:number}>};
export type AgentGroupForeignSource={runId:string;taskId:string;nodeId:string;boardId:string;revision:number;kind:'imageGen'|'videoGen'|'comfy';outputAssetIds:string[];images:string[];videos:string[];taskSignature:string;nodeSignature:string};
export type AgentGroupForeignScope={schemaVersion:1;kind:'same-board-foreign-group';boardId:string;consumerRunId:string;consumerTaskId:string;consumerNodeId:string;consumerGroupSignature?:string;groupId:string;foreignSources:AgentGroupForeignSource[];groupStructure:{groups:Array<{groupId:string;parentId:string|null;position:{x:number;y:number};ignored:boolean;memberNodeIds:string[];outputMode?:AgentGroupMemberOutputMode}>;members:Array<{nodeId:string;type:string;parentId:string;position:{x:number;y:number};ignored:boolean}>;edges:Array<{id:string;source:string;target:string;sourceHandle:string;targetHandle:string}>};groupSignature:string;signature:string};
export type AgentGroupForeignFile={runId:string;taskId:string;nodeId:string;revision:number;asset:AgentAssetReplacementMedia;byteLength:number};
/** 跨任务生产输出采用的组来源镜像；旧组采用凭证保持不可变。 */
export type AgentGroupOutputBindingChange={taskId:string;groupId:string;before:AgentGroupForeignScope;after:AgentGroupForeignScope};
/** 只推进原run失效版本和原task签名，绝不声称产生新媒体。 */
export type AgentGroupSourceAdvance={schemaVersion:1;kind:'invalidation-only';runId:string;taskId:string;nodeId:string;baseRevision:number;revision:number;beforeTaskSignature:string;afterTaskSignature:string};
export type AgentGroupOutputCascadeRoute={sourceRunId:string;sourceTaskId:string;sourceNodeId:string;sourceGroupId:string;sourceGroupScope:string;consumerRunId:string;consumerTaskId:string;consumerNodeId:string;edgeId:string;sourceHandle:string;targetHandle:string};
export type AgentGroupOutputRebinding={runId:string;changes:AgentGroupOutputBindingChange[];beforeFiles:AgentGroupForeignFile[];afterFiles:AgentGroupForeignFile[];sourceAdvances?:AgentGroupSourceAdvance[]};
export type AgentGroupInputBinding = {groupId:string;taskIds:string[];contextNodeIds:string[];groupTree?:AgentGroupInputTreeNode[];foreignScope?:AgentGroupForeignScope};
export type AgentGroupInputState = {baseDependsOn:string[];bindings:AgentGroupInputBinding[];contextSignatures:Record<string,string>};
export type AgentGroupInputChange = {taskId:string;before:{dependsOn:string[];groupInputs?:AgentGroupInputState};after:{dependsOn:string[];groupInputs?:AgentGroupInputState}};
/** 明确替换普通组内原静态图片内容；不移动/复制节点或扩大消费者。 */
export type AgentGroupReferenceRequest={runId:string;boardId:string;taskId:string;groupId:string;nodeId:string;newAssetId:string;baseRevision:number;reason:string};
export type AgentGroupReferenceReplacement={schemaVersion:1;kind:'static-image-reference';request:AgentGroupReferenceRequest;beforeNode:AppNode;afterNode:AppNode;beforeBoardSignature:string;beforeBoardFingerprint:string;afterBoardFingerprint:string;beforeFile:AgentGroupInputAdoptionRecord['contextFiles'][number];afterFile:AgentGroupInputAdoptionRecord['contextFiles'][number];videoPolicy?:AgentInputRebindPolicy;ordered?:{schemaVersion:1;policy:AgentInputRebindPolicy;beforeContextFiles:AgentGroupInputAdoptionRecord['contextFiles'];beforeSourceFiles:AgentGroupInputAdoptionRecord['sourceFiles'];beforeOrder:{nodeId:string;src:string}[]}};
export type AgentGroupInputAdoptionRecord = {
 schemaVersion:1;id:string;runId:string;boardId:string;baseRevision:number;
 phase:'prepared'|'board_saved'|'committed'|'abandoned'|'conflict';
 runHash:string;afterRunHash:string;boardSignature:string;changes:AgentGroupInputChange[];affected:string[];
 contextFiles:Array<{nodeId:string;asset:AgentAssetReplacementMedia;byteLength:number}>;
 /** 采用期间冻结消费者实际媒体输入；提交后 owned 生产者可正常产生新版本。 */
 sourceFiles:Array<{assetId:string;path:string;sha256:string;byteLength:number}>;
 /** 缺省仍为原手工组采用；显式换图先保存prepared再执行原画布CAS。 */
 referenceReplacement?:AgentGroupReferenceReplacement;
 /** 外部已完成任务的明确版本及真实文件；不像本run产物那样自动推进。 */
 foreignFiles?:AgentGroupForeignFile[];
 foreignScopes?:AgentGroupForeignScope[];
 preparedAt:number;finishedAt?:number;previous?:AgentGroupInputAdoptionRecord;
};
/** 只读确认稿不是已采用状态；所有来源在原锁内重新核对后才发布。 */
export type AgentGroupInputPreview = {schemaVersion:1;runId:string;baseRevision:number;boardSignature:string;changes:AgentGroupInputChange[];affected:string[];groups:Array<{id:string;taskIds:string[];contextNodeIds:string[];groupTree?:AgentGroupInputTreeNode[];foreignScope?:AgentGroupForeignScope}>;preserved:string[];prepared:AgentGroupInputAdoptionRecord};
/** Canvas Bridge静态更新命令：明确原画布/节点/版本，仍经原文字采用事务与UI确认。 */
export type AgentProjectCheckpointReceipt={schemaVersion:1;scope:'resume-current-project';id:string;runId:string;boardId:string;revision:number;createdAt:number;ledgerSHA256:string;boardSHA256:string;modelsSignature:string;callsUsed:number;elapsedMs:number;limits:AgentRunLimits;taskNodes:Array<{taskId:string;nodeId:string}>;assets:Array<{assetId:string;path:string;sha256:string;byteLength:number}>;director?:{projectId:string;sha256:string}};
export type AgentCanvasTextUpdateRequest={boardId:string;runId:string;nodeId:string;baseRevision:number;baseNodeSignature:string;text:string;reason:string;reversesId?:string};
export type AgentCanvasTextUpdatePreview={schemaVersion:1;command:'updateNode';request:AgentCanvasTextUpdateRequest;record:AgentStaticTextAdoptionRecord};
export type AgentStaticTextAdoptionRecord = {
  schemaVersion:1; id:string; runId:string; boardId:string; taskId:string; targetNodeId:string;
  phase:'prepared'|'text_applied'|'board_saved'|'committed'|'abandoned'|'conflict';
  baseRevision:number; runHash:string; protectedSignature:string; groupScope:string;
  beforeText:string; observedText:string; afterText:string;
  beforeSHA256:string; afterSHA256:string;
  beforeSignature:string; observedSignature:string; afterSignature:string;
  beforeFingerprint:string; afterFingerprint:string;
  affected:string[]; reason:string; preparedAt:number; finishedAt?:number;
  previous?:AgentStaticTextAdoptionRecord; reversesId?:string;
};
/** 生产输出的显式物理消费者；与输入换图集合分开，不重写原DAG。 */
export type AgentOutputConsumerSelection={runId:string;taskId:string};
export type AgentOutputConsumerRoute={sourceRunId:string;sourceTaskId:string;sourceNodeId:string;consumerRunId:string;consumerTaskId:string;consumerNodeId:string;edgeId:string;sourceHandle:string;targetHandle:string;sourceContextSignature:string};
export type AgentCurrentOutputProof={schemaVersion:1;assetId:string;sourceRevision:number;sourceTaskSignature:string;sourceNodeSignature:string;outputFingerprint:string;completion:{kind:'attempt'|'asset-replacement';id:string;signature:string;finishedAt:number};contexts:Array<{runId:string;taskId:string;previousContext:string;ownerRunId:string;intentId:string;scopeSignature:string;receiptSignature:string}>};
/** 仅明确共享人工完成冻结真实pending身份与相关物理快照；不授权普通scope或执行。 */
export type AgentManualOutputScopeProof={contextRuns?:AgentRuntimeRun[];schemaVersion:1;beforeStatus:'pending';sourceRevision:number;sourceTaskSignature:string;board:{activeId:string;nodes:AppNode[];edges:AgentInputRebindEdge[]}};
export type AgentOutputConsumerScope={manualOutput?:AgentManualOutputScopeProof;currentOutput?:AgentCurrentOutputProof;
  schemaVersion:1;boardId:string;producerRunId:string;producerTaskId:string;producerNodeId:string;
  /** 每个真实直接消费者都必须逐项列出，包括生产者本run已有下游。 */
  consumers:AgentOutputConsumerSelection[];
  participants:Array<{runId:string;baseRevision:number;rootTaskIds:string[];affectedTaskIds:string[]}>;
  /** 原物理输出闭包，含源/目标与端口；不保存或复制用户媒体。 */
  edges:AgentInputRebindEdge[];
  groupOutputs?:{producerGroupScope:string;bindings:Array<{runId:string;taskId:string;groupId:string}>;transitive?:{schemaVersion:1;routes:AgentOutputConsumerRoute[]};cascade?:{schemaVersion:1;routes:AgentGroupOutputCascadeRoute[]}};
  transitive?:{schemaVersion:1;routes:AgentOutputConsumerRoute[]};
  signature:string;
};
export type AgentOutputConsumerReceipt={
  schemaVersion:1;id:string;ownerRunId:string;ownerTaskId:string;runId:string;boardId:string;
  baseRevision:number;scopeSignature:string;affectedTaskIds:string[];
  phase:AgentAssetReplacementRecord['phase'];preparedAt:number;finishedAt?:number;
  groupRebinding?:AgentGroupOutputRebinding;
};
export type AgentSharedOutputParticipants={
  schemaVersion:1;scope:AgentOutputConsumerScope;
  ownerBefore:Omit<AgentRuntimeRun,'assetReplacement'>;
  beforePeers:AgentRuntimeRun[];
  newContextSignature:string;
  groupRebindings?:AgentGroupOutputRebinding[];
};
/** 明确人工完成的原输入/真实文件与未采用物理出口证明；不生成attempt或豁免视觉检查。 */
export type AgentManualMediaContext={groupScope:string;allowedConsumerIds:string[];unadoptedConsumers:Array<{runId:string;taskId:string;nodeId:string;revision:number;runSignature:string;taskSignature:string;nodeSignature:string}>;
  /** 原run已经明确采用的组消费者；复用原闭包失效，不冒充外部未采用者或生成attempt。旧凭证缺省保持原义。 */
  sameRunConsumers?:Array<{runId:string;taskId:string;nodeId:string;groupId:string;adoptionId:string}>;
};
/** 单绑定单镜头的人工视频授权原稿；完整旧项目用于跨await/CAS复核，不是内容质量证明。 */
export type AgentManualVideoDirectorProof={schemaVersion:1;runId:string;taskId:string;nodeId:string;binding:AgentDirectorBinding;project:DirectorProject;projectSignature:string;shotSignature:string;promptSnapshot:string};
export type AgentManualVideoCompletionProof={director?:AgentManualVideoDirectorProof;directorMedia?:{durationSec?:number;width?:number;height?:number;fps?:number;hasAudio?:boolean;corrupt?:boolean};schemaVersion:1;request:{duration?:unknown;aspect?:unknown};metadata:VideoFileMetadata;fullDecode:AgentVideoFullDecodeProof};
export type AgentManualMediaCompletion={initialImport?:true;video?:AgentManualVideoCompletionProof;schemaVersion:1;beforeStatus:'pending';inputSignature:string;outputFingerprint:string;inputFiles:NonNullable<AgentAssetReplacementRecord['sourceFiles']>;media:AgentAssetReplacementMedia;context:AgentManualMediaContext;checks:AgentQualityCheck[];reason:string;preparedAt:number};
export type AgentAssetReplacementRecord = {
  operation?:'adopt-current'|'complete-manual';
  manualCompletion?:AgentManualMediaCompletion;
  /** 仅明确跨run输出采用才有；复用原输出事务阶段与一次节点CAS。 */
  sharedOutput?:AgentSharedOutputParticipants;
  /** 组输出跨任务采用时冻结原指纹算法对afterOutputs的只读预测，发布时核实际值。 */
  afterOutputFingerprint?:string;
  /** 提交时普通布局组的原归属/成员与边；旧flat记录不补造。聚合组出口另行映射。 */
  groupScope?:string;
  schemaVersion: 1; id: string; runId: string; boardId: string; taskId: string; targetNodeId: string;
  phase: 'prepared' | 'output_applied' | 'board_saved' | 'committed' | 'abandoned' | 'conflict';
  baseRevision: number; runHash: string; protectedSignature: string; producerSignature: string;
  outputKind: 'image' | 'video'; slot: AgentAssetReplacementSlot;
  oldSrc: string; newSrc: string;
  /** 新dataURL/momoblob输出事务必需；旧本地路径terminal记录不回填。 */
  sourceIdentity?:AgentOutputSourceIdentity;
  sourceEncoding?:'sha256-token-v1';
  beforeOutputs: Record<string, unknown>; afterOutputs: Record<string, unknown>;
  /** 新普通输出事务冻结未写媒体族/文字；{}表示原来为空。旧terminal不回填，旧混合pending缺证据不可猜测恢复。 */
  retainedOutputs?: Record<string, unknown>;
  beforeOutputAssetIds: string[]; afterOutputAssetIds: string[];
  /** 仅受影响下游闭包；生产任务自身人工采用后不重新生成、不置pending。 */
  affected: string[];
  oldAsset: AgentAssetReplacementMedia; newAsset: AgentAssetReplacementMedia;
  reason: string; preparedAt: number; finishedAt?: number;
  /** 新事务逐字保留上一terminal原记录；旧记录不回填。 */
  previous?: AgentAssetReplacementRecord;
  /** 恢复旧版本的新事务指向同task最近有效committed；不代表恢复模型生成或通过审核。 */
  reversesId?: string;
  /** 旧人工采用之后，由本任务真实新attempt产生下一输出时的衔接；须经原账本校验。 */
  sourceAttemptId?: string;
  /** 原生产者实际媒体输入字节；文字与参数仍由producerSignature约束。旧无输入记录缺省空集合。 */
  sourceFiles?: Array<{assetId:string;path:string;sha256:string;byteLength:number}>;
};

/** Agent正文到原导演素材的只读来源凭证；fingerprint为现有变更检测，不冒充文件SHA或审核结论。 */
export type AgentBibleArtifactKind = "script" | "character" | "scene" | "storyboard" | "style" | "prop";
export type AgentBibleSelection = { kind: "character" | "scene" | "prop" | "style"; entityId: string; versionId: string };
export type DirectorBibleChoice = { kind: AgentBibleSelection["kind"]; mode: "none" | "versions"; versions: Array<{ entityId: string; versionId: string }> };
export type DirectorShotBiblePins = {
  schemaVersion: 1; projectId: string; boardId: string; shotId: string; choices: DirectorBibleChoice[];
  receipts: Array<{ selection: AgentBibleSelection; version: AgentBibleVersion; reviewId: string; reviewFingerprint: string }>;
  /** 本次明确采用时实际读取的参考副本；不是历史Bible生成时原文件SHA。 */
  referencePayloads: Array<{assetId:string;sha256:string;encoding:'data-url-utf8'}>;
};
export type DirectorBibleTakeInput = {
  schemaVersion: 1; projectId: string; segmentId: string; shotId: string; kind: "image" | "video";
  dependencyFingerprint: string; pins: DirectorShotBiblePins; prompt: string; slots: DirectorSlotValue[];
  /** 真正发送的dataURL文本UTF-8 SHA256；不是原媒体文件SHA。 */
  mediaFingerprints: { images: string[]; videos: string[]; audios: string[] }; executionFingerprint: string;
  remoteRequest?: DirectorRemotePreparedProof;
};
/** 仅导演本镜远程pin；不扩大Agent/Comfy任务回执。 */
export type DirectorRemotePreparedProof = {
  schemaVersion:1; kind:'image'|'video'; protocol:string; model:string; routeSHA256:string;
  preparationSHA256:string; sourceMedia:Array<{role:string;sha256:string}>;
  preparedMedia:Array<{role:string;sha256:string}>;
  request:{method:string;endpoint:string;endpointSHA256:string;encoding:'json'|'form';sha256:string};
};
export type CodexOriginalScope = { boardId:string; nodeId:string; inputSignature:string; runId?:string|null; taskId?:string|null; attemptId?:string|null };
export type CodexOriginalOutput = { itemId:string; sha256:string; pixelSha256:string; width:number; height:number; bytes:number };
export type CodexOriginalRecord = {
  schemaVersion:1; id:string; revision:number; previous:string; createdAt:number; updatedAt:number;
  requestSha256:string; executable:string; executableSha256:string; prompt:string; scope:CodexOriginalScope|null;
  state:'prepared'|'dispatched'|'provider-known'|'complete'|'failed'; threadId:string|null; turnId:string|null;
  dispatchSha256:string|null; outputs:CodexOriginalOutput[];
};
export type CodexOriginalResult = { record:CodexOriginalRecord; images:string[]; status:string; newGenerationCalls:0 };
export type CodexOriginalInventory = {records:CodexOriginalRecord[];errors:Array<{id:string;message:string}>};
export type DirectorRemoteProviderJob = {
  kind:'remote'; protocol:string; model:string; routeSHA256:string; id:string; acceptedAt:number;
  query?:{method:'GET'|'POST';url:string;body?:string};
};
export type AgentBibleSource = {
  schemaVersion: 1; runId: string; boardId: string; taskId: string; nodeId: string; attemptId: string;
  kind: AgentBibleArtifactKind; attemptSignature: string; requestRevision: number; finishedAt: number;
  contractFingerprint: string; requestFingerprint: string; responseFingerprint: string; textFingerprint: string;
  inputAssetIds: string[]; inputAssets: Array<{ id: string; fingerprint: string }>; referenceAssets: Array<{ id: string; fingerprint: string }>;
  repairSourceAttemptId?: string;
};
export type AgentBibleIdentity = { schemaVersion: 1; runId: string; boardId: string; taskId: string; contentPath: string };
export type AgentBibleVersion = { id: string; name: string; body: string; assetIds: string[]; contentPath: string; source: AgentBibleSource };
export type AgentBibleLink = AgentBibleIdentity & { versions: AgentBibleVersion[]; activeVersionId?: string };
export type AgentBibleEntry = { contentPath: string; name: string; body: string; assetIds: string[] };
export type AgentBibleArtifact = { kind: AgentBibleArtifactKind; title: string; body: string; source: AgentBibleSource; entries: AgentBibleEntry[] };
export type AgentBibleCompilation = { sources: AgentBibleArtifact[]; unverified: Array<{ taskId: string; reason: string }> };
export type DirectorAssetDefinition = { id: string; kind: "scene" | "prop"; name: string; description: string; assetIds: string[]; agentBible?: AgentBibleLink };

// 若根采纳，全部共享类型只加入src/core/types.ts；候选本身不写根类型。
export type AgentDesignSkillContext = Pick<AgentDesignBinding,
  "schemaVersion" | "id" | "runId" | "boardId" | "taskId" | "nodeId" |
  "instruction" | "modelId" | "contract" | "sources" | "fonts"
> & { layoutProtocol: 2; selectedSkillIds: string[] };
export type AgentDesignSkillScopeSnapshot = {
  schemaVersion: 1;
  selectorVersion: 1;
  scope: "original-poster-layout";
  artifact: "text";
  contextFingerprint: string;
  selectionInstruction: string;
  skills: AgentSkillScopeSnapshot["skills"];
};
// 最小新binding字段（可选；旧无字段绝不回填）：
// AgentDesignBinding.designSkillScope?: AgentDesignSkillScopeSnapshot;
// 最终root的AgentDesignBindingCore仅有值时纳入此字段。

/** 自主目标表单的可选流程指引；不增加任务种类、预算或执行权限。 */
export type AgentWorkflowTemplateId = "custom" | "film-short" | "brand-advert";
export type AgentWorkflowTemplate = {
  id: Exclude<AgentWorkflowTemplateId, "custom">;
  name: string;
  summary: string;
  stages: readonly { label: string; support: "agent-dag" | "existing-handoff" }[];
};
/** 只含当前选区及既有公开资源元数据，不接收整库资产/认证/工作流正文。 */
export type AgentWorkflowResources = {
  nodes: readonly { id: string; kind: string; outputType?: string | null }[];
  models: readonly { key: string; role: string }[];
  skills: readonly { id: string; name: string; version: string; enabled: boolean; source: "builtin" | "import" }[];
  comfyTemplates: readonly { id: string; name: string; variants?: readonly { id: string; name?: string }[] }[];
};

/** 纯分镜编译的可追溯原文字段；不把代词猜成原导演角色ID。 */
export type AgentStoryboardShotFacts = {
  shotId: string; contentPath: string;
  fields: { 时段: string; 机位: string; 空间: string; 动作: string; 连续性: string };
  explicitAssetIds: string[]; characterBinding: "unresolved";
};
/** 仅是原DirectorShot数据建议；不代表已建片段、模型任务或已验收动态质量。 */
export type AgentStoryboardCompilation = {
  status: "compiled"; schemaVersion: 1; timeBasis: "artifact-relative";
  source: AgentBibleSource; runRevision: number; policyFingerprint: string; totalDurationSec: number;
  repairSource?: { attemptId: string; signature: string; requestFingerprint: string; responseFingerprint: string; textFingerprint: string };
  totalDurationSources: Array<{ path: "run.contentPolicy.source" | "attempt.request.user.currentContract"; attemptId?: string; text: string; seconds: number }>;
  shots: DirectorShot[]; facts: AgentStoryboardShotFacts[];
  globalAssetReferences: Array<{ id: string; fingerprint: string }>;
  globalEnvironmentSoundSources: string[];
  unresolved: Array<"shotSize" | "per-shot-audio" | "character-entity-ids" | "model-parameters">;
  budget: { maxCalls: number; usedCalls: number; limitsFingerprint: string };
  fingerprint: string;
} | { status: "unsupported"; reasons: Array<{ code: string; message: string; contentPath?: string }> };

/** 新明确采用来源；只写新采用，不迁移旧项目。 */
export type AgentStoryboardAdoptionRecord = {
 schemaVersion: 1; phase: "pending" | "adopted";
 source: { runId: string; boardId: string; taskId: string; nodeId: string; runRevision: number; attemptId: string; reviewId: string; reviewFingerprint: string; runFingerprint: string; compilationFingerprint: string };
 baselineProjectFingerprint: string; expectedProjectFingerprint: string; originalRequirements: string; artifactSource: AgentBibleSource;
 globalAssetReferences: Array<{ id: string; fingerprint: string }>; globalEnvironmentSoundSources: string[];
};
export type AgentStoryboardSegmentSource = {
 schemaVersion: 1; source: AgentStoryboardAdoptionRecord["source"]; contentPath: string; absoluteRangeSec: [number, number];
 fields: AgentStoryboardShotFacts["fields"]; explicitAssetIds: string[]; unresolved: Extract<AgentStoryboardCompilation, { status: "compiled" }>["unresolved"];
};
// 在 DirectorProject 内新增：agentStoryboard?: AgentStoryboardAdoptionRecord;
// 在 DirectorSegment 内新增：agentStoryboard?: AgentStoryboardSegmentSource;

/** 视频输入的代码声明；forwarded 只表示实际请求体构造器带上该字段，不能代表后端已验证。 */
export type VideoInputCapability = {
  evidence: "request-builder" | "unknown-custom";
  backendVerification: "not-verified";
  runnerFrameImages: number;
  runnerReferenceImages: number;
  adapter: {
    firstFrame: "forwarded" | "data-url-only" | "dropped" | "unknown";
    lastFrame: "forwarded" | "dropped" | "unknown";
    referenceImages: "all-forwarded" | "first-only" | "dropped" | "unknown";
    video: "forwarded" | "image-conflict" | "dropped" | "unknown";
    refAudio: "forwarded" | "dropped" | "unknown";
  };
  note: string;
};
export type VideoInputPreflight = {
  images: readonly string[];
  videos: readonly string[];
  audios: readonly string[];
  refMode?: "frame" | "reference";
  useTail?: boolean;
};
export type VideoInputMedia = {
  image?: string;
  lastFrame?: string;
  refImages?: string[];
  video?: string;
  refAudio?: string;
};

export type AgentTextRoutingPolicy = { schemaVersion: 1; planningModelKey: string; allowlist: string[]; lockKey?: string; excludeKeys: string[]; excludeProviders: string[] };
export type AgentTextRoutingSnapshot = { schemaVersion: 1; policy: AgentTextRoutingPolicy; modelsSignature: string; candidates: Array<{ key: string; protocol: "ollama" | "llamacpp" }>; fingerprint: string };
export type AgentTextRoutingCompletion = { runId: string; taskId: string; attemptId: string; reviewId: string; key: string; artifact: AgentTextContract["kind"]; fingerprint: string };
export type AgentTextModelSelection = { schemaVersion: 1; selectorVersion: 1; runId: string; boardId: string; taskId: string; nodeId: string; revision: number; artifact: AgentTextContract["kind"]; key: string; protocol: "ollama" | "llamacpp"; estimatedCost: 0; costBasis: "local-protocol"; routingFingerprint: string; busySources: Array<{ nodeId: string; key: string }>; otherOccupancy: "unknown"; completions: AgentTextRoutingCompletion[]; statistics: Array<{ key: string; knownBusy: number; assignedInRun: number; completedCount: number | null }>; fingerprint: string };

export type AgentFilmRenderOrigin = { schemaVersion: 1; runId: string; phaseId: string; taskId: string; outPath: string };
export type AgentFilmAudioSource = { trackId: string; assetId: string; kind: DirectorAudioKind; provenance?: "project-generated" | "shared-imported"; statement: string; environmentSoundSources: string[] };
export type AgentFilmPostOptions = { presetId?: string; audioSources?: AgentFilmAudioSource[] };
export type AgentFilmFile = { assetId: string; path: string; sha256: string; byteLength: number };
export type AgentFilmPostPlan = {
  schemaVersion: 1; id: string; runId: string; boardId: string; projectId: string; nodeId: string; revision: number;
  scope: "existing-media-post"; newModelCalls: 0; contentAcceptance: "unverified"; options: AgentFilmPostOptions;
  sourceFingerprint: string; sourceAssetIds: string[]; files: AgentFilmFile[];
  originalDeliveries: DirectorDelivery[]; originalExportAssetId?: string;
  stage: "prepared" | "synced" | "checked" | "rendering" | "delivered";
  status: "ready" | "running" | "paused" | "unknown" | "conflict" | "delivered";
  outPath?: string; taskId?: string; renderSignature?: string; projectSignature?: string; sourceTakeIds?: string[]; deliveryId?: string; assetId?: string; outputFile?: AgentFilmFile; renderedFile?: AgentFilmFile;
  createdAt: number; updatedAt: number; elapsedMs: number; error?: string;
};

/* ---------- 图片编辑 · 矢量重建（VEC-03~05，契约 CONTRACT.md 首轮接口） ---------- */

/** 智能矢量复用旧节点参数；vtracer-baseline 仅保留历史读取，不再提供新建入口。 */
export type SmartVectorConfig = Pick<VectorizeData, "preset" | "flatColors" | "exportWidthMm" | "exportScale" | "colorMode" | "hierarchical" | "colorPrecision" | "filterSpeckle" | "pathPrecision" | "geometry" | "quality"> & {
  simpleColors?: boolean; removeBackground?: boolean; groupColors?: boolean;
};
export type VectorRebuildEngine = "fine-vector" | "unlimited-svg" | "llm-svg" | "source-svg" | "smart-vector" | "structured-redraw" | "inkvec-constrained" | "inkvec-quality" | "vtracer-baseline";
export type LlmSvgConfig = {
  modelId?: string;
  maxRounds: 1 | 2 | 3;
  thinking: boolean;
  gridGuide: boolean;
  paletteGuide: boolean;
  preserveTextAsPaths: boolean;
  brief?: string;
};
export type LlmSvgRoundReport = {
  round: number;
  rmse: number;
  edgeIou: number;
  alphaIou: number;
  elementCount: number;
  byteLength: number;
  elapsedMs: number;
  selected: boolean;
  repaired?: boolean;
  note?: string;
};
export type VectorRebuildConfig = VectorRebuildDraft["config"];
/** 由程序绑定的图像来源；原图和参考图各自保留真实字节哈希与尺寸。 */
export type VectorStructureSource = { hash: string; width: number; height: number };
/** 局部结构观察草稿；框与保留说明不构成蒙版、保护区或身份/几何证书。 */
export type VectorStructurePlan = {
  schemaVersion: 1;
  source: VectorStructureSource;
  subject: string;
  parts: { id: string; name: string; bbox: [number, number, number, number]; preserve: string[] }[];
  uncertain: string[];
  coverage: "partial";
  identityVerified: false;
  geometryApproved: false;
};
/** 人工结构校对记录；reviewedRevision仅表示该版记录已看过，绝非来源或几何批准。 */
export type VectorStructureReview = {
  schemaVersion: 1;
  source: VectorStructureSource & { revision: number };
  plan: VectorStructurePlan;
  contentRevision: number;
  reviewedRevision?: number;
  /** 仅表示本机观察来源，不含端点/凭据，亦不提供身份或几何证明；人工修改后清除。 */
  origin?: { kind: "local-ollama"; model: string; observedAt: number };
};
/** 独立高清参考；仅供对照，不是原图替身或结构/身份质量证明。 */
export type VectorGeneratedReference = {
  schemaVersion: 1; id: string; src: string; hash: string; width: number; height: number; createdAt?: number;
  source: VectorStructureSource & { revision: number };
  requestedScale: 2; coordinateConvention: "pixel-corner";
  sourceToReference: number[]; referenceToSource: number[];
  alpha: "resampled";
  models: { upscale: "localsr-photo-s" | "nomosuni-span-multijpg-fp32"; dejpeg: "dejpg-realplksr-1x"; verification: "path-present-only" };
  config: { scale: 4; tileSize: 256; tileOverlap: 32; targetLongEdge: number; detailWeight: 0; dejpeg: "on"; bitDepth: 8; faceRestore: "identity"; outputFormat: "png"; outputDpi: 72; emitAssets: false };
  dejpeg: { requested: true; observedSuccess: boolean; successEvent?: string };
};
/** 用户明确使用原图字节作为参考；没有增强、模型或去压缩证明。 */
export type VectorSourceImageReference = {
  schemaVersion: 2; origin: "source-original"; id: string; src: string; hash: string; width: number; height: number; createdAt?: number;
  source: VectorStructureSource & { revision: number };
  requestedScale: 1; coordinateConvention: "pixel-corner";
  sourceToReference: number[]; referenceToSource: number[]; alpha: "original";
};
export type VectorRebuildReference = VectorGeneratedReference | VectorSourceImageReference;
/** 保护区：源图像素坐标，由受约束worker实际执行。 */
export type VectorRebuildRegion = { id: string; x: number; y: number; width: number; height: number };
/** 选择对象来自校验后SVG；局部path配合transform映射到最终viewport，UI不再次应用根viewBox。 */
export type VectorRebuildObject = { id: string; tag: string; path?: string; fill?: string; fillRule?: string; transform?: string; stroke?: string; strokeWidth?: number; strokeLinecap?: "butt" | "round" | "square"; strokeLinejoin?: "miter" | "miter-clip" | "round" | "bevel"; opacity?: number };
export type VectorRebuildIssue = { code: string; message: string; objectId?: string; bounds?: { x: number; y: number; width: number; height: number } };
/** 质量报告：本轮只产出 unchecked/NEEDS_REVIEW/FAIL（PASS 留给未来严格 profile，旧 VTracer 门槛仅作对照记录） */
export type VectorRebuildQuality = { status: "unchecked" | "PASS" | "NEEDS_REVIEW" | "FAIL"; profile: string; issues: VectorRebuildIssue[]; rmse?: number; edgeIou?: number; alphaIou?: number; maxMeasuredBoundaryError?: number; samplingStep?: number };
/** 图文恢复沿用PosterText；蒙版独立于OCR框，原字形/背景/字体分别确认。 */
export type VectorTextItem = { text: PosterText; glyphMask?: { src: string; hash: string }; maskConfirmed: boolean; background: string; backgroundConfirmed: boolean; fontLicenseConfirmed: boolean; fontHash?: string };
export type VectorTextPlan = { schemaVersion: 1; sourceHash: string; enabled: boolean; items: VectorTextItem[] };
/** 参考重绘首版的显式几何数据；人工声明与数值拟合均不授予质量批准。 */
export type VectorRedrawPoint = [number, number];
export type VectorRedrawCurve = [VectorRedrawPoint, VectorRedrawPoint, VectorRedrawPoint, VectorRedrawPoint];
export type VectorReferenceRedrawPlan = {
  schemaVersion: 1;
  source: VectorStructureSource & { revision: number };
  reference: VectorStructureSource;
  /** SVG仿射顺序[a,b,c,d,e,f]，参考像素映射到原图像素；不支持透视。 */
  referenceToSource: [number, number, number, number, number, number];
  maxResidualPx: number;
  objects: {
    id: string;
    geometry: { kind: "rectangle"; x: number; y: number; width: number; height: number } | { kind: "bezier"; contours: { closed: boolean; segments: VectorRedrawCurve[] }[] };
    master?: { id: string; version: string; sha256: string; shapeConfirmed: boolean };
    front: { model: VectorRedrawPoint; reference: VectorRedrawPoint }[];
    back?: { model: VectorRedrawPoint; reference: VectorRedrawPoint }[];
    planar: boolean;
    joins: VectorRedrawPoint[];
    style: { fill: string; stroke: string; strokeWidth: number; opacity: number };
    /** 每个mask是明确位于本对象之前的遮挡体投影，rings以evenodd解释。 */
    occluders: { rings: VectorRedrawPoint[][]; targets?: ("front" | "back" | "join")[] }[];
  }[];
};
/** schema2 编辑数据允许未取点；生成前仍必须经过独立严格几何编译。 */
export type VectorProjectiveRedrawPoint = { id: string; model: VectorRedrawPoint | null; reference: VectorRedrawPoint | null; role: "fit" | "holdout" | "unused"; source: "measured" | "derived" | "estimated" | "unknown"; uncertaintyPx: number | null; note?: string };
export type VectorProjectiveLineSample = { id: string; reference: VectorRedrawPoint; source: VectorProjectiveRedrawPoint["source"]; uncertaintyPx: number | null; evidence: string };
export type VectorProjectiveLineGroup = { id: string; status: "known" | "unknown"; role: "fit" | "holdout" | "unused"; source: VectorProjectiveRedrawPoint["source"]; uncertaintyPx: number | null; evidence: string; reason: string; members: { contour: number; segment: number; samples: VectorProjectiveLineSample[] }[] };
export type VectorProjectiveVisibleSpan = { id: string; contour: number; segment: number; t0: number; t1: number; status: "visible" | "hidden" | "unknown"; evidence: string; reason: string };
export type VectorProjectiveConnector = { id: string; fromSurfaceId: string; toSurfaceId: string; anchor: { contour: number; segment: number; t: number }; status: "visible" | "hidden" | "unknown"; t0: number; t1: number; referenceEndpoints: [VectorRedrawPoint, VectorRedrawPoint] | null; uncertaintyPx: [number | null, number | null]; source: VectorProjectiveRedrawPoint["source"]; evidence: string; reason: string };
export type VectorProjectiveSilhouetteEnd = { kind: "tangent" } | { kind: "reference-termination"; reference: VectorRedrawPoint; uncertaintyPx: number | null };
export type VectorProjectiveSilhouette = {
  id: string; fromSurfaceId: string; toSurfaceId: string;
  segment: { contour: number; segment: number; tBracket: [number, number] };
  status: "visible" | "hidden" | "unknown";
  /** 0为正面端A*，1为背面端B*；终止点只提供沿母线的可见边界。 */
  ends: [VectorProjectiveSilhouetteEnd, VectorProjectiveSilhouetteEnd];
  samples: { id: string; reference: VectorRedrawPoint; source: "measured"; uncertaintyPx: number | null; evidence: string }[];
  evidence: string; reason: string;
};
export type VectorObservedLinePoint = { id: string; reference: VectorRedrawPoint | null; source: "measured" | "unknown"; uncertaintyPx: number | null; evidence: string };
/** 只承接手工确认的有限二维线；不能声称已知背面/母版身份。 */
export type VectorObservedLine = { id: string; inventoryId: string; status: "visible" | "hidden" | "unknown"; origin: "manual-measured"; evidence: string; reason: string; masterStatus: "unknown"; masterReason: string;
  binding: { source: VectorStructureSource & { revision: number }; reference: VectorStructureSource; referenceToSource: [number,number,number,number,number,number,number,number,number] };
  roi: [number,number,number,number]; endpoints: [(VectorObservedLinePoint & { kind: "corner" | "T" | "framecut" | "visible-boundary" }),(VectorObservedLinePoint & { kind: "corner" | "T" | "framecut" | "visible-boundary" })] | null;
  samples: (VectorObservedLinePoint & { role: "fit" | "holdout" })[]; supportDepth: [number,number,number]; incidentFaceIDs: string[] };
/** 固定六fit/三held的一次单调三次；输入没有自由控制点。 */
export type VectorObservedCurve = Omit<VectorObservedLine,"endpoints"|"samples"> & { monotoneAxis: "x" | "y"; monotoneSign: 1 | -1; endpoints: [{sampleId:string;kind:"corner"|"T"|"framecut"|"visible-boundary"},{sampleId:string;kind:"corner"|"T"|"framecut"|"visible-boundary"}] | null; samples:(VectorObservedLinePoint & {role:"fit"|"holdout"})[] };
export type VectorProjectiveRedrawSurface = { id: string; role: "front" | "back" | "side"; status: "known" | "unknown"; reason: string; points: VectorProjectiveRedrawPoint[]; supportDepth: [number, number, number] | null; depthSource: VectorProjectiveRedrawPoint["source"]; incidentFaceIDs: string[]; lineGroups?: VectorProjectiveLineGroup[]; visibleSpans?: VectorProjectiveVisibleSpan[] };
export type VectorProjectiveRedrawObject = {
  id: string; label?: string; geometry: VectorReferenceRedrawPlan["objects"][number]["geometry"];
  master: { id: string; version: string; sha256: string; sourceSha256?: string; adapterVersion?: string; shapeConfirmed: boolean;
    importInfo?: { viewBox: [number, number, number, number]; unit: "px"; transformBaked: true; elementId: string; elementIndex: number; subpathIds: string[] } };
  surfaces: VectorProjectiveRedrawSurface[];
  connectors?: VectorProjectiveConnector[];
  silhouettes?: VectorProjectiveSilhouette[];
  observedLines?: VectorObservedLine[];
  observedCurves?: VectorObservedCurve[];
  style: import("./vectorRebuild/projectiveVisibility").ProjectiveVisibilityStyle;
};
export type VectorProjectiveRedrawPlan = {
  schemaVersion: 2; route: "projective-surface-v1";
  source: VectorStructureSource & { revision: number }; reference: VectorStructureSource;
  /** row-major 单应；只在用户明确尺寸关系时提供默认缩放。 */
  referenceToSource: [number, number, number, number, number, number, number, number, number];
  maxResidualPx: number; sourceApproximationPx: number; cameraId: string; frameId: string;
  objects: VectorProjectiveRedrawObject[];
  scene: import("./vectorRebuild/projectiveFaces").ProjectiveFaceSceneInput;
  occlusionPolicies: import("./vectorRebuild/projectiveVisibility").FaceOcclusionDeclaration[];
};
export type VectorReferenceRedrawEditor = {
  schemaVersion: 1; plan: VectorProjectiveRedrawPlan;
  selectedObjectId?: string; selectedSurfaceId?: string; selectedPointId?: string;
  /** 仅编辑内容版次；不是质量审阅批准。 */
  contentRevision?: number;
  /** 原测点所针对的具体母版，换几何/版本后保留旧绑定，直到显式核对再绑定。 */
  geometryBindings?: Record<string, { sha256: string; version: string }>;
};
export type FineVectorConfig = {
  backend: "inkvec" | "potrace";
  lowResPreprocess: "auto" | "on" | "off";
  cornerStyle: "sharp" | "balanced" | "smooth";
  minArea: number;
  maxDim: number;
  maxColors: number;
  colorMerge: number;
  noBackground?: boolean;
  threshold?: number | null;
  invert?: boolean;
  turdsize?: number;
  customInkvecPath?: string;
  customPotracePath?: string;
};

export type VectorRebuildCandidate = {
  llmSvgReport?: { model: string; thinking: boolean; rounds: LlmSvgRoundReport[]; brief?: string };
  baseSvg?: string;
  textLayer?: import("./vectorRebuild/structured/text").StructuredTextLayer;
  productionParts?: import("./vectorRebuild/svgGrouping").ProductionPartGroup[];
  unlimitedWarnings?: string[];
  smartReport?: { productionReady?: boolean; qualityScore?: number; report: string; reportDetail: string }; structured?: import("./vectorRebuild/structuredCandidate").StructuredCandidate; referenceInput?: { reference: VectorGeneratedReference; paletteColors: number }; outlineSvg?: string; textRecovery?: VectorTextPlan; id: string; engine: VectorRebuildEngine | "reference-calibrated" | "svg-background"; referenceRedraw?: { calibration: VectorReferenceRedrawPlan | VectorProjectiveRedrawPlan; reference: VectorRebuildReference; reports: unknown[] }; engineVersion: string; svg: string; preview: string; /** 创建候选时的PNG字节哈希；旧稿无此值须重建后应用 */ previewHash?: string; width: number; height: number; elapsedMs: number; objects: VectorRebuildObject[]; /** 共享边界权威文档，由原生worker逐项验证；不从SVG反推 */ document?: Record<string, unknown>; parameters?: VectorRebuildDraft["config"]; protectedRegions?: VectorRebuildRegion[]; operation?: "trace" | "refit"; parentCandidateId?: string; createdAt?: number; objectsTruncated: boolean; quality: VectorRebuildQuality };
/** 矢量重建草稿：存 node.data.vectorRebuild（result:true 写回，不增 rev），不触碰 poster/quick 元素草稿 */
export type VectorProjectiveFailureDiagnostic = {
  schemaVersion: 1; kind: "projective-calibration-failure"; notCandidate: true;
  source: { hash: string; width: number; height: number; revision: number };
  reference: { hash: string; width: number; height: number; revision: number };
  referenceToSource: [number, number, number, number, number, number, number, number, number];
  attempt: { draftId: string; boardId: string; nodeId: string; operationRevision: number; taskId: string };
  /** 严格有界非候选JSON；不得作为calibration或candidate采用。 */
  reportJson: string;
};
export type VectorRebuildDraft = {
  /** 拆件宿主 CAS；自身保存同步作业版本，图片逻辑版本保持不变。 */
  partsTarget?: {sourceNodeId: string; itemId: string; jobId: string; jobRevision: number; resultKey: string};
  structureCorrections?: import("./vectorRebuild/structured/types").StructureCorrection[];
  projectiveFailure?: VectorProjectiveFailureDiagnostic;
  referenceRedrawEditor?: VectorReferenceRedrawEditor;
  structureReview?: VectorStructureReview;
  /** 仅Quality整图参与；其它引擎保留偏好，缺省仍走原路线。 */
  referenceRebuild?: { enabled: boolean; paletteColors: number };
  reference?: VectorRebuildReference;
  textRecovery?: VectorTextPlan;
  schemaVersion: 1;
  id: string;
  boardId: string;
  nodeId: string;
  /** 打开面板时冻结的源：主图 + SHA256 + 尺寸 + 节点版本（data.rev） */
  source: { src: string; hash: string; width: number; height: number; revision: number };
  /** 当前节点承载图守卫；应用后跟随预览更新，source始终保留原图 */
  host?: { src: string; hash: string; width: number; height: number; revision: number };
  config: {
    fine?: FineVectorConfig;
    llmSvg?: LlmSvgConfig;
    unlimited?: import("./comfyUnlimitedSvg").UnlimitedSvgConfig;
    textMode?: "trace" | "font";
    textDraft?: import("./vectorRebuild/structured/text").StructuredTextDraft;
    structureOptimize?: 'auto'|'off'; partEngine?: 'local'|'vision'|'geometry'; partVisionModelId?: string; colorCount?: number; gradient?: 'off'|'auto'; layering?: 'cutout'|'stacked'; computeDevice?: 'auto' | 'gpu' | 'cpu'; smartBaseline?: true; smart?: SmartVectorConfig; outputBackground?: "preserve" | string; engine: VectorRebuildEngine; protectDetails: boolean; tolerance: number; lockedPalette: string[]; flatColors?: number };
  execution: "idle" | "running" | "done" | "failed" | "canceled" | "interrupted";
  attachment: "draft" | "applied" | "stale";
  candidates: VectorRebuildCandidate[];
  selectedCandidateId?: string;
  protectedRegions: VectorRebuildRegion[];
  selectedObjectIds: string[];
  /** 草稿操作版本（保存 CAS）：每次成功保存 +1；保存时与持久值不一致即冲突拒绝（防陈旧 UI/复制节点/两窗口互踩） */
  operationRevision: number;
  error?: string;
};
