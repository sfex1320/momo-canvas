import type { ProxyCoreCfg, ProxyCoreNode } from "./types";
import { nanoid } from "nanoid";

const COMMON = ["type", "name", "server", "port", "udp"];
const FIELDS = {
  hysteria2: [...COMMON, "password", "up", "down", "sni", "alpn", "skip-cert-verify", "fingerprint", "obfs", "obfs-password", "ports"],
  vless: [...COMMON, "uuid", "flow", "tls", "servername", "client-fingerprint", "reality-opts", "network", "skip-cert-verify", "fingerprint"],
};
const text = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

/** 只保留代理条目；顶层配置、脚本及路径不进入内核。错误不回显输入。 */
export function normalizeCoreProxy(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw Error("节点必须是 JSON 对象");
  const raw: Record<string, unknown> = Object.fromEntries(Object.entries(input).map(([k, v]) => [k.split("_").join("-"), v]));
  const kind = raw.type;
  if (kind !== "hysteria2" && kind !== "vless") throw Error("只支持 Hysteria2 或 VLESS 节点");
  if (!text(raw.server) || /[\s/@?#]/.test(raw.server)) throw Error("节点缺少有效的服务器地址");
  if (typeof raw.port !== "number" || !Number.isInteger(raw.port) || raw.port < 1 || raw.port > 65535) throw Error("节点端口须为 1–65535 的整数");
  if (!text(raw[kind === "vless" ? "uuid" : "password"])) throw Error("节点缺少连接凭据");
  if (raw["skip-cert-verify"] !== undefined && typeof raw["skip-cert-verify"] !== "boolean") throw Error("证书校验开关必须是布尔值");
  if (raw["skip-cert-verify"] === true && !text(raw.fingerprint)) throw Error("关闭证书校验时必须提供证书指纹 fingerprint");
  if (raw.tls !== undefined && typeof raw.tls !== "boolean") throw Error("TLS 开关必须是布尔值");
  const reality = raw["reality-opts"];
  if (reality && typeof reality === "object" && !Array.isArray(reality)) {
    raw["reality-opts"] = Object.fromEntries(Object.entries(reality).map(([k,v]) => [k.split("_").join("-"),v]).filter(([k]) => k === "public-key" || k === "short-id"));
  }
  if (kind === "vless" && !text((raw["reality-opts"] as Record<string, unknown> | undefined)?.["public-key"]) && raw.tls !== true) throw Error("VLESS 必须启用 TLS 或提供 Reality public-key");
  // VLESS 的白名单不接受跳过证书校验，避免由不可信导入关闭校验。
  const result = Object.fromEntries(FIELDS[kind].filter(k => raw[k] !== undefined).map(k => [k, raw[k]]));
  result.name = text(raw.name) ? raw.name.trim() : kind === "vless" ? "VLESS 服务器" : "Hysteria2 服务器";
  if (kind === "vless" && result["reality-opts"]) result.tls = true;
  if (kind === "vless") { delete result["skip-cert-verify"]; delete result.fingerprint; }
  return result;
}

function shareProxy(line: string): unknown {
  try {
    const u = new URL(line);
    const q = u.searchParams;
    const p: Record<string, unknown> = { type: u.protocol === "vless:" ? "vless" : "hysteria2", server: u.hostname.replace(/^\[|\]$/g, ""), port: Number(u.port || 443), name: decodeURIComponent(u.hash.slice(1)) || undefined };
    if (p.type === "hysteria2") {
      p.password = decodeURIComponent(u.username + (u.password ? ":" + u.password : ""));
      p.sni = q.get("sni") || undefined;
      p["skip-cert-verify"] = ["1", "true"].includes(q.get("insecure") ?? "");
      p.fingerprint = q.get("pinSHA256") || q.get("fingerprint") || undefined;
    } else {
      p.uuid = decodeURIComponent(u.username); p.tls = ["tls", "reality"].includes(q.get("security") ?? "");
      p.servername = q.get("sni") || undefined; p["client-fingerprint"] = q.get("fp") || undefined;
      p.flow = q.get("flow") || undefined; p.network = q.get("type") || "tcp";
      if (q.get("security") === "reality") {
        if (!q.get("pbk")) throw Error();
        p["reality-opts"] = { "public-key": q.get("pbk"), "short-id": q.get("sid") || "" };
      }
      if (["1", "true"].includes(q.get("insecure") ?? "") || ["1", "true"].includes(q.get("allowInsecure") ?? "")) throw Error();
    }
    return p;
  } catch { throw Error("分享链接格式无效或未提供安全连接参数，请检查地址、端口与证书设置"); }
}

export function parseProxyCoreImport(source: string): ProxyCoreNode[] {
  const s = source.trim();
  if (!s) throw Error("请粘贴节点 JSON 或分享链接");
  let items: unknown[];
  if (/^(hysteria2|hy2|vless):\/\//i.test(s)) {
    items = s.split(/\r?\n/).filter(x => x.trim()).map(line => {
      if (!/^(hysteria2|hy2|vless):\/\//i.test(line.trim())) throw Error("每行须为 Hysteria2 或 VLESS 分享链接");
      return shareProxy(line.trim());
    });
  } else {
    let value: unknown;
    try { value = JSON.parse(s); } catch { throw Error("节点 JSON 格式无效，请检查文件或粘贴内容"); }
    items = Array.isArray(value) ? value : value && typeof value === "object" && "proxies" in value ? (value as { proxies: unknown[] }).proxies : [value];
  }
  if (!Array.isArray(items) || !items.length) throw Error("未找到可导入的服务器节点");
  return items.map(item => {
    const p = normalizeCoreProxy(item);
    return { id: nanoid(12), name: String(p.name), kind: p.type as ProxyCoreNode["kind"], server: String(p.server), port: Number(p.port), secret: JSON.stringify(p) };
  });
}

/** 保留旧数据及 DPAPI 密文；使用时再校验解密后的条目。 */
export function normalizeProxyCore(raw?: ProxyCoreCfg): ProxyCoreCfg {
  const nodes = (Array.isArray(raw?.nodes) ? raw.nodes : []).filter(n => n && typeof n.id === "string" && typeof n.name === "string" && (n.kind === "hysteria2" || n.kind === "vless") && typeof n.server === "string" && Number.isInteger(n.port) && n.port > 0 && n.port <= 65535 && typeof n.secret === "string");
  return { mode: raw?.mode === "on" || raw?.mode === "off" ? raw.mode : "auto", nodes, ...(nodes.some(n => n.id === raw?.primaryId) ? { primaryId: raw!.primaryId } : {}) };
}

export function proxyCoreSecrets(nodes: ProxyCoreNode[]): string[] {
  return nodes.flatMap(n => {
    try { const p = JSON.parse(n.secret); return [p.password, p.uuid, p["obfs-password"]].filter((x): x is string => typeof x === "string" && !!x); } catch { return []; }
  });
}
