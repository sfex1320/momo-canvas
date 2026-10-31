import type {NodeChange} from '@xyflow/react';
import type {AppNode,PosterLayer} from '../types';

type Member={id:string;name?:string;role:string;productId?:string};
/** 归属只指向主体，禁止链式归属、环及把环境背景绑定到产品。 */
export function productLinkErrors(layers:Member[]){
 return layers.flatMap(l=>l.productId===undefined?[]:
  typeof l.productId!=='string'||!l.productId||!['decoration','logo'].includes(l.role)||!layers.some(p=>p.id===l.productId&&p.role==='subject'&&!p.productId)
   ?[`「${l.name??l.id}」的产品归属无效：附属层只能关联现有主体`]:[]);
}

/** PSD 图层链接不改变层序，适用于投影在下、光晕/花饰在上的交错结构。 */
export function productLinkNumbers(layers:Member[]){
 const result=new Map<string,number>();let index=0;
 for(const root of layers.filter(l=>l.role==='subject'&&!l.productId)){
  const members=layers.filter(l=>l.productId===root.id&&['decoration','logo'].includes(l.role));
  if(!members.length)continue;
  result.set(root.id,++index);for(const l of members)result.set(l.id,index);
 }return result;
}

export function moveProductLayers<T extends Pick<PosterLayer,'id'|'role'|'box'|'productId'>>(layers:T[],id:string,dx:number,dy:number):T[]{
 if(!Number.isFinite(dx)||!Number.isFinite(dy))throw Error('产品位置必须是有效数字');
 const target=layers.find(l=>l.id===id);if(!target)return layers;
 const root=target.productId??(target.role==='subject'?target.id:undefined);
 return layers.map(l=>l.id===id||(root&&(l.id===root||l.productId===root))?{...l,box:[Number((l.box[0]+dx).toFixed(12)),Number((l.box[1]+dy).toFixed(12)),l.box[2],l.box[3]] as PosterLayer['box']}:l);
}

/** 画布卡片布局联动；海报内部排版坐标仍由元素面板统一调整。 */
export function expandProductMoves(nodes:AppNode[],changes:NodeChange<AppNode>[]):NodeChange<AppNode>[]{
 const result=[...changes],explicit=new Set(changes.filter(c=>c.type==='position').map(c=>c.id));
 const handled=new Set<string>();
 for(const c of changes){
  if(c.type!=='position'||!c.position)continue;
  const n=nodes.find(n=>n.id===c.id),product=n?.data.posterProductId;
  if(!n?.parentId||typeof product!=='string')continue;
  const key=JSON.stringify([n.parentId,product]);if(handled.has(key))continue;handled.add(key);
  const dx=c.position.x-n.position.x,dy=c.position.y-n.position.y;
  for(const other of nodes)if(other.parentId===n.parentId&&other.data.posterProductId===product&&!explicit.has(other.id)){
   result.push({type:'position',id:other.id,position:{x:other.position.x+dx,y:other.position.y+dy},dragging:c.dragging});explicit.add(other.id);
  }
 }return result;
}
