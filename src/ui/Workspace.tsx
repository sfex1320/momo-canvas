import { useLayoutEffect, useRef, type PropsWithChildren } from "react";

/** 画布与侧栏共享的卡片容器；过窄时让侧栏覆盖，保留可操作的画布。 */
export function Workspace({ children, className }: PropsWithChildren<{ className?: string }>) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const workspace = ref.current;
    if (!workspace) return;
    let observed: Element[] = [];
    const measure = () => {
      const sidebars = observed.filter(element =>
        element.matches('.agent-panel:not(.is-closing),.gallery-dock:not(.is-closing),.wb-right-drawer-host:not(.is-closing)'),
      );
      const left = observed.find(element => element.matches('.wb-assets:not(.is-closing)'));
      const styles = getComputedStyle(workspace);
      const innerWidth = workspace.clientWidth - parseFloat(styles.paddingLeft) - parseFloat(styles.paddingRight);
      const width = [...sidebars, ...(left ? [left] : [])].reduce(
        (sum, element) => sum + element.getBoundingClientRect().width + parseFloat(styles.columnGap),
        0,
      );
      const layout = sidebars.length && innerWidth - width < 560 ? 'overlay' : 'split';
      if (workspace.dataset.layout !== layout) workspace.dataset.layout = layout;
    };
    const resize = new ResizeObserver(measure);
    resize.observe(workspace);
    const sync = () => {
      observed.forEach(element => resize.unobserve(element));
      observed = [...workspace.children].filter(element =>
        element.matches('.canvas-wrap,.wb-stage-viewport,.agent-panel,.gallery-dock,.wb-right-drawer-host,.wb-assets'),
      );
      observed.forEach(element => resize.observe(element, { box: 'border-box' }));
      measure();
    };
    const cards = new MutationObserver(sync);
    cards.observe(workspace, { childList: true, attributes: true, attributeFilter: ['class'] });
    sync();
    return () => { cards.disconnect(); resize.disconnect(); };
  }, []);
  return <div className={className ? `workspace ${className}` : "workspace"} ref={ref}>{children}</div>;
}
