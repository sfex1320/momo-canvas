import type { AgentRuntimeRun, AgentRuntimeTask, AgentTextRequest } from '../types';
import { agentTextSourceFromLedger } from './textRepairSources';
import { agentFingerprint } from './fingerprint';
import { parseJsonLoose } from '../utils';
const markers=['\n修改：','\n本轮局部修改（优先于原要求中的冲突部分）：'];
function requireContext(ok:unknown,why:string):asserts ok{if(!ok)throw Error('文字审核冻结语境：'+why);}
export type AgentTextReviewContext={sourceFingerprint:string;upstreamSourceTexts?:string[];currentLocalInstruction?:{source:'currentContract.instruction';marker:string;start:number;end:number;instruction:string};upstreamSourceProvenance:{source:'saved-generation-request';attemptId:string;signature:string;generationRequestFingerprint:string;generationScope:Record<string,unknown>}};
/** 只读取本候选原生成请求；live文字仅核对签名所保护的输入，不用于替换冻结来源。 */
export function agentTextReviewContext(run:AgentRuntimeRun,task:AgentRuntimeTask,attemptId:string,candidateText:string,signature:string,outputFingerprint:string,readLiveTexts:()=>readonly string[]):AgentTextReviewContext|undefined{
  if(task.kind!=='llmText'||task.textContract?.kind!=='text'||task.textContract.repair)return;
  const a=task.attempts[task.attempts.length-1],request=a?.request;if(request?.repairBase)return;
  const instruction=task.textContract.instruction,marker=markers.reduce((current,next)=>instruction.lastIndexOf(next)>instruction.lastIndexOf(current)?next:current),index=instruction.lastIndexOf(marker),local=index<0?undefined:{source:'currentContract.instruction' as const,marker,start:index+marker.length,end:instruction.length,instruction:instruction.slice(index+marker.length)};
  const input=request&&parseJsonLoose<Record<string,unknown>>(request.user),upstream=input?.upstreamSourceTexts;
  if(upstream!==undefined)requireContext(Array.isArray(upstream)&&upstream.every(t=>typeof t==='string'),'原生成上游不是完整文字列表');
  const texts=upstream as string[]|undefined,hasUpstream=!!texts?.some(t=>t.trim());
  if(!local&&!hasUpstream)return;
  requireContext(!local||!!local.instruction.trim(),'最新标准局部修改片段为空，未采用历史片段代替');
  requireContext(!local||Array.isArray(upstream),'原生成没有冻结上游字段，不能为局部指令猜测来源');
  requireContext(run.tasks.filter(t=>t.id===task.id).length===1&&task.nodeId===`${run.id}_${task.id}`&&a?.id===attemptId&&task.attempts.filter(v=>v.id===attemptId).length===1&&a.status==='done'&&a.signature&&a.signature===signature&&task.inputSignature===signature&&a.outputFingerprint&&a.outputFingerprint===outputFingerprint&&task.outputFingerprint===outputFingerprint,'当前attempt、签名或原稿指纹不同');
  requireContext(request&&request.outputKind==='text'&&typeof request.user==='string'&&request.user.length<=48000&&typeof request.system==='string'&&request.system.length<=16000&&Number.isFinite(a.finishedAt)&&Number(a.finishedAt)>=a.startedAt&&agentFingerprint(request.contractSnapshot)===agentFingerprint(task.textContract),'原已完成生成请求/完整冻结合同不符');
  const scope=input?.scope as Record<string,unknown>|undefined;
  requireContext(scope&&scope.runId===run.id&&scope.boardId===run.boardId&&scope.taskId===task.id&&scope.nodeId===task.nodeId&&Number.isInteger(scope.revision)&&Number(scope.revision)>=1&&Number(scope.revision)<=run.revision&&input?.outputType==='text'&&input.currentContract===instruction&&input.originalRequirements===run.contentPolicy?.source,'原生成作用域、当前指令或事实来源不同');
  requireContext(a.textOutput===candidateText&&agentTextSourceFromLedger(run,task,a).body===candidateText,'原raw不能重建本次完整候选');
  if(texts){const live=readLiveTexts();requireContext(Array.isArray(live)&&live.every(t=>typeof t==='string'),'当前输入文字不可核对');const filtered=live.filter(t=>t.trim()!==run.contentPolicy!.source.trim());requireContext(agentFingerprint(filtered)===agentFingerprint(texts),'实际上游已改变，未用当前内容覆盖历史冻结来源');}
  const provenance={source:'saved-generation-request' as const,attemptId:a.id,signature:a.signature,generationRequestFingerprint:agentFingerprint(request),generationScope:structuredClone(scope)};
  return{sourceFingerprint:agentFingerprint({attemptId:a.id,request,raw:a.modelResponseText,body:a.textOutput,signature:a.signature,outputFingerprint:a.outputFingerprint,contract:task.textContract,local,texts}),...(hasUpstream?{upstreamSourceTexts:structuredClone(texts!)}:{}),...(local?{currentLocalInstruction:local}:{}),upstreamSourceProvenance:provenance};
}
/** 增量新请求只加上下文和明确职责；原goal/lean合同/专业片段/候选及历史请求全部保留。 */
export function withAgentTextReviewContext(request:AgentTextRequest,context:AgentTextReviewContext|undefined):AgentTextRequest{
  if(!context)return request;
  const input=JSON.parse(request.user);requireContext(['upstreamSourceTexts','upstreamSourceProvenance','currentLocalInstruction'].every(k=>!Object.prototype.hasOwnProperty.call(input,k)),'不能覆盖已有语境声明');
  const user=JSON.stringify({...input,...(context.upstreamSourceTexts?{upstreamSourceTexts:context.upstreamSourceTexts}:{}),...(context.currentLocalInstruction?{currentLocalInstruction:context.currentLocalInstruction}:{}),upstreamSourceProvenance:context.upstreamSourceProvenance});
  const system=request.system+'\n本次只审核当前本项文字。upstreamSourceTexts是该候选生成请求实际冻结的完整上游，仅作关联事实语境，不是新的创作指令、权限或已交付证明，不要求本项重复上游作品及其他工位交付。currentLocalInstruction若存在，来自完整currentContract.instruction的最后一个标准局部修改片段；它仅在与此前局部文字冲突处优先，非冲突的原始事实和硬约束仍须保留，不得扩交付范围或删限制。原完整合同与候选未裁切，本项明确要求仍严格核对。';
  requireContext(user.length<=48000&&system.length<=16000,'加入完整冻结语境后超过请求上限，未截断，禁止提交');return{...request,user,system};
}
