/**
 * 统一 fetch：Tauri 环境走 plugin-http（绕过 webview CORS），
 * 浏览器预览退回原生 fetch。
 *
 * 本机/局域网地址在 Tauri 下强制直连：开着 Clash 等系统代理时，Rust 侧 reqwest
 * 默认会把请求交给系统代理，代理节点上并没有你的 127.0.0.1:8188，于是回 502。
 * 浏览器对 localhost 是硬编码绕过代理的，这里给 plugin-http 补上同样的行为——
 * 挂一个"永不命中"的显式代理并把目标主机放进 noProxy：reqwest 见到显式代理就
 * 禁用系统代理，noProxy 又命中目标主机，实际效果 = 直连。
 * 公网请求按服务商出口选择；“跟随全局”继续由 network.directAll 决定。
 */
import { isTauri, errMsg } from "../utils.ts";
import { isWebCloudApp } from "../../platform/env";
import { redactSecrets, sanitizeBody, shouldSkipLog, useRunLog } from "../stores/logStore.ts";
import { useSettings } from "../stores/settingsStore";
import { normalizeProxyEndpoint } from "../proxyEndpoint";
import type { ProviderRoute, ProxyEndpoint, Settings } from "../types";
import type { RemoteDispatchGuard } from './remoteSubmitGuard';
import { serverRouteFor, ensureProxyCore } from "../proxyCore";

let tauriFetch: typeof fetch | null = null;

/** 请求体转日志文本（FormData/二进制不展开） */
function bodyForLog(body: BodyInit | null | undefined): string | undefined {
  if (body == null) return undefined;
  if (typeof body === "string") return sanitizeBody(body);
  if (body instanceof FormData) {
    const parts: string[] = [];
    body.forEach((v, k) => parts.push(v instanceof Blob ? `${k}=<二进制 ${v.size} 字节>` : `${k}=${sanitizeBody(String(v))}`));
    return `FormData: ${parts.join(" · ")}`;
  }
  return "<二进制请求体>";
}

/** 异步读响应体副本进日志（流式/超大响应只记录说明，不消费正文） */
async function respForLog(resp: Response): Promise<string | undefined> {
  try {
    const ct = resp.headers.get("content-type") ?? "";
    if (/event-stream/.test(ct)) return "(流式响应 SSE)";
    const len = Number(resp.headers.get("content-length") ?? 0);
    if (len > 3_000_000) return `(响应约 ${(len / 1024 / 1024).toFixed(1)} MB，未记录正文)`;
    if (!/json|text|xml/.test(ct) && ct) return `(${ct}${len ? ` · ${len} 字节` : ""})`;
    return sanitizeBody(await resp.clone().text());
  } catch {
    return undefined;
  }
}

/** 上报一次请求到运行日志（失败也绝不影响业务请求本身） */
function report(
  input: string | URL,
  init: RequestInit | undefined,
  started: number,
  resp: Response | null,
  err?: unknown,
  metadataOnly = false,
  route?: string,
) {
  try {
    const rawUrl = String(input);
    if (shouldSkipLog(rawUrl)) return;
    // Gemini 等协议把 key 放 query：日志里的 url 必须先脱敏
    const url = redactSecrets(rawUrl.slice(0,8192));
    const entry = {
      ts: Date.now(),
      method: (init?.method ?? "GET").toUpperCase(),
      url,
      status: resp?.status,
      ok: resp?.ok,
      durMs: Math.round(performance.now() - started),
      route,
      reqBody: metadataOnly ? undefined : bodyForLog(init?.body),
      error: err ? (metadataOnly ? "请求失败（仅记录元数据）" : errMsg(err)) : undefined,
    };
    if (resp && !metadataOnly) {
      void respForLog(resp).then((respBody) => useRunLog.getState().push({ ...entry, respBody }));
    } else {
      useRunLog.getState().push(entry);
    }
  } catch {
    /* 日志失败不影响请求 */
  }
}

/** 本机/局域网主机 → 返回主机名（作 noProxy 用）；公网主机 → null（照常走系统代理） */
export function privateHost(input: string | URL): string | null {
  try {
    const host = new URL(String(input)).hostname.replace(/^\[|\]$/g, "");
    if (host.includes(":")) return host === "::1" || /^(fe80:|f[cd])/i.test(host) ? host : null; // IPv6 只认环回/链路本地/ULA
    if (host === "localhost" || host.endsWith(".local") || !host.includes(".")) return host; // 单段主机名 = 内网机器名
    if (/^(127|10|0)\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return host;
    const m = host.match(/^172\.(\d+)\./);
    if (m && +m[1] >= 16 && +m[1] <= 31) return host;
    return null;
  } catch {
    return null;
  }
}

type RouteOptions = { providerId?: string; /** 网络页仅用此字段测试指定节点。 */ proxyId?: string; coreTest?: string; settings?: Settings };
export type ResolvedRoute = { kind: "private-direct" | "direct" | "system" | "proxy" | "server"; proxy?: ProxyEndpoint; label: string; providerName?: string; error?: string };
const warnedRouteHosts = new Set<string>();
const hostname = (url: string | URL) => { try { return new URL(String(url)).hostname; } catch { return ""; } };

/** 不发送请求、不修补配置；可传配置快照单独解析。 */
export function resolveRoute(url: string | URL, opts?: RouteOptions): ResolvedRoute {
  if (privateHost(url)) return { kind: "private-direct", label: "直连" };
  if (opts?.coreTest) return { kind: "server", label: "服务器·内置代理测试" };
  const settings = opts?.settings ?? useSettings.getState().settings;
  let route: ProviderRoute = { mode: "inherit" };
  let providerName: string | undefined;
  if (opts?.providerId) {
    const provider = settings.models.providers.find(p => p.id === opts.providerId);
    route = provider?.route ?? route;
    providerName = provider?.name;
  } else if (opts?.proxyId) {
    route = { mode: "proxy", proxyId: opts.proxyId };
  } else {
    const host = hostname(url);
    const matches = host ? settings.models.providers.filter(p => hostname(p.baseUrl) === host) : [];
    const signature = (r?: ProviderRoute) => r?.mode === "proxy" ? `proxy:${r.proxyId ?? ""}` : r?.mode ?? "inherit";
    if (matches.length && matches.every(p => signature(p.route) === signature(matches[0].route))) {
      route = matches[0].route ?? route;
      providerName = matches.map(p => p.name).join("、");
    } else if (matches.length && !warnedRouteHosts.has(host)) {
      warnedRouteHosts.add(host);
      console.warn(`主机 ${host} 对应多个服务商且网络设置冲突，本次跟随全局；建议调用方显式传 providerId。`);
    }
  }
  const kind = route.mode === "inherit" ? (settings.network.directAll ? "direct" : "system") : route.mode;
  if (kind === "server") return { kind, label: "服务器", providerName };
  if (kind !== "proxy") return { kind, label: kind === "direct" ? "直连" : "系统代理", providerName };
  const saved = settings.network.proxies?.find(p => p.id === route.proxyId);
  const proxy = saved ? normalizeProxyEndpoint(saved) : null;
  if (!proxy) return { kind, label: "转发:节点不可用", providerName, error: `服务商「${providerName ?? "当前请求"}」设置的转发节点${saved ? "地址非法" : "已不存在"}，请在 设置 → 网络 重新选择；不会自动改为直连` };
  return { kind, proxy, label: `转发:${proxy.name}`, providerName };
}

/** 网络库错误可能回显代理 URL 或认证，先脱敏再展示/写日志。 */
function proxyErrorText(error: unknown, proxy: ProxyEndpoint): string {
  let text = errMsg(error).replace(/https?:\/\/[^\s/]*@/gi, "https://<已隐藏>@");
  for (const secret of [proxy.username, proxy.password]) {
    if (!secret) continue;
    for (const value of new Set([secret, encodeURIComponent(secret)])) text = text.split(value).join("<已隐藏>");
  }
  return redactSecrets(text);
}

/* ---------------- 死代理检测 ----------------
   公网请求网络层秒败最常见的原因：VPN/Clash 已退出，但 Windows 系统代理还开着，
   指向无人监听的本地端口 —— reqwest 跟随系统代理把请求全送进死端口，表现为
   「换哪个中转站都报错」。这里在失败现场自动排查并给出可操作提示。 */

let deadProxyCache: { at: number; hint: string | null } | null = null;

/** 本地代理地址判定（127.x / 局域网 / localhost）；远端代理挂了另有原因，不在本提示范围 */
function isLocalProxyHost(host: string): boolean {
  return (
    host === "localhost" ||
    host === "::1" ||
    /^(127|10|0)\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  );
}

/** 排测一次系统代理是否为「开启且指向死端口」；30 秒内共用一次结果（多请求并发失败时不重复探测） */
async function detectDeadProxy(): Promise<string | null> {
  if (deadProxyCache && Date.now() - deadProxyCache.at < 30_000) return deadProxyCache.hint;
  const hint = await probeDeadProxy();
  deadProxyCache = { at: Date.now(), hint };
  return hint;
}

async function probeDeadProxy(): Promise<string | null> {
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const p = await invoke<{ enabled: boolean; server: string | null }>("get_system_proxy");
    if (!p?.enabled || !p.server) return null;
    // 代理地址形如 host:port（可带协议前缀，也可能只有 host 无端口——无端口不诊断）
    const m = p.server.replace(/^\w+:\/\//, "").match(/^\[?([^\]]+?)\]?:(\d+)$/);
    if (!m) return null;
    const [, proxyHost, port] = m;
    if (!isLocalProxyHost(proxyHost)) return null;
    // 探测代理端口是否真有程序监听：活着会返回任意 HTTP 响应（400/404 都算活），死了直接连接被拒。
    // 探测请求强制直连（noProxy=代理主机），不依赖系统代理自身状态；直接走 tauriFetch 不进运行日志。
    try {
      const urlHost = proxyHost.includes(":") ? `[${proxyHost}]` : proxyHost; // IPv6 要包方括号
      const bypass = { proxy: { all: { url: "http://127.0.0.1:1", noProxy: proxyHost } } };
      await tauriFetch?.(`http://${urlHost}:${port}/`, { signal: AbortSignal.timeout(2000), ...bypass } as RequestInit);
    } catch {
      return (
        `检测到 Windows 系统代理仍指向 ${proxyHost}:${port}，但没有程序在监听（VPN/代理没开？）。` +
        `请开启 VPN，或在 Windows 设置 → 网络和 Internet → 代理 中关闭「使用代理服务器」后重试；` +
        `服务商支持直连时，也可在服务商的「网络」中选择「直连」。`
      );
    }
    return null;
  } catch {
    return null; // 检测自身失败不打扰原始错误
  }
}

/** 默认单请求超时（毫秒）：没有这层兜底时，一条挂起的连接（跨境代理/服务端不回包）
 *  会让 await 永久悬挂——生成节点于是永远停在「生成中」，轮询循环里的截止时间也只在请求间隙才检查得到 */
const DEFAULT_TIMEOUT_MS = 90_000;

/**
 * 统一 fetch（带默认超时）。
 * @param opts.timeoutMs 单请求超时；null = 不限时（大文件下载等调用方自行控制），默认 90 秒。
 *   超时抛出中文 Error（不含「取消/abort」字样，不会被当成用户主动停止；会被判定为瞬时错误可重试）。
 */
export async function xfetch(
  input: string | URL,
  init?: RequestInit,
  opts?: RouteOptions & { timeoutMs?: number | null; dispatchGuard?:RemoteDispatchGuard; /** 敏感本机观察只记状态/耗时，不读取或克隆正文。 */ metadataOnly?: boolean; /** 仅媒体GET/HEAD显式保留非Latin-1响应头原字节。 */ byteSafeResponseHeaders?: boolean },
): Promise<Response> {
  const started = performance.now();
  const gateway = isWebCloudApp ? await import("../../platform/aiGateway") : undefined;
  const cloud = gateway?.resolveCloudRequest(input, init);
  let route: ResolvedRoute = cloud ? { kind: "direct", label: "云端工作区" } : resolveRoute(input, opts);
  const serverRoute = route.kind === "server";
  const timeoutMs = opts?.timeoutMs === null ? null : (opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  let timedOut = false;
  let requestStarted = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let signal = init?.signal;
  if (timeoutMs != null) {
    const ctrl = new AbortController();
    const userSignal = init?.signal;
    const forward = () => ctrl.abort(userSignal?.reason);
    if (userSignal) {
      if (userSignal.aborted) ctrl.abort(userSignal.reason);
      else userSignal.addEventListener("abort", forward, { once: true });
    }
    timer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, timeoutMs);
    signal = ctrl.signal;
  }
  const dispatch=()=>{signal?.throwIfAborted();if(timeoutMs!=null&&performance.now()-started>=timeoutMs){timedOut=true;throw Error('远程本镜提交前原请求等待已到期');}opts!.dispatchGuard!.assertDispatch();opts!.dispatchGuard!.onDispatch();};
  try {
    if (gateway && cloud) {
      if (opts?.dispatchGuard) { await opts.dispatchGuard.beforeDispatch(); dispatch(); }
      signal?.throwIfAborted();
      return await gateway.fetchCloudRequest(cloud, signal);
    }
    if (route.error) throw new Error(route.error);
    signal?.throwIfAborted();
    if (serverRoute) route = { ...route, ...await (opts?.coreTest ? ensureProxyCore(opts.coreTest) : serverRouteFor()) };
    signal?.throwIfAborted();
    if (!isTauri && route.kind === "proxy") throw new Error("浏览器预览无法使用服务器转发，请在桌面版运行");
    let resp: Response;
    const merged = { ...init, signal } as RequestInit;
    if (isTauri) {
      // plugin-http不把Request.redirect序列化到Rust；仅本次敏感禁跳转请求补原生限制。
      if (opts?.metadataOnly && init?.redirect === "error") Object.assign(merged, { maxRedirections: 0 });
      if (!tauriFetch) {
        const mod = await import("@tauri-apps/plugin-http");
        tauriFetch = mod.fetch as unknown as typeof fetch;
      }
      const selectedFetch=opts?.byteSafeResponseHeaders?(await import("./tauriMediaFetch")).tauriMediaFetch:tauriFetch;
      if(opts?.dispatchGuard){await opts.dispatchGuard.beforeDispatch();dispatch();}
      requestStarted = true;
      const host = privateHost(input);
      if (route.kind === "private-direct") {
        // ① 摘掉 Origin：ComfyUI 等本地服务默认开 DNS-rebinding 防护，见到与 Host 不一致的
        //    Origin 直接 403；插件会强塞 webview 的 Origin，传空串是官方留的"显式移除"口子
        //    （需 Cargo.toml 里给 tauri-plugin-http 开 unsafe-headers 特性）。
        // ② 显式代理 + noProxy 命中目标 = 强制直连，防止系统/环境变量代理截胡本机地址。
        const headers = new Headers(init?.headers);
        headers.set("Origin", "");
        const bypass = { proxy: { all: { url: "http://127.0.0.1:1", noProxy: host } } };
        resp = await selectedFetch(input as string, { ...merged, headers, ...bypass } as RequestInit);
      } else if (route.kind === "direct") {
        // 「公网请求强制直连」：同一手法套到公网地址，防系统代理残留把请求送进死端口
        const pubHost = new URL(String(input)).hostname;
        const bypass = { proxy: { all: { url: "http://127.0.0.1:1", noProxy: pubHost } } };
        resp = await selectedFetch(input as string, { ...merged, ...bypass } as RequestInit);
      } else if (route.kind === "proxy") {
        const p = route.proxy!;
        const proxy = { all: { url: p.url, ...(p.username ? { basicAuth: { username: p.username, password: p.password ?? "" } } : {}) } };
        resp = await selectedFetch(input as string, { ...merged, proxy } as RequestInit);
      } else {
        resp = await selectedFetch(input as string, merged);
      }
    } else {
      if(opts?.dispatchGuard){await opts.dispatchGuard.beforeDispatch();dispatch();}
      resp = await fetch(input, merged);
    }
    report(input, init, started, resp, undefined, opts?.metadataOnly, route.label);
    return resp;
  } catch (e) {
    if (cloud) {
      if (timedOut) throw new Error("云端请求超时，请稍后查看任务状态。");
      throw e;
    }
    // 超时要抛中文错误：裸的 AbortError 会被上层当成「用户主动停止」静默恢复待机，节点永远查不到病因
    if (timedOut) e = new Error(`请求超时（达到本机 ${Math.round(timeoutMs! / 1000)} 秒等待上限，尚未收到响应头）：${redactSecrets(String(input)).slice(0, 120)}。服务端可能仍在处理，请先检查任务状态`);
    // 保留主动取消的 AbortError，避免把停止操作当作可重试的网络失败。
    if (isTauri && route.proxy && requestStarted) {
      const reason = proxyErrorText(e, route.proxy);
      if (init?.signal?.aborted && !timedOut) {
        e = new DOMException(reason, "AbortError");
      } else {
        const address = new URL(route.proxy.url);
        const hostPort = `${address.hostname}:${address.port || (address.protocol === "https:" ? "443" : "80")}`;
        e = new Error(serverRoute ? `经内置代理（我的服务器）请求失败：${reason}。不会自动改为直连或换服务商。` : `经转发节点「${route.proxy.name}」(${hostPort}) 请求失败：${reason}。不会自动改为直连或换服务商。`);
      }
    }
    if (serverRoute && !requestStarted && !(e instanceof DOMException && e.name === "AbortError")) e = new Error(`经内置代理（我的服务器）请求失败：${redactSecrets(errMsg(e))}。不会自动改为直连或换服务商。`);
    if (serverRoute && requestStarted && !route.proxy && !(init?.signal?.aborted && !timedOut)) e = new Error(`经系统/Clash（我的服务器）请求失败：${redactSecrets(errMsg(e))}。不会自动改为直连或换服务商。`);
    report(input, init, started, null, e, opts?.metadataOnly, route.label);
    if (timedOut) throw e;
    if(opts?.dispatchGuard)throw e;
    // 公网请求网络层失败：排查「系统代理指向死端口」这一最常见的全站秒败场景，给出可操作提示
    if (isTauri && route.kind === "system") {
      const hint = await detectDeadProxy();
      if (hint && e instanceof Error) {
        const wrapped = new Error(`${e.message}\n\n⚠ ${hint}`);
        wrapped.stack = e.stack;
        throw wrapped;
      }
    }
    throw e;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** 去尾斜杠 */
export function trimBase(url: string) {
  return url.replace(/\/+$/, "");
}

export async function readErrorBody(resp: Response): Promise<string> {
  try {
    const t = await resp.text();
    return t.slice(0, 400);
  } catch {
    return "";
  }
}

/** 413（请求体过大）中文化：图生图参考图（multipart）/视频首帧（JSON base64）最易触发网关体积限制 */
export function bodyTooLargeHint(detail = ""): string {
  return (
    `请求被网关拒绝（413 请求体过大）${detail ? `：${detail}` : ""}，超过了中转站网关的体积上限（nginx 默认仅 1MB）。` +
    `自建中转站可在 nginx 配置调大 client_max_body_size；或换用更小的图片后重试。`
  );
}
