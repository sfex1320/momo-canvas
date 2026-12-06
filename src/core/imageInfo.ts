/**
 * 图片尺寸信息 — 读取 dataURL/URL 的像素宽高（带缓存）
 * 供分辨率角标、尺寸调整节点、生图 auto 尺寸推导共用。
 * 说明：img 的 load 事件只需解析文件头即可拿到 naturalWidth，不会触发整图光栅化，开销很小。
 */
import { useEffect, useState } from "react";
import {imageResultDimensions,sniffImageMime} from './services/imageResult';
import type { ImageRequestSpec } from './types';

export type ImgDims = { w: number; h: number };

/** 本地档位核验口径：沿用 2K/4K 的长边门槛；1K 按 1024 的同等 15/16 容差。 */
export const IMAGE_TIER_MIN_EDGE: Readonly<Record<string, number>> = { '1K': 960, '2K': 1920, '4K': 3840 };

function ratio(value?: string): number | undefined {
  const match = value?.match(/^(\d+(?:\.\d+)?)[x:](\d+(?:\.\d+)?)$/i);
  return match && Number(match[1]) > 0 && Number(match[2]) > 0 ? Number(match[1]) / Number(match[2]) : undefined;
}

/** 先解释模板未发送/改写参数，再核验像素；不会触发任何生成或修图操作。 */
export function imageRequestNotice(spec: ImageRequestSpec, actual: ImgDims | null): string | undefined {
  if (spec.requestSpecKnown) {
    const wanted = ratio(spec.selectedAspect), sent = ratio(spec.requestedAspect ?? spec.requestedSize);
    const sentEdge = spec.requestedSize?.match(/^(\d+)x(\d+)$/i);
    const tierMet = !!sentEdge && Math.max(Number(sentEdge[1]), Number(sentEdge[2])) >= (IMAGE_TIER_MIN_EDGE[spec.selectedResolution ?? ''] ?? Infinity);
    const aspectMismatch = wanted != null && (sent == null || Math.abs(Math.log(wanted / sent)) > 0.02);
    const resolutionMismatch = !!spec.selectedResolution && (spec.requestedResolution ? spec.selectedResolution !== spec.requestedResolution : !tierMet);
    if (aspectMismatch || resolutionMismatch) {
      const selected = [spec.selectedAspect === 'auto' ? '自动比例' : spec.selectedAspect, spec.selectedResolution].filter(Boolean).join(' · ');
      const applied = [spec.requestedAspect ?? (spec.requestedSize ? spec.requestedSize.replace('x', '×') : aspectMismatch ? '比例未发送' : undefined), spec.requestedResolution ?? (resolutionMismatch ? '分辨率未发送' : undefined)].filter(Boolean).join(' · ');
      const fixed = spec.fixedParameters?.filter(p => p === 'aspect' ? aspectMismatch : resolutionMismatch) ?? [];
      const reason = fixed.length === 2 ? '当前协议模板写死了这两项' : fixed.length ? `当前协议模板写死了${fixed[0] === 'aspect' ? '比例' : '分辨率'}` : '当前协议未发送所选参数或使用了其他值';
      return `本次请求未按所选规格发送：选了 ${selected}，实际发送 ${applied}（${reason}）。已保留原图。`;
    }
  }
  const tier = spec.selectedResolution ?? spec.requestedResolution;
  // 未知模板不能用用户选择推断已发送；旧快照仍按实际 requested 字段核验。
  if (actual && tier && (spec.requestedResolution === tier || spec.requestSpecKnown && spec.requestedSize)) {
    const minimum = IMAGE_TIER_MIN_EDGE[tier];
    if (minimum && Math.max(actual.w, actual.h) < minimum)
      return `已按 ${tier} 请求，返回 ${actual.w}×${actual.h}，低于所选档位（长边不足 ${minimum} 像素）。已保留原图。`;
    if (spec.requestedResolution === tier) return;
  }
  return imageSizeNotice(spec.requestedSize, actual, spec.requestedResolution);
}

/** 请求规格与真实像素分别核验；提示不触发重试，避免重复付费。 */
export function imageSizeNotice(requested: string | undefined, actual: ImgDims | null, resolution?: string): string | undefined {
  const match = requested?.match(/^(\d+)x(\d+)$/i);
  if (!actual) return;
  if (!match) {
    // 档位不是精确宽高，只识别明显低于档位的结果，不能捏造服务端实际参数。
    const minEdge = resolution === "4K" ? 3840 : resolution === "2K" ? 1920 : 0;
    if (minEdge && Math.max(actual.w, actual.h) < minEdge)
      return `请求 ${resolution} 档，实际 ${actual.w}×${actual.h}，长边低于所选档位。已保留原图；可更换通道或使用高清工具。`;
    return;
  }
  const w = Number(match[1]), h = Number(match[2]);
  if (w === actual.w && h === actual.h) return;
  return `请求 ${w}×${h}，实际 ${actual.w}×${actual.h}。服务商返回尺寸与请求不一致，已保留原图；可更换通道或使用高清工具。`;
}

const CACHE_MAX = 600;
const cache = new Map<string, ImgDims>();
const pending = new Map<string, Promise<ImgDims | null>>();

function remember(src: string, d: ImgDims) {
  if (cache.size >= CACHE_MAX) {
    const first = cache.keys().next().value;
    if (first) cache.delete(first);
  }
  cache.set(src, d);
}

export function imageDimsSync(src: string): ImgDims | null {
  const hit=cache.get(src);if(hit)return hit;
  const mime=sniffImageMime(src);if(mime==='image/svg+xml'||mime==='image/gif')return imageResultDimensions(src);
  return null;
}

export function imageDims(src: string): Promise<ImgDims | null> {
  const hit = cache.get(src);
  if (hit) return Promise.resolve(hit);
  const mime=sniffImageMime(src);if(mime==='image/svg+xml'||mime==='image/gif')return Promise.resolve(imageResultDimensions(src));
  const inflight = pending.get(src);
  if (inflight) return inflight;
  const p = new Promise<ImgDims | null>((res) => {
    const img = new Image();
    const timer = setTimeout(() => res(null), 8000);
    img.onload = () => {
      clearTimeout(timer);
      const d = { w: img.naturalWidth, h: img.naturalHeight };
      if (d.w && d.h) remember(src, d);
      res(d.w && d.h ? d : null);
    };
    img.onerror = () => {
      clearTimeout(timer);
      res(null);
    };
    img.src = src;
  }).finally(() => pending.delete(src));
  pending.set(src, p);
  return p;
}

/** hook 版：组件里拿某图片的像素尺寸（未就绪时为 null） */
export function useImageDims(src?: string): ImgDims | null {
  const [d, setD] = useState<ImgDims | null>(() => (src ? imageDimsSync(src) : null));
  useEffect(() => {
    if (!src) {
      setD(null);
      return;
    }
    let on = true;
    setD(imageDimsSync(src));
    void imageDims(src).then((r) => {
      if (on) setD(r);
    });
    return () => {
      on = false;
    };
  }, [src]);
  return d;
}

/**
 * 媒体节点宽度：随内容比例自适应（竖图窄、横图宽，如 LibLib 每个结果节点大小不同）。
 * 平方根阻尼避免极端比例失控：1:1→base，16:9→≈1.33×base，9:16→≈0.75×base。
 * 画布上的紧凑排布（宫格切分/分镜组）必须用同一公式算格位，才能与实际渲染宽度严丝合缝。
 */
export function mediaNodeWidth(dims: { w: number; h: number } | null | undefined, base: number): number {
  if (!dims || !dims.w || !dims.h) return base;
  const r = dims.w / dims.h;
  return Math.round(Math.max(230, Math.min(470, base * Math.sqrt(r))));
}
