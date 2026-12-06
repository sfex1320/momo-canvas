/**
 * 资产文件层 — 落盘、缩略图、格式识别
 * 文件存放：AppData/assets/  缩略图：AppData/assets/thumbs/
 * 浏览器预览模式退化为 blob URL（不落盘）
 */
import { convertFileSrc } from "@tauri-apps/api/core";
import type { AssetKind } from "../types";
import { dataUrlToBytes, isTauri, toDataUrl, uid } from "../utils";
import { xfetch } from "./http";
import { isWebCloudApp, nativeWorkbenchQaProfile } from "../../platform/env";
import { readCloudAsset, resolveCloudAssetUrl, uploadCloudAsset } from "../../platform/files";

export const EXT_KIND: Record<string, AssetKind> = {
  png: "image", jpg: "image", jpeg: "image", webp: "image", gif: "image",
  avif: "image", bmp: "image", ico: "image", tif: "image", tiff: "image",
  svg: "vector",
  mp4: "video", webm: "video", mov: "video", mkv: "video", m4v: "video",
  mp3: "audio", wav: "audio", ogg: "audio", flac: "audio", m4a: "audio", aac: "audio",
  pdf: "pdf",
};

export function kindFromExt(ext: string): AssetKind {
  return EXT_KIND[ext.toLowerCase()] ?? "other";
}

export function mimeFromExt(ext: string): string {
  const e = ext.toLowerCase();
  const map: Record<string, string> = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
    gif: "image/gif", avif: "image/avif", bmp: "image/bmp", svg: "image/svg+xml",
    mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime",
    mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", flac: "audio/flac", m4a: "audio/mp4",
    pdf: "application/pdf",
  };
  return map[e] ?? "application/octet-stream";
}

export function extFromMime(mime: string): string {
  const map: Record<string, string> = {
    "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif",
    "image/avif": "avif", "image/bmp": "bmp", "image/svg+xml": "svg",
    "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov",
    "audio/mpeg": "mp3", "audio/wav": "wav", "audio/ogg": "ogg", "audio/flac": "flac",
    "application/pdf": "pdf",
  };
  return map[mime.split(";")[0]] ?? "bin";
}

/** 按文件头魔数识别真实格式 —— 中转站常返回 application/octet-stream，不能只信 mime */
export function sniffExt(bytes: Uint8Array): string | null {
  const at = (i: number, ...sig: number[]) => sig.every((b, k) => bytes[i + k] === b);
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return "png";
  if (at(0, 0xff, 0xd8, 0xff)) return "jpg";
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return "gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "webp"; // RIFF....WEBP
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x41, 0x56, 0x45)) return "wav"; // RIFF....WAVE
  if (at(0, 0x42, 0x4d)) return "bmp";
  if (at(0, 0x25, 0x50, 0x44, 0x46)) return "pdf"; // %PDF
  if (at(4, 0x66, 0x74, 0x79, 0x70)) return "mp4"; // ....ftyp（mp4/mov 家族按 mp4 处理）
  if (at(0, 0x1a, 0x45, 0xdf, 0xa3)) return "webm";
  if (at(0, 0x49, 0x44, 0x33) || at(0, 0xff, 0xfb)) return "mp3";
  if (at(0, 0x4f, 0x67, 0x67, 0x53)) return "ogg";
  if (at(0, 0x66, 0x4c, 0x61, 0x43)) return "flac";
  return null;
}

/* ---------------- 磁盘目录 ---------------- */
let assetsDirCache: string | null = null;

export async function assetsDir(): Promise<string> {
  if (assetsDirCache) return assetsDirCache;
  const { appDataDir, join } = await import("@tauri-apps/api/path");
  const { mkdir, exists } = await import("@tauri-apps/plugin-fs");
  const root = nativeWorkbenchQaProfile ?? await appDataDir();
  const dir = await join(root, "assets");
  const thumbs = await join(dir, "thumbs");
  if (!(await exists(thumbs))) await mkdir(thumbs, { recursive: true });
  assetsDirCache = dir;
  return dir;
}

/** 任意来源 → 字节 + mime（dataURL / blob: / http(s) / 已是字节） */
export async function fetchBytes(src: string,guard?:{maxBytes:number;assertCurrent:()=>void}): Promise<{ bytes: Uint8Array; mime: string }> {
  guard?.assertCurrent();
  if (isWebCloudApp && resolveCloudAssetUrl(src)) {
    const blob = await readCloudAsset(src);
    guard?.assertCurrent();
    if (guard && blob.size > guard.maxBytes) throw Error("云端图片超出读取上限。");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    guard?.assertCurrent();
    return { bytes, mime: blob.type };
  }
  if (src.startsWith("data:")) {
    const mime = src.match(/^data:([^;]+)/)?.[1] ?? "application/octet-stream";
    return { bytes: dataUrlToBytes(src), mime };
  }
  // convertFileSrc() 在 Windows/WebView2 下会生成
  // http://asset.localhost/C%3A%5C...。它是 Tauri 的本地资产协议，不是真实 HTTP
  // 服务；交给 plugin-http 会尝试联网访问 asset.localhost，最终误报“网络/Base URL
  // 错误”。在字节读取入口统一还原绝对路径，直接走 plugin-fs。
  const localPath = isTauri ? localAssetPath(src) : null;
  if (localPath) {
    const { readFile,stat } = await import("@tauri-apps/plugin-fs");guard?.assertCurrent();
    const before=guard?await stat(localPath):undefined;guard?.assertCurrent();if(guard&&(!Number.isSafeInteger(guard.maxBytes)||guard.maxBytes<1||!before?.isFile||before.size<1||before.size>guard.maxBytes))throw Error('本地图片为空或超出有界读取上限');
    const bytes = await readFile(localPath);
    guard?.assertCurrent();if(guard){const after=await stat(localPath);guard.assertCurrent();if(bytes.length!==before!.size||after.size!==before!.size||after.mtime?.getTime()!==before!.mtime?.getTime())throw Error('读取期间本地图片文件已变化');}
    const ext = localPath.split(/[\\/]/).pop()?.split(".").pop() ?? "";
    return { bytes: new Uint8Array(bytes), mime: mimeFromExt(ext) };
  }
  const resp = src.startsWith("blob:") ? await fetch(src) : await xfetch(src);
  if (!resp.ok) throw new Error(`下载资源失败 ${resp.status}`);
  const mime = resp.headers.get("content-type")?.split(";")[0] ?? "application/octet-stream";
  return { bytes: new Uint8Array(await resp.arrayBuffer()), mime };
}

/** Tauri asset/file URL 或 Windows 绝对路径 → 可交给 plugin-fs 的本地路径。 */
export function localAssetPath(src: string): string | null {
  if (/^[a-zA-Z]:[\\/]/.test(src) || /^\\\\/.test(src)) return src;
  try {
    const u = new URL(src);
    const isAsset = u.protocol === "asset:" || u.hostname === "asset.localhost";
    if (!isAsset && u.protocol !== "file:") return null;
    let path = decodeURIComponent(u.pathname);
    // WebView2 给 Windows 盘符路径多加一个 URL 根斜杠：/C:\Users\...
    if (/^\/[a-zA-Z]:[\\/]/.test(path)) path = path.slice(1);
    return path || null;
  } catch {
    return null;
  }
}

export type StoredFile = {
  path: string; // 绝对路径（浏览器模式为 blob URL）
  thumb?: string;
  size: number;
  width?: number;
  height?: number;
};

/** 生成图片缩略图 dataURL（webp, 最长边 360），并带回原始尺寸；
 *  导出供 Eagle 桥等外部落盘文件的场景复用 */
export function makeImageThumb(blobUrl: string): Promise<{ thumb: string; width: number; height: number } | null> {
  return new Promise((res) => {
    const img = new Image();
    const timer = setTimeout(() => res(null), 8000);
    img.onload = () => {
      clearTimeout(timer);
      try {
        const scale = Math.min(1, 360 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.naturalWidth * scale));
        c.height = Math.max(1, Math.round(img.naturalHeight * scale));
        c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
        res({ thumb: c.toDataURL("image/webp", 0.8), width: img.naturalWidth, height: img.naturalHeight });
      } catch {
        res(null);
      }
    };
    img.onerror = () => {
      clearTimeout(timer);
      res(null);
    };
    img.src = blobUrl;
  });
}

/** 抓取视频首帧缩略图；导出供 Eagle 桥等外部落盘文件的场景复用 */
export function makeVideoThumb(url: string): Promise<{ thumb: string; width: number; height: number } | null> {
  return new Promise((res) => {
    const v = document.createElement("video");
    const timer = setTimeout(() => res(null), 10000);
    v.muted = true;
    v.preload = "auto";
    v.onloadeddata = () => {
      v.currentTime = Math.min(0.3, (v.duration || 1) / 3);
    };
    v.onseeked = () => {
      clearTimeout(timer);
      try {
        const scale = Math.min(1, 360 / Math.max(v.videoWidth, v.videoHeight));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(v.videoWidth * scale));
        c.height = Math.max(1, Math.round(v.videoHeight * scale));
        c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
        res({ thumb: c.toDataURL("image/webp", 0.8), width: v.videoWidth, height: v.videoHeight });
      } catch {
        res(null);
      }
      v.src = "";
    };
    v.onerror = () => {
      clearTimeout(timer);
      res(null);
    };
    v.src = url;
  });
}

export type ControlledImageFile = { boardId:string; sha256:string; assertCurrent:()=>void };
/** 同板同原始字节的稳定收录身份；不依赖易变化的消息或进程ID。 */
export async function controlledImageAssetId(boardId:string,sha256:string):Promise<string>{
  if(!/^[A-Za-z0-9_-]{1,128}$/u.test(boardId)||!/^[a-f0-9]{64}$/u.test(sha256))throw Error('本地图片收录身份无效');
  const boardHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(boardId))),v=>v.toString(16).padStart(2,'0')).join('').slice(0,32);return `userref_${boardHash}_${sha256}`;
}
/** 原静态登记沿稳定请求ID复用同一文件；原userref仍按同板+SHA，不改普通随机写入。 */
export type RegisteredCanvasImageFile={assetId:string;assertCurrent:()=>void};
/** 把字节写入资产目录并生成缩略图；受控图片独占稳定文件，不改普通随机写入。 */
export async function storeAssetFile(bytes: Uint8Array, ext: string, kind: AssetKind, controlled?:ControlledImageFile|RegisteredCanvasImageFile): Promise<StoredFile> {
  if(controlled){
    const assertCurrent=controlled.assertCurrent,identity='assetId' in controlled?{assetId:controlled.assetId}:{boardId:controlled.boardId,sha256:controlled.sha256},snapshot=new Uint8Array(bytes),check=()=>assertCurrent();check();
    const registration='assetId' in identity;
    const supportedKind = kind === 'image' || (registration && kind === 'vector' && ext === 'svg');
    if(!isTauri||!supportedKind||!snapshot.length||snapshot.length>128*1024*1024)throw Error('受控图片的环境、类型或字节上限无效');
    if(registration?(!/^canvasreg_[a-f0-9]{32}_[a-f0-9]{32}$/u.test(identity.assetId!)||!['png','jpg','jpeg','webp','gif','avif','bmp','svg','ico','tif','tiff'].includes(ext)):(!['png','jpg','webp'].includes(ext)||sniffExt(snapshot)!==ext))throw Error('受控图片的稳定身份或格式无效');
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',snapshot.buffer)),v=>v.toString(16).padStart(2,'0')).join('');check();if(!registration&&digest!==identity.sha256)throw Error('本轮图片真实字节已变化，未保存');
    const key=registration?identity.assetId!:await controlledImageAssetId(identity.boardId!,identity.sha256!);check();const fs=await import('@tauri-apps/plugin-fs');check();const{join}=await import('@tauri-apps/api/path');check();const dir=await assetsDir();check();const target=await join(dir,`${key}.${ext}`);check();
    const blobUrl=URL.createObjectURL(new Blob([snapshot.buffer],{type:mimeFromExt(ext)}));
    try{
      const meta=await makeImageThumb(blobUrl);check();const decoded=meta&&Number.isSafeInteger(meta.width)&&Number.isSafeInteger(meta.height)&&meta.width>0&&meta.height>0?meta:null;if(!registration&&!decoded)throw Error('本轮图片无法完整解码，未保存');
      const verify=async()=>{check();const before=await fs.stat(target);check();if(!before.isFile||before.size!==snapshot.length)throw Error('原稳定图片为空、半写或字节冲突，保留原文件待核对');const actual=await fs.readFile(target);check();const after=await fs.stat(target);check();if(actual.length!==snapshot.length||!actual.every((b,i)=>b===snapshot[i])||after.size!==before.size||after.mtime?.getTime()!==before.mtime?.getTime())throw Error('原稳定图片字节冲突或读取期间变化，未覆盖原文件');};
      const verifyClaim=async()=>{if(!registration)return;check();const entries=await fs.readDir(dir);check();const claims=entries.filter(e=>e.name.toLowerCase().startsWith(key.toLowerCase()+'.'));if(claims.length>1||claims.some(e=>e.name.toLowerCase()!==(key+'.'+ext).toLowerCase()||!e.isFile))throw Error('原登记请求已有不同格式或冲突文件，保留原文件待核对');};
      await verifyClaim();const exists=await fs.exists(target);check();if(!exists){try{check();await fs.writeFile(target,snapshot,{createNew:true});check();}catch(error){check();const found=await fs.exists(target);check();if(!found)throw error;}}
      await verifyClaim();await verify();check();
      // 原图是持久来源；静态登记允许原缩略失败语义，不再随机落第二份缩略文件。
      return{path:target,size:snapshot.length,width:decoded?.width,height:decoded?.height};
    }finally{URL.revokeObjectURL(blobUrl);}
  }
  const mime = mimeFromExt(ext);
  const blob = new Blob([new Uint8Array(bytes)], { type: mime });
  const blobUrl = URL.createObjectURL(blob);

  if (isWebCloudApp) {
    try {
      const path = await uploadCloudAsset(blob, `asset.${ext}`);
      const meta = kind === "video" ? await makeVideoThumb(blobUrl)
        : kind === "image" || kind === "vector" ? await makeImageThumb(blobUrl) : null;
      return { path, thumb: meta?.thumb, size: bytes.length, width: meta?.width, height: meta?.height };
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
  }

  if (!isTauri) {
    const persistPreview = import.meta.env?.VITE_MOMO_WORKBENCH === "1" && import.meta.env.DEV;
    try {
      // SVG（vector）同样走 <img>+canvas 栅格化缩略图。
      const meta = kind === "image" || kind === "vector" ? await makeImageThumb(blobUrl)
        : kind === "video" ? await makeVideoThumb(blobUrl) : null;
      const path = persistPreview ? await toDataUrl(blobUrl) : blobUrl;
      return { path, thumb: meta?.thumb, size: bytes.length, width: meta?.width, height: meta?.height };
    } finally {
      if (persistPreview) URL.revokeObjectURL(blobUrl);
    }
  }

  const { writeFile } = await import("@tauri-apps/plugin-fs");
  const { join } = await import("@tauri-apps/api/path");
  const dir = await assetsDir();
  const name = `${Date.now()}_${uid(6)}.${ext}`;
  const path = await join(dir, name);
  await writeFile(path, bytes);

  let thumbPath: string | undefined;
  let width: number | undefined;
  let height: number | undefined;
  try {
    let meta: { thumb: string; width: number; height: number } | null = null;
    if (kind === "image" || kind === "vector") meta = await makeImageThumb(blobUrl);
    if (kind === "video") meta = await makeVideoThumb(blobUrl);
    if (meta) {
      width = meta.width;
      height = meta.height;
      thumbPath = await join(dir, "thumbs", `${name}.webp`);
      await writeFile(thumbPath, dataUrlToBytes(meta.thumb));
    }
  } catch (e) {
    console.warn("[assets] thumb failed", e);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
  return { path, thumb: thumbPath, size: bytes.length, width, height };
}

export async function deleteAssetFile(path: string, thumb?: string) {
  if (!isTauri) {
    if (path.startsWith("blob:")) URL.revokeObjectURL(path);
    return;
  }
  const { remove, exists } = await import("@tauri-apps/plugin-fs");
  try {
    if (await exists(path)) await remove(path);
    if (thumb && (await exists(thumb))) await remove(thumb);
  } catch (e) {
    console.warn("[assets] delete failed", e);
  }
}

/** 本地路径 → 可在 webview 中加载的 URL（asset: 协议） */
export function assetUrl(path: string): string {
  if (isWebCloudApp) return resolveCloudAssetUrl(path) ?? path;
  if (!isTauri || path.startsWith("blob:") || path.startsWith("data:") || path.startsWith("http")) return path;
  return convertFileSrc(path);
}

/** 资产文件 → dataURL（拖入画布建图片节点用；节点 src 全程按 dataURL 约定） */
export async function assetToDataUrl(path: string, mime?: string): Promise<string> {
  if (path.startsWith("data:")) return path;
  const blob = await assetToBlob(path, mime);
  return await new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = () => rej(new Error("读取资产文件失败"));
    r.readAsDataURL(blob);
  });
}

/** 资产文件 → Blob（asset:// 协议在 WebView2 里不支持视频流式播放的 Range 请求，播放一律转 blob URL） */
export async function assetToBlob(path: string, mime?: string): Promise<Blob> {
  if (isWebCloudApp && resolveCloudAssetUrl(path)) return readCloudAsset(path);
  if (isTauri && !path.startsWith("blob:") && !path.startsWith("http") && !path.startsWith("data:")) {
    const { readFile } = await import("@tauri-apps/plugin-fs");
    const bytes = await readFile(path);
    return new Blob([new Uint8Array(bytes)], { type: mime ?? mimeFromExt(path.split(".").pop() ?? "") });
  }
  return await (await fetch(path)).blob();
}

/** 资产文件 → blob URL（视频/音频预览与播放专用；组件卸载时自行 revokeObjectURL） */
const blobUrlCache = new Map<string, string>();
export async function assetToBlobUrl(path: string, mime?: string): Promise<string> {
  if (isWebCloudApp) {
    const url = resolveCloudAssetUrl(path);
    if (url) return url;
  }
  if (path.startsWith("blob:")) return path;
  const hit = blobUrlCache.get(path);
  if (hit) return hit;
  const url = URL.createObjectURL(await assetToBlob(path, mime));
  blobUrlCache.set(path, url);
  return url;
}
