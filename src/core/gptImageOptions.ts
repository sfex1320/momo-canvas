import type { ModelCard, ImageGenData } from './types';
import { gptImage26Features, gptMarkupSupport } from './modelMeta';

export type GptImageOptions = Pick<Partial<ImageGenData>, 'outputFormat' | 'gifFrameCount' | 'gifFrameMs' | 'gifSize' | 'svgModel' | 'svgReasoning' | 'complexity'> & {
  n?: number; background?: string; mask?: string; markup?: string; refImages?: string[];
};

export const SVG_REFERENCE_ERROR = 'SVG 只能文字生成，不能带参考图：请断开上游图片，或改用静态图片/GIF';

/** 型号切换后保留节点设置，只过滤本次请求；标注和蒙版继续独立校验。 */
export function filterGptImageOptions<T extends GptImageOptions>(card: Pick<ModelCard, 'protocol' | 'model'>, request: T): { request: T; notice?: string } {
  if (gptImage26Features(card).gif) return { request };
  const { outputFormat, gifFrameCount, gifFrameMs, gifSize, svgModel, svgReasoning, complexity, ...rest } = request;
  const notice = outputFormat === 'gif' || outputFormat === 'svg'
    ? '当前型号不支持 ' + outputFormat.toUpperCase() + '，已按静态图片生成'
    : gifFrameCount !== undefined || gifFrameMs !== undefined || gifSize !== undefined || svgModel !== undefined || svgReasoning !== undefined || complexity !== undefined
      ? '当前型号不支持动图、SVG 或画面复杂度设置，已不发送' : undefined;
  return { request: rest as T, notice };
}

/** 规划入口与实际提交共用取值和组合规则；不推断或改变模型能力。 */
export function validateGptImageOutputRequest(req: GptImageOptions): void {
  const format = req.outputFormat;
  if (format !== undefined && !['png', 'gif', 'svg'].includes(format)) throw Error('输出格式无效，请选择 PNG、GIF 或 SVG');
  if ((format === 'gif' || format === 'svg') && req.background === 'transparent')
    throw Error(`${format.toUpperCase()} 不能同时请求透明背景，请选择 PNG 或关闭透明背景`);
  if (format === 'gif' && req.mask) throw Error('GIF 不支持蒙版编辑，请移除蒙版或选择 PNG');
  if (format === 'svg' && req.refImages?.length) throw Error(SVG_REFERENCE_ERROR);
  if (format === 'svg' && (req.n ?? 1) !== 1) throw Error('SVG 每次只支持 1 张，请把数量和并行都设为 1');
  if (format === 'svg' && req.svgModel?.trim() && req.svgReasoning !== undefined && !['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].includes(req.svgReasoning)) throw Error('SVG 推理强度无效，请重新选择');
  if (format === 'gif') {
    if (req.gifSize !== undefined && !['auto', 'inherit'].includes(req.gifSize)) throw Error('GIF 单帧尺寸无效，请选择自动或沿用上方尺寸');
    if (req.gifFrameCount !== undefined && (!Number.isInteger(req.gifFrameCount) || req.gifFrameCount < 2 || req.gifFrameCount > 16)) throw Error('GIF 帧数必须为 2–16 的整数');
    if (req.gifFrameMs !== undefined && (!Number.isFinite(req.gifFrameMs) || req.gifFrameMs < 20 || req.gifFrameMs > 2000)) throw Error('GIF 每帧时长必须为 20–2000 毫秒');
  }
  if (req.complexity !== undefined && !['low', 'medium', 'high'].includes(req.complexity)) throw Error('画面复杂度无效，请选择低、中或高');
}

/** 能力判断与提交前校验同源；缺省字段不新增请求参数。 */
export function gptImageOutputOptions(card: Pick<ModelCard, 'protocol' | 'model'>, req: GptImageOptions): Record<string, string | number | { model: string; reasoning?: { effort: ImageGenData["svgReasoning"] } }> {
  const features = gptImage26Features(card), format = req.outputFormat;
  if ((format === 'gif' && !features.gif) || (format === 'svg' && !features.svg))
    throw Error(`无法生成 ${format.toUpperCase()}：${features.reason}`);
  validateGptImageOutputRequest(req);
  if (req.markup) {
    if (req.mask) throw Error('标注引导和蒙版不能同时使用，请只选择一种编辑方式');
    const support = gptMarkupSupport(card);
    if (!support.supported) throw Error(`无法使用标注引导编辑：${support.reason}`);
    if (!req.refImages?.length) throw Error('标注引导编辑必须提供原图');
    if (!/^data:image\/png;base64,/i.test(req.markup)) throw Error('标注引导需要透明 PNG 图片，请重新绘制标注');
  }
  const out: Record<string, string | number | { model: string; reasoning?: { effort: ImageGenData["svgReasoning"] } }> = {};
  if (features.gif && format) out.output_format = format;
  if (format === 'svg' && req.svgModel?.trim()) {
    out.svg = { model: req.svgModel.trim(), ...(req.svgReasoning !== undefined ? { reasoning: { effort: req.svgReasoning } } : {}) };
  }
  if (format === 'gif') {
    if (req.gifFrameCount !== undefined) {
      out.frame_count = req.gifFrameCount;
    }
    if (req.gifFrameMs !== undefined) {
      out.frame_duration_ms = Math.round(req.gifFrameMs / 10) * 10;
    }
  }
  if (features.complexity && req.complexity !== undefined) {
    out.complexity = req.complexity;
  }
  return out;
}
