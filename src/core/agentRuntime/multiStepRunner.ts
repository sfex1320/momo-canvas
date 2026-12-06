import type { AppNode, QuickElementJob } from '../types';
import type { CanvasRunnerPolicy } from '../canvasTask/runnerPolicy';
import { useBoard } from '../stores/boardStore';
import { useAssets } from '../stores/assetStore';
import { useUsage } from '../stores/usageStore';
import { assetToDataUrl, assetUrl, fetchBytes, storeAssetFile } from '../services/assetFiles';
import { generateImage } from '../imageGeneration';
import type { ImageGenReq } from '../services/imageGen';
import { resolveImageSize } from '../imageAutoSize';
import { imageFamily, familyMaxRef, grsaiGptRoute, transparentBackgroundSupport } from '../modelMeta';
import { isStickerPreset } from '../stickerPresets';
import { imageDims } from '../imageInfo';
import { budgetGate } from '../capability/budget';
import { isMockCard } from '../mockProviderPolicy';
import { unitPriceFor, estimateCost } from '../pricing';
import { agentImageRequestAssetId } from '../services/imageRequestDispatch';
import { getAgentDerivedCapability } from './derivedCapabilities/index';
import { exactAgentModel } from './models';
import { agentFingerprint } from './fingerprint';
import { agentPartsSelectionSignature } from './multiStepParts';
import { agentMultiRequestCount, isAgentMultiStage } from './multiStepPolicy';
import { errMsg, isTauri } from '../utils';

const parameters = (kind: string, data: Record<string, unknown>) => Object.fromEntries(getAgentDerivedCapability(kind)!.fields.filter(k => data[k] !== undefined).map(k => [k, data[k]]));
type Output = { src: string; w: number; h: number; assetId?: string; testModel?: true };
type Request = Partial<ImageGenReq> & { prompt: string; refs?: string[]; slot?: string };
const stable = (asset: { path: string }, source: string) => isTauri ? assetUrl(asset.path) : source;

/** 所有阶段共用同一冻结图片模型；每一实际提交在原请求记录落盘后才派发。 */
export function createAgentMultiImageGenerator(id: string, data: Record<string, unknown>, policy: CanvasRunnerPolicy, signal?: AbortSignal) {
  let sequence = 0;
  const referenceVersions = new Map<string, string>();
  const maximum = agentMultiRequestCount(String(data.agentCapability), data);
  const card = maximum ? exactAgentModel('image', data.modelId as string | undefined) : undefined;
  const modelStamp = card ? agentFingerprint(card) : '';
  return async (request: Request, requestGuard?: () => void): Promise<Output> => {
    const check = () => { signal?.throwIfAborted(); request.signal?.throwIfAborted(); requestGuard?.(); policy.assertCurrent?.(); if (card && agentFingerprint(exactAgentModel('image', data.modelId as string)) !== modelStamp) throw Error('绘画模型配置已变化，请重新审阅后继续'); };
    check();
    if (!card || sequence >= maximum) throw Error('已达到本次确认的图片数量，没有提交额外生成');
    if (!request.prompt?.trim()) throw Error('本次图片提示词为空');
    const price = unitPriceFor(card.model), subscription = card.protocol === 'codex', test = isMockCard(card), cost = test ? 0 : price.perImage === undefined ? null : estimateCost(card.model, { images: 1 }, card);
    const gate = budgetGate(cost ?? 0, '多阶段图片生成', test ? { billing: 'test' } : subscription ? { billing: 'subscription' } : undefined);
    if (gate.block) throw Error(gate.block);
    const refs: string[] = [];
    for (const src of request.refs ?? request.refImages ?? []) { const pixels = await assetToDataUrl(src); check(); const prior = referenceVersions.get(src); if (prior !== undefined && prior !== pixels) throw Error('原参考图片文件已变化，已停止后续生成'); referenceVersions.set(src, pixels); refs.push(pixels); }
    if (refs.length > familyMaxRef(imageFamily(card))) throw Error('参考图片数量超过当前模型能力，请减少参考图；没有静默丢弃素材');
    const first = refs.length ? await imageDims(refs[0]) : undefined; check();
    const sizeData = { ...data, ...request };
    const resolved = resolveImageSize(card, sizeData as unknown as Parameters<typeof resolveImageSize>[1], first ?? null, refs.length > 0);
    await (policy.submitted ? Promise.resolve() : policy.submit()); check();
    const originalLedger = policy.imageRequests;
    const ledger = originalLedger ? { ...originalLedger, assertCurrent: () => { originalLedger.assertCurrent(); check(); } } : undefined;
    if (!ledger) throw Error('当前生成没有原任务图片提交记录，已停止');
    sequence++;
    let result: Output | undefined, codexRequest: string | undefined, recorded = false;
    const collect = async (requestId: string, images: string[], offset = 0) => {
      if (offset !== 0 || images.length !== 1 || result) throw Object.assign(Error('本阶段须返回一张完整图片，实际数量不符'), { knownContentFailure: true });
      ledger.assertReceiptOwner(requestId);
      const src = images[0], assetId = await agentImageRequestAssetId(requestId, 0);
      const asset = await useAssets.getState().collect({ src, kind: 'image', name: getAgentDerivedCapability(String(data.agentCapability))!.assetName, nodeId: id, boardId: ledger.owner.boardId, model: card.name, prompt: request.prompt, ...(isMockCard(card) ? { testModel: true as const } : {}),
        agentRun: { runId: ledger.owner.runId, taskId: ledger.owner.taskId, attemptId: ledger.owner.attemptId, inputAssetIds: [...(ledger.inputAssetIds ?? [])], version: ledger.owner.revision },
      }, { assetId, assertCurrent: () => ledger.assertReceiptOwner(requestId) });
      if (!asset) throw Error('图片已收到但保存失败，请检查存储空间；不会自动重投');
      await ledger.assets(requestId, [asset.id]);
      const path = stable(asset, src), dims = await imageDims(await assetToDataUrl(path));
      if (!dims?.w || !dims.h) throw Object.assign(Error('本次图片无法读取实际像素'), { knownContentFailure: true });
      result = { src: path, ...dims, assetId: asset.id, ...(isMockCard(card) ? { testModel: true as const } : {}) };
    };
    const started = Date.now();
    try {
      const req: ImageGenReq = { ...request, prompt: request.prompt, n: 1, size: request.size ?? resolved.size, aspect: request.aspect ?? resolved.aspect, refImages: refs.length ? refs : undefined,
        singleSubmit: true, signal: signal && request.signal ? AbortSignal.any([signal, request.signal]) : signal ?? request.signal, onProgress: progress => { check(); useBoard.getState().updateData(id, { progress }, { result: true }); },
        ...(card.protocol === 'codex' ? {} : { imageRequests: ledger, onRequestImages: collect }),
      };
      // 会员桥不经过HTTP POST，仍先保存同一账本的图片意图，不能把桥调用当成免费或可重试。
      if (card.protocol === 'codex') {
        const sha = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify({ model: modelStamp, prompt: req.prompt, refs, size: req.size, aspect: req.aspect, quality: req.quality, slot: request.slot })));
        check(); codexRequest = await ledger.beforeRequest({ protocol: 'codex', requestedImages: 1, requestSha256: Array.from(new Uint8Array(sha), b => b.toString(16).padStart(2, '0')).join('') }); check();
      }
      const images = await generateImage(card, req);
      recorded = true; useUsage.getState().record(card, { ok: true, images: images.length, durMs: Date.now() - started });
      if (codexRequest) { await ledger.received(codexRequest, images.length); await collect(codexRequest, images); }
      check();
      if (!result || images.length !== 1) throw Object.assign(Error('本阶段未收到一张可读取的图片，已停止后续生成'), { knownContentFailure: true });
      return result;
    } catch (error) {
      if (!recorded) useUsage.getState().record(card, { ok: false, durMs: Date.now() - started });
      if (codexRequest) await ledger.failed(codexRequest, /content[_ ]policy|safety.*reject/i.test(errMsg(error)) ? 'provider-rejected' : 'request-error');
      throw error;
    }
  };
}

/** 多阶段始终从已准备的同一节点继续，不执行上游、不复用旧done、不自动补跑。 */
export async function runAgentMultiNode(id: string, kind: string, policy: CanvasRunnerPolicy, upstream: { texts: string[]; images: string[] }, signal?: AbortSignal): Promise<void> {
  try { await executeAgentMultiNode(id, kind, policy, upstream, signal); }
  catch (error) {
    policy.error = error;
    try {
      policy.assertCurrent?.();
      const board = useBoard.getState(), node = board.nodes.find(n => n.id === id);
      if (board.activeId === policy.boardId && node?.data.agentCapability === kind) board.updateData(id, { status: 'error', progress: undefined, productionReady: false, error: errMsg(error), agentSummary: '本次处理已停止，已完成图片保留；请在原任务中检查后继续' }, { result: true });
    } catch { /* 输入或画布已变时不覆盖用户新状态，原请求仍由原记录保留。 */ }
    throw error;
  }
}
async function executeAgentMultiNode(id: string, kind: string, policy: CanvasRunnerPolicy, upstream: { texts: string[]; images: string[] }, signal?: AbortSignal): Promise<void> {
  if (!policy.strict || !isAgentMultiStage(kind)) throw Error('该处理需从原创作助手任务继续');
  const node = useBoard.getState().nodes.find(n => n.id === id), data = node?.data as Record<string, unknown>;
  if (!node || data.agentCapability !== kind) throw Error('多阶段结果节点已变化');
  const capability = getAgentDerivedCapability(kind)!, input = parameters(kind, data), check = () => { signal?.throwIfAborted(); policy.assertCurrent?.(); };
  capability.validate(input); check();
  const working = (d: Record<string, unknown>) => agentFingerprint(kind === 'parts' ? agentPartsSelectionSignature(d.quickElementJob as QuickElementJob) : kind === 'storyboard' ? (d.shots as Array<Record<string, unknown>>)?.map(({ img: _img, ...shot }) => shot) : kind === 'ecomImage' ? { analysis: d.analysis, slides: (d.slides as Array<Record<string, unknown>>)?.map(({ img: _img, refs: _refs, ...slide }) => slide) } : kind === 'charCard' ? { profile: d.profile, prompts: d.prompts, deliverables: d.deliverables } : input);
  const preparedStamp = working(data), baseCheck = check;
  const assertWorking = () => { baseCheck(); const latest = useBoard.getState().nodes.find(n => n.id === id); if (!latest || working(latest.data) !== preparedStamp) throw Error('当前框选、分镜或素材内容已变化，旧结果没有覆盖新修改'); };
  assertWorking();
  const update = (patch: Record<string, unknown>) => { assertWorking(); useBoard.getState().updateData(id, patch, { result: true }); };
  const gatedGenerate = createAgentMultiImageGenerator(id, data, policy, signal);
  const generate = async (request: Request, requestGuard?: () => void) => { assertWorking(); const output = await gatedGenerate(request, requestGuard); assertWorking(); return output; };
  let outputs: Output[], facts: Record<string, unknown>, summary: string, reportDetail: string | undefined;
  update({ status: 'running', productionReady: false, error: undefined, agentSummary: '正在按已确认步骤处理…', multiStepFacts: undefined, derivedAssetIds: undefined });
  if (kind === 'parts') {
    const state = data.multiStepState as { confirmation?: { selection: string; skipRedraw?: boolean } } | undefined;
    const parts = await (await import('./multiStepParts')).runAgentParts(input, { id, source: upstream.images[0], job: data.quickElementJob as QuickElementJob, confirmedSelection: state?.confirmation?.selection ?? '', skipRedraw: state?.confirmation?.skipRedraw === true,
      generate, signal, assertCurrent: check, update,
      persistFile: async file => {
        check(); const stored = await storeAssetFile(file.bytes, file.format, 'other'); check();
        const { bytes } = await fetchBytes(stored.path); check(); return { path: stored.path, bytes };
      },
    });
    outputs = parts.outputs; facts = parts.facts; summary = parts.report; update({ multiStepFiles: parts.files });
  } else if (kind === 'creativePreset') {
    const card = exactAgentModel('image', data.modelId as string), generatedTestModel = isMockCard(card);
    const preset = await (await import('./multiStepPreset')).runAgentCreativePreset(input, { signal, assertCurrent: check, family: imageFamily(card), transparentSupported: transparentBackgroundSupport(grsaiGptRoute(card)).supported, source: upstream.images[0],
      prepareImageGen: async imageData => {
        check(); const board = useBoard.getState(), source = board.nodes.find(n => n.id === upstreamNode(id, board.nodes)) ?? node;
        const child = board.addNode('imageGen', { x: node.position.x + 430, y: node.position.y + 180 }, { ...imageData, name: '创意模板 · 生图', multiStepState: { parentNodeId: id } }, policy.boardId);
        const { applyWirePlan } = await import('../aiWire'); check();
        applyWirePlan({ summary: '模板生成来源', nodes: [], edges: [{ from: 'source', to: 'child', port: 'image' }] }, node.position, { boardId: policy.boardId, existingRefs: { source: source.id, child }, nodeIds: {} });
        update({ multiStepState: { ...(data.multiStepState as object ?? {}), childNodeId: child } }); return child;
      },
      generate: async (imageData, childNodeId) => {
        const child = useBoard.getState().nodes.find(n => n.id === childNodeId);
        if (!child || child.type !== 'imageGen') throw Error('模板下游生图节点已删除');
        const frozen = agentFingerprint(child.data); const childCheck = () => { check(); const live = useBoard.getState().nodes.find(n => n.id === childNodeId); if (!live || agentFingerprint(live.data) !== frozen) throw Error('模板提示词或模型已变化，没有提交旧生成'); };
        childCheck(); const output = await generate({ ...imageData, prompt: String(imageData.prompt), refs: upstream.images, slot: 'template' }, childCheck); childCheck();
        useBoard.getState().updateData(childNodeId!, { results: [output.src], picked: 0, status: 'done', resultTestModel: generatedTestModel, agentSummary: 'Agent已使用所选模板提示词生成整图' }, { result: true });
        return { status: 'done', outputs: [output.src], nodeId: childNodeId };
      },
    });
    outputs = preset.outputs.map(output => ({ ...output, testModel: generatedTestModel ? true as const : undefined })); facts = preset.facts!; summary = preset.report;
    if (facts.sticker) reportDetail = preset.reportDetail;
  } else {
    const state = data.multiStepState as { confirmation?: { selection: string } } | undefined;
    const native = await (await import('./multiStepNative')).runAgentNativeStages(kind as import('./derivedCapabilities/multiNative').AgentNativeStageKind, data, { ...upstream, generate, signal, update, assertCurrent: check, maxReferences: familyMaxRef(imageFamily(exactAgentModel('image', data.modelId as string))), confirmedSelection: state?.confirmation?.selection === agentFingerprint(data.deliverables) ? data.deliverables as string[] : undefined });
    outputs = native.outputs; facts = native.facts; summary = native.summary;
  }
  check();
  if (!policy.submitted) await policy.submit(); check();
  if (!outputs.length || outputs.length > capability.maxOutputs) throw Object.assign(Error('本次处理产物数量不合格'), { knownContentFailure: true });
  const ids: string[] = [], paths: string[] = [];
  for (const output of outputs) {
    check(); let asset = output.assetId ? useAssets.getState().items.find(a => a.id === output.assetId && !a.deletedAt) : undefined;
    if (!asset) asset = await useAssets.getState().collect({ src: await assetToDataUrl(output.src), kind: 'image', nodeId: id, boardId: policy.boardId, name: capability.assetName, model: 'Agent · ' + kind, testModel: output.testModel }, { assertCurrent: check }) ?? undefined;
    check(); if (!asset) throw Error('处理已完成但产物保存失败，请检查存储空间');
    ids.push(asset.id); paths.push(stable(asset, output.src));
  }
  if (new Set(ids).size !== outputs.length) throw Error('本次产物重复或保存顺序不一致');
  const current = useBoard.getState().nodes.find(n => n.id === id)!.data;
  if (kind === 'ecomImage') update({ slides: (current.slides as Array<Record<string, unknown>>).map((s, i) => ({ ...s, img: paths[i] })), result: paths[paths.length - 1] });
  if (kind === 'storyboard') update({ shots: (current.shots as Array<Record<string, unknown>>).map((s, i) => ({ ...s, img: paths[i] })) });
  if (kind !== 'charCard') update({ results: paths, ...(kind === 'ecomImage' ? {} : { result: paths[0] }), ...(kind === 'creativePreset' ? { resultTestModel: outputs.some(output => output.testModel === true) } : {}) });
  update({ status: 'done', progress: undefined, productionReady: true, multiStepFacts: facts, derivedAssetIds: ids, agentSummary: summary, report: summary, reportDetail: reportDetail ?? summary });
  policy.outputs = paths; policy.assetIds = ids; policy.completed = true;
}
function upstreamNode(id: string, nodes: AppNode[]): string | undefined { return useBoard.getState().edges.find(e => e.target === id && nodes.some(n => n.id === e.source))?.source; }

/** 交付前重新解码、核对原正文/勾选与导出文件；不能信执行时写入的通过标记。 */
export async function inspectAgentMultiOutput(kind: string, id: string, outputs: Output[], data: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const { collectUpstream } = await import('../runner');
  const upstream = collectUpstream(id);
  if (kind === 'creativePreset') {
    if (!isStickerPreset(String(data.presetId))) return { multiStepFacts: await (await import('./multiStepPreset')).inspectAgentCreativePreset(outputs, parameters(kind, data), data.multiStepFacts as Record<string, unknown>, signal) };
    const card = exactAgentModel('image', data.modelId as string), transparentSupported = transparentBackgroundSupport(grsaiGptRoute(card)).supported;
    const keyColor = data.background === 'key' || !transparentSupported ? await (await import('../stickerPixelClient')).chooseStickerKeyColorFromImage(upstream.images[0], signal) : undefined;
    signal?.throwIfAborted();
    return { multiStepFacts: await (await import('./multiStepPreset')).inspectAgentCreativePreset(outputs, parameters(kind, data), data.multiStepFacts as Record<string, unknown>, signal, { transparentSupported, keyColor }) };
  }
  if (kind === 'parts') {
    const parts = await import('./multiStepParts'), files = (data.multiStepFiles ?? []) as import('./multiStepParts').AgentPartsExportFact[];
    for (const file of files) { const { bytes } = await fetchBytes(file.path); signal?.throwIfAborted(); await parts.inspectAgentPartsFile(file.format, bytes, file, signal); }
    const job = data.quickElementJob as QuickElementJob, selected = job.items.filter(i => i.selected);
    if (outputs.length !== selected.length) throw Error('拆件交付文件数量与确认框选不一致');
    for (const [index, item] of selected.entries()) {
      const before = await fetchBytes(item.result?.src ?? ''), actual = await fetchBytes(outputs[index].src); signal?.throwIfAborted();
      if (before.bytes.length !== actual.bytes.length || !before.bytes.every((b, i) => b === actual.bytes[i])) throw Error('拆件交付图片与逐件结果不一致，请重新核对实际文件');
    }
    const facts = await parts.inspectAgentParts(job, files, { signal, assertCurrent: () => signal?.throwIfAborted() }, (data.multiStepFacts as { redrawn?: boolean } | undefined)?.redrawn);
    const state = data.multiStepState as { confirmation?: { selection: string } } | undefined;
    facts.selectionConfirmed = state?.confirmation?.selection === parts.agentPartsSelectionSignature(data.quickElementJob as QuickElementJob);
    return { partsFacts: facts };
  }
  return (await import('./multiStepNative')).inspectAgentNativeStages(kind as import('./derivedCapabilities/multiNative').AgentNativeStageKind, data, { texts: upstream.texts, readImage: async src => imageDims(await assetToDataUrl(src)), signal });
}
