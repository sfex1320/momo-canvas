import { create } from "zustand";
import { cleanMockSelections } from "../mockProviderPolicy";
import { uid } from "../utils";
import { loadJSON, saveJSON } from "../persist";
import type { AgentMediaAttachment, AgentMsg, AgentStep, AgentStepKind } from "../types";
import { AGENT_ASSISTANT_ROUTING_ERROR, AGENT_ASSISTANT_LOCAL_SCOPE_ERROR, agentAssistantPreferencesError, normalizeAgentAssistantPreferences, type AgentAssistantPreferences } from "../agentRuntime/preferences";
import { createAgentConversationJournal, type AgentConversationSnapshot } from "../agentRuntime/conversationJournal";
import { canvasConversationKey, conversationThreadFile, loadCanvasConversationIndex, newConversationEntry, saveCanvasConversationIndex, titleFromMessage, type CanvasConversationIndex, type CanvasConversationScope, type ConversationEntry } from "../agentRuntime/canvasConversationIndex";

/** 助手偏好与对话检查点分别落盘，不把正文混入模型配置。 */
type AgentPrefs = {
  /** 仅保存会话身份用于续接原任务，不保存聊天正文。 */
  conversationId?: string;
  modelId?: string;
  imageModelId?: string;
  videoModelId?: string;
  mode?: "chat" | "agent" | "edit";
  webSearch?: boolean;
  /** 思考模式（仅创作助手生效；Ollama / 本地 GGUF 等支持思考的模型） */
  thinkingOn?: boolean;
  autonomousPrefs?: AgentAssistantPreferences;
  autonomousPrefsError?: string;
  panelWidth?: number;
};
const PREF_FILE = "agent-prefs.json";
const panelWidth = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? Math.max(320, Math.min(720, Math.round(value))) : 400;
let initPrefsPromise: Promise<void> | undefined;

/**
 * 选择器可能在很短时间内连续改三个角色。saveJSON 在 Tauri 下包含异步外置化与落盘，
 * 若并发写同一个文件，较早的旧快照反而可能最后完成并覆盖新选择；串行队列保证提交顺序就是落盘顺序。
 */
const prefsOwner = {};
const prefsSlotKey = Symbol.for('momo.agent-preferences.v1');
type PrefsSlot = { owner: object; chain: Promise<void> };
const prefSlots = globalThis as typeof globalThis & { [prefsSlotKey]?: PrefsSlot };
const prefsSlot = prefSlots[prefsSlotKey] ?? { owner: prefsOwner, chain: Promise.resolve() };
const previousPrefsWrites = prefsSlot.chain;
prefSlots[prefsSlotKey] = prefsSlot; prefsSlot.owner = prefsOwner;
const editedPrefs = new Set<keyof AgentPrefs>();
let prefsLoadPromise: Promise<AgentPrefs | null> | undefined;

/** 偏好可在热更新后单独恢复，不能为保存模型选择而重载正在进行的对话。 */
function hydratePrefs(): Promise<AgentPrefs | null> {
  return prefsLoadPromise ??= (async () => {
    await previousPrefsWrites;
    const saved = await loadJSON<AgentPrefs>(PREF_FILE, "v1");
    const p = import.meta.env?.DEV ? saved : cleanMockSelections(saved);
    if (prefsSlot.owner !== prefsOwner) return null;
    if (p) {
      const restored: Partial<AgentState> = {
        modelId: p.modelId, imageModelId: p.imageModelId, videoModelId: p.videoModelId, panelWidth: panelWidth(p.panelWidth),
        // 用户显式关过的开关也完整恢复。
        webSearch: p.webSearch ?? true, thinkingOn: p.thinkingOn ?? true,
        autonomousPrefs: normalizeAgentAssistantPreferences(p.autonomousPrefs),
        autonomousPrefsError: agentAssistantPreferencesError(p.autonomousPrefs) ?? (p.autonomousPrefsError === AGENT_ASSISTANT_LOCAL_SCOPE_ERROR ? AGENT_ASSISTANT_LOCAL_SCOPE_ERROR : p.autonomousPrefsError ? AGENT_ASSISTANT_ROUTING_ERROR : undefined),
      };
      for (const key of editedPrefs) delete restored[key as keyof typeof restored];
      useAgent.setState(restored);
    }
    return p;
  })();
}

/** 写回选择（模型/模式/联网开关/思考开关），对话内容不落盘 */
function savePrefs(get: () => AgentState, required = false): Promise<void> {
  const save = async () => {
    // 启动时先读取未触碰的旧选择；不能用尚未载入的 undefined 覆盖图片和视频模型。
    await hydratePrefs();
    if (prefsSlot.owner !== prefsOwner) { if (required) throw Error('模型偏好页面已更新，请在当前页面重试'); return; }
    const { conversationId, modelId, imageModelId, videoModelId, mode, webSearch, thinkingOn, autonomousPrefs, autonomousPrefsError, panelWidth } = get();
    const snapshot = { ...(canvasConversation ? {} : { conversationId }), modelId, imageModelId, videoModelId, mode, webSearch, thinkingOn, autonomousPrefs: normalizeAgentAssistantPreferences(autonomousPrefs), autonomousPrefsError, panelWidth } satisfies AgentPrefs;
    await saveJSON(PREF_FILE, "v1", snapshot, { throwOnError: required });
  };
  const pending = prefsSlot.chain.then(save, save);
  prefsSlot.chain = pending.catch(() => {
    /* 偏好保存失败不打断当前对话；下次选择会继续从新快照写入 */
  });
  return required ? pending : prefsSlot.chain;
}

/** 待确认原提案前保存会话身份；沿原偏好队列，写失败不能冒称可冷恢复。 */
export async function saveAgentConversationIdentity(): Promise<void> {
  const id = useAgent.getState().conversationId;
  await flushAgentConversation();
  await savePrefs(useAgent.getState, true);
  if (useAgent.getState().conversationId !== id) throw Error("保存确认归属期间对话已变化");
}

type AgentState = {
  /** 当前对话的稳定身份；切换模型保持，清空时更换，与文件任务/图片会话隔离。 */
  conversationId: string;
  messages: AgentMsg[];
  /** 本地会话加载/保存失败时保留原文件；下一次模型调用前必须核对。 */
  conversationError?: string;
  conversationBoardId?: string;
  requestedConversationBoardId?: string;
  conversationLoading: boolean;
  conversations: ConversationEntry[];
  legacyMessages: AgentMsg[];
  flushConversation: () => Promise<void>;
  draft: string;
  /** 待发送的参考图（dataURL） */
  attachments: string[];
  /** 本轮待发送的视频参考（持久素材地址）。 */
  mediaAttachments: AgentMediaAttachment[];
  /** 用户选择的助手宽度；窗口约束仅在显示时处理。 */
  panelWidth: number;
  referenceMode: "auto" | "none";
  running: boolean;
  /** 对话模型复合键「providerId::model」，空 = 角色默认 */
  modelId?: string;
  /** Agent/画布生图用的绘画模型复合键，空 = 角色默认 */
  imageModelId?: string;
  /** Agent 生视频用的视频模型复合键，空 = 角色默认 */
  videoModelId?: string;
  /** 面板模式：chat = 多模态聊天（完善想法/提示词）；agent = 自动搜资料出图出片 */
  mode: "chat" | "agent" | "edit";
  /** 聊天模式：发送前先联网搜索 */
  webSearch: boolean;
  /** 思考模式开关（仅创作助手生效；关闭时给支持思考的模型下发禁用思考指令） */
  thinkingOn: boolean;
  /** 仅作为新目标的默认值；不回填或修改已有任务。 */
  autonomousPrefs: AgentAssistantPreferences;
  /** 显式失效策略的持久阻断；不得静默改用其他模型。 */
  autonomousPrefsError?: string;
  /** 聊天上下文压缩：旧消息摘要（超出窗口的较早对话由模型自行压缩，保证多轮讨论不断片） */
  summary: string;
  /** 摘要已覆盖到的消息下标（不含）：压缩增量推进 */
  summaryUpto: number;
  /** 会话代次：清空对话时自增，用于丢弃在途的旧摘要压缩结果（否则陈旧下标会把新消息切没） */
  epoch: number;
  /** ask 动作挂起时的唤醒器：用户作答后继续循环 */
  resolver: ((answer: string) => void) | null;

  setDraft: (v: string) => void;
  addAttachments: (imgs: string[]) => void;
  removeAttachment: (i: number) => void;
  addMediaAttachments: (media: AgentMediaAttachment[]) => void;
  removeMediaAttachment: (i: number) => void;
  setPanelWidth: (width: number) => void;
  setModelId: (v?: string) => void;
  setImageModelId: (v?: string) => void;
  setVideoModelId: (v?: string) => void;
  /** 载入上次的模型/模式选择（应用启动时调一次） */
  initPrefs: () => Promise<void>;
  setMode: (m: "chat" | "agent" | "edit") => void;
  toggleWebSearch: () => void;
  toggleThinking: () => void;
  setAutonomousPrefs: (value: AgentAssistantPreferences) => void;
  setSummary: (s: string, upto: number) => void;
  clear: () => void;

  /* ---- 引擎内部使用 ---- */
  pushUser: (text: string, images: string[], media?: AgentMediaAttachment[]) => void;
  beginAssistant: (kind?: "chat" | "agent" | "edit") => string;
  updateMsg: (id: string, patch: Partial<AgentMsg>) => void;
  addStep: (msgId: string, kind: AgentStepKind, text: string) => string;
  setStep: (msgId: string, stepId: string, patch: Partial<AgentStep>) => void;
  appendResults: (msgId: string, results: AgentMsg["results"]) => void;
  /** 挂起循环，等用户作答；返回用户的选择/输入 */
  askQuestion: (msgId: string, text: string, options: string[]) => Promise<string>;
  answer: (msgId: string, answer: string) => void;
};

export const useAgent = create<AgentState>((set, get) => ({
  conversationId: uid(18),
  conversationLoading: false,
  conversations: [],
  legacyMessages: [],
  messages: [],
  draft: "",
  attachments: [],
  mediaAttachments: [],
  panelWidth: 400,
  referenceMode: "auto",
  running: false,
  modelId: undefined,
  imageModelId: undefined,
  videoModelId: undefined,
  mode: "agent",
  // 默认开启：联网是创作助手的核心能力；模型自带联网时优先用模型自己的（不额外花钱），
  // 不支持的家族走内置搜索接口，未配置时自动降级直接回答。面板上可一键关闭
  webSearch: true,
  thinkingOn: true,
  autonomousPrefs: normalizeAgentAssistantPreferences(undefined),
  summary: "",
  summaryUpto: 0,
  epoch: 0,
  resolver: null,
  flushConversation: () => flushAgentConversation(),

  setDraft: (v) => set({ draft: v }),
  addAttachments: (imgs) => set((s) => ({ attachments: [...new Set([...s.attachments, ...imgs])].slice(0, 6), referenceMode: "auto" })),
  removeAttachment: (i) => set((s) => ({ attachments: s.attachments.filter((_, x) => x !== i) })),
  addMediaAttachments: (media) => {
    if (!Array.isArray(media) || media.some(item => !item || item.kind !== 'video' || typeof item.src !== 'string' || !item.src.trim() || /^(?:blob:|data:)/i.test(item.src) || typeof item.name !== 'string' || (item.dur !== undefined && (!Number.isFinite(item.dur) || item.dur < 0)))) throw Error('请添加已保存的视频素材');
    set((s) => ({ mediaAttachments: [...new Map([...s.mediaAttachments, ...media].map(item => [item.src, { ...item }])).values()].slice(0, 3) }));
  },
  removeMediaAttachment: (i) => set((s) => ({ mediaAttachments: s.mediaAttachments.filter((_, x) => x !== i) })),
  setPanelWidth: (width) => {
    editedPrefs.add('panelWidth');
    set({ panelWidth: panelWidth(width) });
    savePrefs(get);
  },
  setModelId: (v) => {
    editedPrefs.add('modelId');
    set({ modelId: v });
    savePrefs(get);
  },
  setImageModelId: (v) => {
    editedPrefs.add('imageModelId');
    set({ imageModelId: v });
    savePrefs(get);
  },
  setVideoModelId: (v) => {
    editedPrefs.add('videoModelId');
    set({ videoModelId: v });
    savePrefs(get);
  },

  initPrefs: () => initPrefsPromise ??= (async () => {
    const before = get(), revision = journal.revision();
    const p = await hydratePrefs();
    if (prefsSlot.owner !== prefsOwner) return;
    const history = await journal.load();
    if (!journal.current()) return;
    if (journal.revision() !== revision || get().epoch !== before.epoch || get().conversationId !== before.conversationId || get().messages !== before.messages) {
      journal.changed();
      return;
    }
    hydratingJournal = true;
    try { set({
      ...(p ? {
      conversationId: typeof p.conversationId === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(p.conversationId) ? p.conversationId : get().conversationId,
      // 旧版模式不再决定界面入口；所有新会话统一按本轮自然语言选择动作。
      mode: "agent",
      } : {}),
      ...(history ?? {}),
      running: false,
      resolver: null,
    }); } finally { hydratingJournal = false; }
  })(),
  setMode: (m) => {
    set({ mode: m });
    savePrefs(get);
  },
  toggleWebSearch: () => {
    editedPrefs.add('webSearch');
    set((s) => ({ webSearch: !s.webSearch }));
    savePrefs(get);
  },
  toggleThinking: () => {
    editedPrefs.add('thinkingOn');
    set((s) => ({ thinkingOn: !s.thinkingOn }));
    savePrefs(get);
  },
  setAutonomousPrefs: (value) => {
    editedPrefs.add('autonomousPrefs'); editedPrefs.add('autonomousPrefsError');
    const error = agentAssistantPreferencesError(value);
    set(error ? { autonomousPrefsError: error } : { autonomousPrefs: normalizeAgentAssistantPreferences(value), autonomousPrefsError: undefined });
    savePrefs(get);
  },
  setSummary: (summary, upto) => set({ summary, summaryUpto: upto }),
  clear: () => {
    if (canvasConversation) { void startNewAgentConversation().catch(() => {}); return; }
    set((s) => ({
      conversationId: uid(18),
      messages: [],
      draft: "",
      attachments: [],
      mediaAttachments: [],
      referenceMode: "auto",
      resolver: null,
      running: false,
      summary: "",
      summaryUpto: 0,
      epoch: s.epoch + 1,
    }));
    savePrefs(get);
  },

  pushUser: (text, images, media) =>
    set((s) => ({
      referenceMode: "auto",
      messages: [
        ...s.messages,
        { id: uid(), role: "user", text, images: images.length ? images : undefined, media: media?.length ? media.map(item => ({ ...item })) : undefined, referenceMode: s.referenceMode, time: Date.now() },
      ],
    })),

  beginAssistant: (kind) => {
    // 第一次委托前保留同一会话身份；重开应用后无需从名称或其他场景猜原run。
    savePrefs(get);
    const id = uid();
    set((s) => ({
      messages: [
        ...s.messages,
        { id, role: "assistant", text: "", steps: [], results: [], kind: kind ?? s.mode, time: Date.now() },
      ],
    }));
    return id;
  },

  updateMsg: (id, patch) =>
    set((s) => ({ messages: s.messages.map((m) => (m.id === id ? { ...m, ...patch } : m)) })),

  addStep: (msgId, kind, text) => {
    const sid = uid(6);
    set((s) => ({
      messages: s.messages.map((m) =>
        m.id === msgId ? { ...m, steps: [...(m.steps ?? []), { id: sid, kind, text, status: "running" }] } : m,
      ),
    }));
    return sid;
  },

  setStep: (msgId, stepId, patch) =>
    set((s) => ({
      messages: s.messages.map((m) =>
        m.id === msgId
          ? { ...m, steps: (m.steps ?? []).map((st) => (st.id === stepId ? { ...st, ...patch } : st)) }
          : m,
      ),
    })),

  appendResults: (msgId, results) =>
    set((s) => ({
      messages: s.messages.map((m) =>
        m.id === msgId ? { ...m, results: [...(m.results ?? []), ...(results ?? [])] } : m,
      ),
    })),

  askQuestion: (msgId, text, options) =>
    new Promise<string>((resolve) => {
      set((s) => ({
        resolver: resolve,
        messages: s.messages.map((m) => (m.id === msgId ? { ...m, question: { text, options } } : m)),
      }));
    }),

  answer: (msgId, answer) => {
    const state = get();
    const pending = [...state.messages].reverse().find(m => m.question && m.question.answer === undefined);
    if (!pending || pending.id !== msgId || !state.resolver) return;
    const r = state.resolver;
    set((s) => ({
      resolver: null,
      messages: s.messages.map((m) =>
        m.id === msgId && m.question ? { ...m, question: { ...m.question, answer } } : m,
      ),
    }));
    r?.(answer);
  },
}));

let hydratingJournal = false;
const journal = createAgentConversationJournal(() => useAgent.getState(), conversationError => useAgent.setState({conversationError}));
type OpenCanvasConversation = {
  key: string;
  scope: CanvasConversationScope;
  index: CanvasConversationIndex;
  snapshot: AgentConversationSnapshot;
  journal: ReturnType<typeof createAgentConversationJournal>;
  writes: Promise<void>;
};
let canvasConversation: OpenCanvasConversation | undefined;
let canvasTransition: Promise<void> = Promise.resolve();
let transitionVersion = 0;

async function saveCanvasConversation(entry: OpenCanvasConversation) {
  const pending = entry.writes.then(async () => {
    entry.scope.check();
    await entry.journal.flush();
    const state = canvasConversation === entry ? useAgent.getState() : entry.snapshot;
    const first = state.messages.find(message => message.role === "user");
    const title = titleFromMessage(first?.text) ?? (first ? "素材对话" : "新对话");
    const previous = entry.index.entries.find(row => row.id === state.conversationId);
    if (!previous || (previous.checkpoint && previous.title === title)) return;
    const next = { ...entry.index, entries: entry.index.entries.map(row => row.id === state.conversationId
      ? { ...row, title, updatedAt: Date.now(), checkpoint: true as const } : row) };
    await saveCanvasConversationIndex("assistant", entry.scope, next);
    entry.index = next;
    if (canvasConversation === entry) useAgent.setState({ conversations: next.entries });
  });
  entry.writes = pending.catch(() => {});
  await pending;
}

/** Indexes are canvas-local. Previous transcripts stay readable and never become prompts on another canvas. */
export function openAgentCanvasConversation(scope: CanvasConversationScope, choice?: string | "new"): Promise<void> {
  const version = ++transitionVersion;
  useAgent.setState({ conversationLoading: true, requestedConversationBoardId: scope.boardId });
  const task = canvasTransition.then(async () => {
    if (version !== transitionVersion) return;
    const key = canvasConversationKey(scope);
    const previous = canvasConversation;
    if (previous) await saveCanvasConversation(previous);
    else await useAgent.getState().initPrefs();
    if (version !== transitionVersion) return;
    const existing = previous?.key === key ? previous.index : await loadCanvasConversationIndex("assistant", scope);
    const added = choice === "new" ? newConversationEntry() : undefined;
    const id = added?.id ?? choice ?? existing.activeId;
    const selected = added ?? existing.entries.find(item => item.id === id);
    if (!selected) throw Error("这条对话已不可用，请重新打开历史列表");
    if (previous?.key === key && previous.snapshot.conversationId === id) return;

    const snapshot: AgentConversationSnapshot = { conversationId: id, messages: [], summary: "", summaryUpto: 0, running: false };
    const next: OpenCanvasConversation = {
      key, scope, snapshot, writes: Promise.resolve(),
      index: { ...existing, activeId: id, entries: added ? [added, ...existing.entries] : existing.entries },
      journal: createAgentConversationJournal(
        () => canvasConversation === next ? useAgent.getState() : next.snapshot,
        conversationError => { if (canvasConversation === next) useAgent.setState({ conversationError }); },
        { file: conversationThreadFile("assistant", id), check: scope.check },
      ),
    };
    let adopted = false;
    try {
      const restored = await next.journal.load();
      if (next.journal.failed() || (!restored && selected.checkpoint) || (restored && restored.conversationId !== id)) {
        throw Error("读取原对话失败，已保留对话记录");
      }
      if (version !== transitionVersion) return;
      if (choice) await saveCanvasConversationIndex("assistant", scope, next.index);
      if (version !== transitionVersion) return;
      scope.check();
      const prior = useAgent.getState();
      if (previous) {
        previous.snapshot = prior;
        previous.journal.dispose();
      } else {
        journal.dispose();
      }
      canvasConversation = next;
      adopted = true;
      hydratingJournal = true;
      try {
        useAgent.setState({
          ...(restored ?? snapshot), conversationBoardId: scope.boardId, conversations: next.index.entries,
          legacyMessages: !previous && scope.showLegacy ? prior.messages : prior.legacyMessages,
          conversationError: undefined, draft: "", attachments: [], mediaAttachments: [], referenceMode: "auto",
          resolver: null, running: false, epoch: prior.epoch + 1,
        });
      } finally { hydratingJournal = false; }
    } finally { if (!adopted) next.journal.dispose(); }
  });
  canvasTransition = task.catch(error => {
    if (version === transitionVersion) useAgent.setState({ conversationError: error instanceof Error ? error.message : "无法打开画布对话" });
  }).finally(() => {
    if (version === transitionVersion) useAgent.setState({ conversationLoading: false });
  });
  return task;
}

export async function selectAgentConversation(id: string) {
  if (canvasConversation) await openAgentCanvasConversation(canvasConversation.scope, id);
}

export async function startNewAgentConversation() {
  if (canvasConversation) await openAgentCanvasConversation(canvasConversation.scope, "new");
}

useAgent.subscribe((state, previous) => {
  if (!hydratingJournal && (state.conversationId !== previous.conversationId || state.messages !== previous.messages || state.summary !== previous.summary || state.summaryUpto !== previous.summaryUpto || state.running !== previous.running)) (canvasConversation?.journal ?? journal).changed();
});
/** 模型调用前/本轮结束后等待真实落盘；失败不能当作空会话继续覆盖。 */
export async function flushAgentConversation(): Promise<void> {
  if (canvasConversation) await saveCanvasConversation(canvasConversation);
  else await journal.flush();
}

export async function flushOpenAgentConversation(): Promise<void> {
  await canvasTransition;
  if (canvasConversation && useAgent.getState().messages.length) await saveCanvasConversation(canvasConversation);
}

/** 设置卡片与助手顶栏共用的一键选择，模型/模式原子更新并只保存一次。 */
export function selectCodexCreation() {
  editedPrefs.add('modelId'); editedPrefs.add('imageModelId');
  useAgent.setState({modelId:"codex-membership::codex-chat",imageModelId:"codex-membership::codex-image"});
  savePrefs(useAgent.getState);
}
