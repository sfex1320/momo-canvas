import {useRunTasks,configureRunTaskNotifications,isRunTaskError,markRunViewed,runTaskLabel,type RunTask,type RunCompletion} from "../runControl";
import { compactError } from "../errorText";
import { isOnboardingError } from "../onboarding";
import { configureBrowserStorageNotifications } from "../browserStorage";
import { create } from "zustand";
import { uid } from "../utils";
import { humanizeError } from "../errorHelp";
import { notifyError } from "../sound";
import type { EditChannel, GalleryItem } from "../types";
import type { CaptionSpec, CaptionResult } from "../imageCaption";

export type Toast = { id: string; msg: string; type: "info" | "ok" | "err"; action?: {label:string; run:()=>void}; runId?:string };

export type SettingsHighlight = {
  engineId: string;
  reason?: string;
  nonce: number;
  returnAction?: () => void;
};

export type OpenSettingsOptions = {
  highlightEngineId?: string;
  reason?: string;
  returnAction?: () => void;
};

// 同一毫秒内的连续跳转也要触发新的高亮。
let lastSettingsHighlightNonce = 0;

/** n 等分的内部切割线位置（归一化，不含 0/1）——宫格切分「重置均分」与默认值共用 */
export const evenSplit = (n: number) => Array.from({ length: Math.max(0, n - 1) }, (_, i) => (i + 1) / n);

/** 报错历史条目（报错中心） */
export type ErrLogItem = { id: string; time: number; source: string; message: string };

/** 节点图片直接编辑会话（悬浮工具条「编辑」进入）：crop=裁剪；inpaint=局部重绘；mark=标记并合成；gridsplit=宫格切分 */
export type MediaEditState = {
  nodeId: string;
  mode: "crop" | "inpaint" | "mark" | "gridsplit" | "outpaint" | "caption" | "blurSharpen";
  /** 模糊锐化：参数只在会话记忆，不改原节点。 */
  filterMode?: 'blur' | 'sharpen';
  blurRadius?: number;
  sharpenAmount?: number;
  filterSessionId?: string;
  filterSource?: string;
  filterDragging?: boolean;
  filterCompare?: boolean;
  filterError?: string;
  filterPreviewBusy?: boolean;
  /** caption：只在当前编辑会话保留本地预览，不写入全局设置。 */
  caption?: CaptionSpec;
  captionPreview?: CaptionResult;
  captionPreviewSource?: string;
  captionError?: string;
  captionPreviewBusy?: boolean;
  /** inpaint：当前蒙版 dataURL（与原图同尺寸 PNG，白=重绘区），笔触松手时写回 */
  mask?: string;
  /** inpaint：涂抹工具（画笔/框选/橡皮） */
  tool: "brush" | "rect" | "ellipse" | "eraser";
  /** 本次运行内记忆，不写节点或全局设置。 */
  modelId?: string;
  preserveInpaint: boolean;
  preserveOutpaint: boolean;
  /** inpaint：笔刷直径（原图像素） */
  brush: number;
  /** mark：彩色标记工具与当前合成层 */
  markTool: "brush" | "point" | "rect" | "roundRect" | "eraser";
  markColor: string;
  markOpacity: number;
  mark?: string;
  /** inpaint：「把选区改成什么」提示词 */
  prompt: string;
  /** inpaint：模型通道（默认 auto） */
  channel: EditChannel;
  /** crop：框选比例约束（free = 自由） */
  aspect: string;
  /** crop：当前框选（归一化 0-1），松手时写回 */
  rect?: { x: number; y: number; w: number; h: number };
  /** gridsplit：行列数（1-5，自定义选格器决定） */
  gridRows: number;
  gridCols: number;
  /** gridsplit：内部切割线位置（归一化 0-1 升序，不含 0/1；竖线 cols-1 条 / 横线 rows-1 条），可在图上拖动 */
  gridXs: number[];
  gridYs: number[];
  /** gridsplit：已选格子（"r-c"），按点击顺序 */
  gridPicked: string[];
  /** 工具条按钮 → EditSurface 的动作信号（+1 触发一次） */
  undoTick: number;
  clearTick: number;
};

// 关闭会话后仍保留编辑习惯；应用重启恢复默认。
const runningMediaEdits=new Map<string,MediaEditState>();
let mediaEditMemory: Partial<MediaEditState> = {};
function rememberMediaEdit(me: MediaEditState) {
  if(Object.values(useRunTasks.getState().tasks).some(t=>t.nodeId===me.nodeId))runningMediaEdits.set(me.nodeId,me);
  const { tool, brush, modelId, preserveInpaint, preserveOutpaint, channel, markTool, markColor, markOpacity, mode, gridRows, gridCols, filterMode, blurRadius, sharpenAmount } = me;
  // 不持有大尺寸蒙版或标记 dataURL。
  mediaEditMemory = { tool, brush, modelId, preserveInpaint, preserveOutpaint, channel, markTool, markColor, markOpacity, mode, gridRows, gridCols, filterMode, blurRadius, sharpenAmount };
}

export type AddMenuState = {
  /** 画布 flow 坐标（落点） */
  flowX: number;
  flowY: number;
  /** 屏幕坐标（菜单定位） */
  screenX: number;
  screenY: number;
  /** 从某个输出拖线松手时：来源节点，用于自动连线 */
  sourceNode?: string;
  /** 拖线时冻结多选和画布归属，菜单期间改选区不改变这次连线。 */
  sourceNodes?: string[];
  sourceBoardId?: string;
  sourcePort?: "text" | "image" | "video" | "audio";
} | null;

type UiState = {
  precisionNavigation:{nodeId:string;itemId:string;src:string;mode:'refine'|'extract'}|null;
  nodeEditNavigation:{nodeId:string;view:string}|null;
  runNavigation: (RunTask & {nodeId:string;boardId:string;nonce:number}) | null;
  navigateRun: (task:RunTask) => void;
  runWindowRequest: number;
  sceneEditorNodeId: string | null;
  layerEditorMode: "quick" | "poster" | null;
  quickElementStep: 1 | 2 | 3 | 5 | null;
  zen: boolean;
  /** Agent 模式：全屏对话式创作，覆盖画布 */
  agentOpen: boolean;
  galleryOpen: boolean;
  settingsOpen: boolean;
  settingsTab: string;
  onboardingOpen: boolean;
  settingsProviderCreate: boolean;
  /** 设置里的服务商编辑浮出面板是否打开（主窗口需要让位左移） */
  sideEditorOpen: boolean;
  templateMgrOpen: boolean;
  /** 打开模板管理器时要直接进入编辑的模板 id（设置页卡片「编辑」用） */
  templateMgrEdit: string | null;
  /** Skill 管理器弹层 */
  skillMgrOpen: boolean;
  /** Comfy 工作流同步中心弹层 */
  comfySyncOpen: boolean;
  /** 导演台全屏工作台 */
  directorOpen: boolean;
  /** GGUF 导入向导弹层 */
  ggufImportOpen: boolean;
  /** 本地模型引擎（llama-server）配置弹层 */
  localLlmSetupOpen: boolean;
  /** 打开导演台时的画布节点 id */
  directorNodeId: string | null;
  /** 3.5 P0：当前打开的导演项目 id（canonical——按它解析项目，nodeId 仅作画布定位兜底） */
  directorProjectId: string | null;
  lightbox: string | null;
  /** 灯箱对比模式的「原图」：非空时灯箱显示前后对比滑块 */
  lightboxBefore: string | null;
  /** 灯箱内容类型：video 时用 <video> 播放（节点上只显示封面帧，点开才真正播放） */
  lightboxKind: "image" | "video";
  /** 对比视图：同节点多张结果并排（网格灯箱），点某张切到单图放大模式 */
  lightboxList: string[] | null;
  setLightboxList: (v: string[] | null) => void;
  /** 顺序预览播放列表（时间线粗剪「预览成片」）：非空时全屏播放器逐段自动连播 */
  /** 顺序预演条目：url + 可选入出点（秒）——与导出入出点同源 */
  seqPreview: Array<{ url: string; inSec?: number; outSec?: number }> | null;
  addMenu: AddMenuState;
  gallery: GalleryItem[];
  toasts: Toast[];
  /** 报错历史（报错中心） */
  errlog: ErrLogItem[];
  errlogOpen: boolean;
  /** 运行日志面板开关（标题栏按钮与快捷键共用） */
  runLogOpen: boolean;
  setRunLogOpen: (v: boolean) => void;
  errlogUnread: number;
  /** 拖拽中将要自动连线的两个节点 id（高亮提示） */
  proxHint: string[] | null;
  /** 拖动吸附对齐的参考线（flow 坐标：x = 竖线，y = 横线；null = 不显示） */
  alignGuides: { x: number | null; y: number | null } | null;
  /** 当前工具：move = 移动工具（左键拖空白平移）；select = 框选模式 */
  tool: "move" | "select";
  /** 建组模式：在画布上框画区域成组 */
  groupDraw: boolean;
  /** 拖动节点后抑制生成设置面板（只有点击节点才重新显示） */
  genPanelSuppressed: boolean;
  /** 进行中的节点图片直接编辑会话（裁剪框选 / 蒙版涂抹）；同时只允许一个 */
  mediaEdit: MediaEditState | null;
  /** 全屏图片分层工作台当前来源节点；不创建处理节点 */
  layerEditorNodeId: string | null;
  planarSheetNodeId: string | null;
  /** 矢量重建面板（VEC-04）当前来源节点；核心草稿由 core/vectorRebuild 管理 */
  vectorRebuildNodeId: string | null;
  /** 打开中的「上游传入」预览弹窗（节点 id 列表） */
  upPop: string[];
  /** 弹窗锁定：锁定后预览弹窗不因点击画布/其他节点而收起（全局生效） */
  popLock: boolean;
  /** 画布内搜索节点（Ctrl+F） */
  searchOpen: boolean;
  /** Spotlight 快速添加（Ctrl+K）：搜索节点/模板并添加到画布 */
  spotlightOpen: boolean;
  /** AI 布线助手：一句话生成工作流方案 */
  aiWireOpen: boolean;

  toggleUpPop: (id: string) => void;
  closeUpPop: (id: string) => void;
  togglePopLock: () => void;
  setSearchOpen: (v: boolean) => void;
  setSpotlightOpen: (v: boolean) => void;
  setAiWireOpen: (v: boolean) => void;
  toggleZen: () => void;
  setAgentOpen: (v: boolean) => void;
  setGenPanelSuppressed: (v: boolean) => void;
  setGalleryOpen: (v: boolean) => void;
  settingsHighlight: SettingsHighlight | null;
  clearSettingsHighlight: () => void;
  openSettings: (tab?: string, options?: OpenSettingsOptions) => void;
  closeSettings: () => void;
  openOnboarding: () => void;
  closeOnboarding: () => void;
  setSideEditorOpen: (v: boolean) => void;
  setTemplateMgr: (v: boolean, editId?: string | null) => void;
  setSkillMgrOpen: (v: boolean) => void;
  setComfySyncOpen: (v: boolean) => void;
  setDirectorOpen: (v: boolean) => void;
  setGgufImportOpen: (v: boolean) => void;
  setLocalLlmSetupOpen: (v: boolean) => void;
  setLightbox: (src: string | null, before?: string | null, kind?: "image" | "video") => void;
  setSeqPreview: (items: Array<{ url: string; inSec?: number; outSec?: number }> | null) => void;
  setAddMenu: (v: AddMenuState) => void;
  setProxHint: (ids: string[] | null) => void;
  setAlignGuides: (g: { x: number | null; y: number | null } | null) => void;
  toggleTool: () => void;
  setGroupDraw: (v: boolean) => void;
  /** 进入节点图片直接编辑（同一时刻仅一个会话；重复进入同节点同模式 = 无操作） */
  openMediaEdit: (nodeId: string, mode: MediaEditState["mode"]) => void;
  patchMediaEdit: (p: Partial<MediaEditState>) => void;
  closeMediaEdit: () => void;
  setLayerEditorNodeId: (id: string | null) => void;
  setPlanarSheetNodeId: (id: string | null) => void;
  setVectorRebuildNodeId: (id: string | null) => void;
  addGallery: (item: Omit<GalleryItem, "id" | "time">) => void;
  toast: (msg: string, type?: Toast["type"], action?:Toast["action"]) => void;
  /** 记录一次报错：进报错中心 + 弹可点击的错误弹窗 */
  pushError: (source: string, message: string, options?:{silent:boolean}) => void;
  setErrlogOpen: (v: boolean) => void;
  clearErrlog: () => void;
};

export const useUi = create<UiState>((set) => ({
  precisionNavigation:null,nodeEditNavigation:null, runNavigation:null, sceneEditorNodeId:null, layerEditorMode:null,quickElementStep:null,runWindowRequest:0,
  navigateRun:task=>{
    if('id' in task)markRunViewed((task as RunCompletion).id);
    if(task.nodeId&&task.boardId)set({runNavigation:{...task,nodeId:task.nodeId,boardId:task.boardId,nonce:Date.now()},genPanelSuppressed:false});
    else if(task.scope==='global'){
      if(task.reopen)task.reopen();
      else if(task.editView==='assistant')set({agentOpen:true,galleryOpen:false});
      else if(task.editView==='skills')set({skillMgrOpen:true});
      else if(task.editView==='errors')set({errlogOpen:true,errlogUnread:0});
      else if(task.editView)useUi.getState().openSettings(task.editView);
      else void import('../studio/jobCenter').then(({useJobCenter})=>useJobCenter.getState().setPanelOpen(true));
    }
  },
  zen: false,
  agentOpen: false,
  galleryOpen: false,
  settingsOpen: false,
  settingsTab: "models",
  settingsHighlight: null,
  onboardingOpen: false,
  settingsProviderCreate: false,
  sideEditorOpen: false,
  templateMgrOpen: false,
  templateMgrEdit: null,
  skillMgrOpen: false,
  comfySyncOpen: false,
  directorOpen: false,
  ggufImportOpen: false,
  localLlmSetupOpen: false,
  directorNodeId: null,
  directorProjectId: null,
  lightbox: null,
  lightboxBefore: null,
  lightboxKind: "image",
  lightboxList: null,
  setLightboxList: (v) => set({ lightboxList: v }),
  seqPreview: null,
  addMenu: null,
  gallery: [],
  toasts: [],
  errlog: [],
  errlogOpen: false,
  runLogOpen: false,
  setRunLogOpen: (v) => set({ runLogOpen: v }),
  errlogUnread: 0,
  proxHint: null,
  alignGuides: null,
  tool: "move",
  groupDraw: false,
  genPanelSuppressed: false,
  mediaEdit: null,
  layerEditorNodeId: null,
  planarSheetNodeId: null,
  vectorRebuildNodeId: null,
  upPop: [],
  popLock: false,
  searchOpen: false,
  spotlightOpen: false,
  aiWireOpen: false,

  setSearchOpen: (v) => set({ searchOpen: v }),
  setSpotlightOpen: (v) => set({ spotlightOpen: v }),
  setAiWireOpen: (v) => set({ aiWireOpen: v }),

  toggleUpPop: (id) =>
    set((s) => ({ upPop: s.upPop.includes(id) ? s.upPop.filter((x) => x !== id) : [...s.upPop, id] })),
  closeUpPop: (id) => set((s) => (s.upPop.includes(id) ? { upPop: s.upPop.filter((x) => x !== id) } : s)),
  togglePopLock: () => set((s) => ({ popLock: !s.popLock })),
  toggleZen: () => set((s) => ({ zen: !s.zen })),
  setAgentOpen: (v) => set({ agentOpen: v, ...(v ? { galleryOpen: false } : {}) }),
  setGenPanelSuppressed: (v) =>
    set((s) => (s.genPanelSuppressed === v ? s : { genPanelSuppressed: v })),
  setGalleryOpen: (v) => set({ galleryOpen: v, ...(v ? { agentOpen: false } : {}) }),
  openSettings: (tab, options) => set({
    settingsOpen: true,
    ...(tab ? { settingsTab: tab } : {}),
    settingsHighlight: options?.highlightEngineId ? {
      engineId: options.highlightEngineId,
      reason: options.reason,
      returnAction: options.returnAction,
      nonce: lastSettingsHighlightNonce = Math.max(Date.now(), lastSettingsHighlightNonce + 1),
    } : null,
  }),
  clearSettingsHighlight: () => set({ settingsHighlight: null }),
  closeSettings: () => set({ settingsOpen: false, settingsHighlight: null, sideEditorOpen: false, settingsProviderCreate: false }),
  openOnboarding: () => set({ onboardingOpen: true, settingsOpen: false, settingsHighlight: null, sideEditorOpen: false, errlogOpen: false }),
  closeOnboarding: () => set({ onboardingOpen: false }),
  setSideEditorOpen: (v) => set({ sideEditorOpen: v }),
  setTemplateMgr: (v, editId) => set({ templateMgrOpen: v, templateMgrEdit: v ? (editId ?? null) : null }),
  setSkillMgrOpen: (v) => set({ skillMgrOpen: v }),
  setComfySyncOpen: (v) => set({ comfySyncOpen: v }),
  setDirectorOpen: (v) => set({ directorOpen: v }),
  setGgufImportOpen: (v) => set({ ggufImportOpen: v }),
  setLocalLlmSetupOpen: (v) => set({ localLlmSetupOpen: v }),
  setLightbox: (src, before, kind) =>
    set({ lightbox: src, lightboxBefore: src ? (before ?? null) : null, lightboxKind: src ? (kind ?? "image") : "image" }),
  setSeqPreview: (items) => set({ seqPreview: items?.length ? items : null }),
  setAddMenu: (v) => set({ addMenu: v }),

  setProxHint: (ids) =>
    set((s) => {
      // 拖拽中每帧都会算一次，内容没变就不触发渲染
      if (s.proxHint === ids || (s.proxHint && ids && s.proxHint.join() === ids.join())) return s;
      return { proxHint: ids };
    }),
  setAlignGuides: (g) =>
    set((s) => {
      // 拖拽中每帧都会算一次，内容没变就不触发渲染
      if (s.alignGuides === g || (!s.alignGuides && !g)) return s;
      if (s.alignGuides && g && s.alignGuides.x === g.x && s.alignGuides.y === g.y) return s;
      return { alignGuides: g };
    }),

  toggleTool: () => set((s) => ({ tool: s.tool === "move" ? "select" : "move" })),
  setGroupDraw: (v) => set({ groupDraw: v }),

  openMediaEdit: (nodeId, mode) =>
    set((s) => {
      const running=Object.values(useRunTasks.getState().tasks).some(t=>t.nodeId===nodeId),saved=runningMediaEdits.get(nodeId);
      if(running&&saved?.mode===mode)return {mediaEdit:saved};
      const previous = s.mediaEdit ?? mediaEditMemory;
      return {
        // 保留上一次会话的笔刷/通道/工具习惯；宫格切分恢复上次的行列习惯，切割线重置均分
        mediaEdit: {
          nodeId,
          mode,
          ...(mode === "blurSharpen" ? { filterMode: previous.filterMode ?? "blur", blurRadius: previous.blurRadius ?? 8, sharpenAmount: previous.sharpenAmount ?? 60, filterSessionId: uid(), filterCompare: false, filterDragging: false } : {}),
          ...(mode === "caption" ? { caption: { text: "", position: "bottom" as const, size: "auto" as const, color: "#ffffff", strokeColor: "#000000", strokeWidth: .14, font: "auto", bold: true } } : {}),
          tool: previous.tool === "rect" || previous.tool === "ellipse" || previous.tool === "eraser" ? previous.tool : "brush",
          brush: previous.brush ?? 64,
          modelId: previous.modelId,
          preserveInpaint: previous.preserveInpaint ?? true,
          preserveOutpaint: previous.preserveOutpaint ?? true,
          markTool: previous.markTool ?? "brush",
          markColor: previous.markColor ?? "#ff3158",
          markOpacity: previous.markOpacity ?? 0.92,
          prompt: "",
          channel: previous.channel ?? "auto",
          aspect: "free",
          gridRows: previous.mode === "gridsplit" ? (previous.gridRows ?? 3) : 3,
          gridCols: previous.mode === "gridsplit" ? (previous.gridCols ?? 3) : 3,
          gridXs: evenSplit(previous.mode === "gridsplit" ? (previous.gridCols ?? 3) : 3),
          gridYs: evenSplit(previous.mode === "gridsplit" ? (previous.gridRows ?? 3) : 3),
          gridPicked: [],
          undoTick: 0,
          clearTick: 0,
        },
      };
    }),
  patchMediaEdit: (p) => set((s) => {
    if (!s.mediaEdit) return s;
    const mediaEdit = { ...s.mediaEdit, ...p };
    rememberMediaEdit(mediaEdit);
    return { mediaEdit };
  }),
  closeMediaEdit: () => set((s) => {
    if (s.mediaEdit) rememberMediaEdit(s.mediaEdit);
    return { mediaEdit: null };
  }),
  setLayerEditorNodeId: (id) => set(s=>{if(s.mediaEdit)rememberMediaEdit(s.mediaEdit);return { layerEditorNodeId: id, mediaEdit: null };}),
  setPlanarSheetNodeId: (id) => set(s=>{if(s.mediaEdit)rememberMediaEdit(s.mediaEdit);return id ? { planarSheetNodeId: null, layerEditorNodeId: id, layerEditorMode: "quick" as const, quickElementStep: 1 as const, mediaEdit: null } : { planarSheetNodeId: null };}),
  // 进入矢量重建同样结束图上编辑会话：面板只读节点已确认的主图，不混用未确认的编辑预览
  setVectorRebuildNodeId: (id) => set(s=>{if(s.mediaEdit)rememberMediaEdit(s.mediaEdit);return { vectorRebuildNodeId: id, mediaEdit: null };}),

  addGallery: (item) =>
    set((s) => ({ gallery: [{ ...item, id: uid(), time: Date.now() }, ...s.gallery].slice(0, 200) })),

  toast: (msg, type = "info", action) => {
    msg = compactError(msg);
    if(type==='err'&&!action&&isRunTaskError(msg))return;
    if(type==='err'&&isOnboardingError(msg))action={label:'打开新手引导',run:()=>useUi.getState().openOnboarding()};
    const id = uid(6);
    const runs=[...new Set(Object.values(useRunTasks.getState().tasks).map(t=>t.runId))];
    set((s) => ({ toasts: [...s.toasts, { id, msg, type, action,runId:!action&&runs.length===1?runs[0]:undefined }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, action ? 6000 : type === "err" ? 6000 : 3000);
    if (type === "err") console.warn("[toast]", msg);
  },

  pushError: (source, message, options) => {
    message = compactError(message);
    // 常见英文/网络报错先翻译成中文；原文保留在报错中心供排查
    const tip = humanizeError(message);
    const full = tip ? `${tip}\n—— 原始报错：${message}` : message;
    set((s) => ({
      errlog: [{ id: uid(6), time: Date.now(), source, message: full }, ...s.errlog].slice(0, 100),
      errlogUnread: s.errlogOpen ? s.errlogUnread : s.errlogUnread + 1,
    }));
    if(!options?.silent&&!isRunTaskError(message))useUi.getState().toast(`${source}：${tip ?? message}`, "err", isOnboardingError(message)?{label:'打开新手引导',run:()=>useUi.getState().openOnboarding()}:undefined);
    notifyError(source);
  },

  setErrlogOpen: (v) => set((s) => ({ errlogOpen: v, errlogUnread: v ? 0 : s.errlogUnread })),
  clearErrlog: () => set({ errlog: [], errlogUnread: 0 }),
}));

export const toast = (msg: string, type?: Toast["type"]) => useUi.getState().toast(msg, type);

/** 运行类报错统一入口：写入报错中心（点错误弹窗可查看历史） */
export const pushError = (source: string, message: string, options?: {silent: boolean}) => useUi.getState().pushError(source, message, options);

configureBrowserStorageNotifications(() => pushError("浏览器预览保存", "浏览器预览存储已满，本次画布未保存。桌面版不受影响；可删掉大图或换用桌面版。"));

useRunTasks.subscribe(s=>{for(const id of runningMediaEdits.keys())if(!Object.values(s.tasks).some(t=>t.nodeId===id))runningMediaEdits.delete(id);});

configureRunTaskNotifications({
  isViewing:task=>{
    const ui=useUi.getState();
    if(typeof document==='undefined')return false;
    if(task.kind==='精细蒙版')return !!task.nodeId&&!!document.querySelector(`[data-precision-node="${CSS.escape(task.nodeId)}"]`);
    if(task.scope==='global')return task.editView==='assistant'?ui.agentOpen:task.editView==='skills'?ui.skillMgrOpen:task.editView==='errors'?ui.errlogOpen:!!task.editView&&ui.settingsOpen&&ui.settingsTab===task.editView;
    if(task.editor==='vector')return ui.vectorRebuildNodeId===task.nodeId||!!ui.vectorRebuildNodeId&&ui.vectorRebuildNodeId===task.editView;
    if(task.editor==='quick'||task.editor==='planar'){const step=task.kind==='立体转平面矢量'?1:/识别|命名|检测/.test(task.kind)?2:3;return ui.layerEditorNodeId===task.nodeId&&!!document.querySelector(`.qe-dialog[data-parts-step="${step}"]`);}
    if(task.editor==='poster')return ui.layerEditorNodeId===task.nodeId&&!!document.querySelector('.poster-dialog:not(.qe-dialog)');
    if(task.editor==='scene')return ui.sceneEditorNodeId===task.nodeId;
    if(task.editor==='director')return ui.directorOpen&&ui.directorProjectId===task.projectId;
    if(task.editor==='media')return !!ui.mediaEdit&&ui.mediaEdit.nodeId===task.nodeId&&ui.mediaEdit.mode===task.mediaMode;
    if(task.editor==='edit')return !!task.nodeId&&!!document.querySelector(`[data-run-editor-node="${CSS.escape(task.nodeId)}"][data-run-editor-view="${CSS.escape(task.editView??'menu')}"]`);
    return false;
  },
  onComplete:rows=>{
    const failed=rows.filter(r=>r.status==='failed'),ui=useUi.getState();
    for(const row of failed){
      const message=compactError(row.error??'任务未完成');
      if(!ui.errlog.some(e=>e.time>=row.startedAt&&e.message.includes(message)))ui.pushError(runTaskTitle(row),message,{silent:true});
    }
    // 兼容旧入口先报错再 finally 的时序：升级为带查看的同一条通知，不重复两次红色提示。
    useUi.setState(s=>({toasts:s.toasts.filter(t=>!(t.type==='ok'&&rows.some(r=>r.id===t.runId))&&(t.type!=='err'||!failed.some(r=>r.id===t.runId||t.msg.includes(compactError(r.error??'')))))}));
    const viewing=rows.every(row=>row.viewed),elapsed=Math.max(...rows.map(row=>row.finishedAt-row.startedAt));
    const msg=rows.length===1?`${runTaskTitle(rows[0])}${failed.length?`失败：${compactError(rows[0].error??'任务未完成')}`:'已完成'}`:
      `${rows.length} 项任务结束 · ${rows.length-failed.length} 项完成${failed.length?` · ${failed.length} 项失败：${compactError(failed[0].error??'请查看报错中心')}`:''}`;
    ui.toast(viewing?`${msg} · 用时 ${Math.round(elapsed/1000)} 秒`:msg,failed.length?'err':'ok',failed.some(row=>isOnboardingError(row.error??''))?{label:'打开新手引导',run:()=>useUi.getState().openOnboarding()}:viewing?undefined:{label:'查看',run:()=>{if(rows.length===1)useUi.getState().navigateRun(rows[0]);else useUi.setState(s=>({runWindowRequest:s.runWindowRequest+1}));}});
  },
});
function runTaskTitle(task:RunTask){return runTaskLabel(task.title||task.kind);}
