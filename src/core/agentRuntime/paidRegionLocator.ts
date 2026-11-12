import type { AgentImageRequestHooks } from '../types';
import { exactAgentModel, agentModelAdmissionIdentity } from './models';
import { CUTOUT_SYSTEM } from '../semanticCutoutPlan';
import { remoteSHA, remoteCanonical } from '../services/remoteSubmitGuard';
import { getAgentRun } from './store';
import { agentModelAdmission } from './modelAdmissionStore';
import { sceneVision } from '../sceneComposite/runtime';
import { sceneModelImage } from '../sceneComposite/modelImages';

/** 关键词定位沿已冻结的识图模型，仅一次请求，先存意图再调用。 */
export function paidRegionLocator(hooks: AgentImageRequestHooks | undefined, data: Record<string, unknown>, assertCurrent: () => void) {
  return async (source: string, keyword: string, signal: AbortSignal = new AbortController().signal): Promise<unknown> => {
    if (!hooks?.region || typeof data.regionModelId !== 'string') throw Error('关键词定位尚未获得授权，请回到创作助手继续');
    const card = exactAgentModel('chat', data.regionModelId), identity = agentModelAdmissionIdentity('chat', data.regionModelId);
    const prompt = '定位图中的“' + keyword.trim() + '”，为局部图片编辑提供目标框及前景、背景点。只定位，不重绘图片。';
    signal.throwIfAborted(); assertCurrent();
    const image = await sceneModelImage(source, signal); signal.throwIfAborted(); assertCurrent();
    const imageSha256 = await remoteSHA(image);
    const requestSha256 = await remoteSHA(remoteCanonical({ model: data.regionModelId, system: CUTOUT_SYSTEM, prompt, imageSha256 }));
    const run = getAgentRun(hooks.owner.runId), interval = run.modelAdmission?.intervalMs;
    let lease: import('../types').AgentAdmissionLease | undefined, intended = false, received = false;
    const check = () => { signal.throwIfAborted(); assertCurrent(); hooks.assertCurrent(); if (JSON.stringify(agentModelAdmissionIdentity('chat', data.regionModelId as string)) !== JSON.stringify(identity)) throw Error('识图模型配置已变化，请重新规划'); };
    try {
      check();
      if (interval) {
        const deadlineAt = Date.now() + Math.max(1, run.limits.timeoutMs - (run.elapsedMs ?? 0));
        while (!lease) {
          const decision = await agentModelAdmission.tryAcquire({ identity, owner: { runId: hooks.owner.runId, boardId: hooks.owner.boardId, revision: hooks.owner.revision, taskId: hooks.owner.taskId, stage: 'generate' }, intervalMs: interval, deadlineAt }, signal);
          if (decision.kind === 'acquired') lease = decision.lease;
          else await agentModelAdmission.wait(signal, deadlineAt, decision.notBefore);
          check();
        }
        await agentModelAdmission.intent(lease, crypto.randomUUID());
      }
      intended = true;
      await hooks.region.beforeRequest(requestSha256); check();
      const raw = await sceneVision(card, [image], prompt, CUTOUT_SYSTEM, signal, undefined, { preauthorized: true });
      await hooks.region.received(); received = true; check();
      return raw;
    } catch (error) {
      if (intended && !received) { try { await hooks.region.failed(); } catch { /* 原意图可能尚未保存；不补造新请求。 */ } }
      throw error;
    } finally {
      if (lease) await agentModelAdmission.finish(lease, received ? 'terminal' : intended ? 'unknown' : 'unsubmitted');
    }
  };
}
