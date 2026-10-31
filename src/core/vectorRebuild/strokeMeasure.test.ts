// 笔画中心精测快测：node --experimental-strip-types src/core/vectorRebuild/strokeMeasure.test.ts
// 合成栅格的笔画中心线为已知真值；只验证测量工具，不涉及任何客户图或单应。
import assert from "node:assert/strict";
import { strokeRasterFromRgba, refineLineSamples, refineCurveSamples, refinePointAcross, refineJunction, refineLineThrough, intersectLocalLines, choosePeak, type Point, type StrokeRaster } from "./strokeMeasure.ts";

type Seg = { a: Point; b: Point };
type Arc = { c: Point; radius: number; from: number; to: number };

/** 笔画亮度=沿中心线距离的高斯，σ≈半宽/1.2；加确定性伪随机噪声与 2px 块量化，近似压缩照片。 */
function render(width: number, height: number, segs: Seg[], arcs: Arc[], strokeWidth = 2.4, noise = 6, seed = 7): StrokeRaster {
  const rgba = new Uint8ClampedArray(width * height * 4);
  let state = seed;
  const rand = () => ((state = (state * 1103515245 + 12345) >>> 0) / 2 ** 32) - 0.5;
  const sigma = strokeWidth / 2.4;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let d = Infinity;
      for (const s of segs) {
        const vx = s.b[0] - s.a[0], vy = s.b[1] - s.a[1], t = Math.max(0, Math.min(1, ((x - s.a[0]) * vx + (y - s.a[1]) * vy) / (vx * vx + vy * vy)));
        d = Math.min(d, Math.hypot(x - s.a[0] - t * vx, y - s.a[1] - t * vy));
      }
      for (const a of arcs) {
        const angle = Math.atan2(y - a.c[1], x - a.c[0]);
        if (angle >= a.from && angle <= a.to) d = Math.min(d, Math.abs(Math.hypot(x - a.c[0], y - a.c[1]) - a.radius));
      }
      const v = 70 + 130 * Math.exp(-(d * d) / (2 * sigma * sigma)) + noise * rand();
      const i = (y * width + x) * 4;
      rgba[i] = v; rgba[i + 1] = v; rgba[i + 2] = Math.min(255, v + 60); rgba[i + 3] = 255;
    }
  }
  return strokeRasterFromRgba(rgba, width, height);
}
const distToLine = (p: Point, s: Seg) => {
  const vx = s.b[0] - s.a[0], vy = s.b[1] - s.a[1], L = Math.hypot(vx, vy);
  return Math.abs((p[0] - s.a[0]) * vy - (p[1] - s.a[1]) * vx) / L;
};
let passed = 0;
const test = (name: string, fn: () => void) => { fn(); passed += 1; console.log("ok", name); };

test("直线支持点：人工偏移与倾斜吸附到笔画中心（<0.2px）", () => {
  const seg: Seg = { a: [20.3, 30.7], b: [150.1, 95.4] };
  const r = render(170, 130, [seg], []);
  const samples: Point[] = [0.15, 0.3, 0.45, 0.6, 0.75, 0.9].map((t, i) => {
    const p: Point = [seg.a[0] + t * (seg.b[0] - seg.a[0]), seg.a[1] + t * (seg.b[1] - seg.a[1])];
    const tilt = -1.5 + i * 0.6; // 人工点整体倾斜 ±1.5px
    return [Math.round((p[0] - 0.45 * tilt) * 2) / 2, Math.round((p[1] + 0.9 * tilt) * 2) / 2];
  });
  const out = refineLineSamples(r, samples, 0, null);
  for (const row of out.rows) {
    assert.ok(row.refined, row.status);
    assert.ok(distToLine(row.refined!, seg) < 0.2, `残差 ${distToLine(row.refined!, seg)}`);
  }
});

test("双线（前后边相距4px）：按面内规则取内侧，无规则则未知", () => {
  const front: Seg = { a: [20, 60], b: [150, 60] }, back: Seg = { a: [20, 56], b: [150, 56] };
  const r = render(170, 100, [front, back], []);
  const samples: Point[] = [[40, 58], [70, 58.5], [100, 57.5], [130, 58]];
  const interior: Point = [85, 90]; // 前面内部在 y 增大一侧
  const front1 = refineLineSamples(r, samples, 1, interior);
  for (const row of front1.rows) { assert.equal(row.status, "double-interior"); assert.ok(Math.abs(row.refined![1] - 60) < 0.2, String(row.refined)); }
  const back1 = refineLineSamples(r, samples, -1, interior);
  for (const row of back1.rows) { assert.equal(row.status, "double-exterior"); assert.ok(Math.abs(row.refined![1] - 56) < 0.2, String(row.refined)); }
  const none = refineLineSamples(r, samples, 0, null);
  for (const row of none.rows) { assert.equal(row.status, "ambiguous"); assert.equal(row.refined, null); }
});

test("点落在外侧后边上时仍识别双线，不把前边漏在窗外", () => {
  const front: Seg = { a: [20, 60], b: [150, 60] }, back: Seg = { a: [20, 55.5], b: [150, 55.5] };
  const r = render(170, 100, [front, back], []);
  const row = refinePointAcross(r, [80, 55.5], [1, 0], 1, [80, 90]);
  assert.equal(row.status, "double-interior");
  assert.ok(Math.abs(row.refined![1] - 60) < 0.2);
});

test("三峰或无笔画：未知", () => {
  assert.equal(choosePeak([{ offset: -3, strength: 50 }, { offset: 0, strength: 60 }, { offset: 3, strength: 55 }], 3, 1, [2, 6]).status, "ambiguous");
  const r = render(60, 60, [], []);
  assert.equal(refinePointAcross(r, [30, 30], [1, 0], 0, null).status, "no-stroke");
});

test("直线角点：点击偏离2.5px，两臂交点回到真值（<0.25px）", () => {
  const corner: Point = [80.4, 70.2];
  const armA: Point = [Math.cos(0.35), Math.sin(0.35)], armB: Point = [Math.cos(0.35 + 1.9), Math.sin(0.35 + 1.9)];
  const r = render(160, 140, [{ a: corner, b: [corner[0] + 60 * armA[0], corner[1] + 60 * armA[1]] }, { a: corner, b: [corner[0] + 60 * armB[0], corner[1] + 60 * armB[1]] }], []);
  for (const click of [[82.2, 71.9], [78.6, 71.4], [80.9, 67.9]] as Point[]) {
    const interior: Point = [armA[0] + armB[0], armA[1] + armB[1]];
    const out = refineJunction(r, click, [
      { direction: armA, prefer: 0, interiorOffset: interior, curved: false, maxRadiusPx: 30 },
      { direction: armB, prefer: 0, interiorOffset: interior, curved: false, maxRadiusPx: 30 },
    ]);
    assert.equal(out.status, "ok", JSON.stringify(out.arms.map((a) => a.status)));
    assert.ok(Math.hypot(out.point![0] - corner[0], out.point![1] - corner[1]) < 0.25, `误差 ${Math.hypot(out.point![0] - corner[0], out.point![1] - corner[1])}`);
  }
});

test("一臂为前后并合双线的角点：按面内规则交于前边", () => {
  // 前面角点：长边向右下，上边向右上；后上边在外侧（左上）平行3.5px。
  const corner: Point = [60, 80];
  const up: Point = [0.64, -0.77], down: Point = [0.68, 0.73];
  const n: Point = [-0.77, -0.64]; // 外侧法向
  const backStart: Point = [corner[0] + 3.5 * n[0] + 8 * up[0], corner[1] + 3.5 * n[1] + 8 * up[1]];
  const r = render(150, 150, [
    { a: corner, b: [corner[0] + 60 * up[0], corner[1] + 60 * up[1]] },
    { a: corner, b: [corner[0] + 70 * down[0], corner[1] + 70 * down[1]] },
    { a: backStart, b: [backStart[0] + 55 * up[0], backStart[1] + 55 * up[1]] },
  ], []);
  const interior: Point = [up[0] + down[0], up[1] + down[1]];
  const out = refineJunction(r, [58.6, 79.1], [
    { direction: up, prefer: 1, interiorOffset: interior, curved: false, maxRadiusPx: 30 },
    { direction: down, prefer: 1, interiorOffset: interior, curved: false, maxRadiusPx: 30 },
  ]);
  assert.equal(out.status, "ok", JSON.stringify(out.arms.map((a) => [a.status, a.rmsPx])));
  assert.ok(Math.hypot(out.point![0] - corner[0], out.point![1] - corner[1]) < 0.3, `误差 ${Math.hypot(out.point![0] - corner[0], out.point![1] - corner[1])}`);
});

test("曲线臂（圆弧）与直线交点（<0.35px）", () => {
  const c: Point = [60, 120], radius = 70, a0 = -Math.PI / 2;
  const corner: Point = [c[0] + radius * Math.cos(a0), c[1] + radius * Math.sin(a0)]; // (60,50)
  const r = render(160, 140, [{ a: corner, b: [corner[0] - 50, corner[1] + 30] }], [{ c, radius, from: a0, to: a0 + 0.9 }]);
  const tangent: Point = [1, 0], line: Point = [-50 / Math.hypot(50, 30), 30 / Math.hypot(50, 30)];
  const interior: Point = [0, 1];
  const out = refineJunction(r, [61.5, 52.0], [
    { direction: tangent, prefer: 0, interiorOffset: interior, curved: true, maxRadiusPx: 30 },
    { direction: line, prefer: 0, interiorOffset: interior, curved: false, maxRadiusPx: 30 },
  ]);
  assert.equal(out.status, "ok", JSON.stringify(out.arms.map((a) => [a.status, a.rmsPx])));
  assert.ok(Math.hypot(out.point![0] - corner[0], out.point![1] - corner[1]) < 0.35, `误差 ${Math.hypot(out.point![0] - corner[0], out.point![1] - corner[1])}`);
});

test("曲线支持点沿局部法向吸附（<0.25px）", () => {
  const c: Point = [80, 80], radius = 45;
  const r = render(160, 160, [], [{ c, radius, from: -2.5, to: 0.5 }]);
  const samples: Point[] = [-2.2, -1.7, -1.2, -0.7, -0.2, 0.3].map((t, i) => [c[0] + (radius + (i % 2 ? 1.4 : -1.2)) * Math.cos(t), c[1] + (radius + (i % 2 ? 1.4 : -1.2)) * Math.sin(t)]);
  for (const row of refineCurveSamples(r, samples, 0, null)) {
    assert.ok(row.refined, row.status);
    assert.ok(Math.abs(Math.hypot(row.refined![0] - c[0], row.refined![1] - c[1]) - radius) < 0.25);
  }
});

test("夹角过小的交点判为病态，不输出", () => {
  const corner: Point = [40, 60];
  const r = render(140, 120, [{ a: corner, b: [130, 60] }, { a: corner, b: [130, 76] }], []);
  const out = refineJunction(r, [41, 61], [
    { direction: [1, 0], prefer: 0, interiorOffset: [1, 0.08], curved: false, maxRadiusPx: 30 },
    { direction: [0.985, 0.174], prefer: 0, interiorOffset: [1, 0.08], curved: false, maxRadiusPx: 30 },
  ]);
  assert.notEqual(out.status, "ok");
  assert.equal(out.point, null);
});

test("T形交：两条局部中心线交点（<0.25px）", () => {
  const r = render(120, 120, [{ a: [10, 60.3], b: [110, 60.3] }, { a: [55.6, 61], b: [70, 110] }], []);
  const stemDir: Point = [70 - 55.6, 110 - 61];
  const bar = refineLineThrough(r, [57, 62], [1, 0], 0, null);
  const stem = refineLineThrough(r, [57, 62], stemDir, 0, null, { startPx: 4 });
  const x = intersectLocalLines(bar, stem);
  assert.ok(x, JSON.stringify([bar.status, stem.status]));
  const truth: Point = [55.6 + (60.3 - 61) / 49 * 14.4, 60.3];
  assert.ok(Math.hypot(x!.point[0] - truth[0], x!.point[1] - truth[1]) < 0.25, String(x!.point));
});

test("贴近图像边界的笔画：截面部分越界仍可测（<0.2px）", () => {
  const r = render(80, 60, [{ a: [2.6, 5], b: [2.6, 55] }], []);
  const row = refinePointAcross(r, [4, 30], [0, 1], 0, null);
  assert.ok(row.refined, row.status);
  assert.ok(Math.abs(row.refined![0] - 2.6) < 0.2, String(row.refined));
});

test("取消信号立即中止", () => {
  const r = render(60, 60, [{ a: [5, 30], b: [55, 30] }], []);
  const controller = new AbortController(); controller.abort();
  assert.throws(() => refineLineSamples(r, [[10, 30], [30, 30]], 0, null, { signal: controller.signal }), (e: Error) => e.name === "AbortError");
});

console.log(`strokeMeasure: ${passed} passed`);
