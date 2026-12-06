import type { ImageUploadCfg } from './types';
import { dataUrlToBlob } from './utils';
import {sniffImageMime,sniffImageBytes} from './services/imageResult';
import {rasterizeImageBytes,blobDataUrl} from './imagePixels';

/** 所有协议共用参考副本入口；静态格式原样保留，GIF/SVG 无论是否压缩都转 PNG。 */
export async function prepareImageReference(src:string,cfg?:ImageUploadCfg,signal?:AbortSignal,onProgress?:(stage:string)=>void):Promise<string> {
  return (await prepareReference(src,cfg,signal,onProgress)).src;
}
async function prepareReference(src:string,cfg?:ImageUploadCfg,signal?:AbortSignal,onProgress?:(stage:string)=>void):Promise<{src:string;originalSize?:{w:number;h:number}}> {
  signal?.throwIfAborted();
  const data=/^data:/i.test(src);
  const original=data?undefined:await (await import('./services/assetFiles')).fetchBytes(src);
  const detected = original ? sniffImageBytes(original.bytes) : sniffImageMime(src);
  const kind = detected ?? (original ? original.mime : src.match(/^data:([^;,]+)/i)?.[1]);
  if (kind !== 'image/gif' && kind !== 'image/svg+xml') {
    if (!kind?.startsWith('image/')) throw Error('参考图未返回可识别的图片内容');
    if (original) {
      signal?.throwIfAborted();
      if (!original.bytes.length) throw Error('参考图为空，请重新选择图片');
      // 上传和视觉协议都要求内嵌的图片内容。资产地址只供本机显示。
      const inline = await blobDataUrl(new Blob([new Uint8Array(original.bytes)], { type: kind }));
      // 无已知文件头时验证实际内容，避免把伪装成图片的登录页或错误页交给模型。
      if (!detected) await decode(inline, signal);
      return { src: inline };
    }
    const comma = src.indexOf(',');
    if (comma < 0 || comma === src.length - 1) throw Error('参考图为空，请重新选择图片');
    if (/;base64$/i.test(src.slice(0, comma))) {
      return { src: src.replace(/^data:[^;,]+/i, 'data:' + kind) };
    }
    const blob = await (await fetch(src)).blob();
    return { src: await blobDataUrl(blob.slice(0, blob.size, kind)) };
  }
  const bytes=original?.bytes??new Uint8Array(await (/;base64,/i.test(src)?dataUrlToBlob(src):await (await fetch(src)).blob()).arrayBuffer()),result=await rasterizeImageBytes(bytes,kind,{signal,maxEdge:cfg?.maxEdge,maxMP:cfg?.maxMP});
  if(result.converted)onProgress?.(result.converted);
  return {src:await blobDataUrl(new Blob([new Uint8Array(result.bytes)],{type:result.mime})),originalSize:result.originalSize};
}

function decode(src: string, signal?: AbortSignal): Promise<HTMLImageElement> {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const img = new Image();
    const done = () => { signal?.removeEventListener('abort', abort); img.onload = null; img.onerror = null; };
    const abort = () => { done(); img.src = ''; reject(new DOMException('已取消', 'AbortError')); };
    img.onload = () => { done(); resolve(img); };
    img.onerror = () => { done(); reject(new Error('上传压缩失败：无法读取参考图')); };
    signal?.addEventListener('abort', abort, { once: true });
    img.src = src;
  });
}

export function uploadDimensions(w: number, h: number, cfg: ImageUploadCfg) {
  const scale = Math.min(1, cfg.maxEdge > 0 ? cfg.maxEdge / Math.max(w, h) : 1,
    cfg.maxMP > 0 ? Math.sqrt(cfg.maxMP * 1_000_000 / (w * h)) : 1);
  return { w: Math.max(1, Math.floor(w * scale)), h: Math.max(1, Math.floor(h * scale)) };
}

const byteSize = (src: string) => dataUrlToBlob(src).size;

/** 仅压缩上传副本。首图和蒙版共用像素坐标，不能分别缩放。 */
export async function prepareImageUpload(
  refs: string[], mask: string | undefined, cfg: ImageUploadCfg,
  signal?: AbortSignal, onProgress?: (stage: string) => void,
): Promise<{ refImages: string[]; mask?: string }> {
  const prepared:Array<{src:string;originalSize?:{w:number;h:number}}>=[];
  // 逐张释放栅格画布，避免多张大 SVG 同时解码占满内存。
  for(const src of refs)prepared.push(await prepareReference(src,cfg,signal,onProgress));refs=prepared.map(item=>item.src);
  if(mask){
    const preparedMask = await prepareReference(mask,cfg,signal);
    mask = preparedMask.src;
    // 首图转换时可能触及上传尺寸上限；标注/蒙版必须跟它一起缩放。
    if (prepared[0]?.originalSize) {
      const source = prepared[0].originalSize;
      const [overlay,target] = await Promise.all([decode(mask,signal), decode(refs[0],signal)]);
      const overlaySource = preparedMask.originalSize ?? { w: overlay.naturalWidth, h: overlay.naturalHeight };
      if(source.w!==overlaySource.w||source.h!==overlaySource.h)throw Error('上传压缩失败：原图与蒙版尺寸不一致，请重新生成蒙版');
      if(overlay.naturalWidth!==target.naturalWidth||overlay.naturalHeight!==target.naturalHeight){
        const canvas=document.createElement('canvas');canvas.width=target.naturalWidth;canvas.height=target.naturalHeight;
        try{const ctx=canvas.getContext('2d');if(!ctx)throw Error('上传压缩失败：无法创建蒙版画布');ctx.imageSmoothingEnabled=false;ctx.drawImage(overlay,0,0,canvas.width,canvas.height);mask=canvas.toDataURL('image/png');}finally{canvas.width=canvas.height=1;}
      }
    }
  }
  if (!cfg.enabled || !(cfg.maxMB > 0 || cfg.maxEdge > 0 || cfg.maxMP > 0)) return { refImages: refs, mask };
  if (mask && !refs.length) throw new Error('上传压缩失败：蒙版缺少对应原图');
  const maxBytes = cfg.maxMB > 0 ? cfg.maxMB * 1024 * 1024 : Infinity;
  const result: string[] = [];
  let resultMask = mask;
  for (let index = 0; index < refs.length; index++) {
    signal?.throwIfAborted();
    onProgress?.(`正在准备上传图片 ${index + 1}/${refs.length}`);
    const src = refs[index];
    const img = await decode(src, signal);
    const pairedMask = index === 0 && mask ? await decode(mask, signal) : undefined;
    if (pairedMask && (pairedMask.naturalWidth !== img.naturalWidth || pairedMask.naturalHeight !== img.naturalHeight))
      throw new Error('上传压缩失败：原图与蒙版尺寸不一致，请重新生成蒙版');
    let { w, h } = uploadDimensions(img.naturalWidth, img.naturalHeight, cfg);
    if (cfg.maxMP > 0 && w * h > cfg.maxMP * 1_000_000)
      throw new Error('总像素上限过小，无法容纳一个像素，请提高百万像素上限');
    if (w === img.naturalWidth && h === img.naturalHeight && byteSize(src) <= maxBytes && (!pairedMask || byteSize(mask!) <= maxBytes)) {
      result.push(src); continue;
    }
    // 绘画参考输入只压缩常用位图格式，其他格式交由用户显式转换。
    if (!/^data:image\/(png|jpeg|webp);/i.test(src)) throw new Error('上传压缩仅支持静态 PNG、JPEG、WebP，请先转换图片格式');
    const canvas = document.createElement('canvas');
    const maskCanvas = pairedMask ? document.createElement('canvas') : undefined;
    let output = '', maskOutput: string | undefined;
    try {
      for (let attempt = 0; attempt < 50; attempt++) {
        signal?.throwIfAborted();
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('上传压缩失败：无法创建图像画布');
        ctx.drawImage(img, 0, 0, w, h);
        const pixels = ctx.getImageData(0, 0, w, h).data;
        let alpha = false;
        for (let p = 3; p < pixels.length; p += 4) if (pixels[p] < 255) { alpha = true; break; }
        // 蒙版编辑的首图始终用 PNG，避免像素与蒙版之间引入 JPEG 边缘噪声。
        const png = alpha || !!pairedMask || !!prepared[index].originalSize;
        output = canvas.toDataURL(png ? 'image/png' : 'image/jpeg', 0.92);
        if (!png && byteSize(output) > maxBytes) {
          for (const quality of [0.82, 0.7, 0.58]) {
            output = canvas.toDataURL('image/jpeg', quality);
            if (byteSize(output) <= maxBytes) break;
          }
        }
        if (pairedMask && maskCanvas) {
          maskCanvas.width = w; maskCanvas.height = h;
          const maskCtx = maskCanvas.getContext('2d');
          if (!maskCtx) throw new Error('上传压缩失败：无法创建蒙版画布');
          maskCtx.imageSmoothingEnabled = false;
          maskCtx.drawImage(pairedMask, 0, 0, w, h);
          maskOutput = maskCanvas.toDataURL('image/png');
        }
        const bytes = Math.max(byteSize(output), maskOutput ? byteSize(maskOutput) : 0);
        if (bytes <= maxBytes) break;
        if ((w === 1 && h === 1) || attempt === 49) throw new Error('图片体积上限过小，无法保留有效图片，请提高每张 MB 上限');
        const scale = Math.min(0.85, Math.sqrt(maxBytes / bytes) * 0.9);
        // 从原始宽高重算，避免多次取整改变宽高比。
        const nextScale = Math.min(w / img.naturalWidth, h / img.naturalHeight) * scale;
        w = Math.max(1, Math.floor(img.naturalWidth * nextScale));
        h = Math.max(1, Math.floor(img.naturalHeight * nextScale));
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      signal?.throwIfAborted();
      result.push(output);
      if (maskOutput) resultMask = maskOutput;
    } finally { canvas.width = canvas.height = 0; if (maskCanvas) maskCanvas.width = maskCanvas.height = 0; }
  }
  return { refImages: result, mask: resultMask };
}
