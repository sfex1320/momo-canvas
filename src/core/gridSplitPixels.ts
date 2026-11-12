import { loadImage as loadImg } from './imagePixels';
import { pixelGrid } from './gridGeometry';

/** 一块切好的格子：dataUrl + 像素宽高 + 原行列号 */
export type GridCell = { dataUrl: string; w: number; h: number; r: number; c: number };

/** 共用整数边界裁切：原图只解码一次，不裁掉内容、不重叠像素。 */
export async function splitGridCells(src: string, xs: number[], ys: number[], options: { image?: HTMLImageElement; check?: () => void; onCell?: (index: number, total: number) => void } = {}): Promise<GridCell[]> {
  const img = options.image ?? await loadImg(src);
  options.check?.();
  const cells = pixelGrid(img.naturalWidth, img.naturalHeight, xs, ys);
  return cells.map((cell, index) => {
    options.check?.(); options.onCell?.(index, cells.length);
    const canvas = document.createElement("canvas");
    canvas.width = cell.w; canvas.height = cell.h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("无法创建切片画布");
    ctx.drawImage(img, cell.x, cell.y, cell.w, cell.h, 0, 0, cell.w, cell.h);
    return { ...cell, dataUrl: canvas.toDataURL("image/png") };
  });
}

