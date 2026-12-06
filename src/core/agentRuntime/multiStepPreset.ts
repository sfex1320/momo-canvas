import { buildAgentCreativePreset, type AgentCreativePresetBuildOptions } from './derivedCapabilities/creativePreset';
import type { ImageEditExecutionResult } from './derivedCapabilities/types';
import type { StickerBackground, StickerKeyColor, StickerSplitOptions } from '../stickerSplit';
import type { StickerCaptionInfo, StickerCaptionOptions } from '../stickerCaption';

type Output = ImageEditExecutionResult['outputs'][number];
export type AgentCreativePresetPorts = {
  family?: string; signal?: AbortSignal; assertCurrent?: () => void;
  /** 能力由持有冻结模型卡的执行层传入；纯模板模块不读取设置。 */
  transparentSupported?: boolean; source?: string;
  prepareImageGen?: (data: Record<string, unknown>) => Promise<string>;
  /** 主执行层在此沿原生图单步、预算和图片请求记录提交，不允许本模块直连模型。 */
  generate: (data: Record<string, unknown>, childNodeId?: string) => Promise<{ status: 'done' | 'failed' | 'unknown' | 'blocked'; outputs: string[]; error?: string; nodeId?: string }>;
  split?: (source: string, rows: number, cols: number) => Promise<Output[]>;
  inspect?: (source: string) => Promise<{ w: number; h: number } | null | undefined>;
};
export type AgentCreativePresetFacts = {
  presetId: string; gridPresetId?: string; expectedCount: number; actualCount: number; childNodeId: string;
  prompt: string; generatedSource: string; templateMatched?: boolean; countPassed?: boolean; geometryFacts?: Record<string, unknown>;
  sticker?: { n: number; expressions: string[]; background: StickerBackground; keyColor?: StickerKeyColor; method: string; reason?: string;
    cells: Array<{ index: number; rect: { x: number; y: number; w: number; h: number }; offset: { x: number; y: number }; transparentRatio: number; edgeChangedPixels: number; edgeMaxDifference: number; caption?: StickerCaptionInfo }> } & StickerCaptionOptions;
};
function failed(message: string, status: 'failed' | 'blocked' | 'unknown' = 'failed'): Error {
  return Object.assign(Error(message), { agentMultiStatus: status, knownContentFailure: status === 'failed' });
}

/** 模板只组织已有生图与切图步骤，不持有网络或重试权限。 */
export async function runAgentCreativePreset(data: Record<string, unknown>, ports: AgentCreativePresetPorts): Promise<ImageEditExecutionResult> {
  const check = () => { ports.signal?.throwIfAborted(); ports.assertCurrent?.(); };
  let plan = buildAgentCreativePreset(data, ports.family, { transparentSupported: ports.transparentSupported }); check();
  if (plan.sticker?.background === 'key' && ports.source) {
    const keyColor = await (await import('../stickerPixelClient')).chooseStickerKeyColorFromImage(ports.source, ports.signal); check();
    plan = buildAgentCreativePreset(data, ports.family, { transparentSupported: ports.transparentSupported, keyColor });
  }
  const child = await ports.prepareImageGen?.(structuredClone(plan.imageData)); check();
  const generated = await ports.generate(structuredClone(plan.imageData), child); check();
  if (generated.status !== 'done') throw failed(generated.error ?? (generated.status === 'unknown' ? '已提交的模板图片结果待核对，不会自动重投' : '模板图片未生成，已停止后续处理'), generated.status);
  if (generated.outputs.length !== 1 || typeof generated.outputs[0] !== 'string' || !generated.outputs[0]) throw failed('创意模板每次须生成一张完整图片，实际结果数量无效');
  const source = generated.outputs[0], childNodeId = generated.nodeId ?? child;
  if (!childNodeId) throw failed('模板下游生成节点未保存，请检查画布中的生成结果');
  const inspect = ports.inspect ?? (async (src: string) => (await import('../imageInfo')).imageDims(src));
  const dimensions = await inspect(source); check();
  if (!dimensions || !Number.isSafeInteger(dimensions.w) || !Number.isSafeInteger(dimensions.h) || dimensions.w < 1 || dimensions.h < 1) throw failed('模板生成图片无法读取实际像素尺寸');
  let outputs: Output[], stickerFacts: AgentCreativePresetFacts['sticker'];
  if (plan.sticker) {
    const split = await (await import('../stickerPixelClient')).splitStickerImage(source, plan.sticker, ports.signal); check();
    const cells = plan.sticker.captions?.some(Boolean) ? await (await import('../stickerCaption')).captionStickerCells(split.cells, plan.sticker, ports.signal, check) : split.cells; check();
    outputs = cells.map(cell => ({ src: cell.src, w: cell.w, h: cell.h }));
    stickerFacts = { ...plan.sticker, method: split.method, ...(split.reason ? { reason: split.reason } : {}), cells: cells.map(cell => ({ index: cell.index, rect: cell.rect, offset: cell.offset, transparentRatio: cell.transparentRatio, edgeChangedPixels: cell.edgeChangedPixels, edgeMaxDifference: cell.edgeMaxDifference, ...('caption' in cell && cell.caption ? { caption: cell.caption as StickerCaptionInfo } : {}) })) };
    if (outputs.length !== plan.expectedCount || outputs.some(output => !output.src || output.w < 1 || output.h < 1)) throw failed('表情拆分结果不完整，已保留生成整图');
  } else if (plan.expectedCount === 1) outputs = [{ src: source, ...dimensions }];
  else {
    outputs = ports.split ? await ports.split(source, plan.rows, plan.cols)
      : (await (await import('./derivedImageGeometry')).runAgentImageGeometry(source, { operation: 'gridSplit', rows: plan.rows, cols: plan.cols }, ports.signal, undefined, check)).outputs;
    check();
    if (outputs.length !== plan.expectedCount || outputs.some(output => !output.src || !Number.isSafeInteger(output.w) || !Number.isSafeInteger(output.h) || output.w < 1 || output.h < 1)) throw failed(`模板要求切出${plan.expectedCount}张图片，实际切片不完整或没有像素`);
  }
  const facts: AgentCreativePresetFacts = { presetId: plan.presetId, ...(plan.gridPresetId ? { gridPresetId: plan.gridPresetId } : {}), expectedCount: plan.expectedCount, actualCount: outputs.length, childNodeId, prompt: String(plan.imageData.prompt), generatedSource: source, ...(stickerFacts ? { sticker: stickerFacts } : {}) };
  check();
  if (stickerFacts) {
    const method = stickerFacts.method === 'object' ? '按对象拆分' : `按等分切开：${stickerFacts.reason ?? '表情超出格子范围'}`;
    const background = stickerFacts.background === 'transparent' ? '模型透明背景' : `纯色去底（${stickerFacts.keyColor === '#FF00FF' ? '品红 #FF00FF，参考图绿色较多' : '纯绿 #00FF00'}）`;
    const captioned = stickerFacts.cells.filter(cell => cell.caption), fonts = [...new Set(captioned.map(cell => cell.caption!.fontUsed))];
    const captionStyle = plan.sticker!.captionStyle === 'cartoon' ? '卡通样式、加粗描边' : '白字黑描边', fallback = captioned.some(cell => cell.caption?.fontFallback) ? '；卡通字体不可用，已使用默认字体' : '';
    return { outputs, facts, report: `表情包 · ${outputs.length}张 · ${method}${captioned.length ? ` · ${captioned.length}张已配字` : ''}`, reportDetail: `使用「${plan.label}」生成整图，${background}，${method}；每个表情保留原像素，居中放入透明正方形。${captioned.length ? `其中${captioned.length}张在本机配字（${captionStyle}，${plan.sticker!.captionPosition === 'top' ? '顶部' : '底部'}），实际字体：${fonts.join('、')}${fallback}；配字范围外保留原像素。` : ''}原图和生成整图保留。` };
  }
  const report = `Agent 模板 · ${outputs.length}张`;
  return { outputs, facts, report, reportDetail: `已在源图下游建立生图节点，使用「${plan.label}」原模板提示词${plan.gridPresetId ? `，按${plan.gridPresetId}的阅读顺序免费切分为${outputs.length}张` : '，生成一张图片'}。原图和生成整图保留。` };
}

/** 从保存的整图与每张切片重读像素；不采信执行阶段宣称的尺寸或通过标记。 */
export async function inspectAgentCreativePreset(outputs: Output[], data: Record<string, unknown>, saved: Record<string, unknown> | undefined, signal?: AbortSignal, options?: AgentCreativePresetBuildOptions): Promise<Record<string, unknown>> {
  const persisted = saved as Partial<AgentCreativePresetFacts> | undefined;
  const keyColor = persisted?.sticker?.keyColor;
  const validKeyColor = keyColor === '#00FF00' || keyColor === '#FF00FF' ? keyColor : undefined;
  const plan = buildAgentCreativePreset(data, 'generic', options ?? { transparentSupported: persisted?.sticker?.background === 'transparent', keyColor: validKeyColor });
  const stickerMatched = !plan.sticker || (persisted?.sticker?.n === plan.sticker.n && persisted.sticker.background === plan.sticker.background && persisted.sticker.keyColor === plan.sticker.keyColor && JSON.stringify(persisted.sticker.expressions) === JSON.stringify(plan.sticker.expressions) && JSON.stringify(persisted.sticker.captions) === JSON.stringify(plan.sticker.captions) && persisted.sticker.captionPosition === plan.sticker.captionPosition && (persisted.sticker.captionStyle ?? 'default') === (plan.sticker.captionStyle ?? 'default'));
  const templateMatched = persisted?.presetId === plan.presetId && persisted.gridPresetId === plan.gridPresetId && persisted.expectedCount === plan.expectedCount && persisted.prompt === plan.imageData.prompt && typeof persisted.childNodeId === 'string' && !!persisted.childNodeId && stickerMatched;
  let geometryFacts: Record<string, unknown> = { countPassed: false, outputs: outputs.map(() => ({ dimensionsPassed: false, pixelsEqual: false })) };
  signal?.throwIfAborted();
  if (typeof persisted?.generatedSource === 'string' && persisted.generatedSource) {
    if (plan.sticker) geometryFacts = plan.sticker.captions?.some(Boolean)
      ? await (await import('../stickerCaption')).inspectCaptionedStickerImages(persisted.generatedSource, outputs, plan.sticker, persisted.sticker?.cells, signal)
      : await (await import('../stickerPixelClient')).inspectStickerImages(persisted.generatedSource, outputs, plan.sticker as StickerSplitOptions, signal);
    else geometryFacts = await (await import('./derivedImageGeometry')).inspectAgentImageGeometry(persisted.generatedSource, outputs, { operation: 'gridSplit', rows: plan.rows, cols: plan.cols }, signal);
  }
  signal?.throwIfAborted();
  return { presetId: persisted?.presetId, gridPresetId: persisted?.gridPresetId, expectedCount: plan.expectedCount, actualCount: outputs.length, templateMatched,
    countPassed: outputs.length === plan.expectedCount && geometryFacts.countPassed === true, geometryFacts };
}
