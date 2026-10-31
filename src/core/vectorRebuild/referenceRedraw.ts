/** 人工对应点约束的线稿候选：独立正背面仿射，解析求交后精确分割Bezier。 */
import type { VectorRebuildObject, VectorRebuildQuality, VectorReferenceRedrawPlan, VectorRedrawPoint, VectorRedrawCurve } from "../types";
type P = VectorRedrawPoint;
type C = VectorRedrawCurve;
type A = [number, number, number, number, number, number];
type Identity = { hash: string; width: number; height: number; revision?: number };
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && Math.abs(x) <= 1e7;
const point = (p: unknown): p is P => Array.isArray(p) && p.length === 2 && p.every(finite);
const same = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-8;
const mix = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const tx = (a: A, p: P): P => [a[0] * p[0] + a[2] * p[1] + a[4], a[1] * p[0] + a[3] * p[1] + a[5]];
const at = (c: C, t: number): P => { const a = mix(c[0], c[1], t), b = mix(c[1], c[2], t), d = mix(c[2], c[3], t); return mix(mix(a, b, t), mix(b, d, t), t); };
function split(c: C, t: number): [C, C] {
  const a = mix(c[0], c[1], t), b = mix(c[1], c[2], t), d = mix(c[2], c[3], t), e = mix(a, b, t), f = mix(b, d, t), p = mix(e, f, t);
  return [[c[0], a, e, p], [p, f, d, c[3]]];
}
const interval = (c: C, a: number, b: number): C => a === 0 ? split(c, b)[0] : split(split(c, a)[1], (b - a) / (1 - a))[0];
function solve(matrix: number[][], rhs: number[]): number[] {
  const rows = matrix.map((r, i) => [...r, rhs[i]]);
  const scale = Math.max(...rows.flatMap(r => r.slice(0, 3).map(Math.abs)));
  for (let i = 0; i < 3; i++) {
    let best = i; for (let j = i + 1; j < 3; j++) if (Math.abs(rows[j][i]) > Math.abs(rows[best][i])) best = j;
    if (Math.abs(rows[best][i]) <= Math.max(1e-12, scale * 1e-12)) throw Error("对应点退化或共线，无法拟合仿射");
    [rows[i], rows[best]] = [rows[best], rows[i]];
    const v = rows[i][i]; for (let k = i; k < 4; k++) rows[i][k] /= v;
    for (let j = 0; j < 3; j++) if (j !== i) { const w = rows[j][i]; for (let k = i; k < 4; k++) rows[j][k] -= w * rows[i][k]; }
  }
  return rows.map(r => r[3]);
}
export function fitRedrawAffine(pairs: { model: P; reference: P }[]) {
  if (!Array.isArray(pairs) || pairs.length < 3 || pairs.length > 64 || pairs.some(p => !p || !point(p.model) || !point(p.reference))) throw Error("正背面分别需要3～64对有限对应点");
  // 中心化避免大坐标平移破坏条件数；求解的是各对象自己的投影。
  const center = pairs.reduce<P>((s, p) => [s[0] + p.model[0] / pairs.length, s[1] + p.model[1] / pairs.length], [0, 0]);
  const rows = pairs.map(p => [p.model[0] - center[0], p.model[1] - center[1], 1]);
  const n = [0, 1, 2].map(i => [0, 1, 2].map(j => rows.reduce((s, r) => s + r[i] * r[j], 0)));
  const x = solve(n, [0, 1, 2].map(i => rows.reduce((s, r, j) => s + r[i] * pairs[j].reference[0], 0)));
  const y = solve(n, [0, 1, 2].map(i => rows.reduce((s, r, j) => s + r[i] * pairs[j].reference[1], 0)));
  const matrix: A = [x[0], y[0], x[1], y[1], x[2] - x[0] * center[0] - x[1] * center[1], y[2] - y[0] * center[0] - y[1] * center[1]];
  if (Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]) < 1e-10) throw Error("投影退化，正背面不能压成一条线");
  const residualsPx = pairs.map(p => { const q = tx(matrix, p.model); return Math.hypot(q[0] - p.reference[0], q[1] - p.reference[1]); });
  return { matrix, residualsPx, maxResidualPx: Math.max(...residualsPx) };
}
/** 三次多项式在[0,1]的全部根：导数分区加二分，窄遮挡不依赖固定采样。 */
function roots(co: number[]): number[] {
  const [a, b, c, d] = co, eps = 1e-10, cuts = [0, 1];
  if (Math.abs(a) > eps) { const disc = 4 * b * b - 12 * a * c; if (disc >= 0) for (const s of [-1, 1]) { const t = (-2 * b + s * Math.sqrt(disc)) / (6 * a); if (t > 0 && t < 1) cuts.push(t); } }
  else if (Math.abs(b) > eps) { const t = -c / (2 * b); if (t > 0 && t < 1) cuts.push(t); }
  cuts.sort((u, v) => u - v); const f = (t: number) => ((a * t + b) * t + c) * t + d, found: number[] = [];
  for (const t of cuts) if (Math.abs(f(t)) < eps) found.push(t);
  for (let i = 0; i + 1 < cuts.length; i++) {
    let lo = cuts[i], hi = cuts[i + 1]; if (f(lo) * f(hi) >= 0) continue;
    for (let j = 0; j < 55; j++) { const mid = (lo + hi) / 2; if (f(lo) * f(mid) <= 0) hi = mid; else lo = mid; }
    found.push((lo + hi) / 2);
  }
  return found;
}
const cross = (a: P, b: P) => a[0] * b[1] - a[1] * b[0];
async function inside(p: P, rings: P[][], signal?: AbortSignal): Promise<boolean> {
  let hit = false, processed = 0;
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    if (++processed % 512 === 0) { await new Promise<void>(resolve => setTimeout(resolve, 0)); signal?.throwIfAborted(); }
    const a = ring[i], b = ring[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}
async function visible(c: C, masks: { rings: P[][] }[], work: { used: number }, signal?: AbortSignal): Promise<C[]> {
  const cuts = [0, 1]; let processed = 0;
  for (const mask of masks) for (const ring of mask.rings) for (let j = 0; j < ring.length; j++) {
    if (++processed % 512 === 0) { await new Promise<void>(resolve => setTimeout(resolve, 0)); signal?.throwIfAborted(); }
    signal?.throwIfAborted();
    const a = ring[j], b = ring[(j + 1) % ring.length], edge: P = [b[0] - a[0], b[1] - a[1]], len = edge[0] ** 2 + edge[1] ** 2;
    if (len < 1e-16) throw Error("遮挡轮廓含重复边点");
    const v = c.map(p => cross([p[0] - a[0], p[1] - a[1]], edge));
    const co = [-v[0] + 3 * v[1] - 3 * v[2] + v[3], 3 * v[0] - 6 * v[1] + 3 * v[2], -3 * v[0] + 3 * v[1], v[0]];
    if (co.every(value => Math.abs(value) < 1e-10)) {
      const projection = c.map(p => ((p[0] - a[0]) * edge[0] + (p[1] - a[1]) * edge[1]) / len);
      if (Math.max(...projection) >= 0 && Math.min(...projection) <= 1) throw Error("可见边与遮挡边共线重叠，前后关系不明确，请校准后重试");
    }
    for (const t of roots(co)) { const p = at(c, t), u = ((p[0] - a[0]) * edge[0] + (p[1] - a[1]) * edge[1]) / len; if (u >= -1e-9 && u <= 1 + 1e-9) cuts.push(t); }
  }
  cuts.sort((a, b) => a - b); const unique = cuts.filter((t, i) => i === 0 || t - cuts[i - 1] > 1e-10), output: C[] = [];
  // 每个区间的evenodd分类同样遍历遮挡边，不能只预算求根而遗漏二次工作量。
  const maskEdges = masks.reduce((sum, mask) => sum + mask.rings.reduce((n, ring) => n + ring.length, 0), 0);
  work.used += Math.max(0, unique.length - 1) * maskEdges;
  if (work.used > 200_000) throw Error("可见边求交与区间分类总工作预算超过200000，请缩小校准范围");
  for (let i = 0; i + 1 < unique.length; i++) {
    if (i % 8 === 0) { await new Promise<void>(resolve => setTimeout(resolve, 0)); signal?.throwIfAborted(); }
    const a = unique[i], b = unique[i + 1]; let blocked = false;
    if (b - a <= 1e-10) continue;
    for (const mask of masks) if (await inside(at(c, (a + b) / 2), mask.rings, signal)) { blocked = true; break; }
    if (!blocked) output.push(interval(c, a, b));
  }
  return output;
}
function contours(geometry: VectorReferenceRedrawPlan["objects"][number]["geometry"]): { closed: boolean; segments: C[] }[] {
  if (!geometry || typeof geometry !== "object") throw Error("缺少明确图元或Bezier母版");
  let result: { closed: boolean; segments: C[] }[];
  if (geometry.kind === "rectangle") {
    const { x, y, width, height } = geometry; if (![x, y, width, height].every(finite) || width <= 0 || height <= 0) throw Error("矩形尺寸无效");
    const p: P[] = [[x, y], [x + width, y], [x + width, y + height], [x, y + height]];
    result = [{ closed: true, segments: p.map((a, i) => { const b = p[(i + 1) % 4]; return [a, a, b, b]; }) }];
  } else if (geometry.kind === "bezier") result = geometry.contours;
  else throw Error("首版只支持矩形与显式连续三次Bezier；不猜测未知图元");
  if (!Array.isArray(result) || !result.length || result.length > 64) throw Error("轮廓数量超限");
  let count = 0;
  for (const ring of result) {
    if (typeof ring.closed !== "boolean" || !Array.isArray(ring.segments) || !ring.segments.length) throw Error("轮廓必须明确开闭");
    for (const [i, c] of ring.segments.entries()) { if (!Array.isArray(c) || c.length !== 4 || !c.every(point)) throw Error("Bezier控制点无效"); if (i && !same(ring.segments[i - 1][3], c[0])) throw Error("Bezier存在断笔，不能静默连线"); }
    if (ring.closed && !same(ring.segments[0][0], ring.segments[ring.segments.length - 1][3])) throw Error("闭合轮廓端点不一致");
    count += ring.segments.length;
  }
  if (count > 512) throw Error("单对象512段预算已耗尽");
  return result;
}
const paint = (v: unknown): v is string => typeof v === "string" && /^(none|#[\da-fA-F]{6}|#[\da-fA-F]{8})$/.test(v);
const keys = (value: object, allowed: string[], message: string) => { if (Object.keys(value).some(k => !allowed.includes(k))) throw Error(message); };
const identity = (expected: Identity, actual: Identity, name: string) => { if (!expected || !/^[a-f0-9]{64}$/.test(expected.hash) || expected.hash !== actual.hash || expected.width !== actual.width || expected.height !== actual.height || (actual.revision !== undefined && expected.revision !== actual.revision)) throw Error(`${name}身份或版本不符，拒绝改绑`); };
export function assertReferenceRedrawAllowed(draft: { protectedRegions: unknown[]; config: { lockedPalette: string[] }; textRecovery?: { enabled: boolean } }) {
  if (draft.protectedRegions.length) throw Error("参考重绘首版尚不支持保护框，请沿用受约束路线");
  if (draft.config.lockedPalette.length) throw Error("参考重绘不执行锁色约束，请沿用受约束路线");
  if (draft.textRecovery?.enabled) throw Error("参考重绘首版不支持文字恢复，请沿用原路线");
}
export async function buildReferenceRedraw(input: unknown, source: Identity, reference: Identity, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (!input || typeof input !== "object" || Array.isArray(input)) throw Error("校准JSON无效");
  const p = structuredClone(input) as VectorReferenceRedrawPlan;
  keys(p, ["schemaVersion", "source", "reference", "referenceToSource", "maxResidualPx", "objects"], "校准含未支持字段；透视或其他投影不能静默降级仿射");
  if (p.schemaVersion !== 1) throw Error("校准版本不支持");
  identity(p.source, source, "原图"); identity(p.reference, reference, "参考");
  if (Math.max(source.width, source.height) > 16384 || source.width <= 0 || source.height <= 0) throw Error("源尺寸超出预算");
  if (!Array.isArray(p.referenceToSource) || p.referenceToSource.length !== 6 || !p.referenceToSource.every(finite) || Math.abs(p.referenceToSource[0] * p.referenceToSource[3] - p.referenceToSource[1] * p.referenceToSource[2]) < 1e-10) throw Error("只支持显式6数仿射；透视或退化映射未支持");
  if (!finite(p.maxResidualPx) || p.maxResidualPx <= 0 || p.maxResidualPx > 2) throw Error("对应点残差上限须为0～2参考像素");
  if (!Array.isArray(p.objects) || !p.objects.length || p.objects.length > 16) throw Error("需要1～16个明确对象");
  const objects: VectorRebuildObject[] = [], reports: { id: string; front: ReturnType<typeof fitRedrawAffine>; back?: ReturnType<typeof fitRedrawAffine> }[] = [], ids = new Set<string>();
  const work = { used: 0 };
  const f = (n: number) => Number(n.toFixed(8)).toString();
  const segment = (c: C) => `C${c.slice(1).map(p => p.map(f).join(" ")).join(" ")}`;
  const single = (c: C) => `M${c[0].map(f).join(" ")}${segment(c)}`;
  for (const object of p.objects) {
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    signal?.throwIfAborted();
    if (!object || !/^[A-Za-z][\w-]{0,63}$/.test(object.id) || ids.has(object.id)) throw Error("对象ID无效或重复"); ids.add(object.id);
    keys(object, ["id", "geometry", "master", "front", "back", "planar", "joins", "style", "occluders"], "对象含未支持字段或投影，请校准为明确仿射数据");
    const rings = contours(object.geometry);
    if (object.geometry.kind === "bezier" && !object.master) throw Error("显式Bezier必须声明母版版本、内容SHA及形状核对");
    if (object.master) {
      if (!object.master.id || !object.master.version || object.master.shapeConfirmed !== true) throw Error("母版版本与形状尚未声明核对");
      const bytes = new TextEncoder().encode(JSON.stringify(object.geometry));
      const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join(""); signal?.throwIfAborted();
      if (digest !== object.master.sha256) throw Error("母版实际路径SHA不符，名称相同不能替换");
    }
    const front = fitRedrawAffine(object.front), back = object.planar === false ? fitRedrawAffine(object.back!) : undefined;
    if (typeof object.planar !== "boolean" || (object.planar && object.back !== undefined)) throw Error("须明确平面或正背面；不推测厚度");
    if (front.maxResidualPx > p.maxResidualPx || (back && back.maxResidualPx > p.maxResidualPx)) throw Error(`对象${object.id}对应点残差超限`);
    const style = object.style;
    if (!style || !paint(style.fill) || !paint(style.stroke) || !finite(style.strokeWidth) || style.strokeWidth < 0 || style.strokeWidth > 100 || !finite(style.opacity) || style.opacity < 0 || style.opacity > 1) throw Error("填充、描边或透明度无效");
    keys(style, ["fill", "stroke", "strokeWidth", "opacity"], "首版仅支持明确butt线帽；不支持其他样式字段");
    const masks = object.occluders;
    if (!Array.isArray(masks) || masks.length > 32 || masks.some(m => !m || !Array.isArray(m.rings) || !m.rings.length || m.rings.length > 32 || m.rings.some(r => !Array.isArray(r) || r.length < 3 || r.length > 128 || !r.every(point)) || (m.targets !== undefined && (!Array.isArray(m.targets) || !m.targets.length || m.targets.some(t => !["front", "back", "join"].includes(t)))))) throw Error("遮挡须为已校准的多边形复合环和front/back/join目标，数量超限或坐标无效");
    if (style.fill !== "none" && (!object.planar || masks.length || rings.some(r => !r.closed))) throw Error("首版填充只支持无外部遮挡的闭合平面；开放裁切段不能伪造填充");
    if (!Array.isArray(object.joins) || object.joins.length > 128 || !object.joins.every(point) || (object.planar && object.joins.length)) throw Error("连接点须显式提供；平面不能存在厚度连线");
    const edges = masks.reduce((sum, mask) => sum + mask.rings.reduce((n, ring) => n + ring.length, 0), 0);
    work.used += (rings.reduce((sum, ring) => sum + ring.segments.length, 0) * (back ? 2 : 1) + object.joins.length) * edges;
    if (work.used > 200_000) throw Error("可见边求交与区间分类总工作预算超过200000，请缩小校准范围");
    reports.push({ id: object.id, front, ...(back ? { back } : {}) });
    const map = (a: A, c: C) => c.map(q => tx(p.referenceToSource, tx(a, q))) as C;
    const sourceMasks = masks.map(m => ({ targets: m.targets, rings: m.rings.map(r => r.map(q => tx(p.referenceToSource, q))) }));
    const emit = (id: string, path: string, fill = "none") => { if (objects.length >= 5000) throw Error("可见边5000段预算已耗尽"); objects.push({ id, tag: "path", path, fill, fillRule: "evenodd", stroke: style.stroke, strokeWidth: style.strokeWidth, strokeLinecap: "butt", strokeLinejoin: "round", opacity: style.opacity }); };
    for (const [side, fit] of [["back", back], ["front", front]] as const) {
      if (!fit) continue;
      if (style.fill !== "none") { emit(`${object.id}-${side}-fill`, rings.map(r => { const curves = r.segments.map(c => map(fit.matrix, c)); return `M${curves[0][0].map(f).join(" ")}${curves.map(segment).join("")}Z`; }).join(" "), style.fill); continue; }
      let count = 0, processed = 0;
      for (const r of rings) {
        const groups: C[][] = [];
        for (const c of r.segments) {
          if (++processed % 8 === 0) { await new Promise<void>(resolve => setTimeout(resolve, 0)); signal?.throwIfAborted(); }
          for (const v of await visible(map(fit.matrix, c), sourceMasks.filter(m => !m.targets || m.targets.includes(side)), work, signal)) {
            const previous = groups[groups.length - 1];
            if (previous && same(previous[previous.length - 1][3], v[0])) previous.push(v); else groups.push([v]);
          }
        }
        if (r.closed && groups.length > 1 && same(groups[groups.length - 1][groups[groups.length - 1].length - 1][3], groups[0][0][0])) groups[0] = [...groups.pop()!, ...groups[0]];
        for (const group of groups) emit(`${object.id}-${side}-${count++}`, `M${group[0][0].map(f).join(" ")}${group.map(segment).join("")}${same(group[0][0], group[group.length - 1][3]) ? "Z" : ""}`);
      }
    }
    if (back) for (const [i, q] of object.joins.entries()) {
      if (i % 8 === 0) { await new Promise<void>(resolve => setTimeout(resolve, 0)); signal?.throwIfAborted(); }
      const a = tx(p.referenceToSource, tx(front.matrix, q)), b = tx(p.referenceToSource, tx(back.matrix, q));
      for (const [j, c] of (await visible([a, a, b, b], sourceMasks.filter(m => !m.targets || m.targets.includes("join")), work, signal)).entries()) emit(`${object.id}-join-${i}-${j}`, single(c));
    }
  }
  signal?.throwIfAborted();
  if (!objects.length) throw Error("所有路径均被遮挡，没有可使用输出");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${source.width}" height="${source.height}" viewBox="0 0 ${source.width} ${source.height}">${objects.map(o => `<path id="${o.id}" d="${o.path}" fill="${o.fill}" fill-rule="evenodd" stroke="${o.stroke}" stroke-width="${o.strokeWidth}" stroke-linecap="butt" stroke-linejoin="round" opacity="${o.opacity}"/>`).join("")}</svg>`;
  const quality: VectorRebuildQuality = { status: "NEEDS_REVIEW", profile: "reference-calibrated-affine-v1", issues: [{ code: "REFERENCE_REDRAW_CANDIDATE", message: "人工校准线稿候选：对应点误差不代表主体、遮挡或完整几何已获批准" }] };
  return { svg, objects, reports, calibration: p, quality };
}
