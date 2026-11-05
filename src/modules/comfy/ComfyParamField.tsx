import { useState, type ReactNode } from "react";
import type { ComfyExposedParam, ComfyParamKind } from "../../core/types";
import type { ComfyWidgetMeta } from "../../core/comfyWidgetMeta";
import { NumberInput } from "../../ui/NumberInput";
import { PopSelect } from "../../ui/PopSelect";
import { ModelFileSelect } from "../../ui/ModelFileSelect";
import { isModelFileOptions } from "../../ui/modelFileTree";
import { Thumb } from "../../ui/Thumb";
import { IcDice, IcFlow } from "../../ui/icons";
import { zhInput, zhOption } from "./wfGraph";
import "./comfy-param.css";

type ParamValue = string | number | boolean;

/** 默认参数名简化为字段名；人工改过的名称保留，来源和原始键收进悬停提示。 */
export function comfyParamLabel(p: ComfyExposedParam): string {
  const name = zhInput(p.input, p.displayName);
  const label = p.label?.trim();
  const parts = label?.split(" · ");
  const tail = parts?.[parts.length - 1]?.trim();
  if (!label || tail === p.input || tail === zhInput(p.input) || tail === p.displayName) return name;
  return label;
}

/** 模板默认值与画布实例共用控件，提交时保留枚举原值类型。 */
export function ComfyWidgetControl({
  value,
  onChange,
  meta = {},
  kind,
  input,
  label = zhInput(input, meta.displayName),
  placeholder,
  up,
}: {
  value: unknown;
  onChange: (value: ParamValue) => void;
  meta?: ComfyWidgetMeta;
  kind?: ComfyParamKind;
  input: string;
  label?: string;
  placeholder?: string;
  up?: boolean;
}) {
  const options = meta.options;
  if (options?.length && kind !== "image" && kind !== "seed") {
    if (isModelFileOptions(options)) return <div className="cf-widget-control">
      <ModelFileSelect value={String(value ?? '')} options={options} label={label} onChange={onChange} up={up} />
    </div>;
    // 使用序号作为下拉组件的字符串键，数字 1、字符串 "1"、布尔值不会互相混淆。
    let index = options.findIndex((option) => Object.is(option, value));
    if(index<0&&typeof value==='string'){
      const legacy=options.map((option,i)=>String(option)===value?i:-1).filter(i=>i>=0);
      if(legacy.length===1)index=legacy[0];
    }
    const items = options.map((option, i) => ({ value: String(i), label: zhOption(option), icon: <IcFlow size={14} /> }));
    if (index < 0 && value !== undefined && value !== null && value !== "") {
      items.unshift({ value: "current", label: `${zhOption(String(value))}（当前值）`, icon: <IcFlow size={14} /> });
    }
    return <div className="cf-widget-control">
      <PopSelect
        className="nodrag"
        title={label}
        triggerIcon
        value={index >= 0 ? String(index) : value == null || value === "" ? "" : "current"}
        placeholder="请选择…"
        options={items}
        onChange={(key) => { const option = options[Number(key)]; if (key !== "current" && option !== undefined) onChange(option); }}
        up={up}
      />
    </div>;
  }
  if (meta.widget === "combo" && !options?.length) {
    return <div className="cf-widget-control"><input className="input sm nodrag" aria-label={label} value={String(value ?? "")} readOnly title="连接 ComfyUI 后同步选项" /></div>;
  }

  if (kind === "toggle" || meta.widget === "toggle" || typeof value === "boolean") {
    const on = value === true || value === 1 || value === "true";
    return <div className="cf-widget-control cf-widget-toggle nodrag">
      <button type="button" role="switch" aria-label={label} aria-checked={on} className={`switch${on ? " on" : ""}`} onClick={() => onChange(!on)} />
      <span>{on ? "开启" : "关闭"}</span>
    </div>;
  }

  if (kind === "number" || kind === "seed" || meta.widget === "number" || meta.widget === "slider" || typeof value === "number") {
    const number = Number(value ?? 0);
    const min = meta.min;
    const max = meta.max;
    const step = meta.step && meta.step > 0 ? meta.step : undefined;
    // 输入中允许中间态；提交时才按节点定义校正范围和步长。
    const normalize = (v: number) => {
      let next = Math.max(min ?? -Infinity, Math.min(max ?? Infinity, v));
      if (step) {
        const base = min ?? 0;
        const digits = Math.min(12, Math.max(0, -Math.floor(Math.log10(step)) + 2));
        next = Number((base + Math.round((next - base) / step) * step).toFixed(digits));
        next = Math.max(min ?? -Infinity, Math.min(max ?? Infinity, next));
      }
      return next;
    };
    const slider = kind !== "seed" && meta.widget === "slider" && min !== undefined && max !== undefined && max > min;
    return <div className={`cf-widget-control cf-widget-numeric${slider ? " has-slider" : ""}`}>
      {slider ? <input style={{backgroundSize: `${Math.max(0, Math.min(100, (Number(Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : min) - Number(min)) / (Number(max) - Number(min) || 1) * 100))}% var(--sp-1), 100% var(--sp-1)`}}
        type="range"
        className="cf-widget-slider nodrag nowheel"
        aria-label={`${label}滑块`}
        min={min}
        max={max}
        step={step ?? "any"}
        value={Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : min}
        onChange={(e) => onChange(normalize(Number(e.target.value)))}
      /> : null}
      <NumberInput
        className="input sm nodrag"
        aria-label={label}
        value={Number.isFinite(number) ? number : 0}
        min={min}
        max={max}
        step={step ?? "any"}
        title={[meta.tooltip, min !== undefined || max !== undefined ? `范围：${min ?? "不限"} ～ ${max ?? "不限"}` : "", step ? `步长：${step}` : ""].filter(Boolean).join("\n")}
        onChange={(e) => onChange(Number(e.target.value))}
        onBlur={(e) => { const next = normalize(Number(e.target.value)); if (Number.isFinite(next) && next !== number) onChange(next); }}
      />
      {kind === "seed" ? <button type="button" className="icon-btn nodrag" title="随机种子" aria-label="随机种子" onClick={() => {
        const lower = Math.max(0, min ?? 0);
        const upper = Math.max(lower, Math.min(max ?? 2 ** 32 - 1, 2 ** 32 - 1));
        const stride = step ?? 1;
        const count = Math.floor((upper - lower) / stride) + 1;
        onChange(normalize(lower + Math.floor(Math.random() * count) * stride));
      }}><IcDice size={17} /></button> : null}
    </div>;
  }

  const text = String(value ?? "");
  const multiline = kind !== "image" && (meta.multiline ?? (text.includes("\n") || /(^|_)(prompt|text|positive|negative)($|_)/i.test(input)));
  return <div className={`cf-widget-control${/(^|_)(prompt|text|positive|negative)($|_)/i.test(input) ? " cf-widget-prompt" : ""}`}>
    {multiline ? <textarea className="textarea nodrag nowheel" aria-label={label} rows={6} value={text} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      : <input className="input sm nodrag" aria-label={label} value={text} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />}
  </div>;
}

/** 画布参数卡：控件与模板编辑器同源，中文标题在控件上方。 */
export function ParamField({ p, value, onChange, comboOffline, upstreamNote, sourceControl }: {
  p: ComfyExposedParam;
  value: ParamValue | undefined;
  onChange: (value: ParamValue) => void;
  comboOffline?: boolean;
  /** 本轮该字段实际会被上游内容替换（文本映射/自动合并/图片分配）时的状态说明；err = 映射失效等错误。
   *  preview = 本轮实际提交的文本（只读展示，避免把旧手填文本误认为提交内容）；
   *  previewImage = 本轮实际提交的上游图。二者皆无 = 中性提示（如本地值优先），卡片不标替代。 */
  upstreamNote?: { text: string; err?: boolean; preview?: string; previewImage?: string };
  /** 文本字段旁的上游来源选择，由画布面板提供，复用现有 textInputMap。 */
  sourceControl?: ReactNode;
}) {
  const label = comfyParamLabel(p);
  const current = value === undefined ? p.value : value;
  const long = p.kind === "text" && !p.options?.length && (p.multiline ?? /(^|_)(prompt|text|positive|negative)($|_)/i.test(p.input));
  const unavailable = comboOffline && p.widget === "combo" && !p.options?.length;
  // 只有「本轮实际提交来自上游」才标虚线弱化；本地值优先的中性提示保持普通卡片与正常可编辑输入
  const replaced = !!upstreamNote && !upstreamNote.err && (upstreamNote.preview !== undefined || upstreamNote.previewImage !== undefined);
  const [draftOpen, setDraftOpen] = useState(false);
  const control = (
    <ComfyWidgetControl
      input={p.input}
      label={label}
      kind={p.kind}
      meta={p}
      value={current}
      onChange={onChange}
      placeholder={p.kind === "image" ? "留空使用上游图片" : long ? "留空使用上游提示词" : undefined}
      up
    />
  );
  // 可展开编辑区的来源标注：本地覆盖值 > 模板原值 > 留空——模板旧值不能误称「留空草稿」
  const localOverride = value !== undefined && value !== "";
  const hasTemplateValue = p.value !== undefined && p.value !== "";
  const draftKind = p.kind === "image" ? "本地值" : "本地草稿";
  const draftLabel = localOverride ? `${draftKind}（暂不生效）` : hasTemplateValue ? `模板原值（暂不生效）` : `${draftKind}（留空，可填写）`;
  const draftHint = p.kind === "image"
    ? "填入本地图片后本字段立即优先使用本地值（退出上游获取）；改动照常保存。"
    : "本地草稿暂不生效——取消「文本映射」（或让字段脱离自动合并规则）后恢复使用；草稿照常保存。";
  return <div className={`cf-param-field${long ? " cf-param-long" : ""}${replaced ? " cf-param-replaced" : ""}`} data-param-key={p.key}>
    <label title={[p.label, `输入键：${p.input}`, p.tooltip].filter(Boolean).join("\n")}>{label}</label>
    {sourceControl ? <div className="cf-param-source"><span>文本从哪里来</span>{sourceControl}</div> : null}
    {replaced ? (
      <>
        {/* 主区域只展示本轮实际提交：文本为只读实时摘要，图片为实际上游图——旧手填/模板旧值一律收进可展开编辑区 */}
        {upstreamNote?.preview !== undefined ? (
          <div className="cf-param-preview" role="note" aria-label={`${label}本轮实际提交内容`} title={upstreamNote.preview || "（本轮提交为空）"}>
            {upstreamNote.preview || "（本轮提交为空）"}
          </div>
        ) : null}
        {upstreamNote?.previewImage ? (
          <Thumb src={upstreamNote.previewImage} alt="本轮实际提交的上游图" className="cf-param-preview-img" title="本轮实际提交的上游图" />
        ) : null}
        <button type="button" className={`cf-param-draft-toggle${draftOpen ? " on" : ""}`} onClick={() => setDraftOpen((v) => !v)}>
          {draftOpen ? `收起${draftKind}` : draftLabel}
        </button>
        {draftOpen ? (
          <div className="cf-param-draft">
            {control}
            <span className="gp-hint">{draftHint}</span>
          </div>
        ) : null}
      </>
    ) : control}
    {upstreamNote ? <div className={`cf-param-upstream${upstreamNote.err ? " err" : ""}`} title={upstreamNote.text}>{upstreamNote.text}</div> : null}
    {unavailable ? <span className="gp-hint">连接 ComfyUI 后同步选项</span> : null}
  </div>;
}
