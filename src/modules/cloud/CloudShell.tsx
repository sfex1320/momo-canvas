import { CloudTitlebarSlots } from "../shell/Titlebar";
import { triggerThemeWithRipple } from "../../core/themeRippleTransition";
import { UI_SCALES, readUiDisplayPrefs, setUiDisplayAccountScope, setUiDisplayPrefs, subscribeUiDisplayPrefs } from "../../core/uiScale";
import { useSettings } from "../../core/stores/settingsStore";
import { IcLogo, IcChevronD, IcFolder, IcCheck } from "../../ui/icons";
import { PopLayer } from "../../ui/PopSelect";
import { lazy, Suspense, useSyncExternalStore, useCallback, useEffect, useId, useRef, useState, type FormEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { cloudApiBaseUrl } from "../../platform/env";
import { registerCloudWorkspaceSave, useCloudSession } from "../../platform/cloudSession";
import { getLocalBridgeStatus, pairLocalBridge } from "../../platform/localBridgeClient";
import { useUi } from "../../core/stores/uiStore";
import { flushBoards, useBoard } from "../../core/stores/boardStore";
import { flushOpenAgentConversation } from "../../core/stores/agentStore";
import "./cloudShell.css";

async function api<T>(path: string, method = "GET", body?: object): Promise<T> {
  const response = await fetch(cloudApiBaseUrl() + "/api/" + path, {
    method, credentials: "include", cache: "no-store", redirect: "error",
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.message || "请求失败，请重试。");
  return result;
}

function message(error: unknown) {
  return error instanceof Error && /[\u3400-\u9fff]/.test(error.message) ? error.message : "连接失败，请检查网络后重试。";
}

function Dialog({ title, children, close }: { title: string; children: ReactNode; close?: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className="cloud-dialog" aria-labelledby={id}
    onCancel={event => { event.preventDefault(); close?.(); }}>
    <header><h2 id={id}>{title}</h2>{close && <button type="button" onClick={close}>关闭</button>}</header>
    {children}
  </dialog>;
}

function Field({ name, label, type = "text", value, optional = false }: {
  name: string; label: string; type?: string; value?: string | number; optional?: boolean;
}) {
  return <label>{label}<input name={name} type={type} defaultValue={value} required={!optional}
    min={type === "number" ? "0" : undefined} step={type === "number" ? "any" : undefined}
    minLength={name === "newPassword" || name === "initialPassword" ? 8 : undefined}
    maxLength={type === "password" && name !== "apiKey" ? 256 : undefined}
    autoComplete={name === "username" ? "username" : name === "password" || name === "oldPassword" ? "current-password" : type === "password" ? "new-password" : undefined} /></label>;
}

function Form({ children, submit, action }: { children: ReactNode; submit: string; action: (data: FormData) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setError(""); setBusy(true);
    try { await action(data); form.reset(); }
    catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  return <form className="cloud-form" onSubmit={run}><fieldset disabled={busy}>
    {children}<button className="cloud-submit">{busy ? "处理中…" : submit}</button>
  </fieldset>{error && <p role="alert">{error}</p>}</form>;
}
const str = (data: FormData, name: string) => String(data.get(name) ?? "");
const AdminConsole = lazy(() => import("./CloudAdminConsole"));
const spaceKey = (id: string) => "momo.cloud.space." + id;
type Panel = "pair" | "password" | "admin" | "models" | null;

function EntryCard({ title, children, settled = true }: { title: string; children: ReactNode; settled?: boolean }) {
  useEffect(() => {
    if (settled) (window as Window & { __momoHideSplash?: () => void }).__momoHideSplash?.();
  }, [settled]);
  return <main className="cloud-entry"><section className="cloud-entry-card">
    <div className="cloud-wordmark"><IcLogo size={28} />MOMO</div>
    <h1>{title}</h1>{children}
  </section></main>;
}

function AccountMenu({ busy, openPassword, leave }: { busy: boolean; openPassword(): void; leave(): void }) {
  const user = useCloudSession(s => s.user)!;
  const [open,setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const prefs = useSyncExternalStore(subscribeUiDisplayPrefs, readUiDisplayPrefs);
  const theme = useSettings(s => s.settings.theme);
  const scaleIndex = UI_SCALES.findIndex(scale => scale === prefs.uiScale);
  const remaining = Math.max(0, user.personalQuotaLimit - user.personalQuotaUsed);
  const pickTheme = (next: "black" | "dark" | "light", event?: ReactMouseEvent<HTMLElement>) => {
    if (next === theme) return;
    triggerThemeWithRipple(event, () => {
      useSettings.getState().update("theme", next);
      try {
        localStorage.setItem("momo.theme.v1:" + user.id, next);
        localStorage.setItem("momo.theme.v1", next);
      } catch {}
    });
  };
  return <div className="cloud-account" ref={anchor}>
    <button className="cloud-pill" aria-label={user.username + "，剩余额度 " + remaining} aria-expanded={open} onClick={() => setOpen(v => !v)}>
      <b className="cloud-avatar">{Array.from(user.username)[0]?.toUpperCase()}</b>
      <span>{remaining.toLocaleString()}</span><IcChevronD size={12}/>
    </button>
    {open && <PopLayer className="cloud-account-pop" anchorRef={anchor} onClose={() => setOpen(false)}>
      <strong>{user.username}</strong><div className="cloud-setting-line"><span>个人剩余额度</span><b>{remaining} / {user.personalQuotaLimit}</b></div>
      <progress value={remaining} max={user.personalQuotaLimit || 1}/>
      <div className="cloud-setting-line"><span>界面缩放</span><div className="cloud-step">
        <button aria-label="缩小界面" disabled={scaleIndex <= 0} onClick={() => setUiDisplayPrefs({uiScale:UI_SCALES[scaleIndex-1]})}>−</button>
        <button title="恢复 100%" onClick={() => setUiDisplayPrefs({uiScale:1})}>{Math.round(prefs.uiScale * 100)}%</button>
        <button aria-label="放大界面" disabled={scaleIndex >= UI_SCALES.length-1} onClick={() => setUiDisplayPrefs({uiScale:UI_SCALES[scaleIndex+1]})}>＋</button>
      </div></div>
      <div className="cloud-setting-line"><span>图标大小</span><div className="cloud-step">{(["sm","md","lg"] as const).map((size,i) =>
        <button key={size} aria-pressed={prefs.iconSize===size} onClick={() => setUiDisplayPrefs({iconSize:size})}>{["小","中","大"][i]}</button>)}</div></div>
      <div className="cloud-setting-line"><span>界面主题</span><div className="cloud-step">{([["black","纯黑"],["dark","深蓝"],["light","云白"]] as const).map(([key,label]) =>
        <button key={key} aria-pressed={theme===key} onClick={e => pickTheme(key, e)}>{label}</button>)}</div></div>
      <div className="cloud-account-footer"><button onClick={() => {setOpen(false); openPassword();}}>修改密码</button>
      <button disabled={busy} onClick={() => {setOpen(false); leave();}}>退出登录</button></div>
    </PopLayer>}
  </div>;
}

export default function CloudShell({ children }: { children: ReactNode }) {
  const { user, teams, activeSpaceId, isTeamLeader } = useCloudSession();
  const [ready, setReady] = useState(false), [error, setError] = useState(""), [busy,setBusy] = useState(false);
  const [initialTeamId, setInitialTeamId] = useState<string>();
  const [spaceOpen, setSpaceOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const leaving = useRef(false);
  const [admitted,setAdmitted] = useState<string | null>(null);
  const [panel,setPanel] = useState<Panel>(null);
  const [waveOrigin,setWaveOrigin] = useState<{x:number;y:number}>({x:32,y:520});
  const [closingAdmin,setClosingAdmin] = useState(false);
  const [bridge,setBridge] = useState<Awaited<ReturnType<typeof getLocalBridgeStatus>>>("offline");
  const start = useCallback(async () => {
    setError("");
    try {
      await useCloudSession.getState().bootstrap();
      const session = useCloudSession.getState();
      if (session.user) {
        const preferred = sessionStorage.getItem(spaceKey(session.user.id));
        if (preferred && session.teams.some(t => preferred === "team:" + t.id)) session.switchSpace(preferred);
      }
      setAdmitted(session.user?.id ?? null);
      setReady(true);
    } catch (e) { setError(message(e)); }
  },[]);
  useEffect(() => { void start(); },[start]);
  useEffect(() => {
    setUiDisplayAccountScope(user?.id ?? null);
    if (!user?.id) return;
    try {
      const userTheme = localStorage.getItem("momo.theme.v1:" + user.id);
      if (userTheme === "black" || userTheme === "dark" || userTheme === "light") {
        useSettings.getState().update("theme", userTheme);
      }
    } catch {}
  }, [user?.id]);
  useEffect(() => {
    if (!user || user.mustChangePassword) return;
    let active = true;
    const check = async () => {
      const next = await getLocalBridgeStatus().catch(() => "offline" as const);
      if (active) setBridge(next);
    };
    const open = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const target = typeof detail === "string" ? detail : detail?.panel;
      if (detail && typeof detail === "object" && detail.origin && Number.isFinite(detail.origin.x)) {
        setWaveOrigin(detail.origin);
      }
      setClosingAdmin(false);
      if (target === "models" && user.role === "admin") setPanel("models");
      if (target === "admin" && (user.role === "admin" || isTeamLeader)) setPanel("admin");
      if (target === "pair" || target === "password") setPanel(target);
    };
    const unregisterSave = registerCloudWorkspaceSave(async () => {
      if (useBoard.getState().loaded) await Promise.all([flushBoards(), flushOpenAgentConversation()]);
    });
    const refreshModels = () => { void useCloudSession.getState().refreshCatalog().catch(e => setError(message(e))); };
    window.addEventListener("momo:cloud-models-changed", refreshModels);
    void check();
    window.addEventListener("focus",check);
    window.addEventListener("momo:cloud-open",open);
    return () => { active = false; unregisterSave(); window.removeEventListener("momo:cloud-models-changed", refreshModels); window.removeEventListener("focus",check); window.removeEventListener("momo:cloud-open",open); };
  },[user,user?.role,user?.mustChangePassword,isTeamLeader]);
  async function leave(space?: string) {
    if (!user || leaving.current) return;
    leaving.current = true; setBusy(true); setError("");
    try {
      if (useBoard.getState().loaded) await Promise.all([flushBoards(), flushOpenAgentConversation()]);
      if (space) sessionStorage.setItem(spaceKey(user.id),space);
      else {
        await useCloudSession.getState().logout();
        sessionStorage.removeItem(spaceKey(user.id));
      }
      window.location.reload();
    } catch (e) { setError(message(e)); leaving.current = false; setBusy(false); }
  }
  if (!ready) return <EntryCard title="连接云端工作区" settled={Boolean(error)}>
    {error ? <p role="alert">{error} <button onClick={() => void start()}>重试</button></p> : <p role="status">正在检查登录状态…</p>}
  </EntryCard>;
  if (!user || admitted !== user.id) return <EntryCard title="登录创作台">
    {error && <p role="alert">{error}</p>}
    <Form submit="登录" action={async d => {
      await useCloudSession.getState().login(str(d,"username"),str(d,"password"));
      window.location.reload();
    }}><Field label="账号" name="username" /><Field label="密码" name="password" type="password" /></Form>
  </EntryCard>;
  const passwordForm = <Form submit={user.mustChangePassword ? "修改并登录" : "保存新密码"} action={async d => {
    if (useBoard.getState().loaded) await Promise.all([flushBoards(), flushOpenAgentConversation()]);
    const next = str(d,"newPassword");
    await api("auth/change-password","POST",{oldPassword:str(d,"oldPassword"),newPassword:next});
    try { await useCloudSession.getState().login(user.username,next); }
    finally { window.location.reload(); }
  }}><Field label="当前密码" name="oldPassword" type="password" /><Field label="新密码（至少 8 位）" name="newPassword" type="password" /></Form>;
  if (user.mustChangePassword) return <EntryCard title="修改初始密码"><p>请为 {user.username} 设置新密码后进入工作区。</p>{passwordForm}</EntryCard>;
  const bridgeLabel = {paired:"本机已连",unpaired:"待配对",offline:"未连本机"}[bridge];
  return <CloudTitlebarSlots.Provider value={{
    space:<div ref={anchor}>
      <button type="button" className="cloud-space" aria-label="切换工作空间" aria-expanded={spaceOpen} disabled={busy} onClick={() => setSpaceOpen(!spaceOpen)}>
        <IcFolder size={14}/><span>{teams.find(t => activeSpaceId === "team:" + t.id)?.name ?? "个人空间"}</span><IcChevronD size={12}/>
      </button>
      {spaceOpen && <PopLayer anchorRef={anchor} onClose={() => setSpaceOpen(false)} className="cloud-space-pop">
        <strong>切换工作空间</strong>
        {[{ id: "user:" + user.id, name: "个人空间", leader: false }, ...teams.map(t => ({ id: "team:" + t.id, name: t.name, leader: t.teamRole === "leader" }))].map(space =>
          <div key={space.id}>
            <button type="button" aria-pressed={activeSpaceId === space.id} onClick={() => {
              setSpaceOpen(false);
              if (activeSpaceId !== space.id) void leave(space.id);
            }}><span>{space.name}</span>{activeSpaceId === space.id && <IcCheck size={14}/>}</button>
            {user.role !== "admin" && space.leader && <button type="button" className="cloud-team-link" onClick={() => {
              setSpaceOpen(false); setInitialTeamId(space.id.slice(5)); setPanel("admin");
            }}>管理本团成员</button>}
          </div>)}
      </PopLayer>}
    </div>,
    account:<div className="cloud-tools">
      <button className="cloud-pill" title={bridgeLabel} aria-label={bridgeLabel} onClick={() => setPanel("pair")}><i className={'bridge-dot '+bridge}/><span>{bridgeLabel}</span></button>
      <AccountMenu busy={busy} openPassword={() => setPanel("password")} leave={() => void leave()}/>
    </div>
  }}>
    {children}
    {error && <div role="alert" className="cloud-error">{error}<button onClick={() => setError("")}>关闭</button></div>}
    {panel === "password" && <Dialog title="修改密码" close={() => setPanel(null)}>{passwordForm}</Dialog>}
    {panel === "pair" && <Dialog title="本机算力桥接引擎" close={() => setPanel(null)}>
      <p>当前状态：<strong>{bridgeLabel}</strong>{bridge === "paired" ? "（已连接 127.0.0.1:14310，可调用本机显卡与 ComfyUI）" : "（点击下方免解压启动脚本运行即可自动完成配置与启动）"}</p>
      {bridge !== "paired" && <div className="cloud-actions" style={{ marginBottom: 10 }}>
        <a className="cloud-badge cloud-dl-pill" href={cloudApiBaseUrl() + "/api/mirrors/quick-launcher"} download="MOMO-一键安装并启动本机算力.cmd">一键免解压启动脚本 (.cmd)</a>
        <button type="button" onClick={() => { setPanel(null); useUi.getState().openSettings("runtimeCenter"); }}>打开本地引擎与镜像中心</button>
      </div>}
      {bridge !== "paired" && <Form submit="完成配对连接" action={async d => { await pairLocalBridge(str(d,"code")); setBridge("paired"); setPanel(null); }}>
        <label>引擎窗口显示的 6 位配对码<input name="code" required placeholder="输入 6 位数字" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" /></label>
      </Form>}
      {bridge === "paired" && <div className="cloud-dialog-foot"><span className="cloud-muted">连接稳定</span><button type="button" onClick={() => { setPanel(null); useUi.getState().openSettings("runtimeCenter"); }}>管理本地引擎与镜像</button></div>}
    </Dialog>}
    {(panel === "admin" || panel === "models") && (user.role === "admin" || isTeamLeader) &&
      <div
        className={`cloud-admin-wave ${closingAdmin ? "closing" : ""}`}
        style={{ ["--wave-x" as string]: `${waveOrigin.x}px`, ["--wave-y" as string]: `${waveOrigin.y}px` }}
      >
        <Suspense fallback={<div className="cloud-wave-loading" role="status">正在切换至管理控制台…</div>}>
          <AdminConsole initialTeamId={initialTeamId} initialTab={panel === "models" ? "models" : undefined} onClose={() => {
            if (closingAdmin) return;
            setClosingAdmin(true);
            window.setTimeout(() => {
              setPanel(null);
              setClosingAdmin(false);
              void useCloudSession.getState().refreshSession().catch(e => setError(message(e)));
            }, 340);
          }}/>
        </Suspense>
      </div>}
  </CloudTitlebarSlots.Provider>;
}
