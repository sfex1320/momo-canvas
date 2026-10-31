import type {AgentInputDownstreamScope,AgentInputGroupScopeProof,AgentRuntimeRun,AppNode,AgentInputRebindEdge} from '../types';
import {affectedAgentTasks} from './plan';
import {agentTaskPhysicalSources,agentGroupOutputConsumers,hasPendingAgentGroupInput} from './groupInputs';
import {agentOutputGroupScope} from '../canvasTask/outputGroupScope';
import {validateAgentGroupInputRun} from './groupInputAdoption';
type Board={nodes:AppNode[];edges:AgentInputRebindEdge[]};
// 原Tauri持久库可能调整对象键序；比较结构语义，不能把键序变化当DAG变化。
const ordered=(v:unknown):unknown=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,ordered(x)])):v;
const same=(a:unknown,b:unknown)=>JSON.stringify(ordered(a))===JSON.stringify(ordered(b));
function fail(s:string):never{throw Error(s)}
/** 新组合只认该任务最近一次明确committed的静态文字组；不跳过较新的失败/未发布声明找旧授权。 */
function downstreamTextGroupProof(run:AgentRuntimeRun,board:Board,task:AgentRuntimeRun['tasks'][number]){
 const state=task.groupInputs,node=board.nodes.filter(n=>n.id===task.nodeId);
 if(!state||node.length!==1||node[0].type!==task.kind||node[0].parentId||node[0].data.ignored)fail('下游文字组消费者原归属不唯一或已变化');
 let adoption:AgentRuntimeRun['groupInputAdoption'];const seen=new Set<string>();
 for(let r=run.groupInputAdoption;r;r=r.previous){
  if(seen.size>=32||seen.has(r.id)||r.runId!==run.id||r.boardId!==run.boardId)fail('下游文字组采用历史循环、越界或错归属');seen.add(r.id);
  if(!adoption&&r.changes.some(c=>c.taskId===task.id))adoption=r;
 }
 const changes=adoption?.changes.filter(c=>c.taskId===task.id),change=changes?.[0];
 if(!adoption||adoption.phase!=='committed'||changes?.length!==1||!change||adoption.baseRevision+1>run.revision||!same(change.after,{dependsOn:task.dependsOn,groupInputs:state}))fail('下游文字组缺少此任务最近committed的完整声明');
 const groups=state.bindings.map(binding=>{
  const roots=board.nodes.filter(n=>n.id===binding.groupId),group=roots[0],members=board.nodes.filter(n=>n.parentId===binding.groupId);
  if(binding.taskIds.length||binding.foreignScope||binding.groupTree||roots.length!==1||group.type!=='group'||group.parentId||group.data.ignored||group.data.status==='running'||group.data.layerGroup||group.data.artboard||group.data.posterJob||!members.length||members.length>64||members.length!==binding.contextNodeIds.length||members.some(n=>n.type!=='prompt'||n.data.ignored||n.data.status==='running'||typeof n.data.text!=='string'||!binding.contextNodeIds.includes(n.id)||run.tasks.some(t=>t.nodeId===n.id)||board.nodes.filter(x=>x.id===n.id).length!==1)||[group,...members].some(n=>!Number.isFinite(n.position.x)||!Number.isFinite(n.position.y))||board.edges.some(e=>e.target===group.id||members.some(n=>n.id===e.target)))fail('下游仅开放明确采用的顶层普通组及独立静态prompt，不接媒体/任务/嵌套或特殊组');
  // 复用原组完整结构/边快照；仅本消费者的组出口可被此分支解释。
  const snapshot=agentOutputGroupScope(board,members[0].id,[task.nodeId]),orderedMembers=[...members].sort((a,b)=>a.position.y-b.position.y||a.position.x-b.position.x);
  return{groupId:binding.groupId,snapshot,memberOrder:orderedMembers.map(n=>n.id),contexts:orderedMembers.map(n=>({id:n.id,type:n.type,parentId:n.parentId,position:n.position,data:ordered(n.data),signature:state.contextSignatures[n.id]}))};
 });
 return{taskId:task.id,nodeId:task.nodeId,adoptionId:adoption.id,adoptionRevision:adoption.baseRevision+1,adoption:ordered({runHash:adoption.runHash,afterRunHash:adoption.afterRunHash,boardSignature:adoption.boardSignature,preparedAt:adoption.preparedAt,finishedAt:adoption.finishedAt,change}),groupInputs:ordered(state),groups};
}
/** 只冻结拓扑身份；不把正常新产出/运行状态冻结为旧版本。根入边仍由原重绑回执独立CAS。 */
export function agentInputDownstreamScope(run:AgentRuntimeRun,board:Board,taskId:string,consumerKind:'comfy'|'imageGen'|'videoGen'='comfy'):AgentInputDownstreamScope|undefined{
 const affected=affectedAgentTasks(run.tasks,taskId),root=run.tasks.find(t=>t.id===taskId)!,rootNode=board.nodes.find(n=>n.id===root.nodeId);
 if(!rootNode||root.kind!==consumerKind||rootNode.type!==consumerKind||rootNode.data.ignored)fail('输入重绑须为原有效消费者，旧回执仍只认Comfy');
 let groupScope:string|undefined,groupAdoptionId:string|undefined;const groupConsumers=new Set<string>();
 if(rootNode.parentId){
  if(consumerKind!=='comfy'||root.groupInputs||!run.groupInputAdoption||hasPendingAgentGroupInput(run)||affected.length<2)fail('组内输入只支持已有明确组出口的中间Comfy根');
  validateAgentGroupInputRun(run);
  const sources=board.edges.filter(e=>e.target===root.nodeId).map(e=>board.nodes.find(n=>n.id===e.source));
  if(sources.filter(n=>n?.type==='image').length!==1||sources.some(n=>!n||n.parentId||n.data.ignored||!['image','prompt','llmText'].includes(n.type)))fail('组内Comfy根仅接受一张独立静态图及顶层文字输入');
  for(const nodeId of agentGroupOutputConsumers(run,board,root.nodeId)){const consumer=run.tasks.find(t=>t.nodeId===nodeId);if(!consumer||!affected.includes(consumer.id)||!consumer.dependsOn.includes(taskId))fail('组出口消费者未明确纳入原同run闭包');groupConsumers.add(nodeId);}
  if(!groupConsumers.size)fail('组内根缺少已采用的原组出口消费者');
  for(let i:AgentRuntimeRun['groupInputAdoption']=run.groupInputAdoption;i;i=i.previous)if(i.phase==='committed'){groupAdoptionId=i.id;break;}
  if(!groupAdoptionId)fail('组内根缺少已发布组采用身份');
  // 根全部入边另由原before/afterEdges逐边CAS；从组快照排除，避免合法换图误报为组结构变化。
  groupScope=agentOutputGroupScope({...board,edges:board.edges.filter(e=>e.target!==root.nodeId)},root.nodeId,[...groupConsumers]);
 }
 if(affected.length===1){if(board.edges.some(e=>e.source===root.nodeId))fail('叶任务有未解释的下游出口');return;}
 if(affected.length>32)fail('中间输入闭包超过32项');
 const ids=new Set(affected),tasks=affected.map(id=>run.tasks.find(t=>t.id===id)!),nodes=tasks.map(t=>board.nodes.find(n=>n.id===t.nodeId));
 if(new Set(tasks.map(t=>t.nodeId)).size!==tasks.length)fail('中间输入任务节点重复');
 const downstreamTextGroups=new Map<string,ReturnType<typeof downstreamTextGroupProof>>(),grouped=tasks.filter(t=>t.id!==taskId&&t.groupInputs&&!(groupScope&&groupConsumers.has(t.nodeId)));
 if(grouped.length){
  if(consumerKind!=='comfy'||rootNode.parentId||hasPendingAgentGroupInput(run))fail('下游文字组组合仅支持顶层Comfy根及已结束的原组采用');
  validateAgentGroupInputRun(run);
  for(const task of grouped){agentTaskPhysicalSources(run,task,board);downstreamTextGroups.set(task.nodeId,downstreamTextGroupProof(run,board,task));}
 }
 for(const [i,t]of tasks.entries()){
  const n=nodes[i];if(!n||n.type!==t.kind||n.parentId&&!(groupScope&&t.id===taskId)||n.data.ignored||t.groupInputs&&!(t.id===taskId&&run.groupInputAdoption||groupScope&&groupConsumers.has(t.nodeId)||downstreamTextGroups.has(t.nodeId)))fail('中间输入闭包的分组或下游声明未获原scope明确解释');
  if(t.id!==taskId){const expected=agentTaskPhysicalSources(run,t,board),actual=board.edges.filter(e=>e.target===t.nodeId).map(e=>e.source);if(actual.length!==expected.length||expected.some(id=>actual.filter(x=>x===id).length!==1))fail('中间输入下游物理边不能由原DAG解释');}
  for(const edge of board.edges.filter(e=>e.source===n.id)){const consumer=run.tasks.find(x=>x.nodeId===edge.target);if(!consumer||!ids.has(consumer.id)||!consumer.dependsOn.includes(t.id))fail('中间输入闭包存在未纳入原run的消费者或组出口');}
 }
 const visiting=new Set<string>(),done=new Set<string>();const visit=(id:string)=>{if(visiting.has(id))fail('中间输入原DAG存在循环');if(done.has(id))return;visiting.add(id);tasks.find(t=>t.id===id)!.dependsOn.filter(id=>ids.has(id)).forEach(visit);visiting.delete(id);done.add(id);};affected.forEach(visit);
 // 与原orderedInEdges按位置排序一致，只冻结下游引用顺序，不重写其媒体收集。
 const inputOrder=(nodeId:string)=>{const edges=board.edges.filter(e=>e.target===nodeId);for(const e of edges){const n=board.nodes.find(n=>n.id===e.source);if(!n)fail('中间输入引用节点缺失');if(n.parentId||n.type==='group'&&!(groupScope&&groupConsumers.has(nodeId)&&run.tasks.find(t=>t.nodeId===nodeId)?.groupInputs?.bindings.some(b=>b.groupId===n.id)||downstreamTextGroups.get(nodeId)?.groups.some(g=>g.groupId===n.id)))fail('中间输入下游引用不接管未明确分组来源');}return edges.sort((a,b)=>{const x=board.nodes.find(n=>n.id===a.source)!,y=board.nodes.find(n=>n.id===b.source)!;return x.position.y-y.position.y||x.position.x-y.position.x;}).map(e=>e.source);};
 const nodeIds=new Set(tasks.map(t=>t.nodeId)),topology=JSON.stringify({schemaVersion:1,rootTaskId:taskId,...(groupScope?{groupScope,groupAdoptionId}:{}),...(downstreamTextGroups.size?{downstreamTextGroups:[...downstreamTextGroups.values()]}:{}),tasks:tasks.map((t,i)=>({id:t.id,nodeId:t.nodeId,kind:t.kind,dependsOn:[...t.dependsOn],...(t.id===taskId?{}:{inputs:[...t.inputs],inputOrder:inputOrder(t.nodeId)}),...(groupScope&&t.groupInputs?{groupInputs:ordered(t.groupInputs)}:{}),parentId:nodes[i]!.parentId,ignored:!!nodes[i]!.data.ignored})),edges:board.edges.filter(e=>nodeIds.has(e.source)||nodeIds.has(e.target)&&e.target!==root.nodeId).map(e=>({id:e.id,source:e.source,target:e.target,sourceHandle:e.sourceHandle??'out',targetHandle:e.targetHandle??'in'})).sort((a,b)=>a.id.localeCompare(b.id))});
 if(topology.length>16384||downstreamTextGroups.size&&new TextEncoder().encode(topology).byteLength>16384)fail('中间输入拓扑超过16KiB');return{schemaVersion:1,kind:'same-run-dag',taskIds:affected,topology};
}
export function validateAgentInputDownstreamScope(value:AgentInputDownstreamScope|undefined,taskId:string,affected:string[]){
 if(value===undefined){if(affected.length!==1||affected[0]!==taskId)fail('旧叶回执不能扩大重绑闭包');return;}
 if(!value||Object.keys(value).some(k=>!['schemaVersion','kind','taskIds','topology'].includes(k))||value.schemaVersion!==1||value.kind!=='same-run-dag'||!Array.isArray(value.taskIds)||value.taskIds.length<2||!same(value.taskIds,affected)||value.taskIds[0]!==taskId||typeof value.topology!=='string'||!value.topology||value.topology.length>16384)fail('中间输入scope版本/原闭包凭证无效');
 let topology;try{topology=JSON.parse(value.topology);}catch{fail('中间输入拓扑不是JSON');}if(topology.schemaVersion!==1||topology.rootTaskId!==taskId||!Array.isArray(topology.tasks)||!same(topology.tasks.map((t:{id:string})=>t.id),affected))fail('中间输入拓扑与原闭包不一致');
}
/** 仅从已经重算校验的原scope投影；旧scope没有组字段时仍不授予组内改边。 */
export function agentInputGroupScopeProof(scope:AgentInputDownstreamScope|undefined):AgentInputGroupScopeProof|undefined{
 if(!scope)return;const topology=JSON.parse(scope.topology);if(topology.groupScope===undefined)return;
 const consumerNodeIds=(topology.tasks as Array<{nodeId:string;groupInputs?:unknown}>).filter(t=>t.groupInputs).map(t=>t.nodeId);
 if(typeof topology.groupScope!=='string'||!topology.groupScope||!consumerNodeIds.length)fail('原组scope缺少完整结构或消费者证明');return{signature:topology.groupScope,consumerNodeIds};
}
/** 必须沿原凭证比较；undefined表示旧叶合同，不能据当前DAG自动升级。 */
export function assertAgentInputDownstreamCurrent(run:AgentRuntimeRun,board:Board,taskId:string,scope:AgentInputDownstreamScope|undefined,consumerKind:'comfy'|'imageGen'|'videoGen'='comfy'){const actual=agentInputDownstreamScope(run,board,taskId,consumerKind);if(!same(actual,scope))fail('原输入重绑下游范围/拓扑发生变化，旧scope未放行');}
