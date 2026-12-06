/** 表情包配字只复用本地排字；检查从原整图重算裁片，不采信保存的字框或通过标记。 */
import type { CaptionBox, CaptionStyle, CaptionSpec, CaptionResult } from './imageCaption';
import type { ImagePixels } from './imagePixels';
import { IMAGE_OPAQUE_ALPHA, imagePixelEqual } from './imageAlphaRules';
import { inspectStickerPixels, splitStickerPixels, type StickerSplitOptions } from './stickerSplit';

export type StickerCaptionPosition = 'bottom' | 'top';
export type StickerCaptionInfo = { text: string; fontUsed: string; fontSize: number; box: CaptionBox; captionStyle?: CaptionStyle; fontFallback?: boolean;
  lines?: CaptionResult['lines']; color?: string; strokeColor?: string; strokeWidth?: number; bold?: boolean };
export type StickerCaptionOptions = { captions?: string[]; captionPosition?: StickerCaptionPosition; captionStyle?: CaptionStyle };
export type StickerCaptionCell = { src: string; w: number; h: number };
type Cell = StickerCaptionCell;
/** 主线程回退与 Worker 只替换图片读写边界，判断规则保持同一份。 */
export type StickerCaptionPixelIO = {
  read: (src: string, options?: { signal?: AbortSignal }) => Promise<ImagePixels>;
  render: (src: string, spec: CaptionSpec, signal?: AbortSignal) => Promise<CaptionResult>;
  encode: (image: ImagePixels) => Promise<string>;
};
/** 手动与Agent使用同一默认样式；父命令持有画布归属、信号和迟到保护。 */
export async function executeCaptionStickerCells<T extends Cell>(cells: T[], options: StickerCaptionOptions, io: StickerCaptionPixelIO, signal?: AbortSignal, assertCurrent: () => void = () => {}): Promise<Array<T & { caption?: StickerCaptionInfo }>> {
  const result: Array<T & { caption?: StickerCaptionInfo }> = [];
  for (const [index, cell] of cells.entries()) {
    signal?.throwIfAborted(); assertCurrent();
    const text = options.captions?.[index];
    if (!text) { result.push(cell); continue; }
    const rendered = await io.render(cell.src, { text, position: options.captionPosition ?? 'bottom', captionStyle: options.captionStyle }, signal);
    signal?.throwIfAborted(); assertCurrent();
    const pixels = await io.read(rendered.src, { signal }); signal?.throwIfAborted(); assertCurrent();
    let transparent = 0;
    for (let p = 3; p < pixels.data.length; p += 4) if (pixels.data[p] < IMAGE_OPAQUE_ALPHA) transparent++;
    result.push({ ...cell, src: rendered.src, transparentRatio: transparent / (pixels.width * pixels.height), caption: { text, fontUsed: rendered.fontUsed, fontSize: rendered.fontSize, box: rendered.box,
      lines: rendered.lines, color: '#ffffff', strokeColor: '#000000', strokeWidth: options.captionStyle === 'cartoon' ? .22 : .14, bold: true,
      ...(options.captionStyle ? { captionStyle: options.captionStyle } : {}), ...(rendered.fontFallback !== undefined ? { fontFallback: rendered.fontFallback } : {}) } });
  }
  return result;
}

/** 在原拆分检查中仅恢复可信字框内的原像素，框外和未配字格仍过全部原门槛。 */
export async function executeInspectCaptionedStickerImages(source: string, outputs: Cell[], options: StickerSplitOptions & StickerCaptionOptions, saved: Array<{ caption?: StickerCaptionInfo }> | undefined, io: StickerCaptionPixelIO, signal?: AbortSignal) {
  const input = await io.read(source, { signal }); signal?.throwIfAborted();
  const expected = splitStickerPixels(input, options), inspected: ImagePixels[] = [];
  const captions: Array<(StickerCaptionInfo & { boxPassed: boolean; metadataPassed: boolean; outsidePixelsEqual: boolean; preservedPixels: number; changedInsidePixels: number; renderedPixelsEqual: boolean; dimensionsPassed: boolean; transparentRatio: number }) | undefined> = [];
  for (const [index, output] of outputs.entries()) {
    signal?.throwIfAborted();
    const actual = await io.read(output.src, { signal }); signal?.throwIfAborted();
    inspected.push(actual);
    const cell = expected.cells[index], text = options.captions?.[index];
    if (!cell || !text) continue;
    const rendered = await io.render(await io.encode(cell), { text, position: options.captionPosition ?? 'bottom', captionStyle: options.captionStyle }, signal);
    const renderedPixels = await io.read(rendered.src, { signal }); signal?.throwIfAborted();
    const box = rendered.box, stored = saved?.[index]?.caption;
    const boxPassed = [box.x, box.y, box.w, box.h].every(Number.isSafeInteger) && box.x >= 0 && box.y >= 0 && box.w > 0 && box.h > 0 && box.x + box.w <= cell.width && box.y + box.h <= cell.height;
    const metadataPassed = !!stored && stored.text === text && (stored.captionStyle ?? 'default') === (options.captionStyle ?? 'default') && (stored.fontFallback ?? false) === (rendered.fontFallback ?? false) && stored.fontUsed === rendered.fontUsed && stored.fontSize === rendered.fontSize && ['x', 'y', 'w', 'h'].every(key => stored.box?.[key as keyof CaptionBox] === box[key as keyof CaptionBox]);
    const dimensionsPassed = actual.width === cell.width && actual.height === cell.height;
    let outsidePixelsEqual = dimensionsPassed, renderedPixelsEqual = dimensionsPassed, changedInsidePixels = 0, preservedPixels = 0, transparent = 0;
    if (dimensionsPassed && boxPassed) {
      const restored = new Uint8ClampedArray(actual.data);
      for (let y = 0; y < cell.height; y++) {
        if (y % 64 === 0) signal?.throwIfAborted();
        for (let x = 0; x < cell.width; x++) {
          const p = (y * cell.width + x) * 4, inside = x >= box.x && y >= box.y && x < box.x + box.w && y < box.y + box.h;
          if (actual.data[p + 3] < IMAGE_OPAQUE_ALPHA) transparent++;
          if (!imagePixelEqual(renderedPixels.data, actual.data, p)) renderedPixelsEqual = false;
          if (inside) {
            if (!imagePixelEqual(cell.data, actual.data, p)) changedInsidePixels++;
            restored.set(cell.data.subarray(p, p + 4), p);
          } else {
            preservedPixels++;
            if (!imagePixelEqual(cell.data, actual.data, p)) outsidePixelsEqual = false;
          }
        }
      }
      inspected[index] = { ...actual, data: restored };
    }
    captions[index] = { text, fontUsed: rendered.fontUsed, fontSize: rendered.fontSize, box, captionStyle: options.captionStyle ?? 'default', ...(rendered.fontFallback !== undefined ? { fontFallback: rendered.fontFallback } : {}), boxPassed, metadataPassed, outsidePixelsEqual, preservedPixels, changedInsidePixels, renderedPixelsEqual, dimensionsPassed, transparentRatio: dimensionsPassed ? transparent / (cell.width * cell.height) : 0 };
  }
  signal?.throwIfAborted();
  const geometry = inspectStickerPixels(input, inspected, options);
  return { ...geometry, outputs: geometry.outputs.map((row, index) => {
    const caption = captions[index];
    if (!options.captions?.[index]) return row;
    const passed = !!caption && caption.boxPassed && caption.metadataPassed && caption.outsidePixelsEqual && caption.preservedPixels > 0 && caption.changedInsidePixels > 0 && caption.renderedPixelsEqual;
    return { ...row, dimensionsPassed: row.dimensionsPassed && caption?.dimensionsPassed === true, pixelsEqual: row.pixelsEqual && passed, transparentRatio: caption?.transparentRatio ?? 0, transparentPassed: Number(caption?.transparentRatio) > 0, caption };
  }) };
}
