import { normalizeAgentMediaRequest } from '../agentRuntime/mediaPromptExecution';
import { requireImageCount } from "../imageCount";
import { agentImageDispatch, type AgentImageDispatch } from './imageRequestDispatch';
import { prepareImageUpload } from '../imageUpload';
import { normalizeImageResult } from "./imageResult";
import { filterGptImageOptions, gptImageOutputOptions } from "../gptImageOptions";
/**
 * 绘画模型服务 — 多协议适配，返回统一为 dataURL 列表
 *  - openai  文生图 /images/generations；带参考图 /images/edits（multipart）
 *  - gemini  generateContent（nano banana 系列，支持参考图）
 */
import type { CustomProtocol, ImageRequestTiming, ModelCard, ImageUploadCfg } from "../types";
import { xfetch, trimBase, readErrorBody, bodyTooLargeHint } from "./http";
import { extractResultStrings, resolveCustomProto, runCustomFlow, render } from "./customProto";
import { dataUrlToBlob, toDataUrl } from "../utils";
import { gptSize, grsaiGptRoute, imageFamily, normalizeGptImageSize, isGptImageModel, transparentBackgroundSupport, imageNegativeSupport, imageSeedSupport } from "../modelMeta";
import { compactError } from "../errorText";
import { createImageRequestError, getImageRequestRejection } from "../imageRequestOutcome";
import { imageDims } from '../imageInfo';
import { resolveImageSize } from '../imageAutoSize';
import { customImageRequestSpec } from '../imageRequestSpec';
import {remoteRequestGuard,remoteInputs,REMOTE_SOURCE,REMOTE_PREPARATION,captureRemote,assertRemotePreset,assertRemoteProtocol,reportRemoteJob,reportRemoteTerminal,captureImageQueryJob,type RemoteSubmitHooks,type RemotePreparedSubmission,type RemoteInput} from './remoteSubmitGuard';

const AGENT_IMAGE_DISPATCH: unique symbol = Symbol('agent-image-dispatch');
import {readImageResponseJson} from './imageResponseProgress';
const IMAGE_TIMING: unique symbol = Symbol('image-timing');
// 仅当前会话记忆；不同服务地址与模型互不影响。
const rejectedResponseFormats = new Map<string, true>();
export type ImageGenReq = {
  cloudRecovery?: { id: string; space: string };
  beforeOriginalImageSubmit?: () => Promise<void>;
  onOriginalImageJob?: (job: import("../types").DirectorRemoteProviderJob) => Promise<void>;
  /** 应用入口冻结的Codex积分授权；协议层不读取设置。 */
  codexAllowCredits?: boolean;
  [IMAGE_TIMING]?: ImageRequestTiming;
  onTiming?: (timing: ImageRequestTiming) => void;
  imageRequests?: import('../types').AgentImageRequestHooks;
  /** 原runner逐笔收录后才返回；不能把整批累计结果再登记一次。 */
  onRequestImages?: (requestId: string, images: string[], offset?: number) => Promise<void>;
  [AGENT_IMAGE_DISPATCH]?: AgentImageDispatch;
  /** 原Codex任务作用域在实际调用前复验；恢复不调用生成。 */
  codexRecoveryScope?:()=>Promise<import('../types').CodexOriginalScope>;
  /** 仅传递已保存journal与本次实际PNG相符的原身份；宿主收录时一并持久化，不另发生成。 */
  onCodexOriginalResult?:(outputs:Array<{src:string;provenance:NonNullable<import('../types').AssetItem['codexOriginal']>}>)=>void|Promise<void>;
  submitGuard?:RemoteSubmitHooks;
  /** 原Agent每个持久意图只允许一次实际生成提交；禁止适配器内部兼容重投。 */
  singleSubmit?:boolean;
  [REMOTE_SOURCE]?:RemoteInput[];
  [REMOTE_PREPARATION]?:unknown;
  timeoutMs?: number;
  upload?: ImageUploadCfg;
  operation?: "generate" | "edit";
  prompt: string;
  /** 宫格模板标识，开发样图按同一规格绘制。 */
  gridPresetId?: string;
  size?: string;
  n?: number;
  refImages?: string[]; // dataURL
  /** GPT Image：质量 auto/high/medium/low */
  quality?: string;
  /** Nano Banana：宽高比（imageConfig.aspectRatio） */
  aspect?: string;
  /** Nano Banana：分辨率档 1K/2K/4K（imageConfig.imageSize） */
  resolution?: string;
  /** 原节点选择，自动画幅折算后仍保留本次用户设置。 */
  selectedAspect?: string;
  selectedResolution?: string;
  /** OpenAI images/edits 蒙版 PNG dataURL（透明处 = 允许重绘）；仅与 refImages 搭配生效 */
  mask?: string;
  /** OpenAI GPT Image 2.5 / 2.6 标注引导编辑，透明 PNG，与首张原图同尺寸。 */
  markup?: string;
  outputFormat?: "png" | "gif" | "svg";
  gifFrameCount?: number;
  gifFrameMs?: number;
  gifSize?: import('../types').ImageGenData['gifSize'];
  svgModel?: string;
  svgReasoning?: import('../types').ImageGenData['svgReasoning'];
  complexity?: "low" | "medium" | "high";
  /** 响应格式冲突与参考图转换说明，随本次结果保存。 */
  onResultNotice?: (notice: string) => void;
  /** GPT Image：背景（transparent = 输出透明 PNG） */
  background?: string;
  /** 随机种子：仅支持的模型/中转站发送，不支持时在结果说明。 */
  seed?: number;
  /** 负向提示词：不想出现的内容 */
  negative?: string;
  /** 停止信号（节点上的停止按钮）：请求与轮询都会随之中断 */
  signal?: AbortSignal;
  /** Codex 图片通道：阶段提示与主动新建会话。 */
  onProgress?: (stage: string) => void;
  /** 适配器实际采用的规格，用于结果核验；不把未被协议使用的设置当成已发送。 */
  onRequestSpec?: (spec: import('../types').ImageRequestSpec) => void;
  newConversation?: boolean;
};

function assertBackground(card: ModelCard, req: ImageGenReq) {
  if (req.background !== "transparent") return;
  const support = transparentBackgroundSupport(card);
  if (!support.supported) throw Error(`无法请求透明背景：${support.reason}`);
}

async function timedBody<T>(req: ImageGenReq | undefined, resp: Response, read: () => Promise<T>): Promise<T> {
  const start = performance.now(), timing = req?.[IMAGE_TIMING];
  const length = resp.headers.get("content-length");
  if (timing && length !== null && Number.isFinite(Number(length)) && Number(length) >= 0) timing.responseBytes = (timing.responseBytes ?? 0) + Number(length);
  try { return await read(); }
  finally { if (timing) timing.bodyMs += performance.now() - start; }
}

async function timedDownload<T>(req: ImageGenReq | undefined, download: () => Promise<T>): Promise<T> {
  const start = performance.now();
  req?.onProgress?.('正在下载服务商返回的成品');
  try { return await download(); }
  finally { const timing = req?.[IMAGE_TIMING];if (timing) timing.downloadMs = (timing.downloadMs ?? 0) + performance.now() - start; }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** 各家中转站返回结构五花八门：尽量把图片条目找出来 */
function extractImageItems(j: any): any[] {
  if (Array.isArray(j?.data)) return j.data;
  if (Array.isArray(j?.images)) return j.images;
  if (Array.isArray(j?.output)) return j.output;
  if (j?.data && typeof j.data === "object") return [j.data];
  if (j?.url || j?.b64_json || j?.image) return [j];
  return [];
}

async function normalizeResults(j: any, onImage?: (image: string) => Promise<void>, signal?: AbortSignal, req?: ImageGenReq, card?: ModelCard): Promise<string[]> {
  // 文件头优先于服务商声明；模型 SVG 在展示和收录前统一净化。
  const notice = (message: string) => { console.warn('[imageGen]', message);req?.onResultNotice?.(message); };
  const normalize = (value: string) => normalizeImageResult(value, '', j?.output_format, notice);
  const fetchUrl = (u: string) => timedDownload(req, () => toDataUrl(u, (x, i) => xfetch(x as string, { ...i, signal }, { timeoutMs: 300_000, ...(card ? { providerId: card.id } : {}) }), onImage ? 'image' : undefined));
  const out: string[] = [], items = extractImageItems(j);
  const emit = async (image: string) => { signal?.throwIfAborted();out.push(image);if (onImage && items.length > 1) await onImage(image); };
  const encoded = (value: string) => { const normalized = normalize(value);return normalized.startsWith('data:') ? normalized : 'data:image/png;base64,' + value; };
  for (const item of items) {
    signal?.throwIfAborted();
    if (typeof item === "string") {
      if (item.startsWith("http")) await emit(normalize(await fetchUrl(item)));
      else {
        const normalized = normalize(item);
        if (normalized.startsWith("data:image")) await emit(normalized);
        else if (item.length > 200) await emit("data:image/png;base64," + item);
      }
      continue;
    }
    const b64 = item?.b64_json ?? item?.b64 ?? item?.image_base64;
    const url = item?.url ?? (typeof item?.image_url === "string" ? item.image_url : item?.image_url?.url) ??
      (typeof item?.image === "string" && item.image.startsWith("http") ? item.image : undefined);
    // 未知文件头沿用 PNG 缺省；完整 data URL 同样核验文件内容。
    if (b64) await emit(encoded(b64));
    else if (url) await emit(normalize(await fetchUrl(url)));
    else if (typeof item?.image === "string") {
      const normalized = normalize(item.image);
      if (normalized.startsWith("data:image")) await emit(normalized);
      else if (item.image.length > 200) await emit("data:image/png;base64," + item.image);
    }
  }
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 解析响应；没直接给图但给了异步任务信息（status_url）时自动轮询到出图 */
async function parseImageResponse(resp: Response, ctx: { base: string; headers: Record<string, string>; signal?: AbortSignal; card?:ModelCard;req?:ImageGenReq }): Promise<string[]> {
  const dispatch = ctx.req?.[AGENT_IMAGE_DISPATCH];let partial = false;
  const j = await timedBody(ctx.req, resp, () => readImageResponseJson(resp,ctx.req?.onProgress,ctx.req?.imageRequests||ctx.req?.submitGuard?undefined:ctx.signal,ctx.req?.[IMAGE_TIMING]));
  let taskId = j?.task_id ?? j?.taskId ?? j?.job_id ?? (j?.status && !j?.data ? j?.id : undefined);
  const statusUrl: string | undefined = typeof j?.status_url === 'string' ? j.status_url : typeof j?.statusUrl === 'string' ? j.statusUrl : undefined;
  if (statusUrl && ctx.card && ctx.req?.onOriginalImageJob) {
    const job = taskId == null ? undefined : await captureImageQueryJob(ctx.card, String(taskId), ctx.base, statusUrl);
    if (!job) throw Error("任务查询地址无法核验。请到原平台核对成品");
    await ctx.req.onOriginalImageJob(job);
  }
  if (dispatch && taskId !== undefined && taskId !== null) {
    if (typeof taskId !== 'string' && !(typeof taskId === 'number' && Number.isFinite(taskId))) throw Error('原图片异步任务ID类型无效，不查询或重投');
    taskId = String(taskId);
    // 即使此时已取消或缺查询地址，也先保全本次已付费原ID。
    await dispatch.accepted([taskId]);
  }
  if(ctx.req?.submitGuard&&ctx.card){const id=j?.task_id??j?.taskId??j?.job_id??(j?.status&&!j?.data?j?.id:undefined),status=j?.status_url??j?.statusUrl;if(id)await reportRemoteJob(ctx.card,ctx.req,String(id),typeof status==='string'?{method:'GET',url:new URL(status,ctx.base+'/').toString()}:undefined);else if(status)throw Error('远程本镜异步响应缺原任务ID，结果未知，不猜ID/重投');ctx.req.submitGuard.assertCurrent(ctx.req.submitGuard.expected!);}
  const normalize = (response: unknown) => {
    if (dispatch && taskId !== undefined && taskId !== null) {
      // 只校本次实际读取的包装/图片条目，且整组先校完；普通图片id不充当任务ID。
      for (const container of [response, ...extractImageItems(response)]) {
        if (!container || typeof container !== 'object') continue;
        for (const key of ['task_id', 'taskId', 'job_id']) {
          const value = (container as Record<string, unknown>)[key];
          if (value !== undefined && value !== null && String(value) !== taskId) throw Error('图片结果包装不属于已保存原任务ID，保留原ID待核对');
        }
      }
    }
    return normalizeResults(response, dispatch ? async image => { await dispatch.partial([image], false);partial = true; } : undefined, ctx.signal, ctx.req, ctx.card);
  };
  const finish = async (images: string[]) => { await dispatch?.complete(partial ? [] : images);return images; };
  const imgs = await normalize(j);
  if (imgs.length) return finish(imgs);

  if (statusUrl) {
    const pollStart = performance.now();
    const timing = ctx.req?.[IMAGE_TIMING];
    try {
    // 中转站把该模型转成了异步任务：按它返回的 status_url 轮询直到出图
    let url: string;
    if (dispatch) {
      if (!taskId) throw Error('原图片异步响应缺任务ID，结果未知，不猜ID/查询或重投');
      let query: URL, origin: string;
      try { query = new URL(statusUrl, `${ctx.base}/`);origin = new URL(ctx.base).origin; } catch { throw Error('原图片异步查询地址无效，已保留原ID，不重投'); }
      if (!['http:', 'https:'].includes(query.protocol) || query.origin !== origin || query.username || query.password) throw Error('原图片异步查询地址不属于原服务，已保留原ID，不转发鉴权');
      query.hash = '';url = query.toString();
    } else url = statusUrl.startsWith("http") ? statusUrl : new URL(statusUrl, `${ctx.base}/`).toString();
    const deadline = Date.now() + 10 * 60_000;
    for (;;) {
      await sleep(3000);
      if (ctx.signal?.aborted) throw new Error("已取消");
      if (Date.now() > deadline) throw new Error(`异步生图任务轮询超时（10 分钟），任务 ID：${taskId ?? "未知"}`);
      let pj: unknown;
      ctx.req?.imageRequests?.assertCurrent();
      try {
        const r = await xfetch(url, { headers: ctx.headers, signal: ctx.signal }, ctx.card ? { providerId: ctx.card.id } : undefined);
        if (!r.ok) continue;
        pj = await timedBody(ctx.req, r, () => r.json());
      } catch {
        continue; // 单次查询失败不中断（网络抖动），有 10 分钟总超时兜底
      }
      if (dispatch) {
        const response = pj as Record<string, any>, data = response?.data;
        const returned = [response?.task_id, response?.taskId, response?.job_id, response?.id, data?.task_id, data?.taskId, data?.job_id, data?.id].filter(value => value !== undefined && value !== null);
        if (returned.some(value => String(value) !== taskId)) throw Error('图片查询回包不属于已保存原任务ID，保留原ID待核对');
      }
      const p = pj as { status?: string; data?: { status?: string }; result?: unknown; output?: unknown };
      const st = String(p?.status ?? p?.data?.status ?? "").toLowerCase();
      if (["failed", "fail", "error", "canceled", "cancelled"].includes(st))
        {await reportRemoteTerminal(ctx.req??{},String(taskId),st,pj);throw new Error(dispatch ? '原图片异步任务失败，已保留原ID，不重投' : `异步生图任务失败（状态 ${st}）。响应：${JSON.stringify(pj).slice(0, 200)}`);}
      const got = await normalize(pj);
      if (got.length) return finish(got);
      // 有的站把结果套在 result / output 里
      for (const inner of [p?.result, p?.output]) {
        if (inner && typeof inner === "object") {
          const g2 = await normalize(inner);
          if (g2.length) return finish(g2);
        }
      }
    }
    } finally { if (timing) timing.pollMs = performance.now() - pollStart - (timing.downloadMs ?? 0); }
  }

  if (dispatch) throw Error(taskId ? '原图片异步任务已保存但缺原查询地址，保持待核对，不重投' : '原图片响应缺有效结果或原任务ID，保持待核对，不重投');
  console.warn("[imageGen] 未解析出图片的完整响应：", j);
  if (taskId)
    throw new Error(
      `中转站把该模型转成了「异步任务」返回（任务 ID: ${String(taskId).slice(0, 40)}），但没有给出可轮询的 status_url。` +
        `该站点需要走异步协议（65535/APIMart 等预设已内置），请确认服务商绑定的协议正确，或在中转站侧改为同步返回。响应：${JSON.stringify(j).slice(0, 200)}`,
    );
  throw new Error(`模型未返回图片。响应内容：${JSON.stringify(j).slice(0, 300)}`);
}

/** 保留服务端关键字段，避免把整个 JSON 错误体塞进界面。 */
function openAIImageError(label: string, status: number, body: string, req: ImageGenReq, size: string): Error {
  let message = body, param = '', code = '';
  try {
    const parsed = JSON.parse(body), error = parsed?.error ?? parsed;
    if (typeof error === 'string') message = error;
    else if (error && typeof error === 'object') {
      message = typeof error.message === 'string' ? error.message : '服务商未提供错误说明';
      param = typeof error.param === 'string' ? error.param : '';
      code = typeof error.code === 'string' ? error.code : '';
    }
  } catch { /* 非 JSON 响应沿用文本，仍需限长。 */ }
  const outputFormat = req.outputFormat;
  const reason = param === 'size' || code === 'invalid_size' ? ' 尺寸无效' : '';
  const permission = (status === 403 || /(?:preview|access|permission|enable|allowlist|权限|预览)/i.test(message)) && /^(gif|svg)$/.test(outputFormat ?? '')
    ? '当前账号未开通 ' + outputFormat!.toUpperCase() + (outputFormat === 'gif' ? ' 预览' : '') + '权限。' : '';
  const help = status === 400 && code === 'missing_required_parameter' && param === 'svg.model'
    ? '当前账号要求指定 SVG 生成模型：请在参数里填写『SVG 生成模型』（例如 gpt-6.1-terra）。'
    : status === 400 && /No supported sheet fits/i.test(message)
      ? `动图的 ${req.gifFrameCount ?? 9} 帧要拼成一张总图，当前单帧 ${size.replace(/x/i, '×')} 放不下（长边不能超过 3840）。请改用『自动』单帧尺寸、把单帧调到 512×512 左右，或减少帧数。`
      : '';
  const details = [param && `param=${param}`, code && `code=${code}`].filter(Boolean).join(' · ');
  return createImageRequestError(status, body, compactError(`${label}（${status}${reason}）：${details ? `[${details}] ` : ''}${help}${permission}${message}`));
}

async function genOpenAI(card: ModelCard, req: ImageGenReq): Promise<string[]> {
  assertBackground(card, req);
  const outputOptions = gptImageOutputOptions(card, req);
  const base = trimBase(card.baseUrl);
  const headers: Record<string, string> = card.apiKey ? { Authorization: `Bearer ${card.apiKey}` } : {};
  // 中转站常以 OpenAI 兼容协议提供 Nano Banana/Gemini 生图：此时上游只给了 aspect/resolution
  // （这两个字段只有原生 gemini 协议会读），必须在这里折算成 WxH，否则一律回落 1024x1024 出方图
  let size = req.outputFormat === 'gif' && req.gifSize !== 'inherit' ? 'auto' : req.size || card.size;
  if (!size && req.aspect && req.aspect !== "auto") {
    const s = gptSize(req.aspect, req.resolution ?? "1K");
    if (s) size = `${s.w}x${s.h}`;
  }
  size = size || "1024x1024";
  const explicit = size.match(/^(\d+)x(\d+)$/i);
  if (imageFamily(card) === 'gpt' && explicit) {
    const dims = normalizeGptImageSize(Number(explicit[1]), Number(explicit[2]));
    size = `${dims.w}x${dims.h}`;
  }
  req.onRequestSpec?.({ requestedSize: size });
  const n = req.n ?? 1;

  if (req.refImages?.length) {
    const refs = req.refImages.slice(0, 16); // GPT Image 系列最多 16 张输入图
    const fd = new FormData();
    fd.append("model", card.model);
    fd.append("prompt", req.prompt);
    fd.append("n", String(n));
    if (size !== "auto" || req.outputFormat === "gif") fd.append("size", size);
    if (req.quality && req.quality !== "auto") fd.append("quality", req.quality);
    if (req.background) fd.append("background", req.background);
    if (req.background === "transparent") fd.append("output_format", "png");
    for (const [key, value] of Object.entries(outputOptions)) fd.set(key, String(value));
    if (imageSeedSupport(card).supported && req.seed !== undefined && Number.isFinite(req.seed)) fd.append("seed", String(Math.round(req.seed)));
    if (imageNegativeSupport(card).supported && req.negative) fd.append("negative_prompt", req.negative);
    if (req.mask) fd.append("mask", dataUrlToBlob(req.mask), "mask.png");
    if (req.markup) fd.append("markup", dataUrlToBlob(req.markup), "markup.png");
    refs.forEach((img, i) => {
      const blob = dataUrlToBlob(img);
      fd.append(refs.length > 1 ? "image[]" : "image", blob, `ref_${i}.${blob.type === "image/jpeg" ? "jpg" : blob.type === "image/webp" ? "webp" : "png"}`);
    });
    // 排查中转站兼容性用：确认蒙版/参考图确实随请求发出（F12 控制台可见）
    console.info(
      `[imageGen] POST ${base}/images/edits · model=${card.model} · 参考图=${refs.length} 张 · mask=${req.mask ? "已附带" : "无"} · size=${size} · n=${n}`,
    );
    const resp = await imageSubmit(card,req,`${base}/images/edits`, { method: "POST", headers, body: fd, signal: req.signal });
    if (!resp.ok) {
      // 413 = 参考图（multipart）超过网关体积上限（nginx 默认 1MB）：直说原因，别让用户对着裸 HTML 猜
      if (resp.status === 413) {
        const bytes = refs.reduce((n, d) => n + Math.floor((d.length - d.indexOf(",") - 1) * 0.75), 0);
        const body = await timedBody(req, resp, () => resp.text().catch(() => ''));
        throw createImageRequestError(resp.status, body, bodyTooLargeHint(`参考图共 ${refs.length} 张、约 ${(bytes / 1024 / 1024).toFixed(1)} MB`));
      }
      throw openAIImageError('图生图请求失败', resp.status, await timedBody(req, resp, () => resp.text().catch(() => '')), req, size);
    }
    return parseImageResponse(resp, { base, headers, signal: req.signal,card,req });
  }

  const body: Record<string, unknown> = { model: card.model, prompt: req.prompt, n };
  if (size !== "auto" || req.outputFormat === "gif") body.size = size;
  if (req.quality && req.quality !== "auto") body.quality = req.quality;
  if (req.background) body.background = req.background;
  if (req.background === "transparent") body.output_format = "png";
  Object.assign(body, outputOptions);
  // 严格接口会拒绝未知字段；发送范围与面板使用同一模型能力判断。
  if (imageSeedSupport(card).supported && req.seed !== undefined && Number.isFinite(req.seed)) body.seed = Math.round(req.seed);
  if (imageNegativeSupport(card).supported && req.negative) body.negative_prompt = req.negative;
  const formatKey = JSON.stringify([base, card.model]);
  const withResponseFormat = !isGptImageModel(card.model) && !rejectedResponseFormats.has(formatKey);
  let resp = await imageSubmit(card,req,`${base}/images/generations`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(withResponseFormat ? { ...body, response_format: "b64_json" } : body),
    signal: req.signal,
  });
  let errorBody: string | undefined;
  if (!resp.ok) {
    errorBody = await timedBody(req, resp, () => resp.text().catch(() => ""));
    if (resp.status === 400 && errorBody.includes("response_format")) rejectedResponseFormats.set(formatKey, true);
  }
  if (!resp.ok&&withResponseFormat&&!req.submitGuard&&!req.singleSubmit&&!req.imageRequests) {
    // 部分供应商不接受 response_format，去掉重试一次
    if (req[IMAGE_TIMING]) req[IMAGE_TIMING]!.retryReason = errorBody?.includes("response_format") ? "服务商拒绝 response_format" : "去除 response_format 兼容重试";
    resp = await imageSubmit(card,req,`${base}/images/generations`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: req.signal,
    });
    errorBody = undefined;
  }
  if (!resp.ok) {
    if (resp.status === 413) throw createImageRequestError(resp.status, errorBody ?? await timedBody(req, resp, () => resp.text().catch(() => '')), bodyTooLargeHint());
    throw openAIImageError('生图请求失败', resp.status, errorBody ?? await timedBody(req, resp, () => resp.text().catch(() => '')), req, size);
  }
  return parseImageResponse(resp, { base, headers, signal: req.signal,card,req });
}

async function genGemini(card: ModelCard, req: ImageGenReq): Promise<string[]> {
  const base = trimBase(card.baseUrl || "https://generativelanguage.googleapis.com");
  const root = base.includes("/v1beta") ? base : `${base}/v1beta`;
  const url = `${root}/models/${card.model}:generateContent?key=${encodeURIComponent(card.apiKey)}`;
  const parts: unknown[] = [
    ...(req.refImages ?? []).slice(0, 14).map((img) => {
      // Nano Banana 系列最多 14 张参考图
      const mime = img.match(/^data:([^;]+)/)?.[1] ?? "image/png";
      return { inline_data: { mime_type: mime, data: img.split(",")[1] ?? "" } };
    }),
    { text: req.prompt },
  ];
  // 宽高比 / 分辨率（1K 为默认档，不传以兼容不支持 imageSize 的旧模型）
  const imageConfig: Record<string, string> = {};
  if (req.aspect && req.aspect !== "auto") imageConfig.aspectRatio = req.aspect;
  if (req.resolution && req.resolution !== "1K") imageConfig.imageSize = req.resolution;
  req.onRequestSpec?.({ requestedResolution: req.resolution ?? "1K" });
  const payload: Record<string, unknown> = { contents: [{ role: "user", parts }] };
  if (Object.keys(imageConfig).length) payload.generationConfig = { imageConfig };
  const n = Math.min(req.n ?? 1, 4);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const resp = await imageSubmit(card,req,url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: req.signal,
    });
    if (!resp.ok) throw new Error(`Gemini 生图失败 ${resp.status}: ${await timedBody(req, resp, () => readErrorBody(resp))}`);
    const j = await timedBody(req, resp, () => readImageResponseJson(resp,req.onProgress,req.imageRequests||req.submitGuard?undefined:req.signal,req[IMAGE_TIMING]));
    const images: string[] = [];
    for (const part of j.candidates?.[0]?.content?.parts ?? []) {
      const inline = part.inline_data ?? part.inlineData;
      if (inline?.data) images.push(normalizeImageResult(`data:${inline.mime_type ?? inline.mimeType ?? "image/png"};base64,${inline.data}`, "", undefined, req.onResultNotice));
    }
    await req[AGENT_IMAGE_DISPATCH]?.complete(images);
    out.push(...images);
  }
  return out;
}

/* ---------------- 预设协议 ----------------
   声明式协议（来源 core/protoPresets.ts）：执行器在 customProto.ts（图片/视频/音频共用） */

async function genCustom(card: ModelCard, req: ImageGenReq): Promise<string[]> {
  const proto = await resolveCustomProto(card.protocol, "image");
  if(req.submitGuard)assertRemotePreset(proto,card.protocol,'image');
  // 模板能力硬校验：占位符缺失时大声报错，绝不静默丢图/丢蒙版（否则模型只收到提示词，输出会与原图毫无关系）
  const tplText = `${proto.submit.url} ${proto.submit.body ?? ""}`;
  const hasImagePh = ["{{image}}", "{{images}}", "{{image2}}"].some((k) => tplText.includes(k));
  if (req.refImages?.length && !hasImagePh)
    throw new Error(
      `协议「${proto.name}」的提交模板没有图片占位符，参考图发不出去（模型只会收到提示词）。` +
        `请换用带参考图通道的协议，或把该服务商的绘画协议改为「OpenAI 兼容」`,
    );
  if (req.mask && !tplText.includes("{{mask}}"))
    throw new Error(
      `协议「${proto.name}」的模板不含 {{mask}} 蒙版占位符，真蒙版通道走不通。请把节点上的「通道」切成「指令式」`,
    );
  /** 最终响应 → 图片 dataURL 列表 */
  const parseImages = async (p: CustomProtocol, final: unknown, onImage?: (image: string) => Promise<void>): Promise<string[]> => {
    const base = trimBase(card.baseUrl);
    // 相对地址（/files/xx.png）与协议相对地址（//cdn.xx/xx.png）先补成绝对地址，
    // 否则明明取到了结果却被逐条丢弃，报错还会把排查方向引到"resultPath 写错了"
    const raw = extractResultStrings(final, p.resultPath, "image").map((s) => normalizeImageResult(s, base));
    const out: string[] = [];
    const skipped: string[] = [];
    for (const r of raw) {
      req.signal?.throwIfAborted();
      let image: string | undefined;
      if (r.startsWith("http")) image = normalizeImageResult(await timedDownload(req, () => toDataUrl(r, (u, i) => xfetch(u as string, { ...i, signal: req.signal }, { timeoutMs: 300_000, providerId: card.id }), "image")), "", undefined, req.onResultNotice);
      else if (r.startsWith("data:image")) image = r;
      else if (r.length > 200) image = `data:image/png;base64,${r}`;
      else skipped.push(r.slice(0, 60));
      if (image) { req.signal?.throwIfAborted();out.push(image);if (onImage && raw.length > 1) await onImage(image); }
    }
    if (!out.length && skipped.length)
      throw new Error(`按路径「${p.resultPath}」取到 ${skipped.length} 条内容，但都不像可用的图片地址：${skipped.join(" / ")}`);
    return out;
  };

  const vars: Record<string, string> = {
    baseUrl: trimBase(card.baseUrl),
    apiKey: card.apiKey,
    model: card.model,
    // 完整 JSON 转义：处理 \r \t \ 控制字符等（手动 replace 只转义 " 和 \n 会漏，破坏请求体 JSON）
    prompt: JSON.stringify(req.prompt).slice(1, -1),
    // 图生图的 auto 保持 auto（跟随原图分辨率，重绘/扩图需要）；文生图才默认 1024x1024
    // 只给了 aspect 时（Nano Banana 家族）先折算成 WxH，避免自定义协议拿不到尺寸
    size: (() => {
      if (req.size && req.size !== "auto") return req.size;
      if (req.aspect && req.aspect !== "auto") {
        const s = gptSize(req.aspect, req.resolution ?? "1K");
        if (s) return `${s.w}x${s.h}`;
      }
      return req.refImages?.length ? "auto" : "1024x1024";
    })(),
    n: String(req.n ?? 1),
    taskId: "",
    // 画幅相关占位符：{{aspect}} 如 16:9 · {{resolution}} 1K/2K/4K · {{quality}} auto/high/medium/low
    aspect: req.aspect && req.aspect !== "auto" ? req.aspect : "",
    resolution: req.resolution ?? "",
    quality: req.quality && req.quality !== "auto" ? req.quality : "",
    // 图片占位符：{{image}} 首图 dataURL · {{image2}} 第二图 · {{images}} 全部参考图的 JSON 数组字面量（不要加引号）
    image: req.refImages?.[0] ?? "",
    image2: req.refImages?.[1] ?? "",
    images: JSON.stringify(req.refImages ?? []),
    // {{mask}} 蒙版 PNG dataURL（局部重绘/扩图的真蒙版通道）
    mask: req.mask ?? "",
    // 随机种子 / 负向提示词（仅模板里写了 {{seed}} / {{negative}} 的协议才发出去）
    seed: req.seed !== undefined && Number.isFinite(req.seed) ? String(Math.round(req.seed)) : "",
    negative: JSON.stringify(req.negative ?? "").slice(1, -1),
  };
  const rendered = render(proto.submit.body ?? '', vars);
  req.onRequestSpec?.(customImageRequestSpec(proto, rendered, render(proto.submit.body ?? '', { ...vars, aspect: '__aspect__', resolution: '__resolution__', size: '__size__' }), {
    selectedAspect: 'selectedAspect' in req ? req.selectedAspect : req.aspect,
    selectedResolution: 'selectedResolution' in req ? req.selectedResolution : req.resolution,
  }));
  // 排查中转站请求体兼容性：F12 控制台可见实际渲染后的请求体（body 前 300 字符，dataURL 在后段不显示）
  console.info(
    `[imageGen:custom] POST ${render(proto.submit.url, vars)} · model=${card.model} · 参考图=${req.refImages?.length ?? 0} 张 · mask=${req.mask ? "已附带" : "无"} · body前300=${rendered.slice(0, 300)}`,
  );
  const taskImages: string[] = [];
  const final = await runCustomFlow(proto, vars, undefined, req.signal, { submitTimeoutMs: req.timeoutMs ?? 600_000, providerId: card.id, ...(req.imageRequests ? { imageSubmitGuard: (url: string, init: RequestInit) => imageDispatchGuard(card, req, url, init), imageTasks: {
    accepted: (ids: string[]) => req[AGENT_IMAGE_DISPATCH]!.accepted(ids),
    result: async (final: unknown, last: boolean) => {
      const dispatch = req[AGENT_IMAGE_DISPATCH]!;let partial = false;
      const images = await parseImages(proto, final, async image => { await dispatch.partial([image], false);partial = true; });
      await dispatch.partial(partial ? [] : images, last);taskImages.push(...images);
    },
  } } : {}),...(req.submitGuard?{remote:{card,kind:'image' as const,req}}:{}) });
  if (req.imageRequests && final?.__agentImageTaskResults === true) return taskImages;
  const out = await parseImages(proto, final);
  if (!out.length)
    throw new Error(`协议「${proto.name}」未取到图片（路径 ${proto.resultPath}）。响应：${JSON.stringify(final).slice(0, 250)}`);
  await req[AGENT_IMAGE_DISPATCH]?.complete(out);
  return out;
}

async function prepareImageRequest(card:ModelCard,req:ImageGenReq,assertCurrent:()=>void){
  req = normalizeAgentMediaRequest(req);
  // 只改本次发送副本，保留节点参数；初始计划与总控追加任务均经过这里。
  if (!imageNegativeSupport(card).supported) {
    const negative = req.negative?.trim();
    req = { ...req, negative: undefined, ...(negative ? { prompt: req.prompt.trimEnd() + "\n" + (/[\u3400-\u9fff]/.test(req.prompt) ? "画面中不要出现：" : "Avoid: ") + negative.replace(/\s*\r?\n\s*/g, "；") } : {}) };
    if (negative) req.onResultNotice?.("该模型不支持反向提示词，已并入提示词");
  }
  if (!imageSeedSupport(card).supported) {
    if (req.seed !== undefined) req.onResultNotice?.("该模型不支持种子，未发送");
    req = { ...req, seed: undefined };
  }
  const effective = filterGptImageOptions(card, req);
  req = effective.request;
  gptImageOutputOptions(card, req);
  assertBackground(card, req);
  if (effective.notice) req.onResultNotice?.(effective.notice);
  const prepareStart = performance.now();
  req = { ...req, [IMAGE_TIMING]: { prepareMs: 0, requestMs: 0, bodyMs: 0, ...(card.protocol === "codex" || card.protocol.startsWith("custom:") ? {} : { attempts: 0 }) } };
  if (req.imageRequests && (!req.singleSubmit || !req.onRequestImages || req.submitGuard)) throw Error("原Agent图片账本缺逐笔收录或与导演提交守卫冲突，未发送");
  if (req.imageRequests) requireImageCount(card, req.n, card.protocol.startsWith("custom:") ? await resolveCustomProto(card.protocol, "image") : undefined);
  if (req.singleSubmit && !req.imageRequests && card.protocol === "gemini" && (req.n ?? 1) !== 1) throw Error("严格图片任务一次意图只允许一笔生成请求；原生Gemini多张需要逐请求账本，未提交或上传");
  req={...req,refImages:req.refImages?.slice(),...(req.submitGuard?{[REMOTE_SOURCE]:remoteInputs(req,'image'),[REMOTE_PREPARATION]:{upload:req.upload,timeoutMs:req.timeoutMs}}:{})};
  if(req.operation==="edit" && !req.refImages?.length)throw Error("编辑图片必须提供原图");
  assertCurrent();
  // 编辑工具与画布共用自动尺寸语义；不把 auto 留给服务商猜测。
  if (!(req.outputFormat === 'gif' && req.gifSize !== 'inherit') && req.refImages?.length && (!req.size || req.size === 'auto') && (!req.aspect || req.aspect === 'auto')) {
    req.signal?.throwIfAborted();
    const first = await imageDims(req.refImages[0]);
    assertCurrent();
    req.signal?.throwIfAborted();
    req = { ...req, ...resolveImageSize(card, { ...req, size: 'auto' }, first, true) };
  }
  if (req.refImages?.length) {
    const prepared = await prepareImageUpload(req.refImages, req.mask ?? req.markup, req.upload ?? { enabled: false, maxMB: 0, maxEdge: 0, maxMP: 0 }, req.signal, stage => {
      req.onProgress?.(stage);
      if (/已转成 PNG|已栅格化为 PNG/.test(stage)) req.onResultNotice?.(stage);
    });
    const { mask: overlay, ...images } = prepared;
    req = { ...req, ...images, ...(req.markup ? { markup: overlay } : { mask: overlay }) };
    assertCurrent();
  }
  req[IMAGE_TIMING]!.prepareMs = performance.now() - prepareStart;
  return req;
}
async function generatePreparedImage(card:ModelCard,req:ImageGenReq):Promise<string[]>{
  const requestStart = performance.now();
  try {
  assertBackground(card, req);
  if(req.submitGuard)assertRemoteProtocol(card,'image');
  if (card.protocol === "codex") return await (await import("../codexBridge")).codexGenerate(req);
  if (!card.model) throw new Error(`模型「${card.name}」缺少模型名称`);
  if (!card.baseUrl && card.protocol !== "gemini") throw new Error(`模型「${card.name}」缺少 Base URL`);
  const imgs = card.protocol.startsWith("custom:")
    ? await genCustom(card, req)
    : card.protocol === "gemini"
      ? await genGemini(card, req)
      : await genOpenAI(card, req);
  if (!imgs.length) throw new Error(`模型「${card.name}」没有返回图片`);
  return imgs;
  } finally {
    const timing = req[IMAGE_TIMING];
    if (timing) {
      // 这两种通道的内部提交由原执行器管理，只记录整段请求耗时。
      if (card.protocol === "codex" || card.protocol.startsWith("custom:")) timing.requestMs = performance.now() - requestStart - (timing.downloadMs ?? 0);
      timing.totalMs = timing.prepareMs + performance.now() - requestStart;
      try { req.onTiming?.({ ...timing }); } catch { /* 诊断回调不改变生成结果。 */ }
    }
  }
}
async function imageDispatchGuard(card: ModelCard, req: ImageGenReq, url: string, init: RequestInit) {
  if (!req.imageRequests || !req.onRequestImages) throw Error("缺原图片账本/收录端口，未发送");
  const dispatch = await agentImageDispatch(req.imageRequests, card.protocol, card.protocol === 'gemini' ? 1 : req.n ?? 1, url, init, req.onRequestImages);
  req[AGENT_IMAGE_DISPATCH] = dispatch;return dispatch.guard;
}
async function imageSubmit(card:ModelCard,req:ImageGenReq,url:string,init:RequestInit){
  const dispatchGuard=req.imageRequests?await imageDispatchGuard(card,req,url,init):req.submitGuard?await remoteRequestGuard(card,'image',req,url,init):undefined;
  const start = performance.now(), timing = req[IMAGE_TIMING];
  const countedGuard = dispatchGuard ? { ...dispatchGuard, onDispatch: () => { dispatchGuard.onDispatch();if (timing) timing.attempts = (timing.attempts ?? 0) + 1; } } : undefined;
  if (!dispatchGuard && timing) timing.attempts = (timing.attempts ?? 0) + 1;
  req.onProgress?.('正在发送生图请求，等待服务商响应');
  if (req.cloudRecovery) {
    const headers = new Headers(init.headers);
    headers.set("x-momo-recovery-id", req.cloudRecovery.id);
    headers.set("x-momo-recovery-space", req.cloudRecovery.space);
    init = { ...init, headers };
  }
  if (req.beforeOriginalImageSubmit) {
    await req.beforeOriginalImageSubmit();
    req.signal?.throwIfAborted();
  }
  try { return await xfetch(url,init,{timeoutMs:req.timeoutMs??600_000,providerId:card.id,...(countedGuard?{dispatchGuard:countedGuard}:{})}); }
  finally { if (timing) timing.requestMs += performance.now() - start; }
}
export function recoveredImageResults(response: unknown, card?: ModelCard) {
  return normalizeResults(response, undefined, undefined, undefined, card);
}
export async function generateImage(card:ModelCard,req:ImageGenReq):Promise<string[]>{
  if (card.protocol === 'mock' || card.id === 'momo-test') {
    if (import.meta.env?.DEV) return (await import('../dev/mockMedia')).generateMockImage(card, normalizeAgentMediaRequest(req));
    throw Error('测试服务商只在开发版可用，请换一个模型');
  }
  card=grsaiGptRoute(card);const prepared=await prepareImageRequest(card,req,()=>{req.signal?.throwIfAborted();req.submitGuard?.assertCurrent(req.submitGuard.expected!);});try { return await generatePreparedImage(card, prepared); } catch (error) {
  // 回执保存失败保守保留原submitted；不能清空它或重投生成。
  try { await prepared[AGENT_IMAGE_DISPATCH]?.fail(getImageRequestRejection(error) ? 'provider-rejected' : req.signal?.aborted ? 'canceled' : 'request-error', error); } catch { /* 原账本留待冷恢复/核对。 */ }
  throw error;
}}
export async function prepareRemoteImageSubmission(card:ModelCard,req:ImageGenReq,assertCurrent:()=>void):Promise<RemotePreparedSubmission<string[]>>{
  card=structuredClone(grsaiGptRoute(card));assertRemoteProtocol(card,'image');const source={...req,refImages:req.refImages?.slice(),submitGuard:{beforeSubmit:async()=>{},assertCurrent:()=>assertCurrent(),onDispatch:()=>{},onProviderJob:async()=>{}}},prepared=await prepareImageRequest(card,source,assertCurrent);
  return captureRemote(hooks=>generatePreparedImage(card,{...prepared,submitGuard:hooks}),assertCurrent);
}
