import { loadJSONChecked, saveJSON } from "../persist";
import { uid } from "../utils";

export type CanvasConversationScope = { workspace: string; boardId: string; check: () => void; showLegacy?: boolean };
export type ConversationEntry = { id: string; title: string; updatedAt: number; checkpoint?: true };
export type CanvasConversationIndex = { schemaVersion: 1; activeId: string; entries: ConversationEntry[] };
export type ConversationKind = "assistant" | "codex";

const validId = /^[A-Za-z0-9_-]{1,128}$/;

export function canvasConversationKey(scope: CanvasConversationScope): string {
  const [kind, id] = scope.workspace.split(":");
  if (!validId.test(scope.boardId) || (scope.workspace !== "local" && (!["user", "team"].includes(kind) || !validId.test(id ?? "")))) {
    throw Error("画布或工作空间编号无效，无法载入对话");
  }
  return scope.workspace.replace(":", ".") + "." + scope.boardId;
}

export function newConversationEntry(): ConversationEntry {
  return { id: uid(18), title: "新对话", updatedAt: Date.now() };
}

export function conversationThreadFile(kind: ConversationKind, id: string): string {
  if (!validId.test(id)) throw Error("对话编号无效");
  return `${kind}-thread-${id}.json`;
}

export async function loadCanvasConversationIndex(kind: ConversationKind, scope: CanvasConversationScope): Promise<CanvasConversationIndex> {
  scope.check();
  const saved = await loadJSONChecked<CanvasConversationIndex>(`${kind}-history.json`, canvasConversationKey(scope));
  scope.check();
  if (!saved.ok) throw Error("读取对话列表失败，原历史已保留");
  if (saved.value === null) {
    const entry = newConversationEntry();
    return { schemaVersion: 1, activeId: entry.id, entries: [entry] };
  }
  const index = saved.value;
  if (index.schemaVersion !== 1 || !Array.isArray(index.entries)
    || !index.entries.every(entry => entry && typeof entry.id === "string" && validId.test(entry.id)
      && typeof entry.title === "string" && Number.isSafeInteger(entry.updatedAt) && entry.updatedAt >= 0
      && (entry.checkpoint === undefined || entry.checkpoint === true))
    || new Set(index.entries.map(entry => entry.id)).size !== index.entries.length
    || !index.entries.some(entry => entry.id === index.activeId)) throw Error("对话列表格式不完整，原历史已保留");
  return index;
}

export async function saveCanvasConversationIndex(kind: ConversationKind, scope: CanvasConversationScope, index: CanvasConversationIndex) {
  scope.check();
  await saveJSON(`${kind}-history.json`, canvasConversationKey(scope), index, { throwOnError: true });
  scope.check();
}

export function titleFromMessage(text: string | undefined): string | undefined {
  return text?.replace(/\s+/g, " ").trim().slice(0, 48) || undefined;
}
