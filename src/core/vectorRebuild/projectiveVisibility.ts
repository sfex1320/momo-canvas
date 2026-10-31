import { PROJECTIVE_WORK_MAXIMUM } from "./projectiveWork";
import {
  buildProjectiveFaceScene,
  pointInProjectiveFace,
  type Aabb,
  type InverseDepthPlane,
  type PlanarRegion,
  type ProjectiveFace,
  type ProjectiveFaceScene,
  type ProjectiveFaceSceneInput,
  type ProjectiveMeshFace,
  type ProjectivePlanarFace,
} from "./projectiveFaces";
import type { Cubic, Point, WorkBudget } from "./projectiveProjection";

export type OcclusionPolicy = "opaque-hidden-line" | "non-occluding";
export type VisibilityFillRule = "nonzero" | "evenodd";
export type VisibilityLinecap = "butt" | "round" | "square";
export type VisibilityLinejoin = "miter" | "round" | "bevel";
export interface ProjectiveVisibilityStyle {
  stroke: string;
  strokeWidthPx: number;
  linecap: VisibilityLinecap;
  linejoin: VisibilityLinejoin;
  miterLimit?: number;
  fill: string;
  fillRule: VisibilityFillRule;
  opacity: number;
}
export interface ProjectiveVisibilitySubpathInput { curves: Cubic[]; closed: boolean }
export interface ProjectiveVisibilityPathInput {
  id: string;
  designEdgeId: string;
  supportDepth: InverseDepthPlane;
  incidentFaceIDs: string[];
  subpaths: ProjectiveVisibilitySubpathInput[];
  approximationErrorPx?: number;
  style: ProjectiveVisibilityStyle;
}
export interface FaceOcclusionDeclaration { faceId: string; policy: OcclusionPolicy }
export interface ProjectiveVisibilityInput {
  scene: ProjectiveFaceSceneInput;
  viewBox: [number, number, number, number];
  paths: ProjectiveVisibilityPathInput[];
  occlusionPolicies: FaceOcclusionDeclaration[];
}
export interface ProjectiveVisibilityUnresolved {
  code: "scene-unresolved" | "ambiguous-coplanar" | "self-occlusion-uncertified";
  reason: string;
  faceId?: string;
  pathId?: string;
  triangleIndex?: number;
}
export interface ProjectiveClipInfo {
  id: string;
  pathId: string;
  occluderFaceId: string;
  occluderTriangleIndex?: number;
  supportDepth: InverseDepthPlane;
  inverseDepth: InverseDepthPlane;
  outsideFaceD: string;
  halfPlaneD: string;
  /** mesh各三角的诊断信息；实际只使用一次联合clip，不能逐三角重绘。 */
  meshDomains?: { triangleIndex: number; inverseDepth: InverseDepthPlane; occludedD: string }[];
}
export interface ProjectiveEditablePath {
  id: string;
  designEdgeId: string;
  d: string;
  supportDepth: InverseDepthPlane;
  incidentFaceIDs: string[];
  style: ProjectiveVisibilityStyle;
  approximationErrorPx: number;
  clipPathIds: string[];
  selection: {
    mode: "whole-clipped-path-only";
    localHitTesting: false;
    localRecompute: false;
    reason: string;
  };
}
export interface ProjectiveVisibilityReport {
  quality: "NEEDS_REVIEW";
  workUsed: number;
  budgetRemaining: number;
  actualShapeCount: number;
  maxClipDepth: number;
  maxSvgDepth: number;
  sourcePixelStroke: true;
  physicalMasterStrokeProjection: false;
  strokePlaneExtrapolation: "declared-branch-convention";
}
export interface ProjectiveVisibilityResult {
  svg: string;
  paths: ProjectiveEditablePath[];
  clipPaths: ProjectiveClipInfo[];
  unresolved: ProjectiveVisibilityUnresolved[];
  report: ProjectiveVisibilityReport;
  renderingContract: {
    barePathRedrawAllowed: false;
    frozenClipChainRequired: true;
    exportAndPreviewUseSameSvg: true;
    selection: "whole-clipped-path-only";
  };
}

/** 诊断直线中心线在实际SVG clip链中的长度比例；不裁写d，不改变描边/遮挡门。
 * SVG来自本模块的M/L/Z多边形输出；按所有边界交点分段，累计被clip链排除的区间。
 * 量的是源像素中心线弦长，不是带宽描边面积，也不含栅格抗锯齿。
 */
export function projectiveLineClipReport(svg:string,pathIndex:number,endpoints:[Point,Point],visit:()=>void):{clipApplied:boolean;clipCount:number;clippedFraction:number;clippingBasis:string}{
  visit();const marker=`<path id="design-${pathIndex}" `,position=svg.indexOf(marker);if(position<0)fail("轮廓线实际SVG路径缺失","invalid-line-clip-report");
  const ids:string[]=[];let cursor=position;
  while(cursor>0){visit();const start=svg.lastIndexOf("<g ",cursor-1);if(start<0)break;const match=/^<g clip-path="url\(#([^"()]+)\)">$/.exec(svg.slice(start,cursor));if(!match)break;ids.push(match[1]);cursor=start;}
  const clippingBasis="source-pixel-centerline-length; SVG polygon clip-chain intersection; d retained; stroke area/antialias excluded";
  if(!ids.length)return{clipApplied:false,clipCount:0,clippedFraction:0,clippingBasis};
  const [a,b]=endpoints,dx=b[0]-a[0],dy=b[1]-a[1],length2=dx*dx+dy*dy,events=[0,1],masks:Point[][][][]=[];
  if(!Number.isFinite(length2)||length2<=0)fail("轮廓裁剪诊断需要有限非零直线","invalid-line-clip-report");
  for(const id of ids){
    visit();const start=svg.indexOf(`<clipPath id="${id}" clipPathUnits="userSpaceOnUse">`),end=svg.indexOf("</clipPath>",start);if(start<0||end<0)fail("轮廓clip链定义缺失","invalid-line-clip-report");const shapes:Point[][][]=[];
    for(const shape of svg.slice(start,end).matchAll(/<path d="([^"]*)"(?: clip-rule="evenodd")?\/>/g)){
      visit();const rings:Point[][]=[];
      for(const ring of shape[1].matchAll(/M ([^M]*?) Z/g)){
        visit();const points:Point[]=[];for(const item of ring[1].split(" L ")){visit();const xy=item.trim().split(/\s+/).map(Number);if(xy.length!==2||!xy.every(Number.isFinite))fail("轮廓clip多边形坐标无效","invalid-line-clip-report");points.push(xy as Point);}
        if(points.length<3)fail("轮廓clip多边形退化","invalid-line-clip-report");rings.push(points);
        for(let i=0;i<points.length;i++){
          visit();const p=points[i],q=points[(i+1)%points.length],ex=q[0]-p[0],ey=q[1]-p[1],den=dx*ey-dy*ex,px=p[0]-a[0],py=p[1]-a[1];
          if(den!==0){const t=(px*ey-py*ex)/den,u=(px*dy-py*dx)/den;if(t>0&&t<1&&u>=0&&u<=1)events.push(t);}
          else if(px*dy-py*dx===0){for(const v of [p,q]){visit();const t=((v[0]-a[0])*dx+(v[1]-a[1])*dy)/length2;if(t>0&&t<1)events.push(t);}}
        }
      }
      if(shape[1].trim()&&!rings.length)fail("轮廓clip须为产品生成的直边多边形","invalid-line-clip-report");shapes.push(rings);
    }
    if(!shapes.length)fail("轮廓clip定义无路径","invalid-line-clip-report");masks.push(shapes);
  }
  const inside=(p:Point,rings:Point[][])=>{let odd=false;for(const ring of rings)for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    visit();const a=ring[i],b=ring[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])odd=!odd;
  }return odd;};
  events.sort((x,y)=>(visit(),x-y));let clippedFraction=0;
  for(let i=1;i<events.length;i++){
    visit();const lo=events[i-1],hi=events[i];if(lo===hi)continue;const t=(lo+hi)/2,p:Point=[a[0]+t*dx,a[1]+t*dy];
    if(masks.some(shapes=>(visit(),!shapes.some(rings=>(visit(),inside(p,rings))))))clippedFraction+=hi-lo;
  }
  return{clipApplied:true,clipCount:ids.length,clippedFraction:Math.max(0,Math.min(1,clippedFraction)),clippingBasis};
}

export class ProjectiveVisibilityError extends Error {
  constructor(message: string, readonly code: string, readonly pathId?: string, readonly faceId?: string) {
    super(`${pathId ? `${pathId}: ` : ""}${faceId ? `${faceId}: ` : ""}${message}`);
    this.name = "ProjectiveVisibilityError";
  }
}

const MAX_WORK = PROJECTIVE_WORK_MAXIMUM;
const MAX_SHAPES = 5000;
const MAX_DEPTH = 256;
const MAX_COORDINATE = 10000000;
const MAX_NESTED = 100000;
const MAX_STRING = 512;
const COPLANAR_TOLERANCE = 1e-10;

interface PreparedPath extends ProjectiveVisibilityPathInput {
  approximationErrorPx: number;
  bounds: Aabb;
  d: string;
}
interface MutableClip extends ProjectiveClipInfo { shapeCount: number }
interface MutableEditable extends ProjectiveEditablePath { bounds: Aabb }

function fail(message: string, code: string, pathId?: string, faceId?: string): never {
  throw new ProjectiveVisibilityError(message, code, pathId, faceId);
}
function abortError(): Error {
  const error = new Error("操作已取消");
  error.name = "AbortError";
  return error;
}
function checkAbort(signal?: AbortSignal): void { if (signal?.aborted) throw abortError(); }
function checkBudget(budget: WorkBudget): void {
  if (!Number.isInteger(budget.remaining) || budget.remaining < 0 || budget.remaining > MAX_WORK) {
    fail(`工作预算remaining必须是0..${MAX_WORK}的整数`, "invalid-budget");
  }
}
function consume(budget: WorkBudget, signal?: AbortSignal, amount = 1): void {
  checkAbort(signal);
  if (!Number.isInteger(amount) || amount < 1 || budget.remaining < amount) {
    fail("工作预算已耗尽，不能丢弃遮挡、描边或序列化步骤", "budget-exhausted");
  }
  budget.remaining -= amount;
}
async function yieldEvent(signal?: AbortSignal): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  checkAbort(signal);
}
function validString(value: unknown, label: string): asserts value is string {
  if (typeof value !== "string" || value.length > MAX_STRING || value.trim().length === 0) {
    fail(`${label}必须是非空且不超过${MAX_STRING}字符的字符串`, "invalid-string");
  }
}
function validPaint(value: unknown, label: string): asserts value is string {
  if (typeof value !== "string" || value.length < 1 || value.length > 128 ||
      !/^[a-zA-Z0-9#(),.%\s-]+$/.test(value) || /url\s*\(/i.test(value)) {
    fail(`${label}颜色/paint必须是有界本地CSS颜色，不接受引用或注入`, "invalid-paint");
  }
}
function knownKeys(value: object, allowed: string[], budget: WorkBudget): void {
  const permitted = new Set(allowed);
  for (const key in value) {
    consume(budget);
    if (Object.prototype.hasOwnProperty.call(value, key) && !permitted.has(key)) fail(`未声明schema字段${key}，拒绝复制`, "unknown-field");
  }
}
function exactTuple(value: unknown, length: number, label: string, budget: WorkBudget): void {
  consume(budget);
  if (!Array.isArray(value) || value.length !== length) fail(`${label}必须是精确${length}项tuple`, "invalid-tuple");
}
function numberTuple(value: unknown, length: number, label: string, budget: WorkBudget): void {
  exactTuple(value, length, label, budget);
  for (const item of value as number[]) {
    consume(budget);
    if (typeof item !== "number" || !Number.isFinite(item)) fail(`${label}必须为有限数`, "invalid-number");
  }
}
function validCoordinate(value: number): void {
  if (!Number.isFinite(value) || Math.abs(value) > MAX_COORDINATE) fail(`几何坐标必须有限且绝对值不超过${MAX_COORDINATE}`, "invalid-coordinate");
}
function aggregate(length: number, current: number, budget: WorkBudget): number {
  consume(budget);
  if (!Number.isInteger(length) || length < 0 || length > MAX_NESTED || current + length > MAX_NESTED) {
    fail("嵌套容器或全局总量超过上限", "nested-limit");
  }
  return current + length;
}
function evaluate(plane: InverseDepthPlane, point: Point): number {
  return plane[0] * point[0] + plane[1] * point[1] + plane[2];
}
function nearZeroDelta(value: number, left: number, right: number): boolean {
  return Math.abs(value) <= COPLANAR_TOLERANCE * Math.max(1, Math.abs(left), Math.abs(right));
}
function rectPoints(bounds: Aabb): Point[] {
  return [[bounds.minX, bounds.minY], [bounds.maxX, bounds.minY], [bounds.maxX, bounds.maxY], [bounds.minX, bounds.maxY]];
}
function pointInBounds(point: Point, bounds: Aabb): boolean {
  return point[0] >= bounds.minX && point[0] <= bounds.maxX && point[1] >= bounds.minY && point[1] <= bounds.maxY;
}
function orient(a: Point, b: Point, c: Point): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}
function onSegment(point: Point, a: Point, b: Point): boolean {
  return orient(a, b, point) === 0 && point[0] >= Math.min(a[0], b[0]) && point[0] <= Math.max(a[0], b[0]) &&
    point[1] >= Math.min(a[1], b[1]) && point[1] <= Math.max(a[1], b[1]);
}
function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const abC = orient(a, b, c), abD = orient(a, b, d), cdA = orient(c, d, a), cdB = orient(c, d, b);
  if (((abC > 0 && abD < 0) || (abC < 0 && abD > 0)) && ((cdA > 0 && cdB < 0) || (cdA < 0 && cdB > 0))) return true;
  return (abC === 0 && onSegment(c, a, b)) || (abD === 0 && onSegment(d, a, b)) ||
    (cdA === 0 && onSegment(a, c, d)) || (cdB === 0 && onSegment(b, c, d));
}
async function rectangleCertifiedInsideFace(
  face: ProjectivePlanarFace,
  bounds: Aabb,
  budget: WorkBudget,
  signal?: AbortSignal,
): Promise<boolean> {
  const corners = rectPoints(bounds);
  for (const corner of corners) {
    consume(budget, signal);
    if (await pointInProjectiveFace(face, corner, budget, signal) === "outside") return false;
  }
  const edges = corners.map((point, index) => { consume(budget, signal); return [point, corners[(index + 1) % 4]] as [Point, Point]; });
  for (const region of face.regions) {
    consume(budget, signal);
    for (let ringIndex = -1; ringIndex < region.holes.length; ringIndex++) {
      consume(budget, signal);
      const ring = ringIndex < 0 ? region.outer : region.holes[ringIndex];
      for (const vertex of ring) {
        consume(budget, signal);
        if (pointInBounds(vertex, bounds)) return false;
      }
      for (let index = 0; index < ring.length; index++) {
        const a = ring[index], b = ring[(index + 1) % ring.length];
        for (const [c, d] of edges) {
          consume(budget, signal);
          if (segmentsIntersect(a, b, c, d)) return false;
        }
        await yieldEvent(signal);
      }
    }
  }
  return true;
}
function fmt(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) > MAX_COORDINATE) fail("SVG数值非有限或超过1e7", "invalid-svg-number");
  if (Object.is(value, -0)) return "0";
  return String(value);
}
function ringD(ring: Point[], budget: WorkBudget): string {
  const points: string[] = [];
  for (const point of ring) { consume(budget); points.push(`${fmt(point[0])} ${fmt(point[1])}`); }
  consume(budget);
  return `M ${points.join(" L ")} Z`;
}
function rectD(bounds: Aabb, budget: WorkBudget): string { return ringD(rectPoints(bounds), budget); }
export function projectivePathData(subpaths: ProjectiveVisibilitySubpathInput[], budget: WorkBudget): string {
  const chunks: string[] = [];
  for (const subpath of subpaths) {
    consume(budget);
    chunks.push(`M ${fmt(subpath.curves[0][0][0])} ${fmt(subpath.curves[0][0][1])}`);
    for (const curve of subpath.curves) {
      consume(budget);
      chunks.push(`C ${fmt(curve[1][0])} ${fmt(curve[1][1])} ${fmt(curve[2][0])} ${fmt(curve[2][1])} ${fmt(curve[3][0])} ${fmt(curve[3][1])}`);
    }
    if (subpath.closed) chunks.push("Z");
  }
  return chunks.join(" ");
}
function clipHalfPlane(bounds: Aabb, delta: InverseDepthPlane, budget: WorkBudget): Point[] {
  const input = rectPoints(bounds);
  const output: Point[] = [];
  const values = input.map((point) => evaluate(delta, point));
  for (let index = 0; index < 4; index++) {
    consume(budget);
    const next = (index + 1) % 4;
    const a = input[index], b = input[next], da = values[index], db = values[next];
    if (da <= 0) output.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0) || (da === 0 && db !== 0) || (db === 0 && da !== 0)) {
      if ((da <= 0 && db <= 0) || (da >= 0 && db >= 0)) continue;
      const t = da / (da - db);
      const point: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      validCoordinate(point[0]); validCoordinate(point[1]);
      if (!output.length || output[output.length - 1][0] !== point[0] || output[output.length - 1][1] !== point[1]) output.push(point);
    }
  }
  return output;
}
function preflight(input: ProjectiveVisibilityInput, budget: WorkBudget): void {
  if (!input || typeof input !== "object") fail("可见性输入无效", "invalid-input");
  knownKeys(input, ["scene", "viewBox", "paths", "occlusionPolicies"], budget);
  numberTuple(input.viewBox, 4, "viewBox", budget);
  for (const value of input.viewBox) validCoordinate(value);
  if (input.viewBox[2] <= 0 || input.viewBox[3] <= 0) fail("viewBox宽高必须为正", "invalid-viewbox");
  validCoordinate(input.viewBox[0] + input.viewBox[2]); validCoordinate(input.viewBox[1] + input.viewBox[3]);
  if (!Array.isArray(input.paths) || input.paths.length > MAX_SHAPES) fail("paths数量超过上限", "invalid-path-count");
  if (!Array.isArray(input.occlusionPolicies) || input.occlusionPolicies.length > MAX_SHAPES) fail("必须显式声明有界每面occlusionPolicy", "invalid-occlusion-policy");
  consume(budget, undefined, Math.max(1, input.occlusionPolicies.length));
  const declarations = new Set<string>();
  for (const declaration of input.occlusionPolicies) {
    if (!declaration || typeof declaration !== "object") fail("occlusionPolicy声明无效", "invalid-occlusion-policy");
    knownKeys(declaration, ["faceId", "policy"], budget);
    validString(declaration.faceId, "occlusion.faceId");
    if (declaration.policy !== "opaque-hidden-line" && declaration.policy !== "non-occluding") {
      fail("透明/半透明/纯线框或未知策略不作为opaque遮挡", "invalid-occlusion-policy", undefined, declaration.faceId);
    }
    if (declarations.has(declaration.faceId)) fail("occlusionPolicy重复", "duplicate-occlusion-policy", undefined, declaration.faceId);
    declarations.add(declaration.faceId);
  }
  let totalCurves = 0, totalSubpaths = 0;
  const pathIds = new Set<string>();
  for (const path of input.paths) {
    if (!path || typeof path !== "object") fail("path输入无效", "invalid-path");
    knownKeys(path, ["id", "designEdgeId", "supportDepth", "incidentFaceIDs", "subpaths", "approximationErrorPx", "style"], budget);
    validString(path.id, "path.id"); validString(path.designEdgeId, "path.designEdgeId");
    if (pathIds.has(path.id)) fail("path.id重复", "duplicate-path-id", path.id);
    pathIds.add(path.id);
    numberTuple(path.supportDepth, 3, "supportDepth", budget);
    if (!Array.isArray(path.incidentFaceIDs) || path.incidentFaceIDs.length > MAX_SHAPES) fail("incidentFaceIDs无效", "invalid-incident", path.id);
    const incidents = new Set<string>();
    for (const faceId of path.incidentFaceIDs) {
      consume(budget); validString(faceId, "incidentFaceId");
      if (incidents.has(faceId)) fail("incidentFaceIDs重复", "invalid-incident", path.id, faceId);
      incidents.add(faceId);
    }
    if (path.approximationErrorPx !== undefined && (!Number.isFinite(path.approximationErrorPx) || path.approximationErrorPx < 0 || path.approximationErrorPx > 1)) {
      fail("approximationErrorPx必须位于[0,1]源像素", "invalid-approximation", path.id);
    }
    if (!path.style || typeof path.style !== "object") fail("style无效", "invalid-style", path.id);
    knownKeys(path.style, ["stroke", "strokeWidthPx", "linecap", "linejoin", "miterLimit", "fill", "fillRule", "opacity"], budget);
    validPaint(path.style.stroke, "stroke"); validPaint(path.style.fill, "fill");
    if (!Number.isFinite(path.style.strokeWidthPx) || path.style.strokeWidthPx < 0 || path.style.strokeWidthPx > 100000) {
      fail("strokeWidthPx必须是有界非负screen-source-pixel线宽", "invalid-stroke", path.id);
    }
    if (!["butt", "round", "square"].includes(path.style.linecap) || !["miter", "round", "bevel"].includes(path.style.linejoin) ||
        !["nonzero", "evenodd"].includes(path.style.fillRule) || !Number.isFinite(path.style.opacity) || path.style.opacity < 0 || path.style.opacity > 1) {
      fail("linecap/linejoin/fillRule/opacity样式无效", "invalid-style", path.id);
    }
    if (path.style.linejoin === "miter" && (!Number.isFinite(path.style.miterLimit) || (path.style.miterLimit ?? 0) < 1 || (path.style.miterLimit ?? 0) > 64)) {
      fail("miter join必须显式提供1..64的有界miterLimit", "invalid-miter", path.id);
    }
    if (path.style.miterLimit !== undefined && (!Number.isFinite(path.style.miterLimit) || path.style.miterLimit < 1 || path.style.miterLimit > 64)) {
      fail("miterLimit必须位于1..64", "invalid-miter", path.id);
    }
    if (!Array.isArray(path.subpaths) || path.subpaths.length < 1) fail("path至少一个显式subpath", "invalid-path", path.id);
    totalSubpaths = aggregate(path.subpaths.length, totalSubpaths, budget);
    for (const subpath of path.subpaths) {
      if (!subpath || typeof subpath !== "object") fail("subpath无效", "invalid-path", path.id);
      knownKeys(subpath, ["curves", "closed"], budget);
      if (typeof subpath.closed !== "boolean" || !Array.isArray(subpath.curves) || subpath.curves.length < 1) fail("subpath.curves/closed无效", "invalid-path", path.id);
      totalCurves = aggregate(subpath.curves.length, totalCurves, budget);
      let endpoint: Point | undefined;
      for (const curve of subpath.curves) {
        exactTuple(curve, 4, "普通cubic Bezier", budget);
        for (const point of curve) {
          numberTuple(point, 2, "cubic控制点", budget);
          validCoordinate(point[0]); validCoordinate(point[1]);
          const depth = evaluate(path.supportDepth, point);
          if (!Number.isFinite(depth) || depth <= 0) fail("supportDepth在全部cubic控制点必须严格正", "nonpositive-support-depth", path.id);
        }
        if (endpoint && (endpoint[0] !== curve[0][0] || endpoint[1] !== curve[0][1])) fail("普通cubic子路径C0连接不一致，拒绝改写原路径", "curve-discontinuity", path.id);
        endpoint = curve[3];
      }
      if (subpath.closed && endpoint && (endpoint[0] !== subpath.curves[0][0][0] || endpoint[1] !== subpath.curves[0][0][1])) {
        fail("closed子路径末点必须精确回到首点", "curve-discontinuity", path.id);
      }
    }
  }
}
function snapshot(input: ProjectiveVisibilityInput, budget: WorkBudget): PreparedPath[] {
  const result: PreparedPath[] = [];
  for (const path of input.paths) {
    consume(budget);
    const subpaths = path.subpaths.map((subpath) => {
      consume(budget);
      return { closed: subpath.closed, curves: subpath.curves.map((curve) => {
        consume(budget);
        return curve.map((point) => { consume(budget); return [point[0], point[1]] as Point; }) as Cubic;
      }) };
    });
    const style = copyStyle(path.style, budget);
    const expansion = path.approximationErrorPx ?? 0;
    const joinExpansion = path.style.linejoin === "miter" ? path.style.miterLimit! : 1;
    // 方帽沿切向和法向各伸半宽；旋转后轴向界需sqrt(2)半宽，实际遮挡面不扩张。
    const capExpansion = path.style.linecap === "square" ? Math.SQRT2 : 1;
    const strokeExpansion = path.style.strokeWidthPx * Math.max(1, capExpansion, joinExpansion) / 2;
    let bounds: Aabb = { minX: Number.POSITIVE_INFINITY, minY: Number.POSITIVE_INFINITY, maxX: Number.NEGATIVE_INFINITY, maxY: Number.NEGATIVE_INFINITY };
    for (const subpath of subpaths) for (const curve of subpath.curves) for (const point of curve) {
      consume(budget);
      bounds.minX = Math.min(bounds.minX, point[0]); bounds.minY = Math.min(bounds.minY, point[1]);
      bounds.maxX = Math.max(bounds.maxX, point[0]); bounds.maxY = Math.max(bounds.maxY, point[1]);
    }
    const totalExpansion = expansion + strokeExpansion;
    bounds = { minX: bounds.minX - totalExpansion, minY: bounds.minY - totalExpansion,
      maxX: bounds.maxX + totalExpansion, maxY: bounds.maxY + totalExpansion };
    for (const value of [bounds.minX, bounds.minY, bounds.maxX, bounds.maxY]) validCoordinate(value);
    const incidentFaceIDs: string[] = [];
    for (const faceId of path.incidentFaceIDs) { consume(budget); incidentFaceIDs.push(faceId); }
    incidentFaceIDs.sort((a, b) => { consume(budget); return a < b ? -1 : a > b ? 1 : 0; });
    consume(budget, undefined, 3);
    result.push({ id: path.id, designEdgeId: path.designEdgeId, supportDepth: [...path.supportDepth],
      incidentFaceIDs, subpaths, approximationErrorPx: expansion, style, bounds, d: "" });
  }
  for (const path of result) path.d = projectivePathData(path.subpaths, budget);
  return result;
}
function copyStyle(style: ProjectiveVisibilityStyle, budget: WorkBudget): ProjectiveVisibilityStyle {
  const result = {} as ProjectiveVisibilityStyle;
  for (const key of Object.keys(style)) {
    consume(budget);
    (result as unknown as Record<string, unknown>)[key] = (style as unknown as Record<string, unknown>)[key];
  }
  return result;
}
function samePath(a: PreparedPath, b: PreparedPath, budget: WorkBudget): boolean {
  consume(budget);
  if (a.approximationErrorPx !== b.approximationErrorPx || a.subpaths.length !== b.subpaths.length || a.incidentFaceIDs.length !== b.incidentFaceIDs.length) return false;
  for (const key of ["stroke", "strokeWidthPx", "linecap", "linejoin", "miterLimit", "fill", "fillRule", "opacity"] as const) {
    consume(budget); if (a.style[key] !== b.style[key]) return false;
  }
  for (let index = 0; index < 3; index++) { consume(budget); if (a.supportDepth[index] !== b.supportDepth[index]) return false; }
  for (let index = 0; index < a.incidentFaceIDs.length; index++) {
    consume(budget); if (a.incidentFaceIDs[index] !== b.incidentFaceIDs[index]) return false;
  }
  for (let index = 0; index < a.subpaths.length; index++) {
    consume(budget);
    const left = a.subpaths[index], right = b.subpaths[index];
    if (left.closed !== right.closed || left.curves.length !== right.curves.length) return false;
    for (let curve = 0; curve < left.curves.length; curve++) for (let point = 0; point < 4; point++) {
      consume(budget);
      if (left.curves[curve][point][0] !== right.curves[curve][point][0] || left.curves[curve][point][1] !== right.curves[curve][point][1]) return false;
    }
  }
  return true;
}
function deduplicate(paths: PreparedPath[], budget: WorkBudget): PreparedPath[] {
  const byEdge = new Map<string, PreparedPath>();
  const result: PreparedPath[] = [];
  for (const path of paths) {
    consume(budget);
    const previous = byEdge.get(path.designEdgeId);
    if (previous) {
      if (!samePath(previous, path, budget)) fail("同一designEdge的几何/样式/支持关系冲突，拒绝去重", "design-edge-conflict", path.id);
      continue;
    }
    byEdge.set(path.designEdgeId, path); result.push(path);
  }
  return result;
}
function overlaps(a: Aabb, b: Aabb): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}
function queryFaces(scene: ProjectiveFaceScene, byId: Map<string, ProjectiveFace>, bounds: Aabb, budget: WorkBudget, signal?: AbortSignal): string[] {
  const result: string[] = [], stack = [scene.bvh];
  while (stack.length) {
    consume(budget, signal);
    const node = stack.pop()!;
    if (!overlaps(node.aabb, bounds)) continue;
    if (node.faceIds) for (const id of node.faceIds) {
      consume(budget, signal);
      const face = byId.get(id)!;
      if (overlaps(face.aabb, bounds)) result.push(id);
    }
    else if (node.left && node.right) stack.push(node.right, node.left);
  }
  return result;
}
function depthComparison(inverseDepth: InverseDepthPlane, supportDepth: InverseDepthPlane, bounds: Aabb, budget: WorkBudget): {
  delta: InverseDepthPlane; coplanar: boolean; anyCloser: boolean;
} {
  const delta: InverseDepthPlane = [inverseDepth[0] - supportDepth[0], inverseDepth[1] - supportDepth[1], inverseDepth[2] - supportDepth[2]];
  let maximum = 0, scale = 1, anyCloser = false;
  for (const point of rectPoints(bounds)) {
    consume(budget);
    const difference = evaluate(delta, point), left = evaluate(inverseDepth, point), right = evaluate(supportDepth, point);
    if (!Number.isFinite(difference) || !Number.isFinite(left) || !Number.isFinite(right)) fail("深度比较在裁剪全域必须有限", "invalid-depth-comparison");
    maximum = Math.max(maximum, Math.abs(difference)); scale = Math.max(scale, Math.abs(left), Math.abs(right));
    if (difference > 0) anyCloser = true;
  }
  return { delta, coplanar: maximum <= COPLANAR_TOLERANCE * scale, anyCloser };
}
function regionsD(regions: PlanarRegion[], budget: WorkBudget): string {
  const chunks: string[] = [];
  for (const region of regions) {
    consume(budget);
    chunks.push(ringD(region.outer, budget));
    for (const hole of region.holes) { consume(budget); chunks.push(ringD(hole, budget)); }
  }
  consume(budget);
  return chunks.join(" ");
}
function meshClip(
  face: ProjectiveMeshFace, path: PreparedPath, id: string, bounds: Aabb,
  unresolved: ProjectiveVisibilityUnresolved[], budget: WorkBudget, signal?: AbortSignal,
): MutableClip | undefined {
  const vertexDeltas: number[] = [];
  for (const vertex of face.vertices) { consume(budget, signal); vertexDeltas.push(vertex.invZ - evaluate(path.supportDepth, vertex.point)); }
  // 同一原始无向边只从同一方向计算一次交点，邻接三角使用完全相同的坐标。
  const intersections = new Map<string, Point>();
  const intersection = (from: number, to: number): Point => {
    consume(budget, signal);
    const low = Math.min(from, to), high = Math.max(from, to), key = `${low}:${high}`;
    const cached = intersections.get(key);
    if (cached) return cached;
    const a = face.vertices[low].point, b = face.vertices[high].point;
    const da = vertexDeltas[low], db = vertexDeltas[high], t = da / (da - db);
    const point: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    validCoordinate(point[0]); validCoordinate(point[1]); intersections.set(key, point);
    return point;
  };
  const meshDomains: NonNullable<ProjectiveClipInfo["meshDomains"]> = [];
  const pieces: string[] = [];
  for (let triangleIndex = 0; triangleIndex < face.triangles.length; triangleIndex++) {
    consume(budget, signal);
    const triangle = face.triangles[triangleIndex];
    const comparison = depthComparison(triangle.inverseDepth, path.supportDepth, bounds, budget);
    if (comparison.coplanar) {
      unresolved.push({ code: "ambiguous-coplanar", pathId: path.id, faceId: face.id, triangleIndex,
        reason: "全域近共面或数值无法判定，未声明共面重叠不按id排序" });
      continue;
    }
    const polygon: Point[] = [];
    for (let edge = 0; edge < 3; edge++) {
      consume(budget, signal);
      const from = triangle.indices[edge], to = triangle.indices[(edge + 1) % 3];
      const da = vertexDeltas[from], db = vertexDeltas[to];
      if (da >= 0) polygon.push(face.vertices[from].point);
      if ((da > 0 && db < 0) || (da < 0 && db > 0)) polygon.push(intersection(from, to));
    }
    let area = 0;
    for (let index = 1; index + 1 < polygon.length; index++) {
      consume(budget, signal);
      area += orient(polygon[0], polygon[index], polygon[index + 1]);
    }
    if (polygon.length < 3 || area === 0) continue;
    const occludedD = ringD(polygon, budget);
    pieces.push(occludedD);
    consume(budget, signal, 3);
    meshDomains.push({ triangleIndex, inverseDepth: [...triangle.inverseDepth], occludedD });
  }
  if (!pieces.length) return undefined;
  consume(budget, signal);
  consume(budget, signal, 6);
  // T2已保证三角内部不重叠；单path的evenodd一次求补(并W_i)，共享内部边不会反复抗锯齿。
  return { id, pathId: path.id, occluderFaceId: face.id, supportDepth: [...path.supportDepth],
    inverseDepth: [...meshDomains[0].inverseDepth], outsideFaceD: `${rectD(bounds, budget)} ${pieces.join(" ")}`,
    halfPlaneD: "", meshDomains, shapeCount: 1 };
}
async function freezeOutput(root: ProjectiveVisibilityResult, budget: WorkBudget, signal?: AbortSignal): Promise<ProjectiveVisibilityResult> {
  const seen = new WeakSet<object>();
  const stack = [root as object];
  let count = 0;
  while (stack.length) {
    const value = stack.pop()!;
    if (!value || typeof value !== "object" || seen.has(value)) continue;
    seen.add(value); consume(budget, signal);
    for (const key in value) {
      consume(budget, signal);
      const child: unknown = (value as Record<string, unknown>)[key];
      if (child && typeof child === "object") stack.push(child);
    }
    if (value !== root && value !== root.report) Object.freeze(value);
    if (++count % 128 === 0) await yieldEvent(signal);
  }
  root.report.workUsed = initialWorkUsed(root, budget);
  root.report.budgetRemaining = budget.remaining;
  Object.freeze(root.report);
  Object.freeze(root);
  return root;
}
function initialWorkUsed(root: ProjectiveVisibilityResult, budget: WorkBudget): number {
  return root.report.workUsed + root.report.budgetRemaining - budget.remaining;
}

export async function buildProjectiveVisibility(
  input: ProjectiveVisibilityInput,
  budget: WorkBudget = { remaining: MAX_WORK },
  signal?: AbortSignal,
): Promise<ProjectiveVisibilityResult> {
  checkAbort(signal); checkBudget(budget);
  const initialRemaining = budget.remaining;
  preflight(input, budget);
  const paths = deduplicate(snapshot(input, budget), budget);
  const viewBox: [number, number, number, number] = [...input.viewBox];
  consume(budget, signal, 4);
  const policies = new Map<string, OcclusionPolicy>();
  for (const declaration of input.occlusionPolicies) { consume(budget, signal); policies.set(declaration.faceId, declaration.policy); }
  // T2在其首次await前同步完成有界preflight与逐字段snapshot；此后绝不再读取input。
  const scene = await buildProjectiveFaceScene(input.scene, budget, signal);
  const byId = new Map<string, ProjectiveFace>();
  let opaqueCount = 0, maximumClipShapes = 0;
  if (policies.size !== scene.faces.length + scene.unresolved.length) fail("每个已知与unresolved面都必须恰好声明一次occlusionPolicy", "missing-occlusion-policy");
  for (const face of scene.faces) {
    consume(budget);
    byId.set(face.id, face);
    if (!policies.has(face.id)) fail("缺少面的occlusionPolicy", "missing-occlusion-policy", undefined, face.id);
    if (policies.get(face.id) !== "opaque-hidden-line") continue;
    opaqueCount++;
    maximumClipShapes += face.kind === "mesh" ? 1 : 2;
    if (face.boundaryErrorPx > 0) fail("opaque面的boundaryErrorPx>0时不能把AABB扩张冒充曲边裁切精度证书", "uncertified-occluder-boundary", undefined, face.id);
  }
  for (const path of paths) for (const faceId of path.incidentFaceIDs) {
    consume(budget);
    const face = byId.get(faceId);
    if (!face || face.kind !== "planar") fail("首版incident只允许已验证planar faceId，mesh incident明确拒绝", "invalid-incident", path.id, faceId);
  }
  consume(budget);
  if (paths.length * (1 + maximumClipShapes) > MAX_SHAPES) fail(`可能输出超过${MAX_SHAPES}实际形状，拒绝而非丢弃遮挡`, "shape-limit");
  if (paths.length > 0 && opaqueCount + 3 > MAX_DEPTH) fail(`可能svg/group/clip引用嵌套超过${MAX_DEPTH}，拒绝而非丢弃遮挡`, "clip-depth-limit");
  const unresolved: ProjectiveVisibilityUnresolved[] = [];
  for (const item of scene.unresolved) {
    consume(budget);
    if (!policies.has(item.faceId)) fail("缺少unresolved面的occlusionPolicy", "missing-occlusion-policy", undefined, item.faceId);
    unresolved.push({ code: "scene-unresolved", faceId: item.faceId, reason: `T2保留未决面：${item.reason}` });
  }
  const clips: MutableClip[] = [];
  const editable: MutableEditable[] = [];
  let actualShapeCount = paths.length, maxClipDepth = 0;
  let globalBounds: Aabb = { minX: viewBox[0], minY: viewBox[1], maxX: viewBox[0] + viewBox[2], maxY: viewBox[1] + viewBox[3] };
  for (const path of paths) {
    consume(budget);
    globalBounds = { minX: Math.min(globalBounds.minX, path.bounds.minX), minY: Math.min(globalBounds.minY, path.bounds.minY),
      maxX: Math.max(globalBounds.maxX, path.bounds.maxX), maxY: Math.max(globalBounds.maxY, path.bounds.maxY) };
  }
  await yieldEvent(signal);
  for (let pathIndex = 0; pathIndex < paths.length; pathIndex++) {
    const path = paths[pathIndex];
    const pathClipIds: string[] = [];
    const certifiedSelf = new Set<string>();
    for (const faceId of path.incidentFaceIDs) {
      consume(budget, signal);
      const face = byId.get(faceId)! as ProjectivePlanarFace;
      for (const subpath of path.subpaths) for (const curve of subpath.curves) for (const point of curve) {
        consume(budget, signal);
        const support = evaluate(path.supportDepth, point), actual = evaluate(face.inverseDepth, point);
        if (!nearZeroDelta(actual - support, actual, support)) fail("incident支持面与整条普通cubic四控制点线性深度不一致", "support-depth-mismatch", path.id, face.id);
      }
      for (const point of rectPoints(globalBounds)) {
        consume(budget, signal);
        const support = evaluate(path.supportDepth, point), actual = evaluate(face.inverseDepth, point);
        if (!nearZeroDelta(actual - support, actual, support)) fail("支持面与描边外推平面的线性深度不一致", "support-depth-mismatch", path.id, face.id);
      }
      if (await rectangleCertifiedInsideFace(face, path.bounds, budget, signal)) certifiedSelf.add(faceId);
      else unresolved.push({ code: "self-occlusion-uncertified", pathId: path.id, faceId,
        reason: "填充/描边扩张域无法完整认证在所属面内，不跳过自遮挡" });
    }
    const candidateIds = queryFaces(scene, byId, path.bounds, budget, signal);
    for (const faceId of candidateIds) {
      consume(budget, signal);
      if (policies.get(faceId) !== "opaque-hidden-line" || certifiedSelf.has(faceId)) continue;
      const face = byId.get(faceId)!;
      const id = `pv-${pathIndex}-${pathClipIds.length}`;
      let clip: MutableClip | undefined;
      if (face.kind === "mesh") clip = meshClip(face, path, id, globalBounds, unresolved, budget, signal);
      else {
        const comparison = depthComparison(face.inverseDepth, path.supportDepth, globalBounds, budget);
        if (comparison.coplanar) {
          unresolved.push({ code: "ambiguous-coplanar", pathId: path.id, faceId,
            reason: "全域近共面或数值无法判定，未声明共面重叠不按id排序" });
          continue;
        }
        if (!comparison.anyCloser) continue;
        const outsideFaceD = `${rectD(globalBounds, budget)} ${regionsD(face.regions, budget)}`;
        const halfPlane = clipHalfPlane(globalBounds, comparison.delta, budget);
        const halfPlaneD = halfPlane.length >= 3 ? ringD(halfPlane, budget) : "";
        consume(budget, signal, 6);
        clip = { id, pathId: path.id, occluderFaceId: faceId, supportDepth: [...path.supportDepth],
          inverseDepth: [...face.inverseDepth], outsideFaceD, halfPlaneD, shapeCount: 2 };
      }
      if (clip) {
        clips.push(clip);
        pathClipIds.push(id);
        actualShapeCount += clip.shapeCount;
        if (pathClipIds.length + 3 > MAX_DEPTH) fail(`实际svg/group/clip引用嵌套超过${MAX_DEPTH}`, "clip-depth-limit", path.id);
        if (actualShapeCount > MAX_SHAPES) fail(`实际输出超过${MAX_SHAPES}形状`, "shape-limit", path.id);
      }
      await yieldEvent(signal);
    }
    maxClipDepth = Math.max(maxClipDepth, pathClipIds.length);
    consume(budget, signal, 3);
    consume(budget, signal, Math.max(1, path.incidentFaceIDs.length));
    editable.push({ id: path.id, designEdgeId: path.designEdgeId, d: path.d, supportDepth: [...path.supportDepth],
      incidentFaceIDs: [...path.incidentFaceIDs], style: copyStyle(path.style, budget), approximationErrorPx: path.approximationErrorPx,
      clipPathIds: pathClipIds, bounds: path.bounds,
      selection: { mode: "whole-clipped-path-only", localHitTesting: false, localRecompute: false,
        reason: "裸path不含可见性；本路线禁用局部命中和局部重算，必须保持完整冻结clip链" } });
    if (pathIndex % 8 === 7) await yieldEvent(signal);
  }
  const defs = clips.map((clip) => {
    consume(budget, signal);
    return `<clipPath id="${clip.id}" clipPathUnits="userSpaceOnUse"><path d="${clip.outsideFaceD}" clip-rule="evenodd"/>${clip.meshDomains ? "" : `<path d="${clip.halfPlaneD}"/>`}</clipPath>`;
  }).join("");
  const body = editable.map((path, pathIndex) => {
    consume(budget, signal);
    const clipIds = path.clipPathIds;
    const openings: string[] = [], closings: string[] = [];
    for (const id of clipIds) { consume(budget, signal); openings.push(`<g clip-path="url(#${id})">`); closings.push("</g>"); }
    const open = openings.join(""), close = closings.join("");
    const style = path.style;
    const miter = style.linejoin === "miter" ? ` stroke-miterlimit="${fmt(style.miterLimit!)}"` : "";
    return `${open}<path id="design-${pathIndex}" d="${path.d}" fill="${style.fill}" fill-rule="${style.fillRule}" stroke="${style.stroke}" stroke-width="${fmt(style.strokeWidthPx)}" stroke-linecap="${style.linecap}" stroke-linejoin="${style.linejoin}"${miter} opacity="${fmt(style.opacity)}"/>${close}`;
  }).join("");
  consume(budget, signal);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox.map((value) => { consume(budget, signal); return fmt(value); }).join(" ")}"><defs>${defs}</defs>${body}</svg>`;
  if (svg.length > 64 * 1024 * 1024) fail("SVG超过64MiB序列化上限", "svg-size-limit");
  const publicClips: ProjectiveClipInfo[] = clips.map((value) => {
    for (const _key in value) consume(budget, signal);
    const { shapeCount: _shapeCount, ...clip } = value; return clip;
  });
  const publicPaths: ProjectiveEditablePath[] = editable.map((value) => {
    for (const _key in value) consume(budget, signal);
    const { bounds: _bounds, ...path } = value; return path;
  });
  const result: ProjectiveVisibilityResult = {
    svg, paths: publicPaths, clipPaths: publicClips, unresolved,
    report: { quality: "NEEDS_REVIEW", workUsed: initialRemaining - budget.remaining, budgetRemaining: budget.remaining,
      actualShapeCount, maxClipDepth, maxSvgDepth: Math.max(4, maxClipDepth ? maxClipDepth + 3 : 2),
      sourcePixelStroke: true, physicalMasterStrokeProjection: false, strokePlaneExtrapolation: "declared-branch-convention" },
    renderingContract: { barePathRedrawAllowed: false, frozenClipChainRequired: true,
      exportAndPreviewUseSameSvg: true, selection: "whole-clipped-path-only" },
  };
  return freezeOutput(result, budget, signal);
}
