/**
 * 外部 Agent 受控动作网关（导演台 3.0 · 方案 §6.1）
 *
 * Codex Harness 等外部 Agent 不直接改存储文件，只提交「提案」（propose_*）：
 *   read_project_context   — 读项目上下文摘要（无写入）
 *   propose_script_patch   — 剧本草案（进入剧本库差异确认）
 *   propose_character_patch— 角色修订（进入角色库差异确认）
 *   propose_shot_patch     — 分镜/镜头调整（按片段进入检查器差异确认）
 *   propose_prompt_patch   — 提示词草案（不动锁定最终稿）
 *   explain_generation_error — 失败归因（只读）
 * 提案进池 → 用户在 MOMO 内看差异 → 确认才写入（§10.2 AI 写入可审计）。
 * 传输层第一版是本模块 API（前端/桥接进程直接调用），后续包装成 MCP Server。
 */
import { create } from "zustand";
import {directorVisualReviewContext} from './visualReviewContext';
import { useDirector, flushDirectorProjects } from "../stores/directorStore";
import { directorProjectSignature } from "../directorDeliveryInputs";
import { uid } from "../utils";
import type { DirectorProject } from "../types";
import { loadJSONChecked, saveJSON } from "../persist";

export type AgentProposalKind =
  | "script"
  | "character"
  | "shot"
  | "prompt"
  | "note";

export type AgentProposal = {
  id: string;
  projectId: string;
  kind: AgentProposalKind;
  title: string;
  /** 变更说明（Agent 自己给的一句话摘要，进确认卡） */
  summary: string;
  /** 原文（patch 前）与提案文本（patch 后）；character/shot 为 JSON 序列化 diff 视图 */
  before: string;
  after: string;
  /** 应用目标（角色 id / 片段 id / 剧本版本 id） */
  targetId?: string;
  status: "pending" | "applied" | "rejected";
  from: string;
  createdAt: number;
  appliedAt?: number;
  /** 新提案的原项目/片段完整输入快照；不把展示占位符当原文。 */
  promptBase?: string;
  promptAppliedBase?: string;
  promptSaveState?: "saving" | "unconfirmed" | "committed";
  /** 原待确认提案的会话归属；不保存聊天正文、旧resolver或已确认标记。 */
  promptConversation?: { conversationId: string; boardId: string; sourceMessageId: string; messageId: string };
};

type ProposalState = {
  proposals: AgentProposal[];
  submit: (p: Omit<AgentProposal, "id" | "status" | "createdAt">) => AgentProposal;
  decide: (id: string, accept: boolean) => void;
  pendingOf: (projectId: string) => AgentProposal[];
};

const promptApplications = new Set<string>();
const PROPOSAL_FILE = "agent-prompt-proposals.json";
const MAX_PROMPT_BYTES = 8 * 1024 * 1024;
let proposalInit: Promise<void> | undefined;
let proposalLoaded = false;
let proposalSave: Promise<void> = Promise.resolve();

function promptRecords(value: unknown): AgentProposal[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("提示词提案记录无效，保留原文件");
  const record = value as { schemaVersion?: unknown; proposals?: unknown };
  if (Object.keys(record).some(k => !["schemaVersion", "proposals"].includes(k)) || record.schemaVersion !== 1 || !Array.isArray(record.proposals) || record.proposals.length > 100 || new TextEncoder().encode(JSON.stringify(record)).byteLength > MAX_PROMPT_BYTES) throw Error("提示词提案记录版本、数量或大小无效，保留原文件");
  const ids = new Set<string>();
  for (const row of record.proposals) {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw Error("提示词提案内容无效");
    const p = row as AgentProposal;
    const fields = ["id", "projectId", "kind", "title", "summary", "before", "after", "targetId", "status", "from", "createdAt", "appliedAt", "promptBase", "promptAppliedBase", "promptSaveState", "promptConversation"];
    if (Object.keys(p).some(k => !fields.includes(k)) || p.kind !== "prompt" || ![p.id, p.projectId, p.targetId].every(x => typeof x === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(x)) || ids.has(p.id) || ![p.title, p.summary, p.before, p.after, p.from].every(x => typeof x === "string") || !["pending", "applied", "rejected"].includes(p.status) || !Number.isSafeInteger(p.createdAt) || p.createdAt < 0 || p.appliedAt !== undefined && (!Number.isSafeInteger(p.appliedAt) || p.appliedAt < p.createdAt) || [p.promptBase, p.promptAppliedBase].some(x => x !== undefined && typeof x !== "string") || p.promptSaveState !== undefined && !["saving", "unconfirmed", "committed"].includes(p.promptSaveState)) throw Error("提示词提案字段、身份或阶段无效，保留原文件");
    if (p.promptSaveState && (!p.promptBase || !p.promptAppliedBase) || ["saving", "unconfirmed"].includes(p.promptSaveState ?? "") && p.status !== "pending" || p.promptSaveState === "committed" && (p.status !== "applied" || p.appliedAt === undefined) || p.status !== "applied" && p.appliedAt !== undefined) throw Error("提示词提案阶段与原采用状态不一致，保留原文件");
    const scope = p.promptConversation;
    if (scope !== undefined && (!scope || typeof scope !== "object" || Array.isArray(scope) || Object.keys(scope).length !== 4 || !["conversationId", "boardId", "sourceMessageId", "messageId"].every(k => Object.prototype.hasOwnProperty.call(scope, k) && typeof scope[k as keyof typeof scope] === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(scope[k as keyof typeof scope])) || p.from !== "assistant")) throw Error("提示词提案原对话归属无效，保留原文件");
    ids.add(p.id);
  }
  return structuredClone(record.proposals) as AgentProposal[];
}

/** 仅恢复原提示词提案；不保存普通聊天，不恢复旧确认或执行句柄。 */
export function initAgentProposals(): Promise<void> {
  return proposalInit ??= (async () => {
    const loaded = await loadJSONChecked<unknown>(PROPOSAL_FILE, "v1");
    if (!loaded.ok) throw Error(`提示词提案读取失败，未覆盖原文件：${loaded.reason}`);
    const rows = loaded.value === null ? [] : promptRecords(loaded.value), current = useAgentProposals.getState().proposals;
    for (const row of rows) { const live = current.find(p => p.id === row.id); if (live && JSON.stringify(live) !== JSON.stringify(row)) throw Error("提示词提案同ID冲突，未覆盖原状态"); }
    const merged = [...current, ...rows.filter(row => !current.some(p => p.id === row.id))];
    if (merged.length > 100) throw Error("恢复提案超过原池上限，未丢弃待审内容");
    useAgentProposals.setState({ proposals: merged }); proposalLoaded = true;
  })();
}
function queuePromptProposals() {
  const frozen = proposalLoaded ? structuredClone(useAgentProposals.getState().proposals.filter(p => p.kind === "prompt")) : undefined;
  const write = async () => { await initAgentProposals(); const rows = frozen ?? structuredClone(useAgentProposals.getState().proposals.filter(p => p.kind === "prompt")); promptRecords({ schemaVersion: 1, proposals: rows }); await saveJSON(PROPOSAL_FILE, "v1", { schemaVersion: 1, proposals: rows }, { throwOnError: true }); };
  proposalSave = proposalSave.then(write, write); void proposalSave.catch(() => {});
}
export async function flushAgentProposals(): Promise<void> { await initAgentProposals(); await proposalSave; }

export const useAgentProposals = create<ProposalState>((set, get) => ({
  proposals: [],
  submit: (p) => {
    const proposal: AgentProposal = { ...p, id: uid(10), status: "pending", createdAt: Date.now() };
    const rows = [proposal, ...get().proposals]; let discarded: AgentProposal | undefined;
    if (rows.length > 100) { let index = rows.length - 1; while (index >= 0 && (rows[index].status === "pending" || promptApplications.has(rows[index].id) || rows[index].promptSaveState === "unconfirmed")) index--; if (index < 0) throw Error("待审提案已达上限，未丢弃原提案；请先处理待审内容"); discarded = rows.splice(index, 1)[0]; }
    promptRecords({ schemaVersion: 1, proposals: rows.filter(row => row.kind === "prompt") });
    set({ proposals: rows });
    if (proposal.kind === "prompt" || discarded?.kind === "prompt") queuePromptProposals();
    return proposal;
  },
  decide: (id, accept) => {
    const target = get().proposals.find(p => p.id === id);
    if (!target || target.status !== "pending" || promptApplications.has(id)) return;
    if (target.kind === "prompt" && ["saving", "unconfirmed"].includes(target.promptSaveState ?? "")) {
      if (accept || readPromptProposalReview(id).position !== "before") return;
      // 只有完整原基线证明尚未应用，才允许明确保留原稿；after/未知不清理保存意图。
      set(s => ({ proposals: s.proposals.map(p => p.id === id ? { ...p, status: "rejected", appliedAt: undefined, promptSaveState: undefined, promptAppliedBase: undefined } : p) }));
      queuePromptProposals(); return;
    }
    set((s) => ({
      proposals: s.proposals.map((p) =>
        p.id === id && !promptApplications.has(id) && p.promptSaveState !== "unconfirmed" ? { ...p, status: accept ? "applied" : "rejected", appliedAt: accept ? Date.now() : undefined } : p,
      ),
    }));
    if (get().proposals.some(p => p.id === id && p.kind === "prompt")) queuePromptProposals();
  },
  pendingOf: (projectId) => get().proposals.filter((p) => p.projectId === projectId && p.status === "pending"),
}));

/** 项目上下文摘要（read_project_context 的数据面：摘要级，不带媒体字节） */
export function readProjectContext(project: DirectorProject,isVisualCurrent?:(r:import('../types').DirectorVisualReview)=>boolean): string {
  const segs = project.scenes.flatMap((s) => s.segments);
  const approved = segs.filter((s) => s.approvedTakeId).length;
  return [
    `项目：${project.name} · ${project.aspect} · 目标 ${project.targetDurationSec}s`,
    `剧本：${project.script.slice(0, 600)}${project.script.length > 600 ? "…" : ""}`,
    `角色：${project.characters.map((c) => `${c.name}（${c.continuity.slice(0, 60)}）`).join("；") || "无"}`,
    `片段：${segs.length} 个（已采用 ${approved}）`,
    ...segs.slice(0, 30).map(
      (s, i) => `${String(i + 1).padStart(2, "0")} ${s.summary.slice(0, 60)} · ${s.durationSec}s${s.approvedTakeId ? " · 已采用" : ""}`,
    ),
    ...directorVisualReviewContext(project,isVisualCurrent),
  ].join("\n");
}

/* ---------------- 提案应用器（用户点「应用」后真正写入项目） ---------------- */

/** 应用剧本提案：写入剧本库新版本（不直接覆盖项目正文——送入项目仍走剧本库差异确认） */
export function applyScriptProposal(projectId: string, title: string, body: string): string {
  const proj = useDirector.getState().getById(projectId);
  if (!proj) throw new Error("项目不存在");
  const now = Date.now();
  const docId = proj.scripts?.[0]?.id;
  const version = { id: uid(10), label: `AI 导演 · ${title}`, body, createdAt: now };
  if (docId) {
    useDirector.getState().updateProject(projectId, {
      scripts: (proj.scripts ?? []).map((d) =>
        d.id === docId ? { ...d, versions: [...d.versions, version], activeVersionId: version.id, updatedAt: now } : d,
      ),
    });
  } else {
    useDirector.getState().updateProject(projectId, {
      scripts: [{ id: uid(10), title: "项目剧本", status: "official", versions: [version], activeVersionId: version.id, origin: "ai-director" as const, createdAt: now, updatedAt: now }],
    });
  }
  return version.id;
}

/** 应用角色提案：写入角色修订（rev+1；受影响片段由角色库按 rev 差异提示，不静默改提示词） */
export function applyCharacterProposal(projectId: string, characterId: string, continuity: string): void {
  const proj = useDirector.getState().getById(projectId);
  if (!proj) return;
  useDirector.getState().updateProject(projectId, {
    characters: proj.characters.map((c) =>
      c.id === characterId ? { ...c, continuity, rev: (c.rev ?? 1) + 1, updatedAt: Date.now() } : c,
    ),
  });
}

/** 应用片段提案：改摘要/对白（不动 promptFinalOverride 锁定稿） */
export function applyShotProposal(
  projectId: string,
  segmentId: string,
  patch: { summary?: string; dialogue?: string[]; continuityIn?: string },
): void {
  useDirector.getState().patchSegment(projectId, segmentId, patch);
}

/** 应用提示词提案：写 promptOverride（最终锁定稿 promptFinalOverride 永不被 AI 静默改写） */
export function applyPromptProposal(projectId: string, segmentId: string, prompt: string): void {
  useDirector.getState().patchSegment(projectId, segmentId, { promptOverride: prompt });
}


const EMPTY_PROMPT = "（空，尚未精炼）";
function promptTarget(projectId: string, segmentId: string) {
  const state = useDirector.getState(), projects = state.projects.filter(p => p.id === projectId), project = projects[0];
  const targets = project?.scenes.flatMap(scene => scene.segments.filter(segment => segment.id === segmentId).map(segment => ({ scene, segment }))) ?? [];
  if (!state.loaded || projects.length !== 1 || targets.length !== 1) throw Error("提示词原项目或片段缺失、不唯一或尚未载入");
  const { scene, segment } = targets[0];
  if (segment.locks?.executionEn || segment.promptFinalOverride) throw Error("执行稿已锁定，未采用提示词提案");
  return { project, scene, segment };
}
function promptBaseFor(project: DirectorProject, segmentId: string) {
  const matches = project.scenes.flatMap(scene => scene.segments.filter(segment => segment.id === segmentId).map(segment => ({ scene, segment })));
  if (matches.length !== 1) throw Error("提示词片段归属不唯一");
  const { scene, segment } = matches[0];
  return JSON.stringify({ projectId: project.id, boardId: project.boardId, nodeId: project.nodeId, sceneId: scene.id, sceneLocation: scene.location, sceneContinuity: scene.continuityRule, projectInput: directorProjectSignature(project), segment });
}
export function capturePromptProposalBase(projectId: string, segmentId: string): string {
  const { project } = promptTarget(projectId, segmentId); return promptBaseFor(project, segmentId);
}
/** 审阅和应用比较同一完整提案，不能用序号、摘要或前400字代替。 */
export function promptProposalIdentity(p: AgentProposal): string {
  return JSON.stringify([p.id, p.projectId, p.targetId, p.kind, p.title, p.summary, p.before, p.after, p.from, p.createdAt, p.promptBase, p.promptConversation]);
}
export function readPromptProposalReview(id: string) {
  const proposals = useAgentProposals.getState().proposals.filter(p => p.id === id), proposal = proposals[0];
  if (proposals.length !== 1 || proposal.kind !== "prompt" || !proposal.targetId || proposal.status === "rejected") throw Error("原提示词提案不存在、不唯一或已驳回");
  const { project, scene, segment } = promptTarget(proposal.projectId, proposal.targetId), base = promptBaseFor(project, segment.id);
  let position: "before" | "after" = "before";
  if (proposal.status === "applied" || proposal.promptSaveState === "unconfirmed" || proposal.promptSaveState === "saving") {
    if (proposal.promptAppliedBase && base === proposal.promptAppliedBase && segment.promptOverride === proposal.after) position = "after";
    // 原intent落盘与原项目patch是两个提交边界；只按完整原基线证明未写入，不能把未知状态自动当成功。
    else if (proposal.status === "pending" && proposal.promptBase && base === proposal.promptBase && (proposal.before === EMPTY_PROMPT ? segment.promptOverride === undefined : segment.promptOverride === proposal.before)) position = "before";
    else throw Error("上次提示词采用结果已变化，不能重写或冒认成功");
  } else if (proposal.promptBase ? base !== proposal.promptBase : proposal.before === EMPTY_PROMPT || proposal.before !== segment.promptOverride) {
    throw Error("提案后原项目、片段或正文发生变化，请重新审阅新稿");
  }
  return { proposal, project, scene, segment, base, position, identity: promptProposalIdentity(proposal), index: project.scenes.flatMap(s => s.segments).findIndex(s => s.id === segment.id) + 1 };
}
function setPromptSave(id: string, patch: Partial<AgentProposal>) {
  useAgentProposals.setState(s => ({ proposals: s.proposals.map(p => p.id === id ? { ...p, ...patch } : p) }));
  queuePromptProposals();
}
/** 原UI与对话共用：CAS → 原patch → 原保存队列 → 实际状态复核，不调用模型。 */
export async function applyReviewedPromptProposal(id: string, identity: string, signal: AbortSignal, expectedRuns?: string) {
  await initAgentProposals();
  signal.throwIfAborted();
  if (promptApplications.has(id)) throw Error("本提示词提案正在采用或保存，请等待原结果");
  promptApplications.add(id);
  let published = false;
  try {
    let review = readPromptProposalReview(id);
    if (review.identity !== identity) throw Error("提示词提案内容已变化，请重新审阅");
    const { withAgentDirectorPromptDraft } = await import("../agentRuntime/directorBridge"); signal.throwIfAborted();
    return await withAgentDirectorPromptDraft(review.project.id, review.segment.id, review.proposal.after, signal, expectedRuns, async ({ check, recheck }) => {
      signal.throwIfAborted(); check(); review = readPromptProposalReview(id);
      if (review.identity !== identity) throw Error("采用前提示词提案或原稿发生变化");
      if (review.proposal.status === "applied") return { status: "applied" as const, projectId: review.project.id, segmentId: review.segment.id, proposalId: id, modelsAdded: 0 as const, reused: true };
      const recovering = review.position === "after";
      const expectedAfter = recovering ? review.proposal.promptAppliedBase! : promptBaseFor({ ...review.project, scenes: review.project.scenes.map(scene => ({ ...scene, segments: scene.segments.map(s => s.id === review.segment.id ? { ...s, promptOverride: review.proposal.after } : s) })) }, review.segment.id);
      setPromptSave(id, { promptSaveState: "saving", promptAppliedBase: expectedAfter });
      await flushAgentProposals(); signal.throwIfAborted(); check();
      const durableIntent = readPromptProposalReview(id);
      if (durableIntent.identity !== identity || durableIntent.position !== (recovering ? "after" : "before") || durableIntent.proposal.promptSaveState !== "saving" || durableIntent.proposal.promptAppliedBase !== expectedAfter) throw Error("保存原意图期间提案或原目标变化，未再次写入");
      published = true;
      if (!recovering) applyPromptProposal(review.project.id, review.segment.id, review.proposal.after);
      if (capturePromptProposalBase(review.project.id, review.segment.id) !== expectedAfter) throw Error("提示词写入后目标变化，保存尚待核对");
      await flushDirectorProjects(); signal.throwIfAborted(); await recheck(); check();
      const current = readPromptProposalReview(id);
      if (current.identity !== identity || current.base !== expectedAfter) throw Error("保存期间原稿或提案变化，未标记采用");
      setPromptSave(id, { status: "applied", appliedAt: Date.now(), promptSaveState: "committed" });
      await flushAgentProposals(); signal.throwIfAborted();
      await recheck(); check();
      const saved = readPromptProposalReview(id);
      if (saved.identity !== identity || saved.base !== expectedAfter || saved.position !== "after" || saved.proposal.status !== "applied" || saved.proposal.promptSaveState !== "committed") throw Error("最终保存期间原稿或提案发生变化，采用结果待核对");
      return { status: "applied" as const, projectId: current.project.id, segmentId: current.segment.id, proposalId: id, modelsAdded: 0 as const, reused: recovering };
    });
  } catch (error) {
    if (published) {
      setPromptSave(id, { status: "pending", appliedAt: undefined, promptSaveState: "unconfirmed" });
      let pendingSaved = true; try { await flushAgentProposals(); } catch { pendingSaved = false; }
      throw Error(`提示词更改已保留，保存或结果尚未确认，未标记采用；不会自动重写或生成。${pendingSaved ? "" : "待核状态也未能保存。"}${error instanceof Error ? error.message : String(error)}`);
    }
    throw error;
  } finally { promptApplications.delete(id); }
}
