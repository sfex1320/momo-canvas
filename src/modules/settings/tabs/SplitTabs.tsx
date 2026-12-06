/**
 * 设置重构后拆出的独立页面：每页只承担一件事。
 * 页面骨架统一使用 SetUI（页面 → 卡片 → 字段行），长说明收进 ⓘ。
 */
import { useEffect, useState } from "react";
import { normalizeProxyEndpoint, useSettings } from "../../../core/stores/settingsStore";
import type { ProxyEndpoint, ProxyCoreCfg } from "../../../core/types";
import { errMsg, isTauri, uid } from "../../../core/utils";
import { getBrowserStorageStatus, type BrowserStorageStatus } from "../../../core/browserStorage";
import { xfetch, privateHost } from "../../../core/services/http";
import { inspectProxyCore, invalidateProxyEnvironment, parseProxyCoreImport, stopProxyCore, useProxyCore } from "../../../core/proxyCore";
import { useUi } from "../../../core/stores/uiStore";
import { useUsage } from "../../../core/stores/usageStore";
import { useLocalGguf } from "../../../core/stores/localGgufStore";
import { useSkills } from "../../../core/stores/skillStore";
import { NumberInput } from "../../../ui/NumberInput";
import { ModelPicker } from "../../../ui/ModelPicker";
import { Switch } from "../../../ui/kit";
import { IcBrain, IcDownload, IcGear, IcGlobe, IcPlus, IcUpload, IcWand } from "../../../ui/icons";
import { PopSelect } from "../../../ui/PopSelect";
import { CodexBridgeCard } from "../CodexBridgeCard";
import { LocalAsrCard } from "../LocalAsrCard";
import { VectorPartsCard } from "../VectorPartsCard";
import { ImageRequestSettings } from "../ImageRequestSettings";
import { GgufManageDialog } from "../GgufImportDialog";
import { exportCfg, importCfg } from "../cfgIO";
import { SetCard, SetCollapse, SetPage, SetRow } from "../SetUI";

export function CodexTab() {
  return (
    <SetPage title="Codex 会员" desc="用本机 Codex 的 ChatGPT 登录额度来对话和生图，按顺序完成连接即可。">
      <CodexBridgeCard />
    </SetPage>
  );
}

export function AsrTab() {
  return (
    <SetPage title="语音识别" desc="本机离线把录音转成文字，供创作助手的语音输入和语音通话使用。">
      <LocalAsrCard />
    </SetPage>
  );
}

export function VectorPartsTab() {
  return (
    <SetPage title="部件识别" desc="装好后，矢量重建的“结构化重绘”能自动认出手、鞋、鞋带等部件并命名；不装也能用，按几何分块。">
      <VectorPartsCard />
    </SetPage>
  );
}

export function SkillsTab() {
  const skills = useSkills((s) => s.skills);
  const enabled = skills.filter((s) => s.enabled !== false).length;
  return (
    <SetPage title="Skill 库" desc="Skill 是可复用的创作规则包，例如分镜写法、提示词规范，可在助手和导演台中绑定使用。">
      <SetCard title="已安装的 Skill" badge={<span className="set-badge dim">{enabled} / {skills.length} 个启用</span>}
        help="支持导入 SKILL.md 单文件、Claude 风格 zip 包和 .momoskill 包；导入后可在详情里勾选适用位置。">
        <SetRow label="管理 Skill" desc="导入、启用或停用、编辑说明与适用位置">
          <button className="btn sm primary" onClick={() => useUi.getState().setSkillMgrOpen(true)}><IcWand size={14} /> 打开 Skill 管理</button>
        </SetRow>
      </SetCard>
    </SetPage>
  );
}

import { isWebCloudApp } from "../../../platform/env";
import type { detectLocalLlm } from "../../../core/runtimeCenter";

function BridgeLocalModels() {
  const [result, setResult] = useState<Awaited<ReturnType<typeof detectLocalLlm>>>();
  const [message, setMessage] = useState("");
  const [checking, setChecking] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    async function refresh() {
      setChecking(true);
      setMessage("");
      setResult(undefined);
      try {
        const { getLocalBridgeStatus } = await import("../../../platform/localBridgeClient");
        if (await getLocalBridgeStatus() !== "paired") throw new Error("请先下载并连接本机引擎，再查看这台电脑上的模型。");
        const { detectLocalLlm } = await import("../../../core/runtimeCenter");
        const found = await detectLocalLlm();
        if (active) setResult(found);
      } catch (error) {
        if (active) setMessage(errMsg(error));
      } finally {
        if (active) setChecking(false);
      }
    }
    void refresh();
    return () => { active = false; };
  }, [attempt]);
  return <SetPage title="本地模型" desc="查看这台电脑上的 Ollama 服务与 GGUF 模型文件。">
    {message && <SetCard title="本机引擎" desc={message} actions={<button className="btn sm" onClick={() => useUi.getState().openSettings("runtimeCenter")}>本地引擎与环境</button>} />}
    <button className="btn sm" disabled={checking} onClick={() => setAttempt(n => n + 1)}>{checking ? "正在检测…" : "重新检测"}</button>
    {result && <>
      <SetCard title="Ollama" desc={result.ollamaOnline ? "本机服务在线。使用 ollama pull 安装模型后可重新检测。" : "启动本机 Ollama 服务后重新检测。"}>
        {result.ollamaModels.map(name => <div className="set-list-item" key={name}>{name}</div>)}
        {result.ollamaOnline && !result.ollamaModels.length && <p className="set-hint">服务中尚无模型。</p>}
      </SetCard>
      <SetCard title="GGUF 模型文件" desc="将 .gguf 文件放入 %APPDATA%/MOMO/gguf 后重新检测。">
        {result.ggufFiles.map(f => <SetRow key={f.path} label={f.name} desc={f.path}><span>{(f.sizeBytes / 1024 ** 2).toFixed(1)} MB</span></SetRow>)}
        {!result.ggufFiles.length && <p className="set-hint">尚未发现 GGUF 文件。</p>}
      </SetCard>
    </>}
  </SetPage>;
}

export function LocalModelsTab() {
  return isWebCloudApp ? <BridgeLocalModels /> : <DesktopLocalModels />;
}

function DesktopLocalModels() {
  const models = useLocalGguf((s) => s.models);
  const [mgrOpen, setMgrOpen] = useState(false);
  return (
    <SetPage title="本地模型" desc="在本机运行对话模型，不联网、不需要 API Key。">
      <SetCard title="GGUF 模型" badge={<span className={`set-badge ${models.length ? "ok" : "dim"}`}>{models.length ? `已导入 ${models.length} 个` : "未导入"}</span>}
        help="导入 .gguf 文件后会自动注册为一个本地服务商，并按需启动 llama-server；带 mmproj 视觉投影文件的模型可以识图。"
        actions={<>
          {models.length ? <button className="btn sm" onClick={() => setMgrOpen(true)}>管理</button> : null}
          <button className="btn sm primary" onClick={() => useUi.getState().setGgufImportOpen(true)}><IcPlus size={14} /> 添加 .gguf</button>
        </>}>
        {models.length ? (
          <div className="set-list">
            {models.map((m) => (
              <div key={m.id} className="set-list-item">
                <IcBrain size={16} />
                <span className="set-list-name">{m.name}</span>
                <span className="set-list-meta">{m.mmprojPath ? "视觉 · " : ""}{m.sizeBytes ? `${(m.sizeBytes / 1024 ** 3).toFixed(1)} GB` : ""}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="set-hint">还没有本地模型。点右上角“添加 .gguf”选择文件。</p>
        )}
      </SetCard>
      <SetCard title="运行引擎">
        <SetRow label="llama-server" desc="本地模型的运行程序路径与启动参数">
          <button className="btn sm" onClick={() => useUi.getState().setLocalLlmSetupOpen(true)}><IcGear size={14} /> 配置引擎</button>
        </SetRow>
      </SetCard>
      <SetCard title="Ollama">
        <SetRow label="Ollama 本地服务" desc="作为一个服务商添加（默认 http://127.0.0.1:11434），无需 API Key">
          <button className="btn sm" onClick={() => useUi.getState().openSettings("providers")}>去添加</button>
        </SetRow>
      </SetCard>
      <GgufManageDialog open={mgrOpen} onClose={() => setMgrOpen(false)} />
    </SetPage>
  );
}

export function RequestTab() {
  return (
    <SetPage title="请求与上传" desc="调整绘画请求的等待时长和参考图上传方式，修改后对新请求生效。">
      <ImageRequestSettings />
    </SetPage>
  );
}

export function NetworkBackupTab() {
  const network = useSettings((s) => s.settings.network);
  const update = useSettings((s) => s.update);
  return (
    <SetPage title="网络与备份" desc="公网连接方式，以及设置的导出与恢复。">
      <ServerCoreCard />
      <section className="set-card" data-testid="model-network-settings">
        <div className="set-card-h"><span className="set-card-title">网络连接</span></div>
        <SetRow label="未单独设置的服务商：直连" desc="关闭后跟随 Windows 系统代理；仅影响“跟随全局”的请求" help="本机和局域网地址始终直连，不受此开关影响。">
          <Switch label="未单独设置的服务商：直连" on={network.directAll} onChange={(on) => update("network", { ...network, directAll: on })} />
        </SetRow>
      </section>
      <SetCollapse title="高级" hint="HTTP / HTTPS 转发节点"><ProxyNodesCard /></SetCollapse>
      <section className="set-card" data-testid="model-backup-settings">
        <div className="set-card-h"><span className="set-card-title">配置备份</span></div>
        <SetRow label="导出配置" desc="不含 API Key、转发密码与服务器凭据">
          <button className="btn sm" onClick={() => void exportCfg(true)}><IcDownload size={14} /> 导出</button>
        </SetRow>
        <SetRow label="加密分享包" desc="含 API Key，不含服务器凭据；只发给信任的人">
          <button className="btn sm" onClick={() => void exportCfg(false)}><IcDownload size={14} /> 导出加密包</button>
        </SetRow>
        <SetRow label="导入配置" desc="从 .json 或 .momocfg 文件恢复设置">
          <button className="btn sm" onClick={() => void importCfg()}><IcUpload size={14} /> 导入</button>
        </SetRow>
      </section>
      {!isTauri && <PreviewStorageStatus />}
    </SetPage>
  );
}

function PreviewStorageStatus() {
  const [status, setStatus] = useState<BrowserStorageStatus>();
  useEffect(() => {
    let active = true;
    void getBrowserStorageStatus().then(value => { if (active) setStatus(value); });
    return () => { active = false; };
  }, []);
  if (!status) return null;
  const usage = status.usage === undefined ? "" : ` · 此站点已用约 ${(status.usage / 1024 ** 2).toFixed(1)} MiB（浏览器估算）`;
  return <p className="set-hint" data-testid="preview-storage-status">浏览器预览存储：{status.backend}{status.backend === "localStorage" ? "（IndexedDB 不可用，已退回）" : ""}{usage}</p>;
}

function ServerCoreCard() {
  const network = useSettings(s => s.settings.network);
  const providers = useSettings(s => s.settings.models.providers);
  const reason = useProxyCore(s => s.reason);
  const lastError = useProxyCore(s => s.lastError);
  const core = network.core ?? { mode: "auto", nodes: [] };
  const [paste, setPaste] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  useEffect(() => {
    void inspectProxyCore();
    const focus = () => { invalidateProxyEnvironment(); void inspectProxyCore(); };
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, []);
  const save = async (next: ProxyCoreCfg) => {
    setError(""); setBusy(true);
    try {
      await stopProxyCore();
      const s = useSettings.getState();
      s.update("network", { ...s.settings.network, core: next });
      invalidateProxyEnvironment(); await inspectProxyCore();
      return true;
    } catch (e) { setError(errMsg(e)); return false; }
    finally { setBusy(false); }
  };
  const importText = async (source: string) => {
    try {
      const added = parseProxyCoreImport(source);
      if (await save({ ...core, nodes: [...core.nodes, ...added], primaryId: core.primaryId ?? added[0].id })) { setText(""); setPaste(false); }
    } catch (e) { setError(errMsg(e)); }
  };
  const importFile = async () => {
    setError("");
    try {
      if (!isTauri) { setError("请在桌面版选择文件，或使用粘贴导入"); return; }
      const { open } = await import("@tauri-apps/plugin-dialog");
      const path = await open({ multiple: false, filters: [{ name: "服务器节点", extensions: ["json"] }] });
      if (typeof path !== "string") return;
      const { readTextFile } = await import("@tauri-apps/plugin-fs");
      await importText(await readTextFile(path));
    } catch { setError("节点文件读取失败，请重试或使用粘贴导入"); }
  };
  const test = async (id: string) => {
    setBusy(true); setResult("测试中…");
    const started = performance.now();
    try {
      const response = await xfetch("https://www.gstatic.com/generate_204", { method: "GET" }, { coreTest: id, timeoutMs: 8000 });
      if (!response.ok) throw Error(`连通测试返回 HTTP ${response.status}`);
      setResult(`连通 · ${Math.round(performance.now() - started)} 毫秒`);
    } catch (e) { setResult(errMsg(e)); }
    finally { setBusy(false); await stopProxyCore().catch(() => {}); await inspectProxyCore(); }
  };
  const remote = providers.filter(p => !p.id.startsWith("local-") && p.id !== "codex-membership" && /^https?:\/\//i.test(p.baseUrl) && !privateHost(p.baseUrl));
  const suggested = (url: string) => { try { return /^(api\.openai\.com|api\.anthropic\.com|api\.x\.ai|(.+\.)?googleapis\.com)$/i.test(new URL(url).hostname); } catch { return false; } };
  return <SetCard title="我的服务器（内置代理）"
    help="内核为开源 mihomo v1.19.32（GPL-3.0）。仅监听本机 HTTP 端口并使用每次启动随机口令，不修改系统代理、Clash 或服务器。自动模式检测 fake-ip 或已开启的系统代理；仅发现代理进程不视为已接管。Clash TUN 开着时，MOMO 的“直连”和内核出站也会经过 Clash。节点凭据由本机 DPAPI 加密保存，不随配置导出。Codex 会员通道不受此设置影响。"
    actions={<><button className="btn sm" disabled={busy} onClick={() => void importFile()}><IcUpload size={14} /> 导入文件</button><button className="btn sm" disabled={busy} onClick={() => { setPaste(!paste); setText(""); setError(""); }}><IcPlus size={14} /> 粘贴导入</button></>}>
    <SetRow label="内置代理" desc="服务商勾选“走服务器”后按需连接">
      <PopSelect title="内置代理模式" value={core.mode} disabled={busy} options={[
        { value: "auto", label: "自动（推荐）", icon: <IcWand size={16} /> },
        { value: "on", label: "开启", icon: <IcGlobe size={16} /> },
        { value: "off", label: "关闭", icon: <IcGear size={16} /> },
      ]} onChange={v => void save({ ...core, mode: v as ProxyCoreCfg["mode"] })} />
    </SetRow>
    <SetRow label="状态" desc={lastError ? `出错：${lastError}` : reason}>
      <button className="btn sm" disabled={busy} onClick={() => { invalidateProxyEnvironment(); void inspectProxyCore(); }}>刷新</button>
    </SetRow>
    {paste && <div className="proxy-node-editor">
      <SetRow label="节点 JSON 或分享链接" stack help="支持 JSON 对象、数组、proxies 数组或每行一条 Hysteria2 / VLESS 链接。粘贴区包含凭据，仅用于本次导入。">
        <textarea className="input proxy-core-import" aria-label="节点导入内容" autoComplete="off" spellCheck={false} value={text} onChange={e => setText(e.target.value)} />
      </SetRow>
      <div className="set-actions"><button className="btn sm primary" disabled={busy || !text.trim()} onClick={() => void importText(text)}>导入节点</button><button className="btn sm" onClick={() => { setText(""); setPaste(false); }}>取消</button></div>
    </div>}
    {core.nodes.map((n, index) => <SetRow key={n.id} label={<>{n.name} {(core.primaryId ?? core.nodes[0]?.id) === n.id && <span className="set-badge dim">主节点</span>}</>} desc={`${n.kind === "vless" ? "VLESS" : "Hysteria2"} · ${n.server.includes(":") ? `[${n.server}]` : n.server}:${n.port}`}>
      <div className="set-actions">
        <button className="btn sm" disabled={busy} onClick={() => void test(n.id)}>测试连通</button>
        <button className="btn sm" disabled={busy || (core.primaryId ?? core.nodes[0]?.id) === n.id} onClick={() => void save({ ...core, primaryId: n.id })}>设为主节点</button>
        <button className="btn sm" disabled={busy} onClick={() => { const nodes = core.nodes.filter((_,i) => i !== index); void save({ ...core, nodes, primaryId: core.primaryId === n.id ? nodes[0]?.id : core.primaryId }); }}>删除</button>
      </div>
    </SetRow>)}
    {!core.nodes.length && <p className="set-hint">导入服务器节点后，勾选下方服务商即可使用。</p>}
    {result && <p className="set-hint proxy-test-result" role="status">{result} · 临时测试内核本身；TUN 开着时也会经过 Clash</p>}
    {error && <p className="set-hint danger proxy-test-result" role="alert">{error}</p>}
    <SetCollapse title="走服务器的服务商" hint={`${remote.filter(p => p.route?.mode === "server").length} 个已选择`} defaultOpen>
      {remote.length ? remote.map(p => <SetRow key={p.id} label={<>{p.name} {suggested(p.baseUrl) && <span className="set-badge dim">建议</span>}</>}>
        <Switch label={`${p.name}走服务器`} on={p.route?.mode === "server"} onChange={on => { const s = useSettings.getState(); const latest = s.settings.models.providers.find(x => x.id === p.id); if (latest) s.upsertProvider({ ...latest, route: { mode: on ? "server" : "inherit" } }); }} />
      </SetRow>) : <p className="set-hint">还没有公网服务商，请先在模型配置中添加。</p>}
    </SetCollapse>
  </SetCard>;
}

function ProxyNodesCard() {
  const network = useSettings(s => s.settings.network);
  const providers = useSettings(s => s.settings.models.providers);
  const [draft, setDraft] = useState<ProxyEndpoint | null>(null);
  const [clearPassword, setClearPassword] = useState(false);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, string>>({});
  const nodes = network.proxies ?? [];
  const saved = nodes.find(p => p.id === draft?.id);
  const edit = (node?: ProxyEndpoint) => {
    setDraft(node ? { ...node, password: "" } : { id: uid(8), name: "", url: "", username: "", password: "" });
    setClearPassword(false); setError("");
  };
  const updateNodes = (proxies: ProxyEndpoint[]) => {
    const state = useSettings.getState();
    state.update("network", { ...state.settings.network, proxies });
  };
  const save = () => {
    if (!draft) return;
    const node = normalizeProxyEndpoint({ ...draft, password: clearPassword ? "" : draft.password || saved?.password });
    if (!node || !draft.name.trim()) { setError("请填写名称和有效的 HTTP/HTTPS 代理地址，认证请填在用户名与密码栏"); return; }
    updateNodes(saved ? nodes.map(p => p.id === node.id ? node : p) : [...nodes, node]);
    setDraft(null); setError("");
  };
  const testNode = async (node: ProxyEndpoint) => {
    setTesting(node.id);
    setResults(s => ({ ...s, [node.id]: "测试中…" }));
    const started = performance.now();
    try {
      const response = await xfetch("https://www.gstatic.com/generate_204", { method: "GET" }, { proxyId: node.id, timeoutMs: 8000 });
      if (!response.ok) throw Error(`连通测试返回 HTTP ${response.status}`);
      setResults(s => ({ ...s, [node.id]: `连通 · ${Math.round(performance.now() - started)} 毫秒` }));
    } catch (e) { setResults(s => ({ ...s, [node.id]: errMsg(e) })); }
    finally { setTesting(null); }
  };
  return <SetCard title="转发节点"
    help="仅支持 HTTP/HTTPS 代理（不支持 SOCKS、VLESS、Hysteria 等协议）；本机与局域网地址始终直连；Codex 会员通道不受此设置影响。"
    actions={<button className="btn sm" onClick={() => edit()}><IcPlus size={14} /> 添加节点</button>}>
    {nodes.length ? nodes.map(node => {
      const refs = providers.filter(p => p.route?.mode === "proxy" && p.route.proxyId === node.id).length;
      return <div key={node.id}>
        <SetRow label={node.name} desc={new URL(node.url).host}>
          <div className="set-actions">
            <button className="btn sm" disabled={testing !== null} onClick={() => void testNode(node)}>测试连通</button>
            <button className="btn sm" onClick={() => edit(node)}>编辑</button>
            <button className="btn sm" onClick={() => {
              if (refs && deleting !== node.id) { setDeleting(node.id); return; }
              updateNodes(nodes.filter(p => p.id !== node.id)); setDeleting(null);
              if (draft?.id === node.id) setDraft(null);
            }}>{deleting === node.id ? "确认删除" : "删除"}</button>
            {deleting === node.id && <button className="btn sm" onClick={() => setDeleting(null)}>取消</button>}
          </div>
        </SetRow>
        {deleting === node.id && <p className="set-hint warn" role="alert">{refs} 个服务商正在引用；删除后请求会报错，不会改为直连。</p>}
        {results[node.id] && <p className="set-hint proxy-test-result" role="status">{results[node.id]}</p>}
      </div>;
    }) : <p className="set-hint">添加后，可在服务商的“网络”中选择。</p>}
    {draft && <div className="proxy-node-editor">
      <SetRow label="名称"><input className="input" value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></SetRow>
      <SetRow label="地址"><input className="input" placeholder="https://host:port 或 http://host:port" value={draft.url} onChange={e => setDraft({ ...draft, url: e.target.value })} /></SetRow>
      <SetRow label="用户名"><input className="input" autoComplete="off" value={draft.username ?? ""} onChange={e => setDraft({ ...draft, username: e.target.value })} /></SetRow>
      <SetRow label="密码">
        <div className="set-actions">
          <input className="input" type="password" autoComplete="new-password" placeholder={saved?.password && !clearPassword ? "已保存，留空保持" : "可选"} value={draft.password ?? ""} onChange={e => { setClearPassword(false); setDraft({ ...draft, password: e.target.value }); }} />
          {saved?.password && <button className="btn sm" onClick={() => { setClearPassword(true); setDraft({ ...draft, password: "" }); }}>清除已保存密码</button>}
        </div>
      </SetRow>
      {error && <p className="set-hint danger" role="alert">{error}</p>}
      <div className="set-actions"><button className="btn sm primary" onClick={save}>保存节点</button><button className="btn sm" onClick={() => setDraft(null)}>取消</button></div>
    </div>}
  </SetCard>;
}

export function BudgetTab() {
  const retry = useSettings((s) => s.settings.retry);
  const budget = useSettings((s) => s.settings.budget);
  const update = useSettings((s) => s.update);
  const num = (v: string) => Number(v) || 0;
  return (
    <SetPage title="预算与重试" desc="控制花费上限，以及请求失败后的重试与兜底模型。">
      <SetCard title="预算护栏" help="超日预算会阻断并报错；超过确认阈值会弹窗确认。Token 类（对话、分镜）按实际记账，暂不预拦。填 0 表示不限制。">
        <SetRow label="日预算上限" desc="当天累计花费超过后停止生成">
          <span className="set-unit-input">¥<NumberInput className="input sm" type="number" value={budget.dailyCap} onChange={(e) => update("budget", { ...budget, dailyCap: num(e.target.value) })} /></span>
        </SetRow>
        <SetRow label="单次二次确认" desc="单次预估花费超过此值时先确认">
          <span className="set-unit-input">¥<NumberInput className="input sm" type="number" value={budget.confirmOverCost} onChange={(e) => update("budget", { ...budget, confirmOverCost: num(e.target.value) })} /></span>
        </SetRow>
      </SetCard>
      <SetCard title="失败重试" help="遇到中转站 429、5xx 或网络抖动时自动重试。幂等请求（轮询、搜索、下载）没有扣费风险；生成类重试可能重复扣费，默认关闭。">
        <SetRow label="查询与下载类" desc="轮询、搜索、下载失败时重试，不扣费">
          <span className="set-unit-input"><NumberInput className="input sm" type="number" value={retry.idempotentMax} onChange={(e) => update("retry", { ...retry, idempotentMax: num(e.target.value) })} />次</span>
        </SetRow>
        <SetRow label="生成类" desc="生成失败后重新提交，可能重复扣费">
          <span className="set-unit-input"><NumberInput className="input sm" type="number" value={retry.submitMax} onChange={(e) => update("retry", { ...retry, submitMax: num(e.target.value) })} />次</span>
        </SetRow>
      </SetCard>
      <SetCard title="备用模型" help="主模型重试用完后，换用备用模型再试一次。留空表示不兜底；建议选与主模型同家族的模型，跨家族时参数会自动适配。">
        <SetRow label="绘画备用"><ModelPicker role="image" value={retry.fallbackImage || undefined} onChange={(v) => update("retry", { ...retry, fallbackImage: v || "" })} /></SetRow>
        <SetRow label="视频备用"><ModelPicker role="video" value={retry.fallbackVideo || undefined} onChange={(v) => update("retry", { ...retry, fallbackVideo: v || "" })} /></SetRow>
        <SetRow label="音频备用"><ModelPicker role="audio" value={retry.fallbackAudio || undefined} onChange={(v) => update("retry", { ...retry, fallbackAudio: v || "" })} /></SetRow>
      </SetCard>
    </SetPage>
  );
}

export function UsageStatsTab() {
  // rangeUsage/todayCost 每次返回新对象，不能做 selector（会无限重渲染）；切到此页时读一次即可
  const range = useUsage.getState().rangeUsage(7);
  const todayCost = useUsage.getState().todayCost();
  const maxCost = Math.max(0.01, ...range.rows.map((r) => r.cost));
  const calls7 = range.rows.reduce((s, r) => s + r.calls, 0);
  const fails7 = range.rows.reduce((s, r) => s + r.fails, 0);
  return (
    <SetPage title="用量统计" desc="按模型单价估算花费，仅供参考，以服务商账单为准。">
      <SetCard title="近 7 天">
        <div className="set-stats">
          <div className="set-stat"><b>¥{todayCost.toFixed(2)}</b><span>今日花费</span></div>
          <div className="set-stat"><b>¥{range.total.toFixed(2)}</b><span>7 天累计</span></div>
          <div className="set-stat"><b>{calls7}</b><span>调用次数</span></div>
          <div className="set-stat"><b>{fails7}</b><span>失败次数</span></div>
        </div>
        {range.rows.length ? (
          <div className="set-usage-bars">
            {range.rows.map((r) => (
              <div key={r.day} className="set-usage-bar">
                <span className="set-usage-day">{r.day.slice(5)}</span>
                <span className="set-usage-track"><i style={{ width: `${Math.max(2, (r.cost / maxCost) * 100)}%` }} /></span>
                <span className="set-usage-val">¥{r.cost.toFixed(2)} · {r.calls} 次{r.fails ? ` · 失败 ${r.fails}` : ""}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="set-hint">还没有用量记录，生成图片或视频后这里会出现数据。</p>
        )}
      </SetCard>
    </SetPage>
  );
}
