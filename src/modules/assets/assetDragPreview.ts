/** 卡片大小的安全拖影：原生插件和浏览器共用封面、名称与多选数量，不交付原尺寸图片。 */
import type { AssetItem } from "../../core/types";
import { imageSourceBlob } from "../../core/services/imageClipboard";

type Cover = { source: CanvasImageSource; width: number; height: number };

const resolved = new Map<string, HTMLCanvasElement>();
const pending = new Map<string, Promise<HTMLCanvasElement>>();

function previewSize(card: HTMLElement) {
  const box = card.getBoundingClientRect();
  return {
    width: Math.max(120, Math.min(320, Math.round(box.width))),
    height: Math.max(96, Math.min(480, Math.round(box.height))),
  };
}

function previewKey(item: AssetItem, card: HTMLElement, count: number) {
  const { width, height } = previewSize(card);
  return [item.id, item.path, item.thumb ?? "", item.name, count, width, height].join("|");
}

function paintPreview(card: HTMLElement, name: string, count: number, cover?: Cover, cardMedia = true) {
  const { width, height } = previewSize(card);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建拖拽预览");
  const style = getComputedStyle(card);
  const panel = style.getPropertyValue("--panel-solid").trim() || "#fff";
  ctx.fillStyle = panel;
  ctx.beginPath();
  ctx.roundRect(0, 0, width, height, 12);
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, 0, width, height, 12);
  ctx.clip();

  let media = cover;
  if (!media && cardMedia) {
    const element = card.querySelector("img,video,canvas") as HTMLImageElement | HTMLVideoElement | HTMLCanvasElement | null;
    if (element) {
      const width = "naturalWidth" in element ? element.naturalWidth : "videoWidth" in element ? element.videoWidth : element.width;
      const height = "naturalHeight" in element ? element.naturalHeight : "videoHeight" in element ? element.videoHeight : element.height;
      if (width && height) media = { source: element, width, height };
    }
  }
  if (media) {
    const mediaHeight = height - 32;
    const scale = Math.max(width / media.width, mediaHeight / media.height);
    ctx.drawImage(
      media.source,
      (width - media.width * scale) / 2,
      (mediaHeight - media.height * scale) / 2,
      media.width * scale,
      media.height * scale,
    );
  }

  ctx.fillStyle = panel;
  ctx.fillRect(0, height - 32, width, 32);
  ctx.fillStyle = style.getPropertyValue("--accent").trim() || "#6c8cff";
  ctx.fillRect(0, height - 34, width, 2);
  ctx.fillStyle = style.color || "#333";
  ctx.font = `12px ${style.fontFamily || "sans-serif"}`;
  ctx.fillText(count > 1 ? `${name} · ${count} 项` : name, 9, height - 12, width - 18);
  ctx.restore();
  return canvas;
}

function safeCardPreview(card: HTMLElement, name: string, count: number) {
  const canvas = paintPreview(card, name, count);
  try {
    // 触发一次导出检查；跨域卡片媒体不能交给原生或浏览器拖影。
    canvas.toDataURL("image/png");
    return canvas;
  } catch {
    return paintPreview(card, name, count, undefined, false);
  }
}

/** 同步兜底仍返回插件要求的 data:image/png;base64 格式。 */
export function assetDragPreview(card: HTMLElement, name: string, count: number): string {
  return safeCardPreview(card, name, count).toDataURL("image/png");
}

/** 指针按下即预热；从原文件字节生成 blob 封面，避免跨域 img 污染画布。 */
export function warmAssetDragPreview(item: AssetItem, card: HTMLElement, count: number): Promise<HTMLCanvasElement> {
  const key = previewKey(item, card, count);
  const hit = resolved.get(key);
  if (hit) return Promise.resolve(hit);
  const running = pending.get(key);
  if (running) return running;
  if (item.kind !== "image") {
    const canvas = safeCardPreview(card, item.name, count);
    resolved.set(key, canvas);
    return Promise.resolve(canvas);
  }

  const task = (async () => {
    let url: string | null = null;
    const image = new Image();
    try {
      const blob = await imageSourceBlob(item.thumb || item.path, item.thumb ? undefined : item.mime);
      const imageUrl = URL.createObjectURL(blob);
      url = imageUrl;
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error("拖拽封面解码失败"));
        image.src = imageUrl;
      });
      if (!image.naturalWidth || !image.naturalHeight) throw new Error("拖拽封面尺寸无效");
      const canvas = paintPreview(card, item.name, count, {
        source: image,
        width: image.naturalWidth,
        height: image.naturalHeight,
      });
      canvas.toDataURL("image/png");
      resolved.set(key, canvas);
      if (resolved.size > 40) resolved.delete(resolved.keys().next().value!);
      return canvas;
    } finally {
      image.src = "";
      if (url) URL.revokeObjectURL(url);
      pending.delete(key);
    }
  })();
  pending.set(key, task);
  return task;
}

/** 已预热封面同步命中；原生 dragstart 可不再经过 Promise 或二次解码。 */
export function cachedNativeAssetDragPreview(item: AssetItem, card: HTMLElement, count: number): string | null {
  const canvas = resolved.get(previewKey(item, card, count));
  if (!canvas) return null;
  try {
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}

/** 缓存未命中时异步准备安全封面；失败也有非纯白卡片兜底，不阻断拖拽生命周期。 */
export async function nativeAssetDragPreview(item: AssetItem, card: HTMLElement, count: number): Promise<string> {
  try {
    return (await warmAssetDragPreview(item, card, count)).toDataURL("image/png");
  } catch {
    return assetDragPreview(card, item.name, count);
  }
}

/** HTML5 拖拽必须同步设置；命中预热画布时使用同一份真实封面。 */
export function setBrowserAssetDragImage(dataTransfer: DataTransfer, item: AssetItem, card: HTMLElement, count: number) {
  const canvas = resolved.get(previewKey(item, card, count)) ?? safeCardPreview(card, item.name, count);
  dataTransfer.setDragImage(canvas, 20, 20);
}
