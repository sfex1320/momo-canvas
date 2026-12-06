import { isWebCloudApp, nativeWorkbenchQaProfile } from "./platform/env";
import { compactError } from "./core/errorText";
import { autoOpenOnboarding } from "./core/onboarding";
import { configureAgentLedgerLoader } from "./core/agentRuntime/boardLedger";
import { useShallow } from "zustand/react/shallow";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ReactFlowProvider } from "@xyflow/react";
const LayerEditor = lazy(()=>import("./modules/canvas/LayerEditor").then(m=>({default:m.LayerEditor})));
import { ComfyLauncherPicker } from "./ui/ComfyLaunchButton";
import { SmartCanvas } from "./modules/canvas/SmartCanvas";
const AgentPanel = lazy(()=>import("./modules/agent/AgentPanel").then(m=>({default:m.AgentPanel})));
import { ContextMenu } from "./modules/canvas/ContextMenu";
const OnboardingDialog = lazy(()=>import("./modules/onboarding/OnboardingDialog").then(m=>({default:m.OnboardingDialog})));
const SettingsDialog = lazy(()=>import("./modules/settings/SettingsDialog").then(m=>({default:m.SettingsDialog})));
const TemplateManager = lazy(()=>import("./modules/comfy/TemplateManager").then(m=>({default:m.TemplateManager})));
const SyncCenter = lazy(()=>import("./modules/comfySync/SyncCenter").then(m=>({default:m.SyncCenter})));
import { AssetLibrary } from "./modules/assets/AssetLibrary";
const SkillManager = lazy(()=>import("./modules/skills/SkillManager").then(m=>({default:m.SkillManager})));
const DirectorStudio = lazy(()=>import("./modules/director/DirectorStudio").then(m=>({default:m.DirectorStudio})));
import { GgufImportDialog } from "./modules/settings/GgufImportDialog";
const LocalLlmSetup = lazy(()=>import("./modules/settings/LocalLlmSetup").then(m=>({default:m.LocalLlmSetup})));
const VectorRebuildPanel = lazy(()=>import("./modules/canvas/VectorRebuildPanel").then(m=>({default:m.VectorRebuildPanel})));
import { useSettings } from "./core/stores/settingsStore";
import { useDesign } from "./core/stores/designStore";
import { flushBoards, useBoard } from "./core/stores/boardStore";
import { flushOpenAgentConversation } from "./core/stores/agentStore";
import { useComfy } from "./core/stores/comfyStore";
import { flushAssets, useAssets } from "./core/stores/assetStore";
import { useDirector } from "./core/stores/directorStore";
import { useSkills } from "./core/stores/skillStore";
import { useLocalGguf } from "./core/stores/localGgufStore";
import { useLocalAsr } from "./core/stores/localAsrStore";
import { useTemplates } from "./core/stores/templateStore";
import { useAgent } from "./core/stores/agentStore";
import { initAgentProposals } from "./core/studio/agentGateway";
import { useGenPref } from "./core/stores/genPrefStore";
import { useUsage } from "./core/stores/usageStore";
import { toast, useUi } from "./core/stores/uiStore";
import { autoCheckOnStart, isPortable } from "./core/services/updater";
import { copyImageToClipboard } from "./core/services/imageClipboard";
import { saveImageAs } from "./core/services/imageSaver";
import { errMsg, isTauri } from "./core/utils";
import { IcClose, IcCopy, IcDownload, IcFit, IcLogo } from "./ui/icons";
import { useZoomPan } from "./ui/useZoomPan";
import { ZoomPanImage } from "./ui/ZoomPanImage";

import {Toasts} from './ui/Toasts';

// 执行引擎由应用入口按需装配，画布 Store 与轻量历史索引不反向加载它。
configureAgentLedgerLoader(async () => { await import("./core/agentRuntime/store"); });

/** 前后对比：拖动分割线擦看原图 ↔ 结果 */
function CompareWipe({ before, after }: { before: string; after: string }) {
  const [pos, setPos] = useState(50);
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.buttons !== 1) return;
    const r = e.currentTarget.getBoundingClientRect();
    setPos(Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100)));
  };
  return (
    <div
      className="cmp-wipe"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const r = e.currentTarget.getBoundingClientRect();
        setPos(Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100)));
      }}
      onPointerMove={move}
    >
      <img src={after} alt="" draggable={false} />
      <img src={before} alt="" draggable={false} className="cw-before" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }} />
      <div className="cw-bar" style={{ left: `${pos}%` }}>
        <i>⟷</i>
      </div>
      <span className="cw-tag l">原图</span>
      <span className="cw-tag r">结果</span>
    </div>
  );
}

/**
 * 灯箱（全屏预览）— 普通图片支持滚轮缩放（0.5~10 倍，以指针为中心）、放大后拖动平移、
 * 双击 3 倍/复位、Esc 关闭、0 复位、右下角工具条；有「原图」时仍可切换前后对比滑块（对比模式不缩放）。
 */
export function Lightbox() {
  const src = useUi((s) => s.lightbox);
  const before = useUi((s) => s.lightboxBefore);
  const kind = useUi((s) => s.lightboxKind);
  const set = useUi((s) => s.setLightbox);
  const list = useUi((s) => s.lightboxList);
  const setList = useUi((s) => s.setLightboxList);
  const [comparing, setComparing] = useState(false);
  const zoom = useZoomPan({ resetKey: src, enabled: !!src && kind !== "video" && !list, keyboard: "reset" });
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    setComparing(false);
    setMenu(null);
  }, [src]);

  // Esc 先关菜单，再关灯箱；缩放快捷键由共享查看器处理。
  useEffect(() => {
    if (!src) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (menu) setMenu(null);
        else {
          set(null);
          setList(null);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [src, menu, set, setList]);

  if (!src) return null;
  const fit = zoom.fit;
  const copy = async () => {
    try {
      await copyImageToClipboard(src);
      toast("已复制原图 PNG", "ok");
    } catch (e) {
      toast(errMsg(e), "err");
    }
  };
  const save = async () => {
    try {
      const galleryItem = useUi.getState().gallery.find((item) => item.kind === "image" && item.src === src);
      const path = await saveImageAs(src, useSettings.getState().settings.save, {
        prompt: galleryItem?.prompt,
        model: galleryItem?.model,
      });
      if (path) toast(`已保存 → ${path}`, "ok");
      else if (!isTauri) toast("已开始下载", "ok");
    } catch (e) {
      toast(errMsg(e), "err");
    }
  };
  if (list) {
    // 对比视图：同节点多张结果并排（点某张切到单图放大模式；Esc/点背景关闭）
    return (
      <div className="lightbox" onClick={() => setList(null)}>
        <div className="lb-grid" onClick={(e) => e.stopPropagation()}>
          <div className="lb-grid-title">对比视图 · {list.length} 张（点图放大查看 · Esc 关闭）</div>
          <div className="lb-grid-body">
            {list.map((s, i) => (
              <img
                key={i}
                src={s}
                alt=""
                onClick={() => {
                  setList(null);
                  set(s);
                }}
              />
            ))}
          </div>
        </div>
      </div>
    );
  }
  if (kind === "video") {
    return (
      <div className="lightbox" onClick={() => set(null)}>
        <video src={src} controls autoPlay onClick={(e) => e.stopPropagation()} />
      </div>
    );
  }

  return (
    <>
      <div
        className="lightbox"
        onClick={() => set(null)}
        onContextMenu={(event) => {
          event.preventDefault();
          setMenu({ x: event.clientX, y: event.clientY });
        }}
      >
        {before && comparing ? (
          <CompareWipe before={before} after={src} />
        ) : (
          <ZoomPanImage
            src={src}
            zoom={zoom}
            onImageClick={() => set(null)}
            toolbarExtra={<button className="btn sm" title="复制原图 PNG 到系统剪贴板" onClick={() => void copy()}><IcCopy size={14} /> 复制</button>}
          />
        )}
        {before ? (
          <button
            className="btn lb-cmp"
            onClick={(e) => {
              e.stopPropagation();
              setComparing(!comparing);
            }}
          >
            {comparing ? "退出对比" : "⟷ 对比原图"}
          </button>
        ) : null}
      </div>
      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            { label: "复制图片", icon: <IcCopy size={14} />, onClick: () => void copy() },
            { label: "另存为…", icon: <IcDownload size={14} />, onClick: () => void save() },
            { label: "适应窗口", icon: <IcFit size={14} />, onClick: fit },
            { label: "关闭", icon: <IcClose size={14} />, onClick: () => set(null) },
          ]}
        />
      ) : null}
    </>
  );
}

/** 顺序预览播放器：时间线粗剪「预览成片」——按片段顺序自动连播，拼接前先看效果 */
function SeqPlayer() {
  const items = useUi((s) => s.seqPreview);
  const set = useUi((s) => s.setSeqPreview);
  const [i, setI] = useState(0);
  const vref = useRef<HTMLVideoElement>(null);
  const next = () => setI((v) => (items && v < items.length - 1 ? v + 1 : v));
  useEffect(() => setI(0), [items]);
  // 入出点生效（3.4）：载入后跳到入点；播放越过出点自动接下一段（与导出入出点同源）
  useEffect(() => {
    const v = vref.current;
    const it = items?.[Math.min(i, (items?.length ?? 1) - 1)];
    if (!v || !it) return;
    const seek = () => {
      if (it.inSec && it.inSec > 0.05) v.currentTime = it.inSec;
      void v.play().catch(() => {});
    };
    v.addEventListener("loadedmetadata", seek, { once: true });
    if (v.readyState >= 1) seek();
    return () => v.removeEventListener("loadedmetadata", seek);
  }, [i, items]);
  useEffect(() => {
    const onTime = () => {
      const v = vref.current;
      const it = items?.[Math.min(i, (items?.length ?? 1) - 1)];
      if (!v || !it?.outSec || v.seeking) return;
      if (v.currentTime >= it.outSec - 0.05) {
        if (i < (items?.length ?? 1) - 1) next();
        else {
          v.pause();
          v.currentTime = it.outSec - 0.05;
        }
      }
    };
    const v = vref.current;
    v?.addEventListener("timeupdate", onTime);
    return () => v?.removeEventListener("timeupdate", onTime);
  });
  if (!items?.length) return null;
  const idx = Math.min(i, items.length - 1);
  const it = items[idx];
  return (
    <div className="lightbox" onClick={() => set(null)}>
      <div className="seq-wrap" onClick={(e) => e.stopPropagation()}>
        <video
          ref={vref}
          key={idx}
          src={it.url}
          controls
          autoPlay
          onEnded={next}
        />
        <div className="seq-bar glass">
          <button className="btn sm" disabled={idx === 0} style={{ opacity: idx === 0 ? 0.4 : 1 }} onClick={() => setI(idx - 1)}>
            上一段
          </button>
          <span>
            第 {idx + 1} / {items.length} 段 · {it.inSec || it.outSec ? `入出点 ${it.inSec ?? 0}–${it.outSec ?? "末"}s · ` : ""}播完自动接下一段
          </span>
          <button
            className="btn sm"
            disabled={idx === items.length - 1}
            style={{ opacity: idx === items.length - 1 ? 0.4 : 1 }}
            onClick={() => setI(idx + 1)}
          >
            下一段
          </button>
          <button className="btn sm" onClick={() => set(null)}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}

const CloudShell = import.meta.env.VITE_APP_MODE === "web" && isWebCloudApp
  ? lazy(() => import("./modules/cloud/CloudShell")) : null;
const Workbench = lazy(() => import("./modules/workbench/ExperimentalWorkbench"));

export default function App() {
  return CloudShell
    ? <Suspense fallback={null}><CloudShell><CanvasApp /></CloudShell></Suspense>
    : <CanvasApp />;
}

function CanvasApp() {
  const [ready, setReady] = useState(false);
  const agentOpen = useUi((s) => s.agentOpen);
  const [keepAgent, setKeepAgent] = useState(agentOpen);
  useEffect(() => {
    if (agentOpen) {
      setKeepAgent(true);
      return;
    }
    const timer = window.setTimeout(() => setKeepAgent(false), 210);
    return () => window.clearTimeout(timer);
  }, [agentOpen]);
  const panels = useUi(useShallow(s=>({settingsOpen:s.settingsOpen,onboardingOpen:s.onboardingOpen,templateMgrOpen:s.templateMgrOpen,comfySyncOpen:s.comfySyncOpen,skillMgrOpen:s.skillMgrOpen,directorOpen:s.directorOpen,localLlmSetupOpen:s.localLlmSetupOpen,layerEditorNodeId:s.layerEditorNodeId,vectorRebuildNodeId:s.vectorRebuildNodeId})));

  useEffect(() => {
    void Promise.all([
      useSettings.getState().init(),
      // 本地 GGUF 模型注册表：必须在 settingsStore.init 之后（resolveModelCard 注入虚拟服务商时读取它）
      // 但 settingsStore.init 内部已 fire-and-forget 调了 useLocalGguf.init()，
      // 这里显式再调一次保证 loaded（initOnce 幂等，不会重复加载）
      useLocalGguf.getState().init(),
      useLocalAsr.getState().init(),
      useBoard.getState().init(),
      useDesign.getState().init(),
      useComfy.getState().init(),
      useAssets.getState().init(),
      useTemplates.getState().init(),
      useAgent.getState().initPrefs(),
      initAgentProposals().catch(() => toast("待确认修改恢复失败，原记录已保留", "err")),
      useGenPref.getState().init(),
      useUsage.getState().init(),
      useDirector.getState().init(),
      useSkills.getState().init(),
    ]).then(async () => {
      await (await import("./core/agentRuntime/agentCanvasRouting")).initAgentCanvasRouting();
      // 已授权新目标注册真实质量/交付门，账本异常不妨碍原工作台打开。
      try {
        const [goalHost, goalLifecycle, goalRuns] = await Promise.all([import("./core/agentRuntime/goalSupervisorHost"), import("./core/agentRuntime/goalLifecycleHost"), import("./core/agentRuntime/store")]);
        goalHost.configureAgentGoalLifecycleHooks({
          beforeDecision: (run, signal) => goalLifecycle.prepareAgentGoalLifecycle(run.id, signal),
          verifyDelivery: (run, coverage, signal) => goalLifecycle.verifyAgentGoalDelivery(run.id, coverage, signal),
        });
        await goalRuns.loadAgentRuns();
        void goalLifecycle.resumeAgentGoalLifecycles().catch(() => toast("自主目标恢复待核对，请到创作助手查看原记录", "err"));
      } catch { toast("自主任务账本读取待核对，原记录已保留", "err"); }
      // 修复历史超长错误及热更新中的内存状态，不删除节点、图像或撤销记录。
      useBoard.getState().compactErrors();
      useUi.setState(s => ({errlog:s.errlog.map(e=>({...e,message:compactError(e.message)})),toasts:s.toasts.map(t=>({...t,msg:compactError(t.msg)}))}));
      void import("./core/stores/logStore").then(m=>m.useRunLog.getState().compactErrors());
      // 仅消费用户提供的本机导入单，正常启动不触发模型目录查询。
      void import("./core/modelCatalog").then(m => m.applyPendingModelUpgrade()).catch(() => toast("模型批量导入未完成，请到设置检查", "err"));
      // 导演台：恢复上次中断的任务（运行中的标中断，不静默重置）
      const { recoverInterruptedTasks } = await import("./core/directorQueue");
      recoverInterruptedTasks();
      // 任务中心读取原画布计划账本；侧栏关闭也应展示既有待复核/中断任务。
      void import('./core/canvasTask/execution').then(m=>m.restoreCanvasPlanJobs()).catch(()=>toast('画布任务恢复未完成，请到创作助手查看原记录', 'err'));
      setReady(true);
      if (autoOpenOnboarding(isTauri, useSettings.getState().settings.onboarding)) useUi.getState().openOnboarding();
      if (nativeWorkbenchQaProfile) return;
      // Photoshop 专用环回桥；插件发送像素后复用现有资产库，不触发模型任务。
      void import('./core/photoshopBridge/adapter').then(m=>m.startPhotoshopBridge()).catch(()=>toast('Photoshop 连接服务未能启动，请检查应用目录权限','err'));
      // Comfy 工作流同步：设置就绪后恢复来源与监听（开关关闭/浏览器预览时内部直接返回）
      void import("./core/comfySync/engine").then((m) => m.startEngine());
      // MCP 服务器：设置就绪后连接并把工具注册进能力层（无服务器时同步为空操作）
      void import("./core/capability/mcp").then((m) => m.initMcpSync());
      // 本机 MCP 服务：独立启停，仅在用户开启后监听环回端口。
      void import("./core/localMcp/runtime").then((m) => m.initLocalMcp());
      // Eagle 资产桥：设置与资产库都就绪后才连接（未启用时不发任何请求）
      void (async () => {
        try {
          const { isTauri } = await import("./core/utils");
          if (!isTauri) return;
          const [{ listen }, engine] = await Promise.all([import("@tauri-apps/api/event"), import("./core/eagleSyncEngine")]);
          engine.restoreEagleQueue();
          await engine.detect();
          engine.scheduleScan();
          // Eagle 插件经本地桥转发的动作（导入选中项 / 发送到画布 / 定位资产）
          await listen<{ kind: string; itemIds: string[]; target?: string }>("eagle-bridge-action", (e) => {
            void engine.handleBridgeAction(e.payload);
          });
        } catch {
          /* 未启用/桌面外环境静默 */
        }
      })();
    });
    // 便携版每次启动都核对桌面快捷方式；新解压路径覆盖同名旧链接，已正确指向当前程序时不重复写。
    // 不能用跨版本共享的 localStorage 一次性标记，否则换新版目录后桌面仍会启动旧程序。
    void (async () => {
      try {
        if (!isTauri || nativeWorkbenchQaProfile) return;
        if (!(await isPortable())) return;
        const { invoke } = await import("@tauri-apps/api/core");
        const r = await invoke<{ created: boolean; updated: boolean }>("create_desktop_shortcut", {
          name: "MOMO 智能画布",
        });
        if (r.created) toast("已为便携版创建桌面快捷方式", "ok");
        else if (r.updated) toast("桌面快捷方式已更新为当前便携版", "ok");
      } catch {
        /* 创建失败不打扰用户（可能被安全软件拦截），下次启动重试 */
      }
    })();
    // 启动 5 秒后静默检查一次更新（失败不打扰）
    const t = setTimeout(() => {
      if (!nativeWorkbenchQaProfile) void autoCheckOnStart((info) => {
        toast(`发现新版本 v${info.version} —— 到「设置 → 关于与更新」一键升级`, "info");
      });
    }, 5000);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!ready || !nativeWorkbenchQaProfile) return;
    let disposed = false;
    let saving = false;
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/window").then(async ({ getCurrentWindow }) => {
      const off = await getCurrentWindow().onCloseRequested(async event => {
        event.preventDefault();
        if (saving) return;
        saving = true;
        try {
          await Promise.all([flushBoards(), flushAssets(), flushOpenAgentConversation()]);
          const { exit } = await import("@tauri-apps/plugin-process");
          await exit(0);
        } catch {
          saving = false;
          toast("试验工程保存失败，窗口仍保留。请检查 G 盘后重新关闭。", "err");
        }
      });
      if (disposed) off();
      else unlisten = off;
    }).catch(() => toast("无法启用关闭前保存，请等编辑自动保存后再关闭试验窗口。", "err"));
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [ready]);

  /* 屏蔽 webview 默认右键菜单（右键用于平移画布）与 Ctrl+滚轮页面缩放 */
  useEffect(() => {
    const onCtx = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable) return;
      e.preventDefault();
    };
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) e.preventDefault();
    };
    window.addEventListener("contextmenu", onCtx);
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.removeEventListener("contextmenu", onCtx);
      window.removeEventListener("wheel", onWheel);
    };
  }, []);

  if (!ready) {
    return (
      <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <IcLogo size={56} />
      </div>
    );
  }

  const canvas = <SmartCanvas />;
  const assistant = (agentOpen || keepAgent) ? <Suspense fallback={<div role="status" className="agent-panel workspace-panel-loading"><span className="gp-hint">加载中…</span></div>}><AgentPanel /></Suspense> : null;
  return (
    <ReactFlowProvider>
      <Suspense fallback={null}><Workbench canvas={canvas} assistant={assistant} /></Suspense>
      {panels.settingsOpen && <Suspense fallback={<div role="status">加载中…</div>}><SettingsDialog /></Suspense>}
      {panels.templateMgrOpen && <Suspense fallback={<div role="status">加载中…</div>}><TemplateManager /></Suspense>}
      {panels.comfySyncOpen && <Suspense fallback={<div role="status">加载中…</div>}><SyncCenter /></Suspense>}
      <AssetLibrary />
      {panels.skillMgrOpen && <Suspense fallback={<div role="status">加载中…</div>}><SkillManager /></Suspense>}
      {panels.directorOpen && <Suspense fallback={<div role="status">加载中…</div>}><DirectorStudio /></Suspense>}
      <GgufImportDialog />
      <ComfyLauncherPicker />
      {panels.localLlmSetupOpen && <Suspense fallback={<div role="status">加载中…</div>}><LocalLlmSetup /></Suspense>}
      <Lightbox />
      <SeqPlayer />
      {panels.layerEditorNodeId && <Suspense fallback={<div role="status">加载中…</div>}><LayerEditor /></Suspense>}
      {panels.vectorRebuildNodeId && <Suspense fallback={<div role="status">加载中…</div>}><VectorRebuildPanel /></Suspense>}
      {panels.onboardingOpen && <Suspense fallback={null}><OnboardingDialog /></Suspense>}
      <Toasts />
    </ReactFlowProvider>
  );
}
