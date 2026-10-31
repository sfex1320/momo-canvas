import type {SceneCompositeData,SceneLayer,ScenePoint,SceneQuad,SceneRegion} from '../types';

/** 拖入画面只改变自由摆放，不隐式绑定区域或改变源图。 */
export function placeSceneLayer(layer:SceneLayer,at:ScenePoint):SceneLayer {
  const cx=layer.quad.reduce((s,p)=>s+p[0],0)/4,cy=layer.quad.reduce((s,p)=>s+p[1],0)/4;
  return {...layer,mode:'free',regionId:undefined,surfacePatches:undefined,mesh:undefined,manual:true,hidden:false,
    quad:layer.quad.map(p=>[p[0]+at[0]-cx,p[1]+at[1]-cy]) as SceneQuad};
}
/** 删选区只解除贴面关系，不删除素材与源节点。 */
export function deleteSceneRegion(data:SceneCompositeData,id:string):Pick<SceneCompositeData,'regions'|'layers'> {
  return {regions:data.regions.filter(r=>r.id!==id),layers:data.layers.map(l=>({...l,
    regionId:l.regionId===id?undefined:l.regionId,surfacePatches:l.surfacePatches?.filter(p=>p.regionId!==id)}))};
}

/** 仅命中已选择的可见面时吸附，孔洞和空白仍允许自由摆放。 */
export function pointOnSceneRegion(region:SceneRegion,p:ScenePoint):boolean {
  const inside=(poly:ScenePoint[])=>{let hit=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit;}return hit;};
  return !region.hidden&&inside(region.polygon)&&!region.holes.some(inside);
}
