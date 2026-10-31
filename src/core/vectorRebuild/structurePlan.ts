/** 紧凑结构观察只用于后续审阅；不产生保护区或来源证书。 */
import type { VectorStructurePlan, VectorStructureSource } from "../types";

const shortText = (maxLength: number) => ({ type: "string", minLength: 1, maxLength });

/** 模型只回观察内容，来源、稳定ID和审批状态全部由程序绑定。 */
export const VECTOR_STRUCTURE_PLAN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["subject", "parts", "uncertain"],
  properties: {
    subject: shortText(160),
    parts: {
      type: "array", maxItems: 8,
      items: {
        type: "object", additionalProperties: false,
        required: ["name", "bbox", "preserve"],
        properties: {
          name: shortText(80),
          bbox: { type: "array", minItems: 4, maxItems: 4, items: { type: "number", minimum: 0, maximum: 1 } },
          preserve: { type: "array", maxItems: 6, items: shortText(160) },
        },
      },
    },
    uncertain: { type: "array", maxItems: 8, items: shortText(160) },
  },
} as const;

export const VECTOR_STRUCTURE_PLAN_SYSTEM = `只返回紧凑JSON：{"subject":"主体观察","parts":[{"name":"可见部件","bbox":[左,上,右,下],"preserve":["应保留的可见轮廓或姿态关系"]}],"uncertain":["无法确定的内容"]}。
只记录当前图像真实可见、可解释的主体和部件，不强造鸟或其他分类，不臆造遮挡后结构。bbox相对当前图片宽高归一化到0..1，必须正宽高，不是像素或宽高格式；框不等于精确蒙版或保护区。
subject最多160字；parts最多8项，name最多80字；每项preserve最多6条，每条最多160字；uncertain必须存在、最多8条，每条最多160字，没有具体未知时可为空。没有可靠部件时parts可为空，不捏造内容；观察始终仅是partial，不能宣称已识别全部细节或已保证身份/几何正确。
同名但位置不同的部件分别列出，不重复完全相同记录。不得返回source、hash、sourceHash、id、schemaVersion、coverage、审批标志或任何额外字段，不用Markdown围栏。`;

function fail(message: string): never {
  throw Error(`结构观察计划无效：${message}`);
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail(`${label}必须为对象`);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return fail(`${label}不是普通数据对象`);
  return value as Record<string, unknown>;
}

function ownValue(value: Record<string, unknown>, key: string, label: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) return fail(`${label}.${key}缺少数据字段`);
  return descriptor.value;
}

function exactRecord(value: unknown, keys: string[], label: string): Record<string, unknown> {
  const result = record(value, label), actual = Reflect.ownKeys(result);
  for (const key of keys) ownValue(result, key, label);
  const extra = actual.find(key => typeof key !== "string" || !keys.includes(key));
  if (extra !== undefined) return fail(`${label}.${String(extra)}为额外字段`);
  return result;
}

function text(value: unknown, max: number, label: string): string {
  if (typeof value !== "string" || value.length > max * 2 || [...value].length > max || !value.trim()) return fail(`${label}文本为空、类型错误或超预算`);
  return value.trim();
}

function list(value: unknown, max: number, label: string): unknown[] {
  if (!Array.isArray(value) || value.length > max) return fail(`${label}数组类型错误或超预算`);
  return value;
}

function texts(value: unknown, max: number, label: string): string[] {
  return Array.from(list(value, max, label), (item, index) => text(item, 160, `${label}[${index}]`));
}

function boundSource(source: VectorStructureSource): VectorStructureSource {
  const value = record(source, "source"), hash = ownValue(value, "hash", "source"), width = ownValue(value, "width", "source"), height = ownValue(value, "height", "source");
  if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) return fail("source.hash必须为有效SHA256");
  if (typeof width !== "number" || !Number.isSafeInteger(width) || width <= 0) return fail("source.width必须为正安全整数");
  if (typeof height !== "number" || !Number.isSafeInteger(height) || height <= 0) return fail("source.height必须为正安全整数");
  return { hash, width, height };
}

/** 输入字符串只做严格JSON解析；不猜围栏、不clamp、不裁条目或授予保护权限。 */
export function parseVectorStructurePlan(raw: string | unknown, source: VectorStructureSource): VectorStructurePlan {
  const bound = boundSource(source);
  let input: unknown = raw;
  if (typeof raw === "string") {
    if (raw.length > 32768) return fail("raw JSON文本超预算");
    try { input = JSON.parse(raw); } catch { return fail("raw不是有效JSON"); }
  }
  const plan = exactRecord(input, ["subject", "parts", "uncertain"], "plan");
  const subject = text(plan.subject, 160, "subject"), uncertain = texts(plan.uncertain, 8, "uncertain");
  const duplicates = new Set<string>();
  const parts = Array.from(list(plan.parts, 8, "parts"), (item, index): VectorStructurePlan["parts"][number] => {
    const label = `parts[${index}]`, part = exactRecord(item, ["name", "bbox", "preserve"], label);
    const name = text(part.name, 80, `${label}.name`), preserve = texts(part.preserve, 6, `${label}.preserve`), box = part.bbox;
    if (!Array.isArray(box) || box.length !== 4) return fail(`${label}.bbox必须为四个坐标`);
    const bbox = Array.from(box);
    if (!bbox.every(n => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1) || bbox[0] >= bbox[2] || bbox[1] >= bbox[3]) return fail(`${label}.bbox必须为有限归一化正面积坐标`);
    const duplicate = JSON.stringify([name, bbox, preserve]);
    if (duplicates.has(duplicate)) return fail(`${label}部件记录完全重复`);
    duplicates.add(duplicate);
    // ID仅在同一个冻结有序观察内稳定，不是跨模型身份；未来替换plan必须清旧选区。
    // 完整来源SHA隔离原图/参考图，不冒充图像真实性证明。
    return { id: `part-${bound.hash}-${index + 1}`, name, bbox: bbox as [number, number, number, number], preserve };
  });
  return { schemaVersion: 1, source: bound, subject, parts, uncertain, coverage: "partial", identityVerified: false, geometryApproved: false };
}
