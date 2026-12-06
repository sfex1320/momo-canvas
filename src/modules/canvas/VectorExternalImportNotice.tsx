import { ExternalDepBadge } from "../../ui/ExternalDepBadge";
import { IcBrush, IcClose, IcVector } from "../../ui/icons";
import "./vectorNewEngines.css";

export type VectorExternalImportNoticeProps = {
  fileName: string;
  filePath?: string;
  /** 文件格式（如 ai / pdf / eps / cdr / svg），原样展示为大写角标 */
  format: string;
  illustratorAvailable: boolean;
  coreldrawAvailable?: boolean;
  onOpenIllustrator?: () => void;
  onDismiss: () => void;
};

/** 导入原生矢量母稿（AI / PDF / EPS / CDR 等）后的引导条：AI/PDF/EPS 可直接交 Illustrator 打开，CDR 引导使用 CorelDRAW。 */
export function VectorExternalImportNotice({ fileName, filePath, format, illustratorAvailable, coreldrawAvailable = false, onOpenIllustrator, onDismiss }: VectorExternalImportNoticeProps) {
  const isCdr = format.trim().toLowerCase() === "cdr";
  const canOpen = !isCdr && illustratorAvailable && !!onOpenIllustrator;
  return (
    <div className="vr-import-notice" role="status">
      <span className="vr-import-ico"><IcVector size={15} /></span>
      <div className="vr-import-body">
        <div className="vr-import-title">
          <b title={fileName}>{fileName}</b>
          <span className="vr-import-format">{format.toUpperCase()}</span>
          {isCdr ? (
            <ExternalDepBadge
              kind="coreldraw"
              status={coreldrawAvailable ? "ready" : "missing"}
              detail={coreldrawAvailable ? "已检测到本机 CorelDRAW，建议在 CorelDRAW 中直接编辑" : "未检测到本机 CorelDRAW，可另存 SVG 或高清 PNG 后导入 MOMO"}
            />
          ) : (
            <ExternalDepBadge
              kind="illustrator"
              status={illustratorAvailable ? "ready" : "missing"}
              detail={illustratorAvailable ? undefined : "未检测到本机 Adobe Illustrator，点击前往设置入口"}
            />
          )}
        </div>
        <div className="vne-hint">
          {isCdr
            ? "这是 CorelDRAW 原生矢量母稿，建议直接用本机 CorelDRAW 打开编辑，或另存为 SVG / 高清 PNG 后导入 MOMO。"
            : illustratorAvailable
              ? "这是原生矢量母稿，建议用本机 Illustrator 打开后继续编辑。"
              : "这是原生矢量母稿，本机未检测到 Illustrator：可先导出 SVG 母稿或高清 PNG，安装后重新检测即可打开。"}
          {filePath ? <span className="vr-import-path" title={filePath}>{filePath}</span> : null}
        </div>
      </div>
      <div className="vr-import-actions">
        {!isCdr && (
          <button type="button" className="btn sm" disabled={!canOpen} title={canOpen ? "用本机 Illustrator 打开母稿" : "需要本机安装 Adobe Illustrator"} onClick={onOpenIllustrator}>
            <IcBrush size={14} /> 用 Illustrator 打开
          </button>
        )}
        <button type="button" className="vr-import-dismiss" aria-label="关闭提示" title="关闭提示" onClick={onDismiss}>
          <IcClose size={14} />
        </button>
      </div>
    </div>
  );
}
