import { useEffect, type MouseEventHandler, type ReactNode } from "react";
import { IcMin, IcPlus } from "./icons";
import type { ZoomPan } from "./useZoomPan";
import { ImageMediaBadge, useImageMedia } from "./imageMedia";
import "./imageMedia.css";
// 独立挂载资产库时也加载共享舞台/工具条样式，不依赖 App 入口的全局 CSS。
import "../modules/shell/shell.css";

/** 原图查看器；状态由 useZoomPan 提供，允许宿主菜单复用 fit 和追加工具按钮。 */
export function ZoomPanImage({ src, alt = "", zoom, imageClassName, className = "", onImageClick, onContextMenu, toolbarExtra, mime }: {
  src: string;
  alt?: string;
  zoom: ZoomPan;
  imageClassName?: string;
  className?: string;
  onImageClick?: () => void;
  onContextMenu?: MouseEventHandler<HTMLImageElement>;
  toolbarExtra?: ReactNode;
  mime?: string;
}) {
  const media = useImageMedia(src, mime);
  const { stageRef, onWheel } = zoom;
  useEffect(() => {
    const stage = stageRef.current;
    stage?.addEventListener("wheel", onWheel, { passive: false });
    return () => stage?.removeEventListener("wheel", onWheel);
  }, [stageRef, onWheel]);
  return <>
    <div
      ref={zoom.stageRef}
      className={`lb-stage ${className}`}
      onClick={e => e.stopPropagation()}
      onPointerDown={zoom.onPointerDown}
      onPointerMove={zoom.onPointerMove}
      onPointerUp={zoom.onPointerUp}
      onPointerCancel={zoom.onPointerUp}
      onLostPointerCapture={zoom.onPointerUp}
    >
      <img
        ref={zoom.imgRef} src={src} alt={alt} className={imageClassName} draggable={false} title={media.kind === "svg" ? "矢量图（模型生成）" : media.label}
        style={{ transform: `translate(${zoom.tx}px, ${zoom.ty}px) scale(${zoom.scale})`, cursor: zoom.zoomed ? "grab" : "zoom-in" }}
        onClick={() => { if (!zoom.zoomed) onImageClick?.(); }}
        onDoubleClick={zoom.onDoubleClick} onContextMenu={onContextMenu}
      />
      <ImageMediaBadge label={media.label} title={media.kind === "svg" ? "矢量图（模型生成）" : media.label} />
    </div>
    <div className="lb-zoom glass" role="toolbar" aria-label="图片缩放" onClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}>
      <button className="btn sm" title="缩小" aria-label="缩小" onClick={() => zoom.zoomBy(1 / 1.2)}><IcMin size={14} /></button>
      <span title="当前缩放" aria-live="polite">{Math.round(zoom.scale * 100)}%</span>
      <button className="btn sm" title="放大" aria-label="放大" onClick={() => zoom.zoomBy(1.2)}><IcPlus size={14} /></button>
      <span className="lb-zoom-sep" />
      <button className="btn sm" title="适应窗口（Esc 关闭 · 数字 0 复位）" onClick={zoom.fit}>适应</button>
      {toolbarExtra}
    </div>
  </>;
}
