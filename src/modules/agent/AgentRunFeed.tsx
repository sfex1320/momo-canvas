import { useEffect, useMemo, useRef, useState } from "react";
import { useReactFlow } from "@xyflow/react";
import type { AgentRuntimeRun } from "../../core/types";
import { useBoard } from "../../core/stores/boardStore";
import {useBoardContentNodes} from '../../core/stores/boardSelectors';
import { useAgent } from "../../core/stores/agentStore";
import { loadAgentRuns, getAgentRun, useAgentRuns } from "../../core/agentRuntime/store";
import { useAgentRunArchives } from "../../core/agentRuntime/boardLedger";
import { allowAgentUnknownCost, answerAgentGoal, stopAgentRun, retryAgentGoalPlanning } from "../../core/agentRuntime/runtime";
import { agentPlanningRetrySource, agentPlanningRetryBudgetReason } from "../../core/agentRuntime/planningPolicy";
import { materializeAgentCanvasRun, executeAgentCanvasRun } from "../../core/agentRuntime/canvasBridge";
import { hasPendingAgentAssetReplacement } from "../../core/agentRuntime/assetReplacement";
import { hasPendingAgentInputRebind } from "../../core/agentRuntime/inputRebind";
import { hasPendingAgentSeedUpdate } from "../../core/agentRuntime/seedUpdate";
import { hasPendingAgentImageSizeUpdate } from "../../core/agentRuntime/imageSizeUpdate";
import { hasPendingAgentVideoDurationUpdate } from "../../core/agentRuntime/videoDurationUpdate";
import { hasPendingAgentGroupInput } from "../../core/agentRuntime/groupInputs";
import { safeAgentText } from "../../core/agentRuntime/models";
import { agentDesignDeliveryPending } from "../../core/agentRuntime/designVariantRework";
import { IcLoading } from "../../ui/icons";
import { answerAgentPersistentGoal, continueAgentGoalSupervision, resumeAgentPersistentGoal } from "../../core/agentRuntime/goalSupervisorHost";
import { agentGoalHasPendingReceipt, agentKnownGoalResumeBlockReason } from "../../core/agentRuntime/goalResume";
import { isAgentTaskDisposed } from "../../core/agentRuntime/taskDisposition";
import { deriveAgentRunPresentation, selectAgentRunResultNodes, type AgentRunResultView } from "./agentRunPresentation";
import { AgentCodexRecoveryControls } from "./AgentCodexRecoveryControls";
import { AgentRunPlan } from "./AgentRunPlan";
import { AgentRunMedia } from "./AgentRunMedia";
import { agentPlainText, agentRunUserStatus, agentStopMessage } from "../../core/agentRuntime/agentUserStatus";
import "./autonomous.css";

const REQUIREMENT_KIND: Record<string, string> = { goal: "完整目标", text: "正文", image: "图片", video: "视频", audio: "音频", assets: "资产", layout: "排版", delivery: "交付" };
const STATUS: Record<string, string> = { planning: "正在规划", waiting_approval: "等待确认", ready: "准备就绪", running: "执行中", paused: "已暂停", succeeded: "执行已完成", failed: "执行失败", canceled: "已取消", needs_review: "需要核对", pending: "等待依赖", blocked: "受阻" };

/** 仅作展示与显式继续前核对；最终授权、预算及所有事务仍由原 Runtime 检查。 */
export function agentRunFeedBlockReason(run: AgentRuntimeRun): string {
  if (run.applying && !run.applied) return "上次画布写入尚待核对，暂不重复创建或执行。";
  if (hasPendingAgentGroupInput(run)) return "组输入变更尚待核对，请在当前对话中核对原记录；不会自动恢复或重新提交。";
  if (hasPendingAgentAssetReplacement(run) || hasPendingAgentInputRebind(run) || hasPendingAgentSeedUpdate(run) || hasPendingAgentImageSizeUpdate(run) || hasPendingAgentVideoDurationUpdate(run)) return "有尚未完成或已隔离的变更，请先核对原记录；不会自动恢复或重新提交。";
  if (!agentPlanningRetrySource(run) && agentGoalHasPendingReceipt(run) || run.tasks.some(t => t.contentReviewPending)) return "有调用结果尚未确认，已保留原任务；不会重新提交。";
  return "";
}

function boardBlock(run: AgentRuntimeRun): string {
  const board = useBoard.getState();
  if (board.activeId === run.boardId && board.nodes.some(n => n.data.status === "running")) return "当前画布仍有节点执行中，请等待结束后再继续。";
  for (const peer of useAgentRuns.getState().runs.filter(r => r.boardId === run.boardId)) {
    if (["planning", "running"].includes(peer.status) || peer.activeSince || peer.tasks.some(t => t.status === "running")) return "当前画布仍有任务执行中，请等待结束后再继续。";
    const reason = agentRunFeedBlockReason(peer);
    if (reason) return peer.id === run.id ? reason : `当前画布的其他任务尚待核对。${reason}`;
  }
  return "";
}

/** 只识别原调度器明确产生的费用待批，不把其他审批变成费用授权。 */
function costDecisionPending(run: AgentRuntimeRun): boolean {
  return run.applied && run.status === "waiting_approval" && run.tasks.some(t => t.status === "waiting_approval" && t.error === "费用未知，需明确允许并限制调用数");
}

export function agentRunFeedNeedsCostConsent(run: AgentRuntimeRun): boolean {
  return costDecisionPending(run) && !run.applying && !run.activeSince && !run.limits.allowUnknownCost && !run.tasks.some(t => t.status === "running") && !agentRunFeedBlockReason(run);
}

/** 只批准原任务的未知费用；执行仍须另一次显式继续，原额度上限不变。 */
export async function authorizeAgentRunFeedUnknownCost(run: AgentRuntimeRun, beforeMutation?: () => void) {
  const current = () => {
    const latest = getAgentRun(run.id);
    if (useBoard.getState().activeId !== run.boardId || latest.boardId !== run.boardId || latest.revision !== run.revision) throw Error("任务或画布已变化，未修改费用授权。");
    if (!useAgentRuns.getState().loaded || useAgentRuns.getState().error) throw Error("原任务记录尚未就绪，未修改费用授权。");
    const reason = boardBlock(latest);
    if (reason) throw Error(reason);
    if (!agentRunFeedNeedsCostConsent(latest)) throw Error("当前任务不是可授权的费用待批状态。");
    beforeMutation?.();
  };
  current();
  await allowAgentUnknownCost(run.id, true, { expectedBoardId: run.boardId, expectedRevision: run.revision, beforeMutation: current });
}

function RunMessage({ run, unavailable }: { run: AgentRuntimeRun; unavailable: boolean }) {
  const [busy, setBusy] = useState(false), [stopping, setStopping] = useState(false), [error, setError] = useState("");
  const mounted = useRef(true), acting = useRef(false), stopPending = useRef(false);
  const deliveryController = useRef<AbortController | undefined>(undefined);
  const { fitView } = useReactFlow();
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const working = run.status === "planning" || run.status === "running" || run.goalSupervisor?.phase === "supervising" || run.goalSupervisor?.phase === "executing";
  const expectedRevision = run.revision;
  const costConsent = agentRunFeedNeedsCostConsent(run);
  const conversationId = useAgent(s => s.conversationId);
  const knownStopReason = run.goalSupervisor?.phase === "stopped" ? agentKnownGoalResumeBlockReason(run, { boardId: useBoard.getState().activeId, conversationId }) : "";
  const resumable = run.goalSupervisor?.phase === "stopped" ? !knownStopReason : ["paused", "ready"].includes(run.status) || run.mode !== "autonomous" && run.status === "waiting_approval" || costDecisionPending(run) && run.limits.allowUnknownCost;
  const designPending = agentDesignDeliveryPending(run);
  const assistantRunning = useAgent(s => s.running);
  const blocked = boardBlock(run) || knownStopReason;
  const planningRetry = agentPlanningRetrySource(run), planningRetryBudget = planningRetry ? agentPlanningRetryBudgetReason(run) : '';
  const questions = run.goalSupervisor?.phase === "waiting_user" && run.goalSupervisor.question && !run.goalSupervisor.question.answer ? [run.goalSupervisor.question] : !run.applied ? run.questions.filter(q => !q.answer).slice(0, 1) : [];
  const boardNodes = useBoardContentNodes(useBoard), activeBoardId = useBoard(s => s.activeId);
  const presentation = useMemo(() => deriveAgentRunPresentation(run, { boardId: activeBoardId, nodes: boardNodes }), [run, activeBoardId, boardNodes]);
  const oldVersions = presentation.oldVersions ?? [];
  const current = () => {
    const latest = getAgentRun(run.id);
    if (!mounted.current || useBoard.getState().activeId !== run.boardId || latest.boardId !== run.boardId || latest.revision !== expectedRevision) throw Error("任务或画布已变化，请查看当前进度后继续。");
    if (!useAgentRuns.getState().loaded || useAgentRuns.getState().error) throw Error("任务记录尚未加载完成，请稍后再试。");
    const reason = boardBlock(latest);
    if (reason) throw Error(reason);
    return latest;
  };
  const act = async (fn: () => Promise<unknown>) => {
    if (acting.current) return;
    acting.current = true; setBusy(true); setError("");
    try { await fn(); }
    catch (e) { if (mounted.current) setError(safeAgentText(String(e), 1000)); }
    finally { acting.current = false; if (mounted.current) setBusy(false); }
  };
  const stop = async () => {
    if (stopPending.current) return;
    stopPending.current = true; setStopping(true); setError("");
    try { await stopAgentRun(run.id); }
    catch (e) { if (mounted.current) setError(safeAgentText(String(e), 1000)); }
    finally { stopPending.current = false; if (mounted.current) setStopping(false); }
  };
  const proceed = () => act(async () => {
    let latest = current();
    if (latest.goalSupervisor?.phase === "stopped") { await resumeAgentPersistentGoal(latest.id); return; }
    if (latest.goalSupervisor?.phase === "ready" && latest.tasks.filter(t => !isAgentTaskDisposed(latest, t.id)).every(t => t.status === "succeeded")) { await continueAgentGoalSupervision(latest.id); return; }
    if (agentDesignDeliveryPending(latest)) {
      const controller = new AbortController(); deliveryController.current = controller;
      const boardId = latest.boardId, conversationId = useAgent.getState().conversationId;
      // 自身发布会使卡片从活动列表移入历史；组件卸载不是取消任务。
      const contextChanged = () => { if (useBoard.getState().activeId !== boardId || useAgent.getState().conversationId !== conversationId) controller.abort(); };
      const offBoard = useBoard.subscribe(contextChanged), offAgent = useAgent.subscribe(contextChanged);
      try { const { renderAgentDesignDeliveries } = await import("../../core/agentRuntime/designDelivery"); current(); await renderAgentDesignDeliveries(latest.id, { signal: controller.signal }); }
      finally { offBoard(); offAgent(); if (deliveryController.current === controller) deliveryController.current = undefined; }
      return;
    }
    if (!["ready", "paused", "waiting_approval"].includes(latest.status) || !latest.tasks.length || latest.questions.some(q => !q.answer)) throw Error("当前任务尚不满足继续条件。");
    if (!latest.applied) { await materializeAgentCanvasRun(latest.id, latest.revision); latest = current(); }
    if (!latest.applied || latest.applying || !["ready", "paused", "waiting_approval"].includes(latest.status)) throw Error("画布状态已变化，未启动任务。");
    await executeAgentCanvasRun(latest.id, latest.revision);
  });
  const locate = (nodeId: string) => {
    const b = useBoard.getState();
    if (b.activeId !== run.boardId || !b.nodes.some(n => n.id === nodeId)) return;
    b.onNodesChange(b.nodes.map(n => ({ type: "select", id: n.id, selected: n.id === nodeId })));
    void fitView({ nodes: [{ id: nodeId }], padding: .4, maxZoom: 1, duration: 180 });
  };
  const locateResults = (nodeId?: string) => {
    const b = useBoard.getState();
    if (b.activeId !== run.boardId) return;
    const latest = deriveAgentRunPresentation(run, { boardId: b.activeId, nodes: b.nodes });
    const ids = selectAgentRunResultNodes(latest, { boardId: b.activeId, nodes: b.nodes }, nodeId);
    if (!ids.length) return;
    b.onNodesChange(b.nodes.map(n => ({ type: "select", id: n.id, selected: ids.includes(n.id) })));
    void fitView({ nodes: ids.map(id => ({ id })), padding: .3, maxZoom: 1, duration: 180 });
  };
  const userStatus = agentRunUserStatus(run, presentation, { working, blocked, question: questions.length > 0, costConsent, designPending });
  const resultCard = (result: AgentRunResultView, old = false) => <div className={`ag-run-result${result.previewSrc ? ' ag-run-result-media' : ' ag-run-result-text'}${old ? ' ag-run-result-old' : ''}`} key={result.id}>
    <div className="ag-run-result-heading"><b title={result.goal ?? result.title}>{agentPlainText(result.title)}</b><button className="btn sm" disabled={!result.available} title={agentPlainText(result.locationNote)} aria-label={`定位成果：${result.title}`} onClick={() => locateResults(result.nodeId)}>定位</button></div>
    {result.versionNote ? <small className="ag-run-version-note">{result.versionNote}</small> : null}
    {old ? <small>{result.review}</small> : null}
    {result.previewSrc ? <AgentRunMedia result={result} locate={() => locateResults(result.nodeId)} /> : null}
    {result.text !== undefined ? <details className="ag-run-reading" open={!old}><summary>阅读全文</summary><pre>{result.text}</pre></details> : null}
    {!result.available ? <small>{agentPlainText(result.locationNote)}</small> : null}
  </div>;
  return <article className="ag-run-message" aria-label={`任务进度：${run.goal}`} data-agent-run-id={run.id}>
    <div className="ag-run-heading"><b title={run.goal}>{run.goal}</b><span className={`ag-run-status ${userStatus.tone}`} role="status"><span aria-hidden="true">{working ? <IcLoading size={13} /> : userStatus.tone === 'done' ? '✓' : userStatus.tone === 'paused' ? 'Ⅱ' : '!'}</span>{userStatus.label}</span></div>
    <AgentRunPlan rows={presentation.plan} completed={userStatus.label === '已完成'} locate={locate} />
    {presentation.results.length ? <section className="ag-run-results" aria-label="成果与全文">
      <div className="ag-run-result-heading"><b>成果</b><button className="btn sm" disabled={!presentation.results.some(r => r.available && r.overview !== false)} onClick={() => locateResults()}>查看成果</button></div>
      {presentation.results.map(result => resultCard(result))}
    </section> : null}
    <p className={`ag-run-user-status ${userStatus.tone}`} role="status">{userStatus.message}</p>
    {error ? <p className="ag-run-notice" role="alert">{agentStopMessage(error)}</p> : null}
    {!working && blocked ? <p className="ag-run-notice" role="status">{agentStopMessage(blocked)}</p> : null}
    {questions.length ? <div className="ag-run-questions" aria-label="需要你决定">
      {questions.map(q => <div key={q.id}><p>{q.text}</p><div className="ag-run-actions">{q.options.map(option => <button key={option} className="btn sm" disabled={busy || working || unavailable || !!blocked} onClick={() => void act(async () => { current(); if (run.goalSupervisor?.phase === "waiting_user") await answerAgentPersistentGoal(run.id, q.id, option); else await answerAgentGoal(run.id, { [q.id]: option }, { partial: true, expectedBoardId: run.boardId }); })}>{option}</button>)}</div></div>)}
      <small>可在主对话中回答</small>
    </div> : null}
    {costConsent && !blocked ? <div className="ag-run-questions" aria-label="本任务费用授权">
      <p>此任务的模型费用暂无法估算。授权后仍保留原调用次数和已知费用上限；需再点「继续任务」才执行。</p>
      <button className="btn sm primary" disabled={busy || working || unavailable} onClick={() => void act(() => authorizeAgentRunFeedUnknownCost(run, () => { current(); }))}>允许本任务使用未知费用模型</button>
    </div> : null}
    <div className="ag-run-actions">
      {planningRetry ? <button className="btn sm primary" disabled={busy || assistantRunning || unavailable || !!blocked || !!planningRetryBudget} title={planningRetryBudget || undefined} onClick={() => void act(async () => { current(); await retryAgentGoalPlanning(run.id, { expectedRevision }); })}>{busy ? "正在规划…" : "重新规划"}</button> : null}
      {!questions.length && !costConsent && run.tasks.length > 0 && (resumable || designPending) ? <button className="btn sm primary" disabled={busy || assistantRunning || unavailable || !!blocked} onClick={() => void proceed()}>{busy ? "正在处理…" : designPending ? "继续交付" : "继续任务"}</button> : null}
      {busy && designPending ? <button className="btn sm" onClick={() => deliveryController.current?.abort()}>停止交付</button> : null}
      {working ? <button className="btn sm" disabled={stopping} onClick={() => void stop()}>停止任务</button> : null}
    </div>
    <details className="ag-run-details"><summary>详细记录</summary>
      <div className="ag-run-detail-body">
        {run.events.filter(event => event.type === 'user-limits').map(event => <p key={event.id}>{event.message}</p>)}
        {run.events.some(event => event.type === 'user-limits') ? <p className="gp-hint">请求次数从任务规划开始计算，包含执行与正文审核；建任务前理解需求、读取设计来源的对话不计入。</p> : null}
        {run.tasks.filter(task => task.status !== 'succeeded').map(task => <AgentCodexRecoveryControls key={task.id} run={run} task={task} busy={busy} act={act} />)}
        {run.summary ? <p>{run.summary}</p> : null}
        <p>执行状态：{STATUS[run.status]}</p>
        {planningRetryBudget ? <p>{planningRetryBudget}</p> : null}
        {run.planningReceipts?.filter(r => r.interruption).map(r => <p key={r.id}>{r.error}</p>)}
        {run.tasks.length ? <div className="ag-run-progress"><progress value={presentation.stats.activeDone} max={Math.max(1, presentation.stats.active)} aria-label="活动执行项进度，不代表目标交付" /><small>活动执行 {presentation.stats.activeDone}/{presentation.stats.active} · 封存 {presentation.stats.disposed}</small></div> : null}
        {run.goalSupervisor ? <p>目标交付：{presentation.delivered ? "目标已交付" : "尚未完成"}，已执行{run.goalSupervisor.round}/{run.goalSupervisor.maxRounds}轮总控</p> : null}
        {presentation.layoutStatus ? <p>{presentation.layoutStatus}</p> : null}
        {presentation.results.some(result => result.kind === "section") ? <p className="gp-hint ag-run-layout-hint">排版完成后会自动对准分区；期间调整视图或切换画布时保留当前位置。</p> : null}
        {presentation.manifestNote || presentation.dispositionIssue ? <p>{presentation.manifestNote || presentation.dispositionIssue}</p> : null}
        {presentation.requirements.length ? <details className="ag-run-requirements"><summary>交付要求（{presentation.requirements.length}）</summary>
          <p>{presentation.snapshot.note}{presentation.snapshot.state === "valid" ? `；共享候选 ${presentation.snapshot.candidateCount} 个，候选不等于通过` : ""}</p>
          <ol>{presentation.requirements.map(row => <li key={row.id}><div><b>{row.title}</b><code>{row.id}</code></div><small>{Object.prototype.hasOwnProperty.call(REQUIREMENT_KIND, row.kind) ? REQUIREMENT_KIND[row.kind] : "要求"} · {row.scope === "board" ? "整画布" : row.scope === "task" ? "任务范围" : "原要求未指定范围"}{row.minCount !== undefined ? ` · 至少 ${row.minCount} 项` : ""}</small><p>{row.delivered ? "最终交付已核对" : "尚未通过最终交付"}{row.candidateCount !== undefined ? `；上次候选 ${row.candidateCount} 个（内容判断未重验）` : ""}{row.adopted && !row.delivered ? "；已有覆盖记录，仍待最终验收" : ""}</p></li>)}</ol>
        </details> : null}
        {presentation.results.map(result => <p key={result.id}>{result.title}：{result.review}{result.dimensions ? ` · ${result.dimensions}` : ''}；{result.locationNote}</p>)}
        {oldVersions.length ? <details className="ag-run-old-versions"><summary>旧版本（{oldVersions.length}）</summary><small>仅按已完成的替换记录和已采用 note 的明确作废标记归档；定位原任务节点时可能显示新版。</small><div>{oldVersions.map(result => resultCard(result, true))}</div></details> : null}
        {run.goalSupervisor?.stopReason ? <p>原始停止原因：{run.goalSupervisor.stopReason}</p> : null}
        {presentation.lastIssue ? <p>最近未通过原因：{presentation.lastIssue}</p> : null}
        {error || run.error ? <p role="alert">{error || run.error}</p> : null}
        {blocked ? <p>{blocked}</p> : null}
        <details className="ag-run-log"><summary>任务记录{run.tasks.length ? `（${run.tasks.length}）` : ""}</summary>
          <ol>{run.tasks.map(t => <li key={t.id}><button className="ag-run-locate" onClick={() => locate(t.nodeId)} title="定位到画布">{t.goal}</button><span>{STATUS[t.status] ?? t.status}</span>{t.error ? <p>{t.error}</p> : null}</li>)}</ol>
          {run.events.map(e => <p key={e.id}><time>{new Date(e.at).toLocaleTimeString()}</time> {e.message}</p>)}
        </details>
      </div>
    </details>
  </article>;
}

/** 关联消息只展示该run；底部历史排除已关联项，避免同一任务出现两次。 */
export function AgentRunFeed({ runId, excludeRunIds = [] }: { runId?: string; excludeRunIds?: readonly string[] }) {
  const runs = useAgentRuns(s => s.runs), loaded = useAgentRuns(s => s.loaded), storeError = useAgentRuns(s => s.error);
  const boardId = useBoard(s => s.activeId);
  const archivedRunBoards = useAgentRunArchives(s => s.runBoards);
  const [loadError, setLoadError] = useState("");
  useEffect(() => { let live = true; void loadAgentRuns().catch(e => { if (live) setLoadError(safeAgentText(String(e), 1000)); }); return () => { live = false; }; }, []);
  const visible = runs.filter(r => r.boardId === boardId && (runId ? r.id === runId : !excludeRunIds.includes(r.id)));
  if (runId && archivedRunBoards[runId] && !runs.some(r => r.id === runId)) return <section className="ag-run-feed" aria-label="创作任务进度"><p className="ag-run-log" role="status">该任务所在画布已关闭，恢复画布后可查看</p></section>;
  if (!visible.length && (runId || !(storeError || loadError))) return null;
  const active = runId ? visible : visible.filter(r => ["planning", "running"].includes(r.status) || agentDesignDeliveryPending(r) || costDecisionPending(r) || !r.applied && r.questions.some(q => !q.answer));
  const history = runId ? [] : visible.filter(r => !active.includes(r));
  const card = (run: AgentRuntimeRun) => <RunMessage key={`${run.id}:${run.revision}`} run={run} unavailable={!loaded || !!storeError || !!loadError} />;
  return <section className="ag-run-feed" aria-label="创作任务进度">
    {!runId && (storeError || loadError) ? <p className="ag-run-notice" role="alert">{storeError || loadError}</p> : null}
    {active.map(card)}
    {history.length ? <details className="ag-run-history"><summary>此前任务（{history.length}）</summary><div>{history.map(card)}</div></details> : null}
  </section>;
}
