import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { openPath } from "@tauri-apps/plugin-opener";
import { useLocalAsr } from "../../core/stores/localAsrStore";
import { useSettings } from "../../core/stores/settingsStore";
import { transcribeLocal } from "../../core/services/localAsr";
import { errMsg, isTauri } from "../../core/utils";
import { toast } from "../../core/stores/uiStore";
import type { LocalAsrScan } from "../../core/types";
import { SetCard } from "./SetUI";

/** 与助手共用本地 ASR，下载任务保存在 store，关闭设置不丢进度。 */
export function LocalAsrCard() {
  const { status, error: storeError, taskId, progress } = useLocalAsr();
  const defaultKey = useSettings(s => s.settings.models.defaults.asr);
  const [mode, setMode] = useState<"default" | "manual" | "scan">("default");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [scan, setScan] = useState<LocalAsrScan>();
  const [recording, setRecording] = useState(false), [result, setResult] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const controller = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  const defaultModel = status?.models.find(m => defaultKey === `local-asr::${m.id}`);
  const blocked = busy || !!taskId || recording;
  const enable = (id: string) => useSettings.getState().setDefault("asr", `local-asr::${id}`);
  const release = () => {
    if (timer.current) clearTimeout(timer.current);
    if (recorder.current?.state === "recording") recorder.current.stop();
    stream.current?.getTracks().forEach(t => t.stop()); stream.current = null;
  };
  useEffect(() => {
    alive.current = true;
    void useLocalAsr.getState().refresh();
    return () => { alive.current = false; controller.current?.abort(); release(); };
  }, []);
  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError("");
    try { await action(); } catch (e) { if (alive.current) setError(errMsg(e)); }
    finally { if (alive.current) setBusy(false); }
  };
  const install = (id: string) => run(async () => {
    const state = await useLocalAsr.getState().install(id);
    const preset = state.presets.find(p => p.id === id);
    const installedPath = `${state.root.replace(/\\/g, "/")}/models/${preset?.file}`.toLowerCase();
    const model = state.models.find(m => m.ready && preset && m.path.replace(/\\/g, "/").toLowerCase().endsWith(installedPath));
    if (!model) throw new Error("文件已下载，但识别引擎或模型未就绪，请刷新状态检查");
    enable(model.id);
    toast(`已启用 ${model.name}，可以试用麦克风了`, "ok");
  });
  const choose = (kind: "model" | "engine") => run(async () => {
    const path = await open({ title: kind === "model" ? "选择 whisper.cpp GGML 语音模型" : "选择 whisper-cli.exe（同目录需保留 DLL）", filters: [{ name: kind === "model" ? "Whisper 模型" : "Whisper 引擎", extensions: [kind === "model" ? "bin" : "exe"] }] });
    if (typeof path === "string") await useLocalAsr.getState().bind(kind === "model" ? { modelPath: path } : { executable: path });
  });
  const search = (pick: boolean) => run(async () => {
    let directory: string | undefined;
    if (pick) { const path = await open({ directory: true, title: "选择要搜索的模型文件夹" }); if (typeof path !== "string") return; directory = path; }
    setScan(await invoke<LocalAsrScan>("local_asr_scan", { directory }));
  });
  const record = async () => {
    if (recording) { release(); setRecording(false); return; }
    if (!defaultModel?.ready) return;
    setError(""); setResult(""); setBusy(true);
    const abort = new AbortController(); controller.current = abort;
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current || abort.signal.aborted) { media.getTracks().forEach(t => t.stop()); return; }
      stream.current = media;
      const rec = new MediaRecorder(media); recorder.current = rec;
      const chunks: Blob[] = [];
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      rec.onerror = () => { setError("录音失败，请检查麦克风权限和设备"); abort.abort(); release(); };
      rec.onstop = () => {
        media.getTracks().forEach(t => t.stop());
        if (timer.current) clearTimeout(timer.current);
        if (!alive.current || abort.signal.aborted) { if (alive.current) { setBusy(false); setRecording(false); } return; }
        setRecording(false); setBusy(true);
        void transcribeLocal(defaultModel.id, { audio: new Blob(chunks, { type: rec.mimeType }), lang: "zh", signal: abort.signal })
          .then(text => { if (alive.current) setResult(text || "没有识别到语音，请重试"); })
          .catch(e => { if (alive.current) setError(abort.signal.aborted ? "已停止识别" : errMsg(e)); })
          .finally(() => { if (alive.current) setBusy(false); });
      };
      rec.start(); setRecording(true);
      timer.current = setTimeout(() => { if (rec.state === "recording") rec.stop(); }, 30000);
    } catch (e) { release(); setError(errMsg(e)); }
    finally { if (alive.current) setBusy(false); }
  };
  const statusBadge = defaultModel?.ready ? <span className="set-badge ok">已启用 · {defaultModel.name}</span> : status?.models.some(m => m.ready) ? <span className="set-badge warn">已安装 · 未设为默认</span> : <span className="set-badge dim">未配置</span>;
  return <>
    <SetCard title="语音识别模型" badge={statusBadge}
      desc="用于助手语音输入与语音通话的听写；录音在本机处理，不需要 API Key 或独立显卡。"
      help="语言回复和朗读仍使用各自配置的模型。本地识别引擎为 whisper.cpp，模型为 ggml-*.bin。"
      actions={<><button className="btn sm" disabled={!isTauri || blocked} onClick={() => void run(() => useLocalAsr.getState().refresh())}>刷新状态</button><button className="btn sm" disabled={!status?.root} onClick={() => void run(async () => { if (status?.root) await openPath(status.root); })}>打开配置目录</button></>}>
      {!isTauri && <p className="set-hint warn" role="status">请在 MOMO 桌面应用中配置本地模型。</p>}
      {(error || storeError) && <p className="set-hint danger" role="alert">{error || storeError}</p>}
    </SetCard>

    <SetCard title="① 获取模型"
      help={mode === "default" ? "官方来源：ggml-org/whisper.cpp 与 ggerganov/whisper.cpp。首次需要联网，完成后可离线使用；网络不可达时可手动导入。" : mode === "manual" ? "选择 whisper.cpp 的 ggml-*.bin 模型；现有文件保留原位置。SenseVoice ONNX、PyTorch 等其他格式不能直接交给此引擎。" : "搜索 MOMO 配置目录、下载目录及用户 models 文件夹，也可指定目录。搜索有深度和数量限制，不扫描整盘。"}>
      <div className="set-seg" role="group" aria-label="本地语音识别配置方式">
        {([["default", "下载推荐模型"], ["manual", "选择已有文件"], ["scan", "搜索本地文件"]] as const).map(([key, label]) => <button key={key} className={mode === key ? "on" : ""} aria-pressed={mode === key} onClick={() => setMode(key)}>{label}</button>)}
      </div>
      {mode === "default" && <div className="local-asr-presets">
        {status?.presets.map(p => {
          const model = status.models.find(m => m.id === p.id || m.path.replace(/\\/g, "/").toLowerCase().endsWith(`/models/${p.file}`));
          const enabled = !!model?.ready && defaultKey === `local-asr::${model.id}`;
          return <div key={p.id} className="local-asr-preset"><b>{p.name}</b><small>{p.note}</small>
            <span className={`set-badge ${enabled ? "ok" : "dim"}`}>{enabled ? "已启用" : model?.ready ? "已安装 · 可离线使用" : model ? "已下载 · 需修复引擎" : "未安装"}</span>
            <button className={`btn sm ${p.id === "whisper-base" && !enabled ? "primary" : ""}`} disabled={blocked || !isTauri || enabled} onClick={() => model?.ready ? enable(model.id) : void install(p.id)}>{enabled ? "已启用" : model?.ready ? "启用已安装模型" : model ? "修复并启用" : "下载并启用"}</button>
          </div>;
        })}
      </div>}
      {mode === "manual" && <div className="set-actions"><button className="btn sm" disabled={blocked || !isTauri} onClick={() => void choose("model")}>选择模型文件</button><button className="btn sm" disabled={blocked || !isTauri} onClick={() => void choose("engine")}>选择识别引擎</button><button className="btn sm" disabled={blocked || !isTauri} onClick={() => void install("engine")}>仅下载官方引擎</button></div>}
      {mode === "scan" && <>
        <div className="set-actions"><button className="btn sm" disabled={blocked || !isTauri} onClick={() => void search(false)}>搜索常用目录</button><button className="btn sm" disabled={blocked || !isTauri} onClick={() => void search(true)}>选择文件夹搜索</button></div>
        {scan && <div>{scan.candidates.length === 0 && <p className="set-hint">未找到兼容模型或引擎，可选择其他目录或改用“下载推荐模型”。</p>}{scan.truncated && <p className="set-hint warn">已到扫描上限，未搜索全部子目录；请选择更具体的文件夹。</p>}{scan.candidates.map(c => <div className="local-asr-file" key={c.path}><span title={c.path}>{c.kind === "model" ? "模型" : "引擎"} · {c.path}</span><button className="btn sm" disabled={blocked} onClick={() => void run(async () => { await useLocalAsr.getState().bind(c.kind === "model" ? { modelPath: c.path } : { executable: c.path }); })}>使用此文件</button></div>)}</div>}
      </>}
      {progress && <div className="set-progress" role="status"><span>{progress.stage}</span><progress max={progress.total || 1} value={progress.received} /><b>{progress.total > 0 ? `${Math.round(progress.received / progress.total * 100)}%` : ""}</b><button className="btn sm" onClick={() => void useLocalAsr.getState().cancel().catch(e => setError(errMsg(e)))}>停止下载</button></div>}
    </SetCard>

    <SetCard title="② 本机模型" desc={`识别引擎：${status?.engineReady ? status.executable : "尚未配置"}`}>
      {status?.models.length ? status.models.map(m => <div className="local-asr-file" key={m.id}><span title={m.path}>{m.name}<small>{m.ready ? "已就绪" : "模型或引擎缺失"} · {m.path}</small></span><button className="btn sm" disabled={blocked || !m.ready || defaultKey === `local-asr::${m.id}`} onClick={() => enable(m.id)}>{defaultKey === `local-asr::${m.id}` ? "默认识别" : "设为默认"}</button></div>) : <p className="set-hint">尚未登记模型，请在上一步任选一种方式获取。</p>}
    </SetCard>

    <SetCard title="③ 试用" desc="对着麦克风说一句话，最多 30 秒。">
      <div className="set-actions"><button className="btn sm primary" disabled={!isTauri || !defaultModel?.ready || (blocked && !recording)} onClick={() => void record()}>{recording ? "结束录音并识别" : "开始试用麦克风"}</button>{busy && controller.current && !recording && <button className="btn sm" onClick={() => controller.current?.abort()}>停止识别</button>}{busy && <span className="set-hint" role="status">正在处理，请稍候…</span>}</div>
      {result && <p className="local-asr-result" role="status">{result}</p>}
    </SetCard>
  </>;
}
