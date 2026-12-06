import {PostSafeGuides,PostSafeToggle} from "./PostSafeGuides";
import {normalizeSubtitleStyle,wrapSubtitleText} from "../../../core/studio/scriptDialogueCues";
import "./post-subtitles.css";
import { StudioHelp } from "../shared/StudioHelp";
import "./post-issues.css";
import {useBackgroundSession} from '../../../core/backgroundSession';
import { NumberInput } from "../../../ui/NumberInput";
/**
 * 成片交付工位（导演台 3.0 · 方案 §6.7）— 全屏后期工位，替换卡片仪表盘
 *
 * 素材/问题列表 │ 监看器 + 多轨时间线 │ 属性 / 质检 / 导出
 *  - 时间线复用 PostTimeline（V1/T1/D1/N1/S1/A1/M1/SUB）+ 混音器 + 字幕编辑器；
 *  - 质量问题在左轨（缺片 / 质量报告 / 连续性），点击定位片段（跳 H3 播放头同源 segId）；
 *  - 属性面板承载入出点 / 转场 / 镜像 / 旋转 / 原声音量——预演与导出读同一份覆盖数据（§3.2）；
 *  - 导出走桌面 ffmpeg 正式管线（预设 / 进度 / 取消 / 项目包）。
 */
import { useEffect, useMemo, useState as useReactState } from "react";
import { useAssets } from "../../../core/stores/assetStore";
import { AudioSetup } from "./AudioSetup";
import {exportEditingProject,chooseEditingPython} from "../../../core/studio/editingExport";
import { SI, opt } from "../shared/selectIcons";
import { useDirector } from "../../../core/stores/directorStore";
import { useUi, toast } from "../../../core/stores/uiStore";
import { useDirectorCtx } from "../../../core/directorContext";
import { assetToBlobUrl, assetUrl } from "../../../core/services/assetFiles";
import { errMsg, isTauri } from "../../../core/utils";
import { buildPostTimeline, clipOverrideOf, patchClipOverride } from "../../../core/directorTimeline";
import { directorSubtitleClock, buildRenderPlan, EXPORT_PRESETS, locateFfmpeg, cancelRender, type RenderProgress } from "../../../core/directorRender";
import { shiftStoryboardCut } from "../../../core/storyboardCut";
import { renderDirectorDelivery, isDirectorDeliveryCurrent } from "../../../core/directorDelivery";
import { probeApprovedTakes } from "../../../core/directorQuality";
import { checkContinuity } from "../../../core/directorAnalysis";
import { exportProjectPackage } from "../../../core/directorProjectIO";
import { jobCenter } from "../../../core/studio/jobCenter";
import { DockPanel, InspectorGroup } from "../shared/DockPanel";
import { PostTimeline } from "../../director/timeline/PostTimeline";
import { AudioMixer } from "../../director/timeline/AudioMixer";
import { SubtitleEditor } from "../../director/timeline/SubtitleEditor";
import { AskCard } from "../../director/AskCard";
import { PopSelect } from "../../../ui/PopSelect";
import { IcVideo, IcLoading, IcStop, IcScan, IcDownload, IcFolder, IcWarn, IcCheck, IcPlay, IcFilmFrame } from "../../../ui/icons";
import type { DirectorProject, PostClipOverride } from "../../../core/types";

type PostIssue = {
  level: "warning" | "error";
  group: string;
  title: string;
  detail: string;
  segId?: string;
  sources?: Array<{label:string;detail:string}>;
};

const severity = {error:"错误", warning:"提醒"};
const continuityLabels = {missing:"缺片", duplicate:"片段重复", jump:"镜头衔接", conflict:"角色状态冲突", duration:"时长"};

function IssueRow({issue,select}:{issue:PostIssue;select:(id:string)=>void}) {
  const {level,title,detail,segId}=issue;
  const text=<><span className="po-issue-level">{severity[level]}</span><span className="po-issue-text"><span>{title}</span><span className="st-hint">{detail}</span></span></>;
  const className="po-issue lv-"+level;
  const row=segId ? <button type="button" className={className} onClick={()=>select(segId)}>{text}</button>
    : <div className={className}>{text}</div>;
  if(!issue.sources?.length)return row;
  return <div>{row}<details className="po-issue-sources"><summary>检查来源</summary>
    <ul><li>选片检查 · {detail}</li>{issue.sources.map(source=><li key={source.label}>{source.label} · {source.detail}</li>)}</ul>
  </details></div>;
}

export function PostStation({ project }: { project: DirectorProject }) {
  const {useState,useRef}=useBackgroundSession(`director-post:${project.id}`);
  const assets = useAssets((s) => s.items);
  const setSeg = useDirectorCtx((s) => s.setSeg);
  const [guides,setGuides]=useState(false);
  const [sample,setSample]=useState({clip:"",mediaTime:0});
  const [preset, setPreset] = useState("project");
  const [rendering, setRendering] = useState(false);
  const [exportBusy,setExportBusy] = useState(false);
  const exportEditor = async (target:"premiere"|"jianying") => {setExportBusy(true);try{const path=await exportEditingProject(project,preset,target);if(path)toast(`剪辑工程已导出：${path}`,"ok");}catch(e){toast(errMsg(e),"err");}finally{setExportBusy(false);}};
  const [prog, setProg] = useState<RenderProgress | null>(null);
  const [browserProgress, setBrowserProgress] = useState("");
  const browserAbort = useRef<AbortController | null>(null);
  const [ask, setAsk] = useState<{ text: React.ReactNode; run: () => void } | null>(null);
  const [ffOk, setFfOk] = useState<boolean | null>(null);
  const [tab, setTab] = useState<"props" | "mix" | "subs">("props");
  const renderTaskRef = useRef<string | null>(null);
  const renderAbortRef = useRef<AbortController | null>(null);

  const prepared = useMemo(() => {
    try {
      return { view: buildPostTimeline(project), render: buildRenderPlan(project, preset), error: "" };
    } catch (e) {
      // 用户正在编辑入出点时保留工位，明确显示问题，不能让一次无效草稿导致整页崩溃。
      let fallback: ReturnType<typeof buildPostTimeline> = { clips: [], titleCards: [], subtitles: [], audio: [], totalSec: 0, fit: "contain" };
      try { fallback = buildPostTimeline({ ...project, postTimeline: { ...(project.postTimeline ?? { titleCards: [], subtitles: [], fit: "contain" }), clipOverrides: {} } }); } catch { /* 原素材时长也无效时只展示问题。 */ }
      return { view: fallback,
        render: { plan: { clips: [], audio: [], titles: [], srt: "", width: 0, height: 0, fps: 30, fit: "contain" as const, totalSec: 0, assetCount: 0 }, skipped: 0, missing: [] }, error: errMsg(e) };
    }
  }, [project, preset]);
  const view = prepared.view;
  const plan = prepared.render;
  const storyCut = project.scenes.some(scene => scene.segments.some(segment => segment.storyboardShotId));
  const browserDraft = !isTauri && storyCut;
  const draftScale = Math.min(1, 1280 / Math.max(plan.plan.width, plan.plan.height));
  const draftSize = { width: Math.max(2, Math.round(plan.plan.width * draftScale / 2) * 2),
    height: Math.max(2, Math.round(plan.plan.height * draftScale / 2) * 2) };
  const reportedMissing = useMemo(() => browserDraft ? plan.missing.filter(message => !message.endsWith("采用视频缺少可用文件路径")) : plan.missing,
    [browserDraft, plan.missing]);
  const deliveryCurrent = isDirectorDeliveryCurrent(project);
  const ctxSegId = useDirectorCtx((s) => s.segId);
  const currentClip = view.clips.find((c) => c.segment.id === ctxSegId) ?? view.clips[0];
  const override: PostClipOverride = currentClip ? clipOverrideOf(project, currentClip.segment.id) : { segmentId: "" };

  const clock=useMemo(()=>{try{return directorSubtitleClock(view);}catch{return null;}},[view]);
  const mediaTime=currentClip && sample.clip===currentClip.entry.takeId ? sample.mediaTime : currentClip?.entry.inSec??0;
  const playhead=currentClip&&clock?clock.at(view.clips.indexOf(currentClip),mediaTime):0;
  const activeSubs=view.subtitles.filter(s=>s.startSec<=playhead && s.endSec>playhead);
  const subtitleStyle=normalizeSubtitleStyle(project.postTimeline?.subtitleStyle);
  const ratio=plan.plan.height>0?plan.plan.width/plan.plan.height:16/9;

  /* 问题列表：缺片 + 质量报告 + 连续性（点击定位） */
  const issues = useMemo(() => {
    const list:PostIssue[] = [];
    const segments=project.scenes.flatMap(scene=>scene.segments);
    const renderLabels=new Map<string,string[]>();
    const unapproved=new Map<string,PostIssue>();
    const unapprovedLabels=new Map<string,string[]>();
    for (const seg of segments) {
      const label=`片段「${seg.summary || seg.id}」`;
      const ids=renderLabels.get(label)??[];
      ids.push(seg.id);
      renderLabels.set(label,ids);
      if (!seg.approvedTakeId) {
        const issue:PostIssue={level:"error",group:"缺片",title:`缺片：${seg.summary.slice(0,20)||seg.id}`,detail:"尚未采用已完成视频；补齐后才能交付",segId:seg.id,sources:[]};
        list.push(issue);
        unapproved.set(seg.id,issue);
        const candidates=unapprovedLabels.get(label)??[];
        candidates.push(seg.id);
        unapprovedLabels.set(label,candidates);
      }
      if (seg.agentSource?.pending) list.push({ level: "error", group:"待返工", title: `待返工：${seg.summary.slice(0, 20)}`, detail: "新版本尚未完成，旧片不能作为本次交付", segId: seg.id });
    }
    if (prepared.error) list.push({ level: "error", group:"时间线输入无效", title: "时间线输入无效", detail: prepared.error });
    for (const detail of reportedMissing) {
      // The render plan currently returns formatted clip/track labels. Keep unknown messages distinct.
      const end=detail.lastIndexOf("」：");
      const label=end<0?"":detail.slice(0,end+1);
      const reason=end<0?detail:detail.slice(end+2);
      if(reason==="尚未采用视频"){
        // Render errors have display labels only. Attach evidence only when the unapproved segment is unambiguous.
        const candidates=unapprovedLabels.get(label);
        if(candidates?.length===1){
          unapproved.get(candidates[0])!.sources!.push({label:"交付检查",detail});
          continue;
        }
      }
      const ids=renderLabels.get(label);
      list.push({level:"error",group:"交付 · "+reason,title:"交付输入不完整",detail,segId:ids?.length===1?ids[0]:undefined});
    }
    for (const r of project.qualityReports ?? []) {
      for (const i of r.issues ?? []) {
        if (i.level === "info") continue;
        const seg = segments.find(x=>x.id===r.segmentId) ?? segments.find(x=>x.takes?.some(t=>t.id===r.takeId));
        list.push({ level: i.level, group:"质量探测 · "+i.message, title: i.message, detail: `质量探测 · ${seg ? seg.summary+" · " : ""}${new Date(r.probedAt).toLocaleTimeString()}`, segId: seg?.id });
      }
    }
    for (const c of checkContinuity(project)) {
      if (c.level === "info") continue;
      if (storyCut && c.category === "duration") continue;
      const missing=c.segmentId&&c.category==="missing"?unapproved.get(c.segmentId):undefined;
      if(missing){missing.sources!.push({label:"连续性检查",detail:c.message});continue;}
      list.push({ level: c.level, group:"连续性 · "+continuityLabels[c.category], title: c.message, detail: "连续性检查", segId: c.segmentId });
    }
    if (storyCut && view.clips.length && reportedMissing.length === 0 && project.targetDurationSec > 0 &&
      Math.abs(view.totalSec / project.targetDurationSec - 1) > 0.15) {
      list.push({ level: "warning", group: "时长", title: "剪辑时长与分镜计划不同",
        detail: `时间线 ${view.totalSec.toFixed(2)} 秒 · 分镜计划 ${project.targetDurationSec.toFixed(2)} 秒` });
    }
    return list;
  }, [project, reportedMissing, prepared.error, storyCut, view.totalSec, view.clips.length]);

  const issueGroups=useMemo(()=>{
    const groups=new Map<string,PostIssue[]>();
    for(const issue of issues){
      const key=issue.level+"|"+issue.group;
      const current=groups.get(key);
      if(current)current.push(issue);else groups.set(key,[issue]);
    }
    return Array.from(groups.entries());
  },[issues]);

  // 预演条目与导出同源：同一份采用 Take + 入出点（转场除外）
  const previewItems = useMemo(() => {
    const list: Array<{ url: string; inSec: number; outSec: number; path: string; mime?: string }> = [];
    for (const c of view.clips) {
      const take = c.segment.takes?.find((t) => t.id === c.entry.takeId);
      const asset = take?.assetId ? assets.find((a) => a.id === take.assetId) : undefined;
      if (take?.status === "done" && take.kind === "video" && take.target === "clip" && asset?.kind === "video" && asset.path.trim() && !asset.deletedAt) {
        list.push({ url: assetUrl(asset.path), inSec: c.entry.inSec ?? 0, outSec: c.entry.outSec ?? c.entry.durationSec, path: asset.path, mime: asset.mime });
      }
    }
    return list;
  }, [view.clips, assets]);

  const currentAsset = useMemo(() => {
    const take = currentClip?.segment.takes?.find((t) => t.id === currentClip.entry.takeId);
    return take?.assetId ? assets.find((a) => a.id === take.assetId) : undefined;
  }, [currentClip, assets]);
  const shotOrder = storyCut && currentClip ? project.scenes.find(scene => scene.id === currentClip.segment.sceneId)?.segments : undefined;
  const shotIndex = shotOrder?.findIndex(segment => segment.id === currentClip?.segment.id) ?? -1;
  const moveClip = (step: -1 | 1) => {
    const state = useDirector.getState();
    const live = state.getById(project.id);
    if (!live || !currentClip) return;
    const scenes = shiftStoryboardCut(live.scenes, currentClip.segment.id, step);
    if (scenes !== live.scenes) {
      setSeg(currentClip.segment.id);
      state.updateProject(project.id, { scenes });
    }
  };
  const [monitor, setMonitor] = useReactState<{ path: string; url: string }>();
  useEffect(() => {
    if (!isTauri || !storyCut || currentAsset?.kind !== "video") return;
    const { path, mime } = currentAsset;
    let current = true;
    void assetToBlobUrl(path, mime).then(url => {
      if (current) setMonitor({ path, url });
    }).catch(error => { if (current) toast(errMsg(error), "err"); });
    return () => { current = false; };
  }, [currentAsset, storyCut]);
  const monitorUrl = currentAsset && (isTauri && storyCut && currentAsset.kind === "video"
    ? monitor?.path === currentAsset.path ? monitor.url : undefined : assetUrl(currentAsset.path));
  const makeBrowserDraft = async () => {
    if (browserAbort.current) return;
    const segments = project.scenes.flatMap(scene => scene.segments);
    if (prepared.error || previewItems.length !== segments.length || !previewItems.length
      || segments.some(segment => segment.agentSource?.pending)) {
      toast("请补齐选片和缺失素材，修正入出点后再导出粗剪", "err");
      return;
    }
    if (view.fit === "blur" || view.titleCards.length || view.subtitles.length || view.audio.length || view.clips.some(({ override: edit }) =>
      edit.transition === "fade" || edit.flipH || edit.flipV || edit.rotate || edit.timeMap || edit.muted ||
      edit.fadeIn || edit.fadeOut || (edit.volume != null && edit.volume !== 1))) {
      toast("这条时间线含字幕、配乐或画面效果，请用桌面版导出完整 MP4", "err");
      return;
    }
    const abort = new AbortController();
    browserAbort.current = abort;
    setBrowserProgress("正在读取片段…");
    try {
      const { recordSegments } = await import("../../../core/videoEdit");
      const output = { ...draftSize, fit: view.fit };
      const url = await recordSegments(previewItems.map(clip => ({ src: clip.url, start: clip.inSec, end: clip.outSec })),
        setBrowserProgress, abort.signal, output);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${project.name.replace(/[\\/:*?"<>|]/g, "_")} · 粗剪.webm`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      if (!abort.signal.aborted) toast(errMsg(error), "err");
    } finally {
      browserAbort.current = null;
      setBrowserProgress("");
    }
  };
  const previewSequence = async () => {
    try {
      const list = await Promise.all(previewItems.map(async ({ url, path, mime, inSec, outSec }) =>
        ({ url: isTauri && storyCut ? await assetToBlobUrl(path, mime) : url, inSec, outSec })));
      const ui = useUi.getState();
      if (ui.directorOpen && (ui.directorProjectId === project.id || (!ui.directorProjectId && ui.directorNodeId === project.nodeId))) ui.setSeqPreview(list);
    } catch (error) { toast(errMsg(error), "err"); }
  };

  /** 导入 .momoproject 项目包（3.4）：自动在当前画布创建导演台节点并挂载 */
  const doImportPack = async () => {
    try {
      const { importProjectPackage } = await import("../../../core/directorProjectIO");
      const r = await importProjectPackage();
      const p = r.importedProject;
      if (!p) return;
      const { useBoard } = await import("../../../core/stores/boardStore");
      const board = useBoard.getState();
      const nid = board.addNode("director", { x: 160, y: 120 }, { projectId: p.id });
      useDirector.getState().updateProject(p.id, { nodeId: nid, boardId: board.activeId });
      toast(`项目包已导入为「${p.name}」，并在画布创建了导演台节点（资产复用 ${r.assetReused} / 拷回 ${r.assetCopied}）`, "ok");
    } catch (e) {
      const msg = errMsg(e);
      if (msg !== "已取消导入") toast(`导入失败：${msg}`, "err");
    }
  };

  const doRender = () => {
    if (prepared.error) return toast(prepared.error, "err");
    if (plan.missing.length) return toast(`交付输入不完整：${plan.missing.join("；")}`, "err");
    if (project.scenes.some((s) => s.segments.some((seg) => seg.agentSource?.pending))) return toast("仍有片段等待返工，完成后才能导出", "err");
    if (!isTauri) return toast("正式成片交付需要桌面端 FFmpeg", "err");
    if (!plan.plan.clips.length) return toast("还没有可渲染的采用片段", "err");
    setAsk({
      text: (
        <div className="ds-gi-confirm">
          <b>导出 MP4 成片</b>
          <div className="ds-gi-confirm-line">预设：{EXPORT_PRESETS.find((p) => p.id === preset)?.label}（{plan.plan.width}×{plan.plan.height}）</div>
          <div className="ds-gi-confirm-line">{plan.plan.clips.length} 段 · {plan.plan.audio.length} 条音频轨 · {plan.plan.totalSec.toFixed(1)}s</div>
          <div className="ds-gi-confirm-line">保留旧成片；输出文件已存在时请使用新文件名。</div>
        </div>
      ),
      run: () => {
        void (async () => {
          setRendering(true);
          setProg({ msg: "准备渲染…" });
          const job = jobCenter.begin({ projectId: project.id, kind: "render", label: "成片导出 MP4",cancellable:true,cancelRun:()=>{renderAbortRef.current?.abort();if(renderTaskRef.current)void cancelRender(renderTaskRef.current);} });
          const id = `render_${Date.now()}`;
          renderTaskRef.current = id;
          const abort = new AbortController();
          renderAbortRef.current = abort;
          try {
            let outPath = `momo_render_${Date.now()}.mp4`;
            if (isTauri) {
              const { save } = await import("@tauri-apps/plugin-dialog");
              const picked = await save({
                title: "导出 MP4 成片",
                defaultPath: `${project.name.replace(/[\\/:*?"<>|]/g, "_")}_${preset}_${new Date().toISOString().replace(/[:.]/g, "-")}.mp4`,
                filters: [{ name: "MP4 视频", extensions: ["mp4"] }],
              });
              if (!picked || typeof picked !== "string") {
                setRendering(false);
                setProg(null);
                job.cancel();
                return;
              }
              outPath = picked;
            }
            const delivery = await renderDirectorDelivery(project.id, outPath, preset, (p) => {
              setProg(p);
              job.stage(p.msg, p.pct);
            }, id, abort.signal);
            if (delivery.status === "current") {
              job.done("成片已导出并通过媒体检查");
              toast(`成片已导出：${outPath}`, "ok");
            } else if (delivery.status === "stale") {
              job.block("渲染期间输入已变更，本次结果保留为历史版本");
              toast("项目输入已变更，已保留历史成片，请重新导出当前版本", "info");
            } else {
              const problems = delivery.quality.filter((q) => !q.passed).map((q) => q.evidence).join("；");
              job.fail(`成片媒体检查未通过：${problems}`);
              toast(`成片已保留，但媒体检查未通过：${problems}`, "err");
            }
          } catch (e) {
            if (abort.signal.aborted) {
              job.cancel();
              toast("已取消成片交付，旧成片保留", "info");
            } else {
              job.fail(errMsg(e));
              toast(`渲染失败：${errMsg(e)}`, "err");
            }
          } finally {
            setRendering(false);
            setProg(null);
            if (renderTaskRef.current === id) {
              renderTaskRef.current = null;
              renderAbortRef.current = null;
            }
          }
        })();
      },
    });
  };

  const [closedGroups,setClosedGroups]=useState<string[]>([]);
  const toggleGroup=(key:string)=>setClosedGroups(current=>current.includes(key)?current.filter(k=>k!==key):[...current,key]);

  const doProbe = async () => {
    const job = jobCenter.begin({ projectId: project.id, kind: "analyze", label: "成片质量探测" });
    try {
      const { problems } = await probeApprovedTakes(project.id, (d, t) => job.stage(`质量探测 ${d}/${t}`, (d / t) * 100));
      job.done(problems ? `发现 ${problems} 个问题` : "全部通过");
      toast(problems ? `发现 ${problems} 个问题（左侧问题列表）` : "质量检查全部通过 ✓", problems ? "info" : "ok");
    } catch (e) {
      job.fail(errMsg(e));
    }
  };

  return (
    <>
      {/* 左：素材/问题列表（点击定位播放头 = 选中片段并跳转） */}
      <DockPanel className="po-left" title={`问题（${issues.length}）`} projectId={project.id} widthKey="poLeft" width={project.studioUi?.panelWidths?.poLeft ?? 240} min={200} max={340}
        headExtra={
          <button className="st-btn sm" disabled={!view.clips.length} style={{ marginLeft: "auto" }} title="对全部采用版本做确定性体检（不自动花钱重跑）" onClick={() => void doProbe()}>
            <IcScan size={11} /> 探测
          </button>
        }
      >
        {issues.length === 0 ? (
          <div className="st-empty" style={{ paddingTop: 40 }}><IcCheck size={22} style={{ color: "var(--ok)" }} /><b>{view.clips.length ? "当前没有已知问题" : "暂无可检查的采用片段"}</b></div>
        ) : null}
        {issueGroups.map(([key,items])=>{
          const first=items[0];
          if(items.length===1)return <IssueRow key={key} issue={first} select={setSeg}/>;
          return <details key={key} className={`po-issue-group lv-${first.level}`}>
            <summary><span className="po-issue-level">{severity[first.level]}</span><span>{first.group}</span><span className="po-issue-count">{items.length} {first.group==="缺片"?"段":"项"}</span></summary>
            {items.map((issue,i)=><IssueRow key={i} issue={issue} select={setSeg}/>)}
          </details>;
        })}
      </DockPanel>

      {/* 中：监看 Stage + 时间线（Chrome） */}
      <section style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <div className="st-stage" style={{ flex: "none", height: 300, minHeight: 220 }}>
          <div className="st-panel-h">
            监看 · 成片预演
            <span className="st-hint" style={{ marginLeft: 8 }}>
              {currentClip ? `${currentClip.segment.summary.slice(0, 24)} · ${(override.inSec ?? 0).toFixed(1)}–${(override.outSec ?? currentClip.durSec).toFixed(1)}s` : "没有采用片段"}
            </span>
            <div style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
              <PostSafeToggle enabled={guides} onChange={setGuides}/>
              <button className="st-btn sm" disabled={!previewItems.length || !!prepared.error} title="按时间线顺序预演（入出点与导出同源；转场仅导出生效）" onClick={() => void previewSequence()}>
                <IcPlay size={11} /> 顺序预演
              </button>
            </div>
          </div>
          <div className="h3-monitor po-monitor">
            <div className="po-output-frame" style={{width:`min(100cqw, ${100*ratio}cqh)`,aspectRatio:ratio}}>
            {currentAsset?.kind === "video" ? (
              <video key={currentAsset.id} src={monitorUrl} controls
                style={{objectFit:view.fit==="cover"?"cover":"contain"}}
                onLoadedMetadata={e=>{e.currentTarget.currentTime=currentClip?.entry.inSec??0;}}
                onTimeUpdate={e=>{
                  const video=e.currentTarget;if(!currentClip)return;
                  const start=currentClip.entry.inSec??0,end=currentClip.entry.outSec??video.duration;
                  if(video.currentTime<start || video.currentTime>end+.02)video.currentTime=start;
                  setSample({clip:currentClip.entry.takeId,mediaTime:video.currentTime});
                }}/>
            ) : currentAsset ? (
              <img src={assetUrl(currentAsset.path)} alt="" />
            ) : (
              <div className="mon-empty">
                <IcFilmFrame size={30} />
                <b>还没有可预演的画面</b>
                <button className="st-btn sm" onClick={() => useDirector.getState().updateProject(project.id,{studioUi:{...project.studioUi,station:"h3"}})}>去生成选片</button>
              </div>
            )}
            {!!currentAsset&&activeSubs.length>0&&<div className="po-caption" style={{[subtitleStyle.position]:"10%",fontSize:`${subtitleStyle.fontPercent}cqmin`}}>{activeSubs.map(s=>wrapSubtitleText(s.text,plan.plan.width,plan.plan.height,subtitleStyle.fontPercent)).join("\n")}</div>}
            <PostSafeGuides enabled={guides} position={project.postTimeline?.subtitleStyle?.position}/>
            </div>
          </div>
        </div>
        {/* 多轨时间线（V1/T1/D1/N1/S1/A1/M1/SUB） */}
        <div style={{ flex: 1, minHeight: 0, overflow: "auto", background: "var(--studio-panel)" }}>
          {prepared.error ? <div className="st-hint" role="alert" style={{ padding: 12, color: "var(--danger)" }}>{prepared.error}</div> : <PostTimeline project={project} />}
          <AudioSetup project={project}/>
          <div style={{ display: "flex", gap: 0, borderTop: "1px solid var(--studio-border)" }}>
            {tab==="mix" && <div style={{flex:1,minWidth:0}}><AudioMixer project={project}/></div>}
            {tab==="subs" && <div style={{flex:1,minWidth:0}}><SubtitleEditor project={project} view={view} playhead={playhead} total={clock?.total??view.totalSec}/></div>}
          </div>
        </div>
      </section>

      {/* 右：属性 / 混音 / 字幕 / 导出 */}
      <DockPanel className="po-right" title="属性与交付" projectId={project.id} widthKey="poRight" width={project.studioUi?.panelWidths?.poRight ?? 300}>
        <div className="st-context" style={{ padding: "0 10px" }}>
          {(["props", "mix", "subs"] as const).map((t) => (
            <button key={t} className={`st-btn sm${tab === t ? " primary" : ""}`} onClick={() => setTab(t)}>
              {t === "props" ? "片段属性" : t==="mix"?"混音":"字幕"}
            </button>
          ))}
        </div>
        {tab === "props" && currentClip ? (
          <>
            {shotOrder && <div className="st-row" role="group" aria-label="剪辑片段顺序">
              <button type="button" className="st-btn sm" disabled={shotIndex <= 0} onClick={() => moveClip(-1)}>片段前移</button>
              <button type="button" className="st-btn sm" disabled={shotIndex < 0 || shotIndex >= shotOrder.length - 1} onClick={() => moveClip(1)}>片段后移</button>
            </div>}
            <InspectorGroup title="入出点与转场" open={!closedGroups.includes("cuts")} onToggle={()=>toggleGroup("cuts")}>
              <div className="st-row">
                <div className="st-field" style={{ flex: 1 }}>
                  <label>入点（秒）</label>
                  <NumberInput className="st-input" aria-label="入点（秒）" type="number" step="0.1" min={0} value={override.inSec ?? 0}
                    onChange={(e) => patchClipOverride(project.id, currentClip.segment.id, { inSec: Math.max(0, Number(e.target.value) || 0) })} />
                </div>
                <div className="st-field" style={{ flex: 1 }}>
                  <label>出点（秒）</label>
                  <NumberInput className="st-input" aria-label="出点（秒）" type="number" step="0.1" value={override.outSec ?? currentClip.entry.outSec ?? currentClip.entry.durationSec}
                    onChange={(e) => patchClipOverride(project.id, currentClip.segment.id, { outSec: Number(e.target.value) || currentClip.durSec })} />
                </div>
              </div>
              <div className="st-field">
                <label>与下一段的转场</label>
                <PopSelect
                  value={override.transition ?? "cut"}
                  onChange={(v) => patchClipOverride(project.id, currentClip.segment.id, { transition: v as "cut" | "fade" })}
                  triggerIcon
                  options={[opt("cut", "硬切", SI.cut), opt("fade", "交叉淡化", SI.join)]}
                />
              </div>
            </InspectorGroup>
            <InspectorGroup title="变换（进预演与 MP4）" open={!closedGroups.includes("transforms")} onToggle={()=>toggleGroup("transforms")}>
              <div className="st-row" style={{ gap: 10 }}>
                <label className="st-hint" style={{ display: "flex", gap: 5, alignItems: "center" }}>
                  <input type="checkbox" checked={!!override.flipH} onChange={(e) => patchClipOverride(project.id, currentClip.segment.id, { flipH: e.target.checked || undefined })} />
                  水平镜像
                </label>
                <label className="st-hint" style={{ display: "flex", gap: 5, alignItems: "center" }}>
                  <input type="checkbox" checked={!!override.flipV} onChange={(e) => patchClipOverride(project.id, currentClip.segment.id, { flipV: e.target.checked || undefined })} />
                  垂直镜像
                </label>
              </div>
              <div className="st-field">
                <label>旋转</label>
                <PopSelect
                  value={String(override.rotate ?? 0)}
                  onChange={(v) => patchClipOverride(project.id, currentClip.segment.id, { rotate: Number(v) as 0 | 90 | 180 | 270 })}
                  triggerIcon
                  options={[0, 90, 180, 270].map((d) => ({ value: String(d), label: d ? `${d}°` : "不旋转", icon: SI.rotate }))}
                />
              </div>
            </InspectorGroup>
            <InspectorGroup title="原声" open={!closedGroups.includes("audio")} onToggle={()=>toggleGroup("audio")}>
              <div className="st-field">
                <label>片段原声音量（{Math.round((override.volume ?? 1) * 100)}%）</label>
                <input type="range" min={0} max={1.5} step={0.05} value={override.volume ?? 1} style={{...({ width: "100%" }), backgroundSize: `${Math.max(0, Math.min(100, (Number(override.volume ?? 1) - Number(0)) / (Number(1.5) - Number(0) || 1) * 100))}% var(--sp-1), 100% var(--sp-1)`}}
                  onChange={(e) => patchClipOverride(project.id, currentClip.segment.id, { volume: Number(e.target.value) })} />
              </div>
              <label className="st-hint" style={{ display: "flex", gap: 5, alignItems: "center" }}>
                <input type="checkbox" checked={!!override.muted} onChange={(e) => patchClipOverride(project.id, currentClip.segment.id, { muted: e.target.checked || undefined })} />
                静音本段原声
              </label>
            </InspectorGroup>
          </>
        ) : null}
        {tab === "props" && !currentClip ? <div className="st-empty"><b>时间线还没有片段</b></div> : null}

        <div className="st-group open">
          <div className="st-group-h" style={{ cursor: "default" }}>交付导出 <StudioHelp label="MP4 交付说明">MP4 使用时间线的入出点、转场、镜像与旋转、音量和字幕。每段都须采用有效视频，缺片或待返工会阻止交付。每次导出分别保留成片及其来源版本。</StudioHelp></div>
          <div className="st-group-b">
            <div className="st-field">
              <label>输出预设</label>
              <PopSelect
                value={preset}
                triggerIcon
                options={EXPORT_PRESETS.map((p) => ({ value: p.id, label: p.label, icon: <IcVideo size={14} /> }))}
                onChange={(v) => setPreset(String(v))}
              />
            </div>
            <span className="st-hint">{browserDraft
              ? `${draftSize.width}×${draftSize.height} · ${previewItems.length} 段 · ${view.totalSec.toFixed(2)}s`
              : `${plan.plan.width}×${plan.plan.height} · ${plan.plan.clips.length} 段 · ${plan.plan.totalSec.toFixed(2)}s`}</span>
            {browserDraft ? (
              browserProgress ? <div className="st-row">
                <span className="st-hint" role="status">{browserProgress}</span>
                <button className="st-btn sm" onClick={() => browserAbort.current?.abort()}>取消粗剪导出</button>
              </div> : <>
                <button className="st-btn primary" onClick={() => void makeBrowserDraft()}><IcDownload size={13} /> 导出粗剪 WebM</button>
                <span className="st-hint">WebM 保留裁切、硬切和视频原声。带字幕、配乐或特效的完整 MP4 可在桌面版导出。</span>
              </>
            ) : rendering ? (
              <div className="st-row">
                <span className="st-hint" style={{ flex: 1 }}><IcLoading size={12} /> {prog?.msg}{prog?.pct !== undefined ? ` ${Math.round(prog.pct)}%` : ""}</span>
                <button className="st-btn sm" title="取消渲染（不影响已有成片）" onClick={() => {
                  renderAbortRef.current?.abort();
                  if (renderTaskRef.current) void cancelRender(renderTaskRef.current).catch((e) => toast(errMsg(e), "err"));
                }}>
                  <IcStop size={11} />
                </button>
              </div>
            ) : (
              <button className="st-btn primary" onClick={doRender}>
                <IcDownload size={13} /> 导出 MP4
              </button>
            )}
            <details><summary>项目包与剪辑工具</summary>
            <button className="st-btn sm" title="导入 .momoproject 项目包（资产按指纹去重复用；自动在画布创建导演台节点挂载）" onClick={() => void doImportPack()}>
              <IcFolder size={12} /> 导入项目包
            </button>
            <button
              className="st-btn sm"
              title="探测本机 ffmpeg（正式渲染引擎）"
              onClick={async () => {
                const r = await locateFfmpeg();
                setFfOk(!!r.ffmpeg);
                toast(r.ffmpeg ? `ffmpeg 已就绪：${r.ffmpeg}` : "未找到 ffmpeg——winget install ffmpeg，或在设置里指定路径", r.ffmpeg ? "ok" : "err");
              }}
            >
              {ffOk === true ? <IcCheck size={12} /> : ffOk === false ? <IcWarn size={12} /> : <IcScan size={12} />}
              {ffOk === true ? " ffmpeg 就绪" : ffOk === false ? " ffmpeg 缺失" : " 检测 ffmpeg"}
            </button>
            {isTauri ? (
              <button className="st-btn sm" title="导出 .momoproject 项目包（项目数据 + 素材 + 模板，不含 API Key）"
                onClick={() => void exportProjectPackage(project).then((r) => toast(`项目包已导出：${r.dir}`, "ok")).catch((e) => toast(errMsg(e), "err"))}>
                <IcFolder size={12} /> 项目包
              </button>
            ) : null}
            {isTauri && <div className="st-row" style={{flexWrap:"wrap"}}><button className="st-btn sm" disabled={exportBusy} onClick={()=>void exportEditor("premiere")}>{exportBusy?"导出中…":"PR 工程"}</button><button className="st-btn sm" disabled={exportBusy} onClick={()=>void exportEditor("jianying")}>剪映草稿</button><button className="st-btn sm" disabled={exportBusy} onClick={()=>void chooseEditingPython().catch(e=>toast(errMsg(e),"err"))}>剪映环境</button></div>}
            </details>
          </div>
        </div>
        {(project.deliveries?.length || project.exportAssetId) ? <div className="st-group open">
          <div className="st-group-h" style={{ cursor: "default" }}>成片版本</div>
          <div className="st-group-b">
            <span className="st-hint" role="status" style={{ color: deliveryCurrent ? "var(--ok)" : "var(--warn)" }}>
              {deliveryCurrent ? "当前成片已通过媒体检查" : "旧成片已过期或尚未校验，请重新导出当前版本"}
            </span>
            {(project.deliveries ?? []).map((delivery) => {
              const asset = assets.find((a) => a.id === delivery.assetId);
              const status = delivery.status === "failed" ? "检查未通过" : delivery.status === "current" && delivery.assetId === project.exportAssetId && deliveryCurrent ? "当前版本" : "历史版本 · 已过期";
              return <button key={delivery.id} className="st-btn sm" disabled={!asset} title={delivery.quality.map((q) => `${q.passed ? "通过" : "未通过"} ${q.rule}：${q.evidence}`).join("\n")}
                onClick={() => asset && useUi.getState().setSeqPreview([{ url: assetUrl(asset.path) }])}>
                <IcPlay size={11} /> {new Date(delivery.createdAt).toLocaleString()} · {status}
              </button>;
            })}
            {!project.deliveries?.length && project.exportAssetId ? <button className="st-btn sm" onClick={() => {
              const asset = assets.find((a) => a.id === project.exportAssetId);
              if (asset) useUi.getState().setSeqPreview([{ url: assetUrl(asset.path) }]);
            }}><IcPlay size={11} /> 查看旧版成片</button> : null}
          </div>
        </div> : null}
      </DockPanel>

      {ask ? (
        <AskCard
          text={ask.text}
          okText="开始导出"
          onCancel={() => setAsk(null)}
          onConfirm={() => {
            const run = ask.run;
            setAsk(null);
            run();
          }}
        />
      ) : null}
    </>
  );
}
