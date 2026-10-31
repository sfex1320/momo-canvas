/** 含素材工程包：只读取矢量记录显式引用的媒体，按原字节内嵌，复用momoflow资产表。 */
import { fetchBytes, localAssetPath } from "../services/assetFiles";
import { sha256Hex } from "./hash";
const MAX_FILE = 96 * 1024 * 1024;
const MAX_TOTAL = 256 * 1024 * 1024;
const record = (v: unknown): Record<string, unknown> | undefined => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : undefined;
function references(value: unknown, out: Set<string>, hashes: Map<string, Set<string>>): void {
  const add = (src: string, hash: unknown): void => {
    out.add(src);
    if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) throw new Error("矢量原图或候选缺少有效媒体哈希，请恢复原图并重新重建后完整导出");
    const expected = hashes.get(src) ?? new Set<string>(); expected.add(hash); hashes.set(src, expected);
  };
  const draft = record(value);
  if (!draft) return;
  for (const key of ["source", "host", "reference"]) {
    const src = record(draft[key])?.src;
    if (typeof src === "string" && src) add(src, record(draft[key])?.hash);
  }
  const textMasks = (value: unknown): void => {
    const plan = record(value);
    if (!plan || !Array.isArray(plan.items)) return;
    for (const item of plan.items) {
      const mask = record(record(item)?.glyphMask);
      if (mask && typeof mask.src === "string" && mask.src) add(mask.src, mask.hash);
    }
  };
  textMasks(draft.textRecovery);
  if (Array.isArray(draft.candidates)) for (const c of draft.candidates) {
    const preview = record(c)?.preview;
    if (typeof preview === "string" && preview) add(preview, record(c)?.previewHash);
    textMasks(record(c)?.textRecovery);
    for (const input of [record(c)?.referenceInput, record(c)?.referenceRedraw]) if (input !== undefined) {
      const reference = record(record(input)?.reference);
      if (!reference || typeof reference.src !== "string" || !reference.src) throw Error("候选缺少完整冻结参考，已停止媒体打包");
      add(reference.src, reference.hash);
    }
  }
}
function dataUrl(bytes: Uint8Array, mime: string): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return `data:${mime};base64,${btoa(binary)}`;
}
/** 不修改输入；缺失的矢量原图/预览阻断导出，不能交付悄悄丢素材的工程。 */
export async function inlineVectorMedia<T>(shape: T): Promise<T> {
  const sources = new Set<string>();
  const hashes = new Map<string, Set<string>>();
  const verify = async (src: string, bytes: Uint8Array): Promise<void> => {
    const expected = hashes.get(src)!;
    if (expected.size !== 1 || !expected.has(await sha256Hex(bytes))) throw new Error("矢量工程媒体内容与创建时哈希不符，已停止导出，请重新重建");
  };
  const gather = (v: unknown): void => {
    if (Array.isArray(v)) { for (const item of v) gather(item); return; }
    const obj = record(v); if (!obj) return;
    if (obj.vectorRebuild) references(obj.vectorRebuild, sources, hashes);
    if (Array.isArray(obj.vectorRebuildHistory)) for (const old of obj.vectorRebuildHistory) references(old, sources, hashes);
    for (const [key, item] of Object.entries(obj)) if (key !== "vectorRebuild" && key !== "vectorRebuildHistory") gather(item);
  };
  gather(shape);
  const aliases = new Map<string, string>();
  let total = 0;
  for (const src of sources) {
    if (src.startsWith("data:")) {
      const comma = src.indexOf(",");
      if (!/^data:image\/[a-z0-9.+-]+;base64,/i.test(src) || comma < 0) throw new Error("矢量工程图片不是可保留原字节的base64媒体");
      const size = Math.ceil((src.length - comma - 1) * 0.75);
      total += size;
      if (!size || size > MAX_FILE || total > MAX_TOTAL) throw new Error("矢量工程内嵌媒体超过预算");
      const binary = atob(src.slice(comma + 1));
      await verify(src, Uint8Array.from(binary, (c) => c.charCodeAt(0)));
      continue;
    }
    // 分享包不能因读取旧记录而隐式访问任意外部服务。
    const local = localAssetPath(src);
    if (!src.startsWith("blob:") && (!local || !/^[a-z]:[\\/]/i.test(local))) throw new Error("矢量工程含外部媒体：只读取本机盘符文件，网络地址或共享路径须先保存到本机");
    const { bytes, mime } = await fetchBytes(src);
    total += bytes.length;
    if (!bytes.length || bytes.length > MAX_FILE || total > MAX_TOTAL) throw new Error("矢量工程媒体为空或超过单图96MB/总计256MB预算");
    await verify(src, bytes);
    aliases.set(src, dataUrl(bytes, /^image\/[a-z0-9.+-]+$/i.test(mime) ? mime : "application/octet-stream"));
  }
  const addressKeys = new Set(["src", "preview", "result", "results", "img", "referenceImages", "thumb", "resultUrl", "resultUrls"]);
  const replace = (v: unknown, key = ""): unknown => {
    if (typeof v === "string") return addressKeys.has(key) ? aliases.get(v) ?? v : v;
    if (Array.isArray(v)) return v.map((item) => replace(item, key));
    const obj = record(v);
    return obj ? Object.fromEntries(Object.entries(obj).map(([name, item]) => [name, replace(item, name)])) : v;
  };
  return replace(shape) as T;
}
