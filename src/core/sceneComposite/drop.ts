import type { Edge } from "@xyflow/react";
import type { AppNode, SceneCompositeData, SceneInput, SceneLayer } from "../types";
import { sceneSources, sceneInputKey } from "./bindings";
import { createSceneLayer, normalizeScene } from "./state";

export type SceneDropRole = "auto" | "background" | "layer";
export type SceneDropPlan = {
  background?: SceneInput;
  extraBackgrounds: SceneInput[];
  layers: SceneLayer[];
  connections: Array<{ source: string; target: string; sourceHandle: "out"; targetHandle: "in" }>;
  accepted: SceneInput[];
  rejected: string[];
};
export type SceneDragOrigin = Pick<AppNode, "position" | "parentId" | "extent">;

/** 引用拖入不移动原节点；组成员的 parentId/extent 一并还原。 */
export function sceneRestoreChanges(nodes: AppNode[], origins: Map<string, SceneDragOrigin>, ids: string[]) {
  const restoreIds = new Set(ids);
  return nodes.flatMap(n => {
    if (!restoreIds.has(n.id)) return [];
    const origin = origins.get(n.id);
    return origin ? [{ id: n.id, type: "replace" as const, item: { ...n, ...origin, dragging: false } }] : [];
  });
}

/** 接收顺序就是拖放顺序；现有图层顺序不受来源节点位置影响。 */
export function planSceneNodeDrop(
  nodes: AppNode[], edges: Edge[], targetId: string, sourceIds: string[], role: SceneDropRole,
  data: Partial<SceneCompositeData>, wouldCycle: (edges: Edge[], source: string, target: string, nodes: AppNode[]) => boolean,
): SceneDropPlan {
  const scene = normalizeScene(data);
  if (scene.error?.startsWith('数据无效：')) return {background:scene.background,extraBackgrounds:scene.extraBackgrounds ?? [],layers:scene.layers,connections:[],accepted:[],rejected:[...sourceIds]};
  let background = scene.background;
  const extraBackgrounds = [...(scene.extraBackgrounds ?? [])];
  const layers = [...scene.layers];
  const connections: SceneDropPlan["connections"] = [];
  const accepted: SceneInput[] = [], rejected: string[] = [];
  const seen = new Set<string>();
  for (const sourceId of sourceIds) {
    if (seen.has(sourceId)) continue;
    seen.add(sourceId);
    const node = nodes.find(n => n.id === sourceId);
    if (!node || sourceId === targetId || wouldCycle([...edges, ...connections.map((c, i) => ({ ...c, id: `scene-drop-${i}` }))], sourceId, targetId, nodes)) {
      rejected.push(sourceId); continue;
    }
    // 与实际连线的媒体解析共用来源规则，角色卡/图片组可展开多图。
    const inputs = sceneSources(nodes, [...edges.filter(e => e.target !== targetId), { id: "scene-drop-preview", source: sourceId, target: targetId }], targetId);
    if (!inputs.length) { rejected.push(sourceId); continue; }
    if (!edges.some(e => e.source === sourceId && e.target === targetId)) connections.push({ source: sourceId, target: targetId, sourceHandle: "out", targetHandle: "in" });
    for (const input of inputs) {
      accepted.push(input);
      const asBackground = role === "background" || (role === "auto" && !background);
      const same=(s:SceneInput)=>sceneInputKey(s)===sceneInputKey(input);
      if (asBackground) {
        for(let i=layers.length-1;i>=0;i--)if(same(layers[i].source))layers.splice(i,1);
        if (!background) background = input;
        else if(!same(background)&&!extraBackgrounds.some(same))extraBackgrounds.push(input);
      } else {
        if(role==='auto'&&((background&&same(background))||extraBackgrounds.some(same)))continue;
        if(role==='layer'){if(background&&same(background))background=extraBackgrounds.shift();for(let i=extraBackgrounds.length-1;i>=0;i--)if(same(extraBackgrounds[i]))extraBackgrounds.splice(i,1);}
        if(!layers.some(l=>same(l.source)))layers.push({...createSceneLayer(input),manual:true});
      }
    }
  }
  return { background, extraBackgrounds, layers, connections, accepted, rejected };
}
