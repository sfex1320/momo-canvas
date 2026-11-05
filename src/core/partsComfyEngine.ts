import type {ComfyTemplate, ModelCard} from './types';
import {useComfy} from './stores/comfyStore';
import {resolveModelCard, useSettings} from './stores/settingsStore';
import {analyzeCaps, effectiveParams, extractAndPruneVariant, resolveComfyVariantId, runComfyTemplate} from './services/comfy';
import {isEditableTextParam} from './comfyInputMap';

const prefix = 'comfy-template:';
export const partsComfyKey = (templateId: string) => prefix + templateId;
export function parsePartsComfyKey(key?: string): string | undefined {
  return key?.startsWith(prefix) && key.length > prefix.length ? key.slice(prefix.length) : undefined;
}

/** 与现有提交器使用同一分支和有效执行图；不读取服务状态，不改模板。 */
function templateInputs(tpl: ComfyTemplate) {
  const variantId = resolveComfyVariantId(tpl);
  const {wf, dangling} = extractAndPruneVariant(tpl, variantId);
  if (dangling.length) throw Error('模板分支存在缺失依赖');
  const caps = analyzeCaps(wf), params = effectiveParams(tpl, variantId).filter(p => wf[p.nodeId]);
  const negativeNodes = new Set(Object.values(wf).flatMap(node => Object.entries(node.inputs ?? {})
    .flatMap(([input, value]) => /negative|负面/i.test(input) && Array.isArray(value) && typeof value[0] === 'string' ? [value[0]] : [])));
  const positive = caps.textEntries.filter(p => !p.negative);
  const prompt = positive.find(entry => {
    const exposed = params.find(p => p.nodeId === entry.nodeId && p.input === entry.input);
    return !exposed || isEditableTextParam(exposed);
  }) ?? params.find(p => isEditableTextParam(p) &&
    !negativeNodes.has(p.nodeId) &&
    !/negative|负面/i.test(`${p.label} ${p.input} ${wf[p.nodeId]._meta?.title ?? ''}`));
  const image = caps.imageEntries.length > 0 || params.some(p => p.kind === 'image');
  if (!image || !prompt || !caps.outputs.length) throw Error('模板需要图片、正向提示词入口及输出');
  return {variantId, params, prompt};
}
export function isPartsComfyTemplate(tpl: ComfyTemplate): boolean {
  if (tpl.workflowId || tpl.sourceManaged) return false;
  try {templateInputs(tpl); return true;} catch {return false;}
}

/** 只检查已加载的本机状态；不主动探活、不寻找替代模板或云端模型。 */
export function partsComfyUnavailable(key?: string): string | undefined {
  const id = parsePartsComfyKey(key);
  if (!id) return key?.startsWith(prefix) ? 'ComfyUI 模板标识无效，请重新选择' : undefined;
  const state = useComfy.getState(), tpl = state.templates.find(t => t.id === id);
  if (!state.loaded) return 'ComfyUI 模板尚未加载，请稍后重试';
  if (!tpl || !isPartsComfyTemplate(tpl)) return '所选 ComfyUI 模板已不可用，请重新选择独立图片模板；未改用其他模型';
  if (!useSettings.getState().settings.comfy.host.trim()) return '请先在设置中填写 ComfyUI 服务地址';
  if (state.online !== 'ok') return 'ComfyUI 未连接或已离线，请在设置中检查连接后重试';
}

/** 预览不依赖在线状态；专用标识不可能被识别为支持透明背景的云端模型。 */
export function partsRedrawCard(key?: string): ModelCard {
  const id = parsePartsComfyKey(key);
  if (!id) return {...resolveModelCard('image', key)};
  const name = useComfy.getState().templates.find(t => t.id === id)?.name ?? '模板不可用';
  return {id: key!, role: 'image', name: 'ComfyUI', protocol: 'openai', baseUrl: '', apiKey: '', model: `ComfyUI · ${name}`};
}

export async function runPartsComfy(key: string, prompt: string, references: string[], size: string | undefined,
  signal: AbortSignal, onProgress: (message: string) => void): Promise<string[]> {
  const unavailable = partsComfyUnavailable(key);
  if (unavailable) throw Error(unavailable);
  const id = parsePartsComfyKey(key);
  const tpl = useComfy.getState().templates.find(t => t.id === id);
  if (!tpl) throw Error('所选 ComfyUI 模板已不存在，未提交任务');
  const {variantId, params, prompt: entrance} = templateInputs(tpl);
  // 图片和种子留空交给现有提交器按顺序喂图、每轮随机；其他参数仍沿用模板默认值。
  const values: Record<string, string | number | boolean> = {};
  for (const p of params) values[p.key] = p.kind === 'image' || p.kind === 'seed' ? '' : p.value;
  const promptKey = `${entrance.nodeId}.${entrance.input}`;
  const exposedPrompt = params.some(p => p.key === promptKey);
  if (exposedPrompt) values[promptKey] = prompt;
  const match = size?.match(/^(\d+)x(\d+)$/), width = match ? Number(match[1]) : undefined, height = match ? Number(match[2]) : undefined;
  if (width && height) for (const p of params) {
    if (p.kind !== 'number') continue;
    const label = `${p.label} ${p.key}`;
    if (/百万像素|megapixels?/i.test(label)) values[p.key] = width * height / 1_000_000;
    else if (/宽|width/i.test(label) && !/高|height/i.test(label)) values[p.key] = width;
    else if (/高|height/i.test(label) && !/宽|width/i.test(label)) values[p.key] = height;
  }
  // 存在其他文本参数时，通用提交器不再自动填未暴露的正向入口；只在提交副本补齐。
  const runtime = exposedPrompt ? tpl : structuredClone(tpl);
  if (!exposedPrompt) runtime.workflow[entrance.nodeId].inputs[entrance.input] = prompt;
  const result = await runComfyTemplate(useSettings.getState().settings.comfy.host, runtime, values, {
    variantId, upstreamImages: references, upstreamTexts: [prompt], signal, cancelOnAbort: true,
    // 不传通用 resolution：其兜底会改未暴露的节点尺寸，拆件仅允许填写暴露参数。
    strictImageDownload: true, onProgress,
  });
  return result.images;
}
