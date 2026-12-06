/**
 * 超清放大节点 — 本地 / SeedVR2 / 矢量 / 分区 / 模型重绘五种方式（非破坏：输出是新资产，原图不动）
 *
 * 输入：image（上游图片）；输出：image（放大后的新资产）。
 * 参数（目标/质量/格式/高级）全部收在底部「超清放大」面板（EditPanels.tsx，选中本节点时出现），
 * 节点本体只留 预览 / 运行进度 / 空态。
 * 运行由 runner.runEnhanceLocal 按方式分支；节点展示阶段、筛查原因和处理报告。
 */
import { memo } from "react";
import type { NodeProps } from "@xyflow/react";
import { mediaNodeWidth, NodeShell, PortIn, PortOut } from "../NodeShell";
import { IcDownload, IcImage, IcUpscale } from "../../../ui/icons";
import { toast } from "../../../core/stores/uiStore";
import { saveImageAs } from "../../../core/services/imageSaver";
import { useSettings } from "../../../core/stores/settingsStore";
import { errMsg } from "../../../core/utils";
import { useImageDims } from "../../../core/imageInfo";
import { Thumb } from "../../../ui/Thumb";
import { NodeParamsPop } from "../../../ui/NodeParamsPop";
import type { EnhanceLocalData } from "../../../core/types";
import { ENHANCE_ENGINES } from "../../../core/types";

export const EnhanceLocalNode = memo(function EnhanceLocalNode({ id, data, selected }: NodeProps) {
  const d = data as EnhanceLocalData;
  const running = d.status === "running";
  const main = d.result;
  const dims = useImageDims(main);
  const engineLabel = ENHANCE_ENGINES.find(engine => engine.value === (d.engine ?? 'local'))?.label ?? '本地放大';
  const resultEngine = d.resultEngine ?? d.engine;
  const modelResult = resultEngine === 'model';
  const modelBadge = d.modelLocalUsed || /模型重绘\s*(?:→|\+)\s*本地/.test(d.report ?? '') ? '模型重绘 + 本地' : '模型重绘';
  const modelFidelityHint = '保真分只评估本地放大段（相对模型输出），不代表与原图的一致性';

  const save = async () => {
    if (!main) return;
    if (d.productionReady === false && !window.confirm(`${d.qualityMessage ?? "这张图片未通过生产质量门禁"}\n\n仍要保存到本地吗？`)) return;
    try {
      const p = await saveImageAs(main, useSettings.getState().settings.save, { model: engineLabel });
      if (p) toast(`已保存 → ${p}`, "ok");
    } catch (e) {
      toast(errMsg(e), "err");
    }
  };

  return (
    <NodeShell
      id={id}
      title={engineLabel}
      icon={<IcUpscale size={17} />}
      status={d.status}
      error={d.error}
      selected={selected}
      width={mediaNodeWidth(dims, 330)}
      hideUpstream
      media
      headExtra={
        main ? (
          <>
            
            <button className="nt-btn" title="保存到本地" onClick={save}>
              <IcDownload size={14} /> 保存
            </button>
          </>
        ) : null
      }
    >
      <div className="mnode-body">
        {running ? (
          <div className="enh-running">
            <div className="enh-stage">{d.progress ?? "准备中…"}</div>
            <div className="enh-bar">
              <div className="enh-bar-fill" style={{ width: `${d.progressPct ?? 0}%` }} />
            </div>
            <div className="enh-pct">{d.progressPct === undefined ? '处理中…' : `${d.progressPct}%`}</div>
          </div>
        ) : main ? (
          <div className="media-main">
            <div className="image-result-preview" title={d.resultTestModel ? "测试服务商生成，未调用任何模型" : undefined}>
              <Thumb className="img-main" src={main} alt="" res />
              {d.resultTestModel ? <span className="res-badge" style={{ top: "var(--sp-2)", bottom: "auto", left: "var(--sp-2)", right: "auto", pointerEvents: "auto" }} title="测试服务商生成，未调用任何模型">测试</span> : null}
            </div>
            {modelResult ? <div className="enh-fidelity" title={modelFidelityHint}>{modelBadge}</div> : typeof d.fidelityScore === "number" ? (
              <div
                className={`enh-fidelity ${d.qualityGate ?? "passed"}`}
                title="缩回源尺寸的一致性评分；用于发现色偏、结构漂移和错误细节，不等同于主观锐度"
              >
                {d.qualityGate === "failed" ? "未通过" : d.qualityGate === "warning" ? "需检查" : "保真"} {d.fidelityScore}
              </div>
            ) : null}
          </div>
        ) : d.blockedReason ? (
          <div className="gen-empty enh-blocked" role="status"><IcUpscale size={24} /><span>{d.blockedReason}</span></div>
        ) : (
          <div className="gen-empty">
            <IcImage size={24} />
            <span>
              连接一张图片到左侧
              <br />
              选中后在底部面板点「增强」
            </span>
          </div>
        )}
        {!running && typeof data.agentSummary === "string" ? <p className="gp-hint">{data.agentSummary}</p> : null}
        {!running && (main || d.blockedReason || d.report) && (d.report || d.reportDetail) ? (
          <div className="enh-report enh-local-report" style={resultEngine === 'hybrid' ? { whiteSpace: 'normal', overflowWrap: 'anywhere' } : undefined} title={modelResult && !(d.reportDetail ?? d.report)?.includes(modelFidelityHint) ? `${d.reportDetail ?? d.report}\n${modelFidelityHint}` : d.reportDetail ?? d.report} aria-label={`${engineLabel}处理报告`}>
            {d.report ?? "处理报告 · 悬停查看"}
          </div>
        ) : null}
        {!running && main && d.hybridMaskPreview && resultEngine === 'hybrid' ? (
          <div className="enh-report nodrag nowheel">
            <NodeParamsPop title="分区放大 · 蒙版与回评" up trigger={({ toggle }) => <button className="nt-btn" onClick={toggle}>分区详情 · 查看蒙版</button>}>
              <div className="gp-sec-title">分区蒙版<span className="gp-hint">白：平面 · 矢量；黑：连续 · 像素</span></div>
              <img src={d.hybridMaskPreview} width={112} alt="分区蒙版：白色平面，黑色连续" style={{ maxWidth: '100%', maxHeight: '112px', objectFit: 'contain', height: 'auto', display: 'block', marginBottom: 'var(--sp-2)' }} />
              <div className="gp-foot" style={{ maxHeight: 'min(160px, 25vh)', overflowY: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', textAlign: 'left' }}>{d.reportDetail}</div>
            </NodeParamsPop>
          </div>
        ) : null}
      </div>
      <PortIn />
      <PortOut kind="image" />
    </NodeShell>
  );
});
