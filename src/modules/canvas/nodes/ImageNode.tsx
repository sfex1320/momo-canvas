import { lazy, memo, Suspense, useRef } from "react";
import "../sticker.css";
import type { NodeProps } from "@xyflow/react";
import { NodeShell, PortIn, PortOut } from "../NodeShell";
import { mediaNodeWidth } from "../../../core/imageInfo";
import { EditSurface } from "../EditSurface";
import { IcDownload, IcImage, IcUpload } from "../../../ui/icons";
import { useBoard } from "../../../core/stores/boardStore";
import { useSettings } from "../../../core/stores/settingsStore";
import { toast } from "../../../core/stores/uiStore";
import { fileToDataUrl, errMsg } from "../../../core/utils";
import { saveImageAs } from "../../../core/services/imageSaver";
import { useImageDims } from "../../../core/imageInfo";
import { Thumb } from "../../../ui/Thumb";
import type { ImageData } from "../../../core/types";

const SvgDrawTools = lazy(() => import("../SvgDrawTools"));

export const ImageNode = memo(function ImageNode({ id, data, selected }: NodeProps) {
  const d = data as ImageData & { svg?: string; result?: string; agentCapability?: string; report?: string; resultEngine?: string; svgDrawFacts?: { elementCount: number; byteLength: number; groups: string[] } };
  const drawnSvg = d.resultEngine === "svgDraw" && !!d.svg && d.src === d.result;
  const svgInfo = drawnSvg && d.svgDrawFacts ? `${d.report}；代码 ${(d.svgDrawFacts.byteLength / 1024).toFixed(1)} KB；分组：${d.svgDrawFacts.groups.join("、") || "无命名分组"}` : undefined;
  const upd = useBoard((s) => s.updateData);
  const fileRef = useRef<HTMLInputElement>(null);
  // 宽度随图片比例自适应（竖图窄、横图宽）
  const dims = useImageDims(d.src);
  // 分镜组切片：从所属组读「序号开关 + 本片在点击序中的位次」（原始值订阅，避免新引用）
  const storyIdx = useBoard((s) => {
    if (!d.storyTile) return -1;
    const me = s.nodes.find((n) => n.id === id);
    const g = me?.parentId ? s.nodes.find((n) => n.id === me.parentId) : undefined;
    const order = (g?.data as { storyOrder?: string[] } | undefined)?.storyOrder;
    return order ? order.indexOf(id) : -1;
  });
  const showOrder = useBoard((s) => {
    if (!d.storyTile) return false;
    const me = s.nodes.find((n) => n.id === id);
    const g = me?.parentId ? s.nodes.find((n) => n.id === me.parentId) : undefined;
    return !!(g?.data as { showOrder?: boolean } | undefined)?.showOrder;
  });

  const onFile = async (f?: File | null) => {
    if (!f) return;
    const src = await fileToDataUrl(f);
    upd(id, { src, name: f.name, status: "done", resultTestModel: undefined, svg: undefined, svgDrawFacts: undefined, resultEngine: undefined, report: undefined, reportDetail: undefined, backgroundRepair: undefined, blurSharpen: undefined });
  };

  const save = async () => {
    if (!d.src) return;
    try {
      const p = await saveImageAs(d.src, useSettings.getState().settings.save, { prompt: d.name });
      if (p) toast(`已保存 → ${p}`, "ok");
    } catch (e) {
      toast(errMsg(e), "err");
    }
  };

  return (
    <NodeShell
      id={id}
      title={d.name || "图片"}
      icon={<IcImage size={17} />}
      status={d.status}
      error={d.error}
      selected={selected}
      width={d.storyTile && d.tileSize ? d.tileSize.w : mediaNodeWidth(dims, 320)}
      media
      hideHead={!!d.storyTile}
      headExtra={
        d.src ? (
          <>
            
            <button className="nt-btn" title="替换图片" onClick={() => fileRef.current?.click()}>
              <IcUpload size={14} /> 替换
            </button>
            {drawnSvg ? <Suspense fallback={null}><SvgDrawTools src={d.src} name={d.name} /></Suspense> : <button className="nt-btn" title="保存到本地" onClick={save}>
              <IcDownload size={14} /> 保存
            </button>}
          </>
        ) : undefined
      }
    >
      <div className="mnode-body" title={[svgInfo, d.resultTestModel ? "测试服务商生成，未调用任何模型" : undefined, d.reportDetail].filter(Boolean).join("；") || undefined}>
        {d.src ? (
          <EditSurface id={id} src={d.src}>
            <div className="image-result-preview">
              <Thumb title={svgInfo} className="img-main" src={d.src} alt={d.name} res={!d.storyTile} style={d.storyTile && d.tileSize ? { height: d.tileSize.h, objectFit: "fill" } : !d.storyTile && dims ? { aspectRatio: `${dims.w} / ${dims.h}` } : undefined} />
              {d.resultTestModel ? <span className="res-badge" style={{ top: "var(--sp-2)", bottom: "auto", left: "var(--sp-2)", right: "auto", pointerEvents: "auto" }} title="测试服务商生成，未调用任何模型">测试</span> : null}
            </div>
          </EditSurface>
        ) : (
          <div
            className="img-empty"
            role="button"
            data-node-drag-surface
            tabIndex={0}
            // 不加 nodrag：空态占满节点体，加了会导致节点无处下手拖动；点击不位移时 onClick 照常触发
            onClick={() => fileRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileRef.current?.click();
              }
            }}
          >
            <IcImage size={26} />
            <span>
              点击导入图片
              <br />
              也可直接拖入 / Ctrl+V 粘贴
            </span>
          </div>
        )}
        {drawnSvg && <div className="gp-foot" title={svgInfo}>{d.report}</div>}
        {(d.backgroundRepair || d.blurSharpen) && <div className="gp-foot enh-local-report" title={d.reportDetail}>{d.report}</div>}
        {d.stickerSplit && <div className="gp-foot sticker-split-note" title={`${d.stickerSplit.background === "key" ? `本地去底 · 键色 ${d.stickerSplit.keyColor}` : "透明背景"}；透明占比 ${Math.round((d.stickerSplit.transparentRatio ?? 0) * 100)}%${d.caption ? `；配字「${d.caption.text}」；字体 ${d.caption.fontUsed}` : ""}`}>{d.stickerSplit.method === "object" ? "按对象拆分" : `按等分切开${d.stickerSplit.reason ? `：${d.stickerSplit.reason}` : ""}`}{d.caption ? " · 已配字" : ""}</div>}
        {d.storyTile && showOrder && storyIdx >= 0 ? <i className="tile-order">{storyIdx + 1}</i> : null}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      <PortOut kind="image" />
      {/* 分镜切片与平面总稿：输入口只作原图溯源展示。 */}
      {d.storyTile || d.planarSheet || d.caption || d.backgroundRepair || d.blurSharpen || d.resultEngine === "maskedTexture" || d.resultEngine === "svgDraw" || d.agentCapability === "svgDraw" ? <PortIn /> : null}
    </NodeShell>
  );
});
