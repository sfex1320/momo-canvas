/**
 * 生成图像 — LibLib 式精简节点：画布上只留结果图；
 * 提示词/参考图 @ 引用/模型/尺寸等全部在选中后的底部生成面板里编辑。
 */
import { memo } from "react";
import type { NodeProps } from "@xyflow/react";
import { mediaNodeWidth, NodeShell, PortIn, PortOut } from "../NodeShell";
import { EditSurface } from "../EditSurface";
import { IcDownload, IcImage, IcLoading, IcSparkles } from "../../../ui/icons";
import { useBoard } from "../../../core/stores/boardStore";
import { resolveModelCard, useSettings } from "../../../core/stores/settingsStore";
import { toast, useUi } from "../../../core/stores/uiStore";
import { runFlow } from "../../../core/runner";
import { saveImageAs } from "../../../core/services/imageSaver";
import { errMsg } from "../../../core/utils";
import { useImageDims } from "../../../core/imageInfo";
import { Thumb } from "../../../ui/Thumb";
import { ResultThumbStrip } from "./ResultThumbStrip";
import type { ImageGenData } from "../../../core/types";

export const ImageGenNode = memo(function ImageGenNode({ id, data, selected }: NodeProps) {
  const d = data as ImageGenData;
  const upd = useBoard((s) => s.updateData);
  const running = d.status === "running";
  const main = d.results?.[d.picked ?? 0];
  const diagnostic = d.resultDiagnostics?.[d.picked ?? 0];
  const timing = diagnostic?.timing;
  const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
  const timingTitle = timing ? [
    `准备参考图与请求 ${seconds(timing.prepareMs)}`,
    `${timing.attempts === undefined ? "等待生成通道" : "发起请求至响应头"} ${seconds(timing.requestMs)}`,
    ...(timing.bodyMs > 0 ? [`读取并解析响应 ${seconds(timing.bodyMs)}`] : []),
    ...(timing.largestBody ? [
      `最大响应 ${(timing.largestBody.bytes / 1048576).toFixed(2)} MiB · 接收 ${seconds(timing.largestBody.streamMs)} · JSON 解析 ${seconds(timing.largestBody.parseMs)}`,
      `首块等待 ${seconds(timing.largestBody.firstChunkMs)} · ${timing.largestBody.chunks} 块 · 最长块间等待 ${seconds(timing.largestBody.maxGapMs)}`,
    ] : []),
    ...(timing.pollMs !== undefined ? [`轮询 ${seconds(timing.pollMs)}`] : []),
    ...(timing.downloadMs !== undefined ? [`下载 ${seconds(timing.downloadMs)}`] : []),
    ...(timing.postMs !== undefined ? [`本地处理 ${seconds(timing.postMs)}`] : []),
  ].join(" · ") : undefined;
  const alphaFailed = diagnostic?.alpha?.requested && diagnostic.alpha.transparentFraction === 0;
  // 宽度随结果图比例自适应（竖图窄、横图宽）
  const dims = useImageDims(main);
  const nodeWidth = mediaNodeWidth(dims, 330);

  const save = async () => {
    if (!main) return;
    try {
      let model: string | undefined;
      try {
        model = resolveModelCard("image", d.modelId).model;
      } catch {
        /* 未配置模型时仅影响文件命名 */
      }
      const p = await saveImageAs(main, useSettings.getState().settings.save, { prompt: d.prompt, model });
      if (p) toast(`已保存 → ${p}`, "ok");
    } catch (e) {
      toast(errMsg(e), "err");
    }
  };

  return (
    <NodeShell
      id={id}
      title="生成图像"
      icon={<IcSparkles size={17} />}
      status={d.status}
      error={d.error}
      selected={selected}
      width={nodeWidth}
      hideUpstream
      media
      headExtra={
        <>
          <button className="nt-btn primary" disabled={running} title="生成（上游未运行的节点会按依赖顺序先自动运行）" onClick={() => void runFlow(id)}>
            {running ? <IcLoading size={14} /> : <IcSparkles size={14} />}
            {running ? "生成中" : "生成"}
          </button>
          {main ? (
            <>
              
              <button className="nt-btn" title="保存到本地" onClick={save}>
                <IcDownload size={14} /> 保存
              </button>
            </>
          ) : null}
        </>
      }
    >
      <div className="mnode-body">
        {running ? (
          <div className="skeleton">
            <span>{d.progress??"正在绘制…"}</span>
          </div>
        ) : main ? (
          <div className="media-main">
            <EditSurface id={id} src={main}>
              <div className="image-result-preview">
                <Thumb className="img-main" src={main} alt="" res title={[d.resultTestModel ? "测试服务商生成，未调用任何模型" : undefined, timingTitle].filter(Boolean).join("；") || undefined} />
                {d.resultTestModel ? <span className="res-badge" style={{ top: "var(--sp-2)", bottom: "auto", left: "var(--sp-2)", right: "auto", pointerEvents: "auto" }} title="测试服务商生成，未调用任何模型">测试</span> : null}
                {alphaFailed ? <span className="res-badge image-alpha-warning" title="请求了透明背景，但返回图片的采样中没有透明像素；可能是中转站未转发该参数">透明未生效</span> : null}
              </div>
            </EditSurface>
            <ResultThumbStrip results={d.results} picked={d.picked} nodeWidth={nodeWidth}
              onPick={picked => upd(id, { picked })}
              onCompare={() => { const ui = useUi.getState(); ui.setLightbox(main); ui.setLightboxList(d.results); }} />
          </div>
        ) : (
          <div className="gen-empty">
            <IcImage size={24} />
            <span>选中节点，在底部面板输入提示词</span>
          </div>
        )}
      </div>
      <PortIn />
      <PortOut kind="image" />
    </NodeShell>
  );
});
