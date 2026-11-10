import type { AppNode } from '../types';
import {agentFingerprint as fp} from './fingerprint';
import { planCanvasLayout,materializeWorkbenchTransaction,workbenchNodeFixed,canvasNodeSize,type WorkbenchTransaction } from './canvasLayout';
import { requiredSectionsFor,semanticTitlesFor,semanticWorldBounds,semanticBoxesOverlap,ungroupedProcessNodeIds,type SemanticCategory,type SemanticClassification,type SemanticSection,type SemanticSectionSource } from './semanticCanvasSections';

/** 先复用旧DAG做组内相对布局，再仅移动普通分区外壳；原边/内容/旧组内部成员始终不改。 */
export function planSemanticCanvasLayout(nodes:readonly AppNode[],edges:readonly {id?:string;source:string;target:string}[],c:SemanticClassification,options:{direction?:'LR'|'TB';gap?:number},nonce:()=>string){
  const required=requiredSectionsFor(c.profile,c.sectionDefinitions),titles=semanticTitlesFor(c.profile,c.sectionDefinitions),gap=Math.min(400,Math.max(32,options.gap??80)),direction=options.direction??c.direction??'LR',byId=new Map(nodes.map(n=>[n.id,n]));
  const descendants=(id:string)=>nodes.filter(n=>{for(let p: string|undefined=n.id;p;p=byId.get(p)?.parentId)if(p===id)return true;return false;});
  const roots=nodes.filter(n=>!n.parentId),units=new Map<SemanticCategory,AppNode[]>(),unmet=[...c.unmet],preserved:string[]=[],processNodeIds=ungroupedProcessNodeIds(c);
  if(processNodeIds?.some(id=>byId.get(id)?.parentId))unmet.push('过程记录已在既有组内；为保留原组，请先手动移出过程记录再排版');
  if(c.direction&&options.direction&&c.direction!==options.direction)unmet.push('排版方向与冻结要求的方位词冲突，未改动画布');
  for(const root of roots){const tree=descendants(root.id),meaningful=[...new Set(c.members.filter(m=>tree.some(n=>n.id===m.nodeId)&&(m.category!=='records'||c.profile==='custom'&&c.unmappedNodeIds?.includes(m.nodeId))).map(m=>m.category))];
    if(meaningful.length>1||processNodeIds?.length&&meaningful.length&&tree.some(n=>processNodeIds.includes(n.id))){unmet.push(`既有组${root.id}混合真实类别或过程记录，保留原组未拆分`);continue;}const category=meaningful[0]??'records';
    if(tree.some(workbenchNodeFixed)){preserved.push(root.id);if(category!=='records'||c.profile==='custom'&&tree.some(n=>c.unmappedNodeIds?.includes(n.id)))unmet.push(`${titles[category]}含固定/运行/像素语义节点，不能移动或改父组`);continue;}
    if(!c.members.some(m=>tree.some(n=>n.id===m.nodeId))){preserved.push(root.id);continue;}units.set(category,[...(units.get(category)??[]),root]);
  }
  for(const category of required)if(!(units.get(category)?.length))unmet.push(`${titles[category]}没有可安全归组的真实成员`);
  if(unmet.length)return{satisfied:false as const,unmet:[...new Set(unmet)],preserved};
  const base=planCanvasLayout(nodes,edges,{scope:'selection',nodeIds:[...units.values()].flat().map(n=>n.id),direction,gap}),virtual=materializeWorkbenchTransaction(nodes,edges,base.transaction),mutable=virtual.map(n=>({...n,position:{...n.position}})),groups:AppNode[]=[],sections:SemanticSection[]=[];
  for(const category of [...required,...(processNodeIds?[]:['records' as const])]){const roots=units.get(category)??[];if(!roots.length)continue;const ids=new Set(roots.map(n=>n.id)),selected=mutable.filter(n=>ids.has(n.id)),minX=Math.min(...selected.map(n=>n.position.x)),minY=Math.min(...selected.map(n=>n.position.y)),x=minX-32,y=minY-56;
    const width=Math.max(...selected.map(n=>n.position.x+canvasNodeSize(n,mutable).width))-x+32,height=Math.max(...selected.map(n=>n.position.y+canvasNodeSize(n,mutable).height))-y+32,id='layout_'+nonce().replace(/-/g,'');
    if(nodes.some(n=>n.id===id)||groups.some(g=>g.id===id))throw Error('新分区ID冲突');const group:AppNode={id,type:'group',position:{x,y},width,height,style:{width,height},data:{status:'idle',title:titles[category]}};
    for(const n of selected){n.parentId=id;n.position={x:n.position.x-x,y:n.position.y-y};}groups.push(group);
    const nodeIds=c.members.filter(m=>m.category===category&&roots.some(root=>descendants(root.id).some(n=>n.id===m.nodeId))).map(m=>m.nodeId).sort();
    sections.push({category,title:titles[category],nodeIds,unitIds:[...ids].sort(),groupId:id,bounds:{x,y,width,height}});
  }
  const processRoots=processNodeIds?(units.get('records')??[]):[],processRootIds=new Set(processRoots.map(n=>n.id));
  const fixed=mutable.filter(n=>!n.parentId&&!processRootIds.has(n.id)),obstacles=fixed.map(n=>semanticWorldBounds(n,mutable)),origin={x:Math.min(0,...nodes.filter(n=>!n.parentId).map(n=>n.position.x)),y:Math.min(0,...nodes.filter(n=>!n.parentId).map(n=>n.position.y))};let cursor=direction==='LR'?origin.x:origin.y;
  for(let i=0;i<groups.length;i++){const g=groups[i],row=sections[i],b={x:direction==='LR'?cursor:origin.x,y:direction==='LR'?origin.y:cursor,width:g.width!,height:g.height!};
    for(let tries=0;;tries++){if(tries>nodes.length+groups.length)throw Error('分区无法避开保留障碍');const hits=obstacles.filter(o=>semanticBoxesOverlap({...b,width:b.width+gap,height:b.height+gap},o));if(!hits.length)break;if(direction==='LR')b.y=Math.max(...hits.map(h=>h.y+h.height+gap));else b.x=Math.max(...hits.map(h=>h.x+h.width+gap));}
    g.position={x:b.x,y:b.y};row.bounds=b;obstacles.push(b);cursor=(direction==='LR'?b.x+b.width:b.y+b.height)+gap;
  }
  // 过程节点整齐排在成果分区的末侧，既有组只整体移动，不拆组。
  let processCross=direction==='LR'?origin.y:origin.x;
  for(const root of processRoots){const n=mutable.find(v=>v.id===root.id)!,size=canvasNodeSize(n,mutable),b={x:direction==='LR'?cursor:processCross,y:direction==='LR'?processCross:cursor,...size};
    for(let tries=0;;tries++){if(tries>nodes.length+groups.length)throw Error('过程节点无法避开保留障碍');const hits=obstacles.filter(o=>semanticBoxesOverlap({...b,width:b.width+gap,height:b.height+gap},o));if(!hits.length)break;if(direction==='LR')b.y=Math.max(...hits.map(h=>h.y+h.height+gap));else b.x=Math.max(...hits.map(h=>h.x+h.width+gap));}
    n.position={x:b.x,y:b.y};obstacles.push(b);processCross=(direction==='LR'?b.y+b.height:b.x+b.width)+gap;
  }
  if(processNodeIds?.length){const boxes=processNodeIds.map(id=>semanticWorldBounds(mutable.find(n=>n.id===id)!,mutable));
    if(boxes.some(b=>direction==='LR'?b.x<cursor:b.y<cursor)||boxes.some((a,i)=>boxes.some((b,j)=>i<j&&semanticBoxesOverlap(a,b))))return{satisfied:false as const,unmet:['固定或保留的过程记录无法在成果分区同侧安全排开'],preserved};
  }
  const patches=mutable.flatMap(n=>{const old=byId.get(n.id)!;return n.position.x===old.position.x&&n.position.y===old.position.y&&n.parentId===old.parentId?[]:[{id:n.id,position:n.position,...(n.parentId?{parentId:n.parentId}:{})}];}),transaction:WorkbenchTransaction={groups,patches};
  materializeWorkbenchTransaction(nodes,edges,transaction);
  const source:SemanticSectionSource={schemaVersion:1,runId:c.runId,sourceStamp:c.sourceStamp,originalNodeIds:c.originalNodeIds,edgesFingerprint:fp(edges),dataFingerprint:fp(nodes.map(n=>({id:n.id,data:n.data})).sort((a,b)=>a.id.localeCompare(b.id))),...(c.sectionText?{text:c.sectionText,deliverableIds:c.sectionDeliverableIds}:{}),...(c.unmappedNodeIds?{unmappedNodeIds:c.unmappedNodeIds}:{}),...(processNodeIds?{processNodeIds}:{})};
  return{satisfied:true as const,transaction,sections,source,summary:{scope:'board' as const,direction,moved:patches.length,skipped:preserved,groupsCreated:groups.length,preservedGroupInternals:true,edgePolicy:'原DAG边原样保留；分区之间不重接边或声称全部连线单向'} };
}
