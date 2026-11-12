import type { AppNode } from '../types';
type Link = { id?: string; source: string; target: string };
export type WorkbenchNodePatch = { id: string; position?: { x: number; y: number }; name?: string; parentId?: string | null; size?: { width: number; height: number } };
export type WorkbenchTransaction = { patches: WorkbenchNodePatch[]; groups?: AppNode[]; removeGroupIds?: string[] };
export type CanvasLayoutRequest = { scope: 'board' | 'selection' | 'task'; nodeIds?: string[]; direction?: 'LR' | 'TB'; gap?: number; names?: Record<string, string>; groupTitle?: string };
const stable = (v: unknown) => JSON.stringify(v, (_k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).filter(([,v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b))) : x);
/** 完整快照用于同步CAS；不向模型返回节点正文。 */
export const workbenchBoardFingerprint = (nodes: readonly AppNode[], edges: readonly Link[]) => stable({ nodes, edges });
const positive = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined;
export function canvasNodeSize(n: AppNode, nodes: readonly AppNode[] = [], path = new Set<string>()): { width: number; height: number } {
  if (path.has(n.id)) throw Error('组层级成环');
  const seen = new Set(path).add(n.id), children = nodes.filter(c => c.parentId === n.id);
  const childSizes = children.map(c => ({ c, size: canvasNodeSize(c, nodes, seen) }));
  const width = positive(n.measured?.width) ?? positive(n.width) ?? positive(n.style?.width) ?? (n.type === 'group' ? Math.max(360, ...childSizes.map(({c,size}) => c.position.x + size.width + 32)) : 320);
  const height = positive(n.measured?.height) ?? positive(n.height) ?? positive(n.style?.height) ?? (n.type === 'group' ? Math.max(260, ...childSizes.map(({c,size}) => c.position.y + size.height + 32)) : ['image','video','imageGen','videoGen','comfy'].includes(n.type ?? '') ? 300 : 220);
  return { width: Math.max(width,...childSizes.map(({c,size}) => c.position.x + size.width + 20)), height: Math.max(height,...childSizes.map(({c,size}) => c.position.y + size.height + 20)) };
}
/** 用户固定、在途和具有像素位置语义的节点必须保留。 */
export function workbenchNodeFixed(n: AppNode): boolean {
  return n.draggable === false || n.data.locked === true || n.data.fixed === true || n.data.layoutLocked === true || ['running','queued','pending','submitting'].includes(String(n.data.status)) || !!n.data.layerGroup || !!n.data.posterJob || !!n.data.posterLayerId || !!n.data.elemMeta || !!n.data.posterText || !!n.data.storyOrder;
}
/** 仅排版创建的普通外壳可复用/解散；特殊组即使沿用此前 ID 也不认领。 */
export const isWorkbenchLayoutGroup = (n: AppNode): boolean => n.type === 'group' && n.id.startsWith('layout_') && !n.data.layerGroup && !n.data.frameless && !n.data.artboard && !n.data.posterJob && !n.data.storyOrder;
const finitePosition = (p: {x:number;y:number}) => Number.isFinite(p.x) && Number.isFinite(p.y) && Math.abs(p.x) <= 1e8 && Math.abs(p.y) <= 1e8;
/** 校验和构造先完成，Store随后只提交一次，不出现半写。 */
export function materializeWorkbenchTransaction(nodes: readonly AppNode[], edges: readonly Link[], t: WorkbenchTransaction): AppNode[] {
  const byId = new Map(nodes.map(n => [n.id,n]));
  if (byId.size !== nodes.length || !Array.isArray(t.patches) || new Set(t.patches.map(p=>p.id)).size !== t.patches.length) throw Error('节点或补丁ID重复');
  const groups = t.groups ?? [];
  if (new Set(groups.map(g=>g.id)).size !== groups.length || groups.some(g => byId.has(g.id) || g.type !== 'group' || g.parentId || !finitePosition(g.position) || !positive(g.width) || !positive(g.height))) throw Error('分区组无效');
  const patch = new Map(t.patches.map(p=>[p.id,p]));
  const removed = new Set(t.removeGroupIds ?? []);
  if (removed.size !== (t.removeGroupIds?.length ?? 0) || [...removed].some(id => !byId.has(id) || !isWorkbenchLayoutGroup(byId.get(id)!) || patch.has(id)) || edges.some(e => removed.has(e.source) || removed.has(e.target))) throw Error('仅可解散没有端口连线的自动分区');
  for (const n of nodes) if (n.parentId && removed.has(n.parentId) && !removed.has(n.id) && (!patch.has(n.id) || !Object.prototype.hasOwnProperty.call(patch.get(n.id), 'parentId') || patch.get(n.id)!.parentId && removed.has(patch.get(n.id)!.parentId!))) throw Error('解散分区必须同时保留并安置全部成员');
  for (const p of [...t.patches, ...[...removed].map(id => ({id}) as WorkbenchNodePatch)]) {
    const node = byId.get(p.id), parent = p.parentId ? byId.get(p.parentId) : undefined;
    if (!node || workbenchNodeFixed(node) || p.position && !finitePosition(p.position) || p.name !== undefined && (!p.name.trim() || p.name.length > 200) || p.parentId !== undefined && p.parentId !== null && (!p.parentId || removed.has(p.parentId) || !groups.some(g=>g.id===p.parentId) && (!parent || !isWorkbenchLayoutGroup(parent) || workbenchNodeFixed(parent))) || p.size && (!isWorkbenchLayoutGroup(node) || !positive(p.size.width) || !positive(p.size.height))) throw Error('节点已固定、在途或布局补丁无效');
    const destinationAncestors=new Set([node.id]);for(let id=parent?.id;id;id=byId.get(id)?.parentId){const destination=byId.get(id);if(!destination||destinationAncestors.has(id))throw Error('目标父组缺失或成环');destinationAncestors.add(id);if(workbenchNodeFixed(destination))throw Error('目标父组具有固定位置语义');}
    const ancestors=new Set([node.id]);for(let parent=node.parentId;parent;){const ancestor=byId.get(parent);if(!ancestor||ancestors.has(parent))throw Error('父组缺失或成环');ancestors.add(parent);if(workbenchNodeFixed(ancestor))throw Error('父组具有固定位置语义');parent=ancestor.parentId;}
    for(const child of nodes)if(workbenchNodeFixed(child)){const seen=new Set<string>();for(let parent=child.parentId;parent;parent=byId.get(parent)?.parentId){if(seen.has(parent))throw Error('父组层级成环');seen.add(parent);if(parent===node.id)throw Error('组内包含固定或在途节点');}}
  }
  const updated=nodes.filter(n=>!removed.has(n.id)).map(n=>{const p=patch.get(n.id);if(!p)return n;const next={...n,...(p.position?{position:{...p.position}}:{}),...(p.parentId?{parentId:p.parentId}:{}),...(p.name!==undefined?{data:{...n.data,[n.type==='group'?'title':'name']:p.name}}:{}),...(p.size?{width:p.size.width,height:p.size.height,style:{...n.style,...p.size},...(n.measured?{measured:{...n.measured,...p.size}}:{})}:{})};if(p.parentId===null)delete next.parentId;return next;});
  const result=[...groups,...updated], finalById=new Map(result.map(n=>[n.id,n]));
  for(const n of result){const seen=new Set([n.id]);for(let parent=n.parentId;parent;parent=finalById.get(parent)?.parentId){if(seen.has(parent)||finalById.get(parent)?.type!=='group')throw Error('分区父组缺失或成环');seen.add(parent);}}
  return result;
}
export function planCanvasLayout(nodes: readonly AppNode[], edges: readonly Link[], q: CanvasLayoutRequest) {
  if(nodes.length>2000)throw Error('画布过大，请选定本次区域');
  const byId=new Map(nodes.map(n=>[n.id,n]));if(byId.size!==nodes.length)throw Error('节点ID不唯一');
  for(const n of nodes){const seen=new Set([n.id]);for(let p=n.parentId;p;){if(seen.has(p)||!byId.has(p))throw Error('组层级不完整或成环');seen.add(p);p=byId.get(p)!.parentId;}}
  const ids=new Set(q.scope==='board'?nodes.map(n=>n.id):q.nodeIds??[]);if([...ids].some(id=>!byId.has(id)))throw Error('请求节点已删除');
  const selected=nodes.filter(n=>ids.has(n.id)&&!(()=>{for(let p=n.parentId;p;p=byId.get(p)?.parentId)if(ids.has(p))return true;return false;})());
  const descendants=(root:string)=>nodes.filter(n=>{for(let id:string|undefined=n.id;id;id=byId.get(id)?.parentId)if(id===root)return true;return false;});
  const fixed=(n:AppNode)=>descendants(n.id).some(workbenchNodeFixed)||(()=>{for(let p=n.parentId;p;p=byId.get(p)?.parentId)if(workbenchNodeFixed(byId.get(p)!))return true;return false;})();
  const movable=selected.filter(n=>!fixed(n)),gap=Math.min(400,Math.max(32,q.gap??80)),direction=q.direction??'LR';
  const patches:WorkbenchNodePatch[]=[],positions=new Map<string,{x:number;y:number}>();
  for(const parent of new Set(movable.map(n=>n.parentId))){
    const members=movable.filter(n=>n.parentId===parent),memberIds=new Set(members.map(n=>n.id)),owner=new Map<string,string>();for(const n of members)for(const c of descendants(n.id))owner.set(c.id,n.id);
    const incoming=new Map(members.map(n=>[n.id,new Set<string>()])),outgoing=new Map(members.map(n=>[n.id,new Set<string>()]));
    for(const e of edges){const a=owner.get(e.source),b=owner.get(e.target);if(a&&b&&a!==b){incoming.get(b)!.add(a);outgoing.get(a)!.add(b);}}
    const ranks=new Map(members.map(n=>[n.id,0])),degree=new Map([...incoming].map(([id,v])=>[id,v.size])),queue=members.filter(n=>!degree.get(n.id)).map(n=>n.id);let count=0;
    while(queue.length){const id=queue.shift()!;count++;for(const next of outgoing.get(id)!){ranks.set(next,Math.max(ranks.get(next)!,ranks.get(id)!+1));degree.set(next,degree.get(next)!-1);if(degree.get(next)===0)queue.push(next);}}
    if(count!==members.length)throw Error('所选连线成环，未改动画布');
    const size=(n:AppNode)=>canvasNodeSize(n,nodes),main=(s:{width:number;height:number})=>direction==='LR'?s.width:s.height;
    const ownerAtParent=(id:string)=>{let node=byId.get(id);while(node&&node.parentId!==parent)node=node.parentId?byId.get(node.parentId):undefined;return node;};
    const mainPosition=(pos:{x:number;y:number})=>direction==='LR'?pos.x:pos.y;
    const base={x:Math.max(parent?32:-1e8,Math.min(...members.map(n=>n.position.x))),y:Math.max(parent?56:-1e8,Math.min(...members.map(n=>n.position.y)))};
    const obstacles=nodes.filter(n=>n.parentId===parent&&!memberIds.has(n.id)).map(n=>({...n.position,...size(n)}));
    const layers=[...new Set(ranks.values())].sort((a,b)=>a-b);let cursor=direction==='LR'?base.x:base.y;
    for(const rank of layers){const layer=members.filter(n=>ranks.get(n.id)===rank).sort((a,b)=>a.position.y-b.position.y||a.position.x-b.position.x||a.id.localeCompare(b.id));
      let cross=direction==='LR'?base.y:base.x;
      for(const n of layer){const sz=size(n);let lower=-Infinity,upper=Infinity;
        for(const e of edges){const source=ownerAtParent(e.source),target=ownerAtParent(e.target);if(!source||!target||source.id===target.id)continue;if(target.id===n.id){const sourcePosition=positions.get(source.id)??(!memberIds.has(source.id)?source.position:undefined);if(sourcePosition)lower=Math.max(lower,mainPosition(sourcePosition)+main(size(source))+gap);}if(source.id===n.id&&!memberIds.has(target.id))upper=Math.min(upper,mainPosition(target.position)-main(sz)-gap);}
        if(lower>upper)throw Error('固定节点的连线方向约束冲突，请缩小布局范围');const anchored=Math.min(upper,Math.max(cursor,lower));let pos=direction==='LR'?{x:anchored,y:cross}:{x:cross,y:anchored};
        for(let tries=0;;tries++){if(tries>nodes.length+members.length)throw Error('布局空间不足');const hit=obstacles.filter(o=>pos.x<o.x+o.width+gap&&pos.x+sz.width+gap>o.x&&pos.y<o.y+o.height+gap&&pos.y+sz.height+gap>o.y);if(!hit.length)break;if(direction==='LR')pos.y=Math.max(...hit.map(o=>o.y+o.height+gap));else pos.x=Math.max(...hit.map(o=>o.x+o.width+gap));}
        positions.set(n.id,pos);obstacles.push({...pos,...sz});cross=(direction==='LR'?pos.y+sz.height:pos.x+sz.width)+gap;
      }cursor=Math.max(...layer.map(n=>mainPosition(positions.get(n.id)!)+main(size(n))))+gap;
    }
    if(parent){const bounds=canvasNodeSize(byId.get(parent)!,nodes);for(const n of members){const pos=positions.get(n.id)!,sz=size(n);if(pos.x<0||pos.y<0||pos.x+sz.width>bounds.width||pos.y+sz.height>bounds.height)throw Error('组内空间不足，请选中父组整体排版');}}
  }
  for(const n of movable){const position=positions.get(n.id)!;const name=q.names?.[n.id];if(position.x!==n.position.x||position.y!==n.position.y||name!==undefined)patches.push({id:n.id,position,...(name!==undefined?{name}:{})});}
  if(q.names&&Object.keys(q.names).some(id=>!movable.some(n=>n.id===id)))throw Error('命名范围含未请求或固定节点');
  const transaction:WorkbenchTransaction={patches};
  if(q.groupTitle){if(!movable.length||movable.some(n=>n.parentId||n.type==='group'))throw Error('新分区仅支持同层顶级普通节点，请保留既有组');const x=Math.min(...movable.map(n=>positions.get(n.id)!.x))-32,y=Math.min(...movable.map(n=>positions.get(n.id)!.y))-56,id=`layout_${crypto.randomUUID().replace(/-/g,'')}`;
    const width=Math.max(...movable.map(n=>positions.get(n.id)!.x+canvasNodeSize(n,nodes).width))-x+32,height=Math.max(...movable.map(n=>positions.get(n.id)!.y+canvasNodeSize(n,nodes).height))-y+32;
    const obstacles=nodes.filter(n=>!n.parentId&&!movable.some(m=>m.id===n.id)).map(n=>({...n.position,...canvasNodeSize(n,nodes)}));let groupPosition={x,y};
    for(let tries=0;;tries++){if(tries>obstacles.length)throw Error('新分区无法避开非成员，未改动画布');const hits=obstacles.filter(o=>groupPosition.x<o.x+o.width+gap&&groupPosition.x+width+gap>o.x&&groupPosition.y<o.y+o.height+gap&&groupPosition.y+height+gap>o.y);if(!hits.length)break;if(direction==='LR')groupPosition.y=Math.max(...hits.map(o=>o.y+o.height+gap));else groupPosition.x=Math.max(...hits.map(o=>o.x+o.width+gap));}
    transaction.groups=[{id,type:'group',position:groupPosition,width,height,style:{width,height},data:{status:'idle',title:q.groupTitle}}];transaction.patches=movable.map(n=>({id:n.id,position:{x:positions.get(n.id)!.x-x,y:positions.get(n.id)!.y-y},parentId:id,...(q.names?.[n.id]!==undefined?{name:q.names[n.id]}:{})}));
  }
  materializeWorkbenchTransaction(nodes,edges,transaction);
  return {transaction,summary:{scope:q.scope,direction,moved:transaction.patches.length,skipped:selected.filter(n=>fixed(n)).map(n=>n.id),groupsCreated:transaction.groups?.length??0}};
}
