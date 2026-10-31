import type { SceneLayer, ScenePoint, SceneQuad, SceneRegion } from '../types';
import { mapQuad, quadInverse } from './geometry.ts';
import {validSceneQuad} from './state.ts';

/** 手动标面允许画外延伸和逆时针输入；不重排交叉点掩盖错误。 */
export function normalizeManualQuad(points:ScenePoint[]):SceneQuad|undefined {
  if(points.length!==4)return;
  const forward=points as SceneQuad,reverse=[points[0],points[3],points[2],points[1]] as SceneQuad;
  const q=validSceneQuad(forward,-2,3)?forward:validSceneQuad(reverse,-2,3)?reverse:undefined;
  if(!q)return;
  // 从最靠左上的角开始，反向点选也不旋转贴图。
  const first=q.reduce((best,p,i)=>p[0]+p[1]<q[best][0]+q[best][1]?i:best,0);
  return [...q.slice(first),...q.slice(0,first)] as SceneQuad;
}

/** 收紧 contain 留白框，保持可见像素位置、旋转和大小不变。 */
export function fitFreeSceneLayer(layer:SceneLayer,sourceAspect:number,backgroundAspect:number):SceneLayer {
  if(layer.mode!=='free'||layer.fill!=='contain'||layer.regionId||!(sourceAspect>0&&backgroundAspect>0))return layer;
  const q=layer.quad,dist=(a:ScenePoint,b:ScenePoint)=>Math.hypot((a[0]-b[0])*backgroundAspect,a[1]-b[1]);
  const ratio=(dist(q[0],q[1])+dist(q[3],q[2]))/(dist(q[0],q[3])+dist(q[1],q[2]));
  const w=Math.min(1,sourceAspect/ratio),h=Math.min(1,ratio/sourceAspect),x=(1-w)/2,y=(1-h)/2;
  return {...layer,quad:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]].map(p=>mapQuad(q,...p as ScenePoint)) as SceneQuad,fill:'stretch'};
}

export function scenePlaneAspect(region:SceneRegion,backgroundAspect:number):number {
  const q=region.quad!;
  const dist=(a:ScenePoint,b:ScenePoint)=>Math.hypot((a[0]-b[0])*backgroundAspect,a[1]-b[1]);
  return region.sizeCm?.every(v=>v>0)?region.sizeCm[0]/region.sizeCm[1]:(dist(q[0],q[1])+dist(q[3],q[2]))/(dist(q[0],q[3])+dist(q[1],q[2]));
}

/** 单片先在平面 UV 空间排满，再一次性透视投影，所有片共用同一消失方向。 */
export function tileScenePlane(layer:SceneLayer,region:SceneRegion,sourceAspect:number,backgroundAspect:number,widthPercent?:number):SceneLayer {
  if(!region.quad)throw Error('请先选择有四角的平面');
  const uv=layer.quad.map(quadInverse(region.quad));
  const width=widthPercent===undefined?Math.min(1,Math.max(.02,Math.abs(uv[1][0]-uv[0][0]))):Math.min(2,Math.max(.02,widthPercent/100));
  const repeat:ScenePoint=[1/width,sourceAspect/(scenePlaneAspect(region,backgroundAspect)*width)];
  return {...layer,mode:'plane',regionId:region.id,quad:region.quad.map(p=>[...p]) as SceneQuad,surfacePatches:undefined,
    fill:'repeat',preserveArtwork:false,repeat,offset:[0,0],manual:true,suggestion:undefined,editScale:undefined,editRotation:undefined,editOffset:undefined,tileAspect:undefined};
}

/** 完整设计的原始像素范围始终完整；现场遮挡仍由区域蒙版处理。 */
export function protectSceneArtwork(layer: SceneLayer): SceneLayer {
  if(layer.mode!=='plane' && layer.surfacePatches)layer={...layer,surfacePatches:undefined};
  return layer.preserveArtwork ? { ...layer, crop: [0,0,1,1], repeat: [1,1], offset: [0,0],
    fill: layer.fill === 'stretch' ? 'stretch' : 'contain', sourcePolygon: undefined } : layer;
}

/** 以平面自身的 UV 空间适配整图，再进行单应性投影。单照片比例为可调整的估计。 */
export function fitScenePlane(layer: SceneLayer, region: SceneRegion, sourceAspect: number, backgroundAspect: number): SceneLayer {
  if (!region.quad) throw Error('此区域尚无有效透视四角，请先识别或校准平面');
  const q = region.quad;
  const dist = (a: ScenePoint,b: ScenePoint) => Math.hypot(a[0]-b[0],(a[1]-b[1])/backgroundAspect);
  const ratio = region.sizeCm?.every(v=>Number.isFinite(v)&&v>0) ? region.sizeCm[0]/region.sizeCm[1]
    : (dist(q[0],q[1])+dist(q[3],q[2]))/(dist(q[0],q[3])+dist(q[1],q[2]));
  const sourceRatio = Number.isFinite(sourceAspect) && sourceAspect > 0 ? sourceAspect : 1;
  const w = layer.preserveArtwork ? Math.min(1,sourceRatio/ratio) : 1;
  const h = layer.preserveArtwork ? Math.min(1,ratio/sourceRatio) : 1;
  const x=(1-w)/2,y=(1-h)/2;
  const quad = [[x,y],[x+w,y],[x+w,y+h],[x,y+h]].map(p=>mapQuad(q,p[0],p[1])) as SceneQuad;
  return protectSceneArtwork({ ...layer, hidden:false, mode:'plane', regionId:region.id, quad, surfacePatches:undefined,
    fill:layer.preserveArtwork ? 'stretch' : layer.fill, manual:true, suggestion:undefined,editScale:undefined,editRotation:undefined,editOffset:undefined,tileAspect:undefined });
}

/** 在已标定平面内平移/缩放，始终沿该平面的消失方向，并限制在平面边界内。 */
export function transformOnScenePlane(quad: SceneQuad, plane: SceneQuad, delta: ScenePoint = [0,0], scale = 1): SceneQuad {
  const inv=quadInverse(plane), uv=quad.map(inv);
  const left=Math.min(...uv.map(p=>p[0])),right=Math.max(...uv.map(p=>p[0]));
  const top=Math.min(...uv.map(p=>p[1])),bottom=Math.max(...uv.map(p=>p[1]));
  const factor=Math.max(.02,Math.min(scale,1/(right-left),1/(bottom-top)));
  const cx=(left+right)/2,cy=(top+bottom)/2,w=(right-left)*factor,h=(bottom-top)*factor;
  const x=Math.max(w/2,Math.min(1-w/2,cx+delta[0])),y=Math.max(h/2,Math.min(1-h/2,cy+delta[1]));
  return uv.map(p=>mapQuad(plane,x+(p[0]-cx)*factor,y+(p[1]-cy)*factor)) as SceneQuad;
}

export function mergeSceneSurfaces(existing: SceneRegion[], detected: SceneRegion[]): SceneRegion[] {
  const kept=existing.filter(r=>r.manual !== false);
  const ids=new Set(kept.map(r=>r.id));
  return [...kept,...detected.filter(r=>!ids.has(r.id))];
}
