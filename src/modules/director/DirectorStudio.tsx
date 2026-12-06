/**
 * 导演台全屏层 3.0 — MOMO AI 制片工作站
 *
 * 本组件只负责装载与兜底（数据加载 / 项目缺失），实际壳层是
 * modules/studio/StudioShell（一壳七工位，方案 §4）。2.0 的四阶段导航
 * （策划/导演/成片/3D）、快速/专业模式、驾驶舱/详细视图双入口已退役
 * （方案 §11.3：UI 退役，数据不删——workspaceMode/cockpitView 保留在存档中不再读取）。
 */
import { lazy, Suspense, useEffect } from "react";
import "./director.css"; // SegmentRefEditor / AskCard / 时间线等复用组件的既有样式
import "../studio/studio.css";
import { useUi } from "../../core/stores/uiStore";
import { useDirector } from "../../core/stores/directorStore";
import { useBoard } from "../../core/stores/boardStore";
import { StudioShell } from "../studio/StudioShell";
import { prepareDirectorProjectRecipes } from "../../core/directorRecipeState";

const IndependentPreviz = lazy(() => import("../studio/previz/PrevizStation").then(module => ({ default: module.PrevizStation })));

export function DirectorStudio() {
  const open = useUi((s) => s.directorOpen);
  const nodeId = useUi((s) => s.directorNodeId);
  const projectId = useUi((s) => s.directorProjectId);
  const close = () => useUi.getState().setDirectorOpen(false);
  const archived=useDirector(s=>s.archived);
  const projects=useDirector(s=>s.projects);
  const loaded = useDirector((s) => s.loaded);
  const entry = useBoard(s => {
    const node = s.nodes.find(item => item.id === nodeId);
    return node?.type === "director" ? node.data.entry : undefined;
  });
  const standalone = entry === "previz";
  // 3.5 P0：打开状态直接携带 canonical projectId（画布节点 data.projectId），按 id 精确解析；
  // 节点 data 兜底 + nodeId 兜底只服务于旧会话状态（迁移期间双保险）
  const nodeProjectId = useBoard((s) => {
    for (const b of Object.values(s.boards)) {
      const n = b.nodes.find((x) => x.id === nodeId);
      if (n) return (n.data as { projectId?: string }).projectId;
    }
    return undefined;
  });
  const project = useDirector((s) =>
    (projectId ? s.projects.find((p) => p.id === projectId) : undefined) ??
      (nodeProjectId ? s.projects.find((p) => p.id === nodeProjectId) : undefined) ??
      s.projects.find((p) => p.nodeId === nodeId),
  );

  useEffect(() => {
    if (open) void useDirector.getState().init();
  }, [open]);

  useEffect(() => {
    if (open && loaded && project && !standalone) void prepareDirectorProjectRecipes(project);
  }, [open, loaded, project?.id, standalone]);

  if (!open) return null;

  if (!loaded) {
    return (
      <div className="director-studio studio3">
        <div className="st-loading">正在加载制片工作站数据…</div>
      </div>
    );
  }
  if (!project) {
    const restoreId=projectId??nodeProjectId;
    const deleted=archived.find(p=>p.id===restoreId);
    const enter=(p:{id:string;nodeId:string})=>useUi.setState({directorProjectId:p.id,directorNodeId:p.nodeId||null});
    return (
      <div className="director-studio studio3">
        <div className="st-loading">
          <p>{deleted?"此项目已移除":"选择导演台项目"}</p>
          {deleted?<button className="st-btn" onClick={()=>{const p=useDirector.getState().restoreArchived(deleted.id);if(p)enter(p);}}>恢复「{deleted.name}」</button>:null}
          {projects.length?<button className="st-btn" onClick={()=>enter(projects[0])}>进入「{projects[0].name}」</button>:null}
          <button className="st-btn" onClick={()=>enter(useDirector.getState().createProject("",""))}>新建项目</button>
          <button className="st-btn" onClick={close}>关闭</button>
        </div>
      </div>
    );
  }

  if (standalone) return <div className="director-studio studio3 st-independent-previz">
    <header><button type="button" className="st-btn" onClick={close}>返回画布</button><strong>3D 预演</strong></header>
    <Suspense fallback={<div className="st-loading" role="status">正在加载预演…</div>}><IndependentPreviz project={project} standalone /></Suspense>
  </div>;
  return <StudioShell project={project} editing={entry === "edit"} />;
}
