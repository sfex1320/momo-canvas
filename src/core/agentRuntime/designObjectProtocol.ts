import type { AgentRuntimeRun, AgentRuntimeTask, AgentTextRequest, OriginalPosterContract, OriginalPosterSpec, PosterFont } from "../types";
import { validateOriginalPosterContract, validateOriginalPosterSpec } from "../poster/originalPosterSchema";
import { assertAgentDesignVariantOutput } from "./designVariantRework";

/** 只用于新显式binding；缺省仍是原有content字符串协议，不迁移旧账本。 */
export const AGENT_DESIGN_OBJECT_PROTOCOL = 2 as const;
export type AgentDesignObjectRequest = Pick<AgentTextRequest, "outputKind" | "repairBase" | "contractSnapshot"> & { user?: string; designLayoutProtocol?: 2 };
export type AgentDesignObjectCore = { contract: OriginalPosterContract; fonts: PosterFont[]; layoutProtocol?: 2 };
function check(ok: unknown, why: string): asserts ok { if (!ok) throw Error(`设计对象协议无效：${why}`); }
function plain(v: unknown): v is Record<string, unknown> { return !!v && typeof v === "object" && !Array.isArray(v) && [Object.prototype, null].includes(Object.getPrototypeOf(v)); }
function ordered(v: unknown): unknown { return Array.isArray(v) ? v.map(ordered) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, ordered(x)])) : v; }
const same = (a: unknown, b: unknown) => JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));
function fontNames(fonts: readonly PosterFont[]): string[] {
  check(Array.isArray(fonts) && fonts.length > 0 && fonts.length <= 12, "冻结字体清单为空或超限");
  const names = fonts.map(f => { check(plain(f) && typeof f.postScriptName === "string" && !!f.postScriptName.trim() && f.postScriptName.length <= 160 && !/["\\\u0000-\u001f]/u.test(f.postScriptName), "字体标识无效"); return f.postScriptName; });
  check(new Set(names).size === names.length, "字体标识重复"); return names;
}
function coreFromRequest(request: AgentDesignObjectRequest, expectedCore?: unknown) {
  check(request.outputKind === "text" && !request.repairBase && !request.contractSnapshot?.repair, "必须是完整text原请求，不能混用字段patch");
  check(typeof request.user === "string" && request.user.length <= 48000, "缺少有界原请求");
  const input: unknown = JSON.parse(request.user);
  check(plain(input) && plain(input.designContract), "原请求没有设计冻结core");
  const core = input.designContract;
  check(expectedCore === undefined || same(core, expectedCore), "与调用方原冻结core不符");
  check((request.designLayoutProtocol === undefined && core.layoutProtocol === undefined) || (request.designLayoutProtocol === 2 && core.layoutProtocol === 2), "request与冻结binding协议版本不符");
  const contract = validateOriginalPosterContract(core.contract), fonts = fontNames(core.fonts as PosterFont[]);
  return { core, contract, fonts };
}

/** 沿原Schema已使用的anyOf；type.const互斥。oneOf仅供标准对照，未声称本机后端已验证。无prefixItems/$ref或隐式几何修补。 */
export function agentDesignObjectGenerationSchema(contract: OriginalPosterContract, fonts: readonly PosterFont[], references: readonly string[], sounds?: readonly string[], union: "anyOf" | "oneOf" = "anyOf"): Record<string, unknown> {
  const c = validateOriginalPosterContract(contract), names = fontNames(fonts);
  check(c.variants.length === 4 && ["anyOf", "oneOf"].includes(union), "必须明确四尺寸与可用联合模式");
  check(Array.isArray(references) && references.length <= 32 && references.every(s => typeof s === "string" && !!s.trim() && s.length <= 200) && new Set(references).size === references.length && c.sourceAssets.every(a => references.includes(a.id)), "真实引用缺少设计来源/重复/超限");
  check(sounds === undefined || Array.isArray(sounds) && sounds.length <= 24 && sounds.every(s => typeof s === "string" && !!s.trim() && s.length <= 200) && new Set(sounds).size === sounds.length, "原声音白名单无效");
  const object = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
  const id = { type: "string", minLength: 1, maxLength: 100, pattern: "^[A-Za-z0-9_-]{1,100}$" }, color = { type: "string", pattern: "^#[A-Fa-f0-9]{6}$" };
  const minimumFont = Math.min(...c.requiredCopy.map(x => x.minFontSizePx)), count = 1 + c.sourceAssets.length + c.requiredCopy.length;
  const variants = c.variants.map(v => {
    const geometry = { x: { type: "integer", minimum: v.safePx, maximum: v.width - v.safePx - 1 }, y: { type: "integer", minimum: v.safePx, maximum: v.height - v.safePx - 1 }, width: { type: "integer", minimum: 1, maximum: v.width - 2 * v.safePx }, height: { type: "integer", minimum: 1, maximum: v.height - 2 * v.safePx } };
    const elements = [object({ id, type: { const: "background" }, color }), object({ id, type: { const: "image" }, assetId: { enum: c.sourceAssets.map(a => a.id) }, fit: { const: "contain" }, ...geometry }), object({ id, type: { const: "text" }, copyId: { enum: c.requiredCopy.map(x => x.id) }, fontPostScriptName: { enum: names }, fontSizePx: { type: "number", minimum: minimumFont, maximum: 512 }, minFontSizePx: { type: "number", minimum: minimumFont, maximum: 512 }, lineHeightPx: { type: "number", minimum: minimumFont, maximum: 1024 }, color, ...geometry })];
    return object({ id: { const: v.id }, width: { const: v.width }, height: { const: v.height }, safePx: { const: v.safePx }, bleedPx: { const: 0 }, elements: { type: "array", minItems: count, maxItems: count, description: "首层background，其后每个真实源image各一次，最后每条必备copy的text各一次；顺序/唯一/字号及x+width和y+height另由本地严格校验", items: { [union]: elements } } });
  });
  const spec = object({ schemaVersion: { const: c.schemaVersion }, fixture: { const: c.fixture }, ...(c.fixture ? { fixtureLabel: { const: c.fixtureLabel } } : {}), requiredCopy: { const: structuredClone(c.requiredCopy) }, sourceAssets: { const: structuredClone(c.sourceAssets) }, variants: { type: "array", minItems: 4, maxItems: 4, description: "保持冻结合同四尺寸原顺序，每个id恰好一次", items: { [union]: variants } } });
  return object({ artifact: { const: "text" }, content: spec, references: { const: [...references] }, environmentSoundSources: { type: "array", maxItems: sounds?.length ?? 24, items: sounds?.length ? { type: "string", enum: [...sounds] } : { type: "string", minLength: 1, maxLength: 200 } } });
}

/** content始终按原request显式版本解码；不尝试修复/截掉旧坏JSON。expectedCore须来自当前归属binding，调用方仍保留原scope/signature校验。 */
export function readAgentDesignModelSpec(request: AgentDesignObjectRequest, content: unknown, expectedCore?: unknown): OriginalPosterSpec {
  const { contract, fonts } = coreFromRequest(request, expectedCore);
  let value: unknown;
  if (request.designLayoutProtocol === 2) { check(plain(content), "v2 content须为原生对象，不能再返回转义字符串"); value = content; }
  else { check(typeof content === "string" && content.length <= 12000, "旧content须保留原字符串协议"); value = JSON.parse(content); }
  const spec = validateOriginalPosterSpec(value, contract);
  check(spec.variants.every(v => v.elements.every(e => e.type !== "text" || fonts.includes(e.fontPostScriptName))), "原对象使用未冻结字体");
  assertAgentDesignVariantOutput(JSON.parse(request.user!).designVariantRework, spec);
  return spec;
}

/** 仅新flag改变展示转换；旧无flag完全走原read(string)，不解释/回填旧历史。严格失败仍沿原runner knownContentFailure保留真实raw。 */
export function agentDesignObjectDisplayContent(request: AgentDesignObjectRequest, content: unknown): unknown {
  if (request.designLayoutProtocol === undefined) return content;
  check(request.designLayoutProtocol === 2, "未知对象协议版本");
  const display = JSON.stringify(readAgentDesignModelSpec(request, content));
  check(display.length <= 12000, "原对象确定展示超过12000字，未截断/采用"); return display;
}

/** 新binding在准备时显式选2，才构造新请求；不能用它升级旧binding/旧原请求。 */
export function withAgentDesignObjectRequest(request: AgentTextRequest, expectedCore: AgentDesignObjectCore): AgentTextRequest & { designLayoutProtocol?: 2 } {
  const current = request as AgentTextRequest & { designLayoutProtocol?: 2 };
  if (expectedCore.layoutProtocol === undefined) { check(current.designLayoutProtocol === undefined, "不能把新flag强挂到旧binding"); return request; }
  check(expectedCore.layoutProtocol === 2, "未知冻结binding协议");
  const next = { ...current, designLayoutProtocol: 2 as const }, resolved = coreFromRequest(next, expectedCore), input = JSON.parse(request.user) as Record<string, unknown>;
  const schema = agentDesignObjectGenerationSchema(resolved.contract, expectedCore.fonts, request.requiredAssetIds ?? [], request.environmentSoundAllowed);
  const user = JSON.stringify({ ...input, outputSchema: schema }), system = request.system + "\n本设计binding显式使用layoutProtocol=2：content必须是原生JSON对象OriginalPosterSpec，不能把它JSON.stringify成字符串，不能给代码围栏、解释或额外字段。严格照outputSchema保留原合同/真实来源/四尺寸/bleedPx:0与字体枚举；程序只为展示确定序列化真实对象，不替你补稿。";
  check(user.length <= 48000 && system.length <= 16000, "完整对象协议请求超限，未截断硬要求");
  return { ...next, user, system, jsonSchema: schema, enableThinking: false, ollamaNumPredict: 8192, ollamaHeaderTimeoutMs: 180000 };
}

/** 仅为后续生成展示失败原JSON值；不是正文、通过凭证或渲染候选。原始字节仍逐attempt保留，不在此补稿。 */
export type AgentDesignFailedCandidateSource = { schemaVersion: 1; validation: "failed-unverified"; sourceAttemptId: string; sourceSignature: string; sourceRevision: number; rawCharacters: number; rawResponse?: Record<string, unknown>; omittedReason?: string };
/** beforeAttemptId只供records核本次请求之前紧邻的own attempt；生成时缺省取当前最新。旧无字段请求不追填。 */
export function agentDesignFailedCandidateSource(run: AgentRuntimeRun, task: AgentRuntimeTask, expectedCore: AgentDesignObjectCore | undefined, expectedReferences: string[], parse: (text: string) => unknown, beforeAttemptId?: string): AgentDesignFailedCandidateSource | undefined {
  const binding = run.designBinding;
  if (!binding || binding.layoutProtocol !== 2 || binding.taskId !== task.id || task.textContract?.kind !== "text" || task.textContract.repair) return;
  const owned = run.tasks.filter(t => t.id === task.id);
  check(owned.length === 1 && task.kind === "llmText" && task.data.op === "custom" && task.nodeId === owned[0].nodeId && task.nodeId === binding.nodeId && task.nodeId === run.id + "_" + task.id && binding.runId === run.id && binding.boardId === run.boardId && expectedCore?.layoutProtocol === 2, "失败源task/node/run/board归属不符");
  const attempts = owned[0].attempts, index = beforeAttemptId === undefined ? attempts.length : attempts.findIndex(a => a.id === beforeAttemptId);
  check(index >= 0, "当前请求不属于原任务attempt");
  const source = attempts[index - 1];
  if (!source || source.status !== "failed" || source.textOutput !== undefined || source.request?.repairBase || source.request?.contractSnapshot?.repair || typeof source.modelResponseText !== "string" || !source.modelResponseText.length) return;
  check(attempts.filter(a => a.id === source.id).length === 1 && source.id !== beforeAttemptId && typeof source.signature === "string" && source.signature.length > 0 && source.signature.length <= 512 && Number.isFinite(source.finishedAt) && Number(source.finishedAt) >= source.startedAt && source.modelResponseText.length <= 60000, "失败源身份/终态/长度无效");
  const request = source.request;
  check(request?.designLayoutProtocol === 2 && request.outputKind === "text" && request.contractSnapshot?.kind === "text", "失败源缺本版本完整原请求");
  coreFromRequest(request, expectedCore);
  const input: unknown = JSON.parse(request.user);
  check(plain(input) && plain(input.scope), "失败源缺原scope"); const scope = input.scope;
  check(scope.runId === run.id && scope.boardId === run.boardId && scope.taskId === task.id && scope.nodeId === task.nodeId && Number.isInteger(scope.revision) && Number(scope.revision) >= 1 && Number(scope.revision) <= run.revision, "失败源原请求scope/revision不符");
  const ownInstruction = request.contractSnapshot.instruction;
  check(input.outputType === "text" && input.currentContract === ownInstruction && typeof ownInstruction === "string" && (ownInstruction === binding.instruction || ["\n修改：", "\n本轮局部修改（优先于原要求中的冲突部分）："].some(marker => ownInstruction.startsWith(binding.instruction + marker))), "失败源原合同指令不符");
  check(run.contentPolicy && input.originalRequirements === run.contentPolicy.source && plain(input.hardConstraints), "失败源原始硬约束不符");
  const { source: _source, ...hard } = run.contentPolicy;
  check(same(input.hardConstraints, hard), "失败源原始硬约束被扩大");
  const schema = agentDesignObjectGenerationSchema(expectedCore.contract, expectedCore.fonts, expectedReferences, run.contentPolicy.environmentSound?.allowed);
  check(same(request.requiredAssetIds, expectedReferences) && same(request.environmentSoundAllowed, run.contentPolicy.environmentSound?.allowed) && same(request.jsonSchema, schema) && same(input.outputSchema, schema) && request.enableThinking === false && request.ollamaNumPredict === 8192 && request.ollamaHeaderTimeoutMs === 180000, "失败源原Schema/引用/协议参数不符");
  const base = { schemaVersion: 1 as const, validation: "failed-unverified" as const, sourceAttemptId: source.id, sourceSignature: source.signature, sourceRevision: Number(scope.revision), rawCharacters: source.modelResponseText.length };
  if (source.modelResponseText.length > 16000) return { ...base, omittedReason: "原失败回包超过16000字符；未截断或当作完整布局提供，保留源attempt待核对" };
  let raw: unknown;
  try { raw = parse(source.modelResponseText); }
  catch { return { ...base, omittedReason: "原失败回包JSON无法解析；未修复或截断，也不改取更早候选，保留源attempt待核对" }; }
  if (!plain(raw) || raw.artifact !== "text" || !plain(raw.content) || Object.keys(raw).some(k => !["artifact", "content", "references", "environmentSoundSources"].includes(k))) return { ...base, omittedReason: "原失败回包不具备本版本完整text对象外壳；未补稿或冒认布局来源" };
  return { ...base, rawResponse: structuredClone(raw) };
}
