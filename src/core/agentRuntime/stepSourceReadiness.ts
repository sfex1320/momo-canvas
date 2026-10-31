import type {AgentRuntimeRun,AgentRuntimeTask,AppNode,AgentInputRebindEdge} from '../types';
import {assertAgentOutputConsumerSourcesReady} from './outputConsumerReceipts';
import {assertAgentForeignGroupSourceScopeCurrent} from './foreignGroupScope';
import {agentFingerprint} from './fingerprint';

type StepBoard={activeId:string;nodes:AppNode[];edges:AgentInputRebindEdge[]};
/** 原单步预检先核真实来源；仅检查本任务物理祖先，不替换完整run/runs或回填旧组证明。 */
export function assertAgentStepSourceReadiness(run:AgentRuntimeRun,task:AgentRuntimeTask,runs:readonly AgentRuntimeRun[],board:StepBoard):void{
 assertAgentOutputConsumerSourcesReady(run,runs,board,task.id);
 const ancestors=new Set<string>();
 const visit=(id:string)=>{if(ancestors.has(id))return;const node=board.nodes.find(n=>n.id===id);if(!node||node.data.ignored)return;ancestors.add(id);for(const edge of board.edges.filter(e=>e.target===id))visit(edge.source);if(node.type==='group')for(const child of board.nodes.filter(n=>n.parentId===id))visit(child.id);};
 visit(task.nodeId);
 for(const owner of runs){
  if(owner.boardId!==run.boardId)continue;
  for(const consumer of owner.tasks){
   if(!ancestors.has(consumer.nodeId))continue;
   for(const binding of consumer.groupInputs?.bindings??[]){
    const scope=binding.foreignScope;if(!scope||!board.edges.some(e=>e.source===binding.groupId&&e.target===consumer.nodeId))continue;
    if(scope.consumerRunId!==owner.id||scope.consumerTaskId!==consumer.id||scope.consumerNodeId!==consumer.nodeId||scope.groupId!==binding.groupId)throw Error('原任务物理祖先的组来源绑定身份不符');
    assertAgentForeignGroupSourceScopeCurrent(scope,runs,board,agentFingerprint);
   }
  }
 }
}
