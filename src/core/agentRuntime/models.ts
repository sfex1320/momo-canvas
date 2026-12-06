import { isAgentMultiStage, agentMultiRequestCount } from './multiStepPolicy';
import { getAgentDerivedCapability, agentDerivedCostClass, agentDerivedRequirements, isAgentPaidImageTask } from './derivedCapabilities/index';
import { isAgentDerivedKind } from "./derivedTask";
import { imageCountCapability, requireImageCount } from "../imageCount";
import { imageTierControl } from "../imageTierControls";
import { isAgentLocalTextModel } from "./modelRouting";
import type { AgentAdmissionIdentity, AgentRuntimeTask, ModelRole } from "../types";
import { flattenCard, providersOfRole, resolveModelCard, useSettings } from "../stores/settingsStore";
import { modelKey } from "../modelKeys";
import { useAgent } from "../stores/agentStore";
import { estimateCost, unitPriceFor } from "../pricing";
import { budgetGate } from "../capability/budget";
import { isMockCard } from "../mockProviderPolicy";
import { chatCaps } from "../modelMeta";
import { describeVideoInputCapability } from "../videoInputPreflight";
import { agentImageFeatures, validateAgentImageOutputModel } from './imageOutputOptions';

import {agentFingerprint} from './fingerprint';
export {agentFingerprint} from './fingerprint';
export { agentModelsSignature } from './modelsSignature';
/** 凭据仅留在已有模型服务内，不能进入任务、日志或规划上下文。 */
export function safeAgentText(value: string, max = 12000): string {
  let text = value.slice(0, max).replace(/data:[^\s,]{1,100};base64,[A-Za-z0-9+/=_-]+/gi, "[已省略媒体编码]");
  const s = useSettings.getState().settings;
  for (const secret of [...s.models.providers.map(p => p.apiKey), s.search?.apiKey]) if (secret && secret.length >= 8) text = text.split(secret).join("***");
  return text.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1***").replace(/\bsk-[A-Za-z0-9_-]{10,}/g, "sk-***");
}
/** 只给规划器已有配置的估算依据；不改变执行预算或把套餐/本地协议当作API免费。 */
function modelCostEstimate(role: "chat" | "image" | "video" | "audio", card: { protocol: string; model: string }) {
  const billing = card.protocol === "mock" ? "test" : card.protocol === "codex" ? "subscription" : ["ollama", "llamacpp"].includes(card.protocol) ? "local-protocol" : "api";
  const price = billing === "test" ? { perImage: 0, perVideoSec: 0, perAudioSec: 0, perIn1K: 0, perOut1K: 0 } : billing === "api" ? unitPriceFor(card.model) : undefined;
  const rate = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
  const unitPrices = role === "image" ? { perImage: rate(price?.perImage) } : role === "video" ? { perVideoSec: rate(price?.perVideoSec) }
    : role === "audio" ? { perAudioSec: rate(price?.perAudioSec) } : { perIn1K: rate(price?.perIn1K), perOut1K: rate(price?.perOut1K) };
  const values = Object.values(unitPrices), known = values.filter(v => v !== null).length;
  return { billing, currency: "CNY" as const, unitPrices,
    completeness: billing !== "api" ? "not-api-priced" : known === values.length ? "complete" : known ? "partial" : "unknown",
    basis: billing === "api" ? "existing-pricing-estimate" : billing === "subscription" ? "subscription-quota" : "local-protocol-resources",
    actualBillVerified: false,
    note: billing === "test" ? "本机生成样图样片，不联网、不计费。" : billing === "api" ? "已有配置的粗略估算，未验证实际账单；缺失单价保持未知。" : billing === "subscription"
      ? "共享套餐额度，套餐成本未知，不代表API免费。" : "本地协议仅标识调用方式，资源费用未折算为API人民币单价。" };
}
export function agentModelRegistry() {
  return (["chat", "image", "video", "audio"] as const).flatMap(role => providersOfRole(role).flatMap(p => p.models[role]!.models.map(name => {
    const c = flattenCard(p, role, name)!;
    return { key: modelKey(c.id, c.model), role, name: `${c.name} · ${c.model}`, protocol: c.protocol,
      imageCount: role === "image" ? imageCountCapability(c, useSettings.getState().settings.customProtocols?.find(p => `custom:${p.id}` === c.protocol)) : undefined,
      ...(role === 'image' ? { imageFeatures: agentImageFeatures(c) } : {}),
      ...(role === "image" ? { imageRequestTiers: { ...imageTierControl(c, useSettings.getState().settings.customProtocols ?? []),
        aspectSpecified: false, actualOutputVerified: false,
        note: "未指定比例；尺寸仅为原函数默认输入下的请求参数，实际输出未验证。" } } : {}),
      vision: role === "chat" ? chatCaps(c).vision : undefined, videoInput: role === "video" ? describeVideoInputCapability(c) : undefined, verification: "已配置，需实际执行验证", price: "执行前按已有价格表估算；未知保持未知", costEstimate: modelCostEstimate(role, c) };
  })));
}
/** 仅压缩本次规划快照的重复说明；完整目录、模型候选与执行权限保持原语义。 */
export function agentPlanningModelContext(registry: Readonly<ReturnType<typeof agentModelRegistry>>) {
  const costContexts: Array<Record<string, unknown>> = [], imageRequestContexts: Array<Record<string, unknown>> = [], tierPresentations: Array<Record<string, unknown>> = [];
  const share = (values: Array<Record<string, unknown>>, value: Record<string, unknown>) => {
    const signature = JSON.stringify(value), found = values.findIndex(row => JSON.stringify(row) === signature);
    if (found >= 0) return found;
    values.push({ ...value }); return values.length - 1;
  };
  const models = registry.map(model => {
    const { costEstimate, imageRequestTiers, ...original } = model;
    const { billing, unitPrices, completeness, ...costContext } = costEstimate;
    const row = { ...original, costEstimate: { billing, unitPrices: { ...unitPrices }, completeness, context: share(costContexts, costContext) } };
    if (!imageRequestTiers) return row;
    const { tiers, notice, ...imageContext } = imageRequestTiers;
    return { ...row, imageRequestTiers: { notice, context: share(imageRequestContexts, imageContext),
      tiers: tiers.map(({ intent, patch, ...presentation }) => ({ intent, patch: { ...patch }, presentation: share(tierPresentations, presentation) })) } };
  });
  return { models, modelContextLegend: { costContexts, imageRequestContexts, tierPresentations,
    units: { currency: "CNY", perImage: "CNY/张", perVideoSec: "CNY/秒视频", ...(registry.some(r => r.role === "audio") ? { perAudioSec: "CNY/秒音频" } : {}), perIn1K: "CNY/千输入Token", perOut1K: "CNY/千输出Token" },
    references: "costEstimate.context索引costContexts；imageRequestTiers.context索引imageRequestContexts；tiers[].presentation索引tierPresentations。共享记录只适用于引用它的模型。",
    constraints: "这些记录仅为已有配置和请求构造依据，不是调用授权；null保持未知，不将部分单价当完整报价。费用、规格与输出未验证，执行仍受原模型锁、预算及实际协议检查。" } };
}
export function exactAgentModel(role: ModelRole, requested?: string) {
  const card = resolveModelCard(role, requested);
  if (requested && modelKey(card.id, card.model) !== requested) throw Error("指定模型已失效，禁止静默切换供应商，请重新选模");
  return card;
}
/** 准入key只表达真实服务身份；local-gpu仍沿原调度资源单独计算。 */
export function agentModelAdmissionIdentity(role: ModelRole, requested?: string): AgentAdmissionIdentity {
  const card = exactAgentModel(role, requested);
  return { key: modelKey(card.id, card.model), kind: "model", role, protocol: card.protocol,
    configFingerprint: agentFingerprint({ card, protocols: useSettings.getState().settings.customProtocols }),
    resource: card.protocol === "ollama" || card.protocol === "llamacpp" ? "local-gpu" : modelKey(card.id, card.model) };
}
function comfyAdmissionIdentity(): AgentAdmissionIdentity | undefined {
  try {
  const raw = useSettings.getState().settings.comfy.host.trim(), url = new URL(raw);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw Error("Comfy队列地址含不支持的认证或query，不能加入共享准入");
  const host = `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  return { key: `comfy-host:${host}`, kind: "comfy-queue", role: "queue-model-unknown", protocol: "comfy", configFingerprint: agentFingerprint(host), resource: "local-gpu" };
  } catch { return undefined; }
}
export function agentLocalTextRoutingModels() {
  return agentModelRegistry().filter(c => c.role === "chat" && isAgentLocalTextModel(exactAgentModel("chat", c.key))).map(c => ({ ...c, local: true as const }));
}
export function freezeAgentModel(task: Pick<AgentRuntimeTask, "kind" | "data"> & Partial<Pick<AgentRuntimeTask, 'id' | 'goal'>>, routedKey?: string, hasImageInput = false) {
  if (routedKey !== undefined) {
    const card = exactAgentModel("chat", routedKey);
    if (task.kind !== "llmText" || task.data.op !== "custom" || !isAgentLocalTextModel(card)) throw Error("本轮自动选择仅支持回环本地纯文字custom正文，未切换到备用服务");
    return { ...task.data, modelId: routedKey };
  }
  const role = task.kind === "llmText" ? "chat" : task.kind === "imageGen" ? "image" : task.kind === "videoGen" ? "video" : isAgentPaidImageTask(task.kind, task.data) || isAgentMultiStage(task.kind) && agentDerivedCostClass(task.kind, task.data) !== "free-local" ? "image" : getAgentDerivedCapability(task.kind)?.modelRole ?? (agentDerivedCostClass(task.kind, task.data) === "chat" ? "chat" : undefined);
  if (!role) return task.data;
  if (role === "audio" && !task.data.modelId && !providersOfRole("audio").length) return { ...task.data, modelId: undefined };
  const selectedData = task.kind === "enhanceLocal" && task.data.engine === "model" ? { ...task.data, modelId: task.data.modelId || task.data.imageModelId || undefined } : task.data;
  if (task.data.modelId && task.data.imageModelId && task.data.modelId !== task.data.imageModelId) throw Error("绘画模型选择不一致，请重新规划");
  const prefs = useAgent.getState(), preferred = role === "chat" ? prefs.modelId : role === "image" ? prefs.imageModelId : role === "video" ? prefs.videoModelId : undefined;
  if (preferred && selectedData.modelId) {
    const selected = exactAgentModel(role, preferred);
    if (selectedData.modelId !== modelKey(selected.id, selected.model)) throw Error("助手已指定该角色模型，规划不能覆盖；请先在模型选择器调整");
  }
  const card = exactAgentModel(role, selectedData.modelId as string | undefined ?? preferred);
  if (task.kind === 'imageGen') validateAgentImageOutputModel(task, card, providersOfRole('image').flatMap(provider => provider.models.image!.models.map(name => {
    const available = flattenCard(provider, 'image', name)!;
    return { key: modelKey(available.id, available.model), card: available };
  })), hasImageInput || Array.isArray(task.data.referenceImages) && task.data.referenceImages.length > 0);
  const keyword = task.kind === "imageEdit" && ["inpaint", "textEdit"].includes(String(task.data.operation)) && typeof task.data.keyword === "string";
  const regionCard = keyword ? exactAgentModel("chat", task.data.regionModelId as string | undefined ?? prefs.modelId) : undefined;
  if (regionCard && prefs.modelId && modelKey(regionCard.id, regionCard.model) !== prefs.modelId) throw Error("目标定位须沿用助手已选的识图模型，不能另换服务商");
  if (regionCard && !chatCaps(regionCard).vision) throw Error("当前对话模型不支持识图，请先选择支持识图的模型");
  return { ...selectedData, modelId: modelKey(card.id, card.model), ...(regionCard ? { regionModelId: modelKey(regionCard.id, regionCard.model) } : {}), ...(task.kind === "enhanceLocal" ? { imageModelId: modelKey(card.id, card.model) } : {}), ...(task.kind === "imageGen" ? { count: requireImageCount(card, task.data.count, useSettings.getState().settings.customProtocols?.find(p => `custom:${p.id}` === card.protocol)) } : {}) };
}
/** 校验规划资源和增量预览时沿用同一最终选模与助手模型锁，不创建请求。 */
export function validateAgentImageTask(task: Pick<AgentRuntimeTask, 'kind' | 'data'> & Partial<Pick<AgentRuntimeTask, 'id' | 'goal'>>, hasImageInput = false): void {
  if (task.kind === 'imageGen') freezeAgentModel(task, undefined, hasImageInput);
}
export function inspectAgentModel(task: AgentRuntimeTask) {
  if (task.kind === "prompt" || task.kind === "note") return { resource: "local-text", estimatedCost: 0, subscription: false };
  if (isAgentDerivedKind(task.kind) && agentDerivedCostClass(task.kind, task.data) === 'free-local') return { resource: task.kind === 'psdExport' || task.kind === 'parts' || task.kind === 'vectorize' || task.kind === 'imageEdit' && ['crop','resize','gridSplit'].includes(String(task.data.operation)) || task.data.engine === 'vector' ? 'local-cpu' : 'local-gpu', estimatedCost: 0, subscription: false, model: task.kind === 'enhanceLocal' ? String(task.data.engine ?? 'local') : task.kind === 'imageEdit' ? String(task.data.operation) : task.kind, ...(agentDerivedRequirements(task.kind, task.data).includes('seedvr') ? { admissionIdentity: comfyAdmissionIdentity() } : {}) };
  if (task.kind === "comfy") return { resource: "local-gpu", estimatedCost: 0, subscription: false, model: `comfy:${task.data.templateId}`, admissionIdentity: comfyAdmissionIdentity() };
  const role = task.kind === "llmText" ? "chat" : task.kind === "imageGen" ? "image" : task.kind === "videoGen" ? "video" : isAgentPaidImageTask(task.kind, task.data) || isAgentMultiStage(task.kind) ? "image" : getAgentDerivedCapability(task.kind)?.modelRole ?? (agentDerivedCostClass(task.kind, task.data) === "chat" ? "chat" : "video");
  if (role === "audio" && !providersOfRole("audio").length) throw Error("设置 → 模型配置里添加音频模型");
  const card = exactAgentModel(role, task.data.modelId as string), price = unitPriceFor(card.model);
  if (task.kind === 'imageGen') validateAgentImageTask(task);
  const multi = isAgentMultiStage(task.kind), multiCount = multi ? agentMultiRequestCount(task.kind, task.data) : undefined;
  if (multiCount === 0) return { resource: "local-cpu", estimatedCost: 0, subscription: false, model: "原像素拆件", imageRequestCount: 0 };
  const imageCount = multi ? multiCount! : role === "image" ? requireImageCount(card, task.kind === "imageGen" ? task.data.count : 1, useSettings.getState().settings.customProtocols?.find(p => `custom:${p.id}` === card.protocol)) : 1;
  if (multi) requireImageCount(card, 1, useSettings.getState().settings.customProtocols?.find(p => `custom:${p.id}` === card.protocol));
  const local = card.protocol === "ollama" || card.protocol === "llamacpp", test = isMockCard(card);
  const subscription = card.protocol === "codex", known = task.kind === 'svgDraw' ? price.perIn1K !== undefined && price.perOut1K !== undefined : role === "image" ? price.perImage !== undefined : role === "video" ? price.perVideoSec !== undefined : role === "audio" ? price.perAudioSec !== undefined : false;
  // SVG沿对话模型的token单价；最多两笔的保守预留不把它估成绘画模型图片费。
  const estimatedCost = local || test || subscription && task.kind === 'svgDraw' ? 0 : known ? task.kind === 'svgDraw' ? 2 * estimateCost(card.model, { inTok: 14000 + (task.inputs.length || task.dependsOn.length ? Math.ceil(512 * 1024 / 3) : 0), outTok: 16384 }, card) : estimateCost(card.model, role === "image" ? { images: imageCount } : role === "audio" ? { audioSec: Math.max(1, Math.round(String(task.data.text ?? "").length / 5)) } : { videoSec: Number(task.data.duration) }) : null;
  const keyword = task.kind === "imageEdit" && ["inpaint", "textEdit"].includes(String(task.data.operation)) && typeof task.data.keyword === "string";
  const regionCard = keyword ? exactAgentModel("chat", task.data.regionModelId as string) : undefined;
  if (keyword && (!task.data.regionModelId || !regionCard || !chatCaps(regionCard).vision)) throw Error("关键词定位缺少本次已冻结的识图模型");
  const region = regionCard ? { modelId: modelKey(regionCard.id, regionCard.model), estimatedCost: ["ollama", "llamacpp"].includes(regionCard.protocol) ? 0 : null, subscription: regionCard.protocol === "codex", admissionIdentity: agentModelAdmissionIdentity("chat", task.data.regionModelId as string) } : undefined;
  const gate = budgetGate(estimatedCost ?? 0, "自主任务", test ? { billing: "test" } : subscription ? { billing: "subscription" } : undefined);
  if (gate.block) throw Error(gate.block);
  if (region) {
    const regionGate = budgetGate(region.estimatedCost ?? 0, "编辑区域定位", region.subscription ? { billing: "subscription" } : undefined);
    if (regionGate.block) throw Error(regionGate.block);
  }
  return { resource: local ? "local-gpu" : modelKey(card.id, card.model), estimatedCost, subscription, ...(region ? { region } : {}), ...(multi ? { imageRequestCount: multiCount } : {}), model: `${card.name} · ${card.model}`, admissionIdentity: agentModelAdmissionIdentity(role, task.data.modelId as string) };
}
