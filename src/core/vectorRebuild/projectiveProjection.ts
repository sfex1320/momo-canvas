import { PROJECTIVE_WORK_MAXIMUM } from "./projectiveWork";
export type Point = [number, number];
export type Cubic = [Point, Point, Point, Point];
export type Homography = [number, number, number, number, number, number, number, number, number];
export type HomogeneousPoint = [number, number, number];
export type RationalCubic = [HomogeneousPoint, HomogeneousPoint, HomogeneousPoint, HomogeneousPoint];

export interface ProjectivePair {
  model: Point;
  reference: Point;
}

export interface ProjectiveTransformFit {
  H: Homography;
  residualsPx: number[];
  maxResidualPx: number;
}

/** 有限母版直边与直接观测支持；没有沿线参数对应。 */
export interface ProjectiveLinePair { model: [Point, Point]; reference: Point[] }
export interface ProjectiveLineResidual {
  measuredLine: [number, number, number]; predictedLine: [number, number, number];
  projectedModel: [Point, Point];
  sourceEndpointDistancesPx: [number, number]; maxSourceEndpointDistancePx: number;
  supportPerpendicularDistancesPx: number[]; maxSupportPerpendicularDistancePx: number;
  supportSegmentDistancesPx: number[]; maxSupportSegmentDistancePx: number;
  tlsSupportDistancesPx: number[]; maxTlsSupportDistancePx: number;
  supportSpanPx: number; covarianceEigenvalues: [number, number];
}
export interface ProjectiveLineEvaluation {
  lineResiduals: ProjectiveLineResidual[];
  maxSourceEndpointDistancePx: number;
  maxSupportPerpendicularDistancePx: number;
  maxSupportSegmentDistancePx: number;
}
export interface ProjectiveTransformWithLinesFit extends ProjectiveTransformFit, ProjectiveLineEvaluation {
  algorithm: 'point-only' | 'mixed-incidence-projector-dlt-v1';
  diagnostics?: {
    modelTransform: number[]; referenceTransform: number[];
    featureBlockConditions: number[]; qrDiagonal: number[]; eigenvalues: number[];
  };
}
export interface ProjectiveGeometricRefinement extends ProjectiveTransformFit, ProjectiveLineEvaluation {
  algorithm: 'geometric-ls-lm-v1';
  diagnostics: {
    initialH: Homography; initialCost: number; finalCost: number; initialMaxPointResidualPx: number;
    iterations: number; acceptedSteps: number;
    stopReason: 'relative-improvement' | 'step-size' | 'lambda-limit' | 'iteration-limit' | 'no-improvement';
    fixedIndex: number; lambdaFinal: number;
  };
}

export interface WorkBudget {
  remaining: number;
}
/** 可选精确访问计账；不改变省略参数时的拟合数学或阈值。 */
export interface ProjectiveFitAccounting { budget: WorkBudget; signal?: AbortSignal }

export interface FlattenedCubicSegment {
  curve: Cubic;
  t0: number;
  t1: number;
  certifiedErrorPx: number;
}

export interface RationalCubicFlattenResult {
  curves: Cubic[];
  segments: FlattenedCubicSegment[];
  maxCertifiedErrorPx: number;
  continuity: {
    c0: boolean;
    c1: boolean;
    maxEndpointGapPx: number;
    maxTangentGapPx: number;
  };
  workUsed: number;
  budgetRemaining: number;
}

const MAX_WORK = PROJECTIVE_WORK_MAXIMUM;
const MAX_SEGMENTS = 5000;
const MAX_COORDINATE = 1e9;
const MAX_MATRIX_ENTRY = 1e12;
const MIN_WEIGHT_RATIO = 1e-13;
const MAX_DESIGN_CONDITION = 1e8;
const MIN_NORMALIZED_SPAN = 1e-12;
const MAX_HOMOGRAPHY_CONDITION = 1e10;
const MAX_DEPTH = 64;

interface Interval { lo: number; hi: number }
type IntervalPoint = [Interval, Interval, Interval];
type IntervalCage = [IntervalPoint, IntervalPoint, IntervalPoint, IntervalPoint];
interface Node { cage: IntervalCage; t0: number; t1: number; depth: number }

const float = new Float64Array(1);
const bits = new BigUint64Array(float.buffer);
function nextUp(value: number): number {
  if (Number.isNaN(value) || value === Number.POSITIVE_INFINITY) return value;
  if (value === 0) return Number.MIN_VALUE;
  float[0] = value;
  bits[0] += value > 0 ? 1n : -1n;
  return float[0];
}
function nextDown(value: number): number {
  if (Number.isNaN(value) || value === Number.NEGATIVE_INFINITY) return value;
  if (value === 0) return -Number.MIN_VALUE;
  float[0] = value;
  bits[0] += value > 0 ? -1n : 1n;
  return float[0];
}
function iv(value: number): Interval { return { lo: value, hi: value }; }
function ivAdd(a: Interval, b: Interval): Interval {
  return { lo: nextDown(a.lo + b.lo), hi: nextUp(a.hi + b.hi) };
}
function ivNeg(a: Interval): Interval { return { lo: -a.hi, hi: -a.lo }; }
function ivSub(a: Interval, b: Interval): Interval { return ivAdd(a, ivNeg(b)); }
function ivMul(a: Interval, b: Interval): Interval {
  const values = [a.lo * b.lo, a.lo * b.hi, a.hi * b.lo, a.hi * b.hi];
  return { lo: nextDown(Math.min(...values)), hi: nextUp(Math.max(...values)) };
}
function ivScale(a: Interval, scale: number): Interval { return ivMul(a, iv(scale)); }
function ivDiv(a: Interval, b: Interval): Interval {
  if (b.lo <= 0 && b.hi >= 0) throw new Error("无法认证：区间分母包含零");
  const values = [a.lo / b.lo, a.lo / b.hi, a.hi / b.lo, a.hi / b.hi];
  return { lo: nextDown(Math.min(...values)), hi: nextUp(Math.max(...values)) };
}
function ivSum(values: Interval[]): Interval {
  return values.reduce((sum, value) => ivAdd(sum, value), iv(0));
}
function ivMaxAbs(value: Interval): number {
  return Math.max(Math.abs(value.lo), Math.abs(value.hi));
}
function ivMidpoint(value: Interval): { value: number; radius: number } {
  const middle = value.lo + (value.hi - value.lo) / 2;
  if (!Number.isFinite(middle)) throw new Error("无法认证：区间中点非有限数");
  return { value: middle, radius: nextUp(Math.max(middle - value.lo, value.hi - middle)) };
}
function pointToInterval(point: HomogeneousPoint): IntervalPoint {
  return [iv(point[0]), iv(point[1]), iv(point[2])];
}
function averagePoint(a: IntervalPoint, b: IntervalPoint): IntervalPoint {
  return [
    ivScale(ivAdd(a[0], b[0]), 0.5),
    ivScale(ivAdd(a[1], b[1]), 0.5),
    ivScale(ivAdd(a[2], b[2]), 0.5),
  ];
}

function abortError(): Error {
  const error = new Error("操作已取消");
  error.name = "AbortError";
  return error;
}
function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}
function checkBudget(budget: WorkBudget): void {
  if (!Number.isInteger(budget.remaining) || budget.remaining < 0 || budget.remaining > MAX_WORK) {
    throw new Error(`工作预算remaining必须是0..${MAX_WORK}的整数`);
  }
}
function consume(budget: WorkBudget, signal?: AbortSignal): void {
  checkAbort(signal);
  if (budget.remaining < 1) throw new Error("工作预算已耗尽，无法完成全段误差认证");
  budget.remaining -= 1;
}
function fitVisit(accounting?: ProjectiveFitAccounting): void {
  if (accounting) consume(accounting.budget, accounting.signal);
}
function assertPoint(point: Point): void {
  if (!Number.isFinite(point[0]) || !Number.isFinite(point[1]) ||
      Math.abs(point[0]) > MAX_COORDINATE || Math.abs(point[1]) > MAX_COORDINATE) {
    throw new Error(`点坐标必须有限且绝对值不超过${MAX_COORDINATE}`);
  }
}
function normalizeHomography(H: Homography): Homography {
  if (H.length !== 9 || H.some((value) => !Number.isFinite(value))) {
    throw new Error("单应矩阵必须为9个有限数");
  }
  const scale = Math.max(...H.map(Math.abs));
  if (scale === 0 || scale > MAX_MATRIX_ENTRY) throw new Error("单应矩阵为零或超出有界数值范围");
  return H.map((value) => value / scale) as Homography;
}
function normalizeRational(curve: RationalCubic): RationalCubic {
  if (curve.length !== 4 || curve.some((point) => point.length !== 3 || point.some((value) => !Number.isFinite(value)))) {
    throw new Error("有理三次Bezier必须由4个有限齐次点构成");
  }
  for (const point of curve) {
    if (point[2] === 0) throw new Error("有理Bezier控制点权重不能为零");
    assertPoint([point[0] / point[2], point[1] / point[2]]);
  }
  const scale = Math.max(...curve.flatMap((point) => point.map(Math.abs)));
  if (!Number.isFinite(scale) || scale === 0) throw new Error("有理Bezier齐次坐标超出有界数值范围");
  const normalized = curve.map((point) => point.map((value) => value / scale)) as RationalCubic;
  const sign = Math.sign(normalized[0][2]);
  if (normalized.some((point) => Math.sign(point[2]) !== sign)) {
    throw new Error("无法认证：Bernstein分母符号不定，可能存在零点或翻转");
  }
  const numeratorScale = Math.max(...normalized.flatMap((point) => point.map(Math.abs)));
  const minimumWeight = Math.min(...normalized.map((point) => Math.abs(point[2])));
  if (minimumWeight <= MIN_WEIGHT_RATIO * numeratorScale) {
    throw new Error("无法认证：分母近极点或齐次权重病态");
  }
  return normalized;
}
function evaluateHomogeneous(curve: RationalCubic, t: number): HomogeneousPoint {
  const u = 1 - t;
  const weights = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [0, 1, 2].map((axis) =>
    curve.reduce((sum, point, index) => sum + weights[index] * point[axis], 0),
  ) as HomogeneousPoint;
}

export function evaluateRationalCubic(curve: RationalCubic, t: number): Point {
  if (!Number.isFinite(t) || t < 0 || t > 1) throw new Error("有理Bezier参数t必须位于[0,1]");
  const normalized = normalizeRational(curve);
  const point = evaluateHomogeneous(normalized, t);
  if (point[2] === 0) throw new Error("有理Bezier分母为零");
  const result: Point = [point[0] / point[2], point[1] / point[2]];
  assertPoint(result);
  return result;
}

export function projectRationalCubic(curve: RationalCubic, H: Homography): RationalCubic {
  const source = normalizeRational(curve);
  const matrix = normalizeHomography(H);
  assertHomographyInvertible(matrix);
  const projected = source.map(([x, y, w]) => [
    matrix[0] * x + matrix[1] * y + matrix[2] * w,
    matrix[3] * x + matrix[4] * y + matrix[5] * w,
    matrix[6] * x + matrix[7] * y + matrix[8] * w,
  ]) as RationalCubic;
  if (projected.some((point) => point.some((value) => !Number.isFinite(value)))) {
    throw new Error("单应投影产生非有限齐次坐标");
  }
  return normalizeRational(projected);
}

function multiply3(a: number[], b: number[]): number[] {
  return Array.from({ length: 9 }, (_, index) => {
    const row = Math.floor(index / 3);
    const column = index % 3;
    return a[row * 3] * b[column] + a[row * 3 + 1] * b[column + 3] + a[row * 3 + 2] * b[column + 6];
  });
}
function normalizePoints(points: Point[], accounting?: ProjectiveFitAccounting): { points: Point[]; transform: number[] } {
  const center = points.reduce((sum, point) => (fitVisit(accounting), [sum[0] + point[0] / points.length, sum[1] + point[1] / points.length]), [0, 0]);
  const meanSquare = points.reduce((sum, point) =>
    (fitVisit(accounting), sum + ((point[0] - center[0]) ** 2 + (point[1] - center[1]) ** 2) / points.length), 0);
  if (!Number.isFinite(meanSquare) || meanSquare === 0) throw new Error("对应点退化：质心尺度为零");
  const scale = Math.sqrt(2 / meanSquare);
  return {
    points: points.map((point) => (fitVisit(accounting), [(point[0] - center[0]) * scale, (point[1] - center[1]) * scale])),
    transform: [scale, 0, -scale * center[0], 0, scale, -scale * center[1], 0, 0, 1],
  };
}
function pivotedQrDiagonal(input: number[][], accounting?: ProjectiveFitAccounting): number[] {
  // 带列主元Householder QR直接作用于A；R对角用于秩揭示，不读取A^TA的浮点伪正特征值。
  const rowCount = input.length;
  const columnCount = input[0].length;
  const work = input.map((row) => (fitVisit(accounting), row.slice()));
  const diagonal: number[] = [];
  for (let k = 0; k < columnCount; k += 1) {
    fitVisit(accounting);
    let pivot = k;
    let pivotNorm = 0;
    for (let column = k; column < columnCount; column += 1) {
      let squared = 0;
      for (let row = k; row < rowCount; row += 1) { fitVisit(accounting); squared += work[row][column] * work[row][column]; }
      const norm = Math.sqrt(squared);
      if (norm > pivotNorm) {
        pivot = column;
        pivotNorm = norm;
      }
    }
    diagonal.push(pivotNorm);
    if (pivotNorm === 0) continue;
    if (pivot !== k) {
      for (let row = 0; row < rowCount; row += 1) {
        fitVisit(accounting);
        [work[row][k], work[row][pivot]] = [work[row][pivot], work[row][k]];
      }
    }
    const copiedRows: number[][] = [];
    for (let row = k; row < rowCount; row += 1) {
      fitVisit(accounting);
      copiedRows.push(work[row]);
    }
    const vector = copiedRows.map((row) => (fitVisit(accounting), row[k]));
    const alpha = -(vector[0] >= 0 ? 1 : -1) * pivotNorm;
    vector[0] -= alpha;
    const squared = vector.reduce((sum, value) => (fitVisit(accounting), sum + value * value), 0);
    if (squared === 0) continue;
    for (let column = k; column < columnCount; column += 1) {
      let dot = 0;
      for (let index = 0; index < vector.length; index += 1) { fitVisit(accounting); dot += vector[index] * work[k + index][column]; }
      const scale = 2 * dot / squared;
      for (let index = 0; index < vector.length; index += 1) { fitVisit(accounting); work[k + index][column] -= scale * vector[index]; }
    }
  }
  return diagonal;
}
function symmetricEigen(input: number[][], accounting?: ProjectiveFitAccounting): { values: number[]; vectors: number[][] } {
  const n = input.length;
  const a = input.map((row) => (fitVisit(accounting), row.slice()));
  const vectors: number[][] = Array.from({ length: n }, (_, row) => Array.from({ length: n }, (_, column) => row === column ? 1 : 0));
  let converged = false;
  for (let iteration = 0; iteration < 100 * n * n; iteration += 1) {
    // n固定为9；一次实际Jacobi扫描/旋转是有界9维内核逻辑步，不是FLOP计数。
    fitVisit(accounting);
    let p = 0;
    let q = 1;
    let largest = 0;
    let diagonalScale = 0;
    for (let row = 0; row < n; row += 1) {
      diagonalScale = Math.max(diagonalScale, Math.abs(a[row][row]));
      for (let column = row + 1; column < n; column += 1) {
        if (Math.abs(a[row][column]) > largest) {
          largest = Math.abs(a[row][column]);
          p = row;
          q = column;
        }
      }
    }
    if (largest <= 16 * Number.EPSILON * Math.max(1, diagonalScale)) {
      converged = true;
      break;
    }
    const apq = a[p][q];
    const tau = (a[q][q] - a[p][p]) / (2 * apq);
    const tangent = (tau >= 0 ? 1 : -1) / (Math.abs(tau) + Math.sqrt(1 + tau * tau));
    const cosine = 1 / Math.sqrt(1 + tangent * tangent);
    const sine = tangent * cosine;
    for (let k = 0; k < n; k += 1) {
      if (k === p || k === q) continue;
      const akp = a[k][p];
      const akq = a[k][q];
      a[k][p] = a[p][k] = cosine * akp - sine * akq;
      a[k][q] = a[q][k] = sine * akp + cosine * akq;
    }
    a[p][p] -= tangent * apq;
    a[q][q] += tangent * apq;
    a[p][q] = a[q][p] = 0;
    for (let k = 0; k < n; k += 1) {
      const vkp = vectors[k][p];
      const vkq = vectors[k][q];
      vectors[k][p] = cosine * vkp - sine * vkq;
      vectors[k][q] = sine * vkp + cosine * vkq;
    }
  }
  if (!converged) throw new Error("单应规范化特征求解未收敛，输入病态");
  const order = Array.from({ length: n }, (_, index) => (fitVisit(accounting), index)).sort((left, right) => (fitVisit(accounting), a[left][left] - a[right][right]));
  return {
    values: order.map((index) => (fitVisit(accounting), a[index][index])),
    vectors: Array.from({ length: n }, (_, row) => order.map((index) => (fitVisit(accounting), vectors[row][index]))),
  };
}

function assertTwoDimensional(points: Point[], label: string, accounting?: ProjectiveFitAccounting): void {
  const center = points.reduce((sum, point) => (fitVisit(accounting), [sum[0] + point[0] / points.length, sum[1] + point[1] / points.length]), [0, 0]);
  let xx = 0;
  let xy = 0;
  let yy = 0;
  for (const point of points) {
    fitVisit(accounting);
    const x = point[0] - center[0];
    const y = point[1] - center[1];
    xx += x * x / points.length;
    xy += x * y / points.length;
    yy += y * y / points.length;
  }
  const discriminant = Math.sqrt((xx - yy) ** 2 + 4 * xy * xy);
  const minimum = (xx + yy - discriminant) / 2;
  const maximum = (xx + yy + discriminant) / 2;
  if (!Number.isFinite(minimum) || minimum <= MIN_NORMALIZED_SPAN * Math.max(1, maximum)) {
    throw new Error(`${label}对应点未形成可靠二维分布：全共线、极近共线或病态`);
  }
}
function assertHomographyInvertible(H: Homography): void {
  const [a, b, c, d, e, f, g, h, i] = H;
  const adjugate = [e * i - f * h, c * h - b * i, b * f - c * e,
    f * g - d * i, a * i - c * g, c * d - a * f,
    d * h - e * g, b * g - a * h, a * e - b * d];
  const determinant = a * adjugate[0] + b * adjugate[3] + c * adjugate[6];
  const condition = Math.hypot(...H) * Math.hypot(...adjugate) / Math.abs(determinant);
  if (!Number.isFinite(condition) || determinant === 0 || condition > MAX_HOMOGRAPHY_CONDITION) {
    throw new Error("拟合单应奇异、不可逆或条件数病态");
  }
}

export function fitProjectiveTransform(pairs: ProjectivePair[], accounting?: ProjectiveFitAccounting): ProjectiveTransformFit {
  if (accounting) { checkBudget(accounting.budget); checkAbort(accounting.signal); }
  if (pairs.length < 4) throw new Error("单应拟合至少需要4对跨二维分布的对应点");
  if (pairs.length > 100000) throw new Error("对应点数量超出本模块有界求解范围");
  for (const pair of pairs) {
    fitVisit(accounting);
    assertPoint(pair.model);
    assertPoint(pair.reference);
  }
  const model = normalizePoints(pairs.map((pair) => (fitVisit(accounting), pair.model)), accounting);
  const reference = normalizePoints(pairs.map((pair) => (fitVisit(accounting), pair.reference)), accounting);
  assertTwoDimensional(model.points, "model侧", accounting);
  assertTwoDimensional(reference.points, "reference侧", accounting);
  const rows: number[][] = [];
  for (let index = 0; index < pairs.length; index += 1) {
    fitVisit(accounting);
    const [u, v] = model.points[index];
    const [x, y] = reference.points[index];
    rows.push([-u, -v, -1, 0, 0, 0, x * u, x * v, x]);
    rows.push([0, 0, 0, -u, -v, -1, y * u, y * v, y]);
  }
  const qrDiagonal = pivotedQrDiagonal(rows, accounting).sort((left, right) => (fitVisit(accounting), right - left));
  const rankTolerance = Math.max(1 / MAX_DESIGN_CONDITION, 1024 * rows.length * Number.EPSILON);
  if (qrDiagonal.length < 8 || !Number.isFinite(qrDiagonal[7]) || qrDiagonal[0] === 0 || qrDiagonal[7] <= qrDiagonal[0] * rankTolerance) {
    throw new Error("原始规范化DLT设计矩阵秩不足、近欠定或病态");
  }
  const gram = Array.from({ length: 9 }, () => Array<number>(9).fill(0));
  for (const row of rows) {
    // 实际2N行分别计账；每行Gram累计固定9×9内核。
    fitVisit(accounting);
    for (let column = 0; column < 9; column += 1) {
      for (let k = 0; k < 9; k += 1) gram[column][k] += row[column] * row[k];
    }
  }
  const eigen = symmetricEigen(gram, accounting);
  const normalizedH = eigen.vectors.map((row) => (fitVisit(accounting), row[0]));
  const inverseReference = [1 / reference.transform[0], 0, reference.points.length > 0 ? pairs.reduce((sum, pair) => (fitVisit(accounting), sum + pair.reference[0]), 0) / pairs.length : 0,
    0, 1 / reference.transform[4], pairs.reduce((sum, pair) => (fitVisit(accounting), sum + pair.reference[1]), 0) / pairs.length, 0, 0, 1];
  const denormalized = multiply3(multiply3(inverseReference, normalizedH), model.transform);
  const H = normalizeHomography(denormalized as Homography);
  assertHomographyInvertible(H);
  const residualsPx = pairs.map((pair) => {
    fitVisit(accounting);
    const [x, y] = pair.model;
    const denominator = H[6] * x + H[7] * y + H[8];
    if (denominator === 0) throw new Error("拟合单应在输入点处分母为零");
    const projected: Point = [
      (H[0] * x + H[1] * y + H[2]) / denominator,
      (H[3] * x + H[4] * y + H[5]) / denominator,
    ];
    const residual = Math.hypot(projected[0] - pair.reference[0], projected[1] - pair.reference[1]);
    if (!Number.isFinite(residual)) throw new Error("拟合残差非有限数，单应病态");
    return residual;
  });
  // 在实际max归约访问处计账；保留Math.max对每个有限residual的语义。
  let maxResidualPx = Number.NEGATIVE_INFINITY;
  for (const residual of residualsPx) { fitVisit(accounting); maxResidualPx = Math.max(maxResidualPx, residual); }
  return { H, residualsPx, maxResidualPx };
}

function lineAccounting(accounting?: ProjectiveFitAccounting): ProjectiveFitAccounting {
  const result = accounting ?? { budget: { remaining: MAX_WORK } };
  checkBudget(result.budget);
  checkAbort(result.signal);
  return result;
}
function validateLines(lines: ProjectiveLinePair[], accounting: ProjectiveFitAccounting): void {
  if (!Array.isArray(lines) || lines.length > 64) throw new Error("直线数量必须位于0..64");
  let samples = 0;
  for (const line of lines) {
    fitVisit(accounting);
    if (!Array.isArray(line.model) || line.model.length !== 2 || !Array.isArray(line.reference) || line.reference.length < 3 || line.reference.length > 64) {
      throw new Error("直线必须有2个母版端点和3..64个参考支持");
    }
    samples += line.reference.length;
    if (samples > 2048) throw new Error("直线参考支持总数不得超过2048");
    for (const point of line.model) { fitVisit(accounting); assertPoint(point); }
    for (const point of line.reference) { fitVisit(accounting); assertPoint(point); }
    const [a, b] = line.model;
    const scale = Math.max(1, Math.hypot(...a), Math.hypot(...b));
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) <= MIN_NORMALIZED_SPAN * scale) throw new Error("母版直边端点重合或极近重合");
  }
}
interface MeasuredLine {
  line: [number, number, number]; eigenvalues: [number, number]; span: number;
  center: Point; distances: number[]; maxDistance: number;
}
function measureLine(points: Point[], accounting: ProjectiveFitAccounting): MeasuredLine {
  let x = 0, y = 0;
  for (const p of points) { fitVisit(accounting); x += p[0] / points.length; y += p[1] / points.length; }
  let xx = 0, xy = 0, yy = 0;
  for (const p of points) {
    fitVisit(accounting);
    const dx = p[0] - x, dy = p[1] - y;
    xx += dx * dx / points.length; xy += dx * dy / points.length; yy += dy * dy / points.length;
  }
  const gap = Math.hypot(xx - yy, 2 * xy), maximum = (xx + yy + gap) / 2;
  const minimum = Math.max(0, (xx + yy - gap) / 2);
  if (!Number.isFinite(maximum) || maximum <= MIN_NORMALIZED_SPAN || gap <= MIN_NORMALIZED_SPAN * Math.max(1, maximum)) throw new Error("参考直线TLS零跨度、无可靠方向或退化");
  // 最大特征向量的正交方向为TLS单位法向；统一符号仅为报告稳定。
  const angle = Math.atan2(2 * xy, xx - yy) / 2;
  let a = -Math.sin(angle), b = Math.cos(angle);
  if (a < 0 || (a === 0 && b < 0)) { a = -a; b = -b; }
  const c = -a * x - b * y;
  let lo = Infinity, hi = -Infinity, maxDistance = 0;
  const distances: number[] = [];
  for (const p of points) {
    fitVisit(accounting);
    const distance = Math.abs(a * (p[0] - x) + b * (p[1] - y));
    distances.push(distance); maxDistance = Math.max(maxDistance, distance);
    const along = -b * (p[0] - x) + a * (p[1] - y);
    lo = Math.min(lo, along); hi = Math.max(hi, along);
  }
  return { line: [a, b, c], eigenvalues: [minimum, maximum], span: hi - lo, center: [x,y], distances, maxDistance };
}
/** 固定对称逆平方根：每feature的两行贡献同一个秩2投影，不按线长或样本数增权。 */
function whitenFeature(block: number[][], accounting: ProjectiveFitAccounting): { rows: number[][]; condition: number } {
  let scale = 0;
  for (const row of block) for (const v of row) { fitVisit(accounting); scale = Math.max(scale, Math.abs(v)); }
  if (!Number.isFinite(scale) || scale === 0) throw new Error("feature行块非有限或零秩");
  const rows = block.map(row => row.map(v => (fitVisit(accounting), v / scale)));
  let a = 0, b = 0, d = 0;
  for (let k = 0; k < 9; k++) { fitVisit(accounting); a += rows[0][k] ** 2; b += rows[0][k] * rows[1][k]; d += rows[1][k] ** 2; }
  if (a === 0 || d === 0) throw new Error("feature行块秩不足");
  // 以正交余量计算det，避免a*d-b*b在近重合行时发生灾难消减。
  let remainder = 0;
  for (let k = 0; k < 9; k++) { fitVisit(accounting); remainder += (rows[1][k] - b / a * rows[0][k]) ** 2; }
  const rootDet = Math.sqrt(a * remainder), maximum = (a + d + Math.hypot(a - d, 2 * b)) / 2;
  const condition = maximum / rootDet;
  if (!Number.isFinite(condition) || condition > MAX_DESIGN_CONDITION) throw new Error("feature两行块秩不足或条件数病态");
  // G^(-1/2)=(G+sqrt(det G)I)^(-1)*sqrt(tr G+2sqrt(det G))。
  const divisor = rootDet * Math.sqrt(a + d + 2 * rootDet);
  const e = [Array<number>(9), Array<number>(9)];
  for (let k = 0; k < 9; k++) {
    fitVisit(accounting);
    e[0][k] = ((d + rootDet) * rows[0][k] - b * rows[1][k]) / divisor;
    e[1][k] = ((a + rootDet) * rows[1][k] - b * rows[0][k]) / divisor;
  }
  let aa = 0, ab = 0, bb = 0;
  for (let k = 0; k < 9; k++) { fitVisit(accounting); aa += e[0][k] ** 2; ab += e[0][k] * e[1][k]; bb += e[1][k] ** 2; }
  if (Math.max(Math.abs(aa - 1), Math.abs(ab), Math.abs(bb - 1)) > 1e-7 || !Number.isFinite(aa + ab + bb)) throw new Error("feature白化正交复核失败");
  return { rows: e, condition };
}
function safeLineProject(H: Homography, point: Point, sign: { value: number }, accounting: ProjectiveFitAccounting): Point {
  fitVisit(accounting);
  const [x, y] = point;
  const X = H[0] * x + H[1] * y + H[2], Y = H[3] * x + H[4] * y + H[5], w = H[6] * x + H[7] * y + H[8];
  if (!Number.isFinite(X + Y + w) || Math.abs(w) <= MIN_WEIGHT_RATIO * Math.max(Math.abs(X), Math.abs(Y), Math.abs(w))) throw new Error("直线投影分母为零、近极点或非有限");
  if (sign.value && sign.value !== Math.sign(w)) throw new Error("母版点或直边分母异号，域内存在极点");
  sign.value = Math.sign(w);
  const result: Point = [X / w, Y / w]; assertPoint(result); return result;
}
function evaluateLinesInternal(H: Homography, lines: ProjectiveLinePair[], accounting: ProjectiveFitAccounting, sign: { value: number }): ProjectiveLineEvaluation {
  const result: ProjectiveLineEvaluation = { lineResiduals: [], maxSourceEndpointDistancePx: 0, maxSupportPerpendicularDistancePx: 0, maxSupportSegmentDistancePx: 0 };
  for (const line of lines) {
    fitVisit(accounting);
    const measured = measureLine(line.reference, accounting);
    const p = safeLineProject(H, line.model[0], sign, accounting), q = safeLineProject(H, line.model[1], sign, accounting);
    const dx = q[0] - p[0], dy = q[1] - p[1], length = Math.hypot(dx, dy);
    if (!Number.isFinite(length) || length <= MIN_NORMALIZED_SPAN * Math.max(1, Math.hypot(...p), Math.hypot(...q))) throw new Error("投影有限直边退化");
    // 与H逆转置作用于源线数学等价；差分避免合法1e9坐标叉积中两个1e18项相消。
    fitVisit(accounting);
    const nx = -dy / length, ny = dx / length;
    // 常数项仅供可读报告；误差必须用局部差分，不能重新代入大坐标原点式。
    const predictedLine: [number, number, number] = [nx,ny,-nx*p[0]-ny*p[1]];
    const endpoint = [p,q].map(v => (fitVisit(accounting), Math.abs(measured.line[0]*(v[0]-measured.center[0])+measured.line[1]*(v[1]-measured.center[1])))) as [number, number];
    const perpendicular: number[] = [], segment: number[] = [];
    let maxPerpendicular = 0, maxSegment = 0;
    for (const v of line.reference) {
      fitVisit(accounting);
      const perp = Math.abs(nx*(v[0]-p[0])+ny*(v[1]-p[1]));
      const t = Math.max(0,Math.min(1,((v[0]-p[0])*(dx/length)+(v[1]-p[1])*(dy/length))/length));
      const dist = Math.hypot(v[0]-p[0]-t*dx,v[1]-p[1]-t*dy);
      if (!Number.isFinite(perp + dist)) throw new Error("直线像素残差非有限");
      perpendicular.push(perp); segment.push(dist); maxPerpendicular = Math.max(maxPerpendicular,perp); maxSegment = Math.max(maxSegment,dist);
    }
    const maxEndpoint = Math.max(...endpoint);
    result.lineResiduals.push({ measuredLine: measured.line, predictedLine, projectedModel: [p,q], sourceEndpointDistancesPx: endpoint,
      maxSourceEndpointDistancePx: maxEndpoint, supportPerpendicularDistancesPx: perpendicular, maxSupportPerpendicularDistancePx: maxPerpendicular,
      supportSegmentDistancesPx: segment, maxSupportSegmentDistancePx: maxSegment, tlsSupportDistancesPx: measured.distances,
      maxTlsSupportDistancePx: measured.maxDistance, supportSpanPx: measured.span, covarianceEigenvalues: measured.eigenvalues });
    result.maxSourceEndpointDistancePx = Math.max(result.maxSourceEndpointDistancePx,maxEndpoint);
    result.maxSupportPerpendicularDistancePx = Math.max(result.maxSupportPerpendicularDistancePx,maxPerpendicular);
    result.maxSupportSegmentDistancePx = Math.max(result.maxSupportSegmentDistancePx,maxSegment);
  }
  return result;
}
/** 独立评价fit或held；只返回三类原参考像素距离，不把1维误差充当点误差。 */
export function evaluateProjectiveLineResiduals(H: Homography, lines: ProjectiveLinePair[], accounting?: ProjectiveFitAccounting): ProjectiveLineEvaluation {
  const work = lineAccounting(accounting); validateLines(lines, work);
  fitVisit(work); const matrix = normalizeHomography(H); assertHomographyInvertible(matrix);
  return evaluateLinesInternal(matrix,lines,work,{value:0});
}
/** mixed分支独立目标；零线直接委托旧点式函数，不改变旧数值和计账语义。 */
export function fitProjectiveTransformWithLines(pairs: ProjectivePair[], lines: ProjectiveLinePair[], accounting?: ProjectiveFitAccounting): ProjectiveTransformWithLinesFit {
  if (Array.isArray(lines) && lines.length === 0) {
    return { ...fitProjectiveTransform(pairs, accounting), algorithm: 'point-only', lineResiduals: [], maxSourceEndpointDistancePx: 0, maxSupportPerpendicularDistancePx: 0, maxSupportSegmentDistancePx: 0 };
  }
  const work = lineAccounting(accounting);
  if (pairs.length < 4 || pairs.length > 64) throw new Error("混合单应拟合需要4..64对二维分布点");
  validateLines(lines,work);
  for (const pair of pairs) { fitVisit(work); assertPoint(pair.model); assertPoint(pair.reference); }
  // 唯一normalizer只来自训练点；支持数、线位置和held均不参与。
  const model = normalizePoints(pairs.map(p => (fitVisit(work),p.model)),work);
  const reference = normalizePoints(pairs.map(p => (fitVisit(work),p.reference)),work);
  assertTwoDimensional(model.points,"model侧",work); assertTwoDimensional(reference.points,"reference侧",work);
  const rows: number[][] = [], conditions: number[] = [];
  const append = (block: number[][]): void => { const white = whitenFeature(block,work); rows.push(...white.rows); conditions.push(white.condition); };
  for (let k = 0; k < pairs.length; k++) {
    fitVisit(work); const [u,v] = model.points[k], [x,y] = reference.points[k];
    append([[-u,-v,-1,0,0,0,x*u,x*v,x],[0,0,0,-u,-v,-1,y*u,y*v,y]]);
  }
  for (const line of lines) {
    fitVisit(work); const l = measureLine(line.reference,work).line;
    // 对偶变换Tr^(-T) l，绝不能写成Tr l。
    const a = l[0]/reference.transform[0], b = l[1]/reference.transform[4];
    const c = l[2]-a*reference.transform[2]-b*reference.transform[5];
    const block = line.model.map(p => { fitVisit(work); const u = model.transform[0]*p[0]+model.transform[2], v = model.transform[4]*p[1]+model.transform[5]; return [a*u,a*v,a,b*u,b*v,b,c*u,c*v,c]; });
    append(block);
  }
  const qrDiagonal = pivotedQrDiagonal(rows,work).sort((a,b)=>(fitVisit(work),b-a));
  const tolerance = Math.max(1/MAX_DESIGN_CONDITION,1024*rows.length*Number.EPSILON);
  if (!Number.isFinite(qrDiagonal[7]) || qrDiagonal[0] === 0 || qrDiagonal[7] <= qrDiagonal[0]*tolerance) throw new Error("混合DLT设计矩阵秩不足、近欠定或病态");
  const gram = Array.from({length:9},()=>Array<number>(9).fill(0));
  for (const row of rows) {
    // 与原点式一致：固定9×9 Gram内核按实际行计账。
    fitVisit(work); for (let j=0;j<9;j++) for (let k=0;k<9;k++) gram[j][k] += row[j]*row[k];
  }
  const eigen = symmetricEigen(gram,work), normalizedH = eigen.vectors.map(row=>(fitVisit(work),row[0]));
  const inverseReference = [1/reference.transform[0],0,-reference.transform[2]/reference.transform[0],0,1/reference.transform[4],-reference.transform[5]/reference.transform[4],0,0,1];
  fitVisit(work); const intermediate = multiply3(inverseReference,normalizedH);
  fitVisit(work); const H = normalizeHomography(multiply3(intermediate,model.transform) as Homography); assertHomographyInvertible(H);
  const sign = {value:0}, residualsPx: number[] = []; let maxResidualPx = 0;
  for (const pair of pairs) {
    fitVisit(work); const p = safeLineProject(H,pair.model,sign,work), residual = Math.hypot(p[0]-pair.reference[0],p[1]-pair.reference[1]);
    if (!Number.isFinite(residual)) throw new Error("拟合点像素残差非有限");
    residualsPx.push(residual); maxResidualPx = Math.max(maxResidualPx,residual);
  }
  const evaluated = evaluateLinesInternal(H,lines,work,sign);
  return {H,residualsPx,maxResidualPx,...evaluated,algorithm:'mixed-incidence-projector-dlt-v1',diagnostics:{modelTransform:model.transform,referenceTransform:reference.transform,featureBlockConditions:conditions,qrDiagonal,eigenvalues:eigen.values}};
}

/** 固定8维部分主元消元；奇异或非有限方程只拒绝本步。 */
function solveGeometricStep(gram: number[][], gradient: number[], lambda: number, work: ProjectiveFitAccounting): number[] | null {
  const a = gram.map((row,i) => (fitVisit(work), [...row.map((v,j)=>v+(i===j?lambda:0)),-gradient[i]]));
  if (a.some(row=>row.some(v=>!Number.isFinite(v)))) return null;
  for (let k=0;k<8;k++) {
    fitVisit(work); let pivot=k;
    for (let i=k+1;i<8;i++) { fitVisit(work); if (Math.abs(a[i][k])>Math.abs(a[pivot][k])) pivot=i; }
    if (a[pivot][k]===0) return null;
    [a[k],a[pivot]]=[a[pivot],a[k]];
    for (let i=k+1;i<8;i++) {
      fitVisit(work); const factor=a[i][k]/a[k][k]; a[i][k]=0;
      for (let j=k+1;j<=8;j++) a[i][j]-=factor*a[k][j];
    }
  }
  const step=Array<number>(8).fill(0);
  for (let i=7;i>=0;i--) {
    fitVisit(work); let rhs=a[i][8]; for (let j=i+1;j<8;j++) rhs-=a[i][j]*step[j];
    step[i]=rhs/a[i][i]; if (!Number.isFinite(step[i])) return null;
  }
  return step;
}
/** DLT仅为起点；固定像素几何目标、解析雅可比和单调LM，不读取holdout。 */
export function refineProjectiveTransformGeometric(initial: Homography, pairs: ProjectivePair[], lines: ProjectiveLinePair[], accounting?: ProjectiveFitAccounting): ProjectiveGeometricRefinement {
  const work=lineAccounting(accounting);
  if (pairs.length<4||pairs.length>100000) throw new Error("几何精化需要4..100000对二维分布点");
  validateLines(lines,work);
  for (const pair of pairs) { fitVisit(work); assertPoint(pair.model); assertPoint(pair.reference); }
  const model=normalizePoints(pairs.map(p=>(fitVisit(work),p.model)),work),reference=normalizePoints(pairs.map(p=>(fitVisit(work),p.reference)),work);
  const inverse=(t:number[])=>[1/t[0],0,-t[2]/t[0],0,1/t[4],-t[5]/t[4],0,0,1];
  const inverseReference=inverse(reference.transform);
  fitVisit(work); let H=normalizeHomography(initial); assertHomographyInvertible(H);
  fitVisit(work); const normalized=multiply3(multiply3(reference.transform,H),inverse(model.transform));
  let fixedIndex=0;for (let i=1;i<9;i++) { fitVisit(work); if (Math.abs(normalized[i])>Math.abs(normalized[fixedIndex])) fixedIndex=i; }
  const scale=Math.abs(normalized[fixedIndex]);
  if (!normalized.every(Number.isFinite)||scale===0) throw new Error("几何精化归一化单应非有限或为零");
  let Hn=normalized.map(v=>(fitVisit(work),v/scale)) as Homography;
  const indices=Array.from({length:9},(_,i)=>i).filter(i=>i!==fixedIndex);
  // 每个点两行；每条线仅两个母版端点，各一行，不按支持数或跨度加权。
  const observations:{model:Point; normalized:Point; center:Point; normal:Point|null}[]=pairs.map((p,i)=>(fitVisit(work),{model:p.model,normalized:model.points[i],center:p.reference,normal:null}));
  for (const line of lines) {
    fitVisit(work); const measured=measureLine(line.reference,work);
    for (const p of line.model) { fitVisit(work); observations.push({model:p,normalized:[model.transform[0]*p[0]+model.transform[2],model.transform[4]*p[1]+model.transform[5]],center:measured.center,normal:[measured.line[0],measured.line[1]]}); }
  }
  const evaluate=(matrix:Homography,strict:boolean):{cost:number;residuals:number[];residualsPx:number[];maxResidualPx:number}|null=>{
    fitVisit(work);
    // 数值合法性异常可拒绝；计账与取消始终在catch之外。
    try { if (matrix.some(v=>!Number.isFinite(v))) throw new Error("几何精化单应矩阵必须有限"); assertHomographyInvertible(matrix); }
    catch(error) { if(strict)throw error;return null; }
    const invalid=(message:string):null=>{if(strict)throw new Error(message);return null;};
    const residuals:number[]=[],residualsPx:number[]=[];let cost=0,maxResidualPx=0,sign=0;
    for (const o of observations) {
      fitVisit(work); const [x,y]=o.model;
      const X=matrix[0]*x+matrix[1]*y+matrix[2],Y=matrix[3]*x+matrix[4]*y+matrix[5],w=matrix[6]*x+matrix[7]*y+matrix[8];
      if (![X,Y,w].every(Number.isFinite)||Math.abs(w)<=MIN_WEIGHT_RATIO*Math.max(Math.abs(X),Math.abs(Y),Math.abs(w))) return invalid("几何精化投影分母为零、近极点或非有限");
      if (sign&&sign!==Math.sign(w)) return invalid("母版点或直边分母异号，域内存在极点");sign=Math.sign(w);
      const p:Point=[X/w,Y/w];
      try { assertPoint(p); } catch(error) { if(strict)throw error;return null; }
      const dx=p[0]-o.center[0],dy=p[1]-o.center[1],values=o.normal?[o.normal[0]*dx+o.normal[1]*dy]:[dx,dy];
      for (const r of values) { fitVisit(work); residuals.push(r);cost+=r*r; }
      if (!Number.isFinite(cost)) return invalid("几何精化像素代价非有限");
      if (!o.normal) { const r=Math.hypot(dx,dy);residualsPx.push(r);maxResidualPx=Math.max(maxResidualPx,r); }
    }
    return {cost,residuals,residualsPx,maxResidualPx};
  };
  let state=evaluate(H,true)!;
  const initialCost=state.cost,initialMaxPointResidualPx=state.maxResidualPx;
  const normalEquations=()=>{
    const gram=Array.from({length:8},()=>Array<number>(8).fill(0)),gradient=Array<number>(8).fill(0);let rowIndex=0;
    for (const o of observations) {
      fitVisit(work);const q=[o.normalized[0],o.normalized[1],1],w=Hn[6]*q[0]+Hn[7]*q[1]+Hn[8];
      const x=(Hn[0]*q[0]+Hn[1]*q[1]+Hn[2])/w,y=(Hn[3]*q[0]+Hn[4]*q[1]+Hn[5])/w;
      for (const [nx,ny] of o.normal?[o.normal]:[[1,0],[0,1]]) {
        // 链式导数：先对归一化商求导，再还原参考像素尺度。
        fitVisit(work); const row=indices.map(k=>q[k%3]*((k<3?nx:k<6?ny:-(nx*x+ny*y)))/(w*reference.transform[0]));
        fitVisit(work); const r=state.residuals[rowIndex++];
        for (let j=0;j<8;j++) { gradient[j]+=row[j]*r;for(let k=0;k<8;k++)gram[j][k]+=row[j]*row[k]; }
      }
    }
    if (gram.some(row=>row.some(v=>!Number.isFinite(v)))||gradient.some(v=>!Number.isFinite(v))) throw new Error("几何精化雅可比或法方程非有限");
    return {gram,gradient};
  };
  let equations=normalEquations(),lambda=1e-3*Math.max(...equations.gram.map((row,i)=>row[i]));
  let iterations=0,acceptedSteps=0;
  let stopReason:ProjectiveGeometricRefinement["diagnostics"]["stopReason"]='iteration-limit';
  if (state.cost===0||lambda===0) stopReason='no-improvement';
  else for (let iteration=0;iteration<100;iteration++) {
    fitVisit(work);
    if (lambda>1e16) { stopReason='lambda-limit';break; }
    iterations++;
    const step=solveGeometricStep(equations.gram,equations.gradient,lambda,work);
    if (!step) { lambda*=10;if(lambda>1e16){stopReason='lambda-limit';break;}continue; }
    if (Math.hypot(...step)<1e-12*(1+Math.hypot(...indices.map(i=>Hn[i])))) { stopReason='step-size';break; }
    const candidate=Hn.slice() as Homography;for (let i=0;i<8;i++) { fitVisit(work);candidate[indices[i]]+=step[i]; }
    fitVisit(work);let candidateH:Homography|null;
    try { candidateH=normalizeHomography(multiply3(multiply3(inverseReference,candidate),model.transform) as Homography); }
    catch { candidateH=null; }
    const next=candidateH?evaluate(candidateH,false):null;
    if (next&&next.cost<state.cost) {
      const relative=(state.cost-next.cost)/state.cost;
      Hn=candidate;H=candidateH!;state=next;acceptedSteps++;lambda/=10;
      if (relative<1e-12) { stopReason='relative-improvement';break; }
      if (iteration<99) equations=normalEquations();
    } else lambda*=10;
    if (lambda>1e16) { stopReason='lambda-limit';break; }
  }
  const evaluated=evaluateLinesInternal(H,lines,work,{value:0});
  return {H:normalizeHomography(H),residualsPx:state.residualsPx,maxResidualPx:state.maxResidualPx,...evaluated,algorithm:'geometric-ls-lm-v1',
    diagnostics:{initialH:[...initial],initialCost,finalCost:state.cost,initialMaxPointResidualPx,iterations,acceptedSteps,stopReason,fixedIndex,lambdaFinal:lambda}};
}

function splitCage(cage: IntervalCage): [IntervalCage, IntervalCage] {
  const a0 = averagePoint(cage[0], cage[1]);
  const a1 = averagePoint(cage[1], cage[2]);
  const a2 = averagePoint(cage[2], cage[3]);
  const b0 = averagePoint(a0, a1);
  const b1 = averagePoint(a1, a2);
  const middle = averagePoint(b0, b1);
  return [[cage[0], a0, b0, middle], [middle, b1, a2, cage[3]]];
}
function intervalHull(points: Interval[]): Interval {
  return {
    lo: nextDown(Math.min(...points.map((point) => point.lo))),
    hi: nextUp(Math.max(...points.map((point) => point.hi))),
  };
}
function polynomialJets(points: Interval[]): Interval[] {
  // 第k项由该阶Bernstein导数控制多边形凸包包住整个[0,1]，不是0点Taylor系数。
  const jets: Interval[] = [];
  let controls = points;
  for (let order = 0; order <= 3; order += 1) {
    jets.push(intervalHull(controls));
    const factor = (controls.length - 1) / (order + 1);
    controls = controls.slice(1).map((point, index) => ivScale(ivSub(point, controls[index]), factor));
  }
  jets.push(iv(0));
  return jets;
}
function quotientJets(cage: IntervalCage, axis: 0 | 1): Interval[] {
  const numerator = polynomialJets(cage.map((point) => point[axis]));
  const denominator = polynomialJets(cage.map((point) => point[2]));
  const quotient: Interval[] = [];
  for (let degree = 0; degree <= 4; degree += 1) {
    const terms: Interval[] = [];
    for (let k = 1; k <= degree; k += 1) {
      if (k < denominator.length) terms.push(ivMul(denominator[k], quotient[degree - k]));
    }
    quotient.push(ivDiv(ivSub(degree < numerator.length ? numerator[degree] : iv(0), ivSum(terms)), denominator[0]));
  }
  return quotient;
}
function endpointValueDerivative(cage: IntervalCage, axis: 0 | 1, end: 0 | 3): [Interval, Interval] {
  const neighbor = end === 0 ? 1 : 2;
  const numerator = cage[end][axis];
  const denominator = cage[end][2];
  const numeratorDerivative = ivScale(ivSub(cage[end][axis], cage[neighbor][axis]), end === 0 ? -3 : 3);
  const denominatorDerivative = ivScale(ivSub(cage[end][2], cage[neighbor][2]), end === 0 ? -3 : 3);
  const value = ivDiv(numerator, denominator);
  const derivative = ivDiv(ivSub(numeratorDerivative, ivMul(denominatorDerivative, value)), denominator);
  return [value, derivative];
}
function certifiedHermite(cage: IntervalCage): { curve: Cubic; bound: number } {
  const x = quotientJets(cage, 0);
  const y = quotientJets(cage, 1);
  const [startX, startDerivativeX] = endpointValueDerivative(cage, 0, 0);
  const [startY, startDerivativeY] = endpointValueDerivative(cage, 1, 0);
  const [endX, endDerivativeX] = endpointValueDerivative(cage, 0, 3);
  const [endY, endDerivativeY] = endpointValueDerivative(cage, 1, 3);
  const controls: [Interval, Interval][] = [
    [startX, startY],
    [ivAdd(startX, ivScale(startDerivativeX, 1 / 3)), ivAdd(startY, ivScale(startDerivativeY, 1 / 3))],
    [ivSub(endX, ivScale(endDerivativeX, 1 / 3)), ivSub(endY, ivScale(endDerivativeY, 1 / 3))],
    [endX, endY],
  ];
  let rounding = 0;
  const curve = controls.map(([cx, cy]) => {
    const px = ivMidpoint(cx);
    const py = ivMidpoint(cy);
    rounding = Math.max(rounding, Math.hypot(px.radius, py.radius));
    return [px.value, py.value] as Point;
  }) as Cubic;
  const interpolation = nextUp(Math.hypot(ivMaxAbs(x[4]), ivMaxAbs(y[4])) / 16);
  const bound = nextUp(interpolation + nextUp(rounding));
  if (!Number.isFinite(bound) || curve.some((point) => point.some((value) => !Number.isFinite(value)))) {
    throw new Error("无法认证：Hermite误差界或控制点非有限数");
  }
  return { curve, bound };
}

export function flattenRationalCubic(
  curve: RationalCubic,
  tolerance: number,
  signal?: AbortSignal,
  budget: WorkBudget = { remaining: MAX_WORK },
): RationalCubicFlattenResult {
  checkAbort(signal);
  if (!Number.isFinite(tolerance) || tolerance <= 0 || tolerance > 0.1) {
    throw new Error("tolerance必须为大于0且不超过0.1源像素的有限数");
  }
  checkBudget(budget);
  const initialRemaining = budget.remaining;
  consume(budget, signal);
  const normalized = normalizeRational(curve);
  const root: Node = {
    cage: curveCage(normalized), t0: 0, t1: 1, depth: 0,
  };
  const stack: Node[] = [root];
  const segments: FlattenedCubicSegment[] = [];
  while (stack.length > 0) {
    consume(budget, signal);
    const node = stack.pop()!;
    let candidate: { curve: Cubic; bound: number };
    try {
      candidate = certifiedHermite(node.cage);
    } catch (error) {
      if (node.depth >= MAX_DEPTH) throw new Error(`无法认证曲线区间：${error instanceof Error ? error.message : String(error)}`);
      candidate = { curve: [[0, 0], [0, 0], [0, 0], [0, 0]], bound: Number.POSITIVE_INFINITY };
    }
    if (candidate.bound <= tolerance) {
      segments.push({ curve: candidate.curve, t0: node.t0, t1: node.t1, certifiedErrorPx: candidate.bound });
      if (segments.length > MAX_SEGMENTS) throw new Error(`普通Bezier输出超过${MAX_SEGMENTS}段上限`);
      continue;
    }
    if (node.depth >= MAX_DEPTH) throw new Error("达到最大细分深度，仍有区间无法认证");
    const middle = node.t0 + (node.t1 - node.t0) / 2;
    if (middle <= node.t0 || middle >= node.t1) throw new Error("参数区间无法继续二分，误差不可认证");
    consume(budget, signal);
    const [left, right] = splitCage(node.cage);
    stack.push({ cage: right, t0: middle, t1: node.t1, depth: node.depth + 1 });
    stack.push({ cage: left, t0: node.t0, t1: middle, depth: node.depth + 1 });
  }

  const adjustments = segments.map(() => { consume(budget, signal); return 0; });
  let maxTangentGap = 0;
  for (let index = 1; index < segments.length; index += 1) {
    consume(budget, signal);
    const left = segments[index - 1].curve;
    const right = segments[index].curve;
    const join = left[3];
    const oldRightStart = right[0];
    const leftWidth = segments[index - 1].t1 - segments[index - 1].t0;
    const rightWidth = segments[index].t1 - segments[index].t0;
    const incoming: Point = [(join[0] - left[2][0]) / leftWidth, (join[1] - left[2][1]) / leftWidth];
    const outgoing: Point = [(right[1][0] - oldRightStart[0]) / rightWidth, (right[1][1] - oldRightStart[1]) / rightWidth];
    const tangent: Point = [(incoming[0] + outgoing[0]) / 2, (incoming[1] + outgoing[1]) / 2];
    const oldLeftControl = left[2];
    const oldRightControl = right[1];
    left[2] = [join[0] - tangent[0] * leftWidth, join[1] - tangent[1] * leftWidth];
    right[0] = join;
    right[1] = [join[0] + tangent[0] * rightWidth, join[1] + tangent[1] * rightWidth];
    adjustments[index - 1] = Math.max(adjustments[index - 1], Math.hypot(left[2][0] - oldLeftControl[0], left[2][1] - oldLeftControl[1]));
    adjustments[index] = Math.max(adjustments[index], Math.hypot(right[0][0] - oldRightStart[0], right[0][1] - oldRightStart[1]),
      Math.hypot(right[1][0] - oldRightControl[0], right[1][1] - oldRightControl[1]));
    maxTangentGap = Math.max(maxTangentGap,
      Math.hypot((join[0] - left[2][0]) / leftWidth - (right[1][0] - join[0]) / rightWidth,
        (join[1] - left[2][1]) / leftWidth - (right[1][1] - join[1]) / rightWidth));
  }
  let maxCertifiedErrorPx = 0;
  let coordinateScale = 1;
  for (let index = 0; index < segments.length; index += 1) {
    consume(budget, signal);
    const segment = segments[index];
    segment.certifiedErrorPx = nextUp(segment.certifiedErrorPx + nextUp(adjustments[index]));
    maxCertifiedErrorPx = Math.max(maxCertifiedErrorPx, segment.certifiedErrorPx);
    for (const point of segment.curve) coordinateScale = Math.max(coordinateScale, Math.abs(point[0]), Math.abs(point[1]));
  }
  if (!Number.isFinite(maxCertifiedErrorPx) || maxCertifiedErrorPx > tolerance) {
    throw new Error("拼接数值修正后误差证书超过tolerance，拒绝返回伪证书");
  }
  const c1 = Number.isFinite(maxTangentGap) && maxTangentGap <= 64 * Number.EPSILON * coordinateScale;
  if (!c1) throw new Error("无法认证拼接C1连续性");
  return {
    curves: segments.map((segment) => { consume(budget, signal); return segment.curve; }),
    segments,
    maxCertifiedErrorPx,
    continuity: { c0: true, c1, maxEndpointGapPx: 0, maxTangentGapPx: maxTangentGap },
    workUsed: initialRemaining - budget.remaining,
    budgetRemaining: budget.remaining,
  };
}
function curveCage(curve: RationalCubic): IntervalCage {
  return curve.map(pointToInterval) as IntervalCage;
}
