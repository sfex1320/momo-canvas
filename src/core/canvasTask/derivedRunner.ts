import { getAgentDerivedCapability, agentDerivedPaths } from '../agentRuntime/derivedCapabilities/index';
import type { AssetItem } from '../types';
import type { CanvasRunnerPolicy } from './runnerPolicy';
import { useBoard } from '../stores/boardStore';
import { useAssets } from '../stores/assetStore';
import { imageDims } from '../imageInfo';
import { assetToDataUrl, assetUrl } from '../services/assetFiles';
import { isTauri } from '../utils';
import { AGENT_DERIVED_FIELDS, isAgentDerivedKind, validateAgentDerivedData, resolveAgentEnhanceTarget, assertAgentDerivedFactorTarget } from '../agentRuntime/derivedTask';

/** 只扩统一单步入口：原放大/矢量实现、人工入口和生产门禁保持原样。 */
export async function runCanvasDerivedTask(id: string, policy: CanvasRunnerPolicy | undefined, original: (id: string) => Promise<void>, images: string[], settleAssets: () => Promise<unknown> = async () => {}): Promise<void> {
  if (!policy?.strict) throw Error('派生适配仅用于持久任务单步执行');
  policy.assertCurrent?.();
  const before = useBoard.getState().nodes.find(n => n.id === id);
  const nodeKind = before?.data.agentCapability === 'svgDraw' ? 'svgDraw' : before?.type ?? '';
  if (!before || !isAgentDerivedKind(nodeKind) || !isTauri && !['imageEdit','sceneComposite','relight','multiAngle','svgDraw'].includes(nodeKind)) throw Error('派生任务须在桌面版连接唯一实际图片');
  const kind = nodeKind, capability = getAgentDerivedCapability(kind)!, data = before.data as Record<string, unknown>;
  if (images.length < capability.source.min || images.length > capability.source.max) throw Error('处理节点的实际图片或视频数量不符，请检查连线');
  assertAgentDerivedFactorTarget(data);
  const input = Object.fromEntries(Object.entries(data).filter(([key]) => AGENT_DERIVED_FIELDS[kind].includes(key) && !(data.factor !== undefined && key === 'target')));
  validateAgentDerivedData(kind, input);
  const context = { id, data, sources: images, original, assertCurrent: policy.assertCurrent, prepareEnhance: async () => {
    const size = await imageDims(images[0]); policy.assertCurrent?.();
    if (!size) throw Error('派生任务无法解码源图');
    const target = resolveAgentEnhanceTarget(data, size);
    const { estimateEnhanceResources } = await import('../enhanceEstimate');
    const estimate = estimateEnhanceResources(size.w, size.h, { ...data, target: target.target } as unknown as import('../types').EnhanceLocalData);
    if (estimate.ramMb > 24000) throw Error('放大目标超过节点内存安全上限');
    // 倍率是本次明确规划值；仅将其确定性换算成原 runner 接受的长边。
    if (data.factor !== undefined) useBoard.getState().updateData(id, { target: target.target, agentFactorTarget: target.target }, { result: true });
  } };
  await capability.prepare?.(context);
  policy.assertCurrent?.();
  await policy.submit();
  policy.assertCurrent?.();
  const prior = new Set(useAssets.getState().items.map(a => a.id));
  await capability.execute(context);
  // 原付费runner会保留原始错误分类，不能被结果字符串吞掉而重投。
  if (policy.error) return;
  await settleAssets();
  policy.assertCurrent?.();
  const node = useBoard.getState().nodes.find(n => n.id === id), output = node?.data as Record<string, unknown> | undefined;
  const outputs = output ? agentDerivedPaths(kind, output) : [];
  if (!output || output.status !== 'done' || !outputs.length || outputs.length > capability.maxOutputs) {
    policy.error = Object.assign(Error(String(output?.blockedReason ?? output?.error ?? '派生节点未产出本轮结果')), { knownContentFailure: !!output?.blockedReason }); return;
  }
  policy.outputs = outputs;
  if (kind === 'enhanceLocal' && data.engine === 'model') useBoard.getState().updateData(id, { agentSummary: 'Agent 模型重绘' + (output.modelLocalUsed ? ' → 本地放大' : '') + ' · ' + output.resultW + '×' + output.resultH }, { result: true });
  if (output.productionReady !== true && !capability.retainRejectedOutputs) { policy.completed = true; return; }
  // 原放大自动收录；矢量原入口按需收录。仅原本轮主产物可以绑定当前attempt。
  const assetKind = capability.outputKind;
  const fresh = useAssets.getState().items.filter(a => !prior.has(a.id) && !a.deletedAt && a.nodeId === id && a.boardId === policy.boardId && a.kind === assetKind);
  const orderedIds = Array.isArray(output.derivedAssetIds) ? output.derivedAssetIds as string[] : undefined;
  if (orderedIds && (orderedIds.length !== outputs.length || new Set(orderedIds).size !== orderedIds.length)) throw Error('结果文件与保存顺序不一致，请检查本次结果');
  const registered: string[] = [];
  for (const [index, path] of outputs.entries()) {
    let asset: AssetItem | null | undefined = orderedIds ? fresh.find(a => a.id === orderedIds[index]) : fresh.find(a => a.path === path || assetUrl(a.path) === path) ?? (outputs.length === 1 ? fresh[0] : undefined);
    if (!asset) asset = await useAssets.getState().collect({ src: await assetToDataUrl(path, assetKind === 'vector' ? 'image/svg+xml' : undefined), kind: assetKind, nodeId: id, boardId: policy.boardId, model: `Agent · ${String(data.engine ?? kind)}`, name: capability.assetName }, { assertCurrent: () => policy.assertCurrent?.() });
    policy.assertCurrent?.();
    if (!asset) throw Error('派生产物登记失败，保留原结果待核对');
    registered.push(asset.id);
  }
  if (new Set(registered).size !== outputs.length) throw Error('派生产物重复，保留结果待核对');
  policy.assetIds = registered; policy.completed = true;
}
