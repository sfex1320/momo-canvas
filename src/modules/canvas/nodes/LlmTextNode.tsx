import { memo, useMemo } from "react";
import type { NodeProps } from "@xyflow/react";
import { NodeShell, PortIn, PortOut } from "../NodeShell";
import { IcEdit, IcFilter, IcGlobe, IcLoading, IcMin, IcPlus, IcScan, IcSparkles, IcText, IcWand } from "../../../ui/icons";
import { ModelPicker } from "../../../ui/ModelPicker";
import { OptGrid } from "../../../ui/kit";
import { useBoard } from "../../../core/stores/boardStore";
import { isCaptionOp, runFlow } from "../../../core/runner";
import type { LlmTextData } from "../../../core/types";
import { agentTextDisplayText } from "../../../core/canvasTask/textDisplay";

const OPS = [
  { value: "capPrompt", label: "反推提示词", icon: <IcText size={16} /> },
  { value: "capDetail", label: "详细描述", icon: <IcScan size={16} /> },
  { value: "capTags", label: "英文标签", icon: <IcFilter size={16} /> },
  { value: "optimize", label: "扩写优化", icon: <IcSparkles size={16} /> },
  { value: "zh2en", label: "译成英文", icon: <IcGlobe size={16} /> },
  { value: "expand", label: "扩写丰富", icon: <IcPlus size={16} /> },
  { value: "shorten", label: "精简压缩", icon: <IcMin size={16} /> },
  { value: "custom", label: "自定义", icon: <IcEdit size={16} /> },
];

export const LlmTextNode = memo(function LlmTextNode({ id, data, selected }: NodeProps) {
  const d = data as LlmTextData;
  const upd = useBoard((s) => s.updateData);
  // Agent 落图节点编号为「agent_任务编号_子任务」；不读取运行时状态，避免把自主运行器打进画布主包。
  const agentOwned = /^agent_[A-Za-z0-9_-]+_[^\s]+$/u.test(id);
  const running = d.status === "running";
  const caption = isCaptionOp(d.op);
  const displayResult = useMemo(() => agentTextDisplayText(d.result), [d.result]);
  const structuredResult = displayResult !== d.result;

  return (
    <NodeShell
      id={id}
      title="文本处理"
      icon={<IcWand size={17} />}
      status={d.status}
      error={d.error}
      selected={selected}
      width={300}
    >
      <div className="mnode-body">
        {!agentOwned ? <>
        <OptGrid options={OPS} value={d.op} onChange={(v) => upd(id, { op: v as LlmTextData["op"] })} cols={3} />
        {d.op === "custom" ? (
          <><OptGrid options={[{ value: "edit", label: "编辑提示词", icon: <IcEdit size={14} /> }, { value: "create", label: "创作正文", icon: <IcSparkles size={14} /> }]} value={d.customMode ?? "edit"} onChange={v => upd(id, { customMode: v })} cols={2} />
          <textarea
            className="textarea nodrag nowheel"
            rows={2}
            placeholder="例如：把这段话改写成小红书文案风格"
            value={d.custom}
            onChange={(e) => upd(id, { custom: e.target.value })}
          /></>
        ) : null}
        <ModelPicker role="chat" value={d.modelId} onChange={(v) => upd(id, { modelId: v })} />
        <button className="btn primary nodrag" disabled={running} onClick={() => void runFlow(id)}>
          {running ? <IcLoading size={17} /> : caption ? <IcScan size={17} /> : <IcWand size={17} />}
          {running ? (caption ? "识别中…" : "处理中…") : caption ? "反推（读取上游图片）" : "处理（读取上游文本）"}
        </button>
        </> : null}
        {d.result || running ? (
          <>
            <textarea
              className="textarea nodrag nowheel"
              rows={5}
              value={displayResult}
              readOnly={structuredResult}
              placeholder="处理结果…"
              onChange={structuredResult ? undefined : (e) => upd(id, { result: e.target.value })}
            />
            {structuredResult ? <small className="gp-hint">正文预览，原始数据保留。</small> : null}
          </>
        ) : agentOwned ? <small className="gp-hint">正文将在这里显示，执行要求见任务卡详细记录。</small> : null}
      </div>
      <PortIn />
      <PortOut kind="text" />
    </NodeShell>
  );
});
