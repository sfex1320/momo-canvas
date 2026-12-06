import { useState } from "react";
import { assetUrl } from "../../core/services/assetFiles";
import { useAssets } from "../../core/stores/assetStore";
import { flushBoards, useBoard } from "../../core/stores/boardStore";
import { flushDirectorProjects, useDirector } from "../../core/stores/directorStore";
import { errMsg, uid } from "../../core/utils";
import { pushError, useUi } from "../../core/stores/uiStore";
import { estimateNodeSize, findNodePlacement } from "../../core/nodePlacement";
import type { AssetItem, DirectorScene } from "../../core/types";

export function TimelineHandoff({ item, onClose }: { item: AssetItem; onClose: () => void }) {
  const boardId = useBoard(s => s.activeId);
  const projects = useDirector(s => s.projects).filter(project => project.boardId === boardId && project.nodeId && !project.packageArchive);
  const [destination, setDestination] = useState(projects[0]?.id ?? "");
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    try {
      const { readVideoMetadata } = await import("../../core/videoEdit");
      const { durationSec } = await readVideoMetadata(assetUrl(item.path));
      const board = useBoard.getState();
      if (board.activeId !== boardId || !useAssets.getState().items.some(asset => asset.id === item.id && asset.path === item.path && !asset.deletedAt)) {
        throw Error("原项目或视频素材已变化，请重新选择");
      }
      const store = useDirector.getState();
      let project = destination ? store.getById(destination) : undefined;
      const targetId = project?.id, nodeId = project?.nodeId;
      if (destination && (!project || project.boardId !== boardId || project.packageArchive || !board.nodes.some(node => node.id === nodeId && node.data.projectId === targetId))) {
        throw Error("目标导演项目已变更，请重新选择");
      }
      if (!project) {
        const size = estimateNodeSize({ type: "director" });
        const position = findNodePlacement({ nodes: board.nodes, anchor: { x: 650, y: 160 }, size, direction: "down" });
        const newNode = board.addNode("director", position, { name: "后期交付" });
        project = store.createProject(newNode, boardId, `${board.boards[boardId]?.meta.name || "画布"} · 后期`);
        board.updateData(newNode, { projectId: project.id }, { boardId, result: true });
        setDestination(project.id);
      }
      const sceneId = uid(), segmentId = uid(), takeId = uid(), now = Date.now();
      const scene: DirectorScene = { id: sceneId, location: item.name, segments: [{
        id: segmentId, sceneId, summary: item.name, durationSec, shots: [], dialogue: [], approvedTakeId: takeId,
        takes: [{ id: takeId, segmentId, kind: "video", target: "clip", status: "done", assetId: item.id,
          promptSnapshot: item.prompt ?? "", approved: true, createdAt: now, finishedAt: now }],
      }] };
      const alreadyAdded = project.scenes.some(existing => existing.segments.some(segment =>
        segment.takes?.some(take => take.id === segment.approvedTakeId && take.assetId === item.id)));
      store.updateProject(project.id, { scenes: alreadyAdded ? project.scenes : [...project.scenes, scene],
        studioUi: { ...project.studioUi, station: "post", segId: null } });
      await flushDirectorProjects();
      await flushBoards();
      if (useBoard.getState().activeId !== boardId) return;
      useUi.setState({ directorNodeId: project.nodeId, directorProjectId: project.id });
      useUi.getState().setDirectorOpen(true);
      onClose();
    } catch (error) {
      pushError("送入后期", errMsg(error));
    } finally { setBusy(false); }
  }

  return <div className="wb-handoff" role="group" aria-label="送入后期">
    <strong>{item.name}</strong>
    <select className="input sm" aria-label="目标导演项目" value={destination} onChange={event => setDestination(event.target.value)} disabled={busy}>
      <option value="">新建后期项目</option>
      {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
    </select>
    <div><button className="btn sm" disabled={busy} onClick={onClose}>取消</button>
      <button className="btn sm primary" disabled={busy} onClick={() => void send()}>{busy ? "读取视频…" : "加入并打开时间线"}</button></div>
  </div>;
}
