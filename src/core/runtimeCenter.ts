import { create } from "zustand";
import { isTauri } from "./utils";
import { cloudApiBaseUrl, isWebCloudApp } from "../platform/env";
import defaults from "../../config/mirrors.default.json";
import { toast, useUi } from "./stores/uiStore";
import { loadMirrorConfig, normalizeMirrorConfig, resetMirrorConfig, saveMirrorConfig, type MirrorUserConfig } from "./mirrorConfig";

export type RuntimeEngineId = "localBridge" | "gpuUpscale" | "pythonCore" | "comfyCore" | "mediaTools";
export type RuntimeGpuInfo = {
  vendor: "nvidia" | "amd" | "intel" | "unknown";
  name: string;
  vramMb: number;
  supportsDirectMl: boolean;
  supportsCuda: boolean;
};
export type RuntimeMissingItem = {
  id: string;
  name: string;
  sizeBytes?: number;
  optional?: boolean;
};
export type RuntimeEngineStatus = {
  id?: RuntimeEngineId;
  name?: string;
  status: "ready" | "missing" | "partial" | "error";
  source?: "running_port" | "managed" | "system" | "custom" | "none";
  path?: string;
  detectedPath?: string;
  version?: string;
  summary?: string;
  missingComponents?: string[];
  missingItems?: RuntimeMissingItem[];
  estimatedDownloadMb?: number;
  message?: string;
};
export type RuntimeEnvSnapshot = {
  gpu?: RuntimeGpuInfo;
  bridgeCapabilities?: string[];
  engines: Record<RuntimeEngineId, RuntimeEngineStatus>;
};
export type ComfyBgStatus = {
  status: "stopped" | "starting" | "running" | "error" | "unavailable";
  managed?: boolean;
  online?: boolean;
  port?: number;
  pid?: number;
  workingDirectory?: string;
  logPath?: string;
  queueSize?: number;
  message?: string;
};
type DownloadStatus = "downloading" | "completed" | "cancelled" | "failed";
export type MirrorDownloadEvent = {
  engineId: RuntimeEngineId;
  status: DownloadStatus;
  stage?: string;
  downloadedBytes?: number;
  totalBytes?: number;
  bytesPerSecond?: number;
  mirrorId?: string;
  mirrorName?: string;
  mirrorUrl?: string;
  message?: string;
  error?: string;
};

type RawRustEngine = {
  id: string;
  name: string;
  status: "ready" | "missing" | "partial" | "error";
  source?: "running_port" | "managed" | "system" | "custom" | "none";
  detectedPath?: string;
  version?: string;
  summary?: string;
  missingItems?: RuntimeMissingItem[];
  estimatedDownloadMb?: number;
};

type RawRustSnapshot = {
  gpu?: RuntimeGpuInfo;
  engines: RawRustEngine[] | Record<RuntimeEngineId, RuntimeEngineStatus>;
};

type RawRustMirrorEvent = {
  stage?: string;
  mirrorName?: string;
  mirrorUrl?: string;
  downloadedBytes?: number;
  totalBytes?: number;
  speedBps?: number;
  message?: string;
};

type RawRustComfyStatus = {
  managed?: boolean;
  pid?: number | null;
  port?: number | null;
  workingDirectory?: string | null;
  online?: boolean;
  logPath?: string | null;
  status?: ComfyBgStatus["status"];
};

function normalizeRustSnapshot(raw: RawRustSnapshot): RuntimeEnvSnapshot {
  if (!Array.isArray(raw.engines)) return raw as RuntimeEnvSnapshot;
  const base = unavailableSnapshot("missing", "未检测到该组件").engines;
  base.localBridge = { id: "localBridge", name: engineNames.localBridge, status: "ready", source: "managed", summary: "桌面版内置本机引擎" };
  for (const row of raw.engines) {
    if (!(row.id in base)) continue;
    const id = row.id as RuntimeEngineId;
    base[id] = {
      id,
      name: row.name,
      status: row.status,
      source: row.source,
      path: row.detectedPath,
      detectedPath: row.detectedPath,
      version: row.version,
      summary: row.summary,
      message: row.summary,
      missingItems: row.missingItems ?? [],
      missingComponents: (row.missingItems ?? []).filter(i => !i.optional).map(i => i.name),
      estimatedDownloadMb: row.estimatedDownloadMb ?? 0,
    };
  }
  return { gpu: raw.gpu, engines: base };
}

function normalizeComfyStatus(raw: RawRustComfyStatus): ComfyBgStatus {
  const status = raw.status ?? (raw.online ? "running" : raw.managed ? "starting" : "stopped");
  return {
    status,
    managed: Boolean(raw.managed),
    online: Boolean(raw.online),
    pid: raw.pid ?? undefined,
    port: raw.port ?? undefined,
    workingDirectory: raw.workingDirectory ?? undefined,
    logPath: raw.logPath ?? undefined,
  };
}

type RuntimeCenterState = {
  snapshot: RuntimeEnvSnapshot | null;
  detecting: boolean;
  lastCheckedAt: number | null;
  downloads: Partial<Record<RuntimeEngineId, MirrorDownloadEvent>>;
  comfyBg: ComfyBgStatus & { logs: string[] };
  mirrorConfig: MirrorUserConfig;
  detectEnv: (opts?: { forceRefresh?: boolean }) => Promise<RuntimeEnvSnapshot>;
  installEngine: (engineId: RuntimeEngineId) => Promise<void>;
  cancelDownload: (engineId: RuntimeEngineId) => Promise<void>;
  refreshComfyBg: () => Promise<void>;
  fetchComfyBgLogs: () => Promise<void>;
  startComfyBg: () => Promise<void>;
  stopComfyBg: () => Promise<void>;
  updateMirrorConfig: (patch: Partial<MirrorUserConfig>) => Promise<void>;
  resetMirrors: () => Promise<void>;
};

const engineNames: Record<RuntimeEngineId, string> = {
  localBridge: "本地算力引擎",
  gpuUpscale: "本地 GPU 超分",
  pythonCore: "绿色 Python",
  comfyCore: "ComfyUI 后台引擎",
  mediaTools: "本地媒体工具",
};

function unavailableSnapshot(status: "missing" | "error", message: string): RuntimeEnvSnapshot {
  return { engines: {
    localBridge: { status, message },
    gpuUpscale: { status, message },
    pythonCore: { status, message },
    comfyCore: { status, message },
    mediaTools: { status, message },
  } };
}

// 阶段 1 的原生调用集中在此，供平台适配层接管。
async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (isWebCloudApp) {
    const { invokeLocalBridge } = await import("../platform/localBridgeClient");
    return invokeLocalBridge<T>(command, args ?? {});
  }
  const api = await import("@tauri-apps/api/core");
  return api.invoke<T>(command, args);
}

export async function bindComfyDirViaBridge(dir: string): Promise<void> {
  const path = dir.trim();
  if (!path) throw new Error("请先填写本机 ComfyUI 目录。");
  const { invokeLocalBridge } = await import("../platform/localBridgeClient");
  await invokeLocalBridge("comfy_set_dir", { dir: path });
}

export type LocalLlmDetection = {
  ollamaOnline: boolean;
  ollamaModels: string[];
  ggufFiles: { name: string; path: string; sizeBytes: number }[];
};

export async function detectLocalLlm(): Promise<LocalLlmDetection> {
  const { invokeLocalBridge } = await import("../platform/localBridgeClient");
  return invokeLocalBridge<LocalLlmDetection>("local_llm_detect", {});
}

async function detectBridgeEnv(): Promise<RuntimeEnvSnapshot> {
  const { getLocalBridgeHealthDetail, invokeLocalBridge } = await import("../platform/localBridgeClient");
  const missing = unavailableSnapshot("missing", "请先启动并连接 MOMO 本地算力引擎。");
  const health = await getLocalBridgeHealthDetail().catch(() => null);
  if (!health?.paired) return missing;
  let raw: RawRustSnapshot;
  try {
    raw = await invokeLocalBridge<RawRustSnapshot>("runtime_env_detect", {});
  } catch {
    return missing;
  }
  const snapshot = raw?.engines && typeof raw.engines === "object"
    ? normalizeRustSnapshot(raw) : unavailableSnapshot("error", "本机引擎未返回组件检测结果，请更新本机引擎后重试。");
  return { gpu: snapshot.gpu, bridgeCapabilities: health.capabilities, engines: {
    ...unavailableSnapshot("missing", "未检测到该组件").engines,
    ...snapshot.engines,
    localBridge: { id: "localBridge", name: engineNames.localBridge, status: "ready", version: health.version, summary: "已连接 MOMO 本地算力引擎" },
  } };
}

let detecting: Promise<RuntimeEnvSnapshot> | undefined;
let configQueue: Promise<unknown> | undefined;
const installing = new Map<RuntimeEngineId, Promise<void>>();
const activeTaskIds = new Map<RuntimeEngineId, string>();
const nasStaging = new Map<RuntimeEngineId, AbortController>();
const bridgeCancellations = new Map<string, Promise<void>>();
let installTaskSeq = 0;

function ensureMirrorConfigLoaded(): Promise<unknown> {
  return configQueue ??= loadMirrorConfig().then(mirrorConfig => useRuntimeCenter.setState({ mirrorConfig }));
}

function changeMirrorConfig(update: (current: MirrorUserConfig) => MirrorUserConfig): Promise<void> {
  const changed = ensureMirrorConfigLoaded().then(async () => {
    const mirrorConfig = update(useRuntimeCenter.getState().mirrorConfig);
    await saveMirrorConfig(mirrorConfig);
    useRuntimeCenter.setState({ mirrorConfig });
  });
  configQueue = changed.catch(() => undefined);
  return changed;
}

export const useRuntimeCenter = create<RuntimeCenterState>((set, get) => {
  const patchDownload = (event: MirrorDownloadEvent) => set(state => ({
    downloads: { ...state.downloads, [event.engineId]: event },
  }));
  let comfyStatusRequest = 0;
  const patchComfyBg = (status: ComfyBgStatus) => set(state => ({ comfyBg: { ...status, logs: state.comfyBg.logs } }));
  const canUseBridge = () => isWebCloudApp && get().snapshot?.engines.localBridge.status === "ready";

  return {
    snapshot: null,
    detecting: false,
    lastCheckedAt: null,
    downloads: {},
    comfyBg: { status: isTauri ? "stopped" : "unavailable", logs: [] },
    mirrorConfig: resetMirrorConfig(),

    detectEnv: (opts) => {
      if (detecting) return detecting;
      const cached = get().snapshot;
      if (cached && !opts?.forceRefresh) return Promise.resolve(cached);
      detecting = Promise.resolve().then(async () => {
        let snapshot: RuntimeEnvSnapshot;
        try {
          if (isTauri) {
            const raw = await invoke<RawRustSnapshot>("runtime_env_detect");
            snapshot = normalizeRustSnapshot(raw);
          } else if (isWebCloudApp) {
            snapshot = await detectBridgeEnv();
          } else {
            snapshot = unavailableSnapshot("missing", "当前浏览器尚未连接本地算力引擎。");
          }
        } catch {
          snapshot = unavailableSnapshot("error", "本地环境检测失败，请重新检测。");
        }
        set({ snapshot, lastCheckedAt: Date.now() });
        return snapshot;
      }).finally(() => {
        detecting = undefined;
        set({ detecting: false });
      });
      set({ detecting: true });
      return detecting;
    },

    installEngine: engineId => {
      const active = installing.get(engineId);
      if (active) return active;
      if (!isTauri && (!canUseBridge() || engineId === "localBridge")) {
        patchDownload({ engineId, status: "failed", error: "请在桌面版或连接本机算力引擎后安装本地引擎。" });
        return Promise.resolve();
      }
      const taskId = `rt-${engineId}-${Date.now()}-${++installTaskSeq}`;
      const task = Promise.resolve().then(async () => {
        try {
          await ensureMirrorConfigLoaded();
          if (get().downloads[engineId]?.status === "cancelled") return;
          const onProgress = (payload: RawRustMirrorEvent) => {
            if (get().downloads[engineId]?.status !== "downloading") return;
            patchDownload({
              engineId,
              status: "downloading",
              stage: payload.stage,
              mirrorName: payload.mirrorName,
              mirrorUrl: payload.mirrorUrl,
              downloadedBytes: payload.downloadedBytes,
              totalBytes: payload.totalBytes,
              bytesPerSecond: payload.speedBps,
              message: payload.message,
            });
          };
          const config = get().mirrorConfig;
          const nasMirrorBaseUrl = isWebCloudApp
            ? config.disabledIds?.includes("nas") ? undefined : config.nasMirrorUrl
              ?? (defaults.nasMirror.enabledByDefaultInWeb
                ? new URL(defaults.nasMirror.baseUrlPath, new URL(cloudApiBaseUrl() || "/", location.href)).href
                : undefined)
            : config.nasMirrorUrl;
          const args = { taskId, componentId: engineId, options: { nasMirrorBaseUrl } };
          if (isWebCloudApp) {
            const { invokeLocalBridge, streamLocalBridge, cacheAuthenticatedNasRuntime } = await import("../platform/localBridgeClient");
            if (get().downloads[engineId]?.status === "cancelled") return;
            const controller = new AbortController();
            if (nasMirrorBaseUrl && get().snapshot?.bridgeCapabilities?.includes("runtime_install_prepare")) {
              nasStaging.set(engineId, controller);
              try {
                await cacheAuthenticatedNasRuntime(engineId, nasMirrorBaseUrl, controller.signal, (downloadedBytes, totalBytes, speedBps) =>
                  onProgress({ stage: "download", mirrorName: "NAS 优先镜像", downloadedBytes, totalBytes, speedBps }));
              } catch {
                if (!controller.signal.aborted) onProgress({ stage: "mirror", message: "NAS 缓存未命中或传输中断，正在切换备用镜像。" });
              } finally {
                nasStaging.delete(engineId);
              }
              if (controller.signal.aborted) return;
            }
            activeTaskIds.set(engineId, taskId);
            const request = invokeLocalBridge("runtime_install_component", args);
            let timer: ReturnType<typeof setTimeout> | undefined;
            if (get().snapshot?.bridgeCapabilities?.includes("runtime_install_progress")) {
              const poll = async () => {
                const event = await invokeLocalBridge<RawRustMirrorEvent | null>("runtime_install_progress", { taskId }).catch(() => null);
                if (controller.signal.aborted) return;
                if (event?.stage) onProgress(event);
                timer = setTimeout(poll, 400);
              };
              timer = setTimeout(poll, 400);
            } else {
              void streamLocalBridge(taskId, event => onProgress(JSON.parse(event.data)), controller.signal)
                .catch(() => undefined);
            }
            try {
              await request;
            } finally {
              // 安装响应可能先于取消回执到达，先让取消路径写入最终状态。
              await bridgeCancellations.get(taskId)?.catch(() => undefined);
              controller.abort();
              clearTimeout(timer);
            }
          } else {
            const api = await import("@tauri-apps/api/core");
            if (get().downloads[engineId]?.status === "cancelled") return;
            const onEvent = new api.Channel<RawRustMirrorEvent>();
            onEvent.onmessage = onProgress;
            activeTaskIds.set(engineId, taskId);
            await api.invoke("runtime_install_component", { ...args, onEvent });
          }
          if (get().downloads[engineId]?.status === "downloading") {
            patchDownload({ ...get().downloads[engineId], engineId, status: "completed", message: "安装并校验完成" });
          }
          await get().detectEnv({ forceRefresh: true });
        } catch (err) {
          if (get().downloads[engineId]?.status === "downloading") {
            const msg = err instanceof Error ? err.message : typeof err === "string" ? err : "本地引擎安装失败，请检查镜像设置后重试。";
            patchDownload({ ...get().downloads[engineId], engineId, status: "failed", error: msg });
          }
        } finally {
          if (activeTaskIds.get(engineId) === taskId) activeTaskIds.delete(engineId);
          installing.delete(engineId);
        }
      });
      installing.set(engineId, task);
      patchDownload({ engineId, status: "downloading", message: "准备下载…" });
      return task;
    },

    cancelDownload: async engineId => {
      if ((!isTauri && !isWebCloudApp) || get().downloads[engineId]?.status !== "downloading") return;
      const task = installing.get(engineId);
      const taskId = activeTaskIds.get(engineId);
      const cancel = async () => {
        nasStaging.get(engineId)?.abort();
        if (taskId) await invoke("runtime_mirror_cancel", { taskId });
        if (installing.get(engineId) === task && get().downloads[engineId]?.status === "downloading") {
          patchDownload({ ...get().downloads[engineId], engineId, status: "cancelled", message: "已取消" });
        }
      };
      if (!isWebCloudApp || !taskId) return cancel();
      const existing = bridgeCancellations.get(taskId);
      if (existing) return existing;
      const cancellation = cancel();
      bridgeCancellations.set(taskId, cancellation);
      try {
        await cancellation;
      } finally {
        bridgeCancellations.delete(taskId);
      }
    },

    refreshComfyBg: async () => {
      if (!isTauri && !canUseBridge()) return;
      const request = ++comfyStatusRequest;
      const raw = await invoke<RawRustComfyStatus>("comfy_bg_status");
      if (request === comfyStatusRequest) patchComfyBg(normalizeComfyStatus(raw));
    },
    fetchComfyBgLogs: async () => {
      if (!isTauri && !canUseBridge()) return;
      const raw = await invoke<{ logPath?: string | null; lines?: string[] } | string[]>("comfy_bg_logs", { maxLines: 150 });
      const lines = Array.isArray(raw) ? raw : (raw.lines ?? []);
      const logPath = Array.isArray(raw) ? undefined : (raw.logPath ?? undefined);
      set(state => ({ comfyBg: { ...state.comfyBg, ...(logPath ? { logPath } : {}), logs: lines } }));
    },
    startComfyBg: async () => {
      if (!canUseBridge()) return;
      await invoke("comfy_bg_start");
    },
    stopComfyBg: async () => {
      if (!isTauri && !canUseBridge()) return;
      await invoke("comfy_bg_stop");
      await get().refreshComfyBg();
    },
    updateMirrorConfig: patch => changeMirrorConfig(current => normalizeMirrorConfig({
      ...current,
      ...patch,
      ...(patch.priorities ? { priorities: { ...current.priorities, ...patch.priorities } } : {}),
    })),
    resetMirrors: () => changeMirrorConfig(resetMirrorConfig),
  };
});

void ensureMirrorConfigLoaded();

export async function ensureRuntimeReady(
  engineId: RuntimeEngineId,
  options?: { reason?: string; returnAction?: () => void; autoJump?: boolean; forceRefresh?: boolean },
): Promise<boolean> {
  const runtime = useRuntimeCenter.getState();
  const forceRefresh = options?.forceRefresh || (isWebCloudApp && runtime.snapshot?.engines.localBridge.status !== "ready");
  const snapshot = forceRefresh || runtime.detecting || !runtime.snapshot
    ? await runtime.detectEnv({ forceRefresh })
    : runtime.snapshot;
  const target = isWebCloudApp && snapshot.engines.localBridge.status === "missing" ? "localBridge" : engineId;
  const status = snapshot.engines[target]?.status;
  if (status === "ready") return true;
  if (options?.autoJump !== false) {
    if (status === "error") {
      toast(snapshot.engines[target].message ?? "本地环境检测失败，请重新检测。");
    } else {
      toast(engineNames[target] + (status === "partial" ? "缺少必需组件，请前往设置补装。" : "尚未就绪，请前往设置检查。"));
      useUi.getState().openSettings("runtimeCenter", {
        highlightEngineId: target,
        reason: options?.reason,
        returnAction: options?.returnAction,
      });
    }
  }
  return false;
}
