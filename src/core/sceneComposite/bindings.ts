import type { AppNode, SceneCompositeData, SceneInput } from "../types";
import { createSceneLayer, normalizeScene, sceneSignature } from "./state";
import { sceneBackgrounds } from './background';

const str = (v: unknown): string | undefined => typeof v === "string" && v.trim() ? v : undefined;
const list = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => !!str(x)) : [];
const order = (a: AppNode,b: AppNode) => a.position.y-b.position.y || a.position.x-b.position.x || a.id.localeCompare(b.id);
const charOrder = ["turnaround","closeup","expressions","poses","outfits","breakdown","portrait","sheet"];

function sceneOutputFresh(node: AppNode, nodes?: AppNode[], edges?: Array<{source:string,target:string}>, stack = new Set<string>()): boolean {
  if (node.type !== "sceneComposite") return false;
  const d = normalizeScene(node.data as Partial<SceneCompositeData>);
  const current = nodes && edges ? resolveSceneInputs(d,collectSources(nodes,edges,node.id,new Set([...stack,node.id]))) : d;
  return !!current.result && current.status === "done" && !current.needsCalibration && !current.error &&
    current.analysisStatus !== 'running' && current.fusionStatus !== 'running' && current.fusionStatus !== 'error' &&
    current.outputKey === sceneSignature(current);
}

export function isSceneOutputFresh(node: AppNode, nodes?: AppNode[], edges?: Array<{source:string,target:string}>): boolean {
  return sceneOutputFresh(node,nodes,edges);
}

function imagesOf(node: AppNode, nodes: AppNode[], edges: Array<{source:string,target:string}>, stack: Set<string>): SceneInput[] {
  const d = node.data as Record<string, unknown>;
  const make = (src: string, slot = "main", label = String(d.name || d.label || node.id)): SceneInput => ({src,label,nodeId:node.id,slot});
  if (node.type === "charCard") {
    if (d.outMode === "prompt" || (d.outMode === undefined && d.genImages === false)) return [];
    const selected = Array.isArray(d.deliverables) ? d.deliverables : [];
    const results = d.results && typeof d.results === "object" ? d.results as Record<string,unknown> : {};
    return charOrder.filter(k=>k!=="breakdown" && selected.includes(k)).flatMap(k=>{
      const src = list(results[k])[0];
      return src ? [make(src,k,`${d.label || node.id}·${k}`)] : [];
    });
  }
  if (node.type === "image") return str(d.src) ? [make(String(d.src))] : [];
  if (node.type === "sceneComposite") {
    if (stack.has(node.id)) return [];
    return sceneOutputFresh(node,nodes,edges,stack) ? [make(String(d.result))] : [];
  }
  if (node.type === "enhanceLocal") return str(d.result) ? [make(String(d.result))] : [];
  if (node.type === "ecomImage") return d.outMode === "prompt" ? [] : str(d.result) ? [make(String(d.result))] : [];
  if (["relight","multiAngle","ecomImage"].includes(String(node.type)) && d.outMode === "prompt") return [];
  if (["imageGen","comfy","relight","multiAngle"].includes(String(node.type))) {
    const results = list(d.results);
    const picked = Number.isInteger(d.picked) ? Number(d.picked) : 0;
    const src = results[picked] || results[0];
    return src ? [make(src)] : [];
  }
  return [];
}

function collectSources(nodes: AppNode[], edges: Array<{source:string,target:string}>, id: string, stack: Set<string>): SceneInput[] {
  const byId = new Map(nodes.map(n=>[n.id,n]));
  const seen = new Set<string>();
  const out: SceneInput[] = [];
  const visit = (node: AppNode) => {
    if (seen.has(node.id) || (node.data as Record<string,unknown>).ignored) return;
    seen.add(node.id);
    if (node.type === "group") nodes.filter(n=>n.parentId===node.id).sort(order).forEach(visit);
    else out.push(...imagesOf(node,nodes,edges,stack));
  };
  [...new Set(edges.filter(e=>e.target===id).map(e=>e.source))]
    .map(k=>byId.get(k)).filter((n): n is AppNode=>!!n).sort(order).forEach(visit);
  return out;
}

export function sceneSources(nodes: AppNode[], edges: Array<{source:string,target:string}>, id: string): SceneInput[] {
  return collectSources(nodes,edges,id,new Set([id]));
}

export const sceneInputKey = (s: SceneInput) => `${s.nodeId || ""}\u0000${s.slot || "main"}`;
const key=sceneInputKey;
export function resolveSceneInputs(data: SceneCompositeData, sources: SceneInput[], cards=false): SceneCompositeData {
  const available = new Map(sources.filter(s=>s.nodeId).map(s=>[key(s),s]));
  let background = data.background;
  let extraBackgrounds = data.extraBackgrounds === undefined ? [] : data.extraBackgrounds;
  let layers = data.layers;
  const excludedInputs=(data.excludedInputs??[]).filter(k=>available.has(k));
  if(cards){
    const connected=(s:SceneInput)=>!s.nodeId || available.has(key(s));
    const keep=sceneBackgrounds(data).filter(connected);
    background=keep[0];extraBackgrounds=keep.slice(1);
    layers=layers.filter(l=>connected(l.source));
    const represented=new Set([...keep,...layers.map(l=>l.source)].filter(s=>s.nodeId).map(key));
    for(const source of sources){if(represented.has(key(source))||excludedInputs.includes(key(source)))continue;
      if(!background)background=source;else layers=[...layers,{...createSceneLayer(source),manual:true}];represented.add(key(source));}
  }
  let regions = data.regions;
  let analysis = data.analysis;
  let analysisKey = data.analysisKey;
  let analysisStatus = data.analysisStatus;
  let needsCalibration = data.needsCalibration;
  let error: string | undefined;
  let backgroundChanged = cards && JSON.stringify(sceneBackgrounds(data).map(s=>s.src))!==JSON.stringify(sceneBackgrounds({background,extraBackgrounds}).map(s=>s.src));
  if (!data.inputsBound && !layers.length && sources.length) {
    if (!background) background = sources[0];
    const backgroundKeys = new Set(sceneBackgrounds({background,extraBackgrounds}).filter(s=>s?.nodeId).map(key));
    layers = sources.filter(s=>!backgroundKeys.has(key(s))).map(s=>createSceneLayer(s));
  }
  const refreshBackground = (input: SceneInput): SceneInput => {
    if (!input?.nodeId) return input;
    const found = available.get(key(input));
    if (!found) error ||= `背景来源「${input.label}」已删除、忽略或断开，请重新绑定`;
    else if (found.src !== input.src) { backgroundChanged = true; return found; }
    return input;
  };
  if (background) background = refreshBackground(background);
  if (Array.isArray(extraBackgrounds)) extraBackgrounds = extraBackgrounds.map(refreshBackground);
  if (backgroundChanged) {
    regions = []; analysis = undefined; analysisKey = undefined; analysisStatus = "idle";
      layers = layers.map(layer=>({ ...layer, regionId:undefined, surfacePatches:undefined, placementKey:undefined, suggestion:undefined }));
    needsCalibration = !!background && (!cards || !!data.autoPlace);
    if(needsCalibration)error ||= "背景图片已变化，请重新校准区域和图层位置";
  }
  layers = layers.map(layer=>{
    if (!layer.source.nodeId) return layer;
    const found = available.get(key(layer.source));
    if (!found) {
      error ||= `图层「${layer.name}」来源已删除、忽略或断开，请重新绑定`;
      return layer;
    }
    if (found.src === layer.source.src) return layer;
    return { ...layer, ...(layer.mode==='free'&&layer.preserveArtwork?{fill:'contain' as const}:{}), source:found, sourcePolygon:undefined, strokes:[], placementKey:undefined, suggestion:undefined };
  });
  if (needsCalibration) error ||= "背景图片已变化，请重新校准区域和图层位置";
  const bindingError = !data.error?.startsWith('数据无效：') && (data.error?.includes("来源") || data.error?.includes("背景图片已变化"));
  const inputsBound = data.inputsBound || layers.length>0;
  return { ...data, inputsBound, excludedInputs, background,extraBackgrounds,layers,regions,analysis,analysisKey,analysisStatus,needsCalibration,
    ...(backgroundChanged ? {backgroundStrokes:[],fusedBackground:undefined, fusionStatus:'idle' as const, fusionAttempt:undefined, fusionError:undefined, analysisAttempt:undefined, analysisError:undefined} : {}),
    error: error ?? (bindingError ? undefined : data.error),
    status:error ? "error" : data.status === "error" && bindingError ? "idle" : data.status };
}
