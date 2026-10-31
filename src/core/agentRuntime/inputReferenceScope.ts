import type {AgentInputRebindRecord,AgentInputRebindSource,AgentInputReferenceScope,AgentInputBatchPromptTaskScope,AgentComfyMappedInputScope,AppNode,AgentInputRebindEdge} from '../types';
import {familyMaxRef} from '../modelMeta';
import {resolveImageAssignments,COMFY_SLOT_NONE} from '../comfyInputMap';
const stable=(v:unknown):string=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b))):x);
export const AGENT_ORDERED_IMAGE_POLICY='native-image-ordered-v1:';
export const AGENT_ORDERED_IMAGE_GROUP_POLICY='native-image-ordered-text-group-v1:';
/** 仅原single保留已采用平坦静态图片组；不授权旧文字组batch或组成员换图。 */
export const AGENT_ORDERED_IMAGE_STATIC_GROUP_POLICY='native-image-ordered-static-context-group-v1:';
/** 仅single组外换图；显式二层静态KEEP证明，与旧flat凭证互斥。 */
export const AGENT_ORDERED_IMAGE_NESTED_KEEP_POLICY='native-image-ordered-nested-static-keep-v1:';
/** 沿用原single视频文字组策略；batch不借此授权图片多参考或prompt任务组。 */
export const AGENT_VIDEO_CONTEXT_GROUP_POLICY='native-video-text-group-v1:';
/** 与旧单首帧及图片多参考互斥，不自动升级历史凭证。 */
export const AGENT_VIDEO_FRAME_PAIR_POLICY='native-video-first-last-v1:';
/** 原single双帧保留已采用静态文字组；独立版本，不授权旧flat或集合。 */
export const AGENT_VIDEO_FRAME_PAIR_TEXT_GROUP_POLICY='native-video-first-last-static-text-group-v1:';
/** 仅组内参考事务的两张原静态帧；不授权独立输入重绑或集合。 */
export const AGENT_VIDEO_GROUP_FRAME_PAIR_REFERENCE_POLICY='native-video-group-first-last-reference-v1:';
/** 只认原Comfy默认双图片入口，不重解释旧单图或任何显式映射。 */
export const AGENT_COMFY_ORDERED_INPUT_POLICY='comfy-default-pair-v1:';
/** 新单项显式映射合同；不扩大旧双图、组或集合回执。 */
export const AGENT_COMFY_MAPPED_INPUT_POLICY='comfy-mapped-input-v1:';
export function agentComfyMapData(data:Record<string,unknown>,map:Record<string,string>|undefined):Record<string,unknown>{const next={...data};if(map===undefined)delete next.imageSlotMap;else next.imageSlotMap=structuredClone(map);return next;}
/** 唯一使用原resolver；映射值是src，凭证里的消费值才是唯一来源nodeId。 */
export function agentComfyMappedAssignments(keys:string[],sources:Pick<AgentInputRebindSource,'nodeId'|'src'>[],map:Record<string,string>|undefined):(string|null)[]{
 if(!keys.length||keys.length>64||new Set(keys).size!==keys.length||keys.some(k=>typeof k!=='string'||!k||k.length>512)||!sources.length||sources.length>32||new Set(sources.map(s=>s.nodeId)).size!==sources.length||new Set(sources.map(s=>s.src)).size!==sources.length||map!==undefined&&(!map||typeof map!=='object'||Array.isArray(map)||Object.entries(map).some(([k,v])=>!k||typeof v!=='string')))throw Error('Comfy映射入口、唯一来源或完整map格式无效');
 const parsed=resolveImageAssignments(keys.map(key=>({key})),sources.map(s=>s.src),map);
 if(parsed.stale.length)throw Error('Comfy有效图片映射来源已断线，未猜测入口');
 return keys.map(k=>{const src=parsed.assignments[k];if(src===undefined)return null;const hits=sources.filter(s=>s.src===src);if(hits.length!==1)throw Error('Comfy实际入口来源不唯一');return hits[0].nodeId;});
}
export function agentComfyMappedChange(keys:string[],before:Pick<AgentInputRebindSource,'nodeId'|'src'>[],after:Pick<AgentInputRebindSource,'nodeId'|'src'>[],oldId:string,newId:string,map:Record<string,string>|undefined,taskMap:Record<string,string>|undefined,restore?:AgentComfyMappedInputScope){
 const assignments=agentComfyMappedAssignments(keys,before,map);if(!assignments.includes(oldId))throw Error('原图片没有被任何有效Comfy入口实际消费');
 const wanted=assignments.map(id=>id===oldId?newId:id);let afterMap=restore?structuredClone(restore.beforeMap):{...map};
 if(!restore)for(let k=0;k<keys.length;k++)afterMap![keys[k]]=wanted[k]===null?COMFY_SLOT_NONE:after.find(s=>s.nodeId===wanted[k])!.src;
 if(stable(agentComfyMappedAssignments(keys,after,afterMap))!==stable(wanted))throw Error('Comfy映射投影改变了未选入口或KEEP');
 return{...(map!==undefined?{beforeMap:structuredClone(map)}:{}),...(afterMap!==undefined?{afterMap}:{}),...(taskMap!==undefined?{beforeTaskMap:structuredClone(taskMap)}:{}),...((restore?restore.beforeTaskMap:afterMap)!==undefined?{afterTaskMap:structuredClone(restore?restore.beforeTaskMap!:afterMap!)}:{}),beforeAssignments:assignments,afterAssignments:wanted};
}
/** 只认最近同task完整committed新凭证的精确反向；不把旧记录解释成新map。 */
export function agentComfyMappedReverse(record:AgentInputRebindRecord|undefined,taskId:string,oldId:string,newId:string):AgentComfyMappedInputScope|undefined{for(let i=record;i;i=i.previous)if(i.taskId===taskId)return i.phase==='committed'&&i.referenceScope?.kind==='comfy-mapped'&&i.newSource.nodeId===oldId&&i.oldSource.nodeId===newId?i.referenceScope:undefined;}
/** 只读选择同task最近有效原凭证；revision并列而身份不同不猜测。 */
export function agentComfyMappedPrior(run:Pick<import('../types').AgentRuntimeRun,'id'|'boardId'|'inputRebind'|'inputRebindBatch'>,taskId:string):import('../types').AgentComfyMappedPredecessor|undefined{
 let chosen:import('../types').AgentComfyMappedPredecessor|undefined;
 const take=(id:string,baseRevision:number,p:Pick<AgentInputRebindRecord,'policySignature'|'oldSource'|'newSource'|'referenceScope'>)=>{if(!p.referenceScope)return;const row={id,baseRevision,policySignature:p.policySignature,oldNodeId:p.oldSource.nodeId,newNodeId:p.newSource.nodeId,scope:structuredClone(p.referenceScope)};if(chosen&&chosen.baseRevision===baseRevision&&chosen.id!==id)throw Error('Comfy映射前驱同版本身份冲突');if(!chosen||baseRevision>chosen.baseRevision)chosen=row;};
 for(let i=run.inputRebind;i;i=i.previous)if(i.runId===run.id&&i.boardId===run.boardId&&i.taskId===taskId&&i.phase==='committed'){take(i.id,i.baseRevision,i);break;}
 for(let b=run.inputRebindBatch;b;b=b.previous)if(b.boardId===run.boardId&&b.phase==='committed'){const m=b.members.find(m=>m.runId===run.id&&m.taskId===taskId);if(m){if(m.referenceScope?.kind==='comfy-mapped'&&b.mappedInputVersion!==1)throw Error('旧集合不得重解释新mapped凭证');take(b.id,m.baseRevision,m);break;}}
 return chosen;
}
export function buildAgentComfyMappedReferenceScope(before:AgentInputRebindSource[],afterOrder:string[],oldSource:AgentInputRebindSource,newSource:AgentInputRebindSource,positions:AgentComfyMappedInputScope['positions'],variantId:string,keys:string[],map:Record<string,string>|undefined,taskMap:Record<string,string>|undefined,selectedNodeIds:string[],restore?:AgentComfyMappedInputScope):AgentComfyMappedInputScope{
 const after=afterOrder.map(id=>{const value=id===newSource.nodeId?newSource:before.find(s=>s.nodeId===id);if(!value)throw Error('Comfy投影来源越界');return structuredClone(value)});
 return{schemaVersion:1,kind:'comfy-mapped',variantId,imageParamKeys:[...keys],selectedNodeIds:[...selectedNodeIds],before:structuredClone(before),after,positions:structuredClone(positions),...agentComfyMappedChange(keys,before,after,oldSource.nodeId,newSource.nodeId,map,taskMap,restore)};
}
/** 原Board CAS内再次核边与完整map组合；不让半更新成为合法after。 */
export function validateAgentComfyMappedSwap(scope:AgentComfyMappedInputScope,board:{nodes:AppNode[];edges:AgentInputRebindEdge[]},target:AppNode,before:AgentInputRebindEdge[],after:AgentInputRebindEdge[]):void{
 if(target.type!=='comfy'||target.parentId||stable(target.data.imageSlotMap)!==stable(scope.beforeMap)||scope.before.some(s=>before.filter(e=>e.source===s.nodeId).length!==1)||scope.after.some(s=>after.filter(e=>e.source===s.nodeId).length!==1))throw Error('Comfy边与图片map组合已变化');
 if(stable(board.nodes.filter(n=>n.selected).map(n=>n.id).sort())!==stable(scope.selectedNodeIds))throw Error('Comfy映射采用前完整选区已变化');
 if(stable(agentComfyMappedAssignments(scope.imageParamKeys,scope.before,scope.beforeMap))!==stable(scope.beforeAssignments)||stable(agentComfyMappedAssignments(scope.imageParamKeys,scope.after,scope.afterMap))!==stable(scope.afterAssignments))throw Error('Comfy原resolver实际入口职责与冻结凭证不一致');
 for(const p of scope.positions){const node=board.nodes.find(n=>n.id===p.nodeId),proof=[...scope.before,...scope.after].find(s=>s.nodeId===p.nodeId);if(!node||!proof||node.type!=='image'||node.parentId||node.data.src!==proof.src||stable(node.position)!==stable(p.position))throw Error('Comfy来源或完整位置在首次CAS前变化');}
}
/** 新batch的显式scope格式；任务/节点data内的未知字段完整保留，外层合同闭字段。 */
export function validateAgentInputBatchPromptTaskScope(scope:AgentInputBatchPromptTaskScope):void{
 const keys=['schemaVersion','kind','consumerTaskId','adoptionId','policySignature','tasks','nodes','edges'];
 if(!scope||Object.keys(scope).length!==keys.length||Object.keys(scope).some(k=>!keys.includes(k))||scope.schemaVersion!==1||scope.kind!=='same-run-completed-prompt-tasks'||[scope.consumerTaskId,scope.adoptionId,scope.policySignature].some(s=>typeof s!=='string'||!s||s.length>512)||!scope.policySignature.startsWith(AGENT_ORDERED_IMAGE_GROUP_POLICY)||!Array.isArray(scope.tasks)||scope.tasks.length<1||scope.tasks.length>64||!Array.isArray(scope.nodes)||scope.nodes.length<2||scope.nodes.length>80||!Array.isArray(scope.edges)||scope.edges.length>256)throw Error('集合prompt任务组scope格式、数量或显式版本无效');
 if(scope.tasks.some(t=>!t||typeof t!=='object'||Array.isArray(t)||'run' in t||'previous' in t)||new Set(scope.tasks.map(t=>t.id)).size!==scope.tasks.length||new Set(scope.tasks.map(t=>t.nodeId)).size!==scope.tasks.length||new Set(scope.nodes.map(n=>n.id)).size!==scope.nodes.length||new Set(scope.edges.map(e=>e.id)).size!==scope.edges.length||scope.nodes.some(n=>!n||Object.keys(n).some(k=>!['id','type','parentId','position','data'].includes(k))||!n.id||!['prompt','group'].includes(n.type??'')||!n.position||!Number.isFinite(n.position.x)||!Number.isFinite(n.position.y)||!n.data||typeof n.data!=='object'||Array.isArray(n.data)))throw Error('集合prompt任务组scope成员、结构或完整节点数据无效');
 if(new TextEncoder().encode(stable(scope)).byteLength>131072)throw Error('集合prompt任务组scope超过128KiB，未截断任何字段');
}
/** 只描述原输入事务的参考顺序，不创建任务状态或执行器。 */
export type AgentInputReferenceCarrier=Pick<AgentInputRebindRecord,'referenceScope'|'consumerKind'|'groupInputs'|'groupAdoptionId'|'policySignature'|'beforeInputs'|'afterInputs'|'oldSource'|'newSource'>;
export function validateAgentInputReferenceScope(i:AgentInputReferenceCarrier,validateSource:(s:AgentInputRebindSource)=>void):void{
 if(i.policySignature.startsWith(AGENT_COMFY_MAPPED_INPUT_POLICY)){
  const v=i.referenceScope;if(!v||v.kind!=='comfy-mapped'||v.schemaVersion!==1||i.consumerKind!==undefined||i.groupInputs||i.groupAdoptionId||Object.keys(v).some(k=>!['schemaVersion','kind','variantId','imageParamKeys','before','after','positions','beforeMap','afterMap','beforeTaskMap','afterTaskMap','priorPolicySignature','beforeAssignments','afterAssignments','selectedNodeIds'].includes(k))||typeof v.variantId!=='string'||!v.variantId||v.variantId.length>128||/[\u0000-\u001f]/.test(v.variantId)||!Array.isArray(v.imageParamKeys)||!Array.isArray(v.before)||!Array.isArray(v.after)||!Array.isArray(v.positions)||!Array.isArray(v.beforeAssignments)||!Array.isArray(v.afterAssignments)||v.priorPolicySignature!==undefined&&(typeof v.priorPolicySignature!=='string'||!v.priorPolicySignature.startsWith(AGENT_COMFY_ORDERED_INPUT_POLICY)||v.priorPolicySignature.length>512))throw Error('Comfy映射凭证类别、原身份或完整字段无效');
  if(!Array.isArray(v.selectedNodeIds)||new Set(v.selectedNodeIds).size!==v.selectedNodeIds.length||v.selectedNodeIds.some(id=>typeof id!=='string'||!id||id.length>128)||stable(v.selectedNodeIds.slice().sort())!==stable(v.selectedNodeIds))throw Error('Comfy完整选区凭证无效');
  for(const [sources,inputs]of [[v.before,i.beforeInputs],[v.after,i.afterInputs]]as const){sources.forEach(validateSource);if(sources.some(s=>!inputs.includes(s.nodeId)))throw Error('Comfy映射凭证越出原静态图片输入');}
  for(const map of [v.beforeTaskMap,v.afterTaskMap])if(map!==undefined&&(!map||typeof map!=='object'||Array.isArray(map)||Object.values(map).some(v=>typeof v!=='string')))throw Error('Comfy原task映射快照无效');
  const wanted=v.before.map(s=>s.nodeId===i.oldSource.nodeId?i.newSource:s);if(stable(wanted.slice().sort((a,b)=>a.nodeId.localeCompare(b.nodeId)))!==stable(v.after.slice().sort((a,b)=>a.nodeId.localeCompare(b.nodeId)))||!v.before.some(s=>stable(s)===stable(i.oldSource))||!v.beforeAssignments.includes(i.oldSource.nodeId)||stable(v.beforeAssignments.map(id=>id===i.oldSource.nodeId?i.newSource.nodeId:id))!==stable(v.afterAssignments))throw Error('Comfy映射只可替换实际消费的原图片，KEEP不得变化');
  if(stable(agentComfyMappedAssignments(v.imageParamKeys,v.before,v.beforeMap))!==stable(v.beforeAssignments)||stable(agentComfyMappedAssignments(v.imageParamKeys,v.after,v.afterMap))!==stable(v.afterAssignments))throw Error('Comfy映射消费凭证不符合原resolver');
  const inactive=(map:Record<string,string>|undefined)=>Object.fromEntries(Object.entries(map??{}).filter(([k])=>!v.imageParamKeys.includes(k)));if(stable(inactive(v.beforeMap))!==stable(inactive(v.afterMap)))throw Error('Comfy旧失效入口map不得顺带修改');
  const ids=new Set([...v.before.map(s=>s.nodeId),i.newSource.nodeId]);if(v.positions.length!==ids.size||new Set(v.positions.map(p=>p.nodeId)).size!==ids.size||v.positions.some(p=>!ids.has(p.nodeId)||Object.keys(p).sort().join()!=='nodeId,position'||!p.position||Object.keys(p.position).sort().join()!=='x,y'||!Number.isFinite(p.position.x)||!Number.isFinite(p.position.y)))throw Error('Comfy映射完整来源位置无效');if(new TextEncoder().encode(stable(v)).byteLength>2*1024*1024)throw Error('Comfy完整映射凭证超过原2MiB边界');return;
 }
 if(i.referenceScope?.kind==='comfy-mapped')throw Error('旧输入策略不能冒用新Comfy映射凭证');
 const v=i.referenceScope,nested=i.policySignature.startsWith(AGENT_ORDERED_IMAGE_NESTED_KEEP_POLICY),staticGroup=i.policySignature.startsWith(AGENT_ORDERED_IMAGE_STATIC_GROUP_POLICY),grouped=nested||staticGroup||i.policySignature.startsWith(AGENT_ORDERED_IMAGE_GROUP_POLICY),ordered=grouped||i.policySignature.startsWith(AGENT_ORDERED_IMAGE_POLICY),frameTextGroup=i.policySignature.startsWith(AGENT_VIDEO_FRAME_PAIR_TEXT_GROUP_POLICY),frames=frameTextGroup||i.policySignature.startsWith(AGENT_VIDEO_FRAME_PAIR_POLICY),comfy=i.policySignature.startsWith(AGENT_COMFY_ORDERED_INPUT_POLICY);
 if(i.policySignature.startsWith(AGENT_VIDEO_CONTEXT_GROUP_POLICY)&&(i.consumerKind!=='videoGen'||!i.groupInputs||!i.groupAdoptionId||v))throw Error('视频静态文字组必须保留原组身份，不能夹带有序图片scope');
 if(!v){if(ordered||frames||comfy)throw Error('有序多参考或首尾帧/Comfy双入口回执缺少完整来源证明');return;}
 if(comfy){
  if(i.consumerKind!==undefined||i.groupInputs||i.groupAdoptionId||v.kind!=='comfy-default-pair'||v.schemaVersion!==1||Object.keys(v).sort().join()!==['schemaVersion','kind','variantId','imageParamKeys','before','after','positions'].sort().join()||typeof v.variantId!=='string'||!v.variantId||v.variantId.length>128||!Array.isArray(v.imageParamKeys)||v.imageParamKeys.length!==2||new Set(v.imageParamKeys).size!==2||v.imageParamKeys.some(k=>typeof k!=='string'||!k||k.length>512||/[\u0000-\u001f]/.test(k))||!Array.isArray(v.before)||!Array.isArray(v.after)||v.before.length!==2||v.after.length!==2||!Array.isArray(v.positions)||v.positions.length!==3)throw Error('Comfy默认双入口须有原分支、原buildImageEntries两key与完整来源/位置');
  const ids=new Set([i.oldSource.nodeId,i.newSource.nodeId,...v.before.map(s=>s.nodeId)]);if(ids.size!==3||new Set(v.positions.map(p=>p.nodeId)).size!==3||v.positions.some(p=>!ids.has(p.nodeId)||Object.keys(p).sort().join()!=='nodeId,position'||!p.position||Object.keys(p.position).sort().join()!=='x,y'||!Number.isFinite(p.position.x)||!Number.isFinite(p.position.y)))throw Error('Comfy原/新/KEEP完整位置凭证无效');
 }else if(frames){
  if(frameTextGroup){const groups=i.groupInputs?.bindings;if(!i.groupAdoptionId||!groups?.length||groups.length>16||groups.some(b=>b.taskIds.length||b.groupTree||b.foreignScope||!b.contextNodeIds.length)||new Set(groups.map(b=>b.groupId)).size!==groups.length||new Set(groups.flatMap(b=>b.contextNodeIds)).size!==groups.flatMap(b=>b.contextNodeIds).length||groups.some(b=>[i.oldSource.nodeId,i.newSource.nodeId,...v.before.map(s=>s.nodeId)].some(id=>b.contextNodeIds.includes(id))))throw Error('组双帧必须保留原静态文字组身份与独立图片，不接任务/嵌套/外部来源');}
  if(i.consumerKind!=='videoGen'||(!frameTextGroup&&(!!i.groupInputs||!!i.groupAdoptionId))||v.kind!=='native-video-first-last'||v.schemaVersion!==1||Object.keys(v).sort().join()!==['schemaVersion','kind','before','after','positions'].sort().join()||!Array.isArray(v.before)||!Array.isArray(v.after)||v.before.length!==2||v.after.length!==2||!Array.isArray(v.positions)||v.positions.length!==3)throw Error('首尾帧凭证须符合原显式flat或静态文字组版本，并有完整双帧与三来源位置');
  const ids=new Set([i.oldSource.nodeId,i.newSource.nodeId,...v.before.map(s=>s.nodeId)]);if(ids.size!==3||new Set(v.positions.map(p=>p.nodeId)).size!==3||v.positions.some(p=>!ids.has(p.nodeId)||Object.keys(p).sort().join()!=='nodeId,position'||!p.position||Object.keys(p.position).sort().join()!=='x,y'||!Number.isFinite(p.position.x)||!Number.isFinite(p.position.y)))throw Error('首尾帧完整原/新/KEEP位置凭证无效');
 }else if(!ordered||i.consumerKind!=='imageGen'||(grouped?!i.groupInputs||!i.groupAdoptionId:!!i.groupInputs)||v.schemaVersion!==1||v.kind!==(nested?'native-image-nested-static-keep':'native-image-ordered')||!Array.isArray(v.before)||!Array.isArray(v.after)||v.before.length<2||v.before.length>familyMaxRef('gpt')||v.after.length!==v.before.length)throw Error('有序多参考范围或消费者/原组身份不符');
 const contexts=staticGroup||nested?i.groupInputs!.bindings.flatMap(b=>b.contextNodeIds):[];
 if(nested){
  const b=i.groupInputs!.bindings[0],tree=b?.groupTree;if(v.kind!=='native-image-nested-static-keep'||Object.keys(v).sort().join()!==['schemaVersion','kind','groupId','adoptionId','before','after','nodes'].sort().join()||i.groupInputs!.bindings.length!==1||!b||b.taskIds.length||b.foreignScope||!tree||tree.length<2||tree.length>16||v.groupId!==b.groupId||v.adoptionId!==i.groupAdoptionId||contexts.length>64||new Set(contexts).size!==contexts.length||contexts.includes(i.oldSource.nodeId)||contexts.includes(i.newSource.nodeId)||!v.before.some(s=>contexts.includes(s.nodeId))||i.beforeInputs.filter(id=>!contexts.includes(id)).length!==1||!Array.isArray(v.nodes)||v.nodes.length!==tree.length+contexts.length)throw Error('二层静态KEEP必须保留唯一原采用、完整树与组外单图，不接受旧flat或外部scope');
  const groups=new Set(tree.map(g=>g.groupId)),ids=new Set(v.nodes.map(n=>n.nodeId)),root=tree.filter(g=>g.groupId===b.groupId&&g.parentId===null),members=tree.flatMap(g=>g.memberNodeIds);
  if(groups.size!==tree.length||root.length!==1||tree.some(g=>g.ignored||g.groupId!==b.groupId&&g.parentId!==b.groupId||new Set(g.memberNodeIds).size!==g.memberNodeIds.length)||ids.size!==v.nodes.length||new Set(members).size!==members.length||stable([...members].sort())!==stable([...contexts,...tree.filter(g=>g.groupId!==b.groupId).map(g=>g.groupId)].sort())||v.nodes.some(n=>!n||Object.keys(n).sort().join()!=='nodeId,parentId,position'||typeof n.nodeId!=='string'||!n.nodeId||n.nodeId.length>128||!n.position||Object.keys(n.position).sort().join()!=='x,y'||!Number.isFinite(n.position.x)||!Number.isFinite(n.position.y)||n.parentId!==(n.nodeId===b.groupId?null:tree.find(g=>g.memberNodeIds.includes(n.nodeId))?.groupId)||!groups.has(n.nodeId)&&!contexts.includes(n.nodeId))||tree.some(g=>!ids.has(g.groupId)||v.nodes.find(n=>n.nodeId===g.groupId)?.parentId!==g.parentId)||contexts.some(id=>!ids.has(id)))throw Error('二层静态KEEP树归属、完整位置或成员凭证不符');
 }
 if(staticGroup&&(i.groupInputs!.bindings.length!==1||i.groupInputs!.bindings.some(b=>b.taskIds.length||b.groupTree||b.foreignScope)||contexts.includes(i.oldSource.nodeId)||contexts.includes(i.newSource.nodeId)||!v.before.some(s=>contexts.includes(s.nodeId))))throw Error('静态图片组仅保留原context，不替换组成员或授权嵌套/外部/任务组');
 for(const [sources,inputs] of [[v.before,i.beforeInputs],[v.after,i.afterInputs]] as const){const ids=new Set<string>();for(const s of sources){validateSource(s);if(ids.has(s.nodeId)||!inputs.includes(s.nodeId)&&!contexts.includes(s.nodeId))throw Error('有序参考来源重复或越出原显式输入');ids.add(s.nodeId);}}
 const expected=v.before.map(s=>s.nodeId===i.oldSource.nodeId?i.newSource:s);
 if(!v.before.some(s=>stable(s)===stable(i.oldSource))||stable(expected)!==stable(v.after))throw Error('多参考更新必须只替换原位一张，保留其余完整来源和顺序');
}
export function assertAgentInputReferenceOrder(i:Pick<AgentInputRebindRecord,'referenceScope'>,position:'before'|'after',actual:string[]):void{
 if(!i.referenceScope||stable(actual)!==stable(i.referenceScope[position].map(s=>s.nodeId)))throw Error('真实参考收集顺序已变化，不重新编号或扩大范围');
}
export function buildAgentInputReferenceScope(before:AgentInputRebindSource[],oldSource:AgentInputRebindSource,newSource:AgentInputRebindSource):AgentInputReferenceScope{
 return {schemaVersion:1,kind:'native-image-ordered',before:structuredClone(before),after:before.map(s=>structuredClone(s.nodeId===oldSource.nodeId?newSource:s))};
}
export function buildAgentNestedKeepReferenceScope(before:AgentInputRebindSource[],oldSource:AgentInputRebindSource,newSource:AgentInputRebindSource,groupId:string,adoptionId:string,nodes:Extract<AgentInputReferenceScope,{kind:'native-image-nested-static-keep'}>['nodes']):AgentInputReferenceScope{
 return{schemaVersion:1,kind:'native-image-nested-static-keep',groupId,adoptionId,before:structuredClone(before),after:before.map(s=>structuredClone(s.nodeId===oldSource.nodeId?newSource:s)),nodes:structuredClone(nodes)};
}
export function buildAgentVideoFrameReferenceScope(before:AgentInputRebindSource[],oldSource:AgentInputRebindSource,newSource:AgentInputRebindSource,positions:Extract<AgentInputReferenceScope,{kind:'native-video-first-last'}>['positions']):AgentInputReferenceScope{
 return{schemaVersion:1,kind:'native-video-first-last',before:structuredClone(before),after:before.map(s=>structuredClone(s.nodeId===oldSource.nodeId?newSource:s)),positions:structuredClone(positions)};
}
export function buildAgentComfyPairReferenceScope(before:AgentInputRebindSource[],oldSource:AgentInputRebindSource,newSource:AgentInputRebindSource,positions:Extract<AgentInputReferenceScope,{kind:'comfy-default-pair'}>['positions'],variantId:string,imageParamKeys:string[]):AgentInputReferenceScope{
 return{schemaVersion:1,kind:'comfy-default-pair',variantId,imageParamKeys:[...imageParamKeys],before:structuredClone(before),after:before.map(s=>structuredClone(s.nodeId===oldSource.nodeId?newSource:s)),positions:structuredClone(positions)};
}

/** 全部来源的唯一证明集合；共享参考不能借重复节点覆盖先前SHA。 */
export function agentInputReferenceSources(i:Pick<AgentInputRebindRecord,'oldSource'|'newSource'|'referenceScope'>):AgentInputRebindSource[]{
 const sources=new Map<string,AgentInputRebindSource>();for(const s of [i.oldSource,i.newSource,...(i.referenceScope?.before??[]),...(i.referenceScope?.after??[])]){const p=sources.get(s.nodeId);if(p&&stable(p)!==stable(s))throw Error('同一参考节点的来源证明不一致');sources.set(s.nodeId,s);}return [...sources.values()];
}
