import type { AgentTextRepairSelector, AgentConversationDesignRequest } from "./types";
import { normalizeAgentConversationDesignRequest } from "./agentRuntime/designRequest";
/** Agent 纯文本动作协议的宽容归一化；保持无外部依赖，便于独立链路验证。 */

export type AgentAction =
  | { action: "workflow"; operation: "create" | "continue" | "rework" | "answer" | "post"; goal?: string; runId?: string; taskId?: string; questionId?: string; repair?: AgentTextRepairSelector; design?: AgentConversationDesignRequest; variantId?: string }
  | { action: "search"; query: string }
  | { action: "ask"; question: string; options?: string[] }
  | { action: "image" | "edit"; prompt: string; count?: number; aspect?: string; resolution?: string; useRefs?: boolean }
  | { action: "video"; prompt: string; useRefs?: boolean; duration?: string }
  | { action: "tool"; tool: string; args?: Record<string, unknown> }
  | { action: "reply"; text: string };

/** 只预览协议已明确的 reply 正文，动作参数与未完成的转义序列不显示到聊天气泡。 */
export function previewAgentReply(raw: string): string | undefined {
  const match = raw.match(/^\s*(?:```(?:json)?\s*)?\{\s*"action"\s*:\s*"reply"\s*,\s*"text"\s*:\s*"((?:[^"\\]|\\.)*)/);
  if (!match) return undefined;
  const text = match[1].replace(/\\(?:u[0-9a-fA-F]{0,3})?$/, "");
  try { return JSON.parse(`"${text}"`) as string; } catch { return undefined; }
}

/** 模型仅能选择已展示的原候选和精确content叶；指令/raw/授权均不从此对象取得。 */
export function normalizeAgentTextRepairSelector(value: unknown): AgentTextRepairSelector | null {
  if (!value || typeof value !== "object" || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return null;
  const v = value as Record<string, unknown>;
  if (Reflect.ownKeys(v).length !== 2 || Reflect.ownKeys(v).some(k => k !== "sourceAttemptId" && k !== "editableFields") || !Object.prototype.hasOwnProperty.call(v, "sourceAttemptId") || !Object.prototype.hasOwnProperty.call(v, "editableFields")) return null;
  if (typeof v.sourceAttemptId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(v.sourceAttemptId) || !Array.isArray(v.editableFields) || v.editableFields.length < 1 || v.editableFields.length > 8 || new Set(v.editableFields).size !== v.editableFields.length) return null;
  if ([...v.editableFields].some(p => typeof p !== "string" || p.length > 200 || !/^content(?:\.(?:0|[1-9]\d*)\.[^.\u0000-\u001f]{1,80}|\.[^.\u0000-\u001f]{1,80})?$/.test(p) || p.split(".").some(k => ["__proto__", "prototype", "constructor"].includes(k)))) return null;
  return { sourceAttemptId: v.sourceAttemptId, editableFields: [...v.editableFields] as string[] };
}

export function normalizeAgentAction(j: Record<string, unknown> | null): AgentAction | null {
  if (!j) return null;
  const useRefs = j.useRefs === true || j.useRefs === "true";
  const count = Number(j.count);
  const duration = Number(j.duration);
  const action = typeof j.action === "string" ? j.action : typeof j.name === "string" ? j.name : "";
  if (action === "workflow") {
    const operation = j.operation ?? "create";
    const hasDesign = Object.prototype.hasOwnProperty.call(j, "design"), design = hasDesign ? normalizeAgentConversationDesignRequest(j.design) : undefined;
    if (hasDesign && (operation !== "create" || !design || Reflect.ownKeys(j).some(k => !["action", "operation", "goal", "design"].includes(String(k))))) return null;
    const hasRepair = Reflect.ownKeys(j).includes("repair"), repair = hasRepair ? normalizeAgentTextRepairSelector(j.repair) : undefined;
    const hasVariant = Object.prototype.hasOwnProperty.call(j, "variantId");
    if (hasVariant && (operation !== "rework" || hasRepair || typeof j.variantId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(j.variantId) || ["__proto__", "prototype", "constructor"].includes(j.variantId) || Reflect.ownKeys(j).some(k => !["action", "operation", "runId", "taskId", "goal", "variantId"].includes(String(k))))) return null;
    if (hasRepair && (operation !== "rework" || !repair)) return null;
    if (hasRepair && (Object.getPrototypeOf(j) !== Object.prototype && Object.getPrototypeOf(j) !== null || Reflect.ownKeys(j).some(k => !["action", "operation", "runId", "taskId", "goal", "repair"].includes(String(k))))) return null;
    if (!["create", "continue", "rework", "answer", "post"].includes(String(operation))) return null;
    const id = (v: unknown, max: number) => typeof v === "string" && v.length <= max && /^[A-Za-z0-9_-]+$/.test(v);
    if (operation !== "create" && !id(j.runId, 128) || operation === "rework" && !id(j.taskId, 256)) return null;
    if (operation === "answer" && !id(j.questionId, 256)) return null;
    // 后期只定位原任务；来源声明、预算、路径和授权都不能从模型JSON取得。
    if (operation === "post") return Object.keys(j).every(k => ["action", "operation", "runId"].includes(k)) ? { action, operation, runId: j.runId as string } : null;
    if (j.goal !== undefined && (typeof j.goal !== "string" || j.goal.length > 12000)) return null;
    return { action, operation: operation as "create" | "continue" | "rework" | "answer", ...(hasVariant ? { variantId: j.variantId as string } : {}), ...(design ? { design } : {}), ...(repair ? { repair } : {}), ...(typeof j.goal === "string" ? { goal: j.goal } : {}), ...(typeof j.runId === "string" ? { runId: j.runId } : {}), ...(typeof j.taskId === "string" ? { taskId: j.taskId } : {}), ...(operation === "answer" ? { questionId: j.questionId as string } : {}) };
  }
  // MiniMax 等模型偶尔把内部工具名 web_search 连同专用标签当文本吐出；统一转成 MOMO 的 search 动作。
  const args = j.arguments && typeof j.arguments === "object" ? j.arguments as Record<string, unknown> : undefined;
  const query = typeof j.query === "string" ? j.query : typeof args?.query === "string" ? args.query : undefined;
  if ((action === "search" || action === "web_search") && query) return { action: "search", query };
  if (action === "ask" && typeof j.question === "string") {
    return {
      action: "ask",
      question: j.question,
      options: Array.isArray(j.options) ? j.options.filter((x): x is string => typeof x === "string").slice(0, 4) : [],
    };
  }
  if ((action === "image" || action === "edit") && typeof j.prompt === "string" && j.prompt.trim()) {
    return {
      action,
      prompt: j.prompt,
      count: Number.isFinite(count) && count > 0 ? count : undefined,
      aspect: typeof j.aspect === "string" ? j.aspect : undefined,
      resolution: typeof j.resolution === "string" ? j.resolution : undefined,
      useRefs,
    };
  }
  if (action === "video" && typeof j.prompt === "string" && j.prompt.trim()) {
    return { action: "video", prompt: j.prompt, useRefs, duration: Number.isFinite(duration) && duration > 0 ? String(duration) : undefined };
  }
  // tool 动作（能力层）：tool=能力 id；args 兼容模型常见的 arguments 写法
  const toolName = typeof j.tool === "string" ? j.tool : typeof j.name === "string" && j.name !== "tool" ? j.name : "";
  if ((action === "tool" || action === "use_tool") && toolName) {
    const toolArgs =
      j.args && typeof j.args === "object" ? (j.args as Record<string, unknown>)
      : j.arguments && typeof j.arguments === "object" ? (j.arguments as Record<string, unknown>)
      : {};
    return { action: "tool", tool: toolName, args: toolArgs };
  }
  if (action === "reply" && typeof j.text === "string") return { action: "reply", text: j.text };
  return null;
}

