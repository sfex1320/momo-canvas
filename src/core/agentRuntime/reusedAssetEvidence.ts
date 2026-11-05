import type { AgentRuntimeRun, AppNode, AssetItem } from '../types';

/** 只证明本轮原样引用，不把旧资产重新标记成新生成或新的语义质检。 */
export type ReusedAssetReceipt = {
  schemaVersion: 1; boardId: string; conversationId: string; assetId: string; nodeId: string;
  kind: 'image' | 'text'; assetVersion: string; nodeSourceHash: string; sourceHash: string;
  runId?: string; toolReceiptId?: string;
};
export type VerifiedReusedAsset = ReusedAssetReceipt & { toolReceiptId: string; runId: string; assetName: string; path?: string; byteLength?: number; qualityScope: 'exact-source-only' };
export const isExactReuseRequirement = (source: string) => /复用|引用已有|使用已有/.test(source)
  // 仅去掉来源名词前的完成态定语；“生成新图并复用”等动作仍须内容审核。
  && !/修改|重绘|编辑|改成|变成|换成|生成|创作|设计|美化|去除/.test(source.replace(/(?:(?:本次|此次)(?:已经|已|实际)*|已(?:经)?(?:实际)?|实际)(?:生成|创作|设计)的(?=(?:新|已有|原始|图|素材|资产|插画|画作|作品|提示词|文本|文字|文案))/gu, ''));
/** 原文明示文本才允许提示词分支；泛资产默认媒体，不从工具回包倒推交付类型。 */
export function expectedReusedAssetKind(source: string): 'text' | 'image' | 'video' | 'audio' {
  if (/提示词|文本|文字|文案/.test(source)) return 'text';
  if (/视频|影片|片段|短片/.test(source)) return 'video';
  if (/音频|声音|音轨|音乐/.test(source)) return 'audio';
  return 'image';
}
const canonical = (value: unknown): string => JSON.stringify(value, (_key, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v);
export const reuseHashBytes = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer)), b => b.toString(16).padStart(2, '0')).join('');
const hashText = (text: string) => reuseHashBytes(new TextEncoder().encode(text));
export const reuseAssetVersion = (asset: AssetItem) => hashText(canonical(asset));
export function reusedImageBytes(source: string): Uint8Array {
  const m = /^data:image\/[^;,]+;base64,([A-Za-z0-9+/=\r\n]+)$/u.exec(source);
  if (!m) throw Error('原样图片复用必须读取真实图片字节');
  return Uint8Array.from(atob(m[1]), c => c.charCodeAt(0));
}
const sourceOf = (node: AppNode, kind: ReusedAssetReceipt['kind']) => String(kind === 'text' ? node.data.text ?? '' : node.data.src ?? '');
export async function createReusedAssetReceipt(asset: AssetItem, node: AppNode, boardId: string, conversationId: string, asText: boolean): Promise<ReusedAssetReceipt | undefined> {
  if (!asText && !['image', 'vector'].includes(asset.kind)) return; // 音视频仍可复用，但此分支不冒认媒体语义验收。
  const kind = asText ? 'text' : 'image', source = sourceOf(node, kind);
  if (!asText && !/^data:image\/[^;,]+;base64,/u.test(source)) return;
  if (node.type !== (asText ? 'prompt' : 'image') || !source || asText && source !== asset.prompt) throw Error('复用提交后的真实节点与原资产不一致');
  return { schemaVersion: 1, boardId, conversationId, assetId: asset.id, nodeId: node.id, kind,
    assetVersion: await reuseAssetVersion(asset), nodeSourceHash: await hashText(source), sourceHash: asText ? await hashText(source) : await reuseHashBytes(reusedImageBytes(source)) };
}
export function readReusedAssetReceipt(run: Pick<AgentRuntimeRun, 'id' | 'boardId' | 'conversationId' | 'goalSupervisor'>, id: string): ReusedAssetReceipt {
  const rows = run.goalSupervisor?.toolReceipts?.filter(r => r.id === id) ?? [], tool = rows[0];
  const raw = (tool?.result?.data as { receipt?: ReusedAssetReceipt } | undefined)?.receipt;
  if (rows.length !== 1 || tool.tool !== 'assets.reuse' || tool.status !== 'done' || tool.result?.kind !== 'done' || !raw || raw.schemaVersion !== 1 || raw.boardId !== run.boardId || !run.conversationId || raw.conversationId !== run.conversationId || raw.runId !== run.id || raw.toolReceiptId !== id
    || !raw.assetId || !raw.nodeId || !['image', 'text'].includes(raw.kind) || [raw.assetVersion, raw.nodeSourceHash, raw.sourceHash].some(h => typeof h !== 'string' || !/^[a-f0-9]{64}$/.test(h))) throw Error('复用证据必须来自本原目标、画布和对话的真实成功工具回执');
  return raw;
}
/** 只在总控已保存工具intent、真实能力执行返回后绑定；参数不能自授run身份。 */
export function bindReusedAssetReceipt(run: AgentRuntimeRun, toolReceiptId: string, result: { kind: string; data?: unknown }): void {
  const receipt = (result.data as { receipt?: ReusedAssetReceipt } | undefined)?.receipt;
  if (!receipt) return;
  const intent = run.goalSupervisor?.toolReceipts?.filter(r => r.id === toolReceiptId && r.tool === 'assets.reuse' && r.status === 'intent');
  if (result.kind !== 'done' || intent?.length !== 1 || receipt.boardId !== run.boardId || receipt.conversationId !== run.conversationId) throw Error('复用能力结果与原总控提交意图不符');
  (result.data as { receipt: ReusedAssetReceipt }).receipt = { ...receipt, runId: run.id, toolReceiptId };
}
export type ReusedAssetEvidencePorts = {
  current: () => { boardId: string; conversationId: string; nodes: readonly AppNode[]; assets: readonly AssetItem[] };
  readBytes: (path: string, signal: AbortSignal) => Promise<Uint8Array>;
  dataUrl: (path: string, signal: AbortSignal) => Promise<string>;
  dimensions: (url: string) => Promise<{ w: number; h: number } | null>;
  onVerified?: (proof: VerifiedReusedAsset, assertCurrent: () => void) => void;
};
export async function verifyReusedAssetEvidence(run: AgentRuntimeRun, toolReceiptId: string, signal: AbortSignal, ports: ReusedAssetEvidencePorts): Promise<VerifiedReusedAsset> {
  const receipt = structuredClone(readReusedAssetReceipt(run, toolReceiptId));
  const capture = () => {
    signal.throwIfAborted(); const state = ports.current(), assets = state.assets.filter(a => a.id === receipt.assetId && !a.deletedAt), nodes = state.nodes.filter(n => n.id === receipt.nodeId);
    if (state.boardId !== receipt.boardId || state.conversationId !== receipt.conversationId || assets.length !== 1 || nodes.length !== 1 || nodes[0].type !== (receipt.kind === 'text' ? 'prompt' : 'image')) throw Error('复用资产、节点来源、版本或当前归属已经变化');
    return { asset: structuredClone(assets[0]), node: structuredClone(nodes[0]) };
  };
  const assertSnapshotCurrent = (snapshot: ReturnType<typeof capture>) => {
    const latest = capture();
    if (canonical(latest.asset) !== canonical(snapshot.asset) || canonical(latest.node) !== canonical(snapshot.node)) throw Error('异步复用校验期间实际资产或节点发生变化');
    signal.throwIfAborted();
  };
  const check = async () => {
    const snapshot = capture();
    const assetVersion = await reuseAssetVersion(snapshot.asset), nodeSourceHash = await hashText(sourceOf(snapshot.node, receipt.kind));
    // 哈希只读稳定深快照；最后一个await后必须同步重读真实Store，不能只看旧引用。
    assertSnapshotCurrent(snapshot);
    if (assetVersion !== receipt.assetVersion || nodeSourceHash !== receipt.nodeSourceHash) throw Error('复用资产、节点来源或版本已经变化');
    return snapshot;
  };
  const finish = (snapshot: ReturnType<typeof capture>, extra: Pick<VerifiedReusedAsset, 'path' | 'byteLength'> = {}) => {
    assertSnapshotCurrent(snapshot);
    const proof: VerifiedReusedAsset = { ...receipt, runId: run.id, toolReceiptId, assetName: snapshot.asset.name, ...extra, qualityScope: 'exact-source-only' };
    ports.onVerified?.(proof, () => assertSnapshotCurrent(snapshot));
    assertSnapshotCurrent(snapshot); return proof;
  };
  const { asset, node } = await check();
  if (receipt.kind === 'text') { if (asset.prompt !== sourceOf(node, 'text') || await hashText(asset.prompt ?? '') !== receipt.sourceHash) throw Error('复用文本不再是原提示词'); return finish(await check()); }
  const bytes = await ports.readBytes(asset.path, signal); await check();
  if (!bytes.length || await reuseHashBytes(bytes) !== receipt.sourceHash || await reuseHashBytes(reusedImageBytes(sourceOf(node, 'image'))) !== receipt.sourceHash) throw Error('原文件或复用节点字节已变化');
  const url = await ports.dataUrl(asset.path, signal); await check();
  if (await reuseHashBytes(reusedImageBytes(url)) !== receipt.sourceHash) throw Error('原图片读取与文件字节不一致');
  const dimensions = await ports.dimensions(url), finalSnapshot = await check();
  if (!dimensions || dimensions.w < 1 || dimensions.h < 1) throw Error('实际复用图片无法解码');
  return finish(finalSnapshot, { path: asset.path, byteLength: bytes.length });
}
