import type { SceneCompositeData } from "../types";
import { useBoard, wouldCycle } from "../stores/boardStore";
import { patchScene } from "./runtime";
import { planSceneNodeDrop, sceneRestoreChanges, type SceneDragOrigin, type SceneDropRole } from "./drop";
import { imageDims } from '../imageInfo';
import {fitScenePlane} from './surface';
import {placeSceneLayer,pointOnSceneRegion} from './editing';
import {createSceneLayer} from './state';
import {sceneInputKey} from './bindings';
import { effectiveBackgroundSrc } from './background';

export type SceneDropTarget = { id: string; role: SceneDropRole; regionId?: string; point?: [number,number] };

/** 命中 portal 编辑器或画布节点；跳过正在拖动的源卡片。 */
export function sceneDropTargetAt(clientX: number, clientY: number, draggedIds: Set<string>): SceneDropTarget | null {
  for (const element of document.elementsFromPoint(clientX, clientY)) {
    const target = element.closest<HTMLElement>("[data-sc-drop-id][data-sc-drop-role]");
    if (!target) continue;
    const id = target.dataset.scDropId, role = target.dataset.scDropRole;
    if (!id || draggedIds.has(id) || (role !== "auto" && role !== "background" && role !== "layer")) continue;
    const stage=element.closest('.sc-stage')?.getBoundingClientRect();
    return { id, role, regionId:target.dataset.scDropRegion, point:stage?[(clientX-stage.left)/stage.width,(clientY-stage.top)/stage.height]:undefined };
  }
  return null;
}

/** 引用式拖入：先恢复源节点，再建合法边并按落点角色写入固定顺序。 */
export async function applySceneNodeDrop(target: SceneDropTarget, sourceIds: string[], origins: Map<string, SceneDragOrigin>, restoreIds: string[]) {
  const store = useBoard.getState();
  const targetNode = store.nodes.find(n => n.id === target.id && n.type === "sceneComposite");
  const restore = sceneRestoreChanges(store.nodes, origins, restoreIds);
  if (restore.length) store.onNodesChange(restore);
  if (!targetNode) return { accepted: 0, rejected: sourceIds };
  const plan = planSceneNodeDrop(useBoard.getState().nodes, useBoard.getState().edges, target.id, sourceIds, target.role,
    targetNode.data as Partial<SceneCompositeData>, wouldCycle);
  if (!plan.accepted.length) return { accepted: 0, rejected: plan.rejected };
  const data=targetNode.data as SceneCompositeData;
  if(target.point||plan.layers.some(l=>!data.layers.some(old=>old.id===l.id))){
    const boardId=store.activeId, original=targetNode.data;
    const bg=await imageDims(effectiveBackgroundSrc(data) ?? data.background?.src ?? '');
    const added=plan.layers.filter(l=>!data.layers.some(old=>old.id===l.id)||(target.point&&plan.accepted.some(s=>sceneInputKey(s)===sceneInputKey(l.source))));
    const sizes=await Promise.all(added.map(l=>imageDims(l.source.src)));
    const now=useBoard.getState();
    if(now.activeId!==boardId || now.nodes.find(n=>n.id===target.id)?.data!==original)return {accepted:0,rejected:sourceIds};
    const region=data.regions.find(r=>r.id===target.regionId&&target.point&&pointOnSceneRegion(r,target.point));
    const placed=new Map(added.map((l,i)=>{const ratio=sizes[i]?sizes[i]!.w/sizes[i]!.h:1,aspect=bg?bg.w/bg.h:1;
      return [l.id,region?.quad?fitScenePlane(l,region,ratio,aspect):region?.path?{...l,mode:'path' as const,path:region.path,regionId:region.id,manual:true}:placeSceneLayer({...l,quad:createSceneLayer(l.source,ratio,aspect).quad},target.point??[.5,.5])];}));
    plan.layers=plan.layers.map(l=>placed.get(l.id) ?? l);
  }
  for (const edge of plan.connections) useBoard.getState().onConnect(edge);
  patchScene(target.id, { background: plan.background, extraBackgrounds: plan.extraBackgrounds, layers: plan.layers, inputsBound: true,
    excludedInputs:(data.excludedInputs??[]).filter(key=>!plan.accepted.some(s=>sceneInputKey(s)===key)) });
  return { accepted: plan.accepted.length, rejected: plan.rejected };
}
