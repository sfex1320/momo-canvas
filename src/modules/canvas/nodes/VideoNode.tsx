/**
 * 视频源节点 — 与图片节点对等的本地视频载体：
 * 导入/拖入的视频先落进资产库（磁盘文件），节点存 asset: URL，重启依然有效；
 * 下游可接取帧/取段/拼接/生成视频（参考视频）/ComfyUI。
 */
import { memo, useRef } from "react";
import type { NodeProps } from "@xyflow/react";
import { mediaNodeWidth, NodeShell, PortOut } from "../NodeShell";
import { IcDownload, IcUpload, IcVideo } from "../../../ui/icons";
import { useBoard } from "../../../core/stores/boardStore";
import { useSettings } from "../../../core/stores/settingsStore";
import { toast } from "../../../core/stores/uiStore";
import { useAssets } from "../../../core/stores/assetStore";
import { assetUrl } from "../../../core/services/assetFiles";
import { saveVideoAs } from "../../../core/services/imageSaver";
import { videoDuration } from "../../../core/videoEdit";
import { errMsg } from "../../../core/utils";
import { useVideoDims, VideoThumb } from "../../../ui/VideoThumb";
import type { VideoData } from "../../../core/types";

/** 导入视频文件：进资产库拿到持久路径 → 返回可播放 URL 与时长 */
export async function importVideoFile(f: File): Promise<{ src: string; dur: number }> {
  const item = await useAssets.getState().importFileGetItem(f);
  if (!item) throw new Error("视频导入失败：无法写入资产库");
  const src = assetUrl(item.path);
  return { src, dur: await videoDuration(src) };
}

export const VideoNode = memo(function VideoNode({ id, data, selected }: NodeProps) {
  const d = data as VideoData;
  const upd = useBoard((s) => s.updateData);
  const fileRef = useRef<HTMLInputElement>(null);
  // 宽度随视频比例自适应（竖屏窄、横屏宽）
  const dims = useVideoDims(d.src);

  const onFile = async (f?: File | null) => {
    if (!f) return;
    upd(id, { status: "running", error: undefined });
    try {
      const { src, dur } = await importVideoFile(f);
      upd(id, { src, dur, name: f.name, status: "done", resultTestModel: undefined });
    } catch (e) {
      upd(id, { status: "error", error: errMsg(e) });
    }
  };

  const save = async () => {
    if (!d.src) return;
    try {
      const p = await saveVideoAs(d.src, useSettings.getState().settings.save, { prompt: d.name });
      if (p) toast(`已保存 → ${p}`, "ok");
    } catch (e) {
      toast(errMsg(e), "err");
    }
  };

  return (
    <NodeShell
      id={id}
      title={d.name || "视频"}
      icon={<IcVideo size={17} />}
      status={d.status}
      error={d.error}
      selected={selected}
      width={mediaNodeWidth(dims, 340)}
      media
      headExtra={
        d.src ? (
          <>
            
            <button className="nt-btn" title="替换视频" onClick={() => fileRef.current?.click()}>
              <IcUpload size={14} /> 替换
            </button>
            <button className="nt-btn" title="保存到本地" onClick={save}>
              <IcDownload size={14} /> 保存
            </button>
          </>
        ) : undefined
      }
    >
      <div className="mnode-body">
        {d.src ? (
          <div className="image-result-preview" title={d.resultTestModel ? "测试服务商生成，未调用任何模型" : undefined}>
            <VideoThumb className="img-main" previewOnClick={false} src={d.src} />
            {d.resultTestModel ? <span className="res-badge" style={{ top: "var(--sp-2)", bottom: "auto", left: "var(--sp-2)", right: "auto", pointerEvents: "auto" }} title="测试服务商生成，未调用任何模型">测试</span> : null}
          </div>
        ) : d.status === "running" ? (
          /* 导入中：status 已 running 但 src 未写入，不能继续显示「点击导入视频」空态 */
          <div className="skeleton">
            <span>正在导入视频…</span>
          </div>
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
            <IcVideo size={26} />
            <span>
              点击导入视频
              <br />
              也可直接把视频文件拖入画布
            </span>
          </div>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="video/*,.mp4,.webm,.mov,.mkv,.m4v"
          hidden
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      <PortOut kind="video" />
    </NodeShell>
  );
});
