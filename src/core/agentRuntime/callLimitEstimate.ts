import type { AgentRuntimeRun, AgentRuntimeTask } from '../types';
import { imageCountCapability } from '../imageCount';
import { useSettings } from '../stores/settingsStore';
import { inspectAgentModel, exactAgentModel } from './models';
import { agentMultiRequestCount, isAgentMultiStage } from './multiStepPolicy';
import { agentStepCallCount, agentRemainingCallEstimate, agentRemainingCostEstimate } from './callLimits';
import { requiresSemanticCanvasSections } from './semanticCanvasSections';

/** 复用适配器的 batch/per-image 声明和多阶段能力 requestCount，不自行按图片张数猜请求数。 */
export function agentGenerationRequestCount(task: AgentRuntimeTask, inspection: { imageRequestCount?: number }): number {
  if (inspection.imageRequestCount !== undefined) return inspection.imageRequestCount;
  if (isAgentMultiStage(task.kind)) return agentMultiRequestCount(task.kind, task.data);
  if (task.kind !== 'imageGen') return 1;
  const card = exactAgentModel('image', task.data.modelId as string), proto = useSettings.getState().settings.customProtocols?.find(p => `custom:${p.id}` === card.protocol);
  return imageCountCapability(card, proto).requests === 'per-image' ? Number(task.data.count ?? 1) : 1;
}

export function estimateAgentCallLimit(run: AgentRuntimeRun) {
  const g = run.goalSupervisor;
  // 现行最短交付路径：decompose 冻结要求一次、complete 一次；排版 preview/apply 各需一次决定。
  // 16轮是停止上限而非预留；已完成的工具决定和已保存的质量检查不重复预留。
  let reviewCalls = g && g.phase !== 'completed' ? (g.manifestFrozen ? 0 : 1) + 1 : 0;
  if (g && g.phase !== 'completed' && requiresSemanticCanvasSections(run)) {
    const layout = g.toolReceipts?.filter(t => t.tool === 'canvas.arrange' && t.status === 'done') ?? [];
    reviewCalls += layout.some(t => t.args.operation === 'apply') ? 0 : layout.some(t => t.args.operation === 'preview') ? 1 : 2;
  }
  // 媒体交付每任务一次模型质检；原生文字复用正文审核，派生处理使用 local-evidence。
  if (run.goalLifecycle) reviewCalls += run.tasks.filter(t => ['imageGen', 'videoGen', 'audioGen'].includes(t.kind) && t.status !== 'canceled' && !run.goalLifecycle!.reviews.some(r => r.taskId === t.id && r.status === 'done')).length;
  return agentRemainingCallEstimate(run, task => {
    if (task.contentReviewPending || ['prompt', 'note'].includes(task.kind)) return agentStepCallCount(task);
    return agentStepCallCount(task, { requestCount: agentGenerationRequestCount(task, {}), region: task.kind === 'imageEdit' && typeof task.data.regionModelId === 'string' ? true : undefined });
  }, reviewCalls);
}

/** 与调度准入复用 inspectAgentModel；未落图也只读已冻结的任务数据。 */
export function estimateAgentCostLimit(run: AgentRuntimeRun) {
  if (!run.tasks.length) return { kind: 'cost' as const, estimatedCost: null, remainingCost: null, remainingSteps: 0 };
  return agentRemainingCostEstimate(run, task => {
    try { return inspectAgentModel(task); }
    catch { return { estimatedCost: null }; } // 配置/日预算问题仍由原执行预检说明，不能为它另猜单价。
  });
}
