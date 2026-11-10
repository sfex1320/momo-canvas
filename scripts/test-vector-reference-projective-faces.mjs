import assert from "node:assert/strict";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import * as esbuild from "../node_modules/.pnpm/esbuild@0.28.1/node_modules/esbuild/lib/main.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = resolve(root, process.env.MOMO_QA_EVIDENCE ?? "work/agent-runs/20261027-vector-reference-production/t2/.build");
mkdirSync(outDir, { recursive: true });
const outfile = resolve(outDir, "projectiveFaces.mjs");
await esbuild.build({ entryPoints: [resolve(root, "src/core/vectorRebuild/projectiveFaces.ts")], outfile,
  bundle: true, format: "esm", platform: "node", target: "node20", logLevel: "warning" });
const {
  buildProjectiveFaceScene,
  queryProjectiveFaces,
  evaluateFaceInverseDepth,
  pointInProjectiveFace,
} = await import(`${new URL(`file://${outfile.replaceAll("\\", "/")}`).href}?t=${Date.now()}`);

const results = [];
const failures = [];
async function test(name, body) {
  try {
    await body();
    results.push({ name, status: "passed" });
  } catch (error) {
    const message = error instanceof Error ? error.stack : String(error);
    failures.push({ name, message });
    results.push({ name, status: "failed", message });
  }
}
function near(actual, expected, epsilon = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} != ${expected}`);
}
async function rejects(body, pattern) {
  await assert.rejects(body, pattern);
}
function base(id = "face", extra = {}) {
  return { id, objectId: `object-${id}`, cameraId: "camera-A", frameId: "frame-A",
    role: "front", source: "measured", boundaryErrorPx: 0, ...extra };
}
function rectangle(id, x, y, w = 1, h = 1, extra = {}) {
  return { ...base(id, extra), kind: "planar",
    regions: [{ outer: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], holes: [] }],
    inverseDepth: [0, 0, 1] };
}
async function build(faces, budget, signal) {
  return buildProjectiveFaceScene({ coordinateFrame: "source-pixel", cameraId: "camera-A", frameId: "frame-A", faces }, budget, signal);
}

let holedScene;
await test("0.18px孔、不相交双实体及boundary语义", async () => {
  const face = { ...base("holed"), kind: "planar", inverseDepth: [0.2, -0.1, 2], regions: [
    { outer: [[0, 0], [4, 0], [4, 4], [0, 4]], holes: [[[1.91, 2], [2, 1.91], [2.09, 2], [2, 2.09]]] },
    { outer: [[10, 0], [11, 0], [11, 1], [10, 1]], holes: [] },
  ] };
  holedScene = await build([face]);
  assert.equal(holedScene.status, "input-validation");
  assert.equal(holedScene.qualityPass, false);
  assert.equal(await pointInProjectiveFace(holedScene.faces[0], [2, 2]), "outside");
  assert.equal(await pointInProjectiveFace(holedScene.faces[0], [2, 1.91]), "boundary");
  assert.equal(await pointInProjectiveFace(holedScene.faces[0], [1, 1]), "inside");
  assert.equal(await pointInProjectiveFace(holedScene.faces[0], [10.5, 0.5]), "inside");
  assert.equal(await pointInProjectiveFace(holedScene.faces[0], [7, 0.5]), "outside");
  near(holedScene.faces[0].aabb.minX, 0);
  near(holedScene.faces[0].aabb.maxX, 11);
  assert.equal(holedScene.faces[0].regions[0].holes.length, 1);
});

await test("不同对象倾斜平面和正背角色使用共同inverse-camera-z", async () => {
  const scene = await build([
    rectangle("front", 0, 0, 2, 2, { role: "front", objectId: "A" }),
    { ...rectangle("back", 5, 5, 2, 2, { role: "back", objectId: "B" }), inverseDepth: [0.25, -0.125, 3] },
  ]);
  near(evaluateFaceInverseDepth(scene.faces[0], [1, 1]), 1);
  near(evaluateFaceInverseDepth(scene.faces[1], [6, 6]), 3.75);
  assert.equal(scene.faces[1].role, "back");
});

await test("非共面见证拒绝planar，显式mesh逐三角深度且内部边非设计线", async () => {
  const witnesses = [
    { point: [0, 0], invZ: 1, source: "measured" }, { point: [1, 0], invZ: 1, source: "measured" },
    { point: [1, 1], invZ: 1, source: "measured" }, { point: [0, 1], invZ: 2, source: "measured" },
  ];
  await rejects(() => build([{ ...rectangle("bad-plane", 0, 0), depthWitnesses: witnesses }]), /平面|见证|一致/);
  const mesh = { ...base("mesh"), kind: "mesh", role: "side",
    vertices: [
      { point: [0, 0], invZ: 1 }, { point: [1, 0], invZ: 1 },
      { point: [1, 1], invZ: 1 }, { point: [0, 1], invZ: 2 },
    ], triangles: [[0, 1, 2], [0, 2, 3]],
    designEdges: [{ id: "outer-0", vertices: [0, 1] }, { id: "seam-3", vertices: [3, 0] }] };
  const scene = await build([mesh]);
  near(evaluateFaceInverseDepth(scene.faces[0], [0.25, 0.75]), 1.5);
  assert.equal(await pointInProjectiveFace(scene.faces[0], [0.5, 0.5]), "inside");
  assert.equal(await pointInProjectiveFace(scene.faces[0], [0, 0.5]), "boundary");
  assert.deepEqual(scene.faces[0].designEdges.map((edge) => edge.id), ["outer-0", "seam-3"]);
  assert.equal(scene.faces[0].designEdges.some((edge) => edge.vertices.includes(2) && edge.vertices.includes(0)), false);
});

await test("孔出界/接触、自交、重边与闭环尾点严格拒绝", async () => {
  const outer = [[0, 0], [2, 0], [2, 2], [0, 2]];
  const badHole = { ...rectangle("hole-out", 0, 0, 2, 2), regions: [{ outer, holes: [[[3, 0], [4, 0], [4, 1]]] }] };
  await rejects(() => build([badHole]), /孔|外环|包含/);
  const touching = { ...rectangle("hole-touch", 0, 0, 2, 2), regions: [{ outer, holes: [[[0, 0.5], [1, 0.5], [0.5, 1]]] }] };
  await rejects(() => build([touching]), /接触|相交|孔|边界/);
  await rejects(() => build([{ ...rectangle("self", 0, 0), regions: [{ outer: [[0, 0], [2, 2], [0, 2], [2, 0]], holes: [] }] }]), /自交|相交/);
  await rejects(() => build([{ ...rectangle("repeat", 0, 0), regions: [{ outer: [[0, 0], [1, 0], [1, 0], [0, 1]], holes: [] }] }]), /重复|零长度/);
  await rejects(() => build([{ ...rectangle("closed", 0, 0), regions: [{ outer: [[0, 0], [1, 0], [0, 1], [0, 0]], holes: [] }] }]), /重复|闭环|尾点/);
});

await test("camera/frame、非有限、极端坐标和实际域非正深度拒绝", async () => {
  await rejects(() => build([rectangle("camera", 0, 0, 1, 1, { cameraId: "camera-B" })]), /camera/i);
  await rejects(() => build([rectangle("frame", 0, 0, 1, 1, { frameId: "frame-B" })]), /frame/i);
  await rejects(() => build([{ ...rectangle("negative", 0, 0, 2, 2), inverseDepth: [0, 0, 0] }]), /正|深度/);
  await rejects(() => build([{ ...rectangle("edge-negative", 0, 0, 2, 2), inverseDepth: [-1, 0, 1] }]), /正|深度|顶点/);
  await rejects(() => build([rectangle("nan", Number.NaN, 0)]), /有限|坐标/);
  await rejects(() => build([rectangle("huge", 1e12, 0)]), /坐标|极端/);
  await rejects(() => build([rectangle("same-id", 0, 0), rectangle("same-id", 3, 0)]), /重复|唯一/);
});

await test("mesh退化、越界、重复覆盖和非流形冲突可定位拒绝", async () => {
  const vertices = [{ point: [0, 0], invZ: 1 }, { point: [1, 0], invZ: 1 }, { point: [2, 0], invZ: 1 }];
  await rejects(() => build([{ ...base("deg"), kind: "mesh", vertices, triangles: [[0, 1, 2]] }]), /退化/);
  await rejects(() => build([{ ...base("index"), kind: "mesh", vertices, triangles: [[0, 1, 9]] }]), /索引|越界/);
  const square = [...vertices.slice(0, 2), { point: [1, 1], invZ: 1 }, { point: [0, 1], invZ: 1 }];
  await rejects(() => build([{ ...base("duplicate"), kind: "mesh", vertices: square, triangles: [[0, 1, 2], [2, 1, 0]] }]), /重复|覆盖/);
  await rejects(() => build([{ ...base("nonmanifold"), kind: "mesh", vertices: square, triangles: [[0, 1, 2], [0, 1, 3], [0, 1, 2]] }]), /重复|非流形|覆盖|冲突/);
});

await test("unknown/estimated保持unresolved且不进入确定面集", async () => {
  const scene = await build([
    rectangle("unknown", 0, 0, 1, 1, { source: "unknown" }),
    rectangle("estimated-back", 3, 0, 1, 1, { source: "estimated", role: "back" }),
    rectangle("known", 6, 0),
  ]);
  assert.equal(scene.faces.length, 1);
  assert.equal(scene.unresolved.length, 2);
  assert.deepEqual(scene.unresolved.map((item) => item.faceId).sort(), ["estimated-back", "unknown"]);
});

await test("源输入字节不变、场景深冻结并与后续输入突变隔离", async () => {
  const input = rectangle("frozen", 0, 0);
  const before = JSON.stringify(input);
  const scene = await build([input]);
  assert.equal(JSON.stringify(input), before);
  assert.ok(Object.isFrozen(scene.faces[0].regions[0].outer[0]));
  input.regions[0].outer[0][0] = 900;
  input.inverseDepth[2] = 99;
  near(scene.faces[0].regions[0].outer[0][0], 0);
  near(evaluateFaceInverseDepth(scene.faces[0], [0, 0]), 1);
  assert.throws(() => { scene.faces[0].aabb.minX = 50; }, TypeError);
});

await test("boundaryErrorPx只扩张AABB并保留声明", async () => {
  const scene = await build([rectangle("error", 0, 0, 1, 1, { boundaryErrorPx: 0.1 })]);
  near(scene.faces[0].aabb.minX, -0.1);
  near(scene.faces[0].aabb.maxY, 1.1);
  near(scene.faces[0].boundaryErrorPx, 0.1);
});

let bvhScene;
await test("固定seed BVH与brute-force逐查询无漏并包含相切/极窄域", async () => {
  const faces = [];
  for (let i = 0; i < 80; i += 1) faces.push(rectangle(`f${i}`, (i % 10) * 3, Math.floor(i / 10) * 3));
  faces.push(rectangle("narrow", 40, 0, 0.0001, 2));
  bvhScene = await build(faces);
  let seed = 0x12345678;
  const random = () => { seed = (1664525 * seed + 1013904223) >>> 0; return seed / 0x100000000; };
  const overlaps = (a, b) => a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
  const bounds = [{ minX: 1, minY: 0, maxX: 3, maxY: 1 }, { minX: 40, minY: 0, maxX: 40.00005, maxY: 0.00005 }];
  for (let i = 0; i < 120; i += 1) {
    const x = random() * 45 - 2;
    const y = random() * 25 - 2;
    bounds.push({ minX: x, minY: y, maxX: x + random() * 5, maxY: y + random() * 5 });
  }
  for (const bound of bounds) {
    const actual = queryProjectiveFaces(bvhScene, bound).slice().sort();
    const expected = bvhScene.faces.filter((face) => overlaps(face.aabb, bound)).map((face) => face.id).sort();
    assert.deepEqual(actual, expected);
  }
});

await test("共享budget实际扣减、查询和分类耗尽不丢面", async () => {
  await rejects(() => build([rectangle("budget", 0, 0)], { remaining: 1 }), /预算/);
  const budget = { remaining: 200000 };
  const scene = await build([rectangle("b0", 0, 0), rectangle("b1", 2, 0)], budget);
  assert.ok(budget.remaining < 200000);
  const before = budget.remaining;
  queryProjectiveFaces(scene, { minX: 0, minY: 0, maxX: 3, maxY: 1 }, budget);
  assert.ok(budget.remaining < before);
  await rejects(() => pointInProjectiveFace(scene.faces[0], [0.5, 0.5], { remaining: 1 }), /预算/);
  assert.throws(() => queryProjectiveFaces(scene, { minX: 0, minY: 0, maxX: 3, maxY: 1 }, { remaining: 0 }), /预算/);
});

await test("真实AbortController+setTimeout在异步构建让出后取消", async () => {
  const faces = Array.from({ length: 80 }, (_, i) => rectangle(`cancel-${i}`, i * 2, 0));
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 0);
  await rejects(() => build(faces, { remaining: 200000 }, controller.signal), /取消|aborted/i);
});

await test("复核1：嵌套孔两种输入顺序都对称拒绝", async () => {
  const outer = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const small = [[4, 4], [6, 4], [6, 6], [4, 6]];
  const large = [[2, 2], [8, 2], [8, 8], [2, 8]];
  for (const holes of [[small, large], [large, small]]) {
    await rejects(() => build([{ ...rectangle("nested", 0, 0), regions: [{ outer, holes }] }]), /孔|嵌套|接触/);
  }
});

await test("复核2：第一次await后调用者突变不污染场景头/面/索引身份", async () => {
  const face = rectangle("snapshot", 0, 0);
  const input = { coordinateFrame: "source-pixel", cameraId: "camera-A", frameId: "frame-A", faces: [face] };
  const pending = buildProjectiveFaceScene(input);
  input.cameraId = "mutated-camera";
  input.frameId = "mutated-frame";
  face.regions[0].outer[0][0] = 800;
  const scene = await pending;
  assert.equal(scene.cameraId, "camera-A");
  assert.equal(scene.frameId, "frame-A");
  assert.equal(scene.faces[0].cameraId, "camera-A");
  assert.equal(scene.faces[0].frameId, "frame-A");
  near(scene.faces[0].aabb.minX, 0);
});

await test("复核3：单个430顶点小面长循环可递送真实定时取消", async () => {
  const ring = Array.from({ length: 430 }, (_, i) => {
    const angle = 2 * Math.PI * i / 430;
    return [Math.cos(angle) + 2, Math.sin(angle) + 2];
  });
  const controller = new AbortController();
  let timerDelivered = false;
  setTimeout(() => { timerDelivered = true; controller.abort(); }, 5);
  await rejects(() => build([{ ...rectangle("single-cancel", 0, 0), regions: [{ outer: ring, holes: [] }] }], { remaining: 200000 }, controller.signal), /取消|aborted/i);
  assert.equal(timerDelivered, true);
  assert.equal(controller.signal.aborted, true);
});

await test("复核4：闭面顶点/边上合法见证接受，非共面明确witness-mismatch", async () => {
  const witnesses = [
    { point: [0, 0], invZ: 1, source: "measured" }, { point: [1, 0], invZ: 1, source: "measured" },
    { point: [1, 1], invZ: 1, source: "measured" }, { point: [0, 1], invZ: 1, source: "measured" },
  ];
  const scene = await build([{ ...rectangle("vertex-witness", 0, 0), depthWitnesses: witnesses }]);
  assert.equal(scene.faces.length, 1);
  const bad = witnesses.map((witness, index) => ({ ...witness, invZ: index === 3 ? 2 : 1 }));
  await assert.rejects(() => build([{ ...rectangle("bad-witness", 0, 0), depthWitnesses: bad }]), (error) => error.code === "witness-mismatch");
  const holeFace = { ...base("hole-witness"), kind: "planar", inverseDepth: [0, 0, 1], regions: [{ outer: [[0, 0], [4, 0], [4, 4], [0, 4]], holes: [[[1, 1], [3, 1], [3, 3], [1, 3]]] }], depthWitnesses: [{ point: [2, 2], invZ: 1, source: "measured" }] };
  await assert.rejects(() => build([holeFace]), (error) => error.code === "witness-domain");
});

await test("复核5：unknown长reason及任意未声明大字段在clone前拒绝", async () => {
  await rejects(() => build([{ ...base("long-reason"), kind: "unknown", source: "unknown", reason: "x".repeat(1000000) }], { remaining: 10 }), /字符串|有界/);
  await rejects(() => build([{ ...rectangle("extra", 0, 0), unexpected: { payload: "x".repeat(1000000) } }], { remaining: 10 }), /字段|schema|未知/);
});

await test("复核6：固定长度tuple在复制/迭代前精确拒绝", async () => {
  const triangle = [0, 1, 2];
  triangle.length = 250001;
  let triangleIterations = 0;
  triangle[Symbol.iterator] = function* () { for (let i = 0; i < this.length; i += 1) { triangleIterations += 1; yield this[i]; } };
  const vertices = [{ point: [0, 0], invZ: 1 }, { point: [1, 0], invZ: 1 }, { point: [0, 1], invZ: 1 }];
  await rejects(() => build([{ ...base("oversized-triangle"), kind: "mesh", vertices, triangles: [triangle] }]), /indices|完整/);
  assert.equal(triangleIterations, 0);
  const edgeVertices = [0, 1];
  edgeVertices.length = 250001;
  let edgeIterations = 0;
  edgeVertices[Symbol.iterator] = function* () { for (let i = 0; i < this.length; i += 1) { edgeIterations += 1; yield this[i]; } };
  await rejects(() => build([{ ...base("oversized-edge"), kind: "mesh", vertices, triangles: [[0, 1, 2]], designEdges: [{ id: "edge", vertices: edgeVertices }] }]), /vertices|索引|完整/);
  assert.equal(edgeIterations, 0);
  await rejects(() => build([{ ...rectangle("bad-depth-tuple", 0, 0), inverseDepth: [0, 0, {}] }]), /深度|数值|有限/);
});

await test("复核7：holes等容器在遍历前执行aggregate长度拒绝", async () => {
  const holes = [];
  holes.length = 250001;
  let holeIterations = 0;
  holes[Symbol.iterator] = function* () { for (let i = 0; i < this.length; i += 1) { holeIterations += 1; yield this[i]; } };
  await rejects(() => build([{ ...rectangle("oversized-holes", 0, 0), regions: [{ outer: [[0, 0], [1, 0], [0, 1]], holes }] }]), /总量|上限|嵌套/);
  assert.equal(holeIterations, 0);
});

await test("复核8：derivedFromPlane严格Boolean且快照不冻结调用者对象", async () => {
  const marker = { unexpected: "object" };
  const witness = { point: [0, 0], invZ: 1, source: "derived", derivedFromPlane: marker };
  await rejects(() => build([{ ...rectangle("bad-boolean", 0, 0), depthWitnesses: [witness] }]), /Boolean|布尔|类型/);
  assert.equal(Object.isFrozen(marker), false);
  assert.equal(Object.isFrozen(witness), false);
});

const report = {
  status: failures.length ? "RED" : "GREEN",
  tests: results,
  groups: results.length,
  failures,
  nativeRuntime: { execPath: process.execPath, platform: process.platform,
    TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR,
    outputRealPath: realpathSync(outDir) },
  scope: "仅输入校验、显式面域、共同逆深度、AABB/BVH和点分类；不是遮挡、可见性或生产质量通过。",
  cancellation: "buildProjectiveFaceScene通过setTimeout(0)分批让出，测试真实AbortController+setTimeout递送；未声称UI集成取消。",
};
writeFileSync(resolve(outDir, "results.json"), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
if (failures.length) throw new Error(`${failures.length}项测试失败`);
