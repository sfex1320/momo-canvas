import { budgetGate } from './capability/budget';
import { generateImage } from './imageGeneration';
import { imageDims } from './imageInfo';
import { blobDataUrl, imageCanvas } from './imagePixels';
import { prepareImageReference } from './imageUpload';
import { editComposePlan } from './maskCanvas';
import { grsaiGptRoute, imageFamily } from './modelMeta';
import { isMockCard } from './mockProviderPolicy';
import { nodeMainImage } from './nodeImages';
import { buildInpaintEditRequest } from './paidImageEditCore';
import { estimateCost, unitPriceFor } from './pricing';
import { acquireSlot } from './runControl';
import { render, roleKind } from './services/customProto';
import { useBoard } from './stores/boardStore';
import { describeModelSelection, resolveModelCard, useSettings } from './stores/settingsStore';
import { useUsage } from './stores/usageStore';
import type { CustomProtocol, EditChannel, ModelCard } from './types';
import { isTauri } from './utils';

type RepaintInfo = { label: string; cost?: string; available: boolean; reason?: string };
type Route = { channel: EditChannel; acceptsSoftened: boolean };
const pendingNodes = new Set<string>();

// 与模板执行器共用条件块、占位符和 GET 正文处理，检查本次实际能带哪些图。
function customRoute(proto: CustomProtocol): Route {
  const template = proto.submit.url + (proto.submit.method === 'GET' ? '' : '\n' + (proto.submit.body ?? ''));
  const channelFits = (native: boolean, softened: boolean) => {
    const refs = ['__momo_original__'];
    if (!native) refs.push('__momo_annotation__');
    if (softened) refs.push('__momo_softened__');
    const output = render(template, {
      image: refs[0], image2: refs[1] ?? '', images: JSON.stringify(refs),
      mask: native ? '__momo_mask__' : '', model: 'model', size: 'auto', n: '1', prompt: '__momo_instructions__',
    });
    return refs.every(ref => output.includes(ref)) && output.includes('__momo_instructions__') && (!native || output.includes('__momo_mask__'));
  };
  for (const native of [true, false]) {
    if (channelFits(native, false)) return { channel: native ? 'mask' : 'instruct', acceptsSoftened: channelFits(native, true) };
  }
  throw Error('当前协议无法同时发送修改说明、原图和选区。请配置蒙版或多图参考后再试');
}

function resolveRoute(card: ModelCard): Route {
  const effective = grsaiGptRoute(card);
  if (effective.protocol === 'codex' && !isTauri) throw Error('请在 MOMO 桌面端使用 Codex 会员重绘');
  if (effective.protocol.startsWith('custom:')) {
    const proto = useSettings.getState().settings.customProtocols.find(p => 'custom:' + p.id === effective.protocol);
    if (!proto || roleKind(proto.role) !== 'image') throw Error('绘画协议未配置或用途不符，请检查设置中的默认绘画模型');
    return customRoute(proto);
  }
  const native = effective.protocol === 'openai' && imageFamily(effective) === 'gpt';
  return { channel: native ? 'mask' : 'instruct', acceptsSoftened: true };
}

function selectedRepaintModel() {
  const selection = describeModelSelection('image');
  if (selection.source !== 'default' || selection.missing) throw Error('请在设置中选择可用的默认绘画模型');
  const card = resolveModelCard('image');
  const route = resolveRoute(card);
  const billing = isMockCard(card) ? 'test' : card.protocol === 'codex' ? 'subscription' : undefined;
  const estimated = estimateCost(card.model, { images: 1 }, card);
  const cost = billing === 'test' ? '测试模型 · ¥0' : billing === 'subscription' ? (useSettings.getState().settings.codexAllowCredits ? '使用会员额度，额度用尽可使用已启用的积分' : '使用 Codex 会员额度')
    : unitPriceFor(card.model).perImage == null ? '按服务商计费，单价未配置' : '预计 ¥' + estimated.toFixed(2);
  return { card, route, billing, estimated, cost } as const;
}

export function getMaskedTextureRepaintInfo(): RepaintInfo {
  try {
    const { card, cost } = selectedRepaintModel();
    return { available: true, label: card.name + ' · ' + card.model, cost };
  } catch (e) {
    return { available: false, label: describeModelSelection('image').modelLabel ?? '默认绘画模型', reason: e instanceof Error ? e.message : String(e) };
  }
}

async function checkMask(mask: string, source: { w: number; h: number }) {
  const canvas = await imageCanvas(mask);
  try {
    if (canvas.width !== source.w || canvas.height !== source.h) throw Error('去纹理蒙版与原图尺寸不一致，请重新选择区域');
    const ctx = canvas.getContext('2d')!;
    for (let y = 0; y < canvas.height; y += 64) {
      const { data } = ctx.getImageData(0, y, canvas.width, Math.min(64, canvas.height - y));
      for (let i = 3; i < data.length; i += 4) if (data[i]) return;
    }
    throw Error('请先涂抹要去除纹理的区域');
  } finally { canvas.width = canvas.height = 1; }
}

/** 调用方在选区或会话变化时取消。返回完整模型候选，仅在用户采用后另行回贴选区。 */
export async function repaintMaskedTexture(nodeId: string, src: string, mask: Blob, signal: AbortSignal, softenedSrc?: string): Promise<string> {
  signal.throwIfAborted();
  const { card, route, estimated, billing } = selectedRepaintModel();
  const boardId = useBoard.getState().activeId;
  const key = JSON.stringify([boardId, nodeId]);
  if (pendingNodes.has(key)) throw Error('此图的重绘正在进行，请等待当前候选');
  const assertSource = () => {
    signal.throwIfAborted();
    const board = useBoard.getState();
    if (!board.loaded || board.activeId !== boardId || !board.boards[boardId] || board.archived[boardId] ||
        nodeMainImage(board.nodes.find(n => n.id === nodeId), board.nodes, board.edges) !== src) {
      throw new DOMException('原图已变化，已取消去纹理重绘', 'AbortError');
    }
  };
  pendingNodes.add(key);
  let release: (() => void) | undefined;
  try {
    assertSource();
    const source = await imageDims(src);
    if (!source) throw Error('无法读取去纹理原图尺寸');
    if (!mask.size || mask.type !== 'image/png') throw Error('去纹理选区需要带透明通道的 PNG 蒙版');
    const maskPng = await blobDataUrl(mask);
    await checkMask(maskPng, source);
    assertSource();
    const instruction = '清理选区表面的细小棱纹、重复条纹和噪点。保留轮廓、五官、头发走向与有意义的材质。延续原图色调和明暗过渡，保持物体的位置与形状。';
    const request = await buildInpaintEditRequest(src, maskPng, instruction, grsaiGptRoute(card), source, route.channel);
    request.prompt += ' 保持图1的完整画幅及构图，原图尺寸为 ' + source.w + '×' + source.h + '，物体位置须与原图对齐。';
    if (isMockCard(card)) request.size = source.w + 'x' + source.h;
    if (softenedSrc && route.acceptsSoftened) {
      const refs = [...request.refImages!, softenedSrc];
      request.refImages = refs;
      request.prompt += '\n图' + refs.length + '是柔化参考，只参考色块与明暗。';
    }
    release = await acquireSlot(signal);
    assertSource();
    if (!useUsage.getState().loaded) await useUsage.getState().init();
    assertSource();
    const gate = budgetGate(estimated, '蒙版去纹理重绘 1 张', { billing });
    if (gate.block) throw Error(gate.block);
    if (gate.confirm && !window.confirm(gate.confirm)) throw new DOMException('已取消本次重绘', 'AbortError');
    assertSource();
    const started = Date.now();
    let results: string[];
    try {
      results = await generateImage(card, { ...request, operation: 'edit', n: 1, singleSubmit: true, signal });
      if (!results[0]) throw Error('模型未返回去纹理候选图');
    } catch (error) {
      useUsage.getState().record(card, { ok: false, durMs: Date.now() - started });
      throw error;
    }
    useUsage.getState().record(card, { ok: true, images: results.length, durMs: Date.now() - started });
    assertSource();
    const result = await prepareImageReference(results[0], undefined, signal);
    const size = await imageDims(result);
    assertSource();
    if (!size) throw Error('无法读取模型返回的去纹理候选图');
    const plan = editComposePlan('inpaint', true, source, size);
    if (!plan.composited) throw Error(plan.reason);
    return result;
  } finally {
    release?.();
    pendingNodes.delete(key);
  }
}
