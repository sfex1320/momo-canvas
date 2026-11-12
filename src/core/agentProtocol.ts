import type { AgentTextRepairSelector, AgentConversationDesignRequest } from "./types";
import { validateAgentConversationDesignRequest } from "./agentRuntime/designRequest";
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

export type AgentActionValidation = { value: AgentAction } | { issue: string };

/** 归一化与第一条失败原因共用同一套判定，不从自然语言猜补必填字段。 */
export function validateAgentAction(j: Record<string, unknown> | null): AgentActionValidation {
  if (!j) return { issue: "必须提供一个 JSON 动作对象" };
  const useRefs = j.useRefs === true || j.useRefs === "true";
  const count = Number(j.count);
  const duration = Number(j.duration);
  const action = typeof j.action === "string" ? j.action : typeof j.name === "string" ? j.name : "";
  if (action === "workflow") {
    const operation = j.operation ?? "create";
    const hasDesign = Object.prototype.hasOwnProperty.call(j, "design");
    const designResult = hasDesign ? validateAgentConversationDesignRequest(j.design) : undefined;
    if (hasDesign && operation !== "create") return { issue: "design 只允许用于 workflow 的 create 操作" };
    if (designResult && "issue" in designResult) return designResult;
    const design = designResult && "value" in designResult ? designResult.value : undefined;
    if (hasDesign && Reflect.ownKeys(j).some(k => !["action", "operation", "goal", "design"].includes(String(k)))) return { issue: "带 design 的 workflow 只允许 action、operation、goal、design 字段，请移除其他字段" };
    const hasRepair = Reflect.ownKeys(j).includes("repair"), repair = hasRepair ? normalizeAgentTextRepairSelector(j.repair) : undefined;
    const hasVariant = Object.prototype.hasOwnProperty.call(j, "variantId");
    if (hasVariant && operation !== "rework") return { issue: "variantId 只允许用于 workflow 的 rework 操作" };
    if (hasVariant && hasRepair) return { issue: "variantId 与 repair 不能同时提供" };
    if (hasVariant && (typeof j.variantId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(j.variantId) || ["__proto__", "prototype", "constructor"].includes(j.variantId))) return { issue: "variantId 必须是 1 至 100 位字母、数字、下划线或短横线组成的字符串，不能使用保留名称" };
    if (hasVariant && Reflect.ownKeys(j).some(k => !["action", "operation", "runId", "taskId", "goal", "variantId"].includes(String(k)))) return { issue: "带 variantId 的 workflow 只允许 action、operation、runId、taskId、goal、variantId 字段" };
    if (hasRepair && (operation !== "rework" || !repair)) return { issue: "repair 只允许用于 rework，且须包含合法的 sourceAttemptId 和 1 至 8 个不重复的 editableFields 正文路径" };
    if (hasRepair && (Object.getPrototypeOf(j) !== Object.prototype && Object.getPrototypeOf(j) !== null || Reflect.ownKeys(j).some(k => !["action", "operation", "runId", "taskId", "goal", "repair"].includes(String(k))))) return { issue: "带 repair 的 workflow 必须是普通对象，且只允许 action、operation、runId、taskId、goal、repair 字段" };
    if (!["create", "continue", "rework", "answer", "post"].includes(String(operation))) return { issue: "workflow.operation 必须为 create、continue、rework、answer 或 post" };
    const id = (v: unknown, max: number) => typeof v === "string" && v.length <= max && /^[A-Za-z0-9_-]+$/.test(v);
    if (operation !== "create" && !id(j.runId, 128)) return { issue: "workflow.runId 为必填字符串，须为 1 至 128 位字母、数字、下划线或短横线组成的真实任务 ID" };
    if (operation === "rework" && !id(j.taskId, 256)) return { issue: "workflow.taskId 为 rework 的必填字符串，须为 1 至 256 位字母、数字、下划线或短横线组成的真实步骤 ID" };
    if (operation === "answer" && !id(j.questionId, 256)) return { issue: "workflow.questionId 为 answer 的必填字符串，须为 1 至 256 位字母、数字、下划线或短横线组成的真实问题 ID" };
    // 后期只定位原任务；来源声明、预算、路径和授权都不能从模型JSON取得。
    if (operation === "post") return Object.keys(j).every(k => ["action", "operation", "runId"].includes(k)) ? { value: { action, operation, runId: j.runId as string } } : { issue: "workflow 的 post 操作只允许 action、operation、runId 字段，请移除其他字段" };
    if (j.goal !== undefined && (typeof j.goal !== "string" || j.goal.length > 12000)) return { issue: "workflow.goal 必须是长度不超过 12000 的字符串" };
    return { value: { action, operation: operation as "create" | "continue" | "rework" | "answer", ...(hasVariant ? { variantId: j.variantId as string } : {}), ...(design ? { design } : {}), ...(repair ? { repair } : {}), ...(typeof j.goal === "string" ? { goal: j.goal } : {}), ...(typeof j.runId === "string" ? { runId: j.runId } : {}), ...(typeof j.taskId === "string" ? { taskId: j.taskId } : {}), ...(operation === "answer" ? { questionId: j.questionId as string } : {}) } };
  }
  // MiniMax 等模型偶尔把内部工具名 web_search 连同专用标签当文本吐出；统一转成 MOMO 的 search 动作。
  const args = j.arguments && typeof j.arguments === "object" ? j.arguments as Record<string, unknown> : undefined;
  const query = typeof j.query === "string" ? j.query : typeof args?.query === "string" ? args.query : undefined;
  if ((action === "search" || action === "web_search") && query) return { value: { action: "search", query } };
  if (action === "search" || action === "web_search") return { issue: "query 为必填非空字符串，可放在 query 或 arguments.query 字段" };
  if (action === "ask" && typeof j.question === "string") {
    return { value: {
      action: "ask",
      question: j.question,
      options: Array.isArray(j.options) ? j.options.filter((x): x is string => typeof x === "string").slice(0, 4) : [],
    } };
  }
  if (action === "ask") return { issue: "question 为必填字符串" };
  if ((action === "image" || action === "edit") && typeof j.prompt === "string" && j.prompt.trim()) {
    return { value: {
      action,
      prompt: j.prompt,
      count: Number.isFinite(count) && count > 0 ? count : undefined,
      aspect: typeof j.aspect === "string" ? j.aspect : undefined,
      resolution: typeof j.resolution === "string" ? j.resolution : undefined,
      useRefs,
    } };
  }
  if (action === "video" && typeof j.prompt === "string" && j.prompt.trim()) {
    return { value: { action: "video", prompt: j.prompt, useRefs, duration: Number.isFinite(duration) && duration > 0 ? String(duration) : undefined } };
  }
  if (action === "image" || action === "edit" || action === "video") return { issue: "prompt 为必填非空字符串，不能只含空白" };
  // tool 动作（能力层）：tool=能力 id；args 兼容模型常见的 arguments 写法
  const toolName = typeof j.tool === "string" ? j.tool : typeof j.name === "string" && j.name !== "tool" ? j.name : "";
  if ((action === "tool" || action === "use_tool") && toolName) {
    const toolArgs =
      j.args && typeof j.args === "object" ? (j.args as Record<string, unknown>)
      : j.arguments && typeof j.arguments === "object" ? (j.arguments as Record<string, unknown>)
      : {};
    return { value: { action: "tool", tool: toolName, args: toolArgs } };
  }
  if (action === "tool" || action === "use_tool") return { issue: "tool 为必填非空字符串，须填写能力 ID，也可通过 name 提供能力 ID" };
  if (action === "reply" && typeof j.text === "string") return { value: { action: "reply", text: j.text } };
  if (action === "reply") return { issue: "text 为 reply 的必填字符串" };
  return { issue: "action 缺失或无法识别，请选择系统提示中已列出的动作类型" };
}

/** 保留旧调用点的空值接口；历史任务及保存结构不变。 */
export function normalizeAgentAction(j: Record<string, unknown> | null): AgentAction | null {
  const result = validateAgentAction(j);
  return "value" in result ? result.value : null;
}

