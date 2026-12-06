import { comfyOutputSegments, localComfyHost } from "./comfyOutput";
import { readErrorBody, trimBase, xfetch } from "./services/http";

/**
 * T5 第四引擎「生成式矢量（Unlimited-SVG）」的本机 ComfyUI 核心。
 * 严格对标 comfyVosr2.ts：只连无凭据的本机环回 ComfyUI，内置不可变 4 节点工作流
 * （LoadImage → CLIPLoader → UnlimitedSVG_ImageToSVG → SaveSVGNode），不自建下载器、不换引擎、不自动重试。
 */

export const UNLIMITED_SVG_TEMPLATE_ID = "momo-unlimited-svg-local";
/** 默认触发词最稳；填长篇要求可能让模型报错 */
export const UNLIMITED_SVG_DEFAULT_PROMPT = "<image> SVG:";
export const UNLIMITED_SVG_DEFAULT_TOKENS = 16384;
export const UNLIMITED_SVG_DEFAULT_IMAGE_SIZE = 2048;
export const UNLIMITED_SVG_PREFERRED_MODEL = "unlimited_svg_bf16.safetensors";
export const UNLIMITED_SVG_REQUIRED_NODES = ["LoadImage", "CLIPLoader", "UnlimitedSVG_ImageToSVG", "SaveSVGNode"] as const;
/** 整轮（上传 + 排队 + 推理 + 取回）等待上限 */
export const UNLIMITED_SVG_TIMEOUT_MS = 600_000;
/** 取回 SVG 文本的体积上限，与 svgAudit 的预算一致 */
export const UNLIMITED_SVG_MAX_SVG_BYTES = 64 * 1024 * 1024;

export type UnlimitedSvgConfig = {
  /** subject-crop：透明图自动取主体紧边界再映射回原画布；full：整图直接送入 */
  scope: "subject-crop" | "full";
  /** 训练分辨率 2048（推荐）；1280 / 1024 更快但可能裁切或丢细节 */
  imageSize: 2048 | 1280 | 1024;
  /** 输出长度预算，过小会截断图形 */
  maxTokens: number;
  /** 只移除覆盖画布 ≥95% 的纯白背景，不误删前景白块 */
  removeWhiteBg: boolean;
  /** 本机已装权重文件名；缺省由预检结果提供 */
  modelName?: string;
  /** 0 为贪心解码，结果稳定 */
  temperature: number;
  seed: number;
  cropToAspect: boolean;
  autoCloseSvg: boolean;
  topP: number;
  topK: number;
  repetitionPenalty: number;
  noRepeatNgramSize: number;
  prompt: string;
};

export type UnlimitedSvgInput = Partial<UnlimitedSvgConfig> | null | undefined;

const inRange = (value: unknown, min: number, max: number): value is number => typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
const intIn = (value: unknown, min: number, max: number): value is number => inRange(value, min, max) && Number.isInteger(value);

/** 配置规范化：越界或类型不对的项回退默认值；modelName 空串视为未选。 */
export function normalizeUnlimitedSvgConfig(input?: UnlimitedSvgInput): UnlimitedSvgConfig {
  const value = input ?? {};
  const bool = (raw: unknown, fallback: boolean) => (typeof raw === "boolean" ? raw : fallback);
  const scope = value.scope === "full" ? "full" : "subject-crop";
  return {
    scope,
    imageSize: value.imageSize === 1280 || value.imageSize === 1024 ? value.imageSize : 2048,
    maxTokens: intIn(value.maxTokens, 64, 32768) ? value.maxTokens : UNLIMITED_SVG_DEFAULT_TOKENS,
    // 去白底默认只对透明主体裁切开启：整图里的白色往往是设计的一部分
    removeWhiteBg: bool(value.removeWhiteBg, scope === "subject-crop"),
    modelName: typeof value.modelName === "string" && value.modelName.trim() ? value.modelName.trim() : undefined,
    temperature: inRange(value.temperature, 0, 2) ? value.temperature : 0,
    seed: Number.isSafeInteger(value.seed) && (value.seed as number) >= 0 ? (value.seed as number) : 0,
    cropToAspect: bool(value.cropToAspect, true),
    autoCloseSvg: bool(value.autoCloseSvg, true),
    topP: inRange(value.topP, 0, 1) ? value.topP : 1,
    topK: intIn(value.topK, 0, 1000) ? value.topK : 0,
    repetitionPenalty: inRange(value.repetitionPenalty, 0.5, 2) ? value.repetitionPenalty : 1,
    noRepeatNgramSize: intIn(value.noRepeatNgramSize, 0, 64) ? value.noRepeatNgramSize : 0,
    prompt: typeof value.prompt === "string" && value.prompt.length <= 4096 ? value.prompt : UNLIMITED_SVG_DEFAULT_PROMPT,
  };
}

/** Unlimited-SVG 专用服务地址：仅无凭据、无路径/查询/片段的 HTTP(S) 环回地址；返回去掉尾斜杠的标准地址。 */
export function assertUnlimitedSvgLocalHost(host: string): string {
  let url: URL;
  try {
    const value = (host ?? "").trim();
    if (!value) throw new Error();
    url = new URL(/^https?:\/\//i.test(value) ? value : `http://${value}`);
  } catch {
    throw new Error("Unlimited-SVG 需要有效的本机 ComfyUI 地址");
  }
  if (!localComfyHost(url.toString()) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Unlimited-SVG 仅允许无凭据、无路径和查询参数的 HTTP(S) 环回 ComfyUI 地址（localhost/127.0.0.1/[::1]）");
  }
  return trimBase(url.origin);
}

export type ComfyApiNode = { class_type: string; inputs: Record<string, unknown>; _meta: { title: string } };
export type UnlimitedSvgWorkflow = Record<string, ComfyApiNode>;
export const UNLIMITED_SVG_SOURCE_NODE_ID = "1";
export const UNLIMITED_SVG_MODEL_NODE_ID = "2";
export const UNLIMITED_SVG_GENERATE_NODE_ID = "3";
export const UNLIMITED_SVG_OUTPUT_NODE_ID = "4";
export const UNLIMITED_SVG_FILENAME_PREFIX = "svg/MOMO_UnlimitedSVG";

/**
 * 构造 ComfyUI API prompt 格式的 4 节点工作流（对齐秋叶 ComfyUI-图片转SVG.json 与插件节点定义）。
 * control_after_generate 是前端专用控件，后端输入表里没有它，API 格式不发送；种子固定由 seed 决定。
 */
export function createUnlimitedSvgTemplate(cfg: UnlimitedSvgConfig, uploadedImageName: string, modelName: string): UnlimitedSvgWorkflow {
  const config = normalizeUnlimitedSvgConfig(cfg);
  const model = (modelName ?? "").trim();
  if (!model) throw new Error("请先选择 Unlimited-SVG 权重文件（如 unlimited_svg_bf16.safetensors）");
  const image = (uploadedImageName ?? "").trim();
  if (!image || /[\\/\u0000]/.test(image) || image.startsWith(".")) throw new Error("上传到 ComfyUI 的图片文件名无效");
  return {
    [UNLIMITED_SVG_SOURCE_NODE_ID]: { class_type: "LoadImage", inputs: { image }, _meta: { title: "原图与透明通道" } },
    [UNLIMITED_SVG_MODEL_NODE_ID]: { class_type: "CLIPLoader", inputs: { clip_name: model, type: "stable_diffusion", device: "default" }, _meta: { title: "载入 Unlimited-SVG 模型" } },
    [UNLIMITED_SVG_GENERATE_NODE_ID]: {
      class_type: "UnlimitedSVG_ImageToSVG",
      inputs: {
        model: [UNLIMITED_SVG_MODEL_NODE_ID, 0],
        image: [UNLIMITED_SVG_SOURCE_NODE_ID, 0],
        // 透明通道作为 mask 送入（1.0 = 透明），模型按白底补边，透明主体不会带出黑边
        mask: [UNLIMITED_SVG_SOURCE_NODE_ID, 1],
        temperature: config.temperature,
        max_tokens: config.maxTokens,
        seed: config.seed,
        top_p: config.topP,
        top_k: config.topK,
        repetition_penalty: config.repetitionPenalty,
        no_repeat_ngram_size: config.noRepeatNgramSize,
        image_size: config.imageSize,
        prompt: config.prompt,
        auto_close_svg: config.autoCloseSvg,
        crop_to_aspect: config.cropToAspect,
      },
      _meta: { title: "图片转可编辑 SVG" },
    },
    [UNLIMITED_SVG_OUTPUT_NODE_ID]: { class_type: "SaveSVGNode", inputs: { svg: [UNLIMITED_SVG_GENERATE_NODE_ID, 0], filename_prefix: UNLIMITED_SVG_FILENAME_PREFIX }, _meta: { title: "保存 SVG" } },
  };
}

/** 可注入的请求函数：只接受字符串地址（单测注入 mock，生产走统一 xfetch）。 */
export type ComfyFetcher = (url: string, init?: RequestInit) => Promise<Response>;
const defaultFetcher: ComfyFetcher = (url, init) => xfetch(url, init, { timeoutMs: 120_000, metadataOnly: true });

function localRequest(fetcher: ComfyFetcher = defaultFetcher): ComfyFetcher {
  return (url, init) => fetcher(url, { ...init, credentials: "omit", redirect: "error" });
}

export type UnlimitedSvgProbe = {
  online: boolean;
  nodesReady: boolean;
  missingNodes: string[];
  /** CLIPLoader 里匹配 unlimited_svg*.safetensors 的全部权重（首选 bf16 排最前） */
  models: string[];
  defaultModel?: string;
  ready: boolean;
  message: string;
};

/** 取 /object_info 里某个节点某个下拉输入的全部选项（兼容 [选项数组, 附加信息] 与纯数组两种返回）。 */
function objectInfoList(info: Record<string, unknown>, node: string, input: string): string[] {
  const spec = info[node];
  if (!spec || typeof spec !== "object") return [];
  const tuple = (spec as { input?: { required?: Record<string, unknown> } }).input?.required?.[input];
  if (!Array.isArray(tuple)) return [];
  const list = tuple.find(item => Array.isArray(item));
  return (list ?? tuple).filter((item): item is string => typeof item === "string");
}

/** 从 CLIPLoader 的可选权重里筛出 Unlimited-SVG 权重；首选 unlimited_svg_bf16.safetensors，其余按名称排序。 */
export function listUnlimitedSvgModels(clipNames: string[]): string[] {
  const rank = (name: string) => (name.toLowerCase() === UNLIMITED_SVG_PREFERRED_MODEL ? 0 : 1);
  return clipNames.filter(name => /unlimited_svg.*\.safetensors$/i.test(name)).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/**
 * 本机环境预检（开工前零猜谜）：读 /object_info 精确核对 4 个必需节点，并从 CLIPLoader 的权重列表筛出模型。
 * 分别区分「ComfyUI 未启动」「缺少插件 ComfyUI-UnlimitedSVG」「缺少输出节点」「缺少权重」；地址非法不抛错，只回报诊断。
 */
export async function probeUnlimitedSvgEnvironment(host: string, signal?: AbortSignal, fetcher?: ComfyFetcher): Promise<UnlimitedSvgProbe> {
  const offline = (message: string): UnlimitedSvgProbe => ({ online: false, nodesReady: false, missingNodes: [...UNLIMITED_SVG_REQUIRED_NODES], models: [], ready: false, message });
  let base: string;
  try { base = assertUnlimitedSvgLocalHost(host); } catch (error) { return offline(error instanceof Error ? error.message : String(error)); }
  let info: Record<string, unknown>;
  signal?.throwIfAborted();
  try {
    const response = await localRequest(fetcher)(`${base}/object_info`, { signal });
    if (!response.ok) return offline(`本机 ComfyUI 返回 HTTP ${response.status}，请确认服务正常后重试`);
    info = (await response.json()) as Record<string, unknown>;
    signal?.throwIfAborted();
  } catch (error) {
    if (signal?.aborted) throw error;
    return offline("本机 ComfyUI 未启动或地址不通：请先启动 ComfyUI，再回到这里重新检测");
  }
  if (!info || typeof info !== "object" || Array.isArray(info)) return offline("本机 ComfyUI 的 /object_info 返回内容异常，无法预检节点");
  const missingNodes = UNLIMITED_SVG_REQUIRED_NODES.filter(name => {
    const node = info[name];
    return !node || typeof node !== "object" || Array.isArray(node);
  });
  const models = listUnlimitedSvgModels(objectInfoList(info, "CLIPLoader", "clip_name"));
  const defaultModel = models[0];
  const nodesReady = missingNodes.length === 0;
  let message = "环境就绪";
  if (missingNodes.includes("UnlimitedSVG_ImageToSVG")) message = "缺少插件 ComfyUI-UnlimitedSVG：请把插件文件夹放入 ComfyUI 的 custom_nodes/ 目录后重启 ComfyUI";
  else if (missingNodes.includes("SaveSVGNode")) message = "缺少输出节点 SaveSVGNode：请升级 ComfyUI 或 ComfyUI-UnlimitedSVG 插件，或核对输出节点后重试";
  else if (!nodesReady) message = `缺少节点：${missingNodes.join("、")}，请核对 ComfyUI 版本与插件`;
  else if (!defaultModel) message = `缺少权重 ${UNLIMITED_SVG_PREFERRED_MODEL}：请把权重文件放入 ComfyUI 的 models/clip/ 目录后重启`;
  return { online: true, nodesReady, missingNodes, models, defaultModel, ready: nodesReady && !!defaultModel, message };
}

export type UnlimitedSvgProgress = { stage: "upload" | "queued" | "running" | "done"; message: string; elapsedMs: number; queuePosition?: number };
export type UnlimitedSvgRunArgs = {
  host: string;
  /** 预处理（裁切/补边）后的 PNG 字节 */
  png: Uint8Array;
  config: UnlimitedSvgInput;
  /** 预检选中的权重文件名 */
  modelName: string;
  fileName?: string;
  clientId?: string;
  fetch?: ComfyFetcher;
  timeoutMs?: number;
  pollMs?: number;
  signal?: AbortSignal;
  onProgress?: (progress: UnlimitedSvgProgress) => void;
};
export type UnlimitedSvgRunResult = { svg: string; promptId: string; filename: string; subfolder: string; elapsedMs: number };

const looksLikeSvg = (text: unknown): text is string => typeof text === "string" && /^\s*(<\?xml|<svg[\s/>])/i.test(text);

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => { clearTimeout(timer); reject(signal?.reason ?? new DOMException("已取消", "AbortError")); };
    const timer = setTimeout(() => { signal?.removeEventListener("abort", onAbort); resolve(); }, ms);
    if (signal) {
      if (signal.aborted) { clearTimeout(timer); onAbort(); return; }
      signal.addEventListener("abort", onAbort, { once: true });
    }
  });
}

/** 取消只删本任务的排队项；确认本任务正在执行时才发送带 prompt_id 的中断。 */
async function stopUnlimitedSvgJob(base: string, promptId: string, fetcher: ComfyFetcher): Promise<void> {
  const signal = AbortSignal.timeout(3000);
  const post = (path: string, body: object) => fetcher(`${base}/${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal,
  });
  try { await post("queue", { delete: [promptId] }); } catch { /* 仍可查询正在执行的任务 */ }
  try {
    const response = await fetcher(`${base}/queue`, { signal });
    if (!response.ok) return;
    const queue = (await response.json()) as { queue_running?: unknown[] };
    if (Array.isArray(queue?.queue_running) &&
      queue.queue_running.some(item => Array.isArray(item) && item[1] === promptId)) {
      await post("interrupt", { prompt_id: promptId });
    }
  } catch { /* 服务不可用或任务已结束 */ }
}

type HistoryEntry = { status?: { status_str?: string; messages?: unknown[] }; outputs?: Record<string, Record<string, unknown>> };

function executionError(entry: HistoryEntry): Error {
  const messages = Array.isArray(entry.status?.messages) ? entry.status!.messages : [];
  const detail = messages.find(item => Array.isArray(item) && item[0] === "execution_error") as [string, { node_id?: string; node_type?: string; exception_type?: string; exception_message?: string }] | undefined;
  const info = detail?.[1];
  const text = info?.exception_message ? `${info.exception_message}` : JSON.stringify(messages).slice(0, 400);
  const hint = /out of memory|cuda error|oom/i.test(text) ? "；显存不足：请关闭其他占用显卡的任务，或降低 image_size / max_tokens 后重试" : "";
  return new Error(`ComfyUI 执行失败：${text.slice(0, 600)}${info?.node_type ? `（节点 ${info.node_id ?? "?"} ${info.node_type}）` : ""}${hint}`);
}

/** 从历史记录取回 SVG：优先内联文本（svg_text），其次 SaveSVGNode 落盘文件经 /view 读取。 */
async function extractSvg(base: string, entry: HistoryEntry, signal: AbortSignal | undefined, fetcher: ComfyFetcher): Promise<{ svg: string; filename: string; subfolder: string }> {
  const outputs = entry.outputs ?? {};
  // 先取内联文本：svg_text 是净化后的 <svg>…</svg>；raw_text 是未闭合的原始解码文本，只作兜底。
  for (const output of Object.values(outputs)) {
    if (!output || typeof output !== "object") continue;
    const inline = Array.isArray(output.svg_text) ? output.svg_text.find(looksLikeSvg) : output.svg_text;
    if (looksLikeSvg(inline) && inline.length <= UNLIMITED_SVG_MAX_SVG_BYTES) return { svg: inline, filename: "", subfolder: "" };
  }
  const files: Array<{ filename?: unknown; subfolder?: unknown; type?: unknown }> = [];
  let rawFallback = "";
  for (const output of Object.values(outputs)) {
    if (!output || typeof output !== "object") continue;
    for (const value of Object.values(output)) {
      for (const item of Array.isArray(value) ? value : [value]) {
        if (looksLikeSvg(item) && item.length <= UNLIMITED_SVG_MAX_SVG_BYTES) rawFallback ||= item;
        if (item && typeof item === "object" && "filename" in item) files.push(item as { filename: unknown });
      }
    }
  }
  for (const file of files) {
    if (typeof file?.filename !== "string" || !/\.svg$/i.test(file.filename)) continue;
    const subfolder = typeof file.subfolder === "string" ? file.subfolder : "";
    const type = file.type === "temp" ? "temp" : "output";
    comfyOutputSegments({ filename: file.filename, subfolder, type });
    const query = new URLSearchParams({ filename: file.filename, subfolder, type });
    const response = await fetcher(`${base}/view?${query}`, { signal });
    if (!response.ok) throw new Error(`读取 ComfyUI 生成的 SVG 失败（HTTP ${response.status}）：${await readErrorBody(response)}`);
    const svg = await response.text();
    if (!looksLikeSvg(svg)) throw new Error("ComfyUI 落盘的 SVG 文件内容无效");
    return { svg, filename: file.filename, subfolder };
  }
  // 既没有内联净化文本也没有落盘文件时，才退回原始解码文本（是否完整交给后处理质检门禁）。
  if (rawFallback) return { svg: rawFallback, filename: "", subfolder: "" };
  throw new Error("ComfyUI 已执行完成，但没有返回 SVG：请确认 SaveSVGNode 已连接 UnlimitedSVG_ImageToSVG 的 svg 输出，或降低 max_tokens 后重试");
}

/** 上传 PNG → 提交 /prompt → 轮询 /history → 取回原始 SVG 文本；全程受统一截止时间和取消信号约束。 */
export async function runUnlimitedSvgViaComfy(args: UnlimitedSvgRunArgs): Promise<UnlimitedSvgRunResult> {
  const base = assertUnlimitedSvgLocalHost(args.host);
  const config = normalizeUnlimitedSvgConfig(args.config);
  const fetcher = localRequest(args.fetch);
  const timeoutMs = inRange(args.timeoutMs, 1000, 3_600_000) ? args.timeoutMs : UNLIMITED_SVG_TIMEOUT_MS;
  const pollMs = inRange(args.pollMs, 10, 60_000) ? args.pollMs : 1000;
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = args.signal ? AbortSignal.any([args.signal, timeout]) : timeout;
  if (!(args.png instanceof Uint8Array) || !args.png.length) throw new Error("没有可上传的 PNG 图片");
  const started = Date.now();
  const report = (stage: UnlimitedSvgProgress["stage"], message: string, extra: { queuePosition?: number } = {}) => {
    try { args.onProgress?.({ stage, message, elapsedMs: Date.now() - started, ...extra }); } catch { /* 进度回调异常不打断生成 */ }
  };
  signal?.throwIfAborted();
  report("upload", "上传图片到本机 ComfyUI…");
  const safeName = (args.fileName ?? `momo_unlimited_svg_${started}.png`).replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/^\.+/, "_");
  const form = new FormData();
  form.append("image", new Blob([args.png.slice().buffer as ArrayBuffer], { type: "image/png" }), /\.png$/i.test(safeName) ? safeName : `${safeName}.png`);
  form.append("type", "input");
  const upload = await fetcher(`${base}/upload/image`, { method: "POST", body: form, signal });
  if (!upload.ok) throw new Error(`上传图片到 ComfyUI 失败（HTTP ${upload.status}）：${await readErrorBody(upload)}`);
  const uploaded = (await upload.json()) as { name?: unknown };
  if (typeof uploaded?.name !== "string" || !uploaded.name) throw new Error("ComfyUI 没有返回上传后的图片名");
  const workflow = createUnlimitedSvgTemplate(config, uploaded.name, args.modelName);
  signal?.throwIfAborted();
  const submission = await fetcher(`${base}/prompt`, {
    method: "POST", headers: { "Content-Type": "application/json" }, signal,
    body: JSON.stringify({ prompt: workflow, client_id: args.clientId ?? crypto.randomUUID() }),
  });
  if (!submission.ok) throw new Error(`提交 Unlimited-SVG 工作流失败（HTTP ${submission.status}）：${await readErrorBody(submission)}`);
  const accepted = (await submission.json()) as { prompt_id?: unknown; error?: unknown; node_errors?: Record<string, unknown> } | null;
  if (!accepted || typeof accepted !== "object") throw new Error("ComfyUI 未返回 prompt_id");
  if (accepted.error) throw new Error(`ComfyUI 拒绝了工作流：${JSON.stringify(accepted.error).slice(0, 300)}`);
  if (accepted.node_errors && Object.keys(accepted.node_errors).length) throw new Error(`工作流节点参数有误：${JSON.stringify(accepted.node_errors).slice(0, 400)}`);
  if (typeof accepted.prompt_id !== "string" || !accepted.prompt_id) throw new Error("ComfyUI 未返回 prompt_id");
  const promptId = accepted.prompt_id;
  try {
    for (;;) {
      signal?.throwIfAborted();
      const historyResponse = await fetcher(`${base}/history/${encodeURIComponent(promptId)}`, { signal });
      if (!historyResponse.ok && historyResponse.status !== 404) throw new Error(`查询 ComfyUI 执行记录失败（HTTP ${historyResponse.status}）：${await readErrorBody(historyResponse)}`);
      const entry = historyResponse.ok ? ((await historyResponse.json()) as Record<string, HistoryEntry | undefined>)[promptId] : undefined;
      if (entry) {
        if (entry.status?.status_str === "error") throw executionError(entry);
        const found = await extractSvg(base, entry, signal, fetcher);
        signal.throwIfAborted();
        if (found.svg.length > UNLIMITED_SVG_MAX_SVG_BYTES || new TextEncoder().encode(found.svg).byteLength > UNLIMITED_SVG_MAX_SVG_BYTES) throw new Error("ComfyUI 返回的 SVG 超过体积预算（64MB）");
        report("done", "生成完成");
        return { ...found, promptId, elapsedMs: Date.now() - started };
      }
      // 未完成：报一次队列位置，让长耗时推理有可见进度
      let position: number | undefined;
      let running = false;
      try {
        const queueResponse = await fetcher(`${base}/queue`, { signal });
        if (queueResponse.ok) {
          const queue = (await queueResponse.json()) as { queue_running?: unknown[]; queue_pending?: unknown[] };
          running = (queue.queue_running ?? []).some(item => Array.isArray(item) && item[1] === promptId);
          position = (queue.queue_pending ?? []).findIndex(item => Array.isArray(item) && item[1] === promptId);
        }
      } catch (error) {
        if (signal?.aborted) throw error;
      }
      if (running) report("running", "正在生成矢量（推理期间占用本机显卡显存，建议不要同时跑其他大模型任务）");
      else if (position !== undefined && position >= 0) report("queued", `排队中：前面还有 ${position} 个任务`, { queuePosition: position });
      else report("queued", "已提交，等待开始");
      await abortableSleep(pollMs, signal);
    }
  } catch (error) {
    if (signal.aborted) await stopUnlimitedSvgJob(base, promptId, fetcher);
    throw error;
  }
}
