import type { AgentTaskDraft, AgentTaskKind } from '../types';
import type { AgentValidationMode } from './validationMode';
import { DERIVED_OUTPUT_FIELDS } from '../derivedOutputFields';
import { agentFingerprint } from './fingerprint';
import { AGENT_DERIVED_CAPABILITIES, getAgentDerivedCapability, type AgentDerivedKind } from './derivedCapabilities/index';
export { agentDerivedTargetLong, assertAgentSeedvrAvailable, resolveAgentEnhanceTarget } from './derivedCapabilities/legacy';
export type { DerivedAvailability as AgentSeedvrAvailability } from './derivedCapabilities/types';
/** 参数和来源由登记表提供；旧入口保持兼容。 */
export const AGENT_DERIVED_FIELDS = Object.fromEntries(Object.entries(AGENT_DERIVED_CAPABILITIES).map(([kind, c]) => [kind, c.fields])) as Record<AgentDerivedKind, string[]>;
export const isAgentDerivedKind = (kind: string): kind is AgentDerivedKind => !!getAgentDerivedCapability(kind);
export function assertAgentDerivedFactorTarget(data: Record<string, unknown>): void {
  if (data.factor !== undefined && data.agentFactorTarget !== undefined && agentFingerprint(data.target) !== agentFingerprint(data.agentFactorTarget)) throw Error('倍率任务的目标尺寸已被手动修改，请重新规划；未覆盖原节点');
}
// 通用 result 已由调用方计入产物指纹；状态与进度不属于稳定产物。
const genericDerivedOutputFields = new Set<string>(['status', 'error', 'progress', 'progressPct', 'result']);
export const AGENT_DERIVED_OUTPUT_KEYS = DERIVED_OUTPUT_FIELDS.filter(key => !genericDerivedOutputFields.has(key));


export const agentDerivedFieldSchema = (kind: string, field: string) => getAgentDerivedCapability(kind)?.fieldSchema(field);
export function validateAgentDerivedData(kind: AgentTaskKind, data: Record<string, unknown>, mode: AgentValidationMode = 'current'): void { getAgentDerivedCapability(kind)?.validate(data, mode); }
/** 多来源仍按真实媒体类型逐项校验；不以默认音轨方式或图片尺寸代替合同。 */
export function validateAgentDerivedSources(tasks: readonly AgentTaskDraft[], imageNodeIds?: readonly string[], videoNodeIds?: readonly string[], audioNodeIds?: readonly string[], textNodeIds?: readonly string[], historicalTaskIds?: readonly string[]): void {
  for (const t of tasks) {
    if (historicalTaskIds?.includes(t.id)) continue;
    const c = getAgentDerivedCapability(t.kind); if (!c) continue;
    const refs = [...t.dependsOn, ...t.inputs], media = c.source.media;
    if (c.multiStage && (media === 'mixed' || media === 'text')) {
      if (refs.length < c.source.min || refs.length > c.source.max) throw Error('多阶段任务须引用已完成的正文及所需参考图');
      if (t.dependsOn.some(id => { const dep = tasks.find(v => v.id === id); return dep && !c.source.dependencyKinds.includes(dep.kind); })) throw Error('多阶段任务引用的依赖不能提供正文或图片');
      continue;
    }
    if (refs.length < c.source.min || refs.length > c.source.max) throw Error(media === 'mixed' ? '视频配音须连接一个视频来源和一个音频来源' : media === 'text' ? '音频生成最多连接32个文本来源' : media === 'video' ? '派生任务必须且只能引用一个上游视频任务或已有视频节点' : c.source.min === 1 ? '派生任务必须且只能引用一个上游图片任务或已有图片节点' : '智能合成须连接背景图片和至少一个素材图片');
    const kinds = refs.map(id => {
      const dep = tasks.find(v => v.id === id);
      if (dep) return dep.kind === 'prompt' || dep.kind === 'llmText' ? 'text' : dep.kind === 'imageGen' ? 'image' : dep.kind === 'videoGen' ? 'video' : dep.kind === 'comfy' ? 'unknown' : getAgentDerivedCapability(dep.kind)?.outputKind === 'vector' ? 'image' : getAgentDerivedCapability(dep.kind)?.outputKind ?? 'invalid';
      if (imageNodeIds?.includes(id)) return 'image'; if (videoNodeIds?.includes(id)) return 'video'; if (audioNodeIds?.includes(id)) return 'audio'; if (textNodeIds?.includes(id)) return 'text';
      return imageNodeIds || videoNodeIds || audioNodeIds || textNodeIds ? 'invalid' : 'unknown';
    });
    if (media === 'mixed') {
      if (kinds.some(k => !['audio','video','unknown'].includes(k)) || kinds.filter(k => k === 'video').length > 1 || kinds.filter(k => k === 'audio').length > 1 || !kinds.includes('unknown') && (!kinds.includes('video') || !kinds.includes('audio'))) throw Error('视频配音必须引用唯一视频和唯一音频，不能用图片或两段视频代替音频');
    } else {
      if (kinds.some(k => k !== media && k !== 'unknown')) throw Error(media === 'text' ? '音频生成只能连接可用的文本来源' : media === 'video' ? '派生任务的依赖必须产出视频' : '派生任务 inputs 必须引用当前有图片输出的节点，依赖必须产出图片');
      if (media === 'text' && !String(t.data.text ?? '').trim() && !refs.length) throw Error('请输入朗读文本或音乐描述，或连接文本来源');
    }
    if (t.kind === 'sceneComposite' && !refs.includes(String(t.data.backgroundInput))) throw Error('智能合成的背景必须引用本任务已连接的一张真实图片');
  }
}
export type AgentDerivedUpstream = { images: string[]; videos: string[]; audios: string[]; texts: string[] };
export function agentDerivedSourcePaths(kind: string, upstream: AgentDerivedUpstream): string[] {
  const c = getAgentDerivedCapability(kind), media = c?.source.media;
  if (c?.multiStage) return upstream.images;
  return media === 'video' ? upstream.videos : media === 'mixed' ? [...upstream.videos, ...upstream.audios] : media === 'text' ? [] : upstream.images;
}
export function assertAgentDerivedUpstream(kind: string, data: Record<string, unknown>, upstream: AgentDerivedUpstream): void {
  const c = getAgentDerivedCapability(kind); if (!c) return;
  // 多阶段的mixed是正文加参考图，正文内容由原多阶段执行器核验。
  if (c.multiStage && (c.source.media === 'mixed' || c.source.media === 'text')) return;
  if (c.source.media === 'text') { if (!String(data.text ?? '').trim() && !upstream.texts.join('').trim()) throw Error('音频任务缺少朗读文本或音乐描述'); return; }
  if (c.source.media === 'mixed') { if (upstream.videos.length !== 1 || upstream.audios.length !== 1 || upstream.images.length) throw Error('视频配音须连接唯一视频和唯一音频'); return; }
  const sources = agentDerivedSourcePaths(kind, upstream);
  if (sources.length < c.source.min || sources.length > c.source.max) throw Error(c.source.media === 'video' ? '派生任务须连接唯一实际视频' : c.source.min === 1 ? '派生任务须连接唯一实际图片，ComfyUI文本/视频输出不能作为图片' : '智能合成须连接背景和素材的实际图片');
}
export const AGENT_DERIVED_TASK_CONTEXT = {
  ...Object.fromEntries(Object.entries(AGENT_DERIVED_CAPABILITIES).map(([kind, c]) => [kind, { costClass: c.costClass, fields: c.fields, purpose: c.purpose, ...(c.plannerContext ?? {}) }])) as Record<AgentDerivedKind, { costClass: string; fields: string[]; purpose: string }>,
  dependency: '派生任务按各能力声明的来源类型和数量连接；单图片/视频用dependsOn或inputs，音频生成可直接写text或接文字；视频配音接一视频一音频，智能合成接明确背景和素材图片；多阶段先接llmText正文和所需参考图；imageEdit切图可输出多张；人工步骤必须提问并核对结果，沿原DAG执行/恢复。',
};
