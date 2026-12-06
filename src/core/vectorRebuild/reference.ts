/** 参考与原source分开存；在位模型、去压缩事件、图像身份各自记录，不互相冒充证明。 */
import type { VectorGeneratedReference, VectorRebuildCandidate, VectorRebuildDraft, VectorRebuildReference, VectorSourceImageReference, VectorStructureSource } from "../types";

export const VECTOR_REFERENCE_MODELS = { upscale: "localsr-photo-s", dejpeg: "dejpg-realplksr-1x" } as const;
export const VECTOR_REFERENCE_DEJPG_SUCCESS = "去压缩完成（JPEG 块效应已抑制）";
const object = (v: unknown): Record<string, unknown> | undefined => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : undefined;
const hash = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const colors = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 2 && v <= 16;

export function normalizeReferenceRebuild(value: unknown): VectorRebuildDraft["referenceRebuild"] | undefined {
  const p = object(value);
  return p && Object.keys(p).length === 2 && typeof p.enabled === "boolean" && colors(p.paletteColors) ? { enabled: p.enabled, paletteColors: p.paletteColors } : undefined;
}

export function normalizeVectorReferenceInput(value: unknown, source: VectorRebuildDraft["source"]): VectorRebuildCandidate["referenceInput"] | undefined {
  const p = object(value);
  if (!p || Object.keys(p).length !== 2 || !colors(p.paletteColors)) return;
  const reference = normalizeVectorReference(p.reference, source);
  return reference?.schemaVersion === 1 ? { reference, paletteColors: p.paletteColors } : undefined;
}

/** 旧binary可能忽略新增参数；没有逐字段匹配receipt绝不认领新路线成功。 */
export function assertPreparedReferenceReceipt(value: unknown, input: NonNullable<VectorRebuildCandidate["referenceInput"]>, source: VectorStructureSource): void {
  const p = object(value);
  if (!p) throw Error("原生引擎缺少高清参考receipt，不能确认参考已参与拟合");
  const expected = { schemaVersion: 1, sourceHash: source.hash, sourceWidth: source.width, sourceHeight: source.height, referenceHash: input.reference.hash, referenceWidth: input.reference.width, referenceHeight: input.reference.height, paletteColors: input.paletteColors };
  if (Object.keys(p).length !== 9 || Object.entries(expected).some(([key, v]) => p[key] !== v) || !Array.isArray(p.referenceToSource) || p.referenceToSource.length !== 9 || Array.from(p.referenceToSource).some((v, i) => v !== input.reference.referenceToSource[i])) throw Error("原生高清参考receipt与本轮双输入、色数或映射不符");
}

export function vectorReferenceConfig(source: VectorStructureSource): VectorGeneratedReference["config"] {
  // 原生4x工作图CAP=6144；超过1536会先降采样，首片明确拒绝以免丢原低清细节。
  if (![source.width, source.height].every(v => Number.isSafeInteger(v) && v > 0) || Math.max(source.width, source.height) > 1536) throw Error("当前高清参考支持最长边1536以内，原图仍可直接重建");
  const targetLongEdge = Math.max(source.width, source.height) * 2;
  // schema1配方固定，避免未来自动估算变化使旧参考整份失效。
  return { scale: 4, tileSize: 256, tileOverlap: 32, targetLongEdge, detailWeight: 0, dejpeg: "on", bitDepth: 8, faceRestore: "identity", outputFormat: "png", outputDpi: 72, emitAssets: false };
}

/** 只查固定注册ID的在位路径；不调用可能下载的resolveLocalModel。 */
export async function installedVectorReferenceModels(signal: AbortSignal): Promise<{ upscale: string; dejpeg: string }> {
  const { modelFilePath, bundledModelPath } = await import("../localModelRegistry");
  const { exists } = await import("@tauri-apps/plugin-fs");
  const paths = {} as { upscale: string; dejpeg: string };
  for (const key of ["upscale", "dejpeg"] as const) {
    signal.throwIfAborted();
    const local = await modelFilePath(VECTOR_REFERENCE_MODELS[key]);
    const found = local && await exists(local) ? local : await bundledModelPath(VECTOR_REFERENCE_MODELS[key]);
    signal.throwIfAborted();
    if (!found) throw Error(`高清参考缺少在位模型 ${VECTOR_REFERENCE_MODELS[key]}，请先在模型管理中准备；本次不会自动下载`);
    paths[key] = found;
  }
  return paths;
}

/** 新字段损坏时拒绝整份草稿，避免旧参考在下一次保存时被静默裁掉。 */
export function normalizeVectorReference(value: unknown, source: VectorRebuildDraft["source"]): VectorRebuildReference | undefined {
  const raw=object(value);
  if (raw?.schemaVersion===2) return normalizeSourceImageReference(raw,source);
  const r = object(value), s = r && object(r.source), models = r && object(r.models), config = r && object(r.config), dejpeg = r && object(r.dejpeg);
  if (!r || !s || !models || !config || !dejpeg || r.schemaVersion !== 1 || typeof r.id !== "string" || !r.id || typeof r.src !== "string" || !r.src || !hash(r.hash)) return;
  if (!hash(s.hash) || s.hash !== source.hash || s.width !== source.width || s.height !== source.height || s.revision !== source.revision || !Number.isSafeInteger(s.revision) || Number(s.revision) < 0) return;
  if (r.width !== source.width * 2 || r.height !== source.height * 2 || Number(r.width) * Number(r.height) > 64_000_000 || r.requestedScale !== 2 || r.coordinateConvention !== "pixel-corner" || r.alpha !== "resampled") return;
  let expected: VectorGeneratedReference["config"];
  try { expected = vectorReferenceConfig(source); } catch { return; }
  if (Object.keys(config).length !== Object.keys(expected).length || Object.entries(expected).some(([key, v]) => config[key] !== v)) return;
  if ((models.upscale !== VECTOR_REFERENCE_MODELS.upscale && models.upscale !== "nomosuni-span-multijpg-fp32") || models.dejpeg !== VECTOR_REFERENCE_MODELS.dejpeg || models.verification !== "path-present-only") return;
  if (dejpeg.requested !== true || typeof dejpeg.observedSuccess !== "boolean" || (dejpeg.observedSuccess ? dejpeg.successEvent !== VECTOR_REFERENCE_DEJPG_SUCCESS : dejpeg.successEvent !== undefined)) return;
  const sx = Number(r.width) / source.width, sy = Number(r.height) / source.height;
  const forward = [sx, 0, 0, 0, sy, 0, 0, 0, 1], inverse = [1 / sx, 0, 0, 0, 1 / sy, 0, 0, 0, 1];
  if (![r.sourceToReference, r.referenceToSource].every((v, i) => Array.isArray(v) && v.length === 9 && Array.from(v).every((n, j) => n === (i ? inverse : forward)[j]))) return;
  if (r.createdAt !== undefined && (typeof r.createdAt !== "number" || !Number.isFinite(r.createdAt) || r.createdAt < 0)) return;
  return {
    schemaVersion: 1, id: r.id, src: r.src, hash: r.hash, width: Number(r.width), height: Number(r.height), ...(r.createdAt === undefined ? {} : { createdAt: r.createdAt as number }),
    source: { hash: source.hash, width: source.width, height: source.height, revision: source.revision }, requestedScale: 2, coordinateConvention: "pixel-corner", sourceToReference: forward, referenceToSource: inverse,
    alpha: "resampled", models: { ...VECTOR_REFERENCE_MODELS, upscale: models.upscale, verification: "path-present-only" }, config: expected,
    dejpeg: { requested: true, observedSuccess: dejpeg.observedSuccess, ...(dejpeg.observedSuccess ? { successEvent: VECTOR_REFERENCE_DEJPG_SUCCESS } : {}) },
  };
}

const identityMatrix=[1,0,0,0,1,0,0,0,1];
function normalizeSourceImageReference(r:Record<string,unknown>,source:VectorRebuildDraft["source"]):VectorSourceImageReference|undefined {
  const allowed=["schemaVersion","origin","id","src","hash","width","height","createdAt","source","requestedScale","coordinateConvention","sourceToReference","referenceToSource","alpha"],s=object(r.source);
  if (Object.keys(r).some(k=>!allowed.includes(k)) || !s || Object.keys(s).length!==4 || !["hash","width","height","revision"].every(k=>Object.prototype.hasOwnProperty.call(s,k)) || r.origin!=="source-original" || typeof r.id!=="string" || !r.id || r.id.length>512 || typeof r.src!=="string" || !r.src || !hash(r.hash)) return;
  if (!hash(source.hash) || !Number.isSafeInteger(source.width) || source.width<=0 || !Number.isSafeInteger(source.height) || source.height<=0 || source.width*source.height>64_000_000 || !Number.isSafeInteger(source.revision) || source.revision<0 || s.hash!==source.hash || s.width!==source.width || s.height!==source.height || s.revision!==source.revision || r.hash!==source.hash || r.width!==source.width || r.height!==source.height) return;
  if (r.requestedScale!==1 || r.coordinateConvention!=="pixel-corner" || r.alpha!=="original" || ![r.sourceToReference,r.referenceToSource].every(v=>Array.isArray(v)&&v.length===9&&Array.from(v).every((n,i)=>n===identityMatrix[i]))) return;
  if (r.createdAt!==undefined&&(typeof r.createdAt!=="number"||!Number.isFinite(r.createdAt)||r.createdAt<0)) return;
  return {schemaVersion:2,origin:"source-original",id:r.id,src:r.src,hash:r.hash,width:source.width,height:source.height,source:{hash:source.hash,width:source.width,height:source.height,revision:source.revision},requestedScale:1,coordinateConvention:"pixel-corner",sourceToReference:[...identityMatrix],referenceToSource:[...identityMatrix],alpha:"original",...(r.createdAt===undefined?{}:{createdAt:r.createdAt as number})};
}
/** 只由用户显式动作调用；复制现有原图绑定，不调用增强或模型。 */
export function createSourceImageReference(source:VectorRebuildDraft["source"],id=`source-reference-${crypto.randomUUID()}`):VectorSourceImageReference {
  const result=normalizeSourceImageReference({schemaVersion:2,origin:"source-original",id,src:source.src,hash:source.hash,width:source.width,height:source.height,source:{hash:source.hash,width:source.width,height:source.height,revision:source.revision},requestedScale:1,coordinateConvention:"pixel-corner",sourceToReference:identityMatrix,referenceToSource:identityMatrix,alpha:"original",createdAt:Date.now()},source);
  if (!result) throw Error("原图参考绑定无效，请重新读取原图"); return result;
}
