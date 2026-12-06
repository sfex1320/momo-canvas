import { create } from "zustand";
import { cloudApiBaseUrl, isWebCloudApp } from "./env";

// 仅显式线上构建可发起认证，配置 API 地址本身不能打开桌面登录。
const cloudSessionEnabled = import.meta.env?.VITE_APP_MODE === "web" && isWebCloudApp;

type User = { id: string; username: string; role: string; mustChangePassword: boolean; personalQuotaLimit: number; personalQuotaUsed: number; allowByok?: number | boolean; allowManaged?: number | boolean };
type Team = { id: string; name: string; teamRole?: "leader" | "member"; description?: string; sharedQuotaEnabled?: boolean; sharedQuotaLimit: number; sharedQuotaUsed: number };
type ManagedModel = { id: string; displayName: string; category: string; capabilities: Record<string, unknown>; unitCost: number };
type UserProvider = { id: string; displayName: string; category?: string; models: string[]; keyMask: string };
type ProviderInput = { id?: string; name?: string; protocol?: string; baseUrl?: string; apiKey?: string; upstreamModel?: string; category?: string; displayName: string; models?: string[] };
type SessionUserResponse = Omit<User, "mustChangePassword"> & { mustChangePassword?: boolean | number };
type SessionResponse = { teams?: Team[]; isTeamLeader?: boolean } & (SessionUserResponse | { user: SessionUserResponse });
interface Session {
  initialized: boolean;
  isTeamLeader: boolean;
  refreshSession(): Promise<void>;
  authenticated: boolean;
  user: User | null;
  teams: Team[];
  activeSpaceId: string | null;
  managedModels: ManagedModel[];
  userProviders: UserProvider[];
  bootstrap(): Promise<void>;
  login(username: string, password: string): Promise<void>;
  logout(): Promise<void>;
  switchSpace(spaceId: string): void;
  refreshCatalog(): Promise<void>;
  saveUserProvider(provider: ProviderInput): Promise<void>;
  deleteUserProvider(id: string): Promise<void>;
}

const empty = { isTeamLeader: false, authenticated: false, user: null, teams: [], activeSpaceId: null, managedModels: [], userProviders: [] };
let generation = 0;
let catalogRequest = 0;
let bootstrap: Promise<void> | undefined;
let changingAuth = false;
let saveCurrentWorkspace: (() => Promise<void>) | undefined;

// 已挂载的 Web 创作台负责保存当前画布，认证模块保持轻量。
export function registerCloudWorkspaceSave(save: () => Promise<void>) {
  saveCurrentWorkspace = save;
  return () => { if (saveCurrentWorkspace === save) saveCurrentWorkspace = undefined; };
}

async function request(path: string, init?: RequestInit) {
  return fetch(cloudApiBaseUrl() + path, { ...init, credentials: "include", cache: "no-store", redirect: "error" });
}

function json(method: string, body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

// 平台目录只公开参数能力，渠道配置不能随嵌套对象透传。
function publicCapabilities(input: ManagedModel["capabilities"]) {
  const result: Record<string, boolean | number | string[]> = {};
  for (const key of ["streaming", "vision", "audio", "image", "video", "tools", "seed",
    "transparentBackground", "negativePrompt", "referenceImages", "referenceVideo"]) {
    if (typeof input?.[key] === "boolean") result[key] = input[key];
  }
  for (const key of ["maxTokens", "contextWindow", "maxImages", "maxDuration", "maxReferenceImages"]) {
    const value = input?.[key];
    if (typeof value === "number" && Number.isFinite(value)) result[key] = value;
  }
  for (const key of ["aspectRatios", "resolutions", "outputFormats", "durations"]) {
    const values = input?.[key];
    if (Array.isArray(values)) result[key] = values.filter(v => typeof v === "string" || typeof v === "number")
      .map(String).filter(v => /^(?:\d{1,5}(?::\d{1,3}|x\d{1,5}|[kps])?|png|jpeg|jpg|webp|gif|svg|mp4|webm|wav|mp3)$/i.test(v));
  }
  return result;
}

export const useCloudSession = create<Session>((set, get) => ({
  ...empty, initialized: !cloudSessionEnabled,
  async refreshSession() { await get().bootstrap(); },
  async bootstrap() {
    if (!cloudSessionEnabled || changingAuth) return;
    if (bootstrap) return bootstrap;
    const current = ++generation;
    const pending = (async () => {
      const response = await request("/api/auth/me");
      if (current !== generation) return;
      if (response.status === 401) { set({ ...empty, initialized: true }); return; }
      if (!response.ok) throw Error("无法读取登录状态，请稍后重试");
      const data = await response.json() as SessionResponse;
      const { id, username, role, personalQuotaLimit, personalQuotaUsed, mustChangePassword, allowByok, allowManaged } = "user" in data ? data.user : data;
      if (!id) throw Error("账号信息不完整，请重新登录");
      const teams = (data.teams ?? []).map(({ id, name, teamRole, description, sharedQuotaEnabled, sharedQuotaLimit, sharedQuotaUsed }) =>
        ({ id, name, teamRole, description, sharedQuotaEnabled, sharedQuotaLimit, sharedQuotaUsed }));
      if (current !== generation) return;
      const { installCloudSnapshotScope } = await import("../core/blobStore");
      if (current !== generation) return;
      installCloudSnapshotScope(requireCloudSpace);
      const previous = get();
      const sameUser = previous.user?.id === id;
      const team = sameUser && teams.some(t => previous.activeSpaceId === "team:" + t.id);
      if (previous.authenticated && (!sameUser || previous.activeSpaceId?.startsWith("team:") && !team)) {
        // 已打开画布失去授权时先关闭当前空间，避免将它的延时保存写入个人空间。
        set({ ...empty, initialized: true });
        window.location.reload();
        return;
      }
      const details: User = { id, username, role, personalQuotaLimit, personalQuotaUsed, mustChangePassword: Boolean(mustChangePassword), allowByok, allowManaged };
      // 工作区存储按账号对象身份保存文件版本。同一账号只刷新团队时沿用身份，
      // 账号资料变化时先保存画布并重新启动当前空间，避免丢掉文件版本或旧快照。
      const previousUser = previous.user;
      if (previousUser && (Object.keys(details) as (keyof User)[]).some(key => previousUser[key] !== details[key])) {
        await saveCurrentWorkspace?.();
        if (current === generation) window.location.reload();
        return;
      }
      const user = previousUser ?? details;
      set({ authenticated: true, initialized: true, teams, user,
        isTeamLeader: data.isTeamLeader === true || teams.some(t => t.teamRole === "leader"),
        activeSpaceId: team ? previous.activeSpaceId : "user:" + id });
      if (!mustChangePassword) await get().refreshCatalog();
    })();
    bootstrap = pending;
    try { await pending; } finally { if (bootstrap === pending) bootstrap = undefined; }
  },
  async login(username, password) {
    if (!cloudSessionEnabled) return;
    if (changingAuth) throw Error("正在更新登录状态");
    changingAuth = true;
    generation++;
    bootstrap = undefined;
    set({ ...empty, initialized: true });
    try {
      const response = await request("/api/auth/login", json("POST", { username, password }));
      if (!response.ok) throw Error("登录失败，请检查用户名、密码和账号状态");
    } finally { changingAuth = false; }
    await get().bootstrap();
  },
  async logout() {
    if (!cloudSessionEnabled) return;
    if (changingAuth) throw Error("正在更新登录状态");
    changingAuth = true;
    generation++;
    bootstrap = undefined;
    set({ ...empty, initialized: true });
    try {
      const response = await request("/api/auth/logout", { method: "POST" });
      if (!response.ok && response.status !== 401) throw Error("云端退出失败，请重试");
    } finally { changingAuth = false; }
  },
  switchSpace(spaceId) {
    if (!cloudSessionEnabled) return;
    const { user, teams } = get();
    if (!user || (spaceId !== "user:" + user.id && !teams.some(t => spaceId === "team:" + t.id))) throw Error("无权进入该工作区");
    set({ activeSpaceId: spaceId });
  },
  async refreshCatalog() {
    if (!cloudSessionEnabled || !get().authenticated) return;
    const current = generation, sequence = ++catalogRequest;
    const response = await request("/api/models/catalog");
    if (!response.ok) throw Error("无法加载模型目录");
    const data = await response.json() as { managedModels?: ManagedModel[]; managed?: Record<string, ManagedModel[]>; userProviders?: UserProvider[]; user?: UserProvider[] };
    const entries = data.managedModels ?? ["chat", "image", "video", "audio"].flatMap(category =>
      (data.managed?.[category] ?? []).map(model => ({ ...model, category })));
    const managedModels = entries.map(({ id, displayName, category, capabilities, unitCost }) => {
      if (!/^managed::[^:]+$/u.test(id)) throw Error("平台模型标识无效");
      return { id, displayName, category, capabilities: publicCapabilities(capabilities), unitCost };
    });
    const userProviders = (data.userProviders ?? data.user ?? []).map(({ id, displayName, category, models }) =>
      ({ id, displayName, category, models: models ?? [], keyMask: "••••" }));
    if (current === generation && sequence === catalogRequest) set({ managedModels, userProviders });
  },
  async saveUserProvider(provider) {
    if (!cloudSessionEnabled) return;
    requireCloudSpace();
    const { id, name, protocol, baseUrl, apiKey, upstreamModel, category, displayName, models } = provider;
    const path = "/api/user/providers" + (id ? "/" + encodeURIComponent(id.replace(/^user::/, "")) : "");
    const response = await request(path, json(id ? "PATCH" : "POST", {
      name: name ?? displayName, protocol, baseUrl, apiKey, upstreamModel: upstreamModel ?? models?.[0], category, displayName,
    }));
    if (!response.ok) throw Error("自配模型保存失败");
    await get().refreshCatalog();
  },
  async deleteUserProvider(id) {
    if (!cloudSessionEnabled) return;
    requireCloudSpace();
    const response = await request("/api/user/providers/" + encodeURIComponent(id.replace(/^user::/, "")), { method: "DELETE" });
    if (!response.ok) throw Error("自配模型删除失败");
    await get().refreshCatalog();
  },
}));

export function requireCloudSpace(): string {
  const state = useCloudSession.getState();
  if (!cloudSessionEnabled || !state.authenticated || !state.activeSpaceId) throw Error("请先登录云端工作区");
  return state.activeSpaceId;
}

// 画布快照和最终写入分属两个异步步骤，旧空间排队的快照不能写进新空间。
const snapshotOwners = new WeakMap<object, { space: string; user: User | null }>();

export function bindCloudSnapshot(value: unknown, space: string): void {
  if (space !== requireCloudSpace()) throw Error("工作区已切换，请重新保存画布");
  if (value && typeof value === "object") snapshotOwners.set(value, { space, user: useCloudSession.getState().user });
}

export function checkCloudSnapshot(value: unknown): void {
  const owner = value && typeof value === "object" ? snapshotOwners.get(value) : undefined;
  if (owner && (owner.space !== requireCloudSpace() || owner.user !== useCloudSession.getState().user)) {
    throw Error("工作区已切换，已停止保存之前的画布");
  }
}
