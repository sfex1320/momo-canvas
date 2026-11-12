type Point = {x:number;y:number};
type Box = Point & {width:number;height:number};
type Row = {groupId:string;bounds:Box};
export type SemanticSectionLink = {source:string;target:string;sourceOffset:Point;targetOffset:Point};
const overlap=(a:Box,b:Box)=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y;

/** 线段与矩形内部相交；只接触边界不算穿过。 */
function crosses(a:Point,b:Point,r:Box):boolean{
  let low=0,high=1;
  for(const [v,d,min,max] of [[a.x,b.x-a.x,r.x,r.x+r.width],[a.y,b.y-a.y,r.y,r.y+r.height]]){
    if(Math.abs(d)<1e-9){if(v<=min||v>=max)return false;continue;}
    const u=(min-v)/d,vv=(max-v)/d;low=Math.max(low,Math.min(u,vv));high=Math.min(high,Math.max(u,vv));
  }
  return low+1e-8<high&&high>0&&low<1;
}

/** 缩合强连通分区；分量和分量内成员都以原文次序为准，不依赖连线的存储顺序。 */
function sectionComponents(ids:readonly string[],links:readonly SemanticSectionLink[]){
  const order=new Map(ids.map((id,i)=>[id,i])),outgoing=new Map(ids.map(id=>[id,new Set<string>()]));
  for(const e of links)if(e.source!==e.target&&outgoing.has(e.source)&&outgoing.has(e.target))outgoing.get(e.source)!.add(e.target);
  const indexes=new Map<string,number>(),low=new Map<string,number>(),stack:string[]=[],active=new Set<string>(),components:string[][]=[];
  const visit=(id:string)=>{
    indexes.set(id,indexes.size);low.set(id,indexes.get(id)!);stack.push(id);active.add(id);
    for(const next of [...outgoing.get(id)!].sort((a,b)=>order.get(a)!-order.get(b)!)){
      if(!indexes.has(next)){visit(next);low.set(id,Math.min(low.get(id)!,low.get(next)!));}
      else if(active.has(next))low.set(id,Math.min(low.get(id)!,indexes.get(next)!));
    }
    if(low.get(id)===indexes.get(id)){const members:string[]=[];let next:string;do{next=stack.pop()!;active.delete(next);members.push(next);}while(next!==id);components.push(members.sort((a,b)=>order.get(a)!-order.get(b)!));}
  };
  for(const id of ids)if(!indexes.has(id))visit(id);
  components.sort((a,b)=>order.get(a[0])!-order.get(b[0])!);
  const owner=new Map(components.flatMap((members,i)=>members.map(id=>[id,i] as const))),incoming=components.map(()=>new Set<number>()),next=components.map(()=>new Set<number>());
  for(const e of links){const a=owner.get(e.source),b=owner.get(e.target);if(a!==undefined&&b!==undefined&&a!==b){incoming[b].add(a);next[a].add(b);}}
  return{components,owner,incoming,next,order};
}

/** 同深度共列；环内优先同列，向前跨区线需避挡时再展开为相邻列。回连线只提示，不阻止排版。 */
export function placeSemanticSections(rows:readonly Row[],links:readonly SemanticSectionLink[],direction:'LR'|'TB',gap:number,origin:Point,obstacles:readonly Box[]){
  const ids=rows.map(r=>r.groupId),graph=sectionComponents(ids,links),hasCycles=graph.components.some(c=>c.length>1);
  const main=(b:Box)=>direction==='LR'?b.width:b.height,cross=(b:Box)=>direction==='LR'?b.height:b.width;
  const blocked=(boxes:Box[])=>{
    const byId=new Map(ids.map((id,i)=>[id,boxes[i]])),center=(b:Box)=>({x:b.x+b.width/2,y:b.y+b.height/2});
    let forward=false,internalForward=false,backLinks=0;
    for(const e of links){const a=byId.get(e.source),b=byId.get(e.target);if(!a||!b||a===b)continue;
      const start={x:a.x+e.sourceOffset.x,y:a.y+e.sourceOffset.y},end={x:b.x+e.targetOffset.x,y:b.y+e.targetOffset.y};
      if(!boxes.some(c=>c!==a&&c!==b&&(crosses(center(a),center(b),c)||crosses(start,end,c))))continue;
      const internal=graph.owner.get(e.source)===graph.owner.get(e.target);
      // 只放宽同一闭合引用链中逆原文顺序的回边；每条原边只计一次。
      if(internal&&graph.order.get(e.source)!>graph.order.get(e.target)!)backLinks++;
      else{forward=true;internalForward||=internal;}
    }
    return{forward,internalForward,backLinks};
  };
  for(const expanded of hasCycles?[false,true]:[false]){
    const starts=graph.components.map(()=>0),degree=graph.incoming.map(s=>s.size),queue=degree.flatMap((d,i)=>d?[]:[i]);
    while(queue.length){const i=queue.shift()!;for(const j of graph.next[i]){starts[j]=Math.max(starts[j],starts[i]+(expanded?graph.components[i].length:1));if(!--degree[j])queue.push(j);}}
    const ranks=new Map(graph.components.flatMap((members,i)=>members.map((id,j)=>[id,starts[i]+(expanded?j:0)] as const))),depths=[...new Set(ranks.values())].sort((a,b)=>a-b);
    // 成环分区作为连续的一组堆叠，避免不相干的同层分区夹进闭合引用链。
    const ordered=hasCycles?graph.components.flat().map(id=>ids.indexOf(id)):rows.map((_,i)=>i);
    const maxSpan=Math.max(...depths.map(rank=>rows.filter(r=>ranks.get(r.groupId)===rank).reduce((total,r)=>total+cross(r.bounds)+gap,0)),0);
    // 先用紧凑布局。多分支只增大列间距；跨列捷径仍穿框时才错开中间列。
    // 每次从同一原点重算，不累加上次排版的位置，保证重复排版稳定。
    for(let attempt=0;attempt<24;attempt++){
    const spacing=gap*2**Math.min(attempt,16),curve=attempt<6?0:maxSpan*2**(1+Math.floor((attempt-6)/6));
    const boxes=rows.map(r=>({...r.bounds}));let cursor=direction==='LR'?origin.x:origin.y;
    for(const rank of depths){let offset=(direction==='LR'?origin.y:origin.x)+curve*rank*rank;
      for(const i of ordered)if(ranks.get(rows[i].groupId)===rank){boxes[i]={...boxes[i],x:direction==='LR'?cursor:offset,y:direction==='LR'?offset:cursor};offset+=cross(boxes[i])+gap;}
      cursor+=Math.max(...rows.filter(r=>ranks.get(r.groupId)===rank).map(r=>main(r.bounds)))+spacing;
    }
    const hits=blocked(boxes);
    if(hits.forward){if(!expanded&&hits.internalForward)break;continue;}
    // 保留节点只使整套分区沿副轴平移，不打乱同列顺序或破坏已通过的连线检查。
    for(let tries=0;;tries++){
      if(tries>obstacles.length*boxes.length)throw Error('分区无法避开保留节点');
      const hits=obstacles.flatMap(o=>boxes.filter(b=>overlap({...b,width:b.width+gap,height:b.height+gap},o)).map(b=>({o,b})));
      if(!hits.length)return{boxes,hasCycles,unavoidableBackLinks:blocked(boxes).backLinks};
      const shift=Math.max(...hits.map(({o,b})=>direction==='LR'?o.y+o.height+gap-b.y:o.x+o.width+gap-b.x));
      for(const b of boxes)if(direction==='LR')b.y+=shift;else b.x+=shift;
    }
    }
  }
  throw Error('连线无法避开其他分区，请缩小排版范围');
}
