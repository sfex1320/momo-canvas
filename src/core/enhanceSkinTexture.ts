/** VOSR 成品上的可选皮肤质感；临时输入和原生中间成品不进入资产库。 */
import type { EnhanceLocalData } from './types';
import { errMsg, uid } from './utils';
import { loadImage, canvasPng } from './imagePixels';
import { skinTextureLocal, validateSkinTextureParameters } from './skinTextureLocal';
import { assetsDir, assetToDataUrl, fetchBytes, localAssetPath, sniffExt } from './services/assetFiles';

type Facts = NonNullable<EnhanceLocalData['skinTextureResult']>;
type Rect = { x: number; y: number; w: number; h: number };
type Controls = { signal: AbortSignal; assertCurrent: () => void; onProgress: (message: string, percent?: number) => void };

export function skinTextureSummary(facts: Facts): string {
  return `皮肤质感：${facts.applied ? `${facts.tier === 'light' ? '轻' : '中'}档` : `未应用，${facts.message}`}`;
}

export function skinTextureDetail(f: Facts): string {
  const t = f.timings;
  return [skinTextureSummary(f),
    `档位：${f.tier === 'light' ? '轻' : '中'}；强度 ${f.amount}；增益 ${f.textureGain}；限幅 ±${f.residualCap}`,
    f.metricsAvailable === false ? '原生步骤未返回人脸数、皮肤像素、高频 RMS 或分步耗时' : `人脸 ${f.faceCount}；皮肤像素 ${f.skinPixels}；高频 RMS ${f.lumaHfRmsBefore.toFixed(3)} → ${f.lumaHfRmsAfter.toFixed(3)}`,
    `皮肤模型：${f.applied ? f.model : '未采用 FaceUpDAT 结果'}`,
    f.metricsAvailable === false ? `皮肤步骤耗时（前端观察）：${((f.observedMs ?? 0) / 1000).toFixed(2)} 秒` : `皮肤耗时：检测 ${(t.detectionMs / 1000).toFixed(2)} 秒；加载 ${(t.loadMs / 1000).toFixed(2)} 秒；推理 ${(t.inferenceMs / 1000).toFixed(2)} 秒；合成 ${(t.compositeMs / 1000).toFixed(2)} 秒；写盘 ${(t.writeMs / 1000).toFixed(2)} 秒`,
    f.previewMessage,
  ].filter(Boolean).join('\n');
}

/** 只建小画布；两张图严格使用同一框，绝不创建脸部原尺寸中间图。 */
async function facePreview(before: string, after: string, rect: Rect, assertCurrent: () => void) {
  if (![rect.x, rect.y, rect.w, rect.h].every(Number.isFinite) || rect.x < 0 || rect.y < 0 || rect.w <= 0 || rect.h <= 0 || rect.x + rect.w > 1.00001 || rect.y + rect.h > 1.00001) throw Error('人脸预览框无效');
  const crop = async (src: string) => {
    const image = await loadImage(src); assertCurrent();
    const w = rect.w * image.naturalWidth, h = rect.h * image.naturalHeight;
    const scale = Math.min(1, 192 / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale)); canvas.height = Math.max(1, Math.round(h * scale));
    try {
      const ctx = canvas.getContext('2d'); if (!ctx) throw Error('无法创建人脸预览');
      ctx.drawImage(image, rect.x * image.naturalWidth, rect.y * image.naturalHeight, w, h, 0, 0, canvas.width, canvas.height);
      return await canvasPng(canvas);
    } finally { canvas.width = canvas.height = 1; }
  };
  const first = await crop(before), second = await crop(after); assertCurrent();
  return { before: first, after: second, rect };
}

/** 手绘蒙版存原图坐标；黑底、白选区，原生仍会施加五官保护。 */
export async function rasterizeSkinMask(mask: NonNullable<EnhanceLocalData['skinTextureMask']>, source: string, width: number, height: number, assertCurrent: () => void) {
  if (mask.source !== source) throw Error('手工皮肤区属于另一张原图，请重新调整或恢复自动皮肤区');
  const image = await loadImage(mask.src); assertCurrent();
  if (image.naturalWidth !== mask.width || image.naturalHeight !== mask.height) throw Error('手工皮肤蒙版尺寸与保存坐标不一致');
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  try {
    const ctx = canvas.getContext('2d'); if (!ctx) throw Error('无法创建皮肤蒙版');
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, width, height); ctx.drawImage(image, 0, 0, width, height);
    const png = await canvasPng(canvas); assertCurrent(); return png;
  } finally { canvas.width = canvas.height = 1; }
}

/** 只有显式启用时才动态加载此模块；任何非取消失败都保留 VOSR 底图。 */
export async function runEnhanceSkinTexture(base: string, source: string, width: number, height: number, data: EnhanceLocalData, ctl: Controls): Promise<{ src: string; facts: Facts }> {
  const started = performance.now();
  const tier = data.skinTexture === 'medium' ? 'medium' : 'light';
  const facts: Facts = { tier, applied: false, reason: 'error', message: '', faceCount: 0, skinPixels: 0,
    lumaHfRmsBefore: 0, lumaHfRmsAfter: 0, model: '', amount: data.skinTextureStrength ?? .8,
    textureGain: tier === 'medium' ? 1.3 : 1, residualCap: 4, metricsAvailable: false,
    timings: { detectionMs: 0, loadMs: 0, inferenceMs: 0, compositeMs: 0, writeMs: 0 } };
  const garbage = new Set<string>();
  let removeFile: ((path: string) => Promise<void>) | undefined;
  const guard = () => { ctl.signal.throwIfAborted(); ctl.assertCurrent(); };
  try {
    const { join } = await import('@tauri-apps/api/path');
    const { writeFile, remove } = await import('@tauri-apps/plugin-fs');
    removeFile = remove;
    const stage = async (src: string, label: string) => {
      guard(); const local = localAssetPath(src); if (local) return local;
      const { bytes } = await fetchBytes(src); guard();
      const path = await join(await assetsDir(), `skin-input-${uid(12)}-${label}.${sniffExt(bytes) ?? 'png'}`); guard();
      garbage.add(path); await writeFile(path, bytes); guard(); return path;
    };
    guard(); validateSkinTextureParameters(data.skinTexture, data.skinTextureStrength);
    ctl.onProgress('准备皮肤质感…');
    const basePath = await stage(base, 'base'), sourcePath = await stage(source, 'source');
    const maskSrc = data.skinTextureMask ? await stage(await rasterizeSkinMask(data.skinTextureMask, source, width, height, guard), 'mask') : undefined;
    const result = await skinTextureLocal(basePath, sourcePath, tier, { strength: data.skinTextureStrength, maskSrc, signal: ctl.signal,
      onProgress: p => { guard(); ctl.onProgress(`皮肤质感 · ${p.stage}`, p.percent); } });
    // 原生只为实际应用新建 skin-faceupdat 文件；从未删除底图或原图。
    if (result.applied && result.outPath !== basePath && result.outPath !== sourcePath && /(?:^|[\\/])skin-faceupdat-[^\\/]+\.png$/i.test(result.outPath)) garbage.add(result.outPath);
    guard();
    if (result.width !== width || result.height !== height) throw Error('皮肤质感输出尺寸不一致，已保留底图');
    Object.assign(facts, { applied: result.applied, reason: result.reason, message: result.status.replace(/，已保留底图$/, ''),
      faceCount: result.faceCount, skinPixels: result.skinPixels, lumaHfRmsBefore: result.lumaHfRmsBefore,
      lumaHfRmsAfter: result.lumaHfRmsAfter, model: result.model, timings: result.timings, metricsAvailable: true });
    const src = result.applied ? await assetToDataUrl(result.outPath) : base; guard();
    if (result.previewRect) {
      try { facts.preview = await facePreview(base, src, result.previewRect, guard); }
      catch (error) { guard(); facts.previewMessage = `局部预览未生成：${errMsg(error)}`; }
    } else facts.previewMessage = '没有可信人脸框，未生成局部对照';
    return { src, facts };
  } catch (error) {
    guard(); facts.applied = false; facts.reason = 'error'; facts.message = errMsg(error);
    facts.observedMs = performance.now() - started;
    return { src: base, facts };
  } finally {
    await Promise.all([...garbage].map(async path => { try { await removeFile?.(path); } catch (error) { console.warn('皮肤质感临时文件清理失败', path, errMsg(error)); } }));
  }
}
