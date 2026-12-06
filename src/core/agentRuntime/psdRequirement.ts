import type { AgentPlanDraft, AgentTaskDraft } from '../types';
import { agentRequirementPrefixNegated } from './capabilityDemand';

function psdRequirementClauses(original: string): string[] {
  const prose = original.replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`/gu, ' ');
  const text = prose.replace(/“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|"(?:\\.|[^"\\])*"/gu, quoted => {
    const label = quoted.slice(1, -1).trim();
    // 只包格式名的引号属于当前要求；整句引用仍不提供写入授权。
    return /^(?:分层\s*)?PSD(?:\s*(?:分层|文件|格式))?$|^分层文件$/iu.test(label) ? label : ' ';
  });
  return text.split(/[，,；;。.!?！？\n]|但是|但|而是|然后|不过/gu).filter(clause => !/^(?:\s*请)?\s*(?:解释|说明|介绍|了解|举例|比如|例如|示例|参考文案)|(?:是什么|怎么用|有哪些|支持哪些|支持吗|有何区别)/u.test(clause));
}
function negatedPsdRequirement(prefix: string, suffix: string): boolean {
  return agentRequirementPrefixNegated(prefix) || /(?:先不|暂不|不再)[^，,；;。\n]{0,20}$/u.test(prefix) || /^\s*(?:先|暂时|暂)?\s*(?:不要|不用|不需要|不必|无需)/u.test(suffix);
}

/** 只认本轮原话中的交付要求；引用、示例和格式询问不能触发文件写入。 */
export function agentPsdRequested(original: string): boolean {
  for (const clause of psdRequirementClauses(original)) {
    for (const match of clause.matchAll(/\bpsd\b|分层文件|(?:PS|Photoshop)\s*(?:里|中)?\s*(?:能|可以|可)?\s*改字/giu)) {
      const prefix = clause.slice(0, match.index), suffix = clause.slice(match.index! + match[0].length);
      if (negatedPsdRequirement(prefix, suffix)) continue;
      return true;
    }
  }
  return false;
}

function editablePsdTextRequested(original: string): boolean {
  for (const clause of psdRequirementClauses(original)) for (const match of clause.matchAll(/(?:PS|Photoshop)\s*(?:里|中)?\s*(?:能|可以|可)?\s*(?:改字|修改文字|编辑文字)|(?:原生|可编辑)(?:的)?(?:文字|文本)(?:层)?|(?:文字|文本)(?:层)?[^，,；;。\n]{0,8}可编辑/giu)) {
    if (!negatedPsdRequirement(clause.slice(0, match.index), clause.slice(match.index! + match[0].length))) return true;
  }
  return false;
}

const sourceKinds = new Set(['llmText', 'imageGen', 'imageEdit', 'enhanceLocal', 'vectorize', 'comfy', 'parts', 'sceneComposite', 'relight', 'multiAngle']);
function artworkSource(task: AgentTaskDraft, original: string): boolean {
  if (sourceKinds.has(task.kind)) return true;
  // 标题正文可用静态文字节点；要求、计划和过程记录不能冒充作品文案。
  return task.kind === 'prompt' && /标题|正文|副标题|标语|文字层|排字/u.test(task.goal) && !/要求|说明|执行|计划/u.test(task.goal) && !!String(task.data.text ?? '').trim() && String(task.data.text).trim() !== original.trim();
}
function assertLayeredCreation(draft: AgentPlanDraft, sources: readonly AgentTaskDraft[], hasExistingInputs: boolean, original: string): void {
  if (hasExistingInputs || !draft.tasks.some(task => ['imageGen', 'comfy', 'relight', 'multiAngle', 'parts'].includes(task.kind))) return;
  if (sources.length < 2) throw Error('分层 PSD 需要独立的背景、主体或装饰和标题正文来源；单张新生成整图只会得到一层，请按原要求分别制作图层，不能冒称已经拆层');
  if (editablePsdTextRequested(original) && !sources.some(source => source.kind === 'prompt' || source.kind === 'llmText')) throw Error('用户要求在 PS 里改字，请为标题、正文建立独立文字来源后再导出；不能把两张位图当作可编辑文字');
}

/** 原模型计划保留在回执；仅按真实用户要求补一个免费后置步骤，不改设计内容。 */
export function withAgentPsdExportPlan(draft: AgentPlanDraft, original: string, designRequest = false): AgentPlanDraft {
  const requested = agentPsdRequested(original), existing = draft.tasks.filter(task => task.kind === 'psdExport');
  if (!requested) {
    if (existing.length) throw Error('用户未明确要求分层 PSD，请移除自动导出步骤；成品卡仍可手动导出');
    return draft;
  }
  if (draft.questions.length && !draft.tasks.length) return draft;
  const layouts = draft.tasks.filter(task => task.kind === 'llmText');
  if (existing.length) {
    if (designRequest && (existing.length !== 1 || layouts.length !== 1 || existing[0].dependsOn.length !== 1 || existing[0].dependsOn[0] !== layouts[0].id || existing[0].inputs.length)) throw Error('设计 PSD 必须只依赖本轮真实布局交付，不接受其他来源或重复导出');
    if (!designRequest) for (const task of existing) assertLayeredCreation(draft, task.dependsOn.flatMap(id => draft.tasks.filter(source => source.id === id && artworkSource(source, original))), task.inputs.length > 0, original);
    return draft;
  }
  if (draft.tasks.length >= 32) throw Error('自动导出 PSD 后会超过 32 项任务上限，请合并计划中的其他步骤');
  if (designRequest && layouts.length !== 1) throw Error('设计 PSD 需要唯一的真实布局任务');
  const sources = designRequest ? layouts : draft.tasks.filter(task => artworkSource(task, original) && !draft.tasks.some(other => artworkSource(other, original) && other.dependsOn.includes(task.id)));
  if (!sources.length) {
    if (draft.questions.length) return draft;
    throw Error('PSD 导出需要已完成的设计图层或明确选中的图片与文字来源');
  }
  if (!designRequest) assertLayeredCreation(draft, sources, false, original);
  let id = 'psd_export', suffix = 1;
  while (draft.tasks.some(task => task.id === id)) id = `psd_export_${suffix++}`;
  const task: AgentTaskDraft = { id, kind: 'psdExport', goal: '导出分层 PSD', data: { title: '分层设计' }, dependsOn: sources.map(source => source.id), inputs: [], agent: 'production', skills: [], priority: 50 };
  return { ...draft, tasks: [...draft.tasks, task] };
}
