import type {SceneLayer,ScenePoint,SceneQuad,SceneRegion} from '../types';
import {mapQuad,quadInverse} from './geometry.ts';

/** 识别刷新是区域和绑定素材的一次事务，蒙版轮廓与透视支撑面各自保存。 */
export function reconcileSceneRegions(existing:SceneRegion[],layers:SceneLayer[],detected:SceneRegion[]){
  const used=new Set<string>();
  const bounds=(r:SceneRegion)=>[Math.min(...r.polygon.map(p=>p[0])),Math.min(...r.polygon.map(p=>p[1])),Math.max(...r.polygon.map(p=>p[0])),Math.max(...r.polygon.map(p=>p[1]))];
  const overlap=(a:SceneRegion,b:SceneRegion)=>{const x=bounds(a),y=bounds(b),area=(q:number[])=>(q[2]-q[0])*(q[3]-q[1]);const intersection=Math.max(0,Math.min(x[2],y[2])-Math.max(x[0],y[0]))*Math.max(0,Math.min(x[3],y[3])-Math.max(x[1],y[1]));return intersection/Math.max(1e-9,area(x)+area(y)-intersection);};
  const regions=detected.map(r=>{
    let old=existing.find(e=>e.id===r.id&&!used.has(e.id));
    if(!old){
      // 模型可能换了 ID；只认语义一致且位置唯一的高重叠候选，不猜测邻墙。
      const candidates=existing.filter(e=>!used.has(e.id)&&(e.name===r.name||e.semantic===r.semantic)).map(e=>({e,score:overlap(e,r)})).sort((a,b)=>b.score-a.score);
      if(candidates[0]?.score>.6&&candidates[0].score-(candidates[1]?.score??0)>.2)old=candidates[0].e;
    }
    if(!old)return r;
    used.add(old.id);
    return old.manual!==false?old:{...r,id:old.id};
  });
  const bound=new Set(layers.flatMap(l=>[...(l.regionId?[l.regionId]:[]),...(l.surfacePatches?.map(p=>p.regionId)??[])]));
  // 未重新识别到的已绑定面仍保留，避免贴图突然失去遮挡和约束。
  for(const r of existing)if(!used.has(r.id)&&(r.manual!==false||bound.has(r.id)))regions.push(r);
  const transforms=new Map<string,(p:ScenePoint)=>ScenePoint>();
  for(const r of regions){const old=existing.find(e=>e.id===r.id);if(old?.quad&&r.quad&&JSON.stringify(old.quad)!==JSON.stringify(r.quad)){const inv=quadInverse(old.quad),q=r.quad;transforms.set(r.id,p=>mapQuad(q,...inv(p)));}}
  return {regions,layers:layers.map(l=>{
    const project=l.regionId?transforms.get(l.regionId):undefined;
    const firstPlane=l.regionId&&!existing.find(r=>r.id===l.regionId)?.quad?regions.find(r=>r.id===l.regionId)?.quad:undefined;
    if(firstPlane&&l.mode==='plane'&&!l.preserveArtwork&&!l.surfacePatches)return {...l,quad:firstPlane};
    const patches=l.surfacePatches?.map(p=>{const f=transforms.get(p.regionId);return f?{...p,quad:p.quad.map(f) as SceneQuad}:p;});
    if(!project)return patches?.some((p,i)=>p!==l.surfacePatches![i])?{...l,surfacePatches:patches}:l;
    return {...l,quad:l.quad.map(project) as SceneQuad,mesh:l.mesh?{...l.mesh,points:l.mesh.points.map(project)}:undefined,surfacePatches:patches};
  })};
}
