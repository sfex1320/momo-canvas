import { cleanMockSelections, isMockModelKey, isMockProvider, MOCK_PROVIDER_ID } from "../mockProviderPolicy";
import { normalizeImageRequest } from '../imageRequest';
import { normalizeOnboarding, type OnboardingUsage } from '../onboarding';
import { applyCursorStyle, normalizeCursorStyle } from "../cursorTheme";
import { create } from "zustand";
import {
  DEFAULT_SETTINGS,
  PROTOCOLS,
  ROLE_LABEL,
  type CustomProtocol,
  type LegacyModelsV2,
  type LegacyRoleSlotV3,
  type LegacySettingsV1,
  type ModelCard,
  type ModelRole,
  type ModelsCfg,
  type ProviderCard,
  type RoleSlot,
  type Settings,
  type UnitPrice,
} from "../types";
import { loadJSON, loadJSONChecked, saveJSON } from "../persist";
import { isTauri, uid } from "../utils";
import { PROTO_PRESETS, presetProtoId } from "../protoPresets";
import { useLocalGguf } from "./localGgufStore";
import { useLocalAsr } from "./localAsrStore";
import { toast } from "./uiStore";
import { modelKey, splitModelKey as splitLegacyKey } from "../modelKeys";
import { cloudModelLabel, isCloudProvider, startCloudModelBridge, withCloudCatalog } from "../../platform/cloudModelBridge";
import { isWebCloudApp } from "../../platform/env";

export function splitModelKey(key?: string) {
  // 自配服务商本身含有分隔符，后面的 user:: 才是模型标识的起点。
  if (key?.startsWith("momo-user::")) {
    const boundary = key.indexOf("::user::", "momo-user::".length);
    return boundary < 0 ? { pid: key } : { pid: key.slice(0, boundary), model: key.slice(boundary + 2) };
  }
  return splitLegacyKey(key);
}
let cloudCards: Parameters<typeof withCloudCatalog>[1] | undefined;
function runtimeSettings(s: Settings): Settings {
  return cloudCards ? { ...s, models: withCloudCatalog(s.models, cloudCards) } : s;
}
import { flattenModelCard } from "../modelCards";
import { migrateGrsaiImageProtocols, normalizeProtocolBackups, restoreGrsaiProtocolBackup } from "../grsaiProtocolMigration";
export { modelKey } from "../modelKeys";
import { normalizeHotkeys } from "../hotkeys";
import { normalizeProxyEndpoint } from "../proxyEndpoint";
import { normalizeProxyCore, proxyCoreSecrets } from "../proxyCoreImport";
export { normalizeProxyEndpoint } from "../proxyEndpoint";

/** API Key 落盘加密前缀（DPAPI 密文 hex）；内存中始终是明文，只有写盘/读盘时转换 */
const KEY_ENC_PREFIX = "dpapi:";

/** 落盘前把密钥和转发密码换成 DPAPI 密文（返回浅拷贝；加密失败保持明文） */
async function encryptKeysForDisk(s: Settings): Promise<Settings> {
  if (cloudCards || s.models.providers.some(p => isCloudProvider(p.id))) s = { ...s, models: withCloudCatalog(s.models, [], false) };
  if (!isTauri) return s; // 浏览器预览无 DPAPI：保持明文
  const { invoke } = await import("@tauri-apps/api/core");
  const enc = async (k: string) => {
    if (!k || k.startsWith(KEY_ENC_PREFIX)) return k;
    const c = await invoke<string>("dpapi_encrypt", { s: k }).catch(() => "");
    return c ? KEY_ENC_PREFIX + c : k;
  };
  const providers = [];
  for (const p of s.models.providers) {
    providers.push(p.apiKey ? { ...p, apiKey: await enc(p.apiKey) } : p);
  }
  const search = s.search.apiKey ? { ...s.search, apiKey: await enc(s.search.apiKey) } : s.search;
  const eagleToken = s.eagle?.apiToken ? { ...s.eagle, apiToken: await enc(s.eagle.apiToken) } : s.eagle;
  const proxies = [];
  for (const p of s.network.proxies ?? []) proxies.push(p.password ? { ...p, password: await enc(p.password) } : p);
  const nodes = [];
  for (const n of s.network.core?.nodes ?? []) nodes.push({ ...n, secret: await enc(n.secret) });
  return { ...s, models: { ...s.models, providers }, search, eagle: eagleToken, network: { ...s.network, ...(s.network.proxies ? { proxies } : {}), ...(s.network.core ? { core: { ...s.network.core, nodes } } : {}) } };
}

/** 加载后解密密钥和转发密码（失败保留原值并提示重填） */
async function decryptKeysFromDisk(s: Settings): Promise<Settings> {
  const need =
    s.models.providers.some((p) => p.apiKey?.startsWith(KEY_ENC_PREFIX)) ||
    !!s.search.apiKey?.startsWith(KEY_ENC_PREFIX) ||
    !!s.eagle?.apiToken?.startsWith(KEY_ENC_PREFIX) ||
    !!s.network.proxies?.some((p) => p.password?.startsWith(KEY_ENC_PREFIX)) ||
    !!s.network.core?.nodes.some(n => n.secret?.startsWith(KEY_ENC_PREFIX));
  if (!need || !isTauri) return s;
  const { invoke } = await import("@tauri-apps/api/core");
  let failed = 0;
  const dec = async (k: string) => {
    if (!k.startsWith(KEY_ENC_PREFIX)) return k;
    try {
      return await invoke<string>("dpapi_decrypt", { s: k.slice(KEY_ENC_PREFIX.length) });
    } catch {
      failed++;
      return k;
    }
  };
  const providers = [];
  for (const p of s.models.providers) providers.push(p.apiKey ? { ...p, apiKey: await dec(p.apiKey) } : p);
  const search = s.search.apiKey ? { ...s.search, apiKey: await dec(s.search.apiKey) } : s.search;
  const eagleToken = s.eagle?.apiToken ? { ...s.eagle, apiToken: await dec(s.eagle.apiToken) } : s.eagle;
  const proxies = [];
  for (const p of s.network.proxies ?? []) proxies.push(p.password ? { ...p, password: await dec(p.password) } : p);
  const nodes = [];
  for (const n of s.network.core?.nodes ?? []) nodes.push({ ...n, secret: await dec(n.secret) });
  if (failed) toast(`有 ${failed} 个 API Key 或转发密码解密失败（含服务器节点凭据，DPAPI 绑定本机用户），请到设置中重新填写或导入`, "err");
  return { ...s, models: { ...s.models, providers }, search, eagle: eagleToken, network: { ...s.network, ...(s.network.proxies ? { proxies } : {}), ...(s.network.core ? { core: { ...s.network.core, nodes } } : {}) } };
}

/**
 * 注入本地 GGUF 模型为虚拟服务商。
 *
 * 设计（§7）：
 *  - 所有本地 GGUF 模型合并到**同一家**虚拟服务商（id 固定 "local-gguf"），避免 ProviderCard 数量膨胀
 *  - 每个本地模型 = chat 槽的一个 model 项；model 值 = model.name（与 localGgufStore.name 对应）
 *  - 协议固定 "llamacpp"：对话时由 llm.ts 检测并 ensureRunning（动态注入 baseUrl）
 *  - baseUrl/apiKey 留空：运行期由 ensureRunning 填入
 *  - 注入只作用在内存（不写盘），不污染用户配置的 providers
 *  - 本地模型放在 providers 数组末尾：远程服务商在「第一家可用」兜底中优先
 *
 * 注意：必须在 localGgufStore.init() 之后调用，否则 models 为空。
 */
const LOCAL_GGUF_PROVIDER_ID = "local-gguf";

let developerProvider: ProviderCard | undefined;
let developerEnabled = false;

function injectLocalGgufProviders(providers: ProviderCard[]): ProviderCard[] {
  providers = providers.filter(p => !isMockProvider(p));
  if (import.meta.env?.DEV && developerEnabled && developerProvider) providers = [...providers, developerProvider];
  const asr = useLocalAsr.getState().status;
  providers = providers.filter(p => p.id !== "local-asr");
  if (asr?.models.length) providers.push({ id: "local-asr", name: "本地语音识别 · 离线", baseUrl: "", apiKey: "", models: { asr: { protocol: "local-asr", models: asr.models.map(m => m.id) } } });
  providers = providers.filter(p => p.id !== "codex-membership");
  if (!isWebCloudApp) {
    providers = [...providers, {id:"codex-membership",name:"Codex 会员 · 本机桥接",baseUrl:"",apiKey:"",models:{chat:{protocol:"codex",models:["codex-chat"]},image:{protocol:"codex",models:["codex-image"]}}}];
  }
  const localModels = useLocalGguf.getState().models;
  if (!localModels.length) return providers;
  const chatModels = localModels.map((m) => m.name);
  const virtualCard: ProviderCard = {
    id: LOCAL_GGUF_PROVIDER_ID,
    name: "本地 GGUF 模型",
    baseUrl: "",
    apiKey: "",
    models: {
      chat: {
        protocol: "llamacpp",
        models: chatModels,
      },
    },
    logo: "🧠",
  };
  // 替换已有虚拟项（幂等）或追加
  const filtered = providers.filter((p) => p.id !== LOCAL_GGUF_PROVIDER_ID);
  return [...filtered, virtualCard];
}

/** 导出常量供 llm.ts / localLlm.ts 复用 */
export { LOCAL_GGUF_PROVIDER_ID as LOCAL_GGUF_PID };

/** 兼容 v3 单模型槽位：model → models[]，顺带去重去空 */
function normalizeSlot(raw: LegacyRoleSlotV3 | RoleSlot, role: ModelRole): RoleSlot {
  const legacy = raw as LegacyRoleSlotV3;
  const list = (legacy.models ?? (legacy.model ? [legacy.model] : []))
    .map((m) => m.trim())
    .filter(Boolean);
  const models = [...new Set(list)];
  // 兼容旧配置：不补覆盖即为自动；导入时只接收当前对话模型的布尔值。
  const overrides = (raw as RoleSlot).visionOverrides;
  const visionOverrides = role === "chat" && overrides && typeof overrides === "object" && !Array.isArray(overrides)
    ? Object.fromEntries(models.filter(m => typeof overrides[m] === "boolean").map(m => [m, overrides[m]]))
    : {};
  return { protocol: raw.protocol, models, ...(Object.keys(visionOverrides).length ? { visionOverrides } : {}) };
}

function normalizeProviders(providers: ProviderCard[]): ProviderCard[] {
  return providers.filter(p => !isMockProvider(p)).map((p) => {
    const models: ProviderCard["models"] = {};
    for (const role of ROLES) {
      const slot = p.models?.[role];
      if (!slot) continue;
      const fixed = normalizeSlot(slot, role);
      if (fixed.models.length) models[role] = fixed;
    }
    return { ...p, models };
  });
}

/* ---------------- 协议库规整（3.6：协议只来自内置预设，不再有自定义编辑链路） ---------------- */

/** 历史协议名 → 精简名（只留「中转站 + 用途」）；幂等：精简后的名字不会再被改 */
const PROTO_NAME_MAP: [RegExp, string][] = [
  [/^65535\s*异步生图/, "65535 生图"],
  [/^APIMart\s+GPT-Image-2\s*异步生图/i, "APIMart 生图"],
  [/^APIMart\s+[\w.-]+\s*异步生视频/i, "APIMart 生视频"],
  [/^Grsai\s+nano-banana/i, "Grsai 生图"],
];

/** 精简协议显示名：去掉「（…）」「·修正版」等历史标注，认得的旧预设名换成新简名 */
function simplifyProtoName(name: string): string {
  for (const [re, to] of PROTO_NAME_MAP) if (re.test(name)) return to;
  return name
    .replace(/（[^）]*）/g, "")
    .replace(/·修正版/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * 协议库与预设对账（每次加载 / 导入配置时跑一遍，幂等）：
 *  ① 名称精简：去掉「（…）」「·修正版」等历史标注，认得的旧预设名换成新简名；
 *  ② 同名收敛：历史导入的预设协议（旧 id）统一改绑到 preset-<key>，避免库里出现两条同名协议；
 *  ③ 只保留仍被服务商槽位引用的协议（custom:<id>），没人用的孤儿清掉；
 *  ④ 预设派生的协议（id=preset-*）内容强制刷新为当前预设——站点接口修了改预设即全员生效；
 *  ⑤ baseUrl 命中预设的服务商：对应用途槽位还走内置协议（如 openai）时自动换成预设协议
 *     （这些站的生图/生视频必须走各自的异步通道，OpenAI 兼容路径本来就不通）；
 *     槽位已绑定任何自定义协议的一律不动。
 */
function syncPresetProtocols(providers: ProviderCard[], protos: CustomProtocol[]): CustomProtocol[] {
  const named = protos.map((p) => ({
    ...p,
    role: (p.role === "video" || p.role === "audio" ? p.role : "image") as CustomProtocol["role"],
    name: simplifyProtoName(p.name),
  }));
  for (const preset of PROTO_PRESETS) {
    const pid = presetProtoId(preset.key);
    const legacyIds = new Set(
      named.filter((p) => p.id !== pid && p.name === preset.proto.name && p.role === preset.proto.role).map((p) => p.id),
    );
    if (!legacyIds.size) continue;
    for (const pv of providers)
      for (const [role, slot] of Object.entries(pv.models))
        if (slot.protocol.startsWith("custom:") && legacyIds.has(slot.protocol.slice(7)))
          pv.models[role as ModelRole] = { ...slot, protocol: `custom:${pid}` };
  }
  const bound = new Set<string>();
  for (const p of providers)
    for (const slot of Object.values(p.models)) if (slot.protocol.startsWith("custom:")) bound.add(slot.protocol.slice(7));
  const list = named.filter((p) => bound.has(p.id));
  for (const preset of PROTO_PRESETS) {
    const id = presetProtoId(preset.key);
    // 被引用的预设条目统一刷新/补建（②的改绑只换了引用，条目本体要在这里落进库里）
    const i = list.findIndex((p) => p.id === id);
    if (bound.has(id)) list[i >= 0 ? i : list.length] = { ...preset.proto, id };
  }
  for (const preset of PROTO_PRESETS) {
    const id = presetProtoId(preset.key);
    const role = preset.proto.role;
    for (const pv of providers) {
      if (!preset.hostMatch.test(pv.baseUrl ?? "")) continue;
      const slot = pv.models[role];
      if (!slot || slot.protocol.startsWith("custom:")) continue;
      pv.models[role] = { ...slot, protocol: `custom:${id}` };
      if (!list.some((p) => p.id === id)) list.push({ ...preset.proto, id });
    }
  }
  return list;
}

type SettingsState = {
  settings: Settings;
  loaded: boolean;
  init: () => Promise<void>;
  update: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  upsertProvider: (p: ProviderCard) => void;
  removeProvider: (id: string) => void;
  setDefault: (role: ModelRole, id: string) => void;
  setCodexDefault: (role: "chat" | "image", on: boolean) => { restored?: string; fallback?: boolean };
  reorderProviders: (from: number, to: number) => void;
  /** 从导出的 JSON 恢复整套配置 */
  importSettings: (raw: unknown) => void;
  /** 恢复迁移前的比例与档位；其他协议内容与凭据保持当前值。 */
  restoreProtocolBackup: (protocolId: string) => void;
};

/** 任意来源的部分配置 → 规整为完整 Settings（缺项补默认，槽位/默认键规整为新结构） */
function normalize(v: Partial<Settings>, usage: OnboardingUsage = {}): Settings {
  if (!import.meta.env?.DEV) v = cleanMockSelections(v);
  const providers = normalizeProviders(v.models?.providers ?? []);
  const migration = migrateGrsaiImageProtocols(providers, v.customProtocols ?? [], normalizeProtocolBackups(v.protocolBackups, providers));
  const protos = syncPresetProtocols(providers, migration.protocols);
  return {
    onboarding: normalizeOnboarding(v.onboarding, providers, usage),
    codexAllowCredits: v.codexAllowCredits === true,
    modelPickerMode: v.modelPickerMode === "provider" ? "provider" : "flat",
    models: fixDefaults({
      providers, defaults: v.models?.defaults ?? {},
      restoreDefaults: Object.fromEntries(ROLES.flatMap(role => {
        const key = v.models?.restoreDefaults?.[role];
        return typeof key === "string" ? [[role, key]] : [];
      })),
    }),
    search: { ...DEFAULT_SETTINGS.search, ...(v.search ?? {}) },
    save: { ...DEFAULT_SETTINGS.save, ...(v.save ?? {}) },
    comfy: { ...DEFAULT_SETTINGS.comfy, ...(v.comfy ?? {}) },
    theme: v.theme ?? DEFAULT_SETTINGS.theme,
    cursorStyle: normalizeCursorStyle(v.cursorStyle),
    gpuBoost: v.gpuBoost ?? true,
    sound: { ...DEFAULT_SETTINGS.sound, ...(v.sound ?? {}) },
    hotkeys: { ...normalizeHotkeys(v.hotkeys), addVectorize: "" }, // 旧智能矢量入口退役，保留键名以兼容旧设置。
    // 兼容旧快捷方式；网站与系统图标字段从同一个归一化入口加载/导入。
    shortcuts: (v.shortcuts ?? []).filter(s=>s&&typeof s.path==="string"&&s.path.trim()).map(s=>({...s,kind:/^https?:\/\//i.test(s.path)?"website":s.kind==="folder"?"folder":"app",icon:typeof s.icon==="string"&&s.icon.startsWith("data:image/")?s.icon:undefined})),
    customProtocols: protos,
    protocolBackups: migration.backups,
    // 稳定性/成本：浅合并默认值，老数据无这些键 → 拿全默认（submitMax=0 不重复扣费）
    retry: { ...DEFAULT_SETTINGS.retry, ...(v.retry ?? {}) },
    budget: { ...DEFAULT_SETTINGS.budget, ...(v.budget ?? {}) },
    pricing: { overrides: { ...((v.pricing as { overrides?: Record<string, UnitPrice> } | undefined)?.overrides ?? {}) } },
    // 本地超清放大引擎：浅合并默认值，老数据无此键 → 拿默认（4K / 自动 tile / 重叠 32）
    enhance: { ...DEFAULT_SETTINGS.enhance, ...(v.enhance ?? {}) },
    // 本地 GGUF 引擎：浅合并默认值，老数据无此键 → 空对象（首次使用时引导配置）
    localLlm: { ...DEFAULT_SETTINGS.localLlm, ...(v.localLlm ?? {}) },
    // Eagle 资产桥：浅合并默认值；metadata 深一层单独合并
    eagle: {
      ...DEFAULT_SETTINGS.eagle,
      ...(v.eagle ?? {}),
      metadata: { ...DEFAULT_SETTINGS.eagle.metadata, ...(v.eagle?.metadata ?? {}) },
    },
    // MCP 服务器（Streamable HTTP）：老数据无此键 → 空列表；逐项兜底必填字段
    mcp: {
      // 旧配置仍是外部客户端；缺少本机服务字段时保持关闭。
      localServer: {
        enabled: v.mcp?.localServer?.enabled === true,
        port: Number.isInteger(v.mcp?.localServer?.port) && Number(v.mcp?.localServer?.port) >= 1024 && Number(v.mcp?.localServer?.port) <= 65535
          ? Number(v.mcp?.localServer?.port) : 39881,
      },
      servers: (v.mcp?.servers ?? [])
        .filter((s) => s && typeof s.url === "string" && s.url.trim())
        .map((s) => ({
          id: String(s.id ?? "").trim(),
          name: String(s.name ?? "").trim() || s.url,
          url: s.url.trim(),
          enabled: s.enabled !== false,
          headers: s.headers && typeof s.headers === "object" ? s.headers : undefined,
          localHost: s.localHost && (["browser", "windows", "blender", "resolve"] as const).includes(s.localHost) ? s.localHost : undefined,
        })),
    },
    // 网络出口：浅合并默认值，老数据无此键 → 默认跟随系统代理
    network: { ...DEFAULT_SETTINGS.network, ...(v.network ?? {}), core: normalizeProxyCore(v.network?.core), proxies: (Array.isArray(v.network?.proxies) ? v.network.proxies : []).flatMap(p => {
      const node = normalizeProxyEndpoint(p);
      return node?.id ? [node] : [];
    }) },
    imageRequest: normalizeImageRequest(v.imageRequest),
  };
}

function applyTheme(theme: Settings["theme"]) {
  document.documentElement.setAttribute("data-theme", theme);
  try { localStorage.setItem("momo.theme.v1", theme); } catch { /* 禁用存储时忽略 */ }
}

/** 画布 GPU 加速开关 → 根元素 class（canvas.css 按 .gpu-boost 作用域生效） */
function applyGpu(on: boolean) {
  document.documentElement.classList.toggle("gpu-boost", on);
}

const ROLES: ModelRole[] = ["chat", "image", "video", "audio", "asr"];

/** 修补 defaults：规整为「pid::model」，指向不存在的服务商/模型时退回第一个可用的 */
function fixDefaults(cfg: ModelsCfg): ModelsCfg {
  const defaults = { ...cfg.defaults };
  for (const role of ROLES) {
    const { pid, model } = splitModelKey(defaults[role]);
    if (isMockModelKey(defaults[role])) {
      if (import.meta.env?.DEV && (role === "image" || role === "video")) continue;
      delete defaults[role];
    }
    if (role === "asr" && pid === "local-asr") continue;
    if (role === "chat" && pid === "codex-membership") { defaults[role] = "codex-membership::codex-chat"; continue; }
    if (role === "image" && pid === "codex-membership") { defaults[role] = "codex-membership::codex-image"; continue; }
    const p = cfg.providers.find((x) => x.id === pid && x.models[role]?.models.length);
    if (p) {
      const slot = p.models[role]!;
      defaults[role] = modelKey(p.id, model && slot.models.includes(model) ? model : slot.models[0]);
    } else {
      const first = cfg.providers.find((x) => !isMockProvider(x) && x.models[role]?.models.length);
      defaults[role] = first ? modelKey(first.id, first.models[role]!.models[0]) : undefined;
    }
  }
  return { ...cfg, defaults };
}

/** v2 平铺卡片 → v3 服务商卡片：同 baseUrl+apiKey 的卡合并为一家，角色冲突则另立一家 */
function migrateModelsV2(old: LegacyModelsV2): ModelsCfg {
  const providers: ProviderCard[] = [];
  const cardToProvider = new Map<string, string>();
  for (const c of old.cards ?? []) {
    const slot: RoleSlot = { protocol: c.protocol, models: c.model ? [c.model] : [] };
    const home = providers.find(
      (p) => p.baseUrl === c.baseUrl && p.apiKey === c.apiKey && !p.models[c.role],
    );
    if (home) {
      home.models[c.role] = slot;
      cardToProvider.set(c.id, home.id);
    } else {
      providers.push({ id: c.id, name: c.name, baseUrl: c.baseUrl, apiKey: c.apiKey, models: { [c.role]: slot } });
      cardToProvider.set(c.id, c.id);
    }
  }
  const defaults: ModelsCfg["defaults"] = {};
  for (const role of ROLES) {
    const d = old.defaults?.[role];
    if (d && cardToProvider.has(d)) defaults[role] = cardToProvider.get(d);
  }
  return fixDefaults({ providers, defaults });
}

/** v1 单套配置 → v3 */
function migrateV1(old: LegacySettingsV1): Partial<Settings> {
  const cards: ModelCard[] = [];
  if (old.chat?.baseUrl || old.chat?.model)
    cards.push({ id: uid(8), role: "chat", name: "中转站 A", protocol: "openai", baseUrl: old.chat.baseUrl ?? "", apiKey: old.chat.apiKey ?? "", model: old.chat.model ?? "" });
  if (old.image?.baseUrl || old.image?.model)
    cards.push({ id: uid(8), role: "image", name: "中转站 A", protocol: old.image.protocol ?? "openai", baseUrl: old.image.baseUrl ?? "", apiKey: old.image.apiKey ?? "", model: old.image.model ?? "", size: old.image.size ?? "1024x1024" });
  if (old.video?.baseUrl || old.video?.model)
    cards.push({ id: uid(8), role: "video", name: "中转站 A", protocol: (old.video.style as ModelCard["protocol"]) ?? "zhipu", baseUrl: old.video.baseUrl ?? "", apiKey: old.video.apiKey ?? "", model: old.video.model ?? "" });
  return {
    models: migrateModelsV2({ cards, defaults: {} }),
    search: { ...DEFAULT_SETTINGS.search, ...(old.search ?? {}) },
    save: { ...DEFAULT_SETTINGS.save, ...(old.save ?? {}) },
    comfy: { ...DEFAULT_SETTINGS.comfy, ...(old.comfy ?? {}) },
    theme: old.theme ?? DEFAULT_SETTINGS.theme,
    customProtocols: old.customProtocols,
    protocolBackups: old.protocolBackups,
  };
}

let initOnce: Promise<void> | null = null;
let onboardingUsage: OnboardingUsage = {};

// 把配置里的全部密钥注册给运行日志做脱敏（动态 import 避免模块环）
void import("./logStore").then(({ registerSecretSource }) => {
  registerSecretSource(() => {
    const s = useSettings.getState().settings;
    return [...s.models.providers.map((p) => p.apiKey), s.search.apiKey, ...(s.network.proxies ?? []).flatMap(p => [p.username ?? "", p.password ?? ""]), ...proxyCoreSecrets(s.network.core?.nodes ?? [])].filter(Boolean);
  });
});

export const useSettings = create<SettingsState>((set, get) => {
  const commit = (next: Settings) => {
    set({ settings: runtimeSettings(next) });
    // 落盘前 API Key 转 DPAPI 密文（内存保持明文，运行期无感）
    void encryptKeysForDisk(next).then((disk) => saveJSON("settings.json", "v4", disk));
  };

  return {
    settings: DEFAULT_SETTINGS,
    loaded: false,

    init: () =>
      (initOnce ??= (async () => {
        // 先初始化本地 GGUF 模型注册表（resolveModelCard 会在内存注入虚拟服务商）
        void useLocalGguf.getState().init();
        void useLocalAsr.getState().init();
        let merged: Settings | null = null;
        // 用量只读迁移；失败记录不算已成功使用，不触发任何模型请求。
        onboardingUsage = await loadJSON<OnboardingUsage>("usage.json", "v1") ?? {};
        // v4 = v3 + eagle 资产桥配置；v4 不存在时走老链路加载（normalize 自动补 eagle 默认值）
        const v4 = await loadJSON<Partial<Settings>>("settings.json", "v4");
        if (v4) {
          merged = normalize(v4, onboardingUsage);
        } else {
          const v3 = await loadJSON<Partial<Settings>>("settings.json", "v3");
          if (v3) {
            merged = normalize(v3, onboardingUsage);
          } else {
            // v3 不存在时依次回退：v2 → v1 → 上次自动备份（升级/异常后的兜底恢复）
            const v2 = await loadJSON<{ models?: LegacyModelsV2 } & Partial<Omit<Settings, "models">>>("settings.json", "v2");
            if (v2) {
              merged = normalize({ ...v2, models: migrateModelsV2(v2.models ?? { cards: [], defaults: {} }) }, onboardingUsage);
            } else {
              const v1 = await loadJSON<LegacySettingsV1>("settings.json", "v1");
              if (v1) merged = normalize(migrateV1(v1), onboardingUsage);
              else {
                const bak = await loadJSON<Partial<Settings>>("settings.backup.json", "v4");
                if (bak) merged = normalize(bak, onboardingUsage);
              }
            }
            if (merged) void encryptKeysForDisk(merged).then((d) => saveJSON("settings.json", "v4", d));
          }
        }
        // 加载后把 dpapi: 密文 Key 解回明文（换机器/用户解不开 → 保留密文 + toast 提示重填）
        let savedLocalTheme: Settings["theme"] | null = null;
        try {
          const t = localStorage.getItem("momo.theme.v1");
          if (t === "light" || t === "dark" || t === "black") savedLocalTheme = t;
        } catch { /* 忽略 */ }
        let final = (merged ? await decryptKeysFromDisk(merged) : null) ?? normalize({ ...DEFAULT_SETTINGS, ...(savedLocalTheme ? { theme: savedLocalTheme } : {}) }, onboardingUsage);
        if (!v4?.theme && savedLocalTheme) final = { ...final, theme: savedLocalTheme };
        // 首次没有任何 ASR 默认时，可直接使用已在本机安装的模型；不改已有网络/本地选择。
        await useLocalAsr.getState().init();
        const localAsrModels = useLocalAsr.getState().status?.models ?? [];
        const readyAsr = localAsrModels.find(m => m.ready && m.id === "whisper-base") ?? localAsrModels.find(m => m.ready);
        const adoptLocalAsr = !final.models.defaults.asr && !!readyAsr;
        if (adoptLocalAsr) final = { ...final, models: { ...final.models, defaults: { ...final.models.defaults, asr: modelKey("local-asr", readyAsr!.id) } } };
        applyTheme(final.theme);
        applyCursorStyle(final.cursorStyle);
        applyGpu(final.gpuBoost);
        set({ settings: runtimeSettings(final), loaded: true });
        const protocolMigrated = final.protocolBackups?.some(b => {
          const before = v4?.customProtocols?.find(p => p.id === b.protocolId);
          const after = final.customProtocols.find(p => p.id === b.protocolId);
          return before && after && before.submit.body !== after.submit.body;
        });
        if (adoptLocalAsr || !v4?.onboarding || protocolMigrated || JSON.stringify(v4?.protocolBackups ?? []) !== JSON.stringify(final.protocolBackups ?? [])) commit(final);
        // 每次启动写一份备份（同样加密落盘），任何升级/迁移出问题都能从备份找回
        if (merged) void (async () => {
          // 云端写入要求旧版本号，正常载入主设置时也要先读取备份的版本。
          if (isWebCloudApp && !(await loadJSONChecked("settings.backup.json", "v4")).ok) return;
          await saveJSON("settings.backup.json", "v4", await encryptKeysForDisk(final));
        })().catch(() => { /* 其他窗口已更新备份时保留其内容。 */ });
      })()),

    importSettings: (raw) => {
      if (!raw || typeof raw !== "object") throw new Error("配置文件格式不正确");
      const next = normalize(raw as Partial<Settings>, onboardingUsage);
      applyTheme(next.theme);
      applyCursorStyle(next.cursorStyle);
      applyGpu(next.gpuBoost);
      commit(next);
    },

    restoreProtocolBackup: (protocolId) => {
      const s = get().settings;
      const restored = restoreGrsaiProtocolBackup(s.customProtocols, s.protocolBackups ?? [], protocolId);
      if (restored.protocols !== s.customProtocols) commit({ ...s, customProtocols: restored.protocols, protocolBackups: restored.backups });
    },

    update: (key, value) => {
      const next = { ...get().settings, [key]: value };
      if (key === "imageRequest") next.imageRequest = normalizeImageRequest(next.imageRequest);
      if (key === "cursorStyle") { next.cursorStyle = normalizeCursorStyle(value); applyCursorStyle(next.cursorStyle); }
      if (key === "theme") { applyTheme(next.theme); applyCursorStyle(next.cursorStyle); }
      if (key === "gpuBoost") applyGpu(next.gpuBoost);
      commit(next);
    },

    upsertProvider: (p) => {
      // 与加载、导入同一路规整，删除或改名模型后清除失效的识图覆盖。
      p = normalizeProviders([p])[0];
      const s = get().settings;
      const exists = s.models.providers.some((x) => x.id === p.id);
      const providers = exists ? s.models.providers.map((x) => (x.id === p.id ? p : x)) : [...s.models.providers, p];
      commit({ ...s, models: fixDefaults({ ...s.models, providers }) });
    },

    removeProvider: (id) => {
      const s = get().settings;
      const providers = s.models.providers.filter((p) => p.id !== id);
      commit({ ...s, models: fixDefaults({ ...s.models, providers }) });
    },

    setDefault: (role, id) => {
      if ((role === "chat" || role === "image") && splitModelKey(id).pid === "codex-membership") {
        get().setCodexDefault(role, true);
        return;
      }
      const s = get().settings;
      const restoreDefaults = { ...s.models.restoreDefaults };
      delete restoreDefaults[role];
      commit({ ...s, models: { ...s.models, restoreDefaults, defaults: { ...s.models.defaults, [role]: id } } });
    },
    setCodexDefault: (role, on) => {
      const s = get().settings;
      const current = s.models.defaults[role];
      const isCodex = splitModelKey(current).pid === "codex-membership";
      if (on === isCodex) return {};
      const restoreDefaults = { ...s.models.restoreDefaults };
      let next: string | undefined;
      let result: { restored?: string; fallback?: boolean } = {};
      if (on) {
        if (current) restoreDefaults[role] = current;
        else delete restoreDefaults[role];
        next = modelKey("codex-membership", role === "chat" ? "codex-chat" : "codex-image");
      } else {
        const all = injectLocalGgufProviders(s.models.providers).filter(p => p.id !== "codex-membership");
        const saved = splitModelKey(restoreDefaults[role]);
        const previous = all.find(p => p.id === saved.pid && saved.model && p.models[role]?.models.includes(saved.model));
        const first = all.find(p => !isMockProvider(p) && p.models[role]?.models.length);
        next = previous ? modelKey(previous.id, saved.model!) : first ? modelKey(first.id, first.models[role]!.models[0]) : undefined;
        result = previous ? { restored: next } : { restored: next, fallback: true };
        delete restoreDefaults[role];
      }
      commit({ ...s, models: { ...s.models, restoreDefaults, defaults: { ...s.models.defaults, [role]: next } } });
      return result;
    },
    reorderProviders: (from, to) => {
      const s = get().settings;
      const providers = [...s.models.providers];
      if (from < 0 || from >= providers.length || to < 0 || to >= providers.length || from === to) return;
      const [moved] = providers.splice(from, 1);
      providers.splice(to, 0, moved);
      commit({ ...s, models: fixDefaults({ ...s.models, providers }) });
    },
  };
});

const stopCloudBridge = startCloudModelBridge(cards => {
  cloudCards = cards;
  useSettings.setState(state => ({ settings: runtimeSettings(state.settings) }));
});
if (stopCloudBridge) import.meta.hot?.dispose(stopCloudBridge);

// 仅开发分支加载本机偏好和虚拟服务商；发行版不会打包对应模块。
if (import.meta.env?.DEV) {
  void import("../dev/mockPreferences").then(({ getMockPreferences, getMockProviderCard, subscribeMockPreferences }) => {
    const refresh = () => {
      developerEnabled = getMockPreferences().enabled;
      developerProvider = getMockProviderCard();
      useSettings.setState(s => ({ settings: { ...s.settings, models: { ...s.settings.models } } }));
    };
    refresh();
    const unsubscribe = subscribeMockPreferences(refresh);
    import.meta.hot?.dispose(unsubscribe);
  });
}

/** 服务商卡片兼容入口；只有本地能力快照留在 store 边界。 */
export function flattenCard(p: ProviderCard, role: ModelRole, model?: string): ModelCard | null {
  return flattenModelCard(p, role, model, role === "chat" ? useLocalGguf.getState().models : []);
}

export type ModelSelection = {
  error?: string;
  key?: string;
  providerName?: string;
  modelLabel?: string;
  source: "node" | "default" | "fallback" | "none";
  missing?: string;
  codex?: boolean;
};

/** 界面描述与运行请求共用同一解析；只读取配置，不修补默认或节点值。 */
function selectModel(role: ModelRole, key?: string): { card: ModelCard | null; selection: ModelSelection; error?: string } {
  const { providers, defaults } = useSettings.getState().settings.models;
  // 注入本地 GGUF 虚拟服务商（只在内存，不写盘）
  const all = injectLocalGgufProviders(providers);
  const sel = splitModelKey(key);
  const def = splitModelKey(defaults[role]);
  const wanted = sel.pid ? sel : def;
  if (wanted.pid === MOCK_PROVIDER_ID) {
    const error = !import.meta.env?.DEV ? "测试服务商只在开发版可用，请换一个模型"
      : !developerProvider ? "测试服务商正在准备，请稍候再试"
      : !developerEnabled ? "测试服务商尚未开启，请到设置的开发者卡片打开开关，或换一个模型"
      : !developerProvider.models[role]?.models.length || wanted.model && !developerProvider.models[role]!.models.includes(wanted.model) ? "所选测试模型不可用，请重新选择模型" : undefined;
    if (error) return { card: null, selection: { source: "none", missing: sel.pid ? key : defaults[role], error }, error };
  }
  // 本地 ASR 未就绪时保持拒绝调用，界面也不能误报为回退网络模型。
  if (role === "asr" && wanted.pid === "local-asr") {
    const local = useLocalAsr.getState();
    const error = !local.loaded ? "本地语音识别配置正在加载，请稍候"
      : !local.status?.models.find(m => m.id === wanted.model)?.ready ? "本地 ASR 引擎或模型未就绪，请到设置 → 模型配置修复；录音不会上传" : undefined;
    if (error) return { card: null, selection: { source: "none", missing: sel.pid ? key : defaults[role], error }, error };
  }
  const hasRole = (x: ProviderCard) => !!x.models[role]?.models.length;
  let p: ProviderCard | undefined;
  let model: string | undefined;
  let source: ModelSelection["source"] = "none";
  let missing: string | undefined = key && !sel.pid ? key : undefined;
  if (sel.pid) {
    p = all.find((x) => x.id === sel.pid && hasRole(x));
    model = sel.model;
    source = "node";
    if (!p || (model !== undefined && !p.models[role]!.models.includes(model))) missing = key;
  }
  if (!p) {
    p = all.find((x) => x.id === def.pid && hasRole(x));
    model = def.model;
    source = "default";
    if (!p || (model !== undefined && !p.models[role]!.models.includes(model))) missing ??= defaults[role];
  }
  if (!p) {
    p = all.find(x => !isMockProvider(x) && hasRole(x));
    model = undefined;
    source = "fallback";
  }
  if (p && model !== undefined && !p.models[role]!.models.includes(model)) source = "fallback";
  const card = p ? flattenCard(p, role, model) : null;
  if (!card) return { card: null, selection: { source: "none", ...(missing ? { missing } : {}) } };
  const codex = card.id === "codex-membership";
  const modelLabel = codex ? (role === "chat" ? "Codex 对话" : "Codex 生图")
    : card.id === "local-asr" ? (useLocalAsr.getState().status?.models.find(m => m.id === card.model)?.name ?? card.model) : cloudModelLabel(p!, card.model) ?? card.model;
  return { card, selection: { key: modelKey(card.id, card.model), providerName: card.name, modelLabel, source, ...(missing ? { missing } : {}), ...(codex ? { codex: true } : {}) } };
}

export function describeModelSelection(role: ModelRole, key?: string): ModelSelection {
  return selectModel(role, key).selection;
}

/** 解析节点应使用的模型：节点指定 > 角色默认 > 第一家配了该角色的。 */
export function resolveModelCard(role: ModelRole, key?: string): ModelCard {
  const { card, error } = selectModel(role, key);
  if (error) throw new Error(error);
  if (!card) throw new Error(`还没有可用的${ROLE_LABEL[role]}：请到「设置 → 模型配置」添加服务商并配置模型`);
  return card;
}

/** 配置了某角色模型的全部服务商（供节点模型选择器使用） */
export function providersOfRole(role: ModelRole): ProviderCard[] {
  const providers = useSettings.getState().settings.models.providers;
  // 注入本地 GGUF 虚拟服务商（只在内存，不写盘）
  const all = injectLocalGgufProviders(providers);
  return all.filter((p) => p.models[role]?.models.length);
}

/** 该角色的默认协议（新建槽位时用） */
export function defaultProtocol(role: ModelRole) {
  return PROTOCOLS[role][0].value as ModelCard["protocol"];
}
