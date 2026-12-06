/** VOSR 专属控件：沿用原生参数浮层与蒙版画笔。 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MaskPaintSurface } from './EditSurface';
import type { EnhanceLocalData } from '../../core/types';
import { PopSelect } from '../../ui/PopSelect';
import { NumberInput } from '../../ui/NumberInput';
import { Modal } from '../../ui/kit';
import { IcBrush, IcClose, IcImage, IcLayers, IcUndo } from '../../ui/icons';
import { canvasPng } from '../../core/imagePixels';
import { errMsg } from '../../core/utils';
import { toast } from '../../core/stores/uiStore';

export function SkinTextureStrength({ value, disabled, onChange }: { value?: number; disabled: boolean; onChange: (value: number | undefined) => void }) {
  const empty = useRef(false);
  return <>
    <div className="gp-sec-title">自定义强度<span className="gp-hint">0–1；留空用档位默认 0.8</span></div>
    <NumberInput className="input sm" aria-label="皮肤质感强度" min={0} max={1} step={.05} value={value ?? ''} placeholder="默认 0.8" disabled={disabled}
      onFocus={() => { empty.current = value === undefined; }}
      onChangeCapture={e => { empty.current = e.currentTarget.value === ''; }}
      onChange={e => { const n = e.currentTarget.valueAsNumber; if (n >= 0 && n <= 1) onChange(n); }}
      onBlur={() => { if (empty.current) onChange(undefined); }} />
  </>;
}

const TOOL_OPTIONS = [
  { value: 'brush', label: '画笔', icon: <IcBrush size={15} /> },
  { value: 'eraser', label: '橡皮', icon: <IcClose size={15} /> },
  { value: 'rect', label: '框选', icon: <IcLayers size={15} /> },
  { value: 'ellipse', label: '椭圆', icon: <IcImage size={15} /> },
];

function MaskDialog({ source, width, height, initial, onSave, onClose }: {
  source: string; width: number; height: number; initial?: EnhanceLocalData['skinTextureMask'];
  onSave: (mask: NonNullable<EnhanceLocalData['skinTextureMask']>) => void; onClose: () => void;
}) {
  const [mask, setMask] = useState(initial?.source === source ? initial.src : undefined);
  const [tool, setTool] = useState<'brush' | 'eraser' | 'rect' | 'ellipse'>('brush');
  const [brush, setBrush] = useState(Math.max(4, Math.round(Math.max(width, height) / 24)));
  const [undoTick, setUndo] = useState(0), [clearTick, setClear] = useState(0), [saving, setSaving] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !(e.target instanceof HTMLElement && e.target.closest('input,textarea'))) {
        e.preventDefault(); e.stopPropagation(); setUndo(v => v + 1);
      }
    };
    window.addEventListener('keydown', key, true); return () => window.removeEventListener('keydown', key, true);
  }, []);
  const save = async () => {
    setSaving(true);
    try {
      let src = mask;
      if (!src) {
        const c = document.createElement('canvas'); c.width = width; c.height = height;
        try { src = await canvasPng(c); } finally { c.width = c.height = 1; }
      }
      if (alive.current) { onSave({ src, source, width, height }); onClose(); }
    } catch (error) { if (alive.current) toast(errMsg(error), 'err'); } finally { if (alive.current) setSaving(false); }
  };
  return createPortal(<div className="skin-mask-modal"><Modal title="调整皮肤区" width={720} onClose={onClose}>
    <div className="skin-mask-editor gp-scope">
      <div className="skin-mask-toolbar">
        <PopSelect title="皮肤区工具" aria-label="皮肤区工具" triggerIcon value={tool} options={TOOL_OPTIONS} onChange={v => setTool(v as typeof tool)} />
        <label className="gp-hint">笔刷 <NumberInput className="input sm" aria-label="皮肤区笔刷" min={4} max={Math.max(width, height)} value={brush} onChange={e => setBrush(Math.max(4, e.currentTarget.valueAsNumber))} /></label>
        <button className="btn sm" onClick={() => setUndo(v => v + 1)}><IcUndo size={14} />撤销</button>
        <button className="btn sm" onClick={() => setClear(v => v + 1)}><IcClose size={14} />清空</button>
      </div>
      <div className="skin-mask-stage"><div className="es-wrap" style={{ aspectRatio: `${width}/${height}`, width: `min(100%, 560px, ${48 * width / height}vh)` }}>
        <img src={source} alt="原图皮肤选区" draggable={false} />
        <MaskPaintSurface src={source} tool={tool} brush={brush} undoTick={undoTick} clearTick={clearTick} initialMask={initial?.source === source ? initial.src : undefined} onMaskChange={setMask} />
      </div></div>
      <p className="gp-hint">红色是允许补细纹的区域；眼、唇、眉及发际线仍受保护。框选 / 椭圆按 Alt 减选，Shift 画正圆，Ctrl+Z 撤销。保存空选区会跳过质感；恢复自动请使用「自动皮肤区」。</p>
      <div className="skin-mask-toolbar"><button className="btn" disabled={saving} onClick={onClose}>取消</button><button className="btn primary" disabled={saving} onClick={() => void save()}>保存皮肤区</button></div>
    </div>
  </Modal></div>, document.body);
}

export function SkinTextureMaskControl({ source, dims, value, disabled, onChange }: {
  source?: string; dims: { w: number; h: number } | null; value?: EnhanceLocalData['skinTextureMask']; disabled: boolean;
  onChange: (mask: EnhanceLocalData['skinTextureMask']) => void;
}) {
  const [open, setOpen] = useState(false);
  return <>
    <div className="skin-mask-toolbar" title={value ? value.source === source ? '已保存手工选区' : '原图已变化，请重画或恢复自动' : '默认自动检测皮肤区域'}>
      <button className="btn sm" disabled={disabled || !source || !dims} onClick={() => setOpen(true)}><IcBrush size={14} />调整皮肤区</button>
      {value ? <button className="btn sm" disabled={disabled} onClick={() => onChange(undefined)}>自动皮肤区</button> : null}
    </div>
    {open && source && dims ? <MaskDialog key={source} source={source} width={dims.w} height={dims.h} initial={value} onClose={() => setOpen(false)} onSave={onChange} /> : null}
  </>;
}
