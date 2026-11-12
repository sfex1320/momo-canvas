/**
 * 画布缩略图系统 — 大图只在节点上显示降采样缩略图，原图仅在预览/保存/传给模型时使用。
 * 解决大图（数 MB dataURL）直接塞进 <img> 导致画布拖动/缩放掉帧的问题。
 */
import { useEffect, useState, type CSSProperties } from "react";
import { imageDimsSync, useImageDims } from "../core/imageInfo";
import { useAssets } from "../core/stores/assetStore";
import { assetUrl, fetchBytes } from "../core/services/assetFiles";
import { ImageMediaBadge, imageMediaKind, useImageMedia } from "./imageMedia";

/** 低于此字节数的 dataURL 直接原样显示，不值得降采样 */
const SMALL_ENOUGH = 120_000;
/** 缩略图缓存上限（条），超出后淘汰最早的 */
const CACHE_MAX = 400;

const cache = new Map<string, string>();
const pending = new Map<string, Promise<string>>();

function remember(src: string, thumb: string) {
  if (cache.size >= CACHE_MAX) {
    const first = cache.keys().next().value;
    if (first) cache.delete(first);
  }
  cache.set(src, thumb);
}

/** 同步查缓存（避免已生成过的缩略图闪烁） */
export function thumbSync(src: string, mime?: string): string | null {
  if (imageMediaKind(src, mime) !== "gif" && (src.length < SMALL_ENOUGH || !src.startsWith("data:image"))) return src;
  return cache.get(src) ?? null;
}

/** 长图保护：按长边缩到 max 后，短边低于此值则改用短边锚定（短边即横向显示宽度，太细会被节点拉伸糊掉） */
const SHORT_SIDE_MIN = 280;

/** 生成降采样缩略图（长边 ≤ max；极端宽高比的长图保证短边 ≥ 280），结果缓存复用 */
export function makeThumb(src: string, max = 512, mime?: string): Promise<string> {
  const gif = imageMediaKind(src, mime) === "gif";
  if (!gif && (src.length < SMALL_ENOUGH || !src.startsWith("data:image"))) return Promise.resolve(src);
  const hit = cache.get(src);
  if (hit) return Promise.resolve(hit);
  const inflight = pending.get(src);
  if (inflight) return inflight;

  const p = (async () => {
    try {
      // createImageBitmap：解码 + 缩放大部分在主线程之外完成，大图拖入不再冻结画布
      // GIF 即使很小也要冻结首帧；本地资产先读字节，避免把资产协议直接画上 canvas。
      const blob = gif ? new Blob([new Uint8Array((await fetchBytes(src)).bytes)], { type: "image/gif" }) : await (await fetch(src)).blob();
      const probe = await createImageBitmap(blob);
      // 长图盲区修复：只按长边缩（512/8193）会让短边只剩几十 px，节点里横向拉大 2 倍 → 糊。
      // 取「长边 ≤ max」与「短边 ≥ 280」两者较大系数：正常方图行为不变，长图短边够撑节点宽度。
      const longSide = Math.max(probe.width, probe.height);
      const shortSide = Math.min(probe.width, probe.height);
      const scale = Math.min(1, Math.max(max / longSide, SHORT_SIDE_MIN / shortSide));
      if (scale >= 1 && !gif) {
        probe.close();
        remember(src, src);
        return src;
      }
      const w = Math.max(1, Math.round(probe.width * scale));
      const h = Math.max(1, Math.round(probe.height * scale));
      if (scale < 1) probe.close();
      const bmp = scale < 1 ? await createImageBitmap(blob, { resizeWidth: w, resizeHeight: h, resizeQuality: "medium" }) : probe;
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d");
      if (!ctx) {
        bmp.close();
        return gif ? "" : src;
      }
      ctx.drawImage(bmp, 0, 0);
      bmp.close();
      const t = c.toDataURL("image/webp", 0.82);
      remember(src, t);
      return t;
    } catch {
      return gif ? "" : src; // GIF 解码失败保持占位，不让整张画布意外播放动图。
    } finally {
      pending.delete(src);
    }
  })();
  pending.set(src, p);
  return p;
}

/** hook 版：任意组件里拿某图片源的缩略图（如 SVG <image> 内嵌用） */
export function useThumb(src?: string): string | null {
  const [t, setT] = useState<string | null>(() => (src ? thumbSync(src) : null));
  useEffect(() => {
    if (!src) {
      setT(null);
      return;
    }
    let on = true;
    setT(thumbSync(src));
    void makeThumb(src, 256).then((r) => {
      if (on) setT(r);
    });
    return () => {
      on = false;
    };
  }, [src]);
  return t;
}

/** 分辨率角标：读原图像素宽高（Thumb res 模式内部用） */
function ResBadge({ src }: { src: string }) {
  const d = useImageDims(src);
  if (!d) return null;
  return (
    <span className="res-badge" title={`原图分辨率 ${d.w} × ${d.h}`}>
      {d.w}×{d.h}
    </span>
  );
}

/** 节点内图片：自动用缩略图渲染；点击等交互仍由调用方拿原图处理；res = 右下角显示原图分辨率角标 */
export function Thumb({
  src,
  className,
  style,
  alt = "",
  onClick,
  title,
  res,
  mime,
  thumbnail,
}: {
  src: string;
  className?: string;
  style?: CSSProperties;
  alt?: string;
  onClick?: () => void;
  title?: string;
  res?: boolean;
  /** 资产来源的真实 MIME；不靠文件名识别 GIF/SVG。 */
  mime?: string;
  /** 资产库已有的静态缩略图可直接复用。 */
  thumbnail?: string;
}) {
  const main = className?.split(/[ \t\n\f\r]+/).includes("img-main");
  const needsRegistration = main || !mime && !src.startsWith("data:");
  const assets = useAssets(s => needsRegistration && s.loaded ? s.items : undefined);
  // 只用当前src真实解码缓存或唯一登记图片的像素；加载前就保留比例，不使用模型请求尺寸。
  useImageDims(main ? src : undefined);
  const matches = assets?.filter(a => !a.deletedAt && (a.kind === "image" || a.kind === "vector") && (a.path === src || assetUrl(a.path) === src));
  const registered = matches?.length === 1 ? matches[0] : undefined;
  // 重复登记不影响格式识别；尺寸仍只采信下方唯一登记的记录。
  const mediaMime = mime ?? matches?.[0]?.mime;
  const media = useImageMedia(src, mediaMime);
  const [hovered, setHovered] = useState<string>();
  const dims = main ? imageDimsSync(src) ?? (registered && Number.isSafeInteger(registered.width) && Number.isSafeInteger(registered.height) && registered.width! > 0 && registered.height! > 0 ? { w: registered.width!, h: registered.height! } : null) : null;
  const imageStyle = main ? { ...style, aspectRatio: style?.aspectRatio ?? (dims ? `auto ${dims.w} / ${dims.h}` : undefined) } : style;
  const [thumb, setThumb] = useState(() => ({ src, mime: mediaMime, value: thumbSync(src, mediaMime) }));
  const t = thumbnail ?? (thumb.src === src && thumb.mime === mediaMime ? thumb.value : thumbSync(src, mediaMime));
  useEffect(() => {
    if (thumbnail) return;
    let on = true;
    setThumb({ src, mime: mediaMime, value: thumbSync(src, mediaMime) });
    void makeThumb(src, 512, mediaMime).then((r) => {
      if (on) setThumb({ src, mime: mediaMime, value: r });
    });
    return () => {
      on = false;
    };
  }, [src, mediaMime, thumbnail]);
  if (!t) return <div className={`${className ?? ""} thumb-ph`} style={dims ? { minHeight: 0, ...imageStyle } : imageStyle} title={title} />;
  const imageTitle = [title, media.title].filter(Boolean).join(" · ") || undefined;
  const img = <img className={className} style={imageStyle} src={media.kind === "gif" && hovered === src ? src : t} alt={alt} onClick={onClick} title={imageTitle} loading={main ? "eager" : "lazy"} draggable={false}
    onMouseEnter={media.kind === "gif" ? () => setHovered(src) : undefined}
    onMouseLeave={media.kind === "gif" ? () => setHovered(undefined) : undefined} />;
  if (!res && !media.kind) return img;
  return (
    <span className={`thumb-wrap${media.kind ? " image-media-wrap" : ""}`}>
      {img}
      {res ? <ResBadge src={src} /> : null}
      <ImageMediaBadge label={media.label} title={media.kind === "svg" ? "矢量图（模型生成）" : media.title} />
    </span>
  );
}
