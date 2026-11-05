import {IcInfo,IcVideo,IcFolder} from "../../ui/icons";
import {PopSelect} from "../../ui/PopSelect";
import { useRef, useState } from "react";
import type { AgentFilmPostPlan, AgentRuntimeRun } from "../../core/types";
import { useDirector } from "../../core/stores/directorStore";
import { useAssets } from "../../core/stores/assetStore";
import { useComfy } from "../../core/stores/comfyStore";
import { useUi } from "../../core/stores/uiStore";
import { useBoard } from "../../core/stores/boardStore";
import { useAgentRuns } from "../../core/agentRuntime/store";
import { agentVideoTasks, assertAgentDirectorReady, createAgentDirector, syncAgentDirector, syncAgentDirectorBibleVersions } from "../../core/agentRuntime/directorBridge";
import { isDirectorDeliveryCurrent, renderManagedDirectorDelivery } from "../../core/directorDelivery";
import type { RenderProgress } from "../../core/directorRender";
import { startAgentFilmPost, stopAgentFilmPost } from "../../core/agentRuntime/runtime";

/** 原导演台的窄入口；共享同一镜头/时间线/媒体交付命令。 */
export function AgentDirectorControls({ run, busy, act }: { run: AgentRuntimeRun; busy: boolean; act: (fn: () => Promise<unknown>) => void }) {
  const assets = useAssets(s => s.items);
  useComfy(s => s.templates);
  const project = useDirector(s => s.projects.find(p => p.id === run.directorBinding?.projectId));
  const [progress, setProgress] = useState<RenderProgress | null>(null), [selections, setSelections] = useState<Record<string, string>>({});
  const controller = useRef<AbortController | null>(null);
  const [postWorking, setPostWorking] = useState<string | null>(null), [postPlan, setPostPlan] = useState<AgentFilmPostPlan | null>(null);
  const [audioSources, setAudioSources] = useState<Record<string, { statement?: string; sounds?: string; provenance?: "project-generated" | "shared-imported" }>>({});
  const postOwner = useRef(""); postOwner.current = JSON.stringify([run.id, project?.id]);
  const postBusy = postWorking === postOwner.current;
  const audioKey = (track: { id: string; assetId?: string; kind: string; text: string }) => { const a = assets.find(a => a.id === track.assetId); return JSON.stringify([run.id, project?.id, track.id, track.assetId, track.kind, track.text, a?.path, a?.contentHash, a?.director]); };
  const hasVideo = agentVideoTasks(run).length > 0;
  const hasText = run.tasks.some(t => t.kind === "llmText" && t.status === "succeeded" && !!t.textContract && ["script", "character", "scene", "storyboard", "style", "prop"].includes(t.textContract.kind));
  if (!run.applied || !hasVideo && !hasText) return null;
  const working = run.status === "running" || run.status === "planning", disabled = busy || working || run.status === "canceled";
  const open = () => { if (!project) return; useUi.setState({ directorNodeId: project.nodeId, directorProjectId: project.id, directorOpen: true }); };
  const launchPost = (resume: boolean) => act(async () => {
    const owner = postOwner.current; setPostWorking(owner);
    try {
      const options = resume ? undefined : { presetId: "1080h", audioSources: (project?.audioTracks ?? []).filter(t => !t.muted).map(t => { const draft = audioSources[audioKey(t)]; return { trackId: t.id, assetId: t.assetId ?? "", kind: t.kind, provenance: draft?.provenance, statement: draft?.statement ?? "", environmentSoundSources: (draft?.sounds ?? "").split("、").map(s => s.trim()).filter(Boolean) }; }) };
      const result = await startAgentFilmPost(run.id, options);
      if (postOwner.current === owner && result.runId === run.id && result.projectId === project?.id) setPostPlan(result);
    } finally { setPostWorking(current => current === owner ? null : current); }
  });
  return <details className="ar-log" open={!!project}>
    <summary>导演资料与成片交付</summary>
    <small>{hasVideo ? "视频保留在原图库。同步只采用输入未被手动修改的绑定镜头，文件检查与视觉质量分别审阅。" : "将已完成正文核对后存入原导演资料。角色、场景、风格、道具及剧本保留来源版本；新增候选不替换人工内容，不生成视频。"}</small>
    {run.tasks.map(task => {
      const videos = assets.filter(a => task.outputAssetIds.includes(a.id) && a.kind === "video" && !a.deletedAt);
      return videos.length > 1 ? <label key={task.id}>{task.goal}<PopSelect size="sm" triggerIcon aria-label={`${task.goal}采用的视频资产`} disabled={disabled} value={selections[task.id] ?? ""} onChange={value => setSelections(s => ({ ...s, [task.id]: value }))} options={[{value: "", label: "请选择本轮视频", icon: <IcInfo/>}, ...(videos.map(a =>({value: a.id, label: (a.name) + " · " + (a.id), icon: <IcVideo/>})) ?? [])]}/></label> : null;
    })}
    <div className="ar-actions">
      {!project ? <button className="btn sm" disabled={disabled} onClick={() => act(async () => { await createAgentDirector(run.id); if (hasVideo) await syncAgentDirector(run.id, selections); })}>{hasVideo ? "建立导演台并同步镜头" : "核对并建立导演资料"}</button> : <>
        <button className="btn sm" disabled={disabled} onClick={() => act(() => hasVideo ? syncAgentDirector(run.id, selections) : syncAgentDirectorBibleVersions(run.id))}>{hasVideo ? "同步资料与已完成镜头" : "同步正文资料版本"}</button>
        <button className="btn sm" onClick={open}>打开原导演台</button>
        {hasVideo ? <button className="btn sm primary" disabled={disabled} onClick={() => act(async () => {
          const abort = new AbortController(); controller.current = abort;
          const subscriptions: Array<() => void> = [];
          const timer = setTimeout(() => abort.abort(Error("成片渲染达到本次时限")), Math.max(1000, run.limits.timeoutMs - (run.elapsedMs ?? 0)));
          try {
            const synced = await syncAgentDirector(run.id, selections);
            if (!run.directorBinding?.shots.length || run.directorBinding.shots.some(shot => !synced.some(result => result.taskId === shot.taskId && result.adopted))) {
              throw Error("仍有绑定镜头待审阅或尚未采用，请先在原导演台核对，不能用旧镜头更新成片");
            }
            const verify = () => assertAgentDirectorReady(run.id, project.id);
            verify();
            const changed = () => { try { verify(); } catch (e) { abort.abort(e); } };
            subscriptions.push(useAgentRuns.subscribe(changed), useBoard.subscribe(changed), useDirector.subscribe(changed), useAssets.subscribe(changed));
            const result = await renderManagedDirectorDelivery(project.id, "1080h", setProgress, `agent_delivery_${run.id}_${Date.now()}`, abort.signal, verify);
            if (result.status !== "current") throw Error("已保留历史成片，但输入变化或检查失败，请查看导演台后再更新");
          } finally { subscriptions.forEach(stop => stop()); clearTimeout(timer); controller.current = null; setProgress(null); }
        })}>{isDirectorDeliveryCurrent(project) ? "另存成片新版本" : "生成 / 更新成片"}</button> : null}
      </>}
      {controller.current ? <button className="btn sm" onClick={() => controller.current?.abort(Error("用户取消成片渲染"))}>取消成片渲染</button> : null}
    </div>
    {project && hasVideo ? <details className="ar-repair"><summary>已有素材连续后期（0新增模型调用）</summary>
      <small>仅使用已核对采用的镜头、原音轨和字幕，连续检查后另存工程成片。不会生成配音、音乐、音效或字幕。TTS尚不支持；画面与听审仍须独立核验，短样片不代表完整电影。</small>
      {(project.audioTracks ?? []).filter(t => !t.muted).map(track => { const key = audioKey(track), draft = audioSources[key]; return <div key={key}>
        <small>{track.kind} · {track.text || track.id} · {track.assetId || "缺少原音频资产"}</small>
        <PopSelect size="sm" triggerIcon aria-label={"音轨" + track.id + "来源类别"} value={draft?.provenance ?? ""} disabled={disabled || postBusy} onChange={value => { const provenance = value === "project-generated" || value === "shared-imported" ? value : undefined; setAudioSources(s => ({ ...s, [key]: { ...s[key], provenance } })); }} options={[{value: "", label: "请选择实际来源", icon: <IcInfo/>}, {value: "project-generated", label: "本项目生成并明确绑定", icon: <IcVideo/>}, {value: "shared-imported", label: "原图库共享 / 人工导入（不认作本轮AI产物）", icon: <IcFolder/>}]}/>
        <input className="input sm" aria-label={"音轨" + track.id + "来源说明"} placeholder="明确原音轨的槽用途与核对来源；不能只写文件名" value={draft?.statement ?? ""} disabled={disabled || postBusy} onChange={e => setAudioSources(s => ({ ...s, [key]: { ...s[key], statement: e.target.value } }))} />
        <input className="input sm" aria-label={"音轨" + track.id + "环境音来源"} placeholder="实际含有的原允许环境音项，用顿号分隔；没有则留空" value={draft?.sounds ?? ""} disabled={disabled || postBusy} onChange={e => setAudioSources(s => ({ ...s, [key]: { ...s[key], sounds: e.target.value } }))} />
      </div>; })}
      <div className="ar-actions"><button className="btn sm" disabled={disabled || postBusy} onClick={() => launchPost(false)}>用已核对素材连续完成后期</button>
      <button className="btn sm" disabled={disabled || postBusy} onClick={() => launchPost(true)}>核对 / 恢复原后期计划</button>
      {postBusy ? <button className="btn sm" onClick={() => stopAgentFilmPost(run.id)}>暂停连续后期</button> : null}</div>
      {postBusy ? <small role="status">正在沿原素材执行后期；取消后保留回执，未知结果不会自动重渲染。</small> : null}
      {postPlan?.runId === run.id && postPlan.projectId === project.id ? <small role="status">{postPlan.status === "delivered" ? "本阶段工程成片已保存；创作内容与听审未验。" : "原后期计划：" + postPlan.status + "；" + (postPlan.error ?? "请核对原回执")}</small> : null}
    </details> : null}

    {progress ? <small role="status">{progress.msg}{progress.pct !== undefined ? ` · ${Math.round(progress.pct)}%` : ""}</small> : null}
    {project ? <small>{hasVideo ? (isDirectorDeliveryCurrent(project) ? "当前成片文件检查通过，可在原导演台预览与导出。" : "当前镜头或后期输入尚未形成有效成片；旧成片版本保留。") : `已保存 ${project.scripts?.length ?? 0} 份正文文档，角色/场景/道具在素材页、风格在原H3检查器回看与明确采用；本任务没有视频镜头或成片。`}{hasVideo ? ` 已保存 ${project.deliveries?.length ?? 0} 份交付记录。` : ""}</small> : null}
  </details>;
}
