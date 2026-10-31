import { PROJECTIVE_WORK_MAXIMUM } from "./projectiveWork";
import type { Point, WorkBudget } from "./projectiveProjection";

export type FaceRole = "front" | "back" | "side";
export type EvidenceSource = "measured" | "derived" | "estimated" | "unknown";
export type PointFaceLocation = "inside" | "outside" | "boundary";
export type InverseDepthPlane = [number, number, number];
export interface Aabb { minX: number; minY: number; maxX: number; maxY: number }
export interface PlanarRegion { outer: Point[]; holes: Point[][] }
export interface DepthWitness { point: Point; invZ: number; source: EvidenceSource; derivedFromPlane?: boolean }
export interface FaceBaseInput {
  id: string; objectId: string; cameraId: string; frameId: string;
  role: FaceRole; source: EvidenceSource; boundaryErrorPx?: number;
}
export interface PlanarFaceInput extends FaceBaseInput {
  kind: "planar"; regions: PlanarRegion[]; inverseDepth: InverseDepthPlane; depthWitnesses?: DepthWitness[];
}
export interface MeshVertex { point: Point; invZ: number }
export interface MeshDesignEdge { id: string; vertices: [number, number] }
export interface MeshFaceInput extends FaceBaseInput {
  kind: "mesh"; vertices: MeshVertex[]; triangles: [number, number, number][]; designEdges?: MeshDesignEdge[];
}
export interface UnknownFaceInput extends FaceBaseInput { kind: "unknown"; reason: string }
export type ProjectiveFaceInput = PlanarFaceInput | MeshFaceInput | UnknownFaceInput;
export interface ProjectiveFaceSceneInput {
  coordinateFrame: "source-pixel"; cameraId: string; frameId: string; faces: ProjectiveFaceInput[];
}
interface FaceBase extends FaceBaseInput { boundaryErrorPx: number; aabb: Aabb }
export interface ProjectivePlanarFace extends FaceBase {
  kind: "planar"; regions: PlanarRegion[]; inverseDepth: InverseDepthPlane; depthWitnesses?: DepthWitness[];
}
export interface MeshTriangleData { indices: [number, number, number]; inverseDepth: InverseDepthPlane }
export interface ProjectiveMeshFace extends FaceBase {
  kind: "mesh"; vertices: MeshVertex[]; triangles: MeshTriangleData[];
  boundaryEdges: [number, number][]; designEdges: MeshDesignEdge[];
}
export type ProjectiveFace = ProjectivePlanarFace | ProjectiveMeshFace;
export interface UnresolvedFace { faceId: string; objectId: string; cameraId: string; frameId: string; source: EvidenceSource; reason: string }
export interface BvhNode { aabb: Aabb; left?: BvhNode; right?: BvhNode; faceIds?: string[] }
export interface ProjectiveFaceScene {
  coordinateFrame: "source-pixel"; cameraId: string; frameId: string;
  status: "input-validation"; qualityPass: false;
  faces: ProjectiveFace[]; unresolved: UnresolvedFace[]; bvh: BvhNode;
}

const MAX_WORK = PROJECTIVE_WORK_MAXIMUM;
const MAX_FACES = 5000;
const MAX_NESTED = 100000;
const MAX_COORDINATE = 1e9;
const MAX_STRING = 512;
const BVH_LEAF = 8;

export class ProjectiveFaceValidationError extends Error {
  constructor(message: string, readonly code: string, readonly faceId?: string, readonly path?: string) {
    super(`${faceId ? `${faceId}: ` : ""}${message}`);
    this.name = "ProjectiveFaceValidationError";
  }
}
function fail(message: string, code: string, faceId?: string, path?: string): never {
  throw new ProjectiveFaceValidationError(message, code, faceId, path);
}
function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const error = new Error("操作已取消");
    error.name = "AbortError";
    throw error;
  }
}
function checkBudget(budget: WorkBudget): void {
  if (!Number.isInteger(budget.remaining) || budget.remaining < 0 || budget.remaining > MAX_WORK) {
    fail(`工作预算remaining必须是0..${MAX_WORK}的整数`, "invalid-budget");
  }
}
function consume(budget: WorkBudget, amount = 1, signal?: AbortSignal): void {
  checkAbort(signal);
  if (!Number.isInteger(amount) || amount < 1 || budget.remaining < amount) fail("工作预算已耗尽，不能丢弃面、孔或校验步骤", "budget-exhausted");
  budget.remaining -= amount;
}
function validString(value: unknown, label: string): asserts value is string {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > MAX_STRING) fail(`${label}必须是非空且有界字符串`, "invalid-string");
}
function validPoint(point: Point, faceId?: string): void {
  if (!Array.isArray(point) || point.length !== 2 || !Number.isFinite(point[0]) || !Number.isFinite(point[1]) ||
      Math.abs(point[0]) > MAX_COORDINATE || Math.abs(point[1]) > MAX_COORDINATE) {
    fail(`点坐标必须为有限数且绝对值不超过${MAX_COORDINATE}`, "invalid-coordinate", faceId);
  }
}
function validAabb(aabb: Aabb): void {
  if (![aabb.minX, aabb.minY, aabb.maxX, aabb.maxY].every(Number.isFinite) ||
      Math.max(Math.abs(aabb.minX), Math.abs(aabb.minY), Math.abs(aabb.maxX), Math.abs(aabb.maxY)) > MAX_COORDINATE + 1 ||
      aabb.minX > aabb.maxX || aabb.minY > aabb.maxY) fail("AABB坐标或区间无效", "invalid-bounds");
}
function assertKnownKeys(value: object, allowed: string[], budget: WorkBudget, faceId?: string): void {
  consume(budget);
  const permitted = new Set(allowed);
  for (const key of Object.keys(value)) if (!permitted.has(key)) fail(`未声明schema字段${key}，拒绝复制`, "unknown-field", faceId, key);
}
function aggregateContainer(length: number, current: number, budget: WorkBudget, faceId: string): number {
  consume(budget);
  if (length > MAX_NESTED || current + length > MAX_NESTED) fail("场景全局容器/嵌套总量超过上限", "nested-limit", faceId);
  return current + length;
}
function preflightNumberTuple(value: unknown, length: number, integer: boolean, budget: WorkBudget, faceId: string, label: string): void {
  consume(budget);
  if (!Array.isArray(value) || value.length !== length) fail(`${label}必须是精确${length}项数组`, "invalid-tuple", faceId, label);
  for (const item of value) if (typeof item !== "number" || !Number.isFinite(item) || (integer && !Number.isInteger(item))) fail(`${label}元素必须是有限${integer ? "整数" : "数值"}`, "invalid-tuple", faceId, label);
}
function preflight(input: ProjectiveFaceSceneInput, budget: WorkBudget): void {
  if (!input || typeof input !== "object") fail("场景输入无效", "invalid-scene");
  assertKnownKeys(input, ["coordinateFrame", "cameraId", "frameId", "faces"], budget);
  if (input.coordinateFrame !== "source-pixel") fail("坐标frame必须为source-pixel", "invalid-frame");
  validString(input.cameraId, "cameraId");
  validString(input.frameId, "frameId");
  if (!Array.isArray(input.faces) || input.faces.length < 1 || input.faces.length > MAX_FACES) fail(`faces数量必须为1..${MAX_FACES}`, "invalid-face-count");
  consume(budget, input.faces.length);
  const faceIds = new Set<string>();
  let totalRings = 0;
  let totalVertices = 0;
  let totalTriangles = 0;
  let totalExtras = 0;
  for (const face of input.faces) {
    if (!face || typeof face !== "object") fail("面输入无效", "invalid-face");
    const common = ["id", "objectId", "cameraId", "frameId", "role", "source", "boundaryErrorPx", "kind"];
    const extra = face.kind === "planar" ? ["regions", "inverseDepth", "depthWitnesses"] : face.kind === "mesh" ? ["vertices", "triangles", "designEdges"] : ["reason"];
    assertKnownKeys(face, [...common, ...extra], budget, face.id);
    for (const value of [face.id, face.objectId, face.cameraId, face.frameId]) validString(value, "面标识");
    if (faceIds.has(face.id)) fail("面id重复，索引身份不唯一", "duplicate-face-id", face.id);
    faceIds.add(face.id);
    if (face.cameraId !== input.cameraId || face.frameId !== input.frameId) fail("面cameraId/frameId与场景不一致", "frame-camera-mismatch", face.id);
    if (!["front", "back", "side"].includes(face.role) || !["measured", "derived", "estimated", "unknown"].includes(face.source)) fail("面角色或来源无效", "invalid-declaration", face.id);
    if (face.boundaryErrorPx !== undefined && (!Number.isFinite(face.boundaryErrorPx) || face.boundaryErrorPx < 0 || face.boundaryErrorPx > 1)) fail("boundaryErrorPx必须位于[0,1]", "invalid-boundary-error", face.id);
    if (face.kind === "planar") {
      if (!Array.isArray(face.regions) || face.regions.length < 1) fail("planar区域无效", "invalid-planar", face.id);
      totalRings = aggregateContainer(face.regions.length, totalRings, budget, face.id);
      preflightNumberTuple(face.inverseDepth, 3, false, budget, face.id, "inverseDepth深度");
      for (const region of face.regions) {
        if (!region || typeof region !== "object") fail("planar区域无效", "invalid-ring", face.id);
        assertKnownKeys(region, ["outer", "holes"], budget, face.id);
        if (!Array.isArray(region.outer) || !Array.isArray(region.holes)) fail("outer/holes必须为显式数组", "invalid-ring", face.id);
        totalRings = aggregateContainer(region.holes.length, totalRings, budget, face.id);
        totalVertices = aggregateContainer(region.outer.length, totalVertices, budget, face.id);
        for (const point of region.outer) preflightNumberTuple(point, 2, false, budget, face.id, "outer.point");
        for (const hole of region.holes) {
          if (!Array.isArray(hole)) fail("hole必须为数组", "invalid-ring", face.id);
          totalVertices = aggregateContainer(hole.length, totalVertices, budget, face.id);
          for (const point of hole) preflightNumberTuple(point, 2, false, budget, face.id, "hole.point");
        }
      }
      if (face.depthWitnesses !== undefined) {
        if (!Array.isArray(face.depthWitnesses)) fail("depthWitnesses必须为数组", "invalid-witness", face.id);
        totalExtras = aggregateContainer(face.depthWitnesses.length, totalExtras, budget, face.id);
        for (const witness of face.depthWitnesses) {
          assertKnownKeys(witness, ["point", "invZ", "source", "derivedFromPlane"], budget, face.id);
          if (!["measured", "derived", "estimated", "unknown"].includes(witness.source)) fail("见证来源无效", "invalid-witness", face.id);
          if (typeof witness.invZ !== "number" || !Number.isFinite(witness.invZ)) fail("见证invZ必须是有限数值", "invalid-witness", face.id);
          if (witness.derivedFromPlane !== undefined && typeof witness.derivedFromPlane !== "boolean") fail("derivedFromPlane必须是可选Boolean布尔类型", "invalid-witness", face.id);
          preflightNumberTuple(witness.point, 2, false, budget, face.id, "witness.point");
        }
      }
    } else if (face.kind === "mesh") {
      if (!Array.isArray(face.vertices) || !Array.isArray(face.triangles) || face.vertices.length < 3 || face.triangles.length < 1 ||
          (face.designEdges !== undefined && !Array.isArray(face.designEdges))) fail("mesh数组无效", "nested-limit", face.id);
      totalVertices = aggregateContainer(face.vertices.length, totalVertices, budget, face.id);
      totalTriangles = aggregateContainer(face.triangles.length, totalTriangles, budget, face.id);
      totalExtras = aggregateContainer(face.designEdges?.length ?? 0, totalExtras, budget, face.id);
      for (const vertex of face.vertices) {
        assertKnownKeys(vertex, ["point", "invZ"], budget, face.id);
        if (typeof vertex.invZ !== "number" || !Number.isFinite(vertex.invZ)) fail("顶点invZ必须是有限数值", "invalid-depth", face.id);
        preflightNumberTuple(vertex.point, 2, false, budget, face.id, "vertex.point");
      }
      for (const triangle of face.triangles) preflightNumberTuple(triangle, 3, true, budget, face.id, "三角indices");
      for (const edge of face.designEdges ?? []) {
        assertKnownKeys(edge, ["id", "vertices"], budget, face.id);
        validString(edge.id, "designEdge.id");
        preflightNumberTuple(edge.vertices, 2, true, budget, face.id, "designEdge.vertices索引");
      }
    } else if (face.kind === "unknown") validString(face.reason, "unknown.reason");
    else fail("未知面kind", "invalid-kind");
  }
}
function snapshotPoint(point: Point, budget: WorkBudget, faceId?: string): Point {
  validPoint(point, faceId);
  consume(budget);
  return [point[0], point[1]];
}
function snapshotInput(input: ProjectiveFaceSceneInput, budget: WorkBudget): ProjectiveFaceSceneInput {
  const faces = input.faces.map((face): ProjectiveFaceInput => {
    const base: FaceBaseInput = { id: face.id, objectId: face.objectId, cameraId: face.cameraId, frameId: face.frameId,
      role: face.role, source: face.source, ...(face.boundaryErrorPx === undefined ? {} : { boundaryErrorPx: face.boundaryErrorPx }) };
    consume(budget);
    if (face.kind === "unknown") return { ...base, kind: "unknown", reason: face.reason };
    if (face.kind === "mesh") return { ...base, kind: "mesh",
      vertices: face.vertices.map((vertex) => ({ point: snapshotPoint(vertex.point, budget, face.id), invZ: vertex.invZ })),
      triangles: face.triangles.map((triangle) => { consume(budget); return [...triangle]; }),
      ...(face.designEdges === undefined ? {} : { designEdges: face.designEdges.map((edge) => { consume(budget); return { id: edge.id, vertices: [...edge.vertices] }; }) }) };
    return { ...base, kind: "planar", inverseDepth: [...face.inverseDepth],
      regions: face.regions.map((region) => ({ outer: region.outer.map((point) => snapshotPoint(point, budget, face.id)),
        holes: region.holes.map((hole) => hole.map((point) => snapshotPoint(point, budget, face.id))) })),
      ...(face.depthWitnesses === undefined ? {} : { depthWitnesses: face.depthWitnesses.map((witness) => {
        consume(budget);
        return { point: snapshotPoint(witness.point, budget, face.id), invZ: witness.invZ, source: witness.source,
          ...(witness.derivedFromPlane === undefined ? {} : { derivedFromPlane: witness.derivedFromPlane }) };
      }) }) };
  });
  return { coordinateFrame: "source-pixel", cameraId: input.cameraId, frameId: input.frameId, faces };
}
function orient(a: Point, b: Point, c: Point): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}
function pointOnSegment(point: Point, a: Point, b: Point, budget: WorkBudget, signal?: AbortSignal): boolean {
  consume(budget, 1, signal);
  const epsilon = 64 * Number.EPSILON * Math.max(1, Math.abs(point[0]), Math.abs(point[1]), Math.abs(a[0]), Math.abs(a[1]), Math.abs(b[0]), Math.abs(b[1]));
  const cross = orient(a, b, point);
  if (Math.abs(cross) > epsilon * Math.max(1, Math.hypot(b[0] - a[0], b[1] - a[1]))) return false;
  return point[0] >= Math.min(a[0], b[0]) - epsilon && point[0] <= Math.max(a[0], b[0]) + epsilon &&
    point[1] >= Math.min(a[1], b[1]) - epsilon && point[1] <= Math.max(a[1], b[1]) + epsilon;
}
function segmentsIntersect(a: Point, b: Point, c: Point, d: Point, budget: WorkBudget, signal?: AbortSignal): boolean {
  consume(budget, 1, signal);
  const abC = orient(a, b, c);
  const abD = orient(a, b, d);
  const cdA = orient(c, d, a);
  const cdB = orient(c, d, b);
  if (((abC > 0 && abD < 0) || (abC < 0 && abD > 0)) && ((cdA > 0 && cdB < 0) || (cdA < 0 && cdB > 0))) return true;
  const zero = (value: number) => Math.abs(value) <= 64 * Number.EPSILON * Math.max(1, Math.abs(a[0]), Math.abs(a[1]), Math.abs(b[0]), Math.abs(b[1]), Math.abs(c[0]), Math.abs(c[1]), Math.abs(d[0]), Math.abs(d[1]));
  const on = (p: Point, u: Point, v: Point) => zero(orient(u, v, p)) && p[0] >= Math.min(u[0], v[0]) && p[0] <= Math.max(u[0], v[0]) && p[1] >= Math.min(u[1], v[1]) && p[1] <= Math.max(u[1], v[1]);
  return (zero(abC) && on(c, a, b)) || (zero(abD) && on(d, a, b)) || (zero(cdA) && on(a, c, d)) || (zero(cdB) && on(b, c, d));
}
function samePoint(a: Point, b: Point): boolean { return a[0] === b[0] && a[1] === b[1]; }
function pointInRing(ring: Point[], point: Point, budget: WorkBudget, signal?: AbortSignal): PointFaceLocation {
  let inside = false;
  for (let index = 0; index < ring.length; index += 1) {
    const a = ring[index];
    const b = ring[(index + 1) % ring.length];
    if (pointOnSegment(point, a, b, budget, signal)) return "boundary";
    consume(budget, 1, signal);
    if ((a[1] > point[1]) !== (b[1] > point[1]) && point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside ? "inside" : "outside";
}
async function validateRing(ring: Point[], faceId: string, label: string, budget: WorkBudget, signal?: AbortSignal): Promise<void> {
  if (!Array.isArray(ring) || ring.length < 3 || ring.length > MAX_NESTED) fail(`${label}至少3顶点且不得超过上限`, "invalid-ring", faceId, label);
  for (const point of ring) validPoint(point, faceId);
  for (let i = 0; i < ring.length; i += 1) {
    if (i % 4 === 0) await yieldEvent(signal);
    consume(budget, 1, signal);
    if (samePoint(ring[i], ring[(i + 1) % ring.length])) fail(`${label}存在重复相邻点、闭环尾点或零长度边`, "duplicate-edge", faceId, label);
    for (let j = i + 1; j < ring.length; j += 1) {
      consume(budget, 1, signal);
      if (samePoint(ring[i], ring[j])) fail(`${label}存在重复顶点/重边`, "duplicate-vertex", faceId, label);
    }
    const next = (i + 1) % ring.length;
    const after = (i + 2) % ring.length;
    if (orient(ring[i], ring[next], ring[after]) === 0 &&
        (ring[next][0] - ring[i][0]) * (ring[after][0] - ring[next][0]) + (ring[next][1] - ring[i][1]) * (ring[after][1] - ring[next][1]) < 0) {
      fail(`${label}相邻边回折重叠`, "edge-overlap", faceId, label);
    }
  }
  let twiceArea = 0;
  for (let i = 0; i < ring.length; i += 1) {
    if (i % 4 === 0) await yieldEvent(signal);
    const next = (i + 1) % ring.length;
    twiceArea += ring[i][0] * ring[next][1] - ring[next][0] * ring[i][1];
    for (let j = i + 1; j < ring.length; j += 1) {
      if (j === i || j === next || i === (j + 1) % ring.length) continue;
      if (segmentsIntersect(ring[i], ring[next], ring[j], ring[(j + 1) % ring.length], budget, signal)) fail(`${label}自交或不明接触`, "ring-self-intersection", faceId, label);
    }
  }
  if (twiceArea === 0) fail(`${label}面积为零`, "degenerate-ring", faceId, label);
}
async function ringsIntersect(a: Point[], b: Point[], budget: WorkBudget, signal?: AbortSignal): Promise<boolean> {
  for (let i = 0; i < a.length; i += 1) {
    if (i % 4 === 0) await yieldEvent(signal);
    for (let j = 0; j < b.length; j += 1) {
      if (segmentsIntersect(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length], budget, signal)) return true;
    }
  }
  return false;
}
function locationInRegion(region: PlanarRegion, point: Point, budget: WorkBudget, signal?: AbortSignal): PointFaceLocation {
  const outer = pointInRing(region.outer, point, budget, signal);
  if (outer === "boundary") return "boundary";
  if (outer === "outside") return "outside";
  for (const hole of region.holes) {
    const inner = pointInRing(hole, point, budget, signal);
    if (inner === "boundary") return "boundary";
    if (inner === "inside") return "outside";
  }
  return "inside";
}
function aabbOfPoints(points: Point[], expansion: number): Aabb {
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  return { minX: Math.min(...xs) - expansion, minY: Math.min(...ys) - expansion,
    maxX: Math.max(...xs) + expansion, maxY: Math.max(...ys) + expansion };
}
async function validatePlanar(face: PlanarFaceInput, budget: WorkBudget, signal?: AbortSignal): Promise<ProjectivePlanarFace> {
  for (let index = 0; index < face.regions.length; index += 1) {
    const region = face.regions[index];
    await validateRing(region.outer, face.id, `regions[${index}].outer`, budget, signal);
    for (let h = 0; h < region.holes.length; h += 1) {
      const hole = region.holes[h];
      await validateRing(hole, face.id, `regions[${index}].holes[${h}]`, budget, signal);
      for (const vertex of hole) if (pointInRing(region.outer, vertex, budget, signal) !== "inside") fail("孔必须严格位于所属外环内", "hole-outside", face.id);
      if (await ringsIntersect(region.outer, hole, budget, signal)) fail("孔与外环相交或接触", "hole-contact", face.id);
      for (let other = 0; other < h; other += 1) {
        const previous = region.holes[other];
        const containedEitherWay = pointInRing(previous, hole[0], budget, signal) === "inside" || pointInRing(hole, previous[0], budget, signal) === "inside";
        if (await ringsIntersect(hole, previous, budget, signal) || containedEitherWay) fail("孔之间相交、接触或双向嵌套关系不明", "hole-conflict", face.id);
      }
    }
  }
  for (let i = 0; i < face.regions.length; i += 1) for (let j = i + 1; j < face.regions.length; j += 1) {
    const a = face.regions[i];
    const b = face.regions[j];
    const ringsA = [a.outer, ...a.holes];
    const ringsB = [b.outer, ...b.holes];
    for (const left of ringsA) for (const right of ringsB) if (await ringsIntersect(left, right, budget, signal)) fail("不相交实体之间出现环相交/接触", "region-contact", face.id);
    if (locationInRegion(a, b.outer[0], budget, signal) === "inside" || locationInRegion(b, a.outer[0], budget, signal) === "inside") fail("多个实体发生覆盖，不能作为不相交区域", "region-overlap", face.id);
  }
  if (!face.inverseDepth.every(Number.isFinite)) fail("inverseDepth必须有限", "invalid-depth", face.id);
  const depths = face.regions.flatMap((region) => region.outer.map(([x, y]) => face.inverseDepth[0] * x + face.inverseDepth[1] * y + face.inverseDepth[2]));
  if (depths.some((depth) => !Number.isFinite(depth) || depth <= 0)) fail("inverse-camera-z必须在全部实际域顶点严格正；线性函数据此界定全域", "nonpositive-depth", face.id);
  if (face.depthWitnesses) for (const witness of face.depthWitnesses) {
    validPoint(witness.point, face.id);
    if (!Number.isFinite(witness.invZ) || witness.invZ <= 0) fail("深度见证必须严格正且有限", "invalid-witness", face.id);
    if (witness.derivedFromPlane && witness.source === "measured") fail("由平面估计导出的见证不能声明measured", "false-measured-witness", face.id);
    let location: PointFaceLocation = "outside";
    for (const region of face.regions) {
      location = locationInRegion(region, witness.point, budget, signal);
      if (location !== "outside") break;
    }
    if (location === "outside") fail("深度见证必须位于实际闭面域，洞内和域外拒绝", "witness-domain", face.id);
    const expected = face.inverseDepth[0] * witness.point[0] + face.inverseDepth[1] * witness.point[1] + face.inverseDepth[2];
    if (Math.abs(expected - witness.invZ) > 1e-9 * Math.max(1, Math.abs(expected))) fail("逐点深度见证与planar平面不一致；非共面数据必须使用mesh", "witness-mismatch", face.id);
    await yieldEvent(signal);
  }
  const expansion = face.boundaryErrorPx ?? 0;
  const aabb = aabbOfPoints(face.regions.flatMap((region) => region.outer), expansion);
  validAabb(aabb);
  return { ...face, boundaryErrorPx: expansion, aabb };
}
function pointTriangle(point: Point, vertices: MeshVertex[], indices: [number, number, number], budget: WorkBudget, signal?: AbortSignal): PointFaceLocation {
  const a = vertices[indices[0]].point;
  const b = vertices[indices[1]].point;
  const c = vertices[indices[2]].point;
  if (pointOnSegment(point, a, b, budget, signal) || pointOnSegment(point, b, c, budget, signal) || pointOnSegment(point, c, a, budget, signal)) return "boundary";
  const area = orient(a, b, c);
  const weights = [orient(point, b, c) / area, orient(a, point, c) / area, orient(a, b, point) / area];
  consume(budget, 1, signal);
  return weights.every((weight) => weight >= 0 && weight <= 1) ? "inside" : "outside";
}
async function validateMesh(face: MeshFaceInput, budget: WorkBudget, signal?: AbortSignal): Promise<ProjectiveMeshFace> {
  for (let index = 0; index < face.vertices.length; index += 1) {
    if (index % 16 === 0) await yieldEvent(signal);
    const vertex = face.vertices[index];
    validPoint(vertex.point, face.id);
    if (!Number.isFinite(vertex.invZ) || vertex.invZ <= 0) fail("mesh所有顶点invZ必须严格正且有限", "nonpositive-depth", face.id);
    consume(budget, 1, signal);
  }
  for (let i = 0; i < face.vertices.length; i += 1) {
    if (i % 8 === 0) await yieldEvent(signal);
    for (let j = i + 1; j < face.vertices.length; j += 1) {
      consume(budget, 1, signal);
      if (samePoint(face.vertices[i].point, face.vertices[j].point)) fail("mesh不同索引重复坐标，关系不明", "duplicate-vertex", face.id);
    }
  }
  const triangles: MeshTriangleData[] = [];
  const triangleKeys = new Set<string>();
  const edges = new Map<string, { vertices: [number, number]; count: number; direction: number }>();
  for (let triangleIndex = 0; triangleIndex < face.triangles.length; triangleIndex += 1) {
    if (triangleIndex % 16 === 0) await yieldEvent(signal);
    const indices = face.triangles[triangleIndex];
    consume(budget, 1, signal);
    if (!Array.isArray(indices) || indices.length !== 3 || indices.some((index) => !Number.isInteger(index) || index < 0 || index >= face.vertices.length) || new Set(indices).size !== 3) fail("三角indices不完整、越界或重复", "invalid-indices", face.id);
    const key = indices.slice().sort((a, b) => a - b).join(",");
    if (triangleKeys.has(key)) fail("重复三角覆盖", "duplicate-triangle", face.id);
    triangleKeys.add(key);
    const [a, b, c] = indices.map((index) => face.vertices[index]);
    const determinant = orient(a.point, b.point, c.point);
    if (determinant === 0) fail("三角形投影退化", "degenerate-triangle", face.id);
    const dx1 = b.point[0] - a.point[0];
    const dy1 = b.point[1] - a.point[1];
    const dx2 = c.point[0] - a.point[0];
    const dy2 = c.point[1] - a.point[1];
    const dz1 = b.invZ - a.invZ;
    const dz2 = c.invZ - a.invZ;
    const plane: InverseDepthPlane = [(dz1 * dy2 - dz2 * dy1) / determinant, (dx1 * dz2 - dx2 * dz1) / determinant, 0];
    plane[2] = a.invZ - plane[0] * a.point[0] - plane[1] * a.point[1];
    if (!plane.every(Number.isFinite)) fail("三角逆深度平面非有限", "invalid-depth", face.id);
    triangles.push({ indices: [...indices], inverseDepth: plane });
    for (let e = 0; e < 3; e += 1) {
      const from = indices[e];
      const to = indices[(e + 1) % 3];
      const edgeKey = [from, to].sort((x, y) => x - y).join(",");
      const direction = from < to ? 1 : -1;
      const existing = edges.get(edgeKey);
      if (existing) {
        existing.count += 1;
        if (existing.direction === direction) fail("共享三角边方向冲突", "orientation-conflict", face.id);
        if (existing.count > 2) fail("边被超过两个三角使用，非流形", "nonmanifold-edge", face.id);
      } else edges.set(edgeKey, { vertices: [from, to], count: 1, direction });
    }
  }
  for (let i = 0; i < triangles.length; i += 1) {
    if (i % 8 === 0) await yieldEvent(signal);
    for (let j = i + 1; j < triangles.length; j += 1) {
      const left = triangles[i].indices;
      const right = triangles[j].indices;
      const shared = left.filter((index) => right.includes(index));
      consume(budget, 1, signal);
      if (shared.length === 2) {
        const other = left.find((index) => !right.includes(index))!;
        const otherRight = right.find((index) => !left.includes(index))!;
        const sideA = orient(face.vertices[shared[0]].point, face.vertices[shared[1]].point, face.vertices[other].point);
        const sideB = orient(face.vertices[shared[0]].point, face.vertices[shared[1]].point, face.vertices[otherRight].point);
        if (sideA * sideB > 0) fail("共边三角在同侧重叠", "triangle-overlap", face.id);
      } else {
        for (let le = 0; le < 3; le += 1) for (let re = 0; re < 3; re += 1) {
          const la = left[le];
          const lb = left[(le + 1) % 3];
          const ra = right[re];
          const rb = right[(re + 1) % 3];
          if (!segmentsIntersect(face.vertices[la].point, face.vertices[lb].point, face.vertices[ra].point, face.vertices[rb].point, budget, signal)) continue;
          const sharedContact = shared.length === 1 && [la, lb].includes(shared[0]) && [ra, rb].includes(shared[0]) &&
            !(orient(face.vertices[la].point, face.vertices[lb].point, face.vertices[ra].point) === 0 && orient(face.vertices[la].point, face.vertices[lb].point, face.vertices[rb].point) === 0);
          if (!sharedContact) fail("三角边交叉、覆盖或不明接触", "triangle-overlap", face.id);
        }
        for (const index of [...left, ...right]) {
          const target = left.includes(index) ? right : left;
          if (target.includes(index)) continue;
          if (pointTriangle(face.vertices[index].point, face.vertices, target, budget, signal) !== "outside") fail("非邻接三角覆盖或接触关系不明", "triangle-overlap", face.id);
        }
      }
    }
  }
  const designEdges = face.designEdges ?? [];
  const designIds = new Set<string>();
  for (const edge of designEdges) {
    validString(edge.id, "designEdge.id");
    if (designIds.has(edge.id) || !Array.isArray(edge.vertices) || edge.vertices.length !== 2 || edge.vertices.some((index) => !Number.isInteger(index) || index < 0 || index >= face.vertices.length) || edge.vertices[0] === edge.vertices[1]) fail("designEdge重复或索引无效", "invalid-design-edge", face.id);
    designIds.add(edge.id);
  }
  const boundaryEdges = [...edges.values()].filter((edge) => edge.count === 1).map((edge) => edge.vertices);
  const aabb = aabbOfPoints(face.vertices.map((vertex) => vertex.point), face.boundaryErrorPx ?? 0);
  validAabb(aabb);
  return { ...face, triangles, boundaryEdges, designEdges, boundaryErrorPx: face.boundaryErrorPx ?? 0, aabb };
}
function mergeAabb(a: Aabb, b: Aabb): Aabb {
  return { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) };
}
function overlaps(a: Aabb, b: Aabb): boolean { return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY; }
async function buildBvh(faces: ProjectiveFace[], budget: WorkBudget, signal?: AbortSignal): Promise<BvhNode> {
  await yieldEvent(signal);
  if (faces.length === 0) return { aabb: { minX: 0, minY: 0, maxX: 0, maxY: 0 }, faceIds: [] };
  const aabb = faces.map((face) => face.aabb).reduce(mergeAabb);
  consume(budget, 1, signal);
  if (faces.length <= BVH_LEAF) return { aabb, faceIds: faces.map((face) => face.id) };
  const width = aabb.maxX - aabb.minX;
  const height = aabb.maxY - aabb.minY;
  const axis = width >= height ? 0 : 1;
  const sorted = faces.slice().sort((left, right) => {
    consume(budget, 1, signal);
    const l = axis === 0 ? (left.aabb.minX + left.aabb.maxX) / 2 : (left.aabb.minY + left.aabb.maxY) / 2;
    const r = axis === 0 ? (right.aabb.minX + right.aabb.maxX) / 2 : (right.aabb.minY + right.aabb.maxY) / 2;
    return l - r || left.id.localeCompare(right.id);
  });
  const middle = Math.floor(sorted.length / 2);
  const left = await buildBvh(sorted.slice(0, middle), budget, signal);
  const right = await buildBvh(sorted.slice(middle), budget, signal);
  return { aabb, left, right };
}
async function deepFreezeBounded<T>(root: T, budget: WorkBudget, signal?: AbortSignal): Promise<T> {
  const seen = new WeakSet<object>();
  const stack: object[] = [root as object];
  let count = 0;
  while (stack.length) {
    const value = stack.pop()!;
    if (!value || typeof value !== "object" || seen.has(value)) continue;
    seen.add(value);
    consume(budget, 1, signal);
    for (const child of Object.values(value)) if (child && typeof child === "object") stack.push(child);
    Object.freeze(value);
    count += 1;
    if (count % 256 === 0) await yieldEvent(signal);
  }
  return root;
}
async function yieldEvent(signal?: AbortSignal): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  checkAbort(signal);
}

export async function buildProjectiveFaceScene(input: ProjectiveFaceSceneInput, budget: WorkBudget = { remaining: MAX_WORK }, signal?: AbortSignal): Promise<ProjectiveFaceScene> {
  checkAbort(signal);
  checkBudget(budget);
  preflight(input, budget);
  const cloned = snapshotInput(input, budget);
  const faces: ProjectiveFace[] = [];
  const unresolved: UnresolvedFace[] = [];
  await yieldEvent(signal);
  for (let index = 0; index < cloned.faces.length; index += 1) {
    const face = cloned.faces[index];
    consume(budget, 1, signal);
    if (face.source === "unknown" || face.source === "estimated" || face.kind === "unknown") {
      unresolved.push({ faceId: face.id, objectId: face.objectId, cameraId: face.cameraId, frameId: face.frameId, source: face.source,
        reason: face.kind === "unknown" ? face.reason : "来源未确认，不参与确定遮挡" });
    } else faces.push(await (face.kind === "planar" ? validatePlanar(face, budget, signal) : validateMesh(face, budget, signal)));
    if (index % 2 === 1) {
      consume(budget, 1, signal);
      await yieldEvent(signal);
    }
  }
  const bvh = await buildBvh(faces, budget, signal);
  return deepFreezeBounded({ coordinateFrame: "source-pixel", cameraId: cloned.cameraId, frameId: cloned.frameId,
    status: "input-validation", qualityPass: false, faces, unresolved, bvh }, budget, signal);
}

export function queryProjectiveFaces(scene: ProjectiveFaceScene, bounds: Aabb, budget: WorkBudget = { remaining: MAX_WORK }): string[] {
  checkBudget(budget);
  validAabb(bounds);
  const result: string[] = [];
  const stack: BvhNode[] = [scene.bvh];
  while (stack.length) {
    consume(budget);
    const node = stack.pop()!;
    if (!overlaps(node.aabb, bounds)) continue;
    if (node.faceIds) {
      for (const id of node.faceIds) {
        consume(budget);
        let face: ProjectiveFace | undefined;
        for (const candidate of scene.faces) {
          consume(budget);
          if (candidate.id === id) {
            face = candidate;
            break;
          }
        }
        if (!face) fail("BVH引用了不存在的面id", "index-identity");
        if (overlaps(face.aabb, bounds)) result.push(id);
      }
    } else if (node.left && node.right) stack.push(node.right, node.left);
  }
  return result;
}

export async function pointInProjectiveFace(face: ProjectiveFace, point: Point, budget: WorkBudget = { remaining: MAX_WORK }, signal?: AbortSignal): Promise<PointFaceLocation> {
  checkAbort(signal);
  checkBudget(budget);
  validPoint(point, face.id);
  if (face.kind === "planar") {
    let boundary = false;
    for (const region of face.regions) {
      const location = locationInRegion(region, point, budget, signal);
      if (location === "inside") return "inside";
      if (location === "boundary") boundary = true;
    }
    return boundary ? "boundary" : "outside";
  }
  for (const [a, b] of face.boundaryEdges) if (pointOnSegment(point, face.vertices[a].point, face.vertices[b].point, budget, signal)) return "boundary";
  for (const triangle of face.triangles) if (pointTriangle(point, face.vertices, triangle.indices, budget, signal) !== "outside") return "inside";
  return "outside";
}

export function evaluateFaceInverseDepth(face: ProjectiveFace, point: Point, budget: WorkBudget = { remaining: MAX_WORK }): number {
  checkBudget(budget);
  validPoint(point, face.id);
  if (face.kind === "planar") {
    const depth = face.inverseDepth[0] * point[0] + face.inverseDepth[1] * point[1] + face.inverseDepth[2];
    if (!Number.isFinite(depth)) fail("逆深度求值非有限", "invalid-depth", face.id);
    consume(budget);
    return depth;
  }
  for (const triangle of face.triangles) {
    if (pointTriangle(point, face.vertices, triangle.indices, budget) !== "outside") {
      const depth = triangle.inverseDepth[0] * point[0] + triangle.inverseDepth[1] * point[1] + triangle.inverseDepth[2];
      if (!Number.isFinite(depth) || depth <= 0) fail("三角域逆深度求值无效", "invalid-depth", face.id);
      return depth;
    }
  }
  fail("mesh点不在实际面域，不能求逆深度", "point-outside", face.id);
}
