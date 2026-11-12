import type { ImageGenData, ModelCard } from "../core/types";
import { gptImage26Features } from "../core/modelMeta";
import { InfoTip } from "./InfoTip";
import { NumberInput } from "./NumberInput";
import { PopSelect } from "./PopSelect";
import { IcGif, IcImage, IcLayers, IcSparkles, IcVector } from "./icons";
import "./gptImage26Controls.css";

/** 新参数只写节点；不支持的型号保留原值，由执行层决定哪些字段可发送。 */
export function GptImage26Controls({ data, card, patch }: {
  data: ImageGenData;
  card?: Pick<ModelCard, "protocol" | "model">;
  patch: (value: Partial<ImageGenData>) => void;
}) {
  const features = card ? gptImage26Features(card) : { gif: false, svg: false, complexity: false, reason: "请先选择型号" };
  const saved = data.outputFormat !== undefined || data.gifFrameCount !== undefined || data.gifFrameMs !== undefined || data.complexity !== undefined;
  if (!features.gif && !features.svg && !features.complexity) {
    return saved ? <div className="gp-hint gpt26-unavailable" role="status">当前型号不支持，已不发送。{features.reason}；已保存的设置会保留。</div> : null;
  }
  const output = data.outputFormat ?? "png";
  const frames = Math.max(2, Math.min(16, Math.round(data.gifFrameCount ?? 9)));
  const frameMs = Math.max(20, Math.round(data.gifFrameMs ?? 200));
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
          <label>每帧时长（毫秒）<NumberInput aria-label="每帧时长（毫秒）" className="input sm nodrag" min={20} step={1} value={frameMs}
            onChange={event => patch({ gifFrameMs: Math.max(20, Math.round(event.currentTarget.valueAsNumber)) })} /></label>
        </div>
        <div className="gp-hint" role="status">总时长 {Number((frames * frameMs / 1000).toFixed(3))} 秒（{frames} 帧 × {frameMs} 毫秒）</div>
        <div className="gp-hint">需要账号开通 GIF 预览权限；不支持蒙版</div>
      </> : null}
      {output === "svg" && features.svg ? <div className="gp-hint">SVG 每次只能生成 1 张，已限制为单路 · 1 张。</div> : null}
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
