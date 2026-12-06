import { lazy, Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { cloudApiBaseUrl } from "../../platform/env";
import { useCloudSession } from "../../platform/cloudSession";

const CloudModelsManager = lazy(() => import("./CloudModelsManager"));

type Member = {
  id: string; username: string; role?: string; disabled?: boolean | number; note?: string;
  personalQuotaLimit: number; personalQuotaUsed: number; teamRole?: string;
  allowByok?: number | boolean; allowManaged?: number | boolean;
};
type Membership = Partial<Member> & { userId?: string };
type Team = {
  id: string; name: string; description?: string; sharedQuotaLimit: number; sharedQuotaUsed: number;
  sharedQuotaEnabled?: boolean | number; members?: (string | Membership)[]; memberDetails?: Membership[];
};
type Usage = {
  ledger: { id: string; createdAt: number; userId: string; aliasId: string; units: number; status: string }[];
  audit: { traceId: string; createdAt: number; aliasId: string; code: string }[];
};
type MirrorFile = { path: string; size: number; sha256?: string; url?: string };
type MirrorMeta = { title: string; category: string; description: string };
type Mirrors = { usedBytes: number; budgetBytes: number; files: MirrorFile[]; catalog?: Record<string, MirrorMeta> };
type UserContent = {
  userId: string; username: string; space: string;
  boards: { id: string; name: string; nodeCount: number; updatedAt: number }[];
  storeEntries: number; storeBytes: number; fileCount: number; fileBytes: number; totalBytes: number;
};
type Data = { users: Member[]; teams: Team[]; listed?: number; usage?: Usage; mirrors?: Mirrors };
type Section = "overview" | "members" | "teams" | "models" | "mirrors" | "security" | "audit";

const sections: Record<Section, string> = {
  overview: "工作区概览",
  members: "成员与权限管理",
  teams: "团队与团长",
  models: "平台模型与渠道",
  mirrors: "NAS 镜像与打包",
  security: "管理员安全设置",
  audit: "用量与审计",
};

const enc = encodeURIComponent;

async function api<T>(path: string, method = "GET", body?: object): Promise<T> {
  const response = await fetch(cloudApiBaseUrl() + "/api/" + path, {
    method, credentials: "include", cache: "no-store", redirect: "error",
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw Error(detail.message || "操作失败，请刷新后重试。");
  }
  if (response.status === 204) return undefined as T;
  return response.json();
}

const message = (e: unknown) => e instanceof Error && /[\u3400-\u9fff]/.test(e.message) ? e.message : "连接失败，请刷新后重试。";
const memberships = (team: Team): Membership[] => (team.memberDetails ?? team.members ?? []).map(m => typeof m === "string" ? { userId: m } : m);
const memberId = (m: Membership) => m.userId ?? m.id ?? "";
const hasMember = (t: Team, id: string) => memberships(t).some(m => memberId(m) === id);
const unit = (n: number) => Number(n || 0).toLocaleString("zh-CN");
const bytes = (n: number) => {
  if (!n) return "0 B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KiB";
  if (n < 1024 ** 3) return (n / 1048576).toFixed(1) + " MiB";
  return (n / 1024 ** 3).toFixed(2) + " GiB";
};

async function sha256Hex(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

function Quota({ used, limit }: { used: number; limit: number }) {
  return <div className="cloud-quota">
    <span>已用 {unit(used)} / 上限 {unit(limit)}</span>
    <progress aria-label="已使用额度" value={used || 0} max={limit || 1} />
  </div>;
}

function TeamOptions({ teams }: { teams: Team[] }) {
  return <>{teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</>;
}

type Editor = { title: string; fields: ReactNode; submit: (form: FormData) => Promise<unknown>; button?: string; danger?: boolean };
function EditDialog({ editor, done, close }: { editor: Editor; done: () => void; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const locked = useRef(false);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { const el = dialog.current!; el.showModal(); return () => el.close(); }, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (locked.current) return;
    const form = new FormData(e.currentTarget);
    locked.current = true; setBusy(true); setError("");
    try { await editor.submit(form); done(); }
    catch (err) { setError(message(err)); }
    finally { locked.current = false; setBusy(false); }
  }
  return <dialog ref={dialog} className="cloud-dialog" aria-label={editor.title} onCancel={e => { e.preventDefault(); e.stopPropagation(); if (!busy) close(); }}>
    <header><h2>{editor.title}</h2><button type="button" onClick={close} disabled={busy}>关闭</button></header>
    <form className="cloud-form" autoComplete="off" onSubmit={submit}><fieldset disabled={busy}>{editor.fields}
      {error && <p role="alert">{error}</p>}
      <div className="cloud-dialog-foot">
        <button type="button" onClick={close} disabled={busy}>取消</button>
        <button className={editor.danger ? "cloud-danger" : "cloud-submit"}>{busy ? "正在处理…" : editor.button ?? "保存"}</button>
      </div>
    </fieldset></form>
  </dialog>;
}

function UserContentDialog({ member, close }: { member: Member; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [content, setContent] = useState<UserContent | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => { const el = dialog.current!; el.showModal(); return () => el.close(); }, []);
  async function load() {
    setErr("");
    try { setContent(await api<UserContent>("admin/users/" + enc(member.id) + "/content")); }
    catch (e) { setErr(message(e)); }
  }
  useEffect(() => { void load(); }, [member.id]);
  async function deleteBoard(boardId: string, name: string) {
    if (!window.confirm(`确认删除成员「${member.username}」的画布「${name}」？删除后不可恢复。`)) return;
    setBusy(true); setErr(""); setNotice("");
    try {
      await api("admin/users/" + enc(member.id) + "/content?boardId=" + enc(boardId), "DELETE");
      setNotice("已删除画布：" + name);
      await load();
    } catch (e) { setErr(message(e)); }
    finally { setBusy(false); }
  }
  async function clearAll() {
    if (!window.confirm(`高风险操作：确认清空「${member.username}」个人空间的全部画布、设置与云端资产文件？此操作不可恢复。`)) return;
    setBusy(true); setErr(""); setNotice("");
    try {
      await api("admin/users/" + enc(member.id) + "/content", "DELETE");
      setNotice("已彻底清空该成员的个人空间内容与云端文件。");
      await load();
    } catch (e) { setErr(message(e)); }
    finally { setBusy(false); }
  }
  return <dialog ref={dialog} className="cloud-dialog cloud-dialog--wide" aria-label={"内容管控 · " + member.username}
    onCancel={e => { e.preventDefault(); e.stopPropagation(); if (!busy) close(); }}>
    <header><h2>空间内容管控 · {member.username}</h2><button type="button" onClick={close} disabled={busy}>关闭</button></header>
    {err && <p role="alert">{err}</p>}
    {notice && <p role="status">{notice}</p>}
    {!content ? !err && <p role="status">正在读取该成员空间内容…</p> : <div className="cloud-form">
      <div className="cloud-metrics" style={{ marginBlock: 0 }}>
        <div className="cloud-card"><small>个人画布数</small><h2>{content.boards.length}</h2></div>
        <div className="cloud-card"><small>云端资产文件</small><h2>{content.fileCount}</h2></div>
        <div className="cloud-card"><small>总占用空间</small><h2>{bytes(content.totalBytes)}</h2></div>
      </div>
      {content.boards.length ? <table>
        <thead><tr><th>画布名称</th><th>节点数</th><th>最后更新</th><th>操作</th></tr></thead>
        <tbody>
          {content.boards.map(b => <tr key={b.id}>
            <td><strong>{b.name}</strong></td>
            <td>{b.nodeCount}</td>
            <td>{b.updatedAt ? new Date(b.updatedAt).toLocaleString("zh-CN") : "—"}</td>
            <td><button type="button" className="cloud-danger" disabled={busy} onClick={() => void deleteBoard(b.id, b.name)}>删除此画布</button></td>
          </tr>)}
        </tbody>
      </table> : <p className="cloud-muted">该成员个人空间暂无保存的画布。</p>}
      <div className="cloud-dialog-foot">
        <span className="cloud-muted">空间标识：<code>{content.space}</code></span>
        <button type="button" className="cloud-danger" disabled={busy || (!content.boards.length && !content.fileCount && !content.storeEntries)}
          onClick={() => void clearAll()}>一键清空全部画布与云端文件</button>
      </div>
    </div>}
  </dialog>;
}

const passwordField = <label>新密码（至少 8 位）<input name="password" type="password" minLength={8} maxLength={256} autoComplete="new-password" required /></label>;
function LimitField({ value = 0, team }: { value?: number; team?: Team }) {
  return <label>{team ? "团内成员额度" : "个人额度上限"}
    <input type="number" required name="limit" min={0} step="any" defaultValue={value}
      max={team?.sharedQuotaEnabled ? team.sharedQuotaLimit : undefined} />
    {team && <small>{team.sharedQuotaEnabled ? "团队共享额度上限 " + unit(team.sharedQuotaLimit) : "团队共享额度池未开启"}</small>}
  </label>;
}

const value = (d: FormData, key: string) => String(d.get(key) ?? "");

function MirrorsPanel({ mirrors, onChanged }: { mirrors?: Mirrors; onChanged: () => void }) {
  const [category, setCategory] = useState("models");
  const [customPath, setCustomPath] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [err, setErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  if (!mirrors) return <p role="status">正在扫描 NAS 镜像目录…</p>;
  const apiRoot = cloudApiBaseUrl();

  async function uploadMirror(e: FormEvent) {
    e.preventDefault();
    if (!file || busy) return;
    const targetPath = (customPath.trim() || `${category}/${file.name}`).replace(/^\/+/, "");
    setBusy(true); setErr(""); setStatus("正在计算文件 SHA-256 校验值…");
    try {
      const sha256 = await sha256Hex(file);
      setStatus(`正在上传到 NAS（${bytes(file.size)}）…`);
      const res = await fetch(apiRoot + "/api/admin/mirrors/upload?path=" + enc(targetPath), {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-Content-SHA256": sha256,
          "X-File-Size": String(file.size),
        },
        body: file,
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw Error(d.message || "上传镜像失败，请检查文件大小与空间预算。");
      }
      setFile(null); setCustomPath("");
      if (fileRef.current) fileRef.current.value = "";
      setStatus(`已存入 NAS 镜像：${targetPath}（全员下载时将自动优先直连 NAS）`);
      onChanged();
    } catch (error) {
      setErr(message(error)); setStatus("");
    } finally { setBusy(false); }
  }

  async function removeMirror(path: string) {
    if (!window.confirm(`确认从 NAS 删除镜像文件「${path}」？`)) return;
    setBusy(true); setErr(""); setStatus("");
    try {
      const encoded = path.split("/").map(enc).join("/");
      await api("admin/mirrors/" + encoded, "DELETE");
      setStatus("已删除镜像文件：" + path);
      onChanged();
    } catch (error) { setErr(message(error)); }
    finally { setBusy(false); }
  }

  return <div className="cloud-audit">
    <section className="cloud-card">
      <div className="cloud-sec-head">
        <h3 style={{ margin: 0 }}>NAS 本地优先镜像库与离线打包（/data/mirrors）</h3>
        <span className="cloud-badge">{bytes(mirrors.usedBytes)} / {bytes(mirrors.budgetBytes)}</span>
      </div>
      <progress aria-label="镜像占用空间" value={mirrors.usedBytes} max={mirrors.budgetBytes || 1} />
      <small>已存入 NAS 的引擎与视觉模型将优先供全员内网/公网满速获取，也支持下方一键打包为 Windows 离线 ZIP 包直接分发。</small>
      <div className="cloud-actions" style={{ marginTop: 10 }}>
        <a className="cloud-badge cloud-dl-pill" href={apiRoot + "/api/mirrors/bundle?scope=all"} download>打包下载全部模型与引擎 (.zip)</a>
        <a className="cloud-badge cloud-dl-pill" href={apiRoot + "/api/mirrors/bundle?scope=models"} download>仅打包超清与视觉模型 (.zip)</a>
        <a className="cloud-badge cloud-dl-pill" href={apiRoot + "/api/mirrors/quick-setup"} download>下载本机算力一键启动包 (.zip)</a>
      </div>
    </section>

    <form className="cloud-upload-box" onSubmit={e => void uploadMirror(e)} style={{ marginBlock: 14 }}>
      <div className="cloud-sec-head">
        <span>上传新镜像文件到 NAS（自动 SHA-256 校验，原子写入）</span>
      </div>
      <div className="cloud-field-grid">
        <label>存放目录分类
          <select value={category} onChange={e => setCategory(e.target.value)} disabled={busy}>
            <option value="models">超清与视觉模型（models/）</option>
            <option value="local-bridge">本机算力桥接器（local-bridge/）</option>
            <option value="runtimes">Python / ComfyUI / 媒体工具（runtimes/）</option>
          </select>
        </label>
        <label>自定义相对路径（可选，留空自动使用文件名）
          <input value={customPath} onChange={e => setCustomPath(e.target.value)} disabled={busy} placeholder={file ? `${category}/${file.name}` : "如 models/xxx.onnx"} />
        </label>
      </div>
      <div className="cloud-actions">
        <input ref={fileRef} type="file" disabled={busy} onChange={e => setFile(e.target.files?.[0] ?? null)} />
        <button type="submit" className="cloud-submit" disabled={!file || busy}>{busy ? "正在上传…" : "上传并存入 NAS"}</button>
      </div>
      {status && <p role="status">{status}</p>}
      {err && <p role="alert">{err}</p>}
    </form>

    <h3>当前已存镜像文件与中文用途说明（{mirrors.files.length} 个）</h3>
    {mirrors.files.length ? <table>
      <thead><tr><th>中文名称与用途说明</th><th>路径与大小</th><th>操作</th></tr></thead>
      <tbody>
        {mirrors.files.map(f => {
          const meta = mirrors.catalog?.[f.path];
          const dl = apiRoot + "/api/mirrors/" + f.path.split("/").map(enc).join("/") + "?download=1&filename=" + enc(f.path.split("/").pop() || "mirror.bin");
          return <tr key={f.path}>
            <td>
              <strong>{meta?.title || f.path.split("/").pop()}</strong>
              <div className="cloud-muted" style={{ marginTop: 2 }}>{meta?.description || "NAS 本地优先镜像缓存文件。"}</div>
            </td>
            <td>
              <code>{f.path}</code>
              <div className="cloud-muted" style={{ marginTop: 2 }}>{bytes(f.size)}{f.sha256 ? " · SHA256 " + f.sha256.slice(0, 10) + "…" : ""}</div>
            </td>
            <td>
              <div className="cloud-actions" style={{ margin: 0, flexWrap: "nowrap" }}>
                <a className="cloud-badge" href={dl} download style={{ textDecoration: "none" }}>单文件下载</a>
                <button type="button" className="cloud-danger" disabled={busy} onClick={() => void removeMirror(f.path)}>删除</button>
              </div>
            </td>
          </tr>;
        })}
      </tbody>
    </table> : <p>暂无镜像文件，可在上方直接上传。</p>}
  </div>;
}

function AdminSecurityPanel({ currentUsername, onUpdated }: { currentUsername: string; onUpdated: () => void }) {
  const [username, setUsername] = useState(currentUsername);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setErr(""); setOk("");
    if (newPassword && newPassword !== confirmPassword) {
      setErr("两次输入的新密码不一致。");
      return;
    }
    if (username.trim() === currentUsername && !newPassword) {
      setErr("请修改管理员账号或填写新密码后再保存。");
      return;
    }
    setBusy(true);
    try {
      await api("admin/self/credentials", "POST", {
        currentPassword,
        username: username.trim(),
        ...(newPassword ? { newPassword } : {}),
      });
      setCurrentPassword(""); setNewPassword(""); setConfirmPassword("");
      setOk("管理员账号与密码已更新，当前登录会话已自动刷新。");
      await useCloudSession.getState().refreshSession();
      onUpdated();
    } catch (error) {
      setErr(message(error));
    } finally { setBusy(false); }
  }

  return <div className="cloud-audit">
    <section className="cloud-card" style={{ maxWidth: 640 }}>
      <div className="cloud-sec-head">
        <h3 style={{ margin: 0 }}>重设超级管理员账号与密码</h3>
        <span className="cloud-badge">当前账号：{currentUsername}</span>
      </div>
      <p>可随时修改管理员登录用户名或重置登录密码；修改后会自动撤销旧设备会话并为当前浏览器续签，无需重新登录。</p>
      <form className="cloud-form" autoComplete="off" onSubmit={e => void submit(e)}>
        <label>当前登录密码（必填验证）
          <input type="password" required autoComplete="current-password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} placeholder="请输入当前管理员密码" />
        </label>
        <label>管理员登录账号名
          <input required autoComplete="off" value={username} onChange={e => setUsername(e.target.value)} placeholder="输入新的管理员用户名" />
        </label>
        <div className="cloud-field-grid">
          <label>新密码（留空则仅改账号名）
            <input type="password" minLength={8} maxLength={256} autoComplete="new-password" value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="至少 8 位" />
          </label>
          <label>确认新密码
            <input type="password" minLength={8} maxLength={256} autoComplete="new-password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="再次输入新密码" />
          </label>
        </div>
        {err && <p role="alert">{err}</p>}
        {ok && <p role="status">{ok}</p>}
        <div className="cloud-dialog-foot">
          <span className="cloud-muted">修改立即生效，请妥善保管新凭据。</span>
          <button type="submit" className="cloud-submit" disabled={busy || !currentPassword}>{busy ? "正在保存…" : "保存管理员凭据"}</button>
        </div>
      </form>
    </section>
  </div>;
}

function Audit({ data }: { data: Data }) {
  const { usage } = data;
  if (!usage) return null;
  const time = (n: number) => new Date(n).toLocaleString("zh-CN");
  return <div className="cloud-audit">
    <h3>近期调用流水（{usage.ledger.length}）</h3>
    {usage.ledger.length ? <table>
      <thead><tr>{["时间", "成员", "模型", "消耗", "状态"].map(k => <th key={k}>{k}</th>)}</tr></thead>
      <tbody>{usage.ledger.map(r => <tr key={r.id}>
        <td>{time(r.createdAt)}</td>
        <td>{data.users.find(u => u.id === r.userId)?.username ?? r.userId}</td>
        <td>{r.aliasId}</td><td>{r.units}</td><td>{r.status}</td>
      </tr>)}</tbody>
    </table> : <p>暂无调用记录</p>}
    <h3>近期错误审计（{usage.audit.length}）</h3>
    {usage.audit.length ? <table>
      <thead><tr><th>时间</th><th>模型</th><th>错误代码</th><th>追踪编号</th></tr></thead>
      <tbody>{usage.audit.map((r, i) => <tr key={r.traceId + i}>
        <td>{time(r.createdAt)}</td><td>{r.aliasId}</td><td>{r.code}</td><td><code>{r.traceId}</code></td>
      </tr>)}</tbody>
    </table> : <p>暂无错误记录</p>}
  </div>;
}

function Overview({ data, go }: { data: Data; go: (s: Section) => void }) {
  const activeCount = data.users.filter(u => !u.disabled).length;
  return <>
    <div className="cloud-metrics">
      <article className="cloud-card" onClick={() => go("members")} style={{ cursor: "pointer" }}><small>总成员（启用 {activeCount}）</small><h2>{data.users.length}</h2></article>
      <article className="cloud-card" onClick={() => go("teams")} style={{ cursor: "pointer" }}><small>团队数</small><h2>{data.teams.length}</h2></article>
      <article className="cloud-card" onClick={() => go("models")} style={{ cursor: "pointer" }}><small>已上架虚拟模型</small><h2>{data.listed ?? "—"}</h2></article>
      <article className="cloud-card" onClick={() => go("audit")} style={{ cursor: "pointer" }}><small>近期调用流水</small><h2>{data.usage?.ledger.length ?? "—"}</h2></article>
      <article className="cloud-card" onClick={() => go("mirrors")} style={{ cursor: "pointer" }}><small>NAS 镜像文件</small><h2>{data.mirrors?.files.length ?? "—"}</h2></article>
    </div>
    {data.mirrors && <section className="cloud-card">
      <div className="cloud-sec-head">
        <h3 style={{ margin: 0 }}>NAS 优先镜像与本地离线包</h3>
        <button type="button" onClick={() => go("mirrors")}>管理与打包镜像</button>
      </div>
      <p>{bytes(data.mirrors.usedBytes)} / {bytes(data.mirrors.budgetBytes)} · {data.mirrors.files.length} 个文件可供全员内网/公网满速下载</p>
      <progress aria-label="镜像占用空间" value={data.mirrors.usedBytes} max={data.mirrors.budgetBytes || 1} />
    </section>}
  </>;
}

export default function CloudAdminConsole({ onClose, initialTab, initialTeamId }: { onClose: () => void; initialTab?: string; initialTeamId?: string }) {
  const user = useCloudSession(s => s.user), leader = useCloudSession(s => s.isTeamLeader);
  const admin = user?.role === "admin";
  const [section, setSection] = useState<Section>(
    initialTab === "models" ? "models" : initialTab === "mirrors" ? "mirrors" : initialTab === "security" ? "security" : "overview",
  );
  const tab = admin ? section : "teams";
  const allowed = !!user && (admin || leader);
  const [data, setData] = useState<Data | null>(null), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [teamId, setTeamId] = useState(initialTeamId ?? ""), [teamRows, setTeamRows] = useState<Member[] | null>(null);
  const [teamError, setTeamError] = useState(""), [revision, refresh] = useState(0);
  const [editor, setEditor] = useState<Editor | null>(null), [contentTarget, setContentTarget] = useState<Member | null>(null);
  const [query, setQuery] = useState(""), [filter, setFilter] = useState("all");
  const prefix = admin ? "admin" : "team-admin";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !editor && !contentTarget && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editor, contentTarget, onClose]);

  useEffect(() => {
    let active = true;
    setData(null); setError("");
    if (!allowed || tab === "models" || tab === "security") return;
    async function load() {
      const [teams, users] = await Promise.all([api<Team[]>(prefix + "/teams"), admin ? api<Member[]>("admin/users") : Promise.resolve([])]);
      const next: Data = { teams, users };
      if (admin && (tab === "overview" || tab === "audit" || tab === "mirrors")) {
        const [usageRes, mirrorsRes] = await Promise.all([
          tab === "mirrors" ? Promise.resolve(undefined) : api<Usage>("admin/usage"),
          api<Mirrors>("admin/mirrors"),
        ]);
        next.usage = usageRes;
        next.mirrors = mirrorsRes;
        if (tab === "overview") next.listed = (await api<{ enabled?: number | boolean }[]>("admin/models")).filter(m => m.enabled !== false && m.enabled !== 0).length;
      }
      if (active) { setData(next); setTeamId(old => teams.some(t => t.id === old) ? old : teams[0]?.id ?? ""); }
    }
    void load().catch(e => { if (active) setError(message(e)); });
    return () => { active = false; };
  }, [admin, allowed, prefix, revision, tab]);

  const team = data?.teams.find(t => t.id === teamId);
  const teamPath = prefix + "/teams/" + enc(teamId) + "/members";

  useEffect(() => {
    setTeamError("");
    if (allowed && !admin && tab === "teams" && team) {
      const rows = memberships(team).map(m => ({
        id: memberId(m),
        username: m.username ?? memberId(m),
        role: m.role ?? "user",
        disabled: m.disabled ?? 0,
        note: m.note ?? "",
        personalQuotaLimit: Number(m.personalQuotaLimit ?? 0),
        personalQuotaUsed: Number(m.personalQuotaUsed ?? 0),
        teamRole: m.teamRole ?? "member",
      })).filter(m => !!m.id);
      setTeamRows(rows);
    } else {
      setTeamRows(null);
    }
  }, [allowed, admin, team, tab]);

  if (!allowed) return null;
  const teams = data?.teams ?? [], users = data?.users ?? [];
  const teamMembers = admin && team ? memberships(team).map(m => {
    const u = users.find(item => item.id === memberId(m));
    return u ? { ...u, ...m, id: u.id } : null;
  }).filter((m): m is NonNullable<typeof m> => !!m) : teamRows;
  const teamEndpoint = (t: Team) => "admin/teams/" + enc(t.id);

  const change = (title: string, path: string, method: string, body?: object) => setEditor({
    title,
    fields: <p>{method === "DELETE" ? "请确认操作对象，删除或移出后将立即生效。" : "确认后立即生效。"}</p>,
    button: "确认",
    danger: method === "DELETE",
    submit: () => api(path, method, body),
  });

  function editTeam(t?: Team) {
    setEditor({
      title: t ? "编辑团队" : "新建团队",
      fields: <>
        <label>团队名称<input required name="name" defaultValue={t?.name} /></label>
        <label>团队描述<textarea name="description" defaultValue={t?.description} /></label>
        <label>团队共享总额度<input name="limit" type="number" min={0} step="any" required defaultValue={t?.sharedQuotaLimit ?? 0} /></label>
        <label><input type="checkbox" name="pool" defaultChecked={!!t?.sharedQuotaEnabled} />启用共享额度池</label>
      </>,
      submit: d => api(t ? teamEndpoint(t) : "admin/teams", t ? "PATCH" : "POST", {
        name: value(d, "name"), description: value(d, "description"),
        sharedQuotaEnabled: d.has("pool"), sharedQuotaLimit: Number(d.get("limit")),
      }),
    });
  }

  function createMember(target?: Team) {
    let createdId = "";
    setEditor({
      title: target ? "新建成员并加入 " + target.name : "新建成员",
      fields: <>
        <label>用户名<input name="username" autoComplete="off" required /></label>
        {passwordField}
        <LimitField team={!admin ? target : undefined} />
        {admin && <>
          <label>账号角色<select name="role"><option value="user">普通成员</option><option value="admin">总管理员</option></select></label>
          {!target && <label>所属团队<select name="teamId"><option value="">无团队（独立成员）</option><TeamOptions teams={teams} /></select></label>}
          <label><input type="checkbox" name="allowManaged" defaultChecked />允许调用平台授权模型</label>
          <label><input type="checkbox" name="allowByok" defaultChecked />允许添加和使用自配模型（BYOK）</label>
        </>}
        <label>备注<textarea name="note" /></label>
      </>,
      submit: async d => {
        const fields = { username: value(d, "username"), password: value(d, "password"), personalQuotaLimit: Number(d.get("limit")), note: value(d, "note") };
        if (!admin) { await api(teamPath, "POST", fields); return; }
        if (!createdId) createdId = (await api<Member>("admin/users", "POST", {
          ...fields, role: value(d, "role"), allowManaged: d.has("allowManaged"), allowByok: d.has("allowByok"),
        })).id;
        const tid = target?.id ?? value(d, "teamId");
        if (tid) {
          try { await api("admin/teams/" + enc(tid) + "/members", "POST", { userId: createdId, teamRole: "member" }); }
          catch (e) { throw Error("账号已创建，加入团队失败。再次保存只会重试分配团队。" + message(e)); }
        }
      },
    });
  }

  function memberCard(m: Member, inTeam: boolean) {
    const links = teams.filter(t => hasMember(t, m.id));
    const isLeader = inTeam ? m.teamRole === "leader" : links.some(t => memberships(t).some(r => memberId(r) === m.id && r.teamRole === "leader"));
    const memberPath = inTeam ? teamPath + "/" + enc(m.id) : "admin/users/" + enc(m.id);
    const accountPath = admin ? "admin/users/" + enc(m.id) : memberPath;
    const limitTitle = inTeam ? "调整团内额度" : "权限与额度设置";
    const available = teams.filter(t => !hasMember(t, m.id));
    const allowManaged = m.allowManaged !== 0 && m.allowManaged !== false;
    const allowByok = m.allowByok !== 0 && m.allowByok !== false;
    return <article className="cloud-card" key={m.id}>
      <header>
        <strong>{m.username}</strong>
        <span className="cloud-badge">{m.role === "admin" ? "总管理员" : isLeader ? "团长" : "成员"}</span>
        {!!m.disabled && <span className="cloud-badge">已停用</span>}
        {admin && !allowManaged && <span className="cloud-badge">禁平台模型</span>}
        {admin && !allowByok && <span className="cloud-badge">禁自配模型</span>}
      </header>
      {!inTeam && <p>{links.length ? links.map(t => t.name).join(" · ") : "独立成员"}</p>}
      {m.note && <small>{m.note}</small>}
      <Quota used={m.personalQuotaUsed} limit={m.personalQuotaLimit} />
      <div className="cloud-actions">
        <button onClick={() => setEditor({
          title: limitTitle + " · " + m.username,
          fields: <>
            <LimitField value={m.personalQuotaLimit} team={!admin && inTeam ? team : undefined} />
            {admin && <>
              <label><input type="checkbox" name="resetUsage" />同时将已用额度清零</label>
              <label><input type="checkbox" name="allowManaged" defaultChecked={allowManaged} />允许调用平台授权模型</label>
              <label><input type="checkbox" name="allowByok" defaultChecked={allowByok} />允许配置和使用自配模型（BYOK）</label>
            </>}
            <label>备注<input name="note" defaultValue={m.note ?? ""} /></label>
          </>,
          submit: d => api(accountPath, "PATCH", {
            personalQuotaLimit: Number(d.get("limit")),
            note: value(d, "note"),
            ...(admin ? {
              allowManaged: d.has("allowManaged"),
              allowByok: d.has("allowByok"),
              ...(d.has("resetUsage") ? { resetUsage: true } : {}),
            } : {}),
          }),
        })}>{admin ? "权限/调额" : "调额/备注"}</button>
        {admin && !inTeam && <button onClick={() => setContentTarget(m)}>管理内容</button>}
        <button onClick={() => setEditor({
          title: "重置密码 · " + m.username, fields: passwordField,
          submit: d => api(accountPath, "PATCH", { password: value(d, "password") }),
        })}>重置密码</button>
        {!inTeam && <button disabled={!available.length} onClick={() => setEditor({
          title: "分配团队 · " + m.username,
          fields: <label>加入团队<select name="team" required><TeamOptions teams={available} /></select></label>,
          submit: d => api("admin/teams/" + enc(value(d, "team")) + "/members", "POST", { userId: m.id }),
        })}>分配团队</button>}
        {inTeam && <button onClick={() => change((isLeader ? "降为团员" : admin ? "设为团长" : "设为副团长") + " · " + m.username,
          memberPath, "PATCH", { teamRole: isLeader ? "member" : "leader" })}>{isLeader ? "降为团员" : admin ? "设为团长" : "设为副团长"}</button>}
        <button role="switch" aria-label={m.username + "账号已启用"} aria-checked={!m.disabled}
          onClick={() => change((m.disabled ? "启用" : "停用") + " · " + m.username, accountPath, "PATCH", { disabled: !m.disabled })}>
          {m.disabled ? "启用" : "停用"}
        </button>
        <button className="cloud-danger" onClick={() => change((inTeam ? "移出团队" : "删除成员") + " · " + m.username, memberPath, "DELETE")}>
          {inTeam ? "移出团队" : "删除"}
        </button>
      </div>
    </article>;
  }

  const filtered = users.filter(u => u.username.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) &&
    (filter === "all" || (filter === "unassigned" && !teams.some(t => hasMember(t, u.id))) || (filter === "disabled" && !!u.disabled) ||
      teams.some(t => "team:" + t.id === filter && hasMember(t, u.id))));
  const available = team ? users.filter(u => !hasMember(team, u.id)) : [];
  const nav = admin ? Object.keys(sections) as Section[] : ["teams"] as Section[];

  return <div className="cloud-console cloud-console--fullscreen" role="dialog" aria-modal="true" aria-label={admin ? "管理控制台" : "我的团队管理"}>
    <aside className="cloud-console-nav">
      <div className="cloud-console-brand">
        <img src="/favicon.png" alt="" width={24} height={24} style={{ borderRadius: 6 }} />
        <div>
          <strong>MOMO 控制台</strong>
          <small>{admin ? "超级管理员 · " + user.username : "团队管理 · " + user.username}</small>
        </div>
      </div>
      <nav aria-label="管理分类">
        {nav.map(key => <button key={key} aria-current={key === tab ? "page" : undefined} aria-pressed={key === tab}
          onClick={() => { setNotice(""); setSection(key); }}>{admin ? sections[key] : "我的团队成员"}</button>)}
      </nav>
      <div className="cloud-console-nav-foot">
        <button type="button" className="cloud-back-canvas" onClick={onClose}>← 返回创作画布</button>
      </div>
    </aside>
    <main className="cloud-console-main">
      <header className="cloud-toolbar cloud-console-head">
        <h2>{admin ? sections[tab] : "我的团队成员"}</h2>
        <button type="button" onClick={onClose}>返回画布 (Esc)</button>
      </header>
      {error && <p role="alert">{error} <button onClick={() => refresh(n => n + 1)}>重试</button></p>}
      {notice && <p role="status">{notice}</p>}
      {tab === "models" && admin ? <Suspense fallback={<p>正在加载模型中心…</p>}><CloudModelsManager /></Suspense> :
        tab === "security" && admin ? <AdminSecurityPanel currentUsername={user.username} onUpdated={() => refresh(n => n + 1)} /> :
        data ? <>
          {tab === "overview" && <Overview data={data} go={setSection} />}
          {tab === "mirrors" && admin && <MirrorsPanel mirrors={data.mirrors} onChanged={() => refresh(n => n + 1)} />}
          {tab === "audit" && <Audit data={data} />}
          {tab === "members" && <>
            <div className="cloud-toolbar">
              <input aria-label="搜索成员" type="search" placeholder="搜索用户名" value={query} onChange={e => setQuery(e.target.value)} />
              {([["all", "全部"], ["unassigned", "独立成员"], ["disabled", "已停用"]] as const).map(([id, label]) =>
                <button key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>)}
              <select aria-label="按团队筛选成员" value={filter.startsWith("team:") ? filter : ""} onChange={e => setFilter(e.target.value || "all")}>
                <option value="">按团队筛选</option>{teams.map(t => <option value={"team:" + t.id} key={t.id}>{t.name}</option>)}
              </select>
              <button className="cloud-submit" onClick={() => createMember()}>＋ 新建成员</button>
            </div>
            <div className="cloud-card-grid">{filtered.map(m => memberCard(m, false))}</div>
            {!filtered.length && <p>没有符合条件的成员</p>}
          </>}
          {tab === "teams" && <>
            {admin && <button className="cloud-submit" onClick={() => editTeam()}>＋ 新建团队</button>}
            <div className="cloud-card-grid">{teams.map(t => <button className="cloud-card" key={t.id} aria-pressed={t.id === teamId}
              onClick={() => { if (teamId !== t.id) { setTeamRows(null); setTeamId(t.id); } }}>
              <strong>{t.name}</strong>{t.description && <p>{t.description}</p>}
              <small>{t.sharedQuotaEnabled ? "共享额度 " + unit(t.sharedQuotaUsed) + " / " + unit(t.sharedQuotaLimit) : "独立额度"}</small>
            </button>)}</div>
            {team ? <>
              <div className="cloud-toolbar">
                <h3>{team.name} · 成员</h3>
                <button className="cloud-submit" onClick={() => createMember(team)}>＋ 新建成员并入团</button>
                {admin && <>
                  <button disabled={!available.length} onClick={() => setEditor({
                    title: "拉入成员 · " + team.name,
                    fields: <label>选择成员<select name="id" required>{available.map(m => <option key={m.id} value={m.id}>{m.username}</option>)}</select></label>,
                    submit: d => api(teamPath, "POST", { userId: value(d, "id") }),
                  })}>拉入已有成员</button>
                  <button onClick={() => editTeam(team)}>编辑团队</button>
                  <button className="cloud-danger" onClick={() => change("删除团队 · " + team.name, teamEndpoint(team), "DELETE")}>删除团队</button>
                </>}
              </div>
              {teamError ? <p role="alert">{teamError} <button onClick={() => refresh(n => n + 1)}>重试</button></p> : teamMembers ?
                <div className="cloud-card-grid">{teamMembers.length ? teamMembers.map(m => memberCard(m, true)) : <p>团队暂无成员</p>}</div> :
                <p>正在读取团队成员…</p>}
            </> : <p>暂无可管理的团队</p>}
          </>}
        </> : !error && <p role="status">正在读取…</p>}
    </main>
    {editor && <EditDialog editor={editor} close={() => setEditor(null)} done={() => { setEditor(null); setNotice("已保存"); refresh(n => n + 1); }} />}
    {contentTarget && <UserContentDialog member={contentTarget} close={() => setContentTarget(null)} />}
  </div>;
}
