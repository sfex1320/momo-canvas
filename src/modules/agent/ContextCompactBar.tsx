/**
 * 创作助手会话上下文占用率仪表与一键无损压缩条。
 * 纯前端瞬时整理早期多轮历史为结构化 `【前情摘要】`，零模型调用开销，
 * 并严格保留最近若干条完整消息及所有关联持久任务 `agentRunId` 的消息锚点。
 */
import type { AgentMsg } from "../../core/types";
import { IcActivity } from "../../ui/icons";

export interface ContextUsageEstimate {
  usedTokensEst: number;
  budgetTokens: number;
  ratio: number;
  percent: number;
  canCompact: boolean;
}

export interface CompactConversationResult {
  compactedMessages: AgentMsg[];
  summaryText: string;
  savedChars: number;
}

const DEFAULT_BUDGET_TOKENS = 32000;

function estimateStringTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  let other = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjk++;
    } else if (code > 32) {
      other++;
    }
  }
  return Math.ceil(cjk * 1.5 + other * 0.32);
}

function messageRawCharLength(m: AgentMsg): number {
  let len = (m.text ?? "").length + (m.reasoning ?? "").length + (m.details ?? "").length;
  if (m.question) {
    len += m.question.text.length + m.question.options.join("/").length + (m.question.answer ?? "").length;
  }
  if (m.results?.length) {
    for (const r of m.results) len += (r.prompt ?? "").length + 40;
  }
  return len;
}

/**
 * 按中英文字符、思考记录与附带图文估算当前会话上下文 Token 占用率。
 * 默认窗口预算 `32,000` tokens；当 `messages.length >= 4` 且占用率 `>= 25%` 或历史总字数较长时 `canCompact = true`。
 */
export function estimateConversationContextUsage(
  messages: readonly AgentMsg[],
  draft = "",
  contextBudgetChars?: number,
): ContextUsageEstimate {
  const list = Array.isArray(messages) ? messages : [];
  const budgetTokens =
    typeof contextBudgetChars === "number" && Number.isFinite(contextBudgetChars) && contextBudgetChars > 0
      ? Math.max(64, Math.round(contextBudgetChars * 0.5))
      : DEFAULT_BUDGET_TOKENS;

  let usedTokens = estimateStringTokens(draft);
  let totalChars = (draft ?? "").length;

  for (const m of list) {
    if (!m) continue;
    totalChars += messageRawCharLength(m);
    usedTokens += estimateStringTokens(m.text ?? "");
    if (m.reasoning) usedTokens += Math.ceil(estimateStringTokens(m.reasoning) * 0.6);
    if (m.question) {
      usedTokens += estimateStringTokens(
        `${m.question.text} ${m.question.options.join(" ")} ${m.question.answer ?? ""}`,
      );
    }
    if (m.results?.length) {
      for (const r of m.results) {
        usedTokens += estimateStringTokens(r.prompt ?? "") + 48;
      }
    }
    if (m.images?.length) usedTokens += m.images.length * 580;
    if (m.media?.length) usedTokens += m.media.length * 420;
  }

  const rawRatio = budgetTokens > 0 ? usedTokens / budgetTokens : 0;
  const ratio = Math.min(1, Math.max(0, Number(rawRatio.toFixed(4))));
  const percent = Math.min(100, Math.max(0, Math.round(rawRatio * 100)));

  // 统计是否存在至少 2 条不带 agentRunId 的早期消息可供整理（排除尾部最近 2 条）
  const earlyConvertible =
    list.length >= 4
      ? list.slice(0, Math.max(0, list.length - 2)).filter((m) => !m?.agentRunId && !(m?.question && !m.question.answer)).length
      : 0;

  const canCompact =
    list.length >= 4 &&
    earlyConvertible >= 2 &&
    (ratio >= 0.25 || totalChars >= 800);

  return {
    usedTokensEst: usedTokens,
    budgetTokens,
    ratio,
    percent,
    canCompact,
  };
}

function clipLine(raw: string, maxLen: number): string {
  const single = raw.replace(/\s+/g, " ").trim();
  if (single.length <= maxLen) return single;
  return `${single.slice(0, maxLen)}…`;
}

/**
 * 压缩早期多轮对话为单条结构化 `【前情摘要】` 消息：
 * - 完整保留末尾最近 `keepRecentCount`（默认 3）条消息；
 * - 完整保留所有带 `agentRunId` 的持久任务消息及未作答提问消息；
 * - 提炼早期用户诉求、关键确认答案与交付提示词，零模型调用瞬时完成。
 */
export function compactConversationMessages(
  messages: readonly AgentMsg[],
  keepRecentCount = 3,
): CompactConversationResult {
  const list = Array.isArray(messages) ? [...messages] : [];
  const keepN = Math.max(1, Math.floor(keepRecentCount));
  if (list.length <= keepN) {
    return { compactedMessages: list, summaryText: "", savedChars: 0 };
  }

  const tailStart = Math.max(0, list.length - keepN);
  const toCompact: AgentMsg[] = [];
  const preservedEarly: AgentMsg[] = [];

  for (let i = 0; i < tailStart; i++) {
    const m = list[i];
    if (!m) continue;
    // 关联持久任务 agentRunId 或待回答问题的消息必须原样保留
    if (m.agentRunId || (m.question && !m.question.answer)) {
      preservedEarly.push(m);
    } else {
      toCompact.push(m);
    }
  }

  if (toCompact.length === 0) {
    return { compactedMessages: list, summaryText: "", savedChars: 0 };
  }

  const prevNotes: string[] = [];
  const userGoals: string[] = [];
  const decisions: string[] = [];
  const deliverables: string[] = [];

  for (const m of toCompact) {
    const txt = (m.text ?? "").trim();
    if (txt.startsWith("【前情摘要】")) {
      const body = txt.replace(/^【前情摘要】[^\n]*\n?/, "").trim();
      if (body) prevNotes.push(clipLine(body, 220));
      continue;
    }
    if (m.role === "user") {
      const mediaTag = [
        m.images?.length ? `${m.images.length}图` : "",
        m.media?.length ? `${m.media.length}视频` : "",
      ]
        .filter(Boolean)
        .join("+");
      if (txt || mediaTag) {
        userGoals.push(`${clipLine(txt, 96)}${mediaTag ? `（附${mediaTag}）` : ""}`);
      }
    } else {
      if (m.question?.answer) {
        decisions.push(`${clipLine(m.question.text, 40)} → ${clipLine(m.question.answer, 48)}`);
      }
      if (m.results?.length) {
        const promptHint = m.results[0]?.prompt ? `（${clipLine(m.results[0].prompt, 72)}）` : "";
        deliverables.push(`交付 ${m.results.length} 项${m.results[0]?.kind === "video" ? "视频" : "图片"}${promptHint}`);
      } else if (txt) {
        deliverables.push(clipLine(txt, 84));
      }
    }
  }

  const lines: string[] = [`【前情摘要】（已整理 ${toCompact.length} 条早期对话）`];
  if (prevNotes.length) lines.push(`• 历史纪要：${prevNotes.join("；")}`);
  if (userGoals.length) lines.push(`• 创作诉求：${userGoals.slice(-4).join("；")}`);
  if (decisions.length) lines.push(`• 关键确认：${decisions.join("；")}`);
  if (deliverables.length) lines.push(`• 阶段进展：${deliverables.slice(-4).join("；")}`);

  const summaryText = lines.join("\n");
  const beforeChars = toCompact.reduce((sum, m) => sum + messageRawCharLength(m), 0);
  const savedChars = Math.max(0, beforeChars - summaryText.length);

  const summaryMsg: AgentMsg = {
    id: `compact-${toCompact[0]?.id ?? Date.now()}`,
    role: "assistant",
    kind: "agent",
    text: summaryText,
    time: toCompact[toCompact.length - 1]?.time ?? Date.now(),
  };

  const recentTail = list.slice(tailStart);
  const compactedMessages = [summaryMsg, ...preservedEarly, ...recentTail];

  return {
    compactedMessages,
    summaryText,
    savedChars,
  };
}

/** 会话上下文占用率微条与一键压缩控件 */
export function ContextCompactBar({
  messages,
  draft,
  running,
  onCompact,
}: {
  messages: readonly AgentMsg[];
  draft?: string;
  running: boolean;
  onCompact: () => void;
}) {
  const safeMessages = Array.isArray(messages) ? messages : [];
  if (safeMessages.length === 0) return null;

  const usage = estimateConversationContextUsage(safeMessages, draft);
  const barColor =
    usage.percent >= 80
      ? "var(--danger)"
      : usage.percent >= 55
        ? "#e6a23c"
        : "var(--accent)";

  return (
    <div
      className="ag-context-bar"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "8px",
        padding: "0 4px 6px",
        fontSize: "11px",
        color: "var(--text-3)",
      }}
    >
      <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
        <IcActivity size={12} />
        <span>{`上下文 ${usage.percent}%`}</span>
        <span
          role="progressbar"
          aria-label="会话上下文占用率"
          aria-valuenow={usage.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          style={{
            display: "inline-block",
            width: "52px",
            height: "4px",
            borderRadius: "var(--r-full)",
            background: "var(--input-bg)",
            overflow: "hidden",
          }}
        >
          <i
            style={{
              display: "block",
              height: "100%",
              width: `${Math.max(usage.usedTokensEst > 0 ? 4 : 0, usage.percent)}%`,
              background: barColor,
              borderRadius: "var(--r-full)",
            }}
          />
        </span>
      </div>
      {usage.canCompact && !running ? (
        <button
          type="button"
          className="ag-compact-btn"
          title="将早期多轮对话提炼为前情摘要，无损保留近期消息与持久任务卡片"
          onClick={onCompact}
          style={{
            height: "20px",
            padding: "0 8px",
            borderRadius: "var(--r-full)",
            border: "1px solid var(--panel-border)",
            background: "var(--panel-solid)",
            color: "var(--accent)",
            fontSize: "11px",
            fontWeight: 600,
            cursor: "pointer",
            flex: "none",
          }}
        >
          压缩上下文
        </button>
      ) : null}
    </div>
  );
}
