import { useEffect, useState, useRef, type RefObject } from 'react';
import { PopLayer } from '../../ui/PopSelect';
import { IcFit, IcMin, IcPlay, IcPlus, IcRedo, IcSearch, IcUndo } from '../../ui/icons';

/** 只调整入口可见性，所有动作与画布快捷键继续共用原回调。 */
export function CanvasViewControls({ controlsRef, level, zoomPct, canUndo, canRedo, hotkeys,
  onRun, onUndo, onRedo, onZoomIn, onZoomOut, onResetZoom, onFit }: {
  controlsRef: RefObject<HTMLDivElement | null>;
  level: number;
  zoomPct: number;
  canUndo: boolean;
  canRedo: boolean;
  hotkeys: { undo: string; redo: string; fitView: string };
  onRun: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onFit: () => void;
}) {
  const [open, setOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (level < 2) setOpen(false); }, [level]);
  const hidden = [
    { action: 'zoomIn', from: 5, label: '放大', icon: <IcPlus size={17} />, run: onZoomIn },
    { action: 'zoomOut', from: 3, label: '缩小', icon: <IcMin size={17} />, run: onZoomOut },
    { action: 'percent', from: 4, label: `当前百分比 ${zoomPct}%`, icon: <IcSearch size={17} />, run: onResetZoom },
    { action: 'fitView', from: 2, label: '适应全部', icon: <IcFit size={17} />, run: onFit },
  ].filter(item => level >= item.from);
  return <div className="view-ctrl glass" ref={controlsRef} data-level={level}>
    <button className="run-all-btn" title="运行全部" aria-label="运行全部" onClick={onRun}>
      <IcPlay size={15} /><span className="vc-run-label">运行全部</span>
    </button>
    <div className="vc-sep" />
    <button className="icon-btn" title={`撤销 (${hotkeys.undo.toUpperCase() || '未绑定'})`} disabled={!canUndo} style={{ opacity: canUndo ? 1 : 0.35 }} onClick={onUndo}>
      <IcUndo size={17} />
    </button>
    <button className="icon-btn" title={`重做 (${hotkeys.redo.toUpperCase() || '未绑定'})`} disabled={!canRedo} style={{ opacity: canRedo ? 1 : 0.35 }} onClick={onRedo}>
      <IcRedo size={17} />
    </button>
    <div className="vc-sep vc-zoom-sep" />
    <button className="icon-btn vc-zoom-in" title="放大" onClick={onZoomIn}><IcPlus size={17} /></button>
    <div className="zoom-pct">{zoomPct}%</div>
    <button className="icon-btn vc-zoom-out" title="缩小" onClick={onZoomOut}><IcMin size={17} /></button>
    <button className="icon-btn vc-fit" title={`适应全部 (${hotkeys.fitView.toUpperCase()})`} onClick={onFit}><IcFit size={17} /></button>
    <div className="vc-more" ref={moreRef}>
      <button className="icon-btn vc-more-trigger" title="更多" aria-label="更多" aria-haspopup="menu" aria-expanded={open && level >= 2}
        onClick={() => setOpen(value => !value)}><span aria-hidden="true">⋯</span></button>
      {open && hidden.length > 0 ? <PopLayer anchorRef={moreRef} up onClose={() => setOpen(false)} className="vc-more-pop">
        <div className="pop-list" role="menu">
          {hidden.map(item => <button key={item.action} type="button" className="pop-item" role="menuitem" data-action={item.action}
            title={item.action === 'percent' ? '恢复为 100%' : item.label} onClick={() => { item.run(); setOpen(false); }}>
            <span className="pi-icon">{item.icon}</span><span className="pi-text"><span className="pi-label">{item.label}</span></span>
          </button>)}
        </div>
      </PopLayer> : null}
    </div>
  </div>;
}
