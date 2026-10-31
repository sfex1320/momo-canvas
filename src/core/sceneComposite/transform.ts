import type {SceneLayer,ScenePoint,SceneQuad,SceneRegion} from '../types';
import {mapQuad,quadInverse} from './geometry.ts';
import {scenePlaneAspect} from './surface.ts';
import {validSceneQuad} from './state.ts';

/** 单角操作不受数值长宽锁约束；跨面贴片通过同一投影跟随。 */
export function moveSceneCorner(layer:SceneLayer,index:number,p:ScenePoint):SceneLayer{
  return reshapeSceneLayer(layer,layer.quad.map((v,i)=>i===index?p:v) as SceneQuad);
}
export function reshapeSceneLayer(layer:SceneLayer,quad:SceneQuad):SceneLayer{
  if(!validSceneQuad(quad,-2,3))throw Error('四角不能交叉或折叠');
  const inverse=quadInverse(layer.quad);
  return {...layer,quad,mode:layer.mode==='free'?'plane':layer.mode,manual:true,editScale:undefined,editRotation:undefined,
    surfacePatches:layer.surfacePatches?.map(patch=>({...patch,quad:patch.quad.map(v=>mapQuad(quad,...inverse(v))) as SceneQuad}))};
}

/** 数值是相对赋予/手调四角时的尺寸；实际渲染仍以 quad 为唯一几何来源。 */
export function transformSceneLayer(layer:SceneLayer,region:SceneRegion|undefined,aspect:number,
  values:{scaleX?:number;scaleY?:number;rotation?:number;delta?:ScenePoint}):SceneLayer {
  const plane=region&&region.id===layer.regionId?region.quad:undefined;
  const ratio=plane?scenePlaneAspect(region!,aspect):aspect;
  const local=(p:ScenePoint):ScenePoint=>{const q=plane?quadInverse(plane)(p):p;return [q[0]*ratio,q[1]];};
  const world=(p:ScenePoint):ScenePoint=>plane?mapQuad(plane,p[0]/ratio,p[1]):[p[0]/ratio,p[1]];
  const old=layer.editScale??[1,1],scale:ScenePoint=[values.scaleX??old[0],values.scaleY??old[1]];
  const angle=layer.editRotation??0,rotation=values.rotation??angle;
  if(!scale.every(v=>Number.isFinite(v)&&v>=.01&&v<=20)||!Number.isFinite(rotation))throw Error('缩放需在 1%–2000% 之间');
  if(layer.fill==='repeat')return {...layer,editScale:scale,editRotation:rotation,tileAspect:ratio,manual:true,
    editOffset:[(layer.editOffset?.[0]??0)+(values.delta?.[0]??0),(layer.editOffset?.[1]??0)+(values.delta?.[1]??0)]};
  const points=layer.quad.map(local),c:ScenePoint=[points.reduce((s,p)=>s+p[0],0)/4,points.reduce((s,p)=>s+p[1],0)/4];
  const a=angle*Math.PI/180,b=rotation*Math.PI/180,d=values.delta??[0,0];
  const apply=(point:ScenePoint):ScenePoint=>{const p=local(point),x=p[0]-c[0],y=p[1]-c[1];
    const u=(x*Math.cos(a)+y*Math.sin(a))*scale[0]/old[0],v=(-x*Math.sin(a)+y*Math.cos(a))*scale[1]/old[1];
    return world([c[0]+u*Math.cos(b)-v*Math.sin(b)+d[0]*ratio,c[1]+u*Math.sin(b)+v*Math.cos(b)+d[1]]);};
  const quad=layer.quad.map(apply) as SceneQuad;
  if(!validSceneQuad(quad,-2,3))throw Error('变换超出工作区或平面消失线，请减小缩放或位移');
  return {...layer,quad,editScale:scale,editRotation:rotation,manual:true,
    mesh:layer.mesh?{...layer.mesh,points:layer.mesh.points.map(apply)}:undefined,
    path:layer.path.map(p=>({...p,p:apply(p.p),in:p.in?apply(p.in):undefined,out:p.out?apply(p.out):undefined})),
    surfacePatches:layer.surfacePatches?.map(p=>({...p,quad:p.quad.map(apply) as SceneQuad}))};
}
