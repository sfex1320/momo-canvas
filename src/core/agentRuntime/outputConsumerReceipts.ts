import type {AgentRuntimeRun,AgentAssetReplacementRecord,AgentOutputConsumerReceipt,AgentRuntimeTask,AgentOutputConsumerRoute,AppNode,AgentInputRebindEdge} from '../types';
import {agentPublishedAssetReplacementRun} from './assetReplacement';
import type {AgentAssetReplacementPorts} from './assetReplacement';
import {agentFingerprint} from './fingerprint';
import {agentOutputGroupScope} from '../canvasTask/outputGroupScope';
import {agentForeignConsumerGroupSignature} from './foreignGroupScope';
import type {AgentGroupOutputRebinding,AgentGroupForeignScope,AgentGroupSourceAdvance} from '../types';
import {agentOutputScopeForProof,validateAgentCurrentOutputRecord} from './outputConsumers';
import {semanticSignature} from '../canvasTask/plan';
import {affectedAgentTasks} from './plan';
import {applyAgentGroupOutputRebinding,agentEffectiveGroupInputs} from './groupOutputBindings';
const terminal=new Set(['committed','abandoned']),phases=new Set(['prepared','output_applied','board_saved','committed','abandoned','conflict']);
const stable=(v:unknown):string=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b))):x);
function fail(s:string):never{throw Error('跨任务输出采用：'+s);}
const published=(i:AgentAssetReplacementRecord)=>i.phase==='committed'||i.phase==='conflict'&&i.finishedAt!==undefined;
const pendingView=(r:AgentRuntimeRun)=>({...r,status:'paused' as const,authorization:undefined});
function receipt(i:AgentAssetReplacementRecord,id:string):AgentOutputConsumerReceipt{const p=i.sharedOutput!.scope.participants.find(p=>p.runId===id);if(!p||id===i.runId)fail('消费者不属于原明确集合');return{schemaVersion:1,id:i.id,ownerRunId:i.runId,ownerTaskId:i.taskId,runId:id,boardId:i.boardId,baseRevision:p.baseRevision,scopeSignature:i.sharedOutput!.scope.signature,affectedTaskIds:[...p.affectedTaskIds],phase:i.phase,preparedAt:i.preparedAt,...(i.finishedAt!==undefined?{finishedAt:i.finishedAt}:{}),...(i.sharedOutput!.groupRebindings?.find(r=>r.runId===id)?{groupRebinding:structuredClone(i.sharedOutput!.groupRebindings.find(r=>r.runId===id)!)}:{})};}
/** 仅由原阶段发布推导peer新状态；旧attempt、资产及预算逐值保留。 */
export function agentOutputConsumerState(before:AgentRuntimeRun,i:AgentAssetReplacementRecord):AgentRuntimeRun{
 const value=receipt(i,before.id),after=published(i),abandoned=i.phase==='abandoned',base=after?{...before,status:'ready' as const,authorization:undefined,revision:before.revision+1,...(before.tasks.some(t=>value.affectedTaskIds.includes(t.id)&&t.inputs.includes(i.targetNodeId))?{contextSignatures:{...before.contextSignatures,[i.targetNodeId]:i.sharedOutput!.newContextSignature}}:{}),tasks:before.tasks.map(t=>value.affectedTaskIds.includes(t.id)?{...t,status:'pending' as const,contentReviewPending:false,error:undefined,quality:[],inputSignature:undefined,outputFingerprint:undefined}:t)}:abandoned?before:pendingView(before);
 const next=after&&value.groupRebinding?applyAgentGroupOutputRebinding(base,value.groupRebinding):base;const result={...next,updatedAt:i.finishedAt??i.preparedAt,outputConsumerReceipts:[...(before.outputConsumerReceipts??[]),value]};return i.sharedOutput&&(i.sharedOutput.scope.manualOutput||i.sharedOutput.scope.currentOutput||i.sharedOutput.scope.transitive||(i.sharedOutput.scope.groupOutputs?.transitive||i.sharedOutput.scope.groupOutputs?.cascade))?structuredClone(result):result;
}
export function hasPendingAgentOutputConsumer(run:AgentRuntimeRun):boolean{return(run.outputConsumerReceipts??[]).some(r=>!terminal.has(r.phase));}
export function validateAgentSharedOutputRecord(i:AgentAssetReplacementRecord):void{
 validateAgentCurrentOutputRecord(i);
 const s=i.sharedOutput;if(!s)return;if(s.schemaVersion!==1||s.scope?.schemaVersion!==1||s.scope.producerRunId!==i.runId||s.scope.producerTaskId!==i.taskId||s.scope.producerNodeId!==i.targetNodeId||s.scope.boardId!==i.boardId||!Array.isArray(s.beforePeers)||s.beforePeers.length<1||s.beforePeers.length>7||new Set(s.beforePeers.map(r=>r.id)).size!==s.beforePeers.length||s.scope.participants.length!==s.beforePeers.length+1||typeof s.newContextSignature!=='string'||!s.newContextSignature||s.newContextSignature.length>256)fail('原集合范围或上下文证明无效');
 const owner=s.ownerBefore;if(!owner||owner.id!==i.runId||owner.boardId!==i.boardId||owner.revision!==i.baseRevision||'assetReplacement'in owner)fail('生产者原快照缺失或越出原版本');
 for(const p of s.scope.participants){const r=p.runId===i.runId?owner:s.beforePeers.find(r=>r.id===p.runId);if(!r||r.boardId!==i.boardId||r.revision!==p.baseRevision||!Array.isArray(p.rootTaskIds)||!Array.isArray(p.affectedTaskIds)||p.affectedTaskIds.some(id=>!r.tasks.some(t=>t.id===id))||p.rootTaskIds.some(id=>!p.affectedTaskIds.includes(id)))fail('参与者原任务快照/闭包不属于本集合');}
 validateAgentTransitiveOutputRecord(i);validateAgentGroupedTransitiveOutputRecord(i);validateAgentGroupCascadeRecord(i);
 const grouped=s.scope.groupOutputs,rows=s.groupRebindings??[];
 if(grouped){if(!grouped.cascade&&rows.some(r=>r.sourceAdvances!==undefined))fail('旧组范围不能夹带级联来源授权');if(typeof grouped.producerGroupScope!=='string'||!grouped.producerGroupScope||grouped.producerGroupScope.length>16384||!Array.isArray(grouped.bindings)||grouped.bindings.length>64||new Set(grouped.bindings.map(b=>stable(b))).size!==grouped.bindings.length||!i.afterOutputFingerprint||!Array.isArray(rows)||new Set(rows.map(r=>r.runId)).size!==rows.length)fail('组输出范围/指纹或绑定镜像无效');
  const external=grouped.bindings.filter(b=>b.runId!==i.runId),keys=(list:Array<{runId:string;taskId:string;groupId:string}>)=>list.map(stable).sort();if(stable(keys(external))!==stable(keys(rows.flatMap(r=>r.changes.map(c=>({runId:r.runId,taskId:c.taskId,groupId:c.groupId}))))))fail('组输出绑定镜像遗漏或额外');
  for(const row of rows){const before=s.beforePeers.find(p=>p.id===row.runId),participant=s.scope.participants.find(p=>p.runId===row.runId);if(!before||!participant||!row.changes.length||row.changes.some(c=>!participant.rootTaskIds.includes(c.taskId))||stable(row.beforeFiles)!==stable(agentEffectiveGroupInputs(before).foreignFiles))fail('组输出绑定镜像不是原消费者完整前态');applyAgentGroupOutputRebinding(before,row);
   for(const c of row.changes)for(let index=0;index<c.before.foreignSources.length;index++){const old=c.before.foreignSources[index],next=c.after.foreignSources[index];if(old.runId===i.runId?next.revision!==i.baseRevision+1:!s.scope.groupOutputs?.cascade&&stable(old)!==stable(next))fail('组输出不得推进未授权来源版本');if(next.runId===i.runId&&next.taskId===i.taskId&&(next.nodeId!==i.targetNodeId||stable(next.outputAssetIds)!==stable(i.afterOutputAssetIds)))fail('组输出来源没有绑定实际新产物ID');}
  }
 }else if(s.groupRebindings!==undefined)fail('旧flat范围不能夹带组来源镜像');
 if(JSON.stringify(s).length>2*1024*1024)fail('参与者原快照超过2MiB，保留历史并停止新事务');
}
function ownerRecord(runs:readonly AgentRuntimeRun[],r:AgentOutputConsumerReceipt){const owner=runs.find(i=>i.id===r.ownerRunId);let i=owner?.assetReplacement;const seen=new Set<string>();while(i&&i.id!==r.id){if(seen.has(i.id)||seen.size>=32)fail('生产者历史循环或过长');seen.add(i.id);i=i.previous;}if(!i?.sharedOutput)fail('消费者回执缺原生产者同意图');return i;}
/** 原store全量校验；prepared/发布均须完整保存owner和所有peer。 */
export function validateAgentOutputConsumerRecords(runs:readonly AgentRuntimeRun[]):void{
 for(const r of runs){const rows=r.outputConsumerReceipts;if(rows!==undefined&&(!Array.isArray(rows)||rows.length>64||new Set(rows.map(i=>i.id)).size!==rows.length))fail('消费者历史重复或超过64项');for(const p of rows??[]){if(p.schemaVersion!==1||p.runId!==r.id||p.boardId!==r.boardId||!phases.has(p.phase))fail('消费者回执归属或阶段无效');const i=ownerRecord(runs,p);if(stable(p)!==stable(receipt(i,r.id)))fail('消费者与原生产者集合/阶段不一致');}}
 for(const owner of runs)for(let i=owner.assetReplacement;i;i=i.previous){if(!i.sharedOutput)continue;validateAgentSharedOutputRecord(i);validateAgentCurrentOutputRecord(i,runs);for(const before of i.sharedOutput.beforePeers){const peer=runs.find(r=>r.id===before.id),expected=receipt(i,before.id),actual=peer?.outputConsumerReceipts?.find(r=>r.id===i!.id);if(!peer||stable(actual)!==stable(expected))fail('集合缺参与者同意图副本');if(!terminal.has(i.phase)&&!published(i)&&stable(peer)!==stable(agentOutputConsumerState(before,i)))fail('未发布集合不得修改部分消费者账本');if(published(i)){if(peer.revision<before.revision+1)fail('消费者发布版本未推进');for(const old of before.tasks){const live=peer.tasks.find(t=>t.id===old.id);if(!live||live.nodeId!==old.nodeId||stable(live.attempts.slice(0,old.attempts.length))!==stable(old.attempts))fail('消费者不能覆盖原任务或旧attempt');}}}}
}
/** 与原store一起执行；新增只可prepared，快照必须来自真实前态，既有回执不能删改。 */
export function assertAgentOutputConsumerTransition(before:readonly AgentRuntimeRun[],next:readonly AgentRuntimeRun[]):void{
 for(const old of before){const run=next.find(r=>r.id===old.id);if(!run){if(old.outputConsumerReceipts?.length)fail('不能删除消费者历史');continue;}const a=old.outputConsumerReceipts??[],b=run.outputConsumerReceipts??[];for(let index=0;index<a.length;index++){const p=a[index],n=b[index];if(!n||stable({...p,phase:undefined,finishedAt:undefined})!==stable({...n,phase:undefined,finishedAt:undefined}))fail('原消费者历史不可删除/重排/改写');if(!phases.has(n.phase)||terminal.has(p.phase)&&(n.phase!==p.phase&&!(p.phase==='committed'&&n.phase==='conflict')||n.finishedAt!==p.finishedAt))fail('消费者terminal历史不可改写');}for(const n of b.slice(a.length)){if(n.phase!=='prepared')fail('新消费者回执必须先保存prepared');const i=ownerRecord(next,n),snapshot=i.sharedOutput!.beforePeers.find(r=>r.id===old.id);if(stable(snapshot)!==stable(old))fail('新集合消费者快照不是实际原账本');}}
 for(const run of next){const i=run.assetReplacement,old=before.find(r=>r.id===run.id);if(i?.id===old?.assetReplacement?.id&&stable(i?.sharedOutput)!==stable(old?.assetReplacement?.sharedOutput))fail('原集合参与者快照与范围不可改写');if(i?.sharedOutput&&old?.assetReplacement?.id!==i.id){const{assetReplacement:_record,...snapshot}=old??{};if(i.phase!=='prepared'||stable(snapshot)!==stable(i.sharedOutput.ownerBefore))fail('集合生产者原快照或首次阶段无效');}}
 // 只在原意图首次发布时核完整确定状态；后续合法执行不冻结消费者。
 for(const run of next){const i=run.assetReplacement,prior=before.find(r=>r.id===run.id)?.assetReplacement;if(i?.sharedOutput&&prior?.id===i.id&&published(i)&&!published(prior)){for(const snapshot of i.sharedOutput.beforePeers){if(stable(next.find(r=>r.id===snapshot.id))!==stable(agentOutputConsumerState(snapshot,i)))fail('首次发布必须保存完整消费者状态');}}}
}
/** 原输出事务端口适配；不建立第二执行器，所有阶段仍由createAgentOutputReplacer推进。 */
export function withAgentOutputConsumers(base:AgentAssetReplacementPorts,ports:{getRuns:()=>AgentRuntimeRun[];changeRuns:(update:(runs:AgentRuntimeRun[])=>AgentRuntimeRun[])=>Promise<void>;fingerprint:(value:unknown)=>string;captureGroupRebindings?:(i:AgentAssetReplacementRecord)=>Promise<import('../types').AgentGroupOutputRebinding[]>;verifyGroupRebindings?:(i:AgentAssetReplacementRecord)=>void;verifyGroupFiles?:(i:AgentAssetReplacementRecord,signal:AbortSignal)=>Promise<void>;verifyPublishedGroupBindings?:(i:AgentAssetReplacementRecord)=>void}):AgentAssetReplacementPorts{
 function verify(i:AgentAssetReplacementRecord,_position:'before'|'after',requireIntent:boolean,publishedNow=false){const shared=i.sharedOutput;if(!shared)return;const live=base.getRun(i.runId),root=requireIntent||publishedNow?live.assetReplacement:i;if(!root||root.id!==i.id)fail('原集合意图已变化');for(const before of shared.beforePeers){const peer=ports.getRuns().find(r=>r.id===before.id),expected=requireIntent||publishedNow?agentOutputConsumerState(before,root):before;if(stable(peer)!==stable(expected))fail('集合核对期间消费者版本或任务变化');}
  const beforeOwner={...shared.ownerBefore,...(i.previous?{assetReplacement:i.previous}:{})},runs=ports.getRuns().map(r=>r.id===i.runId?beforeOwner:shared.beforePeers.find(p=>p.id===r.id)??r),board=base.getBoard(),shadow={...board,nodes:board.nodes.map(n=>n.id===i.targetNodeId?{...n,data:{...n.data,...i.beforeOutputs}}:n)},scope=agentOutputScopeForProof(runs,shadow,shared.scope,ports.fingerprint);if(stable(scope)!==stable(shared.scope))fail('原消费者、端口、归属或DAG范围变化');ports.verifyGroupRebindings?.(i);
 }
 return{...base,
  captureConsumers:async(scope,run,task,outputs,record)=>{const board=base.getBoard(),all=ports.getRuns();if(!scope){const affected=new Set(affectedAgentTasks(run.tasks,task.id)),own=new Set(run.tasks.map(t=>t.nodeId)),sources=new Set(run.tasks.filter(t=>affected.has(t.id)).map(t=>t.nodeId));if(board.edges.some(e=>sources.has(e.source)&&!own.has(e.target)))fail('存在外部消费者，须逐项明确同板输出集合');return undefined;}if(!!scope.manualOutput!==(record.operation==='complete-manual'))fail('共享人工范围与明确操作必须互相绑定');const actual=agentOutputScopeForProof(all,board,scope,ports.fingerprint);if(stable(actual)!==stable(scope))fail('消费者预览已经失效');const beforePeers=actual.participants.filter(p=>p.runId!==run.id).map(p=>structuredClone(all.find(r=>r.id===p.runId)!));if(!beforePeers.length)fail('此集合没有外部原任务，使用原单run采用入口');for(const p of beforePeers)if((p.outputConsumerReceipts?.length??0)>=64||hasPendingAgentOutputConsumer(p))fail('消费者已有待恢复意图或历史已满');const{assetReplacement:_old,...ownerBefore}=structuredClone(run),newNode={...board.nodes.find(n=>n.id===task.nodeId)!,data:{...board.nodes.find(n=>n.id===task.nodeId)!.data,...outputs}};const value:import('../types').AgentSharedOutputParticipants={schemaVersion:1,scope:actual,ownerBefore,beforePeers,newContextSignature:semanticSignature(newNode,board.edges)};if(actual.groupOutputs){if(!ports.captureGroupRebindings)fail('组输出缺原绑定镜像宿主');value.groupRebindings=await ports.captureGroupRebindings({...record,sharedOutput:value});}return value;},
  verifyConsumerFiles:ports.verifyGroupFiles,
  verifyConsumers:verify,
  verifyConsumerBinding:i=>{if(!i.sharedOutput)return;const board=base.getBoard();if(i.sharedOutput.scope.manualOutput){for(const edge of i.sharedOutput.scope.edges)if(!board.edges.some(e=>e.id===edge.id&&e.source===edge.source&&e.target===edge.target&&(e.sourceHandle??'out')===(edge.sourceHandle??'out')&&(e.targetHandle??'in')===(edge.targetHandle??'in')))fail('共享人工已采用端口/实际边变化');}if(i.sharedOutput.scope.transitive){assertAgentTransitiveConsumerBinding(i,ports.getRuns(),board);return;}if(i.sharedOutput.scope.groupOutputs?.cascade){assertAgentGroupCascadeConsumerBinding(i,ports.getRuns(),board);ports.verifyPublishedGroupBindings?.(i);return;}if(i.sharedOutput.scope.groupOutputs?.transitive){assertAgentGroupedTransitiveConsumerBinding(i,ports.getRuns(),board);ports.verifyPublishedGroupBindings?.(i);return;}for(const before of i.sharedOutput.beforePeers){const peer=ports.getRuns().find(r=>r.id===before.id),p=i.sharedOutput.scope.participants.find(p=>p.runId===before.id)!;if(!peer||peer.boardId!==i.boardId||peer.revision<before.revision+1||before.tasks.some(t=>p.rootTaskIds.includes(t.id)&&t.inputs.includes(i.targetNodeId))&&peer.contextSignatures?.[i.targetNodeId]!==i.sharedOutput.newContextSignature)fail('原消费者版本或采用后的上下文变化');const roots=p.rootTaskIds.map(id=>peer.tasks.find(t=>t.id===id));if(roots.some(t=>!t||!(t.inputs.includes(i.targetNodeId)&&board.edges.some(e=>e.source===i.targetNodeId&&e.target===t.nodeId)||i.sharedOutput!.scope.groupOutputs?.bindings.some(b=>b.runId===peer.id&&b.taskId===t.id&&t.groupInputs?.bindings.some(g=>g.groupId===b.groupId)&&board.edges.some(e=>e.source===b.groupId&&e.target===t.nodeId))))||stable([...new Set(p.rootTaskIds.flatMap(id=>affectedAgentTasks(peer.tasks,id)))].sort())!==stable([...p.affectedTaskIds].sort()))fail('原消费者的引用或下游DAG变化');for(const old of before.tasks){const live=peer.tasks.find(t=>t.id===old.id);if(!live||live.nodeId!==old.nodeId||stable(live.attempts.slice(0,old.attempts.length))!==stable(old.attempts))fail('原消费者旧attempt被覆盖');}}ports.verifyPublishedGroupBindings?.(i);},
  changeRun:async(id,update)=>{await ports.changeRuns(runs=>{const before=runs.find(r=>r.id===id);if(!before)fail('原生产任务不存在');const next={...update(structuredClone(before)),updatedAt:Date.now()},i=next.assetReplacement;if(!i?.sharedOutput)return runs.map(r=>r.id===id?next:r);const prior=before.assetReplacement?.id===i.id?before.assetReplacement:undefined;for(const peerBefore of i.sharedOutput.beforePeers){const peer=runs.find(r=>r.id===peerBefore.id),expected=prior?agentOutputConsumerState(peerBefore,prior):peerBefore;if(stable(peer)!==stable(expected))fail('保存前参与者账本变化，未发布部分结果');}return runs.map(r=>r.id===id?next:i.sharedOutput!.beforePeers.some(p=>p.id===r.id)?agentOutputConsumerState(i.sharedOutput!.beforePeers.find(p=>p.id===r.id)!,i):r);});},
 };
}

type TransitiveBoard={nodes:AppNode[];edges:AgentInputRebindEdge[]};
const routeFields=['sourceRunId','sourceTaskId','sourceNodeId','consumerRunId','consumerTaskId','consumerNodeId','edgeId','sourceHandle','targetHandle','sourceContextSignature'];
const rootKey=(runId:string,taskId:string)=>stable([runId,taskId]);
function exactFields(value:unknown,fields:string[]){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==fields.length||Object.keys(value).some(k=>!fields.includes(k)))fail('多跳字段缺失或夹带未开放字段')}
function identity(value:unknown):asserts value is string{if(typeof value!=='string'||!value.trim()||value.length>512)fail('多跳身份/签名无效')}
function boundedIds(value:unknown,max=32):asserts value is string[]{if(!Array.isArray(value)||value.length>max||new Set(value).size!==value.length)fail('多跳ID集合重复或越界');value.forEach(identity)}
function assertTransitiveDag(run:AgentRuntimeRun){
 if(!run.applied||!Number.isSafeInteger(run.revision)||run.revision<1||!Array.isArray(run.tasks)||run.tasks.length>32||new Set(run.tasks.map(t=>t.id)).size!==run.tasks.length||new Set(run.tasks.map(t=>t.nodeId)).size!==run.tasks.length)fail('多跳原run/DAG身份无效');
 const ids=new Set(run.tasks.map(t=>t.id)),active=new Set<string>(),done=new Set<string>();
 const visit=(id:string)=>{if(active.has(id))fail('多跳原DAG成环');if(done.has(id))return;active.add(id);const task=run.tasks.find(t=>t.id===id)!;identity(task.id);identity(task.nodeId);boundedIds(task.dependsOn);if(task.dependsOn.some(d=>!ids.has(d)))fail('多跳原DAG依赖缺失');for(const d of task.dependsOn)visit(d);active.delete(id);done.add(id)};
 for(const t of run.tasks)visit(t.id);
}
/** 只核新flat合同；旧scope没有新字段时不改变旧flat/group格式或判断。 */
export function validateAgentTransitiveOutputRecord(i:AgentAssetReplacementRecord):void{
 const shared=i.sharedOutput,scope=shared?.scope,transitive=scope?.transitive;if(transitive===undefined)return;
 exactFields(transitive,['schemaVersion','routes']);
 if(!shared||!scope||transitive.schemaVersion!==1||scope.groupOutputs||shared.groupRebindings||!Array.isArray(transitive.routes)||!transitive.routes.length||transitive.routes.length>2048||!Array.isArray(scope.edges)||scope.edges.length>2048||!Array.isArray(scope.consumers)||scope.consumers.length>64||scope.participants.length>8)fail('多跳范围/组混入或8run/64根边界无效');
 const snapshots:AgentRuntimeRun[]=[shared.ownerBefore,...shared.beforePeers],runMap=new Map(snapshots.map(r=>[r.id,r]));
 if(runMap.size!==snapshots.length||runMap.size!==scope.participants.length)fail('多跳原参与者快照重复或遗漏');
 const owners=new Map<string,{run:AgentRuntimeRun;task:AgentRuntimeTask}>();
 for(const run of snapshots){identity(run.id);if(run.boardId!==i.boardId)fail('多跳快照跨画布');assertTransitiveDag(run);for(const task of run.tasks){if(owners.has(task.nodeId))fail('多跳节点归属歧义');owners.set(task.nodeId,{run,task})}}
 const resolve=(nodeId:string)=>{const value=owners.get(nodeId);if(!value||value.task.kind==='note')fail('多跳边没有原唯一任务/节点归属');return value};
 const producer=resolve(i.targetNodeId);if(producer.run.id!==i.runId||producer.task.id!==i.taskId)fail('多跳原生产者身份不符');
 const edgeMap=new Map(scope.edges.map(e=>[e.id,e]));if(edgeMap.size!==scope.edges.length)fail('多跳物理边ID重复');
 const routes=new Map<string,AgentOutputConsumerRoute>(),pairs=new Set<string>();
 for(const route of transitive.routes){
  exactFields(route,routeFields);Object.values(route).forEach(identity);const source=resolve(route.sourceNodeId),consumer=resolve(route.consumerNodeId),edge=edgeMap.get(route.edgeId),pair=stable([route.sourceNodeId,route.consumerNodeId]);
  if(routes.has(route.edgeId)||pairs.has(pair)||source.run.id!==route.sourceRunId||source.task.id!==route.sourceTaskId||consumer.run.id!==route.consumerRunId||consumer.task.id!==route.consumerTaskId||!edge||edge.source!==route.sourceNodeId||edge.target!==route.consumerNodeId||(edge.sourceHandle??'out')!==route.sourceHandle||(edge.targetHandle??'in')!==route.targetHandle)fail('多跳路由端口/身份/物理边错误或歧义');
  if(source.run.id!==consumer.run.id){if(!consumer.task.inputs.includes(source.task.nodeId)||consumer.run.contextSignatures?.[source.task.nodeId]!==route.sourceContextSignature)fail('多跳原消费者输入/context快照被篡改');}
  else if(!consumer.task.dependsOn.includes(source.task.id))fail('多跳同run根没有原DAG依赖');
  routes.set(route.edgeId,route);pairs.add(pair);
 }
 const active=new Set<string>(),visited=new Set<string>(),usedEdges=new Set<string>(),usedRoutes=new Set<string>(),roots=new Map<string,Set<string>>(),affected=new Map<string,Set<string>>();
 const walk=(id:string)=>{if(active.has(id))fail('多跳物理闭包成环');if(visited.has(id))return;active.add(id);const from=resolve(id);
  for(const edge of scope.edges.filter(e=>e.source===id)){
   const to=resolve(edge.target),cross=from.run.id!==to.run.id,isRoot=id===i.targetNodeId||cross,route=routes.get(edge.id);usedEdges.add(edge.id);
   if(cross&&to.run.id===i.runId)fail('多跳返回原生产者run未开放');
   if(cross){if(!to.task.inputs.includes(id))fail('多跳物理输入未在原inputs声明');}else if(!to.task.dependsOn.includes(from.task.id))fail('多跳物理边未在原DAG声明');
   if(isRoot){if(!route)fail('多跳显式根缺路由');usedRoutes.add(edge.id);const list=roots.get(to.run.id)??new Set<string>();list.add(to.task.id);roots.set(to.run.id,list)}else if(route)fail('多跳路由额外认领非根任务');
   const tasks=affected.get(to.run.id)??new Set<string>();tasks.add(to.task.id);affected.set(to.run.id,tasks);walk(edge.target);
  }active.delete(id);visited.add(id);
 };walk(i.targetNodeId);
 if(usedEdges.size!==scope.edges.length||usedRoutes.size!==routes.size||!transitive.routes.some(r=>r.sourceNodeId!==i.targetNodeId&&r.sourceRunId!==r.consumerRunId))fail('多跳证明有额外边/路由或没有真实后续跳转');
 const expectedConsumers=[...roots].flatMap(([runId,ids])=>[...ids].map(taskId=>rootKey(runId,taskId))).sort();
 for(const c of scope.consumers)exactFields(c,['runId','taskId']);
 if(new Set(scope.consumers.map(c=>rootKey(c.runId,c.taskId))).size!==scope.consumers.length||stable(expectedConsumers)!==stable(scope.consumers.map(c=>rootKey(c.runId,c.taskId)).sort()))fail('多跳显式消费者根遗漏或额外');
 for(const p of scope.participants){
  exactFields(p,['runId','baseRevision','rootTaskIds','affectedTaskIds']);const run=runMap.get(p.runId);if(!run||p.baseRevision!==run.revision)fail('多跳参与者原版本不符');boundedIds(p.rootTaskIds);boundedIds(p.affectedTaskIds);
  const expectedRoots=[...(roots.get(p.runId)??[])].sort(),closure=[...new Set(p.rootTaskIds.flatMap(id=>affectedAgentTasks(run.tasks,id)))].sort(),physical=[...(affected.get(p.runId)??[])].sort();
  if(stable([...p.rootTaskIds].sort())!==stable(expectedRoots)||stable([...p.affectedTaskIds].sort())!==stable(closure)||stable(physical)!==stable(closure))fail('多跳快照DAG/物理闭包或根集合不完整');
 }
 if([...roots.keys()].some(id=>!scope.participants.some(p=>p.runId===id)))fail('多跳遗漏参与者');
 const runActive=new Set<string>(),runDone=new Set<string>(),visitRun=(id:string)=>{if(runActive.has(id))fail('多跳run路由回环');if(runDone.has(id))return;runActive.add(id);for(const route of transitive.routes.filter(r=>r.sourceRunId===id&&r.consumerRunId!==id))visitRun(route.consumerRunId);runActive.delete(id);runDone.add(id)};visitRun(i.runId);
 if(new TextEncoder().encode(JSON.stringify(shared)).byteLength>2*1024*1024)fail('多跳参与者原快照超过2MiB');
}
/** 后续明确B→C采用可合法更新C上下文；必须有原owner记录及同ID完整peer回执。 */
function hasLaterContextReceipt(i:AgentAssetReplacementRecord,route:AgentOutputConsumerRoute,peer:AgentRuntimeRun,runs:readonly AgentRuntimeRun[],context:string|undefined){
 for(const value of peer.outputConsumerReceipts??[]){
  if(value.phase!=='committed'||value.ownerRunId!==route.sourceRunId||value.ownerTaskId!==route.sourceTaskId||value.id===i.id||value.finishedAt===undefined||value.finishedAt<(i.finishedAt??i.preparedAt))continue;
  let record:AgentAssetReplacementRecord;try{record=ownerRecord(runs,value)}catch{continue}
  const shared=record.sharedOutput;
  if(!shared||record.phase!=='committed'||record.targetNodeId!==route.sourceNodeId||record.finishedAt!==value.finishedAt||stable(value)!==stable(receipt(record,peer.id))||shared.newContextSignature!==context)continue;
  if(shared.scope.consumers.some(c=>c.runId===peer.id&&c.taskId===route.consumerTaskId)&&shared.scope.edges.some(e=>e.id===route.edgeId&&e.source===route.sourceNodeId&&e.target===route.consumerNodeId&&(e.sourceHandle??'out')===route.sourceHandle&&(e.targetHandle??'in')===route.targetHandle))return true;
 }return false;
}
/** 新分支只认原真实路由；旧flat/group committed分支保持原实现。 */
export function assertAgentTransitiveConsumerBinding(i:AgentAssetReplacementRecord,runs:readonly AgentRuntimeRun[],board:TransitiveBoard){
 validateAgentTransitiveOutputRecord(i);const shared=i.sharedOutput!,scope=shared.scope,routes=scope.transitive!.routes;
 for(const before of shared.beforePeers){
  const matches=runs.filter(r=>r.id===before.id),peer=matches[0],p=scope.participants.find(p=>p.runId===before.id)!;
  if(matches.length!==1||!peer||peer.boardId!==i.boardId||peer.revision<before.revision+1)fail('多跳当前消费者版本/归属变化');assertTransitiveDag(peer);
  if(stable([...new Set(p.rootTaskIds.flatMap(id=>affectedAgentTasks(peer.tasks,id)))].sort())!==stable([...p.affectedTaskIds].sort()))fail('多跳当前消费者DAG闭包变化');
  for(const old of before.tasks){const live=peer.tasks.find(t=>t.id===old.id);if(!live||live.nodeId!==old.nodeId||stable(live.attempts.slice(0,old.attempts.length))!==stable(old.attempts))fail('多跳消费者旧attempt被覆盖');}
 }
 assertAgentOutputRoutesBinding(i,runs,board,routes);
}
function assertAgentOutputRoutesBinding(i:AgentAssetReplacementRecord,runs:readonly AgentRuntimeRun[],board:TransitiveBoard,routes:AgentOutputConsumerRoute[]){
 const shared=i.sharedOutput!;
 for(const route of routes){
  const sourceOwners=runs.filter(r=>r.applied&&r.boardId===i.boardId).flatMap(run=>run.tasks.filter(task=>task.nodeId===route.sourceNodeId).map(task=>({run,task}))),consumerOwners=runs.filter(r=>r.applied&&r.boardId===i.boardId).flatMap(run=>run.tasks.filter(task=>task.nodeId===route.consumerNodeId).map(task=>({run,task}))),source=sourceOwners[0],consumer=consumerOwners[0],sourceNodes=board.nodes.filter(n=>n.id===route.sourceNodeId),consumerNodes=board.nodes.filter(n=>n.id===route.consumerNodeId);
  if(sourceOwners.length!==1||consumerOwners.length!==1||source.run.id!==route.sourceRunId||source.task.id!==route.sourceTaskId||consumer.run.id!==route.consumerRunId||consumer.task.id!==route.consumerTaskId||sourceNodes.length!==1||consumerNodes.length!==1)fail('多跳当前源/消费者身份有歧义或错位');
  for(const [node,task] of [[sourceNodes[0],source.task],[consumerNodes[0],consumer.task]] as const)if(node.type!==task.kind||node.parentId||node.data.ignored||node.data.layerGroup||node.data.artboard||node.data.posterJob)fail('多跳当前路由不再是原顶层普通节点');
  const edges=board.edges.filter(e=>e.id===route.edgeId||e.source===route.sourceNodeId&&e.target===route.consumerNodeId);if(edges.length!==1||edges[0].id!==route.edgeId||edges[0].source!==route.sourceNodeId||edges[0].target!==route.consumerNodeId||(edges[0].sourceHandle??'out')!==route.sourceHandle||(edges[0].targetHandle??'in')!==route.targetHandle)fail('多跳当前物理路由端口/边变化');
  if(source.run.id===consumer.run.id){if(!consumer.task.dependsOn.includes(source.task.id))fail('多跳当前本run根依赖变化');continue;}
  if(!consumer.task.inputs.includes(route.sourceNodeId))fail('多跳当前消费者inputs丢失原来源');const context=consumer.run.contextSignatures?.[route.sourceNodeId];
  if(route.sourceNodeId===i.targetNodeId){if(context!==shared.newContextSignature)fail('多跳直接消费者没有采用原A新context');}
  else if(context!==route.sourceContextSignature&&!hasLaterContextReceipt(i,route,consumer.run,runs,context))fail('多跳间接消费者context被篡改或没有后续原采用凭证');
 }
}

/** 新组多跳只开放已采用组出口后的普通节点跨run路由；不改原组绑定历史。 */
function validateAgentGroupedTransitiveOutputRecord(i:AgentAssetReplacementRecord):void{
 const shared=i.sharedOutput,scope=shared?.scope,group=scope?.groupOutputs,later=group?.transitive;if(later===undefined||group?.cascade)return;
 exactFields(later,['schemaVersion','routes']);exactFields(group,['producerGroupScope','bindings','transitive']);
 if(!shared||!scope||!group||scope.transitive||later.schemaVersion!==1||!Array.isArray(later.routes)||!later.routes.length||later.routes.length>2048||scope.edges.length>2048||scope.consumers.length>64||scope.participants.length>8)fail('组多跳范围/8run/64根边界无效');
 const snapshots=[shared.ownerBefore,...shared.beforePeers],runs=new Map(snapshots.map(r=>[r.id,r])),owners=new Map<string,{run:AgentRuntimeRun;task:AgentRuntimeTask}>();
 if(runs.size!==snapshots.length||runs.size!==scope.participants.length||new Set(scope.participants.map(p=>p.runId)).size!==scope.participants.length)fail('组多跳参与者重复或遗漏');
 for(const run of snapshots){if(run.boardId!==i.boardId)fail('组多跳快照跨板');assertTransitiveDag(run);for(const task of run.tasks){if(owners.has(task.nodeId))fail('组多跳节点归属歧义');owners.set(task.nodeId,{run,task})}}
 const resolve=(id:string)=>{const value=owners.get(id);if(!value||value.task.kind==='note')fail('组多跳来源不是原唯一任务');return value};
 const producer=resolve(i.targetNodeId);if(producer.run.id!==i.runId||producer.task.id!==i.taskId)fail('组多跳生产身份错误');
 const edgeMap=new Map(scope.edges.map(e=>[e.id,e]));if(edgeMap.size!==scope.edges.length)fail('组多跳物理边重复');
 const routes=new Map<string,AgentOutputConsumerRoute>(),pairs=new Set<string>();
 for(const r of later.routes){exactFields(r,routeFields);Object.values(r).forEach(identity);const from=resolve(r.sourceNodeId),to=resolve(r.consumerNodeId),edge=edgeMap.get(r.edgeId),pair=stable([r.sourceNodeId,r.consumerNodeId]);
  if(routes.has(r.edgeId)||pairs.has(pair)||from.run.id===to.run.id||from.run.id!==r.sourceRunId||from.task.id!==r.sourceTaskId||to.run.id!==r.consumerRunId||to.task.id!==r.consumerTaskId||!edge||edge.source!==r.sourceNodeId||edge.target!==r.consumerNodeId||(edge.sourceHandle??'out')!==r.sourceHandle||(edge.targetHandle??'in')!==r.targetHandle||!to.task.inputs.includes(r.sourceNodeId)||to.run.contextSignatures?.[r.sourceNodeId]!==r.sourceContextSignature)fail('组多跳路由来源/身份/端口/inputs/context无效');
  routes.set(r.edgeId,r);pairs.add(pair);
 }
 const roots=new Map<string,Set<string>>(),affected=new Map<string,Set<string>>(),seen=new Set<string>(),active=new Set<string>(),used=new Set<string>(),runLinks=new Map<string,Set<string>>();
 const add=(to:{run:AgentRuntimeRun;task:AgentRuntimeTask},root:boolean)=>{const tasks=affected.get(to.run.id)??new Set<string>();tasks.add(to.task.id);affected.set(to.run.id,tasks);if(root){const list=roots.get(to.run.id)??new Set<string>();list.add(to.task.id);roots.set(to.run.id,list)}};
 const link=(from:string,to:string)=>{if(from===to)return;const targets=runLinks.get(from)??new Set<string>();targets.add(to);runLinks.set(from,targets)};
 const walk=(from:{run:AgentRuntimeRun;task:AgentRuntimeTask},first=false)=>{
  const id=from.task.nodeId;if(active.has(id))fail('组多跳实际闭包成环');if(seen.has(id))return;active.add(id);
  const links=scope.edges.filter(e=>e.source===id).map(edge=>({edge,to:resolve(edge.target),group:false}));
  for(const b of group.bindings){const run=runs.get(b.runId),task=run?.tasks.find(t=>t.id===b.taskId),binding=task?.groupInputs?.bindings.find(g=>g.groupId===b.groupId);if(!run||!task||!binding)fail('组多跳出口缺原已采用binding');
   const member=run.id===from.run.id?binding.taskIds.includes(from.task.id):binding.foreignScope?.foreignSources.some(s=>s.runId===from.run.id&&s.taskId===from.task.id&&s.nodeId===id);if(!member)continue;
   const edges=scope.edges.filter(e=>e.source===b.groupId&&e.target===task.nodeId);if(edges.length!==1)fail('组多跳原组出口缺唯一物理边');links.push({edge:edges[0],to:{run,task},group:true});
  }
  for(const{edge,to,group:implicit}of links){const cross=from.run.id!==to.run.id;if(cross&&to.run.id===i.runId)fail('组多跳返回owner run未开放');link(from.run.id,to.run.id);
   if(!implicit){if(cross&&!to.task.inputs.includes(id)||!cross&&!to.task.dependsOn.includes(from.task.id))fail('组多跳真实边缺原inputs/DAG');}
   if(cross&&!first){if(implicit)fail('组多跳后续组出口尚未开放');const route=routes.get(edge.id);if(!route)fail('组多跳遗漏后续明确根路由');used.add(edge.id);}else if(routes.has(edge.id))fail('组多跳额外认领非后续路由');
   add(to,first||cross);walk(to);
  }active.delete(id);seen.add(id);
 };
 walk(producer,true);
 // 原owner其他来源的版本关联组根仍须全部显式列出，并继续追踪它们的普通出口。
 for(const b of group.bindings){const run=runs.get(b.runId),task=run?.tasks.find(t=>t.id===b.taskId),binding=task?.groupInputs?.bindings.find(g=>g.groupId===b.groupId);if(run&&task&&binding?.foreignScope?.foreignSources.some(s=>s.runId===i.runId)){add({run,task},true);link(i.runId,run.id);walk({run,task})}}
 if(used.size!==routes.size)fail('组多跳路由额外或未连到原有效闭包');
 const expectedConsumers=[...roots].flatMap(([runId,ids])=>[...ids].map(taskId=>rootKey(runId,taskId))).sort();
 for(const c of scope.consumers)exactFields(c,['runId','taskId']);if(new Set(scope.consumers.map(c=>rootKey(c.runId,c.taskId))).size!==scope.consumers.length||stable(expectedConsumers)!==stable(scope.consumers.map(c=>rootKey(c.runId,c.taskId)).sort()))fail('组多跳明确消费者遗漏或额外');
 for(const p of scope.participants){exactFields(p,['runId','baseRevision','rootTaskIds','affectedTaskIds']);const run=runs.get(p.runId);if(!run||run.revision!==p.baseRevision)fail('组多跳参与者原版本无效');boundedIds(p.rootTaskIds);boundedIds(p.affectedTaskIds);const closure=[...new Set(p.rootTaskIds.flatMap(id=>affectedAgentTasks(run.tasks,id)))].sort(),physical=[...(affected.get(p.runId)??[])].sort();
  if(stable([...p.rootTaskIds].sort())!==stable([...(roots.get(p.runId)??[])].sort())||stable([...p.affectedTaskIds].sort())!==stable(closure)||stable(physical)!==stable(closure))fail('组多跳原DAG/物理闭包不完整');
 }
 if([...roots.keys()].some(id=>!scope.participants.some(p=>p.runId===id)))fail('组多跳遗漏参与者');
 const runActive=new Set<string>(),runDone=new Set<string>(),visit=(id:string)=>{if(runActive.has(id))fail('组多跳run回环');if(runDone.has(id))return;runActive.add(id);for(const to of runLinks.get(id)??[])visit(to);runActive.delete(id);runDone.add(id)};for(const id of runs.keys())visit(id);
 if(new TextEncoder().encode(JSON.stringify(shared)).byteLength>2*1024*1024)fail('组多跳原快照超过2MiB');
}

/** 新组多跳独立核当前路由和完整peer，旧flat/group分支逐字保留。 */
function assertAgentGroupedTransitiveConsumerBinding(i:AgentAssetReplacementRecord,runs:readonly AgentRuntimeRun[],board:TransitiveBoard){
 validateAgentGroupedTransitiveOutputRecord(i);const shared=i.sharedOutput!,scope=shared.scope,routes=scope.groupOutputs!.transitive!.routes;
 assertAgentOutputRoutesBinding(i,runs,board,routes);
 for(const before of shared.beforePeers){
  const matches=runs.filter(r=>r.id===before.id),peer=matches[0],p=scope.participants.find(p=>p.runId===before.id)!;
  if(matches.length!==1||!peer||peer.boardId!==i.boardId||peer.revision<before.revision+1||before.tasks.some(t=>p.rootTaskIds.includes(t.id)&&t.inputs.includes(i.targetNodeId))&&peer.contextSignatures?.[i.targetNodeId]!==shared.newContextSignature)fail('组多跳当前消费者版本/归属或直接上下文变化');assertTransitiveDag(peer);
  const roots=p.rootTaskIds.map(id=>peer.tasks.find(t=>t.id===id));
  if(roots.some(t=>!t||!(t.inputs.includes(i.targetNodeId)&&board.edges.some(e=>e.source===i.targetNodeId&&e.target===t.nodeId)||scope.groupOutputs!.bindings.some(b=>b.runId===peer.id&&b.taskId===t.id&&t.groupInputs?.bindings.some(g=>g.groupId===b.groupId)&&board.edges.some(e=>e.source===b.groupId&&e.target===t.nodeId))||routes.some(r=>r.consumerRunId===peer.id&&r.consumerTaskId===t.id&&r.consumerNodeId===t.nodeId)))||stable([...new Set(p.rootTaskIds.flatMap(id=>affectedAgentTasks(peer.tasks,id)))].sort())!==stable([...p.affectedTaskIds].sort()))fail('组多跳当前根引用或DAG闭包变化');
  for(const old of before.tasks){const live=peer.tasks.find(t=>t.id===old.id);if(!live||live.nodeId!==old.nodeId||stable(live.attempts.slice(0,old.attempts.length))!==stable(old.attempts))fail('组多跳消费者旧attempt被覆盖');}
 }
}

/** 纯确定性事件投影：先完成上游peer的新组metadata，再签下游的失效版本；不看实时后续产物。 */
export function agentGroupCascadeProjection(i:AgentAssetReplacementRecord){
 const shared=i.sharedOutput,group=shared?.scope.groupOutputs;if(!shared||!group?.cascade||!i.afterOutputFingerprint)fail('缺完整组级联意图');
 const snapshots=[{...shared.ownerBefore,...(i.previous?{assetReplacement:i.previous}:{})},...shared.beforePeers],before=new Map(snapshots.map(r=>[r.id,r])),stripped={...i,sharedOutput:{...shared,groupRebindings:undefined}},terminal={...stripped,phase:'committed' as const,finishedAt:i.preparedAt},after=new Map<string,AgentRuntimeRun>();
 after.set(i.runId,agentPublishedAssetReplacementRun(snapshots[0],terminal,i.afterOutputFingerprint,i.preparedAt));
 const rows:Array<{before:AgentRuntimeRun;changes:AgentGroupOutputRebinding['changes'];sourceAdvances:AgentGroupSourceAdvance[]}>=[],pending=new Set(shared.beforePeers.map(r=>r.id));
 while(pending.size){let progressed=false;for(const id of [...pending]){const peer=before.get(id)!,bindings=group.bindings.filter(b=>b.runId===id),dependencies=new Set(bindings.flatMap(b=>peer.tasks.find(t=>t.id===b.taskId)?.groupInputs?.bindings.find(g=>g.groupId===b.groupId)?.foreignScope?.foreignSources.map(s=>s.runId)??[]));if([...dependencies].some(id=>before.has(id)&&!after.has(id)))continue;
   let projected=agentOutputConsumerState(peer,terminal);const changes:AgentGroupOutputRebinding['changes']=[],advances=new Map<string,AgentGroupSourceAdvance>();
   for(const b of bindings){const old=peer.tasks.find(t=>t.id===b.taskId)?.groupInputs?.bindings.find(g=>g.groupId===b.groupId)?.foreignScope;if(!old)fail('级联原已采用scope缺失');
    const foreignSources=old.foreignSources.map(source=>{const original=before.get(source.runId),published=after.get(source.runId);if(!original)return structuredClone(source);const from=original.tasks.find(t=>t.id===source.taskId),to=published?.tasks.find(t=>t.id===source.taskId);if(!from||!to||from.nodeId!==source.nodeId||to.nodeId!==source.nodeId||source.revision!==original.revision||source.taskSignature!==agentFingerprint(from)||stable(source.outputAssetIds)!==stable(from.outputAssetIds)||published!.revision!==original.revision+1)fail('级联来源未逐值接原任务/版本/媒体');
     if(source.runId!==i.runId){if(stable(from.outputAssetIds)!==stable(to.outputAssetIds))fail('级联失效不能替换后续peer媒体');const advance:AgentGroupSourceAdvance={schemaVersion:1,kind:'invalidation-only',runId:source.runId,taskId:source.taskId,nodeId:source.nodeId,baseRevision:original.revision,revision:published!.revision,beforeTaskSignature:agentFingerprint(from),afterTaskSignature:agentFingerprint(to)};advances.set(rootKey(source.runId,source.taskId),advance);return{...structuredClone(source),revision:published!.revision,taskSignature:advance.afterTaskSignature};}
     const output={...structuredClone(source),revision:published!.revision,taskSignature:agentFingerprint(to),outputAssetIds:[...to.outputAssetIds]};if(source.taskId===i.taskId){output.images=source.images.map(src=>src===i.oldSrc?i.newSrc:src);output.videos=source.videos.map(src=>src===i.oldSrc?i.newSrc:src);output.nodeSignature=agentFingerprint({semanticSignature:shared.newContextSignature,edges:shared.scope.edges.filter(e=>e.source===source.nodeId||e.target===source.nodeId).map(e=>({...e,sourceHandle:e.sourceHandle??'out',targetHandle:e.targetHandle??'in'})).sort((a,b)=>a.id.localeCompare(b.id))})}return output;
    });const{signature:_signature,...payload}=old,next:AgentGroupForeignScope={...structuredClone(payload),foreignSources,signature:''};const{signature:_empty,...unsigned}=next;next.signature=agentFingerprint(unsigned);changes.push({taskId:b.taskId,groupId:b.groupId,before:structuredClone(old),after:next});
   }
   projected={...projected,tasks:projected.tasks.map(t=>({...t,...(t.groupInputs?{groupInputs:{...t.groupInputs,bindings:t.groupInputs.bindings.map(b=>({...b,...(changes.find(c=>c.taskId===t.id&&c.groupId===b.groupId)?{foreignScope:structuredClone(changes.find(c=>c.taskId===t.id&&c.groupId===b.groupId)!.after)}:{})}))}}:{})}))};after.set(id,projected);rows.push({before:peer,changes,sourceAdvances:[...advances.values()].sort((a,b)=>rootKey(a.runId,a.taskId).localeCompare(rootKey(b.runId,b.taskId)))});pending.delete(id);progressed=true;
  }if(!progressed)fail('级联原来源run依赖成环或版本缺失');
 }
 return structuredClone({beforeRuns:snapshots,afterRuns:snapshots.map(r=>after.get(r.id)!),rows});
}
/** 新组级联独立格式/图证明；旧协议无新字段时保持原分支。 */
export function validateAgentGroupCascadeRecord(i:AgentAssetReplacementRecord):void{
 const shared=i.sharedOutput,scope=shared?.scope,group=scope?.groupOutputs,cascade=group?.cascade;if(cascade===undefined)return;
 exactFields(cascade,['schemaVersion','routes']);exactFields(group,['producerGroupScope','bindings','cascade',...(group?.transitive?['transitive']:[])]);
 if(!shared||!scope||!group||scope.transitive||cascade.schemaVersion!==1||!Array.isArray(cascade.routes)||!cascade.routes.length||cascade.routes.length>2048||scope.edges.length>2048||scope.consumers.length>64||scope.participants.length>8)fail('级联范围/8run64根边界无效');
 const snapshots=[shared.ownerBefore,...shared.beforePeers],runMap=new Map(snapshots.map(r=>[r.id,r])),owners=new Map<string,{run:AgentRuntimeRun;task:AgentRuntimeTask}>();if(runMap.size!==snapshots.length||runMap.size!==scope.participants.length)fail('级联参与者快照重复/遗漏');
 for(const run of snapshots){if(run.boardId!==i.boardId)fail('级联跨板');assertTransitiveDag(run);for(const task of run.tasks){if(owners.has(task.nodeId))fail('级联节点归属重复');owners.set(task.nodeId,{run,task})}}
 const resolve=(id:string)=>{const result=owners.get(id);if(!result||result.task.kind==='note')fail('级联节点缺唯一原任务');return result},edgeMap=new Map(scope.edges.map(e=>[e.id,e]));if(edgeMap.size!==scope.edges.length)fail('级联边ID重复');
 const routes=new Map<string,(typeof cascade.routes)[number]>(),used=new Set<string>(),runLinks=new Map<string,Set<string>>();
 for(const r of cascade.routes){exactFields(r,['sourceRunId','sourceTaskId','sourceNodeId','sourceGroupId','sourceGroupScope','consumerRunId','consumerTaskId','consumerNodeId','edgeId','sourceHandle','targetHandle']);for(const[k,v]of Object.entries(r))if(k!=='sourceGroupScope')identity(v);if(typeof r.sourceGroupScope!=='string'||!r.sourceGroupScope||r.sourceGroupScope.length>16384)fail('级联原组完整范围缺失/超界');const from=resolve(r.sourceNodeId),to=resolve(r.consumerNodeId),edge=edgeMap.get(r.edgeId),binding=to.task.groupInputs?.bindings.find(b=>b.groupId===r.sourceGroupId),source=binding?.foreignScope?.foreignSources.find(s=>s.runId===r.sourceRunId&&s.taskId===r.sourceTaskId&&s.nodeId===r.sourceNodeId),k=rootKey(r.sourceNodeId,r.edgeId);
  if(routes.has(k)||r.sourceRunId===i.runId||from.run.id!==r.sourceRunId||from.task.id!==r.sourceTaskId||to.run.id!==r.consumerRunId||to.task.id!==r.consumerTaskId||from.run.id===to.run.id||to.run.id===i.runId||!edge||edge.source!==r.sourceGroupId||edge.target!==r.consumerNodeId||(edge.sourceHandle??'out')!==r.sourceHandle||(edge.targetHandle??'in')!==r.targetHandle||!source||source.revision!==from.run.revision||source.taskSignature!==agentFingerprint(from.task)||stable(source.outputAssetIds)!==stable(from.task.outputAssetIds)||!scope.groupOutputs!.bindings.some(b=>b.runId===to.run.id&&b.taskId===to.task.id&&b.groupId===r.sourceGroupId))fail('级联组出口路由/原来源版本或完整媒体身份错误');routes.set(k,r);
 }
 const flatRoutes=group.transitive?.routes??[];if(group.transitive){exactFields(group.transitive,['schemaVersion','routes']);if(group.transitive.schemaVersion!==1||!Array.isArray(flatRoutes)||!flatRoutes.length)fail('级联真实节点路由无效')}
 const flat=new Map(flatRoutes.map(r=>[r.edgeId,r]));for(const r of flatRoutes){exactFields(r,routeFields);Object.values(r).forEach(identity);const from=resolve(r.sourceNodeId),to=resolve(r.consumerNodeId),edge=edgeMap.get(r.edgeId);if(!edge||edge.source!==r.sourceNodeId||edge.target!==r.consumerNodeId||from.run.id!==r.sourceRunId||from.task.id!==r.sourceTaskId||to.run.id!==r.consumerRunId||to.task.id!==r.consumerTaskId||!to.task.inputs.includes(from.task.nodeId)||to.run.contextSignatures?.[from.task.nodeId]!==r.sourceContextSignature)fail('级联直接后续路由无效')}
 const roots=new Map<string,Set<string>>(),affected=new Map<string,Set<string>>(),visited=new Set<string>(),active=new Set<string>();const add=(to:{run:AgentRuntimeRun;task:AgentRuntimeTask},root:boolean)=>{const a=affected.get(to.run.id)??new Set<string>();a.add(to.task.id);affected.set(to.run.id,a);if(root){const b=roots.get(to.run.id)??new Set<string>();b.add(to.task.id);roots.set(to.run.id,b)}};const link=(a:string,b:string)=>{if(a!==b){const ids=runLinks.get(a)??new Set<string>();ids.add(b);runLinks.set(a,ids)}};
 const walk=(from:{run:AgentRuntimeRun;task:AgentRuntimeTask},first=false)=>{const id=from.task.nodeId;if(active.has(id))fail('级联任务回流');if(visited.has(id))return;active.add(id);const links=scope.edges.filter(e=>e.source===id).map(edge=>({edge,to:resolve(edge.target),implicit:false}));
  for(const b of group.bindings){const run=runMap.get(b.runId),task=run?.tasks.find(t=>t.id===b.taskId),binding=task?.groupInputs?.bindings.find(g=>g.groupId===b.groupId);if(!run||!task||!binding)fail('级联缺原组映射');if(!(run.id===from.run.id?binding.taskIds.includes(from.task.id):binding.foreignScope?.foreignSources.some(s=>s.runId===from.run.id&&s.taskId===from.task.id&&s.nodeId===id)))continue;const edges=scope.edges.filter(e=>e.source===b.groupId&&e.target===task.nodeId);if(edges.length!==1)fail('级联缺唯一原组出口');links.push({edge:edges[0],to:{run,task},implicit:true})}
  for(const{edge,to,implicit}of links){const cross=from.run.id!==to.run.id;if(cross&&to.run.id===i.runId)fail('级联返回owner');link(from.run.id,to.run.id);if(!implicit&&(cross?!to.task.inputs.includes(id):!to.task.dependsOn.includes(from.task.id)))fail('级联物理边缺原DAG/inputs');if(cross&&!first){const k=implicit?rootKey(id,edge.id):edge.id;if(implicit?!routes.has(k):!flat.has(k))fail('级联漏后续显式根');used.add(k)}add(to,first||cross);walk(to)}active.delete(id);visited.add(id);
 };
 const producer=resolve(i.targetNodeId);if(producer.run.id!==i.runId||producer.task.id!==i.taskId)fail('级联生产者归属无效');walk(producer,true);
 // 所有参与run的版本关联消费者均为根，即便引用该run另一个未重画的媒体。
 for(const b of group.bindings){const run=runMap.get(b.runId),task=run?.tasks.find(t=>t.id===b.taskId),binding=task?.groupInputs?.bindings.find(g=>g.groupId===b.groupId);if(!run||!task||!binding)fail('级联版本组映射消失');for(const s of binding.foreignScope?.foreignSources??[]){const source=runMap.get(s.runId);if(!source)continue;if(s.revision!==source.revision)fail('级联其他来源版本已失效');add({run,task},true);link(source.id,run.id);if(source.id!==i.runId){const exits=scope.edges.filter(e=>e.source===b.groupId&&e.target===task.nodeId);const k=rootKey(s.nodeId,exits[0]?.id??'');if(exits.length!==1||!routes.has(k))fail('级联遗漏其他原版本消费者路由');used.add(k)}walk({run,task})}}
 if(used.size!==routes.size+flat.size)fail('级联路由额外或遗漏');const expected=[...roots].flatMap(([runId,ids])=>[...ids].map(id=>rootKey(runId,id))).sort();for(const c of scope.consumers)exactFields(c,['runId','taskId']);if(stable(expected)!==stable(scope.consumers.map(c=>rootKey(c.runId,c.taskId)).sort())||new Set(expected).size!==scope.consumers.length)fail('级联明确根集合不完整');
 for(const p of scope.participants){exactFields(p,['runId','baseRevision','rootTaskIds','affectedTaskIds']);const r=runMap.get(p.runId);if(!r||p.baseRevision!==r.revision)fail('级联原版本不符');boundedIds(p.rootTaskIds);boundedIds(p.affectedTaskIds);const physical=[...(affected.get(p.runId)??[])].sort(),logical=[...new Set(p.rootTaskIds.flatMap(id=>affectedAgentTasks(r.tasks,id)))].sort();if(stable([...p.rootTaskIds].sort())!==stable([...(roots.get(p.runId)??[])].sort())||stable([...p.affectedTaskIds].sort())!==stable(logical)||stable(physical)!==stable(logical))fail('级联原物理/DAG闭包不完整')}
 const done=new Set<string>(),stack=new Set<string>(),visit=(id:string)=>{if(stack.has(id))fail('级联run版本成环');if(done.has(id))return;stack.add(id);for(const to of runLinks.get(id)??[])visit(to);stack.delete(id);done.add(id)};for(const id of runMap.keys())visit(id);
 const projection=agentGroupCascadeProjection(i),rows=shared.groupRebindings;if(!rows||rows.length!==projection.rows.filter(r=>r.changes.length).length)fail('级联缺完整发布镜像');for(const row of projection.rows.filter(r=>r.changes.length)){const actual=rows.find(r=>r.runId===row.before.id);if(!actual||stable(actual.changes)!==stable(row.changes)||stable(actual.sourceAdvances??[])!==stable(row.sourceAdvances))fail('级联来源失效证明不是原完整前态的确定发布投影')}
 if(new TextEncoder().encode(JSON.stringify(shared)).byteLength>2*1024*1024)fail('级联原快照超过2MiB');
}
function assertAgentGroupCascadeConsumerBinding(i:AgentAssetReplacementRecord,runs:readonly AgentRuntimeRun[],board:TransitiveBoard){
 validateAgentGroupCascadeRecord(i);const shared=i.sharedOutput!,group=shared.scope.groupOutputs!;
 for(const before of shared.beforePeers){const matches=runs.filter(r=>r.id===before.id),peer=matches[0],p=shared.scope.participants.find(p=>p.runId===before.id)!;if(matches.length!==1||peer.boardId!==i.boardId||peer.revision<before.revision+1)fail('级联当前消费者版本/身份变化');assertTransitiveDag(peer);if(stable([...new Set(p.rootTaskIds.flatMap(id=>affectedAgentTasks(peer.tasks,id)))].sort())!==stable([...p.affectedTaskIds].sort()))fail('级联消费者DAG闭包变化');for(const old of before.tasks){const live=peer.tasks.find(t=>t.id===old.id);if(!live||live.nodeId!==old.nodeId||stable(live.attempts.slice(0,old.attempts.length))!==stable(old.attempts))fail('级联旧attempt被覆盖')}
  const effective=agentEffectiveGroupInputs(peer);for(const t of peer.tasks)for(const b of t.groupInputs?.bindings??[]){const node=board.nodes.find(n=>n.id===t.nodeId),scope=b.foreignScope;if(!scope)continue;if(!node||node.type!==t.kind||node.data.ignored||node.data.layerGroup||node.data.artboard||node.data.posterJob||(node.parentId?scope.consumerGroupSignature===undefined||scope.consumerGroupSignature!==agentForeignConsumerGroupSignature({...board,activeId:i.boardId},node.id,agentFingerprint):scope.consumerGroupSignature!==undefined))fail('级联当前消费者没有原有效组归属证明')}for(const t of peer.tasks)if(stable({dependsOn:t.dependsOn,...(t.groupInputs?{groupInputs:t.groupInputs}:{})})!==stable(effective.metadata[t.id]))fail('级联有效组绑定没有接不可变历史');
 }
 for(const r of group.cascade!.routes){const sourceOwners=runs.filter(run=>run.applied&&run.boardId===i.boardId).flatMap(run=>run.tasks.filter(t=>t.nodeId===r.sourceNodeId).map(task=>({run,task}))),consumerOwners=runs.filter(run=>run.applied&&run.boardId===i.boardId).flatMap(run=>run.tasks.filter(t=>t.nodeId===r.consumerNodeId).map(task=>({run,task})));if(sourceOwners.length!==1||consumerOwners.length!==1||sourceOwners[0].run.id!==r.sourceRunId||sourceOwners[0].task.id!==r.sourceTaskId||consumerOwners[0].run.id!==r.consumerRunId||consumerOwners[0].task.id!==r.consumerTaskId)fail('级联当前归属有歧义');const edge=board.edges.filter(e=>e.id===r.edgeId||e.source===r.sourceGroupId&&e.target===r.consumerNodeId);if(edge.length!==1||edge[0].id!==r.edgeId||edge[0].source!==r.sourceGroupId||edge[0].target!==r.consumerNodeId||(edge[0].sourceHandle??'out')!==r.sourceHandle||(edge[0].targetHandle??'in')!==r.targetHandle)fail('级联当前组出口变化');const source=board.nodes.find(n=>n.id===r.sourceNodeId);const scope=agentOutputGroupScope(board,r.sourceNodeId,group.bindings.filter(b=>b.groupId===r.sourceGroupId||group.cascade!.routes.some(route=>route.sourceRunId===r.sourceRunId&&route.sourceGroupId===b.groupId)).map(b=>runs.find(run=>run.id===b.runId)?.tasks.find(t=>t.id===b.taskId)?.nodeId??''));if(!source?.parentId||scope!==r.sourceGroupScope)fail('级联当前来源普通组树/布局/相关边变化')}
 if(group.transitive)assertAgentOutputRoutesBinding(i,runs,board,group.transitive.routes);
}

/** 仅明确提交目标核本任务的初始/已失效跨run媒体来源；无taskId保留检查点/恢复只读语义。 */
export function assertAgentOutputConsumerSourcesReady(run:AgentRuntimeRun,runs:readonly AgentRuntimeRun[],board:TransitiveBoard,taskId?:string):void{
 if(taskId===undefined)return;const task=run.tasks.find(t=>t.id===taskId);if(!task)fail('原提交任务不存在');
 const ancestors=new Set<string>();const visit=(id:string)=>{if(ancestors.has(id))return;const node=board.nodes.find(n=>n.id===id);if(!node||node.data.ignored)return;ancestors.add(id);for(const edge of board.edges.filter(e=>e.target===id))visit(edge.source);if(node.type==='group')for(const child of board.nodes.filter(n=>n.parentId===id))visit(child.id);};visit(task.nodeId);
 // 首次foreign媒体尚无共享回执；仍须先核真正物理祖先的唯一来源与完成状态。
 for(const nodeId of ancestors){
  if(nodeId===task.nodeId)continue;const nodes=board.nodes.filter(n=>n.id===nodeId),owners=runs.filter(r=>r.applied&&r.boardId===run.boardId).flatMap(r=>r.tasks.filter(t=>t.nodeId===nodeId).map(t=>({run:r,task:t}))),foreign=owners.filter(s=>s.run.id!==run.id);
  if(!foreign.length||!['imageGen','videoGen','comfy'].includes(String(nodes[0]?.type))&&!foreign.some(s=>['imageGen','videoGen','comfy'].includes(s.task.kind)))continue;
  const source=foreign[0],reject=(reason:string):never=>fail(`外部原任务 ${source.run.id}/${source.task.id} ${reason}`);
  if(owners.length!==1||nodes.length!==1||nodes[0].type!==source.task.kind)reject('来源身份或媒体类型已变化，未提交');
  if(source.task.status!=='succeeded'||source.task.contentReviewPending||source.task.attempts.some(a=>a.status==='submitted'||a.status==='unknown'||(a.contentReviews??[]).some(v=>v.status==='submitted'||v.status==='unknown'))||['running','queued'].includes(String(nodes[0].data.status)))reject('尚未重新完成或原结果仍待核对，禁止消费旧媒体');
 }
 for(const value of run.outputConsumerReceipts??[]){
  if(value.phase!=='committed')continue;const record=ownerRecord(runs,value),shared=record.sharedOutput!;
  for(const route of shared.scope.transitive?.routes??shared.scope.groupOutputs?.transitive?.routes??[]){
   if(route.consumerRunId!==run.id||route.sourceRunId===run.id||!ancestors.has(route.consumerNodeId))continue;
   const consumer=run.tasks.find(t=>t.id===route.consumerTaskId&&t.nodeId===route.consumerNodeId);
   if(!consumer?.inputs.includes(route.sourceNodeId)||!board.edges.some(e=>e.id===route.edgeId&&e.source===route.sourceNodeId&&e.target===route.consumerNodeId&&(e.sourceHandle??'out')===route.sourceHandle&&(e.targetHandle??'in')===route.targetHandle))continue;
   const reject=(reason:string):never=>fail(`外部原任务 ${route.sourceRunId}/${route.sourceTaskId} ${reason}`),owners=runs.filter(r=>r.applied&&r.boardId===run.boardId).flatMap(r=>r.tasks.filter(t=>t.nodeId===route.sourceNodeId).map(t=>({run:r,task:t}))),source=owners[0],nodes=board.nodes.filter(n=>n.id===route.sourceNodeId);
   if(owners.length!==1||source.run.id!==route.sourceRunId||source.task.id!==route.sourceTaskId||nodes.length!==1)reject('来源身份已变化，未提交');
   if(source.task.status!=='succeeded'||source.task.contentReviewPending||source.task.attempts.some(a=>a.status==='submitted'||a.status==='unknown'||(a.contentReviews??[]).some(v=>v.status==='submitted'||v.status==='unknown'))||['running','queued'].includes(String(nodes[0].data.status)))reject('尚未重新完成或原结果仍待核对，禁止消费旧媒体');
   const context=run.contextSignatures?.[route.sourceNodeId];if(context!==semanticSignature(nodes[0],board.edges))reject('当前输出尚未明确采用为本任务的新上下文');
   // 原A采用本身即有效新来源；只对本集合真正失效的间接peer来源要求后续明确采用。
   const before=shared.beforePeers.find(r=>r.id===source.run.id),invalidated=before&&shared.scope.participants.some(p=>p.runId===source.run.id&&p.affectedTaskIds.includes(source.task.id));
   const adoptedAfterInvalidation=!invalidated||(run.outputConsumerReceipts??[]).some(row=>{if(row.phase!=='committed'||row.ownerRunId!==source.run.id||row.ownerTaskId!==source.task.id)return false;const next=ownerRecord(runs,row);return next.baseRevision>=before.revision+1&&hasLaterContextReceipt(record,route,{...run,outputConsumerReceipts:[row]},runs,context);});
   if(!adoptedAfterInvalidation)reject('失效后尚无原B到当前消费者的明确采用回执');
  }
 }
}
