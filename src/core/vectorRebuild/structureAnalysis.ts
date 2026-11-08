/** 显式本机视觉观察：不生成像素、不下载、不跟随默认服务，不保存原始响应。 */
import type { ModelCard, VectorRebuildDraft, VectorStructureReview } from "../types";
import { providersOfRole } from "../stores/settingsStore";
import { modelKey } from "../modelKeys";
import { xfetch } from "../services/http";
import { streamOllamaChat } from "../services/ollama";
import { VECTOR_STRUCTURE_PLAN_SCHEMA, VECTOR_STRUCTURE_PLAN_SYSTEM } from "./structurePlan";
import { createVectorStructureReview, normalizeVectorStructureReview } from "./structureReview";

export const VECTOR_STRUCTURE_ANALYSIS_TIMEOUT_MS = 60_000;
const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$/;
const SAFE_FAILURES = new Set([
  "本机观察支持16MB以内PNG/JPEG/WebP原图；不自动改像素，仍可人工校对",
  "本机模型未安装、服务不可用或信息无效；未下载模型，仍可人工校对",
  "所选已安装本机模型未声明视觉能力；请选择视觉模型或人工校对",
  "本机结构观察输出超预算，旧校对已保留；可人工继续",
  "本机结构观察调用失败，旧校对已保留；未切换服务，可人工继续",
  "本机结构观察未完整结束，旧校对已保留；请重试或人工继续",
  "本机结构观察不符合结构规范，旧校对已保留；请人工检查后继续",
  "本机结构观察的模型配置已变化，已拒绝迟到结果",
  "结构观察期间原图实际内容变化，已拒绝迟到结果",
  "保存的原图内容已变化，请重新导入原图",
  "源图内容或版本已变化，请重新打开",
]);
/** 未知边界错误只分类，不能把原图URL、服务端回包或任意异常正文写进UI/日志。 */
export function vectorStructureFailureMessage(error: unknown): string {
  return error instanceof Error && SAFE_FAILURES.has(error.message) ? error.message : "本机结构观察失败，原图与旧校对已保留；请检查本机服务或人工继续";
}
/** 精确从已配置列表取显式复合键；resolveModelCard的缺省回退不适用于此入口。 */
export function configuredVectorStructureModel(key: string | undefined): ModelCard {
  if (!key || !key.includes("::")) throw Error("请显式选择已配置的本机Ollama视觉模型；不会使用默认或远程服务");
  const matches = providersOfRole("chat").flatMap(p => (p.models.chat?.models ?? []).filter(m => modelKey(p.id, m) === key).map(model => ({ id: p.id, role: "chat" as const, name: p.name, protocol: p.models.chat!.protocol, baseUrl: p.baseUrl, apiKey: "", model })));
  if (matches.length !== 1) throw Error("所选模型不在唯一有效配置中，请重新选择本机模型；不会换服务");
  const card = matches[0];
  let url: URL;
  try { url = new URL(card.baseUrl); } catch { throw Error("本机模型地址无效；仍可人工校对"); }
  if (card.protocol !== "ollama" || !["http:", "https:"].includes(url.protocol) || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname.toLowerCase()) || url.username || url.password || url.search || url.hash || !/^\/(?:v1\/?)?$/.test(url.pathname)) throw Error("结构观察只支持回环地址的本机Ollama；不会调用远程模型，仍可人工校对");
  if (!MODEL_NAME.test(card.model) || card.model.includes("://")) throw Error("本机模型名无效；请在模型配置中检查，仍可人工校对");
  return { ...card, baseUrl: url.origin + url.pathname.replace(/\/+$/, "") };
}
export function assertVectorStructureModel(key: string, frozen: ModelCard): void {
  const current = configuredVectorStructureModel(key);
  if (current.id !== frozen.id || current.model !== frozen.model || current.protocol !== frozen.protocol || current.baseUrl !== frozen.baseUrl) throw Error("本机结构观察的模型配置已变化，已拒绝迟到结果");
}

/** 即使宿主不遵守signal也立即结束等待；迟到promise仍有处理器，不挂接任何数据。 */
function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason ?? new DOMException("已取消", "AbortError"));
    promise.then(value => { signal.removeEventListener("abort", abort); resolve(value); }, error => { signal.removeEventListener("abort", abort); reject(error); });
    if (signal.aborted) abort(); else signal.addEventListener("abort", abort, { once: true });
  });
}
async function boundedShow(response: Response, signal: AbortSignal): Promise<unknown> {
  if (!response.body) throw Error("本机模型信息无响应体");
  const reader = response.body.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await abortable(reader.read(), signal);
      if (done) break;
      size += value.length;
      if (size > 524288) throw Error("本机模型信息超过预算");
      chunks.push(value);
    }
    const joined = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.length; }
    return JSON.parse(new TextDecoder().decode(joined));
  } finally { void reader.cancel().catch(() => {}); reader.releaseLock(); }
}
function imageInput(bytes: Uint8Array): string {
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => bytes[i] === n);
  const jpeg = bytes[0] === 255 && bytes[1] === 216;
  const webp = new TextDecoder().decode(bytes.subarray(0, 4)) === "RIFF" && new TextDecoder().decode(bytes.subarray(8, 12)) === "WEBP";
  if (!bytes.length || bytes.length > 16 * 1024 * 1024 || !png && !jpeg && !webp) throw Error("本机观察支持16MB以内PNG/JPEG/WebP原图；不自动改像素，仍可人工校对");
  let binary = "";
  for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return `data:image/${png ? "png" : jpeg ? "jpeg" : "webp"};base64,${btoa(binary)}`;
}
/** 调用方已占现有slot并冻结实际原图；不创建任务、队列或自动确认。 */
export async function observeVectorStructure(key: string, card: ModelCard, bytes: Uint8Array, source: VectorRebuildDraft["source"], signal: AbortSignal, previous?: VectorStructureReview): Promise<VectorStructureReview> {
  signal.throwIfAborted(); assertVectorStructureModel(key, card);
  const image = imageInput(bytes);
  let info: unknown;
  try {
    const response = await abortable(xfetch(`${card.baseUrl.replace(/\/v1$/, "")}/api/show`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: card.model, verbose: false }), signal, redirect: "error" }, { timeoutMs: 10_000, metadataOnly: true }), signal);
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      throw Error("模型未安装或不可用");
    }
    info = await boundedShow(response, signal);
  } catch { signal.throwIfAborted(); throw Error("本机模型未安装、服务不可用或信息无效；未下载模型，仍可人工校对"); }
  if (!info || typeof info !== "object" || !Array.isArray((info as { capabilities?: unknown }).capabilities) || !(info as { capabilities: unknown[] }).capabilities.includes("vision")) throw Error("所选已安装本机模型未声明视觉能力；请选择视觉模型或人工校对");
  signal.throwIfAborted(); assertVectorStructureModel(key, card);
  let result: Awaited<ReturnType<typeof streamOllamaChat>>;
  let budgetError = false;
  try {
    result = await abortable(streamOllamaChat(card, [{ role: "user", text: `仅观察这张冻结原图，尺寸${source.width}×${source.height}。框按当前原图归一化；只描述可见结构，无法确定的部分列入uncertain，交人工校对。`, images: [image] }], {
      system: VECTOR_STRUCTURE_PLAN_SYSTEM, jsonSchema: VECTOR_STRUCTURE_PLAN_SCHEMA, think: false, numPredict: 4096, headerTimeoutMs: VECTOR_STRUCTURE_ANALYSIS_TIMEOUT_MS, metadataOnly: true, redirect: "error", signal,
      onText: full => { if (full.length > 32768) { budgetError = true; throw Error("正文超预算"); } },
      onReasoning: full => { if (full.length > 4096) { budgetError = true; throw Error("思考超预算"); } },
    }), signal);
  } catch { signal.throwIfAborted(); throw Error(budgetError ? "本机结构观察输出超预算，旧校对已保留；可人工继续" : "本机结构观察调用失败，旧校对已保留；未切换服务，可人工继续"); }
  signal.throwIfAborted(); assertVectorStructureModel(key, card);
  if (result.completion.complete !== true || result.completion.doneReason !== "stop" || result.completion.invalidFields?.length || !result.text.trim() || result.text.length > 32768) throw Error("本机结构观察未完整结束，旧校对已保留；请重试或人工继续");
  try {
    const review = createVectorStructureReview(result.text, source, previous);
    const checked = normalizeVectorStructureReview({ ...review, origin: { kind: "local-ollama", model: card.model, observedAt: Date.now() } }, source);
    if (!checked) throw Error("观察记录无效");
    return checked;
  } catch { throw Error("本机结构观察不符合结构规范，旧校对已保留；请人工检查后继续"); }
}
