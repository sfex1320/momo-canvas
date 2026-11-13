/**
 * 蒙版/画布像素工具 — 局部重绘、扩图、聚焦裁剪共用（纯本地 canvas 操作）
 *
 * 蒙版统一约定：与原图同尺寸的 PNG dataURL，标注处为不透明白色，其余全透明。
 * 由它派生两种模型输入：
 *  - OpenAI images/edits 的 mask：标注处透明（= 允许重绘），其余不透明
 *  - 指令式降级（Banana/通用）：原图 + 红色高亮标注图，让模型「只改红色区域」
 */

import {loadImage as loadImg} from './imagePixels';
export {loadImg};

function canvasOf(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("无法创建画布上下文");
  return [c, ctx];
}

/** 蒙版 → OpenAI images/edits 的 mask（标注处透明 = 允许重绘，其余不透明黑） */
export async function maskToOpenAiMask(maskPng: string, w: number, h: number): Promise<string> {
  const mask = await loadImg(maskPng);
  const [c, ctx] = canvasOf(w, h);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.globalCompositeOperation = "destination-out";
  ctx.drawImage(mask, 0, 0, c.width, c.height);
  return c.toDataURL("image/png");
}

/** 蒙版 → 不透明红色外轮廓，内部透明，让被圈出的目标保持可见。 */
export async function maskToMarkup(maskPng: string, w: number, h: number): Promise<string> {
  const mask = await loadImg(maskPng);
  const [c, ctx] = canvasOf(w, h);
  ctx.drawImage(mask, 0, 0, c.width, c.height);
  const { width, height } = c, count = width * height;
  const pixels = ctx.getImageData(0, 0, width, height);
  const painted = new Uint8Array(count), outside = new Uint8Array(count), queue = new Int32Array(count);
  let paintedCount = 0, head = 0, tail = 0;
  for (let p = 0; p < count; p++) if (pixels.data[p * 4 + 3] > 24) { painted[p] = 1; paintedCount++; }
  if (!paintedCount) throw Error('标注是空的：请先在图片上圈出要改的东西');
  if (paintedCount === count) throw Error('标注层必须含透明区域：请擦除笔迹外的部分后再试');
  const visit = (p: number) => {
    if (painted[p] || outside[p]) return;
    outside[p] = 1;queue[tail++] = p;
  };
  for (let x = 0; x < width; x++) { visit(x);visit((height - 1) * width + x); }
  for (let y = 0; y < height; y++) { visit(y * width);visit(y * width + width - 1); }
  // 只描与画面外部连通的边界；圈画或选区内的孔洞不额外描边。
  while (head < tail) {
    const p = queue[head++], x = p % width;
    if (x > 0) visit(p - 1);
    if (x + 1 < width) visit(p + 1);
    if (p >= width) visit(p - width);
    if (p + width < count) visit(p + width);
  }
  ctx.clearRect(0, 0, width, height);
  ctx.beginPath();
  const edge = (x: number, y: number, dx: number, dy: number) => { ctx.moveTo(x, y);ctx.lineTo(x + dx, y + dy); };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = y * width + x;
    if (outside[p]) continue;
    if (x === 0 || outside[p - 1]) edge(x, y, 0, 1);
    if (x + 1 === width || outside[p + 1]) edge(x + 1, y, 0, 1);
    if (y === 0 || outside[p - width]) edge(x, y, 1, 0);
    if (y + 1 === height || outside[p + width]) edge(x, y + 1, 1, 0);
  }
  ctx.strokeStyle = '#ff0000';
  ctx.lineWidth = Math.max(4, Math.max(width, height) * .006);
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.stroke();
  const outline = ctx.getImageData(0, 0, width, height);
  for (let i = 0; i < outline.data.length; i += 4) {
    const visible = outline.data[i + 3] >= 128;
    outline.data[i] = visible ? 255 : 0;outline.data[i + 1] = outline.data[i + 2] = 0;outline.data[i + 3] = visible ? 255 : 0;
  }
  ctx.putImageData(outline, 0, 0);
  return c.toDataURL('image/png');
}

/** 原图 + 蒙版 → 红色高亮标注图（指令式局部重绘给模型看「改哪里」） */
export async function annotateMaskOnImage(src: string, maskPng: string): Promise<string> {
  const [img, mask] = await Promise.all([loadImg(src), loadImg(maskPng)]);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  // 蒙版染成纯红
  const [mc, mctx] = canvasOf(w, h);
  mctx.drawImage(mask, 0, 0, w, h);
  mctx.globalCompositeOperation = "source-in";
  mctx.fillStyle = "#ff2222";
  mctx.fillRect(0, 0, w, h);
  const [c, ctx] = canvasOf(w, h);
  ctx.drawImage(img, 0, 0, w, h);
  ctx.globalAlpha = 0.55;
  ctx.drawImage(mc, 0, 0);
  ctx.globalAlpha = 1;
  return c.toDataURL("image/png");
}

/** 蒙版覆盖率（0-1），用于「蒙版是不是空的」校验；按缩样估算，开销极小 */
export async function maskCoverage(maskPng: string): Promise<number> {
  const mask = await loadImg(maskPng);
  const [, ctx] = canvasOf(64, 64);
  ctx.drawImage(mask, 0, 0, 64, 64);
  const data = ctx.getImageData(0, 0, 64, 64).data;
  let hit = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 24) hit++;
  return hit / (64 * 64);
}

/** 按归一化矩形裁剪图片（聚焦裁剪节点） */
export async function cropByRect(src: string, rect: { x: number; y: number; w: number; h: number }): Promise<{ dataUrl: string; w: number; h: number }> {
  const img = await loadImg(src);
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const x = Math.max(0, Math.min(W - 1, Math.round(rect.x * W)));
  const y = Math.max(0, Math.min(H - 1, Math.round(rect.y * H)));
  const w = Math.max(8, Math.min(W - x, Math.round(rect.w * W)));
  const h = Math.max(8, Math.min(H - y, Math.round(rect.h * H)));
  const [canvas, ctx] = canvasOf(w, h);
  ctx.drawImage(img, x, y, w, h, 0, 0, w, h);
  return { dataUrl: canvas.toDataURL("image/png"), w, h };
}

export type OutpaintPadsPx = { l: number; r: number; t: number; b: number };

/** 色键抠图：把与背景主色接近的像素变透明（元素拆解「保像素档」与「重绘档」共用）
 *  key 不传时从四边采样众数色（海报背景几乎总是占据边缘）；tolerance 内全透明、soft 软带线性过渡，边缘不留硬锯齿。
 *  与 layering 同款策略：全分辨率主线程单遍处理，调用前让调用方 rAF 让位一次。 */
export async function chromaKey(
  src: string,
  opts: { key?: [number, number, number]; tolerance?: number; soft?: number; edgeConnected?: boolean } = {},
): Promise<string> {
  const img = await loadImg(src);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const [canvas, ctx] = canvasOf(w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;

  // 背景主色：四边条带采样（各边取中线一行/列，步进 4px），出现频次最高的量化色胜出
  let key = opts.key;
  if (!key) {
    const buckets = new Map<string, { n: number; r: number; g: number; b: number }>();
    const bump = (r: number, g: number, b: number) => {
      const q = `${r >> 4},${g >> 4},${b >> 4}`;
      const cur = buckets.get(q) ?? { n: 0, r: 0, g: 0, b: 0 };
      cur.n++;
      cur.r += r;
      cur.g += g;
      cur.b += b;
      buckets.set(q, cur);
    };
    for (let x = 0; x < w; x += 4) {
      let i = (x + 0 * w) * 4;
      bump(data[i], data[i + 1], data[i + 2]);
      i = (x + (h - 1) * w) * 4;
      bump(data[i], data[i + 1], data[i + 2]);
    }
    for (let y = 0; y < h; y += 4) {
      let i = (0 + y * w) * 4;
      bump(data[i], data[i + 1], data[i + 2]);
      i = (w - 1 + y * w) * 4;
      bump(data[i], data[i + 1], data[i + 2]);
    }
    let best: { n: number; r: number; g: number; b: number } | null = null;
    for (const v of buckets.values()) if (!best || v.n > best.n) best = v;
    if (!best || !best.n) return src; // 采样失败（1px 图？）原样返回
    key = [Math.round(best.r / best.n), Math.round(best.g / best.n), Math.round(best.b / best.n)];
  }

  const tolerance = opts.tolerance ?? 42;
  const soft = opts.soft ?? 30;
  const hard = tolerance * tolerance;
  const softSq = (tolerance + soft) * (tolerance + soft);
  // 主体优先只移除与画面边缘相连的背景，避免把封闭的白色高光一起挖空。
  // 文字不启用：字腔内的背景也需要移除。复杂轮廓仍应使用精修蒙版。
  let connected: Uint8Array | undefined;
  if (opts.edgeConnected) {
    connected = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0, tail = 0;
    const add = (pixel: number) => {
      if (connected![pixel]) return;
      const i = pixel * 4;
      const distance = (data[i] - key![0]) ** 2 + (data[i + 1] - key![1]) ** 2 + (data[i + 2] - key![2]) ** 2;
      if (data[i + 3] !== 0 && distance >= softSq) return;
      connected![pixel] = 1;
      queue[tail++] = pixel;
    };
    for (let x = 0; x < w; x++) { add(x); add((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { add(y * w); add(y * w + w - 1); }
    while (head < tail) {
      const p = queue[head++], x = p % w;
      if (x > 0) add(p - 1);
      if (x < w - 1) add(p + 1);
      if (p >= w) add(p - w);
      if (p + w < w * h) add(p + w);
    }
  }
  for (let i = 0; i < data.length; i += 4) {
    if (connected && !connected[i / 4]) continue;
    if (data[i + 3] === 0) continue;
    const dr = data[i] - key[0];
    const dg = data[i + 1] - key[1];
    const db = data[i + 2] - key[2];
    const d = dr * dr + dg * dg + db * db;
    if (d <= hard) data[i + 3] = 0;
    else if (d < softSq) {
      const t = (d - hard) / (softSq - hard); // 0→透明边缘 1→保留
      data[i + 3] = Math.round(data[i + 3] * t);
    }
  }
  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL("image/png");
}

/** 透明图层铺纯色底：生图模型普遍不吃 alpha 通道，元素重绘/改字前先铺底，回来再色键抠掉 */
export async function flattenToSolid(src: string, color = "#ffffff"): Promise<string> {
  const img = await loadImg(src);
  const [canvas, ctx] = canvasOf(img.naturalWidth, img.naturalHeight);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0);
  return canvas.toDataURL("image/png");
}

/** 扩图画布：原图按 pads 摆入扩大的透明画布；mask 为「原图区域不透明、新区域透明」（OpenAI 语义：透明 = 待生成）
 *  长边超过 cap 时整体等比缩小，避免超出 GPT Image 尺寸上限 */
export async function buildOutpaintCanvas(
  src: string,
  pads: { left: number; right: number; up: number; down: number },
  cap = 3072,
): Promise<{ image: string; mask: string; w: number; h: number }> {
  const img = await loadImg(src);
  let W = img.naturalWidth;
  let H = img.naturalHeight;
  let l = Math.round(W * pads.left);
  let r = Math.round(W * pads.right);
  let t = Math.round(H * pads.up);
  let b = Math.round(H * pads.down);
  let fullW = W + l + r;
  let fullH = H + t + b;
  const scale = Math.min(1, cap / Math.max(fullW, fullH));
  if (scale < 1) {
    W = Math.round(W * scale);
    H = Math.round(H * scale);
    l = Math.round(l * scale);
    r = Math.round(r * scale);
    t = Math.round(t * scale);
    b = Math.round(b * scale);
    fullW = W + l + r;
    fullH = H + t + b;
  }
  // 宽高取 16 的倍数（多数生图接口的粒度要求），差值补到右/下边
  const to16 = (v: number) => Math.max(256, Math.ceil(v / 16) * 16);
  const outW = to16(fullW);
  const outH = to16(fullH);
  const [ic, ictx] = canvasOf(outW, outH);
  ictx.drawImage(img, l, t, W, H);
  const [mc, mctx] = canvasOf(outW, outH);
  mctx.fillStyle = "#000";
  // 原图区域向内收 2px，让边缘也参与重绘，接缝更自然
  mctx.fillRect(l + 2, t + 2, W - 4, H - 4);
  return { image: ic.toDataURL("image/png"), mask: mc.toDataURL("image/png"), w: outW, h: outH };
}

export type EditSize = { w: number; h: number };
type EditPads = { left: number; right: number; up: number; down: number };

/** 所有合成与预览共用同一套整数几何，原图不重采样。 */
export function outpaintGeometry(source: EditSize, pads: EditPads) {
  const w = Math.round(source.w * (1 + pads.left + pads.right)), h = Math.round(source.h * (1 + pads.up + pads.down));
  const l = Math.round(source.w * pads.left), t = Math.round(source.h * pads.up);
  return { w, h, l, r: w - source.w - l, t, b: h - source.h - t };
}

export function editFeatherWidth(size: EditSize) {
  return Math.max(1, Math.min(32, Math.round(Math.min(size.w, size.h) * .004)));
}

export function brushLimit(size: EditSize) {
  return Math.max(180, Math.min(2048, Math.ceil(Math.max(size.w, size.h) / 4 / 16) * 16));
}

export function editComposePlan(op: 'inpaint' | 'outpaint', enabled: boolean, source: EditSize, output: EditSize, pads?: EditPads) {
  const expected = op === 'outpaint' && pads ? outpaintGeometry(source, pads) : source;
  const target = { w: expected.w, h: expected.h };
  let reason: string | undefined;
  if (!enabled) reason = '已关闭本地合成';
  else if (op === 'outpaint' && (target.w > 16384 || target.h > 16384 || target.w * target.h > 64_000_000)) reason = '期望尺寸超过本地合成安全上限（单边 16384 / 64MP）';
  else if (Math.abs((output.w / output.h) / (target.w / target.h) - 1) > .015 + Number.EPSILON) reason = '模型输出比例与期望偏差超过 1.5%';
  const composited = !reason;
  return { composited, result: composited ? target : output, reason, feather: editFeatherWidth(source) };
}

/** GPT Image 2.5 / 2.6：16 像素粒度、1:3–3:1、长边及总像素上限；不裁切改变目标比例。 */
export function gptOutpaintSize(size: EditSize) {
  const ratio = size.w / size.h;
  if (!(size.w > 0 && size.h > 0) || !Number.isFinite(ratio) || ratio < 1 / 3 || ratio > 3)
    return { valid: false, w: 0, h: 0, experimental: false, reason: 'GPT Image 2.5 / 2.6 仅支持 1:3–3:1，请调整扩展幅度' };
  const scale = Math.min(1, 3840 / Math.max(size.w, size.h), Math.sqrt(3840 * 2160 / (size.w * size.h)));
  const minimum = 256 / Math.min(size.w, size.h);
  const factor = Math.max(scale, minimum);
  let w = Math.max(256, Math.floor(size.w * factor / 16) * 16);
  let h = Math.max(256, Math.floor(size.h * factor / 16) * 16);
  if (w > h * 3) w = h * 3;
  if (h > w * 3) h = w * 3;
  return { valid: true, w, h, experimental: w * h > 2560 * 1440, reason: undefined };
}

/** 预乘 alpha 插值；零权重不写回，透明原图的隐藏 RGB 也保持原字节。 */
function mixPixel(dst: Uint8ClampedArray, di: number, src: Uint8ClampedArray, si: number, weight: number) {
  if (weight <= 0) return;
  if (weight >= 1) { for (let c = 0; c < 4; c++) dst[di + c] = src[si + c]; return; }
  const a = dst[di + 3] * (1 - weight), b = src[si + 3] * weight, alpha = a + b;
  for (let c = 0; c < 3; c++) dst[di + c] = alpha ? (dst[di + c] * a + src[si + c] * b) / alpha : 0;
  dst[di + 3] = alpha;
}

/** 向蒙版内部羽化：外部始终零权重。距离变换两遍扫描，避免大画布逐像素模糊。 */
export function inpaintPixels(source: Uint8ClampedArray, output: Uint8ClampedArray, mask: Uint8ClampedArray, w: number, h: number, feather: number) {
  const distance = new Float32Array(w * h);
  for (let p = 0; p < distance.length; p++) distance[p] = mask[p * 4 + 3] ? feather : 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    if (x) distance[p] = Math.min(distance[p], distance[p - 1] + 1);
    if (y) distance[p] = Math.min(distance[p], distance[p - w] + 1);
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const p = y * w + x;
    if (x + 1 < w) distance[p] = Math.min(distance[p], distance[p + 1] + 1);
    if (y + 1 < h) distance[p] = Math.min(distance[p], distance[p + w] + 1);
    mixPixel(source, p * 4, output, p * 4, mask[p * 4 + 3] / 255 * Math.min(1, distance[p] / feather));
  }
  return source;
}

export async function composeInpaint(src: string, generated: string, maskPng: string): Promise<string> {
  const [original, output, mask] = await Promise.all([loadImg(src), loadImg(generated), loadImg(maskPng)]);
  const w = original.naturalWidth, h = original.naturalHeight;
  const [canvas, ctx] = canvasOf(w, h), [, work] = canvasOf(w, h);
  ctx.drawImage(original, 0, 0);
  const pixels = ctx.getImageData(0, 0, w, h);
  work.drawImage(output, 0, 0, w, h);
  const model = work.getImageData(0, 0, w, h);
  work.clearRect(0, 0, w, h);work.drawImage(mask, 0, 0, w, h);
  inpaintPixels(pixels.data, model.data, work.getImageData(0, 0, w, h).data, w, h, editFeatherWidth({ w, h }));
  ctx.putImageData(pixels, 0, 0);
  return canvas.toDataURL('image/png');
}

export async function composeOutpaint(src: string, generated: string, pads: EditPads): Promise<string> {
  const [original, output] = await Promise.all([loadImg(src), loadImg(generated)]);
  const source = { w: original.naturalWidth, h: original.naturalHeight }, g = outpaintGeometry(source, pads);
  const plan = editComposePlan('outpaint', true, source, { w: output.naturalWidth, h: output.naturalHeight }, pads);
  if (!plan.composited) throw new Error(plan.reason);
  const [canvas, ctx] = canvasOf(g.w, g.h), [, work] = canvasOf(source.w, source.h);
  ctx.drawImage(output, 0, 0, g.w, g.h);work.drawImage(original, 0, 0);
  // 只读取原图大小的局部；四周新增区保持模型缩放结果。
  const result = ctx.getImageData(g.l, g.t, source.w, source.h), pixels = work.getImageData(0, 0, source.w, source.h);
  for (let y = 0; y < source.h; y++) for (let x = 0; x < source.w; x++) {
    const edge = Math.min(g.l ? x + .5 : Infinity, g.r ? source.w - x - .5 : Infinity,
      g.t ? y + .5 : Infinity, g.b ? source.h - y - .5 : Infinity);
    const i = (y * source.w + x) * 4;
    mixPixel(result.data, i, pixels.data, i, Math.min(1, edge / plan.feather));
  }
  ctx.putImageData(result, g.l, g.t);
  return canvas.toDataURL('image/png');
}
