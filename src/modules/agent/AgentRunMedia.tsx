import { useImageDims } from '../../core/imageInfo';
import { Thumb } from '../../ui/Thumb';
import { VideoThumb, useVideoDims } from '../../ui/VideoThumb';
import type { AgentRunResultView } from './agentRunPresentation';

/** 只读取输出尺寸与封面，不触发生成；预览点击仍是定位画布。 */
export function AgentRunMedia({ result, locate }: { result: AgentRunResultView; locate: () => void }) {
  const image = useImageDims(result.previewKind !== 'video' && result.previewKind !== 'audio' ? result.previewSrc : undefined);
  const video = useVideoDims(result.previewKind === 'video' ? result.previewSrc : undefined);
  const actual = image ?? video;
  const size = result.dimensions ?? (actual ? `${actual.w}×${actual.h}` : undefined);
  const label = `${result.title}${size ? ' · ' + size : ''}`;
  if (!result.previewSrc) return null;
  if (result.previewKind === 'audio') return <div className="ag-run-audio-preview"><audio controls preload="none" src={result.previewSrc} aria-label={result.title}/><button className="btn sm" disabled={!result.available} onClick={locate}>定位音频</button></div>;
  return <button className="ag-run-derived-preview" disabled={!result.available} title={label} aria-label={`定位${result.kind === 'derived' ? '派生' : '媒体'}成果：${result.title}`} onClick={locate}>
    {result.previewKind === 'video' ? <VideoThumb src={result.previewSrc} previewOnClick={false} title={label} /> : <Thumb src={result.previewSrc} alt={label} />}
    {size ? <span className="ag-run-media-size">{size}</span> : null}
  </button>;
}
