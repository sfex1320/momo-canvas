import type { FineVectorConfig } from "../types";
import { isTauri } from "../utils";

export const DEFAULT_FINE_VECTOR_CONFIG: FineVectorConfig = {
  backend: "inkvec", lowResPreprocess: "auto", cornerStyle: "balanced",
  minArea: 2, maxDim: 2048, maxColors: 64, colorMerge: 0.035,
  noBackground: false, threshold: null, invert: false, turdsize: 2,
};

export function normalizeFineVectorConfig(raw?: Partial<FineVectorConfig>): FineVectorConfig {
  const clamp = (value: unknown, fallback: number, min: number, max: number) =>
    typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
  const path = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : undefined;
  const customInkvecPath = path(raw?.customInkvecPath);
  const customPotracePath = path(raw?.customPotracePath);
  return {
    backend: raw?.backend === "potrace" ? "potrace" : "inkvec",
    lowResPreprocess: raw?.lowResPreprocess === "on" || raw?.lowResPreprocess === "off" ? raw.lowResPreprocess : "auto",
    cornerStyle: raw?.cornerStyle === "sharp" || raw?.cornerStyle === "smooth" ? raw.cornerStyle : "balanced",
    minArea: clamp(raw?.minArea, 2, 0.1, 100),
    maxDim: raw?.maxDim === 0 ? 0 : Math.round(clamp(raw?.maxDim, 2048, 256, 8192)),
    maxColors: Math.round(clamp(raw?.maxColors, 64, 2, 256)),
    colorMerge: clamp(raw?.colorMerge, 0.035, 0.001, 0.5),
    noBackground: raw?.noBackground === true,
    threshold: typeof raw?.threshold === "number" && Number.isFinite(raw.threshold)
      ? Math.round(clamp(raw.threshold, 0, 0, 255)) : null,
    invert: raw?.invert === true,
    turdsize: Math.round(clamp(raw?.turdsize, 2, 0, 100)),
    ...(customInkvecPath ? { customInkvecPath } : {}),
    ...(customPotracePath ? { customPotracePath } : {}),
  };
}

type ExternalTool = { available: boolean; path?: string | null; version?: string | null; message?: string };
export type ExternalVectorToolStatus = { inkvec: ExternalTool; potrace: ExternalTool; message?: string };

export async function probeExternalVectorTools(custom?: { inkvec?: string; potrace?: string }): Promise<ExternalVectorToolStatus> {
  if (!isTauri) {
    const message = "精绘矢量需要桌面版才能检测本机 Inkvec / Potrace";
    return { inkvec: { available: false, message }, potrace: { available: false, message }, message };
  }
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke("vector_external_status", {
    customInkvec: custom?.inkvec ?? null, customPotrace: custom?.potrace ?? null,
  });
}
