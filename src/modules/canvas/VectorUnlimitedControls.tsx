import { useState, type ChangeEvent } from "react";
import {
  UNLIMITED_SVG_DEFAULT_PROMPT,
  UNLIMITED_SVG_PREFERRED_MODEL,
  UNLIMITED_SVG_REQUIRED_NODES,
  type UnlimitedSvgConfig,
  type UnlimitedSvgProbe,
} from "../../core/comfyUnlimitedSvg";
import { ExternalDepBadge, type ExternalDepStatus } from "../../ui/ExternalDepBadge";
import { ComfyLaunchButton } from "../../ui/ComfyLaunchButton";
import { NumberInput } from "../../ui/NumberInput";
import { PopSelect, type PopOption } from "../../ui/PopSelect";
import { IcChevronD, IcCrop, IcImage, IcLayers, IcRefresh, IcScan, IcSparkles, IcUndo, IcVector, IcWarn } from "../../ui/icons";
import "./vectorNewEngines.css";

export type VectorUnlimitedControlsProps = {
  value: UnlimitedSvgConfig;
  disabled: boolean;
  /** `probeUnlimitedSvgEnvironment` 的预检结果；null/缺省表示尚未检测 */
  envStatus?: UnlimitedSvgProbe | null;
  probing?: boolean;
  onProbe?: () => void;
  onChange: (patch: Partial<UnlimitedSvgConfig>) => void;
};

const SCOPE_OPTIONS: PopOption[] = [
  { value: "subject-crop", label: "独立主体裁切", desc: "推荐 · 自动取主体紧边界", icon: <IcCrop size={14} /> },
  { value: "full", label: "整图", desc: "按整张图直接送入", icon: <IcImage size={14} /> },
];

const IMAGE_SIZE_OPTIONS: PopOption[] = [
  { value: "2048", label: "2048", desc: "推荐 · 训练分辨率", icon: <IcScan size={14} /> },
  { value: "1280", label: "1280", desc: "更快，可能裁切或丢细节", icon: <IcScan size={14} /> },
  { value: "1024", label: "1024", desc: "最快，可能裁切或丢细节", icon: <IcScan size={14} /> },
];

const MAX_TOKEN_OPTIONS: PopOption[] = [
  { value: "6144", label: "6144", desc: "简单图形够用，更快", icon: <IcVector size={14} /> },
  { value: "8192", label: "8192", icon: <IcVector size={14} /> },
  { value: "16384", label: "16384", desc: "默认", icon: <IcVector size={14} /> },
  { value: "30000", label: "30000", desc: "复杂图形，防截断", icon: <IcVector size={14} /> },
];

/** 预检节点 → 界面短名（顺序与 UNLIMITED_SVG_REQUIRED_NODES 一致） */
const NODE_LABEL: Record<(typeof UNLIMITED_SVG_REQUIRED_NODES)[number], string> = {
  LoadImage: "载入图片",
  CLIPLoader: "模型加载器",
  UnlimitedSVG_ImageToSVG: "图片转 SVG",
  SaveSVGNode: "保存 SVG",
};

/** 第四引擎「生成式矢量（Unlimited-SVG）」参数（Wave 2B-1）。
 *  环境状态只来自调用方传入的预检结果：这里不连 ComfyUI、不换引擎、不自动重试。 */
export function VectorUnlimitedControls({ value, disabled, envStatus, probing = false, onProbe, onChange }: VectorUnlimitedControlsProps) {
  const [advOpen, setAdvOpen] = useState(false);

  const probed = envStatus != null;
  const online = envStatus?.online === true;
  const ready = envStatus?.ready === true;
  const offline = probed && !online;

  const badgeStatus: ExternalDepStatus = ready ? "ready" : !probed || online ? "missing" : "stopped";
  const badgeDetail = !probed
    ? "尚未检测本机环境"
    : ready
      ? envStatus.defaultModel ? `已就绪 · ${envStatus.defaultModel}` : "已就绪"
      : !online
        ? "本机 ComfyUI 未连接"
        : envStatus.message || "节点或权重未就绪";

  const probeDisabled = disabled || probing || !onProbe;
  const num = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.currentTarget.valueAsNumber;
    if (Number.isFinite(next)) onChange({ [event.currentTarget.name]: next } as Partial<UnlimitedSvgConfig>);
  };
  const flag = (key: "removeWhiteBg" | "cropToAspect" | "autoCloseSvg") => (event: ChangeEvent<HTMLInputElement>) =>
    onChange({ [key]: event.currentTarget.checked });

  const scope = value.scope === "full" ? "full" : "subject-crop";
  const imageSize = value.imageSize === 1280 || value.imageSize === 1024 ? value.imageSize : 2048;

  const models = envStatus?.models ?? [];
  const modelName = value.modelName ?? envStatus?.defaultModel ?? models[0];
  const modelOptions: PopOption[] = models.map(name => ({
    value: name,
    label: name,
    badge: name === UNLIMITED_SVG_PREFERRED_MODEL ? "首选" : undefined,
    icon: <IcLayers size={14} />,
  }));
  if (modelName && !models.includes(modelName)) modelOptions.unshift({ value: modelName, label: modelName, icon: <IcLayers size={14} /> });
  const maxTokensMatch = MAX_TOKEN_OPTIONS.some(option => option.value === String(value.maxTokens));
  const promptDirty = value.prompt !== UNLIMITED_SVG_DEFAULT_PROMPT;

  return (
    <div className="vne-card vr-unlimited" data-disabled={disabled ? "true" : "false"}>
      <div className="vne-head">
        <span className="vne-title">
          <span className="vne-ico"><IcSparkles size={15} /></span>
          <span>生成式矢量</span>
        </span>
        <ExternalDepBadge
          kind="comfyui"
          corner
          status={badgeStatus}
          detail={badgeDetail}
          onAction={!probed && onProbe ? onProbe : undefined}
        />
      </div>

      <div className="vne-hint">适用范围：独立图标、徽标、简单插画的可编辑 SVG；照片和复杂渐变不建议用此引擎。</div>

      {offline ? (
        <div className="vne-offline" role="status">
          <ComfyLaunchButton />
          <button type="button" className="btn sm" disabled={probeDisabled} onClick={onProbe}>
            {probing ? "检测中…" : "重新检测"}
          </button>
          <span className="vne-hint">本机 ComfyUI 未连接，生成式矢量暂不可用；启动后重新检测。不会改用其他引擎。</span>
        </div>
      ) : !probed ? (
        <div className="vne-btn-row" role="status">
          <button type="button" className="btn sm" disabled={probeDisabled} onClick={onProbe}>
            {probing ? "检测中…" : "检测本机环境"}
          </button>
          <span className="vne-hint">尚未检测本机 ComfyUI 的节点与权重。</span>
        </div>
      ) : null}

      <div className="vne-env" data-ready={ready ? "true" : "false"}>
        <div className="vne-env-line">
          <b>节点</b>
          {UNLIMITED_SVG_REQUIRED_NODES.map(node => {
            const missing = envStatus?.missingNodes.includes(node) === true;
            return (
              <span key={node} className="vne-chip" data-state={!online ? "unknown" : missing ? "missing" : "ok"} title={node}>
                {NODE_LABEL[node]}
              </span>
            );
          })}
        </div>
        <div className="vne-env-line">
          <b>权重</b>
          {models.length ? (
            <>
              <span className="vne-chip" data-state="ok" title={models.join("、")}>{models.length} 个可用</span>
              <span className="vne-hint">{modelName ?? UNLIMITED_SVG_PREFERRED_MODEL}</span>
            </>
          ) : (
            <span className="vne-chip" data-state={online ? "missing" : "unknown"}>未找到 unlimited_svg 权重</span>
          )}
        </div>
        {envStatus?.message ? (
          <div className="vne-env-msg" data-tone={ready ? "ok" : "warn"}>
            {ready ? <IcVector size={12} /> : <IcWarn size={12} />} {envStatus.message}
          </div>
        ) : null}
      </div>

      <div className="vne-row">
        <span className="vne-label">处理范围</span>
        <PopSelect size="sm" value={scope} options={SCOPE_OPTIONS} triggerIcon disabled={disabled}
          onChange={next => onChange({ scope: next as UnlimitedSvgConfig["scope"] })} />
      </div>
      <div className="vne-row">
        <span className="vne-label">输入分辨率</span>
        <PopSelect size="sm" value={String(imageSize)} options={IMAGE_SIZE_OPTIONS} triggerIcon disabled={disabled}
          onChange={next => onChange({ imageSize: Number(next) as UnlimitedSvgConfig["imageSize"] })} />
      </div>
      <div className="vne-row">
        <span className="vne-label">智能去白底</span>
        <label className="vne-check">
          <input type="checkbox" checked={value.removeWhiteBg} disabled={disabled} onChange={flag("removeWhiteBg")} />
          <span>只移除覆盖画布 ≥95% 的纯白背景</span>
        </label>
      </div>

      <button
        type="button"
        className="vne-adv-toggle"
        data-open={advOpen ? "true" : "false"}
        aria-expanded={advOpen}
        disabled={disabled}
        onClick={() => setAdvOpen(open => !open)}
      >
        高级
        <span className="vne-caret"><IcChevronD size={13} /></span>
      </button>

      {advOpen ? (
        <div className="vne-adv">
          <div className="vne-row">
            <span className="vne-label">权重</span>
            {modelOptions.length ? (
              <PopSelect size="sm" value={modelName} options={modelOptions} triggerIcon disabled={disabled}
                onChange={next => onChange({ modelName: next })} />
            ) : (
              <span className="vne-hint">未检测到 Unlimited-SVG 权重（如 {UNLIMITED_SVG_PREFERRED_MODEL}）。</span>
            )}
          </div>
          <div className="vne-row">
            <span className="vne-label">输出长度</span>
            <div className="vne-btn-row">
              <PopSelect
                size="sm"
                value={maxTokensMatch ? String(value.maxTokens) : "custom"}
                options={maxTokensMatch ? MAX_TOKEN_OPTIONS : [{ value: "custom", label: String(value.maxTokens), icon: <IcVector size={14} /> }, ...MAX_TOKEN_OPTIONS]}
                triggerIcon
                disabled={disabled}
                title="maxTokens：输出长度预算，过小会截断图形"
                onChange={next => onChange({ maxTokens: Number(next) })}
              />
              {maxTokensMatch ? null : <NumberInput className="input sm" name="maxTokens" min={64} max={32768} step={64} value={value.maxTokens} disabled={disabled} onChange={num} aria-label="maxTokens" />}
            </div>
          </div>
          <div className="vne-fields">
            <div className="vne-field">
              <span className="vne-label">temperature</span>
              <NumberInput className="input sm" name="temperature" min={0} max={2} step={0.1} value={value.temperature} disabled={disabled} onChange={num} />
              <span className="vne-hint">0 为贪心解码，结果稳定</span>
            </div>
            <div className="vne-field">
              <span className="vne-label">seed</span>
              <NumberInput className="input sm" name="seed" min={0} step={1} value={value.seed} disabled={disabled} onChange={num} />
            </div>
            <div className="vne-field">
              <span className="vne-label">topP</span>
              <NumberInput className="input sm" name="topP" min={0} max={1} step={0.05} value={value.topP} disabled={disabled} onChange={num} />
            </div>
            <div className="vne-field">
              <span className="vne-label">topK</span>
              <NumberInput className="input sm" name="topK" min={0} max={1000} step={1} value={value.topK} disabled={disabled} onChange={num} />
            </div>
            <div className="vne-field">
              <span className="vne-label">repetitionPenalty</span>
              <NumberInput className="input sm" name="repetitionPenalty" min={0.5} max={2} step={0.05} value={value.repetitionPenalty} disabled={disabled} onChange={num} />
            </div>
            <div className="vne-field">
              <span className="vne-label">noRepeatNgramSize</span>
              <NumberInput className="input sm" name="noRepeatNgramSize" min={0} max={64} step={1} value={value.noRepeatNgramSize} disabled={disabled} onChange={num} />
            </div>
            <div className="vne-field">
              <span className="vne-label">cropToAspect</span>
              <label className="vne-check">
                <input type="checkbox" checked={value.cropToAspect} disabled={disabled} onChange={flag("cropToAspect")} />
                <span>按宽高比裁切输入</span>
              </label>
            </div>
            <div className="vne-field">
              <span className="vne-label">autoCloseSvg</span>
              <label className="vne-check">
                <input type="checkbox" checked={value.autoCloseSvg} disabled={disabled} onChange={flag("autoCloseSvg")} />
                <span>自动闭合 SVG 路径</span>
              </label>
            </div>
          </div>
          <div className="vne-field">
            <span className="vne-label">prompt</span>
            <textarea
              className="textarea"
              rows={2}
              maxLength={4096}
              spellCheck={false}
              value={value.prompt}
              disabled={disabled}
              onChange={event => onChange({ prompt: event.currentTarget.value })}
            />
            <div className="vne-btn-row">
              <span className="vne-hint">默认「{UNLIMITED_SVG_DEFAULT_PROMPT}」最稳；填长篇要求可能让模型报错。</span>
              <button type="button" className="btn sm" disabled={disabled || !promptDirty} onClick={() => onChange({ prompt: UNLIMITED_SVG_DEFAULT_PROMPT })}>
                <IcUndo size={13} /> 恢复默认
              </button>
            </div>
          </div>
          {online && !ready ? (
            <div className="vne-btn-row">
              <button type="button" className="btn sm" disabled={probeDisabled} onClick={onProbe}>
                <IcRefresh size={13} /> {probing ? "检测中…" : "重新检测"}
              </button>
              <span className="vne-hint">装好缺失的节点或权重后重新检测；未就绪时不会提交任务，也不会改用其他引擎。</span>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
