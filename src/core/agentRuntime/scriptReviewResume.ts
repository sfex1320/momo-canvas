import type { AgentRuntimeRun, AgentRuntimeTask, AgentTextRequest } from '../types';
import { agentCallCount, agentReservedCost, agentTextReviewRequest, agentTextRuleChecks, parseAgentTextReview } from './content';
import { agentTextSourceFromLedger } from './textRepairSources';
import { agentGoalHasPendingReceipt } from './goalResume';
import { agentFingerprint } from './fingerprint';
import { parseJsonLoose } from '../utils';

export type AgentScriptDefaultReviewSelection = { taskId: string; attemptId: string; reviewId: string; intentId?: string; kind: 'script-default' };
const legacyResponsibility = '只写有起因、发展、结果的实际剧本正文。不展开角色设定表、场景设定表、分镜表或制作方案。';
const reviewFinalInstruction = '\n只返回最终、内部一致的审核JSON。每项passed与evidence须表达同一个结论；若最终没有找到违例，该项必须passed=true，不得保留已推翻的失败猜测。证据仅引用实际候选及原始约束，不输出推理、自我纠正过程或潜在问题清单。不得借此降低原硬性约束，音效定义仍严格按原需求，不扩展为对白、配音或背景音乐。';
const ordered = (value: unknown): unknown => Array.isArray(value) ? value.map(ordered) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,ordered(v)])) : value;
const same = (a: unknown,b: unknown) => JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));
function requireReview(ok: unknown, reason: string): asserts ok { if (!ok) throw Error('剧本默认职责显式复审：'+reason); }

/** 当前请求只能比这份旧审核更换已确认的默认职责段；原候选、合同与全部事实逐项不变。 */
function source(run: AgentRuntimeRun, task: AgentRuntimeTask) {
  const a=task.attempts[task.attempts.length-1], old=a?.contentReviews?.[0], request=a?.request, contract=task.textContract;
  requireReview(run.tasks.filter(t=>t.id===task.id).length===1 && task.kind==='llmText' && contract?.kind==='script' && task.nodeId===`${run.id}_${task.id}` && task.data.op==='custom' && task.data.customMode==='create','非唯一当前剧本任务');
  requireReview(a?.status==='done' && task.attempts.filter(v=>v.id===a.id).length===1 && a.signature && a.signature===task.inputSignature && a.outputFingerprint && a.outputFingerprint===task.outputFingerprint && typeof a.textOutput==='string' && a.textOutput.length<=60000 && request?.outputKind==='script' && !request.repairBase && same(contract,request.contractSnapshot),'原已知候选/输入/合同不完整');
  requireReview(old?.status==='done' && old.request && typeof old.responseText==='string' && old.responseText.length<=16000 && a.model && old.model===a.model && Number.isFinite(a.finishedAt) && Number(a.finishedAt)>=a.startedAt && Number.isFinite(old.startedAt) && old.startedAt>=a.startedAt && Number.isFinite(old.finishedAt) && Number(old.finishedAt)>=old.startedAt,'缺唯一已完成原审核');
  requireReview(a.contentReviews!.filter(r=>r.id===old.id).length===1 && old.request.system.length<=16000 && old.request.user.length<=48000 && same(old.request.contractSnapshot,contract),'旧审核合同或长度不符');
  const generated=parseJsonLoose<Record<string,unknown>>(request.user), input=parseJsonLoose<Record<string,unknown>>(old.request.user), scope=generated?.scope as Record<string,unknown>|undefined, reviewScope=input?.scope as Record<string,unknown>|undefined;
  requireReview(scope && reviewScope && ['runId','boardId','taskId','nodeId'].every(k=>scope[k]===reviewScope[k]) && scope.runId===run.id && scope.boardId===run.boardId && scope.taskId===task.id && scope.nodeId===task.nodeId && Number.isInteger(scope.revision) && Number(scope.revision)>=1 && Number(scope.revision)<=run.revision && reviewScope.revision===run.revision,'原生成/审核作用域不符');
  requireReview(run.contentPolicy && generated && input && generated.originalRequirements===run.contentPolicy.source && input.originalRequirements===run.contentPolicy.source && input.candidateText===a.textOutput,'原目标或完整候选不同');
  requireReview(agentTextSourceFromLedger(run,task,a).body===a.textOutput,'实际原raw不可重建候选');
  requireReview(!agentTextRuleChecks(run.contentPolicy,contract,a.textOutput).some(c=>!c.passed&&c.severity!=='warning'),'当前本地硬约束未过');
  const response=parseJsonLoose<{passed: boolean;violations:Array<{rule:string;quote:string;reason:string}>}>(old.responseText);
  requireReview(response?.passed===false && Array.isArray(response.violations) && response.violations.length>0,'原审核不是已知false');
  parseAgentTextReview(response,a.textOutput,run.contentPolicy);
  requireReview(response.violations.every(v=>['explicit-facts','completeness'].includes(v.rule)&&/起因|发展|结果|字段|栏目|段落/.test(v.reason)),'原拒绝不是默认剧本结构职责范围');
  const failures=(old.checks??[]).filter(c=>!c.passed&&c.severity!=='warning');
  // 提交后task/current contentChecks会换成新结论；旧false本身始终存在且仍须精确匹配。
  requireReview((old.checks??[]).some(c=>!c.passed&&c.severity!=='warning') && failures.every(c=>response.violations.some(v=>c.rule===`semantic-${v.rule}`&&c.evidence.startsWith(`正文“${v.quote}”；`))),'存在其他明确硬失败');
  const fresh=agentTextReviewRequest(run.contentPolicy,contract,a.textOutput), prefix='你是严格的正文审核员，当前只审核一个剧本。', end=fresh.system.indexOf('\n审查实际正文');
  requireReview(end>prefix.length && fresh.system.startsWith(prefix),'当前审核协议不同');
  const responsibility=fresh.system.slice(prefix.length,end);
  requireReview(responsibility!==legacyResponsibility && responsibility.includes('软件默认三字段不能升为额外用户硬要求'),'当前职责尚未修复');
  const legacySystem=fresh.system.slice(0,prefix.length)+legacyResponsibility+fresh.system.slice(end)+reviewFinalInstruction;
  requireReview(old.request.system===legacySystem,'旧/新审核差异超过本次默认职责修复');
  const expectedUser={...JSON.parse(fresh.user),scope:{runId:run.id,boardId:run.boardId,taskId:task.id,nodeId:task.nodeId,revision:run.revision}};
  requireReview(same(input,expectedUser) && old.request.enableThinking===false && old.request.ollamaNumPredict===fresh.ollamaNumPredict && old.request.ollamaHeaderTimeoutMs===fresh.ollamaHeaderTimeoutMs && !run.textRouting && !run.designBinding,'原审核事实/设置或选模范围不同');
  const newRequest:AgentTextRequest={...old.request,system:fresh.system+reviewFinalInstruction};
  const sourceFingerprint=agentFingerprint(ordered({runId:run.id,boardId:run.boardId,conversationId:run.conversationId,revision:run.revision,goal:run.goal,policy:run.contentPolicy,limits:run.limits,modelsSignature:run.modelsSignature,taskId:task.id,nodeId:task.nodeId,contract,data:task.data,inputSignature:task.inputSignature,attempt:{id:a.id,startedAt:a.startedAt,signature:a.signature,model:a.model,request,raw:a.modelResponseText,text:a.textOutput,outputFingerprint:a.outputFingerprint,assetIds:a.assetIds},oldReview:old}));
  return {reviewCount:1,attemptId:a.id,reviewId:old.id,sourceFingerprint,oldRequestFingerprint:agentFingerprint(old.request),newRequestFingerprint:agentFingerprint(newRequest),newRequest};
}

function declarations(run:AgentRuntimeRun,task:AgentRuntimeTask){return run.events.filter(e=>e.type==='script-default-review'&&e.taskId===task.id);}
/** 验证已落盘声明；允许本次新审核随后追加，不因正常终态时间/计数变化使原锚点失效。 */
export function assertAgentScriptDefaultReviewIntent(run:AgentRuntimeRun,task:AgentRuntimeTask,intentId:string){
  const expected=source(run,task), events=declarations(run,task), event=events.find(e=>e.id===intentId), data=event&&parseJsonLoose<Record<string,unknown>>(event.message);
  requireReview(events.length===1&&data&&Object.keys(data).length===7&&same(data,{schemaVersion:1,attemptId:expected.attemptId,reviewId:expected.reviewId,reviewCount:expected.reviewCount,sourceFingerprint:expected.sourceFingerprint,oldRequestFingerprint:expected.oldRequestFingerprint,newRequestFingerprint:expected.newRequestFingerprint}),'显式声明缺失、重复或原来源变化');
  return expected;
}
function noPending(run:AgentRuntimeRun,task:AgentRuntimeTask,scheduled=false){
  requireReview(!agentGoalHasPendingReceipt(run)&&!run.tasks.some(t=>(t.id!==task.id||!scheduled)&&t.status==='running'||t.id!==task.id&&t.contentReviewPending),'存在未知或在途回执');
}
export function agentScriptDefaultReviewPlan(run:AgentRuntimeRun,taskId:string,attemptId:string,reviewId:string,intentId?:string){
  const task=run.tasks.find(t=>t.id===taskId);requireReview(task,'原任务不存在');const expected=source(run,task), events=declarations(run,task);
  requireReview(run.applied&&!run.applying&&run.status!=='canceled'&&!run.activeSince&&['needs_review','paused','ready'].includes(run.status)&&['needs_review','pending'].includes(task.status)&&!run.questions.some(q=>!q.answer),'原任务已取消、在途或尚未落图');
  requireReview(expected.attemptId===attemptId&&expected.reviewId===reviewId&&task.attempts[task.attempts.length-1]!.contentReviews!.length===1,'非同一原候选首次复审');noPending(run,task);
  const originalFailures=task.attempts[task.attempts.length-1]!.contentReviews![0].checks??[];
  requireReview([...task.quality,...(task.attempts[task.attempts.length-1]!.contentChecks??[])].filter(c=>!c.passed&&c.severity!=='warning').every(c=>originalFailures.some(old=>same(c,old))),'存在其他明确硬失败');
  requireReview(Number.isSafeInteger(run.limits.maxCalls)&&agentCallCount(run)<run.limits.maxCalls&&Number.isFinite(run.limits.maxCost)&&agentReservedCost(run)<=run.limits.maxCost+1e-8&&Number.isFinite(run.limits.timeoutMs)&&(run.elapsedMs??0)<run.limits.timeoutMs,'原调用、费用或active elapsed预算已耗尽');
  if(events.length){requireReview(events.length===1&&(!intentId||events[0].id===intentId),'原声明不同');assertAgentScriptDefaultReviewIntent(run,task,events[0].id);return {...expected,intentId:events[0].id};}
  requireReview(!intentId&&!task.contentReviewPending&&task.status==='needs_review','缺合法首次显式来源');return {...expected,intentId:undefined};
}
/** 只在调度器原提交持久化前核对，不生成许可、不改预算、不返回审核结论。 */
export function assertAgentScriptDefaultReviewSubmit(run:AgentRuntimeRun,task:AgentRuntimeTask,intentId:string,request:AgentTextRequest|undefined){
  const expected=assertAgentScriptDefaultReviewIntent(run,task,intentId);noPending(run,task,true);
  requireReview(task.attempts[task.attempts.length-1]!.contentReviews!.length===1&&request&&agentFingerprint(request)===expected.newRequestFingerprint,'新审核请求不是声明的唯一同候选职责修复');
}
