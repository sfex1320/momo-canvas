import {AGENT_VIDEO_DURATION_FIELDS,validateAgentVideoDuration,readAgentVideoDuration,applyAgentVideoDuration,validateAgentVideoAspect,readAgentVideoAspect,applyAgentVideoAspect,validateAgentVideoAudio,readAgentVideoAudio,applyAgentVideoAudio} from '../agentRuntime/videoDurationPolicy';
import {AGENT_IMAGE_SIZE_FIELDS,validateAgentImageSize,readAgentImageSize,applyAgentImageSize,validateAgentImageCount,readAgentImageCount,applyAgentImageCount} from '../agentRuntime/imageSizePolicy';
import { compactError } from "../errorText";
import { configureAgentLedgerBoards, inspectBoardAgentRuns, archiveBoardAgentRuns, restoreBoardAgentRuns } from "../agentRuntime/boardLedger";
import { workbenchBoardFingerprint, materializeWorkbenchTransaction, type WorkbenchTransaction } from '../agentRuntime/canvasLayout';
import {agentComfyMapData,validateAgentComfyMappedSwap} from '../agentRuntime/inputReferenceScope';
import {validateAgentComfyReferenceSwap,agentComfyConfigurationData} from '../agentRuntime/inputConfiguration';
import {agentOutputGroupScope} from '../canvasTask/outputGroupScope';
import {agentFingerprint} from '../agentRuntime/fingerprint';
import { normalizeScene } from '../sceneComposite/state';
import { recoverPosterJob } from '../poster/state';
import { compactQuickElementJob } from '../quickElementRules';
import { expandProductMoves } from '../poster/products';
import { create } from "zustand";
import {
  applyNodeChanges,
  applyEdgeChanges,
  addEdge,
  type Edge,
  type NodeChange,
  type EdgeChange,
  type Connection,
} from "@xyflow/react";
import type { AppNode, BoardMeta, GroupData, GroupLayoutMode, ImageData, NodeKind, PortType, AgentInputGroupScopeProof, StoryboardData } from "../types";
import { absoluteNodePosition, GROUP_BODY_TOP, GROUP_PADDING as GP_PAD, groupNodeSize, isOrdinaryGroup, layoutGroupMembers, shrinkGroupGeometry } from "../groupLayout";
import { uid } from "../utils";
import { abortNode, abortNodeTasks, configureRunTaskContext, useRunTasks, taskSignal } from "../runControl";
import { loadJSON, loadJSONChecked, saveJSON } from "../persist";
import { externalizeBoards, gcBlobs, hydrateBoards } from "../blobStore";
import { migrateWorkspaceProjects, type WorkspaceProject } from "../workspaceProjects";
import { removeStoryboardShot, reorderStoryboard } from "../storyboardOrder";
import { timeStoryboardShots } from "../storyboardTiming";
import { isWebCloudApp } from "../../platform/env";
import { bindCloudSnapshot, requireCloudSpace } from "../../platform/cloudSession";
import { STYLE_CATEGORIES } from "../stylePresets";
import { useUi } from "./uiStore";
import { genPrefFor, useGenPref } from "./genPrefStore";
import { useDirector } from "./directorStore";
import type { ArrangeMode, ArrangeDirection, ArrangeResult } from "../nodeArrange";
import { hasSelectionOutput, planSelectionConnections, type ConnectionDirection, type SelectionConnectionResult } from "../multiConnect";
import { findNodePlacement, nodePlacementRects } from "../nodePlacement";

/** 拖动吸附对齐的阈值（flow 坐标 px） */
const ALIGN_SNAP = 6;
/** 拖出脱组的越界阈值：成员拖离组框超过该距离才脱组（防止贴边微调时误脱） */
const GROUP_ESCAPE = 96;

/* ---------- 节点默认数据 ---------- */
export function defaultData(kind: NodeKind): Record<string, unknown> {
  switch (kind) {
    case "imageEdit": return { status: "idle", results: [], picked: 0 };
    case "image":
    case "video":
    case "audio":
      return { status: "idle" };
    case "audioGen":
      return { status: "idle", text: "" };
    case "videoDub":
      return { status: "idle", mode: "replace" };
    case "videoEnhance":
      return { status: "idle", resolution: 1080, batchSize: 5, keepAudio: true, freeAfter: false };
    case "prompt":
      return { status: "idle", text: "" };
    case "chat":
      return { status: "idle", messages: [], draft: "", webSearch: false, showThinking: true };
    case "imageGen":
      return { status: "idle", prompt: "", size: "default", count: 1, results: [], picked: 0 };
    case "videoGen":
      return { status: "idle", prompt: "" };
    case "storyboard":
      return { status: "idle", story: "", count: 4, shotSec: 5, style: "", tone: "", shots: [] };
    case "enhanceLocal":
      return { status: "idle", preset: "balanced", target: "4k", tileSize: 0, detailStrength: 0, contentMode: "auto", dejpeg: "auto", bitDepth: 8, faceRestore: "identity", outputFormat: "png" };
    case "vectorize":
      return { status: "idle", preset: "auto", colorMode: "auto", hierarchical: "stacked", colorPrecision: 0, filterSpeckle: 0, pathPrecision: 2, geometry: false, quality: "balanced" };
    case "comfy":
      return { status: "idle", params: {}, results: [], picked: 0 };
    case "llmText":
      return { status: "idle", op: "optimize", custom: "", result: "" };
    case "combine":
      return { status: "idle", separator: "comma", extra: "" };
    case "sceneComposite":
      return normalizeScene({});
    case "stylePreset":
      return { status: "idle", category: STYLE_CATEGORIES[0], selected: [] };
    case "note":
      return { status: "idle", text: "", color: "yellow" };
    case "group":
      return { status: "idle" };
    case "relight":
      return { status: "idle", outMode: "image", azimuth: 0, elevation: 0, brightness: 50, color: "", rim: false, smart: false, results: [], picked: 0 };
    case "multiAngle":
      return { status: "idle", outMode: "image", preset: "custom", yaw: 0, pitch: 0, shot: 2, results: [], picked: 0 };
    case "charCard":
      return {
        status: "idle",
        outMode: "image",
        lang: "zh",
        style: "auto",
        deliverables: ["turnaround", "expressions", "outfits", "portrait", "sheet"],
        prompts: {},
        results: {},
      };
    case "ecomImage":
      return {
        status: "idle",
        outMode: "image",
        mode: "product",
        sliceCount: 6,
        aspect: "3:4",
        styleTone: "",
        h5StyleTone: "",
        productDesc: "",
        userRefs: [],
        slides: [],
      };
    case "director":
      return { status: "idle" };
  }
}

/* ---------- 端口能力 ---------- */
/** 节点输出端口类型；打光/多角度/角色卡按输出模式（出图/提示词）动态切换，需传入节点 data */
export function outPortType(kind: NodeKind, data?: Record<string, unknown>): PortType | null {
  switch (kind) {
    case "image":
    case "imageGen":
    case "imageEdit":
    case "enhanceLocal":
    case "sceneComposite":
      return "image";
    case "vectorize":
      return null; // 矢量产物是 SVG（导出用），不作位图串到下游（避免 SVG 喂超分解码失败）
    case "comfy": {
      // 最近一次只产出视频（如 SeedVR2 放大）→ 视频出口；只产出文本（如 Qwen 文本工作流）→ 文本出口；
      // 有图片或图文混合 → 图片出口（文本仍随统一端口下传）；无产出保持图片出口（缺省形态）
      const vids = (data?.videoResults as string[] | undefined)?.length ?? 0;
      const imgs = (data?.results as string[] | undefined)?.length ?? 0;
      const text = (data?.textOut as string | undefined)?.trim();
      if (vids && !imgs) return "video";
      if (!imgs && !vids && text) return "text";
      return "image";
    }
    case "relight":
    case "multiAngle":
    case "charCard":
    case "ecomImage":
      return data?.outMode === "prompt" ? "text" : "image";
    case "prompt":
    case "chat":
    case "llmText":
    case "combine":
    case "stylePreset":
    case "storyboard":
      return "text";
    case "video":
    case "videoGen":
    case "videoDub":
    case "videoEnhance":
      return "video";
    case "audio":
    case "audioGen":
      return "audio";
    case "note":
    case "group": // 组有 out-text / out-image 两个出口，走专门逻辑
      return null;
    case "director":
      // 有成片输出时是视频口；尚未导出时不向下游传值（返回 null）
      return data?.entry === "previz" ? "image" : data?.outputUrl ? "video" : null;
  }
}

/** 各节点的输入端口能力（自动连线 / 快速添加过滤共用） */
export const NODE_INPUTS: Record<NodeKind, { text?: boolean; image?: boolean; video?: boolean; audio?: boolean }> = {
  image: {},
  imageEdit: { image: true },
  video: {},
  audio: {},
  audioGen: { text: true },
  videoDub: { video: true, audio: true },
  videoEnhance: { video: true },
  prompt: {},
  stylePreset: {},
  note: {},
  chat: { text: true, image: true },
  imageGen: { text: true, image: true },
  videoGen: { text: true, image: true, video: true, audio: true },
  comfy: { text: true, image: true, video: true },
  llmText: { text: true, image: true },
  combine: { text: true },
  sceneComposite: { image: true },
  group: {},
  relight: { text: true, image: true },
  multiAngle: { text: true, image: true },
  charCard: { text: true, image: true },
  ecomImage: { text: true, image: true },
  storyboard: { text: true, image: true },
  enhanceLocal: { image: true },
  vectorize: { image: true },
  director: { text: true, image: true, video: true, audio: true },
};

/** 成组自动排布时的类别顺序：输入 → 智能处理 → 生成 → 备注 */
const KIND_RANK: Record<NodeKind, number> = {
  image: 0,
  imageEdit: 8.4,
  video: 0.5,
  audio: 0.6,
  prompt: 1,
  stylePreset: 2,
  chat: 3,
  llmText: 5,
  combine: 6,
  sceneComposite: 6.2,
  storyboard: 6.5,
  imageGen: 7,
  relight: 8,
  multiAngle: 9,
  enhanceLocal: 8.5,
  vectorize: 8.6,
  charCard: 10,
  ecomImage: 10.5,
  videoGen: 11,
  audioGen: 11.5,
  videoDub: 11.6,
  videoEnhance: 11.7,
  comfy: 12,
  note: 13,
  group: 14,
  director: 15,
};
function kindRank(kind: NodeKind): number {
  return KIND_RANK[kind] ?? 99;
}

export const NODE_LABEL: Record<NodeKind, string> = {
  image: "图片",
  imageEdit: "图片编辑",
  video: "视频",
  audio: "音频",
  audioGen: "生成音频",
  videoDub: "视频配音",
  videoEnhance: "视频放大",
  prompt: "提示词",
  chat: "对话",
  imageGen: "生成图像",
  videoGen: "生成视频",
  comfy: "ComfyUI",
  llmText: "文本处理",
  combine: "拼接文本",
  sceneComposite: "智能合成",
  stylePreset: "风格预设",
  note: "备注",
  group: "组",
  relight: "打光",
  multiAngle: "多角度",
  charCard: "角色卡",
  ecomImage: "电商长图",
  storyboard: "分镜",
  enhanceLocal: "本地放大",
  vectorize: "矢量",
  director: "导演台",
};

type BoardRecord = { meta: BoardMeta; nodes: AppNode[]; edges: Edge[] };

type PersistShape = {
  order: string[];
  activeId: string;
  boards: Record<string, BoardRecord>;
  projects?: Record<string, WorkspaceProject>;
  /** 画布历史（关闭的画布，可恢复/彻底删除） */
  archived?: Record<string, BoardRecord>;
};

type Snapshot = { nodes: AppNode[]; edges: Edge[] };

type BoardState = {
  applyWorkbenchTransaction:(boardId:string,expectedFingerprint:string,transaction:WorkbenchTransaction)=>void;
  compactErrors: () => void;
  loaded: boolean;
  boards: Record<string, BoardRecord>;
  projects: Record<string, WorkspaceProject>;
  order: string[];
  activeId: string;
  archived: Record<string, BoardRecord>;
  nodes: AppNode[];
  edges: Edge[];
  canUndo: boolean;
  canRedo: boolean;

  init: () => Promise<void>;
  /** 记录当前画布的视图位置（防抖持久化） */
  setViewport: (vp: { x: number; y: number; zoom: number }) => void;
  onNodesChange: (changes: NodeChange<AppNode>[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  onConnect: (conn: Connection) => void;
  /** 用户拖线的多选事务；程序化单线入口保持原语义。 */
  connectSelection: (conn: Connection, originId: string, direction: ConnectionDirection, selectedIds?: readonly string[]) => SelectionConnectionResult;
  /** 快速添加：创建和批量接线共享一次撤销；冻结画布与起点集合。 */
  addConnectedNode: (kind: NodeKind, pos: { x: number; y: number }, originId: string, direction?: ConnectionDirection, init?: Record<string, unknown>, selectedIds?: readonly string[], expectedBoardId?: string) => string;
  /** 旧平面稿只补一次溯源线；linked 标记独立于线，尊重用户手动删线。 */
  repairPlanarSheetLinks: (boardId?: string) => void;
  /** 显式输入更新：精确CAS、一次强撤销，只替换一个入边来源。 */
  replaceNodeInputEdges: (boardId: string, targetId: string, expected: Edge[], replacement: Edge[], groupScope?:AgentInputGroupScopeProof,mappedScope?:import('../types').AgentComfyMappedInputScope,referenceTransition?:import('../types').AgentInputRebindRecord) => void;
  /** 显式消费者集合：全部核对后，一个同步CAS和一个撤销快照，不逐项产生部分成功。 */
  replaceConsumerInputEdges: (boardId:string, changes:Array<{targetId:string;consumerKind?:'imageGen'|'videoGen';expected:Edge[];replacement:Edge[];mappedScope?:import('../types').AgentComfyMappedInputScope}>)=>void;
  replaceAgentNodeOutputs:(boardId:string,nodeId:string,before:Record<string,unknown>,after:Record<string,unknown>,groupConsumerIds?:string[])=>void;
  replaceAgentGroupReference:(boardId:string,proof:import('../types').AgentGroupReferenceReplacement)=>void;
  replaceAgentVideoDuration:(boardId:string,nodeId:string,before:import('../types').AgentVideoDurationValue,after:import('../types').AgentVideoDurationValue)=>void;
  replaceAgentVideoAspect:(boardId:string,nodeId:string,before:import('../types').AgentVideoAspectValue,after:import('../types').AgentVideoAspectValue)=>void;
  replaceAgentVideoAudio:(boardId:string,nodeId:string,before:import('../types').AgentVideoAudioValue,after:import('../types').AgentVideoAudioValue)=>void;
  replaceAgentImageSize:(boardId:string,nodeId:string,before:import('../types').AgentImageSizeValue,after:import('../types').AgentImageSizeValue)=>void;
  replaceAgentImageCount:(boardId:string,nodeId:string,before:import('../types').AgentImageCountValue,after:import('../types').AgentImageCountValue)=>void;
  replaceAgentImageSeed:(boardId:string,nodeId:string,before:import('../types').AgentSeedValue,after:import('../types').AgentSeedValue)=>void;
  addNode: (kind: NodeKind, pos: { x: number; y: number }, init?: Record<string, unknown>, boardId?: string) => string;
  /** 悬浮工具条「编辑处理」：在该节点下游新建一个处理节点（尺寸/裁剪/增强/扩图/重绘…）并连线、选中 */
  spawnEdit: (srcId: string, kind: NodeKind) => void;
  /** 插入一段现成子图（模板实例化/播种用）：一次快照、整体入画布并选中 */
  insertFragment: (nodes: AppNode[], edges: Edge[], options?: { expectedBoardId: string; preserveSelection: true; background?: boolean }) => void;
  applyPosterNodes: (boardId:string, groupId:string, nodes:AppNode[])=>void;
  updateData: (id: string, patch: Record<string, unknown>, opts?: { commit?: boolean; result?: boolean; bumpRev?: boolean; historyStep?: boolean; boardId?: string }) => void;
  removeNode: (id: string) => void;
  /** 删除事务：显式节点与连线共用一个完整快照，删除组仍表示解散。 */
  removeElements: (nodeIds: string[], edgeIds?: string[]) => void;
  duplicateNode: (id: string) => void;
  /** Alt+拖拽复制：整体复制给定节点（选中组时成员一并复制、组内互相连线保留、跨选集连线不带），
   *  副本落在原位置（调用方随即拖动副本），返回 旧id→新id 映射；一次快照 = 一步撤销 */
  cloneNodes: (ids: string[], options?: { recordUndo?: boolean }) => Map<string, string>;
  /** 多选工具条复制整个子图，落在最近空位。 */
  duplicateSelected: () => void;
  connectNodes: (source: string, target: string, targetHandle: string, sourceHandle?: string) => void;
  /** 拖拽结束后：鼠标命中/贴近两侧的节点自动连线（mouse 为松手时指针的画布坐标） */
  proximityConnect: (id: string, mouse?: { x: number; y: number } | null) => void;
  /** 把当前多选的节点打包成一个组（组框大小匹配所选范围） */
  groupSelected: () => void;
  createFolderGroup: (position: { x: number; y: number }, ids?: string[]) => void;
  ungroupNodes: (ids: string[]) => void;
  /** 在画布指定区域建组：区域内节点入组并自动排布 */
  groupInRect: (rect: { x: number; y: number; w: number; h: number }) => void;
  /** 普通组按已持久化模式重排；特殊组保持各自专用布局。 */
  relayoutGroup: (gid: string) => void;
  /** 普通组切换自动/行/列/规则网格，一次撤销并持久化。 */
  setGroupLayout: (gid: string, mode: GroupLayoutMode, columns?: 2 | 3) => void;
  /** 普通组原子重归属并排布；拖动已有快照时 recordUndo=false。 */
  addNodesToGroup: (gid: string, ids: string[], options?: { recordUndo?: boolean }) => boolean;
  /** 自动适应保持只扩不缩；显式 shrink 可收紧四边且保持成员绝对位置。 */
  fitGroupToMembers: (gid: string, options?: { shrink?: boolean; recordUndo?: boolean }) => void;
  /** 图层组原位摆放：按「成员 id → 组内坐标」映射写成员位置并设定组框尺寸（元素拆解「位置即语义」布局） */
  placeGroupMembers: (gid: string, pos: Record<string, { x: number; y: number }>, size: { w: number; h: number }, recordUndo?: boolean) => void;
  /** 忽略/恢复所选节点（忽略的节点半透明，不向下游传递数据） */
  toggleIgnoreSelected: () => void;
  /** 快捷键强制对齐：≥2 个所选顶层节点按主轴对齐（横向铺开 → 顶对齐成一排；纵向铺开 → 左对齐成一列）；单选吸到 20px 网格 */
  alignSelected: () => void;
  /** 实测尺寸的智能排列或显式对齐/分布，一次撤销。 */
  arrangeSelected: (mode?: ArrangeMode, direction?: ArrangeDirection, span?: number, scope?: "selection" | "board") => Promise<ArrangeResult | undefined>;
  /** 选中与矩形（flow 坐标）相交的连线（Ctrl 框选连线用） */
  selectEdgesInRect: (rect: { x: number; y: number; w: number; h: number }) => void;
  /** 解散所选的组（成员保留） */
  ungroupSelected: () => void;
  snapshot: (force?: boolean) => void;
  undo: () => void;
  /** 导演台 undo/redo 恢复：把快照里 director 节点的项目从归档移回 */
  restoreDirectorProjects: (nodes: AppNode[]) => void;
  redo: () => void;
  /** 一键清空当前画布（全部节点与连线；入撤销历史，Ctrl+Z 可整体恢复） */
  clearAll: () => void;

  newBoard: () => void;
  createProject: (name?: string) => string | undefined;
  renameProject: (id: string, name: string) => void;
  moveBoardToProject: (boardId: string, projectId: string) => void;
  moveStoryboardShot: (nodeId: string, from: number, to: number) => void;
  deleteStoryboardShot: (nodeId: string, index: number) => void;
  switchBoard: (id: string) => void;
  renameBoard: (id: string, name: string) => void;
  setProjectAssetHidden: (boardId: string, assetId: string, hidden: boolean) => void;
  /** 关闭画布 → 移入画布历史（可恢复） */
  archiveBoard: (id: string, options?: { confirmed?: boolean }) => Promise<boolean>;
  restoreBoard: (id: string) => Promise<void>;
  /** 从历史中彻底删除；任务花费和调用记录保留。 */
  purgeBoard: (id: string) => Promise<void>;
};

let saveTimer: ReturnType<typeof setTimeout> | null = null;
/** 保护模式：boards.json 读取失败且备份也救不回来时置位——本次运行不再写盘，
 *  以免一次保存把可能还能手工抢救的数据整份覆盖（settings 有三层回退，画布以前一层都没有） */
let protectMode = false;
/** 滚动备份节流：最多每 10 分钟随主保存写一份 */
let lastRollingBackup = 0;
const BACKUP_ROLLING = "boards.backup.rolling.json";
const BACKUP_STARTUP = "boards.backup.startup.json";
/** 落盘序号：externalize 是异步深走，慢的旧快照不能覆盖新快照 */
let saveSeq = 0;
let boardSaveChain: Promise<void> = Promise.resolve();
/** 拖动最后一帧的吸附偏移：松手那次 position 变更要复用它，否则节点弹回未吸附坐标 */
let lastSnap: { ids: Set<string>; dx: number; dy: number } | null = null;
let initOnce: Promise<void> | null = null;
let boardLifecycleChain: Promise<unknown> = Promise.resolve();
function changeBoardLifecycle<T>(work: () => Promise<T>): Promise<T> {
  const pending = boardLifecycleChain.catch(() => {}).then(work);
  boardLifecycleChain = pending;
  return pending;
}
let past: Snapshot[] = [];
let future: Snapshot[] = [];
let lastSnapAt = 0;
let lastSoftSnapAt = 0; // 文本/参数编辑的软快照节流：1 秒内合并为一步，避免逐字入历史
const boardHistories = new Map<string, { past: Snapshot[]; future: Snapshot[] }>();
// 限制完整媒体快照占用：仅保留最近访问的 8 张画布（含当前画布）。
const MAX_BOARD_HISTORIES = 8;

function makeBoard(name: string, projectId?: string): BoardRecord {
  return { meta: { id: uid(8), name, projectId, updatedAt: Date.now() }, nodes: [], edges: [] };
}

/** 上次退出时任务还在运行中的提示语（载入时标注，让中断可见而不是静默消失） */
export const INTERRUPTED_MSG =
  "任务中断：生成进行中应用被关闭或重启，结果未能写回（服务商可能已扣费）。请重新运行";

/** 已删除的节点类型：旧画布载入时直接丢弃（连着相关边一起清掉） */
const REMOVED_KINDS = new Set(["frame", "videoTrim", "videoConcat", "matting"]);

/** 已改为「节点上直接编辑」的旧编辑节点类型 + 已下线的宫格节点：旧画布载入时转成图片节点（结果图落进去，来源写进名字） */
const LEGACY_EDIT_LABEL: Record<string, string> = {
  inpaint: "局部重绘",
  outpaint: "扩图",
  enhance: "高清增强",
  crop: "聚焦裁剪",
  resize: "尺寸调整",
  grid: "宫格",
};

/** 载入时清洗：运行中的任务标记为中断错误、失效的 blob 链接清空、已删除的节点类型丢弃、反推描述迁移进文本处理
 *  @param markInterrupted 仅跨进程载入（init）时为 true；切换画布时本会话的任务还在跑，不能标成中断 */
function sanitizeNodes(nodes: AppNode[], markInterrupted = true): { nodes: AppNode[]; freshlyInterrupted: number } {
  let freshlyInterrupted = 0;
  const out: AppNode[] = [];
  for (const n of nodes) {
    if (REMOVED_KINDS.has(n.type as string)) continue;
    let type = n.type;
    let d = { ...(n.data as Record<string, unknown>) };
    if(d.quickElementJob)d.quickElementJob=compactQuickElementJob(d.quickElementJob as import('../types').QuickElementJob);
    if (type === 'sceneComposite') {
      d = { ...d, ...normalizeScene(d) };
      if (markInterrupted && d.analysisStatus === 'running') { d.analysisStatus = 'idle'; d.analysisAttempt = undefined; }
    }
    if(markInterrupted)for(const key of ['posterJob','posterDraft'])if(d[key])d[key]=recoverPosterJob(d[key] as import('../types').PosterJob);
    if (typeof d.error === "string") d.error = compactError(d.error);
    // 反推描述已并入文本处理：mode → op（节点 id 不变，连线保留）
    if (type === ("caption" as string)) {
      type = "llmText" as typeof type;
      d.op = ({ prompt: "capPrompt", detail: "capDetail", tags: "capTags" } as Record<string, string>)[d.mode as string] ?? "capPrompt";
      d.mode = undefined;
      d.custom = d.custom ?? "";
    }
    // 旧编辑节点（局部重绘/扩图/增强/裁剪/尺寸）与已下线的宫格节点 → 图片节点：整图保留为节点内容
    if (LEGACY_EDIT_LABEL[type as string]) {
      const results = d.results as string[] | undefined;
      const src = (d.src as string | undefined) ?? (d.result as string | undefined) ?? results?.[(d.picked as number | undefined) ?? 0];
      d = { status: src ? "done" : "idle", src, name: LEGACY_EDIT_LABEL[type as string] };
      type = "image" as typeof type;
    }
    if (d.status === "running" && markInterrupted) {
      d.status = "error";
      d.error = d.workbenchRemote ? "原生成任务已登记，可在结果区查询状态" : INTERRUPTED_MSG;
      // 只统计"这次载入新检测到的"中断；避免持久化的 error 字段导致每次启动重复弹窗+报错音
      freshlyInterrupted++;
    }
    // 运行中的任务（切板场景）保留进度显示，别把正在跑的节点擦成空白
    if (d.status !== "running") {
      d.progress = undefined;
      d.progressPct = undefined;
    }
    if (typeof d.resultUrl === "string" && d.resultUrl.startsWith("blob:")) d.resultUrl = undefined;
    // 视频/音频节点的 blob 源 / ComfyUI 的 blob 视频结果同样跨会话失效
    if ((type === "video" || type === "audio") && typeof d.src === "string" && d.src.startsWith("blob:")) d.src = undefined;
    if (Array.isArray(d.videoResults)) {
      const keep = (d.videoResults as string[]).filter((u) => typeof u === "string" && !u.startsWith("blob:"));
      // 明确的空槽也是原事务冻结的数据；仅清除失效引用，不丢掉原有空数组。
      d.videoResults = keep.length || d.videoResults.length === 0 ? keep : undefined;
    }
    out.push({ ...n, type, data: d });
  }
  return { nodes: out, freshlyInterrupted };
}

/** 老的细分端口句柄 → 统一单口（输入 in / 输出 out）。
 *  分镜 shot-N 子端口原样保留；角色卡 dl-xx 子端口已取消（统一单口输出整套素材），迁移为 out。幂等：已是 in/out 不再变动。 */
const IN_HANDLE_LEGACY = new Set(["in-text", "in-image", "in-video", "in-audio"]);
const OUT_HANDLE_LEGACY = new Set(["out-text", "out-image", "out-video"]);
function normInHandle(h?: string | null): string {
  return h && IN_HANDLE_LEGACY.has(h) ? "in" : h ?? "in";
}
function normOutHandle(h?: string | null): string {
  if (h && (OUT_HANDLE_LEGACY.has(h) || h.startsWith("dl-"))) return "out";
  return h ?? "out";
}

/** 连线清洗：丢弃两端已不存在的边；把老画布细分句柄迁移到统一单口；
 *  单口后同一(源,源句柄,目标)只保留一条——老画布里同对多类型边会塌缩，避免重影（分镜 shot-N 因源句柄不同仍可并存）；
 *  句柄非法（如目标句柄写成了 out/随机值）的边 React Flow 不会渲染但数据还在——表现为「传入 N 却看不见线」的幽灵边，一并丢弃。 */
function sanitizeEdges(edges: Edge[], nodes: AppNode[]): Edge[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  // 无输入口的类型（源素材/便签）：指向它们的边一律是旧数据残留（如旧编辑节点转成图片节点后的入边），丢弃；
  // 分镜切片和平面总稿带可见输入口，原图溯源线例外保留。
  const noInput = new Set(
    nodes
      .filter(
        (n) =>
          n.type !== "group" &&
          !Object.keys(NODE_INPUTS[n.type as NodeKind] ?? {}).length &&
          !(n.data as Record<string, unknown> | undefined)?.storyTile &&
          !(n.type === 'image' && (n.data as ImageData)?.planarSheet),
      )
      .map((n) => n.id),
  );
  const seen = new Set<string>();
  const out: Edge[] = [];
  for (const e of edges) {
    if (!byId.has(e.source) || !byId.has(e.target)) continue;
    if (noInput.has(e.target)) continue;
    const sh = normOutHandle(e.sourceHandle);
    const th = normInHandle(e.targetHandle);
    // 分镜的独立输出按镜头位置编号，切板时保留仍有对应镜头的连线。
    if (sh !== "out") {
      const source = byId.get(e.source)!;
      const shot = /^shot-(0|[1-9]\d*)$/.exec(sh);
      if (source.type !== "storyboard" || !shot || Number(shot[1]) >= ((source.data as StoryboardData).shots?.length ?? 0)) continue;
    }
    if (th !== "in" && !(byId.get(e.target)!.type === "storyboard" && /^shot-\d+$/.test(th))) continue;
    const key = `${e.source}|${sh}|${e.target}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(sh === e.sourceHandle && th === e.targetHandle ? e : { ...e, sourceHandle: sh, targetHandle: th });
  }
  return out;
}

/** 补线与标记在同一次状态更新中完成，不修改草稿、结果或撤销历史。 */
function repairPlanarLinks(nodes: AppNode[], edges: Edge[]): Snapshot {
  const ids = new Set(nodes.map(n=>n.id)), pairs = new Set(edges.map(e=>`${e.source}|${e.target}`));
  const added: Edge[] = []; let changed = false;
  const next = nodes.map(n=>{
    const meta = n.type === 'image' ? (n.data as ImageData).planarSheet : undefined;
    if (!meta || meta.linked || meta.sourceNodeId === n.id || !ids.has(meta.sourceNodeId)) return n;
    const key = `${meta.sourceNodeId}|${n.id}`;
    if (!pairs.has(key)) {added.push({id:`e_${uid(8)}`,source:meta.sourceNodeId,target:n.id,sourceHandle:'out',targetHandle:'in',className:'',interactionWidth:28});pairs.add(key);}
    changed = true;
    return {...n,data:{...n.data,planarSheet:{...meta,linked:true}}} as AppNode;
  });
  return {nodes:changed?next:nodes,edges:added.length?[...edges,...added]:edges};
}

/** 端口统一单色后，连线不再按类型上色；保留函数供旧调用点引用，统一返回空类名 */
export function edgeClassFor(_port: PortType | null): string {
  return "";
}

/** 线段与矩形是否相交（Liang-Barsky 裁剪），用于框选连线 */
function segIntersectsRect(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  r: { x: number; y: number; w: number; h: number },
): boolean {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  let t0 = 0;
  let t1 = 1;
  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0;
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  return (
    clip(-dx, p1.x - r.x) &&
    clip(dx, r.x + r.w - p1.x) &&
    clip(-dy, p1.y - r.y) &&
    clip(dy, r.y + r.h - p1.y)
  );
}

/** 连 source→target 是否会成环（target 沿下游已能回到 source，含互连） */
export function wouldCycle(edges: Edge[], source: string, target: string, nodes?: AppNode[]): boolean {
  if (source === target) return true;
  // 组也是一条数据通路：组的输出 = 成员输出的聚合，所以「组 → 成员」同样算一条隐式边，
  // 只看连线会漏掉「成员 → 外部 → 本组」这类经由组成员关系闭合的环
  const groupKids = new Map<string, string[]>();
  const parentOf = new Map<string, string>();
  for (const n of nodes ?? []) {
    if (!n.parentId) continue;
    parentOf.set(n.id, n.parentId);
    const arr = groupKids.get(n.parentId) ?? [];
    arr.push(n.id);
    groupKids.set(n.parentId, arr);
  }
  const stack = [target];
  const seen = new Set<string>();
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === source) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const e of edges) if (e.source === cur) stack.push(e.target);
    // 组 → 其成员（组的输出来自成员）
    for (const k of groupKids.get(cur) ?? []) stack.push(k);
    // 成员 → 所属组（成员的输出会经组出口向下游传）
    const p = parentOf.get(cur);
    if (p) stack.push(p);
  }
  return false;
}

/* ---------- 贴近/覆盖 自动连线 ---------- */
const PROX_GAP_MAX = 24; // 左右贴近的最大间距（需要接触或几乎贴上才判定连线）
const PROX_V_OVERLAP = 32; // 需要的最小纵向重叠
const PROX_SNAP_GAP = 48; // 覆盖放置后自动摆开的间距

type ProxPair = { up: AppNode; down: AppNode; sourceHandle: string; targetHandle: string; overlap: boolean; dist: number };

/** up→down 是否可连（单口统一：up 能产出、down 有输入、尚无同款边、不会成环） */
function linkHandles(
  up: AppNode,
  down: AppNode,
  edges: Edge[],
  nodes: AppNode[],
): { sourceHandle: string; targetHandle: string } | null {
  if (down.type === "group") return null; // 组不能作下游
  const ins = NODE_INPUTS[down.type as NodeKind];
  if (!ins || Object.keys(ins).length === 0) return null; // 下游无输入能力
  if (up.type === "group") {
    // 组：有成员即可（成员产出类型由 runner 按各自 nodeOutput 分流）
    if (!nodes.some((n) => n.parentId === up.id)) return null;
  } else if (!outPortType(up.type as NodeKind, up.data as Record<string, unknown>)) {
    return null; // 上游无输出
  }
  // 单口：同一(源,目标)只一条边（源句柄固定 out）
  if (edges.some((e) => e.source === up.id && e.target === down.id)) return null;
  if (wouldCycle(edges, up.id, down.id, nodes as AppNode[])) return null;
  return { sourceHandle: "out", targetHandle: "in" };
}

/** 找到被拖节点最合适的连线对象：鼠标悬到目标节点上（指针在其左半=作上游/右半=作下游），或左右贴近 */
export function findProximityPair(
  nodes: AppNode[],
  edges: Edge[],
  id: string,
  mouse?: { x: number; y: number } | null,
): ProxPair | null {
  const moved = nodes.find((n) => n.id === id);
  // 组内成员坐标是相对父级的，不参与贴近连线
  if (!moved?.measured?.width || moved.parentId) return null;
  const mb = { x: moved.position.x, y: moved.position.y, w: moved.measured.width ?? 0, h: moved.measured.height ?? 0 };
  let best: ProxPair | null = null;
  const consider = (up: AppNode, down: AppNode, overlap: boolean, dist: number) => {
    if (best && dist >= best.dist) return;
    const h = linkHandles(up, down, edges, nodes);
    if (h) best = { up, down, ...h, overlap, dist };
  };
  for (const other of nodes) {
    if (other.id === id || !other.measured?.width || other.parentId) continue;
    const ob = { x: other.position.x, y: other.position.y, w: other.measured.width ?? 0, h: other.measured.height ?? 0 };
    // 叠放连线以「鼠标指针命中目标节点」为准（此前按矩形重合判定，节点稍一靠近就误触）
    // 组框只支持左右侧贴连线，叠放到组上语义不明确，跳过
    if (
      mouse && other.type !== "group" && moved.type !== "group" &&
      mouse.x >= ob.x && mouse.x <= ob.x + ob.w && mouse.y >= ob.y && mouse.y <= ob.y + ob.h
    ) {
      // 指针在目标左半边 → 被拖节点作上游，右半边 → 作下游；首选方向不可连则试反向
      const movedLeft = mouse.x <= ob.x + ob.w / 2;
      const dist = Math.abs(mouse.x - (ob.x + ob.w / 2));
      consider(movedLeft ? moved : other, movedLeft ? other : moved, true, dist);
      consider(movedLeft ? other : moved, movedLeft ? moved : other, true, dist + 0.1);
      continue;
    }
    // 普通节点之间只按鼠标命中连线；贴近/接触不再自动连（组框保留左右贴近，因为不支持鼠标叠放）
    if (other.type !== "group" && moved.type !== "group") continue;
    const vOverlap = Math.min(mb.y + mb.h, ob.y + ob.h) - Math.max(mb.y, ob.y);
    if (vOverlap < PROX_V_OVERLAP) continue;
    const hOverlap = Math.min(mb.x + mb.w, ob.x + ob.w) - Math.max(mb.x, ob.x);
    // 矩形已重合 → 不判定为贴近，避免误触
    if (hOverlap > 16) continue;
    const gapFromLeft = mb.x - (ob.x + ob.w); // other 在左侧 → other 为上游
    if (gapFromLeft >= -16 && gapFromLeft <= PROX_GAP_MAX) consider(other, moved, false, Math.abs(gapFromLeft));
    const gapFromRight = ob.x - (mb.x + mb.w); // other 在右侧 → moved 为上游
    if (gapFromRight >= -16 && gapFromRight <= PROX_GAP_MAX) consider(moved, other, false, Math.abs(gapFromRight));
  }
  return best;
}

async function saveBoardSnapshot(strict: boolean): Promise<void> {
  const { boards, projects, order, activeId, archived, nodes, edges, loaded } = useBoard.getState();
  if (!loaded || !boards[activeId] || protectMode) {
    if (strict) throw Error(protectMode ? "画布处于保护模式，不能写盘或确认保存完成" : !loaded ? "画布尚未加载，不能确认保存完成" : "活动画布不存在，不能确认保存完成");
    return;
  }
  const cur = boards[activeId];
  const next: PersistShape = { order, activeId, archived, projects,
    boards: { ...boards, [activeId]: { ...cur, meta: { ...cur.meta, updatedAt: Date.now() }, nodes, edges } } };
  let previous: Promise<void>;
  let mySeq = 0;
  const frozen = externalizeBoards(next, async () => {
    // 状态订阅者可能同步重入 flush；等发布结束后读取本次固定前驱。
    await Promise.resolve();
    await previous;
    if (!strict && mySeq !== saveSeq) throw Error("画布保存已有更新快照");
    if (protectMode) throw Error("画布处于保护模式，保存已停止");
  });
  // 被新序号跳过的后台保存也可能外置失败；先接住拒绝，真正写盘仍在下方队列等待。
  void frozen.catch(() => {});
  useBoard.setState({ boards: next.boards });
  mySeq = ++saveSeq;
  previous = boardSaveChain.catch(() => {});
  const pending = previous.then(async () => {
    // 普通后台快照可让位给新请求；严格flush必须真实写入自己的调用时快照。
    if (!strict && mySeq !== saveSeq) return;
    if (protectMode) throw Error("画布处于保护模式，保存已停止");
    const out = await frozen;
    if (!strict && mySeq !== saveSeq) return;
    if (protectMode) throw Error("画布处于保护模式，保存已停止");
    await saveJSON("boards.json", "v1", out, { throwOnError: true });
    // 仍按原规则最多10分钟一份；只有备份成功才推进节流时间，失败可重试。
    if (Date.now() - lastRollingBackup > 10 * 60_000) {
      await saveJSON(BACKUP_ROLLING, "v1", out, { throwOnError: true });
      lastRollingBackup = Date.now();
    }
  });
  boardSaveChain = pending;
  await pending;
}

/** 取消本模块防抖，等待当前active节点/边、外置媒体、主文件及到期备份；不自动初始化。 */
export async function flushBoards(): Promise<void> {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  await saveBoardSnapshot(true);
}

export const useBoard = create<BoardState>((set, get) => {
  const persist = (finished = false) => {
    const state = get();
    const running = state.nodes.some(n => n.data.status === 'running') || Object.entries(state.boards).some(([id, board]) => id !== state.activeId && board.nodes.some(n => n.data.status === 'running'));
    // 在途进度共用一个两秒定时器，不能每次推迟；最后一项结束立即保存。
    if (running && saveTimer) return;
    if (saveTimer) clearTimeout(saveTimer);
    const save = () => {
      saveTimer = null;
      void saveBoardSnapshot(false).catch(e => console.warn("[boards] save failed", e));
    };
    if (finished && !running) save();
    else saveTimer = setTimeout(save, running ? 2000 : 700);
  };

  const switchHistory = (nextId: string) => {
    // 节点编辑器属于原画布，不能把不可见的编辑锁带到新画布。
    const ui = useUi.getState();
    ui.closeMediaEdit();
    ui.setVectorRebuildNodeId(null);
    ui.setLayerEditorNodeId(null);
    ui.setPlanarSheetNodeId(null);
    const currentId = get().activeId;
    boardHistories.delete(currentId);
    boardHistories.set(currentId, { past, future });
    const history = boardHistories.get(nextId) ?? { past: [], future: [] };
    boardHistories.delete(nextId);
    boardHistories.set(nextId, history);
    while (boardHistories.size > MAX_BOARD_HISTORIES) boardHistories.delete(boardHistories.keys().next().value!);
    past = history?.past ?? [];
    future = history?.future ?? [];
    lastSnapAt = lastSoftSnapAt = 0;
    set({ canUndo: past.length > 0, canRedo: future.length > 0 });
  };

  // 历史共享不可变节点引用，保留媒体与版本；不能以瘦身为由恢复成空结果。
  const restoreRuntime = (nodes: AppNode[]) => nodes.map(n => {
    let data = n.data;
    const signal = taskSignal(n.id);
    if (data.status === 'running' && (!signal || signal.aborted)) {
      data = { ...data, status: 'idle', progress: undefined, progressPct: undefined };
    }
    const vector = data.vectorRebuild as { execution?: string } | undefined;
    const vectorSignal = taskSignal(`vectorRebuild:${n.id}`);
    if (vector?.execution === 'running' && (!vectorSignal || vectorSignal.aborted)) {
      data = { ...data, vectorRebuild: { ...vector, execution: 'canceled' } };
    }
    return data === n.data ? n : { ...n, data } as AppNode;
  });

  const snapshot = (force=false) => {
    // 旧调用的连续变更保留节流；删除等显式事务强制独立分步。
    const now = Date.now();
    if (!force && now - lastSnapAt < 300) return;
    lastSnapAt = now;
    lastSoftSnapAt = 0;
    past.push({ nodes: get().nodes, edges: get().edges });
    if (past.length > 60) past.shift();
    future = [];
    set({ canUndo: true, canRedo: false });
  };

  /** 文本/参数编辑的软快照：1 秒内的连续编辑合并为一步撤销，避免逐字污染历史栈 */
  const snapshotSoft = () => {
    const now = Date.now();
    if (now - lastSoftSnapAt < 1000) return;
    lastSoftSnapAt = now;
    past.push({ nodes: get().nodes, edges: get().edges });
    if (past.length > 60) past.shift();
    future = [];
    set({ canUndo: true, canRedo: false });
  };

  const openNewBoard = (project: WorkspaceProject, name: string) => {
    const { boards, projects, order, activeId, nodes, edges } = get();
    if (!get().loaded || protectMode) return;
    const stash = boards[activeId] ? { ...boards, [activeId]: { ...boards[activeId], nodes, edges } } : boards;
    const board = makeBoard(name, project.id);
    switchHistory(board.meta.id);
    useUi.setState({ sceneEditorNodeId: null, directorOpen: false });
    set({
      boards: { ...stash, [board.meta.id]: board },
      projects: projects[project.id] ? projects : { ...projects, [project.id]: project },
      order: [...order, board.meta.id], activeId: board.meta.id, nodes: [], edges: [],
    });
    persist();
    return board.meta.id;
  };

  return {
    applyWorkbenchTransaction:(boardId,expectedFingerprint,transaction)=>{
      const s=get();if(!s.loaded||s.activeId!==boardId||workbenchBoardFingerprint(s.nodes,s.edges)!==expectedFingerprint)throw Error('排版前画布来源已变化');
      const nodes=materializeWorkbenchTransaction(s.nodes,s.edges,transaction);
      if(!transaction.patches.length&&!transaction.groups?.length&&!transaction.removeGroupIds?.length)return;
      snapshot(true);set({nodes});persist();
    },
    loaded: false,
    boards: {},
    projects: {},
    order: [],
    activeId: "",
    archived: {},
    nodes: [],
    edges: [],
    canUndo: false,
    canRedo: false,

    compactErrors: () => {
      let changed = false;
      const clean = (nodes: AppNode[]) => nodes.map(n => {
        if (typeof n.data.error !== "string") return n;
        const error = compactError(n.data.error);
        if (error === n.data.error) return n;
        changed = true;
        return { ...n, data: { ...n.data, error } };
      });
      const state = get();
      const nodes = clean(state.nodes);
      const boards = Object.fromEntries(Object.entries(state.boards).map(([id,b]) => [id,{...b,nodes:clean(b.nodes)}]));
      const archived = Object.fromEntries(Object.entries(state.archived).map(([id,b]) => [id,{...b,nodes:clean(b.nodes)}]));
      past = past.map(s => ({...s,nodes:clean(s.nodes)}));
      future = future.map(s => ({...s,nodes:clean(s.nodes)}));
      if (changed) { set({nodes,boards,archived}); persist(); }
    },

    // StrictMode 下 App 会挂载两次：init 必须单例，否则并发创建两个画布互相覆盖
    init: () =>
      (initOnce ??= (async () => {
        const space = isWebCloudApp ? requireCloudSpace() : undefined;
        // 区分「没存过」与「读坏了」：读坏了绝不能当首次启动——那样第一次落盘就会覆盖全部画布
        const res = await loadJSONChecked<PersistShape>("boards.json", "v1");
        let raw = res.ok ? res.value : null;
        let restoredFrom: string | null = null;
        if (!res.ok) {
          for (const f of [BACKUP_ROLLING, BACKUP_STARTUP]) {
            const b = await loadJSONChecked<PersistShape>(f, "v1");
            if (b.ok && b.value?.order?.length && b.value.boards) {
              raw = b.value;
              restoredFrom = f === BACKUP_ROLLING ? "滚动备份" : "上次启动备份";
              break;
            }
          }
          if (!raw) protectMode = true;
          const { pushError } = await import("./uiStore");
          pushError(
            "画布数据",
            restoredFrom
              ? `boards.json 读取失败（${res.reason.slice(0, 120)}），已自动从${restoredFrom}恢复画布`
              : `boards.json 读取失败（${res.reason.slice(0, 120)}），且没有可用备份。已进入保护模式：本次运行的改动不会写盘，避免覆盖可能还能抢救的数据——请到 AppData 目录手工备份 boards.json 后重启`,
          );
        }
        // 外置的大图引用回填；并顺手清理不再被引用的外置文件
        const saved = raw ? await hydrateBoards(raw) : null;
        if (raw && !protectMode) {
          // GC 的引用集合要把备份也算进去：只扫主文件会把"仅备份还引用"的图当孤儿删掉，备份就废了
          const rawRef = raw;
          if (space) bindCloudSnapshot(rawRef, space);
          void (async () => {
            const shapes: unknown[] = [rawRef];
            for (const f of [BACKUP_ROLLING, BACKUP_STARTUP]) {
              const b = await loadJSON<PersistShape>(f, "v1");
              if (b) shapes.push(b);
            }
            void gcBlobs(shapes);
            // NAS 需要先读到原启动备份的修订号，再按原空间保存本次已知良好快照。
            await saveJSON(BACKUP_STARTUP, "v1", rawRef);
          })().catch(error => console.warn("[board] startup backup failed", error));
        }
        if (saved && saved.order?.length && saved.boards) {
          const activeId = saved.boards[saved.activeId] ? saved.activeId : saved.order[0];
          const cur = saved.boards[activeId];
          const { nodes, freshlyInterrupted } = sanitizeNodes(cur?.nodes ?? []);
          const graph = repairPlanarLinks(nodes, sanitizeEdges(cur?.edges ?? [], nodes));
          const workspace = migrateWorkspaceProjects(saved.boards, saved.archived ?? {}, saved.projects);
          set({
            ...workspace,
            order: saved.order,
            activeId,
            ...graph,
            loaded: true,
          });
          // 首次补线即落盘；用户无需再编辑，下一次加载也能识别已迁移关系。
          if (graph.nodes !== nodes) persist();
          // 上次退出时有任务在运行 → 明确告知，而不是静默消失。
          // 只对"这次新检测到的中断"弹一次（freshlyInterrupted），不再扫持久的 error 字段——
          // 否则首次标记后 error 被落盘，之后每次启动都会重复弹窗+报错音（死循环）。
          if (freshlyInterrupted > 0) {
            const { pushError } = await import("./uiStore");
            pushError("任务中断", `检测到 ${freshlyInterrupted} 个任务在上次退出时仍在运行中，请查看节点状态和可用操作`);
          }
          return;
        }
        const defaultProjId = `project-${uid()}`;
        const b = makeBoard("画布 1", defaultProjId);
        const workspace = migrateWorkspaceProjects({ [b.meta.id]: b }, {}, { [defaultProjId]: { id: defaultProjId, name: "项目 1" } });
        set({ ...workspace, order: [b.meta.id], activeId: b.meta.id, nodes: [], edges: [], loaded: true });
      })()),

    repairPlanarSheetLinks: (boardId) => {
      const state=get(),id=boardId??state.activeId,board=state.boards[id];if(!board)return;
      const nodes=id===state.activeId?state.nodes:board.nodes,edges=id===state.activeId?state.edges:board.edges;
      const graph=repairPlanarLinks(nodes,edges);if(graph.nodes===nodes&&graph.edges===edges)return;
      if(id===state.activeId)set(graph);else set({boards:{...state.boards,[id]:{...board,...graph}}});
      persist();
    },

    setViewport: (vp) => {
      const { boards, activeId } = get();
      const cur = boards[activeId];
      if (!cur) return;
      const current = cur.meta.viewport;
      if (current && current.x === vp.x && current.y === vp.y && current.zoom === vp.zoom) return;
      set({ boards: { ...boards, [activeId]: { ...cur, meta: { ...cur.meta, viewport: vp } } } });
      persist();
    },

    snapshot,

    clearAll: () => {
      get().removeElements(get().nodes.map(n => n.id), get().edges.map(e => e.id));
    },

    // 恢复快照前双向对账项目：新增的移回，消失的归档（含 redo 删除）。
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    restoreDirectorProjects: (nodes) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const directorIds = (nodes as any[])
        .filter((n) => n.type === "director")
        .map((n) => (n.data as import("../types").DirectorData).projectId)
        .filter(Boolean) as string[];
      for (const n of get().nodes) {
        if (n.type !== 'director') continue;
        const projectId = (n.data as import('../types').DirectorData).projectId;
        if (projectId && !directorIds.includes(projectId)) useDirector.getState().archiveProject(projectId);
      }
      if (!directorIds.length) return;
      const s = useDirector.getState();
      const toRestore = s.archived.filter((p) => directorIds.includes(p.id));
      if (toRestore.length) {
        const archived = s.archived.filter((p) => !directorIds.includes(p.id));
        const projects = [...toRestore, ...s.projects];
        useDirector.setState({ archived, projects });
        void saveJSON("director-projects.json", "v1", { projects, archived, schemaVersion: 1 });
      }
    },

    undo: () => {
      const snap = past.pop();
      if (!snap) return;
      future.push({ nodes: get().nodes, edges: get().edges });
      get().restoreDirectorProjects(snap.nodes);
      set({ nodes: restoreRuntime(snap.nodes), edges: snap.edges, canUndo: past.length > 0, canRedo: true });
      lastSnapAt = lastSoftSnapAt = 0;
      persist();
    },

    redo: () => {
      const snap = future.pop();
      if (!snap) return;
      past.push({ nodes: get().nodes, edges: get().edges });
      get().restoreDirectorProjects(snap.nodes);
      set({ nodes: restoreRuntime(snap.nodes), edges: snap.edges, canUndo: true, canRedo: future.length > 0 });
      lastSnapAt = lastSoftSnapAt = 0;
      persist();
    },

    onNodesChange: (changes) => {
      const removed = changes.filter(c => c.type === 'remove');
      if (removed.length) {
        get().removeElements(removed.map(c => c.id));
        changes = changes.filter(c => c.type !== 'remove');
        if (!changes.length) return;
      }
      let nodes = get().nodes;
      changes = expandProductMoves(nodes, changes);
      // 拖动吸附对齐：被拖节点（多选时取包围盒）的 边/中线 靠近其他顶层节点的 边/中线 时吸过去并画参考线
      const dragChanges = changes.filter(
        (c): c is Extract<NodeChange<AppNode>, { type: "position" }> =>
          c.type === "position" && !!c.dragging && !!c.position,
      );
      // 拖出脱组：成员被拖离组框越界超过阈值 → 立即脱组（转绝对坐标），Figma 式「拖出即出组」
      if (dragChanges.length) {
        const escapes = new Map<string, { x: number; y: number }>();
        for (const c of dragChanges) {
          const n = nodes.find((nn) => nn.id === c.id);
          if (!n?.parentId || !c.position) continue;
          const g = nodes.find((gg) => gg.id === n.parentId && gg.type === "group");
          if (!g) continue;
          // 产品联动不能因某张卡片先越界而拆散；在海报面板解除归属后可独立拖出。
          if (g.data.posterJob && n.data.posterProductId) continue;
          const gw = Number(g.style?.width) || g.measured?.width || 0;
          const gh = Number(g.style?.height) || g.measured?.height || 0;
          const w = n.measured?.width ?? 0;
          const h = n.measured?.height ?? 0;
          const { x, y } = c.position;
          if (x < -GROUP_ESCAPE || y < -GROUP_ESCAPE || x + w > gw + GROUP_ESCAPE || y + h > gh + GROUP_ESCAPE) {
            escapes.set(n.id, { x: x + g.position.x, y: y + g.position.y });
          }
        }
        if (escapes.size) {
          nodes = nodes.map((n) =>
            escapes.has(n.id) ? { ...n, parentId: undefined, extent: undefined, position: escapes.get(n.id)! } : n,
          );
          // 脱组后坐标系从「相对组」变「绝对」：本轮及松手帧的 position 变更须换成绝对坐标，否则节点会跳回相对位置
          changes = changes.map((c) => {
            const abs = c.type === "position" && c.position ? escapes.get(c.id) : undefined;
            return abs ? { ...c, position: { x: abs.x, y: abs.y } } : c;
          });
        }
      }
      if (dragChanges.length) {
        const ids = new Set(dragChanges.map((c) => c.id));
        const dragged = dragChanges
          .map((c) => ({ c, n: nodes.find((nn) => nn.id === c.id) }))
          .filter((x): x is { c: (typeof dragChanges)[number]; n: AppNode } => !!x.n && !x.n.parentId);
        if (dragged.length) {
          let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
          for (const { c, n } of dragged) {
            bx0 = Math.min(bx0, c.position!.x);
            by0 = Math.min(by0, c.position!.y);
            bx1 = Math.max(bx1, c.position!.x + (n.measured?.width ?? 0));
            by1 = Math.max(by1, c.position!.y + (n.measured?.height ?? 0));
          }
          const bcx = (bx0 + bx1) / 2;
          const bcy = (by0 + by1) / 2;
          const vLines: number[] = [];
          const hLines: number[] = [];
          for (const o of nodes) {
            if (ids.has(o.id) || o.parentId) continue;
            const w = o.measured?.width ?? 0;
            const h = o.measured?.height ?? 0;
            vLines.push(o.position.x, o.position.x + w / 2, o.position.x + w);
            hLines.push(o.position.y, o.position.y + h / 2, o.position.y + h);
          }
          let dx: number | null = null;
          let gx: number | null = null;
          for (const L of vLines) {
            for (const edge of [bx0, bcx, bx1]) {
              const d = L - edge;
              if (Math.abs(d) <= ALIGN_SNAP && (dx === null || Math.abs(d) < Math.abs(dx))) {
                dx = d;
                gx = L;
              }
            }
          }
          let dy: number | null = null;
          let gy: number | null = null;
          for (const L of hLines) {
            for (const edge of [by0, bcy, by1]) {
              const d = L - edge;
              if (Math.abs(d) <= ALIGN_SNAP && (dy === null || Math.abs(d) < Math.abs(dy))) {
                dy = d;
                gy = L;
              }
            }
          }
          if (dx !== null || dy !== null) {
            changes = changes.map((c) =>
              c.type === "position" && c.position && ids.has(c.id)
                ? { ...c, position: { x: c.position.x + (dx ?? 0), y: c.position.y + (dy ?? 0) } }
                : c,
            );
            // 记住这一帧的吸附偏移：React Flow 松手时会用它内部的纯指针坐标再发一次
            // dragging=false 的 position 变更，不补上同样的偏移，节点就会原地弹回（吸附白做）
            lastSnap = { ids, dx: dx ?? 0, dy: dy ?? 0 };
          } else {
            lastSnap = null;
          }
          useUi.getState().setAlignGuides(gx !== null || gy !== null ? { x: gx, y: gy } : null);
        }
      } else if (changes.some((c) => c.type === "position")) {
        // 松手（dragging=false 的 position 变更）：补上最后一帧的吸附偏移，再收起参考线
        if (lastSnap) {
          const snap = lastSnap;
          const endIds = changes
            .filter((c): c is Extract<NodeChange<AppNode>, { type: "position" }> => c.type === "position" && !!c.position)
            .map((c) => c.id);
          if (endIds.length && endIds.every((id) => snap.ids.has(id))) {
            changes = changes.map((c) =>
              c.type === "position" && c.position
                ? { ...c, position: { x: c.position.x + snap.dx, y: c.position.y + snap.dy } }
                : c,
            );
          }
          lastSnap = null;
        }
        useUi.getState().setAlignGuides(null);
      }
      set({ nodes: applyNodeChanges(changes, nodes) });
      // 被动测量只回填内存；主动缩放（含结束帧）和其他业务变化仍沿原保存队列。
      if (!changes.length || !changes.every(c => c.type === "dimensions" && c.resizing === undefined && c.setAttributes === undefined)) persist();
    },

    onEdgesChange: (changes) => {
      const removed = changes.filter(c => c.type === 'remove');
      if (removed.length) {
        get().removeElements([], removed.map(c => c.id));
        changes = changes.filter(c => c.type !== 'remove');
        if (!changes.length) return;
      }
      set({ edges: applyEdgeChanges(changes, get().edges) });
      persist();
    },

    onConnect: (conn) => {
      snapshot();
      // 单口统一：连线不再按类型上色（className 留空，走默认 var(--edge)）
      set({
        edges: addEdge({ ...conn, id: `e_${uid(8)}`, className: "", interactionWidth: 28 }, get().edges),
      });
      persist();
    },

    connectSelection: (conn, originId, direction, selectedIds) => {
      const s = get();
      const plan = planSelectionConnections({ nodes: s.nodes, edges: s.edges, conn, originId, direction, selectedIds,
        output: node => hasSelectionOutput(node, s.nodes, n => !!outPortType(n.type, n.data)),
        input: node => Object.values(NODE_INPUTS[node.type] ?? {}).some(Boolean), wouldCycle });
      if (plan.connected) {
        snapshot(true);
        set({ edges: [...s.edges, ...plan.connections.map(c => ({ ...c, id: `e_${uid(8)}`, className: "", interactionWidth: 28 }))] });
        persist();
      }
      if (plan.ids.length >= 2 || plan.skipped) useUi.getState().toast(`已连接 ${plan.connected} 个${plan.skipped ? `，跳过 ${plan.skipped} 个：${plan.reasons.join("、")}` : ""}`, plan.skipped ? "info" : "ok");
      return { connected: plan.connected, skipped: plan.skipped, reasons: plan.reasons };
    },

    addConnectedNode: (kind, pos, originId, direction = "source", init, selectedIds, expectedBoardId) => {
      const s = get();
      if (expectedBoardId && s.activeId !== expectedBoardId) throw Error("画布已切换，请重新拖线添加节点");
      if (!s.nodes.some(n => n.id === originId)) throw Error("连线起点已不存在，请重新拖线");
      if (kind === "vectorize") throw Error("智能矢量已并入图片编辑的矢量重建；旧节点仍可运行");
      const frozenIds = selectedIds ?? s.nodes.filter(n => n.selected).map(n => n.id);
      const id = `n_${uid(8)}`;
      const node: AppNode = { id, type: kind, position: pos, data: { ...defaultData(kind), ...genPrefFor(kind), ...(init ?? {}) }, selected: true };
      const conn: Connection = { source: direction === "source" ? originId : id, target: direction === "source" ? id : originId, sourceHandle: "out", targetHandle: "in" };
      const plan = planSelectionConnections({ nodes: [...s.nodes, node], edges: s.edges, conn, originId, direction, selectedIds: frozenIds,
        output: n => hasSelectionOutput(n, [...s.nodes, node], n => !!outPortType(n.type, n.data)),
        input: n => Object.values(NODE_INPUTS[n.type] ?? {}).some(Boolean), wouldCycle });
      snapshot(true);
      set({ nodes: [...s.nodes.map(n => ({ ...n, selected: false })), node],
        edges: [...s.edges, ...plan.connections.map(c => ({ ...c, id: `e_${uid(8)}`, className: "", interactionWidth: 28 }))] });
      persist();
      if (plan.ids.length >= 2 || plan.skipped) useUi.getState().toast(`已连接 ${plan.connected} 个${plan.skipped ? `，跳过 ${plan.skipped} 个：${plan.reasons.join("、")}` : ""}`, plan.skipped ? "info" : "ok");
      return id;
    },

    replaceAgentVideoAspect:(boardId,nodeId,before,after)=>{
      const b=get(),node=b.nodes.find(n=>n.id===nodeId);validateAgentVideoAspect(before);validateAgentVideoAspect(after);
      if(!b.loaded||protectMode||b.activeId!==boardId||!b.boards[boardId]||!node||node.type!=='videoGen'||node.parentId||node.data.ignored||node.data.status==='running')throw Error('原视频画幅目标不可更新');
      const same=(x:import('../types').AgentVideoAspectValue,y:import('../types').AgentVideoAspectValue)=>x.present===y.present&&(!x.present||y.present&&x.value===y.value);
      if(!same(readAgentVideoAspect(node.data),before)||same(before,after))throw Error('原视频画幅已有新编辑或没有变化，拒绝旧预览覆盖');
      snapshot(true);set({nodes:b.nodes.map(n=>n.id===nodeId?{...n,data:applyAgentVideoAspect(n.data,after)}:n)});persist();
    },
    replaceAgentVideoAudio:(boardId,nodeId,before,after)=>{
      const b=get(),node=b.nodes.find(n=>n.id===nodeId);validateAgentVideoAudio(before);validateAgentVideoAudio(after);
      if(!b.loaded||protectMode||b.activeId!==boardId||!b.boards[boardId]||!node||node.type!=='videoGen'||node.parentId||node.data.ignored||node.data.status==='running')throw Error('原视频生成音频目标不可更新');
      const same=(x:import('../types').AgentVideoAudioValue,y:import('../types').AgentVideoAudioValue)=>x.present===y.present&&(!x.present||y.present&&x.value===y.value);
      if(!same(readAgentVideoAudio(node.data),before)||same(before,after))throw Error('原视频生成音频已有新编辑或没有变化，拒绝旧预览覆盖');
      snapshot(true);set({nodes:b.nodes.map(n=>n.id===nodeId?{...n,data:applyAgentVideoAudio(n.data,after)}:n)});persist();
    },
    replaceAgentVideoDuration:(boardId,nodeId,before,after)=>{
      const b=get(),node=b.nodes.find(n=>n.id===nodeId);validateAgentVideoDuration(before);validateAgentVideoDuration(after);
      if(!b.loaded||protectMode||b.activeId!==boardId||!b.boards[boardId]||!node||node.type!=='videoGen'||node.parentId||node.data.ignored||node.data.status==='running')throw Error('原视频时长目标不可更新');
      const same=(x:unknown,y:unknown)=>JSON.stringify(AGENT_VIDEO_DURATION_FIELDS.map(k=>(x as Record<string,unknown>)[k]))===JSON.stringify(AGENT_VIDEO_DURATION_FIELDS.map(k=>(y as Record<string,unknown>)[k]));
      if(!same(readAgentVideoDuration(node.data),before)||same(before,after))throw Error('原视频时长已有新编辑或没有变化，拒绝旧预览覆盖');
      snapshot(true);set({nodes:b.nodes.map(n=>n.id===nodeId?{...n,data:applyAgentVideoDuration(n.data,after)}:n)});persist();
    },
    replaceAgentImageCount:(boardId,nodeId,before,after)=>{
      const b=get(),node=b.nodes.find(n=>n.id===nodeId);validateAgentImageCount(before);validateAgentImageCount(after);
      if(!b.loaded||protectMode||b.activeId!==boardId||!b.boards[boardId]||!node||node.type!=='imageGen'||node.parentId||node.data.ignored||node.data.status==='running')throw Error('原绘画数量目标不可更新');
      const same=(x:import('../types').AgentImageCountValue,y:import('../types').AgentImageCountValue)=>x.present===y.present&&(!x.present||y.present&&x.value===y.value);
      if(!same(readAgentImageCount(node.data),before)||same(before,after))throw Error('原数量已有新编辑或没有变化，拒绝旧预览覆盖');
      snapshot(true);set({nodes:b.nodes.map(n=>n.id===nodeId?{...n,data:applyAgentImageCount(n.data,after)}:n)});persist();
    },
    replaceAgentImageSize:(boardId,nodeId,before,after)=>{
      const b=get(),node=b.nodes.find(n=>n.id===nodeId);validateAgentImageSize(before);validateAgentImageSize(after);
      if(!b.loaded||protectMode||b.activeId!==boardId||!b.boards[boardId]||!node||node.type!=='imageGen'||node.parentId||node.data.ignored||node.data.status==='running')throw Error('原绘画尺寸目标不可更新');
      const same=(x:unknown,y:unknown)=>JSON.stringify(AGENT_IMAGE_SIZE_FIELDS.map(k=>(x as Record<string,unknown>)[k]))===JSON.stringify(AGENT_IMAGE_SIZE_FIELDS.map(k=>(y as Record<string,unknown>)[k]));
      if(!same(readAgentImageSize(node.data),before)||same(before,after))throw Error('原尺寸已有新编辑或没有变化，拒绝旧预览覆盖');
      snapshot(true);set({nodes:b.nodes.map(n=>n.id===nodeId?{...n,data:applyAgentImageSize(n.data,after)}:n)});persist();
    },
    replaceAgentImageSeed:(boardId,nodeId,before,after)=>{
      const b=get(),node=b.nodes.find(n=>n.id===nodeId),valid=(v:import('../types').AgentSeedValue)=>v&&typeof v==='object'&&Object.keys(v).every(k=>k==='present'||v.present&&k==='value')&&(v.present===false||v.present===true&&Number.isSafeInteger(v.value)&&v.value>=0);
      if(!b.loaded||protectMode||b.activeId!==boardId||!b.boards[boardId]||!node||node.type!=='imageGen'||node.parentId||node.data.ignored||node.data.status==='running'||!valid(before)||!valid(after))throw Error('原生绘画种子目标或值不可更新');
      const current=node.data.seed;
      if(before.present?current!==before.value:current!==undefined)throw Error('原种子已有新编辑，拒绝旧预览覆盖');
      if(before.present===after.present&&(!before.present||after.present&&before.value===after.value))throw Error('种子未变化');
      const data={...node.data};if(after.present)data.seed=after.value;else delete data.seed;
      // 只改原节点种子；不写全局生成偏好或旧输出，不调用运行器。
      snapshot(true);set({nodes:b.nodes.map(n=>n.id===nodeId?{...n,data}:n)});persist();
    },
    replaceAgentGroupReference:(boardId,proof)=>{
      const b=get(),before=proof.beforeNode,after=proof.afterNode,node=b.nodes.find(n=>n.id===before.id),fingerprint=()=>agentFingerprint({activeId:b.activeId,nodes:b.nodes,edges:b.edges});
      if(!b.loaded||protectMode||b.activeId!==boardId||!b.boards[boardId]||proof.schemaVersion!==1||proof.kind!=='static-image-reference'||proof.request.boardId!==boardId||before.id!==proof.request.nodeId||before.parentId!==proof.request.groupId||before.type!=='image'||node?.type!=='image'||node.data.ignored||node.data.status==='running'||after.id!==before.id||typeof after.data.src!=='string'||after.data.src===before.data.src||fingerprint()!==proof.beforeBoardFingerprint||agentFingerprint(node)!==agentFingerprint(before)||agentFingerprint({...after,data:{...after.data,src:before.data.src}})!==agentFingerprint(before))throw Error('原组图片/完整画布已变化，拒绝旧换图覆盖');
      const next=b.nodes.map(n=>n.id===before.id?structuredClone(after):n);
      if(agentFingerprint({activeId:b.activeId,nodes:next,edges:b.edges})!==proof.afterBoardFingerprint)throw Error('组参考新画布与原完整预览不一致');
      snapshot(true);set({nodes:next});persist();
    },
    replaceAgentNodeOutputs:(boardId,nodeId,before,after,groupConsumerIds)=>{
      const b=get(),node=b.nodes.find(n=>n.id===nodeId),keys=Object.keys(before),isStatic=['prompt','note'].includes(node?.type??''),allowed=isStatic?['text']:['results','picked','resultUrl','videoResults'];
      if(!b.loaded||protectMode||b.activeId!==boardId||!b.boards[boardId]||!node||!['prompt','note','imageGen','videoGen','comfy'].includes(node.type??'')||node.data.ignored||node.data.status==='running'||!keys.length||keys.some(k=>!allowed.includes(k))||JSON.stringify(keys.sort())!==JSON.stringify(Object.keys(after).sort())||isStatic&&(typeof before.text!=='string'||typeof after.text!=='string'||after.text.length>12000||!after.text.trim()))throw Error('原生产节点输出不可更新');
      agentOutputGroupScope(b,nodeId,groupConsumerIds);
      for(const k of keys)if(JSON.stringify((node.data as Record<string,unknown>)[k])!==JSON.stringify(before[k]))throw Error('节点当前输出已变化，拒绝旧预览覆盖');
      snapshot(true);set({nodes:b.nodes.map(n=>n.id===nodeId?{...n,data:{...n.data,...structuredClone(after)}}:n)});persist();
    },
    replaceConsumerInputEdges: (boardId, changes) => {
      const b=get(),targets=new Set(changes.map(c=>c.targetId));
      if(!b.loaded||protectMode||b.activeId!==boardId||!b.boards[boardId]||changes.length<2||changes.length>8||targets.size!==changes.length||new Set(b.edges.map(e=>e.id)).size!==b.edges.length)throw Error('批量输入集合/画布不可更新');
      const signature=(edges:Edge[])=>JSON.stringify(edges.map(e=>[e.id,e.source,e.target,e.sourceHandle??null,e.targetHandle??null]));
      const replacements=new Map<string,string>();
      for(const {targetId,consumerKind,expected,replacement,mappedScope} of changes){
        const target=b.nodes.find(n=>n.id===targetId),actual=b.edges.filter(e=>e.target===targetId);
        if(!target||!['comfy','imageGen','videoGen'].includes(consumerKind??'comfy')||target.type!==(consumerKind??'comfy')||target.parentId||target.data.ignored||target.data.status==='running'||b.edges.some(e=>e.source===targetId)||!expected.length||expected.length!==replacement.length||signature(actual)!==signature(expected)||new Set(expected.map(e=>e.id)).size!==expected.length)throw Error('批量目标/入边已变化');
        let changed=0;
        for(let i=0;i<expected.length;i++){
          const before=expected[i],after=replacement[i];
          if(after.target!==targetId||JSON.stringify([before.id,before.target,before.sourceHandle??null,before.targetHandle??null])!==JSON.stringify([after.id,after.target,after.sourceHandle??null,after.targetHandle??null]))throw Error('批量重绑不能重构边或端口');
          if(before.source!==after.source){
            changed++;const old=b.nodes.find(n=>n.id===before.source),next=b.nodes.find(n=>n.id===after.source);
            if(!old||!next||[old,next].some(n=>n.type!=='image'||n.parentId||n.data.ignored||n.data.status==='running'||typeof n.data.src!=='string'||!n.data.src||/^(data:|blob:)/i.test(n.data.src)||b.edges.some(e=>e.target===n.id)))throw Error('批量来源必须为独立静态图片');
            replacements.set(before.id,after.source);
          }
        }
        if(changed!==1||new Set(replacement.map(e=>e.source)).size!==replacement.length)throw Error('每个消费者必须恰好替换一个既有输入');
        if(mappedScope)validateAgentComfyMappedSwap(mappedScope,b,target,expected,replacement);
      }
      const next=b.edges.map(e=>replacements.has(e.id)?{...e,source:replacements.get(e.id)!}:e);
      for(const c of changes)for(const e of next.filter(e=>e.target===c.targetId))if(wouldCycle(next.filter(x=>x.id!==e.id),e.source,e.target,b.nodes))throw Error('批量输入替换会成环');
      snapshot(true);set({edges:next,...(changes.some(c=>c.mappedScope)?{nodes:b.nodes.map(n=>{const c=changes.find(c=>c.targetId===n.id);return c?.mappedScope?{...n,data:agentComfyMapData(n.data as Record<string,unknown>,c.mappedScope.afterMap)} as AppNode:n})}:{})});persist();
    },
    replaceNodeInputEdges: (boardId, targetId, expected, replacement, groupScope,mappedScope,referenceTransition) => {
      const b = get(), target = b.nodes.find(n => n.id === targetId);
      if (!b.loaded || protectMode || b.activeId !== boardId || !b.boards[boardId] || !target || !["comfy","imageGen","videoGen"].includes(target.type!) || target.data.ignored || target.data.status === "running") throw Error("原画布或目标不可更新");
      if(target.parentId){
        if(target.type!=='comfy'||!groupScope||Object.keys(groupScope).some(k=>!['signature','consumerNodeIds'].includes(k))||typeof groupScope.signature!=='string'||!groupScope.signature||groupScope.signature.length>16384||!Array.isArray(groupScope.consumerNodeIds)||!groupScope.consumerNodeIds.length||groupScope.consumerNodeIds.length>32||new Set(groupScope.consumerNodeIds).size!==groupScope.consumerNodeIds.length||groupScope.consumerNodeIds.some(id=>typeof id!=='string'||!id||!b.nodes.some(n=>n.id===id)))throw Error('组内输入更新缺少原明确Comfy组scope');
        if(agentOutputGroupScope({...b,edges:b.edges.filter(e=>e.target!==targetId)},targetId,groupScope.consumerNodeIds)!==groupScope.signature)throw Error('原组结构、位置或消费者已变化');
      }else if(groupScope!==undefined)throw Error('顶层输入不得借用其他组scope');
      const stable = (v: unknown): string => JSON.stringify(order(v));
      const order = (v: unknown): unknown => Array.isArray(v) ? v.map(order) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [c]) => a.localeCompare(c)).map(([k, x]) => [k, order(x)])) : v;
      for (const edges of [b.edges, expected, replacement]) if (new Set(edges.map(e => e.id)).size !== edges.length) throw Error("边ID重复，拒绝重绑");
      const execution = (e: Edge) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? null, targetHandle: e.targetHandle ?? null });
      const actual = b.edges.filter(e => e.target === targetId), outside = b.edges.filter(e => e.target !== targetId);
      if (stable(actual.map(execution)) !== stable(expected.map(execution)) || !expected.length) throw Error("目标连线已变化");
      if(referenceTransition){
        if(groupScope||mappedScope||target.parentId||target.type!=='comfy')throw Error('首尾图转换不得借用组/映射范围');
        validateAgentComfyReferenceSwap(referenceTransition,b,target,expected,replacement);
        const added=replacement[replacement.length-1];if(outside.some(e=>e.id===added.id)||new Set(replacement.map(e=>e.source)).size!==replacement.length||replacement.some(e=>wouldCycle(outside,e.source,targetId,b.nodes)))throw Error('首尾图转换新增边重复或成环');
        snapshot(true);set({edges:[...outside,...actual,structuredClone(added)],nodes:b.nodes.map(n=>n.id===targetId?{...n,data:agentComfyConfigurationData(n.data as Record<string,unknown>,referenceTransition.comfyReferenceTransition!.afterConfig)} as AppNode:n)});persist();return;
      }
      if(expected.length!==replacement.length)throw Error("目标连线已变化");
      let changed = 0;
      for (let index = 0; index < expected.length; index++) {
        const before = expected[index], after = replacement[index], source = b.nodes.find(n => n.id === after.source);
        if (after.target !== targetId || !source || !after.id || outside.some(e => e.id === after.id) || stable({ ...execution(before), source: after.source }) !== stable(execution(after))) throw Error("仅允许保留原边并替换图片来源");
        if (before.source !== after.source) {
          changed++;
          const oldSource = b.nodes.find(n => n.id === before.source);
          if (!oldSource || oldSource.type !== "image" || oldSource.parentId || b.edges.some(e => e.target === oldSource.id)) throw Error("原来源不再是独立图片输入");
          if (source.type !== "image" || source.parentId || source.data.ignored || source.data.status === "running" || typeof source.data.src !== "string" || !source.data.src || /^(data:|blob:)/i.test(source.data.src) || b.edges.some(e => e.target === source.id) || outPortType(source.type, source.data) !== "image" || !NODE_INPUTS[target.type!].image) throw Error("新来源必须是独立静态图片");
        }
      }
      // 只替换source，保留调用时现场边的选择/样式等显示属性。
      const next = [...outside, ...actual.map((e, index) => ({ ...e, source: replacement[index].source }))];
      if (changed !== 1 || new Set(replacement.map(e => e.source)).size !== replacement.length || replacement.some(e => wouldCycle(outside, e.source, targetId, b.nodes))) throw Error("重绑必须只改一个输入且不重复、不成环");
      if(mappedScope)validateAgentComfyMappedSwap(mappedScope,b,target,expected,replacement);
      snapshot(true);
      set({ edges: next,...(mappedScope?{nodes:b.nodes.map(n=>n.id===targetId?{...n,data:agentComfyMapData(n.data as Record<string,unknown>,mappedScope.afterMap)} as AppNode:n)}:{}) });
      persist();
    },

    connectNodes: (source, target, targetHandle = "in", sourceHandle = "out") => {
      set({
        edges: addEdge(
          { source, target, sourceHandle, targetHandle, id: `e_${uid(8)}`, className: "", interactionWidth: 28 },
          get().edges,
        ),
      });
      persist();
    },

    proximityConnect: (id, mouse) => {
      const { nodes, edges, connectNodes } = get();
      const best = findProximityPair(nodes, edges, id, mouse);
      if (!best) return;
      snapshot();
      if (best.overlap) {
        // 直接拖到节点上方松手：把被拖节点自动摆到上游/下游一侧再连线
        const moved = nodes.find((n) => n.id === id)!;
        const isDown = best.down.id === id;
        const anchor = isDown ? best.up : best.down;
        const newX = isDown
          ? anchor.position.x + (anchor.measured?.width ?? 0) + PROX_SNAP_GAP
          : anchor.position.x - (moved.measured?.width ?? 0) - PROX_SNAP_GAP;
        const newY = Math.abs(moved.position.y - anchor.position.y) < 24 ? anchor.position.y : moved.position.y;
        set({
          nodes: get().nodes.map((n) => (n.id === id ? { ...n, position: { x: newX, y: newY } } : n)),
        });
      }
      connectNodes(best.up.id, best.down.id, best.targetHandle, best.sourceHandle);
    },

    groupSelected: () => {
      const { nodes } = get();
      const sel = nodes.filter((n) => n.selected && n.type !== "group" && !n.parentId);
      if (sel.length < 2) return;
      snapshot();
      const minX = Math.min(...sel.map((n) => n.position.x));
      const minY = Math.min(...sel.map((n) => n.position.y));
      const gid = `n_${uid(8)}`;
      // 按类别（输入 → 智能 → 生成）再按原位置排序，瀑布流排布（3 列最短列优先）
      const sorted = [...sel].sort(
        (a, b) =>
          kindRank(a.type as NodeKind) - kindRank(b.type as NodeKind) ||
          a.position.y - b.position.y ||
          a.position.x - b.position.x,
      );
      const { placed, groupW, groupH } = layoutGroupMembers(sorted);
      const posById = new Map(placed.map((p) => [p.id, p.position]));
      const placedNodes = sorted.map((n) => ({
        ...n,
        selected: false,
        parentId: gid,
        // 不写 extent:"parent"：成员不再被硬锁在组框内（元素拆解产物常比组框大），越界由 fitGroupToMembers 扩组兜底，拖出脱组在 onNodesChange
        position: posById.get(n.id)!,
      }));
      const group: AppNode = {
        id: gid,
        type: "group",
        position: { x: minX - GP_PAD, y: minY - GROUP_BODY_TOP },
        data: { status: "idle", layoutMode: "auto" },
        style: { width: groupW, height: groupH },
        selected: true,
      };
      const selIds = new Set(sel.map((n) => n.id));
      set({
        nodes: [...nodes.filter((n) => !selIds.has(n.id)).map((n) => ({ ...n, selected: false })), group, ...placedNodes],
      });
      persist();
    },

    ungroupSelected: () => {
      const groups = get().nodes.filter((n) => n.selected && n.type === "group");
      for (const g of groups) get().removeNode(g.id);
    },

    createFolderGroup: (position, ids = []) => {
      const { nodes } = get();
      const picked = new Set(ids);
      const members = nodes.filter(node => picked.has(node.id) && !node.parentId && node.type !== "group");
      if (ids.length && !members.length) return;
      const positions = members.map(node => [node.position, groupNodeSize(node)] as const);
      const x = members.length ? Math.min(...members.map(node => node.position.x)) - GP_PAD : position.x;
      const y = members.length ? Math.min(...members.map(node => node.position.y)) - GROUP_BODY_TOP : position.y;
      const width = Math.max(290, ...positions.map(([p, size]) => p.x + size.width + GP_PAD - x));
      const height = Math.max(210, ...positions.map(([p, size]) => p.y + size.height + GP_PAD - y));
      const id = `n_${uid(8)}`;
      const group: AppNode = { id, type: "group", position: { x, y }, style: { width, height }, selected: true,
        data: { status: "idle", folderGroup: true } };
      const memberIds = new Set(members.map(node => node.id));
      snapshot(true);
      set({ nodes: [group, ...nodes.map(node => memberIds.has(node.id)
        ? { ...node, selected: false, parentId: id, position: { x: node.position.x - x, y: node.position.y - y } }
        : { ...node, selected: false })] });
      persist();
    },

    ungroupNodes: (ids) => {
      const { nodes } = get();
      const picked = new Set(ids);
      const detachable = new Set(nodes.filter(node => picked.has(node.id) && node.parentId && isOrdinaryGroup(nodes.find(parent => parent.id === node.parentId))).map(node => node.id));
      if (!detachable.size) return;
      snapshot(true);
      set({ nodes: nodes.map(node => detachable.has(node.id)
        ? { ...node, parentId: undefined, extent: undefined, position: absoluteNodePosition(nodes, node) } : node) });
      persist();
    },

    relayoutGroup: (gid) => {
      const { nodes } = get();
      const g = nodes.find((n) => n.id === gid);
      if (!isOrdinaryGroup(g)) return;
      const data = g.data as GroupData;
      const members = nodes
        .filter((n) => n.parentId === gid)
        .sort(
          (a, b) =>
            kindRank(a.type as NodeKind) - kindRank(b.type as NodeKind) ||
            a.position.y - b.position.y ||
            a.position.x - b.position.x ||
            a.id.localeCompare(b.id),
        );
      if (!members.length) return;
      const { placed, groupW, groupH } = layoutGroupMembers(members, data.layoutMode ?? "auto", data.layoutColumns ?? 2);
      const posById = new Map(placed.map((p) => [p.id, p.position]));
      const changed = Number(g.style?.width) !== groupW || Number(g.style?.height) !== groupH ||
        members.some((n) => {
          const position = posById.get(n.id);
          return !!position && (n.position.x !== position.x || n.position.y !== position.y);
        });
      if (!changed) return;
      set({
        nodes: nodes.map((n) => {
          if (n.id === gid) return { ...n, style: { ...n.style, width: groupW, height: groupH } };
          const position = posById.get(n.id);
          return position ? { ...n, position } : n;
        }),
      });
      persist();
    },

    setGroupLayout: (gid, mode, columns) => {
      const { nodes } = get();
      const g = nodes.find((n) => n.id === gid);
      if (!isOrdinaryGroup(g) || !["auto", "row", "column", "grid"].includes(mode)) return;
      const data = g.data as GroupData;
      const nextColumns = mode === "grid" ? columns ?? data.layoutColumns ?? 2 : data.layoutColumns;
      if (nextColumns !== undefined && nextColumns !== 2 && nextColumns !== 3) return;
      const members = nodes
        .filter((n) => n.parentId === gid)
        .sort((a, b) => kindRank(a.type as NodeKind) - kindRank(b.type as NodeKind) ||
          a.position.y - b.position.y || a.position.x - b.position.x || a.id.localeCompare(b.id));
      const layout = members.length ? layoutGroupMembers(members, mode, nextColumns ?? 2) : null;
      const posById = new Map(layout?.placed.map((p) => [p.id, p.position]) ?? []);
      const modeChanged = data.layoutMode !== mode || mode === "grid" && data.layoutColumns !== nextColumns;
      const geometryChanged = !!layout && (Number(g.style?.width) !== layout.groupW || Number(g.style?.height) !== layout.groupH ||
        members.some((n) => {
          const position = posById.get(n.id);
          return !!position && (n.position.x !== position.x || n.position.y !== position.y);
        }));
      if (!modeChanged && !geometryChanged) return;
      snapshot(true);
      set({
        nodes: nodes.map((n) => {
          if (n.id === gid) return {
            ...n,
            data: { ...n.data, layoutMode: mode, ...(mode === "grid" ? { layoutColumns: nextColumns ?? 2 } : {}) },
            ...(layout ? { style: { ...n.style, width: layout.groupW, height: layout.groupH } } : {}),
          };
          const position = posById.get(n.id);
          return position ? { ...n, position } : n;
        }),
      });
      persist();
    },

    addNodesToGroup: (gid, ids, options) => {
      const { nodes, edges } = get();
      const g = nodes.find((n) => n.id === gid);
      const uniqueIds = [...new Set(ids)];
      if (!isOrdinaryGroup(g) || !ids.length || uniqueIds.length !== ids.length) return false;
      const moving = uniqueIds.map((id) => nodes.find((n) => n.id === id));
      if (moving.some((n): n is undefined => !n)) return false;
      const validMoving = moving as AppNode[];
      if (validMoving.every((n) => n.parentId === gid)) return false;
      for (const n of validMoving) {
        if (n.id === gid || n.type === "group") return false;
        if (n.parentId) {
          const parent = nodes.find((candidate) => candidate.id === n.parentId);
          if (!isOrdinaryGroup(parent)) return false;
        }
      }
      const absolute = new Map(validMoving.map((n) => [n.id, absoluteNodePosition(nodes, n)]));
      const movingIds = new Set(uniqueIds);
      const reparented = nodes.map((n) => {
        if (!movingIds.has(n.id)) return n;
        const position = absolute.get(n.id)!;
        return {
          ...n,
          parentId: gid,
          extent: undefined,
          position: { x: position.x - g.position.x, y: position.y - g.position.y },
        };
      });
      const members = reparented
        .filter((n) => n.parentId === gid)
        .sort((a, b) => kindRank(a.type as NodeKind) - kindRank(b.type as NodeKind) ||
          a.position.y - b.position.y || a.position.x - b.position.x || a.id.localeCompare(b.id));
      const data = g.data as GroupData;
      const { placed, groupW, groupH } = layoutGroupMembers(members, data.layoutMode ?? "auto", data.layoutColumns ?? 2);
      const posById = new Map(placed.map((p) => [p.id, p.position]));
      const laidOutNodes = reparented.map((n) => {
        if (n.id === gid) return { ...n, style: { ...n.style, width: groupW, height: groupH } };
        const position = posById.get(n.id);
        return position ? { ...n, position } : n;
      });
      // React Flow 要求父节点先于子节点；只移动目标组，其他节点相对顺序与成员排序语义不变。
      const withoutGroup = laidOutNodes.filter((n) => n.id !== gid);
      let insertAt = withoutGroup.findIndex((n) => n.parentId === gid);
      if (insertAt < 0) insertAt = withoutGroup.length;
      let ancestorId = g.parentId;
      const seen = new Set<string>();
      while (ancestorId && !seen.has(ancestorId)) {
        seen.add(ancestorId);
        const ancestorIndex = withoutGroup.findIndex((n) => n.id === ancestorId);
        if (ancestorIndex >= 0) insertAt = Math.max(insertAt, ancestorIndex + 1);
        ancestorId = withoutGroup[ancestorIndex]?.parentId;
      }
      const nextNodes = [...withoutGroup.slice(0, insertAt), laidOutNodes.find((n) => n.id === gid)!, ...withoutGroup.slice(insertAt)];
      // 组→成员与成员→组都是隐式数据边；只拒绝本次重归属新造成的环，兼容既有坏数据。
      for (const edge of edges) {
        const without = edges.filter((candidate) => candidate.id !== edge.id);
        if (wouldCycle(without, edge.source, edge.target, nextNodes) &&
          !wouldCycle(without, edge.source, edge.target, nodes)) return false;
      }
      if (options?.recordUndo !== false) snapshot(true);
      set({ nodes: nextNodes });
      persist();
      return true;
    },

    fitGroupToMembers: (gid, options) => {
      const { nodes } = get();
      const g = nodes.find((n) => n.id === gid && n.type === "group");
      if (!g || (g.data as GroupData).artboard || (options?.shrink && !isOrdinaryGroup(g))) return;
      const members = nodes.filter((n) => n.parentId === gid);
      const currentW = Number(g.style?.width) || g.measured?.width || 0;
      const currentH = Number(g.style?.height) || g.measured?.height || 0;
      if (options?.shrink) {
        const { dx, dy, width, height } = shrinkGroupGeometry(g, members);
        const changed = dx !== 0 || dy !== 0 || currentW !== width || currentH !== height;
        if (!changed) return;
        if (options.recordUndo || options.shrink) snapshot(true);
        set({
          nodes: nodes.map((n) => {
            if (n.id === gid) return {
              ...n,
              position: { x: n.position.x + dx, y: n.position.y + dy },
              style: { ...n.style, width, height },
            };
            return n.parentId === gid ? { ...n, position: { x: n.position.x - dx, y: n.position.y - dy } } : n;
          }),
        });
        persist();
        return;
      }
      if (!members.length) return;
      let maxX = 0;
      let maxY = 0;
      for (const member of members) {
        const size = groupNodeSize(member);
        maxX = Math.max(maxX, member.position.x + size.width);
        maxY = Math.max(maxY, member.position.y + size.height);
      }
      const width = Math.max(currentW, Math.ceil(maxX + GP_PAD));
      const height = Math.max(currentH, Math.ceil(maxY + GP_PAD));
      if (width === currentW && height === currentH) return;
      if (options?.recordUndo) snapshot(true);
      set({ nodes: nodes.map((n) => n.id === gid ? { ...n, style: { ...n.style, width, height } } : n) });
      persist();
    },

    placeGroupMembers: (gid, pos, size, recordUndo=true) => {
      const { nodes } = get();
      const g = nodes.find((n) => n.id === gid && n.type === "group");
      if (!g) return;
      if(recordUndo)snapshot();
      set({
        nodes: nodes.map((n) => {
          if (n.id === gid) return { ...n, style: { ...n.style, width: size.w, height: size.h } };
          const p = pos[n.id];
          return p ? { ...n, position: p } : n;
        }),
      });
      persist();
    },

    groupInRect: (rect) => {
      const { nodes } = get();
      const inside = nodes.filter((n) => {
        if (n.type === "group" || n.parentId || !n.measured?.width) return false;
        const cx = n.position.x + (n.measured.width ?? 0) / 2;
        const cy = n.position.y + (n.measured.height ?? 0) / 2;
        return cx >= rect.x && cx <= rect.x + rect.w && cy >= rect.y && cy <= rect.y + rect.h;
      });
      snapshot();
      const gid = `n_${uid(8)}`;
      // 成员按原位置（上→下、左→右）排序后，瀑布流排布
      const sorted = [...inside].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
      const { placed, groupW, groupH } = layoutGroupMembers(sorted);
      const posById = new Map(placed.map((p) => [p.id, p.position]));
      const placedNodes = sorted.map((n) => ({
        ...n,
        selected: false,
        parentId: gid,
        position: posById.get(n.id)!,
      }));
      // 组宽至少容纳瀑布流内容；框选区比内容大时取框宽（成员贴左上，右侧留白）
      const w = Math.max(rect.w, groupW, 240);
      const h = Math.max(inside.length ? groupH : rect.h, 150);
      const group: AppNode = {
        id: gid,
        type: "group",
        position: { x: rect.x, y: rect.y },
        data: { status: "idle", layoutMode: "auto" },
        style: { width: w, height: h },
        selected: true,
      };
      const ids = new Set(inside.map((n) => n.id));
      set({
        nodes: [...get().nodes.filter((n) => !ids.has(n.id)).map((n) => ({ ...n, selected: false })), group, ...placedNodes],
      });
      persist();
    },

    toggleIgnoreSelected: () => {
      const { nodes } = get();
      const sel = nodes.filter((n) => n.selected && n.type !== "group");
      if (!sel.length) return;
      snapshot();
      const allIgnored = sel.every((n) => (n.data as Record<string, unknown>).ignored);
      const ids = new Set(sel.map((n) => n.id));
      set({
        nodes: nodes.map((n) => (ids.has(n.id) ? { ...n, data: { ...n.data, ignored: !allIgnored } } : n)),
      });
      persist();
    },

    alignSelected: () => {
      const { nodes } = get();
      const sel = nodes.filter((n) => n.selected && !n.parentId && n.type !== "group");
      if (!sel.length) return;
      snapshot();
      if (sel.length === 1) {
        // 单选：吸到 20px 网格
        const n = sel[0];
        const gx = Math.round(n.position.x / 20) * 20;
        const gy = Math.round(n.position.y / 20) * 20;
        if (gx !== n.position.x || gy !== n.position.y) {
          set({ nodes: nodes.map((x) => (x.id === n.id ? { ...x, position: { x: gx, y: gy } } : x)) });
          persist();
        }
        return;
      }
      // 多选：横向铺开（总宽 > 总高）→ 顶对齐成一排；纵向铺开 → 左对齐成一列
      const minX = Math.min(...sel.map((n) => n.position.x));
      const maxX = Math.max(...sel.map((n) => n.position.x + (n.measured?.width ?? 0)));
      const minY = Math.min(...sel.map((n) => n.position.y));
      const maxY = Math.max(...sel.map((n) => n.position.y + (n.measured?.height ?? 0)));
      const ids = new Set(sel.map((n) => n.id));
      if (maxX - minX >= maxY - minY) {
        set({ nodes: nodes.map((n) => (ids.has(n.id) ? { ...n, position: { x: n.position.x, y: minY } } : n)) });
      } else {
        set({ nodes: nodes.map((n) => (ids.has(n.id) ? { ...n, position: { x: minX, y: n.position.y } } : n)) });
      }
      persist();
    },

    arrangeSelected: (mode = "smart", direction, span, scope = "selection") => {
      const arrangementIds = (nodes: AppNode[]) => nodes
        .filter(node => scope === "board" ? !node.hidden && !node.parentId : node.selected)
        .map(node => node.id).sort();
      const start = get(), ids = arrangementIds(start.nodes);
      // 计算模块按操作加载；期间换画布或换选区时，不把迟到布局写回。
      return import("../nodeArrange").then(({ arrangeNodes, planNodeArrangement }) => {
        const s = get();
        if (s.activeId !== start.activeId || arrangementIds(s.nodes).join("\0") !== ids.join("\0")) return;
        const selected = new Set(ids);
        const result = mode === "smart" ? planNodeArrangement(s.nodes, s.edges, ids, {
          neighbors: nodePlacementRects(s.nodes).filter(r => !selected.has(r.id)),
          neighborEdges: s.edges.filter(e => !selected.has(e.source) && !selected.has(e.target)), direction, span,
        }) : undefined;
        const positions = result?.positions ?? arrangeNodes(s.nodes, s.edges, ids, mode);
        if (!Object.keys(positions).some(id => {
          const n = s.nodes.find(n => n.id === id)!;
          return positions[id].x !== n.position.x || positions[id].y !== n.position.y;
        })) return result;
        snapshot(true);
        set({ nodes: s.nodes.map(n => positions[n.id] ? { ...n, position: positions[n.id] } : n) });
        persist();
        return result;
      });
    },

    selectEdgesInRect: (rect) => {
      const { nodes, edges } = get();
      const abs = (n: AppNode) => {
        const p = n.parentId ? nodes.find((x) => x.id === n.parentId) : undefined;
        return { x: n.position.x + (p?.position.x ?? 0), y: n.position.y + (p?.position.y ?? 0) };
      };
      const hit = new Set<string>();
      for (const e of edges) {
        const s = nodes.find((n) => n.id === e.source);
        const t = nodes.find((n) => n.id === e.target);
        if (!s?.measured?.width || !t?.measured?.width) continue;
        const sp = abs(s);
        const tp = abs(t);
        // 单口居中：源/目标端口都位于节点垂直中点
        const p1 = { x: sp.x + (s.measured.width ?? 0), y: sp.y + (s.measured.height ?? 0) / 2 };
        const p2 = { x: tp.x, y: tp.y + (t.measured.height ?? 0) / 2 };
        if (segIntersectsRect(p1, p2, rect)) hit.add(e.id);
      }
      if (!hit.size) return;
      set({ edges: edges.map((e) => (hit.has(e.id) ? { ...e, selected: true } : e)) });
    },

    addNode: (kind, pos, init, boardId) => {
      if (kind === "vectorize") throw Error("智能矢量已并入图片编辑的矢量重建；旧节点仍可运行");
      if(boardId && !get().boards[boardId])throw Error("原画布已不存在");
      if(!boardId || boardId===get().activeId)snapshot();
      const id = `n_${uid(8)}`;
      const node: AppNode = {
        id,
        type: kind,
        position: pos,
        // 全节点参数记忆：用上次同类节点的配置落地（角色卡勾选/便签颜色/打光角度/生成参数等）
        data: { ...defaultData(kind), ...genPrefFor(kind), ...(init ?? {}) },
        selected: false,
      };
      if(boardId && boardId!==get().activeId){const board=get().boards[boardId];set({boards:{...get().boards,[boardId]:{...board,nodes:[...board.nodes,node]}}});}
      else set({ nodes: [...get().nodes.map((n) => ({ ...n, selected: false })), { ...node, selected: true }] });
      persist();
      return id;
    },

    spawnEdit: (srcId, kind) => {
      if (kind === "vectorize") throw Error("请在图片编辑菜单打开矢量重建");
      const s = get();
      const src = s.nodes.find((n) => n.id === srcId);
      if (!src) return;
      snapshot();
      // 组内成员：按绝对坐标摆到组外右侧（处理链脱离组框，不挤组内布局）
      const parent = src.parentId ? s.nodes.find((n) => n.id === src.parentId) : undefined;
      const absX = src.position.x + (parent?.position.x ?? 0);
      const absY = src.position.y + (parent?.position.y ?? 0);
      const w = src.measured?.width ?? 300;
      const id = `n_${uid(8)}`;
      const node: AppNode = {
        id,
        type: kind,
        position: { x: absX + w + 140, y: absY },
        // 与 addNode 一致：编辑链节点（打光/矢量/超清…）也用上次参数落地
        data: { ...defaultData(kind), ...genPrefFor(kind) },
        selected: true,
      };
      set({
        nodes: [...s.nodes.map((n) => ({ ...n, selected: false })), node],
        edges: addEdge(
          { source: srcId, target: id, sourceHandle: "out", targetHandle: "in", id: `e_${uid(8)}`, className: "", interactionWidth: 28 },
          s.edges,
        ),
      });
      persist();
    },

    insertFragment: (nodes, edges, options) => {
      // 模板 / .momoflow 不经过载入清洗，只迁移拆件指纹，保留其他运行态。
      nodes=nodes.map(n=>{const job=(n.data as import('../types').ImageData).quickElementJob;
        const compact=job?compactQuickElementJob(job):job;return compact!==job?{...n,data:{...n.data,quickElementJob:compact}}:n;});
      if(options?.background && options.expectedBoardId!==get().activeId){
        const s=get(),board=s.boards[options.expectedBoardId];
        if(!s.loaded||!board||s.archived[options.expectedBoardId])throw Error('原画布不存在或已归档');
        const ids=new Set(board.nodes.map(n=>n.id)),edgeIds=new Set(board.edges.map(e=>e.id));
        if(new Set(nodes.map(n=>n.id)).size!==nodes.length||nodes.some(n=>ids.has(n.id))||new Set(edges.map(e=>e.id)).size!==edges.length||edges.some(e=>edgeIds.has(e.id)))throw Error('后台结果节点或边 ID 重复');
        const allIds=new Set([...ids,...nodes.map(n=>n.id)]);if(edges.some(e=>!allIds.has(e.source)||!allIds.has(e.target)))throw Error('后台结果连线来源已删除');
        set({boards:{...s.boards,[options.expectedBoardId]:{...board,nodes:[...board.nodes,...nodes],edges:[...board.edges,...edges]}}});persist();return;
      }

      if (options && (get().activeId !== options.expectedBoardId || !get().loaded)) throw Error('原画布已变化或尚未加载');
      if (options && (new Set(nodes.map(n => n.id)).size !== nodes.length || nodes.some(n => get().nodes.some(old => old.id === n.id)) || new Set(edges.map(e => e.id)).size !== edges.length || edges.some(e => get().edges.some(old => old.id === e.id)))) throw Error('批量附件节点或边 ID 重复冲突');
      if (!nodes.length) return;
      snapshot(options ? true : undefined);
      set({
        nodes: [...(options?.preserveSelection ? get().nodes : get().nodes.map((n) => ({ ...n, selected: false }))), ...nodes],
        edges: [...get().edges, ...edges],
      });
      persist();
    },

    applyPosterNodes: (boardId, groupId, nodes) => {
      if(get().activeId!==boardId)throw Error('请返回原画布后采用海报结果');
      if(!nodes.length||nodes[0].id!==groupId)throw Error('海报组结构无效');
      snapshot();
      const remove=new Set(get().nodes.filter(n=>n.id===groupId||n.parentId===groupId).map(n=>n.id));
      const keepIds=new Set(nodes.map(n=>n.id));
      set({nodes:[...get().nodes.filter(n=>!remove.has(n.id)).map(n=>({...n,selected:false})),...nodes],edges:get().edges.filter(e=>(!remove.has(e.source)||keepIds.has(e.source))&&(!remove.has(e.target)||keepIds.has(e.target)))});
      persist();
    },

    updateData: (id, patch, opts) => {
      const finished = opts?.result === true && ['done', 'error', 'canceled'].includes(String(patch.status));
      // 显式范围不猜全库同ID；先核目标，再做任何历史/配置或持久写入。
      if(opts?.boardId!==undefined){
        const s=get(),bid=opts.boardId,b=s.boards[bid],nodes=s.activeId===bid?s.nodes:b?.nodes;
        if(!bid||!b||s.archived[bid]||!nodes?.some(n=>n.id===id))throw Error('原指定画布/节点不存在或已归档，停止定向写回');
      }
      const current = get();
      // 活动画布以 nodes 为权威；boards[activeId] 可能还是切板时的旧快照。
      // 已删目标必须在任何快照、配置记忆与保存之前返回。
      if (opts?.boardId === undefined && !current.nodes.some(n => n.id === id) &&
        !Object.entries(current.boards).some(([bid, board]) => bid !== current.activeId && board.nodes.some(n => n.id === id)) &&
        !(patch.posterDraft && Object.values(current.archived).some(board => board.nodes.some(n => n.id === id)))) return;
      if (typeof patch.error === "string") patch = { ...patch, error: compactError(patch.error) };
      // commit:true = 用户主动编辑（提示词文本等），入历史栈可撤销；运行结果等程序化写入默认不入
      if (opts?.commit) { if(opts.historyStep)snapshot(true);else snapshotSoft(); }
      // rev：脏标记计数器。result=true（runner 写回 status/results/progress/inputSig 等）不增；
      // bumpRev=true 强制 +1；缺省（UI 改提示词/参数）+1。下游据此判断「上游是否已变更」
      const merge = (oldData: Record<string, unknown>): Record<string, unknown> => {
        const d: Record<string, unknown> = { ...oldData, ...patch };
        // A fresh image assignment (even identical bytes pasted into the same slot) ends its old resize history.
        if (oldData.resizeOrigins && !('resizeOrigins' in patch) &&
            ['src','result','results','slides'].some(field => field in patch)) delete d.resizeOrigins;
        if (opts?.bumpRev === true || (opts?.bumpRev !== false && opts?.result !== true && Object.keys(patch).length)) {
          if (!("rev" in patch)) d.rev = ((oldData.rev as number) ?? 0) + 1;
        }
        return d;
      };
      const s = get();
      if(opts?.boardId!==undefined){
        const bid=opts.boardId,b=s.boards[bid],nodes=s.activeId===bid?s.nodes:b.nodes;
        if(opts.result!==true){const kind=nodes.find(n=>n.id===id)?.type as NodeKind|undefined;if(kind)useGenPref.getState().remember(kind,patch,defaultData(kind));}
        if(s.activeId===bid)set({nodes:nodes.map(n=>n.id===id?{...n,data:merge(n.data as Record<string,unknown>)}:n)});
        else set({boards:{...s.boards,[bid]:{...b,meta:{...b.meta,updatedAt:Date.now()},nodes:nodes.map(n=>n.id===id?{...n,data:merge(n.data as Record<string,unknown>)}:n)}}});
        persist(finished);return;
      }
      // 配置记忆：用户主动修改（非 runner 结果写回）时按节点类型记「上次设置」，
      // 新建同类节点由 addNode 的 genPrefFor(kind) 落地；内容/运行态字段在 remember 内过滤
      if (opts?.result !== true) {
        const kind = s.nodes.find((n) => n.id === id)?.type as NodeKind | undefined;
        if (kind) useGenPref.getState().remember(kind, patch, defaultData(kind));
      }
      if (s.nodes.some((n) => n.id === id)) {
        set({ nodes: s.nodes.map((n) => (n.id === id ? { ...n, data: merge(n.data as Record<string, unknown>) } : n)) });
        persist(finished);
        return;
      }
      // 节点不在当前画布：用户在任务运行期间切走了画布。写回它所属的那张画布，
      // 否则生成结果（已扣费）会静默丢失，切回去还只剩一个「任务中断」的红节点
      const bid = Object.keys(s.boards).find((k) => k !== s.activeId && s.boards[k].nodes.some((n) => n.id === id));
      if (!bid) {
        const archivedId=Object.keys(s.archived).find(k=>s.archived[k].nodes.some(n=>n.id===id));
        if(archivedId&&patch.posterDraft){const board=s.archived[archivedId];set({archived:{...s.archived,[archivedId]:{...board,nodes:board.nodes.map(n=>n.id===id?{...n,data:merge(n.data as Record<string,unknown>)}:n)}}});persist(finished);}
        return;
      }
      const b = s.boards[bid];
      set({
        boards: {
          ...s.boards,
          [bid]: {
            ...b,
            meta: { ...b.meta, updatedAt: Date.now() },
            nodes: b.nodes.map((n) => (n.id === id ? { ...n, data: merge(n.data as Record<string, unknown>) } : n)),
          },
        },
      });
      persist(finished);
    },

    removeNode: (id) => get().removeElements([id]),

    removeElements: (nodeIds, edgeIds = []) => {
      const state = get(), ids = new Set(nodeIds), edgeSet = new Set(edgeIds);
      const targets = state.nodes.filter(n => ids.has(n.id));
      const edges = state.edges.filter(e => !ids.has(e.source) && !ids.has(e.target) && !edgeSet.has(e.id));
      if (!targets.length && edges.length === state.edges.length) return;
      snapshot(true);
      for (const target of targets) {
        abortNodeTasks(target.id);
        if (target.type === 'director') {
          const projectId = (target.data as import('../types').DirectorData).projectId;
          if (projectId) useDirector.getState().archiveProject(projectId);
        }
      }
      // 删除组仍是解散；显式同时选中的成员才删除，其他成员保留绝对位置及连线。
      const nodes = state.nodes.filter(n => !ids.has(n.id)).map(n => {
        if (!n.parentId || !ids.has(n.parentId)) return n;
        const position = absoluteNodePosition(state.nodes, n);
        return { ...n, parentId: undefined, extent: undefined, position };
      });
      set({
        nodes,
        edges,
      });
      // 下一条用户命令不能并入本次删除，哪怕紧接着在同一帧执行。
      lastSnapAt = lastSoftSnapAt = 0;
      const ui = useUi.getState();
      if (ui.mediaEdit && ids.has(ui.mediaEdit.nodeId)) ui.closeMediaEdit();
      if (ui.vectorRebuildNodeId && ids.has(ui.vectorRebuildNodeId)) ui.setVectorRebuildNodeId(null);
      if (ui.layerEditorNodeId && ids.has(ui.layerEditorNodeId)) ui.setLayerEditorNodeId(null);
      if (ui.planarSheetNodeId && ids.has(ui.planarSheetNodeId)) ui.setPlanarSheetNodeId(null);
      persist();
    },

    // 复制 = cloneNodes 的薄封装 + 整体平移：组会连成员一起复制、成员间连线保留
    //（旧实现单独 map 一个节点：复制组得到空组、复制组成员会塞回原组并与原件重叠）
    duplicateNode: (id) => {
      const map = get().cloneNodes([id]);
      if (!map.size) return;
      const ids = new Set(map.values());
      set({
        nodes: get().nodes.map((n) =>
          // 组成员（parentId 也在副本集内）用相对坐标，跟着组一起挪，不重复偏移
          ids.has(n.id) && !(n.parentId && ids.has(n.parentId))
            ? { ...n, position: { x: n.position.x + 40, y: n.position.y + 40 } }
            : n,
        ),
      });
      persist();
    },

    duplicateSelected: () => {
      const original = get();
      const sourceIds = original.nodes.filter(n => n.selected).map(n => n.id);
      if (!sourceIds.length) return;
      snapshot(true);
      const copied = original.cloneNodes(sourceIds, { recordUndo: false });
      const ids = new Set(copied.values());
      const s = get();
      const roots = s.nodes.filter(n => ids.has(n.id) && !(n.parentId && ids.has(n.parentId)));
      const rects = nodePlacementRects(roots);
      if (!rects.length) return;
      const x = Math.min(...rects.map(r => r.x)), y = Math.min(...rects.map(r => r.y));
      const width = Math.max(...rects.map(r => r.x + r.width)) - x;
      const height = Math.max(...rects.map(r => r.y + r.height)) - y;
      const placement = findNodePlacement({ nodes: original.nodes, anchor: { x: x + 48, y: y + 48 }, size: { width, height } });
      set({ nodes: s.nodes.map(n => roots.some(root => root.id === n.id) ? { ...n, position: { x: n.position.x + placement.x - x, y: n.position.y + placement.y - y } } : n) });
      persist();
    },

    cloneNodes: (ids, options) => {
      const s = get();
      const idSet = new Set(ids);
      // 选中了组 → 成员一并复制（即便没单独选中成员）
      const extraMembers = s.nodes.filter((n) => n.parentId && idSet.has(n.parentId)).map((n) => n.id);
      const allIds = new Set([...ids, ...extraMembers]);
      const sources = s.nodes.filter((n) => allIds.has(n.id));
      const map = new Map<string, string>();
      if (!sources.length) return map;
      if (options?.recordUndo !== false) snapshot();
      for (const n of sources) map.set(n.id, `n_${uid(8)}`);
      const clones: AppNode[] = sources.map((n) => {
        const d = { ...(n.data as Record<string, unknown>) };
        delete d.resizeOrigins;
        delete d.workbenchRemote;
        delete d.workbenchDelivery;
        if (d.status === "running") d.status = "idle";
        // 副本清掉脏标记签名：新节点该重算，不能冒充原件的「上游未变更」
        delete d.inputSig;
        delete d.rev;
        delete d.fallbackModel;
        // 来源与总稿一起复制时，溯源元数据和已复制的线使用同一组新 ID。
        const planar=(n.data as ImageData).planarSheet;
        if(n.type==='image'&&planar&&map.has(planar.sourceNodeId))d.planarSheet={...planar,sourceNodeId:map.get(planar.sourceNodeId)!};
        // 导演台副本清空 projectId，让 DirectorNode 的 effect 自动建新项目（避免两节点共用一个项目）
        if (n.type === "director") {
          delete d.projectId;
          delete d.outputUrl;
          delete d.cover;
        }
        const keepParent = n.parentId && map.has(n.parentId);
        // 组成员单独被复制（组没跟着复制）→ 转绝对坐标落到组外，避免位置错乱
        const parent = n.parentId ? s.nodes.find((x) => x.id === n.parentId) : undefined;
        return {
          ...n,
          id: map.get(n.id)!,
          parentId: keepParent ? map.get(n.parentId!) : undefined,
          extent: keepParent ? n.extent : undefined,
          position: keepParent
            ? { ...n.position }
            : { x: n.position.x + (parent?.position.x ?? 0), y: n.position.y + (parent?.position.y ?? 0) },
          data: d,
          selected: true,
        } as AppNode;
      });
      // 只保留两端都在复制集内的连线（跨选集的连线不带，不干扰原节点的外部连接）
      const cloneEdges = s.edges
        .filter((e) => map.has(e.source) && map.has(e.target))
        .map((e) => ({ ...e, id: `e_${uid(8)}`, source: map.get(e.source)!, target: map.get(e.target)!, selected: false }));
      set({
        nodes: [...s.nodes.map((n) => ({ ...n, selected: false })), ...clones],
        edges: [...s.edges, ...cloneEdges],
      });
      persist();
      return map;
    },

    newBoard: () => {
      const { boards, order, activeId, projects } = get();
      const project = projects[boards[activeId]?.meta.projectId ?? ""];
      if (!project) { get().createProject(); return; }
      const names = new Set(order.filter(id => boards[id]?.meta.projectId === project.id).map(id => boards[id].meta.name));
      let number = 1;
      while (names.has(`画布 ${number}`)) number++;
      openNewBoard(project, `画布 ${number}`);
    },

    createProject: (name) => {
      const names = new Set(Object.values(get().projects).map(project => project.name));
      let number = 1;
      while (names.has(`项目 ${number}`)) number++;
      return openNewBoard({ id: `project-${uid()}`, name: name?.trim().slice(0, 120) || `项目 ${number}` }, "画布 1");
    },

    renameProject: (id, name) => {
      const { projects } = get();
      const project = Object.prototype.hasOwnProperty.call(projects, id) ? projects[id] : undefined;
      const next = name.trim().slice(0, 120);
      if (protectMode || !project || !next || next === project.name) return;
      set({ projects: { ...projects, [id]: { ...project, name: next } } });
      persist();
    },

    moveBoardToProject: (boardId, projectId) => {
      const { boards, projects } = get();
      const board = boards[boardId];
      if (protectMode || !board || !Object.prototype.hasOwnProperty.call(projects, projectId) || board.meta.projectId === projectId) return;
      set({ boards: { ...boards, [boardId]: { ...board, meta: { ...board.meta, projectId } } } });
      persist();
    },

    moveStoryboardShot: (nodeId, from, to) => {
      const { nodes, edges, loaded } = get();
      const node = nodes.find(item => item.id === nodeId);
      if (!loaded || protectMode || node?.type !== "storyboard" || node.data.status === "running") return;
      const data = node.data as StoryboardData;
      const result = reorderStoryboard(nodeId, timeStoryboardShots(data.shots ?? [], data.shotSec), edges, from, to);
      if (!result) return;
      snapshot(true);
      set({
        nodes: nodes.map(item => item === node ? { ...item, data: { ...item.data, shots: timeStoryboardShots(result.shots, data.shotSec), rev: Number(item.data.rev ?? 0) + 1 } } : item),
        edges: result.edges,
      });
      persist();
    },

    deleteStoryboardShot: (nodeId, index) => {
      const { nodes, edges, loaded } = get();
      const node = nodes.find(item => item.id === nodeId);
      if (!loaded || protectMode || node?.type !== "storyboard" || node.data.status === "running") return;
      const data = node.data as StoryboardData;
      const result = removeStoryboardShot(nodeId, timeStoryboardShots(data.shots ?? [], data.shotSec), edges, index);
      if (!result) return;
      snapshot(true);
      set({
        nodes: nodes.map(item => item === node ? { ...item, data: { ...item.data, shots: timeStoryboardShots(result.shots, data.shotSec), rev: Number(item.data.rev ?? 0) + 1 } } : item),
        edges: result.edges,
      });
      persist();
    },

    switchBoard: (id) => {
      const { boards, activeId, nodes, edges } = get();
      if (id === activeId || !boards[id]) return;
      // 面板只属于可见画布；收起视图不触碰运行控制，原会话在后台继续。
      useUi.getState().closeMediaEdit();
      useUi.setState({vectorRebuildNodeId:null,layerEditorNodeId:null,planarSheetNodeId:null,sceneEditorNodeId:null,directorOpen:false});
      const stash = { ...boards, [activeId]: { ...boards[activeId], nodes, edges } };
      const next = stash[id];
      switchHistory(id);
      // markInterrupted=false：本会话切走时仍在跑的任务还会继续（updateData 会写回它所属画布），
      // 切回来不能把它误标成「任务中断」
      const { nodes: nextNodes } = sanitizeNodes(next.nodes, false);
      set({ boards: stash, activeId: id, ...repairPlanarLinks(nextNodes, sanitizeEdges(next.edges, nextNodes)) });
      persist();
    },

    renameBoard: (id, name) => {
      const { boards } = get();
      if (!boards[id]) return;
      set({ boards: { ...boards, [id]: { ...boards[id], meta: { ...boards[id].meta, name } } } });
      persist();
    },

    setProjectAssetHidden: (boardId, assetId, hidden) => {
      const { boards, projects, activeId } = get();
      const project = projects[boards[boardId]?.meta.projectId ?? ""];
      if (protectMode || !project || boardId !== activeId) return;
      const excluded = new Set(project.hiddenAssetIds);
      if (hidden) excluded.add(assetId);
      else excluded.delete(assetId);
      set({ projects: { ...projects, [project.id]: { ...project, hiddenAssetIds: [...excluded] } } });
      persist();
    },

    archiveBoard: (id, options) => changeBoardLifecycle(async () => {
      if (!get().loaded) await get().init();
      if (protectMode) throw Error("画布处于保护模式，暂时不能关闭");
      // 未确认不改画布，也不移动记录；所有调用入口共用这道门。
      const summary = await inspectBoardAgentRuns(id);
      if (summary.unfinished && !options?.confirmed) return false;
      const { boards, order, activeId, nodes, edges, archived } = get();
      if (!boards[id]) {
        // 上次可能已保存画布列表，但还没完成任务记录整理，允许原操作重试。
        if (!archived[id]) return false;
        await flushBoards();
        await archiveBoardAgentRuns(id);
        return true;
      }
      // 当前画布内容先落回记录，避免归档到旧快照。
      const stash = { ...boards, [activeId]: { ...boards[activeId], nodes, edges } };
      const rec = { ...stash[id], meta: { ...stash[id].meta, updatedAt: Date.now() } };
      const nextBoards = { ...stash };
      delete nextBoards[id];
      let nextOrder = order.filter((x) => x !== id);
      if (!nextOrder.length) {
        const b = makeBoard("画布 1", rec.meta.projectId);
        nextBoards[b.meta.id] = b;
        nextOrder = [b.meta.id];
      }
      const nextArchived = { ...archived, [id]: rec };
      if (id === activeId) {
        const nid = nextOrder.find(other => nextBoards[other].meta.projectId === rec.meta.projectId) ?? nextOrder[0];
        const nb = nextBoards[nid];
        switchHistory(nid);
        const { nodes: nbNodes } = sanitizeNodes(nb.nodes);
        set({
          boards: nextBoards,
          order: nextOrder,
          activeId: nid,
          archived: nextArchived,
          ...repairPlanarLinks(nbNodes, sanitizeEdges(nb.edges, nbNodes)),
        });
      } else {
        set({ boards: nextBoards, order: nextOrder, archived: nextArchived });
      }
      // 先保存打开/关闭归属，任务整理中断时可据此恢复，不依赖内存状态猜测。
      await flushBoards();
      await archiveBoardAgentRuns(id);
      return true;
    }),

    restoreBoard: (id) => changeBoardLifecycle(async () => {
      if (!get().loaded) await get().init();
      if (protectMode) throw Error("画布处于保护模式，暂时不能恢复");
      const { archived, boards, order } = get();
      const rec = archived[id];
      if (!rec && !boards[id]) return;
      if (rec) {
        const nextArchived = { ...archived };
        delete nextArchived[id];
        set({ boards: { ...boards, [id]: rec }, order: [...order, id], archived: nextArchived });
        get().switchBoard(id);
      }
      await flushBoards();
      // 已打开的画布也可重试，覆盖上次恢复只完成画布保存的中断点。
      await restoreBoardAgentRuns(id);
    }),

    purgeBoard: (id) => changeBoardLifecycle(async () => {
      if (!get().loaded) await get().init();
      if (protectMode) throw Error("画布处于保护模式，暂时不能删除");
      // 只允许清理历史画布；批量确认后已恢复或正在打开的画布必须保留。
      if (id === get().activeId || get().boards[id]) return;
      if (get().archived[id]) {
        boardHistories.delete(id);
        const nextArchived = { ...get().archived };
        delete nextArchived[id];
        set({ archived: nextArchived });
      }
      await flushBoards();
      await archiveBoardAgentRuns(id, true);
    }),
  };
});

// 运行元信息在开始时冻结；切板后仍使用原归属，节点删除立即撤销所有子任务。
configureRunTaskContext((id,kind,details)=>{
  const s=useBoard.getState(),projectId=details.projectId??(id.startsWith('director-job:')?id.split(':')[1]:undefined);
  const records=Object.entries(s.boards).map(([boardId,b])=>({boardId,boardName:b.meta.name,nodes:boardId===s.activeId?s.nodes:b.nodes})).sort((a,b)=>Number(b.boardId===s.activeId)-Number(a.boardId===s.activeId));
  for(const board of records){
    if(details.boardId&&details.boardId!==board.boardId)continue;
    const node=board.nodes.find(n=>details.nodeId?n.id===details.nodeId:id===n.id||id.endsWith(':'+n.id)||id.startsWith(n.id+':')||n.type==='director'&&!!projectId&&(n.data as {projectId?:string}).projectId===projectId);
    if(!node)continue;
    const data=node.data as Record<string,unknown>;
    const editor=/^(vectorRebuild|vector-editor|vector-save|vector-manual|vector-adjust):/.test(id)?'vector':id.startsWith('planar-sheet:')?'quick':node.type==='sceneComposite'?'scene':node.type==='director'?'director':undefined;
    return {nodeId:node.id,boardId:board.boardId,boardName:board.boardName,editView:projectId?useDirector.getState().getById(projectId)?.studioUi?.station:undefined,title:String(data.name||data.label||NODE_LABEL[node.type as NodeKind]||kind),editor};
  }
  // 没有画布节点的项目维护任务仍显示在全局运行窗口，查看回到原任务中心。
  return {scope:'global',title:kind,boardName:'全局任务'};
},task=>{
  if(task.scope==='global')return {};
  const s=useBoard.getState(),node=(task.boardId===s.activeId?s.nodes:s.boards[task.boardId!]?.nodes)?.find(n=>n.id===task.nodeId);
  if(!node)return {cancelled:true};
  const data=node.data as Record<string,unknown>;
  if(task.kind==='场景识别'||task.kind==='单面校准')return {error:data.analysisStatus==='error'?String(data.analysisError||'场景识别失败'):undefined,cancelled:data.analysisStatus==='idle'};
  if(task.kind==='背景智能融合')return {error:data.fusionStatus==='error'?String(data.fusionError||'背景融合失败'):undefined,cancelled:data.fusionStatus==='idle'};
  // 副命令由自己的 try/catch 报告，不能拿节点上一次运行的 error 误判本轮。
  if(!['chat','imageGen','videoGen','comfy','llmText','relight','multiAngle','charCard','ecomImage','storyboard','audioGen','videoDub','videoEnhance','enhanceLocal','vectorize','sceneComposite','智能合成'].includes(task.kind))return {};
  const toastError=useUi.getState().toasts.find(t=>t.runId===task.runId&&t.type==='err')?.msg;
  return {error:data.status==='error'?String(data.error||'任务未完成'):data.status==='idle'?toastError:undefined};
});
useBoard.subscribe(s=>{
  for(const [id,task] of Object.entries(useRunTasks.getState().tasks)){
    if(!task.nodeId||!task.boardId)continue;
    const nodes=task.boardId===s.activeId?s.nodes:s.boards[task.boardId]?.nodes;
    if(!nodes?.some(n=>n.id===task.nodeId))abortNode(id);
  }
});

// 任务加载只依赖已读完的画布清单；读取失败时保持保护模式，不做自动整理。
configureAgentLedgerBoards(async () => {
  await useBoard.getState().init();
  const state = useBoard.getState();
  return { openBoardIds: Object.keys(state.boards), archivedBoardIds: Object.keys(state.archived), protected: protectMode };
});
