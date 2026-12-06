/**
 * 导演台节点 — 项目级复合节点
 *  - 卡片只显示项目名、目标时长、完成度占位和「进入导演台」按钮
 *  - 新建节点时自动创建对应项目（directorStore）
 *  - director 不加入 RUNNERS（避免「全部运行」意外触发整集生成）
 *  - 有 outputUrl 时输出视频，否则不向下游传值
 *  - 上游接入的图片显示为有序缩略图条（顺序 = 生成时喂给模型的顺序），并自动同步进项目素材槽
 *
 * 详见《MOMO导演台节点-产品与技术方案.md》§6.1。
 */
import { memo, useEffect, useMemo, useState } from "react";
import type { NodeProps } from "@xyflow/react";
import { NodeShell, PortIn, PortOut } from "../NodeShell";
import { directorDropKind, acceptDirectorDrop } from '../../director/projectDrop';
import { IcFilmFrame, IcLoading, IcMusic } from "../../../ui/icons";
import { useBoard } from "../../../core/stores/boardStore";
import {useBoardInputVersion} from '../../../core/stores/boardSelectors';
import { useDirector, reconcileDirectorOutput } from "../../../core/stores/directorStore";
import { useAssets } from "../../../core/stores/assetStore";
import { toast, useUi } from "../../../core/stores/uiStore";
import { collectUpstream } from "../../../core/runner";
import { syncRefSlots, hashDataUrl } from "../../../core/directorRefs";
import { openStoryboardCutNode } from "../../../core/storyboardHandoff";
import { errMsg } from "../../../core/utils";
import { assetUrl } from "../../../core/services/assetFiles";
import { Thumb } from "../../../ui/Thumb";
import { VideoThumb } from "../../../ui/VideoThumb";
import type { DirectorData } from "../../../core/types";

export const DirectorNode = memo(function DirectorNode({ id, data, selected }: NodeProps) {
  const d = data as DirectorData;
  const previz = d.entry === "previz";
  const editing = d.entry === "edit";
  const [dropHot,setDropHot]=useState(false);
  const [next,setNext]=useState<{projectId:string;type:"scripts"|"media"}>();
  const upd = useBoard((s) => s.updateData);
  const boardId = useBoard((s) => s.activeId);
  const inputVersion = useBoardInputVersion(useBoard,id);
  const edges = useBoard((s) => s.edges);
  const createProject = useDirector((s) => s.createProject);
  const project = useDirector((s) => s.projects.find((p) => p.id === d.projectId));
  const setDirectorOpen = useUi((s) => s.setDirectorOpen);
  const assets = useAssets((s) => s.items);

  // 新建节点时自动创建项目（projectId 为空触发一次）
  useEffect(() => {
    if (!d.projectId) {
      const p = createProject(id, boardId, previz ? "3D 预演" : "未命名项目");
      upd(id, { projectId: p.id });
    }
  }, [d.projectId, id, boardId, createProject, upd, previz]);

  // 已保存的旧失效项目可能仍有成片指针；只核对本节点已证明的stale输出。
  useEffect(() => {
    if (project && project.nodeId === id && project.boardId === boardId && d.outputUrl && !project.exportAssetId) {
      void reconcileDirectorOutput(project.id).catch(e => console.warn("[导演台] 旧成片指针核对失败", e));
    }
  }, [project?.id, project?.nodeId, project?.boardId, project?.exportAssetId, project?.deliveries, d.outputUrl, id, boardId, assets]);

  // 上游接入的素材（端口统一，任意图片/视频/音频节点都能连进来当参考）
  const upstreamMedia = useMemo(() => collectUpstream(id), [id, inputVersion, edges]);
  // 内容指纹签名：只有素材内容真的变了才触发同步（collectUpstream 每次返回新数组，不能按引用比较）
  const upstreamSig = useMemo(
    () => [...upstreamMedia.images, ...upstreamMedia.videos, ...upstreamMedia.audios].map(hashDataUrl).join("|"),
    [upstreamMedia],
  );
  useEffect(() => {
    if (d.projectId) void syncRefSlots(d.projectId, upstreamMedia);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.projectId, upstreamSig]);

  // 参考图缩略图条：按 globalSlots 顺序（= 导演台里调整后的生效顺序）展示
  const refThumbs = useMemo(() => {
    const ids = (project?.globalSlots ?? []).flatMap((s) => s.assetIds);
    return ids
      .map((aid) => assets.find((a) => a.id === aid))
      .filter((a): a is NonNullable<typeof a> => !!a)
      .map((a) => ({ id:a.id,name:a.name,kind:a.kind,src:(a.thumb||a.kind==="image")?assetUrl(a.thumb||a.path):undefined }));
  }, [project?.globalSlots, assets]);

  const enter = () => {
    if (d.projectId) {
      if (editing) {
        void openStoryboardCutNode(boardId, id).catch(error => toast(errMsg(error), "err"));
        return;
      }
      if(next?.projectId===d.projectId && project){
        const station=next.type==="scripts" || !project.scenes.some(sc=>sc.segments.length) ? "scripts" : "h3";
        useDirector.getState().updateProject(project.id,{studioUi:{...project.studioUi,station}});
        setNext(undefined);
      }
      useUi.setState({ directorNodeId: id, directorProjectId: d.projectId });
      setDirectorOpen(true);
    }
  };

  const fmtDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  // 是否视频成片只看 outputUrl（cover 实际是 poster 图 data:image/webp，原 data:video 判断恒 false）
  const isVideo = !!d.outputUrl && (d.outputUrl.startsWith("blob:") || d.outputUrl.startsWith("data:video"));

  return (
    <NodeShell
      id={id}
      title={previz ? "3D 预演" : editing ? "剪辑时间线" : "导演台"}
      icon={<IcFilmFrame size={17} />}
      status={d.status}
      error={d.error}
      selected={selected}
      width={360}
      dropTarget={{
        onDragOver(e){
          if(!d.projectId||!directorDropKind(e.dataTransfer))return;
          e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect="copy";setDropHot(true);
        },
        onDragLeave(e){if(!e.currentTarget.contains(e.relatedTarget as Node|null))setDropHot(false);},
        onDrop(e){
          if(!d.projectId||!directorDropKind(e.dataTransfer))return;
          e.preventDefault();e.stopPropagation();setDropHot(false);
          const projectId=d.projectId;
          void acceptDirectorDrop(projectId,e.dataTransfer).then(type=>{if(type)setNext({projectId,type});});
        },
      }}
    >
      <PortIn />
      <div className="mnode-body">
        <div className="gen-sum">
          {dropHot?"松手导入当前项目":project?.name ?? "未命名项目"}
          {project ? ` · ${fmtDuration(project.targetDurationSec)} · ${project.aspect}` : ""}
        </div>

        {/* 上游参考图条：序号即喂给模型的顺序（导演台「生成」页可调整顺序与接入点） */}
        {refThumbs.length ? (
          <div className="dir-refs" title={`已接入 ${refThumbs.length} 项项目参考 · 顺序即生成顺序（进入导演台可调整顺序与接入点）`}>
            {refThumbs.slice(0, 8).map((r, i) => (
              <span key={r.id} className="dir-ref" title={r.name}>
                {r.src?<img src={r.src} alt="" loading="lazy"/>:r.kind==="audio"?<IcMusic size={18}/>:<IcFilmFrame size={18}/>}
                <i>{i + 1}</i>
              </span>
            ))}
            {refThumbs.length > 8 ? <span className="dir-ref-more">+{refThumbs.length - 8}</span> : null}
          </div>
        ) : null}

        {/* 成片封面 / 进度：cover 是 poster 图（data:image），是否视频只看 outputUrl */}
        {d.outputUrl ? (
          isVideo ? (
            <VideoThumb className="img-main" previewOnClick={false} src={d.outputUrl} />
          ) : d.cover ? (
            <Thumb src={d.cover} />
          ) : null
        ) : previz ? (
          d.cover ? <Thumb src={d.cover} alt="3D 预演画面" /> : <div className="node-hint">布置角色与机位，截取构图参考</div>
        ) : (
          <div className="node-hint">{editing ? "检查选片、裁切和预演" : "拖入剧本或素材，也可从资产库拖入参考"}</div>
        )}

        {d.progress ? (
          <div className="progress-line">
            <IcLoading size={14} />
            {d.progress}
          </div>
        ) : null}

        <button className="btn primary nodrag" onClick={enter} disabled={!d.projectId}>
          <IcFilmFrame size={16} /> {previz ? "打开 3D 预演" : editing ? "打开剪辑时间线" : next?.projectId===d.projectId&&next?(next.type==="scripts"||!project?.scenes.some(sc=>sc.segments.length)?"打开剧本库":"去生成选片"):"进入导演台"}
        </button>
      </div>
      <PortOut kind={previz ? "image" : "video"} />
    </NodeShell>
  );
});
