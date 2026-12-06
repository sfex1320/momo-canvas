import { useState } from "react";
import { PopSelect } from "../../ui/PopSelect";
import { chatCaps } from "../../core/modelMeta";
import { isMockCard } from "../../core/mockProviderPolicy";
import { budgetGate } from "../../core/capability/budget";
import { describeModelSelection, modelKey, providersOfRole, resolveModelCard, useSettings } from "../../core/stores/settingsStore";
import { estimateLlmSvgCost } from "../../core/vectorRebuild/draft";
import type { LlmSvgConfig, LlmSvgRoundReport } from "../../core/types";

function availableModels() {
  return providersOfRole("chat").flatMap(provider => (provider.models.chat?.models ?? []).flatMap(model => {
    const key = modelKey(provider.id, model);
    const selection = describeModelSelection("chat", key);
    if (selection.source !== "node" || selection.key !== key) return [];
    try {
      const card = resolveModelCard("chat", key);
      return chatCaps(card).vision ? [{ key, card, label: `${selection.providerName} · ${selection.modelLabel}` }] : [];
    } catch { return []; }
  }));
}

function selectedModel(models: ReturnType<typeof availableModels>, key?: string) {
  const selection = key ? undefined : describeModelSelection("chat");
  return models.find(model => model.key === (key ?? (selection?.source === "default" ? selection.key : undefined)));
}

export function confirmLlmSvg(config: LlmSvgConfig) {
  const model = selectedModel(availableModels(), config.modelId);
  if (!model) throw Error("请选择支持识图的对话模型；未发送请求。");
  const cost = estimateLlmSvgCost(model.card, config.maxRounds);
  if (cost <= 0) return true;
  const gate = budgetGate(cost, "AI 语义精绘");
  if (gate.block) throw Error(gate.block);
  return !!gate.confirm || window.confirm(`将调用 ${model.label} 执行 ${config.maxRounds} 轮语义精绘，预计约 ¥${cost.toFixed(2)}。校验失败可能额外修复一次，确认继续？`);
}

const suggestions = ["去掉画面水印", "补全被遮挡/残缺部分", "拉正对称与几何边缘"];

export default function VectorLlmSvgControls({ config, onChange, longestSide, rounds, disabled, busy, progress, onCancel, onRefine }: {
  config: LlmSvgConfig;
  onChange: (changes: Partial<LlmSvgConfig>) => void;
  longestSide?: number;
  rounds?: LlmSvgRoundReport[];
  disabled: boolean;
  busy?: boolean;
  progress?: string;
  onCancel?: () => void;
  onRefine?: (instruction?: string) => void;
}) {
  useSettings(state => state.settings.models);
  const models = availableModels();
  const selected = selectedModel(models, config.modelId);
  const [instruction, setInstruction] = useState("");
  const [brief, setBrief] = useState(config.brief ?? "");
  const changeBrief = (value: string) => {
    setBrief(value);
    onChange({ brief: value.replace(/\r?\n/g, " ") });
  };
  const count = onRefine ? 1 : config.maxRounds;
  const cost = selected ? estimateLlmSvgCost(selected.card, count) : 0;
  const unavailable = disabled || busy;
  return <section className="vr-llm" data-vr-llm-controls>
    <label>视觉对话模型<PopSelect
      value={selected?.key ?? ""}
      options={models.map(model => ({ value: model.key, label: model.label }))}
      placeholder="请选择视觉对话模型"
      disabled={unavailable || !models.length}
      onChange={value => onChange({ modelId: value })}
    /></label>
    {selected ? <span className="vr-hint">{selected.card.protocol === "codex" ? "会员额度" : isMockCard(selected.card) ? "测试模型" : `预计约 ¥${cost.toFixed(2)} · ${count} 轮`}</span>
      : <p className="vr-hint">{models.length ? "请选择支持识图的对话模型。" : "没有可用的视觉对话模型。请在「设置 → 模型配置」中添加支持识图的对话模型。"}</p>}
    <button type="button" className="btn sm" role="switch" aria-checked={config.thinking} disabled={unavailable} onClick={() => onChange({ thinking: !config.thinking })}>深度思考：{config.thinking ? "已开启" : "已关闭"}</button>
    <span className="vr-hint">开启思考几何与补全还原度更高；关闭可加快生成速度</span>
    {onRefine ? <>
      <strong>对话式微调</strong>
      {rounds?.length ? <ul className="vr-llm-rounds" aria-label="精绘轮次摘要">{rounds.map(round => <li key={round.round} data-vr-llm-round>
        第 {round.round} 轮 · 边缘对齐度 {(round.edgeIou * 100).toFixed(1)}% · 色差 RMSE {round.rmse.toFixed(2)} · {round.elementCount} 个图元 · {(round.elapsedMs / 1000).toFixed(1)} 秒 {round.selected && <span className="vr-badge">已采用</span>}
      </li>)}</ul> : null}
      <label>增量修改要求<textarea maxLength={600} value={instruction} disabled={unavailable} onChange={event => setInstruction(event.target.value)} placeholder="例如：把帆船左帆拉宽一点，底部波浪改成金色渐变" /></label>
      <div className="vr-llm-row"><button type="button" className="btn sm primary" disabled={unavailable || !selected || !instruction.trim()} onClick={() => onRefine(instruction.trim())}>按要求修改当前稿</button>
        <button type="button" className="btn sm" disabled={unavailable || !selected} onClick={() => onRefine()}>对照原图再精修 1 轮</button></div>
      {busy && <div className="vr-llm-row" role="status"><span>{progress || "正在准备语义精绘…"}</span><button type="button" className="btn sm" onClick={onCancel}>取消精修</button></div>}
    </> : <>
      <div className="vr-seg vr-llm-row" role="group" aria-label="精修轮次">{([1, 2, 3] as const).map((round, index) => <button key={round} type="button" disabled={unavailable} aria-pressed={config.maxRounds === round} className={config.maxRounds === round ? "on" : ""} onClick={() => onChange({ maxRounds: round })}>{round} 轮（{["快速", "推荐", "精细"][index]}）</button>)}</div>
      <div className="vr-llm-row">{([
        ["gridGuide", "坐标网格标尺", "帮助模型 1:1 对齐元素坐标"],
        ["paletteGuide", "精确主色板", "锁定原图主色调 HEX"],
        ["preserveTextAsPaths", "由大模型直接绘制文字路径", "关闭时可在文字处理中选择转曲或活字"],
      ] as const).map(([key, label, title]) => <label key={key} title={title}><input type="checkbox" checked={config[key]} disabled={unavailable} onChange={event => onChange({ [key]: event.target.checked })} />{label}</label>)}</div>
      <label>补全 / 去水印 / 构图要求<textarea maxLength={600} disabled={unavailable} value={brief} onChange={event => changeBrief(event.target.value)} /></label>
      <div className="vr-llm-row">{suggestions.map(text => <button key={text} className="btn sm vr-llm-chip" type="button" disabled={unavailable || brief.includes(text) || brief.trimEnd().length + text.length + (brief.trimEnd() ? 1 : 0) > 600} onClick={() => changeBrief(brief.trimEnd() ? `${brief.trimEnd()}；${text}` : text)}>{text}</button>)}</div>
      {(longestSide ?? 0) > 2048 && <p className="vr-hint vr-llm-note">大图建议先用拆件拆成单件再语义精绘，或先用精绘矢量出底稿再框选局部补画</p>}
    </>}
  </section>;
}
