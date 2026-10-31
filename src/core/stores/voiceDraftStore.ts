import { create } from "zustand";

type VoiceDraft = {
  id: number;
  raw: string;
  normalized: string;
  polished?: string;
  status: "polishing" | "ready";
  warning?: string;
  baseline: string;
  appliedDraft?: string;
  conversationId: string;
  epoch: number;
};

/** 听写审阅独立于助手执行状态；只保留本轮原文，不持久化录音。 */
export const useVoiceDraft = create<{ draft: VoiceDraft | null }>(() => ({ draft: null }));
