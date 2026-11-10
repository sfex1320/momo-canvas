import assert from "node:assert/strict";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import * as esbuild from "../node_modules/.pnpm/esbuild@0.28.1/node_modules/esbuild/lib/main.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = resolve(root, process.env.MOMO_QA_EVIDENCE ?? process.env.VECTOR_PROJECTION_EVIDENCE_DIR ?? "work/agent-runs/20261027-vector-reference-production/t1/.build");
mkdirSync(outDir, { recursive: true });
const outfile = resolve(outDir, "projectiveProjection.mjs");
await esbuild.build({
  stdin: { contents: "export * from './projectiveProjection'; export { PROJECTIVE_WORK_MAXIMUM } from './projectiveWork';", resolveDir: resolve(root, "src/core/vectorRebuild") },
  outfile,
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node20",
  logLevel: "warning",
});
const geometry = await import(`${new URL(`file://${outfile.replaceAll("\\", "/")}`).href}?t=${Date.now()}`);
const {
  PROJECTIVE_WORK_MAXIMUM,
  fitProjectiveTransform,
  projectRationalCubic,
  evaluateRationalCubic,
  flattenRationalCubic,
} = geometry;

const results = [];
const failures = [];
function test(name, body) {
  try {
    body();
    results.push({ name, status: "passed" });
  } catch (error) {
    const message = error instanceof Error ? error.stack : String(error);
    failures.push({ name, message });
    results.push({ name, status: "failed", message });
  }
}
function throws(body, pattern) {
  assert.throws(body, pattern);
}
function near(actual, expected, epsilon = 1e-8) {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} != ${expected} (>${epsilon})`);
}
function pointNear(actual, expected, epsilon = 1e-8) {
  near(actual[0], expected[0], epsilon);
  near(actual[1], expected[1], epsilon);
}
function applyH(H, [x, y]) {
  const a = H[0] * x + H[1] * y + H[2];
  const b = H[3] * x + H[4] * y + H[5];
  const d = H[6] * x + H[7] * y + H[8];
  return [a / d, b / d];
}
function cubicPoint(curve, t) {
  const u = 1 - t;
  const b = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [0, 1].map((axis) => curve.reduce((sum, point, i) => sum + b[i] * point[axis], 0));
}
function rationalPoint(curve, t) {
  const u = 1 - t;
  const b = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  const xyz = [0, 1, 2].map((axis) => curve.reduce((sum, point, i) => sum + b[i] * point[axis], 0));
  return [xyz[0] / xyz[2], xyz[1] / xyz[2]];
}
function asRational(curve) {
  return curve.map(([x, y]) => [x, y, 1]);
}
function independentFlattenError(curve, flattened) {
  let observed = 0;
  for (const segment of flattened.segments) {
    for (let i = 0; i <= 200; i += 1) {
      const local = i / 200;
      const t = segment.t0 + (segment.t1 - segment.t0) * local;
      const expected = rationalPoint(curve, t);
      const actual = cubicPoint(segment.curve, local);
      observed = Math.max(observed, Math.hypot(actual[0] - expected[0], actual[1] - expected[1]));
    }
  }
  return observed;
}
function checkFlatten(curve, tolerance, budget) {
  const flattened = flattenRationalCubic(curve, tolerance, undefined, budget);
  assert.ok(flattened.curves.length > 0 && flattened.curves.length <= 5000);
  assert.ok(flattened.maxCertifiedErrorPx <= tolerance);
  assert.equal(flattened.continuity.c0, true);
  assert.equal(flattened.continuity.c1, true);
  assert.equal(flattened.continuity.maxEndpointGapPx, 0);
  assert.ok(flattened.continuity.maxTangentGapPx <= 1e-8);
  assert.ok(flattened.workUsed > 0 && flattened.workUsed <= PROJECTIVE_WORK_MAXIMUM);
  for (const segment of flattened.segments) {
    assert.equal(segment.curve.length, 4);
    assert.ok(segment.certifiedErrorPx <= tolerance);
    assert.ok(segment.t0 < segment.t1);
  }
  const observed = independentFlattenError(curve, flattened);
  assert.ok(observed <= flattened.maxCertifiedErrorPx + 1e-9,
    `独立密采样误差 ${observed} 超过证书 ${flattened.maxCertifiedErrorPx}`);
  pointNear(flattened.curves[0][0], rationalPoint(curve, 0), 1e-7);
  pointNear(flattened.curves.at(-1)[3], rationalPoint(curve, 1), 1e-7);
  return { flattened, observed };
}

const H = [1.2, 0.18, 12, -0.1, 0.92, -7, 0.0007, -0.0004, 1];
const model = [[0, 0], [80, 0], [0, 60], [90, 70], [35, 20], [120, 45]];
const reference = model.map((point) => applyH(H, point));
const pairs = model.map((point, i) => ({ model: point, reference: reference[i] }));

test("手写H：六点拟合、全点残差与独立留出", () => {
  const fit = fitProjectiveTransform(pairs);
  assert.equal(fit.residualsPx.length, 6);
  assert.ok(fit.maxResidualPx < 1e-8);
  for (const point of [[55, 90], [15, 35], [140, 110]]) {
    const projected = applyH(fit.H, point);
    pointNear(projected, applyH(H, point), 1e-7);
    assert.ok(Math.hypot(projected[0] - applyH(H, point)[0], projected[1] - applyH(H, point)[1]) <= 2);
  }
});

test("恰好四点可解且不剔除异常对应点", () => {
  assert.equal(fitProjectiveTransform(pairs.slice(0, 4)).residualsPx.length, 4);
  const dirty = structuredClone(pairs);
  dirty.push({ model: [22, 77], reference: [200, -90] });
  const fit = fitProjectiveTransform(dirty);
  assert.equal(fit.residualsPx.length, 7);
  assert.ok(fit.maxResidualPx > 1);
});

test("少点、近共线、重复点和极端坐标明确拒绝", () => {
  throws(() => fitProjectiveTransform(pairs.slice(0, 3)), /至少.*4/);
  const line = Array.from({ length: 6 }, (_, i) => {
    const p = [i + 1, 2 * (i + 1) + 3];
    return { model: p, reference: applyH(H, p) };
  });
  throws(() => fitProjectiveTransform(line), /退化|秩|病态/);
  const repeated = pairs.map((_, i) => ({ model: i === 5 ? [8, 9] : [8, 9], reference: reference[i] }));
  throws(() => fitProjectiveTransform(repeated), /退化|秩|病态/);
  throws(() => fitProjectiveTransform([{ model: [1e12, 0], reference: [0, 0] }, ...pairs.slice(1)]), /坐标/);
  throws(() => fitProjectiveTransform([{ model: [Number.NaN, 0], reference: [0, 0] }, ...pairs.slice(1)]), /有限|坐标/);
});

test("二轮审查：四点三共线及多点线族精确/近欠定拒绝", () => {
  const rankH = [1.72, 0.18, 12, -0.1, 0.88, -7, 0.0007, -0.0004, 1];
  const toPairs = (models) => models.map((point) => ({ model: point, reference: applyH(rankH, point) }));
  const four = [[-3, -3], [-1, 1], [2, 7], [4, -1]];
  throws(() => fitProjectiveTransform(toPairs(four)), /秩|欠定|病态|退化/);
  const family = [[-3, -3], [-1, 1], [1, 5], [2, 7], [4, 11], [4, -1]];
  throws(() => fitProjectiveTransform(toPairs(family)), /秩|欠定|病态|退化/);
  const nearly = family.map(([x, y], index) => [x, index === 2 ? y + 1e-12 : y]);
  throws(() => fitProjectiveTransform(toPairs(nearly)), /秩|欠定|病态|退化/);
});

const ordinary = [[4, 8], [25, 70], [100, 15], [130, 80]];
const affine = [1.4, 0.2, 5, -0.1, 0.9, -3, 0, 0, 1];
test("仿射特例：非直Bezier独立直接投影一致", () => {
  const projected = projectRationalCubic(asRational(ordinary), affine);
  for (let i = 0; i <= 40; i += 1) {
    const t = i / 40;
    pointNear(evaluateRationalCubic(projected, t), applyH(affine, cubicPoint(ordinary, t)), 1e-8);
  }
});

const rational = [[4, 8, 1], [35, 105, 1.4], [145, 5, 0.8], [180, 110, 1.1]];
test("真正有理Bezier：H保留权重且与独立齐次投影一致", () => {
  const projected = projectRationalCubic(rational, H);
  assert.ok(projected.some((point, i) => Math.abs(point[2] - rational[i][2]) > 1e-6));
  for (let i = 0; i <= 60; i += 1) {
    const t = i / 60;
    const source = rationalPoint(rational, t);
    pointNear(evaluateRationalCubic(projected, t), applyH(H, source), 2e-8);
  }
});

test("极点、零分母、符号不定及近极点拒绝", () => {
  throws(() => projectRationalCubic([[0, 0, 1], [1, 2, 1], [2, 2, -1], [3, 0, 1]], affine), /分母|符号/);
  throws(() => projectRationalCubic([[0, 0, 1], [1, 2, 0], [2, 2, 1], [3, 0, 1]], affine), /分母|权重/);
  throws(() => projectRationalCubic([[0, 0, 1], [1, 2, 1], [2, 2, 1], [3e-16, 0, 1e-16]], affine), /近极点|分母/);
  throws(() => projectRationalCubic(asRational(ordinary), [0, 0, 1, 0, 1, 0, 1, 0, -70]), /分母|符号|近极点/);
  throws(() => projectRationalCubic([[1e12, 0, 1], [1, 2, 1], [2, 2, 1], [3, 0, 1]], affine), /坐标/);
});

test("二轮审查：手工H复用奇异/强消数病态入口门", () => {
  const p = [1e9, 1e9 - 1e-7, 1];
  const curve = [p, p, p, p];
  const illConditioned = [1e12, -1e12, 1, 0, 1, 0, 0, 0, 1];
  throws(() => projectRationalCubic(curve, illConditioned), /奇异|可逆|病态/);
});

let denseEvidence;
test("普通Bezier近似：独立密采样、全段证书和端点", () => {
  const curve = asRational(ordinary);
  const budget = { remaining: PROJECTIVE_WORK_MAXIMUM };
  const { flattened, observed } = checkFlatten(curve, 0.05, budget);
  assert.equal(budget.remaining, PROJECTIVE_WORK_MAXIMUM - flattened.workUsed);
  denseEvidence = { observed, certified: flattened.maxCertifiedErrorPx, segments: flattened.curves.length };
});

test("透视有理曲线、拼接C0/C1与误差门", () => {
  const projected = projectRationalCubic(rational, H);
  const { flattened } = checkFlatten(projected, 0.05);
  assert.ok(flattened.curves.length > 1);
  for (let i = 1; i < flattened.curves.length; i += 1) {
    assert.equal(flattened.curves[i - 1][3], flattened.curves[i][0]);
  }
});

test("小尺度曲线仍认证，不降低几何门", () => {
  checkFlatten(asRational([[0, 0], [0.00002, 0.00009], [0.00008, -0.00003], [0.0001, 0.00004]]), 1e-6);
});

test("审查Critical：R(t)=1/(1+t)真实端点与全段证书", () => {
  const curve = [[1, 0, 1], [1, 0, 4 / 3], [1, 0, 5 / 3], [1, 0, 2]];
  const { flattened, observed } = checkFlatten(curve, 0.1);
  pointNear(flattened.curves.at(-1)[3], [0.5, 0], 1e-12);
  assert.ok(observed <= flattened.maxCertifiedErrorPx + 1e-12);
});

test("审查Important：目标全共线/极近共线即使残差小也拒绝", () => {
  const models = [[-3, -3], [-1, 4], [0, -2], [2, 0], [4, 1], [5, -4]];
  const collinear = models.map(([x, y]) => {
    const q = (x + y) / (x - y + 20);
    return { model: [x, y], reference: [q, 2 * q + 3] };
  });
  throws(() => fitProjectiveTransform(collinear), /二维|退化|秩|病态|可逆/);
  const nearly = collinear.map((pair, index) => ({
    model: pair.model,
    reference: [pair.reference[0], pair.reference[1] + (index % 2 ? 1e-11 : -1e-11)],
  }));
  throws(() => fitProjectiveTransform(nearly), /二维|退化|秩|病态|可逆/);
});

test("审查Important：非均匀段按原t归一的全局C1", () => {
  const curve = [[0, 0, 0.1], [0, 0, 0.2], [1, 0, 0.5], [2, 0, 1]];
  const { flattened } = checkFlatten(curve, 0.1);
  for (let index = 1; index < flattened.segments.length; index += 1) {
    const left = flattened.segments[index - 1];
    const right = flattened.segments[index];
    const leftDerivative = [0, 1].map((axis) => 3 * (left.curve[3][axis] - left.curve[2][axis]) / (left.t1 - left.t0));
    const rightDerivative = [0, 1].map((axis) => 3 * (right.curve[1][axis] - right.curve[0][axis]) / (right.t1 - right.t0));
    near(leftDerivative[0], rightDerivative[0], 1e-8);
    near(leftDerivative[1], rightDerivative[1], 1e-8);
  }
});

test("tolerance及运行中数值有界拒绝", () => {
  for (const tolerance of [0, -1, 0.10001, Number.NaN, Number.POSITIVE_INFINITY]) {
    throws(() => flattenRationalCubic(asRational(ordinary), tolerance), /tolerance/);
  }
  throws(() => flattenRationalCubic([[1e12, 0, 1], [1, 2, 1], [2, 2, 1], [3, 0, 1]], 0.1), /坐标/);
  throws(() => evaluateRationalCubic(asRational(ordinary), -0.1), /参数/);
  throws(() => evaluateRationalCubic(asRational(ordinary), Number.NaN), /参数/);
});

test("预取消与同步循环signal轮询（非UI事件递送）", () => {
  const controller = new AbortController();
  controller.abort();
  throws(() => flattenRationalCubic(asRational(ordinary), 0.05, controller.signal), /取消|aborted/i);
  let checks = 0;
  const signal = { get aborted() { checks += 1; return checks > 18; } };
  throws(() => flattenRationalCubic(projectRationalCubic(rational, H), 0.001, signal), /取消|aborted/i);
  assert.ok(checks > 18);
});

test("budget实际扣减且耗尽明确失败", () => {
  throws(() => flattenRationalCubic(projectRationalCubic(rational, H), 0.001, undefined, { remaining: 1 }), /预算|budget/i);
  throws(() => flattenRationalCubic(asRational(ordinary), 0.05, undefined, { remaining: 0 }), /预算|budget/i);
  throws(() => flattenRationalCubic(asRational(ordinary), 0.05, undefined, { remaining: PROJECTIVE_WORK_MAXIMUM + 1 }), new RegExp(String(PROJECTIVE_WORK_MAXIMUM)));
});

test("可选fit计账保留原数值结果，实际N访问/固定9维Jacobi内核受同预算与取消约束", () => {
  const h = [1.1, .13, 7, -.04, .9, 11, .001, -.002, 1];
  for (const n of [4, 6, 16, 64]) {
    const points = Array.from({length:n}, (_,i) => [Math.cos(i*2*Math.PI/n)*40+50,Math.sin(i*2*Math.PI/n)*30+40]);
    const pairs = points.map(p => ({ model:p,reference:applyH(h,p) }));
    const plain = fitProjectiveTransform(pairs), budget = {remaining:PROJECTIVE_WORK_MAXIMUM};
    assert.deepEqual(fitProjectiveTransform(pairs, {budget}), plain);
    const used = PROJECTIVE_WORK_MAXIMUM-budget.remaining;
    assert.ok(used > n && used < PROJECTIVE_WORK_MAXIMUM);
    assert.throws(() => fitProjectiveTransform(pairs, {budget:{remaining:used-1}}), /预算/);
    const exact = {remaining:used};
    assert.deepEqual(fitProjectiveTransform(pairs, {budget:exact}), plain);
    assert.equal(exact.remaining, 0);
  }
  const pairs = [[0,0],[20,0],[20,20],[0,20]].map(p => ({model:p,reference:p}));
  const controller = new AbortController(); controller.abort();
  assert.throws(() => fitProjectiveTransform(pairs, {budget:{remaining:PROJECTIVE_WORK_MAXIMUM},signal:controller.signal}), /取消/);
  assert.throws(() => fitProjectiveTransform(pairs, {budget:{remaining:PROJECTIVE_WORK_MAXIMUM + 1}}), new RegExp(String(PROJECTIVE_WORK_MAXIMUM)));
  let checks=0; const signal = {get aborted(){ return ++checks>20; }};
  assert.throws(() => fitProjectiveTransform(pairs, {budget:{remaining:PROJECTIVE_WORK_MAXIMUM},signal}), /取消/);
});

const report = {
  status: failures.length ? "RED" : "GREEN",
  tests: results,
  assertions: results.length,
  failures,
  denseIndependentSampleEvidence: denseEvidence,
  nativeRuntime: {
    execPath: process.execPath,
    platform: process.platform,
    TEMP: process.env.TEMP,
    TMP: process.env.TMP,
    TMPDIR: process.env.TMPDIR,
    outputRealPath: realpathSync(outDir),
  },
  cancellationScope: "同步纯函数只验证预取消、计算循环主动读取signal.aborted及预算有界；不声称浏览器setTimeout或实际UI运行中取消已验收。",
  boundsBasis: "各阶Bernstein导数控制多边形凸包与商Leibniz递推包围全段f^(k)/k!；Hermite分量误差max|f^(4)|/384，jets归一化时为hypot(Rjet4)/16；另加外向舍入控制点与拼接修正量。",
};
writeFileSync(resolve(outDir, "results.json"), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
if (failures.length) throw new Error(`${failures.length}项测试失败`);
