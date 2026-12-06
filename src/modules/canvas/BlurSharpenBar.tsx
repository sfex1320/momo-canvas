import { useEffect, useState } from 'react';
import { useUi } from '../../core/stores/uiStore';
import { useBoard } from '../../core/stores/boardStore';
import { nodeMainImage } from '../../core/nodeImages';
import { imageDims } from '../../core/imageInfo';
import { brushLimit } from '../../core/maskCanvas';
import { applyBlurSharpen, blurSharpenTaskId } from '../../core/blurSharpenRuntime';
import { abortNode, useRunTasks } from '../../core/runControl';
import { NumberInput } from '../../ui/NumberInput';
import { IcBlurSharpen, IcCheck, IcClose, IcLoading, IcUndo, IcTrash } from '../../ui/icons';
import './blurSharpen.css';

/** 复用节点编辑会话；主滑杆与选区工具分别成行。 */
export function BlurSharpenBar({ id }: { id: string }) {
  const me = useUi(s => s.mediaEdit?.nodeId === id && s.mediaEdit.mode === 'blurSharpen' ? s.mediaEdit : null);
  const running = useRunTasks(s => !!s.tasks[blurSharpenTaskId(id)]);
  const src = useBoard(s => nodeMainImage(s.nodes.find(n => n.id === id), s.nodes, s.edges));
  const [maximum, setMaximum] = useState(2048);
  useEffect(() => {
    let alive = true;
    if (src) void imageDims(src).then(dims => { if (alive && dims) setMaximum(brushLimit(dims)); }).catch(() => {});
    return () => { alive = false; };
  }, [src]);
  if (!me) return null;
  const patch = useUi.getState().patchMediaEdit, close = useUi.getState().closeMediaEdit;
  const mode = me.filterMode ?? 'blur', blur = mode === 'blur';
  const value = blur ? me.blurRadius ?? 8 : me.sharpenAmount ?? 60;
  const max = blur ? 100 : 200, step = blur ? .5 : 1;
  const setValue = (raw: number) => {
    const value = Math.max(0, Math.min(max, Math.round(raw / step) * step));
    patch({ ...(blur ? { blurRadius: value } : { sharpenAmount: value }), filterError: undefined });
  };
  const setBrush = (raw: number) => patch({ brush: Math.max(4, Math.min(maximum, Math.round(raw))) });
  return <div className="ne-edit-session bs-session gp-scope" role="group" aria-label="模糊锐化编辑会话">
    <span className="nt-label"><IcBlurSharpen size={14} />模糊锐化</span>
    <span className="nt-seg" role="group" aria-label="处理方式">
      {(['blur', 'sharpen'] as const).map(value => <button key={value} className={mode === value ? 'on' : ''} aria-pressed={mode === value} disabled={running} onClick={() => patch({ filterMode: value, filterError: undefined })}>{value === 'blur' ? '模糊' : '锐化'}</button>)}
    </span>
    <label className="bs-strength" title={blur ? '高斯模糊半径（原图像素）' : '锐化强度；半径随原图尺寸自动调整'}>
      <input style={{ backgroundSize: `${value / max * 100}% var(--sp-1), 100% var(--sp-1)` }} type="range" className="range" aria-label={blur ? '模糊半径滑杆' : '锐化强度滑杆'} min={0} max={max} step={step} value={value} disabled={running}
        onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); patch({ filterDragging: true }); }}
        onPointerUp={() => patch({ filterDragging: false })} onPointerCancel={() => patch({ filterDragging: false })}
        onChange={e => setValue(Number(e.target.value))} />
      <NumberInput key={mode} className="input sm" aria-label={blur ? '模糊半径' : '锐化强度'} min={0} max={max} step={step} value={value} disabled={running} onChange={e => setValue(Number(e.target.value))} />
      <span>{blur ? 'px' : '%'}</span>
    </label>
    <span className="bs-actions">
      <button className={`nt-btn ${me.filterCompare ? 'on' : ''}`} aria-pressed={!!me.filterCompare} title="切换原图与处理预览" onClick={() => patch({ filterCompare: !me.filterCompare })}>对比</button>
      <button className="nt-btn" onClick={() => { abortNode(blurSharpenTaskId(id)); close(); }}><IcClose size={13} />取消</button>
      <button className="nt-btn primary" disabled={running || !!me.filterError || !src} onClick={() => void applyBlurSharpen(id)}>{running ? <IcLoading size={13} /> : <IcCheck size={14} />}{running ? '处理中' : '应用'}</button>
    </span>
    <div className="bs-selection" role="group" aria-label="作用范围">
      <span className="nt-seg" role="group" aria-label="选区工具">
        {([['brush', '涂抹'], ['rect', '框选'], ['ellipse', '椭圆'], ['eraser', '橡皮']] as const).map(([tool, label]) => <button key={tool} disabled={running} className={me.tool === tool ? 'on' : ''} title={tool === 'rect' || tool === 'ellipse' ? '拖拽选区；Alt 减选，Shift 正圆' : 'Alt 减选；[ 缩小笔刷，] 放大笔刷'} onClick={() => patch({ tool })}>{label}</button>)}
      </span>
      <label className="nt-brush ne-brush bs-brush" title="笔刷直径（原图像素）">
        <span>笔刷</span><input style={{ backgroundSize: `${Math.max(0, (me.brush - 4) / (maximum - 4)) * 100}% var(--sp-1), 100% var(--sp-1)` }} className="range" type="range" aria-label="笔刷大小滑杆" min={4} max={maximum} value={me.brush} disabled={running} onChange={e => setBrush(Number(e.target.value))} />
        <NumberInput className="input" aria-label="笔刷大小（原图像素）" min={4} max={maximum} value={me.brush} disabled={running} onChange={e => setBrush(Number(e.target.value))} /><span>px</span>
      </label>
      <span className="bs-mask-actions"><button className="nt-btn" title="撤销一步涂选" aria-label="撤销选区" disabled={running} onClick={() => patch({ undoTick: me.undoTick + 1 })}><IcUndo size={13} /></button><button className="nt-btn" title="清空选区，处理整张图" aria-label="清空选区" disabled={running} onClick={() => patch({ clearTick: me.clearTick + 1 })}><IcTrash size={13} /></button></span>
      <span className="gp-hint bs-scope" role="status">{me.filterError || (me.filterCompare ? '正在查看原图' : me.mask ? '已涂选：仅处理选区内' : '未涂选：处理整张图')}{me.filterPreviewBusy && !me.filterError && !me.filterCompare ? ' · 预览中' : ''}</span>
    </div>
  </div>;
}
