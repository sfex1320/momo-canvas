import type { VectorRebuildCandidate } from "../types";
import { isTauri, uid } from "../utils";
import { auditSvg } from "./svgAudit";

export type UnifiedVectorExportFormat = "svg" | "ai" | "pdf" | "pdf-outlined" | "eps-ai" | "eps" | "cdr" | "png";
export type VectorExportApps = { illustrator: boolean; coreldraw: boolean };
export type UnifiedVectorExportOptions = {
  apps?: VectorExportApps;
  outPath?: string;
  fileName?: string;
  wMm?: number;
  hMm?: number;
  scale?: number;
};
export type VectorExportAvailability = { available: boolean; group: "master" | "production"; reason?: string };
type ExportGuard = (path?: string) => void | Promise<void>;

const NO_APPS: VectorExportApps = { illustrator: false, coreldraw: false };
const hasText = (svg: string) => /<(?:[\w.-]+:)?text[\s/>]/.test(svg);
const hasGradient = (svg: string) => /<(?:[\w.-]+:)?(?:linearGradient|radialGradient)[\s/>]/.test(svg);
const requiresIllustrator = "此格式需要本机 Illustrator";
const requiresDesktop = "此格式需要桌面版";
const requiresOutlines = "含活字，请先保存文字转曲副本";

export function getExportFormatAvailability(candidate: VectorRebuildCandidate | undefined, apps: VectorExportApps | undefined,
  desktop: boolean): Record<UnifiedVectorExportFormat, VectorExportAvailability> {
  const text = hasText(candidate?.svg ?? "");
  const gradient = hasGradient(candidate?.svg ?? "");
  const outline = !!candidate?.outlineSvg && !hasText(candidate.outlineSvg);
  const status = (group: VectorExportAvailability["group"], reason?: string): VectorExportAvailability => {
    const disabled = !candidate?.svg ? "请先选择矢量候选" : reason;
    return disabled ? { group, available: false, reason: disabled } : { group, available: true };
  };
  const native = desktop ? undefined : requiresDesktop;
  const illustrator = apps?.illustrator ? undefined : requiresIllustrator;
  return {
    svg: status("master"),
    ai: status("master", native ?? illustrator),
    pdf: status("production", native),
    "pdf-outlined": status("production", native ?? (text ? illustrator : undefined)),
    "eps-ai": status("production", native ?? illustrator),
    eps: status("production", native ?? (text || gradient ? "应急 EPS 只支持无活字、无渐变的图形，请选择 Illustrator EPS 或转曲 PDF" : undefined)),
    cdr: status("production", native ?? (!apps?.coreldraw ? "CDR 需要本机 CorelDRAW" : text && !outline ? requiresOutlines : undefined)),
    png: status("production", native ?? (text && !outline ? requiresOutlines : undefined)),
  };
}

/** Attach native layer metadata after SVG audit, using only groups and text rows already in the safe document. */
function nativeLayerSvg(svg: string, candidate: VectorRebuildCandidate): string {
  if (!candidate.productionParts?.length && !candidate.textLayer?.rows.length) return svg;
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  for (const group of Array.from(doc.querySelectorAll('g[data-layer="production-part"][opacity="0"]'))) {
    group.setAttribute("data-part-hidden", "true");
  }
  const root = doc.documentElement;
  const count = candidate.textLayer?.rows.length ?? 0;
  const layer = root.querySelector('g[id="layer-editable-text"][data-part="editable-text"]');
  if (count && layer?.parentElement === root) {
    const texts = Array.from(root.children).slice(-count);
    if (texts.length === count && texts.every(el => el.localName === "text")) layer.append(...texts);
  }
  return new XMLSerializer().serializeToString(root);
}

export async function exportVectorCandidate(candidate: VectorRebuildCandidate, format: UnifiedVectorExportFormat,
  options: UnifiedVectorExportOptions = {}, guard: ExportGuard = () => {}): Promise<{ path: string; warning?: string } | undefined> {
  await guard();
  const audit = auditSvg(candidate.svg);
  if (!audit.ok) throw Error("导出 SVG 校验失败：" + audit.reason);
  const { invoke } = await import("@tauri-apps/api/core");
  let svg = audit.svg;
  const text = hasText(svg);
  const needsApp = format === "ai" || format === "eps-ai" || format === "cdr" || (format === "pdf-outlined" && text);
  const apps = options.apps ?? (isTauri && needsApp ? await invoke<VectorExportApps>("vector_export_apps") : NO_APPS);
  const availability = getExportFormatAvailability({ ...candidate, svg }, apps, isTauri)[format];
  if (!availability?.available) throw Error(availability?.reason ?? "导出格式无效");
  if (format === "pdf" || format === "pdf-outlined" || format === "ai" || format === "eps-ai") {
    svg = nativeLayerSvg(svg, candidate);
  }
  if (text && (format === "cdr" || format === "png")) {
    const outline = auditSvg(candidate.outlineSvg ?? "");
    if (!outline.ok || hasText(outline.svg)) throw Error("文字转曲副本校验失败");
    svg = outline.svg;
  }
  const ext = format === "pdf-outlined" ? "pdf" : format === "eps-ai" ? "eps" : format;
  const name = options.fileName ?? "MOMO_矢量_" + Date.now() + "." + ext;
  if (!isTauri) {
    await guard();
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    try {
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = name;
      anchor.click();
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
    return { path: name };
  }

  const wMm = options.wMm ?? (options.hMm === undefined ? candidate.width / 96 * 25.4 : options.hMm * candidate.width / candidate.height);
  const hMm = options.hMm ?? wMm * candidate.height / candidate.width;
  if (format !== "svg" && ![wMm, hMm].every(v => Number.isFinite(v) && v > 0)) throw Error("导出尺寸须为正数");
  const scale = options.scale ?? candidate.parameters?.smart?.exportScale ?? 4;
  const wPx = Math.round(candidate.width * scale);
  const hPx = Math.round(wPx * candidate.height / candidate.width);
  if (format === "png" && (![wPx, hPx].every(v => Number.isSafeInteger(v) && v >= 1 && v <= 32768) || wPx * hPx > 64_000_000)) {
    throw Error("PNG 输出限制为 6400 万像素，请降低倍率");
  }

  await guard();
  const path = options.outPath ?? await (await import("@tauri-apps/plugin-dialog")).save({
    defaultPath: name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
  });
  if (!path) return undefined;
  await guard(path);
  if (format === "svg") {
    const { writeTextFile } = await import("@tauri-apps/plugin-fs");
    await guard(path);
    await writeTextFile(path, svg);
    await guard(path);
    return { path };
  }
  if (format === "pdf" || (format === "pdf-outlined" && !text)) {
    const { writeFile, remove } = await import("@tauri-apps/plugin-fs");
    const { join } = await import("@tauri-apps/api/path");
    const { assetsDir } = await import("../services/assetFiles");
    const svgPath = await join(await assetsDir(), ".momo_export_" + uid() + "_svg.bin");
    let written = false;
    try {
      await guard(path);
      await writeFile(svgPath, new TextEncoder().encode(svg), { createNew: true });
      written = true;
      await guard(path);
      const result = await invoke<{ warning?: string }>("parts_vector_pdf", {
        svgPath, outPath: path, wMm, hMm, allowEmbeddedImages: false, allowLiveText: text,
      });
      await guard(path);
      return { path, ...(result?.warning ? { warning: result.warning } : {}) };
    } finally {
      if (written) await remove(svgPath).catch(() => {});
    }
  }
  await guard(path);
  // vector_export 的 PNG 分支以像素解释 wMm，其他原生格式仍使用毫米。
  const result = await invoke<{ warning?: string }>("vector_export", {
    svg, format, outPath: path, wMm: format === "png" ? wPx : wMm, hMm: format === "png" ? hPx : hMm,
  });
  await guard(path);
  return { path, ...(result?.warning ? { warning: result.warning } : {}) };
}
