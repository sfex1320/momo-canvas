import { aspectRatio, closestTier, frameAtShortEdge, frameTiers, projectAspects, projectFps, projectFrame } from "../../core/studio/projectFrame";
import { NumberInput } from "../../ui/NumberInput";
import { useComfy } from "../../core/stores/comfyStore";
import { nextStudioStep } from "../../core/studio/nextStep";
import { projectDisplayName } from "../../core/studio/projectDisplay";
import { emptyProjectIds, isPristineEmptyProject, projectRetentionReason } from "../../core/studio/projectEmpty";
/** 导演台共用项目与当前片段。制作工位、创作工具和项目工具分别导航。 */
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import "../director/director.css"; // SegmentRefEditor / AskCard 等复用组件的既有样式
import "./studio.css";
import { useUi } from "../../core/stores/uiStore";
import { useDirector } from "../../core/stores/directorStore";
import { useAssets } from "../../core/stores/assetStore";
import { useSettings } from "../../core/stores/settingsStore";
import { useDirectorCtx } from "../../core/directorContext";
import { projectProgress } from "../../core/directorEngine";
import { buildObjectIndex, breadcrumbFor } from "../../core/studio/objectIndex";
import { studioUiOf } from "../../core/studio/studioStore";
import { useAgentProposals } from "../../core/studio/agentGateway";
import { useJobCenter } from "../../core/studio/jobCenter";
import { JobCenterPanel, JobStrip } from "./shared/JobCenter";
import { ErrorBoundary } from "../../ui/ErrorBoundary";
import { AskCard } from "../director/AskCard";
import { PopSelect } from "../../ui/PopSelect";
import { acceptDirectorDrop, directorDropKind } from "../director/projectDrop";
import { importDroppedEntries } from "../../core/studio/dropImport";
import { bindProjectFolderFlow, checkWorkspace, unbindProjectFolder } from "../../core/studio/projectWorkspace";
import {
  IcClose, IcBrain, IcLibrary, IcUsers, IcBrush, IcClapper, IcMusic, IcFilmCut, IcFilmFrame,
  IcGallery, IcActivity, IcGear, IcArrowR, IcFolder, IcTrash,
} from "../../ui/icons";
import type { DirectorProject, StudioStation, StudioToolKey } from "../../core/types";

/** 工位键：七个主工位 + 3D 预演（导航底部共享工具，全屏工位呈现） */
type StationKey = StudioStation | "previz";
import { SegmentWriter } from "./scripts/SegmentWriter";
import { ScriptLibraryStation } from "./scripts/ScriptLibraryStation";
// 3.4 主包拆分：重工位全部按需加载（3D three.js / 成片时间线 / MV 波形逻辑都在页面内部）
const CharacterLibraryStation = lazy(() => import("./characters/MaterialStation").then((m) => ({ default: m.MaterialStation })));
const ImageStudioStation = lazy(() => import("./image/ImageStudioStation").then((m) => ({ default: m.ImageStudioStation })));
const H3Station = lazy(() => import("./h3/H3Station").then((m) => ({ default: m.H3Station })));
const MVStation = lazy(() => import("./mv/MVStation").then((m) => ({ default: m.MVStation })));
const PostStation = lazy(() => import("./post/PostStation").then((m) => ({ default: m.PostStation })));
const PrevizStation = lazy(() => import("./previz/PrevizStation").then((m) => ({ default: m.PrevizStation })));
type StationLink = { key: StationKey; label: string; icon: React.ReactNode; desc: string };
const production: StationLink[] = [
  { key: "scripts", label: "剧本库", icon: <IcLibrary size={20} />, desc: "草稿 · 正式剧本 · 版本 · 送入项目" },
  { key: "characters", label: "素材定义", icon: <IcUsers size={20} />, desc: "人物 · 场景 · 道具 · 参考与音色" },
  { key: "director", label: "分段编写", icon: <IcBrain size={20} />, desc: "分镜内容、动作与声音" },
  { key: "previz", label: "3D 预演", icon: <IcFilmFrame size={20} />, desc: "布景、关键帧与白模导出" },
  { key: "h3", label: "生成选片", icon: <IcClapper size={20} />, desc: "整理分镜 · 生成画面 · 对比选片" },
  { key: "post", label: "初剪交付", icon: <IcFilmCut size={20} />, desc: "多轨时间线 · 质检 · 预演 · 导出" },
];
const creativeTools: StationLink[] = [
  { key: "image", label: "AI 制图", icon: <IcBrush size={20} />, desc: "生成、编辑图片与入库" },
  { key: "mv", label: "AI MV", icon: <IcMusic size={20} />, desc: "按音乐节拍编排片段" },
];

const TOOLS: Array<{ key: StudioToolKey; label: string; icon: React.ReactNode; desc: string }> = [
  { key: "assets", label: "资产库", icon: <IcGallery size={20} />, desc: "全部参考与生成素材" },
  { key: "jobs", label: "任务中心", icon: <IcActivity size={20} />, desc: "生成 / 提取 / 渲染 / 分析" },
  { key: "engine", label: "ComfyUI", icon: <IcGear size={20} />, desc: "服务地址 / 工作流模板管理 / 显存清理（设置 → ComfyUI）" },
];

type DockView = "left" | "main" | "right";
const dockViews: DockView[] = ["left", "main", "right"];
const dockLabels: Partial<Record<StationKey, Record<DockView, string>>> = {
  scripts: { left: "剧本列表", main: "正文与分镜", right: "结构检查" },
  h3: { left: "片段列表", main: "监看", right: "检查器" },
  post: { left: "问题列表", main: "时间线", right: "属性与交付" },
  image: { left: "历史与预设", main: "制图", right: "结果与版本" },
  mv: { left: "MV 项目", main: "编排", right: "区间" },
};

export function StudioShell({ project, editing = false }: { project: DirectorProject; editing?: boolean }) {
  const close = () => useUi.getState().setDirectorOpen(false);
  const updateProject = useDirector((s) => s.updateProject);
  const ctxSegId = useDirectorCtx((s) => s.segId);
  const setSeg = useDirectorCtx((s) => s.setSeg);
  const comfyHost = useSettings((s) => s.settings.comfy.host);
  const templates=useComfy(s=>s.templates);
  const remoteConfigured=useSettings(s=>s.settings.models.defaults.image?.startsWith("codex-membership")||s.settings.models.providers.some(p=>(p.models.image?.models.length??0)>0||(p.models.video?.models.length??0)>0));
  const chatReady = useSettings((s) => s.settings.models.defaults.chat?.startsWith("codex-membership")||s.settings.models.providers.some(p => (p.models.chat?.models.length ?? 0) > 0));
  const pendingProposals = useAgentProposals((s) => s.proposals.filter((p) => p.projectId === project.id && p.status === "pending").length);

  const ui = project.studioUi ?? studioUiOf(project.id);
  const station: StationKey = ui.station ?? "h3";
  const previzOn = station === "previz";
  const [dock, setDock] = useState<{ scope: string; view: DockView } | null>(null);
  const scope = `${project.id}:${station}`;
  const dockView = dock?.scope === scope ? dock.view : "main";
  const labels = dockLabels[station];
  const [settingsOpen, setSettingsOpen] = useState(false);

  // 全局选中片段写回 studioUi（跨会话恢复）；打开时恢复上次选中
  useEffect(() => {
    if (ctxSegId && ui.segId !== ctxSegId && project.scenes.some((s) => s.segments.some((g) => g.id === ctxSegId)))
      updateProject(project.id, { studioUi: { ...ui, segId: ctxSegId } }); // 跨项目打开时全局 segId 可能来自别的项目，先验证归属
  }, [ctxSegId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (ui.segId && !useDirectorCtx.getState().segId) setSeg(ui.segId);
  }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // 3.5 P1（§11.5）：工作区校验不只发生在项目切换——首次打开导演台（恢复持久化项目的绑定）与
  // 窗口重新聚焦（目录可能刚重新上线）都检查；离线只标 missing 不清数据，上线顺手补清理待删 manifest。
  useEffect(() => {
    void checkWorkspace(project.id);
    const onFocus = () => void checkWorkspace(project.id);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [project.id]);

  const index = useMemo(() => buildObjectIndex(project), [project]);
  const crumb = breadcrumbFor(index, ctxSegId);
  const progress = projectProgress(project);
  const nextStep = nextStudioStep(project);
  const localConfigured=!!comfyHost&&project.recipes.some(r=>r.templateId&&templates.some(t=>t.id===r.templateId));
  const engineOk=remoteConfigured||localConfigured;

  const go = (key: StationKey) => {
    setSettingsOpen(false);
    setDock(null);
    updateProject(project.id, { studioUi: { ...ui, station: key } });
  };

  /* 拖拽导入（全工位生效）：资源管理器的资产册目录 / 剧本 / 图片·视频·音频直接拖进内容区 */
  const [dropHot, setDropHot] = useState(false);
  const [dropType,setDropType]=useState<"files"|"assets">("files");
  const onContentDragOver = (e: React.DragEvent) => {
    const type=directorDropKind(e.dataTransfer);
    if(!type)return;
    setDropType(type);
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    setDropHot(true);
  };
  const onContentDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDropHot(false);
  };
  const onContentDrop = (e: React.DragEvent) => {
    if(!directorDropKind(e.dataTransfer))return;
    e.stopPropagation();
    e.preventDefault();
    setDropHot(false);
    void acceptDirectorDrop(project.id,e.dataTransfer,station==="scripts");
  };

  /* 粘贴上传（全工位）：复制的图片/视频/音频/剧本文件直接入链；纯文本粘贴不劫持（剧本库工位自己收正文） */
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      const cd = e.clipboardData;
      if (!cd) return;
      const files = Array.from(cd.files ?? []).filter(f => station !== "scripts" || !/\.(md|txt|json)$/i.test(f.name));
      if (!files.length) return;
      e.preventDefault();
      void importDroppedEntries(
        project.id,
        files.map((f) => ({ file: f, rel: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name })),
        { autoSendScripts: station === "scripts" },
      );
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [project.id, station]);

  const onTool = (key: StudioToolKey) => {
    if (key === "assets") return useAssets.getState().setOpen(true);
    if (key === "jobs") return useJobCenter.getState().setPanelOpen(true);
    // 引擎状态 → 设置的 ComfyUI 页（服务地址 / 模板管理器 / 显存清理都在那里）
    if (key === "engine") return useUi.getState().openSettings("comfy");
  };

  return (
    <div className="director-studio studio3" data-project-id={project.id}>
      {/* 顶栏（§4.3）：项目 / 面包屑 / 保存状态 / 引擎状态 / 任务条 / 导出 / 关闭。
          全屏工位层盖住了壳的自定义标题栏，这里必须自带拖动区才能拖动窗口 */}
      <header className="st-header" data-tauri-drag-region>
        <strong className="st-brand" data-tauri-drag-region><IcClapper size={19} /> {editing ? "剪辑时间线" : "导演台"}</strong>
        {/* 3.5 P0：剧本项目切换器——切换整个 DirectorProject（角色/H3/MV/时间线/资产全隔离） */}
        {editing ? <span>{project.name}</span> : <ProjectSwitcher current={project} />}
        <span className="st-crumb" data-tauri-drag-region title="当前对象：项目 / 场景 / 片段">
          {crumb.length ? (
            <>
              {crumb.map((c, i) => (
                <span key={i} style={{ display: "inline-flex", gap: 4 }}>
                  {i > 0 ? <i data-tauri-drag-region>/</i> : null}
                  <b data-tauri-drag-region>{c}</b>
                </span>
              ))}
            </>
          ) : (
            <b data-tauri-drag-region>{progress.total ? `已采用 ${progress.approved}/${progress.total} 片段` : "尚无片段"}</b>
          )}
        </span>
        <div className="st-head-right">
          <JobStrip />
          {!editing && (station !== nextStep.station || (nextStep.segmentId && nextStep.segmentId !== ctxSegId)) &&
            <button className="st-btn st-next-step" title={nextStep.hint} onClick={() => { if (nextStep.segmentId) setSeg(nextStep.segmentId); go(nextStep.station); }}>{nextStep.label}<IcArrowR size={14}/></button>}
          <button className={`st-iconbtn${settingsOpen ? " on" : ""}`} title="项目设置" aria-label="项目设置" aria-expanded={settingsOpen} aria-controls="studio-project-settings" onClick={() => setSettingsOpen((v) => !v)}>
            <IcGear size={17} />
          </button>
          <button className="st-iconbtn" title="关闭制片工作站" aria-label="关闭" onClick={close}>
            <IcClose size={18} />
          </button>
        </div>
      </header>

      {settingsOpen ? <section id="studio-project-settings" className="st-project-settings" aria-label="项目设置">
        <div className="st-settings-field">
          <label htmlFor="studio-project-name">项目名</label>
          <input id="studio-project-name" className="st-input" value={project.name} onChange={(e) => updateProject(project.id, { name: e.target.value })} placeholder="未命名项目" />
        </div>
        <div className="st-settings-field"><span>项目画幅与输出</span><VideoSpecDefaultsControl project={project} /></div>
        <div className="st-settings-field"><span>项目文件夹</span><WorkspaceBindButton project={project} /></div>
        <div className="st-settings-field"><span>模型状态</span><div className="st-model-status">
          <span className="st-saved"><span className={`st-dot${engineOk ? "" : " off"}`} />{remoteConfigured ? "生成模型已配置" : localConfigured ? "本地配方已配置" : "待配置生成模型"}</span>
          <span className="st-saved"><span className={`st-dot${chatReady ? "" : " off"}`} />{chatReady ? "对话模型已配置" : "待配置对话模型"}</span>
        </div></div>
      </section> : null}

      <div className="st-body">
        <nav className="st-nav" aria-label="工位导航">
          {(editing ? [["剪辑流程", production.filter(link => link.key === "h3" || link.key === "post")]] as const
            : [["制作流程", production], ["创作工具", creativeTools]] as const).map(([name, links]) =>
            <div className="st-nav-group" role="group" aria-label={name} key={name}>
              <span className="st-nav-heading" aria-hidden="true">{name}</span>
              {links.map((s) => (
                <button
                  key={s.key}
                  className={`st-nav-item${station === s.key ? " on" : ""}`}
                  title={`${s.label} — ${s.desc}`}
                  aria-label={s.label}
                  aria-description={s.key === "post" && progress.missing ? `${progress.missing} 个片段缺片` : s.key === "director" && pendingProposals ? `${pendingProposals} 项待处理` : undefined}
                  aria-current={station === s.key}
                  onClick={() => go(s.key)}
                >
                  {s.icon}
                  <span className="st-nav-label">{s.label}</span>
                  {s.key === "director" && pendingProposals ? <span className="st-badge">{pendingProposals}</span> : null}
                  {s.key === "post" && progress.missing ? (
                    <span className="st-badge" title={`缺片 ${progress.missing} 个片段`}>
                      {progress.missing}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          )}
          <div className="st-nav-gap" />
          <div className="st-nav-group" role="group" aria-label="项目工具">
            <span className="st-nav-heading" aria-hidden="true">项目工具</span>
            {TOOLS.map((t) => (
              <button
                key={t.key}
                className="st-nav-item"
                title={`${t.label} — ${t.desc}`}
                onClick={() => onTool(t.key)}
              >
                {t.icon}
                <span className="st-nav-label">{t.label}</span>
                {t.key === "jobs" ? <JobsBadge /> : null}
              </button>
            ))}
          </div>
        </nav>

        {/* 工位内容：单一入口（§3.2）；ErrorBoundary 兜底——任何工位渲染异常只坏本区，不再整窗白屏 */}
        <main className="st-content" data-dock-view={labels ? dockView : undefined} onDragOver={onContentDragOver} onDragLeave={onContentDragLeave} onDrop={onContentDrop}>
          {labels && <div className="st-dock-switch" role="group" aria-label="工位面板">
            {dockViews.map(view => <button key={view} type="button" data-view={view}
              aria-pressed={view === dockView} onClick={() => setDock({ scope, view })}>{labels[view]}</button>)}
          </div>}
          <ErrorBoundary key={`${project.id}:${station}`} name="工位">
            {station === "director" ? <SegmentWriter project={project} /> : null}
            {station === "scripts" ? <ScriptLibraryStation project={project} /> : null}
            <Suspense fallback={<div className="st-loading">正在加载工位…</div>}>
              {station === "characters" ? <CharacterLibraryStation project={project} /> : null}
              {station === "image" ? <ImageStudioStation project={project} /> : null}
              {station === "h3" ? <H3Station project={project} index={index} /> : null}
              {station === "mv" ? <MVStation project={project} /> : null}
              {station === "post" ? <PostStation project={project} /> : null}
              {previzOn ? <PrevizStation project={project} /> : null}
            </Suspense>
          </ErrorBoundary>
          {dropHot ? (
            <div className="st-drop-hint">
              <b>{dropType==="assets"?"接入项目参考":"松手导入"} · {project.name}</b>
              {dropType==="files"&&<span>剧本进剧本库，散装素材按分段编号绑定；其余作为项目参考。</span>}
            </div>
          ) : null}
        </main>
      </div>
      <JobCenterPanel />
    </div>
  );
}

/** 项目文件夹绑定（3.5 P2）：选目录 → 确定性扫描 → 预演确认（含与已有片段的冲突预演）→ 绑定即导入；已绑定时显示状态/解除 */
function WorkspaceBindButton({ project }: { project: DirectorProject }) {
  const [scan, setScan] = useState<Awaited<ReturnType<typeof bindProjectFolderFlow>>>(null);
  const w = project.workspace;
  const doBind = async () => {
    const r = await bindProjectFolderFlow(project.id);
    if (r) setScan(r);
  };
  return (
    <>
      {w ? (
        <span
          className="st-hint"
          data-tauri-drag-region
          title={`已绑定：${w.rootPath}（${w.status === "ready" ? "就绪" : w.status === "missing" ? "目录离线——产物暂回托管" : w.status}）；Take 写入 分段资产库/NN_标题/Takes/，成片写入 成片/`}
          style={{ display: "inline-flex", alignItems: "center", gap: 4, maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
        >
          <IcFolder size={14} /> {w.rootPath.split(/[\\/]/).pop()}
          {w.status === "missing" ? "（离线）" : ""}
          <button
            className="st-iconbtn"
            style={{ width: 18, height: 18 }}
            title="解除项目文件夹绑定（产物文件保留在原处；.momo/project.json 一并清理，该目录之后可绑定新项目）"
            onClick={(e) => {
              e.stopPropagation();
              void unbindProjectFolder(project.id);
            }}
          >
            <IcClose size={11} />
          </button>
        </span>
      ) : (
        <button className="st-btn sm ghost" title="绑定项目文件夹：自动扫描（完整剧本/双语分段/资产册/分段资产库）→ 预演确认 → 导入项目并路由产物落盘（不绑定为 AppData 托管）" onClick={() => void doBind()}>
          绑定文件夹
        </button>
      )}
      {scan ? (
        <AskCard
          danger={!!scan.conflict}
          text={
            <>
              <b>{scan.conflict ? "绑定并导入（目录与当前项目片段冲突）" : "绑定并导入项目文件夹"}</b>
              <div className="st-hint" style={{ marginTop: 4 }}>{scan.scan.rootPath}</div>
              <div className="st-hint">扫描结果：{scan.scan.summary}</div>
              {scan.conflict ? (
                <>
                  {scan.conflict.notes.map((n, i) => (
                    <div className="st-hint" key={i} style={i === 0 ? { marginTop: 4, color: "var(--warn)" } : { marginTop: 2 }}>
                      {i === 0 ? "⚠ " : "· "}
                      {n}
                    </div>
                  ))}
                </>
              ) : (
                <div className="st-hint" style={{ marginTop: 4 }}>
                  确认后写入 .momo/project.json 并绑定；自动扫描到的完整剧本、双语分段（英文直录 + 中文配对）、资产册会立即导入项目，
                  Take/成片等产物按目录规范物理落盘。内容没变时重复绑定不会重复导入。
                </div>
              )}
            </>
          }
          okText={scan.conflict ? "覆盖导入" : "绑定"}
          onConfirm={() => {
            void scan.apply(scan.conflict ? "overwrite" : "auto");
            setScan(null);
          }}
          onCancel={() => setScan(null)}
        >
          {scan.conflict ? (
            <div className="st-row" style={{ marginTop: 6 }}>
              <button
                className="st-btn sm ghost"
                onClick={() => {
                  void scan.apply("merge");
                  setScan(null);
                }}
              >
                合并导入（保留现有片段，只补剧本库与资产册）
              </button>
            </div>
          ) : null}
        </AskCard>
      ) : null}
    </>
  );
}

/** 项目生成和初剪共享画幅、像素与帧率。 */
function VideoSpecDefaultsControl({ project }: { project: DirectorProject }) {
  const updateProject = useDirector((s) => s.updateProject);
  const d = project.videoSpecDefaults ?? {};
  const frame=projectFrame(project),ratio=aspectRatio(project.aspect);
  function commitFrame(aspect:string,short:number,label?:string) {
    const size=frameAtShortEdge(aspect,short);
    if(Math.max(size.width,size.height)>8192 || size.width*size.height>20_000_000 || Math.min(size.width,size.height)<16){
      useUi.getState().toast("尺寸须在 16 至 8192 像素之间，总像素须在 20 MP 以内","err");return;
    }
    updateProject(project.id,{aspect,resolutionMP:size.width*size.height/1e6,videoSpecDefaults:{...d,linkedOutput:true,resolution:{label:label??closestTier(short),...size}}});
  }
  const short=Math.min(frame.width,frame.height);
  const select=(name:string,value:string,items:string[],choose:(v:string)=>void)=><label>{name}<PopSelect value={value} title={name} aria-label={name} options={items.map(v=>({value:v,label:v}))} onChange={choose}/></label>;
  return <div className="st-frame-spec">
    {select("画幅",project.aspect,[...new Set([...(projectAspects.includes(project.aspect)?[]:[project.aspect]),...projectAspects])],a=>commitFrame(a,short))}
    {select("分辨率",frameTiers[frame.label]===short?frame.label:"自定义",[
      ...(frameTiers[frame.label]===short?[]:["自定义"]),...Object.keys(frameTiers)],label=>{if(frameTiers[label])commitFrame(project.aspect,frameTiers[label],label);})}
    {(["width","height"] as const).map(k=><label key={k}>{k==="width"?"宽 px":"高 px"}<NumberInput className="st-input" aria-label={k==="width"?"输出宽度":"输出高度"} min={16} max={8192} step={2} value={frame[k]}
      onBlur={e=>{const v=e.currentTarget.valueAsNumber;if(Number.isFinite(v)&&v!==frame[k])commitFrame(project.aspect,v/(k==="width"?Math.max(1,ratio):Math.max(1,1/ratio)));}} /></label>)}
    {select("帧率",String(projectFps(project)),[...new Set([String(projectFps(project)),"24","25","30","50","60"])],v=>updateProject(project.id,{videoSpecDefaults:{...d,linkedOutput:true,fps:Number(v)}}))}
    {select("默认段长（秒）",String(d.durationSec??12),[...new Set([String(d.durationSec??12),"5","8","10","12","15"])],v=>updateProject(project.id,{videoSpecDefaults:{...d,durationSec:Number(v)}}))}
    <small>宽高按画幅联动。初剪默认跟随项目；生成时片段规格优先，远程模型采用支持的档位。</small>
  </div>;
}

/** 剧本项目切换器（3.5 P0）：按 projectId 整体切换；清全局选中态防串项目；在途批量先确认。
 *  切换只走 doSwitch 一个函数（普通分支与确认分支共用——不重复写状态、不重复 toast、不竞态）。 */
function ProjectSwitcher({ current }: { current: DirectorProject }) {
  const projects = useDirector((s) => s.projects);
  const [showEmpty, setShowEmpty] = useState(false);
  const assets = useAssets(s => s.items);
  const trash = useAssets(s => s.trash);
  const assetsLoaded = useAssets(s => s.loaded);
  const jobs = useJobCenter(s => s.jobs);
  const busyIds = jobs.filter(j => ["planned", "prechecking", "queued", "running", "reviewing"].includes(j.status)).map(j => j.projectId ?? "");
  const allAssets = [...assets, ...trash];
  const isEmptyDraft = (p: DirectorProject) => assetsLoaded && isPristineEmptyProject(p, allAssets, busyIds);
  const cleanupIds = assetsLoaded ? emptyProjectIds(projects, allAssets, [current.id, ...busyIds]) : [];
  const [confirmRemove,setConfirmRemove]=useState<string|null>(null);
  const archived=useDirector(s=>s.archived);
  const [cleanupPreview, setCleanupPreview] = useState<string[] | null>(null);
  const others = projects.filter((p) => p.id !== current.id && (showEmpty || !isEmptyDraft(p)));
  const hiddenCount = projects.filter(p => p.id !== current.id && isEmptyDraft(p)).length;
  const option = (p: DirectorProject) => ({ value: p.id, label: projectDisplayName(p), desc: `${p.scenes.reduce((n,s)=>n+s.segments.length,0)} 个片段 · ${new Date(p.updatedAt).toLocaleDateString('zh-CN')}`, icon: <IcFilmFrame size={14} /> });
  const [confirmSwitch, setConfirmSwitch] = useState<{ target: string; run: () => void } | null>(null);
  const doSwitch = (target: DirectorProject) => {
    // 全局选中态清空：segId/takeId/对比全部属于旧项目，绝不能带进新项目
    const ctx = useDirectorCtx.getState();
    ctx.setSeg(null);
    ctx.setCompare(null);
    useUi.setState({ directorProjectId: target.id, directorNodeId: target.nodeId || null });
    useUi.getState().toast?.(`已切换到「${projectDisplayName(target)}」`, "ok");
    // §7-5：加载新项目 workspace 并校验目录（离线只标状态不清数据）
    void checkWorkspace(target.id);
  };
  const switchTo = (id: string) => {
    if (id === current.id) return;
    const target = projects.find((p) => p.id === id);
    if (!target) return;
    // 在途批量：AskCard 确认（继续后台跑/取消后切）——结果按原 projectId 写回原项目，不丢
    const busyRunning = useJobCenter.getState().jobs.some((j) => j.projectId === current.id && ["queued", "running", "prechecking"].includes(j.status));
    if (busyRunning) {
      setConfirmSwitch({ target: projectDisplayName(target), run: () => doSwitch(target) });
      return;
    }
    doSwitch(target);
  };
  function newProject(){doSwitch(useDirector.getState().createProject("",""));}
  function removeCurrent(){
    const id=confirmRemove;setConfirmRemove(null);
    if(!id || id!==current.id)return;
    const activeJobs=useJobCenter.getState().jobs.some(j=>j.projectId===id&&["planned","prechecking","queued","running","reviewing"].includes(j.status));
    if(activeJobs){useUi.getState().toast("此项目有在途任务，结束后可移除。","info");return;}
    const state=useDirector.getState();
    if(!state.getById(id))return;
    const next=state.projects.find(p=>p.id!==id);
    if(next)doSwitch(next);
    else {useDirectorCtx.getState().setSeg(null);useDirectorCtx.getState().setCompare(null);}
    state.archiveProject(id);
    useUi.getState().toast("项目已移至已移除项目","ok",{label:"撤销移除",run:()=>{
      const restored=useDirector.getState().restoreArchived(id);
      if(restored)doSwitch(restored);
    }});
  }
  const cleanEmptyProjects = () => {
    // 确认期间可能有后台导入或生成；只处理预演过且此刻仍为空的项目。
    const state = useDirector.getState(), assetState = useAssets.getState();
    if (!assetState.loaded) return setCleanupPreview(null);
    const busy = useJobCenter.getState().jobs.filter(j => ["planned", "prechecking", "queued", "running", "reviewing"].includes(j.status)).map(j => j.projectId ?? "");
    const eligible = new Set(emptyProjectIds(state.projects, [...assetState.items, ...assetState.trash], [current.id, ...busy]));
    const ids = (cleanupPreview ?? []).filter(id => eligible.has(id));
    for (const id of ids) state.archiveProject(id);
    setCleanupPreview(null);
    useUi.getState().toast(`已将 ${ids.length} 个空项目移入归档${ids.length !== cleanupPreview?.length ? "；已变化的项目已保留" : ""}`, "ok", ids.length ? {
      label: "撤销清理",
      run: () => {
        let restored = 0;
        for (const id of ids) {
          const latest = useDirector.getState();
          const archived = latest.archived.find(p => p.id === id);
          if (!archived || latest.projects.some(p => p.id === id)) continue;
          if(latest.restoreArchived(id))restored++;
        }
        useUi.getState().toast(`已恢复 ${restored} 个项目`, "ok");
      },
    } : undefined);
  };
  return (
    <>
      <PopSelect
        value={current.id}
        triggerIcon
        title={`切换项目 · ${others.length + 1} 个`} aria-label="项目菜单"
        options={[
          {value:"__new",label:"新建项目",icon:<IcFolder size={14}/>},
          option(current),
          ...others.map(option),
          ...(hiddenCount ? [{ value: "__empty", label: showEmpty ? "收起空项目" : `显示 ${hiddenCount} 个空项目`, desc: "空项目保留，可随时继续编辑", icon: <IcFolder size={14} /> }] : []),
          {value:"__remove",label:"移除当前项目…",icon:<IcTrash size={14}/>,disabled:busyIds.includes(current.id)},
          ...(archived.length?[{value:"__archives",label:"已移除项目",desc:"选择项目以恢复",children:archived.map(p=>({...option(p),value:"restore:"+p.id}))}]:[]),
          { value: "__cleanup", label: "清理空项目…", desc: assetsLoaded ? `${cleanupIds.length} 个可清理 · 保留当前项目` : "正在读取素材，请稍候", icon: <IcTrash size={14} />, disabled: !assetsLoaded },
        ]}
        onChange={(v) => v === "__empty" ? setShowEmpty(s => !s) : v === "__cleanup" ? setCleanupPreview(cleanupIds) : v==="__new" ? newProject() : v==="__remove" ? setConfirmRemove(current.id) : String(v).startsWith("restore:") ? (()=>{const restored=useDirector.getState().restoreArchived(String(v).slice(8));if(restored)doSwitch(restored);})() : switchTo(String(v))}
      />
      <button type="button" className="st-iconbtn" title="新建项目" aria-label="新建项目" onClick={newProject}><span aria-hidden="true">＋</span></button>
      {confirmRemove?<AskCard text={<p>移除「{projectDisplayName(current)}」？你可以在项目菜单的「已移除项目」中恢复它。</p>}
        okText="移除项目" danger onConfirm={removeCurrent} onCancel={()=>setConfirmRemove(null)}/>:null}
      {cleanupPreview ? <AskCard
        text={<><p>{cleanupPreview.length ? `将 ${cleanupPreview.length} 个未命名空项目移入归档？` : "没有可自动清理的空项目"}</p><p className="ds-hint">命名项目、当前项目、已有内容或绑定、以及有在途任务的项目会保留。若要单独处理，请选中项目后使用「移除当前项目」。</p><ul style={{ maxHeight: 220, overflowY: "auto" }}>{cleanupPreview.map(id => { const p = projects.find(p => p.id === id); return p ? <li key={id}>{projectDisplayName(p)}</li> : null; })}</ul><details><summary>查看保留原因</summary><ul style={{maxHeight:180,overflowY:"auto"}}>{projects.map(p=>{
          const reason=p.id===current.id?"当前项目":projectRetentionReason(p,allAssets,busyIds);
          return reason?<li key={p.id}>{projectDisplayName(p)} · {reason}</li>:null;
        })}</ul></details></>}
        okText={cleanupPreview.length?`清理 ${cleanupPreview.length} 个空项目`:"知道了"}
        danger
        onConfirm={()=>cleanupPreview.length?cleanEmptyProjects():setCleanupPreview(null)}
        onCancel={() => setCleanupPreview(null)}
      /> : null}
      {confirmSwitch ? (
        <AskCard
          text={<>「{projectDisplayName(current)}」有生成任务在运行。切换后任务继续后台运行、结果写回原项目。确认切换到「{confirmSwitch.target}」？</>}
          okText="确认切换"
          onConfirm={() => {
            confirmSwitch.run();
            setConfirmSwitch(null);
          }}
          onCancel={() => setConfirmSwitch(null)}
        />
      ) : null}
    </>
  );
}

/** 任务中心角标：运行中任务数 */
function JobsBadge() {
  const jobs = useJobCenter((s) => s.jobs);
  const n = jobs.filter((j) => ["planned", "prechecking", "queued", "running", "reviewing"].includes(j.status)).length;
  return n ? <span className="st-badge">{n}</span> : null;
}
