import type {SceneLayer,ScenePoint,SceneQuad,SceneRegion} from '../types';
import {mapQuad,quadInverse} from './geometry.ts';
import {validSceneQuad} from './state.ts';

const distance=(a:ScenePoint,b:ScenePoint)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const along=(p:ScenePoint,a:ScenePoint,b:ScenePoint)=>((p[0]-a[0])*(b[0]-a[0])+(p[1]-a[1])*(b[1]-a[1]))/(distance(a,b)**2);
const lerp=(a:ScenePoint,b:ScenePoint,t:number):ScenePoint=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
export function sharedSceneEdges(regions:SceneRegion[],tolerance=.008) {
  const edges:{a:string;b:string;ai:number;bi:number}[]=[];
  for(let i=0;i<regions.length;i++)for(let j=i+1;j<regions.length;j++){
    const a=regions[i],b=regions[j];if(!a.quad||!b.quad)continue;
    for(let ai=0;ai<4;ai++)for(let bi=0;bi<4;bi++){
      const p=a.quad[ai],q=a.quad[(ai+1)%4],v=b.quad[bi],u=b.quad[(bi+1)%4];
      const t0=along(u,p,q),t1=along(v,p,q),overlap=Math.min(1,t1)-Math.max(0,t0);
      // 门洞侧面通常只共享一段墙柱棱线；同时校验方向、共线及有效重叠。
      if(t1>t0&&overlap>.25*Math.min(1,t1-t0)&&distance(u,lerp(p,q,t0))<tolerance&&distance(v,lerp(p,q,t1))<tolerance)
        edges.push({a:a.id,b:b.id,ai,bi});
    }
  }
  return edges;
}

/** 一次事务内传递公共顶点，所有有效邻面与其贴图同步；无效折叠拒绝整次移动。 */
export function updateSceneSurface(regions:SceneRegion[],layers:SceneLayer[],next:SceneRegion) {
  if(next.path)layers=layers.map(l=>l.mode==='path'&&l.regionId===next.id?{...l,path:next.path!}:l);
  const old=regions.find(r=>r.id===next.id);
  if(old&&(JSON.stringify(old.polygon)!==JSON.stringify(next.polygon)||JSON.stringify(old.holes)!==JSON.stringify(next.holes))&&next.visibilityMask===old.visibilityMask)next={...next,visibilityMask:undefined,refinement:undefined};
  if(!old?.quad||!next.quad||JSON.stringify(old.quad)===JSON.stringify(next.quad))return {regions:regions.map(r=>r.id===next.id?next:r),layers};
  const links=sharedSceneEdges(regions), changes=new Map<string,SceneQuad>([[next.id,next.quad]]);
  const queue=old.quad.flatMap((p,i)=>distance(p,next.quad![i])>1e-9?[{id:old.id,corner:i,p:next.quad![i]}]:[]),seen=new Set<string>();
  while(queue.length){const item=queue.shift()!,key=`${item.id}:${item.corner}`;if(seen.has(key))continue;seen.add(key);
    for(const link of links){const forward=link.a===item.id,reverse=link.b===item.id;if(!forward&&!reverse)continue;
      const from=forward?link.ai:link.bi,to=forward?link.bi:link.ai,id=forward?link.b:link.a;
      if(item.corner!==from&&item.corner!==(from+1)%4)continue;
      const before=regions.find(r=>r.id===item.id)!.quad!,after=changes.get(item.id)!,target=regions.find(r=>r.id===id)!.quad!;
      const q=changes.get(id)??target.map(p=>[...p]) as SceneQuad;
      for(const corner of [to,(to+1)%4]){const t=along(target[corner],before[from],before[(from+1)%4]);const p=lerp(after[from],after[(from+1)%4],t);q[corner]=p;queue.push({id,corner,p});}changes.set(id,q);
    }
  }
  if([...changes.values()].some(q=>!validSceneQuad(q,-2,3)))throw Error('这次调整会使相邻平面折叠，请缩小移动距离');
  const moved=regions.map(r=>{const q=changes.get(r.id);if(!q)return r;const base=r.id===next.id?next:r;
    const freshMask=!!base.visibilityMask&&base.visibilityMask!==r.visibilityMask;
    const projectPoint=(p:ScenePoint)=>mapQuad(q,...quadInverse(r.quad!)(p));
    const polygon=!freshMask&&JSON.stringify(base.polygon)===JSON.stringify(r.polygon)?r.polygon.map(projectPoint):base.polygon;
    const holes=!freshMask&&JSON.stringify(base.holes)===JSON.stringify(r.holes)?r.holes.map(h=>h.map(projectPoint)):base.holes;
    return {...base,quad:q,polygon,holes,visibilityMask:freshMask||(polygon===base.polygon&&holes===base.holes)?base.visibilityMask:undefined,manual:true};});
  const project=(id:string,q:SceneQuad):SceneQuad=>{const target=changes.get(id),before=regions.find(r=>r.id===id)?.quad;if(!target||!before)return q;const inv=quadInverse(before);return q.map(p=>{const uv=inv(p);return mapQuad(target,...uv);}) as SceneQuad;};
  return {regions:moved,layers:layers.map(l=>({...l,quad:l.regionId?project(l.regionId,l.quad):l.quad,
    surfacePatches:l.surfacePatches?.map(p=>({...p,quad:project(p.regionId,p.quad)}))}))};
}

/** 由左到右展开相邻竖直面，先在展开图上完整适配，再分别透视投影。 */
export function wrapSceneArtwork(layer:SceneLayer,regions:SceneRegion[],sourceAspect:number,backgroundAspect:number):SceneLayer {
  if(regions.length<2||regions.some(r=>!r.quad))throw Error('请选择至少两个有四角的相邻平面');
  const links=sharedSceneEdges(regions), ordered=[regions.find(r=>!links.some(e=>(e.b===r.id&&e.bi===3)||(e.a===r.id&&e.ai===3)))??regions[0]];
  while(ordered.length<regions.length){const last=ordered[ordered.length-1],edge=links.find(e=>(e.a===last.id&&e.ai===1&&e.bi===3)||(e.b===last.id&&e.bi===1&&e.ai===3));
    const target=edge&&regions.find(r=>r.id===(edge.a===last.id?edge.b:edge.a)&&!ordered.includes(r));if(!target)throw Error('这些面没有形成连续的左右相邻棱线，请先校准共享边缘');ordered.push(target);
  }
  const length=(a:ScenePoint,b:ScenePoint)=>Math.hypot((a[0]-b[0])*backgroundAspect,a[1]-b[1]);
  const spans:ScenePoint[]=[[0,1]];
  for(let i=1;i<ordered.length;i++){const prev=spans[i-1],inv=quadInverse(ordered[i-1].quad!);spans.push([prev[0]+inv(ordered[i].quad![0])[1]*(prev[1]-prev[0]),prev[0]+inv(ordered[i].quad![3])[1]*(prev[1]-prev[0])]);}
  const commonTop=Math.max(...spans.map(p=>p[0])),commonBottom=Math.min(...spans.map(p=>p[1])),height=commonBottom-commonTop;
  if(height<=.01)throw Error('相邻面的共同可贴高度不足');
  const ratios=ordered.map((r,i)=>(r.sizeCm?r.sizeCm[0]/r.sizeCm[1]:(length(r.quad![0],r.quad![1])+length(r.quad![3],r.quad![2]))/(length(r.quad![0],r.quad![3])+length(r.quad![1],r.quad![2])))*(spans[i][1]-spans[i][0]));
  const total=ratios.reduce((a,b)=>a+b,0),ratio=total/height,fw=Math.min(1,sourceAspect/ratio),fh=Math.min(1,ratio/sourceAspect),left=(1-fw)/2,top=commonTop+(1-fh)*height/2;
  let cursor=0;const surfacePatches:NonNullable<SceneLayer['surfacePatches']>=[];
  ordered.forEach((r,i)=>{const width=ratios[i]/total,start=cursor,end=cursor+width;cursor=end;const a=Math.max(start,left),b=Math.min(end,left+fw);if(b-a<1e-8)return;
    const quad=[[a,top],[b,top],[b,top+fh*height],[a,top+fh*height]].map(p=>mapQuad(r.quad!,(p[0]-start)/width,(p[1]-spans[i][0])/(spans[i][1]-spans[i][0]))) as SceneQuad;
    surfacePatches.push({regionId:r.id,quad,uv:[(a-left)/fw,0,(b-left)/fw,1]});});
  return {...layer,mode:'plane',regionId:ordered[0].id,quad:ordered[0].quad!,surfacePatches,preserveArtwork:true,fill:'stretch',crop:[0,0,1,1],repeat:[1,1],offset:[0,0],manual:true,suggestion:undefined};
}
