import type { ImageResultDiagnostic } from "../core/types";

/** 绑定当前结果的执行快照，编辑下一次生成参数不会改写这条说明。 */
export function ImageResultNotice({ report, compact = false }: { report?: ImageResultDiagnostic; compact?: boolean }) {
  if (!report) return null;
  const requested = report.requestedSize && report.requestedSize !== "auto" ? report.requestedSize.replace(/x/i, "×") : report.requestedResolution ? `${report.requestedResolution} 档` : "自动尺寸";
  const actual=report.actual ? `${report.actual.w}×${report.actual.h}` : "未核验";
  const explanation=report.notice ?? `本次请求：${requested} · 实际：${report.actual ? actual : "尺寸读取失败，未核验"}`;
  const protocolLink = report.requestSpecKnown && report.protocolId && report.notice?.includes('未按所选规格发送') ? <button className="btn sm" onClick={() => { void import('../core/stores/uiStore').then(({ useUi }) => useUi.getState().openSettings('models')); }}>查看协议：{report.protocolName ?? '当前生图协议'}</button> : null;
  if(compact)return <details className="image-result-notice nodrag nopan"><summary title={explanation}>{requested} → {actual}{report.notice?' · 尺寸提醒':''}</summary><div>{explanation}{protocolLink}</div></details>;
  return <div className="image-result-notice nodrag" role="status">
    {explanation}
    {protocolLink}
  </div>;
}
