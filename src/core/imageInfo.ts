/**
 * 图片尺寸信息 — 读取 dataURL/URL 的像素宽高（带缓存）
 * 供分辨率角标、尺寸调整节点、生图 auto 尺寸推导共用。
 * 说明：img 的 load 事件只需解析文件头即可拿到 naturalWidth，不会触发整图光栅化，开销很小。
 */
import { useEffect, useState } from "react";
import {imageResultDimensions,sniffImageMime} from './services/imageResult';

export type ImgDims = { w: number; h: number };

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
