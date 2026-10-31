/**
 * 线稿笔画中心亚像素测量（参考重绘人工校准的精测工具）。
 *
 * 只读像素：给定人工点选的近似位置和该处笔画的预期方向，沿法向截面找笔画亮度峰，
 * 输出笔画中心线上的亚像素坐标。不估计单应、不读母版坐标值、不改任何门。
 * 双线（前后边仅相隔数像素并合）只按调用方给出的明确面内/面外规则取峰；
 * 没有规则、三峰以上或峰不足时一律返回未知，绝不猜测。
 */
export type Point = [number, number];

export interface StrokeRaster {
  width: number;
  height: number;
  /** 已按笔画极性归一的亮度：笔画处为高值。 */
  value: Float32Array;
}

export interface StrokeMeasureOptions {
  /** 以预测位置为中心的法向搜索半宽（像素）。 */
  windowPx?: number;
  /** 视为同一笔画双线（前后边并合）的峰间距范围。 */
  doubleGapPx?: [number, number];
  /** 截面沿笔画方向平均的半长（像素），抑制压缩块噪声。 */
  alongHalfPx?: number;
  /** 峰相对背景的最小亮度差。 */
  minContrast?: number;
  signal?: AbortSignal;
}

export interface ProfilePeak { offset: number; strength: number }

export type PeakChoice =
  | { status: "single" | "single-nearest" | "double-interior" | "double-exterior"; offset: number; peaks: ProfilePeak[] }
  | { status: "no-stroke" | "ambiguous"; offset: null; peaks: ProfilePeak[] };

const MAX_RASTER_PIXELS = 64_000_000;
const MAX_SAMPLES = 2048;
const PROFILE_STEP = 0.25;
const DEFAULTS = { windowPx: 3, doubleGapPx: [2, 6] as [number, number], alongHalfPx: 1.5, minContrast: 18 };

function abortError(): Error {
  const error = new Error("操作已取消");
  error.name = "AbortError";
  return error;
}
function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}
function finitePoint(p: Point, label: string): void {
  if (!Array.isArray(p) || p.length !== 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) throw new Error(`${label}须为有限二维点`);
}
function unit(v: Point, label: string): Point {
  const length = Math.hypot(v[0], v[1]);
  if (!Number.isFinite(length) || length <= 1e-12) throw new Error(`${label}方向退化`);
  return [v[0] / length, v[1] / length];
}
const add = (a: Point, b: Point, s = 1): Point => [a[0] + s * b[0], a[1] + s * b[1]];
const dot = (a: Point, b: Point): number => a[0] * b[0] + a[1] * b[1];
const perp = (d: Point): Point => [-d[1], d[0]];

/** RGBA→笔画亮度；polarity=1 表示亮笔画暗底，-1 表示暗笔画亮底。 */
export function strokeRasterFromRgba(rgba: ArrayLike<number>, width: number, height: number, polarity: 1 | -1 = 1): StrokeRaster {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 3 || height < 3 || width * height > MAX_RASTER_PIXELS) throw new Error("笔画栅格尺寸无效");
  if (rgba.length !== width * height * 4) throw new Error("RGBA长度与尺寸不符");
  if (polarity !== 1 && polarity !== -1) throw new Error("笔画极性只能为1或-1");
  const value = new Float32Array(width * height);
  for (let i = 0; i < width * height; i += 1) {
    const luma = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    value[i] = polarity === 1 ? luma : 255 - luma;
  }
  return { width, height, value };
}

/** 双线性取样；越界返回 NaN，由调用方判为无笔画而非外推。 */
function sample(r: StrokeRaster, x: number, y: number): number {
  if (!(x >= 0 && y >= 0 && x <= r.width - 1 && y <= r.height - 1)) return Number.NaN;
  const x0 = Math.min(Math.floor(x), r.width - 2), y0 = Math.min(Math.floor(y), r.height - 2);
  const fx = x - x0, fy = y - y0, row = y0 * r.width;
  return r.value[row + x0] * (1 - fx) * (1 - fy) + r.value[row + x0 + 1] * fx * (1 - fy)
    + r.value[row + r.width + x0] * (1 - fx) * fy + r.value[row + r.width + x0 + 1] * fx * fy;
}

/** 以 center 为原点、沿 normal 的截面；沿 tangent 方向多条平均。 */
export function crossProfile(r: StrokeRaster, center: Point, normal: Point, tangent: Point, halfPx: number, alongHalfPx: number): number[] | null {
  const count = Math.round(halfPx / PROFILE_STEP);
  const along = alongHalfPx > 0 ? [-alongHalfPx, -alongHalfPx / 2, 0, alongHalfPx / 2, alongHalfPx] : [0];
  const values: number[] = [];
  for (let k = -count; k <= count; k += 1) {
    let sum = 0;
    for (const a of along) {
      const v = sample(r, center[0] + k * PROFILE_STEP * normal[0] + a * tangent[0], center[1] + k * PROFILE_STEP * normal[1] + a * tangent[1]);
      sum += v;
    }
    // 截面越出图像边界的部分记为 NaN（不外推）；仍有六成以上在图内才视为可测。
    values.push(sum / along.length);
  }
  return values.filter(Number.isFinite).length >= 0.6 * values.length ? values : null;
}

/** 局部极大→最小二乘抛物线亚像素峰位；强度以截面低分位为背景。 */
export function profilePeaks(values: number[], halfPx: number, minContrast: number): ProfilePeak[] {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const background = sorted[Math.floor(sorted.length * 0.15)];
  const strongest = sorted[sorted.length - 1] - background;
  if (!(strongest >= minContrast)) return [];
  const peaks: ProfilePeak[] = [];
  for (let i = 1; i < values.length - 1; i += 1) {
    if (!Number.isFinite(values[i - 1] + values[i] + values[i + 1]) || values[i] < values[i - 1] || values[i] < values[i + 1]) continue;
    const strength = values[i] - background;
    if (strength < minContrast || strength < 0.35 * strongest) continue;
    // ±0.75px内7点二次最小二乘，比三点抛物线更耐噪声。
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, t0 = 0, t1 = 0, t2 = 0;
    for (let k = -3; k <= 3; k += 1) {
      const j = i + k;
      if (j < 0 || j >= values.length || !Number.isFinite(values[j])) continue;
      const x = k * PROFILE_STEP, y = values[j];
      s0 += 1; s1 += x; s2 += x * x; s3 += x * x * x; s4 += x * x * x * x; t0 += y; t1 += x * y; t2 += x * x * y;
    }
    const det = s0 * (s2 * s4 - s3 * s3) - s1 * (s1 * s4 - s3 * s2) + s2 * (s1 * s3 - s2 * s2);
    let offset = 0;
    if (Math.abs(det) > 1e-12) {
      const b = (s0 * (t1 * s4 - s3 * t2) - t0 * (s1 * s4 - s3 * s2) + s2 * (s1 * t2 - t1 * s2)) / det;
      const c = (s0 * (s2 * t2 - t1 * s3) - s1 * (s1 * t2 - t1 * s2) + t0 * (s1 * s3 - s2 * s2)) / det;
      if (c < 0) offset = Math.max(-PROFILE_STEP, Math.min(PROFILE_STEP, -b / (2 * c)));
    }
    const at = (i - (values.length - 1) / 2) * PROFILE_STEP + offset;
    if (Math.abs(at) > halfPx) continue;
    const last = peaks[peaks.length - 1];
    // 同一宽峰平台上的相邻极大合并，只留更强者。
    if (last && at - last.offset < 1) { if (strength > last.strength) peaks[peaks.length - 1] = { offset: at, strength }; continue; }
    peaks.push({ offset: at, strength });
  }
  return peaks;
}

/**
 * 在 ±window 内取笔画峰。prefer：双线时取 +法向侧(1)或 −法向侧(-1)，0 表示双线即未知。
 * 双线判定看窗口外延一个最大间距，避免点在后边上时把前边漏在窗外。
 */
export function choosePeak(peaks: ProfilePeak[], windowPx: number, prefer: 1 | -1 | 0, doubleGapPx: [number, number]): PeakChoice {
  const near = peaks.filter((p) => Math.abs(p.offset) <= windowPx);
  if (!near.length) return { status: "no-stroke", offset: null, peaks };
  const nearest = near.reduce((a, b) => (Math.abs(b.offset) < Math.abs(a.offset) ? b : a));
  const span = windowPx + doubleGapPx[1];
  const cluster = peaks.filter((p) => Math.abs(p.offset) <= span && Math.abs(p.offset - nearest.offset) <= doubleGapPx[1]);
  if (cluster.length === 1) return { status: "single", offset: nearest.offset, peaks };
  if (cluster.length > 2) return { status: "ambiguous", offset: null, peaks };
  const other = cluster.find((p) => p !== nearest)!;
  const gap = Math.abs(other.offset - nearest.offset);
  // 无身份规则时，只有人工点明确更靠近一条笔画（≤2px，且另一峰至少再远2.5px）时才认点选的那条。
  if (prefer === 0 && Math.abs(nearest.offset) <= 2 && Math.abs(other.offset) - Math.abs(nearest.offset) >= 2.5) return { status: "single-nearest", offset: nearest.offset, peaks };
  if (gap < doubleGapPx[0] || prefer === 0) return { status: "ambiguous", offset: null, peaks };
  const chosen = prefer === 1 ? (other.offset > nearest.offset ? other : nearest) : (other.offset < nearest.offset ? other : nearest);
  if (Math.abs(chosen.offset) > span) return { status: "ambiguous", offset: null, peaks };
  return { status: prefer === 1 ? "double-interior" : "double-exterior", offset: chosen.offset, peaks };
}

export interface SampleRefinement {
  input: Point;
  refined: Point | null;
  shiftPx: number | null;
  status: PeakChoice["status"];
  peakOffsets: number[];
}

function measureAcross(r: StrokeRaster, at: Point, normal: Point, prefer: 1 | -1 | 0, o: Required<Omit<StrokeMeasureOptions, "signal">>, exclude: number[] = []): SampleRefinement {
  const tangent: Point = [normal[1], -normal[0]];
  const values = crossProfile(r, at, normal, tangent, o.windowPx + o.doubleGapPx[1] + 1, o.alongHalfPx);
  if (!values) return { input: at, refined: null, shiftPx: null, status: "no-stroke", peakOffsets: [] };
  // 已知相邻笔画（同一交点的另一臂、拉伸边）在本截面的预测穿越位置附近的峰不参与取峰。
  const peaks = profilePeaks(values, o.windowPx + o.doubleGapPx[1] + 1, o.minContrast).filter((p) => exclude.every((x) => Math.abs(p.offset - x) > 1.75));
  const choice = choosePeak(peaks, o.windowPx, prefer, o.doubleGapPx);
  const peakOffsets = peaks.map((p) => p.offset);
  if (choice.offset === null) return { input: at, refined: null, shiftPx: null, status: choice.status, peakOffsets };
  return { input: at, refined: add(at, normal, choice.offset), shiftPx: Math.abs(choice.offset), status: choice.status, peakOffsets };
}

function options(o?: StrokeMeasureOptions): Required<Omit<StrokeMeasureOptions, "signal">> {
  const windowPx = o?.windowPx ?? DEFAULTS.windowPx, gap = o?.doubleGapPx ?? DEFAULTS.doubleGapPx;
  const alongHalfPx = o?.alongHalfPx ?? DEFAULTS.alongHalfPx, minContrast = o?.minContrast ?? DEFAULTS.minContrast;
  if (!(windowPx > 0 && windowPx <= 12) || !(gap[0] > 0 && gap[1] > gap[0] && gap[1] <= 16) || !(alongHalfPx >= 0 && alongHalfPx <= 6) || !(minContrast > 0)) throw new Error("笔画测量参数越界");
  return { windowPx, doubleGapPx: gap, alongHalfPx, minContrast };
}

function tls(points: Point[]): { center: Point; direction: Point; normal: Point; rms: number } {
  const center: Point = [0, 0];
  for (const p of points) { center[0] += p[0] / points.length; center[1] += p[1] / points.length; }
  let xx = 0, xy = 0, yy = 0;
  for (const p of points) { const dx = p[0] - center[0], dy = p[1] - center[1]; xx += dx * dx; xy += dx * dy; yy += dy * dy; }
  const angle = Math.atan2(2 * xy, xx - yy) / 2, direction: Point = [Math.cos(angle), Math.sin(angle)], normal = perp(direction);
  let ss = 0;
  for (const p of points) ss += dot([p[0] - center[0], p[1] - center[1]], normal) ** 2;
  return { center, direction, normal, rms: Math.sqrt(ss / points.length) };
}

export interface LineRefinement { normal: Point; passes: number; rows: SampleRefinement[] }

/**
 * 直线笔画上的人工支持点逐点沿法向吸附到笔画中心，保留沿线位置。
 * 第二遍用第一遍精测点的 TLS 法向重测，纠正人工点整体倾斜。interiorSide 给出面内一侧的参考点。
 */
export function refineLineSamples(r: StrokeRaster, samples: Point[], prefer: 1 | -1 | 0, interiorSide: Point | null, opts?: StrokeMeasureOptions): LineRefinement {
  checkAbort(opts?.signal);
  if (!Array.isArray(samples) || samples.length < 2 || samples.length > MAX_SAMPLES) throw new Error("直线支持点须为2..2048个");
  samples.forEach((p) => finitePoint(p, "直线支持点"));
  if (prefer !== 0 && !interiorSide) throw new Error("双线取侧规则需要面内参考点");
  const o = options(opts);
  let fit = tls(samples), rows: SampleRefinement[] = [];
  for (let pass = 1; pass <= 2; pass += 1) {
    checkAbort(opts?.signal);
    let normal = fit.normal;
    if (interiorSide && dot([interiorSide[0] - fit.center[0], interiorSide[1] - fit.center[1]], normal) < 0) normal = [-normal[0], -normal[1]];
    // 第二遍从第一遍的笔画线上出发，沿线位置仍取人工点的投影。
    rows = samples.map((p) => {
      const base: Point = pass === 1 ? p : add(fit.center, fit.direction, dot([p[0] - fit.center[0], p[1] - fit.center[1]], fit.direction));
      const row = measureAcross(r, base, normal, prefer, o);
      return { ...row, input: p, shiftPx: row.refined ? Math.hypot(row.refined[0] - p[0], row.refined[1] - p[1]) : null };
    });
    const good = rows.filter((row) => row.refined).map((row) => row.refined!) as Point[];
    if (good.length < 2) return { normal, passes: pass, rows };
    fit = tls(good);
    if (pass === 2) return { normal, passes: pass, rows };
  }
  return { normal: fit.normal, passes: 2, rows };
}

/** 曲线笔画上的支持点：法向取相邻人工点折线的局部切向，逐点吸附。 */
export function refineCurveSamples(r: StrokeRaster, samples: Point[], prefer: 1 | -1 | 0, interiorSide: Point | null, opts?: StrokeMeasureOptions): SampleRefinement[] {
  checkAbort(opts?.signal);
  if (!Array.isArray(samples) || samples.length < 3 || samples.length > MAX_SAMPLES) throw new Error("曲线支持点须为3..2048个");
  samples.forEach((p) => finitePoint(p, "曲线支持点"));
  if (prefer !== 0 && !interiorSide) throw new Error("双线取侧规则需要面内参考点");
  const o = options(opts);
  return samples.map((p, i) => {
    const a = samples[Math.max(0, i - 1)], b = samples[Math.min(samples.length - 1, i + 1)];
    let normal = perp(unit([b[0] - a[0], b[1] - a[1]], "曲线局部切向"));
    if (interiorSide && dot([interiorSide[0] - p[0], interiorSide[1] - p[1]], normal) < 0) normal = [-normal[0], -normal[1]];
    return measureAcross(r, p, normal, prefer, o);
  });
}

/** 已知法向的单点吸附（终止点、连接可见端等只要求法向精度的观测）。 */
export function refinePointAcross(r: StrokeRaster, at: Point, strokeDirection: Point, prefer: 1 | -1 | 0, interiorSide: Point | null, opts?: StrokeMeasureOptions): SampleRefinement {
  checkAbort(opts?.signal);
  finitePoint(at, "测点");
  if (prefer !== 0 && !interiorSide) throw new Error("双线取侧规则需要面内参考点");
  let normal = perp(unit(strokeDirection, "笔画方向"));
  if (interiorSide && dot([interiorSide[0] - at[0], interiorSide[1] - at[1]], normal) < 0) normal = [-normal[0], -normal[1]];
  return measureAcross(r, at, normal, prefer, options(opts));
}

export interface ArmSpec {
  /** 自交点出发沿该边的预期方向。 */
  direction: Point;
  /** 双线取侧：+1 取 interiorSide 一侧。 */
  prefer: 1 | -1 | 0;
  /** 面内参考方向（相对交点的位移），用于确定该臂法向的面内侧。 */
  interiorOffset: Point | null;
  /** 该边为曲线时按二次拟合，否则按直线。 */
  curved: boolean;
  /** 可追踪的最大半径（不越过该边另一端）。 */
  maxRadiusPx: number;
  /** 自同一交点出发的其他已知笔画方向（另一臂、拉伸边），其穿越峰被排除。 */
  avoidDirections?: Point[];
}

export interface ArmTrack {
  stations: { s: number; point: Point; status: PeakChoice["status"] }[];
  accepted: number;
  coefficients: number[];
  rmsPx: number;
  status: "ok" | "too-few-stations" | "ambiguous";
}

export interface JunctionRefinement {
  input: Point;
  point: Point | null;
  shiftPx: number | null;
  angleDeg: number | null;
  arms: ArmTrack[];
  /** 仅 far-from-input：超限候选交点，供人工审阅，不作测量输出。 */
  candidate?: Point;
  status: "ok" | "arm-failed" | "ill-conditioned" | "far-from-input";
}

// 首遍宽窗4.5px覆盖人工点对单臂的常见偏离；交点允许位移6px（>3px须人工复核）；之后逐站窄窗追踪。
const JUNCTION_DEFAULTS = { startPx: 4, stepPx: 1, endPx: 16, minAngleDeg: 20, initialWindowPx: 4.5, maxShiftPx: 6, minStations: 6 };

/** 沿臂逐步追踪笔画中心：每步按上一方向预测，再沿法向找峰；二次/直线拟合返回臂模型。 */
export function trackArm(r: StrokeRaster, origin: Point, arm: ArmSpec, opts?: StrokeMeasureOptions & { startPx?: number; endPx?: number; stepPx?: number; initialWindowPx?: number }): ArmTrack {
  const o = options({ ...opts, windowPx: opts?.windowPx ?? 2 });
  const d0 = unit(arm.direction, "臂方向");
  let n0 = perp(d0);
  if (arm.interiorOffset && dot(arm.interiorOffset, n0) < 0) n0 = [-n0[0], -n0[1]];
  const start = opts?.startPx ?? JUNCTION_DEFAULTS.startPx, step = opts?.stepPx ?? JUNCTION_DEFAULTS.stepPx;
  const end = Math.min(opts?.endPx ?? JUNCTION_DEFAULTS.endPx, arm.maxRadiusPx);
  const avoid = (arm.avoidDirections ?? []).map((a) => unit(a, "避让方向")).filter((a) => dot(a, d0) > 0.05);
  const wide = Math.max(o.windowPx, opts?.initialWindowPx ?? JUNCTION_DEFAULTS.initialWindowPx);
  // 自交点出发的射线 a 与 s 处截面交于 q = s·(a·n0)/(a·d0)；换算成相对截面中心的偏移后排除。
  const excludeAt = (s: number, center: number) => avoid.map((a) => s * dot(a, n0) / dot(a, d0) - center).filter((x) => Math.abs(x) > 1);
  // 第一遍：固定预测方向、宽窗，各站独立取峰后稳健直线拟合，得到该臂笔画的实际走向。
  // 粗仿射给出的方向可偏十余度（曲线臂尤甚），只靠逐站窄窗外推会在一两站后丢失笔画。
  const coarse: { s: number; q: number }[] = [];
  for (let s = start; s <= end + 1e-9; s += step) {
    checkAbort(opts?.signal);
    const row = measureAcross(r, add(origin, d0, s), n0, arm.prefer, { ...o, windowPx: wide }, excludeAt(s, 0));
    if (row.refined) coarse.push({ s, q: dot([row.refined[0] - origin[0], row.refined[1] - origin[1]], n0) });
  }
  let seed: { a: number; b: number } | null = null;
  if (coarse.length >= 4) {
    let use = coarse;
    for (let round = 0; round < 4; round += 1) {
      const [a, b] = polyfit(use.map((u) => u.s), use.map((u) => u.q), 1);
      const residuals = use.map((u) => u.q - a - b * u.s), mad = median(residuals.map(Math.abs)) * 1.4826;
      const keep = use.filter((_, i) => Math.abs(residuals[i]) <= Math.max(3 * mad, 0.5));
      seed = { a, b };
      if (keep.length === use.length || keep.length < 4) break;
      use = keep;
    }
    // 身份核验：实际走向须在预测方向±25°内，否则视为跟上了别的笔画。
    if (seed && Math.abs(seed.b) > Math.tan((arm.curved ? 40 : 25) * Math.PI / 180)) seed = null;
  }
  const stations: ArmTrack["stations"] = [];
  // 第二遍：按第一遍直线预测逐站窄窗追踪（曲线臂随站更新斜率）。
  let lateral = seed ? seed.a + seed.b * (start - step) : 0, slope = seed ? seed.b : 0;
  let lastGoodS: number | null = seed ? start - step : null, previousGood: { s: number; q: number } | null = null, misses = 0, accepted = 0;
  for (let s = start; s <= end + 1e-9; s += step) {
    checkAbort(opts?.signal);
    // 在臂局部坐标(s, q)中按已追踪的线性趋势预测 q，再沿 n0 截面找峰。
    const predicted = lastGoodS === null ? 0 : lateral + slope * (s - lastGoodS);
    const at = add(add(origin, d0, s), n0, predicted);
    const row = measureAcross(r, at, n0, arm.prefer, { ...o, windowPx: lastGoodS === null ? wide : o.windowPx }, excludeAt(s, predicted));
    // 交点附近常被其他笔画干扰：先不放弃；已有足够站点后连续丢失才视为笔画结束。
    if (!row.refined) { stations.push({ s, point: at, status: row.status }); if (++misses >= 4 && accepted >= JUNCTION_DEFAULTS.minStations) break; continue; }
    accepted += 1;
    misses = 0;
    const q = dot([row.refined[0] - origin[0], row.refined[1] - origin[1]], n0);
    stations.push({ s, point: row.refined, status: row.status });
    // 只有曲线臂随站更新斜率；直线臂保持第一遍的走向，防止逐站漂移到相邻笔画。
    if (previousGood && (arm.curved || !seed)) slope = (q - previousGood.q) / (s - previousGood.s);
    previousGood = { s, q };
    lateral = q;
    lastGoodS = s;
  }
  const good = stations.filter((x) => x.status !== "no-stroke" && x.status !== "ambiguous");
  if (good.length < JUNCTION_DEFAULTS.minStations) return { stations, accepted: good.length, coefficients: [], rmsPx: Number.NaN, status: "too-few-stations" };
  // 臂局部坐标拟合 q(s)=c0+c1 s(+c2 s²)，MAD 剔除跨入其他笔画的站点。
  const degree = arm.curved ? 2 : 1;
  let use = good.map((x) => ({ s: x.s, q: dot([x.point[0] - origin[0], x.point[1] - origin[1]], n0) }));
  let coefficients: number[] = [], rms = Number.NaN;
  for (let round = 0; round < 4; round += 1) {
    coefficients = polyfit(use.map((u) => u.s), use.map((u) => u.q), degree);
    const residuals = use.map((u) => u.q - polyval(coefficients, u.s));
    rms = Math.sqrt(residuals.reduce((sum, e) => sum + e * e, 0) / residuals.length);
    const mad = median(residuals.map(Math.abs)) * 1.4826;
    const keep = use.filter((_, i) => Math.abs(residuals[i]) <= Math.max(3 * mad, 0.35));
    if (keep.length === use.length || keep.length < JUNCTION_DEFAULTS.minStations) break;
    use = keep;
  }
  if (use.length < JUNCTION_DEFAULTS.minStations) return { stations, accepted: use.length, coefficients, rmsPx: rms, status: "too-few-stations" };
  // 身份核验（最终拟合）：交点处切向须在预测方向±25°内，否则视为跟上了别的笔画。
  // 曲线臂的预测切向来自粗略映射、误差更大，放宽到±40°；直线臂±25°。
  if (Math.abs(coefficients[1] ?? 0) > Math.tan((arm.curved ? 40 : 25) * Math.PI / 180)) return { stations, accepted: use.length, coefficients, rmsPx: rms, status: "ambiguous" };
  // 臂中心线不平直（>0.6px rms）多为串入相邻笔画，交点不可信。
  return { stations, accepted: use.length, coefficients, rmsPx: rms, status: rms <= 0.6 ? "ok" : "ambiguous" };
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
}
function polyval(c: number[], s: number): number {
  return c.reduce((sum, value, k) => sum + value * s ** k, 0);
}
function polyfit(xs: number[], ys: number[], degree: number): number[] {
  const n = degree + 1, A = Array.from({ length: n }, () => Array<number>(n + 1).fill(0));
  for (let i = 0; i < xs.length; i += 1) {
    for (let r = 0; r < n; r += 1) {
      for (let c = 0; c < n; c += 1) A[r][c] += xs[i] ** (r + c);
      A[r][n] += ys[i] * xs[i] ** r;
    }
  }
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) if (Math.abs(A[row][col]) > Math.abs(A[pivot][col])) pivot = row;
    [A[col], A[pivot]] = [A[pivot], A[col]];
    if (Math.abs(A[col][col]) < 1e-12) throw new Error("臂拟合法方程奇异");
    for (let row = 0; row < n; row += 1) {
      if (row === col) continue;
      const f = A[row][col] / A[col][col];
      for (let k = col; k <= n; k += 1) A[row][k] -= f * A[col][k];
    }
  }
  return A.map((row, i) => row[n] / row[i]);
}

/**
 * 两臂交点：各臂沿笔画中心追踪并拟合后外推到交点（牛顿迭代，参数限制在交点附近）。
 * 夹角过小、外推偏离人工点过远或任一臂失败时返回未知，绝不退回人工值冒充精测。
 */
function junctionOnce(r: StrokeRaster, approx: Point, arms: [ArmSpec, ArmSpec], opts?: StrokeMeasureOptions & { startPx?: number; endPx?: number }): JunctionRefinement {
  checkAbort(opts?.signal);
  finitePoint(approx, "交点近似位置");
  const tracks = arms.map((arm, k) => {
    const spec = { ...arm, avoidDirections: [...(arm.avoidDirections ?? []), arms[1 - k].direction] };
    const near = trackArm(r, approx, spec, opts);
    // 直线臂在交点附近与别的笔画并行分叉时，改在 8..24px 远场追踪（笔画已分开）再外推；曲线臂不外推远场。
    if (near.status === "ok" || arm.curved || arm.maxRadiusPx < 20) return near;
    const far = trackArm(r, approx, spec, { ...opts, startPx: 8, endPx: Math.min(24, arm.maxRadiusPx) });
    return far.status === "ok" ? far : near;
  });
  if (tracks.some((t) => t.status !== "ok")) return { input: approx, point: null, shiftPx: null, angleDeg: null, arms: tracks, status: "arm-failed" };
  const frames = arms.map((arm) => {
    const d = unit(arm.direction, "臂方向");
    let n = perp(d);
    if (arm.interiorOffset && dot(arm.interiorOffset, n) < 0) n = [-n[0], -n[1]];
    return { d, n };
  });
  const position = (k: number, s: number): Point => add(add(approx, frames[k].d, s), frames[k].n, polyval(tracks[k].coefficients, s));
  const tangentAt = (k: number, s: number): Point => {
    const c = tracks[k].coefficients, dq = c.slice(1).reduce((sum, value, i) => sum + (i + 1) * value * s ** i, 0);
    return add(frames[k].d, frames[k].n, dq);
  };
  let sa = 0, sb = 0;
  for (let iteration = 0; iteration < 30; iteration += 1) {
    // 牛顿步：解 [ta, -tb]·[δa, δb]^T = -(pa - pb)。
    const pa = position(0, sa), pb = position(1, sb), ta = tangentAt(0, sa), tb = tangentAt(1, sb);
    const fx = pa[0] - pb[0], fy = pa[1] - pb[1], det = ta[1] * tb[0] - ta[0] * tb[1];
    if (Math.abs(det) < 1e-9) break;
    const da = (fx * tb[1] - tb[0] * fy) / det, db = (ta[1] * fx - ta[0] * fy) / det;
    sa += da; sb += db;
    if (Math.abs(da) + Math.abs(db) < 1e-10 || Math.abs(sa) > 64 || Math.abs(sb) > 64) break;
  }
  const pa = position(0, sa), pb = position(1, sb);
  const ta = unit(tangentAt(0, sa), "臂切向"), tb = unit(tangentAt(1, sb), "臂切向");
  const angleDeg = Math.acos(Math.min(1, Math.abs(dot(ta, tb)))) * 180 / Math.PI;
  if (!Number.isFinite(sa + sb) || Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) > 1e-6 || angleDeg < JUNCTION_DEFAULTS.minAngleDeg) {
    return { input: approx, point: null, shiftPx: null, angleDeg: Number.isFinite(angleDeg) ? angleDeg : null, arms: tracks, status: "ill-conditioned" };
  }
  const point: Point = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2];
  const shiftPx = Math.hypot(point[0] - approx[0], point[1] - approx[1]);
  return { input: approx, point, shiftPx, angleDeg, arms: tracks, status: "ok" };
}

/**
 * 两臂交点：各臂沿笔画中心追踪并拟合后外推到交点（牛顿迭代）。人工点沿臂越过真交点时外推距离大，
 * 故以上一次交点为原点重测（至多3次），使追踪站点从真交点外数像素开始。
 * 夹角过小、偏离人工点超过允许位移或任一臂失败时返回未知，绝不退回人工值冒充精测。
 */
export function refineJunction(r: StrokeRaster, approx: Point, arms: [ArmSpec, ArmSpec], opts?: StrokeMeasureOptions & { startPx?: number; endPx?: number; maxShiftPx?: number }): JunctionRefinement {
  let result = junctionOnce(r, approx, arms, opts);
  for (let iteration = 0; iteration < 2 && result.point; iteration += 1) {
    if (Math.hypot(result.point[0] - result.input[0], result.point[1] - result.input[1]) <= 0.3) break;
    const next = junctionOnce(r, result.point, arms, opts);
    if (!next.point) break;
    result = next;
  }
  if (!result.point) return { ...result, input: approx, shiftPx: null };
  const shiftPx = Math.hypot(result.point[0] - approx[0], result.point[1] - approx[1]);
  // 超出允许位移：不输出交点，只把候选位置随报告交审阅者查看。
  if (shiftPx > (opts?.maxShiftPx ?? JUNCTION_DEFAULTS.maxShiftPx)) return { ...result, input: approx, point: null, candidate: result.point, shiftPx, status: "far-from-input" };
  return { ...result, input: approx, shiftPx };
}

export interface LocalLine { status: "ok" | "too-few-stations" | "ambiguous"; center: Point | null; direction: Point | null; rmsPx: number; stations: number }

/**
 * 过近似点的直线笔画（T 形交、可见终止处）：沿已知方向两侧各取截面站点，稳健 TLS 得局部中心线。
 * 只用于直线笔画；站点不足或中心线不直时返回未知。
 */
export function refineLineThrough(r: StrokeRaster, approx: Point, direction: Point, prefer: 1 | -1 | 0, interiorOffset: Point | null, opts?: StrokeMeasureOptions & { startPx?: number; endPx?: number; side?: -1 | 0 | 1 }): LocalLine {
  checkAbort(opts?.signal);
  finitePoint(approx, "局部直线近似点");
  const o = options(opts), d = unit(direction, "局部直线方向");
  let n = perp(d);
  if (interiorOffset && dot(interiorOffset, n) < 0) n = [-n[0], -n[1]];
  const start = opts?.startPx ?? 3, end = opts?.endPx ?? 14, found: Point[] = [];
  // side=±1 只在可见一侧取站（终止点另一侧被遮挡、常有遮挡物笔画干扰）。
  const side = opts?.side ?? 0;
  for (let s = -end; s <= end + 1e-9; s += 1) {
    if (Math.abs(s) < start || side * s < 0) continue;
    const row = measureAcross(r, add(approx, d, s), n, prefer, o);
    if (row.refined) found.push(row.refined);
  }
  if (found.length < 6) return { status: "too-few-stations", center: null, direction: null, rmsPx: Number.NaN, stations: found.length };
  let use = found, fit = tls(use);
  for (let round = 0; round < 4; round += 1) {
    const residuals = use.map((p) => dot([p[0] - fit.center[0], p[1] - fit.center[1]], fit.normal));
    const mad = median(residuals.map(Math.abs)) * 1.4826;
    const keep = use.filter((_, i) => Math.abs(residuals[i]) <= Math.max(3 * mad, 0.35));
    if (keep.length === use.length || keep.length < 6) break;
    use = keep; fit = tls(use);
  }
  if (use.length < 6) return { status: "too-few-stations", center: null, direction: null, rmsPx: fit.rms, stations: use.length };
  // 身份核验：拟合走向须在给定方向±25°内，否则视为跟上了别的笔画。
  const aligned = Math.abs(dot(fit.direction, d)) >= Math.cos(25 * Math.PI / 180);
  return { status: fit.rms <= 0.6 && aligned ? "ok" : "ambiguous", center: fit.center, direction: fit.direction, rmsPx: fit.rms, stations: use.length };
}

/** 两条局部中心线交点；夹角过小返回 null。 */
export function intersectLocalLines(a: LocalLine, b: LocalLine, minAngleDeg = 20): { point: Point; angleDeg: number } | null {
  if (a.status !== "ok" || b.status !== "ok" || !a.center || !b.center || !a.direction || !b.direction) return null;
  const det = a.direction[0] * -b.direction[1] - -b.direction[0] * a.direction[1];
  const angleDeg = Math.acos(Math.min(1, Math.abs(dot(a.direction, b.direction)))) * 180 / Math.PI;
  if (Math.abs(det) < 1e-9 || angleDeg < minAngleDeg) return null;
  const rx = b.center[0] - a.center[0], ry = b.center[1] - a.center[1];
  const s = (rx * -b.direction[1] - -b.direction[0] * ry) / det;
  return { point: add(a.center, a.direction, s), angleDeg };
}
