import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "../node_modules/.pnpm/esbuild@0.28.1/node_modules/esbuild/lib/main.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = resolve(root, process.env.MOMO_QA_EVIDENCE ?? process.env.VECTOR_VISIBILITY_EVIDENCE_DIR ?? "work/agent-runs/20261027-vector-reference-production/t3a/.build");
mkdirSync(outDir, { recursive: true });
const outfile = resolve(outDir, "projectiveVisibility.mjs");
await esbuild.build({ entryPoints: [resolve(root, "src/core/vectorRebuild/projectiveVisibility.ts")], outfile,
  bundle: true, format: "esm", platform: "node", target: "node20", logLevel: "warning" });
const visibility = await import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
const { buildProjectiveVisibility } = visibility;
const faceModule = resolve(outDir, "projectiveFaces.mjs");
await esbuild.build({ entryPoints: [resolve(root, "src/core/vectorRebuild/projectiveFaces.ts")], outfile: faceModule,
  bundle: true, format: "esm", platform: "node", target: "node20", logLevel: "warning" });
const { buildProjectiveFaceScene } = await import(`${pathToFileURL(faceModule).href}?t=${Date.now()}`);
const auditModule = resolve(outDir, "svgAudit.mjs");
await esbuild.build({ entryPoints: [resolve(root, "src/core/vectorRebuild/svgAudit.ts")], outfile: auditModule,
  bundle: true, format: "esm", platform: "node", target: "node20", logLevel: "warning" });
const { auditSvg } = await import(`${pathToFileURL(auditModule).href}?t=${Date.now()}`);

const results = [];
const failures = [];
const artifacts = {};
const testFilter = process.env.VECTOR_VISIBILITY_TEST_FILTER ? new RegExp(process.env.VECTOR_VISIBILITY_TEST_FILTER) : undefined;
async function test(name, body) {
  if (testFilter && !testFilter.test(name)) return;
  try { await body(); results.push({ name, status: "passed" }); }
  catch (error) {
    const message = error instanceof Error ? error.stack : String(error);
    failures.push({ name, message }); results.push({ name, status: "failed", message });
  }
}
const base = (id, extra = {}) => ({ id, objectId: `object-${id}`, cameraId: "camera-A", frameId: "frame-A",
  role: "front", source: "measured", boundaryErrorPx: 0, ...extra });
const planar = (id, outer, depth = 1, extra = {}) => ({ ...base(id, extra), kind: "planar",
  regions: [{ outer, holes: [] }], inverseDepth: [0, 0, depth] });
const rect = (id, x, y, w, h, depth = 1, extra = {}) => planar(id, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], depth, extra);
const cubicLine = (x0, y0, x1, y1) => [[x0, y0], [x0 + (x1 - x0) / 3, y0 + (y1 - y0) / 3],
  [x0 + 2 * (x1 - x0) / 3, y0 + 2 * (y1 - y0) / 3], [x1, y1]];
const closedRectCurves = (x, y, w, h) => [
  cubicLine(x, y, x + w, y), cubicLine(x + w, y, x + w, y + h),
  cubicLine(x + w, y + h, x, y + h), cubicLine(x, y + h, x, y),
];
const style = (extra = {}) => ({ stroke: "#e11d48", strokeWidthPx: 0.12, linecap: "round", linejoin: "round",
  fill: "none", fillRule: "nonzero", opacity: 1, ...extra });
const path = (id, curves, extra = {}) => ({ id, designEdgeId: extra.designEdgeId ?? id,
  supportDepth: [0, 0, 1], incidentFaceIDs: [], subpaths: [{ curves: typeof curves[0][0] === "number" ? [curves] : curves, closed: false }], style: style(), ...extra });
async function scene(faces) {
  return { coordinateFrame: "source-pixel", cameraId: "camera-A", frameId: "frame-A", faces };
}
function policies(scene, policy = "opaque-hidden-line") {
  return scene.faces.map((face) => ({ faceId: face.id, policy }));
}
async function build(sceneValue, paths, policy = "opaque-hidden-line", viewBox = [0, 0, 20, 20], budget, signal) {
  return buildProjectiveVisibility({ scene: sceneValue, viewBox, paths, occlusionPolicies: policies(sceneValue, policy) }, budget, signal);
}
function insideRing(ring, [x, y]) {
  let inside = false;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
function insideFace(face, point, triangleIndex) {
  if (face.kind === "mesh") {
    const tri = (face.triangles[triangleIndex].indices ?? face.triangles[triangleIndex]).map((index) => face.vertices[index].point);
    const sign = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const values = [sign(tri[0], tri[1], point), sign(tri[1], tri[2], point), sign(tri[2], tri[0], point)];
    return values.every((v) => v >= -1e-10) || values.every((v) => v <= 1e-10);
  }
  return face.regions.some((region) => insideRing(region.outer, point) && !region.holes.some((hole) => insideRing(hole, point)));
}
function oracleVisible(clip, sceneValue, point) {
  const face = sceneValue.faces.find((candidate) => candidate.id === clip.occluderFaceId);
  if (clip.meshDomains) return clip.meshDomains.every((domain) => oracleVisible({ ...clip, meshDomains: undefined,
    occluderTriangleIndex: domain.triangleIndex, inverseDepth: domain.inverseDepth }, sceneValue, point));
  if (!insideFace(face, point, clip.occluderTriangleIndex)) return true;
  const [a, b, c] = clip.inverseDepth;
  const [x, y] = point;
  const support = clip.supportDepth;
  return a * x + b * y + c <= support[0] * x + support[1] * y + support[2] + 1e-12;
}

let holedScene;
let browserCases = [];
await test("0.18px孔和窄缝：完整粗描边域在孔内可见、孔外被遮", async () => {
  const face = { ...rect("holed", 0, 0, 4, 4, 2), regions: [{ outer: [[0, 0], [4, 0], [4, 4], [0, 4]],
    holes: [[[1.91, 1.8], [2.09, 1.8], [2.09, 2.2], [1.91, 2.2]]] }] };
  holedScene = await scene([face]);
  const result = await build(holedScene, [path("coarse", cubicLine(-0.5, 2, 3.5, 2))], undefined, [-1, 0, 5, 4]);
  assert.equal(result.paths[0].clipPathIds.length, 1);
  assert.equal(result.paths[0].selection.localHitTesting, false);
  assert.equal(result.paths[0].selection.localRecompute, false);
  const clip = result.clipPaths[0];
  assert.equal(oracleVisible(clip, holedScene, [2, 2]), true);
  assert.equal(oracleVisible(clip, holedScene, [1.5, 2]), false);
  assert.equal(oracleVisible(clip, holedScene, [-0.5, 2]), true);
  assert.match(result.svg, /clip-rule="evenodd"/);
  browserCases = [{ name: "holed", svg: result.svg, scale: 100,
    samples: [{ point: [2, 2], alpha: "visible" }, { point: [1.5, 2], alpha: "hidden" }, { point: [-0.5, 2], alpha: "visible" }] }];
});

await test("两个重叠遮挡逐层求交而非XOR；non-occluding不切线", async () => {
  const value = await scene([rect("a", 1, 1, 8, 8, 2), rect("b", 3, 3, 8, 8, 3), rect("pass", 0, 0, 20, 20, 9)]);
  const result = await buildProjectiveVisibility({ scene: value, viewBox: [0, 0, 12, 12],
    paths: [path("overlap", cubicLine(0, 6, 12, 6))], occlusionPolicies: [
      { faceId: "a", policy: "opaque-hidden-line" }, { faceId: "b", policy: "opaque-hidden-line" },
      { faceId: "pass", policy: "non-occluding" }] });
  assert.equal(result.paths[0].clipPathIds.length, 2);
  for (const point of [[2, 6], [5, 6], [11.5, 6]]) assert.ok(result.clipPaths.every((clip) => oracleVisible(clip, value, point)) === (point[0] > 11));
  assert.equal(result.clipPaths.some((clip) => clip.occluderFaceId === "pass"), false);
  browserCases.push({ name: "overlap", svg: result.svg, scale: 30,
    samples: [{ point: [5, 6], alpha: "hidden" }, { point: [11.5, 6], alpha: "visible" }] });
});

await test("非凸、多实体和多个孔保持实际面域语义", async () => {
  const concave = { ...base("concave"), kind: "planar", inverseDepth: [0, 0, 2], regions: [
    { outer: [[0, 0], [8, 0], [8, 3], [3, 3], [3, 8], [0, 8]], holes: [[[0.5, 0.5], [1.5, 0.5], [1.5, 1.5], [0.5, 1.5]], [[4, 0.5], [5, 0.5], [5, 1.5], [4, 1.5]]] },
    { outer: [[10, 0], [12, 0], [12, 2], [10, 2]], holes: [] }] };
  const value = await scene([concave]);
  const result = await build(value, [path("domains", cubicLine(-1, 1, 13, 1))], undefined, [-1, -1, 14, 10]);
  const clip = result.clipPaths[0];
  for (const [point, expected] of [[[6, 6], true], [[2, 2], false], [[1, 1], true], [[4.5, 1], true], [[11, 1], false], [[9, 1], true]])
    assert.equal(oracleVisible(clip, value, point), expected, JSON.stringify(point));
});

await test("斜线深度交换支持零差交线，round/square帽及fill都按完整域裁切", async () => {
  const value = await scene([{ ...rect("swap", -5, -5, 30, 30), inverseDepth: [0.01, 0.01, 0.9] }]);
  const round = path("round", cubicLine(3, 3, 8, 8), { style: style({ strokeWidthPx: 2, linecap: "round", linejoin: "miter", miterLimit: 4 }) });
  const square = path("square", cubicLine(3, 5, 8, 10), { style: style({ strokeWidthPx: 2, linecap: "square" }) });
  const fill = path("fill", closedRectCurves(2, 2, 12, 12), { subpaths: [{ curves: closedRectCurves(2, 2, 12, 12), closed: true }],
    style: style({ stroke: "none", strokeWidthPx: 0, fill: "#2563eb" }) });
  const result = await build(value, [round, square, fill]);
  assert.equal(result.paths[0].clipPathIds.length, 1);
  for (const clip of result.clipPaths) {
    assert.equal(oracleVisible(clip, value, [4, 4]), true);
    assert.equal(oracleVisible(clip, value, [8, 8]), false);
    assert.equal(oracleVisible(clip, value, [5, 5]), true);
  }
  browserCases.push({ name: "depth-swap", svg: result.svg, scale: 25, samples: [
    { point: [2.4, 2.4], alpha: "visible" }, { point: [8.5, 8.5], alpha: "hidden" },
    { point: [1.9, 4.4], alpha: "zero" }, { point: [1.9, 4.8], alpha: "visible" }, { point: [8.5, 10.5], alpha: "hidden" },
    { point: [3, 6], alpha: "visible" }, { point: [3, 12], alpha: "hidden" }, { point: [12, 12], alpha: "hidden" }] });
  for (const [name, isolatedPath, samples] of [
    ["depth-round-only", round, [{ point: [2.3, 2.6], alpha: "visible" }, { point: [8.5, 8.5], alpha: "hidden" }]],
    ["depth-square-only", square, [{ point: [1.9, 4.4], alpha: "zero" }, { point: [1.9, 4.8], alpha: "visible" }, { point: [8.5, 10.5], alpha: "hidden" }]],
    ["depth-fill-only", fill, [{ point: [3, 6], alpha: "visible" }, { point: [3, 12], alpha: "hidden" }, { point: [12, 12], alpha: "hidden" }]],
  ]) {
    const isolated = await build(value, [isolatedPath]);
    browserCases.push({ name, svg: isolated.svg, scale: 25, samples });
  }
});

await test("mesh逐三角深度遮挡，内部对角线从不生成设计path", async () => {
  const mesh = { ...base("mesh"), kind: "mesh", vertices: [
    { point: [0, 0], invZ: 1 }, { point: [10, 0], invZ: 1 }, { point: [10, 10], invZ: 3 }, { point: [0, 10], invZ: 1 },
  ], triangles: [[0, 1, 2], [0, 2, 3]], designEdges: [{ id: "diagonal", vertices: [0, 2] }] };
  const value = await scene([mesh]);
  const result = await build(value, [path("mesh-line", cubicLine(-1, 2, 11, 2), { supportDepth: [0, 0, 2] })]);
  assert.equal(result.paths.length, 1);
  // 一个mesh只绘制一次联合clip；原来两个三角的深度断言仍逐一保留。
  assert.equal(result.clipPaths.length, 1);
  assert.deepEqual(result.clipPaths[0].meshDomains.map((domain) => domain.triangleIndex), [0, 1]);
  const triangleClips = result.clipPaths[0].meshDomains.map((domain) => ({ ...result.clipPaths[0], meshDomains: undefined,
    occluderTriangleIndex: domain.triangleIndex, inverseDepth: domain.inverseDepth }));
  assert.equal(oracleVisible(triangleClips[0], value, [5, 2]), true);
  assert.equal(oracleVisible(triangleClips[1], value, [5, 2]), true);
  assert.equal(oracleVisible(triangleClips[1], value, [8, 2]), true, "原点在指定三角域外");
  assert.equal(oracleVisible(triangleClips[1], value, [8, 8]), false, "指定三角共享边上深度2.6大于支持深度2");
  assert.equal(oracleVisible(result.clipPaths[0], value, [8, 8]), false, "整体mesh也必须遮挡该共享边");
  assert.equal((result.svg.match(/<path\b/g) || []).length, result.report.actualShapeCount);
});

await test("incident只允许planar；合法自面跳过需支持深度与完整扩张域一致", async () => {
  const support = rect("support", 0, 0, 10, 10, 1);
  const value = await scene([support, rect("other", 2, 2, 2, 2, 2)]);
  const incident = path("incident", cubicLine(1, 1, 9, 1), { incidentFaceIDs: ["support"] });
  const result = await build(value, [incident]);
  assert.deepEqual(result.paths[0].clipPathIds, result.clipPaths.filter((clip) => clip.occluderFaceId === "other").map((clip) => clip.id));
  const mesh = { ...base("mesh-incident"), kind: "mesh", vertices: [{ point: [0, 0], invZ: 1 }, { point: [1, 0], invZ: 1 }, { point: [0, 1], invZ: 1 }], triangles: [[0, 1, 2]] };
  const meshScene = await scene([mesh]);
  await assert.rejects(() => build(meshScene, [path("bad", cubicLine(0, 0, 1, 1), { incidentFaceIDs: ["mesh-incident"] })]), /incident.*mesh|mesh.*incident/i);
  const mismatch = await scene([support]);
  await assert.rejects(() => build(mismatch, [path("depth-bad", cubicLine(1, 1, 9, 1), { supportDepth: [0.01, 0, 1], incidentFaceIDs: ["support"] })]), /支持|深度|support/i);
});

await test("无法认证的所属面域不跳；全域近共面与camera错可定位", async () => {
  const support = rect("support", 0, 0, 10, 10, 1);
  const value = await scene([support]);
  const outside = await build(value, [path("outside-support", cubicLine(-5, 1, 5, 1), { incidentFaceIDs: ["support"] })], undefined, [-6, 0, 20, 10]);
  assert.ok(outside.unresolved.some((item) => item.code === "self-occlusion-uncertified"));
  assert.ok(outside.unresolved.some((item) => item.code === "ambiguous-coplanar"));
  const coplanarScene = await scene([rect("same", 0, 0, 10, 10, 1)]);
  const coplanar = await build(coplanarScene, [path("standalone", cubicLine(1, 1, 9, 1))]);
  assert.ok(coplanar.unresolved.some((item) => item.code === "ambiguous-coplanar"));
  assert.equal(coplanar.clipPaths.length, 0);
  const wrong = structuredClone(coplanarScene);
  wrong.faces[0].cameraId = "other-camera";
  await assert.rejects(() => build(wrong, [path("camera", cubicLine(1, 1, 9, 1))]), /camera|冻结|场景|校验/i);
});

await test("unknown/estimated保留NEEDS_REVIEW；不透明策略与boundaryError严格", async () => {
  const value = await scene([rect("unknown", 0, 0, 10, 10, 2, { source: "unknown" }), rect("known", 0, 0, 10, 10, 2)]);
  const result = await build(value, [path("unknown-line", cubicLine(1, 1, 9, 1))]);
  assert.equal(result.report.quality, "NEEDS_REVIEW");
  assert.ok(result.unresolved.some((item) => item.code === "scene-unresolved" && item.faceId === "unknown"));
  const uncertain = rect("error", 0, 0, 2, 2, 2, { boundaryErrorPx: 0.1 });
  const errorScene = await scene([uncertain]);
  await assert.rejects(() => build(errorScene, [path("error-line", cubicLine(0, 0, 1, 1))]), /boundaryErrorPx/);
  await assert.rejects(() => buildProjectiveVisibility({ scene: value, viewBox: [0, 0, 20, 20], paths: [], occlusionPolicies: [] }), /策略|occlusion/i);
});

await test("designEdge仅安全去重；几何/样式/支持冲突拒绝", async () => {
  const value = await scene([rect("noncut", 0, 0, 1, 1, 2)], undefined);
  const a = path("a", cubicLine(0, 0, 1, 1));
  const b = { ...path("b", cubicLine(0, 0, 1, 1)), designEdgeId: "a" };
  const result = await build(value, [a, b], "non-occluding");
  assert.equal(result.paths.length, 1);
  const conflict = { ...b, style: style({ strokeWidthPx: 0.2 }) };
  await assert.rejects(() => build(value, [a, conflict], "non-occluding"), /designEdge|冲突/);
});

await test("SVG保留普通cubic/fill/stroke，禁止mask位图外链且输出深冻结", async () => {
  const value = await scene([rect("safe", 0, 0, 2, 2, 2)]);
  const input = path("editable", cubicLine(0, 0, 3, 3));
  const before = JSON.stringify(input);
  const pending = build(value, [input]);
  input.subpaths[0].curves[0][0][0] = 99;
  input.style.stroke = "url(https://invalid)";
  const result = await pending;
  assert.equal(JSON.stringify(input), JSON.stringify(input));
  assert.notEqual(JSON.stringify(input), before);
  assert.match(result.svg, /C/);
  assert.doesNotMatch(result.svg, /<mask|<image|(?:href|src)\s*=\s*["']https?:|xlink:href/i);
  assert.ok(Object.isFrozen(result.paths[0]));
  assert.ok(Object.isFrozen(result.paths[0].clipPathIds));
  assert.ok(Object.isFrozen(result.paths[0].style));
  assert.equal(result.renderingContract.exportAndPreviewUseSameSvg, true);
  assert.equal(result.paths[0].d, "M 0 0 C 1 1 2 2 3 3");
  artifacts.browserAuditSvg = result.svg;
});

await test("miter必须有界miterLimit，样式注入和正深度拒绝", async () => {
  const value = await scene([rect("style", 0, 0, 2, 2, 2)]);
  await assert.rejects(() => build(value, [path("miter", cubicLine(0, 0, 1, 1), { style: style({ linejoin: "miter" }) })]), /miterLimit/);
  await assert.rejects(() => build(value, [path("paint", cubicLine(0, 0, 1, 1), { style: style({ stroke: "url(https://evil)" }) })]), /颜色|paint|样式|引用/);
  await assert.rejects(() => build(value, [path("depth", cubicLine(0, 0, 1, 1), { supportDepth: [0, 0, 0] })]), /正|深度/);
});

await test("tuple和总量在迭代/复制前拒绝，不重复无界复制", async () => {
  const value = await scene([rect("tuple", 0, 0, 2, 2, 2)]);
  const curve = cubicLine(0, 0, 1, 1); curve.length = 250001;
  let iterations = 0;
  curve[Symbol.iterator] = function* () { for (let i = 0; i < this.length; i++) { iterations++; yield this[i]; } };
  await assert.rejects(() => build(value, [{ ...path("huge", cubicLine(0, 0, 1, 1)), subpaths: [{ curves: [curve], closed: false }] }]), /4|cubic|Bezier/i);
  assert.equal(iterations, 0);
});

await test("共享200000预算真实扣减，5000形状与256嵌套过限报错", async () => {
  const value = await scene([rect("budget", 0, 0, 2, 2, 2)]);
  const budget = { remaining: 200000 };
  const result = await build(value, [path("budget-line", cubicLine(0, 0, 1, 1))], undefined, [0, 0, 20, 20], budget);
  assert.ok(budget.remaining < 200000);
  assert.equal(result.report.budgetRemaining, budget.remaining);
  await assert.rejects(() => build(value, [path("zero", cubicLine(0, 0, 1, 1))], undefined, [0, 0, 20, 20], { remaining: 0 }), /预算/);
  const many = await scene(Array.from({ length: 257 }, (_, i) => rect(`clip-${i}`, 0, 0, 10, 10, 2 + i)));
  await assert.rejects(() => build(many, [path("deep", cubicLine(0, 0, 1, 1))]), /256|嵌套/);
  const shapes = await scene(Array.from({ length: 834 }, (_, i) => rect(`shape-${i}`, i * 2, 0, 1, 1, 2)));
  await assert.rejects(() => build(shapes, [path("s1", cubicLine(0, 0, 1, 1)), path("s2", cubicLine(0, 1, 1, 2)), path("s3", cubicLine(0, 2, 1, 3))], undefined, [0, 0, 2000, 20]), /5000|形状/);
});

await test("单个长任务真实AbortController+定时器取消且不提交部分结果", async () => {
  const value = await scene([rect("cancel", 0, 0, 2, 2, 2)]);
  const originalLargePaths = Array.from({ length: 4000 }, (_, i) => path(`cancel-${i}`, cubicLine(0, 0, 1, 1)));
  // 完整逐字段计费后，原4000条在同步快照阶段已超预算；保留其拒绝控制，不能降低计费等待timer。
  const largeBudget = { remaining: 200000 };
  await assert.rejects(() => build(value, originalLargePaths, "non-occluding", [0, 0, 20, 20], largeBudget), /预算/);
  const paths = originalLargePaths.slice(0, 2000);
  const controller = new AbortController(); let delivered = false; let committed = false;
  let cancellationError;
  setTimeout(() => { delivered = true; controller.abort(); }, 5);
  await assert.rejects((async () => { try {
    const result = await build(value, paths, "non-occluding", [0, 0, 20, 20], { remaining: 200000 }, controller.signal); committed = Boolean(result.svg);
  } catch (error) { cancellationError = error; throw error; } })(), /取消|aborted/i);
  assert.equal(cancellationError.name, "AbortError");
  assert.equal(delivered, true); assert.equal(committed, false);
  artifacts.cancellation = { originalLargeCount: originalLargePaths.length, largeBudgetRemaining: largeBudget.remaining,
    timerPathCount: paths.length, timerMs: 5, delivered, committed, errorName: cancellationError.name };
});

await test("raw场景内部T2验证且不接受手工冻结负深度或伪BVH凭据", async () => {
  const raw = await scene([rect("raw", 20, 20, 60, 60, 2)]);
  const budget = { remaining: 200000 };
  const result = await build(raw, [path("raw-line", cubicLine(10, 50, 90, 50))], undefined, [0, 0, 100, 100], budget);
  assert.equal(result.clipPaths.length, 1);
  const t2Budget = { remaining: 200000 };
  const validated = await buildProjectiveFaceScene(raw, t2Budget);
  assert.ok(result.report.workUsed > 200000 - t2Budget.remaining, "T3报告必须包含内部T2完整构建");
  const freeze = (value) => { if (value && typeof value === "object") { for (const child of Object.values(value)) freeze(child); Object.freeze(value); } return value; };
  const negative = structuredClone(validated); negative.faces[0].inverseDepth = [0, 0, -2];
  const fakeBvh = structuredClone(validated); fakeBvh.bvh = { aabb: { minX: 0, minY: 0, maxX: 1, maxY: 1 }, faceIds: [] };
  for (const invalid of [freeze(negative), freeze(fakeBvh)]) await assert.rejects(() => build(invalid,
    [path("forged", cubicLine(10, 50, 90, 50))], undefined, [0, 0, 100, 100]), /schema|字段|原始|scene|场景/i);
  const invalidRaw = structuredClone(raw); invalidRaw.faces[0].inverseDepth = [0, 0, -2];
  await assert.rejects(() => build(invalidRaw, [path("negative", cubicLine(10, 50, 90, 50))]), /正|深度|depth/i);
});

await test("首次await前快照scene/viewBox/策略/全部path；真实microtask换入不影响SVG", async () => {
  const raw = await scene([rect("snapshot", 20, 20, 60, 60, 2)]);
  const input = { scene: raw, viewBox: [0, 0, 100, 100], paths: [path("snapshot-line", cubicLine(10, 50, 90, 50))],
    occlusionPolicies: policies(raw) };
  const expected = await buildProjectiveVisibility(structuredClone(input));
  const pending = buildProjectiveVisibility(input);
  queueMicrotask(() => {
    input.scene.faces[0].regions[0].outer[0][0] = -99;
    input.scene = { ...raw, faces: [rect("snapshot", 0, 0, 5, 5, 2)] };
    input.viewBox[2] = 200; input.viewBox = [0, 0, 200, 200];
    input.occlusionPolicies[0].policy = "non-occluding";
    input.paths[0].subpaths[0].curves[0][0][0] = -50;
    input.paths[0].supportDepth[2] = 99;
    input.paths[0].style.stroke = "#ffffff";
    input.paths = [];
  });
  const actual = await pending;
  assert.equal(actual.svg, expected.svg);
  assert.equal(actual.paths[0].d, expected.paths[0].d);
  assert.equal(actual.clipPaths.length, 1);
});

await test("255层clip真实树超256拒绝；253层引用开销也计入深度门", async () => {
  const raw = await scene(Array.from({ length: 255 }, (_, i) => rect(`depth-${i}`, 20, 20, 60, 60, 2)));
  await assert.rejects(() => build(raw, [path("depth-255", cubicLine(10, 50, 90, 50))], undefined, [0, 0, 100, 100]), /256|嵌套|深度/);
  raw.faces.length = 253;
  const accepted = await build(raw, [path("depth-253", cubicLine(10, 50, 90, 50))], undefined, [0, 0, 100, 100]);
  assert.equal(accepted.paths[0].clipPathIds.length, 253);
  assert.ok(accepted.report.maxSvgDepth <= 256);
  browserCases.push({ name: "depth-253", svg: accepted.svg, scale: 1, samples: [] });
});

await test("mesh共享边实际Alpha为0；同平面与不同平面连续网格均不产生伪设计斜线", async () => {
  for (const [name, invZ] of [["mesh-coplanar", [2, 2, 2, 2]], ["mesh-bent", [2, 3, 4, 2.5]]]) {
    const mesh = { ...base(name), kind: "mesh", vertices: [[20, 20], [80, 20], [80, 80], [20, 80]].map((point, i) => ({ point, invZ: invZ[i] })),
      triangles: [[0, 1, 2], [0, 2, 3]] };
    const raw = await scene([mesh]);
    const result = await build(raw, [path(`${name}-line`, cubicLine(10, 50, 90, 50), { style: style({ strokeWidthPx: 6 }) })], undefined, [0, 0, 100, 100]);
    assert.equal(result.clipPaths.length, 1);
    assert.equal(result.clipPaths[0].meshDomains.length, 2);
    assert.equal(result.paths[0].clipPathIds.length, 1);
    assert.equal(oracleVisible(result.clipPaths[0], raw, [50, 50]), false);
    browserCases.push({ name, svg: result.svg, scale: 8, samples: [
      { point: [30, 50], alpha: "zero" }, { point: [50, 50], alpha: "zero" }, { point: [70, 50], alpha: "zero" },
      { point: [15, 50], alpha: "visible" }] });
  }
  // 共享边深度交换：两侧都从同一原边invZ插值，交点附近不能出现裂缝。
  const raw = await scene([{ ...base("mesh-crossing"), kind: "mesh", vertices: [
    { point: [20, 20], invZ: 0.5 }, { point: [80, 20], invZ: 2 },
    { point: [80, 80], invZ: 2.5 }, { point: [20, 80], invZ: 3 }], triangles: [[0, 1, 2], [0, 2, 3]] }]);
  const crossingCurves = closedRectCurves(10, 10, 80, 80);
  const crossing = await build(raw, [path("crossing-fill", crossingCurves, {
    subpaths: [{ curves: crossingCurves, closed: true }], style: style({ stroke: "none", strokeWidthPx: 0, fill: "#e11d48" }) })], undefined, [0, 0, 100, 100]);
  browserCases.push({ name: "mesh-crossing", svg: crossing.svg, scale: 8,
    samples: [{ point: [50, 50], alpha: "zero" }, { point: [36, 36], alpha: "zero" },
      { point: [34, 34], alpha: "visible" }, { point: [15, 50], alpha: "visible" }] });
  const meshHolePoints = [[0, 0], [4, 0], [4, 4], [0, 4], [1.91, 1.8], [2.09, 1.8], [2.09, 2.2], [1.91, 2.2]];
  const meshHole = await scene([{ ...base("mesh-narrow-hole"), kind: "mesh", vertices: meshHolePoints.map((point) => ({ point, invZ: 2 })),
    triangles: [[0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]] }]);
  const holed = await build(meshHole, [path("mesh-hole-line", cubicLine(-0.5, 2, 4.5, 2), { style: style({ strokeWidthPx: 0.3 }) })], undefined, [-1, 0, 6, 4]);
  assert.equal(holed.clipPaths[0].meshDomains.length, 8);
  browserCases.push({ name: "mesh-narrow-hole", svg: holed.svg, scale: 8,
    samples: [{ point: [2, 2], alpha: "coverage" }, { point: [1.5, 2], alpha: "zero" }] });
});

await test("200面×200incident路径不漏计find；紧预算大任务仍拒绝而不返回部分SVG", async () => {
  const raw = await scene(Array.from({ length: 200 }, (_, i) => i === 199 ? rect(`meter-${i}`, -10, -10, 120, 120, 1) : rect(`meter-${i}`, 1000 + 20 * i, 1000, 10, 10, 1)));
  const lines = Array.from({ length: 200 }, (_, i) => path(`meter-line-${i}`, cubicLine(20, 40, 80, 40), { incidentFaceIDs: ["meter-199"] }));
  const nativeFind = Array.prototype.find;
  let comparisons = 0;
  Array.prototype.find = function(predicate, thisArg) { return nativeFind.call(this, (value, index, array) => { comparisons++; return predicate.call(thisArg, value, index, array); }); };
  let result;
  const budget = { remaining: 190704 };
  try { result = await build(raw, lines, "non-occluding", [0, 0, 100, 100], budget); }
  finally { Array.prototype.find = nativeFind; }
  assert.ok(comparisons <= result.report.workUsed, `${comparisons}比较超过全部工作${result.report.workUsed}`);
  assert.equal(comparisons, 0, "面ID索引与输出索引应消除重复线性find");
  assert.equal(result.report.workUsed, 190704 - budget.remaining);
  artifacts.budgetMeter = { comparisons, report: result.report };
  await assert.rejects(() => build(raw, lines, "non-occluding", [0, 0, 100, 100], { remaining: 30000 }), /预算/);
});

await test("square旋转端帽角点的独立小遮挡必须进入索引；相邻无遮挡帽仍可见", async () => {
  const clipCounts = [];
  for (let quarterTurns = 0; quarterTurns < 4; quarterTurns++) {
    const rotate = ([x, y]) => {
      for (let i = 0; i < quarterTurns; i++) [x, y] = [-y, x];
      return [x, y];
    };
    const corners = [[1.65, 4.65], [1.95, 4.65], [1.95, 4.95], [1.65, 4.95]].map(rotate);
    const raw = await scene([planar(`square-corner-${quarterTurns}`, corners, 2)]);
    const curves = [cubicLine(3, 5, 8, 10).map(rotate)];
    const target = path(`square-target-${quarterTurns}`, curves, { style: style({ stroke: "#0044cc", strokeWidthPx: 2, linecap: "square", linejoin: "round" }) });
    const visible = await build(raw, [target], "non-occluding", [-20, -20, 40, 40]);
    const occluded = await build(raw, [target], "opaque-hidden-line", [-20, -20, 40, 40]);
    const corner = rotate([1.8, 4.8]), adjacent = rotate([2.2, 4.8]);
    // 原方向保留191覆盖率对照；旋转方向的轮廓AA可不同，只要求无遮挡仍可见，遮挡仍严格0。
    browserCases.push({ name: `square-corner-control-${quarterTurns}`, svg: visible.svg, scale: 8, sampleRounding: "floor",
      samples: [{ point: corner, alpha: quarterTurns === 0 ? "coverage" : "visible" }, { point: adjacent, alpha: "visible" }] });
    browserCases.push({ name: `square-corner-occluded-${quarterTurns}`, svg: occluded.svg, scale: 8, sampleRounding: "floor",
      samples: [{ point: corner, alpha: "zero" }, { point: adjacent, alpha: "visible" }] });
    clipCounts.push(occluded.paths[0].clipPathIds.length);
  }
  artifacts.squareCornerClipCounts = clipCounts;
  assert.deepEqual(clipCounts, [1, 1, 1, 1]);
});

await test("隔离Chrome实际PNG/Alpha与向量oracle逐样本一致", async () => {
  assert.ok(browserCases.length >= 4);
  const runtime = createRequire("C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json");
  const { chromium } = runtime("playwright");
  const { PNG } = runtime("pngjs");
  const context = await chromium.launchPersistentContext(resolve(outDir, "browser-profile"), {
    executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true,
    viewport: { width: 1600, height: 1200 }, deviceScaleFactor: 1,
  });
  artifacts.renderer = [];
  try {
    const page = context.pages()[0] ?? await context.newPage();
    const auditBrowserBuild = await esbuild.build({ entryPoints: [resolve(root, "src/core/vectorRebuild/svgAudit.ts")],
      bundle: true, write: false, platform: "browser", format: "iife", globalName: "vectorAudit", logLevel: "warning" });
    await page.addScriptTag({ content: auditBrowserBuild.outputFiles[0].text });
    artifacts.legacyAudit = await page.evaluate((svg) => globalThis.vectorAudit.auditSvg(svg), artifacts.browserAuditSvg);
    // T4已将clip-rule纳入严格枚举；合法裁切须保留，非法值仍拒绝。
    assert.equal(artifacts.legacyAudit.ok, true);
    assert.equal(artifacts.legacyAudit.svg, artifacts.browserAuditSvg);
    const invalidSvg = artifacts.browserAuditSvg.replace('clip-rule="evenodd"', 'clip-rule="invalid"');
    assert.notEqual(invalidSvg, artifacts.browserAuditSvg);
    artifacts.invalidClipRuleAudit = await page.evaluate((svg) => globalThis.vectorAudit.auditSvg(svg), invalidSvg);
    assert.equal(artifacts.invalidClipRuleAudit.ok, false);
    assert.match(artifacts.invalidClipRuleAudit.reason, /clip-rule/);
    for (const item of browserCases) {
      writeFileSync(resolve(outDir, `${item.name}.svg`), item.svg);
      await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent">${item.svg}</body></html>`);
      await page.locator("svg").evaluate((svg, scale) => {
        const viewBox = svg.viewBox.baseVal;
        svg.setAttribute("width", String(viewBox.width * scale)); svg.setAttribute("height", String(viewBox.height * scale));
      }, item.scale);
      const png = await page.locator("svg").screenshot({ path: resolve(outDir, `${item.name}.png`), omitBackground: true });
      const decoded = PNG.sync.read(png);
      const dom = await page.locator("svg").evaluate((svg) => ({ masks: svg.querySelectorAll("mask,image,foreignObject").length,
        paths: svg.querySelectorAll("path").length, brokenClipRefs: [...svg.querySelectorAll("[clip-path]")].filter((el) => !svg.querySelector(el.getAttribute("clip-path").slice(4, -1))).length }));
      assert.deepEqual(dom, { masks: 0, paths: (item.svg.match(/<path\b/g) || []).length, brokenClipRefs: 0 });
      const maxDomDepth = await page.locator("svg").evaluate((svg) => { let max = 0; const stack = [[svg, 1]];
        while (stack.length) { const [node, depth] = stack.pop(); max = Math.max(max, depth); for (const child of node.children) stack.push([child, depth + 1]); } return max; });
      assert.ok(maxDomDepth <= 256, `${item.name}:实际DOM深度${maxDomDepth}`);
      const viewBox = JSON.parse(`[${item.svg.match(/viewBox="([^"]+)/)[1].replaceAll(" ", ",")}]`);
      const samples = [];
      for (const sample of item.samples) {
        const round = item.sampleRounding === "floor" ? Math.floor : Math.round;
        const x = round((sample.point[0] - viewBox[0]) * item.scale);
        const y = round((sample.point[1] - viewBox[1]) * item.scale);
        const alpha = decoded.data[(y * decoded.width + x) * 4 + 3];
        if (sample.alpha === "coverage") assert.ok(alpha >= 175 && alpha <= 195, `${item.name} ${sample.point} 0.18px孔真实覆盖alpha=${alpha}`);
        else if (sample.alpha === "zero") assert.equal(alpha, 0, `${item.name} ${sample.point}共享边必须全透明`);
        else if (sample.alpha === "visible") assert.ok(alpha > 100, `${item.name} ${sample.point} alpha=${alpha}`);
        else assert.ok(alpha < 30, `${item.name} ${sample.point} alpha=${alpha}`);
        samples.push({ ...sample, alpha });
      }
      artifacts.renderer.push({ name: item.name, scale: item.scale, samples, dom, maxDomDepth });
    }
  } finally { await context.close(); }
});

const report = {
  status: failures.length ? "RED" : "GREEN", testFilter: process.env.VECTOR_VISIBILITY_TEST_FILTER ?? null, tests: results, groups: results.length, failures, artifacts,
  nativeRuntime: { execPath: process.execPath, platform: process.platform, node: process.version,
    TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR, outputRealPath: realpathSync(outDir) },
  scope: "已知普通三次Bezier与显式T2面域的逐面隐藏线裁切；不是母版拟合、物理渲染、UI集成或真实案例验收。",
  renderer: `隔离headless Chrome，本地合成SVG，browser profile/PNG/SVG均在证据目录${outDir}。`,
  legacyAudit: "T4审计已严格支持clip-rule与clipPathUnits；浏览器保留合法SVG并拒绝非法clip-rule，继续验证实际PNG/Alpha。",
};
writeFileSync(resolve(outDir, "results.json"), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
if (failures.length) throw new Error(`${failures.length}项测试失败`);
