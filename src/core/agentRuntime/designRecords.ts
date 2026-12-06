import { validateAgentDesignSkillContract, agentDesignSkillContextForTask, agentDesignProfessionalReferencesForTask } from "./designSkillContracts";
import { agentDesignFailedCandidateSource, agentDesignObjectGenerationSchema, readAgentDesignModelSpec } from "./designObjectProtocol";
import { assertAgentDesignReviewSource } from "./designReviewScope";
import type { AgentDesignBinding, AgentDesignDelivery, AgentRuntimeRun, AgentRuntimeTask, AgentTextRequest, OriginalPosterContract, OriginalPosterSpec } from "../types";
import { agentDesignBindingCore, agentDesignContractForTask } from "./designContract";
import { validateAgentDesignVariantScope } from "./designVariantRework";

/** 所有端口为纯同步数据函数；不导入store、bridge、renderer或本地服务。 */
export type AgentDesignRecordPorts = {
  fingerprint: (value: unknown) => string;
  validateContract: (value: unknown) => OriginalPosterContract;
  validateSpec: (value: unknown, contract: OriginalPosterContract) => OriginalPosterSpec;
  renderCandidate: (request: AgentTextRequest, value: unknown) => string;
  parseJsonLoose: (text: string) => unknown;
  expectedReferences: (run: AgentRuntimeRun, task: AgentRuntimeTask) => string[];
  generationSchema: (references: string[], sounds?: string[]) => Record<string, unknown>;
};
const RESERVED = new Set(["__proto__", "prototype", "constructor"]), SHA = /^[a-f0-9]{64}$/;
const APPEND = ["\n修改：", "\n本轮局部修改（优先于原要求中的冲突部分）："];
function check(ok: unknown, message: string): asserts ok { if (!ok) throw Error(`设计记录无效：${message}`); }
function plain(value: unknown): value is Record<string, unknown> { return !!value && typeof value === "object" && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value)); }
function fields(value: unknown, allowed: readonly string[], label: string) { check(plain(value) && Object.keys(value).every(k => allowed.includes(k)), `${label}含未知字段或原型`); }
function text(value: unknown, max: number, label: string): asserts value is string { check(typeof value === "string" && !!value.trim() && value.length <= max && !/[\u0000-\u0008\u000b-\u001f\u007f]/u.test(value), `${label}为空或超限`); }
function id(value: unknown, label: string, max = 100): asserts value is string { check(typeof value === "string" && value.length <= max && /^[A-Za-z0-9_-]+$/.test(value) && !RESERVED.has(value), `${label}标识无效`); }
function integer(value: unknown, min: number, max: number, label: string): asserts value is number { check(Number.isInteger(value) && Number(value) >= min && Number(value) <= max, `${label}无效`); }
function localPath(value: unknown) { text(value, 4096, "本地路径"); check(/^(?:[A-Za-z]:[\\/]|\/|\\\\)/.test(value) && !/[\r\n\t]/.test(value), "只允许真实本地文件路径"); }
function ordered(value: unknown): unknown { return Array.isArray(value) ? value.map(ordered) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, ordered(v)])) : value; }
const same = (a: unknown, b: unknown) => JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));
const instruction = (value: unknown, binding: AgentDesignBinding) => { text(value, 12000, "原始调用指令"); check(value === binding.instruction || APPEND.some(marker => value.startsWith(binding.instruction + marker)), "指令已脱离冻结设计合同"); };

/** 只验证设计扩展；旧无binding立即返回，不能改写或补齐任何历史字段。 */
export function validateAgentDesignBindingRecords(run: AgentRuntimeRun, ports: AgentDesignRecordPorts): void {
  const b = run.designBinding;
  if (b === undefined) return;
  fields(b, ["schemaVersion", "layoutProtocol", "layoutInstruction", "id", "runId", "boardId", "taskId", "nodeId", "createdAt", "phase", "originalInstruction", "instruction", "modelId", "contract", "sources", "fonts", "configFingerprint", "deliveries", "current", "acceptedSpec", "designSkillScope", "variantRework"], "绑定");
  check((b.layoutProtocol === undefined || b.layoutProtocol === 2) && b.schemaVersion === 1 && ["preparing", "ready"].includes(b.phase), "绑定版本或阶段");
  id(b.id, "绑定"); integer(b.createdAt, 1, Number.MAX_SAFE_INTEGER, "绑定时间");
  check(b.runId === run.id && b.boardId === run.boardId && Array.isArray(run.tasks), "绑定不属于原任务/画布");
  const task = run.tasks.find(t => t.id === b.taskId);
  check(task && task.kind === "llmText" && task.data.op === "custom" && task.textContract?.kind === "text" && task.nodeId === b.nodeId && task.nodeId === `${run.id}_${task.id}` && task.data.modelId === b.modelId, "绑定节点、种类或模型归属错误");
  text(b.modelId, 400, "冻结模型"); text(b.originalInstruction, 12000, "原指令"); text(b.instruction, 12000, "排版指令");
  if (b.layoutInstruction !== undefined) text(b.layoutInstruction, 12000, "独立排版要求");
  instruction(task.data.custom, b); check(task.textContract.instruction === task.data.custom && !task.textContract.repair, "当前合同指令不同步或误用字段返工协议");
  check(typeof ports.fingerprint === "function" && typeof ports.validateContract === "function" && typeof ports.validateSpec === "function" && typeof ports.renderCandidate === "function" && typeof ports.parseJsonLoose === "function" && typeof ports.expectedReferences === "function" && typeof ports.generationSchema === "function", "缺少纯校验端口");
  check(ports.fingerprint(agentDesignBindingCore(b)) === b.configFingerprint, "冻结core指纹不一致");
  ports.validateContract(b.contract);
  check(b.contract.variants.length === 4, "四尺寸合同缺失");
  const ratios = [[3, 1], [16, 9], [2, 3], [2, 5]];
  b.contract.variants.forEach((v, i) => check(v.width * ratios[i][1] === v.height * ratios[i][0], "四尺寸比例或顺序错误"));
  check(Array.isArray(b.sources) && b.sources.length >= 2 && b.sources.length === b.contract.sourceAssets.length && b.sources.length <= 8 && new Set(b.sources.map(s => s.id)).size === b.sources.length && b.sources.some(s => s.role === "logo") && b.sources.some(s => s.role === "image"), "真实源资产数量/角色无效");
  for (const s of b.sources) {
    fields(s, ["id", "role", "path", "sha256", "width", "height"], "源资产"); id(s.id, "源资产"); localPath(s.path);
    check(SHA.test(s.sha256) && ["logo", "image"].includes(s.role), "源资产SHA或角色无效");
    integer(s.width, 16, 8192, "源宽"); integer(s.height, 16, 8192, "源高"); check(s.width * s.height <= 24_000_000 && b.contract.sourceAssets.some(a => a.id === s.id && a.role === s.role && a.sha256 === s.sha256), "源快照与合同不同");
  }
  check(Array.isArray(b.fonts) && b.fonts.length > 0 && b.fonts.length <= 12 && new Set(b.fonts.map(f => f.postScriptName)).size === b.fonts.length, "冻结字体清单无效");
  for (const f of b.fonts) {
    fields(f, ["postScriptName", "family", "label", "weight", "style"], "字体"); text(f.postScriptName, 160, "字体标识"); text(f.family, 160, "字体族"); text(f.label, 240, "字体标签");
    check(!/["\\\r\n\t]/.test(f.family) && (f.style === undefined || ["normal", "italic"].includes(f.style)) && (f.weight === undefined || Number.isInteger(f.weight) && f.weight >= 1 && f.weight <= 1000), "字体登记字段无效");
  }
  check(Array.isArray(b.deliveries) && b.deliveries.length <= 64 && plain(b.current), "交付数量或current格式无效");
  if (b.variantRework !== undefined) validateAgentDesignVariantScope(b.variantRework, run, b);
  check(b.phase !== "preparing" || !b.deliveries.length && !Object.keys(b.current).length && b.acceptedSpec === undefined && !task.attempts.length, "未冻结完成却已有执行或交付");
  if (b.designSkillScope !== undefined) validateAgentDesignSkillContract(b.designSkillScope, agentDesignSkillContextForTask(run, task), task.textContract!);
  const expectedCore = agentDesignContractForTask(run, task), attempts = new Map(task.attempts.map(a => [a.id, a]));
  function request(value: AgentTextRequest | undefined, review: boolean, candidate: string | undefined, generation?: AgentTextRequest, attemptId?: string) {
    check(value && typeof value.system === "string" && value.system.length <= 16000 && typeof value.user === "string" && value.user.length <= 48000, "实际调用请求缺失或超限");
    check(value.designLayoutProtocol === b!.layoutProtocol, "实际调用对象协议版本与冻结binding不同");
    if (b!.layoutProtocol === 2) check(value.enableThinking === false && value.ollamaNumPredict === (review ? 4096 : 8192) && value.ollamaHeaderTimeoutMs === 180000, "新对象调用推理/token/等待上限与原实际请求不符");
    const input = JSON.parse(value.user) as Record<string, unknown>, scope = input.scope as Record<string, unknown>;
    check(plain(input) && plain(scope) && scope.runId === run.id && scope.boardId === run.boardId && scope.taskId === task!.id && scope.nodeId === task!.nodeId && Number.isInteger(scope.revision) && Number(scope.revision) >= 1 && Number(scope.revision) <= run.revision, "实际调用scope或revision错误");
    check(same(input.designContract, expectedCore), "实际调用的设计core与冻结来源不同");
    if (!review) {
      if (input.designVariantRework !== undefined) { const own = validateAgentDesignVariantScope(input.designVariantRework, run, b!); check(own.revision <= Number(scope.revision), "实际调用使用未来单比例范围"); }
      if (b!.variantRework && Number(scope.revision) >= b!.variantRework.revision) check(same(input.designVariantRework, b!.variantRework), "本轮实际调用缺少原冻结单比例范围或被替换");
    }
    const designReferences = agentDesignProfessionalReferencesForTask(run, task!);
    check(designReferences === undefined ? !Object.prototype.hasOwnProperty.call(input, "professionalDesignSkillReferences") : same(input.professionalDesignSkillReferences, designReferences), "实际生成/审核设计专业参考与冻结来源不同");
    if (Object.prototype.hasOwnProperty.call(input, "unverifiedDesignCandidate")) {
      check(!review && b!.layoutProtocol === 2 && attemptId, "失败旧候选来源只属于新v2生成请求，不能扩大review证据");
      const source = agentDesignFailedCandidateSource(run, task!, expectedCore, ports.expectedReferences(run, task!), ports.parseJsonLoose, attemptId);
      check(source && same(input.unverifiedDesignCandidate, source), "失败旧候选来源不属于紧邻的own failed原请求/原包");
    }
    const frozen = value.contractSnapshot, genInput = generation ? JSON.parse(generation.user) as Record<string, unknown> : undefined;
    const ownInstruction = review ? generation?.contractSnapshot?.instruction ?? genInput?.currentContract : frozen?.instruction ?? input.currentContract;
    instruction(ownInstruction, b!);
    if (frozen) check(frozen.kind === "text" && frozen.instruction === ownInstruction && !frozen.repair, "调用冻结正文合同不同");
    if (review) {
      check(typeof candidate === "string" && input.candidateText === candidate, "审核不属于本次真实候选");
      const source = generation?.contractSnapshot;
      const lean = source ? Object.fromEntries(Object.entries(source).filter(([k]) => k !== "skillScope")) : { kind: "text", instruction: ownInstruction };
      check(same(input.currentContract, lean), "审核实际原合同不同");
      check(b!.layoutProtocol !== 2 || Object.prototype.hasOwnProperty.call(input, "designReviewSource"), "新对象审核缺少真实本attempt来源");
      if (Object.prototype.hasOwnProperty.call(input, "designReviewSource")) {
        check(attemptId, "审核来源缺少原attempt");
        assertAgentDesignReviewSource(run, task!.id, attemptId, candidate!, input.designReviewSource, ports);
      }
    } else {
      check(value.outputKind === "text" && !value.repairBase && input.outputType === "text" && input.currentContract === ownInstruction, "生成交付种类、指令或协议错误");
      const references = ports.expectedReferences(run, task!), sounds = run.contentPolicy?.environmentSound?.allowed;
      check(Array.isArray(references) && new Set(references).size === references.length, "预期真实引用不唯一");
      const schema = b!.layoutProtocol === 2 ? agentDesignObjectGenerationSchema(b!.contract, b!.fonts, references, sounds) : ports.generationSchema(references, sounds);
      check(same(value.requiredAssetIds, references) && same(value.environmentSoundAllowed, sounds) && same(value.jsonSchema, schema) && same(input.outputSchema, schema), "生成真实引用或实际Schema被替换/删减");
    }
  }
  for (const a of task.attempts) {
    if (a.status !== "blocked" || a.request) request(a.request, false, undefined, undefined, a.id);
    if (a.modelResponseText !== undefined) check(typeof a.modelResponseText === "string" && a.modelResponseText.length <= 60000, "原始回包超限");
    if (a.status === "done") check(a.request && typeof a.modelResponseText === "string" && typeof a.textOutput === "string" && ports.renderCandidate(a.request, ports.parseJsonLoose(a.modelResponseText)) === a.textOutput, "完成回包无法按自己原请求重建正文");
    check(a.contentReviews === undefined || Array.isArray(a.contentReviews) && a.contentReviews.length <= 100, "审核数量无效");
    for (const v of a.contentReviews ?? []) request(v.request, true, a.textOutput, a.request, a.id);
  }
  const ids = new Set<string>(), versions = new Set<string>(), partAssets = new Set<string>(), partPaths = new Set<string>();
  for (const d of b.deliveries) {
    fields(d, ["id", "variantId", "version", "createdAt", "attemptId", "attemptSignature", "rawSHA256", "spec", "status", "anchorNodeId", "outputNodeId", "jobId", "groupId", "parts", "job", "renderSignature", "checks", "boardFingerprint", "parentDeliveryId", "error"], "交付");
    id(d.id, "交付"); check(!ids.has(d.id), "交付ID重复"); ids.add(d.id);
    const variant = b.contract.variants.find(v => v.id === d.variantId), a = attempts.get(d.attemptId);
    integer(d.version, 1, 64, "交付版号"); integer(d.createdAt, 1, Number.MAX_SAFE_INTEGER, "交付时间");
    check(variant && !versions.has(`${d.variantId}:${d.version}`) && ["pending", "current", "historical", "needs_review"].includes(d.status), "交付版号/尺寸/状态错误"); versions.add(`${d.variantId}:${d.version}`);
    check(d.jobId === `design_${d.id}` && d.anchorNodeId === `${d.jobId}_source` && d.outputNodeId === `${d.jobId}_output` && d.groupId === `${d.jobId}_${d.variantId}_group`, "交付独立节点身份错误");
    check(a?.status === "done" && a.request && typeof a.modelResponseText === "string" && a.signature === d.attemptSignature && SHA.test(d.rawSHA256), "交付不属于原完成attempt或签名错误");
    const raw = ports.parseJsonLoose(a.modelResponseText) as { content?: unknown };
    check(raw && (b.layoutProtocol === 2 ? plain(raw.content) : typeof raw.content === "string" && raw.content.length <= 12000), "交付没有本版本真实布局原包");
    const actualSpec = b.layoutProtocol === 2 ? readAgentDesignModelSpec(a.request, raw.content, expectedCore) : ports.validateSpec(JSON.parse(raw.content as string), b.contract); check(same(d.spec, actualSpec), "交付布局与原始回包不同");
    for (const v of actualSpec.variants) for (const e of v.elements) if (e.type === "text") check(b.fonts.some(f => f.postScriptName === e.fontPostScriptName), "原包引用了未冻结字体");
    check(Array.isArray(d.parts) && d.parts.length <= 34, "分件数量无效"); const keys = new Set<string>();
    for (const p of d.parts) {
      fields(p, ["key", "assetId", "path", "sha256"], "分件"); id(p.key, "分件", 160); id(p.assetId, "资产"); localPath(p.path);
      check(!keys.has(p.key) && !partAssets.has(p.assetId) && !partPaths.has(p.path) && !b.sources.some(s => s.path === p.path) && SHA.test(p.sha256), "分件标识/文件冲突或SHA无效");
      keys.add(p.key); partAssets.add(p.assetId); partPaths.add(p.path);
    }
    if (d.error !== undefined) text(d.error, 500, "交付错误");
    if (d.boardFingerprint !== undefined) check(/^[0-9a-f]{1,16}:\d{1,9}$/.test(d.boardFingerprint), "画布指纹无效");
    if (d.job) validateJob(d, actualSpec, b);
    else check(d.status === "pending" || d.status === "needs_review", "已采用交付缺少完整job");
    if (d.status === "current" || d.status === "historical") check(d.boardFingerprint, "已采用交付缺少画布版本证明");
  }
  for (const d of b.deliveries) if (d.parentDeliveryId !== undefined) {
    const parent = b.deliveries.find(p => p.id === d.parentDeliveryId);
    check(parent && parent.variantId === d.variantId && parent.version < d.version, "交付父版本跨尺寸、倒置或不存在");
  }
  const activeIds = new Set<string>();
  for (const [variant, pointer] of Object.entries(b.current)) {
    id(variant, "current尺寸"); const d = b.deliveries.find(d => d.id === pointer);
    check(b.contract.variants.some(v => v.id === variant) && d && d.variantId === variant && d.status === "current" && !activeIds.has(pointer), "current不指向自身尺寸已采用交付"); activeIds.add(pointer);
  }
  check(b.deliveries.every(d => d.status !== "current" || activeIds.has(d.id)), "孤立current交付");
  if (activeIds.size) {
    check(b.acceptedSpec, "已采用交付缺少布局基线"); ports.validateSpec(b.acceptedSpec, b.contract);
    for (const d of b.deliveries.filter(d => activeIds.has(d.id))) check(same(b.acceptedSpec.variants.find(v => v.id === d.variantId), d.spec.variants.find(v => v.id === d.variantId)), "已采用布局基线与当前交付不符");
  } else check(b.acceptedSpec === undefined, "无已采用交付却有acceptedSpec");
}

function validateJob(d: AgentDesignDelivery, spec: OriginalPosterSpec, b: AgentDesignBinding) {
  const job = d.job!, v = spec.variants.find(v => v.id === d.variantId)!;
  check(job.schemaVersion === 1 && job.boardId === b.boardId && job.sourceNodeId === d.anchorNodeId && job.id === `${d.jobId}_${d.variantId}` && job.outputSize?.width === v.width && job.outputSize.height === v.height && ["review_result", "completed"].includes(job.stage), "草稿归属/尺寸/阶段错误");
  check(Array.isArray(job.layers) && job.layers.length === v.elements.length && new Set(job.layers.map(l => l.id)).size === job.layers.length && Array.isArray(job.texts) && job.texts.length === spec.requiredCopy.length, "草稿图层/文字数量不符");
  text(job.sourceSrc, 60000, "持久背景引用"); text(job.previewSrc, 60000, "持久成品引用"); check(!/^(?:data:|blob:)/.test(job.sourceSrc) && !/^(?:data:|blob:)/.test(job.previewSrc!), "草稿仍含临时媒体");
  const expected = ["background", "output", ...job.layers.filter(l => l.role !== "background").map(l => `layer_${l.id}`)];
  check(d.parts.length === expected.length && d.parts.every(p => expected.includes(p.key)) && d.parts.find(p => p.key === "background")?.sha256 === job.sourceHash, "完整job分件缺失或背景SHA不同");
  for (const e of v.elements) {
    const layer = job.layers.find(l => l.id === e.id); check(layer && layer.visible && typeof layer.src === "string" && !/^(?:data:|blob:)/.test(layer.src), "草稿图层缺失、隐藏或未持久化");
    if (e.type === "background") check(layer.role === "background" && layer.src === job.sourceSrc, "草稿背景错误");
    else if (e.type === "image") check(layer.role === (spec.sourceAssets.find(a => a.id === e.assetId)!.role === "logo" ? "logo" : "decoration") && layer.sourceHash === b.sources.find(s => s.id === e.assetId)!.sha256, "草稿图片来源不同");
    else {
      const value = job.texts.find(t => t.id === e.id), copy = spec.requiredCopy.find(c => c.id === e.copyId)!;
      check(layer.role === "text" && layer.textId === e.id && value && value.confirmedText === copy.text && value.rawText === copy.text && value.confirmed && value.fontConfirmed && value.mode === "editable" && value.fontPostScriptName === e.fontPostScriptName && value.fontSizePx === e.fontSizePx && value.lineHeightPx === e.lineHeightPx, "草稿文字或字体偏离原文合同");
    }
  }
  check(typeof d.renderSignature === "string" && SHA.test(d.renderSignature) && Array.isArray(d.checks) && d.checks.length > 0 && d.checks.length <= 512 && d.checks.every(c => c.passed === true && typeof c.rule === "string" && c.rule.length <= 100 && typeof c.evidence === "string" && c.evidence.length <= 4000), "草稿缺少真实渲染签名或检查");
}
