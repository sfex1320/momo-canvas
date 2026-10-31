import type {AgentRuntimeRun,AgentGoalContinuationWindow} from '../types';
import {agentFingerprint as fp} from './fingerprint';
import {agentCallsWithImageRequests,agentCostWithImageRequests} from './imageRequestLedger';
import {readReusedAssetReceipt} from './reusedAssetEvidence';
function need(ok:unknown,why:string):asserts ok{if(!ok)throw Error('有限排版续做：'+why);}
const same=(a:unknown,b:unknown)=>fp(a)===fp(b);
export function agentContinuationGrant(source:Record<string,unknown>){
 const fields=['schemaVersion','id','status','approved','source','approvedAt','humanQuestionCallId','humanAnswer','runId','revision','boardId','conversationId','actualCalls','existingMaxCalls','existingMaxRawReceipts','actualRawReceipts','acceptedLogicalRoundLimitUnchanged','approvedTotalCallLimit','approvedRawReceiptLimit','approvedNewWindowMaxCalls','approvedAutomaticCorrections','maxCost','model','preserveOriginalLimitsAndLedger','keepOriginalLimits','keepOriginalTimeout','keepOriginalProtocol','allowedDecisions','parentInvalidReceiptIds','baseSnapshot'];
 const g=Object.fromEntries(fields.map(k=>[k,structuredClone(source[k])])) as any;
 need(g.schemaVersion===1&&g.id==='momo-layout-continuation-user-20261028-1'&&g.status==='approved'&&g.approved===true&&g.source==='explicit-human-question-reply'&&g.humanQuestionCallId==='call_aa95c6b0a1f24ac8b6d393ffdd245e8a'&&g.humanAnswer==='允许修复后有限续做'&&Number.isFinite(Date.parse(g.approvedAt)),'缺少本次真人明确授权');
 need(g.runId==='agent_0b0XV_tlVNafIw'&&g.boardId==='Oyam3KG6'&&g.conversationId==='G_ir6uXeHav0IbMImA'&&g.revision===15&&g.actualCalls===40&&g.actualRawReceipts===14&&g.existingMaxCalls===42&&g.existingMaxRawReceipts===16&&g.acceptedLogicalRoundLimitUnchanged===16&&g.approvedTotalCallLimit===45&&g.approvedRawReceiptLimit===19&&g.approvedNewWindowMaxCalls===5&&g.approvedAutomaticCorrections===1&&g.maxCost===0&&g.model==='w5gKFyrb::qwen3.5:27b'&&g.preserveOriginalLimitsAndLedger===true&&g.keepOriginalLimits===true&&g.keepOriginalTimeout===true&&g.keepOriginalProtocol===true,'授权范围或有限预算不符');
 need(same(g.allowedDecisions,['canvas.arrange.preview','canvas.arrange.apply','complete'])&&same(g.parentInvalidReceiptIds,['a4749128-a0f3-406d-8955-6301a9bdf6b1','7212974e-372e-4df7-ad70-431e6c8fcfd9'])&&g.baseSnapshot?.sha256==='3daeae842e20c949c794089163629731130029706f378d58ca98f2d6a020a3eb','授权父失败与原快照不符');return g as Record<string,unknown>;
}
function protectedSource(r:AgentRuntimeRun){
 const {goalContinuationWindow:_w,summary:_s,status:_st,authorization:_a,activeSince:_ac,updatedAt:_u,elapsedMs:_e,events:_events,planningCalls:_pc,goalSupervisor:g,goalLifecycle:l,...fixed}=r;
 const {phase:_p,round:_r,autoResume:_ar,pauseReason:_pr,stopReason:_sr,lastDecisionFingerprint:_df,lastProgressFingerprint:_pf,receipts:_rr,toolReceipts:_tr,coverage:_c,updatedAt:_gu,...gf}=g!;
 const lf=l?(({manifest:_m,reviews:_v,deliveryReport:_d,recoveryReceipts:_rc,autoResume:_la,pauseReason:_lp,...rest})=>rest)(l):undefined;
 return{...fixed,goalSupervisor:gf,goalLifecycle:lf};
}
const core=(w:AgentGoalContinuationWindow)=>{const{sourceFingerprint:_f,startedAt:_s,closed:_c,...rest}=w;return rest;};
export function createAgentGoalContinuationWindow(r:AgentRuntimeRun,grant:Record<string,unknown>):AgentGoalContinuationWindow{
 const g=agentContinuationGrant(grant),s=r.goalSupervisor!;
 need(!r.goalContinuationWindow&&r.id===g.runId&&r.boardId===g.boardId&&r.conversationId===g.conversationId&&r.revision===g.revision&&r.mode==='autonomous'&&r.applied&&!r.applying&&!r.activeSince&&s?.enabled&&s.phase==='stopped'&&s.pauseReason!=='user'&&r.status!=='canceled','原目标未结算或已有窗口');
 need(agentCallsWithImageRequests(r)===40&&r.planningCalls===15&&s.receipts.length===14&&s.round===12&&s.maxRounds===16&&r.limits.maxCalls===42&&r.limits.maxCost===0&&!r.limits.allowUnknownCost&&agentCostWithImageRequests(r)===0&&(r.elapsedMs??0)<r.limits.timeoutMs,'首次窗口必须仍是40/raw14/逻辑12的原边界');
 need(same(s.receipts.slice(-2).map(x=>x.id),g.parentInvalidReceiptIds)&&s.receipts.slice(-2).every(x=>x.status==='invalid'&&x.round===13&&x.request.system.startsWith('MOMO_GOAL_DECISION_PROTOCOL:2\n')),'原两份无效决定已变化');
 for(const id of ['script_generation','delivery_note']){const t=r.tasks.find(t=>t.id===id),a=t?.attempts[t.attempts.length-1];need(t?.status==='succeeded'&&a?.status==='done'&&!!a.textOutput&&!t.contentReviewPending&&a.contentReviews?.some(v=>v.status==='done'&&v.checks?.length&&!v.checks.some(c=>!c.passed&&c.severity!=='warning')),'原合格正文来源未保留');}
 need(s.toolReceipts?.length===4,'原工具前缀不是已核对四条');
 const reuse=(s.toolReceipts??[]).filter(t=>t.tool==='assets.reuse'&&t.status==='done'&&t.result?.kind==='done');need(reuse.length===1,'真实原样复用回执不唯一');const p=readReusedAssetReceipt(r,reuse[0].id);
 const w:AgentGoalContinuationWindow={schemaVersion:1,id:String(g.id),grant:g,runId:r.id,boardId:r.boardId,conversationId:r.conversationId!,revision:r.revision,createdAt:Date.now(),baseCalls:40,baseRawReceipts:14,basePlanningCalls:15,baseRound:12,maxCalls:45,maxRawReceipts:19,maxNewCalls:5,maxCorrections:1,protectedFingerprint:fp(protectedSource(r)),modelPrefixFingerprint:fp(s.receipts),toolPrefixFingerprint:fp(s.toolReceipts??[]),reviewPrefixFingerprint:fp(r.goalLifecycle?.reviews??[]),reviewPrefixLength:r.goalLifecycle?.reviews.length??0,recoveryPrefixFingerprint:fp(r.goalLifecycle?.recoveryReceipts??[]),recoveryPrefixLength:r.goalLifecycle?.recoveryReceipts.length??0,eventPrefixFingerprint:fp(r.events),eventPrefixLength:r.events.length,reuseReceiptId:reuse[0].id,reuseAssetId:p.assetId,reuseAssetVersion:p.assetVersion,sourceFingerprint:''};w.sourceFingerprint=fp(core(w));return w;
}
function windowLayoutTools(r:AgentRuntimeRun){
 const g=r.goalSupervisor!,rows=g.toolReceipts??[],suffix=rows.slice(4),parents=new Set<string>();
 need(new Set(rows.map(t=>t.id)).size===rows.length&&suffix.length<=2,'工具身份必须唯一且仅允许一次预览与采用');
 for(let index=0;index<suffix.length;index++){const t=suffix[index],operation=index===0?'preview':'apply',matches=g.receipts.slice(14).filter(a=>{if(a.status!=='accepted'||a.round!==t.round)return false;try{const d=JSON.parse(a.responseText??'');return d.action==='tool'&&d.tool==='canvas.arrange'&&same(d.args,t.args);}catch{return false;}});
  need(matches.length===1&&!parents.has(matches[0].id)&&t.at>=Number(matches[0].finishedAt)&&t.continuationWindowId===r.goalContinuationWindow!.id&&t.tool==='canvas.arrange'&&t.args.operation===operation,'工具缺少唯一已accepted窗口父决定/round/原参数');parents.add(matches[0].id);
  if(index===1)need(suffix[0].status==='done'&&t.args.handle===(suffix[0].result?.data as any)?.handle,'采用须引用前一真实成功预览');
  if(t.status==='done'){const data=t.result?.data as any;need(t.result?.kind==='done','工具done必须有真实成功结果');if(index===0)need(typeof data?.handle==='string'&&!!data.handle&&data.scope==='board'&&Array.isArray(data.positions),'预览必须有真实范围与句柄');else{const v=data?.receipt;need(data?.applied===true&&v?.schemaVersion===1&&v.boardId===r.boardId&&v.scope==='board'&&(v.runId===undefined||v.runId===r.id)&&Array.isArray(v.nodePositions)&&v.nodePositions.length>0&&new Set(v.nodePositions.map((p:any)=>p.id)).size===v.nodePositions.length&&v.nodePositions.every((p:any)=>typeof p.id==='string'&&!!p.id&&Number.isFinite(p.x)&&Number.isFinite(p.y)),'采用必须有真实同范围非空坐标回执');}}
 }return suffix;
}
export function validateAgentGoalContinuationWindow(r:AgentRuntimeRun){
 const w=r.goalContinuationWindow;if(!w)return;const g=r.goalSupervisor!;agentContinuationGrant(w.grant);
 need(w.schemaVersion===1&&w.id===w.grant.id&&w.runId===r.id&&w.boardId===r.boardId&&w.conversationId===r.conversationId&&w.revision===r.revision&&w.sourceFingerprint===fp(core(w))&&w.protectedFingerprint===fp(protectedSource(r))&&w.baseCalls===40&&w.baseRawReceipts===14&&w.basePlanningCalls===15&&w.baseRound===12&&w.maxCalls===45&&w.maxRawReceipts===19&&w.maxNewCalls===5&&w.maxCorrections===1,'窗口来源或原预算/任务/审核已变化');
 need(fp(g.receipts.slice(0,14))===w.modelPrefixFingerprint&&fp((g.toolReceipts??[]).slice(0,4))===w.toolPrefixFingerprint&&fp((r.goalLifecycle?.reviews??[]).slice(0,w.reviewPrefixLength))===w.reviewPrefixFingerprint&&fp((r.goalLifecycle?.recoveryReceipts??[]).slice(0,w.recoveryPrefixLength))===w.recoveryPrefixFingerprint,'原回执或既有质量/恢复前缀不可改写');
 need(fp(r.events.slice(0,w.eventPrefixLength))===w.eventPrefixFingerprint,'原失败事件不可改写');
 const suffix=g.receipts.slice(14);need(suffix.length<=5&&r.planningCalls===15+suffix.length&&agentCallsWithImageRequests(r)===40+suffix.length&&agentCostWithImageRequests(r)===0,'新增调用未逐笔消费或超出窗口');
 let accepted=0;for(const a of suffix){need(a.continuationWindowId===w.id&&a.round===13+accepted&&a.model===g.modelKey&&a.estimatedCost===0&&a.request.system.startsWith('MOMO_GOAL_DECISION_PROTOCOL:2\n'),'窗口父意图身份/轮数/模型/协议不符');if(a.status==='accepted')accepted++;}need(g.round===12+accepted&&g.round<=16&&g.maxRounds===16,'逻辑轮数不随raw窗口放宽');
 need((r.goalLifecycle?.reviews??[]).slice(w.reviewPrefixLength).every(v=>v.model==='local-evidence'&&v.estimatedCost===0),'窗口不能新调用审核模型');
 const p=readReusedAssetReceipt(r,w.reuseReceiptId);need(p.assetId===w.reuseAssetId&&p.assetVersion===w.reuseAssetVersion,'实际复用来源版本变化');
 if(w.startedAt!==undefined)need(w.startedAt>=w.createdAt,'窗口启动时间无效');if(w.closed)need(!!w.startedAt&&w.closed.at>=w.startedAt&&!!w.closed.reason,'窗口封口无效');
 windowLayoutTools(r);
}
export function agentGoalContinuationBounds(r:AgentRuntimeRun){validateAgentGoalContinuationWindow(r);return{maxCalls:r.goalContinuationWindow?45:r.limits.maxCalls,maxRawReceipts:r.goalContinuationWindow?19:r.goalSupervisor?.maxRounds??16};}
export const agentGoalContinuationFailures=(r:AgentRuntimeRun)=>r.goalContinuationWindow?r.goalSupervisor!.receipts.slice(14).filter(a=>a.status==='invalid'):undefined;
export function agentGoalContinuationStage(r:AgentRuntimeRun){
 const rows=windowLayoutTools(r);if(rows.some(t=>t.args.operation==='apply'&&t.status==='done'&&t.result?.kind==='done'))return{action:'complete' as const};
 const p=rows.filter(t=>t.args.operation==='preview'&&t.status==='done'&&t.result?.kind==='done').slice(-1)[0],handle=(p?.result?.data as{handle?:unknown})?.handle;
 return typeof handle==='string'?{action:'apply' as const,handle}:{action:'preview' as const};
}
export function assertAgentGoalContinuationDecision(r:AgentRuntimeRun,d:{action:string;tool?:string;args?:Record<string,unknown>}){
 if(!r.goalContinuationWindow)return;validateAgentGoalContinuationWindow(r);need(!r.goalContinuationWindow.closed&&!!r.goalContinuationWindow.startedAt,'窗口未启动或已永久封口');const stage=agentGoalContinuationStage(r);
 if(stage.action==='complete'){need(d.action==='complete','真实apply后仅允许完整交付');return;}
 need(d.action==='tool'&&d.tool==='canvas.arrange'&&d.args?.operation===stage.action,'本窗口只允许当前排版阶段');
 if(stage.action==='preview')need(d.args?.scope==='board'&&d.args.runId===r.id&&Object.keys(d.args).every(k=>['operation','scope','runId','direction','gap'].includes(k)),'预览只允许原目标整画布');else need(d.args?.handle===stage.handle&&Object.keys(d.args).every(k=>['operation','handle'].includes(k)),'采用只允许本次真实预览句柄');
}
export function closeAgentGoalContinuationWindow(r:AgentRuntimeRun,reason:string):AgentRuntimeRun{return r.goalContinuationWindow?.startedAt&&!r.goalContinuationWindow.closed?{...r,goalContinuationWindow:{...r.goalContinuationWindow,closed:{at:Date.now(),reason}}}:r;}
export function assertAgentGoalContinuationTransition(before:AgentRuntimeRun,after:AgentRuntimeRun){
 const a=before.goalContinuationWindow,b=after.goalContinuationWindow;if(!a){if(b){const expected=createAgentGoalContinuationWindow(before,b.grant);need(same({...b,createdAt:expected.createdAt,sourceFingerprint:expected.sourceFingerprint},expected),'首次窗口必须绑定updater之前原账本');const {goalContinuationWindow:_w,updatedAt:_at,...rest}=after,{updatedAt:_bt,...prior}=before;need(same(rest,prior),'授权窗口不得顺改原记录');}validateAgentGoalContinuationWindow(after);return;}
 need(b&&same(core(a),core(b))&&(!a.startedAt||a.startedAt===b.startedAt)&&(!a.closed||same(a.closed,b.closed)),'既有窗口不可删除、改写或再次开启');
 const old=before.goalSupervisor!,next=after.goalSupervisor!;
 for(const receipt of next.receipts.slice(14)){const prior=old.receipts.find(v=>v.id===receipt.id);if(prior?.status==='received'&&receipt.status==='accepted')assertAgentGoalContinuationDecision(before,JSON.parse(receipt.responseText??''));}
 const added=next.receipts.length-old.receipts.length;if(added){need(added===1&&!a.closed&&!!b!.startedAt&&(agentGoalContinuationFailures(before)?.length??0)<2&&old.receipts.length<19&&!old.receipts.slice(14).some(v=>['intent','received','unknown','unsubmitted'].includes(v.status))&&!(old.toolReceipts??[]).slice(4).some(v=>['intent','unknown'].includes(v.status)),'窗口已用尽或失败封口，不能再提交');need(next.receipts[next.receipts.length-1].status==='intent','新增调用须先保存意图');}
 for(const previous of (old.toolReceipts??[]).slice(4)){const t=next.toolReceipts?.find(v=>v.id===previous.id);need(t,'窗口工具不可删除');const{status:_a,result:_ar,...av}=previous,{status:_b,result:_br,...bv}=t;need(same(av,bv),'窗口工具原意图字段不可改写');}
 if((next.toolReceipts?.length??0)>(old.toolReceipts?.length??0)){need(next.toolReceipts!.length===old.toolReceipts!.length+1,'工具须逐笔提交');const tool=next.toolReceipts![next.toolReceipts!.length-1];need(tool.status==='intent'&&!tool.result,'新工具只能先保存intent');assertAgentGoalContinuationDecision(before,{action:'tool',tool:tool.tool,args:tool.args});}
 need((after.elapsedMs??0)>=(before.elapsedMs??0),'原总时限不得退还');validateAgentGoalContinuationWindow(after);
}
