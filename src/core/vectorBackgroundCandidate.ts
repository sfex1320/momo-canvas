/** 背景调整另存候选；不将原来的结构化几何和评分移植到新SVG。 */
import type { VectorRebuildCandidate } from './types';
import type { VectorBackgroundResult } from './vectorBackground';
import { auditSvg } from './vectorRebuild/svgAudit';
import { sha256Hex } from './vectorRebuild/hash';
import { blobDataUrl, rasterizeImageBytes } from './imagePixels';
import { uid } from './utils';

export async function createVectorBackgroundCandidate(base: VectorRebuildCandidate, result: VectorBackgroundResult, signal?: AbortSignal): Promise<VectorRebuildCandidate> {
  signal?.throwIfAborted();
  if (base.width !== result.width || base.height !== result.height) throw Error('背景调整的画板尺寸与原候选不一致');
  const audit = auditSvg(result.svg);
  if (!audit.ok) throw Error(`背景结果未通过矢量安全校验：${audit.reason}`);
  const png = await rasterizeImageBytes(new TextEncoder().encode(audit.svg), 'image/svg+xml', { signal, maxEdge: 16384, maxMP: 16.777216, rejectOversize: true });
  const previewHash = await sha256Hex(png.bytes), preview = await blobDataUrl(new Blob([new Uint8Array(png.bytes)], { type: 'image/png' }));
  signal?.throwIfAborted();
  return {
    id: `vbg_${uid(12)}`, engine: 'svg-background', engineVersion: 'background-adjustment-v1',
    svg: audit.svg, preview, previewHash, width: result.width, height: result.height, elapsedMs: 0,
    objects: [], objectsTruncated: true, parentCandidateId: base.id, operation: 'refit', createdAt: Date.now(),
    quality: { status: 'NEEDS_REVIEW', profile: 'vector-background-v1', issues: [
      { code: '背景调整', message: result.summary },
      { code: '前景复检', message: `${result.comparison.pixels} 像素；最大通道差 ${result.comparison.maxDifference}；平均差 ${result.comparison.meanDifference.toFixed(3)}；超容差 ${result.comparison.changedPixels} 像素` },
      ...(result.warning ? [{ code: '请复核', message: result.warning }] : []),
    ] },
  };
}
