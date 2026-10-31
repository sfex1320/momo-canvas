import {useSceneHandleSize} from './useSceneHandleSize';
import {transformSceneLayer,moveSceneCorner,reshapeSceneLayer} from '../../../core/sceneComposite/transform';
import {quadInverse} from '../../../core/sceneComposite/geometry';
import {scenePlaneAspect} from '../../../core/sceneComposite/surface';
import {insertContourPoint,removeContourPoint} from '../../../core/sceneComposite/contourEdit';
import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { SceneLayer, ScenePoint, SceneRegion, SceneStroke } from "../../../core/types";
import { layerMesh, samplePath } from "../../../core/sceneComposite/geometry";

type Tool = "move" | "transform" | "mask" | "occlude" | "restore" | "region";
type Props = {
  zoom?:number; layer?: SceneLayer; region?: SceneRegion; aspect: number; tool: Tool; sourceView?: boolean; holeIndex?: number | null;
  onLayer: (layer: SceneLayer, commit: boolean) => void;
  onRegion: (region: SceneRegion, commit: boolean) => void;
};
type Handle = { kind: "quad" | "path" | "mesh" | "polygon" | "region" | "regionHole" | "move" | "rotate" | "width" | "tangent"; index: number; sub?: number; side?: "left" | "right" | "in" | "out" };
const clamp = (n: number) => Math.max(-2, Math.min(3, n));
const point = (x: number, y: number): ScenePoint => [clamp(x), clamp(y)];
const pathD = (points: ScenePoint[], close = false) => `${points.map((p, i) => `${i ? "L" : "M"}${p[0] * 1000} ${p[1] * 1000}`).join(" ")}${close ? " Z" : ""}`;
const center = (p: ScenePoint[]) => point(p.reduce((a, v) => a + v[0], 0) / p.length, p.reduce((a, v) => a + v[1], 0) / p.length);
const add = (a: ScenePoint, b: ScenePoint): ScenePoint => point(a[0] + b[0], a[1] + b[1]);
const sub = (a: ScenePoint, b: ScenePoint): ScenePoint => point(a[0] - b[0], a[1] - b[1]);
const mid = (a: ScenePoint, b: ScenePoint) => point((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
function pathCurve(path: SceneLayer["path"]): string {
  if (!path.length) return "";
  return `M${path[0].p[0] * 1000} ${path[0].p[1] * 1000} ` + path.slice(1).map((v, i) => { const a = path[i]; return `C${(a.out ?? a.p)[0] * 1000} ${(a.out ?? a.p)[1] * 1000} ${(v.in ?? v.p)[0] * 1000} ${(v.in ?? v.p)[1] * 1000} ${v.p[0] * 1000} ${v.p[1] * 1000}`; }).join(" ");
}
function pathNormal(path: SceneLayer["path"], index: number, aspect: number): ScenePoint {
  const v = path[index], before = v.in ?? path[Math.max(0, index - 1)]?.p ?? v.p, after = v.out ?? path[Math.min(path.length - 1, index + 1)]?.p ?? v.p;
  const dx = after[0] - before[0], dy = (after[1] - before[1]) / aspect, n = Math.hypot(dx, dy) || 1;
  return [dy / n, -dx / n * aspect];
}
function widthPoint(path: SceneLayer["path"], index: number, side: "left" | "right", aspect: number): ScenePoint {
  const v = path[index], normal = pathNormal(path, index, aspect), sign = side === "left" ? 1 : -1, width = v[side];
  return point(v.p[0] + sign * normal[0] * width, v.p[1] + sign * normal[1] * width);
}

/** 所有拖动先更新 React 草稿；仅 pointerup 提交一次画布历史。 */
export function SceneGeometry({ zoom=1, layer, region, aspect, tool, sourceView, holeIndex, onLayer, onRegion }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const handleSize=useSceneHandleSize(svg,zoom);
  const gesture = useRef<{ handle: Handle; start: ScenePoint; zoom?:number; layer?: SceneLayer; region?: SceneRegion; stroke?: SceneStroke } | null>(null);
  const [hover] = useState<ScenePoint | null>(null);
  const toPoint = (e: { clientX: number; clientY: number }): ScenePoint => {
    const r = svg.current!.getBoundingClientRect();
    return point((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };
  const start = (e: ReactPointerEvent, handle: Handle) => {
    if (e.button!==0 || (!layer && handle.kind !== "region" && handle.kind !== "regionHole")) return;
    e.stopPropagation(); e.preventDefault();
    if(e.altKey&&region&&(handle.kind==='region'||handle.kind==='regionHole')){
      if(handle.kind==='region')onRegion({...region,polygon:removeContourPoint(region.polygon,handle.index)},true);
      else onRegion({...region,holes:region.holes.map((h,i)=>i===handle.sub?removeContourPoint(h,handle.index):h)},true);
      return;
    }
    svg.current?.setPointerCapture(e.pointerId);
    gesture.current = { handle, start: toPoint(e), layer, region };
  };
  const update = (e: ReactPointerEvent, commit = false) => {
    const g = gesture.current;
    if (!g) { return; }
    const p = toPoint(e), h = g.handle;
    if (g.stroke && layer) {
      const strokes = [...layer.strokes];
      strokes[strokes.length - 1] = { ...g.stroke, points: [...g.stroke.points, p] };
      g.stroke = strokes[strokes.length - 1];
      onLayer({ ...layer, strokes }, commit);
      return;
    }
    if ((h.kind === "region" || h.kind === "regionHole") && g.region) {
      if (h.kind === "region") {
        const polygon = [...g.region.polygon]; polygon[h.index] = p;
        onRegion({ ...g.region, polygon }, commit);
      } else {
        const holes = g.region.holes.map(v => [...v]); holes[h.sub ?? 0][h.index] = p;
        onRegion({ ...g.region, holes }, commit);
      }
      return;
    }
    if (!g.layer) return;
    let next = { ...g.layer };
    const plane=g.region?.id===g.layer.regionId?g.region?.quad:undefined;
    const toLocal=(v:ScenePoint)=>plane?quadInverse(plane)(v):v;
    // 绑定区域的对象先在平面自身坐标中移动和旋转，再投影回照片。
    if(h.kind==='move'||h.kind==='rotate'){
      const from=toLocal(g.start),to=toLocal(p),q=g.layer.quad.map(toLocal),c=center(q);
      try{
        if(h.kind==='move')next=transformSceneLayer(g.layer,g.region,aspect,{delta:[to[0]-from[0],to[1]-from[1]]});
        else if(h.kind==='rotate'){
          const ratio=plane?scenePlaneAspect(g.region!,aspect):aspect;
          const a=Math.atan2(to[1]-c[1],(to[0]-c[0])*ratio)-Math.atan2(from[1]-c[1],(from[0]-c[0])*ratio);
          next=transformSceneLayer(g.layer,g.region,aspect,{rotation:(g.layer.editRotation??0)+a*180/Math.PI});
        }
        onLayer(next,commit);
      }catch{/* 越过消失线的拖动保持最后一个有效位置。 */}
      return;
    }
    if (h.kind === "quad") {
      const q = [...g.layer.quad] as SceneLayer["quad"];
      try{
        if(h.sub==null)next=moveSceneCorner(g.layer,h.index,p);
        else {const a=h.index,b=(a+1)%4,d=sub(p,mid(q[a],q[b]));q[a]=add(q[a],d);q[b]=add(q[b],d);next=reshapeSceneLayer(g.layer,q);}
      }catch{return;}
    } else if (h.kind === "mesh" && g.layer.mesh) {
      const mesh = { ...g.layer.mesh, points: [...g.layer.mesh.points] }; mesh.points[h.index] = p; next.mesh = mesh;
    } else if (h.kind === "polygon") {
      const polygon = [...(g.layer.sourcePolygon ?? [])]; polygon[h.index] = p; next.sourcePolygon = polygon;
    } else if (h.kind === "path" || h.kind === "tangent" || h.kind === "width") {
      const path = g.layer.path.map(v => ({ ...v })); const v = path[h.index];
      if (h.kind === "path") {
        const d = sub(p, v.p); v.p = p; if (v.in) v.in = add(v.in, d); if (v.out) v.out = add(v.out, d);
      } else if (h.kind === "tangent") v[h.side as "in" | "out"] = p;
      else {
        const side = h.side as "left" | "right", normal = pathNormal(path, h.index, aspect), sign = side === "left" ? 1 : -1;
        v[side] = Math.max(.002, Math.min(1, sign * ((p[0] - v.p[0]) * normal[0] + (p[1] - v.p[1]) * normal[1] / (aspect * aspect))));
      }
      next.path = path;
    }
    onLayer(next, commit);
  };
  const downCanvas = (e: ReactPointerEvent) => {
    if (e.button!==0 || e.target !== svg.current || (!layer && tool !== "region")) return;
    const p = toPoint(e);
    if ((tool === "occlude" || tool === "restore") && layer) {
      const stroke: SceneStroke = { points: [p], radius: .02, erase: tool === "occlude" };
      gesture.current = { handle: { kind: "move", index: 0 }, start: p, layer, stroke };
      svg.current.setPointerCapture(e.pointerId);
      onLayer({ ...layer, strokes: [...layer.strokes, stroke] }, false);
    } else if (tool === "mask" && sourceView && layer) {
      onLayer({ ...layer, sourcePolygon: [...(layer.sourcePolygon ?? []), p] }, true);
    } else if (tool === "transform" && layer?.mode === "path") {
      const path = [...layer.path], prev = path[path.length - 1];
      path.push({ p, in: prev ? mid(prev.p, p) : p, out: p, left: .035, right: .035 });
      onLayer({ ...layer, path }, true);
    }
  };
  const end = (e: ReactPointerEvent) => { if (gesture.current) { update(e, true); gesture.current = null; svg.current?.releasePointerCapture(e.pointerId); } };
  const cancel=(e:ReactPointerEvent)=>{const g=gesture.current;gesture.current=null;if(g?.layer)onLayer(g.layer,false);if(g?.region)onRegion(g.region,false);if(svg.current?.hasPointerCapture(e.pointerId))svg.current.releasePointerCapture(e.pointerId);};
  const dot = (p: ScenePoint, h: Handle, title: string, cls = "") => <ellipse key={`${h.kind}-${h.index}-${h.sub}-${h.side}`} cx={p[0] * 1000} cy={p[1] * 1000} rx={handleSize.rx} ry={handleSize.ry} className={`sc-handle ${cls}`} onPointerDown={e => start(e, h)}><title>{title}</title></ellipse>;
  const mesh = layer?.mode === "mesh" ? layer.mesh ?? layerMesh(layer, aspect) : undefined;
  const pathSides = layer?.mode === "path" && layer.path.length >= 2 ? Array.from({ length: 49 }, (_, i) => samplePath(layer.path, i / 48, aspect)) : [];
  return <svg ref={svg} className="sc-geometry nodrag nowheel" style={{pointerEvents:tool==='region'||(tool==='transform'&&layer?.mode==='path')?'auto':undefined}} viewBox="0 0 1000 1000" preserveAspectRatio="none" onPointerDown={downCanvas} onPointerMove={e => update(e)} onPointerUp={end} onPointerCancel={cancel} onDoubleClick={e => {
    if(tool==='region'&&region){
      if((e.target as Element).closest('.sc-handle'))return;
      const p=toPoint(e);
      if(holeIndex!=null)onRegion({...region,holes:region.holes.map((h,i)=>i===holeIndex?insertContourPoint(h,p,aspect):h)},true);
      else onRegion({...region,polygon:insertContourPoint(region.polygon,p,aspect)},true);
      return;
    }
    if (tool!=='transform' || !layer || layer.mode !== "path" || e.target === svg.current) return;
    const p = toPoint(e), path = [...layer.path];
    const nearest = path.map((v, i) => ({ i, d: Math.hypot(v.p[0] - p[0], v.p[1] - p[1]) })).sort((a, b) => a.d - b.d)[0];
    if (nearest && nearest.d < .025 && path.length > 2) { path.splice(nearest.i, 1); onLayer({ ...layer, path }, true); }
  }}>
    {region&&layer?.regionId===region.id&&tool!=='region'&&<><path d={pathD(region.polygon,true)+region.holes.map(h=>pathD(h,true)).join(' ')} className="sc-surface-edge-under"/><path d={pathD(region.polygon,true)+region.holes.map(h=>pathD(h,true)).join(' ')} className="sc-surface-edge"/></>}
    {tool === 'move' && layer && <path d={pathD(layer.quad,true)} className="sc-object-move" onPointerDown={e=>start(e,{kind:'move',index:0})}/>}
    {tool === "region" && region && <><path d={pathD(region.polygon, true)} className="sc-region-path" />{region.polygon.map((p, i) => dot(p, { kind: "region", index: i }, `区域顶点 ${i + 1}`))}{region.holes.map((hole, j) => <g key={j}><path d={pathD(hole, true)} className="sc-hole-path" />{hole.map((p, i) => dot(p, { kind: "regionHole", index: i, sub: j }, `孔洞 ${j + 1} 顶点 ${i + 1}`))}</g>)}</>}
    {tool === "mask" && sourceView && layer && <><path d={pathD(layer.sourcePolygon ?? [], true)} className="sc-mask-path" />{layer.sourcePolygon?.map((p, i) => dot(p, { kind: "polygon", index: i }, `蒙版顶点 ${i + 1}`))}</>}
    {(tool === "occlude" || tool === "restore") && layer?.strokes.map((s, i) => <path key={i} d={pathD(s.points)} fill="none" stroke={s.erase ? "var(--accent)" : "var(--text-1)"} strokeWidth={s.radius * 2000} strokeOpacity=".32" />)}
    {tool === "transform" && layer?.mode === "free" && <><path d={pathD(layer.quad, true)} className="sc-outline" />{layer.quad.map((p, i) => dot(p, { kind: "quad", index: i }, `自由角 ${i + 1}`))}</>}
    {tool === "transform" && layer?.mode === "plane" && <><path d={pathD(layer.quad, true)} className="sc-outline" /><path d={pathD([layer.quad[0], layer.quad[2]]) + pathD([layer.quad[1], layer.quad[3]])} className="sc-guide" />{layer.quad.map((p, i) => dot(p, { kind: "quad", index: i }, `透视角 ${i + 1}`))}{layer.quad.map((p, i) => dot(mid(p, layer.quad[(i + 1) % 4]), { kind: "quad", index: i, sub: 1 }, `边 ${i + 1}`))}</>}
    {tool==='transform'&&layer&&<>{tool==='transform'&&dot(center(layer.quad),{kind:'move',index:1},layer.regionId?'在区域内移动':'移动素材','sc-move')}{layer.quad.map((p,i)=>dot([p[0]+(i===0||i===3?-1:1)*handleSize.rx*3/1000,p[1]+(i<2?-1:1)*handleSize.ry*3/1000],{kind:'rotate',index:i+1},`角 ${i+1} 外侧旋转`,'sc-rotate'))}</>}
    {tool === "transform" && layer?.mode === "path" && <><path d={pathCurve(layer.path)} className="sc-outline" fill="none" /><path d={pathD(pathSides.map(v => v.left))} className="sc-guide" /><path d={pathD(pathSides.map(v => v.right))} className="sc-guide" />{layer.path.map((v, i) => <g key={i}><path d={pathD([v.in ?? v.p, v.p, v.out ?? v.p])} className="sc-guide" /><path d={pathD([widthPoint(layer.path, i, "left", aspect), v.p, widthPoint(layer.path, i, "right", aspect)])} className="sc-guide" />{v.in && dot(v.in, { kind: "tangent", index: i, side: "in" }, `点 ${i + 1} 入切线`)}{v.out && dot(v.out, { kind: "tangent", index: i, side: "out" }, `点 ${i + 1} 出切线`)}{dot(v.p, { kind: "path", index: i }, `路径点 ${i + 1}，双击删除`)}{dot(widthPoint(layer.path, i, "left", aspect), { kind: "width", index: i, side: "left" }, `点 ${i + 1} 左宽`)}{dot(widthPoint(layer.path, i, "right", aspect), { kind: "width", index: i, side: "right" }, `点 ${i + 1} 右宽`)}</g>)}</>}
    {tool === "transform" && mesh && <><g className="sc-guide">{Array.from({ length: mesh.rows }, (_, r) => <path key={`r${r}`} d={pathD(mesh.points.slice(r * mesh.cols, (r + 1) * mesh.cols))} />)}{Array.from({ length: mesh.cols }, (_, c) => <path key={`c${c}`} d={pathD(Array.from({ length: mesh.rows }, (_, r) => mesh.points[r * mesh.cols + c]))} />)}</g>{mesh.points.map((p, i) => dot(p, { kind: "mesh", index: i }, `网格点 ${i + 1}`))}</>}
    {hover && (tool === "mask" || tool === "region") && <circle cx={hover[0] * 1000} cy={hover[1] * 1000} r={3} fill="var(--accent)" pointerEvents="none" />}
  </svg>;
}
