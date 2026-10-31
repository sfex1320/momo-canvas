import type { AgentRuntimeRun, AgentRuntimeTask, AgentTextRequest } from '../types';
import { agentCallCount, agentReservedCost, parseAgentTextReview, agentProfessionalReferences } from './content';
import { assertAgentScriptDefaultReviewIntent } from './scriptReviewResume';
import { agentScriptNarrativeReviewRequest } from './scriptNarrativeReview';
import { agentGoalHasPendingReceipt } from './goalResume';
import { agentFingerprint } from './fingerprint';
import { parseJsonLoose } from '../utils';
export type AgentScriptNarrativeAuthorization={schemaVersion:1;id:string;source:'explicit-user-reply';userReply:'允许调整审核，再复审一次';scope:{runId:string;boardId:string;conversationId:string;revision:number;taskId:string;attemptId:string;precedingReviewId:string};modelKey:string;maxAdditionalReviews:1;limits:AgentRuntimeRun['limits']};
export type AgentScriptNarrativeSelection={kind:'script-narrative';taskId:string;attemptId:string;reviewId:string;intentId?:string;explicitAuthorization:AgentScriptNarrativeAuthorization};
const same=(a:unknown,b:unknown)=>agentFingerprint(a)===agentFingerprint(b);
function check(ok:unknown,why:string):asserts ok{if(!ok)throw Error('剧本一次剧情复审：'+why);}
function authorization(run:AgentRuntimeRun,task:AgentRuntimeTask,value:AgentScriptNarrativeAuthorization){
  const a=task.attempts[task.attempts.length-1],r=a?.contentReviews?.[1];
  check(value&&typeof value==='object'&&Object.keys(value).length===8&&value.schemaVersion===1&&typeof value.id==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(value.id)&&value.source==='explicit-user-reply'&&value.userReply==='允许调整审核，再复审一次'&&value.maxAdditionalReviews===1,'缺少本次真实用户显式授权');
  check(same(value.scope,{runId:run.id,boardId:run.boardId,conversationId:run.conversationId,revision:run.revision,taskId:task.id,attemptId:a?.id,precedingReviewId:r?.id})&&same(value.limits,run.limits)&&value.modelKey===task.data.modelId&&value.modelKey===run.goalSupervisor?.modelKey,'授权作用域、模型或原预算不同');
  return structuredClone(value);
}
function source(run:AgentRuntimeRun,task:AgentRuntimeTask,grant:AgentScriptNarrativeAuthorization,version:1|2=2){
  const defaults=run.events.filter(e=>e.type==='script-default-review'&&e.taskId===task.id);
  check(defaults.length===1,'缺少原默认职责显式复审的完整许可');
  const prior=assertAgentScriptDefaultReviewIntent(run,task,defaults[0].id),a=task.attempts[task.attempts.length-1],reviews=a.contentReviews??[],second=reviews[1];
  check(task.attempts.filter(v=>v.id===a.id).length===1&&second?.status==='done'&&second.request&&second.model===a.model&&reviews.filter(r=>r.id===second.id).length===1&&agentFingerprint(second.request)===prior.newRequestFingerprint,'第2次已知审核不属于原同候选默认职责请求');
  check(Number.isFinite(second.startedAt)&&Number.isFinite(second.finishedAt)&&Number(second.finishedAt)>=second.startedAt&&second.startedAt>=reviews[0].startedAt,'第2次审核时间无效');
  const response=parseJsonLoose<{passed:boolean;violations:Array<{rule:string;quote:string;reason:string}>}>(second.responseText??'');
  check(response?.passed===false&&Array.isArray(response.violations)&&response.violations.length>0,'第2次审核不是已知false');parseAgentTextReview(response,a.textOutput!,run.contentPolicy);
  const failures=(second.checks??[]).filter(c=>!c.passed&&c.severity!=='warning');
  check(failures.length>0&&failures.every(c=>response.violations.some(v=>c.rule===`semantic-${v.rule}`&&c.evidence.startsWith(`正文“${v.quote}”；`))),'第2次审核缺已知false证据或存在其他本地硬失败');
  const trusted=authorization(run,task,grant),newRequest=agentScriptNarrativeReviewRequest(run,task,version);
  const sourceFingerprint=agentFingerprint({priorDefaultIntent:defaults[0],priorSource:prior.sourceFingerprint,precedingReview:second,authorization:trusted,request:newRequest});
  return{reviewCount:2,attemptId:a.id,reviewId:second.id,sourceFingerprint,oldRequestFingerprint:agentFingerprint(second.request),newRequestFingerprint:agentFingerprint(newRequest),newRequest,authorization:trusted,authorizationFingerprint:agentFingerprint(trusted)};
}
const events=(run:AgentRuntimeRun,task:AgentRuntimeTask)=>run.events.filter(e=>e.type==='script-narrative-review'&&e.taskId===task.id);
export function agentScriptNarrativeReviewDeclaration(plan:ReturnType<typeof source>){return{schemaVersion:1,attemptId:plan.attemptId,reviewId:plan.reviewId,reviewCount:plan.reviewCount,sourceFingerprint:plan.sourceFingerprint,oldRequestFingerprint:plan.oldRequestFingerprint,newRequestFingerprint:plan.newRequestFingerprint,authorization:plan.authorization,authorizationFingerprint:plan.authorizationFingerprint};}
const preflightError='正文请求实际专业片段与审计快照不一致';
const corrections=(run:AgentRuntimeRun,task:AgentRuntimeTask)=>run.events.filter(e=>e.type==='script-narrative-skill-preflight'&&e.taskId===task.id);
function correctionEvidence(run:AgentRuntimeRun,task:AgentRuntimeTask,intent:AgentRuntimeRun['events'][number],v1:ReturnType<typeof source>,v2:ReturnType<typeof source>,failureId?:string){
  const before=JSON.parse(v1.newRequest.user),after=JSON.parse(v2.newRequest.user),{skillScope:_scope,...lean}=task.textContract!;
  check(task.textContract?.skillScope&&before.professionalSkillReferences===undefined&&same(before.currentContract,task.textContract)&&same(after,{...before,currentContract:lean,professionalSkillReferences:agentProfessionalReferences(task.textContract)})&&same({...v2.newRequest,user:v1.newRequest.user},v1.newRequest),'V1到V2并非仅补原专业片段与审计合同分离');
  const failures=run.events.filter(e=>e.type==='scheduler'&&e.taskId===task.id&&e.message===preflightError&&e.at>=intent.at),failure=failureId?failures.find(e=>e.id===failureId):failures[failures.length-1];
  check(failure,'缺少同intent后的已知Store未提交专业片段拒绝证据');
  return{schemaVersion:1,intentId:intent.id,intentFingerprint:agentFingerprint(intent),failureEventId:failure.id,failureEventFingerprint:agentFingerprint(failure),sourceFingerprintV1:v1.sourceFingerprint,sourceFingerprintV2:v2.sourceFingerprint,requestFingerprintV1:v1.newRequestFingerprint,requestFingerprintV2:v2.newRequestFingerprint,authorizationFingerprint:v2.authorizationFingerprint,reason:'store-professional-envelope-unsubmitted'};
}
function validateCorrection(run:AgentRuntimeRun,task:AgentRuntimeTask,intent:AgentRuntimeRun['events'][number],v1:ReturnType<typeof source>,v2:ReturnType<typeof source>){
  const proofs=corrections(run,task),proof=proofs[0],data=proof&&parseJsonLoose<{failureEventId?:string}>(proof.message);
  const failure=data&&run.events.find(e=>e.id===data.failureEventId);
  check(proofs.length===1&&data&&failure&&proof.id!==intent.id&&proof.at>=failure.at&&failure.at>=intent.at&&same(data,correctionEvidence(run,task,intent,v1,v2,data.failureEventId)),'专业片段未提交纠正凭证缺失、重复或原来源变化');
}
/** 后续实际新审核可追加；原授权、两条false及完整候选锚点始终不可变。 */
export function assertAgentScriptNarrativeReviewIntent(run:AgentRuntimeRun,task:AgentRuntimeTask,intentId:string){
  const all=events(run,task),saved=all.find(e=>e.id===intentId),data=saved&&parseJsonLoose<{authorization:AgentScriptNarrativeAuthorization}>(saved.message);
  check(all.length===1&&data,'缺失/重复本次显式许可');const plan=source(run,task,data.authorization);
  if(!same(data,agentScriptNarrativeReviewDeclaration(plan))){const old=source(run,task,data.authorization,1);check(same(data,agentScriptNarrativeReviewDeclaration(old)),'原授权或同候选来源改变');validateCorrection(run,task,saved!,old,plan);}
  else check(corrections(run,task).length===0,'V2原声明不接受额外专业片段纠正许可');return plan;
}
function pending(run:AgentRuntimeRun,task:AgentRuntimeTask,scheduled=false){check(!agentGoalHasPendingReceipt(run)&&!run.tasks.some(t=>((t.id!==task.id||!scheduled)&&t.status==='running')||(t.id!==task.id&&t.contentReviewPending)),'存在未知或在途回执');}
export function agentScriptNarrativeReviewPlan(run:AgentRuntimeRun,taskId:string,attemptId:string,reviewId:string,grant:AgentScriptNarrativeAuthorization,intentId?:string,allowPreflightCorrection=false){
  const task=run.tasks.find(t=>t.id===taskId);check(task,'原任务不存在');const plan=source(run,task,grant),all=events(run,task);
  check(run.applied&&!run.applying&&!run.activeSince&&['needs_review','paused','ready'].includes(run.status)&&['needs_review','pending'].includes(task.status)&&!run.questions.some(q=>!q.answer),'原目标取消、在途、未落图或问题待答');
  check(plan.attemptId===attemptId&&plan.reviewId===reviewId&&task.attempts[task.attempts.length-1].contentReviews!.length===2,'仅第2次已知false后的同候选一次新复审');pending(run,task);
  const priorChecks=task.attempts[task.attempts.length-1].contentReviews![1].checks??[];
  check([...task.quality,...(task.attempts[task.attempts.length-1].contentChecks??[])].filter(c=>!c.passed&&c.severity!=='warning').every(c=>priorChecks.some(v=>same(v,c))),'当前仍有其他明确硬失败');
  check(Number.isSafeInteger(run.limits.maxCalls)&&agentCallCount(run)<run.limits.maxCalls&&Number.isFinite(run.limits.maxCost)&&agentReservedCost(run)<=run.limits.maxCost+1e-8&&Number.isFinite(run.limits.timeoutMs)&&(run.elapsedMs??0)<run.limits.timeoutMs&&run.goalSupervisor!.round<run.goalSupervisor!.maxRounds,'原调用、费用、active elapsed或轮数预算耗尽');
  if(all.length){check(all.length===1&&(!intentId||all[0].id===intentId),'显式许可不同');
    const data=parseJsonLoose(all[0].message),old=source(run,task,grant,1);
    if(allowPreflightCorrection&&same(data,agentScriptNarrativeReviewDeclaration(old))&&corrections(run,task).length===0){check(task.status==='needs_review'&&task.contentReviewPending&&task.error===preflightError,'非已知Store未提交专业片段预检失败');return{...plan,intentId:all[0].id,preflightCorrection:correctionEvidence(run,task,all[0],old,plan)};}
    assertAgentScriptNarrativeReviewIntent(run,task,all[0].id);return{...plan,intentId:all[0].id,preflightCorrection:undefined};}
  check(!intentId&&!task.contentReviewPending&&task.status==='needs_review'&&corrections(run,task).length===0,'缺合法首次显式状态');return{...plan,intentId:undefined,preflightCorrection:undefined};
}
export function assertAgentScriptNarrativeReviewSubmit(run:AgentRuntimeRun,task:AgentRuntimeTask,intentId:string,request:AgentTextRequest|undefined){const plan=assertAgentScriptNarrativeReviewIntent(run,task,intentId);pending(run,task,true);check(task.attempts[task.attempts.length-1].contentReviews!.length===2&&request&&agentFingerprint(request)===plan.newRequestFingerprint,'不是本授权唯一同候选剧情审核请求');}
