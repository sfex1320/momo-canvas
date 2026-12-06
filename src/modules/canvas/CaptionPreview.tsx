import { useEffect, type ReactNode } from 'react';
import { renderCaption } from '../../core/imageCaption';
import { isAbortError } from '../../core/runControl';
import { useUi } from '../../core/stores/uiStore';
import { errMsg } from '../../core/utils';
import { Thumb } from '../../ui/Thumb';
import './caption.css';

/** 预览和最终输出共用排版/渲染；透明原图不与预览重复叠加。 */
export function CaptionPreview({ id, src, children }: { id: string; src: string; children: ReactNode }) {
  const spec = useUi(state => state.mediaEdit?.nodeId === id ? state.mediaEdit.caption : undefined);
  const preview = useUi(state => state.mediaEdit?.nodeId === id && state.mediaEdit.captionPreviewSource === src ? state.mediaEdit.captionPreview : undefined);
  useEffect(() => {
    const controller = new AbortController();
    const current = () => {
      const me = useUi.getState().mediaEdit;
      return !controller.signal.aborted && me?.nodeId === id && me.mode === 'caption' && me.caption === spec;
    };
    useUi.getState().patchMediaEdit({ captionPreview: undefined, captionPreviewSource: undefined, captionError: undefined, captionPreviewBusy: !!spec?.text.trim() });
    if (!spec?.text.trim()) return () => controller.abort();
    const timer = window.setTimeout(() => {
      void renderCaption(src, spec, controller.signal).then(result => {
        if (current()) useUi.getState().patchMediaEdit({ captionPreview: result, captionPreviewSource: src, captionPreviewBusy: false });
      }).catch(error => {
        if (current() && !isAbortError(error)) useUi.getState().patchMediaEdit({ captionError: errMsg(error), captionPreviewBusy: false });
      });
    }, 90);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [id, src, spec]);
  return <div className="es-wrap es-caption-wrap">
    <div className="es-caption-source" style={{ visibility: preview ? 'hidden' : undefined }}>{children}</div>
    {preview ? <div className="es-ov es-caption-preview" aria-label="配字实时预览" title={`实际字体：${preview.fontUsed} · ${Number(preview.fontSize.toFixed(2))} px`}>
      <Thumb src={preview.src} alt="配字实时预览" className="es-caption-image" />
    </div> : null}
  </div>;
}
