import {IcEdit,IcFlow,IcInfo} from "../../ui/icons";
import {PopSelect} from "../../ui/PopSelect";
import {materializeAgentCanvasRun,executeAgentCanvasRun,reworkAgentCanvasTask} from "../../core/agentRuntime/canvasBridge";
import { useEffect, useRef, useState } from "react";
import { useReactFlow } from "@xyflow/react";
import type { AgentRunMode, AgentRuntimeRun, AgentRuntimeTask, AgentWorkflowTemplateId } from "../../core/types";
import { useBoard } from "../../core/stores/boardStore";
import { pushError } from "../../core/stores/uiStore";
import { DEFAULT_AGENT_LIMITS, AGENT_ROLES, affectedAgentTasks } from "../../core/agentRuntime/plan";
import { loadAgentRuns, useAgentRuns } from "../../core/agentRuntime/store";
import { allowAgentUnknownCost, answerAgentGoal, proposeAgentGoal, reconcileAgentCanvas, recoverAgentComfyTask, resolveAgentUnknown, stopAgentRun, previewAgentGroupInputs, applyAgentGroupInputs, inspectAgentGroupInputs, recoverAgentGroupInputs } from "../../core/agentRuntime/runtime";
import { agentLocalTextRoutingModels, agentModelRegistry, safeAgentText } from "../../core/agentRuntime/models";
import { AGENT_WORKFLOW_TEMPLATES, compileAgentWorkflowGoal } from "../../core/agentRuntime/workflowTemplates";
import { readCanvasContext } from "../../core/canvasTask/context";
import { useSkills } from "../../core/stores/skillStore";
import { useComfy } from "../../core/stores/comfyStore";
import { NumberInput } from "../../ui/NumberInput";
import { IcBrain, IcCheck, IcClose, IcLoading, IcSparkles } from "../../ui/icons";
import "./autonomous.css";
import { AgentDirectorControls } from "./AgentDirectorControls";
import { AgentInputControls } from "./AgentInputControls";
import {AgentAssetReplacementControls} from './AgentAssetReplacementControls';
import {AgentOutputConsumerStatus} from './AgentSharedOutputControls';
import {AgentStaticTextControls} from './AgentStaticTextControls';
import {AgentSeedControls} from './AgentSeedControls';
import {AgentImageSizeControls} from './AgentImageSizeControls';
import {AgentVideoDurationControls} from './AgentVideoDurationControls';
import {AgentRunCheckpoint} from './AgentRunCheckpoint';
import {AgentProjectCheckpointControls} from './AgentProjectCheckpointControls';
import {AgentGroupInputControls} from './AgentGroupInputControls';
import {AgentPlanningReceipts} from './AgentPlanningReceipts';
import { AgentCodexRecoveryControls } from './AgentCodexRecoveryControls';
import { AgentDesignControls } from "./AgentDesignControls";
import { agentCallCount, agentReservedCost, AGENT_TEXT_LABELS } from "../../core/agentRuntime/content";

import { useAssets } from "../../core/stores/assetStore";
import { useDirector } from "../../core/stores/directorStore";
import { previewAgentTaskReworkImpact, agentTaskReworkImpactCurrent } from "../../core/agentRuntime/incrementalPreview";
import { previewAgentStoryboardAdoption, adoptAgentStoryboardAdoption, agentStoryboardAdoptionCurrent, agentStoryboardAdoptionIssue } from "../../core/agentRuntime/directorBridge";
type StoryboardPreview = Awaited<ReturnType<typeof previewAgentStoryboardAdoption>>;
type ReworkImpact = Awaited<ReturnType<typeof previewAgentTaskReworkImpact>>;
function impactNotice(code: string) {
  if (code === "insufficient-call-budget") return "剩余调用不足以完成这次返工和审核，原预算保持不变。";
  if (code.includes("unresolved") || code.includes("pending-input")) return "有生成、审核或输入更新结果待核对，请先处理原记录。";
  if (code.includes("missing") || code.includes("deleted")) return "有当前使用的素材不可用或尚未完成文件核对。";
  if (code.includes("scoped-repair")) return "本稿已有字段保护，需要明确本次字段范围；此预览不会解除保护。";
  if (code === "manual-director-version") return "导演稿或采用已经手改，原稿和采用会保留，只标记待更新。";
  if (code === "already-stale-delivery") return "已有成片待更新，其历史会保留。";
  if (code === "professional-scope-needs-review") return "本项专业要求尚待审阅。";
  if (code === "design-binding-not-ready") return "设计输入尚未保存完成，请先核对原设计入口。";
  return "此变更超出当前影响预览的支持范围，请先核对原任务关系。";
}

const MODE_LABEL: Record<AgentRunMode, string> = { autonomous: "自主模式", confirm: "关键确认", manual: "手动协作" };
const STATUS: Record<string, string> = { planning: "正在规划", waiting_approval: "等待确认", ready: "可以执行", running: "执行中", paused: "已暂停", succeeded: "已完成工程检查", failed: "执行失败", canceled: "已取消", needs_review: "需要核对", pending: "等待依赖", blocked: "受阻" };

/** 明确导入已接受末稿；此入口只写原空导演项目，不触发生成。 */
export function AgentStoryboardControls({ run, task, busy }: { run: AgentRuntimeRun; task: AgentRuntimeTask; busy: boolean; act?: (fn: () => Promise<unknown>) => void }) {
  const [preview, setPreview] = useState<StoryboardPreview | null>(null), [pending, setPending] = useState(false), [message, setMessage] = useState("");
  const controller = useRef<AbortController | null>(null), selected = useRef<StoryboardPreview | null>(null);
  const activeId = useBoard(s => s.activeId), onBoard = activeId === run.boardId;
  useEffect(() => {
    controller.current?.abort(); controller.current = null; selected.current = null; setPreview(null); setPending(false); setMessage("");
    return () => { controller.current?.abort(); controller.current = null; selected.current = null; };
  }, [run.id, run.revision, task.id]);
  useEffect(() => {
    const changed = () => {
      if (useBoard.getState().activeId !== run.boardId || selected.current && !agentStoryboardAdoptionCurrent(selected.current)) {
        controller.current?.abort(Error("来源或原导演稿变化，请重新预览")); selected.current = null; setPreview(null);
      }
    };
    const off = [useBoard.subscribe(changed), useAssets.subscribe(changed), useDirector.subscribe(changed), useAgentRuns.subscribe(changed)];
    return () => off.forEach(unsubscribe => unsubscribe());
  }, [run.id, run.boardId, task.id]);
  const latest = task.attempts[task.attempts.length - 1];
  if (!run.directorBinding || task.kind !== "llmText" || task.textContract?.kind !== "storyboard") return null;
  const issue = agentStoryboardAdoptionIssue(run.directorBinding.projectId);
  if (task.status !== "succeeded" || latest?.status !== "done") return issue ? <small role="status">{issue}</small> : null;
  const working = busy || pending || !onBoard || ["running", "planning", "canceled"].includes(run.status);
  const inspect = async () => {
    if (working || controller.current) return;
    const ctl = new AbortController(); controller.current = ctl; selected.current = null; setPreview(null); setPending(true); setMessage("");
    try { const result = await previewAgentStoryboardAdoption(run.id, task.id, ctl.signal); ctl.signal.throwIfAborted(); selected.current = result; setPreview(result); }
    catch (error) { if (controller.current === ctl) setMessage(safeAgentText(String(error), 500)); }
    finally { if (controller.current === ctl) { controller.current = null; setPending(false); } }
  };
  const adopt = async () => {
    if (working || controller.current || !selected.current) return;
    const value = selected.current, ctl = new AbortController(); controller.current = ctl; setPending(true); setMessage("");
    try { await adoptAgentStoryboardAdoption(run.id, value, ctl.signal); ctl.signal.throwIfAborted(); setMessage("已导入并保存原分镜；角色绑定、音频与模型参数仍需在导演台配置，尚未生成视频。"); selected.current = null; setPreview(null); }
    catch (error) { if (controller.current === ctl) setMessage(safeAgentText(String(error), 500)); }
    finally { if (controller.current === ctl) { controller.current = null; setPending(false); } }
  };
  return <div className="ar-repair" aria-label="已接受分镜导入原导演台">
    <small>仅导入原绑定的空导演项目；已有镜头或手动时间线会停止导入。</small>
    <button className="btn sm" disabled={working} onClick={() => inspect()}>{pending ? "正在核对或保存…" : "预览导入导演台"}</button>
    {preview ? <div role="status"><small>来源：{task.goal} · 候选 {preview.source.attemptId.slice(0, 8)} · 已接受审核 {preview.source.reviewId.slice(0, 8)}</small><small>将建立 {preview.compilation.shots.length} 个独立片段，总长 {preview.compilation.totalDurationSec} 秒；原绝对时段：{preview.compilation.shots.map(s => `${s.startSec}–${s.endSec}秒`).join("、")}。旧资料与预算保留，新增模型调用 0 次。</small><small>未解析：景别、逐镜音频、角色实体绑定和模型参数。全局引用与环境声保留来源，不自动复制每镜。</small><button className="btn sm" disabled={working} onClick={() => adopt()}>明确采用到导演台</button></div> : null}
    {message || issue ? <small role="status">{issue || message}</small> : null}
  </div>;
}

function TaskRow({ task, run, busy, act, locate }: { task: AgentRuntimeTask; run: AgentRuntimeRun; busy: boolean; act: (fn: () => Promise<unknown>) => void; locate: (id: string) => void }) {
  const [repairing, setRepairing] = useState(false), [instruction, setInstruction] = useState("");
  const [providerStatus, setProviderStatus] = useState("");
  const [impact, setImpact] = useState<ReworkImpact | null>(null), [impactError, setImpactError] = useState(""), [previewBusy, setPreviewBusy] = useState(false);
  const previewController = useRef<AbortController | null>(null);
  useEffect(() => {
    previewController.current?.abort(); previewController.current = null; setImpact(null); setImpactError(""); setPreviewBusy(false);
    return () => { previewController.current?.abort(); previewController.current = null; };
  }, [run.id, run.revision, run.status, task.id, instruction, repairing]);
  useEffect(() => {
    if (!repairing) return;
    const changed = () => setImpact(previous => previous && agentTaskReworkImpactCurrent(previous) ? previous : null);
    const off = [useBoard.subscribe(changed), useAssets.subscribe(changed), useDirector.subscribe(changed), useAgentRuns.subscribe(changed)];
    return () => off.forEach(unsubscribe => unsubscribe());
  }, [repairing]);
  const viewImpact = async () => {
    previewController.current?.abort(); const controller = new AbortController(); previewController.current = controller;
    setPreviewBusy(true); setImpact(null); setImpactError("");
    const timer = setTimeout(() => controller.abort(Error("读取预览超时，请重试")), 30000);
    try { const result = await previewAgentTaskReworkImpact(run.id, task.id, instruction, controller.signal); if (previewController.current === controller && !controller.signal.aborted) setImpact(result); }
    catch (error) { if (previewController.current === controller) { const message = String(controller.signal.aborted ? controller.signal.reason : error).replace(/^Error:\s*/, ""); setImpactError(/2400/.test(message) ? "修改要求过长，请缩短后查看影响。" : /原画布|已加载|原导演|查看期间|读取期间|仍在执行|超时/.test(message) ? safeAgentText(message, 200) : "当前任务关系尚待核对，请检查原画布和素材后重新查看影响。"); } }
    finally { clearTimeout(timer); if (previewController.current === controller) { previewController.current = null; setPreviewBusy(false); } }
  };
  const taskNames = (ids: string[]) => ids.map(id => run.tasks.find(t => t.id === id)?.goal ?? "任务项").join("、") || "无";

  const unknown = task.attempts.some(a => a.status === "unknown"), running = run.status === "running";
  const latest = task.attempts[task.attempts.length - 1];
  const recoverable = task.kind === "comfy" && task.status === "needs_review" && latest?.providerJob && ["unknown", "done"].includes(latest.status);
  return <li className={`ar-task ar-${task.status}`}>
    <div className="ar-task-top"><button className="ar-locate" title="定位原画布节点" onClick={() => locate(task.nodeId)}>{task.goal}</button><span>{task.status === "running" ? <IcLoading size={12} /> : null}{STATUS[task.status]}</span></div>
    <small>{AGENT_ROLES[task.agent]} · {task.kind} · {task.dependsOn.length ? `前置：${task.dependsOn.join("、")}` : "无前置任务"} · 已提交 {task.attempts.length} 次</small>
    {task.attempts[task.attempts.length - 1]?.model ? <small>模型：{task.attempts[task.attempts.length - 1]?.model}</small> : null}
    {task.modelSelection ? <small>本轮已选：{task.modelSelection.key}；已知占用 {task.modelSelection.statistics.find(s => s.key === task.modelSelection!.key)?.knownBusy} 项，本轮此前分配 {task.modelSelection.statistics.find(s => s.key === task.modelSelection!.key)?.assignedInRun} 项；同种正文可追溯完成记录 {task.modelSelection.statistics.find(s => s.key === task.modelSelection!.key)?.completedCount ?? "未知"}。其他占用与作品质量未知。</small> : null}
    {task.error ? <p className="ar-error">{task.error}</p> : null}
    {task.textContract ? <small>独立交付：{AGENT_TEXT_LABELS[task.textContract.kind]}；{task.contentReviewPending ? "原正文已保存，仅审核待恢复" : "规则与语义审核通过后才允许下游使用"}</small> : null}
    {task.attempts.some(a => a.textOutput) ? <details><summary>正文候选历史（{task.attempts.filter(a => a.textOutput).length}）</summary>{task.attempts.filter(a => a.textOutput).map((a, i) => <details key={a.id}><summary>候选 {i + 1} · {a.contentReviews?.length ?? 0} 次审核</summary><pre style={{ whiteSpace: "pre-wrap" }}>{a.textOutput}</pre></details>)}</details> : null}
    {task.quality.length ? <details><summary>检查与证据（{task.quality.filter(q => q.passed).length}/{task.quality.length}）</summary>{task.quality.map((q, i) => <p key={i} className={q.passed ? "ar-evidence" : "ar-error"}>{q.passed ? "通过" : "待处理"} · {q.rule}：{q.evidence}</p>)}</details> : null}
    <div className="ar-actions">
      {run.applied && run.mode === "manual" && task.status !== "succeeded" && !unknown ? <button className="btn sm" disabled={busy || running || run.status === "canceled"} onClick={() => act(() => executeAgentCanvasRun(run.id, run.revision, task.id))}>{task.contentReviewPending ? "继续正文审核" : "执行此项"}</button> : null}
      {run.applied && task.status !== "pending" && !unknown && run.status !== "canceled" ? <button className="btn sm" disabled={busy || running} onClick={() => setRepairing(!repairing)}>只重做此项及下游</button> : null}
      {unknown ? <><button className="btn sm" disabled={busy || running} onClick={() => act(() => resolveAgentUnknown(run.id, task.id, "adopt"))}>采用已核对的节点结果</button><button className="btn sm" disabled={busy || running} onClick={() => act(() => resolveAgentUnknown(run.id, task.id, "not-produced"))}>我已核对：远端未产出</button></> : null}
      {recoverable ? <button className="btn sm" disabled={busy || running || run.status === "canceled"} onClick={() => act(async () => { const result = await recoverAgentComfyTask(run.id, task.id); setProviderStatus(result.restored ? "已从原任务恢复结果，新增生成请求0次。" : `原任务状态：${({ pending: "排队中", running: "执行中", succeeded: "已完成", failed: "执行失败", missing: "未找到" } as const)[result.state]}；未提交新请求。`); })}>查询原Comfy任务并恢复</button> : null}
    </div>
    <AgentInputControls run={run} task={task} busy={busy} act={act} />
    <AgentAssetReplacementControls run={run} task={task} busy={busy} act={act}/>
    <AgentStaticTextControls run={run} task={task} busy={busy} act={act}/>
    <AgentSeedControls run={run} task={task} busy={busy} act={act}/>
    <AgentImageSizeControls run={run} task={task} busy={busy} act={act}/>
    <AgentVideoDurationControls run={run} task={task} busy={busy} act={act}/>
    <AgentCodexRecoveryControls run={run} task={task} busy={busy} act={act} />
    <AgentStoryboardControls run={run} task={task} busy={busy} />
    {providerStatus ? <small role="status">{providerStatus}</small> : null}
    {repairing ? <div className="ar-repair"><textarea className="textarea" rows={2} aria-label={`${task.goal}局部修改要求`} placeholder="可填写新的修改要求，也可保持当前参数重做" value={instruction} onChange={e => setInstruction(e.target.value)} /><small>将重置 {affectedAgentTasks(run.tasks, task.id).length} 项；旧资产和其他成果保留。确认后再执行。</small><button className="btn sm" disabled={busy || running || previewBusy} onClick={() => void viewImpact()}>{previewBusy ? "正在核对影响…" : "查看影响"}</button><button className="btn sm" disabled={busy || running} onClick={() => act(async () => { await reworkAgentCanvasTask(run.id,run.revision,task.id,instruction); setRepairing(false); })}>建立局部返工</button>
      {impactError ? <small className="ar-error" role="status">{impactError}</small> : null}
      {impact ? <div role="status" aria-label="局部返工影响预览"><small>{impact.status === "ready" ? "当前影响预览" : impact.status === "unsupported" ? "此变更暂不支持完整影响预览" : "这次返工有待核对事项"}，尚未建立返工。</small><small>{impact.status === "ready" ? "会返工" : "已确认受影响"}（{impact.affectedTaskIds.length}）：{taskNames(impact.affectedTaskIds)}</small><small>{impact.status === "ready" ? "会保留" : "其他原任务"}（{impact.preservedTaskIds.length}）：{taskNames(impact.preservedTaskIds)}；旧版本和素材保留。</small><small>至少需要 {impact.budget.callsLowerBound} 次调用，原预算剩余 {impact.budget.remainingCalls} 次；费用仍按原执行入口核对。</small>{[...new Set(impact.conflicts.map(c => impactNotice(c.code)))].map(message => <small key={message}>{message}</small>)}{impact.director?.shots.length ? <small>相关镜头会标记待更新，现有采用和旧成片保留；新结果仍需按原规则核对。</small> : null}</div> : null}</div> : null}
  </li>;
}

function RunCard({ run }: { run: AgentRuntimeRun }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [answers, setAnswers] = useState<Record<string, string>>({});
  const { fitView } = useReactFlow();
  const activeId = useBoard(s => s.activeId), onBoard = activeId === run.boardId;
  const act = async (fn: () => Promise<unknown>) => { setBusy(true); setError(""); try { await fn(); } catch (e) { const text = safeAgentText(String(e), 1000); setError(text); pushError("Agent 自主创作", text); } finally { setBusy(false); } };
  const locate = (id: string) => {
    if (!onBoard) return;
    const b = useBoard.getState(); b.onNodesChange(b.nodes.map(n => ({ type: "select", id: n.id, selected: n.id === id })));
    void fitView({ nodes: [{ id }], padding: .4, maxZoom: 1, duration: 180 });
  };
  const attempts = run.tasks.flatMap(t => t.attempts), reserved = agentReservedCost(run), unknown = attempts.filter(a => a.estimatedCost === null).length + attempts.flatMap(a => a.contentReviews ?? []).filter(a => a.estimatedCost === null).length + (run.textRouting ? 0 : run.planningCalls ?? 0);
  const working = run.status === "running" || run.status === "planning", done = run.tasks.filter(t => t.status === "succeeded").length;
  return <article className="ar-run">
    <div className="ar-run-top"><b>{MODE_LABEL[run.mode]}</b><span>{working ? <IcLoading size={13} /> : null}{STATUS[run.status]}</span></div>
    <p className="ar-goal">{run.goal}</p><p>{run.summary}</p>
    <AgentRunCheckpoint runId={run.id}/>
    <AgentOutputConsumerStatus run={run} disabled={busy||!onBoard} act={act}/>
    <AgentProjectCheckpointControls run={run} busy={busy} onBoard={onBoard} act={act}/>
    {run.applied?<AgentGroupInputControls run={run} busy={busy} onBoard={onBoard} act={act} loadPreview={(signal,selection)=>previewAgentGroupInputs(run.id,signal,selection)} applyPreview={applyAgentGroupInputs} inspectIntent={()=>inspectAgentGroupInputs(run.id)} recoverIntent={action=>recoverAgentGroupInputs(run.id,action)}/>:null}
    {run.textRouting ? <small>本轮自动文字选择 · 规划模型：{run.textRouting.policy.planningModelKey}；正文与审核沿各项冻结模型，恢复时保持原选择。</small> : null}
    {run.tasks.length ? <><div className="ar-progress" role="progressbar" aria-valuenow={done} aria-valuemin={0} aria-valuemax={run.tasks.length} aria-label="实际完成任务"><i style={{ width: `${done / run.tasks.length * 100}%` }} /></div><small>实际完成 {done}/{run.tasks.length} · 已提交 {agentCallCount(run)}/{run.limits.maxCalls} 次（含正文审核）</small></> : null}
    {run.contentPolicy?.environmentSound ? <small>环境音/音效仅允许：{run.contentPolicy.environmentSound.allowed.join("、")}。此规则不自动禁用对白、配音或背景音乐。</small> : null}
    <small>已提交估价 ¥{reserved.toFixed(2)} / 上限 ¥{run.limits.maxCost}；实际费用未知{unknown ? `，${unknown} 次调用估价未知` : ""}。</small>
    <small>时间已用 {Math.round((run.elapsedMs ?? 0) / 1000)} 秒 / 上限 {Math.round(run.limits.timeoutMs / 60000)} 分钟。已提交的远端任务停止后仍可能计费。</small>
    {run.assumptions.length ? <details><summary>假设与普通创意决策</summary><ul>{run.assumptions.map((s, i) => <li key={i}>{s}</li>)}</ul></details> : null}
    {run.questions.length && !run.applied ? <div className="ar-questions">{run.questions.map(q => <div key={q.id}><b>{q.text}</b><div className="ar-actions">{q.options.map(option => <button className={`btn sm ${answers[q.id] === option ? "on" : ""}`} key={option} onClick={() => setAnswers(a => ({ ...a, [q.id]: option }))}>{option}</button>)}</div><input className="input sm" aria-label={q.text} value={answers[q.id] ?? q.answer ?? ""} placeholder="也可输入自己的要求" onChange={e => setAnswers(a => ({ ...a, [q.id]: e.target.value }))} /></div>)}<button className="btn sm primary" disabled={busy || working || !onBoard} onClick={() => void act(() => answerAgentGoal(run.id, answers))}>补充要求并继续规划</button></div> : null}
    {run.applied ? <label className="ar-check"><input type="checkbox" checked={run.limits.allowUnknownCost} disabled={busy || working} onChange={e => void act(() => allowAgentUnknownCost(run.id, e.target.checked))} />允许未知价格/会员额度调用，仍限制总次数</label> : null}
    <div className="ar-actions">
      {!run.applied && !run.applying && !working && run.status !== "canceled" ? <button className="btn sm" disabled={busy || !onBoard} onClick={() => void act(() => proposeAgentGoal(run.goal, run.mode, run.limits, run.id))}>重新规划 / 恢复规划</button> : null}
      {run.applying && !run.applied ? <button className="btn sm" disabled={busy || working || !onBoard} onClick={() => void act(() => reconcileAgentCanvas(run.id))}>核对画布落图状态</button> : null}
      {!run.applied && run.tasks.length && !run.questions.some(q => !q.answer) ? <button className="btn sm" disabled={busy || working || !onBoard || run.applying} onClick={() => void act(() => materializeAgentCanvasRun(run.id, run.revision))}>应用到原画布</button> : null}
      {run.applied && !working && run.status !== "canceled" && run.status !== "succeeded" && run.mode !== "manual" ? <button className="btn sm primary" disabled={busy || !onBoard} onClick={() => void act(() => executeAgentCanvasRun(run.id, run.revision))}><IcCheck size={13} />审阅并执行 / 恢复</button> : null}
      {working ? <button className="btn sm" onClick={() => void stopAgentRun(run.id).catch(e => setError(String(e)))}>暂停 / 手动接管</button> : null}
      {run.status !== "canceled" && run.status !== "succeeded" ? <button className="btn sm" onClick={() => void stopAgentRun(run.id, true).catch(e => setError(String(e)))}><IcClose size={12} />取消</button> : null}
    </div>
    {error || run.error ? <p className="ar-error" role="alert">{error || run.error}</p> : null}
    {run.applying && !run.applied ? <p className="ar-error">上次落图状态待核对，请检查画布，避免重复创建。可通过原画布撤销/历史恢复。</p> : null}
    <AgentPlanningReceipts run={run}/>
    <AgentDesignControls run={run} busy={busy} act={fn => void act(fn)} />
    <AgentDirectorControls run={run} busy={busy} act={fn => void act(fn)} />
    <ol className="ar-tasks">{run.tasks.map(t => <TaskRow key={t.id} task={t} run={run} busy={busy} act={fn => void act(fn)} locate={locate} />)}</ol>
    <details className="ar-log"><summary>运行日志与决策摘要（{run.events.length}）</summary>{run.events.slice(-40).map(e => <p key={e.id}><time>{new Date(e.at).toLocaleTimeString()}</time> {e.taskId ? `${e.taskId} · ` : ""}{e.message}</p>)}</details>
  </article>;
}

export function AutonomousPanel() {
  const runs = useAgentRuns(s => s.runs), storeError = useAgentRuns(s => s.error), activeId = useBoard(s => s.activeId);
  const [goal, setGoal] = useState(""), [mode, setMode] = useState<AgentRunMode>("confirm"), [limits, setLimits] = useState({ ...DEFAULT_AGENT_LIMITS }), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [modelAdmissionIntervalMs, setModelAdmissionIntervalMs] = useState(0);
  const [workflow, setWorkflow] = useState<AgentWorkflowTemplateId>("custom");
  const [routingOn, setRoutingOn] = useState(false), [routingKeys, setRoutingKeys] = useState<string[]>([]), [planningKey, setPlanningKey] = useState(""), [routingLock, setRoutingLock] = useState(""), [excludedKeys, setExcludedKeys] = useState<string[]>([]), [excludedProviders, setExcludedProviders] = useState<string[]>([]);
  const routingModels = routingOn ? agentLocalTextRoutingModels() : [];
  const toggleRoutingKey = (items: string[], value: string, checked: boolean) => checked ? [...new Set([...items, value])] : items.filter(k => k !== value);
  const selectedWorkflow = AGENT_WORKFLOW_TEMPLATES.find(t => t.id === workflow);
  const workflowBlocked = workflow === "brand-advert" && mode === "autonomous";
  useEffect(() => { void loadAgentRuns().catch(e => setError(String(e))); }, []);
  const submit = async () => { setBusy(true); setError(""); try {
    if (!Number.isSafeInteger(modelAdmissionIntervalMs) || modelAdmissionIntervalMs < 0 || modelAdmissionIntervalMs > 600000) throw Error("本轮同模型间隔须为0至600000的整数毫秒");
    let plannedGoal = goal;
    if (workflow !== "custom") {
      if (workflowBlocked) throw Error("品牌广告须先规划并在原设计入口核定真实资产、文案和画幅；请选择关键确认或手动协作，模板目前不能自主完成此阶段");
      const boardId = useBoard.getState().activeId;
      await useSkills.getState().init();
      const board = useBoard.getState();
      if (board.activeId !== boardId) throw Error("准备流程期间画布已切换，请在当前画布重新规划");
      const context = readCanvasContext(boardId, board.nodes.filter(n => n.selected).map(n => n.id));
      plannedGoal = compileAgentWorkflowGoal(workflow, goal, { nodes: context.nodes, models: agentModelRegistry(), skills: useSkills.getState().skills, comfyTemplates: useComfy.getState().templates });
    }
    await proposeAgentGoal(plannedGoal, mode, limits, undefined, routingOn || modelAdmissionIntervalMs > 0 ? { ...(routingOn ? { textRouting: { schemaVersion: 1 as const, planningModelKey: planningKey, allowlist: routingKeys, ...(routingLock ? { lockKey: routingLock } : {}), excludeKeys: excludedKeys, excludeProviders: excludedProviders } } : {}), ...(modelAdmissionIntervalMs > 0 ? { modelAdmissionIntervalMs } : {}) } : undefined); setGoal("");
  } catch (e) { const text = safeAgentText(String(e), 1000); setError(text); pushError("Agent 自主创作", text); } finally { setBusy(false); } };
  return <section className="ar-panel" aria-label="Agent 自主创作">
    <div className="ar-intro"><IcSparkles size={20} /><b>Agent 自主创作</b><p>说出目标，自动建立原生节点与任务依赖。先小样，再逐步生产；选中的画布节点作为本次素材。</p></div>
    <div className="ar-mode" aria-label="运行模式">{(Object.keys(MODE_LABEL) as AgentRunMode[]).map(m => <button key={m} aria-pressed={mode === m} className={mode === m ? "on" : ""} disabled={busy} onClick={() => setMode(m)}>{MODE_LABEL[m]}</button>)}</div>
    <small>{mode === "autonomous" ? "规划完成后，在本次预算和调用授权内自动执行。关键缺失信息仍会追问。" : mode === "confirm" ? "自动规划并落图，审阅计划与费用后批量执行。" : "自动规划并落图，由你在任务列表逐项执行与编辑。"}</small>
    <label>流程模板<PopSelect size="sm" triggerIcon aria-label="流程模板" value={workflow} disabled={busy} onChange={value => setWorkflow(value as AgentWorkflowTemplateId)} options={[{value: "custom", label: "自由目标（原流程）", icon: <IcEdit/>}, ...(AGENT_WORKFLOW_TEMPLATES.map(t =>({value: t.id, label: (t.name), icon: <IcFlow/>})) ?? [])]}/></label>
    {selectedWorkflow ? <div className="ar-repair" aria-label="流程阶段"><small>{selectedWorkflow.summary}</small>{selectedWorkflow.stages.map(s => <small key={s.label}>{s.support === "agent-dag" ? "原DAG可规划/执行" : "原入口手动交接"}：{s.label}</small>)}<small>现有模型/模板只代表已配置，在线状态及真实能力仍由原执行入口检查。模板不提高预算，也不自动修改模型。</small>{workflow === "brand-advert" ? <small>品牌广告须先用关键确认或手动协作规划，在首次执行前通过原设计入口核定真实资产、文案、字体和画幅；当前模板无法自主完成此阶段。</small> : null}{workflowBlocked ? <small role="status">此组合暂不能提交：请自行切换关键确认或手动协作完成设计绑定。</small> : null}</div> : null}
    <label className="ar-check"><input type="checkbox" aria-label="本轮自动选择（仅所选本地模型）" checked={routingOn} disabled={busy} onChange={e => setRoutingOn(e.target.checked)} />本轮自动选择（仅所选本地模型）</label>
    {routingOn ? <div className="ar-repair" aria-label="本轮文字模型名单"><small>本轮以此名单、锁定项和排除项选择；普通助手模型设置保持原值。仅支持纯文字正文，规划、生成与审核都计入原调用上限。本地现有估价为0元，仍占设备资源；其他占用未知。</small>{routingModels.map(c => <div key={c.key}><label className="ar-check"><input type="checkbox" aria-label={`候选模型 ${c.key}`} checked={routingKeys.includes(c.key)} disabled={busy} onChange={e => setRoutingKeys(v => toggleRoutingKey(v, c.key, e.target.checked))} />{c.name}</label><label className="ar-check"><input type="checkbox" aria-label={`排除模型 ${c.key}`} checked={excludedKeys.includes(c.key)} disabled={busy} onChange={e => setExcludedKeys(v => toggleRoutingKey(v, c.key, e.target.checked))} />本轮排除此模型</label></div>)}{!routingModels.length ? <small role="status">尚无已配置本地chat模型，自动模式不能提交。</small> : null}<label>本轮规划模型<PopSelect size="sm" triggerIcon aria-label="本轮规划模型" value={planningKey} disabled={busy} onChange={value => setPlanningKey(value)} options={[{value: "", label: "请选择名单内的规划模型", icon: <IcInfo/>}, ...(routingModels.map(c =>({value: c.key, label: (c.name), icon: <IcBrain/>})) ?? [])]}/></label><label>本轮正文锁定<PopSelect size="sm" triggerIcon aria-label="本轮正文锁定" value={routingLock} disabled={busy} onChange={value => setRoutingLock(value)} options={[{value: "", label: "按已知占用、本轮分配与可追溯完成记录选择", icon: <IcInfo/>}, ...(routingModels.map(c =>({value: c.key, label: (c.name), icon: <IcBrain/>})) ?? [])]}/></label>{[...new Set(routingModels.map(c => c.key.split("::")[0]))].map(provider => <label className="ar-check" key={provider}><input type="checkbox" aria-label={`排除供应商 ${provider}`} checked={excludedProviders.includes(provider)} disabled={busy} onChange={e => setExcludedProviders(v => toggleRoutingKey(v, provider, e.target.checked))} />本轮排除供应商 {provider}</label>)}<small>排除项优先；锁定或规划模型冲突会停止，不调用备用服务。媒体、设计对象合同及字段修正暂不支持。</small></div> : null}
    <label>本轮同模型终态后间隔（毫秒，0关闭）<NumberInput className="input sm" aria-label="本轮同模型终态后间隔毫秒" min={0} max={600000} step={1} value={modelAdmissionIntervalMs} disabled={busy} onChange={e => setModelAdmissionIntervalMs(Number(e.target.value))} /></label>
    <small>启用后，加入此政策的目标共享同一真实模型的单次准入，前次终态后再等待所选间隔；Comfy按服务队列。未知提交保留占位，等待仍计入原时限。当前不含Token配额或自动熔断。</small>
    <textarea className="textarea ar-goal-input" rows={4} aria-label="自主创作目标" placeholder="例如：规划一个两分钟科幻短片，先给剧本、人物、场景和分镜，再生成一张关键帧小样。" value={goal} disabled={busy} onChange={e => setGoal(e.target.value)} />
    <details className="ar-budget"><summary>预算与停止条件</summary><div className="ar-budget-grid"><label>最多调用（含规划与审核）<NumberInput className="input sm" min={1} max={100} value={limits.maxCalls} onChange={e => setLimits(v => ({ ...v, maxCalls: Number(e.target.value) }))} /></label><label>已知估价上限（元）<NumberInput className="input sm" min={0} max={10000} value={limits.maxCost} onChange={e => setLimits(v => ({ ...v, maxCost: Number(e.target.value) }))} /></label><label>总时限（分钟）<NumberInput className="input sm" min={1} max={120} value={limits.timeoutMs / 60000} onChange={e => setLimits(v => ({ ...v, timeoutMs: Number(e.target.value) * 60000 }))} /></label><label>同时执行任务<NumberInput className="input sm" min={1} max={4} value={limits.maxParallel} onChange={e => setLimits(v => ({ ...v, maxParallel: Number(e.target.value) }))} /></label><label>每模型同时执行<NumberInput className="input sm" min={1} max={2} value={limits.perModelParallel} onChange={e => setLimits(v => ({ ...v, perModelParallel: Number(e.target.value) }))} /></label></div><label className="ar-check"><input type="checkbox" checked={limits.allowUnknownCost} onChange={e => setLimits(v => ({ ...v, allowUnknownCost: e.target.checked }))} />允许未知价格/会员额度调用，仍限制总次数</label><small>规划、正文和审核共用调用上限。默认每模型并发1，明确失败或内容违规最多修正1次；未知生成结果不自动重提。</small></details>
    <button className="btn primary ar-submit" disabled={busy || !goal.trim() || !!storeError || workflowBlocked} onClick={() => void submit()}>{busy ? <IcLoading size={15} /> : <IcBrain size={15} />}{busy ? "正在处理" : mode === "autonomous" ? "规划并按预算执行" : "生成计划并落图"}</button>
    {error || storeError ? <p className="ar-error" role="alert">{error || storeError}</p> : null}
    {[...runs].reverse().filter(r => r.boardId === activeId).map(r => <RunCard key={r.id} run={r} />)}
  </section>;
}
