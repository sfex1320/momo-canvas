import { classifyAndSanitizeCloudError } from "../core/cloudErrorCatalog";
import { requireCloudSpace } from "./cloudSession";
import { cloudApiBaseUrl, isWebCloudApp } from "./env";

function invokePath(modelId: string): string {
  const parts = modelId.split("::");
  if (parts.every(part => part.trim() && part === part.trim())) {
    if (parts[0] === "managed" && parts.length === 2) return "/api/ai/managed/invoke";
    if (parts[0] === "user" && parts.length === 3) return "/api/ai/user/invoke";
  }
  throw new Error("模型标识无效，请重新选择平台模型或自配模型。");
}

type CloudRequest = { url: string; init: RequestInit; model: boolean };

function recoveryHeaders(init: RequestInit, target: Headers) {
  const headers = new Headers(init.headers);
  for (const key of ["x-momo-recovery-id", "x-momo-recovery-space"]) {
    const value = headers.get(key);
    if (value) target.set(key, value);
  }
  return target;
}

function modelRequest(modelId: string, payload: unknown, signal?: AbortSignal | null, init: RequestInit = {}): CloudRequest {
  return { url: cloudApiBaseUrl() + invokePath(modelId), model: true, init: {
    method: "POST", headers: recoveryHeaders(init, new Headers({ "Content-Type": "application/json" })),
    body: JSON.stringify({ modelId, payload }), signal,
  } };
}

/** 限定云端凭证的目标地址，兼容同源部署与独立 API 域名。 */
function apiUrl(input: string | URL): string | undefined {
  const base = cloudApiBaseUrl();
  const raw = String(input);
  const origin = globalThis.location?.href ?? "http://localhost/";

  try {
    const root = new URL(base + "/api/", origin);
    const url = raw.startsWith("/api/") ? new URL(base + raw, origin) : new URL(raw, origin);
    if (url.origin === root.origin && url.pathname.startsWith(root.pathname) && !url.username && !url.password) {
      return base || !raw.startsWith("/") ? url.href : url.pathname + url.search;
    }
  } catch { /* 普通资源和本机接口继续由原路由处理。 */ }
}

/** 兼容既有 JSON 模型请求；不把原调用的上游地址、认证头带入代发请求。 */
export function resolveCloudRequest(input: string | URL, init: RequestInit = {}): CloudRequest | undefined {
  if (!isWebCloudApp) return;
  const url = apiUrl(input);
  if (url && /\/api\/ai\/(managed|user)\/invoke\/?$/.test(url.split(/[?#]/)[0])) {
    const path = url.split(/[?#]/)[0].replace(/\/$/, "");
    let modelId: unknown;
    if (init.body instanceof FormData) modelId = init.body.get("modelId");
    else if (typeof init.body === "string") {
      try { modelId = JSON.parse(init.body)?.modelId; } catch { /* 格式错误交 NAS 统一返回。 */ }
    }
    if (typeof modelId === "string" && !path.endsWith(invokePath(modelId))) {
      throw new Error("模型与所选调用通道不匹配，请重新选择模型。");
    }
    return { url, init, model: true };
  }
  if (init.method?.toUpperCase() === "POST" && init.body instanceof FormData) {
    const model = init.body.get("model");
    if (typeof model === "string" && /^(?:managed|user)::/.test(model)) {
      const body = new FormData();
      init.body.forEach((value, key) => { if (key !== "modelId") body.append(key, value); });
      body.set("modelId", model);
      return { url: cloudApiBaseUrl() + invokePath(model), model: true, init: { method: "POST", body, signal: init.signal, headers: recoveryHeaders(init, new Headers()) } };
    }
  }
  if (init.method?.toUpperCase() === "POST" && typeof init.body === "string" && /"(?:managed|user)::/.test(init.body)) {
    let body;
    try { body = JSON.parse(init.body); } catch { /* 仅识别标准 JSON 模型字段。 */ }
    if (typeof body?.model === "string" && /^(?:managed|user)::/.test(body.model)) {
      return modelRequest(body.model, body, init.signal, init);
    }
  }
  if (url) return { url, init, model: false };
}

type ErrorEnvelope = { code?: unknown; error?: { code?: unknown }; ok?: boolean; success?: boolean; status?: string; type?: string };
function businessFailure(body?: ErrorEnvelope) {
  return body?.error || body?.ok === false || body?.success === false || body?.status === "failed" || body?.type === "error";
}
function safeError(status: number, rawBody: string, parsed?: ErrorEnvelope) {
  const code = parsed?.error?.code ?? parsed?.code;
  return classifyAndSanitizeCloudError({ status, rawBody, code: typeof code === "string" ? code : undefined });
}
function errorResponse(status: number, rawBody: string, parsed?: ErrorEnvelope, httpStatus = status) {
  const safe = safeError(status, rawBody, parsed);
  return new Response(JSON.stringify({ ...safe, message: safe.userMessage }), {
    status: httpStatus, headers: { "Content-Type": "application/json" },
  });
}

/** 流式任务可在已返回 200 和部分文字后，以错误事件终止。 */
function sanitizedEvents(stream: ReadableStream<Uint8Array>) {
  let pending = "";
  function frame(raw: string) {
    const lines = raw.split(/\r?\n/);
    const data = lines.filter(line => line.startsWith("data:")).map(line => line.slice(5)).join("\n");
    let parsed;
    try { parsed = JSON.parse(data); } catch { /* 完成标记和纯文本事件可无 JSON。 */ }
    if (lines.some(line => /^event:\s*error\s*$/i.test(line)) || businessFailure(parsed)) {
      const safe = safeError(200, data, parsed);
      return "event: error\ndata: " + JSON.stringify({ error: { code: safe.code, message: safe.userMessage } });
    }
    return raw;
  }
  return stream.pipeThrough(new TextDecoderStream()).pipeThrough(new TransformStream<string, string>({
    transform(chunk, controller) {
      const frames = (pending + chunk).split(/\r?\n\r?\n/);
      pending = frames.pop()!;
      for (const complete of frames) controller.enqueue(frame(complete) + "\n\n");
    },
    flush(controller) { if (pending) controller.enqueue(frame(pending) + "\n\n"); },
  })).pipeThrough(new TextEncoderStream());
}

/** 云 API 不进入记录请求体、响应体的桌面网络日志。 */
export async function fetchCloudRequest(request: CloudRequest, signal = request.init.signal): Promise<Response> {
  if (!isWebCloudApp || !apiUrl(request.url)) throw new Error("当前请求不属于已配置的云端服务。");
  let response: Response;
  try {
    response = await fetch(request.url, { ...request.init, credentials: "include", redirect: "error", signal });
  } catch {
    if (signal?.aborted) throw new DOMException("请求已取消", "AbortError");
    throw new Error(classifyAndSanitizeCloudError({ status: 503 }).userMessage);
  }
  if (!response.ok) {
    const raw = await response.text().catch(() => "");
    let parsed;
    try { parsed = JSON.parse(raw); } catch { /* 文字错误也按业务原因分类。 */ }
    return errorResponse(response.status, raw, parsed);
  }
  if (!request.model) return response;
  const contentType = response.headers.get("content-type") ?? "";
  const headers = new Headers();
  if (contentType) headers.set("content-type", contentType);
  if (contentType.includes("event-stream") && response.body) {
    return new Response(sanitizedEvents(response.body), { status: response.status, headers });
  }
  if (contentType.includes("json")) {
    // 部分协议使用 HTTP 200 携带业务失败。原始错误与响应头不能到达调用方。
    const body = await response.clone().json().catch(() => undefined);
    if (body === undefined) return errorResponse(200, "", undefined, 502);
    if (businessFailure(body)) {
      return errorResponse(200, JSON.stringify(body), body, 502);
    }
  }
  return new Response(response.body, { status: response.status, headers });
}

/** NAS 在登录用户的权限下解析虚拟模型标识。 */
export async function invokeCloudModel(modelId: string, payload: unknown, options?: { signal?: AbortSignal }): Promise<Response> {
  if (!isWebCloudApp) throw new Error("当前环境未启用云端模型。");
  const response = await fetchCloudRequest(modelRequest(modelId, payload, options?.signal));
  if (!response.ok) throw new Error((await response.json()).userMessage);
  return response;
}

export async function queryCloudImageRecovery(id: string, space: string): Promise<{ state: string; result?: unknown }> {
  if (requireCloudSpace() !== space) throw Error("请切回原工作空间查看此任务");
  const request = resolveCloudRequest(`/api/ai/image-recovery/${encodeURIComponent(id)}`, {
    cache: "no-store", signal: AbortSignal.timeout(10_000), headers: { "x-momo-recovery-space": space },
  });
  if (!request) throw Error("当前工作区无法查询原云端任务");
  const response = await fetchCloudRequest(request);
  if (requireCloudSpace() !== space) throw Error("工作空间已切换");
  if (response.status === 404) return { state: "unknown" };
  if (!response.ok) throw Error("暂时无法查询原任务，请稍后再试");
  return await response.json() as { state: string; result?: unknown };
}
