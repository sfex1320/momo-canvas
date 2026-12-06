import type { AgentRuntimeRun, AppNode, AssetItem } from '../types';
import { agentFingerprint as fp } from './fingerprint';

type LandingLive = { boardId: string | null; nodes: readonly AppNode[]; edges: readonly { source: string; target: string }[]; assets: readonly AssetItem[]; runs?: readonly AgentRuntimeRun[] };
const same=(a:unknown,b:unknown)=>fp(a)===fp(b);
const references=(value:unknown,ids:Set<string>):boolean=>typeof value==='string'?ids.has(value):Array.isArray(value)?value.some(v=>references(v,ids)):!!value&&typeof value==='object'&&Object.entries(value).some(([k,v])=>ids.has(k)||references(v,ids));
const withdrawalMessage=(ids:readonly string[])=>`未创建任何节点，已撤回本次续批意图（${ids.join('、')}）；总控可重新决定；原任务、产物与预算不变`;

/** 仅认最后一笔未完成续批及其精确尾部；缺失历史或任何执行证据均不能证明从未落图。 */
function unlandedAppendTaskIds(run:AgentRuntimeRun):string[]{
  if(!run.applied||!run.goalSupervisor?.enabled)return[];
  const canvas=run.events.filter(e=>e.type==='canvas'),intent=canvas[canvas.length-1],match=(intent?.technicalMessage??intent?.message)?.match(/^持久化 (\d+) 项续批落图意图；保留 (\d+) 项原任务与全部旧资产$/);
  if(!match)return[];
  const count=Number(match[1]),start=Number(match[2]);
  if(count<1||count>8||start+count!==run.tasks.length)return[];
  const added=run.tasks.slice(start),ids=new Set(added.map(t=>t.id)),nodes=new Set(added.map(t=>t.nodeId)),refs=new Set([...ids,...nodes,...[...ids].map(id=>'task:'+id),...[...nodes].map(id=>'node:'+id)]);
  if(ids.size!==count||nodes.size!==count||added.some(t=>t.nodeId!==`${run.id}_${t.id}`||t.status!=='pending'||t.attempts.length||t.outputAssetIds.length||t.quality.length||t.error||t.inputSignature||t.outputFingerprint||t.contentReviewPending||t.acceptedStaticText||t.groupInputs))return[];
  if(run.events.some(e=>e.taskId&&ids.has(e.taskId)||[...nodes].some(id=>(e.technicalMessage??e.message).includes(id)))||references(run.contextSignatures,refs)||references(run.tasks.slice(0,start),refs))return[];
  // 原总控raw只保留规划意图，不是落图完成证明；实际覆盖、工具、事务及审核引用必须拒绝。
  const {tasks:_tasks,events:_events,goalSupervisor:g,...rest}=run;
  if(references(rest,refs)||references({coverage:g?.coverage,tools:g?.toolReceipts,reworkedTaskIds:g?.reworkedTaskIds},refs))return[];
  return added.map(t=>t.id);
}

/** 零节点失败和真人继续共用撤回路径；不补图、不退款、不回退revision。 */
export function withdrawAgentUnlandedAppend(run:AgentRuntimeRun,live:LandingLive,expectedIds?:readonly string[]):AgentRuntimeRun{
  const ids=unlandedAppendTaskIds(run);if(!ids.length||expectedIds&&!same(ids,expectedIds)||!expectedIds&&run.applying||live.boardId!==run.boardId)return run;
  const removed=new Set(ids),nodes=new Set(run.tasks.filter(t=>removed.has(t.id)).map(t=>t.nodeId));
  if(run.tasks.filter(t=>!removed.has(t.id)).some(t=>!live.nodes.some(n=>n.id===t.nodeId&&n.type===t.kind))||references(live.nodes,nodes)||live.edges.some(e=>nodes.has(e.source)||nodes.has(e.target))||references(live.assets,nodes)||live.assets.some(a=>a.agentRun?.runId===run.id&&removed.has(a.agentRun.taskId))||live.runs?.some(r=>r.id!==run.id&&references(r,nodes)))return run;
  return{...run,tasks:run.tasks.filter(t=>!removed.has(t.id)),applying:false,events:[...run.events,{id:crypto.randomUUID(),at:Date.now(),type:'reconcile',message:withdrawalMessage(ids)}].slice(-500)};
}

/** 本地Comfy transition的唯一零尝试撤回例外；已消耗/有产物任务仍不得删除。 */
export function isAgentUnlandedAppendWithdrawal(before:AgentRuntimeRun,after:AgentRuntimeRun):boolean{
  const ids=unlandedAppendTaskIds(before);if(!ids.length||after.applying||!same(after.tasks,before.tasks.slice(0,-ids.length)))return false;
  const last=after.events[after.events.length-1];
  return last?.type==='reconcile'&&last.message===withdrawalMessage(ids)&&same(after.events.slice(0,-1),before.events.slice(-499))
    &&same({...before,tasks:undefined,applying:undefined,events:undefined,updatedAt:undefined},{...after,tasks:undefined,applying:undefined,events:undefined,updatedAt:undefined});
}
