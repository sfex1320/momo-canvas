import { create } from "zustand";
import { invoke, Channel } from "@tauri-apps/api/core";
import { isTauri, errMsg } from "../utils";
import type { LocalAsrStatus, LocalAsrProgress } from "../types";

type State = {
  status?: LocalAsrStatus; loaded: boolean; error: string; taskId?: string; progress?: LocalAsrProgress;
  init: () => Promise<void>; refresh: () => Promise<void>;
  bind: (input: {modelPath?: string; executable?: string}) => Promise<LocalAsrStatus>;
  install: (presetId: string) => Promise<LocalAsrStatus>;
  cancel: () => Promise<void>;
};
let initOnce: Promise<void> | undefined;
export const useLocalAsr = create<State>((set, get) => ({
  loaded: false, error: "",
  init: () => initOnce ??= get().refresh(),
  refresh: async () => {
    if (!isTauri) { set({ loaded: true }); return; }
    try { set({ status: await invoke<LocalAsrStatus>("local_asr_status"), loaded: true, error: "" }); }
    catch (e) { set({ loaded: true, error: errMsg(e) }); }
  },
  bind: async input => {
    const status = await invoke<LocalAsrStatus>("local_asr_bind", input);
    set({ status, error: "" }); return status;
  },
  install: async presetId => {
    if (get().taskId) throw new Error("已有模型正在下载");
    const taskId = crypto.randomUUID();
    const onEvent = new Channel<LocalAsrProgress>();
    onEvent.onmessage = progress => { if (get().taskId === taskId) set({ progress }); };
    set({ taskId, error: "", progress: { stage: "连接官方下载源…", received: 0, total: 0 } });
    try {
      const status = await invoke<LocalAsrStatus>("local_asr_install", { taskId, presetId, onEvent });
      set({ status }); return status;
    } catch (e) { set({ error: errMsg(e) }); throw e; }
    finally { set({ taskId: undefined, progress: undefined }); }
  },
  cancel: async () => { const taskId = get().taskId; if (taskId) { set({ progress: { stage: "正在停止…", received: 0, total: 0 } }); await invoke("local_asr_cancel", { taskId }); } },
}));
