import type { ImageGenReq } from '../services/imageGen';
import type { ImageEditExecutionResult } from './derivedCapabilities/types';
import { paidImageEditOperations, resolvePaidOutpaint, validatePaidImageEdit, type PaidEditBox } from './derivedCapabilities/paidImageEdit';
import { buildInpaintEditRequest, buildOutpaintEditRequest } from '../paidImageEditCore';
import { composeInpaint, composeOutpaint, editComposePlan } from '../maskCanvas';
import { pixelsPng, readImagePixels, type ImagePixels } from '../imagePixels';
import { CUTOUT_SYSTEM, parseCutoutPlan } from '../semanticCutoutPlan';
import { elementTextPrompt } from '../editPrompts';

export type PaidImageEditOptions = Pick<ImageGenReq, 'imageRequests' | 'onRequestImages' | 'onCodexOriginalResult' | 'codexRecoveryScope'> & {
  subscriptionAuthorized?: boolean;
  /** 由原任务宿主在模型锁、统一预算和持久调用意图之内提供，不能隐式增加一次识图费用。 */
  locateRegion?: (source: string, keyword: string, signal?: AbortSignal) => Promise<unknown>;
};
const validBox = (v: unknown): v is PaidEditBox => Array.isArray(v) && v.length === 4 && v.every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1) && v[2] > v[0] && v[3] > v[1];
const regionBinding = (data: Record<string, unknown>) => JSON.stringify([data.operation, data.keyword ?? null, data.regionModelId ?? null, data.oldText ?? null, data.newText ?? null]);
const contentFailure = (message: string) => Object.assign(Error(message), { knownContentFailure: true });
const blocked = (message: string) => Object.assign(Error(message), { agentDerivedBlocked: true });

/** 与关键词抠图相同的目标定位协议；只将框变成明确、可重建的修改范围。 */
export const PAID_EDIT_REGION_SYSTEM = CUTOUT_SYSTEM;
function requestedBoxes(data: Record<string, unknown>, saved?: Record<string, unknown>): { boxes: PaidEditBox[]; bound: boolean } {
  if (data.rect) {
    const rect = data.rect as { x: number; y: number; w: number; h: number };
    return { boxes: [[rect.x, rect.y, rect.x + rect.w, rect.y + rect.h]], bound: true };
  }
  const boxes = saved?.targetBoxes;
  return { boxes: Array.isArray(boxes) && boxes.length > 0 && boxes.length <= 32 && boxes.every(validBox) ? boxes : [], bound: saved?.regionSource === 'chat-target-plan' && saved.regionBinding === regionBinding(data) };
}
function regionMask(source: { width: number; height: number }, boxes: PaidEditBox[]) {
  const data = new Uint8ClampedArray(source.width * source.height * 4), coverage = new Uint8Array(source.width * source.height);
  for (const [left, top, right, bottom] of boxes) {
    const l = Math.max(0, Math.round(left * source.width)), t = Math.max(0, Math.round(top * source.height)), r = Math.min(source.width, Math.round(right * source.width)), b = Math.min(source.height, Math.round(bottom * source.height));
    for (let y = t; y < b; y++) for (let x = l; x < r; x++) { const p = y * source.width + x; coverage[p] = 1; data.fill(255, p * 4, p * 4 + 4); }
  }
  return { image: { width: source.width, height: source.height, data }, coverage, fraction: coverage.reduce((sum, n) => sum + n, 0) / coverage.length };
}
function assertMaskFraction(fraction: number) { if (!Number.isFinite(fraction) || fraction < .005 || fraction > .9) throw blocked('实际修改区域须占原图的0.5%到90%，未提交图片修改；请调整范围'); }

/** 每次重新解码文件并按原请求重建保护范围；不采用保存的“通过”标记。 */
export async function inspectAgentPaidImageEdit(source: string, outputs: Array<{ src: string; w: number; h: number }>, data: Record<string, unknown>, savedFacts?: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>> {
  validatePaidImageEdit(data); signal?.throwIfAborted();
  const original = await readImagePixels(source, { signal }), actual = outputs[0] ? await readImagePixels(outputs[0].src, { signal }) : undefined;
  const expected = data.operation === 'outpaint' ? resolvePaidOutpaint(data, { w: original.width, h: original.height }) : { w: original.width, h: original.height, l: 0, t: 0 };
  const dimensionsPassed = actual?.width === expected.w && actual.height === expected.h;
  let preservedPixels = 0, preservedPixelsEqual = dimensionsPassed, changedInsidePixels = 0;
  const region = data.operation === 'outpaint' ? undefined : requestedBoxes(data, savedFacts), mask = region ? regionMask(original, region.boxes) : undefined;
  if (dimensionsPassed && actual) for (let y = 0; y < original.height; y++) for (let x = 0; x < original.width; x++) {
    const p = y * original.width + x, si = p * 4, oi = ((y + expected.t) * actual.width + x + expected.l) * 4;
    const different = original.data.subarray(si, si + 4).some((v, channel) => v !== actual.data[oi + channel]);
    if (mask?.coverage[p]) { if (different) changedInsidePixels++; }
    else { preservedPixels++; if (different) preservedPixelsEqual = false; }
  }
  return { actualCount: outputs.length, sourceWidth: original.width, sourceHeight: original.height, expectedWidth: expected.w, expectedHeight: expected.h, width: actual?.width, height: actual?.height, dimensionsPassed, preservedPixels, preservedPixelsEqual, ...(mask ? { maskFraction: mask.fraction, regionBound: region!.bound && region!.boxes.length > 0, changedInsidePixels, targetBoxes: region!.boxes, regionSource: data.rect ? 'normalized-rect' : savedFacts?.regionSource, regionBinding: regionBinding(data) } : {}) };
}

/** 单次图片编辑只写新的结果，源图片始终不改；实际请求仍交给原统一图片服务。 */
export async function runAgentPaidImageEdit(source: string, data: Record<string, unknown>, signal?: AbortSignal, onProgress: (message: string) => void = () => {}, assertCurrent: () => void = () => {}, options: PaidImageEditOptions = {}): Promise<ImageEditExecutionResult> {
  validatePaidImageEdit(data);
  const check = () => { signal?.throwIfAborted(); assertCurrent(); };
  check();
  const [{ resolveModelCard }, { modelKey }, { generateImage }] = await Promise.all([import('../stores/settingsStore'), import('../modelKeys'), import('../imageGeneration')]);
  check();
  if (typeof data.modelId !== 'string' || !data.modelId.trim()) throw blocked('请先选择本次图片修改使用的绘画模型');
  const card = resolveModelCard('image', data.modelId);
  if (modelKey(card.id, card.model) !== data.modelId) throw blocked('本次绘画模型已失效，未更换模型或服务商');
  if (card.protocol === 'codex' ? options.subscriptionAuthorized !== true : !options.imageRequests || !options.onRequestImages) throw blocked('本次图片修改尚未取得执行授权，未提交模型');
  const operation = paidImageEditOperations[String(data.operation)];
  onProgress(`Agent ${operation.label} · 读取原图`);
  const original = await readImagePixels(source, { signal }); check();
  if (original.width > 16384 || original.height > 16384 || original.width * original.height > 64_000_000) throw blocked('原图超过本地编辑安全上限（单边16384像素、6400万像素），未提交模型');
  const sourceSize = { w: original.width, h: original.height };
  let mask: ReturnType<typeof regionMask> | undefined, maskPng: string | undefined, savedFacts: Record<string, unknown> | undefined, request: ImageGenReq;
  const geometry = data.operation === 'outpaint' ? resolvePaidOutpaint(data, sourceSize) : undefined;
  if (geometry) request = await buildOutpaintEditRequest(source, geometry.pads, String(data.prompt ?? ''), card, sourceSize);
  else {
    let boxes = requestedBoxes(data).boxes;
    if (!data.rect) {
      if (!options.locateRegion) throw blocked('关键词修改需要先完成区域定位，请在任务卡中完成本次授权');
      onProgress(`Agent ${operation.label} · 定位要修改的区域`);
      const plan = parseCutoutPlan(await options.locateRegion(source, String(data.keyword), signal)); check();
      boxes = plan.regions.map(region => [Math.min(...region.polygon.map(p => p[0])), Math.min(...region.polygon.map(p => p[1])), Math.max(...region.polygon.map(p => p[0])), Math.max(...region.polygon.map(p => p[1]))]);
      savedFacts = { targetBoxes: boxes, regionSource: 'chat-target-plan', regionBinding: regionBinding(data) };
    }
    mask = regionMask(original, boxes); assertMaskFraction(mask.fraction); maskPng = await pixelsPng(mask.image); check();
    const prompt = data.operation === 'textEdit' ? elementTextPrompt(String(data.oldText).trim(), String(data.newText).trim(), 'preserve') + (data.prompt ? '\n' + String(data.prompt) : '') : String(data.prompt ?? '');
    request = await buildInpaintEditRequest(source, maskPng, prompt, card, sourceSize);
  }
  check();
  const { useUsage } = await import('../stores/usageStore');
  if (!useUsage.getState().loaded) await useUsage.getState().init();
  check(); onProgress(`Agent ${operation.label} · 提交一次图片修改`);
  const { imageRequests: originalHooks, onRequestImages, onCodexOriginalResult, codexRecoveryScope } = options;
  let requestStarted = card.protocol === 'codex';
  const imageRequests = originalHooks ? { ...originalHooks, beforeRequest: async (...args: Parameters<typeof originalHooks.beforeRequest>) => { const id = await originalHooks.beforeRequest(...args); requestStarted = true; return id; } } : undefined;
  const started = performance.now();
  let outputs: string[];
  try {
    outputs = await generateImage(card, { ...request, signal, singleSubmit: true, operation: 'edit', imageRequests, onRequestImages, onCodexOriginalResult, codexRecoveryScope, newConversation: card.protocol === 'codex' ? true : undefined });
    useUsage.getState().record(card, { ok: true, images: outputs.length, durMs: performance.now() - started });
  } catch (error) {
    if (requestStarted && (error as { codexNotDispatched?: boolean } | undefined)?.codexNotDispatched !== true) useUsage.getState().record(card, { ok: false, durMs: performance.now() - started });
    throw error;
  }
  check();
  if (outputs.length !== 1 || !outputs[0]) throw contentFailure('模型返回的图片数量不符合本次要求，请检查已保存的原始结果');
  const raw = await readImagePixels(outputs[0], { signal }); check();
  const composition = editComposePlan(geometry ? 'outpaint' : 'inpaint', true, sourceSize, { w: raw.width, h: raw.height }, geometry?.pads);
  if (!composition.composited) throw contentFailure(`模型输出无法按请求合成：${composition.reason}；原始结果已保留供检查`);
  onProgress(`Agent ${operation.label} · 保留原图并核对修改范围`);
  const composed = geometry ? await composeOutpaint(source, outputs[0], geometry.pads) : await composeInpaint(source, outputs[0], maskPng!); check();
  const image = await readImagePixels(composed, { signal }); check();
  // 原人工扩图核心有窄缝羽化；Agent的严格保真合同把整个原图矩形精确覆回，接缝留在新增区域。
  preserveOriginalPixels(original, image, geometry?.l ?? 0, geometry?.t ?? 0, mask?.coverage);
  const result = await pixelsPng(image); check();
  const edited = [{ src: result, w: image.width, h: image.height }], facts = await inspectAgentPaidImageEdit(source, edited, data, savedFacts, signal); check();
  const checks = operation.outputChecks(data, { width: image.width, height: image.height, paidEditFacts: facts });
  const passed = checks.every(row => row.passed), report = `Agent ${operation.label} · ${image.width}×${image.height}${passed ? '' : ' · 需要检查'}`;
  return { outputs: edited, facts, report, reportDetail: [report, data.operation === 'textEdit' ? `文字「${String(data.oldText)}」→「${String(data.newText)}」。` : '', geometry ? '只生成新增区域，原图矩形全部像素保留。' : '按明确范围修改，范围外全部像素保留。', '源节点保留；原始模型输出单独保存。', ...checks.map(row => `${row.passed ? '通过' : '需要检查'}：${row.evidence}`)].filter(Boolean).join('\n') };
}

function preserveOriginalPixels(original: ImagePixels, output: ImagePixels, left: number, top: number, edited?: Uint8Array) {
  for (let y = 0; y < original.height; y++) for (let x = 0; x < original.width; x++) {
    const p = y * original.width + x;
    if (edited?.[p]) continue;
    output.data.set(original.data.subarray(p * 4, p * 4 + 4), ((y + top) * output.width + x + left) * 4);
  }
}
