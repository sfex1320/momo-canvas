import assert from "node:assert/strict";
import { test } from "node:test";
import { migrateWorkspaceProjects, visibleProjectAssets } from "../src/core/workspaceProjects.ts";

const board = (id, name, projectId) => ({
  meta: { id, name, projectId, updatedAt: 10 },
  nodes: [{ id: `node-${id}` }],
});

test("旧活动与归档画布各自归入稳定项目，保留原图对象", () => {
  const active = board("a", "海报");
  const archived = board("b", "短片");
  const result = migrateWorkspaceProjects({ a: active }, { b: archived });
  assert.notEqual(result.boards.a.meta.projectId, result.archived.b.meta.projectId);
  assert.equal(result.projects[result.boards.a.meta.projectId].name, "海报");
  assert.equal(result.boards.a.nodes, active.nodes);
  assert.deepEqual(migrateWorkspaceProjects(result.boards, result.archived, result.projects), result);
});

test("显式归属同一项目的多张画布共享素材，其他项目及已删除素材隔离", () => {
  const boards = { a: board("a", "分镜", "p"), b: board("b", "场景", "p"), c: board("c", "另一项目", "q") };
  const archived = { d: board("d", "旧素材", "p") };
  const items = [
    { id: "a", boardId: "a" }, { id: "b", boardId: "b" }, { id: "c", boardId: "c", nodeId: "node-a" },
    { id: "d", boardId: "d" }, { id: "legacy", nodeId: "node-b" }, { id: "unknown" },
    { id: "gone", boardId: "a", deletedAt: 1 }, { id: "hidden", boardId: "a" },
  ];
  const result = visibleProjectAssets(items, { id: "p", name: "短片", hiddenAssetIds: ["hidden"] }, boards, archived, "a", []);
  assert.deepEqual(result.map(item => item.id), ["a", "b", "d", "legacy"]);
});
