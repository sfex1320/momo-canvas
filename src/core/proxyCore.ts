import { create } from "zustand";
import { useSettings } from "./stores/settingsStore";
import { isTauri, errMsg } from "./utils";
import { normalizeCoreProxy, proxyCoreSecrets } from "./proxyCoreImport";
import type { ProxyEndpoint } from "./types";
export { parseProxyCoreImport } from "./proxyCoreImport";

export type ProxyEnv = { fake_ip: boolean; system_proxy: { enabled: boolean; server?: string }; proxy_apps: string[] };
type CoreStatus = { running: boolean; port?: number; pid?: number; binary_found: boolean; last_error?: string };
type CoreStarted = { port: number; username: string; password: string };
type ServerRoute = { kind: "proxy"; proxy: ProxyEndpoint; label: string } | { kind: "system"; label: string };
export const useProxyCore = create<{ status: CoreStatus | null; reason: string; lastError: string; env: ProxyEnv | null }>(() => ({ status: null, reason: "未启动：还没有服务商选择走服务器", lastError: "", env: null }));
let environment: { at: number; value: ProxyEnv } | null = null;
let detection: Promise<ProxyEnv> | null = null;
let generation = 0;
export function invalidateProxyEnvironment() { environment = null; detection = null; generation++; }
if (typeof window !== "undefined") window.addEventListener("focus", invalidateProxyEnvironment);
const invoke = async <T,>(cmd: string, args?: Record<string, unknown>) => (await import("@tauri-apps/api/core")).invoke<T>(cmd, args);
function redactCoreError(text: string): string {
  for (const secret of proxyCoreSecrets(useSettings.getState().settings.network.core?.nodes ?? []).sort((a,b) => b.length - a.length)) {
    for (const value of new Set([secret, encodeURIComponent(secret), JSON.stringify(secret).slice(1,-1)])) text = text.split(value).join("<已隐藏>");
  }
  return text;
}

export async function detectProxyEnvironment(): Promise<ProxyEnv> {
  if (!isTauri) throw Error("浏览器预览无法检测系统代理");
  if (environment && Date.now() - environment.at < 30_000) return environment.value;
  if (!detection) {
    const version = generation;
    const pending = invoke<ProxyEnv>("proxy_env_detect").then(value => {
      if (version === generation) { environment = { at: Date.now(), value }; useProxyCore.setState({ env: value }); }
      return value;
    }).finally(() => { if (detection === pending) detection = null; });
    detection = pending;
  }
  return detection;
}

export async function refreshProxyCoreStatus() {
  if (!isTauri) return;
  try {
    const status = await invoke<CoreStatus>("proxy_core_status");
    const s = useSettings.getState().settings;
    const core = s.network.core;
    const reason = status.running ? `运行中 · 主节点 ${core?.nodes.find(n => n.id === core.primaryId)?.name ?? core?.nodes[0]?.name ?? "我的服务器"}` : s.models.providers.some(p => p.route?.mode === "server") ? "未启动：等待走服务器的请求" : "未启动：还没有服务商选择走服务器";
    useProxyCore.setState({ status, reason, lastError: status.last_error ? redactCoreError(status.last_error) : "" });
  }
  catch { useProxyCore.setState({ lastError: "无法读取内置代理状态" }); }
}
export async function stopProxyCore() {
  if (isTauri) await invoke("proxy_core_stop");
  useProxyCore.setState({ status: null, lastError: "", reason: "未启动：等待走服务器的请求" });
}

/** 仅显式测试会越过自动模式；常规请求始终先作环境判定。 */
export async function ensureProxyCore(testNodeId?: string): Promise<Extract<ServerRoute, { kind: "proxy" }>> {
  if (!isTauri) throw Error("浏览器预览无法使用内置代理");
  const core = useSettings.getState().settings.network.core;
  if (!core?.nodes.length) throw Error("内置代理还没有服务器节点，请在 设置 → 网络 导入");
  try {
    const selected = testNodeId ? core.nodes.filter(n => n.id === testNodeId) : core.nodes;
    if (!selected.length) throw Error("服务器节点已不存在，请重新选择");
    const nodes = selected.map(n => {
      let proxy: unknown;
      try { proxy = JSON.parse(n.secret); } catch { throw Error("服务器节点凭据不可用，请重新导入节点"); }
      return { id: n.id, name: n.name, proxy: normalizeCoreProxy(proxy) };
    });
    const result = await invoke<CoreStarted>("proxy_core_start", { nodes, primaryId: core.primaryId ?? null });
    useProxyCore.setState({ status: { running: true, binary_found: true, port: result.port }, reason: `运行中 · 主节点 ${selected.find(n => n.id === core.primaryId)?.name ?? selected[0].name}`, lastError: "" });
    return { kind: "proxy", proxy: { id: "momo-core", name: "我的服务器", url: `http://127.0.0.1:${result.port}`, username: result.username, password: result.password }, label: "服务器·内置代理" };
  } catch (error) {
    const message = redactCoreError(errMsg(error));
    useProxyCore.setState({ lastError: message, reason: `出错：${message}` });
    throw Error(message);
  }
}

export async function serverRouteFor(): Promise<ServerRoute> {
  const mode = useSettings.getState().settings.network.core?.mode ?? "auto";
  try {
    if (mode === "off") {
      if (isTauri) await stopProxyCore();
      useProxyCore.setState({ reason: "关闭：走服务器的请求交给系统/Clash", lastError: "" });
      return { kind: "system", label: "服务器·经系统/Clash" };
    }
    if (!isTauri) throw Error("浏览器预览无法使用内置代理");
    if (mode === "auto") {
      const env = await detectProxyEnvironment();
      if (env.fake_ip || env.system_proxy.enabled) {
        // 启动后的环境切换也立即停掉内核，避免被 TUN 二次接管。
        await stopProxyCore();
        useProxyCore.setState({ reason: "自动：检测到 Clash 接管，走服务器的请求交给 Clash", lastError: "" });
        return { kind: "system", label: "服务器·Clash 已接管" };
      }
    }
    return await ensureProxyCore();
  } catch (error) {
    const message = redactCoreError(errMsg(error));
    useProxyCore.setState({ lastError: message, reason: `出错：${message}` });
    throw Error(message);
  }
}

/** 设置页只检测，不为展示状态启动内核。 */
export async function inspectProxyCore() {
  await refreshProxyCoreStatus();
  const mode = useSettings.getState().settings.network.core?.mode ?? "auto";
  if (mode === "off") { await stopProxyCore(); useProxyCore.setState({ reason: "关闭：走服务器的请求交给系统/Clash" }); return; }
  if (mode === "auto" && isTauri) {
    try {
      const env = await detectProxyEnvironment();
      if (env.fake_ip || env.system_proxy.enabled) { await stopProxyCore(); useProxyCore.setState({ reason: "自动：检测到 Clash 接管，走服务器的请求交给 Clash" }); }
    } catch { useProxyCore.setState({ lastError: "无法检测代理环境，请重试" }); }
  }
}
