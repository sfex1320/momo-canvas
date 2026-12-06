/**
 * 组（主节点）：虚线框容器，拖动组时成员跟随；
 * 右侧统一出口把成员输出按位置顺序聚合给下游（端口统一后，按成员各自输出类型分流：文本/图片/视频/音频）
 * 头部可把整组（含内部连线）存为画布模板，Spotlight / 双击菜单可反复实例化；
 * 图层组（元素工坊拆解产物）额外提供「合成图层」：按成员顺序叠加成一张图。
 * 分镜组（frameless）：平时只见贴片，悬停显示组框与工具条——重排(每行N格)/拼接/序号/转普通组/解组。
 */
import "../designTools.css";
import { groupImageMembers, reflowStickerGroup } from "../../../core/stickerWorkflow";
import "../sticker.css";
import { lazy, memo, Suspense, useEffect, useRef, useState } from "react";
import {useShallow} from 'zustand/react/shallow';
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { useBoard } from "../../../core/stores/boardStore";
import { useSettings } from "../../../core/stores/settingsStore";
import { imageDims } from "../../../core/imageInfo";
import { nodeMainImage } from "../../../core/nodeImages";
import { useTemplates } from "../../../core/stores/templateStore";
import { toast, useUi } from "../../../core/stores/uiStore";
import { composeLayerGroup } from "../../../core/elementSplit";
import { reflowStoryboardGroup, stitchStoryboardGroup, storyboardToNormalGroup } from "../../../core/nodeEdit";
import { PopSelect } from "../../../ui/PopSelect";
import { IcCheck, IcEdit, IcEye, IcEyeOff, IcFit, IcFolder, IcGrid, IcGroup, IcImage, IcLayers, IcLoading, IcLock, IcTag, IcTrash, IcWand } from "../../../ui/icons";
import type { GroupData, GroupLayoutMode } from "../../../core/types";

const GroupImageExportButton = lazy(() => import('../GroupImageExportButton').then(module => ({ default: module.GroupImageExportButton })));
const InlineLayerStage = lazy(() => import('../InlineLayerStage'));

export const GroupNode = memo(function GroupNode({ id, selected }: NodeProps) {
  // 只订阅本组成员的原引用；保留成员拖动、测量与原自动排版触发条件。
  const members = useBoard(useShallow(s=>s.nodes.filter(n=>n.parentId===id)));
  const fit = useBoard((s) => s.fitGroupToMembers);
  const relayout = useBoard((s) => s.relayoutGroup);
  const setLayout = useBoard((s) => s.setGroupLayout);
  const count = members.length;
  const removeNode = useBoard((s) => s.removeNode);
  const spotlightKey = useSettings(s => s.settings.hotkeys.spotlight);
  const updateData = useBoard((s) => s.updateData);
  const canExportImages = useBoard(state => groupImageMembers(state.nodes, state.edges, id).length > 0);
  const [toolsReady, setToolsReady] = useState(false);
  const gdata = useBoard((s) => s.nodes.find((n) => n.id === id)?.data as GroupData | undefined);
  const artboard = gdata?.artboard;
  const layerGroup = gdata?.layerGroup ?? false;
  const frameless = gdata?.frameless ?? false;
  const showOrder = gdata?.showOrder ?? false;
  const ordinary = !artboard && !layerGroup && !frameless && !gdata?.posterJob;
  const locked = !!gdata?.positionLocked;
  const hidden = !!gdata?.membersHidden;
  const folder = ordinary && gdata?.folderGroup;
  const [folderName, setFolderName] = useState<string | null>(null);
  const saveFolderName = () => {
    const title = folderName?.trim();
    if (title && title !== gdata?.title) updateData(id, { title }, { commit: true, historyStep: true, bumpRev: false });
    setFolderName(null);
  };
  const memberIds = members.map(n => n.id).join('|');
  const memberSizes = members.map(n => `${n.id}:${n.measured?.width ?? n.width ?? n.style?.width ?? 0}:${n.measured?.height ?? n.height ?? n.style?.height ?? 0}`).join('|');
  const membersMeasured = members.every(n => Number(n.measured?.width) > 0 && Number(n.measured?.height) > 0);
  const previousSizes = useRef<string | null>(null);
  const previousMembers = useRef<string | null>(null);
  const previousMeasured = useRef(false);
  const [layoutInitReady, setLayoutInitReady] = useState(false);
  // 普通组挂载时先等现有图片源解码，再留两帧给 Thumb 状态和 ResizeObserver 稳定。
  // 成员/模式/undo 不重置此挂载期状态；特殊组仍走原路径。
  useEffect(() => {
    if (!ordinary) return;
    let alive = true;
    let firstRaf: number | null = null;
    let secondRaf: number | null = null;
    setLayoutInitReady(false);
    previousSizes.current = null;
    previousMembers.current = null;
    previousMeasured.current = false;
    const snapshot = useBoard.getState();
    const sources = snapshot.nodes.filter(n => n.parentId === id)
      .map(n => nodeMainImage(n, snapshot.nodes, snapshot.edges))
      .filter((src): src is string => !!src);
    void Promise.allSettled(sources.map(src => imageDims(src))).then(() => {
      if (!alive) return;
      firstRaf = requestAnimationFrame(() => {
        secondRaf = requestAnimationFrame(() => {
          if (alive) setLayoutInitReady(true);
        });
      });
    });
    return () => {
      alive = false;
      if (firstRaf !== null) cancelAnimationFrame(firstRaf);
      if (secondRaf !== null) cancelAnimationFrame(secondRaf);
    };
  }, [id, ordinary]);
  // 初始化占位期不重排也不 fit；就绪首轮只记基线并 grow-only fit，之后真实尺寸变化才整理。
  useEffect(() => {
    if (locked || hidden || ordinary && !layoutInitReady) return;
    if (members.some(n => n.dragging)) return;
    const previous = previousSizes.current;
    const sameMembers = previousMembers.current === memberIds;
    const measurementBaselineReady = previousMeasured.current && membersMeasured;
    previousSizes.current = memberSizes;
    previousMembers.current = memberIds;
    previousMeasured.current = membersMeasured;
    if (measurementBaselineReady && sameMembers && previous !== null && previous !== memberSizes && ordinary && gdata?.layoutMode) relayout(id);
    else fit(id);
  }, [members, memberIds, memberSizes, membersMeasured, ordinary, layoutInitReady, gdata?.layoutMode, fit, relayout, id, locked, hidden]);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [stageOpen, setStageOpen] = useState(false);
  const canInlineStage = Boolean((layerGroup && !frameless) || gdata?.posterJob || artboard);

  const save = () => {
    const s = useBoard.getState();
    const group = s.nodes.find((n) => n.id === id);
    const members = s.nodes.filter((n) => n.parentId === id);
    if (!group || !members.length) {
      toast("组里还没有节点", "err");
      return;
    }
    const finalName = name.trim() || `组模板 · ${members.length} 节点`;
    useTemplates.getState().saveFrom(finalName, [group, ...members], s.edges);
    setNaming(false);
    setName("");
    toast(`已存为画布模板「${finalName}」：${spotlightKey.toUpperCase() || '快速添加菜单'} 或双击画布即可插入`, "ok");
  };

  return (
    <div className={`group-node ${selected ? "sel" : ""} ${frameless ? "frameless" : ""}`} onPointerEnter={() => setToolsReady(true)} onFocusCapture={() => setToolsReady(true)}>
      {artboard && <div className="artboard-paper" style={{height:720*artboard.heightMm/artboard.widthMm,background:artboard.background}}><div className="artboard-safe" style={{inset:720*artboard.safeMm/artboard.widthMm}} /></div>}
      <div className="gn-head" title={ordinary ? "拖动组头或空白移动整组；按住 Ctrl 拖动成员可单独移出" : undefined}>
        {folder ? <IcFolder size={15} /> : <IcGroup size={15} />}
        {folder && folderName !== null ? <input className="input sm nodrag gn-folder-name" autoFocus aria-label="文件夹组名称"
          value={folderName} maxLength={80} onChange={e => setFolderName(e.target.value)} onBlur={saveFolderName}
          onKeyDown={e => { if (e.key === "Enter") saveFolderName(); if (e.key === "Escape") setFolderName(null); }} /> :
          <span className="gn-title">{!artboard && !frameless && !layerGroup && typeof gdata?.title === "string" && gdata.title.trim() ? <><b title={gdata.title}>{gdata.title}</b><small>· {count} 个节点</small></> : artboard ? `画板 · ${artboard.widthMm}×${artboard.heightMm}mm` : frameless ? `${gdata?.stickerPack ? "表情包" : "分镜组"} · ${count} 格` : layerGroup ? `图层组 · ${count} 层` : `${folder ? "文件夹组" : "组"} · ${count} 个节点`}</span>}
        {ordinary && <span className="gn-hint" aria-hidden="true">Ctrl 拖出成员</span>}
        <div className="gn-actions mnode-toolbar nodrag nowheel" data-node-interactive>
        {folder && <button className="icon-btn nodrag" type="button" aria-label="重命名文件夹组" title="重命名文件夹组"
          onClick={() => setFolderName(gdata?.title ?? "文件夹组")}><IcEdit size={14} /></button>}
        {ordinary && <>
          <button className={`icon-btn nodrag${hidden ? " on" : ""}`} type="button" aria-pressed={hidden}
            title={hidden ? "显示组内节点" : "隐藏组内节点"} aria-label={hidden ? "显示组内节点" : "隐藏组内节点"}
            onClick={() => {
              updateData(id, { membersHidden: !hidden }, { commit: true, historyStep: true, bumpRev: false });
              if (!hidden) useBoard.getState().onNodesChange(members.filter(node => node.selected).map(node => ({ id: node.id, type: "select", selected: false })));
            }}>{hidden ? <IcEyeOff size={14} /> : <IcEye size={14} />}</button>
          <button className={`icon-btn nodrag${locked ? " on" : ""}`} type="button" aria-pressed={locked}
            title={locked ? "解锁组位置" : "锁定组位置"} aria-label={locked ? "解锁组位置" : "锁定组位置"}
            onClick={() => updateData(id, { positionLocked: !locked }, { commit: true, historyStep: true, bumpRev: false })}><IcLock size={14} /></button>
        </>}
        {ordinary && !locked && !hidden && <PopSelect
          triggerTitle="组内排布：只整理节点位置，不合并或缩放图片"
          aria-label="组内排布"
          triggerIcon
          value={gdata?.layoutMode === 'grid' ? `grid-${gdata.layoutColumns ?? 2}` : gdata?.layoutMode ?? 'auto'}
          options={[
            {value:'auto',label:'自动排布',icon:<IcGrid size={14}/>},
            {value:'row',label:'横向排列',icon:<IcGrid size={14}/>},
            {value:'column',label:'纵向排列',icon:<IcGrid size={14}/>},
            {value:'grid-2',label:'两列网格',icon:<IcGrid size={14}/>},
            {value:'grid-3',label:'三列网格',icon:<IcGrid size={14}/>},
          ]}
          onChange={value => value.startsWith('grid-') ? setLayout(id,'grid',value === 'grid-3' ? 3 : 2) : setLayout(id,value as GroupLayoutMode)}
          className="gn-pop nodrag"
        />}
        {frameless ? (
          <>
            <PopSelect
              triggerTitle="每行格数（按分镜顺序严格网格重排）"
              aria-label="每行格数"
              triggerIcon
              value={String(gdata?.storyCols ?? 3)}
              options={[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `每行 ${n} 格`, icon: <IcGrid size={14} /> }))}
              onChange={(v) => gdata?.stickerPack ? reflowStickerGroup(id, Number(v)) : reflowStoryboardGroup(id, Number(v))}
              className="gn-pop nodrag"
            />
            <button
              className="icon-btn nodrag"
              title="按分镜顺序把全部切片拼成一张长边 2K 的网格整图（生成新图片节点）"
              aria-label="拼接切片"
              onClick={() => void stitchStoryboardGroup(id)}
            >
              <IcImage size={16} />
            </button>
            <button
              className={`icon-btn nodrag ${showOrder ? "on" : ""}`}
              title={showOrder ? "隐藏分镜顺序角标" : "在切片上显示分镜顺序角标"}
              aria-label="序号"
              onClick={() => updateData(id, { showOrder: !showOrder })}
            >
              <IcTag size={15} />
            </button>
            <button
              className="icon-btn nodrag"
              title="转为普通组：恢复组框与瀑布流自动排布"
              aria-label="转普通组"
              onClick={() => storyboardToNormalGroup(id)}
            >
              <IcWand size={15} />
            </button>
          </>
        ) : null}
        {gdata?.posterJob&&<button className="nt-btn nodrag" onClick={()=>useUi.getState().setLayerEditorNodeId(id)}>编辑海报 · {gdata.posterJob.outputSize.width}×{gdata.posterJob.outputSize.height}</button>}
        {canInlineStage && (
          <button
            type="button"
            className={`gn-action nt-btn nodrag ${stageOpen ? "on" : ""}`}
            aria-pressed={stageOpen}
            aria-label="原位图层舞台"
            title="在当前画板组内直接展开非模态图层舞台（拖拽/缩放/翻转/调序/单层重绘/0积分合成）"
            onClick={() => setStageOpen((v) => !v)}
          >
            <IcLayers size={14} />
            <span>原位图层舞台</span>
          </button>
        )}
        {layerGroup && !frameless && !artboard && !gdata?.posterJob ? (
          <><PopSelect triggerTitle="合成与 PSD 输出倍率（受最长边 8192 与总像素 2400 万限制；细节取决于素材）" aria-label="合成与 PSD 输出倍率" triggerIcon value={String(gdata?.layerOutputScale ?? 1)} options={[1, 2, 4].map(v => ({ value: String(v), label: v === 1 ? "原尺寸" : `${v} 倍`, icon: <IcImage size={14} /> }))} onChange={v => updateData(id, { layerOutputScale: Number(v) as 1 | 2 | 4 })} className="gn-pop nodrag" />
          <button
            className="icon-btn nodrag"
            title="按元素原图位置与所选倍率合成海报；移动节点卡片不改变海报排版"
            aria-label="合成图层"
            onClick={() => void composeLayerGroup(id)}
          >
            <IcImage size={16} />
          </button></>
        ) : null}
        {ordinary && !locked && !hidden && <button className="gn-action nt-btn nodrag" title="让组框贴合当前内容，保留成员位置；可撤销" aria-label="适应内容" onClick={() => fit(id, {shrink:true,recordUndo:true})}>
          <IcFit size={14}/><span>适应内容</span>
        </button>}
        {canExportImages && (selected || toolsReady) && <Suspense fallback={<button className="gn-action nt-btn nodrag" disabled title="正在加载图片导出"><IcLoading size={14}/><span>导出图片包</span></button>}><GroupImageExportButton id={id} /></Suspense>}
        <span className="nt-sep" />
        {naming ? (
          <span className="gn-name nodrag">
            <input
              className="input nt-prompt"
              aria-label="模板名称"
              autoFocus
              placeholder="模板名称"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") save();
                if (e.key === "Escape") setNaming(false);
              }}
            />
            <button className="icon-btn" title="保存模板" aria-label="保存模板" onClick={save}>
              <IcCheck size={16} />
            </button>
          </span>
        ) : (
          <button
            className="gn-action nt-btn nodrag"
            title={`把整组（节点配置 + 内部连线）存为画布模板，之后 ${spotlightKey.toUpperCase() || '快速添加菜单'} / 双击画布可反复插入`}
            aria-label="把整组存为画布模板"
            onClick={() => setNaming(true)}
          >
            <IcLayers size={14} />
            <span>存为模板</span>
          </button>
        )}
        <button
          className="icon-btn danger nodrag"
          title={frameless ? "解组（切片保留在画布上）" : "解散组（成员保留在画布上）"}
          aria-label="解散组（成员保留在画布上）"
          onClick={() => removeNode(id)}
        >
          <IcTrash size={16} />
        </button>
        </div>
      </div>
      {canInlineStage && stageOpen && (
        <Suspense fallback={<div className="gn-hint nodrag" role="status">正在加载原位图层舞台…</div>}>
          <InlineLayerStage groupId={id} onClose={() => setStageOpen(false)} />
        </Suspense>
      )}
      <Handle type="source" position={Position.Right} id="out" data-lab="组出（成员按序聚合）" title="成员按位置顺序聚合输出（文本/图片/视频/音频按各自类型分流给下游）" className="port" />
    </div>
  );
});
