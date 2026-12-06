import { launchComfy } from "../core/comfyRuntime";
import { openExternalDepSetup, type ExternalDepKind } from "../core/externalDepLinks";
import { pushError } from "../core/stores/uiStore";
import { errMsg } from "../core/utils";
import { IcBrush, IcLayers, IcToolbox } from "./icons";
import { InfoTip } from "./InfoTip";
import "./externalDepBadge.css";

export type ExternalDepBadgeKind = "comfyui" | "python" | "comfyui-python" | "illustrator" | "coreldraw" | "external-tool";
export type ExternalDepStatus = "ready" | "stopped" | "missing";
export type ExternalDepBadgeProps = {
  kind: ExternalDepBadgeKind;
  /** ready 已就绪（绿点）· stopped 已安装未启动（黄点）· missing 未安装/未配置（灰点高亮） */
  status: ExternalDepStatus;
  /** 环境状态补充说明，显示在悬浮层 */
  detail?: string;
  /** 定位到选项/卡片的右上小角落（父容器需 position: relative） */
  corner?: boolean;
  /** 自定义点击行为；传入后 stopped/missing 的点击一律交给它 */
  onAction?: () => void;
};

const COPY: Record<ExternalDepBadgeKind, { label: string; hint: string; setup: ExternalDepKind }> = {
  comfyui: { label: "ComfyUI", hint: "需要本机 ComfyUI（含 Python）支持", setup: "comfyui" },
  python: { label: "Python", hint: "需要本机 Python 环境支持", setup: "python" },
  "comfyui-python": { label: "ComfyUI · Python", hint: "需要本机 ComfyUI 及其内置 Python 环境支持", setup: "comfyui" },
  illustrator: { label: "Illustrator", hint: "需要本机安装 Adobe Illustrator", setup: "illustrator" },
  coreldraw: { label: "CorelDRAW", hint: "需要本机安装 CorelDRAW", setup: "coreldraw" },
  "external-tool": { label: "外置工具", hint: "需要本机提供外置可执行工具", setup: "external-vector" },
};
const STATUS_TEXT: Record<ExternalDepStatus, string> = { ready: "已就绪", stopped: "未启动", missing: "未安装" };

/** Python 徽标的原创小图形：两段互相咬合的圆角折带，只用 currentColor。 */
function PythonMark() {
  return (
    <svg className="extdep-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3H9.5A2.5 2.5 0 0 0 7 5.5v5A2.5 2.5 0 0 0 9.5 13H12" />
      <path d="M12 21h2.5a2.5 2.5 0 0 0 2.5-2.5v-5A2.5 2.5 0 0 0 14.5 11H12" />
      <path d="M9.5 6.2h.01M14.5 17.8h.01" />
    </svg>
  );
}

/**
 * 第三方支持角落小徽标（T6）：需要软件本体之外环境的功能，在选项/卡片小角落常驻一个轻巧胶囊。
 * 图标 + 短标 + 三态圆点；悬浮显示环境说明与状态；stopped（ComfyUI）可一键启动，missing 点击跳转设置入口。
 * 自身不检测环境、不下载安装：状态由调用方传入，跳转只走 openExternalDepSetup。
 */
export function ExternalDepBadge({ kind, status, detail, corner = false, onAction }: ExternalDepBadgeProps) {
  const copy = COPY[kind] ?? COPY["external-tool"];
  const isComfy = kind === "comfyui" || kind === "comfyui-python";
  const actionable = status !== "ready";
  // 默认动作：ComfyUI 已安装未启动 → 一键启动；其余（未安装，或非 ComfyUI 的未就绪）→ 去设置入口
  const act = () => {
    if (onAction) { onAction(); return; }
    if (status === "stopped" && isComfy) void launchComfy().catch(error => pushError("ComfyUI 启动", errMsg(error)));
    else openExternalDepSetup(copy.setup);
  };
  const actionLabel = onAction ? "立即处理" : status === "stopped" && isComfy ? "一键启动 ComfyUI" : "去设置";
  const summary = `${copy.label}：${STATUS_TEXT[status] ?? ""}${detail ? `（${detail}）` : ""}`;
  const badge = (
    <span
      className="extdep"
      data-status={status}
      data-action={actionable || !!onAction ? "true" : "false"}
      title={summary}
      onClick={event => {
        // 可点击的徽标自己处理动作，不再冒泡给说明浮层；已就绪时交给 InfoTip 查看环境状态说明。
        if (!actionable && !onAction) return;
        event.preventDefault();
        event.stopPropagation();
        act();
      }}
    >
      {kind === "python" ? <PythonMark /> : isComfy ? <IcLayers size={12} className="extdep-icon" /> : kind === "external-tool" ? <IcToolbox size={12} className="extdep-icon" /> : <IcBrush size={12} className="extdep-icon" />}
      <span className="extdep-label">{copy.label}</span>
      <span className="extdep-dot" />
    </span>
  );
  const tip = (
    <div className="extdep-tip" onClick={event => event.stopPropagation()}>
      <div className="extdep-tip-head"><b>{copy.label}</b><span data-status={status}>{STATUS_TEXT[status] ?? ""}</span></div>
      <div>{copy.hint}</div>
      {detail ? <div className="extdep-tip-detail">{detail}</div> : null}
      {actionable || onAction ? <button type="button" className="btn sm extdep-tip-action" onClick={act}>{actionLabel}</button> : null}
    </div>
  );
  const node = (
    <InfoTip label={summary} trigger={badge}>
      {tip}
    </InfoTip>
  );
  return corner ? <span className="extdep-corner">{node}</span> : node;
}
