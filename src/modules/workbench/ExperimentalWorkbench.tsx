import { useEffect, useMemo, useRef, useState, type DragEvent as ReactDragEvent, type ReactNode } from "react";
import { visibleProjectAssets } from "../../core/workspaceProjects";
import { nodePreviewMedia } from "../../core/nodePreview";
import type { AppNode } from "../../core/types";
import { useAssets } from "../../core/stores/assetStore";
import { useBoard } from "../../core/stores/boardStore";
import { useBoardContentNodes } from "../../core/stores/boardSelectors";
import { useAgent } from "../../core/stores/agentStore";
import { pushError, toast, useUi } from "../../core/stores/uiStore";
import { errMsg } from "../../core/utils";
import {
  IcArrowL,
  IcArrowR,
  IcChevronD,
  IcClose,
  IcFlow,
  IcFolder,
  IcLibrary,
  IcPlus,
  IcSparkles,
  IcTrash,
} from "../../ui/icons";
import { Workspace } from "../../ui/Workspace";
import { Thumb } from "../../ui/Thumb";
import { attachRoundedDragPreview } from "../../ui/dragGhost";
import { AssetThumb } from "../assets/AssetLibrary";
import { getNativeDragAsset } from "../assets/dragState";
import { GalleryDock } from "../shell/GalleryDock";
import { Titlebar } from "../shell/Titlebar";
import { openStarterProject, STARTER_PROJECTS } from "./sampleProject";
import { WorkbenchResults } from "./WorkbenchResults";
import { DirectoryAssets } from "./DirectoryAssets";
import { VisualPresets } from "./VisualPresets";
import { TimelineHandoff } from "./TimelineHandoff";
import { ProjectStoryboard } from "./ProjectStoryboard";
import "./workbench.css";

const SAMPLE_SWITCH_MS = 4_000;

function ProjectCover({ nodes }: { nodes: AppNode[] }) {
  const media = (nodes.find(node => node.type === "imageGen" && nodePreviewMedia(node)?.kind === "image")
    ?? nodes.find(node => nodePreviewMedia(node)?.kind === "image"));
  const preview = media && nodePreviewMedia(media);
  return <span className="wb-project-cover" aria-hidden="true">
    {preview ? <Thumb src={preview.src} alt="" /> : <IcFlow size={23} />}
  </span>;
}

function Projects({
  onOpen,
  onSample,
  onQuickAction,
  guide,
  onGuide,
}: {
  onOpen: () => void;
  onSample: () => void;
  onQuickAction: (mode: "replica" | "poster") => void;
  guide: boolean;
  onGuide: () => void;
}) {
  const boards = useBoard(s => s.boards);
  const projects = useBoard(s => s.projects);
  const order = useBoard(s => s.order);
  const archived = useBoard(s => s.archived);
  const [opening, setOpening] = useState(false);
  const [display, setDisplay] = useState(0);
  const [history, setHistory] = useState(false);
  const [carouselHover, setCarouselHover] = useState(false);
  const [carouselFocus, setCarouselFocus] = useState(false);
  const [canRotate, setCanRotate] = useState(false);
  const template = STARTER_PROJECTS[display];

  const recentProjects = useMemo(() => {
    const byProject = new Map<string, string[]>();
    for (const id of order) {
      const projectId = boards[id]?.meta.projectId;
      if (projectId && projects[projectId]) {
        const list = byProject.get(projectId);
        if (list) list.push(id);
        else byProject.set(projectId, [id]);
      }
    }
    return [...byProject.entries()].map(([id, boardIds]) => ({
      project: projects[id],
      boardIds: boardIds.sort((a, b) => boards[b].meta.updatedAt - boards[a].meta.updatedAt),
    })).sort((a, b) => boards[b.boardIds[0]].meta.updatedAt - boards[a.boardIds[0]].meta.updatedAt);
  }, [boards, order, projects]);

  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setCanRotate(!document.hidden && !(navigator.webdriver && motion.matches));
    sync();
    motion.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      motion.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  useEffect(() => {
    if (!canRotate || opening || carouselHover || carouselFocus || guide) return;
    const timer = window.setTimeout(() => setDisplay((display + 1) % STARTER_PROJECTS.length), SAMPLE_SWITCH_MS);
    return () => window.clearTimeout(timer);
  }, [canRotate, carouselFocus, carouselHover, display, guide, opening]);

  async function openExample() {
    setOpening(true);
    try {
      await openStarterProject(template.id);
      onSample();
    } catch (error) {
      pushError("打开样板", errMsg(error));
    } finally {
      setOpening(false);
    }
  }

  return <main className="wb-projects" aria-label="项目">
    <div className="wb-project-heading">
      <div>
        <h1>项目空间</h1>
        <p>以项目为单位统筹素材、多张节点画布与故事板分镜</p>
      </div>
      <div className="wb-home-actions">
        <button className="btn" aria-pressed={guide} onClick={onGuide}>新手引导</button>
        <button className="btn primary" onClick={() => { if (useBoard.getState().createProject()) onOpen(); }}>
          <IcPlus size={17} />新建项目
        </button>
      </div>
    </div>

    {guide && <div className="wb-guide" role="status"><strong>选一份样板开始</strong><span>打开「品牌海报」后，可跟着引导查看素材和成品。</span></div>}

    {/* 对标 LibTV 高频快捷创作入口：1:1 宿主还原排版 & 一键分层出血海报 */}
    <section className="wb-quick-launch" aria-label="高频创作工具">
      <button type="button" className="wb-quick-card" onClick={() => onQuickAction("replica")}>
        <span className="wb-qc-badge">PS · CDR · AI</span>
        <div className="wb-qc-body">
          <strong>参考图 1:1 宿主还原排版</strong>
          <small>矢量优先重建 · 高清主体 300DPI 超分 · 智能对象 + 3mm 出血参考线直推宿主软件</small>
        </div>
        <IcArrowR size={16} />
      </button>
      <button type="button" className="wb-quick-card" onClick={() => onQuickAction("poster")}>
        <span className="wb-qc-badge accent">3mm 出血</span>
        <div className="wb-qc-body">
          <strong>一键分层出血海报</strong>
          <small>一句话生成含背景、主视觉、SVG 装饰与可编辑活字的多层印刷级海报画板</small>
        </div>
        <IcArrowR size={16} />
      </button>
    </section>

    <section className="wb-sample" aria-label="创作样板"
      onPointerEnter={() => setCarouselHover(true)} onPointerLeave={() => setCarouselHover(false)}
      onFocus={() => setCarouselFocus(true)}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setCarouselFocus(false); }}>
      <div className="wb-sample-copy">
        <div className="wb-sample-options" role="group" aria-label="选择样板">
          {STARTER_PROJECTS.map((item, i) => <button key={item.id} className="btn sm" aria-pressed={i === display} disabled={opening} onClick={() => setDisplay(i)}>{item.label}</button>)}
        </div>
        <h2>{template.name}</h2>
        <p>{template.description}</p>
        <button className="btn primary wb-sample-open" disabled={opening} onClick={() => void openExample()}>{opening ? "正在打开…" : template.action}<IcArrowR size={16} /></button>
      </div>
      <div className="wb-sample-display">
        <div className={`wb-sample-art wb-sample-${template.id}`} key={template.id}>
          {template.covers.map((src, index) => <img key={src} src={src} alt={template.coverAlt[index]} />)}
        </div>
        <div className="wb-sample-dots" role="group" aria-label="轮换样板">
          {STARTER_PROJECTS.map((item, index) =>
            <button type="button" key={item.id} aria-label={`切换到${item.label}`} aria-pressed={display === index}
              title={item.label} disabled={opening} onClick={() => setDisplay(index)} />)}
        </div>
      </div>
    </section>

    <section aria-label={history ? "画布历史" : "最近项目"} className="wb-project-list">
      <div className="wb-project-filters" role="group" aria-label="项目列表">
        <button className="btn sm" aria-pressed={!history} onClick={() => setHistory(false)}>最近项目（{recentProjects.length}）</button>
        <button className="btn sm" aria-pressed={history} onClick={() => setHistory(true)}>已归档画布</button>
      </div>
      {history && !Object.keys(archived).length && <p className="wb-empty">关闭的画布会保存在这里，随时可以恢复。</p>}
      <div className="wb-project-grid">
        {!history && recentProjects.map(({ project, boardIds }) => (
          <div className="wb-project-group-card" key={project.id}>
            <button
              type="button"
              className="wb-project-card"
              disabled={opening}
              onClick={() => {
                useBoard.getState().switchBoard(boardIds[0]);
                onOpen();
              }}
            >
              <ProjectCover nodes={boards[boardIds[0]].nodes} />
              <div className="wb-pc-main">
                <strong><IcFolder size={14} /> {project.name}</strong>
                <small>{boardIds.length} 张画布 · 点击进入主画布</small>
              </div>
              <IcArrowR size={16} />
            </button>
            {/* 项目内统辖的子画布胶囊条：一眼看清项目下有哪些画布，可直接点开任意画布或新建子画布 */}
            <div className="wb-project-subboards" aria-label={`${project.name} 包含的画布`}>
              {boardIds.slice(0, 5).map((bid) => (
                <button
                  key={bid}
                  type="button"
                  className="wb-subboard-pill"
                  title={`直接打开画布：${boards[bid]?.meta.name}`}
                  onClick={() => {
                    useBoard.getState().switchBoard(bid);
                    onOpen();
                  }}
                >
                  <IcFlow size={12} />
                  <span>{boards[bid]?.meta.name}</span>
                </button>
              ))}
              {boardIds.length > 5 && <span className="wb-subboard-more">+{boardIds.length - 5}</span>}
              <button
                type="button"
                className="wb-subboard-add"
                title={`在「${project.name}」下新建画布`}
                onClick={() => {
                  useBoard.getState().switchBoard(boardIds[0]);
                  useBoard.getState().newBoard();
                  onOpen();
                }}
              >
                <IcPlus size={12} /> 新建画布
              </button>
            </div>
          </div>
        ))}
        {history && Object.values(archived).sort((a, b) => b.meta.updatedAt - a.meta.updatedAt).map(board => {
          const id = board.meta.id;
          return <button className="wb-project-card" key={id} disabled={opening} onClick={() => {
            setOpening(true);
            void useBoard.getState().restoreBoard(id).then(() => {
              if (useBoard.getState().activeId === id) onOpen();
            }).catch(error => pushError("恢复历史画布", errMsg(error))).finally(() => setOpening(false));
          }}>
            <ProjectCover nodes={board.nodes} /><strong>{board.meta.name}</strong><IcArrowR size={16} />
          </button>;
        })}
      </div>
    </section>
  </main>;
}

function ProjectAssets({ onClose, closing }: { onClose: () => void; closing: boolean }) {
  const aside = useRef<HTMLElement>(null);
  const revisionPicker = useRef<HTMLInputElement>(null);
  const importPicker = useRef<HTMLInputElement>(null);
  const revisionSource = useRef<string | null>(null);
  const [tab, setTab] = useState<"assets" | "directory" | "presets">("assets");
  const [timelineAssetId, setTimelineAssetId] = useState<string>();
  const [panelDragOver, setPanelDragOver] = useState(false);
  const [libBtnDropHover, setLibBtnDropHover] = useState(false);
  const items = useAssets(s => s.items);
  const activeId = useBoard(s => s.activeId);
  const boards = useBoard(s => s.boards);
  const archived = useBoard(s => s.archived);
  const project = useBoard(s => s.projects[s.boards[s.activeId]?.meta.projectId ?? ""]);
  const [removed, setRemoved] = useState<{ asset: string; project: string }>();
  const nodes = useBoardContentNodes(useBoard);
  const assets = useMemo(() => project ? visibleProjectAssets(items, project, boards, archived, activeId, nodes) : [],
    [items, nodes, activeId, project, boards, archived]);
  const assetIds = useMemo(() => new Set(assets.map(item => item.id)), [assets]);
  const timelineItem = assets.find(item => item.id === timelineAssetId && item.kind === "video");

  const handleDropIntoProjectAssets = (event: ReactDragEvent<HTMLElement>) => {
    setPanelDragOver(false);
    // 1. 拖入电脑本地文件
    const files = event.dataTransfer.files ? Array.from(event.dataTransfer.files) : [];
    if (files.length > 0) {
      event.preventDefault();
      if (useBoard.getState().activeId === activeId) {
        void useAssets.getState().importFiles(files);
        setTab("assets");
        toast(`已导入 ${files.length} 个素材到本项目`, "ok");
      }
      return;
    }
    // 2. 从全局资产库或其他项目拖入已有资产 ID
    const droppedAssetId = event.dataTransfer.getData("momo/asset-id") || getNativeDragAsset();
    if (droppedAssetId && project) {
      event.preventDefault();
      const targetItem = useAssets.getState().items.find(it => it.id === droppedAssetId);
      if (targetItem) {
        useBoard.getState().setProjectAssetHidden(activeId, droppedAssetId, false);
        useAssets.getState().patchItem(droppedAssetId, {
          projectMirrors: { ...(targetItem.projectMirrors ?? {}), [project.id]: activeId },
        });
        setTab("assets");
        toast(`已将「${targetItem.name}」加入本项目素材`, "ok");
      }
    }
  };

  const handleDropOntoLibraryBtn = (event: ReactDragEvent<HTMLButtonElement>) => {
    setLibBtnDropHover(false);
    const assetId = event.dataTransfer.getData("momo/asset-id");
    if (!assetId) return;
    event.preventDefault();
    event.stopPropagation();
    const item = useAssets.getState().items.find(it => it.id === assetId);
    useAssets.getState().patchItem(assetId, { fav: true });
    toast(`已将「${item?.name ?? "素材"}」收藏存入资产库`, "ok");
  };

  return <aside
    ref={aside}
    className={`wb-assets${closing ? " is-closing" : ""}${panelDragOver ? " is-drag-over" : ""}`}
    aria-label="项目素材"
    inert={closing}
    onDragOver={event => {
      const types = event.dataTransfer.types;
      if (types.includes("Files") || types.includes("momo/asset-id") || getNativeDragAsset()) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        if (!panelDragOver) setPanelDragOver(true);
      }
    }}
    onDragLeave={event => {
      if (!event.currentTarget.contains(event.relatedTarget as Node)) {
        setPanelDragOver(false);
      }
    }}
    onDrop={handleDropIntoProjectAssets}
  >
    <header>
      <IcLibrary size={17} />
      <strong>项目素材</strong>
      <button className="btn sm" onClick={() => importPicker.current?.click()}>导入</button>
      <button
        className={`btn sm wb-lib-drop-btn${libBtnDropHover ? " is-drop-target" : ""}`}
        title="点击打开全局资产库；也可将下方素材拖动到此按钮收藏入库"
        onClick={() => useAssets.getState().setOpen(true)}
        onDragOver={event => {
          if (event.dataTransfer.types.includes("momo/asset-id")) {
            event.preventDefault();
            event.stopPropagation();
            event.dataTransfer.dropEffect = "copy";
            if (!libBtnDropHover) setLibBtnDropHover(true);
          }
        }}
        onDragLeave={() => setLibBtnDropHover(false)}
        onDrop={handleDropOntoLibraryBtn}
      >
        资产库
      </button>
      <button className="icon-btn" aria-label="关闭素材侧栏" onClick={onClose}><IcClose size={16} /></button>
    </header>
    <div className="wb-asset-tabs" role="group" aria-label="素材视图">
      <button className="btn sm" title="本项目所有画布共用" aria-pressed={tab === "assets"} onClick={() => setTab("assets")}>当前素材</button>
      <button className="btn sm" aria-pressed={tab === "directory"} onClick={() => setTab("directory")}>目录</button>
      <button className="btn sm" aria-pressed={tab === "presets"} onClick={() => setTab("presets")}>预设</button>
    </div>
    <div className="wb-asset-view" hidden={tab !== "directory"}><DirectoryAssets key={activeId} active={tab === "directory"} /></div>
    {tab === "presets" && <VisualPresets boardBounds={() => aside.current?.parentElement?.querySelector(".canvas-wrap")?.getBoundingClientRect()} />}
    {tab === "assets" && removed && removed.project === project?.id && <div className="wb-asset-removed" role="status">
      已移出项目素材 <button className="btn sm" onClick={() => {
        useBoard.getState().setProjectAssetHidden(activeId, removed.asset, false);
        setRemoved(undefined);
      }}>撤销</button>
    </div>}
    {tab === "assets" && timelineItem && <TimelineHandoff key={timelineItem.id} item={timelineItem} onClose={() => setTimelineAssetId(undefined)} />}
    <input ref={importPicker} hidden type="file" multiple aria-label="选择项目素材" onChange={event => {
      const files = event.currentTarget.files ? Array.from(event.currentTarget.files) : [];
      event.currentTarget.value = "";
      if (files.length && useBoard.getState().activeId === activeId) {
        void useAssets.getState().importFiles(files);
        setTab("assets");
      }
    }} />
    <input type="file" hidden ref={revisionPicker} aria-label="选择素材新版" onChange={event => {
      const file = event.target.files?.[0], source = revisionSource.current;
      revisionSource.current = null;
      event.target.value = "";
      if (file && source) void useAssets.getState().importFileGetItem(file, undefined, source);
    }} />
    {tab === "assets" && (!assets.length ? (
      <div className="wb-empty-dropzone" onClick={() => importPicker.current?.click()}>
        <p className="wb-empty">将图片/视频拖入此处，或点击导入素材；本项目下所有画布与故事板共享使用。</p>
      </div>
    ) : (
      <div className="wb-asset-grid">
        {assets.map(item => (
          <div className="wb-asset-card" key={item.id}>
            <div className="wb-asset-preview">
              <button
                type="button"
                className="wb-asset"
                title={`${item.name}（可拖入画布、故事板，或拖到上方「资产库」按钮收藏）`}
                aria-label={item.testModel ? `${item.name}，测试结果` : item.name}
                draggable
                onDragStart={event => {
                  event.dataTransfer.setData("momo/asset-id", item.id);
                  event.dataTransfer.effectAllowed = "copy";
                  attachRoundedDragPreview(event, event.currentTarget, item.name);
                }}
                onClick={() => window.dispatchEvent(new CustomEvent("momo:focus-asset", { detail: { assetId: item.id } }))}
              >
                <span><AssetThumb item={item} />{item.testModel && <small className="a-badge">测试</small>}</span>
                <b>{item.name}</b>
              </button>

              {/* 悬停才显现的微缩毛玻璃操作角标：平时完全隐形，保持缩略图干净纯粹 */}
              <div className="wb-asset-hover-actions">
                {item.boardId === activeId && (
                  <button
                    type="button"
                    className="wb-mini-act"
                    title="上传新版本替换迭代"
                    aria-label={`导入新版 ${item.name}`}
                    onClick={e => {
                      e.stopPropagation();
                      revisionSource.current = item.id;
                      revisionPicker.current?.click();
                    }}
                  >
                    <IcPlus size={10} />新版
                  </button>
                )}
                {item.previousVersionId && (
                  <button
                    type="button"
                    className="wb-mini-act"
                    disabled={!assetIds.has(item.previousVersionId)}
                    title={assetIds.has(item.previousVersionId) ? "定位上一版" : "上一版已移出"}
                    onClick={e => {
                      e.stopPropagation();
                      window.dispatchEvent(new CustomEvent("momo:focus-asset", { detail: { assetId: item.previousVersionId } }));
                    }}
                  >
                    旧版
                  </button>
                )}
                <button
                  type="button"
                  className="wb-mini-act danger"
                  aria-label={`移出项目素材 ${item.name}`}
                  title="移出本项目素材（全局资产库仍保留）"
                  onClick={e => {
                    e.stopPropagation();
                    useBoard.getState().setProjectAssetHidden(activeId, item.id, true);
                    if (project) setRemoved({ asset: item.id, project: project.id });
                  }}
                >
                  <IcTrash size={11} />
                </button>
              </div>
            </div>
            {item.kind === "video" && (
              <button className="btn sm wb-video-handoff" aria-label={`送入后期 ${item.name}`} onClick={() => setTimelineAssetId(item.id)}>
                送入后期
              </button>
            )}
          </div>
        ))}
      </div>
    ))}
  </aside>;
}

/** 平滑退出延迟钩子：让侧栏抽屉在关闭时播放 190ms 滑出收回过渡，不再 0ms 瞬移消失 */
function useAnimatedMount(open: boolean, durationMs = 190) {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    const reduced = typeof navigator !== "undefined" && navigator.webdriver && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setMounted(false);
      return;
    }
    const timer = window.setTimeout(() => setMounted(false), durationMs);
    return () => window.clearTimeout(timer);
  }, [open, durationMs]);
  return { mounted: open || mounted, closing: !open && mounted };
}

export default function ExperimentalWorkbench({ canvas, assistant }: { canvas: ReactNode; assistant: ReactNode }) {
  useEffect(() => {
    (window as Window & { __momoHideSplash?: () => void }).__momoHideSplash?.();
  }, []);
  const [inProject, setInProject] = useState(false);
  // 核心修正：进入项目或点击画布默认永远首先展现节点画布 ("canvas")，随时可通过顶部常驻分段器切往故事板
  const [view, setView] = useState<"canvas" | "storyboard">("canvas");
  const [assets, setAssets] = useState(false);
  const [guide, setGuide] = useState<number>();
  const project = useBoard(s => s.projects[s.boards[s.activeId]?.meta.projectId ?? ""]);
  const gallery = useUi(s => s.galleryOpen);
  const agentOpen = useUi(s => s.agentOpen);
  const zen = useUi(s => s.zen);
  const runNavigation = useUi(s => s.runNavigation);

  const assetsAnim = useAnimatedMount(assets, 200);
  const galleryAnim = useAnimatedMount(gallery, 200);
  const agentAnim = useAnimatedMount(agentOpen, 200);

  useEffect(() => {
    if (!runNavigation) return;
    setInProject(true);
    setView("canvas");
  }, [runNavigation]);

  const openProject = (firstView: "canvas" | "storyboard" = "canvas") => {
    setInProject(true);
    setView(firstView);
    setAssets(guide === 0);
  };

  const handleQuickAction = (mode: "replica" | "poster") => {
    const boardState = useBoard.getState();
    if (!boardState.activeId || !boardState.boards[boardState.activeId]) {
      boardState.createProject(mode === "replica" ? "1:1 排版项目" : "分层海报项目");
    }
    setInProject(true);
    setView("canvas");
    useUi.getState().setGalleryOpen(false);
    if (mode === "replica") {
      const latestBoard = useBoard.getState();
      const firstImgNode = latestBoard.nodes.find(n => {
        const d = n.data as Record<string, unknown>;
        return (n.type === "image" || n.type === "imageGen") && Boolean(d.src || d.result || (Array.isArray(d.results) && d.results.length));
      });
      if (firstImgNode) {
        latestBoard.onNodesChange(latestBoard.nodes.map(n => ({ id: n.id, type: "select" as const, selected: n.id === firstImgNode.id })));
        window.setTimeout(() => {
          useUi.setState({ nodeEditNavigation: { nodeId: firstImgNode.id, view: "replicaLayout" } });
        }, 60);
        toast("已为你打开「1:1 宿主还原排版」抽屉", "ok");
      } else {
        useUi.getState().setAgentOpen(true);
        useAgent.getState().setDraft("请将我上传或选中的参考图执行 1:1 宿主还原排版（矢量优先、300DPI 超分、智能对象、3mm 出血 / 5mm 安全线），交付到 Photoshop：");
        toast("已进入画布：拖入一张参考图后点节点「编辑 → 1:1 还原排版」，或在右侧助手直接发送", "info");
      }
    } else {
      useUi.getState().setAgentOpen(true);
      useAgent.getState().setDraft("帮我做一张 3:4 印刷级分层出血海报（3mm 出血 / 5mm 安全线），主题是：");
      toast("已打开一键分层出血海报指令，补充主题发送即可生成可微调图层组", "info");
    }
  };

  return <>
    <Titlebar workbench={{
      navigation: <nav className="wb-nav" aria-label="工作台导航">
        {inProject ? (
          <>
            <button className="btn sm wb-back-projects" onClick={() => setInProject(false)} title="返回项目空间总览">
              <IcArrowL size={14} />项目
            </button>
            <span className="wb-crumb-sep" aria-hidden="true">/</span>
            {project && <ProjectSettings key={project.id} projectId={project.id} name={project.name} />}
          </>
        ) : (
          <span className="wb-nav-caption"><IcFolder size={14} /> 项目空间</span>
        )}
      </nav>,
      viewSwitcher: inProject ? (
        <div className="wb-view-seg" role="tablist" aria-label="工作视图切换" data-view={view}>
          <span className="wb-view-seg-thumb" aria-hidden="true" />
          <button
            type="button"
            role="tab"
            aria-selected={view === "canvas"}
            className={`wb-view-seg-btn${view === "canvas" ? " on" : ""}`}
            onClick={() => setView("canvas")}
          >
            <IcFlow size={13} />
            <span>画布</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "storyboard"}
            className={`wb-view-seg-btn${view === "storyboard" ? " on" : ""}`}
            onClick={() => setView("storyboard")}
          >
            <IcSparkles size={13} />
            <span>故事板</span>
          </button>
        </div>
      ) : null,
      onOpenBoard: () => { if (!inProject) openProject("canvas"); },
      showCanvasTools: inProject,
      assetsOpen: assets,
      onAssets: () => {
        if (!assets && matchMedia("(max-width: 760px)").matches) {
          useUi.getState().setGalleryOpen(false);
          useUi.getState().setAgentOpen(false);
        }
        setAssets(!assets);
      },
      onResults: () => {
        if (!gallery && matchMedia("(max-width: 760px)").matches) setAssets(false);
        if (!gallery && agentOpen) useUi.getState().setAgentOpen(false);
        useUi.getState().setGalleryOpen(!gallery);
      },
    }} />
    {!inProject ? (
      <Projects
        onOpen={() => openProject("canvas")}
        onSample={() => openProject("canvas")}
        onQuickAction={handleQuickAction}
        guide={guide !== undefined}
        onGuide={() => setGuide(guide === undefined ? 0 : undefined)}
      />
    ) : (
      <Workspace className={zen ? undefined : "wb-workspace wb-workbench"}>
        {assetsAnim.mounted && !zen && <ProjectAssets closing={assetsAnim.closing} onClose={() => setAssets(false)} />}
        <div className="wb-stage-viewport" data-stage-view={view}>
          {view === "canvas" ? canvas : <ProjectStoryboard onCanvas={() => setView("canvas")} />}
        </div>
        {agentAnim.mounted && !zen && (
          <div className={`wb-right-drawer-host${agentAnim.closing ? " is-closing" : ""}`} inert={agentAnim.closing}>
            {assistant}
          </div>
        )}
        {galleryAnim.mounted && !zen && (
          <GalleryDock closing={galleryAnim.closing} forceMount workbenchContent={<WorkbenchResults />} />
        )}
        {guide !== undefined && !zen && <div className="wb-guide wb-canvas-guide" role="status">
          <strong>{["添加素材", "对比成品", "导出作品"][guide]}</strong>
          <span>{["从素材侧栏拖一张图到画布。", "选中生成节点，在结果里对比两版，再采用喜欢的一版。", "右击图层组，选择导出分层 PSD。图像节点也可以保存 SVG。"][guide]}</span>
          {guide < 2 && <button className="btn sm" onClick={() => {
            if (guide === 0) { setAssets(false); useUi.getState().setGalleryOpen(true); }
            setGuide(guide + 1);
          }}>{guide === 0 ? "下一步，看结果" : "下一步，导出"}</button>}
          <button className="btn sm" onClick={() => setGuide(undefined)}>{guide === 2 ? "完成引导" : "结束引导"}</button>
        </div>}
      </Workspace>
    )}
  </>;
}

function ProjectSettings({ projectId, name }: { projectId: string; name: string }) {
  const projectList = useBoard(s => s.projects);
  const boards = useBoard(s => s.boards);
  const order = useBoard(s => s.order);
  const boardId = useBoard(s => s.activeId);
  const [target, setTarget] = useState("");
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);

  const otherProjects = Object.values(projectList).filter(p => p.id !== projectId);

  return <div className="wb-project-settings" ref={wrapRef}>
    <button
      type="button"
      className={`wb-project-crumb${open ? " is-open" : ""}`}
      aria-label={`项目设置 ${name}`}
      aria-expanded={open}
      onClick={() => setOpen(!open)}
      title={`当前所属项目：${name}（点击重命名、切换项目或管理画布）`}
    >
      <IcFolder size={14} className="wb-pc-ic" />
      <span className="wb-pc-text">{name}</span>
      <IcChevronD size={11} className="wb-pc-caret" />
    </button>
    {open && <div className="wb-project-settings-menu">
      <div className="wb-psm-sec">
        <label>当前项目名称
          <input
            className="input"
            key={name}
            defaultValue={name}
            maxLength={120}
            onBlur={event => useBoard.getState().renameProject(projectId, event.currentTarget.value)}
            onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
          />
        </label>
        <div className="wb-psm-row">
          <button type="button" className="btn sm" onClick={() => { useBoard.getState().newBoard(); setOpen(false); }}>
            <IcPlus size={13} /> 在本项目新建画布
          </button>
          <button type="button" className="btn sm" onClick={() => { useBoard.getState().createProject(); setOpen(false); }}>
            新建独立项目
          </button>
        </div>
      </div>

      {otherProjects.length > 0 && (
        <div className="wb-psm-sec">
          <span className="wb-psm-title">快速切换项目</span>
          <div className="wb-psm-proj-list">
            {otherProjects.map(p => {
              const firstBoard = order.find(id => boards[id]?.meta.projectId === p.id);
              if (!firstBoard) return null;
              return (
                <button
                  key={p.id}
                  type="button"
                  className="wb-psm-proj-item"
                  onClick={() => {
                    useBoard.getState().switchBoard(firstBoard);
                    setOpen(false);
                  }}
                >
                  <IcFolder size={13} />
                  <span>{p.name}</span>
                </button>
              );
            })}
          </div>
          <label>将当前画布移入其他项目
            <select className="input" value={target} onChange={event => setTarget(event.target.value)}>
              <option value="">选择目标项目</option>
              {otherProjects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <button className="btn sm" disabled={!target} onClick={() => {
            if (useBoard.getState().activeId === boardId) useBoard.getState().moveBoardToProject(boardId, target);
            setOpen(false);
          }}>确认移动画布</button>
        </div>
      )}
    </div>}
  </div>;
}
