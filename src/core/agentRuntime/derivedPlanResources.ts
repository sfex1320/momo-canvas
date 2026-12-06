import type { AgentTaskDraft } from '../types';
import { agentDerivedRequirements, getAgentDerivedCapability } from './derivedCapabilities/index';
/** 只核本批任务真正引用的来源和环境；不扫描用户目录或启动本机服务。 */
export async function readAgentDerivedPlanResources(tasks: readonly AgentTaskDraft[], read: (id: string) => { images: string[]; videos: string[]; audios?: string[]; texts?: string[] }, host: string, userText: string, signal?: AbortSignal, sourceNodeIds: Readonly<Record<string, string>> = {}) {
  const readSource = (id: string) => read(sourceNodeIds[id] ?? id);
  const ids = [...new Set(tasks.filter(t => getAgentDerivedCapability(t.kind)).flatMap(t => [...t.inputs, ...t.dependsOn.filter(id => Object.prototype.hasOwnProperty.call(sourceNodeIds, id))]))];
  const resources: { imageNodeIds: string[]; videoNodeIds: string[]; audioNodeIds: string[]; textNodeIds: string[]; userText: string; seedvr?: import('./derivedTask').AgentSeedvrAvailability; vosr?: import('./derivedTask').AgentSeedvrAvailability; sam?: import('./derivedTask').AgentSeedvrAvailability; imageSizes?: Record<string, { w: number; h: number }> } = { imageNodeIds: ids.filter(id => readSource(id).images.length > 0), videoNodeIds: ids.filter(id => readSource(id).videos.length > 0), audioNodeIds: ids.filter(id => (readSource(id).audios?.length ?? 0) > 0), textNodeIds: ids.filter(id => (readSource(id).texts?.join('').trim().length ?? 0) > 0), userText };
  if (tasks.some(t => agentDerivedRequirements(t.kind, t.data).includes('seedvr'))) {
    const videos = tasks.filter(t => t.kind === 'videoEnhance');
    if (!videos.length) resources.seedvr = await (await import('./derivedAvailability')).readAgentSeedvrAvailability(host, signal);
    for (const task of videos) {
      signal?.throwIfAborted(); const source = task.inputs[0] ? read(task.inputs[0]).videos[0] : undefined;
      const meta = source ? await (await import('../enhanceSeedvrVideo')).readSeedvrVideoMetadata(source, signal) : undefined;
      const status = await (await import('./derivedVideo')).readAgentVideoEnhanceAvailability(task.data, signal, meta);
      if (!resources.seedvr || !status.available) resources.seedvr = status;
    }
  }
  if (tasks.some(t => agentDerivedRequirements(t.kind, t.data).includes('vosr'))) resources.vosr = await (await import('./derivedAvailability')).readAgentVosrAvailability(host, signal);
  if (tasks.some(t => agentDerivedRequirements(t.kind, t.data).includes('sam'))) resources.sam = await (await import('./derivedCutout')).readAgentSamAvailability(signal);
  resources.imageSizes = await (await import('./derivedPlanContext')).agentDerivedPlanImageSizes(tasks, id => read(id).images, signal, sourceNodeIds);
  signal?.throwIfAborted(); return resources;
}
