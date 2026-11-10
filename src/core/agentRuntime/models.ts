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
import { chatCaps } from "../modelMeta";
import { describeVideoInputCapability } from "../videoInputPreflight";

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
function modelCostEstimate(role: "chat" | "image" | "video", card: { protocol: string; model: string }) {
  const billing = card.protocol === "codex" ? "subscription" : ["ollama", "llamacpp"].includes(card.protocol) ? "local-protocol" : "api";
  const price = billing === "api" ? unitPriceFor(card.model) : undefined;
  const rate = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
  const unitPrices = role === "image" ? { perImage: rate(price?.perImage) } : role === "video" ? { perVideoSec: rate(price?.perVideoSec) }
    : { perIn1K: rate(price?.perIn1K), perOut1K: rate(price?.perOut1K) };
  const values = Object.values(unitPrices), known = values.filter(v => v !== null).length;
  return { billing, currency: "CNY" as const, unitPrices,
    completeness: billing !== "api" ? "not-api-priced" : known === values.length ? "complete" : known ? "partial" : "unknown",
    basis: billing === "api" ? "existing-pricing-estimate" : billing === "subscription" ? "subscription-quota" : "local-protocol-resources",
    actualBillVerified: false,
    note: billing === "api" ? "已有配置的粗略估算，未验证实际账单；缺失单价保持未知。" : billing === "subscription"
      ? "共享套餐额度，套餐成本未知，不代表API免费。" : "本地协议仅标识调用方式，资源费用未折算为API人民币单价。" };
}
export function agentModelRegistry() {
  return (["chat", "image", "video"] as const).flatMap(role => providersOfRole(role).flatMap(p => p.models[role]!.models.map(name => {
    const c = flattenCard(p, role, name)!;
    return { key: modelKey(c.id, c.model), role, name: `${c.name} · ${c.model}`, protocol: c.protocol,
      imageCount: role === "image" ? imageCountCapability(c, useSettings.getState().settings.customProtocols?.find(p => `custom:${p.id}` === c.protocol)) : undefined,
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
    units: { currency: "CNY", perImage: "CNY/张", perVideoSec: "CNY/秒视频", perIn1K: "CNY/千输入Token", perOut1K: "CNY/千输出Token" },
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
export function freezeAgentModel(task: Pick<AgentRuntimeTask, "kind" | "data">, routedKey?: string) {
  if (routedKey !== undefined) {
    const card = exactAgentModel("chat", routedKey);
    if (task.kind !== "llmText" || task.data.op !== "custom" || !isAgentLocalTextModel(card)) throw Error("本轮自动选择仅支持回环本地纯文字custom正文，未切换到备用服务");
    return { ...task.data, modelId: routedKey };
  }
  const role = task.kind === "llmText" ? "chat" : task.kind === "imageGen" ? "image" : task.kind === "videoGen" ? "video" : undefined;
  if (!role) return task.data;
  const prefs = useAgent.getState(), preferred = role === "chat" ? prefs.modelId : role === "image" ? prefs.imageModelId : prefs.videoModelId;
  if (preferred && task.data.modelId) {
    const selected = exactAgentModel(role, preferred);
    if (task.data.modelId !== modelKey(selected.id, selected.model)) throw Error("助手已指定该角色模型，规划不能覆盖；请先在模型选择器调整");
  }
  const card = exactAgentModel(role, task.data.modelId as string | undefined ?? preferred);
  return { ...task.data, modelId: modelKey(card.id, card.model), ...(task.kind === "imageGen" ? { count: requireImageCount(card, task.data.count, useSettings.getState().settings.customProtocols?.find(p => `custom:${p.id}` === card.protocol)) } : {}) };
}
export function inspectAgentModel(task: AgentRuntimeTask) {
  if (task.kind === "prompt" || task.kind === "note") return { resource: "local-text", estimatedCost: 0, subscription: false };
  if (isAgentDerivedKind(task.kind)) return { resource: task.kind === 'vectorize' || task.data.engine === 'vector' ? 'local-cpu' : 'local-gpu', estimatedCost: 0, subscription: false, model: task.kind === 'enhanceLocal' ? String(task.data.engine ?? 'local') : 'vectorize', ...(task.data.engine === 'seedvr' ? { admissionIdentity: comfyAdmissionIdentity() } : {}) };
  if (task.kind === "comfy") return { resource: "local-gpu", estimatedCost: 0, subscription: false, model: `comfy:${task.data.templateId}`, admissionIdentity: comfyAdmissionIdentity() };
  const role = task.kind === "llmText" ? "chat" : task.kind === "imageGen" ? "image" : "video";
  const card = exactAgentModel(role, task.data.modelId as string), price = unitPriceFor(card.model);
  const imageCount = role === "image" ? requireImageCount(card, task.data.count, useSettings.getState().settings.customProtocols?.find(p => `custom:${p.id}` === card.protocol)) : 1;
  const local = card.protocol === "ollama" || card.protocol === "llamacpp";
  const subscription = card.protocol === "codex", known = role === "image" ? price.perImage !== undefined : role === "video" ? price.perVideoSec !== undefined : false;
  const estimatedCost = local ? 0 : known ? estimateCost(card.model, role === "image" ? { images: imageCount } : { videoSec: Number(task.data.duration) }) : null;
  const gate = budgetGate(estimatedCost ?? 0, "自主任务", subscription ? { billing: "subscription" } : undefined);
  if (gate.block) throw Error(gate.block);
  return { resource: local ? "local-gpu" : modelKey(card.id, card.model), estimatedCost, subscription, model: `${card.name} · ${card.model}`, admissionIdentity: agentModelAdmissionIdentity(role, task.data.modelId as string) };
}
