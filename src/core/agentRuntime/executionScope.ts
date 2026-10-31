import type {AgentRuntimeTask} from '../types';
/** 指定任务只复核真实依赖闭包；独立已完成任务不因全局配置变化被迫重跑。 */
export function agentTaskExecutionScope(tasks:readonly AgentRuntimeTask[],onlyTask?:string):Set<string>{
 const byId=new Map(tasks.map(t=>[t.id,t])),byNode=new Map(tasks.map(t=>[t.nodeId,t.id]));
 if(byId.size!==tasks.length||byNode.size!==tasks.length)throw Error('执行任务ID或节点归属重复');
 if(onlyTask===undefined)return new Set(byId.keys());
 const found=new Set<string>(),path=new Set<string>();
 const visit=(id:string)=>{if(path.has(id))throw Error('执行依赖出现循环');if(found.has(id))return;const t=byId.get(id);if(!t)throw Error('指定执行任务或依赖不存在');path.add(id);
  const dependencies=new Set([...t.dependsOn,...t.inputs.flatMap(node=>byNode.has(node)?[byNode.get(node)!]:[]),...(t.groupInputs?.bindings.flatMap(b=>b.taskIds)??[])]);
  for(const dep of dependencies)visit(dep);path.delete(id);found.add(id);
 };visit(onlyTask);return found;
}
/** 自动批次只执行明确根节点及必要的已有待办；blocked/审批/失败绝不被自动唤醒。 */
export function agentAutomaticBatchScope(tasks:readonly AgentRuntimeTask[],rootIds?:readonly string[]):{execution:string[];validation:string[]}{
 const runnable=(t:AgentRuntimeTask)=>['pending','ready'].includes(t.status)||t.status==='needs_review'&&!!t.contentReviewPending&&t.attempts[t.attempts.length-1]?.status==='done';
 const roots=rootIds===undefined?tasks.filter(runnable).map(t=>t.id):[...rootIds];
 if(roots.length>32||new Set(roots).size!==roots.length||roots.some(id=>typeof id!=='string'||!tasks.some(t=>t.id===id)))throw Error('自动批次根任务无效/重复');
 const validation=new Set<string>();for(const id of roots)for(const dep of agentTaskExecutionScope(tasks,id))validation.add(dep);
 const execution=tasks.filter(t=>validation.has(t.id)&&runnable(t)).map(t=>t.id),selected=new Set(execution);
 for(const id of validation){const t=tasks.find(t=>t.id===id)!;if(t.status!=='succeeded'&&!selected.has(id))throw Error('自动批次前置已阻塞/待审/审批/取消，须显式核对原项，不能唤醒历史任务');}
 return{execution,validation:[...validation]};
}
export function agentDirectorSyncIndices(shots:readonly {taskId:string}[],onlyTask?:string,tasks?:readonly Pick<AgentRuntimeTask,'id'|'kind'>[]){
 if(onlyTask!==undefined&&shots.filter(s=>s.taskId===onlyTask).length!==1){const selected=tasks?.filter(t=>t.id===onlyTask);if(selected?.length===1&&['prompt','note','llmText','imageGen'].includes(selected[0].kind))return [];throw Error('指定同步镜头不属于唯一原绑定');}
 return shots.flatMap((s,i)=>onlyTask===undefined||s.taskId===onlyTask?[i]:[]);
}
