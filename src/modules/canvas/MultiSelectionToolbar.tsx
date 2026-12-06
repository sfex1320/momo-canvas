/** 多选只保留一条工具条，位置用实际测量外框换算到屏幕，不随画布缩放文字。 */
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '@xyflow/react';
import { useBoard } from '../../core/stores/boardStore';
import { pushError, useUi } from '../../core/stores/uiStore';
import type { ArrangeDirection } from '../../core/nodeArrange';
import { nodePlacementRects } from '../../core/nodePlacement';
import { getMultiSelectActions } from '../../core/multiSelectActions';
import { useRunTasks, abortNode } from '../../core/runControl';
import { errMsg } from '../../core/utils';
import { PopSelect, type PopOption } from '../../ui/PopSelect';
import { IcWand, IcGrid, IcPlay, IcEyeOff, IcCopy, IcGroup, IcDownload, IcTrash, IcLibrary, IcEdit, IcUpscale, IcResize, IcBroom, IcText, IcStop, IcLayers, IcChevronD } from '../../ui/icons';
import './multiSelection.css';

const MultiSelectionActionCard = lazy(() => import('./MultiSelectionActionCard'));

type Action = { id: string; label: string; icon: ReactNode; count: number; children?: PopOption[] };
const alignmentOptions: PopOption[] = [
  ['left', '左对齐'], ['right', '右对齐'], ['top', '顶对齐'], ['bottom', '底对齐'],
  ['centerX', '水平居中'], ['centerY', '垂直居中'], ['distributeX', '横向等距'], ['distributeY', '纵向等距'],
].map(([value, label]) => ({ value, label, icon: <IcGrid size={14} /> }));

/** 画布和工具条公用这一入口，过渡只存在于本次排列期间。 */
let lastArrangement: { key: string; direction: ArrangeDirection; span: number } | undefined;
let arrangeQueue = Promise.resolve();
export function arrangeSelection(mode: Parameters<ReturnType<typeof useBoard.getState>['arrangeSelected']>[0] = 'smart') {
  const selection = () => { const s = useBoard.getState(); return s.activeId + '\0' + s.nodes.filter(n => n.selected).map(n => n.id).sort().join('\0'); };
  const key = selection();
  arrangeQueue = arrangeQueue.then(() => {
    if (key !== selection()) return;
    const direction = mode === 'smart' && lastArrangement?.key === key ? lastArrangement.direction === 'row' ? 'column' : 'row' : undefined;
    const flow = document.querySelector('.react-flow');
    flow?.classList.add('multi-arranging');
    return useBoard.getState().arrangeSelected(mode, direction, direction ? lastArrangement?.span : undefined).then(result => {
      if (mode === 'smart' && result?.message && key === selection()) {
        lastArrangement = { key, direction: result.direction, span: result.direction === 'row' ? result.columns : result.rows };
        useUi.getState().toast(result.message);
      } else lastArrangement = undefined;
    }).finally(() => window.setTimeout(() => flow?.classList.remove('multi-arranging'), 220));
  }).catch(e => pushError('排列节点', errMsg(e)));
}

export function MultiSelectionToolbar({ runnableKinds, onBatchEnhance }: {
  runnableKinds: readonly string[];
  onBatchEnhance: (ids: string[], at: { x: number; y: number }) => void;
}) {
  const nodes = useBoard(s => s.nodes), boardId = useBoard(s => s.activeId);
  const selected = useMemo(() => nodes.filter(n => n.selected), [nodes]);
  const capabilities = useMemo(() => getMultiSelectActions(selected, runnableKinds), [selected, runnableKinds]);
  const transform = useStore(s => s.transform), domNode = useStore(s => s.domNode);
  const flowWidth = useStore(s => s.width);
  const [size, setSize] = useState({ width: 0, height: 40 });
  const [card, setCard] = useState<'reverse' | 'denoise' | 'resize' | null>(null);
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState(() => {
    let language: 'zh' | 'en' = 'zh';
    try { if (localStorage.getItem('momo:reverse-prompt-language') === 'en') language = 'en'; } catch { /* 禁用存储时保留本次选择。 */ }
    return { language, mode: 'append' as 'replace' | 'append', strength: 50, longSide: 2048 };
  });
  const root = useRef<HTMLDivElement>(null), cardAnchor = useRef<HTMLSpanElement>(null);
  const selectionKey = selected.map(n => n.id).sort().join('\0');
  useEffect(() => { lastArrangement = undefined; }, [boardId, selectionKey]);
  const targetId = capabilities.textTargetId;
  const reverseTaskId = targetId ? `reverse-prompt:${targetId}` : '';
  const reversing = useRunTasks(s => !!s.tasks[reverseTaskId]);
  useEffect(() => { setCard(null); setBusy(false); }, [boardId, selectionKey]);
  useEffect(() => {
    if (selected.length < 2) return;
    domNode?.classList.add('multi-selection-active');
    return () => domNode?.classList.remove('multi-selection-active');
  }, [selected.length >= 2, domNode]);
  useLayoutEffect(() => {
    if (!root.current) return;
    const measure = () => { if (root.current) setSize({ width: root.current.offsetWidth, height: root.current.offsetHeight }); };
    const observer = new ResizeObserver(measure); observer.observe(root.current); measure();
    return () => observer.disconnect();
  }, [selected.length >= 2, domNode]);

  const rects = useMemo(() => {
    const ids = new Set(selected.map(n => n.id));
    return nodePlacementRects(nodes).filter(n => ids.has(n.id));
  }, [nodes, selected]);
  if (selected.length < 2 || !domNode || !rects.length) return null;
  const canvas = domNode.getBoundingClientRect();
  const leftEdge = Math.max(8, canvas.left + 8), rightEdge = Math.min(window.innerWidth - 8, canvas.left + flowWidth - 8);
  const available = Math.max(120, rightEdge - leftEdge);
  const x = Math.min(...rects.map(n => n.x)), y = Math.min(...rects.map(n => n.y));
  const right = Math.max(...rects.map(n => n.x + n.width)), bottom = Math.max(...rects.map(n => n.y + n.height));
  const center = canvas.left + transform[0] + (x + right) / 2 * transform[2];
  const screenTop = canvas.top + transform[1] + y * transform[2], screenBottom = canvas.top + transform[1] + bottom * transform[2];
  const below = screenTop - size.height - 12 < canvas.top + 8;
  const left = Math.max(leftEdge, Math.min(center - size.width / 2, rightEdge - size.width));
  const top = below ? screenBottom + 12 : screenTop - size.height - 12;

  const ids = selected.map(n => n.id);
  const perform = (label: string, fn: () => Promise<unknown>) => {
    setBusy(true);
    void fn().catch(e => pushError(label, errMsg(e))).finally(() => setBusy(false));
  };
  const startReverse = (writeMode: 'replace' | 'append', chosenLanguage?: 'zh' | 'en') => {
    const language = chosenLanguage ?? settings.language;
    if (!targetId) return;
    setCard(null);
    void import('../../core/multiSelectReverse').then(m => m.startReversePrompt({ imageIds: capabilities.imageIds, targetId, mode: writeMode, language }))
      .catch(e => pushError('反推提示词', errMsg(e)));
  };
  const openReverse = () => {
    const target = selected.find(n => n.id === targetId), data = target?.data as Record<string, unknown> | undefined;
    const content = target?.type === 'llmText' ? data?.result : data?.text;
    if (typeof content === 'string' && content.trim()) { setSettings(s => ({ ...s, mode: 'append' })); setCard('reverse'); }
    else startReverse('replace');
  };
  const act = (id: string) => {
    const board = useBoard.getState();
    if (id === 'smartArrange') arrangeSelection();
    else if (id === 'ignore') board.toggleIgnoreSelected();
    else if (id === 'duplicate') board.duplicateSelected();
    else if (id === 'group') board.groupSelected();
    else if (id === 'ungroup') board.ungroupSelected();
    else if (id === 'delete') board.removeElements(ids);
    else if (id === 'reverse') reversing ? abortNode(reverseTaskId) : openReverse();
    else if (id === 'stopReverse') abortNode(reverseTaskId);
    else if (id === 'enhance') onBatchEnhance(capabilities.imageIds, { x: left, y: top + size.height });
    else if (id === 'denoise' || id === 'resize') setCard(id);
    else if (id === 'run') perform('运行所选', async () => (await import('../../core/multiSelectRuntime')).runSelectedNodes(ids));
    else if (id === 'save') perform('批量保存', async () => (await import('../../core/multiSelectRuntime')).saveSelectedMedia(ids));
    else if (id === 'assets') perform('存入资产库', async () => (await import('../../core/multiSelectRuntime')).collectSelectedImages(ids));
    else if (id === 'tailSequence') perform('首尾帧连拍', async () => (await import('../../core/runner')).runTailSequence(ids));
    else if (alignmentOptions.some(option => option.value === id)) arrangeSelection(id as Parameters<typeof arrangeSelection>[0]);
  };
  const definitions: Record<string, [string, ReactNode]> = {
    smartArrange: ['智能排列', <IcWand size={15} />], align: ['对齐与分布', <IcGrid size={15} />],
    run: ['运行所选', <IcPlay size={15} />], ignore: [capabilities.allIgnored ? '取消忽略' : '忽略', <IcEyeOff size={15} />],
    duplicate: ['创建副本', <IcCopy size={15} />], group: ['打包成组', <IcGroup size={15} />], ungroup: ['解散组', <IcLayers size={15} />],
    save: [capabilities.allImages ? '保存到文件夹' : '保存', <IcDownload size={15} />], assets: ['存入资产库', <IcLibrary size={15} />],
    batchEdit: ['批量编辑', <IcEdit size={15} />], tailSequence: ['首尾帧连拍', <IcGrid size={15} />],
    reverse: [reversing ? '取消反推' : '反推提示词', reversing ? <IcStop size={15} /> : <IcText size={15} />], delete: ['删除', <IcTrash size={15} />],
  };
  const actions: Action[] = capabilities.actions.map(item => {
    const [label, icon] = definitions[item.id];
    return { ...item, label, icon, children: item.id === 'align' ? alignmentOptions : item.id === 'batchEdit' ? [
      { value: 'enhance', label: '批量放大…', icon: <IcUpscale size={14} /> },
      { value: 'denoise', label: '本地去噪…', icon: <IcBroom size={14} /> },
      { value: 'resize', label: '调整尺寸…', icon: <IcResize size={14} /> },
    ] : undefined };
  });
  // 反推和批量编辑优先露出；余下操作保持固定顺序进入更多。
  const priority = ['smartArrange', 'align', 'reverse', 'batchEdit', 'run', 'ignore', 'duplicate', 'save', 'group', 'ungroup', 'assets', 'tailSequence', 'delete'];
  actions.sort((a, b) => priority.indexOf(a.id) - priority.indexOf(b.id));
  const direct: Action[] = [], overflow: Action[] = [];
  let used = 72 + 82;
  for (const item of actions) {
    const width = item.label.length * 13 + (item.children ? 50 : 38);
    if (used + width <= available - 24) { direct.push(item); used += width; } else overflow.push(item);
  }
  const hint = (item: Action) => item.id === 'smartArrange' ? '再点一次换方向' : item.count < selected.length ? `对其中 ${item.count} 个生效` : `对所选 ${item.count} 个生效`;
  const option = (item: Action): PopOption => ({ value: item.id, label: item.label, icon: item.icon,
    desc: item.count ? hint(item) : '所选节点暂无可保存内容', disabled: busy || !item.count, children: item.children });
  return createPortal(<>
    <div ref={root} className="multi-toolbar glass nodrag nopan nowheel" role="toolbar" aria-label="多选节点工具条"
      data-placement={below ? 'bottom' : 'top'} style={{ left, top, maxWidth: available }} onPointerDown={e => e.stopPropagation()}>
      <span className="multi-count">已选 {selected.length}</span><span className="nt-sep" />
      {direct.map(item => item.children ? <span key={item.id} className="multi-action-select"><span className="multi-pop-icon">{item.icon}</span><PopSelect value="" placeholder={item.label} title={item.label} aria-label={item.label}
        triggerTitle={`${item.label} · ${hint(item)}`} triggerIcon options={item.children.map(opt => ({ ...opt, desc: hint(item) }))} disabled={busy} onChange={act} /></span> :
        <button key={item.id} className={`nt-btn ${item.id === 'delete' || item.id === 'reverse' && reversing ? 'danger' : ''}`} title={item.count ? `${item.label} · ${hint(item)}` : '所选节点暂无可保存内容'} disabled={busy || !item.count} onClick={() => act(item.id)}>{item.icon}{item.label}</button>)}
      {overflow.length > 0 && <span className="multi-action-select"><span className="multi-pop-icon"><IcChevronD size={14} /></span><PopSelect value="" placeholder="更多" title="多选操作" aria-label="更多多选操作" triggerIcon options={overflow.map(option)} onChange={act} disabled={busy} /></span>}
      <span ref={cardAnchor} className="multi-card-anchor" />
    </div>
    {card && <Suspense fallback={null}><MultiSelectionActionCard key={card} card={card} cardAnchor={cardAnchor} ids={ids} imageCount={capabilities.imageIds.length} busy={busy}
      settings={settings} setSettings={setSettings} onClose={() => setCard(null)} perform={perform} startReverse={startReverse} /></Suspense>}
  </>, document.body);
}
