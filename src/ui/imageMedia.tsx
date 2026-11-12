/** 媒体标识只看 MIME，不把文件名后缀当作内容格式。SVG 始终由 img 显示。 */
import { useEffect, useState } from 'react';
import { assetUrl, fetchBytes } from '../core/services/assetFiles';
import { useAssets } from '../core/stores/assetStore';

export type ImageMediaKind = 'gif' | 'svg' | undefined;
export function imageMediaKind(src: string, mime?: string): ImageMediaKind {
  const type = (/^data:([^;,]+)/i.exec(src)?.[1] ?? mime ?? '').split(';')[0].trim().toLowerCase();
  return type === 'image/gif' ? 'gif' : type === 'image/svg+xml' ? 'svg' : undefined;
}

/** 按 GIF 块结构数帧；压缩像素或注释内偶然出现的图像分隔字节不能算作新帧。 */
export function countGifFrames(bytes: Uint8Array): number | undefined {
  if (bytes.length < 13 || String.fromCharCode(...bytes.subarray(0, 6)) !== 'GIF89a' && String.fromCharCode(...bytes.subarray(0, 6)) !== 'GIF87a') return;
  let at = 13 + (bytes[10] & 0x80 ? 3 * (1 << ((bytes[10] & 7) + 1)) : 0), frames = 0;
  const blocks = () => {
    while (at < bytes.length) { const size = bytes[at++]; if (!size) return true; at += size; if (at > bytes.length) return false; }
    return false;
  };
  while (at < bytes.length) {
    const marker = bytes[at++];
    if (marker === 0x3b) return frames || undefined;
    if (marker === 0x21) { at++; if (!blocks()) return; }
    else if (marker === 0x2c) {
      if (at + 9 > bytes.length) return;
      const packed = bytes[at + 8]; at += 9 + (packed & 0x80 ? 3 * (1 << ((packed & 7) + 1)) : 0);
      at++; if (!blocks()) return; frames++;
    } else return;
  }
}

const counts = new Map<string, number | undefined>();
const pending = new Map<string, Promise<number | undefined>>();
function gifFrames(src: string): Promise<number | undefined> {
  if (counts.has(src)) return Promise.resolve(counts.get(src));
  const prior = pending.get(src); if (prior) return prior;
  const read = fetchBytes(src).then(({ bytes }) => countGifFrames(bytes)).catch(() => undefined).then(count => {
    if (counts.size >= 400) counts.delete(counts.keys().next().value!);
    counts.set(src, count); pending.delete(src); return count;
  });
  pending.set(src, read); return read;
}

export function useImageMedia(src: string, mime?: string) {
  const needsMime = !mime && !src.startsWith('data:');
  const assets = useAssets(s => needsMime && s.loaded ? s.items : undefined);
  const registered = assets?.find(a => !a.deletedAt && (a.kind === 'image' || a.kind === 'vector') && (a.path === src || assetUrl(a.path) === src));
  const kind = imageMediaKind(src, mime ?? registered?.mime);
  const [state, setState] = useState<{ src: string; count?: number }>(() => ({ src, count: counts.get(src) }));
  useEffect(() => {
    if (kind !== 'gif') return;
    let current = true;
    void gifFrames(src).then(count => { if (current) setState({ src, count }); });
    return () => { current = false; };
  }, [src, kind]);
  const count = state.src === src ? state.count : counts.get(src);
  const label = kind === 'gif' ? count ? `GIF · ${count} 帧` : 'GIF' : kind === 'svg' ? 'SVG' : undefined;
  const title = kind === 'svg' ? '矢量图（模型生成）' : kind === 'gif' ? count ? `动图 GIF · ${count} 帧，悬停播放` : '动图 GIF，悬停播放' : undefined;
  return { kind, label, title };
}

export function ImageMediaBadge({ label, title }: { label?: string; title?: string }) {
  return label ? <span className="image-media-badge" title={title}>{label}</span> : null;
}

/** GIF/SVG 另存为保留原始格式，其余格式继续沿用原有命名。 */
export function mediaDownloadName(name: string, src: string, mime: string) {
  const kind = imageMediaKind(src, mime);
  return kind ? `${name.replace(/\.(?:png|jpe?g|webp|gif|svg)$/i, '')}.${kind}` : name;
}
