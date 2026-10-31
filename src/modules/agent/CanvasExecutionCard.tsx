import { useState } from "react";
import type { CanvasPlanRecord } from "../../core/types";
import { useAssets } from "../../core/stores/assetStore";
import { useAgent } from "../../core/stores/agentStore";
import { useBoard } from "../../core/stores/boardStore";
import { resolveModelCard, useSettings } from "../../core/stores/settingsStore";
import { useUi } from "../../core/stores/uiStore";
import { assetUrl } from "../../core/services/assetFiles";
import { adoptCanvasNodeResult, confirmCanvasRun, pauseCanvasRun, prepareCanvasVideo, previewCanvasRun, selectCanvasCandidate, showCanvasRunPreview, useCanvasReviews } from "../../core/canvasTask/execution";
import { compactError } from "../../core/errorText";
import { errMsg } from "../../core/utils";
import { Thumb } from "../../ui/Thumb";

const statusText = { submitted: "生成中", done: "已完成", failed: "失败，可重新确认", unknown: "结果待核对，不自动重试", blocked: "提交前已阻断" };
export function CanvasExecutionCard({ plan }: { plan: CanvasPlanRecord }) {
  const assets = useAssets(s => s.items), activeId = useBoard(s => s.activeId);
  const videoModel = useAgent(s => s.videoModelId);
  useSettings(s => s.settings.models);
  let videoModelName = "尚未配置视频模型";
  try { videoModelName = resolveModelCard("video", videoModel).model; } catch { /* 未配置时保留设置入口。 */ }
  const videoModelSummary = <small>视频模型：{videoModelName}<button className="btn sm" onClick={() => useUi.getState().openSettings("agent")}>视频模型设置</button></small>;
  const preview = useCanvasReviews(s => s.previews[plan.taskId]), videoRequest = useCanvasReviews(s => s.videos[plan.taskId]);
  const setPreview = (value: typeof preview) => showCanvasRunPreview(plan.taskId, value);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const execution = plan.execution, executing = execution?.status === "running", available = activeId === plan.boardId;
  const act = async (fn: () => Promise<unknown>) => { setBusy(true); setError(""); try { await fn(); } catch (e) { setError(compactError(errMsg(e))); } finally { setBusy(false); } };
  const prepare = (video = false) => act(async () => { setPreview(await previewCanvasRun(plan.taskId, video)); });
  const images = execution?.candidates.filter(c => c.kind === "image") ?? [];
  return <section className="ag-execution">
    <b>生成与选版</b>
    <p className="ag-plan-note">依次执行三个广告分支。已完成且输入未变的版本会跳过；失败后继续只补剩余分支。模型或输入变更后需重新确认。</p>
    <div className="ag-plan-actions">
      <button className="btn sm primary" disabled={busy || executing || !available} onClick={() => void prepare()}>{execution ? "预览剩余分支" : "生成三个方案"}</button>
      {executing ? <button className="btn sm" onClick={() => { pauseCanvasRun(plan.taskId); setError("已请求暂停，将收回当前结果并停止后续分支；已提交部分仍可能计费。"); }}>暂停后续</button> : null}
    </div>
    {execution?.attempts.length ? <ul className="ag-plan-attempts">{execution.attempts.map(a => <li key={a.id}>{plan.plan.branches.find(b => plan.nodeIds[b.outputRef] === a.nodeId)?.title ?? "视频"}：{statusText[a.status]}{a.error ? <small>{a.error}</small> : null}{a.status === "unknown" ? <button className="btn sm" disabled={busy || executing || !available} onClick={() => void act(() => adoptCanvasNodeResult(plan.taskId, a.nodeId))}>核对并采用画布已完成结果</button> : null}</li>)}</ul> : null}
    {images.length ? <div className="ag-plan-candidates">{images.map((c, i) => { const asset = assets.find(a => a.id === c.assetId); return <button className={`ag-plan-candidate ${execution?.selectedId === c.id ? "selected" : ""}`} key={c.id} disabled={!asset || executing || busy} onClick={() => void act(() => selectCanvasCandidate(plan.taskId, c.id))}>
      {asset ? <Thumb src={assetUrl(asset.path)} alt={`候选 ${i + 1}`} /> : <span>资产已移除</span>}<span>{plan.plan.branches.find(b => plan.nodeIds[b.outputRef] === c.nodeId)?.title}</span><span>版本 {i + 1}{execution?.selectedId === c.id ? " · 已采用" : " · 采用此版"}</span>
    </button>; })}</div> : null}
    {execution?.selectedId ? <button className="btn sm" disabled={busy || executing || !available} onClick={() => void act(async () => { const candidate = images.find(c => c.id === execution.selectedId); if (candidate) setPreview(await previewCanvasRun(plan.taskId, false, candidate.nodeId)); })}>为此分支再生成一个候选…</button> : null}
    {videoRequest && !plan.videoStage ? <div className="ag-plan-confirm"><b>视频方案待采用</b><p>版本 {images.findIndex(c => c.id === videoRequest.candidateId) + 1} · {videoRequest.duration} 秒</p><p>{videoRequest.prompt}</p>{videoModelSummary}<button className="btn sm" disabled={busy || executing || !available} onClick={() => void act(async () => { await selectCanvasCandidate(plan.taskId, videoRequest.candidateId); await prepareCanvasVideo(plan.taskId, videoRequest.prompt, videoRequest.duration); setPreview(await previewCanvasRun(plan.taskId, true)); useCanvasReviews.setState(s => ({ videos: { ...s.videos, [plan.taskId]: undefined } })); })}>采用此版并预览视频执行</button><button className="btn sm" onClick={() => useCanvasReviews.setState(s => ({ videos: { ...s.videos, [plan.taskId]: undefined } }))}>取消</button></div> : null}
    {execution?.selectedId && !plan.videoStage ? <div className="ag-plan-video">
      <b>把已选版本制作成视频</b><small>固定所选图片，不受原节点重跑影响。默认 5 秒缓慢推进，可在画布视频节点调整参数。</small>
      {videoModelSummary}
      <button className="btn sm" disabled={busy || executing || !available} onClick={() => void act(async () => { await prepareCanvasVideo(plan.taskId, "镜头缓慢推进，保持产品外观和画面文字稳定", 5); setPreview(await previewCanvasRun(plan.taskId, true)); })}>制作成视频</button>
    </div> : null}
    {plan.videoStage ? <div className="ag-plan-note">视频参考已固定为 {plan.videoStage.candidateId === execution?.selectedId ? "当前采用版" : "建立视频时采用的版本"}。可在画布编辑视频参数。<button className="btn sm" disabled={busy || executing || !available} onClick={() => void prepare(true)}>预览视频执行</button></div> : null}
    {execution?.candidates.filter(c => c.kind === "video").map(c => { const a = assets.find(a => a.id === c.assetId); return a ? <video key={c.id} className="ag-plan-video-result" src={assetUrl(a.path)} controls preload="metadata" /> : null; })}
    {preview ? <div className="ag-plan-confirm">
      <b>{preview.steps.length ? `确认执行 ${preview.steps.length} 项` : "无需重复生成"}</b><small>已跳过 {preview.skipped} 项完成结果</small>
      {preview.newCandidateNodeId ? <p>这是一次新的生成，会重新消耗额度；已生成候选仍保留。</p> : null}
      {preview.steps.map(s => <p key={s.nodeId}>{s.label} · {s.model}<br />{s.subscription ? "使用 Codex 会员额度" : s.cost === undefined ? "费用未知，以服务商实际计费为准" : `预估 ¥${s.cost.toFixed(2)}（以实际计费为准）`}</p>)}
      {preview.steps.length ? <button className="btn sm primary" disabled={busy || executing || !available} onClick={() => { const confirmed = preview; setPreview(undefined); void act(() => confirmCanvasRun(confirmed)); }}>确认生成</button> : null}
      <button className="btn sm" onClick={() => setPreview(undefined)}>关闭</button>
    </div> : null}
    {error ? <div className="ag-plan-error" role="alert">{error}</div> : null}
  </section>;
}
