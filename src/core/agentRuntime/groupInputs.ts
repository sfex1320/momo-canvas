import type {AgentRuntimeRun,AgentRuntimeTask,AgentGroupInputState,AgentGroupInputBinding,AgentGroupInputChange,AgentGroupForeignScope,AgentOutputConsumerScope,AppNode,AgentInputRebindEdge} from '../types';
import {semanticSignature} from '../canvasTask/plan';
import {isAgentMemberGroup,agentGroupMemberMode} from '../canvasTask/groupTraversal';
type Board={nodes:AppNode[];edges:AgentInputRebindEdge[]};
const ordered=(v:unknown):unknown=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,ordered(x)])):v;
const same=(a:unknown,b:unknown)=>JSON.stringify(ordered(a))===JSON.stringify(ordered(b));
const sorted=(a:string[])=>[...a].sort();
function fail(s:string):never{throw Error(s)}
const sourceKinds=new Set(['prompt','llmText','imageGen','videoGen','comfy']);
const staticKinds=new Set(['prompt','image','video','note']);
/** 与原collectUpstream同源的普通/图层成员有效叶；仅冻结归属树，不在此处重写媒体分流/顺序。 */
export function agentGroupContributors(run:AgentRuntimeRun,board:Board,groupId:string,foreignScope?:AgentGroupForeignScope):AgentGroupInputBinding{
 const group=board.nodes.find(n=>n.id===groupId);if(!group||group.type!=='group'||group.parentId||group.data.ignored)fail('聚合输入根须为原顶层有效普通组');
 if(foreignScope&&(foreignScope.schemaVersion!==1||foreignScope.kind!=='same-board-foreign-group'||foreignScope.consumerRunId!==run.id||foreignScope.boardId!==run.boardId||foreignScope.groupId!==groupId))fail('外部组来源不属于原run/组');
 const taskIds:string[]=[],contextNodeIds:string[]=[],seen=new Set<string>(),foreignIds=new Set<string>(),tree:NonNullable<AgentGroupInputBinding['groupTree']>=[];
 const visit=(g:AppNode,depth:number,disabled:boolean)=>{
  if(depth>4)fail('普通组输入超过4层深度，保留待核对');
  if(!isAgentMemberGroup(g))fail('成员组输入不接管运行、画板或海报组');
  if(seen.has(g.id))fail('普通组树循环或节点ID重复');seen.add(g.id);if(tree.length>=16)fail('普通组树超过16组');
  const members=board.nodes.filter(n=>n.parentId===g.id);tree.push({groupId:g.id,parentId:g.id===groupId?null:g.parentId!,memberNodeIds:sorted(members.map(n=>n.id)),ignored:!!g.data.ignored,...agentGroupMemberMode(g)});
  for(const n of members){if(seen.size>65)fail('组成员超过64项');if(n.data.status==='running')fail('组成员仍在运行');if(n.type==='group'){visit(n,depth+1,disabled||!!g.data.ignored);continue;}if(seen.has(n.id))fail('普通组成员ID重复');seen.add(n.id);if(seen.size>65)fail('组成员超过64项');if(disabled||g.data.ignored||n.data.ignored||n.type==='note')continue;const task=run.tasks.find(t=>t.nodeId===n.id);
   if(task){if(!sourceKinds.has(task.kind)||n.type!==task.kind)fail('组内任务没有受支持的原输出语义');taskIds.push(task.id);}
   else{const foreign=foreignScope?.foreignSources.find(s=>s.nodeId===n.id);if(foreign){if(foreign.runId===run.id||foreign.boardId!==run.boardId||foreign.kind!==n.type)fail('外部组媒体错归属或类型变化');foreignIds.add(n.id);}else{if(!staticKinds.has(n.type??'')||board.edges.some(e=>e.target===n.id))fail('组外来源须为显式静态图片/视频/提示词，不认领其他任务的生成节点');contextNodeIds.push(n.id);}}
  }
 };
 visit(group,1,false);if(seen.size>65)fail('组成员超过64项');
 if(foreignScope&&(!foreignIds.size||foreignIds.size!==foreignScope.foreignSources.length))fail('外部组成员漏列、额外或已被忽略');
 if(!taskIds.length&&!contextNodeIds.length&&!foreignIds.size)fail('聚合组没有可消费的有效来源');
 return {groupId,taskIds:sorted(taskIds),contextNodeIds:sorted(contextNodeIds),...(tree.length>1||tree.some(g=>g.outputMode)?{groupTree:tree.sort((a,b)=>a.groupId.localeCompare(b.groupId))}:{}),...(foreignScope?{foreignScope:structuredClone(foreignScope)}:{})};
}
function validateGroupTree(run:AgentRuntimeRun,b:AgentGroupInputBinding){
 const tree=b.groupTree;if(tree===undefined)return;
 if(!Array.isArray(tree)||tree.length<1||tree.length===1&&!tree[0].outputMode||tree.length>16||new Set(tree.map(g=>g.groupId)).size!==tree.length)fail('普通组树数量/ID无效');
 const nodes=new Set<string>(),groups=new Map(tree.map(g=>[g.groupId,g]));
 for(const g of tree){if(Object.prototype.hasOwnProperty.call(g,'outputMode')&&g.outputMode!=='layer-members-v1')fail('组成员输出模式版本无效');if(typeof g.groupId!=='string'||!g.groupId||g.groupId.length>128||typeof g.ignored!=='boolean'||!Array.isArray(g.memberNodeIds)||g.memberNodeIds.length>64||new Set(g.memberNodeIds).size!==g.memberNodeIds.length||g.memberNodeIds.some(id=>typeof id!=='string'||!id||id.length>128))fail('普通组树成员快照无效');
  if(g.groupId===b.groupId?g.parentId!==null||g.ignored:typeof g.parentId!=='string'||!groups.has(g.parentId)||!groups.get(g.parentId)!.memberNodeIds.includes(g.groupId))fail('普通组树父级/根归属无效');
  for(const id of g.memberNodeIds){if(nodes.has(id)||id===b.groupId)fail('普通组树成员重复或自环');nodes.add(id);}
 }
 if(!groups.has(b.groupId)||nodes.size>64)fail('普通组树根缺失或成员超过64项');
 for(const g of tree){const seen=new Set<string>();let current:typeof g|undefined=g;while(current){if(seen.has(current.groupId)||seen.size>=4)fail('普通组树循环或超过4层深度');seen.add(current.groupId);if(current.groupId===b.groupId)break;current=current.parentId?groups.get(current.parentId):undefined;}if(!current)fail('普通组树未连到原根');}
 if(b.contextNodeIds.some(id=>!nodes.has(id))||b.taskIds.some(id=>!nodes.has(run.tasks.find(t=>t.id===id)!.nodeId))||b.foreignScope?.foreignSources.some(s=>!nodes.has(s.nodeId)))fail('普通组树缺少声明任务、静态或外部成员');
}
export function validateAgentGroupInputState(run:AgentRuntimeRun,task:AgentRuntimeTask){
 const s=task.groupInputs;if(!s)return;if(!['llmText','imageGen','videoGen','comfy'].includes(task.kind)||!Array.isArray(s.baseDependsOn)||s.baseDependsOn.length>31||new Set(s.baseDependsOn).size!==s.baseDependsOn.length||s.baseDependsOn.some(id=>id===task.id||!run.tasks.some(t=>t.id===id&&t.kind!=='note'))||!Array.isArray(s.bindings)||s.bindings.length>16||!s.bindings.length||new Set(s.bindings.map(b=>b.groupId)).size!==s.bindings.length)fail('聚合输入声明或原依赖无效');
 for(const b of s.bindings){const f=b.foreignScope;if(typeof b.groupId!=='string'||!b.groupId||b.groupId.length>128||!Array.isArray(b.taskIds)||!Array.isArray(b.contextNodeIds)||b.taskIds.length+b.contextNodeIds.length+(f?.foreignSources?.length??0)>64||!b.taskIds.length&&!b.contextNodeIds.length&&!f||new Set(b.taskIds).size!==b.taskIds.length||new Set(b.contextNodeIds).size!==b.contextNodeIds.length||b.taskIds.some(id=>id===task.id||!run.tasks.some(t=>t.id===id&&sourceKinds.has(t.kind)))||b.contextNodeIds.some(id=>typeof id!=='string'||!id||id.length>128||run.tasks.some(t=>t.nodeId===id)))fail('聚合输入成员归属无效');
  if(f&&(f.schemaVersion!==1||f.kind!=='same-board-foreign-group'||f.consumerRunId!==run.id||f.boardId!==run.boardId||f.consumerTaskId!==task.id||f.consumerNodeId!==task.nodeId||f.groupId!==b.groupId||!Array.isArray(f.foreignSources)||!f.foreignSources.length||new Set(f.foreignSources.map(x=>x.nodeId)).size!==f.foreignSources.length||f.foreignSources.some(x=>x.runId===run.id||x.boardId!==run.boardId||!Number.isSafeInteger(x.revision)||x.revision<1||!['imageGen','videoGen','comfy'].includes(x.kind)||run.tasks.some(t=>t.nodeId===x.nodeId)||b.contextNodeIds.includes(x.nodeId))))fail('外部组来源声明身份无效');validateGroupTree(run,b);}
 const contexts=sorted([...new Set(s.bindings.flatMap(b=>b.contextNodeIds))]);if(!s.contextSignatures||typeof s.contextSignatures!=='object'||Array.isArray(s.contextSignatures)||!same(sorted(Object.keys(s.contextSignatures)),contexts)||Object.values(s.contextSignatures).some(s=>typeof s!=='string'||!s||s.length>128))fail('聚合输入静态来源快照缺失或越界');
 const expected=[...new Set([...s.baseDependsOn,...s.bindings.flatMap(b=>b.taskIds)])];if(!same(sorted(task.dependsOn),sorted(expected)))fail('聚合输入逻辑依赖缺少成员或额外认领任务');
}
/** 返回真实物理来源；每个明确组只代表其已确认成员，不能吞掉原直接依赖。 */
export function agentTaskPhysicalSources(run:AgentRuntimeRun,task:AgentRuntimeTask,board:Board):string[]{
 validateAgentGroupInputState(run,task);const bindings=task.groupInputs?.bindings??[];
 for(const binding of bindings){const actual=agentGroupContributors(run,board,binding.groupId,binding.foreignScope);if(!same(actual,binding))fail('组有效成员/归属发生变化，先重新核对组输入');}
 for(const [id,signature] of Object.entries(task.groupInputs?.contextSignatures??{})){const n=board.nodes.find(n=>n.id===id);if(!n||semanticSignature(n,board.edges)!==signature)fail('组静态上下文已改变，先明确采用其新版本');}
 return agentTaskDeclaredPhysicalSources(run,task,board.edges);
}
/** 已冻结声明的物理映射，用于原回执落库核对；现场执行仍须调用上方成员/语义检查。 */
export function agentTaskDeclaredPhysicalSources(run:AgentRuntimeRun,task:AgentRuntimeTask,edges:AgentInputRebindEdge[]):string[]{
 validateAgentGroupInputState(run,task);const bindings=task.groupInputs?.bindings??[];
 const physical:string[]=[];
 for(const id of task.dependsOn){const source=run.tasks.find(t=>t.id===id);if(!source)fail('原依赖任务不存在');const groups=bindings.filter(b=>b.taskIds.includes(id));if(groups.length){for(const g of groups)physical.push(g.groupId);if(edges.some(e=>e.source===source.nodeId&&e.target===task.nodeId))physical.push(source.nodeId);}else physical.push(source.nodeId);}
 for(const id of task.inputs){const groups=bindings.filter(b=>b.contextNodeIds.includes(id));if(groups.length){for(const g of groups)physical.push(g.groupId);if(edges.some(e=>e.source===id&&e.target===task.nodeId))physical.push(id);}else physical.push(id);}
 // 静态成员组成的组也须显式保留其一个真实入边。
 for(const b of bindings)physical.push(b.groupId);
 return [...new Set(physical)];
}
/** 仅采用用户已经编辑好的物理连接，不创建/删除边或节点；循环仍由原DAG校验阻断。 */
export function planAgentGroupInputChanges(run:AgentRuntimeRun,board:Board,foreignScopes?:AgentGroupForeignScope[]):AgentGroupInputChange[]{
 const changes:AgentGroupInputChange[]=[];
 for(const task of run.tasks){const incoming=board.edges.filter(e=>e.target===task.nodeId),groups=[...new Set(incoming.filter(e=>board.nodes.find(n=>n.id===e.source)?.type==='group').map(e=>e.source))];if(!groups.length&&!task.groupInputs)continue;
  const bindings=groups.sort().map(id=>agentGroupContributors(run,board,id,foreignScopes?foreignScopes.find(s=>s.consumerTaskId===task.id&&s.groupId===id):task.groupInputs?.bindings.find(b=>b.groupId===id)?.foreignScope));if(bindings.some(b=>b.taskIds.includes(task.id)))fail('聚合组包含消费者自身，禁止隐式循环');
  const baseDependsOn=[...(task.groupInputs?.baseDependsOn??task.dependsOn)],contextSignatures=Object.fromEntries(sorted([...new Set(bindings.flatMap(b=>b.contextNodeIds))]).map(id=>[id,semanticSignature(board.nodes.find(n=>n.id===id)!,board.edges)])),groupInputs:AgentGroupInputState|undefined=bindings.length?{baseDependsOn,bindings,contextSignatures}:undefined,dependsOn=[...new Set([...baseDependsOn,...bindings.flatMap(b=>b.taskIds)])],afterTask={...task,dependsOn,groupInputs};
  const expected=agentTaskPhysicalSources(run,afterTask,board),actual=incoming.map(e=>e.source);if(actual.length!==expected.length||expected.some(id=>!actual.includes(id)))fail(`任务 ${task.id} 的组输入不能解释全部原依赖与物理边`);
  if(!same(task.dependsOn,dependsOn)||!same(task.groupInputs,groupInputs))changes.push({taskId:task.id,before:{dependsOn:[...task.dependsOn],...(task.groupInputs?{groupInputs:structuredClone(task.groupInputs)}:{})},after:{dependsOn,...(groupInputs?{groupInputs}:{})}});
 }
 if(!changes.length)fail('没有新的组输入变化；已确认的相同映射不重复采用');
 const next=run.tasks.map(t=>{const c=changes.find(c=>c.taskId===t.id);return c?{...t,dependsOn:c.after.dependsOn,groupInputs:c.after.groupInputs}:t}),visiting=new Set<string>(),done=new Set<string>();
 const visit=(id:string)=>{if(visiting.has(id))fail('聚合输入造成原DAG循环');if(done.has(id))return;visiting.add(id);next.find(t=>t.id===id)!.dependsOn.forEach(visit);visiting.delete(id);done.add(id)};next.forEach(t=>visit(t.id));return changes;
}
/** 组输出仍只允许当前run已明确绑定的消费者；手动/跨run/漏成员都保持阻断。 */
export function agentGroupOutputConsumers(run:AgentRuntimeRun,board:Board,nodeId:string,foreign?:{scope:AgentOutputConsumerScope;runs:readonly AgentRuntimeRun[]}):string[]{
 const node=board.nodes.find(n=>n.id===nodeId);if(!node)fail('原生产节点不存在');if(!node.parentId)return [];
 const ancestors=new Set<string>();let parentId:string|undefined=node.parentId,rootId=parentId;
 while(parentId){if(ancestors.has(parentId)||ancestors.size>=4)fail('原生产节点组归属循环或超过4层');ancestors.add(parentId);const g=board.nodes.find(n=>n.id===parentId);if(!isAgentMemberGroup(g)||g.data.ignored)fail('原生产节点须属于空闲有效普通组');rootId=g.id;parentId=g.parentId;}
 // 根内任一子组出口也必须可解释；不能只检查生产者的直接父组而漏掉祖先/旁支。
 const groupIds=new Set<string>();const visit=(id:string,depth:number)=>{if(depth>4||groupIds.has(id)||groupIds.size>=16)fail('原组树循环或超出4层/16组');groupIds.add(id);for(const g of board.nodes.filter(n=>n.parentId===id&&n.type==='group'))visit(g.id,depth+1);};visit(rootId,1);
 const consumers:string[]=[];
 for(const edge of board.edges.filter(e=>groupIds.has(e.source))){
  let owner=run,t=run.tasks.find(t=>t.nodeId===edge.target);if(!t&&foreign){const s=foreign.scope;if(!s.groupOutputs||s.producerRunId!==run.id||s.producerNodeId!==nodeId||s.boardId!==run.boardId)fail('外部组出口没有原生产者完整授权');const targets=foreign.runs.flatMap(r=>r.boardId===run.boardId&&r.applied?r.tasks.filter(t=>t.nodeId===edge.target).map(t=>({r,t})):[]);if(targets.length!==1||!s.groupOutputs.bindings.some(b=>b.runId===targets[0].r.id&&b.taskId===targets[0].t.id&&b.groupId===edge.source)||!s.consumers.some(c=>c.runId===targets[0].r.id&&c.taskId===targets[0].t.id))fail('外部组出口缺完整唯一消费者证明');owner=targets[0].r;t=targets[0].t;}
  if(!t||!t.groupInputs?.bindings.some(b=>b.groupId===edge.source))fail('组出口有未明确纳入原run的消费者');
  const actual=agentTaskPhysicalSources(owner,t,board),incoming=board.edges.filter(e=>e.target===t.nodeId).map(e=>e.source);if(incoming.length!==actual.length||actual.some(id=>!incoming.includes(id)))fail('组消费者物理输入已变化');consumers.push(t.nodeId);
 }
 return [...new Set(consumers)];
}
export function agentTaskGroupConfiguration(run:AgentRuntimeRun,task:AgentRuntimeTask,board:Board){return task.groupInputs?{state:task.groupInputs,actual:task.groupInputs.bindings.map(g=>agentGroupContributors(run,board,g.groupId,g.foreignScope))}:undefined;}
const quarantined=new Set<string>();
export const quarantineAgentGroupInput=(id:string)=>{quarantined.add(id)};
export const clearAgentGroupInputQuarantine=(id:string)=>{quarantined.delete(id)};
export const hasPendingAgentGroupInput=(r:AgentRuntimeRun)=>!!r.groupInputAdoption&&(!['committed','abandoned'].includes(r.groupInputAdoption.phase)||quarantined.has(r.groupInputAdoption.id));
