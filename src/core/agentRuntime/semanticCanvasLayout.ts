import type { AppNode } from '../types';
import {agentFingerprint as fp} from './fingerprint';
import {planCanvasLayout,materializeWorkbenchTransaction,workbenchNodeFixed,isWorkbenchLayoutGroup,canvasNodeSize,type WorkbenchTransaction,type WorkbenchNodePatch} from './canvasLayout';
import {requiredCanvasSectionsFor,semanticTitlesFor,semanticWorldBounds,semanticBoxesOverlap,ungroupedProcessNodeIds,type SemanticCategory,type SemanticClassification,type SemanticSection,type SemanticSectionSource} from './semanticCanvasSections';
import {placeSemanticSections,type SemanticSectionLink} from './semanticSectionPlacement';

type Link={id?:string;source:string;target:string};
// 浏览器实测：组头 46px、成员标题上伸 30px、悬停工具条上伸 46px，另留边框和 11px 间隔。
const SECTION_INSET={left:32,top:104,bottom:32,right:32};

/** 只移除自动外壳；解组时先转回同一父层坐标，成员绝对位置保持不变。 */
export function normalizeSemanticLayoutGroups(nodes:readonly AppNode[],edges:readonly Link[],c:SemanticClassification){
  planCanvasLayout(nodes,edges,{scope:'selection',nodeIds:[]});
  let current=nodes.map(n=>({...n,position:{...n.position}}));const removed:string[]=[],process=ungroupedProcessNodeIds(c),processSet=new Set(process),byId=()=>new Map(current.map(n=>[n.id,n]));
  const tree=(id:string)=>{const by=byId();return current.filter(n=>{for(let p:string|undefined=n.id;p;p=by.get(p)?.parentId)if(p===id)return true;return false;});};
  const categories=(id:string)=>{const ids=new Set(tree(id).map(n=>n.id));return [...new Set(c.members.filter(m=>ids.has(m.nodeId)).map(m=>m.category))];};
  const managed=(n:AppNode)=>{if(!isWorkbenchLayoutGroup(n)||tree(n.id).some(workbenchNodeFixed))return false;const by=byId();for(let p=n.parentId;p;p=by.get(p)?.parentId)if(!isWorkbenchLayoutGroup(by.get(p)!)||workbenchNodeFixed(by.get(p)!))return false;return true;};
  const safe=(n:AppNode)=>managed(n)&&!edges.some(e=>e.source===n.id||e.target===n.id);
  const dissolve=(g:AppNode)=>{for(const n of current)if(n.parentId===g.id){n.position={x:n.position.x+g.position.x,y:n.position.y+g.position.y};if(g.parentId)n.parentId=g.parentId;else delete n.parentId;}current=current.filter(n=>n.id!==g.id);removed.push(g.id);};
  for(;;){const outer=current.find(g=>safe(g)&&current.filter(n=>n.parentId===g.id).length===1&&current.some(n=>n.parentId===g.id&&managed(n)&&n.data.title===g.data.title)&&categories(g.id).length<=1);if(!outer)break;dissolve(outer);}
  if(process)for(const g of [...current])if(current.includes(g)&&safe(g)&&tree(g.id).filter(n=>n.type!=='group').every(n=>processSet.has(n.id)))dissolve(g);
  const reusable=new Map<SemanticCategory,string>();
  for(const g of [...current])if(!g.parentId&&managed(g)){const cats=categories(g.id);if(cats.length!==1)continue;const category=cats[0];if(!reusable.has(category))reusable.set(category,g.id);else if(safe(g))dissolve(g);}
  // 同类别的重复自动外壳也收敛；用户组中的成员从不展开。
  for(const g of [...current])if(g.parentId&&safe(g)&&categories(g.id).length===1&&reusable.has(categories(g.id)[0]))dissolve(g);
  return{nodes:current,removeGroupIds:removed,reusable};
}

/** 复用自动分区、保留用户组内部，并按成员真实连线决定分区列。 */
export function planSemanticCanvasLayout(nodes:readonly AppNode[],edges:readonly Link[],c:SemanticClassification,options:{direction?:'LR'|'TB';gap?:number},nonce:()=>string){
  const required=requiredCanvasSectionsFor(c),titles=semanticTitlesFor(c.profile,c.sectionDefinitions),gap=Math.min(400,Math.max(32,options.gap??80)),direction=options.direction??c.direction??'LR',original=new Map(nodes.map(n=>[n.id,n]));
  const normalized=normalizeSemanticLayoutGroups(nodes,edges,c),mutable=normalized.nodes,byId=new Map(mutable.map(n=>[n.id,n])),unmet=[...c.unmet],preserved:string[]=[],processNodeIds=ungroupedProcessNodeIds(c),units=new Map<SemanticCategory,AppNode[]>();
  const descendants=(id:string)=>mutable.filter(n=>{for(let p:string|undefined=n.id;p;p=byId.get(p)?.parentId)if(p===id)return true;return false;});
  if(processNodeIds?.some(id=>byId.get(id)?.parentId))unmet.push('过程记录已在既有组内；为保留原组，请先手动移出过程记录再排版');
  if(c.direction&&options.direction&&c.direction!==options.direction)unmet.push('排版方向与冻结要求的方位词冲突，未改动画布');
  for(const root of mutable.filter(n=>!n.parentId)){
    const tree=descendants(root.id),ids=new Set(tree.map(n=>n.id)),meaningful=[...new Set(c.members.filter(m=>ids.has(m.nodeId)&&(m.category!=='records'||c.profile==='custom'&&c.unmappedNodeIds?.includes(m.nodeId))).map(m=>m.category))];
    if(meaningful.length>1||processNodeIds?.length&&meaningful.length&&tree.some(n=>processNodeIds.includes(n.id))){unmet.push(`既有组${root.id}混合真实类别或过程记录，保留原组未拆分`);continue;}
    const category=meaningful[0]??'records';
    if(tree.some(workbenchNodeFixed)){preserved.push(root.id);if(category!=='records'||c.profile==='custom'&&tree.some(n=>c.unmappedNodeIds?.includes(n.id)))unmet.push(`${titles[category]}含固定/运行/像素语义节点，不能移动或改父组`);continue;}
    if(!c.members.some(m=>ids.has(m.nodeId))){preserved.push(root.id);continue;}
    if(isWorkbenchLayoutGroup(root)&&normalized.reusable.get(category)!==root.id){unmet.push(`${titles[category]}的旧分区仍有连线，无法安全合并，未改动画布`);continue;}
    const members=normalized.reusable.get(category)===root.id?mutable.filter(n=>n.parentId===root.id):[root];
    if(members.some(isWorkbenchLayoutGroup)){unmet.push(`${titles[category]}的内层分区仍有连线，无法安全解组，未改动画布`);continue;}
    units.set(category,[...(units.get(category)??[]),...members]);
  }
  for(const category of required)if(!units.get(category)?.length)unmet.push(`${titles[category]}没有可安全归组的真实成员`);
  if(unmet.length)return{satisfied:false as const,unmet:[...new Set(unmet)],preserved};
  const groups:AppNode[]=[],sections:SemanticSection[]=[],reused=new Set<string>();
  for(const category of [...required,...(processNodeIds?[]:['records'])]){
    const roots=units.get(category)??[];if(!roots.length)continue;
    const ids=new Set(roots.flatMap(n=>descendants(n.id).map(n=>n.id))),rootIds=new Set(roots.map(n=>n.id));
    const scratch=mutable.filter(n=>ids.has(n.id)).map(n=>{const copy={...n,position:{...n.position}};if(rootIds.has(n.id)){const b=semanticWorldBounds(n,mutable);copy.position={x:b.x,y:b.y};delete copy.parentId;}return copy;});
    const localEdges=edges.filter(e=>ids.has(e.source)&&ids.has(e.target)),local=planCanvasLayout(scratch,localEdges,{scope:'selection',nodeIds:[...rootIds],direction,gap}),laid=materializeWorkbenchTransaction(scratch,localEdges,local.transaction),selected=laid.filter(n=>rootIds.has(n.id));
    const minX=Math.min(...selected.map(n=>n.position.x)),minY=Math.min(...selected.map(n=>n.position.y)),width=Math.max(...selected.map(n=>n.position.x-minX+canvasNodeSize(n,laid).width))+SECTION_INSET.left+SECTION_INSET.right,height=Math.max(...selected.map(n=>n.position.y-minY+canvasNodeSize(n,laid).height))+SECTION_INSET.top+SECTION_INSET.bottom;
    const existing=normalized.reusable.get(category),id=existing??'layout_'+nonce().replace(/-/g,'');
    if(!existing&&(original.has(id)||groups.some(g=>g.id===id)))throw Error('新分区ID冲突');
    let g:AppNode;if(existing){g=byId.get(existing)!;reused.add(existing);g.width=width;g.height=height;g.style={...g.style,width,height};if(g.measured)g.measured={...g.measured,width,height};g.data={...g.data,title:titles[category]};}else{g={id,type:'group',position:{x:0,y:0},width,height,style:{width,height},data:{status:'idle',title:titles[category]}};groups.push(g);}
    g.position={x:0,y:0};
    for(const root of selected){const n=byId.get(root.id)!;n.parentId=id;n.position={x:root.position.x-minX+SECTION_INSET.left,y:root.position.y-minY+SECTION_INSET.top};}
    sections.push({category,title:titles[category],nodeIds:c.members.filter(m=>m.category===category&&ids.has(m.nodeId)).map(m=>m.nodeId).sort(),unitIds:[...rootIds].sort(),groupId:id,bounds:{x:0,y:0,width,height}});
  }
  const all=[...groups,...mutable],owner=new Map<string,string>();for(const s of sections)for(const rootId of s.unitIds)for(const n of descendants(rootId))owner.set(n.id,s.groupId);
  for(const s of sections)owner.set(s.groupId,s.groupId);
  const links:SemanticSectionLink[]=edges.flatMap(e=>{
    const source=owner.get(e.source),target=owner.get(e.target);if(!source||!target||source===target)return[];
    const a=semanticWorldBounds(all.find(n=>n.id===e.source)!,all),b=semanticWorldBounds(all.find(n=>n.id===e.target)!,all);
    return[{source,target,sourceOffset:direction==='LR'?{x:a.x+a.width,y:a.y+a.height/2}:{x:a.x+a.width/2,y:a.y+a.height},targetOffset:direction==='LR'?{x:b.x,y:b.y+b.height/2}:{x:b.x+b.width/2,y:b.y}}];
  });
  const processRoots=processNodeIds?(units.get('records')??[]):[],processIds=new Set(processRoots.map(n=>n.id)),sectionIds=new Set(sections.map(s=>s.groupId));
  const fixed=mutable.filter(n=>!n.parentId&&!sectionIds.has(n.id)&&!processIds.has(n.id)),obstacles=fixed.map(n=>semanticWorldBounds(n,all)),origin={x:Math.min(0,...fixed.map(n=>n.position.x)),y:Math.min(0,...fixed.map(n=>n.position.y))};
  const placement=placeSemanticSections(sections,links,direction,gap,origin,obstacles),placed=placement.boxes;
  for(let i=0;i<sections.length;i++){const g=all.find(n=>n.id===sections[i].groupId)!;g.position={x:placed[i].x,y:placed[i].y};sections[i].bounds=placed[i];}
  obstacles.push(...placed);const cursor=Math.max(...placed.map(b=>direction==='LR'?b.x+b.width:b.y+b.height))+gap;let processCross=direction==='LR'?origin.y:origin.x;
  for(const n of processRoots){const size=canvasNodeSize(n,mutable),b={x:direction==='LR'?cursor:processCross,y:direction==='LR'?processCross:cursor,...size};
    for(let tries=0;;tries++){if(tries>nodes.length+sections.length)throw Error('过程节点无法避开保留节点');const hits=obstacles.filter(o=>semanticBoxesOverlap({...b,width:b.width+gap,height:b.height+gap},o));if(!hits.length)break;if(direction==='LR')b.y=Math.max(...hits.map(h=>h.y+h.height+gap));else b.x=Math.max(...hits.map(h=>h.x+h.width+gap));}
    n.position={x:b.x,y:b.y};obstacles.push(b);processCross=(direction==='LR'?b.y+b.height:b.x+b.width)+gap;
  }
  if(processNodeIds?.length){const boxes=processNodeIds.map(id=>semanticWorldBounds(byId.get(id)!,all));if(boxes.some(b=>direction==='LR'?b.x<cursor:b.y<cursor)||boxes.some((a,i)=>boxes.some((b,j)=>i<j&&semanticBoxesOverlap(a,b))))return{satisfied:false as const,unmet:['固定或保留的过程记录无法在成果分区同侧安全排开'],preserved};}
  const patches:WorkbenchNodePatch[]=mutable.flatMap(n=>{const old=original.get(n.id)!,p:WorkbenchNodePatch={id:n.id};if(n.position.x!==old.position.x||n.position.y!==old.position.y)p.position=n.position;if(n.parentId!==old.parentId)p.parentId=n.parentId??null;if(reused.has(n.id)){if(old.width!==n.width||old.height!==n.height||old.style?.width!==n.width||old.style?.height!==n.height||old.measured&& (old.measured.width!==n.width||old.measured.height!==n.height))p.size={width:n.width!,height:n.height!};if(n.data.title!==old.data.title)p.name=String(n.data.title);}return Object.keys(p).length>1?[p]:[];});
  const transaction:WorkbenchTransaction={groups,patches,...(normalized.removeGroupIds.length?{removeGroupIds:normalized.removeGroupIds}:{})};materializeWorkbenchTransaction(nodes,edges,transaction);
  const source:SemanticSectionSource={schemaVersion:1,runId:c.runId,sourceStamp:c.sourceStamp,originalNodeIds:c.originalNodeIds,edgesFingerprint:fp(edges),dataFingerprint:fp(nodes.filter(n=>!isWorkbenchLayoutGroup(n)).map(n=>({id:n.id,data:n.data})).sort((a,b)=>a.id.localeCompare(b.id))),...(c.sectionText?{text:c.sectionText,deliverableIds:c.sectionDeliverableIds,...(c.notes?.length?{notes:c.notes}:{})}:{}),...(c.unmappedNodeIds?{unmappedNodeIds:c.unmappedNodeIds}:{}),...(processNodeIds?{processNodeIds}:{}),...(c.recordSections?{recordSections:c.recordSections}:{})};
  const edgePolicy='原连线保留；分区按依赖分列，同列按原文顺序排列'+(placement.hasCycles?'；相互引用的分区按原文顺序排列':'')+(placement.unavoidableBackLinks?`；有 ${placement.unavoidableBackLinks} 条回连线无法避开`:'');
  return{satisfied:true as const,transaction,sections,source,summary:{scope:'board' as const,direction,moved:patches.length,skipped:preserved,groupsCreated:groups.length,preservedGroupInternals:true,edgePolicy} };
}
