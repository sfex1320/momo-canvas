import type { CustomProtocol, ImageGenData, ModelCard } from "../../core/types";
import { gptImage26Features, grsaiGptRoute, imageGenerationSupport, imageQualityNotice, transparentBackgroundSupport } from "../../core/modelMeta";

/** 仅解释有保存值的隐藏项，不写回节点；无模型时保留可编辑入口。 */
export function hiddenImageParameterNotice(data: Partial<ImageGenData>, card?: ModelCard, protocols?: CustomProtocol[]): string {
  if (!card) return "";
  const effective = grsaiGptRoute(card), support = imageGenerationSupport(effective, protocols), features = gptImage26Features(effective);
  const hidden: string[] = [];
  if (!support.seed && data.seed != null) hidden.push("随机种子");
  if (!support.negative && data.negative?.trim()) hidden.push(`反向提示词（${support.negativeInPrompt ? "已并入提示词" : "已填内容不发送"}）`);
  if (!transparentBackgroundSupport(effective).supported && data.background === "transparent") hidden.push("透明背景（需改用支持的模型）");
  if (!features.gif && (data.outputFormat === "gif" || data.gifFrameCount != null || data.gifFrameMs != null || data.gifSize)) hidden.push("GIF 设置");
  if (!features.svg && (data.outputFormat === "svg" || data.svgModel?.trim() || data.svgReasoning)) hidden.push("SVG 设置");
  if (!features.complexity && data.complexity) hidden.push("复杂度");
  if (data.quality && data.quality !== "auto" && imageQualityNotice(effective, protocols ?? [])) hidden.push("生成质量");
  const protocol: string[] = [];
  if (!support.aspect && (data.aspect || data.width && data.height)) protocol.push('比例');
  if (!support.resolution && data.resolution) protocol.push('分辨率');
  if (!support.size && (data.width && data.height || data.size && !['default', 'auto'].includes(data.size)) && !protocol.length) protocol.push('尺寸');
  return [hidden.length ? `此模型不支持：${hidden.join("、")}` : '', protocol.length ? `此协议未接入：${protocol.join('、')}（不会发送）` : ''].filter(Boolean).join('；');
}
