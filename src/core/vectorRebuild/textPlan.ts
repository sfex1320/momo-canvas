/** 文字恢复的可保存草稿与可执行前置条件；OCR框不具有擦字权限。 */
import type { PosterText, VectorTextItem, VectorTextPlan } from "../types";

type Source = { hash: string; width: number; height: number };
const hash = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const record = (v: unknown): Record<string, unknown> | undefined => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : undefined;
const finite = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const textString = (v: unknown, max: number): v is string => typeof v === "string" && [...v].length <= max;
const defined = <T extends Record<string, unknown>>(v: T): T => Object.fromEntries(Object.entries(v).filter(([, value]) => value !== undefined)) as T;

/** 与fetchBytes的单次URL解码语义一致；asset外观不能绕过本机盘符限制。 */
function maskSource(src:string):boolean {
  if(/^data:image\/png;base64,[a-z0-9+/]*={0,2}$/i.test(src))return true;
  try {
    const u=new URL(src);
    if(!((u.protocol==="http:"&&u.hostname==="asset.localhost")||(u.protocol==="asset:"&&u.hostname==="localhost"))||u.username||u.password||u.port||u.search||u.hash)return false;
    let path=decodeURIComponent(u.pathname);
    if(/^\/[a-z]:[\\/]/i.test(path))path=path.slice(1);
    return /^[a-z]:[\\/]/i.test(path)&&!/[\u0000-\u001f\u007f]/.test(path);
  }catch{return false;}
}

function normalizeText(v: unknown, source: Source): PosterText | undefined {
  const t = record(v);
  if (!t || !textString(t.id, 80) || !t.id || !textString(t.rawText, 4096) || !textString(t.confirmedText, 4096)) return;
  if (!textString(t.fontPostScriptName, 256) || !["editable", "raster-preserved"].includes(String(t.mode))) return;
  const box = t.sourceBox;
  if (!Array.isArray(box) || box.length !== 4 || !box.every((n) => finite(n, 0, 16384)) || box[2] < 1 || box[3] < 1 || box[0] + box[2] > source.width || box[1] + box[3] > source.height) return;
  const polygon = t.sourcePolygon;
  if (!Array.isArray(polygon) || polygon.length !== 4 || !polygon.every((p) => Array.isArray(p) && p.length === 2 && finite(p[0], 0, source.width) && finite(p[1], 0, source.height))) return;
  const transform = t.transform;
  if (!Array.isArray(transform) || transform.length !== 6 || !transform.every((n) => finite(n, -10000, 10000)) || Math.abs(transform[0] * transform[3] - transform[1] * transform[2]) < 1e-6) return;
  if (!finite(t.fontSizePx, 0.01, 4096) || !finite(t.lineHeightPx, 0.01, 8192) || !finite(t.letterSpacingPx, -4096, 4096) || !finite(t.baselinePx, -100000, 100000) || !finite(t.rotationDeg, -360, 360)) return;
  if (typeof t.color !== "string" || !/^#[a-f0-9]{6}$/i.test(t.color) || !["left", "center", "right"].includes(String(t.align))) return;
  if (t.fontFamily !== undefined && !textString(t.fontFamily, 256)) return;
  if (t.fontWeight !== undefined && (!Number.isInteger(t.fontWeight) || !finite(t.fontWeight, 1, 1000))) return;
  if (t.fontStyle !== undefined && !["normal", "italic"].includes(String(t.fontStyle))) return;
  if (t.confidence !== null && t.confidence !== undefined && !finite(t.confidence, 0, 1)) return;
  return defined({
    id: t.id, rawText: t.rawText, confirmedText: t.confirmedText, confirmed: t.confirmed === true,
    sourceBox: [...box], sourcePolygon: polygon.map((p) => [...p]), confidence: t.confidence ?? null,
    fontPostScriptName: t.fontPostScriptName, fontFamily: t.fontFamily, fontWeight: t.fontWeight, fontStyle: t.fontStyle,
    fontSizePx: t.fontSizePx, lineHeightPx: t.lineHeightPx, letterSpacingPx: t.letterSpacingPx,
    color: t.color, align: t.align, rotationDeg: t.rotationDeg, baselinePx: t.baselinePx,
    transform: [...transform], mode: t.mode, fontConfirmed: t.fontConfirmed === true,
    oldPixelsCleared: typeof t.oldPixelsCleared === "boolean" ? t.oldPixelsCleared : undefined,
  }) as PosterText;
}

/** 非法新字段使整个计划不可用，不能悄悄裁掉一条文字后保存成已修复。 */
export function normalizeVectorTextPlan(value: unknown, source: Source): VectorTextPlan | undefined {
  const p = record(value);
  if (!p || p.schemaVersion !== 1 || !hash(p.sourceHash) || p.sourceHash !== source.hash || !Array.isArray(p.items) || p.items.length > 24 || typeof p.enabled !== "boolean") return;
  const items: VectorTextItem[] = [];
  const ids = new Set<string>();
  let characters = 0, maskCharacters = 0;
  for (const raw of p.items) {
    const i = record(raw), text = i && normalizeText(i.text, source);
    if (!i || !text || ids.has(text.id)) return;
    ids.add(text.id); characters += [...text.confirmedText].length;
    if (characters > 16384 || typeof i.background !== "string" || !/^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(i.background)) return;
    let glyphMask: VectorTextItem["glyphMask"];
    if (i.glyphMask !== undefined) {
      const mask = record(i.glyphMask);
      if (!mask || typeof mask.src !== "string" || !hash(mask.hash) || mask.src.length > 5_600_000) return;
      // 新字形蒙版不会因打开旧工程而读取外部站点或网络共享。
      if (!maskSource(mask.src)) return;
      maskCharacters += mask.src.length;
      if (maskCharacters > 22_400_000) return;
      glyphMask = { src: mask.src, hash: mask.hash };
    }
    if (i.fontHash !== undefined && !hash(i.fontHash)) return;
    items.push(defined({ text, glyphMask, background: i.background, maskConfirmed: i.maskConfirmed === true, backgroundConfirmed: i.backgroundConfirmed === true, fontLicenseConfirmed: i.fontLicenseConfirmed === true, fontHash: i.fontHash }));
  }
  return { schemaVersion: 1, sourceHash: p.sourceHash, enabled: p.enabled, items };
}

/** 字体安装/字形覆盖、真实mask像素及纯色补底还由native再次独立验证。 */
export function assertVectorTextReady(plan: VectorTextPlan, source: Source): void {
  const p = normalizeVectorTextPlan(plan, source);
  if (!p || !p.enabled) throw Error("文字恢复方案无效或尚未启用");
  const editable = p.items.filter((i) => i.text.mode === "editable");
  if (!editable.length) throw Error("请先选择需要恢复的文字；艺术字保留原像素");
  for (const i of editable) {
    if (!i.text.confirmed || !i.text.confirmedText.trim()) throw Error(`请先校对文字「${i.text.id}」正文`);
    if (!i.text.fontConfirmed || !i.text.fontPostScriptName || !i.fontLicenseConfirmed) throw Error(`请先确认「${i.text.id}」的本机字体及用途`);
    if (!i.glyphMask || !i.maskConfirmed) throw Error(`请先提供并检查「${i.text.id}」的独立字形蒙版，OCR框不能代替字形`);
    if (!i.backgroundConfirmed) throw Error(`请先确认「${i.text.id}」字形下的纯色背景，复杂图形不能猜测补全`);
    const q = i.text.sourcePolygon;
    if (Math.abs(q[0][0] + q[2][0] - q[1][0] - q[3][0]) > 1e-6 || Math.abs(q[0][1] + q[2][1] - q[1][1] - q[3][1]) > 1e-6) throw Error("透视或不规则文字需保留原像素，当前只支持水平/旋转的仿射排字");
  }
}

type ItemPatch = Partial<Omit<VectorTextItem, "text">> & { text?: Partial<PosterText> };
export function patchVectorTextItem(plan: VectorTextPlan, id: string, patch: ItemPatch): VectorTextPlan {
  const next = structuredClone(plan), i = next.items.find((v) => v.text.id === id);
  if (!i) throw Error("文字条目已变化，请重新选择");
  const old = i.text;
  const text = { ...old, ...patch.text };
  Object.assign(i, patch, { text });
  if (text.confirmedText !== old.confirmedText) { text.confirmed = false; delete i.fontHash; }
  if (text.fontPostScriptName !== old.fontPostScriptName) { text.fontConfirmed = false; i.fontLicenseConfirmed = false; delete i.fontHash; }
  if (JSON.stringify(text.sourceBox) !== JSON.stringify(old.sourceBox) || JSON.stringify(text.sourcePolygon) !== JSON.stringify(old.sourcePolygon)) {
    delete i.glyphMask; i.maskConfirmed = false; i.backgroundConfirmed = false;
  } else if (patch.glyphMask && JSON.stringify(patch.glyphMask) !== JSON.stringify(plan.items.find((v) => v.text.id === id)?.glyphMask)) {
    i.maskConfirmed = false; i.backgroundConfirmed = false;
  }
  if (i.background !== plan.items.find((v) => v.text.id === id)?.background) i.backgroundConfirmed = false;
  return next;
}
