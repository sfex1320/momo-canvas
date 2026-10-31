/**
 * 提示词历史/收藏：生成成功时自动记录用过的提示词；可收藏置顶、搜索、一键回填。
 *  保留最近 10 条（重复文本只提升时间），收藏仅在这十条中置顶。
 */
import { create } from "zustand";
import { loadJSON, saveJSON } from "../persist";
import { uid } from "../utils";

export type PromptHistItem = {
  id: string;
  text: string;
  ts: number;
  pin: boolean;
};

export const PROMPT_HISTORY_LIMIT = 10;

type PromptHistState = {
  items: PromptHistItem[];
  loaded: boolean;
  init: () => Promise<void>;
  /** 记录一次使用（重复文本提升时间不重复入库） */
  record: (text: string) => void;
  togglePin: (id: string) => void;
  remove: (id: string) => void;
  clear: () => void;
};

let initOnce: Promise<void> | null = null;
const save = (items: PromptHistItem[]) => void saveJSON("prompt-history.json", "v1", items);

export const usePromptHist = create<PromptHistState>((set, get) => ({
  items: [],
  loaded: false,

  init: () =>
    (initOnce ??= (async () => {
      const saved = await loadJSON<PromptHistItem[]>("prompt-history.json", "v1");
      const items = [...(saved ?? [])].sort((a, b) => b.ts - a.ts).slice(0, PROMPT_HISTORY_LIMIT);
      if (saved && saved.length > PROMPT_HISTORY_LIMIT) {
        // 收紧旧历史前留一份本机备份，避免旧收藏无法找回。
        await saveJSON("prompt-history-before-limit.json", "v1", saved);
        await saveJSON("prompt-history.json", "v1", items);
      }
      set({ items, loaded: true });
    })()),

  record: (text) => {
    const t = text.trim();
    if (!t || t.length < 4) return;
    const items = get().items;
    const hit = items.find((i) => i.text === t);
    let next: PromptHistItem[];
    if (hit) {
      next = [{ ...hit, ts: Date.now() }, ...items.filter((i) => i.id !== hit.id)];
    } else {
      next = [{ id: uid(8), text: t, ts: Date.now(), pin: false }, ...items];
    }
    next = next.sort((a, b) => b.ts - a.ts).slice(0, PROMPT_HISTORY_LIMIT);
    set({ items: next });
    save(next);
  },

  togglePin: (id) => {
    const next = get().items.map((i) => (i.id === id ? { ...i, pin: !i.pin } : i));
    set({ items: next });
    save(next);
  },

  remove: (id) => {
    const next = get().items.filter((i) => i.id !== id);
    set({ items: next });
    save(next);
  },

  clear: () => {
    const next = get().items.filter((i) => i.pin);
    set({ items: next });
    save(next);
  },
}));
