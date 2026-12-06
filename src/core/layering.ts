/**
 * 分层导出（PSD / Photoshop 分层 TIFF / 单层透明 PNG）与本地背景遮挡补全。
 * 3.6 元素工坊重构：伪分割蒙版管线已删 —— 元素识别与拆解编排见 elementSplit.ts，
 * 抠图走 maskCanvas.chromaKey（色键）；本文件只保留「导出」与「背景补全」两件事，
 * 导出吃图层数组（元素工坊拆解到画布后，从图层组成员按 y 序读取）。
 */
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { writeFile, remove } from "@tauri-apps/plugin-fs";
import { join } from "@tauri-apps/api/path";
import { assetsDir } from "./services/assetFiles";
import { loadImg } from "./maskCanvas";
import { dataUrlToBytes, isTauri, uid } from "./utils";
import { layerRect } from "./layerGeometry";
import { extractPsdLayerInfo } from "./psdLayerInfo";

/** 待导出图层：box 为原图归一化位置，输出尺寸与源图层像素尺寸独立。 */
export type ExportLayer = { name: string; src: string; box?: [number, number, number, number]; hidden?: boolean; posterText?: import('./types').PosterText; textFauxBold?: boolean; textStroke?: { color: string; width: number }; group?: {id:string;name:string;hidden?:boolean} };

function makeCanvas(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("无法创建分层画布");
  return { canvas, ctx };
}

/**
 * 背景遮挡补全（本地 BFS 边界扩散）：把各元素 bbox（膨胀 1.5% 容差）视为遮挡区，
 * 从遮挡区边界取色向内扩散填充；未遮挡像素保持原图。纯色/渐变海报背景效果良好，
 * 复杂纹理建议改用重绘档生成背景。全分辨率单趟，调用前让出一帧给渲染。
 */
export async function completeBackgroundToDataUrl(src: string, boxes: Array<[number, number, number, number]>): Promise<string> {
  const image = await loadImg(src);
  const W = image.naturalWidth;
  const H = image.naturalHeight;
  const { ctx: workCtx } = makeCanvas(W, H);
  workCtx.drawImage(image, 0, 0);
  const work = workCtx.getImageData(0, 0, W, H);
  const pixels = work.data;

  // 遮挡蒙版：元素 bbox 各向外膨胀 1.5%（视觉模型的框普遍贴边，略扩防止残留元素边缘）
  const { ctx: maskCtx } = makeCanvas(W, H);
  maskCtx.fillStyle = "#fff";
  for (const [bx, by, bw, bh] of boxes) {
    const pad = 0.015;
    const x0 = Math.max(0, Math.floor((bx - bw * pad) * W));
    const y0 = Math.max(0, Math.floor((by - bh * pad) * H));
    const x1 = Math.min(W, Math.ceil((bx + bw * (1 + pad)) * W));
    const y1 = Math.min(H, Math.ceil((by + bh * (1 + pad)) * H));
    maskCtx.fillRect(x0, y0, x1 - x0, y1 - y0);
  }
  const maskData = maskCtx.getImageData(0, 0, W, H).data;

  const size = W * H;
  const union = new Uint8Array(size);
  for (let i = 0; i < size; i++) if (maskData[i * 4 + 3] > 52) union[i] = 1;
  const queue = new Int32Array(union.reduce((n, v) => n + (v ? 1 : 0), 0));
  const queued = new Uint8Array(size);
  let head = 0;
  let tail = 0;
  const offsets = [-1, 1, -W, W];
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (!union[i]) continue;
      for (const d of offsets) {
        if (!union[i + d]) {
          const a = i * 4;
          const b = (i + d) * 4;
          pixels[a] = pixels[b];
          pixels[a + 1] = pixels[b + 1];
          pixels[a + 2] = pixels[b + 2];
          pixels[a + 3] = 255;
          queued[i] = 1;
          queue[tail++] = i;
          break;
        }
      }
    }
  }
  while (head < tail) {
    const i = queue[head++];
    const x = i % W;
    const y = Math.floor(i / W);
    for (const d of offsets) {
      const j = i + d;
      if (j < 0 || j >= size || queued[j] || !union[j]) continue;
      const jx = j % W;
      const jy = Math.floor(j / W);
      if (Math.abs(jx - x) + Math.abs(jy - y) !== 1) continue;
      const a = j * 4;
      const b = i * 4;
      pixels[a] = pixels[b];
      pixels[a + 1] = pixels[b + 1];
      pixels[a + 2] = pixels[b + 2];
      pixels[a + 3] = 255;
      queued[j] = 1;
      queue[tail++] = j;
    }
  }
  workCtx.putImageData(work, 0, 0);
  return workCtx.canvas.toDataURL("image/png");
}

async function canvasFrom(src: string) {
  const image = await loadImg(src);
  const { canvas, ctx } = makeCanvas(image.naturalWidth, image.naturalHeight);
  ctx.drawImage(image, 0, 0);
  return canvas;
}

function triggerDownload(bytes: Uint8Array, name: string, mime: string) {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 预览与 PSD 共用定位和缩放后的图层画布。 */
export async function positionedLayer(layer: ExportLayer, width: number, height: number) {
  const source = await loadImg(layer.src);
  const rect = layer.box ? layerRect(layer.box, width, height) : { left: 0, top: 0, width: source.naturalWidth, height: source.naturalHeight };
  const { canvas, ctx } = makeCanvas(rect.width, rect.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return { name: layer.name, canvas, left: rect.left, top: rect.top, hidden: !!layer.hidden };
}

export async function composePositionedLayers(layers: ExportLayer[], width: number, height: number) {
  const { canvas, ctx } = makeCanvas(width, height);
  // 顺序加载，避免多张大图同时解码造成内存峰值。
  for (const layer of layers) {
    if (layer.hidden || layer.group?.hidden) continue;
    const placed = await positionedLayer(layer, width, height);
    ctx.drawImage(placed.canvas, placed.left, placed.top);
  }
  return canvas.toDataURL("image/png");
}

export async function layeredPsdBytes(opts: { width: number; height: number; composite: string; layers: ExportLayer[]; posterJob?: import('./types').PosterJob; posterRenderer?: import('./poster/export').PosterRenderer }, dpi = 300) {
  if (opts.posterJob) {
    const { buildPosterPsd } = await import('./poster/export');
    return buildPosterPsd(opts.posterJob, opts.composite, dpi, opts.posterRenderer);
  }
  if (!opts.layers.length) throw new Error("至少保留一个图层");
  const { writePsd } = await import("ag-psd");
  const composite = await canvasFrom(opts.composite);
  const children: import('ag-psd').Layer[] = [];
  const groups = new Map<string,import('ag-psd').Layer>();
  for (const layer of opts.layers) {
    const placed = await positionedLayer(layer, opts.width, opts.height);
    let child: import('ag-psd').Layer = placed;
    if (layer.posterText?.mode === 'editable') {
      const {textData} = await import('./poster/export');
      child = {...placed, text: textData(layer.posterText)};
      if (layer.textFauxBold !== undefined) child.text!.style = { ...child.text!.style, fauxBold: layer.textFauxBold };
      if (layer.textStroke) {
        const rgb = parseInt(layer.textStroke.color.slice(1), 16);
        child.effects = { stroke: [{ enabled: true, present: true, showInDialog: true, position: 'center', fillType: 'color', blendMode: 'normal', opacity: 1,
          size: { units: 'Pixels', value: layer.textStroke.width }, color: { r: rgb >> 16, g: (rgb >> 8) & 255, b: rgb & 255 } }] };
      }
    }
    if(layer.group){
      let group=groups.get(layer.group.id);
      if(!group){group={name:layer.group.name,opened:true,hidden:!!layer.group.hidden,children:[]};groups.set(layer.group.id,group);children.push(group);}
      group.children!.push(child);
    }else children.push(child);
  }
  // ag-psd 的数组与输入均为底→顶；反转会在 Photoshop 重绘时让背景遮住前景。
  return new Uint8Array(writePsd({
    width: opts.width, height: opts.height, canvas: composite, children,
    imageResources: { resolutionInfo: { horizontalResolution: dpi, horizontalResolutionUnit: "PPI", widthUnit: "Inches", verticalResolution: dpi, verticalResolutionUnit: "PPI", heightUnit: "Inches" } },
  }, { generateThumbnail: true, noBackground: true }));
}

/** 导出分层 PSD：composite 为合成预览底图（可用 stitchCanvas.stackLayers 的结果）；layers 序 = 底→顶 */
export async function exportLayeredPsd(
  opts: { width: number; height: number; composite: string; layers: ExportLayer[]; saveDirectory?: string; posterJob?:import('./types').PosterJob; posterRenderer?:import('./poster/export').PosterRenderer },
  dpi = 300,
): Promise<string> {
  const bytes = await layeredPsdBytes(opts, dpi);
  const fileName = `MOMO分层_${Date.now()}.psd`;
  if (!isTauri) {
    triggerDownload(bytes, fileName, "image/vnd.adobe.photoshop");
    return fileName;
  }
  const defaultPath = opts.saveDirectory ? await (await import("@tauri-apps/api/path")).join(opts.saveDirectory, fileName) : fileName;
  const path = await save({ defaultPath, filters: [{ name: "Photoshop 分层文件", extensions: ["psd"] }] });
  if (!path) throw new Error("已取消导出");
  await writeFile(path, bytes);
  return path;
}

/** 导出Photoshop分层TIFF：原样复用PSD图层段，包括隐藏参考及原生文字。 */
export async function exportPhotoshopTiff(opts: Parameters<typeof exportLayeredPsd>[0], dpi = 300): Promise<string> {
  if (!isTauri) throw new Error("Photoshop 分层 TIFF 仅桌面版支持");
  const composite = await canvasFrom(opts.composite);
  if (composite.width !== opts.width || composite.height !== opts.height) throw new Error("分层 TIFF 合成图尺寸与输出尺寸不一致");
  const bytes = await layeredPsdBytes(opts, dpi);
  const { layerInfo } = extractPsdLayerInfo(bytes);
  const png = dataUrlToBytes(composite.toDataURL('image/png'));
  const outPath = await save({ defaultPath: `MOMO分层_${Date.now()}.tif`, filters: [{ name: "Photoshop 分层 TIFF", extensions: ["tif"] }] });
  if (!outPath) throw new Error("已取消导出");
  const dir = await assetsDir(), token = uid();
  const pngPath = await join(dir, `.momo_export_${token}_png.bin`);
  const layerInfoPath = await join(dir, `.momo_export_${token}_layr.bin`);
  try {
    await writeFile(pngPath, png);
    await writeFile(layerInfoPath, layerInfo);
    await invoke("layer_export_photoshop_tiff", { pngPath, layerInfoPath, outPath, dpi });
    return outPath;
  } finally {
    // 包含写入中途失败的文件；清理失败不覆盖导出错误。
    await Promise.all([pngPath, layerInfoPath].map(path => remove(path).catch(() => {})));
  }
}

/** 导出单个透明 PNG 图层 */
export async function exportLayerPng(src: string, name: string): Promise<string> {
  const bytes = dataUrlToBytes(src);
  const safe = name.replace(/[<>:"/\\|?*]+/g, "_").slice(0, 48) || "图层";
  const fileName = `${safe}_${Date.now()}.png`;
  if (!isTauri) {
    triggerDownload(bytes, fileName, "image/png");
    return fileName;
  }
  const path = await save({ defaultPath: fileName, filters: [{ name: "透明 PNG 图层", extensions: ["png"] }] });
  if (!path) throw new Error("已取消导出");
  await writeFile(path, bytes);
  return path;
}
