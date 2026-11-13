import { useState } from "react";
import type { ImageGenData, ModelCard } from "../core/types";
import { SVG_REFERENCE_ERROR } from "../core/gptImageOptions";
import { gptImage26Features } from "../core/modelMeta";
import { InfoTip } from "./InfoTip";
import { NumberInput } from "./NumberInput";
import { PopSelect } from "./PopSelect";
import { IcGif, IcImage, IcLayers, IcSparkles, IcText, IcVector } from "./icons";
import "./gptImage26Controls.css";

/** 新参数只写节点；不支持的型号保留原值，由执行层决定哪些字段可发送。 */
export function GptImage26Controls({ data, card, patch, hasReferenceImages = false }: {
  data: ImageGenData;
  hasReferenceImages?: boolean;
  card?: Pick<ModelCard, "protocol" | "model">;
  patch: (value: Partial<ImageGenData>) => void;
}) {
  const [customSvgModel, setCustomSvgModel] = useState(false);
  const svgModels = ["gpt-6.1-terra", "gpt-6.1-sol", "gpt-6-luna"];
  const svgModelChoice = customSvgModel || data.svgModel && !svgModels.includes(data.svgModel) ? "custom" : data.svgModel || "auto";
  const features = card ? gptImage26Features(card) : { gif: false, svg: false, complexity: false, reason: "请先选择型号" };
  const saved = data.outputFormat !== undefined || data.gifFrameCount !== undefined || data.gifFrameMs !== undefined || data.gifSize !== undefined || data.svgModel !== undefined || data.svgReasoning !== undefined || data.complexity !== undefined;
  if (!features.gif && !features.svg && !features.complexity) {
    return saved ? <div className="gp-hint gpt26-unavailable" role="status">当前型号不支持，已不发送。{features.reason}；已保存的设置会保留。</div> : null;
  }
  const output = data.outputFormat ?? "png";
  const frames = Math.max(2, Math.min(16, Math.round(data.gifFrameCount ?? 9)));
  const frameMs = Math.max(20, Math.min(2000, Math.round(data.gifFrameMs ?? 200)));
  return <div className="gpt26-controls">
    {features.gif || features.svg ? <div className="gpt26-field">
      <div className="gp-sec-title">输出</div>
      <PopSelect title="输出" aria-label="输出" triggerIcon value={output} options={[
        { value: "png", label: "静态图片", icon: <IcImage size={14} /> },
        ...(features.gif ? [{ value: "gif", label: "动图 GIF", icon: <IcGif size={14} /> }] : []),
        ...(features.svg ? [{ value: "svg", label: "矢量 SVG", icon: <IcVector size={14} /> }] : []),
      ]} onChange={value => patch({
        outputFormat: value as ImageGenData["outputFormat"],
        ...(value !== "png" ? { background: undefined } : {}),
        ...(value === "svg" ? { count: 1, parallel: 1 } : {}),
      })} />
      {output === "gif" && features.gif ? <>
        <div className="gpt26-frames">
          <label>帧数<NumberInput aria-label="帧数" className="input sm nodrag" min={2} max={16} step={1} value={frames}
            onChange={event => patch({ gifFrameCount: Math.max(2, Math.min(16, Math.round(event.currentTarget.valueAsNumber))) })} /></label>
          <label>单帧尺寸<PopSelect title="单帧尺寸" aria-label="单帧尺寸" triggerIcon value={data.gifSize ?? "auto"} options={[
            { value: "auto", label: "自动（推荐）", icon: <IcSparkles size={14} /> },
            { value: "inherit", label: "沿用上方尺寸", icon: <IcImage size={14} /> },
          ]} onChange={value => patch({ gifSize: value as ImageGenData["gifSize"] })} /></label>
          <label>每帧时长（毫秒）<NumberInput aria-label="每帧时长（毫秒）" className="input sm nodrag" min={20} max={2000} step={1} value={frameMs}
            onChange={event => patch({ gifFrameMs: Math.max(20, Math.min(2000, Math.round(event.currentTarget.valueAsNumber))) })} /></label>
        </div>
        <div className="gp-hint" role="status">总时长 {Number((frames * frameMs / 1000).toFixed(3))} 秒（{frames} 帧 × {frameMs} 毫秒）</div>
        <div className="gp-hint">帧会拼成一张总图，总图长边不超过 3840；帧数越多，可用单帧越小</div>
        <div className="gp-hint">需要账号开通 GIF 预览权限；不支持蒙版</div>
      </> : null}
      {output === "svg" && features.svg ? <>
        <div className="gpt26-svg-options">
          <div className="gpt26-field">
            <div className="gp-sec-title">SVG 生成模型</div>
            <PopSelect title="SVG 生成模型" aria-label="SVG 生成模型" triggerIcon value={svgModelChoice} options={[
              { value: "auto", label: "不指定", icon: <IcSparkles size={14} /> },
              ...svgModels.map(model => ({ value: model, label: model, icon: <IcText size={14} /> })),
              { value: "custom", label: "自定义…", icon: <IcText size={14} /> },
            ]} onChange={value => {
              setCustomSvgModel(value === "custom");
              if (value !== "custom") patch({ svgModel: value === "auto" ? undefined : value });
            }} />
            {svgModelChoice === "custom" ? <input className="input sm nodrag" aria-label="自定义 SVG 生成模型" placeholder="输入文本模型型号" value={data.svgModel ?? ""}
              onChange={event => patch({ svgModel: event.currentTarget.value || undefined })} /> : null}
          </div>
          <div className="gpt26-field">
            <div className="gp-sec-title">推理强度</div>
            <PopSelect title="推理强度" aria-label="推理强度" triggerIcon value={data.svgReasoning ?? "auto"} options={[
              { value: "auto", label: "自动", icon: <IcSparkles size={14} /> },
              { value: "low", label: "低", icon: <IcLayers size={14} /> },
              { value: "medium", label: "中", icon: <IcLayers size={14} /> },
              { value: "high", label: "高", icon: <IcLayers size={14} /> },
              ...(["none", "minimal", "xhigh", "max"] as const).filter(value => value === data.svgReasoning).map(value => ({
                value, label: ({ none: "无", minimal: "极低", xhigh: "极高", max: "最高" })[value], icon: <IcLayers size={14} />,
              })),
            ]} onChange={value => patch({ svgReasoning: value === "auto" ? undefined : value as ImageGenData["svgReasoning"] })} />
          </div>
        </div>
        <div className="gp-hint">部分账号必须指定；由该文本模型编写 SVG，按其用量另计费</div>
        <div className="gp-hint">SVG 每次只能生成 1 张，已限制为单路 · 1 张。</div>
        {hasReferenceImages ? <div className="gp-hint" role="status">{SVG_REFERENCE_ERROR}</div> : null}
      </> : null}
    </div> : null}
    {features.complexity ? <div className="gpt26-field">
      <div className="gp-sec-title">复杂度<InfoTip label="复杂度说明">越高越细致、越慢，不额外收费。</InfoTip></div>
      <PopSelect title="复杂度" aria-label="复杂度" triggerIcon value={data.complexity ?? "auto"} options={[
        { value: "auto", label: "自动", desc: "按模型默认（高）", icon: <IcSparkles size={14} /> },
        { value: "low", label: "低", icon: <IcLayers size={14} /> },
        { value: "medium", label: "中", icon: <IcLayers size={14} /> },
        { value: "high", label: "高", icon: <IcLayers size={14} /> },
      ]} onChange={value => patch({ complexity: value === "auto" ? undefined : value as ImageGenData["complexity"] })} />
    </div> : null}
  </div>;
}
