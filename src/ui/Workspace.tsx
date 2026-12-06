import { useLayoutEffect, useRef, type PropsWithChildren } from "react";

/** 画布与侧栏共享的卡片容器；过窄时让侧栏覆盖，保留可操作的画布。 */
export function Workspace({ children }: PropsWithChildren) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const workspace = ref.current;
    if (!workspace) return;
    let observed: Element[] = [];
    const measure = () => {
      const sidebar = observed.find(element => element.matches('.agent-panel,.gallery-dock'));
      const styles = getComputedStyle(workspace);
      const innerWidth = workspace.clientWidth - parseFloat(styles.paddingLeft) - parseFloat(styles.paddingRight);
      const sidebarWidth = sidebar?.getBoundingClientRect().width ?? 0;
      const layout = sidebarWidth && innerWidth - sidebarWidth - parseFloat(styles.columnGap) < 560 ? 'overlay' : 'split';
      if (workspace.dataset.layout !== layout) workspace.dataset.layout = layout;
    };
    const resize = new ResizeObserver(measure);
    resize.observe(workspace);
    const sync = () => {
      observed.forEach(element => resize.unobserve(element));
      observed = [...workspace.children].filter(element => element.matches('.canvas-wrap,.agent-panel,.gallery-dock'));
      observed.forEach(element => resize.observe(element, { box: 'border-box' }));
      measure();
    };
    // 只看直属卡片替换，兼容助手首次按需加载；不观察节点或画布内容。
    const cards = new MutationObserver(sync);
    cards.observe(workspace, { childList: true });
    sync();
    return () => { cards.disconnect(); resize.disconnect(); };
  }, []);
  return <div className="workspace" ref={ref}>{children}</div>;
}
