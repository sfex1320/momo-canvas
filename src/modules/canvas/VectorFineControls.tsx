import { useState, type ChangeEvent, type ReactNode } from "react";
import type { FineVectorConfig } from "../../core/types";
import type { ExternalVectorToolStatus } from "../../core/vectorRebuild/fineConfig";
import { ExternalDepBadge, type ExternalDepStatus } from "../../ui/ExternalDepBadge";
import { NumberInput } from "../../ui/NumberInput";
import { PopSelect, type PopOption } from "../../ui/PopSelect";
import { IcChevronD, IcContrast, IcDiamond, IcEyeOff, IcInk, IcPalette, IcScan, IcVector, IcWarn, IcZap } from "../../ui/icons";
import "./vectorNewEngines.css";

export type VectorFineControlsProps = {
  value: FineVectorConfig;
  disabled: boolean;
  /** `probeExternalVectorTools` 的检测结果；缺省表示尚未检测 */
  toolStatus?: ExternalVectorToolStatus;
  probing?: boolean;
  onProbe?: () => void;
  onChange: (patch: Partial<FineVectorConfig>) => void;
};

type ToolState = NonNullable<ExternalVectorToolStatus["inkvec"]>;

const TOOL_NAME = { inkvec: "Inkvec", potrace: "Potrace" } as const;

const PREPROCESS_OPTIONS: PopOption[] = [
  { value: "auto", label: "自动", desc: "长边不足 1024px 时开启", icon: <IcScan size={14} /> },
  { value: "on", label: "开启", icon: <IcZap size={14} /> },
  { value: "off", label: "关闭", icon: <IcEyeOff size={14} /> },
];

const CORNER_OPTIONS: PopOption[] = [
  { value: "sharp", label: "锐利棱角", icon: <IcDiamond size={14} /> },
  { value: "balanced", label: "均衡", icon: <IcVector size={14} /> },
  { value: "smooth", label: "平滑圆润", icon: <IcPalette size={14} /> },
];

/** 净度快捷档 → minArea；自定义数值时三档都不亮 */
const PURITY_PRESETS = [
  { minArea: 0.5, label: "极细线" },
  { minArea: 2, label: "标准" },
  { minArea: 12, label: "去纹理噪点" },
] as const;

const MAX_DIM_OPTIONS: PopOption[] = [
  { value: "2048", label: "2048", desc: "推荐", icon: <IcScan size={14} /> },
  { value: "0", label: "原尺寸", icon: <IcVector size={14} /> },
];

const THRESHOLD_MODE_OPTIONS: PopOption[] = [
  { value: "auto", label: "自动阈值", icon: <IcScan size={14} /> },
  { value: "manual", label: "手动阈值", icon: <IcContrast size={14} /> },
];

function toolDetail(tool: ToolState | undefined): string | undefined {
  if (!tool) return undefined;
  return [tool.path, tool.version].filter(Boolean).join(" · ") || undefined;
}

/**
 * 第三引擎「精绘矢量」参数（Wave 2B-1）。
 * 只读写调用方传入的 FineVectorConfig：这里不做任何引擎回退——缺工具只提示，
 * 切换引擎只来自用户点击。
 */
export function VectorFineControls({ value, disabled, toolStatus, probing = false, onProbe, onChange }: VectorFineControlsProps) {
  const [advOpen, setAdvOpen] = useState(false);

  const backend = value.backend === "potrace" ? "potrace" : "inkvec";
  const other = backend === "inkvec" ? "potrace" : "inkvec";
  const probed = toolStatus !== undefined;
  const currentTool = toolStatus?.[backend];
  const otherTool = toolStatus?.[other];
  const currentOk = currentTool?.available === true;
  const currentMissing = probed && !currentOk;

  const badgeStatus: ExternalDepStatus = !probed ? "missing" : currentOk ? "ready" : "missing";
  const badgeDetail = !probed
    ? "尚未检测本机工具"
    : currentOk
      ? [toolDetail(currentTool), "已就绪"].filter(Boolean).join(" · ")
      : [currentTool?.message ?? toolStatus?.message, `未检测到 ${TOOL_NAME[backend]}`].filter(Boolean).join(" · ");

  const probeDisabled = disabled || probing || !onProbe;
  const num = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.currentTarget.valueAsNumber;
    if (Number.isFinite(next)) onChange({ [event.currentTarget.name]: next } as Partial<FineVectorConfig>);
  };
  const lowResPreprocess = value.lowResPreprocess === "on" || value.lowResPreprocess === "off" ? value.lowResPreprocess : "auto";
  const cornerStyle = value.cornerStyle === "sharp" || value.cornerStyle === "smooth" ? value.cornerStyle : "balanced";
  const manualThreshold = typeof value.threshold === "number";

  const engineCard = (key: FineVectorConfig["backend"], name: string, desc: string, icon: ReactNode) => {
    const tool = toolStatus?.[key];
    const state = !probed || !tool ? "unknown" : tool.available ? "ready" : "missing";
    return (
      <button
        type="button"
        className="vne-engine"
        data-active={backend === key ? "true" : "false"}
        disabled={disabled}
        aria-pressed={backend === key}
        title={tool?.message ?? undefined}
        onClick={() => { if (backend !== key) onChange({ backend: key }); }}
      >
        <span className="vne-engine-head">
          <span className="vne-ico">{icon}</span>
          <b>{name}</b>
          {probed && tool ? <span className="vne-engine-tag" data-state={state}>{tool.available ? "已就绪" : "未安装"}</span> : null}
        </span>
        <span className="vne-engine-desc">{desc}</span>
      </button>
    );
  };

  return (
    <div className="vne-card vr-fine" data-disabled={disabled ? "true" : "false"}>
      <div className="vne-head">
        <span className="vne-title">
          <span className="vne-ico"><IcInk size={15} /></span>
          <span>精绘矢量</span>
        </span>
        <ExternalDepBadge
          kind="external-tool"
          corner
          status={badgeStatus}
          detail={badgeDetail}
          onAction={!probed && onProbe ? onProbe : undefined}
        />
      </div>

      {currentMissing ? (
        <div className="vne-missing" role="status">
          <span className="vne-ico"><IcWarn size={15} /></span>
          <span className="vne-hint">
            <b>未检测到 {TOOL_NAME[backend]}，当前引擎无法运行</b>
            {currentTool?.message ?? toolStatus?.message ? <>{currentTool?.message ?? toolStatus?.message}<br /></> : null}
            精绘矢量不会自动改用其他引擎。
            {otherTool?.available ? `本机 ${TOOL_NAME[other]} 已就绪，可手动切换；` : ""}
            安装或在下方填入自定义路径后点「重新检测」。
          </span>
        </div>
      ) : null}

      <div className="vne-row">
        <span className="vne-label">内容引擎</span>
        <div className="vne-engines">
          {engineCard("inkvec", "Inkvec", "彩色字牌 · 细线", <IcPalette size={14} />)}
          {engineCard("potrace", "Potrace", "单色剪影 · 标志", <IcVector size={14} />)}
        </div>
      </div>

      <div className="vne-row">
        <span className="vne-label">低清保角预处理</span>
        <PopSelect
          size="sm"
          value={lowResPreprocess}
          options={PREPROCESS_OPTIONS}
          triggerIcon
          disabled={disabled || backend !== "inkvec"}
          title={backend !== "inkvec" ? "仅 Inkvec 引擎生效：低清图先做 2× 去压缩保结构放大再描摹" : "低清图先做 2× 去压缩保结构放大再描摹"}
          onChange={next => onChange({ lowResPreprocess: next as FineVectorConfig["lowResPreprocess"] })}
        />
      </div>
      {backend !== "inkvec" ? <div className="vne-hint">低清保角预处理仅对 Inkvec 生效。</div> : null}

      <div className="vne-row">
        <span className="vne-label">棱角风格</span>
        <PopSelect
          size="sm"
          value={cornerStyle}
          options={CORNER_OPTIONS}
          triggerIcon
          disabled={disabled}
          onChange={next => onChange({ cornerStyle: next as FineVectorConfig["cornerStyle"] })}
        />
      </div>

      {backend === "inkvec" ? (
        <div className="vne-row">
          <span className="vne-label">净度快捷档</span>
          <div className="vne-seg" role="group" aria-label="净度快捷档">
            {PURITY_PRESETS.map(preset => (
              <button
                key={preset.minArea}
                type="button"
                data-active={value.minArea === preset.minArea ? "true" : "false"}
                disabled={disabled}
                title={`忽略小于 ${preset.minArea} 面积的碎块`}
                onClick={() => onChange({ minArea: preset.minArea })}
              >
                {preset.label} {preset.minArea}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="vne-row" data-stack="true">
          <span className="vne-label">阈值 · 反色 · 去噪</span>
          <div className="vne-fields">
            <div className="vne-field">
              <PopSelect
                size="sm"
                value={manualThreshold ? "manual" : "auto"}
                options={THRESHOLD_MODE_OPTIONS}
                triggerIcon
                disabled={disabled}
                onChange={next => onChange({ threshold: next === "manual" ? (typeof value.threshold === "number" ? value.threshold : 128) : null })}
              />
            </div>
            {manualThreshold ? (
              <div className="vne-field">
                <NumberInput className="input sm" name="threshold" min={0} max={255} step={1} value={value.threshold ?? 128} disabled={disabled} onChange={num} aria-label="手动阈值" />
              </div>
            ) : null}
            <div className="vne-field">
              <NumberInput className="input sm" name="turdsize" min={0} max={100} step={1} value={value.turdsize ?? 2} disabled={disabled} onChange={num} aria-label="去噪（忽略小斑点面积）" />
            </div>
            <label className="vne-check">
              <input type="checkbox" checked={value.invert === true} disabled={disabled} onChange={event => onChange({ invert: event.currentTarget.checked })} />
              <span>反色</span>
            </label>
          </div>
          <div className="vne-hint">去噪：忽略面积小于该值的斑点；反色用于浅色图形配深色背景。</div>
        </div>
      )}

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
            <span className="vne-label">解析尺度</span>
            <PopSelect
              size="sm"
              value={value.maxDim === 0 ? "0" : "2048"}
              options={MAX_DIM_OPTIONS}
              triggerIcon
              disabled={disabled}
              onChange={next => onChange({ maxDim: next === "0" ? 0 : 2048 })}
            />
          </div>
          <div className="vne-fields">
            <div className="vne-field">
              <span className="vne-label">色数上限</span>
              <NumberInput className="input sm" name="maxColors" min={2} max={256} step={1} value={value.maxColors} disabled={disabled} onChange={num} />
            </div>
            <div className="vne-field">
              <span className="vne-label">近色合并</span>
              <NumberInput className="input sm" name="colorMerge" min={0.001} max={0.5} step={0.005} value={value.colorMerge} disabled={disabled} onChange={num} />
            </div>
            <div className="vne-field">
              <span className="vne-label">去底色</span>
              <label className="vne-check">
                <input type="checkbox" checked={value.noBackground === true} disabled={disabled} onChange={event => onChange({ noBackground: event.currentTarget.checked })} />
                <span>不把背景色计入结果</span>
              </label>
            </div>
          </div>
          <div className="vne-fields">
            <div className="vne-field">
              <span className="vne-label">Inkvec 自定义路径</span>
              <input
                className="input sm"
                type="text"
                value={value.customInkvecPath ?? ""}
                placeholder="留空则自动查找"
                spellCheck={false}
                disabled={disabled}
                onChange={event => onChange({ customInkvecPath: event.currentTarget.value.trim() || undefined })}
              />
            </div>
            <div className="vne-field">
              <span className="vne-label">Potrace 自定义路径</span>
              <input
                className="input sm"
                type="text"
                value={value.customPotracePath ?? ""}
                placeholder="留空则自动查找"
                spellCheck={false}
                disabled={disabled}
                onChange={event => onChange({ customPotracePath: event.currentTarget.value.trim() || undefined })}
              />
            </div>
          </div>
          <div className="vne-btn-row">
            <button type="button" className="btn sm" disabled={probeDisabled} onClick={onProbe}>
              {probing ? "检测中…" : "重新检测"}
            </button>
            <span className="vne-hint">
              {otherTool?.available ? `${TOOL_NAME[other]}：${toolDetail(otherTool) ?? "已就绪"}` : "按自定义路径重新检测本机 Inkvec / Potrace。"}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
