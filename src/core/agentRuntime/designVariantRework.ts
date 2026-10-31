import type { AgentDesignBinding, AgentRuntimeRun, OriginalPosterSpec } from "../types";
import { validateOriginalPosterSpec } from "../poster/originalPosterSchema";
import { agentFingerprint } from "./fingerprint";

type Scope = NonNullable<AgentDesignBinding["variantRework"]>;
function check(ok: unknown, message: string): asserts ok { if (!ok) throw Error(message); }

/** 本地从实际current生成基底；模型只能选择比例ID，不能提供基底或已批准声明。 */
export function createAgentDesignVariantRework(run: AgentRuntimeRun, taskId: string, variantId: string): Scope {
  const b = run.designBinding;
  check(b?.phase === "ready" && b.taskId === taskId && b.runId === run.id && b.boardId === run.boardId && b.acceptedSpec, "单比例返工需要原设计的实际已交付基底");
  const base = validateOriginalPosterSpec(b.acceptedSpec, b.contract);
  check(base.variants.some(v => v.id === variantId), "返工比例不属于原设计");
  check(base.variants.every(v => b.deliveries.some(d => d.id === b.current[v.id] && d.variantId === v.id && d.status === "current" && agentFingerprint(d.spec.variants.find(x => x.id === v.id)) === agentFingerprint(v))), "四份current与实际已采用基底不符，未用任意候选冒充原稿");
  return { revision: run.revision + 1, variantId, base: structuredClone(base), current: structuredClone(b.current) };
}

/** 持久化及历史请求共用：基底必须来自本run真实交付，历史父版不要求仍是current。 */
export function validateAgentDesignVariantScope(value: unknown, run: AgentRuntimeRun, binding: AgentDesignBinding): Scope {
  const s = value as Scope;
  check(s && typeof s === "object" && !Array.isArray(s) && [Object.prototype, null].includes(Object.getPrototypeOf(s)) && Object.keys(s).length === 4 && Object.keys(s).every(k => ["revision", "variantId", "base", "current"].includes(k)), "单比例冻结记录含未知字段或原型");
  check(Number.isInteger(s.revision) && s.revision >= 1 && s.revision <= run.revision && binding.contract.variants.some(v => v.id === s.variantId) && s.current && typeof s.current === "object" && !Array.isArray(s.current) && Object.keys(s.current).length === 4, "单比例冻结版本或比例无效");
  const base = validateOriginalPosterSpec(s.base, binding.contract);
  check(base.variants.every(v => { const d = binding.deliveries.find(d => d.id === s.current[v.id]); return d && d.variantId === v.id && ["current", "historical"].includes(d.status) && agentFingerprint(d.spec.variants.find(old => old.id === v.id)) === agentFingerprint(v); }), "单比例基底缺少本任务真实父交付或逐字段不符");
  return structuredClone(s);
}

/** 新请求带上冻结基底；旧attempt仍按自己的原请求核验，不套当前版本。 */
export function assertAgentDesignVariantOutput(value: unknown, spec: OriginalPosterSpec): void {
  if (value === undefined) return;
  const s = value as Scope;
  check(s && typeof s === "object" && !Array.isArray(s) && Object.keys(s).every(k => ["revision", "variantId", "base", "current"].includes(k)) && Number.isInteger(s.revision) && s.revision >= 1 && typeof s.variantId === "string" && s.base?.variants?.length === 4 && s.current && Object.keys(s.current).length === 4, "单比例返工冻结范围无效");
  check(spec.variants.some(v => v.id === s.variantId) && s.base.variants.every(v => typeof s.current[v.id] === "string" && !!s.current[v.id]), "单比例返工缺少原current");
  check(spec.variants.filter(v => v.id !== s.variantId).every(v => agentFingerprint(v) === agentFingerprint(s.base.variants.find(old => old.id === v.id))), "单比例返工改变了其他三份设计，候选不通过");
  check(agentFingerprint(spec.variants.find(v => v.id === s.variantId)) !== agentFingerprint(s.base.variants.find(v => v.id === s.variantId)), "目标比例没有实际修改，不制造新版本");
}

/** 模型已完成、CPU交付尚缺时，原任务卡可零调用续做；不把旧current算本轮新版本。 */
export function agentDesignDeliveryPending(run: AgentRuntimeRun): boolean {
  const b = run.designBinding, task = b && run.tasks.find(t => t.id === b.taskId), last = task?.attempts[task.attempts.length - 1];
  if (run.status !== "succeeded" || b?.phase !== "ready" || task?.status !== "succeeded" || task.contentReviewPending || last?.status !== "done") return false;
  const targets = b.variantRework ? b.contract.variants.filter(v => v.id === b.variantRework!.variantId) : b.contract.variants;
  return targets.some(v => !b.deliveries.some(d => d.id === b.current[v.id] && d.variantId === v.id && d.attemptId === last.id && d.status === "current"));
}
