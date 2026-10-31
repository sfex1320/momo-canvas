import type {AppNode} from '../types';
/** 组连线展开为其余成员连线，移除一个来源时不误删整组其它素材。 */
export function sceneDisconnectPlan(nodes:AppNode[],edges:{id:string;source:string;target:string}[],target:string,source:string){
  const descendants=(id:string,seen=new Set<string>()):string[]=>{if(seen.has(id))return [];seen.add(id);const n=nodes.find(n=>n.id===id);return n?.type==='group'?nodes.filter(n=>n.parentId===id).flatMap(n=>descendants(n.id,seen)):[id];};
  const remove=edges.filter(e=>e.target===target&&descendants(e.source).includes(source));
  const remaining=new Set(edges.filter(e=>e.target===target&&!remove.includes(e)).map(e=>e.source));
  const reconnect=[...new Set(remove.flatMap(e=>descendants(e.source)).filter(id=>id!==source&&!remaining.has(id)))];
  return {remove:remove.map(e=>e.id),reconnect};
}
