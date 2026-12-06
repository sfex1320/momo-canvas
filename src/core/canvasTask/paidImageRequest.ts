import { isMockCard } from '../mockProviderPolicy';
import type { ModelCard, CodexOriginalScope } from '../types';
import type { ImageGenReq } from '../services/imageGen';
import type { CanvasRunnerPolicy } from './runnerPolicy';
import { useAssets } from '../stores/assetStore';
import { useBoard } from '../stores/boardStore';
import { agentImageRequestAssetId } from '../services/imageRequestDispatch';
import { agentFingerprint } from '../agentRuntime/fingerprint';
import { DERIVED_OUTPUT_FIELDS } from '../derivedOutputFields';
import { fetchBytes } from '../services/assetFiles';

type PaidRequestOptions = Pick<ImageGenReq, 'imageRequests' | 'onRequestImages' | 'onCodexOriginalResult' | 'codexRecoveryScope'> & { subscriptionAuthorized?: boolean };
/** 模型原始图逐笔保存；最终编辑图由原派生流程另存，不能互相替代。 */
export async function paidImageRequestOptions(id: string, policy: CanvasRunnerPolicy | undefined, card: ModelCard, prompt: string): Promise<PaidRequestOptions> {
  if (!policy?.strict) return {};
  policy.assertCurrent?.();
  if (!policy.submitted || !policy.imageRequests) throw Error('本次图片处理尚未获得授权，请回到创作助手继续');
  const hooks = policy.imageRequests, owner = hooks.owner;
  const originalIds: string[] = [];
  const saveOriginalId = (assetId: string) => { originalIds.push(assetId); try { policy.assertCurrent?.(); } catch { return; } useBoard.getState().updateData(id, { paidOriginalAssetIds: [...originalIds] }, { boardId: owner.boardId, result: true }); };
  const meta = { ...(isMockCard(card) ? { testModel: true as const } : {}), kind: 'image' as const, nodeId: id, boardId: owner.boardId, prompt, model: card.model, name: '模型原始输出 · ' + prompt.slice(0, 60),
    agentRun: { runId: owner.runId, taskId: owner.taskId, attemptId: owner.attemptId, inputAssetIds: [...(hooks.inputAssetIds ?? [])], version: owner.revision } };
  const excluded = new Set<string>([...DERIVED_OUTPUT_FIELDS, 'results', 'picked', 'inputSig', 'history', 'rev']);
    const capture = async (): Promise<CodexOriginalScope> => {
      policy.assertCurrent?.(); const board = useBoard.getState(), node = board.nodes.find(n => n.id === id);
      if (!node || board.activeId !== owner.boardId) throw Error('图片来源已变化，未提交');
      const version = () => { const live = useBoard.getState(), n = live.nodes.find(n => n.id === id); return agentFingerprint({ boardId: live.activeId, kind: n?.type, data: n && Object.fromEntries(Object.entries(n.data).filter(([key]) => !excluded.has(key))), edges: live.edges.filter(e => e.target === id) }); };
      const before = version(), files: string[] = [];
      // 实际参考文件也纳入原任务恢复范围，不只比较路径。
      const { collectUpstream } = await import('../runner');
      for (const src of collectUpstream(id).images) { const { bytes } = await fetchBytes(src); policy.assertCurrent?.(); files.push(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer)), b => b.toString(16).padStart(2, '0')).join('')); }
      if (before !== version()) throw Error('读取图片期间来源已变化，未提交');
      return { boardId: owner.boardId, nodeId: id, runId: owner.runId, taskId: owner.taskId, attemptId: owner.attemptId, inputSignature: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify({ before, files })))), b => b.toString(16).padStart(2, '0')).join('') };
    };
    const frozen = await capture(); policy.assertCurrent?.();
    const assertSource = async () => { const current = await capture(); if (current.inputSignature !== frozen.inputSignature) throw Error('图片提交前原图或参数已变化'); };
    const originalRegion = hooks.region;
    const region = originalRegion ? { ...originalRegion, beforeRequest: async (sha: string) => { await assertSource(); await originalRegion.beforeRequest(sha); } } : undefined;
    if (region) hooks.region = region;
  if (card.protocol === 'codex') {
    return { subscriptionAuthorized: true, codexRecoveryScope: async () => { const current = await capture(); if (current.inputSignature !== frozen.inputSignature) throw Error('会员图片提交前原图已变化'); return current; },
      onCodexOriginalResult: async outputs => { for (const output of outputs) { const asset = await useAssets.getState().collect({ ...meta, src: output.src, codexOriginal: output.provenance }); if (!asset) throw Error('原始图片保存失败，请检查存储空间'); saveOriginalId(asset.id); } } };
  }
  const byRequest = new Map<string, string[]>();
  return { imageRequests: { ...hooks, beforeRequest: async descriptor => { await assertSource(); return hooks.beforeRequest(descriptor); } }, onRequestImages: async (requestId, images, offset = 0) => {
    const ids = [...(byRequest.get(requestId) ?? [])];
    if (offset !== ids.length) throw Error('原图片保存顺序已变化，已停止后续处理');
    for (const [index, src] of images.entries()) {
      const assetId = await agentImageRequestAssetId(requestId, offset + index); hooks.assertReceiptOwner(requestId);
      const asset = await useAssets.getState().collect({ ...meta, src }, { assetId, assertCurrent: () => hooks.assertReceiptOwner(requestId) });
      if (!asset) throw Error('原始图片保存失败，保留本次请求待检查');
      saveOriginalId(asset.id); ids.push(asset.id); byRequest.set(requestId, [...ids]); await hooks.assets(requestId, [...ids]);
    }
    if (!images.length) await hooks.assets(requestId, [...ids]);
    policy.assertCurrent?.();
  } };
}
