import { useCloudSession } from "./cloudSession";
import { isWebCloudApp } from "./env";
import type { ModelsCfg, ProviderCard } from "../core/types";
import { modelKey } from "../core/modelKeys";

const roles = ["chat", "image", "video", "audio"] as const;
type Role = typeof roles[number];
type CloudCard = ProviderCard & {
  protocol: "openai";
  enabled: true;
  labels: Record<string, string>;
};

function roleOf(category?: string) {
  return roles.find(role => role === category);
}

export function isCloudProvider(id?: string) {
  return id === "momo-managed" || !!id?.startsWith("momo-user::");
}

function card(id: string, name: string, channel: "managed" | "user"): CloudCard {
  return { id, name, protocol: "openai", enabled: true, apiKey: "", baseUrl: "/api/ai/" + channel + "/invoke",
    models: {}, labels: Object.create(null) };
}

function addModel(provider: CloudCard, role: Role, id: string, label: string) {
  const slot = provider.models[role] ??= { protocol: "openai", models: [] };
  if (!slot.models.includes(id)) slot.models.push(id);
  provider.labels[id] = label;
}

function catalog(session: ReturnType<typeof useCloudSession.getState>): CloudCard[] {
  if (!session.authenticated) return [];
  const managed = card("momo-managed", "平台模型", "managed");
  for (const model of session.managedModels) {
    const role = roleOf(model.category);
    if (role) addModel(managed, role, model.id, model.displayName);
  }
  const providers = Object.keys(managed.models).length ? [managed] : [];
  for (const entry of session.userProviders) {
    const role = roleOf(entry.category ?? "chat");
    if (!role) continue;
    const id = entry.id.replace(/^user::/, "");
    const provider = card("momo-user::" + id, entry.displayName, "user");
    const prefix = "user::" + id + "::";
    for (const model of entry.models) {
      const upstream = model.startsWith(prefix) ? model.slice(prefix.length) : model;
      if (upstream && !upstream.includes("::")) addModel(provider, role, prefix + upstream, upstream);
    }
    if (provider.models[role]) providers.push(provider);
  }
  return providers;
}

// 目录完全来自会话快照。启动、变更与退出均同步生效，不触发网络请求。
export function startCloudModelBridge(onCatalog: (cards: CloudCard[]) => void) {
  if (!isWebCloudApp || import.meta.env?.VITE_APP_MODE !== "web") return;
  onCatalog(catalog(useCloudSession.getState()));
  return useCloudSession.subscribe((s, prev) => {
    if (s.authenticated !== prev.authenticated || s.managedModels !== prev.managedModels || s.userProviders !== prev.userProviders)
      onCatalog(catalog(s));
  });
}

export function withCloudCatalog(models: ModelsCfg, cards: readonly CloudCard[], adopt = true): ModelsCfg {
  const providers = [...models.providers.filter(p => !isCloudProvider(p.id)), ...cards];
  const managed = cards.find(p => p.id === "momo-managed");
  function clean(selections: ModelsCfg["defaults"], fill: boolean) {
    const result = { ...selections };
    for (const role of roles) {
      const key = result[role];
      if (key && (key.startsWith("momo-managed::") || isCloudProvider(key)) &&
          !cards.some(p => p.models[role]?.models.some(m => modelKey(p.id, m) === key))) delete result[role];
      const first = managed?.models[role]?.models[0];
      if (fill && !result[role] && first) result[role] = modelKey(managed!.id, first);
    }
    return result;
  }
  return { ...models, providers, defaults: clean(models.defaults, adopt),
    ...(models.restoreDefaults && { restoreDefaults: clean(models.restoreDefaults, false) }) };
}

export function cloudModelLabel(provider: ProviderCard, model: string) {
  return isCloudProvider(provider.id) ? (provider as CloudCard).labels?.[model] : undefined;
}
