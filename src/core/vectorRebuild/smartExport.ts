import { invoke } from "@tauri-apps/api/core";
import type { SmartVectorConfig } from "../types";
import { isTauri } from "../utils";

export type SmartVectorExportFormat = "svg" | "pdf" | "ai" | "cdr" | "eps" | "png";
/** 旧节点/新候选共用导出尺寸与转换协议；调用方提供所属草稿的守卫。 */
export async function exportSmartVector(svg: string, width: number, height: number, config: SmartVectorConfig, format: SmartVectorExportFormat, guard: (path?: string) => void | Promise<void> = () => {}): Promise<string | undefined> {
  await guard();
  // 当前 EPS 宿主只取渐变首色；提前拒绝，避免可编辑渐变被静默压成纯色。
  if (format === "eps" && /<(?:linearGradient|radialGradient)\b/.test(svg)) throw Error("EPS 暂不支持渐变，请导出 SVG 或 PDF 保留渐变");
  const name = `智能矢量_${Date.now()}.${format}`;
  if (!isTauri) {
    if (format !== "svg") throw Error("此格式转换仅桌面版支持");
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    try { const a = document.createElement("a"); a.href = url; a.download = name; a.click(); }
    finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
    return name;
  }
  const { save } = await import("@tauri-apps/plugin-dialog");
  const path = await save({ defaultPath: name, filters: [{ name: format.toUpperCase(), extensions: [format] }] });
  if (!path) return;
  await guard(path);
  if (format === "svg") {
    const { writeTextFile } = await import("@tauri-apps/plugin-fs");
    await writeTextFile(path, svg);
  } else {
    const wMm = format === "png" ? Math.round(width * (config.exportScale ?? 4)) : config.exportWidthMm ?? width / 96 * 25.4;
    const hMm = wMm * height / width;
    await invoke("vector_export", { svg, format, outPath: path, wMm, hMm });
  }
  return path;
}
