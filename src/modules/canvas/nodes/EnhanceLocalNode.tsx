/**
 * 超清放大节点 — 本地 / VOSR / SeedVR2 / 矢量 / 分区 / 模型重绘（非破坏：输出是新资产，原图不动）
 *
 * 输入：image（上游图片）；输出：image（放大后的新资产）。
 * 节点本体内置「原图超清 vs 更多细节（0–100%）」双语义档位与 2x/4x 快捷栏，并与底部面板（EditPanels.tsx）双向同步；
 * 运行由 runner.runEnhanceLocal 按方式分支；节点展示阶段、筛查原因和处理报告。
 */
import { memo } from "react";
import type { NodeProps } from "@xyflow/react";
import { mediaNodeWidth, NodeShell, PortIn, PortOut } from "../NodeShell";
import { IcDownload, IcImage, IcUpscale } from "../../../ui/icons";
import { toast } from "../../../core/stores/uiStore";
import { useBoard } from "../../../core/stores/boardStore";
import { saveImageAs } from "../../../core/services/imageSaver";
import { useSettings } from "../../../core/stores/settingsStore";
import { errMsg } from "../../../core/utils";
import { useImageDims } from "../../../core/imageInfo";
import { Thumb } from "../../../ui/Thumb";
import { NodeParamsPop } from "../../../ui/NodeParamsPop";
import type { EnhanceLocalData } from "../../../core/types";
import { ENHANCE_ENGINES, isEnhanceEngineRetired } from "../../../core/types";
import {
  formatDetailWeightPercent,
  normalizeDetailWeight,
  resolveUpscaleExecutionPlan,
  type UpscaleCapabilities,
  type UpscaleExecutionPlan,
  type UpscaleSemanticMode,
} from "../../../core/upscaleModes";

/** 节点级双语义超分扩展字段（向后兼容旧 EnhanceLocalData） */
export type EnhanceUpscaleNodeFields = {
  upscaleSemanticMode?: UpscaleSemanticMode;
  detailWeight?: number;
  upscaleScale?: 2 | 4;
};

/** 探测当前设置与节点状态下的超分引擎能力快照 */
export function detectNodeUpscaleCapabilities(
  d: Partial<EnhanceLocalData>,
  settingsState?: ReturnType<typeof useSettings.getState>,
): UpscaleCapabilities {
  const st = settingsState ?? useSettings.getState();
  const providers = st?.settings?.models?.providers ?? [];
  const hasModelRedraw = providers.some((p) => Boolean(p?.models?.image?.models?.length));
  return {
    hasLocalSr: true,
    hasVosr: d.engine === "vosr",
    hasModelRedraw,
  };
}

/** 从节点数据读取归一化的双语义档位、倍率、细节权重与执行计划摘要 */
export function readEnhanceNodeUpscaleState(
  d: Partial<EnhanceLocalData> & EnhanceUpscaleNodeFields,
  caps?: UpscaleCapabilities,
): {
  mode: UpscaleSemanticMode;
  scale: 2 | 4;
  detailWeight: number;
  plan: UpscaleExecutionPlan;
} {
  const mode: UpscaleSemanticMode =
    d.upscaleSemanticMode === "fidelity-hd" || d.upscaleSemanticMode === "more-detail"
      ? d.upscaleSemanticMode
      : d.engine === "vosr" || d.engine === "model" || (typeof d.detailStrength === "number" && d.detailStrength > 0)
        ? "more-detail"
        : "fidelity-hd";

  const scale: 2 | 4 =
    d.upscaleScale === 2 || d.upscaleScale === 4
      ? d.upscaleScale
      : typeof d.target === "object" &&
          d.target !== null &&
          "longEdge" in d.target &&
          typeof d.target.longEdge === "number" &&
          d.target.longEdge <= 2560
        ? 2
        : 4;

  const rememberedWeight =
    typeof d.detailWeight === "number" && Number.isFinite(d.detailWeight)
      ? normalizeDetailWeight(d.detailWeight)
      : typeof d.detailStrength === "number" && d.detailStrength > 0
        ? normalizeDetailWeight(d.detailStrength)
        : 0.5;

  const effectiveCaps = caps ?? detectNodeUpscaleCapabilities(d);
  const plan = resolveUpscaleExecutionPlan(
    {
      mode,
      scale,
      detailWeight: mode === "more-detail" ? rememberedWeight : 0,
    },
    effectiveCaps,
  );

  return {
    mode,
    scale,
    detailWeight: rememberedWeight,
    plan,
  };
}

/** 构建切换双档位、倍率或调节细节滑杆时写回节点的同步补丁 */
export function buildEnhanceNodeUpscalePatch(
  current: Partial<EnhanceLocalData> & EnhanceUpscaleNodeFields,
  next: { mode?: UpscaleSemanticMode; scale?: 2 | 4; detailWeight?: number },
  caps?: UpscaleCapabilities,
): Record<string, unknown> {
  const prev = readEnhanceNodeUpscaleState(current, caps);
  const mode = next.mode ?? prev.mode;
  const scale = next.scale ?? prev.scale;
  const weight = next.detailWeight !== undefined ? normalizeDetailWeight(next.detailWeight) : prev.detailWeight;
  const effectiveCaps = caps ?? detectNodeUpscaleCapabilities(current);
  const plan = resolveUpscaleExecutionPlan(
    {
      mode,
      scale,
      detailWeight: mode === "more-detail" ? weight : 0,
    },
    effectiveCaps,
  );

  const target: EnhanceLocalData["target"] =
    next.scale !== undefined
      ? scale === 2
        ? { longEdge: 2048 }
        : "4k"
      : current.target ?? (scale === 2 ? { longEdge: 2048 } : "4k");

  return {
    upscaleSemanticMode: plan.mode,
    upscaleScale: plan.scale,
    detailWeight: weight,
    detailStrength: plan.mode === "more-detail" ? Math.round(weight * 100) : 0,
    engine: plan.engine,
    target,
    ...(plan.engine === "vosr" ? { skinTexture: plan.skinDetailPreset } : {}),
  };
}

export const EnhanceLocalNode = memo(function EnhanceLocalNode({ id, data, selected }: NodeProps) {
  const d = data as EnhanceLocalData & EnhanceUpscaleNodeFields;
  const running = d.status === "running";
  const main = d.result;
  const dims = useImageDims(main);
  const upscaleState = readEnhanceNodeUpscaleState(d);
  const applyUpscaleChange = (next: { mode?: UpscaleSemanticMode; scale?: 2 | 4; detailWeight?: number }) => {
    useBoard.getState().updateData(id, buildEnhanceNodeUpscalePatch(d, next));
  };
  const engineLabel = ENHANCE_ENGINES.find(engine => engine.value === (d.engine ?? 'local'))?.label ?? '本地放大';
  const resultEngine = d.resultEngine ?? d.engine;
  const modelResult = resultEngine === 'model';
  const skin = resultEngine === 'vosr' ? d.skinTextureResult : undefined;
  const vosrBadge = skin?.applied ? `VOSR 超分 · 皮肤质感 ${skin.tier === 'light' ? '轻' : '中'}` : 'VOSR 超分';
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
      title={isEnhanceEngineRetired(d.engine) ? `${engineLabel}（已下架）` : engineLabel}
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
        {!running ? (
          <div
            className="enh-upscale-toolbar nodrag nowheel momo-node-control"
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "6px",
              padding: "6px 8px",
              marginBottom: "6px",
              borderRadius: "var(--r-md)",
              background: "var(--input-bg)",
              border: "1px solid var(--panel-border)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px", flexWrap: "wrap" }}>
              <div
                role="group"
                aria-label="超分语义档位"
                style={{
                  display: "inline-flex",
                  gap: "2px",
                  padding: "2px",
                  borderRadius: "var(--r-full)",
                  background: "var(--bg-canvas)",
                }}
              >
                <button
                  type="button"
                  aria-pressed={upscaleState.mode === "fidelity-hd"}
                  title="严格保真：优先走本地免额 PULSE v0.4.1，零幻觉保留文字与色块"
                  onClick={() => applyUpscaleChange({ mode: "fidelity-hd" })}
                  style={{
                    height: "22px",
                    padding: "0 9px",
                    borderRadius: "var(--r-full)",
                    border: 0,
                    fontSize: "11.5px",
                    fontWeight: 600,
                    cursor: "pointer",
                    background: upscaleState.mode === "fidelity-hd" ? "var(--panel-solid)" : "transparent",
                    color: upscaleState.mode === "fidelity-hd" ? "var(--text-1)" : "var(--text-3)",
                  }}
                >
                  原图超清
                </button>
                <button
                  type="button"
                  aria-pressed={upscaleState.mode === "more-detail"}
                  title="更多细节：按细节权重补充受控纹理细节"
                  onClick={() => applyUpscaleChange({ mode: "more-detail" })}
                  style={{
                    height: "22px",
                    padding: "0 9px",
                    borderRadius: "var(--r-full)",
                    border: 0,
                    fontSize: "11.5px",
                    fontWeight: 600,
                    cursor: "pointer",
                    background: upscaleState.mode === "more-detail" ? "var(--panel-solid)" : "transparent",
                    color: upscaleState.mode === "more-detail" ? "var(--accent)" : "var(--text-3)",
                  }}
                >
                  更多细节
                </button>
              </div>
              <div
                role="group"
                aria-label="超分倍率"
                style={{
                  display: "inline-flex",
                  gap: "2px",
                  padding: "2px",
                  borderRadius: "var(--r-full)",
                  background: "var(--bg-canvas)",
                }}
              >
                {([2, 4] as const).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    aria-pressed={upscaleState.scale === sc}
                    title={`切换为 ${sc}x 超分倍率`}
                    onClick={() => applyUpscaleChange({ scale: sc })}
                    style={{
                      height: "22px",
                      padding: "0 8px",
                      borderRadius: "var(--r-full)",
                      border: 0,
                      fontSize: "11.5px",
                      fontWeight: 600,
                      cursor: "pointer",
                      background: upscaleState.scale === sc ? "var(--panel-solid)" : "transparent",
                      color: upscaleState.scale === sc ? "var(--text-1)" : "var(--text-3)",
                    }}
                  >
                    {`${sc}x`}
                  </button>
                ))}
              </div>
            </div>
            {upscaleState.mode === "more-detail" ? (
              <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "0 2px" }}>
                <span style={{ fontSize: "11px", color: "var(--text-3)", flex: "none" }}>细节权重</span>
                <input
                  type="range"
                  className="nodrag nowheel"
                  aria-label="细节权重"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(upscaleState.detailWeight * 100)}
                  onChange={(e) => applyUpscaleChange({ detailWeight: Number(e.target.value) })}
                  style={{ flex: 1, minWidth: 0, accentColor: "var(--accent)", cursor: "pointer" }}
                />
                <span style={{ fontSize: "11px", fontWeight: 600, color: "var(--text-1)", minWidth: "32px", textAlign: "right" }}>
                  {formatDetailWeightPercent(upscaleState.detailWeight)}
                </span>
              </div>
            ) : null}
            <div
              className="enh-upscale-summary"
              data-upscale-summary={upscaleState.plan.summaryLabel}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                fontSize: "11px",
                color: "var(--text-2)",
                padding: "0 2px",
              }}
            >
              <span>{upscaleState.plan.summaryLabel}</span>
              <span style={{ color: "var(--text-3)" }}>
                {upscaleState.mode === "fidelity-hd" ? "严格保真 · PULSE" : "受控纹理增强"}
              </span>
            </div>
          </div>
        ) : null}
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
            {resultEngine === 'vosr' ? <div className="enh-fidelity" title={d.reportDetail}>{vosrBadge}</div> : modelResult ? <div className="enh-fidelity" title={modelFidelityHint}>{modelBadge}</div> : typeof d.fidelityScore === "number" ? (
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
        {!running && main && skin ? <div className="enh-report nowheel">
          <NodeParamsPop title="皮肤质感 · 局部对照与数值" up layerClassName="skin-detail-pop"
            trigger={({ toggle }) => <button className="nt-btn" onClick={toggle}>质感详情 · 局部对照</button>}>
            <div className="gp-sec-title">{skin.applied ? `已应用${skin.tier === 'light' ? '轻' : '中'}档` : '未应用'}<span className="gp-hint">{skin.message}</span></div>
            {skin.preview ? <div className="skin-compare">
              <figure><img src={skin.preview.before} alt="质感处理前，同一人脸裁片" /><figcaption>VOSR 底图</figcaption></figure>
              <figure><img src={skin.preview.after} alt="质感处理后，同一人脸裁片" /><figcaption>皮肤质感后</figcaption></figure>
            </div> : <p className="gp-hint">{skin.previewMessage ?? '未生成局部对照'}</p>}
            <div className="gp-foot">强度 {skin.amount} · 增益 {skin.textureGain} · 限幅 ±{skin.residualCap}<br />
              {skin.metricsAvailable === false ? <>原生步骤未返回统计与分步耗时</> : <>人脸 {skin.faceCount} · 皮肤像素 {skin.skinPixels}<br />
              高频 RMS {skin.lumaHfRmsBefore.toFixed(3)} → {skin.lumaHfRmsAfter.toFixed(3)}</>}</div>
            <div className="gp-foot">小图是同一可信脸框的缩略对照，RMS 增加也可能是颗粒增加；请结合原尺寸预览判断。</div>
            <div className="gp-foot skin-detail-text">{d.reportDetail}</div>
          </NodeParamsPop>
        </div> : null}
      </div>
      <PortIn />
      <PortOut kind="image" />
    </NodeShell>
  );
});
