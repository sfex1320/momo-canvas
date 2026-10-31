/** 结构校对只存部分观察与人工复核版次，不产生自动保护、来源或几何证书。 */
import type { VectorRebuildDraft, VectorStructureReview } from "../types";
import { parseVectorStructurePlan } from "./structurePlan";

type Source = VectorRebuildDraft["source"];
function record(value: unknown, required: string[], optional: string[] = []): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return;
  const keys = Reflect.ownKeys(value);
  if (keys.some(key => typeof key !== "string" || ![...required, ...optional].includes(key))) return;
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) return;
  }
  if (required.some(key => !keys.includes(key))) return;
  return value as Record<string, unknown>;
}
const revision = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n < Number.MAX_SAFE_INTEGER;
const sameSource = (a: VectorStructureReview["source"], b: Source): boolean => a.hash === b.hash && a.width === b.width && a.height === b.height && a.revision === b.revision;

/** 显式坏字段整份拒绝；调用者保留原记录，不裁掉后再保存。 */
export function normalizeVectorStructureReview(value: unknown, source: Source): VectorStructureReview | undefined {
  try {
    const review = record(value, ["schemaVersion", "source", "plan", "contentRevision"], ["reviewedRevision", "origin"]);
    const bound = review && record(review.source, ["hash", "width", "height", "revision"]);
    const stored = review && record(review.plan, ["schemaVersion", "source", "subject", "parts", "uncertain", "coverage", "identityVerified", "geometryApproved"]);
    if (!review || !bound || !stored || review.schemaVersion !== 1 || !revision(review.contentRevision) || !revision(bound.revision) || !sameSource(bound as VectorStructureReview["source"], source)) return;
    if (review.reviewedRevision !== undefined && review.reviewedRevision !== review.contentRevision) return;
    if (Object.prototype.hasOwnProperty.call(review, "reviewedRevision") && review.reviewedRevision === undefined) return;
    const origin = review.origin === undefined ? undefined : record(review.origin, ["kind", "model", "observedAt"]);
    if (Object.prototype.hasOwnProperty.call(review, "origin") && (!origin || origin.kind !== "local-ollama" || typeof origin.model !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$/.test(origin.model) || origin.model.includes("://") || !revision(origin.observedAt))) return;
    if (stored.schemaVersion !== 1 || stored.coverage !== "partial" || stored.identityVerified !== false || stored.geometryApproved !== false) return;
    const planSource = record(stored.source, ["hash", "width", "height"]);
    if (!planSource || planSource.hash !== source.hash || planSource.width !== source.width || planSource.height !== source.height || !Array.isArray(stored.parts)) return;
    const parts = stored.parts.map(part => {
      const p = record(part, ["id", "name", "bbox", "preserve"]);
      if (!p) throw Error("部件字段无效");
      return { name: p.name, bbox: p.bbox, preserve: p.preserve };
    });
    const plan = parseVectorStructurePlan({ subject: stored.subject, parts, uncertain: stored.uncertain }, source);
    if (plan.parts.some((part, i) => part.id !== (stored.parts as Record<string, unknown>[])[i].id)) return;
    return {
      schemaVersion: 1, source: { hash: source.hash, width: source.width, height: source.height, revision: source.revision }, plan,
      contentRevision: review.contentRevision,
      ...(review.reviewedRevision === undefined ? {} : { reviewedRevision: review.reviewedRevision as number }),
      ...(origin ? { origin: { kind: "local-ollama" as const, model: origin.model as string, observedAt: origin.observedAt as number } } : {}),
    };
  } catch { return; }
}

/** 任一编辑（包括数量、框、保留细节、未知项）生成新内容版次并清人工确认。 */
export function createVectorStructureReview(raw: unknown, source: Source, previous?: VectorStructureReview): VectorStructureReview {
  if (!revision(source.revision)) throw Error("结构校对来源版本无效");
  const plan = parseVectorStructurePlan(raw, source);
  const old = previous && sameSource(previous.source, source) ? normalizeVectorStructureReview(previous, source) : undefined;
  if (previous && sameSource(previous.source, source) && !old) throw Error("原结构校对记录无效，已保留原记录");
  if (old && old.contentRevision >= Number.MAX_SAFE_INTEGER - 1) throw Error("结构校对版次已达上限，已保留原记录");
  return { schemaVersion: 1, source: { ...plan.source, revision: source.revision }, plan, contentRevision: old ? old.contentRevision + 1 : 0 };
}

export function confirmVectorStructureReview(value: VectorStructureReview, source: Source): VectorStructureReview {
  const review = normalizeVectorStructureReview(value, source);
  if (!review) throw Error("结构校对记录与当前原图或版本不符，请重新校对");
  return { ...review, reviewedRevision: review.contentRevision };
}

/** 默认看所选候选自己的冻结参考；新独立参考由显式入口查看。 */
export function selectVectorReviewReference(draft: VectorRebuildDraft, independent = false) {
  const candidate = draft.candidates.find(c => c.id === draft.selectedCandidateId);
  const frozen = candidate?.referenceInput?.reference ?? candidate?.referenceRedraw?.reference;
  return {
    reference: independent ? draft.reference : frozen ?? draft.reference,
    kind: !independent && frozen ? "candidate" as const : "independent" as const,
    candidateHasNoReference: !!candidate && !frozen,
  };
}
