import type { AgentRuntimeRun, AgentRuntimeTask, QuickElementJob } from '../types';
import { useBoard } from '../stores/boardStore';
import { changeAgentRun, getAgentRun } from './store';
import { agentFingerprint } from './fingerprint';
import { getAgentDerivedCapability } from './derivedCapabilities/index';
import { agentMultiQuestion, acceptAgentMultiConfirmation, isAgentMultiStage, type AgentMultiConfirmation } from './multiStepPolicy';

type State = { preparedSource?: string; pending?: AgentMultiConfirmation; confirmation?: AgentMultiConfirmation; childNodeId?: string };
const parameters = (task: AgentRuntimeTask, data: Record<string, unknown>) => Object.fromEntries(getAgentDerivedCapability(task.kind)!.fields.filter(k => data[k] !== undefined).map(k => [k, data[k]]));
/** 允许在问题中调整框选/素材；素材文件、上游正文、模型和其余要求仍须同源。 */
function sourceStamp(task: AgentRuntimeTask, data: Record<string, unknown>, upstream: { texts: string[]; images: string[] }) {
  const input = parameters(task, data); delete input.deliverables;
  return agentFingerprint({ kind: task.kind, input, upstream });
}
async function selection(task: AgentRuntimeTask, data: Record<string, unknown>): Promise<string> {
  return task.kind === 'parts' ? (await import('./multiStepParts')).agentPartsSelectionSignature(data.quickElementJob as QuickElementJob) : agentFingerprint(data.deliverables);
}
/** 调度器在模型预检前调用；免费准备与人工问题均不创建付费意图。 */
export async function prepareAgentMultiTask(runId: string, task: AgentRuntimeTask, signal: AbortSignal): Promise<boolean> {
  if (!isAgentMultiStage(task.kind)) return true;
  const { collectUpstream } = await import('../runner');
  const initial = getAgentRun(runId), boardId = initial.boardId, revision = initial.revision;
  const node = () => {
    signal.throwIfAborted(); const run = getAgentRun(runId), board = useBoard.getState(), n = board.nodes.find(n => n.id === task.nodeId);
    if (board.activeId !== boardId || run.revision !== revision || run.status === 'canceled' || !n || n.data.agentCapability !== task.kind) throw Error('原任务或素材已变化，未继续多阶段处理');
    return n;
  };
  let data = node().data as Record<string, unknown>, upstream = collectUpstream(task.nodeId);
  const frozenSource = sourceStamp(task, data, upstream), check = () => { const d = node().data; if (sourceStamp(task, d, collectUpstream(task.nodeId)) !== frozenSource) throw Error('准备期间原素材、正文或模型变化，请重新审阅'); };
  const update = (patch: Record<string, unknown>) => { check(); useBoard.getState().updateData(task.nodeId, patch, { result: true }); };
  getAgentDerivedCapability(task.kind)!.validate(parameters(task, data));
  let state = (data.multiStepState ?? {}) as State;
  if (state.preparedSource !== frozenSource) {
    if (task.attempts.some(a => a.status === 'unknown' || a.status === 'submitted')) throw Error('该步骤已有结果待核对，不会重新准备或重投');
    if (task.kind === 'parts') {
      if (upstream.images.length !== 1) throw Error('拆件须连接唯一平面总稿');
      update({ multiStepSource: upstream.images[0], result: upstream.images[0], multiStepState: {} });
      await (await import('./multiStepParts')).prepareAgentParts(task.nodeId, upstream.images[0], { signal, assertCurrent: check, update }); check();
      const current = node().data.quickElementJob as QuickElementJob;
      const config = { ...current.config, ...(data.modelId ? { modelId: data.modelId as string } : {}), ...(data.resolution ? { resolution: data.resolution as '2K' | '4K' } : {}), ...(data.quality ? { quality: data.quality as string } : {}) };
      const quick = await import('../quickElements'); check(); quick.editQuickElements(current, { config, requirements: String(data.requirements ?? current.requirements) }); check();
    } else if (task.kind !== 'creativePreset') {
      const prepared = (await import('./multiStepNative')).prepareAgentNativeStages(task.kind as import('./derivedCapabilities/multiNative').AgentNativeStageKind, data, upstream.texts); check(); update(prepared);
    }
    state = { preparedSource: frozenSource }; update({ multiStepState: state });
  }
  data = node().data; upstream = collectUpstream(task.nodeId);
  if (task.kind === 'parts' || task.kind === 'charCard') {
    const chosen = await selection(task, data); check();
    if (state.confirmation?.signature === frozenSource && state.confirmation.selection === chosen) {
      const count = task.kind === 'parts' ? state.confirmation.skipRedraw || data.redraw === false ? 0 : (data.quickElementJob as QuickElementJob).items.filter(i => i.selected).length : (data.deliverables as string[]).length;
      update({ multiStepImageCount: count }); return true;
    }
    if (!initial.goalSupervisor?.enabled) throw Error('拆件和角色素材需要在创作助手的持续目标中确认后继续');
    const question = agentMultiQuestion(initial, task, chosen, frozenSource);
    const pending: AgentMultiConfirmation = { taskId: task.id, kind: task.kind, selection: chosen, signature: frozenSource, questionId: question.id };
    update({ multiStepState: { preparedSource: frozenSource, pending }, agentSummary: task.kind === 'parts' ? '已完成免费识别，等待确认框选' : '已准备角色素材，等待确认勾选' });
    await changeAgentRun(runId, run => { check(); return { ...run, status: 'paused', goalSupervisor: { ...run.goalSupervisor!, phase: 'waiting_user', question, stopReason: '请确认当前选择后继续', updatedAt: Date.now() } }; });
    return false;
  }
  update({ multiStepImageCount: getAgentDerivedCapability(task.kind)!.requestCount?.(data) ?? 1 });
  return true;
}

/** 由原提问卡的真实用户回答调用；在答复时读取用户刚调整的框和勾选，不接受模型伪造确认。 */
export async function answerAgentMultiQuestion(run: AgentRuntimeRun, questionId: string, answer: string): Promise<void> {
  const task = run.tasks.find(t => { const n = useBoard.getState().nodes.find(n => n.id === t.nodeId); return (n?.data.multiStepState as State | undefined)?.pending?.questionId === questionId; });
  if (!task) return;
  const n = useBoard.getState().nodes.find(n => n.id === task.nodeId)!;
  const data = n.data as Record<string, unknown>, state = data.multiStepState as State, pending = state.pending!;
  const { collectUpstream } = await import('../runner'), signature = sourceStamp(task, data, collectUpstream(task.nodeId));
  if (signature !== pending.signature || useBoard.getState().activeId !== run.boardId || getAgentRun(run.id).revision !== run.revision) throw Error('原素材、正文或模型变化，请重新审阅任务；尚未确认付费生成');
  const chosen = await selection(task, data);
  const confirmation = acceptAgentMultiConfirmation({ ...pending, selection: chosen }, answer, { taskId: task.id, kind: task.kind, selection: chosen, signature });
  useBoard.getState().updateData(task.nodeId, { multiStepState: { ...state, pending: undefined, confirmation }, agentSummary: task.kind === 'parts' && confirmation.skipRedraw ? '已确认框选，将免费提取原像素' : '已确认选择，继续前仍会检查费用与任务预算' }, { result: true });
}
