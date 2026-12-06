import { useComfyRuntime } from "../core/comfyRuntime";
import { useComfy } from "../core/stores/comfyStore";
import type { ExternalDepStatus } from "./ExternalDepBadge";

/**
 * T6 徽标用的 ComfyUI 轻量状态：只读已有的 Zustand 状态，不探活、不发 IPC、不触发加载。
 * 在线 → 已就绪；离线且已绑定启动器 → 未启动（徽标可一键启动）；其余 → 未安装/未配置（点击去设置）。
 */
export function useComfyDepStatus(): ExternalDepStatus {
  const online = useComfy(s => s.online);
  const launcher = useComfyRuntime(s => !!s.launcher);
  if (online === "ok") return "ready";
  if (launcher) return "stopped";
  return "missing";
}
