/**
 * 精致圆角卡片拖拽虚影（Custom Rounded Drag Preview Ghost）
 *
 * 解决浏览器原生 HTML5 拖拽缩略图为生硬直角半透明大图块的问题：
 * 在 dragstart 同步阶段用高清离屏 Canvas 绘制一张带 14px 圆角、柔和暗影、
 * 高光细白内描边与底部微缩标题胶囊的精致胶片卡片，挂载到 setDragImage 并在下一帧回收。
 */
import type { DragEvent as ReactDragEvent } from "react";

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function attachRoundedDragPreview(
  event: ReactDragEvent<HTMLElement>,
  containerEl?: HTMLElement | null,
  label?: string,
): void {
  if (typeof document === "undefined" || !event.dataTransfer?.setDragImage) return;

  const boxSize = 92;
  const pad = 8;
  const cardSize = boxSize - pad * 2; // 76x76
  const radius = 13;
  const dpr = Math.min(typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1, 2);

  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText =
    `position:fixed;left:-9999px;top:-9999px;width:${boxSize}px;height:${boxSize}px;` +
    `pointer-events:none;z-index:-1;opacity:0.96;`;

  const cv = document.createElement("canvas");
  cv.width = Math.round(boxSize * dpr);
  cv.height = Math.round(boxSize * dpr);
  cv.style.width = `${boxSize}px`;
  cv.style.height = `${boxSize}px`;

  const ctx = cv.getContext("2d");
  if (!ctx) return;
  ctx.scale(dpr, dpr);

  // 1. 柔和外投影与深色玻璃卡片底板
  ctx.save();
  ctx.shadowColor = "rgba(6, 8, 18, 0.46)";
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 4;
  roundRectPath(ctx, pad, pad, cardSize, cardSize, radius);
  ctx.fillStyle = "rgba(24, 26, 38, 0.94)";
  ctx.fill();
  ctx.restore();

  // 2. 圆角裁剪绘制缩略图（自适应居中 cover）
  const media = containerEl?.querySelector<HTMLImageElement | HTMLVideoElement>("img, video");
  ctx.save();
  roundRectPath(ctx, pad, pad, cardSize, cardSize, radius);
  ctx.clip();

  let drawn = false;
  if (media) {
    try {
      const mw =
        media instanceof HTMLImageElement
          ? media.naturalWidth || media.width
          : media.videoWidth || media.clientWidth;
      const mh =
        media instanceof HTMLImageElement
          ? media.naturalHeight || media.height
          : media.videoHeight || media.clientHeight;
      if (mw > 0 && mh > 0) {
        const scale = Math.max(cardSize / mw, cardSize / mh);
        const dw = mw * scale;
        const dh = mh * scale;
        const dx = pad + (cardSize - dw) / 2;
        const dy = pad + (cardSize - dh) / 2;
        ctx.globalAlpha = 0.94;
        ctx.drawImage(media, dx, dy, dw, dh);
        ctx.globalAlpha = 1;
        drawn = true;
      }
    } catch {
      /* 跨域或未解码完时优雅降级为品牌渐变占位 */
    }
  }

  if (!drawn) {
    const grad = ctx.createLinearGradient(pad, pad, pad + cardSize, pad + cardSize);
    grad.addColorStop(0, "rgba(92, 132, 255, 0.42)");
    grad.addColorStop(1, "rgba(156, 104, 255, 0.42)");
    ctx.fillStyle = grad;
    ctx.fillRect(pad, pad, cardSize, cardSize);
  }

  // 3. 底部柔和暗角与微缩名称条
  if (label?.trim()) {
    const barH = 20;
    const barGrad = ctx.createLinearGradient(0, pad + cardSize - barH - 6, 0, pad + cardSize);
    barGrad.addColorStop(0, "rgba(10, 12, 20, 0)");
    barGrad.addColorStop(1, "rgba(10, 12, 20, 0.84)");
    ctx.fillStyle = barGrad;
    ctx.fillRect(pad, pad + cardSize - barH - 6, cardSize, barH + 6);

    ctx.font = '600 10px "Segoe UI", system-ui, "Microsoft YaHei", sans-serif';
    ctx.fillStyle = "rgba(248, 250, 255, 0.95)";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const shortText = label.trim().length > 8 ? `${label.trim().slice(0, 7)}…` : label.trim();
    ctx.fillText(shortText, pad + cardSize / 2, pad + cardSize - 9);
  }
  ctx.restore();

  // 4. 晶莹高光细白内描边
  ctx.save();
  roundRectPath(ctx, pad + 0.5, pad + 0.5, cardSize - 1, cardSize - 1, radius - 0.5);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.36)";
  ctx.lineWidth = 1.15;
  ctx.stroke();
  ctx.restore();

  host.appendChild(cv);
  document.body.appendChild(host);
  event.dataTransfer.setDragImage(host, Math.round(boxSize / 2), Math.round(boxSize / 2));

  requestAnimationFrame(() => {
    setTimeout(() => host.remove(), 40);
  });
}
