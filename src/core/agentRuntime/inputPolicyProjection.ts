import type {AgentRuntimeRun,AgentInputRebindRecord,AppNode,AgentInputRebindEdge} from '../types';
import {validateAgentGroupInputRun} from './groupInputAdoption';
import {validateAgentInputDownstreamScope,assertAgentInputDownstreamCurrent} from './inputDownstreamScope';

/** 仅供明确新换图事务核对旧 flat 凭证；不是运行、恢复或改写旧回执的授权。 */
export function agentLegacyNativeInputProjection(run:AgentRuntimeRun,record:AgentInputRebindRecord,board:{activeId:string;nodes:AppNode[];edges:AgentInputRebindEdge[]}){
 function fail():never{throw Error('旧原生输入不能按当前文字组衔接，保留原凭证');}
 validateAgentGroupInputRun(run);
 const task=run.tasks.find(t=>t.id===record.taskId),node=board.nodes.find(n=>n.id===record.targetNodeId);
 if(!task||!node||run.boardId!==board.activeId||record.runId!==run.id||record.boardId!==run.boardId||record.phase!=='committed'||!['imageGen','videoGen'].includes(record.consumerKind??'')||task.kind!==record.consumerKind||node.type!==task.kind||task.nodeId!==node.id||node.parentId||record.groupInputs||record.groupAdoptionId||record.afterBatchId||run.inputRebindBatch||!task.groupInputs||task.groupInputs.bindings.some(b=>b.taskIds.length||b.contextNodeIds.some(id=>board.nodes.find(n=>n.id===id)?.type!=='prompt')))fail();
 // 复用已保存的完整原scope逐值比较；undefined仍是原叶合同，绝不据新DAG补写scope。
 validateAgentInputDownstreamScope(record.downstreamScope,task.id,record.affected);
 assertAgentInputDownstreamCurrent(run,board,task.id,record.downstreamScope,record.consumerKind as 'imageGen'|'videoGen');
 let adoption:AgentRuntimeRun['groupInputAdoption']=run.groupInputAdoption;
 while(adoption&&!(adoption.phase==='committed'&&adoption.changes.some(c=>c.taskId===task.id)))adoption=adoption.previous;
 const change=adoption?.changes.find(c=>c.taskId===task.id);
 if(!adoption||adoption.phase!=='committed'||adoption.baseRevision<record.baseRevision+1||!change||change.before.groupInputs||!change.after.groupInputs||JSON.stringify(change.before.dependsOn)!==JSON.stringify(record.dependsOn)||JSON.stringify(change.after.dependsOn)!==JSON.stringify(record.dependsOn))fail();
 const groups=new Set(task.groupInputs.bindings.map(b=>b.groupId));
 return {task:{...task,groupInputs:undefined},board:{...board,edges:board.edges.filter(e=>e.target!==node.id||!groups.has(e.source))}};
}
