/**
 * 对话模型服务 — 多协议适配（流式 + 多模态 + 思考内容）
 *  - openai     OpenAI 兼容 /chat/completions（DeepSeek/GLM/Qwen/中转站等）
 *  - anthropic  Claude /v1/messages
 *  - gemini     Google /v1beta/models/{model}:streamGenerateContent
 *  - ollama     本地 Ollama /api/chat（NDJSON 流，支持 thinking + keep_alive）
 *  - llamacpp   本地 GGUF（llama-server，OpenAI 兼容；运行前由 ensureRunning 启动进程）
 */
import type { ChatMsg, ModelCard, PromptOutputDiagnostic } from "../types";
import { xfetch, trimBase, readErrorBody } from "./http";
import { shrinkForVision } from "../utils";
import {prepareImageReference} from '../imageUpload';
import { builtinSearchTools, anthropicWebSearchTools } from "../modelMeta";
import { ollamaCompletionDiagnostic, streamOllamaChat } from "./ollama";
import { ensureRunningFromCard, isLocalGgufCard } from "./localLlm";
import { readStreamLines, streamPayload } from "./streamLines";
import { cleanPromptOutput, hasThinkingOutput, PROMPT_OUTPUT_RULE } from "../promptOutput";
import { withModelRequestScope } from "./modelRequestScope";
import { codexKeyOrderSchemaAdapter, codexOutputSchemaIncompatibility, codexOutputSchemaTypeIncompatibility, codexStrictSchemaAdapter, sanitizeCodexOutputSchema } from "./codexOutputSchema";

export type StreamCallbacks = {
  onText?: (full: string, delta: string) => void;
  onReasoning?: (full: string, delta: string) => void;
  signal?: AbortSignal;
};

type StreamOpts = StreamCallbacks & {
  maxTokens?: number;
  /** 有状态后端的会话身份；无状态协议仍按完整消息历史续聊。 */
  conversationId?: string;
  system?: string;
  /** 使用模型请求内的服务端联网能力（GLM/混元等，按家族注入 tools 请求体） */
  builtinSearch?: boolean;
  /**
   * 禁用思考模式（创作助手的一键开关用）：
   *  - Ollama：/api/chat 下发 think:false（Qwen3 等推理模型跳过思考，不支持该参数的模型自动忽略）
   *  - 本地 GGUF（llama-server）：OpenAI 兼容层下发 chat_template_kwargs.enable_thinking=false
   *  - 其他协议：忽略（远程中转站不冒这个风险）
   */
  disableThinking?: boolean;
  /** 仅本轮明确设置本地Ollama推理；旧调用缺省行为不变，关闭优先。 */
  enableThinking?: boolean;
  /** 本地Ollama输出token上限（含模型推理），不修改模型全局配置。 */
  ollamaNumPredict?: number;
  /** 仅本轮Ollama响应头等待；总时限仍由调用方signal控制，旧调用保留90秒。 */
  ollamaHeaderTimeoutMs?: number;
  /** Ollama原生结构化输出；Codex使用严格形状与判别键传输，其他适配器保持原协议。 */
  jsonSchema?: Record<string, unknown>;
};
type StreamResult = { text: string; reasoning: string; completion?: Awaited<ReturnType<typeof streamOllamaChat>>["completion"] };

/* ---------------- SSE 流读取 ---------------- */
async function readSse(resp: Response, onData: (payload: string) => void, signal?: AbortSignal) {
  await readStreamLines(resp, (line: string) => {
    const s = line.trim();
    if (!s.startsWith("data:")) return;
    const payload = s.slice(5).trim();
    if (!payload) return;
    if (payload === "[DONE]") return true;
    const parsed = streamPayload(payload);
    onData(payload);
    return parsed?.type === "message_stop" || parsed?.candidates?.some((c: { finishReason?: string }) => !!c.finishReason);
  }, signal);
}

function splitDataUrl(dataUrl: string): { mime: string; b64: string } {
  const mime = dataUrl.match(/^data:([^;]+)/)?.[1] ?? "image/png";
  return { mime, b64: dataUrl.split(",")[1] ?? "" };
}

/* ---------------- Ollama 本地（原生 /api/chat） ---------------- */
// 签名适配：把 llm.ts 的 StreamOpts 转成 streamOllamaChat 的参数。
// builtinSearch 对 Ollama 本地模型无意义（本地模型不联网），直接忽略。
async function streamOllamaAdapter(card: ModelCard, msgs: ChatMsg[], opts: StreamOpts): Promise<StreamResult> {
  return streamOllamaChat(card, msgs, {
    onText: opts.onText,
    onReasoning: opts.onReasoning,
    signal: opts.signal,
    system: opts.system,
    // 思考开关：关闭时下发 think:false（不支持该参数的模型自动忽略）
    think: opts.disableThinking ? false : opts.enableThinking,
    numPredict: opts.ollamaNumPredict,
    headerTimeoutMs: opts.ollamaHeaderTimeoutMs,
    jsonSchema: opts.jsonSchema,
  });
}

/* ---------------- OpenAI 兼容 ---------------- */
async function streamOpenAI(card: ModelCard, msgs: ChatMsg[], opts: StreamOpts): Promise<StreamResult> {
  const apiMsgs: { role: string; content: unknown }[] = [];
  if (opts.system) apiMsgs.push({ role: "system", content: opts.system });
  for (const m of msgs) {
    if (m.images?.length) {
      apiMsgs.push({
        role: m.role,
        content: [
          ...m.images.map((url) => ({ type: "image_url", image_url: { url } })),
          { type: "text", text: m.text },
        ],
      });
    } else {
      apiMsgs.push({ role: m.role, content: m.text });
    }
  }
  const tools = opts.builtinSearch ? builtinSearchTools(card.model) : undefined;
  // 思考开关：仅对本地 GGUF（llama-server）下发 chat_template_kwargs —— 远程中转站不认识该字段，
  // 有些严格网关会 400，所以限定本地（llamacpp 分支改写后 id 仍是 local-gguf 前缀）
  const thinkingKwargs =
    opts.disableThinking && isLocalGgufCard(card) ? { chat_template_kwargs: { enable_thinking: false } } : {};
  const resp = await xfetch(`${trimBase(card.baseUrl)}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(card.apiKey ? { Authorization: `Bearer ${card.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: card.model,
      messages: apiMsgs,
      stream: true,
      ...thinkingKwargs,
      ...(tools ? { tools, tool_choice: "auto" } : {}),
    }),
    signal: opts.signal,
  }, { providerId: card.id });
  if (!resp.ok) throw Object.assign(new Error(`对话请求失败 ${resp.status}: ${await readErrorBody(resp)}`), { httpStatus: resp.status });

  let text = "";
  let reasoning = "";
  await readSse(resp, (payload) => {
    try {
      const j = JSON.parse(payload);
      const delta = j.choices?.[0]?.delta ?? {};
      const r: string = delta.reasoning_content ?? delta.reasoning ?? "";
      const t: string = delta.content ?? "";
      if (r) {
        reasoning += r;
        opts.onReasoning?.(reasoning, r);
      }
      if (t) {
        text += t;
        opts.onText?.(text, t);
      }
    } catch {
      /* 忽略无法解析的行 */
    }
  }, opts.signal);
  return { text, reasoning };
}

/* ---------------- Anthropic Claude ---------------- */
async function streamAnthropic(card: ModelCard, msgs: ChatMsg[], opts: StreamOpts): Promise<StreamResult> {
  const base = trimBase(card.baseUrl);
  const url = base.endsWith("/v1") ? `${base}/messages` : `${base}/v1/messages`;
  const apiMsgs = msgs.map((m) => ({
    role: m.role,
    content: m.images?.length
      ? [
          ...m.images.map((img) => {
            const { mime, b64 } = splitDataUrl(img);
            return { type: "image", source: { type: "base64", media_type: mime, data: b64 } };
          }),
          { type: "text", text: m.text || "。" },
        ]
      : m.text,
  }));
  // 自带联网（Anthropic 协议）：仅注入已确认支持服务端 web_search 的家族（当前为 GLM）。
  // MiniMax Anthropic 的 Web Search 是外部 MCP / 普通工具调用，不是服务端工具；Agent 改走内置 webSearch 服务。
  // 流里的 server_tool_use / web_search_tool_result 等内容块不被下面的解析处理、自然忽略，
  // 模型最终输出的 text 块照常累积
  const tools = opts.builtinSearch ? anthropicWebSearchTools(card.model) : undefined;
  const resp = await xfetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "anthropic-version": "2023-06-01",
      ...(card.apiKey ? { "x-api-key": card.apiKey, Authorization: `Bearer ${card.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: card.model,
      max_tokens: opts.maxTokens ?? 8192,
      ...(opts.system ? { system: opts.system } : {}),
      messages: apiMsgs,
      stream: true,
      ...(tools ? { tools } : {}),
    }),
    signal: opts.signal,
  }, { providerId: card.id });
  if (!resp.ok) throw Object.assign(new Error(`对话请求失败 ${resp.status}: ${await readErrorBody(resp)}`), { httpStatus: resp.status });

  let text = "";
  let reasoning = "";
  await readSse(resp, (payload) => {
    try {
      const j = JSON.parse(payload);
      if (j.type !== "content_block_delta") return;
      const d = j.delta ?? {};
      if (d.type === "thinking_delta" && d.thinking) {
        reasoning += d.thinking;
        opts.onReasoning?.(reasoning, d.thinking);
      } else if (d.type === "text_delta" && d.text) {
        text += d.text;
        opts.onText?.(text, d.text);
      }
    } catch {
      /* 忽略 */
    }
  }, opts.signal);
  return { text, reasoning };
}

/* ---------------- Google Gemini ---------------- */
function geminiBase(baseUrl: string): string {
  const base = trimBase(baseUrl || "https://generativelanguage.googleapis.com");
  return base.includes("/v1beta") ? base : `${base}/v1beta`;
}

async function streamGemini(card: ModelCard, msgs: ChatMsg[], opts: StreamOpts): Promise<StreamResult> {
  const url = `${geminiBase(card.baseUrl)}/models/${card.model}:streamGenerateContent?alt=sse&key=${encodeURIComponent(card.apiKey)}`;
  const contents = msgs.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [
      ...(m.images ?? []).map((img) => {
        const { mime, b64 } = splitDataUrl(img);
        return { inline_data: { mime_type: mime, data: b64 } };
      }),
      { text: m.text },
    ],
  }));
  const resp = await xfetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents,
      ...(opts.system ? { systemInstruction: { parts: [{ text: opts.system }] } } : {}),
    }),
    signal: opts.signal,
  }, { providerId: card.id });
  if (!resp.ok) throw Object.assign(new Error(`对话请求失败 ${resp.status}: ${await readErrorBody(resp)}`), { httpStatus: resp.status });

  let text = "";
  let reasoning = "";
  await readSse(resp, (payload) => {
    try {
      const j = JSON.parse(payload);
      for (const part of j.candidates?.[0]?.content?.parts ?? []) {
        if (!part.text) continue;
        if (part.thought) {
          reasoning += part.text;
          opts.onReasoning?.(reasoning, part.text);
        } else {
          text += part.text;
          opts.onText?.(text, part.text);
        }
      }
    } catch {
      /* 忽略 */
    }
  }, opts.signal);
  return { text, reasoning };
}

/* ---------------- 统一入口 ---------------- */
/** 全部视觉协议共用图片预处理；显式传参，避免 map 序号覆盖压缩长边。 */
export async function prepareVisionMessages(msgs: ChatMsg[]): Promise<ChatMsg[]> {
  return Promise.all(msgs.map(async m => m.images?.length
    ? { ...m, images: await Promise.all(m.images.map(async src => {
      let rasterized = false;
      const prepared = await prepareImageReference(src, { enabled: false, maxEdge: 1600, maxMP: 0, maxMB: 0 }, undefined, () => { rasterized = true; });
      return rasterized ? prepared : shrinkForVision(prepared);
    })) }
    : m));
}
export async function chatStream(card: ModelCard, msgs: ChatMsg[], opts: StreamOpts = {}): Promise<StreamResult> {
  return withModelRequestScope({ model: `${card.id}::${card.model}`, protocol: card.protocol, system: opts.system, messages: msgs.map(m => ({ role: m.role, text: m.text, imageCount: m.images?.length ?? 0 })) }, () => chatStreamRequest(card, msgs, opts));
}

async function chatStreamRequest(card: ModelCard, msgs: ChatMsg[], opts: StreamOpts): Promise<StreamResult> {
  if (card.protocol === "codex") {
    const { codexText } = await import("../codexBridge");
    const messages = await prepareVisionMessages(msgs);
    const reason = opts.jsonSchema === undefined ? undefined : codexOutputSchemaIncompatibility(opts.jsonSchema);
    const adapter = reason ? codexStrictSchemaAdapter(opts.jsonSchema) : undefined;
    const transportSchema = adapter ? adapter.schema : reason ? undefined : opts.jsonSchema;
    const keyOrder = transportSchema === undefined ? undefined : codexKeyOrderSchemaAdapter(transportSchema);
    const sanitized = keyOrder === undefined ? undefined : sanitizeCodexOutputSchema(keyOrder.schema);
    const transportReason = sanitized === undefined ? undefined : codexOutputSchemaIncompatibility(sanitized) ?? codexOutputSchemaTypeIncompatibility(sanitized);
    const outputSchema = transportReason ? undefined : sanitized;
    if (reason && !adapter && import.meta.env.DEV) console.debug(`[Codex结构化输出] 未传outputSchema：${reason}`);
    if (transportReason && import.meta.env.DEV) console.debug(`[Codex结构化输出] 未传outputSchema：${transportReason}`);
    const structured = opts.jsonSchema !== undefined;
    const system = structured ? [opts.system, "只输出单行紧凑 JSON，不要缩进或换行"].filter(Boolean).join("\n\n") : opts.system;
    const controller = new AbortController(), signal = structured && opts.signal ? AbortSignal.any([opts.signal, controller.signal]) : opts.signal ?? controller.signal;
    let full = "", consecutiveWhitespace = 0, lastContentAt: number | undefined, finished = false;
    let timer: ReturnType<typeof setTimeout> | undefined, loopError: (Error & { code: string; modelResponseText: string }) | undefined;
    let rejectLoop: ((error: Error) => void) | undefined;
    const loopFailure = structured ? new Promise<never>((_, reject) => { rejectLoop = reject; }) : undefined;
    const clearTimer = () => { if (timer !== undefined) clearTimeout(timer); timer = undefined; };
    const stopLoop = () => {
      if (finished || signal.aborted || loopError) return;
      loopError = Object.assign(Error("模型输出陷入空白循环，已停止等待"), { code: "CODEX_STRUCTURED_OUTPUT_WHITESPACE_LOOP", modelResponseText: full });
      // 已收到的无效输出与主动停止/网络中断分开；桥接取消尚未返回时也立即交回调用方。
      rejectLoop?.(loopError);
      controller.abort(loopError);
    };
    const inspectWhitespace = (delta: string) => {
      const now = Date.now();
      for (const part of delta.match(/\s+|\S+/g) ?? []) {
        if (/^\s/.test(part)) {
          consecutiveWhitespace += part.length;
          lastContentAt ??= now;
          if (consecutiveWhitespace >= 400) { stopLoop(); return; }
        } else { consecutiveWhitespace = 0; lastContentAt = now; }
      }
      clearTimer();
      // 没有输出、或仅在等待下一段正文时不启用此计时器，保留原超时语义。
      if (consecutiveWhitespace > 0) {
        if (now - lastContentAt! >= 20_000) stopLoop();
        else timer = setTimeout(stopLoop, 20_000 - (now - lastContentAt!));
      }
    };
    let result: Awaited<ReturnType<typeof codexText>>;
    signal.addEventListener("abort", clearTimer, { once: true });
    try {
      const pending = codexText({ mode: "chat", conversationId: opts.conversationId, system, messages, ...(outputSchema !== undefined ? { outputSchema } : {}) }, signal, event => {
        if (finished || loopError || signal.aborted || !event.delta) return;
        full += event.delta;
        if (structured) inspectWhitespace(event.delta);
        if (!loopError) opts.onText?.(full, event.delta);
      });
      result = await (loopFailure ? Promise.race([pending, loopFailure]) : pending);
      if (loopError) throw loopError;
    } catch (error) {
      throw loopError ?? error;
    } finally {
      finished = true; clearTimer(); signal.removeEventListener("abort", clearTimer);
    }
    if (keyOrder && outputSchema !== undefined) {
      let value: unknown, parsed = false;
      try { value = JSON.parse(result.text); parsed = true; } catch { /* 非JSON保留原文，由调用方报错。 */ }
      if (parsed) {
        const restored = keyOrder.restore(value);
        const text = JSON.stringify(adapter ? adapter.restore(restored) : restored) ?? result.text;
        opts.onText?.(text, "");
        return { text, reasoning: "" };
      }
    }
    if (result.text !== full) opts.onText?.(result.text, "");
    return { text: result.text, reasoning: "" };
  }
  // 本地 GGUF：对话前确保 llama-server 已运行，动态注入 baseUrl（OpenAI 兼容协议走 streamOpenAI）
  if (isLocalGgufCard(card) || card.protocol === "llamacpp") {
    const baseUrl = await ensureRunningFromCard(card);
    card = { ...card, protocol: "openai", baseUrl: `${baseUrl}/v1`, apiKey: "local" };
  }
  if (!card.baseUrl && card.protocol !== "gemini") throw new Error(`模型「${card.name}」缺少 Base URL`);
  if (!card.model) throw new Error(`模型「${card.name}」缺少模型名称`);
  // 视觉输入压缩：大图先降采样再发，避免触发各协议的图片大小上限（如 10MB 报 400）
  const shrunk = await prepareVisionMessages(msgs);
  // ollama 的 system 透传（原生协议走 messages[0]=system，由 streamOllamaChat 内部处理）
  const run =
    card.protocol === "anthropic" ? streamAnthropic
    : card.protocol === "gemini" ? streamGemini
    : card.protocol === "ollama" ? streamOllamaAdapter
    : streamOpenAI;
  const result = await run(card, shrunk, opts);
  if (!result.text && !result.reasoning)
    throw Object.assign(new Error(`模型「${card.name}」没有返回内容（请检查 Base URL / 模型名 / 协议是否匹配）${ollamaCompletionDiagnostic(result.completion)}`), result.completion ? { completion: result.completion, modelResponseText: result.text } : {});
  return result;
}

/** 一句话工具调用（内部仍走流式） */
export async function chatOnce(card: ModelCard, system: string, user: string): Promise<string> {
  const { text } = await chatStream(card, [{ role: "user", text: user }], { system });
  return text.trim();
}

/** 提示词加工只交付最终正文：缓冲完整响应，思考内容不进入输入框或节点结果。 */
export async function chatPromptResult(card: ModelCard, msgs: ChatMsg[], system: string, signal?: AbortSignal, onDiagnostic?: (report: PromptOutputDiagnostic) => void): Promise<string> {
  const result = await chatStream(card, msgs, { system: `${system}\n\n${PROMPT_OUTPUT_RULE}`, disableThinking: true, signal });
  const text = cleanPromptOutput(result.text);
  onDiagnostic?.({ reasoningChars: result.reasoning.length, removedThinking: hasThinkingOutput(result.text), outputChars: text.length });
  return text;
}

export const OPTIMIZE_SYSTEM = `你是一位顶级 AI 绘画提示词专家。用户会给你一段绘画意图或粗糙提示词，请把它优化为一段高质量的中文绘画提示词：补充主体细节、构图、光影、风格、质感、镜头信息；保持原意；只输出优化后的提示词本身，不要任何解释。`;
