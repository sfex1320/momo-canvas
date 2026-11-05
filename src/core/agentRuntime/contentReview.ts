import {trackRunCommand} from '../runControl';
import { withAgentTextModelSelection } from "./modelRouting";
import {assertAgentLocalExecutionScopeLive} from './localExecutionScope';
import {agentFieldLengthRequirements,agentFieldLengthChecks} from '../fieldLength';
import { agentDesignProfessionalReferencesForTask, AGENT_DESIGN_SKILL_PRIORITY } from "./designSkillContracts";
import { agentDesignReviewSource, withAgentDesignReviewSource } from "./designReviewScope";
import { validateOriginalPosterSpec } from "../poster/originalPosterSchema";
import { agentDesignContractForTask } from "./designContract";
import type { AgentRuntimeRun, AgentRuntimeTask, AgentTextRequest } from "../types";
import type { AgentStepResult } from "./scheduler";
import { agentTextRuleChecks, agentTextReviewRequest, agentTextReviewSchema, assertAgentTextReviewConsistency, parseAgentTextReview, renderAgentTextCandidate, agentBibleReviewSource, withAgentBibleReviewSource, agentGenericTextMechanicalEvidence, withAgentGenericTextMechanicalReview, agentGenericTextReviewSchema, assertAgentGenericTextReviewResponsibility, type AgentFieldRepairReview } from "./content";
import { exactAgentModel, safeAgentText, agentFingerprint } from "./models";
import { agentTaskNode, agentTaskOutputFingerprint, agentTaskSignature } from "./bridge";
import { getAgentRun } from "./store";
import { chatStream } from "../services/llm";
import { ollamaCompletionDiagnostic } from "../services/ollama";
import { parseJsonLoose } from "../utils";
import { agentTextSourceFromLedger } from "./textRepairSources";
import { assertAgentScriptNarrativeReviewIntent } from './scriptNarrativeReviewResume';
import { agentScriptNarrativeMechanicalChecks, agentScriptNarrativeReviewSchema } from './scriptNarrativeReview';
import { collectUpstream } from '../runner';
import { agentTextReviewContext, withAgentTextReviewContext, type AgentTextReviewContext } from './textReviewContext';
import { agentExplanationReviewScope, withAgentExplanationReviewScope, agentExplanationReviewSchema, parseAgentExplanationReview, type AgentExplanationReviewScope } from './explanationReviewScope';

/** 审核当前候选，沿同一冻结模型服务；提交必须由调度器先持久化并占预算。 */
export async function reviewAgentText(run: AgentRuntimeRun, task: AgentRuntimeTask, result: AgentStepResult, beforeReview: (request?: AgentTextRequest) => Promise<void>, signal: AbortSignal, narrativeIntentId?: string): Promise<AgentStepResult> {
  return trackRunCommand('正文审核',{nodeId:task.nodeId,boardId:run.boardId},async()=>{
  if (task.kind !== "llmText" || !task.textContract || !run.contentPolicy || result.status !== "done") return result;
  // 调度launch持有提交前的task引用；审核须读取刚持久化的新候选/patch原包。
  const latest = getAgentRun(run.id), owned = latest.tasks.find(t => t.id === task.id);
  if (latest.revision !== run.revision || latest.boardId !== run.boardId || owned?.nodeId !== task.nodeId || owned.kind !== task.kind || !owned.textContract || owned.textContract.kind !== task.textContract.kind) throw Error("正文审核启动时任务作用域或版本已变化");
  run = latest;task = owned;
  if (!run.contentPolicy || !task.textContract) throw Error("最新正文任务缺少原始约束或交付合同");
  const revision = run.revision, nodeId = task.nodeId, contractKind = task.textContract.kind;
  const text = result.outputs[0] ?? "", signature = agentTaskSignature(run, task), output = agentTaskOutputFingerprint(run, task);
  let reviewContext:AgentTextReviewContext|undefined;
  let explanationScope:AgentExplanationReviewScope|undefined;
  let genericSourceFingerprint:string|undefined;
  const genericSource=(r:AgentRuntimeRun,t:AgentRuntimeTask)=>{const a=t.attempts[t.attempts.length-1];return agentFingerprint({request:a?.request,raw:a?.modelResponseText,body:a?.textOutput,policy:r.contentPolicy,contract:t.textContract});};
  const assertCurrent = () => {
    signal.throwIfAborted();
    const current = getAgentRun(run.id), owned = current.tasks.find(t => t.id === task.id);
    assertAgentLocalExecutionScopeLive(current);
    if (current.revision !== revision || owned?.nodeId !== nodeId || owned.textContract?.kind !== contractKind || agentTaskSignature(current, owned) !== signature || agentTaskOutputFingerprint(current, owned) !== output || String(agentTaskNode(current, owned).data.result ?? "").trim() !== text) throw Error("正文审核期间归属、输入或候选版本变化；不能采用旧审核");
    if(narrativeIntentId)assertAgentScriptNarrativeReviewIntent(current,owned,narrativeIntentId);
    if(reviewContext){const context=agentTextReviewContext(current,owned,reviewContext.upstreamSourceProvenance.attemptId,text,signature,output,()=>collectUpstream(owned.nodeId).texts);if(!context||context.sourceFingerprint!==reviewContext.sourceFingerprint)throw Error('文字审核的原生成冻结语境已变化，未采用旧审核');}
    if(explanationScope){const scope=agentExplanationReviewScope(current,owned,reviewContext,text);if(!scope||scope.sourceFingerprint!==explanationScope.sourceFingerprint)throw Error('说明审核的适用约束或上游归属变化，保留结果待核对');}
    if(genericSourceFingerprint&&genericSource(current,owned)!==genericSourceFingerprint)throw Error('新通用正文审核的原请求/raw/正文/事实或合同变化，保留回包不采用');
  };
  assertCurrent();
  const saved = task.attempts[task.attempts.length - 1], lastReview = saved?.contentReviews?.[saved.contentReviews.length - 1];
  const designContract = agentDesignContractForTask(run, task);
  const repairParent=saved?.request?.repairBase?task.attempts.find(a=>a.id===saved.request!.repairBase!.sourceAttemptId):undefined;
  if(repairParent&&(repairParent.request?.genericTextProtocol!==undefined||saved?.request?.genericTextProtocol!==undefined)&&repairParent.request?.genericTextProtocol!==saved?.request?.genericTextProtocol)throw Error('通用正文字段返工未继承真实来源呈现版本');
  reviewContext=agentTextReviewContext(run,task,saved?.id??'',text,signature,output,()=>collectUpstream(task.nodeId).texts);
  explanationScope=designContract?undefined:agentExplanationReviewScope(run,task,reviewContext,text);
  const genericReview=saved?.request?.genericTextProtocol===1&&task.textContract.kind==='text'&&!designContract&&!explanationScope;
  if(saved?.request?.genericTextProtocol===1){if(agentTextSourceFromLedger(run,task,saved).body!==text)throw Error('新通用正文缺少可重建的同源原请求/raw');genericSourceFingerprint=genericSource(run,task);}
  const genericEvidence=genericReview?agentGenericTextMechanicalEvidence(run.contentPolicy,task.textContract,text):undefined;
  const designSource = agentDesignReviewSource(run, task.id, saved?.id ?? "", text, { parseJsonLoose, renderCandidate: renderAgentTextCandidate });
  const bibleSource = agentBibleReviewSource(run, task.id, saved?.id ?? "", text);
  const narrative=narrativeIntentId?assertAgentScriptNarrativeReviewIntent(run,task,narrativeIntentId):undefined;
  const checks = [...(result.quality ?? []), ...agentTextRuleChecks(run.contentPolicy, task.textContract, text),...(genericEvidence?.checks??[]),...(narrative?agentScriptNarrativeMechanicalChecks(run,task):[])];
  if (designSource) {
    try {
      const spec = validateOriginalPosterSpec(designSource.schemaVersion === 2 ? designSource.modelContent : JSON.parse(designSource.modelContent), run.designBinding!.contract);
      if (!spec.variants.every(v => v.elements.every(e => e.type !== "text" || run.designBinding!.fonts.some(f => f.postScriptName === e.fontPostScriptName)))) throw Error("模型引用了未冻结字体");
    }
    catch (e) { checks.push({ rule: "design-layout-contract", passed: false, evidence: safeAgentText(String(e), 1200) }); }
  }
  if (checks.some(q => !q.passed && q.severity !== "warning")) return { ...result, quality: checks, contentRejected: true, error: "正文规则检查未通过，候选已保留" };
  const retryAfterEmptyResponse = !!(task.contentReviewPending && saved?.textOutput === text && lastReview?.status === "unknown" && !lastReview.responseText);
  let fieldRepair: AgentFieldRepairReview | undefined;
  if (saved?.request?.repairBase?.structureVersion === 2) {
    const repair = saved.request.repairBase, source = task.attempts.find(a => a.id === repair.sourceAttemptId);
    const artifactInstruction = repair.sourceRequest ? agentTextSourceFromLedger(run, task, saved).artifactInstruction : source?.request ? JSON.parse(source.request.user).currentContract : undefined;
    const patch = parseJsonLoose<{ replacements: Record<string, string> }>(saved.modelResponseText ?? "");
    if (!source || typeof artifactInstruction !== "string" || !repair.instruction || !patch || renderAgentTextCandidate(saved.request, patch) !== text) throw Error("字段审核缺少同任务可重建的原合同/本次修正值");
    fieldRepair = { sourceAttemptId: source.id, sourceSignature: source.signature, artifactInstruction, fieldInstruction: repair.instruction, fields: structuredClone(patch.replacements) };
    checks.push(...agentFieldLengthChecks(agentFieldLengthRequirements(repair.instruction,repair.editableFields),fieldRepair.fields));
    if(checks.some(q=>!q.passed&&q.severity!=='warning'))return {...result,quality:checks,contentRejected:true,error:'单字段硬性字数未通过，候选保留；未提交无效语义复核'};
  }
  let request: AgentTextRequest;
  if(narrative)request=narrative.newRequest;
  else {
  request = agentTextReviewRequest(run.contentPolicy, task.textContract, text, retryAfterEmptyResponse, fieldRepair);
  // 审核只保存最终判定；避免把已自我推翻的猜测写成仍然失败的违规项。
  request.enableThinking = false;
  request.system += "\n只返回最终、内部一致的审核JSON。每项passed与evidence须表达同一个结论；若最终没有找到违例，该项必须passed=true，不得保留已推翻的失败猜测。证据仅引用实际候选及原始约束，不输出推理、自我纠正过程或潜在问题清单。不得借此降低原硬性约束，音效定义仍严格按原需求，不扩展为对白、配音或背景音乐。";
  if (designContract) {
    request.user = JSON.stringify({ ...JSON.parse(request.user), designContract, scope: { runId: run.id, boardId: run.boardId, taskId: task.id, nodeId: task.nodeId, revision: run.revision } }); request.contractSnapshot = structuredClone(task.textContract);
    if (designContract.layoutProtocol === 2) request.designLayoutProtocol = 2;
    const designReferences = agentDesignProfessionalReferencesForTask(run, task);
    if (designReferences !== undefined) { request.user = JSON.stringify({ ...JSON.parse(request.user), professionalDesignSkillReferences: designReferences }); request.system += AGENT_DESIGN_SKILL_PRIORITY; }
    request.enableThinking = false; request.ollamaNumPredict = 4096; request.ollamaHeaderTimeoutMs = 180000;
    request.system += "\n本项只审核真实设计布局JSON候选：逐字文案、真实引用、字体、尺寸与布局规则。实际PNG落盘属于后续CPU步骤，不因尚无PNG文件误拒布局，也不将本次通过当成像素或视觉质量通过。";
  }
  request = withAgentDesignReviewSource(request, designSource);
  request = withAgentBibleReviewSource(request, bibleSource);
  request = withAgentTextModelSelection(request, run, task);
  request = withAgentTextReviewContext(request,reviewContext);
  request = withAgentExplanationReviewScope(request,explanationScope);
  if(genericReview)request=withAgentGenericTextMechanicalReview(request,genericEvidence);
  }
  const card = exactAgentModel("chat", task.data.modelId as string);
  const scopedUser = narrative ? request.user : JSON.stringify({ ...JSON.parse(request.user), scope: { runId: run.id, boardId: run.boardId, taskId: task.id, nodeId: task.nodeId, revision: run.revision } });
  if (scopedUser.length > 48000) throw Error("正文审核上下文超过48000字，未截断硬性要求；保留待审");
  const safeRequest = { ...request, user: safeAgentText(scopedUser, 48000), system: safeAgentText(request.system, 16000) };
  await beforeReview(safeRequest);assertCurrent();
  const response = await chatStream(card, [{ role: "user", text: safeRequest.user }], { system: safeRequest.system, signal, enableThinking: safeRequest.enableThinking, ollamaNumPredict: safeRequest.ollamaNumPredict, ollamaHeaderTimeoutMs: safeRequest.ollamaHeaderTimeoutMs, jsonSchema: (card.protocol === "ollama" || card.protocol === "codex") ? narrative?agentScriptNarrativeReviewSchema(text,run):genericReview?agentGenericTextReviewSchema(text,run.contentPolicy,genericEvidence):explanationScope?agentExplanationReviewSchema(explanationScope,text):agentTextReviewSchema(text, run.contentPolicy) : undefined }).catch((error: unknown) => {
    const empty = error as { completion?: unknown; modelResponseText?: unknown } | null;
    if (empty?.completion && typeof empty.modelResponseText === "string") throw Object.assign(Error(safeAgentText(String(error), 1000)), { contentReviewResponse: safeAgentText(empty.modelResponseText, 16000) });
    throw error;
  });
  const responseText = safeAgentText(response.text, 16000);
  let semantic;
  try {
    assertCurrent();
    if (response.completion && (!response.completion.complete || response.completion.doneReason === "length" || response.completion.invalidFields?.length)) throw Error("正文审核缺少完整有效Ollama结束凭证，不能放行");
    const value = parseJsonLoose(responseText);if(!explanationScope)assertAgentTextReviewConsistency(value);
    if(genericReview)assertAgentGenericTextReviewResponsibility(value,genericEvidence);
    if(narrative&&Array.isArray((value as {violations?:unknown})?.violations)&&((value as {violations:Array<{rule?:unknown}>}).violations.some(v=>!['explicit-facts','completeness'].includes(String(v?.rule)))))throw Error('剧情复审返回授权范围外规则，完整回包保留待核对，不过滤为通过');
    semantic = (explanationScope?parseAgentExplanationReview(value,text,explanationScope):parseAgentTextReview(value, text, run.contentPolicy)).map(q => ({ ...q, evidence: safeAgentText(q.evidence, 1200) }));
  }
  catch (e) { throw Object.assign(Error(safeAgentText(String(e) + ollamaCompletionDiagnostic(response.completion), 1000)), { contentReviewResponse: responseText }); }
  const rejected = semantic.some(q => !q.passed);
  return { ...result, quality: [...checks, ...semantic], contentRejected: rejected, contentReviewResponse: responseText, ...(rejected ? { error: "正文语义硬约束未通过，候选已保留" } : { error: undefined }) };

  });
}
