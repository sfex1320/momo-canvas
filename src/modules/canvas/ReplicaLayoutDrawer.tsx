/**
 * 懒加载「1:1 还原排版」与「宫格选格一键高清」双模式抽屉面板。
 * - Tab A（replica）：Photoshop / CorelDRAW / Illustrator / 离线智能对象 PSD 交付、
 *   画幅预设、默认 3mm 出血（0/2/3/5mm 快捷切换）+ 5mm 安全线、三色辅助框实时预览、
 *   四路元素路由角标与 1:1 对齐复检评分；
 * - Tab B（grid-upscale）：2×2 / 3×3 / 4×4 交互点选多格、扣除白线容差无损裁切、
 *   「原图超清」vs「更多细节 (0–100%)」+ 2x/4x 一键裁切入组并派生高清节点。
 */
import "./replicaLayout.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  BLEED_PRESETS_MM,
  PAGE_PRESETS,
  computeCanvasPixelBoxes,
  createDefaultPageSpec,
  type BleedAdjustment,
  type LayoutBlueprint,
  type PagePresetId,
  type PreflightWarning,
  type ReplicaAlignmentReport,
  type ReplicaElement,
  type ReplicaElementKind,
  type ReplicaPageSpec,
} from "../../core/layoutReplica/index";
import {
  computeGridCellCropRects,
  detectCommonGridPreset,
  type GridCellCropRect,
} from "../../core/gridSelectUpscale";
import {
  DEFAULT_FIDELITY_UPSCALE_CONFIG,
  formatDetailWeightPercent,
  normalizeDetailWeight,
  resolveUpscaleExecutionPlan,
  type UpscaleSemanticMode,
} from "../../core/upscaleModes";
import { imageDims } from "../../core/imageInfo";
import { loadImg } from "../../core/maskCanvas";
import { nodeMainImage } from "../../core/nodeEdit";
import { assetUrl } from "../../core/services/assetFiles";
import { useAssets } from "../../core/stores/assetStore";
import { useBoard } from "../../core/stores/boardStore";
import { pushError, toast } from "../../core/stores/uiStore";
import { errMsg, isTauri } from "../../core/utils";

/* ==================== 与宿主排版编排器动态调用接口 ==================== */

export type ReplicaTargetId = "photoshop" | "coreldraw" | "illustrator" | "offline-psd";

export interface HostAppsProbeStatus {
  photoshop: boolean;
  coreldraw: boolean;
  illustrator: boolean;
}

export interface ReplicaProgressEvent {
  stage?: string;
  message?: string;
  pct?: number;
}

export interface ReplicaRunInput {
  sourceImage: string;
  title?: string;
  target: ReplicaTargetId;
  presetId: PagePresetId;
  page: ReplicaPageSpec;
  keepOpenInHost?: boolean;
  onProgress?: (stageOrEvent: ReplicaProgressEvent | string, pct?: number) => void;
}

export interface ReplicaRunResult {
  blueprint: LayoutBlueprint;
  adjustments: BleedAdjustment[];
  warnings: PreflightWarning[];
  channelUsed: string;
  target: ReplicaTargetId;
  documentPath?: string;
  psdBytes?: Uint8Array;
  psdVerified?: boolean;
  alignmentReport?: ReplicaAlignmentReport;
  refinementRounds?: number;
  summaryText: string;
}

export type ReplicaDrawerTab = "replica" | "grid-upscale";
export type GridPresetCode = "2x2" | "3x3" | "4x4";

export interface ReplicaLayoutDrawerProps {
  id: string;
  initialTab?: ReplicaDrawerTab;
  onClose: () => void;
  /** 单元测试无 DOM 时直接返回 React 元素树 */
  inlineForTest?: boolean;
}

export const REPLICA_TARGETS: ReadonlyArray<{
  id: ReplicaTargetId;
  label: string;
  desc: string;
  hostKey: keyof HostAppsProbeStatus | null;
}> = [
  {
    id: "photoshop",
    label: "Photoshop (智能对象 PSD)",
    desc: "置入 300DPI 超分智能对象、可编辑活字与 8 条出血安全参考线",
    hostKey: "photoshop",
  },
  {
    id: "coreldraw",
    label: "CorelDRAW (.cdr 矢量优先)",
    desc: "原生几何色块与闭合 SVG 曲线优先，自动配置印刷出血框",
    hostKey: "coreldraw",
  },
  {
    id: "illustrator",
    label: "Illustrator (.ai 矢量优先)",
    desc: "可编辑贝塞尔路径、原生文字对象与高清链接/嵌入位图",
    hostKey: "illustrator",
  },
  {
    id: "offline-psd",
    label: "仅导出离线智能对象 PSD",
    desc: "无需本机安装设计宿主，直接生成通过字节校验的分层智能对象 PSD",
    hostKey: null,
  },
];

/* ==================== 纯逻辑导出函数（供单测与组件共享） ==================== */

/** 创建默认 1:1 还原排版草稿（默认出血 3mm、安全距 5mm、300 DPI） */
export function createInitialReplicaDraftState(presetId: PagePresetId = "a4-portrait"): {
  target: ReplicaTargetId;
  pageSpec: ReplicaPageSpec;
  keepOpenInHost: boolean;
} {
  return {
    target: "photoshop",
    pageSpec: createDefaultPageSpec(presetId),
    keepOpenInHost: true,
  };
}

/** 安全更新页面规格（切换预设时同步标准宽高并保留用户已选出血/安全线/DPI） */
export function applyReplicaPagePatch(
  current: ReplicaPageSpec,
  patch: Partial<ReplicaPageSpec>,
): ReplicaPageSpec {
  const nextPresetId = patch.presetId ?? current.presetId;
  const presetChanged = patch.presetId !== undefined && patch.presetId !== current.presetId;
  const presetMeta = PAGE_PRESETS[nextPresetId] ?? PAGE_PRESETS["a4-portrait"];

  const rawTrimW =
    patch.trimWidthMm ??
    (presetChanged && nextPresetId !== "custom" ? presetMeta.trimWidthMm : current.trimWidthMm);
  const rawTrimH =
    patch.trimHeightMm ??
    (presetChanged && nextPresetId !== "custom" ? presetMeta.trimHeightMm : current.trimHeightMm);

  const trimWidthMm = Math.max(10, Number(rawTrimW) || 210);
  const trimHeightMm = Math.max(10, Number(rawTrimH) || 297);
  const bleedMm = Math.max(0, Math.min(30, Number(patch.bleedMm ?? current.bleedMm)));
  const maxSafe = Math.max(0, Math.min(20, Math.min(trimWidthMm, trimHeightMm) / 2 - 1));
  const safeMm = Math.max(0, Math.min(maxSafe, Number(patch.safeMm ?? current.safeMm)));
  const dpi = Math.max(72, Math.min(1200, Math.round(Number(patch.dpi ?? current.dpi) || 300)));
  const colorMode = patch.colorMode === "CMYK" ? "CMYK" : (patch.colorMode ?? current.colorMode);

  return {
    presetId: nextPresetId,
    label: nextPresetId === "custom" ? "自定义画幅" : presetMeta.label,
    trimWidthMm,
    trimHeightMm,
    bleedMm,
    safeMm,
    dpi,
    colorMode,
  };
}

export interface GuideBoxPct {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ReplicaGuideOverlayGeometry {
  totalWidthMm: number;
  totalHeightMm: number;
  bleedRectPct: GuideBoxPct;
  trimRectPct: GuideBoxPct;
  safeRectPct: GuideBoxPct;
  bleedLabel: string;
  trimLabel: string;
  safeLabel: string;
}

/** 计算三色印刷辅助框在含出血预览画布上的精确百分比几何与中文标注 */
export function computeReplicaGuideOverlayGeometry(
  page: ReplicaPageSpec,
): ReplicaGuideOverlayGeometry {
  const totalWidthMm = Math.max(1, page.trimWidthMm + 2 * page.bleedMm);
  const totalHeightMm = Math.max(1, page.trimHeightMm + 2 * page.bleedMm);

  const trimLeftPct = (page.bleedMm / totalWidthMm) * 100;
  const trimTopPct = (page.bleedMm / totalHeightMm) * 100;
  const trimWidthPct = (page.trimWidthMm / totalWidthMm) * 100;
  const trimHeightPct = (page.trimHeightMm / totalHeightMm) * 100;

  const effSafeX = Math.min(page.safeMm, page.trimWidthMm / 2);
  const effSafeY = Math.min(page.safeMm, page.trimHeightMm / 2);
  const safeLeftPct = ((page.bleedMm + effSafeX) / totalWidthMm) * 100;
  const safeTopPct = ((page.bleedMm + effSafeY) / totalHeightMm) * 100;
  const safeWidthPct = (Math.max(0, page.trimWidthMm - 2 * effSafeX) / totalWidthMm) * 100;
  const safeHeightPct = (Math.max(0, page.trimHeightMm - 2 * effSafeY) / totalHeightMm) * 100;

  const fmtMm = (v: number) => (Number.isInteger(v) ? String(v) : Number(v.toFixed(2)).toString());

  return {
    totalWidthMm,
    totalHeightMm,
    bleedRectPct: { left: 0, top: 0, width: 100, height: 100 },
    trimRectPct: {
      left: trimLeftPct,
      top: trimTopPct,
      width: trimWidthPct,
      height: trimHeightPct,
    },
    safeRectPct: {
      left: safeLeftPct,
      top: safeTopPct,
      width: safeWidthPct,
      height: safeHeightPct,
    },
    bleedLabel: page.bleedMm > 0 ? `出血 -${fmtMm(page.bleedMm)}mm` : "出血 0mm",
    trimLabel: `Trim ${fmtMm(page.trimWidthMm)}×${fmtMm(page.trimHeightMm)}mm`,
    safeLabel: `安全线 +${fmtMm(page.safeMm)}mm`,
  };
}

/** 将四路元素路由类型映射为直观中文角标 */
export function formatReplicaRouteBadge(kind: ReplicaElementKind): string {
  switch (kind) {
    case "parametric-vector":
      return "原生矢量";
    case "svg-vector":
      return "SVG 曲线";
    case "smart-bitmap":
      return "超分智能对象";
    case "editable-text":
      return "可编辑活字";
  }
}

/** 格式化 1:1 复检对齐评分（兼容 0..1 比例与 0..100 百分制） */
export function formatAlignmentScoreLabel(score: number): string {
  if (!Number.isFinite(score)) return "—";
  const pct = score <= 1 ? score * 100 : score;
  return `${Math.max(0, Math.min(100, pct)).toFixed(1)} 分`;
}

/** 切换宫格单个格子的选中状态（保留用户点击顺序） */
export function toggleGridCellSelection(
  selected: readonly number[],
  cellIndex: number,
  totalCells: number,
): number[] {
  if (!Number.isInteger(cellIndex) || cellIndex < 0 || cellIndex >= totalCells) {
    return [...selected];
  }
  const clean = selected.filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < totalCells);
  const existingPos = clean.indexOf(cellIndex);
  if (existingPos >= 0) {
    return [...clean.slice(0, existingPos), ...clean.slice(existingPos + 1)];
  }
  return [...clean, cellIndex];
}

/** 根据宫格预设规划选中格子的像素裁剪边界 */
export function planSelectedGridCellCrops(
  imageW: number,
  imageH: number,
  preset: GridPresetCode,
  selectedIndices: number[],
  trimGutterPx = 2,
): GridCellCropRect[] {
  const { rows, cols } = detectCommonGridPreset(preset);
  return computeGridCellCropRects(imageW, imageH, rows, cols, selectedIndices, trimGutterPx);
}

/** 触发离线 PSD 二进制文件浏览器下载 */
function triggerOfflinePsdBlobDownload(psdBytes: Uint8Array, baseTitle: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const safeName = (baseTitle || "momo-layout").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 60);
  const copy = new Uint8Array(psdBytes.byteLength);
  copy.set(psdBytes);
  const blob = new Blob([copy], { type: "image/vnd.adobe.photoshop" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${safeName}-1to1.psd`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/* ==================== 主抽屉组件实现 ==================== */

export default function ReplicaLayoutDrawer({
  id,
  initialTab = "replica",
  onClose,
  inlineForTest = false,
}: ReplicaLayoutDrawerProps) {
  const [activeTab, setActiveTab] = useState<ReplicaDrawerTab>(initialTab);
  const sourceNode = useBoard((s) => s.nodes.find((n) => n.id === id));
  const rawSourceSrc = useBoard((s) => nodeMainImage(s.nodes.find((n) => n.id === id), s.nodes, s.edges));
  const sourceUrl = rawSourceSrc
    ? /^(asset:|blob:|https?:|data:)/i.test(rawSourceSrc)
      ? rawSourceSrc
      : assetUrl(rawSourceSrc)
    : "";
  const baseTitle = useMemo(() => {
    const d = sourceNode?.data as Record<string, unknown> | undefined;
    return String(d?.name || d?.title || d?.prompt || "参考版式").slice(0, 48);
  }, [sourceNode]);

  const [sourceDims, setSourceDims] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    if (!rawSourceSrc) return;
    let alive = true;
    void imageDims(rawSourceSrc)
      .then((d) => {
        if (alive && d) setSourceDims(d);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [rawSourceSrc]);

  /* ---------- Tab A: 1:1 还原排版状态 ---------- */
  const initialDraft = useMemo(() => createInitialReplicaDraftState("a4-portrait"), []);
  const [target, setTarget] = useState<ReplicaTargetId>(initialDraft.target);
  const [pageSpec, setPageSpec] = useState<ReplicaPageSpec>(initialDraft.pageSpec);
  const [keepOpenInHost, setKeepOpenInHost] = useState<boolean>(initialDraft.keepOpenInHost);
  const [hostStatus, setHostStatus] = useState<HostAppsProbeStatus | null>(null);
  const [probingHosts, setProbingHosts] = useState<boolean>(false);
  const [runningReplica, setRunningReplica] = useState<boolean>(false);
  const [progressMsg, setProgressMsg] = useState<string>("");
  const [replicaError, setReplicaError] = useState<string>("");
  const [outcome, setOutcome] = useState<ReplicaRunResult | null>(null);
  const [hoverElemId, setHoverElemId] = useState<string | null>(null);

  // 打开抽屉时动态探测本机宿主可用状态
  useEffect(() => {
    let alive = true;
    setProbingHosts(true);
    void (async () => {
      try {
        const { detectHostLayoutApps } = await import("../../platform/hostLayout");
        const detected = await detectHostLayoutApps();
        if (alive && detected) {
          setHostStatus({
            photoshop: Boolean(detected.photoshop),
            coreldraw: Boolean(detected.coreldraw),
            illustrator: Boolean(detected.illustrator),
          });
        }
      } catch {
        if (alive) setHostStatus({ photoshop: false, coreldraw: false, illustrator: false });
      } finally {
        if (alive) setProbingHosts(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const guideGeom = useMemo(() => computeReplicaGuideOverlayGeometry(pageSpec), [pageSpec]);
  const pixelBoxes = useMemo(() => computeCanvasPixelBoxes(pageSpec), [pageSpec]);

  async function handleRunReplica() {
    if (!rawSourceSrc || runningReplica) return;
    setRunningReplica(true);
    setReplicaError("");
    setProgressMsg("正在解析版式结构与印前出血约束…");
    try {
      const { runOneToOneLayoutReplica } = await import("../../core/hostLayout/orchestrator");
      const res = (await runOneToOneLayoutReplica({
        sourceImage: rawSourceSrc,
        title: baseTitle,
        target,
        presetId: pageSpec.presetId,
        page: pageSpec,
        keepOpenInHost,
        onProgress: (prog: ReplicaProgressEvent | string, pct?: number) => {
          if (typeof prog === "string") {
            setProgressMsg(pct !== undefined && Number.isFinite(pct) ? `${prog} (${Math.round(pct)}%)` : prog);
          } else if (prog?.message) {
            const p = prog.pct ?? pct;
            setProgressMsg(p !== undefined ? `${prog.message} (${Math.round(p)}%)` : prog.message);
          } else if (prog?.stage) {
            setProgressMsg(`正在执行：${prog.stage}`);
          }
        },
      } as Parameters<typeof runOneToOneLayoutReplica>[0])) as unknown as ReplicaRunResult;
      setOutcome(res);
      setProgressMsg(res.summaryText || "1:1 还原排版已完成");

      if (res.psdBytes && res.psdBytes.byteLength > 0 && !res.documentPath) {
        triggerOfflinePsdBlobDownload(res.psdBytes, baseTitle);
        toast(
          `已导出离线智能对象 PSD 并触发浏览器下载${res.psdVerified ? "（已通过图层结构校验）" : ""}`,
          "ok",
        );
      } else {
        toast(res.summaryText || "1:1 还原排版交付完成", "ok");
      }
    } catch (err) {
      const msg = errMsg(err);
      setReplicaError(msg);
      pushError("1:1 还原排版", msg);
    } finally {
      setRunningReplica(false);
    }
  }

  /* ---------- Tab B: 宫格选格高清状态 ---------- */
  const [gridPreset, setGridPreset] = useState<GridPresetCode>("3x3");
  const gridMeta = useMemo(() => detectCommonGridPreset(gridPreset), [gridPreset]);
  const totalGridCells = gridMeta.rows * gridMeta.cols;
  const [selectedCells, setSelectedCells] = useState<number[]>([0]);
  const [trimGutterPx, setTrimGutterPx] = useState<number>(2);
  const [upscaleMode, setUpscaleMode] = useState<UpscaleSemanticMode>(
    DEFAULT_FIDELITY_UPSCALE_CONFIG.mode,
  );
  const [upscaleScale, setUpscaleScale] = useState<2 | 4>(4);
  const [detailPct, setDetailPct] = useState<number>(50);
  const [croppingGrid, setCroppingGrid] = useState<boolean>(false);
  const [gridError, setGridError] = useState<string>("");

  const upscalePlan = useMemo(
    () =>
      resolveUpscaleExecutionPlan(
        {
          mode: upscaleMode,
          scale: upscaleScale,
          detailWeight: normalizeDetailWeight(detailPct),
        },
        {
          hasLocalSr: isTauri,
          hasVosr: false,
          hasModelRedraw: true,
        },
      ),
    [upscaleMode, upscaleScale, detailPct],
  );

  function switchGridPreset(nextPreset: GridPresetCode) {
    const nextMeta = detectCommonGridPreset(nextPreset);
    const maxCells = nextMeta.rows * nextMeta.cols;
    setGridPreset(nextPreset);
    setSelectedCells((prev) => {
      const filtered = prev.filter((idx) => idx < maxCells);
      return filtered.length > 0 ? filtered : [0];
    });
  }

  async function handleCropAndUpscaleSelected() {
    if (!rawSourceSrc || selectedCells.length === 0 || croppingGrid) return;
    setCroppingGrid(true);
    setGridError("");
    try {
      const boardBefore = useBoard.getState();
      const boardId = boardBefore.activeId;
      const originNode = boardBefore.nodes.find((n) => n.id === id);
      if (!originNode) throw new Error("未找到源图片节点");

      const img = await loadImg(rawSourceSrc);
      const W = img.naturalWidth;
      const H = img.naturalHeight;
      const rects = computeGridCellCropRects(
        W,
        H,
        gridMeta.rows,
        gridMeta.cols,
        selectedCells,
        trimGutterPx,
      );

      // 在本地 Canvas 1:1 精确无损裁出所选宫格
      const croppedItems: Array<{ rect: GridCellCropRect; dataUrl: string }> = [];
      for (const rect of rects) {
        const canvas = document.createElement("canvas");
        canvas.width = rect.width;
        canvas.height = rect.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("无法创建本地无损裁切画布");
        ctx.drawImage(
          img,
          rect.x,
          rect.y,
          rect.width,
          rect.height,
          0,
          0,
          rect.width,
          rect.height,
        );
        croppedItems.push({ rect, dataUrl: canvas.toDataURL("image/png") });
      }

      // 计算原图右侧放置起点
      const parentNode = originNode.parentId
        ? boardBefore.nodes.find((n) => n.id === originNode.parentId)
        : undefined;
      const absX = originNode.position.x + (parentNode?.position.x ?? 0);
      const absY = originNode.position.y + (parentNode?.position.y ?? 0);
      const startX = absX + (originNode.measured?.width ?? 340) + 140;
      const startY = absY;

      const groupCols = Math.min(gridMeta.cols, croppedItems.length);
      const tileW = 260;
      const tileGap = 16;
      const firstAspect = croppedItems[0].rect.height / Math.max(1, croppedItems[0].rect.width);
      const tileH = Math.max(140, Math.round(tileW * firstAspect));

      const s = useBoard.getState();
      const cellNodeIds: string[] = [];
      for (let i = 0; i < croppedItems.length; i++) {
        const colIdx = i % groupCols;
        const rowIdx = Math.floor(i / groupCols);
        const item = croppedItems[i];
        const cellX = startX + colIdx * (tileW + tileGap);
        const cellY = startY + rowIdx * (tileH + tileGap);
        const cellNodeId = s.addNode(
          "image",
          { x: cellX, y: cellY },
          {
            src: item.dataUrl,
            name: `${baseTitle} · 格#${item.rect.cellIndex + 1} (${item.rect.width}×${item.rect.height})`,
            status: "done",
            storyTile: croppedItems.length >= 2,
            tileSize: { w: tileW, h: tileH },
          },
        );
        s.connectNodes(id, cellNodeId, "in", "out");
        cellNodeIds.push(cellNodeId);
      }

      // 多于 1 格时自动包入右侧切片/分镜组
      let groupRightX = startX + groupCols * (tileW + tileGap);
      if (cellNodeIds.length >= 2) {
        const bs = useBoard.getState();
        bs.onNodesChange([
          ...bs.nodes.map((n) => ({ type: "select" as const, id: n.id, selected: false })),
          ...cellNodeIds.map((nid) => ({ type: "select" as const, id: nid, selected: true })),
        ]);
        useBoard.getState().groupSelected();
        const sAfterGroup = useBoard.getState();
        const gid = sAfterGroup.nodes.find((n) => n.id === cellNodeIds[0])?.parentId;
        if (gid) {
          const totalRows = Math.ceil(croppedItems.length / groupCols);
          const gw = groupCols * tileW + (groupCols - 1) * tileGap;
          const gh = totalRows * tileH + (totalRows - 1) * tileGap;
          const posMap: Record<string, { x: number; y: number }> = {};
          cellNodeIds.forEach((nid, i) => {
            const c = i % groupCols;
            const r = Math.floor(i / groupCols);
            posMap[nid] = { x: 24 + c * (tileW + tileGap), y: 56 + r * (tileH + tileGap) };
          });
          sAfterGroup.placeGroupMembers(gid, posMap, { w: gw + 48, h: gh + 80 }, false);
          sAfterGroup.onNodesChange([
            { type: "position", id: gid, position: { x: startX - 24, y: startY - 56 }, dragging: false },
          ]);
          sAfterGroup.updateData(gid, {
            layerGroup: true,
            frameless: true,
            title: `选格切片 · ${baseTitle}`,
            storyOrder: cellNodeIds,
            storyCols: groupCols,
            showOrder: true,
          });
          groupRightX = startX - 24 + gw + 48;
        }
      }

      // 为每个选中的切片派生高清超分节点并自动连线
      const enhanceX = groupRightX + 120;
      const sEnhance = useBoard.getState();
      croppedItems.forEach((item, idx) => {
        const targetLongEdge = Math.min(
          15360,
          Math.max(item.rect.width, item.rect.height) * upscaleScale,
        );
        const enhId = sEnhance.addNode(
          "enhanceLocal",
          { x: enhanceX, y: startY + idx * 210 },
          {
            status: "idle",
            engine: upscalePlan.engine,
            preset: upscaleMode === "more-detail" ? "professional" : "balanced",
            target: { longEdge: targetLongEdge },
            detailStrength:
              upscaleMode === "more-detail"
                ? Math.round(normalizeDetailWeight(detailPct) * 100)
                : 0,
            skinTexture: upscalePlan.skinDetailPreset,
          },
        );
        sEnhance.connectNodes(cellNodeIds[idx], enhId, "in", "out");
      });

      // 后台收录无损切片进资产库（失败不回滚成品）
      const assetGroupId = `grid-upscale:${boardId}:${id}:${Date.now()}`;
      void Promise.allSettled(
        croppedItems.map((item, idx) =>
          useAssets.getState().collect({
            src: item.dataUrl,
            kind: "image",
            nodeId: cellNodeIds[idx],
            boardId,
            model: "宫格无损选格",
            prompt: `${baseTitle} · 格#${item.rect.cellIndex + 1}`,
            deduplicate: true,
            group:
              croppedItems.length > 1
                ? {
                    groupId: assetGroupId,
                    groupLabel: `${baseTitle} · 选格切片`,
                    groupKind: "generation",
                    groupSlot: `cell-${item.rect.cellIndex + 1}`,
                    groupCover: idx === 0,
                  }
                : undefined,
          }),
        ),
      );

      toast(
        `已无损裁出 ${croppedItems.length} 格并创建「${upscalePlan.summaryLabel}」增强节点`,
        "ok",
      );
      onClose();
    } catch (err) {
      const msg = errMsg(err);
      setGridError(msg);
      pushError("宫格选格高清", msg);
    } finally {
      setCroppingGrid(false);
    }
  }

  const drawerRef = useRef<HTMLDivElement>(null);

  const content = (
    <div
      className="rld-backdrop nodrag nopan nowheel"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget && !runningReplica && !croppingGrid) onClose();
      }}
    >
      <div
        className="rld-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={activeTab === "replica" ? "1:1 还原排版" : "宫格选格高清"}
        ref={drawerRef}
      >
        <header className="rld-header">
          <div className="rld-tabs" role="tablist" aria-label="版式与选格模式切换">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "replica"}
              className={`rld-tab ${activeTab === "replica" ? "on" : ""}`}
              onClick={() => setActiveTab("replica")}
            >
              1:1 还原排版
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "grid-upscale"}
              className={`rld-tab ${activeTab === "grid-upscale" ? "on" : ""}`}
              onClick={() => setActiveTab("grid-upscale")}
            >
              宫格选格高清
            </button>
          </div>
          <button type="button" className="rld-close-btn" onClick={onClose} aria-label="关闭面板">
            关闭
          </button>
        </header>

        {activeTab === "replica" ? (
          <>
            <div className="rld-body">
              {/* 左侧：三色辅助框实时预览画布 */}
              <div className="rld-preview-pane">
                <div className="rld-sec-head">
                  <span>印刷出血与安全框实时预览</span>
                  <span>
                    含出血 {pixelBoxes.totalWidthPx}×{pixelBoxes.totalHeightPx}px @ {pageSpec.dpi}DPI
                  </span>
                </div>

                <div className="rld-stage-box">
                  <div
                    className="rld-guide-canvas"
                    style={{
                      aspectRatio: `${guideGeom.totalWidthMm} / ${guideGeom.totalHeightMm}`,
                      width:
                        guideGeom.totalWidthMm >= guideGeom.totalHeightMm ? "100%" : "auto",
                      height:
                        guideGeom.totalWidthMm < guideGeom.totalHeightMm ? "100%" : "auto",
                    }}
                  >
                    {sourceUrl ? (
                      <img
                        className="rld-guide-img"
                        src={sourceUrl}
                        alt={baseTitle}
                        draggable={false}
                      />
                    ) : null}

                    {/* 1. 外层红色虚线框：出血框 (-bleedMm) */}
                    <div className="rld-box-bleed" data-guide="bleed">
                      <span className="rld-guide-tag bleed">{guideGeom.bleedLabel}</span>
                    </div>

                    {/* 2. 中层实线框：成品裁切框 Trim */}
                    <div
                      className="rld-box-trim"
                      data-guide="trim"
                      style={{
                        left: `${guideGeom.trimRectPct.left}%`,
                        top: `${guideGeom.trimRectPct.top}%`,
                        width: `${guideGeom.trimRectPct.width}%`,
                        height: `${guideGeom.trimRectPct.height}%`,
                      }}
                    >
                      <span className="rld-guide-tag trim">{guideGeom.trimLabel}</span>
                    </div>

                    {/* 3. 内层蓝色虚线框：安全框 (+safeMm) */}
                    <div
                      className="rld-box-safe"
                      data-guide="safe"
                      style={{
                        left: `${guideGeom.safeRectPct.left}%`,
                        top: `${guideGeom.safeRectPct.top}%`,
                        width: `${guideGeom.safeRectPct.width}%`,
                        height: `${guideGeom.safeRectPct.height}%`,
                      }}
                    >
                      <span className="rld-guide-tag safe">{guideGeom.safeLabel}</span>
                    </div>

                    {/* 若已生成蓝图元素，按物理坐标叠加元素线框 */}
                    {outcome?.blueprint?.elements?.map((el: ReplicaElement) => {
                      const leftPct =
                        ((el.boxMm.xMm + pageSpec.bleedMm) / guideGeom.totalWidthMm) * 100;
                      const topPct =
                        ((el.boxMm.yMm + pageSpec.bleedMm) / guideGeom.totalHeightMm) * 100;
                      const wPct = (el.boxMm.widthMm / guideGeom.totalWidthMm) * 100;
                      const hPct = (el.boxMm.heightMm / guideGeom.totalHeightMm) * 100;
                      return (
                        <div
                          key={el.id}
                          className={`rld-elem-overlay ${hoverElemId === el.id ? "active" : ""}`}
                          style={{
                            left: `${leftPct}%`,
                            top: `${topPct}%`,
                            width: `${wPct}%`,
                            height: `${hPct}%`,
                          }}
                          title={`${el.name} (${formatReplicaRouteBadge(el.kind)})`}
                        />
                      );
                    })}
                  </div>
                </div>

                <div className="rld-legend-row">
                  <div className="rld-legend-items">
                    <span className="rld-legend-dot bleed">
                      <i /> {guideGeom.bleedLabel}
                    </span>
                    <span className="rld-legend-dot trim">
                      <i /> {guideGeom.trimLabel}
                    </span>
                    <span className="rld-legend-dot safe">
                      <i /> {guideGeom.safeLabel}
                    </span>
                  </div>
                  {sourceDims ? (
                    <span>
                      源图 {sourceDims.w}×{sourceDims.h}px
                    </span>
                  ) : null}
                </div>
              </div>

              {/* 右侧：宿主选择、画幅出血规格与复检报告 */}
              <div className="rld-config-pane">
                <section className="rld-section">
                  <div className="rld-sec-head">
                    <span>目标交付软件</span>
                    <span>{probingHosts ? "正在检测本机设计软件…" : "自动识别双通道交付"}</span>
                  </div>
                  <div className="rld-target-list" role="radiogroup" aria-label="目标交付选择">
                    {REPLICA_TARGETS.map((item) => {
                      const isPicked = target === item.id;
                      const hostInstalled =
                        item.hostKey && hostStatus ? Boolean(hostStatus[item.hostKey]) : false;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="radio"
                          aria-checked={isPicked}
                          className={`rld-target-card ${isPicked ? "on" : ""}`}
                          onClick={() => setTarget(item.id)}
                        >
                          <span className="rld-target-main">
                            <strong>{item.label}</strong>
                            <small>{item.desc}</small>
                          </span>
                          {item.hostKey === null ? (
                            <span className="rld-host-badge neutral">免宿主直出</span>
                          ) : probingHosts && !hostStatus ? (
                            <span className="rld-host-badge neutral">检测中…</span>
                          ) : hostInstalled ? (
                            <span className="rld-host-badge ready">已就绪</span>
                          ) : (
                            <span className="rld-host-badge fallback">
                              未检测到将导出增强 PSD
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="rld-section">
                  <div className="rld-sec-head">
                    <span>成品画幅预设</span>
                    <span>
                      成品 {pixelBoxes.trimWidthPx}×{pixelBoxes.trimHeightPx}px
                    </span>
                  </div>
                  <div className="rld-field-grid">
                    <label className="rld-field" style={{ gridColumn: "1 / -1" }}>
                      <span>标准画幅</span>
                      <select
                        aria-label="画幅预设"
                        value={pageSpec.presetId}
                        onChange={(e) =>
                          setPageSpec((prev) =>
                            applyReplicaPagePatch(prev, {
                              presetId: e.target.value as PagePresetId,
                            }),
                          )
                        }
                      >
                        {(Object.keys(PAGE_PRESETS) as PagePresetId[]).map((pid) => (
                          <option key={pid} value={pid}>
                            {PAGE_PRESETS[pid].label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="rld-field">
                      <span>成品宽 (mm)</span>
                      <input
                        type="number"
                        min={10}
                        max={5000}
                        step={1}
                        value={pageSpec.trimWidthMm}
                        onChange={(e) =>
                          setPageSpec((prev) =>
                            applyReplicaPagePatch(prev, {
                              presetId: "custom",
                              trimWidthMm: Number(e.target.value),
                            }),
                          )
                        }
                      />
                    </label>
                    <label className="rld-field">
                      <span>成品高 (mm)</span>
                      <input
                        type="number"
                        min={10}
                        max={5000}
                        step={1}
                        value={pageSpec.trimHeightMm}
                        onChange={(e) =>
                          setPageSpec((prev) =>
                            applyReplicaPagePatch(prev, {
                              presetId: "custom",
                              trimHeightMm: Number(e.target.value),
                            }),
                          )
                        }
                      />
                    </label>
                  </div>
                </section>

                <section className="rld-section">
                  <div className="rld-sec-head">
                    <span>印刷出血与安全边距</span>
                    <span>默认 3mm 出血 · 5mm 安全区 · {pageSpec.dpi} DPI</span>
                  </div>
                  <div className="rld-pills" role="group" aria-label="出血外扩快捷档位">
                    {BLEED_PRESETS_MM.map((bMm) => (
                      <button
                        key={bMm}
                        type="button"
                        className={`rld-pill ${pageSpec.bleedMm === bMm ? "on" : ""}`}
                        onClick={() =>
                          setPageSpec((prev) => applyReplicaPagePatch(prev, { bleedMm: bMm }))
                        }
                      >
                        {bMm}mm
                      </button>
                    ))}
                  </div>

                  <div className="rld-field-grid">
                    <label className="rld-field">
                      <span>安全边距 (0–20mm)</span>
                      <input
                        type="number"
                        aria-label="安全边距毫米"
                        min={0}
                        max={20}
                        step={1}
                        value={pageSpec.safeMm}
                        onChange={(e) =>
                          setPageSpec((prev) =>
                            applyReplicaPagePatch(prev, { safeMm: Number(e.target.value) }),
                          )
                        }
                      />
                    </label>
                    <label className="rld-field">
                      <span>输出分辨率 (DPI)</span>
                      <select
                        aria-label="输出分辨率 DPI"
                        value={pageSpec.dpi}
                        onChange={(e) =>
                          setPageSpec((prev) =>
                            applyReplicaPagePatch(prev, { dpi: Number(e.target.value) }),
                          )
                        }
                      >
                        <option value={72}>72 DPI（屏幕预览）</option>
                        <option value={150}>150 DPI（大幅喷绘）</option>
                        <option value={300}>300 DPI（标准商业印刷）</option>
                        <option value={600}>600 DPI（精细画册）</option>
                      </select>
                    </label>
                  </div>

                  {target !== "offline-psd" && (
                    <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
                      <input
                        type="checkbox"
                        checked={keepOpenInHost}
                        onChange={(e) => setKeepOpenInHost(e.target.checked)}
                      />
                      <span>交付完成后在宿主软件中保持文档打开</span>
                    </label>
                  )}
                </section>

                {/* 执行后展示元素四路路由清单、出血修正记录与 1:1 复检评分 */}
                {outcome ? (
                  <section className="rld-report-card" aria-label="排版交付与复检报告">
                    <div className="rld-score-bar">
                      <strong>
                        元素清单（{outcome.blueprint.elements.length} 项 · 通道 {outcome.channelUsed}
                        {outcome.refinementRounds ? ` · 微调 ${outcome.refinementRounds} 轮` : ""}）
                      </strong>
                      {outcome.alignmentReport ? (
                        <span className="rld-score-pill">
                          1:1 复检 {formatAlignmentScoreLabel(outcome.alignmentReport.similarityScore)}
                        </span>
                      ) : null}
                    </div>

                    <div className="rld-elem-list">
                      {outcome.blueprint.elements.map((el) => (
                        <div
                          key={el.id}
                          className="rld-elem-row"
                          onPointerEnter={() => setHoverElemId(el.id)}
                          onPointerLeave={() => setHoverElemId(null)}
                        >
                          <span>
                            {el.name}{" "}
                            <small style={{ color: "var(--text-3)" }}>
                              ({Math.round(el.boxMm.widthMm)}×{Math.round(el.boxMm.heightMm)}mm)
                            </small>
                          </span>
                          <span className={`rld-route-badge ${el.kind}`}>
                            {formatReplicaRouteBadge(el.kind)}
                          </span>
                        </div>
                      ))}
                    </div>

                    {outcome.adjustments.length > 0 ? (
                      <div style={{ fontSize: 12, color: "var(--text-2)" }}>
                        <strong>印前自动修正（{outcome.adjustments.length} 处）：</strong>
                        <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                          {outcome.adjustments.map((adj, idx) => (
                            <li key={`${adj.elementId}-${idx}`}>
                              {adj.elementName}：
                              {adj.reason === "extend-to-bleed"
                                ? `贴边外扩至 -${pageSpec.bleedMm}mm 出血线`
                                : `贴边内推至 +${pageSpec.safeMm}mm 安全区`}{" "}
                              ({adj.edges.join("/")})
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {outcome.warnings.length > 0 ? (
                      <div style={{ fontSize: 12, color: "var(--warn)" }}>
                        {outcome.warnings.map((w, idx) => (
                          <div key={`${w.code}-${idx}`}>⚠ {w.message}</div>
                        ))}
                      </div>
                    ) : null}

                    {outcome.psdBytes && outcome.psdBytes.byteLength > 0 ? (
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <button
                          type="button"
                          className="rld-secondary-btn"
                          onClick={() =>
                            triggerOfflinePsdBlobDownload(outcome.psdBytes!, baseTitle)
                          }
                        >
                          下载智能对象 .psd ({Math.round(outcome.psdBytes.byteLength / 1024)} KB)
                        </button>
                      </div>
                    ) : null}
                  </section>
                ) : null}
              </div>
            </div>

            <footer className="rld-footer">
              <span className={`rld-status-text ${replicaError ? "err" : ""}`} role="status">
                {replicaError ||
                  progressMsg ||
                  "矢量优先 + 低于 300DPI 位图自动 4× 超分 + 自动出血参考线"}
              </span>
              <button
                type="button"
                className="rld-primary-btn"
                disabled={!rawSourceSrc || runningReplica}
                onClick={() => void handleRunReplica()}
              >
                {runningReplica ? "正在 1:1 还原排版…" : "开始 1:1 还原排版"}
              </button>
            </footer>
          </>
        ) : (
          /* ==================== Tab B: 宫格选格高清 ==================== */
          <>
            <div className="rld-body">
              {/* 左侧：原图叠加可点击 rows × cols 交互网格 */}
              <div className="rld-preview-pane">
                <div className="rld-sec-head">
                  <span>点击图片格子多选（按点击顺序入组）</span>
                  <span>
                    已选 {selectedCells.length} / {totalGridCells} 格
                  </span>
                </div>

                <div className="rld-stage-box">
                  <div className="rld-grid-wrap">
                    {sourceUrl ? (
                      <img src={sourceUrl} alt={baseTitle} draggable={false} />
                    ) : (
                      <div style={{ width: 320, height: 320 }} />
                    )}
                    <div
                      className="rld-grid-overlay"
                      style={{
                        gridTemplateColumns: `repeat(${gridMeta.cols}, 1fr)`,
                        gridTemplateRows: `repeat(${gridMeta.rows}, 1fr)`,
                      }}
                    >
                      {Array.from({ length: totalGridCells }, (_, cellIdx) => {
                        const orderPos = selectedCells.indexOf(cellIdx);
                        const isPicked = orderPos >= 0;
                        const r = Math.floor(cellIdx / gridMeta.cols) + 1;
                        const c = (cellIdx % gridMeta.cols) + 1;
                        return (
                          <button
                            key={cellIdx}
                            type="button"
                            className={`rld-grid-cell ${isPicked ? "picked" : ""}`}
                            aria-pressed={isPicked}
                            aria-label={`第 ${r} 行第 ${c} 列宫格`}
                            onClick={() =>
                              setSelectedCells((prev) =>
                                toggleGridCellSelection(prev, cellIdx, totalGridCells),
                              )
                            }
                          >
                            {isPicked ? (
                              <span className="rld-grid-badge">#{orderPos + 1}</span>
                            ) : null}
                            <span className="rld-grid-coord">
                              R{r}C{c}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="rld-legend-row">
                  <div className="rld-pills">
                    <button
                      type="button"
                      className="rld-secondary-btn"
                      onClick={() =>
                        setSelectedCells(Array.from({ length: totalGridCells }, (_, i) => i))
                      }
                    >
                      全选 ({totalGridCells})
                    </button>
                    <button
                      type="button"
                      className="rld-secondary-btn"
                      onClick={() => setSelectedCells([])}
                    >
                      清空
                    </button>
                  </div>
                  <span>自动扣除内部白线容差 {trimGutterPx}px</span>
                </div>
              </div>

              {/* 右侧：宫格规格、白线容差与超分双档位配置 */}
              <div className="rld-config-pane">
                <section className="rld-section">
                  <div className="rld-sec-head">
                    <span>宫格布局规格</span>
                    <span>支持四宫格 / 九宫格 / 十六宫格</span>
                  </div>
                  <div className="rld-pills" role="group" aria-label="宫格规格">
                    {(
                      [
                        ["2x2", "2×2 四宫格"],
                        ["3x3", "3×3 九宫格"],
                        ["4x4", "4×4 十六宫格"],
                      ] as const
                    ).map(([code, lab]) => (
                      <button
                        key={code}
                        type="button"
                        className={`rld-pill ${gridPreset === code ? "on" : ""}`}
                        onClick={() => switchGridPreset(code)}
                      >
                        {lab}
                      </button>
                    ))}
                  </div>
                </section>

                <section className="rld-section">
                  <div className="rld-sec-head">
                    <span>分割白线内缩容差</span>
                    <span>仅在相邻格线处扣除，外缘不裁损</span>
                  </div>
                  <label className="rld-slider-row">
                    <span>容差</span>
                    <input
                      type="range"
                      min={0}
                      max={16}
                      step={1}
                      value={trimGutterPx}
                      onChange={(e) => setTrimGutterPx(Number(e.target.value))}
                    />
                    <strong>{trimGutterPx}px</strong>
                  </label>
                </section>

                <section className="rld-section">
                  <div className="rld-sec-head">
                    <span>超分语义模式</span>
                    <span>{upscalePlan.summaryLabel}</span>
                  </div>
                  <div className="rld-pills" role="group" aria-label="超分语义档位">
                    <button
                      type="button"
                      className={`rld-pill ${upscaleMode === "fidelity-hd" ? "on" : ""}`}
                      onClick={() => setUpscaleMode("fidelity-hd")}
                    >
                      原图超清（保真）
                    </button>
                    <button
                      type="button"
                      className={`rld-pill ${upscaleMode === "more-detail" ? "on" : ""}`}
                      onClick={() => setUpscaleMode("more-detail")}
                    >
                      更多细节
                    </button>
                  </div>

                  {upscaleMode === "more-detail" ? (
                    <label className="rld-slider-row">
                      <span>细节增强</span>
                      <input
                        type="range"
                        aria-label="细节增强百分比"
                        min={0}
                        max={100}
                        step={5}
                        value={detailPct}
                        onChange={(e) => setDetailPct(Number(e.target.value))}
                      />
                      <strong>{formatDetailWeightPercent(detailPct)}</strong>
                    </label>
                  ) : null}

                  <div className="rld-sec-head" style={{ marginTop: 6 }}>
                    <span>目标放大倍率</span>
                  </div>
                  <div className="rld-pills" role="group" aria-label="超分倍率">
                    {([2, 4] as const).map((sc) => (
                      <button
                        key={sc}
                        type="button"
                        className={`rld-pill ${upscaleScale === sc ? "on" : ""}`}
                        onClick={() => setUpscaleScale(sc)}
                      >
                        {sc}x
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            </div>

            <footer className="rld-footer">
              <span className={`rld-status-text ${gridError ? "err" : ""}`} role="status">
                {gridError ||
                  (selectedCells.length > 0
                    ? `将在右侧无损裁出 ${selectedCells.length} 格并创建「${upscalePlan.summaryLabel}」节点`
                    : "请先在左侧图上点选至少 1 个宫格")}
              </span>
              <button
                type="button"
                className="rld-primary-btn"
                disabled={!rawSourceSrc || selectedCells.length === 0 || croppingGrid}
                onClick={() => void handleCropAndUpscaleSelected()}
              >
                {croppingGrid
                  ? "正在无损裁切…"
                  : `一键裁切并超分入组${selectedCells.length ? ` (${selectedCells.length})` : ""}`}
              </button>
            </footer>
          </>
        )}
      </div>
    </div>
  );

  if (inlineForTest || typeof document === "undefined") {
    return content;
  }
  return createPortal(content, document.body);
}
