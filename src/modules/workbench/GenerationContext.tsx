import { useEffect, useRef, useState } from "react";
import { CREATIVE_CATEGORIES, CREATIVE_PRESETS, STARTER_PROMPTS, type CreativeCategory, type CreativeContextData, type CreativePreset } from "../../core/workbenchCreative";
import { defaultData, outPortType, useBoard } from "../../core/stores/boardStore";
import { useBoardContentNodes } from "../../core/stores/boardSelectors";
import { emptyBrand, useDesign } from "../../core/stores/designStore";
import { useAssets } from "../../core/stores/assetStore";
import { pushError } from "../../core/stores/uiStore";
import { estimateNodeSize, findNodePlacement, nodePlacementRects } from "../../core/nodePlacement";
import { nodePreviewMedia } from "../../core/nodePreview";
import { assetUrl } from "../../core/services/assetFiles";
import { errMsg, uid } from "../../core/utils";
import { IcClose, IcFilmFrame, IcImage, IcPlus, IcText } from "../../ui/icons";
import { Thumb } from "../../ui/Thumb";
import "./generationContext.css";

type Picker = CreativeCategory | "画布参考" | "预设提示词";

function PresetVisual({ preset }: { preset: CreativePreset }) {
  const asset = useAssets(s => preset.previewAssetId ? s.items.find(item => item.id === preset.previewAssetId) : undefined);
  return <div className={`gc-visual gc-${preset.diagram ?? "custom"}`} aria-hidden="true">
    {asset ? <Thumb src={assetUrl(asset.thumb || asset.path)} alt="" /> : <div className="gc-diagram"><i /><b /></div>}
    {preset.colors?.length ? <div className="gc-swatches">{preset.colors.map(color => <i key={color} style={{ backgroundColor: color }} />)}</div> : null}
  </div>;
}

export default function GenerationContext({ nodeId, video, context, disabled }: { nodeId: string; video: boolean; context?: CreativeContextData; disabled: boolean }) {
  const boardId = useBoard(s => s.activeId);
  const nodes = useBoardContentNodes(useBoard);
  const custom = useDesign(s => s.brands[boardId]?.creativePresets);
  const [picker, setPicker] = useState<Picker>();
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const presets = [...CREATIVE_PRESETS, ...(custom ?? [])];
  const selected = context?.presets ?? [];
  const categories = video ? CREATIVE_CATEGORIES : CREATIVE_CATEGORIES.slice(0, 3);

  useEffect(() => {
    if (picker && !dialog.current?.open) dialog.current?.showModal();
  }, [picker]);

  function open(value: Picker) { setQuery(""); setCreating(false); setPicker(value); }
  function close() { dialog.current?.close(); setPicker(undefined); }
  function apply(value: CreativeContextData) {
    const state = useBoard.getState();
    if (state.activeId !== boardId || disabled || !state.nodes.some(node => node.id === nodeId && node.data.status !== "running")) return;
    state.updateData(nodeId, { creativeContext: value }, { commit: true, historyStep: true });
  }
  function attachPrompt(text: string, name: string) {
    const state = useBoard.getState();
    if (state.activeId !== boardId || disabled) return;
    const target = nodePlacementRects(state.nodes).find(node => node.id === nodeId);
    if (!target) return;
    const size = estimateNodeSize({ type: "prompt" });
    const position = findNodePlacement({ nodes: state.nodes, anchor: { x: target.x - size.width - 52, y: target.y }, size, direction: "down" });
    const id = uid();
    state.insertFragment([{ id, type: "prompt", position, data: { ...defaultData("prompt"), name, text } }],
      [{ id: uid(), source: id, target: nodeId, sourceHandle: "out", targetHandle: "in" }], { expectedBoardId: boardId, preserveSelection: true });
    close();
  }

  async function savePreset(form: HTMLFormElement) {
    if (picker !== "风格" && picker !== "配色") return;
    const data = new FormData(form);
    const name = String(data.get("name") ?? "").trim();
    const description = String(data.get("instruction") ?? "").trim();
    const colors = [...new Set(String(data.get("colors") ?? "").match(/#[a-f\d]{6}\b/gi) ?? [])].slice(0, 6);
    const instruction = [description, colors.length ? `参考配色 ${colors.join("、")}` : ""].filter(Boolean).join("。 ");
    if (!name || !instruction) { pushError("保存视觉预设", "请输入名称和使用说明，或填写配色值"); return; }
    const file = data.get("illustration");
    setSaving(true);
    try {
      const image = file instanceof File && file.size > 0 ? await useAssets.getState().importFileGetItem(file) : undefined;
      if (file instanceof File && file.size > 0 && !image) throw Error("示意图未能入库");
      if (useBoard.getState().activeId !== boardId) return;
      const kit = useDesign.getState().brands[boardId] ?? emptyBrand();
      const record: CreativePreset = { id: uid(), category: picker, name, instruction, colors, previewAssetId: image?.id };
      await useDesign.getState().save(boardId, { ...kit, creativePresets: [...(kit.creativePresets ?? []), record] });
      setCreating(false);
      setQuery("");
    } catch (error) { pushError("保存视觉预设", errMsg(error)); }
    finally { setSaving(false); }
  }

  const matches = (text: string) => text.toLowerCase().includes(query.trim().toLowerCase());
  return <div className="gc-context" aria-label="生成创作上下文">
    <div className="gc-tools">
      {categories.map(category => {
        const current = selected.find(item => item.category === category);
        return <button type="button" className="btn sm" key={category} aria-label={category} aria-pressed={!!current} disabled={disabled} onClick={() => open(category)}>
          <span>{category}</span>{current && <b title={current.name}>{current.name}</b>}
        </button>;
      })}
      <button type="button" className="btn sm" disabled={disabled} onClick={() => open("画布参考")}><IcImage size={14} />画布参考</button>
      <button type="button" className="btn sm" disabled={disabled} onClick={() => open("预设提示词")}><IcText size={14} />预设提示词</button>
      <button type="button" className="btn sm" disabled={disabled} aria-pressed={!!context?.filmGuide} onClick={() => apply({ ...context, filmGuide: !context?.filmGuide })}><IcFilmFrame size={14} />影视指导</button>
    </div>
    <dialog ref={dialog} className="gc-picker" aria-label={picker} onClose={() => setPicker(undefined)} onKeyDown={event => event.stopPropagation()}>
      <header><h2>{picker}</h2><button type="button" className="icon-btn" aria-label="关闭选择" onClick={close}><IcClose size={17} /></button></header>
      <div className="gc-picker-tools">
        <input className="input sm" aria-label="搜索预设" placeholder="搜索" value={query} onChange={event => setQuery(event.target.value)} />
        {(picker === "风格" || picker === "配色") && <button className="btn sm" type="button" onClick={() => setCreating(!creating)}><IcPlus size={14} />新建{picker}</button>}
        {selected.some(item => item.category === picker) && <button className="btn sm" type="button" onClick={() => { apply({ ...context, presets: selected.filter(item => item.category !== picker) }); close(); }}>移除当前预设</button>}
      </div>
      {creating && <form className="gc-custom" onSubmit={event => { event.preventDefault(); void savePreset(event.currentTarget); }}>
        <label>名称<input className="input sm" name="name" maxLength={36} required /></label>
        <label>使用说明<textarea className="input sm" name="instruction" maxLength={400} rows={2} /></label>
        {picker === "配色" && <label>色值<input className="input sm" name="colors" placeholder="#267073 #ECF0DE" maxLength={80} /></label>}
        <label>示意图<input name="illustration" type="file" accept="image/*" /></label>
        <button className="btn sm primary" type="submit" disabled={saving}>保存到本项目</button>
      </form>}
      {picker === "预设提示词" ? <div className="gc-prompt-list">{STARTER_PROMPTS.filter(item => matches(item.name)).map(item =>
        <button key={item.name} className="gc-card" onClick={() => attachPrompt(item.text, item.name)}><strong>{item.name}</strong><small>{item.text}</small></button>)}</div>
        : picker === "画布参考" ? <div className="gc-grid">{nodes.flatMap(node => {
          const preview = nodePreviewMedia(node);
          const name = String(node.data.name ?? "画布图像");
          if (node.id === nodeId || node.data.ignored || preview?.kind !== "image" || node.type === undefined || outPortType(node.type, node.data) !== "image" || !matches(name)) return [];
          return [<button key={node.id} className="gc-card" onClick={() => { useBoard.getState().connectNodes(node.id, nodeId, "in", "out"); close(); }}>
            <Thumb src={preview.src} alt="" /><strong>{name}</strong></button>];
        })}</div>
          : <div className="gc-grid">{presets.filter(item => item.category === picker && matches(item.name)).map(preset => <button key={preset.id} className="gc-card" onClick={() => {
            apply({ ...context, presets: [...selected.filter(item => item.category !== picker), preset] }); close();
          }}><PresetVisual preset={preset} /><strong>{preset.name}</strong><small>{preset.instruction}</small></button>)}</div>}
    </dialog>
  </div>;
}
