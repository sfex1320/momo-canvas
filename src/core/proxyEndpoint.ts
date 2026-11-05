import type { ProxyEndpoint } from "./types";

/** 仅接受 HTTP(S) 代理；URL 内的认证拆入独立字段，避免导出或提示泄露。 */
export function normalizeProxyEndpoint(p: ProxyEndpoint): ProxyEndpoint | null {
  try {
    if (!p || typeof p.url !== "string" || !/^https?:\/\//i.test(p.url.trim())) return null;
    const url = new URL(p.url.trim());
    if (!url.hostname || (url.pathname !== "/" && url.pathname !== "") || url.search || url.hash) return null;
    return {
      id: String(p.id ?? "").trim(), name: String(p.name ?? "").trim() || "未命名节点", url: url.origin,
      username: typeof p.username === "string" && p.username ? p.username : decodeURIComponent(url.username) || undefined,
      password: typeof p.password === "string" && p.password ? p.password : decodeURIComponent(url.password) || undefined,
    };
  } catch { return null; }
}
