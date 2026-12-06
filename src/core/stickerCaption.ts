/** 表情包配字和独立复检进入短生命周期 Worker；不可用时共用原像素规则回退。 */
import type { StickerSplitOptions } from './stickerSplit';
import type { StickerCaptionCell, StickerCaptionInfo, StickerCaptionOptions } from './stickerCaptionShared';
export type { StickerCaptionPosition, StickerCaptionInfo, StickerCaptionOptions } from './stickerCaptionShared';

/** 父命令在派发前后核验归属；信号取消会立即终止本次 Worker，迟到结果不会写入画布。 */
export async function captionStickerCells<T extends StickerCaptionCell>(cells: T[], options: StickerCaptionOptions, signal?: AbortSignal, assertCurrent: () => void = () => {}): Promise<Array<T & { caption?: StickerCaptionInfo }>> {
  signal?.throwIfAborted(); assertCurrent();
  if (!cells.some((_, index) => options.captions?.[index])) return cells;
  const { runStickerPixelTask } = await import('./stickerPixelClient');
  signal?.throwIfAborted(); assertCurrent();
  const result = await runStickerPixelTask({ type: 'caption', cells, options }, signal);
  signal?.throwIfAborted(); assertCurrent();
  return result as Array<T & { caption?: StickerCaptionInfo }>;
}

/** 仍从原整图重算裁片与配字，不采信保存的字框、字体或通过标记。 */
export async function inspectCaptionedStickerImages(source: string, outputs: StickerCaptionCell[], options: StickerSplitOptions & StickerCaptionOptions, saved: Array<{ caption?: StickerCaptionInfo }> | undefined, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const { runStickerPixelTask } = await import('./stickerPixelClient');
  return await runStickerPixelTask({ type: 'inspect-captioned', image: { src: source }, outputs, options, saved }, signal) as Awaited<ReturnType<typeof import('./stickerCaptionShared')['executeInspectCaptionedStickerImages']>>;
}
