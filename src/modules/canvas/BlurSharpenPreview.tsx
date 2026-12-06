import { useEffect, useRef, useState, type ReactNode } from 'react';
import { processBlurSharpenImage } from '../../core/blurSharpenClient';
import { blurSharpenTaskId } from '../../core/blurSharpenRuntime';
import { useBoard } from '../../core/stores/boardStore';
import { useUi } from '../../core/stores/uiStore';
import { nodeMainImage } from '../../core/nodeImages';
import { isAbortError, useRunTasks } from '../../core/runControl';
import { errMsg } from '../../core/utils';
import { Thumb } from '../../ui/Thumb';
import { MaskPaintSurface } from './EditSurface';
import './blurSharpen.css';

type PreviewRequest = { mode: 'blur' | 'sharpen'; radius: number; amount: number; brush: number; mask?: string; maxDimension?: number };

/** 每帧最多收一份最新参数；一份 Worker 计算完成后接最新请求，拖动中也持续交付预览。 */
export function BlurSharpenPreview({ id, src, children }: { id: string; src: string; children: ReactNode }) {
  const me = useUi(s => s.mediaEdit?.nodeId === id && s.mediaEdit.mode === 'blurSharpen' ? s.mediaEdit : null);
  const running = useRunTasks(s => !!s.tasks[blurSharpenTaskId(id)]);
  const [preview, setPreview] = useState<{ source: string; url: string; width: number; height: number }>();
  const enqueue = useRef<(request: PreviewRequest) => void>(() => {});
  const token = me?.filterSessionId;
  useEffect(() => {
    if (running) { enqueue.current = () => {}; return; }
    const boardId = useBoard.getState().activeId, controller = new AbortController();
    let pending: PreviewRequest | undefined, active = false, frame = 0, displayUrl: string | undefined;
    setPreview(undefined);
    const owned = () => {
      const session = useUi.getState().mediaEdit, board = useBoard.getState();
      return !controller.signal.aborted && board.activeId === boardId && session?.nodeId === id && session.mode === 'blurSharpen' && session.filterSessionId === token &&
        nodeMainImage(board.nodes.find(n => n.id === id), board.nodes, board.edges) === src;
    };
    const current = useUi.getState().mediaEdit;
    if (current?.nodeId === id && current.filterSessionId === token) {
      if (current.filterSource && current.filterSource !== src) {
        useUi.getState().closeMediaEdit();
        return () => controller.abort();
      }
      useUi.getState().patchMediaEdit({ filterSource: src, filterError: undefined });
    }
    const stopBoard = useBoard.subscribe(() => { if (!owned()) { controller.abort(); const session = useUi.getState().mediaEdit; if (session?.nodeId === id && session.filterSessionId === token) useUi.getState().closeMediaEdit(); } });
    const stopSession = useUi.subscribe(() => { if (!owned()) controller.abort(); });
    const pump = async () => {
      frame = 0;
      if (active || !pending || !owned()) return;
      active = true;
      const request = pending; pending = undefined;
      useUi.getState().patchMediaEdit({ filterPreviewBusy: true, filterError: undefined });
      try {
        const output = await processBlurSharpenImage(src, request, { signal: controller.signal });
        if (owned()) {
          // 会话预览不进入全局缩略图缓存；只持有当前图片，替换或离开即回收。
          const blob = await (await fetch(output.url, { signal: controller.signal })).blob();
          if (owned()) {
            const nextUrl = URL.createObjectURL(blob), previousUrl = displayUrl; displayUrl = nextUrl;
            setPreview({ source: src, url: nextUrl, width: output.width, height: output.height });
            if (previousUrl) URL.revokeObjectURL(previousUrl);
          }
        }
      } catch (error) {
        if (owned() && !isAbortError(error)) useUi.getState().patchMediaEdit({ filterError: errMsg(error) });
      } finally {
        active = false;
        if (owned()) {
          if (pending) frame = requestAnimationFrame(() => void pump());
          else useUi.getState().patchMediaEdit({ filterPreviewBusy: false });
        }
      }
    };
    enqueue.current = request => {
      if (!owned()) return;
      pending = request;
      if (!active && !frame) frame = requestAnimationFrame(() => void pump());
    };
    return () => {
      enqueue.current = () => {};
      cancelAnimationFrame(frame); controller.abort(); stopBoard(); stopSession();
      if (displayUrl) URL.revokeObjectURL(displayUrl);
    };
  }, [id, src, token, running]);
  useEffect(() => {
    if (!me || running) return;
    enqueue.current({ mode: me.filterMode ?? 'blur', radius: me.blurRadius ?? 8, amount: me.sharpenAmount ?? 60,
      mask: me.mask, brush: me.brush, maxDimension: me.filterDragging ? 1024 : undefined });
  }, [me?.filterMode, me?.blurRadius, me?.sharpenAmount, me?.mask, me?.brush, me?.filterDragging, token, running]);
  const showPreview = !me?.filterCompare && preview?.source === src;
  return <div className="es-wrap es-bs-wrap" data-comparing={!!me?.filterCompare} data-running={running} data-preview-width={preview?.width} data-preview-height={preview?.height}>
    <div className="es-bs-source" style={{ visibility: showPreview ? 'hidden' : undefined }}>{children}</div>
    {showPreview ? <Thumb src={preview.url} alt="模糊锐化实时预览" className="es-bs-preview" /> : null}
    <MaskPaintSurface src={src} tool={me?.tool ?? 'brush'} brush={me?.brush ?? 64} undoTick={me?.undoTick ?? 0} clearTick={me?.clearTick ?? 0} initialMask={me?.mask}
      onMaskChange={mask => { const session = useUi.getState().mediaEdit; if (session?.nodeId === id && session.filterSessionId === token) useUi.getState().patchMediaEdit({ mask }); }} />
  </div>;
}
