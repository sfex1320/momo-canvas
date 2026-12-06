import { findNodePlacement, nodePlacementRects } from "./nodePlacement";
import { assetToBlobUrl } from "./services/assetFiles";
import { handoffStoryboardCuts, type StoryboardCutShot } from "./storyboardCut";
import { storyboardDuration } from "./storyboardTiming";
import { useAssets } from "./stores/assetStore";
import { flushBoards, useBoard } from "./stores/boardStore";
import { flushDirectorProjects, useDirector } from "./stores/directorStore";
import { useUi } from "./stores/uiStore";
import type { AppNode, DirectorProject, StoryboardData } from "./types";
import { uid } from "./utils";
import { visibleProjectAssets } from "./workspaceProjects";

export function storyboardCutNode(nodes: AppNode[], sourceId: string) {
  const matches = nodes.filter(node => node.type === "director" && node.data.entry === "edit" && node.data.storyboardSourceNodeId === sourceId);
  if (matches.length > 1) throw Error("找到多个对应的剪辑节点，请在画布中确认后再打开");
  return matches[0];
}

function cutTarget(boardId: string, node: AppNode) {
  const store = useDirector.getState();
  const project = store.projects.find(project => project.boardId === boardId && project.nodeId === node.id);
  if (project && (!node.data.projectId || node.data.projectId === project.id)) return project;
  if (project || node.data.projectId) throw Error("原剪辑项目已经移动或失效，未打开其他项目");
  return undefined;
}

export function openStoryboardCut(project: DirectorProject) {
  const board = useBoard.getState();
  if (board.activeId !== project.boardId || !board.nodes.some(node => node.id === project.nodeId && node.data.projectId === project.id)) {
    throw Error("剪辑节点已离开当前画布，请重新打开");
  }
  if (project.studioUi?.station !== "post") {
    useDirector.getState().updateProject(project.id, { studioUi: { segId: null, ...project.studioUi, station: "post" } });
  }
  useUi.setState({ directorNodeId: project.nodeId, directorProjectId: project.id, directorOpen: true });
}

export async function openStoryboardCutNode(boardId: string, nodeId: string) {
  await useDirector.getState().init();
  const state = useBoard.getState();
  const node = state.nodes.find(item => item.id === nodeId && item.type === "director" && item.data.entry === "edit");
  const project = state.activeId === boardId && node && cutTarget(boardId, node);
  if (!project) throw Error("剪辑时间线已离开当前画布，请重新打开");
  openStoryboardCut(project);
}

export async function sendStoryboardToCut(boardId: string, nodeId: string) {
  await useDirector.getState().init();
  const read = () => {
    const board = useBoard.getState();
    const projectId = board.boards[boardId]?.meta.projectId;
    const project = projectId ? board.projects[projectId] : undefined;
    const source = board.nodes.find(node => node.id === nodeId && node.type === "storyboard" && !node.data.ignored && node.data.status !== "running");
    if (board.activeId !== boardId || !project || !source) throw Error("故事板已切换或正在生成，请重新选择");
    return { board, project, source };
  };
  const original = read();
  const data = original.source.data as StoryboardData;
  if (!data.shots?.length) throw Error("请先添加镜头");
  const originalNode = storyboardCutNode(original.board.nodes, nodeId);
  const originalProject = originalNode ? cutTarget(boardId, originalNode) : undefined;
  const adoptedShots = new Set(originalProject?.scenes.flatMap(scene => scene.segments)
    .filter(segment => segment.takes?.length || segment.approvedTakeId).map(segment => segment.storyboardShotId));
  const visibleAssets = (state: ReturnType<typeof read>) => visibleProjectAssets(useAssets.getState().items,
    state.project, state.board.boards, state.board.archived, boardId, state.board.nodes);
  const videos = new Map(visibleAssets(original).filter(asset => asset.kind === "video").map(asset => [asset.id, asset]));
  const chosen = new Map<string, number>();
  const videoIds = new Set(data.shots.flatMap(shot => shot.videoAssetId && !adoptedShots.has(shot.id) ? [shot.videoAssetId] : []));
  if (videoIds.size) {
    const { readVideoMetadata } = await import("./videoEdit");
    for (const id of videoIds) {
      const asset = videos.get(id);
      if (!asset) throw Error("分镜选中的视频已移出当前项目，请重新选片");
      const { durationSec } = await readVideoMetadata(await assetToBlobUrl(asset.path, asset.mime));
      chosen.set(id, durationSec);
    }
  }
  const state = read();
  let node = storyboardCutNode(state.board.nodes, nodeId);
  let project = node ? cutTarget(boardId, node) : undefined;
  if (state.source.data !== data || state.project.id !== original.project.id) throw Error("读取素材期间分镜已有变化，请重试");
  if (node?.id !== originalNode?.id || project?.scenes !== originalProject?.scenes) throw Error("读取期间剪辑镜头已有变化，请重试");
  const currentAssets = new Map(visibleAssets(state).map(asset => [asset.id, asset]));
  if ([...chosen.keys()].some(id => currentAssets.get(id) !== videos.get(id))) throw Error("读取期间视频素材已有变化，请重新选片");

  const ids = new Set<string>();
  const sourceShots = data.shots.map(shot => {
    const id = shot.id && !ids.has(shot.id) ? shot.id : uid();
    ids.add(id);
    return id === shot.id ? shot : { ...shot, id };
  });
  const shots: StoryboardCutShot[] = sourceShots.map(shot => ({
    id: shot.id!, prompt: shot.prompt, line: shot.line, durationSec: storyboardDuration(shot, data.shotSec),
    video: shot.videoAssetId ? { id: shot.videoAssetId, durationSec: chosen.get(shot.videoAssetId) } : undefined,
  }));
  const result = handoffStoryboardCuts(project?.scenes ?? [], `storyboard-${nodeId}`, shots, uid, Date.now());
  if (sourceShots.some((shot, index) => shot !== data.shots[index])) {
    state.board.updateData(nodeId, { shots: sourceShots }, { boardId, result: true });
  }
  if (!node) {
    const source = nodePlacementRects(state.board.nodes).find(item => item.id === nodeId)!;
    const position = findNodePlacement({ nodes: state.board.nodes,
      anchor: { x: source.x + source.width + 60, y: source.y }, size: { width: 360, height: 260 } });
    const id = state.board.addNode("director", position, { entry: "edit", storyboardSourceNodeId: nodeId, name: "剪辑时间线" }, boardId);
    node = useBoard.getState().nodes.find(item => item.id === id)!;
  }
  const director = useDirector.getState();
  if (!project) {
    project = director.createProject(node.id, boardId, `${state.source.data.name || state.board.boards[boardId].meta.name} · 剪辑`);
    director.updateProject(project.id, { script: data.story });
  }
  if (node.data.projectId !== project.id) state.board.updateData(node.id, { projectId: project.id }, { boardId, result: true });
  if (result.scenes !== project.scenes) director.updateProject(project.id, {
    scenes: result.scenes,
    ...(project.scenes.length ? {} : { targetDurationSec: shots.reduce((sum, shot) => sum + shot.durationSec, 0),
      studioUi: { segId: null, station: "post" } }),
  });
  await flushDirectorProjects();
  await flushBoards();
  const live = useDirector.getState().getById(project.id);
  if (live && useBoard.getState().activeId === boardId) openStoryboardCut(live);
  return result;
}
