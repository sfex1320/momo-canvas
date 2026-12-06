import { useCallback, useEffect, useRef, useState } from "react";
import { launchComfy, loadComfyRuntime, useComfyRuntime } from "../../core/comfyRuntime";
import { ensureRuntimeReady, useRuntimeCenter } from "../../core/runtimeCenter";
import { freeComfyMemory, freeResultText } from "../../core/services/comfy";
import { toast, useUi } from "../../core/stores/uiStore";
import { errMsg, isTauri } from "../../core/utils";
import { SetRow } from "../settings/SetUI";
import "../settings/runtimeCenter.css";

async function startInBackground() {
  await loadComfyRuntime();
  const config = useComfyRuntime.getState();
  if (!config.launcher && !config.directRoot) {
    const ready = await ensureRuntimeReady("comfyCore", {
      forceRefresh: true,
      reason: "后台静默启动需要 ComfyUI，请下载或选择已有目录。",
      returnAction: () => void startInBackground().catch(err => toast(errMsg(err), "err")),
    });
    if (!ready) {
      if (useRuntimeCenter.getState().snapshot?.engines.comfyCore.status !== "error") return;
      // 体检服务不可用时，仍可引导用户走已有目录绑定入口。
      useUi.getState().openSettings("runtimeCenter", {
        highlightEngineId: "comfyCore",
        reason: "无法体检本机环境。请重新检测，或选择已有的 ComfyUI 目录。",
      });
      return;
    }
  }
  if (!config.directRoot || !config.launcher) {
    useUi.getState().openSettings("runtimeCenter", {
      highlightEngineId: "comfyCore",
      reason: "请选择包含 ComfyUI 后台启动入口的目录。",
    });
    return;
  }
  // 仅走现有原生直启入口，避免调用可能弹窗的外部启动器。
  await launchComfy();
}

export default function ComfyBackgroundDrawer() {
  const status = useRuntimeCenter(s => s.comfyBg);
  const log = useRef<HTMLPreElement>(null);
  const refreshing = useRef(false);
  const action = useRef(false);
  const [busy, setBusy] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [statusError, setStatusError] = useState(false);
  const [logsError, setLogsError] = useState(false);
  const [message, setMessage] = useState("");

  const refresh = useCallback(async () => {
    if (!isTauri || refreshing.current) return;
    refreshing.current = true;
    const runtime = useRuntimeCenter.getState();
    try {
      const [probe, logs] = await Promise.allSettled([runtime.refreshComfyBg(), runtime.fetchComfyBgLogs()]);
      setStatusError(probe.status === "rejected");
      setLogsError(logs.status === "rejected");
    } finally {
      refreshing.current = false;
    }
  }, []);

  useEffect(() => {
    if (!isTauri) return;
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2500);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    if (autoScroll && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [autoScroll, status.logs]);

  async function run(operation: () => Promise<void>) {
    if (action.current) return;
    action.current = true;
    setBusy(true);
    setMessage("");
    try {
      await operation();
    } catch (error) {
      setMessage(errMsg(error));
    } finally {
      await refresh();
      action.current = false;
      setBusy(false);
    }
  }

  const label = !isTauri ? "本机后台监控暂不可用" : statusError ? "后台状态读取失败" :
    status.status === "running" ? (status.managed ? "运行中 · 本软件托管" : "运行中 · 外部实例") :
    status.status === "starting" ? "启动中" : status.status === "error" ? "运行异常" : "未启动";
  const online = !statusError && status.online;
  return (
    <div className="rt-bg-status" aria-label="ComfyUI 后台监控">
      <SetRow label={label} desc={isTauri && !statusError ? [
        status.pid && `PID ${status.pid}`,
        status.port && `端口 ${status.port}`,
        online ? "在线探测已连接" : "在线探测未连接",
        status.queueSize !== undefined && `队列 ${status.queueSize} 项`,
      ].filter(Boolean).join(" · ") : undefined} stack>
        <button className="btn sm" disabled={busy || !isTauri || status.managed || online || (!statusError && status.status === "starting")}
          onClick={() => void run(startInBackground)}>后台静默启动</button>
        <button className="btn sm" disabled={busy || statusError || !isTauri || !status.managed}
          onClick={() => void run(async () => {
            const runtime = useRuntimeCenter.getState();
            await runtime.refreshComfyBg();
            if (!useRuntimeCenter.getState().comfyBg.managed) return;
            await runtime.stopComfyBg();
          })}>停止托管实例</button>
        <button className="btn sm" disabled={busy || !isTauri || !online || !status.port}
          title="卸载模型并释放缓存，下次运行会重新加载模型"
          onClick={() => void run(async () => {
            const result = await freeComfyMemory(`http://127.0.0.1:${status.port}`);
            setMessage(freeResultText(result));
          })}>释放显存</button>
        <button className="btn sm" disabled={!isTauri} onClick={() => void refresh()}>刷新日志</button>
      </SetRow>
      {message && <p className="set-hint" role="status">{message}</p>}
      <SetRow label="后台日志" stack>
        <label><input type="checkbox" checked={autoScroll} onChange={event => setAutoScroll(event.target.checked)} /> 自动滚动到底部</label>
        <button className="btn sm" disabled={!status.logs.length} onClick={() => {
          void navigator.clipboard.writeText(status.logs.join("\n")).then(
            () => setMessage("已复制日志。"), () => setMessage("复制失败，可选中日志手动复制。"),
          );
        }}>复制日志</button>
      </SetRow>
      {logsError && <p className="set-hint danger" role="status">读取后台日志失败，请刷新重试。</p>}
      <pre className="rt-bg-log" tabIndex={0} aria-label="后台日志内容" ref={log}>{status.logs.join("\n") || "暂无后台日志"}</pre>
    </div>
  );
}
