import { ComfyLaunchButton } from "../../ui/ComfyLaunchButton";
import { triggerThemeWithRipple } from "../../core/themeRippleTransition";
/**
 * 自绘标题栏 — 品牌 / 画板切换 / 主题 / 设置 / 窗口控制
 */
import { createContext, useContext, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {abortNode,abortNodeTasks,useRunTasks,runTaskLabel,trackRunCommand,mergeRunTasks} from "../../core/runControl";
import {PopLayer} from "../../ui/PopSelect";
import { useBoard } from "../../core/stores/boardStore";
import { useAgentRunArchives } from "../../core/agentRuntime/boardLedger";
import {useBoardContentNodes} from '../../core/stores/boardSelectors';
import { resolveModelCard, useSettings } from "../../core/stores/settingsStore";
import { toast, useUi, type ErrLogItem } from "../../core/stores/uiStore";
import { useAssets } from "../../core/stores/assetStore";
import { useComfySync } from "../../core/stores/comfySyncStore";
import { syncHealthOf } from "../../core/comfySync/health";
import { useRunLog, type RunLogEntry } from "../../core/stores/logStore";
import { chatStream } from "../../core/services/llm";
import { freeComfyMemory, freeResultText } from "../../core/services/comfy";
import { ERR_ANALYZE_SYSTEM, buildErrContext } from "../../core/errorHelp";
import { errMsg, isTauri } from "../../core/utils";
import {
  IcActivity,
  IcBell,
  IcClose,
  IcCheck,
  IcChevronD,
  IcBlack,
  IcBroom,
  IcFlow,
  IcGallery,
  IcGear,
  IcHistory,
  IcLibrary,
  IcLoading,
  IcLogo,
  IcMax,
  IcMin,
  IcMoon,
  IcPlus,
  IcRestore,
  IcSparkles,
  IcSun,
  IcTrash,
} from "../../ui/icons";

function useWindowControls() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    if (!isTauri) return;
    let un: (() => void) | undefined;
    void (async () => {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const w = getCurrentWindow();
      setMaximized(await w.isMaximized());
      un = await w.onResized(async () => setMaximized(await w.isMaximized()));
    })();
    return () => un?.();
  }, []);
  const call = async (fn: "minimize" | "toggleMaximize" | "close") => {
    if (!isTauri) return;
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow()[fn]();
  };
  return { maximized, call };
}

/** 画布历史弹窗：一页最多 6 列 × 2 行；超出分页，底部页码点，滚轮 / 拖拽空白处翻页 */
export function BoardHistoryPop({
  list,
  onPick,
  onPurge,
}: {
  list: { meta: { id: string; name: string; updatedAt: number }; nodes: unknown[] }[];
  onPick: (id: string) => void | Promise<void>;
  onPurge: (id: string) => void | Promise<void>;
}) {
  const [availableCols, setAvailableCols] = useState(() => Math.max(1, Math.min(6, Math.floor((window.innerWidth - 44) / 158))));
  useEffect(() => {
    const resize = () => setAvailableCols(Math.max(1, Math.min(6, Math.floor((window.innerWidth - 44) / 158))));
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const COLS_MAX = availableCols;
  const ROWS = 2;
  const counts = useAgentRunArchives(s => s.counts);
  const [busy, setBusy] = useState(false);
  const cols = Math.min(COLS_MAX, Math.max(1, Math.ceil(list.length / ROWS)));
  const perPage = cols * ROWS;
  const pages = Math.max(1, Math.ceil(list.length / perPage));
  const [page, setPage] = useState(0);
  const drag = useRef<{ x: number; moved: boolean } | null>(null);
  const cur = Math.min(page, pages - 1);
  const items = list.slice(cur * perPage, cur * perPage + perPage);
  const go = (d: number) => setPage((p) => Math.max(0, Math.min(pages - 1, p + d)));
  const [pending, setPending] = useState<{ ids: string[]; label: string } | null>(null);
  useEffect(() => setPage(p => Math.min(p, pages - 1)), [pages]);
  // 确认期间列表可能改变：只删除仍在历史中的快照 id，恢复到打开标签的画布不会被误删。
  const pendingIds = pending?.ids.filter(id => list.some(b => b.meta.id === id)) ?? [];
  const act = async (work: () => void | Promise<void>, label: string) => {
    if (busy) return;
    setBusy(true);
    try { await work(); }
    catch (e) { useUi.getState().toast(`${label}未能完整完成：${errMsg(e)}`, "err", { label: "重试", run: () => { void act(work, label); } }); }
    finally { setBusy(false); }
  };
  const purge = (ids: string[]) => act(async () => {
    for (const id of ids) await onPurge(id);
    setPending(null);
  }, "删除画布");

  return (
    <div
      className="board-pop glass bhist"
      // 弹窗宽度跟着卡片数走：每列 158px + 间距，最多 6 列
      style={{ width: Math.max(360, cols * 158 + (cols - 1) * 8 + 24) }}
      onWheel={(e) => {
        if (pages < 2) return;
        e.preventDefault();
        go(e.deltaY > 0 || e.deltaX > 0 ? 1 : -1);
      }}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest(".bcard, button")) return;
        drag.current = { x: e.clientX, moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.moved) return;
        const dx = e.clientX - d.x;
        if (Math.abs(dx) > 48) {
          d.moved = true;
          go(dx < 0 ? 1 : -1);
        }
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerLeave={() => (drag.current = null)}
    >
      <div className="bp-title"><span>画布历史 · {list.length} 张</span><div className="bp-actions">
        <button className="btn sm danger" disabled={busy || !list.length} onClick={() => setPending({ ids: list.map(b => b.meta.id), label: "一键清空" })}><IcTrash size={13} />一键清空</button>
        <button className="btn sm danger" disabled={busy || !items.length} onClick={() => setPending({ ids: items.map(b => b.meta.id), label: "删除本页" })}><IcTrash size={13} />删除本页</button>
      </div></div>
      {pending ? <div className="bp-confirm" role="alertdialog" aria-label="确认彻底删除画布历史" onWheel={e => e.stopPropagation()}>
        <span>{pending.label}：将彻底删除 {pendingIds.length} 张历史画布，不可恢复。当前打开的画布不受影响。任务花费和调用记录仍会保留。</span>
        <div className="bp-actions"><button className="btn sm" disabled={busy} onClick={() => setPending(null)}>取消</button><button className="btn sm danger" disabled={busy || !pendingIds.length} onClick={() => { void purge(pendingIds); }}>{busy ? "正在删除…" : `确认删除 ${pendingIds.length} 张`}</button></div>
      </div> : null}
      {list.length === 0 ? (
        <div className="brow" style={{ color: "var(--text-3)", cursor: "default" }}>
          暂无历史画布——关闭标签后会收进这里
        </div>
      ) : (
        <>
          <div className="bp-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {items.map((b) => (
              <div key={b.meta.id} className="bcard" title="点击恢复该画布和任务记录" aria-disabled={busy} onClick={() => { void act(() => onPick(b.meta.id), "恢复画布和任务记录"); }}>
                <span className="bc-ic">
                  <IcHistory size={16} />
                </span>
                <b>{b.meta.name}</b>
                <span className="bc-meta">
                  {new Date(b.meta.updatedAt).toLocaleDateString()} · {b.nodes.length} 节点
                </span>
                {(counts[b.meta.id] ?? 0) > 0 ? <span className="gp-hint bc-agent-records">含 {counts[b.meta.id]} 个 Agent 任务记录（已移出内存）</span> : null}
                <button
                  className="icon-btn danger bc-del"
                  title="彻底删除画布（不可恢复，任务花费和调用记录保留）"
                  disabled={busy}
                  onClick={(e) => {
                    e.stopPropagation();
                    void purge([b.meta.id]);
                  }}
                >
                  <IcTrash size={13} />
                </button>
              </div>
            ))}
          </div>
          {pages > 1 ? (
            <div className="bp-pager">
              <span className="bp-pnum">
                {cur + 1} / {pages}
              </span>
              <span className="bp-dots">
                {Array.from({ length: pages }, (_, i) => (
                  <button
                    key={i}
                    className={`bp-dot ${i === cur ? "on" : ""}`}
                    title={`第 ${i + 1} 页`}
                    onClick={() => setPage(i)}
                  />
                ))}
              </span>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

/** 跨项目常驻固定画布标签的持久化存储键 */
export const PINNED_BOARDS_STORAGE_KEY = "momo.pinnedBoardIds";

export type PinStorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

let memoryPinnedIds: string[] = [];
const pinnedListeners = new Set<() => void>();

function defaultPinStorage(): PinStorageLike | undefined {
  try {
    if (typeof localStorage !== "undefined" && localStorage && typeof localStorage.getItem === "function") {
      return localStorage;
    }
  } catch {
    /* 禁用存储时退回内存态 */
  }
  return undefined;
}

export function subscribePinnedBoards(listener: () => void): () => void {
  pinnedListeners.add(listener);
  return () => {
    pinnedListeners.delete(listener);
  };
}

function notifyPinnedBoards() {
  for (const fn of pinnedListeners) fn();
}

export function normalizePinnedBoardIds(
  raw: unknown,
  validBoardIds?: Iterable<string>,
  archivedBoardIds?: Iterable<string>,
): string[] {
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  const validSet = validBoardIds ? new Set(validBoardIds) : null;
  const archivedSet = archivedBoardIds ? new Set(archivedBoardIds) : null;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of parsed) {
    if (typeof item !== "string") continue;
    const id = item.trim();
    if (!id || seen.has(id)) continue;
    if (archivedSet?.has(id)) continue;
    if (validSet && !validSet.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function readPinnedBoardIds(
  storage?: Pick<PinStorageLike, "getItem">,
  validBoardIds?: Iterable<string>,
  archivedBoardIds?: Iterable<string>,
): string[] {
  const target = storage ?? defaultPinStorage();
  if (target) {
    try {
      const raw = target.getItem(PINNED_BOARDS_STORAGE_KEY);
      if (raw !== null) {
        return normalizePinnedBoardIds(raw, validBoardIds, archivedBoardIds);
      }
      return normalizePinnedBoardIds([], validBoardIds, archivedBoardIds);
    } catch {
      /* 忽略读取失败 */
    }
  }
  return normalizePinnedBoardIds(memoryPinnedIds, validBoardIds, archivedBoardIds);
}

export function writePinnedBoardIds(
  ids: readonly string[],
  storage?: Pick<PinStorageLike, "setItem">,
): string[] {
  const clean = normalizePinnedBoardIds(ids);
  memoryPinnedIds = clean;
  const target = storage ?? defaultPinStorage();
  if (target) {
    try {
      target.setItem(PINNED_BOARDS_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      /* 忽略写入配额错误 */
    }
  }
  notifyPinnedBoards();
  return clean;
}

export function togglePinnedBoardId(
  boardId: string,
  currentPinnedIds?: readonly string[],
  storage?: PinStorageLike,
): { pinnedIds: string[]; pinned: boolean } {
  const id = boardId.trim();
  const base = currentPinnedIds ? normalizePinnedBoardIds(currentPinnedIds) : readPinnedBoardIds(storage);
  if (!id) return { pinnedIds: base, pinned: false };
  const exists = base.includes(id);
  const next = exists ? base.filter((x) => x !== id) : [...base, id];
  const saved = writePinnedBoardIds(next, storage);
  return { pinnedIds: saved, pinned: !exists };
}

export function sortBoardOrderWithPins(
  order: readonly string[],
  pinnedIds: readonly string[],
  boards?: Record<string, unknown>,
  archived?: Record<string, unknown>,
): string[] {
  const openOrder = order.filter((id) => typeof id === "string" && id && (!boards || Boolean(boards[id])) && (!archived || !archived[id]));
  const openSet = new Set(openOrder);
  const effectivePins = normalizePinnedBoardIds(
    pinnedIds,
    openSet,
    archived ? Object.keys(archived) : undefined,
  );
  const pinSet = new Set(effectivePins);
  const unpinned = openOrder.filter((id) => !pinSet.has(id));
  return [...effectivePins, ...unpinned];
}

export function canCloseBoardTab(boardId: string, pinnedIds: readonly string[]): boolean {
  return !pinnedIds.includes(boardId);
}

function PinGlyph({ pinned }: { pinned: boolean }) {
  return (
    <svg width={11} height={11} viewBox="0 0 16 16" fill={pinned ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M9.8 2.2 13.8 6.2 12.1 7.9 10.9 7.5 8.4 10l.5 2.4-1.2 1.2-2.8-2.8-2.7 2.7m6.4-6.4L6.1 4.6 3.7 5.1 2.5 3.9l2.8-2.8" />
      <path d="M5.5 10.5 2.2 13.8" />
    </svg>
  );
}

/** 浏览器式画布标签：支持跨项目左侧常驻固定（Pin）· 单击切换 · 双击重命名 · × 关闭进历史 · + 新建 · 历史可恢复 */
export function BoardTabs({ onOpen, projectScoped = false }: { onOpen?: () => void; projectScoped?: boolean }) {
  const allBoardIds = useBoard((s) => s.order) ?? [];
  const boards = useBoard((s) => s.boards) ?? {};
  const activeId = useBoard((s) => s.activeId);
  const projectId = boards[activeId]?.meta.projectId;
  const archived = useBoard((s) => s.archived) ?? {};
  const switchBoard = useBoard((s) => s.switchBoard);
  const newBoard = useBoard((s) => s.newBoard);
  const renameBoard = useBoard((s) => s.renameBoard);
  const archiveBoard = useBoard((s) => s.archiveBoard);
  const restoreBoard = useBoard((s) => s.restoreBoard);
  const purgeBoard = useBoard((s) => s.purgeBoard);
  const [pinnedRaw, setPinnedRaw] = useState<string[]>(() => readPinnedBoardIds());
  const [editing, setEditing] = useState<string | null>(null);
  const [histOpen, setHistOpen] = useState(false);
  const [overflow, setOverflow] = useState(false);
  const [allOpen, setAllOpen] = useState(false);
  const allRef = useRef<HTMLButtonElement>(null);
  const [pendingClose, setPendingClose] = useState<string | null>(null);
  const [busyBoard, setBusyBoard] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => setPinnedRaw(readPinnedBoardIds());
    const unsub = subscribePinnedBoards(sync);
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === PINNED_BOARDS_STORAGE_KEY) sync();
    };
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("storage", onStorage);
    }
    return () => {
      unsub();
      if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
        window.removeEventListener("storage", onStorage);
      }
    };
  }, []);

  const effectivePinnedIds = useMemo(
    () => normalizePinnedBoardIds(pinnedRaw, allBoardIds.filter((id) => Boolean(boards[id])), Object.keys(archived)),
    [pinnedRaw, allBoardIds, boards, archived],
  );
  const pinnedSet = useMemo(() => new Set(effectivePinnedIds), [effectivePinnedIds]);
  const order = useMemo(
    () =>
      projectScoped && projectId
        ? allBoardIds.filter((id) => boards[id]?.meta.projectId === projectId || pinnedSet.has(id))
        : allBoardIds,
    [allBoardIds, boards, projectId, projectScoped, pinnedSet],
  );
  const displayOrder = useMemo(
    () => sortBoardOrderWithPins(order, effectivePinnedIds, boards, archived),
    [order, effectivePinnedIds, boards, archived],
  );

  const handleTogglePin = (id: string, boardName: string) => {
    const { pinnedIds: nextIds, pinned } = togglePinnedBoardId(id, effectivePinnedIds);
    setPinnedRaw(nextIds);
    toast(pinned ? `已固定「${boardName}」在左侧常驻` : `已取消固定「${boardName}」`, "ok");
  };

  const closeBoard = async (id: string, confirmed = false) => {
    if (!canCloseBoardTab(id, effectivePinnedIds)) {
      toast("该画布已固定在左侧，请先取消固定后再关闭", "info");
      return;
    }
    if (busyBoard) return;
    setBusyBoard(id);
    try {
      const closed = await archiveBoard(id, { confirmed });
      if (!closed) { setHistOpen(false); setPendingClose(id); return; }
      setPendingClose(null);
      const count = useAgentRunArchives.getState().counts[id] ?? 0;
      if (count) toast(`画布和 ${count} 个任务记录已一起收起，恢复画布即可找回`, "ok");
    } catch (e) {
      useUi.getState().toast(`画布或任务记录未能完整收起：${errMsg(e)}`, "err", { label: "重试", run: () => { void closeBoard(id, confirmed); } });
    } finally { setBusyBoard(null); }
  };
  const ref = useRef<HTMLDivElement>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const tabs = ref.current, scroll = scrollRef.current;
    if (!tabs || !scroll) return;
    let lastWidth = 0;
    const reveal = () => scroll.querySelector(".btab.on")?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
    const measure = () => {
      const active = scroll.querySelector<HTMLElement>(".btab.on");
      const menuWidth = allRef.current?.getBoundingClientRect().width ?? 0;
      const gap = parseFloat(getComputedStyle(tabs).gap);
      const nextOverflow = scroll.scrollWidth > scroll.clientWidth + (menuWidth ? menuWidth + gap : 0) + 1;
      setOverflow(nextOverflow);
      if (!nextOverflow) setAllOpen(false);
      tabs.style.setProperty("--bt-current-width", `${active?.getBoundingClientRect().width ?? 0}px`);
      tabs.style.setProperty("--bt-menu-width", `${menuWidth ? menuWidth + gap : 0}px`);
      if (lastWidth !== scroll.clientWidth) { lastWidth = scroll.clientWidth; reveal(); }
    };
    const resize = new ResizeObserver(measure);
    [tabs, scroll, ...scroll.children].forEach(element => resize.observe(element));
    measure();
    reveal();
    return () => resize.disconnect();
  }, [activeId, displayOrder]);

  useLayoutEffect(() => {
    scrollRef.current?.querySelector(".btab.on")?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
  }, [activeId, displayOrder, overflow]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setHistOpen(false);
    };
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("mousedown", onDown);
      return () => window.removeEventListener("mousedown", onDown);
    }
    return undefined;
  }, []);

  const histList = Object.values(archived).sort((a, b) => b.meta.updatedAt - a.meta.updatedAt);

  return (
    <div className="board-tabs" ref={ref}>
      <div className="bt-scroll" ref={scrollRef}>
        {displayOrder.map((id) => {
          const b = boards[id];
          if (!b) return null;
          const on = id === activeId;
          const isPinned = pinnedSet.has(id);
          return (
            <div
              key={id}
              className={`btab ${on ? "on" : ""}${isPinned ? " pinned" : ""}`}
              data-pinned={isPinned ? "true" : undefined}
              title={`${b.meta.name}${isPinned ? "（已固定在左侧 · 右键可取消固定）" : "（双击重命名 · 右键可固定到左侧）"}`}
              onClick={() => { switchBoard(id); onOpen?.(); }}
              onDoubleClick={() => setEditing(id)}
              onContextMenu={(e) => {
                e.preventDefault();
                handleTogglePin(id, b.meta.name);
              }}
            >
              {editing === id ? (
                <input
                  autoFocus
                  defaultValue={b.meta.name}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      renameBoard(id, (e.target as HTMLInputElement).value.trim() || b.meta.name);
                      setEditing(null);
                    }
                    if (e.key === "Escape") setEditing(null);
                  }}
                  onBlur={(e) => {
                    renameBoard(id, e.target.value.trim() || b.meta.name);
                    setEditing(null);
                  }}
                />
              ) : (
                <span className="bt-name">{b.meta.name}</span>
              )}
              <button
                type="button"
                className={`bt-pin${isPinned ? " on" : ""}`}
                aria-label={isPinned ? "取消固定画布" : "固定画布"}
                aria-pressed={isPinned}
                title={isPinned ? "取消固定画布" : "固定画布到左侧常驻"}
                onClick={(e) => {
                  e.stopPropagation();
                  handleTogglePin(id, b.meta.name);
                }}
              >
                <PinGlyph pinned={isPinned} />
              </button>
              {!isPinned ? (
                <button
                  className="bt-close"
                  title="关闭画布（任务记录会一起收起，恢复画布即可找回）"
                  disabled={busyBoard !== null}
                  onClick={(e) => {
                    e.stopPropagation();
                    void closeBoard(id);
                  }}
                >
                  <IcClose size={12} />
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
      <button className="bt-add" title="新建画布" onClick={() => { newBoard(); onOpen?.(); }}>
        <IcPlus size={15} />
      </button>
      <button
        className={`bt-add ${histOpen ? "on" : ""}`}
        title={`画布历史（${histList.length}）：恢复或彻底删除关闭过的画布`}
        onClick={() => { setAllOpen(false); setHistOpen(!histOpen); }}
      >
        <IcHistory size={15} />
      </button>
      {overflow ? <button ref={allRef} className="bt-all-trigger" title="全部画布：点击名称切换，当前画布已打勾" aria-label="全部画布" aria-expanded={allOpen} aria-haspopup="menu"
        onClick={() => { setHistOpen(false); setAllOpen(!allOpen); }}>
        <span>{displayOrder.length} 个画布</span><IcChevronD size={13} />
      </button> : null}
      {overflow && allOpen ? <PopLayer anchorRef={allRef} onClose={() => setAllOpen(false)} className="bt-all-menu">
        <div className="pop-title">全部画布 · {displayOrder.length}</div>
        <div className="pop-list" role="menu" aria-label="全部画布">
          {displayOrder.map(id => boards[id] ? <button key={id} className={`pop-item ${id === activeId ? "on" : ""}`} role="menuitemradio" aria-checked={id === activeId}
            onClick={() => { switchBoard(id); setAllOpen(false); onOpen?.(); }}>
            <span className="pi-icon"><IcFlow size={15} /></span>
            <span className="pi-text"><span className="pi-label">{boards[id].meta.name}{pinnedSet.has(id) ? " · 已固定" : ""}</span></span>
            {id === activeId ? <IcCheck size={15} /> : null}
          </button> : null)}
        </div>
        <div className="gp-hint bt-all-hint">当前画布已打勾，点击名称切换</div>
      </PopLayer> : null}
      {pendingClose ? <div className="board-pop bhist glass board-close-pop" role="alertdialog" aria-label="确认关闭画布">
        <div className="bp-confirm board-close-confirm">
          <b>该画布还有未结束的任务</b>
          <span>确认关闭「{boards[pendingClose]?.meta.name ?? archived[pendingClose]?.meta.name ?? "画布"}」？</span>
          <span className="gp-hint bc-agent-records">任务记录会一起收起，恢复画布即可找回。</span>
          <div className="bp-actions"><button className="btn sm" disabled={busyBoard !== null} onClick={() => setPendingClose(null)}>取消</button><button className="btn sm" disabled={busyBoard !== null} onClick={() => { void closeBoard(pendingClose, true); }}>{busyBoard ? "正在关闭…" : "确认关闭"}</button></div>
        </div>
      </div> : null}
      {histOpen ? (
        <BoardHistoryPop
          list={histList}
          onPick={async (id) => {
            await restoreBoard(id);
            setHistOpen(false);
            if (useBoard.getState().activeId === id && useBoard.getState().boards[id]) onOpen?.();
          }}
          onPurge={purgeBoard}
        />
      ) : null}
    </div>
  );
}

/** 报错中心：铃铛按钮 + 历史报错弹层（每条可让 AI 分析并给解决方案） */
function ErrCenter() {
  const errlog = useUi((s) => s.errlog);
  const open = useUi((s) => s.errlogOpen);
  const unread = useUi((s) => s.errlogUnread);
  const setOpen = useUi((s) => s.setErrlogOpen);
  const clear = useUi((s) => s.clearErrlog);
  const ref = useRef<HTMLDivElement>(null);
  /** AI 分析状态：报错条目 id → 流式结果 */
  const [ana, setAna] = useState<Record<string, { busy: boolean; text: string }>>({});

  const analyze = async (e: ErrLogItem) => {
    setAna((s) => ({ ...s, [e.id]: { busy: true, text: "" } }));
    try {
      const card = resolveModelCard("chat");
      const user = `报错来源：${e.source}\n报错内容：\n${e.message}\n\n当前配置上下文（不含密钥）：\n${buildErrContext()}`;
      const { text } = await trackRunCommand('报错分析',{scope:'global',editView:'errors',reopen:()=>useUi.getState().setErrlogOpen(true)},()=>chatStream(card, [{ role: "user", text: user }], {
        system: ERR_ANALYZE_SYSTEM,
        onText: (full) => setAna((s) => ({ ...s, [e.id]: { busy: true, text: full } })),
      }));
      setAna((s) => ({ ...s, [e.id]: { busy: false, text } }));
    } catch (err) {
      setAna((s) => ({ ...s, [e.id]: { busy: false, text: /\b401\b|Invalid token/i.test(errMsg(err)) ? "分析失败：默认对话模型的 API Key 被服务商拒绝（401）。请在设置 → 模型中检查对话服务商的密钥。此错误属于 AI 分析，与原来的生图超时不是同一请求。" : `分析失败：${errMsg(err)}` } }));
    }
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open, setOpen]);

  return (
    <div className="err-center" ref={ref}>
      <button
        className={`icon-btn ${open ? "on" : ""}`}
        title={`报错中心${errlog.length ? `（${errlog.length} 条）` : "：暂无报错"}`}
        onClick={() => setOpen(!open)}
      >
        <IcBell size={19} />
        {unread ? <i className="err-badge">{unread > 9 ? "9+" : unread}</i> : null}
      </button>
      {open ? (
        <div className="err-pop glass" data-hotkey-owner="errCenter">
          <div className="ep-head">
            <b>报错历史</b>
            <span style={{ flex: 1 }} />
            {errlog.length ? (
              <button className="btn sm" onClick={clear}>
                清空
              </button>
            ) : null}
          </div>
          {errlog.length === 0 ? (
            <div className="ep-empty">暂无报错记录——任务出错时会收进这里</div>
          ) : (
            <div className="ep-list">
              {errlog.map((e) => {
                const a = ana[e.id];
                return (
                  <div key={e.id} className="ep-item">
                    <div className="ep-meta">
                      <span className="ep-src">{e.source}</span>
                      <span className="ep-time">
                        {new Date(e.time).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                      </span>
                      <button
                        className="btn sm"
                        style={{ minHeight: 24, padding: "1px 8px" }}
                        title="让你配置的默认对话模型分析报错原因并给出解决方案"
                        disabled={a?.busy}
                        onClick={() => void analyze(e)}
                      >
                        {a?.busy ? <IcLoading size={13} /> : <IcSparkles size={13} />} AI 分析
                      </button>
                    </div>
                    <div className="ep-msg">{e.message}</div>
                    {a?.text ? <div className="ep-ana">{a.text}</div> : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** 一键释放 ComfyUI 显存与内存（/free）：卸载模型 + 清缓存，完成后报告释放量 */
function MemFreeBtn() {
  const host = useSettings((s) => s.settings.comfy.host);
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="icon-btn"
      title="一键释放 ComfyUI 显存与内存：卸载模型并清理缓存，下次运行会重新加载模型"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const r = await freeComfyMemory(host);
        setBusy(false);
        toast(freeResultText(r), r.ok ? "ok" : "err");
      }}
    >
      {busy ? <IcLoading size={19} /> : <IcBroom size={19} />}
    </button>
  );
}

/** 单条运行日志：一行摘要，点开看请求体/响应体 */
function RunLogRow({ e }: { e: RunLogEntry }) {
  const [open, setOpen] = useState(false);
  let host = e.url;
  let path = "";
  try {
    const u = new URL(e.url);
    host = u.host;
    path = u.pathname + (u.search.length > 1 ? "?…" : "");
  } catch {
    /* 保持原样 */
  }
  const bad = e.error !== undefined || e.ok === false;
  const copy = (text: string) => {
    void navigator.clipboard.writeText(text).then(() => toast("已复制", "ok"));
  };
  return (
    <div className={`rl-item ${bad ? "bad" : ""}`}>
      <div className="rl-line" onClick={() => setOpen(!open)}>
        <span className={`rl-status ${bad ? "bad" : "ok"}`}>{e.status ?? "网络错误"}</span>
        <span className="rl-method">{e.method}</span>
        <span className="rl-url" title={e.url}>
          <b>{host}</b>
          {path}
        </span>
        {e.count > 1 ? <span className="rl-count">×{e.count}</span> : null}
        {e.route ? <span className="rl-method" title={e.route}>{e.route}</span> : null}
        <span className="rl-dur">{e.durMs >= 1000 ? `${(e.durMs / 1000).toFixed(1)}s` : `${e.durMs}ms`}</span>
        <span className="rl-time">
          {new Date(e.ts).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
        </span>
      </div>
      {open ? (
        <div className="rl-detail">
          {e.error ? <div className="rl-err">{e.error}</div> : null}
          {e.reqBody ? (
            <>
              <div className="rl-cap">
                请求体
                <button className="btn sm" onClick={() => copy(e.reqBody!)}>复制</button>
              </div>
              <pre>{e.reqBody}</pre>
            </>
          ) : null}
          {e.respBody ? (
            <>
              <div className="rl-cap">
                响应体
                <button className="btn sm" onClick={() => copy(e.respBody!)}>复制</button>
              </div>
              <pre>{e.respBody}</pre>
            </>
          ) : null}
          {!e.reqBody && !e.respBody && !e.error ? <div className="rl-cap">（无正文记录）</div> : null}
        </div>
      ) : null}
    </div>
  );
}

/** 运行日志中心：所有对外请求的流水（脱敏），排查中转站问题第一入口 */
function RunLogCenter() {
  const entries = useRunLog((s) => s.entries);
  // 开关放 store：标题栏按钮与快捷键共用同一状态
  const open = useUi((s) => s.runLogOpen);
  const setOpen = useUi((s) => s.setRunLogOpen);
  const [onlyBad, setOnlyBad] = useState(false);
  const [kw, setKw] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void useRunLog.getState().init();
  }, []);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);

  const list = entries.filter((e) => {
    if (onlyBad && !(e.error !== undefined || e.ok === false)) return false;
    if (kw && !`${e.url} ${e.reqBody ?? ""} ${e.respBody ?? ""} ${e.error ?? ""}`.toLowerCase().includes(kw.toLowerCase()))
      return false;
    return true;
  });

  return (
    <div className="err-center" ref={ref}>
      <button
        className={`icon-btn ${open ? "on" : ""}`}
        title="运行日志：每次生成的实际请求与响应（已脱敏），排查中转站问题先看这里"
        onClick={() => setOpen(!open)}
      >
        <IcActivity size={19} />
      </button>
      {open ? (
        <div className="err-pop glass rl-pop" data-hotkey-owner="runLog">
          <div className="ep-head">
            <b>运行日志</b>
            <span className="ep-sub">已脱敏：不记录密钥，正文截断</span>
            <span style={{ flex: 1 }} />
            <input
              className="input rl-kw"
              placeholder="搜索 URL / 正文…"
              value={kw}
              onChange={(e) => setKw(e.target.value)}
            />
            <button className={`btn sm ${onlyBad ? "primary" : ""}`} onClick={() => setOnlyBad(!onlyBad)}>
              仅失败
            </button>
            {entries.length ? (
              <button className="btn sm" onClick={() => useRunLog.getState().clear()}>
                清空
              </button>
            ) : null}
          </div>
          {list.length === 0 ? (
            <div className="ep-empty">
              {entries.length ? "没有匹配的日志" : "暂无请求记录——运行任意生成节点后，这里会出现每次请求的完整流水"}
            </div>
          ) : (
            <div className="ep-list rl-list">
              {list.map((e) => (
                <RunLogRow key={e.id} e={e} />
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}


export const CloudTitlebarSlots = createContext<{ space: ReactNode; account: ReactNode } | null>(null);

type WorkbenchTitlebar = {
  navigation: ReactNode;
  viewSwitcher?: ReactNode;
  onOpenBoard: () => void;
  onAssets?: () => void;
  onResults: () => void;
  assetsOpen?: boolean;
  showCanvasTools: boolean;
};

export function Titlebar({ workbench }: { workbench?: WorkbenchTitlebar } = {}) {
  const [assetDropHover, setAssetDropHover] = useState(false);
  const cloud = useContext(CloudTitlebarSlots);
  const theme = useSettings((s) => s.settings.theme);
  const hotkeys = useSettings((s) => s.settings.hotkeys);
  const update = useSettings((s) => s.update);
  /** 标题栏按钮的 title 后缀：显示当前绑定的快捷键（设置 → 快捷键 可改） */
  const hk = (a: keyof typeof hotkeys) => (hotkeys[a] ? `（${hotkeys[a].replace(/\+/g, " + ").toUpperCase()}）` : "");
  const openSettings = useUi((s) => s.openSettings);
  const galleryOpen = useUi((s) => s.galleryOpen);
  const setGalleryOpen = useUi((s) => s.setGalleryOpen);
  const galleryCount = useUi((s) => s.gallery.length);
  const libOpen = useAssets((s) => s.open);
  const setLibOpen = useAssets((s) => s.setOpen);
  const agentOpen = useUi((s) => s.agentOpen);
  const setAgentOpen = useUi((s) => s.setAgentOpen);
  const comfySyncOpen = useUi((s) => s.comfySyncOpen);
  const setComfySyncOpen = useUi((s) => s.setComfySyncOpen);
  const syncSources = useComfySync((s) => s.sources);
  const syncWorkflows = useComfySync((s) => s.workflows);
  const syncRunning = useComfySync((s) => s.running);
  const syncHealth = syncHealthOf(syncSources, syncWorkflows, syncRunning);
  const { maximized, call } = useWindowControls();
  const titlebarRef = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const [extras, setExtras] = useState(false);
  useLayoutEffect(() => {
    const bar = titlebarRef.current;
    if (!bar) return;
    const measure = () => {
      const tabs = bar.querySelector(".board-tabs"), scroll = bar.querySelector(".bt-scroll");
      const brand = bar.querySelector<HTMLElement>(".brand"), label = bar.querySelector<HTMLElement>(".brand-label");
      const comfy = bar.querySelector<HTMLElement>(".comfy-launch"), comfyLabel = bar.querySelector<HTMLElement>(".comfy-launch-label");
      if (!tabs || !scroll || !brand || !label || !comfy || !comfyLabel) return;
      const css = getComputedStyle(bar), comfyCss = getComputedStyle(comfy);
      const children = [...bar.children].flatMap(child => child.classList.contains("tb-extra-wrap") && getComputedStyle(child).display === "contents"
        ? [...(child.querySelector(".tb-extra-menu")?.children ?? [])] : [child]);
      // 隐藏文字仍保留自然 scrollWidth，宽窄两种状态使用同一份完整尺寸，避免来回跳动。
      const brandWidth = 24 + 9 + label.scrollWidth;
      const comfyWidth = comfyLabel.scrollWidth + parseFloat(comfyCss.getPropertyValue("--comfy-label-padding")) +
        parseFloat(comfyCss.borderLeftWidth) + parseFloat(comfyCss.borderRightWidth);
      const fixedWidth = children.reduce((width, child) => width + (child === tabs || child.classList.contains("spacer") ? 0 :
        child === brand ? brandWidth : child === comfy ? comfyWidth : child.getBoundingClientRect().width), 0);
      // 预留一个最长标签、两个原有按钮和溢出菜单；以实测标题栏空间决定是否收起文字。
      const tabWidth = Math.min(168, scroll.scrollWidth) + 62 + (scroll.children.length > 1 ? 104 : 0);
      const needed = fixedWidth + tabWidth + parseFloat(css.gap) * (children.length - 1) + parseFloat(css.paddingLeft) + parseFloat(css.paddingRight);
      setCompact(needed > bar.clientWidth);
    };
    const resize = new ResizeObserver(measure);
    [bar, ...bar.children].forEach(element => resize.observe(element));
    measure();
    return () => resize.disconnect();
  }, []);

  return (
    <div className={`titlebar${cloud ? " web-titlebar" : ""}${compact ? " compact" : ""}${workbench ? " workbench-titlebar" : ""}`} ref={titlebarRef} data-tauri-drag-region>
      <div className="brand" title="MOMO 智能画布" data-tauri-drag-region>
        <IcLogo size={24} />
        <span className="brand-label" data-tauri-drag-region>
          MOMO <span className="grad-text">智能画布</span>
        </span>
      </div>
      {workbench?.navigation}
      {cloud?.space}
      {(!workbench || workbench.showCanvasTools) && <BoardTabs onOpen={workbench?.onOpenBoard} projectScoped={!!workbench} />}
      <div className="spacer" data-tauri-drag-region />
      {workbench?.viewSwitcher}
      {!cloud && <div className="tb-extra-wrap">
      <button className="icon-btn tb-extra-trigger" type="button" aria-label="更多工具" aria-expanded={extras} onClick={() => setExtras(!extras)}>⋯</button>
      <div className={`tb-extra-menu${extras ? " is-open" : ""}`}><ComfyLaunchButton />
      {(() => {
        // Comfy 同步入口（规格 §6.1：状态点 灰=未配置 绿=正常 蓝=有新 黄=警告 红=失败）
        const dotTitle: Record<string, string> = {
          off: "Comfy 同步未启用",
          empty: "Comfy 同步：未配置来源",
          ok: "Comfy 同步：全部正常",
          new: "Comfy 同步：有新发现或待同步内容",
          warn: "Comfy 同步：来源离线或有警告",
          error: "Comfy 同步：存在失败",
        };
        return (
          <button
            className={`icon-btn ${comfySyncOpen ? "on" : ""}`}
            title={`Comfy 工作流同步${hk("comfySync")}：配置一次 ComfyUI 工作流目录，之后自动同步，无需再导出 API JSON\n${dotTitle[syncHealth] ?? ""}`}
            onClick={() => setComfySyncOpen(!comfySyncOpen)}
          >
            <IcFlow size={19} />
            <i className={`tb-sync-dot d-${syncHealth}`} />
          </button>
        );
      })()}
      <MemFreeBtn />
      <RunLogCenter />
      <ErrCenter /></div></div>}
      {(!workbench || workbench.showCanvasTools) && <button
        className={`icon-btn ${agentOpen ? "on" : ""}`}
        title={(agentOpen ? "收起创作助手" : "创作助手") + hk("agent")}
        onClick={() => setAgentOpen(!agentOpen)}
      >
        <IcSparkles size={19} />
      </button>}
      <RunningNodes />
      {(!workbench || workbench.showCanvasTools) && <>
        <button
          className={`icon-btn ${workbench ? "tb-tool-label" : ""} ${(workbench?.onAssets ? workbench.assetsOpen : libOpen) ? "on" : ""}${assetDropHover ? " is-drop-target" : ""}`}
          title={`资产库${hk("assets")}（也可将素材拖放到此处收藏入库）`}
          onClick={workbench?.onAssets ?? (() => setLibOpen(!libOpen))}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("momo/asset-id")) {
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
              if (!assetDropHover) setAssetDropHover(true);
            }
          }}
          onDragLeave={() => setAssetDropHover(false)}
          onDrop={(e) => {
            setAssetDropHover(false);
            const assetId = e.dataTransfer.getData("momo/asset-id");
            if (assetId) {
              e.preventDefault();
              const item = useAssets.getState().items?.find((it) => it.id === assetId);
              useAssets.getState().patchItem?.(assetId, { fav: true });
              toast(`已将「${item?.name ?? "素材"}」存入全局资产库`, "ok");
            }
          }}
        >
          <IcLibrary size={19} />{workbench && <span>素材</span>}
        </button>
        <button className={`icon-btn ${workbench ? "tb-tool-label" : ""} ${galleryOpen ? "on" : ""}`}
          title={`生成记录${galleryCount ? `（${galleryCount}）` : ""}${hk("gallery")}`} aria-pressed={workbench ? galleryOpen : undefined}
          onClick={workbench?.onResults ?? (() => setGalleryOpen(!galleryOpen))}>
          <IcGallery size={19} />{workbench && <span>结果</span>}
        </button>
      </>}
      {!cloud && (() => {
        // 三态轮换：云白 → 深空蓝 → 深邃黑 → 云白
        const Icon = theme === "light" ? IcSun : theme === "dark" ? IcMoon : IcBlack;
        const title =
          theme === "light"
            ? "当前：云白 · 点击切换到深空蓝"
            : theme === "dark"
              ? "当前：深空蓝 · 点击切换到深邃黑"
              : "当前：深邃黑 · 点击切换到云白";
        return (
          <button
            className="icon-btn"
            title={title + hk("theme")}
            onClick={(event) => {
              const nextTheme = theme === "light" ? "dark" : theme === "dark" ? "black" : "light";
              triggerThemeWithRipple(event, () => update("theme", nextTheme));
            }}
          >
            <Icon size={19} />
          </button>
        );
      })()}
      <button className="icon-btn" title={`设置${hk("settings")}`} onClick={() => openSettings()}>
        <IcGear size={19} />
      </button>
      {cloud?.account}
      {isTauri ? (
        <div className="win-ctrls">
          <button title="最小化" onClick={() => void call("minimize")}>
            <IcMin size={17} />
          </button>
          <button title={maximized ? "还原" : "最大化"} onClick={() => void call("toggleMaximize")}>
            {maximized ? <IcRestore size={15} /> : <IcMax size={15} />}
          </button>
          <button className="close" title="关闭" onClick={() => void call("close")}>
            <IcClose size={17} />
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function RunningNodes(){
  const tasks=useRunTasks(s=>s.tasks),recent=useRunTasks(s=>s.recent),boards=useBoard(s=>s.boards),nodes=useBoardContentNodes(useBoard),activeId=useBoard(s=>s.activeId),request=useUi(s=>s.runWindowRequest);
  const [open,setOpen]=useState(false),[now,setNow]=useState(Date.now()),anchor=useRef<HTMLDivElement>(null);
  const entries=useMemo(()=>mergeRunTasks(tasks),[tasks]);
  const unread=recent.filter(row=>!row.viewed).length;
  const visible=entries.length>0||unread>0;
  useEffect(()=>{if(!open)return;const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[open]);
  useEffect(()=>{if(!visible)setOpen(false);},[visible]);
  useEffect(()=>{if(request)setOpen(true);},[request]);
  if(!visible&&!open)return null;
  const duration=(ms:number)=>{const seconds=Math.max(0,Math.floor(ms/1000));return String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');};
  return <div ref={anchor} className={`running-nav${unread?' has-unread':''}`}><button className={`icon-btn ${open?'on':''}`} aria-label={`运行中节点 ${entries.length}`} title={unread?`${unread} 项任务结束，待查看`:'运行中节点'} aria-expanded={open} onClick={()=>{setNow(Date.now());setOpen(!open);}}><IcActivity size={19}/>{entries.length>0&&<b className="running-count">{entries.length}</b>}{unread>0&&<span className="sr-only">{unread} 项未查看</span>}</button>
    {open&&<PopLayer anchorRef={anchor} onClose={()=>setOpen(false)} className="running-list"><div className="running-list-head"><b>运行中节点</b><span>{entries.length}</span></div>{entries.map((task,index)=>{
      const node=(task.boardId===activeId?nodes:boards[task.boardId!]?.nodes)?.find(n=>n.id===task.nodeId),data=node?.data as {name?:string;label?:string;progress?:string}|undefined;
      return <div key={task.runId??index} className="running-row running-active"><button className="running-target" onClick={()=>{useUi.getState().navigateRun(task);setOpen(false);}}><b>{data?.name||data?.label||task.title||runTaskLabel(task.kind)}</b><span>{runTaskLabel(task.kind)} · {task.scope==='global'?'全局任务':boards[task.boardId!]?.meta.name??task.boardName??'原画布'}</span><small>{duration(now-task.startedAt)}{task.percent!==undefined?` · ${task.percent}%`:''}{task.progress||data?.progress?` · ${task.progress||data?.progress}`:''}</small></button><button className="btn sm" disabled={task.cancellable===false} title={task.cancellable===false?"此任务已提交，由原任务中心管理取消":undefined} aria-label={`取消 ${data?.name||task.title||task.kind}`} onClick={()=>task.nodeId?abortNodeTasks(task.nodeId):Object.entries(tasks).forEach(([id,t])=>{if(t.runId===task.runId)abortNode(id);})}>取消</button></div>;
    })}{recent.length>0&&<section className="running-recent" aria-label="最近完成"><div className="running-list-head"><b>最近完成</b><span>{unread?`${unread} 项未查看`:''}</span></div>{recent.map(row=><div className="running-row" key={row.id}><button className="running-target" onClick={()=>{useUi.getState().navigateRun(row);setOpen(false);}}><div className="running-result"><b>{row.title||runTaskLabel(row.kind)}</b><span className={`running-state ${row.status==='failed'?'failed':''}`}>{row.status==='failed'?'失败':'已完成'}</span>{!row.viewed&&<i className="running-unread" aria-label="未查看"/>}</div><span>{row.scope==='global'?'全局任务':boards[row.boardId!]?.meta.name??row.boardName??'原画布'} · {duration(row.finishedAt-row.startedAt)}</span><small title={row.error}>{row.error||runTaskLabel(row.kind)}</small></button></div>)}</section>}</PopLayer>}
  </div>;
}
