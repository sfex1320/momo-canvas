import { PixelCalculator } from "./PixelCalculator";
/**
 * ComfyUI 设置面板 — 与生成图像同款底部弹窗：
 * 选中单个 ComfyUI 节点时弹出；chips 行 = 模板选择 / 分支选择（多分支时）/ 模板管理 / 上游传入计数与详情 / 圆形运行按钮；
 * 模板暴露的参数在卡内直接调整（首个留空的正面提示词字段自动合并上游文本，图片参数留空自动用上游图）。
 * 文本/图片「输入映射」逐字段指定来源；参数卡的「已从上游获取内容」虚线状态与提交器同一份解析（comfyInputMap）。
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useBoard } from "../../core/stores/boardStore";
import { useComfyTemplates } from "../../core/stores/comfyStore";
import { useUi } from "../../core/stores/uiStore";
import { collectUpstream, collectUpstreamParts, runCurrentNode, runFlow } from "../../core/runner";
import { analyzeCaps, buildImageEntries, COMFY_SLOT_NONE, effectiveParams, enrichParamsWithCombo, extractAndPruneVariant, fetchObjectInfo, findVariant } from "../../core/services/comfy";
import { analyzeTextInputs, isEditableTextParam, resolveImageAssignments, type UpstreamTextPart } from "../../core/comfyInputMap";
import { useSettings } from "../../core/stores/settingsStore";
import { PopSelect } from "../../ui/PopSelect";
import { Thumb } from "../../ui/Thumb";
import { IcClose, IcFlow, IcGear, IcLoading, IcPlay } from "../../ui/icons";
import { UpstreamPanel } from "./GenPromptBar";
import { ParamField, comfyParamLabel } from "../comfy/ComfyParamField";
import type { ComfyData, ComfyExposedParam, ComfyTextSource } from "../../core/types";

/** DOM 顺序保持键盘阅读顺序；实测卡高后填入最矮列。长文本占相邻两列。 */
export function ComfyMasonry({ columns, children }: { columns?: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let frame = 0;
    const layout = () => {
      const width = el.clientWidth;
      if (!width) return;
      const gap = parseFloat(getComputedStyle(el).columnGap) || 12;
      const count = Math.max(1, Math.min(columns ?? 6, Math.floor((width + gap) / ((columns ? 180 : 245) + gap))));
      const cardWidth = (width - gap * (count - 1)) / count;
      const placed: { column: number; span: number; top: number; bottom: number }[] = [];
      for (const card of Array.from(el.children) as HTMLElement[]) {
        const span = card.classList.contains("cf-param-long") ? Math.min(2, count) : 1;
        card.style.width = `${cardWidth * span + gap * (span - 1)}px`;
        // 跨列卡片会在相邻短列上方留下空位；后续短卡可以回填，避免形成新的大块空白。
        const height = parseFloat(getComputedStyle(card).height) || card.offsetHeight;
        let column = 0, top = Infinity;
        for (let i = 0; i <= count - span; i++) {
          let candidate = 0;
          const occupied = placed.filter(p => p.column < i + span && p.column + p.span > i).sort((a, b) => a.top - b.top);
          for (const previous of occupied) {
            if (candidate + height + gap <= previous.top) break;
            candidate = Math.max(candidate, previous.bottom + gap);
          }
          if (candidate < top) { column = i; top = candidate; }
        }
        card.style.left = `${column * (cardWidth + gap)}px`;
        card.style.top = `${top}px`;
        // 使用布局高度，避免面板入场缩放或上级 transform 污染卡片间距。
        placed.push({ column, span, top, bottom: top + height });
      }
      el.style.height = `${Math.max(0, ...placed.map(p => p.bottom))}px`;
      el.dataset.columns = String(count);
    };
    const observer = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(layout); });
    observer.observe(el);
    for (const card of el.children) observer.observe(card);
    layout();
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [children, columns]);
  return <div className="cf-masonry" ref={ref}>{children}</div>;
}

/** 上游文本段的编码（nodeId / 来源名 / 正文用 \u0001 分隔，段落用 \u0000 分隔）：选择器只回传字符串，内容不变不重渲染 */
const parseTextParts = (sig: string): UpstreamTextPart[] =>
  sig.split("\u0000").map((seg) => {
    const a = seg.indexOf("\u0001"), b = seg.indexOf("\u0001", a + 1);
    return { nodeId: seg.slice(0, a), from: seg.slice(a + 1, b), text: seg.slice(b + 1) };
  });

/** 输入映射弹卡 — 把上游图片精确分配到工作流的每个图片入口（深度图口/图生图口…）。
 *  入口 = 暴露的图片参数 + 未占用的 LoadImage 节点，顺序与引擎默认分配完全一致（resolveImageAssignments 同源）；
 *  未映射的入口仍走默认顺序（第 i 张图进第 i 个入口）。 */
function ImageSlotPanel({ selId, onClose }: { selId: string; onClose: () => void }) {
  const node = useBoard((s) => s.nodes.find((n) => n.id === selId));
  const upd = useBoard((s) => s.updateData);
  const templates = useComfyTemplates();
  const [openKey, setOpenKey] = useState<string | null>(null);
  // 上游图（join/split 保证只在内容变化时重渲染）
  const upImgs = useBoard(() => {
    if (!selId) return "";
    return collectUpstream(selId).images.join("\n");
  })
    .split("\n")
    .filter(Boolean);
  if (!node) return null;
  const d = node.data as ComfyData;
  const tpl = templates.find((t) => t.id === d.templateId);
  if (!tpl) return null;

  // 入口列表：暴露图片参数（顺序=引擎顺序）+ 未被参数占用的 LoadImage 节点（按编号排序）
  const entries = buildImageEntries(tpl, d.variantId);
  const map = d.imageSlotMap ?? {};

  const pick = (key: string, val: string | undefined) => {
    const next = { ...map };
    if (val === undefined) delete next[key];
    else next[key] = val;
    upd(selId, { imageSlotMap: Object.keys(next).length ? next : undefined });
  };

  // 分配预演与提交器同源（含本地值优先：本地非空入口不参与分配、其映射不扣队列）；行内明示本地值状态
  const variant = findVariant(tpl, d.variantId);
  const branchParams = (variant?.id ? d.paramsByVariant?.[variant.id] : undefined) ?? d.params ?? {};
  const localValued = new Set(
    effectiveParams(tpl, variant?.id)
      .filter((p) => p.kind === "image" && branchParams[p.key] !== undefined && branchParams[p.key] !== "")
      .map((p) => p.key),
  );
  const { assignments, stale } = resolveImageAssignments(entries, upImgs, map, branchParams);
  const staleKeys = new Set(stale.map((s) => s.key));
  const curOf = (key: string): string | undefined => assignments[key] ?? (staleKeys.has(key) ? map[key] : undefined);

  return (
    <div className="gd-side-panel glass nodrag nowheel">
      <div className="gd-up-head">
        <b>输入映射</b>
        <span className="gd-up-sum">{entries.length} 个图片入口 · 上游 {upImgs.length} 张</span>
        <button className="icon-btn" title="关闭" aria-label="关闭" onClick={onClose}>
          <IcClose size={14} />
        </button>
      </div>
      <div className="gd-up-body">
        {!entries.length ? (
          <div className="gp-hint">该工作流没有图片入口（没有图片参数，也没有 LoadImage 节点）。</div>
        ) : (
          <>
            <div className="gd-up-sec">
              上游图（共 {upImgs.length} 张）→ 点每行的缩略图，把它指定到对应入口；「自动」= 按顺序分配
            </div>
            {upImgs.length ? (
              <div className="gd-up-row">
                {upImgs.map((s, i) => (
                  <Thumb key={i} src={s} alt="" title={`图${i + 1}`} />
                ))}
              </div>
            ) : (
              <div className="gp-hint">没有上游图片：连图片节点到本节点的输入口后才有图可映射。</div>
            )}
            {entries.map((e) => {
              const cur = curOf(e.key);
              const explicit = e.key in map;
              const none = map[e.key] === COMFY_SLOT_NONE;
              const auto = !explicit;
              const isStale = staleKeys.has(e.key);
              const local = localValued.has(e.key);
              const state = isStale
                ? { text: "来源已断开", cls: "none" }
                : local
                  ? { text: "本地值优先", cls: "" }
                  : none
                    ? { text: "无图", cls: "none" }
                    : auto
                      ? { text: `自动 · ${cur ? `图${upImgs.indexOf(cur) + 1}` : "无"}`, cls: "" }
                      : { text: `图${upImgs.indexOf(cur ?? "") + 1 || "?"} · 指定`, cls: "mapped" };
              return (
                <div key={e.key}>
                  <div className="gd-slot-row" onClick={() => setOpenKey(openKey === e.key ? null : e.key)}>
                    <b className="gd-slot-lab" title={e.key}>
                      {e.label}
                    </b>
                    <span style={{ flex: 1 }} />
                    <span className={`gd-slot-state ${state.cls}`}>{state.text}</span>
                    {cur && !none ? <Thumb src={cur} alt="" className="gd-slot-thumb" /> : <span className="gd-slot-thumb empty">无</span>}
                  </div>
                  {openKey === e.key ? (
                    <div className="gd-slot-pick">
                      <button className={`btn sm ${auto ? "primary" : ""}`} onClick={() => { pick(e.key, undefined); setOpenKey(null); }}>
                        自动（按剩余图片顺序）
                      </button>
                      <button className={`btn sm ${none ? "primary" : ""}`} onClick={() => { pick(e.key, COMFY_SLOT_NONE); setOpenKey(null); }}>
                        无图
                      </button>
                      {upImgs.map((s, k) => (
                        <button
                          key={k}
                          className={`gd-slot-cell ${cur === s ? "on" : ""}`}
                          title={`图${k + 1}`}
                          onClick={() => { pick(e.key, s); setOpenKey(null); }}
                        >
                          <Thumb src={s} alt="" />
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
            <div className="gp-hint" style={{ marginTop: 6 }}>
              「无图」= 明确不给该入口图（部分工作流可能因此报错）；「本地值优先」的字段先清空参数值，映射才会生效
              （此时断线的映射本轮不生效、不拦截，可顺手清除）。其余入口断线的映射运行前会被拦截。映射存于节点数据，随画布保存。
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** 文本映射弹卡 — 为当前分支每个可编辑文本字段选择上游文本来源：
 *  自动（默认规则：首个留空正向提示词合并上游）/ 指定某段 / 合并全部 / 不接入。
 *  来源每轮取实时输出，只覆盖提交副本；手填值保留在参数里，取消映射即恢复。 */
function TextInputPanel({ selId, fields, parts, onClose }: {
  selId: string;
  /** 当前分支有效、可编辑的文本参数（含在线矫正 combo 后的判定） */
  fields: ComfyExposedParam[];
  /** 实时上游文本段（与提交器同序） */
  parts: UpstreamTextPart[];
  onClose: () => void;
}) {
  const node = useBoard((s) => s.nodes.find((n) => n.id === selId));
  const upd = useBoard((s) => s.updateData);
  const [openKey, setOpenKey] = useState<string | null>(null);
  if (!node) return null;
  const d = node.data as ComfyData;
  const map = d.textInputMap ?? {};
  const pick = (key: string, val: ComfyTextSource | undefined) => {
    const next = { ...map };
    if (val === undefined) delete next[key];
    else next[key] = val;
    upd(selId, { textInputMap: Object.keys(next).length ? next : undefined });
  };
  // 孤儿映射：换模板/分支后字段不在当前有效参数里，或该字段是下拉选择（不能映射自由文本）
  const fieldKeys = new Set(fields.map((f) => f.key));
  const orphans = Object.keys(map).filter((k) => !fieldKeys.has(k));
  // 同一节点多段文本的段内序号（映射存的 index 就是它）
  const segIndexOf = (i: number) => parts.slice(0, i).filter((p) => p.nodeId === parts[i].nodeId).length;
  const stateOf = (key: string): { text: string; cls: string } => {
    const spec = map[key];
    if (!spec) return { text: "自动", cls: "" };
    if (spec.from === "none") return { text: "不接入", cls: "none" };
    if (spec.from === "merge") return { text: `合并全部${parts.length ? ` ${parts.length} 段` : "（上游无文本）"}`, cls: "mapped" };
    const index = spec.index ?? 0;
    const hit = parts.filter((p) => p.nodeId === spec.nodeId)[index];
    return hit ? { text: `来自 ${hit.from ?? "上游"} · 段${index + 1}`, cls: "mapped" } : { text: "来源已失效", cls: "none" };
  };
  return (
    <div className="gd-side-panel glass nodrag nowheel">
      <div className="gd-up-head">
        <b>文本映射</b>
        <span className="gd-up-sum">{fields.length} 个文本字段 · 上游 {parts.length} 段</span>
        <button className="icon-btn" title="关闭" aria-label="关闭" onClick={onClose}>
          <IcClose size={14} />
        </button>
      </div>
      <div className="gd-up-body">
        {parts.length ? (
          <>
            <div className="gd-up-sec">上游文本（共 {parts.length} 段）→ 点字段行选择来源；同一节点输出多段时按段号区分</div>
            {parts.map((p, i) => (
              <div key={i} className="gd-up-text">
                <div className="gd-up-text-head">
                  <b>段{i + 1}</b>
                  <span className="gd-up-from" title={p.from}>{p.from}{segIndexOf(i) > 0 ? ` · 第${segIndexOf(i) + 1}段` : ""}</span>
                </div>
                <div className="gd-up-text-body">{p.text}</div>
              </div>
            ))}
          </>
        ) : (
          <div className="gp-hint">上游没有文本：连接文本节点（提示词 / 对话 / ComfyUI 文本输出）后才有内容可映射。</div>
        )}
        {!fields.length ? (
          <div className="gp-hint">
            当前分支没有可映射的文本参数——需在模板编辑器勾选暴露文本输入（正/负提示词、system_prompt、value 等）；
            下拉选择类字段不能映射自由文本。
          </div>
        ) : (
          fields.map((f) => {
            const spec = map[f.key];
            const auto = !spec;
            const st = stateOf(f.key);
            return (
              <div key={f.key}>
                <div className="gd-slot-row" onClick={() => setOpenKey(openKey === f.key ? null : f.key)}>
                  <b className="gd-slot-lab" title={f.key}>{comfyParamLabel(f)}</b>
                  <span style={{ flex: 1 }} />
                  <span className={`gd-slot-state ${st.cls}`}>{st.text}</span>
                </div>
                {openKey === f.key ? (
                  <div className="gd-text-pick">
                    <button className={`btn sm ${auto ? "primary" : ""}`} title="默认规则：首个留空的正面提示词字段自动合并上游全部文本，其余用本地值" onClick={() => { pick(f.key, undefined); setOpenKey(null); }}>
                      自动（默认规则）
                    </button>
                    <button className={`btn sm ${spec?.from === "merge" ? "primary" : ""}`} title="全部上游文本按段换行合并后填入该字段" onClick={() => { pick(f.key, { from: "merge" }); setOpenKey(null); }}>
                      合并全部{parts.length ? `（${parts.length} 段）` : ""}
                    </button>
                    <button className={`btn sm ${spec?.from === "none" ? "primary" : ""}`} title="不吃自动上游文本，保持本地值（不回退自动）" onClick={() => { pick(f.key, { from: "none" }); setOpenKey(null); }}>
                      不接入
                    </button>
                    {parts.map((p, i) => {
                      const idx = segIndexOf(i);
                      const cur = spec?.from === "node" && spec.nodeId === p.nodeId && (spec.index ?? 0) === idx;
                      return (
                        <button key={i} className={`gd-text-src ${cur ? "on" : ""}`} title={p.text} onClick={() => { pick(f.key, { from: "node", nodeId: p.nodeId, index: idx }); setOpenKey(null); }}>
                          <b>段{i + 1}</b>
                          <span>{p.from}</span>
                          <small>{p.text.slice(0, 26)}{p.text.length > 26 ? "…" : ""}</small>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })
        )}
        {orphans.length ? (
          <>
            <div className="gd-up-sec">已失效的文本映射（字段不在当前分支的可编辑文本参数中，不参与运行）：</div>
            {orphans.map((k) => (
              <div key={k} className="cf-orphan-row">
                <span className="cf-orphan-key">{k}</span>
                <button className="icon-btn" title="清掉这条失效映射" onClick={() => pick(k, undefined)}>
                  <IcClose size={14} />
                </button>
              </div>
            ))}
          </>
        ) : null}
        <div className="gp-hint" style={{ marginTop: 6 }}>
          映射只覆盖本轮提交值，手填值保留在参数里，取消映射即恢复；指定来源每轮取实时输出，来源断开会在运行前报错。
        </div>
      </div>
    </div>
  );
}

const EMPTY_STRSET = new Set<string>();
const EMPTY_IMG_ENTRIES: { key: string; label: string }[] = [];

export function ComfyConfigPanel() {
  const toolbarOptions = useRef<HTMLDivElement>(null);
  const toolbarActions = useRef<HTMLDivElement>(null);
  const [toolbarWidth, setToolbarWidth] = useState(860);
  const selId = useBoard((s) => {
    const sel = s.nodes.filter((n) => n.selected);
    return sel.length === 1 && sel[0].type === "comfy" ? sel[0].id : null;
  });
  const node = useBoard((s) => (selId ? s.nodes.find((n) => n.id === selId) : undefined));
  const upd = useBoard((s) => s.updateData);
  const templates = useComfyTemplates();
  const setTemplateMgr = useUi((s) => s.setTemplateMgr);
  const suppressed = useUi((s) => s.genPanelSuppressed);
  const [upOpen, setUpOpen] = useState(false);
  const [slotOpen, setSlotOpen] = useState(false);
  const [textOpen, setTextOpen] = useState(false);
  // 一次 collectUpstream 同时取计数、上游图与文本段（此前两次订阅 = 每次 store 变化跑两遍上游递归）；
  // 文本段带来源节点 id/名称，供映射与覆盖状态使用，只在有上游时才做第二次遍历
  const UP_SNAP_SEP = "\u0002";
  const upSnapshot = useBoard(() => {
    if (!selId) return "";
    const u = collectUpstream(selId);
    if (!u.texts.length && !u.images.length) return "";
    const tp = u.texts.length
      ? collectUpstreamParts(selId).filter((p) => p.kind === "text").map((p) => `${p.nodeId}\u0001${p.from}\u0001${p.value}`).join("\u0000")
      : "";
    return `${u.texts.length},${u.images.length}${UP_SNAP_SEP}${u.images.join("\n")}${UP_SNAP_SEP}${tp}`;
  });
  const [upTextN, upImgN, upImgs, upTextParts] = useMemo(() => {
    if (!upSnapshot) return [0, 0, [] as string[], [] as UpstreamTextPart[]];
    const [counts, imgs, tp] = upSnapshot.split(UP_SNAP_SEP);
    const [t, i] = counts.split(",").map(Number);
    return [t || 0, i || 0, imgs ? imgs.split("\n").filter(Boolean) : [], tp ? parseTextParts(tp) : []];
  }, [upSnapshot, UP_SNAP_SEP]);
  // 本组件靠 return null 隐藏（不会卸载），换节点时手动收起上游面板
  useEffect(() => {
    setUpOpen(false);
    setSlotOpen(false);
    setTextOpen(false);
  }, [selId]);

  // 在线节点定义补齐下拉、滑块、范围与中文名；离线仍使用模板保存的元数据。
  // ⚠ hooks 全部在条件 return 之前；提前用 selector 取 templateId/variantId 供 effect 依赖
  const comfyHost = useSettings((s) => s.settings.comfy.host);
  const curTplId = useBoard((s) => {
    const n = s.nodes.find((x) => x.id === selId);
    return n?.type === "comfy" ? (n.data as ComfyData).templateId : undefined;
  });
  const curVariantId = useBoard((s) => {
    const n = s.nodes.find((x) => x.id === selId);
    return n?.type === "comfy" ? (n.data as ComfyData).variantId : undefined;
  });
  const tplEarly = templates.find((t) => t.id === curTplId);
  useEffect(() => { setSlotOpen(false); setTextOpen(false); }, [tplEarly, curVariantId]);
  // 分支执行上下文：与提交器同一套提取+裁剪（正向文本入口 / 有效节点 / 图片入口），覆盖状态与映射判定同源
  const variantContext = useMemo(() => {
    if (!tplEarly) return { positiveKeys: EMPTY_STRSET, wfIds: EMPTY_STRSET, imageEntries: EMPTY_IMG_ENTRIES };
    try {
      const { wf } = extractAndPruneVariant(tplEarly, curVariantId);
      const wfIds = new Set(Object.keys(wf));
      const positiveKeys = new Set(analyzeCaps(wf).textEntries.filter((e) => !e.negative).map((e) => `${e.nodeId}.${e.input}`));
      return { positiveKeys, wfIds, imageEntries: buildImageEntries(tplEarly, curVariantId) };
    } catch {
      return { positiveKeys: EMPTY_STRSET, wfIds: EMPTY_STRSET, imageEntries: EMPTY_IMG_ENTRIES };
    }
  }, [tplEarly, curVariantId]);
  const [liveParams, setLiveParams] = useState<Record<string, ComfyExposedParam> | null>(null);
  // object_info 是否拉取成功（false = ComfyUI 离线/失败）：疑似 combo 的参数据此显示提示
  const [comboOffline, setComboOffline] = useState(false);
  useEffect(() => {
    let on = true;
    if (!tplEarly) {
      setLiveParams(null);
      setComboOffline(false);
      return;
    }
    setLiveParams(null);
    setComboOffline(false);
    const selected = findVariant(tplEarly, curVariantId);
    const unresolved = (!!curVariantId && !selected) || ((tplEarly.variants?.length ?? 0) > 1 && !selected);
    if (unresolved) {
      setLiveParams({});
      return;
    }
    const base = effectiveParams(tplEarly, selected?.id);
    void (async () => {
      const info = await fetchObjectInfo(comfyHost);
      const r = await enrichParamsWithCombo(comfyHost, tplEarly.workflow, base);
      if (!on) return;
      setComboOffline(!info);
      setLiveParams(Object.fromEntries(r.map((p) => [p.key, p])));
    })();
    return () => {
      on = false;
    };
  }, [tplEarly, curVariantId, comfyHost]);

  // 根据真实控件宽度扩展面板，控件换行时也不会把右上角操作挤到左侧。
  useLayoutEffect(() => {
    const options = toolbarOptions.current, actions = toolbarActions.current;
    if (!options || !actions) return;
    const measure = () => {
      const children = [...options.children] as HTMLElement[];
      const width = children.reduce((sum,child)=>sum+child.getBoundingClientRect().width,0)
        + Math.max(0,children.length-1)*6 + actions.getBoundingClientRect().width + 42;
      setToolbarWidth(Math.ceil(width));
    };
    const observer = new ResizeObserver(measure);
    for (const child of [...options.children, actions]) observer.observe(child);
    measure();
    return () => observer.disconnect();
  }, [selId, tplEarly, curVariantId, upTextN, upImgN, suppressed]);

  if (!selId || !node || suppressed) return null;
  const d = node.data as ComfyData;
  const tpl = templates.find((t) => t.id === d.templateId);
  const running = d.status === "running";
  // 缺省分支与执行器同源：明确 default 或唯一分支，不能猜多分支里的第一条。
  const selectedVariant = tpl ? findVariant(tpl, d.variantId) : undefined;
  const variantId = selectedVariant?.id;
  const variants = tpl?.variants;
  const hasMultiVariants = !!variants && variants.length > 1;
  const unresolvedVariant = (!!d.variantId && !selectedVariant) || (hasMultiVariants && !selectedVariant);
  const emptyVariant = !!selectedVariant && !selectedVariant.outputNodeIds.length && !(selectedVariant.id === "default" && variants?.length === 1);
  const missingOutput = !!selectedVariant?.outputNodeIds.some(id => !tpl?.workflow[id]);
  const branchIssue = unresolvedVariant ? "请选择子工作流分支" : emptyVariant ? "此分支尚未指定输出节点" : missingOutput ? "此分支的输出节点已不存在" : "";
  const effParams = tpl && !unresolvedVariant ? effectiveParams(tpl, variantId).map((p) => liveParams?.[p.key] ?? p) : [];
  const automaticTasks = new Set<string>();
  for (const [id,n] of Object.entries(tpl?.workflow ?? {})) {
    if (n.class_type !== 'Qwen21UnifiedEncode' || !variantContext.wfIds.has(id)) continue;
    const mode=n.inputs.mode;
    if (Array.isArray(mode) && mode[1]===1 && tpl?.workflow[String(mode[0])]?.class_type==='Qwen21PEWorkbench') automaticTasks.add(`${mode[0]}.task`);
    else if (!Array.isArray(mode)) automaticTasks.add(`${id}.mode`);
  }
  // 当前分支的参数值：paramsByVariant 优先（分支参数记忆），回落 data.params（老数据兼容）
  const branchParams = (variantId ? d.paramsByVariant?.[variantId] : undefined) ?? d.params ?? {};
  const setParam = (key: string, v: string | number | boolean) => {
    const next = { ...branchParams, [key]: v };
    const patch: Partial<ComfyData> = { params: next };
    // 多分支模板：同时把值记进 paramsByVariant，切换分支不丢参数
    if (variantId) patch.paramsByVariant = { ...(d.paramsByVariant ?? {}), [variantId]: next };
    upd(selId, patch);
  };
  const clearParam = (key: string) => {
    const next = { ...branchParams };
    delete next[key];
    const patch: Partial<ComfyData> = { params: next };
    if (variantId) patch.paramsByVariant = { ...(d.paramsByVariant ?? {}), [variantId]: next };
    upd(selId, patch);
  };
  // 切换分支：旧分支值已随 setParam 存入 paramsByVariant，这里只更新 variantId 和 params 展示
  const switchVariant = (newVid: string) => {
    const stored = d.paramsByVariant?.[newVid] ?? {};
    upd(selId, { variantId: newVid || undefined, params: stored });
  };

  // 覆盖状态与提交器同源：文本走 analyzeTextInputs（autoKey 即提交循环的自动填充字段），
  // 图片走 resolveImageAssignments（本地手填值优先，只有留空字段才可能被上游替换）
  const textAnalysis = analyzeTextInputs(
    effParams.filter((p) => variantContext.wfIds.has(p.nodeId)),
    variantContext.positiveKeys,
    branchParams,
    upTextParts,
    d.textInputMap,
  );
  const textStates = textAnalysis.states;
  const imgAssign = resolveImageAssignments(variantContext.imageEntries, upImgs, d.imageSlotMap, branchParams);
  const noteFor = (p: ComfyExposedParam): { text: string; err?: boolean; preview?: string; previewImage?: string } | undefined => {
    const own = branchParams?.[p.key];
    if (p.kind === "image") {
      if (own !== undefined && own !== "") {
        // 本地值优先（执行器同样忽略失效映射）：中性提示可去清除——不标替代虚线、不报错、不误报覆盖
        if (imgAssign.stale.some((s) => s.key === p.key)) return { text: "本地值优先 · 输入映射绑定的图片已不在当前上游（本轮不生效，可在「输入映射」清除）" };
        return undefined; // 本地值优先，本轮不被上游替换
      }
      if (imgAssign.stale.some((s) => s.key === p.key)) return { text: "输入映射绑定的图片已不在当前上游，运行前会报错拦截", err: true };
      const src = imgAssign.assignments[p.key];
      if (!src) return undefined;
      const n = upImgs.indexOf(src) + 1;
      return { text: `已从上游获取内容 · 图${n}${d.imageSlotMap?.[p.key] === src ? " · 输入映射" : " · 自动"}`, previewImage: src };
    }
    const st = textStates[p.key];
    if (!st) return undefined;
    if (st.how === "error") return { text: st.message, err: true };
    // 被上游实际替代的文本字段：把「本轮实际提交内容」一并交给参数卡只读展示，手填值保留为本地草稿
    if (st.how === "auto") return { text: `已从上游获取内容 · 上游 ${upTextParts.length} 段文本自动合并（提示词留空时生效）`, preview: upTextParts.map((x) => x.text).join("\n") };
    if (st.how === "merge") return { text: `已从上游获取内容 · 合并全部 ${upTextParts.length} 段（文本映射）`, preview: textAnalysis.values[p.key] ?? "" };
    return { text: `已从上游获取内容 · ${st.sourceFrom ?? "上游节点"} 段${st.segment}（文本映射）`, preview: st.text };
  };

  /** 选择某段文本时，把同一段从其他框移走；其他明确绑定不同来源的框保持原设置。 */
  const pickTextSource = (key: string, choice: string) => {
    const next = { ...(d.textInputMap ?? {}) };
    if (choice === "auto") delete next[key];
    else if (choice === "none" || choice === "merge") next[key] = { from: choice };
    else if (choice.startsWith("part:")) {
      const partIndex = Number(choice.slice(5));
      const part = upTextParts[partIndex];
      if (!part) return;
      const index = upTextParts.slice(0, partIndex).filter((x) => x.nodeId === part.nodeId).length;
      next[key] = { from: "node", nodeId: part.nodeId, index };
      for (const other of effParams.filter(isEditableTextParam)) {
        if (other.key === key) continue;
        const spec = next[other.key];
        const duplicate = spec?.from === "node" && spec.nodeId === part.nodeId && (spec.index ?? 0) === index;
        const automatic = textStates[other.key]?.how === "auto" && upTextParts.length === 1;
        const merged = textStates[other.key]?.how === "merge" && upTextParts.length === 1;
        if (duplicate || automatic || merged) next[other.key] = { from: "none" };
      }
    } else return;
    upd(selId, { textInputMap: Object.keys(next).length ? next : undefined });
  };
  const textSourceControl = (p: ComfyExposedParam) => {
    if (!isEditableTextParam(p)) return undefined;
    const spec = d.textInputMap?.[p.key];
    const partIndex = spec?.from === "node" ? upTextParts.findIndex((part, i) =>
      part.nodeId === spec.nodeId && upTextParts.slice(0, i).filter((x) => x.nodeId === part.nodeId).length === (spec.index ?? 0)) : -1;
    const value = !spec ? "auto" : spec.from === "node" ? (partIndex >= 0 ? `part:${partIndex}` : "missing") : spec.from;
    const options = [
      { value: "auto", label: "自动", desc: "按原规则选择首个留空的正向文本框" },
      { value: "none", label: "不接入 · 使用本地", desc: "不读取上游文本，保留此框原值" },
      { value: "merge", label: "合并全部上游", desc: "将全部上游文字合并到此框" },
      ...(value === "missing" ? [{ value: "missing", label: "来源已断开", desc: "请选择新来源或改为不接入", disabled: true }] : []),
      ...upTextParts.map((part, i) => ({ value: `part:${i}`, label: `段${i + 1} · ${part.from ?? "上游文本"}`, desc: part.text.slice(0, 70) })),
    ];
    return <PopSelect
      className="cf-param-source-select"
      title={`${comfyParamLabel(p)} · 上游文本来源`}
      value={value}
      options={options}
      onChange={(choice) => pickTextSource(p.key, choice)}
      up
    />;
  };

  // 映射管理入口：当前分支存在已保存映射或可映射字段时保留——上游断线后仍能进入清除旧映射；
  // 坏分支（branchIssue）依旧禁用，与运行前拦截一致。
  const canMapImages = upImgN > 0 || Object.keys(d.imageSlotMap ?? {}).length > 0 || variantContext.imageEntries.length > 0;
  const canMapTexts = upTextN > 0 || Object.keys(d.textInputMap ?? {}).length > 0 || effParams.some(isEditableTextParam);

  const preferredColumns = d.paramColumns ?? Math.min(4, Math.max(2, Math.ceil(effParams.length / 3)));
  const panelWidth = Math.min(1280, Math.max(620, preferredColumns * 255 + 28, toolbarWidth));
  return (
    <div className="gen-panel comfy-config-panel" data-auto-columns={d.paramColumns === undefined} style={{ "--cf-panel-width": `${panelWidth}px` } as CSSProperties}>
      <div className="gd-main glass">
        <div className="gd-toolbar nodrag">
          <div className="cf-toolbar-options" ref={toolbarOptions}>
          <PopSelect
            style={{ width: 260, minWidth: 0, maxWidth: '100%' }}
            title="工作流模板"
            triggerIcon
            value={d.templateId ?? ""}
            placeholder={tpl?.workflowId ? `${tpl.name}（源目录）` : "选择定制模板…"}
            options={templates.filter(t => !t.workflowId).map((t) => {
              const vc = t.variants?.length ?? 0;
              const pc = effectiveParams(t).length;
              const desc = vc > 1 ? `${vc} 个分支 · ${pc} 个参数` : pc ? `${pc} 个参数` : undefined;
              return { value: t.id, label: t.name, desc: `${t.workflowId ? "源目录 · 只读" : "独立定制"}${desc ? ` · ${desc}` : ""} · 模板 ID ${t.id}`, icon: <IcFlow size={14} /> };
            })}
            onChange={(v) => { if (v !== d.templateId) upd(selId, { templateId: v || undefined, variantId: undefined, params: {}, paramsByVariant: undefined }); }}
            up
          />
          {hasMultiVariants ? (
            <PopSelect
              style={{ width: 170, minWidth: 0, maxWidth: '100%' }}
              title="子工作流分支"
              triggerIcon
              value={variantId ?? ""}
              placeholder="请选择分支"
              options={(variants ?? []).map((v) => {
                const cur = findVariant(tpl!, v.id);
                const pc = cur?.params.length ?? effParams.length;
                return { value: v.id, label: v.name, desc: pc ? `${pc} 个参数` : undefined, icon: <IcFlow size={14} /> };
              })}
              onChange={switchVariant}
              up
            />
          ) : null}
          <button
            className="icon-btn"
            title={tpl?.workflowId ? "导入独立模板后定制参数" : "管理独立模板"}
            aria-label="管理模板（导入 / 编辑要暴露的参数）"
            onClick={() => setTemplateMgr(true, tpl?.workflowId ? tpl.id : undefined)}
          >
            <IcGear size={17} />
          </button>
          {upTextN > 0 || upImgN > 0 ? (
            <button
              className={`gd-up-toggle${upOpen ? " on" : ""}`}
              title="查看上游传入的提示词与图片（首个留空的正面提示词字段自动合并上游文本，图片参数留空自动用上游图；可在文本/输入映射里逐字段指定）"
              onClick={() => setUpOpen((v) => !v)}
            >
              上游{upTextN > 0 ? ` ${upTextN}段` : ""}
              {upImgN > 0 ? ` ${upImgN}图` : ""}
            </button>
          ) : null}
          {canMapImages ? (
            <button
              className={`gd-up-toggle${slotOpen && !branchIssue ? " on" : ""}`}
              disabled={!!branchIssue}
              title={branchIssue || "输入映射：把上游图片精确分配到工作流的每个图片入口（深度图口 / 图生图口…），不再按顺序乱塞；上游断线后仍可进入清除旧映射"}
              onClick={() => setSlotOpen((v) => !v)}
            >
              输入映射
            </button>
          ) : null}
          {canMapTexts ? (
            <button
              className={`gd-up-toggle${textOpen && !branchIssue ? " on" : ""}`}
              disabled={!!branchIssue}
              title={branchIssue || "文本映射：为每个可编辑文本字段（正/负提示词、system_prompt、value…）选择上游来源——自动 / 指定来源 / 合并全部 / 不接入；上游断线后仍可进入清除旧映射"}
              onClick={() => setTextOpen((v) => !v)}
            >
              文本映射
            </button>
          ) : null}
          <button
            className={`gd-up-toggle${d.freeAfter ? " on" : ""}`}
            title="运行结束后自动清理 ComfyUI 显存（卸载模型 + 释放缓存）；大工作流防显存堆积，代价是下次运行重新加载模型"
            onClick={() => upd(selId, { freeAfter: !d.freeAfter })}
          >
            清显存
          </button>
          </div>
          <div className="cf-toolbar-actions" ref={toolbarActions}>
          {/* 计算器固定在右侧操作组：左侧选项换行时它仍与瀑布流/运行按钮同在首行，不再被挤到下一行 */}
          <PixelCalculator key={`${selId}:${d.templateId}:${variantId}`} params={effParams} values={branchParams} onApply={patch => {
            const next = { ...branchParams, ...patch };
            upd(selId, { params: next, ...(variantId ? { paramsByVariant: { ...d.paramsByVariant, [variantId]: next } } : {}) });
          }}/>
          <PopSelect title="瀑布流列数" triggerIcon value={String(d.paramColumns ?? "auto")} options={[{value:"auto",label:"瀑布流 · 自动",desc:"列数与窗口宽度自动适配",icon:<IcFlow size={14}/>},...[1,2,3,4,5,6].map(n=>({value:String(n),label:`瀑布流 · ${n} 列`,icon:<IcFlow size={14}/>}))]} onChange={v=>upd(selId,{paramColumns:v === "auto" ? undefined : Number(v) as ComfyData["paramColumns"]})} up/>
          <button
            className="gd-up-toggle cf-run-current"
            disabled={running || !tpl || !!branchIssue}
            title={branchIssue || "仅运行当前 ComfyUI 节点，使用直接上游已有输出；即使上游显示待更新，也不会重新运行它"}
            onClick={() => void runCurrentNode(selId)}
          >仅运行本节点</button>
          <button
            className="gd-send"
            disabled={running || !tpl || !!branchIssue}
            title={branchIssue || "运行工作流（上游未运行的节点会按依赖顺序先自动运行）"}
            aria-label="运行工作流"
            onClick={() => void runFlow(selId)}
          >
            {running ? <IcLoading size={17} /> : <IcPlay size={16} />}
          </button>
          </div>
        </div>
        {tpl ? (
          branchIssue ? (
            <div className="gp-hint">{branchIssue}</div>
          ) : effParams.length ? (
            <>
            <div className="cf-params nodrag nowheel">
              <ComfyMasonry columns={d.paramColumns}>
              {effParams.map((p) => automaticTasks.has(p.key) ? (
                <div className="cf-param-field" data-param-key={p.key} key={p.key}>
                  <label>{comfyParamLabel(p)}</label>
                  <PopSelect title="Qwen 2.1 任务" value={String(branchParams[p.key] ?? 'auto')} options={[
                    { value: 'auto', label: '自动（随有效参考图切换）', desc: '无图文生图、1 图单图编辑、2–10 图多图编辑' },
                    ...['文生图', '单图编辑', '多图编辑'].map(value => ({ value, label: value, desc: '手动选择；运行时核对实际参考图数量' })),
                  ]} onChange={value => value === 'auto' ? clearParam(p.key) : setParam(p.key, value)} up />
                  <span className="gp-hint">手动模式与实际接入图片数量不符时会提示调整，避免错误任务产生异常结果。</span>
                </div>
              ) : (
                <ParamField
                  key={p.key}
                  p={p.input==='transparent' && tpl.workflow[p.nodeId]?.class_type==='Qwen21UnifiedEncode' ? {...p,tooltip:'要求模型生成透明背景；原生 Alpha 仍可能残留半透明底色，可在精细蒙版中修正。'} : p}
                  value={branchParams?.[p.key]}
                  onChange={(v) => setParam(p.key, v)}
                  comboOffline={liveParams !== null && comboOffline}
                  upstreamNote={noteFor(p)}
                  sourceControl={textSourceControl(p)}
                />
              ))}
              </ComfyMasonry>
            </div>
            {(() => {
              // 孤儿参数（规格 FR-009）：实例覆盖值还在，但模板定义里该输入已被移除（多为工作流升级后）。
              // 值保留不丢（运行时不生效），这里灰显 + 可单条清除
              const effKeys = new Set(effParams.map((p) => p.key));
              const orphans = Object.entries(branchParams ?? {}).filter(([k]) => !effKeys.has(k));
              if (!orphans.length) return null;
              const clearOrphan = (key: string) => {
                const next = { ...branchParams };
                delete next[key];
                const patch: Partial<ComfyData> = { params: next };
                if (variantId) patch.paramsByVariant = { ...(d.paramsByVariant ?? {}), [variantId]: next };
                upd(selId, patch);
              };
              return (
                <div className="cf-orphan nodrag">
                  <div className="gp-hint">已失效的参数覆盖（工作流定义里已移除，不参与运行；值已保留）：</div>
                  {orphans.map(([k, v]) => (
                    <div key={k} className="cf-orphan-row">
                      <span className="cf-orphan-key">{k}</span>
                      <span className="gp-hint cf-orphan-val">{String(v)}</span>
                      <button className="icon-btn" title="清掉这条失效覆盖值" onClick={() => clearOrphan(k)}>
                        <IcClose size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              );
            })()}
            </>
          ) : (
            <div className="gp-hint">
              该模板没有暴露参数——点左侧齿轮可勾选要暴露的参数；直接点右侧圆钮即可运行。
            </div>
          )
        ) : (
          <div className="gp-hint">
            还没有模板？点齿轮导入 ComfyUI 工作流（API 格式 JSON），并勾选要暴露的参数。
          </div>
        )}
      </div>
      {upOpen ? <UpstreamPanel nodeId={selId} onClose={() => setUpOpen(false)} /> : null}
      {slotOpen && tpl && !branchIssue ? <ImageSlotPanel selId={selId} onClose={() => setSlotOpen(false)} /> : null}
      {textOpen && tpl && !branchIssue ? (
        <TextInputPanel selId={selId} fields={effParams.filter(isEditableTextParam)} parts={upTextParts} onClose={() => setTextOpen(false)} />
      ) : null}
    </div>
  );
}
