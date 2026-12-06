/**
 * 画板组内嵌非模态图层舞台（InlineLayerStage）
 * 通过 React.lazy 按需挂载至 GroupNode（layerGroup / posterJob / artboard）：
 * - 画板视口内按底到顶叠加各成员图层，支持显示/隐藏 3mm 出血红虚线 + 5mm 安全蓝虚线；
 * - 点击选中单层后直接指针拖拽平移、四角手柄等比缩放、一键水平/垂直翻转；
 * - 图层调序（上移一层 / 下移一层 / 置顶 / 置底）与显隐眼睛开关（同步 posterLayerOrder 与成员 ignored）；
 * - 底部单层提示词输入框，点击「重绘当前层」动态调用 redrawElementImage；
 * - 内置纯本地 0 积分合成核（毫秒级生成实时预览图，并支持一键调用 composeLayerGroup 或直接输出 0 积分成品节点）。
 */
import "./replicaLayout.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { composeLayerGroup } from "../../core/elementSplit";
import { loadImg } from "../../core/maskCanvas";
import { assetUrl } from "../../core/services/assetFiles";
import { useBoard } from "../../core/stores/boardStore";
import { pushError, toast } from "../../core/stores/uiStore";
import type { ElementRole, GroupData, ImageData } from "../../core/types";
import { errMsg } from "../../core/utils";

/* ==================== 纯状态变换与像素合成导出函数 ==================== */

export type LayerReorderAction = "up" | "down" | "top" | "bottom";
export type CornerHandle = "nw" | "ne" | "se" | "sw";

export interface StageLayerFlipState {
  flipX: boolean;
  flipY: boolean;
}

export interface StageRgbaLayerInput {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  /** 归一化位置与尺寸 [x, y, w, h] */
  box: [number, number, number, number];
  visible: boolean;
  flipX?: boolean;
  flipY?: boolean;
  opacity?: number;
}

export interface StageLayerMemberView {
  id: string;
  name: string;
  src: string;
  box: [number, number, number, number];
  visible: boolean;
  flipX: boolean;
  flipY: boolean;
  role: ElementRole;
  text?: string;
  running: boolean;
}

export interface InlineLayerStageProps {
  groupId: string;
  onClose?: () => void;
}

/** 合并稳定底→顶层序：保留已登记顺序，剔除失效 ID 并将新增成员追加至顶层 */
export function resolveStageLayerOrder(
  memberIds: readonly string[],
  posterLayerOrder?: readonly string[],
): string[] {
  const validSet = new Set(memberIds);
  const ordered: string[] = [];
  const seen = new Set<string>();

  if (Array.isArray(posterLayerOrder)) {
    for (const id of posterLayerOrder) {
      if (validSet.has(id) && !seen.has(id)) {
        seen.add(id);
        ordered.push(id);
      }
    }
  }

  for (const id of memberIds) {
    if (!seen.has(id)) {
      seen.add(id);
      ordered.push(id);
    }
  }

  return ordered;
}

/**
 * 在底→顶顺序数组（index 0 = 最底层，index length-1 = 最顶层）上执行单层调序：
 * - 'up'：上移一层（往顶层方向 +1）
 * - 'down'：下移一层（往底层方向 -1）
 * - 'top'：置顶（移至末尾）
 * - 'bottom'：置底（移至开头）
 */
export function reorderStageLayerIds(
  orderBottomToTop: readonly string[],
  targetId: string,
  action: LayerReorderAction,
): string[] {
  const list = [...orderBottomToTop];
  const idx = list.indexOf(targetId);
  if (idx < 0 || list.length <= 1) return list;

  switch (action) {
    case "up": {
      if (idx >= list.length - 1) return list;
      const next = [...list];
      [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
      return next;
    }
    case "down": {
      if (idx <= 0) return list;
      const next = [...list];
      [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
      return next;
    }
    case "top": {
      if (idx === list.length - 1) return list;
      return [...list.slice(0, idx), ...list.slice(idx + 1), targetId];
    }
    case "bottom": {
      if (idx === 0) return list;
      return [targetId, ...list.slice(0, idx), ...list.slice(idx + 1)];
    }
  }
}

/** 切换单层水平翻转或垂直翻转状态 */
export function toggleLayerFlipState(
  state: StageLayerFlipState,
  axis: "x" | "y",
): StageLayerFlipState {
  if (axis === "x") {
    return { flipX: !state.flipX, flipY: state.flipY };
  }
  return { flipX: state.flipX, flipY: !state.flipY };
}

function roundNorm(v: number): number {
  return Number(v.toFixed(6));
}

/** 拖拽平移图层归一化边界框（保持尺寸不变，限制合理可见范围） */
export function translateLayerBox(
  box: readonly [number, number, number, number],
  dxNorm: number,
  dyNorm: number,
): [number, number, number, number] {
  const [x, y, w, h] = box;
  const safeW = Math.max(0.02, w);
  const safeH = Math.max(0.02, h);
  const nextX = Math.max(-0.85, Math.min(1.85 - safeW, x + dxNorm));
  const nextY = Math.max(-0.85, Math.min(1.85 - safeH, y + dyNorm));
  return [roundNorm(nextX), roundNorm(nextY), roundNorm(safeW), roundNorm(safeH)];
}

/** 四角手柄等比缩放图层归一化边界框（锁定对角锚点并严格保持原宽高比） */
export function scaleLayerBoxFromCorner(
  box: readonly [number, number, number, number],
  corner: CornerHandle,
  dxNorm: number,
  dyNorm: number,
  minSizeNorm = 0.04,
): [number, number, number, number] {
  const [x, y, rawW, rawH] = box;
  const w = Math.max(1e-4, rawW);
  const h = Math.max(1e-4, rawH);
  const right = x + w;
  const bottom = y + h;

  let candW = w;
  let candH = h;
  if (corner === "se") {
    candW = w + dxNorm;
    candH = h + dyNorm;
  } else if (corner === "nw") {
    candW = w - dxNorm;
    candH = h - dyNorm;
  } else if (corner === "ne") {
    candW = w + dxNorm;
    candH = h - dyNorm;
  } else if (corner === "sw") {
    candW = w - dxNorm;
    candH = h + dyNorm;
  }

  const minScale = Math.max(0.05, minSizeNorm / Math.min(w, h));
  const maxScale = 4.0;
  const rawScale = (candW / w + candH / h) / 2;
  const scale = Math.max(minScale, Math.min(maxScale, rawScale));

  const nextW = w * scale;
  const nextH = h * scale;

  let nextX = x;
  let nextY = y;
  if (corner === "nw") {
    nextX = right - nextW;
    nextY = bottom - nextH;
  } else if (corner === "ne") {
    nextX = x;
    nextY = bottom - nextH;
  } else if (corner === "sw") {
    nextX = right - nextW;
    nextY = y;
  }

  return [roundNorm(nextX), roundNorm(nextY), roundNorm(nextW), roundNorm(nextH)];
}

/**
 * 纯内存 0 积分 RGBA 图层合成核（按底→顶顺序、归一化 box、水平/垂直翻转与显隐状态执行 Porter-Duff source-over 叠加）
 */
export function compositeStageLayersRgba(
  layersBottomToTop: readonly StageRgbaLayerInput[],
  outWidth: number,
  outHeight: number,
): Uint8ClampedArray {
  const W = Math.max(1, Math.floor(outWidth));
  const H = Math.max(1, Math.floor(outHeight));
  const out = new Uint8ClampedArray(W * H * 4);

  for (const layer of layersBottomToTop) {
    if (!layer.visible || layer.width <= 0 || layer.height <= 0) continue;
    const [bx, by, bw, bh] = layer.box;
    if (bw <= 0 || bh <= 0) continue;

    const dstX0 = Math.round(bx * W);
    const dstY0 = Math.round(by * H);
    const dstW = Math.max(1, Math.round(bw * W));
    const dstH = Math.max(1, Math.round(bh * H));
    const dstX1 = dstX0 + dstW;
    const dstY1 = dstY0 + dstH;

    const startX = Math.max(0, dstX0);
    const endX = Math.min(W, dstX1);
    const startY = Math.max(0, dstY0);
    const endY = Math.min(H, dstY1);
    if (startX >= endX || startY >= endY) continue;

    const layerOpacity =
      layer.opacity === undefined ? 1 : Math.max(0, Math.min(1, layer.opacity));
    const srcW = layer.width;
    const srcH = layer.height;
    const srcBuf = layer.rgba;

    for (let py = startY; py < endY; py++) {
      let v = (py - dstY0 + 0.5) / dstH;
      if (layer.flipY) v = 1 - v;
      const sy = Math.min(srcH - 1, Math.max(0, Math.floor(v * srcH)));

      for (let px = startX; px < endX; px++) {
        let u = (px - dstX0 + 0.5) / dstW;
        if (layer.flipX) u = 1 - u;
        const sx = Math.min(srcW - 1, Math.max(0, Math.floor(u * srcW)));

        const sOff = (sy * srcW + sx) * 4;
        const sA = (srcBuf[sOff + 3] / 255) * layerOpacity;
        if (sA <= 0) continue;

        const dOff = (py * W + px) * 4;
        const dA = out[dOff + 3] / 255;
        const outA = sA + dA * (1 - sA);
        if (outA <= 1e-6) continue;

        out[dOff] = Math.round(
          (srcBuf[sOff] * sA + out[dOff] * dA * (1 - sA)) / outA,
        );
        out[dOff + 1] = Math.round(
          (srcBuf[sOff + 1] * sA + out[dOff + 1] * dA * (1 - sA)) / outA,
        );
        out[dOff + 2] = Math.round(
          (srcBuf[sOff + 2] * sA + out[dOff + 2] * dA * (1 - sA)) / outA,
        );
        out[dOff + 3] = Math.round(outA * 255);
      }
    }
  }

  return out;
}

/** 在浏览器本地 0 积分使用 Canvas 2D 高速合成所有可见图层（含翻转与 box 变换） */
async function renderBrowserZeroCreditComposite(
  layersBottomToTop: readonly StageLayerMemberView[],
  targetWidth: number,
  targetHeight: number,
  background?: string,
): Promise<{ dataUrl: string; width: number; height: number }> {
  const W = Math.max(64, Math.min(4096, Math.round(targetWidth)));
  const H = Math.max(64, Math.min(4096, Math.round(targetHeight)));
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建本地合成画布");

  if (background && background !== "transparent") {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, W, H);
  }

  for (const layer of layersBottomToTop) {
    if (!layer.visible || !layer.src) continue;
    const resolvedSrc = /^(asset:|blob:|https?:|data:)/i.test(layer.src)
      ? layer.src
      : assetUrl(layer.src);
    const img = await loadImg(resolvedSrc);
    const [bx, by, bw, bh] = layer.box;
    const dx = bx * W;
    const dy = by * H;
    const dw = Math.max(1, bw * W);
    const dh = Math.max(1, bh * H);

    ctx.save();
    ctx.translate(dx + dw / 2, dy + dh / 2);
    ctx.scale(layer.flipX ? -1 : 1, layer.flipY ? -1 : 1);
    ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
  }

  return { dataUrl: canvas.toDataURL("image/png"), width: W, height: H };
}

function readNodeImageUrl(data: Record<string, unknown>): string {
  if (typeof data.src === "string" && data.src) return data.src;
  if (typeof data.result === "string" && data.result) return data.result;
  if (Array.isArray(data.results) && data.results.length > 0) {
    const picked = Number.isInteger(data.picked) ? Number(data.picked) : 0;
    const candidate = data.results[picked] ?? data.results[0];
    if (typeof candidate === "string") return candidate;
  }
  return "";
}

/* ==================== 非模态图层舞台组件 ==================== */

export default function InlineLayerStage({ groupId, onClose }: InlineLayerStageProps) {
  const groupNode = useBoard((s) => s.nodes.find((n) => n.id === groupId));
  const rawMembers = useBoard((s) => s.nodes.filter((n) => n.parentId === groupId));
  const updateData = useBoard((s) => s.updateData);

  const gdata = (groupNode?.data ?? {}) as GroupData;
  const artboard = gdata.artboard;

  // 解析画板宽高比与出血/安全线物理参数（默认 3mm 出血 + 5mm 安全线）
  const boardMetrics = useMemo(() => {
    const trimWidthMm = artboard?.widthMm ?? 210;
    const trimHeightMm = artboard?.heightMm ?? 297;
    const bleedMm = artboard?.bleedMm ?? 3;
    const safeMm = artboard?.safeMm ?? 5;
    const canvasW =
      gdata.layerCanvasSize?.width ??
      gdata.posterJob?.outputSize?.width ??
      Math.round((trimWidthMm / 25.4) * (artboard?.dpi ?? 150));
    const canvasH =
      gdata.layerCanvasSize?.height ??
      gdata.posterJob?.outputSize?.height ??
      Math.round((trimHeightMm / 25.4) * (artboard?.dpi ?? 150));
    return {
      trimWidthMm,
      trimHeightMm,
      bleedMm,
      safeMm,
      canvasW: Math.max(200, canvasW),
      canvasH: Math.max(200, canvasH),
      background: artboard?.background ?? "#ffffff",
    };
  }, [artboard, gdata.layerCanvasSize, gdata.posterJob]);

  // 解析稳定底→顶层序
  const orderedLayers: StageLayerMemberView[] = useMemo(() => {
    const memberMap = new Map(rawMembers.map((m) => [m.id, m]));
    const orderIds = resolveStageLayerOrder(
      rawMembers.map((m) => m.id),
      gdata.posterLayerOrder,
    );
    return orderIds
      .map((id, idx): StageLayerMemberView | null => {
        const node = memberMap.get(id);
        if (!node) return null;
        const d = node.data as Record<string, unknown>;
        const src = readNodeImageUrl(d);
        if (!src) return null;
        const elemMeta = (d as ImageData).elemMeta;
        const defaultBox: [number, number, number, number] =
          idx === 0 ? [0, 0, 1, 1] : [0.15, 0.15, 0.7, 0.7];
        const rawBox = elemMeta?.box;
        const box: [number, number, number, number] =
          Array.isArray(rawBox) && rawBox.length === 4
            ? [Number(rawBox[0]), Number(rawBox[1]), Number(rawBox[2]), Number(rawBox[3])]
            : defaultBox;
        return {
          id: node.id,
          name: String(d.name || d.title || `图层 ${idx + 1}`),
          src,
          box,
          visible: !Boolean(d.ignored),
          flipX: Boolean(d.flipX),
          flipY: Boolean(d.flipY),
          role: elemMeta?.role ?? (idx === 0 ? "decoration" : "subject"),
          text: elemMeta?.text,
          running: d.status === "running",
        };
      })
      .filter((item): item is StageLayerMemberView => item !== null);
  }, [rawMembers, gdata.posterLayerOrder]);

  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(
    () => orderedLayers[orderedLayers.length - 1]?.id ?? null,
  );
  const [showGuides, setShowGuides] = useState<boolean>(true);
  const [redrawPrompt, setRedrawPrompt] = useState<string>("");
  const [redrawBusy, setRedrawBusy] = useState<boolean>(false);
  const [compositePreviewUrl, setCompositePreviewUrl] = useState<string>("");
  const [compositingOut, setCompositingOut] = useState<boolean>(false);

  // 拖拽中的瞬时框预览（松手时才一次性提交至 boardStore 撤销历史）
  const [transientBox, setTransientBox] = useState<{
    layerId: string;
    box: [number, number, number, number];
  } | null>(null);

  useEffect(() => {
    if (selectedLayerId && orderedLayers.some((l) => l.id === selectedLayerId)) return;
    setSelectedLayerId(orderedLayers[orderedLayers.length - 1]?.id ?? null);
  }, [orderedLayers, selectedLayerId]);

  const selectedLayer = useMemo(
    () => orderedLayers.find((l) => l.id === selectedLayerId) ?? null,
    [orderedLayers, selectedLayerId],
  );

  // 浏览器端实时刷新 0 积分本地合成预览图
  const layersSignature = useMemo(
    () =>
      orderedLayers
        .map(
          (l) =>
            `${l.id}:${l.visible ? 1 : 0}:${l.flipX ? 1 : 0}:${l.flipY ? 1 : 0}:${l.box.join(",")}:${l.src.slice(-24)}`,
        )
        .join("|"),
    [orderedLayers],
  );

  useEffect(() => {
    if (typeof document === "undefined" || orderedLayers.length === 0) return;
    let alive = true;
    const timer = setTimeout(() => {
      const previewScale = Math.min(1, 480 / Math.max(boardMetrics.canvasW, boardMetrics.canvasH));
      void renderBrowserZeroCreditComposite(
        orderedLayers,
        boardMetrics.canvasW * previewScale,
        boardMetrics.canvasH * previewScale,
        boardMetrics.background,
      )
        .then((res) => {
          if (alive) setCompositePreviewUrl(res.dataUrl);
        })
        .catch(() => {});
    }, 90);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [layersSignature, orderedLayers, boardMetrics]);

  const artboardRef = useRef<HTMLDivElement>(null);
  const dragSessionRef = useRef<{
    pointerId: number;
    layerId: string;
    mode: "move" | CornerHandle;
    startClientX: number;
    startClientY: number;
    originBox: [number, number, number, number];
    boardRect: { width: number; height: number };
  } | null>(null);

  function commitLayerBox(layerId: string, nextBox: [number, number, number, number]) {
    const targetNode = useBoard.getState().nodes.find((n) => n.id === layerId);
    if (!targetNode) return;
    const d = targetNode.data as ImageData;
    const prevMeta = d.elemMeta ?? { role: "subject" as ElementRole };
    updateData(
      layerId,
      { elemMeta: { ...prevMeta, box: nextBox } },
      { commit: true },
    );
  }

  function startPointerTransform(
    e: React.PointerEvent<HTMLElement>,
    layer: StageLayerMemberView,
    mode: "move" | CornerHandle,
  ) {
    e.stopPropagation();
    if (e.button !== 0) return;
    const rect = artboardRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;

    setSelectedLayerId(layer.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    dragSessionRef.current = {
      pointerId: e.pointerId,
      layerId: layer.id,
      mode,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originBox: layer.box,
      boardRect: { width: rect.width, height: rect.height },
    };
    setTransientBox({ layerId: layer.id, box: layer.box });
  }

  function movePointerTransform(e: React.PointerEvent<HTMLElement>) {
    const sess = dragSessionRef.current;
    if (!sess || sess.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const dxNorm = (e.clientX - sess.startClientX) / sess.boardRect.width;
    const dyNorm = (e.clientY - sess.startClientY) / sess.boardRect.height;
    const nextBox =
      sess.mode === "move"
        ? translateLayerBox(sess.originBox, dxNorm, dyNorm)
        : scaleLayerBoxFromCorner(sess.originBox, sess.mode, dxNorm, dyNorm);
    setTransientBox({ layerId: sess.layerId, box: nextBox });
  }

  function finishPointerTransform(e: React.PointerEvent<HTMLElement>) {
    const sess = dragSessionRef.current;
    if (!sess || sess.pointerId !== e.pointerId) return;
    e.stopPropagation();
    dragSessionRef.current = null;
    const latest = transientBox?.layerId === sess.layerId ? transientBox.box : sess.originBox;
    setTransientBox(null);
    if (
      latest[0] !== sess.originBox[0] ||
      latest[1] !== sess.originBox[1] ||
      latest[2] !== sess.originBox[2] ||
      latest[3] !== sess.originBox[3]
    ) {
      commitLayerBox(sess.layerId, latest);
    }
  }

  function handleReorder(action: LayerReorderAction) {
    if (!selectedLayer) return;
    const currentOrder = orderedLayers.map((l) => l.id);
    const nextOrder = reorderStageLayerIds(currentOrder, selectedLayer.id, action);
    if (nextOrder.join("|") === currentOrder.join("|")) return;
    updateData(groupId, { posterLayerOrder: nextOrder }, { commit: true });
  }

  function handleFlip(axis: "x" | "y") {
    if (!selectedLayer) return;
    const next = toggleLayerFlipState(
      { flipX: selectedLayer.flipX, flipY: selectedLayer.flipY },
      axis,
    );
    updateData(selectedLayer.id, { flipX: next.flipX, flipY: next.flipY }, { commit: true });
  }

  function handleToggleVisible(layer: StageLayerMemberView) {
    updateData(layer.id, { ignored: layer.visible }, { commit: true });
  }

  async function handleRedrawSelectedLayer() {
    if (!selectedLayer || redrawBusy || selectedLayer.running) return;
    setRedrawBusy(true);
    try {
      const { redrawElementImage } = await import("../../core/nodeEdit");
      await redrawElementImage(selectedLayer.id, redrawPrompt.trim());
      setRedrawPrompt("");
    } catch (err) {
      pushError("单层重绘", errMsg(err));
    } finally {
      setRedrawBusy(false);
    }
  }

  async function handleZeroCreditOutputNode() {
    if (orderedLayers.length === 0 || compositingOut) return;
    setCompositingOut(true);
    try {
      const hasCustomFlipOrOrder =
        Boolean(gdata.posterLayerOrder?.length) ||
        orderedLayers.some((l) => l.flipX || l.flipY || !l.visible);

      if (!hasCustomFlipOrOrder && orderedLayers.length >= 2) {
        await composeLayerGroup(groupId);
        return;
      }

      const rendered = await renderBrowserZeroCreditComposite(
        orderedLayers,
        boardMetrics.canvasW,
        boardMetrics.canvasH,
        boardMetrics.background,
      );
      const s = useBoard.getState();
      const grp = s.nodes.find((n) => n.id === groupId);
      const outX = (grp?.position.x ?? 0) + (grp?.measured?.width ?? 640) + 160;
      const outY = grp?.position.y ?? 0;
      s.addNode(
        "image",
        { x: outX, y: outY },
        {
          src: rendered.dataUrl,
          name: `${gdata.title || "画板"} · 0积分合成 (${rendered.width}×${rendered.height})`,
          status: "done",
        },
      );
      toast(`0 积分本地合成完成 · ${rendered.width}×${rendered.height}px`, "ok");
    } catch (err) {
      pushError("0 积分本地合成", errMsg(err));
    } finally {
      setCompositingOut(false);
    }
  }

  // 计算出血框（外扩）与安全框（内缩）在画板上的百分比偏移
  const bleedOutsetXPct = (boardMetrics.bleedMm / boardMetrics.trimWidthMm) * 100;
  const bleedOutsetYPct = (boardMetrics.bleedMm / boardMetrics.trimHeightMm) * 100;
  const safeInsetXPct = (boardMetrics.safeMm / boardMetrics.trimWidthMm) * 100;
  const safeInsetYPct = (boardMetrics.safeMm / boardMetrics.trimHeightMm) * 100;

  return (
    <div
      className="ils-root nodrag nopan nowheel"
      data-node-interactive
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* 顶部变换、调序与辅助线工具条 */}
      <div className="ils-toolbar">
        <div className="ils-toolbar-group">
          <strong style={{ fontSize: 13 }}>原位图层舞台</strong>
          <button
            type="button"
            className={`ils-btn ${showGuides ? "on" : ""}`}
            aria-pressed={showGuides}
            onClick={() => setShowGuides((v) => !v)}
            title="显示/隐藏 3mm 红色出血虚线与 5mm 蓝色安全虚线"
          >
            出血/安全线 ({boardMetrics.bleedMm}/{boardMetrics.safeMm}mm)
          </button>
          <button
            type="button"
            className={`ils-btn ${selectedLayer?.flipX ? "on" : ""}`}
            disabled={!selectedLayer}
            onClick={() => handleFlip("x")}
          >
            水平翻转
          </button>
          <button
            type="button"
            className={`ils-btn ${selectedLayer?.flipY ? "on" : ""}`}
            disabled={!selectedLayer}
            onClick={() => handleFlip("y")}
          >
            垂直翻转
          </button>
          <button
            type="button"
            className="ils-btn"
            disabled={!selectedLayer}
            onClick={() => handleReorder("up")}
            title="上移一层"
          >
            上移
          </button>
          <button
            type="button"
            className="ils-btn"
            disabled={!selectedLayer}
            onClick={() => handleReorder("down")}
            title="下移一层"
          >
            下移
          </button>
          <button
            type="button"
            className="ils-btn"
            disabled={!selectedLayer}
            onClick={() => handleReorder("top")}
            title="置顶图层"
          >
            置顶
          </button>
          <button
            type="button"
            className="ils-btn"
            disabled={!selectedLayer}
            onClick={() => handleReorder("bottom")}
            title="置底图层"
          >
            置底
          </button>
        </div>

        <div className="ils-toolbar-group">
          <button
            type="button"
            className="ils-btn primary"
            disabled={orderedLayers.length === 0 || compositingOut}
            onClick={() => void handleZeroCreditOutputNode()}
            title="按当前图层位置、翻转状态与显隐顺序在本地 0 积分合成成品图片节点"
          >
            {compositingOut ? "合成中…" : "0 积分合成输出"}
          </button>
          {onClose ? (
            <button type="button" className="ils-btn" onClick={onClose}>
              收起舞台
            </button>
          ) : null}
        </div>
      </div>

      {/* 中部：左侧实时交互画板视口 + 右侧图层栈与 0 积分预览 */}
      <div className="ils-main">
        <div className="ils-viewport-wrap">
          <div
            ref={artboardRef}
            className="ils-artboard"
            style={{
              aspectRatio: `${boardMetrics.trimWidthMm} / ${boardMetrics.trimHeightMm}`,
              background: boardMetrics.background,
            }}
          >
            {/* 按底→顶顺序叠加各可见成员图层 */}
            {orderedLayers.map((layer, zIdx) => {
              if (!layer.visible) return null;
              const activeBox =
                transientBox?.layerId === layer.id ? transientBox.box : layer.box;
              const isSelected = layer.id === selectedLayerId;
              const imgSrc = /^(asset:|blob:|https?:|data:)/i.test(layer.src)
                ? layer.src
                : assetUrl(layer.src);
              const transformParts: string[] = [];
              if (layer.flipX) transformParts.push("scaleX(-1)");
              if (layer.flipY) transformParts.push("scaleY(-1)");

              return (
                <div
                  key={layer.id}
                  className={`ils-layer-box ${isSelected ? "selected" : ""}`}
                  style={{
                    left: `${activeBox[0] * 100}%`,
                    top: `${activeBox[1] * 100}%`,
                    width: `${activeBox[2] * 100}%`,
                    height: `${activeBox[3] * 100}%`,
                    zIndex: zIdx + 1,
                  }}
                  onPointerDown={(e) => startPointerTransform(e, layer, "move")}
                  onPointerMove={movePointerTransform}
                  onPointerUp={finishPointerTransform}
                  onPointerCancel={finishPointerTransform}
                >
                  <img
                    className="ils-layer-img"
                    src={imgSrc}
                    alt={layer.name}
                    draggable={false}
                    style={
                      transformParts.length > 0
                        ? { transform: transformParts.join(" ") }
                        : undefined
                    }
                  />
                  {isSelected ? (
                    <>
                      {(["nw", "ne", "se", "sw"] as const).map((corner) => (
                        <span
                          key={corner}
                          className={`ils-handle ${corner}`}
                          title="拖拽四角等比缩放"
                          onPointerDown={(e) => startPointerTransform(e, layer, corner)}
                          onPointerMove={movePointerTransform}
                          onPointerUp={finishPointerTransform}
                          onPointerCancel={finishPointerTransform}
                        />
                      ))}
                    </>
                  ) : null}
                </div>
              );
            })}

            {/* 3mm 出血红虚线框 + 5mm 安全蓝虚线框 */}
            {showGuides ? (
              <>
                <div
                  className="ils-bleed-guide"
                  style={{
                    left: `-${bleedOutsetXPct}%`,
                    top: `-${bleedOutsetYPct}%`,
                    right: `-${bleedOutsetXPct}%`,
                    bottom: `-${bleedOutsetYPct}%`,
                  }}
                />
                <div
                  className="ils-safe-guide"
                  style={{
                    left: `${safeInsetXPct}%`,
                    top: `${safeInsetYPct}%`,
                    right: `${safeInsetXPct}%`,
                    bottom: `${safeInsetYPct}%`,
                  }}
                />
              </>
            ) : null}
          </div>
        </div>

        {/* 右侧：图层列表（顶→底视觉排列）与 0 积分实时合成小窗 */}
        <div className="ils-sidebar">
          <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text-2)" }}>
            图层顺序（顶 → 底 · 共 {orderedLayers.length} 层）
          </div>
          <div className="ils-layer-list" role="listbox" aria-label="画板成员图层列表">
            {[...orderedLayers].reverse().map((layer) => {
              const isSelected = layer.id === selectedLayerId;
              return (
                <div
                  key={layer.id}
                  role="option"
                  aria-selected={isSelected}
                  className={`ils-layer-item ${isSelected ? "selected" : ""} ${
                    !layer.visible ? "muted" : ""
                  }`}
                  onClick={() => setSelectedLayerId(layer.id)}
                >
                  <span className="ils-layer-name" title={layer.name}>
                    {layer.name}
                    {layer.flipX || layer.flipY
                      ? ` (${[layer.flipX ? "H" : "", layer.flipY ? "V" : ""].filter(Boolean).join("")})`
                      : ""}
                  </span>
                  <button
                    type="button"
                    className="ils-eye-btn"
                    aria-label={layer.visible ? `隐藏 ${layer.name}` : `显示 ${layer.name}`}
                    title={layer.visible ? "隐藏该层（不参与合成）" : "恢复显示该层"}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleVisible(layer);
                    }}
                  >
                    {layer.visible ? "👁" : "🚫"}
                  </button>
                </div>
              );
            })}
          </div>

          <div className="ils-composite-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong>0 积分实时合成</strong>
              <span>
                {boardMetrics.canvasW}×{boardMetrics.canvasH}
              </span>
            </div>
            {compositePreviewUrl ? (
              <img src={compositePreviewUrl} alt="0 积分本地实时合成预览" draggable={false} />
            ) : (
              <span>拖动或翻转任意图层即在浏览器本地 0 积分毫秒级重合成</span>
            )}
          </div>
        </div>
      </div>

      {/* 底部：选中单层描述重绘 */}
      <div className="ils-redraw-bar">
        <span style={{ fontSize: 12, color: "var(--text-2)", flex: "none" }}>
          {selectedLayer ? `当前层：${selectedLayer.name}` : "未选图层"}
        </span>
        <input
          type="text"
          className="ils-redraw-input"
          aria-label="当前图层修改描述"
          placeholder="输入修改提示词重绘当前透明层（留空则保持外观高清重绘）"
          value={redrawPrompt}
          disabled={!selectedLayer || redrawBusy}
          onChange={(e) => setRedrawPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void handleRedrawSelectedLayer();
          }}
        />
        <button
          type="button"
          className="ils-btn primary"
          disabled={!selectedLayer || redrawBusy || selectedLayer.running}
          onClick={() => void handleRedrawSelectedLayer()}
        >
          {redrawBusy || selectedLayer?.running ? "重绘中…" : "重绘当前层"}
        </button>
      </div>
    </div>
  );
}
