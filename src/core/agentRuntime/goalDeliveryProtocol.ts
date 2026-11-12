import { agentDerivedEvidenceCurrent } from "./derivedQuality";
import type {AgentValidationMode} from './validationMode';
import type {AgentRuntimeRun,AgentRuntimeTask,AgentGoalCoverage,AgentGoalDeliverable,AgentGoalSupervisorReceipt,AgentQualityCheck} from '../types';
import {agentFingerprint as fp} from './fingerprint';
import {parseJsonLoose} from '../utils';
import {expandAgentGoalEvidenceView,agentGoalContextTextSources} from './goalContext';

export type GoalDeliveryCandidate={id:string;kind:'creative'|'media'|'reuse'|'layout'|'derived';runId:string;taskIds:string[];toolReceiptIds:string[];assetIds:string[];mediaKind?:string;scope?:'board'|'task';sourceFingerprint:string;currentSourceVerified:boolean;facts:Record<string,unknown>};
export type GoalDeliveryEvidenceRow={id:string;title:string;kind:AgentGoalDeliverable['kind'];sourceText:string;scope?:'board'|'task';minCount?:number;effectiveMinCount:number;negativeReconciliation?:{proofRef:string;positiveRequirementId:string;receiptIds:string[]};candidateIds:string[];status:'unverified';reasons:string[]};
export type GoalDeliveryAssessment={candidateIds:string[];verdict:'supported'|'unverified'|'ambiguous';reason:string};
export type GoalDeliveryProcessFacts={readonly tasks:ReadonlyArray<{readonly taskId:string;readonly agentRole:AgentRuntimeTask['agent'];readonly kind:AgentRuntimeTask['kind'];readonly status:AgentRuntimeTask['status'];readonly nodeId:string;readonly startedAt?:number;readonly finishedAt?:number;readonly landedOnCanvas:boolean}>};
// 旧v1归档可以缺process；不回填、不重建其请求指纹。
export type GoalDeliveryEvidencePacket={schemaVersion:1;runId:string;boardId:string;conversationId:string;revision:number;ledgerFingerprint:string;contextFingerprint:string;sourceFingerprint:string;requiredIds:string[];rows:GoalDeliveryEvidenceRow[];candidates:GoalDeliveryCandidate[];readonly process?:GoalDeliveryProcessFacts;assessments:Record<string,GoalDeliveryAssessment>;authority:'facts-only-not-pass'};
export type GoalDeliveryEvidenceDecision={action:'complete';summary:string;evidenceSchemaVersion:1;evidenceFingerprint:string;assessments:Record<string,GoalDeliveryAssessment>};
type Resolution={ready:true;coverage:AgentGoalCoverage[]}|{ready:false;todo:string[]};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const same=(a:unknown,b:unknown)=>fp(a)===fp(b);
/** 模型只需通过状态；未通过项保留说明，完整检查仍由账本指纹绑定。 */
export const agentGoalDerivedChecksView=(checks:readonly AgentQualityCheck[])=>{
 const passedRules=new Set<string>();
 return checks.flatMap(({rule,passed,evidence})=>{
  if(passed&&passedRules.has(rule))return[];
  if(passed)passedRules.add(rule);
  return[{rule,passed,...(!passed?{evidence}:{})}];
 });
};
const need=(ok:unknown,why:string):void=>{if(!ok)throw Error('新版交付归档：'+why);};
const unique=(xs:string[])=>[...new Set(xs)];
const ids=(xs:unknown,max=128):xs is string[]=>Array.isArray(xs)&&xs.length<=max&&xs.every(x=>typeof x==='string'&&!!x.trim())&&new Set(xs).size===xs.length;
const parse=(s:unknown):Record<string,unknown>|undefined=>{try{const v=JSON.parse(typeof s==='string'?s:'');return object(v)?v:undefined;}catch{return undefined;}};
/** 与总控实际parseDecision一致：仅JSON.parse失败才提取对象；有效JSON原始值不能降级。 */
const parseCompletionRaw=(s:unknown):Record<string,unknown>|undefined=>{
 const raw=typeof s==='string'?s:'';let value:unknown;
 try{value=JSON.parse(raw);}catch{const match=raw.match(/\{[\s\S]*\}/);if(!match)return;try{value=JSON.parse(match[0]);}catch{return;}}
 return object(value)?value:undefined;
};
export const agentGoalDeliveryPacketCore=(p:GoalDeliveryEvidencePacket)=>{const{sourceFingerprint:_f,...rest}=p;return rest;};
/** 不含本次model意图、控制状态或计数；这些变化不能使同一事实表自我失效。 */
export const agentGoalDeliveryLedgerFingerprint=(r:AgentRuntimeRun,options?:{excludeReviewIds:readonly string[];reviewsAfter:number})=>{
 const reviews=r.goalLifecycle?.reviews,excluded=new Set(options?.excludeReviewIds??[]);
 // 只忽略显式归属本调用、晚于取证且仍为当前attempt的PASS，默认指纹保持原样。
 const kept=options?reviews?.filter(review=>{
  const task=r.tasks.find(t=>t.id===review.taskId),attempt=task?.attempts[task.attempts.length-1],binding=review.report?.binding;
  return !(excluded.has(review.id)&&Number.isFinite(options.reviewsAfter)&&Number.isFinite(review.startedAt)&&review.startedAt>options.reviewsAfter&&review.status==='done'&&review.report?.verdict==='PASS'
   &&task?.status==='succeeded'&&attempt?.status==='done'&&attempt.id===review.attemptId&&binding?.runId===r.id&&binding.boardId===r.boardId&&binding.taskId===task.id&&binding.attemptId===attempt.id);
 }):reviews;
 return fp({id:r.id,board:r.boardId,conversation:r.conversationId,revision:r.revision,goal:r.goal,contentPolicy:r.contentPolicy,questions:r.questions,tasks:r.tasks,manifest:r.goalSupervisor?.deliverables,modelKey:r.goalSupervisor?.modelKey,models:r.goalSupervisor?.modelsSignature,toolReceipts:r.goalSupervisor?.toolReceipts,dispositions:r.taskDispositions,knownReviews:r.knownInvalidContentReviews,negative:(r.goalSupervisor as typeof r.goalSupervisor&{negativeImageReconciliations?:unknown[]})?.negativeImageReconciliations??[],reviews:kept});
};

/** 仅机械映射。历史currentSourceVerified是当时的事实，绝不重建当前宿主守卫。 */
export function materializeAgentGoalDeliveryAssessment(p:GoalDeliveryEvidencePacket,input:GoalDeliveryEvidenceDecision,eligible:(row:GoalDeliveryEvidenceRow,c:GoalDeliveryCandidate)=>boolean=()=>true):Resolution{
 if(!object(p)||p.schemaVersion!==1||p.authority!=='facts-only-not-pass'||!ids(p.requiredIds,24)||!p.requiredIds.length||!Array.isArray(p.rows)||!same(p.rows.map(x=>x.id),p.requiredIds)||!Array.isArray(p.candidates)||!ids(p.candidates.map(c=>c.id),4096)||p.sourceFingerprint!==fp(agentGoalDeliveryPacketCore(p)))return{ready:false,todo:['冻结事实表结构或指纹无效']};
 if(!object(input)||Object.keys(input).some(k=>!['action','summary','evidenceSchemaVersion','evidenceFingerprint','assessments'].includes(k))||input.action!=='complete'||typeof input.summary!=='string'||!input.summary.trim()||input.summary.length>2400||input.evidenceSchemaVersion!==1||input.evidenceFingerprint!==p.sourceFingerprint)return{ready:false,todo:['新complete仅接受原版本、指纹及逐项判断字段']};
 if(!object(p.assessments)||!same(Object.keys(p.assessments).sort(),[...p.requiredIds].sort())||Object.values(p.assessments).some(a=>a.verdict!=='unverified'||!Array.isArray(a.candidateIds)||a.candidateIds.length))return{ready:false,todo:['程序事实表不能预填支持或选择']};
 if(!object(input.assessments)||!same(Object.keys(input.assessments).sort(),[...p.requiredIds].sort())){const keys=object(input.assessments)?Object.keys(input.assessments):[];return{ready:false,todo:[`逐项判断ID不全；缺失：${p.requiredIds.filter(id=>!keys.includes(id)).join('、')||'无'}；额外：${keys.filter(id=>!p.requiredIds.includes(id)).join('、')||'无'}`]};}
 const coverage:AgentGoalCoverage[]=[],todo:string[]=[];
 for(const row of p.rows){const a=input.assessments[row.id];if(!object(a)||Object.keys(a).some(k=>!['candidateIds','verdict','reason'].includes(k))||!ids(a.candidateIds)||!['supported','unverified','ambiguous'].includes(String(a.verdict))||typeof a.reason!=='string'||!a.reason.trim()||a.reason.length>1200){todo.push(`${row.id}：判断结构无效`);continue;}
  if(a.verdict!=='supported'){todo.push(`${row.id}：${a.verdict}，${a.reason}`);continue;}
  const selected=a.candidateIds.map(id=>p.candidates.find(c=>c.id===id));
  if(!ids(row.candidateIds,4096)||!selected.length||selected.some(c=>!c||!row.candidateIds.includes(c.id)||c.runId!==p.runId||c.currentSourceVerified!==true||!ids(c.taskIds)||!ids(c.toolReceiptIds,16)||!ids(c.assetIds)||!eligible(row,c))){todo.push(`${row.id}：未选择本项当前可用证据`);continue;}
  const cs=selected as GoalDeliveryCandidate[],taskIds=unique(cs.flatMap(c=>c.taskIds)),toolReceiptIds=unique(cs.flatMap(c=>c.toolReceiptIds)),media=unique(cs.flatMap(c=>c.assetIds));
  // 总目标也可由原样复用交付；同一资产的多份回执不能重复计数。
  const count=row.kind==='goal'||row.kind==='delivery'?taskIds.length+unique(cs.filter(c=>c.kind==='reuse').flatMap(c=>c.assetIds).filter(id=>!cs.some(c=>(c.kind==='media'||c.kind==='derived')&&c.assetIds.includes(id)))).length:row.kind==='layout'?cs.filter(c=>c.kind==='layout').length:['image','video','assets'].includes(row.kind)&&media.length?media.length:taskIds.length;
  if(!Number.isSafeInteger(row.effectiveMinCount)||row.effectiveMinCount<1||count<row.effectiveMinCount){todo.push(`${row.id}：按真实来源去重后数量不足${row.effectiveMinCount}`);continue;}
  coverage.push({deliverableId:row.id,taskIds,...(toolReceiptIds.length?{toolReceiptIds}:{}),evidence:a.reason.trim()});
 }
 return todo.length?{ready:false,todo}:{ready:true,coverage};
}

function assertCandidateSource(run:AgentRuntimeRun,p:GoalDeliveryEvidencePacket,c:GoalDeliveryCandidate,mode:AgentValidationMode){
 need(c.runId===run.id&&!!c.sourceFingerprint,'候选不属于原目标');
 if(c.kind==='derived'){
  const task=run.tasks.find(t=>t.id===c.taskIds[0]),a=task?.attempts.find(a=>a.id===c.facts.attemptId),d=task&&agentDerivedEvidenceCurrent(run,task,mode);
  // 兼容旧版完整检查表；精简表同时核对原始全部检查的指纹和逐项投影。
  const checksMatch=!!d&&(same(c.facts.checks,d.checks)||c.facts.checksFingerprint===fp(d.checks)&&same(c.facts.checks,agentGoalDerivedChecksView(d.checks)));
  need(c.taskIds.length===1&&!c.toolReceiptIds.length&&c.assetIds.length===1&&task&&a&&d&&d.attemptId===a.id&&c.id===`derived:${c.assetIds[0]}:${a.id}`&&d.assets.some(s=>s.assetId===c.assetIds[0])&&c.facts.nodeId===task.nodeId&&c.facts.outputFingerprint===d.outputFingerprint&&checksMatch,'派生候选缺同源执行与确定性校验回执');
 }else if(c.kind==='creative'||c.kind==='media'){
  need(c.taskIds.length===1,'产物候选必须有唯一真实任务');const task=run.tasks.find(t=>t.id===c.taskIds[0]),a=task?.attempts.find(a=>a.id===c.facts.attemptId);
  need(task&&a?.status==='done'&&c.facts.taskId===task.id,'候选缺原任务完成attempt');
  if(!task||!a)return;
  if(c.kind==='creative'){
   need(task.kind==='llmText'&&c.id===`task:${task.id}:${a.id}`&&!c.toolReceiptIds.length&&!c.assetIds.length&&c.facts.nodeId===task.nodeId&&c.facts.outputFingerprint===a.outputFingerprint,'正文候选身份不符');
   const text=c.facts.text as {content?:unknown;complete?:unknown;length?:unknown;sourceRef?:{taskId?:unknown;attemptId?:unknown;outputFingerprint?:unknown}}|undefined;
   need(!!a.textOutput&&text?.content===a.textOutput&&text.complete===true&&text.length===a.textOutput.length&&text.sourceRef?.taskId===task.id&&text.sourceRef.attemptId===a.id&&text.sourceRef.outputFingerprint===a.outputFingerprint,'候选原稿或来源被改写');
   const review=a.contentReviews?.find(v=>v.id===c.facts.reviewId),parsedReview=parseJsonLoose<Record<string,unknown>>(review?.responseText??''),raw=object(parsedReview)?parsedReview:undefined,input=parse(review?.request?.user);
   need(review?.status==='done'&&raw?.passed===true&&Array.isArray(raw.violations)&&!raw.violations.length&&input?.candidateText===a.textOutput&&review.checks?.some(q=>q.rule==='semantic-content'&&q.passed),'候选缺实际同稿通过审核');
   if(p.revision===run.revision)need(c.sourceFingerprint===fp({t:task,a}),'当前正文候选冻结来源已变化');
  }else{
   need(['imageGen','videoGen','comfy'].includes(task.kind)&&c.assetIds.length===1&&c.id===`asset:${c.assetIds[0]}:${a.id}`&&a.assetIds?.includes(c.assetIds[0])&&task.outputAssetIds.includes(c.assetIds[0]),'媒体候选缺真实产物归属');
   const review=run.goalLifecycle?.reviews.find(v=>v.id===c.facts.reviewId);need(review?.taskId===task.id&&review.attemptId===a.id&&review.status==='done'&&review.report?.verdict==='PASS','媒体候选缺真实质量回执');
  }
 }else{
  need(!c.taskIds.length&&c.toolReceiptIds.length===1,'工具候选身份无效');const tool=run.goalSupervisor?.toolReceipts?.find(t=>t.id===c.toolReceiptIds[0]);need(tool?.status==='done'&&tool.result?.kind==='done','候选工具不是实际成功回执');if(!tool)return;
  if(c.kind==='reuse'){const receipt=(tool.result?.data as {receipt?:{runId?:string;toolReceiptId?:string;boardId?:string;conversationId?:string;assetId?:string;nodeId?:string;kind?:string}})?.receipt;
   need(tool.tool==='assets.reuse'&&c.id===`reuse:${tool.id}`&&receipt?.runId===run.id&&receipt.toolReceiptId===tool.id&&receipt.boardId===run.boardId&&receipt.conversationId===run.conversationId&&same(c.assetIds,[receipt.assetId])&&c.facts.nodeId===receipt.nodeId&&c.mediaKind===receipt.kind&&c.sourceFingerprint===fp({tool,receipt}),'真实复用来源与候选不一致');
  }else{const data=tool.result?.data as {applied?:boolean;receipt?:{boardId?:string;scope?:string}}|undefined;need(c.kind==='layout'&&tool.tool==='canvas.arrange'&&tool.args.operation==='apply'&&data?.applied===true&&data.receipt?.boardId===run.boardId&&data.receipt.scope===c.scope&&c.id===`layout:${tool.id}`&&c.sourceFingerprint===fp(tool),'排版候选缺同源真实apply');}
 }
}
type Archived={receipt:AgentGoalSupervisorReceipt;packet:GoalDeliveryEvidencePacket;coverage:AgentGoalCoverage[]};
const isV1DeliveryEvidence=(v:unknown):v is Record<string,unknown>=>object(v)&&v.schemaVersion===1;
/** 只审新v1的归档映射，不解析/迁移旧coverage JSON，更不检查当前文件或重建WeakMap。 */
export function archivedAgentGoalDeliveryCompletions(run:AgentRuntimeRun,mode:AgentValidationMode='historical'):Archived[]{
 const records:Archived[]=[],latestAccepted=run.goalSupervisor?.receipts.filter(r=>r.status==='accepted').slice(-1)[0]?.id;
 for(const receipt of run.goalSupervisor?.receipts??[]){if(receipt.status!=='accepted')continue;const raw=parseCompletionRaw(receipt.responseText),user=parse(receipt.request.user),advertised=user?.deliveryEvidence;
  if(run.goalSupervisor?.phase==='completed'&&receipt.id===latestAccepted&&isV1DeliveryEvidence(advertised))need(raw?.action==='complete','新版终提交缺自己的有效complete原始回包');
  if(isV1DeliveryEvidence(advertised))need(raw,'新版已接受回执缺有效原始回包');
  if(raw?.action!=='complete')continue;
  const hasNewRaw=['evidenceSchemaVersion','evidenceFingerprint','assessments'].some(k=>Object.prototype.hasOwnProperty.call(raw,k));
  if(!hasNewRaw&&!isV1DeliveryEvidence(advertised))continue;
  need(isV1DeliveryEvidence(advertised),'新版raw缺其自己的归档请求事实表');let expanded:unknown;try{expanded=expandAgentGoalEvidenceView(advertised,agentGoalContextTextSources(run));}catch{throw Error('新版交付归档：完整证据视图无效');}const p=expanded as GoalDeliveryEvidencePacket;
  need(p.runId===run.id&&p.boardId===run.boardId&&p.conversationId===run.conversationId&&Number.isSafeInteger(p.revision)&&p.revision>=1&&p.revision<=run.revision,'归档事实表范围或版本不符');
  const resolved=materializeAgentGoalDeliveryAssessment(p,raw as unknown as GoalDeliveryEvidenceDecision);need(resolved.ready,'原始逐项语义判断未支持完整交付');if(!resolved.ready)continue;
  for(const row of p.rows)for(const id of (raw as unknown as GoalDeliveryEvidenceDecision).assessments[row.id].candidateIds){const candidate=p.candidates.find(c=>c.id===id)!;assertCandidateSource(run,p,candidate,mode);}
  records.push({receipt,packet:p,coverage:resolved.coverage});
 }
 return records;
}
export function validateAgentGoalDeliveryFinalization(run:AgentRuntimeRun,mode:AgentValidationMode='current'):void{
 const records=archivedAgentGoalDeliveryCompletions(run),g=run.goalSupervisor;if(!g||g.phase!=='completed')return;
 const latest=g.receipts.filter(r=>r.status==='accepted'&&parseCompletionRaw(r.responseText)?.action==='complete').slice(-1)[0],record=records.find(r=>r.receipt.id===latest?.id);if(!record)return;
 // 已接受的旧归档始终保留；仅本次新终提交还须符合当前派生证明。
 if(mode==='current'){const raw=parseCompletionRaw(record.receipt.responseText) as unknown as GoalDeliveryEvidenceDecision;for(const row of record.packet.rows)for(const id of raw.assessments[row.id].candidateIds)assertCandidateSource(run,record.packet,record.packet.candidates.find(c=>c.id===id)!,mode);}
 need(run.status==='succeeded'&&record.packet.revision===run.revision&&g.round===record.receipt.round,'新版完成状态不是同修订的终提交');
 const expected=g.deliverables.filter(d=>d.required);
 need(same(record.packet.requiredIds,expected.map(d=>d.id))&&record.packet.rows.every((row,i)=>{const d=expected[i];return d&&row.title===d.title&&row.kind===d.kind&&row.sourceText===d.sourceText&&row.scope===d.scope&&row.minCount===d.minCount&&row.effectiveMinCount===(d.minCount??1);}),'终提交清单与原始完整要求不一致');
 const own=record.receipt.deliveryReviewIds;
 if(own!==undefined)need(ids(own,100),'交付门自身审核ID无效');
 need(record.packet.ledgerFingerprint===agentGoalDeliveryLedgerFingerprint(run,own?{excludeReviewIds:own,reviewsAfter:record.receipt.startedAt}:undefined)&&same(g.coverage,record.coverage),'终提交coverage与归档模型选择、原因或实际来源不一致');
}
export const AGENT_GOAL_UNFINISHED_V1_DELIVERY='新版交付已接受但终提交未完成，保留原回执且禁止自动重发';
export function hasUnfinishedAgentGoalDelivery(run:AgentRuntimeRun):boolean{
 const g=run.goalSupervisor;if(!g||g.phase==='completed'||run.status==='canceled')return false;
 // 新v1已接受原文不可读也必须封口，不能因归档解析失败而重问模型。
 if(g.receipts.some(r=>r.status==='accepted'&&isV1DeliveryEvidence(parse(r.request.user)?.deliveryEvidence)&&!parseCompletionRaw(r.responseText)))return true;
 const record=archivedAgentGoalDeliveryCompletions(run).slice(-1)[0];
 // 旧进程可能在未终提交后又留下invalid/unknown后缀；后缀不能授予重问模型的权限。
 return !!record&&record.packet.revision===run.revision;
}
export function preserveUnfinishedAgentGoalDelivery<T extends AgentRuntimeRun>(run:T):T{
 return hasUnfinishedAgentGoalDelivery(run)?{...run,status:'needs_review' as const,authorization:undefined,goalSupervisor:{...run.goalSupervisor!,phase:'stopped' as const,autoResume:false,pauseReason:'unknown' as const,stopReason:AGENT_GOAL_UNFINISHED_V1_DELIVERY}}:run;
}
