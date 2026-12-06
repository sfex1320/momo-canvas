import type { AgentTextContract } from "../types";

/** 文本节点与任务卡共用的阅读副本；只依赖类型，可放进画布主包，不引入自主运行器。 */
export const AGENT_TEXT_LABELS: Record<AgentTextContract["kind"], string> = { script: "剧本", character: "角色定义", scene: "场景定义", storyboard: "分镜", style: "风格Bible", prop: "道具Bible", text: "文字作品" };

/** 仅整理完整结构化结果的阅读副本；原始文本仍由节点、下游与账本保存。 */
export function agentTextDisplayText(raw: string): string;
export function agentTextDisplayText(raw: string | undefined): string | undefined;
export function agentTextDisplayText(raw: string | undefined): string | undefined {
  // 尚未运行或运行中的节点没有结果；原样返回，不能让整张画布渲染失败。
  if (typeof raw !== "string") return raw;
  const trimmed = raw.trim(), fenced = /^```(?:json)?\s*\n([\s\S]*?)\n```\s*$/iu.exec(trimmed);
  const source = fenced?.[1] ?? trimmed;
  if (!/^[{[]/u.test(source)) return raw;
  try {
    const value: unknown = JSON.parse(source);
    if (!value || typeof value !== "object") return raw;
    const labels: Record<string, string> = { story: "故事", title: "标题", text: "正文", content: "正文", shots: "画面描述", scenes: "场景", scene: "场景", prompt: "画面提示词", description: "描述", summary: "摘要", name: "名称", characters: "角色", character: "角色", references: "引用素材", environmentSoundSources: "环境音", artifact: "作品类型" };
    const render = (item: unknown): string => {
      if (typeof item === "string") return item.length ? item : "空文本";
      if (item === null) return "空值";
      if (typeof item === "boolean") return item ? "是" : "否";
      if (typeof item !== "object") return String(item);
      if (Array.isArray(item)) return item.length ? item.map((child, index) => `${index + 1}. ${render(child)}`).join("\n\n") : "空列表";
      const entries = Object.entries(item);
      if (!entries.length) return "空对象";
      return entries.map(([key, child]) => {
        const label = Object.prototype.hasOwnProperty.call(labels, key) ? labels[key] : key;
        const body = key === "artifact" && typeof child === "string" && Object.prototype.hasOwnProperty.call(AGENT_TEXT_LABELS, child) ? AGENT_TEXT_LABELS[child as AgentTextContract["kind"]] : render(child);
        const hasChildren = child !== null && typeof child === "object" && Object.keys(child).length > 0;
        return `${label}：${hasChildren ? "\n" : ""}${body}`;
      }).join("\n\n");
    };
    return render(value);
  } catch { return raw; /* 未完整返回或结构过深时保留原文，不猜补、不截断。 */ }
}
