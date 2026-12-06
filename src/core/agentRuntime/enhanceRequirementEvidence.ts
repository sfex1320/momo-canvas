import type { AgentGoalDeliverable, AgentRuntimeRun, AgentRuntimeTask, AgentTaskDraft } from '../types';
import { agentDerivedEvidenceCurrent } from './derivedQuality';
import { getAgentDerivedCapability } from './derivedCapabilities/index';
import { isAgentTaskDisposed } from './taskDisposition';
import { agentEnhanceRequirements, assertAgentEnhanceRequirement, type AgentEnhanceRequirement } from './enhanceRequirement';

type ImageSizes = Readonly<Record<string, { w: number; h: number }>>;
const inputId = (task: AgentTaskDraft) => task.inputs[0] ?? task.dependsOn[0];
const positiveSize = (w: unknown, h: unknown) => Number.isSafeInteger(w) && Number(w) > 0 && Number.isSafeInteger(h) && Number(h) > 0;
function sameSource(task: AgentTaskDraft, requirement: AgentEnhanceRequirement, run?: AgentRuntimeRun): boolean {
  const id = inputId(task), nodeId = task.inputs[0] ? id : run?.tasks.find(t => t.id === id)?.nodeId ?? id;
  return !requirement.inputNodeIds || requirement.inputNodeIds.some(source => source === id || source === nodeId);
}

/** 错误同时给出可直接改正的任务参数；不把裁剪或改尺寸当作放大。 */
export function agentEnhanceRequirementCorrection(requirement: AgentEnhanceRequirement): string {
  const target = requirement.longEdge === 3840 ? '4k' : requirement.longEdge === 7680 ? '8k' : requirement.longEdge === 15360 ? '16k' : { longEdge: requirement.longEdge };
  const data = { engine: requirement.engine ?? 'local', ...(requirement.factor !== undefined ? { factor: requirement.factor } : { target }) };
  const inputs = requirement.inputNodeIds?.length ? requirement.inputNodeIds.slice(0, 1) : ['已核实的原图节点ID'];
  const example = `{engine:${JSON.stringify(data.engine)},${requirement.factor !== undefined ? `factor:${requirement.factor}` : `target:${JSON.stringify(target)}`}}`;
  return `用户要求${requirement.engine === 'vosr' ? 'VOSR 2.0' : requirement.engine === 'local' ? '本地' : ''}放大到${requirement.label}：请规划 kind:"enhanceLocal"，inputs:${JSON.stringify(inputs)}，data:${example}；不能用 imageEdit 的裁剪/改尺寸代替放大`;
}

/** 追加其他工作时，也须按实际源像素验证旧待办的倍率；不重查旧服务环境或技能。 */
export function agentPendingEnhanceTasks(run: AgentRuntimeRun): AgentRuntimeTask[] {
  return run.tasks.filter(task => task.kind === 'enhanceLocal' && task.data.factor !== undefined && ['pending', 'ready', 'waiting_approval'].includes(task.status) && !isAgentTaskDisposed(run, task.id));
}

/** 成功状态、任务goal和请求尺寸都不是输出事实，须核对当前同源证明与实际尺寸。 */
export function agentEnhanceTaskSatisfies(run: AgentRuntimeRun, task: AgentRuntimeTask, requirement: AgentEnhanceRequirement, imageSizes: ImageSizes = {}): boolean {
  if (task.kind !== 'enhanceLocal' || task.status !== 'succeeded' || isAgentTaskDisposed(run, task.id) || !sameSource(task, requirement, run)
    || requirement.engine && (task.data.engine ?? 'local') !== requirement.engine || task.quality.some(q => !q.passed && q.severity !== 'warning')) return false;
  const proof = agentDerivedEvidenceCurrent(run, task);
  if (!proof || requirement.engine && proof.engine !== requirement.engine) return false;
  const facts = proof.facts, source = imageSizes[inputId(task)] ?? (positiveSize(facts?.sourceWidth, facts?.sourceHeight) ? { w: Number(facts!.sourceWidth), h: Number(facts!.sourceHeight) } : undefined);
  // 旧证明没有源图像素时，倍率只能由同源dimensions检查已核实的factor证明；不能用target猜源图。
  if (requirement.factor !== undefined && !source && !(typeof task.data.factor === 'number' && task.data.factor >= requirement.factor)) return false;
  const minimum = requirement.factor !== undefined ? source ? Math.round(Math.max(source.w, source.h) * requirement.factor) : 1 : requirement.longEdge!;
  return proof.assets.every(asset => positiveSize(asset.width, asset.height) && Math.max(asset.width!, asset.height!) >= minimum
    && (!source || Math.max(asset.width!, asset.height!) > Math.max(source.w, source.h)));
}

/** 初次规划和追加后的整体计划共用；旧成功任务只有真实达标才豁免新增。 */
export function assertAgentEnhancePlanCoverage(tasks: readonly AgentTaskDraft[], requirements: readonly AgentEnhanceRequirement[], resources: { imageSizes?: ImageSizes; historicalTaskIds?: readonly string[]; existingRun?: AgentRuntimeRun } = {}): void {
  for (const requirement of requirements) {
    const covered = tasks.some(task => {
      if (task.kind !== 'enhanceLocal' || !sameSource(task, requirement, resources.existingRun)) return false;
      if (resources.historicalTaskIds?.includes(task.id)) {
        const old = resources.existingRun?.tasks.find(t => t.id === task.id);
        if (!old) return false;
        if (old.status === 'succeeded') return agentEnhanceTaskSatisfies(resources.existingRun!, old, requirement, resources.imageSizes);
        if (!['pending', 'ready', 'waiting_approval'].includes(old.status) || isAgentTaskDisposed(resources.existingRun!, old.id)) return false;
      }
      try { assertAgentEnhanceRequirement(task.data, resources.imageSizes?.[inputId(task)], [requirement], requirement.inputNodeIds?.includes(inputId(task)) ? inputId(task) : requirement.inputNodeIds?.[0]); return true; }
      catch { return false; }
    });
    if (!covered) throw Error(agentEnhanceRequirementCorrection(requirement));
  }
}

function sourceSelection(run: AgentRuntimeRun): { ids: string[]; ordinalsVerified: boolean } {
  const owned = new Set(run.tasks.map(t => t.nodeId)), originalIds = Object.keys(run.contextSignatures ?? {}).filter(id => !owned.has(id));
  // 顺序来自程序提交的实际图片目录，文字节点不会占“第N张”，追加来源也不能改变原顺序。
  for (const receipt of [...(run.planningReceipts ?? [])].reverse()) {
    if (receipt.status !== 'accepted') continue;
    for (const message of receipt.request.messages) {
      if (message.role !== 'user') continue;
      try {
        const request = JSON.parse(message.text), sizes = request?.sourceImageSizes;
        if (sizes && typeof sizes === 'object' && !Array.isArray(sizes)) {
          const ids = Object.keys(sizes).filter(id => originalIds.includes(id) && positiveSize(sizes[id]?.w, sizes[id]?.h));
          return { ids, ordinalsVerified: true };
        }
      } catch { /* 旧请求无实际图片目录时不猜第N张。 */ }
    }
  }
  const imageInputs = new Set(run.tasks.filter(t => getAgentDerivedCapability(t.kind)?.source.media === 'image').flatMap(t => t.inputs));
  return { ids: originalIds.filter(id => imageInputs.has(id)), ordinalsVerified: false };
}
const hasOrdinal = (text: string) => /第\s*[一二两三四五六七八九十\d]+\s*(?:张|幅|个)/u.test(text);
export function agentRunEnhanceRequirements(run: AgentRuntimeRun): AgentEnhanceRequirement[] {
  const selection = sourceSelection(run), userText = [run.contentPolicy?.source ?? run.goal, ...(run.questions ?? []).filter(q => q.answer).map(q => q.answer)].join('\n');
  const requirements = agentEnhanceRequirements(userText, run.goalSupervisor?.deliverables.map(d => d.sourceText), selection.ids);
  return !selection.ordinalsVerified && hasOrdinal(userText) ? requirements.map(r => ({ ...r, inputNodeIds: [] })) : requirements;
}

/** 排版/矢量等并列条目不被放大约束污染；放大条目及完整目标仍须有真实达标产物。 */
export function agentEnhanceDeliverableRequirements(run: AgentRuntimeRun, row: Pick<AgentGoalDeliverable, 'kind' | 'sourceText'>): AgentEnhanceRequirement[] {
  if (!['goal', 'delivery', 'image', 'assets'].includes(row.kind ?? '')) return [];
  const requirements = agentRunEnhanceRequirements(run);
  if (!requirements.length) return [];
  const selection = sourceSelection(run);
  const explicit = agentEnhanceRequirements(row.sourceText, [], selection.ids);
  if (!selection.ordinalsVerified && hasOrdinal(row.sourceText ?? '')) return explicit.map(r => ({ ...r, inputNodeIds: [] }));
  if (explicit.length) return explicit.map(r => {
    const required = requirements.find(full => full.engine && full.longEdge === r.longEdge && full.factor === r.factor && (!full.inputNodeIds || !r.inputNodeIds || full.inputNodeIds.some(id => r.inputNodeIds!.includes(id))));
    return required ? { ...r, engine: required.engine } : r;
  });
  return /本地放大|(?:放大|超分)(?:分支|任务|处理|结果|输出)/u.test(row.sourceText ?? '') ? requirements : [];
}

export function agentUnmetEnhanceFeedback(run: AgentRuntimeRun): string | undefined {
  const unmet = agentRunEnhanceRequirements(run).filter(requirement => !run.tasks.some(task => agentEnhanceTaskSatisfies(run, task, requirement)));
  if (!unmet.length) return;
  return [...new Set(unmet.map(agentEnhanceRequirementCorrection))].join('；') + '。请用 action:"append" 追加上述真实任务，已验证的其他成果保留；需要参数说明时读取 goal.read_capability({"kind":"enhanceLocal"})。';
}
