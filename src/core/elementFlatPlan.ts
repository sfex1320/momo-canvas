import type { ElementFlatOptions } from "./types";

export const ELEMENT_FLAT_RULES = `将美陈、文化墙或展陈立体效果图中的指定元素重建为独立平面稿。使用原图锁定内容、文字、轮廓和配色，局部参考锁定元素身份。输出严格正投影、无透视、无厚度、无投影，不把整面墙重新画一遍。正面保留原设计；背面按轮廓镜像和指定背面色表达；底面按指定底面色表达。不可见部分属于推定设计，不能声称恢复真实隐藏结构。不要绘制尺寸线、标尺、刀路或虚构工艺信息；尺寸由软件确定性设置。逐件输出，保留原图与生成稿，失败项允许重试。`;

export function flatOutputSize(options: ElementFlatOptions) {
  const factor = options.unit === "mm" ? options.dpi / 25.4 : 1;
  const w = Math.round(options.width * factor), h = Math.round(options.height * factor);
  if (![w, h, options.dpi].every(Number.isFinite) || w < 16 || h < 16 || options.dpi < 1)
    throw new Error("请输入有效尺寸（输出至少 16×16 像素）和 DPI");
  if (w > 8192 || h > 8192 || w * h > 24_000_000)
    throw new Error("输出过大：单边最多 8192 像素、总计最多 2400 万像素，请降低尺寸或 DPI");
  return { w, h };
}

/** 切换单位保持同一张画板的像素尺寸，不把 1024px 误变为 1024mm。 */
export function convertFlatUnit(options: ElementFlatOptions, unit: ElementFlatOptions["unit"]): ElementFlatOptions {
  if (options.unit === unit) return options;
  const size = flatOutputSize(options);
  return { ...options, unit, width: unit === "px" ? size.w : Number((size.w * 25.4 / options.dpi).toFixed(4)),
    height: unit === "px" ? size.h : Number((size.h * 25.4 / options.dpi).toFixed(4)) };
}
