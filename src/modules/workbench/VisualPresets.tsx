import { useReactFlow } from "@xyflow/react";
import { useState } from "react";
import { STYLE_PRESETS } from "../../core/stylePresets";
import { emptyBrand, useDesign } from "../../core/stores/designStore";
import { useAssets } from "../../core/stores/assetStore";
import { pushError, toast } from "../../core/stores/uiStore";
import { defaultData, useBoard } from "../../core/stores/boardStore";
import { estimateNodeSize, findNodePlacement, nodePlacementRects, visibleCanvasCenter } from "../../core/nodePlacement";
import { errMsg, uid } from "../../core/utils";
import { IcPlus } from "../../ui/icons";

const formats = [
  { group: "海报", label: "瑞士网格", type: "grid", detail: "模块网格 · 标题留在边距内" },
  { group: "海报", label: "极简留白", type: "space", detail: "单一焦点 · 保留空白" },
  { group: "海报", label: "对角动势", type: "diagonal", detail: "斜向排布 · 引导视线" },
  { group: "艺术风格", label: "扁平插画", type: "flat", detail: "平面形状 · 清楚的轮廓" },
  { group: "色彩", label: "黑白灰", type: "mono", detail: "主色石墨 · 辅色中灰 · 背景纸白", colors: ["#303035", "#83838b", "#e9e9ed"] },
  { group: "镜头", label: "三分构图", type: "thirds", detail: "三分参考线 · 主体靠交点" },
  { group: "光影", label: "柔光棚拍", type: "soft", detail: "柔和的亮部与阴影过渡" },
  { group: "镜头", label: "近景", type: "close", detail: "胸部以上构图 · 让表情成为焦点" },
] as const;

function ProjectBrand({ boardId }: { boardId: string }) {
  const current = useDesign(s => s.brands[boardId]);
  const images = useAssets(s => s.items);
  const [kit, setKit] = useState(() => current ?? emptyBrand());
  const [saving, setSaving] = useState(false);
  const options = images.filter(item => item.boardId === boardId && (item.kind === "image" || item.kind === "vector"));
  return <details className="wb-brand">
    <summary>项目品牌规范{current?.enabled ? " · 已启用" : ""}</summary>
    <form onSubmit={event => {
      event.preventDefault();
      if (saving) return;
      setSaving(true);
      void useDesign.getState().save(boardId, { ...kit, name: kit.name.trim(), colors: kit.colors.map(color => color.trim()).filter(Boolean) })
        .then(() => toast("已保存此项目的品牌规范", "ok"), error => pushError("品牌规范保存", errMsg(error)))
        .finally(() => setSaving(false));
    }}>
      <label>品牌名称<input className="input sm" value={kit.name} onChange={event => setKit({ ...kit, name: event.target.value })} /></label>
      <label>品牌色与角色<textarea className="input sm" rows={3} value={kit.colors.join("\n")} placeholder={"主色 #267073\n辅色 #B74836\n背景 #F1E5CA"} onChange={event => setKit({ ...kit, colors: event.target.value.split(/\r?\n/) })} /></label>
      <label>字体<input className="input sm" value={kit.fonts} onChange={event => setKit({ ...kit, fonts: event.target.value })} /></label>
      <label>使用规则<textarea className="input sm" rows={2} value={kit.rules} placeholder="标题和标志至少留出一格安全边距" onChange={event => setKit({ ...kit, rules: event.target.value })} /></label>
      {options.length > 0 && <label>项目标志<select className="input sm" value={kit.logoAssetIds[0] ?? ""} onChange={event => {
        const id = event.target.value;
        setKit({ ...kit, logoAssetIds: id ? [id, ...kit.logoAssetIds.filter(old => old !== id)] : [] });
      }}><option value="">暂不指定</option>{options.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
      <label className="wb-brand-toggle"><input type="checkbox" checked={kit.enabled} onChange={event => setKit({ ...kit, enabled: event.target.checked })} />应用于本项目后续新图</label>
      <button className="btn sm primary" type="submit" disabled={saving}>保存品牌规范</button>
    </form>
  </details>;
}

export function VisualPresets({ boardBounds }: { boardBounds: () => DOMRect | undefined }) {
  const { screenToFlowPosition } = useReactFlow();
  const boardId = useBoard(s => s.activeId);
  const [preview, setPreview] = useState<string>();

  function apply(format: typeof formats[number]) {
    const preset = STYLE_PRESETS[format.group].find(entry => entry.label === format.label);
    if (!preset) return;
    const board = useBoard.getState();
    const selected = board.nodes.filter(node => node.selected);
    const target = selected.length === 1 && selected[0].type === "imageGen" && selected[0].data.status !== "running" ? selected[0] : undefined;
    const rect = target ? nodePlacementRects(board.nodes).find(node => node.id === target.id) : undefined;
    const size = estimateNodeSize({ type: "stylePreset" });
    const center = screenToFlowPosition(visibleCanvasCenter({ width: innerWidth, height: innerHeight, bounds: boardBounds() }));
    const anchor = rect ? { x: rect.x - size.width - 48, y: rect.y } : { x: center.x - size.width / 2, y: center.y - size.height / 2 };
    const position = findNodePlacement({ nodes: board.nodes, anchor, size, direction: "down" });
    const id = uid();
    const edges = target ? [{ id: uid(), source: id, target: target.id, sourceHandle: "out", targetHandle: "in" }] : [];
    board.insertFragment(
      [{ id, type: "stylePreset", position, data: { ...defaultData("stylePreset"), name: format.label, category: format.group, selected: [preset.value], workbenchPresetVersion: 1 } }],
      edges,
      { expectedBoardId: board.activeId, preserveSelection: true },
    );
  }

  return <div className="wb-presets">
    <ProjectBrand key={boardId} boardId={boardId} />
    <p className="wb-empty">选中图片生成节点后应用预设，可直接接入生成。</p>
    {formats.map(format => <div className="wb-preset-item" key={format.label}>
      <button className="wb-preset" aria-label={format.label} title={format.detail} onClick={() => apply(format)}>
      <span className={`wb-preset-preview wb-preset-${format.type}`} aria-hidden="true">
        {"colors" in format ? format.colors.map(color => <i key={color} style={{ backgroundColor: color }} />) : <><b>Aa</b><i /></>}
      </span>
      <span><span>{format.label}<small>{format.detail}</small></span><IcPlus size={14} /></span>
      </button>
      <button className="btn sm wb-preset-detail" aria-label={`预览 ${format.label}`} aria-expanded={preview === format.label} onClick={() => setPreview(preview === format.label ? undefined : format.label)}>预览</button>
      {preview === format.label && <p className="wb-preset-copy">{STYLE_PRESETS[format.group].find(item => item.label === format.label)?.value}</p>}
    </div>)}
  </div>;
}
