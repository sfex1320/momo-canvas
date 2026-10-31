import { runCurrentNode, runFlow } from "../../../core/runner";
import { memo, useEffect, useState } from "react";
import type { NodeProps } from "@xyflow/react";
import { mediaNodeWidth, NodeShell, PortIn, PortOut } from "../NodeShell";
import { EditSurface } from "../EditSurface";
import { IcPlay, IcCopy, IcDownload, IcFlow, IcLoading, IcRows } from "../../../ui/icons";
import { useBoard } from "../../../core/stores/boardStore";
import { useComfyTemplates } from "../../../core/stores/comfyStore";
import { useSettings } from "../../../core/stores/settingsStore";
import { toast, useUi } from "../../../core/stores/uiStore";
import { saveImageAs, saveVideoAs } from "../../../core/services/imageSaver";
import { buildImageEntries, COMFY_SLOT_NONE, effectiveParams, findVariant, recoverComfyImageUrl } from "../../../core/services/comfy";
import { loadComfyRuntime, useComfyRuntime } from "../../../core/comfyRuntime";
import { comfyFileFromView, comfyOutputRoots } from "../../../core/comfyOutput";
import { isTauri, errMsg } from "../../../core/utils";
import { Thumb } from "../../../ui/Thumb";
import { useImageDims } from "../../../core/imageInfo";
import { useVideoDims, VideoThumb } from "../../../ui/VideoThumb";
import { nodePreviewMedia } from "../../../core/nodePreview";
import type { ComfyData } from "../../../core/types";

export const ComfyNode = memo(function ComfyNode({ id, data, selected }: NodeProps) {
  const d = data as ComfyData;
  const upd = useBoard((s) => s.updateData);
  const templates = useComfyTemplates();
  const running = d.status === "running";
  const tpl = templates.find((t) => t.id === d.templateId);
  const variant = tpl ? findVariant(tpl, d.variantId) : undefined;
  const variantId = variant?.id;
  const needsVariant = !!tpl?.variants?.length && !variant;
  const output = nodePreviewMedia({type: "comfy", data: d});
  const main = output?.kind === "image" ? output.src : undefined;
  const images = (d.results ?? []).map((src, index) => ({src, index})).filter(({src}) => typeof src === "string" && !!src.trim());
  const videos = (d.videoResults ?? []).map((src, index) => ({src, index})).filter(({src}) => typeof src === "string" && !!src.trim());
  const video = output?.kind === "video" ? output.src : undefined;
  const hasMedia = !!(main || video);
  const imageDims = useImageDims(main), videoDims = useVideoDims(main ? undefined : video);
  const host = useSettings(s=>s.settings.comfy.host);
  const [recovering,setRecovering]=useState(false),[imageError,setImageError]=useState(''),[retry,setRetry]=useState(0);
  const [editingText, setEditingText] = useState(false);
  const [draftText, setDraftText] = useState(d.textOut ?? "");
  useEffect(() => { setDraftText(d.textOut ?? ""); setEditingText(false); }, [id, d.textOut]);
  useEffect(()=>{
    if(running||!main||!comfyFileFromView(main,host)){setRecovering(false);setImageError('');return;}
    const controller=new AbortController();let active=true;
    setRecovering(true);setImageError('');
    void (async()=>{
      if(isTauri)await loadComfyRuntime();
      const result=await recoverComfyImageUrl(host,main,isTauri?comfyOutputRoots(useComfyRuntime.getState()):[],controller.signal,true);
      if(!active)return;
      const current=useBoard.getState().nodes.find(node=>node.id===id)?.data as ComfyData|undefined;
      if(current?.status==='running'||!current?.results.includes(main)||current.templateId!==d.templateId||current.variantId!==d.variantId)return;
      const results=current.results.map(src=>src===main?result:src),complete=results.every(src=>!comfyFileFromView(src,host));
      upd(id,{results,...(complete&&current.error?.includes('回传')?{status:'done',error:undefined}:{})},{result:true});
    })().catch(error=>{if(active&&!controller.signal.aborted)setImageError(errMsg(error));}).finally(()=>{if(active)setRecovering(false);});
    return()=>{active=false;controller.abort();};
  },[id,main,host,running,retry,upd,d.templateId,d.variantId]);

  const save = async () => {
    if (!main && !video) return;
    try {
      const settings = useSettings.getState().settings.save;
      const p = main ? await saveImageAs(main, settings, { model: tpl?.name }) : await saveVideoAs(video!, settings, { model: tpl?.name });
      if (p) toast(`已保存 → ${p}`, "ok");
    } catch (e) {
      toast(errMsg(e), "err");
    }
  };

  return (
    <NodeShell
      id={id}
      title="ComfyUI 工作流"
      icon={<IcFlow size={17} />}
      status={d.status}
      error={d.error}
      selected={selected}
      width={mediaNodeWidth(main ? imageDims : videoDims, video && !main ? 340 : 330)}
      hideUpstream
      media={hasMedia}
      headExtra={<>
        <button className="nt-btn primary" disabled={running || !tpl} onClick={() => void runFlow(id)}><IcPlay size={14} />运行</button>
        <button className="nt-btn comfy-run-current" disabled={running || !tpl} title="只运行本节点，使用上游已有结果，不重新运行前面的节点" onClick={() => void runCurrentNode(id)}>仅本节点</button>
        {hasMedia ? (
          <span className="acts nodrag">
            <button className="icon-btn" title="保存到本地" aria-label="保存到本地" onClick={save}>
              <IcDownload size={17} />
            </button>
          </span>
        ) : null}
      </>}
    >
      <div className="mnode-body">
        {!hasMedia && (tpl ? (
          <>
          <div className="gen-sum" title="模板与参数在底部设置面板调整（选中本节点即弹出）">
            {tpl.name}
            {(() => {
              const eff = needsVariant ? [] : effectiveParams(tpl, variantId);
              const vName = variant?.name;
              const vTag = vName && vName !== "默认" ? ` · ${vName}` : "";
              const branchParams = (variantId ? d.paramsByVariant?.[variantId] : undefined) ?? d.params ?? {};
              return eff.length ? `${vTag} · ${Object.keys(branchParams).length}/${eff.length} 参数已调` : vTag;
            })()}
          </div>
          {(() => {
            // 输入映射徽章：一眼看出哪张图被精确指定到了哪个入口（∅ = 明确不给图）
            if (needsVariant) return null;
            const map = d.imageSlotMap ?? {};
            const mapped = buildImageEntries(tpl, variantId).filter((e) => e.key in map);
            if (!mapped.length) return null;
            return (
              <div className="comfy-slot-badges nodrag" title="输入映射：已精确指定这些入口的图（在底部「输入映射」里调整）">
                {mapped.map((e) => (
                  <span key={e.key} className="comfy-slot-badge" title={`入口 ${e.label}（${e.key}）`}>
                    {e.label.slice(0, 8)} {map[e.key] === COMFY_SLOT_NONE ? "∅" : "✓"}
                  </span>
                ))}
              </div>
            );
          })()}
          </>
        ) : (
          <div className="hint" style={{ fontSize: 12.5, color: "var(--text-3)", lineHeight: 1.6 }}>
            选中本节点，在底部设置面板选择工作流模板并调整参数
          </div>
        ))}

        {running ? <div className={hasMedia ? "skeleton" : undefined}>
          <div className="progress-line">
            <IcLoading size={14} />
            {d.progress || "正在运行工作流…"}
            {d.progressPct !== undefined ? <b className="pl-pct">{d.progressPct}%</b> : null}
          </div>
        {d.progressPct !== undefined ? (
          <div className="progress-bar" title={`${d.progressPct}%`}>
            <i style={{ width: `${d.progressPct}%` }} />
          </div>
        ) : null}</div> : null}
        {main && !running ? (
          <div className="media-main">
            {recovering?<div className="comfy-image-state" role="status"><IcLoading size={15}/>正在读取已生成图片…</div>:imageError?<div className="comfy-image-state" role="alert"><span>{imageError}</span><button className="btn sm" onClick={()=>setRetry(value=>value+1)}>重新读取图片</button></div>:<div key={retry} className="comfy-result-preview" onErrorCapture={()=>setImageError('生成图片加载失败，可重新读取已有结果，无需重新生成。')}><EditSurface id={id} src={main}>
              <Thumb className="img-main" src={main} alt="" res />
            </EditSurface></div>}
            {images.length > 1 ? (
              <div className="media-thumbs nodrag">
                {images.map(({src, index}) => (
                  <Thumb
                    key={index}
                    src={src}
                    className={src === main ? "on" : ""}
                    onClick={() => upd(id, { picked: index })}
                    alt=""
                  />
                ))}
                <button
                  className="icon-btn"
                  title={`对比视图：${images.length} 张并排挑图`}
                  aria-label="对比视图"
                  onClick={() => useUi.getState().setLightboxList(images.map(({src}) => src))}
                >
                  <IcRows size={13} />
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
        {!main && video && !running ? (
          <div className="media-main">
            <VideoThumb className="img-main" previewOnClick={false} src={video} />
            {videos.length > 1 ? <div className="media-thumbs nodrag">
              {videos.map(({src, index}) => <VideoThumb key={index} src={src} className={src === video ? "on" : ""} onClick={() => upd(id, { picked: index })} />)}
            </div> : null}
          </div>
        ) : null}
        {!hasMedia && d.textOut && !running ? (
          <details className="comfy-textout nodrag" open><summary>文字输出{d.textOutEdited ? " · 已手动修改" : ""}</summary>
            {editingText ? <textarea className="textarea nodrag nowheel comfy-textout-editor" aria-label="编辑文字输出" value={draftText} onChange={(event) => setDraftText(event.target.value)} /> : <pre>{d.textOut}</pre>}
            <div className="comfy-textout-actions">
              {editingText ? <>
                <button className="btn sm" disabled={!draftText.trim()} onClick={() => { upd(id, { textOut: draftText, textOutEdited: true }, { commit: true }); setEditingText(false); }}>保存文字</button>
                <button className="btn sm" onClick={() => { setDraftText(d.textOut ?? ""); setEditingText(false); }}>取消</button>
              </> : <>
                <button className="btn sm" title="修改保存后，下游可直接使用这段文字；运行本节点会重新生成并覆盖它" onClick={() => { setDraftText(d.textOut ?? ""); setEditingText(true); }}>编辑文字</button>
                <button
                  className="btn sm"
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(d.textOut!)
                      .then(() => toast("已复制文本 ✓", "ok"))
                      .catch(() => toast("复制失败，请手动选择文本复制", "err"))
                  }
                ><IcCopy size={14} /> 复制文本输出</button>
              </>}
            </div>
          </details>
        ) : null}
      </div>
      <PortIn />
      {/* 与 outPortType 同构：只出视频→视频口；只出文本（Qwen 文本工作流等）→ 文本口；有图或混合→图片口 */}
      <PortOut kind={d.videoResults?.length && !d.results?.length ? "video" : !d.results?.length && !d.videoResults?.length && d.textOut?.trim() ? "text" : "image"} />
    </NodeShell>
  );
});

export { ParamField } from '../../comfy/ComfyParamField';
