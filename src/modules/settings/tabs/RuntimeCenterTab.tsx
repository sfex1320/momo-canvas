import { lazy, Suspense, useEffect, useRef, useState } from "react";
import defaults from "../../../../config/mirrors.default.json";
import { chooseComfyDirectory } from "../../../core/comfyRuntime";
import { normalizeMirrorConfig } from "../../../core/mirrorConfig";
import { bindComfyDirViaBridge, useRuntimeCenter, type RuntimeEngineId, type RuntimeEngineStatus } from "../../../core/runtimeCenter";
import { useUi, type SettingsHighlight } from "../../../core/stores/uiStore";
import { errMsg, isTauri } from "../../../core/utils";
import { cloudApiBaseUrl, isWebCloudApp as webMode } from "../../../platform/env";
import { getLocalBridgeDownloadUrl, getLocalBridgeStatus, pairLocalBridge, unpairLocalBridge } from "../../../platform/localBridgeClient";
import { Switch } from "../../../ui/kit";
import { SetCard, SetCollapse, SetPage, SetRow } from "../SetUI";
import "../runtimeCenter.css";

const ComfyBackgroundDrawer = lazy(() => import("../../comfy/ComfyBackgroundDrawer"));
const engines: { id: RuntimeEngineId; name: string; purpose: string }[] = [
  { id: "localBridge", name: "本机算力桥接", purpose: "连接您本机的显卡、绿色 Python 与 ComfyUI，让网页版也能直接调用本机免费高速超分与离线工具。" },
  { id: "gpuUpscale", name: "本地 GPU 超分（PASSION / DirectML）", purpose: "使用本机显卡离线进行 2×/4× 照片超清放大、JPEG 去噪与人像质感增强，不消耗云端额度。" },
  { id: "pythonCore", name: "绿色 Python 环境", purpose: "轻量化便携 Python 运行时，仅供 ComfyUI 与局部视觉脚本在后台自动调用，不污染系统环境。" },
  { id: "comfyCore", name: "ComfyUI 后台引擎", purpose: "全后台静默托管的 ComfyUI 工作流推理引擎（无前台打扰），供节点自动提交生图与 VOSR 超分。" },
  { id: "mediaTools", name: "本地媒体工具（FFmpeg）", purpose: "用于本地视频抽帧、片段拼接、GIF/音频转码与导演台成片导出。" },
];

type StreamDlState = { id: string; label: string; loaded: number; total?: number; speedBps: number; error?: string };

async function downloadWithProgress(
  url: string,
  filename: string,
  onProgress: (loaded: number, total: number | undefined, speedBps: number) => void,
) {
  const res = await fetch(url, { credentials: "include", cache: "no-store" });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw Error(typeof err?.message === "string" ? err.message : `下载失败（${res.status}）`);
  }
  const totalHeader = Number(res.headers.get("content-length") || 0);
  const total = Number.isFinite(totalHeader) && totalHeader > 0 ? totalHeader : undefined;
  if (!res.body) {
    const blob = await res.blob();
    onProgress(blob.size, blob.size, 0);
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
    return;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  const started = performance.now();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.byteLength;
      const elapsedSec = Math.max(0.05, (performance.now() - started) / 1000);
      onProgress(loaded, total, Math.round(loaded / elapsedSec));
    }
  }
  const blob = new Blob(chunks as BlobPart[]);
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = objUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
}

function BridgeConnection({ connected }: { connected: boolean }) {
  const [code, setCode] = useState("");
  const [pairing, setPairing] = useState(false);
  const [autoRunning, setAutoRunning] = useState(false);
  const [message, setMessage] = useState("");
  const [statusTip, setStatusTip] = useState("");
  const [bridgeAlive, setBridgeAlive] = useState(false);
  const [dl, setDl] = useState<StreamDlState | null>(null);
  const codeInputRef = useRef<HTMLInputElement>(null);
  const detecting = useRuntimeCenter(s => s.detecting);
  const detect = useRuntimeCenter(s => s.detectEnv);
  const gpu = useRuntimeCenter(s => s.snapshot?.gpu);

  // 自动监听本机算力引擎上线（每 2 秒自动探测 127.0.0.1:14310）
  useEffect(() => {
    if (connected || !autoRunning) return;
    let active = true;
    const check = async () => {
      const st = await getLocalBridgeStatus().catch(() => "offline" as const);
      if (!active) return;
      if (st === "paired") {
        setAutoRunning(false);
        setStatusTip("已自动连上本机算力引擎（127.0.0.1:14310）！");
        await detect({ forceRefresh: true });
      } else if (st === "unpaired") {
        setBridgeAlive(true);
        setAutoRunning(false);
        setStatusTip("已检测到本机算力引擎启动！请输入黑色窗口中显示的 6 位配对码完成永久绑定。");
        codeInputRef.current?.focus();
      }
    };
    const timer = window.setInterval(() => void check(), 2000);
    return () => { active = false; window.clearInterval(timer); };
  }, [connected, autoRunning, detect]);

  async function startTrackedDownload(id: string, label: string, url: string, filename: string) {
    setMessage("");
    setDl({ id, label, loaded: 0, total: undefined, speedBps: 0 });
    try {
      await downloadWithProgress(url, filename, (loaded, total, speedBps) => {
        setDl({ id, label, loaded, total, speedBps });
      });
      setDl(null);
    } catch (e) {
      setDl(null);
      setMessage(errMsg(e));
    }
  }

  async function oneClickSetup() {
    setMessage("");
    setStatusTip("正在自动检测本机 127.0.0.1:14310 是否已运行算力引擎…");
    const st = await getLocalBridgeStatus().catch(() => "offline" as const);
    if (st === "paired") {
      setStatusTip("本机引擎已就绪，正在同步硬件信息…");
      await detect({ forceRefresh: true });
      return;
    }
    if (st === "unpaired") {
      setBridgeAlive(true);
      setStatusTip("检测到本机算力引擎已启动！直接填入窗口中的 6 位配对码即可完成连接。");
      codeInputRef.current?.focus();
      return;
    }
    // 未运行：免解压直接下载 2 KB 一键启动脚本 .cmd（自动写入 14310 端口白名单 + 自动从 NAS 拉取引擎并启动）
    setAutoRunning(true);
    setStatusTip("已下载免解压一键脚本「MOMO-一键安装并启动本机算力.cmd」：直接在浏览器下载栏点击运行即可自动下载并启动引擎（无需解压），启动后本页会自动感应上线！");
    await startTrackedDownload("launcher", "一键免解压启动脚本", cloudApiBaseUrl() + "/api/mirrors/quick-launcher", "MOMO-一键安装并启动本机算力.cmd");
  }

  if (connected) return <SetRow label={gpu?.name || "本机 GPU 已就绪"}
    desc={gpu?.vramMb ? "显存 " + gpu.vramMb + " MB · 已与当前网页安全配对（127.0.0.1:14310）" : "已与当前网页安全配对（127.0.0.1:14310）"}>
    <button className="btn sm" disabled={detecting} onClick={() => void detect({ forceRefresh: true })}>
      {detecting ? "正在体检…" : "重新体检"}
    </button>
    <button className="btn sm" disabled={detecting} onClick={() => {
      unpairLocalBridge();
      setMessage("");
      setStatusTip("");
      setBridgeAlive(false);
      void detect({ forceRefresh: true });
    }}>断开重配</button>
  </SetRow>;

  const dlPct = dl?.total ? Math.min(100, Math.round((dl.loaded * 100) / dl.total)) : undefined;

  return <form onSubmit={event => {
    event.preventDefault();
    if (pairing || detecting || !/^\d{6}$/.test(code)) return;
    setPairing(true);
    setMessage("");
    void pairLocalBridge(code).then(async () => {
      setCode("");
      setAutoRunning(false);
      setStatusTip("");
      await detect({ forceRefresh: true });
    }).catch(() => setMessage("配对失败，请确认本机引擎正在运行（端口 14310），并输入当前显示的 6 位配对码。"))
      .finally(() => setPairing(false));
  }}>
    <SetRow
      label="一键免解压安装并启动（推荐）"
      desc="点击即下 2 KB 免解压启动脚本，点击运行会自动写入 14310 端口和白名单、从 NAS 拉取引擎并自动启动（已装过会自动跳过下载）。"
      stack
    >
      <button type="button" className="btn sm primary" disabled={pairing || detecting || !!dl} onClick={() => void oneClickSetup()}>
        {autoRunning ? "等待本机引擎上线（每 2 秒自动检测）…" : "一键免解压启动并连接"}
      </button>
      <button type="button" className="btn sm" disabled={!!dl}
        onClick={() => void startTrackedDownload("exe", "momo-local-bridge.exe", getLocalBridgeDownloadUrl() + "?download=1", "momo-local-bridge.exe")}>
        仅下载引擎 (.exe)
      </button>
      <button type="button" className="btn sm" disabled={pairing || detecting}
        onClick={() => { setMessage(""); void detect({ forceRefresh: true }); }}>立即检测</button>
    </SetRow>

    {dl && <SetRow label={`正在下载 ${dl.label}${dlPct !== undefined ? ` · ${dlPct}%` : ""}`}
      desc={`${bytes(dl.loaded)}${dl.total ? " / " + bytes(dl.total) : ""} · ${bytes(dl.speedBps)}/秒`} stack>
      <progress className="rt-progress" max={100} value={dlPct} />
    </SetRow>}

    {statusTip && <p className="set-hint" role="status" style={{ color: "var(--accent)", marginBlock: "6px 8px" }}>{statusTip}</p>}

    <SetRow
      label={bridgeAlive ? "已检测到引擎 · 输入 6 位配对码" : "已有本机引擎？直接输入 6 位配对码"}
      desc="配对后浏览器永久记住连接，下次打开网页自动直连本机显卡与 ComfyUI。"
      stack
    >
      <div className="rt-pair-controls">
        <input ref={codeInputRef} className="input sm" style={{ minWidth: 168 }} aria-label="6 位配对码" placeholder="6 位配对码" inputMode="numeric" maxLength={6}
          value={code} onChange={event => setCode(event.target.value.replace(/\D/g, ""))} />
        <button type="submit" className="btn sm primary" disabled={pairing || detecting || code.length !== 6}>
          {pairing ? "正在配对…" : "完成配对"}
        </button>
      </div>
    </SetRow>

    {message && <p className="set-hint danger" role="alert">{message}</p>}
  </form>;
}

function BridgeComfyMonitor({ connected }: { connected: boolean }) {
  const status = useRuntimeCenter(s => s.comfyBg);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const refreshing = useRef(false);
  const logView = useRef<HTMLPreElement>(null);
  const followLog = useRef(true);

  useEffect(() => {
    const view = logView.current;
    if (view && followLog.current) view.scrollTop = view.scrollHeight;
  }, [status.logs]);

  async function refresh() {
    if (!connected || refreshing.current) return;
    refreshing.current = true;
    const runtime = useRuntimeCenter.getState();
    try {
      const [probe, logs] = await Promise.allSettled([runtime.refreshComfyBg(), runtime.fetchComfyBgLogs()]);
      setError(probe.status === "rejected" ? "读取后台状态失败，请检查本机引擎连接。" :
        logs.status === "rejected" ? "读取后台日志失败，请刷新重试。" : "");
    } finally {
      refreshing.current = false;
    }
  }

  useEffect(() => {
    if (!connected) return;
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2500);
    return () => window.clearInterval(timer);
  }, [connected]);

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    try {
      await operation();
      await refresh();
    } catch {
      setError("操作失败，请检查本机引擎与 ComfyUI 的运行状态。");
    } finally {
      setBusy(false);
    }
  }

  const labels = { stopped: "未启动", starting: "启动中", running: "运行中", error: "运行异常", unavailable: "等待后台状态" };
  return <div className="rt-bg-status" aria-label="ComfyUI 后台监控">
    <SetRow label={connected ? labels[status.status] : "请先连接本机算力引擎"}
      desc={connected ? [status.pid && `PID ${status.pid}`, status.port && `端口 ${status.port}`].filter(Boolean).join(" · ") : undefined} stack>
      <button className="btn sm" disabled={!connected || busy || status.managed || status.online || status.status === "starting"}
        onClick={() => void run(useRuntimeCenter.getState().startComfyBg)}>后台静默启动</button>
      <button className="btn sm" disabled={!connected || busy || !status.managed}
        onClick={() => void run(useRuntimeCenter.getState().stopComfyBg)}>停止托管实例</button>
      <button className="btn sm" disabled={!connected || busy} onClick={() => void refresh()}>刷新日志</button>
    </SetRow>
    {connected && error && <p className="set-hint danger" role="status">{error}</p>}
    {connected && <pre className="rt-bg-log" tabIndex={0} ref={logView} aria-label="后台日志内容"
      onScroll={event => {
        const view = event.currentTarget;
        followLog.current = view.scrollHeight - view.scrollTop - view.clientHeight <= 2;
      }}>{status.logs.join("\n") || "暂无后台日志"}</pre>}
  </div>;
}

function bytes(value?: number) {
  if (value === undefined) return "未知";
  if (value < 1024) return `${value} B`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(1)} MB`;
  return `${(value / 1024 ** 3).toFixed(2)} GB`;
}

function EngineCard({ engine, status, highlight }: {
  engine: typeof engines[number];
  status?: RuntimeEngineStatus;
  highlight: SettingsHighlight | null;
}) {
  const card = useRef<HTMLDivElement>(null);
  const [settledNonce, setSettledNonce] = useState<number>();
  const [dismissedNonce, setDismissedNonce] = useState<number>();
  const [monitor, setMonitor] = useState(false);
  const [binding, setBinding] = useState(false);
  const [comfyDir, setComfyDir] = useState("");
  const [error, setError] = useState("");
  const download = useRuntimeCenter(s => s.downloads[engine.id]);
  const bridgeConnected = useRuntimeCenter(s => s.snapshot?.engines.localBridge.status === "ready");
  const nonce = highlight?.nonce;
  const ready = status?.status === "ready";
  const partial = status?.status === "partial";
  const active = nonce !== undefined && dismissedNonce !== nonce && !ready;
  const flashing = active && settledNonce !== nonce;
  const resume = ready ? highlight?.returnAction : undefined;

  useEffect(() => {
    if (nonce === undefined) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    card.current?.scrollIntoView({ behavior: reduced ? "instant" : "smooth", block: "center" });
    if (reduced) {
      setSettledNonce(nonce);
      return;
    }
    const timeout = window.setTimeout(() => setSettledNonce(nonce), 2100);
    return () => window.clearTimeout(timeout);
  }, [nonce]);

  const missing = (status?.missingItems?.length ? status.missingItems :
    status?.missingComponents?.map(name => ({ id: name, name, sizeBytes: undefined })) ?? [])
    .filter(item => !("optional" in item && item.optional));
  const managed = status?.source === "managed";
  const isBridge = engine.id === "localBridge";
  const offline = webMode && !isBridge && !bridgeConnected;
  const badge = isBridge ? (ready ? "已桥接本机算力" : "等待连接") : offline ? "待连接" : ready ? (managed ? "已就绪 · 托管" : "已就绪 · 复用本机") :
    partial ? `部分就绪 · 缺 ${missing.length} 项` :
    status?.status === "error" ? "检测失败" : status ? "未安装" : "待检测";
  const path = status?.path ?? status?.detectedPath;
  const downloading = download?.status === "downloading";
  const total = download?.totalBytes;
  const percent = total && download?.downloadedBytes !== undefined
    ? Math.min(100, Math.floor(100 * download.downloadedBytes / total)) : undefined;
  const canBind = (isTauri || (webMode && bridgeConnected)) && engine.id === "comfyCore";

  async function bind() {
    setError("");
    setBinding(true);
    try {
      if (webMode) await bindComfyDirViaBridge(comfyDir);
      else if (!await chooseComfyDirectory()) return;
      setDismissedNonce(nonce);
      setComfyDir("");
      await useRuntimeCenter.getState().detectEnv({ forceRefresh: true });
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBinding(false);
    }
  }

  return (
    <div className={`rt-card ${flashing ? "rt-card--flash-alert" : active ? "rt-card--attention-rest" : ""}`} data-engine-id={engine.id} ref={card}>
      <div key={nonce} aria-hidden="true" className="rt-card-outline" />
      {(active || resume) && <div className={`rt-notice ${resume ? "rt-notice--ready" : ""}`} role="status">
        <span>{resume ? "引擎已就绪 ✓" : highlight?.reason || `${engine.name}尚未就绪，请检查环境或补装组件。`}</span>
        {resume && <button className="btn sm primary" onClick={() => {
          useUi.getState().closeSettings();
          resume();
        }}>返回并继续刚才的操作</button>}
      </div>}
      <SetCard title={engine.name} desc={engine.purpose} badge={<span className={`set-badge ${ready ? "ok" : partial ? "warn" : "dim"}`}>{badge}</span>}>
        {(path || status?.version) && <SetRow label="安装信息" desc={[path, status?.version].filter(Boolean).join(" · ")} children={null} />}
        {ready && !isBridge && <p className="set-hint">{managed ? "已检测到托管环境，无需重复下载。" : "已检测到本机环境，无需重复下载。"}</p>}
        {offline ? <p className="set-hint">连接本机引擎后即可自动检测你电脑已有环境，缺项将优先从 NAS 镜像满速补装。</p> :
          !isBridge && (status?.message || status?.summary) && <p className="set-hint">{status.message ?? status.summary}</p>}
        {partial && missing.length > 0 && <ul className="rt-missing">
          {missing.map(item => <li key={item.id}>{item.name} · {bytes(item.sizeBytes)}</li>)}
        </ul>}
        {isBridge && <BridgeConnection connected={ready} />}
        {!isBridge && !offline && (partial || status?.status === "missing" || canBind) && !downloading &&
          <SetRow label="安装与绑定" stack desc={webMode && engine.id === "comfyCore" && !ready
            ? "完整便携包含 Python 和运行依赖，下载量为数 GB。已有 ComfyUI 可直接绑定目录。" : undefined}>
            {(partial || status?.status === "missing") && <button className="btn sm primary" disabled={!(isTauri || (webMode && bridgeConnected)) || binding} onClick={() => {
              setError("");
              setDismissedNonce(nonce);
              void useRuntimeCenter.getState().installEngine(engine.id);
            }}>{partial ? "补装缺失项" : webMode ? "NAS 镜像一键下载" : "镜像一键下载"}</button>}
            {canBind && webMode && <input className="input sm set-input-grow" aria-label="本机 ComfyUI 目录"
              placeholder="D:\ComfyUI" value={comfyDir} onChange={event => setComfyDir(event.target.value)} />}
            {(canBind || !webMode) && <button className="btn sm" disabled={!canBind || binding || (webMode && !comfyDir.trim())}
              onClick={() => void bind()}>{webMode ? "绑定已有目录" : "我已安装，选择目录"}</button>}
          </SetRow>}
        {downloading && <SetRow label={percent === undefined ? "下载中" : `下载中 · ${percent}%`}
          desc={`${bytes(download.downloadedBytes ?? 0)} / ${bytes(total)} · ${bytes(download.bytesPerSecond)}/秒 · ${download.mirrorName ?? "正在选择镜像"}`} stack>
          <progress className="rt-progress" aria-label="引擎下载进度" max={100} value={percent} />
          <button className="btn sm" onClick={() => {
            void useRuntimeCenter.getState().cancelDownload(engine.id).catch(err => setError(errMsg(err)));
          }}>取消</button>
        </SetRow>}
        {(error || download?.error || download?.message) && <p className={`set-hint ${error || download?.error ? "danger" : ""}`} role="status">
          {error || download?.error || download?.message}
        </p>}
        {engine.id === "comfyCore" && <>
          <SetRow label="后台监控">
            <button className="btn sm" aria-expanded={monitor} onClick={() => setMonitor(!monitor)}>
              {monitor ? "收起后台监控" : "展开后台监控"}
            </button>
          </SetRow>
          {monitor && (webMode ? <BridgeComfyMonitor connected={bridgeConnected} /> :
            <Suspense fallback={<p className="set-hint">正在加载后台监控…</p>}><ComfyBackgroundDrawer /></Suspense>)}
        </>}
      </SetCard>
    </div>
  );
}

function MirrorSettings() {
  const config = useRuntimeCenter(s => s.mirrorConfig);
  const [draft, setDraft] = useState<string>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const runtime = useRuntimeCenter.getState();

  async function save(action: () => Promise<void>) {
    setSaving(true);
    setError("");
    try {
      await action();
    } catch {
      setError("镜像设置保存失败，请重试。");
    } finally {
      setSaving(false);
    }
  }

  const sources = [...Object.values(defaults.groups).flat(), ...(config.customSources ?? []).map(source => ({ ...source, region: "cn" }))];
  return (
    <SetCollapse title="中国大陆多镜像" hint="优先源与备用源">
      <SetCard title="镜像源" actions={<button className="btn sm" disabled={saving} onClick={() => void save(async () => {
        await runtime.resetMirrors();
        setDraft(undefined);
      })}>恢复默认</button>}>
        <SetRow label="NAS 优先镜像地址" desc="可填写群晖 NAS 的 /api/mirrors 缓存目录，作为第一优先源。" stack>
          <input className="input sm set-input-grow" aria-label="NAS 优先镜像地址" disabled={saving}
            placeholder={webMode ? defaults.nasMirror.baseUrlPath : "https://nas.example.com/api/mirrors"}
            value={draft ?? config.nasMirrorUrl ?? ""} onChange={event => setDraft(event.target.value)} />
          <button className="btn sm" disabled={saving || draft === undefined} onClick={() => {
            const url = draft?.trim();
            const normalized = normalizeMirrorConfig({ nasMirrorUrl: url }).nasMirrorUrl;
            if (url && !normalized) {
              setError("请输入不带账号、密码和查询参数的 HTTP 或 HTTPS 地址。");
              return;
            }
            void save(async () => {
              await runtime.updateMirrorConfig({ nasMirrorUrl: normalized });
              setDraft(undefined);
            });
          }}>保存地址</button>
        </SetRow>
        {error && <p className="set-hint danger" role="alert">{error}</p>}
        {[{ id: "nas", name: "NAS 优先镜像", region: "nas" }, ...sources].map(source => {
          const enabled = !config.disabledIds?.includes(source.id);
          return <SetRow key={source.id} label={source.name}>
            {source.region === "global" ? <span className="set-badge dim">始终保留</span> :
              <Switch label={source.name} on={enabled} onChange={on => {
                if (saving) return;
                const ids = config.disabledIds ?? [];
                void save(() => runtime.updateMirrorConfig({
                  disabledIds: on ? ids.filter(id => id !== source.id) : [...ids, source.id],
                }));
              }} />}
          </SetRow>;
        })}
      </SetCard>
    </SetCollapse>
  );
}

function NasMirrorFilesCard() {
  const [files, setFiles] = useState<{ path: string; size?: number; sizeBytes?: number; sha256?: string }[]>([]);
  const [catalog, setCatalog] = useState<Record<string, { title: string; category: string; description: string }>>({});
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [dl, setDl] = useState<StreamDlState | null>(null);
  async function load() {
    setLoading(true);
    setErr("");
    try {
      const res = await fetch(cloudApiBaseUrl() + "/api/mirrors/manifest", { credentials: "include", cache: "no-store" });
      if (!res.ok) throw Error("无法读取 NAS 镜像清单");
      const data = await res.json();
      setFiles(Array.isArray(data?.files) ? data.files : []);
      setCatalog(data?.catalog && typeof data.catalog === "object" ? data.catalog : {});
    } catch {
      setErr("暂未能读取 NAS 镜像文件清单。");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void load(); }, []);
  const apiRoot = cloudApiBaseUrl();
  const mirrorUrl = (p: string) => apiRoot + "/api/mirrors/" + p.split("/").map(encodeURIComponent).join("/") + "?download=1";
  async function triggerDl(id: string, label: string, url: string, filename: string) {
    setErr("");
    setDl({ id, label, loaded: 0, total: undefined, speedBps: 0 });
    try {
      await downloadWithProgress(url, filename, (loaded, total, speedBps) => {
        setDl({ id, label, loaded, total, speedBps });
      });
      setDl(null);
    } catch (e) {
      setDl(null);
      setErr(errMsg(e));
    }
  }
  const dlPct = dl?.total ? Math.min(100, Math.round((dl.loaded * 100) / dl.total)) : undefined;
  return (
    <SetCard title="NAS 优先镜像与本地离线包" badge={<span className="set-badge ok">{files.length} 个文件</span>}
      actions={<>
        <button type="button" className="btn sm primary" disabled={!!dl || !files.length}
          onClick={() => void triggerDl("bundle-all", "全部模型与引擎离线包", apiRoot + "/api/mirrors/bundle?scope=all", "MOMO-NAS完整镜像离线包.zip")}>
          打包下载全部 (.zip)
        </button>
        <button type="button" className="btn sm" disabled={!!dl || !files.length}
          onClick={() => void triggerDl("bundle-models", "超清与视觉模型离线包", apiRoot + "/api/mirrors/bundle?scope=models", "MOMO-本地超清与视觉模型离线包.zip")}>
          打包超清模型 (.zip)
        </button>
        <button className="btn sm" disabled={loading} onClick={() => void load()}>{loading ? "读取中…" : "刷新"}</button>
      </>}>
      <p className="set-hint">以下模型与工具均已缓存于当前群晖 NAS，支持带实时进度条的单文件或一键打包下载，安装本机引擎时也将自动优先从此处满速拉取。</p>
      {dl && <SetRow label={`正在下载 ${dl.label}${dlPct !== undefined ? ` · ${dlPct}%` : ""}`}
        desc={`${bytes(dl.loaded)}${dl.total ? " / " + bytes(dl.total) : ""} · ${bytes(dl.speedBps)}/秒`} stack>
        <progress className="rt-progress" max={100} value={dlPct} />
      </SetRow>}
      {err && <p className="set-hint danger">{err}</p>}
      {!loading && !err && !files.length && <p className="set-hint">当前 NAS 镜像目录为空，管理员可在控制台「NAS 镜像与打包」中上传。</p>}
      {files.map(f => {
        const meta = catalog[f.path];
        const sz = f.size ?? f.sizeBytes;
        const fname = f.path.split("/").pop() || f.path;
        return (
          <SetRow
            key={f.path}
            label={meta?.title || fname}
            desc={`${meta?.description ? meta.description + " · " : ""}${f.path} · ${bytes(sz)}`}
          >
            <button type="button" className="btn sm" disabled={!!dl}
              onClick={() => void triggerDl(f.path, meta?.title || fname, mirrorUrl(f.path), fname)}>
              {dl?.id === f.path ? (dlPct !== undefined ? `${dlPct}%` : "下载中…") : "直接下载"}
            </button>
          </SetRow>
        );
      })}
    </SetCard>
  );
}

export default function RuntimeCenterTab() {
  const snapshot = useRuntimeCenter(s => s.snapshot);
  const detecting = useRuntimeCenter(s => s.detecting);
  const checked = useRuntimeCenter(s => s.lastCheckedAt);
  const detect = useRuntimeCenter(s => s.detectEnv);
  const highlight = useUi(s => s.settingsHighlight);
  useEffect(() => { void detect({ forceRefresh: webMode }); }, [detect]);

  const gpu = snapshot?.gpu;
  return (
    <SetPage title="本地引擎与环境" actions={!webMode && <button className="btn sm" disabled={detecting}
      onClick={() => void detect({ forceRefresh: true })}>{detecting ? "正在体检…" : "重新体检环境"}</button>}>
      {webMode && <EngineCard engine={engines[0]} status={snapshot?.engines.localBridge}
        highlight={highlight?.engineId === "localBridge" ? highlight : null} />}
      {!webMode && <SetCard title="本机硬件">
        <SetRow label="GPU" desc={gpu ? `${gpu.name} · 显存 ${gpu.vramMb || "未知"}${gpu.vramMb ? " MB" : ""}` : "暂无硬件信息"} children={null} />
        <SetRow label="图形计算" desc={gpu
          ? `DirectML ${gpu.supportsDirectMl ? "支持" : "不支持"} · CUDA ${gpu.supportsCuda ? "支持" : "不支持"}`
          : "DirectML / CUDA 待检测"} children={null} />
        <SetRow label="上次检测" desc={checked ? new Date(checked).toLocaleString("zh-CN") : "尚未检测"} children={null} />
      </SetCard>}
      {engines.filter(engine => engine.id !== "localBridge").map(engine =>
        <EngineCard key={engine.id} engine={engine} status={snapshot?.engines[engine.id]}
          highlight={highlight?.engineId === engine.id ? highlight : null} />)}
      {webMode && <NasMirrorFilesCard />}
      <MirrorSettings />
    </SetPage>
  );
}
