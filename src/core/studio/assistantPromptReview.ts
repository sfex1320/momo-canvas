/** 把原导演提示词提案接回主对话；不创建第二套计划或执行器。 */
import { useAgent } from "../stores/agentStore";
import { useBoard } from "../stores/boardStore";
import { useUi } from "../stores/uiStore";
import { waitAgentTurn } from "../agentTurn";
import { useAgentProposals, readPromptProposalReview, applyReviewedPromptProposal, promptProposalIdentity, initAgentProposals, flushAgentProposals } from "./agentGateway";
import { withAgentDirectorPromptDraft } from "../agentRuntime/directorBridge";
import type { CallerCtx } from "../capability/types";

export function captureAssistantPromptConversation(ctx: CallerCtx) {
  ctx.signal?.throwIfAborted();
  const a = useAgent.getState(), b = useBoard.getState(), source = a.messages[a.messages.length - 2], message = a.messages[a.messages.length - 1];
  if (ctx.channel !== "assistant" || !ctx.signal || !ctx.boardId || b.activeId !== ctx.boardId || !b.loaded || !a.running || a.resolver || source?.role !== "user" || message?.role !== "assistant") throw Error("提示词提案缺原对话、画布或本轮消息归属");
  return { conversationId: a.conversationId, boardId: b.activeId, sourceMessageId: source.id, messageId: message.id };
}
type PromptScope = { boardId: string; conversationId: string; projectId?: string };
function checkPromptScope(expected: PromptScope, signal: AbortSignal) {
  signal.throwIfAborted();
  if (useBoard.getState().activeId !== expected.boardId || !useBoard.getState().loaded || useAgent.getState().conversationId !== expected.conversationId || (useUi.getState().directorProjectId ?? undefined) !== expected.projectId) throw Error("读取待确认提案期间原对话、画布或项目已变化");
}
/** 只给原模型上下文列真实待审ID，完整新旧稿仍由原确认组件展示。 */
export async function assistantPromptDecisionContext(expected: PromptScope, signal: AbortSignal) {
  checkPromptScope(expected, signal); await waitAgentTurn(initAgentProposals(), signal); checkPromptScope(expected, signal);
  const rows = useAgentProposals.getState().proposals.filter(p => p.kind === "prompt" && p.status === "pending" && p.from === "assistant" && p.promptConversation?.boardId === expected.boardId && p.promptConversation.conversationId === expected.conversationId && (expected.projectId === undefined || p.projectId === expected.projectId));
  return rows.map(p => {
    let position: string, reason: string | undefined;
    try { position = readPromptProposalReview(p.id).position; } catch { position = "conflict"; reason = "原稿、项目或锁定状态已变化，须核对原提案"; }
    return { proposalId: p.id, projectId: p.projectId, segmentId: p.targetId, title: p.title, reason: reason ?? p.summary, saveState: p.promptSaveState ?? "pending", position, operation: "director.review_prompt" };
  });
}
/** 恢复能力仅返回原指针，不新建提案、不采用、不复活旧确认。 */
export async function readAssistantPromptProposalReceipt(id: string, ctx: CallerCtx) {
  const scope = captureAssistantPromptConversation(ctx);
  await waitAgentTurn(initAgentProposals(), ctx.signal!); ctx.signal!.throwIfAborted();
  if (JSON.stringify(scope) !== JSON.stringify(captureAssistantPromptConversation(ctx))) throw Error("读取原提案期间对话归属已变化");
  const review = readPromptProposalReview(id), original = review.proposal.promptConversation;
  const activeProjectId = useUi.getState().directorProjectId ?? undefined;
  if (!original || review.proposal.from !== "assistant" || original.boardId !== scope.boardId || original.conversationId !== scope.conversationId || review.project.boardId !== scope.boardId || ctx.projectId !== undefined && ctx.projectId !== review.project.id || activeProjectId !== undefined && activeProjectId !== review.project.id) throw Error("原提示词提案不属于当前对话、画布或项目，未认领外来修改");
  return { kind: "director-prompt-proposal", operation: "resume", proposalId: review.proposal.id, projectId: review.project.id, segmentId: review.segment.id, prompt: review.proposal.after };
}

type ReviewContext = { projectId?: string; boardId: string; conversationId: string; messageId: string; expectedPrompt: string; signal: AbortSignal; ask: (text: string, options: string[]) => Promise<string> };
export async function reviewAssistantPromptProposal(value: unknown, ctx: ReviewContext) {
  await waitAgentTurn(initAgentProposals(), ctx.signal); ctx.signal.throwIfAborted();
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("缺少本次真实提示词提案回执");
  const data = value as Record<string, unknown>;
  if (data.kind !== "director-prompt-proposal" || typeof data.proposalId !== "string") throw Error("提示词提案回执尚待核对，不会直接采用");
  const first = readPromptProposalReview(data.proposalId), identity = first.identity, state = useAgent.getState(), epoch = state.epoch;
  if (data.projectId !== first.project.id || data.segmentId !== first.segment.id || first.proposal.from !== "assistant" || !ctx.expectedPrompt || first.proposal.after !== ctx.expectedPrompt || ctx.projectId !== undefined && ctx.projectId !== first.project.id) throw Error("提示词回执与本轮草案或目标不一致");
  if (first.proposal.promptConversation && (first.proposal.promptConversation.boardId !== ctx.boardId || first.proposal.promptConversation.conversationId !== ctx.conversationId)) throw Error("原提示词提案对话归属已变化");
  const source = state.messages[state.messages.length - 2];
  if (source?.role !== "user") throw Error("缺少本轮真实用户消息");
  const sourceSignature = JSON.stringify(source);
  const check = () => {
    ctx.signal.throwIfAborted(); const a = useAgent.getState(), b = useBoard.getState();
    if (!a.running || a.epoch !== epoch || a.conversationId !== ctx.conversationId || b.activeId !== ctx.boardId || !b.loaded || first.project.boardId !== ctx.boardId || (useUi.getState().directorProjectId ?? undefined) !== ctx.projectId || a.messages[a.messages.length - 1]?.id !== ctx.messageId || JSON.stringify(a.messages[a.messages.length - 2]) !== sourceSignature) throw Error("确认期间画布、项目或对话已变化，未覆盖新编辑");
  };
  const current = () => { check(); const review = readPromptProposalReview(data.proposalId as string); if (review.identity !== identity) throw Error("待审提案内容变化，请重新预览"); return review; };
  check();
  const runsSignature = await withAgentDirectorPromptDraft(first.project.id, first.segment.id, first.proposal.after, ctx.signal, undefined, async ({ runsSignature, check: guard }) => { current(); guard(); return runsSignature; });
  let review = current();
  if (review.proposal.status !== "applied") {
    if (useAgent.getState().resolver) throw Error("已有其他问题等待回答，未接管其确认");
    const recovering = review.position === "after";
    const questionText = `项目「${review.project.name}」·片段 ${String(review.index).padStart(2, "0")}「${review.segment.summary}」\n修改原因：${review.proposal.summary}\n\n原稿：\n${review.proposal.before}\n\n新稿：\n${review.proposal.after}\n\n${recovering ? "上次修改已保留，保存状态尚待确认。" : "采用会更新此片段的提示词。"}后续生成沿原任务与预算执行。`;
    const pending = ctx.ask(questionText, recovering ? ["确认保存", "暂不处理"] : ["采用修改", "保留原稿"]);
    const owner = useAgent.getState().resolver, question = useAgent.getState().messages.find(m => m.id === ctx.messageId)?.question;
    let answer: string;
    try { answer = (await waitAgentTurn(pending, ctx.signal)).trim(); check(); }
    finally {
      const live = useAgent.getState(), own = live.messages.find(m => m.id === ctx.messageId)?.question;
      if (owner && live.resolver === owner && own === question && own?.answer === undefined) live.answer(ctx.messageId, "本轮已停止，未确认采用");
    }
    review = current();
    if (!/^(?:采用修改|确认采用|确认保存|确认执行|采用|确认|确定)$/u.test(answer) && review.proposal.status !== "applied") {
      if (review.position === "after") return { status: "pending-save" as const, text: "上次提示词更改与原记录已保留，保存仍待确认。" };
      const live = useAgentProposals.getState().proposals.find(p => p.id === review.proposal.id);
      if (live && live.status === "pending" && promptProposalIdentity(live) === identity) useAgentProposals.getState().decide(live.id, false);
      await waitAgentTurn(flushAgentProposals(), ctx.signal); check();
      return { status: "rejected" as const, text: "已保留原稿，没有采用这次提示词提案。" };
    }
  }
  current();
  const receipt = await applyReviewedPromptProposal(review.proposal.id, identity, ctx.signal, runsSignature); check();
  if (receipt.status !== "applied" || receipt.projectId !== first.project.id || receipt.segmentId !== first.segment.id || receipt.modelsAdded !== 0) throw Error("提示词采用回执尚待核对");
  return { status: "applied" as const, text: `片段 ${String(first.index).padStart(2, "0")}「${first.segment.summary}」的提示词已采用并保存；后续生成沿原任务执行。`, data: receipt };
}
