// 收据重算容差快测：node --experimental-strip-types src/core/vectorRebuild/receiptTolerance.test.ts
// @ts-ignore 独立 Node 快测；产品 tsconfig 不要求安装 Node 类型。
import assert from "node:assert/strict";
// @ts-ignore 仅在快测进程内解析无扩展名模块及转换参数属性。
import { registerHooks, stripTypeScriptTypes } from "node:module";
import type { VectorObservedLine, VectorObservedCurve, VectorProjectiveRedrawObject, VectorProjectiveRedrawPlan } from "../types.ts";
import type { Homography, Point } from "./projectiveProjection.ts";
import type { ProjectiveRedrawObjectReport } from "./projectiveRedraw.ts";

registerHooks({
  resolve(specifier: string, context: unknown, nextResolve: (s: string, c: unknown) => unknown) {
    try { return nextResolve(specifier, context); }
    catch (error) {
      if (specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) return nextResolve(`${specifier}.ts`, context);
      throw error;
    }
  },
  load(url: string, context: unknown, nextLoad: (s: string, c: unknown) => { format: string; source: unknown }) {
    const loaded = nextLoad(url, context);
    return url.endsWith(".ts")
      ? { format: "module", source: stripTypeScriptTypes(String(loaded.source), { mode: "transform", sourceUrl: url }) }
      : loaded;
  },
});
const product = await import("./projectiveRedraw.ts");
const editor = await import("./referenceRedrawEditor.ts");
const draft = await import("./draft.ts");

const identity: Homography = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const front: Homography = [1.1, .12, 120, .08, .9, 100, .0007, -.0004, 1];
const back = front.map((v, i) => i < 3 ? v - 24 * front[i + 6] : i < 6 ? v + 36 * front[i + 3] : v) as Homography;
function project(h: Homography, [x, y]: Point): Point {
  const w = h[6] * x + h[7] * y + h[8];
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
}
const source = { hash: "b".repeat(64), width: 800, height: 800, revision: 1 };
const reference = { hash: "c".repeat(64), width: 800, height: 800 };
const binding = { source, reference, referenceToSource: identity };
const models: Point[] = [[0, 0], [100, 0], [100, 100], [0, 100], [25, 35], [70, 40]];
const measured = (id: string, p: Point) => ({ id, reference: p, source: "measured" as const, uncertaintyPx: null, evidence: "合成读值" });
const observedLine: VectorObservedLine = {
  id: "观测线", inventoryId: "线清单", status: "visible", origin: "manual-measured", evidence: "合成", reason: "合成",
  masterStatus: "unknown", masterReason: "二维观测", binding, roi: [0, 0, 800, 800], supportDepth: [0, 0, 1], incidentFaceIDs: [],
  endpoints: [0, 1].map((t, i) => ({ ...measured(`端${i}`, [200 + 400 * t, 450 + 80 * t]), kind: "visible-boundary" as const })) as VectorObservedLine["endpoints"],
  samples: [.15, .3, .5, .7, .85].map((t, i) => ({ ...measured(`线样本${i}`, [200 + 400 * t, 450 + 80 * t]), role: i % 2 === 0 ? "fit" : "holdout" })),
};
const observedCurve: VectorObservedCurve = {
  ...observedLine, id: "观测曲线", inventoryId: "曲线清单", monotoneAxis: "x", monotoneSign: 1,
  endpoints: [{ sampleId: "曲样本0", kind: "visible-boundary" }, { sampleId: "曲样本8", kind: "visible-boundary" }],
  samples: Array.from({ length: 9 }, (_, i) => {
    const t = i / 8;
    return { ...measured(`曲样本${i}`, [400 + 300 * t, 600 + 40 * t + 12 * t * (1 - t)]), role: [1, 4, 7].includes(i) ? "holdout" as const : "fit" as const };
  }),
};
const object: VectorProjectiveRedrawObject = {
  id: "合成", geometry: { kind: "bezier", contours: [{ closed: false, segments: [[[0, 0], [100 / 3, 0], [200 / 3, 0], [100, 0]]] }] },
  master: { id: "合成", version: "1", sha256: "a".repeat(64), shapeConfirmed: true },
  style: { stroke: "#fff", strokeWidthPx: 1, linecap: "butt", linejoin: "round", fill: "none", fillRule: "nonzero", opacity: 1 },
  surfaces: [front, back].map((h, i) => ({
    id: i ? "back" : "front", role: i ? "back" : "front", status: "known", reason: "合成", depthSource: "derived", supportDepth: [0, 0, 1], incidentFaceIDs: [],
    points: models.map((model, j) => ({ id: `点${j}`, model, reference: project(h, model), role: j < 4 ? "fit" : "holdout", source: "measured", uncertaintyPx: 0 })),
    lineGroups: [{
      id: "直线组", status: "known", role: "fit", source: "measured", uncertaintyPx: 0, evidence: "合成", reason: "合成",
      members: [{ contour: 0, segment: 0, samples: [.1, .3, .5, .7, .9].map((t, j) => measured(`支持${j}`, project(h, [100 * t, 0]))) }],
    }],
  })),
  connectors: [{
    id: "连接", fromSurfaceId: "front", toSurfaceId: "back", anchor: { contour: 0, segment: 0, t: 0 }, status: "visible", t0: 0, t1: 1,
    referenceEndpoints: [project(front, [0, 0]), project(back, [0, 0])], uncertaintyPx: [0, 0], source: "measured", evidence: "合成", reason: "合成",
  }],
  observedLines: [observedLine], observedCurves: [observedCurve],
};
object.master.sha256 = await editor.hashMasterGeometry(object.geometry, object.style.fillRule);
const plan: VectorProjectiveRedrawPlan = {
  schemaVersion: 2, route: "projective-surface-v1", ...binding, maxResidualPx: 2, sourceApproximationPx: .1,
  cameraId: "camera", frameId: "frame", objects: [object],
  scene: { coordinateFrame: "source-pixel", cameraId: "camera", frameId: "frame", faces: [{
    id: "scene", objectId: object.id, cameraId: "camera", frameId: "frame", kind: "planar", role: "front", source: "derived",
    regions: [{ outer: [[0, 0], [800, 0], [800, 800], [0, 800]], holes: [] }], inverseDepth: [0, 0, 1],
  }] },
  occlusionPolicies: [{ faceId: "scene", policy: "non-occluding" }],
};
const built = await product.buildProjectiveRedraw(plan, source, reference);
const candidate = {
  engineVersion: built.engineVersion, objectsTruncated: false, width: 800, height: 800,
  objects: built.objects, svg: built.svg, quality: built.quality,
};
type Receipt = { candidate: typeof candidate; calibration: VectorProjectiveRedrawPlan; reports: ProjectiveRedrawObjectReport[] };
// 模拟正式编译后的 JSON 保存/回开，不通过私有比较函数测试。
const saved: Receipt = JSON.parse(JSON.stringify({ candidate, calibration: built.calibration, reports: built.reports }));
const replay = (receipt: Receipt) => draft.normalizeProjectiveReceipt(receipt.candidate, receipt.calibration, receipt.reports);
function accept(receipt: Receipt): void {
  const checked = replay(receipt);
  assert.ok(checked, "收据应通过重算核对");
  assert.deepEqual(checked!.reports, receipt.reports, "回开须保留原收据读值");
}
// IEEE 754 位模式递增：精确移动 1 ulp，含负数与零。
function nextUp(value: number): number {
  assert.ok(Number.isFinite(value));
  if (value === 0) return Number.MIN_VALUE;
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  view.setBigUint64(0, view.getBigUint64(0) + (value > 0 ? 1n : -1n));
  const next = view.getFloat64(0);
  assert.notEqual(next, value);
  return next;
}
type NumericCase = { name: string; values: (r: ProjectiveRedrawObjectReport) => number[]; index: number };
const numericCases: NumericCase[] = [
  { name: "面 fit.H", values: r => r.surfaces[0].fit!.H, index: 2 },
  { name: "lineGroups 支持线", values: r => r.surfaces[0].lineGroups![0].evaluation!.lineResiduals[0].measuredLine, index: 2 },
  { name: "fitRefinement 初始H", values: r => r.surfaces[0].fitRefinement!.initialH, index: 2 },
  { name: "连接线 projected", values: r => r.connectors![0].projected![0], index: 0 },
  { name: "观测线 tls", values: r => r.observedLines![0].tls!.normal, index: 1 },
  { name: "观测曲线 controls", values: r => r.observedCurves![0].controls![1], index: 0 },
];
let passed = 0, failed = 0;
function test(name: string, fn: () => void): void {
  try { fn(); passed++; console.log("ok", name); }
  catch (error) { failed++; console.error("FAIL", name, error); }
}

// 简单面不带任何扩展字段：4个拟合点与2个独立留出点须可保存回开。
const simplePlan = structuredClone(plan), simpleObject = simplePlan.objects[0];
delete simpleObject.connectors;
delete simpleObject.observedLines;
delete simpleObject.observedCurves;
simpleObject.surfaces = [simpleObject.surfaces[0]];
delete simpleObject.surfaces[0].lineGroups;
const simpleBuilt = await product.buildProjectiveRedraw(simplePlan, source, reference);
const simpleSaved: Receipt = JSON.parse(JSON.stringify({
  candidate: { ...candidate, objects: simpleBuilt.objects, svg: simpleBuilt.svg, quality: simpleBuilt.quality },
  calibration: simpleBuilt.calibration, reports: simpleBuilt.reports,
}));
test("简单4+2点面新精化收据可保存回开", () => {
  const surface = simpleSaved.calibration.objects[0].surfaces[0];
  assert.equal(surface.lineGroups, undefined);
  assert.equal(surface.points.filter(p => p.role === "fit").length, 4);
  assert.equal(surface.points.filter(p => p.role === "holdout").length, 2);
  assert.equal(simpleSaved.reports[0].surfaces[0].fitAlgorithm, "point-only+geometric-ls-lm-v1");
  assert.ok(simpleSaved.reports[0].surfaces[0].fitRefinement);
  accept(simpleSaved);
});
test("简单面旧收据缺省两个精化字段仍可回开", () => {
  const receipt = structuredClone(simpleSaved), row = receipt.reports[0].surfaces[0];
  delete row.fitAlgorithm; delete row.fitRefinement;
  accept(receipt);
});
const invalidSimpleCases: [string, (row: ProjectiveRedrawObjectReport["surfaces"][number]) => void][] = [
  ["精化成本增加", r => { r.fitRefinement!.finalCost = r.fitRefinement!.initialCost + 1; }],
  ["未知算法", r => { Object.assign(r, { fitAlgorithm: "unrecognized" }); }],
  ["只有算法", r => { delete r.fitRefinement; }],
  ["只有精化", r => { delete r.fitAlgorithm; }],
  ["空精化", r => { Object.assign(r, { fitRefinement: null }); }],
  ["迭代次数超过100", r => { r.fitRefinement!.iterations = 101; }],
  ["迭代次数为负", r => { r.fitRefinement!.iterations = -1; }],
  ["迭代次数非整数", r => { r.fitRefinement!.iterations = .5; }],
  ["接受步数超过迭代次数", r => { r.fitRefinement!.acceptedSteps = r.fitRefinement!.iterations + 1; }],
  ["固定索引越界", r => { r.fitRefinement!.fixedIndex = 9; }],
  ["未知停止原因", r => { Object.assign(r.fitRefinement!, { stopReason: "unrecognized" }); }],
  ["初始矩阵长度错误", r => { r.fitRefinement!.initialH.pop(); }],
  ["精化多字段", r => { Object.assign(r.fitRefinement!, { extra: 0 }); }],
  ["简单面报告多字段", r => { Object.assign(r, { extra: 0 }); }],
];
for (const field of ["initialH", "initialCost", "finalCost", "initialMaxPointResidualPx", "iterations", "acceptedSteps", "stopReason", "fixedIndex", "lambdaFinal"]) {
  invalidSimpleCases.push(["精化缺少" + field, r => { delete (r.fitRefinement as unknown as Record<string, unknown>)[field]; }]);
}
for (const field of ["initialCost", "finalCost", "initialMaxPointResidualPx", "lambdaFinal"]) {
  invalidSimpleCases.push(["精化" + field + "为负", r => { Object.assign(r.fitRefinement!, { [field]: -1 }); }]);
}
for (const [name, mutate] of invalidSimpleCases) test("简单面" + name + "被拒绝", () => {
  const receipt = structuredClone(simpleSaved); mutate(receipt.reports[0].surfaces[0]);
  assert.equal(replay(receipt), undefined);
});

test("原样收据经JSON保存回开被接受", () => accept(saved));
for (const item of numericCases) {
  test(`${item.name} 相差1 ulp仍被接受`, () => {
    const receipt = structuredClone(saved), values = item.values(receipt.reports[0]);
    values[item.index] = nextUp(values[item.index]);
    accept(receipt);
  });
  test(`${item.name} 相对偏差1e-6被拒绝`, () => {
    const receipt = structuredClone(saved), values = item.values(receipt.reports[0]);
    assert.ok(Math.abs(values[item.index]) > .5, "使用非零数值验证相对偏差");
    values[item.index] *= 1 + 1e-6;
    assert.equal(replay(receipt), undefined);
  });
}
test("多处1 ulp扰动可同时保存回开", () => {
  const receipt = structuredClone(saved);
  for (const item of numericCases) {
    const values = item.values(receipt.reports[0]);
    values[item.index] = nextUp(values[item.index]);
  }
  accept(receipt);
});
test("接近零的重算值使用绝对容差下限", () => {
  const receipt = structuredClone(saved);
  receipt.reports[0].surfaces[0].fit!.maxResidualPx += 5e-10;
  accept(receipt);
});
test("像素坐标上的微小相对偏差被接受", () => {
  const receipt = structuredClone(saved);
  receipt.reports[0].connectors![0].projected![0][0] *= 1 + 5e-10;
  accept(receipt);
});
const invalidCases: [string, (r: ProjectiveRedrawObjectReport) => void][] = [
  ["嵌套字符串id改动", r => { r.surfaces[0].lineGroups![0].definition.id += "改"; }],
  ["报告多字段", r => { Object.assign(r.surfaces[0], { extra: 0 }); }],
  ["嵌套对象多字段", r => { Object.assign(r.observedLines![0].tls!, { extra: 0 }); }],
  ["数组长度改变", r => { r.observedLines![0].tls!.center.push(0); }],
  ["布尔值改动", r => { r.master.shapeConfirmed = false; }],
  ["null改成数字", r => { r.observedLines![0].definition.samples[0].uncertaintyPx = 0; }],
  ["数字改成字符串", r => { Object.assign(r.observedLines![0].tls!.center, { 0: "400" }); }],
  ["NaN", r => { r.connectors![0].projected![0][0] = NaN; }],
  ["Infinity", r => { r.connectors![0].projected![0][0] = Infinity; }],
  ["pathData字符串改动", r => { r.observedLines![0].pathData += " "; }],
];
for (const [name, mutate] of invalidCases) test(`${name}被拒绝`, () => {
  const receipt = structuredClone(saved);
  mutate(receipt.reports[0]);
  assert.equal(replay(receipt), undefined);
});
test("报告和paint同步修改pathData仍被重算字符串比较拒绝", () => {
  const receipt = structuredClone(saved), line = receipt.reports[0].observedLines![0], before = line.pathData!;
  line.pathData = before + " ";
  receipt.candidate.objects.find(o => o.id === line.pathId)!.path = line.pathData;
  receipt.candidate.svg = receipt.candidate.svg.split(before).join(line.pathData);
  assert.equal(replay(receipt), undefined);
});
console.log(`receiptTolerance: ${passed} passed, ${failed} failed`);
assert.equal(failed, 0);
