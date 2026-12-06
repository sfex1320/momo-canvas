import { useLayoutEffect, useState, type RefObject } from 'react';

/** 添加入口保持原尺寸；左下条原位逐级收窄，小地图单独避让。 */
export function useCanvasDockLayout(
  wrapRef: RefObject<HTMLDivElement | null>,
  dockRef: RefObject<HTMLDivElement | null>,
  controlsRef: RefObject<HTMLDivElement | null>,
  zen: boolean,
  showMinimap: boolean,
  zoomPct: number,
) {
  const [level, setLevel] = useState(0);
  useLayoutEffect(() => {
    const wrap = wrapRef.current, dock = dockRef.current, controls = controlsRef.current;
    if (zen || !wrap || !dock || !controls) return;
    const set = (element: HTMLElement, name: string, value: string) => {
      if (element.style.getPropertyValue(name) !== value) element.style.setProperty(name, value);
    };
    const measure = () => {
      const css = getComputedStyle(dock), width = wrap.clientWidth;
      const bottom = parseFloat(css.bottom);
      // 从不受可用宽度影响的入口测量本来尺寸，不先切换密度或重置宽度再读布局。
      const items = [...dock.querySelectorAll<HTMLElement>('.dock-item,.dock-sep')];
      const naturalWidth = items.reduce((sum, item) => {
        const style = getComputedStyle(item);
        return sum + item.getBoundingClientRect().width + parseFloat(style.marginLeft) + parseFloat(style.marginRight);
      }, parseFloat(css.paddingLeft) + parseFloat(css.paddingRight) + parseFloat(css.borderLeftWidth) + parseFloat(css.borderRightWidth))
        + Math.max(0, items.length - 1) * parseFloat(css.columnGap);
      const controlsLeft = controls.offsetLeft;
      // 同一份真实控件在绘制前离屏测各级自然宽度，包含「更多」；不以当前收窄宽度反推完整布局。
      const probe = controls.cloneNode(true) as HTMLDivElement;
      probe.setAttribute('aria-hidden', 'true');
      probe.inert = true;
      Object.assign(probe.style, { position: 'absolute', visibility: 'hidden', pointerEvents: 'none',
        left: '0px', top: '0px', bottom: 'auto', width: 'max-content', maxWidth: 'none', overflow: 'visible',
        marginLeft: 'var(--sp-4)', marginRight: 'var(--dock-control-gap, var(--sp-2))' });
      wrap.appendChild(probe);
      // 间距令牌可能是 calc() 表达式，须通过实际 CSS 属性读取已换算的像素。
      const probeStyle = getComputedStyle(probe);
      const edge = parseFloat(probeStyle.marginLeft);
      const gap = parseFloat(probeStyle.marginRight);
      const available = Math.max(0, width - edge * 2);
      const centeredLeft = (width - Math.min(naturalWidth, available)) / 2;
      const widths: number[] = [];
      try {
        for (let candidate = 0; candidate <= 5; candidate++) {
          probe.dataset.level = String(candidate);
          widths.push(probe.getBoundingClientRect().width);
        }
      } finally { probe.remove(); }
      // 始终用完整坞的居中位置判级，避免贴右后的宽度反过来触发居中、来回跳动。
      const room = centeredLeft - gap - controlsLeft;
      let next = widths.findIndex(value => value <= room);
      if (next < 0) next = 6; // 左下条不再收窄，添加坞改从其右侧起排。
      const current = Number(controls.dataset.level ?? 0);
      if (next < current) {
        // 恢复需多留 2px，临界处往返 1px 不会在相邻级别间抖动。
        const restored = widths.findIndex((value, index) => index < current && value + 2 <= room);
        next = restored < 0 ? current : restored;
      }
      controls.dataset.level = String(next);
      setLevel(previous => previous === next ? previous : next);
      const left = next === 6 ? controlsLeft + widths[5] + gap : centeredLeft;
      const dockAvailable = next === 6 ? Math.max(0, width - edge - left) : available;
      const dockWidth = Math.min(naturalWidth, dockAvailable);
      set(wrap, '--dock-after-controls', left + 'px');
      dock.dataset.align = next === 6 ? 'after-controls' : 'center';
      const dockTop = bottom + dock.offsetHeight;
      const controlsBottom = parseFloat(getComputedStyle(controls).bottom);
      dock.dataset.density = naturalWidth > dockAvailable + .5 ? 'scroll' : 'full';
      set(wrap, '--dock-top', dockTop + 'px');
      const minimap = wrap.querySelector<HTMLElement>('.react-flow__minimap');
      let mapBottom = edge;
      if (minimap) {
        const mapLeft = width - edge - minimap.offsetWidth;
        if (mapLeft < left + dockWidth + gap && width - edge > left - gap) mapBottom = dockTop + gap;
        if (mapLeft < controlsLeft + controls.offsetWidth + gap && width - edge > controlsLeft - gap) {
          mapBottom = Math.max(mapBottom, controlsBottom + controls.offsetHeight + gap);
        }
      }
      set(wrap, '--minimap-bottom', mapBottom + 'px');
    };
    const resize = new ResizeObserver(measure);
    [wrap, dock, controls, ...dock.querySelectorAll('.di-label'), wrap.querySelector('.react-flow__minimap')].forEach(element => {
      if (element) resize.observe(element, { box: 'border-box' });
    });
    document.fonts.addEventListener('loadingdone', measure);
    measure();
    return () => {
      resize.disconnect();
      document.fonts.removeEventListener('loadingdone', measure);
      wrap.style.removeProperty('--dock-after-controls');
      wrap.style.removeProperty('--dock-top');
      wrap.style.removeProperty('--minimap-bottom');
    };
  }, [wrapRef, dockRef, controlsRef, zen, showMinimap, zoomPct]);
  return level;
}
