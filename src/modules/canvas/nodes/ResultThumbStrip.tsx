import { useEffect, useRef, useState } from "react";
import { PopLayer } from "../../../ui/PopSelect";
import { Thumb } from "../../../ui/Thumb";
import { VideoThumb } from "../../../ui/VideoThumb";
import { IcRows } from "../../../ui/icons";

/** 与 CSS 的 --sp-* 同步：40px 格、4px 间距/内边距、左右各 8px 外边距。 */
export function ResultThumbStrip({ results, picked = 0, nodeWidth, kind = "image", onPick, onCompare }: {
  results: readonly string[];
  picked?: number;
  nodeWidth: number;
  kind?: "image" | "video";
  onPick: (index: number, src: string) => void;
  onCompare?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  // 空旧结果只过滤展示，picked 始终写回原数组索引。
  const entries = results.map((src, index) => ({ src, index })).filter(({src}) => typeof src === "string" && !!src.trim());
  const slots = Math.max(1, Math.floor((nodeWidth - 16 - 8 + 4) / 44));
  const imageSlots = Math.max(1, slots - (onCompare ? 1 : 0));
  const visibleCount = entries.length > imageSlots ? Math.max(0, imageSlots - 1) : entries.length;
  const hiddenCount = entries.length - visibleCount;
  useEffect(() => setOpen(false), [results, nodeWidth, kind]);
  if (entries.length < 2) return null;

  const thumbnail = ({src, index}: {src: string; index: number}) => <button
    key={index}
    className={`result-thumb ${index === picked ? "on" : ""}`}
    aria-label={`选用第 ${index + 1} ${kind === "video" ? "段视频" : "张图片"}`}
    aria-pressed={index === picked}
    onClick={() => { onPick(index, src); setOpen(false); }}
  >
    {kind === "video" ? <VideoThumb src={src} previewOnClick={false} /> : <Thumb src={src} alt="" />}
  </button>;

  return <div className="media-thumbs nodrag" onClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}>
    {entries.slice(0, visibleCount).map(thumbnail)}
    {hiddenCount > 0 ? <button
      ref={anchorRef}
      className={`result-more ${entries.slice(visibleCount).some(e => e.index === picked) ? "on" : ""}`}
      title={`展开全部 ${entries.length} 个结果`}
      aria-label={`还有 ${hiddenCount} 个结果，展开全部`}
      aria-haspopup="dialog" aria-expanded={open}
      onClick={() => setOpen(v => !v)}
    >+{hiddenCount}<span aria-hidden="true">▾</span></button> : null}
    {onCompare ? <button className="icon-btn result-compare" title={`对比视图：${entries.length} 张并排挑图`} aria-label="对比视图" onClick={onCompare}><IcRows size={13} /></button> : null}
    {open && hiddenCount > 0 ? <PopLayer anchorRef={anchorRef} onClose={() => setOpen(false)} className="media-thumbs-pop">
      <section role="dialog" aria-label="全部生成结果">
        <header><span>全部结果 · {entries.length}</span><button className="btn sm" onClick={() => setOpen(false)}>收起</button></header>
        <div className="result-thumb-grid">{entries.map(thumbnail)}</div>
      </section>
    </PopLayer> : null}
  </div>;
}
