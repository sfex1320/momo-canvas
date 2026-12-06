import defaults from "../../config/mirrors.default.json";

export type MirrorKind = keyof typeof defaults.groups;
export const mirrorDownloadPolicy = defaults.downloadPolicy;
export type CustomMirror = {
  kind: MirrorKind;
  id: string;
  name: string;
  priority: number;
  url?: string;
  prefix?: string;
};

export type MirrorUserConfig = {
  nasMirrorUrl?: string;
  disabledIds?: string[];
  priorities?: Record<string, number>;
  customSources?: CustomMirror[];
};

type MirrorCandidate = { id: string; name: string; url: string; region: "nas" | "cn" | "global" };

function httpUrl(value: unknown): URL | undefined {
  if (typeof value !== "string") return;
  try {
    const url = new URL(value.trim());
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return;
    url.pathname = url.pathname.replace(/\/{2,}/g, "/").replace(/\/$/, "") || "/";
    url.hash = "";
    return url;
  } catch {
    return undefined;
  }
}

function baseUrl(value: unknown): string | undefined {
  const url = httpUrl(value);
  if (url && !url.search) return url.href.replace(/\/$/, "");
}

export function normalizeMirrorConfig(raw?: Partial<MirrorUserConfig>): MirrorUserConfig {
  const disabledIds = Array.isArray(raw?.disabledIds)
    ? [...new Set(raw.disabledIds.filter(id => typeof id === "string" && id.trim()).map(id => id.trim()))] : [];
  const priorities = Object.fromEntries(Object.entries(raw?.priorities ?? {}).filter(([, value]) => Number.isFinite(value)));
  const customSources: CustomMirror[] = [];
  const ids = new Set<string>();
  for (const source of Array.isArray(raw?.customSources) ? raw.customSources : []) {
    if (!source || !Object.prototype.hasOwnProperty.call(defaults.groups, source.kind)
      || typeof source.id !== "string" || typeof source.name !== "string") continue;
    const id = source.id.trim();
    const name = source.name.trim();
    if (!id || !name || id === "nas" || id === "official" || ids.has(id)
      || defaults.groups[source.kind].some(row => row.id === id)) continue;
    const url = baseUrl(source.url);
    const prefix = baseUrl(source.prefix);
    if (!url && !prefix) continue;
    ids.add(id);
    customSources.push({ kind: source.kind, id, name, priority: Number.isFinite(source.priority) ? source.priority : 50, url, prefix });
  }
  return { nasMirrorUrl: baseUrl(raw?.nasMirrorUrl), disabledIds, priorities, customSources };
}

export function resetMirrorConfig(): MirrorUserConfig {
  return normalizeMirrorConfig();
}

export async function loadMirrorConfig(): Promise<MirrorUserConfig> {
  const { loadJSON } = await import("./persist");
  return normalizeMirrorConfig((await loadJSON<MirrorUserConfig>("mirror-config.json", "v1")) ?? undefined);
}

export async function saveMirrorConfig(config: MirrorUserConfig): Promise<void> {
  const { saveJSON } = await import("./persist");
  await saveJSON("mirror-config.json", "v1", normalizeMirrorConfig(config), { throwOnError: true });
}

function nasPath(value?: string): string | undefined {
  if (!value || /[\\?#:]/.test(value) || value.startsWith("//")) return;
  const segments = value.split("/").filter(Boolean);
  try {
    if (!segments.length || segments.some(segment => {
      const decoded = decodeURIComponent(segment);
      return decoded === "." || decoded === ".." || /[\\/%\x00-\x1f]/.test(decoded);
    })) return;
    return segments.map(segment => encodeURIComponent(decodeURIComponent(segment))).join("/");
  } catch {
    return undefined;
  }
}

export function resolveMirrorUrls(
  originalUrl: string,
  kind: MirrorKind,
  cfg?: MirrorUserConfig,
  options?: { nasRelativePath?: string; isWebMode?: boolean },
): MirrorCandidate[] {
  const original = httpUrl(originalUrl);
  if (!original) return [];
  const config = normalizeMirrorConfig(cfg);
  const group = defaults.groups[kind];
  const official = group.find(row => row.region === "global")!;
  const officialBase = "url" in official ? official.url : undefined;
  let suffix = original.pathname === "/" ? "" : original.pathname;
  // 软件包索引包含固定路径，替换时保留索引下的相对路径。
  for (const row of group) {
    if (!("url" in row)) continue;
    const base = new URL(row.url);
    if (base.origin !== original.origin || base.pathname === "/") continue;
    if (suffix === base.pathname || suffix.startsWith(base.pathname + "/")) {
      suffix = suffix.slice(base.pathname.length);
      break;
    }
  }

  const officialUrl = officialBase ? officialBase + suffix + original.search : original.href;
  const candidates: MirrorCandidate[] = [];
  const path = nasPath(options?.nasRelativePath);
  const nas = config.nasMirrorUrl ?? (options?.isWebMode && defaults.nasMirror.enabledByDefaultInWeb
    ? defaults.nasMirror.baseUrlPath : undefined);
  if (nas && path && !config.disabledIds?.includes("nas")) {
    candidates.push({ id: "nas", name: "NAS 优先镜像", url: nas + "/" + path, region: "nas" });
  }

  const domestic = [
    ...group.filter(row => row.region === "cn"),
    ...(config.customSources ?? []).filter(row => row.kind === kind),
  ].filter(row => !config.disabledIds?.includes(row.id));
  const priority = (row: { id: string; priority: number }) =>
    (Object.prototype.hasOwnProperty.call(config.priorities, row.id) ? config.priorities?.[row.id] : undefined) ?? row.priority;
  domestic.sort((a, b) => priority(a) - priority(b));
  for (const row of domestic) {
    let url = "prefix" in row && row.prefix
      ? row.prefix.replace(/\/$/, "") + "/" + officialUrl
      : "url" in row && row.url ? row.url + suffix + original.search : undefined;
    if (kind === "huggingface" && row.id === "modelscope") {
      const file = suffix.match(/^\/([^/]+\/[^/]+)\/resolve\/([^/]+)\/(.+)$/);
      url = file && "url" in row
        ? row.url + "/models/" + file[1] + "/resolve/" + (file[2] === "main" ? "master" : file[2]) + "/" + file[3] + original.search
        : undefined;
    }
    if (url) candidates.push({ id: row.id, name: row.name, url, region: "cn" });
  }
  // 官方兜底始终保留在末尾，同地址的自定义项不提前占用兜底。
  candidates.push({ id: official.id, name: official.name, url: officialUrl, region: "global" });
  const key = (url: string) => url.replace(/\/(?=\?|$)/, "");
  const seen = new Set<string>();
  return candidates.filter(row => {
    const address = key(row.url);
    if (seen.has(address) || (row.region !== "global" && address === key(officialUrl))) return false;
    seen.add(address);
    return true;
  });
}
