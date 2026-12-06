/** 对话模型直接写 SVG；只在执行绘制时加载，原图片节点和资产协议保持通用。 */
import { generateSvgDraw, validateSvgDrawInput, type SvgDrawInput } from './svgDraw';
import { useBoard } from './stores/boardStore';
import { useAgent } from './stores/agentStore';
import { resolveModelCard } from './stores/settingsStore';
import { useAssets } from './stores/assetStore';
import { useUsage } from './stores/usageStore';
import { chatStream } from './services/llm';
import { assetUrl, fetchBytes } from './services/assetFiles';
import { sniffImageBytes } from './services/imageResult';
import { budgetGate } from './capability/budget';
import { estimateCost } from './pricing';
import { isMockCard } from './mockProviderPolicy';
import { beginTask, endTask, taskSignal, acquireSlot } from './runControl';
import { errMsg, isTauri } from './utils';
import type { ModelCard } from './types';

export type SvgDrawNodeOptions = {
  signal?: AbortSignal; assertCurrent?: () => void; modelId?: string;
  beforeRequest?: (attempt: number) => Promise<void>; allowRepair?: boolean; sources?: string[];
};
const inputFields = ['brief', 'size', 'aspect', 'style', 'palette'] as const;
const inputSignature = (data: Record<string, unknown>) => JSON.stringify([...inputFields.map(key => data[key]), data.modelId, data.baseNodeId]);

export function svgDrawModel(key = useAgent.getState().modelId): ModelCard {
  const card = resolveModelCard('chat', key);
  if (key && key !== card.id && key !== `${card.id}::${card.model}`) throw Error('所选对话模型已不可用，请重新选择；本次没有改用其他模型');
  return card;
}

/** 预估包含一次输出修正；实际请求各自记调用和用量，不把会员额度换算成人民币。 */
export function svgDrawEstimate(card: ModelCard, inputChars = 2000, calls = 2) {
  return card.protocol === 'codex' ? 0 : estimateCost(card.model, { inTok: Math.ceil(inputChars / 3) + 6000, outTok: 16384 }, card) * calls;
}

export async function readSvgDrawSource(src: string, signal?: AbortSignal, assertCurrent: () => void = () => {}) {
  signal?.throwIfAborted(); assertCurrent();
  const { bytes } = await fetchBytes(src, { maxBytes: 512 * 1024, assertCurrent });
  signal?.throwIfAborted(); assertCurrent();
  if (bytes.byteLength > 512 * 1024) throw Error('上一版 SVG 超过 512KB，请先简化后再修改');
  if (sniffImageBytes(bytes) !== 'image/svg+xml') throw Error('请指定已有 SVG 矢量图；位图请先用智能矢量转换');
  return new TextDecoder().decode(bytes);
}

export async function runSvgDrawNode(id: string, options: SvgDrawNodeOptions = {}): Promise<void> {
  const initial = useBoard.getState(), node = initial.nodes.find(row => row.id === id);
  if (!node || node.type !== 'image') throw Error('矢量结果图片节点已不存在');
  const boardId = initial.activeId, signature = inputSignature(node.data), sources = [...(options.sources ?? [])];
  if (sources.length > 1) throw Error('每次只能基于一版 SVG 修改');
  const card = svgDrawModel(options.modelId ?? (String(node.data.modelId ?? useAgent.getState().modelId ?? '') || undefined));
  const frozenModel = JSON.stringify(card), invalidated = new AbortController();
  const existingSignal = taskSignal(id), ownedSignal = existingSignal ?? beginTask(id, '直接绘制矢量', { boardId, nodeId: id, title: '直接绘制矢量' });
  const signal = AbortSignal.any([ownedSignal, invalidated.signal, ...(options.signal ? [options.signal] : [])]);
  let expectedSrc = node.data.src, release: (() => void) | undefined, outcome: unknown;
  const check = () => {
    signal.throwIfAborted(); options.assertCurrent?.();
    const current = useBoard.getState(), live = current.nodes.find(row => row.id === id);
    if (current.activeId !== boardId || !current.boards[boardId] || current.archived[boardId] || !live || live.type !== 'image' || inputSignature(live.data) !== signature || live.data.src !== expectedSrc) throw Error('画布、矢量要求或结果图片已变化，旧结果不会覆盖当前图片');
    if (JSON.stringify(svgDrawModel(options.modelId ?? (String(node.data.modelId ?? useAgent.getState().modelId ?? '') || undefined))) !== frozenModel) throw Error('对话模型已变化，请在当前模型重新发送绘制要求');
  };
  const unwatch = useBoard.subscribe(() => { try { check(); } catch (error) { invalidated.abort(error); } });
  const update = (patch: Record<string, unknown>) => { check(); if ('src' in patch) expectedSrc = patch.src; useBoard.getState().updateData(id, patch, { result: true }); };
  try {
    check();
    // Agent 已占用原单步名额；助手在此沿用全局并发闸。
    if (!existingSignal) { release = await acquireSlot(signal); check(); }
    const raw = Object.fromEntries(inputFields.filter(key => node.data[key] !== undefined).map(key => [key, node.data[key]]));
    const baseSvg = sources[0] ? await readSvgDrawSource(sources[0], signal, check) : undefined; check();
    const input = validateSvgDrawInput({ ...raw, ...(baseSvg ? { baseSvg } : {}) }) as SvgDrawInput;
    update({ status: 'running', error: undefined, progress: '正在绘制矢量…', productionReady: false });
    const result = await generateSvgDraw(input, async (messages, attempt) => {
      check();
      const cost = svgDrawEstimate(card, messages.reduce((sum, message) => sum + message.content.length, 0), 1);
      const gate = budgetGate(cost, attempt ? '修正矢量图' : '绘制矢量图', { billing: isMockCard(card) ? 'test' : card.protocol === 'codex' ? 'subscription' : undefined });
      if (gate.block) throw Error(gate.block);
      await options.beforeRequest?.(attempt); check();
      update({ progress: attempt ? '正在修正矢量图…' : '正在绘制矢量…' });
      const started = performance.now();
      let response = '', ok = false;
      try {
        const received = await chatStream(card, messages.filter(message => message.role !== 'system').map(message => ({ role: message.role as 'user' | 'assistant', text: message.content })), {
          system: messages.filter(message => message.role === 'system').map(message => message.content).join('\n'), signal, disableThinking: true,
          onText: full => { response = full; if (full.length > 1024 * 1024) invalidated.abort(Error('矢量代码超过安全上限，请简化图形')); },
        });
        response = received.text; ok = true; check(); return response;
      } finally {
        useUsage.getState().record(card, { ok, inTok: Math.ceil(messages.reduce((sum, message) => sum + message.content.length, 0) / 3), outTok: Math.ceil(response.length / 3), durMs: performance.now() - started });
      }
    }, { signal, allowRepair: options.allowRepair !== false });
    check();
    const bytes = new TextEncoder().encode(result.svg), chunks: string[] = [];
    for (let offset = 0; offset < bytes.length; offset += 8192) chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 8192)));
    const src = 'data:image/svg+xml;base64,' + btoa(chunks.join(''));
    const asset = await useAssets.getState().collect({ src, kind: 'vector', boardId, nodeId: id, name: String(node.data.name ?? input.brief), prompt: input.brief, model: `${card.id}::${card.model}`, testModel: isMockCard(card) ? true : undefined }, { assertCurrent: check });
    check(); if (!asset) throw Error('矢量图已生成，但保存到资产库失败，请重新检查存储空间');
    const output = isTauri ? assetUrl(asset.path) : src;
    const detail = `${result.summary}；代码 ${(result.byteLength / 1024).toFixed(1)} KB；分组：${result.groups.join('、') || '无命名分组'}`;
    update({ src: output, result: output, svg: result.svg, resultW: result.width, resultH: result.height, pathCount: result.elementCount,
      svgDrawFacts: { elementCount: result.elementCount, byteLength: result.byteLength, groups: result.groups },
      productionReady: true, status: 'done', error: undefined, progress: undefined, report: result.summary, reportDetail: detail,
      resultEngine: 'svgDraw', derivedAssetIds: [asset.id], resultTestModel: isMockCard(card) || undefined });
  } catch (error) {
    outcome = error;
    // 迟到回包不能写入已变化的画布；有效原节点保留可读失败原因。
    try {
      const live = useBoard.getState(), target = live.nodes.find(row => row.id === id);
      if (!invalidated.signal.aborted && live.activeId === boardId && target && inputSignature(target.data) === signature && target.data.src === expectedSrc) live.updateData(id, { status: 'error', error: signal.aborted ? '矢量绘制已取消' : errMsg(error), progress: undefined }, { result: true });
    } catch { /* 原节点已取消或变化。 */ }
    throw error;
  } finally {
    unwatch(); release?.();
    if (!existingSignal) endTask(id, ownedSignal, { error: outcome && !signal.aborted ? errMsg(outcome) : undefined, cancelled: signal.aborted });
  }
}
