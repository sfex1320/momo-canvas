/**
 * 创作助手 `@芯片` 内联结构化引用模块。
 * 支持在主输入框键入 `@` 或点击工具栏 `@引用` 时弹出无额外输入框的浮动候选面板，
 * 插入 `@[节点:名称#id]` / `@[图片:名称#id]` / `@[模型:名称#id]` / `@[技能:名称#id]` 结构化标签，
 * 并在输入栏上方展示紧凑芯片条，支持一键移除与绑定画布参考图 / 模型 / Skill 上下文。
 */
import { useState } from "react";
import { nodePreviewMedia } from "../../core/nodePreview";
import type { MomoSkill, SkillVariable } from "../../core/skillTypes";
import type { AppNode, ProviderCard } from "../../core/types";
import { IcBrain, IcClose, IcImage, IcSparkles, IcText } from "../../ui/icons";

export type MentionCategory = "node" | "image" | "model" | "skill";

export type MentionCategoryLabel = "节点" | "图片" | "模型" | "技能";

export interface MentionCandidate {
  category: MentionCategory;
  id: string;
  name: string;
  subtitle?: string;
  /** 图片或带图节点的预览地址，选中后自动加入本轮参考图附件 */
  imageSrc?: string;
  /** 模型候选项所属角色 */
  modelRole?: "chat" | "image" | "video";
  /** Skill 候选项的无参指令摘要 */
  skillInstruction?: string;
}

export interface MentionChipItem {
  token: string;
  category: MentionCategory;
  categoryLabel: MentionCategoryLabel;
  id: string;
  name: string;
  start: number;
  end: number;
}

const CATEGORY_TO_LABEL: Record<MentionCategory, MentionCategoryLabel> = {
  node: "节点",
  image: "图片",
  model: "模型",
  skill: "技能",
};

const LABEL_TO_CATEGORY: Record<MentionCategoryLabel, MentionCategory> = {
  节点: "node",
  图片: "image",
  模型: "model",
  技能: "skill",
};

const NODE_KIND_TITLES: Record<string, string> = {
  image: "图片",
  imageEdit: "图片编辑",
  video: "视频",
  audio: "音频",
  audioGen: "生成音频",
  videoDub: "视频配音",
  videoEnhance: "视频放大",
  prompt: "提示词",
  chat: "对话",
  imageGen: "生成图像",
  videoGen: "生成视频",
  comfy: "ComfyUI",
  llmText: "文本处理",
  combine: "拼接文本",
  sceneComposite: "智能合成",
  stylePreset: "风格预设",
  note: "备注",
  group: "组",
  relight: "打光",
  multiAngle: "多角度",
  charCard: "角色卡",
  ecomImage: "电商长图",
  storyboard: "分镜",
  enhanceLocal: "本地放大",
  vectorize: "矢量",
  director: "导演台",
};

/**
 * 检测主输入框光标前是否处于 `@` 触发状态（如 `@主视觉` 或末尾 `@`）。
 * 排除邮箱地址（字母数字紧邻 `@`）以及已经闭合的结构化芯片 `@[类别:名称#id]`。
 */
export function detectMentionTrigger(
  draft: string,
  caretIndex: number,
): { active: boolean; query: string; triggerStart: number } | null {
  if (typeof draft !== "string" || !draft.length) return null;
  const safeCaret = Math.max(0, Math.min(draft.length, Math.floor(caretIndex)));
  if (safeCaret === 0) return null;

  const prefix = draft.slice(0, safeCaret);
  const atIdx = prefix.lastIndexOf("@");
  if (atIdx < 0) return null;

  // 避免将邮箱地址（如 user@domain.com）误判为 @ 引用
  if (atIdx > 0 && /[A-Za-z0-9_]/.test(prefix[atIdx - 1])) {
    return null;
  }

  const afterAt = prefix.slice(atIdx + 1);
  // 含空白或换行说明已结束本次 @ 键入
  if (/[\s\r\n]/.test(afterAt)) {
    return null;
  }
  // 正在输入或已闭合的结构化芯片 `@[...]` 不再弹出搜索浮层
  if (afterAt.startsWith("[") || afterAt.includes("]")) {
    return null;
  }

  return {
    active: true,
    query: afterAt,
    triggerStart: atIdx,
  };
}

/** 生成标准内联结构化引用标签：`@[节点:名称#id]` / `@[图片:名称#id]` / `@[模型:名称#id]` / `@[技能:名称#id]` */
export function formatMentionToken(item: Pick<MentionCandidate, "category" | "id" | "name">): string {
  const label = CATEGORY_TO_LABEL[item.category] ?? "节点";
  const cleanName = String(item.name ?? "")
    .replace(/[\]#\r\n]+/g, " ")
    .trim() || label;
  const cleanId = String(item.id ?? "")
    .replace(/[\]\r\n]+/g, "")
    .trim() || "unknown";
  return `@[${label}:${cleanName}#${cleanId}]`;
}

const STRUCTURED_MENTION_RE = /@\[(节点|图片|模型|技能):([^\]#\r\n]+)#([^\]\r\n]+)\]/g;

/** 从草稿文本中解析出所有已插入的结构化引用芯片 */
export function extractStructuredMentions(draft: string): MentionChipItem[] {
  if (typeof draft !== "string" || !draft.includes("@[")) return [];
  const items: MentionChipItem[] = [];
  for (const match of draft.matchAll(STRUCTURED_MENTION_RE)) {
    const full = match[0];
    const categoryLabel = match[1] as MentionCategoryLabel;
    const name = match[2].trim();
    const id = match[3].trim();
    const start = match.index ?? 0;
    const category = LABEL_TO_CATEGORY[categoryLabel];
    if (!category || !id) continue;
    items.push({
      token: full,
      category,
      categoryLabel,
      id,
      name: name || categoryLabel,
      start,
      end: start + full.length,
    });
  }
  return items;
}

/** 将选中的候选芯片替换草稿中的 `@查询词` 片段并返回新光标位置 */
export function insertMentionIntoDraft(
  draft: string,
  trigger: { triggerStart: number; query: string } | null,
  item: Pick<MentionCandidate, "category" | "id" | "name">,
): { nextDraft: string; nextCaret: number; token: string } {
  const token = formatMentionToken(item);
  if (!trigger) {
    const sep = draft.length > 0 && !/\s$/.test(draft) ? " " : "";
    const nextDraft = `${draft}${sep}${token} `;
    return { nextDraft, nextCaret: nextDraft.length, token };
  }
  const before = draft.slice(0, trigger.triggerStart);
  const replaceEnd = trigger.triggerStart + 1 + trigger.query.length;
  const after = draft.slice(replaceEnd);
  const trailingSpace = after.startsWith(" ") ? "" : " ";
  const nextDraft = `${before}${token}${trailingSpace}${after}`;
  const nextCaret = before.length + token.length + trailingSpace.length;
  return { nextDraft, nextCaret, token };
}

/** 从草稿中精确移除指定结构化引用芯片，并清理多余连续空格 */
export function removeMentionFromDraft(
  draft: string,
  chip: Pick<MentionChipItem, "token" | "start" | "end">,
): string {
  if (!draft) return "";
  let next = draft;
  if (
    typeof chip.start === "number" &&
    typeof chip.end === "number" &&
    draft.slice(chip.start, chip.end) === chip.token
  ) {
    const left = draft.slice(0, chip.start);
    const right = draft.slice(chip.end);
    if (left.endsWith(" ") && right.startsWith(" ")) {
      next = left + right.slice(1);
    } else {
      next = left + right;
    }
  } else {
    const idx = draft.indexOf(chip.token);
    if (idx >= 0) {
      next = draft.slice(0, idx) + draft.slice(idx + chip.token.length);
    }
  }
  return next.replace(/[ \t]{2,}/g, " ").trim();
}

/** 汇总当前画布节点、图片节点、可用模型与已启用 Skills 候选列表 */
export function collectMentionCandidates(params: {
  nodes?: readonly AppNode[];
  skills?: readonly MomoSkill[];
  providers?: readonly ProviderCard[];
  agentModels?: {
    chat?: string;
    image?: string;
    video?: string;
  };
}): MentionCandidate[] {
  const list: MentionCandidate[] = [];
  const nodes = Array.isArray(params.nodes) ? params.nodes : [];
  const skills = Array.isArray(params.skills) ? params.skills : [];
  const providers = Array.isArray(params.providers) ? params.providers : [];
  const seenModels = new Set<string>();

  for (const node of nodes) {
    if (!node || !node.id || node.hidden) continue;
    const d = (node.data ?? {}) as Record<string, unknown>;
    const kindLabel = NODE_KIND_TITLES[node.type ?? ""] ?? (node.type || "节点");
    const rawTitle =
      (typeof d.name === "string" && d.name.trim()) ||
      (typeof d.title === "string" && d.title.trim()) ||
      (typeof d.prompt === "string" && d.prompt.trim().slice(0, 18)) ||
      (typeof d.text === "string" && d.text.trim().slice(0, 18)) ||
      kindLabel;

    const preview = nodePreviewMedia(node);
    if (preview?.kind === "image" && preview.src) {
      list.push({
        category: "image",
        id: node.id,
        name: rawTitle,
        subtitle: `${kindLabel} · 自动附带参考图`,
        imageSrc: preview.src,
      });
    } else {
      list.push({
        category: "node",
        id: node.id,
        name: rawTitle,
        subtitle: kindLabel,
      });
    }

    if (typeof d.modelId === "string" && d.modelId.trim() && !seenModels.has(d.modelId.trim())) {
      const mk = d.modelId.trim();
      seenModels.add(mk);
      const shortName = mk.includes("::") ? mk.slice(mk.lastIndexOf("::") + 2) : mk;
      const role: "chat" | "image" | "video" =
        node.type === "videoGen" ? "video" : node.type === "chat" || node.type === "llmText" ? "chat" : "image";
      list.push({
        category: "model",
        id: mk,
        name: shortName || mk,
        subtitle: `画布已选 · ${role === "video" ? "视频" : role === "chat" ? "对话" : "生图"}`,
        modelRole: role,
      });
    }
  }

  for (const pv of providers) {
    if (!pv?.models) continue;
    for (const role of ["chat", "image", "video"] as const) {
      const slot = pv.models[role];
      if (!slot?.models?.length) continue;
      const roleTitle = role === "chat" ? "对话" : role === "image" ? "生图" : "视频";
      for (const m of slot.models) {
        const mk = `${pv.id}::${m}`;
        if (!m || seenModels.has(mk)) continue;
        seenModels.add(mk);
        list.push({
          category: "model",
          id: mk,
          name: m,
          subtitle: `${pv.name} · ${roleTitle}`,
          modelRole: role,
        });
      }
    }
  }

  if (params.agentModels) {
    for (const [role, mk] of [
      ["chat", params.agentModels.chat],
      ["image", params.agentModels.image],
      ["video", params.agentModels.video],
    ] as const) {
      if (!mk || seenModels.has(mk)) continue;
      seenModels.add(mk);
      const shortName = mk.includes("::") ? mk.slice(mk.lastIndexOf("::") + 2) : mk;
      const roleTitle = role === "chat" ? "对话" : role === "image" ? "生图" : "视频";
      list.push({
        category: "model",
        id: mk,
        name: shortName || mk,
        subtitle: `当前助手 · ${roleTitle}`,
        modelRole: role,
      });
    }
  }

  if (seenModels.size === 0) {
    list.push(
      { category: "model", id: "role::image", name: "默认生图模型", subtitle: "助手绘画角色默认", modelRole: "image" },
      { category: "model", id: "role::video", name: "默认视频模型", subtitle: "助手视频角色默认", modelRole: "video" },
      { category: "model", id: "role::chat", name: "默认对话模型", subtitle: "助手对话角色默认", modelRole: "chat" },
    );
  }

  for (const sk of skills) {
    if (!sk?.enabled || !sk.id) continue;
    const vars: readonly SkillVariable[] = Array.isArray(sk.variables) ? sk.variables : [];
    const hasRequiredMissing = vars.some((v: SkillVariable) => Boolean(v.required) && (v.default === undefined || v.default === ""));
    const body = (sk.instructions || (sk as MomoSkill & { system?: string }).system || "").trim();
    list.push({
      category: "skill",
      id: sk.id,
      name: sk.name,
      subtitle: sk.description || `v${sk.version}`,
      skillInstruction: !hasRequiredMissing && body
        ? `【任务 Skill · ${sk.name} · ${sk.version}】\n${body}`
        : undefined,
    });
  }

  return list;
}

/** 按 `@` 后的查询词实时过滤候选芯片 */
export function filterMentionCandidates(
  candidates: readonly MentionCandidate[],
  query: string,
): MentionCandidate[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...candidates].slice(0, 24);
  return candidates
    .filter((c) => {
      const catLabel = CATEGORY_TO_LABEL[c.category];
      const hay = `${catLabel} ${c.name} ${c.subtitle ?? ""} ${c.id}`.toLowerCase();
      return hay.includes(q);
    })
    .slice(0, 24);
}

function CategoryIcon({ category }: { category: MentionCategory }) {
  if (category === "image") return <IcImage size={12} />;
  if (category === "model") return <IcBrain size={12} />;
  if (category === "skill") return <IcSparkles size={12} />;
  return <IcText size={12} />;
}

/** 输入框上方已引用的结构化芯片条 */
export function AgentMentionChipBar({
  chips,
  onRemove,
  onFocusChip,
}: {
  chips: readonly MentionChipItem[];
  onRemove: (chip: MentionChipItem) => void;
  onFocusChip?: (chip: MentionChipItem) => void;
}) {
  if (!chips.length) return null;
  return (
    <div
      className="ag-mention-chips"
      aria-label="本轮已引用的对象"
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: "4px",
        padding: "2px 4px 4px",
      }}
    >
      {chips.map((chip, idx) => (
        <span
          key={`${chip.token}-${idx}`}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "4px",
            maxWidth: "100%",
            padding: "2px 7px",
            borderRadius: "var(--r-full)",
            fontSize: "11px",
            lineHeight: 1.4,
            background: "color-mix(in srgb, var(--accent) 12%, var(--input-bg))",
            border: "1px solid color-mix(in srgb, var(--accent) 32%, var(--panel-border))",
            color: "var(--text-1)",
          }}
        >
          <button
            type="button"
            title={`定位或激活 [${chip.categoryLabel}: ${chip.name}]`}
            onClick={() => onFocusChip?.(chip)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              padding: 0,
              border: 0,
              background: "transparent",
              color: "inherit",
              font: "inherit",
              cursor: "pointer",
              minWidth: 0,
            }}
          >
            <CategoryIcon category={chip.category} />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "150px" }}>
              {`[${chip.categoryLabel}: ${chip.name}]`}
            </span>
          </button>
          <button
            type="button"
            aria-label={`移除引用 ${chip.categoryLabel} ${chip.name}`}
            title="移除该引用芯片"
            onClick={() => onRemove(chip)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              padding: 0,
              border: 0,
              background: "transparent",
              color: "var(--text-3)",
              cursor: "pointer",
            }}
          >
            <IcClose size={10} />
          </button>
        </span>
      ))}
    </div>
  );
}

/** 轻量浮动 `@` 候选选择面板（零额外 `<input>`，直接跟随主 `<textarea>` 过滤与方向键导航） */
export function AgentMentionPopover({
  open,
  query,
  candidates,
  activeIndex,
  onSelect,
  onClose,
}: {
  open: boolean;
  query: string;
  candidates: readonly MentionCandidate[];
  activeIndex: number;
  onSelect: (item: MentionCandidate) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"all" | MentionCategory>("all");
  if (!open) return null;

  const filtered = filterMentionCandidates(candidates, query).filter(
    (c) => tab === "all" || c.category === tab,
  );
  const clampedIdx = filtered.length ? Math.max(0, Math.min(filtered.length - 1, activeIndex)) : -1;

  return (
    <div
      className="ag-mention-popover"
      role="listbox"
      aria-label="选择 @ 引用对象"
      style={{
        marginBottom: "6px",
        padding: "6px",
        borderRadius: "var(--r-md)",
        background: "var(--panel-solid)",
        border: "1px solid var(--panel-border)",
        boxShadow: "var(--shadow-float)",
        maxHeight: "220px",
        display: "flex",
        flexDirection: "column",
        gap: "4px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "4px" }}>
        <div style={{ display: "inline-flex", gap: "3px", flexWrap: "wrap" }}>
          {(
            [
              ["all", "全部"],
              ["image", "图片"],
              ["node", "节点"],
              ["model", "模型"],
              ["skill", "技能"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={tab === key}
              onClick={() => setTab(key)}
              style={{
                height: "20px",
                padding: "0 7px",
                borderRadius: "var(--r-full)",
                border: 0,
                fontSize: "11px",
                cursor: "pointer",
                background: tab === key ? "var(--input-bg)" : "transparent",
                color: tab === key ? "var(--accent)" : "var(--text-3)",
                fontWeight: tab === key ? 600 : 400,
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-label="关闭 @ 引用面板"
          onClick={onClose}
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            width: "20px",
            height: "20px",
            padding: 0,
            border: 0,
            background: "transparent",
            color: "var(--text-3)",
            cursor: "pointer",
          }}
        >
          <IcClose size={12} />
        </button>
      </div>
      {filtered.length === 0 ? (
        <div style={{ padding: "8px 6px", fontSize: "11.5px", color: "var(--text-3)" }}>
          没有匹配的节点、图片、模型或技能
        </div>
      ) : (
        <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: "2px" }}>
          {filtered.map((item, i) => {
            const active = i === clampedIdx;
            return (
              <button
                key={`${item.category}:${item.id}`}
                type="button"
                role="option"
                aria-selected={active}
                data-mention-id={item.id}
                data-mention-category={item.category}
                onClick={() => onSelect(item)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "6px",
                  width: "100%",
                  padding: "5px 8px",
                  borderRadius: "var(--r-sm)",
                  border: 0,
                  textAlign: "left",
                  cursor: "pointer",
                  background: active ? "var(--input-bg)" : "transparent",
                  color: "var(--text-1)",
                  fontSize: "12px",
                }}
              >
                <span style={{ color: "var(--accent)", flex: "none", display: "inline-flex" }}>
                  <CategoryIcon category={item.category} />
                </span>
                <span style={{ fontWeight: 600, flex: "none", fontSize: "11px", color: "var(--text-3)" }}>
                  {CATEGORY_TO_LABEL[item.category]}
                </span>
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {item.name}
                </span>
                {item.subtitle ? (
                  <small style={{ color: "var(--text-3)", fontSize: "10.5px", flex: "none", maxWidth: "130px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {item.subtitle}
                  </small>
                ) : null}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
