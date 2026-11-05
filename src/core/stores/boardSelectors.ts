import {useMemo} from 'react';
import type {useBoard} from './boardStore';
import type {AppNode} from '../types';
type BoardHook=typeof useBoard;

// 只给已有 data 引用编号；不序列化图片，也不持有已替换的历史数据。
const references=new WeakMap<object,number>();let sequence=0;
const reference=(value:object)=>{let id=references.get(value);if(id===undefined){id=++sequence;references.set(value,id);}return id;};
const contents=new WeakMap<AppNode[],string>();
export function boardContentSignature(nodes:AppNode[]):string{
 let signature=contents.get(nodes);
 if(signature===undefined){signature=JSON.stringify(nodes.map(n=>[n.id,n.type,n.parentId,reference(n.data),!!n.selected,!!n.hidden]));contents.set(nodes,signature);}
 return signature;
}

/** 内容面板不订阅 position；点击定位等事件仍应读取 getState() 的实时坐标。 */
export function useBoardContentNodes(store:BoardHook,enabled=true):AppNode[]{
 const signature=store(s=>enabled?boardContentSignature(s.nodes):'');
 return useMemo(()=>enabled?store.getState().nodes:[],[store,signature,enabled]);
}

type Edges=ReturnType<typeof useBoard.getState>['edges'];
type InputIndex={nodes:Map<string,AppNode>;members:Map<string,AppNode[]>;incoming:Map<string,Edges>;outgoing:Map<string,Edges>;versions:Map<string,string>};
const inputs=new WeakMap<AppNode[],WeakMap<Edges,InputIndex>>();
function inputIndex(nodes:AppNode[],edges:Edges):InputIndex{
 let byEdges=inputs.get(nodes);if(!byEdges){byEdges=new WeakMap();inputs.set(nodes,byEdges);}
 let index=byEdges.get(edges);if(index)return index;
 index={nodes:new Map(nodes.map(n=>[n.id,n])),members:new Map(),incoming:new Map(),outgoing:new Map(),versions:new Map()};
 for(const n of nodes)if(n.parentId){const list=index.members.get(n.parentId)??[];list.push(n);index.members.set(n.parentId,list);}
 for(const list of index.members.values())list.sort((a,b)=>a.position.y-b.position.y||a.position.x-b.position.x);
 const absolute=(id:string)=>{const n=index!.nodes.get(id),p=n?.parentId?index!.nodes.get(n.parentId):undefined;return n?{x:n.position.x+(p?.position.x??0),y:n.position.y+(p?.position.y??0)}:undefined;};
 for(const e of edges){for(const [map,id] of [[index.incoming,e.target],[index.outgoing,e.source]] as const){const list=map.get(id)??[];list.push(e);map.set(id,list);}}
 // 与 runner.orderedInEdges 同序：坐标只用于顺序比较，签名不包含坐标值。
 for(const list of index.incoming.values())list.sort((a,b)=>{const pa=absolute(a.source),pb=absolute(b.source);return pa&&pb?pa.y-pb.y||pa.x-pb.x:0;});
 byEdges.set(edges,index);return index;
}

export function boardInputSignature(nodes:AppNode[],edges:Edges,id:string,siblings=false):string{
 const index=inputIndex(nodes,edges),key=JSON.stringify([id,siblings]),cached=index.versions.get(key);if(cached!==undefined)return cached;
 const rows:unknown[]=[],seen=new Set<string>();
 const visit=(id:string)=>{
  const n=index.nodes.get(id);if(!n||seen.has(id))return;seen.add(id);
  rows.push([n.id,n.type,n.parentId,reference(n.data)]);
  if(n.type==='group'){const members=index.members.get(id)??[];rows.push(['members',id,members.map(n=>n.id)]);for(const member of members)visit(member.id);}
  for(const e of index.incoming.get(id)??[]){rows.push([e.id,e.source,e.target,e.sourceHandle,e.targetHandle]);visit(e.source);}
 };
 visit(id);
 if(siblings)for(const e of index.outgoing.get(id)??[]){rows.push([e.id,e.target,e.sourceHandle,e.targetHandle]);visit(e.target);}
 const signature=JSON.stringify(rows);index.versions.set(key,signature);return signature;
}

/** 上游内容、连线及阅读顺序变化才更新；同序移动不使每个节点实例重算。 */
export function useBoardInputVersion(store:BoardHook,id:string,siblings=false):string{
 return store(s=>boardInputSignature(s.nodes,s.edges,id,siblings));
}
