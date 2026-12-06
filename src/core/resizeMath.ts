/**
 * 尺寸调整（节点直接编辑）的目标尺寸推导与真实重采样 — core/nodeEdit.ts 与编辑弹卡共用
 */
import type { ResizeParams } from "./types";

/** 按目标模式推导输出宽高（保持比例，钳制在 16 ~ 8192） */
export function targetSize(d: ResizeParams, srcW: number, srcH: number): { w: number; h: number } {
  const ratio = srcW / srcH;
  let w = srcW;
  let h = srcH;
  if (d.mode === "mp") {
    const area = Math.max(0.01, d.mp || 1) * 1_000_000;
    const s = Math.sqrt(area / (srcW * srcH));
    w = srcW * s;
    h = srcH * s;
  } else if (d.mode === "side") {
    const len = Math.max(16, d.sideLen || 1024);
    const refIsW =
      d.sideRef === "width" || (d.sideRef === "long" ? srcW >= srcH : d.sideRef === "short" ? srcW < srcH : false);
    if (refIsW) {
      w = len;
      h = len / ratio;
    } else {
      h = len;
      w = len * ratio;
    }
  } else {
    const s = Math.max(1, d.scalePct || 100) / 100;
    w = srcW * s;
    h = srcH * s;
  }
  const clamp = (v: number) => Math.max(16, Math.min(8192, Math.round(v)));
  return { w: clamp(w), h: clamp(h) };
}

/** JPEG 沿用照片编码；其余位图保留透明度。资产和 blob 地址无格式信息，以字节为准。 */
export async function resampleImage(src: string | Blob, w: number, h: number, sourceSize?: { w: number; h: number }): Promise<string> {
  const blob = typeof src === "string" ? await (await fetch(src)).blob() : src;
  const head = new Uint8Array(await blob.slice(0, 3).arrayBuffer());
  const jpeg = head[0] === 255 && head[1] === 216 && head[2] === 255;
  const bmp = await createImageBitmap(blob, { resizeWidth: w, resizeHeight: h, resizeQuality: "high" });
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) {
    bmp.close();
    throw new Error("创建画布上下文失败");
  }
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  if (!jpeg) return c.toDataURL("image/png");
  const enlarging = sourceSize && w >= sourceSize.w && h >= sourceSize.h && (w > sourceSize.w || h > sourceSize.h);
  return c.toDataURL("image/jpeg", enlarging ? 0.98 : 0.92);
}
