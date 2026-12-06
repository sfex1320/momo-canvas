import { useCallback, useEffect, useRef, useState } from "react";
import { assistantScopeForCanvas } from "../../platform/assistantScope";
import { canvasConversationKey, conversationThreadFile, loadCanvasConversationIndex, newConversationEntry, saveCanvasConversationIndex, titleFromMessage, type CanvasConversationIndex, type CanvasConversationScope } from "../../core/agentRuntime/canvasConversationIndex";
import { createAgentConversationJournal, type AgentConversationSnapshot } from "../../core/agentRuntime/conversationJournal";
import { errMsg, uid } from "../../core/utils";
import type { CodexTextMessage } from "../../core/codexBridge";

type OpenThread = {
  scope: CanvasConversationScope;
  index: CanvasConversationIndex;
  snapshot: AgentConversationSnapshot;
  journal: ReturnType<typeof createAgentConversationJournal>;
};

// A quick close/reopen waits for the previous side panel to finish saving the same canvas.
const pendingWrites = new Map<string, Promise<void>>();

export function useCodexChatHistory(boardId: string) {
  const thread = useRef<OpenThread | undefined>(undefined);
  const generation = useRef(0);
  const [view, setView] = useState<OpenThread>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const open = useCallback(async (choice?: string) => {
    const request = ++generation.current;
    setLoading(true);
    setError("");
    try {
      const scope = assistantScopeForCanvas(boardId);
      const key = canvasConversationKey(scope);
      await pendingWrites.get(key);
      if (generation.current !== request) return;
      const index = await loadCanvasConversationIndex("codex", scope);
      if (generation.current !== request) return;
      const added = choice === "new" ? newConversationEntry() : undefined;
      const id = added?.id ?? choice ?? index.activeId;
      const entry = added ?? index.entries.find(item => item.id === id);
      if (!entry) throw Error("这条 Codex 对话已不可用");
      if (thread.current?.snapshot.conversationId === id) return;
      const candidate: OpenThread = {
        scope,
        index: { ...index, activeId: id, entries: added ? [added, ...index.entries] : index.entries },
        snapshot: { conversationId: id, messages: [], summary: "", summaryUpto: 0, running: false },
        journal: createAgentConversationJournal(() => candidate.snapshot, message => {
          if (thread.current === candidate) setError(message ?? "");
        }, { file: conversationThreadFile("codex", id), check: scope.check }),
      };
      try {
        const restored = await candidate.journal.load();
        if (candidate.journal.failed() || (!restored && entry.checkpoint) || (restored && restored.conversationId !== id)) throw Error("无法恢复这条 Codex 对话，原记录已保留");
        if (generation.current !== request) return;
        candidate.snapshot = restored ?? candidate.snapshot;
        if (choice) await saveCanvasConversationIndex("codex", scope, candidate.index);
        if (generation.current !== request) return;
        thread.current?.journal.dispose();
        thread.current = candidate;
        setView(candidate);
      } finally { if (thread.current !== candidate) candidate.journal.dispose(); }
    } catch (cause) {
      if (request === generation.current) setError(errMsg(cause));
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, [boardId]);

  useEffect(() => {
    setView(undefined);
    void open();
    return () => {
      generation.current++;
      const previous = thread.current;
      thread.current = undefined;
      if (previous) {
        const pending = pendingWrites.get(canvasConversationKey(previous.scope));
        if (pending) void pending.finally(() => previous.journal.dispose());
        else previous.journal.dispose();
      }
    };
  }, [open]);

  async function append(message: CodexTextMessage, id: string) {
    const current = thread.current;
    if (!current || current.snapshot.conversationId !== id) throw Error("Codex 对话已切换");
    current.scope.check();
    current.snapshot = { ...current.snapshot, messages: [...current.snapshot.messages, { ...message, id: uid(), time: Date.now() }] };
    setView({ ...current });
    const key = canvasConversationKey(current.scope);
    const write = (pendingWrites.get(key) ?? Promise.resolve()).then(async () => {
      await current.journal.flush();
      const entry = current.index.entries.find(item => item.id === id);
      if (!entry || entry.checkpoint) return;
      const title = titleFromMessage(current.snapshot.messages.find(item => item.role === "user")?.text) ?? "新对话";
      const index: CanvasConversationIndex = { ...current.index, entries: current.index.entries.map(item => item.id === id
        ? { ...item, title, updatedAt: Date.now(), checkpoint: true } : item) };
      await saveCanvasConversationIndex("codex", current.scope, index);
      current.index = index;
      if (thread.current === current) setView({ ...current });
    });
    const pending = write.catch(() => {});
    pendingWrites.set(key, pending);
    void pending.then(() => { if (pendingWrites.get(key) === pending) pendingWrites.delete(key); });
    await write;
  }

  return { id: view?.snapshot.conversationId, messages: view?.snapshot.messages ?? [], history: view?.index.entries ?? [], loading, error, open, append };
}
