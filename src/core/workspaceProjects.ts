export type WorkspaceProject = {
  id: string;
  name: string;
  hiddenAssetIds?: string[];
};

type ProjectBoard = {
  meta: {
    id: string;
    name: string;
    projectId?: string;
    hiddenProjectAssets?: string[];
  };
  nodes: readonly { id: string }[];
};

export function migrateWorkspaceProjects<B extends ProjectBoard>(
  boards: Record<string, B>,
  archived: Record<string, B>,
  savedProjects: Record<string, WorkspaceProject> = {},
) {
  const projects = new Map(Object.entries(savedProjects).filter(([id, project]) =>
    project?.id === id && typeof project.name === "string" && project.name.trim()));
  const assignProjects = (records: Record<string, B>) => Object.fromEntries(Object.entries(records).map(([id, board]) => {
    if (board.meta.projectId && projects.has(board.meta.projectId)) return [id, board];
    let projectId = `legacy-project-${id}`;
    while (projects.has(projectId)) projectId = `legacy-${projectId}`;
    projects.set(projectId, { id: projectId, name: board.meta.name || "未命名项目", hiddenAssetIds: board.meta.hiddenProjectAssets });
    return [id, { ...board, meta: { ...board.meta, projectId } }];
  }));
  const activeBoards = assignProjects(boards);
  const archivedBoards = assignProjects(archived);
  return { boards: activeBoards, archived: archivedBoards, projects: Object.fromEntries(projects) };
}

type ProjectAsset = {
  id: string;
  boardId?: string;
  nodeId?: string;
  deletedAt?: number;
  projectMirrors?: Record<string, string>;
};

export function visibleProjectAssets<A extends ProjectAsset>(
  items: readonly A[],
  project: WorkspaceProject,
  boards: Record<string, ProjectBoard>,
  archived: Record<string, ProjectBoard>,
  activeId: string,
  activeNodes: readonly { id: string }[],
) {
  const hidden = new Set(project.hiddenAssetIds);
  const memberBoards = new Set<string>();
  const nodeOwners = new Map<string, string | null>();
  for (const [id, board] of Object.entries({ ...archived, ...boards })) {
    if (board.meta.projectId === project.id) memberBoards.add(id);
    for (const node of id === activeId ? activeNodes : board.nodes) {
      nodeOwners.set(node.id, nodeOwners.has(node.id) ? null : id);
    }
  }
  return items.filter(item => {
    if (item.deletedAt || hidden.has(item.id)) return false;
    if (item.projectMirrors && Object.prototype.hasOwnProperty.call(item.projectMirrors, project.id)) {
      return true;
    }
    const owner = item.boardId ?? (item.nodeId ? nodeOwners.get(item.nodeId) : undefined);
    return owner != null && memberBoards.has(owner);
  });
}
