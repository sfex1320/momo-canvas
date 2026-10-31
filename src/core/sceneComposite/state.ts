import {imageFingerprint} from './fingerprint.ts';
import type { SceneCompositeData, SceneInput, SceneLayer, ScenePoint, SceneQuad, SceneRegion } from "../types";
import { backgroundSourceKey, hasCurrentFusion } from './background.ts';
import { protectSceneArtwork } from './surface.ts';

const uid = () => globalThis.crypto?.randomUUID?.() ?? `scene-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const point = (p: unknown): p is ScenePoint => Array.isArray(p) && p.length === 2 && p.every(v => typeof v === "number" && Number.isFinite(v));
const area = (p: ScenePoint[]) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
export function validSceneQuad(q: unknown, min = 0, max = 1): q is SceneQuad {
  if (!Array.isArray(q) || q.length !== 4 || !q.every(point)) return false;
  const cross = (a: ScenePoint, b: ScenePoint, c: ScenePoint) => (b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]);
  const turns = q.map((p, i) => cross(p, q[(i+1)%4], q[(i+2)%4]));
  return Math.abs(area(q)) > 1e-7 && turns.every(v => v > 1e-7) && q.every(p => p.every(v => v >= min && v <= max));
}

export function createSceneLayer(source: SceneInput, sourceAspect = 1, backgroundAspect = 1): SceneLayer {
  const ratio = Number.isFinite(sourceAspect / backgroundAspect) && sourceAspect > 0 && backgroundAspect > 0 ? sourceAspect / backgroundAspect : 1;
  const w = Math.min(0.5, 0.5 * ratio), h = Math.min(0.5, 0.5 / ratio);
  const x = (1-w)/2, y = (1-h)/2;
  return {
    id: uid(), name: source.label || "新素材", source, mode: "free", preserveArtwork:true,
    quad: [[x,y],[x+w,y],[x+w,y+h],[x,y+h]],
    path: [
      {p:[0.2,0.65],out:[0.33,0.65],left:0.08,right:0.08},
      {p:[0.45,0.5],in:[0.33,0.5],out:[0.57,0.5],left:0.08,right:0.08},
      {p:[0.7,0.35],in:[0.57,0.35],left:0.08,right:0.08},
    ],
    hidden:false, opacity:1, blend:"normal", fill:"contain", repeat:[1,1], offset:[0,0],
    flipX:false, flipY:false, crop:[0,0,1,1], brightness:1, temperature:0, feather:0, strokes:[],
  };
}

export function applySceneRegion(layer: SceneLayer, region: SceneRegion): SceneLayer {
  return { ...layer, surfacePatches:undefined, regionId: region.id, mode: region.path?.length ? "path" : region.quad ? "plane" : layer.mode,
    quad: region.quad ? region.quad.map(p => [...p] as ScenePoint) as SceneQuad : layer.quad,
    path: region.path ? region.path.map(p => ({ ...p, p:[...p.p] as ScenePoint,
      ...(p.in ? {in:[...p.in] as ScenePoint} : {}), ...(p.out ? {out:[...p.out] as ScenePoint} : {}) })) : layer.path };
}

export function normalizeScene(data: Partial<SceneCompositeData>): SceneCompositeData {
  const rawLayers: unknown[] = Array.isArray(data.layers) ? data.layers : [];
  let invalid: string | undefined;
  if (data.background !== undefined && (!data.background || typeof data.background.src !== 'string' || !data.background.src.trim())) invalid = '数据无效：首张背景来源缺失，请重新绑定';
  if (data.extraBackgrounds !== undefined && !Array.isArray(data.extraBackgrounds)) invalid ||= '数据无效：附加背景列表无效，请重新绑定';
  else if (data.extraBackgrounds?.some(s => !s || typeof s.src !== 'string' || !s.src.trim())) invalid ||= '数据无效：附加背景来源缺失，请重新绑定';
  if (data.backgroundMode !== undefined && !['fusion','layout'].includes(data.backgroundMode)) invalid ||= '数据无效：背景处理方式无效';
  if (data.backgroundLayout !== undefined && !['horizontal','vertical','grid'].includes(data.backgroundLayout)) invalid ||= '数据无效：背景排布方式无效';
  const bounded = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
  const layers = rawLayers.flatMap((entry,i): SceneLayer[] => {
    const raw = entry && typeof entry === "object" ? entry as Partial<SceneLayer> : undefined;
    const src = raw?.source?.src;
    if (typeof src !== "string" || !src.trim()) {
      invalid ||= `数据无效：第 ${i+1} 个图层来源图片缺失，请重新绑定`;
      return [];
    }
    const source: SceneInput = { ...raw!.source!, src, label: raw!.source!.label || `素材 ${i+1}` };
    const defaults = createSceneLayer(source);
    const layer: SceneLayer = { ...defaults, ...raw, id: raw?.id || `legacy-layer-${i+1}`, source,
      path: raw?.path ?? defaults.path, strokes: raw?.strokes ?? defaults.strokes,
      crop: raw?.crop ?? defaults.crop, repeat: raw?.repeat ?? defaults.repeat,
      offset: raw?.offset ?? defaults.offset, quad: raw?.quad ?? defaults.quad, preserveArtwork:raw?.preserveArtwork ?? false };
    if (!validSceneQuad(layer.quad,-2,3)) invalid ||= `数据无效：图层「${layer.name}」四角无效，请重新校准`;
    if(layer.surfacePatches && (!Array.isArray(layer.surfacePatches)||layer.surfacePatches.length>32||layer.surfacePatches.some(p=>!p||typeof p.regionId!=='string'||!validSceneQuad(p.quad,-2,3)||!Array.isArray(p.uv)||p.uv.length!==4||!p.uv.every(v=>bounded(v,0,1))||p.uv[2]<=p.uv[0]||p.uv[3]<=p.uv[1])))invalid ||= `数据无效：图层「${layer.name}」跨面参数无效`;
    if (!Array.isArray(layer.path) || !Array.isArray(layer.strokes)) invalid ||= `数据无效：图层「${layer.name}」路径或蒙版无效`;
    if (!Array.isArray(layer.crop) || layer.crop.length !== 4 || !layer.crop.every(v=>bounded(v,0,1)) || layer.crop[0]+layer.crop[2]>1.000001 || layer.crop[1]+layer.crop[3]>1.000001)
      invalid ||= `数据无效：图层「${layer.name}」裁剪范围无效`;
    if (!bounded(layer.opacity,0,1)) invalid ||= `数据无效：图层「${layer.name}」透明度超出范围`;
    if (!bounded(layer.brightness,0,3) || !bounded(layer.temperature,-1,1) || !bounded(layer.feather,0,100))
      invalid ||= `数据无效：图层「${layer.name}」光影参数超出范围`;
    if (!point(layer.repeat) || layer.repeat.some(v=>v<=0) || !point(layer.offset)) invalid ||= `数据无效：图层「${layer.name}」平铺参数无效`;
    if((layer.editScale!==undefined&&(!point(layer.editScale)||!layer.editScale.every(v=>bounded(v,.01,20))))||
      (layer.editRotation!==undefined&&!Number.isFinite(layer.editRotation))||
      (layer.editOffset!==undefined&&!point(layer.editOffset))||(layer.tileAspect!==undefined&&(!Number.isFinite(layer.tileAspect)||layer.tileAspect<=0)))invalid ||= `数据无效：图层「${layer.name}」变换参数无效`;
    return [protectSceneArtwork(layer)];
  });
  const regions = Array.isArray(data.regions) ? data.regions : [];
  const staleInvalidError = data.error?.startsWith("数据无效：");
  const error = invalid ?? (staleInvalidError ? undefined : data.error);
  return { ...data, schemaVersion:1, status: invalid ? "error" : staleInvalidError && data.status === "error" ? "idle" : data.status ?? "idle", error,
    extraBackgrounds:data.extraBackgrounds === undefined ? [] : data.extraBackgrounds, backgroundMode:data.backgroundMode ?? 'fusion', backgroundLayout:data.backgroundLayout ?? 'horizontal',
    autoAnalyze:data.autoAnalyze ?? true, autoPlace:data.autoPlace ?? false, layers, regions, promptExtra:data.promptExtra ?? "" };
}

/** 只把影响实际合成的字段纳入签名。 */
export function sceneSignature(data: SceneCompositeData): string {
  const raw = JSON.stringify({ backgroundReferenceMode:data.backgroundReferenceMode, background:imageFingerprint(data.background?.src),
    backgroundKey:backgroundSourceKey(data), fusedBackground:hasCurrentFusion(data) ? {...data.fusedBackground,src:imageFingerprint(data.fusedBackground?.src)} : undefined,
    layers:data.layers.map(l => ({ name:l.name, source:imageFingerprint(l.source.src), mode:l.mode, quad:l.quad, path:l.path, mesh:l.mesh,
      regionId:l.regionId, surfacePatches:l.surfacePatches, preserveArtwork:l.preserveArtwork, hidden:l.hidden, opacity:l.opacity, blend:l.blend, fill:l.fill, repeat:l.repeat,
      tilePattern:l.tilePattern, editScale:l.fill==='repeat'?l.editScale:undefined,editRotation:l.fill==='repeat'?l.editRotation:undefined,editOffset:l.editOffset,tileAspect:l.tileAspect, offset:l.offset, flipX:l.flipX, flipY:l.flipY, crop:l.crop, brightness:l.brightness,
      temperature:l.temperature, feather:l.feather, sourcePolygon:l.sourcePolygon, strokes:l.strokes })),
    regions:data.regions.map(r=>({...r,visibilityMask:imageFingerprint(r.visibilityMask)})), backgroundStrokes:data.backgroundStrokes, promptExtra:data.promptExtra });
  // FNV-1a 双通道：签名固定长度，避免把 data URL 写进持久化执行键。
  let a=0x811c9dc5,b=0x9e3779b9;
  for(let i=0;i<raw.length;i++) { const c=raw.charCodeAt(i); a=Math.imul(a^c,0x01000193); b=Math.imul(b^c,0x85ebca6b); }
  return `scene-v3-${(a>>>0).toString(16).padStart(8,"0")}${(b>>>0).toString(16).padStart(8,"0")}`;
}
