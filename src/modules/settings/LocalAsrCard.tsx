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

/** 与助手共用本地 ASR，下载任务保存在 store，关闭设置不丢进度。 */
export function LocalAsrCard() {
  const { status, error: storeError, taskId, progress } = useLocalAsr();
  const defaultKey = useSettings(s => s.settings.models.defaults.asr);
  const [expanded, setExpanded] = useState(false);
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
  return <section className="local-asr-card">
    <div className="local-asr-actions"><b>本地语音识别 ASR</b><span>{defaultModel?.ready ? `已启用 · ${defaultModel.name}` : "录音转文字 · 可离线运行"}</span><button className="btn sm" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>{expanded ? "收起" : "配置与试用"}</button></div>
    {expanded && <>
      <p className="set-hint">用于助手语音输入与语音通话的听写。下载后录音在本机处理，无需 API Key、Python 或独立显卡；语言回复和朗读仍使用各自配置的模型。</p>
      {!isTauri && <p role="status">请在 MOMO 桌面应用中配置本地模型。</p>}
      <div className="local-asr-actions" role="group" aria-label="本地语音识别配置方式">
        {([["default", "默认配置 / 下载"], ["manual", "自己选择"], ["scan", "搜索本地已下载"]] as const).map(([key, label]) => <button key={key} className={`btn sm ${mode === key ? "primary" : ""}`} aria-pressed={mode === key} onClick={() => setMode(key)}>{label}</button>)}
      </div>
      {mode === "default" && <div className="local-asr-presets">
        {status?.presets.map(p => {
          const model = status.models.find(m => m.id === p.id || m.path.replace(/\\/g, "/").toLowerCase().endsWith(`/models/${p.file}`));
          const enabled = !!model?.ready && defaultKey === `local-asr::${model.id}`;
          return <div key={p.id} className="local-asr-preset"><b>{p.name}</b><small>{p.note}</small>
            <span className={`set-badge ${enabled ? "ok" : "dim"}`}>{enabled ? "已启用" : model?.ready ? "已安装 · 可离线使用" : model ? "已下载 · 需修复引擎" : "未安装"}</span>
            <button className={`btn sm ${p.id === "whisper-base" ? "primary" : ""}`} disabled={blocked || !isTauri || enabled} onClick={() => model?.ready ? enable(model.id) : void install(p.id)}>{enabled ? "已启用" : model?.ready ? "启用已安装模型" : model ? "修复并启用" : "下载并启用"}</button>
          </div>;
        })}
        <small>官方来源：ggml-org/whisper.cpp 与 ggerganov/whisper.cpp。首次需要联网，完成后可离线使用。网络不可达时可手动导入。</small>
      </div>}
      {mode === "manual" && <><p className="set-hint">选择 whisper.cpp 的 ggml-*.bin 模型；现有文件保留原位置。其他格式（如 SenseVoice ONNX、PyTorch）不能直接交给此引擎。</p><div className="local-asr-actions"><button className="btn sm" disabled={blocked || !isTauri} onClick={() => void choose("model")}>选择模型文件</button><button className="btn sm" disabled={blocked || !isTauri} onClick={() => void choose("engine")}>选择识别引擎</button><button className="btn sm" disabled={blocked || !isTauri} onClick={() => void install("engine")}>仅下载官方引擎</button></div></>}
      {mode === "scan" && <><p className="set-hint">搜索 MOMO 配置目录、下载目录及用户 models 文件夹；也可指定目录。搜索有深度和数量限制，不扫描整盘。</p><div className="local-asr-actions"><button className="btn sm" disabled={blocked || !isTauri} onClick={() => void search(false)}>搜索常用目录</button><button className="btn sm" disabled={blocked || !isTauri} onClick={() => void search(true)}>选择文件夹搜索</button></div>
        {scan && <div>{scan.candidates.length === 0 && <p>未找到兼容模型或引擎，可选择其他目录或使用默认下载。</p>}{scan.truncated && <p>已到扫描上限，未搜索全部子目录；请选择更具体的文件夹。</p>}{scan.candidates.map(c => <div className="local-asr-file" key={c.path}><span title={c.path}>{c.kind === "model" ? "模型" : "引擎"} · {c.path}</span><button className="btn sm" disabled={blocked} onClick={() => void run(async () => { await useLocalAsr.getState().bind(c.kind === "model" ? { modelPath: c.path } : { executable: c.path }); })}>使用此文件</button></div>)}</div>}
      </>}
      {progress && <div role="status"><p>{progress.stage} {progress.total > 0 ? `${Math.round(progress.received / progress.total * 100)}%` : ""}</p><progress max={progress.total || 1} value={progress.received} /><button className="btn sm" onClick={() => void useLocalAsr.getState().cancel().catch(e => setError(errMsg(e)))}>停止下载</button></div>}
      <div className="local-asr-installed"><b>本机模型</b>{status?.models.length ? status.models.map(m => <div className="local-asr-file" key={m.id}><span title={m.path}>{m.name}<small>{m.ready ? "已就绪" : "模型或引擎缺失"} · {m.path}</small></span><button className="btn sm" disabled={blocked || !m.ready || defaultKey === `local-asr::${m.id}`} onClick={() => enable(m.id)}>{defaultKey === `local-asr::${m.id}` ? "默认识别" : "设为默认"}</button></div>) : <p className="set-hint">尚未登记模型，请选择上方任一方式。</p>}</div>
      <p className="set-hint">引擎：{status?.engineReady ? status.executable : "尚未配置"}</p>
      <div className="local-asr-actions"><button className="btn sm" disabled={!isTauri || blocked} onClick={() => void run(() => useLocalAsr.getState().refresh())}>刷新状态</button><button className="btn sm" disabled={!status?.root} onClick={() => void run(async () => { if (status?.root) await openPath(status.root); })}>打开配置目录</button><button className="btn sm primary" disabled={!isTauri || !defaultModel?.ready || (blocked && !recording)} onClick={() => void record()}>{recording ? "结束录音并识别" : "试用麦克风（最多 30 秒）"}</button>{busy && controller.current && !recording && <button className="btn sm" onClick={() => controller.current?.abort()}>停止识别</button>}</div>
      {busy && <p role="status">正在处理，请稍候…</p>}
      {result && <p className="local-asr-result" role="status">{result}</p>}
      {(error || storeError) && <p role="alert">{error || storeError}</p>}
    </>}
  </section>;
}
