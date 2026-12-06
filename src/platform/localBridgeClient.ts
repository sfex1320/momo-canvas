import { cloudApiBaseUrl, isWebCloudApp } from "./env";
import { requireCloudSpace } from "./cloudSession";

const BRIDGE = "http://127.0.0.1:14310";
const TOKEN_KEY = "momo.localBridge.token";

function requireWeb() {
  if (!isWebCloudApp) throw new Error("本机算力桥仅供线上版使用。");
}

function pairedHeaders() {
  requireWeb();
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) throw new Error("请先输入本机算力引擎显示的六位配对码。");
  return { Authorization: `Bearer ${token}` };
}

function checkBridge(response: Response) {
  if (response.status === 401 || response.status === 403) throw new Error("本机算力引擎未授权，请重新配对。");
  if (!response.ok) throw new Error("本机算力引擎请求失败，请检查托盘引擎状态。");
}

export function getLocalBridgeDownloadUrl() {
  return cloudApiBaseUrl() + "/api/mirrors/local-bridge/momo-local-bridge.exe";
}

export function unpairLocalBridge() {
  localStorage.removeItem(TOKEN_KEY);
}

export async function getLocalBridgeHealthDetail(): Promise<{ version: string; capabilities: string[]; paired: boolean }> {
  requireWeb();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const response = await fetch(BRIDGE + "/api/health", { signal: controller.signal, redirect: "error", credentials: "omit", cache: "no-store" });
    checkBridge(response);
    const health = await response.json();
    return {
      version: String(health.version ?? ""),
      capabilities: Array.isArray(health.capabilities) ? health.capabilities.filter((v: unknown) => typeof v === "string") : [],
      paired: health.paired === true && !!localStorage.getItem(TOKEN_KEY),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function getLocalBridgeStatus(): Promise<"offline" | "unpaired" | "paired"> {
  try {
    return (await getLocalBridgeHealthDetail()).paired ? "paired" : "unpaired";
  } catch {
    return "offline";
  }
}

export async function pingLocalBridge(): Promise<boolean> {
  return await getLocalBridgeStatus() !== "offline";
}

async function bridgePost(path: string, data: unknown, headers?: Record<string, string>) {
  const response = await fetch(BRIDGE + path, {
    method: "POST", headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(data), redirect: "error", credentials: "omit",
  });
  if (response.status === 401 && headers?.Authorization === "Bearer " + localStorage.getItem(TOKEN_KEY)) {
    unpairLocalBridge();
  }
  if (response.status === 400) {
    const detail = await response.json().catch(() => null);
    if (typeof detail?.error === "string") throw new Error(detail.error.slice(0, 400));
  }
  checkBridge(response);
  return response;
}

export async function pairLocalBridge(code: string): Promise<void> {
  requireWeb();
  if (!/^\d{6}$/.test(code)) throw new Error("配对码必须是六位数字。");
  const response = await bridgePost("/api/pair", { code });
  const { token } = await response.json();
  if (typeof token !== "string" || !/^[A-Za-z0-9._~+\/-]+=*$/.test(token)) throw new Error("本机算力引擎未返回有效配对凭证。");
  localStorage.setItem(TOKEN_KEY, token);
}

export async function invokeLocalBridge<T = unknown>(command: string, payload: unknown): Promise<T> {
  const data = await (await bridgePost("/api/rpc", { command, params: payload }, pairedHeaders())).json();
  return data && Object.prototype.hasOwnProperty.call(data, "result") ? data.result : data;
}

export type LocalBridgeEvent = { event: string; data: string };

/** fetch 读取 SSE 以便携带配对凭证，调用方可用 signal 停止监听。 */
export async function streamLocalBridge(taskId: string, onEvent: (event: LocalBridgeEvent) => void, signal?: AbortSignal): Promise<void> {
  if (!taskId || taskId === "." || taskId === "..") throw new Error("任务编号无效。");
  const response = await fetch(BRIDGE + "/api/events/" + encodeURIComponent(taskId), {
    headers: { ...pairedHeaders(), Accept: "text/event-stream" }, signal, redirect: "error", credentials: "omit",
  });
  checkBridge(response);
  if (!response.body || !/^text\/event-stream\b/i.test(response.headers.get("content-type") ?? "")) throw new Error("本机算力引擎未返回进度流。");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "", event = "", data: string[] = [];
  function accept(line: string) {
    if (line === "") {
      if (data.length) onEvent({ event: event || "message", data: data.join("\n") });
      event = ""; data = [];
      return;
    }
    const split = line.indexOf(":");
    const field = split < 0 ? line : line.slice(0, split);
    const value = split < 0 ? "" : line.slice(split + 1).replace(/^ /, "");
    if (field === "event") event = value;
    if (field === "data") data.push(value);
  }
  try {
    let pendingLF = false;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = pendingLF && value.startsWith("\n") ? value.slice(1) : value;
      pendingLF = value.endsWith("\r");
      const lines = (buffer + chunk).split(/\r\n|\r|\n/);
      buffer = lines.pop()!;
      for (const line of lines) accept(line);
    }
  } finally {
    try { await reader.cancel(); } finally { reader.releaseLock(); }
  }
}

/** 浏览器只中转签名地址，媒体字节由本机引擎直接向 NAS 下载和回传。 */
export async function requestTransferAndRun<T = { taskId: string; stage: "complete"; assetId: string; bytes: number }>(
  spaceId: string, assetId: string, command: string, params: unknown, onEvent?: (event: LocalBridgeEvent) => void,
): Promise<T> {
  const headers = pairedHeaders();
  if (requireCloudSpace() !== spaceId) throw new Error("当前工作空间已切换，请重新选择资产。");
  const path = "/api/workspace/" + encodeURIComponent(spaceId) + "/transfer-tokens";
  const response = await fetch(cloudApiBaseUrl() + path, {
    method: "POST", credentials: "include", redirect: "error",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ assetId }),
  });
  if (!response.ok) throw new Error("无法获取资产直传授权，请检查当前空间的资产权限。");
  const { downloadUrl, uploadUrl } = await response.json();
  if (typeof downloadUrl !== "string" || !downloadUrl || typeof uploadUrl !== "string" || !uploadUrl) throw new Error("资产直传凭证不完整。");
  if (requireCloudSpace() !== spaceId) throw new Error("工作空间已切换，请重新运行。");
  const origin = new URL(cloudApiBaseUrl() || "/", location.href).origin;
  function signedUrl(value: string) {
    const url = new URL(value, origin);
    if (url.origin !== origin || url.username || url.password) throw new Error("资产直传地址来源无效。");
    return url.href;
  }
  // getRandomValues 同时支持局域网 HTTP 和 HTTPS。
  const taskId = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
  const run = await bridgePost("/api/transfer/run", {
    taskId, command, params, downloadUrl: signedUrl(downloadUrl), uploadUrl: signedUrl(uploadUrl),
  }, headers);
  if (run.status !== 202 || (await run.json()).taskId !== taskId) throw new Error("本机算力引擎的任务回执无效。");
  let result: T | undefined;
  await streamLocalBridge(taskId, event => {
    onEvent?.(event);
    if (event.event === "error") throw new Error("本机资产直传失败，请检查本机引擎及工作空间。");
    if (event.event === "complete") {
      const item = JSON.parse(event.data);
      if (item.taskId !== taskId || item.stage !== "complete" || typeof item.assetId !== "string" || !item.assetId) {
        throw new Error("本机引擎未返回有效的资产回执。");
      }
      result = item;
    }
  });
  if (result === undefined) throw new Error("本机算力进度连接已中断，任务结果尚未确认。");
  return result;
}

/** 通过浏览器登录态读取 NAS 私有镜像。每块写入本机后再请求下一块。 */
export async function downloadAuthenticatedNasModel(
  model: { id: string; fileName: string; size: number; sha256: string }, url: string,
): Promise<void> {
  const expected = new URL(cloudApiBaseUrl() + "/api/mirrors/models/" + encodeURIComponent(model.fileName), location.href);
  if (new URL(url, location.href).href !== expected.href) throw new Error("NAS 模型镜像地址不匹配。");
  await relayNasArtifact(expected, model.size, "/api/model-cache/" + encodeURIComponent(model.id), model.sha256, 2 * 1024 * 1024);
}

export async function cacheAuthenticatedNasRuntime(
  engine: string, base: string, signal: AbortSignal, progress: (bytes: number, total: number, speed: number) => void,
): Promise<void> {
  const nas = new URL(cloudApiBaseUrl() + "/api/mirrors", location.href);
  if (new URL(base, location.href).href.replace(/\/+$/, "") !== nas.href) return;
  type Artifact = { relativePath: string; size: number; sha256: string };
  const prepare = (sizeHints?: Record<string, number>) =>
    invokeLocalBridge<Artifact>("runtime_install_prepare", { componentId: engine, sizeHints });
  let artifact: Artifact;
  try {
    artifact = await prepare();
  } catch (err) {
    if (!(err instanceof Error) || !err.message.startsWith("缺少发行包大小") || signal.aborted) throw err;
    const paths = engine === "mediaTools" ? ["media/ffmpeg-8.0.1-essentials_build.zip"] :
      engine === "comfyCore" ? ["comfy/ComfyUI_windows_portable_nvidia.7z", "comfy/ComfyUI_windows_portable_amd.7z"] : [];
    const sizeHints: Record<string, number> = {};
    await Promise.all(paths.map(async path => {
      const response = await fetch(nas.href + "/" + path, {
        method: "HEAD", credentials: "include", cache: "no-store", redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      }).catch(() => null);
      const size = Number(response?.headers.get("Content-Length"));
      if (response?.status === 200 && Number.isSafeInteger(size) && size > 0 && size <= 12 * 1024 ** 3) sizeHints[path] = size;
    }));
    if (signal.aborted || !Object.keys(sizeHints).length) throw err;
    artifact = await prepare(sizeHints);
  }
  if (!Number.isSafeInteger(artifact.size) || artifact.size <= 0 || !/^[0-9a-f]{64}$/i.test(artifact.sha256) ||
      !artifact.relativePath.split("/").every(part => /^[\w-][\w.-]*$/.test(part))) throw new Error("本机引擎返回的环境包信息无效。");
  const url = new URL(nas.href + "/" + artifact.relativePath);
  await relayNasArtifact(url, artifact.size, "/api/runtime-cache/" + encodeURIComponent(engine), undefined, 1024 * 1024, signal, progress);
}

async function relayNasArtifact(
  url: URL, size: number, endpoint: string, expectedHash: string | undefined, chunkSize: number,
  signal?: AbortSignal, progress?: (bytes: number, total: number, speed: number) => void,
): Promise<void> {
  const timeout = () => signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000);
  async function send(action: string, body?: ArrayBuffer) {
    const response = await fetch(BRIDGE + endpoint + "/" + action, {
      method: "POST", headers: { ...pairedHeaders(), "Content-Type": "application/octet-stream" },
      body, credentials: "omit", redirect: "error", signal: timeout(),
    });
    checkBridge(response);
    const result = await response.json();
    if (!Number.isSafeInteger(result.offset) || result.offset < 0 || result.offset > size ||
        (expectedHash !== undefined && result.sha256 !== expectedHash) || result.complete !== (result.offset === size)) {
      throw new Error("本机引擎返回的断点或摘要不匹配。");
    }
    return result.offset as number;
  }
  let offset = await send("status");
  const initial = offset;
  const start = performance.now();
  progress?.(offset, size, 0);
  while (offset < size) {
    const end = Math.min(size, offset + chunkSize) - 1;
    const response = await fetch(url, {
      credentials: "include", cache: "no-store", redirect: "error", headers: { Range: `bytes=${offset}-${end}` },
      signal: timeout(),
    });
    if (response.status !== 206 || response.headers.get("Content-Range") !== `bytes ${offset}-${end}/${size}` ||
        Number(response.headers.get("Content-Length")) !== end - offset + 1) {
      await response.body?.cancel();
      throw new Error("NAS 未返回登记文件的指定字节范围。");
    }
    const chunk = await response.arrayBuffer();
    if (chunk.byteLength !== end - offset + 1) throw new Error("NAS 文件传输中断。");
    offset = await send(String(offset), chunk);
    if (offset !== end + 1) throw new Error("本机引擎未确认该文件分块。");
    progress?.(offset, size, (offset - initial) * 1000 / Math.max(1, performance.now() - start));
  }
}
