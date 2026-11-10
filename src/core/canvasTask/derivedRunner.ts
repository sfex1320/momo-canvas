import type { AssetItem } from '../types';
import type { CanvasRunnerPolicy } from './runnerPolicy';
import { useBoard } from '../stores/boardStore';
import { useAssets } from '../stores/assetStore';
import { imageDims } from '../imageInfo';
import { assetToDataUrl } from '../services/assetFiles';
import { isTauri } from '../utils';
import { AGENT_DERIVED_FIELDS, isAgentDerivedKind, validateAgentDerivedData, resolveAgentEnhanceTarget, assertAgentDerivedFactorTarget } from '../agentRuntime/derivedTask';

/** 只扩统一单步入口：原放大/矢量实现、人工入口和生产门禁保持原样。 */
export async function runCanvasDerivedTask(id: string, policy: CanvasRunnerPolicy | undefined, original: (id: string) => Promise<void>, images: string[], settleAssets: () => Promise<unknown> = async () => {}): Promise<void> {
  if (!policy?.strict) throw Error('派生适配仅用于持久任务单步执行');
  policy.assertCurrent?.();
  const before = useBoard.getState().nodes.find(n => n.id === id);
  if (!before || !isAgentDerivedKind(before.type ?? '') || !isTauri || images.length !== 1) throw Error('派生任务须在桌面版连接唯一实际图片');
  const kind = before.type as 'enhanceLocal' | 'vectorize', data = before.data as Record<string, unknown>;
  assertAgentDerivedFactorTarget(data);
  const input = Object.fromEntries(Object.entries(data).filter(([key]) => AGENT_DERIVED_FIELDS[kind].includes(key) && !(data.factor !== undefined && key === 'target')));
  validateAgentDerivedData(kind, input);
  if (kind === 'enhanceLocal') {
    const size = await imageDims(images[0]); policy.assertCurrent?.();
    if (!size) throw Error('派生任务无法解码源图');
    const target = resolveAgentEnhanceTarget(data, size);
    const { estimateEnhanceResources } = await import('../enhanceEstimate');
    const estimate = estimateEnhanceResources(size.w, size.h, { ...data, target: target.target } as unknown as import('../types').EnhanceLocalData);
    if (estimate.ramMb > 24000) throw Error('放大目标超过节点内存安全上限');
    // 倍率是本次明确规划值；仅将其确定性换算成原 runner 接受的长边。
    if (data.factor !== undefined) useBoard.getState().updateData(id, { target: target.target, agentFactorTarget: target.target }, { result: true });
  }
  policy.assertCurrent?.();
  await policy.submit();
  policy.assertCurrent?.();
  const prior = new Set(useAssets.getState().items.map(a => a.id));
  await original(id);
  await settleAssets();
  policy.assertCurrent?.();
  const node = useBoard.getState().nodes.find(n => n.id === id), output = node?.data as Record<string, unknown> | undefined;
  if (!output || output.status !== 'done' || typeof output.result !== 'string' || !output.result) {
    policy.error = Object.assign(Error(String(output?.blockedReason ?? output?.error ?? '派生节点未产出本轮结果')), { knownContentFailure: !!output?.blockedReason }); return;
  }
  policy.outputs = [output.result];
  if (output.productionReady !== true) { policy.completed = true; return; }
  // 原放大自动收录；矢量原入口按需收录。仅原本轮主产物可以绑定当前attempt。
  const assetKind = kind === 'vectorize' ? 'vector' : 'image';
  let asset: AssetItem | null | undefined = useAssets.getState().items.find(a => !prior.has(a.id) && !a.deletedAt && a.nodeId === id && a.boardId === policy.boardId && a.kind === assetKind);
  if (!asset) asset = await useAssets.getState().collect({ src: await assetToDataUrl(output.result, kind === 'vectorize' ? 'image/svg+xml' : undefined), kind: assetKind, nodeId: id, boardId: policy.boardId, model: `Agent 本地派生 · ${String(data.engine ?? kind)}`, name: kind === 'vectorize' ? 'Agent 智能矢量' : 'Agent 放大结果' }, { assertCurrent: () => policy.assertCurrent?.() });
  policy.assertCurrent?.();
  if (!asset) throw Error('派生产物登记失败，保留原结果待核对');
  policy.assetIds = [asset.id]; policy.completed = true;
}
