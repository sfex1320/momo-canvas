/** 旧节点与矢量重建共用的 VTracer 协议及回评摘要。 */
import { invoke } from '@tauri-apps/api/core';
import type { AppNode, SmartVectorConfig } from '../types';
import { fetchBytes } from '../services/assetFiles';
import { rasterizeImageBytes } from '../imagePixels';

export type SmartVectorResult = {
 svgPath: string; svg: string; width: number; height: number; pathCount: number; shapeCount: number; elapsedMs: number;
 candidates: number; anchors: number; anchorBudget: number; score: number | null; selected: string; hint: string | null;
 qualityPassed: boolean | null; rmse: number | null; edgeIou: number | null; alphaIou: number | null;
};
export async function prepareSmartVectorInput(input: string, data: SmartVectorConfig, upNode?: AppNode) {
    // 读上游超清节点的 analysisMap（文档 §5.3 跨节点复用）：auto 档按内容类型选预设；
    // flatRatio/edgeDensity 传给 Rust 自动微调参数；jpegScore 高 → 报告提示先去压缩
    let upType: string | undefined;
    let amFlat: number | undefined;
    let amEdge: number | undefined;
    let amJpeg: number | undefined;
    const amPath = upNode?.type === "enhanceLocal" ? ((upNode.data as Record<string, unknown>)?.analysisMapPath as string | undefined) : undefined;
    const guidePath = upNode?.type === "enhanceLocal" ? ((upNode.data as Record<string, unknown>)?.vectorGuidePath as string | undefined) : undefined;
    if (amPath) {
      try {
        const { readTextFile } = await import("@tauri-apps/plugin-fs");
        const am = JSON.parse(await readTextFile(amPath)) as { content?: { type?: string; flatRatio?: number; edgeDensity?: number }; degradation?: { jpegScore?: number } };
        upType = am?.content?.type;
        amFlat = am?.content?.flatRatio;
        amEdge = am?.content?.edgeDensity;
        amJpeg = am?.degradation?.jpegScore;
      } catch {
        /* 读不到忽略，回退默认 */
      }
    }
    // 超清节点的最终图带学习型锐化，不适合作为唯一描边依据；优先消费其保结构 guide，
    // 读不到时无声回退当前连线图片，保证矢量节点仍可独立运行。
    const original = await fetchBytes(input), sourceBytes = original.bytes;
    const pixels = await rasterizeImageBytes(sourceBytes, original.mime, { maxEdge: 16384, maxMP: 64, rejectOversize: true });
    const pixelSourceBytes = pixels.bytes;
    let bytes = pixelSourceBytes;
    let usedGuide = false;
    if (guidePath) {
      try {
        const { readFile } = await import("@tauri-apps/plugin-fs");
        bytes = await readFile(guidePath);
        usedGuide = true;
      } catch {
        /* guide 缺失/被清理：继续使用连线图 */
      }
    }
    let preset = data.preset;
    let autoNote = pixels.converted ? ` · ${pixels.converted}` : "";
    if (preset === "auto") {
      preset = upType === "photo" ? "photo" : upType === "illustration" ? "comic" : "poster"; // photo→照片；illustration→漫画锐角；其余→海报
      autoNote = `（自动:${upType ?? "未知"}→${preset === "photo" ? "照片" : preset === "comic" ? "漫画" : "海报"}）${autoNote}`;
    }

return { bytes, sourceBytes, pixelSourceBytes, usedGuide, preset, autoNote, amFlat, amEdge, amJpeg };
}
export function invokeSmartVector(taskId: string, outPath: string, data: SmartVectorConfig, input: Awaited<ReturnType<typeof prepareSmartVectorInput>>, onEvent: unknown): Promise<SmartVectorResult> {
 return invoke('vectorize_image', {taskId, outPath, inputBytes: input.bytes, referenceBytes: input.usedGuide ? input.pixelSourceBytes ?? input.sourceBytes : null, onEvent, config: {
 preset: input.preset, colorMode: data.colorMode, hierarchical: data.hierarchical, colorPrecision: data.colorPrecision, filterSpeckle: data.filterSpeckle, pathPrecision: data.pathPrecision, geometry: data.geometry, quality: data.quality ?? 'balanced', flatColors: data.flatColors ?? 12, flatRatio: input.amFlat, edgeDensity: input.amEdge, jpegScore: input.amJpeg,
 ...(data.simpleColors ? { preset: 'simple-colors', colorMode:'color', hierarchical:'cutout', colorPrecision:8, filterSpeckle:1, geometry:false, quality:'balanced' } : {}),
 }});
}
export function smartVectorReport(result: SmartVectorResult, autoNote = '', usedGuide = false) {
    const budgetPct = result.anchorBudget > 0 ? Math.round((result.anchors / result.anchorBudget) * 100) : 0;
    const candLine = result.candidates > 1 ? ` · 候选${result.candidates}选「${result.selected}」` : "";
    const hintLine = result.hint ? ` · ⚠ ${result.hint}` : "";
    const gateLine = result.qualityPassed == null
      ? " · 未回评（极速档）"
      : result.qualityPassed
        ? ` · 描摹一致性检查通过${result.edgeIou != null ? `（边缘${Math.round(result.edgeIou * 100)}%）` : ""}，请核对字形与生产尺寸`
        : " · ⚠ 描摹一致性检查未通过";

return {productionReady: result.qualityPassed ?? undefined, qualityScore: result.score ?? undefined,
      report: `${result.pathCount} 路径 · ${result.width}×${result.height} · ${(result.elapsedMs / 1000).toFixed(1)}s`,
      reportDetail: `${result.pathCount} 条路径 · ${result.anchors} 锚点(预算${budgetPct}%) · ${result.width}×${result.height} · ${(result.elapsedMs / 1000).toFixed(1)}s${result.shapeCount ? ` · ${result.shapeCount} 图元` : ""}${candLine}${autoNote}${usedGuide ? " · 保结构引导+源图回评" : ""}${gateLine}${hintLine}`,

};
}
