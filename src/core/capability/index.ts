/**
 * 能力注册表 + 执行信封（能力总线）
 *
 * 注册表是「MOMO 会做什么」的单一目录；执行信封保证每件事都按同一套
 * 顺序过闸：查找 → 校验 → 确认策略 → 预算 → 幂等 → 执行 → 完成验证。
 * 创作助手的 tool 动作、MCP 适配器（capability/mcp.ts）、导演台/画布
 * 的扣费路径共用这一个入口。
 *
 * 确认策略在信封里的落地：
 *  none / proposal / immediate —— 直接进执行（proposal 型的 run() 自己送审）；
 *  inline —— 调用方未带 confirmed 时返回 confirm 计划（带上预算闸的确认话术），
 *            由调用方（创作助手）走自己的确认卡，用户确认后带 confirmed 再进来。
 *
 * 幂等账本是内存版（会话级）：提供 idemKey 的能力（写/提案类）同键重复
 * 调用直接复用上次结果——「用户已确认」类重放的工程化解法。扣费类不加
 * idemKey：重跑是合法诉求，防重放由确认闸 + 预算 + 批量重入锁承担。
 */
import type { CallerCtx, CapabilityDef } from "./types";
import { budgetGate } from "./budget";
import { CapabilityPreconditionError } from "./precondition";
export { CapabilityPreconditionError } from "./precondition";

/* eslint-disable @typescript-eslint/no-explicit-any -- 注册表存异构定义，统一 any 收纳 */
const registry = new Map<string, CapabilityDef<any, any>>();

/** 泛型入口：从 validate 的返回类型推断 A，让 confirm/estimate/run 的 args 拿到真类型 */
export function registerCapability<A, R>(def: CapabilityDef<A, R>): void {
  registry.set(def.id, def as CapabilityDef<any, any>);
}

export function unregisterCapability(id: string): void {
  registry.delete(id);
}

export function getCapability(id: string): CapabilityDef<any, any> | undefined {
  return registry.get(id);
}

export function listCapabilities(): CapabilityDef<any, any>[] {
  return [...registry.values()];
}

/**
 * Agent 的 tool 动作目录：只读 + 提案型写入 + 显式放行的扣费类。
 * read/提案对模型安全（提案须用户审核）；spend 默认不进目录——生成走
 * image/video 动作各自的确认闸，显式声明 agentSpendAllowed 的例外
 * （导演台批量生成 / ComfyUI 模板运行）由信封强制内联确认 + 预算。
 */
export function agentToolCatalog(): CapabilityDef<any, any>[] {
  return listCapabilities().filter(
    (c) => c.agentCallable !== false && (c.risk !== "spend" || c.agentSpendAllowed === true),
  );
}

/** 总控发现目录：沿用助手可调用范围；元数据不授予执行权限，付费能力不得因声明误入。 */
export function agentGoalToolCatalog(): CapabilityDef<any, any>[] {
  return agentToolCatalog().filter(c => !c.localHost && (c.risk === "read" || c.meta?.goalCallable === true)
    && (c.risk !== "spend" || c.meta?.costClass === "free-local"));
}

export type ExecOutcome =
  | { kind: "done"; text: string; data?: unknown }
  /** 需要用户确认：prompt 已含预估话术，确认后带 confirmed 重进 */
  | { kind: "confirm"; prompt: string }
  /** 被闸门拦截（预算/策略），不是执行失败 */
  | { kind: "blocked"; reason: string }
  | { kind: "error"; error: string; phase?: "validate" | "precondition" };

/** 内存幂等账本：idemKey → 上次结果（会话级，重启自然清空） */
const idemLedger = new Map<string, { ok: boolean; text?: string; data?: unknown; error?: string }>();

/**
 * 执行一个能力（完整信封）。
 * opts.confirmed=true 表示 inline 确认已经过用户之手（创作助手确认卡）。
 */
export async function executeCapability(
  id: string,
  rawArgs: unknown,
  ctx: CallerCtx,
  opts?: { confirmed?: boolean },
): Promise<ExecOutcome> {
  ctx.signal?.throwIfAborted();
  const def = getCapability(id);
  if (!def) return { kind: "error", phase: "validate", error: `未知能力：${id}。可用能力见 tool 目录，不要虚构能力名。` };
  if (def.localHost && ctx.channel !== "assistant") return { kind: "blocked", reason: "请在创作助手确认后使用本机工具。" };
  let args: unknown;
  try {
    args = def.validate(rawArgs);
  } catch (e) {
    return { kind: "error", phase: "validate", error: `参数不合法：${(e as Error).message}` };
  }
  // 扣费类：统一预算闸（block 直接拦；confirm 阈值并入确认话术）
  let gateNote = "";
  if (def.risk === "spend" && def.estimate) {
    const est = def.estimate(args, ctx);
    if (est) {
      const gate = budgetGate(est.cost, est.label, { billing: est.billing });
      if (gate.block) return { kind: "blocked", reason: gate.block };
      if (gate.confirm) gateNote = `\n${gate.confirm}`;
    }
  }
  const policy = def.confirm(ctx.channel, args, ctx);
  // inline 确认：没带 confirmed 就先把方案（含预算话术）递出去问用户
  if (policy.type === "inline" && !opts?.confirmed) {
    return { kind: "confirm", prompt: `${policy.prompt}${gateNote}` };
  }
  // 幂等：同键重复调用直接复用（「用户已确认」的重放不重复执行）
  const rawKey = def.idemKey?.(args, ctx);
  const key = rawKey ? `${id}:${ctx.projectId ?? ""}:${rawKey}` : undefined;
  if (key) {
    const prev = idemLedger.get(key);
    if (prev) {
      return prev.ok
        ? { kind: "done", text: `${prev.text}（与刚才的操作完全相同，直接沿用上次结果）`, data: prev.data }
        : { kind: "error", error: prev.error ?? "上次执行失败" };
    }
  }
  let result;
  try {
    ctx.signal?.throwIfAborted();
    result = await def.run(args, ctx);
    ctx.signal?.throwIfAborted();
  } catch (e) {
    const error = (e as Error).message || String(e);
    if (ctx.signal?.aborted) throw ctx.signal.reason;
    if (e instanceof CapabilityPreconditionError) return { kind: "error", phase: "precondition", error };
    return { kind: "error", error };
  }
  const problems = def.verify?.(result, args) ?? [];
  if (problems.length) {
    const error = `完成验证未通过：${problems.join("；")}`;

    return { kind: "error", error };
  }
  if (key) idemLedger.set(key, { ok: true, text: result.text, data: result.data });
  return { kind: "done", text: result.text, data: result.data };
}

/** 给 Agent 系统提示的工具目录段（无能力时返回空串，不占提示词） */
export function agentToolHint(allowIds?: readonly string[], calledIds: readonly string[] = []): string {
  const caps = agentToolCatalog();
  if (!caps.length) return "";
  const lines = caps
    .map((c) => {
      const called = calledIds.includes(c.id);
      if (allowIds && !allowIds.includes(c.id) && !called) {
        // MCP 的前缀是服务器名而非用途；只取描述首句，保证每项一行。
        const first = c.description.replace(/^\[MCP:[^\]]*\]\s*/u, "").split(/[。；;！？!?\r\n]|\.(?=\s|$)/u)[0].trim();
        const short = c.brief?.split(/[\r\n\u2028\u2029]/u)[0].trim();
        const brief = Array.from(short || first || c.title.replace(/\s+/gu, " ").trim() || "工具").slice(0, short ? 16 : 8).join("");
        return `${c.id}：${brief}`;
      }
      const params = Object.keys(c.inputSchema.properties);
      const spendNote = c.risk === "spend" ? "【扣费/占卡，沿通道确认】" : "";
      const schema = called ? `（参数格式：${JSON.stringify(c.inputSchema)}）` : "";
      return `- ${c.id}：${spendNote}${c.description}${called ? schema : params.length ? `（参数：${params.join("、")}）` : "（无参数）"}`;
    })
    .join("\n");
  if (allowIds) return `\n\n【工作区能力——tool 动作】现状先查再答，不虚构；操作用tool。其他工具按id调用，下轮展示参数。\n可用能力：\n${lines}\n规则：只读结果下轮返回；canvas.propose_branches在计划卡应用，导演提示词在对话预览确认，其他导演提案在原工位审核；未执行不声称已改或生成。API扣费由程序按通道确认一次，Codex会员沿原规则直接执行；确认后直接执行，不重投。`;
  return `\n\n【工作区能力——tool 动作】工作区现状（导演台、画布、ComfyUI、待审提案）先查再答，不虚构；操作用tool发起：\n{"action":"tool","tool":"能力id","args":{}}\n可用能力：\n${lines}\n规则：只读结果下轮返回；canvas.propose_branches在创作助手计划卡应用，导演提示词在当前对话预览确认采用，其他导演提案在原工位审核；未执行不声称已改或生成。扣费由程序按通道确认一次，Codex会员沿原规则直接执行；确认后直接执行，不重投。`;
}

/* 注册时机说明：本模块必须保持无环（只依赖 types/budget/precondition）。内置能力的注册由
 * builtin.ts 顶层完成，其副作用导入放在消费方 agentEngine（应用加载它时必然
 * 先于任何 tool 调用）。**不要在本文件 import builtin**——静态导入会被提升到
 * 本模块求值之前执行，builtin 的顶层 registerCapability 将撞上 `const registry`
 * 的 TDZ（ReferenceError: Cannot access 'registry' before initialization，白屏）。 */

