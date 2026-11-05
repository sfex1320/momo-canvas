import {useEffect, useRef, type ReactNode, type RefObject} from 'react';
import {PopLayer} from '../../../ui/PopSelect';
import {IcClose} from '../../../ui/icons';

/** 复用浮层栈及侧向定位；焦点留在当前侧窗，关闭后返回原入口。 */
export function PartsPopover({anchorRef, title, label, className, children, footer, onClose}: {
  anchorRef: RefObject<HTMLElement | null>; title: string; label: string; className: string;
  children: ReactNode; footer?: ReactNode; onClose: () => void;
}) {
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const anchor = anchorRef.current?.querySelector<HTMLElement>('.qe-item-trigger') ?? anchorRef.current;
    content.current?.querySelector<HTMLElement>('button')?.focus({preventScroll: true});
    return () => {if (anchor?.isConnected) anchor.focus({preventScroll: true});};
  }, [anchorRef]);
  return <PopLayer anchorRef={anchorRef} side onClose={onClose} className={`qe-popover ${className}`}>
    <div ref={content} className="qe-popover-content" role="dialog" aria-label={label} onKeyDown={e => {
      if (e.key !== 'Tab' || !content.current?.contains(e.target as Node)) return;
      const layer = content.current.closest('.pop-layer');
      const layers = document.querySelectorAll('body > .pop-layer');
      if (layers[layers.length - 1] !== layer) return;
      const controls = Array.from(content.current.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),summary')).filter(el => el.getClientRects().length);
      const first = controls[0], last = controls[controls.length - 1];
      if (e.shiftKey && document.activeElement === first) {e.preventDefault(); last?.focus();}
      else if (!e.shiftKey && document.activeElement === last) {e.preventDefault(); first?.focus();}
    }}>
      <header className="qe-popover-head"><h3>{title}</h3><button className="icon-btn" aria-label={`关闭${label}`} onClick={onClose}><IcClose size={16}/></button></header>
      <div className="qe-popover-scroll">{children}</div>
      {footer && <footer className="qe-popover-foot">{footer}</footer>}
    </div>
  </PopLayer>;
}
