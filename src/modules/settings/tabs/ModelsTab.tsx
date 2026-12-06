/**
 * 设置面板 · 模型配置页 — 服务商卡片 / 预设卡片 / 服务商编辑器
 */
import { useEffect, useRef, useState } from "react";
import { ModelCatalogTools } from "../ModelCatalogTools";
import { PROTO_PRESETS, presetProtoId } from "../../../core/protoPresets";
import { cloudApiBaseUrl, isWebCloudApp } from "../../../platform/env";
import { useCloudSession } from "../../../platform/cloudSession";
import { ProtocolParameterInfo } from '../ProtocolParameterInfo';
import { SetCollapse } from "../SetUI";
import { createPortal } from "react-dom";
import { Field, Modal, Row, Switch } from "../../../ui/kit";
import { PopSelect } from "../../../ui/PopSelect";
import { ModelPicker } from "../../../ui/ModelPicker";
import { describeModelSelection, modelKey, providersOfRole, splitModelKey, useSettings } from "../../../core/stores/settingsStore";
import { toast, useUi } from "../../../core/stores/uiStore";
import { fetchModelList } from "../../../core/services/modelList";
import { privateHost } from "../../../core/services/http";
import { errMsg } from "../../../core/utils";
import { modelAssignmentIssue } from "../../../core/modelAssignment";
import { chatCaps } from "../../../core/modelMeta";
import { openExternal } from "../../../core/external";
import { OLLAMA_PRESET, PROVIDER_PRESETS, buildPresetProvider, type ProviderPreset } from "../../../core/providerPresets";
import { useLocalGguf } from "../../../core/stores/localGgufStore";
import { useLocalAsr } from "../../../core/stores/localAsrStore";
import { GgufManageDialog } from "../GgufImportDialog";
import {
  IcCheck,
  IcClose,
  IcDownload,
  IcEye,
  IcEyeOff,
  IcGlobe,
  IcLoading,
  IcPlus,
  IcSearch,
  IcSparkles,
  IcTrash,
} from "../../../ui/icons";
import { PROTOCOLS, ROLE_LABEL, type AnyProtocol, type ModelRole, type RoleSlot, type ProviderCard, type ProviderRoute } from "../../../core/types";
import { MODEL_PLACEHOLDER, ROLE_ICON, ROLES, ROLE_SHORT, SecHelp, fromDraft, toDraft as baseToDraft, type ProviderDraft as BaseProviderDraft } from "../shared";

type ProviderDraft = BaseProviderDraft & { route?: ProviderRoute };
const toDraft = (p?: ProviderCard): ProviderDraft => ({ ...baseToDraft(p), route: p?.route });

/** 推荐中转站预设卡片：logo / 评分 / 价格 / 官网跳转 / 一键导入（点「选项」生成草稿，弹编辑浮层补 Key） */
function PresetCard({ p, onPick }: { p: ProviderPreset; onPick: (p: ProviderPreset) => void }) {
  const host = p.baseUrl.replace(/^https?:\/\//, "").split("/")[0] || p.baseUrl;
  // 评分配色档：≥9 高（绿）/ 7-8 中（蓝）/ <7 低（灰）；作稳定性 · 可信度参考
  const level = p.rating == null ? "" : p.rating >= 9 ? "high" : p.rating >= 7 ? "mid" : "low";
  return (
    <div className={`preset-card ${level}`} title={`${p.label}\n\n${p.note}\n${p.baseUrl}`}>
      <div className="psc-top">
        {p.logo ? (
          /^https?:|^data:/i.test(p.logo) ? (
            <img className="psc-logo" src={p.logo} alt="" />
          ) : (
            // [...str][0] 按码点取首字符：emoji（如 🦙）是代理对，slice(0,1) 会切成乱码
            <span className="psc-logo txt">{[...p.logo][0]}</span>
          )
        ) : (
          <span className="psc-logo txt">{[...p.label][0]}</span>
        )}
        <b className="psc-name">{p.label}</b>
        {p.rating != null ? (
          <span className="psc-rating" title="稳定性 / 可信度参考（0-10，越高越稳）">
            {p.rating}
          </span>
        ) : null}
      </div>
      <span className="psc-host">{host}</span>
      {p.price ? (
        <span className="psc-price" title="大概费用（以下单页为准）">
          {p.price}
        </span>
      ) : null}
      <div className="psc-acts">
        {p.site ? (
          <button
            className="icon-btn"
            title={`打开官网：${p.site}`}
            onClick={() => void openExternal(p.site!)}
          >
            <IcGlobe size={14} />
          </button>
        ) : null}
        <button
          className="btn sm primary"
          title="导入为服务商卡片（名称 / 地址 / 协议已填好，再补 API Key 与模型即可）"
          onClick={() => onPick(p)}
        >
          选项
        </button>
      </div>
    </div>
  );
}

export function ModelsTab() {
  return isWebCloudApp && import.meta.env?.VITE_APP_MODE === "web" ? <CloudModelsTab /> : <DesktopModelsTab />;
}

const cloudCategories = { chat: "对话", image: "绘图", video: "视频", audio: "音频" } as const;
const cloudRoles = Object.keys(cloudCategories) as (keyof typeof cloudCategories)[];

function CloudModelsTab() {
  const accountId = useCloudSession(s => s.authenticated && s.user?.id);
  return accountId ? <AccountModels key={accountId} /> : <div className="set-page">请登录后查看此账号的模型。</div>;
}

type CloudRole = keyof typeof cloudCategories;
type PersonalProvider = { id: string; displayName: string; category?: string; protocol?: string; baseUrl?: string; models: string[]; visionModels?: string[] };
type PersonalProviderRecord = Omit<PersonalProvider, "models"> & { models?: string[]; upstreamModel?: string; visionModels?: string[] };
type GroupedPersonalProvider = {
  key: string;
  displayName: string;
  baseUrl: string;
  slots: Partial<Record<CloudRole, PersonalProvider>>;
};
type ConnectionResult = { ok?: boolean; latencyMs?: number; modelCount?: number; message?: string; models?: (string | { id?: string; upstreamModel?: string })[] };

const cloudRoleTitles: Record<CloudRole, string> = {
  chat: "语言模型",
  image: "图像模型",
  video: "视频模型",
  audio: "音频模型",
};

function guessCloudRole(id: string): CloudRole {
  if (/video|sora|seedance|veo|kling|wan[-_.]?2|hailuo|runway|luma|pika/i.test(id)) return "video";
  if (/audio|whisper|speech|tts|music|suno|udio|minimax-speech/i.test(id)) return "audio";
  if (/image|dall-e|flux|imagen|midjourney|mj|ideogram|seedream|kolors|recraft|stable-diffusion|sdxl|banana|gpt-image/i.test(id)) return "image";
  return "chat";
}

function guessVisionCapable(id: string): boolean {
  return /gpt-4o|gpt-4\.1|gpt-4\.5|gpt-5|o1|o3|o4|gemini|claude-3|claude-4|claude-sonnet|claude-opus|qwen.*vl|qvq|kimi-vl|glm-4v|glm-4\.5v|doubao.*vision|pixtral|llava|vision|vl\b/i.test(id);
}

function protocolOptions(role: CloudRole) {
  return [...PROTOCOLS[role], ...PROTO_PRESETS.filter(p => p.proto.role === role).map(p => ({
    value: "custom:" + presetProtoId(p.key), label: p.label,
  }))];
}

async function byokRequest<T>(path = "", method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(cloudApiBaseUrl() + "/api/user/providers" + path, {
    method, credentials: "include", redirect: "error", cache: "no-store",
    ...(body !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  }).catch(() => { throw Error("无法连接云端服务，请检查网络连接。"); });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.ok === false) {
    throw Error(typeof data?.message === "string" ? data.message : "服务请求失败（" + response.status + "），请检查服务地址、密钥和协议。");
  }
  if (data === null && response.status !== 204) throw Error("服务返回的数据格式有误。");
  return data;
}

async function byokTest(body: object) {
  const start = performance.now();
  const result = await byokRequest<ConnectionResult>("/test", "POST", body);
  const latency = result.latencyMs ?? Math.round(performance.now() - start);
  const count = result.modelCount ?? result.models?.length;
  return "连接成功 · " + latency + " ms" + (count == null ? "" : " · 发现 " + count + " 个模型");
}

function groupPersonalProviders(list: PersonalProvider[]): GroupedPersonalProvider[] {
  const groups = new Map<string, GroupedPersonalProvider>();
  for (const item of list) {
    const role = (cloudRoles.includes(item.category as CloudRole) ? item.category : "chat") as CloudRole;
    const gkey = (item.displayName || "").trim() + "||" + (item.baseUrl || "").trim().replace(/\/+$/, "");
    let group = groups.get(gkey);
    if (!group || group.slots[role]) {
      const uniqueKey = group ? gkey + "::" + item.id : gkey;
      group = { key: uniqueKey, displayName: item.displayName, baseUrl: item.baseUrl ?? "", slots: {} };
      groups.set(uniqueKey, group);
    }
    group.slots[role] = item;
  }
  return Array.from(groups.values());
}

function PersonalEditor({ group, onClose, onSaved, onDeletedAll }: {
  group: GroupedPersonalProvider | null;
  onClose(): void;
  onSaved(): void;
  onDeletedAll?(ids: string[]): Promise<void>;
}) {
  const [activeRole, setActiveRole] = useState<CloudRole>(() => cloudRoles.find(r => group?.slots[r]?.models.length) || "chat");
  const [name, setName] = useState(group?.displayName ?? "");
  const [url, setUrl] = useState(group?.baseUrl ?? "");
  const [secret, setSecret] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [protocols, setProtocols] = useState<Record<CloudRole, string>>(() => ({
    chat: group?.slots.chat?.protocol || protocolOptions("chat")[0].value,
    image: group?.slots.image?.protocol || protocolOptions("image")[0].value,
    video: group?.slots.video?.protocol || protocolOptions("video")[0].value,
    audio: group?.slots.audio?.protocol || protocolOptions("audio")[0].value,
  }));
  const [slotModels, setSlotModels] = useState<Record<CloudRole, string[]>>(() => ({
    chat: group?.slots.chat?.models ?? [],
    image: group?.slots.image?.models ?? [],
    video: group?.slots.video?.models ?? [],
    audio: group?.slots.audio?.models ?? [],
  }));
  const [visionSet, setVisionSet] = useState<Set<string>>(() => {
    const init = group?.slots.chat?.visionModels;
    if (init && init.length) return new Set(init);
    return new Set((group?.slots.chat?.models ?? []).filter(guessVisionCapable));
  });
  const [available, setAvailable] = useState<{ id: string; role: CloudRole }[]>([]);
  const [fetchFilter, setFetchFilter] = useState<CloudRole | "all">("all");
  const [keyword, setKeyword] = useState("");
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; ok: boolean } | null>(null);

  const existingIds = cloudRoles.map(r => group?.slots[r]?.id).filter((x): x is string => Boolean(x));
  const anyExisting = existingIds[0]?.replace(/^user::/, "");
  const urlChanged = !!group && url.trim() !== group.baseUrl;
  const needsSecretForExisting = !group || urlChanged;

  function clearDiscovery() {
    setAvailable([]);
    setFeedback(null);
  }
  function addCustom() {
    const id = custom.trim();
    if (!id) return;
    setSlotModels(prev => ({ ...prev, [activeRole]: [...new Set([...prev[activeRole], id])] }));
    if (activeRole === "chat" && guessVisionCapable(id)) {
      setVisionSet(prev => new Set([...prev, id]));
    }
    setCustom("");
  }
  function togglePicked(id: string, role: CloudRole, checked: boolean) {
    setSlotModels(prev => ({
      ...prev,
      [role]: checked ? [...new Set([...prev[role], id])] : prev[role].filter(m => m !== id),
    }));
    if (role === "chat" && checked && guessVisionCapable(id)) {
      setVisionSet(prev => new Set([...prev, id]));
    }
  }
  function toggleVision(id: string) {
    setVisionSet(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function run(action: "save" | "test" | "fetch") {
    if (busy) return;
    const baseUrl = url.trim();
    const apiKey = secret.trim();
    const pendingCustom = custom.trim();
    const mergedSlots: Record<CloudRole, string[]> = {
      chat: [...new Set([...slotModels.chat, ...(activeRole === "chat" && pendingCustom ? [pendingCustom] : [])])],
      image: [...new Set([...slotModels.image, ...(activeRole === "image" && pendingCustom ? [pendingCustom] : [])])],
      video: [...new Set([...slotModels.video, ...(activeRole === "video" && pendingCustom ? [pendingCustom] : [])])],
      audio: [...new Set([...slotModels.audio, ...(activeRole === "audio" && pendingCustom ? [pendingCustom] : [])])],
    };
    setFeedback(null);
    setBusy(action);
    try {
      if (!baseUrl || (needsSecretForExisting && !apiKey)) throw Error("请填写服务地址和对应的 API Key。");
      const probePayload = { category: activeRole, protocol: protocols[activeRole], baseUrl, ...(apiKey && { apiKey }) };
      if (action === "test") {
        setFeedback({ ok: true, text: await byokTest({ ...(anyExisting && !urlChanged ? { id: anyExisting } : {}), ...probePayload }) });
      } else if (action === "fetch") {
        const data = await byokRequest<ConnectionResult | NonNullable<ConnectionResult["models"]>>("/fetch-models", "POST", {
          ...(anyExisting && !urlChanged ? { id: anyExisting } : {}),
          ...probePayload,
        });
        const entries = Array.isArray(data) ? data : data.models;
        if (!Array.isArray(entries)) throw Error("服务未返回可用模型列表。");
        const foundIds = [...new Set(entries.flatMap(m => (typeof m === "string" ? m : m.upstreamModel || m.id) || []))];
        const categorized = foundIds.map(id => ({ id, role: guessCloudRole(id) }));
        setAvailable(categorized);
        setFetchFilter("all");
        const counts = cloudRoles.map(r => `${cloudRoleTitles[r]} ${categorized.filter(c => c.role === r).length}`).join(" · ");
        setFeedback({ ok: true, text: `已自动拉取并分类 ${categorized.length} 个模型（${counts}）。` });
      } else {
        const totalModels = cloudRoles.reduce((n, r) => n + mergedSlots[r].length, 0);
        if (!totalModels) throw Error("请至少在语言、图像、视频或音频中添加一个模型。");
        const newSlotNeedsKey = cloudRoles.some(r => mergedSlots[r].length > 0 && !group?.slots[r]);
        if (newSlotNeedsKey && !apiKey) {
          throw Error("为该服务商新增了其他用途的模型分类，请重新输入一次 API Key 以便加密写入新用途槽位。");
        }
        for (const r of cloudRoles) {
          const existing = group?.slots[r];
          const chosen = mergedSlots[r];
          const rawId = existing?.id.replace(/^user::/, "");
          if (chosen.length > 0) {
            await byokRequest(rawId ? "/" + encodeURIComponent(rawId) : "", rawId ? "PATCH" : "POST", {
              category: r,
              protocol: protocols[r],
              baseUrl,
              ...(apiKey ? { apiKey } : {}),
              name: name.trim(),
              displayName: name.trim(),
              models: chosen,
              upstreamModel: chosen[0],
              ...(r === "chat" ? { visionModels: chosen.filter(m => visionSet.has(m)) } : {}),
            });
          } else if (rawId) {
            await byokRequest("/" + encodeURIComponent(rawId), "DELETE");
          }
        }
        onSaved();
      }
    } catch (error) {
      setFeedback({ ok: false, text: errMsg(error) });
    } finally { setBusy(""); }
  }

  const activeOptions = protocolOptions(activeRole);
  const filteredAvailable = available.filter(item =>
    (fetchFilter === "all" || item.role === fetchFilter) &&
    item.id.toLowerCase().includes(keyword.trim().toLowerCase()),
  );

  return createPortal(<Modal width={740} title={group ? `编辑自配服务商 · ${group.displayName}` : "添加自配服务商"} onClose={() => { if (!busy) onClose(); }}>
    <form autoComplete="off" onSubmit={event => { event.preventDefault(); void run("save"); }}>
      <fieldset className="cloud-form" style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }} disabled={!!busy}>
        <div className="cloud-field-grid">
          <label>服务商名称<input className="input" name="providerDisplayName" autoComplete="off" placeholder="例如：我的中转站 / OpenAI" required value={name} onChange={e => setName(e.target.value)} /></label>
          <label>服务地址（Base URL）<input className="input" name="providerBaseUrl" autoComplete="off" type="url" placeholder="https://api.example.com/v1" required value={url}
            onChange={e => { setUrl(e.target.value); setSecret(""); clearDiscovery(); }} /></label>
        </div>
        <label>API Key（一次填写，同时供本服务商下语言/图像/视频/音频模型使用）
          <div className="cloud-input-row">
            <input className="input" type={showKey ? "text" : "password"} name="providerApiKey" autoComplete="new-password" required={needsSecretForExisting}
              placeholder={needsSecretForExisting ? "填写服务商密钥（由 NAS 加密保存）" : "留空则保留现有密钥（新增用途分类时需重填一次）"} value={secret} onChange={e => { setSecret(e.target.value); clearDiscovery(); }} />
            <button type="button" className="btn sm" aria-label={showKey ? "隐藏密钥" : "显示密钥"} onClick={() => setShowKey(v => !v)}>
              {showKey ? <IcEyeOff size={14} /> : <IcEye size={14} />}
            </button>
          </div>
        </label>

        {/* 一键在线拉取并自动分类（语言/图像/视频/音频） */}
        <div className="cloud-sec-box">
          <div className="cloud-actions" style={{ justifyContent: "space-between", marginBlock: 0 }}>
            <strong style={{ fontSize: "var(--fs-12)", color: "var(--text-1)" }}>在线拉取与自动分类（语言 / 图像 / 视频 / 音频）</strong>
            <div className="cloud-actions" style={{ marginBlock: 0 }}>
              <button className="btn sm" type="button" onClick={() => void run("test")}>{busy === "test" ? "正在测试…" : "测试连接"}</button>
              <button className="btn sm primary" type="button" onClick={() => void run("fetch")}><IcDownload size={14}/>{busy === "fetch" ? "正在拉取…" : "拉取并分类模型"}</button>
            </div>
          </div>

          {!!available.length && <>
            <div className="cloud-actions" style={{ marginBlock: "2px 0" }}>
              <input type="search" className="input" style={{ flex: "1 1 160px" }} autoComplete="off" placeholder="搜索已拉取的模型…" value={keyword} onChange={e => setKeyword(e.target.value)} />
              <button type="button" className={`btn sm ${fetchFilter === "all" ? "primary" : ""}`} onClick={() => setFetchFilter("all")}>全部 ({available.length})</button>
              {cloudRoles.map(r => (
                <button key={r} type="button" className={`btn sm ${fetchFilter === r ? "primary" : ""}`} onClick={() => setFetchFilter(r)}>
                  {cloudRoleTitles[r]} ({available.filter(a => a.role === r).length})
                </button>
              ))}
            </div>
            <div style={{ maxHeight: 168, overflowY: "auto", display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(215px, 1fr))", gap: 6 }}>
              {filteredAvailable.map(item => {
                const picked = slotModels[item.role].includes(item.id);
                const hasVision = item.role === "chat" && (picked ? visionSet.has(item.id) : guessVisionCapable(item.id));
                return (
                  <label key={item.id} className="cloud-check-inline" style={{ padding: "4px 6px", borderRadius: 6, background: picked ? "var(--hover)" : "transparent" }}>
                    <input type="checkbox" checked={picked} onChange={e => togglePicked(item.id, item.role, e.target.checked)} />
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }} title={item.id}>{item.id}</span>
                    <small className="cloud-badge" style={{ padding: "1px 5px", fontSize: 10 }}>{cloudCategories[item.role]}{hasVision ? "·👁" : ""}</small>
                  </label>
                );
              })}
              {!filteredAvailable.length && <small className="cloud-muted">当前分类下没有匹配的模型。</small>}
            </div>
          </>}
        </div>

        {/* 分用途槽位：可为语言 / 图像 / 视频 / 音频分别设置协议、增删模型、并标记语言模型的识图视觉能力 */}
        <div className="cloud-sec-box">
          <div className="cloud-actions" style={{ marginBlock: 0 }}>
            {cloudRoles.map(r => (
              <button key={r} type="button" className={`btn sm ${activeRole === r ? "primary" : ""}`} onClick={() => setActiveRole(r)}>
                {ROLE_ICON[r]} {cloudRoleTitles[r]} ({slotModels[r].length})
              </button>
            ))}
          </div>
          <div className="cloud-field-grid">
            <label>{cloudRoleTitles[activeRole]}接入协议
              <select className="input" value={protocols[activeRole]} onChange={e => setProtocols(p => ({ ...p, [activeRole]: e.target.value }))}>
                {!activeOptions.some(p => p.value === protocols[activeRole]) && <option value={protocols[activeRole]}>{protocols[activeRole]}</option>}
                {activeOptions.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
              </select>
            </label>
            <label>手工添加{cloudRoleTitles[activeRole]} ID
              <div className="cloud-input-row">
                <input className="input" name="providerModelId" autoComplete="off" placeholder="输入模型 ID 后按回车" value={custom}
                  onChange={e => setCustom(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); addCustom(); } }} />
                <button type="button" className="btn sm" disabled={!custom.trim()} onClick={addCustom}>添加</button>
              </div>
            </label>
          </div>
          {slotModels[activeRole].length > 0 ? (
            <div className="pe-chips">
              {slotModels[activeRole].map(id => {
                const isVis = activeRole === "chat" && visionSet.has(id);
                return (
                  <span className="pe-chip" key={id}>
                    {id}
                    {activeRole === "chat" && (
                      <button
                        type="button"
                        title={isVis ? "已开启识图/视觉能力（点击切换为纯文本）" : "纯文本语言模型（点击开启识图/视觉能力）"}
                        onClick={() => toggleVision(id)}
                        style={{ marginLeft: 4, fontSize: 10, opacity: isVis ? 1 : 0.45, color: isVis ? "var(--accent)" : "inherit" }}
                      >
                        {isVis ? "👁识图" : "纯文"}
                      </button>
                    )}
                    <button type="button" aria-label={"移除 " + id}
                      onClick={() => setSlotModels(prev => ({ ...prev, [activeRole]: prev[activeRole].filter(m => m !== id) }))}>
                      <IcClose size={12} />
                    </button>
                  </span>
                );
              })}
            </div>
          ) : (
            <small className="cloud-muted">当前「{cloudRoleTitles[activeRole]}」尚未添加模型，可在上方一键拉取勾选或手工输入。</small>
          )}
        </div>

        {feedback && <span role={feedback.ok ? "status" : "alert"} style={{ color: feedback.ok ? "var(--ok, #66ba8b)" : "var(--danger)", fontSize: "var(--fs-12)" }}>{feedback.text}</span>}
        <div className="cloud-dialog-foot">
          <div>
            {group && onDeletedAll && existingIds.length > 0 && (confirmDel
              ? <span className="cloud-actions" style={{ marginBlock: 0 }}>
                  <button type="button" className="btn sm danger" onClick={async () => { setBusy("delete"); try { await onDeletedAll(existingIds); } finally { setBusy(""); } }}>确认删除</button>
                  <button type="button" className="btn sm" onClick={() => setConfirmDel(false)}>取消</button>
                </span>
              : <button type="button" className="btn sm danger" onClick={() => setConfirmDel(true)}><IcTrash size={13} />删除服务商</button>)}
          </div>
          <div className="cloud-actions" style={{ marginBlock: 0 }}>
            <button type="button" className="btn" onClick={onClose}>取消</button>
            <button className="btn primary" type="submit">保存服务商</button>
          </div>
        </div>
      </fieldset>
    </form>
  </Modal>, document.body);
}

function AccountModels() {
  const user = useCloudSession(s => s.user);
  const managed = useCloudSession(s => s.managedModels);
  const catalog = useCloudSession(s => s.userProviders);
  const models = useSettings(s => s.settings.models);
  const [providers, setProviders] = useState<PersonalProvider[]>([]);
  const [revision, setRevision] = useState(0);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<GroupedPersonalProvider | null>(null);
  const [managedDetailOpen, setManagedDetailOpen] = useState(false);
  const admin = user?.role === "admin";
  const canByok = admin || user?.allowByok !== 0;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    byokRequest<PersonalProviderRecord[]>().then(records => {
      if (active) setProviders(records.map(({ id, displayName, category, models, upstreamModel, protocol, baseUrl, visionModels }) =>
        ({ id, displayName, category, models: models?.length ? models : upstreamModel ? [upstreamModel] : [], protocol, baseUrl, visionModels })));
    }).catch(() => { if (active) setMessage("自配服务商详情加载失败，请重新加载后编辑。"); });
    return () => { active = false; };
  }, [catalog, revision]);

  const grouped = groupPersonalProviders(providers);

  async function removeGroup(ids: string[]) {
    setBusy(true);
    setMessage("");
    try {
      for (const id of ids) {
        await useCloudSession.getState().deleteUserProvider(id);
      }
      setAdding(false);
      setEditing(null);
      setRevision(v => v + 1);
      setMessage("自配服务商已删除。");
    } catch {
      setMessage("删除失败，请检查网络连接后重试。");
    } finally { setBusy(false); }
  }

  return <div className="set-page">
    <div className="set-page-h">
      <div className="set-page-t">模型与服务商</div>
      <div className="set-page-d">先配置服务商并分类勾选语言/图像/视频/音频模型，再为每类用途选定默认模型。</div>
    </div>

    <div className="set-card">
      <div className="set-card-h">
        <span className="set-card-title">服务商</span>
        <span className="set-badge dim">{grouped.length + (managed.length ? 1 : 0)} 个</span>
        <span className="sec-h-tail">
          {admin && <button className="btn sm" onClick={() => {
            useUi.getState().closeSettings();
            window.dispatchEvent(new CustomEvent("momo:cloud-open", { detail: { panel: "models" } }));
          }}>管理平台渠道</button>}
          <SecHelp>
            一格 = 一个服务商，可同时配置语言（含视觉识图标记）、图像、视频、音频模型。管理员统一配置的服务商带「锁定」标记，普通成员不可删除。
          </SecHelp>
        </span>
      </div>

      {!canByok && <p className="set-hint">管理员已关闭当前账号的自配模型权限，如需开启请联系管理员。</p>}

      <div className="prov-grid">
        {canByok && <button type="button" className="pcard add" disabled={busy} onClick={() => { setEditing(null); setAdding(true); setMessage(""); }}>
          <IcPlus size={22} />
          <span>添加自配服务商</span>
        </button>}

        {managed.length > 0 && (
          <button
            type="button"
            className={`pcard fixed ${managedDetailOpen ? "on" : ""}`}
            title="由管理员统一配置并锁定，普通成员不可编辑或删除；点击展开查看各分类模型明细"
            onClick={() => setManagedDetailOpen(v => !v)}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", gap: 6 }}>
              <span className="pc-logo txt">✦</span>
              <span className="set-badge dim" title="管理员配置，成员不可删除或修改">🔒 已锁定</span>
            </div>
            <b>平台授权服务商</b>
            <span className="pc-host">管理员下发 · {managed.length} 个模型 · 不可删除</span>
            <span className="pc-roles">
              {cloudRoles.map(role => {
                const count = managed.filter(m => m.category === role).length;
                const isDef = splitModelKey(models.defaults[role]).pid === "momo-managed";
                return (
                  <span key={role} className={`pc-dot ${count ? "on" : ""}`} title={`${cloudRoleTitles[role]}${count ? `：${count} 个可用` : "：未授权"}${isDef ? "（默认）" : ""}`}>
                    {ROLE_ICON[role]}
                    {isDef ? <i className="pc-def" /> : null}
                  </span>
                );
              })}
            </span>
          </button>
        )}

        {grouped.map(g => {
          const host = (g.baseUrl || "").replace(/^https?:\/\//, "").split("/")[0] || "个人密钥 · NAS 加密托管";
          const totalCount = cloudRoles.reduce((n, r) => n + (g.slots[r]?.models.length ?? 0), 0);
          return (
            <button
              type="button"
              key={g.key}
              className={`pcard ${editing?.key === g.key && adding ? "on" : ""}`}
              title={`点击编辑「${g.displayName}」（共 ${totalCount} 个分类模型）`}
              onClick={() => { setEditing(g); setAdding(true); setMessage(""); }}
            >
              <b>{g.displayName}</b>
              <span className="pc-host">{host}</span>
              <span className="pc-roles">
                {cloudRoles.map(role => {
                  const slot = g.slots[role];
                  const has = Boolean(slot?.models.length);
                  const pid = slot ? "momo-" + slot.id : "";
                  const isDef = Boolean(pid && splitModelKey(models.defaults[role]).pid === pid);
                  return (
                    <span key={role} className={`pc-dot ${has ? "on" : ""}`} title={`${cloudRoleTitles[role]}${has ? `：${slot!.models.join("、")}` : "：未配置"}${isDef ? "（默认）" : ""}`}>
                      {ROLE_ICON[role]}
                      {isDef ? <i className="pc-def" /> : null}
                    </span>
                  );
                })}
              </span>
            </button>
          );
        })}
      </div>

      {managedDetailOpen && managed.length > 0 && (
        <div className="cloud-sec-box" style={{ marginTop: 12 }}>
          <div className="cloud-sec-head">
            <span>🔒 平台已授权模型（管理员锁定 · 只读不可删）</span>
            <div className="cloud-actions" style={{ marginBlock: 0 }}>
              {admin && <button type="button" className="btn sm primary" onClick={() => {
                useUi.getState().closeSettings();
                window.dispatchEvent(new CustomEvent("momo:cloud-open", { detail: { panel: "models" } }));
              }}>前往控制台编辑</button>}
              <button type="button" className="btn sm" onClick={() => setManagedDetailOpen(false)}>收起</button>
            </div>
          </div>
          {cloudRoles.map(role => {
            const entries = managed.filter(m => m.category === role);
            if (!entries.length) return null;
            return (
              <div key={role} style={{ display: "grid", gap: 6 }}>
                <small style={{ fontWeight: 600, color: "var(--text-2)" }}>{cloudRoleTitles[role]}（{entries.length}）</small>
                <div className="cloud-card-grid" style={{ marginBlock: 0 }}>
                  {entries.map(m => (
                    <div className="cloud-card" key={m.id}>
                      <strong>{m.displayName}</strong>
                      <small>{m.unitCost} 额度 / 次</small>
                      <div className="cloud-actions">
                        {m.category === "chat" && (
                          <span className="cloud-badge">{m.capabilities.vision === true ? "👁 支持识图/视觉" : "纯文本对话"}</span>
                        )}
                        {Object.entries({ streaming: "流式输出", tools: "工具调用", referenceImages: "参考图", transparentBackground: "透明背景" })
                          .filter(([k]) => m.capabilities[k] === true).map(([k, label]) => <span className="cloud-badge" key={k}>{label}</span>)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!adding && message && <p className="set-hint" role="status" style={{ marginTop: 8 }}>{message}</p>}
      {adding && <PersonalEditor group={editing} onClose={() => { setAdding(false); setEditing(null); }} onDeletedAll={removeGroup} onSaved={() => {
        setAdding(false);
        setEditing(null);
        setMessage("自配服务商及分类模型已保存。");
        setRevision(v => v + 1);
        void useCloudSession.getState().refreshCatalog().catch(() => setMessage("自配服务商已保存，目录刷新失败，请重新加载。"));
      }} />}
    </div>

    <div className="set-card">
      <div className="set-card-h">
        <span className="set-card-title">默认模型</span>
        <span className="sec-h-tail">
          <SecHelp>画布节点、创作助手不单独指定模型时，一律调用这里选的；节点上仍可临时改用别的模型。</SecHelp>
        </span>
      </div>
      <div className="dm-grid">
        {cloudRoles.map(role => {
          const options = models.providers.flatMap(provider => {
            if (provider.id !== "momo-managed" && !provider.id.startsWith("momo-user::")) return [];
            return (provider.models[role]?.models ?? []).map(id => {
              const managedHit = provider.id === "momo-managed" ? managed.find(m => m.id === id) : undefined;
              const rawName = id.split("::").pop() || id;
              const isVision = role === "chat" && (managedHit ? managedHit.capabilities.vision === true : guessVisionCapable(rawName));
              return {
                value: modelKey(provider.id, id),
                label: (managedHit ? managedHit.displayName : provider.name + " · " + rawName) + (isVision ? " [👁识图]" : ""),
                source: provider.id === "momo-managed" ? "🔒 平台授权模型" : `${provider.name} · 个人自配`,
              };
            });
          });
          const curVal = models.defaults[role] ?? "";
          const curOpt = options.find(o => o.value === curVal);
          return (
            <div className="dm-row" key={role}>
              <span className="dm-lab" title={ROLE_LABEL[role]}>
                {ROLE_ICON[role]}
                {ROLE_SHORT[role]}
              </span>
              <div className="dm-selection">
                <select className="input" style={{ minHeight: 32 }} value={curVal} disabled={!options.length}
                  onChange={e => useSettings.getState().setDefault(role, e.target.value)}>
                  <option value="" disabled>{options.length ? "请选择默认模型" : "暂无可用模型"}</option>
                  {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
                <span className="set-hint set-ellipsis">{curOpt?.source ?? "未配置"}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  </div>;
}

function DesktopModelsTab() {
  const createRequested = useUi(s => s.settingsProviderCreate);
  const grouped=useSettings(s=>s.settings.modelPickerMode==="provider");
  const models = useSettings((s) => s.settings.models);
  const upsertProvider = useSettings((s) => s.upsertProvider);
  const removeProvider = useSettings((s) => s.removeProvider);
  const setDefault = useSettings((s) => s.setDefault);
  const reorderProviders = useSettings((s) => s.reorderProviders);
  const [editing, setEditing] = useState<ProviderDraft | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [showPresets, setShowPresets] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const [ggufMgrOpen, setGgufMgrOpen] = useState(false);
  const setSideEditorOpen = useUi((s) => s.setSideEditorOpen);
  const localModels = useLocalGguf((s) => s.models);
  useLocalAsr((s) => s.status);
  // 已配置的 Ollama 卡（chat 槽走原生协议）：固定卡点击直接编辑它，没有则建一张新草稿
  const ollamaCard = models.providers.find((p) => p.models.chat?.protocol === "ollama");
  // 编辑器内部「待确认输入」的收口入口：保存按钮在标题栏（ProviderEditor 外），经它触发 finalize
  const editorApi = useRef<{ save: () => void } | null>(null);

  // 向导可直达新建表单；消费后清标记，返回本页不会再次新建。
  useEffect(() => {
    if (!createRequested) return;
    setEditing(toDraft());
    useUi.setState({ settingsProviderCreate: false });
  }, [createRequested]);

  // 浮出面板打开时，让主设置窗口左移让位（两者整体居中）
  useEffect(() => {
    setSideEditorOpen(!!editing);
    return () => setSideEditorOpen(false);
  }, [!!editing, setSideEditorOpen]);

  const saveEditing = (d: ProviderDraft) => {
    // Ollama 本地协议无需 API Key（其余协议仍要求 Key 非空）
    const isOllama = d.slots.chat.protocol === "ollama" || Object.values(d.slots).some((s) => s.protocol === "ollama");
    if (!d.apiKey.trim() && !isOllama) {
      toast("请填写 API Key 后再保存（没有 Key 的服务商不会保存到模型配置）", "err");
      return;
    }
    const p = { ...fromDraft(d), route: d.route };
    if (!Object.keys(p.models).length) {
      toast("请至少为一种用途添加一个模型（输入后回车，或「拉取模型」从列表选择）", "err");
      return;
    }
    upsertProvider(p);
    setEditing(null);
    toast(`已保存「${p.name}」`, "ok");
  };

  const isExisting = !!editing && models.providers.some((p) => p.id === editing.id);
  const savedEditing = isExisting ? models.providers.find((p) => p.id === editing!.id) : undefined;

  return (
    <div className="set-page">
      <div className="set-page-h">
        <div className="set-page-t">模型与服务商</div>
        <div className="set-page-d">先添加服务商并填入模型，再为每类用途选一个默认模型。</div>
      </div>

      {/* 服务商卡片：最常用，放在最上面 */}
      <div className="set-card">
        <div className="set-card-h">
          <span className="set-card-title">服务商</span>
          <span className="set-badge dim">{models.providers.length} 个</span>
          <span className="sec-h-tail">
            <button
              className="btn sm"
              title="展开 / 收起推荐中转站预设（一键导入，名称 / 地址 / 协议已填好，补 API Key 即可）"
              onClick={() => setShowPresets((v) => !v)}
            >
              <IcSparkles size={14} /> {showPresets ? "收起预设" : "中转站预设"}
            </button>
            <SecHelp>
              一格 = 一个服务商（中转站或官方）：地址和密钥只填一次，对话、绘画、视频、音频、语音识别每种用途都可添加多个模型。点卡片在右侧编辑，按住可拖动排序。
              <br />
              <br />
              卡片底部五个图标依次是对话 / 绘画 / 视频 / 音频 / 语音识别：点亮表示配置了这类模型，绿点表示它是这类模型的当前默认来源。
            </SecHelp>
          </span>
        </div>
        {showPresets ? (
          <div className="preset-section">
            <div className="preset-grid">
              {PROVIDER_PRESETS.map((p) => (
                <PresetCard key={p.key} p={p} onPick={(pp) => setEditing(toDraft(buildPresetProvider(pp)))} />
              ))}
            </div>
          </div>
        ) : null}
        <div className="prov-grid">
        <button className="pcard add" onClick={() => setEditing(toDraft())}>
          <IcPlus size={22} />
          <span>添加服务商</span>
        </button>
        {/* Ollama 固定卡：未配置时作为创建入口；已配置后让位给服务商卡片（避免出现两张内容相同的卡） */}
        {!ollamaCard ? (
          <button
            className="pcard fixed"
            title="本地 Ollama 服务，无需 API Key。点击创建配置（默认 http://127.0.0.1:11434）"
            onClick={() => setEditing(toDraft(buildPresetProvider(OLLAMA_PRESET)))}
          >
            <span className="pc-logo txt">🦙</span>
            <b>Ollama 本地</b>
            <span className="pc-host">本地模型 · 无需 API Key</span>
          </button>
        ) : null}
        {/* 本地 GGUF 固定卡：导入后生成专属卡片，点击打开管理弹窗 */}
        <button
          className="pcard fixed"
          title={
            localModels.length
              ? `已导入：${localModels.map((m) => m.name).join("、")}`
              : "导入本地 .gguf 模型（一键注册并启动 llama-server）"
          }
          onClick={() => (localModels.length ? setGgufMgrOpen(true) : useUi.getState().setGgufImportOpen(true))}
        >
          <span className="pc-logo txt">🧠</span>
          <b>本地 GGUF 模型</b>
          <span className="pc-host">{localModels.length ? `已导入 ${localModels.length} 个模型` : "点击添加 .gguf 文件"}</span>
        </button>
        {models.providers.map((p, i) => (
          <button
            key={p.id}
            className={`pcard ${editing?.id === p.id ? "on" : ""} ${dragIdx === i ? "dragging" : ""} ${overIdx === i ? "drag-over" : ""}`}
            title="点击编辑；按住可拖动调整顺序"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData("text/plain", String(i));
              e.dataTransfer.effectAllowed = "move";
              setDragIdx(i);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setOverIdx(i);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setOverIdx((v) => (v === i ? null : v));
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragIdx != null && dragIdx !== i) reorderProviders(dragIdx, i);
              setDragIdx(null);
              setOverIdx(null);
            }}
            onDragEnd={() => {
              setDragIdx(null);
              setOverIdx(null);
            }}
            onClick={() => setEditing(toDraft(p))}
          >
            {p.logo ? (
              /^https?:|^data:/i.test(p.logo) ? (
                <img className="pc-logo" src={p.logo} alt="" />
              ) : (
                // 按码点取首字符：emoji（如 🦙）是代理对，slice(0,1) 会切成乱码
                <span className="pc-logo txt">{[...p.logo][0]}</span>
              )
            ) : null}
            <b>{p.name}</b>
            {p.route && p.route.mode !== "inherit" && <span className="set-badge dim">{p.route.mode === "server" ? "服务器" : p.route.mode === "direct" ? "直连" : p.route.mode === "system" ? "代理" : "转发"}</span>}
            <span className="pc-host">{p.baseUrl.replace(/^https?:\/\//, "") || "未填地址"}</span>
            <span className="pc-roles">
              {ROLES.map((role) => {
                const slot = p.models[role];
                const isDef = splitModelKey(models.defaults[role]).pid === p.id;
                return (
                  <span
                    key={role}
                    className={`pc-dot ${slot?.models.length ? "on" : ""}`}
                    title={`${ROLE_LABEL[role]}${slot?.models.length ? `：${slot.models.join("、")}` : "：未配置"}${isDef ? "（默认）" : ""}`}
                  >
                    {ROLE_ICON[role]}
                    {isDef ? <i className="pc-def" /> : null}
                  </span>
                );
              })}
            </span>
          </button>
        ))}
        </div>
      </div>

      <div className="set-card">
        <div className="set-card-h">
          <span className="set-card-title">默认模型</span>
          <span className="sec-h-tail">
            <SecHelp>画布节点、创作助手不单独指定模型时，一律调用这里选的；节点上仍可临时改用别的模型。</SecHelp>
          </span>
        </div>
        <div className="dm-grid">
          {ROLES.map((role) => {
            const actual = describeModelSelection(role);
            const provider = providersOfRole(role).find(p => p.id === splitModelKey(actual.key).pid);
            const source = actual.codex ? "Codex 会员 · 本机桥接" : provider
              ? `${provider.name} · ${provider.baseUrl || (provider.id === "local-gguf" || provider.id === "local-asr" ? "本机运行" : "未填地址")}` : "未配置";
            return (
              <div key={role} className="dm-row">
                <span className="dm-lab" title={ROLE_LABEL[role]}>
                  {ROLE_ICON[role]}
                  {ROLE_SHORT[role]}
                </span>
                <div className="dm-selection">
                  <ModelPicker
                    role={role}
                    value={models.defaults[role]}
                    onChange={(v) => {
                      if (v) setDefault(role, v);
                    }}
                  />
                  <span className="set-hint set-ellipsis" title={source}>{source}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="set-card">
        <div className="set-card-h"><span className="set-card-title">显示方式</span></div>
        <div className="set-row">
          <div className="set-row-copy">
            <div className="set-row-label">模型列表按服务商分组</div>
            <div className="set-row-desc">开启后先选服务商再选模型；关闭则直接列出全部模型。所有模型选择器通用。</div>
          </div>
          <div className="set-row-ctrl"><Switch label="模型列表按服务商分组" on={grouped} onChange={v=>useSettings.getState().update("modelPickerMode",v?"provider":"flat")}/></div>
        </div>
      </div>

      <SetCollapse title="高级" hint="GPT Image 型号维护">
        <ModelCatalogTools />
      </SetCollapse>

      <GgufManageDialog open={ggufMgrOpen} onClose={() => setGgufMgrOpen(false)} />

      {editing
        ? createPortal(
            <div className="prov-float" role="dialog" aria-label="服务商配置">
              {/* 操作按钮固定在标题栏：内容再长，保存/取消也不会被滚出视野 */}
              <div className="pf-head">
                <b>{isExisting ? savedEditing?.name || "编辑服务商" : "添加服务商"}</b>
                <span className="pf-head-acts">
                  <button className="btn sm" onClick={() => setEditing(null)}>
                    取消
                  </button>
                  <button className="btn sm primary" onClick={() => editorApi.current?.save()}>
                    保存服务商
                  </button>
                  <button className="icon-btn" onClick={() => setEditing(null)} aria-label="关闭">
                    <IcClose size={16} />
                  </button>
                </span>
              </div>
              <div className="pf-body">
                {isExisting && savedEditing ? (
                  <div className="pd-actions">
                    {ROLES.filter((r) => savedEditing.models[r]?.models.length).map((role) => {
                      const slot = savedEditing.models[role]!;
                      const def = splitModelKey(models.defaults[role]);
                      const isDefault = def.pid === savedEditing.id;
                      return (
                        <span key={role} className="pd-def-group">
                          <button
                            className={`btn sm ${isDefault ? "primary" : ""}`}
                            title={isDefault ? `当前是${ROLE_LABEL[role]}默认` : `设为${ROLE_LABEL[role]}默认`}
                            onClick={() => setDefault(role, modelKey(savedEditing.id, slot.models[0]))}
                          >
                            {isDefault ? <IcCheck size={14} /> : null} {ROLE_LABEL[role]}默认
                          </button>
                          {isDefault && slot.models.length > 1 ? (
                            <PopSelect
                              style={{ width: 148, flex: "none" }}
                              title={`${ROLE_LABEL[role]}默认模型`}
                              value={def.model ?? slot.models[0]}
                              options={slot.models.map((m) => ({ value: m, label: m }))}
                              onChange={(v) => setDefault(role, modelKey(savedEditing.id, v))}
                            />
                          ) : null}
                        </span>
                      );
                    })}
                    <span style={{ flex: 1 }} />
                    <button
                      className="icon-btn danger"
                      title={confirmDel === savedEditing.id ? "再点一次确认删除" : "删除该服务商"}
                      style={confirmDel === savedEditing.id ? { color: "var(--danger)", background: "color-mix(in srgb, var(--danger) 12%, transparent)" } : undefined}
                      onClick={() => {
                        if (confirmDel === savedEditing.id) {
                          removeProvider(savedEditing.id);
                          setConfirmDel(null);
                          setEditing(null);
                        } else setConfirmDel(savedEditing.id);
                      }}
                    >
                      <IcTrash size={16} />
                    </button>
                  </div>
                ) : null}
                <ProviderEditor
                  draft={editing}
                  setDraft={setEditing}
                  onSave={saveEditing}
                  apiRef={editorApi}
                />
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

const EMPTY_BY_ROLE: Record<ModelRole, string> = { chat: "", image: "", video: "", audio: "", asr: "" };

function ProviderEditor({
  draft,
  setDraft,
  onSave,
  apiRef,
}: {
  draft: ProviderDraft;
  setDraft: (d: ProviderDraft) => void;
  onSave: (d: ProviderDraft) => void;
  /** 标题栏的「保存服务商」经它触发（要先收口各槽位里没回车的输入，再走 onSave） */
  apiRef: React.RefObject<{ save: () => void } | null>;
}) {
  // 拉取到的模型列表按协议缓存（同一中转站三个槽位通常协议相同，可复用）
  const [lists, setLists] = useState<Record<string, string[]>>({});
  const [pulling, setPulling] = useState<ModelRole | null>(null);
  // 手动输入框 / 拉取列表筛选词（每个用途各一份）
  const [inputs, setInputs] = useState({ ...EMPTY_BY_ROLE });
  const [queries, setQueries] = useState({ ...EMPTY_BY_ROLE });
  const network = useSettings(s => s.settings.network);
  const local = !!privateHost(draft.baseUrl);
  const routeValue = draft.route?.mode === "proxy" ? `proxy:${draft.route.proxyId ?? ""}` : draft.route?.mode ?? "inherit";

  const patchSlot = (role: ModelRole, part: Partial<RoleSlot>) =>
    setDraft({ ...draft, slots: { ...draft.slots, [role]: { ...draft.slots[role], ...part } } });

  const addModel = (role: ModelRole, name: string) => {
    const m = name.trim();
    if (!m) return;
    const issue=modelAssignmentIssue(role,m);if(issue){toast(issue,"err");return;}
    const cur = draft.slots[role].models;
    if (!cur.includes(m)) patchSlot(role, { models: [...cur, m] });
    setInputs((s) => ({ ...s, [role]: "" }));
  };

  const removeModel = (role: ModelRole, m: string) => {
    const slot = draft.slots[role];
    const visionOverrides = { ...slot.visionOverrides };
    delete visionOverrides[m];
    patchSlot(role, { models: slot.models.filter((x) => x !== m), visionOverrides: Object.keys(visionOverrides).length ? visionOverrides : undefined });
  };

  const customProtocols = useSettings((s) => s.settings.customProtocols);

  const pull = async (role: ModelRole) => {
    const proto = draft.slots[role].protocol;
    setPulling(role);
    try {
      // 预设协议也按 OpenAI 兼容方式尝试（多数中转站同时开放 /models）
      const ids = await fetchModelList(proto, draft.baseUrl, draft.apiKey);
      setLists((s) => ({ ...s, [proto]: ids }));
      toast(`拉取到 ${ids.length} 个模型，可搜索筛选后点选添加`, "ok");
    } catch (e) {
      toast(errMsg(e), "err");
    } finally {
      setPulling(null);
    }
  };

  /** 输入框里没回车确认的文字，保存时一并收进槽位，避免误丢 */
  const finalize = (): ProviderDraft => {
    let d = draft;
    for (const role of ROLES) {
      const m = inputs[role].trim();
      if (m && !d.slots[role].models.includes(m))
        d = { ...d, slots: { ...d.slots, [role]: { ...d.slots[role], models: [...d.slots[role].models, m] } } };
    }
    return d;
  };

  // 每次渲染都刷新闭包：标题栏的保存按钮始终拿到最新的 draft/inputs
  useEffect(() => {
    apiRef.current = { save: () => onSave(finalize()) };
  });

  return (
    <div className="mrow-editor">
      <Row gap={12}>
        <div style={{ flex: 1 }}>
          <Field label="服务商名称">
            <input
              className="input"
              autoComplete="off" placeholder="例如：中转A / 智谱官方"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </Field>
        </div>
        <div style={{ flex: 1.6 }}>
          <Field label="Base URL">
            <input
              className="input"
              autoComplete="off" placeholder="https://api.xxx.com/v1（Gemini 官方可留空）"
              value={draft.baseUrl}
              onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value.trim() })}
            />
          </Field>
        </div>
      </Row>
      <Field label="API Key">
        <input
          className="input"
          type="password" name="providerApiKey" autoComplete="new-password"
          value={draft.apiKey}
          onChange={(e) => setDraft({ ...draft, apiKey: e.target.value.trim() })}
        />
      </Field>

      <Field label="网络">
        <PopSelect title="服务商网络出口" disabled={local} value={routeValue}
          options={[
            { value: "server", label: "走服务器（内置代理）", icon: <IcGlobe size={16} /> },
            { value: "inherit", label: `跟随全局（当前：${network.directAll ? "直连" : "系统代理"}）`, icon: <IcGlobe size={16} /> },
            { value: "direct", label: "直连", icon: <IcGlobe size={16} /> },
            { value: "system", label: "系统代理", icon: <IcGlobe size={16} /> },
            ...(network.proxies ?? []).map(p => ({ value: `proxy:${p.id}`, label: `转发 · ${p.name}`, icon: <IcGlobe size={16} /> })),
            ...(draft.route?.mode === "proxy" && !network.proxies?.some(p => p.id === draft.route?.proxyId)
              ? [{ value: routeValue, label: "转发 · 节点已不存在", disabled: true, icon: <IcGlobe size={16} /> }] : []),
            ...(!network.proxies?.length ? [{ value: "add-proxy", label: "添加转发节点…", icon: <IcPlus size={16} /> }] : []),
          ]}
          onChange={value => {
            if (value === "add-proxy") { useUi.getState().openSettings("network"); return; }
            setDraft({ ...draft, route: value.startsWith("proxy:") ? { mode: "proxy", proxyId: value.slice(6) } : { mode: value as ProviderRoute["mode"] } });
          }} />
        {local && <p className="set-hint">本机/局域网地址始终直连</p>}
      </Field>

      {ROLES.map((role) => {
        const slot = draft.slots[role];
        const list = lists[slot.protocol] ?? [];
        const kw = queries[role].trim().toLowerCase();
        const filtered = kw ? list.filter((m) => m.toLowerCase().includes(kw)) : list;
        return (
          <div key={role} className="pe-slot">
            <div className="pe-slot-head">
              <span className="pc-role-ic">{ROLE_ICON[role]}</span>
              {ROLE_LABEL[role]}
              <span className="pe-slot-hint">可添加多个 · 不添加 = 该服务商不提供此用途</span>
            </div>
            <Row gap={10}>
              <PopSelect
                // 协议名可能很长：触发按钮限宽截断，全名在弹层里看
                style={{ flex: "1 1 0", minWidth: 0, maxWidth: 190 }}
                title="协议"
                value={slot.protocol}
                options={[
                  ...PROTOCOLS[role].map((x) => ({ value: x.value, label: x.label })),
                  ...(role !== "chat"
                    ? customProtocols
                        .filter((p) => (p.role === "video" ? "video" : p.role === "audio" ? "audio" : "image") === role)
                        .map((p) => ({
                          value: `custom:${p.id}`,
                          label: p.name,
                          icon: ROLE_ICON[role],
                        }))
                    : []),
                ]}
                onChange={(v) => patchSlot(role, { protocol: v as AnyProtocol })}
              />
              <input
                className="input"
                style={{ flex: "1.5 1 0", minWidth: 0 }}
                autoComplete="off" placeholder={MODEL_PLACEHOLDER[role]}
                value={inputs[role]}
                onChange={(e) => setInputs((s) => ({ ...s, [role]: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addModel(role, inputs[role]);
                  }
                }}
              />
              <button
                className="btn sm"
                style={{ flex: "none" }}
                title="从该服务商拉取可用模型列表"
                disabled={pulling !== null}
                onClick={() => void pull(role)}
              >
                {pulling === role ? <IcLoading size={14} /> : <IcDownload size={14} />} 拉取模型
              </button>
            </Row>
            {role === 'image' ? <ProtocolParameterInfo protocol={slot.protocol} /> : null}
            {slot.models.length ? (
              <div className="pe-chips">
                {slot.models.map((m) => {
                  const autoVision = role === "chat" && chatCaps({ id: draft.id, protocol: slot.protocol, model: m }, { ...slot, visionOverrides: undefined }).vision;
                  const override = slot.visionOverrides?.[m];
                  return (
                    <span key={m} className={`pe-chip${role === "chat" ? " pe-chip-chat" : ""}`}>
                      <span className="pe-chip-name" title={m}>{m}</span>
                      {role === "chat" ? <PopSelect
                        className="pe-chat-vision"
                        aria-label={`识图 · ${m}`}
                        title={`识图 · ${m}`}
                        size="sm"
                        value={override === true ? "yes" : override === false ? "no" : "auto"}
                        options={[
                          { value: "auto", label: `自动 · ${autoVision ? "支持识图" : "不支持识图"}`, desc: "按内置名单判断", icon: <IcSparkles size={14} /> },
                          { value: "yes", label: "支持识图", desc: "手动指定支持图片输入", icon: <IcEye size={14} /> },
                          { value: "no", label: "不支持识图", desc: "手动指定仅使用文本", icon: <IcEyeOff size={14} /> },
                        ]}
                        triggerIcon
                        onChange={value => {
                          const visionOverrides = { ...slot.visionOverrides };
                          if (value === "auto") delete visionOverrides[m];
                          else visionOverrides[m] = value === "yes";
                          patchSlot(role, { visionOverrides: Object.keys(visionOverrides).length ? visionOverrides : undefined });
                        }}
                      /> : null}
                      <button onClick={() => removeModel(role, m)} aria-label={`移除 ${m}`}>
                        <IcClose size={11} />
                      </button>
                    </span>
                  );
                })}
              </div>
            ) : null}
            {role === "chat" && slot.models.length ? <p className="set-hint" style={{ marginTop: 8 }}>选错会导致图片被忽略或请求报错，以服务商文档为准</p> : null}
            {list.length ? (
              <>
                <div className="pe-search">
                  <IcSearch size={14} />
                  <input
                    placeholder="输入关键词筛选拉取到的模型…"
                    value={queries[role]}
                    onChange={(e) => setQueries((s) => ({ ...s, [role]: e.target.value }))}
                  />
                </div>
                <PopSelect
                  className="pe-pick"
                  title="点选即添加"
                  value=""
                  placeholder={
                    kw
                      ? `筛出 ${filtered.length} / ${list.length} 个模型，点选即添加…`
                      : `从拉取到的 ${list.length} 个模型中点选即添加…`
                  }
                  options={filtered.map((m) => ({
                    value: m,
                    label: slot.models.includes(m) ? `✓ ${m}` : m,
                    disabled: slot.models.includes(m),
                  }))}
                  onChange={(v) => {
                    if (v) addModel(role, v);
                  }}
                />
              </>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
