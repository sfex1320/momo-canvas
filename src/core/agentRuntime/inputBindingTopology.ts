import type {AgentRuntimeRun,AgentRuntimeTask,AgentInputRebindRecord,AgentInputRebindBatchMember,AgentInputRebindEdge} from '../types';
import {agentTaskDeclaredPhysicalSources,agentTaskPhysicalSources,hasPendingAgentGroupInput} from './groupInputs';
import {agentInputTaskMetadataAt} from './inputGroupHistory';

type Binding=Pick<AgentInputRebindRecord,'taskId'|'targetNodeId'|'baseRevision'|'dependsOn'|'groupInputs'|'groupAdoptionId'>;
const ordered=(v:unknown):unknown=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,ordered(x)])):v;
const same=(a:unknown,b:unknown)=>JSON.stringify(ordered(a))===JSON.stringify(ordered(b));
// 原boardStore冷加载会把缺省端口补为out/in；等价表示不应隔离原事务，其他端口仍逐值比较。
const edgeValue=(edges:AgentInputRebindEdge[])=>edges.map(e=>[e.id,e.source,e.target,e.sourceHandle??'out',e.targetHandle??'in']);
const metadata=(t:Pick<AgentRuntimeTask,'dependsOn'|'groupInputs'>)=>({dependsOn:t.dependsOn,...(t.groupInputs?{groupInputs:t.groupInputs}:{})});
function fail(s:string):never{throw Error(s)}
/** 组变更不能顺带批准独立图片边、未涉及依赖边或仍保留组边的ID/handles变化。 */
function assertUnchangedEdges(run:AgentRuntimeRun,old:Pick<AgentRuntimeTask,'dependsOn'|'groupInputs'>,current:Pick<AgentRuntimeTask,'dependsOn'|'groupInputs'>,inputs:string[],before:AgentInputRebindEdge[],after:AgentInputRebindEdge[]){
 const groups=[...(old.groupInputs?.bindings??[]),...(current.groupInputs?.bindings??[])],fixed=new Set(inputs.filter(id=>!groups.some(g=>g.contextNodeIds.includes(id))));
 for(const id of old.dependsOn.filter(id=>current.dependsOn.includes(id)&&!groups.some(g=>g.taskIds.includes(id)))){const node=run.tasks.find(t=>t.id===id)?.nodeId;if(!node)fail('未涉及组变更的原依赖不存在');fixed.add(node);}
 for(const g of old.groupInputs?.bindings??[])if(current.groupInputs?.bindings.some(n=>n.groupId===g.groupId))fixed.add(g.groupId);
 for(const source of fixed)if(!same(edgeValue(before.filter(e=>e.source===source)),edgeValue(after.filter(e=>e.source===source))))fail('组变更不能覆盖未涉及的原输入边ID或handles');
}
/** 原组身份留在新回执，旧历史不会为兼容而被回填。 */
export function agentInputGroupReceipt(run:AgentRuntimeRun,task:AgentRuntimeTask){
 if(hasPendingAgentGroupInput(run))fail('组输入尚待核对，不冻结新重绑来源');
 agentInputTaskMetadataAt(run,task.id,run.revision);
 for(let r=run.groupInputAdoption;r;r=r.previous)if(r.phase==='committed')return {groupAdoptionId:r.id,...(task.groupInputs?{groupInputs:structuredClone(task.groupInputs)}:{})};
 if(task.groupInputs)fail('组声明缺少原采用身份');return {};
}
/** 只接受可从当前原组历史倒推的元数据；普通依赖/旧回执仍按原规则。 */
export function assertAgentInputBindingMetadata(run:AgentRuntimeRun,row:Binding,legacyTask?:AgentRuntimeTask){
 const original=agentInputTaskMetadataAt(run,row.taskId,row.baseRevision),task=run.tasks.find(t=>t.id===row.taskId);
 const frozen={dependsOn:row.dependsOn,...(row.groupInputs?{groupInputs:row.groupInputs}:legacyTask?.groupInputs?{groupInputs:legacyTask.groupInputs}:{})};
 if(!task||task.nodeId!==row.targetNodeId||!same(original,frozen))fail('输入回执与当时原组/逻辑依赖不符');
 if(row.groupAdoptionId!==undefined){
  let expected;for(let r=run.groupInputAdoption;r;r=r.previous)if(r.phase==='committed'&&r.baseRevision+1<=row.baseRevision){expected=r;break;}
  if(!expected||expected.id!==row.groupAdoptionId||expected.runId!==run.id||expected.boardId!==run.boardId)fail('输入回执组采用身份不是当时原版本');
 }else if(row.groupInputs||original.groupInputs&&!legacyTask)fail('输入回执缺少原组采用身份');
 return {...task,...structuredClone(original),groupInputs:original.groupInputs?structuredClone(original.groupInputs):undefined};
}
/** 落库只核冻结的逻辑→物理声明；现场成员及文件仍由原组宿主重新验证。 */
export function assertAgentInputBindingEdges(run:AgentRuntimeRun,row:Binding,inputs:string[],edges:AgentInputRebindEdge[],legacyTask?:AgentRuntimeTask){
 const task={...assertAgentInputBindingMetadata(run,row,legacyTask),inputs},expected=agentTaskDeclaredPhysicalSources(run,task,edges);
 if(edges.some(e=>e.target!==row.targetNodeId)||edges.length!==expected.length||expected.some(id=>edges.filter(e=>e.source===id).length!==1))fail('输入回执不能解释当时全部物理边');
}
/** 后续明确组变更可改变物理边；没有该证明时继续逐边比较，不能吞掉用户新连线。 */
export function assertAgentInputBindingCurrent(run:AgentRuntimeRun,row:Binding,inputs:string[],frozenEdges:AgentInputRebindEdge[],board:{nodes:import('../types').AppNode[];edges:AgentInputRebindEdge[]},legacyTask?:AgentRuntimeTask){
 const old=assertAgentInputBindingMetadata(run,row,legacyTask),task=run.tasks.find(t=>t.id===row.taskId)!;
 if(hasPendingAgentGroupInput(run)||!same(task.inputs,inputs))fail('输入绑定当前引用或原组事务变化');
 const actual=board.edges.filter(e=>e.target===task.nodeId),expected=agentTaskPhysicalSources(run,task,board);
 if(actual.length!==expected.length||expected.some(id=>actual.filter(e=>e.source===id).length!==1))fail('输入绑定当前物理边未获原组声明解释');
 if(same(metadata(old),metadata(task))&&!same(edgeValue(actual),edgeValue(frozenEdges)))fail('输入绑定未有后续组变更，原物理边发生变化');
 assertUnchangedEdges(run,old,task,inputs,frozenEdges,actual);
}
export function agentInputBatchOriginalTask(run:AgentRuntimeRun,member:AgentInputRebindBatchMember,record:NonNullable<AgentRuntimeRun['inputRebindBatch']>){
 return record.beforeRuns.find(r=>r.id===run.id)?.tasks.find(t=>t.id===member.taskId);
}
export function assertAgentInputBindingHistory(run:AgentRuntimeRun){
 const rows:AgentInputRebindRecord[]=[];for(let r=run.inputRebind;r;r=r.previous){if(rows.length>=32||rows.includes(r))fail('输入历史循环或超过32层');rows.push(r);assertAgentInputBindingEdges(run,r,r.beforeInputs,r.beforeEdges);}
 for(let index=0;index<rows.length;index++){const r=rows[index],p=rows.slice(index+1).find(p=>p.taskId===r.taskId);if(!p||r.afterBatchId)continue;
  if(same({dependsOn:r.dependsOn,groupInputs:r.groupInputs},{dependsOn:p.dependsOn,groupInputs:p.groupInputs})&&!same(edgeValue(r.beforeEdges),edgeValue(p.phase==='committed'?p.afterEdges:p.beforeEdges)))fail('输入父历史物理边变化没有组变更证明');
  assertUnchangedEdges(run,p,r,r.beforeInputs,p.phase==='committed'?p.afterEdges:p.beforeEdges,r.beforeEdges);
 }
}
export function assertAgentInputBatchSingleEdges(run:AgentRuntimeRun,member:AgentInputRebindBatchMember,row:AgentInputRebindRecord){if(!!row.referenceScope!==!!member.referenceScope||row.referenceScope&& !same(row.referenceScope.before,member.referenceScope!.after))fail('集合后的原单项必须衔接完整有序来源证明');if((row.consumerKind??'comfy')!==(member.consumerKind??'comfy'))fail('集合与后续单项消费者类别不一致');assertUnchangedEdges(run,member,row,row.beforeInputs,member.afterEdges,row.beforeEdges);}

/** 只读重算旧策略：仅完整committed祖先、原metadata/物理边/文件scope精确恢复，不修改旧记录。 */
export function agentInputBatchGroupPolicyProjection(run:AgentRuntimeRun,before:AgentRuntimeRun,member:AgentInputRebindBatchMember,board:{nodes:import('../types').AppNode[];edges:AgentInputRebindEdge[]}){
 const task=run.tasks.find(t=>t.id===member.taskId),old=before.tasks.find(t=>t.id===member.taskId);
 if(!task||!old||!member.groupInputs||member.promptTaskGroupScope||member.groupInputs.bindings.some(b=>b.taskIds.length||b.groupTree||b.foreignScope)||!same(metadata(task),metadata(old))||!same(metadata(task),{dependsOn:member.dependsOn,groupInputs:member.groupInputs}))fail('集合历史策略仅接精确恢复的原静态文字组');
 assertAgentInputBindingCurrent(run,member,member.afterInputs,member.afterEdges,board,old);
 let original=before.groupInputAdoption;while(original&&!original.changes.some(c=>c.taskId===task.id))original=original.previous;
 if(!original||original.phase!=='committed')fail('集合历史策略缺少原任务完整committed采用');
 const seen=new Set<string>();let ancestor:AgentRuntimeRun['groupInputAdoption'];
 for(let r=run.groupInputAdoption;r;r=r.previous){if(seen.size>=32||seen.has(r.id)||r.runId!==run.id||r.boardId!==run.boardId||r.phase!=='committed'||r.finishedAt===undefined)fail('集合历史策略衔接含未提交/错归属或循环记录');seen.add(r.id);if(!same({contextFiles:r.contextFiles,sourceFiles:r.sourceFiles,foreignFiles:r.foreignFiles,foreignScopes:r.foreignScopes},{contextFiles:original.contextFiles,sourceFiles:original.sourceFiles,foreignFiles:original.foreignFiles,foreignScopes:original.foreignScopes}))fail('集合历史策略衔接文件scope已变化');if(r.id===original.id){ancestor=r;break;}}
 if(!ancestor||!same(ancestor,original))fail('集合历史策略原完整采用不在当前连续历史');
 const current=run.groupInputAdoption!;
 if(!same({contextFiles:current.contextFiles,sourceFiles:current.sourceFiles,foreignFiles:current.foreignFiles,foreignScopes:current.foreignScopes},{contextFiles:original.contextFiles,sourceFiles:original.sourceFiles,foreignFiles:original.foreignFiles,foreignScopes:original.foreignScopes}))fail('集合历史策略文件scope没有精确恢复');
 // 原倒推函数核每次after→before连接；不能仅凭最新state相等跳过中间记录。
 agentInputTaskMetadataAt(run,task.id,original.baseRevision+1);
 return {...run,groupInputAdoption:ancestor};
}
/** Runtime私有端口的run投影只可指向当前原run的完整committed祖先，不能换模型/输入/任务。 */
export function assertAgentInputPolicyRunProjection(actual:AgentRuntimeRun,projected:AgentRuntimeRun,task:AgentRuntimeTask,node:import('../types').AppNode,board:{activeId:string;nodes:import('../types').AppNode[];edges:AgentInputRebindEdge[]},current:{activeId:string|null;nodes:import('../types').AppNode[];edges:AgentInputRebindEdge[]}){
 if(!actual.applied||actual.id!==projected.id||actual.boardId!==projected.boardId||board.activeId!==actual.boardId||!same({activeId:board.activeId,nodes:board.nodes,edges:board.edges},{activeId:current.activeId,nodes:current.nodes,edges:current.edges})||actual.tasks.filter(t=>t.id===task.id&&t.nodeId===node.id&&t.kind===node.type).length!==1||!same(actual.tasks.find(t=>t.id===task.id),task)||current.nodes.filter(n=>n.id===node.id).length!==1||!same(current.nodes.find(n=>n.id===node.id),node)||!same({...actual,groupInputAdoption:undefined},{...projected,groupInputAdoption:undefined}))fail('历史策略投影改变当前原run/board/任务/模型或输入');
 const seen=new Set<string>();let found=false;for(let r=actual.groupInputAdoption;r;r=r.previous){if(seen.size>=32||seen.has(r.id)||r.runId!==actual.id||r.boardId!==actual.boardId||r.phase!=='committed'||r.finishedAt===undefined)fail('历史策略投影缺少连续committed身份');seen.add(r.id);if(same(r,projected.groupInputAdoption)){found=true;break;}}
 if(!found)fail('历史策略投影不是当前原完整采用祖先');
 return projected;
}
