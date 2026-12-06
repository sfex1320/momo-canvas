/**
 * 生成记录坞 — 本次会话所有生成结果的时间线
 */
import { useState, type ReactNode } from "react";
import { useReactFlow } from "@xyflow/react";
import { useUi, toast } from "../../core/stores/uiStore";
import { useSettings } from "../../core/stores/settingsStore";
import { saveImageAs, saveVideoAs } from "../../core/services/imageSaver";
import { copyImageToClipboard } from "../../core/services/imageClipboard";
import { errMsg } from "../../core/utils";
import { useAssets } from "../../core/stores/assetStore";
import { IcClose, IcCopy, IcDownload, IcEye, IcFit, IcGallery, IcLibrary, IcText } from "../../ui/icons";
import { Thumb } from "../../ui/Thumb";
import { VideoThumb } from "../../ui/VideoThumb";
import { ContextMenu } from "../canvas/ContextMenu";
import type { GalleryItem } from "../../core/types";

async function copyGalleryImage(src: string) {
  try {
    await copyImageToClipboard(src);
    toast("已复制原图 PNG", "ok");
  } catch (e) {
    toast(errMsg(e), "err");
  }
}

async function copyGalleryText(text: string) {
  try {
    if (!navigator.clipboard?.writeText) throw new Error("当前环境不支持文本剪贴板");
    await navigator.clipboard.writeText(text);
    toast("已复制提示词", "ok");
  } catch (e) {
    toast(`复制提示词失败：${errMsg(e)}`, "err");
  }
}

export function GalleryDock({
  workbenchContent,
  closing = false,
  forceMount = false,
}: {
  workbenchContent?: ReactNode;
  closing?: boolean;
  forceMount?: boolean;
}) {
  const open = useUi((s) => s.galleryOpen);
  const items = useUi((s) => s.gallery);
  const setOpen = useUi((s) => s.setGalleryOpen);
  const setLightbox = useUi((s) => s.setLightbox);
  const zen = useUi((s) => s.zen);
  const { fitView } = useReactFlow();
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);

  if ((!open && !forceMount) || zen) return null;

  const save = async (item: GalleryItem) => {
    try {
      const cfg = useSettings.getState().settings.save;
      const meta = { prompt: item.prompt, model: item.model };
      const p = item.kind === "video" ? await saveVideoAs(item.src, cfg, meta) : await saveImageAs(item.src, cfg, meta);
      if (p) toast(`已保存 → ${p}`, "ok");
    } catch (e) {
      toast(errMsg(e), "err");
    }
  };

  const locate = (nodeId?: string) => {
    if (!nodeId) return;
    void fitView({ nodes: [{ id: nodeId }], duration: 400, padding: 0.5, maxZoom: 1 });
  };
  const menuItem = menu ? items.find((item) => item.id === menu.id && item.kind === "image") : undefined;

  return (
    <>
      <div className={`gallery-dock glass${closing ? " is-closing" : ""}`} inert={closing}>
        <div className="gd-head">
          <IcGallery size={18} />
          {workbenchContent ? "结果" : "生成记录"}
          <span className="cnt">{items.length ? `${items.length} 条` : ""}</span>
          <button
            className="icon-btn"
            title="打开资产库（全部历史生成都在那里）"
            onClick={() => useAssets.getState().setOpen(true)}
          >
            <IcLibrary size={17} />
          </button>
          <button className="icon-btn" title="关闭" aria-label="关闭结果区" onClick={() => setOpen(false)}>
            <IcClose size={17} />
          </button>
        </div>
        {workbenchContent && <div className="wb-result-content">{workbenchContent}<h3>本次会话生成记录</h3></div>}
        <div className="gd-body">
          {items.length === 0 ? (
            <div className="gd-empty">
              还没有生成记录
              <br />
              画布上的每次生成都会汇集到这里
            </div>
          ) : (
            items.map((it) => (
              <div
                key={it.id}
                className="g-item"
                title={it.prompt}
                onClick={() => it.kind === "image" && setLightbox(it.src)}
                onContextMenu={(event) => {
                  if (it.kind !== "image") return;
                  event.preventDefault();
                  event.stopPropagation();
                  setMenu({ x: event.clientX, y: event.clientY, id: it.id });
                }}
              >
                {it.kind === "video" ? <VideoThumb src={it.src} /> : <Thumb src={it.src} alt="" />}
                {it.kind === "video" ? <span className="g-badge">视频</span> : null}
                <div className="g-acts" onClick={(e) => e.stopPropagation()}>
                  {it.kind === "image" ? (
                    <button className="icon-btn" title="复制原图 PNG" onClick={() => void copyGalleryImage(it.src)}>
                      <IcCopy size={15} />
                    </button>
                  ) : null}
                  {it.nodeId ? (
                    <button className="icon-btn" title="定位到节点" onClick={() => locate(it.nodeId)}>
                      <IcFit size={15} />
                    </button>
                  ) : null}
                  <button className="icon-btn" title="保存到本地" onClick={() => void save(it)}>
                    <IcDownload size={15} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
      {menu && menuItem ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            {
              label: "预览",
              icon: <IcEye size={14} />,
              onClick: () => setLightbox(menuItem.src, null, "image"),
            },
            { label: "复制图片", icon: <IcCopy size={14} />, onClick: () => void copyGalleryImage(menuItem.src) },
            ...(menuItem.prompt?.trim()
              ? [{ label: "复制提示词", icon: <IcText size={14} />, onClick: () => void copyGalleryText(menuItem.prompt!) }]
              : []),
            { label: "另存为…", icon: <IcDownload size={14} />, onClick: () => void save(menuItem) },
            ...(menuItem.nodeId
              ? [{ label: "定位节点", icon: <IcFit size={14} />, onClick: () => locate(menuItem.nodeId) }]
              : []),
          ]}
        />
      ) : null}
    </>
  );
}
